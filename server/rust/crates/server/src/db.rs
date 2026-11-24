//! The database document: `database/database.bin` cache (client view),
//! chat body store, persistence, and the guards — server.cjs 79-1265.
//! **DB cache API (확정, PORTING.md "DB 캐시 API").**
//!
//! All state lives in [`DbState`], owned by the storage queue
//! (`AppState::storage_queue`, a FIFO `tokio::sync::Mutex<DbState>`).
//! Use [`crate::state::AppState::with_db`] to run synchronous code against it
//! on the blocking pool:
//!
//! ```ignore
//! let n = state.with_db(|ctx, st| -> Result<usize, String> {
//!     ctx.load_cache_if_missing(st, false)?;          // cold load if needed
//!     let db = st.cache.as_ref().unwrap();             // client view (stubs, descriptors)
//!     Ok(db.get("characters").as_arr().map(|a| a.len()).unwrap_or(0))
//! }).await;
//! ```
//! - read-only users: `ctx.load_cache_if_missing(st, _)` then `st.cache`;
//!   chat bodies: `ctx.ensure_chat_store(st)` then `st.chat_store`.
//! - full legacy shape (export/backup): `ctx.flush_pending(st)` then
//!   `ctx.hydrate_for_disk(st, view)` — or read the blob from kv after a flush.
//! - after replacing database.bin on disk yourself (import/restore):
//!   `ctx.invalidate(st)`.

use crate::archive;
use crate::asset_manifest::{Activate, AssetManifestStore};
use crate::jshash::{calculate_hash, hex, RootHashes};
use crate::kv::{Kv, DB_BLOB_KEY};
use crate::plugin_storage;
use crate::risusave::{self, DecodeOptions};
use crate::snapshots;
use crate::value::{JsStr, Obj, Value};
use bytes::Bytes;
use md5::{Digest, Md5};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub type ChatStore = HashMap<String, HashMap<String, Value>>;

const UNLISTED_POST_TTL_MS: i64 = 10 * 60 * 1000;
pub const REMOTE_MIGRATION_MARKER: &str = "migration/disable-remote-saving";
const COLD_STORAGE_HEADER: &str = "\u{EF01}COLDSTORAGE\u{EF01}";

/// Mutable DB state; only touched while holding the storage queue.
#[derive(Default)]
pub struct DbState {
    /// Client view of database.bin (normalized, chats as stubs, asset
    /// arrays as manifest descriptors). None = not loaded.
    pub cache: Option<Value>,
    hashes: Option<RootHashes>,
    /// chaId → chatId → full chat body. None = not loaded.
    pub chat_store: Option<ChatStore>,
    /// md5 of the encoded client view (`dbEtag`).
    pub etag: Option<String>,
    /// Encoded client view for `cache` (same Arc), reused by read/etag.
    view_bytes: Option<(Value, Bytes)>,
    pub pending_activations: HashMap<String, f64>,
    unlisted_posts: HashMap<(String, String), i64>,
    pub last_failure: Option<Value>,
    pub last_persist_ms: Option<u64>,
    pub last_backup: Option<i64>,
    reported_unresolved: Vec<String>,
    /// Failure counts of the last decode's cold storage restores (import result).
    pub last_cold_failed: u64,
    pub last_plugin_cold_failed: u64,
}

/// Shared, immutable DB context (kv, manifest store, settings, persist timer).
pub struct DbCtx {
    pub kv: Arc<Kv>,
    pub manifests: AssetManifestStore,
    pub backup_interval_ms: u64,
    pub retry_ms: u64,
    /// Debounced persist deadline (`saveTimers[DB_HEX_KEY]`).
    pub persist_due: Mutex<Option<Instant>>,
    pub persist_notify: tokio::sync::Notify,
    /// A database.bin write (`write_pending`) is running (Node `dbFlushInFlight`).
    persist_running: std::sync::atomic::AtomicBool,
}

fn md5_hex(b: &[u8]) -> String {
    hex::encode(Md5::digest(b))
}

fn uuid() -> String {
    uuid::Uuid::new_v4().to_string()
}

/// `chatToStub`.
pub fn chat_to_stub(chat: &Value) -> Value {
    if chat.is_nullish() {
        return chat.clone();
    }
    if chat.get("_stub").truthy() && !chat.get("message").is_arr() {
        return chat.clone();
    }
    let mut o = Obj::new();
    let id = chat.get("id");
    o.insert("id", if id.truthy() { id.clone() } else { Value::str("") });
    let name = chat.get("name");
    o.insert("name", if name.is_nullish() { Value::str("") } else { name.clone() });
    o.insert("_stub", Value::Bool(true));
    for k in ["lastDate", "folderId", "modules"] {
        if chat.has(k) {
            o.insert(k, chat.get(k).clone());
        }
    }
    Value::from(o)
}

/// `mergeChatStubWithFullChat`.
pub fn merge_chat_stub(stub: &Value, full: Option<&Value>) -> Value {
    let Some(full) = full else { return stub.clone() };
    if !stub.truthy() || !stub.get("_stub").truthy() {
        return full.clone();
    }
    let mut m = if full.is_obj() { full.clone() } else { Value::new_obj() };
    let id = if stub.get("id").truthy() {
        stub.get("id").clone()
    } else if full.get("id").truthy() {
        full.get("id").clone()
    } else {
        Value::str("")
    };
    m.set("id", id);
    m.set("name", stub.get("name").clone());
    m.delete("_stub");
    for k in ["lastDate", "folderId", "modules"] {
        if stub.has(k) {
            m.set(k, stub.get(k).clone());
        }
    }
    m
}

fn chats_of(c: &Value) -> &[Value] {
    c.get("chats").as_arr().map(|a| a.as_slice()).unwrap_or(&[])
}

/// stripChatsFromDb.
pub fn strip_chats(db: &Value) -> Value {
    let Some(chars) = db.get("characters").as_arr() else { return db.clone() };
    if !db.get("characters").truthy() {
        return db.clone();
    }
    let mapped: Vec<Value> = chars
        .iter()
        .map(|c| {
            if !c.get("chats").truthy() || !c.get("chats").is_arr() {
                return c.clone();
            }
            let mut n = c.clone();
            n.set("chats", Value::from(chats_of(c).iter().map(chat_to_stub).collect::<Vec<_>>()));
            n
        })
        .collect();
    let mut out = db.clone();
    out.set("characters", Value::from(mapped));
    out
}

/// findStubFlagLossChats → (chaId, chatId-or-index)
pub fn find_stub_flag_loss(full: &Value) -> Vec<String> {
    let mut out = Vec::new();
    for (ci, c) in full.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]).iter().enumerate() {
        for (chi, ch) in chats_of(c).iter().enumerate() {
            if !ch.is_obj() {
                continue;
            }
            if !matches!(ch.get("_stub"), Value::Bool(true)) && !ch.get("message").is_arr() {
                let id = ch.get("id").as_str().map(str::to_string).unwrap_or_else(|| chi.to_string());
                out.push(format!("{}/{id}", c.get("chaId").as_str().unwrap_or(&ci.to_string())));
            }
        }
    }
    out
}

/// databaseHashDiagnostics → (keyHashes, characterHashes, duplicateCharIds)
pub fn hash_diagnostics(view: &Value, hashes: &mut RootHashes) -> (Value, Value, Value) {
    let mut kh = Obj::new();
    for (k, h) in hashes.key_hashes(view) {
        kh.insert(k, Value::from(hex(h)));
    }
    let mut ch = Obj::new();
    let mut dups = Vec::new();
    for (i, c) in view.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]).iter().enumerate() {
        let id = c.get("chaId").as_str().filter(|s| !s.is_empty()).map(str::to_string).unwrap_or_else(|| format!("#{i}"));
        if ch.contains_key(&id) {
            dups.push(Value::from(id));
            continue;
        }
        ch.insert(id, Value::from(hex(calculate_hash(c))));
    }
    (Value::from(kh), Value::from(ch), Value::from(dups))
}

#[derive(Debug)]
pub struct DbError {
    pub message: String,
    pub attempted_size: Option<usize>,
}
impl std::fmt::Display for DbError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}
impl From<String> for DbError {
    fn from(m: String) -> Self {
        DbError { message: m, attempted_size: None }
    }
}
impl From<&str> for DbError {
    fn from(m: &str) -> Self {
        DbError { message: m.into(), attempted_size: None }
    }
}
impl From<rusqlite::Error> for DbError {
    fn from(e: rusqlite::Error) -> Self {
        DbError { message: e.to_string(), attempted_size: None }
    }
}
impl From<crate::asset_manifest::ManifestError> for DbError {
    fn from(e: crate::asset_manifest::ManifestError) -> Self {
        DbError { message: e.message, attempted_size: None }
    }
}
impl From<risusave::DecodeError> for DbError {
    fn from(e: risusave::DecodeError) -> Self {
        DbError { message: e.0, attempted_size: None }
    }
}

pub type DbResult<T> = Result<T, DbError>;

impl DbCtx {
    pub fn new(kv: Arc<Kv>, manifest_cache: Option<usize>, backup_interval_ms: u64, retry_ms: u64) -> rusqlite::Result<DbCtx> {
        Ok(DbCtx {
            manifests: AssetManifestStore::new(kv.clone(), manifest_cache)?,
            kv,
            backup_interval_ms,
            retry_ms,
            persist_due: Mutex::new(None),
            persist_notify: tokio::sync::Notify::new(),
            persist_running: std::sync::atomic::AtomicBool::new(false),
        })
    }

    // ── persist scheduling ──

    pub fn schedule_persist(&self, delay: Duration) {
        *self.persist_due.lock().unwrap() = Some(Instant::now() + delay);
        self.persist_notify.notify_one();
    }
    pub fn cancel_persist(&self) {
        *self.persist_due.lock().unwrap() = None;
    }
    pub fn persist_pending(&self) -> bool {
        self.persist_due.lock().unwrap().is_some()
    }
    /// True while a database.bin write is running (the pending flag is
    /// already cleared then): dataVersion readers should not trust it.
    pub fn persist_in_flight(&self) -> bool {
        self.persist_running.load(std::sync::atomic::Ordering::SeqCst)
    }

    pub fn record_failure(&self, st: &mut DbState, e: &DbError, source: &str) {
        let same = st.last_failure.as_ref().map(|f| {
            f.get("source").as_str() == Some(source)
                && f.get("message").as_str() == Some(e.message.as_str())
                && f.get("attemptedSize").as_f64() == e.attempted_size.map(|s| s as f64)
        });
        if same == Some(true) {
            return;
        }
        st.last_failure = Some(crate::jsobj! {
            "timestamp" => crate::auth::now_ms() as f64, "message" => e.message.as_str(),
            "attemptedSize" => e.attempted_size.map(|s| Value::Num(s as f64)).unwrap_or(Value::Null), "source" => source
        });
    }

    pub fn create_backup(&self, st: &mut DbState, force: bool) {
        if let Err(e) = snapshots::create_backup_and_rotate(&self.kv, &mut st.last_backup, self.backup_interval_ms, force) {
            log::warn!("[Backup] Backup rotation failed: {e}");
        }
    }

    /// flushPendingDb: write a pending debounced persist now.
    pub fn flush_pending(&self, st: &mut DbState) -> DbResult<()> {
        let due = self.persist_due.lock().unwrap().take();
        if due.is_none() {
            return Ok(());
        }
        self.write_pending(st, "flush")
    }

    /// writePendingDb / the persist timer body.
    pub fn write_pending(&self, st: &mut DbState, source: &str) -> DbResult<()> {
        struct Running<'a>(&'a std::sync::atomic::AtomicBool);
        impl Drop for Running<'_> {
            fn drop(&mut self) {
                self.0.store(false, std::sync::atomic::Ordering::SeqCst);
            }
        }
        self.persist_running.store(true, std::sync::atomic::Ordering::SeqCst);
        let _running = Running(&self.persist_running);
        let res = if st.cache.is_some() {
            self.persist_cache_with_chats(st)
        } else if st.chat_store.as_ref().map(|s| !s.is_empty()).unwrap_or(false) {
            self.cold_merge_persist(st)
        } else {
            Ok(())
        };
        match res {
            Ok(()) => {
                st.last_failure = None;
                self.create_backup(st, false);
                Ok(())
            }
            Err(e) => {
                log::error!("[{source}] Error saving database.bin: {e}");
                self.record_failure(st, &e, source);
                if st.cache.is_some() || st.chat_store.as_ref().map(|s| !s.is_empty()).unwrap_or(false) {
                    self.schedule_persist(Duration::from_millis(self.retry_ms));
                }
                Err(e)
            }
        }
    }

    fn cold_merge_persist(&self, st: &mut DbState) -> DbResult<()> {
        let Some(raw) = self.kv.get(DB_BLOB_KEY)? else { return Ok(()) };
        let db = risusave::decode(&Bytes::from(raw), &DecodeOptions { normalize: true, ..Default::default() })?;
        let view = self.strip_for_client(&db, true)?;
        let full = self.hydrate_for_disk(st, &view)?;
        self.kv.set(DB_BLOB_KEY, &risusave::encode_legacy(&full))?;
        Ok(())
    }

    /// persistDbCacheWithChats.
    pub fn persist_cache_with_chats(&self, st: &mut DbState) -> DbResult<()> {
        let Some(view) = st.cache.clone() else { return Ok(()) };
        let t0 = Instant::now();
        self.ensure_chat_store(st)?;
        let mut full = self.hydrate_for_disk(st, &view)?;
        let losses = find_stub_flag_loss(&full);
        if !losses.is_empty() {
            st.cache = None;
            return Err(format!(
                "persist aborted: {} chat(s) lost _stub flag without upgrade — would silently strip messages on disk. sample=[{}]",
                losses.len(),
                losses.iter().take(3).cloned().collect::<Vec<_>>().join(", ")
            )
            .into());
        }
        if !archive::find_unmerged(&self.kv, &full).is_empty() {
            match self.restore_archived_chats_for_disk(st, &full, "persist") {
                Ok(f) => full = f,
                Err(e) => {
                    st.cache = None;
                    return Err(format!("persist aborted: a deactivated character's archive row is unreadable — {e}").into());
                }
            }
        }
        log::debug!("[Persist] hydrate: {} ms", t0.elapsed().as_millis());
        let data = risusave::encode_legacy(&full);
        log::debug!("[Persist] encode {} bytes: {} ms", data.len(), t0.elapsed().as_millis());
        if let Err(e) = self.kv.set(DB_BLOB_KEY, &data) {
            return Err(DbError { message: e.to_string(), attempted_size: Some(data.len()) });
        }
        log::debug!("[Persist] kv.set: {} ms", t0.elapsed().as_millis());
        drop(data);
        self.init_chat_store(st, &mut full);
        st.last_persist_ms = Some(t0.elapsed().as_millis() as u64);
        log::debug!("[Persist] total: {} ms", t0.elapsed().as_millis());
        Ok(())
    }

    /// restoreArchivedChatsForDisk: chat bodies of deactivated characters
    /// merged back from their archive rows (+ the log line Node writes).
    pub fn restore_archived_chats_for_disk(&self, st: &mut DbState, full: &Value, source: &str) -> Result<Value, String> {
        let (db, restored, unresolved) = archive::restore_unmerged(&self.kv, full)?;
        if !restored.is_empty() {
            log::info!("[Archive] {source}: restored {} chat body(s) from archive rows. sample=[{}]", restored.len(), restored.iter().take(3).cloned().collect::<Vec<_>>().join(", "));
        }
        let fresh: Vec<String> = unresolved.into_iter().filter(|k| !st.reported_unresolved.contains(k)).collect();
        if !fresh.is_empty() {
            st.reported_unresolved.extend(fresh.iter().cloned());
            log::warn!("[Archive] {source}: {} chat(s) of reactivated characters have no body on the server or in their archive rows; kept as-is.", fresh.len());
        }
        Ok(db)
    }

    // ── load ──

    /// loadDbCacheIfMissing. Returns false when there is no blob on disk.
    pub fn load_cache_if_missing(&self, st: &mut DbState, create_backup: bool) -> DbResult<bool> {
        if st.cache.is_some() {
            return Ok(true);
        }
        self.flush_pending(st)?;
        let Some(raw) = self.kv.get(DB_BLOB_KEY)? else { return Ok(false) };
        let db = self.decode_with_persistent_ids(st, Bytes::from(raw), create_backup)?;
        let db = self.init_chat_store_from_disk(st, db);
        let view = self.strip_for_client(&db, true)?.normalized();
        self.set_cache(st, view, None);
        Ok(true)
    }

    /// Replace the client view (keeps hash cache when given).
    pub fn set_cache(&self, st: &mut DbState, view: Value, hashes: Option<RootHashes>) {
        st.cache = Some(view);
        st.hashes = hashes;
        st.view_bytes = None;
    }

    /// invalidateDbCache.
    pub fn invalidate(&self, st: &mut DbState) {
        st.cache = None;
        st.hashes = None;
        st.view_bytes = None;
        st.chat_store = None;
        st.pending_activations.clear();
        st.unlisted_posts.clear();
        st.etag = None;
        self.cancel_persist();
    }

    /// `release_memory`: drop what is derived from the client view (its
    /// encoding and the patch-hash cache); both are rebuilt from the view on
    /// demand with the same values. The view, the chat store and unwritten
    /// changes stay. Returns 1 when something was dropped.
    pub fn release_derived(&self, st: &mut DbState) -> usize {
        let any = st.view_bytes.is_some() || st.hashes.is_some();
        st.view_bytes = None;
        st.hashes = None;
        any as usize
    }

    /// Encoded client view (cached per cache identity).
    pub fn view_bytes(&self, st: &mut DbState) -> Option<Bytes> {
        let view = st.cache.as_ref()?;
        if let Some((v, b)) = &st.view_bytes {
            if v.ptr_eq(view) {
                return Some(b.clone());
            }
        }
        let b = Bytes::from(risusave::encode_legacy(view));
        st.view_bytes = Some((view.clone(), b.clone()));
        Some(b)
    }

    /// Recompute `dbEtag` from the current view.
    pub fn refresh_etag(&self, st: &mut DbState) -> Option<String> {
        let b = self.view_bytes(st)?;
        let e = md5_hex(&b);
        st.etag = Some(e.clone());
        Some(e)
    }

    /// Patch hash of the current view (`databasePatchHashCache.hash`).
    pub fn view_hash(&self, st: &mut DbState) -> Option<f64> {
        let view = st.cache.as_ref()?;
        let h = st.hashes.get_or_insert_with(|| RootHashes::build(view));
        Some(h.compose(view))
    }

    pub fn diagnostics(&self, st: &mut DbState) -> Option<(Value, Value, Value)> {
        let view = st.cache.as_ref()?;
        let h = st.hashes.get_or_insert_with(|| RootHashes::build(view));
        Some(hash_diagnostics(view, h))
    }

    /// Install a patched view with incrementally updated hashes.
    pub fn commit_patch(&self, st: &mut DbState, next: Value, touched: &[String], touches_root: bool) {
        let prev = st.cache.take().unwrap_or_default();
        let hashes = match &st.hashes {
            Some(h) if prev.is_obj() => h.update(&next, touched, touches_root),
            _ => RootHashes::build(&next),
        };
        self.forget_listed_posts(st, &next);
        self.set_cache(st, next, Some(hashes));
    }

    /// ensureChatStore.
    pub fn ensure_chat_store(&self, st: &mut DbState) -> DbResult<()> {
        if st.chat_store.is_some() {
            return Ok(());
        }
        self.migrate_remote_blocks(st)?;
        let Some(raw) = self.kv.get(DB_BLOB_KEY)? else {
            st.chat_store = Some(HashMap::new());
            return Ok(());
        };
        let db = self.decode_with_persistent_ids(st, Bytes::from(raw), true)?;
        self.init_chat_store_from_disk(st, db);
        Ok(())
    }

    /// migrateRemoteBlocksIfNeeded. Returns true when it rewrote the blob.
    pub fn migrate_remote_blocks(&self, st: &mut DbState) -> DbResult<bool> {
        if self.kv.get(REMOTE_MIGRATION_MARKER)?.map(|v| !v.is_empty()).unwrap_or(false) {
            return Ok(false);
        }
        let raw = self.kv.get(DB_BLOB_KEY)?;
        let has_remote = raw.as_deref().map(has_remote_blocks).unwrap_or(false);
        if !has_remote {
            self.kv.set(REMOTE_MIGRATION_MARKER, b"done")?;
            return Ok(false);
        }
        let raw = Bytes::from(raw.unwrap());
        log::info!("[Migration] REMOTE blocks detected in database.bin; converting to inline format");
        let backup_key = format!("migration-backup/pre-remote-fix-{}.bin", crate::auth::now_ms());
        self.kv.copy_value(DB_BLOB_KEY, &backup_key)?;
        let kv = self.kv.clone();
        let resolver = move |name: &str, _ty: i32| kv.get(&format!("remotes/{name}.local.bin")).ok().flatten().map(Bytes::from);
        let db = risusave::decode(&raw, &DecodeOptions { normalize: false, resolve_remote: Some(&resolver), ..Default::default() })?;
        // encodeRisuSaveLegacy(db, 'compression'): header 0x08 + gzip
        let mut enc = risusave::MAGIC.to_vec();
        enc[10] = 8;
        enc.extend_from_slice(&risusave::gzip(&risusave::pack(&db)));
        let threshold = self.kv.threshold();
        self.kv.tx(|c| {
            crate::kv::raw::set(c, DB_BLOB_KEY, &enc, threshold)?;
            crate::kv::raw::set(c, REMOTE_MIGRATION_MARKER, b"done", threshold)
        })?;
        self.invalidate(st);
        Ok(true)
    }

    /// decodeDatabaseWithPersistentChatIds.
    pub fn decode_with_persistent_ids(&self, st: &mut DbState, mut raw: Bytes, create_backup: bool) -> DbResult<Value> {
        if self.migrate_remote_blocks(st)? {
            if let Some(f) = self.kv.get(DB_BLOB_KEY)? {
                raw = Bytes::from(f);
            }
        }
        let mut db = risusave::decode(&raw, &DecodeOptions { normalize: true, ..Default::default() })?;
        let mut needs = false;
        needs |= assign_missing_chat_ids(&mut db);
        needs |= normalize_orphan_folder_ids(&mut db);
        let (restored, failed) = self.restore_cold_storage_characters(&mut db);
        needs |= restored + failed > 0;
        let renamed = dedupe_ids(&mut db);
        if !renamed.is_empty() {
            needs = true;
            log::warn!("[Load] Renamed {} duplicate character/chat id(s), keeping each chat's content: {}", renamed.len(), renamed.iter().take(5).cloned().collect::<Vec<_>>().join(", "));
        }
        st.last_cold_failed = failed as u64;
        st.last_plugin_cold_failed = 0;
        // restoreColdPluginStorageInDb (upstream cold plugin storage).
        if plugin_storage::has_reserved_keys(db.get("pluginCustomStorage")) {
            let storage = db.get("pluginCustomStorage").clone();
            let present = |k: &str| storage.has(k);
            let r = plugin_storage::resolve_upstream(&storage, &|id| self.read_cold_result(id), &present, "database");
            let mut ns = storage.clone();
            for k in plugin_storage::RESERVED_KEYS {
                ns.delete(k);
            }
            for (k, v) in &r.assign {
                ns.set(k, v.clone());
            }
            db.set("pluginCustomStorage", ns);
            if let Some(rec) = r.record.clone() {
                append_recovery(&mut db, rec);
            }
            needs = true;
            st.last_plugin_cold_failed += r.failed as u64;
            log_plugin_restore("Restored", &r);
        }
        let mut plugin_split = false;
        {
            let kv = self.kv.clone();
            let interval = self.backup_interval_ms;
            let mut last = st.last_backup;
            match plugin_storage::migrate_from_db(&self.kv, &db, true, || {
                let _ = snapshots::create_backup_and_rotate(&kv, &mut last, interval, true);
            }) {
                Ok(m) if m.migrated => {
                    db.set("pluginCustomStorage", Value::new_obj());
                    needs = true;
                    plugin_split = true;
                    log::info!("[PluginStorage] Migrated {} key(s), {:.1}MB from database.bin to kv", m.keys, m.bytes as f64 / 1048576.0);
                }
                Ok(_) => {}
                Err(e) => log::error!("[PluginStorage] Migration failed; plugin data stays in database.bin: {e}"),
            }
            st.last_backup = last;
        }
        // recoverLeakedPluginStorageKeys: reserved keys that older builds moved into kv.
        let leaked: Vec<(String, Value)> = plugin_storage::RESERVED_KEYS
            .iter()
            .filter_map(|k| self.kv.tx(|c| plugin_storage::get(c, k)).ok().flatten().filter(|v| !v.is_nullish()).map(|v| (k.to_string(), v)))
            .collect();
        if !leaked.is_empty() {
            self.create_backup(st, true);
            let present: HashSet<String> = self.kv.tx(|c| plugin_storage::list(c)).map(|l| l.into_iter().map(|(k, _)| k).collect()).unwrap_or_default();
            let mut lo = Obj::new();
            for (k, v) in &leaked {
                lo.insert(k.as_str(), v.clone());
            }
            let r = plugin_storage::resolve_upstream(&Value::from(lo), &|id| self.read_cold_result(id), &|k| present.contains(k), "leaked-kv");
            let res = self.kv.tx(|c| {
                for (k, v) in &r.assign {
                    plugin_storage::set(c, k, v)?;
                }
                for (k, _) in &leaked {
                    plugin_storage::remove(c, k)?;
                }
                Ok(())
            });
            match res {
                Ok(()) => {
                    if let Some(rec) = r.record.clone() {
                        append_recovery(&mut db, rec);
                    }
                    needs = true;
                    st.last_plugin_cold_failed += r.failed as u64;
                    log_plugin_restore("Recovered", &r);
                }
                Err(e) => log::error!("[PluginStorage] Recovering upstream plugin storage keys from kv failed; they stay as they are: {e}"),
            }
        }
        if needs {
            let enc = risusave::encode_legacy(&db);
            if let Err(e) = self.kv.set(DB_BLOB_KEY, &enc) {
                if !plugin_split {
                    return Err(DbError { message: e.to_string(), attempted_size: Some(enc.len()) });
                }
                log::error!("[PluginStorage] Blob persist after split failed; serving from kv: {e}");
                let err = DbError { message: e.to_string(), attempted_size: Some(enc.len()) };
                self.record_failure(st, &err, "decode:plugin-split");
                return Ok(db);
            }
            if create_backup {
                self.create_backup(st, false);
            }
        }
        Ok(db)
    }

    /// readColdPluginItem: Ok(None) = no such item, Err = unreadable.
    fn read_cold_result(&self, name: &str) -> Result<Option<Value>, String> {
        let canonical = match crate::backup::cold_storage_key(name) {
            Ok(k) => k,
            Err(e) => return Err(e),
        };
        let exists = self.kv.size(&canonical).ok().flatten().is_some() || self.kv.size(&format!("{canonical}.json")).ok().flatten().is_some();
        if !exists {
            return Ok(None);
        }
        self.read_cold_entry(name).map(Some).ok_or_else(|| format!("[ColdStorage] cold item {name} could not be read"))
    }

    fn read_cold_entry(&self, name: &str) -> Option<Value> {
        let mut key = name.strip_prefix("coldstorage/").map(str::to_string).unwrap_or_else(|| {
            let re_ok = name.strip_prefix("coldstorage_").map(|r| r.trim_end_matches(".json"));
            match re_ok {
                Some(u) if u.len() == 36 && u.chars().filter(|c| *c == '-').count() == 4 => u.to_string(),
                _ => name.to_string(),
            }
        });
        if key.ends_with(".json") {
            key.truncate(key.len() - 5);
        }
        if key.is_empty() || key.contains('/') || key.contains('\0') || key.contains('\\') || key == "." || key == ".." {
            return None;
        }
        let canonical = format!("coldstorage/{key}");
        let legacy = format!("{canonical}.json");
        let (sk, value) = match self.kv.get(&canonical).ok().flatten() {
            Some(v) => (canonical.clone(), v),
            None => (legacy.clone(), self.kv.get(&legacy).ok().flatten()?),
        };
        let (data, gz) = match risusave::gunzip(&value).ok().and_then(|t| crate::jsjson::parse(&t).ok()) {
            Some(v) => (v, true),
            None if sk != canonical => (crate::jsjson::parse(&value).ok()?, false),
            None => return None,
        };
        if sk != canonical || !gz {
            let _ = self.kv.set(&canonical, &risusave::gzip(&crate::jsjson::to_vec(&data)));
            if sk != canonical {
                let _ = self.kv.del(&sk);
            }
        }
        Some(data.normalized())
    }

    /// restoreColdStorageChat (in place). False = data missing.
    pub fn restore_cold_chat(&self, chat: &mut Value) -> bool {
        let data = chat.get("message").at(0).get("data").as_str().map(str::to_string);
        let Some(d) = data.filter(|d| d.starts_with(COLD_STORAGE_HEADER)) else { return true };
        let key = &d[COLD_STORAGE_HEADER.len()..];
        let Some(cold) = self.read_cold_entry(key) else {
            log::error!("[ColdStorage] data not found for key: {key}");
            return false;
        };
        if cold.is_arr() {
            chat.set("message", cold);
        } else if cold.get("message").truthy() {
            chat.set("message", cold.get("message").clone());
            for k in ["hypaV3Data", "scriptstate", "localLore"] {
                if cold.get(k).truthy() {
                    chat.set(k, cold.get(k).clone());
                }
            }
        }
        chat.set("lastDate", Value::Num(crate::auth::now_ms() as f64));
        true
    }

    fn restore_cold_storage_characters(&self, db: &mut Value) -> (usize, usize) {
        let idx: Vec<usize> = db.get("characters").as_arr().map(|a| a.iter().enumerate().filter(|(_, c)| c.get("coldstorage").truthy()).map(|(i, _)| i).collect()).unwrap_or_default();
        let (mut ok, mut bad) = (0, 0);
        for i in idx {
            let Some(c) = db.obj_mut().and_then(|o| o.get_mut("characters")).and_then(|v| v.arr_mut()).and_then(|a| a.get_mut(i)) else { continue };
            let key = crate::jsjson::to_js_string(c.get("coldstorage"));
            match self.read_cold_entry(&key).filter(|d| d.get("character").is_obj()) {
                Some(d) => {
                    if let (Some(o), Some(src)) = (c.obj_mut(), d.get("character").as_obj()) {
                        for (k, v) in src.iter() {
                            o.insert(k.clone(), v.clone());
                        }
                        o.remove("coldstorage");
                        o.remove("coldStoragedChats");
                    }
                    ok += 1;
                }
                None => {
                    log::error!("[ColdStorage] character data not found for key: {key}");
                    promote_failed_cold_stub(c, &key);
                    bad += 1;
                }
            }
        }
        (ok, bad)
    }

    /// initChatStoreFromDisk.
    pub fn init_chat_store_from_disk(&self, st: &mut DbState, db: Value) -> Value {
        let mut db = db;
        if !archive::find_unmerged(&self.kv, &db).is_empty() {
            match self.restore_archived_chats_for_disk(st, &db, "load") {
                Ok(d) => db = d,
                Err(e) => log::warn!("[Archive] load: could not restore chats from archive rows: {e}"),
            }
        }
        self.init_chat_store(st, &mut db);
        db
    }

    /// initChatStore: rebuild the store from a full database (mutates `db`
    /// like Node: hybrid `_stub` dropped, missing chat ids assigned).
    pub fn init_chat_store(&self, st: &mut DbState, db: &mut Value) {
        let previous = st.chat_store.take();
        let mut store: ChatStore = HashMap::new();
        self.carry_pending_activations(st, previous.as_ref(), db, &mut store);
        let n = db.get("characters").as_arr().map(|a| a.len()).unwrap_or(0);
        for ci in 0..n {
            let c = db.get("characters").at(ci);
            let Some(cha) = c.get("chaId").truthy().then(|| crate::jsjson::to_js_string(c.get("chaId"))) else { continue };
            if !c.get("chats").truthy() {
                continue;
            }
            let m = chats_of(c).len();
            let mut cc: HashMap<String, Value> = HashMap::new();
            for chi in 0..m {
                let chat = db.get("characters").at(ci).get("chats").at(chi);
                if !chat.truthy() {
                    continue;
                }
                let is_stub = matches!(chat.get("_stub"), Value::Bool(true));
                let has_msg = chat.get("message").is_arr();
                if is_stub && !has_msg {
                    continue;
                }
                let need_fix = is_stub || !chat.get("id").truthy();
                if need_fix {
                    let chat_mut = db
                        .obj_mut()
                        .and_then(|o| o.get_mut("characters"))
                        .and_then(|v| v.arr_mut())
                        .and_then(|a| a.get_mut(ci))
                        .and_then(|c| c.obj_mut())
                        .and_then(|o| o.get_mut("chats"))
                        .and_then(|v| v.arr_mut())
                        .and_then(|a| a.get_mut(chi));
                    if let Some(chm) = chat_mut {
                        if is_stub {
                            chm.delete("_stub");
                        }
                        if !chm.get("id").truthy() {
                            chm.set("id", Value::from(uuid()));
                        }
                    }
                }
                let chat = db.get("characters").at(ci).get("chats").at(chi);
                cc.insert(crate::jsjson::to_js_string(chat.get("id")), chat.clone());
            }
            if !cc.is_empty() {
                store.insert(cha, cc);
            }
        }
        self.carry_unlisted_posts(st, previous.as_ref(), db, &mut store);
        st.chat_store = Some(store);
    }

    fn carry_pending_activations(&self, st: &mut DbState, previous: Option<&ChatStore>, db: &Value, store: &mut ChatStore) {
        if st.pending_activations.is_empty() {
            return;
        }
        let listed: Vec<String> = db.get("characters").as_arr().map(|a| a.iter().filter_map(|c| c.get("chaId").as_str().filter(|s| !s.is_empty()).map(str::to_string)).collect()).unwrap_or_default();
        let stubs = archive::archived_stubs(db);
        st.pending_activations.retain(|cha, at| {
            let stub_at = stubs.iter().find(|s| s.get("chaId").as_str() == Some(cha)).and_then(|s| s.get("archivedAt").as_f64());
            if listed.contains(cha) || stub_at != Some(*at) {
                return false;
            }
            if let Some(chats) = previous.and_then(|p| p.get(cha)) {
                store.insert(cha.clone(), chats.clone());
            }
            true
        });
    }

    fn carry_unlisted_posts(&self, st: &mut DbState, previous: Option<&ChatStore>, db: &Value, store: &mut ChatStore) {
        if st.unlisted_posts.is_empty() {
            return;
        }
        let now = crate::auth::now_ms();
        let archived: Vec<String> = archive::archived_stubs(db).iter().filter_map(|s| s.get("chaId").as_str().map(str::to_string)).collect();
        st.unlisted_posts.retain(|(cha, chat), at| {
            if now - *at > UNLISTED_POST_TTL_MS || is_chat_listed(db, cha, chat) {
                return false;
            }
            if let Some(body) = previous.and_then(|p| p.get(cha)).and_then(|m| m.get(chat)) {
                if !archived.contains(cha) {
                    store.entry(cha.clone()).or_default().insert(chat.clone(), body.clone());
                }
            }
            true
        });
    }

    /// recordChatPost.
    pub fn record_chat_post(&self, st: &mut DbState, cha: &str, chat: &str) {
        if let Some(v) = &st.cache {
            if is_chat_listed(v, cha, chat) {
                return;
            }
        }
        st.unlisted_posts.insert((cha.to_string(), chat.to_string()), crate::auth::now_ms());
    }

    fn forget_listed_posts(&self, st: &mut DbState, db: &Value) {
        st.unlisted_posts.retain(|(cha, chat), _| !is_chat_listed(db, cha, chat));
    }

    // ── view ↔ disk shape ──

    /// stripDatabaseForClient.
    pub fn strip_for_client(&self, db: &Value, reconcile: bool) -> DbResult<Value> {
        let chats = strip_chats(db);
        Ok(self.manifests.strip(&chats, if reconcile { Activate::Reconcile } else { Activate::Yes })?)
    }

    /// hydrateDatabaseForDisk: stubs merged with the chat store, descriptors → arrays.
    pub fn hydrate_for_disk(&self, st: &DbState, view: &Value) -> DbResult<Value> {
        let merged = reassemble(view, st.chat_store.as_ref());
        Ok(self.manifests.hydrate(&merged)?)
    }

    // ── archive helpers that need the store ──

    pub fn archive_conflicts(&self, st: &DbState, prev: Option<&Value>, next: &Value, patch: Option<&[Value]>) -> Option<String> {
        archive::find_conflicts(&self.kv, prev, next, patch, |cha| st.chat_store.as_ref().map(|s| s.contains_key(cha)).unwrap_or(false))
    }
}

/// reassembleFullDb.
pub fn reassemble(view: &Value, store: Option<&ChatStore>) -> Value {
    let (Some(chars), Some(store)) = (view.get("characters").as_arr(), store) else { return view.clone() };
    if !view.get("characters").truthy() {
        return view.clone();
    }
    let mapped: Vec<Value> = chars
        .iter()
        .map(|c| {
            if !c.get("chaId").truthy() || !c.get("chats").truthy() {
                return c.clone();
            }
            let Some(cc) = store.get(&crate::jsjson::to_js_string(c.get("chaId"))) else { return c.clone() };
            let chats: Vec<Value> = chats_of(c)
                .iter()
                .map(|ch| {
                    if ch.truthy() && ch.get("_stub").truthy() && ch.get("id").truthy() {
                        merge_chat_stub(ch, cc.get(&crate::jsjson::to_js_string(ch.get("id"))))
                    } else {
                        ch.clone()
                    }
                })
                .collect();
            let mut n = c.clone();
            n.set("chats", Value::from(chats));
            n
        })
        .collect();
    let mut out = view.clone();
    out.set("characters", Value::from(mapped));
    out
}

pub fn is_chat_listed(db: &Value, cha: &str, chat: &str) -> bool {
    db.get("characters")
        .as_arr()
        .and_then(|a| a.iter().find(|c| c.get("chaId").as_str() == Some(cha)))
        .map(|c| chats_of(c).iter().any(|ch| ch.get("id").as_str() == Some(chat)))
        .unwrap_or(false)
}

fn char_mut(db: &mut Value, ci: usize) -> Option<&mut Value> {
    db.obj_mut()?.get_mut("characters")?.arr_mut()?.get_mut(ci)
}

/// assignMissingChatIds.
pub fn assign_missing_chat_ids(db: &mut Value) -> bool {
    let mut changed = false;
    let n = db.get("characters").as_arr().map(|a| a.len()).unwrap_or(0);
    for ci in 0..n {
        let need: Vec<usize> = chats_of(db.get("characters").at(ci))
            .iter()
            .enumerate()
            .filter(|(_, ch)| ch.truthy() && !ch.get("_stub").truthy() && !ch.get("id").truthy())
            .map(|(i, _)| i)
            .collect();
        for chi in need {
            if let Some(ch) = char_mut(db, ci).and_then(|c| c.obj_mut()).and_then(|o| o.get_mut("chats")).and_then(|v| v.arr_mut()).and_then(|a| a.get_mut(chi)) {
                ch.set("id", Value::from(uuid()));
                changed = true;
            }
        }
    }
    changed
}

/// normalizeOrphanFolderIds.
pub fn normalize_orphan_folder_ids(db: &mut Value) -> bool {
    let mut changed = false;
    let n = db.get("characters").as_arr().map(|a| a.len()).unwrap_or(0);
    for ci in 0..n {
        let c = db.get("characters").at(ci);
        let valid: Vec<String> = c.get("chatFolders").as_arr().map(|f| f.iter().filter(|x| x.get("id").truthy()).map(|x| crate::jsjson::to_js_string(x.get("id"))).collect()).unwrap_or_default();
        let bad: Vec<usize> = chats_of(c)
            .iter()
            .enumerate()
            .filter(|(_, ch)| ch.truthy() && ch.get("folderId").truthy() && !valid.contains(&crate::jsjson::to_js_string(ch.get("folderId"))))
            .map(|(i, _)| i)
            .collect();
        for chi in bad {
            if let Some(ch) = char_mut(db, ci).and_then(|c| c.obj_mut()).and_then(|o| o.get_mut("chats")).and_then(|v| v.arr_mut()).and_then(|a| a.get_mut(chi)) {
                ch.set("folderId", Value::Null);
                changed = true;
            }
        }
    }
    changed
}

/// dedupeCharacterAndChatIds.
pub fn dedupe_ids(db: &mut Value) -> Vec<String> {
    let mut renamed = Vec::new();
    let Some(n) = db.get("characters").as_arr().map(|a| a.len()) else { return renamed };
    let mut seen: std::collections::HashSet<String> = std::collections::HashSet::new();
    for ci in 0..n {
        let c = db.get("characters").at(ci);
        if !c.is_obj() {
            continue;
        }
        let cur = c.get("chaId");
        let cur_s = cur.truthy().then(|| crate::jsjson::to_js_string(cur));
        let cha = match cur_s {
            Some(s) if !seen.contains(&s) => s,
            other => {
                let next = uuid();
                if let Some(old) = other {
                    renamed.push(format!("character {old} → {next}"));
                }
                if let Some(cm) = char_mut(db, ci) {
                    cm.set("chaId", Value::from(next.as_str()));
                }
                next
            }
        };
        seen.insert(cha.clone());
        let m = db.get("characters").at(ci).get("chats").as_arr().map(|a| a.len());
        let Some(m) = m else { continue };
        for chi in 0..m {
            let ch = db.get("characters").at(ci).get("chats").at(chi);
            if !ch.is_obj() {
                continue;
            }
            let id = ch.get("id");
            let ids = id.truthy().then(|| crate::jsjson::to_js_string(id));
            let fin = match ids {
                Some(s) if !seen.contains(&s) => s,
                other => {
                    let next = uuid();
                    if let Some(old) = other {
                        renamed.push(format!("chat {cha}/{old} → {next}"));
                    }
                    if let Some(chm) = char_mut(db, ci).and_then(|c| c.obj_mut()).and_then(|o| o.get_mut("chats")).and_then(|v| v.arr_mut()).and_then(|a| a.get_mut(chi)) {
                        chm.set("id", Value::from(next.as_str()));
                    }
                    next
                }
            };
            seen.insert(fin);
        }
    }
    renamed
}

fn promote_failed_cold_stub(c: &mut Value, key: &str) {
    let defaults = crate::jsjson::parse(
        br#"{"firstMessage":"","desc":"","notes":"","chatFolders":[],"emotionImages":[],"bias":[],"viewScreen":"none","globalLore":[],
        "sdData":[["always","solo, 1girl"],["negative",""],["|character's appearance",""],["current situation",""],["$character's pose",""],["$character's emotion",""],["current location",""]],
        "utilityBot":false,"customscript":[],"exampleMessage":"","creatorNotes":"","systemPrompt":"","postHistoryInstructions":"","alternateGreetings":[],"tags":[],"creator":"","characterVersion":"","personality":"","scenario":"","firstMsgIndex":-1,"replaceGlobalNote":"","additionalText":"",
        "triggerscript":[{"comment":"","type":"manual","conditions":[],"effect":[{"type":"v2Header","code":"","indent":0}]},{"comment":"New Event","type":"manual","conditions":[],"effect":[]}]}"#,
    )
    .unwrap();
    for (k, v) in defaults.as_obj().unwrap().iter() {
        if c.get(k).is_nullish() {
            c.set(k, v.clone());
        }
    }
    c.set("firstMsgIndex", Value::Num(-1.0));
    if !c.get("chats").as_arr().map(|a| !a.is_empty()).unwrap_or(false) {
        c.set("chats", crate::jsjson::parse(br#"[{"message":[],"note":"","name":"Chat 1","localLore":[]}]"#).unwrap());
    }
    let desc = c.get("desc").as_str().unwrap_or("").to_string();
    c.set("desc", Value::from(format!("[Cold storage restore failed. Original key: {key}]\n\n{desc}").trim().to_string()));
    c.delete("coldstorage");
    c.delete("coldStoragedChats");
}

fn append_recovery(db: &mut Value, rec: Value) {
    let mut list = db.get("nodeOnlyPluginStorageRecovery").as_arr().cloned().unwrap_or_default();
    list.push(rec);
    db.set("nodeOnlyPluginStorageRecovery", Value::from(list));
}

fn log_plugin_restore(action: &str, r: &plugin_storage::UpstreamResolved) {
    if r.restored > 0 {
        log::info!("[ColdStorage] {action} {} plugin storage key(s) from cold storage", r.restored);
    }
    if r.failed > 0 {
        log::error!("[ColdStorage] {} plugin storage item(s) could not be restored; details are kept in nodeOnlyPluginStorageRecovery. Cold storage KV data is preserved.", r.failed);
    }
}

/// hasRemoteBlocks (utils.cjs).
pub fn has_remote_blocks(data: &[u8]) -> bool {
    const M: &[u8] = b"RISUSAVE\0";
    if data.len() < 11 || !data.starts_with(M) || data.starts_with(&risusave::MAGIC[..9]) {
        return false;
    }
    let mut off = M.len();
    while off + 7 <= data.len() {
        let ty = data[off];
        let nl = data[off + 2] as usize;
        let lo = off + 3 + nl;
        if lo + 4 > data.len() {
            break;
        }
        let len = u32::from_le_bytes([data[lo], data[lo + 1], data[lo + 2], data[lo + 3]]) as usize;
        if ty == 6 {
            return true;
        }
        off = lo + 4 + len;
    }
    false
}

pub fn jsstr(s: &str) -> JsStr {
    JsStr::from(s)
}
