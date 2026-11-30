//! Character-card / module containers, unpacked and packed on the server
//! (0.8.0 W4). The web UI keeps every *meaning* step (CCv1/v2/v3 conversion,
//! lorebooks, image re-encoding); this file only does what used to need the
//! whole file in the page's memory:
//!
//! - `.charx` (zip, optionally after a JPEG): [`import_zip`] follows fflate's
//!   streaming `Unzip` exactly as `CharXImporter` (src/ts/process/processzip.ts)
//!   drives it — local headers found by signature scan (no central directory),
//!   data-descriptor entries ended by the next signature, entry names latin1
//!   unless the UTF-8 flag is set, entries over 50 MiB dropped after reading,
//!   `card.json` / `module.risum` / other `.json` / assets.
//! - card PNG: [`import_png`] follows `PngChunk.readGenerator` + the loop in
//!   `importCharacterProcess` (File = stream rules, Uint8Array = buffer rules).
//! - `.risum`: [`parse_risum`] follows `readModule`; anything that function would
//!   reject or treat oddly is reported as [`RisumParse::Unusual`] so the page
//!   can run its own code on the original bytes.
//! - Writers for the export side: [`ZipOut`] (stored entries, sizes in the
//!   local header), [`PngOut`] (`PngChunk.streamWriter`, quirks included),
//!   [`RisumOut`].
//!
//! Assets are stored exactly like `saveAsset(data)`: key
//! `assets/<sha256 hex>.png`, value = the bytes (see [`AssetSink`]).

use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom, Write};

/// `MAX_ASSET_SIZE_BYTES` in processzip.ts. An entry strictly larger is dropped.
pub const MAX_ASSET_SIZE_BYTES: u64 = 50 * 1024 * 1024;

const SIG_LOCAL: u32 = 0x0403_4B50;
const SIG_DD: u32 = 0x0807_4B50;
const SIG_CD: u32 = 0x0201_4B50;

/// Resource limits for one import (bomb / oversized-field protection). The page
/// had none (it ran out of memory instead); these only refuse what would have
/// exhausted the device.
#[derive(Clone, Debug)]
pub struct Limits {
    /// Bytes produced by inflating, over the whole file (kept or not).
    pub max_inflated_total: u64,
    pub max_entries: usize,
    /// Largest single value held in memory (one PNG asset chunk, one risum
    /// asset, the trimmed PNG image, a module's main JSON).
    pub max_single_value: u64,
}

impl Default for Limits {
    fn default() -> Self {
        // 256 MiB per value: far above anything a card holds in one piece (charx entries over
        // 50 MiB are dropped anyway); a file needing more goes back to the page path.
        Limits { max_inflated_total: 8 << 30, max_entries: 200_000, max_single_value: 256 << 20 }
    }
}

#[derive(Debug)]
pub enum ImportError {
    /// The page's own code would fail (or behave oddly) on this file too: let it
    /// run on the original bytes so the user sees exactly the old result.
    Fallback(String),
    /// Refused to protect the server (limits). The page must not retry itself
    /// (it would run out of memory).
    Limit(String),
    Io(String),
    Storage(String),
}

impl std::fmt::Display for ImportError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ImportError::Fallback(m) => write!(f, "fallback: {m}"),
            ImportError::Limit(m) => write!(f, "limit: {m}"),
            ImportError::Io(m) => write!(f, "io: {m}"),
            ImportError::Storage(m) => write!(f, "storage: {m}"),
        }
    }
}

impl From<std::io::Error> for ImportError {
    fn from(e: std::io::Error) -> Self {
        ImportError::Io(e.to_string())
    }
}

/// Where unpacked assets go. `save` returns the asset path (`saveAsset`'s result).
pub trait AssetSink {
    fn save(&mut self, data: Vec<u8>) -> Result<String, String>;
}

/// `saveAsset(data)` key: `assets/<sha256>.png` (no file name given => png).
pub fn asset_key(data: &[u8]) -> String {
    format!("assets/{}.png", hex::encode(Sha256::digest(data)))
}

// ── random-access sources ────────────────────────────────────────────────

/// A byte source read at positions; out-of-range bytes do not exist.
pub trait Source {
    fn len(&self) -> u64;
    /// Fills as much of `buf` as is available from `pos`; returns the count.
    fn read_at(&mut self, pos: u64, buf: &mut [u8]) -> std::io::Result<usize>;
}

pub struct SliceSource<'a>(pub &'a [u8]);

impl Source for SliceSource<'_> {
    fn len(&self) -> u64 {
        self.0.len() as u64
    }
    fn read_at(&mut self, pos: u64, buf: &mut [u8]) -> std::io::Result<usize> {
        if pos >= self.0.len() as u64 {
            return Ok(0);
        }
        let p = pos as usize;
        let n = buf.len().min(self.0.len() - p);
        buf[..n].copy_from_slice(&self.0[p..p + n]);
        Ok(n)
    }
}

/// A file with a 1 MiB read-through window (signature scans read byte-wise).
pub struct FileSource {
    file: File,
    len: u64,
    win_pos: u64,
    win: Vec<u8>,
}

const WIN: usize = 1 << 20;

impl FileSource {
    pub fn new(file: File) -> std::io::Result<Self> {
        let len = file.metadata()?.len();
        Ok(FileSource { file, len, win_pos: 0, win: Vec::new() })
    }
    fn fill(&mut self, pos: u64) -> std::io::Result<()> {
        self.file.seek(SeekFrom::Start(pos))?;
        self.win.resize(WIN, 0);
        let mut got = 0;
        while got < WIN {
            let n = self.file.read(&mut self.win[got..])?;
            if n == 0 {
                break;
            }
            got += n;
        }
        self.win.truncate(got);
        self.win_pos = pos;
        Ok(())
    }
}

impl Source for FileSource {
    fn len(&self) -> u64 {
        self.len
    }
    fn read_at(&mut self, pos: u64, buf: &mut [u8]) -> std::io::Result<usize> {
        if pos >= self.len {
            return Ok(0);
        }
        // a large read bypasses the window (no 1 MiB refill + second copy)
        if buf.len() >= WIN && (pos < self.win_pos || pos + buf.len() as u64 > self.win_pos + self.win.len() as u64) {
            let want = ((self.len - pos) as usize).min(buf.len());
            self.file.seek(SeekFrom::Start(pos))?;
            let mut got = 0;
            while got < want {
                let n = self.file.read(&mut buf[got..want])?;
                if n == 0 {
                    break;
                }
                got += n;
            }
            return Ok(got);
        }
        let mut done = 0;
        while done < buf.len() {
            let p = pos + done as u64;
            if p >= self.len {
                break;
            }
            if p < self.win_pos || p >= self.win_pos + self.win.len() as u64 {
                self.fill(p)?;
                if self.win.is_empty() {
                    break;
                }
            }
            let off = (p - self.win_pos) as usize;
            let n = (buf.len() - done).min(self.win.len() - off);
            buf[done..done + n].copy_from_slice(&self.win[off..off + n]);
            done += n;
        }
        Ok(done)
    }
}

fn byte_at(src: &mut dyn Source, pos: i64) -> std::io::Result<Option<u8>> {
    if pos < 0 {
        return Ok(None);
    }
    let mut b = [0u8; 1];
    Ok(if src.read_at(pos as u64, &mut b)? == 1 { Some(b[0]) } else { None })
}

/// fflate `b2`: little-endian, a missing byte reads as 0.
fn b2(src: &mut dyn Source, pos: i64) -> std::io::Result<u32> {
    let mut v = 0u32;
    for k in 0..2 {
        v |= (byte_at(src, pos + k)?.unwrap_or(0) as u32) << (8 * k);
    }
    Ok(v)
}

/// fflate `b4`.
fn b4(src: &mut dyn Source, pos: i64) -> std::io::Result<u32> {
    let mut v = 0u32;
    for k in 0..4 {
        v |= (byte_at(src, pos + k)?.unwrap_or(0) as u32) << (8 * k);
    }
    Ok(v)
}

fn read_vec(src: &mut dyn Source, start: u64, end: u64) -> std::io::Result<Vec<u8>> {
    if end <= start {
        return Ok(Vec::new());
    }
    let mut v = vec![0u8; (end - start) as usize];
    let n = src.read_at(start, &mut v)?;
    v.truncate(n);
    Ok(v)
}

/// Calls `f` with consecutive pieces of [start, end).
fn for_range(src: &mut dyn Source, start: u64, end: u64, mut f: impl FnMut(&[u8]) -> Result<bool, ImportError>) -> Result<(), ImportError> {
    let mut buf = vec![0u8; 256 * 1024];
    let mut p = start;
    while p < end {
        let want = ((end - p) as usize).min(buf.len());
        let n = src.read_at(p, &mut buf[..want])?;
        if n == 0 {
            break;
        }
        if !f(&buf[..n])? {
            break;
        }
        p += n as u64;
    }
    Ok(())
}

/// First position `i >= from` with `i + 4 < len` holding one of `sigs`
/// (fflate's `for (; i < l - 4; ++i)` scan, checked in fflate's order).
fn find_sig(src: &mut dyn Source, from: u64, sigs: &[u32]) -> std::io::Result<Option<(u64, u32)>> {
    let len = src.len();
    if len < 5 {
        return Ok(None);
    }
    let last = len - 5; // inclusive
    thread_local! {
        static SCAN: std::cell::RefCell<Vec<u8>> = std::cell::RefCell::new(vec![0u8; (1 << 20) + 3]);
    }
    SCAN.with(|cell| {
        let mut buf = cell.borrow_mut();
        let mut p = from;
        // 4 KiB first, then doubling up to 1 MiB per read
        let mut step: usize = 4096;
        while p <= last {
            // read [p, p + n + 3) so every candidate in [p, p + n) has its 4 bytes
            let n = ((last - p + 1) as usize).min(step);
            let got = src.read_at(p, &mut buf[..n + 3])?;
            if got < 4 {
                return Ok(None);
            }
            let hay = &buf[..got];
            let limit = n.min(got - 3);
            for off in memchr::memchr_iter(0x50, &hay[..limit]) {
                let v = u32::from_le_bytes([hay[off], hay[off + 1], hay[off + 2], hay[off + 3]]);
                if sigs.contains(&v) {
                    return Ok(Some((p + off as u64, v)));
                }
            }
            p += limit as u64;
            step = (step * 2).min(1 << 20);
        }
        Ok(None)
    })
}

// ── text helpers (JS semantics) ──────────────────────────────────────────

/// `new TextDecoder().decode(bytes)`: UTF-8, invalid sequences -> U+FFFD,
/// a leading BOM removed.
pub fn whatwg_utf8(bytes: &[u8]) -> String {
    let b = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF][..]).unwrap_or(bytes);
    String::from_utf8_lossy(b).into_owned()
}

/// fflate `strFromU8(dat, true)`.
pub fn latin1(bytes: &[u8]) -> String {
    bytes.iter().map(|&b| b as char).collect()
}

/// JS `string.length` (UTF-16 code units).
pub fn js_len(s: &str) -> usize {
    s.encode_utf16().count()
}

fn b64_val(c: u8) -> Option<u32> {
    Some(match c {
        b'A'..=b'Z' => (c - b'A') as u32,
        b'a'..=b'z' => (c - b'a' + 26) as u32,
        b'0'..=b'9' => (c - b'0' + 52) as u32,
        b'+' | b'-' => 62,
        b'/' | b'_' => 63,
        _ => return None,
    })
}

/// `Buffer.from(str, 'base64')` of the `buffer` package (6.0.3: base64clean +
/// base64-js) fed in pieces of the UTF-8 bytes of `str`: stop at the first `=`,
/// drop every character outside `[A-Za-z0-9+/_-]`, fewer than 2 left => empty,
/// a final group of 1 character is ignored.
pub struct NodeBase64Decoder {
    quad: [u32; 4],
    n: usize,
    count: u64,
    stopped: bool,
    out: Vec<u8>,
}

impl NodeBase64Decoder {
    pub fn new() -> Self {
        NodeBase64Decoder { quad: [0; 4], n: 0, count: 0, stopped: false, out: Vec::new() }
    }
    pub fn push(&mut self, bytes: &[u8]) {
        if self.stopped {
            return;
        }
        for &c in bytes {
            if c == b'=' {
                self.stopped = true;
                return;
            }
            let Some(v) = b64_val(c) else { continue };
            self.quad[self.n] = v;
            self.n += 1;
            self.count += 1;
            if self.n == 4 {
                let t = (self.quad[0] << 18) | (self.quad[1] << 12) | (self.quad[2] << 6) | self.quad[3];
                self.out.extend_from_slice(&[(t >> 16) as u8, (t >> 8) as u8, t as u8]);
                self.n = 0;
            }
        }
    }
    pub fn out_len(&self) -> usize {
        self.out.len()
    }
    pub fn finish(mut self) -> Vec<u8> {
        if self.count < 2 {
            return Vec::new();
        }
        match self.n {
            2 => {
                let t = (self.quad[0] << 2) | (self.quad[1] >> 4);
                self.out.push(t as u8);
            }
            3 => {
                let t = (self.quad[0] << 10) | (self.quad[1] << 4) | (self.quad[2] >> 2);
                self.out.extend_from_slice(&[(t >> 8) as u8, t as u8]);
            }
            _ => {}
        }
        self.out
    }
}

impl Default for NodeBase64Decoder {
    fn default() -> Self {
        Self::new()
    }
}

/// `getImageType` (src/ts/media/imageType.ts); a missing index never matches.
pub fn image_type(arr: &[u8]) -> &'static str {
    let at = |i: usize| arr.get(i).copied();
    let n = arr.len();
    if at(0) == Some(0xff) && at(1) == Some(0xd8) && n >= 2 && arr[n - 2] == 0xff && arr[n - 1] == 0xd9 {
        return "JPEG";
    }
    if arr.len() >= 8 && arr[..8] == [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] {
        return "PNG";
    }
    if arr.len() >= 6 && arr[..4] == *b"GIF8" && (arr[4] == 0x37 || arr[4] == 0x39) && arr[5] == 0x61 {
        return "GIF";
    }
    if at(0) == Some(0x42) && at(1) == Some(0x4d) {
        return "BMP";
    }
    if arr.len() >= 12 && arr[4..12] == *b"ftypavif" {
        return "AVIF";
    }
    if arr.len() >= 12 && arr[..4] == *b"RIFF" && arr[8..12] == *b"WEBP" {
        return "WEBP";
    }
    "Unknown"
}

// ── .charx (zip) ─────────────────────────────────────────────────────────

#[derive(Default, Debug)]
pub struct ZipImport {
    /// `card.json` bytes (the page decodes them with TextDecoder).
    pub card: Option<Vec<u8>>,
    /// `module.risum` bytes.
    pub module: Option<Vec<u8>>,
    /// entry name -> asset path, in first-insertion order (later duplicates overwrite).
    pub assets: indexmap::IndexMap<String, String>,
    pub excluded: Vec<String>,
    pub entries: usize,
}

/// One entry's data, decompressed. `None` = larger than [`MAX_ASSET_SIZE_BYTES`].
fn decode_entry(src: &mut dyn Source, method: u32, start: u64, end: u64, inflated: &mut u64, lim: &Limits) -> Result<Option<Vec<u8>>, ImportError> {
    if method == 0 {
        let size = end.saturating_sub(start);
        *inflated += size;
        if *inflated > lim.max_inflated_total {
            return Err(ImportError::Limit("decompressed size over the limit".into()));
        }
        if size > MAX_ASSET_SIZE_BYTES {
            return Ok(None);
        }
        return Ok(Some(read_vec(src, start, end)?));
    }
    // method 8: raw deflate (fflate UnzipInflate). Input after the final block is ignored.
    struct Inf<'a> {
        d: flate2::Decompress,
        out: Vec<u8>,
        over: bool,
        ended: bool,
        scratch: Vec<u8>,
        inflated: &'a mut u64,
        max_total: u64,
    }
    impl Inf<'_> {
        /// One decompress call; returns (input used, output produced).
        fn step(&mut self, input: &[u8], flush: flate2::FlushDecompress) -> Result<(usize, usize), ImportError> {
            let (bi, bo) = (self.d.total_in(), self.d.total_out());
            let st = self.d.decompress(input, &mut self.scratch, flush).map_err(|e| ImportError::Fallback(format!("inflate: {e}")))?;
            let used = (self.d.total_in() - bi) as usize;
            let produced = (self.d.total_out() - bo) as usize;
            *self.inflated += produced as u64;
            if *self.inflated > self.max_total {
                return Err(ImportError::Limit("decompressed size over the limit".into()));
            }
            if !self.over {
                if self.out.len() + produced > MAX_ASSET_SIZE_BYTES as usize {
                    self.over = true;
                    self.out = Vec::new();
                } else {
                    self.out.extend_from_slice(&self.scratch[..produced]);
                }
            }
            if st == flate2::Status::StreamEnd {
                self.ended = true;
            }
            Ok((used, produced))
        }
    }
    let mut inf = Inf { d: flate2::Decompress::new(false), out: Vec::new(), over: false, ended: false, scratch: vec![0u8; 256 * 1024], inflated, max_total: lim.max_inflated_total };
    for_range(src, start, end, |piece| {
        let mut input = piece;
        loop {
            let (used, produced) = inf.step(input, flate2::FlushDecompress::None)?;
            input = &input[used..];
            if inf.ended {
                return Ok(false);
            }
            if produced == inf.scratch.len() {
                continue; // more output may be pending
            }
            if input.is_empty() || (used == 0 && produced == 0) {
                break;
            }
        }
        Ok(true)
    })?;
    while !inf.ended {
        let (_, produced) = inf.step(&[], flate2::FlushDecompress::Finish)?;
        if produced == 0 {
            break;
        }
    }
    if !inf.ended {
        return Err(ImportError::Fallback("inflate: unexpected EOF".into()));
    }
    Ok(if inf.over { None } else { Some(inf.out) })
}

/// `z64e(d, b)`: walk extra fields from `b` until id 1; `(size, originalSize)`.
fn z64e(src: &mut dyn Source, mut b: i64) -> Result<(u64, u64), ImportError> {
    let len = src.len() as i64;
    loop {
        if b >= len {
            // fflate would loop forever here (missing bytes read as 0)
            return Err(ImportError::Limit("zip64 size field missing".into()));
        }
        if b2(src, b)? == 1 {
            break;
        }
        b += 4 + b2(src, b + 2)? as i64;
    }
    let b8 = |src: &mut dyn Source, p: i64| -> Result<u64, ImportError> {
        let lo = b4(src, p)? as u64;
        let hi = b4(src, p + 4)? as u64;
        Ok(lo.saturating_add(hi.saturating_mul(1 << 32)))
    };
    Ok((b8(src, b + 12)?, b8(src, b + 4)?))
}

/// Unpacks a charx the way `CharXImporter.parse` + `done()` does. Assets go to
/// `sink` as each entry completes.
pub fn import_zip(src: &mut dyn Source, sink: &mut dyn AssetSink, lim: &Limits) -> Result<ZipImport, ImportError> {
    let l = src.len();
    let mut out = ZipImport::default();
    let mut pos: u64 = 0;
    let mut inflated: u64 = 0;
    loop {
        let Some((i, _)) = find_sig(src, pos, &[SIG_LOCAL])? else { break };
        let ii = i as i64;
        let fnl = b2(src, ii + 26)? as u64;
        let es = b2(src, ii + 28)? as u64;
        if l <= i + 30 + fnl + es {
            break; // header not complete before the end: fflate waits for more, then stops
        }
        let bf = b2(src, ii + 6)?;
        let cmp = b2(src, ii + 8)?;
        let utf8 = bf & 2048 != 0;
        let dd = bf & 8 != 0;
        let raw_sc = b4(src, ii + 18)?;
        let raw_su = b4(src, ii + 22)? as u64;
        let name_bytes = read_vec(src, i + 30, i + 30 + fnl)?;
        let name = if utf8 { whatwg_utf8(&name_bytes) } else { latin1(&name_bytes) };
        let mut data_start = i + 30 + fnl;
        // (compressed size, original size); fflate sets `originalSize` only when the header has sizes
        let (sc, su): (i64, Option<u64>) = if raw_sc == 0xFFFF_FFFF {
            if dd {
                (-2, None)
            } else {
                let (c, u) = z64e(src, data_start as i64)?;
                (c.min(i64::MAX as u64) as i64, Some(u))
            }
        } else if dd {
            (-1, None)
        } else {
            (raw_sc as i64, Some(raw_su))
        };
        data_start += es;
        out.entries += 1;
        if out.entries > lim.max_entries {
            return Err(ImportError::Limit("too many zip entries".into()));
        }
        // processzip.ts: `if(file.originalSize ?? 0 < MAX_ASSET_SIZE_BYTES) file.start()` is
        // `originalSize ?? true`: an entry whose header says 0 bytes is never started — its
        // data is passed over and it yields nothing (no asset, no card.json).
        if su == Some(0) {
            if sc > 0 {
                let end = data_start.saturating_add(sc as u64);
                if end > l {
                    return Err(ImportError::Fallback("unexpected EOF".into()));
                }
                pos = end;
            } else {
                pos = data_start;
            }
            continue;
        }
        if sc == 0 {
            complete_entry(&mut out, name, Some(Vec::new()), sink)?;
            pos = data_start;
            continue;
        }
        if cmp != 0 && cmp != 8 {
            return Err(ImportError::Fallback(format!("unknown compression type {cmp}")));
        }
        let (data_end, next) = if sc > 0 {
            let end = data_start.saturating_add(sc as u64);
            if end > l {
                return Err(ImportError::Fallback("unexpected EOF".into()));
            }
            (end, end)
        } else {
            let z8: i64 = if sc == -2 { 8 } else { 0 };
            let Some((j, kind)) = find_sig(src, data_start, &[SIG_LOCAL, SIG_DD, SIG_CD])? else {
                return Err(ImportError::Fallback("unexpected EOF".into()));
            };
            let j = j as i64;
            let is = match kind {
                SIG_LOCAL => j,
                SIG_DD => j + 12 + z8,
                _ => j - 4,
            };
            let extra = if b4(src, is - 16)? == SIG_DD { 4 } else { 0 };
            let de = (is - 12 - z8 - extra).max(data_start as i64) as u64;
            (de, is.max(0) as u64)
        };
        let data = decode_entry(src, cmp, data_start, data_end, &mut inflated, lim)?;
        complete_entry(&mut out, name, data, sink)?;
        pos = next;
    }
    Ok(out)
}

fn complete_entry(out: &mut ZipImport, name: String, data: Option<Vec<u8>>, sink: &mut dyn AssetSink) -> Result<(), ImportError> {
    let Some(data) = data else {
        out.excluded.push(name);
        return Ok(());
    };
    if name == "card.json" {
        out.card = Some(data);
    } else if name == "module.risum" {
        out.module = Some(data);
    } else if name.ends_with(".json") {
        // other JSON files are ignored
    } else {
        let id = sink.save(data).map_err(ImportError::Storage)?;
        out.assets.insert(name, id);
    }
    Ok(())
}

// ── card PNG ─────────────────────────────────────────────────────────────

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum PngMode {
    /// `File` / `ReadableStream` input: a slice reaching past the end is empty.
    Stream,
    /// `Uint8Array` input: slices are clamped to the data.
    Buffer,
}

#[derive(Default, Debug)]
pub struct PngImport {
    /// The `chara` / `ccv3` text values the import loop kept (raw bytes; the page decodes).
    pub chara: Option<Vec<u8>>,
    pub ccv3: Option<Vec<u8>>,
    /// PNG without its tEXt chunks (`returnTrimed`).
    pub image: Vec<u8>,
    /// asset index -> asset path
    pub assets: indexmap::IndexMap<String, String>,
    pub asset_chunks: usize,
}

/// Effective [a, b) of the JS `slice(start, end)` in `mode`; `end = None` is NaN.
fn png_slice(mode: PngMode, len: u64, start: u64, end: Option<u64>) -> (u64, u64) {
    let Some(end) = end else { return (0, 0) };
    match mode {
        PngMode::Stream => {
            if end > len || start >= end {
                (0, 0)
            } else {
                (start, end)
            }
        }
        PngMode::Buffer => {
            let a = start.min(len);
            let b = end.min(len);
            if a >= b {
                (0, 0)
            } else {
                (a, b)
            }
        }
    }
}

const CHARA_LIMIT: usize = 5 * 1024 * 1024;

/// Unpacks a card PNG like `importCharacterProcess` (not the lightning realm path).
pub fn import_png(src: &mut dyn Source, mode: PngMode, sink: &mut dyn AssetSink, lim: &Limits) -> Result<PngImport, ImportError> {
    let len = src.len();
    let mut out = PngImport::default();
    let mut chara_js_len = 0usize;
    let mut ccv3_js_len = 0usize;
    let push_trimmed = |src: &mut dyn Source, out: &mut PngImport, (a, b): (u64, u64)| -> Result<(), ImportError> {
        if b > a {
            if out.image.len() as u64 + (b - a) > lim.max_single_value {
                return Err(ImportError::Limit("PNG image too large".into()));
            }
            out.image.extend_from_slice(&read_vec(src, a, b)?);
        }
        Ok(())
    };
    push_trimmed(src, &mut out, png_slice(mode, len, 0, Some(8)))?;
    let mut pos: Option<u64> = Some(8);
    while let Some(p) = pos {
        if mode == PngMode::Buffer && p >= len {
            break;
        }
        let (a, b) = png_slice(mode, len, p, Some(p + 4));
        let dp = read_vec(src, a, b)?;
        let clen: Option<u64> = if dp.len() == 4 { Some(u32::from_be_bytes([dp[0], dp[1], dp[2], dp[3]]) as u64) } else { None };
        let (ta, tb) = png_slice(mode, len, p + 4, Some(p + 8));
        let typ = read_vec(src, ta, tb)?;
        let end12 = clen.map(|n| p + 12 + n);
        if typ == b"IEND" {
            push_trimmed(src, &mut out, png_slice(mode, len, p, end12))?;
            break;
        } else if typ == b"tEXt" {
            let (ca, cb) = png_slice(mode, len, p + 8, clen.map(|n| p + 8 + n));
            let head = read_vec(src, ca, cb.min(ca + 70))?;
            if let Some(zi) = head.iter().position(|&c| c == 0) {
                let key = whatwg_utf8(&head[..zi]);
                let va = ca + zi as u64 + 1;
                handle_text(src, &key, va, cb, &mut out, &mut chara_js_len, &mut ccv3_js_len, sink, lim)?;
            } else {
                handle_text(src, "", 0, 0, &mut out, &mut chara_js_len, &mut ccv3_js_len, sink, lim)?;
            }
        } else {
            push_trimmed(src, &mut out, png_slice(mode, len, p, end12))?;
        }
        pos = end12;
    }
    Ok(out)
}

#[allow(clippy::too_many_arguments)]
fn handle_text(
    src: &mut dyn Source,
    key: &str,
    va: u64,
    vb: u64,
    out: &mut PngImport,
    chara_len: &mut usize,
    ccv3_len: &mut usize,
    sink: &mut dyn AssetSink,
    lim: &Limits,
) -> Result<(), ImportError> {
    let vlen = vb.saturating_sub(va);
    if key == "chara" || key == "ccv3" {
        let held = if key == "chara" { *chara_len } else { *ccv3_len };
        if held < CHARA_LIMIT {
            if vlen > lim.max_single_value {
                return Err(ImportError::Limit("PNG text chunk too large".into()));
            }
            let v = read_vec(src, va, vb)?;
            let l = js_len(&whatwg_utf8(&v));
            if key == "chara" {
                *chara_len = l;
                out.chara = Some(v);
            } else {
                *ccv3_len = l;
                out.ccv3 = Some(v);
            }
        }
        return Ok(());
    }
    if key.starts_with("chara-ext-asset_") {
        let index = key.replacen("chara-ext-asset_:", "", 1).replacen("chara-ext-asset_", "", 1);
        let mut dec = NodeBase64Decoder::new();
        let mut too_big = false;
        for_range(src, va, vb, |piece| {
            dec.push(piece);
            if dec.out_len() as u64 > lim.max_single_value {
                too_big = true;
                return Ok(false);
            }
            Ok(true)
        })?;
        if too_big {
            return Err(ImportError::Limit("PNG asset too large".into()));
        }
        let data = dec.finish();
        out.asset_chunks += 1;
        let id = sink.save(data).map_err(ImportError::Storage)?;
        out.assets.insert(index, id);
    }
    Ok(())
}

// ── .risum ───────────────────────────────────────────────────────────────

#[derive(Debug)]
pub enum RisumParse {
    /// Well-formed; `main` is the rpack-decoded main JSON. `assets[i]` is the
    /// saved asset for blob i, or `None` where `module.assets[i]` is missing
    /// (the page counts those as failures, as `readModule` did).
    Ok { main: Vec<u8>, type_ok: bool, assets: Vec<Option<String>> },
    /// Something `readModule` would reject, throw on or treat specially: the
    /// page runs `readModule` on the original bytes.
    Unusual(String),
}

/// JS truthiness of a JSON value.
fn truthy(v: Option<&serde_json::Value>) -> bool {
    match v {
        None | Some(serde_json::Value::Null) => false,
        Some(serde_json::Value::Bool(b)) => *b,
        Some(serde_json::Value::Number(n)) => n.as_f64().map(|f| f != 0.0 && !f.is_nan()).unwrap_or(true),
        Some(serde_json::Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// `readModule(buf)` minus the page-side bookkeeping (id, alerts).
pub fn parse_risum(src: &mut dyn Source, sink: &mut dyn AssetSink, lim: &Limits) -> Result<RisumParse, ImportError> {
    let l = src.len();
    let unusual = |m: &str| Ok(RisumParse::Unusual(m.to_string()));
    if l < 6 {
        return unusual("too short");
    }
    let head = read_vec(src, 0, 6)?;
    if head[0] != 111 {
        return unusual("magic");
    }
    if head[1] != 0 {
        return unusual("version");
    }
    let main_len = u32::from_le_bytes([head[2], head[3], head[4], head[5]]) as u64;
    if 6 + main_len > l {
        return unusual("main truncated");
    }
    if main_len > lim.max_single_value {
        return Err(ImportError::Limit("module JSON too large".into()));
    }
    let mut main = read_vec(src, 6, 6 + main_len)?;
    crate::rpack::decode_in_place(&mut main);
    let parsed: serde_json::Value = match serde_json::from_slice(&main) {
        Ok(v) => v,
        Err(_) => return unusual("main json"),
    };
    if !parsed.is_object() {
        return unusual("main not an object");
    }
    if parsed.get("type").and_then(|t| t.as_str()) != Some("risuModule") {
        return Ok(RisumParse::Ok { main, type_ok: false, assets: Vec::new() });
    }
    let Some(module) = parsed.get("module").filter(|m| m.is_object()) else { return unusual("module not an object") };
    let meta: Option<&Vec<serde_json::Value>> = match module.get("assets") {
        None | Some(serde_json::Value::Null) => None,
        Some(serde_json::Value::Array(a)) => Some(a),
        Some(_) => return unusual("assets not an array"),
    };
    // first pass: the blob layout (readModule reads every mark before saving)
    let mut blobs: Vec<(u64, u64)> = Vec::new();
    let mut p = 6 + main_len;
    loop {
        if p >= l {
            return unusual("no end mark");
        }
        let mark = read_vec(src, p, p + 1)?[0];
        p += 1;
        if mark == 0 {
            break;
        }
        if mark != 1 {
            return unusual("bad mark");
        }
        if p + 4 > l {
            return unusual("length truncated");
        }
        let lb = read_vec(src, p, p + 4)?;
        p += 4;
        let n = u32::from_le_bytes([lb[0], lb[1], lb[2], lb[3]]) as u64;
        if p + n > l {
            return unusual("asset truncated");
        }
        if blobs.len() >= lim.max_entries {
            // e.g. [01 00 00 00 00] repeated: millions of empty blobs. The page path decides.
            return unusual("too many assets");
        }
        blobs.push((p, p + n));
        p += n;
    }
    let mut assets = Vec::with_capacity(blobs.len());
    for (i, (a, b)) in blobs.into_iter().enumerate() {
        if !truthy(meta.and_then(|m| m.get(i))) {
            assets.push(None);
            continue;
        }
        if b - a > lim.max_single_value {
            return Err(ImportError::Limit("module asset too large".into()));
        }
        let mut data = read_vec(src, a, b)?;
        crate::rpack::decode_in_place(&mut data);
        assets.push(Some(sink.save(data).map_err(ImportError::Storage)?));
    }
    Ok(RisumParse::Ok { main, type_ok: true, assets })
}

// ── writers (export) ─────────────────────────────────────────────────────

struct CdEntry {
    name: Vec<u8>,
    utf8: bool,
    /// an empty entry gets a data descriptor (flag 8), see [`ZipOut::end`]
    dd: bool,
    crc: u32,
    size: u64,
    offset: u64,
}

/// Zip writer: stored entries with CRC and sizes in the local header (no data
/// descriptors, so every reader — fflate's streaming Unzip included — finds
/// the entry ends without scanning). Offsets are relative to the first entry,
/// as fflate's `Zip` counts them when a JPEG is written in front (charxJpeg).
pub struct ZipOut {
    file: File,
    base: u64,
    pos: u64,
    entries: Vec<CdEntry>,
    open: Option<(u64, flate2::Crc, u64)>,
    dos: (u16, u16),
}

fn dos_now() -> (u16, u16) {
    use chrono::{Datelike, Timelike};
    let t = chrono::Local::now();
    let y = (t.year() - 1980).clamp(0, 119) as u16;
    let date = (y << 9) | ((t.month() as u16) << 5) | t.day() as u16;
    let time = ((t.hour() as u16) << 11) | ((t.minute() as u16) << 5) | (t.second() as u16 >> 1);
    (time, date)
}

/// A name a zip reader could turn into a path outside its folder: refused
/// (`../`, absolute, drive letter, NUL). Names the web UI sends
/// (CharXWriter rules: `assets/<type>/<kind>/<name>.<ext>`, `x_meta/...`,
/// `card.json`, `module.risum`) pass.
pub fn safe_entry_name(name: &str) -> bool {
    if name.is_empty() || name.contains('\0') || name.starts_with('/') || name.starts_with('\\') {
        return false;
    }
    let b = name.as_bytes();
    if b.len() >= 2 && b[1] == b':' && b[0].is_ascii_alphabetic() {
        return false;
    }
    !name.split(['/', '\\']).any(|seg| seg == "..")
}

impl ZipOut {
    pub fn new(file: File) -> Self {
        ZipOut { file, base: 0, pos: 0, entries: Vec::new(), open: None, dos: dos_now() }
    }
    /// Bytes before the zip (the JPEG of a charxJpeg). Only before any entry.
    pub fn raw(&mut self, data: &[u8]) -> std::io::Result<()> {
        if !self.entries.is_empty() || self.open.is_some() {
            return Err(std::io::Error::other("raw bytes after the first entry"));
        }
        self.file.write_all(data)?;
        self.pos += data.len() as u64;
        self.base = self.pos;
        Ok(())
    }
    pub fn begin(&mut self, name: &str) -> std::io::Result<()> {
        if self.open.is_some() {
            return Err(std::io::Error::other("entry still open"));
        }
        if !safe_entry_name(name) {
            return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, format!("unsafe zip entry name {name:?}")));
        }
        let nb = name.as_bytes();
        if nb.len() > 65535 {
            return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, "file name too long"));
        }
        let utf8 = !name.is_ascii();
        let mut h = Vec::with_capacity(30 + nb.len());
        h.extend_from_slice(&SIG_LOCAL.to_le_bytes());
        h.extend_from_slice(&20u16.to_le_bytes());
        h.extend_from_slice(&(if utf8 { 0x0800u16 } else { 0 }).to_le_bytes());
        h.extend_from_slice(&0u16.to_le_bytes()); // stored
        h.extend_from_slice(&self.dos.0.to_le_bytes());
        h.extend_from_slice(&self.dos.1.to_le_bytes());
        h.extend_from_slice(&[0u8; 12]); // crc, sizes: patched in end()
        h.extend_from_slice(&(nb.len() as u16).to_le_bytes());
        h.extend_from_slice(&0u16.to_le_bytes());
        h.extend_from_slice(nb);
        self.file.write_all(&h)?;
        let header_at = self.pos;
        self.pos += h.len() as u64;
        self.entries.push(CdEntry { name: nb.to_vec(), utf8, dd: false, crc: 0, size: 0, offset: header_at - self.base });
        self.open = Some((header_at, flate2::Crc::new(), 0));
        Ok(())
    }
    pub fn data(&mut self, d: &[u8]) -> std::io::Result<()> {
        let Some((_, crc, n)) = self.open.as_mut() else { return Err(std::io::Error::other("no open entry")) };
        crc.update(d);
        *n += d.len() as u64;
        self.file.write_all(d)?;
        self.pos += d.len() as u64;
        Ok(())
    }
    pub fn end(&mut self) -> std::io::Result<()> {
        let Some((header_at, crc, n)) = self.open.take() else { return Err(std::io::Error::other("no open entry")) };
        if n > u32::MAX as u64 || self.pos - self.base > u32::MAX as u64 {
            return Err(std::io::Error::other("entry over 4 GiB (zip64 is not written)"));
        }
        let c = crc.sum();
        if n == 0 {
            // fflate's reader skips an entry whose header says 0 bytes (processzip.ts
            // `originalSize ?? true`), so an empty entry is written the way fflate's own
            // Zip writes every entry: flag 8, zero sizes, then a data descriptor.
            let flags: u16 = 8 | if self.entries.last().map(|e| e.utf8).unwrap_or(false) { 0x0800 } else { 0 };
            self.file.seek(SeekFrom::Start(header_at + 6))?;
            self.file.write_all(&flags.to_le_bytes())?;
            self.file.seek(SeekFrom::Start(self.pos))?;
            let mut d = Vec::with_capacity(16);
            d.extend_from_slice(&SIG_DD.to_le_bytes());
            d.extend_from_slice(&c.to_le_bytes());
            d.extend_from_slice(&[0u8; 8]);
            self.file.write_all(&d)?;
            self.pos += 16;
            let e = self.entries.last_mut().unwrap();
            e.dd = true;
            e.crc = c;
            return Ok(());
        }
        let mut p = Vec::with_capacity(12);
        p.extend_from_slice(&c.to_le_bytes());
        p.extend_from_slice(&(n as u32).to_le_bytes());
        p.extend_from_slice(&(n as u32).to_le_bytes());
        self.file.seek(SeekFrom::Start(header_at + 14))?;
        self.file.write_all(&p)?;
        self.file.seek(SeekFrom::Start(self.pos))?;
        let e = self.entries.last_mut().unwrap();
        e.crc = c;
        e.size = n;
        Ok(())
    }
    pub fn file_entry(&mut self, name: &str, data: &[u8]) -> std::io::Result<()> {
        self.begin(name)?;
        self.data(data)?;
        self.end()
    }
    /// Central directory + end record. Returns the total file size.
    pub fn finish(mut self) -> std::io::Result<u64> {
        if self.open.is_some() {
            self.end()?;
        }
        let cd_start = self.pos - self.base;
        let mut cd = Vec::new();
        for e in &self.entries {
            cd.extend_from_slice(&SIG_CD.to_le_bytes());
            cd.extend_from_slice(&[20, 0]); // made by
            cd.extend_from_slice(&20u16.to_le_bytes()); // needed
            cd.extend_from_slice(&((if e.utf8 { 0x0800u16 } else { 0 }) | if e.dd { 8 } else { 0 }).to_le_bytes());
            cd.extend_from_slice(&0u16.to_le_bytes());
            cd.extend_from_slice(&self.dos.0.to_le_bytes());
            cd.extend_from_slice(&self.dos.1.to_le_bytes());
            cd.extend_from_slice(&e.crc.to_le_bytes());
            cd.extend_from_slice(&(e.size as u32).to_le_bytes());
            cd.extend_from_slice(&(e.size as u32).to_le_bytes());
            cd.extend_from_slice(&(e.name.len() as u16).to_le_bytes());
            cd.extend_from_slice(&[0u8; 8]); // extra, comment, disk, internal attrs
            cd.extend_from_slice(&0u32.to_le_bytes()); // external attrs
            cd.extend_from_slice(&(e.offset as u32).to_le_bytes());
            cd.extend_from_slice(&e.name);
        }
        if self.entries.len() > 65535 || cd_start > u32::MAX as u64 {
            return Err(std::io::Error::other("zip too large (zip64 is not written)"));
        }
        let mut eocd = Vec::with_capacity(22);
        eocd.extend_from_slice(&0x0605_4B50u32.to_le_bytes());
        eocd.extend_from_slice(&[0u8; 4]);
        eocd.extend_from_slice(&(self.entries.len() as u16).to_le_bytes());
        eocd.extend_from_slice(&(self.entries.len() as u16).to_le_bytes());
        eocd.extend_from_slice(&(cd.len() as u32).to_le_bytes());
        eocd.extend_from_slice(&(cd_start as u32).to_le_bytes());
        eocd.extend_from_slice(&0u16.to_le_bytes());
        self.file.write_all(&cd)?;
        self.file.write_all(&eocd)?;
        self.pos += (cd.len() + eocd.len()) as u64;
        self.file.flush()?;
        Ok(self.pos)
    }
}

/// `PngChunk.streamWriter`: `init` copies the base PNG minus its `chara`/`ccv3`
/// tEXt chunks — reproducing its key-scan quirk, where the chunk bytes already
/// read as the key are left out of what is copied — then `write(key, value)`
/// appends tEXt chunks and `end()` the IEND.
pub struct PngOut {
    file: File,
    pos: u64,
}

const IEND_CRC: u32 = 0xAE42_6082;

impl PngOut {
    pub fn new(file: File) -> Self {
        PngOut { file, pos: 0 }
    }
    fn put(&mut self, d: &[u8]) -> std::io::Result<()> {
        self.file.write_all(d)?;
        self.pos += d.len() as u64;
        Ok(())
    }
    /// `StreamChunkWriter.init()` over `data`.
    pub fn init(&mut self, data: &[u8]) -> std::io::Result<()> {
        let n = data.len() as i64;
        /// Uint8Array.slice(a, b); b = None is NaN (-> 0).
        fn js_slice(data: &[u8], a: i64, b: Option<i64>) -> &[u8] {
            let n = data.len() as i64;
            let b = b.unwrap_or(0).clamp(0, n) as usize;
            let a = a.clamp(0, n) as usize;
            if a >= b {
                &[]
            } else {
                &data[a..b]
            }
        }
        let slice = move |a: i64, b: Option<i64>| js_slice(data, a, b);
        let byte = move |i: i64| -> Option<u8> { if i >= 0 && i < n { Some(data[i as usize]) } else { None } };
        self.put(slice(0, Some(8)))?;
        let mut pos: Option<i64> = Some(8);
        while let Some(p) = pos {
            if p >= n {
                break;
            }
            let len: Option<i64> = match (byte(p), byte(p + 1), byte(p + 2), byte(p + 3)) {
                (Some(a), Some(b), Some(c), Some(d)) => Some(u32::from_be_bytes([a, b, c, d]) as i64),
                _ => None,
            };
            let typ = slice(p + 4, Some(p + 8));
            if typ == b"IEND" {
                break;
            }
            if typ == b"tEXt" {
                let end_pos = len.map(|l| 12 + l + p);
                let mut q = p;
                let mut key: Vec<u16> = Vec::new();
                while byte(q + 8) != Some(0) {
                    key.push(byte(q + 8).map(|c| c as u16).unwrap_or(0)); // String.fromCharCode(undefined) = "\0"
                    q += 1;
                    if Some(q) == end_pos || key.len() > 6 {
                        break;
                    }
                }
                let is_card = key == "ccv3".encode_utf16().collect::<Vec<_>>() || key == "chara".encode_utf16().collect::<Vec<_>>();
                if !is_card {
                    let s = slice(q, end_pos).to_vec();
                    self.put(&s)?;
                }
                pos = end_pos;
            } else {
                let s = slice(p, len.map(|l| p + 12 + l)).to_vec();
                self.put(&s)?;
                pos = len.map(|l| p + 12 + l);
            }
        }
        Ok(())
    }
    /// Starts a tEXt chunk whose value is `value_len` bytes, then the caller
    /// writes the value with [`PngOut::text_data`] and closes with [`PngOut::text_end`].
    pub fn text_begin(&mut self, key: &[u8], value_len: u64) -> std::io::Result<flate2::Crc> {
        let total = value_len + key.len() as u64 + 1;
        if total > u32::MAX as u64 {
            return Err(std::io::Error::other("PNG text chunk over 4 GiB"));
        }
        self.put(&(total as u32).to_be_bytes())?;
        let mut crc = flate2::Crc::new();
        crc.update(b"tEXt");
        crc.update(key);
        crc.update(&[0]);
        self.put(b"tEXt")?;
        self.put(key)?;
        self.put(&[0])?;
        Ok(crc)
    }
    pub fn text_data(&mut self, crc: &mut flate2::Crc, d: &[u8]) -> std::io::Result<()> {
        crc.update(d);
        self.put(d)
    }
    pub fn text_end(&mut self, crc: flate2::Crc) -> std::io::Result<()> {
        self.put(&crc.sum().to_be_bytes())
    }
    /// `write(key, base64(bytes))`.
    pub fn text_base64(&mut self, key: &[u8], bytes: &[u8]) -> std::io::Result<()> {
        use base64::Engine;
        // encoded in 3 MiB pieces (whole groups, so the pieces join into one padded string)
        let mut crc = self.text_begin(key, (bytes.len() as u64).div_ceil(3) * 4)?;
        let mut piece = String::new();
        for c in bytes.chunks(3 << 20) {
            piece.clear();
            base64::engine::general_purpose::STANDARD.encode_string(c, &mut piece);
            self.text_data(&mut crc, piece.as_bytes())?;
        }
        self.text_end(crc)
    }
    /// `end()`: IEND. Returns the total size.
    pub fn finish(mut self) -> std::io::Result<u64> {
        self.put(&[0, 0, 0, 0])?;
        self.put(b"IEND")?;
        self.put(&IEND_CRC.to_be_bytes())?;
        self.file.flush()?;
        Ok(self.pos)
    }
}

/// `.risum` writer (`exportModuleLegacy`): 111, 0, len, rpack(main JSON),
/// then 1, len, rpack(asset) per asset, then 0.
pub struct RisumOut {
    file: File,
    pos: u64,
    main_done: bool,
}

impl RisumOut {
    pub fn new(file: File) -> Self {
        RisumOut { file, pos: 0, main_done: false }
    }
    fn put(&mut self, d: &[u8]) -> std::io::Result<()> {
        self.file.write_all(d)?;
        self.pos += d.len() as u64;
        Ok(())
    }
    fn len32(n: usize) -> std::io::Result<[u8; 4]> {
        u32::try_from(n).map(|v| v.to_le_bytes()).map_err(|_| std::io::Error::other("module part over 4 GiB"))
    }
    pub fn main(&mut self, json: &[u8]) -> std::io::Result<()> {
        if self.main_done {
            return Err(std::io::Error::other("main written twice"));
        }
        self.put(&[111, 0])?;
        self.put(&Self::len32(json.len())?)?;
        self.put(&crate::rpack::encode(json))?;
        self.main_done = true;
        Ok(())
    }
    pub fn asset(&mut self, data: &[u8]) -> std::io::Result<()> {
        if !self.main_done {
            return Err(std::io::Error::other("asset before main"));
        }
        self.put(&[1])?;
        self.put(&Self::len32(data.len())?)?;
        self.put(&crate::rpack::encode(data))
    }
    pub fn finish(mut self) -> std::io::Result<u64> {
        if !self.main_done {
            return Err(std::io::Error::other("no main"));
        }
        self.put(&[0])?;
        self.file.flush()?;
        Ok(self.pos)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[derive(Default)]
    struct MemSink(HashMap<String, Vec<u8>>);
    impl AssetSink for MemSink {
        fn save(&mut self, data: Vec<u8>) -> Result<String, String> {
            let k = asset_key(&data);
            self.0.insert(k.clone(), data);
            Ok(k)
        }
    }

    fn crc(d: &[u8]) -> u32 {
        let mut c = flate2::Crc::new();
        c.update(d);
        c.sum()
    }

    /// A zip laid out like fflate's streaming `Zip` + `ZipDeflate` writes it:
    /// deflate (method 8), flag 8, zero sizes in the local header, a 16-byte
    /// data descriptor with signature, then the central directory.
    fn fflate_like_zip(files: &[(&str, &[u8], u32)]) -> Vec<u8> {
        let mut out = Vec::new();
        let mut cd = Vec::new();
        for (name, data, level) in files {
            let off = out.len() as u32;
            let mut enc = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::new(*level));
            enc.write_all(data).unwrap();
            let comp = enc.finish().unwrap();
            let utf8 = !name.is_ascii();
            out.extend_from_slice(&SIG_LOCAL.to_le_bytes());
            out.extend_from_slice(&[20, 0]);
            out.extend_from_slice(&[8, if utf8 { 8 } else { 0 }]);
            out.extend_from_slice(&[8, 0]);
            out.extend_from_slice(&[0, 0, 0x21, 0x5c]);
            out.extend_from_slice(&[0u8; 12]); // crc, sizes: in the data descriptor
            out.extend_from_slice(&(name.len() as u16).to_le_bytes());
            out.extend_from_slice(&[0, 0]);
            out.extend_from_slice(name.as_bytes());
            out.extend_from_slice(&comp);
            out.extend_from_slice(&SIG_DD.to_le_bytes());
            out.extend_from_slice(&crc(data).to_le_bytes());
            out.extend_from_slice(&(comp.len() as u32).to_le_bytes());
            out.extend_from_slice(&(data.len() as u32).to_le_bytes());
            cd.extend_from_slice(&SIG_CD.to_le_bytes());
            cd.extend_from_slice(&[20, 0, 20, 0, 8, if utf8 { 8 } else { 0 }, 8, 0, 0, 0, 0x21, 0x5c]);
            cd.extend_from_slice(&crc(data).to_le_bytes());
            cd.extend_from_slice(&(comp.len() as u32).to_le_bytes());
            cd.extend_from_slice(&(data.len() as u32).to_le_bytes());
            cd.extend_from_slice(&(name.len() as u16).to_le_bytes());
            cd.extend_from_slice(&[0u8; 12]);
            cd.extend_from_slice(&off.to_le_bytes());
            cd.extend_from_slice(name.as_bytes());
        }
        let cd_off = out.len() as u32;
        let n = files.len() as u16;
        out.extend_from_slice(&cd);
        out.extend_from_slice(&0x0605_4B50u32.to_le_bytes());
        out.extend_from_slice(&[0, 0, 0, 0]);
        out.extend_from_slice(&n.to_le_bytes());
        out.extend_from_slice(&n.to_le_bytes());
        out.extend_from_slice(&(cd.len() as u32).to_le_bytes());
        out.extend_from_slice(&cd_off.to_le_bytes());
        out.extend_from_slice(&[0, 0]);
        out
    }

    fn tmpfile(tag: &str) -> (std::path::PathBuf, File) {
        let p = std::env::temp_dir().join(format!("rp-container-test-{tag}-{}-{}", std::process::id(), rand_tag()));
        let f = std::fs::OpenOptions::new().read(true).write(true).create(true).truncate(true).open(&p).unwrap();
        (p, f)
    }
    fn rand_tag() -> String {
        let mut b = [0u8; 6];
        getrandom::fill(&mut b).unwrap();
        hex::encode(b)
    }

    #[test]
    fn charx_fflate_streaming_layout() {
        let png = [0x89u8, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3];
        let card = br#"{"spec":"chara_card_v3"}"#;
        let z = fflate_like_zip(&[
            ("card.json", card, 0),
            ("assets/icon/image/main.png", &png, 0),
            ("x_meta/main.json", b"{\"type\":\"PNG\"}", 6),
            ("assets/other/image/\u{d55c}\u{ae00}.png", b"hangul", 6),
            ("module.risum", b"\x6f\x00", 0),
        ]);
        let mut sink = MemSink::default();
        let r = import_zip(&mut SliceSource(&z), &mut sink, &Limits::default()).unwrap();
        assert_eq!(r.card.as_deref(), Some(&card[..]));
        assert_eq!(r.module.as_deref(), Some(&b"\x6f\x00"[..]));
        assert_eq!(r.entries, 5);
        assert_eq!(r.assets.len(), 2);
        assert_eq!(r.assets["assets/icon/image/main.png"], asset_key(&png));
        assert_eq!(sink.0[&asset_key(b"hangul")], b"hangul");
        assert!(r.assets.contains_key("assets/other/image/\u{d55c}\u{ae00}.png"));
    }

    #[test]
    fn charx_after_jpeg_and_latin1_names() {
        let mut z = vec![0xff, 0xd8, 1, 2, 3, 0xff, 0xd9];
        // names without the UTF-8 flag are latin1 (bytes 0xE9 -> U+00E9)
        let mut w = ZipOut::new(tempfile_for_vec());
        w.file_entry("card.json", b"{}").unwrap();
        let mut f = std::mem::replace(&mut w.file, tempfile_for_vec());
        let _ = w;
        f.seek(SeekFrom::Start(0)).unwrap();
        let mut zipped = Vec::new();
        f.read_to_end(&mut zipped).unwrap();
        z.extend_from_slice(&zipped);
        // hand-made latin1 entry
        z.extend_from_slice(&SIG_LOCAL.to_le_bytes());
        z.extend_from_slice(&[20, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        z.extend_from_slice(&crc(b"x").to_le_bytes());
        z.extend_from_slice(&1u32.to_le_bytes());
        z.extend_from_slice(&1u32.to_le_bytes());
        z.extend_from_slice(&1u16.to_le_bytes());
        z.extend_from_slice(&0u16.to_le_bytes());
        z.push(0xE9);
        z.push(b'x');
        z.extend_from_slice(&[0, 0, 0, 0, 0]); // padding so the scan sees the header end
        let r = import_zip(&mut SliceSource(&z), &mut MemSink::default(), &Limits::default()).unwrap();
        assert_eq!(r.card.as_deref(), Some(&b"{}"[..]));
        assert!(r.assets.contains_key("\u{e9}"));
    }

    fn tempfile_for_vec() -> File {
        tmpfile("v").1
    }

    /// `file.originalSize ?? 0 < MAX` = `originalSize ?? true`: a known-size entry
    /// whose header says 0 bytes is never started (fflate then yields nothing for it).
    #[test]
    fn zero_size_header_entries_are_skipped() {
        let mut z = Vec::new();
        for (name, data) in [("card.json", &b""[..]), ("assets/a.png", b"x")] {
            z.extend_from_slice(&SIG_LOCAL.to_le_bytes());
            z.extend_from_slice(&[20, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            z.extend_from_slice(&crc(data).to_le_bytes());
            z.extend_from_slice(&(data.len() as u32).to_le_bytes());
            z.extend_from_slice(&(data.len() as u32).to_le_bytes());
            z.extend_from_slice(&(name.len() as u16).to_le_bytes());
            z.extend_from_slice(&0u16.to_le_bytes());
            z.extend_from_slice(name.as_bytes());
            z.extend_from_slice(data);
        }
        z.extend_from_slice(&[0; 8]);
        let r = import_zip(&mut SliceSource(&z), &mut MemSink::default(), &Limits::default()).unwrap();
        assert!(r.card.is_none());
        assert_eq!(r.assets.len(), 1);
        // the writer gives empty entries a data descriptor so they survive a round trip
        let (p, f) = tmpfile("empty");
        let mut w = ZipOut::new(f);
        w.file_entry("assets/empty.bin", b"").unwrap();
        w.file_entry("card.json", b"{}").unwrap();
        w.finish().unwrap();
        let bytes = std::fs::read(&p).unwrap();
        let r = import_zip(&mut SliceSource(&bytes), &mut MemSink::default(), &Limits::default()).unwrap();
        assert_eq!(r.assets["assets/empty.bin"], asset_key(b""));
        assert_eq!(r.card.as_deref(), Some(&b"{}"[..]));
        let z = zip::ZipArchive::new(std::io::Cursor::new(bytes)).unwrap();
        assert_eq!(z.len(), 2);
        let _ = std::fs::remove_file(p);
    }

    #[test]
    fn oversized_entry_is_excluded_not_kept() {
        let big = vec![7u8; (MAX_ASSET_SIZE_BYTES + 1) as usize];
        let z = fflate_like_zip(&[("assets/big.bin", &big, 6), ("card.json", b"{}", 0)]);
        let mut sink = MemSink::default();
        let r = import_zip(&mut SliceSource(&z), &mut sink, &Limits::default()).unwrap();
        assert_eq!(r.excluded, vec!["assets/big.bin".to_string()]);
        assert!(sink.0.is_empty());
        // exactly 50 MiB is kept
        let edge = vec![7u8; MAX_ASSET_SIZE_BYTES as usize];
        let z = fflate_like_zip(&[("a.bin", &edge, 6)]);
        let r = import_zip(&mut SliceSource(&z), &mut MemSink::default(), &Limits::default()).unwrap();
        assert!(r.excluded.is_empty() && r.assets.len() == 1);
    }

    #[test]
    fn bomb_is_refused() {
        let big = vec![0u8; 64 << 20];
        let z = fflate_like_zip(&[("a.bin", &big, 9), ("b.bin", &big, 9)]);
        assert!(z.len() < 1 << 20);
        let lim = Limits { max_inflated_total: 100 << 20, ..Limits::default() };
        match import_zip(&mut SliceSource(&z), &mut MemSink::default(), &lim) {
            Err(ImportError::Limit(_)) => {}
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn traversal_names_are_only_map_keys() {
        let z = fflate_like_zip(&[("../../evil.txt", b"x", 0), ("C:\\Windows\\a.dll", b"y", 0)]);
        let mut sink = MemSink::default();
        let r = import_zip(&mut SliceSource(&z), &mut sink, &Limits::default()).unwrap();
        assert_eq!(r.assets["../../evil.txt"], asset_key(b"x"));
        assert!(sink.0.keys().all(|k| k.starts_with("assets/") && k.ends_with(".png")));
    }

    #[test]
    fn truncated_and_corrupt_zip_fall_back() {
        let z = fflate_like_zip(&[("card.json", b"{\"a\":1}", 6)]);
        let cut = &z[..40];
        assert!(matches!(import_zip(&mut SliceSource(cut), &mut MemSink::default(), &Limits::default()), Err(ImportError::Fallback(_))));
        let mut bad = z.clone();
        bad[8] = 99; // compression method
        assert!(matches!(import_zip(&mut SliceSource(&bad), &mut MemSink::default(), &Limits::default()), Err(ImportError::Fallback(_))));
        // known-size entry claiming more data than the file has
        let mut w = Vec::new();
        w.extend_from_slice(&SIG_LOCAL.to_le_bytes());
        w.extend_from_slice(&[20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        w.extend_from_slice(&0x7fff_ffffu32.to_le_bytes());
        w.extend_from_slice(&0x7fff_ffffu32.to_le_bytes());
        w.extend_from_slice(&1u16.to_le_bytes());
        w.extend_from_slice(&0u16.to_le_bytes());
        w.extend_from_slice(b"aXYZ");
        assert!(matches!(import_zip(&mut SliceSource(&w), &mut MemSink::default(), &Limits::default()), Err(ImportError::Fallback(_))));
        // zip64 marker without the extra field: fflate would hang; refused
        let mut w = Vec::new();
        w.extend_from_slice(&SIG_LOCAL.to_le_bytes());
        w.extend_from_slice(&[20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        w.extend_from_slice(&0xffff_ffffu32.to_le_bytes());
        w.extend_from_slice(&0xffff_ffffu32.to_le_bytes());
        w.extend_from_slice(&1u16.to_le_bytes());
        w.extend_from_slice(&0u16.to_le_bytes());
        w.extend_from_slice(b"aXYZ");
        assert!(matches!(import_zip(&mut SliceSource(&w), &mut MemSink::default(), &Limits::default()), Err(ImportError::Limit(_))));
    }

    #[test]
    fn writer_roundtrip_and_central_directory() {
        let (p, f) = tmpfile("zip");
        let mut w = ZipOut::new(f);
        w.raw(&[0xff, 0xd8, 0xff, 0xd9]).unwrap();
        w.file_entry("card.json", b"{\"spec\":\"chara_card_v3\"}").unwrap();
        w.begin("assets/other/image/\u{c774}\u{bbf8}\u{c9c0}.png").unwrap();
        w.data(b"abc").unwrap();
        w.data(b"def").unwrap();
        w.end().unwrap();
        w.file_entry("empty.bin", b"").unwrap();
        let size = w.finish().unwrap();
        let bytes = std::fs::read(&p).unwrap();
        assert_eq!(bytes.len() as u64, size);
        let r = import_zip(&mut SliceSource(&bytes), &mut MemSink::default(), &Limits::default()).unwrap();
        assert_eq!(r.card.as_deref(), Some(&b"{\"spec\":\"chara_card_v3\"}"[..]));
        assert_eq!(r.assets["assets/other/image/\u{c774}\u{bbf8}\u{c9c0}.png"], asset_key(b"abcdef"));
        assert_eq!(r.assets["empty.bin"], asset_key(b""));
        // central directory readable by a CD-based reader once the JPEG is cut off
        let z = zip::ZipArchive::new(std::io::Cursor::new(bytes[4..].to_vec())).unwrap();
        let names: Vec<_> = z.file_names().map(str::to_string).collect();
        assert_eq!(names.len(), 3);
        let _ = std::fs::remove_file(p);
    }

    fn png_chunk(t: &[u8], d: &[u8]) -> Vec<u8> {
        let mut v = (d.len() as u32).to_be_bytes().to_vec();
        v.extend_from_slice(t);
        v.extend_from_slice(d);
        let mut c = flate2::Crc::new();
        c.update(t);
        c.update(d);
        v.extend_from_slice(&c.sum().to_be_bytes());
        v
    }

    fn card_png(text: &[(&[u8], &[u8])]) -> Vec<u8> {
        let mut v = vec![0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
        v.extend(png_chunk(b"IHDR", &[0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]));
        for (k, val) in text {
            let mut d = k.to_vec();
            d.push(0);
            d.extend_from_slice(val);
            v.extend(png_chunk(b"tEXt", &d));
        }
        v.extend(png_chunk(b"IDAT", &[1, 2, 3]));
        v.extend(png_chunk(b"IEND", &[]));
        v
    }

    #[test]
    fn png_import_reads_card_and_assets() {
        let png = card_png(&[(b"chara", b"eyJhIjoxfQ=="), (b"chara-ext-asset_:1", b"aGVsbG8="), (b"chara-ext-asset_2", b"d29y\nbGQ"), (b"other", b"zz")]);
        for mode in [PngMode::Stream, PngMode::Buffer] {
            let mut sink = MemSink::default();
            let r = import_png(&mut SliceSource(&png), mode, &mut sink, &Limits::default()).unwrap();
            assert_eq!(r.chara.as_deref(), Some(&b"eyJhIjoxfQ=="[..]));
            assert_eq!(r.assets["1"], asset_key(b"hello"));
            assert_eq!(r.assets["2"], asset_key(b"world"));
            assert_eq!(r.asset_chunks, 2);
            assert_eq!(r.image, card_png(&[]), "trimmed = original minus tEXt");
        }
    }

    #[test]
    fn png_truncated_chunk_differs_by_mode() {
        let mut png = card_png(&[]);
        png.truncate(png.len() - 12); // drop IEND
        let mut d = b"chara-ext-asset_:9".to_vec();
        d.push(0);
        d.extend_from_slice(b"aGVsbG8gd29ybGQ=");
        let mut chunk = png_chunk(b"tEXt", &d);
        chunk.truncate(chunk.len() - 8); // cut inside the value
        png.extend(chunk);
        let s = import_png(&mut SliceSource(&png), PngMode::Stream, &mut MemSink::default(), &Limits::default()).unwrap();
        assert!(s.assets.is_empty(), "stream: a slice past the end is empty");
        let b = import_png(&mut SliceSource(&png), PngMode::Buffer, &mut MemSink::default(), &Limits::default()).unwrap();
        assert_eq!(b.assets.len(), 1, "buffer: the clamped part is used");
    }

    #[test]
    fn node_base64_rules() {
        let dec = |s: &[u8]| {
            let mut d = NodeBase64Decoder::new();
            d.push(s);
            d.finish()
        };
        assert_eq!(dec(b"aGVsbG8="), b"hello");
        assert_eq!(dec(b"aGVsbG8"), b"hello");
        assert_eq!(dec(b"aGV sbG\n8"), b"hello");
        assert_eq!(dec(b"aGVs=bG8"), b"hel");
        assert_eq!(dec(b"A"), b"");
        assert_eq!(dec(b"AAAAA"), vec![0, 0, 0]);
        assert_eq!(dec(b"-_-_"), vec![0xfb, 0xff, 0xbf]);
        assert_eq!(dec("\u{ac00}aGVsbG8".as_bytes()), b"hello");
    }

    #[test]
    fn image_types() {
        assert_eq!(image_type(&[0xff, 0xd8, 0, 0xff, 0xd9]), "JPEG");
        assert_eq!(image_type(&[0xff, 0xd8, 0, 0]), "Unknown");
        assert_eq!(image_type(&[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), "PNG");
        assert_eq!(image_type(b"GIF89a"), "GIF");
        assert_eq!(image_type(b"BM"), "BMP");
        assert_eq!(image_type(b"\0\0\0\0ftypavif"), "AVIF");
        assert_eq!(image_type(b"RIFF\0\0\0\0WEBP"), "WEBP");
        assert_eq!(image_type(b""), "Unknown");
    }

    fn risum(main: &str, assets: &[&[u8]], end: bool) -> Vec<u8> {
        let mut v = vec![111, 0];
        v.extend_from_slice(&(main.len() as u32).to_le_bytes());
        v.extend(crate::rpack::encode(main.as_bytes()));
        for a in assets {
            v.push(1);
            v.extend_from_slice(&(a.len() as u32).to_le_bytes());
            v.extend(crate::rpack::encode(a));
        }
        if end {
            v.push(0);
        }
        v
    }

    #[test]
    fn risum_parse_cases() {
        let main = r#"{"module":{"name":"m","assets":[["a","",""],null]},"type":"risuModule"}"#;
        let f = risum(main, &[b"one", b"two", b"three"], true);
        let mut sink = MemSink::default();
        match parse_risum(&mut SliceSource(&f), &mut sink, &Limits::default()).unwrap() {
            RisumParse::Ok { main: m, type_ok, assets } => {
                assert_eq!(m, main.as_bytes());
                assert!(type_ok);
                assert_eq!(assets, vec![Some(asset_key(b"one")), None, None]);
                assert!(!sink.0.contains_key(&asset_key(b"two")), "no metadata -> not saved, as readModule");
            }
            other => panic!("{other:?}"),
        }
        assert!(matches!(parse_risum(&mut SliceSource(&risum(main, &[b"x"], false)), &mut MemSink::default(), &Limits::default()).unwrap(), RisumParse::Unusual(_)));
        let mut bad = risum(main, &[], true);
        bad[0] = 1;
        assert!(matches!(parse_risum(&mut SliceSource(&bad), &mut MemSink::default(), &Limits::default()).unwrap(), RisumParse::Unusual(_)));
        let other = risum(r#"{"type":"preset"}"#, &[b"x"], true);
        assert!(matches!(parse_risum(&mut SliceSource(&other), &mut MemSink::default(), &Limits::default()).unwrap(), RisumParse::Ok { type_ok: false, .. }));
    }

    #[test]
    fn risum_writer_matches_layout() {
        let (p, f) = tmpfile("risum");
        let mut w = RisumOut::new(f);
        w.main(b"{\"type\":\"risuModule\",\"module\":{\"assets\":[[\"a\",\"\",\"png\"]]}}").unwrap();
        w.asset(b"img").unwrap();
        w.finish().unwrap();
        let bytes = std::fs::read(&p).unwrap();
        let mut sink = MemSink::default();
        match parse_risum(&mut SliceSource(&bytes), &mut sink, &Limits::default()).unwrap() {
            RisumParse::Ok { assets, .. } => assert_eq!(assets, vec![Some(asset_key(b"img"))]),
            other => panic!("{other:?}"),
        }
        let _ = std::fs::remove_file(p);
    }

    #[test]
    fn png_writer_init_quirk_and_text() {
        // base with a "Software" tEXt (kept, minus the 7 bytes read as key) and a chara chunk (dropped)
        let base = card_png(&[(b"Software", b"canvas"), (b"chara", b"old")]);
        let (p, f) = tmpfile("png");
        let mut w = PngOut::new(f);
        w.init(&base).unwrap();
        w.text_base64(b"chara", b"{\"a\":1}").unwrap();
        w.finish().unwrap();
        let out = std::fs::read(&p).unwrap();
        let soft = png_chunk(b"tEXt", b"Software\0canvas");
        let mut expect = base[..8].to_vec();
        expect.extend(png_chunk(b"IHDR", &[0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]));
        expect.extend_from_slice(&soft[7..]);
        expect.extend(png_chunk(b"IDAT", &[1, 2, 3]));
        expect.extend(png_chunk(b"tEXt", b"chara\0eyJhIjoxfQ=="));
        expect.extend(png_chunk(b"IEND", &[]));
        assert_eq!(out, expect);
        let _ = std::fs::remove_file(p);
    }

    #[test]
    fn unsafe_names_refused() {
        for bad in ["../x", "a/../../b", "/etc/passwd", "\\\\srv\\x", "C:/x", "c:x", "a\0b", "a\\..\\b", ""] {
            assert!(!safe_entry_name(bad), "{bad:?}");
        }
        for ok in ["card.json", "module.risum", "x_meta/a.json", "assets/icon/image/main.png", "assets/other/image/..png", "assets/x/y/한글 이름_1.png", "a..b"] {
            assert!(safe_entry_name(ok), "{ok:?}");
        }
        let (p, f) = tmpfile("unsafe");
        let mut w = ZipOut::new(f);
        assert_eq!(w.begin("../x").unwrap_err().kind(), std::io::ErrorKind::InvalidInput);
        drop(w);
        let _ = std::fs::remove_file(p);
    }

    /// [01 00 00 00 00] repeated: no allocation per blob beyond the limit.
    #[test]
    fn risum_blob_bomb_is_bounded() {
        let main = r#"{"module":{"name":"m","assets":[]},"type":"risuModule"}"#;
        let mut f = risum(main, &[], false);
        for _ in 0..1_000_000 {
            f.extend_from_slice(&[1, 0, 0, 0, 0]);
        }
        f.push(0);
        let lim = Limits { max_entries: 1000, ..Limits::default() };
        let mut sink = MemSink::default();
        let t = std::time::Instant::now();
        match parse_risum(&mut SliceSource(&f), &mut sink, &lim).unwrap() {
            RisumParse::Unusual(r) => assert_eq!(r, "too many assets"),
            other => panic!("{other:?}"),
        }
        assert!(sink.0.is_empty());
        assert!(t.elapsed() < std::time::Duration::from_secs(5));
    }

    #[test]
    fn png_text_base64_pieces_join() {
        let data: Vec<u8> = (0..(7u32 << 20) + 5).map(|i| (i * 31 % 251) as u8).collect();
        let (p, f) = tmpfile("b64");
        let mut w = PngOut::new(f);
        w.init(&card_png(&[])).unwrap();
        w.text_base64(b"chara-ext-asset_:1", &data).unwrap();
        w.finish().unwrap();
        let out = std::fs::read(&p).unwrap();
        let r = import_png(&mut SliceSource(&out), PngMode::Buffer, &mut MemSink::default(), &Limits::default()).unwrap();
        assert_eq!(r.assets["1"], asset_key(&data));
        let _ = std::fs::remove_file(p);
    }

    #[test]
    fn js_helpers() {
        assert_eq!(whatwg_utf8(b"\xEF\xBB\xBFchara"), "chara");
        assert_eq!(js_len("a\u{1F600}"), 3);
        assert_eq!(latin1(&[0x41, 0xE9]), "A\u{e9}");
    }
}
