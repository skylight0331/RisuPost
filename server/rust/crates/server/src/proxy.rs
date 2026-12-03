//! 묶음 G: `/proxy`·`/proxy2` (reverse proxy), `/hub-proxy/*`, and
//! `/api/model-preset/google-service-account/token`.
//!
//! The Node server relays with undici `fetch`; this file reproduces what an
//! upstream and the browser can observe from that: the request-header rules
//! of `new Headers()` + fetch (ByteString conversion, value trimming, token
//! names, `host`/`connection` ignored, `content-length` must match, the
//! default `accept`/`accept-language`/`sec-fetch-mode`/`user-agent`/
//! `accept-encoding`, `text/plain;charset=UTF-8` for string bodies), redirect
//! following (20 hops, method/body/header rewriting), automatic response
//! decompression (gzip/deflate/br/zstd), and on the way back Express
//! `res.set` (charset appended to text/json content types) plus the header
//! strip list. Bodies stream through without buffering.

use crate::body::{self, ReqBody};
use crate::express::{self, Resp};
use crate::logs_db::LogsDb;
use crate::state::{header_latin1, AppState};
use axum::body::Body;
use axum::http::{HeaderMap, HeaderName, HeaderValue, Method, Response, StatusCode};
use bytes::Bytes;
use futures_util::StreamExt;
use serde_json::json;
use std::sync::{Arc, OnceLock};
use std::time::Duration;
use tokio::time::Instant;

pub const HUB_URL: &str = "https://sv.risuai.xyz";
pub const GOOGLE_OAUTH_TOKEN_URI: &str = "https://oauth2.googleapis.com/token";
const PROXY_IDLE_TIMEOUT_MS: u64 = 600_000;

// ── HTTP clients ────────────────────────────────────────────────────────────

fn builder() -> reqwest::ClientBuilder {
    reqwest::Client::builder()
        .no_proxy() // neither undici fetch nor node:http read *_PROXY
        .referer(false) // Node fetch has no referrer client
        .pool_idle_timeout(Duration::from_secs(4))
        .tcp_nodelay(true)
        // A half-dead upstream connection (phone radio switched, NAT entry
        // dropped while the device slept) sends no FIN: without keepalive the
        // read just waits for the idle timeout (10 min by default). Probing
        // after 20 s of silence, every 10 s, gives up after ~1 min instead —
        // a live but quiet thinking model still ACKs the probes, so it is
        // never cut by this. (Retries are ignored where the OS can't set them.)
        .tcp_keepalive(Duration::from_secs(20))
        .tcp_keepalive_interval(Duration::from_secs(10))
        .tcp_keepalive_retries(4)
}

/// undici `fetch` stand-in: decompresses, follows up to 20 redirects.
pub fn fetch_client() -> &'static reqwest::Client {
    static C: OnceLock<reqwest::Client> = OnceLock::new();
    C.get_or_init(|| builder().redirect(reqwest::redirect::Policy::limited(20)).build().expect("http client"))
}

/// `fetch(.., {redirect: 'manual'})` (hub proxy).
pub fn manual_client() -> &'static reqwest::Client {
    static C: OnceLock<reqwest::Client> = OnceLock::new();
    C.get_or_init(|| builder().redirect(reqwest::redirect::Policy::none()).build().expect("http client"))
}

/// node:http `request` stand-in (model-jobs, proxy-stream-jobs): raw bytes,
/// no decompression, no redirects.
pub fn raw_client() -> &'static reqwest::Client {
    static C: OnceLock<reqwest::Client> = OnceLock::new();
    C.get_or_init(|| {
        builder()
            .redirect(reqwest::redirect::Policy::none())
            .no_gzip()
            .no_brotli()
            .no_deflate()
            .no_zstd()
            .build()
            .expect("http client")
    })
}

// ── small JS/Express helpers ────────────────────────────────────────────────

/// `parseInt(raw, 10)` for a positive timeout header (getRequestTimeoutMs).
pub fn parse_timeout_header(raw: Option<&str>) -> Option<u64> {
    let s = raw?.trim_start();
    let (neg, digits) = match s.as_bytes().first() {
        Some(b'-') => (true, &s[1..]),
        Some(b'+') => (false, &s[1..]),
        _ => (false, s),
    };
    let n: String = digits.chars().take_while(|c| c.is_ascii_digit()).collect();
    if n.is_empty() || neg {
        return None;
    }
    let v: f64 = n.parse().ok()?;
    if v <= 0.0 {
        return None;
    }
    Some(v.min(u64::MAX as f64) as u64)
}

/// `decodeURIComponent` over a header value Node sees as latin1.
pub fn decode_uri_component(s: &str) -> Result<String, ()> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    let hex = |c: u8| (c as char).to_digit(16).map(|d| d as u8);
    while i < b.len() {
        if b[i] != b'%' {
            out.push(b[i]);
            i += 1;
            continue;
        }
        let byte = |j: usize| -> Result<u8, ()> {
            if j + 2 >= b.len() {
                return Err(());
            }
            match (hex(b[j + 1]), hex(b[j + 2])) {
                (Some(h), Some(l)) if b[j] == b'%' => Ok(h << 4 | l),
                _ => Err(()),
            }
        };
        let first = byte(i)?;
        let n = match first {
            0x00..=0x7f => 1,
            0xc2..=0xdf => 2,
            0xe0..=0xef => 3,
            0xf0..=0xf4 => 4,
            _ => return Err(()),
        };
        let mut seq = vec![first];
        for k in 1..n {
            seq.push(byte(i + 3 * k)?);
        }
        std::str::from_utf8(&seq).map_err(|_| ())?;
        out.extend_from_slice(&seq);
        i += 3 * n;
    }
    String::from_utf8(out).map_err(|_| ())
}

/// Express 4 `res.set('Content-Type', v)`: mime@1 charsets.lookup adds
/// `; charset=utf-8` to text/* and application/(javascript|json).
pub fn express_set_content_type(v: &str) -> String {
    let has_charset = {
        let b = v.as_bytes();
        let mut found = false;
        for (i, &c) in b.iter().enumerate() {
            if c == b';' {
                let rest = v[i + 1..].trim_start();
                if let Some(r) = rest.strip_prefix("charset") {
                    if r.trim_start().starts_with('=') {
                        found = true;
                        break;
                    }
                }
            }
        }
        found
    };
    if has_charset {
        return v.to_string();
    }
    let base = v.split(';').next().unwrap_or("");
    if base.starts_with("text/") || base.starts_with("application/javascript") || base.starts_with("application/json") {
        format!("{v}; charset=utf-8")
    } else {
        v.to_string()
    }
}

/// Express `setCharset(type, 'utf-8')` (content-type parse + format, params sorted).
pub fn set_charset_utf8(v: &str) -> String {
    let mut it = v.split(';');
    let ty = it.next().unwrap_or("").trim().to_ascii_lowercase();
    let mut params: Vec<(String, String)> = it
        .filter_map(|p| {
            let (k, val) = p.split_once('=')?;
            let k = k.trim().to_ascii_lowercase();
            if k == "charset" {
                return None;
            }
            Some((k, val.trim().trim_matches('"').to_string()))
        })
        .collect();
    params.push(("charset".into(), "utf-8".into()));
    params.sort_by(|a, b| a.0.cmp(&b.0));
    let mut out = ty;
    for (k, v) in params {
        out.push_str(&format!("; {k}={v}"));
    }
    out
}

/// Node `req.headers` object: lower-case names, duplicates joined like
/// node:http (`cookie` with "; ", set-cookie kept apart, first-wins list).
pub fn node_req_headers(h: &HeaderMap) -> Vec<(String, String)> {
    const DISCARD: &[&str] = &[
        "age", "authorization", "content-length", "content-type", "etag", "expires", "from", "host", "if-modified-since",
        "if-unmodified-since", "last-modified", "location", "max-forwards", "proxy-authorization", "referer", "retry-after",
        "server", "user-agent",
    ];
    let mut out: Vec<(String, String)> = Vec::new();
    for name in h.keys() {
        let vals: Vec<String> = h.get_all(name).iter().map(|v| v.as_bytes().iter().map(|&b| b as char).collect()).collect();
        let n = name.as_str();
        let joined = if DISCARD.contains(&n) {
            vals[0].clone()
        } else if n == "cookie" {
            vals.join("; ")
        } else {
            vals.join(", ")
        };
        out.push((n.to_string(), joined));
    }
    out
}

// ── fetch request model (undici Headers + fetch) ────────────────────────────

/// A JS object of headers in property order.
pub type JsHeaders = Vec<(String, crate::value::Value)>;

fn is_token(s: &str) -> bool {
    !s.is_empty()
        && s.bytes().all(|c| c.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&c))
}

/// webidl ByteString conversion of `String(v)`.
fn byte_string(s: &str) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(s.len());
    let mut idx = 0usize;
    for c in s.chars() {
        let cp = c as u32;
        if cp > 255 {
            // the first UTF-16 unit of the character is what V8 reports
            let unit = if cp > 0xffff { 0xd800 + ((cp - 0x10000) >> 10) } else { cp };
            return Err(format!(
                "Cannot convert argument to a ByteString because the character at index {idx} has a value of {unit} which is greater than 255."
            ));
        }
        out.push(cp as u8);
        idx += c.len_utf16();
    }
    Ok(out)
}

fn js_value_string(v: &crate::value::Value) -> String {
    use crate::value::Value as V;
    match v {
        V::Undefined => "undefined".into(),
        V::Null => "null".into(),
        V::Bool(b) => b.to_string(),
        V::Num(n) => crate::jsjson::number_to_string(*n),
        V::Str(s) => s.as_str().to_string(),
        V::Arr(a) => a
            .iter()
            .map(|x| if matches!(x, V::Null | V::Undefined) { String::new() } else { js_value_string(x) })
            .collect::<Vec<_>>()
            .join(","),
        _ => "[object Object]".into(),
    }
}

/// `new Headers(obj)` → combined (lower-case name, value) list in order.
pub fn headers_from_js(obj: &JsHeaders) -> Result<Vec<(String, Vec<u8>)>, String> {
    // webidl converts every key/value before the first append.
    let mut conv: Vec<(Vec<u8>, Vec<u8>)> = Vec::with_capacity(obj.len());
    for (k, v) in obj {
        if matches!(v, crate::value::Value::Undefined) {
            continue;
        }
        conv.push((byte_string(k)?, byte_string(&js_value_string(v))?));
    }
    let mut out: Vec<(String, Vec<u8>)> = Vec::new();
    for (k, v) in conv {
        let name = String::from_utf8_lossy(&k).into_owned();
        let shown = |b: &[u8]| b.iter().map(|&c| c as char).collect::<String>();
        // value: strip leading/trailing HTTP whitespace, then validate.
        let is_ws = |c: &u8| matches!(c, b'\t' | b'\n' | b'\r' | b' ');
        let start = v.iter().position(|c| !is_ws(c)).unwrap_or(v.len());
        let end = v.iter().rposition(|c| !is_ws(c)).map(|p| p + 1).unwrap_or(start);
        let val = v[start..end.max(start)].to_vec();
        if k.iter().any(|&c| c > 127) || !is_token(&name) {
            return Err(format!("Headers.append: \"{}\" is an invalid header name.", shown(&k)));
        }
        if val.iter().any(|&c| c == 0 || c == b'\r' || c == b'\n') {
            return Err(format!("Headers.append: \"{}\" is an invalid header value.", shown(&v)));
        }
        let lname = name.to_ascii_lowercase();
        match out.iter_mut().find(|(n, _)| *n == lname) {
            Some((_, existing)) => {
                existing.extend_from_slice(b", ");
                existing.extend_from_slice(&val);
            }
            None => out.push((lname, val)),
        }
    }
    Ok(out)
}

pub enum FetchBody {
    None,
    /// A JS string body (fetch adds text/plain;charset=UTF-8 when no type is set).
    Str(Bytes),
    Bytes(Bytes),
}

pub struct FetchError {
    /// `err.message` as the Express error handler reports it.
    pub message: String,
    /// Longer form for logs.db (`err.stack` + cause in Node).
    pub detail: String,
}

impl FetchError {
    fn failed(cause: impl std::fmt::Display) -> Self {
        FetchError { message: "fetch failed".into(), detail: format!("TypeError: fetch failed\nCaused by: {cause}") }
    }
    fn type_error(msg: String) -> Self {
        FetchError { detail: format!("TypeError: {msg}"), message: msg }
    }
}

fn error_chain(e: &(dyn std::error::Error + 'static)) -> String {
    let mut s = e.to_string();
    let mut cur = e.source();
    while let Some(c) = cur {
        s.push_str(": ");
        s.push_str(&c.to_string());
        cur = c.source();
    }
    s
}

/// `new URL(raw)` as fetch parses its input.
pub fn parse_fetch_url(raw: &str) -> Result<url::Url, FetchError> {
    let u = url::Url::parse(raw).map_err(|_| FetchError::type_error(format!("Failed to parse URL from {raw}")))?;
    if !u.username().is_empty() || u.password().is_some() {
        return Err(FetchError::type_error(format!("Request cannot be constructed from a URL that includes credentials: {raw}")));
    }
    Ok(u)
}

/// Build and send like undici `fetch(url, {method, headers, body})`.
pub async fn fetch(
    client: &reqwest::Client,
    method: Method,
    url: url::Url,
    headers: Vec<(String, Vec<u8>)>,
    body: FetchBody,
) -> Result<reqwest::Response, FetchError> {
    if url.scheme() != "http" && url.scheme() != "https" {
        return Err(FetchError::failed(format!("unknown scheme: {}", url.scheme())));
    }
    let (body_bytes, is_str) = match body {
        FetchBody::None => (None, false),
        FetchBody::Str(b) => (Some(b), true),
        FetchBody::Bytes(b) => (Some(b), false),
    };
    let body_len = body_bytes.as_ref().map(|b| b.len()).unwrap_or(0);
    let mut hm = reqwest::header::HeaderMap::new();
    let has = |n: &str, list: &Vec<(String, Vec<u8>)>| list.iter().any(|(k, _)| k == n);
    for (name, value) in &headers {
        match name.as_str() {
            "host" | "connection" => continue,
            "transfer-encoding" | "keep-alive" | "upgrade" | "expect" => {
                return Err(FetchError::failed(format!("invalid {name} header")));
            }
            "content-length" => {
                let ok = std::str::from_utf8(value).ok().and_then(|v| v.trim().parse::<usize>().ok()) == Some(body_len);
                if !ok {
                    return Err(FetchError::failed("Request body length does not match content-length header"));
                }
                continue;
            }
            _ => {}
        }
        let n = HeaderName::from_bytes(name.as_bytes()).map_err(|e| FetchError::failed(e))?;
        let v = HeaderValue::from_bytes(value).map_err(|e| FetchError::failed(e))?;
        hm.append(n, v);
    }
    if is_str && !has("content-type", &headers) {
        hm.insert("content-type", HeaderValue::from_static("text/plain;charset=UTF-8"));
    }
    // undici sends `connection: keep-alive` unless the caller asked for close
    // (other values are ignored); hyper would send nothing.
    let close = headers.iter().any(|(k, v)| k == "connection" && v.trim_ascii().eq_ignore_ascii_case(b"close"));
    hm.insert("connection", HeaderValue::from_static(if close { "close" } else { "keep-alive" }));
    for (n, v) in [("accept", "*/*"), ("accept-language", "*"), ("sec-fetch-mode", "cors"), ("user-agent", "node")] {
        if !has(n, &headers) {
            hm.insert(n, HeaderValue::from_static(v));
        }
    }
    if !has("accept-encoding", &headers) {
        let v = if url.scheme() == "https" { "br, gzip, deflate" } else { "gzip, deflate" };
        hm.insert("accept-encoding", HeaderValue::from_static(v));
    }
    let mut rb = client.request(method.clone(), url).headers(hm);
    if let Some(b) = body_bytes {
        if method != Method::GET && method != Method::HEAD {
            rb = rb.body(b);
        }
    }
    rb.send().await.map_err(|e| FetchError::failed(error_chain(&e)))
}

/// Statuses whose fetch Response has a null body (pipeline(null) throws).
fn null_body_status(s: u16) -> bool {
    matches!(s, 101 | 103 | 204 | 205 | 304)
}

const NULL_BODY_PIPELINE_ERR: &str = "The \"body\" argument must be of type function or an instance of Blob, ReadableStream, WritableStream, Stream, Iterable, AsyncIterable, or Promise or { readable, writable } pair. Received null";

/// `new Headers(response.headers)` iteration: sorted, combined, set-cookie
/// one entry each (so a plain object keeps only the last).
fn fetch_response_headers(h: &reqwest::header::HeaderMap) -> Vec<(String, Vec<u8>)> {
    let mut names: Vec<&str> = h.keys().map(|k| k.as_str()).collect();
    names.sort();
    names.dedup();
    let mut out = Vec::new();
    for n in names {
        let vals: Vec<&[u8]> = h.get_all(n).iter().map(|v| v.as_bytes()).collect();
        if n == "set-cookie" {
            if let Some(last) = vals.last() {
                out.push((n.to_string(), last.to_vec()));
            }
        } else {
            out.push((n.to_string(), vals.join(&b", "[..])));
        }
    }
    out
}

const HOP_BY_HOP: &[&str] = &["connection", "keep-alive", "transfer-encoding", "upgrade", "proxy-connection", "te", "trailer"];

// ── /proxy, /proxy2 ─────────────────────────────────────────────────────────

pub struct ProxyCtx {
    pub logs: Option<Arc<LogsDb>>,
    pub authcode_path: std::path::PathBuf,
}

fn log_error(ctx: &ProxyCtx, source: &str, message: &str, detail: &str) {
    log::error!("{message} {detail}");
    if let Some(l) = &ctx.logs {
        l.server("error", source, message, Some(detail));
    }
}

/// reverseProxyFunc (POST/PUT/PATCH/DELETE) and reverseProxyFunc_get (GET/HEAD).
pub async fn reverse_proxy(s: AppState, ctx: Arc<ProxyCtx>, client_ip: std::net::IpAddr, req: axum::extract::Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let is_get = req.method() == Method::GET || req.method() == Method::HEAD;
    let method = if is_get { Method::GET } else { req.method().clone() };
    let path = req.uri().path().to_string();
    let query = crate::jscoerce::Query::parse(req.uri().query());
    let url_param: Option<String> = match header_latin1(req.headers(), "risu-url").filter(|v| !v.is_empty()) {
        Some(v) => match decode_uri_component(&v) {
            Ok(d) => Some(d),
            // Node: URIError outside the try → unhandled rejection → process exit.
            Err(()) => return express::json(500, &json!({"error": "URI malformed"})),
        },
        None => {
            let all: Vec<String> = query.0.iter().filter(|(k, _)| k == "url").flat_map(|(_, v)| v.clone()).collect();
            if all.is_empty() {
                None
            } else {
                Some(all.join(","))
            }
        }
    };
    let Some(url_param) = url_param.filter(|u| !u.is_empty()) else {
        return express::json(400, &json!({"error": "URL has no param"}));
    };
    let timeout_ms = parse_timeout_header(crate::state::header_str(req.headers(), "risu-timeout-ms"));
    let idle_ms = PROXY_IDLE_TIMEOUT_MS.max(timeout_ms.unwrap_or(0));
    let start = Instant::now();
    let total_deadline = timeout_ms.map(|t| start + Duration::from_millis(t));

    let fail = |e: FetchError| -> Resp {
        if is_get {
            log_error(&ctx, "express", &format!("GET {path} — {}", e.message), &e.detail);
        } else {
            log_error(&ctx, "server", &format!("[Proxy] {method} {url_param}"), &e.detail);
        }
        express::json(500, &json!({"error": e.message}))
    };

    // Header object: risu-header JSON, else the incoming headers.
    let in_headers = req.headers().clone();
    let mut obj: JsHeaders = match header_latin1(&in_headers, "risu-header") {
        Some(raw) if !raw.is_empty() => {
            let decoded = match decode_uri_component(&raw) {
                Ok(d) => d,
                Err(()) => return fail(FetchError { message: "URI malformed".into(), detail: "URIError: URI malformed".into() }),
            };
            match crate::jsjson::parse(decoded.as_bytes()) {
                Ok(crate::value::Value::Obj(o)) => o.iter().map(|(k, v)| (k.as_str().to_string(), v.clone())).collect(),
                Ok(crate::value::Value::Arr(_)) => {
                    return fail(FetchError::type_error("undefined: undefined.headers[0] (1) is not iterable.".into()))
                }
                Ok(crate::value::Value::Null) => {
                    return fail(FetchError::type_error("Cannot read properties of null (reading 'x-forwarded-for')".into()))
                }
                Ok(_) => {
                    return fail(FetchError::type_error(
                        "Headers constructor: Argument 1 could not be converted to one of: sequence<sequence<ByteString>>, record<ByteString, ByteString>."
                            .into(),
                    ))
                }
                Err(e) => return fail(FetchError { detail: format!("SyntaxError: {e}"), message: e }),
            }
        }
        _ => node_req_headers(&in_headers).into_iter().map(|(k, v)| (k, crate::value::Value::str(&v))).collect(),
    };
    let has_key = |o: &JsHeaders, k: &str| o.iter().any(|(n, v)| n == k && js_truthy(v));
    let incoming = node_req_headers(&in_headers);
    let in_get = |k: &str| incoming.iter().find(|(n, _)| n == k).map(|(_, v)| v.clone());
    for k in ["x-risu-tk", "risu-location"] {
        if let Some(v) = in_get(k).filter(|v| !v.is_empty()) {
            if !has_key(&obj, k) {
                set_key(&mut obj, k, &v);
            }
        }
    }
    if !has_key(&obj, "x-forwarded-for") {
        set_key(&mut obj, "x-forwarded-for", &client_ip.to_string());
    }
    if !is_get && in_get("authorization").map(|a| a.starts_with("X-SERVER-REGISTER")).unwrap_or(false) {
        let path = ctx.authcode_path.clone();
        match tokio::task::spawn_blocking(move || std::fs::read(path)).await.ok().and_then(Result::ok) {
            Some(code) => set_key(&mut obj, "authorization", &format!("Bearer {}", String::from_utf8_lossy(&code))),
            None => obj.retain(|(k, _)| k != "authorization"),
        }
    }

    // Request body as Express parsed it (re-stringified JSON, {} when none).
    let fetch_body = if is_get {
        FetchBody::None
    } else {
        let (parts, b) = req.into_parts();
        match body::parse(&parts.headers, b).await {
            Ok(ReqBody::Raw(bytes)) => FetchBody::Bytes(bytes),
            Ok(ReqBody::Text(t)) => FetchBody::Str(Bytes::from(t)),
            Ok(ReqBody::Json(v)) => FetchBody::Str(Bytes::from(crate::jsjson::to_vec(&crate::jsjson::from_serde(&v)))),
            Ok(ReqBody::Empty) => FetchBody::Str(Bytes::from_static(b"{}")),
            Err(r) => return r,
        }
    };
    let headers = match headers_from_js(&obj) {
        Ok(h) => h,
        Err(m) => return fail(FetchError::type_error(m)),
    };
    let url = match parse_fetch_url(&url_param) {
        Ok(u) => u,
        Err(e) => return fail(e),
    };

    // Upstream response headers, bounded by the idle and total timers.
    let send = fetch(fetch_client(), method.clone(), url, headers, fetch_body);
    let idle_deadline = start + Duration::from_millis(idle_ms);
    let (deadline, idle_first) = match total_deadline {
        Some(t) if t < idle_deadline => (t, false),
        _ => (idle_deadline, true),
    };
    let upstream = match tokio::time::timeout_at(deadline, send).await {
        Ok(Ok(r)) => r,
        Ok(Err(e)) => return fail(e),
        Err(_) => {
            let msg = if idle_first {
                format!("Proxy upstream sent nothing for {idle_ms}ms")
            } else {
                format!("Proxy request timed out after {}ms", timeout_ms.unwrap_or(0))
            };
            return express::json(504, &json!({"error": msg}));
        }
    };

    let status = upstream.status().as_u16();
    let mut out_headers = HeaderMap::new();
    for (name, value) in fetch_response_headers(upstream.headers()) {
        const STRIP: &[&str] = &[
            "content-security-policy",
            "content-security-policy-report-only",
            "clear-site-data",
            "expires",
            "cdn-cache-control",
            "cloudflare-cdn-cache-control",
            "surrogate-control",
            "edge-control",
            "x-accel-expires",
            "content-encoding",
            "content-length",
            "cache-control",
        ];
        if STRIP.contains(&name.as_str()) || HOP_BY_HOP.contains(&name.as_str()) {
            continue;
        }
        let value = if name == "content-type" {
            express_set_content_type(&String::from_utf8_lossy(&value)).into_bytes()
        } else {
            value
        };
        if let (Ok(n), Ok(v)) = (HeaderName::from_bytes(name.as_bytes()), HeaderValue::from_bytes(&value)) {
            out_headers.append(n, v);
        }
    }
    out_headers.insert("cache-control", HeaderValue::from_static("private, no-store"));

    if null_body_status(status) {
        let e = FetchError::type_error(NULL_BODY_PIPELINE_ERR.into());
        let mut r = fail(e);
        let ct = r.headers().get("content-type").cloned();
        for (n, v) in out_headers.iter() {
            if n != "content-type" {
                r.headers_mut().insert(n.clone(), v.clone());
            }
        }
        if let Some(ct) = ct {
            r.headers_mut().insert("content-type", ct);
        }
        return r;
    }

    // Stream the body; idle re-armed per chunk, total deadline kept.
    let sse = out_headers
        .get("content-type")
        .map(|v| String::from_utf8_lossy(v.as_bytes()).to_ascii_lowercase().contains("text/event-stream"))
        .unwrap_or(false);
    let ctx2 = ctx.clone();
    let log_label = if is_get { None } else { Some(format!("[Proxy] {method} {url_param}")) };
    let body_stream = RelayBody {
        inner: Box::pin(upstream.bytes_stream()),
        timer: Box::pin(tokio::time::sleep_until(next_deadline(idle_ms, total_deadline))),
        idle_ms,
        total_deadline,
        done: false,
        sse_done: sse.then(crate::model_jobs::SseDoneEvent::default),
        done_grace: None,
        on_error: Some(Box::new(move |timeout: bool, detail: String| {
            let (msg, detail) = if timeout {
                ("This operation was aborted".to_string(), "AbortError: This operation was aborted".to_string())
            } else {
                ("terminated".to_string(), format!("TypeError: terminated\nCaused by: {detail}"))
            };
            match &log_label {
                Some(l) => log_error(&ctx2, "server", l, &detail),
                None => log_error(&ctx2, "express", &format!("GET {path} — {msg}"), &detail),
            }
        })),
    };
    let mut resp = Response::new(Body::from_stream(body_stream));
    *resp.status_mut() = StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY);
    *resp.headers_mut() = out_headers;
    resp
}

fn next_deadline(idle_ms: u64, total: Option<Instant>) -> Instant {
    let idle_at = Instant::now() + Duration::from_millis(idle_ms);
    match total {
        Some(t) if t < idle_at => t,
        _ => idle_at,
    }
}

type OnRelayError = Box<dyn FnOnce(bool, String) + Send>;

/// How long an SSE answer may stay open after its `data: [DONE]` event
/// before the relay ends it (cleanly) and drops the upstream connection.
/// Every reader stops at `[DONE]`; an upstream that keeps the connection
/// open after it (keep-alive proxies, `: ping` comments) would otherwise
/// hold one of the page's six connections to this server for good, and six
/// of them stop every request the app makes (0.8.3). The page's own guard
/// (sseDoneGuard.ts) cancels after 2 s; this is the backstop for callers
/// without it, a little later so the page's guard acts first where it can.
/// A well-behaved upstream closes within milliseconds of `[DONE]`.
pub const SSE_DONE_GRACE: Duration = Duration::from_secs(3);

/// The upstream body as the response body, polled directly by hyper (no
/// relay task): the idle timer is re-armed on every chunk, the total deadline
/// is kept; a timer expiry or an upstream error ends the response with an
/// error (connection cut, no terminating chunk) like `pipeline()` does.
struct RelayBody {
    inner: std::pin::Pin<Box<dyn futures_util::Stream<Item = reqwest::Result<Bytes>> + Send>>,
    timer: std::pin::Pin<Box<tokio::time::Sleep>>,
    idle_ms: u64,
    total_deadline: Option<Instant>,
    done: bool,
    /// Some for a `text/event-stream` answer: watches for the `[DONE]` event
    sse_done: Option<crate::model_jobs::SseDoneEvent>,
    /// armed when `[DONE]` passed: the answer ends when it fires
    done_grace: Option<std::pin::Pin<Box<tokio::time::Sleep>>>,
    on_error: Option<OnRelayError>,
}

impl futures_util::Stream for RelayBody {
    type Item = Result<Bytes, std::io::Error>;
    fn poll_next(mut self: std::pin::Pin<&mut Self>, cx: &mut std::task::Context<'_>) -> std::task::Poll<Option<Self::Item>> {
        use std::future::Future;
        use std::task::Poll;
        if self.done {
            return Poll::Ready(None);
        }
        match self.inner.as_mut().poll_next(cx) {
            Poll::Ready(Some(Ok(chunk))) => {
                let at = next_deadline(self.idle_ms, self.total_deadline);
                self.timer.as_mut().reset(at);
                // Bytes after `[DONE]` are still relayed, but they do not
                // re-arm the grace: no reader uses them, and a `: ping` every
                // few seconds would otherwise keep the answer open for ever.
                if self.done_grace.is_none() {
                    if let Some(d) = self.sse_done.as_mut() {
                        if d.feed(&chunk) {
                            self.done_grace = Some(Box::pin(tokio::time::sleep(SSE_DONE_GRACE)));
                        }
                    }
                }
                Poll::Ready(Some(Ok(chunk)))
            }
            Poll::Ready(None) => {
                self.done = true;
                Poll::Ready(None)
            }
            Poll::Ready(Some(Err(e))) => {
                self.done = true;
                if let Some(f) = self.on_error.take() {
                    f(false, error_chain(&e));
                }
                Poll::Ready(Some(Err(std::io::Error::other("upstream terminated"))))
            }
            Poll::Pending if self.done_grace.as_mut().map(|g| g.as_mut().poll(cx).is_ready()).unwrap_or(false) => {
                // the answer is complete: end it normally and let the
                // upstream connection go now (not when hyper drops us)
                self.done = true;
                self.inner = Box::pin(futures_util::stream::empty());
                Poll::Ready(None)
            }
            Poll::Pending => match self.timer.as_mut().poll(cx) {
                Poll::Ready(()) => {
                    self.done = true;
                    if let Some(f) = self.on_error.take() {
                        f(true, String::new());
                    }
                    Poll::Ready(Some(Err(std::io::Error::other("proxy timeout"))))
                }
                Poll::Pending => Poll::Pending,
            },
        }
    }
}

fn js_truthy(v: &crate::value::Value) -> bool {
    use crate::value::Value as V;
    match v {
        V::Undefined | V::Null => false,
        V::Bool(b) => *b,
        V::Num(n) => *n != 0.0 && !n.is_nan(),
        V::Str(s) => !s.is_empty(),
        _ => true,
    }
}

fn set_key(obj: &mut JsHeaders, k: &str, v: &str) {
    match obj.iter_mut().find(|(n, _)| n == k) {
        Some((_, val)) => *val = crate::value::Value::str(v),
        None => obj.push((k.to_string(), crate::value::Value::str(v))),
    }
}

/// A streaming body fed by a producer task (bounded: back-pressure reaches
/// the upstream reader). Dropping the body ends the producer.
pub fn async_stream_body<F, Fut>(producer: F) -> Body
where
    F: FnOnce(tokio::sync::mpsc::Sender<Result<Bytes, std::io::Error>>) -> Fut,
    Fut: std::future::Future<Output = ()> + Send + 'static,
{
    let (tx, rx) = tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(8);
    let task = tokio::spawn(producer(tx));
    let stream = ReceiverStream { rx, _task: AbortOnDrop(task) };
    Body::from_stream(stream)
}

struct AbortOnDrop(tokio::task::JoinHandle<()>);
impl Drop for AbortOnDrop {
    fn drop(&mut self) {
        self.0.abort();
    }
}

struct ReceiverStream {
    rx: tokio::sync::mpsc::Receiver<Result<Bytes, std::io::Error>>,
    _task: AbortOnDrop,
}

impl futures_util::Stream for ReceiverStream {
    type Item = Result<Bytes, std::io::Error>;
    fn poll_next(mut self: std::pin::Pin<&mut Self>, cx: &mut std::task::Context<'_>) -> std::task::Poll<Option<Self::Item>> {
        self.rx.poll_recv(cx)
    }
}

// ── /hub-proxy/* ────────────────────────────────────────────────────────────

/// hubProxyFunc against `hub_url` (production: [`HUB_URL`]).
pub async fn hub_proxy(hub_url: &str, ctx: Arc<ProxyCtx>, req: axum::extract::Request) -> Resp {
    let fail = |msg: String, detail: String| -> Resp {
        log_error(&ctx, "server", "[Hub Proxy] Error:", &detail);
        express::json(502, &json!({"error": format!("Proxy request failed: {msg}")}))
    };
    let hub_origin = match url::Url::parse(hub_url) {
        Ok(u) => u.origin().ascii_serialization(),
        Err(e) => return fail(e.to_string(), e.to_string()),
    };
    let pq = req.uri().path_and_query().map(|p| p.as_str().to_string()).unwrap_or_default();
    let path_and_query = pq.strip_prefix("/hub-proxy").unwrap_or(&pq).to_string();
    let external = match url::Url::parse(&format!("{hub_url}{path_and_query}")) {
        Ok(u) => u,
        Err(e) => return fail(format!("Invalid URL"), e.to_string()),
    };
    if external.origin().ascii_serialization() != hub_origin {
        return express::json(400, &json!({"error": "Invalid hub path"}));
    }
    let method = req.method().clone();
    let mut headers: JsHeaders = node_req_headers(req.headers())
        .into_iter()
        .filter(|(k, _)| !matches!(k.as_str(), "host" | "connection" | "content-length" | "x-risu-node-path" | "risu-auth" | "cookie"))
        .map(|(k, v)| (k, crate::value::Value::str(&v)))
        .collect();
    set_key(&mut headers, "origin", &hub_origin);
    // (Node also checks headersToSend['Authorization'] === 'X-Node-Server-Auth'; the
    // object only has lower-case keys, so that branch never runs.)
    let body = if method == Method::GET || method == Method::HEAD {
        FetchBody::None
    } else {
        let (parts, b) = req.into_parts();
        match body::parse(&parts.headers, b).await {
            Ok(ReqBody::Raw(bytes)) => FetchBody::Bytes(bytes),
            Ok(ReqBody::Text(t)) => FetchBody::Str(Bytes::from(t)),
            // fetch(body: <object>) sends String(object).
            Ok(ReqBody::Json(_)) | Ok(ReqBody::Empty) => FetchBody::Str(Bytes::from_static(b"[object Object]")),
            Err(r) => return r,
        }
    };
    let body_copy = match &body {
        FetchBody::None => FetchBody::None,
        FetchBody::Str(b) => FetchBody::Str(b.clone()),
        FetchBody::Bytes(b) => FetchBody::Bytes(b.clone()),
    };
    let hlist = match headers_from_js(&headers) {
        Ok(h) => h,
        Err(m) => return fail(m.clone(), m),
    };
    let first = match fetch(manual_client(), method.clone(), external.clone(), hlist.clone(), body).await {
        Ok(r) => r,
        Err(e) => return fail(e.message, e.detail),
    };
    let mut out = HeaderMap::new();
    let copy = |out: &mut HeaderMap, h: &reqwest::header::HeaderMap| {
        for (n, v) in fetch_response_headers(h) {
            if matches!(n.as_str(), "content-encoding" | "content-length" | "transfer-encoding") || HOP_BY_HOP.contains(&n.as_str()) {
                continue;
            }
            if let (Ok(n), Ok(v)) = (HeaderName::from_bytes(n.as_bytes()), HeaderValue::from_bytes(&v)) {
                out.insert(n, v);
            }
        }
    };
    copy(&mut out, first.headers());
    let st = first.status().as_u16();
    let mut final_resp = first;
    if (300..400).contains(&st) {
        if let Some(loc) = final_resp.headers().get("location").and_then(|v| v.to_str().ok()).filter(|l| !l.is_empty()) {
            let redirect = match external.join(loc) {
                Ok(u) => u,
                Err(e) => return fail(e.to_string(), e.to_string()),
            };
            if redirect.origin().ascii_serialization() != hub_origin {
                out.remove("location");
                let mut r = express::json(502, &json!({"error": "Hub redirected to a different origin"}));
                let ct = r.headers().get("content-type").cloned();
                for (n, v) in out.iter() {
                    r.headers_mut().insert(n.clone(), v.clone());
                }
                if let Some(ct) = ct {
                    r.headers_mut().insert("content-type", ct);
                }
                return r;
            }
            final_resp = match fetch(manual_client(), method.clone(), redirect, hlist, body_copy).await {
                Ok(r) => r,
                Err(e) => return fail(e.message, e.detail),
            };
            copy(&mut out, final_resp.headers());
        }
    }
    let status = final_resp.status();
    let ctx2 = ctx.clone();
    let mut stream = final_resp.bytes_stream();
    let body = async_stream_body(move |tx| async move {
        while let Some(item) = stream.next().await {
            match item {
                Ok(c) => {
                    if tx.send(Ok(c)).await.is_err() {
                        return;
                    }
                }
                Err(e) => {
                    log_error(&ctx2, "server", "[Hub Proxy] Error:", &error_chain(&e));
                    let _ = tx.send(Err(std::io::Error::other("hub terminated"))).await;
                    return;
                }
            }
        }
    });
    let mut resp = Response::new(body);
    *resp.status_mut() = status;
    *resp.headers_mut() = out;
    resp
}

// ── Google service-account token ────────────────────────────────────────────

fn b64url(b: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(b)
}

/// RS256 over `input` with a PEM (PKCS#8 or PKCS#1) RSA key, like
/// `createSign('RSA-SHA256').sign(pem)`.
pub fn rs256_sign(pem: &str, input: &[u8]) -> Result<Vec<u8>, ()> {
    use base64::Engine;
    let begin = pem.find("-----BEGIN ").ok_or(())?;
    let rest = &pem[begin..];
    let header_end = rest.find("-----\n").or_else(|| rest.find("-----\r\n")).ok_or(())? + 5;
    let label = rest[11..header_end - 5].to_string();
    let end_marker = format!("-----END {label}-----");
    let end = rest.find(&end_marker).ok_or(())?;
    let b64: String = rest[header_end..end].chars().filter(|c| !c.is_whitespace()).collect();
    let der = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|_| ())?;
    let kp = ring::signature::RsaKeyPair::from_pkcs8(&der).or_else(|_| ring::signature::RsaKeyPair::from_der(&der)).map_err(|_| ())?;
    let mut sig = vec![0u8; kp.public().modulus_len()];
    kp.sign(&ring::signature::RSA_PKCS1_SHA256, &ring::rand::SystemRandom::new(), input, &mut sig).map_err(|_| ())?;
    Ok(sig)
}

/// POST /api/model-preset/google-service-account/token (token endpoint
/// fixed to [`GOOGLE_OAUTH_TOKEN_URI`]; `endpoint_override` exists for tests).
pub async fn google_sa_token(s: AppState, req: axum::extract::Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let (parts, b) = req.into_parts();
    let body = match body::parse(&parts.headers, b).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    google_sa_token_core(&body, None).await
}

/// The route after auth + body parsing; `endpoint_override` replaces the
/// token endpoint the request is *sent* to (tests), the JWT `aud` stays Google's.
pub async fn google_sa_token_core(body: &ReqBody, endpoint_override: Option<&str>) -> Resp {
    let bad = |m: &str| express::json(400, &json!({"error": m}));
    let sa_json = match body.field("serviceAccountJson") {
        Some(serde_json::Value::String(s)) if !s.is_empty() => s.clone(),
        _ => return bad("serviceAccountJson required"),
    };
    let scope = match body.field("scope") {
        Some(serde_json::Value::String(s)) if !s.is_empty() => s.clone(),
        _ => "https://www.googleapis.com/auth/cloud-platform".to_string(),
    };
    let sa = match crate::jsjson::parse(sa_json.as_bytes()) {
        Ok(v) => v,
        Err(_) => return bad("invalid service account JSON"),
    };
    let get_str = |k: &str| sa.as_obj().and_then(|o| o.get(k)).and_then(|v| v.as_str()).map(str::to_string);
    let (Some(email), Some(key)) = (get_str("client_email"), get_str("private_key")) else {
        return bad("service account missing client_email / private_key");
    };
    let kid = get_str("private_key_id").filter(|k| !k.is_empty());
    let token_uri = get_str("token_uri").filter(|t| !t.is_empty()).unwrap_or_else(|| GOOGLE_OAUTH_TOKEN_URI.to_string());
    if token_uri != GOOGLE_OAUTH_TOKEN_URI {
        return bad("unsupported token_uri");
    }
    let now = crate::auth::now_ms() / 1000;
    let q = crate::jsjson::quote;
    let header = match &kid {
        Some(k) => format!("{{\"alg\":\"RS256\",\"typ\":\"JWT\",\"kid\":{}}}", q(k)),
        None => "{\"alg\":\"RS256\",\"typ\":\"JWT\"}".to_string(),
    };
    let payload = format!("{{\"iss\":{},\"scope\":{},\"aud\":{},\"iat\":{now},\"exp\":{}}}", q(&email), q(&scope), q(&token_uri), now + 3600);
    let signing_input = format!("{}.{}", b64url(header.as_bytes()), b64url(payload.as_bytes()));
    let key2 = key.clone();
    let input2 = signing_input.clone();
    let sig = match tokio::task::spawn_blocking(move || rs256_sign(&key2, input2.as_bytes())).await {
        Ok(Ok(sig)) => sig,
        _ => return bad("failed to sign with the provided private key"),
    };
    let assertion = format!("{signing_input}.{}", b64url(&sig));
    let form = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer")
        .append_pair("assertion", &assertion)
        .finish();
    let endpoint = endpoint_override.unwrap_or(&token_uri);
    let Ok(url) = url::Url::parse(endpoint) else {
        return express::json(500, &json!({"error": "service account token exchange failed"}));
    };
    let headers = vec![
        ("content-type".to_string(), b"application/x-www-form-urlencoded".to_vec()),
        ("accept".to_string(), b"application/json".to_vec()),
    ];
    let res = match fetch(fetch_client(), Method::POST, url, headers, FetchBody::Str(Bytes::from(form))).await {
        Ok(r) => r,
        Err(_) => return express::json(502, &json!({"error": "OAuth token endpoint unreachable"})),
    };
    let status = res.status().as_u16();
    let ct = res.headers().get("content-type").map(|v| String::from_utf8_lossy(v.as_bytes()).into_owned());
    let text = res.bytes().await.map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default();
    match ct {
        Some(ct) => express::bytes(status, &set_charset_utf8(&express_set_content_type(&ct)), text),
        None => express::html(status, text),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::value::Value as V;

    #[test]
    fn uri_decoding() {
        assert_eq!(decode_uri_component("http%3A%2F%2Fa%2Fb%20c").unwrap(), "http://a/b c");
        assert_eq!(decode_uri_component("%ED%95%9C").unwrap(), "한");
        assert!(decode_uri_component("%E0%A4%A").is_err());
        assert!(decode_uri_component("%ZZ").is_err());
        assert!(decode_uri_component("%C3").is_err());
    }

    #[test]
    fn content_type_rules() {
        assert_eq!(express_set_content_type("text/event-stream"), "text/event-stream; charset=utf-8");
        assert_eq!(express_set_content_type("application/json"), "application/json; charset=utf-8");
        assert_eq!(express_set_content_type("application/json; charset=UTF-8"), "application/json; charset=UTF-8");
        assert_eq!(express_set_content_type("image/png"), "image/png");
        assert_eq!(set_charset_utf8("application/json; charset=UTF-8"), "application/json; charset=utf-8");
    }

    #[test]
    fn header_rules() {
        let h: JsHeaders = vec![("X-A".into(), V::str(" 1 ")), ("x-a".into(), V::Num(2.0)), ("b".into(), V::Bool(true))];
        let out = headers_from_js(&h).unwrap();
        assert_eq!(out, vec![("x-a".to_string(), b"1, 2".to_vec()), ("b".to_string(), b"true".to_vec())]);
        let bad = vec![("bad name".into(), V::str("x"))];
        assert_eq!(headers_from_js(&bad).unwrap_err(), "Headers.append: \"bad name\" is an invalid header name.");
        let wide = vec![("x".into(), V::str("한"))];
        assert!(headers_from_js(&wide).unwrap_err().contains("value of 54620"));
        assert_eq!(parse_timeout_header(Some(" 300ms")), Some(300));
        assert_eq!(parse_timeout_header(Some("0")), None);
        assert_eq!(parse_timeout_header(Some("x")), None);
    }
}
