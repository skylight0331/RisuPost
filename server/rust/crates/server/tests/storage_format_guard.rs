//! 0.8.6 guard (`storage_format.rs`): a data folder that 0.9.0+ moved to its
//! row format (kv `doc/meta`, `database/database.bin` renamed) is never opened
//! as an empty database. Each test builds a folder with 0.8.x data, stops the
//! server, puts the folder in one of the contract's states and starts again:
//!
//! | state     | doc/meta                 | database.bin | expected       |
//! |-----------|--------------------------|--------------|----------------|
//! | legacy    | —                        | yes          | normal         |
//! | active    | `{format:2,state:active}`| renamed away | locked (409)   |
//! | active+db | `{..active}`             | yes (a 0.8.5 screen wrote one) | locked |
//! | migrating | `{..migrating}`          | yes          | normal         |
//! | reverted  | removed                  | written back | normal         |

use risupost_server::jsobj;
use risupost_server::value::Value;
use serde_json::{json, Value as J};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

const SHELL: &str = "test-shell-format-guard";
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

async fn start(dir: &Path) -> Server {
    let env: HashMap<String, String> = [
        ("PORT", "0"),
        ("POCKETRISU_HOST", "127.0.0.1"),
        ("RISU_UPDATE_CHECK", "false"),
        ("RISU_TUNNEL_DISABLED", "true"),
        ("POCKETRISU_SHELL_TOKEN", SHELL),
        ("POCKETRISU_SYNC_INTERVAL_MS", "86400000"),
        ("POCKETRISU_SYNC_DISCOVERY_PORT", "16193"),
        // The guard's contract is about a server that does not move the
        // folder itself (0.8.6, or 0.9 kept in the old format): the row
        // format is the default from 0.9.0, so these runs keep it off.
        ("RISUPOST_DOC_FORMAT", "legacy"),
    ]
    .into_iter()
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

fn code_of(b: &[u8]) -> Option<String> {
    serde_json::from_slice::<J>(b).ok().and_then(|v| v["code"].as_str().map(str::to_string))
}

fn seed() -> Value {
    let chat = |id: &str, text: &str| jsobj! {"id" => id, "name" => "Chat 1", "message" => Value::from(vec![jsobj!{"role" => "user", "data" => text}]), "note" => "", "localLore" => Value::new_arr()};
    jsobj! {
        "temperature" => 80.0,
        "characters" => Value::from(vec![
            jsobj!{"chaId" => "alice", "name" => "Alice", "chatPage" => 0.0, "chats" => Value::from(vec![chat("a1", "hello")])},
            jsobj!{"chaId" => "bob", "name" => "Bob", "chatPage" => 0.0, "chats" => Value::from(vec![chat("b1", "hi")])},
        ]),
    }
}

fn db_path(dir: &Path) -> PathBuf {
    let p = dir.join("save").join("risuai.db");
    assert!(p.exists(), "{p:?}");
    p
}

fn sql(dir: &Path) -> rusqlite::Connection {
    rusqlite::Connection::open(db_path(dir)).unwrap()
}

fn keys(dir: &Path, like: &str) -> Vec<String> {
    let c = sql(dir);
    let mut st = c.prepare("SELECT key FROM kv WHERE key LIKE ?1 ORDER BY key").unwrap();
    st.query_map([like], |r| r.get::<_, String>(0)).unwrap().map(|r| r.unwrap()).collect()
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum State {
    Legacy,
    Active,
    ActiveWithDb,
    Migrating,
    Reverted,
}

fn put_folder_in(dir: &Path, state: State) {
    let c = sql(dir);
    let meta = |s: &str| format!(r#"{{"format":2,"rev":1,"state":"{s}","rootKeyOrder":["temperature","characters"],"migratedFrom":"0.8.6","migratedAt":1}}"#);
    let put = |k: &str, v: &str| {
        c.execute("INSERT OR REPLACE INTO kv (key, value, updated_at) VALUES (?1, ?2, 1)", rusqlite::params![k, v.as_bytes()]).unwrap();
    };
    let rename = |from: &str, to: &str| {
        c.execute("UPDATE kv SET key = ?2 WHERE key = ?1", [from, to]).unwrap();
        c.execute("UPDATE manifest_chunks SET manifest_key = ?2 WHERE manifest_key = ?1", [from, to]).unwrap();
    };
    match state {
        State::Legacy => {}
        State::Active | State::ActiveWithDb | State::Reverted => {
            put("doc/meta", &meta("active"));
            put("doc/root", r#"{"temperature":80}"#);
            put("doc/char/alice", r#"{"chaId":"alice"}"#);
            rename(DB_KEY, "database/legacy-0.8.bin");
            if state == State::ActiveWithDb {
                c.execute("INSERT INTO kv (key, value, updated_at) SELECT ?1, value, 1 FROM kv WHERE key = 'database/legacy-0.8.bin'", [DB_KEY]).unwrap();
            }
            if state == State::Reverted {
                rename("database/legacy-0.8.bin", DB_KEY);
                c.execute("DELETE FROM kv WHERE key LIKE 'doc/%'", []).unwrap();
            }
        }
        State::Migrating => {
            put("doc/meta", &meta("migrating"));
            put("doc/root", r#"{"temperature":80}"#);
        }
    }
    c.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);").unwrap();
}

/// A folder with two characters, an asset, a snapshot and an inbound sync
/// token (as if a phone had paired with this device); returns that token.
async fn make_folder(dir: &Path) -> String {
    let s = start(dir).await;
    let (st, _) = send(&s, "POST", "/api/write", &[("file-path", &hexkey(DB_KEY)), ("content-type", "application/octet-stream")], Some(risupost_server::risusave::encode_legacy(&seed()))).await;
    assert_eq!(st, 200);
    let (st, _) = send(&s, "POST", "/api/write", &[("file-path", &hexkey("assets/portrait.png")), ("content-type", "application/octet-stream")], Some(b"not really a png".to_vec())).await;
    assert_eq!(st, 200);
    let (st, b) = send(&s, "POST", "/api/sync/pair", &[("content-type", "application/json")], Some(json!({"deviceId": "phone-1", "name": "phone"}).to_string().into_bytes())).await;
    assert_eq!(st, 200, "{}", String::from_utf8_lossy(&b));
    let token = serde_json::from_slice::<J>(&b).unwrap()["token"].as_str().unwrap().to_string();
    s.stop();
    token
}

struct Seen {
    read: (u16, Option<String>),
    characters: Option<usize>,
    write: (u16, Option<String>),
    patch: (u16, Option<String>),
    chat_post: (u16, Option<String>),
    export: u16,
    flush: u16,
    asset: (u16, Vec<u8>),
    sync_run: (u16, Option<String>),
    peer_index: (u16, Option<String>),
    peer_apply: (u16, Option<String>),
    pair: (u16, Option<String>),
}

async fn probe(dir: &Path, token: &str) -> Seen {
    let s = start(dir).await;
    let db = hexkey(DB_KEY);
    let (st, b) = send(&s, "GET", "/api/read", &[("file-path", &db)], None).await;
    let characters = if st == 200 && !b.is_empty() {
        let v = risupost_server::risusave::decode(&bytes::Bytes::from(b.clone()), &Default::default()).unwrap();
        v.get("characters").as_arr().map(|a| a.len())
    } else {
        None
    };
    let read = (st, code_of(&b));
    // The patch and chat posts are refused before their bodies are looked at
    // when locked; on a normal folder a wrong hash / an empty chat is enough
    // to tell the route ran.
    let (st, b) = send(&s, "POST", "/api/patch", &[("file-path", &db), ("content-type", "application/json")], Some(json!({"patch": [{"op": "replace", "path": "/temperature", "value": 1}], "expectedHash": "0"}).to_string().into_bytes())).await;
    let patch = (st, code_of(&b));
    let (st, b) = send(&s, "POST", "/api/chat-content/alice/0", &[("x-chat-id", "a1"), ("content-type", "application/json")], Some(json!({"id": "a1", "name": "Chat 1", "message": [{"role": "user", "data": "hello"}, {"role": "char", "data": "new"}]}).to_string().into_bytes())).await;
    let chat_post = (st, code_of(&b));
    let (st, _) = send(&s, "GET", "/api/backup/export", &[], None).await;
    let export = st;
    let (st, _) = send(&s, "POST", "/api/db/flush", &[], None).await;
    let flush = st;
    let asset = send(&s, "GET", "/api/read", &[("file-path", &hexkey("assets/portrait.png"))], None).await;
    let (st, b) = send(&s, "POST", "/api/sync/run", &[("content-type", "application/json")], Some(b"{}".to_vec())).await;
    let sync_run = (st, code_of(&b));
    let (st, b) = send(&s, "GET", "/api/sync/index", &[("x-sync-token", token)], None).await;
    let peer_index = (st, if st == 200 { None } else { code_of(&b) });
    // A peer's removal of everything: must never land on a locked folder.
    let change = risupost_server::risusave::pack(&jsobj! {"expect" => Value::new_obj(), "upserts" => Value::new_obj(), "removes" => Value::from(vec![Value::from("char:alice")])});
    let (st, b) = send(&s, "POST", "/api/sync/apply", &[("x-sync-token", token), ("content-type", "application/octet-stream")], Some(change)).await;
    let peer_apply = (st, code_of(&b));
    let (st, b) = send(&s, "POST", "/api/sync/pair", &[("content-type", "application/json")], Some(json!({"deviceId": "phone-2", "name": "phone 2"}).to_string().into_bytes())).await;
    let pair = (st, code_of(&b));
    // Last: a full write (on a normal folder this replaces the data).
    let (st, b) = send(&s, "POST", "/api/write", &[("file-path", &db), ("content-type", "application/octet-stream")], Some(risupost_server::risusave::encode_legacy(&jsobj! {"characters" => Value::new_arr()}))).await;
    let write = (st, code_of(&b));
    s.stop();
    Seen { read, characters, write, patch, chat_post, export, flush, asset, sync_run, peer_index, peer_apply, pair }
}

fn tmp(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("risupost-format-guard-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

async fn run(name: &str, state: State) -> (PathBuf, Seen, Vec<String>) {
    let dir = tmp(name);
    let token = make_folder(&dir).await;
    let snaps_before = keys(&dir, "database/dbbackup-%");
    put_folder_in(&dir, state);
    let seen = probe(&dir, &token).await;
    (dir, seen, snaps_before)
}

const LOCKED: (u16, Option<&str>) = (409, Some("NEW_STORAGE_FORMAT"));

fn is_locked_answer(a: &(u16, Option<String>)) -> bool {
    (a.0, a.1.as_deref()) == LOCKED
}

async fn assert_locked(name: &str, state: State) {
    let (dir, seen, snaps_before) = run(name, state).await;
    for (what, a) in [
        ("read", &seen.read),
        ("write", &seen.write),
        ("patch", &seen.patch),
        ("chat post", &seen.chat_post),
        ("sync run", &seen.sync_run),
        ("peer index", &seen.peer_index),
        ("peer apply", &seen.peer_apply),
        ("pair", &seen.pair),
    ] {
        assert!(is_locked_answer(a), "{state:?} {what}: {a:?}");
    }
    assert_eq!(seen.characters, None);
    assert_eq!(seen.export, 409);
    // Not refused (it needs the session cookie, which this test has not: 401).
    assert_ne!(seen.flush, 409, "flush is a no-op (the Android shell calls it before an update)");
    assert_eq!(seen.asset, (200, b"not really a png".to_vec()), "other data stays readable");
    // Nothing was written, renamed or removed.
    let live = keys(&dir, DB_KEY);
    assert_eq!(live.len(), usize::from(state == State::ActiveWithDb), "no database.bin appears: {live:?}");
    assert_eq!(keys(&dir, "database/legacy-0.8.bin").len(), 1);
    assert_eq!(keys(&dir, "doc/%"), vec!["doc/char/alice", "doc/meta", "doc/root"]);
    assert_eq!(keys(&dir, "assets/%"), vec!["assets/portrait.png"]);
    assert_eq!(keys(&dir, "database/dbbackup-%"), snaps_before, "snapshots neither added nor rotated");
    let _ = std::fs::remove_dir_all(&dir);
}

async fn assert_normal(name: &str, state: State) {
    let (dir, seen, _) = run(name, state).await;
    assert_eq!(seen.read.0, 200);
    assert_eq!(seen.characters, Some(2), "the old document is the data");
    assert_eq!(seen.write.0, 200);
    assert_ne!(seen.patch.1.as_deref(), Some("NEW_STORAGE_FORMAT"));
    assert_eq!(seen.chat_post.0, 200, "{:?}", seen.chat_post);
    assert_eq!(seen.export, 200);
    assert_eq!(seen.sync_run.0, 200);
    assert_eq!(seen.peer_index.0, 200);
    assert_ne!(seen.peer_apply.1.as_deref(), Some("NEW_STORAGE_FORMAT"));
    assert_eq!(seen.pair.0, 200);
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn legacy_folder_works_as_before() {
    assert_normal("legacy", State::Legacy).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn migrated_folder_is_locked() {
    assert_locked("active", State::Active).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn migrated_folder_with_a_database_written_over_it_is_locked() {
    assert_locked("active-db", State::ActiveWithDb).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn interrupted_migration_keeps_the_old_document() {
    assert_normal("migrating", State::Migrating).await;
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn reverted_folder_works_as_before() {
    assert_normal("reverted", State::Reverted).await;
}
