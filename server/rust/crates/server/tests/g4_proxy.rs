//! 묶음 G integration tests for what the differential runner cannot see:
//! live tails (bytes reach the client while the upstream is still
//! streaming), WebSocket push, upstream cancellation when the client leaves,
//! the hub proxy (its origin is fixed to sv.risuai.xyz, so it is exercised
//! here with a local base URL) and the Google token exchange (fixed endpoint,
//! exercised against a local one). Every upstream is a local axum server.

use axum::body::Body;
use axum::extract::{Query, Request, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{any, get, post};
use axum::Router;
use bytes::Bytes;
use futures_util::StreamExt;
use risupost_server::proxy::{self, ProxyCtx};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

#[derive(Default)]
struct MockState {
    hang_dropped: AtomicBool,
    outside_hits: AtomicUsize,
    last_form: Mutex<Option<String>>,
    outside_url: Mutex<String>,
}

type M = Arc<MockState>;

fn slow_body(first_ms: u64, n: usize, gap_ms: u64) -> Body {
    let s = futures_util::stream::unfold(0usize, move |i| async move {
        if i >= n {
            return None;
        }
        tokio::time::sleep(Duration::from_millis(if i == 0 { first_ms } else { gap_ms })).await;
        Some((Ok::<_, std::io::Error>(Bytes::from(format!("data: chunk-{i}\n\n"))), i + 1))
    });
    Body::from_stream(s)
}

fn expected_slow(n: usize) -> String {
    (0..n).map(|i| format!("data: chunk-{i}\n\n")).collect()
}

struct DropFlag(M);
impl Drop for DropFlag {
    fn drop(&mut self) {
        self.0.hang_dropped.store(true, Ordering::SeqCst);
    }
}

async fn mock_slow(Query(q): Query<HashMap<String, String>>) -> Response {
    let n = q.get("n").and_then(|v| v.parse().ok()).unwrap_or(5);
    let first = q.get("first").and_then(|v| v.parse().ok()).unwrap_or(150);
    let gap = q.get("gap").and_then(|v| v.parse().ok()).unwrap_or(120);
    ([("content-type", "text/event-stream")], slow_body(first, n, gap)).into_response()
}

async fn mock_hang(State(m): State<M>) -> Response {
    let _guard = DropFlag(m);
    tokio::time::sleep(Duration::from_secs(30)).await;
    "late".into_response()
}

async fn mock_echo(headers: HeaderMap, req: Request) -> Response {
    let mut h = serde_json::Map::new();
    for (k, v) in headers.iter() {
        h.insert(k.as_str().to_string(), json!(String::from_utf8_lossy(v.as_bytes())));
    }
    let path = req.uri().path_and_query().map(|p| p.to_string()).unwrap_or_default();
    axum::Json(json!({"path": path, "method": req.method().as_str(), "headers": h})).into_response()
}

async fn mock_token(State(m): State<M>, body: String) -> Response {
    *m.last_form.lock().unwrap() = Some(body);
    ([("content-type", "application/json; charset=UTF-8")], r#"{"access_token":"tok","expires_in":3599}"#).into_response()
}

async fn start_mock() -> (String, M) {
    let m: M = Arc::default();
    let app = Router::new()
        .route("/slow", get(mock_slow).post(mock_slow))
        .route("/hang", any(mock_hang))
        .route("/echo", any(mock_echo))
        .route("/hub/echo", any(mock_echo))
        .route("/hub/redirect-in", get(|| async { (StatusCode::FOUND, [("location", "/hub/landed")]) }))
        .route("/hub/redirect-out", get(|State(m): State<M>| async move { (StatusCode::FOUND, [("location", m.outside_url.lock().unwrap().clone())]) }))
        .route("/hub/landed", get(|| async { "landed" }))
        .route("/token", post(mock_token))
        .with_state(m.clone());
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
    (base, m)
}

/// A second "outside" origin for the hub redirect test.
async fn start_outside(m: M) -> String {
    let app = Router::new().route(
        "/secret",
        get(move || {
            let m = m.clone();
            async move {
                m.outside_hits.fetch_add(1, Ordering::SeqCst);
                "internal-secret"
            }
        }),
    );
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
    base
}

struct Server {
    handle: Option<risupost_server::ServerHandle>,
    base: String,
    token: String,
    dir: std::path::PathBuf,
}

impl Drop for Server {
    fn drop(&mut self) {
        if let Some(h) = self.handle.take() {
            h.shutdown(Duration::from_secs(10));
        }
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

async fn start_server() -> Server {
    let dir = std::env::temp_dir().join(format!("risupost-g4-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let env: HashMap<String, String> = [
        ("PORT", "0"),
        ("POCKETRISU_HOST", "127.0.0.1"),
        ("RISU_UPDATE_CHECK", "false"),
        ("RISU_TUNNEL_DISABLED", "true"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v.to_string()))
    .collect();
    let cfg = risupost_server::Config::from_map(env, dir.clone());
    let handle = tokio::task::spawn_blocking(move || risupost_server::start(cfg).expect("start")).await.unwrap();
    let base = format!("http://127.0.0.1:{}", handle.port);
    let c = reqwest::Client::new();
    let pw = "0123456789abcdef";
    c.post(format!("{base}/api/set_password")).json_body(&json!({"password": pw})).send().await.unwrap();
    let v: Value = c.post(format!("{base}/api/login")).json_body(&json!({"password": pw})).send().await.unwrap().json_value().await.unwrap();
    Server { handle: Some(handle), base, token: v["token"].as_str().unwrap().to_string(), dir }
}

fn client() -> reqwest::Client {
    reqwest::Client::builder().no_proxy().build().unwrap()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn model_job_live_tail_and_journal() {
    let (mock, _) = start_mock().await;
    let s = start_server().await;
    let c = client();
    let secret = "sk-secret-DO-NOT-PERSIST-1234567890";
    let r: Value = c
        .post(format!("{}/api/model-jobs", s.base))
        .header("risu-auth", &s.token)
        .json_body(&json!({"chatId": "c1", "targetUrl": format!("{mock}/slow?n=6&first=100&gap=120&key=abc"), "body": "{}", "headers": {"authorization": format!("Bearer {secret}")}, "streaming": true}))
        .send()
        .await
        .unwrap()
        .json_value()
        .await
        .unwrap();
    let id = r["jobId"].as_str().unwrap().to_string();
    // Attach mid-generation.
    tokio::time::sleep(Duration::from_millis(330)).await;
    let t0 = Instant::now();
    let resp = c.get(format!("{}/api/model-jobs/{id}/stream", s.base)).header("risu-auth", &s.token).send().await.unwrap();
    assert_eq!(resp.status(), 200);
    assert_eq!(resp.headers()["x-model-job-status"], "running");
    let mut st = resp.bytes_stream();
    let mut got = Vec::new();
    let mut first_at = None;
    while let Some(c) = st.next().await {
        let c = c.unwrap();
        if first_at.is_none() {
            first_at = Some(t0.elapsed());
        }
        got.extend_from_slice(&c);
    }
    let total = t0.elapsed();
    assert_eq!(String::from_utf8(got).unwrap(), expected_slow(6));
    // Replay of what was already journaled came at once; the tail followed live.
    assert!(first_at.unwrap() < Duration::from_millis(100), "first bytes after {:?}", first_at);
    assert!(total > Duration::from_millis(250), "tail should wait for the upstream ({total:?})");
    let journal = std::fs::read(s.dir.join("save/model-jobs").join(format!("{id}.journal"))).unwrap();
    assert_eq!(journal, expected_slow(6).as_bytes());
    // Job metadata: done, no secrets / query at rest.
    let meta: Value = c.get(format!("{}/api/model-jobs/{id}", s.base)).header("risu-auth", &s.token).send().await.unwrap().json_value().await.unwrap();
    assert_eq!(meta["status"], "done");
    assert_eq!(meta["bytes"], expected_slow(6).len());
    assert!(meta["targetOrigin"].as_str().unwrap().ends_with("/slow"));
    for f in ["model-jobs.db", "model-jobs.db-wal"] {
        if let Ok(b) = std::fs::read(s.dir.join("save").join(f)) {
            let txt = String::from_utf8_lossy(&b);
            assert!(!txt.contains(secret) && !txt.contains("key=abc"), "{f} holds a secret");
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn proxy_streams_incrementally_and_cancels_upstream() {
    let (mock, m) = start_mock().await;
    let s = start_server().await;
    let c = client();
    // Incremental relay: first chunk long before the upstream ends.
    let t0 = Instant::now();
    let resp = c
        .post(format!("{}/proxy2", s.base))
        .header("risu-auth", &s.token)
        .header("risu-url", urlencode(&format!("{mock}/slow?n=5&first=50&gap=150")))
        .header("risu-header", "%7B%7D")
        .send()
        .await
        .unwrap();
    assert_eq!(resp.status(), 200);
    assert!(resp.headers().get("content-length").is_none());
    let mut st = resp.bytes_stream();
    let first = st.next().await.unwrap().unwrap();
    let first_at = t0.elapsed();
    let mut rest = first.to_vec();
    while let Some(c) = st.next().await {
        rest.extend_from_slice(&c.unwrap());
    }
    let total = t0.elapsed();
    assert_eq!(String::from_utf8(rest).unwrap(), expected_slow(5));
    assert!(first_at + Duration::from_millis(400) < total, "first {first_at:?} total {total:?}");

    // Client gives up while the upstream is still silent → upstream request dropped.
    let short = reqwest::Client::builder().no_proxy().timeout(Duration::from_millis(300)).build().unwrap();
    let r = short
        .post(format!("{}/proxy2", s.base))
        .header("risu-auth", &s.token)
        .header("risu-url", urlencode(&format!("{mock}/hang")))
        .header("risu-header", "%7B%7D")
        .send()
        .await;
    assert!(r.is_err());
    let deadline = Instant::now() + Duration::from_secs(3);
    while !m.hang_dropped.load(Ordering::SeqCst) && Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert!(m.hang_dropped.load(Ordering::SeqCst), "upstream request was not cancelled");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn proxy_stream_ws_pushes_live() {
    let (mock, _) = start_mock().await;
    let s = start_server().await;
    let c = client();
    let r: Value = c
        .post(format!("{}/proxy-stream-jobs", s.base))
        .header("risu-auth", &s.token)
        .json_body(&json!({"url": format!("{mock}/slow?n=4&first=200&gap=100"), "method": "GET", "heartbeatSec": 5}))
        .send()
        .await
        .unwrap()
        .json_value()
        .await
        .unwrap();
    let id = r["jobId"].as_str().unwrap();
    let ws_url = format!("{}/proxy-stream-jobs/{id}/ws?risu-auth={}", s.base.replace("http://", "ws://"), s.token);
    let (mut ws, _) = tokio_tungstenite::connect_async(ws_url).await.unwrap();
    let t0 = Instant::now();
    let mut types = Vec::new();
    let mut data = Vec::new();
    let mut first_chunk_at = None;
    while let Some(Ok(msg)) = ws.next().await {
        let tokio_tungstenite::tungstenite::Message::Text(t) = msg else { continue };
        let v: Value = serde_json::from_str(&t).unwrap();
        let ty = v["type"].as_str().unwrap().to_string();
        if ty == "chunk" {
            first_chunk_at.get_or_insert(t0.elapsed());
            use base64::Engine;
            data.extend(base64::engine::general_purpose::STANDARD.decode(v["dataBase64"].as_str().unwrap()).unwrap());
        }
        let done = ty == "done" || ty == "error";
        types.push(ty);
        if done {
            break;
        }
    }
    let total = t0.elapsed();
    let _ = ws.close(None).await;
    assert_eq!(types.first().map(String::as_str), Some("job_accepted"));
    assert_eq!(types.get(1).map(String::as_str), Some("upstream_headers"));
    assert_eq!(types.last().map(String::as_str), Some("done"));
    assert_eq!(String::from_utf8(data).unwrap(), expected_slow(4));
    assert!(first_chunk_at.unwrap() + Duration::from_millis(200) < total, "chunks must arrive live");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn hub_proxy_against_local_base() {
    let (mock, m) = start_mock().await;
    let outside = start_outside(m.clone()).await;
    *m.outside_url.lock().unwrap() = format!("{outside}/secret");
    let hub_base = format!("{mock}/hub");
    let ctx = Arc::new(ProxyCtx { logs: None, authcode_path: std::env::temp_dir().join("none") });
    let hb = hub_base.clone();
    let app = Router::new().route(
        "/hub-proxy/{*rest}",
        any(move |req: Request| {
            let ctx = ctx.clone();
            let hb = hb.clone();
            async move { proxy::hub_proxy(&hb, ctx, req).await }
        }),
    );
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
    let c = client();
    let v: Value = c
        .get(format!("{base}/hub-proxy/echo?x=1"))
        .header("cookie", "risu-session=s")
        .header("risu-auth", "t")
        .header("x-risu-node-path", urlencode(&format!("{outside}/secret")))
        .header("x-risuai-info", "kept")
        .send()
        .await
        .unwrap()
        .json_value()
        .await
        .unwrap();
    assert_eq!(v["path"], "/hub/echo?x=1");
    let h = &v["headers"];
    assert!(h.get("cookie").is_none() && h.get("risu-auth").is_none() && h.get("x-risu-node-path").is_none());
    assert_eq!(h["x-risuai-info"], "kept");
    assert_eq!(h["origin"], url::Url::parse(&hub_base).unwrap().origin().ascii_serialization());
    let landed = c.get(format!("{base}/hub-proxy/redirect-in")).send().await.unwrap();
    assert_eq!(landed.status(), 200);
    assert_eq!(landed.text().await.unwrap(), "landed");
    let out = c.get(format!("{base}/hub-proxy/redirect-out")).send().await.unwrap();
    assert_eq!(out.status(), 502);
    assert!(out.headers().get("location").is_none());
    assert_eq!(out.json_value().await.unwrap(), json!({"error": "Hub redirected to a different origin"}));
    assert_eq!(m.outside_hits.load(Ordering::SeqCst), 0);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn google_token_signs_and_forwards() {
    use risupost_server::body::ReqBody;
    // A throwaway RSA key made by Node at test time (no key material in the repo).
    let out = std::process::Command::new("node")
        .args(["-e", "const {generateKeyPairSync}=require('crypto');const k=generateKeyPairSync('rsa',{modulusLength:2048});process.stdout.write(k.privateKey.export({type:'pkcs8',format:'pem'}))"])
        .output();
    let Ok(out) = out else {
        eprintln!("node not found; skipping");
        return;
    };
    let pem = String::from_utf8(out.stdout).unwrap();
    assert!(pem.contains("BEGIN PRIVATE KEY"));
    let (mock, m) = start_mock().await;
    let sa = json!({"client_email": "svc@example.iam", "private_key": pem, "private_key_id": "kid-1"}).to_string();
    let body = ReqBody::Json(json!({"serviceAccountJson": sa, "scope": "scope-a"}));
    let resp = proxy::google_sa_token_core(&body, Some(&format!("{mock}/token"))).await;
    assert_eq!(resp.status(), 200);
    assert_eq!(resp.headers()["content-type"], "application/json; charset=utf-8");
    let b = axum::body::to_bytes(resp.into_body(), 1 << 20).await.unwrap();
    assert_eq!(&b[..], br#"{"access_token":"tok","expires_in":3599}"#);
    let form = m.last_form.lock().unwrap().clone().unwrap();
    let pairs: HashMap<String, String> = url::form_urlencoded::parse(form.as_bytes()).into_owned().collect();
    assert_eq!(pairs["grant_type"], "urn:ietf:params:oauth:grant-type:jwt-bearer");
    let parts: Vec<&str> = pairs["assertion"].split('.').collect();
    assert_eq!(parts.len(), 3);
    use base64::Engine;
    let dec = |s: &str| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(s).unwrap();
    let header: Value = serde_json::from_slice(&dec(parts[0])).unwrap();
    assert_eq!(header, json!({"alg": "RS256", "typ": "JWT", "kid": "kid-1"}));
    let payload: Value = serde_json::from_slice(&dec(parts[1])).unwrap();
    assert_eq!(payload["iss"], "svc@example.iam");
    assert_eq!(payload["scope"], "scope-a");
    assert_eq!(payload["aud"], proxy::GOOGLE_OAUTH_TOKEN_URI);
    assert_eq!(payload["exp"].as_i64().unwrap() - payload["iat"].as_i64().unwrap(), 3600);
    // Signature verifies with the key's public half (checked by Node, the reference).
    let check = std::process::Command::new("node")
        .args([
            "-e",
            "const c=require('crypto');const [pem,input,sig]=JSON.parse(process.argv[1]);const v=c.createVerify('RSA-SHA256');v.update(input);process.stdout.write(String(v.verify(c.createPublicKey(pem),Buffer.from(sig,'base64url'))))",
            &json!([pem, format!("{}.{}", parts[0], parts[1]), parts[2]]).to_string(),
        ])
        .output()
        .unwrap();
    assert_eq!(String::from_utf8_lossy(&check.stdout), "true");
}

fn urlencode(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect::<String>().replace('+', "%20")
}


// reqwest is built without its `json` feature (not needed by the server).
trait ReqJson {
    fn json_body(self, v: &Value) -> Self;
}
impl ReqJson for reqwest::RequestBuilder {
    fn json_body(self, v: &Value) -> Self {
        self.header("content-type", "application/json").body(serde_json::to_vec(v).unwrap())
    }
}
trait RespJson {
    async fn json_value(self) -> Result<Value, String>;
}
impl RespJson for reqwest::Response {
    async fn json_value(self) -> Result<Value, String> {
        let b = self.bytes().await.map_err(|e| e.to_string())?;
        serde_json::from_slice(&b).map_err(|e| e.to_string())
    }
}
