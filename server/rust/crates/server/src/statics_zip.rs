//! The SPA files served straight out of a zip (`Config::app_zip`): the
//! central directory is read once at start into an in-memory index; a request
//! reads only its entry (positional reads, nothing held in memory).
//!
//! - stored entries and Range requests read the byte range directly
//!   (deflated entries with a Range are inflated and skipped up to the start);
//! - a deflated entry whose response the compression layer would gzip
//!   (negotiated `gzip`, compressible type, ≥ 1 KiB) is sent as-is: raw
//!   deflate + gzip header + the zip's CRC-32 and size as the gzip trailer
//!   (no inflate, no deflate). Otherwise it is inflated as it streams and the
//!   normal compression layer runs (br when the client takes it, like Node).
//!
//! The zip may be a whole file or a byte range of a larger file (an APK asset
//! stored with `noCompress`): every zip offset is relative to that range.

use crate::config::AppZip;
use bytes::Bytes;
use std::collections::{HashMap, HashSet};
use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

#[derive(Debug)]
pub struct Entry {
    /// 0 = stored, 8 = deflate.
    pub method: u16,
    pub crc32: u32,
    pub comp_size: u64,
    pub size: u64,
    /// Modification time, epoch ms (extended timestamp / NTFS extra, else DOS time as UTC).
    pub mtime_ms: i64,
    local_header: u64,
    /// Data start within the zip region (read from the local header on first use).
    data_start: OnceLock<u64>,
}

pub struct ZipIndex {
    path: PathBuf,
    file: Arc<std::fs::File>,
    base: u64,
    region_len: u64,
    pub prefer_gzip: bool,
    /// Names relative to the dist root (`index.html`, `assets/x.js`).
    files: HashMap<String, Entry>,
    /// Every directory (relative, no trailing slash; "" = root).
    dirs: HashSet<String>,
}

pub enum Kind<'a> {
    File(&'a Entry),
    Dir,
}

fn u16le(b: &[u8], i: usize) -> u16 {
    u16::from_le_bytes([b[i], b[i + 1]])
}
fn u32le(b: &[u8], i: usize) -> u32 {
    u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]])
}
fn u64le(b: &[u8], i: usize) -> u64 {
    u64::from_le_bytes(b[i..i + 8].try_into().unwrap())
}

fn dos_to_ms(date: u16, time: u16) -> i64 {
    let y = 1980 + (date >> 9) as i32;
    let mo = ((date >> 5) & 15).max(1) as u32;
    let d = (date & 31).max(1) as u32;
    let h = (time >> 11) as u32;
    let mi = ((time >> 5) & 63) as u32;
    let s = ((time & 31) * 2) as u32;
    chrono::NaiveDate::from_ymd_opt(y, mo, d)
        .and_then(|nd| nd.and_hms_opt(h.min(23), mi.min(59), s.min(59)))
        .map(|dt| dt.and_utc().timestamp_millis())
        .unwrap_or(0)
}

fn read_exact_at(f: &mut std::fs::File, pos: u64, buf: &mut [u8]) -> std::io::Result<()> {
    f.seek(SeekFrom::Start(pos))?;
    f.read_exact(buf)
}

/// Positional read from a shared read-only file handle without mutating any
/// seek cursor (eliminates per-request `File::open` syscalls).
fn read_exact_shared(f: &std::fs::File, mut pos: u64, mut buf: &mut [u8]) -> std::io::Result<()> {
    while !buf.is_empty() {
        #[cfg(windows)]
        let n = {
            use std::os::windows::fs::FileExt;
            f.seek_read(buf, pos)?
        };
        #[cfg(unix)]
        let n = {
            use std::os::unix::fs::FileExt;
            f.read_at(buf, pos)?
        };
        #[cfg(not(any(windows, unix)))]
        let n = {
            let _ = pos;
            return Err(std::io::Error::new(std::io::ErrorKind::Unsupported, "positional read unsupported"));
        };
        if n == 0 {
            return Err(std::io::Error::new(std::io::ErrorKind::UnexpectedEof, "unexpected EOF reading zip"));
        }
        pos += n as u64;
        buf = &mut buf[n..];
    }
    Ok(())
}

impl ZipIndex {
    pub fn open(z: &AppZip) -> Result<ZipIndex, String> {
        let err = |m: &str| format!("app zip {}: {m}", z.path.display());
        let mut f = std::fs::File::open(&z.path).map_err(|e| err(&e.to_string()))?;
        let file_len = f.metadata().map_err(|e| err(&e.to_string()))?.len();
        let base = z.offset;
        let region_len = z.length.unwrap_or(file_len.saturating_sub(base));
        if base.checked_add(region_len).map(|e| e > file_len).unwrap_or(true) {
            return Err(err("range outside the file"));
        }
        // End of central directory: last 22 + up to 65535 comment bytes.
        let tail_len = region_len.min(22 + 65535);
        let mut tail = vec![0u8; tail_len as usize];
        read_exact_at(&mut f, base + region_len - tail_len, &mut tail).map_err(|e| err(&e.to_string()))?;
        let eocd = (0..tail.len().saturating_sub(21)).rev().find(|&i| u32le(&tail, i) == 0x0605_4b50).ok_or_else(|| err("not a zip (no end of central directory)"))?;
        let mut count = u16le(&tail, eocd + 10) as u64;
        let mut cd_size = u32le(&tail, eocd + 12) as u64;
        let mut cd_off = u32le(&tail, eocd + 16) as u64;
        // ZIP64 locator right before the EOCD.
        if eocd >= 20 && u32le(&tail, eocd - 20) == 0x0706_4b50 {
            let eocd64 = u64le(&tail, eocd - 20 + 8);
            let mut rec = [0u8; 56];
            read_exact_at(&mut f, base + eocd64, &mut rec).map_err(|e| err(&e.to_string()))?;
            if u32le(&rec, 0) == 0x0606_4b50 {
                count = u64le(&rec, 32);
                cd_size = u64le(&rec, 40);
                cd_off = u64le(&rec, 48);
            }
        }
        if cd_off.checked_add(cd_size).map(|e| e > region_len).unwrap_or(true) {
            return Err(err("central directory outside the zip"));
        }
        let mut cd = vec![0u8; cd_size as usize];
        read_exact_at(&mut f, base + cd_off, &mut cd).map_err(|e| err(&e.to_string()))?;
        let mut raw: Vec<(String, Entry)> = Vec::with_capacity(count as usize);
        let mut explicit_dirs: Vec<String> = Vec::new();
        let mut i = 0usize;
        let mut seen = 0u64;
        while i + 46 <= cd.len() && u32le(&cd, i) == 0x0201_4b50 {
            seen += 1;
            let method = u16le(&cd, i + 10);
            let time = u16le(&cd, i + 12);
            let date = u16le(&cd, i + 14);
            let crc32 = u32le(&cd, i + 16);
            let mut comp_size = u32le(&cd, i + 20) as u64;
            let mut size = u32le(&cd, i + 24) as u64;
            let nlen = u16le(&cd, i + 28) as usize;
            let xlen = u16le(&cd, i + 30) as usize;
            let clen = u16le(&cd, i + 32) as usize;
            let mut local = u32le(&cd, i + 42) as u64;
            let end = i + 46 + nlen + xlen + clen;
            if end > cd.len() {
                return Err(err("truncated central directory"));
            }
            let name = String::from_utf8_lossy(&cd[i + 46..i + 46 + nlen]).replace('\\', "/");
            let mut mtime_ms = dos_to_ms(date, time);
            let extra = &cd[i + 46 + nlen..i + 46 + nlen + xlen];
            let mut x = 0usize;
            while x + 4 <= extra.len() {
                let id = u16le(extra, x);
                let len = u16le(extra, x + 2) as usize;
                let d = &extra[x + 4..(x + 4 + len).min(extra.len())];
                match id {
                    0x0001 => {
                        // ZIP64: present only for the fields that are 0xFFFFFFFF.
                        let mut p = 0;
                        let mut take = |v: &mut u64| {
                            if *v == 0xFFFF_FFFF && p + 8 <= d.len() {
                                *v = u64le(d, p);
                                p += 8;
                            }
                        };
                        take(&mut size);
                        take(&mut comp_size);
                        take(&mut local);
                    }
                    0x5455 if !d.is_empty() && d[0] & 1 != 0 && d.len() >= 5 => {
                        mtime_ms = u32le(d, 1) as i64 * 1000;
                    }
                    0x000a if d.len() >= 32 && u16le(d, 4) == 1 => {
                        // NTFS: FILETIME (100 ns since 1601).
                        let ft = u64le(d, 8);
                        mtime_ms = (ft / 10_000) as i64 - 11_644_473_600_000;
                    }
                    _ => {}
                }
                x += 4 + len;
            }
            i = end;
            if name.ends_with('/') {
                explicit_dirs.push(name.trim_end_matches('/').to_string());
                continue;
            }
            if method != 0 && method != 8 {
                log::warn!("[Static] app zip entry {name}: compression method {method} not supported, skipped");
                continue;
            }
            raw.push((name, Entry { method, crc32, comp_size, size, mtime_ms, local_header: local, data_start: OnceLock::new() }));
        }
        // A wrong offset/length still finds an end record in the tail but its
        // directory offset points at garbage: refuse instead of serving nothing,
        // so `start` fails and the shell can fall back to the folder.
        if seen == 0 || seen != count {
            return Err(err(&format!("central directory has {seen} of {count} entries (wrong offset or length?)")));
        }
        // dist root: the zip root, or `dist/` when the zip holds the folder itself.
        let has = |n: &str| raw.iter().any(|(k, _)| k == n);
        let prefix = if has("index.html") {
            ""
        } else if has("dist/index.html") {
            "dist/"
        } else {
            return Err(err("no index.html (at the root or under dist/)"));
        };
        let mut files = HashMap::with_capacity(raw.len());
        let mut dirs = HashSet::new();
        dirs.insert(String::new());
        for d in explicit_dirs {
            let rel = if prefix.is_empty() { Some(d.as_str()) } else { format!("{d}/").strip_prefix(prefix).map(|r| r.trim_end_matches('/').to_string()).map(|_| d.strip_prefix(prefix).unwrap_or("")) };
            if let Some(rel) = rel {
                dirs.insert(rel.to_string());
            }
        }
        for (name, e) in raw {
            let Some(rel) = name.strip_prefix(prefix) else { continue };
            let mut p = rel;
            while let Some((parent, _)) = p.rsplit_once('/') {
                dirs.insert(parent.to_string());
                p = parent;
            }
            files.insert(rel.to_string(), e);
        }
        let idx = ZipIndex { path: z.path.clone(), file: Arc::new(f), base, region_len, prefer_gzip: z.prefer_gzip, files, dirs };
        // The entry data must really be where the directory says (local header `PK`).
        let index = idx.files.get("index.html").ok_or_else(|| err("no index.html"))?;
        idx.data_pos(index).map_err(|e| err(&format!("index.html: {e}")))?;
        log::info!("[Static] serving dist from zip {} ({} files)", z.path.display(), idx.files.len());
        Ok(idx)
    }

    /// `rel` = path relative to the dist root, no leading slash ("" = root).
    pub fn lookup(&self, rel: &str) -> Option<Kind<'_>> {
        if let Some(e) = self.files.get(rel) {
            return Some(Kind::File(e));
        }
        if self.dirs.contains(rel) {
            return Some(Kind::Dir);
        }
        None
    }

    pub fn get(&self, rel: &str) -> Option<&Entry> {
        self.files.get(rel)
    }

    /// Absolute file position of the entry's data (local header read once).
    fn data_pos(&self, e: &Entry) -> std::io::Result<u64> {
        if let Some(p) = e.data_start.get() {
            return Ok(self.base + p);
        }
        let mut h = [0u8; 30];
        read_exact_shared(&self.file, self.base + e.local_header, &mut h)?;
        if u32le(&h, 0) != 0x0403_4b50 {
            return Err(std::io::Error::other("bad zip local header"));
        }
        let start = e.local_header + 30 + u16le(&h, 26) as u64 + u16le(&h, 28) as u64;
        if start + e.comp_size > self.region_len {
            return Err(std::io::Error::other("zip entry outside the archive"));
        }
        let _ = e.data_start.set(start);
        Ok(self.base + start)
    }

    /// Whole entry, inflated (index.html).
    pub fn read_all(&self, e: &Entry) -> std::io::Result<Vec<u8>> {
        let pos = self.data_pos(e)?;
        let mut comp = vec![0u8; e.comp_size as usize];
        read_exact_shared(&self.file, pos, &mut comp)?;
        if e.method == 0 {
            return Ok(comp);
        }
        let mut out = Vec::with_capacity(e.size as usize);
        flate2::read::DeflateDecoder::new(&comp[..]).read_to_end(&mut out)?;
        Ok(out)
    }

    async fn open_at(&self, pos: u64) -> std::io::Result<tokio::fs::File> {
        use tokio::io::AsyncSeekExt;
        let mut f = tokio::fs::File::open(&self.path).await?;
        f.seek(SeekFrom::Start(pos)).await?;
        Ok(f)
    }

    async fn read_range_shared(&self, pos: u64, len: usize) -> std::io::Result<Vec<u8>> {
        let file = self.file.clone();
        tokio::task::spawn_blocking(move || {
            let mut buf = vec![0u8; len];
            read_exact_shared(&file, pos, &mut buf)?;
            Ok(buf)
        })
        .await
        .map_err(|e| std::io::Error::other(e.to_string()))?
    }

    async fn data_pos_async(&self, e: &Entry) -> std::io::Result<u64> {
        if let Some(p) = e.data_start.get() {
            return Ok(self.base + p);
        }
        // First use of this entry: one 30-byte positional read of its local header.
        self.data_pos(e)
    }

    /// `[start, start + len)` of the entry's content.
    pub async fn stream_range(&self, e: &Entry, start: u64, len: u64) -> std::io::Result<axum::body::Body> {
        use tokio::io::AsyncReadExt;
        const INLINE_LIMIT: u64 = 4 * 1024 * 1024;
        let pos = self.data_pos_async(e).await?;
        if e.method == 0 {
            if len <= INLINE_LIMIT {
                let buf = self.read_range_shared(pos + start, len as usize).await?;
                return Ok(axum::body::Body::from(buf));
            }
            let f = self.open_at(pos + start).await?;
            return Ok(axum::body::Body::from_stream(crate::statics::read_stream(f.take(len))));
        }
        if e.comp_size <= INLINE_LIMIT && start == 0 && len == e.size && e.size <= INLINE_LIMIT {
            let file = self.file.clone();
            let comp_len = e.comp_size as usize;
            let size = e.size as usize;
            let out = tokio::task::spawn_blocking(move || -> std::io::Result<Vec<u8>> {
                let mut comp = vec![0u8; comp_len];
                read_exact_shared(&file, pos, &mut comp)?;
                let mut out = Vec::with_capacity(size);
                flate2::read::DeflateDecoder::new(&comp[..]).read_to_end(&mut out)?;
                Ok(out)
            })
            .await
            .map_err(|err| std::io::Error::other(err.to_string()))??;
            return Ok(axum::body::Body::from(out));
        }
        let f = self.open_at(pos).await?;
        Ok(axum::body::Body::from_stream(inflate_stream(f, e.comp_size, start, len)))
    }

    /// A deflated entry as a gzip member without recompressing: header,
    /// the raw deflate data, CRC-32 + ISIZE from the zip. `None` for stored.
    pub async fn gzip_passthrough(&self, e: &Entry) -> std::io::Result<Option<(u64, axum::body::Body)>> {
        use futures_util::StreamExt;
        use tokio::io::AsyncReadExt;
        const INLINE_LIMIT: u64 = 4 * 1024 * 1024;
        if e.method != 8 {
            return Ok(None);
        }
        let pos = self.data_pos_async(e).await?;
        const HEADER: [u8; 10] = [0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 0xff];
        if e.comp_size <= INLINE_LIMIT {
            let file = self.file.clone();
            let comp_len = e.comp_size as usize;
            let crc32 = e.crc32;
            let size = (e.size & 0xFFFF_FFFF) as u32;
            let out = tokio::task::spawn_blocking(move || -> std::io::Result<Vec<u8>> {
                let mut out = vec![0u8; 10 + comp_len + 8];
                out[..10].copy_from_slice(&HEADER);
                read_exact_shared(&file, pos, &mut out[10..10 + comp_len])?;
                out[10 + comp_len..10 + comp_len + 4].copy_from_slice(&crc32.to_le_bytes());
                out[10 + comp_len + 4..].copy_from_slice(&size.to_le_bytes());
                Ok(out)
            })
            .await
            .map_err(|err| std::io::Error::other(err.to_string()))??;
            return Ok(Some((out.len() as u64, axum::body::Body::from(out))));
        }
        let f = self.open_at(pos).await?;
        let mut trailer = Vec::with_capacity(8);
        trailer.extend_from_slice(&e.crc32.to_le_bytes());
        trailer.extend_from_slice(&((e.size & 0xFFFF_FFFF) as u32).to_le_bytes());
        let body = futures_util::stream::once(async { Ok::<_, std::io::Error>(Bytes::from_static(&HEADER)) })
            .chain(crate::statics::read_stream(f.take(e.comp_size)))
            .chain(futures_util::stream::once(async move { Ok(Bytes::from(trailer)) }));
        Ok(Some((10 + e.comp_size + 8, axum::body::Body::from_stream(body))))
    }
}

/// Inflate `comp_len` bytes of raw deflate from `f`, dropping the first `skip`
/// output bytes and ending after `out_len`.
fn inflate_stream(f: tokio::fs::File, comp_len: u64, skip: u64, out_len: u64) -> impl futures_util::Stream<Item = std::io::Result<Bytes>> + Send {
    struct St {
        f: tokio::fs::File,
        comp_left: u64,
        inbuf: Vec<u8>,
        inpos: usize,
        dec: flate2::Decompress,
        skip: u64,
        out_left: u64,
        failed: bool,
    }
    let st = St { f, comp_left: comp_len, inbuf: Vec::new(), inpos: 0, dec: flate2::Decompress::new(false), skip, out_left: out_len, failed: false };
    futures_util::stream::unfold(st, |mut st| async move {
        use tokio::io::AsyncReadExt;
        if st.out_left == 0 || st.failed {
            return None;
        }
        loop {
            if st.inpos == st.inbuf.len() && st.comp_left > 0 {
                let want = st.comp_left.min(64 * 1024) as usize;
                st.inbuf.resize(want, 0);
                match st.f.read(&mut st.inbuf[..want]).await {
                    Ok(0) => {
                        st.failed = true;
                        return Some((Err(std::io::Error::other("zip entry truncated")), st));
                    }
                    Ok(n) => {
                        st.inbuf.truncate(n);
                        st.inpos = 0;
                        st.comp_left -= n as u64;
                    }
                    Err(e) => {
                        st.failed = true;
                        return Some((Err(e), st));
                    }
                }
            }
            let mut out = Vec::with_capacity(256 * 1024);
            let before = st.dec.total_in();
            let r = st.dec.decompress_vec(&st.inbuf[st.inpos..], &mut out, flate2::FlushDecompress::None);
            st.inpos += (st.dec.total_in() - before) as usize;
            let status = match r {
                Ok(s) => s,
                Err(e) => {
                    st.failed = true;
                    return Some((Err(std::io::Error::other(e.to_string())), st));
                }
            };
            let produced = out.len();
            let mut slice = &out[..];
            if st.skip > 0 {
                let d = (st.skip as usize).min(slice.len());
                slice = &slice[d..];
                st.skip -= d as u64;
            }
            let take = (slice.len() as u64).min(st.out_left) as usize;
            if take > 0 {
                st.out_left -= take as u64;
                let chunk = if take == out.len() { Bytes::from(out) } else { Bytes::copy_from_slice(&slice[..take]) };
                return Some((Ok(chunk), st));
            }
            // Nothing to hand out: the stream ended, or input ran out without output.
            let no_input = st.inpos == st.inbuf.len() && st.comp_left == 0;
            if status == flate2::Status::StreamEnd || (no_input && produced == 0) {
                st.failed = true;
                return Some((Err(std::io::Error::other("zip entry shorter than its size")), st));
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn body_bytes(b: axum::body::Body) -> Vec<u8> {
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async { axum::body::to_bytes(b, usize::MAX).await.unwrap().to_vec() })
    }

    fn sample(n: usize) -> Vec<u8> {
        (0..n).map(|i| ((i * 31 + i / 7) % 251) as u8).collect()
    }

    /// A zip (deflated + stored entries under `dist/`) embedded at an offset
    /// of a bigger file, like an uncompressed APK asset.
    #[test]
    fn embedded_zip_entries_ranges_and_gzip() {
        let dir = std::env::temp_dir().join(format!("risupost-zip-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let big = sample(700_000);
        let mut zbuf = std::io::Cursor::new(Vec::new());
        {
            let mut w = zip::ZipWriter::new(&mut zbuf);
            let defl = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
            let stored = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
            w.add_directory("dist/", stored).unwrap();
            w.start_file("dist/index.html", defl).unwrap();
            w.write_all(b"<html><head></head><body>x</body></html>").unwrap();
            w.start_file("dist/assets/app.js", defl).unwrap();
            w.write_all(&big).unwrap();
            w.start_file("dist/assets/raw.bin", stored).unwrap();
            w.write_all(&big[..5000]).unwrap();
            w.start_file("dist/empty.txt", defl).unwrap();
            w.finish().unwrap();
        }
        let zip_bytes = zbuf.into_inner();
        let mut file = vec![7u8; 1234];
        file.extend_from_slice(&zip_bytes);
        file.extend_from_slice(&[9u8; 999]);
        let path = dir.join("host.apk");
        std::fs::write(&path, &file).unwrap();
        let z = ZipIndex::open(&AppZip { path: path.clone(), offset: 1234, length: Some(zip_bytes.len() as u64), prefer_gzip: false }).unwrap();

        assert!(matches!(z.lookup(""), Some(Kind::Dir)));
        assert!(matches!(z.lookup("assets"), Some(Kind::Dir)));
        assert!(z.lookup("assets/none.js").is_none());
        let e = z.get("assets/app.js").unwrap();
        assert_eq!((e.method, e.size), (8, big.len() as u64));
        assert_eq!(z.read_all(z.get("index.html").unwrap()).unwrap(), b"<html><head></head><body>x</body></html>");
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        let whole = body_bytes(rt.block_on(z.stream_range(e, 0, e.size)).unwrap());
        assert_eq!(whole, big);
        let part = body_bytes(rt.block_on(z.stream_range(e, 300_001, 12_345)).unwrap());
        assert_eq!(part, &big[300_001..300_001 + 12_345]);
        let s = z.get("assets/raw.bin").unwrap();
        assert_eq!(s.method, 0);
        assert_eq!(body_bytes(rt.block_on(z.stream_range(s, 100, 50)).unwrap()), &big[100..150]);
        assert!(rt.block_on(z.gzip_passthrough(s)).unwrap().is_none());
        let (len, gz) = rt.block_on(z.gzip_passthrough(e)).unwrap().unwrap();
        let gz = body_bytes(gz);
        assert_eq!(gz.len() as u64, len);
        let mut out = Vec::new();
        flate2::read::GzDecoder::new(&gz[..]).read_to_end(&mut out).unwrap(); // checks CRC + size
        assert_eq!(out, big);
        let em = z.get("empty.txt").unwrap();
        assert_eq!(em.size, 0);
        drop(rt);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

#[cfg(test)]
mod open_checks {
    use super::*;
    use std::io::Write;

    fn make_zip(with_index: bool) -> Vec<u8> {
        let mut zbuf = std::io::Cursor::new(Vec::new());
        {
            let mut w = zip::ZipWriter::new(&mut zbuf);
            let o = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
            if with_index {
                w.start_file("dist/index.html", o).unwrap();
                w.write_all(b"<html><head></head></html>").unwrap();
            }
            w.start_file("dist/assets/a.js", o).unwrap();
            w.write_all(&[b'x'; 5000]).unwrap();
            w.finish().unwrap();
        }
        zbuf.into_inner()
    }

    fn open_in(name: &str, file: &[u8], offset: u64, length: Option<u64>) -> Result<ZipIndex, String> {
        let dir = std::env::temp_dir().join(format!("risupost-zip-open-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("host.bin");
        std::fs::write(&path, file).unwrap();
        let r = ZipIndex::open(&AppZip { path, offset, length, prefer_gzip: false });
        let _ = std::fs::remove_dir_all(&dir);
        r
    }

    #[test]
    fn accepts_a_good_embedded_zip() {
        let z = make_zip(true);
        let mut file = vec![0u8; 777];
        file.extend_from_slice(&z);
        file.extend_from_slice(&[1u8; 55]);
        let idx = open_in("good", &file, 777, Some(z.len() as u64)).unwrap();
        assert!(idx.get("index.html").is_some() && idx.get("assets/a.js").is_some());
    }

    #[test]
    fn refuses_a_wrong_offset() {
        let z = make_zip(true);
        let mut file = vec![0u8; 777];
        file.extend_from_slice(&z);
        file.extend_from_slice(&[1u8; 55]);
        for off in [776u64, 778] {
            assert!(open_in(&format!("off{off}"), &file, off, Some(z.len() as u64)).is_err(), "offset {off}");
        }
        // Right offset with bytes after the zip (length too long) still reads
        // correctly: the end record is found and every offset checks out.
        assert!(open_in("len", &file, 777, Some(z.len() as u64 + 55)).is_ok());
        // Length too short cuts the end record off.
        assert!(open_in("short", &file, 777, Some(z.len() as u64 - 1)).is_err());
    }

    #[test]
    fn refuses_a_truncated_zip() {
        let z = make_zip(true);
        assert!(open_in("cut-end", &z[..z.len() - 10], 0, None).is_err());
        assert!(open_in("cut-half", &z[..z.len() / 2], 0, None).is_err());
    }

    #[test]
    fn refuses_a_zip_without_index_html() {
        assert!(open_in("noindex", &make_zip(false), 0, None).err().unwrap().contains("index.html"));
    }
}
