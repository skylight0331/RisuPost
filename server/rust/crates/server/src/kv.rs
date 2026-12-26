//! kv storage layer: `save/risuai.db`, byte-compatible with `server/node/db.cjs`
//! and `chunkStore.cjs` (same schema, pragmas, key rules and chunking), so a
//! database written by either server opens in the other.
//!
//! The API is synchronous (rusqlite). Async callers go through
//! [`crate::state::AppState::kv`] which runs it on the blocking pool.

use rusqlite::types::ValueRef;
use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};

pub const DB_BLOB_KEY: &str = "database/database.bin";
pub const ARCHIVE_CHUNKED_PREFIX: &str = "archive/";
/// Stored in kv.value for a chunked key (kv.value is NOT NULL).
pub const CHUNK_MARKER: &[u8] = b"\x00RISUCHUNKED\x00";

const MIN_SIZE: usize = 4096;
const MAX_SIZE: usize = 65536;
const MASK: u32 = 0x3fff;

const fn gear_table() -> [u32; 256] {
    let mut t = [0u32; 256];
    let mut i = 0;
    while i < 256 {
        // Math.imul(i + 1, 2654435761) >>> 0
        t[i] = ((i as u32) + 1).wrapping_mul(2654435761);
        i += 1;
    }
    t
}
static GEAR: [u32; 256] = gear_table();

/// FastCDC-style split, identical boundaries to `chunkStore.cjs::cdcSplit`.
/// Returns (start, end) ranges. Big buffers use [`cdc_split_parallel`]
/// (same boundaries, tested against [`cdc_split_serial`]).
pub fn cdc_split(buf: &[u8]) -> Vec<(usize, usize)> {
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1).min(HASH_THREADS_MAX);
    if buf.len() >= PARALLEL_HASH_MIN && threads >= 2 {
        cdc_split_parallel(buf, threads)
    } else {
        cdc_split_serial(buf)
    }
}

/// Gear-hash window: the low 14 bits (`MASK`) of `h = (h << 1) + GEAR[b]`
/// only depend on the last 14 bytes fed. So once a chunk's scan has fed 14
/// bytes, "cut at i" is a property of position i alone — find those
/// positions on several threads, then walk the chunks with the serial rule
/// (the first 13 positions of each scan are checked directly).
const WINDOW: usize = 14;

fn cut_candidates(buf: &[u8], from: usize, to: usize) -> Vec<usize> {
    // warm up with the 13 bytes before `from` so h's low bits are the window
    let mut h: u32 = 0;
    let warm = from.saturating_sub(WINDOW - 1);
    for &b in &buf[warm..from] {
        h = (h << 1).wrapping_add(GEAR[b as usize]);
    }
    let mut out = Vec::new();
    for (i, &b) in buf[from..to].iter().enumerate() {
        h = (h << 1).wrapping_add(GEAR[b as usize]);
        let at = from + i;
        if at >= WINDOW - 1 && h & MASK == 0 {
            out.push(at);
        }
    }
    out
}

pub fn cdc_split_parallel(buf: &[u8], threads: usize) -> Vec<(usize, usize)> {
    let len = buf.len();
    let per = len.div_ceil(threads.max(1));
    let cands: Vec<usize> = std::thread::scope(|sc| {
        let hs: Vec<_> = (0..threads).map(|t| {
            let (a, b) = ((t * per).min(len), ((t + 1) * per).min(len));
            (a, b, sc.spawn(move || cut_candidates(buf, a, b)))
        }).collect();
        hs.into_iter().flat_map(|(a, b, h)| h.join().unwrap_or_else(|_| cut_candidates(buf, a, b))).collect()
    });
    let mut out = Vec::with_capacity(len / 16384 + 1);
    let mut start = 0;
    let mut ci = 0; // index into cands (ascending)
    while start < len {
        let end = (start + MAX_SIZE).min(len);
        let mut cut = end;
        let first = (start + MIN_SIZE).min(len);
        // positions whose hash still has fewer than 14 bytes: serial rule
        let partial_end = (first + WINDOW - 1).min(end);
        let mut h: u32 = 0;
        let mut found = false;
        for i in first..partial_end {
            h = (h << 1).wrapping_add(GEAR[buf[i] as usize]);
            if h & MASK == 0 {
                cut = i + 1;
                found = true;
                break;
            }
        }
        if !found {
            while ci < cands.len() && cands[ci] < partial_end {
                ci += 1;
            }
            if ci < cands.len() && cands[ci] < end {
                cut = cands[ci] + 1;
            }
        }
        out.push((start, cut));
        start = cut;
    }
    out
}

/// The reference split (one pass, one thread).
pub fn cdc_split_serial(buf: &[u8]) -> Vec<(usize, usize)> {
    let len = buf.len();
    let mut out = Vec::with_capacity(len / 16384 + 1);
    let mut start = 0;
    while start < len {
        let end = (start + MAX_SIZE).min(len);
        let mut cut = end;
        let mut h: u32 = 0;
        let mut i = (start + MIN_SIZE).min(len);
        while i < end {
            h = (h << 1).wrapping_add(GEAR[buf[i] as usize]);
            if h & MASK == 0 {
                cut = i + 1;
                break;
            }
            i += 1;
        }
        out.push((start, cut));
        start = cut;
    }
    out
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// `[prefix, upper)` covering keys starting with `prefix`, only when the last
/// character is printable ASCII (same rule as db.cjs::prefixRange).
fn prefix_range(prefix: &str) -> Option<(String, String)> {
    let last = prefix.chars().last()?;
    let c = last as u32;
    if !(0x20..=0x7e).contains(&c) {
        return None;
    }
    let mut upper = prefix[..prefix.len() - 1].to_string();
    upper.push(char::from_u32(c + 1).unwrap());
    Some((prefix.to_string(), upper))
}

fn like_prefix(prefix: &str) -> String {
    let mut s = String::with_capacity(prefix.len() + 2);
    for ch in prefix.chars() {
        if matches!(ch, '\\' | '%' | '_') {
            s.push('\\');
        }
        s.push(ch);
    }
    s.push('%');
    s
}

fn value_bytes(v: ValueRef<'_>) -> Vec<u8> {
    match v {
        ValueRef::Blob(b) => b.to_vec(),
        ValueRef::Text(t) => t.to_vec(),
        ValueRef::Null => Vec::new(),
        ValueRef::Integer(i) => i.to_string().into_bytes(),
        ValueRef::Real(r) => r.to_string().into_bytes(),
    }
}

fn is_marker(v: ValueRef<'_>) -> bool {
    matches!(v, ValueRef::Blob(b) if b == CHUNK_MARKER)
}

pub struct Kv {
    conn: Mutex<Connection>,
    threshold: usize,
    path: PathBuf,
    blob_gen: AtomicU64,
}

pub type KvResult<T> = rusqlite::Result<T>;

impl Kv {
    /// Open (or create) `<save_dir>/risuai.db` with the Node pragmas and schema,
    /// then run the legacy hex-file migration (db.cjs::migrateFromSaveDir).
    pub fn open(save_dir: &Path, threshold: usize) -> KvResult<Kv> {
        std::fs::create_dir_all(save_dir).ok();
        // db.cjs points SQLite temp files at save/ (no /tmp on Termux/Android).
        if std::env::var_os("SQLITE_TMPDIR").is_none() {
            std::env::set_var("SQLITE_TMPDIR", save_dir);
        }
        let path = save_dir.join("risuai.db");
        let conn = Connection::open(&path)?;
        Self::init(conn, threshold, path, Some(save_dir))
    }

    /// In-memory store for unit tests.
    pub fn open_in_memory(threshold: usize) -> KvResult<Kv> {
        Self::init(Connection::open_in_memory()?, threshold, PathBuf::from(":memory:"), None)
    }

    /// Platform-tuned SQLite memory pragmas (`cache_size` KB, `mmap_size` bytes,
    /// `temp_store`, `journal_size_limit` bytes). Shared by `Kv::init` and
    /// `stats::optimize` so Android/iOS never silently revert to `temp_store = MEMORY`.
    pub fn platform_pragmas() -> (i64, i64, &'static str, i64) {
        #[cfg(any(target_os = "android", target_os = "ios"))]
        {
            (-4000, 0, "FILE", 33_554_432)
        }
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            (-16000, 67_108_864, "MEMORY", 268_435_456)
        }
    }

    fn init(conn: Connection, threshold: usize, path: PathBuf, save_dir: Option<&Path>) -> KvResult<Kv> {
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        let (cache_kb, mmap_bytes, temp_store, journal_limit) = Self::platform_pragmas();
        conn.pragma_update(None, "cache_size", cache_kb)?;
        conn.pragma_update(None, "temp_store", temp_store)?;
        conn.pragma_update(None, "busy_timeout", 5000)?;
        conn.pragma_update(None, "mmap_size", mmap_bytes)?;
        conn.pragma_update(None, "journal_size_limit", journal_limit)?;
        #[cfg(any(target_os = "android", target_os = "ios"))]
        if let Ok(mut st) = conn.prepare("PRAGMA compile_options") {
            let forced_mem = st
                .query_map([], |r| r.get::<_, String>(0))
                .ok()
                .map(|rows| rows.flatten().any(|o| o.eq_ignore_ascii_case("TEMP_STORE=3")))
                .unwrap_or(false);
            if forced_mem {
                log::warn!("[Kv] SQLite built with TEMP_STORE=3 on mobile; PRAGMA temp_store = FILE will be ignored during VACUUM");
            }
        }
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS kv (
    key        TEXT    PRIMARY KEY,
    value      BLOB    NOT NULL,
    updated_at INTEGER NOT NULL DEFAULT (CAST(strftime('%s','now') AS INTEGER) * 1000)
  );
        CREATE TABLE IF NOT EXISTS chunks (
            hash TEXT PRIMARY KEY,
            data BLOB NOT NULL
        );
        CREATE TABLE IF NOT EXISTS manifest_chunks (
            manifest_key TEXT NOT NULL,
            seq          INTEGER NOT NULL,
            hash         TEXT NOT NULL,
            PRIMARY KEY (manifest_key, seq)
        );
        CREATE INDEX IF NOT EXISTS idx_manifest_hash ON manifest_chunks(hash);",
        )?;
        let kv = Kv { conn: Mutex::new(conn), threshold, path, blob_gen: AtomicU64::new(1) };
        if let Some(dir) = save_dir {
            kv.migrate_from_save_dir(dir)?;
        }
        Ok(kv)
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn threshold(&self) -> usize {
        self.threshold
    }

    /// Monotonic counter bumped whenever any synced blob key (`assets/`,
    /// `inlay_meta/`, `coldstorage/`) or transaction mutates `kv`.
    pub fn blob_generation(&self) -> u64 {
        self.blob_gen.load(Ordering::Acquire)
    }

    pub fn bump_blob_gen(&self) {
        self.blob_gen.fetch_add(1, Ordering::AcqRel);
    }

    /// Run `f` inside one transaction on the locked connection (compose
    /// several [`raw`] operations atomically, like `db.transaction(...)`).
    pub fn tx<T>(&self, f: impl FnOnce(&Connection) -> KvResult<T>) -> KvResult<T> {
        let mut c = self.lock();
        let tx = c.transaction()?;
        let r = f(&tx)?;
        tx.commit()?;
        self.bump_blob_gen();
        Ok(r)
    }

    /// Direct access for modules that own their own tables in risuai.db
    /// (asset manifests, plugin storage, sync meta ...).
    pub fn lock(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// `PRAGMA shrink_memory` on the main connection (drops its page cache;
    /// SQLite reloads pages on demand). Skipped, returning false, when the
    /// connection is busy: memory-pressure callers must not wait on a query.
    pub fn try_shrink_memory(&self) -> bool {
        let c = match self.conn.try_lock() {
            Ok(c) => c,
            Err(std::sync::TryLockError::Poisoned(p)) => p.into_inner(),
            Err(std::sync::TryLockError::WouldBlock) => return false,
        };
        c.execute_batch("PRAGMA shrink_memory").is_ok()
    }

    fn migrate_from_save_dir(&self, save_dir: &Path) -> KvResult<()> {
        let marker = save_dir.join(".migrated_to_sqlite");
        if marker.exists() {
            return Ok(());
        }
        let Ok(rd) = std::fs::read_dir(save_dir) else { return Ok(()) };
        let mut hex_files: Vec<String> = rd
            .filter_map(|e| e.ok())
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_hexdigit()))
            .collect();
        if hex_files.is_empty() {
            return Ok(());
        }
        hex_files.sort();
        log::info!("[DB] Migrating {} file(s) from /save/ to SQLite...", hex_files.len());
        let now = now_ms();
        {
            let mut conn = self.lock();
            let tx = conn.transaction()?;
            for name in &hex_files {
                let key = String::from_utf8_lossy(&decode_hex_lenient(name)).into_owned();
                let value = std::fs::read(save_dir.join(name)).unwrap_or_default();
                if key == DB_BLOB_KEY {
                    put_value_tx(&tx, &key, &value, self.threshold)?;
                } else {
                    tx.prepare_cached("INSERT OR IGNORE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
                        .execute(params![key, value, now])?;
                }
            }
            tx.commit()?;
        }
        let _ = std::fs::write(&marker, httpdate_iso(std::time::SystemTime::now()));
        log::info!("[DB] Migration complete. {} files preserved in /save/.", hex_files.len());
        Ok(())
    }

    // ── kv operations (db.cjs) ───────────────────────────────────────────

    /// Like [`Kv::get`], plus whether the row is stored as TEXT (better-sqlite3
    /// returns a JS string then, which Express sends with `; charset=utf-8`).
    pub fn get_with_type(&self, key: &str) -> KvResult<Option<(Vec<u8>, bool)>> {
        let conn = self.lock();
        let is_text = conn
            .prepare_cached("SELECT typeof(value) = 'text' FROM kv WHERE key = ?")?
            .query_row([key], |r| r.get::<_, bool>(0))
            .optional()?;
        let Some(is_text) = is_text else { return Ok(None) };
        Ok(get_value(&conn, key)?.map(|v| (v, is_text)))
    }

    pub fn get(&self, key: &str) -> KvResult<Option<Vec<u8>>> {
        let conn = self.lock();
        get_value(&conn, key)
    }

    pub fn set(&self, key: &str, value: &[u8]) -> KvResult<()> {
        let res = {
            let mut conn = self.lock();
            if key == DB_BLOB_KEY || key.starts_with(ARCHIVE_CHUNKED_PREFIX) {
                let tx = conn.transaction()?;
                put_value_tx(&tx, key, value, self.threshold)?;
                tx.commit()
            } else if key.starts_with("sync/meta/") {
                // Keep the row in place. For same-length index / base updates
                // SQLite compares overflow pages and journals only changed ones.
                // Ordinary kv rows retain their existing replacement/rowid order.
                conn.prepare_cached("INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?)
                    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")?
                    .execute(params![key, value, now_ms()])?;
                Ok(())
            } else {
                conn.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
                    .execute(params![key, value, now_ms()])?;
                Ok(())
            }
        };
        if res.is_ok() && crate::assets::is_sync_key(key) {
            self.bump_blob_gen();
        }
        res
    }

    /// kvSet with a JS string value (stored as TEXT, as better-sqlite3 does).
    /// Chunk-routed keys keep bytes (Node's chunk path cannot take strings).
    pub fn set_text(&self, key: &str, value: &[u8]) -> KvResult<()> {
        if key == DB_BLOB_KEY || key.starts_with(ARCHIVE_CHUNKED_PREFIX) {
            return self.set(key, value);
        }
        let text = String::from_utf8_lossy(value);
        {
            let conn = self.lock();
            conn.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
                .execute(params![key, text.as_ref(), now_ms()])?;
        }
        if crate::assets::is_sync_key(key) {
            self.bump_blob_gen();
        }
        Ok(())
    }

    /// Several plain (non-chunked) writes in one transaction.
    pub fn set_many(&self, rows: &[(String, Vec<u8>)]) -> KvResult<()> {
        let touches_blob = rows.iter().any(|(k, _)| crate::assets::is_sync_key(k));
        {
            let mut conn = self.lock();
            let tx = conn.transaction()?;
            let now = now_ms();
            for (k, v) in rows {
                if k == DB_BLOB_KEY || k.starts_with(ARCHIVE_CHUNKED_PREFIX) {
                    put_value_tx(&tx, k, v, self.threshold)?;
                } else {
                    tx.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
                        .execute(params![k, v, now])?;
                }
            }
            tx.commit()?;
        }
        if touches_blob {
            self.bump_blob_gen();
        }
        Ok(())
    }

    /// Delete key + its manifest (chunkStore.dropValue).
    pub fn del(&self, key: &str) -> KvResult<()> {
        {
            let mut conn = self.lock();
            let tx = conn.transaction()?;
            tx.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key = ?")?.execute([key])?;
            tx.prepare_cached("DELETE FROM kv WHERE key = ?")?.execute([key])?;
            tx.commit()?;
        }
        if crate::assets::is_sync_key(key) {
            self.bump_blob_gen();
        }
        Ok(())
    }

    pub fn del_prefix(&self, prefix: &str) -> KvResult<usize> {
        let deleted = {
            let mut conn = self.lock();
            let tx = conn.transaction()?;
            let deleted = raw::del_prefix(&tx, prefix)?;
            tx.commit()?;
            deleted
        };
        if deleted > 0 && crate::assets::SYNC_PREFIXES.iter().any(|p| prefix.is_empty() || p.starts_with(prefix) || prefix.starts_with(p)) {
            self.bump_blob_gen();
        }
        Ok(deleted)
    }

    /// Keys, optionally by prefix (empty/None = all keys).
    pub fn list(&self, prefix: Option<&str>) -> KvResult<Vec<String>> {
        let conn = self.lock();
        let collect = |mut stmt: rusqlite::CachedStatement<'_>, p: &[&dyn rusqlite::ToSql]| -> KvResult<Vec<String>> {
            let rows = stmt.query_map(p, |r| r.get::<_, String>(0))?;
            rows.collect()
        };
        match prefix.filter(|p| !p.is_empty()) {
            None => collect(conn.prepare_cached("SELECT key FROM kv")?, &[]),
            Some(p) => match prefix_range(p) {
                Some((lo, hi)) => collect(conn.prepare_cached("SELECT key FROM kv WHERE key >= ? AND key < ?")?, &[&lo, &hi]),
                None => collect(conn.prepare_cached("SELECT key FROM kv WHERE key LIKE ? ESCAPE '\\'")?, &[&like_prefix(p)]),
            },
        }
    }

    /// Drafts are raw TEXT/BLOB rows. Scan a single SQLite snapshot without
    /// collecting every draft in RAM. The visitor must not re-enter this KV.
    pub(crate) fn visit_drafts(&self, mut visit: impl FnMut(&str, &[u8])) -> KvResult<()> {
        let conn = self.lock();
        let (lo, hi) = prefix_range("drafts/").expect("ASCII draft prefix");
        let mut stmt = conn.prepare_cached("SELECT key, value FROM kv WHERE key >= ? AND key < ? ORDER BY key")?;
        let mut rows = stmt.query(params![lo, hi])?;
        while let Some(row) = rows.next()? {
            let key = row.get_ref(0)?.as_str()?;
            let value = row.get_ref(1)?.as_bytes()?;
            let owner = key["drafts/".len()..].split('/').next().unwrap_or("");
            visit(owner, value);
        }
        Ok(())
    }

    pub fn list_with_sizes(&self, prefix: &str) -> KvResult<Vec<(String, i64)>> {
        let conn = self.lock();
        raw::list_with_sizes(&conn, prefix)
    }

    /// Logical size (reassembled for chunked values).
    pub fn size(&self, key: &str) -> KvResult<Option<i64>> {
        let conn = self.lock();
        let chunked = match row_kind(&conn, key)? {
            None => return Ok(None),
            Some(RowKind::Raw(len)) => return Ok(Some(len)),
            Some(RowKind::Chunked) => true,
        };
        debug_assert!(chunked);
        let n = conn
            .prepare_cached(
                "SELECT SUM(LENGTH(c.data)) AS n FROM manifest_chunks m JOIN chunks c ON c.hash = m.hash WHERE m.manifest_key = ?",
            )?
            .query_row([key], |r| r.get::<_, Option<i64>>(0));
        n
    }

    pub fn updated_at(&self, key: &str) -> KvResult<Option<i64>> {
        let conn = self.lock();
        let v = conn
            .prepare_cached("SELECT updated_at FROM kv WHERE key = ?")?
            .query_row([key], |r| r.get::<_, i64>(0))
            .optional();
        v
    }

    /// Cheap content identity of a value without reassembling chunks:
    /// `C` + the chunk hashes (sha256, comma-terminated) of a chunked value,
    /// `R` + the bytes of a plain one, `None` when the key is missing.
    pub fn content_fingerprint(&self, key: &str) -> KvResult<Option<Vec<u8>>> {
        use rusqlite::types::ValueRef;
        let conn = self.lock();
        let v: Option<Vec<u8>> = conn
            .prepare_cached("SELECT value FROM kv WHERE key = ?")?
            .query_row([key], |r| {
                Ok(match r.get_ref(0)? {
                    ValueRef::Blob(b) => b.to_vec(),
                    ValueRef::Text(t) => t.to_vec(),
                    _ => Vec::new(),
                })
            })
            .optional()?;
        let Some(v) = v else { return Ok(None) };
        if v == CHUNK_MARKER {
            let mut out = b"C".to_vec();
            let mut s = conn.prepare_cached("SELECT hash FROM manifest_chunks WHERE manifest_key = ? ORDER BY seq")?;
            let rows = s.query_map([key], |r| r.get::<_, String>(0))?;
            for h in rows {
                out.extend_from_slice(h?.as_bytes());
                out.push(b',');
            }
            Ok(Some(out))
        } else {
            let mut out = b"R".to_vec();
            out.extend_from_slice(&v);
            Ok(Some(out))
        }
    }

    /// Snapshot copy: chunked src copies only its manifest (chunkStore.snapshotValue).
    pub fn copy_value(&self, src: &str, dst: &str) -> KvResult<()> {
        let mut conn = self.lock();
        let tx = conn.transaction()?;
        let row: Option<(bool, Vec<u8>)> = tx
            .prepare_cached("SELECT value FROM kv WHERE key = ?")?
            .query_row([src], |r| {
                let v = r.get_ref(0)?;
                Ok((is_marker(v), if is_marker(v) { Vec::new() } else { value_bytes(v) }))
            })
            .optional()?;
        let Some((chunked, raw)) = row else { return Ok(()) };
        tx.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key = ?")?.execute([dst])?;
        let now = now_ms();
        if chunked {
            tx.prepare_cached(
                "INSERT INTO manifest_chunks (manifest_key, seq, hash) SELECT ?, seq, hash FROM manifest_chunks WHERE manifest_key = ?",
            )?
            .execute(params![dst, src])?;
            tx.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
                .execute(params![dst, CHUNK_MARKER, now])?;
        } else {
            tx.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
                .execute(params![dst, raw, now])?;
        }
        tx.commit()?;
        if crate::assets::is_sync_key(dst) {
            self.bump_blob_gen();
        }
        Ok(())
    }

    pub fn is_chunked_key(&self, key: &str) -> KvResult<bool> {
        let conn = self.lock();
        Ok(matches!(row_kind(&conn, key)?, Some(RowKind::Chunked)))
    }

    /// `PRAGMA wal_checkpoint(<mode>)` -> (busy, log, checkpointed).
    pub fn checkpoint(&self, mode: &str) -> KvResult<(i64, i64, i64)> {
        let mode = match mode {
            "PASSIVE" | "FULL" | "RESTART" | "TRUNCATE" => mode,
            _ => "TRUNCATE",
        };
        let conn = self.lock();
        conn.query_row(&format!("PRAGMA wal_checkpoint({mode})"), [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
    }

    /// Mark-sweep chunk GC (chunkStore.gc). Returns chunks deleted.
    /// Uses `NOT EXISTS` against `idx_manifest_hash` instead of `NOT IN` to avoid
    /// materializing a large ephemeral hash list in RAM on mobile devices.
    pub fn gc_chunks(&self) -> KvResult<usize> {
        let conn = self.lock();
        conn.prepare_cached(
            "DELETE FROM manifest_chunks WHERE NOT EXISTS (
             SELECT 1 FROM kv WHERE kv.key = manifest_chunks.manifest_key AND kv.value = ?)",
        )?
        .execute([CHUNK_MARKER])?;
        let n = conn
            .prepare_cached(
                "DELETE FROM chunks WHERE NOT EXISTS (
                 SELECT 1 FROM manifest_chunks mc WHERE mc.hash = chunks.hash)",
            )?
            .execute([]);
        n
    }

    pub fn reclaimable_chunk_bytes(&self) -> KvResult<i64> {
        let conn = self.lock();
        let n = conn.prepare_cached(
            "SELECT COALESCE(SUM(LENGTH(data)), 0) AS b FROM chunks WHERE hash NOT IN
         (SELECT hash FROM manifest_chunks mc
          WHERE EXISTS (SELECT 1 FROM kv WHERE kv.key = mc.manifest_key AND kv.value = ?))",
        )?
        .query_row([CHUNK_MARKER], |r| r.get(0));
        n
    }

    /// Marginal disk cost of a snapshot key vs `base` (chunkStore.snapshotCost).
    pub fn snapshot_cost(&self, key: &str, base: &str) -> KvResult<i64> {
        let conn = self.lock();
        match row_kind(&conn, key)? {
            None => Ok(0),
            Some(RowKind::Raw(n)) => Ok(n),
            Some(RowKind::Chunked) => conn
                .prepare_cached(
                    "SELECT COALESCE(SUM(LENGTH(c.data)), 0) AS n FROM chunks c
         WHERE c.hash IN (SELECT hash FROM manifest_chunks WHERE manifest_key = ?)
           AND c.hash NOT IN (SELECT hash FROM manifest_chunks WHERE manifest_key = ?)",
                )?
                .query_row(params![key, base], |r| r.get(0)),
        }
    }
}

enum RowKind {
    Raw(i64),
    Chunked,
}

/// Reads whole kv values piece by piece to learn their length without
/// holding them (backup self-test: "every row reads back, this many bytes").
/// Own read-only connection, small page cache and no mmap, so walking
/// gigabytes of assets neither blocks the main connection between rows nor
/// fills its 64 MB cache / 256 MB map. Each value is its own read
/// transaction, like separate `kvGet` calls.
pub struct LengthReader {
    conn: Option<Connection>,
    buf: Vec<u8>,
}

impl LengthReader {
    const PIECE: usize = 256 * 1024;

    /// Falls back to [`Kv::get`] (whole value) when the file cannot be
    /// opened read-only (in-memory stores in tests).
    pub fn open(kv: &Kv) -> LengthReader {
        let conn = (|| -> KvResult<Connection> {
            let c = Connection::open_with_flags(kv.path(), rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
            c.busy_timeout(std::time::Duration::from_millis(5000))?;
            c.pragma_update(None, "cache_size", -2000)?;
            c.pragma_update(None, "mmap_size", 0)?;
            Ok(c)
        })();
        LengthReader { conn: conn.ok(), buf: Vec::new() }
    }

    /// Byte length of the value at `key` as [`Kv::get`] would return it
    /// (chunked values reassembled); `Ok(None)` = no such row.
    pub fn value_len(&mut self, kv: &Kv, key: &str) -> KvResult<Option<usize>> {
        let Some(conn) = &self.conn else { return Ok(kv.get(key)?.map(|v| v.len())) };
        let row: Option<(i64, String)> = conn
            .prepare_cached("SELECT rowid, typeof(value) FROM kv WHERE key = ?")?
            .query_row([key], |r| Ok((r.get(0)?, r.get(1)?)))
            .optional()?;
        let Some((rowid, ty)) = row else { return Ok(None) };
        if ty != "blob" && ty != "text" {
            return Ok(get_value(conn, key)?.map(|v| v.len()));
        }
        let mut blob = conn.blob_open(rusqlite::MAIN_DB, "kv", "value", rowid, true)?;
        let size = blob.len();
        if size <= CHUNK_MARKER.len() {
            drop(blob);
            return Ok(get_value(conn, key)?.map(|v| v.len()));
        }
        if self.buf.is_empty() {
            self.buf = vec![0u8; Self::PIECE];
        }
        let mut total = 0usize;
        loop {
            let n = std::io::Read::read(&mut blob, &mut self.buf).map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
            if n == 0 {
                break;
            }
            total += n;
        }
        Ok(Some(total))
    }
}

/// Length of a file read through in pieces (`fs.readFile(p).length` without
/// holding it); `None` when it cannot be opened or read.
pub fn file_len_read(path: &Path, buf: &mut Vec<u8>) -> Option<usize> {
    use std::io::Read;
    let mut f = std::fs::File::open(path).ok()?;
    if buf.is_empty() {
        buf.resize(LengthReader::PIECE, 0);
    }
    let mut total = 0usize;
    loop {
        match f.read(buf) {
            Ok(0) => return Some(total),
            Ok(n) => total += n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => {}
            Err(_) => return None,
        }
    }
}

fn row_kind(conn: &Connection, key: &str) -> KvResult<Option<RowKind>> {
    conn.prepare_cached("SELECT value FROM kv WHERE key = ?")?
        .query_row([key], |r| {
            let v = r.get_ref(0)?;
            Ok(if is_marker(v) {
                RowKind::Chunked
            } else {
                RowKind::Raw(match v {
                    ValueRef::Blob(b) => b.len() as i64,
                    ValueRef::Text(t) => t.len() as i64,
                    _ => 0,
                })
            })
        })
        .optional()
}

fn get_value(conn: &Connection, key: &str) -> KvResult<Option<Vec<u8>>> {
    let row: Option<Option<Vec<u8>>> = conn
        .prepare_cached("SELECT value FROM kv WHERE key = ?")?
        .query_row([key], |r| {
            let v = r.get_ref(0)?;
            Ok(if is_marker(v) { None } else { Some(value_bytes(v)) })
        })
        .optional()?;
    match row {
        None => Ok(None),
        Some(Some(raw)) => Ok(Some(raw)),
        Some(None) => {
            // One snapshot for the several statements below. The guard ends
            // the savepoint on every way out (error, panic, a failed RELEASE).
            struct Sp<'a>(&'a Connection, bool);
            impl Drop for Sp<'_> {
                fn drop(&mut self) {
                    if !self.1 {
                        let _ = self.0.execute_batch("ROLLBACK TO kv_get_chunks");
                        let _ = self.0.execute_batch("RELEASE kv_get_chunks");
                    }
                }
            }
            conn.execute_batch("SAVEPOINT kv_get_chunks")?;
            let mut sp = Sp(conn, false);
            let (out, any) = read_chunked(conn, key)?;
            conn.execute_batch("RELEASE kv_get_chunks")?;
            sp.1 = true;
            drop(sp);
            // A raw value that equals the marker byte-for-byte has no manifest.
            Ok(Some(if any { out } else { CHUNK_MARKER.to_vec() }))
        }
    }
}

/// The chunks of a chunked value, joined in manifest order (missing chunks
/// and non-blob ones left out, as the join always did); `any` = the manifest
/// had a row whose chunk exists. Chunk rows are visited in rowid order —
/// about the order they lie in the file — not in manifest (hash index)
/// order: on a cold disk the old join walked thousands of chunk rows in
/// random order, twice (sizes, then data), taking seconds on a hard disk.
/// Sizes come first (record headers only) so the result is one allocation
/// of its exact size.
fn read_chunked(conn: &Connection, key: &str) -> KvResult<(Vec<u8>, bool)> {
    let t = std::time::Instant::now();
    // (seq order) chunk rowid — the hash index alone answers this.
    let ids: Vec<i64> = conn
        .prepare_cached("SELECT c.rowid FROM manifest_chunks m JOIN chunks c ON c.hash = m.hash WHERE m.manifest_key = ? ORDER BY m.seq")?
        .query_map([key], |r| r.get(0))?
        .collect::<KvResult<_>>()?;
    if ids.is_empty() {
        return Ok((Vec::new(), false));
    }
    let mut order: Vec<usize> = (0..ids.len()).collect();
    order.sort_by_key(|&i| ids[i]);
    // Length of each blob chunk (None: not a blob, left out).
    let mut lens: Vec<Option<usize>> = vec![None; ids.len()];
    {
        let mut st = conn.prepare_cached("SELECT LENGTH(data), typeof(data) = 'blob' FROM chunks WHERE rowid = ?")?;
        for &i in &order {
            let (n, is_blob): (i64, bool) = st.query_row([ids[i]], |r| Ok((r.get(0)?, r.get(1)?)))?;
            lens[i] = is_blob.then_some(n as usize);
        }
    }
    let mut offsets = vec![0usize; ids.len()];
    let mut total = 0usize;
    for (i, l) in lens.iter().enumerate() {
        offsets[i] = total;
        total += l.unwrap_or(0);
    }
    let t1 = t.elapsed().as_millis();
    let mut out = vec![0u8; total];
    for &i in &order {
        let Some(n) = lens[i] else { continue };
        if n == 0 {
            continue;
        }
        let blob = conn.blob_open(rusqlite::MAIN_DB, "chunks", "data", ids[i], true)?;
        if blob.len() != n {
            return Err(rusqlite::Error::ToSqlConversionFailure(format!("chunk {} changed while it was read", ids[i]).into()));
        }
        blob.read_at_exact(&mut out[offsets[i]..offsets[i] + n], 0)?;
    }
    if total > (16 << 20) {
        log::debug!("[Kv] get {key}: {} chunks, sizes {t1} ms, data {} ms", ids.len(), t.elapsed().as_millis());
    }
    Ok((out, true))
}

/// Values at least this big hash their chunks on several threads.
const PARALLEL_HASH_MIN: usize = 4 << 20;
const HASH_THREADS_MAX: usize = 4;

/// Hex SHA-256 of each chunk (same values as hashing them one by one). Big
/// values (database.bin) are split into contiguous runs of chunks hashed on
/// up to 4 scoped threads — SHA-256 was most of a database.bin rewrite.
fn chunk_hashes(value: &[u8], ranges: &[(usize, usize)]) -> Vec<String> {
    let one = |r: &[(usize, usize)]| -> Vec<String> { r.iter().map(|&(s, e)| hex::encode(Sha256::digest(&value[s..e]))).collect() };
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1).min(HASH_THREADS_MAX);
    if value.len() < PARALLEL_HASH_MIN || threads < 2 || ranges.len() < 2 * threads {
        return one(ranges);
    }
    let per = ranges.len().div_ceil(threads);
    std::thread::scope(|sc| {
        let parts: Vec<_> = ranges.chunks(per).map(|part| sc.spawn(move || one(part))).collect();
        // A failed thread (cannot happen short of OOM) falls back to hashing here.
        parts.into_iter().zip(ranges.chunks(per)).flat_map(|(h, part)| h.join().unwrap_or_else(|_| one(part))).collect()
    })
}

fn put_value_tx(tx: &Connection, key: &str, value: &[u8], threshold: usize) -> KvResult<()> {
    let now = now_ms();
    if value.len() <= threshold {
        tx.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key = ?")?.execute([key])?;
        tx.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
            .execute(params![key, value, now])?;
        return Ok(());
    }
    // Same rows as chunkStore (manifest = ordered chunk hashes), but only the
    // rows that changed are written: CDC boundaries follow the bytes, so an
    // edit leaves the chunks before (and mostly after) it as they were. A
    // chunk the old manifest already references exists in `chunks` (same
    // transaction, cannot be GC'd), so its INSERT is skipped too.
    let old: Vec<String> = tx
        .prepare_cached("SELECT hash FROM manifest_chunks WHERE manifest_key = ? ORDER BY seq")?
        .query_map([key], |r| r.get::<_, String>(0))?
        .collect::<KvResult<_>>()?;
    let known: std::collections::HashSet<&str> = old.iter().map(String::as_str).collect();
    let mut ins_chunk = tx.prepare_cached("INSERT OR IGNORE INTO chunks (hash, data) VALUES (?, ?)")?;
    let mut put_manifest = tx.prepare_cached("INSERT OR REPLACE INTO manifest_chunks (manifest_key, seq, hash) VALUES (?, ?, ?)")?;
    let mut n = 0usize;
    let ranges = cdc_split(value);
    let hashes = chunk_hashes(value, &ranges);
    for (seq, ((s, e), hash)) in ranges.into_iter().zip(hashes).enumerate() {
        let data = &value[s..e];
        if old.get(seq).map(String::as_str) != Some(hash.as_str()) {
            if !known.contains(hash.as_str()) {
                ins_chunk.execute(params![hash, data])?;
            }
            put_manifest.execute(params![key, seq as i64, hash])?;
        }
        n = seq + 1;
    }
    if old.len() > n {
        tx.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key = ? AND seq >= ?")?.execute(params![key, n as i64])?;
    }
    tx.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
        .execute(params![key, CHUNK_MARKER, now])?;
    Ok(())
}

/// Node `Buffer.from(s, 'hex')`: decodes pairs until the first invalid one,
/// a trailing odd nibble is dropped.
pub fn decode_hex_lenient(s: &str) -> Vec<u8> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len() / 2);
    let nib = |c: u8| (c as char).to_digit(16).map(|d| d as u8);
    let mut i = 0;
    while i + 1 < b.len() {
        match (nib(b[i]), nib(b[i + 1])) {
            (Some(h), Some(l)) => out.push(h << 4 | l),
            _ => break,
        }
        i += 2;
    }
    out
}

/// `new Date().toISOString()`.
pub fn httpdate_iso(t: std::time::SystemTime) -> String {
    let ms = t.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0);
    iso_from_ms(ms)
}

pub fn iso_from_ms(ms: i64) -> String {
    let secs = ms.div_euclid(1000);
    let milli = ms.rem_euclid(1000);
    let days = secs.div_euclid(86400);
    let rem = secs.rem_euclid(86400);
    // civil_from_days (Howard Hinnant)
    let z = days + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{milli:03}Z",
        rem / 3600,
        (rem % 3600) / 60,
        rem % 60
    )
}

/// kv operations on a borrowed connection/transaction (no own transaction),
/// for composing inside [`Kv::tx`]. Same semantics as the `Kv` methods.
pub mod raw {
    use super::*;

    pub fn get(c: &Connection, key: &str) -> KvResult<Option<Vec<u8>>> {
        get_value(c, key)
    }
    pub fn set(c: &Connection, key: &str, value: &[u8], threshold: usize) -> KvResult<()> {
        if key == DB_BLOB_KEY || key.starts_with(ARCHIVE_CHUNKED_PREFIX) {
            put_value_tx(c, key, value, threshold)
        } else {
            c.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
                .execute(params![key, value, now_ms()])?;
            Ok(())
        }
    }
    /// Like [`set`], but values above the threshold are CDC-chunked whatever
    /// the key (R11 revert: row snapshots written back as legacy snapshot
    /// values, the way `copy_value` of a chunked database.bin leaves them).
    pub fn set_chunked(c: &Connection, key: &str, value: &[u8], threshold: usize) -> KvResult<()> {
        put_value_tx(c, key, value, threshold)
    }
    /// Streams a large value from `reader` straight into fixed 2 MiB chunks in
    /// `chunks` + `manifest_chunks`, keeping peak RAM at O(1) even for entries
    /// that exceed SQLite's 1 GiB `SQLITE_MAX_LENGTH` limit.
    pub fn set_chunked_stream(c: &Connection, key: &str, reader: &mut impl std::io::Read) -> KvResult<()> {
        const BLOCK: usize = 2 * 1024 * 1024;
        let now = now_ms();
        c.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key = ?")?.execute([key])?;
        let mut ins_chunk = c.prepare_cached("INSERT OR IGNORE INTO chunks (hash, data) VALUES (?, ?)")?;
        let mut put_manifest = c.prepare_cached("INSERT OR REPLACE INTO manifest_chunks (manifest_key, seq, hash) VALUES (?, ?, ?)")?;
        let mut buf = vec![0u8; BLOCK];
        let mut seq = 0i64;
        loop {
            let mut filled = 0usize;
            while filled < BLOCK {
                match reader.read(&mut buf[filled..]) {
                    Ok(0) => break,
                    Ok(n) => filled += n,
                    Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
                    Err(e) => return Err(rusqlite::Error::ToSqlConversionFailure(Box::new(e))),
                }
            }
            if filled == 0 {
                break;
            }
            let slice = &buf[..filled];
            let hash = hex::encode(Sha256::digest(slice));
            ins_chunk.execute(params![hash, slice])?;
            put_manifest.execute(params![key, seq, hash])?;
            seq += 1;
        }
        if seq == 0 {
            c.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
                .execute(params![key, &[][..], now])?;
        } else {
            c.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
                .execute(params![key, CHUNK_MARKER, now])?;
        }
        Ok(())
    }
    pub fn insert_ignore(c: &Connection, key: &str, value: &[u8]) -> KvResult<usize> {
        c.prepare_cached("INSERT OR IGNORE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
            .execute(params![key, value, now_ms()])
    }
    pub fn del(c: &Connection, key: &str) -> KvResult<()> {
        c.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key = ?")?.execute([key])?;
        c.prepare_cached("DELETE FROM kv WHERE key = ?")?.execute([key])?;
        Ok(())
    }
    pub fn del_prefix(c: &Connection, prefix: &str) -> KvResult<usize> {
        match prefix_range(prefix) {
            Some((lo, hi)) => {
                c.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key >= ? AND manifest_key < ?")?
                    .execute(params![lo.as_str(), hi.as_str()])?;
                c.prepare_cached("DELETE FROM kv WHERE key >= ? AND key < ?")?
                    .execute(params![lo, hi])
            }
            None => {
                let pat = like_prefix(prefix);
                c.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key LIKE ? ESCAPE '\\'")?
                    .execute([pat.as_str()])?;
                c.prepare_cached("DELETE FROM kv WHERE key LIKE ? ESCAPE '\\'")?
                    .execute([pat])
            }
        }
    }
    pub fn list(c: &Connection, prefix: &str) -> KvResult<Vec<String>> {
        let v = match prefix_range(prefix) {
            Some((lo, hi)) => c
                .prepare_cached("SELECT key FROM kv WHERE key >= ? AND key < ?")?
                .query_map(params![lo, hi], |r| r.get::<_, String>(0))?
                .collect(),
            None => c
                .prepare_cached("SELECT key FROM kv WHERE key LIKE ? ESCAPE '\\'")?
                .query_map([like_prefix(prefix)], |r| r.get::<_, String>(0))?
                .collect(),
        };
        v
    }
    pub fn list_with_sizes(c: &Connection, prefix: &str) -> KvResult<Vec<(String, i64)>> {
        // Report reassembled logical byte length for CDC-chunked rows (value == CHUNK_MARKER)
        // so backup export Content-Length, backup-selftest, sync batching, and stats stay exact.
        let map = |r: &rusqlite::Row<'_>| Ok((r.get::<_, String>(0)?, r.get::<_, Option<i64>>(1)?.unwrap_or(0)));
        let v = match prefix_range(prefix) {
            Some((lo, hi)) => c
                .prepare_cached(
                    "SELECT key, CASE WHEN typeof(value) = 'blob' AND LENGTH(value) = 13 AND value = ? \
                     THEN COALESCE((SELECT SUM(LENGTH(c.data)) FROM manifest_chunks m JOIN chunks c ON c.hash = m.hash WHERE m.manifest_key = kv.key), LENGTH(value)) \
                     ELSE LENGTH(value) END as size \
                     FROM kv WHERE key >= ? AND key < ?",
                )?
                .query_map(params![CHUNK_MARKER, lo, hi], map)?
                .collect(),
            None => c
                .prepare_cached(
                    "SELECT key, CASE WHEN typeof(value) = 'blob' AND LENGTH(value) = 13 AND value = ? \
                     THEN COALESCE((SELECT SUM(LENGTH(c.data)) FROM manifest_chunks m JOIN chunks c ON c.hash = m.hash WHERE m.manifest_key = kv.key), LENGTH(value)) \
                     ELSE LENGTH(value) END as size \
                     FROM kv WHERE key LIKE ? ESCAPE '\\'",
                )?
                .query_map(params![CHUNK_MARKER, like_prefix(prefix)], map)?
                .collect(),
        };
        v
    }
    /// chunkStore.snapshotValue (manifest copy for chunked values).
    pub fn copy_value(c: &Connection, src: &str, dst: &str) -> KvResult<()> {
        let row: Option<(bool, Vec<u8>)> = c
            .prepare_cached("SELECT value FROM kv WHERE key = ?")?
            .query_row([src], |r| {
                let v = r.get_ref(0)?;
                Ok((is_marker(v), if is_marker(v) { Vec::new() } else { value_bytes(v) }))
            })
            .optional()?;
        let Some((chunked, raw)) = row else { return Ok(()) };
        c.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key = ?")?.execute([dst])?;
        let now = now_ms();
        if chunked {
            c.prepare_cached("INSERT INTO manifest_chunks (manifest_key, seq, hash) SELECT ?, seq, hash FROM manifest_chunks WHERE manifest_key = ?")?
                .execute(params![dst, src])?;
            c.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
                .execute(params![dst, CHUNK_MARKER, now])?;
        } else {
            c.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
                .execute(params![dst, raw, now])?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sync_index_updates_keep_rowid_and_exact_blob() {
        let kv = Kv::open_in_memory(1024).unwrap();
        let key = "sync/meta/index";
        let row_id = || kv.lock().query_row("SELECT rowid FROM kv WHERE key=?", [key], |r| r.get::<_, i64>(0)).unwrap();
        let mut bytes = vec![b'a'; 200_000];
        kv.set(key, &bytes).unwrap();
        let first = row_id();
        kv.set("other", b"keep").unwrap();
        for size in [200_000, 200_003, 160_000, 0] {
            bytes.resize(size, b'c');
            if !bytes.is_empty() { bytes[5100] = b'b'; }
            kv.set(key, &bytes).unwrap();
            assert_eq!(row_id(), first);
            assert_eq!(kv.get(key).unwrap().unwrap(), bytes);
        }
        assert_eq!(kv.get("other").unwrap().as_deref(), Some(&b"keep"[..]));
    }

    /// Reading a chunked value leaves no savepoint open, also when it fails.
    #[test]
    fn chunked_read_ends_its_savepoint() {
        let kv = Kv::open_in_memory(1024).unwrap();
        let big: Vec<u8> = (0..300_000u32).map(|i| (i.wrapping_mul(2654435761) >> 13) as u8).collect();
        kv.set(DB_BLOB_KEY, &big).unwrap();
        assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), big);
        assert!(kv.lock().is_autocommit());
        // inside a caller's transaction too
        let got = kv.tx(|c| raw::get(c, DB_BLOB_KEY)).unwrap().unwrap();
        assert_eq!(got, big);
        assert!(kv.lock().is_autocommit());
        // a failing read (chunk table gone) still ends it
        kv.lock().execute_batch("ALTER TABLE chunks RENAME TO chunks_gone").unwrap();
        assert!(kv.get(DB_BLOB_KEY).is_err());
        assert!(kv.lock().is_autocommit(), "savepoint left open after an error");
        kv.lock().execute_batch("ALTER TABLE chunks_gone RENAME TO chunks").unwrap();
        assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), big);
    }

    #[test]
    fn roundtrip_plain_and_chunked() {
        let kv = Kv::open_in_memory(100).unwrap();
        kv.set("a/1", b"hello").unwrap();
        assert_eq!(kv.get("a/1").unwrap().unwrap(), b"hello");
        let big: Vec<u8> = (0..300_000u32).map(|i| (i.wrapping_mul(2654435761) >> 13) as u8).collect();
        kv.set(DB_BLOB_KEY, &big).unwrap();
        assert!(kv.is_chunked_key(DB_BLOB_KEY).unwrap());
        assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), big);
        assert_eq!(kv.size(DB_BLOB_KEY).unwrap(), Some(big.len() as i64));
        kv.copy_value(DB_BLOB_KEY, "database/dbbackup-1.bin").unwrap();
        assert_eq!(kv.get("database/dbbackup-1.bin").unwrap().unwrap(), big);
        assert_eq!(kv.snapshot_cost("database/dbbackup-1.bin", DB_BLOB_KEY).unwrap(), 0);
        kv.del(DB_BLOB_KEY).unwrap();
        assert_eq!(kv.gc_chunks().unwrap(), 0); // still held by the snapshot
        kv.del("database/dbbackup-1.bin").unwrap();
        assert!(kv.gc_chunks().unwrap() > 0);
    }

    #[test]
    fn parallel_cdc_equals_serial() {
        let mut bufs: Vec<Vec<u8>> = vec![
            vec![],
            vec![7; 10],
            vec![0; 300_000],
            vec![0xff; 200_000],
            (0..2_000_000u32).map(|i| (i.wrapping_mul(2654435761) >> 13) as u8).collect(),
            (0..1_500_000u32).map(|i| b"the quiet evening light \xea\xb7\xb8\xeb\x85\x80\xeb\x8a\x94 "[(i as usize) % 33]).collect(),
        ];
        // lengths around the size limits
        for n in [4095usize, 4096, 4097, 4109, 4110, 65535, 65536, 65537, 69631, 69632, 131072 + 5] {
            bufs.push((0..n as u32).map(|i| (i.wrapping_mul(40503) >> 7) as u8).collect());
        }
        let mut x: u64 = 88172645463325252;
        bufs.push((0..3_000_000).map(|_| { x ^= x << 13; x ^= x >> 7; x ^= x << 17; x as u8 }).collect());
        for b in &bufs {
            let s = cdc_split_serial(b);
            for t in [1, 2, 3, 4, 7, 16] {
                assert_eq!(cdc_split_parallel(b, t), s, "len {} threads {t}", b.len());
            }
        }
    }

    #[test]
    fn parallel_chunk_hashes_equal_sequential() {
        let big: Vec<u8> = (0..(PARALLEL_HASH_MIN as u32 + 777_777)).map(|i| (i.wrapping_mul(2654435761) >> 13) as u8).collect();
        let ranges = cdc_split(&big);
        let seq: Vec<String> = ranges.iter().map(|&(s, e)| hex::encode(Sha256::digest(&big[s..e]))).collect();
        assert_eq!(chunk_hashes(&big, &ranges), seq);
        let kv = Kv::open_in_memory(100).unwrap();
        kv.set(DB_BLOB_KEY, &big).unwrap();
        assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), big);
    }

    /// Rewrites that keep unchanged manifest rows must give the same rows as
    /// a fresh write (edit in the middle, append, shrink, back to plain).
    #[test]
    fn chunked_rewrite_matches_fresh_write() {
        let gen = |n: u32, salt: u32| -> Vec<u8> { (0..n).map(|i| ((i ^ salt).wrapping_mul(2654435761) >> 13) as u8).collect() };
        let manifest = |kv: &Kv, key: &str| -> Vec<(i64, String)> {
            let c = kv.lock();
            let mut s = c.prepare("SELECT seq, hash FROM manifest_chunks WHERE manifest_key = ? ORDER BY seq").unwrap();
            s.query_map([key], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(|r| r.unwrap()).collect()
        };
        let a = gen(400_000, 0);
        let mut b = a.clone();
        b.splice(150_000..150_010, gen(3_000, 7));
        let mut c = b.clone();
        c.extend(gen(50_000, 9));
        let d = b[..120_000].to_vec();
        let kv = Kv::open_in_memory(100).unwrap();
        kv.set(DB_BLOB_KEY, &a).unwrap();
        for v in [&b, &c, &d, &a] {
            kv.set(DB_BLOB_KEY, v).unwrap();
            assert_eq!(&kv.get(DB_BLOB_KEY).unwrap().unwrap(), v);
            let fresh = Kv::open_in_memory(100).unwrap();
            fresh.set(DB_BLOB_KEY, v).unwrap();
            assert_eq!(manifest(&kv, DB_BLOB_KEY), manifest(&fresh, DB_BLOB_KEY));
        }
        kv.set(DB_BLOB_KEY, b"small").unwrap();
        assert!(manifest(&kv, DB_BLOB_KEY).is_empty());
        assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), b"small");
    }

    #[test]
    fn prefixes() {
        let kv = Kv::open_in_memory(1 << 20).unwrap();
        for k in ["assets/a", "assets/b", "assetsX", "inlay/1", "a_b/1", "aXb/1"] {
            kv.set(k, b"x").unwrap();
        }
        assert_eq!(kv.list(Some("assets/")).unwrap(), vec!["assets/a", "assets/b"]);
        assert_eq!(kv.list(None).unwrap().len(), 6);
        assert_eq!(kv.list_with_sizes("inlay/").unwrap(), vec![("inlay/1".to_string(), 1)]);
        kv.del_prefix("assets/").unwrap();
        assert_eq!(kv.list(Some("assets")).unwrap(), vec!["assetsX"]);
    }

    #[test]
    fn hex_lenient() {
        assert_eq!(decode_hex_lenient("616263"), b"abc");
        assert_eq!(decode_hex_lenient("61626"), b"ab");
        assert_eq!(decode_hex_lenient("61zz62"), b"a");
    }

    #[test]
    fn iso() {
        assert_eq!(iso_from_ms(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(iso_from_ms(1_700_000_000_123), "2023-11-14T22:13:20.123Z");
    }
}
