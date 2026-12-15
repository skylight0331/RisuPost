//! Port of `server/node/sync/store.cjs`: one device's side of a sync — its
//! entity index, entity values, and applying the other side's changes.
//! Storage is reached only through [`Host`], so the same code runs against
//! the live server (inside the storage queue) and an in-memory database in
//! tests. Every function here runs with the host held exclusively.

use super::entities::{compose, decompose, entity_hash, hash_value, js_cmp, last_interaction_of, Entities};
use super::index::{index_from_value, index_to_stored_value, Entry, Index};
use super::reconcile::Base;
use crate::value::{Obj, Value};
use indexmap::IndexMap;

pub const TOMBSTONE_TTL_MS: f64 = 180.0 * 24.0 * 60.0 * 60.0 * 1000.0;

/// Only value requests can return chat bodies to the wire. A row host can
/// represent untouched chats by their verified hash during comparisons.
pub enum ReadPurpose<'a> {
    Index,
    Values(&'a [String]),
    Apply(&'a Change),
}

pub trait Host {
    fn device_id(&self) -> String;
    fn now(&self) -> f64;
    /// Full database the sync sees (`readFullDb() ?? {}` after local-data).
    fn read_full_db(&mut self) -> Result<Value, String>;
    fn read_entities(&mut self, _purpose: ReadPurpose<'_>) -> Result<Entities, String> {
        self.read_full_db().map(|db| decompose(&db))
    }
    fn replace_full_db(&mut self, db: Value) -> Result<(), String>;
    fn get_meta(&mut self, key: &str) -> Option<Value>;
    fn set_meta(&mut self, key: &str, v: &Value);
    /// Content hash of entity `id` (a cache may answer for unchanged values).
    fn hash_entity(&mut self, id: &str, v: &Value) -> String {
        entity_hash(id, v)
    }
    /// `hash_entity` of every entity, in order (a host may spread the work).
    fn hash_entities(&mut self, entities: &Entities) -> Vec<String> {
        entities.iter().map(|(id, v)| self.hash_entity(id, v)).collect()
    }
    /// When the storage holding entity `id` was last written (ms); dates a
    /// change this device's user made (see [`refresh`]). None: now.
    fn changed_at(&mut self, _id: &str) -> Option<f64> {
        None
    }
    /// Store other devices' rows of risuPostDevices (device id -> row) apart
    /// from the database. Ok(false): not supported here (the database is
    /// written instead). A change to those rows alone then writes no database.
    fn replace_device_rows(&mut self, _rows: &IndexMap<String, Value>) -> Result<bool, String> {
        Ok(false)
    }
}

/// Whether every id is another device's row of risuPostDevices (device:<id>).
pub fn is_other_devices_rows<'a>(ids: impl IntoIterator<Item = &'a String>, own_id: &str) -> bool {
    let own = format!("device:{own_id}");
    let mut any = false;
    for id in ids {
        if !id.starts_with("device:") || *id == own {
            return false;
        }
        any = true;
    }
    any
}

pub struct IndexResult {
    /// Opaque version sampled with this index under the same storage lock.
    /// Absent on older peers and on the in-memory protocol test store.
    pub snapshot: Option<String>,
    pub device_id: String,
    pub rev: String,
    pub entries: Index,
}

pub struct Upsert {
    pub v: Value,
    pub t: Option<f64>,
    /// When it really changed, in the receiving device's clock (0.6.0).
    pub m: Option<f64>,
}

pub type Guard = Box<dyn Fn() -> bool + Send + Sync>;

#[derive(Default)]
pub struct Change {
    pub expect: IndexMap<String, Option<String>>,
    pub upserts: IndexMap<String, Upsert>,
    pub removes: Vec<String>,
    /// Asked right before writing (nothing else writes in between); false
    /// refuses the change (`refused: "screen"`). Automatic sync: this
    /// device's screens must all still be on the home or sync screen.
    pub guard: Option<Guard>,
    /// Over HTTP: ask the receiving device to apply its own screen guard.
    pub require_ready: bool,
    /// chaId -> lastInteraction: when this write happens anyway, each of
    /// those characters keeps the later of its own value and this one.
    pub last_interaction: IndexMap<String, f64>,
}

#[derive(Debug, Clone)]
pub struct ApplyResult {
    pub ok: bool,
    pub rev: String,
    pub changed: Option<Vec<String>>,
    pub refused: Option<String>,
}

impl ApplyResult {
    pub fn to_value(&self) -> Value {
        let mut o = Obj::new();
        o.insert("ok", Value::Bool(self.ok));
        o.insert("rev", Value::from(self.rev.as_str()));
        if let Some(c) = &self.changed {
            o.insert("changed", Value::from(c.iter().map(|s| Value::from(s.as_str())).collect::<Vec<_>>()));
        }
        if let Some(r) = &self.refused {
            o.insert("refused", Value::from(r.as_str()));
        }
        Value::from(o)
    }
}

fn read(host: &mut dyn Host, purpose: ReadPurpose<'_>) -> Result<Entities, String> {
    let t = std::time::Instant::now();
    let e = host.read_entities(purpose)?;
    log::debug!("[Sync] read entities {} ms ({} entities)", t.elapsed().as_millis(), e.len());
    Ok(e)
}

pub fn index(host: &mut dyn Host) -> Result<IndexResult, String> {
    let all = read(host, ReadPurpose::Index)?;
    let t = std::time::Instant::now();
    let entries = refresh(host, &all, None);
    log::debug!("[Sync] index: refresh {} ms", t.elapsed().as_millis());
    Ok(IndexResult { snapshot: None, device_id: host.device_id(), rev: rev_of(&entries), entries })
}

/// Notices (and dates) changes made here since the last index; nothing else.
pub fn notice(host: &mut dyn Host) -> Result<(), String> {
    let all = read(host, ReadPurpose::Index)?;
    refresh(host, &all, None);
    Ok(())
}

/// When this device's user last really changed its data (meta `used` {at, v: 2}).
pub fn last_used_at(host: &mut dyn Host) -> Option<f64> {
    let used = host.get_meta("used")?;
    if used.get("v").as_f64() != Some(2.0) {
        return None;
    }
    used.get("at").as_f64().filter(|a| a.is_finite())
}

pub fn entities(host: &mut dyn Host, ids: &[String]) -> Result<IndexMap<String, Value>, String> {
    let all = read(host, ReadPurpose::Values(ids))?;
    let mut picked = IndexMap::new();
    for id in ids {
        if let Some(v) = all.get(id) {
            picked.insert(id.clone(), v.clone());
        }
    }
    Ok(picked)
}

pub fn apply(host: &mut dyn Host, mut change: Change) -> Result<ApplyResult, String> {
    let t = std::time::Instant::now();
    let lap = |what: &str| log::debug!("[Sync] apply: {what} {} ms", t.elapsed().as_millis());
    let mut all = read(host, ReadPurpose::Apply(&change))?;
    lap("read");
    let before = refresh(host, &all, None);
    lap("refresh");
    let rev = rev_of(&before);
    let changed: Vec<String> = change
        .expect
        .iter()
        .filter(|(id, h)| before.get(id.as_str()).and_then(|e| e.h.as_ref()) != h.as_ref())
        .map(|(id, _)| id.clone())
        .collect();
    if !changed.is_empty() {
        return Ok(ApplyResult { ok: false, rev, changed: Some(changed), refused: None });
    }
    // What this device already holds needs no write.
    change.upserts.retain(|id, u| before.get(id.as_str()).and_then(|e| e.h.as_deref()) != Some(entity_hash(id, &u.v).as_str()));
    if change.upserts.is_empty() && change.removes.is_empty() {
        return Ok(ApplyResult { ok: true, rev, changed: None, refused: None });
    }
    if let Some(guard) = &change.guard {
        if !guard() {
            return Ok(ApplyResult { ok: false, rev, changed: None, refused: Some("screen".into()) });
        }
    }
    // Only other devices' "what I had open" rows: kept apart from the
    // database, which (and every open screen) stays as it is.
    let own = host.device_id();
    let rows_only = change.removes.is_empty() && is_other_devices_rows(change.upserts.keys(), &own) && {
        let rows: IndexMap<String, Value> = change.upserts.iter().map(|(id, u)| (id[7..].to_string(), u.v.clone())).collect();
        host.replace_device_rows(&rows)?
    };
    if !rows_only {
        for id in &change.removes {
            all.shift_remove(id.as_str());
        }
        for (id, u) in change.upserts.iter() {
            all.insert(id.clone(), u.v.clone());
        }
        for (cha, at) in change.last_interaction.iter() {
            if !at.is_finite() {
                continue;
            }
            let id = format!("char:{cha}");
            let Some(value) = all.get(&id) else { continue };
            let Some(body) = value.as_obj().and_then(|o| o.get("body")).and_then(|b| b.as_obj()) else { continue };
            if last_interaction_of(value).is_some_and(|own| own >= *at) {
                continue;
            }
            let mut b = body.clone();
            b.insert("lastInteraction", Value::Num(*at));
            let mut c = value.as_obj().unwrap().clone();
            c.insert("body", Value::from(b));
            all.insert(id, Value::from(c));
        }
        let composed = compose(&all).map_err(|e| e.0)?;
        lap("compose");
        drop(all);
        host.replace_full_db(composed)?;
        lap("replace");
    } else {
        drop(all);
    }
    let after_all = read(host, ReadPurpose::Index)?;
    lap("read after");
    // Every change found now is this write's, not the user's.
    let synced: IndexMap<String, (Option<f64>, Option<f64>)> = change.upserts.iter().map(|(id, u)| (id.clone(), (u.t, u.m))).collect();
    let after = refresh(host, &after_all, Some(&synced));
    lap("refresh after");
    Ok(ApplyResult { ok: true, rev: rev_of(&after), changed: None, refused: None })
}

pub fn get_base(host: &mut dyn Host, peer: &str) -> Option<Base> {
    let stored = host.get_meta(&format!("base/{peer}"))?;
    let o = stored.as_obj()?;
    let mut base = Base::new();
    for (id, h) in o.iter() {
        // Hashes are strings; anything else cannot equal a live hash.
        let h = match h {
            Value::Str(s) => s.to_string(),
            other => crate::jsjson::to_js_string(other),
        };
        base.insert(id.to_string(), h);
    }
    Some(base)
}

pub fn set_base(host: &mut dyn Host, peer: &str, base: &Base) {
    host.set_meta(&format!("base/{peer}"), &base_to_value(base));
}

pub fn base_to_value(base: &Base) -> Value {
    let mut o = Obj::with_capacity(base.len());
    for (id, h) in base.iter() {
        o.insert(id.as_str(), Value::from(h.as_str()));
    }
    Value::from(o)
}

/// Device rows (what each device had open) change by moving around, never
/// by editing: never a change the user made.
fn is_device_row(id: &str) -> bool {
    id.starts_with("device:")
}

/// A character's content without which chat it has selected and when it was
/// last opened (opening a chat is moving around, not a change to it).
fn content_hash_of(id: &str, v: &Value) -> Option<String> {
    if !id.starts_with("char:") {
        return None;
    }
    let o = v.as_obj()?;
    let mut c = o.clone();
    c.remove("selectedChat");
    // Nor when it was last opened.
    if let Some(body) = o.get("body").and_then(|b| b.as_obj()) {
        let mut b = body.clone();
        b.remove("lastInteraction");
        c.insert("body", Value::from(b));
    }
    Some(hash_value(&Value::from(c)))
}

/// Brings the stored index in line with the current entities (#refresh).
///
/// Outside of applying (`synced` None) an entity whose content changed was
/// changed here: `t` = when it was noticed, `m` = when its storage was last
/// written (Host::changed_at, never later than now), and that is this
/// device's last use (meta `used`). Not a change: device rows, a character
/// that only selected another chat, the very first index. Right after
/// applying (`synced`: id -> (t, m) the other device gave), written
/// entities take those times, others that changed keep their `m`, and
/// nothing is a use.
fn refresh(host: &mut dyn Host, entities: &Entities, synced: Option<&IndexMap<String, (Option<f64>, Option<f64>)>>) -> Index {
    let now = host.now();
    let stored = host.get_meta("index").and_then(|v| index_from_value(&v).ok()).unwrap_or_default();
    let first = stored.is_empty();
    let mut next = Index::with_capacity(entities.len());
    let mut changed = false;
    let mut used_at: Option<f64> = None;
    let mut user_stamp = |host: &mut dyn Host, id: &str| -> f64 {
        let stamp = match host.changed_at(id) {
            Some(at) if at.is_finite() && at > 0.0 => at.min(now),
            _ => now,
        };
        used_at = Some(used_at.map_or(stamp, |u: f64| u.max(stamp)));
        stamp
    };
    let hashes = host.hash_entities(entities);
    for ((id, v), h) in entities.iter().zip(hashes) {
        let previous = stored.get(id.as_str());
        let same = previous.is_some_and(|p| p.h.as_deref() == Some(h.as_str()));
        let t = match previous {
            Some(p) if same => p.t,
            _ => Some(synced.and_then(|s| s.get(id.as_str())).and_then(|(t, _)| *t).unwrap_or(now)),
        };
        let f = if id.starts_with("list:") || id.starts_with("chats:") {
            Some(v.get("field").as_str().map(str::to_string))
        } else {
            None
        };
        let k = match previous {
            Some(p) if same && p.k.is_some() => p.k.clone(),
            _ => content_hash_of(id, v),
        };
        let l = if id.starts_with("char:") { last_interaction_of(v) } else { None };
        let mut m = previous.and_then(|p| p.m);
        if !same {
            if let Some(s) = synced {
                if let Some((_, sm)) = s.get(id.as_str()) {
                    m = *sm;
                }
            } else if is_device_row(id) || (first && previous.is_none()) {
                // Not a change the user made, or nothing to compare with.
            } else if previous.is_none() || previous.is_some_and(|p| p.h.is_none()) || k.is_none() {
                m = Some(user_stamp(host, id));
            } else if previous.and_then(|p| p.k.as_ref()).is_some_and(|pk| Some(pk) != k.as_ref()) {
                // (A character from before 0.6.0 has no k: its hash changed
                // with the hashing rules, so it cannot tell a change.)
                m = Some(user_stamp(host, id));
            }
        }
        let entry = Entry { h: Some(h), t, f, m, k, l };
        if previous != Some(&entry) {
            changed = true;
        }
        next.insert(id.clone(), entry);
    }
    for (id, previous) in stored.iter() {
        if next.contains_key(id.as_str()) {
            continue;
        }
        if previous.h.is_none() {
            // `now - undefined > TTL` is false in JS: an entry without t stays.
            if let Some(t) = previous.t {
                if now - t > TOMBSTONE_TTL_MS {
                    changed = true;
                    continue;
                }
            }
            next.insert(id.clone(), previous.clone());
            continue;
        }
        changed = true;
        let m = if synced.is_none() && !is_device_row(id) { Some(user_stamp(host, id)) } else { None };
        next.insert(id.clone(), Entry { h: None, t: Some(now), f: None, m, k: None, l: None });
    }
    if changed {
        host.set_meta("index", &index_to_stored_value(&next));
    }
    if let Some(at) = used_at {
        if at > last_used_at(host).unwrap_or(0.0) {
            let mut o = Obj::new();
            o.insert("at", Value::Num(at));
            o.insert("v", Value::Num(2.0));
            host.set_meta("used", &Value::from(o));
        }
    }
    // What other devices see: no `k`.
    for e in next.values_mut() {
        e.k = None;
    }
    next
}

/// revOf: hash of the sorted live (id, hash) pairs.
pub fn rev_of(entries: &Index) -> String {
    let mut pairs: Vec<(&str, &str)> = entries.iter().filter_map(|(id, e)| e.h.as_deref().map(|h| (id.as_str(), h))).collect();
    pairs.sort_by(|a, b| js_cmp(a.0, b.0));
    let v = Value::from(pairs.into_iter().map(|(id, h)| Value::from(vec![Value::from(id), Value::from(h)])).collect::<Vec<_>>());
    hash_value(&v)
}

/// In-memory host for tests (`createMemoryHost`): replace round-trips through JSON.
pub struct MemoryHost {
    pub device_id: String,
    pub db: Value,
    pub now: std::sync::Arc<std::sync::atomic::AtomicI64>,
    pub meta: std::collections::HashMap<String, Vec<u8>>,
    /// When the storage was last written (`changedAt`); None: now.
    pub written: Option<std::sync::Arc<std::sync::atomic::AtomicI64>>,
    /// Some: other devices' risuPostDevices rows are kept here, apart from
    /// `db` (like the server's meta `devices`); `writes` counts db writes.
    pub rows: Option<IndexMap<String, Value>>,
    pub writes: usize,
}

impl MemoryHost {
    pub fn new(device_id: &str, db: Value, now: std::sync::Arc<std::sync::atomic::AtomicI64>) -> MemoryHost {
        MemoryHost { device_id: device_id.into(), db: json_clone(&db), now, meta: Default::default(), written: None, rows: None, writes: 0 }
    }
}

pub fn json_clone(v: &Value) -> Value {
    crate::jsjson::parse(&crate::jsjson::to_vec(v)).unwrap_or(Value::Null)
}

impl Host for MemoryHost {
    fn device_id(&self) -> String {
        self.device_id.clone()
    }
    fn now(&self) -> f64 {
        self.now.load(std::sync::atomic::Ordering::SeqCst) as f64
    }
    fn read_full_db(&mut self) -> Result<Value, String> {
        let mut db = if self.db.is_nullish() { Value::new_obj() } else { self.db.clone() };
        if let Some(rows) = self.rows.as_ref().filter(|r| !r.is_empty()) {
            let mut all = db.get("risuPostDevices").as_obj().cloned().unwrap_or_default();
            for (id, row) in rows {
                all.insert(id.as_str(), row.clone());
            }
            db.set("risuPostDevices", Value::from(all));
        }
        Ok(db)
    }
    fn replace_full_db(&mut self, db: Value) -> Result<(), String> {
        self.writes += 1;
        let mut db = json_clone(&db);
        if self.rows.is_some() {
            let all = db.get("risuPostDevices").as_obj().cloned().unwrap_or_default();
            let mut others = IndexMap::new();
            let mut own = None;
            for (id, row) in all.iter() {
                if id.as_str() == self.device_id {
                    own = Some(row.clone());
                } else {
                    others.insert(id.to_string(), row.clone());
                }
            }
            self.rows = Some(others);
            match own {
                Some(row) => {
                    let mut o = Obj::new();
                    o.insert(self.device_id.as_str(), row);
                    db.set("risuPostDevices", Value::from(o));
                }
                None => {
                    db.delete("risuPostDevices");
                }
            }
        }
        self.db = db;
        Ok(())
    }
    fn replace_device_rows(&mut self, rows: &IndexMap<String, Value>) -> Result<bool, String> {
        let Some(mine) = self.rows.as_mut() else { return Ok(false) };
        for (id, row) in rows {
            mine.insert(id.clone(), json_clone(row));
        }
        Ok(true)
    }
    fn get_meta(&mut self, key: &str) -> Option<Value> {
        self.meta.get(key).and_then(|b| crate::jsjson::parse(b).ok())
    }
    fn set_meta(&mut self, key: &str, v: &Value) {
        self.meta.insert(key.to_string(), crate::jsjson::to_vec(v));
    }
    fn changed_at(&mut self, _id: &str) -> Option<f64> {
        self.written.as_ref().map(|w| w.load(std::sync::atomic::Ordering::SeqCst) as f64)
    }
}
