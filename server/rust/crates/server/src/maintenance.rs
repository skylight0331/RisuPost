//! Data care (maintenance.cjs + the asset sweep of server.cjs 7773-8093):
//! unused asset / inlay cleanup with a preview, the full cleanup after
//! emptying the trash, the backup self-test (+ its 3 min / 10 min schedule),
//! and `/api/db/assets/purge-orphans` / `auto-sweep`.
//!
//! **Fail closed.** Every reference source that cannot be read stops the
//! deletion: a manifest that does not verify, an archive index row that is
//! malformed or missing, a stub without payload, an archive payload that does
//! not decode (then *no inlay* is deleted that run — the 0.3.1 fix: archive
//! rows count their inlays over the whole character, `inlayRefsAll` /
//! `inlayRefsVersion: 2`, and older rows are upgraded from their payload the
//! first time a cleanup plans). Deletion only ever removes what the plan
//! computed from this device's data; nothing is deleted on a guess.

use crate::archive;
use crate::db::{DbCtx, DbState};
use crate::express::{self, Resp};
use crate::kv::Kv;
use crate::state::{ActiveOpts, AppState};
use crate::value::Value;
use axum::extract::{Request, State};
use axum::routing::{get, post, put};
use axum::Router;
use bytes::Bytes;
use serde_json::json;
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Weak};
use std::time::Duration;

pub const SELFTEST_LAST_KEY: &str = "config/maintenance/backup-selftest-last";
pub const SELFTEST_SETTINGS_KEY: &str = "config/maintenance/backup-selftest-settings";
const SELFTEST_CHECK: Duration = Duration::from_secs(10 * 60);
const SELFTEST_BOOT_DELAY: Duration = Duration::from_secs(3 * 60);
pub const AUTO_SWEEP_GRACE_MS: i64 = 7 * 24 * 60 * 60 * 1000;
const TRASH_PURGE_GRACE_MS: i64 = 10 * 60 * 1000;
pub const ARCHIVE_INLAY_REFS_VERSION: f64 = 2.0;

// ── pure helpers (maintenance.test.ts) ──────────────────────────────────────

/// `basename(s)` / `statsBasename(s)` on a string.
pub fn basename(s: &str) -> String {
    s.replace('\\', "/").rsplit('/').next().unwrap_or("").to_string()
}

/// `statsBasename(v)`: `''` for a falsy value, else basename(String(v)).
pub fn vbase(v: &Value) -> String {
    if !v.truthy() {
        return String::new();
    }
    basename(&crate::jsjson::to_js_string(v))
}

/// collectInlayRefsDeep (typed arrays skipped).
pub fn collect_inlay_refs(v: &Value, out: &mut HashSet<String>) {
    let mut stack = vec![v];
    while let Some(x) = stack.pop() {
        match x {
            Value::Str(s) => {
                if s.contains("{{inlay") {
                    archive::inlay_refs_in(s, |id| {
                        out.insert(id.to_string());
                    });
                }
            }
            Value::Arr(a) => stack.extend(a.iter()),
            Value::Obj(o) => stack.extend(o.values()),
            _ => {}
        }
    }
}

#[derive(Clone, Debug)]
pub struct AssetRow {
    pub key: String,
    pub size: i64,
}

#[derive(Default, Debug)]
pub struct AssetPlan {
    pub victims: Vec<AssetRow>,
    pub recent: Vec<AssetRow>,
    pub bytes: i64,
    pub recent_bytes: i64,
}

/// planAssetCleanup.
pub fn plan_assets(assets: &[AssetRow], keep: &HashSet<String>, now: i64, grace: i64, updated_at: &dyn Fn(&str) -> i64, only: Option<&HashSet<String>>) -> AssetPlan {
    let mut p = AssetPlan::default();
    for it in assets {
        let name = basename(&it.key);
        if keep.contains(&name) {
            continue;
        }
        if let Some(o) = only {
            if !o.contains(&name) {
                continue;
            }
        }
        if grace > 0 && now - updated_at(&it.key) <= grace {
            p.recent_bytes += it.size;
            p.recent.push(it.clone());
            continue;
        }
        p.bytes += it.size;
        p.victims.push(it.clone());
    }
    p
}

#[derive(Clone, Debug)]
pub struct InlayRow {
    pub id: String,
    pub size: u64,
    pub mtime_ms: f64,
}

#[derive(Default, Debug)]
pub struct InlayPlan {
    pub victims: Vec<InlayRow>,
    pub recent: Vec<InlayRow>,
    pub bytes: u64,
    pub recent_bytes: u64,
}

/// planInlayCleanup.
pub fn plan_inlays(files: &[InlayRow], keep: &HashSet<String>, now: i64, grace: i64, only: Option<&HashSet<String>>) -> InlayPlan {
    let mut p = InlayPlan::default();
    for f in files {
        if keep.contains(&f.id) {
            continue;
        }
        if let Some(o) = only {
            if !o.contains(&f.id) {
                continue;
            }
        }
        if grace > 0 && (now as f64) - f.mtime_ms <= grace as f64 {
            p.recent_bytes += f.size;
            p.recent.push(f.clone());
            continue;
        }
        p.bytes += f.size;
        p.victims.push(f.clone());
    }
    p
}

/// `archiveInlayRefsFields(character)` (also written by `archive::store_row`).
pub fn archive_inlay_refs_fields(character: &Value) -> (Value, Value) {
    let refs = archive::deep_inlay_refs(character);
    (Value::from(refs.into_iter().map(Value::from).collect::<Vec<_>>()), Value::Num(ARCHIVE_INLAY_REFS_VERSION))
}

pub fn has_full_inlay_refs(meta: &Value) -> bool {
    meta.get("inlayRefsVersion").as_f64() == Some(ARCHIVE_INLAY_REFS_VERSION) && meta.get("inlayRefsAll").is_arr()
}

/// archiveInlayIds: inlay ids an index row vouches for; None = it carries none.
pub fn archive_inlay_ids(meta: &Value) -> Option<Vec<String>> {
    let mut ids: Vec<String> = Vec::new();
    let add = |s: &str, ids: &mut Vec<String>| {
        if !ids.iter().any(|x| x == s) {
            ids.push(s.to_string());
        }
    };
    let refs = meta.get("inlayRefs");
    let has_chat = refs.truthy() && refs.is_object_like();
    if let Some(o) = refs.as_obj().filter(|_| has_chat) {
        for (id, count) in o.iter() {
            if matches!(count, Value::Num(n) if *n > 0.0) {
                add(id.as_str(), &mut ids);
            }
        }
    }
    let full = has_full_inlay_refs(meta);
    if !has_chat && !full {
        return None;
    }
    if full {
        for v in meta.get("inlayRefsAll").as_arr().unwrap() {
            if let Some(s) = v.as_str() {
                add(s, &mut ids);
            }
        }
    }
    Some(ids)
}

#[derive(Clone, Debug)]
pub enum TargetKind {
    Archived(Value),
    Live(Value, usize),
    Leftover,
}

#[derive(Clone, Debug)]
pub struct TrashTarget {
    pub cha_id: String,
    pub kind: TargetKind,
}

/// planTrashTargets.
pub fn plan_trash_targets(cha_ids: &Value, characters: &[Value], stubs: &[Value], has_leftover: &dyn Fn(&str) -> bool) -> (Vec<TrashTarget>, Vec<(String, &'static str)>) {
    let mut targets = Vec::new();
    let mut skipped = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    for v in cha_ids.as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        let Some(id) = v.as_str().filter(|s| !s.is_empty()) else { continue };
        if !seen.insert(id.to_string()) {
            continue;
        }
        let stub = stubs.iter().find(|s| s.get("chaId").as_str() == Some(id));
        let index = characters.iter().position(|c| c.get("chaId").as_str() == Some(id));
        let live = index.map(|i| &characters[i]);
        match (stub, live) {
            (Some(_), Some(_)) => skipped.push((id.to_string(), "conflict")),
            (Some(s), None) => {
                let t = s.get("trashedAt").as_f64();
                if matches!(t, Some(t) if t.is_finite() && t > 0.0) {
                    targets.push(TrashTarget { cha_id: id.into(), kind: TargetKind::Archived(s.clone()) });
                } else {
                    skipped.push((id.to_string(), "not-trashed"));
                }
            }
            (None, Some(c)) => {
                if c.get("trashTime").truthy() {
                    targets.push(TrashTarget { cha_id: id.into(), kind: TargetKind::Live(c.clone(), index.unwrap()) });
                } else {
                    skipped.push((id.to_string(), "not-trashed"));
                }
            }
            (None, None) => {
                if has_leftover(id) {
                    targets.push(TrashTarget { cha_id: id.into(), kind: TargetKind::Leftover });
                } else {
                    skipped.push((id.to_string(), "not-found"));
                }
            }
        }
    }
    (targets, skipped)
}

/// buildKeepDb: the database once the targets are gone (indices kept).
pub fn build_keep_db(db: &Value, target_ids: &HashSet<String>, stubs: &[Value]) -> Value {
    let mut out = db.clone();
    let chars: Vec<Value> = db
        .get("characters")
        .as_arr()
        .map(|a| a.iter().map(|c| if c.truthy() && c.get("chaId").as_str().map(|i| target_ids.contains(i)).unwrap_or(false) { Value::Null } else { c.clone() }).collect())
        .unwrap_or_default();
    out.set("characters", Value::from(chars));
    out.set(
        "nodeOnlyArchivedCharacters",
        Value::from(stubs.iter().filter(|s| !target_ids.contains(s.get("chaId").as_str().unwrap_or(""))).cloned().collect::<Vec<_>>()),
    );
    out
}

fn row_id(meta: &Value) -> String {
    format!("{}/{}", crate::jsjson::to_js_string(meta.get("chaId")), crate::jsjson::to_js_string(meta.get("archivedAt")))
}

/// addArchiveKeepRefs (fails closed).
pub fn add_archive_keep_refs(
    metas: &[Value],
    stubs: &[Value],
    has_payload: &dyn Fn(&str, &Value) -> bool,
    exclude: &HashSet<String>,
    assets: &mut HashSet<String>,
    mut inlays: Option<&mut HashSet<String>>,
) -> Result<(), String> {
    let is_ex = |v: &Value| v.as_str().map(|s| exclude.contains(s)).unwrap_or(false);
    let referenced: Vec<String> = stubs.iter().filter(|s| !is_ex(s.get("chaId"))).map(row_id).collect();
    let mut indexed: HashSet<String> = HashSet::new();
    for meta in metas {
        if is_ex(meta.get("chaId")) {
            continue;
        }
        let rid = row_id(meta);
        indexed.insert(rid.clone());
        if referenced.contains(&rid) && !has_payload(meta.get("chaId").as_str().unwrap_or(""), meta.get("archivedAt")) {
            let name = meta.get("name").as_str().filter(|n| !n.is_empty()).map(str::to_string).unwrap_or(rid.clone());
            return Err(format!("deactivated character payload missing: {name}"));
        }
        for r in meta.get("assetRefs").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
            let b = vbase(r);
            if !b.is_empty() {
                assets.insert(b);
            }
        }
        if let Some(set) = inlays.as_deref_mut() {
            let Some(ids) = archive_inlay_ids(meta) else { return Err(format!("archive index lacks inlay references: {rid}")) };
            set.extend(ids);
        }
    }
    for rid in &referenced {
        if !indexed.contains(rid) {
            return Err(format!("deactivated character index missing: {rid}"));
        }
    }
    Ok(())
}

/// findMissingAssetRefs: `/^[\w-]+\.\w+$/` names with no stored row.
pub fn find_missing_asset_refs<'a>(refs: impl IntoIterator<Item = &'a String>, names: &HashSet<String>) -> Vec<String> {
    let word = |c: char| c.is_ascii_alphanumeric() || c == '_';
    let file_like = |n: &str| match n.rsplit_once('.') {
        Some((a, b)) => !a.is_empty() && !b.is_empty() && a.chars().all(|c| word(c) || c == '-') && b.chars().all(word),
        None => false,
    };
    refs.into_iter().filter(|n| file_like(n) && !names.contains(*n)).cloned().collect()
}

/// encodeBackupEntry size.
pub fn backup_entry_bytes(name: &str, size: u64) -> u64 {
    8 + name.len() as u64 + size
}

fn clamp_interval_hours(v: &Value) -> f64 {
    let n = crate::jscoerce::js_number(v);
    if !n.is_finite() {
        return 24.0;
    }
    crate::jscoerce::js_round(n).clamp(1.0, 24.0 * 30.0)
}

/// A JS number as JSON (integral doubles print without ".0", like JSON.stringify).
pub fn jnum(x: f64) -> serde_json::Value {
    if x.fract() == 0.0 && x.abs() < 9.0e15 {
        json!(x as i64)
    } else {
        json!(x)
    }
}

// ── reference sources (server.cjs) ──────────────────────────────────────────

fn kv_err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// listArchiveMetas: every index row (throws on a malformed key or row).
pub fn list_archive_metas(kv: &Kv) -> Result<Vec<Value>, String> {
    let mut out = Vec::new();
    for key in kv.list(Some(archive::META_PREFIX)).map_err(kv_err)? {
        let Some((cha, at)) = archive::parse_row_key(&key, archive::META_PREFIX) else {
            return Err(format!("archive index key malformed: {key}"));
        };
        let Some(raw) = kv.get(&key).map_err(kv_err)? else { continue };
        let meta = crate::jsjson::parse(&raw).map_err(|e| e.to_string())?;
        let ok = meta.is_obj() && meta.get("chaId").as_str() == Some(cha.as_str()) && meta.get("archivedAt").as_f64() == Some(at as f64) && meta.get("assetRefs").is_arr();
        if !ok {
            return Err(format!("archive index malformed: {cha}/{at}"));
        }
        out.push(meta);
    }
    Ok(out)
}

pub fn has_archive_payload(kv: &Kv, cha: &str, at: &Value) -> bool {
    let Some(at) = at.as_f64() else { return false };
    kv.size(&archive::row_key(cha, at as i64)).ok().flatten().unwrap_or(0) > 0
}

/// addArchivedCharacterRefs.
pub fn add_archived_character_refs(set: &mut HashSet<String>, db: &Value, kv: &Kv) -> Result<(), String> {
    let stubs = archive::archived_stubs(db);
    let metas = list_archive_metas(kv)?;
    add_archive_keep_refs(&metas, &stubs, &|c, at| has_archive_payload(kv, c, at), &HashSet::new(), set, None)
}

/// addLiveManifestRefs (fails closed on an unverifiable manifest).
pub fn add_live_manifest_refs(set: &mut HashSet<String>, db: &Value, ctx: &DbCtx) -> Result<(), String> {
    let mut ids: Vec<String> = Vec::new();
    let mut add_owner = |kind: &str, owner: String, descriptor: &Value, inline: &Value| -> Result<(), String> {
        let has_desc = descriptor.truthy() && descriptor.get("id").as_str().is_some();
        if !has_desc && !inline.as_arr().map(|a| !a.is_empty()).unwrap_or(false) {
            return Ok(());
        }
        if has_desc {
            ids.push(descriptor.get("id").as_str().unwrap().to_string());
        }
        if let Some(live) = ctx.manifests.live_descriptor(kind, &owner).map_err(|e| e.to_string())? {
            if let Some(id) = live.get("id").as_str() {
                ids.push(id.to_string());
            }
        }
        Ok(())
    };
    use crate::asset_manifest::{character_owner_id, module_owner_id, persona_owner_id};
    let owner_of = |m: &Value, fallback: String| {
        let o = m.get("ownerId");
        if o.truthy() {
            crate::jsjson::to_js_string(o)
        } else {
            fallback
        }
    };
    for (i, m) in db.get("modules").as_arr().map(|a| a.as_slice()).unwrap_or(&[]).iter().enumerate() {
        if !m.truthy() {
            continue;
        }
        add_owner("module", owner_of(m.get("assetManifest"), module_owner_id(m, i)), m.get("assetManifest"), m.get("assets"))?;
    }
    for (i, c) in db.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]).iter().enumerate() {
        if !c.truthy() {
            continue;
        }
        add_owner("character", owner_of(c.get("additionalAssetManifest"), character_owner_id(c, i)), c.get("additionalAssetManifest"), c.get("additionalAssets"))?;
    }
    for (i, p) in db.get("personas").as_arr().map(|a| a.as_slice()).unwrap_or(&[]).iter().enumerate() {
        let e = p.get("embeddedModule");
        if !e.truthy() {
            continue;
        }
        add_owner("persona-module", owner_of(e.get("assetManifest"), persona_owner_id(p, i)), e.get("assetManifest"), e.get("assets"))?;
    }
    let mut seen = HashSet::new();
    for id in ids {
        if !seen.insert(id.clone()) {
            continue;
        }
        if ctx.manifests.verify(&id).is_none() {
            return Err(format!("Asset manifest verification failed: {id} (unreadable)"));
        }
        for item in ctx.manifests.load_items(&id).map_err(|e| e.to_string())?.map(|a| a.to_vec()).unwrap_or_default() {
            let b = vbase(item.at(1));
            if !b.is_empty() {
                set.insert(b);
            }
        }
    }
    Ok(())
}

/// collectPluginStorageAssetRefs.
pub fn plugin_storage_asset_refs(kv: &Kv) -> HashSet<String> {
    let mut set = HashSet::new();
    let mut keys = kv.list(Some("cache/plugin-storage/")).unwrap_or_default();
    keys.extend(kv.list(Some(crate::plugin_storage::PREFIX)).unwrap_or_default());
    for k in keys {
        if let Ok(Some(raw)) = kv.get(&k) {
            for r in crate::backup::asset_refs_in_text(&String::from_utf8_lossy(&raw)) {
                let b = basename(&r);
                if !b.is_empty() {
                    set.insert(b);
                }
            }
        }
    }
    set
}

pub fn uncleanable(db: &Value) -> HashSet<String> {
    crate::backup::uncleanable_set(db, true)
}

fn list_assets(kv: &Kv, prefix: &str) -> Result<Vec<AssetRow>, String> {
    Ok(kv.list_with_sizes(prefix).map_err(kv_err)?.into_iter().map(|(key, size)| AssetRow { key, size }).collect())
}

fn decode_raw(raw: Vec<u8>) -> Result<Value, String> {
    crate::risusave::decode(&Bytes::from(raw), &crate::risusave::DecodeOptions::default()).map_err(|e| e.0)
}

/// isNewSaveWithNothingToSweep.
fn new_save_nothing_to_sweep(db: &Value, kv: &Kv, include_assets: bool, include_remotes: bool, assets: usize) -> bool {
    if !db.is_obj() || db.has("characters") {
        return false;
    }
    if include_assets && assets > 0 {
        return false;
    }
    if include_remotes && !kv.list(Some("remotes/")).unwrap_or_default().is_empty() {
        return false;
    }
    true
}

#[derive(Default)]
pub struct Sweep {
    pub assets_deleted: usize,
    pub remotes_deleted: usize,
    pub bytes: i64,
    pub scanned: usize,
}

/// computeAssetSweep (call inside the storage queue). Err = `{error}`.
pub fn compute_asset_sweep(ctx: &DbCtx, st: &mut DbState, include_assets: bool, grace_ms: i64, include_remotes: bool, label: &str) -> Result<Sweep, String> {
    let kv = &ctx.kv;
    let assets = if include_assets { list_assets(kv, "assets/")? } else { Vec::new() };
    let mut keep: HashSet<String> = HashSet::new();
    let db: Value;
    if include_assets {
        ctx.flush_pending(st).map_err(|e| e.to_string())?;
        let Some(raw) = ctx.doc.read_encoded().map_err(kv_err)? else { return Err("No database blob".into()) };
        db = decode_raw(raw)?;
        if new_save_nothing_to_sweep(&db, kv, include_assets, include_remotes, assets.len()) {
            return Ok(Sweep::default());
        }
        if !db.get("characters").is_arr() {
            return Err("Database decode failed".into());
        }
        keep.extend(uncleanable(&db));
        add_live_manifest_refs(&mut keep, &db, ctx).map_err(|e| format!("Manifest reference scan failed — refusing to purge: {e}"))?;
        add_archived_character_refs(&mut keep, &db, kv).map_err(|e| format!("Deactivated-character reference scan failed — refusing to purge: {e}"))?;
        if keep.is_empty() && !assets.is_empty() {
            return Err("Reference scan produced no references — refusing to purge".into());
        }
        keep.extend(plugin_storage_asset_refs(kv));
    } else {
        if !ctx.load_cache_if_missing(st, false).map_err(|e| e.to_string())? {
            return Err("No database blob".into());
        }
        db = st.cache.clone().unwrap_or(Value::Undefined);
        if new_save_nothing_to_sweep(&db, kv, include_assets, include_remotes, assets.len()) {
            return Ok(Sweep::default());
        }
        if !db.get("characters").is_arr() {
            return Err("Database decode failed".into());
        }
    }
    let now = crate::auth::now_ms();
    let upd = |k: &str| kv.updated_at(k).ok().flatten().unwrap_or(0);
    let asset_victims: Vec<AssetRow> = assets
        .iter()
        .filter(|it| !keep.contains(&basename(&it.key)) && !(grace_ms > 0 && now - upd(&it.key) <= grace_ms))
        .cloned()
        .collect();
    let mut remote_victims: Vec<AssetRow> = Vec::new();
    let mut meta_creates: Vec<String> = Vec::new();
    let mut remotes_scanned = 0;
    if include_remotes {
        let mut ids: HashSet<String> = db.get("characters").as_arr().unwrap().iter().filter_map(|c| c.get("chaId").as_str().filter(|s| !s.is_empty()).map(str::to_string)).collect();
        for s in archive::archived_stubs(&db) {
            if let Some(c) = s.get("chaId").as_str() {
                ids.insert(c.to_string());
            }
        }
        let rows = list_assets(kv, "remotes/")?;
        let by_key: std::collections::HashMap<&str, &AssetRow> = rows.iter().map(|r| (r.key.as_str(), r)).collect();
        for it in &rows {
            if it.key.ends_with(".meta") {
                continue;
            }
            remotes_scanned += 1;
            let base = basename(&it.key);
            let Some(cha) = base.strip_suffix(".local.bin") else { continue };
            if ids.contains(cha) {
                continue;
            }
            let meta_key = format!("{}.meta", it.key);
            let Some(meta) = by_key.get(meta_key.as_str()) else {
                meta_creates.push(meta_key);
                continue;
            };
            let last_used = kv
                .get(&meta_key)
                .ok()
                .flatten()
                .and_then(|b| crate::jsjson::parse(&b).ok())
                .map(|v| crate::jscoerce::js_number(v.get("lastUsed")))
                .filter(|n| n.is_finite());
            let newest = (upd(&it.key) as f64).max(last_used.unwrap_or(0.0));
            if (now as f64) - newest > AUTO_SWEEP_GRACE_MS as f64 {
                remote_victims.push(it.clone());
                remote_victims.push((*meta).clone());
            }
        }
        for it in &rows {
            if let Some(rk) = it.key.strip_suffix(".meta") {
                if !by_key.contains_key(rk) {
                    remote_victims.push(it.clone());
                }
            }
        }
    }
    let threshold = kv.threshold();
    let stamp = crate::jsjson::to_vec(&crate::jsobj! {"lastUsed" => now as f64});
    kv.tx(|c| {
        for k in &meta_creates {
            crate::kv::raw::set(c, k, &stamp, threshold)?;
        }
        for it in asset_victims.iter().chain(remote_victims.iter()) {
            crate::kv::raw::del(c, &it.key)?;
        }
        Ok(())
    })
    .map_err(kv_err)?;
    let bytes: i64 = asset_victims.iter().chain(remote_victims.iter()).map(|i| i.size).sum();
    if !asset_victims.is_empty() || !remote_victims.is_empty() {
        if let Err(e) = kv.checkpoint("TRUNCATE") {
            log::warn!("[{label}] checkpoint failed: {e}");
        }
    }
    Ok(Sweep { assets_deleted: asset_victims.len(), remotes_deleted: remote_victims.len(), bytes, scanned: assets.len() + remotes_scanned })
}

/// listOrphanArchiveRows: (payload rows (key, size), meta keys, bytes).
pub fn orphan_archive_rows(kv: &Kv, db: &Value, grace_ms: i64) -> Result<(Vec<(String, i64)>, Vec<String>, i64), String> {
    let referenced: HashSet<String> = archive::archived_stubs(db).iter().map(row_id).collect();
    let youngest = crate::auth::now_ms() - grace_ms;
    let mut payloads = Vec::new();
    let mut bytes = 0;
    for key in kv.list(Some(archive::PREFIX)).map_err(kv_err)? {
        if let Some((c, at)) = archive::parse_row_key(&key, archive::PREFIX) {
            if referenced.contains(&format!("{c}/{at}")) || at > youngest {
                continue;
            }
        }
        let size = kv.size(&key).map_err(kv_err)?.unwrap_or(0);
        bytes += size;
        payloads.push((key, size));
    }
    let mut metas = Vec::new();
    for key in kv.list(Some(archive::META_PREFIX)).map_err(kv_err)? {
        if let Some((c, at)) = archive::parse_row_key(&key, archive::META_PREFIX) {
            if referenced.contains(&format!("{c}/{at}")) || at > youngest {
                continue;
            }
        }
        metas.push(key);
    }
    Ok((payloads, metas, bytes))
}

pub fn archive_orphan_grace_ms(s: &AppState) -> i64 {
    s.cfg.env.get("POCKETRISU_ARCHIVE_ORPHAN_GRACE_MS").and_then(|v| v.trim().parse::<f64>().ok()).map(|v| v as i64).unwrap_or(600_000)
}

// ── planning (inside the storage queue) ─────────────────────────────────────

fn decode_live_db(ctx: &DbCtx, st: &mut DbState) -> Result<Value, String> {
    ctx.flush_pending(st).map_err(|e| e.to_string())?;
    let Some(raw) = ctx.doc.read_encoded().map_err(kv_err)? else { return Err("No database blob".into()) };
    let db = decode_raw(raw)?;
    if db.is_obj() && !db.has("characters") && ctx.kv.list(Some("assets/")).map_err(kv_err)?.is_empty() && ctx.kv.list(Some("archive/")).map_err(kv_err)?.is_empty() {
        let mut d = db.clone();
        d.set("characters", Value::new_arr());
        return Ok(d);
    }
    if !db.is_obj() || !db.get("characters").is_arr() {
        return Err("Database decode failed".into());
    }
    Ok(db)
}

fn inlay_rows(save: &std::path::Path) -> Vec<InlayRow> {
    let store = crate::inlays::InlayStore::new(save);
    let Ok(list) = store.list() else { return Vec::new() };
    list.into_iter()
        .map(|e| {
            let side = store.sidecar_path(&e.id).ok().and_then(|p| std::fs::metadata(p).ok()).map(|m| m.len()).unwrap_or(0);
            InlayRow { size: e.size + side, mtime_ms: e.mtime_ms, id: e.id }
        })
        .collect()
}

/// The gallery and garbage collector must agree about unsent attachments.
pub(crate) fn visit_draft_inlays(kv: &Kv, exclude: &HashSet<String>, mut visit: impl FnMut(&str)) -> Result<(), String> {
    kv.visit_drafts(|cha, raw| {
        if !exclude.contains(cha) {
            archive::inlay_refs_in(&String::from_utf8_lossy(raw), &mut visit);
        }
    })
    .map_err(|e| e.to_string())
}

fn inlay_keep_set(ctx: &DbCtx, st: &mut DbState, keep_db: &Value, exclude: &HashSet<String>, stubs: &[Value]) -> Result<HashSet<String>, String> {
    ctx.ensure_chat_store(st).map_err(|e| e.to_string())?;
    let mut keep = HashSet::new();
    collect_inlay_refs(keep_db, &mut keep);
    if let Some(store) = &st.chat_store {
        for (cha, chats) in store {
            if exclude.contains(cha) {
                continue;
            }
            for chat in chats.values() {
                collect_inlay_refs(chat, &mut keep);
            }
        }
    }
    let metas = list_archive_metas(&ctx.kv)?;
    add_archive_keep_refs(&metas, stubs, &|c, at| has_archive_payload(&ctx.kv, c, at), exclude, &mut HashSet::new(), Some(&mut keep))?;
    visit_draft_inlays(&ctx.kv, exclude, |id| {
        keep.insert(id.to_string());
    })?;
    Ok(keep)
}

fn asset_keep_set(ctx: &DbCtx, keep_db: &Value, exclude: &HashSet<String>, stubs: &[Value], asset_rows: usize) -> Result<HashSet<String>, String> {
    let mut keep = uncleanable(keep_db);
    add_live_manifest_refs(&mut keep, keep_db, ctx)?;
    if exclude.is_empty() {
        add_archived_character_refs(&mut keep, keep_db, &ctx.kv)?;
    } else {
        let metas = list_archive_metas(&ctx.kv)?;
        add_archive_keep_refs(&metas, stubs, &|c, at| has_archive_payload(&ctx.kv, c, at), exclude, &mut keep, None)?;
    }
    let has_owners = keep_db.get("characters").as_arr().map(|a| a.iter().any(|c| c.truthy())).unwrap_or(false)
        || keep_db.get("nodeOnlyArchivedCharacters").as_arr().map(|a| !a.is_empty()).unwrap_or(false);
    if keep.is_empty() && asset_rows > 0 && has_owners {
        return Err("Reference scan produced no references — refusing to purge".into());
    }
    keep.extend(plugin_storage_asset_refs(&ctx.kv));
    Ok(keep)
}

#[derive(Clone, Debug)]
pub struct Unreadable {
    pub cha_id: String,
    pub archived_at: Value,
    pub name: String,
    pub error: String,
}

/// upgradeArchiveMetas over kv: rows without version-2 refs are rewritten from
/// their payload; an undecodable payload is reported, never guessed at.
pub fn upgrade_archive_metas(kv: &Kv, metas: Vec<Value>) -> (Vec<Value>, Vec<Unreadable>, usize) {
    let mut out = Vec::new();
    let mut unreadable = Vec::new();
    let mut upgraded = 0;
    for meta in metas {
        if has_full_inlay_refs(&meta) {
            out.push(meta);
            continue;
        }
        let cha = meta.get("chaId").as_str().unwrap_or("").to_string();
        let at = meta.get("archivedAt").as_f64().unwrap_or(0.0) as i64;
        let decoded = archive::decode_payload(kv, &cha, at);
        let character = match decoded {
            Err(e) => {
                unreadable.push(Unreadable { cha_id: cha, archived_at: meta.get("archivedAt").clone(), name: meta.get("name").as_str().unwrap_or("").to_string(), error: e });
                out.push(meta);
                continue;
            }
            Ok(None) => {
                out.push(meta);
                continue;
            }
            Ok(Some((p, _))) => p.get("character").clone(),
        };
        if !character.truthy() {
            out.push(meta);
            continue;
        }
        let mut refs: Vec<Value> = meta.get("assetRefs").as_arr().cloned().unwrap_or_default();
        for r in archive::character_asset_refs(&character) {
            let v = Value::from(r.as_str());
            if !refs.iter().any(|x| x.deep_eq(&v)) {
                refs.push(v);
            }
        }
        // `new Set([...old, ...new])`: duplicates already among the old refs collapse too.
        let mut uniq: Vec<Value> = Vec::new();
        for r in refs {
            if !uniq.iter().any(|x| x.deep_eq(&r)) {
                uniq.push(r);
            }
        }
        let (all, ver) = archive_inlay_refs_fields(&character);
        let mut next = meta.clone();
        next.set("assetRefs", Value::from(uniq));
        next.set("inlayRefsAll", all);
        next.set("inlayRefsVersion", ver);
        if let Err(e) = kv.set(&archive::meta_key(&cha, at), &crate::jsjson::to_vec(&next)) {
            log::warn!("[DataCare] archive index upgrade not saved for {cha}/{at}: {e}");
        }
        upgraded += 1;
        out.push(next);
    }
    (out, unreadable, upgraded)
}

fn prepare_archive_metas(ctx: &DbCtx) -> Result<Vec<Unreadable>, String> {
    let metas = list_archive_metas(&ctx.kv)?;
    let (_, unreadable, upgraded) = upgrade_archive_metas(&ctx.kv, metas);
    if upgraded > 0 {
        log::info!("[DataCare] archive index upgraded: {upgraded} row(s)");
    }
    for u in &unreadable {
        log::warn!("[DataCare] archive row unreadable, inlays kept this run: {}/{}: {}", u.cha_id, crate::jsjson::to_js_string(&u.archived_at), u.error);
    }
    Ok(unreadable)
}

fn blocked_summary(u: &[Unreadable]) -> (usize, Vec<String>) {
    (u.len(), u.iter().take(5).map(|x| if x.name.is_empty() { x.cha_id.clone() } else { x.name.clone() }).collect())
}

pub struct OrphanPlan {
    pub db: Value,
    pub assets: AssetPlan,
    pub inlays: InlayPlan,
    pub archive: (Vec<(String, i64)>, Vec<String>, i64),
    pub unreadable: Vec<Unreadable>,
}

fn plan_orphans(ctx: &DbCtx, st: &mut DbState, save: &std::path::Path, grace_archive: i64) -> Result<OrphanPlan, String> {
    let unreadable = prepare_archive_metas(ctx)?;
    let db = decode_live_db(ctx, st)?;
    let stubs = archive::archived_stubs(&db);
    let keep_db = build_keep_db(&db, &HashSet::new(), &stubs);
    let assets = list_assets(&ctx.kv, "assets/")?;
    let keep_assets = asset_keep_set(ctx, &keep_db, &HashSet::new(), &stubs, assets.len())?;
    let kv = &ctx.kv;
    let asset_plan = plan_assets(&assets, &keep_assets, crate::auth::now_ms(), AUTO_SWEEP_GRACE_MS, &|k| kv.updated_at(k).ok().flatten().unwrap_or(0), None);
    let blocked = !unreadable.is_empty();
    let no_owners = db.get("characters").as_arr().map(|a| a.is_empty()).unwrap_or(true) && stubs.is_empty();
    let files = if blocked || no_owners { Vec::new() } else { inlay_rows(save) };
    let keep_inlays = if blocked { HashSet::new() } else { inlay_keep_set(ctx, st, &keep_db, &HashSet::new(), &stubs)? };
    let inlay_plan = plan_inlays(&files, &keep_inlays, crate::auth::now_ms(), AUTO_SWEEP_GRACE_MS, None);
    let archive_rows = orphan_archive_rows(&ctx.kv, &db, grace_archive)?;
    Ok(OrphanPlan { db, assets: asset_plan, inlays: inlay_plan, archive: archive_rows, unreadable })
}

fn summarize_orphans(p: &OrphanPlan) -> serde_json::Value {
    let (blocked, names) = blocked_summary(&p.unreadable);
    json!({
        "ok": true,
        "assets": {"count": p.assets.victims.len(), "bytes": p.assets.bytes, "recentCount": p.assets.recent.len(), "recentBytes": p.assets.recent_bytes},
        "inlays": {"count": p.inlays.victims.len(), "bytes": p.inlays.bytes, "recentCount": p.inlays.recent.len(), "recentBytes": p.inlays.recent_bytes, "blocked": blocked, "blockedNames": names},
        "archive": {"count": p.archive.0.len(), "bytes": p.archive.2},
        "graceDays": jnum(crate::jscoerce::js_round(AUTO_SWEEP_GRACE_MS as f64 / 86_400_000.0)),
    })
}

fn delete_inlays(ctx: &DbCtx, save: &std::path::Path, ids: &[String], job: Option<&crate::progress::Job>) -> usize {
    let store = crate::inlays::InlayStore::new(save);
    let mut deleted = 0;
    for (i, id) in ids.iter().enumerate() {
        let r = store.delete(id).and_then(|_| ctx.kv.del(&format!("inlay_meta/{id}")).map_err(std::io::Error::other)).and_then(|_| ctx.kv.del(&format!("inlay_info/{id}")).map_err(std::io::Error::other));
        match r {
            Ok(()) => deleted += 1,
            Err(e) => log::warn!("[DataCare] inlay delete failed {id}: {e}"),
        }
        if let Some(j) = job {
            j.update(Some((i + 1) as f64), None, None);
        }
    }
    deleted
}

pub struct TrashPlan {
    pub targets: Vec<TrashTarget>,
    pub skipped: Vec<(String, &'static str)>,
    pub assets: AssetPlan,
    pub inlays: InlayPlan,
    pub shared_assets: usize,
    pub draft_keys: Vec<String>,
    pub remote_rows: Vec<AssetRow>,
    pub archive_payload_keys: Vec<String>,
    pub archive_meta_keys: Vec<String>,
    pub archive_bytes: i64,
    pub chats: f64,
    pub unreadable: Vec<Unreadable>,
}

fn plan_trash(ctx: &DbCtx, st: &mut DbState, save: &std::path::Path, cha_ids: &Value) -> Result<TrashPlan, String> {
    let unreadable = prepare_archive_metas(ctx)?;
    let blocked = !unreadable.is_empty();
    let db = decode_live_db(ctx, st)?;
    ctx.ensure_chat_store(st).map_err(|e| e.to_string())?;
    let stubs = archive::archived_stubs(&db);
    let kv = &ctx.kv;
    let chars: Vec<Value> = db.get("characters").as_arr().cloned().unwrap_or_default();
    let leftover = |id: &str| {
        !kv.list(Some(&format!("{}{id}/", archive::PREFIX))).unwrap_or_default().is_empty() || !kv.list(Some(&format!("{}{id}/", archive::META_PREFIX))).unwrap_or_default().is_empty()
    };
    let (targets, skipped) = plan_trash_targets(cha_ids, &chars, &stubs, &leftover);
    let target_ids: HashSet<String> = targets.iter().map(|t| t.cha_id.clone()).collect();
    let keep_db = build_keep_db(&db, &target_ids, &stubs);
    let assets = list_assets(kv, "assets/")?;
    let keep_assets = asset_keep_set(ctx, &keep_db, &target_ids, &stubs, assets.len())?;
    let keep_inlays = if blocked { HashSet::new() } else { inlay_keep_set(ctx, st, &keep_db, &target_ids, &stubs)? };

    let mut target_assets: HashSet<String> = HashSet::new();
    let mut target_inlays: HashSet<String> = HashSet::new();
    for meta in list_archive_metas(kv)?.iter().filter(|m| m.get("chaId").as_str().map(|c| target_ids.contains(c)).unwrap_or(false)) {
        for r in meta.get("assetRefs").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
            let b = vbase(r);
            if !b.is_empty() {
                target_assets.insert(b);
            }
        }
        target_inlays.extend(archive_inlay_ids(meta).unwrap_or_default());
    }
    let mut chats = 0.0;
    for t in &targets {
        match &t.kind {
            TargetKind::Archived(stub) => {
                let b = vbase(stub.get("image"));
                if !b.is_empty() {
                    target_assets.insert(b);
                }
                let n = crate::jscoerce::js_number(stub.get("chatCount"));
                chats += if n.is_nan() || n == 0.0 { 0.0 } else { n };
            }
            TargetKind::Live(c, index) => {
                let solo_chars: Vec<Value> = chars.iter().enumerate().map(|(i, x)| if i == *index { x.clone() } else { Value::Null }).collect();
                let solo = crate::jsobj! {"characters" => Value::from(solo_chars)};
                target_assets.extend(uncleanable(&solo));
                add_live_manifest_refs(&mut target_assets, &solo, ctx)?;
                collect_inlay_refs(c, &mut target_inlays);
                if let Some(live) = st.chat_store.as_ref().and_then(|s| s.get(&t.cha_id)) {
                    for chat in live.values() {
                        collect_inlay_refs(chat, &mut target_inlays);
                    }
                }
                chats += c.get("chats").as_arr().map(|a| a.len()).unwrap_or(0) as f64;
            }
            TargetKind::Leftover => {}
        }
    }
    let now = crate::auth::now_ms();
    let asset_plan = plan_assets(&assets, &keep_assets, now, TRASH_PURGE_GRACE_MS, &|k| kv.updated_at(k).ok().flatten().unwrap_or(0), Some(&target_assets));
    let files = if blocked { Vec::new() } else { inlay_rows(save) };
    let inlay_plan = plan_inlays(&files, &keep_inlays, now, TRASH_PURGE_GRACE_MS, Some(&target_inlays));
    let stored: HashSet<String> = assets.iter().map(|a| basename(&a.key)).collect();
    let shared = target_assets.iter().filter(|b| keep_assets.contains(*b) && stored.contains(*b)).count();

    let mut draft_keys = Vec::new();
    let mut remote_rows = Vec::new();
    let (mut pk, mut mk, mut ab) = (Vec::new(), Vec::new(), 0i64);
    let remotes = list_assets(kv, "remotes/")?;
    for t in &targets {
        draft_keys.extend(kv.list(Some(&format!("drafts/{}/", t.cha_id))).map_err(kv_err)?);
        for r in &remotes {
            if basename(&r.key).starts_with(&format!("{}.local.bin", t.cha_id)) {
                remote_rows.push(r.clone());
            }
        }
        let payload_keys = kv.list(Some(&format!("{}{}/", archive::PREFIX, t.cha_id))).map_err(kv_err)?;
        for k in &payload_keys {
            ab += kv.size(k).map_err(kv_err)?.unwrap_or(0);
        }
        pk.extend(payload_keys);
        mk.extend(kv.list(Some(&format!("{}{}/", archive::META_PREFIX, t.cha_id))).map_err(kv_err)?);
    }
    Ok(TrashPlan {
        targets,
        skipped,
        assets: asset_plan,
        inlays: inlay_plan,
        shared_assets: shared,
        draft_keys,
        remote_rows,
        archive_payload_keys: pk,
        archive_meta_keys: mk,
        archive_bytes: ab,
        chats,
        unreadable,
    })
}

fn summarize_trash(p: &TrashPlan) -> serde_json::Map<String, serde_json::Value> {
    let (blocked, names) = blocked_summary(&p.unreadable);
    let v = json!({
        "characters": p.targets.len(),
        "skipped": p.skipped.iter().map(|(c, r)| json!({"chaId": c, "reason": r})).collect::<Vec<_>>(),
        "chats": jnum(p.chats),
        "archive": {"count": p.archive_payload_keys.len(), "bytes": p.archive_bytes},
        "assets": {"count": p.assets.victims.len(), "bytes": p.assets.bytes, "recentCount": p.assets.recent.len()},
        "inlays": {"count": p.inlays.victims.len(), "bytes": p.inlays.bytes, "recentCount": p.inlays.recent.len(), "blocked": blocked, "blockedNames": names},
        "drafts": {"count": p.draft_keys.len()},
        "remotes": {"count": p.remote_rows.len(), "bytes": p.remote_rows.iter().map(|r| r.size).sum::<i64>()},
        "sharedAssetsKept": p.shared_assets,
    });
    v.as_object().cloned().unwrap()
}

// ── backup self-test ────────────────────────────────────────────────────────

pub struct Maint {
    running: tokio::sync::Mutex<()>,
    is_running: AtomicBool,
}

fn read_json_kv(kv: &Kv, key: &str) -> Value {
    kv.get(key).ok().flatten().and_then(|b| crate::jsjson::parse(&b).ok()).unwrap_or(Value::Null)
}

fn read_settings(kv: &Kv) -> (bool, f64) {
    let s = read_json_kv(kv, SELFTEST_SETTINGS_KEY);
    let enabled = s.get("enabled").as_bool().unwrap_or(true);
    let ih = s.get("intervalHours");
    let hours = clamp_interval_hours(if ih.is_nullish() { &Value::Num(24.0) } else { ih });
    (enabled, hours)
}

fn self_test_status(kv: &Kv, running: bool) -> serde_json::Value {
    let (enabled, hours) = read_settings(kv);
    let last = read_json_kv(kv, SELFTEST_LAST_KEY);
    let started = crate::jscoerce::js_number(last.get("startedAt"));
    let started = if started.is_finite() && started != 0.0 { started } else { 0.0 };
    let next = if enabled { jnum(started + hours * 3_600_000.0) } else { serde_json::Value::Null };
    json!({
        "settings": {"enabled": enabled, "intervalHours": jnum(hours)},
        "last": serde_json::from_slice::<serde_json::Value>(&crate::jsjson::to_vec(&last)).unwrap_or(serde_json::Value::Null),
        "running": running,
        "nextDueAt": next,
    })
}

async fn run_self_test(s: &AppState, m: &Maint, trigger: &str, progress_id: Option<String>) -> serde_json::Value {
    let _lock = m.running.lock().await;
    m.is_running.store(true, Ordering::SeqCst);
    let job = crate::progress::start("backup-selftest", progress_id.as_deref(), 0.0, "prepare");
    let started = crate::auth::now_ms();
    let mut r = json!({
        "ok": false, "trigger": trigger, "startedAt": started, "finishedAt": 0, "durationMs": 0,
        "entries": 0, "bytes": 0, "expectedBytes": 0, "dbBytes": 0, "dbDecoded": false,
        "characters": 0, "unreadableEntries": 0, "unreadableSample": [], "missingAssets": 0, "missingSample": [], "error": null
    });
    let outcome = self_test_body(s, &job, &mut r).await;
    match outcome {
        Ok(()) => {
            r["ok"] = json!(true);
            job.finish("done");
        }
        Err(e) => {
            r["error"] = json!(e);
            job.fail(&e);
        }
    }
    let fin = crate::auth::now_ms();
    r["finishedAt"] = json!(fin);
    r["durationMs"] = json!(fin - started);
    let kv = s.kv.clone();
    let text = r.to_string();
    if let Err(e) = tokio::task::spawn_blocking(move || kv.set(SELFTEST_LAST_KEY, text.as_bytes())).await.unwrap_or(Ok(())) {
        log::warn!("[DataCare] self-test result not saved: {e}");
    }
    if r["ok"] == true {
        log::info!("[DataCare] backup self-test ok: {} entries, {} bytes, {} missing asset(s)", r["entries"], r["bytes"], r["missingAssets"]);
    } else {
        log::warn!("[DataCare] backup self-test FAILED: {}", r["error"]);
    }
    m.is_running.store(false, Ordering::SeqCst);
    r
}

async fn self_test_body(s: &AppState, job: &crate::progress::Job, r: &mut serde_json::Value) -> Result<(), String> {
    if s.import_in_progress.load(Ordering::SeqCst) {
        return Err("A backup import is in progress".into());
    }
    // Memory: nothing big is held across the entry walk. The export DB is
    // checked first and only its length and the facts the result needs are
    // kept; rows and files are read through in 256 KiB pieces; cold storage
    // entries are decoded one at a time. The result is the same as Node's.
    let parts = s
        .with_db(|ctx, st| {
            ctx.flush_pending(st).map_err(|e| e.to_string())?;
            crate::backup::full_export_db_parts(ctx, st)
        })
        .await?;
    let Some((export_db, built)) = parts else { return Err("database.bin missing".into()) };
    let export_len = export_db.len() as u64;
    // `decodeRisuSave(exportDbValue)`. When the export path decoded the stored
    // blob itself to inline plugin rows / archived characters, the bytes are
    // that value's encoding, so its facts are read from the value instead of
    // decoding our own encoding again. Errors surface after the walk, where
    // Node reports them.
    let db_facts = tokio::task::spawn_blocking(move || -> Result<(usize, Vec<String>), String> {
        let decoded = match built {
            Some(v) => v,
            None => crate::risusave::decode(&export_db, &crate::risusave::DecodeOptions::default())
                .map_err(|e| format!("Database in the backup does not decode: {}", e.0))?,
        };
        drop(export_db);
        if !decoded.is_object_like() {
            return Err("Database in the backup does not decode".into());
        }
        let characters = decoded.get("characters").as_arr().map(|a| a.len()).unwrap_or(0);
        let mut refs: Vec<String> = uncleanable(&decoded).into_iter().collect();
        refs.sort();
        Ok((characters, refs))
    })
    .await
    .map_err(|e| e.to_string())?;
    let save = s.cfg.save_dir();
    let kv = s.kv.clone();
    let job2 = job.clone();
    let (entries_ok, bytes, expected, unreadable, sample, asset_names) = tokio::task::spawn_blocking(move || -> Result<_, String> {
        // Same entries /api/backup/export streams (full, nodeonly target).
        enum Src {
            File(std::path::PathBuf),
            Kv(String),
            /// Cold storage entry: its plain JSON was built (and dropped) to size it.
            Len(usize),
        }
        let mut entries: Vec<(String, Src, u64)> = Vec::new();
        let mut unreadable = 0usize;
        let mut sample: Vec<String> = Vec::new();
        let store = crate::inlays::InlayStore::new(&save);
        for e in store.list().unwrap_or_default() {
            match std::fs::metadata(&e.path) {
                Ok(md) => entries.push((format!("inlay/{}.{}", e.id, e.ext), Src::File(e.path.clone()), md.len())),
                Err(_) => {
                    unreadable += 1;
                    sample.push(format!("inlay/{}", e.id));
                }
            }
            if let Ok(p) = store.sidecar_path(&e.id) {
                if let Ok(md) = std::fs::metadata(&p) {
                    entries.push((format!("inlay_sidecar/{}", e.id), Src::File(p), md.len()));
                }
            }
        }
        for (k, size) in kv.list_with_sizes("inlay_meta/").map_err(kv_err)? {
            entries.push((k.clone(), Src::Kv(k), size.max(0) as u64));
        }
        let mut asset_names = HashSet::new();
        for (k, size) in kv.list_with_sizes("assets/").map_err(kv_err)? {
            let b = basename(&k);
            asset_names.insert(b.clone());
            entries.push((b, Src::Kv(k), size.max(0) as u64));
        }
        for key in crate::backup::cold_storage_keys(&kv)? {
            let e = crate::backup::cold_storage_entry(&kv, &key)?;
            entries.push((e.name, Src::Len(e.size as usize), e.size));
        }
        let expected: u64 = entries.iter().map(|(n, _, sz)| backup_entry_bytes(n, *sz)).sum::<u64>() + backup_entry_bytes("database.risudat", export_len);
        job2.phase("entries", 0.0, Some((entries.len() + 1) as f64));
        let (mut ok, mut bytes) = (0u64, 0u64);
        let mut reader = crate::kv::LengthReader::open(&kv);
        let mut buf = Vec::new();
        for (i, (name, src, _)) in entries.iter().enumerate() {
            let len = match src {
                Src::Kv(k) => reader.value_len(&kv, k).ok().flatten(),
                Src::Len(n) => Some(*n),
                Src::File(p) => crate::kv::file_len_read(p, &mut buf),
            };
            // `if (!value)`: an empty Buffer is still a value; only a missing row/file is unreadable.
            match len {
                Some(n) => {
                    ok += 1;
                    bytes += backup_entry_bytes(name, n as u64);
                }
                None => {
                    unreadable += 1;
                    if sample.len() < 10 {
                        sample.push(name.clone());
                    }
                }
            }
            if i % 50 == 0 {
                job2.update(Some((i + 1) as f64), None, None);
            }
        }
        job2.phase("database", entries.len() as f64, Some((entries.len() + 1) as f64));
        Ok((ok, bytes, expected, unreadable, sample, asset_names))
    })
    .await
    .map_err(|e| e.to_string())??;
    r["expectedBytes"] = json!(expected);
    r["entries"] = json!(entries_ok);
    r["unreadableEntries"] = json!(unreadable);
    r["unreadableSample"] = json!(sample);
    r["dbBytes"] = json!(export_len);
    let total = bytes + crate::backup::encode_entry("database.risudat", &[]).len() as u64 + export_len;
    r["bytes"] = json!(total);
    r["entries"] = json!(entries_ok + 1);
    let (characters, sorted_refs) = db_facts?;
    r["dbDecoded"] = json!(true);
    r["characters"] = json!(characters);
    let missing = find_missing_asset_refs(sorted_refs.iter(), &asset_names);
    r["missingAssets"] = json!(missing.len());
    r["missingSample"] = json!(missing.iter().take(10).collect::<Vec<_>>());
    if unreadable > 0 {
        return Err(format!("{unreadable} backup entries could not be read"));
    }
    if total != expected {
        return Err(format!("Backup size mismatch: {total} of {expected} bytes"));
    }
    Ok(())
}

// ── routes ──────────────────────────────────────────────────────────────────

type M = axum::Extension<Arc<Maint>>;

pub fn router(state: &AppState) -> Router<AppState> {
    let m = Arc::new(Maint { running: tokio::sync::Mutex::new(()), is_running: AtomicBool::new(false) });
    let vitest = state.cfg.env.get("VITEST").map(|v| !v.is_empty()).unwrap_or(false);
    if !vitest {
        if let Ok(rt) = tokio::runtime::Handle::try_current() {
            let w: Weak<Maint> = Arc::downgrade(&m);
            let s = state.clone();
            rt.spawn(async move {
                tokio::time::sleep(SELFTEST_BOOT_DELAY).await;
                loop {
                    let Some(m) = w.upgrade() else { return };
                    scheduled_check(&s, &m).await;
                    drop(m);
                    tokio::time::sleep(SELFTEST_CHECK).await;
                }
            });
        }
    }
    Router::new()
        .route("/api/maintenance/orphans/preview", get(orphans_preview))
        .route("/api/maintenance/orphans/purge", post(orphans_purge))
        .route("/api/maintenance/trash/preview", post(trash_preview))
        .route("/api/maintenance/trash/purge", post(trash_purge))
        .route("/api/maintenance/backup-selftest", get(selftest_status))
        .route("/api/maintenance/backup-selftest/run", post(selftest_run))
        .route("/api/maintenance/backup-selftest/settings", put(selftest_settings))
        .route("/api/db/assets/purge-orphans", post(purge_orphans))
        .route("/api/db/assets/auto-sweep", post(auto_sweep))
        .layer(axum::Extension(m))
}

async fn scheduled_check(s: &AppState, m: &Arc<Maint>) {
    // Hidden screen (Android in the background): it reads every asset and
    // decodes the whole database; run it once the user is back instead.
    if !crate::app_shell::screen_visible() {
        return;
    }
    let kv = s.kv.clone();
    let (enabled, hours, started) = tokio::task::spawn_blocking(move || {
        let (e, h) = read_settings(&kv);
        let st = crate::jscoerce::js_number(read_json_kv(&kv, SELFTEST_LAST_KEY).get("startedAt"));
        (e, h, if st.is_finite() { st } else { 0.0 })
    })
    .await
    .unwrap_or((false, 24.0, 0.0));
    if !enabled || m.is_running.load(Ordering::SeqCst) || s.import_in_progress.load(Ordering::SeqCst) {
        return;
    }
    if (crate::auth::now_ms() as f64) - started < hours * 3_600_000.0 {
        return;
    }
    run_self_test(s, m, "scheduled", None).await;
}

async fn body_of(req: Request) -> Result<Value, Resp> {
    let (parts, b) = req.into_parts();
    Ok(match crate::body::parse_js(&parts.headers, b).await? {
        crate::body::JsBody::Json(v) => v,
        _ => Value::Undefined,
    })
}

fn bad(msg: String) -> Resp {
    express::json(400, &json!({"error": msg}))
}

fn progress_id(b: &Value) -> Option<String> {
    let v = b.get("progressId");
    if v.is_nullish() {
        None
    } else {
        Some(crate::jsjson::to_js_string(v))
    }
}

async fn orphans_preview(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let save = s.cfg.save_dir();
    let grace = archive_orphan_grace_ms(&s);
    s.with_db(move |ctx, st| match plan_orphans(ctx, st, &save, grace) {
        Ok(p) => express::ok_json(summarize_orphans(&p)),
        Err(e) => bad(e),
    })
    .await
}

async fn orphans_purge(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let body = match body_of(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let job = crate::progress::start("orphan-purge", progress_id(&body).as_deref(), 0.0, "scan");
    let save = s.cfg.save_dir();
    let grace = archive_orphan_grace_ms(&s);
    let j = job.clone();
    let result = s
        .with_db(move |ctx, st| -> Result<serde_json::Value, String> {
            let plan = plan_orphans(ctx, st, &save, grace)?;
            j.phase("assets", 0.0, Some(1.0));
            // Deletion goes through the sweep so its rules stay the single authority.
            let sweep = compute_asset_sweep(ctx, st, true, AUTO_SWEEP_GRACE_MS, false, "DataCare")?;
            j.phase("inlays", 0.0, Some(plan.inlays.victims.len() as f64));
            let ids: Vec<String> = plan.inlays.victims.iter().map(|f| f.id.clone()).collect();
            let inlays_deleted = delete_inlays(ctx, &save, &ids, Some(&j));
            j.phase("archive", 0.0, Some(1.0));
            // purgeOrphanArchiveRows(plan.dbObj) recomputes the rows (same grace).
            let (payloads, metas, bytes) = orphan_archive_rows(&ctx.kv, &plan.db, grace)?;
            ctx.kv
                .tx(|c| {
                    for (k, _) in &payloads {
                        crate::kv::raw::del(c, k)?;
                    }
                    for k in &metas {
                        crate::kv::raw::del(c, k)?;
                    }
                    Ok(())
                })
                .map_err(kv_err)?;
            if !payloads.is_empty() {
                let _ = ctx.kv.checkpoint("TRUNCATE");
            }
            let (blocked, names) = blocked_summary(&plan.unreadable);
            Ok(json!({
                "ok": true,
                "assets": {"count": sweep.assets_deleted, "bytes": sweep.bytes},
                "inlays": {"count": inlays_deleted, "bytes": plan.inlays.bytes, "blocked": blocked, "blockedNames": names},
                "archive": {"count": payloads.len(), "bytes": bytes},
            }))
        })
        .await;
    match result {
        Ok(v) => {
            job.finish("done");
            log::info!("[DataCare] orphan purge: assets={}, inlays={}, archive={}", v["assets"]["count"], v["inlays"]["count"], v["archive"]["count"]);
            express::ok_json(v)
        }
        Err(e) => {
            job.fail(&e);
            bad(e)
        }
    }
}

async fn trash_preview(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let body = match body_of(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let save = s.cfg.save_dir();
    s.with_db(move |ctx, st| match plan_trash(ctx, st, &save, body.get("chaIds")) {
        Ok(p) => {
            let mut m = serde_json::Map::new();
            m.insert("ok".into(), json!(true));
            m.extend(summarize_trash(&p));
            express::ok_json(serde_json::Value::Object(m))
        }
        Err(e) => bad(e),
    })
    .await
}

async fn trash_purge(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let body = match body_of(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let job = crate::progress::start("trash-purge", progress_id(&body).as_deref(), 0.0, "scan");
    let save = s.cfg.save_dir();
    let j = job.clone();
    let result = s
        .with_db(move |ctx, st| -> Result<serde_json::Value, String> {
            let plan = plan_trash(ctx, st, &save, body.get("chaIds"))?;
            let mut summary = summarize_trash(&plan);
            j.phase("rows", 0.0, Some(1.0));
            ctx.kv
                .tx(|c| {
                    for it in &plan.assets.victims {
                        crate::kv::raw::del(c, &it.key)?;
                    }
                    for k in &plan.draft_keys {
                        crate::kv::raw::del(c, k)?;
                    }
                    for it in &plan.remote_rows {
                        crate::kv::raw::del(c, &it.key)?;
                    }
                    for k in plan.archive_payload_keys.iter().chain(plan.archive_meta_keys.iter()) {
                        crate::kv::raw::del(c, k)?;
                    }
                    Ok(())
                })
                .map_err(kv_err)?;
            j.phase("inlays", 0.0, Some(plan.inlays.victims.len() as f64));
            let ids: Vec<String> = plan.inlays.victims.iter().map(|f| f.id.clone()).collect();
            let n = delete_inlays(ctx, &save, &ids, Some(&j));
            if let Some(serde_json::Value::Object(i)) = summary.get_mut("inlays") {
                i.insert("count".into(), json!(n));
            }
            let _ = ctx.kv.checkpoint("TRUNCATE");
            let mut m = serde_json::Map::new();
            m.insert("ok".into(), json!(true));
            m.insert("chaIds".into(), json!(plan.targets.iter().map(|t| t.cha_id.clone()).collect::<Vec<_>>()));
            m.extend(summary);
            Ok(serde_json::Value::Object(m))
        })
        .await;
    match result {
        Ok(v) => {
            job.finish("done");
            log::info!("[DataCare] trash purge: chars={}, assets={}, inlays={}, rows={}, drafts={}", v["characters"], v["assets"]["count"], v["inlays"]["count"], v["archive"]["count"], v["drafts"]["count"]);
            express::ok_json(v)
        }
        Err(e) => {
            job.fail(&e);
            bad(e)
        }
    }
}

async fn selftest_status(State(s): State<AppState>, axum::Extension(m): M, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let running = m.is_running.load(Ordering::SeqCst);
    let kv = s.kv.clone();
    express::ok_json(tokio::task::spawn_blocking(move || self_test_status(&kv, running)).await.unwrap_or_default())
}

async fn selftest_run(State(s): State<AppState>, axum::Extension(m): M, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let body = match body_of(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    // startSelfTest: a run already in progress is joined, not started twice.
    let result = if m.is_running.load(Ordering::SeqCst) {
        let _wait = m.running.lock().await;
        read_json_kv(&s.kv, SELFTEST_LAST_KEY)
    } else {
        let r = run_self_test(&s, &m, "manual", progress_id(&body)).await;
        crate::jsjson::from_serde(&r)
    };
    let kv = s.kv.clone();
    let mut status = tokio::task::spawn_blocking(move || self_test_status(&kv, false)).await.unwrap_or_default();
    status["result"] = serde_json::from_slice(&crate::jsjson::to_vec(&result)).unwrap_or_default();
    express::ok_json(status)
}

async fn selftest_settings(State(s): State<AppState>, axum::Extension(m): M, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let body = match body_of(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let kv = s.kv.clone();
    let running = m.is_running.load(Ordering::SeqCst);
    let out = tokio::task::spawn_blocking(move || -> Result<serde_json::Value, String> {
        let (pe, ph) = read_settings(&kv);
        let enabled = body.get("enabled").as_bool().unwrap_or(pe);
        let ih = body.get("intervalHours");
        let hours = if ih.is_nullish() { ph } else { clamp_interval_hours(ih) };
        let next = json!({"enabled": enabled, "intervalHours": jnum(hours)});
        kv.set(SELFTEST_SETTINGS_KEY, next.to_string().as_bytes()).map_err(kv_err)?;
        Ok(self_test_status(&kv, running))
    })
    .await
    .unwrap_or_else(|e| Err(e.to_string()));
    match out {
        Ok(v) => express::ok_json(v),
        Err(e) => express::error(500, e),
    }
}

async fn purge_orphans(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let r = s.with_db(|ctx, st| compute_asset_sweep(ctx, st, true, 0, false, "PurgeOrphans")).await;
    match r {
        Ok(w) => {
            log::info!("[PurgeOrphans] removed {}/{} assets ({} bytes)", w.assets_deleted, w.scanned, w.bytes);
            express::ok_json(json!({"ok": true, "deleted": w.assets_deleted, "bytes": w.bytes, "scanned": w.scanned}))
        }
        Err(e) => bad(e),
    }
}

async fn auto_sweep(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let body = match body_of(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let include_assets = matches!(body.get("assets"), Value::Bool(true));
    let r = s.with_db(move |ctx, st| compute_asset_sweep(ctx, st, include_assets, AUTO_SWEEP_GRACE_MS, true, "AutoSweep")).await;
    match r {
        Ok(w) => {
            log::info!("[AutoSweep] removed assets={}, remotes={}, scanned={}, bytes={}", w.assets_deleted, w.remotes_deleted, w.scanned, w.bytes);
            express::ok_json(json!({"ok": true, "deleted": w.assets_deleted, "assetsDeleted": w.assets_deleted, "remotesDeleted": w.remotes_deleted, "bytes": w.bytes, "scanned": w.scanned}))
        }
        Err(e) => bad(e),
    }
}


#[cfg(test)]
mod tests {
    // maintenance.test.ts, case for case.
    use super::*;
    use crate::jsjson::parse;

    const DAY: i64 = 86_400_000;
    fn v(s: &str) -> Value {
        parse(s.as_bytes()).unwrap()
    }
    fn set(xs: &[&str]) -> HashSet<String> {
        xs.iter().map(|s| s.to_string()).collect()
    }
    fn sorted(s: &HashSet<String>) -> Vec<String> {
        let mut v: Vec<String> = s.iter().cloned().collect();
        v.sort();
        v
    }

    #[test]
    fn draft_inlays_cover_unsent_files_and_legacy_text_without_other_keys() {
        let kv = Kv::open_in_memory(4).unwrap();
        kv.set("drafts/a/one", br#"{"m":"","t":"{{inlay::translated}}","refs":["{{inlay::attachment}}"]}"#).unwrap();
        kv.set_text("drafts/b/c", br#"{"m":"draft {{inlayed::older}}"}"#).unwrap();
        kv.set("drafts-old/b/c", b"{{inlay::not-a-draft}}").unwrap();
        let scan = |skip: &[&str]| {
            let mut seen = Vec::new();
            visit_draft_inlays(&kv, &set(skip), |id| seen.push(id.to_owned())).unwrap();
            seen
        };
        assert_eq!(scan(&[]), vec!["translated", "attachment", "older"]);
        assert_eq!(scan(&["a"]), vec!["older"]);
        kv.lock().execute_batch("DROP TABLE kv").unwrap();
        assert!(visit_draft_inlays(&kv, &HashSet::new(), |_| {}).is_err());
    }

    #[test]
    fn collect_inlay_refs_deep() {
        let mut out = HashSet::new();
        let mut doc = v(r#"{"chats":[{"message":[{"data":"a {{inlay::one}} b {{inlayed::two}}"},{"data":"{{inlayeddata::three}}"}]}],"note":["{{inlay::four}}"]}"#);
        doc.set("bin", Value::Bin(Bytes::from_static(&[1, 2])));
        collect_inlay_refs(&doc, &mut out);
        assert_eq!(sorted(&out), vec!["four", "one", "three", "two"]);
    }

    #[test]
    fn plan_asset_cleanup() {
        let now = 100 * DAY;
        let assets = vec![
            AssetRow { key: "assets/used.png".into(), size: 10 },
            AssetRow { key: "assets/old.png".into(), size: 20 },
            AssetRow { key: "assets/new.png".into(), size: 30 },
        ];
        let upd = |k: &str| match k {
            "assets/old.png" => now - 30 * DAY,
            "assets/new.png" => now - 1000,
            _ => 0,
        };
        let p = plan_assets(&assets, &set(&["used.png"]), now, 7 * DAY, &upd, None);
        assert_eq!(p.victims.iter().map(|x| x.key.as_str()).collect::<Vec<_>>(), vec!["assets/old.png"]);
        assert_eq!(p.recent.iter().map(|x| x.key.as_str()).collect::<Vec<_>>(), vec!["assets/new.png"]);
        assert_eq!(p.bytes, 20);
        let only = set(&["used.png", "new.png"]);
        let p = plan_assets(&assets, &set(&["used.png"]), now, 0, &upd, Some(&only));
        assert_eq!(p.victims.iter().map(|x| x.key.as_str()).collect::<Vec<_>>(), vec!["assets/new.png"]);
    }

    #[test]
    fn plan_inlay_cleanup() {
        let now = 50 * DAY;
        let files = vec![
            InlayRow { id: "ref".into(), size: 1, mtime_ms: 0.0 },
            InlayRow { id: "old".into(), size: 2, mtime_ms: 0.0 },
            InlayRow { id: "fresh".into(), size: 3, mtime_ms: (now - 10) as f64 },
        ];
        let p = plan_inlays(&files, &set(&["ref"]), now, DAY, None);
        assert_eq!(p.victims.iter().map(|f| f.id.as_str()).collect::<Vec<_>>(), vec!["old"]);
        assert_eq!(p.recent.iter().map(|f| f.id.as_str()).collect::<Vec<_>>(), vec!["fresh"]);
    }

    #[test]
    fn trash_targets() {
        let chars = vec![v(r#"{"chaId":"live-active"}"#), v(r#"{"chaId":"live-trashed","trashTime":5}"#)];
        let stubs = vec![v(r#"{"chaId":"arch-active","archivedAt":1}"#), v(r#"{"chaId":"arch-trashed","archivedAt":1,"trashedAt":9}"#)];
        let ids = v(r#"["live-active","arch-active","live-trashed","arch-trashed","gone","leftover"]"#);
        let (t, s) = plan_trash_targets(&ids, &chars, &stubs, &|id| id == "leftover");
        let kinds: Vec<String> = t
            .iter()
            .map(|t| format!("{}:{}", t.cha_id, match t.kind { TargetKind::Live(..) => "live", TargetKind::Archived(_) => "archived", TargetKind::Leftover => "leftover" }))
            .collect();
        assert_eq!(kinds, vec!["live-trashed:live", "arch-trashed:archived", "leftover:leftover"]);
        let mut sk: Vec<String> = s.iter().map(|x| x.0.clone()).collect();
        sk.sort();
        assert_eq!(sk, vec!["arch-active", "gone", "live-active"]);
        let (t, _) = plan_trash_targets(&v(r#"["x"]"#), &[v(r#"{"chaId":"x","trashTime":1}"#)], &[v(r#"{"chaId":"x","archivedAt":1,"trashedAt":1}"#)], &|_| false);
        assert!(t.is_empty());
    }

    fn metas() -> (Vec<Value>, Vec<Value>) {
        (
            vec![
                v(r#"{"chaId":"gone","archivedAt":1,"assetRefs":["assets/shared.png","assets/only-gone.png"],"inlayRefs":{"s1":1,"g1":2}}"#),
                v(r#"{"chaId":"other","archivedAt":2,"assetRefs":["assets/shared.png"],"inlayRefs":{"s1":1}}"#),
            ],
            vec![v(r#"{"chaId":"gone","archivedAt":1,"trashedAt":3}"#), v(r#"{"chaId":"other","archivedAt":2}"#)],
        )
    }

    #[test]
    fn keeps_an_asset_another_character_still_uses() {
        let (m, s) = metas();
        let (mut assets, mut inlays) = (HashSet::new(), HashSet::new());
        add_archive_keep_refs(&m, &s, &|_, _| true, &set(&["gone"]), &mut assets, Some(&mut inlays)).unwrap();
        assert!(assets.contains("shared.png") && !assets.contains("only-gone.png"));
        assert!(inlays.contains("s1") && !inlays.contains("g1"));
        let rows = vec![AssetRow { key: "assets/shared.png".into(), size: 1 }, AssetRow { key: "assets/only-gone.png".into(), size: 2 }];
        let only = set(&["shared.png", "only-gone.png"]);
        let p = plan_assets(&rows, &assets, 0, 0, &|_| 0, Some(&only));
        assert_eq!(p.victims.iter().map(|x| x.key.as_str()).collect::<Vec<_>>(), vec!["assets/only-gone.png"]);
    }

    #[test]
    fn fails_closed_on_lost_payload_index_or_inlay_counts() {
        let (m, s) = metas();
        let e = add_archive_keep_refs(&m, &s, &|id, _| id != "other", &set(&["gone"]), &mut HashSet::new(), None).unwrap_err();
        assert!(e.contains("payload missing"));
        let e = add_archive_keep_refs(&m[..1], &s, &|_, _| true, &set(&["gone"]), &mut HashSet::new(), None).unwrap_err();
        assert!(e.contains("index missing"));
        let mut no_inlays = m[1].clone();
        no_inlays.delete("inlayRefs");
        let e = add_archive_keep_refs(&[no_inlays], &s[1..], &|_, _| true, &HashSet::new(), &mut HashSet::new(), Some(&mut HashSet::new())).unwrap_err();
        assert!(e.contains("inlay references"));
    }

    #[test]
    fn version_2_rows_vouch_for_card_fields() {
        let (m, s) = metas();
        let card = v(r#"{"chaId":"other","desc":"x {{inlay::card1}}","alternateGreetings":["{{inlay::greet1}}"],"chats":[{"message":[{"data":"{{inlay::s1}}"}],"scriptstate":{"v":"{{inlayed::var1}}"}}]}"#);
        let mut v2 = m[1].clone();
        let (all, ver) = archive_inlay_refs_fields(&card);
        v2.set("inlayRefsAll", all);
        v2.set("inlayRefsVersion", ver);
        assert!(has_full_inlay_refs(&v2));
        let mut inlays = HashSet::new();
        add_archive_keep_refs(&[m[0].clone(), v2], &s, &|_, _| true, &set(&["gone"]), &mut HashSet::new(), Some(&mut inlays)).unwrap();
        assert_eq!(sorted(&inlays), vec!["card1", "greet1", "s1", "var1"]);
        let mut row = v(r#"{"inlayRefs":{"a":1}}"#);
        let (all, ver) = archive_inlay_refs_fields(&v(r#"{"desc":"{{inlay::b}}"}"#));
        row.set("inlayRefsAll", all);
        row.set("inlayRefsVersion", ver);
        let mut ids = archive_inlay_ids(&row).unwrap();
        ids.sort();
        assert_eq!(ids, vec!["a", "b"]);
        assert!(archive_inlay_ids(&v(r#"{"assetRefs":[]}"#)).is_none());
    }

    #[test]
    fn keep_db_drops_only_targets() {
        let (_, s) = metas();
        let mut db = v(r#"{"characters":[{"chaId":"a"},{"chaId":"gone"},{"chaId":"c"}]}"#);
        db.set("nodeOnlyArchivedCharacters", Value::from(s.clone()));
        let k = build_keep_db(&db, &set(&["gone"]), &s);
        let ids: Vec<Option<String>> = k.get("characters").as_arr().unwrap().iter().map(|c| c.get("chaId").as_str().map(str::to_string)).collect();
        assert_eq!(ids, vec![Some("a".into()), None, Some("c".into())]);
        assert_eq!(k.get("nodeOnlyArchivedCharacters").as_arr().unwrap().len(), 1);
        assert_eq!(db.get("characters").as_arr().unwrap().len(), 3);
    }

    #[test]
    fn upgrade_rewrites_old_rows_once_and_reports_undecodable() {
        let kv = Kv::open_in_memory(16 * 1024 * 1024).unwrap();
        let character = v(r#"{"chaId":"old","desc":"{{inlay::d1}}","image":"assets/new.png","chats":[]}"#);
        let payload = crate::jsobj! {"v" => 1.0, "chaId" => "old", "archivedAt" => 1.0, "character" => character};
        kv.set(&archive::row_key("old", 1), &crate::risusave::encode_legacy(&payload)).unwrap();
        kv.set(&archive::row_key("broken", 2), b"not a payload").unwrap();
        let old = v(r#"{"chaId":"old","archivedAt":1,"assetRefs":["kept.png"],"inlayRefs":{}}"#);
        let (out, unreadable, n) = upgrade_archive_metas(&kv, vec![old]);
        assert_eq!((n, unreadable.len()), (1, 0));
        assert_eq!(out[0].get("inlayRefsAll").as_arr().unwrap()[0].as_str(), Some("d1"));
        let refs: Vec<&str> = out[0].get("assetRefs").as_arr().unwrap().iter().filter_map(|x| x.as_str()).collect();
        assert_eq!(refs, vec!["kept.png", "new.png"]);
        assert!(kv.get(&archive::meta_key("old", 1)).unwrap().is_some());
        let (_, _, again) = upgrade_archive_metas(&kv, out);
        assert_eq!(again, 0);
        let (out, unreadable, n) = upgrade_archive_metas(
            &kv,
            vec![v(r#"{"chaId":"broken","archivedAt":2,"name":"B","assetRefs":[],"inlayRefs":{}}"#), v(r#"{"chaId":"nopayload","archivedAt":3,"assetRefs":[],"inlayRefs":{"x":1}}"#)],
        );
        assert_eq!(n, 0);
        assert_eq!(unreadable.iter().map(|u| u.name.as_str()).collect::<Vec<_>>(), vec!["B"]);
        assert!(out[1].get("inlayRefsVersion").is_undefined());
        assert!(kv.get(&archive::meta_key("broken", 2)).unwrap().is_none(), "an undecodable row is never rewritten");
    }

    #[test]
    fn self_test_helpers() {
        let refs: Vec<String> = ["a.png", "b.png", "bell", ""].iter().map(|s| s.to_string()).collect();
        assert_eq!(find_missing_asset_refs(refs.iter(), &set(&["a.png"])), vec!["b.png"]);
        assert_eq!(backup_entry_bytes("ab", 5), 15);
    }
}
