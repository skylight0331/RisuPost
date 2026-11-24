//! Express 4 body parsers as the routes see `req.body`:
//! json (application/json, strict, 100 MB) → raw (application/octet-stream,
//! 2 GB) → text (text/plain, 100 MB); any other request leaves `{}`.

use crate::express::{self, Resp};
use axum::body::Body;
use axum::http::HeaderMap;
use bytes::Bytes;
use serde_json::Value;

pub const JSON_LIMIT: usize = 100 * 1024 * 1024;
pub const RAW_LIMIT: usize = 2 * 1024 * 1024 * 1024 - 1;
pub const TEXT_LIMIT: usize = 100 * 1024 * 1024;

#[derive(Debug)]
pub enum ReqBody {
    /// Express leaves `req.body = {}` (no parser matched / no body).
    Empty,
    Json(Value),
    Raw(Bytes),
    Text(String),
}

impl ReqBody {
    /// `req.body?.<field>` for JSON objects.
    pub fn field(&self, name: &str) -> Option<&Value> {
        match self {
            ReqBody::Json(v) => v.get(name),
            _ => None,
        }
    }

    pub fn str_field(&self, name: &str) -> Option<&str> {
        self.field(name).and_then(|v| v.as_str())
    }
}

fn media_type(h: &HeaderMap) -> Option<String> {
    let ct = h.get("content-type")?.to_str().ok()?;
    Some(ct.split(';').next().unwrap_or("").trim().to_ascii_lowercase())
}

fn has_body(h: &HeaderMap) -> bool {
    h.contains_key("transfer-encoding")
        || h.get("content-length").and_then(|v| v.to_str().ok()).map(|v| v.trim().parse::<f64>().is_ok()).unwrap_or(false)
}

fn too_large() -> Resp {
    express::error(413, "request entity too large")
}

/// Same parser chain, JSON parsed straight into a JS [`crate::value::Value`]
/// (no serde_json detour for large patch bodies).
#[derive(Debug)]
pub enum JsBody {
    Empty,
    Json(crate::value::Value),
    Raw(Bytes),
    Text(String),
}

pub async fn parse_js(h: &HeaderMap, body: Body) -> Result<JsBody, Resp> {
    let Some((mt, bytes)) = read_limited(h, body).await? else { return Ok(JsBody::Empty) };
    match mt.as_str() {
        "application/json" => {
            if bytes.is_empty() {
                return Ok(JsBody::Json(crate::value::Value::new_obj()));
            }
            let first = bytes.iter().find(|b| !b" \t\n\r".contains(b)).copied();
            if !matches!(first, Some(b'{') | Some(b'[')) {
                return Err(express::error(500, "Unexpected token in JSON at position 0"));
            }
            crate::jsjson::parse(&bytes).map(JsBody::Json).map_err(|e| express::error(500, e))
        }
        "application/octet-stream" => Ok(JsBody::Raw(bytes)),
        _ => Ok(JsBody::Text(String::from_utf8_lossy(&bytes).into_owned())),
    }
}

/// body-parser 1.20 `contentstream`: `Content-Encoding` gzip / deflate (zlib)
/// bodies are inflated and the limit applies to the inflated bytes; anything
/// but identity/gzip/deflate is refused (415 there → 500 from the final
/// handler, like every non-413 parser error). The SPA gzips chat saves
/// (`saveChatContentDelta`).
enum Inflate {
    Identity,
    Gzip(Box<flate2::write::MultiGzDecoder<Vec<u8>>>),
    Zlib(Box<flate2::write::ZlibDecoder<Vec<u8>>>),
}

impl Inflate {
    fn from_headers(h: &HeaderMap) -> Result<Inflate, String> {
        let enc = h.get("content-encoding").and_then(|v| v.to_str().ok()).unwrap_or("identity").to_ascii_lowercase();
        match enc.as_str() {
            "identity" => Ok(Inflate::Identity),
            "gzip" => Ok(Inflate::Gzip(Box::new(flate2::write::MultiGzDecoder::new(Vec::new())))),
            "deflate" => Ok(Inflate::Zlib(Box::new(flate2::write::ZlibDecoder::new(Vec::new())))),
            _ => Err(format!("unsupported content encoding \"{enc}\"")),
        }
    }
}

/// Node's parsers are global middleware that run before any route (and so
/// before its auth check): a body whose declared length is over its parser's
/// limit gets 413 on every path, after the request has been read off. Routes
/// here parse after auth (no buffering for unauthenticated uploads), so the
/// declared-length case — which needs no buffering — is answered up front.
/// `/api/backup/import` streams octet-stream itself (no raw parser in Node).
pub async fn early_limit_layer(req: axum::extract::Request, next: axum::middleware::Next) -> Resp {
    let h = req.headers();
    let identity = h.get("content-encoding").and_then(|v| v.to_str().ok()).map(|v| v.eq_ignore_ascii_case("identity")).unwrap_or(true);
    if identity {
        let len = h.get("content-length").and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse::<u64>().ok());
        let limit = match media_type(h).as_deref() {
            Some("application/json") => Some(JSON_LIMIT),
            Some("application/octet-stream") if req.uri().path() != "/api/backup/import" => Some(RAW_LIMIT),
            Some("text/plain") => Some(TEXT_LIMIT),
            _ => None,
        };
        if let (Some(len), Some(limit)) = (len, limit) {
            if len > limit as u64 {
                dump(req.into_body().into_data_stream()).await;
                return too_large();
            }
        }
    }
    next.run(req).await
}

/// Node zlib's message for the common failure (bad gzip/zlib header); other
/// corruption keeps the flate2 wording (status is the same 500).
fn zlib_message(e: &std::io::Error) -> String {
    let m = e.to_string();
    if m.contains("header") {
        "incorrect header check".into()
    } else {
        m
    }
}

/// Read off the rest of the request (body-parser `dump`) so the client that is
/// still sending gets the error response instead of a reset connection.
async fn dump(mut stream: axum::body::BodyDataStream) {
    use futures_util::StreamExt;
    while let Some(Ok(_)) = stream.next().await {}
}

async fn read_limited(h: &HeaderMap, body: Body) -> Result<Option<(String, Bytes)>, Resp> {
    use futures_util::StreamExt;
    use std::io::Write;
    if !has_body(h) {
        return Ok(None);
    }
    let Some(mt) = media_type(h) else { return Ok(None) };
    let limit = match mt.as_str() {
        "application/json" => JSON_LIMIT,
        "application/octet-stream" => RAW_LIMIT,
        "text/plain" => TEXT_LIMIT,
        _ => return Ok(None),
    };
    let mut stream = body.into_data_stream();
    let mut inflate = match Inflate::from_headers(h) {
        Ok(i) => i,
        Err(msg) => return Err(express::error(500, msg)),
    };
    if matches!(inflate, Inflate::Identity) {
        if let Some(len) = h.get("content-length").and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse::<usize>().ok()) {
            if len > limit {
                dump(stream).await;
                return Err(too_large());
            }
        }
    }
    let mut out: Vec<u8> = match inflate {
        Inflate::Identity => Vec::with_capacity(
            h.get("content-length").and_then(|v| v.to_str().ok()).and_then(|v| v.trim().parse::<usize>().ok()).unwrap_or(0).min(limit),
        ),
        _ => Vec::new(),
    };
    let mut fail: Option<Resp> = None;
    while let Some(frame) = stream.next().await {
        let Ok(chunk) = frame else { return Err(express::error(400, "request aborted")) };
        let len = match &mut inflate {
            Inflate::Identity => {
                out.extend_from_slice(&chunk);
                out.len()
            }
            Inflate::Gzip(d) => match d.write_all(&chunk) {
                Ok(()) => d.get_ref().len(),
                Err(e) => {
                    fail = Some(express::error(500, zlib_message(&e)));
                    break;
                }
            },
            Inflate::Zlib(d) => match d.write_all(&chunk) {
                Ok(()) => d.get_ref().len(),
                Err(e) => {
                    fail = Some(express::error(500, zlib_message(&e)));
                    break;
                }
            },
        };
        if len > limit {
            fail = Some(too_large());
            break;
        }
    }
    if let Some(r) = fail {
        dump(stream).await;
        return Err(r);
    }
    let bytes = match inflate {
        Inflate::Identity => out,
        Inflate::Gzip(d) => d.finish().map_err(|_| express::error(500, "unexpected end of file"))?,
        Inflate::Zlib(d) => d.finish().map_err(|_| express::error(500, "unexpected end of file"))?,
    };
    if bytes.len() > limit {
        return Err(too_large());
    }
    Ok(Some((mt, Bytes::from(bytes))))
}

/// Read and parse the body like the Node middleware chain.
pub async fn parse(h: &HeaderMap, body: Body) -> Result<ReqBody, Resp> {
    let Some((mt, bytes)) = read_limited(h, body).await? else { return Ok(ReqBody::Empty) };
    match mt.as_str() {
        "application/json" => {
            if bytes.is_empty() {
                return Ok(ReqBody::Json(Value::Object(Default::default())));
            }
            let first = bytes.iter().find(|b| !b" \t\n\r".contains(b)).copied();
            if !matches!(first, Some(b'{') | Some(b'[')) {
                return Err(express::error(500, "Unexpected token in JSON at position 0"));
            }
            match serde_json::from_slice::<Value>(&bytes) {
                Ok(v) => Ok(ReqBody::Json(v)),
                Err(e) => Err(express::error(500, e.to_string())),
            }
        }
        "application/octet-stream" => Ok(ReqBody::Raw(bytes)),
        _ => Ok(ReqBody::Text(String::from_utf8_lossy(&bytes).into_owned())),
    }
}
