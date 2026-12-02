//! 0.8.3: model jobs must not starve the rest of the server.
//!
//! Every model job used to hold a blocking-pool thread (its journal writer)
//! for its whole life. The server runtime has 8 blocking threads and almost
//! every request (database reads and patches, kv reads, job create / status /
//! DELETE) runs a step on that pool, so 8 jobs waiting on slow upstreams left
//! the whole server unable to answer — including the DELETE that would stop
//! them — until an upstream ended.
//!
//! `measure_*` (ignored) print latencies for N concurrent jobs; the other
//! tests are the regression checks.

use axum::body::Body;
use axum::extract::Query;
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use bytes::Bytes;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::time::{Duration, Instant};

/// `n` chunks, one every `gap` ms (the first after `gap` too).
async fn mock_trickle(Query(q): Query<HashMap<String, String>>) -> Response {
    let n: usize = q.get("n").and_then(|v| v.parse().ok()).unwrap_or(10);
    let gap: u64 = q.get("gap").and_then(|v| v.parse().ok()).unwrap_or(200);
    let s = futures_util::stream::unfold(0usize, move |i| async move {
        if i >= n {
            return None;
        }
        tokio::time::sleep(Duration::from_millis(gap)).await;
        Some((Ok::<_, std::io::Error>(Bytes::from(format!("data: {i}\n\n"))), i + 1))
    });
    ([("content-type", "text/event-stream")], Body::from_stream(s)).into_response()
}

async fn start_mock() -> String {
    let app = Router::new().route("/trickle", get(mock_trickle).post(mock_trickle));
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
    let dir = std::env::temp_dir().join(format!("risupost-pool-{}", uuid::Uuid::new_v4()));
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
    c.post(format!("{base}/api/set_password")).header("content-type", "application/json").body(json!({"password": pw}).to_string()).send().await.unwrap();
    let v: Value = serde_json::from_slice(
        &c.post(format!("{base}/api/login")).header("content-type", "application/json").body(json!({"password": pw}).to_string()).send().await.unwrap().bytes().await.unwrap(),
    )
    .unwrap();
    Server { handle: Some(handle), base, token: v["token"].as_str().unwrap().to_string(), dir }
}

fn client() -> reqwest::Client {
    reqwest::Client::builder().no_proxy().build().unwrap()
}

fn hex(s: &str) -> String {
    s.bytes().map(|b| format!("{b:02x}")).collect()
}

async fn create_job(c: &reqwest::Client, s: &Server, target: &str, chat: &str) -> Result<String, String> {
    let r = c
        .post(format!("{}/api/model-jobs", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/json")
        .body(json!({"chatId": chat, "kind": "aux", "targetUrl": target, "body": "{}", "streaming": true}).to_string())
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_slice(&r.bytes().await.map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    v["jobId"].as_str().map(str::to_string).ok_or_else(|| v.to_string())
}

/// Milliseconds until an answer, or None when none came within `limit`.
async fn timed(limit: Duration, rb: reqwest::RequestBuilder) -> Option<u128> {
    let t = Instant::now();
    match tokio::time::timeout(limit, async { rb.send().await.ok()?.bytes().await.ok() }).await {
        Ok(Some(_)) => Some(t.elapsed().as_millis()),
        _ => None,
    }
}

struct Probe {
    db_read: Option<u128>,
    kv_read: Option<u128>,
    test_auth: Option<u128>,
    job_get: Option<u128>,
    job_create: Option<u128>,
    job_delete: Option<u128>,
}

async fn probe(c: &reqwest::Client, s: &Server, some_job: &str, target: &str, limit: Duration) -> Probe {
    let read = |key: &str| c.get(format!("{}/api/read", s.base)).header("risu-auth", &s.token).header("file-path", hex(key));
    let db_read = timed(limit, read("database/database.bin")).await;
    let kv_read = timed(limit, read("probe/none")).await;
    let test_auth = timed(limit, c.get(format!("{}/api/test_auth", s.base)).header("risu-auth", &s.token)).await;
    let job_get = timed(limit, c.get(format!("{}/api/model-jobs/{some_job}", s.base)).header("risu-auth", &s.token)).await;
    let t = Instant::now();
    let job_create = match tokio::time::timeout(limit, create_job(c, s, target, "probe-chat")).await {
        Ok(Ok(_)) => Some(t.elapsed().as_millis()),
        _ => None,
    };
    let job_delete = timed(limit, c.delete(format!("{}/api/model-jobs/{some_job}", s.base)).header("risu-auth", &s.token)).await;
    Probe { db_read, kv_read, test_auth, job_get, job_create, job_delete }
}

fn fmt(v: Option<u128>) -> String {
    v.map(|m| format!("{m}ms")).unwrap_or_else(|| "TIMEOUT".into())
}

async fn job_status(c: &reqwest::Client, s: &Server, id: &str) -> String {
    let r = c.get(format!("{}/api/model-jobs/{id}", s.base)).header("risu-auth", &s.token).send().await.unwrap();
    let v: Value = serde_json::from_slice(&r.bytes().await.unwrap()).unwrap();
    v["status"].as_str().unwrap_or("?").to_string()
}

/// Starts `n` jobs on a slow upstream (`chunks` x `gap` ms), probes the
/// server while they run, then reports when it answers again.
async fn run_case(n: usize, chunks: usize, gap: u64) -> (Probe, Option<u128>, usize) {
    let mock = start_mock().await;
    let s = start_server().await;
    let c = client();
    let slow = format!("{mock}/trickle?n={chunks}&gap={gap}");
    // All at once, like a reply plus its side requests. Creation itself may
    // stall once the pool is full: never wait forever.
    let created = futures_util::future::join_all((0..n).map(|i| {
        let (c, slow) = (c.clone(), slow.clone());
        let s = &s;
        async move { tokio::time::timeout(Duration::from_secs(3), create_job(&c, s, &slow, &format!("chat-{i}"))).await }
    }))
    .await;
    let ids: Vec<String> = created.into_iter().filter_map(|r| r.ok().and_then(Result::ok)).collect();
    println!("N={n:>2}  created {}/{n} within 3 s", ids.len());
    tokio::time::sleep(Duration::from_millis(500)).await;
    let first = ids.first().cloned().unwrap_or_default();
    let p = probe(&c, &s, &first, &format!("{mock}/trickle?n=1&gap=10"), Duration::from_secs(3)).await;
    // When does a plain storage read answer again?
    let t = Instant::now();
    let read = c.get(format!("{}/api/read", s.base)).header("risu-auth", &s.token).header("file-path", hex("probe/none"));
    let recovered = timed(Duration::from_millis((chunks as u64) * gap + 15_000), read).await.map(|_| t.elapsed().as_millis());
    drop(s);
    let made = ids.len();
    (p, recovered, made)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "measurement: prints latencies; run with --ignored --nocapture"]
async fn measure_concurrent_jobs() {
    for n in [0usize, 7, 8, 9, 12] {
        let (p, rec, _) = run_case(n, 40, 250).await; // each upstream lasts ~10 s
        println!(
            "N={n:>2}  db_read={}  kv_read={}  test_auth={}  job_get={}  job_create={}  job_delete={}  read_again_after={}",
            fmt(p.db_read),
            fmt(p.kv_read),
            fmt(p.test_auth),
            fmt(p.job_get),
            fmt(p.job_create),
            fmt(p.job_delete),
            fmt(rec)
        );
    }
}

/// Twelve jobs on upstreams that take ~10 s: the server keeps answering
/// storage, status, create and DELETE requests at once.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn many_slow_jobs_do_not_starve_other_requests() {
    let (p, _, made) = run_case(12, 40, 250).await;
    assert_eq!(made, 12, "every job was created in time");
    let limit = 2000;
    for (name, v) in [("db_read", p.db_read), ("kv_read", p.kv_read), ("job_get", p.job_get), ("job_create", p.job_create), ("job_delete", p.job_delete)] {
        assert!(v.map(|m| m < limit).unwrap_or(false), "{name} answered in {}", fmt(v));
    }
}

/// C1 (server side): big asset streams whose reader stopped reading (a paused
/// <audio>/<video> keeps its connection) hold neither the kv connection nor
/// the blocking pool: storage requests keep answering.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn stalled_asset_streams_do_not_block_storage() {
    let s = start_server().await;
    let c = client();
    let key = "assets/big-audio.mp3";
    let big: Vec<u8> = (0..(4usize << 20)).map(|i| (i * 31 % 251) as u8).collect();
    let w = c
        .post(format!("{}/api/write", s.base))
        .header("risu-auth", &s.token)
        .header("x-session-id", "pool-test")
        .header("file-path", hex(key))
        .header("content-type", "application/octet-stream")
        .body(big.clone())
        .send()
        .await
        .unwrap();
    assert_eq!(w.status(), 200, "write: {}", w.text().await.unwrap_or_default());
    let r = c.post(format!("{}/api/session", s.base)).header("risu-auth", &s.token).header("x-session-id", "pool-test").send().await.unwrap();
    let cookie = r.headers().get("set-cookie").and_then(|v| v.to_str().ok()).and_then(|v| v.split(';').next()).unwrap().to_string();
    // Twelve readers take the first piece and then stop reading.
    let mut held = Vec::new();
    for _ in 0..12 {
        let one = client(); // own connection each, like separate media elements
        let resp = one.get(format!("{}/api/asset/{}", s.base, hex(key))).header("cookie", &cookie).send().await.unwrap();
        assert_eq!(resp.status(), 200);
        let mut st = resp.bytes_stream();
        use futures_util::StreamExt;
        let first = st.next().await.unwrap().unwrap();
        assert!(!first.is_empty());
        held.push((one, st));
    }
    tokio::time::sleep(Duration::from_millis(300)).await;
    let limit = Duration::from_secs(3);
    let read = |k: &str| c.get(format!("{}/api/read", s.base)).header("risu-auth", &s.token).header("file-path", hex(k));
    let kv_read = timed(limit, read("probe/none")).await;
    let db_read = timed(limit, read("database/database.bin")).await;
    let write = timed(
        limit,
        c.post(format!("{}/api/write", s.base))
            .header("risu-auth", &s.token)
            .header("x-session-id", "pool-test")
            .header("file-path", hex("probe/small"))
            .header("content-type", "application/octet-stream")
            .body(vec![1u8; 1000]),
    )
    .await;
    // A fresh reader of the same big asset still gets all of it.
    let t = Instant::now();
    let whole = tokio::time::timeout(limit, async {
        client().get(format!("{}/api/asset/{}", s.base, hex(key))).header("cookie", &cookie).send().await.ok()?.bytes().await.ok()
    })
    .await
    .ok()
    .flatten();
    let whole_ms = t.elapsed().as_millis();
    println!("stalled asset streams x12: kv_read={} db_read={} write={} full_asset={}ms ok={}", fmt(kv_read), fmt(db_read), fmt(write), whole_ms, whole.as_ref().map(|b| b.len() == big.len()).unwrap_or(false));
    for (name, v) in [("kv_read", kv_read), ("db_read", db_read), ("write", write)] {
        assert!(v.map(|m| m < 2000).unwrap_or(false), "{name} answered in {}", fmt(v));
    }
    assert_eq!(whole.map(|b| b.len()), Some(big.len()));
    drop(held);
}

/// DELETE stops jobs whose upstreams would run for a minute, also while
/// more jobs are running than the blocking pool has threads.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn delete_stops_jobs_beyond_the_pool_size() {
    let mock = start_mock().await;
    let s = start_server().await;
    let c = client();
    let slow = format!("{mock}/trickle?n=300&gap=200"); // ~60 s each
    let mut ids = Vec::new();
    for i in 0..12 {
        ids.push(tokio::time::timeout(Duration::from_secs(5), create_job(&c, &s, &slow, &format!("chat-{i}"))).await.expect("create answered").expect("created"));
    }
    tokio::time::sleep(Duration::from_millis(500)).await;
    for id in &ids {
        let r = tokio::time::timeout(Duration::from_secs(3), c.delete(format!("{}/api/model-jobs/{id}", s.base)).header("risu-auth", &s.token).send()).await;
        assert!(matches!(r, Ok(Ok(_))), "DELETE {id} did not answer");
    }
    let deadline = Instant::now() + Duration::from_secs(5);
    for id in &ids {
        loop {
            let st = job_status(&c, &s, id).await;
            if st == "aborted" {
                break;
            }
            assert!(Instant::now() < deadline, "job {id} still {st} after DELETE");
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }
}

// ── upstreams that finish their answer but keep the connection open ─────

/// Open upstream answers right now (a guard per response body).
struct Open(std::sync::Arc<std::sync::atomic::AtomicUsize>);
impl Drop for Open {
    fn drop(&mut self) {
        self.0.fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
    }
}

/// An SSE answer that ends with `data: [DONE]` but never closes; with
/// `ping=ms` it sends a `: ping` comment that often (keep-alive), else nothing.
async fn mock_done_open(
    axum::extract::State(open): axum::extract::State<std::sync::Arc<std::sync::atomic::AtomicUsize>>,
    Query(q): Query<HashMap<String, String>>,
) -> Response {
    let ping: u64 = q.get("ping").and_then(|v| v.parse().ok()).unwrap_or(0);
    // `end=stop`: Anthropic-style end (`message_stop`, no `[DONE]` line)
    let stop = q.get("end").map(|v| v == "stop").unwrap_or(false);
    open.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
    let guard = Open(open);
    let s = futures_util::stream::unfold((0usize, guard), move |(i, g)| async move {
        let chunk = match i {
            0 => "data: {\"choices\":[{\"delta\":{\"content\":\"hello\"}}]}\n\n".to_string(),
            1 if stop => "event: message_stop\ndata: {\"type\":\"message_stop\"}\n\n".to_string(),
            1 => "data: [DONE]\n\n".to_string(),
            _ if ping > 0 => {
                tokio::time::sleep(Duration::from_millis(ping)).await;
                ": ping\n\n".to_string()
            }
            _ => {
                std::future::pending::<()>().await;
                unreachable!()
            }
        };
        Some((Ok::<_, std::io::Error>(Bytes::from(chunk)), (i + 1, g)))
    });
    ([("content-type", "text/event-stream")], Body::from_stream(s)).into_response()
}

async fn start_open_mock() -> (String, std::sync::Arc<std::sync::atomic::AtomicUsize>) {
    let open = std::sync::Arc::new(std::sync::atomic::AtomicUsize::new(0));
    let app = Router::new().route("/done-open", get(mock_done_open).post(mock_done_open)).with_state(open.clone());
    let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    tokio::spawn(async move { axum::serve(l, app).await.unwrap() });
    (base, open)
}

async fn create_job_with(c: &reqwest::Client, s: &Server, target: &str, chat: &str, timeout_ms: Option<u64>) -> Result<String, String> {
    let mut b = json!({"chatId": chat, "kind": "aux", "targetUrl": target, "body": "{}", "streaming": true});
    if let Some(t) = timeout_ms {
        b["timeoutMs"] = json!(t);
    }
    let r = c
        .post(format!("{}/api/model-jobs", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/json")
        .body(b.to_string())
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_slice(&r.bytes().await.map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    v["jobId"].as_str().map(str::to_string).ok_or_else(|| v.to_string())
}

/// Like the page: attach to the job stream, read up to `[DONE]`, stop reading.
async fn read_until_done(c: &reqwest::Client, s: &Server, id: &str) -> bool {
    use futures_util::StreamExt;
    let Ok(r) = c.get(format!("{}/api/model-jobs/{id}/stream", s.base)).header("risu-auth", &s.token).send().await else { return false };
    let mut st = r.bytes_stream();
    let mut seen = Vec::new();
    while let Some(Ok(b)) = st.next().await {
        seen.extend_from_slice(&b);
        if seen.windows(6).any(|w| w == b"[DONE]") || seen.windows(12).any(|w| w == b"message_stop") {
            return true;
        }
    }
    false
}

async fn running_count(c: &reqwest::Client, s: &Server, ids: &[String]) -> usize {
    let mut n = 0;
    for id in ids {
        if tokio::time::timeout(Duration::from_secs(3), job_status(c, s, id)).await.map(|st| st == "running").unwrap_or(false) {
            n += 1;
        }
    }
    n
}

/// One send after another, each finishing its answer (`[DONE]`) on an
/// upstream that keeps the connection open; the page stops reading at
/// `[DONE]` (and sends no DELETE). Returns what stays behind.
async fn done_but_open_case(rounds: usize, ping: u64, timeout_ms: Option<u64>, end: &str) -> (usize, usize, usize, Probe, Option<(usize, usize)>) {
    let (mock, open) = start_open_mock().await;
    let s = start_server().await;
    let c = client();
    let target = format!("{mock}/done-open?ping={ping}&end={end}");
    let mut ids = Vec::new();
    let mut answered = 0;
    for i in 0..rounds {
        let Ok(Ok(id)) = tokio::time::timeout(Duration::from_secs(3), create_job_with(&c, &s, &target, &format!("chat-{i}"), timeout_ms)).await else {
            println!("  round {i}: job create did not answer within 3 s");
            break;
        };
        if tokio::time::timeout(Duration::from_secs(3), read_until_done(&c, &s, &id)).await.unwrap_or(false) {
            answered += 1;
        } else {
            println!("  round {i}: no [DONE] within 3 s");
        }
        ids.push(id);
    }
    let first = ids.first().cloned().unwrap_or_default();
    // Jobs that ended record it a moment after their last byte: look again
    // until none runs or a few seconds passed (jobs that stay, stay).
    let settle = Instant::now() + Duration::from_secs(3);
    let mut running = running_count(&c, &s, &ids).await;
    while running > 0 && Instant::now() < settle {
        tokio::time::sleep(Duration::from_millis(100)).await;
        running = running_count(&c, &s, &ids).await;
    }
    // the mock sees a dropped upstream connection a little later still
    while open.load(std::sync::atomic::Ordering::SeqCst) > running && Instant::now() < settle {
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let upstreams = open.load(std::sync::atomic::Ordering::SeqCst);
    // (the probe makes one more job and DELETEs the first)
    let p = probe(&c, &s, &first, &format!("{mock}/done-open?ping=0"), Duration::from_secs(3)).await;
    // and once the idle timeout has passed
    let mut later = None;
    if let Some(t) = timeout_ms {
        tokio::time::sleep(Duration::from_millis(t + 1500)).await;
        later = Some((running_count(&c, &s, &ids).await, open.load(std::sync::atomic::Ordering::SeqCst)));
    }
    (answered, running, upstreams, p, later)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "measurement: prints what stays behind; run with --ignored --nocapture"]
async fn measure_done_but_open_upstreams() {
    for (rounds, ping, t, end) in [
        (8usize, 0u64, None, "done"),
        (12, 0, None, "done"),
        (12, 500, None, "done"),
        (12, 0, Some(2000u64), "done"),
        (12, 500, Some(2000), "done"),
        (12, 0, None, "stop"),
        (12, 500, None, "stop"),
        (12, 0, Some(2000), "stop"),
        (12, 500, Some(2000), "stop"),
    ] {
        let (answered, running, upstreams, p, later) = done_but_open_case(rounds, ping, t, end).await;
        println!(
            "end={end:<4} rounds={rounds:>2} ping={ping:>3}ms timeoutMs={:>6}  answered={answered}/{rounds}  running_jobs={running}  open_upstreams={upstreams}  db_read={} kv_read={} job_create={} job_delete={}  after_timeout(running,upstreams)={later:?}",
            t.map(|v| v.to_string()).unwrap_or("600000".into()),
            fmt(p.db_read),
            fmt(p.kv_read),
            fmt(p.job_create),
            fmt(p.job_delete)
        );
    }
}

/// Twelve answers in a row from upstreams that never close after `[DONE]`:
/// each job ends at `[DONE]` and the server keeps answering.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn done_but_open_upstreams_do_not_freeze_the_server() {
    let (answered, running, _upstreams, p, _) = done_but_open_case(12, 500, None, "done").await;
    assert_eq!(answered, 12, "every answer reached [DONE]");
    assert_eq!(running, 0, "jobs still running after their [DONE]");
    for (name, v) in [("db_read", p.db_read), ("kv_read", p.kv_read), ("job_get", p.job_get), ("job_create", p.job_create), ("job_delete", p.job_delete)] {
        assert!(v.map(|m| m < 2000).unwrap_or(false), "{name} answered in {}", fmt(v));
    }
}

/// Twelve answers that end without `[DONE]` on upstreams that keep pinging
/// and never close: those jobs stay (until a DELETE, or for ever while the
/// pings come — see the measurement), but they hold no thread, so the server
/// keeps answering.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn pinging_open_upstreams_do_not_freeze_the_server() {
    let (answered, _running, _upstreams, p, _) = done_but_open_case(12, 500, None, "stop").await;
    assert_eq!(answered, 12, "every answer reached its end event");
    for (name, v) in [("db_read", p.db_read), ("kv_read", p.kv_read), ("job_get", p.job_get), ("job_create", p.job_create), ("job_delete", p.job_delete)] {
        assert!(v.map(|m| m < 2000).unwrap_or(false), "{name} answered in {}", fmt(v));
    }
}
