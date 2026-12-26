//! 묶음 E·I 일부 (2번 담당): GET /api/asset/:hexKey (kv 에셋·인레이 파일·썸네일),
//! GET /api/inlays/references, POST /api/inlays/compress (SSE),
//! GET /api/progress, GET /api/search/chats, plus the `inlay/` and
//! `inlay_info/` branches of the storage routes (called from `storage.rs`)
//! and `/api/patch` on keys other than database.bin (called from `db.rs`).

use crate::archive;
use crate::assets;
use crate::body::ReqBody;
use crate::express::{self, Resp};
use crate::inlays::{InlayStore, Sidecar};
use crate::jscoerce::Query;
use crate::kv::Kv;
use crate::progress;
use crate::search;
use crate::state::{ActiveOpts, AppState};
use crate::thumbs;
use crate::value::{Obj, Value};
use axum::body::Body;
use axum::extract::{Path, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, Response, StatusCode};
use axum::routing::{get, post};
use axum::Router;
use bytes::Bytes;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Instant;

const IMMUTABLE: &str = "public, max-age=31536000, immutable";
const THUMB_EXTS: [&str; 5] = ["png", "jpg", "jpeg", "gif", "webp"];
const COMPRESS_EXTS: [&str; 5] = ["png", "jpg", "jpeg", "gif", "bmp"];
const COLD_STORAGE_HEADER: &str = "\u{EF01}COLDSTORAGE\u{EF01}";

pub fn router(state: &AppState) -> Router<AppState> {
    // startServer: migrateInlaysToFilesystem() before listening (creates save/inlays).
    let store = InlayStore::new(&state.cfg.save_dir());
    match store.migrate_to_fs(&state.kv) {
        Ok(n) if n > 0 => log::info!("[InlayFS] Migrated {n} inlay(s) from kv to save/inlays"),
        Ok(_) => {}
        Err(e) => log::warn!("[InlayFS] migration failed: {e}"),
    }
    Router::new()
        .route("/api/asset/{hex}", get(asset))
        .route("/api/inlays/references", get(inlay_references))
        .route("/api/inlays/compress", post(inlay_compress))
        .route("/api/progress", get(progress_get))
        .route("/api/search/chats", get(search_chats))
}

fn store_of(s: &AppState) -> InlayStore {
    InlayStore::new(&s.cfg.save_dir())
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> T {
    tokio::task::spawn_blocking(f).await.expect("blocking task panicked")
}

fn with_header(mut r: Resp, name: header::HeaderName, v: &str) -> Resp {
    if let Ok(hv) = HeaderValue::from_str(v) {
        r.headers_mut().insert(name, hv);
    }
    r
}

/// `res.status(s).set('Cache-Control', cc).end()` (cc optional).
fn end_cc(status: u16, cc: Option<&str>) -> Resp {
    let r = express::end(status);
    match cc {
        Some(c) => with_header(r, header::CACHE_CONTROL, c),
        None => r,
    }
}

/// `res.set({Content-Type, Cache-Control, ETag}); res.send(Buffer)` — the
/// send layer answers 304 when the request is fresh (`*`, lists, weak match).
fn send_cached(ct: &str, etag: &str, body: impl Into<Bytes>) -> Resp {
    let r = express::bytes(200, ct, body);
    let r = with_header(r, header::CACHE_CONTROL, IMMUTABLE);
    with_header(r, header::ETAG, etag)
}

/// What a `Range` header asks of a streamed asset of `len` bytes.
#[derive(Debug, PartialEq)]
enum Ranged {
    /// no (usable) Range: the whole body, 200 as before
    Whole,
    /// bytes `start..end` (end exclusive): 206
    Part(u64, u64),
    /// not satisfiable: 416
    Unsatisfiable,
}

/// One `bytes=` range (`a-b`, `a-`, `-n`). Several ranges, other units,
/// a bad header or an `If-Range` that is not this ETag get the whole body
/// (RFC 9110 lets a server ignore Range). Only the big, streamed assets
/// take this path: a paused <audio>/<video> can then let its connection go
/// and ask for the rest later, instead of holding one of the page's six
/// connections to this server for the whole file (0.8.3).
fn ranged(h: &HeaderMap, etag: &str, len: u64) -> Ranged {
    let Some(v) = h.get(header::RANGE).and_then(|v| v.to_str().ok()) else { return Ranged::Whole };
    if let Some(ir) = h.get(header::IF_RANGE) {
        if ir.as_bytes() != etag.as_bytes() {
            return Ranged::Whole;
        }
    }
    let Some(spec) = v.trim().strip_prefix("bytes=") else { return Ranged::Whole };
    let spec = spec.trim();
    if spec.contains(',') {
        return Ranged::Whole;
    }
    let Some((a, b)) = spec.split_once('-') else { return Ranged::Whole };
    let (a, b) = (a.trim(), b.trim());
    let num = |x: &str| if !x.is_empty() && x.bytes().all(|c| c.is_ascii_digit()) { x.parse::<u64>().ok() } else { None };
    if a.is_empty() {
        // suffix: the last n bytes
        let Some(n) = num(b) else { return Ranged::Whole };
        if n == 0 || len == 0 {
            return Ranged::Unsatisfiable;
        }
        return Ranged::Part(len - n.min(len), len);
    }
    let Some(start) = num(a) else { return Ranged::Whole };
    let end = if b.is_empty() {
        len
    } else {
        match num(b) {
            Some(e) if e >= start => e.saturating_add(1).min(len),
            _ => return Ranged::Whole,
        }
    };
    if start >= len {
        return Ranged::Unsatisfiable;
    }
    Ranged::Part(start, end)
}

/// 416 for a range past the end (`Content-Range: bytes */len`).
fn unsatisfiable(len: u64) -> Resp {
    let r = express::end(416);
    with_header(r, header::CONTENT_RANGE, &format!("bytes */{len}"))
}

/// Same as [`send_cached`] for a streamed body of known length (freshness
/// checked here because the send layer only sees buffered bodies).
/// `part` = the body is the bytes `start..end` of `len`: 206.
fn stream_cached(h: &HeaderMap, ct: &str, etag: &str, len: u64, part: Option<(u64, u64)>, body: Body) -> Resp {
    let inm = h.get(header::IF_NONE_MATCH).and_then(|v| v.to_str().ok());
    let ims = h.get(header::IF_MODIFIED_SINCE).and_then(|v| v.to_str().ok());
    let no_cache = h
        .get(header::CACHE_CONTROL)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.split(',').any(|d| d.trim().eq_ignore_ascii_case("no-cache")))
        .unwrap_or(false);
    if express::is_fresh(inm, ims, no_cache, Some(etag), None) {
        let r = end_cc(304, Some(IMMUTABLE));
        let mut r = with_header(r, header::ETAG, etag);
        r.headers_mut().remove(header::CONTENT_LENGTH);
        return r;
    }
    let mut r = Response::new(body);
    *r.status_mut() = if part.is_some() { StatusCode::PARTIAL_CONTENT } else { StatusCode::OK };
    let r = with_header(r, header::CONTENT_TYPE, ct);
    let r = with_header(r, header::CACHE_CONTROL, IMMUTABLE);
    let mut r = with_header(r, header::ETAG, etag);
    match part {
        Some((a, b)) => {
            r.headers_mut().insert(header::CONTENT_LENGTH, HeaderValue::from(b - a));
            r = with_header(r, header::CONTENT_RANGE, &format!("bytes {a}-{}/{len}", b - 1));
            r = with_header(r, header::ACCEPT_RANGES, "bytes");
        }
        None => {
            r.headers_mut().insert(header::CONTENT_LENGTH, HeaderValue::from(len));
        }
    }
    r
}

/// The range to stream, or the 416 answer.
fn part_of(h: &HeaderMap, etag: &str, len: u64) -> Result<Option<(u64, u64)>, Resp> {
    match ranged(h, etag, len) {
        Ranged::Whole => Ok(None),
        Ranged::Part(a, b) => Ok(Some((a, b))),
        Ranged::Unsatisfiable => Err(unsatisfiable(len)),
    }
}

fn inm_exact(h: &HeaderMap, etag: &str) -> bool {
    h.get(header::IF_NONE_MATCH).map(|v| v.as_bytes() == etag.as_bytes()).unwrap_or(false)
}

// ── GET /api/asset/:hexKey ───────────────────────────────────────────────

async fn asset(State(s): State<AppState>, Path(hex): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_session_cookie(req.headers()) {
        return r;
    }
    let h = req.headers().clone();
    let key = String::from_utf8_lossy(&crate::kv::decode_hex_lenient(&hex)).into_owned();
    match asset_inner(&s, &h, key).await {
        Ok(r) => r,
        Err(e) => {
            log::error!("[Asset] Failed to serve asset: {e}");
            express::end(500)
        }
    }
}

async fn asset_inner(s: &AppState, h: &HeaderMap, key: String) -> Result<Resp, String> {
    if key.starts_with("database/")
        || key.starts_with("doc/")
        || key.starts_with("sync/")
        || key.starts_with("plugin-storage/")
        || key.starts_with("archive/")
        || key.starts_with("snapshots/")
    {
        return Ok(end_cc(404, Some("no-store")));
    }
    if let Some(id) = key.strip_prefix("inlay/") {
        let id = id.to_string();
        let store = store_of(s);
        let facts = blocking(move || -> std::io::Result<Option<(PathBuf, u64, f64, String, Option<Vec<u8>>)>> {
            let Some((path, _ext, size, mtime, mime)) = store.head(&id) else { return Ok(None) };
            if (size as i64) < assets::STREAM_MIN_BYTES {
                let bytes = match std::fs::read(&path) {
                    Ok(b) => b,
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
                    Err(e) => return Err(e),
                };
                return Ok(Some((path, bytes.len() as u64, mtime, mime, Some(bytes))));
            }
            Ok(Some((path, size, mtime, mime, None)))
        })
        .await
        .map_err(|e| e.to_string())?;
        let Some((path, size, mtime, mime, bytes)) = facts else { return Ok(end_cc(404, Some("no-store"))) };
        let etag = format!("\"{}\"", mtime.floor() as i64);
        if inm_exact(h, &etag) {
            return Ok(end_cc(304, Some(IMMUTABLE)));
        }
        return Ok(match bytes {
            Some(b) => send_cached(&mime, &etag, b),
            None => match part_of(h, &etag, size) {
                Ok(part) => stream_cached(h, &mime, &etag, size, part, assets::file_stream(path, part)),
                Err(r) => r,
            },
        });
    }
    if let Some(id) = key.strip_prefix("inlay_thumb/") {
        let id = id.to_string();
        let store = store_of(s);
        let id2 = id.clone();
        let st2 = store.clone();
        let found = blocking(move || {
            let sc = st2.read_sidecar(&id2);
            match sc {
                Some(sc) if sc.kind == "image" && THUMB_EXTS.contains(&sc.ext.as_str()) => {}
                _ => return Err(404u16),
            }
            let p = st2.resolve(&id2).ok_or(1u16)?;
            let md = std::fs::metadata(&p).map_err(|_| 500u16)?;
            Ok((p, md.len(), crate::inlays::mtime_ms(&md)))
        })
        .await;
        let (src, size, mtime) = match found {
            Ok(v) => v,
            Err(404) => return Ok(express::end(404)),
            Err(1) => return Ok(end_cc(404, Some("no-store"))),
            Err(_) => return Err("stat failed".into()),
        };
        let etag = format!("\"thumb-{}\"", mtime.floor() as i64);
        if inm_exact(h, &etag) {
            return Ok(end_cc(304, Some(IMMUTABLE)));
        }
        let thumb = inlay_thumbnail(store, id, src, mtime, size).await?;
        return Ok(send_cached("image/webp", &etag, thumb));
    }
    // kv: single-query probe + inline read for small assets, streaming for large ones.
    let k2 = key.clone();
    let inm = h.get(header::IF_NONE_MATCH).and_then(|v| v.to_str().ok()).map(str::to_string);
    match s.kv(move |kv| assets::probe_or_read(kv, &k2, inm.as_deref())).await.map_err(|e| e.to_string())? {
        assets::AssetLookup::NotFound => Ok(end_cc(404, Some("no-store"))),
        assets::AssetLookup::NotModified(_) => Ok(end_cc(304, Some(IMMUTABLE))),
        assets::AssetLookup::Inline { ct, etag, data } => Ok(send_cached(&ct, &etag, data)),
        assets::AssetLookup::Stream { probe: p, etag, ct } => {
            let part = match part_of(h, &etag, p.len as u64) {
                Ok(part) => part,
                Err(r) => return Ok(r),
            };
            let db = s.kv.path().to_path_buf();
            let (k3, len) = (key.clone(), p.len);
            match blocking(move || assets::open_stream(&db, &k3, len, part)).await {
                Ok(body) => return Ok(stream_cached(h, &ct, &etag, p.len as u64, part, body)),
                Err(e) => log::debug!("[Asset] stream fallback for {key}: {e}"),
            }
            let k4 = key.clone();
            let data = s.kv(move |kv| kv.get_with_type(&k4)).await.map_err(|e| e.to_string())?;
            let Some((data, is_text)) = data else { return Ok(end_cc(404, Some("no-store"))) };
            let ct = if is_text == p.is_text { ct } else { assets::mime_for_key(&key, &data[..data.len().min(12)], data.len(), is_text) };
            Ok(send_cached(&ct, &etag, data))
        }
    }
}

// ── thumbnails ───────────────────────────────────────────────────────────

/// Builds run on the blocking pool, at most this many at once (a gallery
/// asks for dozens; the pool must stay free for storage work).
static THUMB_PERMITS: LazyLock<tokio::sync::Semaphore> =
    LazyLock::new(|| tokio::sync::Semaphore::new(std::thread::available_parallelism().map(|n| (n.get() / 2).clamp(1, 3)).unwrap_or(1)));
/// One build per thumbnail file: a request queued behind a build of the
/// same thumbnail finds it cached instead of building it again.
static THUMB_LOCKS: LazyLock<Mutex<HashMap<PathBuf, Arc<tokio::sync::Mutex<()>>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

async fn inlay_thumbnail(store: InlayStore, id: String, src: PathBuf, mtime: f64, size: u64) -> Result<Vec<u8>, String> {
    let tp = store.thumb_path(&id, mtime, size).map_err(|e| e.to_string())?;
    let t1 = tp.clone();
    if let Ok(b) = blocking(move || std::fs::read(t1)).await {
        return Ok(b);
    }
    let lock = THUMB_LOCKS.lock().unwrap_or_else(|e| e.into_inner()).entry(tp.clone()).or_default().clone();
    let _g = lock.lock().await;
    let _permit = THUMB_PERMITS.acquire().await.map_err(|e| e.to_string())?;
    let t2 = tp.clone();
    let thumb_dir = store.thumb_dir();
    let r = blocking(move || -> Result<Vec<u8>, String> {
        if let Ok(b) = std::fs::read(&t2) {
            return Ok(b);
        }
        let src = std::fs::read(&src).map_err(|e| e.to_string())?;
        let thumb = thumbs::thumbnail_webp(&src)?;
        let tmp = t2.with_extension("webp.tmp");
        let w = (|| -> std::io::Result<()> {
            std::fs::create_dir_all(&thumb_dir)?;
            std::fs::write(&tmp, &thumb)?;
            std::fs::rename(&tmp, &t2)
        })();
        let _ = std::fs::remove_file(&tmp);
        w.map_err(|e| e.to_string())?;
        Ok(thumb)
    })
    .await;
    drop(_g);
    let mut m = THUMB_LOCKS.lock().unwrap_or_else(|e| e.into_inner());
    if m.get(&tp).map(|l| Arc::strong_count(l) <= 2).unwrap_or(false) {
        m.remove(&tp);
    }
    r
}

// ── storage-route branches (called from routes/storage.rs) ───────────────

/// `/api/read` for `inlay/<id>` / `inlay_info/<id>`: Some(payload) when the
/// file/sidecar answers, None = fall back to the kv row (Node order).
pub async fn read_inlay_key(s: &AppState, key: &str) -> Option<Vec<u8>> {
    let store = store_of(s);
    let key = key.to_string();
    s.kv(move |kv| {
        if let Some(id) = key.strip_prefix("inlay/") {
            store.asset_payload(kv, id).ok().flatten()
        } else if let Some(id) = key.strip_prefix("inlay_info/") {
            store.info_payload(kv, id)
        } else {
            None
        }
    })
    .await
}

/// `readInlayInfoPayload` for bulk-read (blocking; inside the kv closure).
pub fn bulk_info_payload(save_dir: &std::path::Path, kv: &Kv, key: &str) -> Option<Vec<u8>> {
    let id = key.strip_prefix("inlay_info/")?;
    InlayStore::new(save_dir).info_payload(kv, id)
}

fn body_bytes(body: ReqBody) -> Result<Vec<u8>, Resp> {
    match body {
        ReqBody::Raw(b) => Ok(b.to_vec()),
        ReqBody::Text(t) => Ok(t.into_bytes()),
        // Buffer.from(<object>) throws in Node.
        _ => Err(express::error(500, "The first argument must be of type string or an instance of Buffer, ArrayBuffer, or Array or an Array-like Object. Received an instance of Object")),
    }
}

/// `/api/write` for `inlay/<id>` (JSON payload → file + sidecar) and
/// `inlay_info/<id>` (sidecar). Runs in the storage queue like Node.
pub async fn write_inlay_key(s: &AppState, key: &str, body: ReqBody) -> Resp {
    let bytes = match body_bytes(body) {
        Ok(b) => b,
        Err(r) => return r,
    };
    let store = store_of(s);
    let key = key.to_string();
    let _q = s.storage_queue.lock().await;
    let kv = s.kv.clone();
    let r = blocking(move || -> Result<(), String> {
        let parsed = crate::jsjson::parse(&bytes)?;
        if let Some(id) = key.strip_prefix("inlay/") {
            let (data, mut sc) = crate::inlays::payload_bytes(&parsed)?;
            sc.name = parsed.get("name").as_str().unwrap_or(id).to_string();
            let ext = sc.ext.clone();
            store.write(id, &ext, &data, &sc).map_err(|e| e.to_string())?;
            let _ = kv.del(&key);
            let _ = kv.del(&format!("inlay_thumb/{id}"));
            let _ = kv.del(&format!("inlay_info/{id}"));
        } else if let Some(id) = key.strip_prefix("inlay_info/") {
            store.write_sidecar(id, &Sidecar::from_value(&parsed, id)).map_err(|e| e.to_string())?;
            let _ = kv.del(&key);
        }
        Ok(())
    })
    .await;
    match r {
        Ok(()) => express::ok_json(serde_json::json!({"success": true})),
        Err(e) => express::error(500, e),
    }
}

/// `/api/remove` for `inlay/<id>`: Some(response). For `inlay_info/<id>`
/// the sidecar is unlinked and None returned (the kv row delete follows).
pub async fn remove_inlay_key(s: &AppState, key: &str) -> Option<Resp> {
    let store = store_of(s);
    let key = key.to_string();
    let kv = s.kv.clone();
    let r = blocking(move || -> Result<bool, String> {
        if let Some(id) = key.strip_prefix("inlay/") {
            store.delete(id).map_err(|e| e.to_string())?;
            let _ = kv.del(&key);
            let _ = kv.del(&format!("inlay_thumb/{id}"));
            let _ = kv.del(&format!("inlay_info/{id}"));
            return Ok(true);
        }
        if let Some(id) = key.strip_prefix("inlay_info/") {
            let p = store.sidecar_path(id).map_err(|e| e.to_string())?;
            if std::fs::remove_file(p).is_ok() {
                crate::inlays::InlayStore::bump_generation();
            }
        }
        Ok(false)
    })
    .await;
    match r {
        Ok(true) => Some(express::ok_json(serde_json::json!({"success": true}))),
        Ok(false) => None,
        Err(e) => Some(express::error(500, e)),
    }
}

/// `/api/list` with `key-prefix: inlay/`: file ids, then kv keys (deduped).
pub async fn list_inlay_keys(s: &AppState) -> Resp {
    let store = store_of(s);
    let r = s
        .kv(move |kv| -> Result<Vec<String>, String> {
            let files = store.list().map_err(|e| e.to_string())?.into_iter().map(|e| format!("inlay/{}", e.id));
            let rows = kv.list(Some("inlay/")).map_err(|e| e.to_string())?;
            let mut seen = std::collections::HashSet::new();
            Ok(files.chain(rows).filter(|k| seen.insert(k.clone())).collect())
        })
        .await;
    match r {
        Ok(keys) => express::ok_json(serde_json::json!({"success": true, "content": keys})),
        Err(e) => express::error(500, e),
    }
}

// ── /api/patch on other keys (called from routes/db.rs) ──────────────────

/// Generic-key branch of `/api/patch` (any kv key holding a RisuSave
/// value). Node keeps a per-key cache and writes it 5 s later; the Rust
/// server reads the stored value each time and writes it back at once
/// (PORTING.md: 의도적 차이).
pub async fn patch_other_key(s: &AppState, key: String, patch: Value, expected: Value) -> Resp {
    let started = Instant::now();
    let kv = s.kv.clone();
    s.with_db(move |_ctx, _st| {
        let queue_ms = started.elapsed().as_millis() as f64;
        let mut stage = "load";
        let ops: Vec<Value> = patch.as_arr().cloned().unwrap_or_default();
        let r = (|| -> Result<Resp, String> {
            let doc = match kv.get(&key).map_err(|e| e.to_string())? {
                Some(raw) if !raw.is_empty() => crate::risusave::decode(&Bytes::from(raw), &crate::risusave::DecodeOptions { normalize: true, ..Default::default() }).map_err(|e| e.to_string())?,
                _ => Value::new_obj(),
            };
            stage = "hash";
            let t = Instant::now();
            let server_hash = crate::jshash::hex(crate::jshash::calculate_hash(&doc));
            let hash_ms = t.elapsed().as_millis() as f64;
            if expected.as_str() != Some(server_hash.as_str()) {
                log::warn!("[Patch] Hash mismatch for {key}: expected={}, server={server_hash}", crate::jsjson::to_js_string(&expected));
                return Ok(express::json_value(409, &crate::jsobj! {"error" => "Hash mismatch - data out of sync", "code" => "HASH_MISMATCH", "serverHash" => server_hash.as_str()}));
            }
            if ops.is_empty() {
                return Ok(express::json_value(200, &crate::jsobj! {"success" => true, "appliedOperations" => 0.0}));
            }
            stage = "apply";
            let t = Instant::now();
            let (next, applied) = crate::jsonpatch::apply_patch(&doc, &ops).map_err(|e| e.to_string())?;
            if !next.is_object_like() {
                return Ok(express::json(400, &serde_json::json!({"error": "Patch must leave the document as an object"})));
            }
            kv.set(&key, &crate::risusave::encode_legacy(&next)).map_err(|e| e.to_string())?;
            let apply_ms = t.elapsed().as_millis() as f64;
            let timings = crate::jsobj! {"queueMs" => queue_ms, "hashMs" => hash_ms, "applyMs" => apply_ms, "etagMs" => 0.0, "totalMs" => started.elapsed().as_millis() as f64};
            Ok(express::json_value(200, &crate::jsobj! {"success" => true, "appliedOperations" => applied as f64, "timings" => timings}))
        })();
        match r {
            Ok(resp) => resp,
            Err(e) => {
                log::error!("[Patch] Error applying patch to {key} (stage={stage}, ops={}): {e}", ops.len());
                express::json(500, &serde_json::json!({"error": format!("Patch application failed: {e}")}))
            }
        }
    })
    .await
}

// ── GET /api/inlays/references ───────────────────────────────────────────

struct RefCounts {
    order: Vec<String>,
    counts: HashMap<String, f64>,
}

impl RefCounts {
    fn add(&mut self, id: &str, n: f64) {
        match self.counts.get_mut(id) {
            Some(c) => *c += n,
            None => {
                self.order.push(id.to_string());
                self.counts.insert(id.to_string(), n);
            }
        }
    }
    fn to_value(&self) -> Value {
        let mut o = Obj::with_capacity(self.order.len());
        for k in &self.order {
            o.push_new(k.as_str().into(), Value::Num(self.counts[k]));
        }
        Value::from(o)
    }
}

fn count_chat(refs: &mut RefCounts, chat: &Value) -> f64 {
    archive::visit_chat_inlays(chat, |id| refs.add(id, 1.0)) as f64
}

/// `listArchiveMetas` (throws like Node on malformed keys/rows).
pub fn list_archive_metas(kv: &Kv) -> Result<Vec<Value>, String> {
    let mut out = Vec::new();
    for key in kv.list(Some(archive::META_PREFIX)).map_err(|e| e.to_string())? {
        let Some((cha, at)) = archive::parse_row_key(&key, archive::META_PREFIX) else { return Err(format!("archive index key malformed: {key}")) };
        let Some(raw) = kv.get(&archive::meta_key(&cha, at)).map_err(|e| e.to_string())? else { continue };
        if raw.is_empty() {
            continue;
        }
        let meta = crate::jsjson::parse(&raw)?;
        if !meta.is_object_like() || meta.get("chaId").as_str() != Some(cha.as_str()) || meta.get("archivedAt").as_f64() != Some(at as f64) || !meta.get("assetRefs").is_arr() {
            return Err(format!("archive index malformed: {cha}/{at}"));
        }
        out.push(meta);
    }
    Ok(out)
}

async fn inlay_references(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let r = s
        .with_db(|ctx, st| -> Result<Value, String> {
            ctx.ensure_chat_store(st).map_err(|e| e.to_string())?;
            let mut refs = RefCounts { order: Vec::new(), counts: HashMap::new() };
            let (mut total, mut chats) = (0.0, 0.0);
            let empty = HashMap::new();
            let store = st.chat_store.as_ref().unwrap_or(&empty);
            // fullChatStore order ≈ the view's character/chat order.
            let mut done: std::collections::HashSet<&str> = std::collections::HashSet::new();
            let view_order: Vec<(String, Vec<String>)> = st
                .cache
                .as_ref()
                .and_then(|v| v.get("characters").as_arr().cloned())
                .map(|cs| {
                    cs.iter()
                        .filter_map(|c| c.get("chaId").as_str().map(|id| (id.to_string(), c.get("chats").as_arr().map(|a| a.iter().map(|h| crate::jsjson::to_js_string(h.get("id"))).collect()).unwrap_or_default())))
                        .collect()
                })
                .unwrap_or_default();
            let mut visit = |cha: &str, order: &[String]| {
                let Some(m) = store.get(cha) else { return };
                chats += m.len() as f64;
                let mut seen: std::collections::HashSet<&str> = std::collections::HashSet::new();
                for id in order {
                    if let Some(c) = m.get(id) {
                        if seen.insert(id.as_str()) {
                            total += count_chat(&mut refs, c);
                        }
                    }
                }
                let mut rest: Vec<(&String, &Value)> = m.iter().filter(|(k, _)| !seen.contains(k.as_str())).collect();
                rest.sort_by(|a, b| a.0.cmp(b.0));
                for (_, c) in rest {
                    total += count_chat(&mut refs, c);
                }
            };
            for (cha, order) in &view_order {
                if done.insert(cha.as_str()) {
                    visit(cha, order);
                }
            }
            let mut rest: Vec<&String> = store.keys().filter(|k| !done.contains(k.as_str())).collect();
            rest.sort();
            for cha in rest {
                visit(cha, &[]);
            }
            let mut archived = 0.0;
            for meta in list_archive_metas(&ctx.kv)? {
                archived += 1.0;
                let r = meta.get("inlayRefs");
                if !r.is_object_like() {
                    return Err(format!(
                        "archive index lacks inlay references: {}/{}",
                        meta.get("chaId").as_str().unwrap_or(""),
                        crate::jsjson::to_js_string(meta.get("archivedAt"))
                    ));
                }
                let entries: Vec<(String, Value)> = match r {
                    Value::Obj(o) => o.iter().map(|(k, v)| (k.to_string(), v.clone())).collect(),
                    Value::Arr(a) => a.iter().enumerate().map(|(i, v)| (i.to_string(), v.clone())).collect(),
                    _ => Vec::new(),
                };
                // Older archives indexed only the visible message. The deep
                // index also retains references in alternate replies.
                if let Some(all) = meta.get("inlayRefsAll").as_arr() {
                    for id in all.iter().filter_map(Value::as_str) {
                        if r.get(id).as_f64().unwrap_or(0.0) <= 0.0 {
                            refs.add(id, 1.0);
                        }
                    }
                }
                for (id, c) in entries {
                    if let Some(n) = c.as_f64().filter(|n| *n > 0.0) {
                        refs.add(&id, n);
                    }
                }
            }
            crate::maintenance::visit_draft_inlays(&ctx.kv, &Default::default(), |id| refs.add(id, 1.0))?;
            Ok(crate::jsobj! {
                "scannedAt" => crate::auth::now_ms() as f64,
                "totalMessages" => total,
                "refCounts" => refs.to_value(),
                "sources" => crate::jsobj!{"chats" => chats, "archived" => archived},
            })
        })
        .await;
    match r {
        Ok(v) => express::json_value(200, &v),
        Err(e) => {
            log::warn!("[Inlay] reference scan failed: {e}");
            express::json(500, &serde_json::json!({"error": format!("Inlay reference scan failed: {e}")}))
        }
    }
}

// ── POST /api/inlays/compress (SSE) ──────────────────────────────────────

static INLAY_COMPRESS_RUNNING: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

struct InlayCompressGuard;
impl Drop for InlayCompressGuard {
    fn drop(&mut self) {
        INLAY_COMPRESS_RUNNING.store(false, std::sync::atomic::Ordering::SeqCst);
    }
}

fn session_blocked_message(s: &AppState) -> &'static str {
    if s.account_import_blocking.load(std::sync::atomic::Ordering::SeqCst) {
        "A RisuAI account import is in progress"
    } else {
        "Session deactivated"
    }
}

fn commit_compressed_inlay(
    st: &InlayStore,
    kv: &Kv,
    entry: &crate::inlays::InlayEntry,
    webp: &[u8],
    orig_len: u64,
    orig_digest: [u8; 32],
) -> Result<Option<f64>, String> {
    let md = match std::fs::symlink_metadata(&entry.path) {
        Ok(m) => m,
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(err.to_string()),
    };
    if !md.is_file() || md.len() != orig_len || orig_len <= webp.len() as u64 {
        return Ok(None);
    }
    if st.resolve(&entry.id).as_deref() != Some(entry.path.as_path()) {
        return Ok(None);
    }
    // Metadata alone is insufficient on filesystems with coarse timestamps.
    // Compare against the bytes actually encoded, without a second image-sized allocation.
    let mut digest = Sha256::new();
    let mut current = std::fs::File::open(&entry.path).map_err(|e| e.to_string())?;
    std::io::copy(&mut current, &mut digest).map_err(|e| e.to_string())?;
    drop(current);
    if <[u8; 32]>::from(digest.finalize()) != orig_digest {
        return Ok(None);
    }
    let sidecar = st.read_sidecar(&entry.id);
    if sidecar.is_none() && st.sidecar_path(&entry.id).and_then(|p| p.try_exists()).map_err(|e| e.to_string())? {
        return Ok(None);
    }
    let mut info = sidecar.unwrap_or(Sidecar {
        ext: "webp".into(),
        name: entry.id.clone(),
        kind: "image".into(),
        height: None,
        width: None,
    });
    if info.kind != "image" {
        return Ok(None);
    }
    info.ext = "webp".into();
    let webp_len = webp.len() as u64;
    if !st.publish_compressed(entry, webp, &info).map_err(|e| e.to_string())? {
        return Ok(None);
    }
    let _ = kv.del(&format!("inlay_thumb/{}", entry.id));
    Ok(Some((orig_len - webp_len) as f64))
}

async fn run_inlay_compress_sse(
    s_bg: AppState,
    headers: HeaderMap,
    store: InlayStore,
    kv: Arc<Kv>,
    quality: f64,
    tx: tokio::sync::mpsc::Sender<Bytes>,
) {
    let send = |v: Value| {
        let tx = tx.clone();
        async move {
            let mut line = b"data: ".to_vec();
            line.extend_from_slice(&crate::jsjson::to_vec(&v));
            line.extend_from_slice(b"\n\n");
            tx.send(Bytes::from(line)).await.is_ok()
        }
    };
    let st = store.clone();
    let listed = blocking(move || -> Result<Vec<crate::inlays::InlayEntry>, String> {
        let mut out = Vec::new();
        for e in st.list().map_err(|e| e.to_string())? {
            if !COMPRESS_EXTS.contains(&e.ext.as_str()) {
                continue;
            }
            if let Some(sc) = st.read_sidecar(&e.id) {
                if sc.kind != "image" {
                    continue;
                }
            }
            out.push(e);
        }
        Ok(out)
    })
    .await;
    let files = match listed {
        Ok(f) => f,
        Err(e) => {
            let _ = send(crate::jsobj! {"type" => "error", "message" => e.as_str()}).await;
            return;
        }
    };
    let total = files.len() as f64;
    let (mut compressed, mut skipped, mut saved) = (0.0, 0.0, 0.0);
    for (i, e) in files.into_iter().enumerate() {
        if tx.is_closed() {
            return;
        }
        // Fail fast before encoding if session became deactivated (no WriteGuard yet).
        if s_bg.check_active_session(&headers, ActiveOpts { changes_data: false, ..Default::default() }).is_err() {
            let _ = send(crate::jsobj! {"type" => "error", "message" => session_blocked_message(&s_bg)}).await;
            return;
        }
        // Encode outside WriteGuard and storage_queue so slow image encoding neither
        // holds the 5-minute write lock nor blocks concurrent storage requests.
        let encoded = {
            let _permit = THUMB_PERMITS.acquire().await;
            let path = e.path.clone();
            blocking(move || -> Result<Option<(Vec<u8>, u64, [u8; 32])>, String> {
                if !quality.is_finite() || !(0.0..=100.0).contains(&quality) {
                    return Err("quality out of range".into());
                }
                let mut f = std::fs::File::open(&path).map_err(|e| e.to_string())?;
                let md = f.metadata().map_err(|e| e.to_string())?;
                let mut original = Vec::with_capacity(md.len().min(64 * 1024 * 1024) as usize);
                std::io::Read::read_to_end(&mut f, &mut original).map_err(|e| e.to_string())?;
                let orig_len = original.len() as u64;
                let webp = thumbs::reencode_webp(&original, quality as f32)?;
                if (webp.len() as u64) >= orig_len {
                    return Ok(None);
                }
                Ok(Some((webp, orig_len, Sha256::digest(&original).into())))
            })
            .await
        };
        let r = match encoded {
            Ok(Some((webp, orig_len, orig_digest))) => {
                if tx.is_closed() {
                    return;
                }
                let _q = s_bg.storage_queue.lock().await;
                let item_guard = match s_bg.check_active_session(&headers, ActiveOpts::default()) {
                    Ok(g) => g,
                    Err(_) => {
                        let _ = send(crate::jsobj! {"type" => "error", "message" => session_blocked_message(&s_bg)}).await;
                        return;
                    }
                };
                let st = store.clone();
                let kv = kv.clone();
                let _item_guard = item_guard;
                blocking(move || commit_compressed_inlay(&st, &kv, &e, &webp, orig_len, orig_digest)).await
            }
            Ok(None) => Ok(None),
            Err(err) => Err(err),
        };
        match r {
            Ok(Some(n)) => {
                saved += n;
                compressed += 1.0;
            }
            _ => skipped += 1.0,
        }
        if !send(crate::jsobj! {"type" => "progress", "current" => (i + 1) as f64, "total" => total, "compressed" => compressed, "skipped" => skipped, "totalSaved" => saved}).await {
            return;
        }
    }
    let _ = send(crate::jsobj! {"type" => "done", "total" => total, "compressed" => compressed, "skipped" => skipped, "totalSaved" => saved}).await;
}

async fn inlay_compress(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_session_cookie(req.headers()) {
        return r;
    }
    let headers = req.headers().clone();
    // Session check at entry without holding a 5-min WriteGuard across the whole
    // SSE compression loop; take a short per-item guard when writing each file.
    if let Err(r) = s.check_active_session(&headers, ActiveOpts { changes_data: false, ..Default::default() }) {
        return r;
    }
    if INLAY_COMPRESS_RUNNING.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return express::error(409, "Inlay compression is already running");
    }
    let running_guard = InlayCompressGuard;
    let (parts, b) = req.into_parts();
    let quality = match crate::body::parse_js(&parts.headers, b).await {
        Ok(crate::body::JsBody::Json(v)) => v.get("quality").as_f64().unwrap_or(85.0),
        Ok(_) => 85.0,
        Err(e) => return e,
    };
    let (tx, rx) = tokio::sync::mpsc::channel::<Bytes>(16);
    let store = store_of(&s);
    let kv = s.kv.clone();
    let s_bg = s.clone();
    tokio::spawn(async move {
        let _running_guard = running_guard;
        run_inlay_compress_sse(s_bg, headers, store, kv, quality, tx).await;
    });
    let stream = futures_util::stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|b| (Ok::<Bytes, std::io::Error>(b), rx)) });
    let mut r = Response::new(Body::from_stream(stream));
    let h = r.headers_mut();
    h.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/event-stream"));
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    h.insert(header::CONNECTION, HeaderValue::from_static("keep-alive"));
    r
}

// ── GET /api/progress ────────────────────────────────────────────────────

async fn progress_get(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let q = Query::parse(req.uri().query());
    let id = q.str("id").unwrap_or("");
    if !id.is_empty() {
        return match progress::get(id) {
            Some(j) => express::json_value(200, &j.to_value()),
            None => express::json(404, &serde_json::json!({"error": "Unknown job"})),
        };
    }
    let kind = q.str("kind").unwrap_or("");
    let jobs: Vec<Value> = progress::list(Some(kind)).iter().map(|j| j.to_value()).collect();
    express::json_value(200, &crate::jsobj! {"jobs" => jobs})
}

// ── GET /api/search/chats ────────────────────────────────────────────────

/// `coldMessages(chat)` read-only (no migration writes): the message array
/// of a chat, cold-storage entries resolved from kv.
pub(crate) fn cold_messages(kv: &Kv, chat: &Value) -> Option<Arc<Vec<Value>>> {
    let first = chat.get("message").at(0).get("data").as_str();
    if let Some(rest) = first.and_then(|d| d.strip_prefix(COLD_STORAGE_HEADER)) {
        let mut key = if let Some(k) = rest.strip_prefix("coldstorage/") {
            k.to_string()
        } else {
            let flat = rest.strip_prefix("coldstorage_").map(|r| r.strip_suffix(".json").unwrap_or(r)).filter(|u| is_uuid(u));
            flat.map(str::to_string).unwrap_or_else(|| rest.to_string())
        };
        if let Some(k) = key.strip_suffix(".json") {
            key = k.to_string();
        }
        if key.is_empty() || key.contains('/') || key.contains('\0') || key.contains('\\') || key.contains("..") {
            return None;
        }
        let canonical = format!("coldstorage/{key}");
        let (raw, legacy) = match kv.get(&canonical).ok().flatten().filter(|v| !v.is_empty()) {
            Some(v) => (v, false),
            None => (kv.get(&format!("{canonical}.json")).ok().flatten().filter(|v| !v.is_empty())?, true),
        };
        let data = match crate::risusave::gunzip(&raw).ok().and_then(|t| crate::jsjson::parse(&t).ok()) {
            Some(v) => v,
            None if legacy => crate::jsjson::parse(&raw).ok()?,
            None => return None,
        };
        return match data {
            Value::Arr(a) => Some(a),
            other => match other.get("message") {
                Value::Arr(a) => Some(a.clone()),
                _ => None,
            },
        };
    }
    match chat.get("message") {
        Value::Arr(a) => Some(a.clone()),
        _ => None,
    }
}

fn is_uuid(s: &str) -> bool {
    let b = s.as_bytes();
    b.len() == 36 && b.iter().enumerate().all(|(i, c)| if matches!(i, 8 | 13 | 18 | 23) { *c == b'-' } else { c.is_ascii_hexdigit() })
}

async fn search_chats(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let q = Query::parse(req.uri().query());
    let terms = search::parse_query(q.str("q"));
    if terms.is_empty() {
        return express::json_value(200, &crate::jsobj! {"success" => true, "results" => Value::new_arr(), "nextCursor" => Value::Null, "scanned" => crate::jsobj!{"chats" => 0.0, "messages" => 0.0}});
    }
    let include_archived = q.str("archived") == Some("1");
    let include_trash = q.str("trash") == Some("1");
    let limit = q.num("limit");
    let cursor = q.str("cursor").map(str::to_string);
    // loadCharacters: live characters from the cached view + chat store
    // (taken under the storage queue, cheap Arc clones), archived stubs.
    let loaded = s
        .with_db(move |ctx, st| -> Result<(Vec<search::CharRef>, Vec<Value>), String> {
            let mut out = Vec::new();
            let mut stubs = Vec::new();
            if ctx.load_cache_if_missing(st, false).map_err(|e| e.to_string())? {
                ctx.ensure_chat_store(st).map_err(|e| e.to_string())?;
                let view = st.cache.clone().unwrap_or_default();
                let store = st.chat_store.as_ref();
                for c in view.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                    if !c.get("chaId").truthy() || !c.get("chats").is_arr() {
                        continue;
                    }
                    let trashed = c.get("trashTime").as_f64().is_some();
                    if trashed && !include_trash {
                        continue;
                    }
                    let cha = crate::jsjson::to_js_string(c.get("chaId"));
                    let chars_store = store.and_then(|s| s.get(&cha));
                    let chats = c
                        .get("chats")
                        .as_arr()
                        .unwrap()
                        .iter()
                        .enumerate()
                        .map(|(index, stub)| {
                            let body = if stub.get("_stub").truthy() {
                                chars_store.and_then(|m| m.get(&crate::jsjson::to_js_string(stub.get("id")))).cloned()
                            } else {
                                Some(stub.clone())
                            };
                            search::ChatRef {
                                id: stub.get("id").clone(),
                                name: stub.get("name").clone(),
                                last_date: stub.get("lastDate").clone(),
                                index,
                                messages: body.map(search::Messages::Chat).unwrap_or(search::Messages::None),
                            }
                        })
                        .collect();
                    out.push(search::CharRef { cha_id: c.get("chaId").clone(), name: c.get("name").clone(), archived: false, trashed, chats });
                }
            }
            if include_archived || include_trash {
                if let Some(v) = &st.cache {
                    stubs = archive::archived_stubs(v);
                }
            }
            Ok((out, stubs))
        })
        .await;
    let (mut chars, stubs) = match loaded {
        Ok(v) => v,
        Err(e) => {
            log::warn!("[Search] failed: {e}");
            return express::error(500, e);
        }
    };
    let kv = s.kv.clone();
    let res = blocking(move || {
        for stub in stubs {
            let trashed = stub.get("trashedAt").as_f64().is_some();
            if if trashed { !include_trash } else { !include_archived } {
                continue;
            }
            let cha = stub.get("chaId").as_str().unwrap_or("").to_string();
            let at = stub.get("archivedAt").as_f64().unwrap_or(0.0) as i64;
            let character = match archive::decode_payload(&kv, &cha, at) {
                Ok(Some((p, _))) => p.get("character").clone(),
                Ok(None) => continue,
                Err(e) => {
                    log::warn!("[Search] archive row unreadable: {cha}: {e}");
                    continue;
                }
            };
            let chats = character
                .get("chats")
                .as_arr()
                .map(|a| {
                    a.iter()
                        .enumerate()
                        .map(|(index, chat)| search::ChatRef { id: chat.get("id").clone(), name: chat.get("name").clone(), last_date: chat.get("lastDate").clone(), index, messages: search::Messages::Chat(chat.clone()) })
                        .collect()
                })
                .unwrap_or_default();
            chars.push(search::CharRef { cha_id: stub.get("chaId").clone(), name: stub.get("name").clone(), archived: true, trashed, chats });
        }
        let kv2 = kv.clone();
        let resolver = move |c: &Value| cold_messages(&kv2, c);
        let threads = std::thread::available_parallelism().map(|n| n.get().min(8)).unwrap_or(1);
        let out = search::search_characters(chars, &terms, limit, cursor.as_deref(), &resolver, threads);
        (terms, out)
    })
    .await;
    match res {
        (terms, Ok(out)) => {
            let results = search::hits_to_value(&out);
            let terms: Vec<Value> = terms.iter().map(|t| Value::str(t)).collect();
            express::json_value(
                200,
                &crate::jsobj! {
                    "success" => true,
                    "terms" => terms,
                    "results" => results,
                    "nextCursor" => out.next_cursor.map(Value::from).unwrap_or(Value::Null),
                    "scanned" => crate::jsobj!{"chats" => out.scanned.chats as f64, "messages" => out.scanned.messages as f64},
                },
            )
        }
        (_, Err(search::SearchError::Type(m))) => {
            log::warn!("[Search] failed: {m}");
            express::error(500, m)
        }
    }
}

#[cfg(all(test, feature = "images"))]
mod tests {
    use super::*;
    use http_body_util::BodyExt;
    use std::sync::atomic::{AtomicU64, Ordering};
    use tower::ServiceExt;

    static TEST_SEQ: AtomicU64 = AtomicU64::new(1);

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(tag: &str) -> Self {
            let seq = TEST_SEQ.fetch_add(1, Ordering::Relaxed);
            let p = std::env::temp_dir().join(format!("risupost_inlay_{tag}_{}_{seq}", std::process::id()));
            let _ = std::fs::remove_dir_all(&p);
            std::fs::create_dir_all(&p).unwrap();
            Self(p)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn make_state(tag: &str) -> (TempDir, AppState) {
        let dir = TempDir::new(tag);
        let cfg = crate::config::Config::from_map(HashMap::new(), dir.0.clone());
        let state = crate::server::init_state(cfg).unwrap();
        (dir, state)
    }

    #[cfg(feature = "images")]
    fn make_compressible_png(seed: u32) -> Vec<u8> {
        use image::{ImageFormat, Rgb, RgbImage};
        use std::io::Cursor;
        let mut img = RgbImage::new(256, 256);
        for y in 0..256u32 {
            for x in 0..256u32 {
                let r = ((x.wrapping_mul(3).wrapping_add(y.wrapping_mul(5)).wrapping_add(seed)) & 0xff) as u8;
                let g = ((x.wrapping_mul(7).wrapping_add(y.wrapping_mul(2)).wrapping_add(seed * 3)) & 0xff) as u8;
                let b = ((x.wrapping_mul(x).wrapping_add(y.wrapping_mul(y)).wrapping_add(seed * 5)) & 0xff) as u8;
                img.put_pixel(x, y, Rgb([r, g, b]));
            }
        }
        let mut out = Cursor::new(Vec::new());
        img.write_to(&mut out, ImageFormat::Png).unwrap();
        out.into_inner()
    }

    fn parse_sse_events(chunks: &[Bytes]) -> Vec<serde_json::Value> {
        let mut text = String::new();
        for c in chunks {
            text.push_str(&String::from_utf8_lossy(c));
        }
        text.lines()
            .filter_map(|line| line.strip_prefix("data: "))
            .map(|json| serde_json::from_str(json).unwrap())
            .collect()
    }

    #[cfg(feature = "images")]
    #[tokio::test]
    async fn inlay_compress_423_sends_error_without_done_and_preserves_file() {
        let (_dir, state) = make_state("sse_423");
        let store = store_of(&state);
        let png = make_compressible_png(7);
        let sc = Sidecar { ext: "png".into(), name: "pic1".into(), kind: "image".into(), height: Some(256.0), width: Some(256.0) };
        store.write("pic1", "png", &png, &sc).unwrap();

        // Session becomes deactivated before SSE loop writes.
        state.session_lock.register("sess-old", false);
        state.session_lock.revoke_all();
        let mut headers = HeaderMap::new();
        headers.insert("x-session-id", HeaderValue::from_static("sess-old"));

        let (tx, mut rx) = tokio::sync::mpsc::channel::<Bytes>(16);
        run_inlay_compress_sse(state.clone(), headers, store.clone(), state.kv.clone(), 75.0, tx).await;

        let mut chunks = Vec::new();
        while let Some(b) = rx.recv().await {
            chunks.push(b);
        }
        let events = parse_sse_events(&chunks);
        assert_eq!(events.len(), 1, "expected only error event, got {events:?}");
        assert_eq!(events[0]["type"], "error");
        assert_eq!(events[0]["message"], "Session deactivated");
        assert!(!events.iter().any(|e| e["type"] == "done"), "must never emit done after 423 error");

        // Original PNG file and sidecar must be untouched.
        assert_eq!(store.read("pic1").unwrap().unwrap().ext, "png");
        assert!(state.session_lock.is_idle());
    }

    #[cfg(feature = "images")]
    #[tokio::test]
    async fn inlay_compress_account_import_423_sends_error_without_done() {
        let (_dir, state) = make_state("sse_import_423");
        let store = store_of(&state);
        let png = make_compressible_png(9);
        let sc = Sidecar { ext: "png".into(), name: "pic2".into(), kind: "image".into(), height: Some(256.0), width: Some(256.0) };
        store.write("pic2", "png", &png, &sc).unwrap();

        state.account_import_blocking.store(true, Ordering::SeqCst);
        let (tx, mut rx) = tokio::sync::mpsc::channel::<Bytes>(16);
        run_inlay_compress_sse(state.clone(), HeaderMap::new(), store.clone(), state.kv.clone(), 75.0, tx).await;

        let mut chunks = Vec::new();
        while let Some(b) = rx.recv().await {
            chunks.push(b);
        }
        let events = parse_sse_events(&chunks);
        assert_eq!(events.len(), 1, "expected only error event, got {events:?}");
        assert_eq!(events[0]["type"], "error");
        assert_eq!(events[0]["message"], "A RisuAI account import is in progress");
        assert!(!events.iter().any(|e| e["type"] == "done"));
        assert_eq!(store.read("pic2").unwrap().unwrap().ext, "png");
    }

    #[cfg(feature = "images")]
    #[test]
    fn commit_compressed_inlay_skips_concurrent_delete_and_modify() {
        let (_dir, state) = make_state("inlay_race");
        let store = store_of(&state);
        let png = make_compressible_png(11);
        let sc = Sidecar { ext: "png".into(), name: "race".into(), kind: "image".into(), height: Some(256.0), width: Some(256.0) };
        store.write("race", "png", &png, &sc).unwrap();
        let entry = store.list().unwrap().into_iter().find(|e| e.id == "race").unwrap();
        let md = std::fs::metadata(&entry.path).unwrap();
        let webp = thumbs::reencode_webp(&png, 75.0).unwrap();
        assert!(webp.len() < png.len());

        // Case 1: concurrent overwrite (different size) must not be clobbered.
        let newer = make_compressible_png(99);
        let mut newer_extended = newer.clone();
        newer_extended.extend_from_slice(&[0u8; 32]);
        std::fs::write(&entry.path, &newer_extended).unwrap();
        let res = commit_compressed_inlay(&store, &state.kv, &entry, &webp, md.len(), Sha256::digest(&png).into()).unwrap();
        assert!(res.is_none(), "concurrently modified inlay must be skipped");
        assert_eq!(std::fs::read(&entry.path).unwrap(), newer_extended);

        // Simulate a same-size overwrite in the same filesystem timestamp tick.
        let mut same_size = png.clone();
        same_size[7] ^= 1;
        std::fs::write(&entry.path, &same_size).unwrap();
        let res = commit_compressed_inlay(&store, &state.kv, &entry, &webp, md.len(), Sha256::digest(&png).into()).unwrap();
        assert!(res.is_none());
        assert_eq!(std::fs::read(&entry.path).unwrap(), same_size);

        // Case 2: concurrent deletion must not resurrect the inlay.
        store.delete("race").unwrap();
        let res = commit_compressed_inlay(&store, &state.kv, &entry, &webp, md.len(), Sha256::digest(&png).into()).unwrap();
        assert!(res.is_none(), "concurrently deleted inlay must not be resurrected");
        assert!(store.resolve("race").is_none());

        // Case 3: unchanged file commits cleanly and bumps InlayStore generation.
        store.write("race", "png", &png, &sc).unwrap();
        let entry2 = store.list().unwrap().into_iter().find(|e| e.id == "race").unwrap();
        let md2 = std::fs::metadata(&entry2.path).unwrap();
        let conflict = store.file_path("race", "webp").unwrap();
        std::fs::write(&conflict, b"other").unwrap();
        assert!(!store.publish_compressed(&entry2, &webp, &sc).unwrap());
        assert_eq!(std::fs::read(&conflict).unwrap(), b"other");
        assert_eq!(std::fs::read(&entry2.path).unwrap(), png);
        std::fs::remove_file(&conflict).unwrap();

        // Force sidecar publication to fail after WebP creation.
        let side = store.sidecar_path("race").unwrap();
        std::fs::remove_file(&side).unwrap();
        std::fs::create_dir(&side).unwrap();
        assert!(store.publish_compressed(&entry2, &webp, &sc).is_err());
        assert_eq!(std::fs::read(&entry2.path).unwrap(), png);
        assert!(!conflict.exists());
        std::fs::remove_dir(side).unwrap();
        store.write_sidecar("race", &sc).unwrap();

        let gen_before = InlayStore::generation();
        let saved = commit_compressed_inlay(&store, &state.kv, &entry2, &webp, md2.len(), Sha256::digest(&png).into()).unwrap();
        assert!(saved.unwrap_or(0.0) > 0.0);
        assert!(InlayStore::generation() > gen_before);
        assert_eq!(store.read("race").unwrap().unwrap().ext, "webp");
    }

    #[cfg(feature = "images")]
    #[tokio::test]
    async fn inlay_compress_route_rejects_stale_session_and_completes_active_session() {
        let (_dir, state) = make_state("route_inlay");
        let app = router(&state).with_state(state.clone());
        let cookie = format!("risu-session={}", state.auth.new_session());
        let store = store_of(&state);
        let png = make_compressible_png(15);
        let sc = Sidecar { ext: "png".into(), name: "ok1".into(), kind: "image".into(), height: Some(256.0), width: Some(256.0) };
        store.write("ok1", "png", &png, &sc).unwrap();

        // Stale session fails at entry with HTTP 423.
        state.session_lock.register("stale", false);
        state.session_lock.revoke_all();
        let req_423 = Request::builder()
            .method("POST")
            .uri("/api/inlays/compress")
            .header(header::COOKIE, &cookie)
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-session-id", "stale")
            .body(Body::from(r#"{"quality":75}"#))
            .unwrap();
        let resp_423 = app.clone().oneshot(req_423).await.unwrap();
        assert_eq!(resp_423.status(), StatusCode::LOCKED);

        // Active session succeeds with progress + done and converts PNG -> WebP.
        assert!(state.session_lock.claim("fresh"));
        let req_ok = Request::builder()
            .method("POST")
            .uri("/api/inlays/compress")
            .header(header::COOKIE, &cookie)
            .header(header::CONTENT_TYPE, "application/json")
            .header("x-session-id", "fresh")
            .header("x-user-active", "1")
            .body(Body::from(r#"{"quality":75}"#))
            .unwrap();
        let resp_ok = app.oneshot(req_ok).await.unwrap();
        assert_eq!(resp_ok.status(), StatusCode::OK);
        let body = resp_ok.into_body().collect().await.unwrap().to_bytes();
        let events = parse_sse_events(&[body]);
        assert!(events.iter().any(|e| e["type"] == "progress"));
        assert!(events.iter().any(|e| e["type"] == "done" && e["compressed"] == 1.0));
        assert!(!events.iter().any(|e| e["type"] == "error"));
        assert_eq!(store.read("ok1").unwrap().unwrap().ext, "webp");
        assert!(state.session_lock.is_idle());
    }
}
