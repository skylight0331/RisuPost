//! Assets: kv rows under `assets/` (and the rest of the kv namespace that
//! `/api/asset/:hexKey` can serve) — MIME rules, size-only listing/stats and
//! streaming reads. server.cjs 2116-2133 (detectMime, ASSET_EXT_MIME),
//! 4124-4155 (resolveAssetPayload), 4247-4265 (kv branch of /api/asset).
//!
//! **Public API (확정, PORTING.md 0절 "에셋·인레이 API")**:
//! - [`list`] — `(key, bytes)` of every `assets/` row without reading a value
//!   (`kvListWithSizes('assets/')`); [`stats`] — count + bytes in one query.
//! - [`read`] / [`write`] / [`write_if_missing`] / [`delete`] — whole values
//!   (plain kv rows; assets are never CDC-chunked).
//! - [`open_stream`] — a kv value as an HTTP body without loading it whole
//!   (own read-only connection + one read transaction, 256 KiB pieces).
//! - [`mime_for_key`], [`detect_mime`], [`ext_mime`] — the Node MIME rules.
//!
//! The asset row format is unchanged from Node: raw bytes, key
//! `assets/<name>`, `updated_at` ms (used as the HTTP ETag).

use crate::kv::{Kv, KvResult};
use axum::body::Body;
use bytes::Bytes;
use rusqlite::{params, OpenFlags, OptionalExtension};
use std::path::{Path, PathBuf};

pub const PREFIX: &str = "assets/";
/// KV prefixes synchronized via the blob union channel (`Kind::Assets`).
pub const SYNC_PREFIXES: [&str; 3] = [PREFIX, "inlay_meta/", "coldstorage/"];
/// Values at least this big are streamed instead of read into memory.
pub const STREAM_MIN_BYTES: i64 = 2 * 1024 * 1024;
const STREAM_PIECE: usize = 256 * 1024;

/// `ASSET_EXT_MIME[ext]`.
pub fn ext_mime(ext: &str) -> Option<&'static str> {
    Some(match ext {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        _ => return None,
    })
}

/// `detectMime(buf)` — magic bytes; needs only the first 12 bytes, but the
/// `length < 12` rule looks at the whole value, so pass `total_len`.
pub fn detect_mime(head: &[u8], total_len: usize) -> &'static str {
    let b = head;
    if total_len < 12 || b.len() < 12 {
        return "application/octet-stream";
    }
    if b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4e && b[3] == 0x47 {
        return "image/png";
    }
    if b[0] == 0xff && b[1] == 0xd8 {
        return "image/jpeg";
    }
    if b[0] == 0x47 && b[1] == 0x49 && b[2] == 0x46 {
        return "image/gif";
    }
    if &b[0..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        return "image/webp";
    }
    if b[0] == 0x1a && b[1] == 0x45 {
        return "video/webm";
    }
    if &b[4..8] == b"ftyp" {
        return "video/mp4";
    }
    "application/octet-stream"
}

/// Content type of a kv value served by `/api/asset` (non-inlay keys):
/// `ASSET_EXT_MIME[key.split('.').pop().toLowerCase()] || detectMime(value)`.
/// A TEXT row is a JS string in Node: magic bytes never match and
/// `res.send(string)` appends `; charset=utf-8`.
pub fn mime_for_key(key: &str, head: &[u8], total_len: usize, is_text: bool) -> String {
    let ext = key.rsplit('.').next().unwrap_or("").to_lowercase();
    let base = match ext_mime(&ext) {
        Some(m) => m,
        None if is_text => "application/octet-stream",
        None => detect_mime(head, total_len),
    };
    if is_text {
        format!("{base}; charset=utf-8")
    } else {
        base.to_string()
    }
}

/// True if `key` belongs to one of the KV prefixes synced via the blob union channel.
pub fn is_sync_key(key: &str) -> bool {
    SYNC_PREFIXES.iter().any(|p| key.starts_with(p) && key.len() > p.len())
}

/// Every `assets/` row as `(key, bytes)`, values not read.
pub fn list(kv: &Kv) -> KvResult<Vec<(String, i64)>> {
    kv.list_with_sizes(PREFIX)
}

/// Every synced KV blob row (`assets/`, `inlay_meta/`, `coldstorage/`) as `(key, bytes)`.
pub fn list_sync_blobs(kv: &Kv) -> KvResult<Vec<(String, i64)>> {
    let mut out = Vec::new();
    for prefix in SYNC_PREFIXES {
        out.extend(kv.list_with_sizes(prefix)?);
    }
    Ok(out)
}

/// Cheap aggregate summary `(count, logical_bytes, max_updated_at)` across all synced KV
/// blob prefixes (`assets/`, `inlay_meta/`, `coldstorage/`) so `sync_version()` detects
/// blob-only mutations without scanning values (accurately accounting for CDC-chunked rows).
pub fn blob_sync_summary(kv: &Kv) -> KvResult<(i64, i64, i64)> {
    let c = kv.lock();
    let mut count = 0i64;
    let mut bytes = 0i64;
    let mut max_upd = 0i64;
    let mut stmt = c.prepare_cached(
        "SELECT COUNT(*), COALESCE(SUM(CASE WHEN typeof(value) = 'blob' AND LENGTH(value) = 13 AND value = ? \
         THEN COALESCE((SELECT SUM(LENGTH(c.data)) FROM manifest_chunks m JOIN chunks c ON c.hash = m.hash WHERE m.manifest_key = kv.key), LENGTH(value)) \
         ELSE LENGTH(value) END), 0), COALESCE(MAX(updated_at), 0) FROM kv WHERE key >= ? AND key < ?",
    )?;
    for (lo, hi) in [("assets/", "assets0"), ("inlay_meta/", "inlay_meta0"), ("coldstorage/", "coldstorage0")] {
        let (n, b, u): (i64, i64, i64) = stmt.query_row(params![crate::kv::CHUNK_MARKER, lo, hi], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
        count += n;
        bytes += b;
        if u > max_upd {
            max_upd = u;
        }
    }
    Ok((count, bytes, max_upd))
}

#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Stats {
    pub count: i64,
    pub bytes: i64,
}

/// Count and total bytes of `assets/` rows (resolving logical bytes for CDC-chunked rows).
pub fn stats(kv: &Kv) -> KvResult<Stats> {
    let c = kv.lock();
    let r = c
        .prepare_cached(
            "SELECT COUNT(*), COALESCE(SUM(CASE WHEN typeof(value) = 'blob' AND LENGTH(value) = 13 AND value = ? \
             THEN COALESCE((SELECT SUM(LENGTH(c.data)) FROM manifest_chunks m JOIN chunks c ON c.hash = m.hash WHERE m.manifest_key = kv.key), LENGTH(value)) \
             ELSE LENGTH(value) END), 0) FROM kv WHERE key >= ? AND key < ?",
        )?
        .query_row(params![crate::kv::CHUNK_MARKER, "assets/", "assets0"], |r| Ok(Stats { count: r.get(0)?, bytes: r.get(1)? }));
    r
}

pub fn read(kv: &Kv, key: &str) -> KvResult<Option<Vec<u8>>> {
    kv.get(key)
}

/// Batch read multiple sync blob keys under a single `kv.lock()` acquisition.
pub fn read_many(kv: &Kv, keys: &[String]) -> KvResult<Vec<(String, Bytes)>> {
    if keys.is_empty() {
        return Ok(Vec::new());
    }
    let c = kv.lock();
    let mut out = Vec::with_capacity(keys.len());
    for key in keys {
        if !is_sync_key(key) {
            continue;
        }
        if let Some(v) = crate::kv::raw::get(&c, key)? {
            out.push((key.clone(), Bytes::from(v)));
        }
    }
    Ok(out)
}

pub fn write(kv: &Kv, key: &str, value: &[u8]) -> KvResult<()> {
    kv.set(key, value)
}

const LOGICAL_SIZE_SQL: &str =
    "SELECT CASE WHEN typeof(value) = 'blob' AND LENGTH(value) = 13 AND value = ? \
     THEN COALESCE((SELECT SUM(LENGTH(c.data)) FROM manifest_chunks m JOIN chunks c ON c.hash = m.hash WHERE m.manifest_key = kv.key), LENGTH(value)) \
     ELSE LENGTH(value) END FROM kv WHERE key = ?";

/// Store only when the key is absent, or when the existing row has 0 logical
/// bytes and the incoming payload is non-empty (sync union: never replace valid
/// non-empty data, including CDC-chunked rows). True = written.
pub fn write_if_missing(kv: &Kv, key: &str, value: &[u8]) -> KvResult<bool> {
    let th = kv.threshold();
    let written = {
        let mut c = kv.lock();
        let now = crate::auth::now_ms();
        let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        let did_write = {
            let mut size_stmt = tx.prepare_cached(LOGICAL_SIZE_SQL)?;
            let existing_size: Option<i64> = size_stmt
                .query_row(params![crate::kv::CHUNK_MARKER, key], |r| r.get::<_, Option<i64>>(0))
                .optional()?
                .map(|o| o.unwrap_or(0));
            match existing_size {
                Some(sz) if sz > 0 => false,
                Some(_) if value.is_empty() => false,
                None => {
                    if value.len() >= crate::backup::LARGE_ASSET_CHUNK_BYTES {
                        crate::kv::raw::set_chunked(&tx, key, value, th)?;
                    } else {
                        tx.prepare_cached("INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?
                            .execute(params![key, value, now])?;
                    }
                    true
                }
                Some(_) => {
                    if value.len() >= crate::backup::LARGE_ASSET_CHUNK_BYTES {
                        crate::kv::raw::set_chunked(&tx, key, value, th)?;
                    } else {
                        tx.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key = ?")?.execute([key])?;
                        tx.prepare_cached("UPDATE kv SET value = ?, updated_at = ? WHERE key = ?")?
                            .execute(params![value, now, key])?;
                    }
                    true
                }
            }
        };
        tx.commit()?;
        did_write
    };
    if written && is_sync_key(key) {
        kv.bump_blob_gen();
    }
    Ok(written)
}

/// Store a batch of missing asset keys inside a single SQLite transaction so
/// syncing dozens/hundreds of character assets doesn't fsync per file. Existing
/// 0-byte rows (by logical size, including CDC-chunked rows) are repaired when
/// the incoming payload is non-empty; valid non-empty rows are never replaced.
/// Large assets (`>= LARGE_ASSET_CHUNK_BYTES`) are CDC-chunked to keep SQLite
/// rows lean, and multi-megabyte batches trigger a passive WAL checkpoint.
pub fn write_many_if_missing(kv: &Kv, items: &[(String, bytes::Bytes)]) -> KvResult<u64> {
    write_many_if_missing_with_chunk_min(kv, items, crate::backup::LARGE_ASSET_CHUNK_BYTES)
}

fn write_many_if_missing_with_chunk_min(kv: &Kv, items: &[(String, bytes::Bytes)], chunk_min: usize) -> KvResult<u64> {
    if items.is_empty() {
        return Ok(0);
    }
    let th = kv.threshold();
    let mut written = 0u64;
    let mut written_bytes = 0usize;
    {
        let mut c = kv.lock();
        let now = crate::auth::now_ms();
        let tx = c.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
        {
            let mut size_stmt = tx.prepare_cached(LOGICAL_SIZE_SQL)?;
            let mut ins_stmt = tx.prepare_cached("INSERT INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?;
            let mut del_manifest_stmt = tx.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key = ?")?;
            let mut upd_stmt = tx.prepare_cached("UPDATE kv SET value = ?, updated_at = ? WHERE key = ?")?;
            for (key, value) in items {
                if !is_sync_key(key) {
                    continue;
                }
                let existing_size: Option<i64> = size_stmt
                    .query_row(params![crate::kv::CHUNK_MARKER, key.as_str()], |r| r.get::<_, Option<i64>>(0))
                    .optional()?
                    .map(|o| o.unwrap_or(0));
                match existing_size {
                    Some(sz) if sz > 0 => continue,
                    Some(_) if value.is_empty() => continue,
                    None => {
                        if value.len() >= chunk_min {
                            crate::kv::raw::set_chunked(&tx, key.as_str(), value.as_ref(), th)?;
                        } else {
                            ins_stmt.execute(params![key.as_str(), value.as_ref(), now])?;
                        }
                        written += 1;
                        written_bytes += value.len();
                    }
                    Some(_) => {
                        if value.len() >= chunk_min {
                            crate::kv::raw::set_chunked(&tx, key.as_str(), value.as_ref(), th)?;
                        } else {
                            del_manifest_stmt.execute([key.as_str()])?;
                            upd_stmt.execute(params![value.as_ref(), now, key.as_str()])?;
                        }
                        written += 1;
                        written_bytes += value.len();
                    }
                }
            }
        }
        tx.commit()?;
    }
    if written > 0 {
        kv.bump_blob_gen();
    }
    if written_bytes >= 16 * 1024 * 1024 {
        let _ = kv.checkpoint("PASSIVE");
    }
    Ok(written)
}

pub fn delete(kv: &Kv, key: &str) -> KvResult<()> {
    kv.del(key)
}

/// Row facts needed to answer `/api/asset` without reading the value.
#[derive(Debug, Clone)]
pub struct Probe {
    pub updated_at: i64,
    pub len: i64,
    pub is_text: bool,
    pub is_blob: bool,
    /// First 12 bytes (magic sniffing).
    pub head: Vec<u8>,
}

pub fn probe(kv: &Kv, key: &str) -> KvResult<Option<Probe>> {
    // LENGTH(blob) and typeof() come from the record header; casting or
    // substr() would load the whole (possibly huge) value.
    let c = kv.lock();
    let row = c
        .prepare_cached("SELECT rowid, updated_at, typeof(value), CASE typeof(value) WHEN 'blob' THEN LENGTH(value) ELSE LENGTH(CAST(value AS BLOB)) END FROM kv WHERE key = ?")?
        .query_row([key], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, String>(2)?, r.get::<_, Option<i64>>(3)?.unwrap_or(0))))
        .optional()?;
    let Some((rowid, updated_at, t, mut len)) = row else { return Ok(None) };
    let mut head = if t == "blob" {
        let n = (len.max(0) as usize).min(13);
        let mut buf = vec![0u8; n];
        if n > 0 {
            let blob = c.blob_open(rusqlite::MAIN_DB, "kv", "value", rowid, true)?;
            blob.read_at_exact(&mut buf, 0)?;
        }
        buf
    } else {
        c.prepare_cached("SELECT substr(CAST(value AS BLOB), 1, 12) FROM kv WHERE rowid = ?")?
            .query_row([rowid], |r| r.get::<_, Option<Vec<u8>>>(0))?
            .unwrap_or_default()
    };
    // CDC-chunked asset (`value == CHUNK_MARKER`): read logical total length and
    // first 12 bytes from `manifest_chunks` + `chunks` so Range streaming & MIME
    // magic sniffing work transparently on multi-hundred-MB assets.
    if t == "blob" && len == crate::kv::CHUNK_MARKER.len() as i64 && head.as_slice() == crate::kv::CHUNK_MARKER {
        let chunk_total: Option<i64> = c
            .prepare_cached("SELECT SUM(LENGTH(c.data)) FROM manifest_chunks m JOIN chunks c ON c.hash = m.hash WHERE m.manifest_key = ?")?
            .query_row([key], |r| r.get(0))
            .optional()?
            .flatten();
        if let Some(total) = chunk_total {
            len = total;
            head = c
                .prepare_cached("SELECT substr(c.data, 1, 12) FROM manifest_chunks m JOIN chunks c ON c.hash = m.hash WHERE m.manifest_key = ? ORDER BY m.seq LIMIT 1")?
                .query_row([key], |r| r.get::<_, Option<Vec<u8>>>(0))
                .optional()?
                .flatten()
                .unwrap_or_default();
        }
    }
    head.truncate(12);
    Ok(Some(Probe { updated_at, len, is_text: t == "text", is_blob: t == "blob", head }))
}

/// Result of a single-lock probe + conditional inline read for `/api/asset/:hexKey`
/// (used under Developer Debug Mode to avoid double `spawn_blocking` & double SQLite queries).
pub enum AssetLookup {
    NotFound,
    NotModified(String),
    Stream { probe: Probe, etag: String, ct: String },
    Inline { ct: String, etag: String, data: Vec<u8> },
}

pub fn probe_or_read(kv: &Kv, key: &str, if_none_match: Option<&str>) -> KvResult<AssetLookup> {
    let Some(p) = probe(kv, key)? else {
        return Ok(AssetLookup::NotFound);
    };
    let etag = format!("\"{}\"", p.updated_at);
    if if_none_match == Some(etag.as_str()) {
        return Ok(AssetLookup::NotModified(etag));
    }
    let ct = mime_for_key(key, &p.head, p.len as usize, p.is_text);
    if p.is_blob && p.len >= STREAM_MIN_BYTES {
        return Ok(AssetLookup::Stream { probe: p, etag, ct });
    }
    let Some((data, is_text)) = kv.get_with_type(key)? else {
        return Ok(AssetLookup::NotFound);
    };
    let ct = if is_text == p.is_text {
        ct
    } else {
        mime_for_key(key, &data[..data.len().min(12)], data.len(), is_text)
    };
    Ok(AssetLookup::Inline { ct, etag, data })
}

/// Stream a blob row (or CDC-chunked asset) as an HTTP body. The value is read
/// in 256 KiB pieces on a dedicated thread from a separate read-only connection
/// that holds one read transaction (WAL snapshot), so the body is consistent
/// even if the row is replaced meanwhile and the shared kv connection is never held.
/// Err = the row vanished / changed size since `expected_len` was probed.
/// `range` = the bytes `start..end` only (a Range request), else all.
pub fn open_stream(db_path: &Path, key: &str, expected_len: i64, range: Option<(u64, u64)>) -> Result<Body, String> {
    let conn = rusqlite::Connection::open_with_flags(db_path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)
        .map_err(|e| e.to_string())?;
    conn.busy_timeout(std::time::Duration::from_millis(5000)).map_err(|e| e.to_string())?;
    conn.execute_batch("BEGIN").map_err(|e| e.to_string())?;
    let row: Option<(i64, i64)> = conn
        .query_row("SELECT rowid, LENGTH(value) FROM kv WHERE key = ? AND typeof(value) = 'blob'", [key], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .map_err(|e| e.to_string())?;
    let Some((rowid, len)) = row else { return Err("asset row vanished".into()) };

    // Detect CDC-chunked asset (value == CHUNK_MARKER) and stream its chunks.
    let mut is_chunked = false;
    if len == crate::kv::CHUNK_MARKER.len() as i64 {
        let mut marker = [0u8; 13];
        if let Ok(blob) = conn.blob_open(rusqlite::MAIN_DB, "kv", "value", rowid, true) {
            if blob.read_at_exact(&mut marker, 0).is_ok() && marker == crate::kv::CHUNK_MARKER {
                is_chunked = true;
            }
        }
    }
    if is_chunked {
        let chunks: Vec<(i64, usize)> = conn
            .prepare("SELECT c.rowid, LENGTH(c.data) FROM manifest_chunks m JOIN chunks c ON c.hash = m.hash WHERE m.manifest_key = ? ORDER BY m.seq")
            .and_then(|mut st| st.query_map([key], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)? as usize)))?.collect())
            .map_err(|e| e.to_string())?;
        if !chunks.is_empty() {
            let total: i64 = chunks.iter().map(|(_, n)| *n as i64).sum();
            if total != expected_len {
                return Err("asset row changed".into());
            }
            let (start, end) = match range {
                Some((a, b)) => (a as usize, (b as usize).min(total as usize)),
                None => (0, total as usize),
            };
            let (tx, rx) = tokio::sync::mpsc::channel::<std::io::Result<Bytes>>(4);
            std::thread::Builder::new()
                .name("asset-stream".into())
                .spawn(move || {
                    let mut cursor = 0usize;
                    for (chunk_rowid, clen) in chunks {
                        let c_start = cursor;
                        let c_end = cursor + clen;
                        cursor = c_end;
                        if c_end <= start {
                            continue;
                        }
                        if c_start >= end {
                            break;
                        }
                        let blob = match conn.blob_open(rusqlite::MAIN_DB, "chunks", "data", chunk_rowid, true) {
                            Ok(b) => b,
                            Err(e) => {
                                let _ = tx.blocking_send(Err(std::io::Error::other(e.to_string())));
                                return;
                            }
                        };
                        let mut local_off = start.saturating_sub(c_start);
                        let local_end = (end - c_start).min(clen);
                        while local_off < local_end {
                            let n = STREAM_PIECE.min(local_end - local_off);
                            let mut buf = vec![0u8; n];
                            let r = blob.read_at_exact(&mut buf, local_off).map(|_| Bytes::from(buf)).map_err(|e| std::io::Error::other(e.to_string()));
                            let failed = r.is_err();
                            if tx.blocking_send(r).is_err() || failed {
                                return;
                            }
                            local_off += n;
                        }
                    }
                })
                .map_err(|e| e.to_string())?;
            let stream = futures_util::stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|r| (r, rx)) });
            return Ok(Body::from_stream(stream));
        }
    }

    if len != expected_len {
        return Err("asset row changed".into());
    }
    // One reader thread per stream keeps the blob handle open (SQLite walks
    // the overflow-page chain once; reopening per piece is quadratic). The
    // bounded channel gives back-pressure; a dropped body ends the thread.
    let (tx, rx) = tokio::sync::mpsc::channel::<std::io::Result<Bytes>>(4);
    std::thread::Builder::new()
        .name("asset-stream".into())
        .spawn(move || {
            let blob = match conn.blob_open(rusqlite::MAIN_DB, "kv", "value", rowid, true) {
                Ok(b) => b,
                Err(e) => {
                    let _ = tx.blocking_send(Err(std::io::Error::other(e.to_string())));
                    return;
                }
            };
            let (mut off, len) = match range {
                Some((a, b)) => (a as usize, (b as usize).min(len as usize)),
                None => (0, len as usize),
            };
            while off < len {
                let n = STREAM_PIECE.min(len - off);
                let mut buf = vec![0u8; n];
                let r = blob.read_at_exact(&mut buf, off).map(|_| Bytes::from(buf)).map_err(|e| std::io::Error::other(e.to_string()));
                let failed = r.is_err();
                if tx.blocking_send(r).is_err() || failed {
                    return;
                }
                off += n;
            }
        })
        .map_err(|e| e.to_string())?;
    let stream = futures_util::stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|r| (r, rx)) });
    Ok(Body::from_stream(stream))
}

/// Stream a file as an HTTP body (256 KiB reads on the blocking pool);
/// `range` = the bytes `start..end` only (a Range request), else all.
pub fn file_stream(path: PathBuf, range: Option<(u64, u64)>) -> Body {
    use tokio::io::{AsyncReadExt, AsyncSeekExt};
    let (start, left) = match range {
        Some((a, b)) => (a, Some(b.saturating_sub(a))),
        None => (0, None),
    };
    let stream = futures_util::stream::unfold((None::<tokio::fs::File>, path, left, false), move |(file, path, left, done)| async move {
        if done || left == Some(0) {
            return None;
        }
        let mut f = match file {
            Some(f) => f,
            None => match tokio::fs::File::open(&path).await {
                Ok(mut f) => {
                    if start > 0 {
                        if let Err(e) = f.seek(std::io::SeekFrom::Start(start)).await {
                            return Some((Err(e), (None, path, left, true)));
                        }
                    }
                    f
                }
                Err(e) => return Some((Err(e), (None, path, left, true))),
            },
        };
        let want = left.map(|l| (l as usize).min(STREAM_PIECE)).unwrap_or(STREAM_PIECE);
        let mut buf = vec![0u8; want];
        match f.read(&mut buf).await {
            Ok(0) => None,
            Ok(n) => {
                buf.truncate(n);
                let left = left.map(|l| l - n as u64);
                Some((Ok::<Bytes, std::io::Error>(Bytes::from(buf)), (Some(f), path, left, false)))
            }
            Err(e) => Some((Err(e), (None, path, left, true))),
        }
    });
    Body::from_stream(stream)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mime_rules() {
        let png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d];
        assert_eq!(detect_mime(&png, 12), "image/png");
        assert_eq!(detect_mime(&png, 11), "application/octet-stream");
        assert_eq!(detect_mime(b"RIFF\0\0\0\0WEBPVP8 ", 16), "image/webp");
        assert_eq!(detect_mime(b"\0\0\0\x18ftypmp42", 12), "video/mp4");
        assert_eq!(mime_for_key("assets/a.PNG", b"", 0, false), "image/png");
        assert_eq!(mime_for_key("assets/abc", &png, 100, false), "image/png");
        assert_eq!(mime_for_key("assets/abc", &png, 100, true), "application/octet-stream; charset=utf-8");
        assert_eq!(mime_for_key("assets/a.svg", b"<svg", 4, false), "application/octet-stream");
    }
    #[test]
    fn stats_and_union_write() {
        let kv = Kv::open_in_memory(1 << 24).unwrap();
        kv.set("assets/a.png", &[1, 2, 3]).unwrap();
        kv.set("assets/b", &[1; 10]).unwrap();
        kv.set("assetsX", &[1; 99]).unwrap();
        kv.set("inlay/x", &[1; 99]).unwrap();
        assert_eq!(stats(&kv).unwrap(), Stats { count: 2, bytes: 13 });
        assert!(!write_if_missing(&kv, "assets/a.png", &[9]).unwrap());
        assert!(write_if_missing(&kv, "assets/c", &[9]).unwrap());
        let batch = vec![
            ("assets/a.png".to_string(), Bytes::from_static(b"overwrite-blocked")),
            ("assets/d.webp".to_string(), Bytes::from_static(b"new-1")),
            ("assets/e.webp".to_string(), Bytes::from_static(b"new-2")),
            ("not-sync/skip".to_string(), Bytes::from_static(b"ignored")),
        ];
        assert_eq!(write_many_if_missing(&kv, &batch).unwrap(), 2);
        assert_eq!(read(&kv, "assets/a.png").unwrap().unwrap(), vec![1, 2, 3]);
        assert_eq!(read(&kv, "assets/d.webp").unwrap().unwrap(), b"new-1");
        assert_eq!(read(&kv, "assets/e.webp").unwrap().unwrap(), b"new-2");
        assert!(read(&kv, "not-sync/skip").unwrap().is_none());
        let p = probe(&kv, "assets/b").unwrap().unwrap();
        assert_eq!((p.len, p.is_blob, p.head.len()), (10, true, 10));
    }
    #[test]
    fn sync_blob_listing_and_summary_cover_extra_prefixes() {
        let kv = Kv::open_in_memory(1 << 24).unwrap();
        kv.set("assets/a.webp", &[1, 2, 3]).unwrap();
        kv.set("inlay_meta/id1", br#"{"createdAt":1}"#).unwrap();
        kv.set("coldstorage/k1", &[9; 8]).unwrap();
        kv.set("archive/c1/1", &[7; 50]).unwrap();
        kv.set("inlay/legacy", &[8; 20]).unwrap();

        assert!(is_sync_key("assets/a.webp"));
        assert!(is_sync_key("inlay_meta/id1"));
        assert!(is_sync_key("coldstorage/k1"));
        assert!(!is_sync_key("assets/"));
        assert!(!is_sync_key("archive/c1/1"));

        let listed: Vec<String> = list_sync_blobs(&kv).unwrap().into_iter().map(|(k, _)| k).collect();
        assert_eq!(listed, vec!["assets/a.webp", "inlay_meta/id1", "coldstorage/k1"]);
        let (count, bytes, max_upd) = blob_sync_summary(&kv).unwrap();
        assert_eq!(count, 3);
        assert_eq!(bytes, 3 + 15 + 8);
        assert!(max_upd > 0);

        let g0 = kv.blob_generation();
        kv.set("sync/meta/test", b"{}").unwrap();
        assert_eq!(kv.blob_generation(), g0, "non-blob key should not bump blob_generation");
        kv.set("assets/new.webp", b"abc").unwrap();
        let g1 = kv.blob_generation();
        assert!(g1 > g0);
        assert_eq!(write_many_if_missing(&kv, &[("assets/batch.webp".into(), Bytes::from_static(b"xyz"))]).unwrap(), 1);
        let g2 = kv.blob_generation();
        assert!(g2 > g1);
        kv.del("assets/new.webp").unwrap();
        assert!(kv.blob_generation() > g2);
    }

    #[tokio::test]
    async fn file_stream_ranges() {
        use http_body_util::BodyExt;
        let dir = std::env::temp_dir().join(format!("risupost-fs-range-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("v.bin");
        let data: Vec<u8> = (0..(STREAM_PIECE * 2 + 1234)).map(|i| (i % 251) as u8).collect();
        std::fs::write(&path, &data).unwrap();
        let all = |range| {
            let path = path.clone();
            async move { file_stream(path, range).collect().await.unwrap().to_bytes().to_vec() }
        };
        assert_eq!(all(None).await, data);
        assert_eq!(all(Some((0, 10))).await, data[..10].to_vec());
        let mid = (STREAM_PIECE as u64 - 5, STREAM_PIECE as u64 * 2 + 7);
        assert_eq!(all(Some(mid)).await, data[mid.0 as usize..mid.1 as usize].to_vec());
        let n = data.len() as u64;
        assert_eq!(all(Some((n - 1, n))).await, data[data.len() - 1..].to_vec());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn write_if_missing_repairs_zero_byte_and_preserves_nonempty_and_chunked() {
        let kv = Kv::open_in_memory(64).unwrap();
        // Absent key with empty payload is inserted once; second empty payload is skipped.
        assert_eq!(write_many_if_missing(&kv, &[("assets/empty.png".into(), Bytes::new())]).unwrap(), 1);
        assert_eq!(write_many_if_missing(&kv, &[("assets/empty.png".into(), Bytes::new())]).unwrap(), 0);

        // Existing 0-byte plain row is repaired by a non-empty plain payload.
        assert_eq!(write_many_if_missing(&kv, &[("assets/empty.png".into(), Bytes::from_static(b"repaired"))]).unwrap(), 1);
        assert_eq!(read(&kv, "assets/empty.png").unwrap().as_deref(), Some(&b"repaired"[..]));
        // Valid non-empty plain row is never overwritten.
        assert_eq!(write_many_if_missing(&kv, &[("assets/empty.png".into(), Bytes::from_static(b"clobber"))]).unwrap(), 0);
        assert_eq!(read(&kv, "assets/empty.png").unwrap().as_deref(), Some(&b"repaired"[..]));

        // Single-key write_if_missing also repairs 0-byte rows and preserves non-empty rows.
        kv.set("assets/single.png", b"").unwrap();
        assert!(!write_if_missing(&kv, "assets/single.png", b"").unwrap());
        assert!(write_if_missing(&kv, "assets/single.png", b"ok").unwrap());
        assert!(!write_if_missing(&kv, "assets/single.png", b"nope").unwrap());
        assert_eq!(read(&kv, "assets/single.png").unwrap().as_deref(), Some(&b"ok"[..]));

        // Existing 0-byte plain row is repaired by a chunked payload; existing non-empty chunked row is never overwritten.
        kv.set("assets/big.bin", b"").unwrap();
        let big: Vec<u8> = (0..10_000u32).map(|i| (i % 251) as u8).collect();
        assert_eq!(
            write_many_if_missing_with_chunk_min(&kv, &[("assets/big.bin".into(), Bytes::from(big.clone()))], 1024).unwrap(),
            1
        );
        assert!(kv.is_chunked_key("assets/big.bin").unwrap());
        assert_eq!(read(&kv, "assets/big.bin").unwrap().as_deref(), Some(big.as_slice()));
        let other_big = vec![0xAAu8; 2048];
        assert_eq!(
            write_many_if_missing_with_chunk_min(
                &kv,
                &[
                    ("assets/big.bin".into(), Bytes::from_static(b"plain-clobber")),
                    ("assets/big.bin".into(), Bytes::from(other_big)),
                    ("assets/empty.png".into(), Bytes::from(vec![0xBBu8; 2048])),
                ],
                1024
            )
            .unwrap(),
            0
        );
        assert_eq!(read(&kv, "assets/big.bin").unwrap().as_deref(), Some(big.as_slice()));
        assert_eq!(read(&kv, "assets/empty.png").unwrap().as_deref(), Some(&b"repaired"[..]));

        // Existing 0-byte chunked row (manifest pointing to a 0-byte chunk) is repaired and its manifest cleaned up.
        kv.tx(|c| {
            c.execute("INSERT OR IGNORE INTO chunks (hash, data) VALUES ('zero-chunk', ?)", [b"".as_slice()])?;
            c.execute("INSERT INTO manifest_chunks (manifest_key, seq, hash) VALUES ('assets/zero_chunked.bin', 0, 'zero-chunk')", [])?;
            c.execute("INSERT INTO kv (key, value, updated_at) VALUES ('assets/zero_chunked.bin', ?, 1)", [crate::kv::CHUNK_MARKER])?;
            Ok(())
        })
        .unwrap();
        assert_eq!(
            write_many_if_missing(&kv, &[("assets/zero_chunked.bin".into(), Bytes::from_static(b"fixed-plain"))]).unwrap(),
            1
        );
        assert!(!kv.is_chunked_key("assets/zero_chunked.bin").unwrap());
        assert_eq!(read(&kv, "assets/zero_chunked.bin").unwrap().as_deref(), Some(&b"fixed-plain"[..]));
        let leftover_manifest: i64 = kv
            .lock()
            .query_row("SELECT COUNT(*) FROM manifest_chunks WHERE manifest_key = 'assets/zero_chunked.bin'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(leftover_manifest, 0);

        // Literal CHUNK_MARKER value without a manifest has logical size 13 > 0 and must not be overwritten.
        kv.set("assets/literal_marker.bin", crate::kv::CHUNK_MARKER).unwrap();
        assert_eq!(
            write_many_if_missing(&kv, &[("assets/literal_marker.bin".into(), Bytes::from_static(b"overwrite"))]).unwrap(),
            0
        );
        assert_eq!(read(&kv, "assets/literal_marker.bin").unwrap().as_deref(), Some(crate::kv::CHUNK_MARKER));
    }
}
