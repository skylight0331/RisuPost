//! Storage dashboard (server.cjs 8095-8642): `/api/db/stats`,
//! `/api/db/stats/characters`, `/api/db/stats/modules`, `/api/db/optimize`,
//! `/api/db/wal-checkpoint`. Orphan counts use the same fail-closed reference
//! scan as the sweep (`maintenance.rs`); an unreadable source reports the
//! count as unavailable instead of "everything is orphaned".

use crate::lock::LockExt;
use crate::archive;
use crate::express::{self, Resp};
use crate::kv::DB_BLOB_KEY;
use crate::maintenance::{self as mt, jnum, vbase};
use crate::state::{ActiveOpts, AppState};
use crate::value::Value;
use axum::extract::{Request, State};
use axum::routing::{get, post};
use axum::Router;
use serde_json::json;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

const DB_BACKUP_PREFIX: &str = "database/dbbackup-";
const ASSET_PREFIXES: [&str; 9] = ["assets/", "remotes/", "inlay/", "inlay_thumb/", "inlay_meta/", "inlay_info/", "coldstorage/", "archive/", "archive-meta/"];

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/api/db/stats", get(stats))
        .route("/api/db/stats/characters", get(stats_characters))
        .route("/api/db/stats/modules", get(stats_modules))
        .route("/api/db/optimize", post(optimize))
        .route("/api/db/wal-checkpoint", post(wal_checkpoint))
}

fn size_of(p: &Path) -> u64 {
    std::fs::metadata(p).map(|m| m.len()).unwrap_or(0)
}

/// diskFreeStat: {free, total} (statfs bavail/blocks × bsize).
fn disk(p: &Path) -> (Option<u64>, Option<u64>) {
    (fs4::available_space(p).ok(), fs4::total_space(p).ok())
}

/// Stat.dev equality (Windows: same volume root).
fn same_device(a: &Path, b: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        match (std::fs::metadata(a), std::fs::metadata(b)) {
            (Ok(x), Ok(y)) => x.dev() == y.dev(),
            _ => false,
        }
    }
    #[cfg(not(unix))]
    {
        let root = |p: &Path| std::fs::canonicalize(p).ok().and_then(|c| c.components().next().map(|c| c.as_os_str().to_string_lossy().to_lowercase()));
        matches!((root(a), root(b)), (Some(x), Some(y)) if x == y)
    }
}

fn is_backup_filename(n: &str) -> bool {
    crate::routes::backup::is_restorable_backup_filename(n)
}

fn mtime_ms(md: &std::fs::Metadata) -> f64 {
    crate::inlays::mtime_ms(md)
}

fn pragma(c: &rusqlite::Connection, name: &str) -> serde_json::Value {
    c.query_row(&format!("PRAGMA {name}"), [], |r| r.get_ref(0).map(crate::jscoerce::cell_json)).unwrap_or(serde_json::Value::Null)
}

async fn stats(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let save = s.cfg.save_dir();
    let backups: PathBuf = s.backups_dir.lock_or_recover().clone();
    let default_backups = s.cfg.data_dir.join("backups");
    let grace = mt::archive_orphan_grace_ms(&s);
    let r = s
        .with_db(move |ctx, st| -> Result<serde_json::Value, String> {
            let kv = &ctx.kv;
            let e = |e: rusqlite::Error| e.to_string();
            let db_file = save.join("risuai.db");
            let files = json!({
                "db": size_of(&db_file),
                "wal": size_of(&save.join("risuai.db-wal")),
                "shm": size_of(&save.join("risuai.db-shm")),
            });
            let (free, total) = disk(&save);
            let disk_v = json!({"free": free, "total": total});
            let backup_disk = if backups == default_backups {
                json!({"free": free, "total": total, "path": backups.to_string_lossy(), "sameAsSaveDir": true})
            } else {
                let (bf, bt) = disk(&backups);
                json!({"free": bf, "total": bt, "path": backups.to_string_lossy(), "sameAsSaveDir": same_device(&save, &backups)})
            };
            let (sqlite, chunk_count, chunk_bytes, kv_rows, kv_total) = {
                let c = kv.lock();
                let page_size = pragma(&c, "page_size");
                let freelist = pragma(&c, "freelist_count");
                let reclaim = page_size.as_i64().unwrap_or(0) * freelist.as_i64().unwrap_or(0);
                let sqlite = json!({
                    "pageSize": page_size, "pageCount": pragma(&c, "page_count"), "freelistCount": freelist,
                    "reclaimable": reclaim, "journalMode": pragma(&c, "journal_mode"), "autoVacuum": pragma(&c, "auto_vacuum"),
                });
                let (cc, cb): (i64, i64) = c.query_row("SELECT COUNT(*) AS c, COALESCE(SUM(LENGTH(data)), 0) AS b FROM chunks", [], |r| Ok((r.get(0)?, r.get(1)?))).map_err(|e| e.to_string())?;
                let rows: i64 = c.query_row("SELECT COUNT(*) AS c FROM kv", [], |r| r.get(0)).map_err(|e| e.to_string())?;
                let tot: i64 = c.query_row("SELECT COALESCE(SUM(LENGTH(value)), 0) AS s FROM kv", [], |r| r.get(0)).map_err(|e| e.to_string())?;
                (sqlite, cc, cb, rows, tot)
            };
            let orphan_chunk_bytes = kv.reclaimable_chunk_bytes().map_err(e)?;
            let live_chunked = ctx.doc.is_chunked().map_err(e)?;
            let blob = ctx.doc.size().map_err(e)?.unwrap_or(0);
            let mut prefixes = serde_json::Map::new();
            prefixes.insert(DB_BLOB_KEY.into(), json!({"totalSize": blob, "count": if blob > 0 { 1 } else { 0 }}));
            let backup_keys = kv.list(Some(DB_BACKUP_PREFIX)).map_err(e)?;
            let sizes = kv.tx(|c| crate::plugin_storage::snapshot_sizes(c)).map_err(e)?;
            let (mut btotal, mut oldest, mut newest): (i64, Option<f64>, Option<f64>) = (0, None, None);
            for k in &backup_keys {
                let digits = k.strip_prefix(DB_BACKUP_PREFIX).and_then(|r| r.strip_suffix(".bin")).filter(|d| !d.is_empty() && d.bytes().all(|b| b.is_ascii_digit()));
                let plugin = match digits {
                    Some(id) => match sizes.get(id) {
                        Some((b, _)) => *b,
                        None => kv.tx(|c| crate::plugin_storage::legacy_snapshot_bytes(c, id)).map_err(e)?,
                    },
                    None => 0,
                };
                btotal += ctx.doc.snapshot_size(k).map_err(e)?.unwrap_or(0) + plugin;
                // parseInt(k.slice(prefix.length, -4), 10)
                let mid = &k[DB_BACKUP_PREFIX.len()..k.len().saturating_sub(4).max(DB_BACKUP_PREFIX.len())];
                let lead: String = mid.trim_start().chars().take_while(|c| c.is_ascii_digit()).collect();
                if let Ok(n) = lead.parse::<f64>() {
                    let ts = n * 100.0;
                    if oldest.map(|o| ts < o).unwrap_or(true) {
                        oldest = Some(ts);
                    }
                    if newest.map(|o| ts > o).unwrap_or(true) {
                        newest = Some(ts);
                    }
                }
            }
            prefixes.insert(DB_BACKUP_PREFIX.into(), json!({"totalSize": btotal, "count": backup_keys.len()}));
            for p in ASSET_PREFIXES {
                if p == archive::PREFIX {
                    let keys = kv.list(Some(p)).map_err(e)?;
                    let mut t = 0;
                    for k in &keys {
                        t += kv.size(k).map_err(e)?.unwrap_or(0);
                    }
                    prefixes.insert(p.into(), json!({"totalSize": t, "count": keys.len()}));
                    continue;
                }
                let items = kv.list_with_sizes(p).map_err(e)?;
                prefixes.insert(p.into(), json!({"totalSize": items.iter().map(|(_, s)| s).sum::<i64>(), "count": items.len()}));
            }
            let mut fb = (0u64, 0u64, None::<f64>, None::<f64>);
            if let Ok(rd) = std::fs::read_dir(&backups) {
                for ent in rd.flatten() {
                    let n = ent.file_name().to_string_lossy().into_owned();
                    if !ent.file_type().map(|t| t.is_file()).unwrap_or(false) || !is_backup_filename(&n) {
                        continue;
                    }
                    let Ok(md) = ent.metadata() else { continue };
                    fb.0 += 1;
                    fb.1 += md.len();
                    let ts = mtime_ms(&md);
                    if fb.2.map(|o| ts < o).unwrap_or(true) {
                        fb.2 = Some(ts);
                    }
                    if fb.3.map(|o| ts > o).unwrap_or(true) {
                        fb.3 = Some(ts);
                    }
                }
            }
            // Quick estimates from the in-memory client view only (never decode for stats).
            let mut trashed = json!({"count": 0, "available": false});
            let mut orphan = json!({"count": 0, "totalSize": 0, "available": false});
            let mut archive_orphan = json!({"count": 0, "totalSize": 0, "available": false});
            if let Some(stripped) = st.cache.clone() {
                if stripped.get("characters").is_arr() {
                    match mt::orphan_archive_rows(kv, &stripped, grace) {
                        Ok((p, _, b)) => archive_orphan = json!({"count": p.len(), "totalSize": b, "available": true}),
                        Err(err) => log::warn!("[Stats] archive orphan scan skipped: {err}"),
                    }
                }
                if stripped.get("characters").truthy() {
                    let mut n = 0;
                    for c in stripped.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                        if c.get("trashTime").truthy() {
                            n += 1;
                        }
                    }
                    for stub in archive::archived_stubs(&stripped) {
                        if archive::is_valid_archived_at(stub.get("trashedAt")) {
                            n += 1;
                        }
                    }
                    trashed = json!({"count": n, "available": true});
                }
                if stripped.get("characters").is_arr() {
                    let scan = (|| -> Result<(i64, i64), String> {
                        let mut keep = mt::uncleanable(&stripped);
                        mt::add_live_manifest_refs(&mut keep, &stripped, ctx)?;
                        mt::add_archived_character_refs(&mut keep, &stripped, kv)?;
                        keep.extend(mt::plugin_storage_asset_refs(kv));
                        let (mut c, mut t) = (0, 0);
                        for (k, sz) in kv.list_with_sizes("assets/").map_err(|e| e.to_string())? {
                            if !keep.contains(&mt::basename(&k)) {
                                c += 1;
                                t += sz;
                            }
                        }
                        Ok((c, t))
                    })();
                    match scan {
                        Ok((c, t)) => orphan = json!({"count": c, "totalSize": t, "available": true}),
                        Err(err) => log::warn!("[Stats] orphan scan skipped: {err}"),
                    }
                }
            }
            let inlay_fs = crate::inlays::InlayStore::new(&save).total_bytes();
            // estimateServerBackupSize
            let mut est: i64 = blob;
            est += kv.tx(|c| crate::plugin_storage::list(c)).map_err(e)?.iter().map(|(_, s)| s).sum::<i64>();
            est += kv.list_with_sizes("assets/").map_err(e)?.iter().map(|(_, s)| s).sum::<i64>();
            est += kv.list_with_sizes("inlay_meta/").map_err(e)?.iter().map(|(_, s)| s).sum::<i64>();
            est += crate::backup::cold_storage_entries(kv)?.iter().map(|x| x.size as i64).sum::<i64>();
            for k in kv.list(Some(archive::PREFIX)).map_err(e)? {
                est += kv.size(&k).map_err(e)?.unwrap_or(0);
            }
            est += inlay_fs as i64;
            Ok(json!({
                "files": files,
                "disk": disk_v,
                "backupDisk": backup_disk,
                "sqlite": sqlite,
                "chunks": {"count": chunk_count, "bytes": chunk_bytes, "orphanBytes": orphan_chunk_bytes, "liveChunked": live_chunked},
                "prefixes": prefixes,
                "kvRows": kv_rows,
                "kvTotalBytes": kv_total,
                "estimatedBackupSize": est,
                "inlayFsBytes": inlay_fs,
                "backups": {
                    "kv": {"count": backup_keys.len(), "totalSize": btotal, "oldest": oldest.map(jnum), "newest": newest.map(jnum)},
                    "file": {"count": fb.0, "totalSize": fb.1, "oldest": fb.2.map(jnum), "newest": fb.3.map(jnum)},
                },
                "trashed": trashed,
                "orphan": orphan,
                "archiveOrphan": archive_orphan,
                "etag": st.current_etag(),
            }))
        })
        .await;
    match r {
        Ok(v) => express::ok_json(v),
        Err(e) => express::error(500, e),
    }
}

/// `JSON.stringify(v).length` (UTF-16 units); 0 when it cannot serialize.
fn json_len(v: &Value) -> usize {
    crate::jsjson::stringify_utf16_len(v).unwrap_or(0)
}

fn str_or_empty(v: &Value) -> String {
    if v.truthy() {
        crate::jsjson::to_js_string(v)
    } else {
        String::new()
    }
}

async fn stats_characters(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let r = s
        .with_db(|ctx, st| -> Result<serde_json::Value, String> {
            ctx.ensure_chat_store(st).map_err(|e| e.to_string())?;
            let kv = &ctx.kv;
            let Some(raw) = ctx.doc.read_encoded().map_err(|e| e.to_string())? else {
                return Ok(json!({"characters": [], "orphan": {"count": 0, "totalSize": 0}, "chatBytesNote": "estimate"}));
            };
            let db = crate::risusave::decode(&bytes::Bytes::from(raw), &crate::risusave::DecodeOptions::default()).map_err(|e| e.0)?;
            let mut asset_size: HashMap<String, i64> = HashMap::new();
            for (k, sz) in kv.list_with_sizes("assets/").map_err(|e| e.to_string())? {
                asset_size.insert(mt::basename(&k), sz);
            }
            let mut remote_size: HashMap<String, i64> = HashMap::new();
            for (k, sz) in kv.list_with_sizes("remotes/").map_err(|e| e.to_string())? {
                let b = mt::basename(&k);
                let b = b.strip_suffix(".meta").unwrap_or(&b).to_string();
                let cha = b.strip_suffix(".local.bin").unwrap_or(&b).to_string();
                if !cha.is_empty() {
                    *remote_size.entry(cha).or_default() += sz;
                }
            }
            let mut claimed: HashSet<String> = HashSet::new();
            let mut out: Vec<serde_json::Value> = Vec::new();
            let claim = |refs: &[String], claimed: &mut HashSet<String>| -> i64 {
                let mut b = 0;
                for r in refs {
                    if r.is_empty() || claimed.contains(r) {
                        continue;
                    }
                    if let Some(sz) = asset_size.get(r) {
                        b += sz;
                        claimed.insert(r.clone());
                    }
                }
                b
            };
            for cha in db.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                if !cha.truthy() {
                    continue;
                }
                let mut refs: Vec<String> = Vec::new();
                let mut col = |v: &Value| {
                    if v.truthy() {
                        refs.push(vbase(v));
                    }
                };
                col(cha.get("image"));
                for em in cha.get("emotionImages").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                    col(em.at(1));
                }
                for em in cha.get("additionalAssets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                    col(em.at(1));
                }
                if let Some(files) = cha.get("vits").get("files").as_obj() {
                    for v in files.values() {
                        col(v);
                    }
                }
                for a in cha.get("ccAssets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                    col(a.get("uri"));
                }
                let img = claim(&refs, &mut claimed);
                let cid = str_or_empty(cha.get("chaId"));
                let remote = remote_size.get(cha.get("chaId").as_str().unwrap_or("")).copied().unwrap_or(0);
                let mut chat_bytes = 0;
                if let Some(chats) = st.chat_store.as_ref().and_then(|s| cha.get("chaId").as_str().and_then(|id| s.get(id))) {
                    for chat in chats.values() {
                        chat_bytes += json_len(chat);
                    }
                }
                let mut body = cha.clone();
                body.delete("chats");
                let card = json_len(&body);
                out.push(json!({
                    "chaId": cid, "name": str_or_empty(cha.get("name")), "image": str_or_empty(cha.get("image")),
                    "trashed": cha.get("trashTime").truthy(), "cardBytes": card, "imgBytes": img + remote,
                    "chatBytes": chat_bytes, "totalBytes": card as i64 + img + remote + chat_bytes as i64,
                }));
            }
            for stub in archive::archived_stubs(&db) {
                let cha = stub.get("chaId").as_str().unwrap_or("").to_string();
                let at = stub.get("archivedAt").as_f64().unwrap_or(0.0) as i64;
                let meta = kv
                    .get(&archive::meta_key(&cha, at))
                    .ok()
                    .flatten()
                    .and_then(|b| crate::jsjson::parse(&b).ok())
                    .filter(|m| m.is_obj() && m.get("chaId").as_str() == Some(cha.as_str()) && m.get("archivedAt").as_f64() == Some(at as f64) && m.get("assetRefs").is_arr());
                let refs: Vec<String> = match &meta {
                    Some(m) => m.get("assetRefs").as_arr().unwrap().iter().map(vbase).collect(),
                    None => vec![vbase(stub.get("image"))],
                };
                let img = remote_size.get(&cha).copied().unwrap_or(0) + claim(&refs, &mut claimed);
                let num = |k: &str| meta.as_ref().map(|m| crate::jscoerce::js_number(m.get(k))).filter(|n| !n.is_nan()).unwrap_or(0.0);
                let (card, chat) = (num("cardBytes"), num("chatBytes"));
                out.push(json!({
                    "chaId": cha, "name": str_or_empty(stub.get("name")), "image": str_or_empty(stub.get("image")),
                    "trashed": archive::is_valid_archived_at(stub.get("trashedAt")), "archived": true,
                    "archiveMissing": meta.is_none() || !mt::has_archive_payload(kv, &cha, stub.get("archivedAt")),
                    "cardBytes": jnum(card), "imgBytes": img, "chatBytes": jnum(chat), "totalBytes": jnum(card + img as f64 + chat),
                }));
            }
            let scan = (|| -> Result<(i64, i64), String> {
                let mut keep = mt::uncleanable(&db);
                mt::add_live_manifest_refs(&mut keep, &db, ctx)?;
                mt::add_archived_character_refs(&mut keep, &db, kv)?;
                keep.extend(mt::plugin_storage_asset_refs(kv));
                let (mut c, mut t) = (0, 0);
                for (k, sz) in kv.list_with_sizes("assets/").map_err(|e| e.to_string())? {
                    if !keep.contains(&mt::basename(&k)) {
                        c += 1;
                        t += sz;
                    }
                }
                Ok((c, t))
            })();
            let orphan = match scan {
                Ok((c, t)) => json!({"count": c, "totalSize": t, "available": true}),
                Err(err) => {
                    log::warn!("[Stats] per-character orphan scan skipped: {err}");
                    json!({"count": 0, "totalSize": 0, "available": false})
                }
            };
            out.sort_by(|a, b| b["totalBytes"].as_f64().unwrap_or(0.0).partial_cmp(&a["totalBytes"].as_f64().unwrap_or(0.0)).unwrap_or(std::cmp::Ordering::Equal));
            Ok(json!({"characters": out, "orphan": orphan, "chatBytesNote": "JSON.stringify estimate; on-disk msgpack ~0.6×", "etag": st.current_etag()}))
        })
        .await;
    match r {
        Ok(v) => express::ok_json(v),
        Err(e) => express::error(500, e),
    }
}

async fn stats_modules(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let r = s
        .with_db(|ctx, st| -> Result<serde_json::Value, String> {
            let kv = &ctx.kv;
            let Some(raw) = ctx.doc.read_encoded().map_err(|e| e.to_string())? else { return Ok(json!({"modules": []})) };
            let db = crate::risusave::decode(&bytes::Bytes::from(raw), &crate::risusave::DecodeOptions::default()).map_err(|e| e.0)?;
            let mut asset_size: HashMap<String, i64> = HashMap::new();
            for (k, sz) in kv.list_with_sizes("assets/").map_err(|e| e.to_string())? {
                asset_size.insert(mt::basename(&k), sz);
            }
            let mut out = Vec::new();
            for m in db.get("modules").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                if !m.truthy() {
                    continue;
                }
                let mut body = m.clone();
                body.delete("assets");
                let body_bytes = json_len(&body);
                let mut asset_bytes = 0;
                let mut seen = HashSet::new();
                for a in m.get("assets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                    let b = vbase(a.at(1));
                    if b.is_empty() || !seen.insert(b.clone()) {
                        continue;
                    }
                    asset_bytes += asset_size.get(&b).copied().unwrap_or(0);
                }
                let pick = |ks: &[&str]| ks.iter().map(|k| m.get(k)).find(|v| v.truthy()).map(crate::jsjson::to_js_string).unwrap_or_default();
                out.push(json!({
                    "id": pick(&["id", "namespace", "name"]), "name": pick(&["name", "namespace"]),
                    "bodyBytes": body_bytes, "assetBytes": asset_bytes, "totalBytes": body_bytes as i64 + asset_bytes,
                }));
            }
            out.sort_by(|a, b| b["totalBytes"].as_i64().cmp(&a["totalBytes"].as_i64()));
            Ok(json!({"modules": out, "etag": st.current_etag()}))
        })
        .await;
    match r {
        Ok(v) => express::ok_json(v),
        Err(e) => express::error(500, e),
    }
}

fn run_optimize_db(
    ctx: &crate::db::DbCtx,
    st: &mut crate::db::DbState,
    save_for_logs: &Path,
    db_file: &Path,
    pre: u64,
    release_all: bool,
) -> Result<serde_json::Value, String> {
    ctx.refuse_if_locked().map_err(|e| e.to_string())?;
    ctx.flush_pending(st).map_err(|e| e.to_string())?;
    let t0 = std::time::Instant::now();
    // Shed all rebuildable server RAM caches before VACUUM so mobile devices
    // (Android/iOS) have maximum heap headroom and avoid SQLITE_NOMEM / LMK.
    if release_all {
        ctx.release_all_caches(st).map_err(|e| e.to_string())?;
    } else {
        let _ = ctx.release_derived(st);
    }
    let _ = ctx.manifests.clear_cache();
    if let Some(l) = crate::logs_db::LogsDb::existing(save_for_logs) {
        let _ = l.try_shrink_memory();
    }
    let _ = crate::memory::run_releasers();
    let _ = crate::memory::purge_os_allocator();

    let (default_cache_kb, default_mmap_bytes, default_temp_store, default_journal_limit) = crate::kv::Kv::platform_pragmas();
    let soft_heap_bytes: i64 = if release_all { 8 * 1024 * 1024 } else { 32 * 1024 * 1024 };
    let restore_pragmas = |c: &rusqlite::Connection| {
        let _ = c.execute_batch(&format!(
            "PRAGMA soft_heap_limit = 0;
             PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA temp_store = {default_temp_store};
             PRAGMA cache_size = {default_cache_kb};
             PRAGMA mmap_size = {default_mmap_bytes};
             PRAGMA journal_size_limit = {default_journal_limit};
             PRAGMA shrink_memory;"
        ));
    };

    // Apply low-memory SQLite caps BEFORE gc_chunks + VACUUM so chunk GC
    // doesn't inflate page cache or temp buffers before compaction starts.
    {
        let c = ctx.kv.lock();
        if let Err(e) = c.execute_batch(&format!(
            "PRAGMA temp_store = FILE;
             PRAGMA mmap_size = 0;
             PRAGMA cache_size = -1000;
             PRAGMA soft_heap_limit = {soft_heap_bytes};
             PRAGMA shrink_memory;"
        )) {
            restore_pragmas(&c);
            return Err(e.to_string());
        }
    }

    let gc = ctx.kv.gc_chunks().unwrap_or_else(|e| {
        log::warn!("[Optimize] chunk gc failed: {e}");
        0
    });
    if let Err(e) = ctx.kv.checkpoint("TRUNCATE") {
        log::warn!("[Optimize] checkpoint failed: {e}");
    }
    {
        let c = ctx.kv.lock();
        let _ = c.execute_batch("PRAGMA shrink_memory;");

        // Temporarily leave WAL mode during VACUUM so SQLite writes directly
        // into risuai.db instead of duplicating the entire DB into risuai.db-wal
        // plus a huge -shm WAL-index in RAM (a primary cause of Android OOM).
        // Note: PRAGMA journal_mode returns the *resulting* mode as a row even
        // when another reader keeps SQLite in WAL, so inspect the returned string.
        let switched_journal = c
            .query_row("PRAGMA journal_mode = DELETE", [], |r| r.get::<_, String>(0))
            .map(|mode| mode.eq_ignore_ascii_case("delete"))
            .unwrap_or(false);
        if !switched_journal {
            log::warn!("[Optimize] keeping WAL mode for VACUUM (another reader open)");
        }
        let _ = crate::memory::purge_os_allocator();

        let mut vacuum_res = c.execute_batch("VACUUM");
        if let Err(ref e) = vacuum_res {
            let msg = e.to_string().to_ascii_lowercase();
            if msg.contains("out of memory") || msg.contains("nomem") {
                log::warn!("[Optimize] VACUUM hit OOM ({e}); retrying with ultra-low memory cap");
                let _ = c.execute_batch(
                    "PRAGMA cache_size = -512;
                     PRAGMA soft_heap_limit = 4194304;
                     PRAGMA shrink_memory;",
                );
                let _ = crate::memory::purge_os_allocator();
                vacuum_res = c.execute_batch("VACUUM");
            }
        }

        // Always restore platform-appropriate pragmas (never flip Android back to temp_store = MEMORY!).
        restore_pragmas(&c);
        vacuum_res.map_err(|e| e.to_string())?;
    }
    if let Err(e) = ctx.kv.checkpoint("TRUNCATE") {
        log::warn!("[Optimize] post-VACUUM checkpoint failed: {e}");
    }
    let _ = crate::memory::purge_os_allocator();
    let post = size_of(db_file);
    Ok(json!({"ok": true, "elapsedMs": t0.elapsed().as_millis() as u64, "preDbSize": pre, "postDbSize": post, "reclaimed": pre.saturating_sub(post), "chunksReclaimed": gc}))
}

async fn optimize(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    if let Err(r) = s.check_active_session(req.headers(), ActiveOpts { changes_data: false, ..Default::default() }) {
        return r;
    }
    let save = s.cfg.save_dir();
    let db_file = save.join("risuai.db");
    let pre = size_of(&db_file);
    let free = fs4::available_space(&save).ok();
    if let Some(f) = free {
        if pre > 0 && (f as f64) < pre as f64 * 2.2 {
            return express::json(400, &json!({"error": "Insufficient disk space for VACUUM", "required": (pre as f64 * 2.2).ceil() as u64, "free": f}));
        }
    }
    s.statics.clear_index_cache();
    let save_for_logs = save.clone();
    let release_all = cfg!(any(target_os = "android", target_os = "ios"));
    let r = s
        .with_db(move |ctx, st| run_optimize_db(ctx, st, &save_for_logs, &db_file, pre, release_all))
        .await;
    match r {
        Ok(v) => express::ok_json(v),
        Err(e) => express::error(500, e),
    }
}

async fn wal_checkpoint(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    if let Err(r) = s.check_active_session(req.headers(), ActiveOpts { changes_data: false, ..Default::default() }) {
        return r;
    }
    let wal = s.cfg.save_dir().join("risuai.db-wal");
    let pre = size_of(&wal);
    let r = s
        .with_db(move |ctx, st| -> Result<serde_json::Value, String> {
            ctx.flush_pending(st).map_err(|e| e.to_string())?;
            let t0 = std::time::Instant::now();
            ctx.kv.checkpoint("TRUNCATE").map_err(|e| e.to_string())?;
            let post = size_of(&wal);
            Ok(json!({"ok": true, "elapsedMs": t0.elapsed().as_millis() as u64, "preWalSize": pre, "postWalSize": post, "reclaimed": pre.saturating_sub(post)}))
        })
        .await;
    match r {
        Ok(v) => express::ok_json(v),
        Err(e) => express::error(500, e),
    }
}

#[cfg(test)]
mod optimize_tests {
    use super::*;
    use crate::db::{DbCtx, DbState, REMOTE_MIGRATION_MARKER};
    use crate::doc_store::DocOptions;
    use crate::jsobj;
    use crate::kv::Kv;
    use crate::risusave::{self, DecodeOptions};
    use bytes::Bytes;
    use std::sync::Arc;
    use std::time::Duration;

    struct Folder(PathBuf);
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn chat(id: &str, text: &str) -> Value {
        jsobj! {
            "id" => id,
            "name" => format!("Chat {id}"),
            "message" => Value::from(vec![jsobj! {"role" => "user", "data" => text, "chatId" => format!("m-{id}"), "time" => 1.0}]),
            "note" => "",
            "localLore" => Value::new_arr(),
            "lastDate" => 1.0
        }
    }

    fn base_db() -> Value {
        jsobj! {
            "characters" => Value::from(vec![jsobj! {
                "chaId" => "c1",
                "name" => "Char 1",
                "chats" => Value::from(vec![chat("h1", "persisted-msg")])
            }]),
            "botPresets" => Value::from(vec![jsobj! {"id" => "p1", "name" => "Default"}]),
            "pluginCustomStorage" => Value::new_obj(),
            "language" => "ko"
        }
    }

    #[test]
    fn mobile_optimize_preserves_pending_activations_unlisted_posts_and_revision_invariants() {
        let folder = Folder(std::env::temp_dir().join(format!("risupost-opt-mobile-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let kv = Arc::new(Kv::open(&folder.0, 64 * 1024).unwrap());
        kv.set(REMOTE_MIGRATION_MARKER, b"done").unwrap();
        let ctx = DbCtx::with_options(kv, None, 300_000, 30_000, DocOptions { want_rows: true, ..Default::default() }).unwrap();

        let archived_at = 1_700_000_555_000.0;
        let mut db = base_db();
        db.set("nodeOnlyArchivedCharacters", Value::from(vec![jsobj! {"chaId" => "arch-1", "name" => "Arch", "archivedAt" => archived_at}]));
        ctx.doc.write(&ctx.doc.prepare(&db)).unwrap();

        let mut st = DbState::default();
        assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
        ctx.ensure_chat_store(&mut st).unwrap();

        // Stage: (1) a fast-patched view with opaque patch_revision,
        // (2) a pending activation in chat_store, (3) an unlisted chat post.
        let mut patched = st.cache.clone().unwrap();
        patched.set("language", Value::from("en"));
        ctx.commit_patch(&mut st, patched, &["language".into()], true);
        st.etag = None;
        ctx.issue_patch_revision(&mut st);
        assert!(st.revision().is_some());

        let mut arch_chats = HashMap::new();
        arch_chats.insert("arch-chat-1".to_string(), chat("arch-chat-1", "archived-body"));
        st.chat_store.as_mut().unwrap().insert("arch-1".to_string(), arch_chats);
        st.pending_activations.insert("arch-1".to_string(), archived_at);

        ctx.stage_chat(&mut st, "c1".into(), "unlisted-1".into(), chat("unlisted-1", "unlisted-body"));
        ctx.record_chat_post(&mut st, "c1", "unlisted-1");
        ctx.schedule_persist(Duration::from_secs(5));

        let db_file = folder.0.join("risuai.db");
        let pre = size_of(&db_file);
        let res = run_optimize_db(&ctx, &mut st, &folder.0, &db_file, pre, true).expect("mobile optimize succeeds");
        assert_eq!(res["ok"], json!(true));
        assert!(st.cache.is_none(), "mobile optimize sheds cache");
        assert!(st.chat_store.is_none(), "mobile optimize sheds chat_store");
        assert!(st.revision().is_none(), "opaque patch_revision cleared when cache evicted");

        // Reload and verify patched setting + both chat_store-only entries survived VACUUM.
        assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
        assert_eq!(st.cache.as_ref().unwrap().get("language").as_str(), Some("en"));
        let store = st.chat_store.as_ref().expect("chat_store reloaded");
        assert_eq!(store["arch-1"]["arch-chat-1"].get("message").at(0).get("data").as_str(), Some("archived-body"));
        assert_eq!(store["c1"]["unlisted-1"].get("message").at(0).get("data").as_str(), Some("unlisted-body"));
        assert_eq!(store["c1"]["h1"].get("message").at(0).get("data").as_str(), Some("persisted-msg"));

        // Follow-up PATCH listing both entries persists their full bodies to disk.
        let mut next = st.cache.clone().unwrap();
        let mut chars = next.get("characters").as_arr().cloned().unwrap();
        let mut c1 = chars[0].clone();
        let mut c1_chats = c1.get("chats").as_arr().cloned().unwrap();
        c1_chats.push(jsobj! {"id" => "unlisted-1", "name" => "New", "_stub" => true});
        c1.set("chats", Value::from(c1_chats));
        chars[0] = c1;
        chars.push(jsobj! {"chaId" => "arch-1", "name" => "Arch", "chats" => Value::from(vec![jsobj! {"id" => "arch-chat-1", "name" => "ArchChat", "_stub" => true}])});
        next.set("characters", Value::from(chars));
        next.set("nodeOnlyArchivedCharacters", Value::new_arr());
        ctx.commit_patch(&mut st, next, &["characters".into()], false);
        ctx.persist_cache_with_chats(&mut st).unwrap();

        let disk = risusave::decode(&Bytes::from(ctx.doc.read_encoded().unwrap().unwrap()), &DecodeOptions::default()).unwrap();
        let c1_disk = disk.get("characters").as_arr().unwrap().iter().find(|c| c.get("chaId").as_str() == Some("c1")).unwrap();
        let u1 = c1_disk.get("chats").as_arr().unwrap().iter().find(|ch| ch.get("id").as_str() == Some("unlisted-1")).unwrap();
        assert_eq!(u1.get("message").at(0).get("data").as_str(), Some("unlisted-body"));
        let a1_disk = disk.get("characters").as_arr().unwrap().iter().find(|c| c.get("chaId").as_str() == Some("arch-1")).unwrap();
        assert_eq!(a1_disk.get("chats").at(0).get("message").at(0).get("data").as_str(), Some("archived-body"));
    }

    #[test]
    fn mobile_optimize_refuses_locked_folder_and_handles_flush_errors() {
        // Locked (future-format) folder must fail closed.
        let folder = Folder(std::env::temp_dir().join(format!("risupost-opt-locked-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder.0).unwrap();
        let kv = Arc::new(Kv::open(&folder.0, 64 * 1024).unwrap());
        kv.set(crate::storage_format::DOC_META_KEY, br#"{"format":3,"state":"active","doc":true}"#).unwrap();
        let locked_ctx = DbCtx::new(kv, None, 300_000, 30_000).unwrap();
        let mut st = DbState::default();
        st.cache = Some(Value::new_obj());
        let db_file = folder.0.join("risuai.db");
        assert!(run_optimize_db(&locked_ctx, &mut st, &folder.0, &db_file, 0, true).is_err());
        assert!(st.cache.is_some());

        // Flush failure must abort optimize without losing chat_store-only entries.
        let folder2 = Folder(std::env::temp_dir().join(format!("risupost-opt-err-{}", uuid::Uuid::new_v4())));
        std::fs::create_dir_all(&folder2.0).unwrap();
        let kv2 = Arc::new(Kv::open(&folder2.0, 64 * 1024).unwrap());
        kv2.set(REMOTE_MIGRATION_MARKER, b"done").unwrap();
        let ctx = DbCtx::new(kv2, None, 300_000, 30_000).unwrap();
        ctx.doc.write(&ctx.doc.prepare(&base_db())).unwrap();
        let mut st2 = DbState::default();
        assert!(ctx.load_cache_if_missing(&mut st2, false).unwrap());
        ctx.ensure_chat_store(&mut st2).unwrap();
        ctx.stage_chat(&mut st2, "c1".into(), "u-err".into(), chat("u-err", "keep-me"));
        ctx.record_chat_post(&mut st2, "c1", "u-err");

        let mut bad_view = st2.cache.clone().unwrap();
        bad_view.set(
            "characters",
            Value::from(vec![jsobj! {"chaId" => "c1", "name" => "Char 1", "chats" => Value::from(vec![jsobj! {"id" => "bad", "name" => "Bad"}])}]),
        );
        ctx.set_cache(&mut st2, bad_view, None);
        ctx.schedule_persist(Duration::from_secs(5));

        let db_file2 = folder2.0.join("risuai.db");
        assert!(run_optimize_db(&ctx, &mut st2, &folder2.0, &db_file2, 0, true).is_err());
        assert!(st2.chat_store.as_ref().and_then(|m| m.get("c1")).and_then(|m| m.get("u-err")).is_some());
    }
}
