//! Optional mobile HTTPS listener. Shares the existing router, DB and writer lock.
use crate::auth::{random_hex, RateLimiter};
use crate::state::{header_str, is_loopback, AppState};
use axum::{
    extract::{ConnectInfo, Request, State},
    http::{Method, StatusCode},
    response::{Html, IntoResponse, Response},
    routing::post,
    Json, Router,
};
use hyper_util::rt::{TokioIo, TokioTimer};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    net::{Ipv4Addr, SocketAddr},
    sync::Arc,
    time::Duration,
};
use subtle::ConstantTimeEq;
use tokio::{
    net::TcpListener,
    sync::Mutex,
    task::{JoinHandle, JoinSet},
};
use tokio_rustls::{rustls, TlsAcceptor};
use tower::ServiceExt;

pub(crate) fn private(ip: Ipv4Addr) -> bool {
    ip.is_private() || (ip.octets()[0] == 100 && (64..128).contains(&ip.octets()[1]))
}

fn addresses() -> Vec<String> {
    crate::sync::lan::local_networks()
        .into_iter()
        .filter(|n| n.address.parse().is_ok_and(private))
        .map(|n| n.address)
        .collect()
}

#[derive(Clone)]
pub struct BrowserStop(pub tokio::sync::watch::Receiver<()>);

struct Running {
    // Dropping the sender also closes upgraded sockets no longer owned by hyper.
    _stop: tokio::sync::watch::Sender<()>,
    task: JoinHandle<()>,
    address: String,
    url: String,
    fingerprint: String,
    password: String,
}
impl Drop for Running {
    fn drop(&mut self) {
        self.task.abort();
    }
}

#[derive(Clone)]
pub(crate) struct Control {
    active: Arc<Mutex<Option<Running>>>,
    state: AppState,
    app: Router,
}

pub(crate) fn attach(state: AppState, app: Router) -> (Router, Control) {
    let control = Control {
        active: Arc::default(),
        state,
        app: app.clone(),
    };
    let local = Router::new()
        .route("/api/browser-server", post(configure))
        .with_state(control.clone())
        .fallback_service(app);
    (local, control)
}

impl Control {
    pub(crate) async fn stop(&self) {
        let mut active = self.active.lock().await;
        if let Some(mut running) = active.take() {
            running.task.abort();
            let _ = (&mut running.task).await;
        }
    }
}

async fn configure(
    State(c): State<Control>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    req: Request,
) -> Response {
    let token = header_str(req.headers(), "x-risupost-shell").unwrap_or("");
    if !is_loopback(addr, req.headers())
        || !c.state.auth.shell_token_matches(token)
        || c.state.check_auth(req.headers()).is_err()
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Ok(bytes) = axum::body::to_bytes(req.into_body(), 1024).await else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let Ok(body) = serde_json::from_slice::<Value>(&bytes) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let choices = addresses();
    if body["action"] == "stop" {
        c.stop().await;
    }
    let mut active = c.active.lock().await;
    if active.as_ref().is_some_and(|r| r.task.is_finished()) {
        *active = None;
    }
    let has_tailscale = choices.iter().any(|a| crate::sync::lan::is_tailscale_address(a));
    let tailscale_dns = if has_tailscale { crate::sync::lan::tailscale_dns_name_async().await } else { None };
    if body["action"] == "start" && active.is_none() {
        let address = body["address"].as_str().unwrap_or_default();
        if !choices.iter().any(|s| s == address) {
            return StatusCode::BAD_REQUEST.into_response();
        }
        let dns_for_cert = if crate::sync::lan::is_tailscale_address(address) {
            tailscale_dns.as_deref()
        } else {
            None
        };
        match start(&c, address, dns_for_cert).await {
            Ok(r) => *active = Some(r),
            Err(_) => return StatusCode::SERVICE_UNAVAILABLE.into_response(),
        }
    }
    let info = active.as_ref().map(|r| {
        let stale = !cfg!(test) && !choices.iter().any(|a| a == &r.address);
        json!({
            "url": r.url,
            "fingerprint": r.fingerprint,
            "password": r.password,
            "staleAddress": stale,
        })
    });
    (
        [("cache-control", "no-store")],
        Json(json!({"addresses":choices,"active":info,"tailscaleDns":tailscale_dns})),
    )
        .into_response()
}

struct Gate {
    stop: BrowserStop,
    authority: String,
    alt_authority: Option<String>,
    password: String,
    cookie: String,
    limiter: RateLimiter,
    state: AppState,
    app: Router,
}

async fn start(
    c: &Control,
    address: &str,
    tailscale_dns: Option<&str>,
) -> Result<Running, Box<dyn std::error::Error + Send + Sync>> {
    let mut sans = vec![address.to_string()];
    if let Some(dns) = tailscale_dns.filter(|d| !d.is_empty()) {
        sans.push(dns.to_string());
    }
    let pair = rcgen::generate_simple_self_signed(sans)?;
    let cert = pair.cert.der().clone();
    let fingerprint = format!("{:X}", Sha256::digest(cert.as_ref()));
    let key = rustls::pki_types::PrivatePkcs8KeyDer::from(pair.key_pair.serialize_der());
    let config = rustls::ServerConfig::builder_with_provider(Arc::new(
        rustls::crypto::ring::default_provider(),
    ))
    .with_safe_default_protocol_versions()?
    .with_no_client_auth()
    .with_single_cert(vec![cert], key.into())?;
    let tls = TlsAcceptor::from(Arc::new(config));
    let listener = TcpListener::bind((address, if cfg!(test) { 0 } else { 6137 })).await?;
    let local_addr = listener.local_addr()?;
    let authority = local_addr.to_string();
    let alt_authority = tailscale_dns
        .filter(|d| !d.is_empty())
        .map(|dns| format!("{dns}:{}", local_addr.port()));
    let password = random_hex(8);
    let (stop, rx) = tokio::sync::watch::channel(());
    let gate = Arc::new(Gate {
        stop: BrowserStop(rx),
        authority: authority.clone(),
        alt_authority,
        password: password.clone(),
        cookie: random_hex(32),
        limiter: RateLimiter::new(8, 60_000),
        state: c.state.clone(),
        app: c.app.clone(),
    });
    let task = tokio::spawn(async move {
        let mut clients = JoinSet::new();
        loop {
            tokio::select! {
                Some(_) = clients.join_next(), if !clients.is_empty() => {}
                result = listener.accept(), if clients.len() < 32 => {
                    let (socket, addr) = match result {
                        Ok(pair) => pair,
                        Err(_) => {
                            tokio::time::sleep(Duration::from_millis(50)).await;
                            continue;
                        }
                    };
                    if !(cfg!(test) && addr.ip().is_loopback()) && !matches!(addr.ip(), std::net::IpAddr::V4(ip) if private(ip)) { continue; }
                    let gate = gate.clone();
                    let tls = tls.clone();
                    clients.spawn(async move {
                        let Ok(Ok(stream)) = tokio::time::timeout(Duration::from_secs(8), tls.accept(socket)).await else { return };
                        let mut stop_rx = gate.stop.0.clone();
                        let service = hyper::service::service_fn(move |req: hyper::Request<hyper::body::Incoming>| {
                            let gate = gate.clone();
                            async move {
                                let req = req.map(axum::body::Body::new);
                                let mut response = gate.handle(addr, req).await;
                                let h = response.headers_mut();
                                h.insert("referrer-policy", "same-origin".parse().unwrap());
                                h.insert("x-frame-options", "SAMEORIGIN".parse().unwrap());
                                h.insert("cache-control", "private, no-store".parse().unwrap());
                                Ok::<_, std::convert::Infallible>(response)
                            }
                        });
                        let conn = hyper::server::conn::http1::Builder::new().timer(TokioTimer::new())
                            .header_read_timeout(Duration::from_secs(20))
                            .serve_connection(TokioIo::new(stream), service).with_upgrades();
                        tokio::select! {
                            _ = stop_rx.changed() => {}
                            _ = conn => {}
                        }
                    });
                }
            }
        }
    });
    Ok(Running {
        _stop: stop,
        task,
        address: address.to_string(),
        url: format!("https://{authority}/"),
        password,
        fingerprint,
    })
}

impl Gate {
    async fn handle(&self, addr: SocketAddr, mut req: Request) -> Response {
        let h = req.headers();
        let matched_host = match header_str(h, "host") {
            Some(host) if host == self.authority.as_str() => self.authority.as_str(),
            Some(host) if self.alt_authority.as_deref() == Some(host) => host,
            _ => return StatusCode::FORBIDDEN.into_response(),
        };
        let origin = format!("https://{matched_host}");
        // A link from the connection assistant is a cross-site navigation.
        // Serve only the public password form, never authenticated content,
        // without relaxing the checks for API, credential or asset requests.
        if req.method() == Method::GET && req.uri().path() == "/"
            && header_str(h, "sec-fetch-mode") == Some("navigate")
            && header_str(h, "sec-fetch-dest") == Some("document")
            && matches!(header_str(h, "sec-fetch-site"), Some("cross-site" | "same-site"))
        {
            return Html(LOGIN).into_response();
        }
        if header_str(h, "origin").is_some_and(|o| o != origin)
            || header_str(h, "sec-fetch-site").is_some_and(|s| !matches!(s, "none" | "same-origin"))
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        let path = req.uri().path();
        if path == "/browser-login" && req.method() == Method::POST {
            if header_str(h, "origin") != Some(origin.as_str()) {
                return StatusCode::FORBIDDEN.into_response();
            }
            if self.limiter.hit(addr.ip()).exceeded {
                return (StatusCode::TOO_MANY_REQUESTS, "Try again in one minute.").into_response();
            }
            let Ok(data) = axum::body::to_bytes(req.into_body(), 512).await else {
                return StatusCode::BAD_REQUEST.into_response();
            };
            let valid = url::form_urlencoded::parse(&data).any(|(k, v)| {
                k == "password" && bool::from(v.trim().as_bytes().ct_eq(self.password.as_bytes()))
            });
            if !valid {
                return (
                    StatusCode::UNAUTHORIZED,
                    Html(
                        LOGIN.replace("<!--error-->", "비밀번호를 확인하세요. Check the password."),
                    ),
                )
                    .into_response();
            }
            let cookie = format!(
                "__Host-rp={}; Secure; HttpOnly; SameSite=Strict; Path=/",
                self.cookie
            );
            return (
                StatusCode::SEE_OTHER,
                [("location", "/"), ("set-cookie", &cookie)],
            )
                .into_response();
        }
        let valid = header_str(h, "cookie")
            .unwrap_or("")
            .split(';')
            .filter_map(|s| s.trim().strip_prefix("__Host-rp="))
            .any(|v| bool::from(v.as_bytes().ct_eq(self.cookie.as_bytes())));
        if !valid {
            return if req.method() == Method::GET && path == "/" {
                Html(LOGIN).into_response()
            } else {
                StatusCode::UNAUTHORIZED.into_response()
            };
        }
        if path.starts_with("/api/app/")
            || path.starts_with("/api/browser-server")
            || matches!(
                path.trim_end_matches('/'),
                "/api/shell-login" | "/api/set_password" | "/api/login" | "/api/sync/update-hold"
            )
        {
            return StatusCode::FORBIDDEN.into_response();
        }
        // Some clients request a refresh before their first test_auth.
        // Both are behind the same HTTPS browser session check above.
        if (path == "/api/test_auth" && req.method() == Method::GET)
            || (path == "/api/token/refresh" && req.method() == Method::POST)
        {
            return Json(json!({"status":"success","token":self.state.auth.create_jwt()}))
                .into_response();
        }
        req.extensions_mut().insert(self.stop.clone());
        req.extensions_mut().insert(ConnectInfo(addr));
        let mut res = self.app.clone().oneshot(req).await.unwrap();
        let cookies: Vec<_> = res
            .headers()
            .get_all("set-cookie")
            .iter()
            .map(|v| {
                if let Ok(s) = v.to_str() {
                    if s.starts_with("risu-session=") && !s.to_ascii_lowercase().contains("; secure") {
                        if let Ok(secured) = format!("{s}; Secure").parse() {
                            return secured;
                        }
                    }
                }
                v.clone()
            })
            .collect();
        if !cookies.is_empty() {
            res.headers_mut().remove("set-cookie");
            for value in cookies {
                res.headers_mut().append("set-cookie", value);
            }
        }
        res
    }
}

const LOGIN: &str = r#"<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>RisuPost · 휴대폰 서버</title>
<style>body{background:#151622;color:#eff2ff;font:16px/1.6 system-ui;margin:12vh auto;padding:18px;max-width:390px}form{border:1px solid #434966;background:#242638;padding:24px;border-radius:18px}input,button{font:inherit;box-sizing:border-box;width:100%;padding:12px;border-radius:10px;border:0;margin:10px 0}button{background:#b4caff;color:#172444;font-weight:bold;cursor:pointer}small{color:#bed0ed}</style>
<form method="post" action="/browser-login"><small>RisuPost　/　PHONE SERVER</small><h2>휴대폰에 연결</h2>
<label>휴대폰에 표시된 비밀번호<br><small>Password shown on your phone</small><input type="password" name="password" autocomplete="off" required maxlength="32" autofocus></label>
<!--error--><button>연결 · Connect</button></form></html>"#;

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn phone_and_browser_share_store_and_stop_revokes_access() {
        assert!(!private(Ipv4Addr::new(8, 8, 8, 8)));
        assert!(private(Ipv4Addr::new(192, 168, 1, 2)));
        let dir = std::env::temp_dir().join(format!("rp-browser-{}", random_hex(10)));
        let env = [
            ("POCKETRISU_SHELL_TOKEN", "phone-test"),
            ("POCKETRISU_HOST", "127.0.0.1"),
            ("RISU_UPDATE_CHECK", "false"),
            ("RISU_TUNNEL_DISABLED", "true"),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
        let mut cfg = crate::config::Config::from_map(env, dir.clone());
        // Optional end-to-end run against the real production bundle, in a fresh profile.
        let smoke = std::env::var_os("RISUPOST_BROWSER_SMOKE_ROOT").map(std::path::PathBuf::from);
        if let Some(root) = &smoke {
            cfg.app_root = root.clone();
        }
        let s = tokio::task::spawn_blocking(move || crate::server::init_state(cfg))
            .await
            .unwrap()
            .unwrap();
        let (phone, c) = attach(s.clone(), crate::server::build_app(s.clone()));
        let control = |secret: &str| {
            Request::builder()
                .method("POST")
                .uri("/api/browser-server")
                .extension(ConnectInfo("127.0.0.1:3819".parse::<SocketAddr>().unwrap()))
                .header("risu-auth", s.auth.create_jwt())
                .header("x-risupost-shell", secret)
                .body(axum::body::Body::from(r#"{"action":"status"}"#))
                .unwrap()
        };
        assert_eq!(
            phone.clone().oneshot(control("")).await.unwrap().status(),
            403
        );
        assert_eq!(
            phone.oneshot(control("phone-test")).await.unwrap().status(),
            200
        );
        let running = start(&c, "127.0.0.1", None).await.unwrap();
        let url = running.url.clone();
        let endpoint = url::Url::parse(&url).unwrap().socket_addrs(|| None).unwrap()[0];
        let cert = crate::app_shell::phone::certificate(endpoint).await.expect("phone certificate");
        assert_eq!(format!("{:X}", Sha256::digest(&cert)), running.fingerprint);
        let password = running.password.clone();
        *c.active.lock().await = Some(running);
        if let Some(root) = smoke {
            let script = root.join("tools/phone-server-smoke.cjs");
            let test_url = url.clone();
            let secret = password.clone();
            let result = tokio::task::spawn_blocking(move || {
                std::process::Command::new("node")
                    .arg(script)
                    .env("TEST_URL", test_url)
                    .env("TEST_PASSWORD", secret)
                    .status()
            })
            .await
            .unwrap()
            .unwrap();
            assert!(result.success());
        }
        let client = reqwest::Client::builder()
            .no_proxy()
            .danger_accept_invalid_certs(true)
            .timeout(Duration::from_secs(5))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .unwrap();
        let login = |pwd: &str| {
            client
                .post(format!("{url}browser-login"))
                .header("origin", url.trim_end_matches('/'))
                .form(&[("password", pwd)])
        };
        assert_eq!(
            client
                .get(format!("{url}api/test_auth"))
                .send()
                .await
                .unwrap()
                .status(),
            401
        );
        assert_eq!(login("wrong").send().await.unwrap().status(), 401);
        let r = login(&password).send().await.unwrap();
        assert_eq!(r.status(), 303);
        let cookie = r.headers()["set-cookie"]
            .to_str()
            .unwrap()
            .split(';')
            .next()
            .unwrap();
        let get = |path: &str| client.get(format!("{url}{path}")).header("cookie", cookie);
        assert_eq!(client.post(format!("{url}api/app/phone-window"))
            .header("cookie", cookie).send().await.unwrap().status(), 403);
        assert_eq!(
            get("api/browser-server").send().await.unwrap().status(),
            403
        );
        assert_eq!(
            get("api/test_auth")
                .header("origin", "https://example.com")
                .send()
                .await
                .unwrap()
                .status(),
            403
        );
        let linked = get("").header("sec-fetch-mode", "navigate")
            .header("sec-fetch-dest", "document").header("sec-fetch-site", "cross-site")
            .send().await.unwrap();
        assert_eq!(linked.status(), 200);
        assert_eq!(linked.text().await.unwrap(), LOGIN);
        assert_eq!(get("api/test_auth").header("sec-fetch-site", "cross-site")
            .header("sec-fetch-mode", "navigate").header("sec-fetch-dest", "document")
            .send().await.unwrap().status(), 403);
        let auth: Value = serde_json::from_str(
            &get("api/test_auth")
                .send()
                .await
                .unwrap()
                .text()
                .await
                .unwrap(),
        )
        .unwrap();
        let token = auth["token"].as_str().unwrap();
        let path = hex::encode("browser-test");
        let write = client
            .post(format!("{url}api/write"))
            .header("cookie", cookie)
            .header("risu-auth", token)
            .header("file-path", &path)
            .header("content-type", "application/octet-stream")
            .body("saved on phone")
            .send()
            .await
            .unwrap();
        assert_eq!(write.status(), 200, "{}", write.text().await.unwrap());
        let read = Request::builder()
            .uri("/api/read")
            .header("file-path", &path)
            .header("risu-auth", s.auth.create_jwt())
            .body(axum::body::Body::empty())
            .unwrap();
        let response = c.app.clone().oneshot(read).await.unwrap();
        assert_eq!(response.status(), 200);
        assert_eq!(
            axum::body::to_bytes(response.into_body(), 1024)
                .await
                .unwrap(),
            "saved on phone"
        );
        c.stop().await;
        assert!(get("api/test_auth").send().await.is_err());
        drop(c);
        drop(s);
        let _ = std::fs::remove_dir_all(dir);
    }
}
