//! 0.8.0 W4: card / module containers unpacked and packed on the server
//! (`card_container.rs` has the formats). New routes only; nothing existing
//! changes. The web UI (`src/ts/process/containerServer.ts`) probes
//! `/api/containers/capabilities` and falls back to its own code when the
//! routes are missing (older server, `RISUPOST_CONTAINERS=0`) or fail.
//!
//! Import:  POST /api/containers/import?kind=charx|png|risum[&mode=stream|buffer]
//!          body = the file (content-type application/x-risupost-container),
//!          JWT + active session. Answers JSON, or NDJSON (heartbeat lines, then
//!          the answer with its `status`) when the request accepts
//!          application/x-ndjson — so a long unpack never sits silent.
//! Export:  POST /api/containers/export/start {kind: zip|png|risum, name}
//!          POST /api/containers/export/{id}/part?op=..   (body = bytes, or src=asset&asset=<key>)
//!          POST /api/containers/export/{id}/finish
//!          GET  /api/containers/export/{id}/file          (session cookie or JWT; deleted once sent)
//!          DELETE /api/containers/export/{id}
//! Other:   POST /api/containers/asset-info {keys}         sizes + getImageType of stored assets
//!
//! Writes: the session is checked when an import starts (account-import lock,
//! active session) without holding the write lock; each batch of asset rows
//! then takes it for just that kv write — the same shape as the page path's
//! one short /api/write per asset — so a long upload never trips
//! `POCKETRISU_SESSION_WRITE_MAX_MS` or blocks another device's hand-over.
//!
//! At most `RISUPOST_CONTAINER_CONCURRENCY` (default 2) imports / export steps
//! run at once per data folder. Temp files live in `<data dir>/containers-tmp/`
//! (emptied at start-up) and go when the request ends (import), after the
//! download (export), or after 30 minutes.

use crate::lock::LockExt;
use crate::card_container::{self as cc, AssetSink, ImportError, Limits, PngMode, RisumParse, Source};
use crate::express::{self, Resp};
use crate::state::{header_str, parse_session_cookie, ActiveOpts, AppState};
use axum::body::Body;
use axum::extract::{Path, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, Response};
use axum::routing::{delete, get, post};
use axum::Router;
use base64::Engine;
use bytes::Bytes;
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path as FsPath, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

const API_VERSION: u32 = 1;
const TMP_TTL: Duration = Duration::from_secs(30 * 60);
/// Free space kept when receiving (upload / export parts).
const DISK_MARGIN: u64 = 64 << 20;
const HEARTBEAT: Duration = Duration::from_secs(5);

fn env_flag_off(s: &AppState, k: &str) -> bool {
    s.cfg.env.get(k).map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "0" | "off" | "false" | "no")).unwrap_or(false)
}

fn env_u64(s: &AppState, k: &str, d: u64) -> u64 {
    s.cfg.env.get(k).and_then(|v| v.trim().parse::<u64>().ok()).unwrap_or(d)
}

fn limits(s: &AppState) -> Limits {
    let d = Limits::default();
    Limits {
        max_inflated_total: env_u64(s, "RISUPOST_CONTAINER_MAX_INFLATED_BYTES", d.max_inflated_total),
        max_entries: env_u64(s, "RISUPOST_CONTAINER_MAX_ENTRIES", d.max_entries as u64) as usize,
        max_single_value: env_u64(s, "RISUPOST_CONTAINER_MAX_VALUE_BYTES", d.max_single_value),
    }
}

/// One upload, and one export file, at most this big.
fn max_file(s: &AppState) -> u64 {
    env_u64(s, "RISUPOST_CONTAINER_MAX_UPLOAD_BYTES", 8 << 30)
}

pub fn router(state: &AppState) -> Router<AppState> {
    if env_flag_off(state, "RISUPOST_CONTAINERS") {
        return Router::new();
    }
    // Snapshot the old, randomly named paths before serving requests. Listing
    // the directory from the worker could delete a newly started upload/export.
    let stale: Vec<_> = std::fs::read_dir(tmp_dir(state))
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .collect();
    if !stale.is_empty() {
        let remove_stale = move || {
            for path in stale {
                let _ = std::fs::remove_file(path);
            }
        };
        if let Ok(rt) = tokio::runtime::Handle::try_current() {
            rt.spawn_blocking(remove_stale);
        } else {
            remove_stale();
        }
    }
    Router::new()
        .route("/api/containers/capabilities", get(capabilities))
        .route("/api/containers/import", post(import))
        .route("/api/containers/asset-info", post(asset_info))
        .route("/api/containers/export/start", post(export_start))
        .route("/api/containers/export/{id}/part", post(export_part))
        .route("/api/containers/export/{id}/finish", post(export_finish))
        .route("/api/containers/export/{id}/file", get(export_file))
        .route("/api/containers/export/{id}", delete(export_abort))
}

fn err(status: u16, code: &str, msg: impl Into<String>) -> Resp {
    express::json(status, &json!({"ok": false, "error": msg.into(), "code": code}))
}

/// The page runs its own code on the original file (same result as before).
fn fallback_value(reason: &str, code: &str) -> Value {
    json!({"ok": false, "fallback": true, "reason": reason, "code": code})
}

fn tmp_dir(s: &AppState) -> PathBuf {
    s.cfg.data_dir.join("containers-tmp")
}

fn rand_id() -> String {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).expect("os random");
    hex::encode(b)
}

/// Deletes the file when dropped (request ended, failed or was cancelled).
struct TempFile(PathBuf);
impl Drop for TempFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

/// Removes temp files older than [`TMP_TTL`] and forgets their export sessions.
fn sweep(dir: &FsPath) {
    if let Ok(rd) = std::fs::read_dir(dir) {
        for e in rd.flatten() {
            let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).map(|d| d > TMP_TTL).unwrap_or(false);
            if old {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    let mut m = sessions().lock_or_recover();
    m.retain(|id, e| {
        let keep = e.created.elapsed() <= TMP_TTL;
        if !keep {
            log::warn!("[Containers] export {id} expired before it was downloaded");
        }
        keep
    });
}

// ── concurrency gate (per data folder) ───────────────────────────────────

struct Gate {
    sem: Arc<tokio::sync::Semaphore>,
    active: AtomicUsize,
    peak: AtomicUsize,
}

fn gate(s: &AppState) -> Arc<Gate> {
    static G: OnceLock<Mutex<HashMap<PathBuf, Arc<Gate>>>> = OnceLock::new();
    let n = env_u64(s, "RISUPOST_CONTAINER_CONCURRENCY", 2).clamp(1, 16) as usize;
    G.get_or_init(|| Mutex::new(HashMap::new()))
        .lock_or_recover()
        .entry(s.cfg.data_dir.clone())
        .or_insert_with(|| Arc::new(Gate { sem: Arc::new(tokio::sync::Semaphore::new(n)), active: AtomicUsize::new(0), peak: AtomicUsize::new(0) }))
        .clone()
}

struct Pass {
    _p: tokio::sync::OwnedSemaphorePermit,
    g: Arc<Gate>,
}
impl Drop for Pass {
    fn drop(&mut self) {
        self.g.active.fetch_sub(1, Ordering::SeqCst);
    }
}

async fn enter(s: &AppState) -> Pass {
    let g = gate(s);
    let p = g.sem.clone().acquire_owned().await.expect("gate never closes");
    let now = g.active.fetch_add(1, Ordering::SeqCst) + 1;
    g.peak.fetch_max(now, Ordering::SeqCst);
    Pass { _p: p, g }
}

async fn capabilities(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let g = gate(&s);
    express::ok_json(json!({
        "version": API_VERSION,
        "import": ["charx", "png", "risum"],
        "export": ["zip", "png", "risum"],
        "maxAssetBytes": cc::MAX_ASSET_SIZE_BYTES,
        "concurrency": g.sem.available_permits() + g.active.load(Ordering::SeqCst),
        "peakActive": g.peak.load(Ordering::SeqCst),
    }))
}

// ── JSON answers with large base64 fields written straight into the output ─

enum F {
    J(Value),
    B64(Option<Vec<u8>>),
    /// already-serialised JSON
    Raw(String),
}

fn obj(fields: Vec<(&str, F)>) -> String {
    let mut out = String::from("{");
    for (i, (k, v)) in fields.into_iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        out.push_str(&serde_json::to_string(k).unwrap());
        out.push(':');
        match v {
            F::J(v) => out.push_str(&serde_json::to_string(&v).unwrap()),
            F::B64(None) => out.push_str("null"),
            F::B64(Some(b)) => {
                out.push('"');
                base64::engine::general_purpose::STANDARD.encode_string(&b, &mut out);
                out.push('"');
            }
            F::Raw(s) => out.push_str(&s),
        }
    }
    out.push('}');
    out
}

// ── asset sink: saveAsset(data) through the storage queue ────────────────

#[derive(Debug)]
enum SinkError {
    /// the session lost the write lock (or an account import began): 423
    Locked(String),
    Storage(String),
}

struct KvSink {
    s: AppState,
    headers: HeaderMap,
    written: HashSet<String>,
    saved: usize,
    store_time: Duration,
    /// rows not written yet: committed together, each batch under the write lock
    pending: Vec<(String, Vec<u8>)>,
    pending_bytes: usize,
    failed: Option<SinkError>,
}

/// Counts a card import thread in `import_threads` (shutdown waits for it).
struct ImportThread(AppState);
impl ImportThread {
    fn new(s: &AppState) -> Self {
        s.import_threads.fetch_add(1, Ordering::SeqCst);
        ImportThread(s.clone())
    }
}
impl Drop for ImportThread {
    fn drop(&mut self) {
        self.0.import_threads.fetch_sub(1, Ordering::SeqCst);
    }
}

// small: a phone server should not hold much (per-asset transactions cost about the same)
const SINK_BATCH_BYTES: usize = 16 << 20;

impl KvSink {
    fn flush(&mut self) -> Result<(), String> {
        if self.pending.is_empty() {
            return Ok(());
        }
        let t = Instant::now();
        let rows = std::mem::take(&mut self.pending);
        self.pending_bytes = 0;
        let stopped = |me: &mut Self| {
            me.failed = Some(SinkError::Storage("the server is stopping".into()));
            Err("the server is stopping".to_string())
        };
        if self.s.stopping.load(Ordering::SeqCst) {
            return stopped(self);
        }
        // the write lock for this batch only (like one /api/write), then the storage queue
        let guard = match self.s.check_active_session(&self.headers, ActiveOpts::default()) {
            Ok(g) => g,
            Err(_) => {
                self.failed = Some(SinkError::Locked("Session deactivated".into()));
                return Err("Session deactivated".into());
            }
        };
        let r = {
            let _q = self.s.storage_queue.blocking_lock();
            // checked under the queue: the final flush takes it after setting this
            if self.s.stopping.load(Ordering::SeqCst) {
                drop(_q);
                drop(guard);
                return stopped(self);
            }
            self.s.kv.set_many(&rows)
        };
        drop(guard);
        if let Err(e) = r {
            self.failed = Some(SinkError::Storage(e.to_string()));
            return Err(e.to_string());
        }
        self.saved += rows.len();
        self.store_time += t.elapsed();
        Ok(())
    }
}

impl AssetSink for KvSink {
    fn save(&mut self, data: Vec<u8>) -> Result<String, String> {
        let key = cc::asset_key(&data);
        if self.written.insert(key.clone()) {
            self.pending_bytes += data.len();
            self.pending.push((key.clone(), data));
            if self.pending_bytes >= SINK_BATCH_BYTES {
                self.flush()?;
            }
        }
        Ok(key)
    }
}

// ── import ───────────────────────────────────────────────────────────────

#[derive(Clone, Copy, PartialEq)]
enum ImportKind {
    Charx,
    Png,
    Risum,
}

fn module_json(bytes: Vec<u8>, sink: &mut KvSink, lim: &Limits) -> Result<String, ImportError> {
    Ok(match cc::parse_risum(&mut cc::SliceSource(&bytes), sink, lim)? {
        RisumParse::Ok { main, type_ok, assets } => obj(vec![("main", F::B64(Some(main))), ("typeOk", F::J(json!(type_ok))), ("assets", F::J(json!(assets)))]),
        RisumParse::Unusual(reason) => obj(vec![("raw", F::B64(Some(bytes))), ("reason", F::J(json!(reason)))]),
    })
}

fn assets_json(m: indexmap::IndexMap<String, String>) -> F {
    F::J(Value::Object(m.into_iter().map(|(k, v)| (k, Value::String(v))).collect()))
}

/// The answer body (JSON object text) of a successful unpack.
fn run_import(kind: ImportKind, mode: PngMode, path: &FsPath, sink: &mut KvSink, lim: &Limits) -> Result<String, ImportError> {
    let mut src = cc::FileSource::new(std::fs::File::open(path)?)?;
    let size = src.len();
    let head = |k: &str| vec![("ok", F::J(json!(true))), ("kind", F::J(json!(k))), ("size", F::J(json!(size)))];
    match kind {
        ImportKind::Charx => {
            let r = cc::import_zip(&mut src, sink, lim)?;
            let module = match r.module {
                Some(m) => F::Raw(module_json(m, sink, lim)?),
                None => F::J(Value::Null),
            };
            let mut f = head("charx");
            f.extend([("card", F::B64(r.card)), ("module", module), ("assets", assets_json(r.assets)), ("excluded", F::J(json!(r.excluded))), ("entries", F::J(json!(r.entries)))]);
            Ok(obj(f))
        }
        ImportKind::Png => {
            let r = cc::import_png(&mut src, mode, sink, lim)?;
            let mut f = head("png");
            f.extend([("chara", F::B64(r.chara)), ("ccv3", F::B64(r.ccv3)), ("image", F::B64(Some(r.image))), ("assets", assets_json(r.assets)), ("assetChunks", F::J(json!(r.asset_chunks)))]);
            Ok(obj(f))
        }
        ImportKind::Risum => match cc::parse_risum(&mut src, sink, lim)? {
            RisumParse::Ok { main, type_ok, assets } => {
                let mut f = head("risum");
                f.extend([("main", F::B64(Some(main))), ("typeOk", F::J(json!(type_ok))), ("assets", F::J(json!(assets)))]);
                Ok(obj(f))
            }
            RisumParse::Unusual(reason) => Err(ImportError::Fallback(reason)),
        },
    }
}

/// (HTTP status, JSON text) of a finished import.
#[allow(clippy::too_many_arguments)]
fn import_answer(label: &str, r: Result<String, ImportError>, sink_failed: Option<SinkError>, total: u64, saved: usize, ms: u128, upload_ms: u128, store_ms: u128) -> (u16, String) {
    if let Some(f) = sink_failed {
        return match f {
            SinkError::Locked(m) => (423, json!({"ok": false, "error": m, "code": "LOCKED"}).to_string()),
            SinkError::Storage(m) => (500, json!({"ok": false, "error": m, "code": "STORAGE"}).to_string()),
        };
    }
    match r {
        Ok(v) => {
            log::info!("[Containers] import {label}: {total} bytes, {saved} new asset rows, {ms} ms (upload {upload_ms} ms, storing {store_ms} ms)");
            (200, v)
        }
        Err(ImportError::Fallback(reason)) => {
            log::info!("[Containers] import {label}: handing back to the web UI ({reason})");
            (422, fallback_value(&reason, "FALLBACK").to_string())
        }
        Err(ImportError::Limit(m)) => {
            // over a server limit: the page path takes it (it did before 0.8.0)
            log::warn!("[Containers] import {label} over a limit, handing back to the web UI: {m}");
            (422, fallback_value(&m, "LIMIT").to_string())
        }
        Err(ImportError::Io(m)) => (500, json!({"ok": false, "error": m, "code": "IO"}).to_string()),
        Err(ImportError::Storage(m)) => (500, json!({"ok": false, "error": m, "code": "STORAGE"}).to_string()),
    }
}

/// Response statuses: 200 `{ok: true, kind, ...}`; 422 `{fallback: true, reason, code}`
/// (the page runs its own code on the original file — also when a server limit
/// is exceeded); 423 the session lost the write lock; 507 disk full; 5xx other.
async fn import(State(s): State<AppState>, Query(q): Query<HashMap<String, String>>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    // session check only (account-import lock, active session): the write lock is
    // taken per batch of asset rows, see KvSink::flush
    if let Err(r) = s.check_active_session(req.headers(), ActiveOpts { changes_data: false, ..Default::default() }) {
        return r;
    }
    let kind = match q.get("kind").map(String::as_str) {
        Some("charx") => ImportKind::Charx,
        Some("png") => ImportKind::Png,
        Some("risum") => ImportKind::Risum,
        _ => return err(400, "BAD_KIND", "kind must be charx, png or risum"),
    };
    let mode = if q.get("mode").map(String::as_str) == Some("buffer") { PngMode::Buffer } else { PngMode::Stream };
    let headers = req.headers().clone();
    let wants_ndjson = header_str(&headers, "accept").unwrap_or("").contains("application/x-ndjson");
    let max = max_file(&s);
    let declared: Option<u64> = header_str(&headers, "content-length").and_then(|v| v.trim().parse().ok());
    if declared.map(|l| l > max).unwrap_or(false) {
        return express::json(422, &fallback_value(&format!("file over the container upload limit ({max} bytes)"), "LIMIT"));
    }
    let dir = tmp_dir(&s);
    if let Err(e) = std::fs::create_dir_all(&dir) {
        return err(500, "TMP", e.to_string());
    }
    sweep(&dir);
    if let (Some(len), Some(free)) = (declared, crate::backup::disk_free(&dir)) {
        if free < len.saturating_add(DISK_MARGIN) {
            return err(507, "DISK", "not enough free disk space for the upload");
        }
    }
    let pass = enter(&s).await;
    let t0 = Instant::now();
    let path = dir.join(format!("import-{}.part", rand_id()));
    let tmp = TempFile(path.clone());

    // body -> temp file on a blocking thread (bounded channel = backpressure)
    let (tx, mut rx) = tokio::sync::mpsc::channel::<Bytes>(8);
    let wpath = path.clone();
    let writer = tokio::task::spawn_blocking(move || -> std::io::Result<()> {
        use std::io::Write;
        let mut f = std::io::BufWriter::with_capacity(1 << 20, std::fs::File::create(&wpath)?);
        while let Some(b) = rx.blocking_recv() {
            f.write_all(&b)?;
        }
        f.flush()
    });
    let mut stream = req.into_body().into_data_stream();
    let mut total: u64 = 0;
    let mut next_disk_check: u64 = 64 << 20;
    let mut upload_err: Option<Resp> = None;
    while let Some(chunk) = stream.next().await {
        let b = match chunk {
            Ok(b) => b,
            Err(e) => {
                upload_err = Some(err(400, "UPLOAD", format!("upload interrupted: {e}")));
                break;
            }
        };
        total += b.len() as u64;
        if total > max {
            upload_err = Some(express::json(422, &fallback_value(&format!("file over the container upload limit ({max} bytes)"), "LIMIT")));
            break;
        }
        // chunked uploads have no length up front: watch the disk while receiving
        if total >= next_disk_check {
            next_disk_check = total + (64 << 20);
            if crate::backup::disk_free(&dir).map(|f| f < DISK_MARGIN).unwrap_or(false) {
                upload_err = Some(err(507, "DISK", "disk full while receiving the upload"));
                break;
            }
        }
        if tx.send(b).await.is_err() {
            break;
        }
    }
    drop(tx);
    let wres = writer.await;
    if let Some(r) = upload_err {
        return r;
    }
    match wres {
        Ok(Ok(())) => {}
        Ok(Err(e)) => return err(500, "TMP", e.to_string()),
        Err(e) => return err(500, "TMP", e.to_string()),
    }
    let upload_ms = t0.elapsed().as_millis();

    let lim = limits(&s);
    let label = match kind {
        ImportKind::Charx => "charx",
        ImportKind::Png => "png",
        ImportKind::Risum => "risum",
    };
    let s2 = s.clone();
    // On a thread of its own, not the blocking pool: KvSink::flush waits for
    // the storage queue, and whoever holds the queue needs a pool thread to
    // finish — an unpack waiting on a pool thread could close that circle
    // (0.8.3). The container gate bounds how many of these run at once.
    let (work_tx, work) = tokio::sync::oneshot::channel::<(u16, String)>();
    let rt = tokio::runtime::Handle::current();
    let running = ImportThread::new(&s);
    let spawned = std::thread::Builder::new().name("container-import".into()).spawn(move || {
        let _running = running;
        let _rt = rt.enter(); // the write lock's release timer is a tokio task
        let _tmp = tmp;
        let _pass = pass;
        let mut sink = KvSink { s: s2, headers, written: HashSet::new(), saved: 0, store_time: Duration::ZERO, pending: Vec::new(), pending_bytes: 0, failed: None };
        let mut r = run_import(kind, mode, &path, &mut sink, &lim);
        // what was unpacked before an error is stored too, as the page path stored each asset as it went
        if sink.failed.is_none() && sink.flush().is_err() && r.is_ok() {
            r = Err(ImportError::Storage("asset write failed".into()));
        }
        let _ = work_tx.send(import_answer(label, r, sink.failed, total, sink.saved, t0.elapsed().as_millis(), upload_ms, sink.store_time.as_millis()));
    });
    if let Err(e) = spawned {
        return err(500, "THREAD", format!("cannot start the import: {e}"));
    }
    if !wants_ndjson {
        return match work.await {
            Ok((status, body)) => express::bytes(status, "application/json; charset=utf-8", body.into_bytes()),
            Err(e) => err(500, "PANIC", e.to_string()),
        };
    }
    // NDJSON: a heartbeat line every few seconds while unpacking, then the answer
    let (otx, orx) = tokio::sync::mpsc::channel::<Bytes>(4);
    tokio::spawn(async move {
        let mut work = work;
        let mut iv = tokio::time::interval(HEARTBEAT);
        iv.tick().await;
        let last = loop {
            tokio::select! {
                r = &mut work => break r,
                _ = iv.tick() => {
                    if otx.send(Bytes::from_static(b"{\"type\":\"heartbeat\"}\n")).await.is_err() {
                        // client gone: let the unpack finish on its own
                    }
                }
            }
        };
        let line = match last {
            Ok((status, body)) => format!("{{\"type\":\"result\",\"status\":{status},\"body\":{body}}}\n"),
            Err(e) => format!("{{\"type\":\"result\",\"status\":500,\"body\":{}}}\n", json!({"ok": false, "error": e.to_string()})),
        };
        let _ = otx.send(Bytes::from(line)).await;
    });
    let stream = futures_util::stream::unfold(orx, |mut rx| async move { rx.recv().await.map(|b| (Ok::<_, std::io::Error>(b), rx)) });
    let mut r = Response::new(Body::from_stream(stream));
    let h = r.headers_mut();
    h.insert("content-type", HeaderValue::from_static("application/x-ndjson"));
    h.insert("cache-control", HeaderValue::from_static("no-cache, no-transform"));
    h.insert("x-accel-buffering", HeaderValue::from_static("no"));
    r
}

// ── asset info ───────────────────────────────────────────────────────────

async fn asset_info(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let (parts, b) = req.into_parts();
    let body = match crate::body::parse(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let crate::body::ReqBody::Json(v) = body else { return err(400, "BAD_BODY", "JSON {keys: [...]} expected") };
    let keys: Vec<String> = v.get("keys").and_then(|k| k.as_array()).map(|a| a.iter().filter_map(|k| k.as_str().map(str::to_string)).collect()).unwrap_or_default();
    let items = s
        .kv(move |kv| -> Vec<Value> {
            keys.iter()
                .map(|k| {
                    if !k.starts_with("assets/") {
                        return json!({"key": k, "exists": false, "size": 0, "type": "Unknown"});
                    }
                    match kv.get(k) {
                        Ok(Some(v)) => json!({"key": k, "exists": true, "size": v.len(), "type": cc::image_type(&v)}),
                        _ => json!({"key": k, "exists": false, "size": 0, "type": "Unknown"}),
                    }
                })
                .collect()
        })
        .await;
    express::ok_json(json!({"items": items}))
}

// ── export sessions ──────────────────────────────────────────────────────

enum Writer {
    Zip(cc::ZipOut),
    Png { out: cc::PngOut, based: bool },
    Risum(cc::RisumOut),
}

struct Session {
    path: PathBuf,
    name: String,
    writer: Option<Writer>,
    size: Option<u64>,
    /// bytes received so far (parts), for the file size limit
    received: u64,
    created: Instant,
}

type Shared = Arc<tokio::sync::Mutex<Session>>;

fn sessions() -> &'static Mutex<HashMap<String, SessionEntry>> {
    static M: OnceLock<Mutex<HashMap<String, SessionEntry>>> = OnceLock::new();
    M.get_or_init(|| Mutex::new(HashMap::new()))
}

struct SessionEntry {
    s: Shared,
    created: Instant,
}

fn get_session(id: &str) -> Option<Shared> {
    sessions().lock_or_recover().get(id).map(|e| e.s.clone())
}

fn drop_session(id: &str) -> Option<Shared> {
    sessions().lock_or_recover().remove(id).map(|e| e.s)
}

async fn export_start(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let (parts, b) = req.into_parts();
    let body = match crate::body::parse(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let crate::body::ReqBody::Json(v) = body else { return err(400, "BAD_BODY", "JSON {kind, name} expected") };
    let kind = v.get("kind").and_then(|k| k.as_str()).unwrap_or("").to_string();
    let name = v.get("name").and_then(|k| k.as_str()).unwrap_or("export").to_string();
    let dir = tmp_dir(&s);
    if let Err(e) = std::fs::create_dir_all(&dir) {
        return err(500, "TMP", e.to_string());
    }
    sweep(&dir);
    let id = rand_id();
    let path = dir.join(format!("export-{id}.part"));
    let file = match std::fs::OpenOptions::new().read(true).write(true).create_new(true).open(&path) {
        Ok(f) => f,
        Err(e) => return err(500, "TMP", e.to_string()),
    };
    let writer = match kind.as_str() {
        "zip" => Writer::Zip(cc::ZipOut::new(file)),
        "png" => Writer::Png { out: cc::PngOut::new(file), based: false },
        "risum" => Writer::Risum(cc::RisumOut::new(file)),
        _ => {
            let _ = std::fs::remove_file(&path);
            return err(400, "BAD_KIND", "kind must be zip, png or risum");
        }
    };
    let now = Instant::now();
    let sess = Arc::new(tokio::sync::Mutex::new(Session { path, name, writer: Some(writer), size: None, received: 0, created: now }));
    sessions().lock_or_recover().insert(id.clone(), SessionEntry { s: sess, created: now });
    express::ok_json(json!({"ok": true, "id": id}))
}

async fn read_body(body: Body, max: u64) -> Result<Vec<u8>, Resp> {
    let mut stream = body.into_data_stream();
    let mut out = Vec::new();
    while let Some(c) = stream.next().await {
        let c = c.map_err(|e| err(400, "UPLOAD", e.to_string()))?;
        if out.len() as u64 + c.len() as u64 > max {
            return Err(err(413, "LIMIT", "part over the size limit"));
        }
        out.extend_from_slice(&c);
    }
    Ok(out)
}

fn io_resp(e: std::io::Error) -> Resp {
    if e.kind() == std::io::ErrorKind::InvalidInput {
        return err(400, "BAD_PART", e.to_string());
    }
    err(500, "IO", e.to_string())
}

/// `op` per kind: zip `raw` | `file` (name); png `base` | `text` (name = keyword, `enc=raw` = value as given, else base64 of the data);
/// risum `main` | `asset`. Data comes from the body, or with `src=asset` from
/// the stored asset `asset` (png/zip: must exist; risum: missing = empty, as
/// `exportModuleLegacy` writes a blank buffer for an unreadable asset).
/// Errors here make the page redo the export on its own path.
async fn export_part(State(s): State<AppState>, Path(id): Path<String>, Query(q): Query<HashMap<String, String>>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(sess) = get_session(&id) else { return err(404, "NO_SESSION", "export session not found") };
    let op = q.get("op").cloned().unwrap_or_default();
    let name = q.get("name").cloned().unwrap_or_default();
    let from_asset = q.get("src").map(String::as_str) == Some("asset");
    // png text: the value is base64(data) unless enc=raw (value = data as given)
    let raw_text = q.get("enc").map(String::as_str) == Some("raw");
    let max = limits(&s).max_single_value;
    let _pass = enter(&s).await;
    let data: Vec<u8> = if from_asset {
        let key = q.get("asset").cloned().unwrap_or_default();
        if !key.starts_with("assets/") {
            return err(400, "BAD_ASSET", "asset key must start with assets/");
        }
        let k2 = key.clone();
        match s.kv(move |kv| kv.get(&k2)).await {
            Ok(Some(v)) => v,
            Ok(None) => {
                if op == "asset" {
                    Vec::new()
                } else {
                    return err(404, "ASSET_MISSING", format!("asset {key} not found"));
                }
            }
            Err(e) => return err(500, "STORAGE", e.to_string()),
        }
    } else {
        match read_body(req.into_body(), max).await {
            Ok(v) => v,
            Err(r) => return r,
        }
    };
    let mut g = sess.lock().await;
    if g.size.is_some() {
        return err(409, "FINISHED", "export already finished");
    }
    // the finished file (≈ parts, base64 grows text by a third) stays under the limit and fits the disk
    let grow = if op == "text" && !raw_text { (data.len() as u64).div_ceil(3) * 4 } else { data.len() as u64 };
    if g.received + grow > max_file(&s) {
        return err(413, "LIMIT", "export over the size limit");
    }
    if crate::backup::disk_free(&g.path).or_else(|| crate::backup::disk_free(&tmp_dir(&s))).map(|f| f < grow + DISK_MARGIN).unwrap_or(false) {
        return err(507, "DISK", "not enough free disk space for the export");
    }
    let Some(mut w) = g.writer.take() else { return err(409, "BUSY", "export session broken") };
    let kv = s.kv.clone();
    let res = tokio::task::spawn_blocking(move || -> (Writer, std::io::Result<()>) {
        let r = match (&mut w, op.as_str()) {
            (Writer::Zip(z), "raw") => z.raw(&data),
            (Writer::Zip(z), "batch") => zip_batch(z, &data, &kv),
            (Writer::Zip(z), "file") => z.file_entry(&name, &data),
            (Writer::Png { out, based }, "base") => {
                if *based {
                    Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, "base written twice"))
                } else {
                    *based = true;
                    out.init(&data)
                }
            }
            (Writer::Png { out, based }, "text") => {
                if !*based {
                    Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, "text before base"))
                } else if raw_text {
                    out.text_begin(name.as_bytes(), data.len() as u64).and_then(|mut c| {
                        out.text_data(&mut c, &data)?;
                        out.text_end(c)
                    })
                } else {
                    out.text_base64(name.as_bytes(), &data)
                }
            }
            (Writer::Risum(r), "main") => r.main(&data),
            (Writer::Risum(r), "asset") => r.asset(&data),
            _ => Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, format!("op {op} does not fit this export"))),
        };
        (w, r)
    })
    .await;
    match res {
        Ok((w, Ok(()))) => {
            g.writer = Some(w);
            g.received += grow;
            express::ok_json(json!({"ok": true}))
        }
        Ok((w, Err(e))) if e.kind() == std::io::ErrorKind::InvalidInput && !matches!(w, Writer::Zip(_)) => {
            g.writer = Some(w);
            io_resp(e)
        }
        Ok((_, Err(e))) => {
            // the file may be half written (or the name was refused): end the session
            let path = g.path.clone();
            drop(g);
            drop_session(&id);
            let _ = std::fs::remove_file(path);
            io_resp(e)
        }
        Err(e) => err(500, "PANIC", e.to_string()),
    }
}

/// op=batch (zip): many small entries in one request, in order. Body = JSON
/// `[{name, data: base64} | {name, asset: key}]` — x_meta files and stored-asset
/// copies of a card with thousands of assets would otherwise cost one request each.
fn zip_batch(z: &mut cc::ZipOut, body: &[u8], kv: &crate::kv::Kv) -> std::io::Result<()> {
    let bad = |m: String| std::io::Error::new(std::io::ErrorKind::InvalidInput, m);
    let items: Vec<Value> = serde_json::from_slice(body).map_err(|e| bad(format!("batch: {e}")))?;
    for it in items {
        let name = it.get("name").and_then(|v| v.as_str()).ok_or_else(|| bad("batch item without name".into()))?;
        if let Some(d) = it.get("data").and_then(|v| v.as_str()) {
            let bytes = base64::engine::general_purpose::STANDARD.decode(d).map_err(|e| bad(format!("batch data: {e}")))?;
            z.file_entry(name, &bytes)?;
        } else if let Some(k) = it.get("asset").and_then(|v| v.as_str()) {
            if !k.starts_with("assets/") {
                return Err(bad(format!("asset key {k:?}")));
            }
            match kv.get(k) {
                Ok(Some(v)) => z.file_entry(name, &v)?,
                Ok(None) => return Err(bad(format!("asset {k} not found"))),
                Err(e) => return Err(std::io::Error::other(e.to_string())),
            }
        } else {
            return Err(bad("batch item without data or asset".into()));
        }
    }
    Ok(())
}

async fn export_finish(State(s): State<AppState>, Path(id): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(sess) = get_session(&id) else { return err(404, "NO_SESSION", "export session not found") };
    let _pass = enter(&s).await;
    let mut g = sess.lock().await;
    if let Some(size) = g.size {
        return express::ok_json(json!({"ok": true, "size": size, "url": format!("/api/containers/export/{id}/file")}));
    }
    let Some(w) = g.writer.take() else { return err(409, "BUSY", "export session broken") };
    let res = tokio::task::spawn_blocking(move || match w {
        Writer::Zip(z) => z.finish(),
        Writer::Png { out, based } => {
            if based {
                out.finish()
            } else {
                Err(std::io::Error::other("no base image"))
            }
        }
        Writer::Risum(r) => r.finish(),
    })
    .await;
    match res {
        Ok(Ok(size)) => {
            g.size = Some(size);
            log::info!("[Containers] export ready: {size} bytes ({} ms)", g.created.elapsed().as_millis());
            express::ok_json(json!({"ok": true, "size": size, "url": format!("/api/containers/export/{id}/file")}))
        }
        Ok(Err(e)) => {
            let path = g.path.clone();
            drop(g);
            drop_session(&id);
            let _ = std::fs::remove_file(path);
            io_resp(e)
        }
        Err(e) => err(500, "PANIC", e.to_string()),
    }
}

/// `filename="<ascii>"; filename*=UTF-8''<percent-encoded>`.
fn content_disposition(name: &str) -> String {
    let ascii: String = name.chars().map(|c| if c.is_ascii() && !c.is_ascii_control() && c != '"' && c != '\\' { c } else { '_' }).collect();
    let mut enc = String::new();
    for b in name.as_bytes() {
        let c = *b as char;
        if c.is_ascii_alphanumeric() || "-._~".contains(c) {
            enc.push(c);
        } else {
            enc.push_str(&format!("%{b:02X}"));
        }
    }
    format!("attachment; filename=\"{ascii}\"; filename*=UTF-8''{enc}")
}

fn download_auth(s: &AppState, h: &HeaderMap) -> Result<(), Resp> {
    if s.auth.session_valid(parse_session_cookie(h).as_deref()) {
        return Ok(());
    }
    s.check_auth(h)
}

async fn export_file(State(s): State<AppState>, Path(id): Path<String>, Query(q): Query<HashMap<String, String>>, req: Request) -> Resp {
    if let Err(r) = download_auth(&s, req.headers()) {
        return r;
    }
    let Some(sess) = get_session(&id) else { return err(404, "NO_SESSION", "export not found (already downloaded?)") };
    let (path, size, name) = {
        let g = sess.lock().await;
        let Some(size) = g.size else { return err(409, "NOT_FINISHED", "export not finished") };
        (g.path.clone(), size, q.get("name").cloned().unwrap_or_else(|| g.name.clone()))
    };
    let file = match tokio::fs::File::open(&path).await {
        Ok(f) => f,
        Err(e) => return err(404, "GONE", e.to_string()),
    };
    // Read in pieces; schedule delayed cleanup in Drop so even client-aborted
    // downloads never leak `export-*.part` files on disk, while still keeping
    // the finished export alive briefly (120s) for Android WebView DownloadListener
    // + SAF header-inspection + follow-up GET.
    struct St {
        f: tokio::fs::File,
        left: u64,
        path: PathBuf,
        id: String,
        cleanup_scheduled: bool,
    }
    impl St {
        fn schedule_cleanup(&mut self) {
            if self.cleanup_scheduled {
                return;
            }
            self.cleanup_scheduled = true;
            let path = self.path.clone();
            let id = self.id.clone();
            tokio::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(120)).await;
                if drop_session(&id).is_some() {
                    let _ = tokio::fs::remove_file(&path).await;
                }
            });
        }
    }
    impl Drop for St {
        fn drop(&mut self) {
            self.schedule_cleanup();
        }
    }
    let st = St { f: file, left: size, path, id, cleanup_scheduled: false };
    let stream = futures_util::stream::unfold(Some(st), |st| async move {
        use tokio::io::AsyncReadExt;
        let mut st = st?;
        if st.left == 0 {
            st.schedule_cleanup();
            return None;
        }
        let mut buf = vec![0u8; (256 * 1024).min(st.left as usize)];
        match st.f.read(&mut buf).await {
            Ok(0) => Some((Err(std::io::Error::other("export file shorter than expected")), None)),
            Ok(n) => {
                buf.truncate(n);
                st.left -= n as u64;
                Some((Ok(Bytes::from(buf)), Some(st)))
            }
            Err(e) => Some((Err(e), None)),
        }
    });
    let mut r = Response::new(Body::from_stream(stream));
    let h = r.headers_mut();
    h.insert("content-type", HeaderValue::from_static("application/octet-stream"));
    h.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    if let Ok(v) = HeaderValue::from_str(&content_disposition(&name)) {
        h.insert("content-disposition", v);
    }
    h.insert("content-length", HeaderValue::from(size));
    h.insert("cache-control", HeaderValue::from_static("no-store"));
    r
}

async fn export_abort(State(s): State<AppState>, Path(id): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    if let Some(sess) = drop_session(&id) {
        let g = sess.lock().await;
        let _ = std::fs::remove_file(&g.path);
    }
    express::ok_json(json!({"ok": true}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn disposition_is_safe() {
        let d = content_disposition("캐릭터 \"x\".charx");
        assert!(d.starts_with("attachment; filename=\"___ _x_.charx\"; filename*=UTF-8''"));
        assert!(d.contains("%EC%BA%90"));
        assert!(!d.contains('\n'));
    }

    #[test]
    fn obj_writes_base64_fields() {
        let s = obj(vec![("a", F::J(json!(1))), ("b", F::B64(Some(b"hi".to_vec()))), ("c", F::B64(None)), ("d", F::Raw("{\"x\":2}".into()))]);
        let v: Value = serde_json::from_str(&s).unwrap();
        assert_eq!(v, json!({"a": 1, "b": "aGk=", "c": null, "d": {"x": 2}}));
    }
}
