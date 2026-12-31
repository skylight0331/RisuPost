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
use std::sync::{Arc, LazyLock, Mutex, Weak};
use std::time::{Duration, Instant};

pub(super) mod transfer;

const SAVE_INTERVAL: Duration = Duration::from_millis(5000);
const PREFIX_FP_CACHE_MAX: usize = 256;

// Sync, restore and reload can all replace a conversation without changing
// the message count. Only reuse a prefix for the exact immutable array.
type PrefixCache = HashMap<(String, String, usize, bool), (Weak<Vec<Value>>, String)>;
static PREFIX_FP_CACHE: LazyLock<Mutex<PrefixCache>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn invalidate_prefix_fp(cha: &str, chat_id: &str) {
    if let Ok(mut map) = PREFIX_FP_CACHE.lock() {
        map.retain(|(c, id, _, _), _| !(c == cha && id == chat_id));
    }
}

fn prefix_matches_cached(cha: &str, chat_id: &str, chat: &Value, base: &(usize, String), exact: bool) -> bool {
    let Value::Arr(m) = chat.get("message") else { return false };
    if base.0 > m.len() {
        return false;
    }
    let key = (cha.to_string(), chat_id.to_string(), base.0, exact);
    let array = Arc::downgrade(m);
    if let Ok(map) = PREFIX_FP_CACHE.lock() {
        if let Some((_, fp)) = map.get(&key).filter(|(old, _)| old.ptr_eq(&array)) {
            return fp == &base.1;
        }
    }
    let fp = if exact { crate::jshash::exact_prefix_fingerprint(m, base.0) } else { prefix_fingerprint(m, base.0) };
    if let Ok(mut map) = PREFIX_FP_CACHE.lock() {
        if map.len() >= PREFIX_FP_CACHE_MAX {
            map.clear();
        }
        map.insert(key, (array, fp.clone()));
    }
    fp == base.1
}

#[cfg(test)]
#[test]
fn chat_delta_rechecks_the_prefix_after_a_same_length_sync_replacement() {
    let make = |text: &str| jsobj! {"message" => Value::from(vec![jsobj! {"role" => "user", "data" => text}])};
    let first = make("before");
    let second = make("edited");
    let base = (1, prefix_fingerprint(first.get("message").as_arr().unwrap(), 1));
    assert!(prefix_matches_cached("cha", "room", &first, &base, true));
    assert!(!prefix_matches_cached("cha", "room", &second, &base, true));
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
    enum ReadPlan {
        Empty,
        NotModified { etag: String },
        Ready { bytes: Bytes, etag: String },
        Encode { view: Value, cached_bytes: Option<Bytes>, cached_etag: Option<String> },
    }
    let t0 = Instant::now();
    let epoch_requested = header_str(&h, "x-risu-sync-epoch") == Some("1");
    let session = header_str(&h, "x-session-id").unwrap_or("");
    let boot_page = header_str(&h, "x-risu-boot-id").unwrap_or("");
    s.session_lock.reading_view(session, boot_page);
    let inm = header_str(&h, "if-none-match").map(|v| {
        let v = v.trim();
        let v = v.strip_prefix("W/").unwrap_or(v);
        v.trim_matches('"').to_string()
    });
    let inm_for_queue = inm.clone();
    let s_for_warm = s.clone();
    let r = s
        .with_db(move |ctx, st| -> Result<(ReadPlan, Option<u64>), DbError> {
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
                return Ok((ReadPlan::Empty, epoch));
            }
            let cached_etag = ctx.cached_etag(st);
            // Start the background warmer immediately before releasing `storage_queue`
            // so neither `ReadPlan::Encode`'s second `with_db` wait nor request
            // cancellation can ever leave a `WarmFiller` unstarted while another
            // request holds `storage_queue` waiting on `WarmSlot::take_waiting`.
            if let Some((raw, filler)) = ctx.claim_warm(st) {
                start_warm_chat_store(s_for_warm, raw, filler);
            }
            if let Some(etag) = &cached_etag {
                if !etag.is_empty() && inm_for_queue.as_deref() == Some(etag.as_str()) {
                    return Ok((ReadPlan::NotModified { etag: etag.clone() }, epoch));
                }
            }
            let cached_bytes = ctx.cached_view_bytes(st);
            if let (Some(bytes), Some(etag)) = (&cached_bytes, &cached_etag) {
                return Ok((ReadPlan::Ready { bytes: bytes.clone(), etag: etag.clone() }, epoch));
            }
            let view = st.cache.clone().unwrap_or_default();
            Ok((ReadPlan::Encode { view, cached_bytes, cached_etag }, epoch))
        })
        .await;
    let (plan, epoch) = match r {
        Ok(pair) => pair,
        Err(e) => {
            log::error!("[Read] Failed to strip chats from database.bin: {e}");
            return err500(e);
        }
    };
    let mut response = match plan {
        ReadPlan::Empty => express::send_empty(200),
        ReadPlan::NotModified { etag } => {
            let mut resp = express::end(304);
            if let Ok(hv) = HeaderValue::from_str(&etag) {
                resp.headers_mut().insert("x-db-etag", hv);
            }
            if let Ok(hv) = HeaderValue::from_str(&format!("W/\"{etag}\"")) {
                resp.headers_mut().insert(axum::http::header::ETAG, hv);
            }
            resp
        }
        ReadPlan::Ready { bytes, etag } => {
            let mut resp = if !etag.is_empty() && inm.as_deref() == Some(etag.as_str()) {
                express::end(304)
            } else {
                express::bytes(200, "application/octet-stream", bytes)
            };
            if let Ok(hv) = HeaderValue::from_str(&etag) {
                resp.headers_mut().insert("x-db-etag", hv);
            }
            if let Ok(hv) = HeaderValue::from_str(&format!("W/\"{etag}\"")) {
                resp.headers_mut().insert(axum::http::header::ETAG, hv);
            }
            resp
        }
        ReadPlan::Encode { view, cached_bytes, cached_etag } => {
            // Encode the client view and compute MD5 outside `storage_queue` so
            // concurrent chat reads and patches do not stall behind multi-MB encoding.
            let view_for_encode = view.clone();
            let t = Instant::now();
            let (b, etag) = match tokio::task::spawn_blocking(move || {
                let b = cached_bytes.unwrap_or_else(|| Bytes::from(risusave::encode_legacy(&view_for_encode)));
                let e = cached_etag.unwrap_or_else(|| hex::encode(md5_digest(&b)));
                (b, e)
            })
            .await
            {
                Ok(pair) => pair,
                Err(e) => return err500(format!("view encode task failed: {e}")),
            };
            log::debug!("[Read] view encode + etag ({} bytes): {} ms", b.len(), t.elapsed().as_millis());
            let b_cache = b.clone();
            let e_cache = etag.clone();
            s.with_db(move |ctx, st| {
                ctx.cache_encoded_view(st, view, b_cache, e_cache);
            })
            .await;
            let mut resp = if !etag.is_empty() && inm.as_deref() == Some(etag.as_str()) {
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
    // Encoding a very large view can consume most of the boot grace period.
    // Refresh only this pending document, never a newer page in the same tab.
    s.session_lock.reading_view(session, boot_page);
    // Authentication and the sync epoch must be checked on each read.
    response.headers_mut().insert(axum::http::header::CACHE_CONTROL, HeaderValue::from_static("private, no-store"));
    response
}

/// After a view-only load: start decoding the chat bodies immediately on a
/// dedicated OS thread (outside `storage_queue` and outside the blocking pool),
/// then install them in the queue if database.bin did not change meanwhile.
/// Starting the decode synchronously before returning ensures no later queue
/// wait or caller cancellation can deadlock `ensure_chat_store`.
fn start_warm_chat_store(s: AppState, raw: Bytes, filler: crate::db::WarmFiller) {
    let t = Instant::now();
    let done = filler.decode_in_background(raw);
    tokio::spawn(async move {
        if !matches!(done.await, Ok(true)) {
            return;
        }
        log::debug!("[Load] chat bodies decoded in the background: {} ms", t.elapsed().as_millis());
        let r = s.with_db(|ctx, st| ctx.install_warm(st)).await;
        if let Err(e) = r {
            log::warn!("[Load] Loading chat bodies in the background failed; they load when first needed: {e}");
        }
    });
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
            ctx.doc.write(&merged)?;
            lap("kv.set", &t);
            // Publish the new chat store only after the disk write succeeds.
            let written = full.clone();
            ctx.init_chat_store(st, &mut full);
            lap("chat store", &t);
            let view = ctx.strip_for_client(&full, true)?.normalized();
            ctx.bind_written_rooms(st, &written, &full, &view);
            lap("strip view", &t);
            let view_bytes = Bytes::from(risusave::encode_legacy(&view));
            let etag = hex::encode(md5_digest(&view_bytes));
            let mut hashes = RootHashes::build(&view);
            let server_hash = hex(hashes.compose(&view));
            let (kh, ch, dup) = hash_diagnostics(&view, &mut hashes);
            let mut extra = Obj::new();
            extra.insert("serverHash", Value::from(server_hash));
            extra.insert("keyHashes", kh);
            extra.insert("characterHashes", ch);
            extra.insert("duplicateCharIds", dup);
            ctx.set_cache(st, view.clone(), Some(hashes));
            ctx.cache_encoded_view(st, view.clone(), view_bytes, etag.clone());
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

fn prefix_matches(chat: &Value, base: &(usize, String), exact: bool) -> bool {
    let Some(m) = chat.get("message").as_arr() else { return false };
    let fingerprint = if exact { crate::jshash::exact_prefix_fingerprint } else { prefix_fingerprint };
    base.0 <= m.len() && fingerprint(m, base.0) == base.1
}

// Only body-owned metadata belongs to this version. /api/patch owns the
// stub fields, which can change during a flush (or a cold-chat restore)
// without any change to the body. The messages have a separate fingerprint.
const CHAT_EDIT_VERSION: &str = "x-chat-edit-v1";
const CHAT_EDIT_POSITIONS: &str = "x-chat-edit-positions";
const CHAT_EDIT_RESULT: &str = "x-chat-edit-result-fp";
const MIN_CHAT_EDIT_MESSAGES: usize = 40;
const MAX_CHAT_EDITS: usize = 32;
const STUB_METADATA: [&str; 4] = ["name", "lastDate", "folderId", "modules"];

fn chat_edit_version(chat: &Value) -> String {
    use sha2::Digest;
    let mut metadata = chat.clone();
    metadata.delete("message");
    for key in STUB_METADATA {
        metadata.delete(key);
    }
    let mut bytes = Vec::new();
    crate::jsjson::write(&mut bytes, &metadata);
    hex::encode(sha2::Sha256::digest(&bytes))
}

fn chat_stub<'a>(view: &'a Value, cha: &str, id: &str) -> Option<&'a Value> {
    view.get("characters").as_arr()?.iter().find(|c| c.get("chaId").as_str() == Some(cha))?
        .get("chats").as_arr()?.iter().find(|c| c.get("id").as_str() == Some(id) && c.get("_stub").truthy())
}

// Body writes precede the DB patch. A read in the five-second persist
// window must see the same name, folder and modules as the eventual row.
fn read_staged_chat(ctx: &crate::db::DbCtx, st: &crate::db::DbState, cha: &str, id: &str, mut chat: Value) -> Value {
    if ctx.persist_pending() {
        if let Some(stub) = st.cache.as_ref().and_then(|view| chat_stub(view, cha, id)) {
            if !ctx.has_clean_row_view(st) {
                return crate::db::merge_chat_stub(stub, Some(&chat));
            }
            // The regular POST can already include a newer value while the
            // DB patch is in transit. Only supply absent fields in that case.
            for key in STUB_METADATA {
                if stub.has(key) && !chat.has(key) {
                    chat.set(key, stub.get(key).clone());
                }
            }
        }
    }
    chat
}

fn advertise_chat_edits(mut response: Resp, chat: &Value) -> Resp {
    if chat.get("message").as_arr().is_some_and(|rows| rows.len() >= MIN_CHAT_EDIT_MESSAGES) {
        if let Ok(version) = HeaderValue::from_str(&chat_edit_version(chat)) {
            response.headers_mut().insert(CHAT_EDIT_VERSION, version);
        }
    }
    response
}

fn chat_base_mismatch() -> Resp {
    express::json(409, &serde_json::json!({"error": "Chat delta base does not match", "code": "CHAT_DELTA_BASE_MISMATCH"}))
}

struct ChatEdits {
    version: String,
    positions: Vec<usize>,
    result_fp: String,
}

enum EditResult {
    Applied,
    AlreadyStored,
    Conflict,
}

impl ChatEdits {
    fn parse(h: &HeaderMap, id: &str, chat: &Value, base: &(usize, String)) -> Option<Self> {
        let replacements = chat.get("message").as_arr()?;
        if chat.get("id").as_str() != Some(id) || chat.get("_stub").truthy() || chat.get("_placeholder").truthy()
            || base.0 < MIN_CHAT_EDIT_MESSAGES || !(1..=MAX_CHAT_EDITS).contains(&replacements.len()) {
            return None;
        }
        let version = header_str(h, CHAT_EDIT_VERSION)?;
        let result_fp = header_str(h, CHAT_EDIT_RESULT)?;
        let is_hex = |s: &str, n| s.len() == n && s.bytes().all(|b| b.is_ascii_hexdigit());
        if !is_hex(version, 64) || !is_hex(&base.1, 16) || !is_hex(result_fp, 16) {
            return None;
        }
        let mut positions = Vec::with_capacity(replacements.len());
        for raw in header_str(h, CHAT_EDIT_POSITIONS)?.split(',') {
            if !raw.bytes().all(|b| b.is_ascii_digit()) { return None; }
            let index = raw.parse::<usize>().ok()?;
            if index >= base.0 || positions.len() >= replacements.len() || positions.last().is_some_and(|&prev| index <= prev) {
                return None;
            }
            positions.push(index);
        }
        if positions.len() != replacements.len() { return None; }
        Some(Self { version: version.to_owned(), positions, result_fp: result_fp.to_owned() })
    }

    // The entire stored sequence must match. Verifying only the prefix up
    // to the first edit could silently discard a newer append or later edit.
    fn apply(&self, id: &str, stored: &Value, chat: &mut Value, base: &(usize, String)) -> EditResult {
        let Some(rows) = stored.get("message").as_arr() else { return EditResult::Conflict };
        if stored.get("id").as_str() != Some(id) || rows.len() != base.0 {
            return EditResult::Conflict;
        }
        let changes = chat.get("message").as_arr().unwrap();
        for (&index, row) in self.positions.iter().zip(changes) {
            let Some(row_id) = row.get("chatId").as_str().filter(|s| !s.is_empty()) else { return EditResult::Conflict };
            if rows[index].get("chatId").as_str() != Some(row_id) {
                return EditResult::Conflict;
            }
        }
        let version = chat_edit_version(stored);
        let Some((before, after)) = crate::jshash::edit_fingerprints(rows, self.positions.iter().zip(changes)) else {
            return EditResult::Conflict;
        };
        if after != self.result_fp { return EditResult::Conflict; }
        if version != self.version || before != base.1 {
            // A lost acknowledgement can cause a byte-for-byte retry. Only
            // acknowledge it if the *entire* requested result already exists.
            if before == self.result_fp && version == chat_edit_version(chat)
                && self.positions.iter().zip(changes).all(|(&i, row)| {
                    // Row persistence omits undefined object properties.
                    rows[i].deep_eq(row) || rows[i].normalized().deep_eq(&row.normalized())
                }) {
                return EditResult::AlreadyStored;
            }
            return EditResult::Conflict;
        }
        let mut merged = rows.clone();
        for (&index, row) in self.positions.iter().zip(changes) {
            merged[index] = row.clone();
        }
        chat.set("message", Value::from(merged));
        EditResult::Applied
    }
}

fn send_chat(h: &HeaderMap, chat: &Value, cache_ctx: Option<(&str, &str)>) -> Resp {
    let base = delta_base(h);
    // New clients verify explicit nulls even when only a cached prefix is
    // returned. A legacy GET and a normal append keep the old wire format.
    let exact = header_str(h, "x-chat-base-exact") == Some("1");
    let matches = |b: &(usize, String)| match cache_ctx {
        Some((cha, id)) => prefix_matches_cached(cha, id, chat, b, exact),
        None => prefix_matches(chat, b, exact),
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
    r.headers_mut().insert("vary", HeaderValue::from_static("x-chat-base-count, x-chat-base-fp, x-chat-base-exact"));
    if let Some(n) = delta {
        r.headers_mut().insert("x-chat-delta-base", HeaderValue::from(n));
    }
    advertise_chat_edits(r, chat)
}

pub async fn chat_content_get(State(s): State<AppState>, Path((cha, idx)): Path<(String, String)>, req: Request) -> Resp {
    enum ChatPlan {
        Ready { chat: Value, cache_id: Option<String> },
        RowBlob { key: String, hash: String, id: String },
        Resp(Resp),
        Fallback,
    }
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let h = req.headers().clone();
    let expected = header_str(&h, "x-chat-id").filter(|v| !v.is_empty()).map(str::to_string);
    let index = parse_int(&idx);
    let cha1 = cha.clone();
    let expected1 = expected.clone();
    let plan = s
        .with_db(move |ctx, st| -> Result<ChatPlan, DbError> {
            ctx.refuse_if_locked()?;
            // On a cold or recently-trimmed row store, load only the view + lazy_rows
            // instead of falling through to ensure_chat_store (which decodes every chat).
            // Never short-circuit to 404 when retained_chats still hold in-memory
            // unlisted posts or pending activations (e.g. on an empty Rows document
            // after release_all_caches) that ensure_chat_store must restore.
            if st.chat_store.is_none()
                && !st.has_lazy_rows()
                && st.cache.is_none()
                && !st.has_retained_chats()
                && ctx.doc.kind() != crate::doc_store::DocKind::Legacy
                && !ctx.load_cache_if_missing(st, false)?
            {
                return Ok(ChatPlan::Resp(express::json(404, &serde_json::json!({"error": "Database not found"}))));
            }
            let lookup_id = expected1.clone().or_else(|| {
                let i = index?;
                let view = st.cache.as_ref()?;
                if !st.has_lazy_rows() && st.chat_store.is_none() {
                    return None;
                }
                view.get("characters")
                    .as_arr()?
                    .iter()
                    .find(|c| c.get("chaId").as_str() == Some(cha1.as_str()))?
                    .get("chats")
                    .at(i)
                    .get("id")
                    .as_str()
                    .filter(|s| !s.is_empty())
                    .map(str::to_string)
            });
            if let Some(id) = lookup_id {
                match ctx.plan_deferred_chat(st, &cha1, &id)? {
                    crate::db::DeferredChatPlan::InMemory(chat) => {
                        let chat = read_staged_chat(ctx, st, &cha1, &id, chat);
                        return Ok(ChatPlan::Ready { chat, cache_id: Some(id) });
                    }
                    crate::db::DeferredChatPlan::DiskRow { key, hash } => {
                        return Ok(ChatPlan::RowBlob { key, hash, id });
                    }
                    crate::db::DeferredChatPlan::Missing => {}
                }
                if ctx.can_direct_read_chat_row(st) {
                    if let Some((key, hash)) = crate::doc_rows::chat_row_hash(&ctx.kv, &cha1, &id)? {
                        return Ok(ChatPlan::RowBlob { key, hash, id });
                    }
                }
                if let Some(chat) = st.chat_store.as_mut().and_then(|s| s.get_mut(&cha1)).and_then(|m| m.get_mut(&id)) {
                    if ctx.is_cold_chat(chat) && !ctx.restore_cold_chat(chat) {
                        return Ok(ChatPlan::Resp(express::json(500, &serde_json::json!({"error": "Cold storage restore failed"}))));
                    }
                    let body = chat.clone();
                    let chat = read_staged_chat(ctx, st, &cha1, &id, body);
                    return Ok(ChatPlan::Ready { chat, cache_id: Some(id) });
                }
            }
            Ok(ChatPlan::Fallback)
        })
        .await;
    let plan = match plan {
        Ok(p) => p,
        Err(e) => return err500(e),
    };
    match plan {
        ChatPlan::Resp(resp) => return resp,
        ChatPlan::Ready { mut chat, cache_id } => {
            let db = s.db.clone();
            return match tokio::task::spawn_blocking(move || {
                if db.is_cold_chat(&chat) && !db.restore_cold_chat(&mut chat) {
                    return express::json(500, &serde_json::json!({"error": "Cold storage restore failed"}));
                }
                send_chat(&h, &chat, cache_id.as_deref().map(|id| (cha.as_str(), id)))
            })
            .await
            {
                Ok(resp) => resp,
                Err(e) => err500(format!("chat encode task failed: {e}")),
            };
        }
        ChatPlan::RowBlob { key, hash, id } => {
            let db = s.db.clone();
            let h2 = h.clone();
            let cha2 = cha.clone();
            let decoded = tokio::task::spawn_blocking(move || -> Result<Option<Resp>, DbError> {
                // Content-addressed blob fetch + SHA-256 + msgpack decode + encode
                // all run outside `storage_queue`. If a concurrent write+GC deleted
                // this old blob, return Ok(None) to fall back and read the latest row.
                let Some(raw) = crate::doc_rows::read_blob_unlocked(&db.kv, &hash)? else {
                    return Ok(None);
                };
                let mut body = crate::doc_rows::RowSource::decode(&key, &Bytes::from(raw), true)?;
                if body.get("id").as_str() != Some(id.as_str()) || !body.get("message").is_arr() || body.get("_stub").truthy() {
                    return Err("chat body does not match its row".to_owned().into());
                }
                if db.is_cold_chat(&body) && !db.restore_cold_chat(&mut body) {
                    return Ok(Some(express::json(500, &serde_json::json!({"error": "Cold storage restore failed"}))));
                }
                Ok(Some(send_chat(&h2, &body, Some((cha2.as_str(), id.as_str())))))
            })
            .await;
            match decoded {
                Ok(Ok(Some(resp))) => return resp,
                Ok(Ok(None)) => {} // concurrent GC of old hash: fall through to Fallback under queue
                Ok(Err(e)) => return err500(e),
                Err(e) => return err500(format!("chat read task failed: {e}")),
            }
        }
        ChatPlan::Fallback => {}
    }

    let cha2 = cha.clone();
    let fallback = s
        .with_db(move |ctx, st| -> Result<Result<(Value, Option<String>), Resp>, DbError> {
            // If a dirty PATCH is pending on `st.cache` (e.g. deleting or replacing
            // a chat), flush it before falling back to disk / `ensure_chat_store`
            // so we never serve the stale pre-PATCH body.
            if ctx.persist_pending() && !ctx.has_clean_row_view(st) && st.cache.is_some() {
                ctx.flush_pending(st)?;
            }
            if let Some(id) = &expected {
                if let Some(mut body) = ctx.deferred_chat(st, &cha2, id)? {
                    if ctx.is_cold_chat(&body) && !ctx.restore_cold_chat(&mut body) {
                        return Ok(Err(express::json(500, &serde_json::json!({"error": "Cold storage restore failed"}))));
                    }
                    return Ok(Ok((body, Some(id.clone()))));
                }
            }
            ctx.ensure_chat_store(st)?;
            if let Some(id) = &expected {
                let found = st.chat_store.as_mut().and_then(|s| s.get_mut(&cha2)).and_then(|m| m.get_mut(id));
                if let Some(chat) = found {
                    if ctx.is_cold_chat(chat) && !ctx.restore_cold_chat(chat) {
                        return Ok(Err(express::json(500, &serde_json::json!({"error": "Cold storage restore failed"}))));
                    }
                    return Ok(Ok((chat.clone(), Some(id.clone()))));
                }
            }
            if ctx.doc.kind() != crate::doc_store::DocKind::Legacy {
                return match crate::doc_rows::read_chat_at_index(&ctx.kv, &cha2, index, expected.as_deref())? {
                    crate::doc_rows::ChatAtIndex::NoDb => Ok(Err(express::json(404, &serde_json::json!({"error": "Database not found"})))),
                    crate::doc_rows::ChatAtIndex::NotFound => Ok(Err(express::json(404, &serde_json::json!({"error": "Chat not found"})))),
                    crate::doc_rows::ChatAtIndex::IdMismatch => Ok(Err(express::json(409, &serde_json::json!({"error": "Chat ID mismatch — index may have shifted"})))),
                    crate::doc_rows::ChatAtIndex::Found(mut chat) => {
                        if ctx.is_cold_chat(&chat) && !ctx.restore_cold_chat(&mut chat) {
                            return Ok(Err(express::json(500, &serde_json::json!({"error": "Cold storage restore failed"}))));
                        }
                        let cid = expected.clone().or_else(|| chat.get("id").as_str().map(str::to_string));
                        Ok(Ok((chat, cid)))
                    }
                };
            }
            let Some(raw) = ctx.doc.read_encoded()? else {
                return Ok(Err(express::json(404, &serde_json::json!({"error": "Database not found"}))));
            };
            let db = risusave::decode(&Bytes::from(raw), &DecodeOptions::default())?;
            let ch = db.get("characters").as_arr().and_then(|a| a.iter().find(|c| c.get("chaId").as_str() == Some(cha2.as_str())).cloned());
            let mut chat = match (ch, index) {
                (Some(c), Some(i)) if c.get("chats").at(i).truthy() => c.get("chats").at(i).clone(),
                _ => return Ok(Err(express::json(404, &serde_json::json!({"error": "Chat not found"})))),
            };
            if let Some(id) = &expected {
                if chat.get("id").as_str() != Some(id.as_str()) {
                    return Ok(Err(express::json(409, &serde_json::json!({"error": "Chat ID mismatch — index may have shifted"}))));
                }
            }
            if ctx.is_cold_chat(&chat) && !ctx.restore_cold_chat(&mut chat) {
                return Ok(Err(express::json(500, &serde_json::json!({"error": "Cold storage restore failed"}))));
            }
            let cid = expected.clone().or_else(|| chat.get("id").as_str().map(str::to_string));
            Ok(Ok((chat, cid)))
        })
        .await;
    match fallback {
        Ok(Err(resp)) => resp,
        Ok(Ok((chat, cid))) => match tokio::task::spawn_blocking(move || send_chat(&h, &chat, cid.as_deref().map(|id| (cha.as_str(), id)))).await {
            Ok(resp) => resp,
            Err(e) => err500(format!("chat encode task failed: {e}")),
        },
        Err(e) => err500(e),
    }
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
    let edit = parts.method == axum::http::Method::PATCH;
    let h = parts.headers;
    let expected = header_str(&h, "x-chat-id").filter(|v| !v.is_empty()).map(str::to_string);
    // Decode incoming binary chat payloads outside `storage_queue`.
    let decoded = match body {
        JsBody::Raw(b) => match tokio::task::spawn_blocking(move || risusave::decode(&b, &DecodeOptions::default())).await {
            Ok(Ok(v)) => v,
            Ok(Err(_)) => return express::json(400, &serde_json::json!({"error": "Invalid binary chat data"})),
            Err(e) => return err500(format!("chat decode task failed: {e}")),
        },
        JsBody::Json(v) => v,
        JsBody::Text(t) => Value::from(t),
        JsBody::Empty => Value::new_obj(),
    };
    let Some(chat_id) = expected.filter(|_| decoded.truthy()) else {
        return express::json(400, &serde_json::json!({"error": "Chat data and x-chat-id required"}));
    };
    let base = delta_base(&h);
    let edits = if edit {
        let Some(edits) = base.as_ref().and_then(|b| ChatEdits::parse(&h, &chat_id, &decoded, b)) else {
            return express::error(400, "Invalid chat edits");
        };
        Some(edits)
    } else {
        if [CHAT_EDIT_VERSION, CHAT_EDIT_POSITIONS, CHAT_EDIT_RESULT].iter().any(|k| h.contains_key(*k)) {
            return express::error(400, "Chat edits require PATCH");
        }
        None
    };
    s.with_db(move |ctx, st| {
        let mut chat = decoded;
        if st.chat_store.is_none()
            && !st.has_lazy_rows()
            && st.cache.is_none()
            && ctx.doc.kind() != crate::doc_store::DocKind::Legacy
        {
            if let Err(e) = ctx.load_cache_if_missing(st, false) {
                return err500(e);
            }
        }
        let deferred = chat.get("id").as_str() == Some(chat_id.as_str()) && chat.get("message").is_arr()
            && !chat.get("_stub").truthy() && ctx.has_deferred_chat(st, &cha, &chat_id);
        if !deferred {
            if let Err(e) = ctx.ensure_chat_store(st) { return err500(e); }
        } else if let Err(e) = ctx.refuse_if_locked() {
            return err500(e);
        }
        if let Some(base) = base {
            let stub = edits.as_ref().and_then(|_| chat_stub(st.cache.as_ref()?, &cha, &chat_id)).cloned();
            let mut disk = match ctx.deferred_chat(st, &cha, &chat_id) {
                Ok(body) => body,
                Err(e) => return err500(e),
            };
            let stored = disk.as_mut().or_else(|| st.chat_store.as_mut().and_then(|s| s.get_mut(&cha)).and_then(|m| m.get_mut(&chat_id)));
            let Some(stored) = stored.filter(|s| s.is_obj()) else {
                return chat_base_mismatch();
            };
            if !ctx.restore_cold_chat(stored) || !chat.get("message").is_arr() {
                return chat_base_mismatch();
            }
            if let Some(edits) = edits {
                match edits.apply(&chat_id, stored, &mut chat, &base) {
                    EditResult::Applied => {
                        // Keep the current stub, even if its newer name or
                        // folder hasn't reached disk yet. A same-cycle rename
                        // follows this body save in the regular DB patch.
                        let owner = stub.as_ref().unwrap_or(stored);
                        for key in STUB_METADATA {
                            // Do not retain a fallback value in the body if
                            // the DB patch removes this optional property.
                            // Until then merge_chat_stub supplies its value.
                            let removed = stub.is_some() && key != "name" && matches!(chat.get(key), Value::Undefined);
                            if owner.has(key) && !removed {
                                chat.set(key, owner.get(key).clone());
                            } else {
                                chat.delete(key);
                            }
                        }
                    }
                    EditResult::AlreadyStored => return advertise_chat_edits(express::ok_json(serde_json::json!({"success": true})), stored),
                    EditResult::Conflict => return chat_base_mismatch(),
                }
            } else {
                if !prefix_matches_cached(&cha, &chat_id, stored, &base, false) {
                    return chat_base_mismatch();
                }
                let mut msgs: Vec<Value> = stored.get("message").as_arr().unwrap()[..base.0].to_vec();
                msgs.extend(chat.get("message").as_arr().unwrap().iter().cloned());
                chat.set("message", Value::from(msgs));
            }
        }
        let response = advertise_chat_edits(express::ok_json(serde_json::json!({"success": true})), &chat);
        invalidate_prefix_fp(&cha, &chat_id);
        ctx.stage_chat(st, cha.clone(), chat_id.clone(), chat);
        ctx.record_chat_post(st, &cha, &chat_id);
        ctx.schedule_persist(SAVE_INTERVAL);
        response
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

#[cfg(test)]
mod perf_regression_tests {
    use super::*;
    use crate::config::Config;
    use crate::server::{build_app, init_state, runtime};
    use axum::body::Body;
    use axum::extract::ConnectInfo;
    use http_body_util::BodyExt;
    use std::net::SocketAddr;
    use tower::ServiceExt;

    struct Folder(std::path::PathBuf);
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn test_cfg(dir: &std::path::Path) -> Config {
        let env = [
            ("PORT", "0"),
            ("POCKETRISU_HOST", "127.0.0.1"),
            ("RISU_UPDATE_CHECK", "false"),
            ("RISU_TUNNEL_DISABLED", "true"),
            ("RISUPOST_DOC_FORMAT", "rows"),
        ]
        .into_iter()
        .map(|(k, v)| (k.to_string(), v.to_string()))
        .collect();
        Config::from_map(env, dir.to_path_buf())
    }

    async fn req_raw(
        app: &axum::Router,
        method: &str,
        path: &str,
        token: Option<&str>,
        extra_headers: &[(&str, &str)],
        body: Bytes,
    ) -> (u16, HeaderMap, Bytes) {
        let mut b = http::Request::builder().method(method).uri(path).header("x-session-id", "perf-test");
        if let Some(t) = token {
            b = b.header("risu-auth", t);
        }
        for (k, v) in extra_headers {
            b = b.header(*k, *v);
        }
        let mut req = b.header("content-length", body.len()).body(Body::from(body)).unwrap();
        req.extensions_mut().insert(ConnectInfo(SocketAddr::from(([127, 0, 0, 1], 50001))));
        let res = app.clone().oneshot(req).await.unwrap();
        let status = res.status().as_u16();
        let headers = res.headers().clone();
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        (status, headers, bytes)
    }

    fn make_chat(id: &str, text: &str) -> Value {
        jsobj! {
            "id" => id,
            "name" => format!("Chat {id}"),
            "message" => Value::from(vec![
                jsobj! {"role" => "user", "data" => text, "chatId" => format!("m-{id}-0"), "time" => 1.0},
                jsobj! {"role" => "char", "data" => format!("reply-{text}"), "chatId" => format!("m-{id}-1"), "time" => 2.0}
            ]),
            "note" => "",
            "localLore" => Value::new_arr(),
            "lastDate" => 1_700_000_000_000.0
        }
    }

    fn large_row_doc(with_inline_wide_chat: bool) -> Value {
        let chars: Vec<Value> = (0..6)
            .map(|ci| {
                let mut chats: Vec<Value> = (0..3).map(|k| make_chat(&format!("c{ci}-{k}"), &format!("hello-{ci}-{k}"))).collect();
                if with_inline_wide_chat && ci == 5 {
                    let mut wide = make_chat("wide-inline", "wide-msg");
                    for x in 0..70 {
                        wide.set(&format!("k{x}"), Value::Num(x as f64));
                    }
                    chats.push(wide);
                }
                jsobj! {
                    "chaId" => format!("c{ci}"),
                    "name" => format!("Char {ci}"),
                    "desc" => "desc",
                    "chats" => Value::from(chats)
                }
            })
            .collect();
        jsobj! {
            "characters" => Value::from(chars),
            "botPresets" => Value::from(vec![jsobj! {"id" => "p1", "name" => "Default"}]),
            "pluginCustomStorage" => Value::new_obj(),
            "language" => "ko"
        }
    }

    async fn setup_auth(app: &axum::Router) -> String {
        let pw = "0123456789abcdef";
        let (st, _, _) = req_raw(
            app,
            "POST",
            "/api/set_password",
            None,
            &[("content-type", "application/json")],
            Bytes::from(serde_json::json!({"password": pw}).to_string()),
        )
        .await;
        assert_eq!(st, 200);
        let (st, _, body) = req_raw(
            app,
            "POST",
            "/api/login",
            None,
            &[("content-type", "application/json")],
            Bytes::from(serde_json::json!({"password": pw}).to_string()),
        )
        .await;
        assert_eq!(st, 200);
        let v: serde_json::Value = serde_json::from_slice(&body).unwrap();
        v["token"].as_str().unwrap().to_string()
    }

    fn chat_edit_fixture() -> (Value, Value, Value, HeaderMap) {
        let mut original = make_chat("c0-0", "old");
        let mut rows: Vec<_> = (0..80).map(|i| jsobj! {
            "role" => "user", "data" => format!("대사 {i}"), "chatId" => format!("id-{i}")
        }).collect();
        original.set("message", Value::from(rows.clone()));
        original.set("oldSetting", Value::Null);
        let mut edited = original.clone();
        edited.delete("oldSetting");
        edited.set("newSetting", Value::Null);
        edited.set("note", Value::from("updated note"));
        rows[0].set("data", Value::from("first"));
        rows[0].set("optional", Value::Undefined);
        rows[40].set("data", Value::from("middle"));
        let mut patch = edited.clone();
        patch.set("message", Value::from(vec![rows[0].clone(), rows[40].clone()]));
        let mut h = HeaderMap::new();
        let before = prefix_fingerprint(original.get("message").as_arr().unwrap(), rows.len());
        h.insert("x-chat-base-count", HeaderValue::from(rows.len()));
        h.insert("x-chat-base-fp", HeaderValue::from_str(&before).unwrap());
        h.insert(CHAT_EDIT_VERSION, HeaderValue::from_str(&chat_edit_version(&original)).unwrap());
        h.insert(CHAT_EDIT_POSITIONS, HeaderValue::from_static("0,40"));
        h.insert(CHAT_EDIT_RESULT, HeaderValue::from_str(&prefix_fingerprint(&rows, rows.len())).unwrap());
        edited.set("message", Value::from(rows));
        (original, patch, edited, h)
    }

    #[test]
    fn chat_edits_reject_bad_positions_different_order_or_stale_content() {
        let (original, patch, _, headers) = chat_edit_fixture();
        let base = delta_base(&headers).unwrap();
        for positions in ["", "0", "0,0", "40,0", "0,80", "0,-1", "0,40,60", "0,4.0"] {
            let mut h = headers.clone();
            h.insert(CHAT_EDIT_POSITIONS, HeaderValue::from_str(positions).unwrap());
            assert!(ChatEdits::parse(&h, "c0-0", &patch, &base).is_none(), "{positions}");
        }
        for header in [CHAT_EDIT_VERSION, CHAT_EDIT_RESULT, CHAT_EDIT_POSITIONS] {
            let mut h = headers.clone();
            h.remove(header);
            assert!(ChatEdits::parse(&h, "c0-0", &patch, &base).is_none());
        }
        assert!(ChatEdits::parse(&headers, "another room", &patch, &base).is_none());
        let edits = ChatEdits::parse(&headers, "c0-0", &patch, &base).unwrap();
        // The same fixture lives in chatFingerprint.test.ts. Legacy prefix
        // hashes ignore these fields; the edit version must distinguish them.
        let nullable = jsobj! {
            "chatId" => "1", "note" => Value::Null, "nested" => vec![jsobj! {"value" => Value::Null}], "data" => "내"
        };
        let (fp, _) = crate::jshash::edit_fingerprints(&[nullable], std::iter::empty()).unwrap();
        assert_eq!(fp, "32ea2c5e1ce5e691");
        let conflict = |old: &Value, incoming: &Value| {
            let mut body = incoming.clone();
            assert!(matches!(edits.apply("c0-0", old, &mut body, &base), EditResult::Conflict));
            assert!(body.deep_eq(incoming));
        };
        let mut remote = original.clone();
        remote.delete("oldSetting"); // missing and explicit null are different
        conflict(&remote, &patch);
        let mut remote = original.clone();
        remote.set("note", Value::from("other device"));
        conflict(&remote, &patch);
        let mut remote = original.clone();
        let mut other_rows = original.get("message").as_arr().unwrap().clone();
        other_rows[0].set("clear", Value::Null);
        remote.set("message", Value::from(other_rows.clone()));
        conflict(&remote, &patch);
        let mut read = headers.clone();
        let ctx = Some(("c0", "c0-0"));
        assert!(send_chat(&read, &remote, ctx).headers().contains_key("x-chat-delta-base"));
        read.insert("x-chat-base-exact", HeaderValue::from_static("1"));
        assert!(!send_chat(&read, &remote, ctx).headers().contains_key("x-chat-delta-base"));
        read.insert("x-chat-base-fp", HeaderValue::from_str(&crate::jshash::exact_prefix_fingerprint(&other_rows, 80)).unwrap());
        assert!(send_chat(&read, &remote, ctx).headers().contains_key("x-chat-delta-base"));
        other_rows[0].delete("clear");
        other_rows.push(jsobj! { "chatId" => "new", "data" => "concurrent append" });
        remote.set("message", Value::from(other_rows.clone()));
        conflict(&remote, &patch);
        other_rows.pop();
        other_rows[79].set("data", Value::from("another device edited the tail"));
        remote.set("message", Value::from(other_rows));
        conflict(&remote, &patch);
        let mut bad = patch.clone();
        let mut changed = patch.get("message").as_arr().unwrap().clone();
        changed[1].set("data", Value::from("result fingerprint does not match"));
        bad.set("message", Value::from(changed.clone()));
        conflict(&original, &bad);
        changed.swap(0, 1);
        bad.set("message", Value::from(changed));
        conflict(&original, &bad);
    }

    #[test]
    fn transfer_assets_verify_the_destination_and_never_replace_existing_files() {
        use sha2::{Digest, Sha256};

        let folder = Folder(std::env::temp_dir().join(format!("risupost-assets-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = init_state(test_cfg(&folder.0)).unwrap();
            state.kv.set(crate::db::REMOTE_MIGRATION_MARKER, b"done").unwrap();
            let app = build_app(state.clone());
            let token = setup_auth(&app).await;
            let path = "/api/db/transfer-assets";
            let h = [("content-type", "application/octet-stream"), ("x-user-active", "1")];
            let row = |name: &str, value: Option<&[u8]>| {
                let data = value.map(|v| Value::Bin(Bytes::copy_from_slice(v))).unwrap_or(Value::Null);
                Value::from(vec![Value::from(name), data])
            };
            let pack = |rows: Vec<Value>| Bytes::from(risusave::pack(&Value::from(rows)));
            let hash = |v: &[u8]| hex::encode(Sha256::digest(v));
            let key = format!("assets/{}.png", hash(b"new"));
            let old = format!("assets/{}.webp", uuid::Uuid::new_v4());
            let absent = format!("assets/{}.jpg", uuid::Uuid::new_v4());
            state.kv.set(&old, b"unchanged").unwrap();
            let good = pack(vec![row(&key, Some(b"new")), row(&old, Some(b"other")), row(&absent, None)]);
            assert_ne!(req_raw(&app, "POST", path, None, &h, good.clone()).await.0, 200);
            for rows in [
                vec![],
                vec![row(&key, Some(b"wrong digest"))],
                vec![row(&key, Some(b"new")), row("database/database.bin", None)],
                vec![row(&key, Some(b"new")), row(&key, None)],
                vec![row(&key, Some(b"new")), row(&absent, Some(b""))],
                vec![row(&key, Some(b"new")), Value::from("malformed")],
                (0..129).map(|_| row(&format!("assets/{}.png", uuid::Uuid::new_v4()), None)).collect(),
            ] {
                assert_eq!(req_raw(&app, "POST", path, Some(&token), &h, pack(rows)).await.0, 400);
                assert!(state.kv.get(&key).unwrap().is_none());
            }
            for body in [good.clone(), good, pack(vec![row(&key, None), row(&old, None), row(&absent, None)])] {
                let (status, _, bytes) = req_raw(&app, "POST", path, Some(&token), &h, body).await;
                assert_eq!(status, 200);
                let json = serde_json::from_slice::<serde_json::Value>(&bytes).unwrap();
                assert_eq!(json["hashes"], serde_json::json!([hash(b"new"), hash(b"unchanged"), null]));
            }
            assert_eq!(state.kv.get(&old).unwrap().as_deref(), Some(&b"unchanged"[..]));
            assert_eq!(state.kv.get(&key).unwrap().as_deref(), Some(&b"new"[..]));
            assert!(state.kv.get(&absent).unwrap().is_none());
        })
    }

    #[test]
    fn transfer_inlays_verifies_files_and_keeps_existing_owners_and_alternate_extensions() {
        use sha2::{Digest, Sha256};
        let folder =
            Folder(std::env::temp_dir().join(format!("risupost-inlays-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        runtime().unwrap().block_on(async {
            let state = init_state(test_cfg(&folder.0)).unwrap();
            state
                .kv
                .set(crate::db::REMOTE_MIGRATION_MARKER, b"done")
                .unwrap();
            let store = crate::inlays::InlayStore::new(&state.cfg.save_dir());
            let app = build_app(state.clone());
            let token = setup_auth(&app).await;
            let path = "/api/db/transfer-inlays";
            let h = [
                ("content-type", "application/octet-stream"),
                ("x-user-active", "1"),
            ];
            let hash = |v: &[u8]| hex::encode(Sha256::digest(v));
            let pack = |rows: Vec<Value>| Bytes::from(risusave::pack(&Value::from(rows)));
            let row = |id: &str, ext: &str, data: &[u8], who: &str| {
                Value::from(vec![
                    Value::from(id),
                    Value::from(ext),
                    Value::from(who),
                    Value::from("room"),
                    Value::from(hash(data)),
                    Value::Bin(Bytes::copy_from_slice(data)),
                ])
            };
            let first = uuid::Uuid::new_v4().to_string();
            let second = uuid::Uuid::new_v4().to_string();
            let third = uuid::Uuid::new_v4().to_string();
            let a = row(&first, "png", b"one", "person");
            let b = row(&second, "wav", b"two", "other");
            let c = row(&third, "webp", b"three", "p3");
            let body = pack(vec![a.clone(), b.clone()]);
            assert_ne!(
                req_raw(&app, "POST", path, None, &h, body.clone()).await.0,
                200
            );
            for rows in [
                vec![],
                vec![a.clone(), a.clone()],
                vec![a.clone(), Value::Null],
                vec![a.clone(), row("../etc", "png", b"bad", "c")],
                vec![a.clone(), row(&second, "../png", b"bad", "c")],
                vec![a.clone(), row(&second, "html", b"bad", "c")],
                vec![a.clone(), row(&second, "webm", b"", "c")],
                vec![a.clone(), row(&second, "jpg", b"ok", "")],
                vec![
                    a.clone(),
                    Value::from(vec![
                        Value::from(second.clone()),
                        Value::from("png"),
                        Value::Null,
                        Value::Null,
                        Value::from(hash(b"wrong")),
                        Value::Bin(Bytes::from_static(b"image")),
                    ]),
                ],
                (0..129)
                    .map(|_| row(&uuid::Uuid::new_v4().to_string(), "gif", b"a", "c"))
                    .collect(),
            ] {
                assert_eq!(
                    req_raw(&app, "POST", path, Some(&token), &h, pack(rows))
                        .await
                        .0,
                    400
                );
                assert!(store.read(&first).unwrap().is_none());
            }
            for payload in [
                body,
                pack(vec![row(&first, "png", b"one", "different"), b.clone()]),
            ] {
                let (status, _, bytes) =
                    req_raw(&app, "POST", path, Some(&token), &h, payload).await;
                assert_eq!(status, 200, "{:?}", bytes);
                let json = serde_json::from_slice::<serde_json::Value>(&bytes).unwrap();
                assert_eq!(
                    json["hashes"],
                    serde_json::json!([hash(b"one"), hash(b"two")])
                );
                assert_eq!(store.read(&first).unwrap().unwrap().bytes, b"one");
                assert_eq!(store.read_sidecar(&second).unwrap().kind, "audio");
                let key = format!("inlay_meta/{first}");
                let owner: serde_json::Value =
                    serde_json::from_slice(&state.kv.get(&key).unwrap().unwrap()).unwrap();
                assert_eq!(owner["charId"], "person");
                assert_eq!(owner["chatId"], "room");
                assert!(owner["createdAt"].as_i64().unwrap() > 0);
            }
            for conflict in [
                row(&first, "gif", b"one", "p"),
                row(&first, "png", b"changed", "p"),
            ] {
                assert_eq!(
                    req_raw(
                        &app,
                        "POST",
                        path,
                        Some(&token),
                        &h,
                        pack(vec![c.clone(), conflict])
                    )
                    .await
                    .0,
                    409
                );
                assert_eq!(store.read(&first).unwrap().unwrap().bytes, b"one");
                assert!(store.read(&third).unwrap().is_none());
            }
            state.kv.set(&format!("inlay/{third}"), b"legacy").unwrap();
            assert_eq!(
                req_raw(&app, "POST", path, Some(&token), &h, pack(vec![c]))
                    .await
                    .0,
                409
            );
            assert!(store.read(&third).unwrap().is_none());
        })
    }

    #[test]
    fn transfer_batches_check_the_whole_request_and_verify_stored_bodies() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-transfer-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = init_state(test_cfg(&folder.0)).unwrap();
            state.kv.set(crate::db::REMOTE_MIGRATION_MARKER, b"done").unwrap();
            state.db.doc.write(&state.db.doc.prepare(&large_row_doc(false))).unwrap();
            let app = build_app(state.clone());
            let token = setup_auth(&app).await;
            let path = "/api/chat-content/import";
            let verify = "/api/chat-content/verify";
            let h = [("content-type", "application/octet-stream"), ("x-user-active", "1")];
            let row = |id: &str, text: &str| Value::from(vec![Value::from("c0"), make_chat(id, text)]);
            let pack = |rows: Vec<Value>| Bytes::from(risusave::pack(&Value::from(rows)));
            let good = pack(vec![row("new-1", "항구"), row("new-2", "바다 🌊")]);
            assert_ne!(req_raw(&app, "POST", path, None, &h, good.clone()).await.0, 200);
            for rows in [
                vec![],
                vec![row("new-1", "a"), row("new-1", "b")],
                vec![row("new-1", "a"), Value::new_obj()],
                (0..129).map(|i| row(&format!("long-{i}"), "a")).collect(),
            ] {
                assert_eq!(req_raw(&app, "POST", path, Some(&token), &h, pack(rows)).await.0, 400);
            }
            let conflict = pack(vec![row("new-1", "a"), row("c0-0", "must never overwrite")]);
            assert_eq!(req_raw(&app, "POST", path, Some(&token), &h, conflict).await.0, 409);
            // A retry must be idempotent, including a previously lost response.
            for _ in 0..2 {
                let (status, _, reply) = req_raw(&app, "POST", path, Some(&token), &h, good.clone()).await;
                assert_eq!(status, 200);
                assert_eq!(serde_json::from_slice::<serde_json::Value>(&reply).unwrap()["imported"], 2);
            }
            let keys = Bytes::from_static(br#"[["c0","new-2"],["c0","new-1"],["c1","new-2"]]"#);
            let headers = [("content-type", "application/json")];
            assert_ne!(req_raw(&app, "POST", verify, None, &headers, keys.clone()).await.0, 200);
            let (status, _, reply) = req_raw(&app, "POST", verify, Some(&token), &headers, keys).await;
            assert_eq!(status, 200);
            let snapshots = serde_json::from_slice::<serde_json::Value>(&reply).unwrap();
            assert_eq!(snapshots["snapshots"], serde_json::json!([
                crate::jshash::message_fingerprint(&make_chat("new-2", "바다 🌊")),
                crate::jshash::message_fingerprint(&make_chat("new-1", "항구")), null
            ]));
            let (status, _, saved) = req_raw(&app, "GET", "/api/chat-content/c0/0", Some(&token),
                &[("x-chat-id", "new-1")], Bytes::new()).await;
            assert_eq!(status, 200);
            assert!(risusave::decode(&saved, &DecodeOptions::default()).unwrap().deep_eq(&make_chat("new-1", "항구")));
        });
    }

    #[test]
    fn chat_edits_are_negotiated_idempotent_and_survive_reopening_rows() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-chat-edits-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = init_state(test_cfg(&folder.0)).unwrap();
            state.kv.set(crate::db::REMOTE_MIGRATION_MARKER, b"done").unwrap();
            state.db.doc.write(&state.db.doc.prepare(&large_row_doc(false))).unwrap();
            let app = build_app(state.clone());
            let token = setup_auth(&app).await;
            let path = "/api/chat-content/c0/0";
            let (original, patch, edited, headers) = chat_edit_fixture();
            let mut h = vec![("content-type", "application/octet-stream"), ("x-chat-id", "c0-0"), ("x-user-active", "1")];
            let bytes = Bytes::from(risusave::encode_legacy(&original));
            let (status, ack, _) = req_raw(&app, "POST", path, Some(&token), &h, bytes).await;
            assert_eq!(status, 200);
            assert_eq!(ack.get(CHAT_EDIT_VERSION), headers.get(CHAT_EDIT_VERSION));
            state.with_db(|ctx, st| ctx.release_all_caches(st).unwrap()).await;
            let (status, from_get, _) = req_raw(&app, "GET", path, Some(&token), &h, Bytes::new()).await;
            assert_eq!(status, 200);
            assert_eq!(from_get.get(CHAT_EDIT_VERSION), headers.get(CHAT_EDIT_VERSION));
            let body = Bytes::from(risusave::encode_legacy(&patch));
            assert_eq!(req_raw(&app, "PATCH", path, Some(&token), &h, body.clone()).await.0, 400);
            h.extend(headers.iter().map(|(k, v)| (k.as_str(), v.to_str().unwrap())));
            assert_ne!(req_raw(&app, "PATCH", path, None, &h, body.clone()).await.0, 200);
            assert_eq!(req_raw(&app, "POST", path, Some(&token), &h, body.clone()).await.0, 400);
            for _ in 0..2 {
                let (status, ack, _) = req_raw(&app, "PATCH", path, Some(&token), &h, body.clone()).await;
                assert_eq!(status, 200);
                assert_eq!(header_str(&ack, CHAT_EDIT_VERSION), Some(chat_edit_version(&edited).as_str()));
            }
            assert!(state.with_db(|_, st| st.chat_store.is_none()).await);
            let read = [("x-chat-id", "c0-0")];
            let (status, _, got) = req_raw(&app, "GET", path, Some(&token), &read, Bytes::new()).await;
            assert_eq!(status, 200);
            assert!(risusave::decode(&got, &DecodeOptions::default()).unwrap().deep_eq(&edited));
            state.with_db(|ctx, st| ctx.flush_pending(st).unwrap()).await;
            drop(app);
            drop(state);
            let reopened = init_state(test_cfg(&folder.0)).unwrap();
            let app = build_app(reopened);
            let (status, _, got) = req_raw(&app, "GET", path, Some(&token), &read, Bytes::new()).await;
            assert_eq!(status, 200);
            assert!(risusave::decode(&got, &DecodeOptions::default()).unwrap().deep_eq(&edited.normalized()));
            // Retry after a response was lost and the row was normalized on disk.
            assert_eq!(req_raw(&app, "PATCH", path, Some(&token), &h, body).await.0, 200);
        });
        drop(rt);
    }

    #[test]
    fn chat_edits_keep_stub_changes_before_and_after_the_body_write() {
        let rt = runtime().unwrap();
        for (rename_first, clear) in [(true, false), (false, false), (true, true), (false, true)] {
            let folder = Folder(std::env::temp_dir().join(format!("risupost-chat-rename-{}", uuid::Uuid::new_v4())));
            std::fs::create_dir_all(&folder.0).unwrap();
            rt.block_on(async {
                let state = init_state(test_cfg(&folder.0)).unwrap();
                state.kv.set(crate::db::REMOTE_MIGRATION_MARKER, b"done").unwrap();
                state.db.doc.write(&state.db.doc.prepare(&large_row_doc(false))).unwrap();
                let app = build_app(state.clone());
                let token = setup_auth(&app).await;
                let path = "/api/chat-content/c0/0";
                let (mut original, mut patch, mut edited, headers) = chat_edit_fixture();
                if clear {
                    original.set("modules", Value::from(vec![Value::str("old")]));
                    original.set("folderId", Value::Null);
                    if rename_first {
                        patch.set("modules", original.get("modules").clone());
                        patch.set("folderId", Value::Null);
                    }
                }
                let mut h = vec![("content-type", "application/octet-stream"), ("x-chat-id", "c0-0"), ("x-user-active", "1")];
                let bytes = Bytes::from(risusave::encode_legacy(&original));
                assert_eq!(req_raw(&app, "POST", path, Some(&token), &h, bytes).await.0, 200);
                state.with_db(|ctx, st| ctx.release_all_caches(st).unwrap()).await;
                let read = [("x-chat-id", "c0-0")];
                let (_, from_get, _) = req_raw(&app, "GET", path, Some(&token), &read, Bytes::new()).await;
                assert_eq!(from_get.get(CHAT_EDIT_VERSION), headers.get(CHAT_EDIT_VERSION));
                h.extend(headers.iter().map(|(k, v)| (k.as_str(), v.to_str().unwrap())));
                let metadata = jsobj! {
                    "name" => "Renamed", "lastDate" => 1_700_000_001_234.0,
                    "folderId" => "folder", "modules" => vec![Value::str("mod-a")]
                };
                for key in STUB_METADATA {
                    if clear && matches!(key, "modules" | "folderId") { continue; }
                    edited.set(key, metadata.get(key).clone());
                    if !rename_first {
                        patch.set(key, metadata.get(key).clone());
                    }
                }
                let db_hex = hex::encode(DB_BLOB_KEY.as_bytes());
                for rename in [rename_first, !rename_first] {
                    if rename {
                        let expected = state.with_db(|ctx, st| hex(ctx.view_hash(st).unwrap())).await;
                        let mut operations = STUB_METADATA.map(|key| {
                            let path = format!("/characters/0/chats/0/{key}");
                            if clear && matches!(key, "modules" | "folderId") {
                                serde_json::json!({"op": "remove", "path": path})
                            } else {
                                let value = serde_json::from_slice::<serde_json::Value>(&crate::jsjson::to_vec(metadata.get(key))).unwrap();
                                serde_json::json!({"op": "add", "path": path, "value": value})
                            }
                        }).to_vec();
                        operations.push(serde_json::json!({
                            "op": "add", "path": "/characters/0/chatFolders",
                            "value": [{"id": "folder", "name": "Folder"}]
                        }));
                        let body = serde_json::json!({"expectedHash": expected, "patch": operations});
                        let (status, _, resp) = req_raw(&app, "POST", "/api/patch", Some(&token),
                            &[("file-path", &db_hex), ("content-type", "application/json"), ("x-user-active", "1")],
                            Bytes::from(body.to_string())).await;
                        assert_eq!(status, 200, "{}", String::from_utf8_lossy(&resp));
                    } else {
                        let body = Bytes::from(risusave::encode_legacy(&patch));
                        assert_eq!(req_raw(&app, "PATCH", path, Some(&token), &h, body).await.0, 200);
                    }
                    // Other-room rename can be persisted first; in a single
                    // save cycle the body is staged until the DB patch arrives.
                    if rename_first && rename {
                        state.with_db(|ctx, st| ctx.flush_pending(st).unwrap()).await;
                    }
                }
                let (status, _, got) = req_raw(&app, "GET", path, Some(&token), &read, Bytes::new()).await;
                assert_eq!(status, 200);
                let staged = risusave::decode(&got, &DecodeOptions::default()).unwrap();
                for key in STUB_METADATA {
                    assert!(staged.get(key).deep_eq(edited.get(key)), "rename first: {rename_first}, clear: {clear}, staged {key}: {:?}", staged.get(key));
                }
                assert!(staged.normalized().deep_eq(&edited.normalized()), "staged body mismatch");
                state.with_db(|ctx, st| ctx.flush_pending(st).unwrap()).await;
                drop(app);
                drop(state);
                let app = build_app(init_state(test_cfg(&folder.0)).unwrap());
                let (status, _, got) = req_raw(&app, "GET", path, Some(&token), &read, Bytes::new()).await;
                assert_eq!(status, 200);
                let saved = risusave::decode(&got, &DecodeOptions::default()).unwrap();
                for key in STUB_METADATA {
                    assert!(saved.get(key).deep_eq(edited.get(key)), "rename first: {rename_first}, clear: {clear}, wrong {key}: {:?}", saved.get(key));
                }
                assert!(saved.deep_eq(&edited.normalized()), "rename first: {rename_first}, body mismatch");
            });
        }
        drop(rt);
    }

    #[test]
    fn chat_edits_accept_two_independent_cold_storage_restores() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-edit-cold-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = init_state(test_cfg(&folder.0)).unwrap();
            let (mut original, mut patch, _, headers) = chat_edit_fixture();
            let rows = crate::jsjson::to_vec(original.get("message"));
            state.kv.set("coldstorage/fixture", &risusave::gzip(&rows)).unwrap();
            original.set("message", Value::from(vec![jsobj! {"data" => "\u{EF01}COLDSTORAGE\u{EF01}fixture"}]));
            let mut read = original.clone();
            assert!(state.db.restore_cold_chat(&mut read));
            assert!(state.db.restore_cold_chat(&mut original));
            // Make the two restore timestamps differ even on a fast machine.
            read.set("lastDate", Value::Num(1.0));
            assert_eq!(chat_edit_version(&read), chat_edit_version(&original));
            let base = delta_base(&headers).unwrap();
            let edits = ChatEdits::parse(&headers, "c0-0", &patch, &base).unwrap();
            assert!(matches!(edits.apply("c0-0", &original, &mut patch, &base), EditResult::Applied));
        });
        drop(rt);
    }

    #[test]
    fn read_db_and_chat_content_fast_paths_avoid_full_hydration() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-perf-routes-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = tokio::task::spawn_blocking({
                let dir = folder.0.clone();
                move || init_state(test_cfg(&dir))
            })
            .await
            .unwrap()
            .unwrap();
            state.kv.set(crate::db::REMOTE_MIGRATION_MARKER, b"done").unwrap();
            let doc = large_row_doc(false);
            state.db.doc.write(&state.db.doc.prepare(&doc)).unwrap();
            let app = build_app(state.clone());
            let token = setup_auth(&app).await;
            let db_hex = hex::encode(DB_BLOB_KEY.as_bytes());

            // 1. First GET /api/read returns 200 + ETag and enters lazy_rows without chat_store.
            let (st, hdrs, bytes) = req_raw(&app, "GET", "/api/read", Some(&token), &[("file-path", &db_hex)], Bytes::new()).await;
            assert_eq!(st, 200);
            assert!(!bytes.is_empty());
            let etag = hdrs.get("x-db-etag").unwrap().to_str().unwrap().to_string();
            assert!(state.with_db(|_, st| st.chat_store.is_none()).await);

            // 2. Simulate mobile view_bytes trim: conditional GET /api/read returns 304
            //    from cached view_etag without re-encoding view_bytes.
            state.with_db(|ctx, st| ctx.release_derived(st)).await;
            let (st, _, body304) = req_raw(
                &app,
                "GET",
                "/api/read",
                Some(&token),
                &[("file-path", &db_hex), ("if-none-match", &format!("W/\"{etag}\""))],
                Bytes::new(),
            )
            .await;
            assert_eq!(st, 304);
            assert!(body304.is_empty());
            assert!(state.with_db(|ctx, st| ctx.cached_view_bytes(st).is_none()).await);

            // 3. After full cache eviction (e.g. mobile VACUUM), GET /api/chat-content
            //    loads view + lazy_rows and serves the single chat without materializing chat_store.
            state.with_db(|ctx, st| ctx.release_all_caches(st).unwrap()).await;
            let (st, _, chat_bytes) = req_raw(
                &app,
                "GET",
                "/api/chat-content/c2/1",
                Some(&token),
                &[("x-chat-id", "c2-1")],
                Bytes::new(),
            )
            .await;
            assert_eq!(st, 200);
            let decoded = risusave::decode(&chat_bytes, &DecodeOptions::default()).unwrap();
            assert_eq!(decoded.get("message").at(0).get("data").as_str(), Some("hello-2-1"));
            assert!(state.with_db(|_, st| st.chat_store.is_none()).await, "cold chat read must stay lazy");

            // 4. Index-only GET (no x-chat-id), 409 mismatch, and 404 missing stay lazy / fast.
            let (st, _, idx_bytes) = req_raw(&app, "GET", "/api/chat-content/c1/2", Some(&token), &[], Bytes::new()).await;
            assert_eq!(st, 200);
            let decoded = risusave::decode(&idx_bytes, &DecodeOptions::default()).unwrap();
            assert_eq!(decoded.get("id").as_str(), Some("c1-2"));
            assert!(state.with_db(|_, st| st.chat_store.is_none()).await, "index-only GET on lazy view stays lazy");

            // 5. Cold POST /api/chat-content stays lazy without materializing chat_store.
            state.with_db(|ctx, st| ctx.release_all_caches(st).unwrap()).await;
            let updated_chat = make_chat("c0-0", "updated-cold-post");
            let encoded_post = Bytes::from(risusave::encode_legacy(&updated_chat));
            let (st, _, _) = req_raw(
                &app,
                "POST",
                "/api/chat-content/c0/0",
                Some(&token),
                &[
                    ("content-type", "application/octet-stream"),
                    ("x-chat-id", "c0-0"),
                    ("x-user-active", "1"),
                ],
                encoded_post,
            )
            .await;
            assert_eq!(st, 200);
            assert!(state.with_db(|_, st| st.chat_store.is_none()).await, "cold chat POST must stay lazy");

            // Reading back immediately returns the staged write.
            let (st, _, got_bytes) = req_raw(&app, "GET", "/api/chat-content/c0/0", Some(&token), &[("x-chat-id", "c0-0")], Bytes::new()).await;
            assert_eq!(st, 200);
            let got = risusave::decode(&got_bytes, &DecodeOptions::default()).unwrap();
            assert_eq!(got.get("message").at(0).get("data").as_str(), Some("updated-cold-post"));
        });
        drop(rt);
    }

    #[test]
    fn direct_row_chat_read_works_when_lazy_rows_is_disabled_by_inline_chat() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-perf-direct-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = tokio::task::spawn_blocking({
                let dir = folder.0.clone();
                move || init_state(test_cfg(&dir))
            })
            .await
            .unwrap()
            .unwrap();
            state.kv.set(crate::db::REMOTE_MIGRATION_MARKER, b"done").unwrap();
            let doc = large_row_doc(true); // includes a 70-key inline chat so lazy_rows is None
            state.db.doc.write(&state.db.doc.prepare(&doc)).unwrap();
            let app = build_app(state.clone());
            let token = setup_auth(&app).await;

            // Load view only (without spawning warm_chat_store) to verify direct PK row read.
            state.with_db(|ctx, st| assert!(ctx.load_cache_if_missing(st, false).unwrap())).await;
            assert!(state.with_db(|ctx, st| ctx.can_direct_read_chat_row(st)).await);

            let (st, _, bytes) = req_raw(
                &app,
                "GET",
                "/api/chat-content/c3/2",
                Some(&token),
                &[("x-chat-id", "c3-2")],
                Bytes::new(),
            )
            .await;
            assert_eq!(st, 200);
            let got = risusave::decode(&bytes, &DecodeOptions::default()).unwrap();
            assert_eq!(got.get("message").at(0).get("data").as_str(), Some("hello-3-2"));
            assert!(state.with_db(|_, st| st.chat_store.is_none()).await, "direct split-row read avoids full hydration");

            // 409 mismatch & 404 missing on row store work cleanly.
            let (st, _, _) = req_raw(
                &app,
                "GET",
                "/api/chat-content/c3/0",
                Some(&token),
                &[("x-chat-id", "wrong-id")],
                Bytes::new(),
            )
            .await;
            assert_eq!(st, 409);

            let (st, _, _) = req_raw(
                &app,
                "GET",
                "/api/chat-content/c3/99",
                Some(&token),
                &[("x-chat-id", "missing-id")],
                Bytes::new(),
            )
            .await;
            assert_eq!(st, 404);
        });
        drop(rt);
    }

    #[test]
    fn read_db_encode_and_concurrent_ensure_chat_store_do_not_deadlock() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-warm-deadlock-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = tokio::task::spawn_blocking({
                let dir = folder.0.clone();
                move || init_state(test_cfg(&dir))
            })
            .await
            .unwrap()
            .unwrap();
            state.kv.set(crate::db::REMOTE_MIGRATION_MARKER, b"done").unwrap();
            // Inline wide chat disables lazy_rows so claim_warm returns Some((raw, filler));
            // add ~3 MiB of non-chat view payload so ReadPlan::Encode spends real time in spawn_blocking.
            let mut doc = large_row_doc(true);
            doc.set("bigSetting", Value::from("x".repeat(3 * 1024 * 1024)));
            state.db.doc.write(&state.db.doc.prepare(&doc)).unwrap();
            let app = build_app(state.clone());
            let token = setup_auth(&app).await;
            let db_hex = hex::encode(DB_BLOB_KEY.as_bytes());

            for delay_ms in [1u64, 3, 6] {
                state.with_db(|ctx, st| ctx.release_all_caches(st).unwrap()).await;
                let app1 = app.clone();
                let tok1 = token.clone();
                let hex1 = db_hex.clone();
                let read_task = tokio::spawn(async move {
                    req_raw(&app1, "GET", "/api/read", Some(&tok1), &[("file-path", &hex1)], Bytes::new()).await
                });
                let st2 = state.clone();
                let ensure_task = tokio::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                    st2.with_db(|ctx, st| ctx.ensure_chat_store(st)).await
                });

                let (read_res, ensure_res) = tokio::time::timeout(Duration::from_secs(5), async {
                    tokio::join!(read_task, ensure_task)
                })
                .await
                .expect("read_db + ensure_chat_store deadlocked");
                let (status, _, body) = read_res.unwrap();
                assert_eq!(status, 200);
                assert!(!body.is_empty());
                ensure_res.unwrap().unwrap();
                assert!(state.with_db(|_, st| st.chat_store.is_some()).await);
            }

            // Cancellation safety: aborting read_db mid-encode must never wedge ensure_chat_store.
            state.with_db(|ctx, st| ctx.release_all_caches(st).unwrap()).await;
            let app1 = app.clone();
            let tok1 = token.clone();
            let hex1 = db_hex.clone();
            let read_task = tokio::spawn(async move {
                req_raw(&app1, "GET", "/api/read", Some(&tok1), &[("file-path", &hex1)], Bytes::new()).await
            });
            tokio::time::sleep(Duration::from_millis(2)).await;
            read_task.abort();
            let _ = read_task.await;
            let ensure_res = tokio::time::timeout(
                Duration::from_secs(5),
                state.with_db(|ctx, st| ctx.ensure_chat_store(st)),
            )
            .await
            .expect("ensure_chat_store deadlocked after aborted read_db");
            ensure_res.unwrap();
            assert!(state.with_db(|_, st| st.chat_store.is_some()).await);
        });
        drop(rt);
    }

    #[test]
    fn dirty_patch_deleting_or_replacing_chat_does_not_serve_stale_disk_row() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-dirty-patch-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = tokio::task::spawn_blocking({
                let dir = folder.0.clone();
                move || init_state(test_cfg(&dir))
            })
            .await
            .unwrap()
            .unwrap();
            state.kv.set(crate::db::REMOTE_MIGRATION_MARKER, b"done").unwrap();
            let doc = large_row_doc(true); // lazy_rows is None -> direct row read path
            state.db.doc.write(&state.db.doc.prepare(&doc)).unwrap();
            let app = build_app(state.clone());
            let token = setup_auth(&app).await;
            let db_hex = hex::encode(DB_BLOB_KEY.as_bytes());

            // Load view only and verify direct read is initially eligible.
            let expected_hash = state
                .with_db(|ctx, st| {
                    assert!(ctx.load_cache_if_missing(st, false).unwrap());
                    assert!(ctx.can_direct_read_chat_row(st));
                    hex(ctx.view_hash(st).unwrap())
                })
                .await;

            // Dirty PATCH: delete c3-2 and replace c3-1 with a new full chat body.
            let replacement = serde_json::json!({
                "id": "c3-1",
                "name": "Replaced c3-1",
                "message": [{"role": "user", "data": "replaced-by-patch", "chatId": "m-rep-0", "time": 10.0}],
                "note": "",
                "localLore": [],
                "lastDate": 1_700_000_000_123.0
            });
            let patch_body = serde_json::json!({
                "expectedHash": expected_hash,
                "patch": [
                    {"op": "remove", "path": "/characters/3/chats/2"},
                    {"op": "replace", "path": "/characters/3/chats/1", "value": replacement}
                ]
            });
            let (st, _, resp_bytes) = req_raw(
                &app,
                "POST",
                "/api/patch",
                Some(&token),
                &[
                    ("file-path", &db_hex),
                    ("content-type", "application/json"),
                    ("x-user-active", "1"),
                ],
                Bytes::from(patch_body.to_string()),
            )
            .await;
            assert_eq!(st, 200, "patch failed: {}", String::from_utf8_lossy(&resp_bytes));

            // Before the debounced persist runs, direct row reads MUST be disabled.
            assert!(
                !state.with_db(|ctx, st| ctx.can_direct_read_chat_row(st)).await,
                "dirty PATCH must disable can_direct_read_chat_row"
            );

            // Deleted chat c3-2 must NOT return stale on-disk body.
            let (st_del, _, _) = req_raw(
                &app,
                "GET",
                "/api/chat-content/c3/2",
                Some(&token),
                &[("x-chat-id", "c3-2")],
                Bytes::new(),
            )
            .await;
            assert_eq!(st_del, 404, "deleted chat must not serve stale on-disk row");

            // Replaced chat c3-1 must return the new body, not stale disk "hello-3-1".
            let (st_rep, _, rep_bytes) = req_raw(
                &app,
                "GET",
                "/api/chat-content/c3/1",
                Some(&token),
                &[("x-chat-id", "c3-1")],
                Bytes::new(),
            )
            .await;
            assert_eq!(st_rep, 200);
            let got = risusave::decode(&rep_bytes, &DecodeOptions::default()).unwrap();
            assert_eq!(got.get("message").at(0).get("data").as_str(), Some("replaced-by-patch"));
        });
        drop(rt);
    }

    #[test]
    fn empty_rows_doc_retained_unlisted_post_survives_release_all_caches_on_chat_content_get() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-empty-retained-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let rt = runtime().unwrap();
        rt.block_on(async {
            let state = tokio::task::spawn_blocking({
                let dir = folder.0.clone();
                move || init_state(test_cfg(&dir))
            })
            .await
            .unwrap()
            .unwrap();
            state.kv.set(crate::db::REMOTE_MIGRATION_MARKER, b"done").unwrap();
            // Empty Rows document (no doc/root written yet).
            assert_eq!(state.db.doc.size().unwrap(), None);
            let app = build_app(state.clone());
            let token = setup_auth(&app).await;

            // POST an unlisted chat on the empty Rows store.
            let posted = make_chat("unlisted-empty-0", "kept-across-eviction");
            let encoded = Bytes::from(risusave::encode_legacy(&posted));
            let (st, _, _) = req_raw(
                &app,
                "POST",
                "/api/chat-content/c0/0",
                Some(&token),
                &[
                    ("content-type", "application/octet-stream"),
                    ("x-chat-id", "unlisted-empty-0"),
                    ("x-user-active", "1"),
                ],
                encoded,
            )
            .await;
            assert_eq!(st, 200);

            // Evict caches (moves unlisted_posts into retained_chats, drops chat_store).
            state.with_db(|ctx, st| ctx.release_all_caches(st).unwrap()).await;
            assert!(state.with_db(|_, st| st.chat_store.is_none() && st.cache.is_none()).await);

            // GET must restore retained_chats and return 200, not early 404.
            let (st, _, body) = req_raw(
                &app,
                "GET",
                "/api/chat-content/c0/0",
                Some(&token),
                &[("x-chat-id", "unlisted-empty-0")],
                Bytes::new(),
            )
            .await;
            assert_eq!(st, 200, "retained unlisted post on empty Rows doc must not 404");
            let got = risusave::decode(&body, &DecodeOptions::default()).unwrap();
            assert_eq!(got.get("message").at(0).get("data").as_str(), Some("kept-across-eviction"));

            // Non-existent chat on the still-empty Rows doc still returns 404.
            let (st_missing, _, _) = req_raw(
                &app,
                "GET",
                "/api/chat-content/c0/1",
                Some(&token),
                &[("x-chat-id", "no-such-chat")],
                Bytes::new(),
            )
            .await;
            assert_eq!(st_missing, 404);
        });
        drop(rt);
    }
}
