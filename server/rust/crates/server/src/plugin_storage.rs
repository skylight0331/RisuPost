//! plugin-storage-store.cjs: `pluginCustomStorage` as kv rows
//! `plugin-storage/<base64url(key)>` (UTF-8 JSON), migration out of the DB
//! blob, and the content-addressed snapshot maps that travel with every DB
//! snapshot. Functions take a connection so callers can compose them inside
//! one [`crate::kv::Kv::tx`].

use crate::jsjson;
use crate::kv::{raw, KvResult};
use crate::value::Value;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use rusqlite::Connection;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};

pub const PREFIX: &str = "plugin-storage/";
pub const MARKER_KEY: &str = "plugin-storage/__migrated__";
pub const SNAPSHOT_PREFIX: &str = "plugin-storage-snapshot/";
pub const BLOB_PREFIX: &str = "plugin-storage-blob/";

pub fn encode_key(k: &str) -> String {
    URL_SAFE_NO_PAD.encode(k.as_bytes())
}

/// Node `Buffer.from(b64, 'base64')` after `-`→`+`, `_`→`/` (lenient).
pub fn decode_key(kv_key: &str) -> String {
    let enc = kv_key.strip_prefix(PREFIX).unwrap_or(kv_key);
    let b64: String = enc.chars().map(|c| match c {
        '-' => '+',
        '_' => '/',
        c => c,
    }).collect();
    let bytes = crate::auth::node_b64url_decode(&b64);
    let _ = STANDARD;
    String::from_utf8_lossy(&bytes).into_owned()
}

pub fn kv_key_for(k: &str) -> String {
    format!("{PREFIX}{}", encode_key(k))
}

/// `JSON.stringify(value)` ("null" for undefined).
pub fn serialize_value(v: &Value) -> Vec<u8> {
    jsjson::to_vec(v)
}

pub fn list(c: &Connection) -> KvResult<Vec<(String, i64)>> {
    Ok(raw::list_with_sizes(c, PREFIX)?.into_iter().filter(|(k, _)| k != MARKER_KEY).map(|(k, s)| (decode_key(&k), s)).collect())
}

/// One snapshot of the metadata used by /sync/version. Reading the time in
/// the same range scan also keeps the size and time from different writes
/// from being paired when a plugin saves during a probe.
pub fn list_versioned(c: &Connection) -> KvResult<Vec<(String, i64, Option<i64>)>> {
    let mut stmt = c.prepare_cached(
        "SELECT key, LENGTH(value), updated_at FROM kv WHERE key >= ? AND key < ? AND key <> ? ORDER BY key",
    )?;
    let rows = stmt.query_map([PREFIX, "plugin-storage0", MARKER_KEY], |r| {
        Ok((decode_key(&r.get::<_, String>(0)?), r.get::<_, Option<i64>>(1)?.unwrap_or(0), r.get::<_, Option<i64>>(2)?))
    })?;
    rows.collect()
}

/// `GET /api/plugin-storage/all` body: one `JSON.stringify([key, text])` line
/// per row in kv order (= [`entries_raw`]), produced on a reader thread over
/// its own read-only connection and one read transaction, handed over a
/// bounded channel (back-pressure; a dropped body ends the thread). Memory
/// stays at a few rows however large the store is (Node streams it too).
pub fn ndjson_stream(db_path: &std::path::Path) -> Result<axum::body::Body, String> {
    use rusqlite::types::ValueRef;
    use rusqlite::OpenFlags;
    let conn = Connection::open_with_flags(db_path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX).map_err(|e| e.to_string())?;
    conn.busy_timeout(std::time::Duration::from_millis(5000)).map_err(|e| e.to_string())?;
    conn.execute_batch("BEGIN").map_err(|e| e.to_string())?;
    // Take the read snapshot now (BEGIN is deferred), before the handler returns.
    conn.query_row("SELECT 1 FROM kv LIMIT 1", [], |_| Ok(())).optional_ok().map_err(|e| e.to_string())?;
    let (tx, rx) = tokio::sync::mpsc::channel::<std::io::Result<bytes::Bytes>>(4);
    std::thread::Builder::new()
        .name("plugin-storage-all".into())
        .spawn(move || {
            let run = || -> Result<(), String> {
                let mut stmt = conn.prepare("SELECT key, value FROM kv WHERE key >= ? AND key < ?").map_err(|e| e.to_string())?;
                let mut rows = stmt.query(rusqlite::params![PREFIX, "plugin-storage0"]).map_err(|e| e.to_string())?;
                let mut buf: Vec<u8> = Vec::with_capacity(64 * 1024);
                while let Some(r) = rows.next().map_err(|e| e.to_string())? {
                    let key: String = r.get(0).map_err(|e| e.to_string())?;
                    if key == MARKER_KEY {
                        continue;
                    }
                    let v = match r.get_ref(1).map_err(|e| e.to_string())? {
                        ValueRef::Blob(b) | ValueRef::Text(b) => String::from_utf8_lossy(b),
                        _ => continue,
                    };
                    buf.push(b'[');
                    buf.extend_from_slice(jsjson::quote(&decode_key(&key)).as_bytes());
                    buf.push(b',');
                    buf.extend_from_slice(jsjson::quote(&v).as_bytes());
                    buf.extend_from_slice(b"]\n");
                    if buf.len() >= 64 * 1024 {
                        let piece = bytes::Bytes::from(std::mem::replace(&mut buf, Vec::with_capacity(64 * 1024)));
                        if tx.blocking_send(Ok(piece)).is_err() {
                            return Ok(());
                        }
                    }
                }
                if !buf.is_empty() {
                    let _ = tx.blocking_send(Ok(bytes::Bytes::from(buf)));
                }
                Ok(())
            };
            if let Err(e) = run() {
                let _ = tx.blocking_send(Err(std::io::Error::other(e)));
            }
        })
        .map_err(|e| e.to_string())?;
    let stream = futures_util::stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|r| (r, rx)) });
    Ok(axum::body::Body::from_stream(stream))
}

trait OptionalOk {
    fn optional_ok(self) -> rusqlite::Result<()>;
}
impl OptionalOk for rusqlite::Result<()> {
    fn optional_ok(self) -> rusqlite::Result<()> {
        match self {
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(()),
            r => r,
        }
    }
}

/// Every value as (key, JSON text) in kv order.
/// A single ordered read snapshot. Typical plugin rows are ordinary blobs,
/// so hand a borrowed slice to the caller; legacy chunks use the kv decoder.
pub fn visit_raw(c: &Connection, mut visit: impl FnMut(String, &[u8])) -> KvResult<()> {
    use rusqlite::types::ValueRef;
    let mut stmt = c.prepare_cached("SELECT key, value FROM kv WHERE key >= ? AND key < ? AND key <> ? ORDER BY key")?;
    let mut rows = stmt.query([PREFIX, "plugin-storage0", MARKER_KEY])?;
    while let Some(r) = rows.next()? {
        let key: String = r.get(0)?;
        let name = decode_key(&key);
        match r.get_ref(1)? {
            ValueRef::Blob(bytes) if bytes != crate::kv::CHUNK_MARKER => visit(name, bytes),
            ValueRef::Text(bytes) => visit(name, bytes),
            _ => if let Some(bytes) = raw::get(c, &key)? { visit(name, &bytes); },
        }
    }
    Ok(())
}

pub fn entries_raw(c: &Connection) -> KvResult<Vec<(String, String)>> {
    let mut out = Vec::new();
    visit_raw(c, |key, bytes| out.push((key, String::from_utf8_lossy(bytes).into_owned())))?;
    Ok(out)
}

pub fn get(c: &Connection, k: &str) -> KvResult<Option<Value>> {
    Ok(raw::get(c, &kv_key_for(k))?.map(|v| jsjson::parse(&v).unwrap_or(Value::Null)))
}
pub fn set(c: &Connection, k: &str, v: &Value) -> KvResult<()> {
    raw::set(c, &kv_key_for(k), &serialize_value(v), usize::MAX)
}
pub fn remove(c: &Connection, k: &str) -> KvResult<()> {
    raw::del(c, &kv_key_for(k))
}
pub fn is_migrated(c: &Connection) -> KvResult<bool> {
    Ok(raw::get(c, MARKER_KEY)?.is_some())
}

pub struct Migration {
    pub migrated: bool,
    pub keys: usize,
    pub bytes: usize,
}

/// Writes every entry of `storage` (an already-normalized `pluginCustomStorage`
/// object) into `kv` inside an existing transaction (used by single-pass backup
/// import after clearing `PREFIX`).
pub fn write_from_obj_in(c: &Connection, storage: &crate::value::Obj) -> KvResult<Migration> {
    if storage.is_empty() {
        return Ok(Migration { migrated: false, keys: 0, bytes: 0 });
    }
    let mut keys = 0usize;
    let mut bytes = 0usize;
    for (k, v) in storage.iter() {
        let kk = kv_key_for(k);
        let buf = serialize_value(v);
        raw::set(c, &kk, &buf, usize::MAX)?;
        keys += 1;
        bytes += buf.len();
    }
    let marker = format!(r#"{{"version":1,"at":{},"keys":{keys}}}"#, crate::auth::now_ms());
    raw::set(c, MARKER_KEY, marker.as_bytes(), usize::MAX)?;
    Ok(Migration { migrated: true, keys, bytes })
}

/// migrateFromDb (one transaction, verified). `snapshot` runs first on a
/// first migration. Caller empties `pluginCustomStorage` when `migrated`.
pub fn migrate_from_db(kv: &crate::kv::Kv, db: &Value, kv_wins_on_remigration: bool, snapshot: impl FnOnce()) -> Result<Migration, String> {
    let Some(storage) = db.get("pluginCustomStorage").as_obj() else {
        return Ok(Migration { migrated: false, keys: 0, bytes: 0 });
    };
    if storage.is_empty() {
        return Ok(Migration { migrated: false, keys: 0, bytes: 0 });
    }
    let remigration = kv.tx(|c| is_migrated(c)).map_err(|e| e.to_string())?;
    if !remigration {
        snapshot();
    }
    kv.tx(|c| {
        let mut expected: Vec<(String, usize)> = Vec::new();
        let mut bytes = 0usize;
        let mut keys = 0usize;
        for (k, v) in storage.iter() {
            let kk = kv_key_for(k);
            if remigration && kv_wins_on_remigration && raw::get(c, &kk)?.is_some() {
                continue;
            }
            keys += 1;
            let buf = serialize_value(v);
            raw::set(c, &kk, &buf, usize::MAX)?;
            bytes += buf.len();
            expected.push((kk, buf.len()));
        }
        let actual: HashMap<String, i64> = raw::list_with_sizes(c, PREFIX)?.into_iter().collect();
        for (k, size) in &expected {
            match actual.get(k) {
                Some(&got) if got as usize == *size => {}
                Some(got) => return Err(rusqlite::Error::ToSqlConversionFailure(format!("plugin-storage migration: size mismatch for {k} ({got} != {size})").into())),
                None => return Err(rusqlite::Error::ToSqlConversionFailure(format!("plugin-storage migration: key missing after write ({k})").into())),
            }
        }
        let marker = format!(r#"{{"version":1,"at":{},"keys":{keys}}}"#, crate::auth::now_ms());
        raw::set(c, MARKER_KEY, marker.as_bytes(), usize::MAX)?;
        Ok(Migration { migrated: true, keys, bytes })
    })
    .map_err(|e| e.to_string())
}

// ── snapshots ────────────────────────────────────────────────────────────

fn map_key(id: &str) -> String {
    format!("{SNAPSHOT_PREFIX}{id}")
}
fn legacy_prefix(id: &str) -> String {
    format!("{SNAPSHOT_PREFIX}{id}/")
}

/// snapshotTo: content-addressed copy of the live plugin rows.
pub fn snapshot_to(c: &Connection, id: &str) -> KvResult<()> {
    raw::del_prefix(c, &legacy_prefix(id))?;
    let mut entries: Vec<Value> = Vec::new();
    let mut marker = Value::Null;
    for (k, _) in raw::list_with_sizes(c, PREFIX)? {
        let Some(v) = raw::get(c, &k)? else { continue };
        if k == MARKER_KEY {
            marker = Value::from(String::from_utf8_lossy(&v).into_owned());
            continue;
        }
        let sha = hex::encode(Sha256::digest(&v));
        raw::insert_ignore(c, &format!("{BLOB_PREFIX}{sha}"), &v)?;
        entries.push(Value::from(vec![Value::from(&k[PREFIX.len()..]), Value::from(sha)]));
    }
    let map = crate::jsobj! {"v" => 2.0, "marker" => marker, "entries" => entries};
    raw::set(c, &map_key(id), &jsjson::to_vec(&map), usize::MAX)
}

fn read_map(c: &Connection, id: &str) -> KvResult<Option<Value>> {
    Ok(raw::get(c, &map_key(id))?.and_then(|v| jsjson::parse(&v).ok()).filter(|m| m.get("entries").is_arr()))
}

/// restoreFrom: replace the live plugin rows with the snapshot's.
pub fn restore_from(c: &Connection, id: &str) -> KvResult<()> {
    let map = read_map(c, id)?;
    raw::del_prefix(c, PREFIX)?;
    let Some(map) = map else {
        // legacy layout: copy rows under the snapshot prefix
        for (k, _) in raw::list_with_sizes(c, &legacy_prefix(id))? {
            if let Some(v) = raw::get(c, &k)? {
                raw::set(c, &format!("{PREFIX}{}", &k[legacy_prefix(id).len()..]), &v, usize::MAX)?;
            }
        }
        return Ok(());
    };
    for e in map.get("entries").as_arr().unwrap().iter() {
        let (enc, sha) = (e.at(0).as_str().unwrap_or(""), e.at(1).as_str().unwrap_or(""));
        let Some(v) = raw::get(c, &format!("{BLOB_PREFIX}{sha}"))? else {
            return Err(rusqlite::Error::ToSqlConversionFailure(format!("plugin-storage snapshot {id}: blob {sha} missing for key {enc}").into()));
        };
        raw::set(c, &format!("{PREFIX}{enc}"), &v, usize::MAX)?;
    }
    if let Some(m) = map.get("marker").as_str() {
        raw::set(c, MARKER_KEY, m.as_bytes(), usize::MAX)?;
    }
    Ok(())
}

/// gcBlobs: drop maps whose DB snapshot is gone, then unreferenced blobs.
pub fn gc_blobs(c: &Connection) -> KvResult<usize> {
    let mut referenced: HashSet<String> = HashSet::new();
    for (k, _) in raw::list_with_sizes(c, SNAPSHOT_PREFIX)? {
        let id = &k[SNAPSHOT_PREFIX.len()..];
        if id.contains('/') {
            continue;
        }
        if raw::list_with_sizes(c, &format!("database/dbbackup-{id}.bin"))?.is_empty() {
            raw::del(c, &k)?;
            raw::del_prefix(c, &legacy_prefix(id))?;
            continue;
        }
        if let Some(m) = read_map(c, id)? {
            for e in m.get("entries").as_arr().unwrap().iter() {
                if let Some(s) = e.at(1).as_str() {
                    referenced.insert(s.to_string());
                }
            }
        }
    }
    let mut removed = 0;
    for (k, _) in raw::list_with_sizes(c, BLOB_PREFIX)? {
        if !referenced.contains(&k[BLOB_PREFIX.len()..]) {
            raw::del(c, &k)?;
            removed += 1;
        }
    }
    Ok(removed)
}

pub fn drop_snapshot(c: &Connection, id: &str) -> KvResult<()> {
    raw::del(c, &map_key(id))?;
    raw::del_prefix(c, &legacy_prefix(id))?;
    gc_blobs(c)?;
    Ok(())
}

/// snapshotSizer: id → (marginal bytes, logical bytes).
pub fn snapshot_sizes(c: &Connection) -> KvResult<HashMap<String, (i64, i64)>> {
    let mut maps: Vec<(String, i64, Vec<String>)> = Vec::new();
    for (k, size) in raw::list_with_sizes(c, SNAPSHOT_PREFIX)? {
        let id = k[SNAPSHOT_PREFIX.len()..].to_string();
        if id.contains('/') {
            continue;
        }
        let shas = read_map(c, &id)?
            .map(|m| m.get("entries").as_arr().unwrap().iter().filter_map(|e| e.at(1).as_str().map(str::to_string)).collect())
            .unwrap_or_default();
        maps.push((id, size, shas));
    }
    let sizes: HashMap<String, i64> = raw::list_with_sizes(c, BLOB_PREFIX)?.into_iter().map(|(k, s)| (k[BLOB_PREFIX.len()..].to_string(), s)).collect();
    let mut referrers: HashMap<&str, usize> = HashMap::new();
    let uniq: Vec<HashSet<&str>> = maps.iter().map(|(_, _, s)| s.iter().map(|x| x.as_str()).collect()).collect();
    for set in &uniq {
        for s in set {
            *referrers.entry(s).or_default() += 1;
        }
    }
    let mut out = HashMap::new();
    for ((id, size, shas), set) in maps.iter().zip(uniq.iter()) {
        let mut bytes = *size;
        for s in set {
            if referrers.get(s) == Some(&1) {
                bytes += sizes.get(*s).copied().unwrap_or(0);
            }
        }
        let logical = size + shas.iter().map(|s| sizes.get(s).copied().unwrap_or(0)).sum::<i64>();
        out.insert(id.clone(), (bytes, logical));
    }
    Ok(out)
}

pub fn legacy_snapshot_bytes(c: &Connection, id: &str) -> KvResult<i64> {
    Ok(raw::list_with_sizes(c, &legacy_prefix(id))?.iter().map(|(_, s)| s).sum())
}

/// Upstream reserved keys (upstream-plugin-storage.cjs RESERVED_KEYS).
pub const RESERVED_KEYS: [&str; 2] = ["_coldpluginIndex", "_coldplugin"];

pub fn has_reserved_keys(storage: &Value) -> bool {
    storage.as_obj().map(|o| RESERVED_KEYS.iter().any(|k| o.contains_key(k))).unwrap_or(false)
}

/// Outcome of folding upstream cold plugin storage back into plain keys.
pub struct UpstreamResolved {
    pub assign: Vec<(String, Value)>,
    pub record: Option<Value>,
    pub restored: usize,
    pub failed: usize,
}

/// resolveUpstreamPluginStorage (upstream-plugin-storage.cjs). `read_cold`
/// returns Ok(None) when an item does not exist, Err when it cannot be read.
pub fn resolve_upstream(storage: &Value, read_cold: &dyn Fn(&str) -> Result<Option<Value>, String>, is_present: &dyn Fn(&str) -> bool, source: &str) -> UpstreamResolved {
    use crate::value::Obj;
    let mut assign: Vec<(String, Value)> = Vec::new();
    let mut assigned: HashSet<String> = HashSet::new();
    let mut record = Obj::new();
    record.insert("source", Value::from(source));
    record.insert("at", Value::Num(crate::auth::now_ms() as f64));
    let mut failed = 0;
    let mut keep = false;
    let reserved = |k: &str| RESERVED_KEYS.contains(&k);
    // key → (large id | json text)
    let mut index: Vec<(String, Result<String, String>)> = Vec::new();
    if storage.has("_coldpluginIndex") {
        let pointer = storage.get("_coldpluginIndex");
        record.insert("pointer", pointer.clone());
        keep = true;
        match pointer.as_str().filter(|s| !s.is_empty()) {
            None => {
                record.insert("pointerError", Value::from("invalid pointer"));
                failed += 1;
            }
            Some(p) => {
                let read = (|| -> Result<(Vec<(String, Result<String, String>)>, usize), String> {
                    let idx = read_cold(p)?.ok_or_else(|| "index item not found".to_string())?;
                    if !idx.is_obj() || idx.get("type").as_str() != Some("risu-plugin-storage-index") {
                        return Err("not a plugin storage index".into());
                    }
                    if idx.get("version").as_f64() != Some(1.0) {
                        return Err(format!("unsupported index version {}", crate::jsjson::to_js_string(idx.get("version"))));
                    }
                    let (Some(entries), Some(trash)) = (idx.get("entries").as_arr(), idx.get("trash").as_arr()) else { return Err("malformed index".into()) };
                    let mut out: Vec<(String, Result<String, String>)> = Vec::new();
                    for e in entries.iter() {
                        let Some(k) = e.get("k").as_str() else { continue };
                        let v = if let Some(l) = e.get("l").as_str() {
                            Ok(l.to_string())
                        } else if let Some(sv) = e.get("s").as_str() {
                            Err(sv.to_string())
                        } else {
                            continue;
                        };
                        out.retain(|(x, _)| x != k);
                        out.push((k.to_string(), v));
                    }
                    Ok((out, trash.len()))
                })();
                match read {
                    Ok((e, t)) => {
                        index = e;
                        record.insert("trashCount", Value::Num(t as f64));
                    }
                    Err(e) => {
                        record.insert("pointerError", Value::from(e));
                        failed += 1;
                    }
                }
            }
        }
    }
    let mut shadowed_index: Vec<String> = Vec::new();
    let mut failed_entries: Vec<Value> = Vec::new();
    for (k, e) in &index {
        if reserved(k) {
            continue;
        }
        if is_present(k) {
            shadowed_index.push(k.clone());
            continue;
        }
        let v = match e {
            Ok(large) => read_cold(large).ok().flatten(),
            Err(json) => crate::jsjson::parse(json.as_bytes()).ok(),
        };
        match v {
            Some(v) => {
                assign.push((k.clone(), v));
                assigned.insert(k.clone());
            }
            None => {
                failed_entries.push(match e {
                    Ok(l) => crate::jsobj! {"k" => k.as_str(), "l" => l.as_str()},
                    Err(_) => crate::jsobj! {"k" => k.as_str()},
                });
                failed += 1;
            }
        }
    }
    let mut legacy_failed = Obj::new();
    let mut shadowed_legacy: Vec<String> = Vec::new();
    if storage.has("_coldplugin") {
        let m = storage.get("_coldplugin");
        match m.as_obj() {
            None => {
                record.insert("invalidLegacyMap", m.clone());
                keep = true;
            }
            Some(map) => {
                for (k, id) in map.iter() {
                    if reserved(k) {
                        continue;
                    }
                    if index.iter().any(|(x, _)| x == k.as_str()) || assigned.contains(k.as_str()) || is_present(k) {
                        shadowed_legacy.push(k.to_string());
                        continue;
                    }
                    let v = id.as_str().filter(|s| !s.is_empty()).and_then(|i| read_cold(i).ok().flatten());
                    match v {
                        None => {
                            legacy_failed.insert(k.clone(), id.clone());
                            failed += 1;
                        }
                        Some(v) => {
                            assign.push((k.to_string(), v));
                            assigned.insert(k.to_string());
                        }
                    }
                }
            }
        }
    }
    let sample = |v: &Vec<String>| Value::from(v.iter().take(200).map(|s| Value::from(s.as_str())).collect::<Vec<_>>());
    if !failed_entries.is_empty() {
        record.insert("failedEntries", Value::from(failed_entries));
    }
    if !legacy_failed.is_empty() {
        record.insert("legacyFailed", Value::from(legacy_failed));
    }
    if !shadowed_index.is_empty() {
        record.insert("shadowedIndexCount", Value::Num(shadowed_index.len() as f64));
        record.insert("shadowedIndexKeys", sample(&shadowed_index));
    }
    if !shadowed_legacy.is_empty() {
        record.insert("shadowedLegacyCount", Value::Num(shadowed_legacy.len() as f64));
        record.insert("shadowedLegacyKeys", sample(&shadowed_legacy));
    }
    if failed > 0 || !shadowed_index.is_empty() || !shadowed_legacy.is_empty() {
        keep = true;
    }
    let restored = assign.len();
    UpstreamResolved { assign, record: keep.then(|| Value::from(record)), restored, failed }
}
