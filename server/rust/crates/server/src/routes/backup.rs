//! 백업·스냅샷·복원 묶음 routes: /api/backup/*, /api/db/snapshots*,
//! /api/migrate/save-folder/* (server.cjs 5530-6360, 6745-7030, 8644-8895).

use crate::lock::LockExt;
use crate::backup::{self, ExportPlan, FrameParser, ImportResult, Importer};
use crate::body::{self, JsBody};
use crate::express::{self, Resp};
use crate::jsobj;
use crate::kv::DB_BLOB_KEY;
use crate::snapshots;
use crate::state::{header_str, parse_session_cookie, ActiveOpts, AppState};
use crate::value::Value;
use axum::body::Body;
use axum::extract::{Path, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue, Response};
use bytes::Bytes;
use http_body_util::BodyExt;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::mpsc;

fn now_ms() -> i64 {
    crate::auth::now_ms()
}

fn err500(e: impl std::fmt::Display) -> Resp {
    express::error(500, e.to_string())
}

/// checkBackupDownloadAuth: session cookie, else the JWT.
fn download_auth(s: &AppState, h: &HeaderMap) -> Result<(), Resp> {
    if s.auth.session_valid(parse_session_cookie(h).as_deref()) {
        return Ok(());
    }
    s.check_auth(h)
}

/// `backupsDir` (server backup folder).
pub fn backups_dir(s: &AppState) -> PathBuf {
    s.backups_dir.lock_or_recover().clone()
}

/// `BACKUP_FILENAME_REGEX` = `/^risu-backup-\d+\.bin$/`.
pub fn is_backup_filename(n: &str) -> bool {
    n.strip_prefix("risu-backup-").and_then(|r| r.strip_suffix(".bin")).map(|d| !d.is_empty() && d.bytes().all(|b| b.is_ascii_digit())).unwrap_or(false)
}

/// Boot sweep of `risu-backup-<ts>.bin.tmp` older than an hour.
pub fn sweep_stale_tmp(dir: &std::path::Path) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let n = e.file_name().to_string_lossy().into_owned();
        let Some(base) = n.strip_suffix(".tmp") else { continue };
        if !is_backup_filename(base) {
            continue;
        }
        let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).map(|d| d >= Duration::from_secs(3600)).unwrap_or(false);
        if old && std::fs::remove_file(e.path()).is_ok() {
            log::info!("[Server Backup] Removed stale temp file: {n}");
        }
    }
}

/// NDJSON streaming response fed by a channel.
fn ndjson(rx: mpsc::Receiver<Bytes>, extra: &[(&'static str, &'static str)]) -> Resp {
    let stream = futures_util::stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|b| (Ok::<_, std::io::Error>(b), rx)) });
    let mut r = Response::new(Body::from_stream(stream));
    r.headers_mut().insert("content-type", HeaderValue::from_static("application/x-ndjson"));
    for (k, v) in extra {
        r.headers_mut().insert(*k, HeaderValue::from_static(v));
    }
    r
}

fn line(v: &Value) -> Bytes {
    let mut b = crate::jsjson::to_vec(v);
    b.push(b'\n');
    Bytes::from(b)
}

fn env_u64(s: &AppState, k: &str) -> Option<u64> {
    s.cfg.env.get(k).and_then(|v| v.trim().parse::<f64>().ok()).filter(|v| v.is_finite() && *v >= 0.0).map(|v| v as u64)
}

fn max_import_bytes(s: &AppState) -> u64 {
    env_u64(s, "RISU_BACKUP_IMPORT_MAX_BYTES").unwrap_or(0)
}

fn disk_ok(s: &AppState, required: u64) -> (bool, i64) {
    match backup::disk_free(&s.cfg.save_dir()) {
        Some(free) => (free >= required, free as i64),
        None => (true, -1),
    }
}

// ── export ───────────────────────────────────────────────────────────────

async fn build_plan(s: &AppState, upstream: bool, settings: bool, module_assets: bool) -> Result<Option<ExportPlan>, String> {
    let save = s.cfg.save_dir();
    s.with_db(move |ctx, st| -> Result<Option<ExportPlan>, String> {
        ctx.flush_pending(st).map_err(|e| e.message)?;
        let (db, keep) = if settings {
            match backup::settings_plan(&*ctx.doc, module_assets)? {
                None => return Ok(None),
                Some(p) => (Some(p.db_value), Some(p.keep)),
            }
        } else {
            (backup::full_export_db_value(ctx, st)?, None)
        };
        let entries = backup::export_entries(&ctx.kv, &save, settings || upstream, keep.as_ref(), !settings)?;
        Ok(Some(ExportPlan { entries, db }))
    })
    .await
}

/// Frames of `plan` streamed from a blocking producer (one value in memory at a time).
fn stream_plan(s: &AppState, plan: ExportPlan) -> mpsc::Receiver<Bytes> {
    let (tx, rx) = mpsc::channel::<Bytes>(4);
    let kv = s.kv.clone();
    tokio::task::spawn_blocking(move || {
        for e in &plan.entries {
            let Some(v) = backup::read_entry(&kv, e) else { continue };
            if tx.blocking_send(Bytes::from(backup::entry_header(&e.name, v.len()))).is_err() || tx.blocking_send(v).is_err() {
                return;
            }
        }
        if let Some(db) = plan.db.filter(|d| !d.is_empty()) {
            let _ = tx.blocking_send(Bytes::from(backup::entry_header("database.risudat", db.len())));
            let _ = tx.blocking_send(db);
        }
    });
    rx
}

pub async fn settings_estimate(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let r = s
        .with_db(|ctx, st| -> Result<Option<Value>, String> {
            ctx.flush_pending(st).map_err(|e| e.message)?;
            Ok(backup::settings_plan(&*ctx.doc, true)?.map(|p| p.breakdown))
        })
        .await;
    match r {
        Ok(Some(b)) => express::json_value(200, &b),
        Ok(None) => express::json(500, &serde_json::json!({"error": "database.bin missing"})),
        Err(e) => err500(e),
    }
}

pub async fn export(State(s): State<AppState>, Query(q): Query<HashMap<String, String>>, req: Request) -> Resp {
    if let Err(r) = download_auth(&s, req.headers()) {
        return r;
    }
    let upstream = q.get("target").map(|t| t == "upstream").unwrap_or(false);
    let settings = q.get("mode").map(|m| m == "settings").unwrap_or(false);
    let module_assets = q.get("moduleAssets").map(|m| m != "0").unwrap_or(true);
    let plan = match build_plan(&s, upstream, settings, module_assets).await {
        Ok(Some(p)) => p,
        Ok(None) if settings => return express::json(500, &serde_json::json!({"error": "database.bin missing"})),
        Ok(None) => ExportPlan { entries: backup::export_entries(&s.kv, &s.cfg.save_dir(), upstream, None, true).unwrap_or_default(), db: None },
        Err(e) => return err500(e),
    };
    let total = plan.total_bytes();
    let count = plan.entries.len();
    let base = if settings { "risu-settings" } else { "risu-backup" };
    let suffix = if !settings && upstream { "-upstream" } else { "" };
    let rx = stream_plan(&s, plan);
    let stream = futures_util::stream::unfold(rx, |mut rx| async move { rx.recv().await.map(|b| (Ok::<_, std::io::Error>(b), rx)) });
    let mut r = Response::new(Body::from_stream(stream));
    let h = r.headers_mut();
    h.insert("content-type", HeaderValue::from_static("application/octet-stream"));
    h.insert("content-disposition", HeaderValue::from_str(&format!("attachment; filename=\"{base}-{}{suffix}.bin\"", now_ms())).unwrap());
    h.insert("content-length", HeaderValue::from(total));
    h.insert("x-risu-backup-assets", HeaderValue::from(count));
    r
}

// ── import ───────────────────────────────────────────────────────────────

enum Msg {
    Entry(String, Bytes),
    End { incomplete: bool, bytes: u64 },
}

/// Runs the import engine on a blocking thread holding the storage queue.
/// Returns the sender for entries and the join handle with the result.
async fn spawn_importer(s: &AppState) -> (mpsc::Sender<Msg>, tokio::task::JoinHandle<Result<ImportResult, backup::ImportError>>) {
    let (tx, mut rx) = mpsc::channel::<Msg>(16);
    let guard = s.storage_queue.clone().lock_owned().await;
    let ctx = s.db.clone();
    let save = s.cfg.save_dir();
    let handle = tokio::task::spawn_blocking(move || {
        let mut st = guard;
        if let Err(e) = ctx.flush_pending(&mut st) {
            return Err(backup::ImportError { message: e.message, code: None });
        }
        ctx.create_backup(&mut st, true);
        let mut imp = Importer::begin(ctx.kv.clone(), ctx.doc.clone(), &save)?;
        loop {
            match rx.blocking_recv() {
                Some(Msg::Entry(n, d)) => {
                    if let Err(e) = imp.entry(n, d) {
                        imp.abort();
                        return Err(e);
                    }
                }
                Some(Msg::End { incomplete, bytes }) => {
                    imp.bytes_received = bytes;
                    let mut r = imp.finish(incomplete)?;
                    backup::after_import(&ctx, &mut st, &mut r);
                    return Ok(r);
                }
                None => {
                    imp.abort();
                    return Err(backup::ImportError { message: "Backup upload aborted".into(), code: None });
                }
            }
        }
    });
    (tx, handle)
}

fn result_json(r: &ImportResult, ndjson: bool) -> Value {
    let mut v = jsobj! {"ok" => true, "assetsRestored" => r.assets_restored as f64, "coldStorageFailed" => r.cold_storage_failed as f64, "pluginStorageColdFailed" => r.plugin_storage_cold_failed as f64};
    if ndjson {
        let mut o = jsobj! {"type" => "done"};
        for (k, x) in v.as_obj().unwrap().iter() {
            o.set(k, x.clone());
        }
        v = o;
    }
    v
}

/// Feed a byte stream into the importer. `on_progress(bytes)`.
async fn pump<S, E>(mut src: S, tx: &mpsc::Sender<Msg>, max: u64, stall: Duration, mut on_progress: impl FnMut(u64)) -> Result<(), String>
where
    S: futures_util::Stream<Item = Result<Bytes, E>> + Unpin,
    E: std::fmt::Display,
{
    use futures_util::StreamExt;
    let mut parser = FrameParser::default();
    let mut total = 0u64;
    loop {
        let next = match tokio::time::timeout(stall, src.next()).await {
            Ok(n) => n,
            Err(_) => return Err("Backup upload stalled".into()),
        };
        let Some(chunk) = next else { break };
        let chunk = chunk.map_err(|e| e.to_string())?;
        total += chunk.len() as u64;
        if max > 0 && total > max {
            return Err(format!("Backup exceeds max allowed size ({max} bytes)"));
        }
        on_progress(total);
        parser.push(&chunk);
        while let Some((n, d)) = parser.next_entry() {
            if tx.send(Msg::Entry(n, d)).await.is_err() {
                return Ok(()); // importer stopped with an error; the join reports it
            }
        }
    }
    let _ = tx.send(Msg::End { incomplete: parser.remaining() > 0, bytes: total }).await;
    Ok(())
}

/// wrapImportWithProgress (maintenance.cjs 728): every importBackupFromSource
/// call is the progress job `backup-import` (phase receive → apply).
struct ImportJob {
    job: crate::progress::Job,
    total: u64,
}
impl ImportJob {
    fn start(total: u64) -> ImportJob {
        ImportJob { job: crate::progress::start("backup-import", Some("backup-import"), total as f64, "receive"), total }
    }
    fn received(&self, received: u64) {
        let t = self.total;
        self.job.update(Some(received as f64), (t > 0).then_some(t as f64), (t > 0 && received >= t).then_some("apply"));
    }
    fn end<T, E>(&self, r: &Result<T, E>, msg: impl FnOnce(&E) -> String) {
        match r {
            Ok(_) => self.job.finish("done"),
            Err(e) => self.job.fail(&msg(e)),
        }
    }
}

/// Outcome of pump + importer as one result (the job's end).
fn import_outcome(r: Result<(), String>, res: Result<ImportResult, backup::ImportError>) -> Result<ImportResult, backup::ImportError> {
    match (r, res) {
        (Err(e), _) => Err(backup::ImportError { message: e, code: None }),
        (Ok(()), x) => x,
    }
}

fn import_err_value(e: &backup::ImportError) -> Value {
    let mut v = jsobj! {"type" => "error", "message" => e.message.as_str()};
    if let Some(c) = e.code {
        v.set("code", Value::from(c));
    }
    v
}

pub async fn import_prepare(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    if s.import_in_progress.load(Ordering::SeqCst) {
        return express::json(409, &serde_json::json!({"error": "Another import is already in progress"}));
    }
    let size = match &body {
        JsBody::Json(v) => crate::jsjson::to_number(v.get("size")),
        _ => 0.0,
    };
    let size = if size.is_nan() { 0.0 } else { size };
    let max = max_import_bytes(&s);
    if max > 0 && size > max as f64 {
        return express::json(413, &serde_json::json!({"error": format!("Backup exceeds max allowed size ({max} bytes)")}));
    }
    if size > 0.0 {
        let req_bytes = size * backup::DISK_HEADROOM as f64;
        let (ok, free) = disk_ok(&s, req_bytes as u64);
        if !ok {
            return express::json_value(507, &jsobj! {"error" => "Insufficient disk space", "available" => free as f64, "required" => req_bytes});
        }
    }
    express::ok_json(serde_json::json!({"ok": true}))
}

pub async fn import(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let guard = match s.check_active_session(req.headers(), ActiveOpts { replaces_data: true, ..Default::default() }) {
        Ok(g) => g,
        Err(r) => return r,
    };
    if s.import_in_progress.swap(true, Ordering::SeqCst) {
        return express::json(409, &serde_json::json!({"error": "Another import is already in progress"}));
    }
    let h = req.headers().clone();
    let ct = header_str(&h, "content-type").unwrap_or("").to_string();
    if !ct.is_empty() && !ct.contains("application/x-risu-backup") && !ct.contains("application/octet-stream") {
        s.import_in_progress.store(false, Ordering::SeqCst);
        return express::json(415, &serde_json::json!({"error": "Unsupported backup content-type"}));
    }
    let max = max_import_bytes(&s);
    let len: Option<u64> = header_str(&h, "content-length").and_then(|v| v.trim().parse().ok());
    if max > 0 && len.map(|l| l > max).unwrap_or(false) {
        s.import_in_progress.store(false, Ordering::SeqCst);
        return express::json(413, &serde_json::json!({"error": format!("Backup exceeds max allowed size ({max} bytes)")}));
    }
    let stall = Duration::from_millis(env_u64(&s, "POCKETRISU_BACKUP_UPLOAD_STALL_MS").filter(|v| *v > 0).unwrap_or(120_000));
    let wants_ndjson = header_str(&h, "accept").unwrap_or("").contains("application/x-ndjson");
    let body_stream = req.into_body().into_data_stream();
    let (tx, handle) = spawn_importer(&s).await;
    if !wants_ndjson {
        let pj = ImportJob::start(0);
        let r = pump(body_stream, &tx, max, stall, |b| pj.received(b)).await;
        drop(tx);
        let res = handle.await.unwrap_or_else(|e| Err(backup::ImportError { message: e.to_string(), code: None }));
        let out = import_outcome(r, res);
        pj.end(&out, |e| e.message.clone());
        s.import_in_progress.store(false, Ordering::SeqCst);
        drop(guard);
        return match out {
            Ok(r) => express::json_value(200, &result_json(&r, false)),
            Err(e) => err500(e.message),
        };
    }
    let (otx, orx) = mpsc::channel::<Bytes>(64);
    let heartbeat_ms = env_u64(&s, "BACKUP_NDJSON_HEARTBEAT_MS").map(|v| v.max(100)).unwrap_or(5000);
    let total = len.unwrap_or(0);
    let s2 = s.clone();
    tokio::spawn(async move {
        let _guard = guard;
        let hb_tx = otx.clone();
        let hb = tokio::spawn(async move {
            let mut iv = tokio::time::interval(Duration::from_millis(heartbeat_ms));
            iv.tick().await;
            loop {
                iv.tick().await;
                if hb_tx.send(Bytes::from_static(b"{\"type\":\"heartbeat\"}\n")).await.is_err() {
                    break;
                }
            }
        });
        let mut last = Instant::now() - Duration::from_secs(1);
        let ptx = otx.clone();
        let pj = ImportJob::start(total);
        let r = pump(body_stream, &tx, max, stall, |bytes| {
            pj.received(bytes);
            if last.elapsed() >= Duration::from_millis(200) {
                last = Instant::now();
                let _ = ptx.try_send(line(&jsobj! {"type" => "progress", "bytes" => bytes as f64, "totalBytes" => total as f64}));
            }
        })
        .await;
        drop(tx);
        let res = handle.await.unwrap_or_else(|e| Err(backup::ImportError { message: e.to_string(), code: None }));
        hb.abort();
        let res = import_outcome(r, res);
        pj.end(&res, |e| e.message.clone());
        let out = match res {
            Ok(r) => result_json(&r, true),
            Err(e) => import_err_value(&e),
        };
        let _ = otx.send(line(&out)).await;
        s2.import_in_progress.store(false, Ordering::SeqCst);
    });
    ndjson(orx, &[("cache-control", "no-cache, no-transform"), ("x-accel-buffering", "no")])
}

// ── server-side backups ──────────────────────────────────────────────────

pub async fn server_save(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    if let Err(r) = s.check_active_session(req.headers(), ActiveOpts { changes_data: false, ..Default::default() }) {
        return r;
    }
    let dir = backups_dir(&s);
    // estimateServerBackupSize + statfs pre-flight
    let save = s.cfg.save_dir();
    let est = s
        .with_db(move |ctx, st| -> u64 {
            let _ = ctx.flush_pending(st);
            let kv = &ctx.kv;
            let mut t = ctx.doc.size().ok().flatten().unwrap_or(0) as u64;
            t += kv.tx(|c| crate::plugin_storage::list(c)).map(|l| l.iter().map(|(_, s)| *s as u64).sum()).unwrap_or(0);
            for p in ["assets/", "inlay_meta/"] {
                t += kv.list_with_sizes(p).map(|l| l.iter().map(|(_, s)| *s as u64).sum()).unwrap_or(0);
            }
            t += backup::cold_storage_entries(kv).map(|l| l.iter().map(|e| e.size).sum()).unwrap_or(0);
            for k in kv.list(Some(crate::archive::PREFIX)).unwrap_or_default() {
                t += kv.size(&k).ok().flatten().unwrap_or(0) as u64;
            }
            for (_, _, p) in backup::list_inlay_files(&save) {
                t += std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
            }
            t
        })
        .await;
    if let Some(free) = backup::disk_free(&dir) {
        let required = (est as f64 * 1.05).ceil() as u64;
        if est > 0 && free < required {
            return express::json_value(400, &jsobj! {
                "error" => format!("Insufficient disk space (need ~{} MB, free {} MB)", required / 1048576, free / 1048576),
                "code" => "insufficient_space", "required" => required as f64, "free" => free as f64});
        }
    }
    let plan = match build_plan(&s, false, false, true).await {
        Ok(Some(p)) => p,
        Ok(None) => ExportPlan { entries: backup::export_entries(&s.kv, &s.cfg.save_dir(), false, None, true).unwrap_or_default(), db: None },
        Err(e) => return err500(e),
    };
    let (otx, orx) = mpsc::channel::<Bytes>(64);
    let kv = s.kv.clone();
    tokio::task::spawn_blocking(move || {
        use std::io::Write;
        let filename = format!("risu-backup-{}.bin", now_ms());
        let fin = dir.join(&filename);
        let tmp = dir.join(format!("{filename}.tmp"));
        let total_entries = plan.entries.len() + 1;
        let total_bytes: u64 = plan.entries.iter().map(|e| e.size).sum();
        let r = (|| -> std::io::Result<u64> {
            let mut f = std::io::BufWriter::with_capacity(1 << 20, std::fs::File::create(&tmp)?);
            let mut written = 0usize;
            let mut bytes = 0u64;
            for e in &plan.entries {
                if let Some(v) = backup::read_entry(&kv, e) {
                    f.write_all(&backup::entry_header(&e.name, v.len()))?;
                    f.write_all(&v)?;
                    bytes += v.len() as u64;
                }
                written += 1;
                if written % 50 == 0 || written == plan.entries.len() {
                    if otx.blocking_send(line(&jsobj! {"type" => "progress", "current" => written as f64, "total" => total_entries as f64, "bytes" => bytes as f64, "totalBytes" => total_bytes as f64})).is_err() {
                        return Err(std::io::Error::other("Client disconnected during backup save"));
                    }
                }
            }
            if let Some(db) = plan.db.as_ref().filter(|d| !d.is_empty()) {
                f.write_all(&backup::entry_header("database.risudat", db.len()))?;
                f.write_all(db)?;
                bytes += db.len() as u64;
            }
            let _ = otx.blocking_send(line(&jsobj! {"type" => "progress", "current" => total_entries as f64, "total" => total_entries as f64, "bytes" => bytes as f64, "totalBytes" => total_bytes as f64}));
            f.flush()?;
            drop(f);
            std::fs::rename(&tmp, &fin)?;
            Ok(std::fs::metadata(&fin)?.len())
        })();
        match r {
            Ok(size) => {
                log::info!("[Server Backup] Saved: {filename} ({:.1} MB)", size as f64 / 1048576.0);
                let _ = otx.blocking_send(line(&jsobj! {"type" => "done", "ok" => true, "filename" => filename.as_str(), "size" => size as f64, "dir" => dir.to_string_lossy().into_owned()}));
            }
            Err(e) => {
                let _ = std::fs::remove_file(&tmp);
                let _ = otx.blocking_send(line(&jsobj! {"type" => "error", "message" => e.to_string()}));
            }
        }
    });
    ndjson(orx, &[])
}

pub async fn server_list(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let dir = backups_dir(&s);
    let mut list: Vec<(String, u64, f64)> = Vec::new();
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if !e.file_type().map(|t| t.is_file()).unwrap_or(false) || !is_backup_filename(&n) {
                continue;
            }
            let m = e.metadata().ok();
            let ts: f64 = n["risu-backup-".len()..n.len() - 4].parse().unwrap_or(0.0);
            list.push((n, m.map(|m| m.len()).unwrap_or(0), ts));
        }
    }
    list.sort_by(|a, b| b.2.partial_cmp(&a.2).unwrap());
    let v: Vec<Value> = list.into_iter().map(|(n, size, ts)| jsobj! {"filename" => n, "size" => size as f64, "createdAt" => ts}).collect();
    express::json_value(200, &jsobj! {"backups" => v})
}

pub async fn server_restore(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let guard = match s.check_active_session(req.headers(), ActiveOpts { replaces_data: true, ..Default::default() }) {
        Ok(g) => g,
        Err(r) => return r,
    };
    if s.import_in_progress.swap(true, Ordering::SeqCst) {
        return express::json(409, &serde_json::json!({"error": "Another import is already in progress"}));
    }
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => {
            s.import_in_progress.store(false, Ordering::SeqCst);
            return e;
        }
    };
    let fail = |r: Resp| {
        s.import_in_progress.store(false, Ordering::SeqCst);
        r
    };
    let filename = match &body {
        JsBody::Json(v) => v.get("filename").as_str().map(str::to_string),
        _ => None,
    };
    let Some(filename) = filename.filter(|f| is_backup_filename(f)) else {
        return fail(express::json(400, &serde_json::json!({"error": "Invalid backup filename"})));
    };
    let path = backups_dir(&s).join(&filename);
    let Ok(meta) = std::fs::metadata(&path) else {
        return fail(express::json(404, &serde_json::json!({"error": "Backup file not found"})));
    };
    let (ok, free) = disk_ok(&s, meta.len() * backup::DISK_HEADROOM);
    if !ok {
        return fail(express::json_value(507, &jsobj! {"error" => "Insufficient disk space", "available" => free as f64, "required" => (meta.len() * backup::DISK_HEADROOM) as f64}));
    }
    let Ok(file) = tokio::fs::File::open(&path).await else {
        return fail(express::json(404, &serde_json::json!({"error": "Backup file not found"})));
    };
    let (otx, orx) = mpsc::channel::<Bytes>(64);
    let total = meta.len();
    let s2 = s.clone();
    tokio::spawn(async move {
        let _g = guard;
        let (tx, handle) = spawn_importer(&s2).await;
        let src = tokio_util_like(file);
        let mut last = Instant::now() - Duration::from_secs(1);
        let ptx = otx.clone();
        let pj = ImportJob::start(total);
        let r = pump(src, &tx, 0, Duration::from_secs(3600), |bytes| {
            pj.received(bytes);
            if last.elapsed() >= Duration::from_millis(200) {
                last = Instant::now();
                let _ = ptx.try_send(line(&jsobj! {"type" => "progress", "bytes" => bytes as f64, "totalBytes" => total as f64}));
            }
        })
        .await;
        drop(tx);
        let res = handle.await.unwrap_or_else(|e| Err(backup::ImportError { message: e.to_string(), code: None }));
        let res = import_outcome(r, res);
        pj.end(&res, |e| e.message.clone());
        let out = match res {
            Ok(r) => result_json(&r, true),
            Err(e) => jsobj! {"type" => "error", "message" => e.message.as_str()},
        };
        let _ = otx.send(line(&out)).await;
        s2.import_in_progress.store(false, Ordering::SeqCst);
    });
    ndjson(orx, &[])
}

/// 256 KiB reads of a file as a byte stream.
fn tokio_util_like(file: tokio::fs::File) -> impl futures_util::Stream<Item = Result<Bytes, std::io::Error>> + Unpin {
    Box::pin(futures_util::stream::unfold(file, |mut f| async move {
        use tokio::io::AsyncReadExt;
        let mut buf = vec![0u8; 256 * 1024];
        match f.read(&mut buf).await {
            Ok(0) => None,
            Ok(n) => {
                buf.truncate(n);
                Some((Ok(Bytes::from(buf)), f))
            }
            Err(e) => Some((Err(e), f)),
        }
    }))
}

pub async fn server_delete(State(s): State<AppState>, Path(filename): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    if !is_backup_filename(&filename) {
        return express::json(400, &serde_json::json!({"error": "Invalid backup filename"}));
    }
    match std::fs::remove_file(backups_dir(&s).join(&filename)) {
        Ok(()) => express::ok_json(serde_json::json!({"ok": true})),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => express::json(404, &serde_json::json!({"error": "Backup file not found"})),
        Err(e) => err500(e),
    }
}

pub async fn server_download(State(s): State<AppState>, Path(filename): Path<String>, req: Request) -> Resp {
    if let Err(r) = download_auth(&s, req.headers()) {
        return r;
    }
    if !is_backup_filename(&filename) {
        return express::json(400, &serde_json::json!({"error": "Invalid backup filename"}));
    }
    let path = backups_dir(&s).join(&filename);
    let (Ok(meta), Ok(file)) = (std::fs::metadata(&path), tokio::fs::File::open(&path).await) else {
        return express::json(404, &serde_json::json!({"error": "Backup file not found"}));
    };
    let mut r = Response::new(Body::from_stream(tokio_util_like(file)));
    let h = r.headers_mut();
    h.insert("content-type", HeaderValue::from_static("application/octet-stream"));
    h.insert("content-disposition", HeaderValue::from_str(&format!("attachment; filename=\"{filename}\"")).unwrap());
    h.insert("content-length", HeaderValue::from(meta.len()));
    r
}

const MANAGED_ROOTS: [&str; 6] = ["server", "dist", "scripts", "bin", "node_modules", ".update-tmp"];

fn path_json(s: &AppState, previous: Option<&PathBuf>) -> Value {
    let cur = backups_dir(s);
    let def = s.cfg.data_dir.join("backups");
    let mut v = jsobj! {"path" => cur.to_string_lossy().into_owned()};
    if let Some(p) = previous {
        v.set("previous", Value::from(p.to_string_lossy().into_owned()));
    }
    v.set("default", Value::from(def.to_string_lossy().into_owned()));
    v.set("isDefault", Value::Bool(cur == def));
    v
}

pub async fn path_get(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    express::json_value(200, &path_json(&s, None))
}

pub async fn path_put(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let next = match &body {
        JsBody::Json(v) => v.get("path").as_str().map(|p| p.trim().to_string()).unwrap_or_default(),
        _ => String::new(),
    };
    if next.is_empty() {
        return express::json(400, &serde_json::json!({"error": "Path required"}));
    }
    let resolved = std::path::absolute(s.cfg.data_dir.join(&next)).unwrap_or_else(|_| PathBuf::from(&next));
    if let Ok(rel) = resolved.strip_prefix(&s.cfg.data_dir) {
        let first = rel.components().next().map(|c| c.as_os_str().to_string_lossy().into_owned());
        if first.as_deref().map(|f| MANAGED_ROOTS.contains(&f)).unwrap_or(true) {
            return express::json(400, &serde_json::json!({"error": "Backup path cannot be inside PocketRisu app files. Choose a separate folder such as data/backups."}));
        }
    }
    let probe = (|| -> std::io::Result<()> {
        std::fs::create_dir_all(&resolved)?;
        let p = resolved.join(format!(".risu-write-probe-{}", now_ms()));
        std::fs::write(&p, b"")?;
        std::fs::remove_file(&p)
    })();
    if let Err(e) = probe {
        return express::json(400, &serde_json::json!({"error": format!("Path is not writable: {e}")}));
    }
    let previous = backups_dir(&s);
    *s.backups_dir.lock_or_recover() = resolved.clone();
    let text = resolved.to_string_lossy().into_owned();
    let kv = s.kv.clone();
    let t2 = text.clone();
    let _ = tokio::task::spawn_blocking(move || kv.set("config/server-backup-path", t2.as_bytes())).await;
    let _ = std::fs::write(s.cfg.save_dir().join("__backup_path"), text.as_bytes());
    express::json_value(200, &path_json(&s, Some(&previous)))
}

// ── boot reminder ────────────────────────────────────────────────────────

const BOOT_REMINDER_KEY: &str = "config/boot-backup-reminder";

pub async fn boot_reminder_get(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let on = s.kv(|kv| kv.get(BOOT_REMINDER_KEY).ok().flatten().map(|v| String::from_utf8_lossy(&v).trim() == "1").unwrap_or(false)).await;
    express::json_value(200, &jsobj! {"enabled" => on})
}

pub async fn boot_reminder_put(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let on = matches!(&body, JsBody::Json(v) if v.get("enabled").truthy());
    let r = s.kv(move |kv| kv.set(BOOT_REMINDER_KEY, if on { b"1" } else { b"0" })).await;
    match r {
        Ok(()) => express::json_value(200, &jsobj! {"enabled" => on}),
        Err(e) => err500(e),
    }
}

// ── snapshots ────────────────────────────────────────────────────────────

fn snapshot_usage(doc: &dyn crate::doc_store::DocStore) -> (usize, i64, i64) {
    let kv = doc.kv();
    let keys = snapshots::list_keys(kv).unwrap_or_default();
    let sizes = kv.tx(|c| crate::plugin_storage::snapshot_sizes(c)).unwrap_or_default();
    let (mut bytes, mut logical) = (0i64, 0i64);
    for k in &keys {
        let id = snapshots::snapshot_id(k).unwrap_or("");
        let (pb, pl) = sizes.get(id).copied().unwrap_or_else(|| {
            let l = kv.tx(|c| crate::plugin_storage::legacy_snapshot_bytes(c, id)).unwrap_or(0);
            (l, l)
        });
        bytes += doc.snapshot_cost(k).unwrap_or(0) + pb;
        logical += doc.snapshot_size(k).ok().flatten().unwrap_or(0) + pl;
    }
    (keys.len(), bytes, logical)
}

pub async fn snapshot_limits_get(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let doc = s.db.doc.clone();
    let v = s
        .kv(move |kv| {
            let (mc, mb) = snapshots::limits(kv);
            let (count, bytes, logical) = snapshot_usage(&*doc);
            jsobj! {"maxCount" => mc as f64, "maxBytes" => mb as f64, "currentCount" => count as f64, "currentBytes" => bytes as f64, "logicalBytes" => logical as f64,
                "bounds" => jsobj!{"minCount" => snapshots::MIN_COUNT as f64, "maxCount" => snapshots::MAX_COUNT as f64, "minBytes" => snapshots::MIN_BYTES as f64, "maxBytes" => snapshots::MAX_BYTES as f64},
                "defaults" => jsobj!{"count" => snapshots::DEFAULT_COUNT as f64, "bytes" => snapshots::DEFAULT_BYTES as f64}}
        })
        .await;
    express::json_value(200, &v)
}

pub async fn snapshot_limits_put(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::new_obj(),
        Err(e) => return e,
    };
    let rc = crate::jsjson::to_number(body.get("maxCount"));
    let rb = crate::jsjson::to_number(body.get("maxBytes"));
    if !rc.is_finite() || rc < snapshots::MIN_COUNT as f64 || rc > snapshots::MAX_COUNT as f64 {
        return express::json(400, &serde_json::json!({"error": format!("maxCount out of range ({}-{})", snapshots::MIN_COUNT, snapshots::MAX_COUNT)}));
    }
    if !rb.is_finite() || rb < snapshots::MIN_BYTES as f64 || rb > snapshots::MAX_BYTES as f64 {
        return express::json(400, &serde_json::json!({"error": "maxBytes out of range"}));
    }
    let (mc, mb) = (rc.floor() as i64, rb.floor() as i64);
    let doc = s.db.doc.clone();
    let v = s
        .kv(move |kv| -> Result<Value, String> {
            kv.set(snapshots::LIMIT_COUNT_KEY, mc.to_string().as_bytes()).map_err(|e| e.to_string())?;
            kv.set(snapshots::LIMIT_BYTES_KEY, mb.to_string().as_bytes()).map_err(|e| e.to_string())?;
            let (_, removed) = snapshots::trim(&*doc, None).map_err(|e| e.to_string())?;
            let (count, bytes, logical) = snapshot_usage(&*doc);
            Ok(jsobj! {"maxCount" => mc as f64, "maxBytes" => mb as f64, "currentCount" => count as f64, "currentBytes" => bytes as f64, "logicalBytes" => logical as f64, "removed" => removed as f64})
        })
        .await;
    match v {
        Ok(v) => express::json_value(200, &v),
        Err(e) => err500(e),
    }
}

pub async fn snapshot_list(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let doc = s.db.doc.clone();
    let v = s
        .kv(move |kv| {
            let sizes = kv.tx(|c| crate::plugin_storage::snapshot_sizes(c)).unwrap_or_default();
            let mut out: Vec<(String, i64, Option<f64>)> = snapshots::list_keys(kv)
                .unwrap_or_default()
                .into_iter()
                .map(|k| {
                    let id = snapshots::snapshot_id(&k).unwrap_or("").to_string();
                    let pb = sizes.get(&id).map(|x| x.0).unwrap_or_else(|| kv.tx(|c| crate::plugin_storage::legacy_snapshot_bytes(c, &id)).unwrap_or(0));
                    let ts = id.parse::<f64>().ok().map(|t| t * 100.0);
                    let size = doc.snapshot_size(&k).ok().flatten().unwrap_or(0) + pb;
                    (k, size, ts)
                })
                .collect();
            out.sort_by(|a, b| b.2.unwrap_or(0.0).partial_cmp(&a.2.unwrap_or(0.0)).unwrap());
            let list: Vec<Value> = out.into_iter().map(|(k, size, ts)| jsobj! {"key" => k, "size" => size as f64, "timestamp" => ts.map(Value::Num).unwrap_or(Value::Null)}).collect();
            jsobj! {"snapshots" => list}
        })
        .await;
    express::json_value(200, &v)
}

pub async fn snapshot_delete(State(s): State<AppState>, Query(q): Query<HashMap<String, String>>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let key = q.get("key").cloned().unwrap_or_default();
    if snapshots::snapshot_id(&key).is_none() {
        return express::json(400, &serde_json::json!({"error": "Invalid snapshot key"}));
    }
    match s.kv(move |kv| snapshots::delete_snapshot(kv, &key)).await {
        Ok(()) => express::ok_json(serde_json::json!({"ok": true})),
        Err(e) => err500(e),
    }
}

pub async fn snapshot_restore(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::new_obj(),
        Err(e) => return e,
    };
    let key = body.get("key").as_str().unwrap_or("").to_string();
    let Some(id) = snapshots::snapshot_id(&key).map(str::to_string) else {
        return express::json(400, &serde_json::json!({"error": "Invalid snapshot key"}));
    };
    let k2 = key.clone();
    if s.kv(move |kv| kv.size(&k2).ok().flatten().is_none()).await {
        return express::json(404, &serde_json::json!({"error": "Snapshot not found"}));
    }
    let r = s
        .with_db(move |ctx, st| -> Result<bool, String> {
            *snapshots::RESTORING.lock_or_recover() = Some(key.clone());
            let f = ctx.flush_pending(st);
            *snapshots::RESTORING.lock_or_recover() = None;
            f.map_err(|e| e.message)?;
            if ctx.kv.size(&key).map_err(|e| e.to_string())?.is_none() {
                return Ok(false);
            }
            restore_snapshot_to_live(ctx, st, &key, &id)?;
            Ok(true)
        })
        .await;
    match r {
        Ok(true) => express::ok_json(serde_json::json!({"ok": true})),
        Ok(false) => express::json(404, &serde_json::json!({"error": "Snapshot not found"})),
        Err(e) => err500(e),
    }
}

/// restoreSnapshotToLive (caller holds the queue and flushed).
pub fn restore_snapshot_to_live(ctx: &crate::db::DbCtx, st: &mut crate::db::DbState, key: &str, id: &str) -> Result<(), String> {
    ctx.kv
        .tx(|c| {
            ctx.doc.restore_from_in(c, key)?;
            crate::plugin_storage::restore_from(c, id)
        })
        .map_err(|e| e.to_string())?;
    let _ = snapshots::trim(&*ctx.doc, None);
    ctx.invalidate(st);
    let _ = ctx.kv.del(crate::db::REMOTE_MIGRATION_MARKER);
    if let Ok(Some(raw)) = ctx.doc.read_encoded() {
        match ctx.decode_with_persistent_ids(st, Bytes::from(raw), false) {
            Ok(db) => {
                ctx.init_chat_store_from_disk(st, db);
                if let Ok(Some(fin)) = ctx.doc.read_encoded() {
                    use md5::{Digest, Md5};
                    st.etag = Some(hex::encode(Md5::digest(&fin)));
                }
            }
            Err(e) => log::warn!("[Snapshot restore] post-restore decode failed: {e}"),
        }
    }
    Ok(())
}

// ── save-folder migration ────────────────────────────────────────────────

fn scan_hex_files(dir: &std::path::Path) -> (Vec<String>, u64, bool) {
    let Ok(rd) = std::fs::read_dir(dir) else { return (Vec::new(), 0, false) };
    let mut files = Vec::new();
    let mut total = 0;
    let mut has_db = false;
    for e in rd.flatten() {
        let n = e.file_name().to_string_lossy().into_owned();
        if n.is_empty() || !n.bytes().all(|b| b.is_ascii_hexdigit()) {
            continue;
        }
        total += e.metadata().map(|m| m.len()).unwrap_or(0);
        if crate::kv::decode_hex_lenient(&n) == b"database/database.bin" {
            has_db = true;
        }
        files.push(n);
    }
    (files, total, has_db)
}

fn clear_existing_data(c: &rusqlite::Connection) -> rusqlite::Result<()> {
    for p in ["assets/", "inlay/", "inlay_thumb/", "inlay_meta/", "inlay_info/", "drafts/", "remotes/", "coldstorage/", crate::plugin_storage::PREFIX] {
        crate::kv::raw::del_prefix(c, p)?;
    }
    crate::kv::raw::del(c, crate::db::REMOTE_MIGRATION_MARKER)?;
    let _ = c.execute_batch("DELETE FROM characters; DELETE FROM chats; DELETE FROM settings; DELETE FROM presets; DELETE FROM modules");
    Ok(())
}

/// The transaction of [`import_hex`]: the old data out, the entries in.
///
/// The database goes in last: in the row format writing it decodes it at
/// once, and its REMOTE blocks need their `remotes/*` items (a hex folder
/// lists `database/database.bin` first in name order). The storage's own
/// keys (`doc/*`, the format setting, the attempt record, the kept 0.8
/// document) are refused: written as plain values they would lock the
/// folder or change its format behind the store's back.
pub(crate) fn apply_hex_entries(doc: &dyn crate::doc_store::DocStore, c: &rusqlite::Connection, entries: Vec<(String, Vec<u8>)>) -> rusqlite::Result<()> {
    if let Some((k, _)) = entries.iter().find(|(k, _)| crate::doc_rows::is_internal_key(k)) {
        return Err(crate::doc_rows::kerr(format!("{k} belongs to the database storage and is not imported")));
    }
    clear_existing_data(c)?;
    let now = crate::auth::now_ms();
    let mut db = None;
    for (k, v) in entries {
        if k == DB_BLOB_KEY {
            db = Some(v);
        } else {
            c.prepare_cached("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?, ?, ?)")?.execute(rusqlite::params![k, v, now])?;
        }
    }
    if let Some(v) = db {
        doc.write_in(c, &crate::doc_store::PreparedDoc::from_encoded(v))?;
    }
    Ok(())
}

/// importHexEntries / importHexFilesFromDir (whole set in one transaction).
async fn import_hex(s: &AppState, entries: Vec<(String, Vec<u8>)>) -> Result<usize, String> {
    if entries.is_empty() {
        return Ok(0);
    }
    if !entries.iter().any(|(k, _)| k == DB_BLOB_KEY) {
        return Err("Data does not contain database/database.bin".into());
    }
    if let Some((k, _)) = entries.iter().find(|(k, _)| crate::doc_rows::is_internal_key(k)) {
        return Err(format!("{k} belongs to the database storage and is not imported"));
    }
    let marker = s.cfg.save_dir().join(".migrated_to_sqlite");
    s.with_db(move |ctx, st| -> Result<usize, String> {
        ctx.flush_pending(st).map_err(|e| e.message)?;
        ctx.create_backup(st, false);
        ctx.invalidate(st);
        let n = entries.len();
        ctx.kv.tx(move |c| apply_hex_entries(&*ctx.doc, c, entries)).map_err(|e| e.to_string())?;
        let _ = std::fs::write(&marker, crate::kv::httpdate_iso(std::time::SystemTime::now()));
        Ok(n)
    })
    .await
}

async fn folder_arg(s: &AppState, req: Request) -> Result<(PathBuf, Option<crate::state::WriteGuard>), Resp> {
    s.check_auth(req.headers())?;
    let g = s.check_active_session(req.headers(), ActiveOpts::default())?;
    let (parts, b) = req.into_parts();
    let body = body::parse_js(&parts.headers, b).await?;
    let p = match &body {
        JsBody::Json(v) if v.get("path").truthy() => crate::jsjson::to_js_string(v.get("path")),
        _ => String::new(),
    };
    let resolved = if p.is_empty() { s.cfg.save_dir() } else { std::path::absolute(s.cfg.data_dir.join(&p)).unwrap_or_else(|_| PathBuf::from(&p)) };
    match std::fs::metadata(&resolved) {
        Ok(m) if m.is_dir() => Ok((resolved, g)),
        Ok(_) => Err(express::json(400, &serde_json::json!({"error": "Path is not a directory"}))),
        Err(_) => Err(express::json(400, &serde_json::json!({"error": "Cannot access directory"}))),
    }
}

pub async fn migrate_scan(State(s): State<AppState>, req: Request) -> Resp {
    let (dir, _g) = match folder_arg(&s, req).await {
        Ok(v) => v,
        Err(r) => return r,
    };
    let (files, total, has_db) = scan_hex_files(&dir);
    express::json_value(200, &jsobj! {"count" => files.len() as f64, "totalSize" => total as f64, "hasDatabase" => has_db})
}

pub async fn migrate_execute(State(s): State<AppState>, req: Request) -> Resp {
    if s.import_in_progress.swap(true, Ordering::SeqCst) {
        return express::json(409, &serde_json::json!({"error": "Another import is already in progress"}));
    }
    let r = async {
        let (dir, _g) = folder_arg(&s, req).await?;
        let (files, _, has_db) = scan_hex_files(&dir);
        if files.is_empty() {
            return Ok(0);
        }
        if !has_db {
            return Err(express::json(400, &serde_json::json!({"error": "Save folder does not contain database/database.bin"})));
        }
        let entries: Vec<(String, Vec<u8>)> = files
            .iter()
            .map(|f| (String::from_utf8_lossy(&crate::kv::decode_hex_lenient(f)).into_owned(), std::fs::read(dir.join(f)).unwrap_or_default()))
            .collect();
        import_hex(&s, entries).await.map_err(|e| express::json(400, &serde_json::json!({"error": e})))
    }
    .await;
    s.import_in_progress.store(false, Ordering::SeqCst);
    match r {
        Ok(n) => express::json_value(200, &jsobj! {"ok" => true, "imported" => n as f64}),
        Err(r) => r,
    }
}

pub async fn migrate_upload(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts { replaces_data: true, ..Default::default() }) {
        Ok(g) => g,
        Err(r) => return r,
    };
    if s.import_in_progress.swap(true, Ordering::SeqCst) {
        return express::json(409, &serde_json::json!({"error": "Another import is already in progress"}));
    }
    let max = max_import_bytes(&s);
    // Node's global json/raw/text parsers consume those bodies before the
    // route reads the stream (the client sends application/zip).
    let ct = header_str(req.headers(), "content-type").unwrap_or("").split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    let consumed = matches!(ct.as_str(), "application/octet-stream" | "application/json" | "text/plain");
    let r = async {
        let mut body = req.into_body();
        let mut buf = Vec::new();
        while let Some(f) = body.frame().await {
            let f = f.map_err(|e| express::json(400, &serde_json::json!({"error": e.to_string()})))?;
            if let Ok(d) = f.into_data() {
                buf.extend_from_slice(&d);
                if max > 0 && buf.len() as u64 > max {
                    return Err(express::json(413, &serde_json::json!({"error": "Zip file exceeds max allowed size"})));
                }
            }
        }
        if consumed {
            buf.clear();
        }
        let entries = tokio::task::spawn_blocking(move || -> Result<Vec<(String, Vec<u8>)>, ()> {
            let mut z = zip::ZipArchive::new(std::io::Cursor::new(buf)).map_err(|_| ())?;
            let mut out = Vec::new();
            for i in 0..z.len() {
                let mut f = z.by_index(i).map_err(|_| ())?;
                if f.is_dir() {
                    continue;
                }
                let name = f.name().to_string();
                let base = name.rsplit(['/', '\\']).next().unwrap_or(&name).to_string();
                let mut data = Vec::new();
                std::io::Read::read_to_end(&mut f, &mut data).map_err(|_| ())?;
                if data.is_empty() || base.is_empty() || !base.bytes().all(|b| b.is_ascii_hexdigit()) {
                    continue;
                }
                out.push((String::from_utf8_lossy(&crate::kv::decode_hex_lenient(&base)).into_owned(), data));
            }
            Ok(out)
        })
        .await
        .unwrap_or(Err(()))
        .map_err(|_| express::json(400, &serde_json::json!({"error": "Invalid or corrupted zip file"})))?;
        if entries.is_empty() {
            return Err(express::json(400, &serde_json::json!({"error": "No compatible hex files found in zip"})));
        }
        import_hex(&s, entries).await.map_err(|e| express::json(400, &serde_json::json!({"error": e})))
    }
    .await;
    s.import_in_progress.store(false, Ordering::SeqCst);
    match r {
        Ok(n) => express::json_value(200, &jsobj! {"ok" => true, "imported" => n as f64}),
        Err(r) => r,
    }
}

pub async fn migrate_cleanup_scan(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let save = s.cfg.save_dir();
    if !save.join(".migrated_to_sqlite").exists() {
        return express::json(400, &serde_json::json!({"error": "Migration has not been completed yet"}));
    }
    let (files, total, _) = scan_hex_files(&save);
    express::json_value(200, &jsobj! {"count" => files.len() as f64, "totalSize" => total as f64})
}

pub async fn migrate_cleanup_execute(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let save = s.cfg.save_dir();
    if !save.join(".migrated_to_sqlite").exists() {
        return express::json(400, &serde_json::json!({"error": "Migration has not been completed yet"}));
    }
    let (files, _, _) = scan_hex_files(&save);
    let (mut removed, mut freed) = (0u64, 0u64);
    for f in files {
        let p = save.join(&f);
        let size = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
        if std::fs::remove_file(&p).is_ok() {
            removed += 1;
            freed += size;
        }
    }
    express::json_value(200, &jsobj! {"ok" => true, "removed" => removed as f64, "freedBytes" => freed as f64})
}

// ── RisuAI account import (server.cjs 5954-6069) ────────────────────────

use crate::account_import::{AccErr, ApplyFn};

/// applyRisuAccountEntries: the staged files through the backup import
/// engine, then every session is revoked. Holds only a weak state handle.
pub fn account_apply_fn(state: &AppState) -> ApplyFn {
    let weak = Arc::downgrade(&state.0);
    Arc::new(move |entries: Vec<(String, PathBuf)>, db: PathBuf, total: u64, progress: Arc<dyn Fn(u64) + Send + Sync>| {
        let weak = weak.clone();
        Box::pin(async move {
            let Some(inner) = weak.upgrade() else {
                return Err(AccErr { message: "Server is shutting down".into(), code: "", status: 500 });
            };
            let s = AppState(inner);
            if s.import_in_progress.swap(true, Ordering::SeqCst) {
                return Err(AccErr { message: "Another import is already in progress".into(), code: "ACCOUNT_IMPORT_BUSY", status: 409 });
            }
            let r = account_apply(&s, entries, db, total, progress).await;
            s.import_in_progress.store(false, Ordering::SeqCst);
            r
        }) as futures_util::future::BoxFuture<'static, Result<Value, AccErr>>
    })
}

async fn account_apply(s: &AppState, entries: Vec<(String, PathBuf)>, db: PathBuf, total: u64, progress: Arc<dyn Fn(u64) + Send + Sync>) -> Result<Value, AccErr> {
    let io = |e: std::io::Error| AccErr { message: e.to_string(), code: "", status: 500 };
    if s.db.locked() {
        return Err(AccErr { message: crate::storage_format::MESSAGE.into(), code: crate::storage_format::ERROR_CODE, status: 409 });
    }
    let (ok, _) = disk_ok(s, total * backup::DISK_HEADROOM);
    if !ok {
        return Err(AccErr { message: "Not enough free disk space to apply the import".into(), code: "ACCOUNT_DISK_FULL", status: 507 });
    }
    // spawn_importer waits for the storage queue: earlier writes run first.
    let (tx, handle) = spawn_importer(s).await;
    let pj = ImportJob::start(total);
    let feed = async {
        let mut received = 0u64;
        for (name, path) in entries.into_iter().chain(std::iter::once(("database.risudat".to_string(), db))) {
            let data = Bytes::from(tokio::fs::read(&path).await.map_err(io)?);
            received += 8 + name.len() as u64 + data.len() as u64;
            pj.received(received);
            progress(received);
            if tx.send(Msg::Entry(name, data)).await.is_err() {
                return Ok(received); // importer failed; the join reports it
            }
        }
        Ok::<u64, AccErr>(received)
    }
    .await;
    match feed {
        Ok(bytes) => {
            let _ = tx.send(Msg::End { incomplete: false, bytes }).await;
        }
        Err(e) => {
            drop(tx);
            let _ = handle.await;
            pj.job.fail(&e.message);
            s.session_lock.revoke_all();
            return Err(e);
        }
    }
    drop(tx);
    let res = handle.await.unwrap_or_else(|e| Err(backup::ImportError { message: e.to_string(), code: None }));
    pj.end(&res, |e| e.message.clone());
    // Pages loaded before the swap hold the old data (also after a failure).
    s.session_lock.revoke_all();
    match res {
        Ok(r) => Ok(jsobj! {"assetsRestored" => r.assets_restored as f64, "bytesReceived" => r.bytes_received as f64, "coldStorageFailed" => r.cold_storage_failed as f64, "pluginStorageColdFailed" => r.plugin_storage_cold_failed as f64}),
        Err(e) => Err(AccErr { message: e.message, code: e.code.unwrap_or(""), status: 500 }),
    }
}

fn account_err(e: AccErr) -> Resp {
    express::json_value(e.status, &jsobj! {"error" => e.message.as_str(), "code" => e.code})
}

async fn account_guard(s: &AppState, h: &HeaderMap) -> Result<Option<crate::state::WriteGuard>, Resp> {
    s.check_auth(h)?;
    s.check_active_session(h, ActiveOpts { allow_during_account_import: true, ..Default::default() })
}

pub async fn account_config(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    express::json_value(200, &s.account_import.config())
}

pub async fn account_status(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let ai = s.account_import.clone();
    match tokio::task::spawn_blocking(move || ai.status()).await {
        Ok(v) => express::json_value(200, &v),
        Err(e) => err500(e),
    }
}

pub async fn account_prepare(State(s): State<AppState>, req: Request) -> Resp {
    let _g = match account_guard(&s, req.headers()).await {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let (token, id) = match &body {
        JsBody::Json(v) => (v.get("token").clone(), v.get("id").clone()),
        _ => (Value::Undefined, Value::Undefined),
    };
    match s.account_import.prepare(&token, &id) {
        Ok(()) => express::json_value(200, &jsobj! {"ok" => true}),
        Err(e) => account_err(e),
    }
}

pub async fn account_download(State(s): State<AppState>, req: Request) -> Resp {
    let _g = match account_guard(&s, req.headers()).await {
        Ok(g) => g,
        Err(r) => return r,
    };
    match s.account_import.start_download() {
        Ok(v) => express::json_value(200, &v),
        Err(e) => account_err(e),
    }
}

pub async fn account_cancel(State(s): State<AppState>, req: Request) -> Resp {
    let _g = match account_guard(&s, req.headers()).await {
        Ok(g) => g,
        Err(r) => return r,
    };
    match s.account_import.cancel().await {
        Ok(()) => express::json_value(200, &jsobj! {"ok" => true}),
        Err(e) => account_err(e),
    }
}

pub async fn account_apply_route(State(s): State<AppState>, req: Request) -> Resp {
    let _g = match account_guard(&s, req.headers()).await {
        Ok(g) => g,
        Err(r) => return r,
    };
    match s.account_import.start_apply() {
        Ok(v) => express::json_value(200, &v),
        Err(e) => account_err(e),
    }
}

/// Routes of the 백업·스냅샷·복원 묶음 (merged in `routes::router`).
pub fn router() -> axum::Router<AppState> {
    use axum::routing::{delete, get, post};
    axum::Router::new()
        .route("/api/risu-account/config", get(account_config))
        .route("/api/risu-account/status", get(account_status))
        .route("/api/risu-account/prepare", post(account_prepare))
        .route("/api/risu-account/download", post(account_download))
        .route("/api/risu-account/cancel", post(account_cancel))
        .route("/api/risu-account/apply", post(account_apply_route))
        .route("/api/backup/export/settings-estimate", get(settings_estimate))
        .route("/api/backup/export", get(export))
        .route("/api/backup/import/prepare", post(import_prepare))
        .route("/api/backup/import", post(import))
        .route("/api/backup/server/save", post(server_save))
        .route("/api/backup/server/list", get(server_list))
        .route("/api/backup/server/restore", post(server_restore))
        .route("/api/backup/server/path", get(path_get).put(path_put))
        .route("/api/backup/server/download/{filename}", get(server_download))
        .route("/api/backup/server/{filename}", delete(server_delete))
        .route("/api/backup/boot-reminder", get(boot_reminder_get).put(boot_reminder_put))
        .route("/api/db/snapshots/limits", get(snapshot_limits_get).put(snapshot_limits_put))
        .route("/api/db/snapshots", get(snapshot_list).delete(snapshot_delete))
        .route("/api/db/snapshots/restore", post(snapshot_restore))
        .route("/api/migrate/save-folder/scan", post(migrate_scan))
        .route("/api/migrate/save-folder/execute", post(migrate_execute))
        .route("/api/migrate/save-folder/upload", post(migrate_upload))
        .route("/api/migrate/save-folder/cleanup/scan", post(migrate_cleanup_scan))
        .route("/api/migrate/save-folder/cleanup/execute", post(migrate_cleanup_execute))
}
