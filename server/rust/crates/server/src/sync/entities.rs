//! Port of `server/node/sync/entities.cjs`: split a full (legacy-shape)
//! database into independently syncable entities, put it back together, and
//! the content hash both devices compare (SHA-1 over a canonical feed,
//! base64url). **The hash must match Node bit for bit** — see
//! `entities_tests.rs` (fixtures from `conformance/gen-sync-fixtures.cjs`, a
//! frozen reference since the Node server was removed in 0.9.0).
//!
//! Entity ids: `root:<key>`, `list:<key>`, `item:<key>:<itemKey>`,
//! `list:characters`, `char:<chaId>`, `chats:<chaId>`, `chat:<chaId>:<chatId>`,
//! `plugin:<key>`, `device:<deviceId>`.
//!
//! Entities are an insertion-ordered map ([`Entities`]) so compose produces
//! the same key order as Node's `Map` iteration (not needed for hashes, which
//! ignore key order, but it keeps the stored document shaped like Node's).

use crate::jsjson::number_to_string;
use crate::value::{Obj, Value};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use indexmap::{IndexMap, IndexSet};
use sha1::{Digest, Sha1};
use std::cmp::Ordering;

pub type Entities = IndexMap<String, Value>;

/// Top-level arrays synced item by item, with the identifying fields in order of preference.
pub const KEYED_ARRAYS: &[(&str, &[&str])] = &[
    ("modules", &["id"]),
    ("botPresets", &["id", "name"]),
    ("personas", &["id", "name"]),
    ("plugins", &["name"]),
    ("modelPresets", &["id", "name"]),
    ("hypaV3Presets", &["id", "name"]),
    ("setupBundles", &["id"]),
];

/// Top-level numbers that are positions in a top-level array.
pub const INDEX_REFS: &[(&str, &str)] = &[("botPresetsId", "botPresets"), ("selectedPersona", "personas")];

pub const REF: &str = "$syncRef";
pub const PLUGIN_STORAGE: &str = "$pluginStorage";
pub const DEVICES: &str = "risuPostDevices";

fn keyed_fields(key: &str) -> Option<&'static [&'static str]> {
    KEYED_ARRAYS.iter().find(|(k, _)| *k == key).map(|(_, f)| *f)
}

pub fn index_ref_array(key: &str) -> Option<&'static str> {
    INDEX_REFS.iter().find(|(k, _)| *k == key).map(|(_, a)| *a)
}

/// JS default sort / `<` on strings: UTF-16 code unit order.
pub fn js_cmp(a: &str, b: &str) -> Ordering {
    if a.is_ascii() && b.is_ascii() {
        return a.as_bytes().cmp(b.as_bytes());
    }
    a.encode_utf16().cmp(b.encode_utf16())
}

/// `isPlainObject` (entities.cjs).
pub fn is_plain(v: &Value) -> bool {
    matches!(v, Value::Obj(_))
}

/// JS `a === b` for the primitive values ids are made of.
pub fn strict_eq(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Undefined, Value::Undefined) | (Value::Null, Value::Null) => true,
        (Value::Bool(x), Value::Bool(y)) => x == y,
        (Value::Num(x), Value::Num(y)) => x == y,
        (Value::Str(x), Value::Str(y)) => x == y,
        (Value::Obj(x), Value::Obj(y)) => std::sync::Arc::ptr_eq(x, y),
        (Value::Arr(x), Value::Arr(y)) => std::sync::Arc::ptr_eq(x, y),
        _ => false,
    }
}

/// `Number.isInteger(v)`.
pub fn is_integer(v: &Value) -> bool {
    matches!(v, Value::Num(n) if n.is_finite() && n.fract() == 0.0)
}

/// JS `s.indexOf(':', from)` on an ASCII-prefixed id (byte offsets; ids are
/// split only at ASCII ':' so byte and UTF-16 positions agree on the prefix).
fn index_of_colon(id: &str, from: usize) -> Option<usize> {
    id.get(from..)?.find(':').map(|p| p + from)
}

/// `id.slice(5, id.indexOf(':', 5))` with JS semantics (-1 drops the last UTF-16 unit).
fn item_array_key(id: &str) -> String {
    match index_of_colon(id, 5) {
        Some(e) => id[5..e].to_string(),
        None => {
            let tail = &id[5.min(id.len())..];
            let mut units: Vec<u16> = tail.encode_utf16().collect();
            units.pop();
            String::from_utf16_lossy(&units)
        }
    }
}

/// The field that uniquely identifies every item of `array`, or None.
pub fn key_field_of<'a>(array: &[Value], fields: &[&'a str]) -> Option<&'a str> {
    if array.is_empty() {
        return None;
    }
    'field: for field in fields {
        let mut seen: std::collections::HashSet<&str> = std::collections::HashSet::with_capacity(array.len());
        for item in array {
            let key = if is_plain(item) { item.get(field) } else { &Value::Undefined };
            match key.as_str() {
                Some(k) if !k.is_empty() && !k.contains(':') && seen.insert(k) => {}
                _ => continue 'field,
            }
        }
        return Some(field);
    }
    None
}

fn list_entity(field: Option<&str>, order: Vec<Value>) -> Value {
    let mut o = Obj::with_capacity(2);
    o.insert("field", field.map(Value::from).unwrap_or(Value::Null));
    o.insert("order", Value::from(order));
    Value::from(o)
}

/// decompose(db). Values share structure with `db`.
pub fn decompose(db: &Value) -> Entities {
    let mut entities = Entities::new();
    let Some(obj) = db.as_obj() else { return entities };
    let mut keyed: Vec<(&str, &str)> = Vec::new(); // array key → field

    for (key, value) in obj.iter() {
        let key = key.as_str();
        if value.is_undefined() {
            continue;
        }
        if key == "characters" {
            if !decompose_characters(value, &mut entities) {
                entities.insert("root:characters".into(), value.clone());
            }
            continue;
        }
        if key == PLUGIN_STORAGE && is_plain(value) {
            for (name, item) in value.as_obj().unwrap().iter() {
                entities.insert(format!("plugin:{name}"), item.clone());
            }
            continue;
        }
        if key == DEVICES && is_plain(value) {
            for (device, row) in value.as_obj().unwrap().iter() {
                if !row.is_undefined() {
                    entities.insert(format!("device:{device}"), row.clone());
                }
            }
            continue;
        }
        let candidates = if value.is_arr() { keyed_fields(key) } else { None };
        let arr = value.as_arr().map(|a| a.as_slice()).unwrap_or(&[]);
        let field = match candidates {
            Some(c) if !arr.is_empty() => key_field_of(arr, c),
            _ => None,
        };
        if candidates.is_none() || (!arr.is_empty() && field.is_none()) {
            entities.insert(format!("root:{key}"), value.clone());
            continue;
        }
        if let Some(f) = field {
            keyed.push((key, f));
        }
        let order: Vec<Value> = match field {
            Some(f) => arr.iter().map(|item| item.get(f).clone()).collect(),
            None => Vec::new(),
        };
        entities.insert(format!("list:{key}"), list_entity(field, order));
        if let Some(f) = field {
            for item in arr {
                entities.insert(format!("item:{key}:{}", item.get(f).as_str().unwrap_or("")), item.clone());
            }
        }
    }

    for (index_key, array_key) in INDEX_REFS {
        let Some((_, field)) = keyed.iter().find(|(k, _)| k == array_key) else { continue };
        let index = obj.get(index_key).unwrap_or(&Value::Undefined);
        if !is_integer(index) {
            continue;
        }
        let i = index.as_f64().unwrap();
        if i < 0.0 {
            continue;
        }
        let target = obj.get(array_key).map(|a| a.at(i as usize)).unwrap_or(&Value::Undefined);
        if target.truthy() {
            let mut r = Obj::with_capacity(1);
            r.insert(REF, target.get(field).clone());
            entities.insert(format!("root:{index_key}"), Value::from(r));
        }
    }
    entities
}

fn decompose_characters(characters: &Value, entities: &mut Entities) -> bool {
    let Some(chars) = characters.as_arr() else { return false };
    if !chars.is_empty() && key_field_of(chars, &["chaId"]) != Some("chaId") {
        return false;
    }
    entities.insert("list:characters".into(), list_entity(Some("chaId"), chars.iter().map(|c| c.get("chaId").clone()).collect()));
    for character in chars.iter() {
        let o = character.as_obj().expect("keyFieldOf checked plain objects");
        let cha = character.get("chaId").as_str().unwrap_or("").to_string();
        let chats = o.get("chats").unwrap_or(&Value::Undefined);
        let chat_page = o.get("chatPage").unwrap_or(&Value::Undefined);
        let splittable = match chats.as_arr() {
            Some(a) => a.is_empty() || key_field_of(a, &["id"]) == Some("id"),
            None => false,
        };
        if !splittable {
            let mut e = Obj::with_capacity(3);
            e.insert("body", character.clone());
            e.insert("selectedChat", Value::Null);
            e.insert("inlineChats", Value::Bool(true));
            entities.insert(format!("char:{cha}"), Value::from(e));
            continue;
        }
        let chats = chats.as_arr().unwrap();
        let mut body = Obj::with_capacity(o.len());
        for (k, v) in o.iter() {
            if k.as_str() != "chats" && k.as_str() != "chatPage" {
                body.push_new(k.clone(), v.clone());
            }
        }
        let selected = if is_integer(chat_page) && chat_page.as_f64().unwrap() >= 0.0 {
            let c = chats.get(chat_page.as_f64().unwrap() as usize);
            match c {
                Some(c) if c.truthy() => c.get("id").clone(),
                _ => Value::Null,
            }
        } else {
            Value::Null
        };
        let mut e = Obj::with_capacity(3);
        e.insert("body", Value::from(body));
        e.insert("selectedChat", selected);
        e.insert("inlineChats", Value::Bool(false));
        entities.insert(format!("char:{cha}"), Value::from(e));
        entities.insert(format!("chats:{cha}"), list_entity(Some("id"), chats.iter().map(|c| c.get("id").clone()).collect()));
        for chat in chats.iter() {
            entities.insert(format!("chat:{cha}:{}", chat.get("id").as_str().unwrap_or("")), chat.clone());
        }
    }
    true
}

/// orderedKeys: listed keys first, in order; then any others, sorted.
fn ordered_keys<'a>(order: &Value, available: &'a IndexMap<String, Value>) -> Vec<&'a str> {
    let mut result: Vec<&str> = Vec::with_capacity(available.len());
    let mut used: std::collections::HashSet<&str> = std::collections::HashSet::with_capacity(available.len());
    if let Some(list) = order.as_arr() {
        for k in list.iter() {
            let Some(k) = k.as_str() else { continue };
            if let Some((key, _)) = available.get_key_value(k) {
                if used.insert(key.as_str()) {
                    result.push(key.as_str());
                }
            }
        }
    }
    let mut rest: Vec<&str> = available.keys().map(|k| k.as_str()).filter(|k| !used.contains(k)).collect();
    rest.sort_by(|a, b| js_cmp(a, b));
    result.extend(rest);
    result
}

fn group(entities: &Entities, prefix: &str) -> IndexMap<String, Value> {
    entities.iter().filter_map(|(id, v)| id.strip_prefix(prefix).map(|rest| (rest.to_string(), v.clone()))).collect()
}

#[derive(Debug)]
pub struct ComposeError(pub String);

/// compose(entities): inverse of decompose. Entities without a parent are left out.
pub fn compose(entities: &Entities) -> Result<Value, ComposeError> {
    let mut db = Obj::new();
    let mut refs: Vec<(String, Value)> = Vec::new();
    let mut list_keys: IndexSet<String> = IndexSet::new();

    for (id, value) in entities.iter() {
        if let Some(key) = id.strip_prefix("root:") {
            if is_plain(value) && value.has(REF) {
                refs.push((key.to_string(), value.get(REF).clone()));
            } else {
                db.insert(key, value.clone());
            }
        } else if let Some(key) = id.strip_prefix("list:") {
            list_keys.insert(key.to_string());
        } else if id.starts_with("item:") {
            list_keys.insert(item_array_key(id));
        } else if id.starts_with("char:") {
            list_keys.insert("characters".into());
        } else if let Some(name) = id.strip_prefix("plugin:") {
            insert_into_map_key(&mut db, PLUGIN_STORAGE, name, value.clone());
        } else if let Some(device) = id.strip_prefix("device:") {
            insert_into_map_key(&mut db, DEVICES, device, value.clone());
        }
    }

    let mut fields: Vec<(String, String)> = Vec::new();
    for key in list_keys.iter() {
        if key == "characters" {
            continue;
        }
        let list = entities.get(&format!("list:{key}"));
        let items = group(entities, &format!("item:{key}:"));
        let field = list.map(|l| l.get("field")).filter(|f| f.truthy()).map(|f| crate::jsjson::to_js_string(f)).unwrap_or_else(|| "id".into());
        fields.push((key.clone(), field));
        let order = list.map(|l| l.get("order").clone()).unwrap_or_default();
        let arr: Vec<Value> = ordered_keys(&order, &items).into_iter().map(|k| items.get(k).cloned().unwrap_or_default()).collect();
        db.insert(key.as_str(), Value::from(arr));
    }

    if list_keys.contains("characters") {
        let characters = group(entities, "char:");
        let order = entities.get("list:characters").map(|l| l.get("order").clone()).unwrap_or_default();
        // Collect once instead of scanning the complete entity index once
        // per character. Non-canonical ids retain the prefix fallback below.
        let mut by_owner: std::collections::HashMap<&str, IndexMap<String, Value>> = std::collections::HashMap::new();
        for (id, value) in entities {
            if let Some((owner, chat)) = id.strip_prefix("chat:").and_then(|s| s.split_once(':')) {
                by_owner.entry(owner).or_default().insert(chat.to_string(), value.clone());
            }
        }
        let mut out = Vec::with_capacity(characters.len());
        for cha in ordered_keys(&order, &characters) {
            let chats = if cha.contains(':') { group(entities, &format!("chat:{cha}:")) } else { by_owner.remove(cha).unwrap_or_default() };
            out.push(compose_character(cha, &characters[cha], entities, &chats)?);
        }
        db.insert("characters", Value::from(out));
    }

    for (index_key, item_key) in refs {
        let array_key = index_ref_array(&index_key);
        let field = array_key.and_then(|a| fields.iter().find(|(k, _)| k == a)).map(|(_, f)| f.clone());
        let index = match (field, array_key.and_then(|a| db.get(a)).and_then(|a| a.as_arr())) {
            (Some(f), Some(arr)) => arr.iter().position(|item| strict_eq(item.get(&f), &item_key)),
            _ => None,
        };
        db.insert(index_key.as_str(), Value::Num(index.map(|i| i as f64).unwrap_or(0.0)));
    }
    Ok(Value::from(db))
}

/// `db[key] ??= {}; Object.defineProperty(db[key], name, value)`.
fn insert_into_map_key(db: &mut Obj, key: &str, name: &str, value: Value) {
    let slot = match db.get(key) {
        Some(v) if !v.is_nullish() => v.clone(),
        _ => Value::new_obj(),
    };
    let mut slot = slot;
    if let Some(o) = slot.obj_mut() {
        o.insert(name, value);
    }
    db.insert(key, slot);
}

fn compose_character(cha: &str, entity: &Value, entities: &Entities, chats: &IndexMap<String, Value>) -> Result<Value, ComposeError> {
    if !entity.is_object_like() {
        return Err(ComposeError(format!("character entity char:{cha} is not an object")));
    }
    if entity.get("inlineChats").truthy() {
        return Ok(entity.get("body").clone());
    }
    let order = entities.get(&format!("chats:{cha}")).map(|l| l.get("order").clone()).unwrap_or_default();
    let ordered = ordered_keys(&order, chats);
    let selected_chat = entity.get("selectedChat");
    let selected = ordered.iter().position(|id| selected_chat.as_str() == Some(id));
    let mut out = match entity.get("body") {
        Value::Obj(o) => (**o).clone(),
        Value::Undefined | Value::Null => Obj::new(),
        _ => return Err(ComposeError(format!("character entity char:{cha} has an unusable body"))),
    };
    out.insert("chats", Value::from(ordered.iter().map(|id| chats.get(*id).cloned().unwrap_or_default()).collect::<Vec<_>>()));
    out.insert("chatPage", Value::Num(selected.map(|i| i as f64).unwrap_or(0.0)));
    Ok(Value::from(out))
}

// ── content hash ──────────────────────────────────────────────────────────

struct Feeder {
    h: Sha1,
    num: String,
}

impl Feeder {
    #[inline]
    fn put(&mut self, b: &[u8]) {
        self.h.update(b);
    }
    fn len_prefix(&mut self, tag: u8, mut n: usize, end: u8) {
        let mut buf = [0u8; 22];
        let mut i = buf.len() - 1;
        buf[i] = end;
        if n == 0 {
            i -= 1;
            buf[i] = b'0';
        } else {
            while n > 0 {
                i -= 1;
                buf[i] = b'0' + (n % 10) as u8;
                n /= 10;
            }
        }
        i -= 1;
        buf[i] = tag;
        self.h.update(&buf[i..]);
    }
    fn str(&mut self, s: &[u8]) {
        self.len_prefix(b's', s.len(), b':');
        self.put(s);
    }
    fn feed(&mut self, v: &Value) {
        match v {
            Value::Undefined | Value::Null => self.put(b"n"),
            Value::Bool(b) => self.put(if *b { b"t" } else { b"f" }),
            Value::Num(n) => {
                self.num.clear();
                self.num.push_str(&number_to_string(*n)); // -0 prints "0"
                self.h.update(b"d");
                self.h.update(self.num.as_bytes());
                self.h.update(b";");
            }
            Value::Str(s) => self.str(s.as_bytes()),
            Value::Bin(b) => {
                self.len_prefix(b'b', b.len(), b':');
                self.put(b);
            }
            Value::Ext(-1, d) => {
                // Date: `D${getTime()};` (msgpackr builds the Date from whole ms)
                let ms = crate::risusave::ext_date_ms(d).map(|m| m.trunc());
                self.h.update(b"D");
                self.h.update(ms.map(number_to_string).unwrap_or_else(|| "NaN".into()).as_bytes());
                self.h.update(b";");
            }
            // Unknown extensions never survive normalization; hash as an empty object.
            Value::Ext(..) => self.put(b"{0:}"),
            Value::Arr(a) => {
                self.len_prefix(b'[', a.len(), b':');
                for item in a.iter() {
                    self.feed(item);
                }
                self.put(b"]");
            }
            Value::Obj(o) => {
                let mut keys: Vec<(&str, &Value)> = o.iter().filter(|(_, v)| !v.is_undefined()).map(|(k, v)| (k.as_str(), v)).collect();
                keys.sort_by(|a, b| js_cmp(a.0, b.0));
                self.len_prefix(b'{', keys.len(), b':');
                for (k, v) in keys {
                    self.str(k.as_bytes());
                    self.feed(v);
                }
                self.put(b"}");
            }
        }
    }
}

/// hashValue: SHA-1 of the canonical feed, base64url.
pub fn hash_value(v: &Value) -> String {
    let mut f = Feeder { h: Sha1::new(), num: String::new() };
    f.feed(v);
    URL_SAFE_NO_PAD.encode(f.h.finalize())
}

/// entityHash: a character's `lastInteraction` (when it was last opened) is
/// left out (0.6.0): opening a chat alone is no difference between devices.
/// The value still travels inside the character; both sides keep the later.
pub fn entity_hash(id: &str, v: &Value) -> String {
    if id.starts_with("char:") {
        if let Some(body) = v.as_obj().and_then(|o| o.get("body")).and_then(|b| b.as_obj()) {
            if !matches!(body.get("lastInteraction"), None | Some(Value::Undefined)) {
                let mut b = body.clone();
                b.remove("lastInteraction");
                let mut c = v.as_obj().unwrap().clone();
                c.insert("body", Value::from(b));
                return hash_value(&Value::from(c));
            }
        }
    }
    hash_value(v)
}

/// A character entity's lastInteraction, when it is a finite number.
pub fn last_interaction_of(v: &Value) -> Option<f64> {
    match v.as_obj()?.get("body")?.as_obj()?.get("lastInteraction")? {
        Value::Num(n) if n.is_finite() => Some(*n),
        _ => None,
    }
}

pub fn hash_entities(entities: &Entities) -> IndexMap<String, String> {
    entities.iter().map(|(id, v)| (id.clone(), entity_hash(id, v))).collect()
}

/// The top-level key an entity belongs to.
pub fn root_key_of(id: &str) -> String {
    if let Some(k) = id.strip_prefix("root:").or_else(|| id.strip_prefix("list:")) {
        return k.to_string();
    }
    if id.starts_with("item:") {
        return item_array_key(id);
    }
    if id.starts_with("plugin:") {
        return PLUGIN_STORAGE.into();
    }
    if id.starts_with("device:") {
        return DEVICES.into();
    }
    "characters".into()
}
