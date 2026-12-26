//! 인증 묶음: test_auth, login, shell-login, token/refresh, session*, set_password, crypto.

use crate::body::{self, ReqBody};
use crate::express::{self, Resp};
use crate::state::{client_ip, header_str, is_loopback, parse_session_cookie, AppState};
use axum::extract::{ConnectInfo, Request, State};
use axum::http::HeaderValue;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::net::SocketAddr;

/// express-rate-limit (shared by login and shell-login): draft-6 headers,
/// 429 + Retry-After when exceeded.
fn rate_limit(s: &AppState, addr: SocketAddr) -> (Vec<(&'static str, String)>, Option<Resp>) {
    let info = s.auth.limiter.hit(client_ip(addr));
    let mut h = vec![
        ("ratelimit-policy", format!("{};w={}", info.limit, s.auth.limiter.window_ms / 1000)),
        ("ratelimit-limit", info.limit.to_string()),
        ("ratelimit-remaining", info.remaining.to_string()),
        ("ratelimit-reset", info.reset_secs.to_string()),
    ];
    if info.exceeded {
        h.push(("retry-after", info.reset_secs.to_string()));
        let r = express::json(429, &json!({"error": "Too many attempts. Please wait and try again later."}));
        return (h.clone(), Some(with_headers(r, &h)));
    }
    (h, None)
}

fn with_headers(mut r: Resp, h: &[(&'static str, String)]) -> Resp {
    for (k, v) in h {
        if let Ok(v) = HeaderValue::from_str(v) {
            r.headers_mut().insert(*k, v);
        }
    }
    r
}

pub async fn test_auth(State(s): State<AppState>, req: Request) -> Resp {
    if !s.auth.has_password() {
        return express::ok_json(json!({"status": "unset"}));
    }
    let h = req.headers();
    if s.auth.check_jwt(header_str(h, "risu-auth"), false).is_ok()
        || s.auth.session_valid(parse_session_cookie(h).as_deref())
    {
        return express::ok_json(json!({"status": "success", "token": s.auth.create_jwt()}));
    }
    express::ok_json(json!({"status": "incorrect"}))
}

pub async fn login(State(s): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    // express.json runs before the route limiter: a parse error is not a hit.
    let (parts, b) = req.into_parts();
    let body = match body::parse(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let (hdrs, blocked) = rate_limit(&s, addr);
    if let Some(r) = blocked {
        return r;
    }
    let r = if !s.auth.has_password() {
        express::json(400, &json!({"error": "Password not set"}))
    } else if body.str_field("password").map(|p| s.auth.password_matches(p)).unwrap_or(false) {
        express::ok_json(json!({"status": "success", "token": s.auth.create_jwt()}))
    } else {
        express::json(400, &json!({"error": "Password incorrect"}))
    };
    with_headers(r, &hdrs)
}

pub async fn shell_login(State(s): State<AppState>, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    // express.json runs before the route limiter: a parse error is not a hit.
    let (parts, b) = req.into_parts();
    let body = match body::parse(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let (hdrs, blocked) = rate_limit(&s, addr);
    if let Some(r) = blocked {
        return r;
    }
    let given = body.str_field("token").unwrap_or("");
    if !is_loopback(addr, &parts.headers) || !s.auth.shell_token_matches(given) {
        return with_headers(express::json(403, &json!({"error": "Shell login refused"})), &hdrs);
    }
    let jwt = s.auth.create_jwt();
    let session_id = body
        .str_field("sessionId")
        .or_else(|| header_str(&parts.headers, "x-session-id"))
        .filter(|id| !id.is_empty())
        .map(str::to_string);
    let r = if let Some(id) = session_id {
        // Combine native shell auth + session lock registration + boot flags
        // into a single boot round trip.
        let mut stale = false;
        let lock = s.session_lock.clone();
        let id2 = id.clone();
        if !s.when_session_writes_idle(move || lock.register(&id2, false)).await {
            s.session_lock.register(&id, true);
            stale = true;
            log::warn!("[Session] Shell login registration timed out waiting for idle writes (marked stale)");
        } else {
            log::info!("[Session] Session boot registered via shell-login");
        }
        let s_bg = s.clone();
        let (cookie_token, boot_reminder) = tokio::task::spawn_blocking(move || {
            let tok = s_bg.auth.new_session();
            let reminder = s_bg
                .kv
                .get("config/boot-backup-reminder")
                .ok()
                .flatten()
                .map(|v| String::from_utf8_lossy(&v).trim() == "1")
                .unwrap_or(false);
            (tok, reminder)
        })
        .await
        .unwrap_or_default();
        let account_import_blocking = s.account_import_blocking.load(std::sync::atomic::Ordering::SeqCst);
        let mut resp = express::ok_json(json!({
            "status": "success",
            "token": jwt,
            "sessionRegistered": !stale,
            "stale": stale,
            "accountImportBlocking": account_import_blocking,
            "bootBackupReminder": boot_reminder,
        }));
        let cookie = format!("risu-session={cookie_token}; HttpOnly; SameSite=Strict; Max-Age={}; Path=/", 7 * 24 * 60 * 60);
        if let Ok(hv) = HeaderValue::from_str(&cookie) {
            resp.headers_mut().insert("set-cookie", hv);
        }
        resp
    } else {
        express::ok_json(json!({"status": "success", "token": jwt}))
    };
    with_headers(r, &hdrs)
}

pub async fn token_refresh(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth_opts(req.headers(), true) {
        return r;
    }
    express::ok_json(json!({"token": s.auth.create_jwt()}))
}

pub async fn lock_status(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let id = header_str(req.headers(), "x-session-id").unwrap_or("");
    let state = if s.account_import_blocking.load(std::sync::atomic::Ordering::SeqCst) { "stale" } else { s.session_lock.peek(id) };
    express::ok_json(json!({"state": state}))
}

pub async fn session_claim(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    if s.account_import_blocking.load(std::sync::atomic::Ordering::SeqCst) {
        return express::json(423, &json!({"error": "A RisuAI account import is in progress", "code": "ACCOUNT_IMPORT_ACTIVE"}));
    }
    let id = header_str(req.headers(), "x-session-id").unwrap_or("").to_string();
    if id.is_empty() {
        return express::json(400, &json!({"error": "Missing session id"}));
    }
    if !s.session_lock.claim(&id) {
        return express::json(409, &json!({"error": "Session id already in use"}));
    }
    if !s.when_session_writes_idle(|| {}).await {
        s.session_lock.unclaim(&id);
        return express::json(503, &json!({"error": "Earlier writes are still in progress"}));
    }
    drop(s.storage_queue.lock().await);
    log::info!("[Session] Write lock claimed by user request");
    express::ok_json(json!({"ok": true}))
}

pub async fn session(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let mut stale = false;
    if let Some(id) = header_str(req.headers(), "x-session-id").map(str::to_string) {
        let lock = s.session_lock.clone();
        let id2 = id.clone();
        if !s.when_session_writes_idle(move || lock.register(&id2, false)).await {
            s.session_lock.register(&id, true);
            stale = true;
            log::warn!("[Session] Session boot registration timed out waiting for idle writes (marked stale)");
        } else {
            log::info!("[Session] Session boot registered");
        }
    }
    let auth = s.clone();
    let token = tokio::task::spawn_blocking(move || auth.auth.new_session()).await.unwrap_or_default();
    let body = if stale { json!({"ok": true, "stale": true}) } else { json!({"ok": true}) };
    let mut r = express::ok_json(body);
    let cookie = format!("risu-session={token}; HttpOnly; SameSite=Strict; Max-Age={}; Path=/", 7 * 24 * 60 * 60);
    r.headers_mut().insert("set-cookie", HeaderValue::from_str(&cookie).unwrap());
    r
}

pub async fn set_password(State(s): State<AppState>, req: Request) -> Resp {
    let (parts, b) = req.into_parts();
    let body = match body::parse(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    if s.auth.has_password() {
        return express::html(400, "already set");
    }
    // Node writes `req.body.password` as is; a missing/non-string value makes
    // writeFileSync throw (unhandled rejection -> process exit). We answer 500.
    let Some(pw) = body.str_field("password") else {
        return express::json(500, &json!({"error": "password must be a string"}));
    };
    match s.auth.set_password_if_unset(pw) {
        Ok(true) => express::ok_json(json!({"status": "success"})),
        Ok(false) => express::html(400, "already set"),
        Err(e) => express::json(500, &json!({"error": e.to_string()})),
    }
}

pub async fn crypto(req: Request) -> Resp {
    let (parts, b) = req.into_parts();
    let body = match body::parse(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let data = match &body {
        ReqBody::Json(v) => match v.get("data") {
            Some(serde_json::Value::String(s)) => s.clone(),
            _ => return express::json(500, &json!({"error": "Crypto operation failed"})),
        },
        _ => return express::json(500, &json!({"error": "Crypto operation failed"})),
    };
    express::text_as_html(hex::encode(Sha256::digest(data.as_bytes())))
}
