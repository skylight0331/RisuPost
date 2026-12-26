//! Asset WebP batch compressor & orphan cleaner (v1.4.0).
//!
//! Scans `assets/` in SQLite KV, re-encodes compressible PNG/JPEG assets to WebP
//! using `thumbs::reencode_webp`, rewrites all DB and manifest references atomically
//! after taking a safety snapshot, and optionally purges unreferenced orphan assets.

use crate::backup;
use crate::body::{self, JsBody};
use crate::db::{DbCtx, DbState};
use crate::doc_store::DocKind;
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
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;

const MIN_COMPRESS_BYTES: usize = 4 * 1024;
const COMPRESSIBLE_EXTS: [&str; 3] = ["png", "jpg", "jpeg"];
const STAGING_DIR_NAME: &str = ".asset_compress_staging";

static RUNNING: AtomicBool = AtomicBool::new(false);
static STAGING_SEQ: AtomicU64 = AtomicU64::new(1);

struct RunningGuard;
impl Drop for RunningGuard {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

/// Disk-backed staging directory outside SQLite KV so encoded WebP outputs
/// never pollute `assets/` or trigger blob sync before atomic commit, and
/// peak RAM stays bounded to a single asset at a time.
struct StagingDir {
    path: PathBuf,
}

impl StagingDir {
    fn create(save_dir: &Path, prune_stale: bool) -> std::io::Result<Self> {
        let root = save_dir.join(STAGING_DIR_NAME);
        if prune_stale {
            // Safe when `RUNNING` is held: removes any leftover dirs from prior crashes.
            let _ = std::fs::remove_dir_all(&root);
        }
        let seq = STAGING_SEQ.fetch_add(1, Ordering::Relaxed);
        let dir = root.join(format!("run-{}-{}-{seq}", std::process::id(), crate::auth::now_ms()));
        std::fs::create_dir_all(&dir)?;
        Ok(Self { path: dir })
    }

    fn file_path(&self, idx: usize) -> PathBuf {
        self.path.join(format!("{idx}.webp"))
    }
}

impl Drop for StagingDir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.path);
        if let Some(parent) = self.path.parent() {
            let _ = std::fs::remove_dir(parent);
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct AssetVersion {
    rowid: i64,
    size: i64,
    updated_at: i64,
}

struct ProtectedSets {
    keep: HashSet<String>,
    /// Assets referenced by sources that `asset_compress` does not rewrite
    /// (archived characters, `cache/plugin-storage/`, sound/VITS DB fields,
    /// or descriptor-backed manifests). Excluded from both orphan deletion
    /// and WebP rename/deletion.
    unrewritable: HashSet<String>,
}

struct ScanPlan {
    targets: Vec<String>,
    initial_orphans: Vec<(String, AssetVersion)>,
}

struct StagedAsset {
    idx: usize,
    old_base: String,
    version: AssetVersion,
    orig_len: u64,
    webp_len: u64,
}

#[derive(Default)]
struct EncodeOutcome {
    staged: Vec<StagedAsset>,
    skipped: u64,
    errors: u64,
}

#[derive(Default, Debug, PartialEq, Eq)]
struct CommitOutcome {
    converted: u64,
    skipped_at_commit: u64,
    bytes_before: u64,
    bytes_after: u64,
    orphans_removed: u64,
    orphan_freed: u64,
}

/// Metadata-only scan of `assets/` rows: `(key, AssetVersion { rowid, size, updated_at })`.
/// Uses SQLite `rowid` (incremented on every `INSERT OR REPLACE`) alongside
/// logical byte length and `updated_at` so concurrent overwrites are detected
/// even within the same millisecond and with identical byte length, without reading blobs.
fn list_asset_meta(kv: &Kv) -> rusqlite::Result<Vec<(String, AssetVersion)>> {
    let c = kv.lock();
    let mut stmt = c.prepare_cached(
        "SELECT key, rowid, CASE WHEN typeof(value) = 'blob' AND LENGTH(value) = 13 AND value = ? \
         THEN COALESCE((SELECT SUM(LENGTH(c.data)) FROM manifest_chunks m JOIN chunks c ON c.hash = m.hash WHERE m.manifest_key = kv.key), LENGTH(value)) \
         ELSE LENGTH(value) END as size, updated_at \
         FROM kv WHERE key >= ? AND key < ?",
    )?;
    let rows = stmt.query_map(rusqlite::params![crate::kv::CHUNK_MARKER, "assets/", "assets0"], |r| {
        Ok((
            r.get::<_, String>(0)?,
            AssetVersion {
                rowid: r.get::<_, i64>(1)?,
                size: r.get::<_, Option<i64>>(2)?.unwrap_or(0),
                updated_at: r.get::<_, i64>(3)?,
            },
        ))
    })?;
    rows.collect()
}

/// Reads an asset's bytes and its `AssetVersion` under a single KV lock so the
/// recorded version matches the exact bytes encoded.
fn read_asset_with_version(kv: &Kv, key: &str) -> rusqlite::Result<Option<(Vec<u8>, AssetVersion)>> {
    use rusqlite::OptionalExtension;
    let c = kv.lock();
    let meta: Option<(i64, i64)> = c
        .prepare_cached("SELECT rowid, updated_at FROM kv WHERE key = ?")?
        .query_row([key], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()?;
    let Some((rowid, updated_at)) = meta else {
        return Ok(None);
    };
    let Some(bytes) = raw::get(&c, key)? else {
        return Ok(None);
    };
    let size = bytes.len() as i64;
    Ok(Some((bytes, AssetVersion { rowid, size, updated_at })))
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
fn manifest_protected_assets(kv: &crate::kv::Kv) -> Result<HashSet<String>, String> {
    let mut keep = HashSet::new();
    for k in kv.list(Some("asset_manifests/")).map_err(|e| e.to_string())? {
        if let Some(bytes) = kv.get(&k).map_err(|e| e.to_string())? {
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
    Ok(keep)
}

/// Collect asset basenames referenced by deactivated/archived characters (`archive/*`
/// and `archive-meta/*`). Archived payloads are NOT rewritten during WebP compression,
/// so these assets must be excluded from both orphan deletion and WebP rename/deletion.
fn archived_protected_assets(kv: &crate::kv::Kv) -> Result<HashSet<String>, String> {
    let mut keep = HashSet::new();
    for k in kv.list(Some(crate::archive::PREFIX)).map_err(|e| e.to_string())? {
        if let Some((cha, at)) = crate::archive::parse_row_key(&k, crate::archive::PREFIX) {
            if let Some((payload, _)) = crate::archive::decode_payload(kv, &cha, at)? {
                collect_manifest_asset_names(&payload, &mut keep);
                if payload.get("character").is_obj() {
                    let mut synth = crate::value::Obj::new();
                    synth.insert("characters", Value::from(vec![payload.get("character").clone()]));
                    keep.extend(backup::uncleanable_set(&Value::from(synth), true));
                }
                continue;
            }
        }
        if let Some(bytes) = kv.get(&k).map_err(|e| e.to_string())? {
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
    for k in kv.list(Some(crate::archive::META_PREFIX)).map_err(|e| e.to_string())? {
        if let Some(bytes) = kv.get(&k).map_err(|e| e.to_string())? {
            if let Ok(v) = crate::jsjson::parse(&bytes) {
                collect_manifest_asset_names(&v, &mut keep);
            }
        }
    }
    Ok(keep)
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

fn collect_text_asset_refs_in_value(v: &Value, out: &mut HashSet<String>) {
    match v {
        Value::Str(s) => {
            let s_str = s.as_str();
            for r in backup::asset_refs_in_text(s_str) {
                let norm = r.replace('\\', "/");
                if let Some(b) = norm.rsplit('/').next().filter(|b| !b.is_empty()) {
                    out.insert(b.to_string());
                }
            }
            if s_str.contains('.') && !s_str.contains('\n') && s_str.len() < 260 {
                if let Some(b) = s_str.rsplit(['/', '\\']).next().filter(|b| !b.is_empty()) {
                    out.insert(b.to_string());
                }
            }
        }
        Value::Arr(a) => {
            for item in a.iter() {
                collect_text_asset_refs_in_value(item, out);
            }
        }
        Value::Obj(o) => {
            for (_, val) in o.iter() {
                collect_text_asset_refs_in_value(val, out);
            }
        }
        _ => {}
    }
}

fn plugin_storage_protected_assets(kv: &Kv) -> Result<HashSet<String>, String> {
    let mut keep = HashSet::new();
    let rows = {
        let c = kv.lock();
        crate::plugin_storage::entries_raw(&c).map_err(|e| e.to_string())?
    };
    for (_, text) in rows {
        for r in backup::asset_refs_in_text(&text) {
            let s = r.replace('\\', "/");
            if let Some(b) = s.rsplit('/').next().filter(|b| !b.is_empty()) {
                keep.insert(b.to_string());
            }
        }
        if let Ok(pv) = crate::jsjson::parse(text.as_bytes()) {
            collect_text_asset_refs_in_value(&pv, &mut keep);
        }
    }
    Ok(keep)
}

fn cache_plugin_storage_protected_assets(kv: &Kv) -> Result<HashSet<String>, String> {
    let mut keep = HashSet::new();
    for k in kv.list(Some("cache/plugin-storage/")).map_err(|e| e.to_string())? {
        if let Some(bytes) = kv.get(&k).map_err(|e| e.to_string())? {
            let text = String::from_utf8_lossy(&bytes);
            for r in backup::asset_refs_in_text(&text) {
                let s = r.replace('\\', "/");
                if let Some(b) = s.rsplit('/').next().filter(|b| !b.is_empty()) {
                    keep.insert(b.to_string());
                }
            }
        }
    }
    Ok(keep)
}

/// DB fields included in `backup::uncleanable_set` that `rewrite_db_asset_refs`
/// does not rewrite (sounds, VITS files, GPT-SoVITS ref audio).
fn unrewritable_db_assets(db: &Value) -> HashSet<String> {
    let mut set = HashSet::new();
    let mut add = |v: &Value| {
        if v.truthy() {
            let s = crate::jsjson::to_js_string(v).replace('\\', "/");
            if let Some(b) = s.rsplit('/').next().filter(|b| !b.is_empty()) {
                set.insert(b.to_string());
            }
        }
    };
    for k in ["messageSound", "translateSound"] {
        add(db.get(k));
    }
    for s in db.get("customSounds").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(s.get("path"));
    }
    for c in db.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if let Some(f) = c.get("vits").get("files").as_obj() {
            for v in f.values() {
                add(v);
            }
        }
        add(c.get("gptSoVitsConfig").get("ref_audio_data").get("assetId"));
    }
    set
}

/// If a stored DB contains lazy `assetManifest` / `additionalAssetManifest`
/// descriptors rather than inline arrays, load their referenced basenames so
/// we neither delete nor rename assets behind unrewritten manifest descriptors.
fn descriptor_manifest_protected_assets(ctx: &DbCtx, db: &Value) -> Result<HashSet<String>, String> {
    let mut ids = Vec::new();
    for m in db.get("modules").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if let Some(id) = m.get("assetManifest").get("id").as_str() {
            ids.push(id.to_string());
        }
    }
    for c in db.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if let Some(id) = c.get("additionalAssetManifest").get("id").as_str() {
            ids.push(id.to_string());
        }
    }
    for p in db.get("personas").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if let Some(id) = p.get("embeddedModule").get("assetManifest").get("id").as_str() {
            ids.push(id.to_string());
        }
    }
    let mut out = HashSet::new();
    let mut seen = HashSet::new();
    for id in ids {
        if !seen.insert(id.clone()) {
            continue;
        }
        if ctx.manifests.verify(&id).is_none() {
            return Err(format!("Asset manifest verification failed: {id}"));
        }
        for item in ctx
            .manifests
            .load_items(&id)
            .map_err(|e| e.to_string())?
            .map(|a| a.to_vec())
            .unwrap_or_default()
        {
            if item.at(1).truthy() {
                let s = crate::jsjson::to_js_string(item.at(1)).replace('\\', "/");
                if let Some(b) = s.rsplit('/').next().filter(|b| !b.is_empty()) {
                    out.insert(b.to_string());
                }
            }
        }
    }
    Ok(out)
}

fn collect_protected_sets(ctx: &DbCtx, db: &Value) -> Result<ProtectedSets, String> {
    let mut keep = backup::uncleanable_set(db, true);
    let archived = archived_protected_assets(&ctx.kv)?;
    let cache_ps = cache_plugin_storage_protected_assets(&ctx.kv)?;
    let unrewritable_db = unrewritable_db_assets(db);
    let descriptor_refs = descriptor_manifest_protected_assets(ctx, db)?;

    keep.extend(manifest_protected_assets(&ctx.kv)?);
    keep.extend(plugin_storage_protected_assets(&ctx.kv)?);
    keep.extend(archived.iter().cloned());
    keep.extend(cache_ps.iter().cloned());
    keep.extend(descriptor_refs.iter().cloned());
    keep.extend(unrewritable_db.iter().cloned());

    let mut unrewritable = archived;
    unrewritable.extend(cache_ps);
    unrewritable.extend(unrewritable_db);
    unrewritable.extend(descriptor_refs);

    Ok(ProtectedSets { keep, unrewritable })
}

fn scan_compression_candidates(ctx: &DbCtx, st: &mut DbState, delete_orphans: bool) -> Result<ScanPlan, String> {
    ctx.flush_pending(st).map_err(|e| e.message)?;
    let Some(db) = ctx.decode_stored(st, false).map_err(|e| e.message)? else {
        return Ok(ScanPlan { targets: Vec::new(), initial_orphans: Vec::new() });
    };
    let protected = collect_protected_sets(ctx, &db)?;
    let rows = list_asset_meta(&ctx.kv).map_err(|e| e.to_string())?;
    let mut initial_orphans = Vec::new();
    let mut targets = Vec::new();
    for (k, ver) in rows {
        let base = k.strip_prefix("assets/").unwrap_or(&k).to_string();
        if !protected.keep.contains(&base) {
            if delete_orphans {
                initial_orphans.push((k, ver));
            }
            continue;
        }
        if !protected.unrewritable.contains(&base)
            && is_compressible_asset_name(&base)
            && (ver.size.max(0) as usize) >= MIN_COMPRESS_BYTES
        {
            targets.push(base);
        }
    }
    Ok(ScanPlan { targets, initial_orphans })
}

fn encode_targets_to_staging(kv: &Kv, staging: &StagingDir, targets: Vec<String>, quality: f32, max_dim: Option<u32>) -> EncodeOutcome {
    let mut out = EncodeOutcome::default();
    for (idx, old_base) in targets.into_iter().enumerate() {
        let old_key = format!("assets/{old_base}");
        let Ok(Some((orig, version))) = read_asset_with_version(kv, &old_key) else {
            out.skipped += 1;
            continue;
        };
        let orig_len = orig.len() as u64;
        let encoded = encode_webp_resized(&orig, quality, max_dim);
        drop(orig);
        match encoded {
            Ok(webp) if (webp.len() as u64) < orig_len => {
                let webp_len = webp.len() as u64;
                if std::fs::write(staging.file_path(idx), &webp).is_ok() {
                    drop(webp);
                    out.staged.push(StagedAsset { idx, old_base, version, orig_len, webp_len });
                } else {
                    out.errors += 1;
                }
            }
            Ok(_) => {
                out.skipped += 1;
            }
            Err(_) => {
                out.errors += 1;
            }
        }
    }
    out
}

fn commit_staged_compression(
    ctx: &DbCtx,
    st: &mut DbState,
    staging: &StagingDir,
    staged: Vec<StagedAsset>,
    initial_orphans: Vec<(String, AssetVersion)>,
    delete_orphans: bool,
) -> Result<CommitOutcome, String> {
    let mut outcome = CommitOutcome::default();
    if staged.is_empty() && (!delete_orphans || initial_orphans.is_empty()) {
        return Ok(outcome);
    }
    ctx.refuse_if_locked().map_err(|e| e.message)?;
    ctx.flush_pending(st).map_err(|e| e.message)?;
    let Some(mut db) = ctx.decode_stored(st, false).map_err(|e| e.message)? else {
        outcome.skipped_at_commit = staged.len() as u64;
        return Ok(outcome);
    };

    // Replacing the view invalidates its chat store. A not-yet-listed
    // chat body or an activation can still exist exclusively in that store.
    if st.has_uncommitted_chats() {
        return Err("Chat changes are still being saved. Please retry compression.".into());
    }
    // Do not proceed if the safety snapshot fails (e.g. a full disk).
    crate::snapshots::create_backup_and_rotate(&*ctx.doc, &mut st.last_backup, ctx.backup_interval_ms, true)
        .map_err(|e| e.to_string())?;
    // The DB queue excludes other DB writers. Some plugin and asset writes
    // go directly through the same SQLite connection while we collect refs.
    let changes = ctx.kv.lock().total_changes();

    // Recompute live asset metadata and reference protection sets under DB lock
    // so concurrent edits, uploads, or newly archived/referenced assets are never lost.
    let live_rows = list_asset_meta(&ctx.kv).map_err(|e| e.to_string())?;
    let mut live_assets: HashMap<String, AssetVersion> = HashMap::with_capacity(live_rows.len());
    let mut occupied: HashSet<String> = HashSet::with_capacity(live_rows.len());
    for (k, ver) in live_rows {
        let base = k.strip_prefix("assets/").unwrap_or(&k).to_string();
        occupied.insert(base.clone());
        live_assets.insert(base, ver);
    }
    let protected = collect_protected_sets(ctx, &db)?;

    let mut ready: Vec<(StagedAsset, String)> = Vec::new();
    let mut renames: HashMap<String, String> = HashMap::new();
    for item in staged {
        if live_assets.get(&item.old_base) != Some(&item.version)
            || protected.unrewritable.contains(&item.old_base)
            || !protected.keep.contains(&item.old_base)
        {
            outcome.skipped_at_commit += 1;
            continue;
        }
        let new_base = webp_replacement_name(&item.old_base, &occupied);
        occupied.insert(new_base.clone());
        renames.insert(item.old_base.clone(), new_base.clone());
        ready.push((item, new_base));
    }

    let db_changed = if !renames.is_empty() {
        rewrite_db_asset_refs(&mut db, &renames)
    } else {
        false
    };

    // Rewrite asset_manifests/* and collect post-rewrite references in memory first.
    let mut manifest_updates: Vec<(String, Vec<u8>)> = Vec::new();
    let mut post_manifest_refs: HashSet<String> = HashSet::new();
    for mk in ctx.kv.list(Some("asset_manifests/")).map_err(|e| e.to_string())? {
        if let Some(raw_m) = ctx.kv.get(&mk).map_err(|e| e.to_string())? {
            if let Ok(mut mv) = crate::jsjson::parse(&raw_m) {
                if !renames.is_empty() && rewrite_manifest_value(&mut mv, &renames) {
                    let out = crate::jsjson::to_vec(&mv);
                    collect_manifest_asset_names(&mv, &mut post_manifest_refs);
                    for r in backup::asset_refs_in_text(&String::from_utf8_lossy(&out)) {
                        if let Some(b) = r.rsplit(['/', '\\']).next().filter(|b| !b.is_empty()) {
                            post_manifest_refs.insert(b.to_string());
                        }
                    }
                    manifest_updates.push((mk, out));
                } else {
                    collect_manifest_asset_names(&mv, &mut post_manifest_refs);
                    for r in backup::asset_refs_in_text(&String::from_utf8_lossy(&raw_m)) {
                        if let Some(b) = r.rsplit(['/', '\\']).next().filter(|b| !b.is_empty()) {
                            post_manifest_refs.insert(b.to_string());
                        }
                    }
                }
            } else {
                for r in backup::asset_refs_in_text(&String::from_utf8_lossy(&raw_m)) {
                    if let Some(b) = r.rsplit(['/', '\\']).next().filter(|b| !b.is_empty()) {
                        post_manifest_refs.insert(b.to_string());
                    }
                }
            }
        }
    }

    // Rewrite plugin-storage/* KV rows in memory using the real base64url-encoded key
    // and collect post-rewrite references.
    let mut plugin_updates: Vec<(String, Vec<u8>)> = Vec::new();
    let mut post_plugin_refs: HashSet<String> = HashSet::new();
    let ps_rows = {
        let c = ctx.kv.lock();
        crate::plugin_storage::entries_raw(&c).map_err(|e| e.to_string())?
    };
    for (pk, raw_text) in ps_rows {
        if let Ok(mut pv) = crate::jsjson::parse(raw_text.as_bytes()) {
            if !renames.is_empty() && rewrite_plugin_storage_value(&mut pv, &renames) {
                collect_text_asset_refs_in_value(&pv, &mut post_plugin_refs);
                plugin_updates.push((crate::plugin_storage::kv_key_for(&pk), crate::jsjson::to_vec(&pv)));
            } else {
                collect_text_asset_refs_in_value(&pv, &mut post_plugin_refs);
                for r in backup::asset_refs_in_text(&raw_text) {
                    let s = r.replace('\\', "/");
                    if let Some(b) = s.rsplit('/').next().filter(|b| !b.is_empty()) {
                        post_plugin_refs.insert(b.to_string());
                    }
                }
            }
        } else {
            for r in backup::asset_refs_in_text(&raw_text) {
                let s = r.replace('\\', "/");
                if let Some(b) = s.rsplit('/').next().filter(|b| !b.is_empty()) {
                    post_plugin_refs.insert(b.to_string());
                }
            }
        }
    }

    // Post-rewrite reference set: guarantees we never publish an unreferenced WebP
    // and never delete an old asset that any source still references.
    let mut post_rewrite_keep = backup::uncleanable_set(&db, true);
    post_rewrite_keep.extend(protected.unrewritable.iter().cloned());
    post_rewrite_keep.extend(post_manifest_refs);
    post_rewrite_keep.extend(post_plugin_refs);

    let mut publish_items: Vec<(StagedAsset, String)> = Vec::new();
    let mut published_new_bases: HashSet<String> = HashSet::new();
    let mut old_keys_to_delete: Vec<String> = Vec::new();
    for (item, new_base) in ready {
        if !post_rewrite_keep.contains(&new_base) {
            outcome.skipped_at_commit += 1;
            continue;
        }
        if !post_rewrite_keep.contains(&item.old_base) {
            old_keys_to_delete.push(format!("assets/{}", item.old_base));
        }
        published_new_bases.insert(new_base.clone());
        publish_items.push((item, new_base));
    }

    // Only delete orphans that were unreferenced at Step 1, are STILL unreferenced now,
    // and were not overwritten/re-uploaded in the meantime.
    let mut orphans_to_delete: Vec<(String, u64)> = Vec::new();
    if delete_orphans {
        for (k, step1_ver) in initial_orphans {
            let base = k.strip_prefix("assets/").unwrap_or(&k);
            if protected.keep.contains(base)
                || post_rewrite_keep.contains(base)
                || published_new_bases.contains(base)
            {
                continue;
            }
            if live_assets.get(base) != Some(&step1_ver) {
                continue;
            }
            orphans_to_delete.push((k, step1_ver.size.max(0) as u64));
        }
    }

    if publish_items.is_empty() && orphans_to_delete.is_empty() {
        return Ok(outcome);
    }

    let write_db = db_changed && !publish_items.is_empty();
    let write_manifests = !publish_items.is_empty() && !manifest_updates.is_empty();
    let write_plugins = !publish_items.is_empty() && !plugin_updates.is_empty();

    let prepared_legacy = (write_db && ctx.doc.kind() == DocKind::Legacy).then(|| ctx.doc.prepare(&db));
    let th = ctx.kv.threshold();

    // Atomic publish: stream staged WebP files one at a time (O(1) RAM) together with
    // rewritten DB, manifests, plugin-storage, and safe deletions in one SQLite tx.
    // `Kv::tx` commits and bumps `kv.blob_generation()`.
    ctx.kv
        .tx(|c| {
            if c.total_changes() != changes {
                return Err(rusqlite::Error::ToSqlConversionFailure(
                    "Storage changed during the final scan. Please retry compression.".into(),
                ));
            }
            for (item, new_base) in &publish_items {
                let webp = std::fs::read(staging.file_path(item.idx))
                    .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;
                raw::set(c, &format!("assets/{new_base}"), &webp, th)?;
            }
            if write_db {
                if let Some(enc) = &prepared_legacy {
                    ctx.doc.write_in(c, enc)?;
                } else {
                    ctx.doc.write_value_in(c, &db)?;
                }
            }
            if write_manifests {
                for (k, v) in &manifest_updates {
                    raw::set(c, k, v, th)?;
                }
            }
            if write_plugins {
                for (k, v) in &plugin_updates {
                    raw::set(c, k, v, th)?;
                }
            }
            for k in &old_keys_to_delete {
                raw::del(c, k)?;
            }
            for (k, _) in &orphans_to_delete {
                raw::del(c, k)?;
            }
            Ok(())
        })
        .map_err(|e| e.to_string())?;

    if write_db {
        ctx.invalidate(st);
    }

    for (item, _) in &publish_items {
        outcome.converted += 1;
        outcome.bytes_before += item.orig_len;
        outcome.bytes_after += item.webp_len;
    }
    outcome.orphans_removed = orphans_to_delete.len() as u64;
    outcome.orphan_freed = orphans_to_delete.iter().map(|(_, sz)| *sz).sum();

    let _ = ctx.kv.gc_chunks();
    let _ = ctx.kv.checkpoint("PASSIVE");
    Ok(outcome)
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
            ctx.flush_pending(st).map_err(|e| e.message)?;
            let db = ctx.decode_stored(st, false).map_err(|e| e.message)?.unwrap_or_else(Value::new_obj);
            let protected = collect_protected_sets(ctx, &db)?;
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
                if !protected.keep.contains(base) {
                    orphan_count += 1;
                    orphan_bytes += sz_u;
                }
                if asset_ext(base).map(|e| e.eq_ignore_ascii_case("webp")).unwrap_or(false) {
                    webp_count += 1;
                    webp_bytes += sz_u;
                } else if protected.keep.contains(base)
                    && !protected.unrewritable.contains(base)
                    && is_compressible_asset_name(base)
                    && sz_u >= MIN_COMPRESS_BYTES as u64
                {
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
    let headers = req.headers().clone();
    // Session check at entry without holding a 5-min WriteGuard across multi-minute
    // image encoding (otherwise WriteGuard::drop would revoke the user's session).
    if let Err(r) = s.check_active_session(&headers, ActiveOpts { changes_data: false, ..Default::default() }) {
        return r;
    }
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

    // Step 1: Collect candidate keys & initial orphan snapshot under DB lock.
    let scan = match s
        .with_db(move |ctx, st| scan_compression_candidates(ctx, st, delete_orphans))
        .await
    {
        Ok(v) => v,
        Err(e) => return express::error(500, e),
    };

    if scan.targets.is_empty() && scan.initial_orphans.is_empty() {
        return express::json(
            200,
            &json!({
                "ok": true,
                "converted": 0,
                "skipped": 0,
                "failed": 0,
                "errors": 0,
                "bytesBefore": 0,
                "bytesAfter": 0,
                "orphansDeleted": 0,
                "orphansRemoved": 0,
                "orphanBytesFreed": 0,
                "savedBytes": 0,
                "totalSavedBytes": 0,
                "snapshotKey": serde_json::Value::Null,
            }),
        );
    }

    // Stage encoded WebP files on disk outside KV so a 423/error never leaves orphan KV keys.
    let staging = match StagingDir::create(&s.cfg.save_dir(), true) {
        Ok(dir) => Arc::new(dir),
        Err(e) => return express::error(500, format!("Failed to create staging directory: {e}")),
    };

    // Step 2: Re-encode assets one-by-one on blocking pool without holding the DB mutex
    // or WriteGuard, and without mutating SQLite KV.
    let encoded = if scan.targets.is_empty() {
        EncodeOutcome::default()
    } else {
        let kv = Arc::clone(&s.kv);
        let staging_encode = Arc::clone(&staging);
        let targets = scan.targets;
        match tokio::task::spawn_blocking(move || encode_targets_to_staging(&kv, &staging_encode, targets, quality, max_dim)).await {
            Ok(v) => v,
            Err(e) => return express::error(500, e.to_string()),
        }
    };

    // Step 3: Re-verify session with a short WriteGuard, re-check live references &
    // asset versions under DB lock, and publish atomically in a single SQLite tx.
    let _commit_guard = match s.check_active_session(&headers, ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let staging_commit = Arc::clone(&staging);
    let initial_orphans = scan.initial_orphans;
    let staged = encoded.staged;
    let sessions = s.session_lock.clone();
    let commit = s
        .with_db(move |ctx, st| {
            let result = commit_staged_compression(ctx, st, &staging_commit, staged, initial_orphans, delete_orphans);
            // Existing pages (including the one that requested compression)
            // still carry old asset paths in their DB and plugin caches.
            // Invalidate their writer registrations before releasing the queue.
            if result.as_ref().is_ok_and(|outcome| outcome.converted > 0) {
                sessions.revoke_all();
            }
            result
        })
        .await;
    drop(_commit_guard);
    drop(staging);

    match commit {
        Ok(c) => {
            let skipped = encoded.skipped + c.skipped_at_commit;
            let errors = encoded.errors;
            let compressed_saved = c.bytes_before.saturating_sub(c.bytes_after);
            let total_saved = compressed_saved + c.orphan_freed;
            log::info!(
                "[AssetCompress] Converted {} asset(s), skipped {}, removed {} orphan(s), saved {:.1} MB",
                c.converted,
                skipped,
                c.orphans_removed,
                total_saved as f64 / 1048576.0
            );
            express::json(
                200,
                &json!({
                    "ok": true,
                    "converted": c.converted,
                    "reloadRequired": c.converted > 0,
                    "skipped": skipped,
                    "failed": errors,
                    "errors": errors,
                    "bytesBefore": c.bytes_before,
                    "bytesAfter": c.bytes_after,
                    "orphansDeleted": c.orphans_removed,
                    "orphansRemoved": c.orphans_removed,
                    "orphanBytesFreed": c.orphan_freed,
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
        let protected = archived_protected_assets(&kv).unwrap();
        assert!(protected.contains("archived_pic.png"), "protected={protected:?}");
        assert!(protected.contains("archived_extra.jpg"), "protected={protected:?}");
    }

    struct TempDir(PathBuf);
    impl TempDir {
        fn new(tag: &str) -> Self {
            let seq = STAGING_SEQ.fetch_add(1, Ordering::Relaxed);
            let p = std::env::temp_dir().join(format!("risupost_ac_{tag}_{}_{seq}", std::process::id()));
            let _ = std::fs::remove_dir_all(&p);
            std::fs::create_dir_all(&p).unwrap();
            Self(p)
        }
    }
    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[cfg(feature = "images")]
    fn make_compressible_png(seed: u32) -> Vec<u8> {
        use image::{ImageFormat, Rgb, RgbImage};
        use std::io::Cursor;
        let mut img = RgbImage::new(256, 256);
        for y in 0..256u32 {
            for x in 0..256u32 {
                let r = ((x.wrapping_mul(3).wrapping_add(y.wrapping_mul(5)).wrapping_add(seed)) & 0xff) as u8;
                let g = ((x.wrapping_mul(7).wrapping_add(y.wrapping_mul(2)).wrapping_add(seed * 3)) & 0xff) as u8;
                let b = ((x.wrapping_mul(x).wrapping_add(y.wrapping_mul(y)).wrapping_add(seed * 5)) & 0xff) as u8;
                img.put_pixel(x, y, Rgb([r, g, b]));
            }
        }
        let mut out = Cursor::new(Vec::new());
        img.write_to(&mut out, ImageFormat::Png).unwrap();
        let bytes = out.into_inner();
        assert!(bytes.len() >= MIN_COMPRESS_BYTES, "test png too small: {}", bytes.len());
        bytes
    }

    fn make_test_state(tag: &str) -> (TempDir, AppState) {
        let dir = TempDir::new(tag);
        let cfg = crate::config::Config::from_map(HashMap::new(), dir.0.clone());
        let state = crate::server::init_state(cfg).unwrap();
        (dir, state)
    }

    fn write_db(state: &AppState, db: &Value) {
        let enc = state.db.doc.prepare(db);
        state.db.doc.write(&enc).unwrap();
    }

    #[cfg(feature = "images")]
    fn read_db(state: &AppState) -> Value {
        let mut st = crate::db::DbState::default();
        state.db.decode_stored(&mut st, false).unwrap().unwrap()
    }

    #[cfg(feature = "images")]
    #[test]
    fn refuses_uncommitted_chats_and_unreadable_archives_before_orphan_deletion() {
        let (_dir, state) = make_test_state("unfinished");
        let db = crate::jsobj! { "characters" => Value::new_arr() };
        write_db(&state, &db);
        state.kv.set("assets/important.png", b"image").unwrap();
        let mut st = DbState::default();
        let scan = scan_compression_candidates(&state.db, &mut st, true).unwrap();
        let staging = StagingDir::create(&state.cfg.save_dir(), false).unwrap();
        st.pending_activations.insert("pending".into(), 1.0);
        assert!(commit_staged_compression(&state.db, &mut st, &staging, vec![], scan.initial_orphans.clone(), true).is_err());
        assert!(st.pending_activations.contains_key("pending"));
        st.pending_activations.clear();
        state.kv.set(&crate::archive::row_key("broken", 1), b"bad data").unwrap();
        assert!(commit_staged_compression(&state.db, &mut st, &staging, vec![], scan.initial_orphans, true).is_err());
        assert_eq!(state.kv.get("assets/important.png").unwrap().unwrap(), b"image");
    }

    #[cfg(feature = "images")]
    #[test]
    fn stale_orphan_referenced_between_scan_and_commit_is_not_deleted() {
        let (_dir, state) = make_test_state("stale_orphan");
        let db1 = crate::jsobj! {
            "characters" => vec![crate::jsobj! { "chaId" => "c1", "image" => "assets/kept.png", "chats" => Value::new_arr() }]
        };
        write_db(&state, &db1);
        state.kv.set("assets/kept.png", b"tiny").unwrap();
        state.kv.set("assets/late_ref.png", b"orphan-then-referenced").unwrap();
        state.kv.set("assets/real_orphan.png", b"still-orphan").unwrap();

        let mut st = crate::db::DbState::default();
        let scan = scan_compression_candidates(&state.db, &mut st, true).unwrap();
        assert!(scan.initial_orphans.iter().any(|(k, _)| k == "assets/late_ref.png"));
        assert!(scan.initial_orphans.iter().any(|(k, _)| k == "assets/real_orphan.png"));

        // Concurrent edit between Step 1 and Step 3: DB now references `assets/late_ref.png`.
        let db2 = crate::jsobj! {
            "characters" => vec![
                crate::jsobj! { "chaId" => "c1", "image" => "assets/kept.png", "chats" => Value::new_arr() },
                crate::jsobj! { "chaId" => "c2", "image" => "assets/late_ref.png", "chats" => Value::new_arr() }
            ]
        };
        write_db(&state, &db2);

        let gen_before = state.kv.blob_generation();
        let staging = StagingDir::create(&state.cfg.save_dir(), false).unwrap();
        let outcome = commit_staged_compression(&state.db, &mut st, &staging, Vec::new(), scan.initial_orphans, true).unwrap();

        assert_eq!(outcome.orphans_removed, 1);
        assert!(state.kv.get("assets/late_ref.png").unwrap().is_some(), "newly referenced asset must not be deleted");
        assert!(state.kv.get("assets/real_orphan.png").unwrap().is_none(), "genuine untouched orphan should be deleted");
        assert!(state.kv.blob_generation() > gen_before, "orphan deletion must bump blob_generation");
    }

    #[test]
    fn orphan_overwritten_between_scan_and_commit_is_not_deleted() {
        let (_dir, state) = make_test_state("orphan_overwrite");
        write_db(&state, &crate::jsobj! { "characters" => Value::new_arr() });
        state.kv.set("assets/reuploaded.png", b"aaaa1111").unwrap();

        let mut st = crate::db::DbState::default();
        let scan = scan_compression_candidates(&state.db, &mut st, true).unwrap();
        assert_eq!(scan.initial_orphans.len(), 1);

        // Overwrite with identical byte length in the same millisecond (rowid changes).
        state.kv.set("assets/reuploaded.png", b"bbbb2222").unwrap();

        let staging = StagingDir::create(&state.cfg.save_dir(), false).unwrap();
        let outcome = commit_staged_compression(&state.db, &mut st, &staging, Vec::new(), scan.initial_orphans, true).unwrap();
        assert_eq!(outcome.orphans_removed, 0);
        assert_eq!(state.kv.get("assets/reuploaded.png").unwrap().as_deref(), Some(&b"bbbb2222"[..]));
    }

    #[cfg(feature = "images")]
    #[test]
    fn staging_outside_kv_leaves_no_orphan_webp_on_423_and_cleans_disk() {
        let (_dir, state) = make_test_state("stage_423");
        let png = make_compressible_png(1);
        write_db(
            &state,
            &crate::jsobj! {
                "characters" => vec![crate::jsobj! { "chaId" => "c1", "image" => "assets/hero.png", "chats" => Value::new_arr() }]
            },
        );
        state.kv.set("assets/hero.png", &png).unwrap();

        let mut st = crate::db::DbState::default();
        let scan = scan_compression_candidates(&state.db, &mut st, false).unwrap();
        assert_eq!(scan.targets, vec!["hero.png"]);

        let gen_before = state.kv.blob_generation();
        let staging_path = {
            let staging = StagingDir::create(&state.cfg.save_dir(), false).unwrap();
            let path = staging.path.clone();
            let enc = encode_targets_to_staging(&state.kv, &staging, scan.targets, 75.0, None);
            assert_eq!(enc.staged.len(), 1);
            assert!(staging.file_path(0).exists());

            // Simulate Step 3 failing session lock (423): KV was never written.
            state.session_lock.register("sess-a", false);
            state.session_lock.revoke_all();
            let mut headers = axum::http::HeaderMap::new();
            headers.insert("x-session-id", "sess-a".parse().unwrap());
            let err = state.check_active_session(&headers, ActiveOpts::default()).err().expect("stale session must 423");
            assert_eq!(err.status(), axum::http::StatusCode::LOCKED);

            // KV still contains only the original PNG and blob_generation did not change.
            assert_eq!(state.kv.list(Some("assets/")).unwrap(), vec!["assets/hero.png"]);
            assert_eq!(state.kv.blob_generation(), gen_before);
            path
        };
        assert!(!staging_path.exists(), "staging directory must be cleaned up on drop");
    }

    #[cfg(feature = "images")]
    #[test]
    fn concurrent_edits_archiving_collisions_and_shared_assets_preserve_integrity() {
        let (_dir, state) = make_test_state("concurrent_integrity");
        let png_edited = make_compressible_png(10);
        let png_archived = make_compressible_png(20);
        let png_normal = make_compressible_png(30);
        let png_shared = make_compressible_png(40);
        let png_plugin = make_compressible_png(50);

        let db = crate::jsobj! {
            "customSounds" => vec![crate::jsobj! { "path" => "assets/shared.png" }],
            "characters" => vec![crate::jsobj! {
                "chaId" => "c1",
                "image" => "assets/normal.png",
                "emotionImages" => vec![
                    Value::from(vec![Value::from("e1"), Value::from("assets/edited.png")]),
                    Value::from(vec![Value::from("e2"), Value::from("assets/archived_later.png")]),
                    Value::from(vec![Value::from("e3"), Value::from("assets/shared.png")]),
                ],
                "chats" => Value::new_arr()
            }]
        };
        write_db(&state, &db);
        state.kv.set("assets/edited.png", &png_edited).unwrap();
        state.kv.set("assets/archived_later.png", &png_archived).unwrap();
        state.kv.set("assets/normal.png", &png_normal).unwrap();
        state.kv.set("assets/shared.png", &png_shared).unwrap();
        state.kv.set("assets/plugin_img.png", &png_plugin).unwrap();
        state
            .kv
            .tx(|c| crate::plugin_storage::set(c, "myPlugin", &crate::jsobj! { "bg" => "assets/plugin_img.png" }))
            .unwrap();

        let mut st = crate::db::DbState::default();
        let scan = scan_compression_candidates(&state.db, &mut st, false).unwrap();
        assert!(!scan.targets.contains(&"shared.png".to_string()), "shared unrewritable asset must be excluded");
        assert!(scan.targets.contains(&"edited.png".to_string()));
        assert!(scan.targets.contains(&"archived_later.png".to_string()));
        assert!(scan.targets.contains(&"normal.png".to_string()));
        assert!(scan.targets.contains(&"plugin_img.png".to_string()));

        let staging = StagingDir::create(&state.cfg.save_dir(), false).unwrap();
        let enc = encode_targets_to_staging(&state.kv, &staging, scan.targets, 75.0, None);
        assert_eq!(enc.staged.len(), 4);

        // Concurrent mutations between Step 2 and Step 3:
        // 1) `edited.png` overwritten with new bytes of identical length.
        let mut replacement_same_len = png_edited.clone();
        let last = replacement_same_len.len() - 1;
        replacement_same_len[last] ^= 0xff;
        state.kv.set("assets/edited.png", &replacement_same_len).unwrap();
        // 2) `archived_later.png` referenced by a newly archived character.
        crate::archive::store_row(
            &state.kv,
            "arch-new",
            &crate::jsobj! { "chaId" => "arch-new", "image" => "assets/archived_later.png", "chats" => Value::new_arr() },
        )
        .unwrap();
        // 3) `normal.webp` concurrently uploaded (must not be clobbered!).
        state.kv.set("assets/normal.webp", b"concurrent-upload-webp").unwrap();

        let gen_before = state.kv.blob_generation();
        let outcome = commit_staged_compression(&state.db, &mut st, &staging, enc.staged, scan.initial_orphans, false).unwrap();

        assert_eq!(outcome.converted, 2, "only normal.png and plugin_img.png should commit");
        assert_eq!(outcome.skipped_at_commit, 2, "edited.png and archived_later.png must be skipped");
        assert!(state.kv.blob_generation() > gen_before, "atomic publish must bump blob_generation");

        // Edited asset kept with new bytes; no orphan edited.webp.
        assert_eq!(state.kv.get("assets/edited.png").unwrap().as_deref(), Some(replacement_same_len.as_slice()));
        assert!(state.kv.get("assets/edited.webp").unwrap().is_none());

        // Concurrently archived asset preserved; no orphan archived_later.webp.
        assert!(state.kv.get("assets/archived_later.png").unwrap().is_some());
        assert!(state.kv.get("assets/archived_later.webp").unwrap().is_none());

        // Shared asset preserved.
        assert!(state.kv.get("assets/shared.png").unwrap().is_some());
        assert!(state.kv.get("assets/shared.webp").unwrap().is_none());

        // Concurrently uploaded `assets/normal.webp` preserved; `normal.png` moved to `normal_1.webp`.
        assert_eq!(state.kv.get("assets/normal.webp").unwrap().as_deref(), Some(&b"concurrent-upload-webp"[..]));
        assert!(state.kv.get("assets/normal.png").unwrap().is_none());
        assert!(state.kv.get("assets/normal_1.webp").unwrap().is_some());

        let updated_db = read_db(&state);
        let ch = updated_db.get("characters").at(0);
        assert_eq!(ch.get("image").as_str(), Some("assets/normal_1.webp"));
        assert_eq!(ch.get("emotionImages").at(0).at(1).as_str(), Some("assets/edited.png"));
        assert_eq!(ch.get("emotionImages").at(1).at(1).as_str(), Some("assets/archived_later.png"));
        assert_eq!(ch.get("emotionImages").at(2).at(1).as_str(), Some("assets/shared.png"));

        // Plugin storage updated at the real base64url-encoded key (not a raw key).
        let ps_val = {
            let c = state.kv.lock();
            crate::plugin_storage::get(&c, "myPlugin").unwrap().unwrap()
        };
        assert_eq!(ps_val.get("bg").as_str(), Some("assets/plugin_img.webp"));
        assert!(state.kv.get("plugin-storage/myPlugin").unwrap().is_none(), "must not write bogus unencoded plugin-storage key");
        assert!(state.kv.get("assets/plugin_img.webp").unwrap().is_some());
        assert!(state.kv.get("assets/plugin_img.png").unwrap().is_none());
    }

    #[cfg(feature = "images")]
    #[tokio::test]
    async fn compress_run_route_423_and_active_session_roundtrip() {
        use axum::body::Body;
        use axum::http::{header, StatusCode};
        use http_body_util::BodyExt;
        use tower::ServiceExt;

        let (_dir, state) = make_test_state("http_run");
        let app = router().with_state(state.clone());
        let jwt = state.auth.create_jwt();
        let png = make_compressible_png(77);
        write_db(
            &state,
            &crate::jsobj! {
                "characters" => vec![crate::jsobj! { "chaId" => "c1", "image" => "assets/card.png", "chats" => Value::new_arr() }]
            },
        );
        state.kv.set("assets/card.png", &png).unwrap();
        let gen_before = state.kv.blob_generation();

        // Stale session returns 423 and leaves KV untouched.
        state.session_lock.register("old-s", false);
        state.session_lock.revoke_all();
        let req_423 = Request::builder()
            .method("POST")
            .uri("/api/assets/compress/run")
            .header("risu-auth", &jwt)
            .header("x-session-id", "old-s")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"quality":75,"deleteOrphans":false}"#))
            .unwrap();
        let resp_423 = app.clone().oneshot(req_423).await.unwrap();
        assert_eq!(resp_423.status(), StatusCode::LOCKED);
        assert_eq!(state.kv.list(Some("assets/")).unwrap(), vec!["assets/card.png"]);
        assert_eq!(state.kv.blob_generation(), gen_before);

        // Active session compresses cleanly, bumps blob_generation, cleans staging, and releases WriteGuard.
        assert!(state.session_lock.claim("active-s"));
        let req_ok = Request::builder()
            .method("POST")
            .uri("/api/assets/compress/run")
            .header("risu-auth", &jwt)
            .header("x-session-id", "active-s")
            .header("x-user-active", "1")
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(r#"{"quality":75,"deleteOrphans":false}"#))
            .unwrap();
        let resp_ok = app.oneshot(req_ok).await.unwrap();
        assert_eq!(resp_ok.status(), StatusCode::OK);
        let body = resp_ok.into_body().collect().await.unwrap().to_bytes();
        let json: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(json["ok"], true);
        assert_eq!(json["converted"], 1);
        assert_eq!(json["reloadRequired"], true);
        assert!(!state.session_lock.check_write("active-s", true).ok, "old paths cannot be saved over the new references");
        assert!(state.kv.blob_generation() > gen_before);
        assert_eq!(state.kv.list(Some("assets/")).unwrap(), vec!["assets/card.webp"]);
        assert!(!state.cfg.save_dir().join(STAGING_DIR_NAME).exists());
        assert!(state.session_lock.is_idle());
    }
}
