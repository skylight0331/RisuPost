//! Backup `.bin` files (server.cjs 2747-3380, 5530-5815, 6074-6350):
//! frame codec, streaming export plan, streaming import engine.
//!
//! Frame: `[u32le name length][name UTF-8][u32le data length][data]`, no file
//! header, `database.risudat` last. Entry order does not affect an import
//! (see PORTING.md "백업 순서"), so the export sorts by plain byte order of
//! the sort keys instead of `localeCompare` (no ICU).

use crate::db::{DbCtx, DbState};
use crate::jsjson;
use crate::doc_store::{DocStore, PreparedDoc};
use crate::kv::{raw, Kv, DB_BLOB_KEY};
use crate::plugin_storage;
use crate::risusave::{self, DecodeOptions};
use crate::value::{Obj, Value};
use bytes::{Buf, Bytes, BytesMut};
use std::collections::{HashMap, HashSet};
use std::io::Write;
use std::path::{Path, PathBuf};

pub const ENTRY_NAME_MAX_BYTES: usize = 1024;
pub const DISK_HEADROOM: u64 = 2;
/// Entries above this size (and `database.risudat` regardless of size) are
/// streamed chunk-by-chunk straight to disk / SQLite so peak RAM stays O(1)
/// even on 10+ GB `.bin` backups.
pub const STREAM_SPILL_BYTES: u64 = 8 * 1024 * 1024;

/// Required free disk space before importing a `.bin` archive of `archive_bytes`.
/// Periodic PASSIVE WAL checkpoints and disk-spooled `database.risudat` cleanup
/// keep peak disk growth well below 2x for multi-GB archives (~1.17x + 256 MiB,
/// capped at 2x for small archives).
pub fn required_import_disk_bytes(archive_bytes: u64) -> u64 {
    if archive_bytes == 0 {
        return 0;
    }
    let scaled = archive_bytes
        .saturating_add(archive_bytes / 6)
        .saturating_add(256 * 1024 * 1024);
    scaled.min(archive_bytes.saturating_mul(DISK_HEADROOM))
}

pub fn try_entry_header(name: &str, len: u64) -> Result<Vec<u8>, String> {
    if name.len() > u32::MAX as usize {
        return Err(format!("Backup entry name exceeds 4 GiB limit: {}", name.len()));
    }
    if len > u32::MAX as u64 {
        return Err(format!("Backup entry '{name}' ({len} bytes) exceeds 4 GiB `.bin` frame limit"));
    }
    let mut h = Vec::with_capacity(8 + name.len());
    h.extend_from_slice(&(name.len() as u32).to_le_bytes());
    h.extend_from_slice(name.as_bytes());
    h.extend_from_slice(&(len as u32).to_le_bytes());
    Ok(h)
}

pub fn entry_header(name: &str, len: usize) -> Vec<u8> {
    try_entry_header(name, len as u64).unwrap_or_else(|e| panic!("{e}"))
}

pub fn encode_entry(name: &str, data: &[u8]) -> Vec<u8> {
    let mut v = entry_header(name, data.len());
    v.extend_from_slice(data);
    v
}

/// Free bytes on the volume holding `path` (statfs bavail*bsize). None = unknown.
pub fn disk_free(path: &Path) -> Option<u64> {
    fs4::available_space(path).ok()
}

/// Incremental frame parser (`parseBackupChunk` with the deferred concat).
#[derive(Default)]
pub struct FrameParser {
    buf: BytesMut,
}

impl FrameParser {
    pub fn push(&mut self, chunk: &[u8]) {
        self.buf.extend_from_slice(chunk);
    }
    /// Next complete entry, if buffered.
    pub fn next_entry(&mut self) -> Option<(String, Bytes)> {
        if self.buf.len() < 4 {
            return None;
        }
        let nl = u32::from_le_bytes(self.buf[0..4].try_into().unwrap()) as usize;
        if self.buf.len() < 4 + nl + 4 {
            return None;
        }
        let dl = u32::from_le_bytes(self.buf[4 + nl..8 + nl].try_into().unwrap()) as usize;
        if self.buf.len() < 8 + nl + dl {
            // reserve once so a large entry does not regrow on every chunk
            self.buf.reserve(8 + nl + dl - self.buf.len());
            return None;
        }
        self.buf.advance(4);
        let name = String::from_utf8_lossy(&self.buf.split_to(nl)).into_owned();
        self.buf.advance(4);
        let data = self.buf.split_to(dl).freeze();
        Some((name, data))
    }
    pub fn remaining(&self) -> usize {
        self.buf.len()
    }
}

/// Output event of [`StreamFrameParser`].
#[derive(Debug)]
pub enum StreamEvent {
    Small { name: String, data: Bytes },
    LargeStart { name: String, total_len: u64 },
    LargeChunk(Bytes),
    LargeEnd,
}

enum StreamState {
    NameLen { buf: [u8; 4], filled: usize },
    Name { buf: Vec<u8>, len: usize },
    DataLen { name: String, buf: [u8; 4], filled: usize },
    SmallData { name: String, buf: Vec<u8>, len: usize },
    LargeData { remaining: u64 },
}

/// Fail-fast, O(1)-RAM streaming parser for `.bin` backup archives.
///
/// Validates `name_len` (1..=1024) on the very first 4 bytes of every frame so
/// corrupt/misaligned/non-`.bin` files fail immediately instead of buffering
/// gigabytes into memory. Entries larger than `spill_bytes` (and
/// `database.risudat`) are streamed in slices without ever assembling a giant
/// contiguous buffer in RAM.
pub struct StreamFrameParser {
    state: StreamState,
    spill_bytes: u64,
}

impl Default for StreamFrameParser {
    fn default() -> Self {
        Self::with_spill_bytes(STREAM_SPILL_BYTES)
    }
}

impl StreamFrameParser {
    pub fn with_spill_bytes(spill_bytes: u64) -> Self {
        Self {
            state: StreamState::NameLen { buf: [0u8; 4], filled: 0 },
            spill_bytes,
        }
    }

    pub fn is_at_boundary(&self) -> bool {
        matches!(self.state, StreamState::NameLen { filled: 0, .. })
    }

    pub fn feed(&mut self, chunk: Bytes, out: &mut Vec<StreamEvent>) -> Result<(), String> {
        let mut pos = 0usize;
        let total = chunk.len();
        while pos < total {
            let avail = total - pos;
            match &mut self.state {
                StreamState::NameLen { buf, filled } => {
                    let take = (4 - *filled).min(avail);
                    buf[*filled..*filled + take].copy_from_slice(&chunk[pos..pos + take]);
                    *filled += take;
                    pos += take;
                    if *filled == 4 {
                        let nl = u32::from_le_bytes(*buf) as usize;
                        if nl == 0 || nl > ENTRY_NAME_MAX_BYTES {
                            return Err(format!(
                                "Invalid backup file header (entry name length {nl} out of range 1..={ENTRY_NAME_MAX_BYTES}). The file may be corrupted or not a RisuAI .bin backup."
                            ));
                        }
                        self.state = StreamState::Name { buf: Vec::with_capacity(nl), len: nl };
                    }
                }
                StreamState::Name { buf, len } => {
                    let need = *len - buf.len();
                    let take = need.min(avail);
                    buf.extend_from_slice(&chunk[pos..pos + take]);
                    pos += take;
                    if buf.len() == *len {
                        let raw = std::mem::take(buf);
                        let name = String::from_utf8_lossy(&raw).into_owned();
                        self.state = StreamState::DataLen { name, buf: [0u8; 4], filled: 0 };
                    }
                }
                StreamState::DataLen { name, buf, filled } => {
                    let take = (4 - *filled).min(avail);
                    buf[*filled..*filled + take].copy_from_slice(&chunk[pos..pos + take]);
                    *filled += take;
                    pos += take;
                    if *filled == 4 {
                        let dl = u32::from_le_bytes(*buf) as u64;
                        let entry_name = std::mem::take(name);
                        let spill = entry_name == "database.risudat" || dl > self.spill_bytes;
                        if spill {
                            out.push(StreamEvent::LargeStart { name: entry_name, total_len: dl });
                            if dl == 0 {
                                out.push(StreamEvent::LargeEnd);
                                self.state = StreamState::NameLen { buf: [0u8; 4], filled: 0 };
                            } else {
                                self.state = StreamState::LargeData { remaining: dl };
                            }
                        } else if dl == 0 {
                            out.push(StreamEvent::Small { name: entry_name, data: Bytes::new() });
                            self.state = StreamState::NameLen { buf: [0u8; 4], filled: 0 };
                        } else {
                            let dl_usize = usize::try_from(dl)
                                .map_err(|_| format!("Backup entry '{entry_name}' ({dl} bytes) exceeds addressable memory"))?;
                            self.state = StreamState::SmallData {
                                name: entry_name,
                                buf: Vec::with_capacity(dl_usize),
                                len: dl_usize,
                            };
                        }
                    }
                }
                StreamState::SmallData { name, buf, len } => {
                    let need = *len - buf.len();
                    let take = need.min(avail);
                    buf.extend_from_slice(&chunk[pos..pos + take]);
                    pos += take;
                    if buf.len() == *len {
                        let entry_name = std::mem::take(name);
                        let data = Bytes::from(std::mem::take(buf));
                        out.push(StreamEvent::Small { name: entry_name, data });
                        self.state = StreamState::NameLen { buf: [0u8; 4], filled: 0 };
                    }
                }
                StreamState::LargeData { remaining } => {
                    let take = ((*remaining).min(avail as u64)) as usize;
                    out.push(StreamEvent::LargeChunk(chunk.slice(pos..pos + take)));
                    pos += take;
                    *remaining -= take as u64;
                    if *remaining == 0 {
                        out.push(StreamEvent::LargeEnd);
                        self.state = StreamState::NameLen { buf: [0u8; 4], filled: 0 };
                    }
                }
            }
        }
        Ok(())
    }
}

// ── names and helpers ────────────────────────────────────────────────────

pub fn is_invalid_path_segment(n: &str) -> bool {
    n.is_empty() || n.contains('\0') || n.contains('\\') || n.starts_with('/') || n.contains("../") || n.contains("/..") || n == "." || n == ".."
}

pub fn is_safe_inlay_id(id: &str) -> bool {
    crate::inlays::is_safe_id(id)
}

/// normalizeInlayExt
pub fn normalize_inlay_ext(ext: &Value) -> String {
    let Some(e) = ext.as_str() else { return "bin".into() };
    let t = e.trim().to_lowercase();
    let t = t.trim_start_matches('.');
    let n: String = t.chars().filter(|c| !matches!(c, '/' | '\\' | '\0')).collect();
    if n.is_empty() {
        "bin".into()
    } else {
        n
    }
}

/// `coldstorage_<uuid>[.json]`
fn cold_flat_uuid(name: &str) -> Option<&str> {
    let rest = name.strip_prefix("coldstorage_")?;
    let u = rest.strip_suffix(".json").unwrap_or(rest);
    let parts: Vec<&str> = u.split('-').collect();
    let lens = [8, 4, 4, 4, 12];
    (parts.len() == 5 && parts.iter().zip(lens).all(|(p, l)| p.len() == l && p.bytes().all(|b| b.is_ascii_hexdigit()))).then_some(u)
}

/// normalizeColdStorageStorageKey → `coldstorage/<key>`
pub fn cold_storage_key(name: &str) -> Result<String, String> {
    let mut key = if let Some(k) = name.strip_prefix("coldstorage/") {
        k.to_string()
    } else if let Some(u) = cold_flat_uuid(name) {
        u.to_string()
    } else {
        name.to_string()
    };
    if let Some(k) = key.strip_suffix(".json") {
        key = k.to_string();
    }
    if key.is_empty() || key.contains('/') || is_invalid_path_segment(&key) {
        return Err(format!("Invalid cold storage entry name: {name}"));
    }
    Ok(format!("coldstorage/{key}"))
}

/// parseColdStorageJsonBuffer → value
pub fn parse_cold_json(buf: &[u8], allow_plain: bool) -> Result<Value, String> {
    if let Ok(t) = risusave::gunzip(buf) {
        if let Ok(v) = jsjson::parse(&t) {
            return Ok(v);
        }
    }
    if !allow_plain {
        return Err("cold storage entry is not gzip JSON".into());
    }
    jsjson::parse(buf).map_err(|e| format!("[ColdStorage] failed to parse: {e}"))
}

/// resolveBackupStorageKey
pub fn resolve_storage_key(name: &str) -> Result<String, String> {
    if name.len() > ENTRY_NAME_MAX_BYTES {
        return Err(format!("Backup entry name too long: {}", name.chars().take(64).collect::<String>()));
    }
    if name == "database.risudat" {
        return Ok(DB_BLOB_KEY.into());
    }
    if name.starts_with("inlay_thumb/") || name.starts_with("inlay_meta/") {
        if is_invalid_path_segment(name) {
            return Err(format!("Invalid backup entry name: {name}"));
        }
        return Ok(name.into());
    }
    if name.starts_with("coldstorage/") || cold_flat_uuid(name).is_some() {
        return cold_storage_key(name);
    }
    if is_invalid_path_segment(name) || name.contains('/') {
        return Err(format!("Invalid asset backup entry name: {name}"));
    }
    Ok(format!("assets/{name}"))
}

fn basename(s: &str) -> &str {
    s.rsplit(['/', '\\']).next().unwrap_or(s)
}

/// buildUncleanableSet (asset basenames a database still references).
pub fn uncleanable_set(db: &Value, include_module_assets: bool) -> HashSet<String> {
    let mut set = HashSet::new();
    let mut add = |v: &Value| {
        if v.truthy() {
            let s = jsjson::to_js_string(v).replace('\\', "/");
            let b = s.rsplit('/').next().unwrap_or("").to_string();
            if !b.is_empty() {
                set.insert(b);
            }
        }
    };
    if !db.truthy() {
        return HashSet::new();
    }
    for k in ["customBackground", "userIcon", "messageSound", "translateSound"] {
        add(db.get(k));
    }
    for s in db.get("customSounds").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(s.get("path"));
    }
    add(db.get("NAIImgConfig").get("character_image"));
    add(db.get("NAIImgConfig").get("image"));
    add(db.get("wavespeedImage").get("reference_image"));
    for c in db.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if !c.truthy() {
            continue;
        }
        add(c.get("image"));
        for e in c.get("emotionImages").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
            add(e.at(1));
        }
        for e in c.get("additionalAssets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
            add(e.at(1));
        }
        if let Some(f) = c.get("vits").get("files").as_obj() {
            for v in f.values() {
                add(v);
            }
        }
        for a in c.get("ccAssets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
            add(a.get("uri"));
        }
        add(c.get("gptSoVitsConfig").get("ref_audio_data").get("assetId"));
    }
    for m in db.get("modules").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if include_module_assets {
            for a in m.get("assets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                add(a.at(1));
            }
        }
        add(m.get("icon"));
    }
    for p in db.get("personas").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(p.get("icon"));
        add(p.get("image"));
        let em = p.get("embeddedModule");
        if include_module_assets {
            for a in em.get("assets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                add(a.at(1));
            }
        }
        add(em.get("icon"));
    }
    for it in db.get("characterOrder").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if it.is_obj() {
            if it.has("imgFile") {
                add(it.get("imgFile"));
            }
            if it.has("img") {
                add(it.get("img"));
            }
        }
    }
    for t in db.get("themePresets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(t.get("customBackground"));
    }
    for bp in db.get("botPresets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(bp.get("image"));
    }
    for arch in db.get("nodeOnlyArchivedCharacters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(arch.get("image"));
    }
    if let Some(ps) = db.get("pluginCustomStorage").as_obj() {
        for v in ps.values() {
            let text = match v {
                Value::Str(s) => s.to_string(),
                other => jsjson::stringify(other).unwrap_or_default(),
            };
            for r in asset_refs_in_text(&text) {
                add(&Value::from(r));
            }
        }
    }
    set
}

/// `/assets[/\\][\w-]+\.\w+/g`
pub fn asset_refs_in_text(t: &str) -> Vec<String> {
    let b = t.as_bytes();
    let word = |c: u8| c.is_ascii_alphanumeric() || c == b'_';
    let mut out = Vec::new();
    let mut i = 0;
    while let Some(p) = t[i..].find("assets") {
        let s = i + p;
        let mut j = s + 6;
        if j < b.len() && (b[j] == b'/' || b[j] == b'\\') {
            j += 1;
            let ns = j;
            while j < b.len() && (word(b[j]) || b[j] == b'-') {
                j += 1;
            }
            if j > ns && j < b.len() && b[j] == b'.' {
                let es = j + 1;
                let mut k = es;
                while k < b.len() && word(b[k]) {
                    k += 1;
                }
                if k > es {
                    out.push(t[s..k].to_string());
                    i = k;
                    continue;
                }
            }
        }
        i = s + 1;
    }
    out
}

// ── export ───────────────────────────────────────────────────────────────

pub enum Src {
    Kv(String),
    Buf(Bytes),
    File(PathBuf),
}

pub struct PlanEntry {
    pub name: String,
    pub sort_key: String,
    pub src: Src,
    pub size: u64,
}

pub struct ExportPlan {
    pub entries: Vec<PlanEntry>,
    pub db: Option<Bytes>,
}

impl ExportPlan {
    pub fn total_bytes(&self) -> u64 {
        let mut t: u64 = self.entries.iter().map(|e| 8 + e.name.len() as u64 + e.size).sum();
        if let Some(d) = &self.db {
            if !d.is_empty() {
                t += 8 + "database.risudat".len() as u64 + d.len() as u64;
            }
        }
        t
    }
}

pub fn inlay_dir(save: &Path) -> PathBuf {
    save.join("inlays")
}

/// listInlayFiles → (id, ext, path)
pub fn list_inlay_files(save: &Path) -> Vec<(String, String, PathBuf)> {
    let dir = inlay_dir(save);
    let _ = std::fs::create_dir_all(&dir);
    let mut out = Vec::new();
    let Ok(rd) = std::fs::read_dir(&dir) else { return out };
    for e in rd.flatten() {
        if !e.file_type().map(|t| t.is_file()).unwrap_or(false) {
            continue;
        }
        let name = e.file_name().to_string_lossy().into_owned();
        if name == ".migrated_to_fs" || name.ends_with(".meta.json") {
            continue;
        }
        let (id_raw, ext_raw) = match name.rfind('.') {
            Some(i) if i > 0 => (&name[..i], &name[i + 1..]),
            _ => (name.as_str(), ""),
        };
        let ext = normalize_inlay_ext(&Value::from(ext_raw));
        let id = id_raw.to_string();
        if is_safe_inlay_id(&id) {
            out.push((id, ext, e.path()));
        }
    }
    out
}

/// listColdStorageBackupEntries (migrates legacy rows like Node).
pub fn cold_storage_entries(kv: &Kv) -> Result<Vec<PlanEntry>, String> {
    cold_storage_keys(kv)?.iter().map(|k| cold_storage_entry(kv, k)).collect()
}

/// Canonical cold storage keys (`coldstorage/<id>`), sorted — the order
/// [`cold_storage_entries`] yields them in.
pub fn cold_storage_keys(kv: &Kv) -> Result<Vec<String>, String> {
    let mut keys: Vec<String> = Vec::new();
    for k in kv.list(Some("coldstorage/")).map_err(|e| e.to_string())? {
        let c = cold_storage_key(&k)?;
        if !keys.contains(&c) {
            keys.push(c);
        }
    }
    keys.sort();
    Ok(keys)
}

/// One entry of [`cold_storage_entries`] (plain JSON in memory; migrates the
/// legacy row like Node). Callers that only need sizes read them one by one.
pub fn cold_storage_entry(kv: &Kv, key: &str) -> Result<PlanEntry, String> {
    let key = key.to_string();
    let legacy = format!("{key}.json");
    let (sk, v) = match kv.get(&key).map_err(|e| e.to_string())? {
        Some(v) => (key.clone(), v),
        None => match kv.get(&legacy).map_err(|e| e.to_string())? {
            Some(v) => (legacy.clone(), v),
            None => return Err(format!("[ColdStorage] missing cold storage entry while exporting: {key}")),
        },
    };
    let gz = risusave::gunzip(&v).ok().and_then(|t| jsjson::parse(&t).ok());
    let data = match gz {
        Some(d) => d,
        None => {
            let d = jsjson::parse(&v).map_err(|e| format!("[ColdStorage] failed to parse {sk}: {e}"))?;
            let _ = kv.set(&key, &risusave::gzip(&jsjson::to_vec(&d)));
            if sk != key {
                let _ = kv.del(&sk);
            }
            d
        }
    };
    drop(v);
    if gz_is_some_and_legacy(&sk, &key) {
        let _ = kv.set(&key, &risusave::gzip(&jsjson::to_vec(&data)));
        let _ = kv.del(&sk);
    }
    let plain = Bytes::from(jsjson::to_vec(&data));
    let name = format!("{key}.json");
    Ok(PlanEntry { sort_key: name.clone(), name, size: plain.len() as u64, src: Src::Buf(plain) })
}

fn gz_is_some_and_legacy(sk: &str, key: &str) -> bool {
    sk != key
}

/// buildFullExportDbValue: blob with plugin storage and archived characters inlined.
pub fn full_export_db_value(ctx: &DbCtx, st: &DbState) -> Result<Option<Bytes>, String> {
    Ok(full_export_db_parts(ctx, st)?.map(|(b, _)| b))
}

/// [`full_export_db_value`] plus the value it encoded, when it had to decode
/// the blob (plugin rows or archived characters to inline); `None` = the
/// stored blob is exported as is (not decoded here).
pub fn full_export_db_parts(ctx: &DbCtx, st: &DbState) -> Result<Option<(Bytes, Option<Value>)>, String> {
    let Some(raw) = ctx.doc.read_encoded().map_err(|e| e.to_string())? else { return Ok(None) };
    let plugin_rows = ctx.kv.tx(|c| plugin_storage::list(c)).map_err(|e| e.to_string())?;
    let has_archive = !ctx.kv.list(Some(crate::archive::META_PREFIX)).map_err(|e| e.to_string())?.is_empty()
        || !ctx.kv.list(Some(crate::archive::PREFIX)).map_err(|e| e.to_string())?.is_empty()
        || st.cache.as_ref().map(|c| !crate::archive::archived_stubs(c).is_empty()).unwrap_or(false);
    if plugin_rows.is_empty() && !has_archive {
        return Ok(Some((Bytes::from(raw), None)));
    }
    let mut db = risusave::decode(&Bytes::from(raw), &DecodeOptions::default()).map_err(|e| e.0)?;
    if !plugin_rows.is_empty() {
        let mut merged = Obj::new();
        for (k, text) in ctx.kv.tx(|c| plugin_storage::entries_raw(c)).map_err(|e| e.to_string())? {
            merged.insert(k, jsjson::parse(text.as_bytes()).unwrap_or(Value::Null));
        }
        if let Some(from_db) = db.get("pluginCustomStorage").as_obj() {
            for (k, v) in from_db.iter() {
                merged.insert(k.clone(), v.clone());
            }
        }
        db.set("pluginCustomStorage", Value::from(merged));
    }
    inline_archived(&ctx.kv, &mut db)?;
    let enc = Bytes::from(risusave::encode_legacy(&db));
    Ok(Some((enc, Some(db))))
}

/// inlineArchivedCharacters (export path).
pub fn inline_archived(kv: &Kv, db: &mut Value) -> Result<(), String> {
    let stubs = crate::archive::archived_stubs(db);
    if !stubs.is_empty() {
        if !db.get("characters").is_arr() {
            db.set("characters", Value::new_arr());
        }
        let mut present: HashSet<String> = db.get("characters").as_arr().unwrap().iter().filter_map(|c| c.get("chaId").as_str().filter(|s| !s.is_empty()).map(str::to_string)).collect();
        let mut missing = Vec::new();
        let mut add = Vec::new();
        for s in stubs {
            let cha = s.get("chaId").as_str().unwrap_or("").to_string();
            if present.contains(&cha) {
                continue;
            }
            let at = s.get("archivedAt").as_f64().unwrap_or(0.0) as i64;
            match crate::archive::decode_payload(kv, &cha, at).ok().flatten() {
                Some((p, _)) => {
                    let mut c = p.get("character").clone();
                    if crate::archive::is_valid_archived_at(s.get("trashedAt")) {
                        c.set("trashTime", s.get("trashedAt").clone());
                    } else {
                        c.delete("trashTime");
                    }
                    add.push(c);
                    present.insert(cha);
                }
                None => missing.push(s.get("name").as_str().filter(|n| !n.is_empty()).map(str::to_string).unwrap_or(cha)),
            }
        }
        if !missing.is_empty() {
            return Err(format!("Deactivated character data missing: {}", missing.join(", ")));
        }
        if let Some(a) = db.obj_mut().and_then(|o| o.get_mut("characters")).and_then(|v| v.arr_mut()) {
            a.extend(add);
        }
    }
    db.delete("nodeOnlyArchivedCharacters");
    Ok(())
}

pub struct SettingsPlan {
    pub db_value: Bytes,
    pub keep: HashSet<String>,
    pub breakdown: Value,
}

/// buildSettingsOnlyPlan
pub fn settings_plan(doc: &dyn DocStore, include_module_assets: bool) -> Result<Option<SettingsPlan>, String> {
    let kv = doc.kv();
    let Some(raw) = doc.read_encoded().map_err(|e| e.to_string())? else { return Ok(None) };
    let mut db = risusave::decode(&Bytes::from(raw), &DecodeOptions::default()).map_err(|e| e.0)?;
    // Inline plugin-storage/* KV rows just like full_export_db_parts so settings-only
    // backups preserve plugin settings and uncleanable_set protects plugin assets.
    let plugin_rows = kv.tx(|c| plugin_storage::entries_raw(c)).map_err(|e| e.to_string())?;
    if !plugin_rows.is_empty() {
        let mut merged = Obj::new();
        for (k, text) in plugin_rows {
            merged.insert(k, jsjson::parse(text.as_bytes()).unwrap_or(Value::Null));
        }
        if let Some(from_db) = db.get("pluginCustomStorage").as_obj() {
            for (k, v) in from_db.iter() {
                merged.insert(k.clone(), v.clone());
            }
        }
        db.set("pluginCustomStorage", Value::from(merged));
    }
    db.set("characters", Value::new_arr());
    db.set("characterOrder", Value::new_arr());
    db.set("nodeOnlyArchivedCharacters", Value::new_arr());
    // encodeRisuSaveLegacy(trimmed, 'compression'): header 0x08 + gzip
    let mut enc = risusave::MAGIC.to_vec();
    enc[10] = 8;
    enc.extend_from_slice(&risusave::gzip(&risusave::pack(&db)));
    let with_m = uncleanable_set(&db, true);
    let without_m = uncleanable_set(&db, false);
    let (mut bc, mut bb, mut mc, mut mb) = (0u64, 0i64, 0u64, 0i64);
    for (k, size) in kv.list_with_sizes("assets/").map_err(|e| e.to_string())? {
        let n = basename(&k);
        if without_m.contains(n) {
            bc += 1;
            bb += size;
        } else if with_m.contains(n) {
            mc += 1;
            mb += size;
        }
    }
    let modules = db.get("modules").as_arr().map(|a| a.iter().filter(|m| m.get("assets").as_arr().map(|x| !x.is_empty()).unwrap_or(false)).count()).unwrap_or(0);
    let breakdown = crate::jsobj! {
        "dbBytes" => enc.len() as f64,
        "baseAssets" => crate::jsobj!{"count" => bc as f64, "bytes" => bb as f64},
        "moduleAssets" => crate::jsobj!{"count" => mc as f64, "bytes" => mb as f64, "moduleCount" => modules as f64}
    };
    Ok(Some(SettingsPlan { db_value: Bytes::from(enc), keep: if include_module_assets { with_m } else { without_m }, breakdown }))
}

/// The entries of a full (or settings / upstream) export, sorted, DB excluded.
pub fn export_entries(kv: &Kv, save: &Path, skip_inlay: bool, keep_assets: Option<&HashSet<String>>, include_cold: bool) -> Result<Vec<PlanEntry>, String> {
    let mut v: Vec<PlanEntry> = Vec::new();
    for (k, size) in kv.list_with_sizes("assets/").map_err(|e| e.to_string())? {
        let b = basename(&k).to_string();
        if let Some(keep) = keep_assets {
            if !keep.contains(&b) {
                continue;
            }
        }
        v.push(PlanEntry { name: b, sort_key: k.clone(), src: Src::Kv(k), size: size as u64 });
    }
    if include_cold {
        v.extend(cold_storage_entries(kv)?);
    }
    if !skip_inlay {
        for (k, size) in kv.list_with_sizes("inlay_meta/").map_err(|e| e.to_string())? {
            v.push(PlanEntry { name: k.clone(), sort_key: k.clone(), src: Src::Kv(k), size: size as u64 });
        }
        for (id, ext, path) in list_inlay_files(save) {
            let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
            v.push(PlanEntry { name: format!("inlay/{id}.{ext}"), sort_key: format!("inlay/{id}"), src: Src::File(path), size });
            let side = inlay_dir(save).join(format!("{id}.meta.json"));
            if let Ok(m) = std::fs::metadata(&side) {
                v.push(PlanEntry { name: format!("inlay_sidecar/{id}"), sort_key: format!("inlay_sidecar/{id}"), src: Src::File(side), size: m.len() });
            }
        }
    }
    v.sort_by(|a, b| a.sort_key.cmp(&b.sort_key));
    Ok(v)
}

/// Read one plan entry's bytes (None when it vanished meanwhile).
pub fn read_entry(kv: &Kv, e: &PlanEntry) -> Option<Bytes> {
    match &e.src {
        Src::Kv(k) => kv.get(k).ok().flatten().map(Bytes::from),
        Src::Buf(b) => Some(b.clone()),
        Src::File(p) => std::fs::read(p).ok().map(Bytes::from),
    }
}

// ── import ───────────────────────────────────────────────────────────────

#[derive(Debug)]
pub struct ImportError {
    pub message: String,
    pub code: Option<&'static str>,
}
impl std::fmt::Display for ImportError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}
fn ierr(m: impl Into<String>) -> ImportError {
    ImportError { message: m.into(), code: None }
}

pub const ENCRYPTED_MESSAGE: &str = "This backup was exported from the RisuAI web version (risuai.xyz), so its database is encrypted and can only be opened on risuai.xyz. Turn on \"Save Data in Account\" in RisuAI, then use \"Import from RisuAI account\" in Data Migration. Your existing database was not replaced.";

const REPLACED_PREFIXES: [&str; 8] = ["assets/", "inlay/", "inlay_thumb/", "inlay_meta/", "inlay_info/", "coldstorage/", "drafts/", "remotes/"];
const BATCH_SIZE: usize = 2000;
const BATCH_BYTES: usize = 16 * 1024 * 1024;
/// Run a non-blocking PASSIVE WAL checkpoint every 256 MiB written so the
/// SQLite WAL does not balloon to the full 9+ GB size of a huge backup.
const WAL_CHECKPOINT_BYTES: u64 = 256 * 1024 * 1024;
/// Threshold above which a streamed non-DB kv asset is stored via CDC chunks
/// (preventing SQLITE_MAX_LENGTH 1 GiB failures on huge assets).
pub(crate) const LARGE_ASSET_CHUNK_BYTES: usize = 64 * 1024 * 1024;

#[derive(Clone, Debug)]
pub struct ImportResult {
    pub assets_restored: u64,
    pub bytes_received: u64,
    pub cold_storage_failed: u64,
    pub plugin_storage_cold_failed: u64,
}

enum ActiveLarge {
    Skip,
    Database {
        writer: std::io::BufWriter<std::fs::File>,
    },
    InlayFile {
        id: String,
        ext: String,
        writer: std::io::BufWriter<std::fs::File>,
    },
    SpoolFile {
        name: String,
        key: String,
        path: PathBuf,
        len: u64,
        writer: std::io::BufWriter<std::fs::File>,
    },
}

fn sidecar_json(id: &str, info: &Value) -> Vec<u8> {
    let v = crate::jsobj! {
        "ext" => normalize_inlay_ext(info.get("ext")),
        "name" => info.get("name").as_str().map(Value::from).unwrap_or_else(|| Value::from(id)),
        "type" => info.get("type").as_str().map(Value::from).unwrap_or_else(|| Value::from("image")),
        "height" => if info.get("height").as_f64().is_some() { info.get("height").clone() } else { Value::Undefined },
        "width" => if info.get("width").as_f64().is_some() { info.get("width").clone() } else { Value::Undefined }
    };
    jsjson::to_vec(&v)
}

const IMPORT_PREV_PREFIX: &str = "__import_prev__/";

fn backup_existing_kv_in(c: &rusqlite::Connection, key: &str) -> crate::kv::KvResult<bool> {
    let exists = c.prepare_cached("SELECT 1 FROM kv WHERE key = ?")?.exists([key])?;
    if !exists {
        return Ok(false);
    }
    let backup_key = format!("{IMPORT_PREV_PREFIX}{key}");
    c.prepare_cached(
        "INSERT OR IGNORE INTO kv (key, value, updated_at) SELECT ?, value, updated_at FROM kv WHERE key = ?",
    )?
    .execute(rusqlite::params![backup_key.as_str(), key])?;
    c.prepare_cached(
        "INSERT OR IGNORE INTO manifest_chunks (manifest_key, seq, hash) SELECT ?, seq, hash FROM manifest_chunks WHERE manifest_key = ?",
    )?
    .execute(rusqlite::params![backup_key.as_str(), key])?;
    Ok(true)
}

fn restore_backed_up_kv_in(c: &rusqlite::Connection) -> crate::kv::KvResult<()> {
    let keys = raw::list(c, IMPORT_PREV_PREFIX)?;
    for bk in &keys {
        let Some(orig) = bk.strip_prefix(IMPORT_PREV_PREFIX) else {
            continue;
        };
        c.prepare_cached("DELETE FROM manifest_chunks WHERE manifest_key = ?")?.execute([orig])?;
        c.prepare_cached(
            "INSERT OR REPLACE INTO manifest_chunks (manifest_key, seq, hash) SELECT ?, seq, hash FROM manifest_chunks WHERE manifest_key = ?",
        )?
        .execute(rusqlite::params![orig, bk.as_str()])?;
        c.prepare_cached(
            "INSERT OR REPLACE INTO kv (key, value, updated_at) SELECT ?, value, updated_at FROM kv WHERE key = ?",
        )?
        .execute(rusqlite::params![orig, bk.as_str()])?;
    }
    if !keys.is_empty() {
        raw::del_prefix(c, IMPORT_PREV_PREFIX)?;
    }
    Ok(())
}

/// The import engine (`importBackupFromSource`), fed entry by entry on a
/// dedicated thread. kv rows are committed in bounded 16 MiB batches with
/// periodic PASSIVE WAL checkpoints while preserving any pre-existing live
/// rows under `__import_prev__/` until final commit so aborted/failed imports
/// never corrupt existing data.
pub struct Importer {
    kv: std::sync::Arc<Kv>,
    /// Where the imported database document goes (R11 S1).
    doc: std::sync::Arc<dyn DocStore>,
    save: PathBuf,
    staging: PathBuf,
    backup_inlays: PathBuf,
    db_spool_path: PathBuf,
    entry_spool_path: PathBuf,
    has_spooled_db: bool,
    active_large: Option<ActiveLarge>,
    seen: HashSet<String>,
    imported_inlays: HashSet<String>,
    imported_sidecars: HashSet<String>,
    explicit_sidecars: HashMap<String, Value>,
    legacy_info: HashMap<String, Value>,
    imported_keys: HashSet<String>,
    created_keys: HashSet<String>,
    backed_up_keys: HashSet<String>,
    pending: Vec<(String, Vec<u8>)>,
    pending_bytes: usize,
    flushed_since_checkpoint: u64,
    pending_db: Option<Bytes>,
    encrypted: bool,
    pub assets_restored: u64,
    pub bytes_received: u64,
}

impl Importer {
    /// Prepares staging (leaving SQLite in crash-safe `synchronous=NORMAL` mode)
    /// and recovers any uncommitted `__import_prev__/` rows from a prior crash.
    pub fn begin(kv: std::sync::Arc<Kv>, doc: std::sync::Arc<dyn DocStore>, save: &Path) -> Result<Importer, ImportError> {
        let staging = save.join("inlays_import_staging");
        let backup_inlays = save.join("inlays_import_backup");
        let db_spool_path = save.join("import_db.tmp");
        let entry_spool_path = save.join("import_entry.tmp");
        let _ = std::fs::remove_dir_all(&staging);
        let _ = std::fs::remove_dir_all(&backup_inlays);
        let _ = std::fs::remove_file(&db_spool_path);
        let _ = std::fs::remove_file(&entry_spool_path);
        std::fs::create_dir_all(&staging).map_err(|e| ierr(e.to_string()))?;
        let _ = kv.tx(restore_backed_up_kv_in);
        Ok(Importer {
            kv,
            doc,
            save: save.to_path_buf(),
            staging,
            backup_inlays,
            db_spool_path,
            entry_spool_path,
            has_spooled_db: false,
            active_large: None,
            seen: HashSet::new(),
            imported_inlays: HashSet::new(),
            imported_sidecars: HashSet::new(),
            explicit_sidecars: HashMap::new(),
            legacy_info: HashMap::new(),
            imported_keys: HashSet::new(),
            created_keys: HashSet::new(),
            backed_up_keys: HashSet::new(),
            pending: Vec::new(),
            pending_bytes: 0,
            flushed_since_checkpoint: 0,
            pending_db: None,
            encrypted: false,
            assets_restored: 0,
            bytes_received: 0,
        })
    }

    fn maybe_checkpoint_wal(&mut self, bytes_written: u64) {
        self.flushed_since_checkpoint += bytes_written;
        if self.flushed_since_checkpoint >= WAL_CHECKPOINT_BYTES {
            self.flushed_since_checkpoint = 0;
            let _ = self.kv.checkpoint("PASSIVE");
        }
    }

    fn stage_inlay(&self, id: &str, ext: &str, data: &[u8], info: &Value) -> Result<(), ImportError> {
        let p = self.staging.join(format!("{id}.{}", normalize_inlay_ext(&Value::from(ext))));
        std::fs::write(&p, data).map_err(|e| ierr(e.to_string()))?;
        let mut i = info.clone();
        if !i.is_obj() {
            i = Value::new_obj();
        }
        i.set("ext", Value::from(normalize_inlay_ext(&Value::from(ext))));
        self.stage_sidecar(id, &i)
    }
    fn stage_sidecar(&self, id: &str, info: &Value) -> Result<(), ImportError> {
        std::fs::write(self.staging.join(format!("{id}.meta.json")), sidecar_json(id, info)).map_err(|e| ierr(e.to_string()))
    }

    fn flush_batch(&mut self) -> Result<(), ImportError> {
        if self.pending.is_empty() {
            return Ok(());
        }
        let rows = std::mem::take(&mut self.pending);
        let bytes = self.pending_bytes as u64;
        self.pending_bytes = 0;
        let th = self.kv.threshold();
        let created = &mut self.created_keys;
        let backed_up = &mut self.backed_up_keys;
        self.kv
            .tx(|c| {
                for (k, v) in &rows {
                    if !created.contains(k) && !backed_up.contains(k) {
                        if backup_existing_kv_in(c, k)? {
                            backed_up.insert(k.clone());
                        } else {
                            created.insert(k.clone());
                        }
                    }
                    if v.len() >= LARGE_ASSET_CHUNK_BYTES {
                        raw::set_chunked(c, k, v, th)?;
                    } else {
                        raw::set(c, k, v, th)?;
                    }
                }
                Ok(())
            })
            .map_err(|e| ierr(e.to_string()))?;
        self.maybe_checkpoint_wal(bytes);
        Ok(())
    }

    /// Start streaming a large entry (`database.risudat` or >8 MiB asset/inlay).
    pub fn begin_large(&mut self, name: String, len: u64) -> Result<(), ImportError> {
        if self.active_large.is_some() {
            return Err(ierr("Nested large backup entry"));
        }
        if self.encrypted {
            self.active_large = Some(ActiveLarge::Skip);
            return Ok(());
        }
        if !self.seen.insert(name.clone()) {
            return Err(ierr(format!("Duplicate backup entry: {name}")));
        }
        if name == "database.risudat" {
            let f = std::fs::File::create(&self.db_spool_path).map_err(|e| ierr(e.to_string()))?;
            self.active_large = Some(ActiveLarge::Database {
                writer: std::io::BufWriter::with_capacity(256 * 1024, f),
            });
            return Ok(());
        }
        if name.starts_with("inlay_thumb/") {
            self.active_large = Some(ActiveLarge::Skip);
            return Ok(());
        }
        let inlay_raw = name.strip_prefix("inlay/").filter(|s| !s.is_empty() && !s.contains('/')).map(|s| match s.rfind('.') {
            Some(i) if i > 0 => (s[..i].to_string(), Some(s[i + 1..].to_string())),
            _ => (s.to_string(), None),
        });
        if let Some((id, Some(ext))) = inlay_raw {
            if !is_safe_inlay_id(&id) {
                return Err(ierr(format!("Invalid inlay backup entry name: {name}")));
            }
            let norm_ext = normalize_inlay_ext(&Value::from(ext.as_str()));
            let p = self.staging.join(format!("{id}.{norm_ext}"));
            let f = std::fs::File::create(&p).map_err(|e| ierr(e.to_string()))?;
            self.active_large = Some(ActiveLarge::InlayFile {
                id,
                ext: norm_ext,
                writer: std::io::BufWriter::with_capacity(256 * 1024, f),
            });
            return Ok(());
        }
        // Validate non-inlay key upfront before reading gigabytes of payload.
        let key = if name.starts_with("inlay/") || name.starts_with("inlay_sidecar/") || name.starts_with("inlay_info/") || name == "encryption.risudat" {
            String::new()
        } else {
            resolve_storage_key(&name).map_err(ierr)?
        };
        let f = std::fs::File::create(&self.entry_spool_path).map_err(|e| ierr(e.to_string()))?;
        self.active_large = Some(ActiveLarge::SpoolFile {
            name,
            key,
            path: self.entry_spool_path.clone(),
            len,
            writer: std::io::BufWriter::with_capacity(256 * 1024, f),
        });
        Ok(())
    }

    pub fn write_large(&mut self, chunk: &[u8]) -> Result<(), ImportError> {
        let Some(active) = self.active_large.as_mut() else {
            return Err(ierr("Unexpected large entry chunk"));
        };
        match active {
            ActiveLarge::Skip => Ok(()),
            ActiveLarge::Database { writer }
            | ActiveLarge::InlayFile { writer, .. }
            | ActiveLarge::SpoolFile { writer, .. } => writer.write_all(chunk).map_err(|e| ierr(e.to_string())),
        }
    }

    pub fn end_large(&mut self) -> Result<(), ImportError> {
        let Some(active) = self.active_large.take() else {
            return Err(ierr("Unexpected large entry end"));
        };
        match active {
            ActiveLarge::Skip => Ok(()),
            ActiveLarge::Database { mut writer } => {
                writer.flush().map_err(|e| ierr(e.to_string()))?;
                drop(writer);
                self.has_spooled_db = true;
                self.pending_db = None;
                Ok(())
            }
            ActiveLarge::InlayFile { id, ext, mut writer } => {
                writer.flush().map_err(|e| ierr(e.to_string()))?;
                drop(writer);
                self.imported_inlays.insert(id.clone());
                let legacy = self.legacy_info.get(&id).cloned();
                let mut info = legacy.unwrap_or_else(|| crate::jsobj! {"ext" => ext.as_str(), "name" => id.as_str(), "type" => "image"});
                if !info.is_obj() {
                    info = Value::new_obj();
                }
                info.set("ext", Value::from(ext.as_str()));
                self.stage_sidecar(&id, &info)?;
                if let Some(s) = self.explicit_sidecars.get(&id).cloned() {
                    self.stage_sidecar(&id, &s)?;
                } else if !self.imported_sidecars.contains(&id) {
                    if let Some(l) = self.legacy_info.get(&id).cloned() {
                        self.stage_sidecar(&id, &l)?;
                    }
                }
                self.assets_restored += 1;
                Ok(())
            }
            ActiveLarge::SpoolFile { name, key, path, len, mut writer } => {
                writer.flush().map_err(|e| ierr(e.to_string()))?;
                drop(writer);
                // Plain large asset (the common case for >8 MiB images/audio/video):
                // stream straight into CDC-chunked kv without holding it in RAM.
                if !key.is_empty() && !key.starts_with("coldstorage/") {
                    self.flush_batch()?;
                    let mut f = std::fs::File::open(&path).map_err(|e| ierr(e.to_string()))?;
                    let created = &mut self.created_keys;
                    let backed_up = &mut self.backed_up_keys;
                    self.kv
                        .tx(|c| {
                            if !created.contains(&key) && !backed_up.contains(&key) {
                                if backup_existing_kv_in(c, &key)? {
                                    backed_up.insert(key.clone());
                                } else {
                                    created.insert(key.clone());
                                }
                            }
                            raw::set_chunked_stream(c, &key, &mut f)
                        })
                        .map_err(|e| ierr(e.to_string()))?;
                    drop(f);
                    let _ = std::fs::remove_file(&path);
                    self.imported_keys.insert(key);
                    self.assets_restored += 1;
                    self.maybe_checkpoint_wal(len);
                    return Ok(());
                }
                // Fallback for legacy JSON inlay / coldstorage >8 MiB: process via `entry`
                // (already validated as unique in `begin_large`, so remove from `seen` first).
                let data = std::fs::read(&path).map_err(|e| ierr(e.to_string()))?;
                let _ = std::fs::remove_file(&path);
                self.seen.remove(&name);
                self.entry(name, Bytes::from(data))
            }
        }
    }

    /// One backup entry.
    pub fn entry(&mut self, name: String, data: Bytes) -> Result<(), ImportError> {
        if self.encrypted {
            return Ok(());
        }
        if !self.seen.insert(name.clone()) {
            return Err(ierr(format!("Duplicate backup entry: {name}")));
        }
        let inlay_raw = name.strip_prefix("inlay/").filter(|s| !s.is_empty() && !s.contains('/')).map(|s| match s.rfind('.') {
            Some(i) if i > 0 => (s[..i].to_string(), Some(s[i + 1..].to_string())),
            _ => (s.to_string(), None),
        });
        if let Some((id, ext)) = inlay_raw {
            if !is_safe_inlay_id(&id) {
                return Err(ierr(format!("Invalid inlay backup entry name: {name}")));
            }
            self.imported_inlays.insert(id.clone());
            let legacy = self.legacy_info.get(&id).cloned();
            if let Some(ext) = ext {
                let info = legacy.unwrap_or_else(|| crate::jsobj! {"ext" => ext.as_str(), "name" => id.as_str(), "type" => "image"});
                self.stage_inlay(&id, &ext, &data, &info)?;
            } else if data.first() == Some(&b'{') {
                let parsed = jsjson::parse(&data).map_err(ierr)?;
                let ty = parsed.get("type").as_str().unwrap_or("image").to_string();
                let ext = normalize_inlay_ext(parsed.get("ext"));
                let buf: Vec<u8> = if ty == "signature" {
                    parsed.get("data").as_str().unwrap_or("").as_bytes().to_vec()
                } else {
                    let d = parsed.get("data").as_str().filter(|d| d.starts_with("data:")).ok_or_else(|| ierr("Invalid data URI"))?;
                    let comma = d.find(',').ok_or_else(|| ierr("Malformed data URI"))?;
                    crate::auth::node_b64url_decode(&d[comma + 1..])
                };
                let info = legacy.unwrap_or_else(|| {
                    crate::jsobj! {"ext" => ext.as_str(), "name" => parsed.get("name").as_str().unwrap_or(&id), "type" => ty.as_str(),
                    "height" => if parsed.get("height").as_f64().is_some() { parsed.get("height").clone() } else { Value::Undefined },
                    "width" => if parsed.get("width").as_f64().is_some() { parsed.get("width").clone() } else { Value::Undefined }}
                });
                self.stage_inlay(&id, &ext, &buf, &info)?;
            } else {
                let info = legacy.unwrap_or_else(|| crate::jsobj! {"ext" => "bin", "name" => id.as_str(), "type" => "image"});
                self.stage_inlay(&id, "bin", &data, &info)?;
            }
            if let Some(s) = self.explicit_sidecars.get(&id).cloned() {
                self.stage_sidecar(&id, &s)?;
            } else if !self.imported_sidecars.contains(&id) {
                if let Some(l) = self.legacy_info.get(&id).cloned() {
                    self.stage_sidecar(&id, &l)?;
                }
            }
            self.assets_restored += 1;
        } else if let Some(id) = name.strip_prefix("inlay_sidecar/") {
            if !is_safe_inlay_id(id) {
                return Err(ierr(format!("Invalid inlay sidecar backup entry name: {name}")));
            }
            let parsed = jsjson::parse(&data).map_err(ierr)?;
            self.stage_sidecar(id, &parsed)?;
            self.explicit_sidecars.insert(id.to_string(), parsed);
            self.imported_sidecars.insert(id.to_string());
        } else if let Some(id) = name.strip_prefix("inlay_info/") {
            if !is_safe_inlay_id(id) {
                return Err(ierr(format!("Invalid legacy inlay info entry name: {name}")));
            }
            let p = jsjson::parse(&data).map_err(ierr)?;
            let info = crate::jsobj! {"ext" => normalize_inlay_ext(p.get("ext")), "name" => p.get("name").as_str().unwrap_or(id), "type" => p.get("type").as_str().unwrap_or("image"),
                "height" => if p.get("height").as_f64().is_some() { p.get("height").clone() } else { Value::Undefined },
                "width" => if p.get("width").as_f64().is_some() { p.get("width").clone() } else { Value::Undefined }};
            self.legacy_info.insert(id.to_string(), info.clone());
            if self.imported_inlays.contains(id) && !self.imported_sidecars.contains(id) {
                self.stage_sidecar(id, &info)?;
            }
        } else if name.starts_with("inlay_thumb/") {
        } else if name == "encryption.risudat" {
            if let Ok(m) = jsjson::parse(&data) {
                if m.get("type").as_str() == Some("account") {
                    self.encrypted = true;
                }
            }
        } else {
            let key = resolve_storage_key(&name).map_err(ierr)?;
            if key == DB_BLOB_KEY {
                self.pending_db = Some(data);
            } else {
                let value = if key.starts_with("coldstorage/") {
                    let v = parse_cold_json(&data, true).map_err(ierr)?;
                    risusave::gzip(&jsjson::to_vec(&v))
                } else {
                    data.to_vec()
                };
                self.pending_bytes += value.len();
                self.imported_keys.insert(key.clone());
                self.pending.push((key, value));
                self.assets_restored += 1;
            }
        }
        if self.pending.len() >= BATCH_SIZE || self.pending_bytes >= BATCH_BYTES {
            self.flush_batch()?;
        }
        Ok(())
    }

    fn take_db_bytes(&mut self) -> Result<Option<Bytes>, ImportError> {
        if let Some(b) = self.pending_db.take() {
            return Ok(Some(b));
        }
        if self.has_spooled_db {
            self.has_spooled_db = false;
            let raw = std::fs::read(&self.db_spool_path).map_err(|e| ierr(format!("Failed to read spooled database.risudat: {e}")))?;
            let _ = std::fs::remove_file(&self.db_spool_path);
            return Ok(Some(Bytes::from(raw)));
        }
        Ok(None)
    }

    fn swap_inlays(&self) -> Result<(), ImportError> {
        let dir = inlay_dir(&self.save);
        let _ = std::fs::create_dir_all(&dir);
        let swap = (|| -> std::io::Result<()> {
            if dir.exists() {
                std::fs::rename(&dir, &self.backup_inlays)?;
            }
            std::fs::rename(&self.staging, &dir)?;
            std::fs::write(dir.join(".migrated_to_fs"), crate::kv::httpdate_iso(std::time::SystemTime::now()))?;
            let _ = std::fs::remove_dir_all(&self.backup_inlays);
            Ok(())
        })();
        if let Err(e) = swap {
            if self.backup_inlays.exists() {
                let _ = std::fs::remove_dir_all(&dir);
                let _ = std::fs::rename(&self.backup_inlays, &dir);
            }
            let _ = std::fs::remove_dir_all(&self.staging);
            return Err(ierr(e.to_string()));
        }
        crate::inlays::InlayStore::bump_generation();
        Ok(())
    }

    /// Single-decode, streaming-row finish path used by `/api/backup/import*`
    /// and `/api/backup/server/restore`: decodes `database.risudat` ONCE, runs
    /// post-import normalizations in place, writes rows via `write_value_in`
    /// without building a full `SplitDoc`, and invalidates caches so chats load
    /// lazily on demand instead of decoding three times.
    pub fn finish_with_ctx(mut self, incomplete: bool, ctx: &DbCtx, st: &mut DbState) -> Result<ImportResult, ImportError> {
        let r = self.finish_with_ctx_inner(incomplete, ctx, st);
        let _ = self.kv.lock().pragma_update(None, "synchronous", "NORMAL");
        if r.is_err() {
            self.rollback();
        }
        r
    }

    fn finish_with_ctx_inner(&mut self, incomplete: bool, ctx: &DbCtx, st: &mut DbState) -> Result<ImportResult, ImportError> {
        if self.encrypted {
            return Err(ImportError { message: ENCRYPTED_MESSAGE.into(), code: Some("BACKUP_ENCRYPTED") });
        }
        if incomplete || self.active_large.is_some() {
            return Err(ierr("Backup stream ended with incomplete entry"));
        }
        let Some(raw_db) = self.take_db_bytes()? else {
            return Err(ierr("Backup does not contain database.risudat"));
        };
        // Flush all assets/coldstorage/remotes into SQLite BEFORE decoding so
        // remote blocks and cold-storage characters can be resolved in one pass.
        self.flush_batch()?;

        let has_remote = crate::db::has_remote_blocks(&raw_db);
        // Restrict REMOTE and coldstorage lookups strictly to keys that arrived
        // in THIS backup archive so stale rows from the previous DB can never
        // contaminate a fresh import.
        let imported_ref = &self.imported_keys;
        let resolver = |name: &str, _ty: i32| {
            let key = format!("remotes/{name}.local.bin");
            if !imported_ref.contains(&key) {
                return None;
            }
            self.kv.get(&key).ok().flatten().map(Bytes::from)
        };
        let opts = DecodeOptions {
            normalize: true,
            resolve_remote: if has_remote { Some(&resolver) } else { None },
            ..Default::default()
        };
        let mut db = match risusave::decode(&raw_db, &opts) {
            Ok(v) if v.is_obj() => v,
            Ok(_) => {
                return Err(ImportError {
                    message: "Backup database is not a RisuAI database. The file may be corrupted or encrypted. Your existing database was not replaced.".into(),
                    code: Some("BACKUP_DATABASE_UNREADABLE"),
                })
            }
            Err(e) => {
                return Err(ImportError {
                    message: format!("Backup database could not be decoded ({e}). The file may be corrupted or encrypted. Your existing database was not replaced."),
                    code: Some("BACKUP_DATABASE_UNREADABLE"),
                })
            }
        };
        // Free the raw compressed/uncompressed database.risudat buffer before
        // running normalizations and streaming rows to SQLite.
        drop(raw_db);

        ctx.normalize_imported_db(st, &mut db, &|k| imported_ref.contains(k));

        let plugin_obj = db.get("pluginCustomStorage").as_obj().filter(|o| !o.is_empty()).cloned();
        if plugin_obj.is_some() {
            db.set("pluginCustomStorage", Value::new_obj());
        }

        for (id, info) in self.legacy_info.clone() {
            if self.imported_inlays.contains(&id) && !self.imported_sidecars.contains(&id) {
                self.stage_sidecar(&id, &info)?;
            }
        }
        let imported = &self.imported_keys;
        let doc = &self.doc;
        let th = self.kv.threshold();
        self.kv
            .tx(|c| {
                raw::del_prefix(c, plugin_storage::PREFIX)?;
                if let Some(ref po) = plugin_obj {
                    let m = plugin_storage::write_from_obj_in(c, po)?;
                    if m.migrated {
                        log::info!("[PluginStorage] Migrated {} key(s), {:.1}MB from imported backup to kv", m.keys, m.bytes as f64 / 1048576.0);
                    }
                }
                doc.write_value_in(c, &db)?;
                for p in REPLACED_PREFIXES {
                    for k in raw::list(c, p)? {
                        if !imported.contains(&k) {
                            raw::del(c, &k)?;
                        }
                    }
                }
                // DB is already normalized inline with no unresolved REMOTE blocks;
                // mark migration done so post-import reload uses fast view-only / LazyRows.
                raw::set(c, crate::db::REMOTE_MIGRATION_MARKER, b"done", th)?;
                raw::del_prefix(c, IMPORT_PREV_PREFIX)?;
                let _ = c.execute_batch("DELETE FROM characters; DELETE FROM chats; DELETE FROM settings; DELETE FROM presets; DELETE FROM modules");
                Ok(())
            })
            .map_err(|e| ierr(e.to_string()))?;
        drop(plugin_obj);
        drop(db);

        // SQLite transaction is now durably committed: never delete newly
        // committed assets if `swap_inlays()` below fails, and invalidate the
        // old in-memory DB cache right away.
        self.created_keys.clear();
        self.backed_up_keys.clear();
        ctx.invalidate(st);

        self.swap_inlays()?;
        let _ = ctx.kv.gc_chunks();
        let _ = ctx.kv.checkpoint("TRUNCATE");
        let res = ImportResult {
            assets_restored: self.assets_restored,
            bytes_received: self.bytes_received,
            cold_storage_failed: st.last_cold_failed,
            plugin_storage_cold_failed: st.last_plugin_cold_failed,
        };
        log::info!(
            "[Backup Import] Complete: {} assets restored, {:.1}MB processed",
            res.assets_restored,
            res.bytes_received as f64 / 1048576.0
        );
        Ok(res)
    }

    /// Validate, commit the final transaction and swap the inlay folder.
    /// The caller then invalidates the DB cache and re-decodes.
    pub fn finish(mut self, incomplete: bool) -> Result<ImportResult, ImportError> {
        let r = self.finish_inner(incomplete);
        let _ = self.kv.lock().pragma_update(None, "synchronous", "NORMAL");
        if r.is_err() {
            self.rollback();
        }
        r
    }

    fn finish_inner(&mut self, incomplete: bool) -> Result<ImportResult, ImportError> {
        if self.encrypted {
            return Err(ImportError { message: ENCRYPTED_MESSAGE.into(), code: Some("BACKUP_ENCRYPTED") });
        }
        if incomplete || self.active_large.is_some() {
            return Err(ierr("Backup stream ended with incomplete entry"));
        }
        let Some(db) = self.take_db_bytes()? else { return Err(ierr("Backup does not contain database.risudat")) };
        match risusave::decode(&db, &DecodeOptions::default()) {
            Ok(v) if v.is_obj() => {}
            Ok(_) => {
                return Err(ImportError {
                    message: "Backup database is not a RisuAI database. The file may be corrupted or encrypted. Your existing database was not replaced.".into(),
                    code: Some("BACKUP_DATABASE_UNREADABLE"),
                })
            }
            Err(e) => {
                return Err(ImportError {
                    message: format!("Backup database could not be decoded ({e}). The file may be corrupted or encrypted. Your existing database was not replaced."),
                    code: Some("BACKUP_DATABASE_UNREADABLE"),
                })
            }
        }
        self.flush_batch()?;
        for (id, info) in self.legacy_info.clone() {
            if self.imported_inlays.contains(&id) && !self.imported_sidecars.contains(&id) {
                self.stage_sidecar(&id, &info)?;
            }
        }
        let imported = &self.imported_keys;
        let doc = &self.doc;
        let db = PreparedDoc::from_encoded(db);
        self.kv
            .tx(|c| {
                doc.write_in(c, &db)?;
                raw::del_prefix(c, plugin_storage::PREFIX)?;
                for p in REPLACED_PREFIXES {
                    for k in raw::list(c, p)? {
                        if !imported.contains(&k) {
                            raw::del(c, &k)?;
                        }
                    }
                }
                raw::del(c, crate::db::REMOTE_MIGRATION_MARKER)?;
                raw::del_prefix(c, IMPORT_PREV_PREFIX)?;
                let _ = c.execute_batch("DELETE FROM characters; DELETE FROM chats; DELETE FROM settings; DELETE FROM presets; DELETE FROM modules");
                Ok(())
            })
            .map_err(|e| ierr(e.to_string()))?;
        self.created_keys.clear();
        self.backed_up_keys.clear();
        self.swap_inlays()?;
        Ok(ImportResult { assets_restored: self.assets_restored, bytes_received: self.bytes_received, cold_storage_failed: 0, plugin_storage_cold_failed: 0 })
    }

    /// Failure path: drop rows created by committed batches, restore any
    /// overwritten pre-existing live KV rows, and remove staging dirs/spools.
    pub fn rollback(&mut self) {
        self.active_large = None;
        self.pending.clear();
        let created: Vec<String> = self.created_keys.drain().collect();
        let had_backups = !self.backed_up_keys.is_empty();
        self.backed_up_keys.clear();
        if !created.is_empty() || had_backups {
            let _ = self.kv.tx(|c| {
                for k in &created {
                    raw::del(c, k)?;
                }
                restore_backed_up_kv_in(c)?;
                Ok(())
            });
            let _ = self.kv.gc_chunks();
        }
        let _ = std::fs::remove_file(&self.db_spool_path);
        let _ = std::fs::remove_file(&self.entry_spool_path);
        let _ = std::fs::remove_dir_all(&self.staging);
        let _ = std::fs::remove_dir_all(&self.backup_inlays);
    }

    pub fn abort(mut self) {
        self.rollback();
    }
}

impl Drop for Importer {
    fn drop(&mut self) {
        self.active_large = None;
        if !self.created_keys.is_empty() || !self.backed_up_keys.is_empty() {
            self.rollback();
        } else {
            let _ = std::fs::remove_file(&self.db_spool_path);
            let _ = std::fs::remove_file(&self.entry_spool_path);
        }
    }
}

/// After a committed import: re-decode (migrations) and rebuild the store.
pub fn after_import(ctx: &DbCtx, st: &mut DbState, result: &mut ImportResult) {
    ctx.invalidate(st);
    if let Ok(Some(raw)) = ctx.doc.read_encoded() {
        match ctx.decode_with_persistent_ids(st, Bytes::from(raw), false) {
            Ok(db) => {
                result.cold_storage_failed = st.last_cold_failed;
                result.plugin_storage_cold_failed = st.last_plugin_cold_failed;
                ctx.init_chat_store_from_disk(st, db);
            }
            Err(e) => log::warn!("[Backup Import] post-import decode failed: {e}"),
        }
    }
    let _ = ctx.kv.checkpoint("TRUNCATE");
    log::info!("[Backup Import] Complete: {} assets restored, {:.1}MB processed", result.assets_restored, result.bytes_received as f64 / 1048576.0);
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn frames_roundtrip() {
        let mut all = encode_entry("a.png", b"1234");
        all.extend(encode_entry("database.risudat", &[9u8; 100]));
        let mut p = FrameParser::default();
        let mut got = Vec::new();
        for ch in all.chunks(3) {
            p.push(ch);
            while let Some(e) = p.next_entry() {
                got.push(e);
            }
        }
        assert_eq!(got.len(), 2);
        assert_eq!(got[1].1.len(), 100);
        assert_eq!(p.remaining(), 0);
    }
    #[test]
    fn names() {
        assert_eq!(resolve_storage_key("x.png").unwrap(), "assets/x.png");
        assert!(resolve_storage_key("a/b.png").is_err());
        assert_eq!(resolve_storage_key("coldstorage_12345678-1234-1234-1234-123456789abc.json").unwrap(), "coldstorage/12345678-1234-1234-1234-123456789abc");
        // one backslash matches; a JSON-escaped `\\` does not (same as the JS regex)
        assert_eq!(asset_refs_in_text(r#"{"a":"assets/abc-1.png x assets\q_2.webp assets\\r.png assets/.no"}"#), vec!["assets/abc-1.png", r"assets\q_2.webp"]);
    }
    #[test]
    fn stream_parser_small_large_and_fail_fast() {
        let mut all = encode_entry("a.png", b"1234");
        all.extend(encode_entry("big.bin", &[7u8; 40]));
        all.extend(encode_entry("database.risudat", &[9u8; 25]));
        let mut p = StreamFrameParser::with_spill_bytes(16);
        let mut events = Vec::new();
        for ch in all.chunks(5) {
            p.feed(Bytes::copy_from_slice(ch), &mut events).unwrap();
        }
        assert!(p.is_at_boundary());
        // Small entry
        assert!(matches!(&events[0], StreamEvent::Small { name, data } if name == "a.png" && &data[..] == b"1234"));
        // Large asset streamed
        assert!(matches!(&events[1], StreamEvent::LargeStart { name, total_len: 40 } if name == "big.bin"));
        // Corrupt header (huge name_len) fails immediately on first 4 bytes without buffering
        let mut bad = StreamFrameParser::default();
        let mut out = Vec::new();
        let err = bad.feed(Bytes::from_static(&[0xff, 0xff, 0xff, 0x7f]), &mut out);
        assert!(err.is_err());
    }
    #[test]
    fn disk_headroom_scales_for_multi_gb() {
        // 9 GiB archive requires ~10.75 GiB instead of 18 GiB
        let nine_gib = 9u64 * 1024 * 1024 * 1024;
        let req = required_import_disk_bytes(nine_gib);
        assert!(req > nine_gib);
        assert!(req < 11 * 1024 * 1024 * 1024);
        // Small archive stays capped at 2x
        assert_eq!(required_import_disk_bytes(1024), 2048);
    }
}
