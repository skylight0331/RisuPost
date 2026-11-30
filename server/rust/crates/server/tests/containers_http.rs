//! 0.8.0 W4: /api/containers/* at the HTTP level — the negative cases and the
//! write-lock behaviour of a long import.

use serde_json::{json, Value as J};
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

const SHELL: &str = "test-shell-containers";

struct Server {
    handle: Option<risupost_server::ServerHandle>,
    base: String,
    token: String,
    dir: PathBuf,
}
impl Drop for Server {
    fn drop(&mut self) {
        if let Some(h) = self.handle.take() {
            h.shutdown(Duration::from_secs(10));
        }
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

async fn start(name: &str, extra: &[(&str, &str)]) -> Server {
    let dir = std::env::temp_dir().join(format!("risupost-containers-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let mut env: HashMap<String, String> = [
        ("PORT", "0"),
        ("POCKETRISU_HOST", "127.0.0.1"),
        ("RISU_UPDATE_CHECK", "false"),
        ("RISU_TUNNEL_DISABLED", "true"),
        ("POCKETRISU_SHELL_TOKEN", SHELL),
        ("POCKETRISU_SYNC_INTERVAL_MS", "86400000"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v.to_string()))
    .collect();
    env.insert("RISUPOST_DEFAULT_DATA_DIR".into(), dir.to_string_lossy().into_owned());
    for (k, v) in extra {
        env.insert(k.to_string(), v.to_string());
    }
    let cfg = risupost_server::Config::from_map(env, dir.clone());
    let handle = tokio::task::spawn_blocking(move || risupost_server::start(cfg).unwrap()).await.unwrap();
    let base = format!("http://127.0.0.1:{}", handle.port);
    let r = client().post(format!("{base}/api/shell-login")).header("content-type", "application/json").body(json!({"token": SHELL}).to_string()).send().await.unwrap();
    let v: J = serde_json::from_slice(&r.bytes().await.unwrap()).unwrap();
    Server { handle: Some(handle), base, token: v["token"].as_str().unwrap().to_string(), dir }
}

async fn js(r: reqwest::Response) -> J {
    serde_json::from_slice(&r.bytes().await.unwrap()).unwrap()
}

fn client() -> reqwest::Client {
    reqwest::Client::builder().no_proxy().build().unwrap()
}

impl Server {
    fn import(&self, kind: &str, session: &str) -> reqwest::RequestBuilder {
        client()
            .post(format!("{}/api/containers/import?kind={kind}", self.base))
            .header("risu-auth", &self.token)
            .header("x-session-id", session)
            .header("content-type", "application/x-risupost-container")
    }
    async fn write(&self, key: &str, session: &str, body: &[u8]) -> u16 {
        client()
            .post(format!("{}/api/write", self.base))
            .header("risu-auth", &self.token)
            .header("x-session-id", session)
            .header("file-path", hex::encode(key))
            .header("content-type", "application/octet-stream")
            .body(body.to_vec())
            .send()
            .await
            .unwrap()
            .status()
            .as_u16()
    }
    async fn read(&self, key: &str) -> Vec<u8> {
        client().get(format!("{}/api/read", self.base)).header("risu-auth", &self.token).header("file-path", hex::encode(key)).send().await.unwrap().bytes().await.unwrap().to_vec()
    }
}

/// A charx made by another writer (the zip crate: sizes in the headers), names as given.
fn charx(assets: &[(&str, &[u8])]) -> Vec<u8> {
    use std::io::Write;
    let mut z = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let opt = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    z.start_file("card.json", opt).unwrap();
    z.write_all(br#"{"spec":"chara_card_v3"}"#).unwrap();
    for (n, d) in assets {
        z.start_file(*n, opt).unwrap();
        z.write_all(d).unwrap();
    }
    z.finish().unwrap().into_inner()
}

/// A body sent in `pieces` chunks, `gap` apart (a slow upload).
fn slow_body(data: Vec<u8>, pieces: usize, gap: Duration) -> reqwest::Body {
    let step = data.len().div_ceil(pieces);
    let chunks: Vec<Vec<u8>> = data.chunks(step).map(|c| c.to_vec()).collect();
    let s = futures_util::stream::unfold(chunks.into_iter(), move |mut it| async move {
        let c = it.next()?;
        tokio::time::sleep(gap).await;
        Some((Ok::<_, std::io::Error>(c), it))
    });
    reqwest::Body::wrap_stream(s)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn import_stores_assets_and_refuses_bad_requests() {
    let s = start("basic", &[("RISUPOST_CONTAINER_MAX_UPLOAD_BYTES", "100000")]).await;
    let file = charx(&[("assets/icon/image/main.png", b"icon-bytes"), ("../../escape.bin", b"other")]);

    // no token
    let r = client().post(format!("{}/api/containers/import?kind=charx", s.base)).body(file.clone()).send().await.unwrap();
    assert!(r.status().is_client_error(), "{}", r.status());
    // bad kind
    let r = s.import("zip", "sess-a").body(file.clone()).send().await.unwrap();
    assert_eq!(r.status().as_u16(), 400);
    // ok: rows really written (fresh data folder: nothing else could have put them there)
    let r = s.import("charx", "sess-a").body(file.clone()).send().await.unwrap();
    assert_eq!(r.status().as_u16(), 200);
    let v: J = js(r).await;
    let key = v["assets"]["assets/icon/image/main.png"].as_str().unwrap().to_string();
    assert!(key.starts_with("assets/") && key.ends_with(".png"));
    assert_eq!(s.read(&key).await, b"icon-bytes");
    assert_eq!(s.read(v["assets"]["../../escape.bin"].as_str().unwrap()).await, b"other");
    assert!(!s.dir.parent().unwrap().join("escape.bin").exists());
    // over the upload limit: handed back to the page path, not an error
    let r = s.import("charx", "sess-a").body(vec![0u8; 200_000]).send().await.unwrap();
    assert_eq!(r.status().as_u16(), 422);
    let v: J = js(r).await;
    assert_eq!(v["fallback"], true);
    assert_eq!(v["code"], "LIMIT");
    // nothing left in the temp folder
    let left = std::fs::read_dir(s.dir.join("containers-tmp")).map(|d| d.count()).unwrap_or(0);
    assert_eq!(left, 0);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn risum_blob_bomb_goes_back_to_the_page() {
    let s = start("bomb", &[]).await;
    let main = br#"{"module":{"name":"m","assets":[]},"type":"risuModule"}"#;
    let mut f = vec![111u8, 0];
    f.extend_from_slice(&(main.len() as u32).to_le_bytes());
    f.extend(risupost_server::rpack::encode(main));
    for _ in 0..2_000_000 {
        f.extend_from_slice(&[1, 0, 0, 0, 0]);
    }
    f.push(0);
    let t = std::time::Instant::now();
    let r = s.import("risum", "sess-a").body(f).send().await.unwrap();
    assert_eq!(r.status().as_u16(), 422);
    let v: J = js(r).await;
    assert_eq!(v["fallback"], true);
    assert!(t.elapsed() < Duration::from_secs(20));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn locked_session_gets_423() {
    let s = start("locked", &[]).await;
    assert_eq!(s.write("assets/seed.png", "owner", b"x").await, 200);
    let r = s.import("charx", "someone-else").body(charx(&[])).send().await.unwrap();
    assert_eq!(r.status().as_u16(), 423);
}

/// A long import (well past POCKETRISU_SESSION_WRITE_MAX_MS) must not cost the
/// importing page its write lock: its next /api/write still succeeds.
#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn long_import_keeps_the_write_lock() {
    let s = start("long", &[("POCKETRISU_SESSION_WRITE_MAX_MS", "200")]).await;
    assert_eq!(s.write("assets/seed.png", "page-1", b"x").await, 200);
    let file = charx(&[("assets/a.bin", &[7u8; 50_000]), ("assets/b.bin", &[8u8; 50_000])]);
    let r = s.import("charx", "page-1").body(slow_body(file, 12, Duration::from_millis(100))).send().await.unwrap();
    assert_eq!(r.status().as_u16(), 200);
    tokio::time::sleep(Duration::from_millis(400)).await; // past the write timer of any guard
    assert_eq!(s.write("assets/after.png", "page-1", b"y").await, 200);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn concurrency_is_limited() {
    let s = start("gate", &[("RISUPOST_CONTAINER_CONCURRENCY", "1")]).await;
    let mut jobs = Vec::new();
    for i in 0..3u8 {
        let req = s.import("charx", "sess-a").body(slow_body(charx(&[("assets/x.bin", &[i; 1000])]), 4, Duration::from_millis(80)));
        jobs.push(tokio::spawn(async move { req.send().await.unwrap().status().as_u16() }));
    }
    for j in jobs {
        assert_eq!(j.await.unwrap(), 200);
    }
    let caps: J = js(client().get(format!("{}/api/containers/capabilities", s.base)).header("risu-auth", &s.token).send().await.unwrap()).await;
    assert_eq!(caps["peakActive"], 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn ndjson_answer_and_export_roundtrip() {
    let s = start("ndjson", &[]).await;
    let r = s.import("charx", "sess-a").header("accept", "application/x-ndjson").body(charx(&[("assets/k.bin", b"kk")])).send().await.unwrap();
    assert_eq!(r.status().as_u16(), 200);
    let text = r.text().await.unwrap();
    let last: J = serde_json::from_str(text.trim().lines().last().unwrap()).unwrap();
    assert_eq!(last["type"], "result");
    assert_eq!(last["status"], 200);
    let key = last["body"]["assets"]["assets/k.bin"].as_str().unwrap().to_string();

    // export: an unsafe entry name is refused; a good one comes back with nosniff
    let c = client();
    let start = |kind: &'static str| c.post(format!("{}/api/containers/export/start", s.base)).header("risu-auth", &s.token).header("content-type", "application/json").body(json!({"kind": kind, "name": "x.charx"}).to_string()).send();
    let id = js(start("zip").await.unwrap()).await["id"].as_str().unwrap().to_string();
    let bad = c.post(format!("{}/api/containers/export/{id}/part?op=file&name=..%2Fevil", s.base)).header("risu-auth", &s.token).body("x").send().await.unwrap();
    assert_eq!(bad.status().as_u16(), 400);
    let id = js(start("zip").await.unwrap()).await["id"].as_str().unwrap().to_string();
    let ok = c.post(format!("{}/api/containers/export/{id}/part?op=file&name=assets%2Fk.bin&src=asset&asset={}", s.base, key.replace('/', "%2F"))).header("risu-auth", &s.token).send().await.unwrap();
    assert_eq!(ok.status().as_u16(), 200);
    let batch = json!([{"name": "x_meta/k.json", "data": "e30="}, {"name": "assets/k2.bin", "asset": key}]).to_string();
    let ok = c.post(format!("{}/api/containers/export/{id}/part?op=batch", s.base)).header("risu-auth", &s.token).body(batch).send().await.unwrap();
    assert_eq!(ok.status().as_u16(), 200);
    let fin: J = js(c.post(format!("{}/api/containers/export/{id}/finish", s.base)).header("risu-auth", &s.token).send().await.unwrap()).await;
    let f = c.get(format!("{}{}", s.base, fin["url"].as_str().unwrap())).header("risu-auth", &s.token).send().await.unwrap();
    assert_eq!(f.headers().get("x-content-type-options").unwrap(), "nosniff");
    let bytes = f.bytes().await.unwrap();
    let r = s.import("charx", "sess-a").body(bytes.to_vec()).send().await.unwrap();
    let v: J = js(r).await;
    assert_eq!(v["assets"]["assets/k.bin"].as_str().unwrap(), key);
    assert_eq!(v["assets"]["assets/k2.bin"].as_str().unwrap(), key);
    assert_eq!(v["entries"], 3);
}
