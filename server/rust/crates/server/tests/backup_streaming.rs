//! Integration tests for multi-GB streaming `.bin` backup import:
//! 1. Half-duplex resumable chunked session API (`/api/backup/import/sessions*`)
//!    with idempotent chunk retry and a >8 MiB streamed CDC-chunked asset.
//! 2. Desktop zero-copy local file streaming (`/api/backup/import/local`).
//! 3. Custom `*.bin` files placed in `backupsDir` (`/api/backup/server/list` + `restore`).
//! 4. Fail-fast rejection of corrupt headers on the first chunk.

use serde_json::{json, Value as J};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

const SHELL: &str = "test-shell-backup-streaming";

struct TempDir(PathBuf);
impl TempDir {
    fn new(tag: &str) -> Self {
        let p = std::env::temp_dir().join(format!("risupost-test-{tag}-{}", risupost_server::auth::random_hex(6)));
        std::fs::create_dir_all(&p).unwrap();
        TempDir(p)
    }
    fn path(&self) -> &Path {
        &self.0
    }
}
impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

struct Server {
    handle: Option<risupost_server::ServerHandle>,
    base: String,
    token: String,
    dir: PathBuf,
}
impl Drop for Server {
    fn drop(&mut self) {
        if let Some(h) = self.handle.take() {
            h.shutdown(Duration::from_secs(20));
        }
    }
}

fn client() -> reqwest::Client {
    reqwest::Client::builder().no_proxy().build().unwrap()
}

async fn resp_json(r: reqwest::Response) -> J {
    serde_json::from_slice(&r.bytes().await.unwrap()).unwrap()
}

async fn start(dir: &Path) -> Server {
    let env: HashMap<String, String> = [
        ("PORT", "0"),
        ("POCKETRISU_HOST", "127.0.0.1"),
        ("RISU_UPDATE_CHECK", "false"),
        ("RISU_TUNNEL_DISABLED", "true"),
        ("POCKETRISU_SHELL_TOKEN", SHELL),
        ("POCKETRISU_SYNC_INTERVAL_MS", "86400000"),
        ("POCKETRISU_SYNC_DISCOVERY_PORT", "16199"),
    ]
    .iter()
    .map(|(k, v)| (k.to_string(), v.to_string()))
    .chain([("RISUPOST_DEFAULT_DATA_DIR".to_string(), dir.to_string_lossy().into_owned())])
    .collect();
    let cfg = risupost_server::Config::from_map(env, dir.to_path_buf());
    let handle = tokio::task::spawn_blocking(move || risupost_server::start(cfg).unwrap()).await.unwrap();
    let base = format!("http://127.0.0.1:{}", handle.port);
    let r = client()
        .post(format!("{base}/api/shell-login"))
        .header("content-type", "application/json")
        .body(json!({"token": SHELL}).to_string())
        .send()
        .await
        .unwrap();
    let v = resp_json(r).await;
    Server { handle: Some(handle), base, token: v["token"].as_str().unwrap().to_string(), dir: dir.to_path_buf() }
}

fn build_archive(char_name: &str, big_asset: Option<(&str, &[u8])>) -> Vec<u8> {
    let db = risupost_server::jsobj! {
        "username" => "Tester",
        "characters" => vec![risupost_server::jsobj! {
            "type" => "character",
            "chaId" => "char-1",
            "name" => char_name,
            "chats" => vec![risupost_server::jsobj! {
                "id" => "chat-1",
                "name" => "First",
                "message" => vec![risupost_server::jsobj! {
                    "role" => "char",
                    "data" => "Hello from streamed backup!",
                    "chatId" => "m1"
                }]
            }]
        }],
        "pluginCustomStorage" => risupost_server::jsobj! {
            "sampleKey" => "sampleVal"
        }
    };
    let encoded_db = risupost_server::risusave::encode_legacy(&db);
    let mut archive = risupost_server::backup::encode_entry("small.png", b"tiny-png-bytes");
    if let Some((name, data)) = big_asset {
        archive.extend(risupost_server::backup::encode_entry(name, data));
    }
    archive.extend(risupost_server::backup::encode_entry("database.risudat", &encoded_db));
    archive
}

async fn read_key(s: &Server, key: &str) -> Vec<u8> {
    let r = client()
        .get(format!("{}/api/read", s.base))
        .header("risu-auth", &s.token)
        .header("file-path", hex::encode(key.as_bytes()))
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 200, "read {key} failed");
    r.bytes().await.unwrap().to_vec()
}

#[tokio::test]
async fn chunked_session_streams_large_asset_and_handles_retry() {
    let tmp = TempDir::new("chunked");
    let s = start(tmp.path()).await;

    // 9 MiB asset (> 8 MiB STREAM_SPILL_BYTES) to exercise disk spill + CDC chunking.
    let big_bytes: Vec<u8> = (0usize..(9 * 1024 * 1024)).map(|i| (i.wrapping_mul(31) & 0xff) as u8).collect();
    let archive = build_archive("ChunkedHero", Some(("huge.bin", &big_bytes)));

    // 1. Create session
    let create = client()
        .post(format!("{}/api/backup/import/sessions", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/json")
        .header("x-session-id", "sess-chunk")
        .body(json!({"size": archive.len()}).to_string())
        .send()
        .await
        .unwrap();
    assert_eq!(create.status(), 200);
    let cj = resp_json(create).await;
    let sid = cj["sessionId"].as_str().unwrap().to_string();

    // 2. Upload in 2 MiB chunks, deliberately retrying the 2nd chunk twice (idempotent retry)
    let chunk_size = 2 * 1024 * 1024;
    let mut offset = 0usize;
    let mut retried_once = false;
    while offset < archive.len() {
        let end = (offset + chunk_size).min(archive.len());
        let slice = archive[offset..end].to_vec();
        let put = client()
            .put(format!("{}/api/backup/import/sessions/{sid}/chunks?offset={offset}", s.base))
            .header("risu-auth", &s.token)
            .header("content-type", "application/octet-stream")
            .body(slice.clone())
            .send()
            .await
            .unwrap();
        assert_eq!(put.status(), 200);
        let pj = resp_json(put).await;
        assert_eq!(pj["received"].as_u64().unwrap(), end as u64);

        if offset == chunk_size && !retried_once {
            retried_once = true;
            // Re-send same chunk at same offset: must succeed idempotently.
            let retry = client()
                .put(format!("{}/api/backup/import/sessions/{sid}/chunks?offset={offset}", s.base))
                .header("risu-auth", &s.token)
                .header("content-type", "application/octet-stream")
                .body(slice)
                .send()
                .await
                .unwrap();
            assert_eq!(retry.status(), 200);
            let rj = resp_json(retry).await;
            assert_eq!(rj["received"].as_u64().unwrap(), end as u64);
        }
        offset = end;
    }

    // 3. Commit and poll status
    let commit = client()
        .post(format!("{}/api/backup/import/sessions/{sid}/commit", s.base))
        .header("risu-auth", &s.token)
        .send()
        .await
        .unwrap();
    assert_eq!(commit.status(), 200);

    let mut done_body = J::Null;
    for _ in 0..100 {
        let st = client()
            .get(format!("{}/api/backup/import/sessions/{sid}/status", s.base))
            .header("risu-auth", &s.token)
            .send()
            .await
            .unwrap();
        assert_eq!(st.status(), 200);
        let sj = resp_json(st).await;
        if sj["state"] == "done" {
            done_body = sj;
            break;
        }
        assert_ne!(sj["state"], "error", "import failed: {sj}");
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(done_body["state"], "done");
    assert_eq!(done_body["result"]["assetsRestored"].as_u64().unwrap(), 2);

    // 4. Verify small asset, 9 MiB CDC-chunked asset, and decoded DB
    assert_eq!(read_key(&s, "assets/small.png").await, b"tiny-png-bytes");
    assert_eq!(read_key(&s, "assets/huge.bin").await, big_bytes);
    let db_raw = read_key(&s, "database/database.bin").await;
    let decoded = risupost_server::risusave::decode(&bytes::Bytes::from(db_raw), &Default::default()).unwrap();
    assert_eq!(decoded.get("characters").at(0).get("name").as_str(), Some("ChunkedHero"));
}

#[tokio::test]
async fn local_token_and_custom_server_backup_filename_restore() {
    let tmp = TempDir::new("local");
    let s = start(tmp.path()).await;

    // 1. Desktop local token zero-copy streaming import
    let local_bin = tmp.path().join("external-9gb-sim.bin");
    let archive1 = build_archive("LocalHero", None);
    std::fs::write(&local_bin, &archive1).unwrap();
    let token = risupost_server::app_shell::bridge(&s.dir).register_picked_backup(local_bin, archive1.len() as u64);

    let r = client()
        .post(format!("{}/api/backup/import/local", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/json")
        .header("x-session-id", "sess-local")
        .body(json!({"token": token}).to_string())
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 200);
    let body_text = r.text().await.unwrap();
    assert!(body_text.contains("\"type\":\"done\""), "local NDJSON missing done: {body_text}");
    let db_raw = read_key(&s, "database/database.bin").await;
    let decoded = risupost_server::risusave::decode(&bytes::Bytes::from(db_raw), &Default::default()).unwrap();
    assert_eq!(decoded.get("characters").at(0).get("name").as_str(), Some("LocalHero"));

    // 2. Arbitrary safe `*.bin` placed directly in backupsDir
    let backups_dir = s.dir.join("backups");
    std::fs::create_dir_all(&backups_dir).unwrap();
    let archive2 = build_archive("FolderHero", None);
    std::fs::write(backups_dir.join("my-custom-export.bin"), &archive2).unwrap();

    let list = client()
        .get(format!("{}/api/backup/server/list", s.base))
        .header("risu-auth", &s.token)
        .send()
        .await
        .unwrap();
    assert_eq!(list.status(), 200);
    let lj = resp_json(list).await;
    let names: Vec<&str> = lj["backups"].as_array().unwrap().iter().filter_map(|x| x["filename"].as_str()).collect();
    assert!(names.contains(&"my-custom-export.bin"), "list missing custom .bin: {names:?}");

    let restore = client()
        .post(format!("{}/api/backup/server/restore", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/json")
        .header("x-session-id", "sess-local")
        .body(json!({"filename": "my-custom-export.bin"}).to_string())
        .send()
        .await
        .unwrap();
    assert_eq!(restore.status(), 200);
    let rtext = restore.text().await.unwrap();
    assert!(rtext.contains("\"type\":\"done\""), "restore NDJSON missing done: {rtext}");
    let db_raw2 = read_key(&s, "database/database.bin").await;
    let decoded2 = risupost_server::risusave::decode(&bytes::Bytes::from(db_raw2), &Default::default()).unwrap();
    assert_eq!(decoded2.get("characters").at(0).get("name").as_str(), Some("FolderHero"));
}

#[tokio::test]
async fn corrupt_header_fails_fast_on_first_chunk() {
    let tmp = TempDir::new("corrupt");
    let s = start(tmp.path()).await;

    let create = client()
        .post(format!("{}/api/backup/import/sessions", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/json")
        .header("x-session-id", "sess-corrupt")
        .body(json!({"size": 1000}).to_string())
        .send()
        .await
        .unwrap();
    let sid = resp_json(create).await["sessionId"].as_str().unwrap().to_string();

    // Garbage non-.bin header (e.g. ZIP magic PK\x03\x04 => huge u32le name_len)
    let put = client()
        .put(format!("{}/api/backup/import/sessions/{sid}/chunks?offset=0", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/octet-stream")
        .body(b"PK\x03\x04not-a-bin-file".to_vec())
        .send()
        .await
        .unwrap();
    assert_eq!(put.status(), 400);
    let ej = resp_json(put).await;
    assert!(ej["error"].as_str().unwrap_or("").contains("Invalid backup file header"));

    // Clean up session
    let _ = client()
        .delete(format!("{}/api/backup/import/sessions/{sid}", s.base))
        .header("risu-auth", &s.token)
        .send()
        .await;
}

#[tokio::test]
async fn encrypted_backup_surfaces_real_error_code_and_filenames_are_hardened() {
    let tmp = TempDir::new("hardened");
    let s = start(tmp.path()).await;

    // 1a. Importer error mid-stream (duplicate entry) surfaces the real error message on chunk PUT
    let mut dup_archive = risupost_server::backup::encode_entry("dup.bin", b"one");
    dup_archive.extend(risupost_server::backup::encode_entry("dup.bin", b"two"));
    for i in 0..32 {
        dup_archive.extend(risupost_server::backup::encode_entry(&format!("extra_{i}.bin"), b"pad"));
    }
    let create_dup = client()
        .post(format!("{}/api/backup/import/sessions", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/json")
        .header("x-session-id", "sess-enc")
        .body(json!({"size": dup_archive.len()}).to_string())
        .send()
        .await
        .unwrap();
    assert_eq!(create_dup.status(), 200);
    let sid_dup = resp_json(create_dup).await["sessionId"].as_str().unwrap().to_string();
    let put_dup = client()
        .put(format!("{}/api/backup/import/sessions/{sid_dup}/chunks?offset=0", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/octet-stream")
        .body(dup_archive)
        .send()
        .await
        .unwrap();
    assert_eq!(put_dup.status(), 400);
    let dj = resp_json(put_dup).await;
    assert!(
        dj["error"].as_str().unwrap_or("").contains("Duplicate backup entry"),
        "expected real duplicate entry error, got: {dj}"
    );
    // DELETE waits for rollback & releases lock so next session starts immediately without 409
    let del_dup = client()
        .delete(format!("{}/api/backup/import/sessions/{sid_dup}", s.base))
        .header("risu-auth", &s.token)
        .send()
        .await
        .unwrap();
    assert_eq!(del_dup.status(), 200);

    // 1b. Encrypted backup (`encryption.risudat` with `{"type":"account"}`) surfaces real BACKUP_ENCRYPTED code on commit/status
    let encrypted = risupost_server::backup::encode_entry("encryption.risudat", br#"{"type":"account"}"#);
    let create = client()
        .post(format!("{}/api/backup/import/sessions", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/json")
        .header("x-session-id", "sess-enc")
        .body(json!({"size": encrypted.len()}).to_string())
        .send()
        .await
        .unwrap();
    assert_eq!(create.status(), 200);
    let sid = resp_json(create).await["sessionId"].as_str().unwrap().to_string();

    let put = client()
        .put(format!("{}/api/backup/import/sessions/{sid}/chunks?offset=0", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/octet-stream")
        .body(encrypted)
        .send()
        .await
        .unwrap();
    assert_eq!(put.status(), 200);
    let commit = client()
        .post(format!("{}/api/backup/import/sessions/{sid}/commit", s.base))
        .header("risu-auth", &s.token)
        .send()
        .await
        .unwrap();
    assert_eq!(commit.status(), 200);
    let mut err_code: Option<String> = None;
    for _ in 0..50 {
        let st = client()
            .get(format!("{}/api/backup/import/sessions/{sid}/status", s.base))
            .header("risu-auth", &s.token)
            .send()
            .await
            .unwrap();
        let sj = resp_json(st).await;
        if sj["state"] == "error" {
            err_code = sj["code"].as_str().map(str::to_string);
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert_eq!(err_code.as_deref(), Some("BACKUP_ENCRYPTED"));

    let del = client()
        .delete(format!("{}/api/backup/import/sessions/{sid}", s.base))
        .header("risu-auth", &s.token)
        .send()
        .await
        .unwrap();
    assert_eq!(del.status(), 200);

    // 2. Reject Windows drive-relative path `C:evil.bin` on restore/download/delete
    let bad_restore = client()
        .post(format!("{}/api/backup/server/restore", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/json")
        .header("x-session-id", "sess-enc")
        .body(json!({"filename": "C:evil.bin"}).to_string())
        .send()
        .await
        .unwrap();
    assert_eq!(bad_restore.status(), 400);

    // 3. Korean/custom `.bin` file in backupsDir downloads cleanly without HeaderValue panic
    let backups_dir = s.dir.join("backups");
    std::fs::create_dir_all(&backups_dir).unwrap();
    let sample = build_archive("KoreanNameHero", None);
    std::fs::write(backups_dir.join("내백업.bin"), &sample).unwrap();

    let dl = client()
        .get(format!("{}/api/backup/server/download/%EB%82%B4%EB%B0%B1%EC%97%85.bin", s.base))
        .header("risu-auth", &s.token)
        .send()
        .await
        .unwrap();
    assert_eq!(dl.status(), 200);
    let cd = dl.headers().get("content-disposition").unwrap().to_str().unwrap().to_string();
    assert!(cd.contains("filename*=UTF-8''"), "expected RFC 5987 header, got: {cd}");
    assert_eq!(dl.bytes().await.unwrap().len(), sample.len());
}

#[tokio::test]
async fn chunked_kv_asset_exports_with_accurate_content_length_and_serves_ranges() {
    let tmp = TempDir::new("chunked-export");
    let s = start(tmp.path()).await;

    // Seed a minimal database first
    let archive = build_archive("ChunkExportHero", None);
    let r = client()
        .post(format!("{}/api/backup/import", s.base))
        .header("risu-auth", &s.token)
        .header("content-type", "application/octet-stream")
        .header("x-session-id", "sess-exp")
        .body(archive)
        .send()
        .await
        .unwrap();
    assert_eq!(r.status(), 200);

    // Explicitly store a >2 MiB asset as CDC chunks (simulating >64 MiB streamed asset)
    // with PNG magic header so MIME sniffing + 206 Range + Export Content-Length are all tested.
    let mut png_like = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13];
    png_like.extend((0usize..(2 * 1024 * 1024 + 512 * 1024)).map(|i| ((i * 17) & 0xff) as u8));
    let kv = risupost_server::kv::Kv::open(&s.dir.join("save"), 64 * 1024).unwrap();
    kv.tx(|c| risupost_server::kv::raw::set_chunked(c, "assets/cdc_photo.bin", &png_like, 64 * 1024)).unwrap();
    drop(kv);

    // Issue a session cookie so `/api/asset/{hexKey}` authenticates cleanly
    let sess_r = client()
        .post(format!("{}/api/session", s.base))
        .header("risu-auth", &s.token)
        .header("x-session-id", "sess-exp")
        .send()
        .await
        .unwrap();
    let cookie = sess_r
        .headers()
        .get("set-cookie")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.split(';').next())
        .unwrap()
        .to_string();

    // 1. Asset endpoint serves Range + sniffed image/png MIME from CDC-chunked row
    let key_hex = hex::encode("assets/cdc_photo.bin".as_bytes());
    let asset = client()
        .get(format!("{}/api/asset/{key_hex}", s.base))
        .header("cookie", &cookie)
        .header("range", "bytes=0-1023")
        .send()
        .await
        .unwrap();
    assert_eq!(asset.status(), 206, "expected 206 Partial Content");
    assert_eq!(asset.headers().get("content-type").and_then(|v| v.to_str().ok()), Some("image/png"));
    let cr = asset.headers().get("content-range").and_then(|v| v.to_str().ok()).unwrap_or("");
    assert_eq!(cr, format!("bytes 0-1023/{}", png_like.len()));
    assert_eq!(asset.bytes().await.unwrap().as_ref(), &png_like[..1024]);

    // 2. Backup export reports exact logical Content-Length (NOT 13-byte CHUNK_MARKER)
    let exp = client()
        .get(format!("{}/api/backup/export", s.base))
        .header("risu-auth", &s.token)
        .send()
        .await
        .unwrap();
    assert_eq!(exp.status(), 200);
    let cl: usize = exp.headers().get("content-length").unwrap().to_str().unwrap().parse().unwrap();
    let exp_bytes = exp.bytes().await.unwrap();
    assert_eq!(exp_bytes.len(), cl, "exported body length must match Content-Length header");
    assert!(exp_bytes.len() > png_like.len());
}
