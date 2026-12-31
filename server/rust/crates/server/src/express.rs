//! Express 4 response semantics the SPA (and its HTTP caches) can observe:
//! `res.send/json` content types, weak ETag + 304 freshness, the default 404
//! page, and the `compression` middleware filter (br q4 > gzip > deflate,
//! 1 KiB threshold, `Vary: Accept-Encoding`).

use crate::lock::LockExt;
use axum::body::Body;
use axum::extract::Request;
use axum::http::{header, HeaderMap, HeaderValue, Method, Response, StatusCode};
use axum::middleware::Next;
use base64::Engine;
use bytes::Bytes;
use http_body_util::BodyExt;
use sha1::{Digest, Sha1};
use std::io::Write;
use std::sync::Arc;

pub type Resp = Response<Body>;

/// Marks a response produced like `res.send(...)` (buffered body): the send
/// layer adds the weak ETag and answers 304 when the request is fresh.
#[derive(Clone, Copy)]
pub struct SendBody;

/// Path of the request as seen by `shouldCompress` (originalUrl).
#[derive(Clone)]
struct ReqInfo {
    method: Method,
    url: String,
    accept_encoding: Option<String>,
    if_none_match: Option<String>,
    if_modified_since: Option<String>,
    no_cache: bool,
    is_loopback: bool,
}

fn finish(status: StatusCode, content_type: Option<&str>, body: Bytes) -> Resp {
    let mut r = Response::new(Body::from(body.clone()));
    *r.status_mut() = status;
    if let Some(ct) = content_type {
        r.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_str(ct).unwrap());
    }
    r.headers_mut().insert(header::CONTENT_LENGTH, HeaderValue::from(body.len()));
    r.extensions_mut().insert(SendBody);
    r.extensions_mut().insert(BodyBytes(body));
    r
}

#[derive(Clone)]
struct BodyBytes(Bytes);

/// `res.status(s).json(v)` / `res.send(obj)`.
pub fn json(status: u16, v: &serde_json::Value) -> Resp {
    let s = serde_json::to_vec(v).unwrap_or_default();
    finish(code(status), Some("application/json; charset=utf-8"), Bytes::from(s))
}

/// Marks a response that Node produces through `next(err)`: the error
/// middleware writes it to logs.db (`server.rs` error_log_layer).
#[derive(Clone)]
pub struct ErrorLog(pub String);

/// `next(err)` → `{error: message}` with `status` (500, or 413 for
/// entity.too.large), logged like expressErrorMiddleware.
pub fn error(status: u16, message: impl Into<String>) -> Resp {
    let m = message.into();
    let mut r = json(status, &serde_json::json!({ "error": m }));
    r.extensions_mut().insert(ErrorLog(m));
    r
}

/// JSON response from a JS [`crate::value::Value`] (JS number formatting).
pub fn json_value(status: u16, v: &crate::value::Value) -> Resp {
    finish(code(status), Some("application/json; charset=utf-8"), Bytes::from(crate::jsjson::to_vec(v)))
}

pub fn ok_json(v: serde_json::Value) -> Resp {
    json(200, &v)
}

/// `res.status(s).send("text")` (Express defaults strings to text/html).
pub fn html(status: u16, s: impl Into<String>) -> Resp {
    finish(code(status), Some("text/html; charset=utf-8"), Bytes::from(s.into()))
}

/// `res.send(text)` after `res.setHeader('Content-Type', 'text/plain')`-less
/// routes that answer a plain string (e.g. /api/crypto).
pub fn text_as_html(s: String) -> Resp {
    html(200, s)
}

/// `res.send(Buffer)` with an explicit content type.
pub fn bytes(status: u16, content_type: &str, body: impl Into<Bytes>) -> Resp {
    finish(code(status), Some(content_type), body.into())
}

/// `res.send()` (no body, no ETag, no content type).
pub fn send_empty(status: u16) -> Resp {
    let mut r = Response::new(Body::empty());
    *r.status_mut() = code(status);
    r.headers_mut().insert(header::CONTENT_LENGTH, HeaderValue::from(0));
    r
}

/// `res.status(s).end()`.
pub fn end(status: u16) -> Resp {
    send_empty(status)
}

fn code(s: u16) -> StatusCode {
    StatusCode::from_u16(s).unwrap_or(StatusCode::INTERNAL_SERVER_ERROR)
}

pub fn escape_html(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '"' => o.push_str("&quot;"),
            '\'' => o.push_str("&#39;"),
            _ => o.push(c),
        }
    }
    o
}

/// finalhandler's page, used for 404 "Cannot GET /x" and errors without JSON.
pub fn error_page(status: u16, message: &str) -> Resp {
    let body = format!(
        "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Error</title>\n</head>\n<body>\n<pre>{}</pre>\n</body>\n</html>\n",
        escape_html(message).replace('\n', "<br>").replace("  ", " &nbsp;")
    );
    let mut r = Response::new(Body::from(body.clone()));
    *r.status_mut() = code(status);
    let h = r.headers_mut();
    h.insert("content-security-policy", HeaderValue::from_static("default-src 'none'"));
    h.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/html; charset=utf-8"));
    h.insert(header::CONTENT_LENGTH, HeaderValue::from(body.len()));
    r
}

/// Router fallback: Express answers unknown routes (and wrong methods) 404.
pub async fn not_found(req: Request) -> Resp {
    let path = req.uri().path().to_string();
    error_page(404, &format!("Cannot {} {}", req.method(), encode_url(&path)))
}

/// encodeurl (finalhandler escapes the path for the page).
fn encode_url(s: &str) -> String {
    const KEEP: &[u8] = b"!#$&'()*+,-./:;=?@[]_~%";
    let mut o = String::new();
    for &b in s.as_bytes() {
        if b.is_ascii_alphanumeric() || KEEP.contains(&b) {
            o.push(b as char);
        } else {
            o.push_str(&format!("%{b:02X}"));
        }
    }
    o
}

/// etag@1.8 weak entity tag of a body.
pub fn weak_etag(body: &[u8]) -> String {
    let hash = base64::engine::general_purpose::STANDARD.encode(Sha1::digest(body));
    format!("W/\"{:x}-{}\"", body.len(), &hash[..27])
}

/// fresh@0.5: is the cached copy the client holds still valid?
pub fn is_fresh(if_none_match: Option<&str>, if_modified_since: Option<&str>, no_cache: bool, etag: Option<&str>, last_modified: Option<&str>) -> bool {
    if if_none_match.is_none() && if_modified_since.is_none() {
        return false;
    }
    if no_cache {
        return false;
    }
    if let Some(inm) = if_none_match {
        if inm != "*" {
            let Some(etag) = etag else { return false };
            let matched = inm.split(',').map(|t| t.trim()).any(|m| m == etag || format!("W/{m}") == etag || format!("W/{etag}") == m);
            if !matched {
                return false;
            }
        }
    }
    if let Some(ims) = if_modified_since {
        let Some(lm) = last_modified else { return false };
        match (httpdate::parse_http_date(lm), httpdate::parse_http_date(ims)) {
            (Ok(l), Ok(i)) if l <= i => {}
            _ => return false,
        }
    }
    true
}

fn req_info(req: &Request) -> ReqInfo {
    let h = req.headers();
    let get = |n: header::HeaderName| h.get(n).and_then(|v| v.to_str().ok()).map(str::to_string);
    let no_cache = h
        .get(header::CACHE_CONTROL)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.split(',').any(|d| d.trim().eq_ignore_ascii_case("no-cache")))
        .unwrap_or(false);
    let forwarded = h.contains_key("x-forwarded-for") || h.contains_key("forwarded");
    let is_loopback = !forwarded
        && req
            .extensions()
            .get::<axum::extract::ConnectInfo<std::net::SocketAddr>>()
            .is_some_and(|ci| ci.0.ip().is_loopback());
    ReqInfo {
        method: req.method().clone(),
        url: req.uri().path_and_query().map(|p| p.as_str().to_string()).unwrap_or_else(|| "/".into()),
        accept_encoding: get(header::ACCEPT_ENCODING),
        if_none_match: get(header::IF_NONE_MATCH),
        if_modified_since: get(header::IF_MODIFIED_SINCE),
        no_cache,
        is_loopback,
    }
}

/// Outermost layer: ETag/304 for `res.send` bodies, HEAD bodies, then compression.
pub async fn express_layer(req: Request, next: Next) -> Resp {
    let info = req_info(&req);
    let mut resp = next.run(req).await;

    if resp.extensions().get::<SendBody>().is_some() {
        if let Some(BodyBytes(body)) = resp.extensions_mut().remove::<BodyBytes>() {
            let status = resp.status().as_u16();
            let fresh_eligible = (info.method == Method::GET || info.method == Method::HEAD)
                && ((200..300).contains(&status) || status == 304);
            if fresh_eligible {
                if !resp.headers().contains_key(header::ETAG) {
                    let tag = weak_etag(&body);
                    resp.headers_mut().insert(header::ETAG, HeaderValue::from_str(&tag).unwrap());
                }
                let etag = resp.headers().get(header::ETAG).and_then(|v| v.to_str().ok()).map(str::to_string);
                let lm = resp.headers().get(header::LAST_MODIFIED).and_then(|v| v.to_str().ok()).map(str::to_string);
                if is_fresh(info.if_none_match.as_deref(), info.if_modified_since.as_deref(), info.no_cache, etag.as_deref(), lm.as_deref()) {
                    *resp.status_mut() = StatusCode::NOT_MODIFIED;
                }
            }
        }
    }
    let status = resp.status();
    if status == StatusCode::NOT_MODIFIED || status == StatusCode::NO_CONTENT {
        let h = resp.headers_mut();
        h.remove(header::CONTENT_TYPE);
        h.remove(header::CONTENT_LENGTH);
        h.remove(header::TRANSFER_ENCODING);
        *resp.body_mut() = Body::empty();
        return resp;
    }
    let resp = compress(&info, resp).await;
    if info.method == Method::HEAD {
        let (parts, _) = resp.into_parts();
        return Response::from_parts(parts, Body::empty());
    }
    resp
}

// ── compression (server.cjs shouldCompress + compression@1.8) ─────────────

const THRESHOLD: usize = 1024;

fn should_compress(url: &str, headers: &HeaderMap) -> bool {
    if url.starts_with("/proxy")
        || url.starts_with("/api/backup/export")
        || url.starts_with("/api/backup/server/download/")
        || url.starts_with("/api/sync/blobs/read")
        || url.starts_with("/api/cloud-sync/proxy")
    {
        return false;
    }
    let ct = headers.get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("").to_ascii_lowercase();
    if ct.contains("text/event-stream") {
        return false;
    }
    if ct.contains("application/x-ndjson") {
        return url.split('?').next() == Some("/api/plugin-storage/all");
    }
    if ct.starts_with("image/") || ct.starts_with("video/") || ct.starts_with("audio/") {
        return false;
    }
    if ct.contains("application/octet-stream") {
        return true;
    }
    compressible(&ct)
}

/// The encoding the compression layer ([`express_layer`]) would pick for a GET
/// response of `content_type` with a known length `len` (None = left as is).
/// Lets a handler hand over already-compressed bytes (zip deflate → gzip).
pub fn compression_choice(url: &str, content_type: &str, len: usize, accept_encoding: Option<&str>, cache_control: &str) -> Option<&'static str> {
    let mut h = HeaderMap::new();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_str(content_type).ok()?);
    if !should_compress(url, &h) || len < THRESHOLD {
        return None;
    }
    if cache_control.split(',').any(|d| d.trim() == "no-transform") {
        return None;
    }
    negotiate_encoding(accept_encoding).filter(|m| *m != "identity")
}

pub fn compressible(ct: &str) -> bool {
    let mime = ct.trim_start().split(|c: char| c == ';' || c.is_whitespace()).next().unwrap_or("").to_ascii_lowercase();
    if mime.is_empty() {
        return false;
    }
    use crate::compressible_table::COMPRESSIBLE;
    if let Ok(i) = COMPRESSIBLE.binary_search_by(|(t, _)| (*t).cmp(mime.as_str())) {
        return COMPRESSIBLE[i].1;
    }
    mime.starts_with("text/") || mime.ends_with("+json") || mime.ends_with("+text") || mime.ends_with("+xml")
}

/// negotiator@0.6 `encoding(['br','gzip','deflate','identity'], ['br','gzip'])`.
pub fn negotiate_encoding(accept: Option<&str>) -> Option<&'static str> {
    const AVAILABLE: [&str; 4] = ["br", "gzip", "deflate", "identity"];
    const PREFERRED: [&str; 2] = ["br", "gzip"];
    let Some(accept) = accept else { return Some("identity") };
    // (encoding, q, order)
    let mut accepted: Vec<(String, f64, usize)> = Vec::new();
    let mut has_identity = false;
    let mut min_q = 1.0f64;
    for (i, part) in accept.split(',').enumerate() {
        let mut it = part.trim().split(';');
        let enc = it.next().unwrap_or("").trim().to_string();
        if enc.is_empty() {
            continue;
        }
        let mut q = 1.0;
        for p in it {
            let p = p.trim();
            if let Some(v) = p.strip_prefix("q=") {
                q = v.parse().unwrap_or(1.0);
            }
        }
        if enc.eq_ignore_ascii_case("identity") {
            has_identity = true;
        }
        min_q = min_q.min(q);
        accepted.push((enc.to_ascii_lowercase(), q, i));
    }
    if !has_identity {
        let n = accepted.len();
        accepted.push(("identity".into(), min_q, n));
    }
    // getEncodingPriority: best spec by (s, q, o), starting from {o:-1,q:0,s:0}.
    struct Pri {
        enc: &'static str,
        i: usize,
        o: isize,
        q: f64,
        s: u8,
    }
    let mut cands: Vec<Pri> = Vec::new();
    for (i, &enc) in AVAILABLE.iter().enumerate() {
        let mut p = Pri { enc, i, o: -1, q: 0.0, s: 0 };
        for (a, q, o) in &accepted {
            let s = if a == enc { 1 } else if a == "*" { 0 } else { continue };
            let o = *o as isize;
            let better = s > p.s || (s == p.s && (*q > p.q || (*q == p.q && o > p.o)));
            if better {
                p = Pri { enc, i, o, q: *q, s };
            }
        }
        if p.q > 0.0 {
            cands.push(p);
        }
    }
    let pref = |e: &str| PREFERRED.iter().position(|p| *p == e);
    cands.sort_by(|a, b| {
        if a.q != b.q {
            return b.q.partial_cmp(&a.q).unwrap();
        }
        match (pref(a.enc), pref(b.enc)) {
            (None, None) => b.s.cmp(&a.s).then(a.o.cmp(&b.o)).then(a.i.cmp(&b.i)),
            (Some(x), Some(y)) => x.cmp(&y),
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (Some(_), None) => std::cmp::Ordering::Less,
        }
    });
    cands.first().map(|c| c.enc)
}

fn add_vary(headers: &mut HeaderMap, field: &str) {
    let cur = headers.get(header::VARY).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    if cur.split(',').any(|f| f.trim() == "*" || f.trim().eq_ignore_ascii_case(field)) {
        return;
    }
    let next = if cur.is_empty() { field.to_string() } else { format!("{cur}, {field}") };
    headers.insert(header::VARY, HeaderValue::from_str(&next).unwrap());
}

async fn compress(info: &ReqInfo, mut resp: Resp) -> Resp {
    // Skip dynamic Brotli/gzip compression on direct loopback (127.0.0.1 / ::1):
    // avoids 4+ MiB Brotli window allocation and encode+decode CPU overhead on local apps.
    if info.is_loopback {
        return resp;
    }
    // a byte range (/api/asset) is of the plain body: never encode it
    if resp.status() == StatusCode::PARTIAL_CONTENT || !should_compress(&info.url, resp.headers()) {
        return resp;
    }
    let no_transform = resp
        .headers()
        .get(header::CACHE_CONTROL)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.split(',').any(|d| d.trim() == "no-transform"))
        .unwrap_or(false);
    if no_transform {
        return resp;
    }
    add_vary(resp.headers_mut(), "Accept-Encoding");
    let len = resp.headers().get(header::CONTENT_LENGTH).and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<usize>().ok());
    // compression@1.8: the threshold applies only when the length is known;
    // a body without Content-Length is compressed as it streams.
    if len.map(|l| l < THRESHOLD).unwrap_or(false) {
        return resp;
    }
    if resp.headers().get(header::CONTENT_ENCODING).map(|v| v != "identity").unwrap_or(false) {
        return resp;
    }
    if info.method == Method::HEAD {
        return resp;
    }
    let method = match negotiate_encoding(info.accept_encoding.as_deref()) {
        Some(m) if m != "identity" => m,
        _ => return resp,
    };
    let (mut parts, body) = resp.into_parts();
    parts.headers.insert(header::CONTENT_ENCODING, HeaderValue::from_static(method));
    parts.headers.remove(header::CONTENT_LENGTH);
    // Large or unknown-length bodies: compress chunk by chunk (chunked
    // transfer, like Node) instead of holding the whole body in memory.
    if len.map(|l| l >= STREAM_FROM).unwrap_or(true) {
        return Response::from_parts(parts, Body::from_stream(encode_stream(method, body)));
    }
    let Ok(collected) = body.collect().await else {
        return Response::from_parts(parts, Body::empty());
    };
    let raw = collected.to_bytes();
    let encoded = tokio::task::spawn_blocking(move || encode(method, &raw)).await.unwrap_or_default();
    parts.headers.insert(header::CONTENT_LENGTH, HeaderValue::from(encoded.len()));
    Response::from_parts(parts, Body::from(encoded))
}

/// Bodies at least this long (or of unknown length) are compressed as a stream.
const STREAM_FROM: usize = 1024 * 1024;

/// Output buffer the encoders write into; drained after every input chunk.
#[derive(Clone, Default)]
struct Sink(Arc<std::sync::Mutex<Vec<u8>>>);
impl Write for Sink {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        self.0.lock_or_recover().extend_from_slice(b);
        Ok(b.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
impl Sink {
    fn take(&self) -> Bytes {
        Bytes::from(std::mem::take(&mut *self.0.lock_or_recover()))
    }
}

enum StreamEnc {
    Br(Box<brotli::CompressorWriter<Sink>>),
    Gz(flate2::write::GzEncoder<Sink>),
    Zl(flate2::write::ZlibEncoder<Sink>),
}

/// Same encoder settings as [`encode`], fed frame by frame. Data frames go
/// through the encoder on a blocking thread; the output keeps body order.
fn encode_stream(method: &'static str, body: Body) -> impl futures_util::Stream<Item = Result<Bytes, std::io::Error>> + Send {
    let (tx, rx) = tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(4);
    tokio::spawn(async move {
        let sink = Sink::default();
        let mut enc = Some(match method {
            "br" => StreamEnc::Br(Box::new(brotli::CompressorWriter::new(sink.clone(), 16 * 1024, 4, 22))),
            "gzip" => StreamEnc::Gz(flate2::write::GzEncoder::new(sink.clone(), flate2::Compression::default())),
            _ => StreamEnc::Zl(flate2::write::ZlibEncoder::new(sink.clone(), flate2::Compression::default())),
        });
        let mut stream = body.into_data_stream();
        use futures_util::StreamExt;
        loop {
            let next = stream.next().await;
            let last = next.is_none();
            let chunk = match next {
                Some(Ok(c)) => Some(c),
                Some(Err(e)) => {
                    let _ = tx.send(Err(std::io::Error::other(e.to_string()))).await;
                    return;
                }
                None => None,
            };
            let mut e = enc.take().unwrap();
            let s2 = sink.clone();
            // compress off the runtime threads (a 256 KiB chunk at br q4 is ~1 ms)
            let r = tokio::task::spawn_blocking(move || {
                if let Some(c) = &chunk {
                    let _ = match &mut e {
                        StreamEnc::Br(w) => w.write_all(c),
                        StreamEnc::Gz(w) => w.write_all(c),
                        StreamEnc::Zl(w) => w.write_all(c),
                    };
                    (Some(e), s2.take())
                } else {
                    match e {
                        StreamEnc::Br(mut w) => {
                            let _ = w.flush();
                            drop(w); // finishes the brotli stream into the sink
                        }
                        StreamEnc::Gz(w) => {
                            let _ = w.finish();
                        }
                        StreamEnc::Zl(w) => {
                            let _ = w.finish();
                        }
                    }
                    (None, s2.take())
                }
            })
            .await;
            let Ok((next_enc, out)) = r else { return };
            enc = next_enc;
            if !out.is_empty() && tx.send(Ok(out)).await.is_err() {
                return;
            }
            if last {
                return;
            }
        }
    });
    futures_util::stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|b| (b, rx)) })
}

fn encode(method: &str, raw: &[u8]) -> Vec<u8> {
    match method {
        "br" => {
            let mut out = Vec::with_capacity(raw.len() / 3);
            {
                let mut w = brotli::CompressorWriter::new(&mut out, 16 * 1024, 4, 22);
                let _ = w.write_all(raw);
            }
            out
        }
        "gzip" => {
            let mut e = flate2::write::GzEncoder::new(Vec::with_capacity(raw.len() / 3), flate2::Compression::default());
            let _ = e.write_all(raw);
            e.finish().unwrap_or_default()
        }
        _ => {
            let mut e = flate2::write::ZlibEncoder::new(Vec::with_capacity(raw.len() / 3), flate2::Compression::default());
            let _ = e.write_all(raw);
            e.finish().unwrap_or_default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn etag_matches_node() {
        // require('etag')('', {weak:true})
        assert_eq!(weak_etag(b""), "W/\"0-2jmj7l5rSw0yVb/vlWAYkK/YBwk\"");
    }
    #[test]
    fn negotiation() {
        assert_eq!(negotiate_encoding(Some("gzip, deflate, br, zstd")), Some("br"));
        assert_eq!(negotiate_encoding(Some("gzip, deflate")), Some("gzip"));
        assert_eq!(negotiate_encoding(Some("deflate")), Some("deflate"));
        assert_eq!(negotiate_encoding(Some("identity")), Some("identity"));
        assert_eq!(negotiate_encoding(Some("gzip;q=0.5, br;q=0.4")), Some("gzip"));
        assert_eq!(negotiate_encoding(None), Some("identity"));
    }
    #[test]
    fn compressible_types() {
        assert!(compressible("application/json; charset=utf-8"));
        assert!(compressible("text/html; charset=utf-8"));
        assert!(compressible("application/javascript; charset=UTF-8"));
        assert!(!compressible("image/png"));
    }
}
