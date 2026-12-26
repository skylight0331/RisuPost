//! Startup, listener, background tasks and graceful shutdown.
//!
//! Shell contract (same as server-main.cjs + server.cjs):
//! - listens on `PORT` (0 = pick one; the bound port is in [`ServerHandle::port`]),
//!   host `POCKETRISU_HOST` or dual-stack `::`;
//! - prints `[Server] http://localhost:<port>/` once listening;
//! - shutdown (SIGTERM/SIGINT, stdin close, or `ServerHandle::shutdown`) stops
//!   accepting, flushes pending DB writes, then `wal_checkpoint(TRUNCATE)`.

use crate::lock::LockExt;
use crate::auth::Auth;
use crate::config::Config;
use crate::express;
use crate::db::{DbCtx, DbState};
use crate::kv::Kv;
use crate::routes;
use crate::session_lock::SessionLock;
use crate::state::{AppState, Inner};
use crate::statics::{self, Statics};
use axum::extract::Request;
use axum::middleware::{from_fn, from_fn_with_state};
use axum::Router;
use std::future::IntoFuture;
use std::net::SocketAddr;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::Duration;
use tokio::net::TcpListener;
use tokio::sync::watch;

#[derive(Debug)]
pub struct StartError(pub String);

impl std::fmt::Display for StartError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for StartError {}

fn err<E: std::fmt::Display>(ctx: &str) -> impl FnOnce(E) -> StartError + '_ {
    move |e| StartError(format!("{ctx}: {e}"))
}

/// Boot-time work that Node does at module load (before listen).
pub(crate) fn init_state(cfg: Config) -> Result<AppState, StartError> {
    let save = cfg.save_dir();
    std::fs::create_dir_all(&save).map_err(err("create save/"))?;
    let kv = Arc::new(Kv::open(&save, cfg.chunk_threshold).map_err(err("open save/risuai.db"))?);

    // Server backup dir (server.cjs 1423-1461): kv config/server-backup-path or <data>/backups.
    let default_backups = cfg.data_dir.join("backups");
    let backups = kv
        .get("config/server-backup-path")
        .ok()
        .flatten()
        .map(|v| String::from_utf8_lossy(&v).trim().to_string())
        .filter(|s| !s.is_empty())
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| default_backups.clone());
    let backups = if std::fs::create_dir_all(&backups).is_ok() {
        backups
    } else {
        std::fs::create_dir_all(&default_backups).map_err(err("create backups/"))?;
        default_backups
    };
    let _ = std::fs::write(save.join("__backup_path"), backups.to_string_lossy().as_bytes());

    let auth = Auth::load(&save, &cfg.shell_token).map_err(err("auth files in save/"))?;
    let manifest_cache = cfg.env.get("POCKETRISU_ASSET_MANIFEST_CACHE_BYTES").and_then(|v| v.parse::<usize>().ok());
    let retry_ms = cfg.env.get("POCKETRISU_PERSIST_RETRY_MS").and_then(|v| v.parse::<u64>().ok()).unwrap_or(30_000);
    // R11 S3: the storage format (flag `RISUPOST_DOC_FORMAT` / kv `config/doc-format`; default legacy).
    let doc_options = crate::doc_store::DocOptions::from_env(&cfg.env, &kv);
    let db = Arc::new(DbCtx::with_options(kv.clone(), manifest_cache, cfg.backup_interval_ms, retry_ms, doc_options).map_err(err("asset manifest tables"))?);
    let statics = match &cfg.app_zip {
        Some(z) => Statics::with_zip(&cfg.dist_dir(), crate::statics_zip::ZipIndex::open(z).map_err(StartError)?),
        None => Statics::new(&cfg.dist_dir()),
    };
    let account_import_blocking = Arc::new(AtomicBool::new(false));
    let gap = cfg.env.get("POCKETRISU_RISU_ACCOUNT_GAP_MS").and_then(|v| v.trim().parse::<f64>().ok()).filter(|g| g.is_finite() && *g >= 0.0).map(|g| g as u64);
    let account_import = crate::account_import::AccountImport::new(
        cfg.env.get("POCKETRISU_RISU_ACCOUNT_URL").cloned(),
        gap,
        save.join("account_import_staging"),
        save.clone(),
        account_import_blocking.clone(),
    );
    let state = AppState(Arc::new(Inner {
        kv,
        auth,
        session_lock: Arc::new(SessionLock::new()),
        storage_queue: Arc::new(tokio::sync::Mutex::new(DbState::default())),
        db,
        statics,
        account_import_blocking,
        account_import,
        import_in_progress: AtomicBool::new(false),
        backups_dir: std::sync::Mutex::new(backups.clone()),
        stopping: AtomicBool::new(false),
        import_threads: std::sync::atomic::AtomicUsize::new(0),
        backup_sessions: std::sync::Mutex::new(std::collections::HashMap::new()),
        dev_debug: AtomicBool::new(false),
        cfg,
    }));
    state.account_import.set_apply(crate::routes::backup::account_apply_fn(&state));
    crate::memory::register_server(&state);
    Ok(state)
}

/// Express `strict: false`: `/api/x/` routes like `/api/x`.
fn strip_trailing_slash(mut req: Request) -> Request {
    let path = req.uri().path();
    if path.len() > 1 && path.ends_with('/') && path.starts_with("/api/") {
        let trimmed = path.trim_end_matches('/').to_string();
        let pq = match req.uri().query() {
            Some(q) => format!("{trimmed}?{q}"),
            None => trimmed,
        };
        if let Ok(uri) = pq.parse() {
            *req.uri_mut() = uri;
        }
    }
    req
}

/// expressErrorMiddleware: errors that reached `next(err)` get a logs.db row
/// (`error` / source `express` / "METHOD path — message").
async fn error_log_layer(axum::extract::State(state): axum::extract::State<AppState>, req: Request, next: axum::middleware::Next) -> axum::response::Response {
    let line = format!("{} {}", req.method(), req.uri().path());
    let resp = next.run(req).await;
    if let Some(express::ErrorLog(msg)) = resp.extensions().get::<express::ErrorLog>().cloned() {
        let save = state.cfg.save_dir();
        tokio::task::spawn_blocking(move || {
            if let Ok(l) = crate::logs_db::LogsDb::for_save_dir(&save) {
                l.server("error", "express", &format!("{line} — {msg}"), None);
            }
        });
    }
    resp
}

/// 0.8.6: on a folder in 0.9.0+'s storage format, the routes that read or
/// change the database (or would act on an empty one) answer
/// `409 NEW_STORAGE_FORMAT` (`storage_format::refuses`). Sync is guarded in
/// its own module (it also serves the LAN listener).
async fn storage_format_layer(axum::extract::State(state): axum::extract::State<AppState>, req: Request, next: axum::middleware::Next) -> axum::response::Response {
    if let Some(lock) = &state.db.format_lock {
        let key = crate::state::header_str(req.headers(), "file-path")
            .map(|v| String::from_utf8_lossy(&crate::kv::decode_hex_lenient(&v.trim().to_ascii_lowercase())).into_owned());
        if crate::storage_format::refuses(req.method(), req.uri().path(), key.as_deref()) {
            return crate::storage_format::refusal(lock);
        }
    }
    next.run(req).await
}

/// Requests whose handler has not produced its response head yet. Shutdown
/// waits only for these (bounded): idle keep-alive connections are closed by
/// hyper at once, and a streaming body (SSE, download) already has its head,
/// so it does not hold the flush back — Node's SIGTERM handler waits for
/// neither (flush, checkpoint, `process.exit`).
/// Per server (several servers can share one process: tests, shells).
#[derive(Default)]
struct InFlight {
    n: std::sync::atomic::AtomicUsize,
    done: tokio::sync::Notify,
}

/// Handlers that wait on something other than this server — the page /
/// shell long polls (25 s), the folder dialog (minutes), upstream AI
/// requests — are not counted: they would hold every shutdown at the cap
/// (the SPA always has a `page-events` poll open), and Node does not wait
/// for them either.
fn waits_outside(path: &str) -> bool {
    matches!(
        path,
        "/api/app/page-events"
            | "/api/app/shell-events"
            | "/api/app/pick-folder"
            | "/api/app/pick-backup"
            | "/api/app/phone-window"
            | "/api/app/update/check"
            | "/api/app/update/install"
            | "/api/app/update/releases"
            | "/api/app/update/install-version"
            | "/proxy"
            | "/proxy2"
    ) || path.starts_with("/api/sync/events/")
        || path.starts_with("/api/sync/watch/")
}

async fn in_flight_layer(
    axum::extract::State(f): axum::extract::State<Arc<InFlight>>,
    req: Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    if waits_outside(req.uri().path()) {
        return next.run(req).await;
    }
    struct Guard(Arc<InFlight>);
    impl Drop for Guard {
        fn drop(&mut self) {
            if self.0.n.fetch_sub(1, std::sync::atomic::Ordering::SeqCst) == 1 {
                self.0.done.notify_waiters();
            }
        }
    }
    f.n.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let _g = Guard(f.clone());
    next.run(req).await
}

async fn wait_in_flight(f: &InFlight, cap: Duration) {
    let _ = tokio::time::timeout(cap, async {
        loop {
            let n = f.done.notified();
            if f.n.load(std::sync::atomic::Ordering::SeqCst) == 0 {
                return;
            }
            n.await;
        }
    })
    .await;
}

/// Routes are built here, inside the runtime: `routes::router` (proxy
/// group) starts its boot work and timers from it (`Handle::try_current`).
pub fn build_app(state: AppState) -> Router {
    build_app_counted(state, Arc::new(InFlight::default()))
}

fn build_app_counted(state: AppState, in_flight: Arc<InFlight>) -> Router {
    let api = routes::router(&state)
        .fallback(express::not_found)
        .method_not_allowed_fallback(express::not_found)
        .layer(from_fn(crate::body::early_limit_layer))
        .layer(from_fn_with_state(state.clone(), storage_format_layer))
        .layer(from_fn_with_state(state.clone(), statics::static_layer))
        .layer(from_fn_with_state(state.clone(), error_log_layer))
        .with_state(state);
    // Outer router: its layers run before routing.
    Router::new()
        .fallback_service(api)
        .layer(from_fn(express::express_layer))
        .layer(from_fn_with_state(in_flight, in_flight_layer))
        .layer(tower::util::MapRequestLayer::new(strip_trailing_slash))
}

async fn bind(cfg: &Config) -> Result<TcpListener, StartError> {
    match cfg.host.as_deref() {
        Some(host) => {
            let addr = format!("{}:{}", if host.contains(':') { format!("[{host}]") } else { host.to_string() }, cfg.port);
            TcpListener::bind(&addr).await.map_err(err("listen"))
        }
        None => {
            // Node's default: dual-stack on all interfaces.
            let sock = socket2::Socket::new(socket2::Domain::IPV6, socket2::Type::STREAM, Some(socket2::Protocol::TCP))
                .map_err(err("socket"))?;
            let _ = sock.set_only_v6(false);
            #[cfg(not(windows))]
            let _ = sock.set_reuse_address(true);
            let addr: SocketAddr = format!("[::]:{}", cfg.port).parse().unwrap();
            sock.bind(&addr.into()).map_err(err("listen"))?;
            sock.listen(511).map_err(err("listen"))?;
            sock.set_nonblocking(true).map_err(err("listen"))?;
            TcpListener::from_std(sock.into()).map_err(err("listen"))
        }
    }
}

/// Handle to a running server (for the Tauri shell / JNI / tests).
pub struct ServerHandle {
    pub port: u16,
    stop: watch::Sender<bool>,
    done: std::sync::mpsc::Receiver<()>,
    thread: Option<std::thread::JoinHandle<()>>,
}

impl ServerHandle {
    /// Request shutdown and wait (up to `timeout`) for flush + checkpoint.
    pub fn shutdown(mut self, timeout: Duration) -> bool {
        let _ = self.stop.send(true);
        let ok = self.done.recv_timeout(timeout).is_ok();
        if ok {
            if let Some(t) = self.thread.take() {
                let _ = t.join();
            }
        }
        ok
    }

    /// Ask for shutdown without waiting.
    pub fn request_shutdown(&self) {
        let _ = self.stop.send(true);
    }

    /// True while the background server thread has not exited.
    pub fn is_alive(&self) -> bool {
        self.thread.as_ref().is_some_and(|t| !t.is_finished())
    }
}

/// How long shutdown waits for card imports still unpacking.
const IMPORT_STOP_WAIT: Duration = Duration::from_secs(10);

/// Runtime sized for a single-user server: 2 worker threads, headroom in the
/// blocking pool so SQLite checkpoints, exports, and image decoding do not
/// starve health checks or foreground API requests.
pub fn runtime() -> std::io::Result<tokio::runtime::Runtime> {
    tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .max_blocking_threads(16)
        .thread_name("risupost")
        .thread_stack_size(1 << 20)
        .enable_all()
        .build()
}

/// Start on a dedicated thread with its own runtime; returns once listening.
pub fn start(cfg: Config) -> Result<ServerHandle, StartError> {
    let (stop_tx, stop_rx) = watch::channel(false);
    let (ready_tx, ready_rx) = std::sync::mpsc::channel::<Result<u16, StartError>>();
    let (done_tx, done_rx) = std::sync::mpsc::channel::<()>();
    let thread = std::thread::Builder::new()
        .name("risupost-server".into())
        .spawn(move || {
            let rt = match runtime() {
                Ok(rt) => rt,
                Err(e) => {
                    let _ = ready_tx.send(Err(StartError(format!("runtime: {e}"))));
                    return;
                }
            };
            rt.block_on(async move {
                let mut stop_rx = stop_rx;
                let shutdown = async move {
                    let _ = stop_rx.wait_for(|v| *v).await;
                };
                let _ = run(cfg, shutdown, |port| {
                    let _ = ready_tx.send(Ok(port));
                })
                .await
                .map_err(|e| {
                    log::error!("[Server] {e}");
                });
            });
            let _ = done_tx.send(());
        })
        .map_err(err("spawn server thread"))?;
    match ready_rx.recv() {
        Ok(Ok(port)) => Ok(ServerHandle { port, stop: stop_tx, done: done_rx, thread: Some(thread) }),
        Ok(Err(e)) => Err(e),
        Err(_) => Err(StartError("server thread ended before listening (see log)".into())),
    }
}

/// Run until `shutdown` resolves. `on_listening(port)` fires once bound.
pub async fn run<F>(cfg: Config, shutdown: F, on_listening: impl FnOnce(u16)) -> Result<(), StartError>
where
    F: std::future::Future<Output = ()> + Send + 'static,
{
    let t0 = std::time::Instant::now();
    let cfg_for_bind = cfg.clone();
    let state = tokio::task::spawn_blocking(move || init_state(cfg))
        .await
        .map_err(|e| StartError(format!("init: {e}")))??;
    let listener = bind(&cfg_for_bind).await?;
    let port = listener.local_addr().map(|a| a.port()).unwrap_or(cfg_for_bind.port);
    let in_flight = Arc::new(InFlight::default());
    let app = build_app_counted(state.clone(), in_flight.clone());
    let (app, browser) = if cfg_for_bind.host.as_deref() == Some("127.0.0.1")
        && state.auth.shell_enabled() && cfg_for_bind.env.contains_key("RISUPOST_MOBILE_BROWSER") {
        let (router, control) = crate::browser_server::attach(state.clone(), app);
        (router, Some(control))
    } else { (app, None) };
    #[cfg(feature = "personal-web")]
    let app = if let Some(origin) = cfg_for_bind.web_origin.as_deref() {
        crate::web_host::protect(app, state.clone(), port, origin)
    } else { app };

    // Notify callers only once the router and all sub-databases are built so
    // immediate GET / healthchecks (and Android pageServes) never stall on boot.
    log::info!("[Server] HTTP server is running.");
    log::info!("[Server] http://localhost:{port}/");
    log::debug!("[Server] ready in {:?}", t0.elapsed());
    on_listening(port);

    let (sig_tx, mut sig_rx) = watch::channel(false);

    // Defer non-critical cold-boot maintenance (temp backup sweep + row GC) so
    // it never blocks initial page load or /api/read.
    let maint_state = state.clone();
    let mut maint_stop = sig_rx.clone();
    let boot_maint_task = tokio::spawn(async move {
        if !maint_state.stopping.load(std::sync::atomic::Ordering::SeqCst) && !*maint_stop.borrow() {
            let backups = maint_state.backups_dir.lock_or_recover().clone();
            let _ = tokio::task::spawn_blocking(move || crate::routes::backup::sweep_stale_tmp(&backups)).await;
        }
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_secs(45)) => {},
            _ = maint_stop.wait_for(|v| *v) => return,
        }
        let _ = run_deferred_doc_gc(&maint_state).await;
    });

    // Periodic non-blocking WAL checkpoint so low-end flash storage does not
    // stall active readers or resume healthchecks every 5 minutes. TRUNCATE
    // still runs on idle background flush and graceful shutdown.
    let kv = state.kv.clone();
    let checkpoint_task = tokio::spawn(async move {
        let mut iv = tokio::time::interval(Duration::from_secs(5 * 60));
        iv.tick().await;
        loop {
            iv.tick().await;
            let kv = kv.clone();
            let _ = tokio::task::spawn_blocking(move || kv.checkpoint("PASSIVE")).await;
        }
    });

    let persist_task = tokio::spawn(persist_loop(state.clone()));
    let serve = axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(async move {
        shutdown.await;
        let _ = sig_tx.send(true);
    });
    // Stop as soon as handlers that are still running have answered (at
    // most 5 s); idle keep-alive connections and streaming bodies do not hold
    // the flush back. Writes in progress hold the storage queue, which the
    // flush below waits for anyway.
    let drain_cap = async move {
        let _ = sig_rx.wait_for(|v| *v).await;
        wait_in_flight(&in_flight, Duration::from_secs(5)).await;
    };
    let result = tokio::select! {
        r = serve.into_future() => r,
        _ = drain_cap => Ok(()),
    };
    if let Some(control) = browser { control.stop().await; }
    boot_maint_task.abort();
    checkpoint_task.abort();
    persist_task.abort();
    // Card imports run on threads of their own (not the blocking pool, which
    // the runtime's drop waited for): let them finish, then refuse their
    // writes, so nothing reaches the store after the final flush — a server
    // started again on this folder must be its only writer.
    let t = std::time::Instant::now();
    while state.import_threads.load(std::sync::atomic::Ordering::SeqCst) > 0 && t.elapsed() < IMPORT_STOP_WAIT {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    state.stopping.store(true, std::sync::atomic::Ordering::SeqCst);
    log::info!("[Server] flushing pending data...");
    flush_and_checkpoint(&state).await;
    result.map_err(err("serve"))
}

fn deferred_gc_blocked(state: &AppState) -> bool {
    use std::sync::atomic::Ordering;
    state.stopping.load(Ordering::SeqCst)
        || state.import_in_progress.load(Ordering::SeqCst)
        || state.account_import_blocking.load(Ordering::SeqCst)
        || state.import_threads.load(Ordering::SeqCst) > 0
}

/// Deferred cold-boot row GC (`boot_maint_task` after 45 s).
///
/// Serializes through `storage_queue` (`with_db`), skips while stopping or
/// while any import is active, never touches locked/future-format or legacy
/// folders, and verifies inside the write transaction that `doc/meta` is still
/// an active, usable supported row format so unreferenced blobs are never
/// collected during an in-flight import or migration.
pub(crate) async fn run_deferred_doc_gc(state: &AppState) -> bool {
    if deferred_gc_blocked(state) {
        return false;
    }
    if state.db.locked() || state.db.doc.kind() == crate::doc_store::DocKind::Legacy {
        return false;
    }
    let s = state.clone();
    state
        .with_db(move |ctx, _st| -> bool {
            if deferred_gc_blocked(&s) || ctx.locked() {
                return false;
            }
            let crate::doc_store::DocKind::Rows(expected_format) = ctx.doc.kind() else {
                return false;
            };
            if !crate::storage_format::ROW_FORMATS.contains(&expected_format) {
                return false;
            }
            match ctx.kv.tx(|c| -> rusqlite::Result<bool> {
                let Some(meta) = crate::doc_rows::read_meta(c)? else {
                    return Ok(false);
                };
                let format = meta
                    .get("format")
                    .and_then(|f| f.as_f64())
                    .filter(|f| f.fract() == 0.0 && *f >= 2.0 && *f <= u32::MAX as f64)
                    .map(|f| f as u32);
                let state_str = meta.get("state").and_then(|v| v.as_str());
                if state_str != Some("active") || format != Some(expected_format) {
                    return Ok(false);
                }
                if !crate::doc_rows::rows_usable(c)? {
                    return Ok(false);
                }
                crate::doc_rows::gc_all(c)?;
                Ok(true)
            }) {
                Ok(ran) => ran,
                Err(e) => {
                    log::warn!("[BootMaint] Deferred row GC failed: {e}");
                    false
                }
            }
        })
        .await
}

/// flushPendingDb + wal_checkpoint(TRUNCATE).
pub async fn flush_and_checkpoint(state: &AppState) {
    state
        .with_db(|ctx, st| {
            if let Err(e) = ctx.flush_pending(st) {
                log::error!("[Server] Flush error: {e}");
            }
            let _ = ctx.kv.checkpoint("TRUNCATE");
        })
        .await;
}

/// The debounced database.bin persist (`saveTimers[DB_HEX_KEY]`).
async fn persist_loop(state: AppState) {
    loop {
        let due = *state.db.persist_due.lock_or_recover();
        match due {
            None => state.db.persist_notify.notified().await,
            Some(d) => {
                let now = std::time::Instant::now();
                if d > now {
                    tokio::select! {
                        _ = tokio::time::sleep(d - now) => {},
                        _ = state.db.persist_notify.notified() => {},
                    }
                    continue;
                }
                state
                    .with_db(|ctx, st| {
                        let fire = matches!(*ctx.persist_due.lock_or_recover(), Some(d) if d <= std::time::Instant::now());
                        if fire {
                            *ctx.persist_due.lock_or_recover() = None;
                            let _ = ctx.write_pending(st, "database");
                            // On Android/iOS, drop the temporary serialized DB view, manifest cache,
                            // and auxiliary caches right after persisting a turn so peak RAM returns
                            // to the OS before LMK triggers.
                            #[cfg(any(target_os = "android", target_os = "ios"))]
                            {
                                let _ = ctx.release_derived(st);
                                let _ = ctx.manifests.clear_cache();
                                let _ = crate::memory::run_releasers();
                                let _ = ctx.kv.try_shrink_memory();
                                let _ = crate::memory::purge_os_allocator();
                            }
                        }
                    })
                    .await;
            }
        }
    }
}

#[cfg(test)]
mod poison_tests {
    //! 0.9.0 R8: a panic while a request holds a `std::sync::Mutex` poisons
    //! it. Before R8 every later `lock().unwrap()` on it panicked too, so
    //! the route stayed broken until restart; now the next request answers.
    use super::*;
    use axum::body::Body;
    use axum::extract::ConnectInfo;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    async fn call(app: &Router, method: &str, path: &str, token: Option<&str>, body: serde_json::Value) -> (u16, serde_json::Value) {
        let mut b = http::Request::builder().method(method).uri(path).header("content-type", "application/json").header("x-session-id", "poison-test");
        if let Some(t) = token {
            b = b.header("risu-auth", t);
        }
        let text = body.to_string();
        let mut req = b.header("content-length", text.len()).body(Body::from(text)).unwrap();
        req.extensions_mut().insert(ConnectInfo(SocketAddr::from(([127, 0, 0, 1], 50000))));
        let res = app.clone().oneshot(req).await.unwrap();
        let status = res.status().as_u16();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null))
    }

    /// Removes the data folder once the runtime (and with it every task
    /// still holding the database) is gone, also when an assert failed.
    struct Folder(std::path::PathBuf);
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_poisoned_lock_does_not_break_later_requests() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-poison-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(check(folder.0.clone()));
        drop(rt);
    }

    async fn check(dir: std::path::PathBuf) {
        let env = [("PORT", "0"), ("POCKETRISU_HOST", "127.0.0.1"), ("RISU_UPDATE_CHECK", "false"), ("RISU_TUNNEL_DISABLED", "true")]
            .into_iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        let cfg = Config::from_map(env, dir.clone());
        let state = tokio::task::spawn_blocking(move || init_state(cfg)).await.unwrap().expect("init");
        let app = build_app(state.clone());
        let pw = "0123456789abcdef";
        let (st, set) = call(&app, "POST", "/api/set_password", None, serde_json::json!({"password": pw})).await;
        assert_eq!(st, 200, "set_password: {set}");
        let (st, login) = call(&app, "POST", "/api/login", None, serde_json::json!({"password": pw})).await;
        assert_eq!(st, 200, "login: {login}");
        let token = login["token"].as_str().unwrap().to_string();

        // A holder panics with the backup-folder lock held (what a panicking
        // handler would leave behind).
        let s2 = state.clone();
        let held = std::thread::spawn(move || {
            let _g = s2.backups_dir.lock().unwrap();
            panic!("poison on purpose");
        })
        .join();
        assert!(held.is_err() && state.backups_dir.is_poisoned());

        let (st, got) = call(&app, "GET", "/api/backup/server/path", Some(&token), serde_json::Value::Null).await;
        assert_eq!(st, 200, "read after poison: {got}");
        assert_eq!(got["isDefault"], serde_json::Value::Bool(true));

        let next = dir.join("elsewhere");
        let (st, put) = call(&app, "PUT", "/api/backup/server/path", Some(&token), serde_json::json!({"path": next.to_string_lossy()})).await;
        assert_eq!(st, 200, "write after poison: {put}");
        let (st, got) = call(&app, "GET", "/api/backup/server/path", Some(&token), serde_json::Value::Null).await;
        assert_eq!(st, 200);
        assert_eq!(got["path"].as_str().map(std::path::PathBuf::from), Some(std::path::absolute(&next).unwrap()));
    }
}

#[cfg(test)]
mod boot_maint_gc_tests {
    use super::*;
    use crate::jsobj;
    use crate::value::Value;
    use std::sync::atomic::Ordering;

    struct Folder(std::path::PathBuf);
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn test_cfg(dir: &std::path::Path, format: &str) -> Config {
        let env = [
            ("PORT", "0"),
            ("POCKETRISU_HOST", "127.0.0.1"),
            ("RISU_UPDATE_CHECK", "false"),
            ("RISU_TUNNEL_DISABLED", "true"),
            ("RISUPOST_DOC_FORMAT", format),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
        Config::from_map(env, dir.to_path_buf())
    }

    fn insert_orphan_blob(kv: &Kv, hash: &str, data: &[u8]) {
        kv.tx(|c| {
            crate::doc_rows::ensure_tables(c)?;
            c.execute("INSERT OR REPLACE INTO doc_blobs (hash, size, data) VALUES (?, ?, ?)", rusqlite::params![hash, data.len() as i64, data])?;
            Ok(())
        })
        .unwrap();
    }

    fn blob_exists(kv: &Kv, hash: &str) -> bool {
        let c = kv.lock();
        c.query_row("SELECT 1 FROM doc_blobs WHERE hash = ?", [hash], |_| Ok(())).is_ok()
    }

    fn sample_doc() -> Value {
        jsobj! {
            "characters" => Value::from(vec![jsobj! {
                "chaId" => "c1",
                "name" => "Char 1",
                "chats" => Value::from(vec![jsobj! {
                    "id" => "h1",
                    "name" => "Chat 1",
                    "message" => Value::from(vec![jsobj! {"role" => "user", "data" => "hi", "chatId" => "m1", "time" => 1.0}])
                }])
            }]),
            "botPresets" => Value::from(vec![jsobj! {"id" => "p1", "name" => "Default"}]),
            "pluginCustomStorage" => Value::new_obj(),
            "language" => "ko"
        }
    }

    #[test]
    fn deferred_gc_collects_unreferenced_blobs_in_active_rows() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-gc-rows-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = init_state(test_cfg(&folder.0, "rows")).unwrap();
            assert!(matches!(state.db.doc.kind(), crate::doc_store::DocKind::Rows(2)));
            state.db.doc.write(&state.db.doc.prepare(&sample_doc())).unwrap();
            insert_orphan_blob(&state.kv, "orphan-blob-1", b"stale");
            assert!(blob_exists(&state.kv, "orphan-blob-1"));

            assert!(run_deferred_doc_gc(&state).await, "active rows folder runs deferred GC");
            assert!(!blob_exists(&state.kv, "orphan-blob-1"), "orphan blob collected");
            let rebuilt = state.db.doc.load_full_value(true).unwrap().expect("live doc intact");
            assert_eq!(rebuilt.get("characters").at(0).get("chaId").as_str(), Some("c1"));
        });
        drop(rt);
    }

    #[test]
    fn deferred_gc_skips_legacy_and_reverted_folders() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-gc-legacy-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            // Pure legacy folder: never collects doc_blobs.
            let state = init_state(test_cfg(&folder.0, "legacy")).unwrap();
            assert_eq!(state.db.doc.kind(), crate::doc_store::DocKind::Legacy);
            insert_orphan_blob(&state.kv, "legacy-orphan", b"keep");
            assert!(!run_deferred_doc_gc(&state).await, "legacy folder skips deferred GC");
            assert!(blob_exists(&state.kv, "legacy-orphan"), "legacy folder untouched");
        });
        drop(rt);

        // Rows folder reverted to legacy while running: DocSwitch flips to Legacy.
        let folder2 = Folder(std::env::temp_dir().join(format!("risupost-gc-revert-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder2.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = init_state(test_cfg(&folder2.0, "rows")).unwrap();
            state.db.doc.write(&state.db.doc.prepare(&sample_doc())).unwrap();
            state.with_db(|ctx, st| ctx.revert_to_legacy(st).unwrap()).await;
            assert_eq!(state.db.doc.kind(), crate::doc_store::DocKind::Legacy);
            insert_orphan_blob(&state.kv, "after-revert", b"keep");
            assert!(!run_deferred_doc_gc(&state).await, "reverted folder skips deferred GC");
            assert!(blob_exists(&state.kv, "after-revert"));
        });
        drop(rt);
    }

    #[test]
    fn deferred_gc_skips_locked_and_future_format_folders() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-gc-locked-{}", uuid::Uuid::new_v4())));
        let save = folder.0.join("save");
        std::fs::create_dir_all(&save).unwrap();
        {
            let kv = Kv::open(&save, 64 * 1024).unwrap();
            kv.set(crate::storage_format::DOC_META_KEY, br#"{"format":3,"state":"active","doc":true}"#).unwrap();
            insert_orphan_blob(&kv, "future-format-blob", b"format-3-data");
        }
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = init_state(test_cfg(&folder.0, "rows")).unwrap();
            assert!(state.db.locked(), "future format folder must be locked");
            assert!(!run_deferred_doc_gc(&state).await, "locked folder skips deferred GC");
            assert!(blob_exists(&state.kv, "future-format-blob"), "future format blob must not be deleted");
        });
        drop(rt);
    }

    #[test]
    fn deferred_gc_skips_during_inflight_migration_meta() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-gc-migrating-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = init_state(test_cfg(&folder.0, "rows")).unwrap();
            assert!(matches!(state.db.doc.kind(), crate::doc_store::DocKind::Rows(2)));
            insert_orphan_blob(&state.kv, "migrating-blob", b"staged-during-migration");
            state
                .kv
                .set(crate::storage_format::DOC_META_KEY, br#"{"format":2,"state":"migrating","rev":0,"doc":false}"#)
                .unwrap();

            assert!(!run_deferred_doc_gc(&state).await, "migrating state skips deferred GC");
            assert!(blob_exists(&state.kv, "migrating-blob"), "unreferenced blob preserved during migration");
        });
        drop(rt);
    }

    #[test]
    fn deferred_gc_respects_stopping_and_import_flags() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-gc-flags-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = init_state(test_cfg(&folder.0, "rows")).unwrap();
            state.db.doc.write(&state.db.doc.prepare(&sample_doc())).unwrap();
            insert_orphan_blob(&state.kv, "flag-blob", b"staged");

            state.import_in_progress.store(true, Ordering::SeqCst);
            assert!(!run_deferred_doc_gc(&state).await, "import_in_progress blocks GC");
            assert!(blob_exists(&state.kv, "flag-blob"));
            state.import_in_progress.store(false, Ordering::SeqCst);

            state.account_import_blocking.store(true, Ordering::SeqCst);
            assert!(!run_deferred_doc_gc(&state).await, "account_import_blocking blocks GC");
            assert!(blob_exists(&state.kv, "flag-blob"));
            state.account_import_blocking.store(false, Ordering::SeqCst);

            state.import_threads.store(1, Ordering::SeqCst);
            assert!(!run_deferred_doc_gc(&state).await, "import_threads > 0 blocks GC");
            assert!(blob_exists(&state.kv, "flag-blob"));
            state.import_threads.store(0, Ordering::SeqCst);

            state.stopping.store(true, Ordering::SeqCst);
            assert!(!run_deferred_doc_gc(&state).await, "stopping blocks GC");
            assert!(blob_exists(&state.kv, "flag-blob"));
            state.stopping.store(false, Ordering::SeqCst);

            assert!(run_deferred_doc_gc(&state).await, "GC runs once all blockers clear");
            assert!(!blob_exists(&state.kv, "flag-blob"));
        });
        drop(rt);
    }

    #[test]
    fn deferred_gc_waits_for_storage_queue_and_rechecks_flags() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-gc-queue-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = init_state(test_cfg(&folder.0, "rows")).unwrap();
            state.db.doc.write(&state.db.doc.prepare(&sample_doc())).unwrap();
            insert_orphan_blob(&state.kv, "queued-blob", b"in-flight");

            // Hold storage_queue so deferred GC must wait rather than racing on SQLite.
            let q = state.storage_queue.clone().lock_owned().await;
            let s2 = state.clone();
            let gc_task = tokio::spawn(async move { run_deferred_doc_gc(&s2).await });
            tokio::time::sleep(Duration::from_millis(40)).await;
            assert!(!gc_task.is_finished(), "deferred GC must wait on storage_queue");
            assert!(blob_exists(&state.kv, "queued-blob"), "blob not collected while queue held");

            // An import starts before the queue is released: deferred GC must recheck under the queue and skip.
            state.import_in_progress.store(true, Ordering::SeqCst);
            drop(q);
            assert!(!gc_task.await.unwrap(), "deferred GC skips after rechecking import_in_progress under storage_queue");
            assert!(blob_exists(&state.kv, "queued-blob"), "blob preserved when import started before queue acquired");
        });
        drop(rt);
    }
}
