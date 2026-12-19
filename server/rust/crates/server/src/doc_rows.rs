//! R11 S2–S4: the row format (format 2) of the database document.
//!
//! The document (`database/database.bin` until 0.9.0) is kept as rows
//! instead of one value (design `.claude/release-check/0.9.0-storage-design.md`
//! §5-3, "S2~S4에서 확인된 차이"):
//!
//! | row id | holds |
//! |---|---|
//! | `doc/root` | the root object: key order, every flat setting, the character list (ids, or a character kept inline) |
//! | `doc/rootkey/<key>` | one big root key ([`SPLIT_KEYS`]: modules, botPresets, …) |
//! | `doc/char/<chaId>` | one character; its chats array holds stubs where a chat lives in its own row |
//! | `doc/chat/<chaId>/<chatId>` | one chat body |
//!
//! Ids are escaped (`%` → `%25`, `/` → `%2F`). The split is lossless: the
//! document rebuilt from the rows is entry for entry the one that was split
//! (key order, duplicates, `undefined`, binaries, dates …), so its legacy
//! encoding is byte for byte the same. Shapes the split cannot take apart
//! without loss stay inline in the row above them: a root or character
//! object with a duplicate key, a character without a string `chaId` or with
//! one already used, a chat that is not an object with a message array and a
//! string id unique within its character (or that has 64+ keys).
//!
//! Row values are msgpack (`risusave::pack`) of the part. Rows are
//! content-addressed: `doc_rows(id → hash)`, `doc_blobs(hash → bytes)`;
//! bytes above the kv chunk threshold are CDC-chunked into `doc_chunks`
//! (same boundaries as `kv`'s chunk store). Snapshots copy the row map into
//! `doc_snapshot_rows` and leave a small marker value ([`SNAP_MARKER`]) under
//! their legacy kv key, so listing, deleting and the plugin snapshot maps keep
//! working on kv keys. The marker row `doc/meta` (0.8.6 contract) stays in
//! the `kv` table. None of the five table names the old Node schema clean-up
//! deletes from (`characters`, `chats`, `settings`, `presets`, `modules`) is used.

use crate::doc_store::{DocChanges, DocKind, DocStore, PersistError, PreparedDoc, RowId};
use crate::kv::{self, raw, Kv, KvResult, DB_BLOB_KEY};
use crate::risusave::{self, DecodeOptions};
use crate::storage_format::DOC_META_KEY;
use crate::value::{JsStr, Obj, Value};
use bytes::Bytes;
use rusqlite::types::ValueRef;
use rusqlite::{params, Connection, OptionalExtension};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

/// `doc/meta.format` written by this build.
pub const FORMAT: u32 = 2;
/// The pre-migration document, kept (renamed) when a migration commits.
pub const LEGACY_KEPT_KEY: &str = "database/legacy-0.8.bin";
/// Value of a kv snapshot key whose content lives in `doc_snapshot_rows`.
pub const SNAP_MARKER: &[u8] = b"\x00RISUDOCROWS\x00";
/// kv: the last failed migration (`{failedAt, error, tries}`).
pub const ATTEMPTS_KEY: &str = "migration/doc-v2";
/// kv setting (`legacy` | `rows`) used when the environment says nothing.
pub const SETTING_KEY: &str = "config/doc-format";
/// Environment variable that picks the format (`legacy` | `rows`).
pub const ENV_FORMAT: &str = "RISUPOST_DOC_FORMAT";
/// `1`: after every partial write, rebuild the document from disk and compare.
pub const ENV_VERIFY: &str = "RISUPOST_DOC_VERIFY";
/// Test hook: the process aborts at this point of a migration / revert.
pub const ENV_FAILPOINT: &str = "RISUPOST_DOC_FAILPOINT";
/// Test hook (debug / `doc-failpoints` builds): free memory in bytes the
/// migration's memory check uses instead of the system's.
pub const ENV_MEM_AVAILABLE: &str = "RISUPOST_DOC_MEM_AVAILABLE";
/// Peak memory of a migration per byte of the document (its legacy msgpack
/// size), with headroom: measured whole-process peaks were 4.1× (124 MB
/// document) and 2.9× (371 MB) — design doc, "이전 메모리 축소"; 6 leaves
/// about half again over the worst. A start with less free memory than
/// `size × factor + base` does not try (legacy, not counted as an attempt).
pub const MIGRATE_MEM_FACTOR: u64 = 6;
/// Fixed part of that estimate (the server itself, SQLite caches).
pub const MIGRATE_MEM_BASE: u64 = 96 << 20;
/// Where the free memory is not known (iOS, macOS, other): no migration
/// of documents larger than this (estimated decoded size).
pub const MIGRATE_MAX_DOC_UNKNOWN_MEMORY: u64 = 64 << 20;
/// Migration attempts before this build stops trying (until they are reset:
/// `POST /api/db/storage-format/setting`, which every change of the setting
/// goes through).
pub const MAX_TRIES: u64 = 3;

/// Root keys kept in rows of their own (the sync keyed arrays + loadouts).
pub const SPLIT_KEYS: &[&str] = &["modules", "botPresets", "personas", "plugins", "modelPresets", "hypaV3Presets", "setupBundles", "loadouts"];
const STUB_KEYS: [&str; 6] = ["id", "name", "_stub", "lastDate", "folderId", "modules"];
const LAYOUT: f64 = 1.0;
const ROOT_ROW: &str = "doc/root";
/// Rows written per transaction by a migration (backup import rule).
const BATCH_ROWS: usize = 5000;
const BATCH_BYTES: usize = 64 << 20;


pub(crate) fn kerr(m: impl Into<String>) -> rusqlite::Error {
    rusqlite::Error::ToSqlConversionFailure(m.into().into())
}

fn now_ms() -> i64 {
    crate::auth::now_ms()
}

fn sha_hex(b: &[u8]) -> String {
    hex::encode(Sha256::digest(b))
}

// ── row ids ─────────────────────────────────────────────────────────────

fn esc(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '%' => o.push_str("%25"),
            '/' => o.push_str("%2F"),
            c => o.push(c),
        }
    }
    o
}

pub fn row_key(id: &RowId) -> String {
    match id {
        RowId::Root => ROOT_ROW.to_string(),
        RowId::RootKey(k) => format!("doc/rootkey/{}", esc(k)),
        RowId::Character(c) => format!("doc/char/{}", esc(c)),
        RowId::Chat(c, ch) => format!("doc/chat/{}/{}", esc(c), esc(ch)),
    }
}

// ── split / compose ─────────────────────────────────────────────────────

/// The rows of one document: `(row id, Some(bytes))` for rows encoded by this
/// split, `None` for rows the caller said did not change (kept as stored).
#[derive(Default)]
pub struct SplitDoc {
    pub rows: Vec<(String, Option<Bytes>)>,
}

impl SplitDoc {
    pub fn encoded_len(&self) -> usize {
        self.rows.iter().filter_map(|(_, b)| b.as_ref()).map(|b| b.len()).sum()
    }
}

fn pack_b(v: &Value) -> Bytes {
    Bytes::from(risusave::pack(v))
}

fn plain_obj(v: &Value) -> Option<&Obj> {
    v.as_obj().filter(|o| !o.has_duplicate_keys())
}

/// The chat's id when it gets a row of its own (see module docs).
fn chat_row_id(ch: &Value) -> Option<&str> {
    let o = plain_obj(ch)?;
    if o.len() >= 64 || !ch.get("message").is_arr() {
        return None;
    }
    ch.get("id").as_str().filter(|s| !s.is_empty())
}

/// What `risusave::decode_view` leaves of a chat: the stub keys, `message`
/// as an empty array. Applied to chats that are maps of < 64 keys with a
/// message array; anything else is kept whole (as decode_view does).
pub(crate) fn view_chat(ch: &Value) -> Value {
    let Some(o) = ch.as_obj() else { return ch.clone() };
    if o.len() >= 64 || o.has_duplicate_keys() || !ch.get("message").is_arr() {
        return ch.clone();
    }
    let mut e = Vec::with_capacity(7);
    for (k, v) in o.iter() {
        if k.as_str() == "message" {
            e.push((k.clone(), Value::new_arr()));
        } else if STUB_KEYS.contains(&k.as_str()) {
            e.push((k.clone(), v.clone()));
        }
    }
    Value::from(Obj::from_entries_raw(e))
}

fn view_char(c: &Value) -> Value {
    let Some(chats) = c.get("chats").as_arr() else { return c.clone() };
    if !c.is_obj() {
        return c.clone();
    }
    let mut n = c.clone();
    n.set("chats", Value::from(chats.iter().map(view_chat).collect::<Vec<_>>()));
    n
}

fn view_root(v: &Value) -> Value {
    let Some(chars) = v.get("characters").as_arr() else { return v.clone() };
    if !v.is_obj() {
        return v.clone();
    }
    let mut n = v.clone();
    n.set("characters", Value::from(chars.iter().map(view_char).collect::<Vec<_>>()));
    n
}

/// Receives the rows of a split one by one (`(row id, Some(bytes))`, or
/// `None` for a row the caller said did not change).
pub type RowSink<'a> = dyn FnMut(String, Option<Bytes>) -> KvResult<()> + 'a;

/// Takes `full` apart. `want(row id)`: encode this row (false = the caller
/// knows the stored row is still right). The root row is always encoded.
pub fn split(full: &Value, want: &dyn Fn(&str) -> bool) -> SplitDoc {
    let mut rows: Vec<(String, Option<Bytes>)> = Vec::new();
    let root = split_into(full, want, &mut |id, b| {
        rows.push((id, b));
        Ok(())
    })
    .expect("collecting rows does not fail");
    rows.insert(0, (ROOT_ROW.into(), Some(root)));
    SplitDoc { rows }
}

/// [`split`] that hands every row but the root to `sink` as soon as it is
/// encoded (the migration writes them in batches and never holds them all)
/// and returns the root row's bytes, built last (it lists the others).
pub fn split_into(full: &Value, want: &dyn Fn(&str) -> bool, sink: &mut RowSink<'_>) -> KvResult<Bytes> {
    let Some(o) = plain_obj(full) else {
        let root = Value::from(vec![Value::Num(LAYOUT), Value::Null, full.clone(), Value::Null, Value::Null]);
        return Ok(pack_b(&root));
    };
    let mut keys = Vec::with_capacity(o.len());
    let mut rest: Vec<(JsStr, Value)> = Vec::new();
    let mut extracted = Vec::new();
    let mut chars: Value = Value::Null;
    for (k, v) in o.iter() {
        keys.push(Value::Str(k.clone()));
        // An undefined value stays in the rest object: the map drops it on a
        // normalized load, a row of its own would come back as null.
        if SPLIT_KEYS.contains(&k.as_str()) && !v.is_undefined() {
            extracted.push(Value::Str(k.clone()));
            let id = row_key(&RowId::RootKey(k.to_string()));
            let enc = want(&id).then(|| pack_b(v));
            sink(id, enc)?;
        } else if k.as_str() == "characters" && v.is_arr() {
            chars = Value::from(split_chars(v.as_arr().unwrap(), want, sink)?);
        } else {
            rest.push((k.clone(), v.clone()));
        }
    }
    let root = Value::from(vec![Value::Num(LAYOUT), Value::from(keys), Value::from(Obj::from_entries_raw(rest)), chars, Value::from(extracted)]);
    Ok(pack_b(&root))
}

fn split_chars(chars: &[Value], want: &dyn Fn(&str) -> bool, sink: &mut RowSink<'_>) -> KvResult<Vec<Value>> {
    let mut seen: HashSet<&str> = HashSet::new();
    let mut slots = Vec::with_capacity(chars.len());
    for c in chars {
        let id = c.get("chaId").as_str().filter(|s| !s.is_empty());
        match id {
            Some(id) if plain_obj(c).is_some() && seen.insert(id) => {
                let key = row_key(&RowId::Character(id.to_string()));
                let build = want(&key);
                let body = split_chats(id, c, want, sink, build)?;
                sink(key, body.map(|b| pack_b(&b)))?;
                slots.push(Value::str(id));
            }
            _ => slots.push(Value::from(vec![c.clone()])),
        }
    }
    Ok(slots)
}

/// The character row `[layout, character with stubs, slots]` (None when not
/// built); chat rows go to `sink`.
fn split_chats(cha: &str, c: &Value, want: &dyn Fn(&str) -> bool, sink: &mut RowSink<'_>, build: bool) -> KvResult<Option<Value>> {
    let Some(chats) = c.get("chats").as_arr() else {
        return Ok(build.then(|| Value::from(vec![Value::Num(LAYOUT), c.clone(), Value::Null])));
    };
    let mut seen: HashSet<&str> = HashSet::new();
    let mut elems = Vec::with_capacity(if build { chats.len() } else { 0 });
    let mut slots = Vec::with_capacity(chats.len());
    for ch in chats.iter() {
        match chat_row_id(ch) {
            Some(id) if seen.insert(id) => {
                let key = row_key(&RowId::Chat(cha.to_string(), id.to_string()));
                let enc = want(&key).then(|| pack_b(ch));
                sink(key, enc)?;
                if build {
                    elems.push(view_chat(ch));
                }
                slots.push(Value::str(id));
            }
            _ => {
                if build {
                    elems.push(ch.clone());
                }
                slots.push(Value::Null);
            }
        }
    }
    if !build {
        return Ok(None);
    }
    let mut n = c.clone();
    n.set("chats", Value::from(elems));
    Ok(Some(Value::from(vec![Value::Num(LAYOUT), n, Value::from(slots)])))
}

/// A size hint for deciding whether to negotiate a partial chat transfer.
/// Never use this metadata as proof of the row's content.
pub(crate) fn chat_size(c: &Connection, cha: &str, chat: &str) -> KvResult<Option<usize>> {
    let key = row_key(&RowId::Chat(cha.to_owned(), chat.to_owned()));
    c.prepare_cached("SELECT size FROM doc_rows WHERE id=?")?.query_row([key], |r| r.get(0)).optional()
}

/// Where a compose reads rows from: the live map or a snapshot's.
pub(crate) struct RowSource {
    map: HashMap<String, String>,
    /// Sum of the row sizes (about the legacy encoding's size).
    size: u64,
}

impl RowSource {
    pub(crate) fn live(c: &Connection) -> KvResult<RowSource> {
        let map = c.prepare_cached("SELECT id, hash FROM doc_rows")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<KvResult<_>>()?;
        let size: i64 = c.prepare_cached("SELECT COALESCE(SUM(size), 0) FROM doc_rows")?.query_row([], |r| r.get(0))?;
        Ok(RowSource { map, size: size.max(0) as u64 })
    }
    fn snapshot(c: &Connection, snap: &str) -> KvResult<RowSource> {
        let map = c
            .prepare_cached("SELECT id, hash FROM doc_snapshot_rows WHERE snap = ?")?
            .query_map([snap], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<KvResult<_>>()?;
        let size: i64 = c
            .prepare_cached("SELECT COALESCE(SUM(b.size), 0) FROM doc_snapshot_rows s JOIN doc_blobs b ON b.hash = s.hash WHERE s.snap = ?")?
            .query_row([snap], |r| r.get(0))?;
        Ok(RowSource { map, size: size.max(0) as u64 })
    }
    pub(crate) fn hash(&self, id: &str) -> Option<&str> {
        self.map.get(id).map(String::as_str)
    }
    pub(crate) fn read(&self, c: &Connection, id: &str, normalize: bool) -> KvResult<Value> {
        let Some(h) = self.map.get(id) else { return Err(kerr(format!("document row {id} is missing"))) };
        let b = read_blob(c, h)?.ok_or_else(|| kerr(format!("document row {id}: content {h} is missing")))?;
        risusave::unpack_with(&Bytes::from(b), normalize, !normalize).map_err(|e| kerr(format!("document row {id} does not decode: {}", e.0)))
    }
}

/// What a compose builds.
#[derive(Clone, Copy, PartialEq)]
pub enum Shape {
    /// The whole document as stored.
    Full,
    /// Chat bodies left out like `risusave::decode_view` (chat rows not read).
    View,
}

/// Rebuilds the document from `src`. `normalize`: decode like
/// `risusave::decode(.., normalize: true)` (minus `ensureBotPresetIds`).
pub(crate) fn compose(c: &Connection, src: &RowSource, normalize: bool, shape: Shape) -> KvResult<Value> {
    let root = src.read(c, ROOT_ROW, normalize)?;
    if root.at(0).as_f64() != Some(LAYOUT) {
        return Err(kerr("document root row has an unknown layout"));
    }
    let keys = root.at(1);
    let rest = root.at(2);
    let Some(keys) = keys.as_arr() else {
        return Ok(if shape == Shape::View { view_root(rest) } else { rest.clone() });
    };
    let extracted: HashSet<&str> = root.at(4).as_arr().map(|a| a.iter().filter_map(|v| v.as_str()).collect()).unwrap_or_default();
    let chars = root.at(3);
    let mut entries: Vec<(JsStr, Value)> = Vec::with_capacity(keys.len());
    for k in keys.iter() {
        let Some(k) = k.as_jsstr() else { return Err(kerr("document root row: a key is not a string")) };
        let v = if extracted.contains(k.as_str()) {
            src.read(c, &row_key(&RowId::RootKey(k.to_string())), normalize)?
        } else if k.as_str() == "characters" && chars.is_arr() {
            compose_chars(c, src, chars.as_arr().unwrap(), normalize, shape)?
        } else {
            match rest.as_obj().and_then(|o| o.get(k)) {
                Some(v) => v.clone(),
                None if normalize => continue,
                None => return Err(kerr(format!("document root row: {k} is missing"))),
            }
        };
        if normalize && v.is_undefined() {
            continue;
        }
        entries.push((k.clone(), v));
    }
    Ok(Value::from(Obj::from_entries_raw(entries)))
}

/// `encode_legacy(compose(c, src, false, Shape::Full))` written to `out`
/// without building the document: the root map is written key by key and
/// each character is rebuilt, written and dropped in turn, so only one
/// character (plus `out`) is in memory at a time. Same bytes as the
/// compose + encode it stands for (tests check it on every document shape).
pub(crate) fn pack_full<O: risusave::PackOut + ?Sized>(c: &Connection, src: &RowSource, out: &mut O) -> KvResult<()> {
    out.extend_from_slice(&risusave::MAGIC);
    let root = src.read(c, ROOT_ROW, false)?;
    if root.at(0).as_f64() != Some(LAYOUT) {
        return Err(kerr("document root row has an unknown layout"));
    }
    let keys = root.at(1);
    let rest = root.at(2);
    let Some(keys) = keys.as_arr() else {
        risusave::pack_into(out, rest);
        return Ok(());
    };
    let extracted: HashSet<&str> = root.at(4).as_arr().map(|a| a.iter().filter_map(|v| v.as_str()).collect()).unwrap_or_default();
    let chars = root.at(3);
    risusave::pack_map_header(out, keys.len());
    for k in keys.iter() {
        let Some(k) = k.as_jsstr() else { return Err(kerr("document root row: a key is not a string")) };
        risusave::pack_into(out, &Value::Str(k.clone()));
        if extracted.contains(k.as_str()) {
            risusave::pack_into(out, &src.read(c, &row_key(&RowId::RootKey(k.to_string())), false)?);
        } else if k.as_str() == "characters" && chars.is_arr() {
            let slots = chars.as_arr().unwrap();
            risusave::pack_arr_header(out, slots.len());
            for slot in slots.iter() {
                let one = compose_chars(c, src, std::slice::from_ref(slot), false, Shape::Full)?;
                risusave::pack_into(out, one.at(0));
            }
        } else {
            match rest.as_obj().and_then(|o| o.get(k)) {
                Some(v) => risusave::pack_into(out, v),
                None => return Err(kerr(format!("document root row: {k} is missing"))),
            }
        }
    }
    Ok(())
}

/// `encode_legacy` of the document in `src`, built by [`pack_full`].
pub(crate) fn encode_rows(c: &Connection, src: &RowSource) -> KvResult<Vec<u8>> {
    // Sized from the rows up front: growing by doubling would hold the old
    // and the new buffer at once near the end.
    let mut out = Vec::with_capacity((src.size + src.size / 8 + 4096).min(usize::MAX as u64) as usize);
    pack_full(c, src, &mut out)?;
    Ok(out)
}

fn compose_chars(c: &Connection, src: &RowSource, slots: &[Value], normalize: bool, shape: Shape) -> KvResult<Value> {
    let mut out = Vec::with_capacity(slots.len());
    for s in slots {
        if let Some(id) = s.as_str() {
            let row = src.read(c, &row_key(&RowId::Character(id.to_string())), normalize)?;
            let mut ch = row.at(1).clone();
            if let (Some(cs), Some(elems)) = (row.at(2).as_arr(), ch.get("chats").as_arr()) {
                if cs.len() != elems.len() {
                    return Err(kerr(format!("character row {id}: chat list does not match")));
                }
                let mut chats = Vec::with_capacity(elems.len());
                for (slot, el) in cs.iter().zip(elems.iter()) {
                    chats.push(match (slot.as_str(), shape) {
                        (Some(_), Shape::View) => el.clone(),
                        (Some(chat), Shape::Full) => src.read(c, &row_key(&RowId::Chat(id.to_string(), chat.to_string())), normalize)?,
                        (None, Shape::View) => view_chat(el),
                        (None, Shape::Full) => el.clone(),
                    });
                }
                ch.set("chats", Value::from(chats));
            } else if shape == Shape::View {
                ch = view_char(&ch);
            }
            out.push(ch);
        } else {
            let inline = s.at(0).clone();
            out.push(if shape == Shape::View { view_char(&inline) } else { inline });
        }
    }
    Ok(Value::from(out))
}

// ── tables, blobs ───────────────────────────────────────────────────────

pub fn tables_exist(c: &Connection) -> KvResult<bool> {
    Ok(c.prepare_cached("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'doc_rows'")?.query_row([], |_| Ok(())).optional()?.is_some())
}

pub fn ensure_tables(c: &Connection) -> KvResult<()> {
    c.execute_batch(
        "CREATE TABLE IF NOT EXISTS doc_rows (id TEXT PRIMARY KEY, hash TEXT NOT NULL, size INTEGER NOT NULL, updated_at INTEGER NOT NULL);
         CREATE INDEX IF NOT EXISTS idx_doc_rows_hash ON doc_rows(hash);
         CREATE TABLE IF NOT EXISTS doc_blobs (hash TEXT PRIMARY KEY, size INTEGER NOT NULL, data BLOB);
         CREATE TABLE IF NOT EXISTS doc_blob_chunks (blob TEXT NOT NULL, seq INTEGER NOT NULL, chunk TEXT NOT NULL, PRIMARY KEY (blob, seq));
         CREATE INDEX IF NOT EXISTS idx_doc_blob_chunks_chunk ON doc_blob_chunks(chunk);
         CREATE TABLE IF NOT EXISTS doc_chunks (hash TEXT PRIMARY KEY, data BLOB NOT NULL);
         CREATE TABLE IF NOT EXISTS doc_snapshot_rows (snap TEXT NOT NULL, id TEXT NOT NULL, hash TEXT NOT NULL, PRIMARY KEY (snap, id));
         CREATE INDEX IF NOT EXISTS idx_doc_snapshot_rows_hash ON doc_snapshot_rows(hash);",
    )
}

/// Every row of every doc table removed (failed migration, revert, leftovers).
pub fn clear_tables(c: &Connection) -> KvResult<()> {
    if !tables_exist(c)? {
        return Ok(());
    }
    c.execute_batch("DELETE FROM doc_rows; DELETE FROM doc_snapshot_rows; DELETE FROM doc_blob_chunks; DELETE FROM doc_chunks; DELETE FROM doc_blobs;")
}

pub fn has_rows(c: &Connection) -> KvResult<bool> {
    if !tables_exist(c)? {
        return Ok(false);
    }
    Ok(c.prepare_cached("SELECT 1 FROM doc_rows UNION ALL SELECT 1 FROM doc_blobs LIMIT 1")?.query_row([], |_| Ok(())).optional()?.is_some())
}

fn read_blob(c: &Connection, hash: &str) -> KvResult<Option<Vec<u8>>> {
    let row: Option<(i64, Option<Vec<u8>>)> =
        c.prepare_cached("SELECT size, data FROM doc_blobs WHERE hash = ?")?.query_row([hash], |r| Ok((r.get(0)?, r.get(1)?))).optional()?;
    let Some((size, data)) = row else { return Ok(None) };
    let out = match data {
        Some(d) => d,
        None => {
            let mut out = Vec::with_capacity(size.max(0) as usize);
            let mut st = c.prepare_cached("SELECT ch.data FROM doc_blob_chunks b JOIN doc_chunks ch ON ch.hash = b.chunk WHERE b.blob = ? ORDER BY b.seq")?;
            let mut rows = st.query([hash])?;
            while let Some(r) = rows.next()? {
                match r.get_ref(0)? {
                    ValueRef::Blob(b) => out.extend_from_slice(b),
                    _ => return Err(kerr(format!("document content {hash}: a piece is not binary"))),
                }
            }
            out
        }
    };
    if out.len() as i64 != size || sha_hex(&out) != hash {
        return Err(kerr(format!("document content {hash} is damaged ({} of {size} bytes, hash differs)", out.len())));
    }
    Ok(Some(out))
}

fn put_blob(c: &Connection, hash: &str, bytes: &[u8], threshold: usize) -> KvResult<()> {
    if c.prepare_cached("SELECT 1 FROM doc_blobs WHERE hash = ?")?.query_row([hash], |_| Ok(())).optional()?.is_some() {
        return Ok(());
    }
    if bytes.len() <= threshold {
        c.prepare_cached("INSERT INTO doc_blobs (hash, size, data) VALUES (?, ?, ?)")?.execute(params![hash, bytes.len() as i64, bytes])?;
        return Ok(());
    }
    c.prepare_cached("INSERT INTO doc_blobs (hash, size, data) VALUES (?, ?, NULL)")?.execute(params![hash, bytes.len() as i64])?;
    c.prepare_cached("DELETE FROM doc_blob_chunks WHERE blob = ?")?.execute([hash])?;
    let mut ins_chunk = c.prepare_cached("INSERT OR IGNORE INTO doc_chunks (hash, data) VALUES (?, ?)")?;
    let mut ins_link = c.prepare_cached("INSERT INTO doc_blob_chunks (blob, seq, chunk) VALUES (?, ?, ?)")?;
    for (seq, (s, e)) in kv::cdc_split(bytes).into_iter().enumerate() {
        let piece = &bytes[s..e];
        let h = sha_hex(piece);
        ins_chunk.execute(params![h, piece])?;
        ins_link.execute(params![hash, seq as i64, h])?;
    }
    Ok(())
}

/// Drops blobs (and their chunks) no live or snapshot row refers to.
fn gc_hashes(c: &Connection, hashes: &HashSet<String>) -> KvResult<()> {
    for h in hashes {
        let used = c
            .prepare_cached("SELECT 1 FROM doc_rows WHERE hash = ?1 UNION ALL SELECT 1 FROM doc_snapshot_rows WHERE hash = ?1 LIMIT 1")?
            .query_row([h], |_| Ok(()))
            .optional()?
            .is_some();
        if used {
            continue;
        }
        let chunks: Vec<String> = c.prepare_cached("SELECT chunk FROM doc_blob_chunks WHERE blob = ?")?.query_map([h], |r| r.get(0))?.collect::<KvResult<_>>()?;
        c.prepare_cached("DELETE FROM doc_blob_chunks WHERE blob = ?")?.execute([h])?;
        c.prepare_cached("DELETE FROM doc_blobs WHERE hash = ?")?.execute([h])?;
        for ch in chunks {
            let used = c.prepare_cached("SELECT 1 FROM doc_blob_chunks WHERE chunk = ? LIMIT 1")?.query_row([&ch], |_| Ok(())).optional()?.is_some();
            if !used {
                c.prepare_cached("DELETE FROM doc_chunks WHERE hash = ?")?.execute([&ch])?;
            }
        }
    }
    Ok(())
}

/// Full sweep: snapshot maps whose kv marker is gone, then unreferenced
/// blobs and chunks (like `Kv::gc_chunks`).
pub fn gc_all(c: &Connection) -> KvResult<usize> {
    if !tables_exist(c)? {
        return Ok(0);
    }
    c.prepare_cached("DELETE FROM doc_snapshot_rows WHERE NOT EXISTS (SELECT 1 FROM kv WHERE kv.key = doc_snapshot_rows.snap AND kv.value = ?)")?.execute([SNAP_MARKER])?;
    let n = c
        .prepare_cached(
            "DELETE FROM doc_blobs WHERE NOT EXISTS (SELECT 1 FROM doc_rows r WHERE r.hash = doc_blobs.hash)
               AND NOT EXISTS (SELECT 1 FROM doc_snapshot_rows s WHERE s.hash = doc_blobs.hash)",
        )?
        .execute([])?;
    c.prepare_cached("DELETE FROM doc_blob_chunks WHERE NOT EXISTS (SELECT 1 FROM doc_blobs b WHERE b.hash = doc_blob_chunks.blob)")?.execute([])?;
    c.prepare_cached("DELETE FROM doc_chunks WHERE NOT EXISTS (SELECT 1 FROM doc_blob_chunks x WHERE x.chunk = doc_chunks.hash)")?.execute([])?;
    Ok(n)
}

// ── doc/meta ────────────────────────────────────────────────────────────

pub fn read_meta(c: &Connection) -> KvResult<Option<serde_json::Value>> {
    Ok(raw::get(c, DOC_META_KEY)?.and_then(|b| serde_json::from_slice(&b).ok()))
}

/// An active marker this build can open: written by RisuPost (`doc` field)
/// and, when it says a document exists, its root row is there. Anything
/// else stays locked, like 0.8.6.
pub fn rows_usable(c: &Connection) -> KvResult<bool> {
    let meta = read_meta(c)?;
    Ok(match meta.as_ref().and_then(|m| m.get("doc")).and_then(|d| d.as_bool()) {
        None => false,
        Some(false) => true,
        Some(true) => tables_exist(c)? && c.prepare_cached("SELECT 1 FROM doc_rows WHERE id = 'doc/root'")?.query_row([], |_| Ok(())).ok().is_some(),
    })
}

fn write_meta(c: &Connection, m: &serde_json::Value) -> KvResult<()> {
    raw::set(c, DOC_META_KEY, &serde_json::to_vec(m).unwrap_or_default(), usize::MAX)
}

/// The meta of an active folder after a write: `rev` + 1, the document
/// exists, `content` = identity of the row map (the fingerprint).
fn bump_meta(c: &Connection) -> KvResult<()> {
    let mut m = read_meta(c)?.filter(|m| m.is_object()).ok_or_else(|| kerr("doc/meta is missing"))?;
    let rev = m.get("rev").and_then(|r| r.as_u64()).unwrap_or(0) + 1;
    let mut h = Sha256::new();
    {
        let mut st = c.prepare_cached("SELECT id, hash FROM doc_rows ORDER BY id")?;
        let mut rows = st.query([])?;
        while let Some(r) = rows.next()? {
            h.update(r.get_ref(0)?.as_str().map_err(|e| kerr(e.to_string()))?.as_bytes());
            h.update([0]);
            h.update(r.get_ref(1)?.as_str().map_err(|e| kerr(e.to_string()))?.as_bytes());
            h.update([b'\n']);
        }
    }
    m["rev"] = rev.into();
    m["doc"] = true.into();
    m["content"] = hex::encode(h.finalize()).into();
    write_meta(c, &m)
}

fn meta_has_doc(m: &serde_json::Value) -> bool {
    m.get("doc").and_then(|d| d.as_bool()).unwrap_or(false)
}

// ── writing a split document ────────────────────────────────────────────

/// Replaces the live rows with `split` (rows it did not encode must already
/// be stored under the same id). Returns the bytes of rows written.
fn write_split(c: &Connection, split: &SplitDoc, threshold: usize) -> KvResult<usize> {
    let existing: HashMap<String, String> = c.prepare_cached("SELECT id, hash FROM doc_rows")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<KvResult<_>>()?;
    let mut keep: HashSet<&str> = HashSet::with_capacity(split.rows.len());
    let mut old: HashSet<String> = HashSet::new();
    let mut written = 0usize;
    let now = now_ms();
    for (id, enc) in &split.rows {
        if !keep.insert(id.as_str()) {
            return Err(kerr(format!("document row {id} appears twice")));
        }
        match enc {
            None => {
                if !existing.contains_key(id) {
                    return Err(kerr(format!("document row {id} was not written")));
                }
            }
            Some(b) => {
                let h = sha_hex(b);
                if existing.get(id) == Some(&h) {
                    continue;
                }
                put_blob(c, &h, b, threshold)?;
                c.prepare_cached("INSERT OR REPLACE INTO doc_rows (id, hash, size, updated_at) VALUES (?, ?, ?, ?)")?.execute(params![id, h, b.len() as i64, now])?;
                if let Some(o) = existing.get(id) {
                    old.insert(o.clone());
                }
                written += b.len();
            }
        }
    }
    for (id, h) in &existing {
        if !keep.contains(id.as_str()) {
            c.prepare_cached("DELETE FROM doc_rows WHERE id = ?")?.execute([id])?;
            old.insert(h.clone());
        }
    }
    gc_hashes(c, &old)?;
    bump_meta(c)?;
    Ok(written)
}

/// Replaces the live rows directly from an already-decoded [`Value`],
/// streaming each row through `split_into` and writing its blob before moving
/// on so large imports never hold an entire encoded [`SplitDoc`] in RAM.
fn write_value_streaming(c: &Connection, full: &Value, threshold: usize) -> KvResult<usize> {
    let existing: HashMap<String, String> = c.prepare_cached("SELECT id, hash FROM doc_rows")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<KvResult<_>>()?;
    let mut keep: HashSet<String> = HashSet::new();
    let mut old: HashSet<String> = HashSet::new();
    let mut written = 0usize;
    let now = now_ms();
    let mut write_one = |id: String, b: Bytes| -> KvResult<()> {
        if !keep.insert(id.clone()) {
            return Err(kerr(format!("document row {id} appears twice")));
        }
        let h = sha_hex(&b);
        if existing.get(&id) == Some(&h) {
            return Ok(());
        }
        put_blob(c, &h, &b, threshold)?;
        c.prepare_cached("INSERT OR REPLACE INTO doc_rows (id, hash, size, updated_at) VALUES (?, ?, ?, ?)")?.execute(params![id, h, b.len() as i64, now])?;
        if let Some(o) = existing.get(&id) {
            old.insert(o.clone());
        }
        written += b.len();
        Ok(())
    };
    let root = split_into(full, &|_| true, &mut |id, b| {
        let b = b.ok_or_else(|| kerr("unencoded row"))?;
        write_one(id, b)
    })?;
    write_one(ROOT_ROW.into(), root)?;
    for (id, h) in &existing {
        if !keep.contains(id) {
            c.prepare_cached("DELETE FROM doc_rows WHERE id = ?")?.execute([id])?;
            old.insert(h.clone());
        }
    }
    gc_hashes(c, &old)?;
    bump_meta(c)?;
    Ok(written)
}

/// The document in legacy bytes `data` written into the rows (a hex save
/// folder or backup import, a restored legacy snapshot), REMOTE blocks
/// resolved from `remotes/<name>.local.bin` the way `migrate_remote_blocks`
/// does. As there, a block whose item is not there is left out with a
/// warning and the rest is kept: its data is nowhere else, and the old
/// format drops it the same way at its next load. (A hex import writes the
/// database after the other entries, so its own `remotes/*` are there.)
fn decode_stored(c: &Connection, data: &[u8]) -> KvResult<Value> {
    decode_stored_bytes(c, Bytes::copy_from_slice(data), false)
}

/// [`decode_stored`] of bytes the caller gives up (no copy: the decoded
/// strings point into them). `strict`: a missing REMOTE item is an error
/// (the migration: a folder is not moved with part of its document left
/// behind — it stays in the old format, which handles it at its load).
fn decode_stored_bytes(c: &Connection, data: Bytes, strict: bool) -> KvResult<Value> {
    let missing = std::cell::RefCell::new(Vec::<String>::new());
    let resolver = |name: &str, _ty: i32| {
        let got = raw::get(c, &format!("remotes/{name}.local.bin")).ok().flatten().map(Bytes::from);
        if got.is_none() {
            missing.borrow_mut().push(name.to_string());
        }
        got
    };
    let remote = crate::db::has_remote_blocks(&data);
    let opts = DecodeOptions { normalize: false, exact: true, resolve_remote: if remote { Some(&resolver) } else { None }, ..Default::default() };
    let v = risusave::decode_raw(&data, &opts).map_err(|e| kerr(format!("the database document does not decode: {}", e.0)))?;
    let missing = missing.into_inner();
    if !missing.is_empty() {
        let names = missing.iter().map(|n| format!("remotes/{n}.local.bin")).collect::<Vec<_>>().join(", ");
        if strict {
            return Err(kerr(format!("the database document refers to {names}, which is not there")));
        }
        log::warn!("[DocRows] The database document refers to {names}, which is not there: left out, the rest is kept (as the old format does).");
    }
    Ok(v)
}

// ── the store ───────────────────────────────────────────────────────────

pub struct RowsDoc {
    kv: Arc<Kv>,
    format: u32,
    generation: AtomicU64,
    verify: bool,
    /// Partial writes whose rebuilt document did not match (verify mode),
    /// this store only (shown by `/api/db/storage-format`).
    mismatches: AtomicU64,
}

impl RowsDoc {
    pub fn new(kv: Arc<Kv>, format: u32, verify: bool) -> RowsDoc {
        RowsDoc { kv, format, generation: AtomicU64::new(1), verify, mismatches: AtomicU64::new(0) }
    }

    fn bump(&self) {
        self.generation.fetch_add(1, Ordering::SeqCst);
    }

    fn meta(&self) -> KvResult<Option<serde_json::Value>> {
        let c = self.kv.lock();
        read_meta(&c)
    }

    fn has_doc(&self) -> KvResult<bool> {
        Ok(self.meta()?.map(|m| meta_has_doc(&m)).unwrap_or(false))
    }

    /// The document rebuilt from the live rows (None: there is none).
    pub fn compose_live(&self, normalize: bool, shape: Shape) -> KvResult<Option<Value>> {
        let c = self.kv.lock();
        if !read_meta(&c)?.map(|m| meta_has_doc(&m)).unwrap_or(false) {
            return Ok(None);
        }
        let src = RowSource::live(&c)?;
        compose(&c, &src, normalize, shape).map(Some)
    }

    fn snap_is_marker(c: &Connection, key: &str) -> KvResult<Option<bool>> {
        c.prepare_cached("SELECT value FROM kv WHERE key = ?")?
            .query_row([key], |r| Ok(matches!(r.get_ref(0)?, ValueRef::Blob(b) if b == SNAP_MARKER)))
            .optional()
    }

    fn write_split_in(&self, c: &Connection, split: &SplitDoc) -> KvResult<usize> {
        self.bump();
        ensure_tables(c)?;
        write_split(c, split, self.kv.threshold())
    }

    /// Status for `/api/db/storage-format`.
    pub fn status(&self) -> serde_json::Value {
        let c = self.kv.lock();
        let meta = read_meta(&c).ok().flatten().unwrap_or(serde_json::Value::Null);
        let (rows, bytes): (i64, i64) = c.query_row("SELECT COUNT(*), COALESCE(SUM(size), 0) FROM doc_rows", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap_or((0, 0));
        let snaps: i64 = c.query_row("SELECT COUNT(DISTINCT snap) FROM doc_snapshot_rows", [], |r| r.get(0)).unwrap_or(0);
        serde_json::json!({"meta": meta, "rows": rows, "rowBytes": bytes, "rowSnapshots": snaps, "verifyMismatches": self.mismatches.load(Ordering::Relaxed)})
    }
}

impl DocStore for RowsDoc {
    fn kind(&self) -> DocKind {
        DocKind::Rows(self.format)
    }
    fn kv(&self) -> &Kv {
        &self.kv
    }
    fn size(&self) -> KvResult<Option<i64>> {
        let c = self.kv.lock();
        if !read_meta(&c)?.map(|m| meta_has_doc(&m)).unwrap_or(false) {
            return Ok(None);
        }
        let n: i64 = c.prepare_cached("SELECT COALESCE(SUM(size), 0) FROM doc_rows")?.query_row([], |r| r.get(0))?;
        Ok(Some(n))
    }
    fn is_chunked(&self) -> KvResult<bool> {
        let c = self.kv.lock();
        let any = c.prepare_cached("SELECT 1 FROM doc_rows r JOIN doc_blobs b ON b.hash = r.hash WHERE b.data IS NULL LIMIT 1")?.query_row([], |_| Ok(())).optional()?.is_some();
        Ok(any)
    }
    fn fingerprint(&self) -> KvResult<Option<Vec<u8>>> {
        let Some(m) = self.meta()? else { return Ok(None) };
        if !meta_has_doc(&m) {
            return Ok(None);
        }
        let mut out = b"D".to_vec();
        out.extend_from_slice(m.get("content").and_then(|c| c.as_str()).unwrap_or("").as_bytes());
        Ok(Some(out))
    }
    fn updated_at(&self) -> KvResult<Option<i64>> {
        if !self.has_doc()? {
            return Ok(None);
        }
        self.kv.updated_at(DOC_META_KEY)
    }
    fn read_encoded(&self) -> KvResult<Option<Vec<u8>>> {
        let c = self.kv.lock();
        if !read_meta(&c)?.map(|m| meta_has_doc(&m)).unwrap_or(false) {
            return Ok(None);
        }
        let src = RowSource::live(&c)?;
        encode_rows(&c, &src).map(Some)
    }
    fn prepare(&self, full: &Value) -> PreparedDoc {
        PreparedDoc::from_split(split(full, &|_| true))
    }
    fn write(&self, doc: &PreparedDoc) -> KvResult<()> {
        let start = std::time::Instant::now();
        let mut entered = start;
        let mut prepared = start;
        self.kv.tx(|c| {
            entered = std::time::Instant::now();
            self.write_in(c, doc)?;
            prepared = std::time::Instant::now();
            Ok(())
        })?;
        log::debug!("[Persist] row transaction: wait {} ms, delta {} ms, commit {} ms",
            (entered - start).as_millis(), (prepared - entered).as_millis(), prepared.elapsed().as_millis());
        Ok(())
    }
    fn write_in(&self, c: &Connection, doc: &PreparedDoc) -> KvResult<()> {
        match doc.split() {
            Some(s) => self.write_split_in(c, s).map(|_| ()),
            None => {
                let v = decode_stored(c, doc.encoded())?;
                self.write_value_in(c, &v)
            }
        }
    }
    fn write_value_in(&self, c: &Connection, full: &Value) -> KvResult<()> {
        self.bump();
        ensure_tables(c)?;
        write_value_streaming(c, full, self.kv.threshold()).map(|_| ())
    }
    fn persist(&self, full: &Value, changes: &DocChanges) -> Result<usize, PersistError> {
        let t0 = std::time::Instant::now();
        let existing: HashSet<String> = {
            let c = self.kv.lock();
            let r: KvResult<HashSet<String>> = (|| c.prepare_cached("SELECT id FROM doc_rows")?.query_map([], |r| r.get(0))?.collect())();
            r.map_err(|error| PersistError { error, attempted_size: 0 })?
        };
        let wanted: HashSet<String> = changes.rows.iter().map(row_key).collect();
        let want = |id: &str| changes.everything || wanted.contains(id) || !existing.contains(id);
        let s = split(full, &want);
        let size = s.encoded_len();
        log::debug!("[Persist] split ({} of {} rows encoded, {size} bytes): {} ms", s.rows.iter().filter(|r| r.1.is_some()).count(), s.rows.len(), t0.elapsed().as_millis());
        let written = self.kv.tx(|c| self.write_split_in(c, &s)).map_err(|error| PersistError { error, attempted_size: size })?;
        log::debug!("[Persist] rows written: {written} bytes, {} ms", t0.elapsed().as_millis());
        if self.verify && !changes.everything {
            let same = self.compose_live(false, Shape::Full).ok().flatten().map(|v| risusave::encode_legacy(&v) == risusave::encode_legacy(full)).unwrap_or(false);
            if !same {
                self.mismatches.fetch_add(1, Ordering::SeqCst);
                log::error!("[DocRows] VERIFY MISMATCH after a partial write ({} changed rows given): rewriting every row", changes.rows.len());
                let all = split(full, &|_| true);
                self.kv.tx(|c| self.write_split_in(c, &all)).map_err(|error| PersistError { error, attempted_size: size })?;
            }
        }
        Ok(written)
    }
    fn snapshot_to_in(&self, c: &Connection, key: &str) -> KvResult<()> {
        if !read_meta(c)?.map(|m| meta_has_doc(&m)).unwrap_or(false) {
            return Ok(());
        }
        c.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key = ?")?.execute([key])?;
        c.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?.execute(params![key, SNAP_MARKER, now_ms()])?;
        c.prepare_cached("DELETE FROM doc_snapshot_rows WHERE snap = ?")?.execute([key])?;
        c.prepare_cached("INSERT INTO doc_snapshot_rows (snap, id, hash) SELECT ?, id, hash FROM doc_rows")?.execute([key])?;
        Ok(())
    }
    fn restore_from_in(&self, c: &Connection, key: &str) -> KvResult<()> {
        match Self::snap_is_marker(c, key)? {
            None => Ok(()),
            Some(true) => {
                self.bump();
                let src = RowSource::snapshot(c, key)?;
                if !src.map.contains_key(ROOT_ROW) {
                    return Err(kerr(format!("snapshot {key} has no document rows")));
                }
                let old: HashSet<String> = c.prepare_cached("SELECT hash FROM doc_rows")?.query_map([], |r| r.get(0))?.collect::<KvResult<_>>()?;
                c.execute("DELETE FROM doc_rows", [])?;
                let n = c.execute(
                    "INSERT INTO doc_rows (id, hash, size, updated_at) SELECT s.id, s.hash, b.size, ? FROM doc_snapshot_rows s JOIN doc_blobs b ON b.hash = s.hash WHERE s.snap = ?",
                    params![now_ms(), key],
                )?;
                if n != src.map.len() {
                    return Err(kerr(format!("snapshot {key}: {} of {} rows have their content", n, src.map.len())));
                }
                gc_hashes(c, &old)?;
                bump_meta(c)
            }
            Some(false) => {
                let Some(b) = raw::get(c, key)? else { return Ok(()) };
                let v = decode_stored(c, &b)?;
                self.write_split_in(c, &split(&v, &|_| true)).map(|_| ())
            }
        }
    }
    fn snapshot_cost(&self, key: &str) -> KvResult<i64> {
        let c = self.kv.lock();
        match Self::snap_is_marker(&c, key)? {
            None => Ok(0),
            Some(true) => c
                .prepare_cached(
                    "SELECT COALESCE(SUM(b.size), 0) FROM doc_blobs b WHERE b.hash IN (SELECT hash FROM doc_snapshot_rows WHERE snap = ?)
                       AND b.hash NOT IN (SELECT hash FROM doc_rows)",
                )?
                .query_row([key], |r| r.get(0)),
            Some(false) => {
                drop(c);
                self.kv.snapshot_cost(key, DB_BLOB_KEY)
            }
        }
    }
    fn snapshot_size(&self, key: &str) -> KvResult<Option<i64>> {
        let c = self.kv.lock();
        match Self::snap_is_marker(&c, key)? {
            None => Ok(None),
            Some(true) => c
                .prepare_cached("SELECT COALESCE(SUM(b.size), 0) FROM doc_snapshot_rows s JOIN doc_blobs b ON b.hash = s.hash WHERE s.snap = ?")?
                .query_row([key], |r| r.get(0))
                .map(Some),
            Some(false) => {
                drop(c);
                self.kv.size(key)
            }
        }
    }
    fn read_snapshot_encoded(&self, key: &str) -> KvResult<Option<Vec<u8>>> {
        let c = self.kv.lock();
        match Self::snap_is_marker(&c, key)? {
            Some(true) => {
                let src = RowSource::snapshot(&c, key)?;
                encode_rows(&c, &src).map(Some)
            }
            _ => raw::get(&c, key),
        }
    }
    fn gc(&self) -> KvResult<()> {
        self.kv.tx(|c| gc_all(c).map(|_| ()))
    }
    fn verifies_writes(&self) -> bool { self.verify }
    fn generation(&self) -> u64 {
        self.generation.load(Ordering::SeqCst)
    }
    fn load_full_value(&self, normalize: bool) -> KvResult<Option<Value>> {
        self.compose_live(normalize, Shape::Full)
    }
    fn load_view_value(&self) -> KvResult<Option<Value>> {
        self.compose_live(true, Shape::View)
    }
    fn status(&self) -> serde_json::Value {
        RowsDoc::status(self)
    }
}

// ── migration (legacy → rows) and revert (rows → legacy) ────────────────

/// Points a migration / revert can be stopped at (tests; `RISUPOST_DOC_FAILPOINT`).
pub const FAILPOINTS: &[&str] = &[
    "migrate:after-meta",
    "migrate:mid-rows",
    "migrate:in-rows-tx",
    "migrate:after-rows",
    "migrate:before-commit",
    "migrate:after-commit",
    "revert:mid-snapshots",
    "revert:after-db",
    "revert:in-final-tx",
];

/// How a failpoint stops the work.
#[derive(Clone, Debug, PartialEq)]
pub enum FailMode {
    /// The process dies there (power cut): nothing after it runs, no clean-up.
    Abort,
    /// Unit tests: return as if the process had died (no clean-up runs).
    Die,
    /// An ordinary error at that point (the clean-up path runs).
    Error,
}

#[derive(Clone, Debug, Default)]
pub struct Failpoint {
    pub name: Option<String>,
    pub mode: Option<FailMode>,
    /// Test hook: the free memory the migration's memory check sees
    /// (`RISUPOST_DOC_MEM_AVAILABLE`); None = ask the system.
    pub mem_available: Option<u64>,
}

enum Stop {
    Died,
    Failed(String),
}

impl Failpoint {
    fn hit(&self, name: &str) -> Result<(), Stop> {
        if self.name.as_deref() != Some(name) {
            return Ok(());
        }
        match self.mode.clone().unwrap_or(FailMode::Abort) {
            FailMode::Abort => {
                log::error!("[DocRows] failpoint {name}: aborting the process");
                std::process::abort();
            }
            FailMode::Die => Err(Stop::Died),
            FailMode::Error => Err(Stop::Failed(format!("failpoint {name}"))),
        }
    }
}

/// Outcome of [`migrate`].
#[derive(Debug, PartialEq)]
pub enum Migrated {
    /// The folder is in the row format now.
    Done,
    /// Nothing to do / skipped; the folder stays legacy. The note's text is
    /// the reason only (the start adds "migration skipped: ").
    Skipped(StartNote),
    /// Failed; rows removed, legacy kept (reason).
    Failed(String),
    /// A failpoint in `Die` mode stopped it (tests).
    Died,
}

/// What a start did about the storage format, for `/api/db/storage-format`:
/// the sentence people read (`startNote`, unchanged wording), a code for
/// the page (`startNoteCode`, one of [`note_code`]) and its numbers
/// (`startNoteData`: sizes in bytes; null when there are none).
#[derive(Clone, Debug, PartialEq)]
pub struct StartNote {
    pub text: String,
    pub code: &'static str,
    pub data: serde_json::Value,
}

impl StartNote {
    pub fn new(text: impl Into<String>, code: &'static str) -> StartNote {
        StartNote { text: text.into(), code, data: serde_json::Value::Null }
    }
    pub fn with(text: impl Into<String>, code: &'static str, data: serde_json::Value) -> StartNote {
        StartNote { text: text.into(), code, data }
    }
}

/// `startNoteCode` values, the kinds of the page's `classifyStartNote`
/// (src/ts/storage/storageFormat.ts `StartNoteKind`).
pub mod note_code {
    /// "migrated": the folder moved to the row format at this start.
    pub const MIGRATED: &str = "migrated";
    /// "an unfinished migration was discarded" (and nothing else happened after).
    pub const DISCARDED_UNFINISHED: &str = "discardedUnfinished";
    /// "migration not retried (failed too often)"; data `{tries, max}`.
    pub const GAVE_UP: &str = "gaveUp";
    /// "migration skipped: not enough free memory …" or "… the free memory is
    /// not known here …"; data `{freeBytes, needBytes, docBytes, limitBytes}`
    /// (free/need null when the free memory is not known, limit null otherwise).
    pub const SKIPPED_MEMORY: &str = "skippedMemory";
    /// "migration skipped: not enough free space …"; data `{freeBytes, needBytes, docBytes}`.
    pub const SKIPPED_SPACE: &str = "skippedSpace";
    /// "migration skipped: database.bin still has REMOTE blocks …".
    pub const SKIPPED_OLD_DATA: &str = "skippedOldData";
    /// "migration failed: …" or "migration stopped at a failpoint"; data
    /// `{tries, max}` (tries on record, this attempt included).
    pub const FAILED: &str = "failed";
    /// "row format without its rows" (the folder is locked).
    pub const ROWS_MISSING: &str = "rowsMissing";
}

fn attempt_record(kv: &Kv) -> serde_json::Map<String, serde_json::Value> {
    kv.get(ATTEMPTS_KEY).ok().flatten().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()).and_then(|v| v.as_object().cloned()).unwrap_or_default()
}

/// Written before a migration starts (review item 3): the attempt counts
/// even when the process does not survive it (OOM, power) and no failure
/// path runs. A migration that commits removes the record in its commit.
fn record_start(kv: &Kv) -> KvResult<u64> {
    let mut rec = attempt_record(kv);
    let tries = rec.get("tries").and_then(|t| t.as_u64()).unwrap_or(0) + 1;
    rec.insert("tries".into(), tries.into());
    rec.insert("startedAt".into(), now_ms().into());
    kv.set(ATTEMPTS_KEY, &serde_json::to_vec(&rec).unwrap_or_default())?;
    Ok(tries)
}

/// The failure of the attempt [`record_start`] counted (not counted again).
fn record_failure(kv: &Kv, error: &str) {
    let mut rec = attempt_record(kv);
    if rec.get("tries").and_then(|t| t.as_u64()).is_none() {
        rec.insert("tries".into(), 1.into());
    }
    rec.insert("failedAt".into(), now_ms().into());
    rec.insert("error".into(), error.into());
    let _ = kv.set(ATTEMPTS_KEY, &serde_json::to_vec(&rec).unwrap_or_default());
}

/// Failed or interrupted migration attempts on record.
pub fn tries(kv: &Kv) -> u64 {
    kv.get(ATTEMPTS_KEY).ok().flatten().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok()).and_then(|v| v.get("tries").and_then(|t| t.as_u64())).unwrap_or(0)
}

fn disk_free_for(kv: &Kv) -> Option<u64> {
    let p = kv.path();
    if p.as_os_str() == ":memory:" {
        return None;
    }
    crate::backup::disk_free(p.parent()?)
}

/// Bytes the document takes once decoded, estimated from its stored form
/// without decoding it: the plain container as is, gzip payloads by their
/// size trailer, other compressed payloads × 8 (conservative).
pub fn decoded_size_estimate(stored: &[u8]) -> u64 {
    let gzip_size = |d: &[u8]| -> Option<u64> {
        (d.len() >= 18 && d[0] == 0x1f && d[1] == 0x8b).then(|| u32::from_le_bytes([d[d.len() - 4], d[d.len() - 3], d[d.len() - 2], d[d.len() - 1]]) as u64)
    };
    let n = stored.len() as u64;
    if stored.len() >= 11 && stored[..10] == risusave::MAGIC[..10] {
        return match stored[10] {
            7 => n,
            _ => gzip_size(&stored[11..]).filter(|s| *s >= n).unwrap_or(n * 8),
        };
    }
    if stored.starts_with(b"RISUSAVE\0") {
        let mut off = 9usize;
        let mut total = 0u64;
        while off + 3 <= stored.len() {
            let compressed = stored[off + 1] == 1;
            let name_end = off + 3 + stored[off + 2] as usize;
            if name_end + 4 > stored.len() {
                break;
            }
            let len = u32::from_le_bytes([stored[name_end], stored[name_end + 1], stored[name_end + 2], stored[name_end + 3]]) as usize;
            let start = name_end + 4;
            let end = (start + len).min(stored.len());
            let body = &stored[start..end];
            total += if compressed { gzip_size(body).filter(|s| *s >= body.len() as u64).unwrap_or(body.len() as u64 * 8) } else { body.len() as u64 };
            off = start + len;
        }
        return total.max(n);
    }
    n
}

/// Free memory as the system reports it (None: not known here).
pub fn mem_available() -> Option<u64> {
    #[cfg(any(target_os = "linux", target_os = "android"))]
    {
        let t = std::fs::read_to_string("/proc/meminfo").ok()?;
        let line = t.lines().find(|l| l.starts_with("MemAvailable:"))?;
        let kb: u64 = line.split_whitespace().nth(1)?.parse().ok()?;
        Some(kb * 1024)
    }
    #[cfg(windows)]
    {
        // GlobalMemoryStatusEx (kernel32, always linked): no new dependency.
        #[repr(C)]
        struct MemoryStatusEx {
            length: u32,
            memory_load: u32,
            total_phys: u64,
            avail_phys: u64,
            total_page_file: u64,
            avail_page_file: u64,
            total_virtual: u64,
            avail_virtual: u64,
            avail_extended_virtual: u64,
        }
        #[link(name = "kernel32")]
        extern "system" {
            fn GlobalMemoryStatusEx(buf: *mut MemoryStatusEx) -> i32;
        }
        let mut m = MemoryStatusEx { length: std::mem::size_of::<MemoryStatusEx>() as u32, memory_load: 0, total_phys: 0, avail_phys: 0, total_page_file: 0, avail_page_file: 0, total_virtual: 0, avail_virtual: 0, avail_extended_virtual: 0 };
        // SAFETY: `m` is a properly sized MEMORYSTATUSEX with dwLength set.
        let ok = unsafe { GlobalMemoryStatusEx(&mut m) };
        (ok != 0).then_some(m.avail_phys)
    }
    #[cfg(not(any(target_os = "linux", target_os = "android", windows)))]
    {
        None
    }
}

/// Why a migration of `stored` should not be tried now for lack of memory
/// (None: go ahead; the note's text is the reason only). `available`: the
/// free memory (None: not known).
pub fn memory_shortfall(stored: &[u8], available: Option<u64>) -> Option<StartNote> {
    let size = decoded_size_estimate(stored);
    let need = size.saturating_mul(MIGRATE_MEM_FACTOR).saturating_add(MIGRATE_MEM_BASE);
    let mb = |b: u64| b >> 20;
    match available {
        Some(free) if free < need => Some(StartNote::with(
            format!("not enough free memory ({} MB free, about {} MB needed for a {} MB document)", mb(free), mb(need), mb(size)),
            note_code::SKIPPED_MEMORY,
            serde_json::json!({"freeBytes": free, "needBytes": need, "docBytes": size, "limitBytes": null}),
        )),
        Some(_) => None,
        None if size > MIGRATE_MAX_DOC_UNKNOWN_MEMORY => Some(StartNote::with(
            format!("the free memory is not known here and the document ({} MB) is over the {} MB limit for that case", mb(size), mb(MIGRATE_MAX_DOC_UNKNOWN_MEMORY)),
            note_code::SKIPPED_MEMORY,
            serde_json::json!({"freeBytes": null, "needBytes": null, "docBytes": size, "limitBytes": MIGRATE_MAX_DOC_UNKNOWN_MEMORY}),
        )),
        None => None,
    }
}

/// Removes the rows and the marker of a migration that did not finish
/// (contract: `doc/meta` goes with the `doc/*` rows; the old document was
/// never touched).
pub fn discard_migration(kv: &Kv) -> KvResult<()> {
    kv.tx(|c| {
        clear_tables(c)?;
        raw::del(c, DOC_META_KEY)
    })
}

/// Legacy → rows (design §5-4 (2), 0.8.6 contract). The folder must be
/// legacy (no marker) when this is called; at start, nothing else runs.
pub fn migrate(kv: &Arc<Kv>, fp: &Failpoint) -> Migrated {
    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| migrate_inner(kv, fp)));
    let failed = |msg: String| {
        log::error!("[DocRows] Migration to the row format failed; staying on database.bin: {msg}");
        if let Err(e) = discard_migration(kv) {
            log::error!("[DocRows] Removing the rows of the failed migration failed too: {e}");
            // 0.8.6 contract 4: the marker goes even then (the rows left
            // behind are removed at the next start, a marker-less leftover).
            if let Err(e) = kv.tx(|c| raw::del(c, DOC_META_KEY)) {
                log::error!("[DocRows] Removing doc/meta failed as well: {e}");
            }
        }
        record_failure(kv, &msg);
        Migrated::Failed(msg)
    };
    match r {
        Ok(Ok(m)) => m,
        Ok(Err(Stop::Died)) => Migrated::Died,
        Ok(Err(Stop::Failed(msg))) => failed(msg),
        Err(p) => failed(format!("panic: {}", p.downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| p.downcast_ref::<String>().cloned()).unwrap_or_default())),
    }
}

fn migrate_inner(kv: &Arc<Kv>, fp: &Failpoint) -> Result<Migrated, Stop> {
    let e = |e: rusqlite::Error| Stop::Failed(e.to_string());
    let t0 = std::time::Instant::now();
    let now = now_ms();
    let Some(stored) = kv.get(DB_BLOB_KEY).map_err(e)? else {
        // A new folder: an empty row store (no document yet).
        kv.tx(|c| {
            ensure_tables(c)?;
            clear_tables(c)?;
            write_meta(c, &serde_json::json!({"format": FORMAT, "state": "active", "rev": 0, "doc": false, "migratedFrom": "new", "migratedAt": now}))
        })
        .map_err(e)?;
        log::info!("[DocRows] New data folder: using the row format.");
        return Ok(Migrated::Done);
    };
    if crate::db::has_remote_blocks(&stored) && !kv.get(crate::db::REMOTE_MIGRATION_MARKER).map_err(e)?.map(|v| !v.is_empty()).unwrap_or(false) {
        return Ok(Migrated::Skipped(StartNote::new("database.bin still has REMOTE blocks; the legacy load converts them first", note_code::SKIPPED_OLD_DATA)));
    }
    if let Some(free) = disk_free_for(kv) {
        let need = stored.len() as u64 * 2 + (64 << 20);
        if free < need {
            return Ok(Migrated::Skipped(StartNote::with(
                format!("not enough free space ({free} bytes free, {need} needed)"),
                note_code::SKIPPED_SPACE,
                serde_json::json!({"freeBytes": free, "needBytes": need, "docBytes": stored.len() as u64}),
            )));
        }
    }
    // Not enough memory for it: legacy as before, not counted as an attempt.
    if let Some(why) = memory_shortfall(&stored, fp.mem_available.or_else(mem_available)) {
        return Ok(Migrated::Skipped(why));
    }
    // The attempt is on record before anything can kill the process.
    let n = record_start(kv).map_err(e)?;
    log::info!("[DocRows] Moving the database to the row format (attempt {n} of {MAX_TRIES}).");
    // Memory (review of S2-S4, item 10): at no point are two whole
    // documents or a whole encoding held at once. The stored bytes are
    // decoded in place (the document's strings point into them) and read
    // again later for the independent check; the rows are written in
    // batches as the split makes them; documents are compared by the
    // SHA-256 of their legacy encoding, one at a time, the rebuilt one
    // streamed from the rows a character at a time.
    let stored_len = stored.len();
    let stored_magic = stored.starts_with(&risusave::MAGIC);
    let original = {
        let c = kv.lock();
        decode_stored_bytes(&c, Bytes::from(stored), true).map_err(e)?
    };
    // 1. The marker first (contract 1): from here a stop leaves "migrating".
    kv.tx(|c| {
        ensure_tables(c)?;
        clear_tables(c)?;
        write_meta(c, &serde_json::json!({"format": FORMAT, "state": "migrating", "rev": 0, "doc": false, "startedAt": now}))
    })
    .map_err(e)?;
    fp.hit("migrate:after-meta")?;
    // 2. The rows, in batches, written while the split goes on.
    let threshold = kv.threshold();
    let mut batch: Vec<(String, Bytes)> = Vec::new();
    let mut batch_bytes = 0usize;
    let mut batch_no = 0usize;
    let mut rows_total = 0usize;
    let mut stop: Option<Stop> = None;
    let mut write_batch = |batch: &mut Vec<(String, Bytes)>, stop: &mut Option<Stop>| -> KvResult<()> {
        if batch.is_empty() {
            return Ok(());
        }
        let mut stop_in_tx = None;
        let r = kv.tx(|c| {
            let now = now_ms();
            for (id, b) in batch.iter() {
                let h = sha_hex(b);
                put_blob(c, &h, b, threshold)?;
                c.prepare_cached("INSERT OR REPLACE INTO doc_rows (id, hash, size, updated_at) VALUES (?, ?, ?, ?)")?.execute(params![id, h, b.len() as i64, now])?;
            }
            if let Err(s) = fp.hit("migrate:in-rows-tx") {
                stop_in_tx = Some(s);
                return Err(kerr("failpoint inside the row transaction"));
            }
            Ok(())
        });
        if let Some(s) = stop_in_tx {
            *stop = Some(s);
            return Err(kerr("stopped"));
        }
        r?;
        batch.clear();
        batch_no += 1;
        if batch_no == 1 {
            if let Err(s) = fp.hit("migrate:mid-rows") {
                *stop = Some(s);
                return Err(kerr("stopped"));
            }
        }
        Ok(())
    };
    let written = (|| -> KvResult<()> {
        let root = split_into(&original, &|_| true, &mut |id, b| {
            let b = b.ok_or_else(|| kerr("unencoded row in a migration"))?;
            rows_total += 1;
            batch_bytes += b.len();
            batch.push((id, b));
            if batch.len() >= BATCH_ROWS || batch_bytes >= BATCH_BYTES {
                batch_bytes = 0;
                write_batch(&mut batch, &mut stop)?;
            }
            Ok(())
        })?;
        batch.push((ROOT_ROW.into(), root));
        rows_total += 1;
        write_batch(&mut batch, &mut stop)
    })();
    if let Some(s) = stop {
        return Err(s);
    }
    written.map_err(e)?;
    drop(batch);
    fp.hit("migrate:after-rows")?;
    // 3. Check: the document, the normalized load and the view rebuilt from
    //    the rows equal those of the stored bytes. One document in memory
    //    at a time; each is reduced to its digest and dropped.
    let want_full = risusave::legacy_digest(&original);
    drop(original);
    let c = kv.lock();
    let src = RowSource::live(&c).map_err(e)?;
    {
        // Streamed from the rows, one character at a time.
        let mut d = risusave::Digester::default();
        pack_full(&c, &src, &mut d).map_err(e)?;
        if d.finish() != want_full {
            return Err(Stop::Failed("the document rebuilt from the rows differs from database.bin".into()));
        }
    }
    // What the legacy load decodes, decoded here on its own from the stored
    // bytes (the loader's path: not exact, normalized, REMOTE items
    // resolved) — not from `original`, so a fault of the exact decode that
    // `split` starts from shows up (review item 6). One value is not
    // comparable: a block-format save without presets gets a preset with a
    // random id at every decode; that id is taken over from the rows.
    let (norm_digest, first_preset_id) = {
        let norm = compose(&c, &src, true, Shape::Full).map_err(e)?;
        let id = norm.get("botPresets").as_arr().and_then(|a| a.first()).map(|p| p.get("id").clone());
        (risusave::legacy_digest(&norm), id)
    };
    let basis = Bytes::from(raw::get(&c, DB_BLOB_KEY).map_err(e)?.ok_or_else(|| Stop::Failed("database.bin went away during the migration".into()))?);
    if basis.len() != stored_len || basis.starts_with(&risusave::MAGIC) != stored_magic {
        return Err(Stop::Failed("database.bin changed during the migration".into()));
    }
    {
        let resolver = |name: &str, _ty: i32| raw::get(&c, &format!("remotes/{name}.local.bin")).ok().flatten().map(Bytes::from);
        let remote = crate::db::has_remote_blocks(&basis);
        let mut want = risusave::decode_raw(&basis, &DecodeOptions { normalize: true, resolve_remote: if remote { Some(&resolver) } else { None }, ..Default::default() }).map_err(|x| Stop::Failed(x.0))?;
        if basis.starts_with(b"RISUSAVE\0") {
            let without_id = |p: &Value| {
                let mut p = p.clone();
                p.set("id", Value::from(""));
                risusave::encode_legacy(&p)
            };
            let template = without_id(&risusave::preset_template());
            if let (Some(id), Some(list)) = (first_preset_id, want.obj_mut().and_then(|o| o.get_mut("botPresets")).and_then(|v| v.arr_mut())) {
                if list.len() == 1 && without_id(&list[0]) == template {
                    list[0].set("id", id);
                }
            }
        }
        if risusave::legacy_digest(&want) != norm_digest {
            return Err(Stop::Failed("the loaded document rebuilt from the rows differs from database.bin's".into()));
        }
    }
    if let Some(view) = risusave::decode_view_raw(&basis) {
        drop(basis);
        let rv = compose(&c, &src, true, Shape::View).map_err(e)?;
        if risusave::legacy_digest(&rv) != risusave::legacy_digest(&view) {
            return Err(Stop::Failed("the view rebuilt from the rows differs from database.bin's".into()));
        }
    }
    drop(c);
    fp.hit("migrate:before-commit")?;
    // 4. Commit in one transaction: active + database.bin renamed (contract 2).
    kv.tx(|c| {
        write_meta(c, &serde_json::json!({"format": FORMAT, "state": "active", "rev": 0, "doc": true, "migratedFrom": "legacy", "migratedAt": now_ms()}))?;
        bump_meta(c)?;
        raw::copy_value(c, DB_BLOB_KEY, LEGACY_KEPT_KEY)?;
        raw::del(c, DB_BLOB_KEY)?;
        raw::del(c, ATTEMPTS_KEY)
    })
    .map_err(e)?;
    fp.hit("migrate:after-commit")?;
    log::info!("[DocRows] Moved the database to the row format: {rows_total} rows, {} ms. The old document is kept as {LEGACY_KEPT_KEY}.", t0.elapsed().as_millis());
    Ok(Migrated::Done)
}

/// Rows → legacy (0.8.6 contract 3): every row snapshot written back as a
/// legacy snapshot value, then `database/database.bin`, then — last
/// transaction — the rows and `doc/meta` removed and the setting set to
/// `legacy`. Call it holding the storage queue, nothing pending.
pub fn revert(kv: &Arc<Kv>, fp: &Failpoint) -> Result<Vec<String>, String> {
    let e = |e: rusqlite::Error| e.to_string();
    let stop = |s: Stop| match s {
        Stop::Died => "died at a failpoint".to_string(),
        Stop::Failed(m) => m,
    };
    // Memory: no document is built whole. Each legacy encoding is written
    // straight from the rows one character at a time (`encode_rows`), so a
    // step holds one encoding plus one character. The live document is
    // encoded here only into a byte count (it must be readable, and the
    // disk check needs its size), and for real after the snapshots.
    let t0 = std::time::Instant::now();
    let lap = |what: &str| log::debug!("[DocRows] revert: {what}: {} ms", t0.elapsed().as_millis());
    let (has_doc, one, snaps) = {
        let c = kv.lock();
        let m = read_meta(&c).map_err(e)?.ok_or("this folder is not in the row format")?;
        if m.get("state").and_then(|s| s.as_str()) != Some("active") {
            return Err("this folder is not in the row format".into());
        }
        let has_doc = meta_has_doc(&m);
        let one = if has_doc {
            let mut n = risusave::CountOut::default();
            pack_full(&c, &RowSource::live(&c).map_err(e)?, &mut n).map_err(e)?;
            n.0
        } else {
            0
        };
        lap("live document counted");
        let snaps = snapshot_marker_keys(&c).map_err(e)?;
        lap("row snapshots listed");
        (has_doc, one, snaps)
    };
    if let Some(free) = disk_free_for(kv) {
        let need = one * (1 + snaps.len() as u64) + (64 << 20);
        if free < need {
            return Err(format!("not enough free space to write the old format back ({free} bytes free, about {need} needed)"));
        }
    }
    let threshold = kv.threshold();
    let mut skipped = Vec::new();
    for (n, key) in snaps.iter().enumerate() {
        let doc = {
            let c = kv.lock();
            RowSource::snapshot(&c, key).and_then(|src| encode_rows(&c, &src))
        };
        let b = match doc {
            Ok(d) => d,
            Err(err) => {
                // One damaged snapshot does not keep the document in a
                // format the user wants to leave (review item 7). Its
                // marker cannot stay either (0.8.x would read the marker
                // bytes as a document): it goes, and is named in the result.
                log::error!("[DocRows] Snapshot {key} could not be rebuilt ({err}); it is left out of the old format and removed.");
                kv.tx(|c| {
                    raw::del(c, key)?;
                    c.prepare_cached("DELETE FROM doc_snapshot_rows WHERE snap = ?")?.execute([key])?;
                    Ok(())
                })
                .map_err(e)?;
                skipped.push(key.clone());
                continue;
            }
        };
        kv.tx(|c| {
            raw::set_chunked(c, key, &b, threshold)?;
            c.prepare_cached("DELETE FROM doc_snapshot_rows WHERE snap = ?")?.execute([key])?;
            Ok(())
        })
        .map_err(e)?;
        lap(&format!("snapshot {key} written back"));
        if n == 0 {
            fp.hit("revert:mid-snapshots").map_err(stop)?;
        }
    }
    // database.bin first (contract 3) …
    if has_doc {
        let b = {
            let c = kv.lock();
            encode_rows(&c, &RowSource::live(&c).map_err(e)?).map_err(e)?
        };
        kv.tx(|c| raw::set(c, DB_BLOB_KEY, &b, threshold)).map_err(e)?;
        lap("database.bin written");
    }
    fp.hit("revert:after-db").map_err(stop)?;
    // … the marker last, with the rows.
    let mut stop_in_tx = None;
    // The copy of the document kept at the migration goes too: database.bin,
    // written above, is the data now (and newer); the legacy snapshots stay.
    let r = kv.tx(|c| {
        clear_tables(c)?;
        raw::del(c, DOC_META_KEY)?;
        raw::set(c, SETTING_KEY, b"legacy", threshold)?;
        raw::del(c, ATTEMPTS_KEY)?;
        raw::del(c, LEGACY_KEPT_KEY)?;
        if let Err(s) = fp.hit("revert:in-final-tx") {
            stop_in_tx = Some(s);
            return Err(kerr("failpoint inside the final transaction"));
        }
        Ok(())
    });
    if let Some(s) = stop_in_tx {
        return Err(stop(s));
    }
    r.map_err(e)?;
    lap("rows removed");
    let _ = kv.gc_chunks();
    lap("unused chunks removed");
    log::info!("[DocRows] The database is back in the old format (database/database.bin); {} snapshot(s) written back.", snaps.len() - skipped.len());
    if !skipped.is_empty() {
        log::warn!("[DocRows] Snapshots left out (damaged): {}", skipped.join(", "));
    }
    Ok(skipped)
}

/// Keys whose kv value is a row-snapshot marker ([`SNAP_MARKER`]), sorted.
/// Not a scan comparing every kv value: SQLite reads a value whole to
/// compare it, so that read every asset (minutes on a folder with GBs of
/// them). Instead: the keys the row snapshots name, and the key ranges
/// snapshots are taken under (`database/`: rotation and the sync undo;
/// `migration-backup/`), a marker there without its rows included — each
/// checked by its length first, then its bytes.
fn snapshot_marker_keys(c: &Connection) -> KvResult<Vec<String>> {
    let mut keys: std::collections::BTreeSet<String> = std::collections::BTreeSet::new();
    if tables_exist(c)? {
        keys.extend(c.prepare("SELECT DISTINCT snap FROM doc_snapshot_rows")?.query_map([], |r| r.get::<_, String>(0))?.collect::<KvResult<Vec<_>>>()?);
    }
    for prefix in ["database/", "migration-backup/"] {
        keys.extend(raw::list(c, prefix)?);
    }
    let mut out = Vec::new();
    let mut len = c.prepare("SELECT length(value) FROM kv WHERE key = ?")?;
    for k in keys {
        let n: Option<i64> = len.query_row([&k], |r| r.get(0)).optional()?;
        if n == Some(SNAP_MARKER.len() as i64) && RowsDoc::snap_is_marker(c, &k)? == Some(true) {
            out.push(k);
        }
    }
    Ok(out)
}

/// Whether this start should move a legacy folder to rows: the environment
/// (`RISUPOST_DOC_FORMAT`), else the kv setting, else yes — the row format
/// is the default from 0.9.0 (a revert, or the setting API, stores
/// `legacy`, which keeps a folder in the old format).
pub fn wanted(env: Option<&str>, kv: &Kv) -> bool {
    match format_name(env) {
        Some(f) => f == "rows",
        None => setting(kv) != Some("legacy"),
    }
}

/// A format value (environment or setting) as [`wanted`] reads it: "rows",
/// any other non-empty value "legacy", empty or missing None.
pub fn format_name(v: Option<&str>) -> Option<&'static str> {
    let v = v.map(str::trim).filter(|v| !v.is_empty())?;
    Some(if v.eq_ignore_ascii_case("rows") { "rows" } else { "legacy" })
}

/// The stored format setting (`config/doc-format`) as it is now.
pub fn setting(kv: &Kv) -> Option<&'static str> {
    format_name(kv.get(SETTING_KEY).ok().flatten().map(|b| String::from_utf8_lossy(&b).into_owned()).as_deref())
}

/// Keys of the database storage itself (not imported, written or removed
/// through the generic file API).
pub fn is_internal_key(key: &str) -> bool {
    key.starts_with("doc/") || key == SETTING_KEY || key == ATTEMPTS_KEY || key == LEGACY_KEPT_KEY
}

/// Forgets the failed / interrupted migration attempts.
pub fn reset_attempts(kv: &Kv) -> KvResult<()> {
    kv.del(ATTEMPTS_KEY)
}

/// Migration attempts left (a failed one is retried at the next start, up to [`MAX_TRIES`]).
pub fn may_try(kv: &Kv) -> bool {
    tries(kv) < MAX_TRIES
}

#[cfg(test)]
#[path = "doc_rows_tests.rs"]
mod tests;
