//! Front door for the packaged, single-user web server. Native shells and
//! the development server never install this layer. The actual listener
//! stays on IPv4 loopback; a private TLS proxy must preserve the Host header.
use crate::state::{client_ip, header_str, AppState};
use axum::{
    extract::{ConnectInfo, Request, State},
    http::{HeaderValue, Method, StatusCode},
    middleware::{from_fn_with_state, Next},
    response::{Html, IntoResponse, Response},
    Router,
};
use sha2::{Digest, Sha256};
use std::net::SocketAddr;

const LOGIN: &str = include_str!("web_login.html");
const PROXY_ERROR: &str =
    "Use a single HTTPS origin without paths, credentials, query, or fragment.";

pub fn canonical_origin(value: &str) -> Result<String, &'static str> {
    if value.is_empty() {
        return Ok(String::new());
    }
    let url = url::Url::parse(value).map_err(|_| PROXY_ERROR)?;
    let origin = url.origin().ascii_serialization();
    if url.scheme() != "https"
        || url.host_str().is_none()
        || (value != origin && value != format!("{origin}/"))
    {
        return Err(PROXY_ERROR);
    }
    Ok(origin)
}

#[derive(Clone)]
struct Host {
    state: AppState,
    port: u16,
    proxy: String,
}

pub(crate) fn protect(app: Router, state: AppState, port: u16, proxy: &str) -> Router {
    let host = Host {
        state,
        port,
        proxy: proxy.to_owned(),
    };
    app.layer(from_fn_with_state(host, gate))
}

fn page(setup: bool, message: &str, status: StatusCode) -> Response {
    let html = LOGIN
        .replace("{{mode}}", if setup { "setup" } else { "login" })
        .replace(
            "{{autocomplete}}",
            if setup {
                "new-password"
            } else {
                "current-password"
            },
        )
        .replace("{{repeat}}", if setup { "required" } else { "disabled" })
        .replace("{{message}}", message);
    let mut res = (status, Html(html)).into_response();
    let h = res.headers_mut();
    h.insert("cache-control", HeaderValue::from_static("no-store"));
    h.insert("content-security-policy", HeaderValue::from_static(
        "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    ));
    res
}

fn redirect(name: &str, token: &str, secure: bool) -> Response {
    let age = if token.is_empty() {
        0
    } else {
        7 * 24 * 60 * 60
    };
    let tls = if secure { "; Secure" } else { "" };
    let cookie = format!("{name}={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={age}{tls}");
    (
        StatusCode::SEE_OTHER,
        [
            ("location", "/"),
            ("cache-control", "no-store"),
            ("set-cookie", &cookie),
        ],
    )
        .into_response()
}

async fn gate(
    State(host): State<Host>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    mut req: Request,
    next: Next,
) -> Response {
    let h = req.headers();
    let authority = header_str(h, "host").unwrap_or_default();
    let local = authority == format!("127.0.0.1:{}", host.port)
        || authority == format!("localhost:{}", host.port);
    let remote = !host.proxy.is_empty() && host.proxy.strip_prefix("https://") == Some(authority);
    if !addr.ip().is_loopback() || (!local && !remote) || (local && remote) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let expected = if local {
        format!("http://{authority}")
    } else {
        host.proxy.clone()
    };
    let origin = header_str(h, "origin");
    let path = req.uri().path();
    let landing = req.method() == Method::GET && path == "/";
    let private = landing || path.starts_with("/api/");
    let cross_site = matches!(
        header_str(h, "sec-fetch-site"),
        Some("cross-site" | "same-site")
    );
    if origin.is_some_and(|o| o != expected) || (cross_site && !landing) {
        return StatusCode::FORBIDDEN.into_response();
    }

    // Do not share a cookie name with another RisuPost app on localhost.
    let name = if remote {
        "__Host-rp-web".to_owned()
    } else {
        format!("rp-web-{}", host.port)
    };
    let session = header_str(h, "cookie")
        .unwrap_or_default()
        .split(';')
        .filter_map(|part| part.trim().split_once('='))
        .find(|(key, _)| *key == name)
        .map(|(_, value)| value.to_owned());
    let signed_in = host.state.auth.session_valid(session.as_deref());
    let setup = !host.state.auth.has_password();
    let forwarded = [
        "x-forwarded-host",
        "forwarded",
        "x-forwarded-for",
        "x-forwarded-proto",
    ]
    .iter()
    .any(|name| h.contains_key(*name));
    if setup && (remote || forwarded) {
        return (
            StatusCode::FORBIDDEN,
            "Set a password locally before connecting through a private proxy.",
        )
            .into_response();
    }
    if req.method() == Method::POST && matches!(path, "/web/login" | "/web/logout") {
        if origin != Some(expected.as_str()) {
            return StatusCode::FORBIDDEN.into_response();
        }
        if path == "/web/logout" {
            if let Some(token) = session.filter(|_| signed_in) {
                let store = host.state.clone();
                // The page saved its draft and waited for pending writes.
                // Release only its own lock, never a newer writer's.
                let screen = header_str(h, "x-session-id").unwrap_or_default().to_owned();
                if tokio::task::spawn_blocking(move || {
                    store.auth.forget_session(&token);
                    store.session_lock.release(&screen);
                })
                .await
                .is_err()
                {
                    return StatusCode::INTERNAL_SERVER_ERROR.into_response();
                }
            }
            return redirect(&name, "", remote);
        }
        if host.state.auth.limiter.hit(client_ip(addr)).exceeded {
            return page(
                setup,
                "잠시 후 다시 시도하세요. Try again in a minute.",
                StatusCode::TOO_MANY_REQUESTS,
            );
        }
        let Ok(body) = axum::body::to_bytes(req.into_body(), 8192).await else {
            return StatusCode::BAD_REQUEST.into_response();
        };
        let fields: std::collections::HashMap<_, _> =
            url::form_urlencoded::parse(&body).into_owned().collect();
        let password = fields
            .get("password")
            .map(String::as_str)
            .unwrap_or_default();
        let digest = hex::encode(Sha256::digest(password.as_bytes()));
        if setup {
            if fields.get("mode").map(String::as_str) != Some("setup")
                || fields.get("repeat").map(String::as_str) != Some(password)
                || password.trim().chars().count() < 12
            {
                return page(true, "12자 이상 같은 비밀번호를 두 번 입력하세요. Use at least 12 characters and repeat the password.", StatusCode::BAD_REQUEST);
            }
            let store = host.state.clone();
            if !matches!(
                tokio::task::spawn_blocking(move || store.auth.set_password_if_unset(&digest))
                    .await,
                Ok(Ok(true))
            ) {
                return StatusCode::CONFLICT.into_response();
            }
        } else if !host.state.auth.password_matches(&digest) {
            return page(
                false,
                "비밀번호를 확인하세요. Check your password.",
                StatusCode::UNAUTHORIZED,
            );
        }
        let store = host.state;
        return match tokio::task::spawn_blocking(move || store.auth.new_session()).await {
            Ok(token) => redirect(&name, &token, remote),
            Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
        };
    }
    if landing && (!signed_in || cross_site) {
        return page(setup, "", StatusCode::OK);
    }
    let branding = req.method() == Method::GET
        && matches!(
            path,
            "/manifest.json"
                | "/logo_512.png"
                | "/logo_192.png"
                | "/logo_256.png"
                | "/logo_16.png"
                | "/logo_32.png"
                | "/favicon.png"
                | "/apple-touch-icon.png"
        );
    if !signed_in && !branding {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    if (path.starts_with("/api/app/") || path.starts_with("/api/browser-server"))
        || matches!(
            path.trim_end_matches('/'),
            "/api/shell-login" | "/api/set_password" | "/api/login"
        )
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    // The initial status poll may precede test_auth. A valid web session
    // already authenticates the browser even on a first visit with no JWT.
    if signed_in && path == "/api/token/refresh" && req.method() == Method::POST {
        return ([("cache-control", "private, no-store")],
            axum::Json(serde_json::json!({"token": host.state.auth.create_jwt()}))).into_response();
    }
    // Only forward our own validated session. The client can refresh its
    // short-lived bearer token through the usual auth endpoints.
    req.headers_mut().remove("cookie");
    if let Some(token) = session.filter(|_| signed_in) {
        let Ok(cookie) = HeaderValue::from_str(&format!("risu-session={token}")) else {
            return StatusCode::UNAUTHORIZED.into_response();
        };
        req.headers_mut().insert("cookie", cookie);
    }
    let mut res = next.run(req).await;
    res.headers_mut().remove("set-cookie");
    res.headers_mut()
        .insert("x-risupost-web", HeaderValue::from_static("1"));
    if private {
        res.headers_mut().insert("cache-control", HeaderValue::from_static("private, no-store"));
    }
    if landing {
        res.headers_mut()
            .insert("x-frame-options", HeaderValue::from_static("DENY"));
    }
    res
}
