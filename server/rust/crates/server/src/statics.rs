//! `express.static` (serve-static 1.16 / send 0.19) for `dist/` and
//! `/assets` (1 y immutable), plus the `GET /` index injection.
//! Runs before the API router, like the Node middleware order.

use crate::lock::LockExt;
use crate::express::{self, Resp};
use crate::state::AppState;
use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{header, HeaderValue, Method, Response, StatusCode};
use axum::middleware::Next;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::UNIX_EPOCH;
use tokio::io::{AsyncReadExt, AsyncSeekExt};

struct Mount {
    prefix: &'static str,
    root: PathBuf,
    /// Same mount inside the zip index ("assets/" or "").
    zip_prefix: &'static str,
    cache_control: &'static str,
}

pub struct Statics {
    mounts: Vec<Mount>,
    index_path: PathBuf,
    /// (mtime ms, size, injected html) of the last served index.html.
    index_cache: std::sync::Mutex<Option<(i64, u64, Arc<String>)>>,
    /// `Config::app_zip`: dist comes from this zip instead of the folder.
    zip: Option<Arc<crate::statics_zip::ZipIndex>>,
}

impl Statics {
    pub fn new(dist: &Path) -> Self {
        Statics {
            mounts: vec![
                Mount { prefix: "/assets", root: dist.join("assets"), zip_prefix: "assets/", cache_control: "public, max-age=31536000, immutable" },
                Mount { prefix: "", root: dist.to_path_buf(), zip_prefix: "", cache_control: "public, max-age=0" },
            ],
            index_path: dist.join("index.html"),
            index_cache: std::sync::Mutex::new(None),
            zip: None,
        }
    }

    /// Serve dist out of `zip` (index read once, entries on demand).
    pub fn with_zip(dist: &Path, zip: crate::statics_zip::ZipIndex) -> Self {
        let mut s = Self::new(dist);
        s.zip = Some(Arc::new(zip));
        s
    }
}

/// `Accept-Encoding` lists gzip (or `*`) with a non-zero q.
fn accepts_gzip(accept: Option<&str>) -> bool {
    let Some(a) = accept else { return false };
    a.split(',').any(|part| {
        let mut it = part.trim().split(';');
        let enc = it.next().unwrap_or("").trim();
        let q = it.find_map(|p| p.trim().strip_prefix("q=").map(|v| v.parse::<f64>().unwrap_or(1.0))).unwrap_or(1.0);
        (enc.eq_ignore_ascii_case("gzip") || enc == "*") && q > 0.0
    })
}

/// Where the bytes of a static response come from.
enum Src<'a> {
    Folder(&'a Path),
    Zip(&'a crate::statics_zip::ZipIndex, &'a crate::statics_zip::Entry),
}

pub fn mime_for(path: &str) -> String {
    let ext = path.rsplit('/').next().and_then(|f| f.rsplit_once('.')).map(|(_, e)| e.to_ascii_lowercase());
    // mime@1 lookup: the last extension; a name without a dot is looked up
    // as the whole name (matches nothing here).
    let ext = ext.unwrap_or_default();
    use crate::mime_table::MIME_TABLE;
    match MIME_TABLE.binary_search_by(|(e, _, _)| (*e).cmp(ext.as_str())) {
        Ok(i) => {
            let (_, t, cs) = MIME_TABLE[i];
            if cs { format!("{t}; charset=UTF-8") } else { t.to_string() }
        }
        Err(_) => "application/octet-stream".to_string(),
    }
}

fn percent_decode(s: &str) -> Option<String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let h = bytes.get(i + 1..i + 3)?;
            let v = u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok()?;
            out.push(v);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

fn redirect_page(loc: &str) -> Resp {
    let body = format!(
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Redirecting</title>\n</head>\n<body>\n<pre>Redirecting to {}</pre>\n</body>\n</html>\n",
        express::escape_html(loc)
    );
    let mut r = Response::new(Body::from(body.clone()));
    *r.status_mut() = StatusCode::MOVED_PERMANENTLY;
    let h = r.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/html; charset=UTF-8"));
    h.insert(header::CONTENT_LENGTH, HeaderValue::from(body.len()));
    h.insert("content-security-policy", HeaderValue::from_static("default-src 'none'"));
    h.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    if let Ok(v) = HeaderValue::from_str(loc) {
        h.insert(header::LOCATION, v);
    }
    r
}

/// Request parts the static handler needs (Request<Body> is not Sync).
struct Meta {
    method: Method,
    uri: axum::http::Uri,
    headers: axum::http::HeaderMap,
}

enum Outcome {
    Next,
    Done(Resp),
}

async fn try_mount(m: &Mount, zip: Option<&crate::statics_zip::ZipIndex>, req: &Meta, rel: &str, query: Option<&str>) -> Outcome {
    // send: decode, reject NUL / traversal / dotfiles (-> fall through).
    let Some(decoded) = percent_decode(rel) else { return Outcome::Next };
    if decoded.contains('\0') || decoded.contains('\\') {
        return Outcome::Next;
    }
    let segs: Vec<&str> = decoded.split('/').collect();
    if segs.iter().any(|s| *s == ".." || (s.starts_with('.') && !s.is_empty()) || s.contains(':')) {
        return Outcome::Next;
    }
    let mut path = m.root.clone();
    for s in segs.iter().filter(|s| !s.is_empty()) {
        path.push(s);
    }
    // Folder: stat; zip: the in-memory index (same file/dir outcomes).
    let zip_name = {
        let parts: Vec<&str> = segs.iter().copied().filter(|s| !s.is_empty()).collect();
        format!("{}{}", m.zip_prefix, parts.join("/")).trim_end_matches('/').to_string()
    };
    let (is_dir, file) = match zip {
        Some(z) => match z.lookup(&zip_name) {
            None => return Outcome::Next,
            Some(crate::statics_zip::Kind::Dir) => (true, None),
            Some(crate::statics_zip::Kind::File(e)) => (false, Some(Src::Zip(z, e))),
        },
        None => match tokio::fs::metadata(&path).await {
            Err(_) => return Outcome::Next,
            Ok(meta) if meta.is_dir() => (true, None),
            Ok(_) => (false, Some(Src::Folder(&path))),
        },
    };
    let trailing = decoded.ends_with('/');
    if is_dir {
        if trailing {
            return Outcome::Next;
        }
        let full = req.uri.path();
        let mut loc = format!("{full}/");
        while loc.starts_with("//") {
            loc.remove(0);
        }
        if let Some(q) = query {
            loc.push('?');
            loc.push_str(q);
        }
        return Outcome::Done(redirect_page(&loc));
    }
    if trailing {
        return Outcome::Next;
    }
    let Some(src) = file else { return Outcome::Next };
    Outcome::Done(serve_file(req, &path, src, m.cache_control).await)
}

async fn serve_file(req: &Meta, path: &Path, src: Src<'_>, cache_control: &str) -> Resp {
    let (size, mtime_ms, crc) = match &src {
        Src::Folder(p) => {
            let Ok(meta) = tokio::fs::metadata(p).await else { return express::error_page(404, "Not Found") };
            // Node: new Date(Math.round(mtimeMs)).
            let mtime_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| ((d.as_nanos() + 500_000) / 1_000_000) as i64)
                .unwrap_or(0);
            (meta.len(), mtime_ms, None)
        }
        // Zip: size + entry time like send, plus the entry's CRC-32 so the
        // ETag changes with the content even when the zip was built with a
        // fixed timestamp. Last-Modified stays the entry time.
        Src::Zip(_, e) => (e.size, e.mtime_ms, Some(e.crc32)),
    };
    let etag = match crc {
        None => format!("W/\"{:x}-{:x}\"", size, mtime_ms),
        Some(c) => format!("W/\"{:x}-{:x}-{:08x}\"", size, mtime_ms, c),
    };
    let last_modified = httpdate::fmt_http_date(UNIX_EPOCH + std::time::Duration::from_secs((mtime_ms / 1000) as u64));
    let h = &req.headers;
    let hv = |n: header::HeaderName| h.get(n).and_then(|v| v.to_str().ok());

    let mut builder = Response::builder()
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, cache_control)
        .header(header::LAST_MODIFIED, &last_modified)
        .header(header::ETAG, &etag)
        .header(header::CONTENT_TYPE, mime_for(&path.to_string_lossy().replace('\\', "/")));

    // Preconditions (send isPreconditionFailure).
    if let Some(im) = hv(header::IF_MATCH) {
        let ok = im.trim() == "*" || im.split(',').map(|t| t.trim()).any(|t| t == etag || format!("W/{t}") == etag);
        if !ok {
            return express::error_page(412, "Precondition Failed");
        }
    } else if let Some(ius) = hv(header::IF_UNMODIFIED_SINCE) {
        if let Ok(d) = httpdate::parse_http_date(ius) {
            if UNIX_EPOCH + std::time::Duration::from_secs((mtime_ms / 1000) as u64) > d {
                return express::error_page(412, "Precondition Failed");
            }
        }
    }

    let no_cache = hv(header::CACHE_CONTROL).map(|v| v.split(',').any(|d| d.trim() == "no-cache")).unwrap_or(false);
    if express::is_fresh(hv(header::IF_NONE_MATCH), hv(header::IF_MODIFIED_SINCE), no_cache, Some(&etag), Some(&last_modified)) {
        let mut r = builder.status(304).body(Body::empty()).unwrap();
        r.headers_mut().remove(header::CONTENT_TYPE);
        return r;
    }

    // Single byte range (send ignores multi-range requests).
    let mut start = 0u64;
    let mut end = size.saturating_sub(1);
    let mut status = 200u16;
    if let Some(range) = hv(header::RANGE) {
        let if_range_ok = match hv(header::IF_RANGE) {
            None => true,
            Some(ir) if ir.contains('"') => ir.contains(&etag[2..]) || ir == etag,
            Some(ir) => httpdate::parse_http_date(ir).map(|d| d >= UNIX_EPOCH + std::time::Duration::from_secs((mtime_ms / 1000) as u64)).unwrap_or(false),
        };
        if if_range_ok {
            if let Some(spec) = range.strip_prefix("bytes=") {
                let parts: Vec<&str> = spec.split(',').collect();
                if parts.len() == 1 {
                    let (a, b) = parts[0].trim().split_once('-').unwrap_or(("", ""));
                    let parsed = match (a.trim(), b.trim()) {
                        ("", suf) => suf.parse::<u64>().ok().map(|n| (size.saturating_sub(n), size.saturating_sub(1))),
                        (s, "") => s.parse::<u64>().ok().map(|s| (s, size.saturating_sub(1))),
                        (s, e) => match (s.parse::<u64>(), e.parse::<u64>()) {
                            (Ok(s), Ok(e)) => Some((s, e.min(size.saturating_sub(1)))),
                            _ => None,
                        },
                    };
                    match parsed {
                        Some((s, e)) if s <= e && s < size => {
                            start = s;
                            end = e;
                            status = 206;
                            builder = builder.header(header::CONTENT_RANGE, format!("bytes {s}-{e}/{size}"));
                        }
                        Some(_) => {
                            // send's 416 error reaches server.cjs's error handler
                            // with send's headers already set: 500 JSON under the
                            // file's content type (observed Node behaviour).
                            let body = br#"{"error":"Range Not Satisfiable"}"#;
                            let ct = format!("{}; charset=utf-8", mime_for(&path.to_string_lossy().replace('\\', "/")).split(';').next().unwrap_or(""));
                            let mut r = builder
                                .status(500)
                                .header(header::CONTENT_RANGE, format!("bytes */{size}"))
                                .header(header::CONTENT_LENGTH, body.len())
                                .body(Body::from(&body[..]))
                                .unwrap();
                            r.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_str(&ct).unwrap());
                            return r;
                        }
                        None => {}
                    }
                }
            }
        }
    }
    let len = if size == 0 { 0 } else { end - start + 1 };
    if let Src::Zip(z, e) = src {
        // A deflated entry the compression layer would gzip anyway: hand over
        // the stored deflate stream as a gzip member (no inflate/deflate).
        if status == 200 && req.method == Method::GET && e.method == 8 {
            let ct = mime_for(&path.to_string_lossy().replace('\\', "/"));
            let url = req.uri.path_and_query().map(|p| p.as_str()).unwrap_or("/");
            let accept = hv(header::ACCEPT_ENCODING);
            let choice = express::compression_choice(url, &ct, size as usize, accept, cache_control);
            let take_gzip = choice == Some("gzip") || (z.prefer_gzip && choice.is_some() && accepts_gzip(accept));
            if take_gzip {
                if let Ok(Some((gz_len, body))) = z.gzip_passthrough(e).await {
                    return builder
                        .status(200)
                        .header(header::CONTENT_ENCODING, "gzip")
                        .header(header::CONTENT_LENGTH, gz_len)
                        .body(body)
                        .unwrap();
                }
            }
        }
        let builder = builder.status(status).header(header::CONTENT_LENGTH, len);
        if req.method == Method::HEAD || len == 0 {
            return builder.body(Body::empty()).unwrap();
        }
        return match z.stream_range(e, start, len).await {
            Ok(body) => builder.body(body).unwrap(),
            Err(_) => express::error_page(500, "Internal Server Error"),
        };
    }
    let builder = builder.status(status).header(header::CONTENT_LENGTH, len);
    if req.method == Method::HEAD || len == 0 {
        return builder.body(Body::empty()).unwrap();
    }
    let Ok(mut file) = tokio::fs::File::open(path).await else {
        return express::error_page(404, "Not Found");
    };
    if start > 0 && file.seek(std::io::SeekFrom::Start(start)).await.is_err() {
        return express::error_page(500, "Internal Server Error");
    }
    let stream = read_stream(file.take(len));
    builder.body(Body::from_stream(stream)).unwrap()
}

pub fn read_stream<R: tokio::io::AsyncRead + Unpin + Send + 'static>(
    mut r: R,
) -> impl futures_util::Stream<Item = std::io::Result<bytes::Bytes>> + Send {
    futures_util::stream::poll_fn(move |cx| {
        let mut buf = vec![0u8; 64 * 1024];
        let mut rb = tokio::io::ReadBuf::new(&mut buf);
        match std::pin::Pin::new(&mut r).poll_read(cx, &mut rb) {
            std::task::Poll::Ready(Ok(())) => {
                let n = rb.filled().len();
                if n == 0 {
                    std::task::Poll::Ready(None)
                } else {
                    buf.truncate(n);
                    std::task::Poll::Ready(Some(Ok(bytes::Bytes::from(buf))))
                }
            }
            std::task::Poll::Ready(Err(e)) => std::task::Poll::Ready(Some(Err(e))),
            std::task::Poll::Pending => std::task::Poll::Pending,
        }
    })
}

/// Middleware placed before the router.
pub async fn static_layer(State(state): State<AppState>, req: Request, next: Next) -> Resp {
    if req.method() != Method::GET && req.method() != Method::HEAD {
        return next.run(req).await;
    }
    let meta = Meta { method: req.method().clone(), uri: req.uri().clone(), headers: req.headers().clone() };
    let path = meta.uri.path().to_string();
    let query = meta.uri.query().map(str::to_string);
    for m in &state.statics.mounts {
        // Path relative to the mount, always starting with '/'.
        let rel = if m.prefix.is_empty() {
            path.as_str()
        } else if path.eq_ignore_ascii_case(m.prefix) {
            "/"
        } else if path.len() > m.prefix.len() && path[..m.prefix.len()].eq_ignore_ascii_case(m.prefix) && path.as_bytes()[m.prefix.len()] == b'/' {
            &path[m.prefix.len()..]
        } else {
            continue;
        };
        if let Outcome::Done(r) = try_mount(m, state.statics.zip.as_deref(), &meta, rel, query.as_deref()).await {
            return r;
        }
    }
    next.run(req).await
}

impl Statics {
    /// `release_memory`: forget the injected index.html (rebuilt on next `GET /`).
    pub fn clear_index_cache(&self) {
        *self.index_cache.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

/// `GET /`: dist/index.html with the `__NODE__` flags injected into <head>.
pub async fn index(State(state): State<AppState>) -> Resp {
    let s = &state.statics;
    if let Some(z) = &s.zip {
        // The zip does not change while the server runs: inject once.
        if let Some((_, _, html)) = s.index_cache.lock_or_recover().clone() {
            return express::html(200, html.as_str());
        }
        let Some(e) = z.get("index.html") else {
            return express::json(500, &serde_json::json!({"error": "ENOENT: index.html missing"}));
        };
        let Ok(raw) = z.read_all(e).map(|b| String::from_utf8_lossy(&b).into_owned()) else {
            return express::json(500, &serde_json::json!({"error": "index.html unreadable"}));
        };
        let html = Arc::new(inject_head(&raw));
        *s.index_cache.lock_or_recover() = Some((e.mtime_ms, e.size, html.clone()));
        return express::html(200, html.as_str());
    }
    let Ok(meta) = tokio::fs::metadata(&s.index_path).await else {
        return express::json(500, &serde_json::json!({"error": "ENOENT: index.html missing"}));
    };
    let mtime = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0);
    if let Some((m, sz, html)) = s.index_cache.lock_or_recover().clone() {
        if m == mtime && sz == meta.len() {
            return express::html(200, html.as_str());
        }
    }
    let Ok(raw) = tokio::fs::read_to_string(&s.index_path).await else {
        return express::json(500, &serde_json::json!({"error": "index.html unreadable"}));
    };
    let html = Arc::new(inject_head(&raw));
    *s.index_cache.lock_or_recover() = Some((mtime, meta.len(), html.clone()));
    express::html(200, html.as_str())
}

const INJECT: &str = "<script>globalThis.__NODE__ = true; globalThis.__PATCH_SYNC__ = true</script>";

/// node-html-parser `head.innerHTML = INJECT + head.innerHTML; root.toString()`.
/// The parser round trip drops comments and prints void elements written as
/// `<x ... />` as `<x ... >`; script/style bodies stay raw. That is all the
/// Vite index uses; the conformance suite checks the bytes against Node.
pub fn inject_head(raw: &str) -> String {
    let html = reserialize(raw);
    let lower = html.to_ascii_lowercase();
    if let Some(pos) = lower.find("<head") {
        if let Some(close) = lower[pos..].find('>') {
            let at = pos + close + 1;
            let mut out = String::with_capacity(html.len() + INJECT.len());
            out.push_str(&html[..at]);
            out.push_str(INJECT);
            out.push_str(&html[at..]);
            return out;
        }
    }
    format!("{INJECT}{html}")
}

const VOID: &[&str] = &["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"];

fn reserialize(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let lower = raw.to_ascii_lowercase();
    let mut i = 0;
    let b = raw.as_bytes();
    while i < b.len() {
        if lower[i..].starts_with("<!--") {
            match lower[i + 4..].find("-->") {
                Some(e) => i = i + 4 + e + 3,
                None => i = b.len(),
            }
            continue;
        }
        if b[i] == b'<' {
            let Some(rel_end) = raw[i..].find('>') else {
                out.push_str(&raw[i..]);
                break;
            };
            let tag = &raw[i..i + rel_end + 1];
            let name: String = tag[1..].chars().take_while(|c| c.is_ascii_alphanumeric()).collect::<String>().to_ascii_lowercase();
            if VOID.contains(&name.as_str()) && tag.ends_with("/>") {
                out.push_str(&tag[..tag.len() - 2]);
                out.push('>');
            } else {
                out.push_str(tag);
            }
            i += rel_end + 1;
            if name == "script" || name == "style" {
                let close = format!("</{name}");
                if let Some(e) = lower[i..].find(&close) {
                    out.push_str(&raw[i..i + e]);
                    i += e;
                }
            }
            continue;
        }
        let next = raw[i..].find('<').map(|n| i + n).unwrap_or(b.len());
        out.push_str(&raw[i..next]);
        i = next;
    }
    out
}
