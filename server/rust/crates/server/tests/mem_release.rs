//! 0.6.0: `release_memory()` drops rebuildable caches only — the same
//! requests give the same answers afterwards, and DB patches (whose hash
//! cache was dropped) still apply.

use base64::Engine;
use risupost_server::jsobj;
use risupost_server::value::Value;
use serde_json::{json, Value as J};
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

const SHELL: &str = "test-shell-mem";
const DB: &str = "64617461626173652f64617461626173652e62696e"; // hex("database/database.bin")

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

async fn start(name: &str) -> Server {
    let dir = std::env::temp_dir().join(format!("risupost-mem-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let env: HashMap<String, String> = [
        ("PORT", "0"),
        ("POCKETRISU_HOST", "127.0.0.1"),
        ("RISU_UPDATE_CHECK", "false"),
        ("RISU_TUNNEL_DISABLED", "true"),
        ("POCKETRISU_SHELL_TOKEN", SHELL),
        ("POCKETRISU_SYNC_INTERVAL_MS", "86400000"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v.to_string()))
    .chain([("RISUPOST_DEFAULT_DATA_DIR".to_string(), dir.to_string_lossy().into_owned())])
    .collect();
    let cfg = risupost_server::Config::from_map(env, dir.clone());
    let handle = tokio::task::spawn_blocking(move || risupost_server::start(cfg).unwrap()).await.unwrap();
    let base = format!("http://127.0.0.1:{}", handle.port);
    let c = client();
    let r = c.post(format!("{base}/api/shell-login")).header("content-type", "application/json").body(json!({"token": SHELL}).to_string()).send().await.unwrap();
    let v: J = serde_json::from_slice(&r.bytes().await.unwrap()).unwrap();
    Server { handle: Some(handle), base, token: v["token"].as_str().unwrap().to_string(), dir }
}

fn client() -> reqwest::Client {
    reqwest::Client::builder().no_proxy().build().unwrap()
}

/// (status, selected headers, body) of one request.
async fn send(s: &Server, method: &str, path: &str, headers: &[(&str, &str)], body: Option<Vec<u8>>) -> (u16, Vec<String>, Vec<u8>) {
    let c = client();
    let mut rb = c.request(method.parse().unwrap(), format!("{}{path}", s.base)).header("risu-auth", &s.token);
    for (k, v) in headers {
        rb = rb.header(*k, *v);
    }
    if let Some(b) = body {
        rb = rb.body(b);
    }
    let r = rb.send().await.unwrap();
    let st = r.status().as_u16();
    let hs = ["x-db-etag", "etag", "content-type"].iter().map(|h| format!("{h}={}", r.headers().get(*h).and_then(|v| v.to_str().ok()).unwrap_or(""))).collect();
    (st, hs, r.bytes().await.unwrap().to_vec())
}

async fn jsend(s: &Server, method: &str, path: &str, headers: &[(&str, &str)], body: J) -> (u16, J) {
    let mut h = headers.to_vec();
    h.push(("content-type", "application/json"));
    let (st, _, b) = send(s, method, path, &h, Some(body.to_string().into_bytes())).await;
    (st, serde_json::from_slice(&b).unwrap_or(J::Null))
}

fn library() -> Value {
    let mut chars = Vec::new();
    for c in 0..30 {
        let mut chats = Vec::new();
        for h in 0..3 {
            let msgs: Vec<Value> = (0..20).map(|m| jsobj! {"role" => if m % 2 == 1 { "char" } else { "user" }, "data" => format!("message {m} {{{{inlay::inl-{c}}}}}"), "chatId" => format!("m{c}-{h}-{m}")}).collect();
            chats.push(jsobj! {"id" => format!("ch-{c}-{h}"), "name" => format!("chat {h}"), "message" => Value::from(msgs)});
        }
        chars.push(jsobj! {
            "chaId" => format!("cha-{c}"), "name" => format!("Char {c}"), "type" => "character", "image" => format!("assets/a{c}.png"),
            "emotionImages" => Value::from(vec![Value::from(vec![Value::from("e"), Value::from(format!("assets/a{}.png", c + 1))])]),
            "additionalAssets" => Value::from(vec![Value::from(vec![Value::from("x"), Value::from(format!("assets/a{}.png", c + 2)), Value::from("png")])]),
            "chats" => Value::from(chats)
        });
    }
    jsobj! {"characters" => Value::from(chars), "modules" => Value::new_arr(), "botPresets" => Value::from(vec![jsobj!{"id" => "p1", "name" => "P"}]), "botPresetsId" => 0.0}
}

/// Requests that fill the caches (client view encoding, patch hashes,
/// manifests, page caches, index.html) and whose answers must not change.
async fn reads(s: &Server) -> Vec<String> {
    let mut out = Vec::new();
    let (st, hs, b) = send(s, "GET", "/api/read", &[("file-path", DB)], None).await;
    out.push(format!("read {st} {hs:?} {}", hex::encode(md5_of(&b))));
    let (st, _, b) = send(s, "GET", "/api/read", &[("file-path", &hex::encode("assets/a3.png"))], None).await;
    out.push(format!("asset {st} {}", hex::encode(md5_of(&b))));
    for p in ["/api/db/stats/characters", "/api/maintenance/orphans/preview", "/api/asset-manifests/owner/character/cha-1"] {
        let (st, _, b) = send(s, "GET", p, &[], None).await;
        out.push(format!("{p} {st} {}", strip_times(&b)));
    }
    let (st, v) = jsend(s, "POST", "/api/maintenance/backup-selftest/run", &[], json!({})).await;
    let mut r = v["result"].clone();
    for k in ["startedAt", "finishedAt", "durationMs"] {
        r.as_object_mut().map(|o| o.remove(k));
    }
    out.push(format!("selftest {st} {r}"));
    let (st, _, b) = send(s, "GET", "/", &[], None).await;
    out.push(format!("index {st} {}", b.len()));
    out
}

fn md5_of(b: &[u8]) -> Vec<u8> {
    use md5::Digest;
    md5::Md5::digest(b).to_vec()
}

fn strip_times(b: &[u8]) -> String {
    let Ok(mut v) = serde_json::from_slice::<J>(b) else { return String::from_utf8_lossy(b).into_owned() };
    fn walk(v: &mut J) {
        match v {
            J::Object(o) => {
                o.retain(|k, _| !k.ends_with("Ms") && !k.ends_with("At") && k != "timings");
                o.values_mut().for_each(walk);
            }
            J::Array(a) => a.iter_mut().for_each(walk),
            _ => {}
        }
    }
    walk(&mut v);
    v.to_string()
}

async fn fill(s: &Server) -> String {
    let body = risupost_server::risusave::encode_legacy(&library());
    let (st, _, b) = send(s, "POST", "/api/write", &[("file-path", DB), ("content-type", "application/octet-stream")], Some(body)).await;
    assert_eq!(st, 200, "{}", String::from_utf8_lossy(&b));
    let v: J = serde_json::from_slice(&b).unwrap();
    let rows: Vec<J> = (0..40).map(|i| json!({"key": format!("assets/a{i}.png"), "value": base64::engine::general_purpose::STANDARD.encode(vec![i as u8; 4096])})).collect();
    let (st, _) = jsend(s, "POST", "/api/assets/bulk-write", &[], J::Array(rows)).await;
    assert_eq!(st, 200);
    let (st, _) = jsend(s, "POST", "/api/characters/cha-5/archive", &[], json!({})).await;
    assert_eq!(st, 200);
    v["serverHash"].as_str().map(str::to_string).unwrap_or_else(|| v["serverHash"].to_string())
}

async fn patch(s: &Server, hash: &str) -> (u16, String, Vec<String>) {
    let (st, v) = jsend(
        s,
        "POST",
        "/api/patch",
        &[("file-path", DB)],
        json!({"expectedHash": hash, "patch": [{"op": "replace", "path": "/characters/0/name", "value": "Renamed"}, {"op": "add", "path": "/newKey", "value": 1.5}]}),
    )
    .await;
    let after = reads(s).await;
    (st, strip_times(v.to_string().as_bytes()), after)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn release_memory_keeps_answers() {
    let a = start("a").await;
    let b = start("b").await;
    let ha = fill(&a).await;
    let hb = fill(&b).await;
    assert_eq!(ha, hb);
    let first = reads(&a).await;
    assert_eq!(first, reads(&a).await, "reads are repeatable");
    // Control: server b patches with every cache warm.
    let _ = reads(&b).await;
    let control = patch(&b, &hb).await;
    assert_eq!(control.0, 200, "{}", control.1);

    let r = risupost_server::release_memory();
    assert!(r.servers >= 2, "{r:?}");
    assert!(r.manifest_entries > 0 && r.db_derived > 0 && r.sqlite > 0, "{r:?}");
    assert_eq!(first, reads(&a).await, "same answers after release_memory");

    // Again with cold caches, then a patch against the hash cache rebuilt from the view.
    risupost_server::release_memory();
    let after = patch(&a, &ha).await;
    assert_eq!(after.0, 200, "{}", after.1);
    assert_eq!(after.1, control.1, "patch answer");
    assert_eq!(after.2, control.2, "reads after the patch");
    // A second release right after the patch (persist still pending) keeps the change.
    risupost_server::release_memory();
    assert_eq!(reads(&a).await, control.2);
}
