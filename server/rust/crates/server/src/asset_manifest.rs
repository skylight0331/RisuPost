//! Lazy asset manifests: assetManifestStore.cjs + assetManifestMigration.cjs.
//! Large `[name, path, ext?]` tuple arrays (module `assets`, character
//! `additionalAssets`, persona `embeddedModule.assets`) live in SQLite tables
//! of risuai.db; the client view carries a descriptor instead.

#[cfg(test)]
#[path = "asset_manifest_tests.rs"]
mod tests;

use crate::lock::LockExt;
use crate::jsjson;
use crate::kv::Kv;
use crate::value::{Obj, Value};
use rusqlite::{params, OptionalExtension};
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap};
use std::io::{Read, Write};
use std::sync::{Arc, Mutex};

pub const FORMAT_VERSION: i64 = 1;
#[cfg(any(target_os = "android", target_os = "ios"))]
const DEFAULT_CACHE_BYTES: usize = 12 * 1024 * 1024;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
const DEFAULT_CACHE_BYTES: usize = 64 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct ManifestError {
    pub code: &'static str,
    pub message: String,
    pub current: Option<Value>,
}
impl std::fmt::Display for ManifestError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}
impl std::error::Error for ManifestError {}

fn verr(m: impl Into<String>) -> ManifestError {
    ManifestError { code: "MANIFEST_VALIDATION", message: m.into(), current: None }
}
fn ierr(m: impl Into<String>) -> ManifestError {
    ManifestError { code: "MANIFEST_ERROR", message: m.into(), current: None }
}
impl From<rusqlite::Error> for ManifestError {
    fn from(e: rusqlite::Error) -> Self {
        ierr(e.to_string())
    }
}

pub fn assert_owner(kind: &str, owner: &str) -> Result<(), ManifestError> {
    if !matches!(kind, "module" | "character" | "persona-module") {
        return Err(verr(format!("Unsupported asset manifest owner kind: {kind}")));
    }
    if owner.is_empty() {
        return Err(verr("Asset manifest owner id is required"));
    }
    Ok(())
}

pub fn assert_items(items: &[Value]) -> Result<(), ManifestError> {
    for (i, it) in items.iter().enumerate() {
        let Some(t) = it.as_arr().filter(|t| (2..=3).contains(&t.len())) else {
            return Err(verr(format!("Invalid asset tuple at index {i}")));
        };
        if t[0].as_str().is_none() || t[1].as_str().is_none() {
            return Err(verr(format!("Invalid asset tuple strings at index {i}")));
        }
        if t.len() == 3 && !t[2].is_nullish() && t[2].as_str().is_none() {
            return Err(verr(format!("Invalid asset tuple extension at index {i}")));
        }
    }
    Ok(())
}

pub fn manifest_id_for(kind: &str, owner: &str, content_hash: &str) -> String {
    hex::encode(Sha256::digest(format!("{kind}\0{owner}\0{content_hash}").as_bytes()))
}

fn compress_items(raw: &[u8]) -> Result<Vec<u8>, ManifestError> {
    let mut e = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::new(3));
    e.write_all(raw).map_err(|e| ierr(e.to_string()))?;
    e.finish().map_err(|e| ierr(e.to_string()))
}

fn decode_items(payload: &[u8], expected: &str) -> Result<(Arc<Vec<Value>>, usize), ManifestError> {
    let mut raw = Vec::new();
    flate2::read::DeflateDecoder::new(payload).read_to_end(&mut raw).map_err(|e| ierr(format!("inflate: {e}")))?;
    let hash = hex::encode(Sha256::digest(&raw));
    if !expected.is_empty() && hash != expected {
        return Err(ierr(format!("Asset manifest checksum mismatch: expected {expected}, got {hash}")));
    }
    let v = jsjson::parse(&raw).map_err(ierr)?;
    let items = v.as_arr().cloned().ok_or_else(|| verr("Asset manifest items must be an array"))?;
    assert_items(&items)?;
    Ok((Arc::new(items), raw.len()))
}

struct Row {
    manifest_id: String,
    owner_kind: String,
    owner_id: String,
    format_version: i64,
    item_count: i64,
    content_hash: String,
    raw_bytes: i64,
    payload: Vec<u8>,
}

fn validate_row(row: &Row) -> Result<(Arc<Vec<Value>>, usize), ManifestError> {
    if row.format_version != FORMAT_VERSION {
        return Err(ierr(format!("Unsupported asset manifest version: {}", row.format_version)));
    }
    if row.manifest_id != manifest_id_for(&row.owner_kind, &row.owner_id, &row.content_hash) {
        return Err(ierr(format!("Asset manifest identity mismatch: {}", row.manifest_id)));
    }
    let (items, raw) = decode_items(&row.payload, &row.content_hash)?;
    if items.len() as i64 != row.item_count || raw as i64 != row.raw_bytes {
        return Err(ierr(format!("Asset manifest metadata mismatch: {}", row.manifest_id)));
    }
    Ok((items, raw))
}

/// `{id, version, count, sha256}`
pub fn descriptor(id: &str, count: i64, sha: &str) -> Value {
    crate::jsobj! {"id" => id, "version" => FORMAT_VERSION as f64, "count" => count as f64, "sha256" => sha}
}

#[derive(Clone)]
struct CachedItems {
    items: Arc<Vec<Value>>,
    raw: usize,
    payload_hash: [u8; 32],
    ticket: u64,
}

#[derive(Default)]
struct Lru {
    map: HashMap<String, CachedItems>,
    order: BTreeMap<u64, String>,
    bytes: usize,
    clock: u64,
}

impl Lru {
    fn remove(&mut self, id: &str) {
        if let Some(entry) = self.map.remove(id) {
            self.bytes -= entry.raw;
            self.order.remove(&entry.ticket);
        }
    }
    fn put(&mut self, id: &str, mut value: CachedItems, limit: usize) {
        if value.raw > limit || limit == 0 { return; }
        self.remove(id);
        self.clock += 1;
        value.ticket = self.clock;
        self.bytes += value.raw;
        self.order.insert(self.clock, id.to_owned());
        self.map.insert(id.to_owned(), value);
        while self.bytes > limit {
            let Some((_, old)) = self.order.pop_first() else { break };
            self.remove(&old);
        }
    }
    fn get(&mut self, id: &str) -> Option<CachedItems> {
        let value = self.map.get_mut(id)?;
        self.order.remove(&value.ticket);
        self.clock += 1;
        value.ticket = self.clock;
        self.order.insert(self.clock, id.to_owned());
        Some(value.clone())
    }
}

#[derive(Default)]
struct ManifestChanges {
    stale: Vec<String>,
    pending: Lru,
}

pub struct AssetManifestStore {
    kv: Arc<Kv>,
    max_cache: usize,
    cache: Mutex<Lru>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Activate {
    No,
    Yes,
    /// Reading canonical database.bin: only move the live pointer when the content differs.
    Reconcile,
}

impl AssetManifestStore {
    pub fn new(kv: Arc<Kv>, max_cache: Option<usize>) -> rusqlite::Result<Self> {
        kv.lock().execute_batch(
            "CREATE TABLE IF NOT EXISTS asset_manifests (
        manifest_id   TEXT    PRIMARY KEY,
        owner_kind    TEXT    NOT NULL,
        owner_id      TEXT    NOT NULL,
        format_version INTEGER NOT NULL,
        item_count    INTEGER NOT NULL,
        content_hash  TEXT    NOT NULL,
        raw_bytes     INTEGER NOT NULL,
        payload       BLOB    NOT NULL,
        created_at    INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_asset_manifests_owner
        ON asset_manifests(owner_kind, owner_id, created_at DESC);
      CREATE TABLE IF NOT EXISTS asset_manifest_live (
        owner_kind   TEXT NOT NULL,
        owner_id     TEXT NOT NULL,
        manifest_id  TEXT NOT NULL,
        updated_at   INTEGER NOT NULL,
        PRIMARY KEY(owner_kind, owner_id),
        FOREIGN KEY(manifest_id) REFERENCES asset_manifests(manifest_id)
      );
      CREATE TABLE IF NOT EXISTS asset_manifest_migration (
        owner_kind   TEXT NOT NULL,
        owner_id     TEXT NOT NULL,
        manifest_id  TEXT,
        source_hash  TEXT,
        item_count   INTEGER NOT NULL DEFAULT 0,
        status       TEXT NOT NULL,
        error        TEXT,
        updated_at   INTEGER NOT NULL,
        PRIMARY KEY(owner_kind, owner_id)
      );",
        )?;
        Ok(AssetManifestStore { kv, max_cache: max_cache.unwrap_or(DEFAULT_CACHE_BYTES), cache: Mutex::new(Lru::default()) })
    }

    // The cache is keyed by a digest of the uncompressed content. During
    // hydration we also check the compressed bytes and metadata *on disk*.
    // An externally changed or corrupt row must fail even on a cache hit.
    fn checked_items(&self, row: &Row) -> Result<CachedItems, ManifestError> {
        let payload_hash: [u8; 32] = Sha256::digest(&row.payload).into();
        if let Some(cached) = self.cache.lock_or_reset().get(&row.manifest_id) {
            if cached.payload_hash == payload_hash
                && row.format_version == FORMAT_VERSION
                && row.raw_bytes == cached.raw as i64
                && row.item_count == cached.items.len() as i64
                && row.manifest_id == manifest_id_for(&row.owner_kind, &row.owner_id, &row.content_hash) {
                return Ok(cached);
            }
        }
        let (items, raw) = validate_row(row)?;
        Ok(CachedItems { items, raw, payload_hash, ticket: 0 })
    }

    fn publish(&self, changes: ManifestChanges) {
        let mut c = self.cache.lock_or_reset();
        for id in changes.stale { c.remove(&id); }
        for (id, value) in changes.pending.map { c.put(&id, value, self.max_cache); }
    }

    /// Empty the decoded-manifest LRU (`release_memory`); returns how many
    /// entries were dropped. Readers reload from SQLite on the next miss.
    pub fn clear_cache(&self) -> usize {
        let mut c = self.cache.lock().unwrap_or_else(|e| e.into_inner());
        let n = c.map.len();
        *c = Lru::default();
        n
    }

    fn get_row(conn: &rusqlite::Connection, id: &str) -> rusqlite::Result<Option<Row>> {
        conn.prepare_cached(
            "SELECT manifest_id, owner_kind, owner_id, format_version, item_count, content_hash, raw_bytes, payload, created_at FROM asset_manifests WHERE manifest_id = ?",
        )?
        .query_row([id], |r| {
            Ok(Row {
                manifest_id: r.get(0)?,
                owner_kind: r.get(1)?,
                owner_id: r.get(2)?,
                format_version: r.get(3)?,
                item_count: r.get(4)?,
                content_hash: r.get(5)?,
                raw_bytes: r.get(6)?,
                payload: r.get(7)?,
            })
        })
        .optional()
    }

    /// Shared (cached) items of a manifest id.
    pub fn load_items(&self, id: &str) -> Result<Option<Arc<Vec<Value>>>, ManifestError> {
        if let Some(hit) = self.cache.lock_or_reset().get(id) {
            return Ok(Some(hit.items));
        }
        let row = Self::get_row(&self.kv.lock(), id)?;
        let Some(row) = row else { return Ok(None) };
        let value = self.checked_items(&row)?;
        let items = value.items.clone();
        self.cache.lock_or_reset().put(id, value, self.max_cache);
        Ok(Some(items))
    }

    pub fn put_manifest(&self, kind: &str, owner: &str, items: &[Value], activate: bool) -> Result<Value, ManifestError> {
        let mut changes = ManifestChanges::default();
        let mut conn = self.kv.lock();
        let tx = conn.transaction()?;
        let mode = if activate { Activate::Yes } else { Activate::No };
        let result = self.put_in(&tx, kind, owner, items, mode, &mut changes)?;
        tx.commit()?;
        self.publish(changes);
        Ok(result)
    }

    fn put_in(&self, tx: &rusqlite::Connection, kind: &str, owner: &str, items: &[Value], mode: Activate, changes: &mut ManifestChanges) -> Result<Value, ManifestError> {
        assert_owner(kind, owner)?;
        assert_items(items)?;
        let raw = jsjson::to_vec(&Value::from(items.to_vec()));
        let hash = hex::encode(Sha256::digest(&raw));
        let id = manifest_id_for(kind, owner, &hash);
        let now = crate::auth::now_ms();
        let current = if mode == Activate::Reconcile {
            tx.prepare_cached(
                "SELECT l.manifest_id, m.format_version, x.manifest_id, x.source_hash, x.item_count, x.status
                 FROM asset_manifest_live l JOIN asset_manifests m ON m.manifest_id = l.manifest_id
                 LEFT JOIN asset_manifest_migration x ON x.owner_kind = l.owner_kind AND x.owner_id = l.owner_id
                 WHERE l.owner_kind = ? AND l.owner_id = ?",
            )?.query_row(params![kind, owner], |r| {
                let same = r.get::<_, String>(0)? == id;
                let recorded = r.get::<_, Option<String>>(2)?.as_ref() == Some(&id)
                    && r.get::<_, Option<String>>(3)?.as_ref() == Some(&hash)
                    && r.get::<_, Option<i64>>(4)? == Some(items.len() as i64)
                    && r.get::<_, Option<String>>(5)?.as_deref() == Some("verified");
                Ok((same, recorded, r.get::<_, i64>(1)?))
            }).optional()?
        } else { None };
        if let Some((_, _, ver)) = current {
            if ver != FORMAT_VERSION { return Err(ierr(format!("Unsupported asset manifest version: {ver}"))); }
        }
        let stored = match Self::get_row(tx, &id)? {
            Some(row) => row,
            None => {
                let payload = compress_items(&raw)?;
                tx.prepare_cached(
                    "INSERT INTO asset_manifests (manifest_id, owner_kind, owner_id, format_version, item_count, content_hash, raw_bytes, payload, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                )?.execute(params![id, kind, owner, FORMAT_VERSION, items.len() as i64, hash, raw.len() as i64, payload, now])?;
                Self::get_row(tx, &id)?.ok_or_else(|| ierr("Asset manifest row is missing"))?
            }
        };
        if stored.owner_kind != kind || stored.owner_id != owner || stored.content_hash != hash {
            return Err(ierr(format!("Asset manifest owner mismatch: {id}")));
        }
        let checked = self.checked_items(&stored)?;
        changes.pending.put(&id, checked, self.max_cache);
        let result = descriptor(&id, items.len() as i64, &hash);
        // A canonical read of an unchanged owner performs no compression
        // or writes. In particular, do not advance migration.updated_at.
        if matches!(current, Some((true, true, _))) { return Ok(result); }
        let activate = mode == Activate::Yes || (mode == Activate::Reconcile && !matches!(current, Some((true, _, _))));
        if activate {
            tx.prepare_cached(
                "INSERT INTO asset_manifest_live(owner_kind, owner_id, manifest_id, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(owner_kind, owner_id) DO UPDATE SET manifest_id = excluded.manifest_id, updated_at = excluded.updated_at",
            )?
            .execute(params![kind, owner, id, now])?;
            let stale: Vec<String> = tx
                .prepare_cached("SELECT manifest_id FROM asset_manifests WHERE owner_kind = ? AND owner_id = ? AND manifest_id != ?")?
                .query_map(params![kind, owner, id], |r| r.get(0))?
                .collect::<Result<_, _>>()?;
            for entry in stale {
                changes.pending.remove(&entry);
                changes.stale.push(entry);
            }
            tx.prepare_cached("DELETE FROM asset_manifests WHERE owner_kind = ? AND owner_id = ? AND manifest_id != ?")?
                .execute(params![kind, owner, id])?;
        }
        tx.prepare_cached(
            "INSERT INTO asset_manifest_migration (owner_kind, owner_id, manifest_id, source_hash, item_count, status, error, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(owner_kind, owner_id) DO UPDATE SET manifest_id = excluded.manifest_id, source_hash = excluded.source_hash, item_count = excluded.item_count, status = excluded.status, error = excluded.error, updated_at = excluded.updated_at",
        )?
        .execute(params![kind, owner, id, hash, items.len() as i64, "verified", Option::<String>::None, now])?;
        Ok(result)
    }

    pub fn live_descriptor(&self, kind: &str, owner: &str) -> Result<Option<Value>, ManifestError> {
        assert_owner(kind, owner)?;
        let conn = self.kv.lock();
        let row: Option<(String, i64, i64, String)> = conn
            .prepare_cached(
                "SELECT l.manifest_id, m.format_version, m.item_count, m.content_hash FROM asset_manifest_live l JOIN asset_manifests m ON m.manifest_id = l.manifest_id WHERE l.owner_kind = ? AND l.owner_id = ?",
            )?
            .query_row(params![kind, owner], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
            .optional()?;
        match row {
            None => Ok(None),
            Some((id, ver, count, sha)) => {
                if ver != FORMAT_VERSION {
                    return Err(ierr(format!("Unsupported asset manifest version: {ver}")));
                }
                Ok(Some(descriptor(&id, count, &sha)))
            }
        }
    }

    /// verifyManifest → (ok, version, ownerKind, ownerId, count, sha256)
    pub fn verify(&self, id: &str) -> Option<(i64, String, String, i64, String)> {
        let row = Self::get_row(&self.kv.lock(), id).ok()??;
        let (items, _) = validate_row(&row).ok()?;
        Some((row.format_version, row.owner_kind, row.owner_id, items.len() as i64, row.content_hash))
    }

    pub fn record_migration_failure(&self, kind: &str, owner: &str, error: &str) {
        if assert_owner(kind, owner).is_err() {
            return;
        }
        let _ = self.kv.lock().execute(
            "INSERT INTO asset_manifest_migration (owner_kind, owner_id, manifest_id, source_hash, item_count, status, error, updated_at) VALUES (?, ?, NULL, NULL, 0, 'failed', ?, ?)
      ON CONFLICT(owner_kind, owner_id) DO UPDATE SET manifest_id = excluded.manifest_id, source_hash = excluded.source_hash, item_count = excluded.item_count, status = excluded.status, error = excluded.error, updated_at = excluded.updated_at",
            params![kind, owner, error, crate::auth::now_ms()],
        );
    }

    pub fn page(&self, id: &str, offset: f64, limit: f64, search: &str) -> Result<Option<Value>, ManifestError> {
        let Some(items) = self.load_items(id)? else { return Ok(None) };
        let off = if offset.is_finite() { offset.trunc().max(0.0) as usize } else { 0 };
        let lim = if limit.is_finite() && limit.trunc() != 0.0 { (limit.trunc() as i64).clamp(1, 500) as usize } else { 100 };
        let q = search.to_lowercase();
        let (total, slice) = if q.is_empty() {
            let start = off.min(items.len());
            let end = start.saturating_add(lim).min(items.len());
            (items.len(), items[start..end].to_vec())
        } else {
            // A search can match the entire library. Count every match but
            // retain only this page, never clone the full matching set.
            let mut page = Vec::with_capacity(lim.min(items.len()));
            let mut count = 0usize;
            for item in items.iter() {
                if !item.at(0).as_str().is_some_and(|s| s.to_lowercase().contains(&q)) { continue; }
                if count >= off && page.len() < lim { page.push(item.clone()); }
                count += 1;
            }
            (count, page)
        };
        Ok(Some(crate::jsobj! {"total" => total as f64, "offset" => off as f64, "limit" => lim as f64, "items" => slice}))
    }

    pub fn apply_operations(&self, kind: &str, owner: &str, expected: Option<&str>, ops: &[Value]) -> Result<Value, ManifestError> {
        assert_owner(kind, owner)?;
        if ops.is_empty() || ops.len() > 1000 {
            return Err(verr("Asset manifest operations must contain 1-1000 entries"));
        }
        let current = self.live_descriptor(kind, owner)?.ok_or_else(|| verr(format!("Asset manifest owner not found: {kind}/{owner}")))?;
        let cur_id = current.get("id").as_str().unwrap_or("").to_string();
        if let Some(e) = expected.filter(|e| !e.is_empty()) {
            if e != cur_id {
                return Err(ManifestError { code: "MANIFEST_CONFLICT", message: "Asset manifest revision conflict".into(), current: Some(current) });
            }
        }
        let mut next: Vec<Value> = self.load_items(&cur_id)?.map(|a| a.to_vec()).unwrap_or_default();
        for op in ops {
            let ty = op.get("type").as_str().unwrap_or("");
            let item = op.get("item");
            if ty == "append" {
                assert_items(std::slice::from_ref(item))?;
                next.push(item.clone());
                continue;
            }
            let idx = js_number(op.get("index")).map(|n| n.trunc());
            let max = next.len() + if ty == "insert" { 1 } else { 0 };
            let Some(i) = idx.filter(|n| n.is_finite() && *n >= 0.0 && (*n as usize) < max).map(|n| n as usize) else {
                return Err(verr(format!("Invalid asset manifest operation index: {}", jsjson::stringify(op.get("index")).unwrap_or_else(|| "undefined".into()))));
            };
            match ty {
                "insert" => {
                    assert_items(std::slice::from_ref(item))?;
                    next.insert(i, item.clone());
                }
                "remove" => {
                    next.remove(i);
                }
                "rename" => {
                    let Some(name) = op.get("name").as_str() else {
                        return Err(verr(format!("Invalid rename operation at index: {i}")));
                    };
                    if let Some(t) = next[i].arr_mut() {
                        t[0] = Value::str(name);
                    }
                }
                "replace" => {
                    assert_items(std::slice::from_ref(item))?;
                    next[i] = item.clone();
                }
                other => return Err(verr(format!("Unsupported asset manifest operation: {other}"))),
            }
        }
        self.put_manifest(kind, owner, &next, true)
    }

    /// resolveNames → (resolved lowercase name → path, fuzzy names)
    pub fn resolve_names(&self, owners: &[Value], names: &[Value], max_distance: f64) -> Result<(Obj, Vec<String>), ManifestError> {
        let mut wanted: Vec<String> = Vec::new();
        for n in names {
            let s = jsjson::to_js_string(n).to_lowercase();
            if !wanted.contains(&s) {
                wanted.push(s);
            }
        }
        let mut resolved = Obj::new();
        let mut fuzzy_out = Vec::new();
        if wanted.is_empty() {
            return Ok((resolved, fuzzy_out));
        }
        let mut loaded: Vec<(Arc<Vec<Value>>, bool)> = Vec::new();
        for owner in owners {
            if !owner.truthy() {
                continue;
            }
            let kind = owner.get("kind").as_str().unwrap_or("");
            let oid = owner.get("ownerId").as_str().unwrap_or("");
            let mut id = match owner.get("manifestId").as_str().filter(|s| !s.is_empty()) {
                Some(m) => Some(m.to_string()),
                None => self.live_descriptor(kind, oid)?.and_then(|d| d.get("id").as_str().map(str::to_string)),
            };
            let Some(mid) = id.take() else { continue };
            let mut items = self.load_items(&mid)?;
            if items.is_none() && !kind.is_empty() && !oid.is_empty() {
                if let Some(d) = self.live_descriptor(kind, oid)? {
                    items = self.load_items(d.get("id").as_str().unwrap_or(""))?;
                }
            }
            let Some(items) = items else { continue };
            let fz = !matches!(owner.get("fuzzy"), Value::Bool(false));
            for it in items.iter() {
                let key = it.at(0).as_str().unwrap_or("").to_lowercase();
                if wanted.contains(&key) && !resolved.contains_key(&key) {
                    resolved.insert(key, it.at(1).clone());
                }
            }
            loaded.push((items, fz));
            if resolved.len() >= wanted.len() {
                break;
            }
        }
        let ceiling = if max_distance.is_finite() { max_distance.trunc().max(0.0) as usize } else { 0 };
        for name in &wanted {
            if resolved.contains_key(name) {
                continue;
            }
            let tn: Vec<u16> = trim_asset_name(name).encode_utf16().collect();
            let mut best = usize::MAX;
            let mut best_path: Option<Value> = None;
            for (items, fz) in &loaded {
                if !fz {
                    continue;
                }
                for it in items.iter() {
                    let cand: Vec<u16> = trim_asset_name(&it.at(0).as_str().unwrap_or("").to_lowercase()).encode_utf16().collect();
                    if cand.len().abs_diff(tn.len()) > ceiling {
                        continue;
                    }
                    let d = string_distance(&tn, &cand);
                    if d < best {
                        best = d;
                        best_path = Some(it.at(1).clone());
                    }
                }
            }
            if let Some(p) = best_path.filter(|p| p.truthy()) {
                if best <= ceiling {
                    resolved.insert(name.as_str(), p);
                    fuzzy_out.push(name.clone());
                }
            }
        }
        Ok((resolved, fuzzy_out))
    }

    /// Dev-debug optimized resolveNames: HashSet O(1) lookup, zero-alloc extension trimming,
    /// and reusable Levenshtein scratch buffers.
    pub fn resolve_names_fast(&self, owners: &[Value], names: &[Value], max_distance: f64) -> Result<(Obj, Vec<String>), ManifestError> {
        let mut wanted: Vec<String> = Vec::with_capacity(names.len());
        let mut wanted_set: std::collections::HashSet<String> = std::collections::HashSet::with_capacity(names.len());
        for n in names {
            let s = jsjson::to_js_string(n).to_lowercase();
            if wanted_set.insert(s.clone()) {
                wanted.push(s);
            }
        }
        let mut resolved = Obj::new();
        let mut fuzzy_out = Vec::new();
        if wanted.is_empty() {
            return Ok((resolved, fuzzy_out));
        }
        let mut loaded: Vec<(Arc<Vec<Value>>, bool)> = Vec::with_capacity(owners.len());
        for owner in owners {
            if !owner.truthy() {
                continue;
            }
            let kind = owner.get("kind").as_str().unwrap_or("");
            let oid = owner.get("ownerId").as_str().unwrap_or("");
            let mut id = match owner.get("manifestId").as_str().filter(|s| !s.is_empty()) {
                Some(m) => Some(m.to_string()),
                None => self.live_descriptor(kind, oid)?.and_then(|d| d.get("id").as_str().map(str::to_string)),
            };
            let Some(mid) = id.take() else { continue };
            let mut items = self.load_items(&mid)?;
            if items.is_none() && !kind.is_empty() && !oid.is_empty() {
                if let Some(d) = self.live_descriptor(kind, oid)? {
                    items = self.load_items(d.get("id").as_str().unwrap_or(""))?;
                }
            }
            let Some(items) = items else { continue };
            let fz = !matches!(owner.get("fuzzy"), Value::Bool(false));
            for it in items.iter() {
                let raw = it.at(0).as_str().unwrap_or("");
                let key = raw.to_lowercase();
                if wanted_set.contains(&key) && !resolved.contains_key(&key) {
                    resolved.insert(key, it.at(1).clone());
                }
            }
            loaded.push((items, fz));
            if resolved.len() >= wanted.len() {
                break;
            }
        }
        let ceiling = if max_distance.is_finite() { max_distance.trunc().max(0.0) as usize } else { 0 };
        let mut prev_buf: Vec<usize> = Vec::new();
        let mut cur_buf: Vec<usize> = Vec::new();
        let mut tn: Vec<u16> = Vec::new();
        let mut cand: Vec<u16> = Vec::new();
        for name in &wanted {
            if resolved.contains_key(name) {
                continue;
            }
            tn.clear();
            tn.extend(trim_asset_name_fast(name).encode_utf16());
            let mut best = usize::MAX;
            let mut best_path: Option<Value> = None;
            for (items, fz) in &loaded {
                if !fz {
                    continue;
                }
                for it in items.iter() {
                    cand.clear();
                    cand.extend(trim_asset_name_fast(&it.at(0).as_str().unwrap_or("").to_lowercase()).encode_utf16());
                    if cand.len().abs_diff(tn.len()) > ceiling {
                        continue;
                    }
                    let d = string_distance_buf(&tn, &cand, &mut prev_buf, &mut cur_buf);
                    if d < best {
                        best = d;
                        best_path = Some(it.at(1).clone());
                    }
                }
            }
            if let Some(p) = best_path.filter(|p| p.truthy()) {
                if best <= ceiling {
                    resolved.insert(name.as_str(), p);
                    fuzzy_out.push(name.clone());
                }
            }
        }
        Ok((resolved, fuzzy_out))
    }

    pub fn stats(&self) -> Result<Value, ManifestError> {
        let conn = self.kv.lock();
        let (count, items, raw, stored): (i64, i64, i64, i64) = conn.query_row(
            "SELECT COUNT(*), COALESCE(SUM(item_count), 0), COALESCE(SUM(raw_bytes), 0), COALESCE(SUM(LENGTH(payload)), 0) FROM asset_manifests",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
        )?;
        let live: i64 = conn.query_row("SELECT COUNT(*) FROM asset_manifest_live", [], |r| r.get(0))?;
        drop(conn);
        let c = self.cache.lock_or_reset();
        Ok(crate::jsobj! {"manifests" => count as f64, "liveManifests" => live as f64, "items" => items as f64, "rawBytes" => raw as f64,
            "storedBytes" => stored as f64, "cacheEntries" => c.map.len() as f64, "cacheRawBytes" => c.bytes as f64})
    }

    pub fn migration_state(&self) -> Result<Value, ManifestError> {
        let conn = self.kv.lock();
        let mut stmt = conn.prepare_cached(
            "SELECT owner_kind, owner_id, manifest_id, source_hash, item_count, status, error, updated_at FROM asset_manifest_migration ORDER BY owner_kind, owner_id",
        )?;
        let rows = stmt.query_map([], |r| {
            let opt = |v: Option<String>| v.map(Value::from).unwrap_or(Value::Null);
            Ok(crate::jsobj! {
                "owner_kind" => r.get::<_, String>(0)?, "owner_id" => r.get::<_, String>(1)?, "manifest_id" => opt(r.get(2)?),
                "source_hash" => opt(r.get(3)?), "item_count" => r.get::<_, i64>(4)? as f64, "status" => r.get::<_, String>(5)?,
                "error" => opt(r.get(6)?), "updated_at" => r.get::<_, i64>(7)? as f64
            })
        })?;
        Ok(Value::from(rows.collect::<Result<Vec<_>, _>>()?))
    }
}

fn js_number(v: &Value) -> Option<f64> {
    match v {
        Value::Num(n) => Some(*n),
        Value::Str(s) => {
            let t = s.trim();
            if t.is_empty() {
                Some(0.0)
            } else {
                t.parse().ok()
            }
        }
        Value::Bool(b) => Some(if *b { 1.0 } else { 0.0 }),
        Value::Null => Some(0.0),
        _ => None,
    }
}

const TRIMMED_EXT: [&str; 13] = ["webp", "png", "jpg", "jpeg", "gif", "mp4", "webm", "avi", "m4p", "m4v", "mp3", "wav", "ogg"];
const TRIMMED_DOT_EXT: [&str; 13] = [".webp", ".png", ".jpg", ".jpeg", ".gif", ".mp4", ".webm", ".avi", ".m4p", ".m4v", ".mp3", ".wav", ".ogg"];

fn trim_asset_name_fast(mut s: &str) -> String {
    for dot in TRIMMED_DOT_EXT {
        if let Some(stripped) = s.strip_suffix(dot) {
            s = stripped;
        }
    }
    s.trim().chars().filter(|c| !(*c == '_' || (' '..='.').contains(c))).collect()
}

fn string_distance_buf(a: &[u16], b: &[u16], prev: &mut Vec<usize>, cur: &mut Vec<usize>) -> usize {
    if a == b {
        return 0;
    }
    if a.is_empty() {
        return b.len();
    }
    if b.is_empty() {
        return a.len();
    }
    let blen = b.len();
    prev.clear();
    prev.extend(0..=blen);
    cur.resize(blen + 1, 0);
    for (i, &ac) in a.iter().enumerate() {
        cur[0] = i + 1;
        for (j, &bc) in b.iter().enumerate() {
            cur[j + 1] = (cur[j] + 1)
                .min(prev[j + 1] + 1)
                .min(prev[j] + usize::from(ac != bc));
        }
        std::mem::swap(prev, cur);
    }
    prev[blen]
}

fn trim_asset_name(s: &str) -> String {
    let mut s = s.to_string();
    for ext in TRIMMED_EXT {
        let dot = format!(".{ext}");
        if s.ends_with(&dot) {
            s.truncate(s.len() - dot.len());
        }
    }
    s.trim().chars().filter(|c| !(*c == '_' || (' '..='.').contains(c))).collect()
}

fn string_distance(a: &[u16], b: &[u16]) -> usize {
    if a == b {
        return 0;
    }
    if a.is_empty() {
        return b.len();
    }
    if b.is_empty() {
        return a.len();
    }
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for i in 1..=a.len() {
        let mut cur = vec![i; b.len() + 1];
        for j in 1..=b.len() {
            cur[j] = (cur[j - 1] + 1).min(prev[j] + 1).min(prev[j - 1] + if a[i - 1] == b[j - 1] { 0 } else { 1 });
        }
        prev = cur;
    }
    prev[b.len()]
}

// ── assetManifestMigration.cjs ───────────────────────────────────────────

fn fallback_owner_id(prefix: &str, name: &Value, index: usize) -> String {
    let n = if name.truthy() { jsjson::to_js_string(name) } else { String::new() };
    let h = hex::encode(Sha256::digest(format!("{n}\0{index}").as_bytes()));
    format!("{prefix}-{}", &h[..24])
}

pub fn module_owner_id(m: &Value, i: usize) -> String {
    for k in ["id", "namespace"] {
        if m.get(k).truthy() {
            return jsjson::to_js_string(m.get(k));
        }
    }
    fallback_owner_id("module", m.get("name"), i)
}
pub fn character_owner_id(c: &Value, i: usize) -> String {
    if c.get("chaId").truthy() {
        return jsjson::to_js_string(c.get("chaId"));
    }
    fallback_owner_id("character", c.get("name"), i)
}
pub fn persona_owner_id(p: &Value, i: usize) -> String {
    for k in ["id", "personaId"] {
        if p.get(k).truthy() {
            return jsjson::to_js_string(p.get(k));
        }
    }
    fallback_owner_id("persona", p.get("name"), i)
}

fn enrich(mut d: Value, kind: &str, owner: &str) -> Value {
    d.set("ownerKind", Value::str(kind));
    d.set("ownerId", Value::str(owner));
    d
}

impl AssetManifestStore {
    /// stripAssetManifests: tuple arrays → descriptors (shares unchanged owners).
    pub fn strip(&self, db: &Value, activate: Activate) -> Result<Value, ManifestError> {
        if !db.is_obj() {
            return Ok(db.clone());
        }
        // One atomic transaction per canonical view, including first
        // import. Publish decoded items only after the commit succeeds.
        let mut conn = self.kv.lock();
        let tx = conn.transaction()?;
        let mut changes = ManifestChanges::default();
        let mut out = db.clone();
        // (collection, inline field, descriptor field, kind, nested in embeddedModule)
        let specs: [(&str, &str, &str, &str, bool); 3] = [
            ("modules", "assets", "assetManifest", "module", false),
            ("characters", "additionalAssets", "additionalAssetManifest", "character", false),
            ("personas", "assets", "assetManifest", "persona-module", true),
        ];
        for (coll, inline, desc_key, kind, nested) in specs {
            let Some(list) = db.get(coll).as_arr() else { continue };
            let mut next: Option<Vec<Value>> = None;
            for (i, owner) in list.iter().enumerate() {
                let holder = if nested { owner.get("embeddedModule") } else { owner };
                let Some(items) = holder.get(inline).as_arr().filter(|a| !a.is_empty()) else { continue };
                let oid = match kind {
                    "module" => module_owner_id(owner, i),
                    "character" => character_owner_id(owner, i),
                    _ => persona_owner_id(owner, i),
                };
                let d = match self.put_in(&tx, kind, &oid, items, activate, &mut changes) {
                    Ok(d) => enrich(d, kind, &oid),
                    Err(e) => {
                        drop(tx);
                        drop(conn);
                        self.record_migration_failure(kind, &oid, &e.message);
                        return Err(e);
                    }
                };
                let mut h = holder.clone();
                h.set(desc_key, d);
                h.delete(inline);
                let new_owner = if nested {
                    let mut o = owner.clone();
                    o.set("embeddedModule", h);
                    o
                } else {
                    h
                };
                next.get_or_insert_with(|| list.to_vec())[i] = new_owner;
            }
            if let Some(n) = next {
                out.set(coll, Value::from(n));
            }
        }
        tx.commit()?;
        self.publish(changes);
        Ok(out)
    }

    fn load_descriptor_items(&self, d: &Value) -> Result<Arc<Vec<Value>>, ManifestError> {
        let id = d.get("id").as_str().filter(|s| !s.is_empty()).ok_or_else(|| ierr("Asset manifest descriptor is missing an id"))?;
        let invalid = || ierr(format!("Asset manifest is unavailable or corrupt: {id}"));
        let row = Self::get_row(&self.kv.lock(), id)?.ok_or_else(invalid)?;
        let checked = self.checked_items(&row).map_err(|_| invalid())?;
        let (ver, okind, oid, count, sha) = (row.format_version, row.owner_kind, row.owner_id, row.item_count, row.content_hash);
        if !d.get("version").is_undefined() && d.get("version").as_f64() != Some(ver as f64) {
            return Err(ierr(format!("Asset manifest version mismatch: {id}")));
        }
        if !d.get("count").is_undefined() && d.get("count").as_f64() != Some(count as f64) {
            return Err(ierr(format!("Asset manifest count mismatch: {id}")));
        }
        if d.get("sha256").truthy() && d.get("sha256").as_str() != Some(sha.as_str()) {
            return Err(ierr(format!("Asset manifest hash mismatch: {id}")));
        }
        if d.get("ownerKind").truthy() && d.get("ownerKind").as_str() != Some(okind.as_str()) {
            return Err(ierr(format!("Asset manifest owner kind mismatch: {id}")));
        }
        if d.get("ownerId").truthy() && d.get("ownerId").as_str() != Some(oid.as_str()) {
            return Err(ierr(format!("Asset manifest owner id mismatch: {id}")));
        }
        let result = checked.items.clone();
        self.cache.lock_or_reset().put(id, checked, self.max_cache);
        Ok(result)
    }

    /// hydrateAssetManifests: descriptors → tuple arrays (legacy disk shape).
    pub fn hydrate(&self, db: &Value) -> Result<Value, ManifestError> {
        if !db.is_obj() {
            return Ok(db.clone());
        }
        let mut out = db.clone();
        let specs: [(&str, &str, &str, bool); 3] =
            [("modules", "assets", "assetManifest", false), ("characters", "additionalAssets", "additionalAssetManifest", false), ("personas", "assets", "assetManifest", true)];
        for (coll, inline, desc_key, nested) in specs {
            let Some(list) = db.get(coll).as_arr() else { continue };
            let mut next: Option<Vec<Value>> = None;
            for (i, owner) in list.iter().enumerate() {
                let holder = if nested { owner.get("embeddedModule") } else { owner };
                let d = holder.get(desc_key);
                if !d.truthy() {
                    continue;
                }
                let items = self.load_descriptor_items(d)?;
                let mut h = holder.clone();
                h.set(inline, Value::Arr(items));
                h.delete(desc_key);
                let new_owner = if nested {
                    let mut o = owner.clone();
                    o.set("embeddedModule", h);
                    o
                } else {
                    h
                };
                next.get_or_insert_with(|| list.to_vec())[i] = new_owner;
            }
            if let Some(n) = next {
                out.set(coll, Value::from(n));
            }
        }
        Ok(out)
    }
}

/// findAssetManifestLossOwners → (kind, ownerId) of owners that lost their descriptor.
pub fn find_loss_owners(prev: &Value, next: &Value) -> Vec<(String, String)> {
    let mut out = Vec::new();
    if prev.is_nullish() || next.is_nullish() {
        return out;
    }
    type IdFn = fn(&Value, usize) -> String;
    let checks: [(&str, &str, IdFn, fn(&Value) -> bool, fn(&Value) -> bool); 3] = [
        ("module", "modules", module_owner_id, |m| m.get("assetManifest").truthy(), |m| m.get("assets").is_arr()),
        ("character", "characters", character_owner_id, |c| c.get("additionalAssetManifest").truthy(), |c| c.get("additionalAssets").is_arr()),
        ("persona", "personas", persona_owner_id, |p| p.get("embeddedModule").get("assetManifest").truthy(), |p| p.get("embeddedModule").get("assets").is_arr()),
    ];
    for (kind, coll, idf, has_desc, has_inline) in checks {
        let (Some(pl), Some(nl)) = (prev.get(coll).as_arr(), next.get(coll).as_arr()) else { continue };
        let ids: Vec<String> = pl.iter().enumerate().filter(|(_, o)| has_desc(o)).map(|(i, o)| idf(o, i)).collect();
        if ids.is_empty() {
            continue;
        }
        for (i, o) in nl.iter().enumerate() {
            if !o.is_object_like() {
                continue;
            }
            let id = idf(o, i);
            if ids.contains(&id) && !has_desc(o) && !has_inline(o) {
                out.push((kind.to_string(), id));
            }
        }
    }
    out
}

