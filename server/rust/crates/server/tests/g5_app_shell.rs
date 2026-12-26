//! 묶음 J: the in-process shell hooks (no real window or notification — fake
//! hooks record the calls) and the HTTP channel's folder pick round trip,
//! which the sequential differential runner cannot drive.

use risupost_server::app_shell::{self, ShellHooks};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

const SHELL: &str = "test-shell-channel";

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

async fn post(c: &reqwest::Client, url: &str, h: &[(&str, &str)], body: Value) -> (u16, Value) {
    let mut rb = c.post(url).header("content-type", "application/json").body(body.to_string());
    for (k, v) in h {
        rb = rb.header(*k, *v);
    }
    let r = rb.send().await.unwrap();
    let st = r.status().as_u16();
    (st, serde_json::from_slice(&r.bytes().await.unwrap()).unwrap_or(Value::Null))
}

async fn get(c: &reqwest::Client, url: &str, h: &[(&str, &str)]) -> (u16, Value) {
    let mut rb = c.get(url);
    for (k, v) in h {
        rb = rb.header(*k, *v);
    }
    let r = rb.send().await.unwrap();
    let st = r.status().as_u16();
    (st, serde_json::from_slice(&r.bytes().await.unwrap()).unwrap_or(Value::Null))
}

async fn start(dir: PathBuf) -> Server {
    std::fs::create_dir_all(&dir).unwrap();
    let env: HashMap<String, String> = [
        ("PORT", "0"),
        ("POCKETRISU_HOST", "127.0.0.1"),
        ("RISU_UPDATE_CHECK", "false"),
        ("RISU_TUNNEL_DISABLED", "true"),
        ("POCKETRISU_SHELL_TOKEN", SHELL),
        ("RISUPOST_SHELL_PLATFORM", "windows"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_string(), v.to_string()))
    .chain([("RISUPOST_DEFAULT_DATA_DIR".to_string(), dir.to_string_lossy().into_owned())])
    .collect();
    let cfg = risupost_server::Config::from_map(env, dir.clone());
    let handle = tokio::task::spawn_blocking(move || risupost_server::start(cfg).unwrap()).await.unwrap();
    let base = format!("http://127.0.0.1:{}", handle.port);
    let c = reqwest::Client::builder().no_proxy().build().unwrap();
    let (_, v) = post(&c, &format!("{base}/api/shell-login"), &[], json!({"token": SHELL})).await;
    Server { handle: Some(handle), base, token: v["token"].as_str().unwrap().to_string(), dir }
}

#[derive(Default)]
struct FakeShell {
    notified: Mutex<Vec<(String, String)>>,
    picks: Mutex<Vec<(String, PathBuf)>>,
    answer: Option<PathBuf>,
}
impl ShellHooks for FakeShell {
    fn notify(&self, title: &str, body: &str) {
        self.notified.lock().unwrap().push((title.into(), body.into()));
    }
    fn pick_folder(&self, title: &str, start: &Path) -> Option<PathBuf> {
        self.picks.lock().unwrap().push((title.into(), start.to_path_buf()));
        self.answer.clone()
    }
}

fn tmp(tag: &str) -> PathBuf {
    std::env::temp_dir().join(format!("risupost-g5-{tag}-{}", uuid::Uuid::new_v4()))
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn in_process_hooks_replace_the_http_channel() {
    let dir = tmp("hooks");
    let fake = Arc::new(FakeShell { answer: Some(PathBuf::from("D:\\Picked")), ..Default::default() });
    // Registered before start, as a shell would.
    app_shell::bridge(&dir).set_hooks(fake.clone());
    let s = start(dir.clone()).await;
    let c = reqwest::Client::builder().no_proxy().build().unwrap();
    let auth = [("risu-auth", s.token.as_str())];
    let (_, info) = get(&c, &format!("{}/api/app/info", s.base), &auth).await;
    assert_eq!(info["canPickFolder"], true, "hooks count as a connected shell");
    let (st, v) = post(&c, &format!("{}/api/app/notify", s.base), &auth, json!({"title": "Done", "body": "reply ready"})).await;
    assert_eq!((st, v), (200, json!({"status": "queued"})));
    assert_eq!(fake.notified.lock().unwrap().as_slice(), &[("Done".to_string(), "reply ready".to_string())]);
    let (st, v) = post(&c, &format!("{}/api/app/pick-folder", s.base), &auth, json!({"title": "Choose"})).await;
    assert_eq!(st, 200);
    assert_eq!(v["path"], "D:\\Picked");
    assert_eq!(fake.picks.lock().unwrap()[0].0, "Choose");
    // Opened files from the shell process, then read by the page.
    let file = dir.join("x.risup");
    std::fs::write(&file, b"preset").unwrap();
    let n = app_shell::bridge(&dir).open_files(&[file.to_string_lossy().into_owned(), "rel.charx".into()]);
    assert_eq!(n, 1);
    let (_, ev) = get(&c, &format!("{}/api/app/page-events", s.base), &auth).await;
    assert_eq!(ev["events"][0]["kind"], "preset");
    let url = ev["events"][0]["url"].as_str().unwrap().to_string();
    let body = c.get(format!("{}{url}", s.base)).header("risu-auth", &s.token).send().await.unwrap().bytes().await.unwrap();
    assert_eq!(&body[..], b"preset");
    // Nothing went to the HTTP shell queue meanwhile.
    app_shell::bridge(&dir).clear_hooks();
    let (st, v) = get(&c, &format!("{}/api/app/shell-events", s.base), &[("x-risupost-shell", SHELL)]).await;
    assert_eq!(st, 200);
    assert_eq!(v["events"], json!([]));
}

#[derive(Default)]
struct UpdatingShell {
    checks: Mutex<Vec<bool>>,
    installs: Mutex<u32>,
    version_installs: Mutex<Vec<String>>,
}
impl ShellHooks for UpdatingShell {
    fn notify(&self, _: &str, _: &str) {}
    fn pick_folder(&self, _: &str, _: &Path) -> Option<PathBuf> {
        None
    }
    fn update_status(&self) -> Option<Value> {
        Some(json!({"supported": true, "phase": "idle"}))
    }
    fn update_check(&self, force: bool) -> Option<Value> {
        self.checks.lock().unwrap().push(force);
        Some(json!({"supported": true, "phase": "available"}))
    }
    fn update_install(&self) -> Option<Value> {
        *self.installs.lock().unwrap() += 1;
        Some(json!({"status": "started"}))
    }
    fn supports_version_switch(&self) -> bool {
        true
    }
    fn update_install_version(&self, version: &str) -> Option<Value> {
        self.version_installs.lock().unwrap().push(version.to_string());
        Some(json!({"status": "started", "version": version}))
    }
}

/// The update routes reach the shell only with the page session, from
/// loopback, AND the shell token; shells without update support answer 404.
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn update_routes_need_the_shell_token() {
    let dir = tmp("update");
    let fake = Arc::new(UpdatingShell::default());
    app_shell::bridge(&dir).set_hooks(fake.clone());
    let s = start(dir.clone()).await;
    let c = reqwest::Client::builder().no_proxy().build().unwrap();
    let auth = [("risu-auth", s.token.as_str())];
    let both = [("risu-auth", s.token.as_str()), ("x-risupost-shell", SHELL)];
    let wrong = [("risu-auth", s.token.as_str()), ("x-risupost-shell", "not-the-token")];
    for path in ["/api/app/update/check", "/api/app/update/install", "/api/app/update/install-version"] {
        let url = format!("{}{path}", s.base);
        let (st, _) = post(&c, &url, &[], json!({})).await;
        assert!(st == 400 || st == 401, "{path} without a session: {st}");
        let (st, _) = post(&c, &url, &auth, json!({})).await;
        assert_eq!(st, 403, "{path} without the shell token");
        let (st, _) = post(&c, &url, &wrong, json!({})).await;
        assert_eq!(st, 403, "{path} with a wrong shell token");
        let (st, _) = post(&c, &url, &[("x-risupost-shell", SHELL)], json!({})).await;
        assert!(st == 400 || st == 401, "{path} with the token but no session: {st}");
    }
    let (st, _) = get(&c, &format!("{}/api/app/update", s.base), &auth).await;
    assert_eq!(st, 403);
    assert!(fake.checks.lock().unwrap().is_empty());
    assert_eq!(*fake.installs.lock().unwrap(), 0);

    let (st, v) = get(&c, &format!("{}/api/app/update", s.base), &both).await;
    assert_eq!((st, v["phase"].clone()), (200, json!("idle")));
    let (st, v) = post(&c, &format!("{}/api/app/update/check", s.base), &both, json!({"force": true})).await;
    assert_eq!((st, v["phase"].clone()), (200, json!("available")));
    let (st, _) = post(&c, &format!("{}/api/app/update/check", s.base), &both, json!({})).await;
    assert_eq!(st, 200);
    assert_eq!(fake.checks.lock().unwrap().as_slice(), &[true, false]);
    let (st, v) = post(&c, &format!("{}/api/app/update/install", s.base), &both, json!({})).await;
    assert_eq!((st, v), (200, json!({"status": "started"})));
    assert_eq!(*fake.installs.lock().unwrap(), 1);
    let (st, v) = post(&c, &format!("{}/api/app/update/install-version", s.base), &both, json!({"version": "1.5.0"})).await;
    assert_eq!((st, v), (200, json!({"status": "started", "version": "1.5.0"})));
    assert_eq!(fake.version_installs.lock().unwrap().as_slice(), &["1.5.0".to_string()]);
    let (st, _) = post(&c, &format!("{}/api/app/update/install-version", s.base), &both, json!({"version": "../evil"})).await;
    assert_eq!(st, 400);

    // Hooks without update support (the trait defaults) and no hooks at all.
    app_shell::bridge(&dir).set_hooks(Arc::new(FakeShell::default()));
    let (st, v) = get(&c, &format!("{}/api/app/update", s.base), &both).await;
    assert_eq!((st, v), (404, json!({"supported": false})));
    app_shell::bridge(&dir).clear_hooks();
    let (st, _) = post(&c, &format!("{}/api/app/update/install", s.base), &both, json!({})).await;
    assert_eq!(st, 404);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn http_channel_pick_folder_round_trip() {
    let s = start(tmp("http")).await;
    let c = reqwest::Client::builder().no_proxy().build().unwrap();
    // The shell's long poll is open first (it counts as connected).
    let poll = {
        let c = c.clone();
        let base = s.base.clone();
        tokio::spawn(async move { get(&c, &format!("{base}/api/app/shell-events"), &[("x-risupost-shell", SHELL)]).await })
    };
    tokio::time::sleep(Duration::from_millis(200)).await;
    let pick = {
        let c = c.clone();
        let base = s.base.clone();
        let t = s.token.clone();
        tokio::spawn(async move { post(&c, &format!("{base}/api/app/pick-folder"), &[("risu-auth", t.as_str())], json!({"title": "Where"})).await })
    };
    let (st, ev) = poll.await.unwrap();
    assert_eq!(st, 200);
    let e = &ev["events"][0];
    assert_eq!(e["type"], "pick-folder");
    assert_eq!(e["title"], "Where");
    let id = e["id"].as_str().unwrap();
    let (st, _) = post(&c, &format!("{}/api/app/shell-events/reply", s.base), &[("x-risupost-shell", SHELL)], json!({"id": id, "path": "E:\\Data"})).await;
    assert_eq!(st, 200);
    let (st, v) = pick.await.unwrap();
    assert_eq!((st, v), (200, json!({"path": "E:\\Data"})));
}
