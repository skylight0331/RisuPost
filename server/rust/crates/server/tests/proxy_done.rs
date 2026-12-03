//! 0.8.3: an SSE answer relayed by `/proxy2` (and `/proxy-stream-jobs`) ends
//! a little after its `data: [DONE]` event even when the upstream keeps the
//! connection open, and the upstream connection is let go. Before, each such
//! answer held one of the page's six connections to the app server for good;
//! the sixth stopped every request the app makes until a restart.

use axum::body::Body;
use axum::extract::{Query, State};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use bytes::Bytes;
use futures_util::StreamExt;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

type Open = Arc<AtomicUsize>;

/// Upstream answers in flight (a guard per response body).
struct Guard(Open);
impl Drop for Guard {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

/// `n` data events `gap` ms apart, then `[DONE]` when `done=1`, then one
/// more data event after `extra` ms when given, then: closes when `close=1`,
/// else stays open (a `: ping` every `ping` ms when given).
async fn mock_sse(State(open): State<Open>, Query(q): Query<HashMap<String, String>>) -> Response {
    let get = |k: &str| q.get(k).and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
    let (n, gap, done, extra, ping, close) = (get("n").max(1), get("gap"), get("done") == 1, get("extra"), get("ping"), get("close") == 1);
    open.fetch_add(1, Ordering::SeqCst);
    let g = Guard(open);
    // (delay before, chunk) in order, then the tail: close, pings or silence
    let mut steps: Vec<(u64, String)> = (0..n).map(|i| (if i > 0 { gap } else { 0 }, format!("data: {{\"i\":{i}}}

"))).collect();
    if done {
        steps.push((0, "data: [DONE]

".into()));
    }
    if extra > 0 {
        steps.push((extra, "data: {\"extra\":true}

".into()));
    }
    let s = futures_util::stream::unfold((0usize, g), move |(i, g)| {
        let step = steps.get(i).cloned();
        async move {
            let chunk = match step {
                Some((delay, c)) => {
                    tokio::time::sleep(Duration::from_millis(delay)).await;
                    c
                }
                None if close => return None,
                None if ping > 0 => {
                    tokio::time::sleep(Duration::from_millis(ping)).await;
                    ": ping

".to_string()
                }
                None => {
                    std::future::pending::<()>().await;
                    unreachable!()
                }
            };
            Some((Ok::<_, std::io::Error>(Bytes::from(chunk)), (i + 1, g)))
        }
    });
    ([("content-type", "text/event-stream")], Body::from_stream(s)).into_response()
}

async fn start_mock() -> (String, Open) {
    let open: Open = Arc::default();
    let app = Router::new().route("/sse", get(mock_sse).post(mock_sse)).with_state(open.clone());
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
    (base, open)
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

fn client() -> reqwest::Client {
    reqwest::Client::builder().no_proxy().build().unwrap()
}

async fn start_server() -> Server {
    let dir = std::env::temp_dir().join(format!("risupost-done-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let env: HashMap<String, String> = [("PORT", "0"), ("POCKETRISU_HOST", "127.0.0.1"), ("RISU_UPDATE_CHECK", "false"), ("RISU_TUNNEL_DISABLED", "true")]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
    let cfg = risupost_server::Config::from_map(env, dir.clone());
    let handle = tokio::task::spawn_blocking(move || risupost_server::start(cfg).expect("start")).await.unwrap();
    let base = format!("http://127.0.0.1:{}", handle.port);
    let c = client();
    let pw = "0123456789abcdef";
    let post = |path: &str, body: Value| c.post(format!("{base}{path}")).header("content-type", "application/json").body(body.to_string());
    post("/api/set_password", json!({"password": pw})).send().await.unwrap();
    let v: Value = serde_json::from_slice(&post("/api/login", json!({"password": pw})).send().await.unwrap().bytes().await.unwrap()).unwrap();
    Server { handle: Some(handle), base, token: v["token"].as_str().unwrap().to_string(), dir }
}

fn urlencode(s: &str) -> String {
    url::form_urlencoded::byte_serialize(s.as_bytes()).collect::<String>().replace('+', "%20")
}

fn proxy2(c: &reqwest::Client, s: &Server, target: &str) -> reqwest::RequestBuilder {
    c.post(format!("{}/proxy2", s.base)).header("risu-auth", &s.token).header("risu-url", urlencode(target)).header("risu-header", "%7B%7D")
}

/// The whole relayed body and how long until it ended (None: not within `limit`).
async fn read_all(rb: reqwest::RequestBuilder, limit: Duration) -> (String, Option<Duration>) {
    let t0 = Instant::now();
    let mut got = Vec::new();
    let r = tokio::time::timeout(limit, async {
        let resp = rb.send().await.unwrap();
        assert_eq!(resp.status(), 200);
        let mut st = resp.bytes_stream();
        while let Some(c) = st.next().await {
            got.extend_from_slice(&c.unwrap());
        }
    })
    .await;
    (String::from_utf8_lossy(&got).into_owned(), r.ok().map(|_| t0.elapsed()))
}

async fn settle(open: &Open, limit: Duration) -> usize {
    let t = Instant::now() + limit;
    while open.load(Ordering::SeqCst) > 0 && Instant::now() < t {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    open.load(Ordering::SeqCst)
}

fn events(n: u64) -> String {
    (0..n).map(|i| format!("data: {{\"i\":{i}}}\n\n")).collect()
}

/// Eight answers whose upstream never closes after `[DONE]` (pinging or
/// silent): each ends shortly after `[DONE]` with every byte up to it, and
/// no upstream connection is left.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn proxy2_ends_answers_left_open_after_done() {
    let (mock, open) = start_mock().await;
    let s = start_server().await;
    let c = client();
    let runs = futures_util::future::join_all((0..8).map(|i| {
        let target = format!("{mock}/sse?n=3&gap=20&done=1&ping={}", if i % 2 == 0 { 500 } else { 0 });
        read_all(proxy2(&c, &s, &target), Duration::from_secs(10))
    }))
    .await;
    for (body, took) in &runs {
        let took = took.expect("the answer did not end");
        assert!(body.starts_with(&format!("{}data: [DONE]\n\n", events(3))), "body: {body:?}");
        assert!(took >= Duration::from_millis(2500) && took < Duration::from_secs(6), "ended after {took:?}");
    }
    assert_eq!(settle(&open, Duration::from_secs(3)).await, 0, "upstream connections left open");
}

/// An upstream that closes right after `[DONE]`: unchanged (same bytes, ends
/// at once, no wait for the grace).
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn proxy2_closing_upstream_is_unchanged() {
    let (mock, open) = start_mock().await;
    let s = start_server().await;
    let (body, took) = read_all(proxy2(&client(), &s, &format!("{mock}/sse?n=4&gap=30&done=1&close=1")), Duration::from_secs(10)).await;
    assert_eq!(body, format!("{}data: [DONE]\n\n", events(4)));
    assert!(took.unwrap() < Duration::from_secs(2), "took {took:?}");
    assert_eq!(settle(&open, Duration::from_secs(2)).await, 0);
}

/// A stream without `[DONE]` (Anthropic, Gemini, anything else) is relayed
/// until the upstream ends it, however long that is.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn proxy2_stream_without_done_is_unchanged() {
    let (mock, open) = start_mock().await;
    let s = start_server().await;
    // 5 events 1 s apart (longer than the grace), then close
    let (body, took) = read_all(proxy2(&client(), &s, &format!("{mock}/sse?n=5&gap=1000&close=1")), Duration::from_secs(15)).await;
    assert_eq!(body, events(5));
    assert!(took.unwrap() >= Duration::from_secs(4));
    assert_eq!(settle(&open, Duration::from_secs(2)).await, 0);
}

/// Data after `[DONE]` is still relayed, but it does not re-arm the grace:
/// the answer ends about `SSE_DONE_GRACE` after `[DONE]`, not after the
/// last byte.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn proxy2_data_after_done_is_relayed_without_rearming() {
    let (mock, open) = start_mock().await;
    let s = start_server().await;
    let (body, took) = read_all(proxy2(&client(), &s, &format!("{mock}/sse?n=2&gap=10&done=1&extra=2000&ping=400")), Duration::from_secs(10)).await;
    let took = took.expect("the answer did not end");
    assert!(body.starts_with(&format!("{}data: [DONE]\n\ndata: {{\"extra\":true}}\n\n", events(2))), "body: {body:?}");
    assert!(took < Duration::from_millis(4500), "grace re-armed by later bytes: ended after {took:?}");
    assert_eq!(settle(&open, Duration::from_secs(3)).await, 0);
}

/// The page leaving mid-answer drops the upstream connection at once.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn proxy2_client_leaving_drops_the_upstream() {
    let (mock, open) = start_mock().await;
    let s = start_server().await;
    let resp = proxy2(&client(), &s, &format!("{mock}/sse?n=1000&gap=200")).send().await.unwrap();
    let mut st = resp.bytes_stream();
    assert!(st.next().await.unwrap().is_ok());
    assert_eq!(open.load(Ordering::SeqCst), 1);
    drop(st);
    assert_eq!(settle(&open, Duration::from_secs(3)).await, 0, "upstream still open after the page left");
}

/// A model job whose upstream sends its headers and one chunk, then goes
/// silent without ever closing (a half-dead connection): the job ends as
/// `failed` once its idle timeout passes, keeps the bytes it got, and lets
/// the upstream go — the page's stall watchdog relies on that end state.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn model_job_fails_when_upstream_stalls_without_fin() {
    let (mock, open) = start_mock().await;
    let s = start_server().await;
    let c = client();
    let r: Value = serde_json::from_slice(
        &c.post(format!("{}/api/model-jobs", s.base))
            .header("risu-auth", &s.token)
            .header("content-type", "application/json")
            .body(
                json!({
                    "targetUrl": format!("{mock}/sse?n=1"),
                    "method": "POST",
                    "headers": {},
                    "body": "{}",
                    "chatId": "stall-chat",
                    "generationId": "stall-gen",
                    "adapterKind": "test",
                    "kind": "main",
                    "streaming": true,
                    "timeoutMs": 800
                })
                .to_string(),
            )
            .send()
            .await
            .unwrap()
            .bytes()
            .await
            .unwrap(),
    )
    .unwrap();
    let id = r["jobId"].as_str().expect("job id").to_string();
    let t0 = Instant::now();
    let mut job = Value::Null;
    while t0.elapsed() < Duration::from_secs(8) {
        job = serde_json::from_slice(
            &c.get(format!("{}/api/model-jobs/{id}", s.base)).header("risu-auth", &s.token).send().await.unwrap().bytes().await.unwrap(),
        )
        .unwrap();
        if job["status"] != "running" {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert_eq!(job["status"], "failed", "job: {job}");
    assert!(job["error"].as_str().unwrap_or("").contains("timed out"), "job: {job}");
    assert_eq!(job["bytes"].as_i64().unwrap_or(0), events(1).len() as i64, "job: {job}");
    assert_eq!(settle(&open, Duration::from_secs(3)).await, 0, "upstream still open after the job failed");
}

/// `/proxy-stream-jobs` (WebSocket relay for local-network targets): the job
/// ends with `done` shortly after `[DONE]` and lets the upstream go.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn proxy_stream_job_ends_after_done() {
    let (mock, open) = start_mock().await;
    let s = start_server().await;
    let c = client();
    let r: Value = serde_json::from_slice(
        &c.post(format!("{}/proxy-stream-jobs", s.base))
            .header("risu-auth", &s.token)
            .header("content-type", "application/json")
            .body(json!({"url": format!("{mock}/sse?n=2&gap=10&done=1&ping=500"), "method": "GET", "heartbeatSec": 5}).to_string())
            .send()
            .await
            .unwrap()
            .bytes()
            .await
            .unwrap(),
    )
    .unwrap();
    let id = r["jobId"].as_str().unwrap();
    let ws_url = format!("{}/proxy-stream-jobs/{id}/ws?risu-auth={}", s.base.replace("http://", "ws://"), s.token);
    let (mut ws, _) = tokio_tungstenite::connect_async(ws_url).await.unwrap();
    let t0 = Instant::now();
    let mut last = String::new();
    let ended = tokio::time::timeout(Duration::from_secs(10), async {
        while let Some(Ok(msg)) = ws.next().await {
            let tokio_tungstenite::tungstenite::Message::Text(t) = msg else { continue };
            let v: Value = serde_json::from_str(&t).unwrap();
            last = v["type"].as_str().unwrap_or("").to_string();
            if last == "done" || last == "error" {
                return;
            }
        }
    })
    .await;
    assert!(ended.is_ok(), "no end event");
    assert_eq!(last, "done");
    assert!(t0.elapsed() < Duration::from_secs(6));
    let _ = ws.close(None).await;
    assert_eq!(settle(&open, Duration::from_secs(3)).await, 0);
}
