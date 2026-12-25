//! 묶음 L (+ termux-notify): features RisuPost's shells switch off, answered
//! like the Node server — `/api/update-check`, `/api/public-stats`,
//! `/api/supporters`, `/api/self-update`, `/api/tunnel/*`,
//! `/api/termux-notify`. The update worker is only contacted when the update
//! check is enabled (never in the shells: `RISU_UPDATE_CHECK=false`), except
//! `/api/public-stats`, which Node always proxies.

use crate::lock::LockExt;
use crate::body::{self, JsBody};
use crate::express::{self, Resp};
use crate::jscoerce::Query;
use crate::proxy::{fetch, fetch_client, FetchBody};
use crate::state::AppState;
use crate::value::Value;
use axum::extract::{ConnectInfo, Request, State};
use axum::http::Method;
use axum::routing::{get, post};
use axum::Router;
use serde_json::json;
use std::net::SocketAddr;
use std::sync::Mutex;

const DEFAULT_UPDATE_URL: &str = "https://risu-update-worker.nodridan.workers.dev/check";

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/update-check", get(update_check))
        .route("/api/public-stats", get(public_stats))
        .route("/api/supporters", get(supporters))
        .route("/api/self-update", post(self_update))
        .route("/api/tunnel/status", get(tunnel_status))
        .route("/api/tunnel/start", post(tunnel_start))
        .route("/api/tunnel/stop", post(tunnel_stop))
        .route("/api/termux-notify", post(termux_notify))
        .route("/api/dev-debug", get(dev_debug_get).post(dev_debug_post))
}

fn update_url(s: &AppState) -> String {
    s.cfg.env.get("RISU_UPDATE_URL").filter(|v| !v.is_empty()).cloned().unwrap_or_else(|| DEFAULT_UPDATE_URL.to_string())
}

/// `url.replace(/\/check$/, suffix)`.
fn sibling(url: &str, suffix: &str) -> String {
    match url.strip_suffix("/check") {
        Some(b) => format!("{b}{suffix}"),
        None => url.to_string(),
    }
}

/// getCurrentVersion: APP_ROOT/package.json `version`, re-read per call.
fn current_version(s: &AppState) -> String {
    std::fs::read(s.cfg.app_root.join("package.json"))
        .ok()
        .and_then(|b| crate::jsjson::parse(&b).ok())
        .and_then(|v| v.get("version").as_str().filter(|v| !v.is_empty()).map(str::to_string))
        .unwrap_or_else(|| "0.0.0".into())
}

/// server.cjs `deploymentType` (decided from the data folder = Node's cwd).
pub fn deployment_type(s: &AppState) -> &'static str {
    let d = &s.cfg.data_dir;
    if d.join(".portable").exists() {
        return "portable";
    }
    if d.join(".git").exists() {
        return "git";
    }
    if std::path::Path::new("/.dockerenv").exists() {
        return "docker";
    }
    if let Ok(cg) = std::fs::read_to_string("/proc/1/cgroup") {
        if cg.contains("docker") || cg.contains("containerd") {
            return "docker";
        }
    }
    if std::env::consts::OS == "android" {
        return "termux";
    }
    "unknown"
}

/// `process.platform`.
pub fn node_platform() -> &'static str {
    match std::env::consts::OS {
        "windows" => "win32",
        "macos" => "darwin",
        o => o,
    }
}

fn node_arch() -> &'static str {
    match std::env::consts::ARCH {
        "x86_64" => "x64",
        "aarch64" => "arm64",
        "x86" => "ia32",
        a => a,
    }
}

fn has_self_update_asset() -> bool {
    matches!(node_platform(), "win32" | "linux" | "darwin")
}

/// GET `url` like `fetch(url)` + `r.json()`. Err(None) = network/parse failure,
/// Err(Some(status)) = non-2xx.
async fn fetch_json(url: &str) -> Result<Value, Option<u16>> {
    let u = url::Url::parse(url).map_err(|_| None)?;
    let r = fetch(fetch_client(), Method::GET, u, Vec::new(), FetchBody::None).await.map_err(|_| None)?;
    if !r.status().is_success() {
        return Err(Some(r.status().as_u16()));
    }
    let b = r.bytes().await.map_err(|_| None)?;
    crate::jsjson::parse(&b).map_err(|_| None)
}

async fn update_check(State(s): State<AppState>, req: Request) -> Resp {
    let version = current_version(&s);
    let dt = deployment_type(&s);
    if !s.cfg.update_check {
        return express::ok_json(json!({
            "currentVersion": version, "hasUpdate": false, "severity": "none", "disabled": true,
            "deploymentType": dt, "canSelfUpdate": false
        }));
    }
    // fetchLatestRelease
    let q = Query::parse(req.uri().query());
    // (the serializer is not Send: finish it before the first await)
    let qs = {
    let mut ser = url::form_urlencoded::Serializer::new(String::new());
    ser.append_pair("v", &version)
        .append_pair("d", dt)
        .append_pair("os", &format!("{}-{}", node_platform(), node_arch()))
        .append_pair("id", &s.auth.instance_id);
    if q.truthy("lang") {
        let lang = q.0.iter().find(|(k, _)| k == "lang").map(|(_, v)| v.join(",")).unwrap_or_default();
        ser.append_pair("l", &crate::jscoerce::slice_utf16(&lang, 16));
    }
    ser.finish()
    };
    let url = format!("{}?{}", update_url(&s), qs);
    let fetched = fetch_json(&url).await.ok();
    let mut resp = match fetched {
        Some(v @ Value::Obj(_)) => v,
        _ => {
            let mut o = crate::value::Obj::new();
            o.insert("currentVersion", Value::str(&version));
            o.insert("hasUpdate", Value::Bool(false));
            o.insert("severity", Value::str("none"));
            Value::from(o)
        }
    };
    let can = dt == "portable" && resp.get("hasUpdate").truthy() && !resp.get("manualOnly").truthy() && has_self_update_asset();
    resp.set("deploymentType", Value::str(dt));
    resp.set("canSelfUpdate", Value::Bool(can));
    express::json_value(200, &resp)
}

async fn public_stats(State(s): State<AppState>) -> Resp {
    match fetch_json(&sibling(&update_url(&s), "/api/public-stats")).await {
        Ok(v) => express::json_value(200, &v),
        Err(Some(st)) => express::json(st, &json!({"error": "upstream error"})),
        Err(None) => express::json(502, &json!({"error": "fetch failed"})),
    }
}

static SUPPORTERS_CACHE: Mutex<Option<(i64, Value)>> = Mutex::new(None);

async fn supporters(State(s): State<AppState>) -> Resp {
    if !s.cfg.update_check {
        return express::ok_json(json!({"disabled": true, "supporters": [], "tiers": []}));
    }
    let now = crate::auth::now_ms();
    if let Some((at, v)) = SUPPORTERS_CACHE.lock_or_recover().clone() {
        if now - at < 60_000 {
            return express::json_value(200, &v);
        }
    }
    let base = update_url(&s);
    match fetch_json(&sibling(&base, "/supporters")).await {
        Ok(mut v) => {
            v.set("nameUrl", Value::str(&sibling(&base, "/patreon/name")));
            *SUPPORTERS_CACHE.lock_or_recover() = Some((now, v.clone()));
            express::json_value(200, &v)
        }
        Err(Some(st)) => express::json(st, &json!({"error": "upstream error"})),
        Err(None) => express::json(502, &json!({"error": "fetch failed"})),
    }
}

async fn self_update(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    if deployment_type(&s) != "portable" {
        return express::json(400, &json!({"error": "Self-update is only available for portable deployments"}));
    }
    crate::state::not_ported("self-update (portable builds only)")
}

async fn tunnel_status(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    express::ok_json(json!({
        "disabled": s.cfg.tunnel_disabled, "status": "off", "url": null, "error": null, "platform": node_platform()
    }))
}

async fn tunnel_start(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    if s.cfg.tunnel_disabled {
        return express::json(403, &json!({"error": "Tunnel is disabled via RISU_TUNNEL_DISABLED"}));
    }
    crate::state::not_ported("cloudflared tunnel")
}

async fn tunnel_stop(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    express::ok_json(json!({"status": "off"}))
}

async fn termux_notify(State(s): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    if !crate::state::is_loopback(addr, req.headers()) {
        return express::json(403, &json!({"error": "localhost only"}));
    }
    let Some(prefix) = s.cfg.env.get("PREFIX").filter(|p| !p.is_empty()).cloned() else {
        return express::json(503, &json!({"error": "Termux environment not available"}));
    };
    let bin = std::path::Path::new(&prefix).join("bin").join("termux-notification");
    if !bin.exists() {
        return express::json(503, &json!({"error": "termux-notification not installed"}));
    }
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::Undefined,
        Err(r) => return r,
    };
    let ms = crate::jscoerce::js_number(body.get("elapsedMs"));
    let elapsed = if ms.is_finite() { format!("{:.1}s", ms / 1000.0) } else { "time unavailable".into() };
    let character = body.get("character").as_str().map(|c| crate::jscoerce::slice_utf16(c.trim(), 80)).unwrap_or_default();
    let title = if character.is_empty() { "PocketRisu".to_string() } else { format!("PocketRisu · {character}") };
    let content = format!("Response complete · {elapsed}");
    let status = tokio::task::spawn_blocking(move || {
        std::process::Command::new(bin)
            .args(["--id", "8472", "--title", &title, "--content", &content, "--priority", "high", "--sound"])
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .status()
    })
    .await
    .unwrap_or_else(|e| Err(std::io::Error::other(e.to_string())));
    match status {
        Ok(st) => express::json(if st.success() { 200 } else { 500 }, &json!({"ok": st.success()})),
        Err(e) => {
            log::error!("[TermuxNotify] {e}");
            express::json(500, &json!({"error": "notification failed"}))
        }
    }
}

async fn dev_debug_get(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    express::ok_json(json!({ "enabled": s.is_dev_debug() }))
}

async fn dev_debug_post(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::Undefined,
        Err(r) => return r,
    };
    let enabled = matches!(body.get("enabled"), Value::Bool(true));
    s.dev_debug.store(enabled, std::sync::atomic::Ordering::Relaxed);
    express::ok_json(json!({ "ok": true, "enabled": enabled }))
}
