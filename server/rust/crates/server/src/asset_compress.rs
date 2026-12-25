//! Asset WebP batch compressor & orphan cleaner (v1.4.0).
//!
//! Scans `assets/` in SQLite KV, re-encodes compressible PNG/JPEG assets to WebP
//! using `thumbs::reencode_webp`, rewrites all DB and manifest references atomically
//! after taking a safety snapshot, and optionally purges unreferenced orphan assets.

use crate::backup;
use crate::body::{self, JsBody};
use crate::express::{self, Resp};
use crate::kv::{raw, Kv};
use crate::state::{ActiveOpts, AppState};
use crate::thumbs;
use crate::value::Value;
use axum::extract::{Request, State};
use axum::routing::{get, post};
use axum::Router;
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

const MIN_COMPRESS_BYTES: usize = 4 * 1024;
const COMPRESSIBLE_EXTS: [&str; 3] = ["png", "jpg", "jpeg"];

static RUNNING: AtomicBool = AtomicBool::new(false);

struct RunningGuard;
impl Drop for RunningGuard {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/assets/compress/preview", get(preview))
        .route("/api/assets/compress/run", post(run))
}

fn asset_ext(name: &str) -> Option<&str> {
    let dot = name.rfind('.')?;
    let ext = &name[dot + 1..];
    if ext.is_empty() || ext.contains('/') {
        return None;
    }
    Some(ext)
}

fn is_compressible_asset_name(name: &str) -> bool {
    asset_ext(name)
        .map(|e| COMPRESSIBLE_EXTS.iter().any(|x| x.eq_ignore_ascii_case(e)))
        .unwrap_or(false)
}

fn webp_replacement_name(old_base: &str, occupied: &HashSet<String>) -> String {
    let stem = match old_base.rfind('.') {
        Some(i) if i > 0 => &old_base[..i],
        _ => old_base,
    };
    let candidate = format!("{stem}.webp");
    if !occupied.contains(&candidate) {
        return candidate;
    }
    for n in 1..100_000u32 {
        let alt = format!("{stem}_{n}.webp");
        if !occupied.contains(&alt) {
            return alt;
        }
    }
    format!("{stem}_{}.webp", crate::auth::now_ms())
}

/// Collect asset basenames referenced by `asset_manifests/` so orphan cleanup
/// never drops paginated assets (these manifests ARE rewritten in Step 3).
fn manifest_protected_assets(kv: &crate::kv::Kv) -> HashSet<String> {
    let mut keep = HashSet::new();
    for k in kv.list(Some("asset_manifests/")).unwrap_or_default() {
        if let Ok(Some(bytes)) = kv.get(&k) {
            let text = String::from_utf8_lossy(&bytes);
            for r in backup::asset_refs_in_text(&text) {
                if let Some(b) = r.rsplit(['/', '\\']).next() {
                    if !b.is_empty() {
                        keep.insert(b.to_string());
                    }
                }
            }
            if let Ok(v) = crate::jsjson::parse(&bytes) {
                collect_manifest_asset_names(&v, &mut keep);
            }
        }
    }
    keep
}

/// Collect asset basenames referenced by deactivated/archived characters (`archive/*`
/// and `archive-meta/*`). Archived payloads are NOT rewritten during WebP compression,
/// so these assets must be excluded from both orphan deletion and WebP rename/deletion.
fn archived_protected_assets(kv: &crate::kv::Kv) -> HashSet<String> {
    let mut keep = HashSet::new();
    for k in kv.list(Some(crate::archive::PREFIX)).unwrap_or_default() {
        if let Some((cha, at)) = crate::archive::parse_row_key(&k, crate::archive::PREFIX) {
            if let Ok(Some((payload, _))) = crate::archive::decode_payload(kv, &cha, at) {
                collect_manifest_asset_names(&payload, &mut keep);
                if payload.get("character").is_obj() {
                    let mut synth = crate::value::Obj::new();
                    synth.insert("characters", Value::from(vec![payload.get("character").clone()]));
                    keep.extend(backup::uncleanable_set(&Value::from(synth), true));
                }
                continue;
            }
        }
        if let Ok(Some(bytes)) = kv.get(&k) {
            let text = String::from_utf8_lossy(&bytes);
            for r in backup::asset_refs_in_text(&text) {
                if let Some(b) = r.rsplit(['/', '\\']).next() {
                    if !b.is_empty() {
                        keep.insert(b.to_string());
                    }
                }
            }
        }
    }
    for k in kv.list(Some(crate::archive::META_PREFIX)).unwrap_or_default() {
        if let Ok(Some(bytes)) = kv.get(&k) {
            if let Ok(v) = crate::jsjson::parse(&bytes) {
                collect_manifest_asset_names(&v, &mut keep);
            }
        }
    }
    keep
}

fn collect_manifest_asset_names(v: &Value, out: &mut HashSet<String>) {
    match v {
        Value::Str(s) => {
            let s_str = s.as_str();
            if s_str.contains('.') && !s_str.contains('\n') && s_str.len() < 260 {
                if let Some(b) = s_str.rsplit(['/', '\\']).next() {
                    if !b.is_empty() {
                        out.insert(b.to_string());
                    }
                }
            }
        }
        Value::Arr(a) => {
            for item in a.iter() {
                collect_manifest_asset_names(item, out);
            }
        }
        Value::Obj(o) => {
            for (_, val) in o.iter() {
                collect_manifest_asset_names(val, out);
            }
        }
        _ => {}
    }
}

/// Rewrite a single asset reference string using `renames` (old basename -> new basename),
/// preserving any `assets/` or `assets\` prefix.
pub fn rewrite_asset_ref(input: &str, renames: &HashMap<String, String>) -> Option<String> {
    if let Some(new_base) = renames.get(input) {
        return Some(new_base.clone());
    }
    if let Some(pos) = input.rfind(['/', '\\']) {
        let base = &input[pos + 1..];
        if let Some(new_base) = renames.get(base) {
            return Some(format!("{}{}", &input[..=pos], new_base));
        }
    }
    None
}

fn rewrite_field(v: &mut Value, renames: &HashMap<String, String>) -> bool {
    if let Value::Str(s) = v {
        if let Some(next) = rewrite_asset_ref(s.as_str(), renames) {
            *v = Value::from(next);
            return true;
        }
    }
    false
}

fn rewrite_tuple_list(v: &mut Value, renames: &HashMap<String, String>) -> bool {
    let Some(arr) = v.arr_mut() else { return false };
    let mut changed = false;
    for item in arr.iter_mut() {
        if let Some(tuple) = item.arr_mut() {
            if tuple.len() >= 2 && rewrite_field(&mut tuple[1], renames) {
                changed = true;
                if tuple.len() >= 3 {
                    if let Value::Str(ext) = &tuple[2] {
                        if COMPRESSIBLE_EXTS.iter().any(|x| x.eq_ignore_ascii_case(ext.as_str())) {
                            tuple[2] = Value::from("webp");
                        }
                    }
                }
            }
        }
    }
    changed
}

/// Rewrite every asset reference inside `db` according to `renames` (old basename -> new basename).
pub fn rewrite_db_asset_refs(db: &mut Value, renames: &HashMap<String, String>) -> bool {
    if renames.is_empty() {
        return false;
    }
    let mut changed = false;
    if let Some(root) = db.obj_mut() {
        for k in ["customBackground", "userIcon"] {
            if let Some(v) = root.get_mut(k) {
                changed |= rewrite_field(v, renames);
            }
        }
        if let Some(nai) = root.get_mut("NAIImgConfig").and_then(|v| v.obj_mut()) {
            for k in ["character_image", "image"] {
                if let Some(v) = nai.get_mut(k) {
                    changed |= rewrite_field(v, renames);
                }
            }
        }
        if let Some(ws) = root.get_mut("wavespeedImage").and_then(|v| v.obj_mut()) {
            if let Some(v) = ws.get_mut("reference_image") {
                changed |= rewrite_field(v, renames);
            }
        }
        if let Some(chars) = root.get_mut("characters").and_then(|v| v.arr_mut()) {
            for c in chars.iter_mut() {
                if let Some(co) = c.obj_mut() {
                    if let Some(v) = co.get_mut("image") {
                        changed |= rewrite_field(v, renames);
                    }
                    if let Some(v) = co.get_mut("emotionImages") {
                        changed |= rewrite_tuple_list(v, renames);
                    }
                    if let Some(v) = co.get_mut("additionalAssets") {
                        changed |= rewrite_tuple_list(v, renames);
                    }
                    if let Some(cc) = co.get_mut("ccAssets").and_then(|v| v.arr_mut()) {
                        for a in cc.iter_mut() {
                            if let Some(ao) = a.obj_mut() {
                                if let Some(u) = ao.get_mut("uri") {
                                    if rewrite_field(u, renames) {
                                        changed = true;
                                        if let Some(ext) = ao.get_mut("ext") {
                                            *ext = Value::from("webp");
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        if let Some(mods) = root.get_mut("modules").and_then(|v| v.arr_mut()) {
            for m in mods.iter_mut() {
                if let Some(mo) = m.obj_mut() {
                    if let Some(v) = mo.get_mut("assets") {
                        changed |= rewrite_tuple_list(v, renames);
                    }
                    if let Some(v) = mo.get_mut("icon") {
                        changed |= rewrite_field(v, renames);
                    }
                }
            }
        }
        if let Some(personas) = root.get_mut("personas").and_then(|v| v.arr_mut()) {
            for p in personas.iter_mut() {
                if let Some(po) = p.obj_mut() {
                    for k in ["icon", "image"] {
                        if let Some(v) = po.get_mut(k) {
                            changed |= rewrite_field(v, renames);
                        }
                    }
                    if let Some(em) = po.get_mut("embeddedModule").and_then(|v| v.obj_mut()) {
                        if let Some(v) = em.get_mut("assets") {
                            changed |= rewrite_tuple_list(v, renames);
                        }
                        if let Some(v) = em.get_mut("icon") {
                            changed |= rewrite_field(v, renames);
                        }
                    }
                }
            }
        }
        if let Some(order) = root.get_mut("characterOrder").and_then(|v| v.arr_mut()) {
            for it in order.iter_mut() {
                if let Some(io) = it.obj_mut() {
                    for k in ["imgFile", "img"] {
                        if let Some(v) = io.get_mut(k) {
                            changed |= rewrite_field(v, renames);
                        }
                    }
                }
            }
        }
        if let Some(themes) = root.get_mut("themePresets").and_then(|v| v.arr_mut()) {
            for t in themes.iter_mut() {
                if let Some(to) = t.obj_mut() {
                    if let Some(v) = to.get_mut("customBackground") {
                        changed |= rewrite_field(v, renames);
                    }
                }
            }
        }
        if let Some(presets) = root.get_mut("botPresets").and_then(|v| v.arr_mut()) {
            for p in presets.iter_mut() {
                if let Some(po) = p.obj_mut() {
                    if let Some(v) = po.get_mut("image") {
                        changed |= rewrite_field(v, renames);
                    }
                }
            }
        }
        if let Some(archived) = root.get_mut("nodeOnlyArchivedCharacters").and_then(|v| v.arr_mut()) {
            for a in archived.iter_mut() {
                if let Some(ao) = a.obj_mut() {
                    if let Some(v) = ao.get_mut("image") {
                        changed |= rewrite_field(v, renames);
                    }
                }
            }
        }
        if let Some(ps) = root.get_mut("pluginCustomStorage").and_then(|v| v.obj_mut()) {
            for (_, v) in ps.iter_mut() {
                changed |= rewrite_plugin_storage_value(v, renames);
            }
        }
    }
    changed
}

fn rewrite_plugin_storage_value(v: &mut Value, renames: &HashMap<String, String>) -> bool {
    match v {
        Value::Str(s) => {
            if let Some(next) = rewrite_asset_ref(s.as_str(), renames) {
                *v = Value::from(next);
                return true;
            }
            let mut text = s.to_string();
            let mut local = false;
            for (old_b, new_b) in renames {
                if text.contains(old_b.as_str()) {
                    let replaced = text
                        .replace(&format!("assets/{old_b}"), &format!("assets/{new_b}"))
                        .replace(&format!("assets\\{old_b}"), &format!("assets\\{new_b}"));
                    if replaced != text {
                        text = replaced;
                        local = true;
                    }
                }
            }
            if local {
                *v = Value::from(text);
            }
            local
        }
        Value::Arr(a) => {
            let mut ch = false;
            for item in Arc::make_mut(a).iter_mut() {
                ch |= rewrite_plugin_storage_value(item, renames);
            }
            ch
        }
        Value::Obj(o) => {
            let mut ch = false;
            for (_, item) in Arc::make_mut(o).iter_mut() {
                ch |= rewrite_plugin_storage_value(item, renames);
            }
            ch
        }
        _ => false,
    }
}

fn plugin_storage_protected_assets(kv: &Kv) -> HashSet<String> {
    let mut keep = HashSet::new();
    let Ok(rows) = kv.tx(|c| crate::plugin_storage::entries_raw(c)) else {
        return keep;
    };
    for (_, text) in rows {
        for r in backup::asset_refs_in_text(&text) {
            let s = r.replace('\\', "/");
            if let Some(b) = s.rsplit('/').next().filter(|b| !b.is_empty()) {
                keep.insert(b.to_string());
            }
        }
    }
    keep
}

fn rewrite_manifest_value(v: &mut Value, renames: &HashMap<String, String>) -> bool {
    match v {
        Value::Str(s) => {
            if let Some(next) = rewrite_asset_ref(s.as_str(), renames) {
                *v = Value::from(next);
                return true;
            }
            false
        }
        Value::Arr(a) => {
            let mut ch = false;
            for item in std::sync::Arc::make_mut(a).iter_mut() {
                ch |= rewrite_manifest_value(item, renames);
            }
            ch
        }
        Value::Obj(o) => {
            let mut ch = false;
            for (_, val) in std::sync::Arc::make_mut(o).iter_mut() {
                ch |= rewrite_manifest_value(val, renames);
            }
            ch
        }
        _ => false,
    }
}

#[cfg(feature = "images")]
fn encode_webp_resized(src: &[u8], quality: f32, max_dim: Option<u32>) -> Result<Vec<u8>, String> {
    use image::{DynamicImage, ImageDecoder, ImageReader};
    use std::io::Cursor;
    let Some(limit) = max_dim.filter(|&d| d >= 64) else {
        return thumbs::reencode_webp(src, quality);
    };
    let reader = ImageReader::new(Cursor::new(src))
        .with_guessed_format()
        .map_err(|e| e.to_string())?;
    let mut dec = reader.into_decoder().map_err(|e| e.to_string())?;
    let orientation = dec.orientation().unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut img = DynamicImage::from_decoder(dec).map_err(|e| e.to_string())?;
    img.apply_orientation(orientation);
    let (w, h) = (img.width(), img.height());
    let resized = if w > limit || h > limit {
        img.resize(limit, limit, image::imageops::FilterType::Lanczos3)
    } else {
        img
    };
    let (rw, rh) = (resized.width(), resized.height());
    if rw == 0 || rh == 0 || rw > 16383 || rh > 16383 {
        return Err("image too large for WebP".into());
    }
    let q = quality.clamp(1.0, 100.0);
    if resized.color().has_alpha() {
        let rgba = resized.to_rgba8();
        webp::Encoder::from_rgba(rgba.as_raw(), rw, rh)
            .encode_simple(false, q)
            .map_err(|e| format!("webp encode: {e:?}"))
            .map(|m| m.to_vec())
    } else {
        let rgb = resized.to_rgb8();
        webp::Encoder::from_rgb(rgb.as_raw(), rw, rh)
            .encode_simple(false, q)
            .map_err(|e| format!("webp encode: {e:?}"))
            .map(|m| m.to_vec())
    }
}

#[cfg(not(feature = "images"))]
fn encode_webp_resized(_src: &[u8], _quality: f32, _max_dim: Option<u32>) -> Result<Vec<u8>, String> {
    Err("image support not built".into())
}

async fn preview(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let result = s
        .with_db(|ctx, st| -> Result<serde_json::Value, String> {
            let _ = ctx.flush_pending(st);
            let db = ctx.decode_stored(st, false).map_err(|e| e.message)?.unwrap_or_else(Value::new_obj);
            let mut keep = backup::uncleanable_set(&db, true);
            let archived_protected = archived_protected_assets(&ctx.kv);
            keep.extend(manifest_protected_assets(&ctx.kv));
            keep.extend(plugin_storage_protected_assets(&ctx.kv));
            keep.extend(archived_protected.iter().cloned());
            let rows = ctx.kv.list_with_sizes("assets/").map_err(|e| e.to_string())?;
            let mut total_count = 0u64;
            let mut total_bytes = 0u64;
            let mut compressible_count = 0u64;
            let mut compressible_bytes = 0u64;
            let mut webp_count = 0u64;
            let mut webp_bytes = 0u64;
            let mut orphan_count = 0u64;
            let mut orphan_bytes = 0u64;
            for (k, sz) in rows {
                let sz_u = sz.max(0) as u64;
                total_count += 1;
                total_bytes += sz_u;
                let base = k.strip_prefix("assets/").unwrap_or(&k);
                if !keep.contains(base) {
                    orphan_count += 1;
                    orphan_bytes += sz_u;
                }
                if asset_ext(base).map(|e| e.eq_ignore_ascii_case("webp")).unwrap_or(false) {
                    webp_count += 1;
                    webp_bytes += sz_u;
                } else if !archived_protected.contains(base) && is_compressible_asset_name(base) && sz_u >= MIN_COMPRESS_BYTES as u64 {
                    compressible_count += 1;
                    compressible_bytes += sz_u;
                }
            }
            // Conservative estimate: ~65% size reduction for PNG/JPEG -> WebP q85
            let estimated_savings = (compressible_bytes as f64 * 0.65) as u64;
            Ok(json!({
                "totalFiles": total_count,
                "totalCount": total_count,
                "totalBytes": total_bytes,
                "candidateCount": compressible_count,
                "compressibleCount": compressible_count,
                "candidateBytes": compressible_bytes,
                "compressibleBytes": compressible_bytes,
                "webpCount": webp_count,
                "webpBytes": webp_bytes,
                "orphanCount": orphan_count,
                "orphanBytes": orphan_bytes,
                "estimatedSavedBytes": estimated_savings,
                "estimatedSavingsBytes": estimated_savings,
                "running": RUNNING.load(Ordering::SeqCst),
            }))
        })
        .await;
    match result {
        Ok(v) => express::json(200, &v),
        Err(e) => express::error(500, e),
    }
}

async fn run(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _write_guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let (parts, raw_body) = req.into_parts();
    let body = match body::parse_js(&parts.headers, raw_body).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::new_obj(),
        Err(r) => return r,
    };
    if RUNNING.swap(true, Ordering::SeqCst) {
        return express::error(409, "Asset compression is already running");
    }
    let _running = RunningGuard;
    let quality = body.get("quality").as_f64().unwrap_or(85.0).clamp(40.0, 100.0) as f32;
    let max_dim = body.get("maxDimension").as_f64().filter(|&n| n >= 256.0 && n <= 8192.0).map(|n| n as u32);
    let delete_orphans = body.get("deleteOrphans").truthy();

    // Step 1: Collect candidate keys & optional orphan list under DB lock + safety snapshot.
    let prep = s
        .with_db(move |ctx, st| -> Result<(Vec<(String, String)>, Vec<String>, HashSet<String>), String> {
            let _ = ctx.flush_pending(st);
            ctx.create_backup(st, true);
            let db = ctx.decode_stored(st, false).map_err(|e| e.message)?.unwrap_or_else(Value::new_obj);
            let mut keep = backup::uncleanable_set(&db, true);
            let archived_protected = archived_protected_assets(&ctx.kv);
            keep.extend(manifest_protected_assets(&ctx.kv));
            keep.extend(plugin_storage_protected_assets(&ctx.kv));
            keep.extend(archived_protected.iter().cloned());
            let rows = ctx.kv.list_with_sizes("assets/").map_err(|e| e.to_string())?;
            let mut occupied: HashSet<String> = rows
                .iter()
                .map(|(k, _)| k.strip_prefix("assets/").unwrap_or(k).to_string())
                .collect();
            let mut orphans = Vec::new();
            let mut targets = Vec::new();
            for (k, sz) in rows {
                let base = k.strip_prefix("assets/").unwrap_or(&k).to_string();
                if delete_orphans && !keep.contains(&base) {
                    orphans.push(k);
                    continue;
                }
                if !archived_protected.contains(&base) && is_compressible_asset_name(&base) && (sz as usize) >= MIN_COMPRESS_BYTES {
                    let next_base = webp_replacement_name(&base, &occupied);
                    occupied.insert(next_base.clone());
                    targets.push((base, next_base));
                }
            }
            Ok((targets, orphans, keep))
        })
        .await;

    let (targets, orphans, _keep) = match prep {
        Ok(v) => v,
        Err(e) => return express::error(500, e),
    };

    // Step 2: Re-encode assets one-by-one on blocking pool without holding the DB mutex.
    let kv = Arc::clone(&s.kv);
    let encoded_res = tokio::task::spawn_blocking(move || {
        let mut renames: HashMap<String, String> = HashMap::new();
        let mut converted = 0u64;
        let mut skipped = 0u64;
        let mut errors = 0u64;
        let mut bytes_before = 0u64;
        let mut bytes_after = 0u64;
        let th = kv.threshold();
        let mut pending_writes: Vec<(String, Vec<u8>, String, String, u64)> = Vec::new();
        let mut pending_bytes = 0usize;
        let mut since_checkpoint = 0usize;
        let flush_batch = |batch: &mut Vec<(String, Vec<u8>, String, String, u64)>,
                           renames: &mut HashMap<String, String>,
                           converted: &mut u64,
                           errors: &mut u64,
                           bytes_before: &mut u64,
                           bytes_after: &mut u64,
                           since_checkpoint: &mut usize| {
            if batch.is_empty() {
                return;
            }
            let items = std::mem::take(batch);
            let mut batch_bytes = 0usize;
            let res = kv.tx(|c| {
                for (new_key, webp, _, _, _) in &items {
                    raw::set(c, new_key, webp, th)?;
                }
                Ok(())
            });
            if res.is_ok() {
                for (_, webp, old_base, new_base, orig_len) in items {
                    batch_bytes += webp.len();
                    *bytes_before += orig_len;
                    *bytes_after += webp.len() as u64;
                    *converted += 1;
                    renames.insert(old_base, new_base);
                }
                *since_checkpoint += batch_bytes;
                if *since_checkpoint >= 16 * 1024 * 1024 {
                    *since_checkpoint = 0;
                    let _ = kv.checkpoint("PASSIVE");
                }
            } else {
                *errors += items.len() as u64;
            }
        };
        for (old_base, new_base) in targets {
            let old_key = format!("assets/{old_base}");
            let Ok(Some(orig)) = kv.get(&old_key) else {
                skipped += 1;
                continue;
            };
            let orig_len = orig.len() as u64;
            match encode_webp_resized(&orig, quality, max_dim) {
                Ok(webp) if (webp.len() as u64) < orig_len => {
                    pending_bytes += webp.len();
                    pending_writes.push((format!("assets/{new_base}"), webp, old_base, new_base, orig_len));
                    if pending_writes.len() >= 20 || pending_bytes >= 8 * 1024 * 1024 {
                        pending_bytes = 0;
                        flush_batch(&mut pending_writes, &mut renames, &mut converted, &mut errors, &mut bytes_before, &mut bytes_after, &mut since_checkpoint);
                    }
                }
                Ok(_) => {
                    skipped += 1;
                }
                Err(_) => {
                    errors += 1;
                }
            }
        }
        flush_batch(&mut pending_writes, &mut renames, &mut converted, &mut errors, &mut bytes_before, &mut bytes_after, &mut since_checkpoint);
        (renames, converted, skipped, errors, bytes_before, bytes_after)
    })
    .await;

    let (renames, converted, skipped, errors, bytes_before, bytes_after) = match encoded_res {
        Ok(v) => v,
        Err(e) => return express::error(500, e.to_string()),
    };

    // Step 3: Atomically rewrite DB + asset manifests, delete replaced old keys and orphans.
    let commit = s
        .with_db(move |ctx, st| -> Result<(u64, u64), String> {
            let mut orphans_removed = 0u64;
            let mut orphan_freed = 0u64;
            if !renames.is_empty() {
                let _ = ctx.flush_pending(st);
                let Some(mut db) = ctx.decode_stored(st, false).map_err(|e| e.message)? else {
                    return Ok((0, 0));
                };
                let db_changed = rewrite_db_asset_refs(&mut db, &renames);
                if db_changed {
                    let enc = ctx.doc.prepare(&db);
                    ctx.doc.write(&enc).map_err(|e| e.to_string())?;
                }
                let th = ctx.kv.threshold();
                for mk in ctx.kv.list(Some("asset_manifests/")).unwrap_or_default() {
                    if let Ok(Some(raw_m)) = ctx.kv.get(&mk) {
                        if let Ok(mut mv) = crate::jsjson::parse(&raw_m) {
                            if rewrite_manifest_value(&mut mv, &renames) {
                                let out = crate::jsjson::to_vec(&mv);
                                let _ = ctx.kv.tx(|c| raw::set(c, &mk, &out, th));
                            }
                        }
                    }
                }
                // Also rewrite asset references stored inside plugin-storage/* KV rows
                if let Ok(ps_rows) = ctx.kv.tx(|c| crate::plugin_storage::entries_raw(c)) {
                    let mut updates: Vec<(String, Vec<u8>)> = Vec::new();
                    for (pk, raw_text) in ps_rows {
                        if let Ok(mut pv) = crate::jsjson::parse(raw_text.as_bytes()) {
                            if rewrite_plugin_storage_value(&mut pv, &renames) {
                                updates.push((format!("{}{pk}", crate::plugin_storage::PREFIX), crate::jsjson::to_vec(&pv)));
                            }
                        }
                    }
                    if !updates.is_empty() {
                        let _ = ctx.kv.tx(|c| {
                            for (k, v) in &updates {
                                raw::set(c, k, v, th)?;
                            }
                            Ok(())
                        });
                    }
                }
                let old_keys: Vec<String> = renames.keys().map(|b| format!("assets/{b}")).collect();
                let _ = ctx.kv.tx(|c| {
                    for k in &old_keys {
                        raw::del(c, k)?;
                    }
                    Ok(())
                });
                ctx.invalidate(st);
            }
            if !orphans.is_empty() {
                for k in &orphans {
                    if let Ok(Some(sz)) = ctx.kv.size(k) {
                        orphan_freed += sz.max(0) as u64;
                    }
                }
                ctx.kv
                    .tx(|c| {
                        for k in &orphans {
                            raw::del(c, k)?;
                        }
                        Ok(())
                    })
                    .map_err(|e| e.to_string())?;
                orphans_removed = orphans.len() as u64;
            }
            let _ = ctx.kv.gc_chunks();
            let _ = ctx.kv.checkpoint("PASSIVE");
            Ok((orphans_removed, orphan_freed))
        })
        .await;

    match commit {
        Ok((orphans_removed, orphan_freed)) => {
            let compressed_saved = bytes_before.saturating_sub(bytes_after);
            let total_saved = compressed_saved + orphan_freed;
            log::info!(
                "[AssetCompress] Converted {} asset(s), skipped {}, removed {} orphan(s), saved {:.1} MB",
                converted,
                skipped,
                orphans_removed,
                total_saved as f64 / 1048576.0
            );
            express::json(
                200,
                &json!({
                    "ok": true,
                    "converted": converted,
                    "skipped": skipped,
                    "failed": errors,
                    "errors": errors,
                    "bytesBefore": bytes_before,
                    "bytesAfter": bytes_after,
                    "orphansDeleted": orphans_removed,
                    "orphansRemoved": orphans_removed,
                    "orphanBytesFreed": orphan_freed,
                    "savedBytes": compressed_saved,
                    "totalSavedBytes": total_saved,
                    "snapshotKey": serde_json::Value::Null,
                }),
            )
        }
        Err(e) => express::error(500, e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rewrites_nested_db_references() {
        let mut db = crate::jsobj! {
            "customBackground" => "assets/bg.png",
            "characters" => vec![crate::jsobj! {
                "image" => "hero.png",
                "emotionImages" => vec![Value::from(vec![Value::from("happy"), Value::from("assets/e1.png")])],
                "additionalAssets" => vec![Value::from(vec![Value::from("a1"), Value::from("assets/a1.jpg"), Value::from("jpg")])],
                "ccAssets" => vec![crate::jsobj! { "uri" => "assets/c1.png", "ext" => "png" }]
            }],
            "modules" => vec![crate::jsobj! {
                "icon" => "assets/m.png",
                "assets" => vec![Value::from(vec![Value::from("m1"), Value::from("m1.jpeg"), Value::from("jpeg")])]
            }]
        };
        let mut renames = HashMap::new();
        renames.insert("bg.png".into(), "bg.webp".into());
        renames.insert("hero.png".into(), "hero.webp".into());
        renames.insert("e1.png".into(), "e1.webp".into());
        renames.insert("a1.jpg".into(), "a1.webp".into());
        renames.insert("c1.png".into(), "c1.webp".into());
        renames.insert("m.png".into(), "m.webp".into());
        renames.insert("m1.jpeg".into(), "m1.webp".into());

        assert!(rewrite_db_asset_refs(&mut db, &renames));
        assert_eq!(db.get("customBackground").as_str(), Some("assets/bg.webp"));
        let ch = db.get("characters").at(0);
        assert_eq!(ch.get("image").as_str(), Some("hero.webp"));
        assert_eq!(ch.get("emotionImages").at(0).at(1).as_str(), Some("assets/e1.webp"));
        assert_eq!(ch.get("additionalAssets").at(0).at(1).as_str(), Some("assets/a1.webp"));
        assert_eq!(ch.get("additionalAssets").at(0).at(2).as_str(), Some("webp"));
        assert_eq!(ch.get("ccAssets").at(0).get("uri").as_str(), Some("assets/c1.webp"));
        assert_eq!(ch.get("ccAssets").at(0).get("ext").as_str(), Some("webp"));
        let m = db.get("modules").at(0);
        assert_eq!(m.get("icon").as_str(), Some("assets/m.webp"));
        assert_eq!(m.get("assets").at(0).at(1).as_str(), Some("m1.webp"));
        assert_eq!(m.get("assets").at(0).at(2).as_str(), Some("webp"));
    }

    #[test]
    fn avoids_name_collisions_when_generating_webp_name() {
        let mut occupied = HashSet::new();
        occupied.insert("a.webp".to_string());
        occupied.insert("a_1.webp".to_string());
        assert_eq!(webp_replacement_name("a.png", &occupied), "a_2.webp");
        assert_eq!(webp_replacement_name("b.jpg", &occupied), "b.webp");
    }

    #[test]
    fn archived_protected_assets_decodes_risusave_archive_payload() {
        let kv = crate::kv::Kv::open_in_memory(1 << 24).unwrap();
        let archived_char = crate::jsobj! {
            "chaId" => "arch-1",
            "name" => "Archived Hero",
            "image" => "assets/archived_pic.png",
            "additionalAssets" => vec![Value::from(vec![Value::from("alt"), Value::from("assets/archived_extra.jpg"), Value::from("jpg")])],
            "chats" => Value::new_arr()
        };
        crate::archive::store_row(&kv, "arch-1", &archived_char).unwrap();
        let protected = archived_protected_assets(&kv);
        assert!(protected.contains("archived_pic.png"), "protected={protected:?}");
        assert!(protected.contains("archived_extra.jpg"), "protected={protected:?}");
    }
}
