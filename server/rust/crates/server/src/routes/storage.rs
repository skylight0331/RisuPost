//! 저장소 기본 묶음: /api/read, /api/write, /api/remove, /api/list,
//! /api/assets/bulk-read, /api/assets/bulk-write, /api/db/flush.
//! `database/database.bin`, `inlay/*`, `inlay_info/*` and snapshot keys belong
//! to later groups and answer 501 RUST_NOT_PORTED until then.

use crate::auth::node_b64url_decode;
use crate::body::{self, ReqBody};
use crate::express::{self, Resp};
use crate::kv::{decode_hex_lenient, DB_BLOB_KEY};
use crate::state::{header_latin1, header_str, not_ported, ActiveOpts, AppState};
use axum::extract::{Request, State};
use base64::Engine;
use serde_json::{json, Value};

const BULK_BATCH: usize = 50;

fn is_snapshot_key(key: &str) -> bool {
    key.strip_prefix("database/dbbackup-")
        .and_then(|r| r.strip_suffix(".bin"))
        .map(|d| !d.is_empty() && d.bytes().all(|b| b.is_ascii_digit()))
        .unwrap_or(false)
}

fn is_ported_key(key: &str) -> Result<(), &'static str> {
    if key == DB_BLOB_KEY {
        return Err("database/database.bin (DB 패치·대화 묶음)");
    }
    if key.starts_with("inlay/") || key.starts_with("inlay_info/") {
        return Err("inlay files (에셋·인레이 묶음)");
    }
    Ok(())
}

/// normalizeFilePathHeader + isHex. Err = Express response.
fn file_path_key(h: &axum::http::HeaderMap) -> Result<String, Resp> {
    let raw = header_str(h, "file-path").map(|v| v.trim().to_ascii_lowercase()).unwrap_or_default();
    if raw.is_empty() {
        return Err(express::json(400, &json!({"error": "File path required"})));
    }
    let hexish = raw.bytes().all(|b| b.is_ascii_hexdigit());
    if !hexish && raw != "__password" {
        return Err(express::json(400, &json!({"error": "Invaild Path"})));
    }
    Ok(String::from_utf8_lossy(&decode_hex_lenient(&raw)).into_owned())
}

pub async fn read(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let key = match file_path_key(req.headers()) {
        Ok(k) => k,
        Err(r) => return r,
    };
    if key == DB_BLOB_KEY {
        return super::db::read_db(s.clone(), req.headers().clone()).await;
    }
    if key.starts_with("inlay/") || key.starts_with("inlay_info/") {
        // 묶음 E (2번): file payload first, kv row as fallback
        if let Some(v) = super::assets::read_inlay_key(&s, &key).await {
            return express::bytes(200, "application/octet-stream", v);
        }
    } else if let Err(what) = is_ported_key(&key) {
        return not_ported(what);
    }
    match s.kv(move |kv| kv.get_with_type(&key)).await {
        Ok(None) => express::send_empty(200),
        Ok(Some((v, false))) => express::bytes(200, "application/octet-stream", v),
        Ok(Some((v, true))) => express::bytes(200, "application/octet-stream; charset=utf-8", v),
        Err(e) => express::error(500, e.to_string()),
    }
}

pub async fn write(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let raw_header = header_str(&parts.headers, "file-path").map(str::trim).unwrap_or("");
    if raw_header.is_empty() {
        return express::json(400, &json!({"error": "File path required"}));
    }
    let key = match file_path_key(&parts.headers) {
        Ok(k) => k,
        Err(r) => return r,
    };
    if key == DB_BLOB_KEY {
        let bytes = match body {
            ReqBody::Raw(b) => b,
            ReqBody::Text(t) => bytes::Bytes::from(t),
            _ => return express::json(500, &json!({"error": "Database merge failed"})),
        };
        return super::db::write_db(s.clone(), parts.headers.clone(), bytes).await;
    }
    if key.starts_with("inlay/") || key.starts_with("inlay_info/") {
        return super::assets::write_inlay_key(&s, &key, body).await; // 묶음 E (2번)
    }
    if let Err(what) = is_ported_key(&key) {
        return not_ported(what);
    }
    // kvSet(key, req.body): Buffer (octet-stream) or string (text/plain) only;
    // `{}` / parsed JSON make better-sqlite3 throw -> 500.
    // `{}` / parsed JSON bind as named parameters -> better-sqlite3 throws.
    let (value, is_text): (Vec<u8>, bool) = match body {
        ReqBody::Raw(b) => (b.to_vec(), false),
        ReqBody::Text(t) => (t.into_bytes(), true),
        _ => return express::error(500, "Too few parameter values were provided"),
    };
    let _q = s.storage_queue.lock().await;
    match s.kv(move |kv| if is_text { kv.set_text(&key, &value) } else { kv.set(&key, &value) }).await {
        Ok(()) => express::ok_json(json!({"success": true})),
        Err(e) => express::error(500, e.to_string()),
    }
}

pub async fn remove(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let key = match file_path_key(req.headers()) {
        Ok(k) => k,
        Err(r) => return r,
    };
    if key.starts_with("assets/") || key.starts_with("remotes/") {
        return express::json(409, &json!({"error": "asset removal must go through server-side cleanup"}));
    }
    if key.starts_with("inlay/") || key.starts_with("inlay_info/") {
        // 묶음 E (2번): inlay/ answers here; inlay_info/ unlinks the sidecar then deletes the row below
        if let Some(r) = super::assets::remove_inlay_key(&s, &key).await {
            return r;
        }
    }
    if is_snapshot_key(&key) {
        // 묶음 F (3번): deleteSnapshot — the snapshot's plugin-storage map row + blobs go too
        return match s.kv(move |kv| crate::snapshots::delete_snapshot(kv, &key)).await {
            Ok(()) => express::ok_json(json!({"success": true})),
            Err(e) => express::error(500, e.to_string()),
        };
    }
    match s.kv(move |kv| kv.del(&key)).await {
        Ok(()) => express::ok_json(json!({"success": true})),
        Err(e) => express::error(500, e.to_string()),
    }
}

pub async fn list(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let prefix = header_latin1(req.headers(), "key-prefix").unwrap_or_default();
    if prefix == "inlay/" {
        return super::assets::list_inlay_keys(&s).await; // 묶음 E (2번)
    }
    match s.kv(move |kv| kv.list(Some(&prefix))).await {
        Ok(keys) => express::ok_json(json!({"success": true, "content": keys})),
        Err(e) => express::error(500, e.to_string()),
    }
}

pub async fn bulk_read(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let binary = header_str(req.headers(), "accept").unwrap_or("").contains("application/octet-stream");
    let (parts, b) = req.into_parts();
    let body = match body::parse(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let ReqBody::Json(Value::Array(keys)) = body else {
        return express::json(400, &json!({"error": "Body must be a JSON array of keys"}));
    };
    // Non-string keys: kvGet(String(key)) semantics are not worth copying;
    // they never match a row in practice.
    let keys: Vec<String> = keys.into_iter().filter_map(|k| k.as_str().map(str::to_string)).collect();
    let save_dir = s.cfg.save_dir(); // 묶음 E (2번): inlay_info/ sidecars
    let rows = s
        .kv(move |kv| -> rusqlite::Result<Vec<(String, Vec<u8>)>> {
            let mut out = Vec::new();
            for chunk in keys.chunks(BULK_BATCH) {
                for k in chunk {
                    let side = if k.starts_with("inlay_info/") { super::assets::bulk_info_payload(&save_dir, kv, k) } else { None };
                    if let Some(v) = match side { Some(v) => Some(v), None => kv.get(k)? } {
                        out.push((k.clone(), v));
                    }
                }
            }
            Ok(out)
        })
        .await;
    let rows = match rows {
        Ok(r) => r,
        Err(e) => return express::json(500, &json!({"error": e.to_string()})),
    };
    if binary {
        let total: usize = 4 + rows.iter().map(|(k, v)| 8 + k.len() + v.len()).sum::<usize>();
        let mut out = Vec::with_capacity(total);
        out.extend_from_slice(&(rows.len() as u32).to_be_bytes());
        for (k, v) in &rows {
            out.extend_from_slice(&(k.len() as u32).to_be_bytes());
            out.extend_from_slice(k.as_bytes());
            out.extend_from_slice(&(v.len() as u32).to_be_bytes());
            out.extend_from_slice(v);
        }
        express::bytes(200, "application/octet-stream", out)
    } else {
        let b64 = base64::engine::general_purpose::STANDARD;
        let list: Vec<Value> = rows.iter().map(|(k, v)| json!({"key": k, "value": b64.encode(v)})).collect();
        express::json(200, &Value::Array(list))
    }
}

pub async fn bulk_write(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let ReqBody::Json(Value::Array(entries)) = body else {
        return express::json(400, &json!({"error": "Body must be a JSON array of {key, value}"}));
    };
    if entries.iter().any(|e| e.get("key").and_then(|k| k.as_str()) == Some(DB_BLOB_KEY)) {
        return express::json(400, &json!({"error": "database/database.bin cannot be written through bulk-write"}));
    }
    let count = entries.len();
    let mut rows = Vec::with_capacity(count);
    for e in &entries {
        let (Some(k), Some(v)) = (e.get("key").and_then(|k| k.as_str()), e.get("value").and_then(|v| v.as_str())) else {
            return express::json(500, &json!({"error": "bulk-write entry needs string key and base64 value"}));
        };
        rows.push((k.to_string(), node_b64url_decode(v)));
    }
    let res = s
        .kv(move |kv| -> rusqlite::Result<()> {
            for chunk in rows.chunks(BULK_BATCH) {
                kv.set_many(chunk)?;
            }
            Ok(())
        })
        .await;
    match res {
        Ok(()) => express::ok_json(json!({"success": true, "count": count})),
        Err(e) => express::error(500, e.to_string()),
    }
}

