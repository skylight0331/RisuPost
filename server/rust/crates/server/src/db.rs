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

use crate::lock::LockExt;
use crate::archive;
use crate::asset_manifest::{Activate, AssetManifestStore};
use crate::jshash::{calculate_hash, hex, RootHashes};
use crate::doc_store::{DocChanges, DocKind, DocOptions, DocStore, DocSwitch, PreparedDoc, RowId};
use crate::kv::Kv;
#[cfg(test)]
use crate::kv::DB_BLOB_KEY;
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

mod lazy_rows;
use lazy_rows::LazyRows;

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
    // An opaque alias is valid for exactly one patched view. A legacy reader
    // can still ask for its MD5 without invalidating the writer's alias.
    patch_revision: Option<String>,
    /// Encoded client view for `cache` (same Arc), reused by read/etag.
    view_bytes: Option<(Value, Bytes)>,
    pub pending_activations: HashMap<String, f64>,
    unlisted_posts: HashMap<(String, String), i64>,
    /// Chat bodies that exist only in memory (from `pending_activations` or
    /// `unlisted_posts`), retained when `release_all_caches` drops `chat_store`
    /// and merged back on the next `init_chat_store`.
    retained_chats: ChatStore,
    pub last_failure: Option<Value>,
    pub last_persist_ms: Option<u64>,
    pub last_backup: Option<i64>,
    reported_unresolved: Vec<String>,
    /// Failure counts of the last decode's cold storage restores (import result).
    pub last_cold_failed: u64,
    pub last_plugin_cold_failed: u64,
    /// database.bin as a view-only load read it (chat bodies not decoded
    /// yet): (content fingerprint, bytes). `ensure_chat_store` decodes the
    /// chat bodies from these bytes while the stored blob still has that
    /// fingerprint, and reads the blob again otherwise.
    deferred_blob: Option<(Vec<u8>, Bytes)>,
    /// A background decode of `deferred_blob` was started (one at a time).
    warm_started: bool,
    /// Row store: the document as the last persist wrote it, to tell which
    /// rows the next one must write (None: write them all).
    rows_base: Option<RowsBase>,
    lazy_rows: Option<LazyRows>,
    /// Where that background decode leaves its result: `ensure_chat_store`
    /// waits for it instead of decoding the same blob a second time.
    warm_slot: Option<Arc<WarmSlot>>,
}

/// What the last row-store persist wrote (R11 S2): the client view and the
/// chat bodies it was built from. Values are copy-on-write, so an unchanged
/// character or chat is the same allocation (`Value::ptr_eq`) next time.
struct RowsBase {
    /// `DocStore::generation` after that persist: any other write since → all rows.
    gen: u64,
    view: Value,
    /// chaId → chatId → the chat body as written.
    chats: HashMap<String, HashMap<String, Value>>,
}

/// Chat bodies of a full document by (chaId, chatId) as `init_chat_store` keys them.
fn chats_by_id(full: &Value) -> HashMap<String, HashMap<String, Value>> {
    let mut out: HashMap<String, HashMap<String, Value>> = HashMap::new();
    for c in full.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if !c.get("chaId").truthy() {
            continue;
        }
        let cha = crate::jsjson::to_js_string(c.get("chaId"));
        for ch in chats_of(c) {
            // init_chat_store leaves a stub without a body out of the store.
            let bodiless = matches!(ch.get("_stub"), Value::Bool(true)) && !ch.get("message").is_arr();
            if ch.truthy() && ch.get("id").truthy() && !bodiless {
                out.entry(cha.clone()).or_default().insert(crate::jsjson::to_js_string(ch.get("id")), ch.clone());
            }
        }
    }
    out
}

/// Same value for change tracking: the same allocation for objects/arrays.
fn same_value(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Obj(_), Value::Obj(_)) | (Value::Arr(_), Value::Arr(_)) => a.ptr_eq(b),
        (Value::Obj(_) | Value::Arr(_), _) | (_, Value::Obj(_) | Value::Arr(_)) => false,
        _ => a.deep_eq(b) && std::mem::discriminant(a) == std::mem::discriminant(b),
    }
}

/// Result of a background decode of `deferred_blob` (fingerprint `fp`).
pub struct WarmSlot {
    fp: Vec<u8>,
    /// Row store: decode by rebuilding from the rows (the bytes are empty).
    rows: Option<Arc<dyn DocStore>>,
    /// None: still decoding. Some(None): failed (or the task was dropped).
    /// Some(Some(db)): decoded; taken by whoever installs it.
    result: Mutex<Option<Option<Value>>>,
    done: std::sync::Condvar,
}

impl WarmSlot {
    fn set(&self, v: Option<Value>) {
        let mut r = self.result.lock().unwrap_or_else(|e| e.into_inner());
        if r.is_none() {
            *r = Some(v);
        }
        self.done.notify_all();
    }

    /// Waits for the decode; Some(db) once (the decoded document), None
    /// when it failed or was already taken.
    fn take_waiting(&self) -> Option<Value> {
        let mut r = self.result.lock().unwrap_or_else(|e| e.into_inner());
        while r.is_none() {
            r = self.done.wait(r).unwrap_or_else(|e| e.into_inner());
        }
        r.as_mut().and_then(|v| v.take())
    }
}

/// The background decode's end of a [`WarmSlot`]. Dropped without
/// [`WarmFiller::fill`] (failure, panic, task never ran) it marks the decode
/// failed, so a waiting `ensure_chat_store` decodes by itself.
pub struct WarmFiller(Arc<WarmSlot>);

impl WarmFiller {
    pub fn fill(self, db: Value) {
        self.0.set(Some(db));
    }

    /// Decodes `raw` (the deferred chat bodies) and fills the slot, on a
    /// thread of its own: true once filled. Not on the blocking pool —
    /// `ensure_chat_store` waits for this while holding the storage queue,
    /// and the requests queued behind it each hold a pool thread, so a
    /// decode queued for a pool thread could wait forever (0.8.3). If the
    /// thread cannot start, the filler is dropped and the waiter decodes.
    pub fn decode_in_background(self, raw: Bytes) -> tokio::sync::oneshot::Receiver<bool> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        let spawned = std::thread::Builder::new().name("warm-chat-decode".into()).spawn(move || {
            // Row store: no bytes were kept; the document is rebuilt from its rows.
            let decoded = match &self.0.rows {
                Some(doc) if raw.is_empty() => match doc.load_full_value(true) {
                    Ok(Some(mut db)) => {
                        risusave::ensure_bot_preset_ids(&mut db);
                        Ok(db)
                    }
                    _ => Err(risusave::DecodeError("rows".into())),
                },
                _ => risusave::decode(&raw, &DecodeOptions { normalize: true, ..Default::default() }),
            };
            let ok = match decoded {
                Ok(db) => {
                    self.fill(db);
                    true
                }
                Err(_) => false,
            };
            let _ = tx.send(ok);
        });
        if let Err(e) = spawned {
            log::warn!("[Load] cannot start the background decode of the chat bodies: {e}");
        }
        rx
    }
}

impl Drop for WarmFiller {
    fn drop(&mut self) {
        self.0.set(None);
    }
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
    /// 0.8.6: the folder holds 0.9.0+'s row format (`storage_format`): the
    /// database is neither read nor written. Fixed at start.
    pub format_lock: Option<crate::storage_format::Lock>,
    /// R11 S1: where the database document lives on disk (`doc_store`),
    /// chosen at start from the same marker as `format_lock`. A
    /// [`DocSwitch`]: the revert to the legacy format swaps it while running.
    pub doc: Arc<dyn DocStore>,
    pub doc_switch: Arc<DocSwitch>,
    /// What the start did about the storage format (S3: migration outcome).
    pub doc_note: Option<crate::doc_rows::StartNote>,
    pub doc_options: DocOptions,
    /// The outcome of the last "back to the old format" of this run, for a
    /// page whose request was cut off before the answer came.
    pub last_revert: Mutex<Option<serde_json::Value>>,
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

impl DbState {
    pub(crate) fn has_uncommitted_chats(&self) -> bool {
        let now = crate::auth::now_ms();
        !self.pending_activations.is_empty()
            || self.unlisted_posts.values().any(|at| now - *at <= UNLISTED_POST_TTL_MS)
            || self.lazy_rows.as_ref().is_some_and(|rows| !rows.writes.is_empty())
    }

    pub fn revision(&self) -> Option<&String> {
        self.cache.as_ref()?;
        self.patch_revision.as_ref()
    }

    pub fn current_etag(&self) -> Option<String> {
        self.etag.clone().or_else(|| self.revision().cloned())
    }
}

impl DbCtx {
    pub fn new(kv: Arc<Kv>, manifest_cache: Option<usize>, backup_interval_ms: u64, retry_ms: u64) -> rusqlite::Result<DbCtx> {
        Self::with_options(kv, manifest_cache, backup_interval_ms, retry_ms, DocOptions::default())
    }

    /// [`Self::new`] with the storage-format options (R11 S3: the flag, verify, test failpoints).
    pub fn with_options(kv: Arc<Kv>, manifest_cache: Option<usize>, backup_interval_ms: u64, retry_ms: u64, doc_options: DocOptions) -> rusqlite::Result<DbCtx> {
        let opened = crate::doc_store::open_with(kv.clone(), &doc_options)?;
        let format_lock = opened.lock;
        let doc_switch = Arc::new(DocSwitch::new(kv.clone(), opened.store));
        if let Some(l) = &format_lock {
            log::warn!(
                "[Load] This data folder was moved to a newer storage format (doc/meta format={:?} state={:?}) by RisuPost 0.9.0 or later. The database is not opened, synced or written; nothing is deleted.",
                l.format, l.state
            );
        }
        Ok(DbCtx {
            format_lock,
            doc: doc_switch.clone(),
            doc_switch,
            doc_note: opened.note,
            doc_options,
            last_revert: Mutex::new(None),
            manifests: AssetManifestStore::new(kv.clone(), manifest_cache)?,
            kv,
            backup_interval_ms,
            retry_ms,
            persist_due: Mutex::new(None),
            persist_notify: tokio::sync::Notify::new(),
            persist_running: std::sync::atomic::AtomicBool::new(false),
        })
    }

    /// True when the folder is in 0.9.0+'s format (see `format_lock`).
    pub fn locked(&self) -> bool {
        self.format_lock.is_some()
    }

    /// Err (message [`crate::storage_format::MESSAGE`]) on a locked folder.
    pub fn refuse_if_locked(&self) -> DbResult<()> {
        if self.locked() {
            return Err(crate::storage_format::MESSAGE.into());
        }
        Ok(())
    }

    // ── persist scheduling ──

    pub fn schedule_persist(&self, delay: Duration) {
        *self.persist_due.lock_or_recover() = Some(Instant::now() + delay);
        self.persist_notify.notify_one();
    }
    pub fn cancel_persist(&self) {
        *self.persist_due.lock_or_recover() = None;
    }
    pub fn persist_pending(&self) -> bool {
        self.persist_due.lock_or_recover().is_some()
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
        if self.locked() {
            return;
        }
        if let Err(e) = snapshots::create_backup_and_rotate(&*self.doc, &mut st.last_backup, self.backup_interval_ms, force) {
            log::warn!("[Backup] Backup rotation failed: {e}");
        }
    }

    /// flushPendingDb: write a pending debounced persist now.
    pub fn flush_pending(&self, st: &mut DbState) -> DbResult<()> {
        let due = self.persist_due.lock_or_recover().take();
        // Locked: nothing loads, so nothing can be pending; never write.
        if due.is_none() || self.locked() {
            return Ok(());
        }
        self.write_pending(st, "flush")
    }

    /// writePendingDb / the persist timer body.
    pub fn write_pending(&self, st: &mut DbState, source: &str) -> DbResult<()> {
        if self.locked() {
            return Ok(());
        }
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
        let Some(raw) = self.doc.read_encoded()? else { return Ok(()) };
        let db = risusave::decode(&Bytes::from(raw), &DecodeOptions { normalize: true, ..Default::default() })?;
        let view = self.strip_for_client(&db, true)?;
        let full = self.hydrate_for_disk(st, &view)?;
        self.doc.write(&self.doc.prepare(&full))?;
        Ok(())
    }

    /// persistDbCacheWithChats.
    pub fn persist_cache_with_chats(&self, st: &mut DbState) -> DbResult<()> {
        self.refuse_if_locked()?;
        let Some(view) = st.cache.clone() else { return Ok(()) };
        let t0 = Instant::now();
        if self.persist_loaded_rows(st, &view)? {
            st.last_persist_ms = Some(t0.elapsed().as_millis() as u64);
            log::debug!("[Persist] lazy rows total: {} ms", t0.elapsed().as_millis());
            return Ok(());
        }
        self.ensure_chat_store(st)?;
        let mut full = self.hydrate_for_disk(st, &view)?;
        let losses = find_stub_flag_loss(&full);
        if !losses.is_empty() {
            st.cache = None;
            st.hashes = None;
            st.view_bytes = None;
            st.patch_revision = None;
            st.etag = None;
            return Err(format!(
                "persist aborted: {} chat(s) lost _stub flag without upgrade — would silently strip messages on disk. sample=[{}]",
                losses.len(),
                losses.iter().take(3).cloned().collect::<Vec<_>>().join(", ")
            )
            .into());
        }
        let mut archive_merged = false;
        if !archive::find_unmerged(&self.kv, &full).is_empty() {
            match self.restore_archived_chats_for_disk(st, &full, "persist") {
                Ok(f) => {
                    full = f;
                    archive_merged = true;
                }
                Err(e) => {
                    st.cache = None;
                    st.hashes = None;
                    st.view_bytes = None;
                    st.patch_revision = None;
                    st.etag = None;
                    return Err(format!("persist aborted: a deactivated character's archive row is unreadable — {e}").into());
                }
            }
        }
        log::debug!("[Persist] hydrate: {} ms", t0.elapsed().as_millis());
        // The legacy store rewrites the whole document whatever `changes`
        // says; the row store writes the rows that changed (S2).
        let rows = self.doc.kind() != DocKind::Legacy;
        let changes = if rows && !archive_merged { self.rows_changes(st, &view) } else { DocChanges::everything() };
        let written_chats = rows.then(|| chats_by_id(&full));
        if let Err(e) = self.doc.persist(&full, &changes) {
            st.rows_base = None;
            return Err(DbError { message: e.error.to_string(), attempted_size: Some(e.attempted_size) });
        }
        log::debug!("[Persist] kv.set: {} ms", t0.elapsed().as_millis());
        self.init_chat_store(st, &mut full);
        st.rows_base = written_chats.map(|chats| RowsBase { gen: self.doc.generation(), view: view.clone(), chats });
        st.last_persist_ms = Some(t0.elapsed().as_millis() as u64);
        log::debug!("[Persist] total: {} ms", t0.elapsed().as_millis());
        Ok(())
    }

    /// Which rows changed since the last persist (row store): characters and
    /// big root keys whose view value is not the same allocation, chats whose
    /// body is not (their character too: its stubs follow the bodies). Any
    /// doubt — no base, another write since, duplicate ids — is "everything".
    fn rows_changes(&self, st: &DbState, view: &Value) -> DocChanges {
        let Some(base) = &st.rows_base else { return DocChanges::everything() };
        let Some(store) = st.chat_store.as_ref().or_else(|| st.lazy_rows.as_ref().map(|r| &r.writes)) else { return DocChanges::everything() };
        if base.gen != self.doc.generation() || !view.is_obj() || !base.view.is_obj() {
            return DocChanges::everything();
        }
        let mut rows: HashSet<RowId> = HashSet::new();
        rows.insert(RowId::Root);
        for k in crate::doc_rows::SPLIT_KEYS {
            if !same_value(view.get(k), base.view.get(k)) {
                rows.insert(RowId::RootKey(k.to_string()));
            }
        }
        let ids = |v: &Value| -> Option<HashMap<String, Value>> {
            let mut m = HashMap::new();
            for c in v.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                let Some(id) = c.get("chaId").as_str().filter(|s| !s.is_empty()) else { continue };
                if m.insert(id.to_string(), c.clone()).is_some() {
                    return None;
                }
            }
            Some(m)
        };
        let (Some(now), Some(before)) = (ids(view), ids(&base.view)) else { return DocChanges::everything() };
        // A chat row is built from TWO sources: `merge_chat_stub(stub in the
        // view, body in the chat store)` — name / lastDate / folderId /
        // modules come from the stub. So a chat row changes when its body
        // changes (below) OR its stub in the view does (an /api/patch of a
        // chat's name or folder touches only the stub). For every character
        // whose view value is not the same allocation, compare its chat
        // elements one by one with the last persist's (same allocation =
        // unchanged); a new, changed or ambiguous (duplicate id) element
        // marks that chat row. Unchanged rows cost nothing to re-mark: the
        // store is content-addressed.
        let stubs = |c: &Value| -> HashMap<String, Option<Value>> {
            let mut m: HashMap<String, Option<Value>> = HashMap::new();
            for ch in chats_of(c) {
                if !ch.get("id").truthy() {
                    continue;
                }
                let id = crate::jsjson::to_js_string(ch.get("id"));
                match m.get_mut(&id) {
                    Some(slot) => *slot = None, // duplicate id: always rewrite
                    None => {
                        m.insert(id, Some(ch.clone()));
                    }
                }
            }
            m
        };
        for (id, c) in &now {
            let b = before.get(id);
            if b.map(|b| b.ptr_eq(c)).unwrap_or(false) {
                continue;
            }
            rows.insert(RowId::Character(id.clone()));
            let old = b.map(|b| stubs(b)).unwrap_or_default();
            for (chat, cur) in stubs(c) {
                let same = match (cur, old.get(&chat)) {
                    (Some(cur), Some(Some(prev))) => same_value(&cur, prev),
                    _ => false,
                };
                if !same {
                    rows.insert(RowId::Chat(id.clone(), chat));
                }
            }
        }
        for (cha, m) in store {
            let b = base.chats.get(cha);
            for (chat, v) in m {
                if !b.and_then(|b| b.get(chat)).map(|x| x.ptr_eq(v)).unwrap_or(false) {
                    rows.insert(RowId::Chat(cha.clone(), chat.clone()));
                    rows.insert(RowId::Character(cha.clone()));
                }
            }
        }
        for (cha, m) in &base.chats {
            let cur = store.get(cha);
            if m.keys().any(|chat| !cur.map(|c| c.contains_key(chat)).unwrap_or(false)) {
                rows.insert(RowId::Character(cha.clone()));
            }
        }
        DocChanges { everything: false, rows }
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

    // ── storage format (R11 S3) ──

    /// `/api/db/storage-format`: which format the folder is in and how it got there.
    pub fn storage_status(&self) -> serde_json::Value {
        let kind = match self.doc.kind() {
            DocKind::Legacy => serde_json::json!("legacy"),
            DocKind::Rows(_) => serde_json::json!("rows"),
        };
        let attempts = self.kv.get(crate::doc_rows::ATTEMPTS_KEY).ok().flatten().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok());
        let note = self.doc_note.as_ref();
        serde_json::json!({
            "format": kind,
            "locked": self.locked(),
            "wanted": if self.doc_options.want_rows { "rows" } else { "legacy" },
            "startNote": note.map(|n| n.text.as_str()),
            "startNoteCode": note.map(|n| n.code),
            "startNoteData": note.map(|n| n.data.clone()).unwrap_or(serde_json::Value::Null),
            "lastMigrationFailure": attempts,
            "legacyKept": self.kv.size(crate::doc_rows::LEGACY_KEPT_KEY).ok().flatten(),
            "rows": self.doc.status(),
            "setting": crate::doc_rows::setting(&self.kv),
            "formatFromEnv": self.doc_options.format_from_env,
            "lastRevert": self.last_revert.lock().unwrap_or_else(|e| e.into_inner()).clone(),
        })
    }

    /// "Back to the old format": writes database.bin from the rows (and the
    /// row snapshots back as legacy snapshots), removes the rows and the
    /// marker, and switches this server to the legacy store. Holding the
    /// storage queue.
    /// Returns the snapshots left out because they could not be rebuilt.
    /// The outcome is also kept for [`Self::storage_status`] (`lastRevert`):
    /// it runs to the end even when the request that asked for it is cut off.
    pub fn revert_to_legacy(&self, st: &mut DbState) -> DbResult<Vec<String>> {
        self.refuse_if_locked()?;
        if self.doc.kind() == DocKind::Legacy {
            return Err("The database is already in the old format.".into());
        }
        let started = crate::auth::now_ms();
        let r = self.revert_inner(st);
        let outcome = match &r {
            Ok(skipped) => serde_json::json!({"ok": true, "startedAt": started, "finishedAt": crate::auth::now_ms(), "skippedSnapshots": skipped, "error": null}),
            Err(e) => serde_json::json!({"ok": false, "startedAt": started, "finishedAt": crate::auth::now_ms(), "skippedSnapshots": [], "error": e.message}),
        };
        *self.last_revert.lock().unwrap_or_else(|e| e.into_inner()) = Some(outcome);
        r
    }

    /// Removes `database/legacy-0.8.bin` (the copy kept at the migration)
    /// and the chunks only it held, in the row format only. Returns the
    /// bytes it took (None: nothing removed) and why not, if not.
    pub fn drop_legacy_copy(&self) -> DbResult<(Option<i64>, Option<&'static str>)> {
        use crate::doc_rows::LEGACY_KEPT_KEY;
        if self.locked() {
            return Ok((None, Some("locked")));
        }
        if self.doc.kind() == DocKind::Legacy {
            return Ok((None, Some("notRowFormat")));
        }
        let Some(size) = self.kv.size(LEGACY_KEPT_KEY)? else { return Ok((None, Some("noCopy"))) };
        self.kv.tx(|c| crate::kv::raw::del(c, LEGACY_KEPT_KEY))?;
        let chunks = self.kv.gc_chunks().unwrap_or(0);
        log::info!("[DocRows] Removed the old-format copy kept at the migration ({LEGACY_KEPT_KEY}, {size} bytes; {chunks} chunk(s) freed).");
        Ok((Some(size), None))
    }

    fn revert_inner(&self, st: &mut DbState) -> DbResult<Vec<String>> {
        self.flush_pending(st)?;
        let skipped = crate::doc_rows::revert(&self.kv, &self.doc_options.failpoint)?;
        self.doc_switch.set(Arc::new(crate::doc_store::LegacyDoc::new(self.kv.clone())));
        self.invalidate(st);
        Ok(skipped)
    }

    // ── load ──

    /// loadDbCacheIfMissing. Returns false when there is no blob on disk.
    pub fn load_cache_if_missing(&self, st: &mut DbState, create_backup: bool) -> DbResult<bool> {
        // Before anything else: "no blob" here would read as a new, empty database.
        self.refuse_if_locked()?;
        if st.cache.is_some() {
            return Ok(true);
        }
        self.flush_pending(st)?;
        let t = Instant::now();
        let lap = |what: &str| log::debug!("[Load] {what}: {} ms", t.elapsed().as_millis());
        // View-only load: nothing in memory to carry over and no migration pending.
        let view_only = st.chat_store.is_none()
            && st.pending_activations.is_empty()
            && st.unlisted_posts.is_empty()
            && st.retained_chats.is_empty()
            && self.kv.get(REMOTE_MIGRATION_MARKER)?.map(|v| !v.is_empty()).unwrap_or(false);
        if self.doc.kind() != DocKind::Legacy {
            return self.load_rows(st, view_only, create_backup);
        }
        let fp = if view_only { self.doc.fingerprint()? } else { None };
        let Some(raw) = self.doc.read_encoded()? else { return Ok(false) };
        let raw = Bytes::from(raw);
        lap("kv.get");
        if let Some(fp) = fp {
            // The bytes belong to this fingerprint only if nothing wrote in between.
            if self.doc.fingerprint()?.as_deref() == Some(fp.as_slice()) {
                if let Some(view) = self.view_only(st, &raw)? {
                    lap("view-only decode + strip");
                    st.deferred_blob = Some((fp, raw));
                    st.warm_started = false;
                    st.warm_slot = None;
                    self.set_cache(st, view, None);
                    return Ok(true);
                }
                lap("view-only not possible");
            }
        }
        let view = self.load_full(st, raw, create_backup)?;
        lap("full load");
        self.set_cache(st, view, None);
        Ok(true)
    }

    /// [`Self::load_cache_if_missing`] on the row store: the view straight
    /// from the character rows (chat rows not read) when a view-only load is
    /// possible. Load bodies on demand on large databases, in the background
    /// for smaller ones. Otherwise read the whole document from its rows.
    fn load_rows(&self, st: &mut DbState, view_only: bool, create_backup: bool) -> DbResult<bool> {
        let t = Instant::now();
        let Some(fp) = self.doc.fingerprint()? else { return Ok(false) };
        if view_only {
            if let Some(mut p) = self.doc.load_view_value()? {
                let original = p.clone();
                risusave::ensure_bot_preset_ids(&mut p);
                if p.ptr_eq(&original) && self.view_only_safe(&mut p) {
                    st.last_cold_failed = 0;
                    st.last_plugin_cold_failed = 0;
                    let view = self.strip_for_client(&p, true)?.normalized();
                    log::debug!("[Load] rows: view-only load: {} ms", t.elapsed().as_millis());
                    // No bytes to keep: the background decode rebuilds from the rows.
                    // Keep the exact view from disk. The first PATCH may
                    // already be in flight when the body decoder finishes.
                    st.rows_base = Some(RowsBase { gen: self.doc.generation(), view: view.clone(), chats: HashMap::new() });
                    st.lazy_rows = LazyRows::from_view(self, &p);
                    st.deferred_blob = Some((fp, Bytes::new()));
                    st.warm_started = false;
                    st.warm_slot = None;
                    self.set_cache(st, view, None);
                    return Ok(true);
                }
            }
        }
        let Some(db) = self.decode_stored(st, create_backup)? else { return Ok(false) };
        let db = self.init_chat_store_from_disk(st, db);
        let view = self.strip_for_client(&db, true)?.normalized();
        log::debug!("[Load] rows: full load: {} ms", t.elapsed().as_millis());
        self.set_cache(st, view, None);
        Ok(true)
    }

    /// The stored document decoded for use, with the load's fixes
    /// (`decode_with_persistent_ids`): legacy from its bytes, the row store
    /// straight from its rows. None = no document.
    pub fn decode_stored(&self, st: &mut DbState, create_backup: bool) -> DbResult<Option<Value>> {
        self.refuse_if_locked()?;
        if self.doc.kind() == DocKind::Legacy {
            let Some(raw) = self.doc.read_encoded()? else { return Ok(None) };
            return self.decode_with_persistent_ids(st, Bytes::from(raw), create_backup).map(Some);
        }
        self.migrate_remote_blocks(st)?;
        let t = Instant::now();
        let Some(mut db) = self.doc.load_full_value(true)? else { return Ok(None) };
        risusave::ensure_bot_preset_ids(&mut db);
        log::debug!("[Load] rows: document rebuilt: {} ms", t.elapsed().as_millis());
        self.finish_decoded(st, db, create_backup).map(Some)
    }

    /// The whole load: decode, fixes, chat store from disk; returns the client view.
    fn load_full(&self, st: &mut DbState, raw: Bytes, create_backup: bool) -> DbResult<Value> {
        let db = self.decode_with_persistent_ids(st, raw, create_backup)?;
        let db = self.init_chat_store_from_disk(st, db);
        Ok(self.strip_for_client(&db, true)?.normalized())
    }

    /// The client view from `raw` without decoding chat bodies, when that
    /// gives exactly what the full load would: the load would change nothing
    /// in the document (no ids to assign or rename, no orphan folders, no cold
    /// storage, no plugin storage to move or recover, no archived chats to
    /// merge back, no hybrid stubs) — every one of those needs the whole
    /// document, and the full load does them. `None`: load it whole.
    fn view_only(&self, st: &mut DbState, raw: &Bytes) -> DbResult<Option<Value>> {
        let Some(mut p) = risusave::decode_view(raw) else { return Ok(None) };
        if !self.view_only_safe(&mut p) {
            return Ok(None);
        }
        st.last_cold_failed = 0;
        st.last_plugin_cold_failed = 0;
        Ok(Some(self.strip_for_client(&p, true)?.normalized()))
    }

    /// Whether the full load (`decode_with_persistent_ids` +
    /// `init_chat_store_from_disk`) would leave the document `p` as it is.
    /// May change `p` (only when the answer is false).
    pub(crate) fn view_only_safe(&self, p: &mut Value) -> bool {
        for c in p.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
            if c.get("coldstorage").truthy() {
                return false;
            }
            for ch in chats_of(c) {
                if !ch.truthy() {
                    continue;
                }
                // init_chat_store fixes hybrid stubs (and non-object chats would be "fixed" too).
                if !ch.is_obj() || (matches!(ch.get("_stub"), Value::Bool(true)) && ch.get("message").is_arr()) {
                    return false;
                }
            }
        }
        if assign_missing_chat_ids(p) || normalize_orphan_folder_ids(p) {
            return false;
        }
        // dedupe also gives a missing character id a fresh one without reporting it:
        // any change at all copies the document (copy-on-write), so compare identities.
        let before = p.clone();
        if !dedupe_ids(p).is_empty() || !p.ptr_eq(&before) {
            return false;
        }
        let storage = p.get("pluginCustomStorage");
        if plugin_storage::has_reserved_keys(storage) || storage.as_obj().map(|o| !o.is_empty()).unwrap_or(false) {
            return false;
        }
        let leaked = plugin_storage::RESERVED_KEYS.iter().any(|k| self.kv.tx(|c| plugin_storage::get(c, k)).ok().flatten().map(|v| !v.is_nullish()).unwrap_or(false));
        if leaked {
            return false;
        }
        archive::find_unmerged(&self.kv, p).is_empty()
    }

    /// For `routes::db::warm_chat_store`: the bytes a view-only load left, while no chat store is loaded.
    pub fn deferred_for_warm(&self, st: &DbState) -> Option<(Vec<u8>, Bytes)> {
        if st.chat_store.is_some() || st.cache.is_none() {
            return None;
        }
        st.deferred_blob.clone()
    }

    /// Starts the background decode (at most one per view-only load): the
    /// bytes to decode and the filler for its result. The decode must not
    /// need the storage queue — `ensure_chat_store` may wait for it there.
    pub fn claim_warm(&self, st: &mut DbState) -> Option<(Bytes, WarmFiller)> {
        if st.lazy_rows.is_some() { return None; }
        if st.warm_started {
            return None;
        }
        let (fp, raw) = self.deferred_for_warm(st)?;
        st.warm_started = true;
        let rows = (self.doc.kind() != DocKind::Legacy).then(|| self.doc.clone());
        let slot = Arc::new(WarmSlot { fp, rows, result: Mutex::new(None), done: std::sync::Condvar::new() });
        st.warm_slot = Some(slot.clone());
        Some((raw, WarmFiller(slot)))
    }

    /// For `routes::db::warm_chat_store`, after the decode: install it (in
    /// the queue) if nobody did and nothing changed since.
    pub fn install_warm(&self, st: &mut DbState) -> DbResult<()> {
        let Some(slot) = st.warm_slot.clone() else { return Ok(()) };
        if st.chat_store.is_some() || st.cache.is_none() || st.deferred_blob.as_ref().map(|(f, _)| f.as_slice()) != Some(slot.fp.as_slice()) {
            return Ok(());
        }
        let Some(decoded) = slot.take_waiting() else { return Ok(()) };
        st.warm_slot = None;
        self.install_decoded(st, &slot.fp, decoded)
    }

    /// The chat store from `decoded` (= `risusave::decode` of the deferred
    /// bytes of fingerprint `fp`) when the stored blob still has that
    /// fingerprint; otherwise nothing is installed (the caller reads it again).
    fn install_decoded(&self, st: &mut DbState, fp: &[u8], decoded: Value) -> DbResult<()> {
        if self.migrate_remote_blocks(st)? || self.doc.fingerprint()?.as_deref() != Some(fp) {
            return Ok(());
        }
        let db = self.finish_decoded(st, decoded, true)?;
        self.init_chat_store_from_disk(st, db);
        self.finish_rows_base(st);
        st.deferred_blob = None;
        Ok(())
    }

    /// Fill the row baseline with the original bodies, sharing their
    /// immutable allocations. Never take the (possibly already edited)
    /// current client view as the baseline.
    fn finish_rows_base(&self, st: &mut DbState) {
        if let (Some(base), Some(store)) = (st.rows_base.as_mut(), st.chat_store.as_ref()) {
            if base.chats.is_empty() && base.gen == self.doc.generation() {
                base.chats = store.clone();
            }
        }
    }

    /// Replace the client view (keeps hash cache when given).
    pub fn set_cache(&self, st: &mut DbState, view: Value, hashes: Option<RootHashes>) {
        st.cache = Some(view);
        st.patch_revision = None;
        st.hashes = hashes;
        st.view_bytes = None;
    }

    /// invalidateDbCache.
    pub fn invalidate(&self, st: &mut DbState) {
        st.cache = None;
        st.hashes = None;
        st.view_bytes = None;
        st.chat_store = None;
        st.deferred_blob = None;
        st.warm_started = false;
        st.warm_slot = None;
        st.rows_base = None;
        st.lazy_rows = None;
        st.pending_activations.clear();
        st.unlisted_posts.clear();
        st.retained_chats.clear();
        st.etag = None;
        st.patch_revision = None;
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

    /// Release reloadable in-memory DB caches (used right before VACUUM on
    /// mobile so SQLite has maximum RAM headroom). Flushes any pending writes
    /// first and aborts without dropping caches if flushing fails, preserves
    /// `chat_store`-only `pending_activations` and `unlisted_posts` bodies in
    /// `retained_chats`, and clears `patch_revision` on cache eviction so
    /// opaque revisions are never kept without their view.
    pub fn release_all_caches(&self, st: &mut DbState) -> DbResult<()> {
        self.refuse_if_locked()?;
        self.flush_pending(st)?;
        if st.lazy_rows.as_ref().is_some_and(|l| !l.writes.is_empty()) {
            if st.cache.is_some() {
                self.persist_cache_with_chats(st)?;
            }
            if st.lazy_rows.as_ref().is_some_and(|l| !l.writes.is_empty()) {
                return Err("cannot release caches with unflushed lazy chat writes".into());
            }
        }
        if self.persist_pending() {
            return Err("cannot release caches while a database persist is still pending".into());
        }
        let now = crate::auth::now_ms();
        st.unlisted_posts.retain(|_, at| now - *at <= UNLISTED_POST_TTL_MS);
        if let Some(store) = st.chat_store.take() {
            for cha in st.pending_activations.keys() {
                if let Some(chats) = store.get(cha) {
                    st.retained_chats
                        .entry(cha.clone())
                        .or_default()
                        .extend(chats.iter().map(|(id, ch)| (id.clone(), ch.clone())));
                }
            }
            for (cha, chat_id) in st.unlisted_posts.keys() {
                if let Some(body) = store.get(cha).and_then(|m| m.get(chat_id)) {
                    st.retained_chats
                        .entry(cha.clone())
                        .or_default()
                        .insert(chat_id.clone(), body.clone());
                }
            }
        }
        st.retained_chats.retain(|cha, chats| {
            if st.pending_activations.contains_key(cha) {
                return true;
            }
            chats.retain(|chat_id, _| st.unlisted_posts.contains_key(&(cha.clone(), chat_id.clone())));
            !chats.is_empty()
        });
        st.cache = None;
        st.hashes = None;
        st.view_bytes = None;
        st.deferred_blob = None;
        st.warm_started = false;
        st.warm_slot = None;
        st.rows_base = None;
        st.lazy_rows = None;
        st.patch_revision = None;
        Ok(())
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

    /// A successful opted-in patch need not encode and MD5 every unchanged
    /// plugin, module and bot just to acknowledge a small settings edit. The
    /// existing expectedHash still guards the patch. Only the opaque fallback
    /// token for a later full write changes. Never reuse it after replacing the
    /// view, evicting the cache, restarting, restoring or applying peer data.
    pub fn issue_patch_revision(&self, st: &mut DbState) {
        debug_assert!(st.cache.is_some());
        st.etag = None;
        st.patch_revision = Some(format!("rev-{}", uuid::Uuid::new_v4()));
    }

    pub fn patch_etag(&self, st: &mut DbState, fast: bool) -> Option<String> {
        if fast {
            if let Some(rev) = st.revision() {
                return Some(rev.clone());
            }
        }
        self.refresh_etag(st)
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
        self.refuse_if_locked()?;
        if st.chat_store.is_some() {
            return Ok(());
        }
        self.migrate_remote_blocks(st)?;
        // A background decode of the deferred blob is running: wait for it
        // rather than hold a second decoded copy (it never needs the queue).
        if let Some(slot) = st.warm_slot.take() {
            let current = st.deferred_blob.as_ref().map(|(f, _)| f.as_slice()) == Some(slot.fp.as_slice());
            if current {
                if let Some(decoded) = slot.take_waiting() {
                    self.install_decoded(st, &slot.fp, decoded)?;
                    if st.chat_store.is_some() {
                        return Ok(());
                    }
                }
            }
        }
        if self.doc.kind() != DocKind::Legacy {
            st.deferred_blob = None;
            match self.decode_stored(st, true)? {
                Some(db) => {
                    self.init_chat_store_from_disk(st, db);
                    self.finish_rows_base(st);
                }
                None => {
                    let mut empty = Value::new_obj();
                    self.init_chat_store(st, &mut empty);
                }
            }
            // A structural edit, archive, export or sweep needs every chat.
            // Preserve writes already accepted by /api/chat-content.
            if let Some(lazy) = st.lazy_rows.take() {
                let store = st.chat_store.get_or_insert_with(HashMap::new);
                for (cha, writes) in lazy.writes {
                    store.entry(cha).or_default().extend(writes);
                }
            }
            return Ok(());
        }
        // A view-only load kept the blob it read: no second read while it is current.
        let raw = match st.deferred_blob.take() {
            Some((fp, raw)) if self.doc.fingerprint()?.as_deref() == Some(fp.as_slice()) => raw,
            _ => match self.doc.read_encoded()? {
                Some(raw) => Bytes::from(raw),
                None => {
                    let mut empty = Value::new_obj();
                    self.init_chat_store(st, &mut empty);
                    return Ok(());
                }
            },
        };
        let db = self.decode_with_persistent_ids(st, raw, true)?;
        self.init_chat_store_from_disk(st, db);
        Ok(())
    }

    /// migrateRemoteBlocksIfNeeded. Returns true when it rewrote the blob.
    pub fn migrate_remote_blocks(&self, st: &mut DbState) -> DbResult<bool> {
        self.refuse_if_locked()?;
        if self.kv.get(REMOTE_MIGRATION_MARKER)?.map(|v| !v.is_empty()).unwrap_or(false) {
            return Ok(false);
        }
        if self.doc.kind() != DocKind::Legacy {
            // Rows never hold REMOTE blocks: writing a document resolves them.
            self.kv.set(REMOTE_MIGRATION_MARKER, b"done")?;
            return Ok(false);
        }
        let raw = self.doc.read_encoded()?;
        let has_remote = raw.as_deref().map(has_remote_blocks).unwrap_or(false);
        if !has_remote {
            self.kv.set(REMOTE_MIGRATION_MARKER, b"done")?;
            return Ok(false);
        }
        let raw = Bytes::from(raw.unwrap());
        log::info!("[Migration] REMOTE blocks detected in database.bin; converting to inline format");
        let backup_key = format!("migration-backup/pre-remote-fix-{}.bin", crate::auth::now_ms());
        self.doc.snapshot_to(&backup_key)?;
        let kv = self.kv.clone();
        let resolver = move |name: &str, _ty: i32| kv.get(&format!("remotes/{name}.local.bin")).ok().flatten().map(Bytes::from);
        let db = risusave::decode(&raw, &DecodeOptions { normalize: false, resolve_remote: Some(&resolver), ..Default::default() })?;
        // encodeRisuSaveLegacy(db, 'compression'): header 0x08 + gzip
        let mut enc = risusave::MAGIC.to_vec();
        enc[10] = 8;
        enc.extend_from_slice(&risusave::gzip(&risusave::pack(&db)));
        let threshold = self.kv.threshold();
        let enc = PreparedDoc::from_encoded(enc);
        self.kv.tx(|c| {
            self.doc.write_in(c, &enc)?;
            crate::kv::raw::set(c, REMOTE_MIGRATION_MARKER, b"done", threshold)
        })?;
        self.invalidate(st);
        Ok(true)
    }

    /// decodeDatabaseWithPersistentChatIds.
    pub fn decode_with_persistent_ids(&self, st: &mut DbState, mut raw: Bytes, create_backup: bool) -> DbResult<Value> {
        self.refuse_if_locked()?;
        if self.migrate_remote_blocks(st)? {
            if let Some(f) = self.doc.read_encoded()? {
                raw = Bytes::from(f);
            }
        }
        let t = Instant::now();
        let db = risusave::decode(&raw, &DecodeOptions { normalize: true, ..Default::default() })?;
        log::debug!("[Load] risusave::decode {} bytes: {} ms", raw.len(), t.elapsed().as_millis());
        self.finish_decoded(st, db, create_backup)
    }

    /// In-place post-decode normalization for a freshly imported `db` Value
    /// (chat IDs, folder IDs, cold storage characters, duplicate IDs, upstream
    /// cold plugin storage resolution). `allowed_cold_key` restricts cold-storage
    /// reads strictly to keys belonging to this import so leftover rows from the
    /// previous database can never leak in, and skips pre-commit `.json` kv writes.
    pub fn normalize_imported_db(&self, st: &mut DbState, db: &mut Value, allowed_cold_key: &dyn Fn(&str) -> bool) {
        assign_missing_chat_ids(db);
        normalize_orphan_folder_ids(db);
        let (_restored, failed) = self.restore_cold_storage_characters_filtered(db, Some(allowed_cold_key));
        let renamed = dedupe_ids(db);
        if !renamed.is_empty() {
            log::warn!(
                "[Load] Renamed {} duplicate character/chat id(s), keeping each chat's content: {}",
                renamed.len(),
                renamed.iter().take(5).cloned().collect::<Vec<_>>().join(", ")
            );
        }
        st.last_cold_failed = failed as u64;
        st.last_plugin_cold_failed = 0;
        if plugin_storage::has_reserved_keys(db.get("pluginCustomStorage")) {
            let storage = db.get("pluginCustomStorage").clone();
            let present = |k: &str| storage.has(k);
            let r = plugin_storage::resolve_upstream(
                &storage,
                &|id| self.read_cold_result_filtered(id, Some(allowed_cold_key)),
                &present,
                "database",
            );
            let mut ns = storage.clone();
            for k in plugin_storage::RESERVED_KEYS {
                ns.delete(k);
            }
            for (k, v) in &r.assign {
                ns.set(k, v.clone());
            }
            db.set("pluginCustomStorage", ns);
            if let Some(rec) = r.record.clone() {
                append_recovery(db, rec);
            }
            st.last_plugin_cold_failed += r.failed as u64;
            log_plugin_restore("Restored", &r);
        }
    }

    /// The rest of [`Self::decode_with_persistent_ids`] after the msgpack
    /// decode: id fixes, cold storage, plugin storage split/recovery, and the
    /// blob rewrite when any of them changed the document.
    fn finish_decoded(&self, st: &mut DbState, mut db: Value, create_backup: bool) -> DbResult<Value> {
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
            let doc = self.doc.clone();
            let interval = self.backup_interval_ms;
            let mut last = st.last_backup;
            match plugin_storage::migrate_from_db(&self.kv, &db, true, || {
                let _ = snapshots::create_backup_and_rotate(&*doc, &mut last, interval, true);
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
            let enc = self.doc.prepare(&db);
            if let Err(e) = self.doc.write(&enc) {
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
        self.read_cold_result_filtered(name, None)
    }

    fn read_cold_result_filtered(&self, name: &str, allowed: Option<&dyn Fn(&str) -> bool>) -> Result<Option<Value>, String> {
        let canonical = match crate::backup::cold_storage_key(name) {
            Ok(k) => k,
            Err(e) => return Err(e),
        };
        if let Some(allow) = allowed {
            if !allow(&canonical) {
                return Ok(None);
            }
        }
        let exists = self.kv.size(&canonical).ok().flatten().is_some()
            || (allowed.is_none() && self.kv.size(&format!("{canonical}.json")).ok().flatten().is_some());
        if !exists {
            return Ok(None);
        }
        self.read_cold_entry_opts(name, allowed.is_none(), allowed)
            .map(Some)
            .ok_or_else(|| format!("[ColdStorage] cold item {name} could not be read"))
    }

    fn read_cold_entry(&self, name: &str) -> Option<Value> {
        self.read_cold_entry_opts(name, true, None)
    }

    fn read_cold_entry_opts(&self, name: &str, allow_migrate: bool, allowed: Option<&dyn Fn(&str) -> bool>) -> Option<Value> {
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
        if let Some(allow) = allowed {
            if !allow(&canonical) {
                return None;
            }
        }
        let legacy = format!("{canonical}.json");
        let (sk, value) = match self.kv.get(&canonical).ok().flatten() {
            Some(v) => (canonical.clone(), v),
            None if allow_migrate => (legacy.clone(), self.kv.get(&legacy).ok().flatten()?),
            None => return None,
        };
        let (data, gz) = match risusave::gunzip(&value).ok().and_then(|t| crate::jsjson::parse(&t).ok()) {
            Some(v) => (v, true),
            None if sk != canonical => (crate::jsjson::parse(&value).ok()?, false),
            None => return None,
        };
        if allow_migrate && (sk != canonical || !gz) {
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
        self.restore_cold_storage_characters_filtered(db, None)
    }

    fn restore_cold_storage_characters_filtered(&self, db: &mut Value, allowed: Option<&dyn Fn(&str) -> bool>) -> (usize, usize) {
        let idx: Vec<usize> = db.get("characters").as_arr().map(|a| a.iter().enumerate().filter(|(_, c)| c.get("coldstorage").truthy()).map(|(i, _)| i).collect()).unwrap_or_default();
        let (mut ok, mut bad) = (0, 0);
        for i in idx {
            let Some(c) = db.obj_mut().and_then(|o| o.get_mut("characters")).and_then(|v| v.arr_mut()).and_then(|a| a.get_mut(i)) else { continue };
            let key = crate::jsjson::to_js_string(c.get("coldstorage"));
            match self.read_cold_entry_opts(&key, allowed.is_none(), allowed).filter(|d| d.get("character").is_obj()) {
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
        let mut previous = st.chat_store.take();
        if !st.retained_chats.is_empty() {
            let retained = std::mem::take(&mut st.retained_chats);
            match previous.as_mut() {
                Some(prev) => {
                    for (cha, chats) in retained {
                        prev.entry(cha).or_default().extend(chats);
                    }
                }
                None => previous = Some(retained),
            }
        }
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

    pub fn archive_conflicts(&self, st: &mut DbState, prev: Option<&Value>, next: &Value, patch: Option<&[Value]>) -> Option<String> {
        // Chat bodies not loaded yet (view-only load): only when the answer
        // hangs on them, load them and ask again.
        let asked = std::cell::Cell::new(false);
        let found = archive::find_conflicts(&self.kv, prev, next, patch, |cha| match st.chat_store.as_ref() {
            Some(s) => s.contains_key(cha),
            None => {
                asked.set(true);
                false
            }
        });
        if found.is_some() && asked.get() && self.ensure_chat_store(st).is_ok() {
            return archive::find_conflicts(&self.kv, prev, next, patch, |cha| st.chat_store.as_ref().map(|s| s.contains_key(cha)).unwrap_or(false));
        }
        found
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

#[cfg(test)]
mod view_only_tests {
    use super::*;
    use crate::jsobj;

    fn ctx() -> DbCtx {
        let kv = Arc::new(Kv::open_in_memory(64 * 1024).unwrap());
        kv.set(REMOTE_MIGRATION_MARKER, b"done").unwrap();
        DbCtx::new(kv, None, 300_000, 30_000).unwrap()
    }

    fn arr(v: Vec<Value>) -> Value {
        Value::from(v)
    }

    fn msg(i: usize) -> Value {
        jsobj! {"role" => if i % 2 == 0 { "user" } else { "char" }, "data" => format!("메시지 {i} the quiet evening"), "chatId" => format!("m{i}"), "time" => 1_700_000_000_000.0 + i as f64}
    }

    fn chat(id: &str, n: usize) -> Value {
        jsobj! {"id" => id, "name" => format!("Chat {id}"), "message" => arr((0..n).map(msg).collect()), "note" => "", "localLore" => Value::new_arr(), "lastDate" => 1_700_000_000_000.0, "fmIndex" => -1.0, "hypaV3Data" => jsobj! {"summaries" => Value::new_arr()}}
    }

    fn character(cha: &str, chats: Vec<Value>) -> Value {
        jsobj! {"chaId" => cha, "name" => format!("캐릭터 {cha}"), "desc" => "desc", "chatFolders" => arr(vec![jsobj! {"id" => "f1", "name" => "F"}]),
            "additionalAssets" => arr(vec![arr(vec![Value::from("a0"), Value::from("assets/a0.png"), Value::from("png")])]),
            "emotionImages" => arr(vec![arr(vec![Value::from("e"), Value::from("assets/e.png")])]), "chats" => arr(chats), "lastInteraction" => 1.0}
    }

    fn db_of(chars: Vec<Value>) -> Value {
        jsobj! {"characters" => arr(chars), "botPresets" => arr(vec![jsobj! {"id" => "p1", "name" => "Default"}]), "botPresetsId" => 0.0,
            "modules" => arr(vec![jsobj! {"id" => "mod-1", "name" => "M", "assets" => arr(vec![arr(vec![Value::from("m0"), Value::from("assets/m0.webp")])])}]),
            "personas" => Value::new_arr(), "pluginCustomStorage" => Value::new_obj(), "language" => "ko"}
    }

    /// (view from the full load, blob after it, view-only result) for `raw`.
    fn both(raw: &[u8]) -> (Result<Vec<u8>, String>, Option<Vec<u8>>, Option<Vec<u8>>) {
        let a = ctx();
        a.kv.set(DB_BLOB_KEY, raw).unwrap();
        let mut st = DbState::default();
        let full = a.load_full(&mut st, Bytes::copy_from_slice(raw), true).map(|v| risusave::encode_legacy(&v)).map_err(|e| e.message);
        let after = a.kv.get(DB_BLOB_KEY).unwrap();
        let b = ctx();
        b.kv.set(DB_BLOB_KEY, raw).unwrap();
        let mut st = DbState::default();
        let fast = b.view_only(&mut st, &Bytes::copy_from_slice(raw)).ok().flatten().map(|v| risusave::encode_legacy(&v));
        (full, after, fast)
    }

    /// The view-only load either gives the full load's exact bytes or steps aside.
    fn check(name: &str, raw: &[u8], expect_fast: Option<bool>) {
        let (full, after, fast) = both(raw);
        match &fast {
            Some(f) => {
                assert_eq!(Ok(f.clone()), full, "{name}: view-only view differs from the full load");
                assert_eq!(after.as_deref(), Some(raw), "{name}: view-only taken although the full load rewrote the blob");
            }
            None => {}
        }
        if let Some(e) = expect_fast {
            assert_eq!(fast.is_some(), e, "{name}: view-only taken = {}", fast.is_some());
        }
    }

    fn enc(v: &Value) -> Vec<u8> {
        risusave::encode_legacy(v)
    }

    fn decode_n(b: &Bytes) -> Value {
        risusave::decode(b, &DecodeOptions { normalize: true, ..Default::default() }).unwrap()
    }

    #[test]
    fn same_view_as_the_full_load() {
        let base = db_of(vec![character("c1", vec![chat("h1", 30), chat("h2", 3)]), character("c2", vec![chat("h3", 0)])]);
        check("plain", &enc(&base), Some(true));

        // A stub without messages is kept whole by chatToStub (extra keys too).
        let mut d = base.clone();
        let stub = jsobj! {"id" => "s1", "name" => "S", "_stub" => true, "note" => "kept", "extra" => arr(vec![Value::Num(1.0)])};
        d.set("characters", arr(vec![character("c1", vec![chat("h1", 2), stub])]));
        check("plain stub", &enc(&d), Some(true));

        // message that is not an array: the chat is decoded whole.
        let mut c = chat("h9", 0);
        c.set("message", jsobj! {"0" => msg(0)});
        d.set("characters", arr(vec![character("c1", vec![c])]));
        check("message object", &enc(&d), None);

        // 64+ keys in a chat map.
        let mut c = chat("h8", 2);
        for i in 0..70 {
            c.set(&format!("k{i}"), Value::Num(i as f64));
        }
        d.set("characters", arr(vec![character("c1", vec![c])]));
        check("wide chat", &enc(&d), Some(true));

        // Kept keys of odd types: Date ext, binary, undefined, NaN; skipped ones too.
        let mut c = chat("h7", 2);
        c.set("lastDate", Value::Ext(-1, Bytes::from_static(&[0, 0, 0, 1])));
        c.set("folderId", Value::Undefined);
        c.set("modules", Value::Bin(Bytes::from_static(b"\x01\x02")));
        c.set("name", Value::Num(f64::NAN));
        c.set("note", Value::Ext(-1, Bytes::from_static(&[0, 0, 0, 2])));
        c.set("scriptstate", Value::Undefined);
        d.set("characters", arr(vec![character("c1", vec![c])]));
        check("odd types", &enc(&d), None);

        // chats as an object, characters with odd entries.
        let mut ch = character("c1", vec![]);
        ch.set("chats", jsobj! {"a" => chat("h6", 1)});
        d.set("characters", arr(vec![ch, Value::Null, Value::Num(3.0)]));
        check("odd shapes", &enc(&d), None);

        // Things only the full load fixes: never view-only.
        for (name, chars) in [
            ("missing chat id", vec![character("c1", vec![{ let mut c = chat("x", 1); c.delete("id"); c }])]),
            ("duplicate chat id", vec![character("c1", vec![chat("h1", 1), chat("h1", 1)])]),
            ("chat id = character id", vec![character("c1", vec![chat("c1", 1)])]),
            ("missing character id", vec![{ let mut c = character("c1", vec![chat("h1", 1)]); c.delete("chaId"); c }]),
            ("duplicate character id", vec![character("c1", vec![chat("h1", 1)]), character("c1", vec![chat("h2", 1)])]),
            ("hybrid stub", vec![character("c1", vec![{ let mut c = chat("h1", 1); c.set("_stub", Value::Bool(true)); c }])]),
            ("orphan folder", vec![character("c1", vec![{ let mut c = chat("h1", 1); c.set("folderId", Value::from("nope")); c }])]),
            ("cold storage", vec![{ let mut c = character("c1", vec![chat("h1", 1)]); c.set("coldstorage", Value::from("abc")); c }]),
            ("non-object chat", vec![character("c1", vec![Value::from("chat")])]),
        ] {
            d.set("characters", arr(chars));
            check(name, &enc(&d), Some(false));
        }
        let mut p = base.clone();
        p.set("pluginCustomStorage", jsobj! {"k" => "v"});
        check("plugin storage in the document", &enc(&p), Some(false));
        let mut p = base.clone();
        p.set("botPresets", arr(vec![jsobj! {"name" => "no id"}]));
        // (a preset without id gets a random one on every load, both ways: compare shape only)
        let (_, _, fast) = both(&enc(&p));
        assert!(fast.is_some());
    }

    #[test]
    fn broken_blobs_step_aside() {
        let good = enc(&db_of(vec![character("c1", vec![chat("h1", 5)])]));
        // cut anywhere inside: never a view-only result where the full load fails or differs
        for cut in [good.len() - 1, good.len() / 2, 40, 12] {
            check(&format!("cut {cut}"), &good[..cut], Some(false));
        }
        // trailing bytes
        let mut t = good.clone();
        t.push(0xc0);
        check("trailing", &t, Some(false));
        // bad tokens inside a message (skipped region)
        for bad in [vec![0xc1u8], vec![0xd4, 0x72, 0x00], vec![0x81, 0xc4, 0x01, 0x61, 0xc0], vec![0x81, 0x91, 0xc0, 0xc0]] {
            let db = db_of(vec![character("c1", vec![chat("h1", 1)])]);
            let mut raw = enc(&db);
            // replace the first message map (fixmap 0x84 after "message" + array header 0x91) with the bad bytes
            let needle = b"message\x91";
            let at = raw.windows(needle.len()).position(|w| w == needle).unwrap() + needle.len();
            let m = risusave::pack(&msg(0));
            raw.splice(at..at + m.len(), bad.iter().copied());
            check(&format!("bad token {bad:02x?}"), &raw, Some(false));
        }
        // nesting too deep inside a message
        let mut deep = Vec::new();
        for _ in 0..2100 {
            deep.push(0x91u8);
        }
        deep.push(0xc0);
        let mut raw = enc(&db_of(vec![character("c1", vec![chat("h1", 1)])]));
        let needle = b"message\x91";
        let at = raw.windows(needle.len()).position(|w| w == needle).unwrap() + needle.len();
        let m = risusave::pack(&msg(0));
        raw.splice(at..at + m.len(), deep);
        // (2000 levels of recursion need more than a debug test thread's stack)
        std::thread::Builder::new().stack_size(256 << 20).spawn(move || check("deep", &raw, Some(false))).unwrap().join().unwrap();
        // other containers and a non-object root
        check("root array", &enc(&arr(vec![Value::Num(1.0)])), None);
        check("root null", &enc(&Value::Null), None);
        let mut gz = risusave::MAGIC.to_vec();
        gz[10] = 9;
        gz.extend_from_slice(&risusave::gzip(&risusave::pack(&db_of(vec![]))));
        check("gzip container", &gz, Some(false));
    }

    #[test]
    fn node_fixture_databases() {
        use base64::Engine;
        let f: serde_json::Value = serde_json::from_str(include_str!("sync/tests/fixtures.json")).unwrap();
        let (mut fast, mut n) = (0, 0);
        for (i, s) in f["db"].as_array().unwrap().iter().enumerate() {
            let b = base64::engine::general_purpose::STANDARD.decode(s["db"].as_str().unwrap()).unwrap();
            let mut db = risusave::unpack(&Bytes::from(b), false).unwrap();
            risusave::ensure_bot_preset_ids(&mut db);
            let raw = enc(&db);
            let (full, after, f2) = both(&raw);
            n += 1;
            if let Some(v) = f2 {
                fast += 1;
                assert_eq!(Ok(v), full, "fixture db {i}");
                assert_eq!(after.as_deref(), Some(raw.as_slice()), "fixture db {i}: blob rewritten");
            }
        }
        assert!(n > 100 && fast > 20, "{fast} of {n} fixture databases loaded view-only");
    }

    /// Chat bodies after a view-only load come from the same blob, or from
    /// the current one when it changed; a background decode of an old blob
    /// is dropped.
    #[test]
    fn deferred_chat_bodies() {
        let db = db_of(vec![character("c1", vec![chat("h1", 4), chat("h2", 2)]), character("c2", vec![chat("h3", 1)])]);
        let raw = enc(&db);
        let full_store = {
            let a = ctx();
            a.kv.set(DB_BLOB_KEY, &raw).unwrap();
            let mut st = DbState::default();
            a.load_cache_if_missing(&mut st, true).unwrap();
            assert!(st.chat_store.is_none(), "view-only load leaves the chat bodies for later");
            a.ensure_chat_store(&mut st).unwrap();
            st.chat_store.unwrap()
        };
        let reference = {
            let a = ctx();
            let mut st = DbState::default();
            st.chat_store = Some(HashMap::new()); // forces the full load
            a.kv.set(DB_BLOB_KEY, &raw).unwrap();
            a.load_cache_if_missing(&mut st, true).unwrap();
            st.chat_store.unwrap()
        };
        let flat = |s: &ChatStore| {
            let mut v: Vec<(String, String, Vec<u8>)> = s.iter().flat_map(|(c, m)| m.iter().map(move |(id, ch)| (c.clone(), id.clone(), risusave::pack(ch)))).collect();
            v.sort();
            v
        };
        assert_eq!(flat(&full_store), flat(&reference));

        // The blob changed after the view-only load (stale deferred bytes): the current one is read.
        let a = ctx();
        a.kv.set(DB_BLOB_KEY, &raw).unwrap();
        let mut st = DbState::default();
        a.load_cache_if_missing(&mut st, true).unwrap();
        let (old, filler) = a.claim_warm(&mut st).unwrap();
        assert!(a.claim_warm(&mut st).is_none(), "one background decode per view-only load");
        let db2 = db_of(vec![character("c1", vec![chat("h1", 9)])]);
        a.kv.set(DB_BLOB_KEY, &enc(&db2)).unwrap();
        // a background decode of the old bytes is not installed
        filler.fill(decode_n(&old));
        a.install_warm(&mut st).unwrap();
        assert!(st.chat_store.is_none());
        a.ensure_chat_store(&mut st).unwrap();
        assert_eq!(st.chat_store.as_ref().unwrap()["c1"]["h1"].get("message").as_arr().unwrap().len(), 9);

        // Unchanged blob: the background decode is installed and equals the full load.
        let a = ctx();
        a.kv.set(DB_BLOB_KEY, &raw).unwrap();
        let mut st = DbState::default();
        a.load_cache_if_missing(&mut st, true).unwrap();
        let (bytes, filler) = a.claim_warm(&mut st).unwrap();
        filler.fill(decode_n(&bytes));
        a.install_warm(&mut st).unwrap();
        assert_eq!(flat(st.chat_store.as_ref().unwrap()), flat(&reference));
        assert!(a.deferred_for_warm(&st).is_none());

        // Invalidated meanwhile (import, sync): nothing installed, nothing deferred.
        let a = ctx();
        a.kv.set(DB_BLOB_KEY, &raw).unwrap();
        let mut st = DbState::default();
        a.load_cache_if_missing(&mut st, true).unwrap();
        let (bytes, filler) = a.claim_warm(&mut st).unwrap();
        a.invalidate(&mut st);
        filler.fill(decode_n(&bytes));
        a.install_warm(&mut st).unwrap();
        assert!(st.chat_store.is_none() && st.cache.is_none() && a.deferred_for_warm(&st).is_none());

        // The chat bodies are needed while the background decode runs: they
        // wait for it and use its result (one decode, no second copy).
        let a = ctx();
        a.kv.set(DB_BLOB_KEY, &raw).unwrap();
        let mut st = DbState::default();
        a.load_cache_if_missing(&mut st, true).unwrap();
        let (bytes, filler) = a.claim_warm(&mut st).unwrap();
        let background = decode_n(&bytes);
        let marker = background.get("characters").at(0).get("chats").at(0).clone();
        let t = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(200));
            filler.fill(background);
        });
        a.ensure_chat_store(&mut st).unwrap();
        t.join().unwrap();
        assert!(st.chat_store.as_ref().unwrap()["c1"]["h1"].ptr_eq(&marker), "ensure used the background decode");
        assert_eq!(flat(st.chat_store.as_ref().unwrap()), flat(&reference));
        a.install_warm(&mut st).unwrap(); // the background's own install finds it done
        assert!(st.chat_store.as_ref().unwrap()["c1"]["h1"].ptr_eq(&marker));

        // The background decode fails or panics (its filler is dropped unfilled):
        // the waiting ensure decodes by itself.
        for panics in [false, true] {
            let a = ctx();
            a.kv.set(DB_BLOB_KEY, &raw).unwrap();
            let mut st = DbState::default();
            a.load_cache_if_missing(&mut st, true).unwrap();
            let (_bytes, filler) = a.claim_warm(&mut st).unwrap();
            let t = std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(100));
                let _f = filler;
                if panics {
                    panic!("background decode failed");
                }
            });
            a.ensure_chat_store(&mut st).unwrap();
            assert!(t.join().is_err() == panics);
            assert_eq!(flat(st.chat_store.as_ref().unwrap()), flat(&reference));
        }

        // The blob changed while the background decode ran: its result is
        // dropped and ensure reads the current blob.
        let a = ctx();
        a.kv.set(DB_BLOB_KEY, &raw).unwrap();
        let mut st = DbState::default();
        a.load_cache_if_missing(&mut st, true).unwrap();
        let (bytes, filler) = a.claim_warm(&mut st).unwrap();
        a.kv.set(DB_BLOB_KEY, &enc(&db2)).unwrap();
        filler.fill(decode_n(&bytes));
        a.ensure_chat_store(&mut st).unwrap();
        assert_eq!(st.chat_store.as_ref().unwrap()["c1"]["h1"].get("message").as_arr().unwrap().len(), 9);

        // A persist after a view-only load writes the chat bodies it never decoded.
        let a = ctx();
        a.kv.set(DB_BLOB_KEY, &raw).unwrap();
        let mut st = DbState::default();
        a.load_cache_if_missing(&mut st, true).unwrap();
        let mut view = st.cache.clone().unwrap();
        view.set("language", Value::from("en"));
        a.set_cache(&mut st, view, None);
        a.persist_cache_with_chats(&mut st).unwrap();
        let back = risusave::decode(&Bytes::from(a.kv.get(DB_BLOB_KEY).unwrap().unwrap()), &DecodeOptions::default()).unwrap();
        assert_eq!(back.get("language").as_str(), Some("en"));
        assert_eq!(back.get("characters").at(0).get("chats").at(0).get("message").as_arr().unwrap().len(), 4);
        assert!(!back.get("characters").at(0).get("chats").at(0).get("_stub").truthy());
    }

    /// 0.8.3: the queue holder waits (`ensure_chat_store`) for the background
    /// decode while every blocking-pool thread is taken (by requests queued
    /// behind it). The decode does not need a pool thread, so the wait ends.
    #[test]
    fn warm_decode_finishes_with_the_blocking_pool_full() {
        let rt = tokio::runtime::Builder::new_multi_thread().worker_threads(1).max_blocking_threads(1).enable_all().build().unwrap();
        // the pool's only thread is busy until the end of the test
        let (release, parked) = std::sync::mpsc::channel::<()>();
        let (started_tx, started) = std::sync::mpsc::channel::<()>();
        let held = rt.spawn_blocking(move || {
            started_tx.send(()).unwrap();
            let _ = parked.recv();
        });
        started.recv().unwrap();
        // a decode that went through the pool would now never start
        let probe = rt.spawn_blocking(|| ());

        let db = db_of(vec![character("c1", vec![chat("h1", 4), chat("h2", 2)])]);
        let raw = enc(&db);
        let a = ctx();
        a.kv.set(DB_BLOB_KEY, &raw).unwrap();
        let mut st = DbState::default();
        a.load_cache_if_missing(&mut st, true).unwrap();
        let (bytes, filler) = a.claim_warm(&mut st).unwrap();
        let slot = st.warm_slot.clone().unwrap();
        let done = rt.block_on(async move { filler.decode_in_background(bytes) });

        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::spawn(move || {
            let r = a.ensure_chat_store(&mut st).map(|_| st.chat_store.as_ref().map(|s| s["c1"]["h1"].get("message").as_arr().map(|m| m.len())));
            let _ = tx.send(r.map_err(|e| e.message));
        });
        let got = rx.recv_timeout(std::time::Duration::from_secs(10)).expect("ensure_chat_store still waiting for the decode with the pool full");
        assert_eq!(got, Ok(Some(Some(4))));
        assert_eq!(rt.block_on(done), Ok(true));
        assert!(slot.take_waiting().is_none(), "the decode was used (taken) by ensure");
        assert!(!probe.is_finished(), "the pool really was full");

        release.send(()).unwrap();
        rt.block_on(held).unwrap();
        rt.block_on(probe).unwrap();
    }
}

#[cfg(test)]
mod release_cache_tests {
    use super::*;
    use crate::jsobj;

    fn arr(v: Vec<Value>) -> Value {
        Value::from(v)
    }

    fn msg(text: &str) -> Value {
        jsobj! {"role" => "user", "data" => text, "chatId" => format!("m-{text}"), "time" => 1_700_000_000_000.0}
    }

    fn chat(id: &str, text: &str) -> Value {
        jsobj! {"id" => id, "name" => format!("Chat {id}"), "message" => arr(vec![msg(text)]), "note" => "", "localLore" => Value::new_arr(), "lastDate" => 1_700_000_000_000.0}
    }

    fn character(cha: &str, chats: Vec<Value>) -> Value {
        jsobj! {"chaId" => cha, "name" => format!("Char {cha}"), "desc" => "desc", "chats" => arr(chats)}
    }

    fn base_db(chars: Vec<Value>) -> Value {
        jsobj! {"characters" => arr(chars), "botPresets" => arr(vec![jsobj! {"id" => "p1", "name" => "Default"}]), "pluginCustomStorage" => Value::new_obj(), "language" => "ko"}
    }

    fn make_ctx(rows: bool) -> DbCtx {
        let kv = Arc::new(Kv::open_in_memory(64 * 1024).unwrap());
        kv.set(REMOTE_MIGRATION_MARKER, b"done").unwrap();
        let opts = DocOptions { want_rows: rows, ..Default::default() };
        DbCtx::with_options(kv, None, 300_000, 30_000, opts).unwrap()
    }

    #[test]
    fn release_all_caches_preserves_pending_activations_legacy_and_rows() {
        for rows in [false, true] {
            let ctx = make_ctx(rows);
            let archived_at = 1_700_000_123_000.0;
            let mut db = base_db(vec![character("live-1", vec![chat("c-live", "hello-live")])]);
            db.set(
                "nodeOnlyArchivedCharacters",
                arr(vec![
                    jsobj! {"chaId" => "arch-1", "name" => "Archived 1", "archivedAt" => archived_at},
                    jsobj! {"chaId" => "arch-empty", "name" => "Archived Empty", "archivedAt" => archived_at},
                ]),
            );
            ctx.doc.write(&ctx.doc.prepare(&db)).unwrap();

            let mut st = DbState::default();
            assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
            ctx.ensure_chat_store(&mut st).unwrap();

            // Simulate /api/characters/:cha/activate registering chat_store-only
            // pending activations (including a renamed chat id and a 0-chat char).
            let mut renamed_chats = HashMap::new();
            renamed_chats.insert("renamed-chat-id".to_string(), chat("renamed-chat-id", "secret-archived-msg"));
            st.chat_store.as_mut().unwrap().insert("arch-1".to_string(), renamed_chats);
            st.pending_activations.insert("arch-1".to_string(), archived_at);
            st.chat_store.as_mut().unwrap().insert("arch-empty".to_string(), HashMap::new());
            st.pending_activations.insert("arch-empty".to_string(), archived_at);

            ctx.release_all_caches(&mut st).unwrap();
            assert!(st.cache.is_none(), "rows={rows}: cache released");
            assert!(st.chat_store.is_none(), "rows={rows}: chat_store released");
            assert!(!st.retained_chats.contains_key("live-1"), "rows={rows}: disk-backed chats dropped");
            assert!(st.retained_chats.contains_key("arch-1"), "rows={rows}: pending activation retained");
            assert!(st.retained_chats.contains_key("arch-empty"), "rows={rows}: 0-chat pending activation retained");

            // Reload and simulate the follow-up client PATCH that adds arch-1 + arch-empty
            // with chat stubs and removes their archived stubs.
            assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
            assert!(st.retained_chats.is_empty(), "rows={rows}: retained_chats drained into chat_store");
            let store = st.chat_store.as_ref().expect("chat_store loaded");
            assert_eq!(
                store["arch-1"]["renamed-chat-id"].get("message").at(0).get("data").as_str(),
                Some("secret-archived-msg")
            );
            assert!(store.contains_key("arch-empty"), "rows={rows}: 0-chat pending activation preserved in chat_store");

            let prev = st.cache.clone().unwrap();
            let mut next = prev.clone();
            let mut chars = next.get("characters").as_arr().cloned().unwrap();
            chars.push(jsobj! {
                "chaId" => "arch-1",
                "name" => "Archived 1",
                "chats" => arr(vec![jsobj! {"id" => "renamed-chat-id", "name" => "Chat renamed-chat-id", "_stub" => true}])
            });
            chars.push(jsobj! {"chaId" => "arch-empty", "name" => "Archived Empty", "chats" => Value::new_arr()});
            next.set("characters", arr(chars));
            next.set("nodeOnlyArchivedCharacters", Value::new_arr());
            assert_eq!(ctx.archive_conflicts(&mut st, Some(&prev), &next, None), None);

            ctx.set_cache(&mut st, next, None);
            ctx.persist_cache_with_chats(&mut st).unwrap();

            let on_disk = risusave::decode(&Bytes::from(ctx.doc.read_encoded().unwrap().unwrap()), &DecodeOptions::default()).unwrap();
            let arch1 = on_disk.get("characters").as_arr().unwrap().iter().find(|c| c.get("chaId").as_str() == Some("arch-1")).unwrap();
            assert_eq!(
                arch1.get("chats").at(0).get("message").at(0).get("data").as_str(),
                Some("secret-archived-msg"),
                "rows={rows}: activated chat body persisted intact"
            );
        }
    }

    #[test]
    fn release_all_caches_preserves_unlisted_posts_and_repeated_calls() {
        for rows in [false, true] {
            let ctx = make_ctx(rows);
            let db = base_db(vec![character("c1", vec![chat("existing", "old")])]);
            ctx.doc.write(&ctx.doc.prepare(&db)).unwrap();

            let mut st = DbState::default();
            assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
            ctx.ensure_chat_store(&mut st).unwrap();

            // Simulate POST /api/chat-content for a new unlisted chat before PATCH lists it.
            ctx.stage_chat(&mut st, "c1".into(), "unlisted-1".into(), chat("unlisted-1", "brand-new-message"));
            ctx.record_chat_post(&mut st, "c1", "unlisted-1");
            ctx.schedule_persist(Duration::from_secs(5));

            // Call release_all_caches twice in a row (e.g. repeated optimize).
            ctx.release_all_caches(&mut st).unwrap();
            ctx.release_all_caches(&mut st).unwrap();
            assert!(st.cache.is_none());
            assert!(st.chat_store.is_none());
            assert!(st.retained_chats.get("c1").and_then(|m| m.get("unlisted-1")).is_some());
            assert!(st.retained_chats.get("c1").and_then(|m| m.get("existing")).is_none());

            // ensure_chat_store restores the unlisted post alongside disk chats.
            ctx.ensure_chat_store(&mut st).unwrap();
            let store = st.chat_store.as_ref().unwrap();
            assert_eq!(store["c1"]["unlisted-1"].get("message").at(0).get("data").as_str(), Some("brand-new-message"));
            assert_eq!(store["c1"]["existing"].get("message").at(0).get("data").as_str(), Some("old"));

            // Now client PATCH adds the stub for unlisted-1 and persists.
            assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
            let mut next = st.cache.clone().unwrap();
            let mut chars = next.get("characters").as_arr().cloned().unwrap();
            let mut c1 = chars[0].clone();
            let mut chats = c1.get("chats").as_arr().cloned().unwrap();
            chats.push(jsobj! {"id" => "unlisted-1", "name" => "New", "_stub" => true});
            c1.set("chats", arr(chats));
            chars[0] = c1;
            next.set("characters", arr(chars));
            ctx.commit_patch(&mut st, next, &["characters".into()], false);
            ctx.persist_cache_with_chats(&mut st).unwrap();

            let on_disk = risusave::decode(&Bytes::from(ctx.doc.read_encoded().unwrap().unwrap()), &DecodeOptions::default()).unwrap();
            let c1_chats = on_disk.get("characters").at(0).get("chats").as_arr().unwrap();
            let saved = c1_chats.iter().find(|ch| ch.get("id").as_str() == Some("unlisted-1")).unwrap();
            assert_eq!(saved.get("message").at(0).get("data").as_str(), Some("brand-new-message"));
        }

        // Empty-DB case: unlisted post survives release_all_caches + ensure_chat_store.
        let ctx = make_ctx(true);
        let mut st = DbState::default();
        ctx.ensure_chat_store(&mut st).unwrap();
        ctx.stage_chat(&mut st, "c0".into(), "u0".into(), chat("u0", "empty-db-msg"));
        ctx.record_chat_post(&mut st, "c0", "u0");
        ctx.release_all_caches(&mut st).unwrap();
        assert!(st.chat_store.is_none());
        ctx.ensure_chat_store(&mut st).unwrap();
        assert_eq!(st.chat_store.as_ref().unwrap()["c0"]["u0"].get("message").at(0).get("data").as_str(), Some("empty-db-msg"));
    }

    #[test]
    fn release_all_caches_preserves_cache_and_patch_revision_invariants() {
        let ctx = make_ctx(true);
        let db = base_db(vec![character("c1", vec![chat("h1", "hello")])]);
        ctx.doc.write(&ctx.doc.prepare(&db)).unwrap();

        let mut st = DbState::default();
        assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
        let md5 = ctx.refresh_etag(&mut st).unwrap();
        ctx.release_all_caches(&mut st).unwrap();
        assert!(st.cache.is_none());
        assert!(st.patch_revision.is_none());
        assert_eq!(st.etag.as_deref(), Some(md5.as_str()));
        assert_eq!(st.current_etag().as_deref(), Some(md5.as_str()));

        // Fast patch issues an opaque patch_revision; evicting cache must clear it
        // so it can never be reused after cache eviction or reload.
        assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
        let mut next = st.cache.clone().unwrap();
        next.set("language", Value::from("en"));
        ctx.commit_patch(&mut st, next, &["language".into()], true);
        st.etag = None;
        ctx.issue_patch_revision(&mut st);
        ctx.schedule_persist(Duration::from_secs(5));
        let rev = st.revision().cloned().expect("patch_revision issued");
        assert!(rev.starts_with("rev-"));

        ctx.release_all_caches(&mut st).unwrap();
        assert!(st.cache.is_none());
        assert!(st.patch_revision.is_none(), "patch_revision must be cleared on cache eviction");
        assert!(st.revision().is_none());
        assert!(st.current_etag().is_none());
        assert!(!ctx.persist_pending(), "pending patch was flushed before releasing caches");

        // Reloading cache verifies the patched edit persisted and old revision is gone.
        assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
        assert_eq!(st.cache.as_ref().unwrap().get("language").as_str(), Some("en"));
        assert!(st.patch_revision.is_none());
        assert!(st.revision().is_none());
    }

    #[test]
    fn release_all_caches_handles_locked_and_flush_errors_safely() {
        // Locked (future format) folder: refuses without touching state.
        let kv = Arc::new(Kv::open_in_memory(64 * 1024).unwrap());
        kv.set(crate::storage_format::DOC_META_KEY, br#"{"format":3,"state":"active","doc":true}"#).unwrap();
        let locked_ctx = DbCtx::new(kv, None, 300_000, 30_000).unwrap();
        assert!(locked_ctx.locked());
        let mut locked_st = DbState::default();
        locked_st.cache = Some(Value::new_obj());
        locked_st.etag = Some("keep-etag".into());
        assert!(locked_ctx.release_all_caches(&mut locked_st).is_err());
        assert!(locked_st.cache.is_some());
        assert_eq!(locked_st.etag.as_deref(), Some("keep-etag"));

        // Flush error (e.g. stub-flag loss on scheduled persist): returns Err and
        // does not wipe chat_store or pending_activations / unlisted_posts.
        let ctx = make_ctx(false);
        let db = base_db(vec![character("c1", vec![chat("h1", "hello")])]);
        ctx.doc.write(&ctx.doc.prepare(&db)).unwrap();

        let mut st = DbState::default();
        assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
        ctx.ensure_chat_store(&mut st).unwrap();
        ctx.stage_chat(&mut st, "c1".into(), "unlisted-x".into(), chat("unlisted-x", "must-not-lose"));
        ctx.record_chat_post(&mut st, "c1", "unlisted-x");

        // Corrupt view with a bodiless non-stub chat so persist_cache_with_chats aborts.
        let mut bad_view = st.cache.clone().unwrap();
        bad_view.set(
            "characters",
            arr(vec![jsobj! {"chaId" => "c1", "name" => "C1", "chats" => arr(vec![jsobj! {"id" => "broken", "name" => "Broken"}])}]),
        );
        ctx.set_cache(&mut st, bad_view, None);
        ctx.issue_patch_revision(&mut st);
        ctx.schedule_persist(Duration::from_secs(5));

        let err = ctx.release_all_caches(&mut st).expect_err("flush failure must propagate");
        assert!(err.message.contains("lost _stub flag"), "unexpected error: {err}");
        assert!(st.patch_revision.is_none(), "aborted cache eviction clears patch_revision");
        assert!(st.chat_store.as_ref().and_then(|m| m.get("c1")).and_then(|m| m.get("unlisted-x")).is_some(), "chat_store preserved on flush error");
        assert!(st.unlisted_posts.contains_key(&("c1".into(), "unlisted-x".into())));
    }
}
