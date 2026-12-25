//! Port of `server/node/sync/local-data.cjs` + `device-settings.cjs`: data a
//! device keeps outside its database object but syncs like the rest (plugin
//! storage rows, deactivated characters' archive rows) is folded into the
//! database the sync sees and split back out when sync replaces it. Keys
//! that belong to one device (display settings) never travel.

use super::entities::{compose, decompose, hash_value, PLUGIN_STORAGE};
use crate::value::{Obj, Value};
use indexmap::IndexMap;

pub const ARCHIVED: &str = "$syncArchived";
pub const STUBS: &str = "nodeOnlyArchivedCharacters";

/// device-settings.cjs DEVICE_SETTINGS (both devices must use the same list).
pub const DEVICE_SETTINGS: &[&str] = &[
    "language", "theme", "themePresetsId", "colorScheme", "colorSchemeName", "textTheme", "customTextTheme", "font", "customFont",
    "lineHeight", "zoomsize", "iconsize", "textAreaSize", "textAreaTextSize", "sideBarSize", "assetWidth", "animationSpeed",
    "memoryLimitThickness", "settingsCloseButtonSize", "waifuWidth", "waifuWidth2", "nodeOnlyStandardChatWidth", "heightMode",
    "fullScreen", "classicMaxWidth", "betaMobileGUI", "menuSideBar", "useLegacyGUI", "hamburgerButtonBottom",
    "hideLeftBarCollapseButton", "hotkeys", "sendKeyPC", "sendKeyMobile", "sendWithEnter", "playMessage",
    "playMessageOnTranslateEnd", "messageSound", "messageSoundVolume", "translateSound", "translateSoundVolume", "notification",
    "keepSessionAlive",
];

const DERIVED_STUB_FIELDS: &[&str] = &["chaId", "name", "image", "tags", "lastInteraction", "archivedAt", "bytes", "chatCount", "chatIds", "nickname", "creation_date"];
const LOCAL_ONLY_KEYS: &[&str] = &[STUBS, "pluginCustomStorage"];

fn is_derived(k: &str) -> bool {
    DERIVED_STUB_FIELDS.contains(&k)
}

fn pick(v: &Value, keep: impl Fn(&str) -> bool) -> Obj {
    let mut o = Obj::new();
    if let Some(src) = v.as_obj() {
        for (k, x) in src.iter() {
            if keep(k) {
                o.push_new(k.clone(), x.clone());
            }
        }
    }
    o
}

pub fn marker_of(stub: &Value) -> Obj {
    pick(stub, |k| !is_derived(k))
}
pub fn derived_of(stub: &Value) -> Obj {
    pick(stub, is_derived)
}

fn is_archived(c: &Value) -> bool {
    c.is_object_like() && c.get(ARCHIVED).is_object_like()
}

/// canonicalHash: a character the way sync would store it.
pub fn canonical_hash(character: &Value) -> Result<String, String> {
    let mut db = Obj::new();
    db.insert("characters", Value::from(vec![character.clone()]));
    let composed = compose(&decompose(&Value::from(db))).map_err(|e| e.0)?;
    Ok(hash_value(composed.get("characters")))
}

/// Storage behind local-data (server.cjs deps / the in-memory test double).
pub trait LocalStore {
    /// Stored database object, or None when there is none.
    fn read_raw_db(&mut self) -> Result<Option<Value>, String>;
    /// Replace the database; `plugins` = the full plugin storage set it goes with.
    fn replace_raw_db(&mut self, db: Value, plugins: PluginWrites) -> Result<(), String>;
    fn plugins_read_all(&mut self) -> Result<IndexMap<String, Value>, String>;
    fn archive_read(&mut self, stub: &Value) -> Result<Value, String>;
    /// Stores a new verified row; returns the stub that points at it.
    fn archive_write(&mut self, character: &Value) -> Result<Value, String>;
}

/// Plugin rows to change together with the database.
#[derive(Default)]
pub struct PluginWrites {
    pub remove: Vec<String>,
    pub set: Vec<(String, Value)>,
}

pub fn stubs_of(db: &Value) -> Vec<Value> {
    crate::archive::archived_stubs(db)
}

fn stub_usable(s: &Value) -> bool {
    s.get("chaId").as_str().is_some() && crate::archive::is_valid_archived_at(s.get("archivedAt"))
}

/// readFullDb: the database as sync sees it. Also returns this device's language.
pub fn read_full_db(store: &mut dyn LocalStore) -> Result<(Value, Option<String>), String> {
    let db = store.read_raw_db()?.unwrap_or_else(Value::new_obj);
    let language = db.get("language").as_str().map(str::to_string);
    let mut shared = match &db {
        Value::Obj(o) => (**o).clone(),
        _ => Obj::new(),
    };
    for k in LOCAL_ONLY_KEYS.iter().chain(DEVICE_SETTINGS.iter()) {
        shared.remove(k);
    }
    let active: Vec<Value> = db.get("characters").as_arr().cloned().unwrap_or_default();
    let archived = read_archived(store, &db, &active)?;
    if !archived.is_empty() {
        let chars = db.get("characters");
        if !chars.is_undefined() && !chars.is_arr() {
            return Err("The character list is damaged; deactivated characters cannot be synced.".into());
        }
        let mut all = active;
        all.extend(archived);
        shared.insert("characters", Value::from(all));
    }
    let values = store.plugins_read_all()?;
    if !values.is_empty() {
        let mut p = Obj::new();
        for (k, v) in values {
            p.insert(k, v);
        }
        shared.insert(PLUGIN_STORAGE, Value::from(p));
    }
    Ok((Value::from(shared), language))
}

fn read_archived(store: &mut dyn LocalStore, db: &Value, active: &[Value]) -> Result<Vec<Value>, String> {
    let mut taken: Vec<Value> = active.iter().map(|c| c.get("chaId").clone()).collect();
    let mut out = Vec::new();
    for stub in stubs_of(db) {
        let cha = stub.get("chaId").clone();
        if taken.iter().any(|t| super::entities::strict_eq(t, &cha)) {
            continue;
        }
        taken.push(cha);
        // Fails the whole pass when a row is unreadable: leaving the
        // character out would read as a deletion on the other device.
        let body = store.archive_read(&stub)?;
        let mut c = match body {
            Value::Obj(o) => (*o).clone(),
            _ => Obj::new(),
        };
        c.insert(ARCHIVED, Value::from(marker_of(&stub)));
        out.push(Value::from(c));
    }
    Ok(out)
}

fn row_for(store: &mut dyn LocalStore, body: &Value, current: Option<&Value>) -> Result<Obj, String> {
    if let Some(cur) = current {
        if let Ok(stored) = store.archive_read(cur) {
            if super::entities::strict_eq(&stored, body) || canonical_hash(&stored)? == canonical_hash(body)? {
                return Ok(derived_of(cur));
            }
        }
    }
    Ok(derived_of(&store.archive_write(body)?))
}

/// replaceFullDb: split the synced database back into its parts.
pub fn replace_full_db(store: &mut dyn LocalStore, next: Value) -> Result<(), String> {
    let plugin_values = next.get(PLUGIN_STORAGE).as_obj().cloned().unwrap_or_default();
    let mut rest = match &next {
        Value::Obj(o) => (**o).clone(),
        _ => Obj::new(),
    };
    rest.remove(PLUGIN_STORAGE);
    let current = store.read_raw_db()?.unwrap_or_else(Value::new_obj);
    let mut merged = rest.clone();
    let kept = std::iter::once("pluginCustomStorage").chain(DEVICE_SETTINGS.iter().copied());
    for key in kept {
        if current.has(key) {
            merged.insert(key, current.get(key).clone());
        } else {
            merged.remove(key);
        }
    }

    let current_stubs = stubs_of(&current);
    let unusable: Vec<Value> = current.get(STUBS).as_arr().map(|a| a.iter().filter(|s| !(s.truthy() && stub_usable(s))).cloned().collect()).unwrap_or_default();
    if let Some(chars) = rest.get("characters").and_then(|c| c.as_arr()) {
        let by_id: IndexMap<String, Value> = current_stubs.iter().map(|s| (s.get("chaId").as_str().unwrap_or("").to_string(), s.clone())).collect();
        let mut active = Vec::new();
        let mut stubs = Vec::new();
        // Rows first: a stub must never point at a row not written yet.
        for character in chars.iter() {
            if !is_archived(character) {
                active.push(character.clone());
                continue;
            }
            let marker = character.get(ARCHIVED).clone();
            let mut body = character.as_obj().cloned().unwrap_or_default();
            body.remove(ARCHIVED);
            let body = Value::from(body);
            let current = body.get("chaId").as_str().and_then(|c| by_id.get(c));
            let mut stub = row_for(store, &body, current)?;
            for (k, v) in marker_of(&marker).iter() {
                stub.insert(k.clone(), v.clone());
            }
            stubs.push(Value::from(stub));
        }
        merged.insert("characters", Value::from(active));
        if !stubs.is_empty() || !unusable.is_empty() || current.has(STUBS) {
            let mut all = stubs;
            all.extend(unusable);
            merged.insert(STUBS, Value::from(all));
        }
    } else if current.has(STUBS) {
        merged.insert(STUBS, current.get(STUBS).clone());
    }

    let have = store.plugins_read_all()?;
    let mut writes = PluginWrites::default();
    for k in have.keys() {
        if !plugin_values.contains_key(k) {
            writes.remove.push(k.clone());
        }
    }
    for (k, v) in plugin_values.iter() {
        let differs = match have.get(k.as_str()) {
            None => true,
            Some(h) => !h.ptr_eq(v) && hash_value(h) != hash_value(v),
        };
        if differs {
            writes.set.push((k.to_string(), v.clone()));
        }
    }
    store.replace_raw_db(Value::from(merged), writes)
}

/// Plugin storage and archive rows in memory (createMemoryLocalData), for tests.
pub struct MemoryLocal {
    pub db: Value,
    pub plugins: IndexMap<String, Value>,
    pub rows: IndexMap<String, Value>,
    pub now: std::sync::Arc<std::sync::atomic::AtomicI64>,
    pub fail_reads: bool,
}

impl LocalStore for MemoryLocal {
    fn read_raw_db(&mut self) -> Result<Option<Value>, String> {
        Ok(Some(self.db.clone()))
    }
    fn replace_raw_db(&mut self, db: Value, plugins: PluginWrites) -> Result<(), String> {
        self.db = super::store::json_clone(&db);
        for k in plugins.remove {
            self.plugins.shift_remove(&k);
        }
        for (k, v) in plugins.set {
            self.plugins.insert(k, super::store::json_clone(&v));
        }
        Ok(())
    }
    fn plugins_read_all(&mut self) -> Result<IndexMap<String, Value>, String> {
        Ok(self.plugins.iter().map(|(k, v)| (k.clone(), super::store::json_clone(v))).collect())
    }
    fn archive_read(&mut self, stub: &Value) -> Result<Value, String> {
        if self.fail_reads {
            return Err("archive row unreadable".into());
        }
        let key = format!("{}/{}", stub.get("chaId").as_str().unwrap_or(""), crate::jsjson::to_js_string(stub.get("archivedAt")));
        self.rows.get(&key).map(super::store::json_clone).ok_or_else(|| format!("archive row missing: {key}"))
    }
    fn archive_write(&mut self, character: &Value) -> Result<Value, String> {
        let chats = character.get("chats");
        if !chats.is_nullish() && !chats.is_arr() {
            // The Node test double fails the same way: `(character.chats ?? []).map`.
            return Err("(character.chats ?? []).map is not a function".into());
        }
        let cha = character.get("chaId").as_str().unwrap_or("").to_string();
        let mut at = self.now.load(std::sync::atomic::Ordering::SeqCst);
        while self.rows.contains_key(&format!("{cha}/{at}")) {
            at += 1;
        }
        self.rows.insert(format!("{cha}/{at}"), super::store::json_clone(character));
        let mut s = Obj::new();
        s.insert("chaId", Value::from(cha.as_str()));
        s.insert("name", Value::from(character.get("name").as_str().unwrap_or("")));
        s.insert("archivedAt", Value::Num(at as f64));
        s.insert("bytes", Value::Num(crate::jsjson::stringify(character).map(|j| j.encode_utf16().count()).unwrap_or(0) as f64));
        s.insert("chatIds", Value::from(character.get("chats").as_arr().map(|a| a.iter().map(|c| c.get("id").clone()).collect::<Vec<_>>()).unwrap_or_default()));
        Ok(Value::from(s))
    }
}
