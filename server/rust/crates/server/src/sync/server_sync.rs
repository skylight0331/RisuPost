//! Port of `server/node/sync/server-sync.cjs` (PROTOCOL 6): the routes other
//! devices call, the routes this device's UI calls, the background loop, the
//! HTTP client for the other device, and the storage host (inside the
//! storage queue, like Node's `exclusive`).
//!
//! Differences from Node that do not change what goes over the wire or into
//! storage: the decoded database is reused within a pass (keyed by a content
//! fingerprint of `database.bin`, never by time stamps), entity hashes are
//! reused for values that are structurally identical to the previous ones,
//! the question poll only wakes while a question is open, the next file
//! batch is read while the previous one is written, and the database blob
//! and plugin rows sync replaces are written in one transaction.

use super::blobs::{self, BlobSide, Kind, LocalBlobs, Payload};
use super::decide;

use super::index::{index_from_value, index_to_value, Index};
use super::lan::{self, Lan};
use super::local_data::{self, LocalStore, PluginWrites};
use super::reconcile::Base;
use super::session::{self, LocalSide, Outcome, SyncError, SyncOpts, SyncSide};
use super::store::{self, is_other_devices_rows, ApplyResult, Change, Host, IndexResult, Upsert};
use crate::db::{DbCtx, DbState};
use crate::express::{self, Resp};
use crate::jsobj;
use crate::kv::{Kv, DB_BLOB_KEY};
use crate::state::{header_str, AppState};
use crate::value::{Obj, Value};
use axum::extract::{Path, Request};
use axum::routing::{delete, get, post};
use axum::{Extension, Router};
use futures_util::future::{BoxFuture, FutureExt, Shared};
use indexmap::IndexMap;
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, Weak};
use std::time::{Duration, Instant};

// 6 (0.6.0): automatic sync while both devices are on the home or sync
// screen: /version carries { mode, screen }, index entries and applied
// values carry `m`, apply takes requireReady, /question takes standby.
pub const PROTOCOL: u32 = 6;
pub const APP_TAG: &str = "risupost-sync";
const TOKEN_HEADER: &str = "x-sync-token";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);
const DEFAULT_INTERVAL_MS: u64 = 30_000;
const DEFAULT_RELOCATE_INTERVAL_MS: f64 = 60_000.0;
const PROBE_TIMEOUT: Duration = Duration::from_secs(10);
const DEFAULT_QUESTION_POLL_MS: u64 = 3_000;
const SCREEN_SEEN_MS: i64 = 25_000;
/// A screen's report of where it is (/api/sync/presence) holds this long.
const DEFAULT_PRESENCE_TTL_MS: f64 = 25_000.0;
/// After a screen moved, changes made before are dated this soon (notice).
const NOTICE_DELAY: Duration = Duration::from_millis(1500);
const MAX_PEER_URLS: usize = 8;
const HISTORY_LIMIT: usize = 200;
const DISCOVER_TIMEOUT: Duration = Duration::from_millis(1500);
/// How long the decoded database and hash cache outlive their last use.
const CACHE_TTL: Duration = Duration::from_secs(45);
pub const SYNC_UNDO_ID: &str = "sync-undo";
pub const SYNC_UNDO_KEY: &str = "database/dbbackup-sync-undo.bin";

fn now_ms() -> f64 {
    crate::auth::now_ms() as f64
}

fn sha256_hex(s: &str) -> String {
    hex::encode(Sha256::digest(s.as_bytes()))
}

/// `unique(urls)`: http(s) strings, deduplicated, at most 8.
fn unique(urls: impl IntoIterator<Item = Value>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for u in urls {
        let Some(s) = u.as_str() else { continue };
        if !(s.starts_with("http://") || s.starts_with("https://")) {
            continue;
        }
        if !out.iter().any(|o| o == s) {
            out.push(s.to_string());
        }
    }
    out.truncate(MAX_PEER_URLS);
    out
}

fn str_vals(v: &[String]) -> Vec<Value> {
    v.iter().map(|s| Value::from(s.as_str())).collect()
}

/// urlsOf(peer): every address a paired device is known by, the last one that worked first.
fn urls_of(peer: &Value) -> Vec<String> {
    let mut all = vec![peer.get("url").clone()];
    if let Some(a) = peer.get("urls").as_arr() {
        all.extend(a.iter().cloned());
    }
    unique(all)
}

fn json_resp(status: u16, v: Value) -> Resp {
    express::json_value(status, &v)
}

fn packed(v: &Value) -> Resp {
    express::bytes(200, "application/octet-stream", crate::risusave::pack(v))
}

fn err_resp(e: impl std::fmt::Display) -> Resp {
    express::error(500, e.to_string())
}

// ── metadata (kv `sync/meta/<key>`, JSON) ──────────────────────────────────

pub fn meta_get(kv: &Kv, key: &str) -> Option<Value> {
    let raw = kv.get(&format!("sync/meta/{key}")).ok().flatten()?;
    crate::jsjson::parse(&raw).ok()
}

pub fn meta_set(kv: &Kv, key: &str, v: &Value) {
    let _ = kv.set(&format!("sync/meta/{key}"), &crate::jsjson::to_vec(v));
}

// ── volatile state (Node: module-level Maps) ───────────────────────────────

#[derive(Default)]
struct Vol {
    status: HashMap<String, Value>,
    progress: Option<Value>,
    settled: HashMap<String, String>,
    relocated_at: HashMap<String, f64>,
    questions: IndexMap<String, Value>,
    decisions: HashMap<String, Value>,
    inbound_questions: IndexMap<String, Value>,
    inbound_decisions: HashMap<String, Value>,
    inbound_paused: HashSet<String>,
    inbound_seen: HashMap<String, f64>,
    inbound_files: HashMap<String, f64>,
    snoozed: HashMap<String, String>,
    screens: IndexMap<String, i64>,
    language: Option<String>,
    /// screen (session id) -> (home|sync|other, when reported)
    presence: IndexMap<String, (String, f64)>,
    /// peer id -> versions when files were last exchanged while waiting for the screens
    files_settled: HashMap<String, String>,
    /// device id -> {here, there} while it waits for both devices' screens
    inbound_standby: HashMap<String, Value>,
    /// peer id -> what it was last told about waiting (None: not waiting)
    told_standby: HashMap<String, Option<String>>,
    noticed_version: Option<String>,
    noticing: bool,
    notice_timer: u64,
}

#[derive(Default)]
struct DecodedCache {
    fingerprint: Option<Vec<u8>>,
    db: Option<Value>,
    hashes: HashMap<String, (Value, String)>,
    archive: HashMap<String, (i64, i64, Value)>,
    last_used: Option<Instant>,
}

pub struct Sync {
    state: AppState,
    pub device_id: String,
    pub device_name: String,
    client: reqwest::Client,
    vol: Mutex<Vol>,
    meta_lock: Mutex<()>,
    cache: Mutex<DecodedCache>,
    lan: Arc<Lan>,
    running: Mutex<Option<Shared<BoxFuture<'static, Value>>>>,
    question_wake: Arc<tokio::sync::Notify>,
    weak: Mutex<Weak<Sync>>,
}

impl Drop for Sync {
    fn drop(&mut self) {
        self.lan.disable();
    }
}

fn env_num(state: &AppState, key: &str) -> Option<f64> {
    state.cfg.env.get(key).and_then(|v| v.trim().parse::<f64>().ok())
}

impl Sync {
    fn kv(&self) -> &Kv {
        &self.state.kv
    }

    fn me(&self) -> Arc<Sync> {
        self.weak.lock().unwrap().upgrade().expect("sync alive")
    }

    fn meta(&self, key: &str) -> Option<Value> {
        meta_get(self.kv(), key)
    }
    fn set_meta(&self, key: &str, v: &Value) {
        meta_set(self.kv(), key, v)
    }

    /// Run blocking meta / kv work off the async workers.
    async fn blocking<T: Send + 'static>(&self, f: impl FnOnce(&Sync) -> T + Send + 'static) -> T {
        let me = self.me();
        tokio::task::spawn_blocking(move || f(&me)).await.expect("sync task panicked")
    }

    /// auto (default since 0.6.0; 0.5.0's stored `ask` is not carried over) or ask.
    fn sync_mode(&self) -> &'static str {
        if self.meta("settings").map(|s| s.get("mode").as_str() == Some("ask")).unwrap_or(false) {
            "ask"
        } else {
            "auto"
        }
    }

    fn ask_every_time(&self) -> bool {
        self.sync_mode() == "ask"
    }

    /// ready: at least one screen, every one on home or sync. busy: one is
    /// elsewhere. none: no screen open.
    fn screen_state(&self) -> &'static str {
        let ttl = env_num(&self.state, "POCKETRISU_SYNC_PRESENCE_TTL_MS").filter(|n| *n > 0.0).unwrap_or(DEFAULT_PRESENCE_TTL_MS);
        let now = now_ms();
        let mut vol = self.vol.lock().unwrap();
        vol.presence.retain(|_, (screen, at)| now - *at <= ttl && screen != "hidden");
        if vol.presence.is_empty() {
            return "none";
        }
        if vol.presence.values().all(|(screen, _)| screen == "home" || screen == "sync") {
            "ready"
        } else {
            "busy"
        }
    }

    fn change_margin(&self) -> f64 {
        env_num(&self.state, "POCKETRISU_SYNC_CHANGE_MARGIN_MS").unwrap_or(decide::CHANGE_MARGIN_MS)
    }

    /// When the user last really changed this device's synced data (store.rs refresh).
    fn last_used_at(&self) -> Option<f64> {
        let mut h = MetaOnly(self);
        store::last_used_at(&mut h)
    }

    /// Noticing changes soon after they are made: a change is dated when the
    /// index next looks (store.rs). Passes look only while the other device
    /// answers, so this device also looks on its own once data changed,
    /// whenever none of its screens is in the middle of something (reading
    /// the whole database there would hold up the chat's saves), and shortly
    /// after a screen moved on (`even_if_busy`).
    /// 0.8.6: the data folder is in 0.9.0+'s format (`storage_format`):
    /// this device neither starts passes nor answers other devices' passes,
    /// so an empty database here can never read as deletions there.
    fn locked(&self) -> bool {
        self.state.db.locked()
    }

    fn notice(&self, even_if_busy: bool) {
        if self.locked() || self.vol.lock().unwrap().noticing || self.running.lock().unwrap().is_some() {
            return;
        }
        let me = self.me();
        tokio::spawn(async move {
            let (partners, paused) = me.blocking(|s| (s.has_partners(), s.paused_since().is_some())).await;
            if !partners || paused || (!even_if_busy && me.screen_state() == "busy") {
                return;
            }
            let dv = me.blocking(|s| s.data_version()).await;
            {
                let mut vol = me.vol.lock().unwrap();
                if vol.noticing || vol.noticed_version.as_deref() == Some(dv.as_str()) {
                    return;
                }
                vol.noticing = true;
            }
            let r = ServerLocal(me.clone()).run(|h| store::notice(h)).await;
            let dv2 = me.blocking(|s| s.data_version()).await;
            let mut vol = me.vol.lock().unwrap();
            vol.noticing = false;
            match r {
                Ok(()) => vol.noticed_version = Some(dv2),
                Err(e) => log::warn!("[Sync] Could not look for changes: {}", e.message),
            }
        });
    }

    fn notice_soon(&self) {
        let generation = {
            let mut vol = self.vol.lock().unwrap();
            vol.notice_timer += 1;
            vol.notice_timer
        };
        let weak = self.weak.lock().unwrap().clone();
        tokio::spawn(async move {
            tokio::time::sleep(NOTICE_DELAY).await;
            if let Some(s) = weak.upgrade() {
                if s.vol.lock().unwrap().notice_timer == generation {
                    s.notice(true);
                }
            }
        });
    }

    fn has_partners(&self) -> bool {
        self.get_peers().as_obj().map(|o| !o.is_empty()).unwrap_or(false)
            || self.meta("tokens").and_then(|t| t.as_obj().map(|o| !o.is_empty())).unwrap_or(false)
    }

    fn paused_since(&self) -> Option<f64> {
        self.meta("paused").and_then(|p| p.get("at").as_f64())
    }

    /// Other devices' "what I had open" rows (risuPostDevices), kept in meta
    /// `devices` apart from the database: a change to them alone writes no
    /// database, so no open screen goes stale or reloads; the "continue from
    /// another device" card reads them from /api/sync/status. The database
    /// keeps this device's own row only; rows still in it are overridden.
    fn other_rows(&self) -> Value {
        self.meta("devices").filter(|v| v.is_obj()).unwrap_or_else(Value::new_obj)
    }

    fn set_other_rows(&self, rows: Value) {
        let _g = self.meta_lock.lock().unwrap();
        if crate::jsjson::stringify(&rows) == crate::jsjson::stringify(&self.other_rows()) {
            return;
        }
        self.set_meta("devices", &rows);
        let n = self.meta("devicesEpoch").and_then(|v| v.as_f64()).unwrap_or(0.0);
        self.set_meta("devicesEpoch", &Value::Num(n + 1.0));
    }

    fn with_other_rows(&self, mut db: Value) -> Value {
        let others = self.other_rows();
        let Some(o) = others.as_obj().filter(|o| !o.is_empty()) else { return db };
        let mut rows = db.get("risuPostDevices").as_obj().cloned().unwrap_or_default();
        for (id, row) in o.iter() {
            if id.as_str() != self.device_id {
                rows.insert(id.clone(), row.clone());
            }
        }
        db.set("risuPostDevices", Value::from(rows));
        db
    }

    fn own_row_only(&self, mut next: Value) -> Value {
        let rows = next.get("risuPostDevices").as_obj().cloned().unwrap_or_default();
        let mut others = Obj::new();
        let mut own = None;
        for (id, row) in rows.iter() {
            if row.is_undefined() {
                continue;
            }
            if id.as_str() == self.device_id {
                own = Some(row.clone());
            } else {
                others.insert(id.clone(), row.clone());
            }
        }
        self.set_other_rows(Value::from(others));
        match own {
            Some(row) => {
                let mut o = Obj::new();
                o.insert(self.device_id.as_str(), row);
                next.set("risuPostDevices", Value::from(o));
            }
            None => {
                next.delete("risuPostDevices");
            }
        }
        next
    }

    fn bump_epoch(&self) {
        let _g = self.meta_lock.lock().unwrap();
        let n = self.meta("epoch").and_then(|v| v.as_f64()).unwrap_or(0.0);
        self.set_meta("epoch", &Value::Num(n + 1.0));
    }

    fn record_history(&self, entry: Value) {
        let _g = self.meta_lock.lock().unwrap();
        let mut h: Vec<Value> = self.meta("history").and_then(|v| v.as_arr().cloned()).unwrap_or_default();
        h.insert(0, entry);
        h.truncate(HISTORY_LIMIT);
        self.set_meta("history", &Value::from(h));
    }

    fn get_peers(&self) -> Value {
        self.meta("peers").filter(|p| p.is_obj()).unwrap_or_else(Value::new_obj)
    }

    fn save_peer(&self, peer: &Value) {
        let _g = self.meta_lock.lock().unwrap();
        let mut peers = self.get_peers();
        let id = peer.get("id").as_str().unwrap_or("").to_string();
        peers.set(&id, peer.clone());
        self.set_meta("peers", &peers);
    }

    /// A device removed meanwhile stays removed.
    fn update_peer(&self, peer: &Value) {
        let _g = self.meta_lock.lock().unwrap();
        let mut peers = self.get_peers();
        let id = peer.get("id").as_str().unwrap_or("").to_string();
        if peers.has(&id) {
            peers.set(&id, peer.clone());
            self.set_meta("peers", &peers);
        }
    }

    /// dataVersion(): database.bin's version plus the plugin rows (written apart from it).
    fn data_version(&self) -> String {
        let db_part = self.db_version();
        let rows = self
            .plugin_rows()
            .into_iter()
            .map(|(k, size, upd)| Value::from(vec![Value::from(k.as_str()), Value::Num(size as f64), upd.map(|u| Value::Num(u as f64)).unwrap_or(Value::Null)]))
            .collect::<Vec<_>>();
        let json = crate::jsjson::stringify(&Value::from(rows)).unwrap_or_default();
        format!("{db_part}|{}", sha256_hex(&json))
    }

    /// database.bin's own version (Node `deps.dataVersion()`): its write time, or `pending:` while a save is not written yet.
    fn db_version(&self) -> String {
        if self.state.db.persist_pending() || self.state.db.persist_in_flight() {
            format!("pending:{}:{}", now_ms(), rand_f64())
        } else {
            self.kv().updated_at(DB_BLOB_KEY).ok().flatten().unwrap_or(0).to_string()
        }
    }

    /// Plugin storage rows: (key, size, updated_at).
    fn plugin_rows(&self) -> Vec<(String, i64, Option<i64>)> {
        self.kv()
            .tx(|c| crate::plugin_storage::list(c))
            .unwrap_or_default()
            .into_iter()
            .map(|(k, size)| {
                let upd = self.kv().updated_at(&crate::plugin_storage::kv_key_for(&k)).ok().flatten();
                (k, size as i64, upd)
            })
            .collect()
    }


    fn recent_margin(&self) -> f64 {
        // Tests shorten it; two real devices keep the default.
        env_num(&self.state, "POCKETRISU_SYNC_RECENT_MARGIN_MS").unwrap_or(decide::RECENT_MARGIN_MS)
    }

    fn undo_exists(&self) -> bool {
        self.kv().size(SYNC_UNDO_KEY).ok().flatten().is_some()
    }

    fn undo_state(&self) -> Value {
        match self.meta("undo") {
            Some(u) if u.truthy() && self.undo_exists() => jsobj! {"available" => true, "at" => u.get("at").clone()},
            _ => jsobj! {"available" => false, "at" => Value::Null},
        }
    }

    fn copy_label(&self) -> String {
        let lang = self.vol.lock().unwrap().language.clone();
        match lang.as_deref() {
            Some("ko") => "충돌 사본".into(),
            Some("en") => "conflict copy".into(),
            Some(_) => "conflict copy".into(),
            None => "충돌 사본".into(),
        }
    }

    fn touch_cache(&self) {
        self.cache.lock().unwrap().last_used = Some(Instant::now());
        let weak = self.weak.lock().unwrap().clone();
        tokio::spawn(async move {
            tokio::time::sleep(CACHE_TTL + Duration::from_millis(50)).await;
            if let Some(s) = weak.upgrade() {
                let mut c = s.cache.lock().unwrap();
                if c.last_used.map(|t| t.elapsed() >= CACHE_TTL).unwrap_or(true) {
                    *c = DecodedCache::default();
                }
            }
        });
    }
}

fn rand_f64() -> f64 {
    let mut b = [0u8; 8];
    let _ = getrandom::fill(&mut b);
    (u64::from_le_bytes(b) >> 11) as f64 / (1u64 << 53) as f64
}

// ── the storage host (runs inside the storage queue) ───────────────────────

/// Content fingerprint of database.bin: the bytes, or the chunk hashes (sha256) of a chunked value.
fn db_fingerprint(kv: &Kv) -> Result<Option<Vec<u8>>, String> {
    kv.content_fingerprint(DB_BLOB_KEY).map_err(|e| e.to_string())
}

/// Structural identity (stricter than content equality: key order and number bits count).
fn same_tree(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Obj(x), Value::Obj(y)) => {
            Arc::ptr_eq(x, y) || (x.len() == y.len() && x.iter().zip(y.iter()).all(|((k1, v1), (k2, v2))| k1 == k2 && same_tree(v1, v2)))
        }
        (Value::Arr(x), Value::Arr(y)) => Arc::ptr_eq(x, y) || (x.len() == y.len() && x.iter().zip(y.iter()).all(|(p, q)| same_tree(p, q))),
        (Value::Num(x), Value::Num(y)) => x.to_bits() == y.to_bits(),
        (Value::Str(x), Value::Str(y)) => x == y,
        (Value::Bin(x), Value::Bin(y)) => x == y,
        (Value::Ext(t, x), Value::Ext(u, y)) => t == u && x == y,
        (Value::Bool(x), Value::Bool(y)) => x == y,
        (Value::Null, Value::Null) | (Value::Undefined, Value::Undefined) => true,
        _ => false,
    }
}

struct ServerHost<'a> {
    sync: &'a Sync,
    ctx: &'a DbCtx,
    st: &'a mut DbState,
}

impl ServerHost<'_> {
    /// The undo point is the data from before sync changed it. A failure to
    /// keep it fails the apply (nothing is written without one), as in Node.
    fn keep_undo_point(&mut self) -> Result<(), String> {
        self.ctx.refuse_if_locked().map_err(|e| e.message)?;
        let undo = self.sync.meta("undo");
        if let Some(u) = undo.as_ref().filter(|u| u.truthy()) {
            if u.get("version").as_str() == Some(self.sync.data_version().as_str()) && self.sync.undo_exists() {
                return Ok(());
            }
        }
        let saved = match self.ctx.kv.size(DB_BLOB_KEY).map_err(|e| e.to_string())? {
            Some(_) => {
                self.ctx
                    .kv
                    .tx(|c| {
                        crate::kv::raw::copy_value(c, DB_BLOB_KEY, SYNC_UNDO_KEY)?;
                        crate::plugin_storage::snapshot_to(c, SYNC_UNDO_ID)
                    })
                    .map_err(|e| format!("Cannot keep the undo point: {e}"))?;
                true
            }
            None => false,
        };
        if saved {
            self.sync.set_meta("undo", &jsobj! {"at" => now_ms(), "version" => Value::Null});
        } else if undo.map(|u| u.truthy()).unwrap_or(false) {
            self.sync.set_meta("undo", &Value::Null);
        }
        Ok(())
    }
}

impl Host for ServerHost<'_> {
    fn device_id(&self) -> String {
        self.sync.device_id.clone()
    }
    fn now(&self) -> f64 {
        now_ms()
    }
    fn read_full_db(&mut self) -> Result<Value, String> {
        let (db, lang) = local_data::read_full_db(self)?;
        self.sync.vol.lock().unwrap().language = lang;
        Ok(self.sync.with_other_rows(db))
    }
    fn replace_full_db(&mut self, db: Value) -> Result<(), String> {
        self.keep_undo_point()?;
        let db = self.sync.own_row_only(db);
        let r = local_data::replace_full_db(self, db);
        self.sync.bump_epoch();
        if let Some(mut u) = self.sync.meta("undo").filter(|u| u.truthy()) {
            u.set("version", Value::from(self.sync.data_version()));
            self.sync.set_meta("undo", &u);
        }
        // Pages loaded before hold the old data; revoked inside the storage
        // queue so no save of theirs lands in between. Also after a failure.
        self.sync.state.session_lock.revoke_all();
        r
    }
    fn get_meta(&mut self, key: &str) -> Option<Value> {
        self.sync.meta(key)
    }
    fn set_meta(&mut self, key: &str, v: &Value) {
        self.sync.set_meta(key, v)
    }
    fn replace_device_rows(&mut self, rows: &IndexMap<String, Value>) -> Result<bool, String> {
        let mut all = self.sync.other_rows();
        for (id, row) in rows {
            all.set(id, row.clone());
        }
        self.sync.set_other_rows(all);
        Ok(true)
    }
    /// The plugin storage row for plugin values, database.bin for the rest
    /// (a save not written yet is being made now).
    fn changed_at(&mut self, id: &str) -> Option<f64> {
        if let Some(key) = id.strip_prefix("plugin:") {
            return self.ctx.kv.updated_at(&crate::plugin_storage::kv_key_for(key)).ok().flatten().map(|u| u as f64);
        }
        let raw = self.sync.db_version();
        if raw.starts_with("pending:") {
            return None;
        }
        raw.parse::<f64>().ok().filter(|n| *n > 0.0)
    }
    fn hash_entity(&mut self, id: &str, v: &Value) -> String {
        let mut c = self.sync.cache.lock().unwrap();
        if let Some((old, h)) = c.hashes.get(id) {
            if same_tree(old, v) {
                return h.clone();
            }
        }
        drop(c);
        let h = super::entities::entity_hash(id, v);
        c = self.sync.cache.lock().unwrap();
        c.hashes.insert(id.to_string(), (v.clone(), h.clone()));
        h
    }
    /// Same values as `hash_entity` one by one; the entities the cache does
    /// not answer for are hashed on up to 4 threads (a freshly decoded
    /// database hashes every chat).
    fn hash_entities(&mut self, entities: &super::entities::Entities) -> Vec<String> {
        let mut out: Vec<Option<String>> = vec![None; entities.len()];
        let mut misses: Vec<usize> = Vec::new();
        {
            let c = self.sync.cache.lock().unwrap();
            for (i, (id, v)) in entities.iter().enumerate() {
                match c.hashes.get(id) {
                    Some((old, h)) if same_tree(old, v) => out[i] = Some(h.clone()),
                    _ => misses.push(i),
                }
            }
        }
        let computed = hash_in_parallel(entities, &misses);
        let mut c = self.sync.cache.lock().unwrap();
        for (&i, h) in misses.iter().zip(computed) {
            let (id, v) = entities.get_index(i).expect("index in range");
            c.hashes.insert(id.clone(), (v.clone(), h.clone()));
            out[i] = Some(h);
        }
        out.into_iter().map(|h| h.expect("every entity hashed")).collect()
    }
}

/// `entity_hash` of `entities[i]` for each i of `which`, in that order.
fn hash_in_parallel(entities: &super::entities::Entities, which: &[usize]) -> Vec<String> {
    use std::sync::atomic::{AtomicUsize, Ordering};
    let one = |i: usize| {
        let (id, v) = entities.get_index(i).expect("index in range");
        super::entities::entity_hash(id, v)
    };
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(1).min(4);
    if threads < 2 || which.len() < 64 {
        return which.iter().map(|&i| one(i)).collect();
    }
    let next = AtomicUsize::new(0);
    let mut slots: Vec<Option<String>> = vec![None; which.len()];
    let parts: Vec<Vec<(usize, String)>> = std::thread::scope(|sc| {
        let handles: Vec<_> = (0..threads)
            .map(|_| {
                sc.spawn(|| {
                    let mut got = Vec::new();
                    loop {
                        let k = next.fetch_add(1, Ordering::Relaxed);
                        if k >= which.len() {
                            break;
                        }
                        got.push((k, one(which[k])));
                    }
                    got
                })
            })
            .collect();
        handles.into_iter().map(|h| h.join().unwrap_or_default()).collect()
    });
    for (k, h) in parts.into_iter().flatten() {
        slots[k] = Some(h);
    }
    // A thread that died (cannot happen short of OOM) left gaps: hash those here.
    slots.into_iter().enumerate().map(|(k, h)| h.unwrap_or_else(|| one(which[k]))).collect()
}

impl LocalStore for ServerHost<'_> {
    fn read_raw_db(&mut self) -> Result<Option<Value>, String> {
        // Locked: "no database.bin" must not read as an empty database.
        self.ctx.refuse_if_locked().map_err(|e| e.message)?;
        let t = Instant::now();
        let pending = self.ctx.persist_pending();
        self.ctx.flush_pending(self.st).map_err(|e| e.message)?;
        if pending {
            log::debug!("[Sync] read: flush {} ms", t.elapsed().as_millis());
        }
        let fp = db_fingerprint(&self.ctx.kv)?;
        let Some(fp) = fp else { return Ok(None) };
        {
            let c = self.sync.cache.lock().unwrap();
            if c.fingerprint.as_deref() == Some(fp.as_slice()) {
                if let Some(db) = &c.db {
                    return Ok(Some(db.clone()));
                }
            }
        }
        log::debug!("[Sync] read: cache miss after {} ms", t.elapsed().as_millis());
        let Some(raw) = self.ctx.kv.get(DB_BLOB_KEY).map_err(|e| e.to_string())? else { return Ok(None) };
        log::debug!("[Sync] read: kv.get {} ms", t.elapsed().as_millis());
        let db = self.ctx.decode_with_persistent_ids(self.st, bytes::Bytes::from(raw), false).map_err(|e| e.message)?;
        log::debug!("[Sync] read: decode {} ms", t.elapsed().as_millis());
        let unmerged = !crate::archive::find_unmerged(&self.ctx.kv, &db).is_empty();
        let db = if unmerged { self.ctx.restore_archived_chats_for_disk(self.st, &db, "sync")? } else { db };
        if !unmerged {
            // The decode may have rewritten the blob (id fixes): key the cache by what is stored now.
            if let Ok(Some(after)) = db_fingerprint(&self.ctx.kv) {
                let mut c = self.sync.cache.lock().unwrap();
                c.fingerprint = Some(after);
                c.db = Some(db.clone());
            }
        }
        Ok(Some(db))
    }

    fn replace_raw_db(&mut self, db: Value, plugins: PluginWrites) -> Result<(), String> {
        self.ctx.refuse_if_locked().map_err(|e| e.message)?;
        let t = Instant::now();
        let lap = |what: &str| log::debug!("[Sync] replace: {what} {} ms", t.elapsed().as_millis());
        let encoded = crate::risusave::encode_legacy(&db);
        lap("encode");
        drop(db);
        let threshold = self.ctx.kv.threshold();
        {
            let mut c = self.sync.cache.lock().unwrap();
            c.fingerprint = None;
            c.db = None;
        }
        self.ctx
            .kv
            .tx(|c| {
                crate::kv::raw::set(c, DB_BLOB_KEY, &encoded, threshold)?;
                for k in &plugins.remove {
                    crate::plugin_storage::remove(c, k)?;
                }
                for (k, v) in &plugins.set {
                    crate::plugin_storage::set(c, k, v)?;
                }
                Ok(())
            })
            .map_err(|e| e.to_string())?;
        lap("write");
        drop(encoded);
        // The chat bodies load from the new blob when first needed
        // (`ensure_chat_store`); the screens reload the view anyway, and the
        // apply reads (and decodes) the new blob right after this.
        self.ctx.invalidate(self.st);
        Ok(())
    }

    fn plugins_read_all(&mut self) -> Result<IndexMap<String, Value>, String> {
        let rows = self.ctx.kv.tx(|c| crate::plugin_storage::entries_raw(c)).map_err(|e| e.to_string())?;
        let mut out = IndexMap::with_capacity(rows.len());
        for (k, text) in rows {
            let v = crate::jsjson::parse(text.as_bytes()).map_err(|e| format!("plugin storage value {k} is unreadable: {e}"))?;
            out.insert(k, v);
        }
        Ok(out)
    }

    fn archive_read(&mut self, stub: &Value) -> Result<Value, String> {
        let cha = stub.get("chaId").as_str().unwrap_or("").to_string();
        let at = stub.get("archivedAt").as_f64().unwrap_or(0.0) as i64;
        let key = crate::archive::row_key(&cha, at);
        let size = self.ctx.kv.size(&key).ok().flatten().unwrap_or(-1);
        let upd = self.ctx.kv.updated_at(&key).ok().flatten().unwrap_or(-1);
        if let Some((s, u, v)) = self.sync.cache.lock().unwrap().archive.get(&key) {
            if *s == size && *u == upd && size >= 0 {
                return Ok(v.clone());
            }
        }
        let name = stub.get("name").as_str().filter(|s| !s.is_empty()).unwrap_or(&cha).to_string();
        match crate::archive::decode_payload(&self.ctx.kv, &cha, at)? {
            Some((payload, _)) => {
                let c = payload.get("character").clone();
                self.sync.cache.lock().unwrap().archive.insert(key, (size, upd, c.clone()));
                Ok(c)
            }
            None => Err(format!("Deactivated character data missing: {name}")),
        }
    }

    fn archive_write(&mut self, character: &Value) -> Result<Value, String> {
        let cha = character.get("chaId").as_str().unwrap_or("");
        if !crate::archive::is_archivable_cha_id(cha) {
            return Err(format!("Cannot deactivate character {}", crate::jsjson::to_js_string(character.get("chaId"))));
        }
        crate::archive::store_row(&self.ctx.kv, cha, &character.normalized()).map_err(|(_, _, m)| m)
    }
}

/// This device as a [`LocalSide`]: every call holds the storage queue.
struct ServerLocal(Arc<Sync>);

impl ServerLocal {
    async fn run<T: Send + 'static>(&self, f: impl FnOnce(&mut ServerHost) -> Result<T, String> + Send + 'static) -> Result<T, SyncError> {
        let sync = self.0.clone();
        let t = Instant::now();
        let r = self
            .0
            .state
            .with_db(move |ctx, st| {
                log::debug!("[Sync] local: queue wait {} ms", t.elapsed().as_millis());
                let mut host = ServerHost { sync: &sync, ctx, st };
                f(&mut host)
            })
            .await;
        log::debug!("[Sync] local: done {} ms", t.elapsed().as_millis());
        self.0.touch_cache();
        r.map_err(SyncError::new)
    }
}

impl SyncSide for ServerLocal {
    async fn index(&self) -> Result<IndexResult, SyncError> {
        self.run(|h| store::index(h)).await
    }
    async fn entities(&self, ids: Vec<String>) -> Result<IndexMap<String, Value>, SyncError> {
        self.run(move |h| store::entities(h, &ids)).await
    }
    async fn apply(&self, change: Change) -> Result<ApplyResult, SyncError> {
        self.run(move |h| store::apply(h, change)).await
    }
    async fn set_base(&self, peer: &str, base: Base) -> Result<(), SyncError> {
        let peer = peer.to_string();
        self.0.blocking(move |s| meta_set(s.kv(), &format!("base/{peer}"), &store::base_to_value(&base))).await;
        Ok(())
    }
}

impl LocalSide for ServerLocal {
    async fn get_base(&self, peer: &str) -> Option<Base> {
        let peer = peer.to_string();
        self.0
            .blocking(move |s| {
                let mut h = MetaOnly(s);
                store::get_base(&mut h, &peer)
            })
            .await
    }
}

/// A [`Host`] for metadata-only operations (bases).
struct MetaOnly<'a>(&'a Sync);
impl Host for MetaOnly<'_> {
    fn device_id(&self) -> String {
        self.0.device_id.clone()
    }
    fn now(&self) -> f64 {
        now_ms()
    }
    fn read_full_db(&mut self) -> Result<Value, String> {
        Err("not available".into())
    }
    fn replace_full_db(&mut self, _db: Value) -> Result<(), String> {
        Err("not available".into())
    }
    fn get_meta(&mut self, key: &str) -> Option<Value> {
        self.0.meta(key)
    }
    fn set_meta(&mut self, key: &str, v: &Value) {
        self.0.set_meta(key, v)
    }
}

// ── the other device, over HTTP ────────────────────────────────────────────

#[derive(Clone)]
struct Remote {
    client: reqwest::Client,
    url: String,
    token: String,
}

enum Body {
    None,
    Packed(Value),
    Json(Value),
}

fn transport_error(path: &str, e: reqwest::Error) -> SyncError {
    let _ = path;
    let msg = if e.is_timeout() { "The operation was aborted due to timeout".to_string() } else { "fetch failed".to_string() };
    SyncError::offline(msg)
}

struct VersionAnswer {
    version: Value,
    addresses: Vec<String>,
    paused: bool,
    ask: bool,
    decision: Value,
    question: Option<String>,
    /// When the other device was last used (its clock), if it says.
    last_used_at: Option<f64>,
    /// Its screens (ready | busy | none); its mode travels as `ask`.
    screen: &'static str,
    /// Its clock relative to this one, from the round trip.
    clock: Option<decide::Clock>,
}

impl Remote {
    async fn call(&self, path: &str, method: reqwest::Method, body: Body, timeout: Duration) -> Result<Value, SyncError> {
        let t = Instant::now();
        let mut req = self.client.request(method, format!("{}{path}", self.url)).timeout(timeout).header(TOKEN_HEADER, self.token.as_str());
        let mut sent = 0usize;
        req = match body {
            Body::None => req,
            Body::Packed(v) => {
                let b = crate::risusave::pack(&v);
                sent = b.len();
                req.header("content-type", "application/octet-stream").body(b)
            }
            Body::Json(v) => {
                let b = crate::jsjson::to_vec(&v);
                sent = b.len();
                req.header("content-type", "application/json").body(b)
            }
        };
        let resp = req.send().await.map_err(|e| transport_error(path, e))?;
        let status = resp.status().as_u16();
        let ct = resp.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
        let bytes = resp.bytes().await.map_err(|e| transport_error(path, e))?;
        log::debug!("[Sync] call {path}: sent {sent} B, got {} B, {} ms", bytes.len(), t.elapsed().as_millis());
        if !(200..300).contains(&status) {
            let mut e = SyncError::new(format!("{path} answered {status}"));
            e.status = Some(status);
            if let Ok(v) = crate::jsjson::parse(&bytes) {
                if let Some(c) = v.get("code").as_str() {
                    e.code = Some(c.to_string());
                }
            }
            return Err(e);
        }
        if ct.contains("application/octet-stream") {
            crate::risusave::unpack(&bytes, false).map_err(|e| SyncError::new(format!("{path}: {}", e.0)))
        } else {
            crate::jsjson::parse(&bytes).map_err(|e| SyncError::new(format!("{path}: {e}")))
        }
    }

    async fn version(&self, timeout: Duration) -> Result<VersionAnswer, SyncError> {
        let sent_at = now_ms();
        let a = self.call("/api/sync/version", reqwest::Method::GET, Body::None, timeout).await?;
        let received_at = now_ms();
        // A device on another protocol would store data it cannot read.
        if a.get("protocol").as_f64() != Some(PROTOCOL as f64) {
            return Err(SyncError::coded("The other device runs an incompatible version.", "PROTOCOL_MISMATCH"));
        }
        Ok(VersionAnswer {
            version: a.get("version").clone(),
            addresses: unique(a.get("addresses").as_arr().cloned().unwrap_or_default()),
            paused: matches!(a.get("paused"), Value::Bool(true)),
            ask: matches!(a.get("ask"), Value::Bool(true)),
            screen: match a.get("screen").as_str() {
                Some("ready") => "ready",
                Some("busy") => "busy",
                _ => "none",
            },
            decision: if a.get("decision").is_nullish() { Value::Null } else { a.get("decision").clone() },
            question: a.get("question").as_str().map(str::to_string),
            last_used_at: a.get("lastUsedAt").as_f64().filter(|n| n.is_finite()),
            // The other clock minus this one, give or take half the round trip.
            clock: a.get("now").as_f64().filter(|n| n.is_finite()).map(|now| decide::Clock {
                offset: now - (sent_at + received_at) / 2.0,
                uncertainty: (received_at - sent_at) / 2.0,
            }),
        })
    }

    async fn question(&self, body: Value) -> Result<Value, SyncError> {
        self.call("/api/sync/question", reqwest::Method::POST, Body::Json(body), PROBE_TIMEOUT).await
    }
}

impl SyncSide for Remote {
    async fn index(&self) -> Result<IndexResult, SyncError> {
        let v = self.call("/api/sync/index", reqwest::Method::GET, Body::None, REQUEST_TIMEOUT).await?;
        let entries = index_from_value(v.get("entries")).map_err(SyncError::new)?;
        Ok(IndexResult { device_id: crate::jsjson::to_js_string(v.get("deviceId")), rev: crate::jsjson::to_js_string(v.get("rev")), entries })
    }
    async fn entities(&self, ids: Vec<String>) -> Result<IndexMap<String, Value>, SyncError> {
        let v = self.call("/api/sync/entities", reqwest::Method::POST, Body::Packed(jsobj! {"ids" => Value::from(str_vals(&ids))}), REQUEST_TIMEOUT).await?;
        Ok(v.get("values").as_obj().map(|o| o.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()).unwrap_or_default())
    }
    async fn apply(&self, change: Change) -> Result<ApplyResult, SyncError> {
        let mut expect = Obj::new();
        for (id, h) in &change.expect {
            expect.insert(id.as_str(), h.as_deref().map(Value::from).unwrap_or(Value::Null));
        }
        let mut upserts = Obj::new();
        for (id, u) in &change.upserts {
            let mut o = Obj::with_capacity(3);
            o.insert("v", u.v.clone());
            o.insert("t", u.t.map(Value::Num).unwrap_or(Value::Undefined));
            if let Some(m) = u.m {
                o.insert("m", Value::Num(m));
            }
            upserts.insert(id.as_str(), Value::from(o));
        }
        let mut body = jsobj! {"expect" => Value::from(expect), "upserts" => Value::from(upserts), "removes" => Value::from(str_vals(&change.removes))};
        if !change.last_interaction.is_empty() {
            let mut o = Obj::new();
            for (cha, at) in &change.last_interaction {
                o.insert(cha.as_str(), Value::Num(*at));
            }
            body.set("lastInteraction", Value::from(o));
        }
        if change.require_ready {
            body.set("requireReady", Value::Bool(true));
        }
        let v = self.call("/api/sync/apply", reqwest::Method::POST, Body::Packed(body), REQUEST_TIMEOUT).await?;
        Ok(ApplyResult {
            ok: v.get("ok").truthy(),
            rev: crate::jsjson::to_js_string(v.get("rev")),
            changed: v.get("changed").as_arr().map(|a| a.iter().map(crate::jsjson::to_js_string).collect()),
            refused: v.get("refused").as_str().map(str::to_string),
        })
    }
    async fn set_base(&self, _peer: &str, base: Base) -> Result<(), SyncError> {
        self.call("/api/sync/base", reqwest::Method::POST, Body::Json(jsobj! {"base" => store::base_to_value(&base)}), REQUEST_TIMEOUT).await.map(|_| ())
    }
}

impl BlobSide for Remote {
    async fn list(&self) -> Result<blobs::Listing, SyncError> {
        let v = self.call("/api/sync/blobs", reqwest::Method::GET, Body::None, REQUEST_TIMEOUT).await?;
        Ok(blobs::Listing::from_value(&v))
    }
    async fn read(&self, kind: Kind, names: Vec<String>) -> Result<Payload, SyncError> {
        let mut o = Obj::new();
        o.insert(kind.name(), Value::from(str_vals(&names)));
        let v = self.call("/api/sync/blobs/read", reqwest::Method::POST, Body::Packed(Value::from(o)), REQUEST_TIMEOUT).await?;
        Ok(v.get(kind.name()).as_obj().map(|o| o.iter().filter_map(|(k, b)| blobs::bytes_of(b).map(|b| (k.to_string(), b))).collect()).unwrap_or_default())
    }
    async fn write(&self, kind: Kind, items: Payload) -> Result<u64, SyncError> {
        let mut inner = Obj::new();
        for (k, b) in items {
            inner.insert(k, Value::Bin(b));
        }
        let mut o = Obj::new();
        o.insert(kind.name(), Value::from(inner));
        let v = self.call("/api/sync/blobs/write", reqwest::Method::POST, Body::Packed(Value::from(o)), REQUEST_TIMEOUT).await?;
        Ok(v.get("written").as_f64().unwrap_or(0.0).max(0.0) as u64)
    }
}

// ── reports ────────────────────────────────────────────────────────────────

fn attention_count(conflicts: &Value) -> f64 {
    conflicts.as_arr().map(|a| a.iter().filter(|c| matches!(c.get("kind").as_str(), Some("chat-copy-kept" | "edit-over-delete"))).count()).unwrap_or(0) as f64
}

fn slice_arr(v: &Value, n: usize) -> Value {
    Value::from(v.as_arr().map(|a| a.iter().take(n).cloned().collect::<Vec<_>>()).unwrap_or_default())
}

/// summarize(report): what the UI needs; the conflict list kept short.
fn summarize(report: &Value) -> Value {
    if report.get("question").truthy() {
        return jsobj! {"question" => true, "stale" => report.get("stale").truthy(), "files" => report.get("files").clone()};
    }
    // Waiting for both devices to be on the home or sync screen.
    if report.get("standby").truthy() {
        return jsobj! {"standby" => true, "screens" => report.get("screens").clone(), "files" => report.get("files").clone()};
    }
    jsobj! {
        "pulled" => report.get("pulled").clone(),
        "pushed" => report.get("pushed").clone(),
        "removedHere" => report.get("removedHere").clone(),
        "removedThere" => report.get("removedThere").clone(),
        "diverged" => report.get("diverged").clone(),
        "rowsPulled" => report.get("rowsPulled").as_f64().unwrap_or(0.0),
        "skipped" => report.get("skipped").clone(),
        "files" => report.get("files").clone(),
        "conflicts" => slice_arr(report.get("conflicts"), 50),
        "conflictCount" => attention_count(report.get("conflicts")),
        "auto" => report.get("auto").truthy(),
        "uncertain" => report.get("uncertain").as_f64().unwrap_or(0.0),
    }
}

/// historyConflict: what, which side it was settled on, and its name.
fn history_conflict(c: &Value, names: &Value) -> Value {
    let mut o = Obj::new();
    o.insert("id", c.get("id").clone());
    o.insert("kind", c.get("kind").clone());
    if c.get("winner").truthy() {
        o.insert("winner", c.get("winner").clone());
    }
    let id = c.get("id").as_str().unwrap_or("");
    if let Some(n) = names.get(id).as_str().filter(|n| !n.is_empty()) {
        o.insert("name", Value::from(n));
    }
    if c.get("uncertain").truthy() {
        o.insert("uncertain", Value::Bool(true));
    }
    Value::from(o)
}

fn report_value(r: &session::Report, files: &blobs::Counts) -> Value {
    jsobj! {
        "peer" => r.peer.as_str(),
        "pulled" => r.pulled as f64,
        "rowsPulled" => r.rows_pulled as f64,
        "pushed" => r.pushed as f64,
        "removedHere" => r.removed_here as f64,
        "removedThere" => r.removed_there as f64,
        "conflicts" => session::conflicts_to_value(&r.conflicts),
        "skipped" => Value::from(str_vals(&r.skipped)),
        "diverged" => r.diverged as f64,
        "attempts" => r.attempts as f64,
        "files" => files.to_value(),
        "auto" => r.auto,
        "uncertain" => r.uncertain as f64,
        "names" => Value::from(r.names.iter().fold(Obj::new(), |mut o, (k, v)| { o.insert(k.as_str(), Value::from(v.as_str())); o })),
    }
}

fn merged(base: &Value, extra: Value) -> Value {
    let mut out = if base.is_obj() { base.clone() } else { Value::new_obj() };
    if let Some(o) = extra.as_obj() {
        for (k, v) in o.iter() {
            out.set(k, v.clone());
        }
    }
    out
}

// ── passes ─────────────────────────────────────────────────────────────────

impl Sync {
    fn set_progress(&self, peer: &str, phase: &str, done: f64, total: f64, files: Option<(u64, u64)>) {
        let percent = if total > 0.0 { (100.0f64).min((done * 100.0 / total).floor()) } else { 0.0 };
        let mut p = jsobj! {"peerId" => peer, "phase" => phase, "done" => done, "total" => total, "percent" => percent, "unit" => if phase == "files" { "bytes" } else { "items" }};
        if let Some((d, t)) = files {
            p.set("files", jsobj! {"done" => d as f64, "total" => t as f64});
        }
        self.vol.lock().unwrap().progress = Some(p);
    }

    fn remote_for(&self, peer: &Value, url: &str) -> Remote {
        Remote { client: self.client.clone(), url: url.to_string(), token: peer.get("token").as_str().unwrap_or("").to_string() }
    }

    async fn relocate(&self, peer: &Value) -> Option<Value> {
        let interval = self.state.cfg.env.get("POCKETRISU_SYNC_RELOCATE_INTERVAL_MS").map(|v| v.trim().parse::<f64>().unwrap_or(f64::NAN)).unwrap_or(DEFAULT_RELOCATE_INTERVAL_MS);
        let id = peer.get("id").as_str().unwrap_or("").to_string();
        {
            let mut vol = self.vol.lock().unwrap();
            let last = vol.relocated_at.get(&id).copied().unwrap_or(0.0);
            if now_ms() - last < interval {
                return None;
            }
            vol.relocated_at.insert(id.clone(), now_ms());
        }
        let found = self.lan.discover(DISCOVER_TIMEOUT).await.into_iter().find(|(d, _, _)| *d == id)?;
        let urls = urls_of(peer);
        if urls.contains(&found.2) {
            return None;
        }
        let mut moved = peer.clone();
        moved.set("url", Value::from(found.2.as_str()));
        let mut all = vec![Value::from(found.2.as_str())];
        all.extend(str_vals(&urls));
        moved.set("urls", Value::from(str_vals(&unique(all))));
        let me = self.me();
        let m2 = moved.clone();
        me.blocking(move |s| s.update_peer(&m2)).await;
        log::info!("[Sync] {} is now at {}", peer_label(peer), found.2);
        Some(moved)
    }

    /// Tries each known address; keeps the one that answered first in line.
    async fn connect(&self, peer: &Value) -> Result<(Value, Remote, VersionAnswer), SyncError> {
        let known = urls_of(peer);
        let mut last = SyncError::offline("No address to reach this device at");
        for url in &known {
            let remote = self.remote_for(peer, url);
            let answer = match remote.version(PROBE_TIMEOUT).await {
                Ok(a) => a,
                Err(e) if e.offline => {
                    last = e;
                    continue;
                }
                Err(e) => return Err(e),
            };
            let mut all = vec![Value::from(url.as_str())];
            all.extend(str_vals(&known));
            all.extend(str_vals(&answer.addresses));
            let urls = unique(all);
            let mut reached = peer.clone();
            if peer.get("url").as_str() != Some(url.as_str()) || urls != known {
                reached.set("url", Value::from(url.as_str()));
                reached.set("urls", Value::from(str_vals(&urls)));
                let r2 = reached.clone();
                self.blocking(move |s| s.update_peer(&r2)).await;
                if peer.get("url").as_str() != Some(url.as_str()) {
                    log::info!("[Sync] {} answered at {url}", peer_label(peer));
                }
            }
            return Ok((reached, remote, answer));
        }
        Err(last)
    }

    /// The answer to apply: one given here or on the other device, whichever came first.
    fn decision_for(&self, peer_id: &str, from_remote: &Value) -> Option<(Value, bool)> {
        let vol = self.vol.lock().unwrap();
        let sig = vol.questions.get(peer_id).map(|q| q.get("signature").clone());
        let ok = |d: &Value| d.truthy() && d.get("choice").as_str() != Some("later") && sig.as_ref().map(|s| super::entities::strict_eq(d.get("signature"), s) && s.is_str_like()).unwrap_or(false);
        let mut cands: Vec<(Value, bool)> = Vec::new();
        if let Some(d) = vol.decisions.get(peer_id).filter(|d| ok(d)) {
            cands.push((d.clone(), true));
        }
        if ok(from_remote) {
            cands.push((from_remote.clone(), false));
        }
        let at = |d: &Value| d.get("at").as_f64().unwrap_or(0.0);
        cands.sort_by(|a, b| at(&a.0).partial_cmp(&at(&b.0)).unwrap_or(std::cmp::Ordering::Equal));
        cands.into_iter().next()
    }

    /// Keeps the other device's copy of this device's question in line.
    /// `held` None = always publish (Node passes `undefined`).
    async fn publish_question(&self, remote: &Remote, peer_id: &str, held: Option<Option<String>>) {
        let q = self.vol.lock().unwrap().questions.get(peer_id).cloned();
        let sig = q.as_ref().and_then(|q| q.get("signature").as_str().map(str::to_string));
        if let Some(h) = held {
            if sig == h {
                return;
            }
        }
        let flipped = q.map(|q| decide::flip_question(&q)).unwrap_or(Value::Null);
        let _ = remote.question(jsobj! {"question" => flipped}).await;
    }

    /// Lets the other device show that (and why) both wait for the screens.
    /// Sent only when it changes; best effort.
    async fn tell_standby(&self, remote: &Remote, peer_id: &str, screens: Option<(&str, &str)>) {
        let key = screens.map(|(h, t)| format!("{h}|{t}"));
        {
            let mut vol = self.vol.lock().unwrap();
            if vol.told_standby.get(peer_id).cloned().unwrap_or(None) == key {
                return;
            }
            vol.told_standby.insert(peer_id.to_string(), key);
        }
        // From the other side, "here" and "there" swap.
        let standby = match screens {
            Some((here, there)) => jsobj! {"here" => there, "there" => here},
            None => Value::Null,
        };
        if remote.question(jsobj! {"standby" => standby}).await.is_err() {
            self.vol.lock().unwrap().told_standby.remove(peer_id);
        }
    }

    fn set_question(&self, peer: &Value, question: Value) {
        let id = peer.get("id").as_str().unwrap_or("").to_string();
        let mut vol = self.vol.lock().unwrap();
        let sig = question.get("signature").clone();
        let created = match vol.questions.get(&id) {
            Some(p) if super::entities::strict_eq(p.get("signature"), &sig) => p.get("createdAt").clone(),
            _ => Value::Num(now_ms()),
        };
        let mut q = question;
        q.set("peerName", peer.get("name").clone());
        q.set("createdAt", created);
        vol.questions.insert(id.clone(), q);
        if !vol.decisions.get(&id).map(|d| super::entities::strict_eq(d.get("signature"), &sig)).unwrap_or(false) {
            vol.decisions.remove(&id);
        }
        drop(vol);
        self.question_wake.notify_one();
    }

    async fn sync_peer(&self, peer: Value, relocated: bool) -> Result<Option<Value>, SyncError> {
        let id = peer.get("id").as_str().unwrap_or("").to_string();
        let before = self.vol.lock().unwrap().status.get(&id).cloned().unwrap_or_else(Value::new_obj);
        let started = now_ms();
        let mut reached = peer.clone();
        let result = self.sync_peer_inner(&id, &before, started, &mut reached).await;
        let out = match result {
            Ok(r) => Ok(r),
            Err(error) => {
                if error.code.as_deref() == Some("SYNC_NOT_READY") {
                    // A screen moved away from home just before the write;
                    // nothing was written on the side that refused.
                    let here = self.screen_state();
                    let there = if error.side.as_deref() == Some("remote") { "busy" } else { "ready" };
                    let screens = jsobj! {"here" => here, "there" => there};
                    let mut vol = self.vol.lock().unwrap();
                    vol.settled.remove(&id);
                    vol.status.insert(id.clone(), merged(&before, jsobj! {"state" => "standby", "screens" => screens.clone(), "lastError" => Value::Null}));
                    drop(vol);
                    self.clear_progress(&id);
                    return Ok(Some(jsobj! {"standby" => true, "screens" => screens, "files" => jsobj! {"pulled" => 0.0, "pushed" => 0.0}}));
                }
                if error.code.as_deref() == Some("SYNC_PAUSED") {
                    let paused_here = self.blocking(|s| s.paused_since()).await.is_some();
                    let mut vol = self.vol.lock().unwrap();
                    vol.settled.remove(&id);
                    let state = if paused_here { before.get("state").as_str().unwrap_or("idle").to_string() } else { "paused".into() };
                    vol.status.insert(id.clone(), merged(&before, jsobj! {"state" => state, "lastError" => Value::Null}));
                    drop(vol);
                    self.clear_progress(&id);
                    return Ok(None);
                }
                let offline = error.offline;
                if offline && !relocated {
                    if let Some(moved) = self.relocate(&reached).await {
                        self.clear_progress(&id);
                        return Box::pin(self.sync_peer(moved, true)).await;
                    }
                }
                let msg = error.message.clone();
                self.vol.lock().unwrap().status.insert(
                    id.clone(),
                    merged(&before, jsobj! {"state" => if offline { "offline" } else { "error" }, "lastError" => if offline { Value::Null } else { Value::from(msg.as_str()) }}),
                );
                if !offline {
                    log::warn!("[Sync] {}: {msg}", peer_label(&peer));
                }
                if !offline || before.get("state").as_str() != Some("offline") {
                    let stopped = self.vol.lock().unwrap().progress.as_ref().filter(|p| p.get("peerId").as_str() == Some(id.as_str())).map(|p| jsobj! {"phase" => p.get("phase").clone(), "percent" => p.get("percent").clone()}).unwrap_or(Value::Null);
                    let entry = jsobj! {
                        "at" => started, "durationMs" => now_ms() - started, "peerId" => id.as_str(), "peerName" => reached.get("name").clone(), "direction" => "outgoing",
                        "url" => reached.get("url").clone(), "ok" => false, "offline" => offline, "error" => if offline { Value::Null } else { Value::from(msg.as_str()) },
                        "stoppedAt" => stopped,
                        "pulled" => 0.0, "pushed" => 0.0, "removedHere" => 0.0, "removedThere" => 0.0, "files" => jsobj! {"pulled" => 0.0, "pushed" => 0.0},
                        "conflictCount" => 0.0, "conflicts" => Value::new_arr(), "changed" => true,
                    };
                    self.blocking(move |s| s.record_history(entry)).await;
                }
                Err(error)
            }
        };
        self.clear_progress(&id);
        out
    }

    fn clear_progress(&self, id: &str) {
        let mut vol = self.vol.lock().unwrap();
        if vol.progress.as_ref().map(|p| p.get("peerId").as_str() == Some(id)).unwrap_or(false) {
            vol.progress = None;
        }
    }

    async fn sync_peer_inner(&self, id: &str, before: &Value, started: f64, reached_out: &mut Value) -> Result<Option<Value>, SyncError> {
        let (reached, remote, answer) = self.connect(reached_out).await?;
        *reached_out = reached.clone();
        if answer.paused {
            self.vol.lock().unwrap().status.insert(id.to_string(), merged(before, jsobj! {"state" => "paused", "lastError" => Value::Null}));
            return Ok(None);
        }
        let (dv, ask_here) = self.blocking(|s| (s.data_version(), s.ask_every_time())).await;
        let versions = format!("{dv}|{}", crate::jsjson::to_js_string(&answer.version));
        let first_sync = reached.get("firstSync").clone();
        let asking = !first_sync.truthy() && (ask_here || answer.ask);
        let withdrawn = {
            let mut vol = self.vol.lock().unwrap();
            if !asking && vol.questions.contains_key(id) {
                vol.questions.shift_remove(id);
                vol.decisions.remove(id);
                // Held back for the question; the data is to be merged now.
                vol.settled.remove(id);
                true
            } else {
                false
            }
        };
        if withdrawn {
            // The other device stops showing it too.
            self.publish_question(&remote, id, Some(answer.question.clone())).await;
        }
        let mut decision = if asking { self.decision_for(id, &answer.decision) } else { None };
        // An answer given here after the other side's state was read may be
        // later than one given there meanwhile: read it again; the first wins.
        if let Some((d, true)) = &decision {
            if d.get("at").as_f64().unwrap_or(0.0) >= started {
                let fresh = remote.version(PROBE_TIMEOUT).await?;
                if fresh.paused {
                    self.vol.lock().unwrap().status.insert(id.to_string(), merged(before, jsobj! {"state" => "paused", "lastError" => Value::Null}));
                    return Ok(None);
                }
                decision = self.decision_for(id, &fresh.decision);
            }
        }
        let answered_here = matches!(decision, Some((_, true)));
        if asking {
            self.publish_question(&remote, id, Some(answer.question.clone())).await;
        }
        let settled_now = {
            let mut vol = self.vol.lock().unwrap();
            if vol.settled.get(id) == Some(&versions) && decision.is_none() {
                let state = if vol.questions.contains_key(id) { "waiting" } else { "idle" };
                vol.status.insert(id.to_string(), merged(before, jsobj! {"state" => state, "lastError" => Value::Null}));
                true
            } else {
                false
            }
        };
        if settled_now {
            self.tell_standby(&remote, id, None).await;
            return Ok(None);
        }
        // Files first, so data that arrives next never points at a file this device lacks.
        let local_blobs = LocalBlobs { kv: self.state.kv.clone(), save_dir: self.state.cfg.save_dir() };
        let sync_files = || async {
            self.set_progress(id, "files", 0.0, 0.0, None);
            let me = self.me();
            let pid = id.to_string();
            blobs::sync_blobs(&local_blobs, &remote, &move |p: blobs::Progress| me.set_progress(&pid, "files", p.bytes as f64, p.total_bytes as f64, Some((p.files, p.total_files)))).await
        };
        // Automatic: data changes only while both devices' screens are all on
        // the home or sync screen; until then only files go across.
        let auto = !first_sync.truthy() && !asking;
        let here = self.screen_state();
        let there = answer.screen;
        if auto && (here != "ready" || there != "ready") {
            let files_due = self.vol.lock().unwrap().files_settled.get(id) != Some(&versions);
            let mut files = blobs::Counts::default();
            let screens = jsobj! {"here" => here, "there" => there};
            if files_due {
                files = sync_files().await?;
                self.vol.lock().unwrap().files_settled.insert(id.to_string(), versions.clone());
                if files.pulled > 0 || files.pushed > 0 {
                    let entry = jsobj! {
                        "at" => started, "durationMs" => now_ms() - started, "peerId" => id, "peerName" => reached.get("name").clone(), "direction" => "outgoing",
                        "url" => reached.get("url").clone(), "ok" => true, "error" => Value::Null, "pulled" => 0.0, "pushed" => 0.0, "removedHere" => 0.0, "removedThere" => 0.0,
                        "files" => files.to_value(), "conflictCount" => 0.0, "conflicts" => Value::new_arr(), "changed" => true, "standby" => screens.clone(),
                    };
                    self.blocking(move |s| s.record_history(entry)).await;
                }
            }
            self.vol.lock().unwrap().status.insert(id.to_string(), merged(before, jsobj! {"state" => "standby", "screens" => screens.clone(), "lastError" => Value::Null}));
            self.tell_standby(&remote, id, Some((here, there))).await;
            return Ok(Some(jsobj! {"standby" => true, "screens" => screens, "files" => files.to_value()}));
        }
        let t_files = Instant::now();
        let files = sync_files().await?;
        log::debug!("[Sync] files {} ms", t_files.elapsed().as_millis());
        let mut device_names = IndexMap::new();
        device_names.insert(self.device_id.clone(), self.device_name.clone());
        device_names.insert(id.to_string(), reached.get("name").as_str().unwrap_or("").to_string());
        let me = self.me();
        let me2 = self.me();
        let me3 = self.me();
        let pid = id.to_string();
        let opts = SyncOpts {
            first_sync: first_sync.as_str().map(str::to_string),
            copy_label: Box::new(move || me.copy_label()),
            device_names,
            now: None,
            on_progress: Box::new(move |phase, done, total| me2.set_progress(&pid, phase, done, total, None)),
            ask: asking,
            decision: decision.as_ref().map(|(d, _)| d.clone()),
            stopped: Box::new(move || me3.paused_since().is_some()),
            auto: if auto { Some(self.change_margin()) } else { None },
            ready: if auto {
                let me4 = self.me();
                Some(Arc::new(move || me4.screen_state() == "ready"))
            } else {
                None
            },
            clock: Some(answer.clock),
        };
        let local = ServerLocal(self.me());
        let t_once = Instant::now();
        let result = session::sync_once(&local, &remote, &opts).await?;
        log::debug!("[Sync] sync_once {} ms", t_once.elapsed().as_millis());
        drop(opts);
        match result {
            Outcome::Question { mut question, stale, .. } => {
                // Which device was used more recently, for "recently used first".
                // Read again: the other device dated its latest changes only
                // when this pass read its index.
                let local_at = self.blocking(|s| s.last_used_at()).await;
                let (remote_at, clock) = match remote.version(PROBE_TIMEOUT).await {
                    Ok(fresh) => (fresh.last_used_at, fresh.clock.or(answer.clock)),
                    Err(_) => (answer.last_used_at, answer.clock),
                };
                question.set("recent", decide::recent_of(local_at, remote_at, clock, self.recent_margin()));
                self.set_question(&reached, question);
                self.finish_unapplied(id, &reached, &remote, &versions, decision.is_some(), true, before, started, &files, &answer).await;
                Ok(Some(jsobj! {"question" => true, "stale" => stale, "files" => files.to_value()}))
            }
            Outcome::Quiet { .. } => {
                {
                    let mut vol = self.vol.lock().unwrap();
                    vol.questions.shift_remove(id);
                    vol.decisions.remove(id);
                }
                self.finish_unapplied(id, &reached, &remote, &versions, decision.is_some(), false, before, started, &files, &answer).await;
                Ok(None)
            }
            Outcome::Done(report) => {
                let rv = report_value(&report, &files);
                let was_asked = {
                    let mut vol = self.vol.lock().unwrap();
                    let was = vol.questions.contains_key(id);
                    vol.questions.shift_remove(id);
                    vol.decisions.remove(id);
                    vol.snoozed.remove(&format!("out:{id}"));
                    was
                };
                if was_asked || decision.is_some() {
                    self.publish_question(&remote, id, Some(answer.question.clone())).await;
                }
                if first_sync.truthy() {
                    let mut p = reached.clone();
                    p.delete("firstSync");
                    self.blocking(move |s| s.update_peer(&p)).await;
                }
                self.vol.lock().unwrap().files_settled.remove(id);
                // Applying bumps the versions; read them again so the next tick
                // does not mistake this pass's own writes for new changes.
                if report.diverged == 0 {
                    let dv = self.blocking(|s| s.data_version()).await;
                    let rv2 = remote.version(REQUEST_TIMEOUT).await?;
                    self.vol.lock().unwrap().settled.insert(id.to_string(), format!("{dv}|{}", crate::jsjson::to_js_string(&rv2.version)));
                } else {
                    self.vol.lock().unwrap().settled.remove(id);
                }
                self.vol.lock().unwrap().status.insert(id.to_string(), jsobj! {"state" => "idle", "lastSyncAt" => now_ms(), "lastError" => Value::Null, "lastReport" => summarize(&rv)});
                self.tell_standby(&remote, id, None).await;
                // What this pass wrote is not a change to notice again.
                let dv_now = self.blocking(|s| s.data_version()).await;
                self.vol.lock().unwrap().noticed_version = Some(dv_now);
                let changed = report.pulled + report.pushed + report.removed_here + report.removed_there > 0 || files.pulled + files.pushed > 0;
                if changed {
                    log::info!(
                        "[Sync] {}: pulled {}, pushed {}, removed {}/{}, conflicts {}, files {}/{}",
                        peer_label(&reached), report.pulled, report.pushed, report.removed_here, report.removed_there, report.conflicts.len(), files.pulled, files.pushed
                    );
                }
                let conflicts = rv.get("conflicts").clone();
                let names = rv.get("names").clone();
                let short: Vec<Value> = conflicts.as_arr().map(|a| a.iter().take(20).map(|c| history_conflict(c, &names)).collect()).unwrap_or_default();
                let entry = jsobj! {
                    "at" => started, "durationMs" => now_ms() - started, "peerId" => id, "peerName" => reached.get("name").clone(), "direction" => "outgoing",
                    "url" => reached.get("url").clone(), "ok" => true, "error" => Value::Null,
                    "pulled" => report.pulled as f64, "pushed" => report.pushed as f64, "removedHere" => report.removed_here as f64, "removedThere" => report.removed_there as f64,
                    "files" => files.to_value(), "conflictCount" => attention_count(&conflicts), "conflicts" => Value::from(short),
                    "answer" => match &decision { Some((d, _)) => jsobj! {"choice" => d.get("choice").clone(), "via" => if d.get("via").is_nullish() { Value::Null } else { d.get("via").clone() }, "at" => d.get("at").clone(), "here" => answered_here}, None => Value::Null },
                    "changed" => changed || !report.conflicts.is_empty(),
                    "mode" => if first_sync.truthy() { "first" } else if auto { "auto" } else { "ask" },
                    "uncertain" => report.uncertain as f64,
                };
                self.blocking(move |s| s.record_history(entry)).await;
                Ok(Some(rv))
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    async fn finish_unapplied(&self, id: &str, reached: &Value, remote: &Remote, versions: &str, had_decision: bool, is_question: bool, before: &Value, started: f64, files: &blobs::Counts, answer: &VersionAnswer) {
        {
            let mut vol = self.vol.lock().unwrap();
            if had_decision {
                vol.decisions.remove(id);
            }
            vol.settled.insert(id.to_string(), versions.to_string());
        }
        let held = if had_decision || is_question { None } else { Some(answer.question.clone()) };
        self.publish_question(remote, id, held).await;
        self.vol.lock().unwrap().status.insert(id.to_string(), merged(before, jsobj! {"state" => if is_question { "waiting" } else { "idle" }, "lastError" => Value::Null}));
        self.tell_standby(remote, id, None).await;
        if files.pulled > 0 || files.pushed > 0 {
            let entry = jsobj! {
                "at" => started, "durationMs" => now_ms() - started, "peerId" => id, "peerName" => reached.get("name").clone(), "direction" => "outgoing",
                "url" => reached.get("url").clone(), "ok" => true, "error" => Value::Null, "pulled" => 0.0, "pushed" => 0.0, "removedHere" => 0.0, "removedThere" => 0.0,
                "files" => files.to_value(), "conflictCount" => 0.0, "conflicts" => Value::new_arr(), "changed" => true, "waiting" => is_question,
            };
            self.blocking(move |s| s.record_history(entry)).await;
        }
    }

    /// One pass over every paired device; never fails. Concurrent callers share the pass.
    fn sync_all(&self) -> Shared<BoxFuture<'static, Value>> {
        let mut running = self.running.lock().unwrap();
        if let Some(r) = running.as_ref() {
            return r.clone();
        }
        let me = self.me();
        let fut: BoxFuture<'static, Value> = async move {
            let mut reports = Obj::new();
            let paused = me.blocking(|s| s.paused_since()).await.is_some();
            if !paused && !me.locked() {
                let peers = me.blocking(|s| s.get_peers()).await;
                if let Some(o) = peers.as_obj() {
                    for (pid, peer) in o.iter() {
                        let r = me.sync_peer(peer.clone(), false).await;
                        reports.insert(pid.clone(), r.ok().flatten().unwrap_or(Value::Null));
                    }
                }
            }
            *me.running.lock().unwrap() = None;
            Value::from(reports)
        }
        .boxed();
        let shared = fut.shared();
        *running = Some(shared.clone());
        // Run it even when nobody awaits.
        let s2 = shared.clone();
        tokio::spawn(async move {
            s2.await;
        });
        shared
    }

    fn question_list(&self, peers: &Value, tokens: &Value) -> Vec<Value> {
        let vol = self.vol.lock().unwrap();
        let mut out = Vec::new();
        for (pid, q) in vol.questions.iter() {
            if !peers.has(pid) {
                continue;
            }
            let sig = q.get("signature").clone();
            let pname = peers.get(pid).get("name");
            let name = if pname.truthy() { pname.clone() } else if q.get("peerName").truthy() { q.get("peerName").clone() } else { Value::from(pid.as_str()) };
            let answered = vol.decisions.get(pid).filter(|d| super::entities::strict_eq(d.get("signature"), &sig)).map(|d| d.get("choice").clone()).unwrap_or(Value::Null);
            let mut e = q.clone();
            e.set("role", "outgoing".into());
            e.set("peerId", Value::from(pid.as_str()));
            e.set("peerName", name);
            e.set("snoozed", Value::Bool(vol.snoozed.get(&format!("out:{pid}")).map(|s| Some(s.as_str()) == sig.as_str()).unwrap_or(false)));
            e.set("answered", answered);
            e.set("peerPaused", Value::Bool(vol.status.get(pid).map(|s| s.get("state").as_str() == Some("paused")).unwrap_or(false)));
            out.push(e);
        }
        for (did, q) in vol.inbound_questions.iter() {
            let sig = q.get("signature").clone();
            let name = tokens
                .as_obj()
                .and_then(|o| o.values().find(|d| d.get("deviceId").as_str() == Some(did.as_str())).map(|d| d.get("name").clone()))
                .filter(|n| n.truthy())
                .unwrap_or_else(|| Value::from(did.as_str()));
            let answered = vol.inbound_decisions.get(did).map(|d| decide::flip_decision(d).get("choice").clone()).unwrap_or(Value::Null);
            let mut e = q.clone();
            e.set("role", "incoming".into());
            e.set("peerId", Value::from(did.as_str()));
            e.set("peerName", name);
            e.set("snoozed", Value::Bool(vol.snoozed.get(&format!("in:{did}")).map(|s| Some(s.as_str()) == sig.as_str()).unwrap_or(false)));
            e.set("answered", answered);
            e.set("peerPaused", Value::Bool(vol.inbound_paused.contains(did)));
            out.push(e);
        }
        out
    }

    async fn pair_with(&self, url: &str, password: &str) -> Result<Value, SyncError> {
        let get = |path: &str| self.client.get(format!("{url}{path}")).timeout(REQUEST_TIMEOUT).send();
        let read = |r: reqwest::Response| async move {
            let ok = r.status().is_success();
            let b = r.bytes().await.map_err(|e| transport_error("", e))?;
            Ok::<_, SyncError>((ok, crate::jsjson::parse(&b).unwrap_or_else(|_| Value::new_obj())))
        };
        let post = |path: &str, body: Value, token: Option<&str>| {
            let mut r = self.client.post(format!("{url}{path}")).timeout(REQUEST_TIMEOUT).header("content-type", "application/json").body(crate::jsjson::to_vec(&body));
            if let Some(t) = token {
                r = r.header("risu-auth", t);
            }
            r.send()
        };
        let (ok, hello) = read(get("/api/sync/hello").await.map_err(|e| transport_error("", e))?).await?;
        if !ok || hello.get("app").as_str() != Some(APP_TAG) {
            return Err(SyncError::coded("That address is not a compatible device.", "NOT_A_DEVICE"));
        }
        if hello.get("protocol").as_f64() != Some(PROTOCOL as f64) {
            return Err(SyncError::coded("The other device runs an incompatible version.", "PROTOCOL_MISMATCH"));
        }
        let (ok, login) = read(post("/api/login", jsobj! {"password" => sha256_hex(password)}, None).await.map_err(|e| transport_error("", e))?).await?;
        let token = login.get("token");
        if !ok || !token.truthy() {
            return Err(SyncError::coded("The password was not accepted.", "BAD_PASSWORD"));
        }
        let token = crate::jsjson::to_js_string(token);
        let (ok, paired) =
            read(post("/api/sync/pair", jsobj! {"deviceId" => self.device_id.as_str(), "name" => self.device_name.as_str()}, Some(&token)).await.map_err(|e| transport_error("", e))?).await?;
        if !ok || !paired.get("token").truthy() {
            return Err(SyncError::coded("Pairing was refused.", "PAIR_REFUSED"));
        }
        Ok(jsobj! {
            "id" => paired.get("deviceId").clone(), "name" => paired.get("name").clone(), "url" => url, "token" => paired.get("token").clone(),
            "addresses" => if paired.get("addresses").is_arr() { paired.get("addresses").clone() } else { Value::new_arr() },
        })
    }

    fn lan_router(self: &Arc<Self>) -> Router {
        let weak = Arc::downgrade(self);
        peer_routes(Router::new())
            .route("/api/login", post(crate::routes::auth::login))
            .fallback(lan_fallback)
            .layer(Extension(SyncRef(weak)))
            .layer(axum::middleware::from_fn(express::express_layer))
            .with_state(self.state.clone())
    }
}

fn peer_label(peer: &Value) -> String {
    let n = peer.get("name");
    if n.truthy() {
        crate::jsjson::to_js_string(n)
    } else {
        crate::jsjson::to_js_string(peer.get("id"))
    }
}

trait StrLike {
    fn is_str_like(&self) -> bool;
}
impl StrLike for Value {
    fn is_str_like(&self) -> bool {
        matches!(self, Value::Str(_))
    }
}

async fn lan_fallback(req: Request) -> Resp {
    express::not_found(req).await
}

// ── routes ─────────────────────────────────────────────────────────────────

/// Handlers reach the sync state through a weak reference, so the LAN
/// listener never keeps a stopped server alive.
#[derive(Clone)]
struct SyncRef(Weak<Sync>);

impl SyncRef {
    fn get(&self) -> Result<Arc<Sync>, Resp> {
        self.0.upgrade().ok_or_else(|| express::error(503, "Sync is shutting down"))
    }
}

macro_rules! sync_or_resp {
    ($r:expr) => {
        match $r.get() {
            Ok(s) => s,
            Err(e) => return e,
        }
    };
}

fn peer_routes(r: Router<AppState>) -> Router<AppState> {
    r.route("/api/sync/hello", get(hello))
        .route("/api/sync/pair", post(pair))
        .route("/api/sync/version", get(version))
        .route("/api/sync/question", post(question_in))
        .route("/api/sync/index", get(index_route))
        .route("/api/sync/entities", post(entities_route))
        .route("/api/sync/apply", post(apply_route))
        .route("/api/sync/blobs", get(blobs_list))
        .route("/api/sync/blobs/read", post(blobs_read))
        .route("/api/sync/blobs/write", post(blobs_write))
        .route("/api/sync/base", post(base_route))
}

/// The sync routes (peer + UI) and `/api/session/release`; starts the
/// background loop. Call once, inside the runtime (from `routes::router`).
pub fn router(state: &AppState) -> Router<AppState> {
    let device_id = std::fs::read_to_string(state.cfg.save_dir().join("__instance_id")).map(|s| s.trim().to_string()).unwrap_or_default();
    let device_name = state.cfg.env.get("POCKETRISU_DEVICE_NAME").filter(|s| !s.is_empty()).cloned().unwrap_or_else(hostname);
    let client = reqwest::Client::builder().no_proxy().build().unwrap_or_default();
    let lan = Arc::new(Lan::new(APP_TAG, device_id.clone(), device_name.clone(), lan::discovery_port(&state.cfg.env)));
    let sync = Arc::new(Sync {
        state: state.clone(),
        device_id,
        device_name,
        client,
        vol: Mutex::new(Vol::default()),
        meta_lock: Mutex::new(()),
        cache: Mutex::new(DecodedCache::default()),
        lan,
        running: Mutex::new(None),
        question_wake: Arc::new(tokio::sync::Notify::new()),
        weak: Mutex::new(Weak::new()),
    });
    *sync.weak.lock().unwrap() = Arc::downgrade(&sync);
    // Memory pressure (memory.rs release_memory): drop the decoded database
    // and hash caches; the next pass rebuilds them. Never blocks.
    {
        let weak = Arc::downgrade(&sync);
        crate::memory::add_releaser(move || match weak.upgrade() {
            Some(s) => {
                if let Ok(mut c) = s.cache.try_lock() {
                    *c = DecodedCache::default();
                }
                true
            }
            None => false,
        });
    }
    if tokio::runtime::Handle::try_current().is_ok() {
        start(&sync);
    }
    let r = peer_routes(Router::new())
        .route("/api/sync/status", get(status_route))
        .route("/api/sync/peers", post(peers_add))
        .route("/api/sync/peers/{id}", delete(peers_delete))
        .route("/api/sync/peers/{id}/urls", post(peers_urls))
        .route("/api/sync/history", get(history))
        .route("/api/sync/run", post(run_route))
        .route("/api/sync/answer", post(answer))
        .route("/api/sync/settings", post(settings))
        .route("/api/sync/presence", post(presence))
        .route("/api/sync/pause", post(pause))
        .route("/api/sync/lan", get(lan_get).post(lan_post))
        .route("/api/sync/undo", post(undo))
        .route("/api/sync/discover", post(discover))
        .route("/api/session/release", post(session_release));
    // The main router owns the only strong reference.
    r.layer(Extension(SyncRef(Arc::downgrade(&sync)))).layer(Extension(SyncOwner(sync)))
}

#[derive(Clone)]
struct SyncOwner(#[allow(dead_code)] Arc<Sync>);

fn hostname() -> String {
    std::env::var("COMPUTERNAME").or_else(|_| std::env::var("HOSTNAME")).ok().filter(|s| !s.is_empty()).unwrap_or_else(|| {
        std::fs::read_to_string("/proc/sys/kernel/hostname").map(|s| s.trim().to_string()).unwrap_or_else(|_| "localhost".into())
    })
}

fn start(sync: &Arc<Sync>) {
    let interval = env_num(&sync.state, "POCKETRISU_SYNC_INTERVAL_MS").filter(|n| *n > 0.0).map(|n| n as u64).unwrap_or(DEFAULT_INTERVAL_MS);
    let poll = env_num(&sync.state, "POCKETRISU_SYNC_QUESTION_POLL_MS").filter(|n| *n > 0.0).map(|n| n as u64).unwrap_or(DEFAULT_QUESTION_POLL_MS);
    let weak = Arc::downgrade(sync);
    tokio::spawn(async move {
        let mut iv = tokio::time::interval(Duration::from_millis(interval));
        iv.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        iv.tick().await;
        loop {
            iv.tick().await;
            let Some(s) = weak.upgrade() else { break };
            let f = s.sync_all();
            drop(s);
            f.await;
            if let Some(s) = weak.upgrade() {
                s.notice(false);
            }
        }
    });
    // While this device waits on the home or sync screen for the other one
    // to get there: one small request per look.
    let weak = Arc::downgrade(sync);
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_millis(poll)).await;
            let Some(s) = weak.upgrade() else { break };
            let waiting = s.vol.lock().unwrap().status.values().any(|st| st.get("state").as_str() == Some("standby"));
            if waiting && s.screen_state() == "ready" {
                let f = s.sync_all();
                drop(s);
                f.await;
            }
        }
    });
    // An answer given on the other device is picked up within seconds; this
    // loop sleeps on a notification while no question is open.
    let weak = Arc::downgrade(sync);
    tokio::spawn(async move {
        loop {
            let Some(s) = weak.upgrade() else { break };
            let open = !s.vol.lock().unwrap().questions.is_empty();
            if !open {
                let wake = s.question_wake.clone();
                drop(s);
                let notified = wake.notified();
                tokio::select! {
                    _ = notified => {}
                    _ = tokio::time::sleep(Duration::from_secs(3600)) => {}
                }
                continue;
            }
            drop(s);
            tokio::time::sleep(Duration::from_millis(poll)).await;
            let Some(s) = weak.upgrade() else { break };
            if !s.vol.lock().unwrap().questions.is_empty() {
                let f = s.sync_all();
                drop(s);
                f.await;
            }
        }
    });
    let s = sync.clone();
    tokio::spawn(async move {
        let saved = s.blocking(|s| s.meta("lan")).await;
        if let Some(l) = saved.filter(|l| l.get("enabled").truthy()) {
            let port = l.get("port").as_f64().filter(|p| p.fract() == 0.0 && *p >= 0.0 && *p < 65536.0).map(|p| p as u16).unwrap_or(lan::DEFAULT_SYNC_PORT);
            if let Err(e) = s.lan.enable(port, s.lan_router()).await {
                log::warn!("[Sync] Cannot accept devices on the local network: {e}");
            }
        }
        let f = s.sync_all();
        drop(s);
        f.await;
    });
}

// ── routes other devices call ──

fn authorize_device(s: &Sync, h: &axum::http::HeaderMap) -> Result<Value, Resp> {
    let token = header_str(h, TOKEN_HEADER).unwrap_or("");
    let device = if token.is_empty() { None } else { s.meta("tokens").map(|t| t.get(&sha256_hex(token)).clone()).filter(|d| d.truthy()) };
    match device {
        Some(d) => {
            s.vol.lock().unwrap().inbound_seen.insert(d.get("deviceId").as_str().unwrap_or("").to_string(), now_ms());
            Ok(d)
        }
        None => Err(json_resp(401, jsobj! {"error" => "Unknown sync token", "code" => "SYNC_UNAUTHORIZED"})),
    }
}

/// 0.8.6: every data route (ours and the other device's) on a folder in
/// 0.9.0+'s format answers `409 NEW_STORAGE_FORMAT`.
fn locked_refusal(s: &Sync) -> Result<(), Resp> {
    match &s.state.db.format_lock {
        Some(l) => Err(crate::storage_format::refusal(l)),
        None => Ok(()),
    }
}

fn paused_refusal(s: &Sync) -> Result<(), Resp> {
    if s.paused_since().is_some() {
        return Err(json_resp(409, jsobj! {"error" => "This device is resting.", "code" => "SYNC_PAUSED"}));
    }
    Ok(())
}

/// Auth (+ resting check) on the blocking pool; returns the device row.
async fn peer_gate(s: &Arc<Sync>, h: &axum::http::HeaderMap, refuse_paused: bool) -> Result<Value, Resp> {
    let h = h.clone();
    s.blocking(move |s| {
        let d = authorize_device(s, &h)?;
        locked_refusal(s)?;
        if refuse_paused {
            paused_refusal(s)?;
        }
        Ok(d)
    })
    .await
}

async fn read_packed(req: Request) -> Result<Value, Resp> {
    let (parts, b) = req.into_parts();
    match crate::body::parse_js(&parts.headers, b).await? {
        crate::body::JsBody::Raw(bytes) => crate::risusave::unpack(&bytes, false).map_err(|e| express::error(500, e.0)),
        _ => Err(express::error(500, "Data read, but end of buffer not reached")),
    }
}

async fn read_json(req: Request) -> Result<(axum::http::HeaderMap, Value), Resp> {
    let (parts, b) = req.into_parts();
    let body = match crate::body::parse_js(&parts.headers, b).await? {
        crate::body::JsBody::Json(v) => v,
        _ => Value::new_obj(),
    };
    Ok((parts.headers, body))
}

async fn hello(Extension(r): Extension<SyncRef>) -> Resp {
    let s = sync_or_resp!(r);
    json_resp(200, jsobj! {"app" => APP_TAG, "protocol" => PROTOCOL as f64, "deviceId" => s.device_id.as_str(), "name" => s.device_name.as_str()})
}

async fn pair(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    if let Err(e) = s.state.check_auth(req.headers()) {
        return e;
    }
    if let Err(e) = locked_refusal(&s) {
        return e;
    }
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let Some(peer_id) = body.get("deviceId").as_str().filter(|s| !s.is_empty()).map(str::to_string) else {
        return json_resp(400, jsobj! {"error" => "deviceId is required"});
    };
    let name = if body.get("name").is_nullish() { String::new() } else { crate::jsjson::to_js_string(body.get("name")) };
    let token = crate::auth::random_hex(32);
    let t2 = token.clone();
    s.blocking(move |s| {
        let _g = s.meta_lock.lock().unwrap();
        let mut tokens = s.meta("tokens").filter(|t| t.is_obj()).unwrap_or_else(Value::new_obj);
        if let Some(o) = tokens.obj_mut() {
            o.retain(|_, d| d.get("deviceId").as_str() != Some(peer_id.as_str()));
            o.insert(sha256_hex(&t2), jsobj! {"deviceId" => peer_id.as_str(), "name" => name.as_str(), "pairedAt" => now_ms()});
        }
        s.set_meta("tokens", &tokens);
    })
    .await;
    json_resp(200, jsobj! {"token" => token.as_str(), "deviceId" => s.device_id.as_str(), "name" => s.device_name.as_str(), "addresses" => Value::from(str_vals(&s.lan.own_addresses()))})
}

async fn version(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    let device = match peer_gate(&s, req.headers(), false).await {
        Ok(d) => d,
        Err(e) => return e,
    };
    let did = device.get("deviceId").as_str().unwrap_or("").to_string();
    let (paused, dv, mode, last_used) = s
        .blocking(|s| {
            let paused = s.paused_since().is_some();
            (paused, s.data_version(), s.sync_mode(), if paused { None } else { s.last_used_at() })
        })
        .await;
    let ask = mode == "ask";
    let screen = s.screen_state();
    let addresses = Value::from(str_vals(&s.lan.own_addresses()));
    if paused {
        return json_resp(200, jsobj! {"protocol" => PROTOCOL as f64, "paused" => true, "addresses" => addresses});
    }
    let vol = s.vol.lock().unwrap();
    let decision = vol.inbound_decisions.get(&did).cloned().unwrap_or(Value::Null);
    let question = vol.inbound_questions.get(&did).map(|q| q.get("signature").clone()).filter(|v| !v.is_undefined()).unwrap_or(Value::Null);
    drop(vol);
    // lastUsedAt / now: when this device was last used, and its clock now
    // (the asking device estimates the clock difference from it).
    json_resp(
        200,
        jsobj! {
            "version" => dv.as_str(), "protocol" => PROTOCOL as f64, "addresses" => addresses, "ask" => ask,
            "mode" => mode, "screen" => screen,
            "lastUsedAt" => last_used.map(Value::Num).unwrap_or(Value::Null), "now" => now_ms(),
            "decision" => decision, "question" => question,
        },
    )
}

async fn question_in(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    let device = match peer_gate(&s, req.headers(), false).await {
        Ok(d) => d,
        Err(e) => return e,
    };
    let did = device.get("deviceId").as_str().unwrap_or("").to_string();
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let mut vol = s.vol.lock().unwrap();
    if body.has("standby") {
        let st = body.get("standby");
        let valid = |v: &Value| matches!(v.as_str(), Some("ready" | "busy" | "none"));
        if st.truthy() && valid(st.get("here")) && valid(st.get("there")) {
            vol.inbound_standby.insert(did.clone(), jsobj! {"here" => st.get("here").clone(), "there" => st.get("there").clone()});
        } else {
            vol.inbound_standby.remove(&did);
        }
    }
    if let Value::Bool(p) = body.get("paused") {
        if *p {
            vol.inbound_paused.insert(did.clone());
        } else {
            vol.inbound_paused.remove(&did);
        }
    }
    if body.has("question") {
        let q = body.get("question");
        let question = if q.truthy() && q.get("signature").as_str().is_some() { Some(q.clone()) } else { None };
        match &question {
            Some(q) => {
                vol.inbound_questions.insert(did.clone(), q.clone());
            }
            None => {
                vol.inbound_questions.shift_remove(&did);
            }
        }
        // An answer to an earlier question no longer applies.
        let qsig = question.as_ref().map(|q| q.get("signature").clone());
        let keep = vol.inbound_decisions.get(&did).map(|d| qsig.as_ref().map(|qs| super::entities::strict_eq(d.get("signature"), qs)).unwrap_or(d.get("signature").is_undefined())).unwrap_or(true);
        if !keep {
            vol.inbound_decisions.remove(&did);
        }
    }
    drop(vol);
    json_resp(200, jsobj! {"ok" => true})
}

/// Peer data routes run the store inside the storage queue.
async fn with_store<T: Send + 'static>(s: &Arc<Sync>, f: impl FnOnce(&mut ServerHost) -> Result<T, String> + Send + 'static) -> Result<T, Resp> {
    let local = ServerLocal(s.clone());
    local.run(f).await.map_err(|e| err_resp(e.message))
}

async fn index_route(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    if let Err(e) = peer_gate(&s, req.headers(), true).await {
        return e;
    }
    match with_store(&s, |h| store::index(h)).await {
        Ok(ix) => packed(&jsobj! {"deviceId" => ix.device_id.as_str(), "rev" => ix.rev.as_str(), "entries" => index_to_value(&ix.entries)}),
        Err(e) => e,
    }
}

async fn entities_route(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    if let Err(e) = peer_gate(&s, req.headers(), true).await {
        return e;
    }
    let body = match read_packed(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let ids: Vec<String> = body.get("ids").as_arr().map(|a| a.iter().map(crate::jsjson::to_js_string).collect()).unwrap_or_default();
    match with_store(&s, move |h| store::entities(h, &ids)).await {
        Ok(values) => {
            let mut o = Obj::with_capacity(values.len());
            for (k, v) in values {
                o.insert(k, v);
            }
            packed(&jsobj! {"values" => Value::from(o)})
        }
        Err(e) => e,
    }
}

/// `{expect, upserts, removes}` as sent; anything malformed is refused whole.
fn parse_change(body: &Value) -> Result<Change, String> {
    let mut change = Change::default();
    if let Some(o) = body.get("expect").as_obj() {
        for (id, h) in o.iter() {
            let h = match h {
                Value::Str(s) => Some(s.to_string()),
                Value::Null => None,
                // `undefined !== null` in Node: never matches, so the apply is refused.
                _ => Some("\u{0}unmatchable".to_string()),
            };
            change.expect.insert(id.to_string(), h);
        }
    }
    if let Some(o) = body.get("upserts").as_obj() {
        for (id, u) in o.iter() {
            if !u.is_object_like() {
                return Err(format!("upsert {id} is not an object"));
            }
            change.upserts.insert(id.to_string(), Upsert { v: u.get("v").clone(), t: u.get("t").as_f64(), m: u.get("m").as_f64().filter(|m| m.is_finite()) });
        }
    } else if !body.get("upserts").is_nullish() {
        return Err("upserts is not an object".into());
    }
    if let Some(a) = body.get("removes").as_arr() {
        change.removes = a.iter().map(crate::jsjson::to_js_string).collect();
    }
    change.require_ready = matches!(body.get("requireReady"), Value::Bool(true));
    if let Some(o) = body.get("lastInteraction").as_obj() {
        for (cha, at) in o.iter() {
            if let Value::Num(n) = at {
                if n.is_finite() {
                    change.last_interaction.insert(cha.to_string(), *n);
                }
            }
        }
    }
    Ok(change)
}

async fn apply_route(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    let device = match peer_gate(&s, req.headers(), true).await {
        Ok(d) => d,
        Err(e) => return e,
    };
    let body = match read_packed(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let mut change = match parse_change(&body) {
        Ok(c) => c,
        Err(e) => return err_resp(e),
    };
    drop(body);
    // Automatic sync: written only while this device's screens all still are
    // on the home or sync screen, checked with no save in between.
    if change.require_ready {
        let me = s.clone();
        change.guard = Some(Box::new(move || me.screen_state() == "ready"));
    }
    let (n_up, n_rm) = (change.upserts.len(), change.removes.len());
    // Only other devices' open-chat rows: nothing on screen changed here.
    let rows_only = n_rm == 0 && is_other_devices_rows(change.upserts.keys(), &s.device_id);
    let result = match with_store(&s, move |h| store::apply(h, change)).await {
        Ok(r) => r,
        Err(e) => return e,
    };
    if result.ok && (n_up > 0 || n_rm > 0) {
        let did = device.get("deviceId").as_str().unwrap_or("").to_string();
        let files = s.vol.lock().unwrap().inbound_files.remove(&did).unwrap_or(0.0);
        let entry = jsobj! {
            "at" => now_ms(), "durationMs" => Value::Null, "peerId" => did.as_str(), "peerName" => device.get("name").clone(), "direction" => "incoming",
            "ok" => true, "error" => Value::Null, "pulled" => n_up as f64, "pushed" => 0.0, "removedHere" => n_rm as f64, "removedThere" => 0.0,
            "files" => jsobj! {"pulled" => files, "pushed" => 0.0}, "conflictCount" => 0.0, "conflicts" => Value::new_arr(), "changed" => !rows_only || files > 0.0,
        };
        s.blocking(move |s| s.record_history(entry)).await;
    }
    json_resp(200, result.to_value())
}

fn local_blobs(s: &Sync) -> LocalBlobs {
    LocalBlobs { kv: s.state.kv.clone(), save_dir: s.state.cfg.save_dir() }
}

async fn blobs_list(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    if let Err(e) = peer_gate(&s, req.headers(), true).await {
        return e;
    }
    match local_blobs(&s).list().await {
        Ok(l) => packed(&l.to_value()),
        Err(e) => err_resp(e),
    }
}

async fn blobs_read(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    if let Err(e) = peer_gate(&s, req.headers(), true).await {
        return e;
    }
    let body = match read_packed(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let names = |k: &str| -> Vec<String> { body.get(k).as_arr().map(|a| a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect()).unwrap_or_default() };
    let lb = local_blobs(&s);
    let (a, i) = (names("assets"), names("inlays"));
    let assets = match lb.read(Kind::Assets, a).await {
        Ok(p) => p,
        Err(e) => return err_resp(e),
    };
    let inlays = match lb.read(Kind::Inlays, i).await {
        Ok(p) => p,
        Err(e) => return err_resp(e),
    };
    let mut ao = Obj::new();
    for (k, b) in assets {
        ao.insert(k, Value::Bin(b));
    }
    let mut io = Obj::new();
    for (k, b) in inlays {
        io.insert(k, Value::Bin(b));
    }
    packed(&jsobj! {"assets" => Value::from(ao), "inlays" => Value::from(io)})
}

async fn blobs_write(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    let device = match peer_gate(&s, req.headers(), true).await {
        Ok(d) => d,
        Err(e) => return e,
    };
    let body = match read_packed(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let items = |k: &str| -> Payload { body.get(k).as_obj().map(|o| o.iter().filter_map(|(n, b)| blobs::bytes_of(b).map(|b| (n.to_string(), b))).collect()).unwrap_or_default() };
    let lb = local_blobs(&s);
    let (a, i) = (items("assets"), items("inlays"));
    drop(body);
    let mut written = 0;
    match lb.write(Kind::Assets, a).await {
        Ok(n) => written += n,
        Err(e) => return err_resp(e),
    }
    match lb.write(Kind::Inlays, i).await {
        Ok(n) => written += n,
        Err(e) => return err_resp(e),
    }
    if written > 0 {
        let did = device.get("deviceId").as_str().unwrap_or("").to_string();
        *s.vol.lock().unwrap().inbound_files.entry(did).or_insert(0.0) += written as f64;
    }
    json_resp(200, jsobj! {"written" => written as f64})
}

async fn base_route(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    // Not refused while resting: it records what a pass already applied here.
    let device = match peer_gate(&s, req.headers(), false).await {
        Ok(d) => d,
        Err(e) => return e,
    };
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let did = device.get("deviceId").as_str().unwrap_or("").to_string();
    let base = body.get("base").clone();
    s.blocking(move |s| {
        let mut o = Obj::new();
        if let Some(b) = base.as_obj() {
            for (k, v) in b.iter() {
                o.insert(k.clone(), v.clone());
            }
        }
        meta_set(s.kv(), &format!("base/{did}"), &Value::from(o));
    })
    .await;
    json_resp(200, jsobj! {"ok" => true})
}

// ── routes this device's own UI calls ──

macro_rules! check_auth {
    ($s:expr, $h:expr) => {
        if let Err(e) = $s.state.check_auth($h) {
            return e;
        }
    };
}

async fn status_route(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let screen = header_str(req.headers(), "x-session-id").unwrap_or("").to_string();
    let now = crate::auth::now_ms();
    let (mode, last_used, paused, epoch, undo, peers, tokens) = s
        .blocking(|s| (s.sync_mode(), s.last_used_at(), s.paused_since(), s.meta("epoch").and_then(|v| v.as_f64()).unwrap_or(0.0), s.undo_state(), s.get_peers(), s.meta("tokens").filter(|t| t.is_obj()).unwrap_or_else(Value::new_obj)))
        .await;
    let ask = mode == "ask";
    let screen_now = s.screen_state();
    let (devices, devices_epoch) = s.blocking(|s| (s.other_rows(), s.meta("devicesEpoch").and_then(|v| v.as_f64()).unwrap_or(0.0))).await;
    let other_screens = {
        let mut vol = s.vol.lock().unwrap();
        if !screen.is_empty() {
            vol.screens.insert(screen.clone(), now);
        }
        vol.screens.retain(|_, seen| now - *seen <= SCREEN_SEEN_MS);
        vol.screens.keys().filter(|id| **id != screen).count()
    };
    let questions = s.question_list(&peers, &tokens);
    let vol = s.vol.lock().unwrap();
    let peer_list: Vec<Value> = peers
        .as_obj()
        .map(|o| {
            o.values()
                .map(|p| {
                    let pid = p.get("id").as_str().unwrap_or("");
                    let mut e = jsobj! {"id" => p.get("id").clone(), "name" => p.get("name").clone(), "url" => p.get("url").clone(), "urls" => Value::from(str_vals(&urls_of(p)))};
                    let st = vol.status.get(pid).cloned().unwrap_or_else(|| jsobj! {"state" => "idle"});
                    if let Some(so) = st.as_obj() {
                        for (k, v) in so.iter() {
                            e.set(k, v.clone());
                        }
                    }
                    e
                })
                .collect()
        })
        .unwrap_or_default();
    let inbound: Vec<Value> = tokens
        .as_obj()
        .map(|o| {
            o.values()
                .map(|d| {
                    let did = d.get("deviceId").as_str().unwrap_or("");
                    jsobj! {
                        "id" => d.get("deviceId").clone(), "name" => d.get("name").clone(), "pairedAt" => d.get("pairedAt").clone(),
                        "lastSeenAt" => vol.inbound_seen.get(did).map(|t| Value::Num(*t)).unwrap_or(Value::Null),
                        "paused" => vol.inbound_paused.contains(did),
                        // Waiting for both devices' screens; only while that device keeps calling.
                        "standby" => if now as f64 - vol.inbound_seen.get(did).copied().unwrap_or(0.0) < 60_000.0 { vol.inbound_standby.get(did).cloned().unwrap_or(Value::Null) } else { Value::Null },
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    let syncing = s.running.lock().unwrap().is_some();
    let body = jsobj! {
        "deviceId" => s.device_id.as_str(),
        "name" => s.device_name.as_str(),
        "syncing" => syncing,
        "ask" => ask,
        "mode" => mode,
        "screen" => screen_now,
        "lastUsedAt" => last_used.map(Value::Num).unwrap_or(Value::Null),
        "paused" => match paused { Some(at) => jsobj! {"at" => at}, None => Value::Null },
        "otherScreens" => other_screens as f64,
        "questions" => Value::from(questions),
        "progress" => vol.progress.clone().unwrap_or(Value::Null),
        "dataEpoch" => epoch,
        "devices" => devices,
        "devicesEpoch" => devices_epoch,
        "undo" => undo,
        "passwordSet" => s.state.auth.has_password(),
        "peers" => Value::from(peer_list),
        "inboundDevices" => tokens.as_obj().map(|o| o.len()).unwrap_or(0) as f64,
        "inbound" => Value::from(inbound),
    };
    drop(vol);
    json_resp(200, body)
}

fn clean_url(v: &Value) -> String {
    let s = if v.is_nullish() { String::new() } else { crate::jsjson::to_js_string(v) };
    s.trim().trim_end_matches('/').to_string()
}

async fn peers_add(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    if let Err(e) = locked_refusal(&s) {
        return e;
    }
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let url = clean_url(body.get("url"));
    let first_sync = body.get("firstSync").clone();
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return json_resp(400, jsobj! {"error" => "url must start with http:// or https://"});
    }
    if !first_sync.as_str().map(|m| session::FIRST_SYNC_MODES.contains(&m)).unwrap_or(false) {
        return json_resp(400, jsobj! {"error" => "firstSync is required", "modes" => Value::from(session::FIRST_SYNC_MODES.iter().map(|m| Value::from(*m)).collect::<Vec<_>>())});
    }
    let password = if body.get("password").is_nullish() { String::new() } else { crate::jsjson::to_js_string(body.get("password")) };
    let peer = match s.pair_with(&url, &password).await {
        Ok(p) => p,
        Err(e) => return json_resp(502, jsobj! {"error" => e.message.as_str(), "code" => e.code.as_deref().unwrap_or("PAIR_FAILED")}),
    };
    if peer.get("id").as_str() == Some(s.device_id.as_str()) {
        return json_resp(400, jsobj! {"error" => "That address is this device."});
    }
    let addresses = peer.get("addresses").as_arr().cloned().unwrap_or_default();
    let mut paired = peer.clone();
    paired.delete("addresses");
    let pid = crate::jsjson::to_js_string(peer.get("id"));
    let existing = s.blocking(|s| s.get_peers()).await.get(&pid).clone();
    let saved = if existing.truthy() {
        let mut e = existing.clone();
        e.set("name", paired.get("name").clone());
        e.set("token", paired.get("token").clone());
        e.set("url", paired.get("url").clone());
        let mut all = vec![paired.get("url").clone()];
        all.extend(str_vals(&urls_of(&existing)));
        all.extend(addresses);
        e.set("urls", Value::from(str_vals(&unique(all))));
        e
    } else {
        let mut e = paired.clone();
        let mut all = vec![paired.get("url").clone()];
        all.extend(addresses);
        e.set("urls", Value::from(str_vals(&unique(all))));
        e.set("firstSync", first_sync);
        e
    };
    let sv = saved.clone();
    s.blocking(move |s| s.save_peer(&sv)).await;
    match s.sync_peer(saved, false).await {
        Ok(report) => json_resp(
            200,
            jsobj! {"ok" => true, "peer" => jsobj! {"id" => peer.get("id").clone(), "name" => peer.get("name").clone(), "url" => peer.get("url").clone()}, "report" => report.map(|r| summarize(&r)).unwrap_or(Value::Null)},
        ),
        Err(e) => json_resp(502, jsobj! {"error" => e.message.as_str(), "code" => "FIRST_SYNC_FAILED", "peer" => jsobj! {"id" => peer.get("id").clone()}}),
    }
}

async fn peers_delete(Extension(r): Extension<SyncRef>, Path(id): Path<String>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let id2 = id.clone();
    s.blocking(move |s| {
        let _g = s.meta_lock.lock().unwrap();
        let mut peers = s.get_peers();
        peers.delete(&id2);
        s.set_meta("peers", &peers);
    })
    .await;
    let mut vol = s.vol.lock().unwrap();
    vol.status.remove(&id);
    vol.settled.remove(&id);
    vol.questions.shift_remove(&id);
    vol.decisions.remove(&id);
    drop(vol);
    json_resp(200, jsobj! {"ok" => true})
}

async fn peers_urls(Extension(r): Extension<SyncRef>, Path(id): Path<String>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let peer = s.blocking(|s| s.get_peers()).await.get(&id).clone();
    if !peer.truthy() {
        return json_resp(404, jsobj! {"error" => "Unknown device"});
    }
    let url = clean_url(body.get("url"));
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return json_resp(400, jsobj! {"error" => "url must start with http:// or https://"});
    }
    let hello = async {
        let r = s.client.get(format!("{url}/api/sync/hello")).timeout(PROBE_TIMEOUT).send().await.map_err(|_| "fetch failed".to_string())?;
        let b = r.bytes().await.map_err(|_| "fetch failed".to_string())?;
        crate::jsjson::parse(&b)
    };
    let hello = match hello.await {
        Ok(h) => h,
        Err(e) => return json_resp(502, jsobj! {"error" => e.as_str(), "code" => "UNREACHABLE"}),
    };
    if hello.get("app").as_str() != Some(APP_TAG) || !super::entities::strict_eq(hello.get("deviceId"), peer.get("id")) {
        return json_resp(409, jsobj! {"error" => "Another device answered at that address.", "code" => "OTHER_DEVICE"});
    }
    let mut saved = peer.clone();
    let mut all = str_vals(&urls_of(&peer));
    all.push(Value::from(url.as_str()));
    saved.set("urls", Value::from(str_vals(&unique(all))));
    let sv = saved.clone();
    s.blocking(move |s| s.save_peer(&sv)).await;
    json_resp(200, jsobj! {"ok" => true, "urls" => Value::from(str_vals(&urls_of(&saved)))})
}

async fn history(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let h = s.blocking(|s| s.meta("history")).await.filter(|h| !h.is_nullish()).unwrap_or_else(Value::new_arr);
    json_resp(200, jsobj! {"entries" => h})
}

async fn run_route(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    if let Err(e) = locked_refusal(&s) {
        return e;
    }
    if s.blocking(|s| s.paused_since()).await.is_some() {
        return json_resp(409, jsobj! {"error" => "This device is resting.", "code" => "SYNC_PAUSED"});
    }
    // Asked for by hand: questions put off with "later" come back.
    s.vol.lock().unwrap().snoozed.clear();
    let reports = s.sync_all().await;
    let mut out = Obj::new();
    if let Some(o) = reports.as_obj() {
        for (k, v) in o.iter() {
            out.insert(k.clone(), if v.truthy() { summarize(v) } else { Value::Null });
        }
    }
    json_resp(200, jsobj! {"ok" => true, "reports" => Value::from(out)})
}

async fn answer(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    if let Err(e) = locked_refusal(&s) {
        return e;
    }
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let outgoing = body.get("role").as_str() == Some("outgoing");
    let peer_id = crate::jsjson::to_js_string(body.get("peerId"));
    let question = {
        let vol = s.vol.lock().unwrap();
        if outgoing { vol.questions.get(&peer_id).cloned() } else { vol.inbound_questions.get(&peer_id).cloned() }
    };
    let mut raw = body.clone();
    raw.set("at", Value::Num(now_ms()));
    let unknown = || json_resp(400, jsobj! {"error" => "Unknown answer", "choices" => Value::from(decide::CHOICES.iter().map(|c| Value::from(*c)).collect::<Vec<_>>())});
    let Some(checked) = decide::sanitize_decision(&raw, question.as_ref(), now_ms()) else {
        return unknown();
    };
    let Some(question) = question.filter(|q| super::entities::strict_eq(q.get("signature"), checked.get("signature"))) else {
        return json_resp(409, jsobj! {"error" => "That question is no longer open.", "code" => "QUESTION_GONE"});
    };
    // "Recently used first" becomes "this device first" or "the other
    // first" here, by the question as this device sees it.
    let resolved = match decide::resolve_recent(&raw, Some(&question)) {
        Ok(v) => v,
        Err(e) => return json_resp(409, jsobj! {"error" => decide::RecentRefused::MESSAGE, "code" => e.0}),
    };
    let Some(decision) = decide::sanitize_decision(&resolved, Some(&question), now_ms()) else {
        return unknown();
    };
    let choice_via = (decision.get("choice").clone(), if decision.get("via").is_nullish() { Value::Null } else { decision.get("via").clone() });
    let snooze_key = format!("{}:{peer_id}", if outgoing { "out" } else { "in" });
    if decision.get("choice").as_str() == Some("later") {
        s.vol.lock().unwrap().snoozed.insert(snooze_key, question.get("signature").as_str().unwrap_or("").to_string());
        return json_resp(200, jsobj! {"ok" => true, "later" => true});
    }
    s.vol.lock().unwrap().snoozed.remove(&snooze_key);
    if !outgoing {
        // The device that asked applies it with its next look (seconds).
        s.vol.lock().unwrap().inbound_decisions.insert(peer_id, decide::flip_decision(&decision));
        return json_resp(200, jsobj! {"ok" => true, "waiting" => "peer", "choice" => choice_via.0, "via" => choice_via.1});
    }
    s.vol.lock().unwrap().decisions.insert(peer_id.clone(), decision.clone());
    if s.blocking(|s| s.paused_since()).await.is_some() {
        return json_resp(200, jsobj! {"ok" => true, "waiting" => "paused"});
    }
    // A pass already under way read the state before this answer.
    s.sync_all().await;
    if s.vol.lock().unwrap().decisions.contains_key(&peer_id) {
        s.sync_all().await;
    }
    let vol = s.vol.lock().unwrap();
    let open = vol.questions.get(&peer_id).cloned();
    let waiting = match &open {
        Some(_) if vol.decisions.contains_key(&peer_id) => {
            Value::from(if vol.status.get(&peer_id).map(|s| s.get("state").as_str() == Some("paused")).unwrap_or(false) { "peer-paused" } else { "retry" })
        }
        _ => Value::Null,
    };
    let asked = open.as_ref().map(|o| !super::entities::strict_eq(o.get("signature"), decision.get("signature"))).unwrap_or(false);
    drop(vol);
    json_resp(200, jsobj! {"ok" => true, "choice" => choice_via.0, "via" => choice_via.1, "applied" => open.is_none(), "asked" => asked, "waiting" => waiting})
}

async fn settings(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    // { mode: auto | ask }; the older { ask } is still understood.
    let mode: &'static str = match (body.get("mode").as_str(), body.get("ask").as_bool()) {
        (Some("auto"), _) => "auto",
        (Some("ask"), _) => "ask",
        (_, Some(true)) => "ask",
        (_, Some(false)) => "auto",
        _ => return json_resp(400, jsobj! {"error" => "mode must be auto or ask"}),
    };
    let now_mode = s
        .blocking(move |s| {
            let _g = s.meta_lock.lock().unwrap();
            let mut st = s.meta("settings").filter(|v| v.is_obj()).unwrap_or_else(Value::new_obj);
            st.delete("ask");
            st.set("mode", Value::from(mode));
            s.set_meta("settings", &st);
            drop(_g);
            s.sync_mode()
        })
        .await;
    {
        let mut vol = s.vol.lock().unwrap();
        vol.settled.clear();
        vol.files_settled.clear();
    }
    json_resp(200, jsobj! {"ok" => true, "mode" => now_mode, "ask" => now_mode == "ask"})
}

/// A screen of this device tells where it is: home, sync, other or hidden.
/// Repeated every few seconds while shown; a screen that stops is forgotten
/// after the presence TTL. Arriving on home or sync starts a pass soon.
async fn presence(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let id = header_str(req.headers(), "x-session-id").unwrap_or("").to_string();
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    if id.is_empty() {
        return json_resp(400, jsobj! {"error" => "x-session-id is required"});
    }
    let Some(screen) = body.get("screen").as_str().filter(|v| matches!(*v, "home" | "sync" | "other" | "hidden")).map(str::to_string) else {
        return json_resp(400, jsobj! {"error" => "screen must be home, sync, other or hidden"});
    };
    let before = s.screen_state();
    let moved = {
        let mut vol = s.vol.lock().unwrap();
        let moved = vol.presence.get(&id).map(|(sc, _)| sc.as_str()) != Some(screen.as_str());
        if screen == "hidden" {
            vol.presence.shift_remove(&id);
        } else {
            vol.presence.insert(id.clone(), (screen.clone(), now_ms()));
        }
        moved
    };
    let now = s.screen_state();
    let (paused, has_peers, epoch) = s.blocking(|s| (s.paused_since().is_some(), s.get_peers().as_obj().map(|o| !o.is_empty()).unwrap_or(false), s.meta("epoch").and_then(|v| v.as_f64()).unwrap_or(0.0))).await;
    // Arrived on home or sync with every screen: catch up within seconds (the
    // pass dates what changed). Otherwise date what changed on the screen left.
    let arrived = now == "ready" && before != "ready" && !paused;
    if arrived && has_peers {
        let weak = Arc::downgrade(&s);
        tokio::spawn(async move {
            tokio::time::sleep(NOTICE_DELAY).await;
            if let Some(s) = weak.upgrade() {
                let f = s.sync_all();
                drop(s);
                f.await;
            }
        });
    } else if moved {
        s.notice_soon();
    }
    let syncing = s.running.lock().unwrap().is_some();
    let devices_epoch = s.blocking(|s| s.meta("devicesEpoch").and_then(|v| v.as_f64()).unwrap_or(0.0)).await;
    json_resp(200, jsobj! {"ok" => true, "screen" => now, "dataEpoch" => epoch, "devicesEpoch" => devices_epoch, "syncing" => syncing})
}

async fn pause(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let Some(paused) = body.get("paused").as_bool() else {
        return json_resp(400, jsobj! {"error" => "paused must be true or false"});
    };
    let (since, peers) = s
        .blocking(move |s| {
            if paused && s.paused_since().is_none() {
                s.set_meta("paused", &jsobj! {"at" => now_ms()});
            }
            if !paused {
                s.set_meta("paused", &Value::Null);
            }
            (s.paused_since(), s.get_peers())
        })
        .await;
    // Let the devices this one syncs with show it as resting. Best effort.
    if let Some(o) = peers.as_obj() {
        for peer in o.values() {
            let peer = peer.clone();
            let s2 = s.clone();
            tokio::spawn(async move {
                for url in urls_of(&peer) {
                    if s2.remote_for(&peer, &url).question(jsobj! {"paused" => paused}).await.is_ok() {
                        return;
                    }
                }
            });
        }
    }
    if !paused {
        {
            let mut vol = s.vol.lock().unwrap();
            vol.snoozed.clear();
            vol.settled.clear();
        }
        let _ = s.sync_all();
    }
    json_resp(200, jsobj! {"ok" => true, "paused" => match since { Some(at) => jsobj! {"at" => at}, None => Value::Null }})
}

async fn lan_get(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let st = s.lan.state();
    express::json(200, &st.to_json())
}

async fn lan_post(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let enabled = matches!(body.get("enabled"), Value::Bool(true));
    let port = match body.get("port") {
        Value::Num(n) if n.fract() == 0.0 && n.is_finite() => *n,
        _ => lan::DEFAULT_SYNC_PORT as f64,
    };
    // Pairing proves knowledge of the password; without one, any device could pair.
    if enabled && !s.state.auth.has_password() {
        return json_resp(409, jsobj! {"error" => "Set a password before accepting devices on the local network.", "code" => "PASSWORD_REQUIRED"});
    }
    let result = if enabled {
        if !(0.0..65536.0).contains(&port) {
            Err(("ERR_SOCKET_BAD_PORT", format!("options.port should be >= 0 and < 65536. Received type number ({}).", crate::jsjson::number_to_string(port))))
        } else {
            s.lan.enable(port as u16, s.lan_router()).await.map_err(|e| ("LAN_FAILED", e))
        }
    } else {
        s.lan.disable();
        Ok(s.lan.state())
    };
    match result {
        Ok(st) => {
            let saved = jsobj! {"enabled" => enabled, "port" => st.port.map(|p| p as f64).unwrap_or(port)};
            s.blocking(move |s| s.set_meta("lan", &saved)).await;
            express::json(200, &st.to_json())
        }
        Err((code, e)) => json_resp(409, jsobj! {"error" => e.as_str(), "code" => if e.contains("EADDRINUSE") { "EADDRINUSE" } else if e.contains("EACCES") { "EACCES" } else { code }}),
    }
}

async fn undo(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    if let Err(e) = locked_refusal(&s) {
        return e;
    }
    let s2 = s.clone();
    let restored: Result<bool, String> = s
        .state
        .with_db(move |ctx, st| {
            if !s2.undo_state().get("available").truthy() {
                return Ok(false);
            }
            let r = (|| -> Result<(), String> {
                ctx.flush_pending(st).map_err(|e| e.message)?;
                ctx.kv
                    .tx(|c| {
                        crate::kv::raw::copy_value(c, SYNC_UNDO_KEY, DB_BLOB_KEY)?;
                        crate::plugin_storage::restore_from(c, SYNC_UNDO_ID)
                    })
                    .map_err(|e| e.to_string())?;
                let _ = crate::snapshots::trim(&ctx.kv, None);
                ctx.invalidate(st);
                let _ = ctx.kv.del(crate::db::REMOTE_MIGRATION_MARKER);
                if let Ok(Some(raw)) = ctx.kv.get(DB_BLOB_KEY) {
                    match ctx.decode_with_persistent_ids(st, bytes::Bytes::from(raw), false) {
                        Ok(db) => {
                            ctx.init_chat_store_from_disk(st, db);
                        }
                        Err(e) => log::warn!("[Snapshot restore] post-restore decode failed: {e}"),
                    }
                }
                Ok(())
            })();
            {
                let mut c = s2.cache.lock().unwrap();
                c.fingerprint = None;
                c.db = None;
            }
            s2.bump_epoch();
            s2.state.session_lock.revoke_all();
            r?;
            s2.set_meta("undo", &Value::Null);
            let _ = ctx.kv.tx(|c| {
                crate::kv::raw::del(c, SYNC_UNDO_KEY)?;
                crate::plugin_storage::drop_snapshot(c, SYNC_UNDO_ID)
            });
            Ok(true)
        })
        .await;
    match restored {
        Ok(false) => json_resp(409, jsobj! {"error" => "Nothing to undo.", "code" => "NOTHING_TO_UNDO"}),
        Ok(true) => {
            let epoch = s.blocking(|s| s.meta("epoch").and_then(|v| v.as_f64()).unwrap_or(0.0)).await;
            json_resp(200, jsobj! {"ok" => true, "dataEpoch" => epoch})
        }
        Err(e) => err_resp(e),
    }
}

async fn discover(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let paired = s.blocking(|s| s.get_peers()).await;
    let devices: Vec<Value> = s
        .lan
        .discover(DISCOVER_TIMEOUT)
        .await
        .into_iter()
        .map(|(id, name, url)| jsobj! {"deviceId" => id.as_str(), "name" => name, "url" => url, "paired" => paired.has(&id)})
        .collect();
    json_resp(200, jsobj! {"devices" => Value::from(devices)})
}

/// POST /api/session/release (server.cjs 4082): the holder sets itself aside.
async fn session_release(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let id = header_str(req.headers(), "x-session-id").unwrap_or("");
    json_resp(200, jsobj! {"ok" => true, "released" => s.state.session_lock.release(id)})
}

#[allow(dead_code)]
fn _assert_send() {
    fn is_send<T: Send>(_: T) {}
    let _ = |s: Arc<Sync>| is_send(async move { s.sync_peer(Value::Null, false).await });
    let _: Option<Index> = None;
}
