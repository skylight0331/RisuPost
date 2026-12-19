//! R11 S1: the storage layer of the database document.
//!
//! Everything the server keeps in "the database" (settings, presets,
//! modules, characters and their chats) is one document. Until 0.9.0 that
//! document is stored as one value, `database/database.bin` (legacy
//! RisuSave: header + msgpack, CDC-chunked above the kv threshold). Every
//! place that reads or writes that document on disk goes through
//! [`DocStore`]; [`LegacyDoc`] is the first (and for now only)
//! implementation, byte for byte what the server did before.
//!
//! The row format (design `.claude/release-check/0.9.0-storage-design.md`
//! §5-3, S2) becomes the second implementation. The shape here is chosen for
//! it:
//! - whole-document operations work on *legacy RisuSave bytes* or on a
//!   [`PreparedDoc`], so a row implementation can compose / split behind them
//!   (the HTTP surface, backups and sync keep seeing one document);
//! - [`DocStore::persist`] gets the whole document **and** a [`DocChanges`]
//!   (which rows changed), so a row implementation writes only those rows
//!   while the legacy one ignores it and writes everything;
//! - snapshots are addressed by their legacy kv key
//!   (`database/dbbackup-<n>.bin`, the sync undo point, migration backups):
//!   the legacy implementation copies the value (a manifest copy when
//!   chunked); a row implementation maps the key to its snapshot table;
//! - writes that must land in one transaction with other kv rows (backup
//!   import, sync apply, snapshot restore, remote-block migration) have
//!   `_in(&Connection)` variants that run inside [`Kv::tx`].
//!
//! Which implementation opens a folder is decided once, at start, by
//! [`open`] from the `doc/meta` marker ([`crate::storage_format`]). The kv
//! substrate (`kv.rs`) still routes `database/database.bin` to its chunk
//! store: that is the legacy implementation's storage detail.

use crate::kv::{raw, Kv, KvResult, DB_BLOB_KEY};
use crate::risusave;
use crate::storage_format::{self, Lock};
use crate::value::Value;
use bytes::Bytes;
use rusqlite::Connection;
use std::collections::HashSet;
use std::sync::Arc;

/// Which on-disk format a [`DocStore`] reads and writes.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocKind {
    /// One `database/database.bin` value (0.8.x and earlier).
    Legacy,
    /// The row format, `doc/meta.format` = the number (S2+).
    Rows(u32),
}

/// One row of the row format (design §5-3). Ids follow the sync entity ids
/// so S6 can build the sync index from rows; unused by [`LegacyDoc`].
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum RowId {
    /// The flat root settings (everything not in another row).
    Root,
    /// A large root key kept in its own row (botPresets, modules, …).
    RootKey(String),
    /// A character with its chats as stubs.
    Character(String),
    /// One chat body: (chaId, chatId).
    Chat(String, String),
}

/// What changed in the document since the last [`DocStore::persist`].
/// `everything` (or any change not expressed as rows) = rewrite it all.
#[derive(Debug, Clone, Default)]
pub struct DocChanges {
    pub everything: bool,
    pub rows: HashSet<RowId>,
}

impl DocChanges {
    pub fn everything() -> DocChanges {
        DocChanges { everything: true, rows: HashSet::new() }
    }
}

/// A whole document ready to be written (encoding done outside the write
/// transaction, as the callers did before S1). Legacy: the RisuSave bytes.
pub struct PreparedDoc {
    encoded: Bytes,
    /// Row store: the document already split (its rows encoded).
    split: Option<crate::doc_rows::SplitDoc>,
}

impl PreparedDoc {
    /// Bytes that already are a legacy RisuSave document (backup import,
    /// save-folder import, a gzip re-encode).
    pub fn from_encoded(encoded: impl Into<Bytes>) -> PreparedDoc {
        PreparedDoc { encoded: encoded.into(), split: None }
    }
    /// A document split into rows by the row store's `prepare`.
    pub fn from_split(split: crate::doc_rows::SplitDoc) -> PreparedDoc {
        PreparedDoc { encoded: Bytes::new(), split: Some(split) }
    }
    pub fn len(&self) -> usize {
        match &self.split {
            Some(s) => s.encoded_len(),
            None => self.encoded.len(),
        }
    }
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
    /// Legacy bytes (empty for a split document).
    pub fn encoded(&self) -> &[u8] {
        &self.encoded
    }
    pub fn split(&self) -> Option<&crate::doc_rows::SplitDoc> {
        self.split.as_ref()
    }
}

/// A failed [`DocStore::persist`]: the kv error and the size it tried to write.
#[derive(Debug)]
pub struct PersistError {
    pub error: rusqlite::Error,
    pub attempted_size: usize,
}

/// The database document on disk. All methods are synchronous (call them
/// inside the storage queue / on the blocking pool, like [`Kv`]).
pub trait DocStore: Send + Sync {
    fn kind(&self) -> DocKind;
    /// Verification compares the complete document. Never omit untouched bodies in this mode.
    fn verifies_writes(&self) -> bool { false }
    /// The kv the document lives in (other rows: assets, plugin storage, …).
    fn kv(&self) -> &Kv;

    // ── presence and identity ──

    /// Stored size in bytes; None = there is no document (a new user).
    fn size(&self) -> KvResult<Option<i64>>;
    fn exists(&self) -> KvResult<bool> {
        Ok(self.size()?.is_some())
    }
    /// Stored in chunks (stats).
    fn is_chunked(&self) -> KvResult<bool>;
    /// Cheap identity that changes whenever the document changes (load
    /// caches, the sync decode cache). None = no document.
    fn fingerprint(&self) -> KvResult<Option<Vec<u8>>>;
    /// Last write time (ms) — the sync `dataVersion`.
    fn updated_at(&self) -> KvResult<Option<i64>>;

    // ── the whole document ──

    /// The whole document as legacy RisuSave bytes.
    fn read_encoded(&self) -> KvResult<Option<Vec<u8>>>;
    /// Encodes a whole document for [`Self::write`] / [`Self::write_in`].
    fn prepare(&self, full: &Value) -> PreparedDoc {
        PreparedDoc::from_encoded(Bytes::from(risusave::encode_legacy(full)))
    }
    /// Replaces the whole document.
    fn write(&self, doc: &PreparedDoc) -> KvResult<()>;
    /// [`Self::write`] inside a [`Kv::tx`] transaction.
    fn write_in(&self, c: &Connection, doc: &PreparedDoc) -> KvResult<()>;
    /// Replaces the whole document directly from an already-decoded [`Value`]
    /// inside a [`Kv::tx`] transaction. Row stores stream rows one at a time
    /// without materializing all encoded rows in RAM or re-decoding.
    fn write_value_in(&self, c: &Connection, full: &Value) -> KvResult<()> {
        let doc = PreparedDoc::from_encoded(Bytes::from(risusave::encode_legacy(full)));
        self.write_in(c, &doc)
    }

    /// The debounced write of the server's document (`persistDbCacheWithChats`):
    /// `full` is the whole document, `changes` what changed since the last
    /// persist. Returns the bytes written.
    fn persist(&self, full: &Value, changes: &DocChanges) -> Result<usize, PersistError>;

    // ── snapshots (addressed by their legacy kv key) ──

    /// Keeps the current document under `key` (nothing when there is none).
    fn snapshot_to_in(&self, c: &Connection, key: &str) -> KvResult<()>;
    fn snapshot_to(&self, key: &str) -> KvResult<()> {
        self.kv().tx(|c| self.snapshot_to_in(c, key))
    }
    /// Replaces the document with the snapshot `key` (nothing when it is missing).
    fn restore_from_in(&self, c: &Connection, key: &str) -> KvResult<()>;
    /// Disk bytes the snapshot `key` holds beyond the live document.
    fn snapshot_cost(&self, key: &str) -> KvResult<i64>;
    /// Size of the snapshot `key` (stats, the snapshot list); None = no such key.
    fn snapshot_size(&self, key: &str) -> KvResult<Option<i64>> {
        self.kv().size(key)
    }
    /// The snapshot `key` as legacy bytes (`GET /api/read` of a snapshot key).
    fn read_snapshot_encoded(&self, key: &str) -> KvResult<Option<Vec<u8>>> {
        self.kv().get(key)
    }
    /// Drops stored content nothing refers to any more (after snapshots go).
    fn gc(&self) -> KvResult<()> {
        Ok(())
    }

    // ── loading without the legacy bytes (R11 S2) ──

    /// Changes whenever this store writes the document (persist, write,
    /// restore): `DbState` keeps the one its last persist saw, and a
    /// different one means "the rows on disk are not what I wrote — write
    /// them all". 0 = the store does not track it (legacy).
    fn generation(&self) -> u64 {
        0
    }
    /// The whole document as stored (`normalize`: as the load decodes it,
    /// without `ensureBotPresetIds`). None = no document.
    fn load_full_value(&self, normalize: bool) -> KvResult<Option<Value>> {
        let Some(raw) = self.read_encoded()? else { return Ok(None) };
        let opts = risusave::DecodeOptions { normalize, ..Default::default() };
        risusave::decode_raw(&Bytes::from(raw), &opts).map(Some).map_err(|e| rusqlite::Error::ToSqlConversionFailure(e.0.into()))
    }
    /// The document with chat bodies left out, like `risusave::decode_view`
    /// (without `ensureBotPresetIds`). None = no document, or not possible.
    fn load_view_value(&self) -> KvResult<Option<Value>> {
        Ok(self.read_encoded()?.and_then(|raw| risusave::decode_view_raw(&Bytes::from(raw))))
    }
    /// Details for `/api/db/storage-format`.
    fn status(&self) -> serde_json::Value {
        serde_json::Value::Null
    }
}

/// The 0.8.x format: the document is the kv value `database/database.bin`.
pub struct LegacyDoc {
    kv: Arc<Kv>,
}

impl LegacyDoc {
    pub fn new(kv: Arc<Kv>) -> LegacyDoc {
        LegacyDoc { kv }
    }
}

impl DocStore for LegacyDoc {
    fn kind(&self) -> DocKind {
        DocKind::Legacy
    }
    fn kv(&self) -> &Kv {
        &self.kv
    }
    fn size(&self) -> KvResult<Option<i64>> {
        self.kv.size(DB_BLOB_KEY)
    }
    fn is_chunked(&self) -> KvResult<bool> {
        self.kv.is_chunked_key(DB_BLOB_KEY)
    }
    fn fingerprint(&self) -> KvResult<Option<Vec<u8>>> {
        self.kv.content_fingerprint(DB_BLOB_KEY)
    }
    fn updated_at(&self) -> KvResult<Option<i64>> {
        self.kv.updated_at(DB_BLOB_KEY)
    }
    fn read_encoded(&self) -> KvResult<Option<Vec<u8>>> {
        self.kv.get(DB_BLOB_KEY)
    }
    fn write(&self, doc: &PreparedDoc) -> KvResult<()> {
        self.kv.set(DB_BLOB_KEY, &doc.encoded)
    }
    fn write_in(&self, c: &Connection, doc: &PreparedDoc) -> KvResult<()> {
        raw::set(c, DB_BLOB_KEY, &doc.encoded, self.kv.threshold())
    }
    fn persist(&self, full: &Value, _changes: &DocChanges) -> Result<usize, PersistError> {
        let t0 = std::time::Instant::now();
        let doc = self.prepare(full);
        log::debug!("[Persist] encode {} bytes: {} ms", doc.len(), t0.elapsed().as_millis());
        self.write(&doc).map_err(|error| PersistError { error, attempted_size: doc.len() })?;
        Ok(doc.len())
    }
    fn snapshot_to_in(&self, c: &Connection, key: &str) -> KvResult<()> {
        raw::copy_value(c, DB_BLOB_KEY, key)
    }
    fn snapshot_to(&self, key: &str) -> KvResult<()> {
        self.kv.copy_value(DB_BLOB_KEY, key)
    }
    fn restore_from_in(&self, c: &Connection, key: &str) -> KvResult<()> {
        raw::copy_value(c, key, DB_BLOB_KEY)
    }
    fn snapshot_cost(&self, key: &str) -> KvResult<i64> {
        self.kv.snapshot_cost(key, DB_BLOB_KEY)
    }
}

/// What [`open`] found: the store for the folder, and the 0.8.6 lock when
/// no implementation of this build can open it.
pub struct Opened {
    pub store: Arc<dyn DocStore>,
    pub lock: Option<Lock>,
    /// What the start did about the format (migration outcome, clean-ups).
    pub note: Option<crate::doc_rows::StartNote>,
}

/// How [`open`] treats the folder (R11 S3).
#[derive(Clone, Debug, Default)]
pub struct DocOptions {
    /// Move a legacy folder to the row format at this start:
    /// `RISUPOST_DOC_FORMAT`, else the kv setting `config/doc-format`, else
    /// yes (the default from 0.9.0; [`crate::doc_rows::wanted`]). Off: a
    /// legacy folder stays exactly as it is. (`DocOptions::default()` is off:
    /// tests and [`open`] that do not read the environment.)
    pub want_rows: bool,
    /// Rebuild and compare after every partial row write (`RISUPOST_DOC_VERIFY=1`).
    pub verify: bool,
    /// Test hook (`RISUPOST_DOC_FAILPOINT`).
    pub failpoint: crate::doc_rows::Failpoint,
    /// `RISUPOST_DOC_FORMAT` as this start read it ("rows" or "legacy";
    /// None when not set), shown by `/api/db/storage-format`.
    pub format_from_env: Option<&'static str>,
}

impl DocOptions {
    /// From the environment (`RISUPOST_DOC_*`) and the kv setting.
    pub fn from_env(env: &std::collections::HashMap<String, String>, kv: &Kv) -> DocOptions {
        use crate::doc_rows as r;
        DocOptions {
            want_rows: r::wanted(env.get(r::ENV_FORMAT).map(String::as_str), kv),
            verify: env.get(r::ENV_VERIFY).map(|v| v.trim() == "1").unwrap_or(false),
            failpoint: r::Failpoint { name: failpoint_from_env(env), mode: None, mem_available: mem_override_from_env(env) },
            format_from_env: r::format_name(env.get(r::ENV_FORMAT).map(String::as_str)),
        }
    }
}

/// `RISUPOST_DOC_FAILPOINT` (aborts the process mid-migration): debug
/// builds and the `doc-failpoints` feature only; a release build ignores it.
#[cfg(any(debug_assertions, feature = "doc-failpoints"))]
fn failpoint_from_env(env: &std::collections::HashMap<String, String>) -> Option<String> {
    env.get(crate::doc_rows::ENV_FAILPOINT).filter(|v| !v.is_empty()).cloned()
}

/// `RISUPOST_DOC_MEM_AVAILABLE=<bytes>`: the free memory the migration's
/// memory check sees (test hook, same builds as the failpoints).
#[cfg(any(debug_assertions, feature = "doc-failpoints"))]
fn mem_override_from_env(env: &std::collections::HashMap<String, String>) -> Option<u64> {
    env.get(crate::doc_rows::ENV_MEM_AVAILABLE).and_then(|v| v.trim().parse().ok())
}

#[cfg(not(any(debug_assertions, feature = "doc-failpoints")))]
fn mem_override_from_env(_env: &std::collections::HashMap<String, String>) -> Option<u64> {
    None
}

#[cfg(not(any(debug_assertions, feature = "doc-failpoints")))]
fn failpoint_from_env(env: &std::collections::HashMap<String, String>) -> Option<String> {
    if env.get(crate::doc_rows::ENV_FAILPOINT).map(|v| !v.is_empty()).unwrap_or(false) {
        log::warn!("[DocRows] {} is a test hook this build does not have; ignored.", crate::doc_rows::ENV_FAILPOINT);
    }
    None
}

/// Picks the implementation for the folder from its `doc/meta` marker
/// (read once at start; see [`storage_format::choose`]), with the default
/// options (no migration).
pub fn open(kv: Arc<Kv>) -> KvResult<Opened> {
    open_with(kv, &DocOptions::default())
}

/// [`open`] plus the S3 start-up rules:
/// - no marker: leftover `doc_*` rows (a revert or failed migration that
///   stopped before its clean-up) are removed; then, if `want_rows`, the
///   folder is migrated (failure = rows removed, legacy kept);
/// - `migrating` with database.bin (0.9 stopped mid-migration): the rows and
///   the marker are removed (database.bin is the data), then as above;
/// - `active` format 2 with its rows: the row store. An `active` marker this
///   build did not write (no `doc` field) or whose rows are missing locks,
///   like every other marker 0.8.6 locks on.
pub fn open_with(kv: Arc<Kv>, opts: &DocOptions) -> KvResult<Opened> {
    use crate::doc_rows as r;
    use r::{note_code as code, StartNote};
    let mut note = None;
    let folder = storage_format::inspect(&kv)?;
    if matches!(folder, storage_format::Folder::Migrating) {
        log::warn!("[DocRows] A migration to the row format did not finish; database.bin is the data. Removing its rows.");
        if let Err(e) = r::discard_migration(&kv) {
            // The marker must go anyway (0.8.6 contract 4); the rows are
            // marker-less leftovers then, removed below or at the next start.
            log::error!("[DocRows] Removing the unfinished migration failed: {e}; removing its marker only.");
            kv.tx(|c| crate::kv::raw::del(c, crate::storage_format::DOC_META_KEY))?;
        }
        note = Some(StartNote::new("an unfinished migration was discarded", code::DISCARDED_UNFINISHED));
    }
    match storage_format::choose_from(storage_format::inspect(&kv)?, storage_format::ROW_FORMATS) {
        storage_format::Choice::Legacy => {
            if kv.tx(|c| r::has_rows(c)).unwrap_or(false) {
                log::warn!("[DocRows] Rows of the row format without its marker (an interrupted clean-up): removing them.");
                if let Err(e) = kv.tx(|c| r::clear_tables(c)) {
                    log::error!("[DocRows] Removing them failed: {e} (database.bin is the data; tried again at the next start).");
                }
            }
            if opts.want_rows {
                let tries = |kv: &Kv| serde_json::json!({"tries": r::tries(kv), "max": r::MAX_TRIES});
                if !r::may_try(&kv) {
                    log::warn!("[DocRows] The row format is wanted, but the migration failed {} times: staying on database.bin.", r::MAX_TRIES);
                    note = Some(StartNote::with("migration not retried (failed too often)", code::GAVE_UP, tries(&kv)));
                } else {
                    match r::migrate(&kv, &opts.failpoint) {
                        r::Migrated::Done => {
                            return Ok(Opened { store: Arc::new(r::RowsDoc::new(kv, r::FORMAT, opts.verify)), lock: None, note: Some(StartNote::new("migrated", code::MIGRATED)) });
                        }
                        r::Migrated::Skipped(why) => {
                            log::warn!("[DocRows] Not moving to the row format now: {}", why.text);
                            note = Some(StartNote { text: format!("migration skipped: {}", why.text), ..why });
                        }
                        r::Migrated::Failed(why) => note = Some(StartNote::with(format!("migration failed: {why}"), code::FAILED, tries(&kv))),
                        r::Migrated::Died => note = Some(StartNote::with("migration stopped at a failpoint", code::FAILED, tries(&kv))),
                    }
                }
            }
            Ok(Opened { store: Arc::new(LegacyDoc::new(kv)), lock: None, note })
        }
        storage_format::Choice::Rows { format } => {
            let ok = r::rows_usable(&kv.lock())?;
            if !ok {
                log::error!("[DocRows] doc/meta says the row format, but its rows are not there (or the marker was not written by RisuPost): the database is not opened.");
                let lock = match storage_format::inspect(&kv)? {
                    storage_format::Folder::NewFormat(l) => l,
                    _ => Lock { format: Some(format as f64), state: Some("active".into()) },
                };
                return Ok(Opened { store: Arc::new(LegacyDoc::new(kv)), lock: Some(lock), note: Some(StartNote::new("row format without its rows", code::ROWS_MISSING)) });
            }
            let store = r::RowsDoc::new(kv.clone(), format, opts.verify);
            let _ = kv.tx(|c| r::gc_all(c));
            if kv.size(DB_BLOB_KEY)?.is_some() {
                log::warn!("[DocRows] database/database.bin exists next to the row format (a revert that stopped, or an older version wrote it): it is not the data and is left as it is.");
            }
            Ok(Opened { store: Arc::new(store), lock: None, note })
        }
        // Locked: nothing reads the document (every path checks the lock
        // first); the legacy store is a placeholder that is never used.
        storage_format::Choice::Locked(l) => Ok(Opened { store: Arc::new(LegacyDoc::new(kv)), lock: Some(l), note }),
    }
}

/// The store a running server uses: one of the implementations, replaced
/// in place when the folder changes format while it runs (revert).
pub struct DocSwitch {
    kv: Arc<Kv>,
    inner: std::sync::RwLock<Arc<dyn DocStore>>,
}

impl DocSwitch {
    pub fn new(kv: Arc<Kv>, store: Arc<dyn DocStore>) -> DocSwitch {
        DocSwitch { kv, inner: std::sync::RwLock::new(store) }
    }
    pub fn current(&self) -> Arc<dyn DocStore> {
        self.inner.read().unwrap_or_else(|e| e.into_inner()).clone()
    }
    pub fn set(&self, store: Arc<dyn DocStore>) {
        *self.inner.write().unwrap_or_else(|e| e.into_inner()) = store;
    }
}

impl DocStore for DocSwitch {
    fn kind(&self) -> DocKind {
        self.current().kind()
    }
    fn kv(&self) -> &Kv {
        &self.kv
    }
    fn size(&self) -> KvResult<Option<i64>> {
        self.current().size()
    }
    fn exists(&self) -> KvResult<bool> {
        self.current().exists()
    }
    fn is_chunked(&self) -> KvResult<bool> {
        self.current().is_chunked()
    }
    fn fingerprint(&self) -> KvResult<Option<Vec<u8>>> {
        self.current().fingerprint()
    }
    fn updated_at(&self) -> KvResult<Option<i64>> {
        self.current().updated_at()
    }
    fn read_encoded(&self) -> KvResult<Option<Vec<u8>>> {
        self.current().read_encoded()
    }
    fn prepare(&self, full: &Value) -> PreparedDoc {
        self.current().prepare(full)
    }
    fn write(&self, doc: &PreparedDoc) -> KvResult<()> {
        self.current().write(doc)
    }
    fn write_in(&self, c: &Connection, doc: &PreparedDoc) -> KvResult<()> {
        self.current().write_in(c, doc)
    }
    fn write_value_in(&self, c: &Connection, full: &Value) -> KvResult<()> {
        self.current().write_value_in(c, full)
    }
    fn persist(&self, full: &Value, changes: &DocChanges) -> Result<usize, PersistError> {
        self.current().persist(full, changes)
    }
    fn snapshot_to_in(&self, c: &Connection, key: &str) -> KvResult<()> {
        self.current().snapshot_to_in(c, key)
    }
    fn snapshot_to(&self, key: &str) -> KvResult<()> {
        self.current().snapshot_to(key)
    }
    fn restore_from_in(&self, c: &Connection, key: &str) -> KvResult<()> {
        self.current().restore_from_in(c, key)
    }
    fn snapshot_cost(&self, key: &str) -> KvResult<i64> {
        self.current().snapshot_cost(key)
    }
    fn snapshot_size(&self, key: &str) -> KvResult<Option<i64>> {
        self.current().snapshot_size(key)
    }
    fn read_snapshot_encoded(&self, key: &str) -> KvResult<Option<Vec<u8>>> {
        self.current().read_snapshot_encoded(key)
    }
    fn gc(&self) -> KvResult<()> {
        self.current().gc()
    }
    fn verifies_writes(&self) -> bool { self.current().verifies_writes() }
    fn generation(&self) -> u64 {
        self.current().generation()
    }
    fn load_full_value(&self, normalize: bool) -> KvResult<Option<Value>> {
        self.current().load_full_value(normalize)
    }
    fn load_view_value(&self) -> KvResult<Option<Value>> {
        self.current().load_view_value()
    }
    fn status(&self) -> serde_json::Value {
        self.current().status()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jsobj;

    fn kv() -> Arc<Kv> {
        Arc::new(Kv::open_in_memory(16 * 1024 * 1024).unwrap())
    }

    #[test]
    fn legacy_is_the_database_bin_value() {
        let kv = kv();
        let doc = LegacyDoc::new(kv.clone());
        assert_eq!(doc.kind(), DocKind::Legacy);
        assert!(!doc.exists().unwrap());
        assert_eq!(doc.fingerprint().unwrap(), None);
        let full = jsobj! {"temperature" => 80.0, "characters" => Value::new_arr()};
        let n = doc.persist(&full, &DocChanges::everything()).unwrap();
        let stored = kv.get(DB_BLOB_KEY).unwrap().unwrap();
        assert_eq!(stored, risusave::encode_legacy(&full), "same bytes as before S1");
        assert_eq!(n, stored.len());
        assert_eq!(doc.read_encoded().unwrap().unwrap(), stored);
        assert_eq!(doc.size().unwrap(), Some(stored.len() as i64));
        assert_eq!(doc.fingerprint().unwrap(), kv.content_fingerprint(DB_BLOB_KEY).unwrap());
    }

    #[test]
    fn snapshots_copy_and_restore_the_value() {
        let kv = kv();
        let doc = LegacyDoc::new(kv.clone());
        doc.snapshot_to("database/dbbackup-1.bin").unwrap();
        assert_eq!(kv.get("database/dbbackup-1.bin").unwrap(), None, "no document, no snapshot");
        doc.write(&PreparedDoc::from_encoded(b"one".to_vec())).unwrap();
        doc.snapshot_to("database/dbbackup-1.bin").unwrap();
        doc.write(&PreparedDoc::from_encoded(b"two".to_vec())).unwrap();
        kv.tx(|c| doc.restore_from_in(c, "database/dbbackup-1.bin")).unwrap();
        assert_eq!(doc.read_encoded().unwrap().unwrap(), b"one");
        kv.tx(|c| doc.restore_from_in(c, "database/dbbackup-missing.bin")).unwrap();
        assert_eq!(doc.read_encoded().unwrap().unwrap(), b"one", "a missing snapshot changes nothing");
    }

    #[test]
    fn open_picks_legacy_or_locks() {
        let kv = kv();
        let o = open(kv.clone()).unwrap();
        assert!(o.lock.is_none());
        assert_eq!(o.store.kind(), DocKind::Legacy);
        kv.set(storage_format::DOC_META_KEY, br#"{"format":2,"state":"migrating"}"#).unwrap();
        kv.set(DB_BLOB_KEY, b"x").unwrap();
        assert!(open(kv.clone()).unwrap().lock.is_none(), "an interrupted migration opens the old document");
        kv.set(storage_format::DOC_META_KEY, br#"{"format":2,"state":"active"}"#).unwrap();
        assert!(open(kv.clone()).unwrap().lock.is_some(), "no row implementation yet: locked, as in 0.8.6");
    }
}
