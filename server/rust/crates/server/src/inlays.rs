//! Inlay images: files in `save/inlays/` — `<id>.<ext>` + `<id>.meta.json`
//! sidecar, derived thumbnails in `.thumbs/`, the legacy kv rows
//! (`inlay/`, `inlay_info/`, `inlay_thumb/`) and the one-time kv → file
//! migration. server.cjs 1689-2041.
//!
//! **Public API (확정, PORTING.md 0절 "에셋·인레이 API")**: [`InlayStore`]
//! (`InlayStore::new(&save_dir)`, cheap, no state):
//! - `list()` → [`InlayEntry`] (id, ext, path, size, mtime) — listInlayFiles + stat
//! - `resolve(id)`, `read(id)` → [`InlayFile`], `read_sidecar(id)` → [`Sidecar`]
//! - `write(id, ext, bytes, &Sidecar)`, `write_sidecar(id, &Sidecar)`, `delete(id)` (file + thumb + sidecar)
//! - `total_bytes()` (sumInlayFsBytes), `sidecar_path(id)`, `file_path(id, ext)`, `dir()`
//! - raw-name level for sync/backup: `list_raw()` (name, size), `read_raw(name)`,
//!   `write_raw_if_missing(name, bytes)` (also repairs empty files)
//! - kv payload shapes: `asset_payload(kv, id)` (/api/read `inlay/<id>`),
//!   `info_payload(kv, id)` (`inlay_info/<id>`), `migrate_to_fs(kv)`.
//! All calls are blocking file I/O — run them on the blocking pool.

use crate::jsjson;
use crate::kv::Kv;
use crate::value::{Obj, Value};
use base64::Engine;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static INLAY_GEN: AtomicU64 = AtomicU64::new(1);

fn bump_inlay_gen() {
    INLAY_GEN.fetch_add(1, Ordering::AcqRel);
}

pub const MIGRATION_MARKER: &str = ".migrated_to_fs";
pub const THUMB_DIR: &str = ".thumbs";

/// `isSafeInlayId`, stricter: besides Node's rules (non-empty, no NUL, `/`,
/// `\`, not `.`/`..`) also rejects `:` (NTFS streams), control characters,
/// Windows-forbidden `<>"|?*`, trailing dot/space and DOS device names, so
/// an id can never name something outside one plain file in `save/inlays`
/// on any platform (data folders move between Windows and Android).
pub fn is_safe_id(id: &str) -> bool {
    if id.is_empty() || id == "." || id == ".." {
        return false;
    }
    if id.chars().any(|c| matches!(c, '\0' | '/' | '\\' | ':' | '<' | '>' | '"' | '|' | '?' | '*') || (c as u32) < 0x20) {
        return false;
    }
    if id.ends_with('.') || id.ends_with(' ') {
        return false;
    }
    let stem = id.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
    let reserved = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$")
        || ((stem.starts_with("COM") || stem.starts_with("LPT")) && stem.len() == 4 && matches!(stem.as_bytes()[3], b'0'..=b'9'));
    !reserved
}

/// JS `String.prototype.trim` whitespace.
pub fn is_js_space(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\u{b}' | '\u{c}' | '\r' | ' ' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}' | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}')
}

pub fn js_trim(s: &str) -> &str {
    s.trim_matches(is_js_space)
}

/// `normalizeInlayExt` (non-strings → "bin").
pub fn normalize_ext(ext: Option<&str>) -> String {
    let Some(e) = ext else { return "bin".into() };
    let lower = js_trim(e).to_lowercase();
    let n: String = lower.trim_start_matches('.').chars().filter(|c| !matches!(c, '/' | '\\' | '\0')).collect();
    if n.is_empty() {
        "bin".into()
    } else {
        n
    }
}

/// `path.extname(name).slice(1)` for a bare file name.
pub fn extname(name: &str) -> &str {
    match name.rfind('.') {
        Some(i) if name[..i].bytes().any(|b| b != b'.') => &name[i + 1..],
        _ => "",
    }
}

/// Normalized sidecar (`<id>.meta.json`, also the `inlay_info/` shape).
#[derive(Debug, Clone, PartialEq)]
pub struct Sidecar {
    pub ext: String,
    pub name: String,
    pub kind: String,
    pub height: Option<f64>,
    pub width: Option<f64>,
}

impl Sidecar {
    /// From a parsed JSON value, filling defaults like Node
    /// (`name` → id, `type` → "image", numbers only for width/height).
    pub fn from_value(v: &Value, id: &str) -> Sidecar {
        Sidecar {
            ext: normalize_ext(v.get("ext").as_str()),
            name: v.get("name").as_str().unwrap_or(id).to_string(),
            kind: v.get("type").as_str().unwrap_or("image").to_string(),
            height: v.get("height").as_f64(),
            width: v.get("width").as_f64(),
        }
    }
    pub fn to_value(&self) -> Value {
        let mut o = Obj::new();
        o.insert("ext", Value::str(&self.ext));
        o.insert("name", Value::str(&self.name));
        o.insert("type", Value::str(&self.kind));
        if let Some(h) = self.height {
            o.insert("height", Value::Num(h));
        }
        if let Some(w) = self.width {
            o.insert("width", Value::Num(w));
        }
        Value::from(o)
    }
    /// `JSON.stringify(sidecar)` bytes.
    pub fn to_json(&self) -> Vec<u8> {
        jsjson::to_vec(&self.to_value())
    }
}

#[derive(Debug, Clone)]
pub struct InlayEntry {
    pub id: String,
    pub ext: String,
    pub path: PathBuf,
    pub size: u64,
    pub mtime_ms: f64,
}

#[derive(Debug)]
pub struct InlayFile {
    pub bytes: Vec<u8>,
    /// Extension of the actual file name (normalized).
    pub ext: String,
    pub path: PathBuf,
    pub mtime_ms: f64,
    pub size: u64,
    pub mime: String,
}

pub fn mtime_ms(md: &std::fs::Metadata) -> f64 {
    md.modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

/// `getMimeFromExt(ext, buffer)`.
pub fn mime_from_ext(ext: &str, head: &[u8], total_len: usize) -> &'static str {
    crate::assets::ext_mime(&normalize_ext(Some(ext))).unwrap_or_else(|| crate::assets::detect_mime(head, total_len))
}

/// `encodeDataUri`.
pub fn encode_data_uri(bytes: &[u8], mime: &str) -> String {
    let mime = if mime.is_empty() { "application/octet-stream" } else { mime };
    format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// `decodeDataUri(...).buffer` (Node's lenient base64).
pub fn decode_data_uri(v: &Value) -> Result<Vec<u8>, String> {
    let Some(s) = v.as_str().filter(|s| s.starts_with("data:")) else { return Err("Invalid data URI".into()) };
    let Some(comma) = s.find(',') else { return Err("Malformed data URI".into()) };
    Ok(crate::auth::node_b64url_decode(&s[comma + 1..]))
}

/// The bytes a JSON inlay payload (`inlay/<id>` write body or legacy kv row)
/// carries: UTF-8 text for `type: "signature"`, else the data URI's bytes.
pub fn payload_bytes(parsed: &Value) -> Result<(Vec<u8>, Sidecar), String> {
    let kind = parsed.get("type").as_str().unwrap_or("image").to_string();
    let bytes = if kind == "signature" { parsed.get("data").as_str().unwrap_or("").as_bytes().to_vec() } else { decode_data_uri(parsed.get("data"))? };
    Ok((bytes, Sidecar { ext: normalize_ext(parsed.get("ext").as_str()), name: String::new(), kind, height: parsed.get("height").as_f64(), width: parsed.get("width").as_f64() }))
}

#[derive(Clone, Debug)]
pub struct InlayStore {
    dir: PathBuf,
}

fn invalid_id(id: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, format!("Invalid inlay id: {id}"))
}

impl InlayStore {
    pub fn new(save_dir: &Path) -> InlayStore {
        InlayStore { dir: save_dir.join("inlays") }
    }
    /// Process-wide generation bumped on every inlay file write/delete.
    pub fn generation() -> u64 {
        INLAY_GEN.load(Ordering::Acquire)
    }
    pub fn bump_generation() {
        INLAY_GEN.fetch_add(1, Ordering::Release);
    }
    pub fn dir(&self) -> &Path {
        &self.dir
    }
    pub fn thumb_dir(&self) -> PathBuf {
        self.dir.join(THUMB_DIR)
    }
    pub fn ensure_dir(&self) -> io::Result<()> {
        std::fs::create_dir_all(&self.dir)
    }

    /// `getInlayFilePath` (Err = "Invalid inlay id: …").
    pub fn file_path(&self, id: &str, ext: &str) -> io::Result<PathBuf> {
        if !is_safe_id(id) {
            return Err(invalid_id(id));
        }
        Ok(self.dir.join(format!("{id}.{}", normalize_ext(Some(ext)))))
    }
    pub fn sidecar_path(&self, id: &str) -> io::Result<PathBuf> {
        if !is_safe_id(id) {
            return Err(invalid_id(id));
        }
        Ok(self.dir.join(format!("{id}.meta.json")))
    }
    /// `.thumbs/<id>.<floor(mtimeMs)>-<size>.webp`.
    pub fn thumb_path(&self, id: &str, mtime_ms: f64, size: u64) -> io::Result<PathBuf> {
        if !is_safe_id(id) {
            return Err(invalid_id(id));
        }
        Ok(self.thumb_dir().join(format!("{id}.{}-{size}.webp", mtime_ms.floor() as i64)))
    }

    /// `readInlaySidecar` (None = missing or unreadable).
    pub fn read_sidecar(&self, id: &str) -> Option<Sidecar> {
        let raw = std::fs::read(self.sidecar_path(id).ok()?).ok()?;
        let v = jsjson::parse(&raw).ok()?;
        Some(Sidecar::from_value(&v, id))
    }

    pub fn write_sidecar(&self, id: &str, info: &Sidecar) -> io::Result<()> {
        self.ensure_dir()?;
        let target = self.sidecar_path(id)?;
        let partial = self.dir.join(format!(".partial-{}", uuid::Uuid::new_v4()));
        if let Err(e) = std::fs::write(&partial, info.to_json()).and_then(|_| std::fs::rename(&partial, target)) {
            let _ = std::fs::remove_file(partial);
            return Err(e);
        }
        bump_inlay_gen();
        Ok(())
    }

    /// Called under storage_queue after verifying the original. Only remove
    /// that file once both the complete WebP and its sidecar have landed.
    /// A different WebP with this id may have arrived from another device.
    pub(crate) fn publish_compressed(&self, source: &InlayEntry, bytes: &[u8], info: &Sidecar) -> io::Result<bool> {
        let target = self.file_path(&source.id, "webp")?;
        if target.try_exists()? || !self.write_raw_if_missing(&format!("{}.webp", source.id), bytes)? {
            return Ok(false);
        }
        if let Err(e) = self.write_sidecar(&source.id, info) {
            let _ = std::fs::remove_file(target);
            bump_inlay_gen();
            return Err(e);
        }
        let old_thumb = self.thumb_path(&source.id, source.mtime_ms, source.size)?;
        let _ = std::fs::remove_file(old_thumb);
        std::fs::remove_file(&source.path)?;
        bump_inlay_gen();
        Ok(true)
    }

    /// File names in the folder (sorted by bytes on Unix like libuv's
    /// scandir; directory order on Windows, like Node there).
    fn dir_files(&self) -> io::Result<Vec<(String, std::fs::Metadata)>> {
        let mut out = Vec::new();
        for e in std::fs::read_dir(&self.dir)? {
            let Ok(e) = e else { continue };
            let Ok(name) = e.file_name().into_string() else { continue };
            let Ok(ft) = e.file_type() else { continue };
            if !ft.is_file() {
                continue;
            }
            let Ok(md) = e.metadata() else { continue };
            out.push((name, md));
        }
        #[cfg(unix)]
        out.sort_by(|a, b| a.0.as_bytes().cmp(b.0.as_bytes()));
        Ok(out)
    }

    /// `resolveInlayFilePath`: sidecar's extension, else the first
    /// `<id>.*` file that is not the sidecar.
    pub fn resolve(&self, id: &str) -> Option<PathBuf> {
        if !is_safe_id(id) {
            return None;
        }
        if let Some(sc) = self.read_sidecar(id) {
            if let Ok(p) = self.file_path(id, &sc.ext) {
                if p.exists() {
                    return Some(p);
                }
            }
        }
        let prefix = format!("{id}.");
        let side = format!("{id}.meta.json");
        let files = self.dir_files().ok()?;
        files.into_iter().find(|(n, _)| n.starts_with(&prefix) && *n != side).map(|(n, _)| self.dir.join(n))
    }

    /// Stat of the resolved file: (path, normalized ext of its name, size, mtime ms).
    pub fn stat(&self, id: &str) -> Option<(PathBuf, String, u64, f64)> {
        let p = self.resolve(id)?;
        let md = std::fs::metadata(&p).ok()?;
        let name = p.file_name()?.to_string_lossy().into_owned();
        Some((p, normalize_ext(Some(extname(&name))), md.len(), mtime_ms(&md)))
    }

    /// `readInlayFile`.
    pub fn read(&self, id: &str) -> io::Result<Option<InlayFile>> {
        let Some((path, ext, _, _)) = self.stat(id) else { return Ok(None) };
        let bytes = match std::fs::read(&path) {
            Ok(b) => b,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(e) => return Err(e),
        };
        let md = std::fs::metadata(&path)?;
        let mime = mime_from_ext(&ext, &bytes[..bytes.len().min(12)], bytes.len()).to_string();
        Ok(Some(InlayFile { size: bytes.len() as u64, bytes, ext, path, mtime_ms: mtime_ms(&md), mime }))
    }

    /// Head bytes + facts of the resolved file without reading it whole.
    pub fn head(&self, id: &str) -> Option<(PathBuf, String, u64, f64, String)> {
        use std::io::Read;
        let (path, ext, size, mtime) = self.stat(id)?;
        let mut head = [0u8; 12];
        let mut n = 0;
        if let Ok(mut f) = std::fs::File::open(&path) {
            while n < 12 {
                match f.read(&mut head[n..]) {
                    Ok(0) | Err(_) => break,
                    Ok(k) => n += k,
                }
            }
        }
        let mime = mime_from_ext(&ext, &head[..n], size as usize).to_string();
        Some((path, ext, size, mtime, mime))
    }

    /// `listInlayFiles` with sizes and mtimes.
    pub fn list(&self) -> io::Result<Vec<InlayEntry>> {
        self.ensure_dir()?;
        let mut out = Vec::new();
        for (name, md) in self.dir_files()? {
            if name == MIGRATION_MARKER || name.ends_with(".meta.json") {
                continue;
            }
            let (id_raw, ext_raw) = match name.rfind('.') {
                Some(i) if i > 0 => (&name[..i], &name[i + 1..]),
                _ => (name.as_str(), ""),
            };
            let ext = normalize_ext(Some(ext_raw));
            let id = id_raw.to_string();
            if !is_safe_id(&id) {
                continue;
            }
            out.push(InlayEntry { path: self.dir.join(&name), id, ext, size: md.len(), mtime_ms: mtime_ms(&md) });
        }
        Ok(out)
    }

    /// `sumInlayFsBytes`: listed files + their sidecars.
    pub fn total_bytes(&self) -> u64 {
        let Ok(list) = self.list() else { return 0 };
        list.iter()
            .map(|e| e.size + self.sidecar_path(&e.id).ok().and_then(|p| std::fs::metadata(p).ok()).map(|m| m.len()).unwrap_or(0))
            .sum()
    }

    /// `deleteInlayRawFile`: the resolved file and its current thumbnail.
    pub fn delete_raw(&self, id: &str) {
        let Some(p) = self.resolve(id) else { return };
        if let Ok(md) = std::fs::metadata(&p) {
            if let Ok(t) = self.thumb_path(id, mtime_ms(&md), md.len()) {
                let _ = std::fs::remove_file(t);
            }
        }
        if std::fs::remove_file(p).is_ok() {
            bump_inlay_gen();
        }
    }

    /// `deleteInlayFile`: file, thumbnail, sidecar (Err only for an unsafe id).
    pub fn delete(&self, id: &str) -> io::Result<()> {
        self.delete_raw(id);
        if std::fs::remove_file(self.sidecar_path(id)?).is_ok() {
            bump_inlay_gen();
        }
        Ok(())
    }

    /// `writeInlayFile`: replaces any previous file of this id (any ext),
    /// then writes the sidecar with `ext` forced to the file's extension.
    pub fn write(&self, id: &str, ext: &str, bytes: &[u8], info: &Sidecar) -> io::Result<()> {
        self.ensure_dir()?;
        self.delete_raw(id);
        let ext = normalize_ext(Some(ext));
        std::fs::write(self.file_path(id, &ext)?, bytes)?;
        bump_inlay_gen();
        let mut sc = info.clone();
        sc.ext = ext;
        self.write_sidecar(id, &sc)
    }

    // ── raw file names (sync union / backup) ──

    /// sync `isInlayName`: data files and sidecars, never thumbnails,
    /// markers, partial files or paths. Allows the same safe filename set
    /// as `is_safe_id` (including Unicode, spaces, and leading `_`), while
    /// excluding dot-prefixed internal entries (`.thumbs`, `.migrated_to_fs`, `.partial-*`).
    pub fn is_raw_name(name: &str) -> bool {
        !name.starts_with('.') && is_safe_id(name)
    }

    /// `(file name, bytes)` of every raw-name file (sync `listInlays`).
    pub fn list_raw(&self) -> io::Result<Vec<(String, u64)>> {
        match self.dir_files() {
            Ok(v) => Ok(v.into_iter().filter(|(n, _)| Self::is_raw_name(n)).map(|(n, m)| (n, m.len())).collect()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(e) => Err(e),
        }
    }

    /// Cheap summary `(count, total_bytes, max_mtime_ms)` of raw-name inlay files
    /// so `sync_version()` detects added/changed inlay files without reading bodies or sorting.
    pub fn summary_raw(&self) -> io::Result<(u64, u64, u64)> {
        let rd = match std::fs::read_dir(&self.dir) {
            Ok(r) => r,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok((0, 0, 0)),
            Err(e) => return Err(e),
        };
        let mut count = 0u64;
        let mut bytes = 0u64;
        let mut max_mt = 0u64;
        for entry in rd.flatten() {
            let n = entry.file_name().to_string_lossy().into_owned();
            if !Self::is_raw_name(&n) {
                continue;
            }
            let Ok(m) = entry.metadata() else { continue };
            if !m.is_file() {
                continue;
            }
            count += 1;
            bytes = bytes.saturating_add(m.len());
            let mt = mtime_ms(&m).max(0.0) as u64;
            if mt > max_mt {
                max_mt = mt;
            }
        }
        Ok((count, bytes, max_mt))
    }

    pub fn read_raw(&self, name: &str) -> io::Result<Option<Vec<u8>>> {
        if !Self::is_raw_name(name) {
            return Ok(None);
        }
        match std::fs::read(self.dir.join(name)) {
            Ok(b) => Ok(Some(b)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// Store a raw file unless a non-empty file with that name already exists
    /// (written under a unique temp name listings skip, then atomically linked
    /// or renamed). An existing 0-byte regular file is repaired when `bytes` is
    /// non-empty; valid non-empty data is never replaced. True = written.
    pub fn write_raw_if_missing(&self, name: &str, bytes: &[u8]) -> io::Result<bool> {
        if !Self::is_raw_name(name) {
            return Ok(false);
        }
        self.ensure_dir()?;
        self.write_raw_if_missing_unchecked_dir(name, bytes)
    }

    fn write_raw_if_missing_unchecked_dir(&self, name: &str, bytes: &[u8]) -> io::Result<bool> {
        use std::sync::Mutex;
        static RAW_WRITE_LOCK: Mutex<()> = Mutex::new(());

        enum TargetState {
            Missing,
            EmptyFile,
            KeepExisting,
        }
        let inspect = |path: &Path| -> io::Result<TargetState> {
            match std::fs::symlink_metadata(path) {
                Ok(md) => {
                    if md.is_file() && md.len() == 0 {
                        Ok(TargetState::EmptyFile)
                    } else {
                        Ok(TargetState::KeepExisting)
                    }
                }
                Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(TargetState::Missing),
                Err(e) => Err(e),
            }
        };

        let target = self.dir.join(name);
        match inspect(&target)? {
            TargetState::KeepExisting => return Ok(false),
            TargetState::EmptyFile if bytes.is_empty() => return Ok(false),
            TargetState::Missing | TargetState::EmptyFile => {}
        }

        let partial = self.dir.join(format!(".partial-{}", uuid::Uuid::new_v4()));
        let mut moved = false;
        let r = (|| -> io::Result<bool> {
            std::fs::write(&partial, bytes)?;
            let _guard = RAW_WRITE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
            match inspect(&target)? {
                TargetState::KeepExisting => Ok(false),
                TargetState::EmptyFile if bytes.is_empty() => Ok(false),
                TargetState::Missing => match std::fs::hard_link(&partial, &target) {
                    Ok(()) => {
                        bump_inlay_gen();
                        Ok(true)
                    }
                    Err(e) if e.kind() == io::ErrorKind::AlreadyExists => match inspect(&target)? {
                        TargetState::EmptyFile if !bytes.is_empty() => {
                            std::fs::rename(&partial, &target)?;
                            moved = true;
                            bump_inlay_gen();
                            Ok(true)
                        }
                        _ => Ok(false),
                    },
                    Err(_) => match inspect(&target)? {
                        TargetState::Missing => {
                            std::fs::rename(&partial, &target)?;
                            moved = true;
                            bump_inlay_gen();
                            Ok(true)
                        }
                        TargetState::EmptyFile if !bytes.is_empty() => {
                            std::fs::rename(&partial, &target)?;
                            moved = true;
                            bump_inlay_gen();
                            Ok(true)
                        }
                        _ => Ok(false),
                    },
                },
                TargetState::EmptyFile => {
                    std::fs::rename(&partial, &target)?;
                    moved = true;
                    bump_inlay_gen();
                    Ok(true)
                }
            }
        })();
        if !moved {
            let _ = std::fs::remove_file(&partial);
        }
        r
    }

    /// Batch version of [`write_raw_if_missing`] that ensures the directory once.
    pub fn write_raw_many_if_missing(&self, items: &[(String, bytes::Bytes)]) -> io::Result<u64> {
        if items.is_empty() {
            return Ok(0);
        }
        self.ensure_dir()?;
        let mut written = 0u64;
        for (name, value) in items {
            if Self::is_raw_name(name) && self.write_raw_if_missing_unchecked_dir(name, value)? {
                written += 1;
            }
        }
        Ok(written)
    }

    // ── kv payload shapes ──

    /// `readInlayLegacyInfo`: normalized `inlay_info/<id>` kv row.
    pub fn legacy_info(kv: &Kv, id: &str) -> Option<Sidecar> {
        let raw = kv.get(&format!("inlay_info/{id}")).ok()??;
        if raw.is_empty() {
            return None;
        }
        let v = jsjson::parse(&raw).ok()?;
        Some(Sidecar::from_value(&v, id))
    }

    /// `readInlayInfoPayload`: sidecar, else normalized legacy kv info, else the raw kv row.
    pub fn info_payload(&self, kv: &Kv, id: &str) -> Option<Vec<u8>> {
        if let Some(s) = self.read_sidecar(id) {
            return Some(s.to_json());
        }
        if let Some(s) = Self::legacy_info(kv, id) {
            return Some(s.to_json());
        }
        kv.get(&format!("inlay_info/{id}")).ok().flatten()
    }

    /// `readInlayAssetPayload`: `{ext,name,type,height,width,data}` JSON of
    /// the file (data URI, or the text for signatures). None = no file.
    pub fn asset_payload(&self, kv: &Kv, id: &str) -> io::Result<Option<Vec<u8>>> {
        let Some(file) = self.read(id)? else { return Ok(None) };
        let sc = self.read_sidecar(id).or_else(|| Self::legacy_info(kv, id));
        let info = Sidecar {
            ext: sc.as_ref().map(|s| s.ext.clone()).filter(|e| !e.is_empty()).unwrap_or_else(|| file.ext.clone()),
            name: sc.as_ref().map(|s| s.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| id.to_string()),
            kind: sc.as_ref().map(|s| s.kind.clone()).filter(|k| !k.is_empty()).unwrap_or_else(|| "image".into()),
            height: sc.as_ref().and_then(|s| s.height),
            width: sc.as_ref().and_then(|s| s.width),
        };
        // Same caveat as Node: `height: 0` survives (`sidecar?.height`), a
        // falsy name/type/ext falls back.
        let data = if info.kind == "signature" { String::from_utf8_lossy(&file.bytes).into_owned() } else { encode_data_uri(&file.bytes, &file.mime) };
        let mut v = info.to_value();
        v.set("data", Value::from(data));
        Ok(Some(jsjson::to_vec(&v)))
    }

    /// `migrateInlaysToFilesystem`: move legacy `inlay/<id>` kv rows to files
    /// once (marker `inlays/.migrated_to_fs`).
    pub fn migrate_to_fs(&self, kv: &Kv) -> io::Result<usize> {
        self.ensure_dir()?;
        let marker = self.dir.join(MIGRATION_MARKER);
        if marker.exists() {
            return Ok(0);
        }
        let keys = kv.list(Some("inlay/")).map_err(io::Error::other)?;
        let mut moved = 0;
        let del3 = |id: &str, key: &str| {
            let _ = kv.del(key);
            let _ = kv.del(&format!("inlay_thumb/{id}"));
            let _ = kv.del(&format!("inlay_info/{id}"));
        };
        for key in keys {
            let id = &key["inlay/".len()..];
            if !is_safe_id(id) {
                continue;
            }
            if self.stat(id).is_some() {
                del3(id, &key);
                continue;
            }
            let Ok(Some(value)) = kv.get(&key) else { continue };
            if value.is_empty() {
                continue;
            }
            let r = (|| -> Result<(), String> {
                let parsed = jsjson::parse(&value)?;
                let (bytes, mut sc) = payload_bytes(&parsed)?;
                let info = match Self::legacy_info(kv, id) {
                    Some(l) => l,
                    None => {
                        sc.name = parsed.get("name").as_str().unwrap_or(id).to_string();
                        sc
                    }
                };
                let ext = normalize_ext(parsed.get("ext").as_str());
                self.write(id, &ext, &bytes, &info).map_err(|e| e.to_string())
            })();
            match r {
                Ok(()) => {
                    del3(id, &key);
                    moved += 1;
                }
                Err(e) => log::warn!("[InlayFS] Failed to migrate {key}: {e}"),
            }
        }
        std::fs::write(&marker, crate::kv::httpdate_iso(std::time::SystemTime::now()))?;
        Ok(moved)
    }
}

// ── free-function shapes requested by the maintenance group (12절) ──

/// `listInlayFiles` (+ size, mtime) of `<save_dir>/inlays`.
pub fn list_files(save_dir: &Path) -> io::Result<Vec<InlayEntry>> {
    InlayStore::new(save_dir).list()
}
/// `getInlaySidecarPath`.
pub fn sidecar_path(save_dir: &Path, id: &str) -> io::Result<PathBuf> {
    InlayStore::new(save_dir).sidecar_path(id)
}
/// `deleteInlayFile`: file + its thumbnail + sidecar (missing = no-op).
pub fn delete_file(save_dir: &Path, id: &str) -> io::Result<()> {
    InlayStore::new(save_dir).delete(id)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("risupost-inlay-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }
    #[test]
    fn ids_and_exts() {
        assert!(is_safe_id("3f2a-uuid"));
        for bad in ["", ".", "..", "a/b", "a\\b", "a\0", "c:x", "CON", "nul.txt", "com1", "a.", "x?"] {
            assert!(!is_safe_id(bad), "{bad:?}");
        }
        assert!(is_safe_id("..a") && is_safe_id("com10") && is_safe_id("console"));
        assert_eq!(normalize_ext(Some(" .PNG ")), "png");
        assert_eq!(normalize_ext(Some("a/b")), "ab");
        assert_eq!(normalize_ext(Some("...")), "bin");
        assert_eq!(normalize_ext(None), "bin");
        assert_eq!(extname("a.b.png"), "png");
        assert_eq!(extname(".hidden"), "");
        assert_eq!(extname("noext"), "");
        assert_eq!(extname("a."), "");
    }
    #[test]
    fn store_roundtrip() {
        let save = tmp("rt");
        let st = InlayStore::new(&save);
        let kv = Kv::open_in_memory(1 << 24).unwrap();
        let sc = Sidecar { ext: "png".into(), name: "pic".into(), kind: "image".into(), height: Some(2.0), width: None };
        st.write("id1", "PNG", b"\x89PNG\r\n\x1a\n0000", &sc).unwrap();
        assert_eq!(std::fs::read_to_string(st.sidecar_path("id1").unwrap()).unwrap(), r#"{"ext":"png","name":"pic","type":"image","height":2}"#);
        let l = st.list().unwrap();
        assert_eq!(l.len(), 1);
        assert_eq!((l[0].id.as_str(), l[0].ext.as_str(), l[0].size), ("id1", "png", 12));
        let p = String::from_utf8(st.asset_payload(&kv, "id1").unwrap().unwrap()).unwrap();
        assert!(p.starts_with(r#"{"ext":"png","name":"pic","type":"image","height":2,"data":"data:image/png;base64,"#), "{p}");
        // replace with another extension: the old file goes
        st.write("id1", "webp", b"RIFF", &sc).unwrap();
        assert!(!save.join("inlays/id1.png").exists());
        assert_eq!(st.list().unwrap()[0].ext, "webp");
        assert_eq!(st.list_raw().unwrap().len(), 2);
        assert!(st.write_raw_if_missing("other.gif", b"GIF").unwrap());
        assert!(!st.write_raw_if_missing("other.gif", b"XXX").unwrap());
        assert!(!st.write_raw_if_missing(".thumbs", b"XXX").unwrap());
        st.delete("id1").unwrap();
        assert!(st.resolve("id1").is_none());
        assert!(st.delete("a/b").is_err());
        let _ = std::fs::remove_dir_all(&save);
    }
    #[test]
    fn migration() {
        let save = tmp("mig");
        let st = InlayStore::new(&save);
        let kv = Kv::open_in_memory(1 << 24).unwrap();
        kv.set("inlay/m1", br#"{"data":"data:image/png;base64,AAEC","ext":"png","name":"n","type":"image"}"#).unwrap();
        kv.set("inlay/s1", br#"{"data":"hello","type":"signature","ext":"txt"}"#).unwrap();
        kv.set("inlay_info/m1", br#"{"ext":"png","name":"legacy","type":"image","width":5}"#).unwrap();
        assert_eq!(st.migrate_to_fs(&kv).unwrap(), 2);
        assert_eq!(std::fs::read(save.join("inlays/m1.png")).unwrap(), vec![0, 1, 2]);
        assert_eq!(std::fs::read(save.join("inlays/s1.txt")).unwrap(), b"hello");
        assert_eq!(st.read_sidecar("m1").unwrap().name, "legacy");
        assert!(kv.get("inlay/m1").unwrap().is_none() && kv.get("inlay_info/m1").unwrap().is_none());
        assert_eq!(st.migrate_to_fs(&kv).unwrap(), 0);
        let _ = std::fs::remove_dir_all(&save);
    }
    #[test]
    fn raw_names_and_summary() {
        assert!(InlayStore::is_raw_name("abc-123.png"));
        assert!(InlayStore::is_raw_name("_lead_underscore.webp"));
        assert!(InlayStore::is_raw_name("인레이 이미지.png"));
        assert!(InlayStore::is_raw_name("my file (1).meta.json"));
        for bad in ["", ".", "..", ".thumbs", ".migrated_to_fs", ".partial-1-a.png", "a/b.png", "..\\evil.png", "CON.png"] {
            assert!(!InlayStore::is_raw_name(bad), "{bad:?}");
        }
        let save = tmp("summary");
        let st = InlayStore::new(&save);
        assert_eq!(st.summary_raw().unwrap(), (0, 0, 0));
        assert!(st.write_raw_if_missing("인레이 이미지.png", b"12345").unwrap());
        assert!(st.write_raw_if_missing("_under.meta.json", b"{}").unwrap());
        let (c1, b1, m1) = st.summary_raw().unwrap();
        assert_eq!((c1, b1), (2, 7));
        assert!(m1 > 0);
        let _ = std::fs::remove_dir_all(&save);
    }

    #[test]
    fn write_raw_if_missing_repairs_empty_preserves_nonempty_and_handles_concurrency() {
        let save = tmp("empty-repair");
        let st = InlayStore::new(&save);

        // Missing file with empty payload is created once; subsequent empty payload is skipped.
        assert!(st.write_raw_if_missing("zero.png", b"").unwrap());
        assert!(!st.write_raw_if_missing("zero.png", b"").unwrap());
        assert_eq!(st.read_raw("zero.png").unwrap().as_deref(), Some(&b""[..]));

        // Existing 0-byte file is repaired by non-empty payload and generation bumps.
        let gen_before = InlayStore::generation();
        assert!(st.write_raw_if_missing("zero.png", b"valid-image").unwrap());
        assert!(InlayStore::generation() > gen_before);
        assert_eq!(st.read_raw("zero.png").unwrap().as_deref(), Some(&b"valid-image"[..]));

        // Existing non-empty file is never overwritten.
        assert!(!st.write_raw_if_missing("zero.png", b"clobber").unwrap());
        assert_eq!(st.read_raw("zero.png").unwrap().as_deref(), Some(&b"valid-image"[..]));

        // Concurrent repair race on a 0-byte file: exactly one writer wins, no partial files remain.
        std::fs::write(st.dir().join("race-zero.png"), b"").unwrap();
        let barrier = std::sync::Arc::new(std::sync::Barrier::new(8));
        let mut handles = Vec::new();
        for i in 0..8usize {
            let st_c = st.clone();
            let b_c = barrier.clone();
            handles.push(std::thread::spawn(move || {
                let payload = vec![b'A' + (i as u8); 4096];
                b_c.wait();
                st_c.write_raw_if_missing("race-zero.png", &payload).unwrap()
            }));
        }
        let winners: usize = handles.into_iter().map(|h| h.join().unwrap()).filter(|&ok| ok).count();
        assert_eq!(winners, 1);
        let got = st.read_raw("race-zero.png").unwrap().unwrap();
        assert_eq!(got.len(), 4096);
        assert!(got.iter().all(|&b| b == got[0]));

        // Concurrent creation race on a missing file: exactly one writer wins.
        let barrier2 = std::sync::Arc::new(std::sync::Barrier::new(8));
        let mut handles2 = Vec::new();
        for i in 0..8usize {
            let st_c = st.clone();
            let b_c = barrier2.clone();
            handles2.push(std::thread::spawn(move || {
                let payload = vec![b'a' + (i as u8); 4096];
                b_c.wait();
                st_c.write_raw_if_missing("race-new.png", &payload).unwrap()
            }));
        }
        let winners2: usize = handles2.into_iter().map(|h| h.join().unwrap()).filter(|&ok| ok).count();
        assert_eq!(winners2, 1);
        let got2 = st.read_raw("race-new.png").unwrap().unwrap();
        assert_eq!(got2.len(), 4096);
        assert!(got2.iter().all(|&b| b == got2[0]));

        assert!(std::fs::read_dir(st.dir()).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().starts_with(".partial-")));
        let _ = std::fs::remove_dir_all(&save);
    }
}
