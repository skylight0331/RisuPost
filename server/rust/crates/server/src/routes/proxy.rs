//! 묶음 G/H route table: /proxy*, /proxy-stream-jobs (+ WS),
//! /api/model-jobs*, /api/pending-sends*, google service-account token,
//! /api/logs, /api/request-logs*. Module state rides in an `Extension` so the
//! shared `AppState` stays untouched; boot work (DB open, "server restart"
//! failing of running jobs, request-log rotation) happens in [`router`].

use crate::body::{self, ReqBody};
use crate::express::{self, Resp};
use crate::jscoerce::Query;
use crate::logs_db::{self, LogsDb};
use crate::model_jobs::ModelJobs;
use crate::proxy::{self, ProxyCtx};
use crate::proxy_stream::ProxyStreamJobs;
use crate::request_logs::{ReqFilter, RequestLogs, UsageFilter};
use crate::state::{ActiveOpts, AppState};
use axum::extract::ws::WebSocketUpgrade;
use axum::extract::{ConnectInfo, Path, Request, State};
use axum::routing::{get, post};
use axum::{Extension, Router};
use serde_json::{json, Map, Value};
use std::net::SocketAddr;
use std::sync::{Arc, Weak};

pub struct G4 {
    pub logs: Option<Arc<LogsDb>>,
    pub request_logs: Option<Arc<RequestLogs>>,
    pub model_jobs: Option<Arc<ModelJobs>>,
    pub streams: Arc<ProxyStreamJobs>,
    pub proxy: Arc<ProxyCtx>,
}

type G = Extension<Arc<G4>>;

fn open_or_log<T>(what: &str, r: rusqlite::Result<T>) -> Option<Arc<T>> {
    match r {
        Ok(v) => Some(Arc::new(v)),
        Err(e) => {
            log::error!("[Server] {what}: {e}");
            None
        }
    }
}

pub fn router(state: &AppState) -> Router<AppState> {
    let save = state.cfg.save_dir();
    let logs = match LogsDb::for_save_dir(&save) {
        Ok(l) => Some(l),
        Err(e) => {
            log::error!("[Server] save/logs.db: {e}");
            None
        }
    };
    let g = Arc::new(G4 {
        proxy: Arc::new(ProxyCtx { logs: logs.clone(), authcode_path: save.join("__authcode") }),
        logs,
        request_logs: open_or_log("save/request-logs.db", RequestLogs::open(&save)),
        model_jobs: open_or_log("save/model-jobs.db", ModelJobs::open(&save)),
        streams: Arc::new(ProxyStreamJobs::default()),
    });
    {
        let w: Weak<G4> = Arc::downgrade(&g);
        crate::memory::add_releaser(move || match w.upgrade() {
            Some(g) => {
                if let Some(rl) = &g.request_logs {
                    rl.try_shrink_memory();
                }
                if let Some(mj) = &g.model_jobs {
                    mj.try_shrink_memory();
                }
                true
            }
            None => false,
        });
    }
    if let Ok(rt) = tokio::runtime::Handle::try_current() {
        let w: Weak<G4> = Arc::downgrade(&g);
        rt.spawn(async move {
            // Defer cold-boot log rotation and terminal job pruning past initial page load.
            let w_init = w.clone();
            tokio::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(20)).await;
                let Some(g) = w_init.upgrade() else { return };
                if let Some(rl) = g.request_logs.clone() {
                    let _ = tokio::task::spawn_blocking(move || rl.rotate_now()).await;
                }
                if let Some(m) = g.model_jobs.clone() {
                    let _ = tokio::task::spawn_blocking(move || m.cleanup_terminal()).await;
                }
            });
            let mut gc = tokio::time::interval(crate::proxy_stream::GC_INTERVAL);
            let mut cleanup = tokio::time::interval(crate::model_jobs::CLEANUP_INTERVAL);
            gc.tick().await;
            cleanup.tick().await;
            loop {
                tokio::select! {
                    _ = gc.tick() => {
                        let Some(g) = w.upgrade() else { return };
                        g.streams.gc();
                    }
                    _ = cleanup.tick() => {
                        let Some(g) = w.upgrade() else { return };
                        if let Some(m) = g.model_jobs.clone() {
                            let _ = tokio::task::spawn_blocking(move || m.cleanup_terminal()).await;
                        }
                    }
                }
            }
        });
    }
    Router::new()
        .route("/proxy", get(proxy_any).post(proxy_any).put(proxy_any).patch(proxy_any).delete(proxy_any))
        .route("/proxy2", get(proxy_any).post(proxy_any).put(proxy_any).patch(proxy_any).delete(proxy_any))
        .route("/hub-proxy/", get(hub).post(hub))
        .route("/hub-proxy/{*rest}", get(hub).post(hub))
        .route("/proxy-stream-jobs", post(stream_create))
        .route("/proxy-stream-jobs/{job_id}", axum::routing::delete(stream_delete))
        .route("/proxy-stream-jobs/{job_id}/ws", get(stream_ws))
        .route("/api/model-jobs", post(mj_create).get(mj_list))
        .route("/api/model-jobs/{id}/stream", get(mj_stream))
        .route("/api/model-jobs/{id}", get(mj_get).delete(mj_delete))
        .route("/api/model-jobs/{id}/claim", post(mj_claim))
        .route("/api/pending-sends", post(ps_register).get(ps_list))
        .route("/api/pending-sends/{chat_id}", axum::routing::delete(ps_clear))
        .route("/api/pending-sends/{chat_id}/claim", post(ps_claim))
        .route("/api/model-preset/google-service-account/token", post(google_token))
        .route("/api/logs", post(logs_post).get(logs_get).delete(logs_delete))
        .route("/api/request-logs", post(rl_post).get(rl_get).delete(rl_delete))
        .route("/api/request-logs/usage", get(rl_usage))
        .route("/api/request-logs/stats", get(rl_stats))
        .route("/api/request-logs/{id}", get(rl_one))
        .layer(Extension(g))
}

/// Express error middleware: 500 `{error}` + logs.db `express` row.
fn internal(g: &G4, method: &str, path: &str, e: impl std::fmt::Display) -> Resp {
    let msg = e.to_string();
    if let Some(l) = &g.logs {
        l.server("error", "express", &format!("{method} {path} — {msg}"), Some(&msg));
    }
    express::json(500, &json!({"error": msg}))
}

fn missing(what: &str) -> Resp {
    express::json(500, &json!({"error": format!("{what} is unavailable")}))
}

async fn json_body(req: Request) -> Result<Value, Resp> {
    let (parts, b) = req.into_parts();
    Ok(match body::parse(&parts.headers, b).await? {
        ReqBody::Json(v) => v,
        ReqBody::Empty => Value::Object(Map::new()),
        ReqBody::Text(t) => Value::String(t),
        // A Buffer: no JSON properties.
        ReqBody::Raw(_) => Value::Object(Map::new()),
    })
}

fn obj_of(v: &Value) -> Map<String, Value> {
    v.as_object().cloned().unwrap_or_default()
}

// ── proxy ──

async fn proxy_any(State(s): State<AppState>, Extension(g): G, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    proxy::reverse_proxy(s, g.proxy.clone(), crate::state::client_ip(addr), req).await
}

async fn hub(Extension(g): G, req: Request) -> Resp {
    proxy::hub_proxy(proxy::HUB_URL, g.proxy.clone(), req).await
}

async fn google_token(State(s): State<AppState>, req: Request) -> Resp {
    proxy::google_sa_token(s, req).await
}

// ── proxy-stream-jobs ──

async fn stream_create(State(s): State<AppState>, Extension(g): G, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let b = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    g.streams.create(&b, crate::state::client_ip(addr))
}

async fn stream_delete(State(s): State<AppState>, Extension(g): G, Path(job_id): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    g.streams.delete(&job_id)
}

async fn stream_ws(State(s): State<AppState>, Extension(g): G, Path(job_id): Path<String>, req: Request) -> Resp {
    use axum::extract::FromRequestParts;
    let (mut parts, _) = req.into_parts();
    let q = Query::parse(parts.uri.query());
    let query_auth = q.str("risu-auth").map(str::to_string);
    let header_auth = crate::state::header_str(&parts.headers, "risu-auth").map(str::to_string);
    let path = parts.uri.path().to_string();
    // Not an upgrade: Express answers the plain GET (no such route → 404).
    let Ok(ws) = WebSocketUpgrade::from_request_parts(&mut parts, &s).await else {
        return express::error_page(404, &format!("Cannot GET {path}"));
    };
    g.streams.upgrade(&s, ws, job_id, query_auth, header_auth, parts.extensions.remove::<crate::browser_server::BrowserStop>())
}

// ── model jobs ──

async fn mj_create(State(s): State<AppState>, Extension(g): G, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(m) = g.model_jobs.clone() else { return missing("save/model-jobs.db") };
    let b = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    match m.create(obj_of(&b)).await {
        Ok(id) => express::ok_json(json!({"jobId": id})),
        Err((st, body)) => express::json(st, &body),
    }
}

async fn mj_list(State(s): State<AppState>, Extension(g): G, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(m) = g.model_jobs.clone() else { return missing("save/model-jobs.db") };
    let q = Query::parse(req.uri().query());
    let filter = if q.truthy("active") {
        Some(true)
    } else if q.truthy("unclaimed") {
        Some(false)
    } else {
        None
    };
    let Some(active) = filter else {
        return express::json(400, &json!({"error": "active=1 or unclaimed=1 filter is required"}));
    };
    match tokio::task::spawn_blocking(move || m.list_jobs(active)).await {
        Ok(Ok(jobs)) => express::ok_json(json!({"jobs": jobs})),
        Ok(Err(e)) => internal(&g, "GET", "/api/model-jobs", e),
        Err(e) => internal(&g, "GET", "/api/model-jobs", e),
    }
}

async fn mj_stream(State(s): State<AppState>, Extension(g): G, Path(id): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(m) = g.model_jobs.clone() else { return missing("save/model-jobs.db") };
    m.stream(id).await
}

async fn mj_get(State(s): State<AppState>, Extension(g): G, Path(id): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(m) = g.model_jobs.clone() else { return missing("save/model-jobs.db") };
    match tokio::task::spawn_blocking(move || m.get_job(&id)).await {
        Ok(Ok(Some(j))) => express::ok_json(j),
        Ok(Ok(None)) => express::json(404, &json!({"error": "Job not found"})),
        Ok(Err(e)) => internal(&g, "GET", req.uri().path(), e),
        Err(e) => internal(&g, "GET", req.uri().path(), e),
    }
}

async fn mj_claim(State(s): State<AppState>, Extension(g): G, Path(id): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(m) = g.model_jobs.clone() else { return missing("save/model-jobs.db") };
    match tokio::task::spawn_blocking(move || m.claim_job(&id)).await {
        Ok(Ok((st, b))) => express::json(st, &b),
        Ok(Err(e)) => internal(&g, "POST", req.uri().path(), e),
        Err(e) => internal(&g, "POST", req.uri().path(), e),
    }
}

async fn mj_delete(State(s): State<AppState>, Extension(g): G, Path(id): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(m) = g.model_jobs.clone() else { return missing("save/model-jobs.db") };
    match tokio::task::spawn_blocking(move || m.delete_job(&id)).await {
        Ok(Ok((st, b))) => express::json(st, &b),
        Ok(Err(e)) => internal(&g, "DELETE", req.uri().path(), e),
        Err(e) => internal(&g, "DELETE", req.uri().path(), e),
    }
}

async fn ps_register(State(s): State<AppState>, Extension(g): G, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(m) = g.model_jobs.clone() else { return missing("save/model-jobs.db") };
    let b = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    match tokio::task::spawn_blocking(move || m.register_pending(&b)).await {
        Ok(Ok((st, b))) => express::json(st, &b),
        Ok(Err(e)) => internal(&g, "POST", "/api/pending-sends", e),
        Err(e) => internal(&g, "POST", "/api/pending-sends", e),
    }
}

async fn ps_list(State(s): State<AppState>, Extension(g): G, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(m) = g.model_jobs.clone() else { return missing("save/model-jobs.db") };
    match tokio::task::spawn_blocking(move || m.list_pending()).await {
        Ok(Ok(v)) => express::ok_json(json!({"pendingSends": v})),
        Ok(Err(e)) => internal(&g, "GET", "/api/pending-sends", e),
        Err(e) => internal(&g, "GET", "/api/pending-sends", e),
    }
}

async fn ps_clear(State(s): State<AppState>, Extension(g): G, Path(chat_id): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(m) = g.model_jobs.clone() else { return missing("save/model-jobs.db") };
    match tokio::task::spawn_blocking(move || m.clear_pending(&chat_id)).await {
        Ok(Ok(_)) => express::ok_json(json!({"success": true})),
        Ok(Err(e)) => internal(&g, "DELETE", req.uri().path(), e),
        Err(e) => internal(&g, "DELETE", req.uri().path(), e),
    }
}

async fn ps_claim(State(s): State<AppState>, Extension(g): G, Path(chat_id): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(m) = g.model_jobs.clone() else { return missing("save/model-jobs.db") };
    match tokio::task::spawn_blocking(move || m.clear_pending(&chat_id)).await {
        Ok(Ok(n)) => express::ok_json(json!({"claimed": n > 0})),
        Ok(Err(e)) => internal(&g, "POST", req.uri().path(), e),
        Err(e) => internal(&g, "POST", req.uri().path(), e),
    }
}

// ── /api/logs ──

async fn logs_post(State(s): State<AppState>, Extension(g): G, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(l) = g.logs.clone() else { return missing("save/logs.db") };
    let b = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let n = match &b {
        Value::Array(a) => a.len(),
        _ => 1,
    };
    if n == 0 {
        return express::ok_json(json!({"success": true, "written": 0}));
    }
    if n > logs_db::MAX_BATCH_SIZE {
        return express::json(413, &json!({"error": format!("too many entries (max {})", logs_db::MAX_BATCH_SIZE)}));
    }
    let entries = logs_db::entries_from_body(&b);
    match tokio::task::spawn_blocking(move || l.add_batch(&entries)).await {
        Ok(Ok(w)) => express::ok_json(json!({"success": true, "written": w})),
        Ok(Err(e)) => internal(&g, "POST", "/api/logs", e),
        Err(e) => internal(&g, "POST", "/api/logs", e),
    }
}

async fn logs_get(State(s): State<AppState>, Extension(g): G, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(l) = g.logs.clone() else { return missing("save/logs.db") };
    let q = Query::parse(req.uri().query());
    let f = logs_db::Filter {
        level: q.str("level").map(str::to_string),
        origin: q.str("origin").map(str::to_string),
        since: q.num("since"),
        exclude_levels: q.csv("exclude_levels"),
        exclude_origins: q.csv("exclude_origins"),
        exclude_background: q.str("exclude_background") == Some("1"),
    };
    let (before, limit) = (q.num("before_id"), q.num("limit"));
    match tokio::task::spawn_blocking(move || l.query(&f, before, limit)).await {
        Ok(Ok(v)) => express::ok_json(v),
        Ok(Err(e)) => internal(&g, "GET", "/api/logs", e),
        Err(e) => internal(&g, "GET", "/api/logs", e),
    }
}

async fn logs_delete(State(s): State<AppState>, Extension(g): G, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let Some(l) = g.logs.clone() else { return missing("save/logs.db") };
    match tokio::task::spawn_blocking(move || l.clear()).await {
        Ok(Ok(())) => express::ok_json(json!({"success": true})),
        Ok(Err(e)) => internal(&g, "DELETE", "/api/logs", e),
        Err(e) => internal(&g, "DELETE", "/api/logs", e),
    }
}

// ── /api/request-logs ──

async fn rl_post(State(s): State<AppState>, Extension(g): G, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(rl) = g.request_logs.clone() else { return missing("save/request-logs.db") };
    let b = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    match tokio::task::spawn_blocking(move || rl.add_from_body(&b)).await {
        Ok(Ok(w)) => express::ok_json(json!({"success": true, "written": w})),
        Ok(Err(e)) => internal(&g, "POST", "/api/request-logs", e),
        Err(e) => internal(&g, "POST", "/api/request-logs", e),
    }
}

async fn rl_get(State(s): State<AppState>, Extension(g): G, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(rl) = g.request_logs.clone() else { return missing("save/request-logs.db") };
    let q = Query::parse(req.uri().query());
    let f = ReqFilter::from_query(&q);
    let (before, limit, bodies) = (q.num("before_id"), q.num("limit"), q.str("bodies") == Some("1"));
    match tokio::task::spawn_blocking(move || rl.query(&f, before, limit, bodies)).await {
        Ok(Ok(v)) => express::ok_json(v),
        Ok(Err(e)) => internal(&g, "GET", "/api/request-logs", e),
        Err(e) => internal(&g, "GET", "/api/request-logs", e),
    }
}

async fn rl_usage(State(s): State<AppState>, Extension(g): G, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(rl) = g.request_logs.clone() else { return missing("save/request-logs.db") };
    let f = UsageFilter::from_query(&Query::parse(req.uri().query()));
    match tokio::task::spawn_blocking(move || rl.usage(&f)).await {
        Ok(Ok(v)) => express::ok_json(v),
        Ok(Err(e)) => internal(&g, "GET", "/api/request-logs/usage", e),
        Err(e) => internal(&g, "GET", "/api/request-logs/usage", e),
    }
}

async fn rl_stats(State(s): State<AppState>, Extension(g): G, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(rl) = g.request_logs.clone() else { return missing("save/request-logs.db") };
    match tokio::task::spawn_blocking(move || rl.stats()).await {
        Ok(Ok(v)) => express::ok_json(v),
        Ok(Err(e)) => internal(&g, "GET", "/api/request-logs/stats", e),
        Err(e) => internal(&g, "GET", "/api/request-logs/stats", e),
    }
}

async fn rl_one(State(s): State<AppState>, Extension(g): G, Path(id): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Some(rl) = g.request_logs.clone() else { return missing("save/request-logs.db") };
    let n = crate::jscoerce::number_from_str(&id);
    match tokio::task::spawn_blocking(move || rl.get(n)).await {
        Ok(Ok(Some(v))) => express::ok_json(json!({"success": true, "content": v})),
        Ok(Ok(None)) => express::json(404, &json!({"error": "not found"})),
        Ok(Err(e)) => internal(&g, "GET", req.uri().path(), e),
        Err(e) => internal(&g, "GET", req.uri().path(), e),
    }
}

async fn rl_delete(State(s): State<AppState>, Extension(g): G, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let Some(rl) = g.request_logs.clone() else { return missing("save/request-logs.db") };
    let usage = Query::parse(req.uri().query()).str("usage") == Some("1");
    match tokio::task::spawn_blocking(move || rl.clear(usage)).await {
        Ok(Ok(())) => express::ok_json(json!({"success": true})),
        Ok(Err(e)) => internal(&g, "DELETE", "/api/request-logs", e),
        Err(e) => internal(&g, "DELETE", "/api/request-logs", e),
    }
}
