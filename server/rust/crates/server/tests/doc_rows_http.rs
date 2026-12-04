//! R11 review fixes over HTTP: the storage's own keys are not reachable
//! through the generic file API, the format setting has its own route, and
//! a hex save folder imported into a row-format folder keeps its REMOTE
//! blocks (the database is written after `remotes/*`).

use serde_json::{json, Value as J};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

const SHELL: &str = "test-shell-doc-rows-http";
const DB_KEY: &str = "database/database.bin";

fn hexkey(k: &str) -> String {
    hex::encode(k.as_bytes())
}

struct Server {
    handle: Option<risupost_server::ServerHandle>,
    base: String,
    token: String,
}
impl Server {
    fn stop(mut self) {
        if let Some(h) = self.handle.take() {
            assert!(h.shutdown(Duration::from_secs(20)), "server did not stop");
        }
    }
}
impl Drop for Server {
    fn drop(&mut self) {
        if let Some(h) = self.handle.take() {
            h.shutdown(Duration::from_secs(20));
        }
    }
}

async fn start(dir: &Path, extra: &[(&str, &str)]) -> Server {
    let env: HashMap<String, String> = [
        ("PORT", "0"),
        ("POCKETRISU_HOST", "127.0.0.1"),
        ("RISU_UPDATE_CHECK", "false"),
        ("RISU_TUNNEL_DISABLED", "true"),
        ("POCKETRISU_SHELL_TOKEN", SHELL),
        ("POCKETRISU_SYNC_INTERVAL_MS", "86400000"),
        ("POCKETRISU_SYNC_DISCOVERY_PORT", "16194"),
    ]
    .iter()
    .chain(extra.iter())
    .map(|(k, v)| (k.to_string(), v.to_string()))
    .chain([("RISUPOST_DEFAULT_DATA_DIR".to_string(), dir.to_string_lossy().into_owned())])
    .collect();
    let cfg = risupost_server::Config::from_map(env, dir.to_path_buf());
    let handle = tokio::task::spawn_blocking(move || risupost_server::start(cfg).unwrap()).await.unwrap();
    let base = format!("http://127.0.0.1:{}", handle.port);
    let r = client().post(format!("{base}/api/shell-login")).header("content-type", "application/json").body(json!({"token": SHELL}).to_string()).send().await.unwrap();
    let v: J = serde_json::from_slice(&r.bytes().await.unwrap()).unwrap();
    Server { handle: Some(handle), base, token: v["token"].as_str().unwrap().to_string() }
}

fn client() -> reqwest::Client {
    reqwest::Client::builder().no_proxy().build().unwrap()
}

async fn send(s: &Server, method: &str, path: &str, headers: &[(&str, &str)], body: Option<Vec<u8>>) -> (u16, Vec<u8>) {
    let mut rb = client().request(method.parse().unwrap(), format!("{}{path}", s.base)).header("risu-auth", &s.token);
    for (k, v) in headers {
        rb = rb.header(*k, *v);
    }
    if let Some(b) = body {
        rb = rb.body(b);
    }
    let r = rb.send().await.unwrap();
    let st = r.status().as_u16();
    (st, r.bytes().await.unwrap().to_vec())
}

async fn send_json(s: &Server, path: &str, v: J) -> (u16, J) {
    let (st, b) = send(s, "POST", path, &[("content-type", "application/json")], Some(v.to_string().into_bytes())).await;
    (st, serde_json::from_slice(&b).unwrap_or(J::Null))
}

fn tmp(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("risupost-doc-rows-http-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn kv_keys(dir: &Path, like: &str) -> Vec<String> {
    let c = rusqlite::Connection::open(dir.join("save").join("risuai.db")).unwrap();
    let mut st = c.prepare("SELECT key FROM kv WHERE key LIKE ?1 ORDER BY key").unwrap();
    st.query_map([like], |r| r.get::<_, String>(0)).unwrap().map(|r| r.unwrap()).collect()
}

async fn format_of(s: &Server) -> J {
    let (st, b) = send(s, "GET", "/api/db/storage-format", &[], None).await;
    assert_eq!(st, 200);
    serde_json::from_slice(&b).unwrap()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn internal_keys_are_refused_and_the_setting_has_its_own_route() {
    let dir = tmp("keys");
    // The environment keeps this first start in the old format (the row
    // format is the default); the setting route is tested without it below.
    let s = start(&dir, &[("RISUPOST_DOC_FORMAT", "legacy")]).await;
    let doc = risupost_server::risusave::encode_legacy(&risupost_server::jsobj! {"temperature" => 1.0});
    assert_eq!(send(&s, "POST", "/api/write", &[("file-path", &hexkey(DB_KEY)), ("content-type", "application/octet-stream")], Some(doc)).await.0, 200);
    for key in ["doc/meta", "config/doc-format", "migration/doc-v2", "database/legacy-0.8.bin"] {
        let (st, _) = send(&s, "POST", "/api/write", &[("file-path", &hexkey(key)), ("content-type", "application/octet-stream")], Some(b"rows".to_vec())).await;
        assert_eq!(st, 403, "write {key}");
        let (st, _) = send(&s, "GET", "/api/remove", &[("file-path", &hexkey(key))], None).await;
        assert_eq!(st, 403, "remove {key}");
        let (st, _) = send_json(&s, "/api/assets/bulk-write", json!([{"key": key, "value": "cm93cw=="}])).await;
        assert_eq!(st, 403, "bulk-write {key}");
    }
    assert!(kv_keys(&dir, "config/%").is_empty() && kv_keys(&dir, "doc/%").is_empty());
    // The route: bad input refused, a format stored (next start), attempts reset.
    assert_eq!(send_json(&s, "/api/db/storage-format/setting", json!({"format": "pages"})).await.0, 400);
    assert_eq!(send_json(&s, "/api/db/storage-format/setting", json!({})).await.0, 400);
    // `legacy` stored: a start without the environment stays in the old format.
    let (st, v) = send_json(&s, "/api/db/storage-format/setting", json!({"format": "legacy"})).await;
    assert_eq!(st, 200, "{v}");
    assert_eq!(v["status"]["setting"], "legacy", "the setting shows at once");
    s.stop();
    let s = start(&dir, &[]).await;
    let f = format_of(&s).await;
    assert_eq!((f["format"].as_str(), f["wanted"].as_str(), f["formatFromEnv"].as_str()), (Some("legacy"), Some("legacy"), None), "{f}");
    let (st, v) = send_json(&s, "/api/db/storage-format/setting", json!({"format": "rows"})).await;
    assert_eq!(st, 200, "{v}");
    assert_eq!(v["status"]["format"], "legacy", "applies at the next start");
    s.stop();
    let s = start(&dir, &[]).await;
    assert_eq!(format_of(&s).await["format"], "rows", "migrated at start from the stored setting");
    let (st, v) = send_json(&s, "/api/db/storage-format/setting", json!({"resetAttempts": true})).await;
    assert_eq!(st, 200, "{v}");
    s.stop();
    let _ = std::fs::remove_dir_all(&dir);
}

/// A RisuSave block file whose only character sits in a REMOTE block.
fn blocks_with_remote(name: &str) -> Vec<u8> {
    let block = |ty: u8, n: &str, content: &[u8]| {
        let mut b = vec![ty, 0, n.len() as u8];
        b.extend_from_slice(n.as_bytes());
        b.extend_from_slice(&(content.len() as u32).to_le_bytes());
        b.extend_from_slice(content);
        b
    };
    let mut out = b"RISUSAVE\0".to_vec();
    out.extend(block(1, "root", br#"{"temperature":7}"#));
    out.extend(block(6, "remote", format!(r#"{{"name":"{name}","type":2}}"#).as_bytes()));
    out
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn hex_folder_import_keeps_remote_blocks_in_both_formats() {
    for format in ["legacy", "rows"] {
        let dir = tmp(&format!("hex-{format}"));
        let src = dir.join("old-save");
        std::fs::create_dir_all(&src).unwrap();
        std::fs::write(src.join(hexkey(DB_KEY)), blocks_with_remote("far")).unwrap();
        std::fs::write(src.join(hexkey("remotes/far.local.bin")), br#"{"chaId":"far","name":"Far","chats":[{"id":"f1","name":"Chat","message":[{"role":"user","data":"kept"}]}]}"#).unwrap();
        std::fs::write(src.join(hexkey("assets/a.png")), b"png").unwrap();
        let s = start(&dir, &[("RISUPOST_DOC_FORMAT", format)]).await;
        assert_eq!(format_of(&s).await["format"], format);
        let (st, v) = send_json(&s, "/api/migrate/save-folder/execute", json!({"path": "old-save"})).await;
        assert_eq!(st, 200, "{format}: {v}");
        let (st, b) = send(&s, "GET", "/api/read", &[("file-path", &hexkey(DB_KEY))], None).await;
        assert_eq!(st, 200);
        let db = risupost_server::risusave::decode(&bytes::Bytes::from(b), &Default::default()).unwrap();
        let ids: Vec<String> = db.get("characters").as_arr().unwrap().iter().map(|c| c.get("chaId").as_str().unwrap_or("").to_string()).collect();
        assert_eq!(ids, vec!["far"], "{format}: the character in the REMOTE block");
        // A folder that carries the storage's keys is refused as a whole.
        std::fs::write(src.join(hexkey("doc/meta")), br#"{"format":2,"state":"active"}"#).unwrap();
        let (st, _) = send_json(&s, "/api/migrate/save-folder/execute", json!({"path": "old-save"})).await;
        assert_eq!(st, 400, "{format}");
        assert_eq!(format_of(&s).await["format"], format);
        s.stop();
        let s = start(&dir, &[("RISUPOST_DOC_FORMAT", format)]).await;
        let (st, b) = send(&s, "GET", "/api/read", &[("file-path", &hexkey(DB_KEY))], None).await;
        assert_eq!(st, 200);
        let db = risupost_server::risusave::decode(&bytes::Bytes::from(b), &Default::default()).unwrap();
        assert_eq!(db.get("characters").as_arr().unwrap().len(), 1, "{format}: after a restart");
        s.stop();
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// 0.9.0: a start with neither the environment nor the setting uses the row
/// format — a new folder starts in it, an old one is moved.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_row_format_is_the_default() {
    let dir = tmp("default-new");
    let s = start(&dir, &[]).await;
    let f = format_of(&s).await;
    assert_eq!((f["format"].as_str(), f["wanted"].as_str(), f["setting"].as_str(), f["formatFromEnv"].as_str()), (Some("rows"), Some("rows"), None, None), "{f}");
    s.stop();
    let _ = std::fs::remove_dir_all(&dir);
    let dir = tmp("default-old");
    let s = start(&dir, &[("RISUPOST_DOC_FORMAT", "legacy")]).await;
    let doc = risupost_server::risusave::encode_legacy(&risupost_server::jsobj! {"temperature" => 1.0});
    assert_eq!(send(&s, "POST", "/api/write", &[("file-path", &hexkey(DB_KEY)), ("content-type", "application/octet-stream")], Some(doc)).await.0, 200);
    let (_, before) = send(&s, "GET", "/api/read", &[("file-path", &hexkey(DB_KEY))], None).await;
    s.stop();
    let s = start(&dir, &[]).await;
    let f = format_of(&s).await;
    assert_eq!((f["format"].as_str(), f["startNoteCode"].as_str()), (Some("rows"), Some("migrated")), "{f}");
    let (_, after) = send(&s, "GET", "/api/read", &[("file-path", &hexkey(DB_KEY))], None).await;
    assert_eq!(after, before);
    s.stop();
    let _ = std::fs::remove_dir_all(&dir);
}

/// POST /api/db/storage-format/drop-legacy-copy: removes the kept copy in
/// the row format; harmless otherwise; the revert works after it.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_kept_copy_is_dropped_through_its_route() {
    let dir = tmp("drop-copy");
    let s = start(&dir, &[("RISUPOST_DOC_FORMAT", "legacy")]).await;
    let doc = risupost_server::risusave::encode_legacy(&risupost_server::jsobj! {"temperature" => 3.0});
    assert_eq!(send(&s, "POST", "/api/write", &[("file-path", &hexkey(DB_KEY)), ("content-type", "application/octet-stream")], Some(doc)).await.0, 200);
    let (st, v) = send_json(&s, "/api/db/storage-format/drop-legacy-copy", json!({})).await;
    assert_eq!((st, v["dropped"].as_bool(), v["reason"].as_str()), (200, Some(false), Some("notRowFormat")), "{v}");
    let (_, before) = send(&s, "GET", "/api/read", &[("file-path", &hexkey(DB_KEY))], None).await;
    s.stop();
    let s = start(&dir, &[]).await;
    assert_eq!(format_of(&s).await["format"], "rows");
    assert!(format_of(&s).await["legacyKept"].is_number());
    let (st, v) = send_json(&s, "/api/db/storage-format/drop-legacy-copy", json!({})).await;
    assert_eq!((st, v["dropped"].as_bool(), v["reason"].as_str()), (200, Some(true), None), "{v}");
    assert!(v["removedBytes"].as_i64().unwrap() > 0, "{v}");
    assert!(v["status"]["legacyKept"].is_null(), "{v}");
    assert!(kv_keys(&dir, "database/legacy-0.8.bin").is_empty());
    let (st, v) = send_json(&s, "/api/db/storage-format/drop-legacy-copy", json!({})).await;
    assert_eq!((st, v["dropped"].as_bool(), v["reason"].as_str()), (200, Some(false), Some("noCopy")), "{v}");
    let (st, v) = send_json(&s, "/api/db/storage-format/revert", json!({})).await;
    assert_eq!(st, 200, "{v}");
    let (_, after) = send(&s, "GET", "/api/read", &[("file-path", &hexkey(DB_KEY))], None).await;
    assert_eq!(after, before);
    s.stop();
    let _ = std::fs::remove_dir_all(&dir);
}
