//! 0.8.3: `/api/asset` answers single byte ranges of big (streamed) assets
//! with 206. Before, a Range request got 200 and the whole file, and a
//! paused <audio>/<video> kept that connection — one of the page's six to
//! the app server — until it had read everything.

use futures_util::StreamExt;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::time::{Duration, Instant};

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

fn hex(s: &str) -> String {
    s.bytes().map(|b| format!("{b:02x}")).collect()
}

async fn start_server() -> Server {
    let dir = std::env::temp_dir().join(format!("risupost-range-{}", uuid::Uuid::new_v4()));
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

/// Writes `data` at `key`; returns the session cookie `/api/asset` needs.
async fn put(s: &Server, key: &str, data: &[u8]) -> String {
    let c = client();
    let w = c
        .post(format!("{}/api/write", s.base))
        .header("risu-auth", &s.token)
        .header("x-session-id", "range-test")
        .header("file-path", hex(key))
        .header("content-type", "application/octet-stream")
        .body(data.to_vec())
        .send()
        .await
        .unwrap();
    assert_eq!(w.status(), 200, "write: {}", w.text().await.unwrap_or_default());
    let r = c.post(format!("{}/api/session", s.base)).header("risu-auth", &s.token).header("x-session-id", "range-test").send().await.unwrap();
    r.headers().get("set-cookie").and_then(|v| v.to_str().ok()).and_then(|v| v.split(';').next()).unwrap().to_string()
}

struct Got {
    status: u16,
    headers: reqwest::header::HeaderMap,
    body: Vec<u8>,
}

async fn get(s: &Server, cookie: &str, key: &str, extra: &[(&str, &str)]) -> Got {
    let mut rb = client().get(format!("{}/api/asset/{}", s.base, hex(key))).header("cookie", cookie);
    for (k, v) in extra {
        rb = rb.header(*k, *v);
    }
    let r = rb.send().await.unwrap();
    let status = r.status().as_u16();
    let headers = r.headers().clone();
    let body = r.bytes().await.unwrap().to_vec();
    Got { status, headers, body }
}

fn h<'a>(g: &'a Got, name: &str) -> Option<&'a str> {
    g.headers.get(name).and_then(|v| v.to_str().ok())
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn big_asset_ranges() {
    let s = start_server().await;
    let key = "assets/big-video.mp4";
    let data: Vec<u8> = (0..(4usize << 20) + 777).map(|i| (i * 31 % 251) as u8).collect();
    let len = data.len();
    let cookie = put(&s, key, &data).await;

    // No Range: unchanged (200, whole body, no range headers).
    let whole = get(&s, &cookie, key, &[]).await;
    assert_eq!(whole.status, 200);
    assert_eq!(whole.body, data);
    assert_eq!(h(&whole, "content-length"), Some(len.to_string().as_str()));
    assert!(h(&whole, "content-range").is_none() && h(&whole, "accept-ranges").is_none());
    let etag = h(&whole, "etag").unwrap().to_string();
    let cc = h(&whole, "cache-control").unwrap().to_string();

    let part = |a: usize, b: usize| (format!("bytes {a}-{b}/{len}"), data[a..=b].to_vec());
    for (range, (cr, body)) in [
        ("bytes=0-9", part(0, 9)),
        ("bytes=0-0", part(0, 0)),
        ("bytes=1000000-", part(1_000_000, len - 1)),
        ("bytes=-50", part(len - 50, len - 1)),
        (&*format!("bytes=-{}", len + 10), part(0, len - 1)),
        (&*format!("bytes={}-{}", len - 1, len + 100), part(len - 1, len - 1)),
        (&*format!("bytes=300000-{}", 300000 + (1 << 20)), part(300000, 300000 + (1 << 20))),
        ("bytes=0-", part(0, len - 1)),
    ] {
        let g = get(&s, &cookie, key, &[("range", range)]).await;
        assert_eq!(g.status, 206, "{range}");
        assert_eq!(h(&g, "content-range"), Some(cr.as_str()), "{range}");
        assert_eq!(h(&g, "accept-ranges"), Some("bytes"), "{range}");
        assert_eq!(h(&g, "content-length"), Some(body.len().to_string().as_str()), "{range}");
        assert_eq!(h(&g, "etag"), Some(etag.as_str()));
        assert_eq!(h(&g, "cache-control"), Some(cc.as_str()));
        assert!(g.body == body, "{range}: body differs ({} bytes)", g.body.len());
    }

    // Not satisfiable: 416 with the length.
    for range in [format!("bytes={len}-"), format!("bytes={}-{}", len + 5, len + 9), "bytes=-0".to_string()] {
        let g = get(&s, &cookie, key, &[("range", &range)]).await;
        assert_eq!(g.status, 416, "{range}");
        assert_eq!(h(&g, "content-range"), Some(format!("bytes */{len}").as_str()), "{range}");
    }

    // Ignored (whole body, 200): several ranges, bad syntax, other units, stale If-Range.
    for extra in [
        vec![("range", "bytes=0-1,5-6")],
        vec![("range", "bytes=9-2")],
        vec![("range", "bytes=a-b")],
        vec![("range", "items=0-1")],
        vec![("range", "bytes=0-9"), ("if-range", "\"other\"")],
    ] {
        let g = get(&s, &cookie, key, &extra).await;
        assert_eq!(g.status, 200, "{extra:?}");
        assert!(g.body == data, "{extra:?}");
    }
    let g = get(&s, &cookie, key, &[("range", "bytes=0-9"), ("if-range", &etag)]).await;
    assert_eq!(g.status, 206);
    assert_eq!(g.body, data[..10].to_vec());

    // A fresh conditional request is still 304.
    let g = get(&s, &cookie, key, &[("if-none-match", &etag), ("range", "bytes=0-9")]).await;
    assert_eq!(g.status, 304);

    // An octet-stream asset (compressible type): the range is never gzipped.
    let raw_key = "assets/blob-without-type";
    let cookie = put(&s, raw_key, &data).await;
    let g = get(&s, &cookie, raw_key, &[("range", "bytes=10-19"), ("accept-encoding", "gzip")]).await;
    assert_eq!(g.status, 206);
    assert!(h(&g, "content-encoding").is_none());
    assert_eq!(g.body, data[10..20].to_vec());
}

/// Small assets (sent whole from memory) keep their old answer: 200.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn small_asset_ignores_range() {
    let s = start_server().await;
    let key = "assets/small.png";
    let data = vec![7u8; 5000];
    let cookie = put(&s, key, &data).await;
    let g = get(&s, &cookie, key, &[("range", "bytes=0-9")]).await;
    assert_eq!(g.status, 200);
    assert_eq!(g.body, data);
}

/// Readers that take part of a middle range and leave: the server keeps
/// answering and the asset can be replaced and read whole right after.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn abandoned_range_reads_let_go() {
    let s = start_server().await;
    let key = "assets/big-audio.wav";
    let data: Vec<u8> = (0..(8usize << 20)).map(|i| (i % 253) as u8).collect();
    let cookie = put(&s, key, &data).await;
    let mut held = Vec::new();
    for i in 0..12usize {
        let r = client()
            .get(format!("{}/api/asset/{}", s.base, hex(key)))
            .header("cookie", &cookie)
            .header("range", format!("bytes={}-", (i + 1) * 300_000))
            .send()
            .await
            .unwrap();
        assert_eq!(r.status(), 206);
        let mut st = r.bytes_stream();
        let first = st.next().await.unwrap().unwrap();
        assert_eq!(first[0], (((i + 1) * 300_000) % 253) as u8);
        held.push(st);
    }
    drop(held); // the media elements went away
    tokio::time::sleep(Duration::from_millis(300)).await;
    let t = Instant::now();
    let replaced: Vec<u8> = data.iter().map(|b| b.wrapping_add(1)).collect();
    let cookie2 = put(&s, key, &replaced).await;
    let g = get(&s, &cookie2, key, &[("range", "bytes=-100")]).await;
    assert_eq!(g.status, 206);
    assert_eq!(g.body, replaced[replaced.len() - 100..].to_vec());
    let g = get(&s, &cookie2, key, &[]).await;
    assert!(g.body == replaced);
    assert!(t.elapsed() < Duration::from_secs(5), "took {:?}", t.elapsed());
}
