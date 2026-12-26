//! DB 문서·패치·대화 묶음 routes: database.bin read/write (called from
//! storage.rs), /api/patch, /api/chat-content, /api/db/flush,
//! /api/plugin-storage/*, /api/asset-manifests/*, character archive routes.

use crate::archive;
use crate::body::{self, JsBody};
use crate::db::{hash_diagnostics, DbError};
use crate::express::{self, Resp};
use crate::jshash::{hex, prefix_fingerprint, RootHashes};
use crate::jsonpatch;
use crate::kv::DB_BLOB_KEY;
use crate::plugin_storage;
use crate::risusave::{self, DecodeOptions};
use crate::state::{header_str, ActiveOpts, AppState};
use crate::value::{Obj, Value};
use crate::jsobj;
use axum::extract::{Path, Query, Request, State};
use axum::http::{HeaderMap, HeaderValue};
use bytes::Bytes;
use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

const SAVE_INTERVAL: Duration = Duration::from_millis(5000);
const PREFIX_FP_CACHE_MAX: usize = 256;

static PREFIX_FP_CACHE: LazyLock<Mutex<HashMap<(String, String, usize, usize), String>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn invalidate_prefix_fp(cha: &str, chat_id: &str) {
    if let Ok(mut map) = PREFIX_FP_CACHE.lock() {
        map.retain(|(c, id, _, _), _| !(c == cha && id == chat_id));
    }
}

fn prefix_matches_cached(cha: &str, chat_id: &str, chat: &Value, base: &(usize, String), use_cache: bool) -> bool {
    let Some(m) = chat.get("message").as_arr() else { return false };
    if base.0 > m.len() {
        return false;
    }
    if !use_cache {
        return prefix_fingerprint(m, base.0) == base.1;
    }
    let key = (cha.to_string(), chat_id.to_string(), base.0, m.len());
    if let Ok(map) = PREFIX_FP_CACHE.lock() {
        if let Some(fp) = map.get(&key) {
            return fp == &base.1;
        }
    }
    let fp = prefix_fingerprint(m, base.0);
    if let Ok(mut map) = PREFIX_FP_CACHE.lock() {
        if map.len() >= PREFIX_FP_CACHE_MAX {
            map.clear();
        }
        map.insert(key, fp.clone());
    }
    fp == base.1
}

fn err500(e: impl std::fmt::Display) -> Resp {
    express::error(500, e.to_string())
}

fn etag_value(e: &Option<String>) -> Value {
    e.clone().map(Value::from).unwrap_or(Value::Undefined)
}

// ── database.bin via /api/read, /api/write ──────────────────────────────

/// GET /api/read for `database/database.bin`.
pub async fn read_db(s: AppState, h: HeaderMap) -> Resp {
    let t0 = Instant::now();
    let epoch_requested = header_str(&h, "x-risu-sync-epoch") == Some("1");
    let r = s
        .with_db(move |ctx, st| -> Result<_, DbError> {
            // Bind the startup view to its sync epoch inside the same storage
            // queue. A status request made after decoding can be one sync late.
            let epoch = epoch_requested.then(|| {
                crate::sync::server_sync::meta_get(&ctx.kv, "epoch").and_then(|v| v.as_f64()).unwrap_or(0.) as u64
            });
            log::debug!("[Read] queue wait: {} ms", t0.elapsed().as_millis());
            ctx.flush_pending(st)?;
            // (No blob → load_cache_if_missing is false: no separate size query,
            // which on a cold disk walked every chunk row before the read did.)
            if st.cache.is_none() && !ctx.load_cache_if_missing(st, true)? {
                return Ok((None, epoch));
            }
            let t = Instant::now();
            let b = ctx.view_bytes(st).unwrap_or_default();
            let e = ctx.refresh_etag(st).unwrap_or_default();
            log::debug!("[Read] view encode + etag ({} bytes): {} ms", b.len(), t.elapsed().as_millis());
            Ok((Some((b, e, ctx.claim_warm(st))), epoch))
        })
        .await;
    let (view, epoch) = match r {
        Ok(pair) => pair,
        Err(e) => {
            log::error!("[Read] Failed to strip chats from database.bin: {e}");
            return err500(e);
        }
    };
    let mut response = match view {
        None => express::send_empty(200),
        Some((b, etag, warm)) => {
            if let Some((raw, filler)) = warm {
                tokio::spawn(warm_chat_store(s.clone(), raw, filler));
            }
            let inm = header_str(&h, "if-none-match").map(|v| {
                let v = v.trim();
                let v = v.strip_prefix("W/").unwrap_or(v);
                v.trim_matches('"')
            });
            let mut resp = if !etag.is_empty() && inm == Some(etag.as_str()) {
                express::end(304)
            } else {
                express::bytes(200, "application/octet-stream", b)
            };
            if let Ok(hv) = HeaderValue::from_str(&etag) {
                resp.headers_mut().insert("x-db-etag", hv);
            }
            // Supply a standard ETag so express_layer skips hashing the multi-MB
            // database.bin body with SHA-1 on every boot and reload.
            if let Ok(hv) = HeaderValue::from_str(&format!("W/\"{etag}\"")) {
                resp.headers_mut().insert(axum::http::header::ETAG, hv);
            }
            resp
        }
    };
    if let Some(n) = epoch {
        response.headers_mut().insert("x-risu-sync-epoch", HeaderValue::from(n));
    }
    // Authentication and the sync epoch must be checked on each read.
    response.headers_mut().insert(axum::http::header::CACHE_CONTROL, HeaderValue::from_static("private, no-store"));
    response
}

/// After a view-only load: decode the chat bodies off the storage queue (the
/// screen's next requests are not held up by it), then install them in the
/// queue if database.bin did not change meanwhile. Whoever needs them first
/// (`ensure_chat_store`) waits for this decode instead of making a second
/// copy; if it fails (the filler is dropped unfilled) they decode themselves.
/// The decode itself never takes the queue.
async fn warm_chat_store(s: AppState, raw: Bytes, filler: crate::db::WarmFiller) {
    let t = Instant::now();
    let done = filler.decode_in_background(raw).await;
    if !matches!(done, Ok(true)) {
        return;
    }
    log::debug!("[Load] chat bodies decoded in the background: {} ms", t.elapsed().as_millis());
    let r = s.with_db(|ctx, st| ctx.install_warm(st)).await;
    if let Err(e) = r {
        log::warn!("[Load] Loading chat bodies in the background failed; they load when first needed: {e}");
    }
}

/// POST /api/write for `database/database.bin` (caller checked auth + session).
pub async fn write_db(s: AppState, h: HeaderMap, body: Bytes) -> Resp {
    let if_match = header_str(&h, "x-if-match").filter(|v| !v.is_empty()).map(str::to_string);
    s.with_db(move |ctx, st| {
        if let Some(im) = &if_match {
            // Opaque revisions expire on a view change or restart. A read by
            // another tab can materialize an MD5 of the *same* view. Accept
            // either alias in that case, never a revision for an older view.
            if st.revision() != Some(im) {
                if st.etag.is_none() && !im.starts_with("rev-") {
                    match ctx.load_cache_if_missing(st, false) {
                        Ok(true) => { ctx.refresh_etag(st); }
                        Ok(false) => {}
                        Err(e) => return err500(e),
                    }
                }
                if im.starts_with("rev-") || st.etag.as_ref().is_some_and(|e| im != e) {
                    return express::json_value(409, &jsobj! {"error" => "ETag mismatch - concurrent modification detected", "currentEtag" => etag_value(&st.current_etag())});
                }
            }
        }
        let r = (|| -> Result<Result<(Value, String, Value), Resp>, DbError> {
            let t = Instant::now();
            let lap = |what: &str, t: &Instant| log::debug!("[Write] {what}: {} ms", t.elapsed().as_millis());
            let incoming = risusave::decode(&body, &DecodeOptions::default())?;
            lap("decode", &t);
            let prev = st.cache.clone();
            if let Some(c) = ctx.archive_conflicts(st, prev.as_ref(), &incoming, None) {
                log::warn!("[Write] Rejected: {c}");
                return Ok(Err(express::json_value(409, &jsobj! {"error" => format!("Write rejected: {c}"), "code" => "ARCHIVE_GUARD_REJECTED", "currentEtag" => etag_value(&st.current_etag())})));
            }
            ctx.ensure_chat_store(st)?;
            let mut full = ctx.hydrate_for_disk(st, &incoming)?;
            if !archive::find_unmerged(&ctx.kv, &full).is_empty() {
                match archive::restore_unmerged(&ctx.kv, &full) {
                    Ok((d, _, _)) => full = d,
                    Err(e) => {
                        let err = DbError::from(format!("write aborted: a deactivated character's archive row is unreadable — {e}"));
                        ctx.record_failure(st, &err, "/api/write:archive-unreadable");
                        return Ok(Err(express::json(500, &serde_json::json!({"error": "Write aborted: archive row unreadable"}))));
                    }
                }
            }
            let losses = crate::db::find_stub_flag_loss(&full);
            if !losses.is_empty() {
                let err = DbError::from(format!("write aborted: {} chat(s) lost _stub flag without upgrade", losses.len()));
                ctx.record_failure(st, &err, "/api/write:stub-flag-loss");
                log::error!("[Write] {}", err.message);
                return Ok(Err(express::json(500, &serde_json::json!({"error": "Write aborted: chat data integrity check failed"}))));
            }
            let manifest_losses = if ctx.load_cache_if_missing(st, false)? {
                crate::asset_manifest::find_loss_owners(st.cache.as_ref().unwrap(), &incoming)
            } else {
                Vec::new()
            };
            if !manifest_losses.is_empty() {
                let err = DbError::from(format!("write aborted: {} owner(s) would lose their asset manifest", manifest_losses.len()));
                ctx.record_failure(st, &err, "/api/write:asset-manifest-loss");
                return Ok(Err(express::json(500, &serde_json::json!({"error": "Write aborted: asset manifest integrity check failed"}))));
            }
            let doc = ctx.doc.clone();
            let interval = ctx.backup_interval_ms;
            let mut last = st.last_backup;
            let m = crate::plugin_storage::migrate_from_db(&ctx.kv, &full, false, || {
                let _ = crate::snapshots::create_backup_and_rotate(&*doc, &mut last, interval, true);
            })?;
            st.last_backup = last;
            if m.migrated {
                full.set("pluginCustomStorage", Value::new_obj());
                log::info!("[PluginStorage] Split {} key(s) from a full database.bin write into kv", m.keys);
            }
            lap("guards+hydrate+plugins", &t);
            let merged = ctx.doc.prepare(&full);
            lap("encode", &t);
            ctx.init_chat_store(st, &mut full);
            lap("chat store", &t);
            ctx.doc.write(&merged)?;
            lap("kv.set", &t);
            let view = ctx.strip_for_client(&full, true)?.normalized();
            lap("strip view", &t);
            let etag = hex::encode(md5_digest(&risusave::encode_legacy(&view)));
            let mut hashes = RootHashes::build(&view);
            let server_hash = hex(hashes.compose(&view));
            let (kh, ch, dup) = hash_diagnostics(&view, &mut hashes);
            let mut extra = Obj::new();
            extra.insert("serverHash", Value::from(server_hash));
            extra.insert("keyHashes", kh);
            extra.insert("characterHashes", ch);
            extra.insert("duplicateCharIds", dup);
            ctx.set_cache(st, view.clone(), Some(hashes));
            lap("etag+hashes", &t);
            Ok(Ok((view, etag, Value::from(extra))))
        })();
        match r {
            Ok(Err(resp)) => resp,
            Ok(Ok((_view, etag, extra))) => {
                ctx.cancel_persist();
                st.etag = Some(etag.clone());
                ctx.create_backup(st, false);
                let mut out = Obj::new();
                out.insert("success", Value::Bool(true));
                out.insert("etag", Value::from(etag));
                for (k, v) in extra.as_obj().unwrap().iter() {
                    out.insert(k.clone(), v.clone());
                }
                express::json_value(200, &Value::from(out))
            }
            Err(e) => {
                log::error!("[Write] Failed to merge chats into database.bin: {e}");
                express::json(500, &serde_json::json!({"error": "Database merge failed"}))
            }
        }
    })
    .await
}

fn md5_digest(b: &[u8]) -> Vec<u8> {
    use md5::{Digest, Md5};
    Md5::digest(b).to_vec()
}

/// POST /api/db/flush (session cookie only).
pub async fn db_flush(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_session_cookie(req.headers()) {
        return r;
    }
    let r = s
        .with_db(|ctx, st| -> Result<Option<String>, DbError> {
            ctx.flush_pending(st)?;
            Ok(st.current_etag())
        })
        .await;
    match r {
        Ok(e) => express::json_value(200, &jsobj! {"success" => true, "etag" => etag_value(&e)}),
        Err(e) => err500(e),
    }
}

// ── storage format (R11 S3) ─────────────────────────────────────────────

/// GET /api/db/storage-format: the format of the database document on disk
/// (`legacy` = database.bin, `rows` = 0.9 row format) and the start's notes.
pub async fn storage_format_get(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let v = s.with_db(|ctx, _st| ctx.storage_status()).await;
    express::json(200, &v)
}

/// POST /api/db/storage-format/revert: "back to the old format" — the rows
/// become `database/database.bin` again (0.8.x can open the folder), the
/// row snapshots legacy snapshots; the server goes on in the legacy format.
pub async fn storage_format_revert(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let r = s
        .with_db(|ctx, st| -> Result<serde_json::Value, DbError> {
            let skipped = ctx.revert_to_legacy(st)?;
            Ok(serde_json::json!({"ok": true, "skippedSnapshots": skipped, "status": ctx.storage_status()}))
        })
        .await;
    // (The sync decode cache is keyed by the document fingerprint, which
    // differs between the formats: nothing to forget.)
    match r {
        Ok(v) => express::json(200, &v),
        Err(e) => express::json(500, &serde_json::json!({"error": e.message})),
    }
}

/// POST /api/db/storage-format/setting `{format?: "rows"|"legacy",
/// resetAttempts?: true}`: the only way to change the stored format setting
/// (`config/doc-format`; the generic file API refuses it) — it applies at
/// the next start, `RISUPOST_DOC_FORMAT` still wins over it. Every change
/// of the setting, and `resetAttempts`, forgets the failed / interrupted
/// migration attempts, so a start tries again (`MAX_TRIES` more times).
pub async fn storage_format_setting(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::new_obj(),
        Err(e) => return e,
    };
    let format = match (body.get("format").is_nullish(), body.get("format").as_str()) {
        (true, _) => None,
        (false, Some(f)) if f == "rows" || f == "legacy" => Some(f.to_string()),
        _ => return express::json(400, &serde_json::json!({"error": "format must be \"rows\" or \"legacy\""})),
    };
    let reset = body.get("resetAttempts").truthy();
    if format.is_none() && !reset {
        return express::json(400, &serde_json::json!({"error": "nothing to change (format or resetAttempts)"}));
    }
    let r = s
        .with_db(move |ctx, _st| -> Result<serde_json::Value, DbError> {
            let threshold = ctx.kv.threshold();
            ctx.kv.tx(|c| {
                if let Some(f) = &format {
                    crate::kv::raw::set(c, crate::doc_rows::SETTING_KEY, f.as_bytes(), threshold)?;
                }
                crate::kv::raw::del(c, crate::doc_rows::ATTEMPTS_KEY)
            })?;
            Ok(ctx.storage_status())
        })
        .await;
    match r {
        Ok(v) => express::json(200, &serde_json::json!({"ok": true, "appliesAtNextStart": true, "status": v})),
        Err(e) => express::json(500, &serde_json::json!({"error": e.message})),
    }
}

/// POST /api/db/storage-format/drop-legacy-copy: removes the copy of the
/// old-format document kept at the migration (`database/legacy-0.8.bin`)
/// and the chunks only it held. Only in the row format (the rows are the
/// data; "back to the old format" writes database.bin from them, not from
/// this copy). Otherwise, or with no copy, nothing is removed and the answer
/// says why (`reason`: "notRowFormat", "locked", "noCopy").
pub async fn storage_format_drop_legacy_copy(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _g = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let r = s
        .with_db(|ctx, _st| -> Result<serde_json::Value, DbError> {
            let (removed, reason) = ctx.drop_legacy_copy()?;
            Ok(serde_json::json!({"ok": true, "dropped": removed.is_some(), "removedBytes": removed.unwrap_or(0), "reason": reason, "status": ctx.storage_status()}))
        })
        .await;
    match r {
        Ok(v) => express::json(200, &v),
        Err(e) => express::json(500, &serde_json::json!({"error": e.message})),
    }
}

// ── /api/patch ───────────────────────────────────────────────────────────

const STUB_FIELDS: [&str; 6] = ["id", "name", "_stub", "lastDate", "folderId", "modules"];

/// `^/characters/\d+/chats/\d+/([^/]+)` → field
fn chat_field(p: &str) -> Option<&str> {
    let rest = p.strip_prefix("/characters/")?;
    let (n, rest) = rest.split_once('/')?;
    if n.is_empty() || !n.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let rest = rest.strip_prefix("chats/")?;
    let (m, rest) = rest.split_once('/')?;
    if m.is_empty() || !m.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let f = rest.split('/').next()?;
    (!f.is_empty()).then_some(f)
}

/// findChatInternalFieldOps → "op path" samples.
fn chat_internal_ops(patch: &[Value]) -> Vec<String> {
    let mut v = Vec::new();
    for op in patch {
        let Some(path) = op.get("path").as_str() else { continue };
        if !op.is_obj() {
            continue;
        }
        let pf = chat_field(path);
        let ff = op.get("from").as_str().and_then(chat_field);
        if pf.is_none() && ff.is_none() {
            continue;
        }
        let kind = op.get("op").as_str().unwrap_or("");
        let label = format!("{} {path}", crate::jsjson::to_js_string(op.get("op")));
        if !matches!(kind, "add" | "replace" | "remove") {
            v.push(label);
            continue;
        }
        if let Some(f) = pf {
            if !STUB_FIELDS.contains(&f) {
                v.push(label);
                continue;
            }
            if f == "_stub" && (kind == "remove" || !matches!(op.get("value"), Value::Bool(true))) {
                v.push(label);
            }
        }
    }
    v
}

enum PluginOps {
    Rejected(Vec<String>),
    Split { kv: Vec<(String, String, Value)>, rest: Vec<Value> },
}

fn partition_plugin_ops(patch: &[Value]) -> PluginOps {
    const P: &str = "/pluginCustomStorage";
    let in_sub = |p: &str| p == P || p.starts_with("/pluginCustomStorage/");
    let mut kv = Vec::new();
    let mut rejected = Vec::new();
    let mut rest = Vec::new();
    for op in patch {
        let path = op.get("path").as_str().unwrap_or("");
        let from = op.get("from").as_str().unwrap_or("");
        if !in_sub(path) && !in_sub(from) {
            rest.push(op.clone());
            continue;
        }
        let tail = path.get(P.len() + 1..).unwrap_or("");
        let direct = path.starts_with("/pluginCustomStorage/") && !tail.contains('/');
        let kind = op.get("op").as_str().unwrap_or("");
        if direct && matches!(kind, "add" | "replace" | "remove") && from.is_empty() {
            kv.push((kind.to_string(), jsonpatch::unescape(tail), op.get("value").clone()));
        } else {
            rejected.push(format!("{kind} {path}"));
        }
    }
    if rejected.is_empty() {
        PluginOps::Split { kv, rest }
    } else {
        PluginOps::Rejected(rejected)
    }
}

pub async fn patch(State(s): State<AppState>, req: Request) -> Resp {
    let started = Instant::now();
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let fp = header_str(&parts.headers, "file-path").map(|v| v.trim().to_ascii_lowercase()).unwrap_or_default();
    let fast = header_str(&parts.headers, "x-risu-patch-revision") == Some("1");
    let (patch_v, expected) = match &body {
        JsBody::Json(v) => (v.get("patch").clone(), v.get("expectedHash").clone()),
        _ => (Value::Undefined, Value::Undefined),
    };
    if fp.is_empty() || !patch_v.truthy() || !expected.truthy() {
        return express::json(400, &serde_json::json!({"error": "File path, patch, and expected hash required"}));
    }
    if !(fp.bytes().all(|b| b.is_ascii_hexdigit()) || fp == "__password") {
        return express::json(400, &serde_json::json!({"error": "Invaild Path"}));
    }
    let key = String::from_utf8_lossy(&crate::kv::decode_hex_lenient(&fp)).into_owned();
    if key != DB_BLOB_KEY {
        return super::assets::patch_other_key(&s, key, patch_v, expected).await; // 2번: 비-DB 키
    }
    s.with_db(move |ctx, st| {
        let queue_ms = started.elapsed().as_millis() as f64;
        let mut stage = "load";
        let res = (|| -> Result<Resp, DbError> {
            if st.cache.is_none() && !ctx.load_cache_if_missing(st, false)? {
                ctx.set_cache(st, Value::new_obj(), None);
            }
            let patch: Vec<Value> = patch_v.as_arr().cloned().unwrap_or_default();
            let bad = chat_internal_ops(&patch);
            if !bad.is_empty() {
                log::warn!("[Patch] Rejected {} chat-internal field op(s) (would corrupt lazy-loaded chats): {}", bad.len(), bad.iter().take(5).cloned().collect::<Vec<_>>().join(", "));
                let e = ctx.patch_etag(st, fast);
                return Ok(express::json_value(409, &jsobj! {
                    "error" => "Patch rejected: chat-internal field ops not allowed for lazy-loaded chats",
                    "code" => "CHAT_GUARD_REJECTED", "chatGuardRejected" => true, "currentEtag" => etag_value(&e)}));
            }
            let (kv_ops, patch) = match partition_plugin_ops(&patch) {
                PluginOps::Rejected(r) => {
                    log::warn!("[Patch] Rejected {} plugin-storage op(s) (client must full-write): {}", r.len(), r.iter().take(5).cloned().collect::<Vec<_>>().join(", "));
                    let e = ctx.patch_etag(st, fast);
                    return Ok(express::json_value(409, &jsobj! {"error" => "Patch rejected: unsupported op on pluginCustomStorage", "code" => "PLUGIN_STORAGE_OPS_REJECTED", "currentEtag" => etag_value(&e)}));
                }
                PluginOps::Split { kv, rest } => (kv, rest),
            };
            stage = "hash";
            let t_hash = Instant::now();
            let server_hash = hex(ctx.view_hash(st).unwrap_or(0.0));
            let hash_ms = t_hash.elapsed().as_millis() as f64;
            if expected.as_str() != Some(server_hash.as_str()) {
                log::warn!("[Patch] Hash mismatch for {DB_BLOB_KEY}: expected={}, server={server_hash}", crate::jsjson::to_js_string(&expected));
                let e = ctx.patch_etag(st, fast);
                let (kh, ch, dup) = ctx.diagnostics(st).unwrap_or((Value::Undefined, Value::Undefined, Value::Undefined));
                return Ok(express::json_value(409, &jsobj! {
                    "error" => "Hash mismatch - data out of sync", "code" => "HASH_MISMATCH", "currentEtag" => etag_value(&e),
                    "serverHash" => server_hash.as_str(), "keyHashes" => kh, "characterHashes" => ch, "duplicateCharIds" => dup}));
            }
            let apply_kv = |ctx: &crate::db::DbCtx, st: &mut crate::db::DbState| -> Result<(), DbError> {
                if kv_ops.is_empty() {
                    return Ok(());
                }
                let r = ctx.kv.tx(|c| {
                    for (op, k, v) in &kv_ops {
                        if op == "remove" {
                            plugin_storage::remove(c, k)?;
                        } else {
                            plugin_storage::set(c, k, v)?;
                        }
                    }
                    Ok(())
                });
                if let Err(e) = r {
                    let err = DbError::from(e);
                    log::error!("[Patch] Plugin-storage op failed after the DB patch was applied: {err}");
                    ctx.record_failure(st, &err, "patch:plugin-storage");
                    return Err(err);
                }
                Ok(())
            };
            if patch.is_empty() {
                apply_kv(ctx, st)?;
                let token = if !kv_ops.is_empty() || st.revision().is_some() {
                    ctx.patch_etag(st, fast)
                } else {
                    st.etag.clone()
                };
                let mut out = jsobj! {"success" => true, "appliedOperations" => kv_ops.len() as f64, "etag" => etag_value(&token)};
                if let Some(w) = &st.last_failure {
                    out.set("persistWarning", w.clone());
                }
                return Ok(express::json_value(200, &out));
            }
            stage = "apply";
            let t_apply = Instant::now();
            let cur = st.cache.clone().unwrap_or_default();
            let (next, applied) = match jsonpatch::apply_patch(&cur, &patch) {
                Ok(r) => r,
                // Node also drops dbCache here; we keep the last good view
                // (nothing of this patch was applied) — see PORTING.md.
                Err(e) => return Err(DbError::from(e.to_string())),
            };
            if !next.is_obj() {
                return Ok(express::json(400, &serde_json::json!({"error": "Patch must leave the document as an object"})));
            }
            let losses = crate::asset_manifest::find_loss_owners(&cur, &next);
            if !losses.is_empty() {
                log::warn!("[Patch] Rejected: {} owner(s) would lose their asset manifest", losses.len());
                let e = ctx.patch_etag(st, fast);
                return Ok(express::json_value(409, &jsobj! {
                    "error" => "Patch rejected: owner would lose its asset manifest without an inline asset list",
                    "code" => "ASSET_MANIFEST_GUARD_REJECTED", "assetManifestGuardRejected" => true, "currentEtag" => etag_value(&e)}));
            }
            if let Some(c) = ctx.archive_conflicts(st, Some(&cur), &next, Some(&patch)) {
                log::warn!("[Patch] Rejected: {c}");
                let e = ctx.patch_etag(st, fast);
                return Ok(express::json_value(409, &jsobj! {"error" => format!("Patch rejected: {c}"), "code" => "ARCHIVE_GUARD_REJECTED", "currentEtag" => etag_value(&e)}));
            }
            let (touched, root) = jsonpatch::touched_top_level_keys(&patch);
            ctx.commit_patch(st, next, &touched, root);
            // Invalidate the old digest even if the separate KV step fails.
            st.etag = None;
            apply_kv(ctx, st)?;
            ctx.schedule_persist(SAVE_INTERVAL);
            let apply_ms = t_apply.elapsed().as_millis() as f64;
            stage = "etag";
            let t_etag = Instant::now();
            if fast {
                ctx.issue_patch_revision(st);
            } else {
                ctx.refresh_etag(st);
            }
            let etag_ms = t_etag.elapsed().as_millis() as f64;
            let mut timings = jsobj! {"queueMs" => queue_ms, "hashMs" => hash_ms, "applyMs" => apply_ms, "etagMs" => etag_ms, "totalMs" => started.elapsed().as_millis() as f64};
            if let Some(ms) = st.last_persist_ms {
                timings.set("lastPersistMs", Value::Num(ms as f64));
            }
            let mut out = jsobj! {"success" => true, "appliedOperations" => (applied + kv_ops.len()) as f64, "etag" => etag_value(&st.current_etag()), "timings" => timings};
            if let Some(w) = &st.last_failure {
                out.set("persistWarning", w.clone());
            }
            Ok(express::json_value(200, &out))
        })();
        match res {
            Ok(r) => r,
            Err(e) => {
                log::error!("[Patch] Error applying patch to {DB_BLOB_KEY} (stage={stage}): {e}");
                express::json(500, &serde_json::json!({"error": format!("Patch application failed: {e}")}))
            }
        }
    })
    .await
}

// ── /api/chat-content ────────────────────────────────────────────────────

fn delta_base(h: &HeaderMap) -> Option<(usize, String)> {
    let c = header_str(h, "x-chat-base-count")?;
    let fp = header_str(h, "x-chat-base-fp").filter(|s| !s.is_empty())?;
    let n: f64 = if c.trim().is_empty() { 0.0 } else { c.trim().parse().ok()? };
    (n.fract() == 0.0 && n >= 1.0).then(|| (n as usize, fp.to_string()))
}

fn prefix_matches(chat: &Value, base: &(usize, String)) -> bool {
    let Some(m) = chat.get("message").as_arr() else { return false };
    base.0 <= m.len() && prefix_fingerprint(m, base.0) == base.1
}

fn send_chat(h: &HeaderMap, chat: &Value, cache_ctx: Option<(&str, &str)>) -> Resp {
    let base = delta_base(h);
    let matches = |b: &(usize, String)| match cache_ctx {
        Some((cha, id)) => prefix_matches_cached(cha, id, chat, b, true),
        None => prefix_matches(chat, b),
    };
    let (body, delta) = match base.as_ref().filter(|b| matches(b)) {
        Some(b) => {
            let mut c = chat.clone();
            let rest: Vec<Value> = chat.get("message").as_arr().unwrap()[b.0..].to_vec();
            c.set("message", Value::from(rest));
            (risusave::encode_legacy(&c), Some(b.0))
        }
        None => (risusave::encode_legacy(chat), None),
    };
    let mut r = express::bytes(200, "application/octet-stream", body);
    r.headers_mut().insert("vary", HeaderValue::from_static("x-chat-base-count, x-chat-base-fp"));
    if let Some(n) = delta {
        r.headers_mut().insert("x-chat-delta-base", HeaderValue::from(n));
    }
    r
}

pub async fn chat_content_get(State(s): State<AppState>, Path((cha, idx)): Path<(String, String)>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let h = req.headers().clone();
    let expected = header_str(&h, "x-chat-id").filter(|v| !v.is_empty()).map(str::to_string);
    let index = parse_int(&idx);
    s.with_db(move |ctx, st| {
        let r = (|| -> Result<Resp, DbError> {
            if let Some(id) = &expected {
                if let Some(mut body) = ctx.deferred_chat(st, &cha, id)? {
                    if !ctx.restore_cold_chat(&mut body) {
                        return Ok(express::json(500, &serde_json::json!({"error": "Cold storage restore failed"})));
                    }
                    return Ok(send_chat(&h, &body, Some((cha.as_str(), id.as_str()))));
                }
            }
            ctx.ensure_chat_store(st)?;
            if let Some(id) = &expected {
                let found = st.chat_store.as_mut().and_then(|s| s.get_mut(&cha)).and_then(|m| m.get_mut(id));
                if let Some(chat) = found {
                    if !ctx.restore_cold_chat(chat) {
                        return Ok(express::json(500, &serde_json::json!({"error": "Cold storage restore failed"})));
                    }
                    return Ok(send_chat(&h, chat, Some((cha.as_str(), id.as_str()))));
                }
            }
            let Some(raw) = ctx.doc.read_encoded()? else {
                return Ok(express::json(404, &serde_json::json!({"error": "Database not found"})));
            };
            let db = risusave::decode(&Bytes::from(raw), &DecodeOptions::default())?;
            let ch = db.get("characters").as_arr().and_then(|a| a.iter().find(|c| c.get("chaId").as_str() == Some(cha.as_str())).cloned());
            let mut chat = match (ch, index) {
                (Some(c), Some(i)) if c.get("chats").at(i).truthy() => c.get("chats").at(i).clone(),
                _ => return Ok(express::json(404, &serde_json::json!({"error": "Chat not found"}))),
            };
            if let Some(id) = &expected {
                if chat.get("id").as_str() != Some(id.as_str()) {
                    return Ok(express::json(409, &serde_json::json!({"error": "Chat ID mismatch — index may have shifted"})));
                }
            }
            if !ctx.restore_cold_chat(&mut chat) {
                return Ok(express::json(500, &serde_json::json!({"error": "Cold storage restore failed"})));
            }
            let cid = expected.as_deref().or_else(|| chat.get("id").as_str());
            Ok(send_chat(&h, &chat, cid.map(|id| (cha.as_str(), id))))
        })();
        r.unwrap_or_else(err500)
    })
    .await
}

fn parse_int(s: &str) -> Option<usize> {
    let t = s.trim_start();
    let digits: String = t.chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse().ok()
}

pub async fn chat_content_post(State(s): State<AppState>, Path((cha, _idx)): Path<(String, String)>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let h = parts.headers;
    let expected = header_str(&h, "x-chat-id").filter(|v| !v.is_empty()).map(str::to_string);
    s.with_db(move |ctx, st| {
        let mut chat = match body {
            JsBody::Raw(b) => match risusave::decode(&b, &DecodeOptions::default()) {
                Ok(v) => v,
                Err(_) => return express::json(400, &serde_json::json!({"error": "Invalid binary chat data"})),
            },
            JsBody::Json(v) => v,
            JsBody::Text(t) => Value::from(t),
            JsBody::Empty => Value::new_obj(),
        };
        let Some(chat_id) = expected.filter(|_| chat.truthy()) else {
            return express::json(400, &serde_json::json!({"error": "Chat data and x-chat-id required"}));
        };
        let deferred = chat.get("id").as_str() == Some(chat_id.as_str()) && chat.get("message").is_arr()
            && !chat.get("_stub").truthy() && ctx.has_deferred_chat(st, &cha, &chat_id);
        if !deferred {
            if let Err(e) = ctx.ensure_chat_store(st) { return err500(e); }
        } else if let Err(e) = ctx.refuse_if_locked() {
            return err500(e);
        }
        if let Some(base) = delta_base(&h) {
            let mut disk = match ctx.deferred_chat(st, &cha, &chat_id) {
                Ok(body) => body,
                Err(e) => return err500(e),
            };
            let stored = disk.as_mut().or_else(|| st.chat_store.as_mut().and_then(|s| s.get_mut(&cha)).and_then(|m| m.get_mut(&chat_id)));
            let Some(stored) = stored.filter(|s| s.is_obj()) else {
                return express::json(409, &serde_json::json!({"error": "Chat delta base does not match", "code": "CHAT_DELTA_BASE_MISMATCH"}));
            };
            if !ctx.restore_cold_chat(stored) || !chat.get("message").is_arr() || !prefix_matches_cached(&cha, &chat_id, stored, &base, true) {
                return express::json(409, &serde_json::json!({"error": "Chat delta base does not match", "code": "CHAT_DELTA_BASE_MISMATCH"}));
            }
            let mut msgs: Vec<Value> = stored.get("message").as_arr().unwrap()[..base.0].to_vec();
            msgs.extend(chat.get("message").as_arr().unwrap().iter().cloned());
            chat.set("message", Value::from(msgs));
        }
        invalidate_prefix_fp(&cha, &chat_id);
        ctx.stage_chat(st, cha.clone(), chat_id.clone(), chat);
        ctx.record_chat_post(st, &cha, &chat_id);
        ctx.schedule_persist(SAVE_INTERVAL);
        express::ok_json(serde_json::json!({"success": true}))
    })
    .await
}

// ── /api/plugin-storage ──────────────────────────────────────────────────

pub async fn plugin_storage_index(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let r = s
        .kv(|kv| kv.tx(|c| Ok((plugin_storage::list(c)?, plugin_storage::is_migrated(c)?))))
        .await;
    match r {
        Ok((list, migrated)) => {
            let entries: Vec<Value> = list.into_iter().map(|(k, sz)| jsobj! {"key" => k, "size" => sz as f64}).collect();
            express::json_value(200, &jsobj! {"entries" => entries, "migrated" => migrated})
        }
        Err(e) => err500(e),
    }
}

pub async fn plugin_storage_all(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    // Streamed from a reader thread (chunked, no ETag — like Node's res.write loop).
    let path = s.kv.path().to_path_buf();
    if path.as_os_str() != ":memory:" {
        match tokio::task::spawn_blocking(move || plugin_storage::ndjson_stream(&path)).await {
            Ok(Ok(body)) => {
                return axum::response::Response::builder()
                    .status(200)
                    .header(axum::http::header::CONTENT_TYPE, "application/x-ndjson; charset=utf-8")
                    .body(body)
                    .unwrap_or_else(|_| express::error(500, "plugin storage stream"));
            }
            Ok(Err(e)) => return express::error(500, e),
            Err(e) => return express::error(500, e.to_string()),
        }
    }
    let r = s.kv(|kv| kv.tx(|c| plugin_storage::entries_raw(c))).await;
    match r {
        Ok(rows) => {
            let mut out = Vec::new();
            for (k, text) in rows {
                out.push(b'[');
                out.extend_from_slice(crate::jsjson::quote(&k).as_bytes());
                out.push(b',');
                out.extend_from_slice(crate::jsjson::quote(&text).as_bytes());
                out.extend_from_slice(b"]\n");
            }
            // Streamed by Node (chunked, no ETag); one buffered body here.
            let mut r = express::bytes(200, "application/x-ndjson; charset=utf-8", out);
            r.extensions_mut().remove::<express::SendBody>();
            r
        }
        Err(e) => err500(e),
    }
}

// ── /api/asset-manifests ─────────────────────────────────────────────────

pub async fn manifests_stats(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let r = s
        .with_db(|ctx, st| -> Result<Value, DbError> {
            let mut v = ctx.manifests.stats()?;
            v.set("migration", ctx.manifests.migration_state()?);
            let summary = st.cache.as_ref().map(manifest_summary).unwrap_or(Value::Null);
            v.set("runtime", summary);
            Ok(v)
        })
        .await;
    r.map(|v| express::json_value(200, &v)).unwrap_or_else(err500)
}

fn manifest_summary(db: &Value) -> Value {
    let mut descriptors = Vec::new();
    for m in db.get("modules").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if m.get("assetManifest").truthy() {
            descriptors.push(m.get("assetManifest").clone());
        }
    }
    for c in db.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if c.get("additionalAssetManifest").truthy() {
            descriptors.push(c.get("additionalAssetManifest").clone());
        }
    }
    for p in db.get("personas").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if p.get("embeddedModule").get("assetManifest").truthy() {
            descriptors.push(p.get("embeddedModule").get("assetManifest").clone());
        }
    }
    let items: f64 = descriptors.iter().map(|d| d.get("count").as_f64().unwrap_or(0.0)).sum();
    jsobj! {"manifests" => descriptors.len() as f64, "items" => items, "descriptors" => descriptors}
}

pub async fn manifests_owner_get(State(s): State<AppState>, Path((kind, owner)): Path<(String, String)>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let db = s.db.clone();
    let r = tokio::task::spawn_blocking(move || db.manifests.live_descriptor(&kind, &owner).map(|d| (d, kind, owner)))
        .await
        .expect("manifests task panicked");
    match r {
        Ok((None, _, _)) => express::json(404, &serde_json::json!({"error": "Asset manifest owner not found"})),
        Ok((Some(mut d), kind, owner)) => {
            d.set("ownerKind", Value::from(kind));
            d.set("ownerId", Value::from(owner));
            express::json_value(200, &d)
        }
        Err(e) => err500(e),
    }
}

pub async fn manifests_get(State(s): State<AppState>, Path(id): Path<String>, Query(q): Query<HashMap<String, String>>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let num = |k: &str, d: f64| q.get(k).map(|v| if v.trim().is_empty() { 0.0 } else { v.trim().parse().unwrap_or(f64::NAN) }).unwrap_or(d);
    let (off, lim) = (num("offset", 0.0), num("limit", 100.0));
    let search = q.get("search").cloned().unwrap_or_default();
    let db = s.db.clone();
    let r = tokio::task::spawn_blocking(move || db.manifests.page(&id, off, lim, &search))
        .await
        .expect("manifests task panicked");
    match r {
        Ok(None) => {
            let mut resp = express::json(404, &serde_json::json!({"error": "Asset manifest not found"}));
            resp.headers_mut().insert("cache-control", HeaderValue::from_static("no-store"));
            resp
        }
        Ok(Some(v)) => {
            let mut resp = express::json_value(200, &v);
            resp.headers_mut().insert("cache-control", HeaderValue::from_static("private, max-age=31536000, immutable"));
            resp
        }
        Err(e) => err500(e),
    }
}

pub async fn manifests_resolve(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::new_obj(),
        Err(e) => return e,
    };
    let owners = body.get("owners").as_arr().cloned().unwrap_or_default();
    let names = body.get("names").as_arr().cloned().unwrap_or_default();
    if owners.len() > 200 || names.len() > 1000 {
        return express::json(413, &serde_json::json!({"error": "Too many asset manifest owners or names"}));
    }
    let md = match body.get("maxDistance") {
        Value::Undefined => 4.0,
        Value::Null => 0.0,
        Value::Str(s) => s.trim().parse().unwrap_or(0.0),
        Value::Bool(b) => if *b { 1.0 } else { 0.0 },
        v => v.as_f64().unwrap_or(0.0),
    };
    let db = s.db.clone();
    let r = tokio::task::spawn_blocking(move || db.manifests.resolve_names_fast(&owners, &names, md))
        .await
        .expect("manifests task panicked");
    match r {
        Ok((resolved, fuzzy)) => express::json_value(200, &jsobj! {"resolved" => resolved, "fuzzy" => fuzzy.into_iter().map(Value::from).collect::<Vec<_>>()}),
        Err(e) => err500(e),
    }
}

pub async fn manifests_owner_patch(State(s): State<AppState>, Path((kind, owner)): Path<(String, String)>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::new_obj(),
        Err(e) => return e,
    };
    let (kind2, owner2) = (kind.clone(), owner.clone());
    s.with_db(move |ctx, st| {
        let r = (|| -> Result<Value, crate::asset_manifest::ManifestError> {
            if !ctx.load_cache_if_missing(st, false).map_err(|e| crate::asset_manifest::ManifestError { code: "ERR", message: e.message, current: None })? {
                return Err(crate::asset_manifest::ManifestError { code: "ERR", message: "Database not found".into(), current: None });
            }
            let view = st.cache.clone().unwrap();
            let (coll, desc_key, nested, idf): (&str, &str, bool, fn(&Value, usize) -> String) = match kind.as_str() {
                "module" => ("modules", "assetManifest", false, crate::asset_manifest::module_owner_id),
                "character" => ("characters", "additionalAssetManifest", false, crate::asset_manifest::character_owner_id),
                "persona-module" => ("personas", "assetManifest", true, crate::asset_manifest::persona_owner_id),
                _ => return Err(crate::asset_manifest::ManifestError { code: "MANIFEST_VALIDATION", message: format!("Unsupported asset manifest owner kind: {kind}"), current: None }),
            };
            let list = view.get(coll).as_arr().cloned().unwrap_or_default();
            let Some(index) = list.iter().enumerate().position(|(i, o)| idf(o, i) == owner) else {
                return Err(crate::asset_manifest::ManifestError { code: "MANIFEST_VALIDATION", message: format!("Asset manifest owner not found: {kind}/{owner}"), current: None });
            };
            let ops = body.get("operations").as_arr().cloned().unwrap_or_default();
            let expected = body.get("expectedManifestId").as_str().map(str::to_string);
            let d = ctx.manifests.apply_operations(&kind, &owner, expected.as_deref(), &ops)?;
            let mut desc = d.clone();
            desc.set("ownerKind", Value::from(kind.as_str()));
            desc.set("ownerId", Value::from(owner.as_str()));
            let cur = &list[index];
            let next_owner = if nested {
                let mut em = cur.get("embeddedModule").clone();
                if !em.is_obj() {
                    em = Value::new_obj();
                }
                em.set(desc_key, desc.clone());
                let mut o = cur.clone();
                o.set("embeddedModule", em);
                o
            } else {
                let mut o = cur.clone();
                o.set(desc_key, desc.clone());
                o
            };
            let mut nl = list.clone();
            nl[index] = next_owner;
            let mut next = view.clone();
            next.set(coll, Value::from(nl));
            ctx.commit_patch(st, next, &[coll.to_string()], false);
            ctx.refresh_etag(st);
            ctx.schedule_persist(SAVE_INTERVAL);
            Ok(desc)
        })();
        match r {
            Ok(d) => express::json_value(200, &d),
            Err(e) if e.code == "MANIFEST_CONFLICT" => {
                let cur = e.current.map(|mut c| {
                    c.set("ownerKind", Value::from(kind2.as_str()));
                    c.set("ownerId", Value::from(owner2.as_str()));
                    c
                });
                express::json_value(409, &jsobj! {"error" => e.message.as_str(), "current" => cur.unwrap_or(Value::Null)})
            }
            Err(e) if e.code == "MANIFEST_VALIDATION" => express::json(400, &serde_json::json!({"error": e.message})),
            Err(e) => err500(e),
        }
    })
    .await
}

// ── character archive ────────────────────────────────────────────────────

fn bad_id() -> Resp {
    express::json(400, &serde_json::json!({"error": "Invalid character id", "code": "ARCHIVE_BAD_ID"}))
}

/// writeArchiveRow for one live character of the cached view.
fn write_archive_row(ctx: &crate::db::DbCtx, st: &mut crate::db::DbState, cha: &str, accept_lost: bool) -> Result<Value, (u16, Value)> {
    let view = st.cache.clone().unwrap_or_default();
    let Some(character) = view.get("characters").as_arr().and_then(|a| a.iter().find(|c| c.get("chaId").as_str() == Some(cha)).cloned()) else {
        return Err((404, jsobj! {"error" => "Character not found", "code" => "ARCHIVE_CHARACTER_NOT_FOUND"}));
    };
    if archive::archived_stubs(&view).iter().any(|s| s.get("chaId").as_str() == Some(cha)) {
        return Err((409, jsobj! {"error" => "Character is already deactivated", "code" => "ARCHIVE_ALREADY"}));
    }
    let internal = |e: String| (500u16, jsobj! {"error" => e});
    ctx.ensure_chat_store(st).map_err(|e| internal(e.message))?;
    let shell = jsobj! {"characters" => vec![character.clone()]};
    let mut full = ctx.hydrate_for_disk(st, &shell).map_err(|e| internal(e.message))?.get("characters").at(0).clone();
    if full.get("chats").as_arr().map(|a| a.iter().any(|c| matches!(c.get("_stub"), Value::Bool(true)))).unwrap_or(false) {
        let (d, _, _) = archive::restore_unmerged(&ctx.kv, &jsobj! {"characters" => vec![full.clone()]}).map_err(internal)?;
        full = d.get("characters").at(0).clone();
    }
    let chats = full.get("chats").as_arr().cloned().unwrap_or_default();
    let bodiless = |c: &Value| c.truthy() && (matches!(c.get("_stub"), Value::Bool(true)) || !c.get("message").is_arr());
    let lost: Vec<Value> = chats.iter().filter(|c| bodiless(c)).map(|c| Value::from(c.get("name").as_str().unwrap_or(""))).collect();
    if !lost.is_empty() && !accept_lost {
        let name = crate::jsjson::to_js_string(character.get("name"));
        return Err((409, jsobj! {"error" => format!("{} chat(s) of \"{name}\" have no body on the server", lost.len()), "code" => "ARCHIVE_CHATS_UNAVAILABLE", "chats" => lost}));
    }
    if !lost.is_empty() {
        let fixed: Vec<Value> = chats
            .iter()
            .map(|c| {
                if !bodiless(c) {
                    return c.clone();
                }
                let mut o = jsobj! {"note" => "", "localLore" => Value::new_arr()};
                for (k, v) in c.as_obj().map(|o| o.iter().map(|(k, v)| (k.clone(), v.clone())).collect::<Vec<_>>()).unwrap_or_default() {
                    if k.as_str() != "_stub" {
                        o.set(&k, v);
                    }
                }
                o.set("message", Value::new_arr());
                o
            })
            .collect();
        full.set("chats", Value::from(fixed));
    }
    let full = full.normalized();
    archive::store_row(&ctx.kv, cha, &full).map_err(|(st, code, e)| (st, jsobj! {"error" => e, "code" => code}))
}

pub async fn archive_one(State(s): State<AppState>, Path(cha): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    if !archive::is_archivable_cha_id(&cha) {
        return bad_id();
    }
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let accept = matches!(&body, JsBody::Json(v) if matches!(v.get("acceptLostChats"), Value::Bool(true)));
    s.with_db(move |ctx, st| {
        if let Err(e) = ctx.flush_pending(st) {
            return err500(e);
        }
        match ctx.load_cache_if_missing(st, false) {
            Ok(false) => return express::json(404, &serde_json::json!({"error": "No database", "code": "ARCHIVE_NO_DB"})),
            Err(e) => return err500(e),
            Ok(true) => {}
        }
        match write_archive_row(ctx, st, &cha, accept) {
            Ok(stub) => express::json_value(200, &jsobj! {"ok" => true, "stub" => stub}),
            Err((status, body)) => express::json_value(status, &body),
        }
    })
    .await
}

pub async fn archive_batch(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::new_obj(),
        Err(e) => return e,
    };
    let ids = body.get("chaIds").as_arr().cloned();
    let ok_ids: Option<Vec<String>> = ids.and_then(|a| {
        let v: Option<Vec<String>> = a.iter().map(|x| x.as_str().map(str::to_string)).collect();
        v.filter(|v| !v.is_empty() && v.len() <= 100 && { let mut u = v.clone(); u.sort(); u.dedup(); u.len() == v.len() })
    });
    let Some(ids) = ok_ids else {
        return express::json(400, &serde_json::json!({"error": "chaIds must be 1-100 distinct character ids", "code": "ARCHIVE_BAD_BATCH"}));
    };
    let accept = matches!(body.get("acceptLostChats"), Value::Bool(true));
    s.with_db(move |ctx, st| {
        if let Err(e) = ctx.flush_pending(st) {
            return err500(e);
        }
        match ctx.load_cache_if_missing(st, false) {
            Ok(false) => return express::json(404, &serde_json::json!({"error": "No database", "code": "ARCHIVE_NO_DB"})),
            Err(e) => return err500(e),
            Ok(true) => {}
        }
        let mut results = Vec::new();
        for id in ids {
            if !archive::is_archivable_cha_id(&id) {
                results.push(jsobj! {"chaId" => id.as_str(), "ok" => false, "error" => "Invalid character id", "code" => "ARCHIVE_BAD_ID"});
                continue;
            }
            match write_archive_row(ctx, st, &id, accept) {
                Ok(stub) => results.push(jsobj! {"chaId" => id.as_str(), "ok" => true, "stub" => stub}),
                Err((_, body)) => {
                    let mut o = jsobj! {"chaId" => id.as_str(), "ok" => false};
                    for (k, v) in body.as_obj().unwrap().iter() {
                        o.set(k, v.clone());
                    }
                    results.push(o);
                }
            }
        }
        express::json_value(200, &jsobj! {"ok" => true, "results" => results})
    })
    .await
}

pub async fn activate(State(s): State<AppState>, Path(cha): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    if !archive::is_archivable_cha_id(&cha) {
        return bad_id();
    }
    let (parts, b) = req.into_parts();
    let body = match body::parse_js(&parts.headers, b).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::new_obj(),
        Err(e) => return e,
    };
    s.with_db(move |ctx, st| {
        let r = (|| -> Result<Resp, DbError> {
            ctx.flush_pending(st)?;
            if !ctx.load_cache_if_missing(st, false)? {
                return Ok(express::json(404, &serde_json::json!({"error": "No database", "code": "ARCHIVE_NO_DB"})));
            }
            let view = st.cache.clone().unwrap();
            if view.get("characters").as_arr().map(|a| a.iter().any(|c| c.get("chaId").as_str() == Some(cha.as_str()))).unwrap_or(false) {
                return Ok(express::json(409, &serde_json::json!({"error": "Character is already active", "code": "ARCHIVE_ALREADY_ACTIVE"})));
            }
            let requested = body.get("archivedAt");
            let stub_at = archive::archived_stubs(&view).iter().find(|s| s.get("chaId").as_str() == Some(cha.as_str())).map(|s| s.get("archivedAt").clone());
            let at = if archive::is_valid_archived_at(requested) { requested.clone() } else { stub_at.unwrap_or(Value::Undefined) };
            if !archive::is_valid_archived_at(&at) {
                return Ok(express::json(404, &serde_json::json!({"error": "Character is not deactivated", "code": "ARCHIVE_PAYLOAD_MISSING"})));
            }
            let at_n = at.as_f64().unwrap() as i64;
            let decoded = match archive::decode_payload(&ctx.kv, &cha, at_n) {
                Ok(d) => d,
                Err(e) => return Ok(express::json(400, &serde_json::json!({"error": e, "code": "ARCHIVE_PAYLOAD_INVALID"}))),
            };
            let Some((payload, _)) = decoded else {
                return Ok(express::json(404, &serde_json::json!({"error": "Deactivated character data is missing", "code": "ARCHIVE_PAYLOAD_MISSING"})));
            };
            let mut shell = jsobj! {"characters" => vec![payload.get("character").clone()]};
            crate::db::assign_missing_chat_ids(&mut shell);
            let mut full = shell.get("characters").at(0).clone();
            let mut live: Vec<String> = Vec::new();
            for c in view.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                if let Some(id) = c.get("chaId").as_str() {
                    live.push(id.to_string());
                }
                for ch in c.get("chats").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                    if let Some(id) = ch.get("id").as_str() {
                        live.push(id.to_string());
                    }
                }
            }
            let mut own: Vec<String> = vec![cha.clone()];
            let n = full.get("chats").as_arr().map(|a| a.len()).unwrap_or(0);
            for i in 0..n {
                let ch = full.get("chats").at(i);
                if !ch.is_obj() {
                    continue;
                }
                let id = ch.get("id").as_str().map(str::to_string);
                let needs = match &id {
                    None => true,
                    Some(x) => x.is_empty() || live.contains(x) || own.contains(x),
                };
                let fin = if needs {
                    let next = uuid::Uuid::new_v4().to_string();
                    log::warn!("[Archive] activate {cha}: chat id {} is taken; renamed to {next}", id.as_deref().unwrap_or("(none)"));
                    if let Some(c) = full.obj_mut().and_then(|o| o.get_mut("chats")).and_then(|v| v.arr_mut()).and_then(|a| a.get_mut(i)) {
                        c.set("id", Value::from(next.as_str()));
                    }
                    next
                } else {
                    id.unwrap()
                };
                own.push(fin);
            }
            ctx.ensure_chat_store(st)?;
            let mut cc = HashMap::new();
            for ch in full.get("chats").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                if !ch.truthy() || matches!(ch.get("_stub"), Value::Bool(true)) || !ch.get("message").is_arr() {
                    continue;
                }
                cc.insert(crate::jsjson::to_js_string(ch.get("id")), ch.clone());
            }
            let registered = cc.len();
            st.chat_store.get_or_insert_with(HashMap::new).insert(cha.clone(), cc);
            st.pending_activations.insert(cha.clone(), at_n as f64);
            let client = ctx.strip_for_client(&jsobj! {"characters" => vec![full]}, true)?.get("characters").at(0).normalized();
            log::info!("[Archive] activated {cha}@{at_n} ({registered} chats registered); row retained");
            Ok(express::json_value(200, &jsobj! {"ok" => true, "character" => client}))
        })();
        r.unwrap_or_else(err500)
    })
    .await
}

pub async fn archived_inline(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    s.with_db(|ctx, st| {
        let r = (|| -> Result<Resp, DbError> {
            ctx.flush_pending(st)?;
            if !ctx.load_cache_if_missing(st, false)? {
                return Ok(express::bytes(200, "application/octet-stream", risusave::encode_legacy(&jsobj! {"characters" => Value::new_arr()})));
            }
            let stubs = archive::archived_stubs(st.cache.as_ref().unwrap());
            let mut chars = Vec::new();
            let mut missing = Vec::new();
            for stub in stubs {
                let cha = stub.get("chaId").as_str().unwrap_or("").to_string();
                if chars.iter().any(|c: &Value| c.get("chaId").as_str() == Some(cha.as_str())) {
                    continue;
                }
                let at = stub.get("archivedAt").as_f64().unwrap_or(0.0) as i64;
                match archive::decode_payload(&ctx.kv, &cha, at).ok().flatten() {
                    Some((p, _)) => {
                        let mut c = p.get("character").clone();
                        if archive::is_valid_archived_at(stub.get("trashedAt")) {
                            c.set("trashTime", stub.get("trashedAt").clone());
                        } else {
                            c.delete("trashTime");
                        }
                        chars.push(c);
                    }
                    None => missing.push(stub.get("name").as_str().filter(|s| !s.is_empty()).unwrap_or(&cha).to_string()),
                }
            }
            if !missing.is_empty() {
                return Ok(express::json(409, &serde_json::json!({"error": format!("Deactivated character data missing: {}", missing.join(", ")), "code": "ARCHIVE_PAYLOAD_MISSING"})));
            }
            Ok(express::bytes(200, "application/octet-stream", risusave::encode_legacy(&jsobj! {"characters" => chars})))
        })();
        r.unwrap_or_else(err500)
    })
    .await
}

fn orphan_rows(kv: &crate::kv::Kv, db: &Value, grace_ms: i64) -> Result<(Vec<(String, i64)>, Vec<String>, i64), DbError> {
    let referenced: Vec<String> = archive::archived_stubs(db)
        .iter()
        .map(|s| format!("{}/{}", s.get("chaId").as_str().unwrap_or(""), s.get("archivedAt").as_f64().unwrap_or(0.0) as i64))
        .collect();
    let youngest = crate::auth::now_ms() - grace_ms;
    let mut payloads = Vec::new();
    let mut bytes = 0;
    for key in kv.list(Some(archive::PREFIX))? {
        if let Some((c, at)) = archive::parse_row_key(&key, archive::PREFIX) {
            if referenced.contains(&format!("{c}/{at}")) || at > youngest {
                continue;
            }
        }
        let size = kv.size(&key)?.unwrap_or(0);
        bytes += size;
        payloads.push((key, size));
    }
    let mut metas = Vec::new();
    for key in kv.list(Some(archive::META_PREFIX))? {
        if let Some((c, at)) = archive::parse_row_key(&key, archive::META_PREFIX) {
            if referenced.contains(&format!("{c}/{at}")) || at > youngest {
                continue;
            }
        }
        metas.push(key);
    }
    Ok((payloads, metas, bytes))
}

pub async fn purge_orphans(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let grace: i64 = s.cfg.env.get("POCKETRISU_ARCHIVE_ORPHAN_GRACE_MS").and_then(|v| v.parse().ok()).unwrap_or(600_000);
    s.with_db(move |ctx, st| {
        let r = (|| -> Result<Resp, DbError> {
            ctx.flush_pending(st)?;
            if !ctx.load_cache_if_missing(st, false)? {
                return Ok(express::json(400, &serde_json::json!({"error": "Database unavailable — refusing to purge"})));
            }
            let db = st.cache.clone().unwrap();
            if !db.get("characters").is_arr() {
                return Ok(express::json(400, &serde_json::json!({"error": "Database decode failed — refusing to purge"})));
            }
            let (payloads, metas, bytes) = orphan_rows(&ctx.kv, &db, grace)?;
            ctx.kv.tx(|c| {
                for (k, _) in &payloads {
                    crate::kv::raw::del(c, k)?;
                }
                for k in &metas {
                    crate::kv::raw::del(c, k)?;
                }
                Ok(())
            })?;
            log::info!("[Archive] purged {} orphan row(s), {} index row(s), {bytes} bytes", payloads.len(), metas.len());
            Ok(express::json_value(200, &jsobj! {"ok" => true, "deleted" => payloads.len() as f64, "metas" => metas.len() as f64, "bytes" => bytes as f64}))
        })();
        r.unwrap_or_else(err500)
    })
    .await
}

pub async fn archive_delete(State(s): State<AppState>, Path(cha): Path<String>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    if !archive::is_archivable_cha_id(&cha) {
        return bad_id();
    }
    s.with_db(move |ctx, st| {
        let r = (|| -> Result<Resp, DbError> {
            ctx.flush_pending(st)?;
            if !ctx.load_cache_if_missing(st, false)? {
                return Ok(express::json(404, &serde_json::json!({"error": "No database", "code": "ARCHIVE_NO_DB"})));
            }
            let db = st.cache.as_ref().unwrap();
            if db.get("characters").as_arr().map(|a| a.iter().any(|c| c.get("chaId").as_str() == Some(cha.as_str()))).unwrap_or(false) {
                return Ok(express::json(409, &serde_json::json!({"error": "Character is active", "code": "ARCHIVE_ALREADY_ACTIVE"})));
            }
            let payload_keys = ctx.kv.list(Some(&format!("{}{cha}/", archive::PREFIX)))?;
            let meta_keys = ctx.kv.list(Some(&format!("{}{cha}/", archive::META_PREFIX)))?;
            let mut bytes = 0;
            for k in &payload_keys {
                bytes += ctx.kv.size(k)?.unwrap_or(0);
            }
            ctx.kv.tx(|c| {
                for k in payload_keys.iter().chain(meta_keys.iter()) {
                    crate::kv::raw::del(c, k)?;
                }
                Ok(())
            })?;
            log::info!("[Archive] deleted {cha}: {} row(s), {} index row(s), {bytes} bytes", payload_keys.len(), meta_keys.len());
            Ok(express::json_value(200, &jsobj! {"ok" => true, "deleted" => payload_keys.len() as f64, "metas" => meta_keys.len() as f64, "bytes" => bytes as f64}))
        })();
        r.unwrap_or_else(err500)
    })
    .await
}
