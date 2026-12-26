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

use crate::lock::LockExt;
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
use crate::kv::Kv;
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
const HEAVY_REQUEST_TIMEOUT: Duration = Duration::from_secs(300);
const DEFAULT_INTERVAL_MS: u64 = 30_000;
const DEFAULT_RELOCATE_INTERVAL_MS: f64 = 60_000.0;
const PROBE_TIMEOUT: Duration = Duration::from_secs(12);
const HEAD_START: Duration = Duration::from_millis(80);
const DEFAULT_QUESTION_POLL_MS: u64 = 1_500;
const SCREEN_SEEN_MS: i64 = 25_000;
/// A screen's report of where it is (/api/sync/presence) holds this long.
const DEFAULT_PRESENCE_TTL_MS: f64 = 25_000.0;
/// After a screen moved, changes made before are dated this soon (notice).
const NOTICE_DELAY: Duration = Duration::from_millis(350);
const MAX_PEER_URLS: usize = 8;
const HISTORY_LIMIT: usize = 200;
const DISCOVER_TIMEOUT: Duration = Duration::from_millis(1000);
const MANUAL_DISCOVER_TIMEOUT: Duration = Duration::from_millis(1800);
const BLOB_SUMMARY_CACHE_TTL: Duration = Duration::from_secs(10);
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

fn valid_address(url: &str) -> bool {
    url.len() <= 2048 && (url.starts_with("http://") || url.starts_with("https://"))
        && !url.contains(['\\', '\r', '\n', '\t'])
        && reqwest::Url::parse(url).is_ok_and(|u| {
            u.host_str().is_some() && u.username().is_empty() && u.password().is_none()
                && u.query().is_none() && u.fragment().is_none()
        })
}

/// `unique(urls)`: http(s) strings, deduplicated, at most 8.
fn unique(urls: impl IntoIterator<Item = Value>) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for u in urls {
        let Some(s) = u.as_str() else { continue };
        if !valid_address(s) {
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
    active_probe: Option<Instant>,
    /// Last verified address, for warm paths only. A new address must
    /// identify the peer before it can receive the pairing token.
    verified: HashMap<String, (String, Instant)>,
    status: HashMap<String, Value>,
    progress: Option<Value>,
    settled: HashMap<String, String>,
    relocated_at: HashMap<String, f64>,
    questions: IndexMap<String, Value>,
    decisions: HashMap<String, Value>,
    inbound_questions: IndexMap<String, Value>,
    inbound_decisions: HashMap<String, Value>,
    inbound_paused: HashSet<String>,
    // A peer that saw us pause needs an explicit resume on the next
    // reachable pass, even when no entities or questions changed.
    resume_pending: HashSet<String>,
    inbound_seen: HashMap<String, f64>,
    inbound_files: HashMap<String, f64>,
    snoozed: HashMap<String, String>,
    screens: IndexMap<String, i64>,
    language: Option<String>,
    presence: handoff::Screens,
    /// The selected address, token, and cancellation handle for each pending long poll.
    watching: HashMap<String, (String, String, tokio::task::AbortHandle)>,
    /// Matching (owner, counter) only, never transferable to the next switch.
    received: Option<handoff::Ticket>,
    /// A proxy can accept a watch and buffer it beyond the switch deadline.
    /// Start time and whether this device requested the handoff. Only kept
    /// in memory, reset by the next activation, never compared across clocks.
    handoff_started: Option<(Instant, bool)>,
    draft: Option<draft::Draft>,
    /// peer id -> versions when files were last exchanged while waiting for the screens
    files_settled: HashMap<String, String>,
    /// device id -> {here, there} while it waits for both devices' screens
    inbound_standby: HashMap<String, Value>,
    /// peer id -> what it was last told about waiting (None: not waiting)
    told_standby: HashMap<String, Option<String>>,
    noticed_version: Option<String>,
    noticing: bool,
    notice_timer: u64,
    /// True once consecutive passes find zero reachable peers: halts background
    /// retries, LAN UDP discovery, and cached DB projections until resumed
    /// (manual sync, network recovery, new peer/URL, or inbound peer contact).
    offline_halted: bool,
    /// Consecutive all-offline passes since the last reachable peer or resume.
    offline_strikes: u8,
    /// Bumped whenever offline search is resumed or an inbound peer contacts us,
    /// preventing an older in-flight `sync_all()` from latching `offline_halted`.
    resume_epoch: u64,
    /// Monotonic generation for `touch_cache()` so only the newest timer evicts.
    cache_gen: u64,
    /// Cached `blob_version()` keyed by `(kv.blob_generation(), InlayStore::generation())`.
    blob_summary_cache: Option<(u64, u64, Instant, String)>,
    /// Throttle `notify_ui()` during fast blob/entity progress updates.
    last_progress_notify: Option<Instant>,
    last_progress_phase: Option<String>,
}

#[derive(Default)]
struct DecodedCache {
    projected: Option<Arc<projected::Projection>>,
    fingerprint: Option<Vec<u8>>,
    db: Option<Value>,
    hashes: HashMap<String, (Value, String)>,
    archive: HashMap<String, (i64, i64, Value)>,
    plugins: HashMap<String, ([u8; 32], Value)>,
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
    // Process-local only. Expiry recovers if the updating WebView disappears.
    update_hold: tokio::sync::watch::Sender<Option<Instant>>,
    running: Mutex<Option<Shared<BoxFuture<'static, Value>>>>,
    question_wake: Arc<tokio::sync::Notify>,
    peer_event: tokio::sync::watch::Sender<u64>,
    ui_event: tokio::sync::watch::Sender<u64>,
    pass_wake: Arc<tokio::sync::Notify>,
    standby_wake: Arc<tokio::sync::Notify>,
    weak: Mutex<Weak<Sync>>,
}

impl Drop for Sync {
    fn drop(&mut self) {
        self.lan.disable();
        for (_, (_, _, task)) in self.vol.lock_or_recover().watching.drain() {
            task.abort();
        }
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
        self.weak.lock_or_recover().upgrade().expect("sync alive")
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
        self.availability().0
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

    pub(super) fn is_offline_halted(&self) -> bool {
        self.vol.lock_or_recover().offline_halted
    }

    pub(super) fn halt_offline_search(&self) {
        let already = {
            let mut vol = self.vol.lock_or_recover();
            let prev = vol.offline_halted;
            vol.offline_halted = true;
            vol.offline_strikes = 0;
            vol.active_probe = None;
            vol.progress = None;
            vol.verified.clear();
            for (_, (_, _, task)) in vol.watching.drain() {
                task.abort();
            }
            prev
        };
        {
            let mut c = self.cache.lock_or_reset();
            *c = DecodedCache::default();
        }
        crate::memory::purge_os_allocator();
        if !already {
            log::info!("[Sync] No paired devices found on the network; halting background sync search to save memory.");
        }
        self.notify_ui();
    }

    pub(super) fn resume_offline_search(&self) {
        let was_halted = {
            let mut vol = self.vol.lock_or_recover();
            vol.offline_strikes = 0;
            vol.resume_epoch = vol.resume_epoch.wrapping_add(1);
            let prev = vol.offline_halted;
            if prev {
                vol.offline_halted = false;
                vol.relocated_at.clear();
            }
            prev
        };
        if was_halted {
            self.standby_wake.notify_one();
            self.question_wake.notify_one();
            self.notify_ui();
        }
    }

    fn notice(&self, even_if_busy: bool) {
        if self.locked() || self.vol.lock_or_recover().noticing || self.running.lock_or_recover().is_some() {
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
                let mut vol = me.vol.lock_or_recover();
                if vol.noticing || vol.noticed_version.as_deref() == Some(dv.as_str()) {
                    return;
                }
                vol.noticing = true;
            }
            struct NoticeGuard(Arc<Sync>);
            impl Drop for NoticeGuard {
                fn drop(&mut self) {
                    self.0.vol.lock_or_recover().noticing = false;
                }
            }
            let _guard = NoticeGuard(me.clone());
            let r = ServerLocal(me.clone())
                .run(|h| {
                    store::notice(h)?;
                    Ok(h.sync.data_version())
                })
                .await;
            let mut vol = me.vol.lock_or_recover();
            match r {
                Ok(dv2) => vol.noticed_version = Some(dv2),
                Err(e) => log::warn!("[Sync] Could not look for changes: {}", e.message),
            }
        });
    }

    fn notice_soon(&self) {
        let generation = {
            let mut vol = self.vol.lock_or_recover();
            vol.notice_timer += 1;
            vol.notice_timer
        };
        let weak = self.weak.lock_or_recover().clone();
        tokio::spawn(async move {
            tokio::time::sleep(NOTICE_DELAY).await;
            if let Some(s) = weak.upgrade() {
                if s.vol.lock_or_recover().notice_timer == generation {
                    s.notice(true);
                }
            }
        });
    }

    fn has_partners(&self) -> bool {
        self.get_peers().as_obj().map(|o| !o.is_empty()).unwrap_or(false)
            || self.meta("tokens").and_then(|t| t.as_obj().map(|o| !o.is_empty())).unwrap_or(false)
    }

    // A Lamport counter and device ID converge even on equal counters.
    // Screen IDs are local only. Keep data sync running on resting peers.
    fn activation(&self, incoming: &Value, local_screen: Option<String>) -> Value {
        let _guard = self.meta_lock.lock_or_recover();
        if local_screen.is_none() && self.paused_since().is_some() {
            return Value::Null;
        }
        let old = self.meta("activeDevice").unwrap_or(Value::Null);
        let rank = |v: &Value| {
            let n = v.get("counter").as_f64().unwrap_or(0.0);
            let id = v.get("id").as_str().unwrap_or("");
            if n.fract() != 0.0 || !(1.0..=9007199254740990.0).contains(&n) || id.is_empty() || id.len() > 128 {
                return (0u64, String::new());
            }
            (n as u64, id.to_string())
        };
        let (counter, id) = if let Some(screen) = local_screen {
            self.set_meta("activeScreen", &Value::from(screen));
            (rank(&old).0 + 1, self.device_id.clone())
        } else {
            if rank(incoming) <= rank(&old) { return old; }
            rank(incoming)
        };
        let mut next = jsobj! {"counter" => counter as f64, "id" => id.as_str()};
        if let Some(from) = incoming.get("from").as_str().filter(|f| !f.is_empty() && f.len() <= 128 && *f != id) {
            next.set("from", from.into());
        }
        self.set_meta("activeDevice", &next);
        self.set_meta("receivedTicket", &Value::Null);
        {
            let mut v = self.vol.lock_or_recover();
            v.received = None;
            v.handoff_started = next.has("from").then(|| (Instant::now(), id == self.device_id));
            v.activate_draft(&self.device_id, &next);
        }
        self.notify_peers();
        self.notify_ui();
        self.pass_wake.notify_one();
        if next.has("from") { self.standby_wake.notify_one(); }
        next
    }

    fn probe_activation(&self, peers: &Value, force: bool) {
        let mut vol = self.vol.lock_or_recover();
        if !force && vol.active_probe.is_some_and(|t| t.elapsed().as_secs() < 10) { return; }
        vol.active_probe = Some(Instant::now());
        drop(vol);
        if let Some(map) = peers.as_obj() {
            for (pid, peer) in map.iter() {
                if !force && self.vol.lock_or_recover().watching.contains_key(pid.as_str()) { continue; }
                let peer = peer.clone();
                let s = self.me();
                tokio::spawn(async move {
                    let Some(active) = s.blocking(|s| s.paused_since().is_none()
                        .then(|| s.meta("activeDevice").unwrap_or(Value::Null))).await else { return };
                    if let Ok(answer) = s.signal_peer(&peer, jsobj! {"activation" => active}).await {
                        if answer.has("activation") {
                            s.blocking(move |s| s.activation(answer.get("activation"), None)).await;
                        }
                    }
                });
            }
        }
    }

    fn updating(&self) -> bool {
        crate::app_shell::installing() || self.update_hold.borrow().is_some_and(|until| until > Instant::now())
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
        let _g = self.meta_lock.lock_or_recover();
        if crate::jsjson::stringify(&rows) == crate::jsjson::stringify(&self.other_rows()) {
            return;
        }
        self.set_meta("devices", &rows);
        let n = self.meta("devicesEpoch").and_then(|v| v.as_f64()).unwrap_or(0.0);
        self.set_meta("devicesEpoch", &Value::Num(n + 1.0));
        self.notify_ui();
        self.notify_peers();
        self.pass_wake.notify_one();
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
        let _g = self.meta_lock.lock_or_recover();
        let n = self.meta("epoch").and_then(|v| v.as_f64()).unwrap_or(0.0);
        self.set_meta("epoch", &Value::Num(n + 1.0));
        self.notify_ui();
        self.notify_peers();
        self.pass_wake.notify_one();
    }

    fn record_history(&self, entry: Value) {
        let _g = self.meta_lock.lock_or_recover();
        let mut h: Vec<Value> = self.meta("history").and_then(|v| v.as_arr().cloned()).unwrap_or_default();
        h.insert(0, entry);
        h.truncate(HISTORY_LIMIT);
        self.set_meta("history", &Value::from(h));
    }

    fn get_peers(&self) -> Value {
        self.meta("peers").filter(|p| p.is_obj()).unwrap_or_else(Value::new_obj)
    }

    fn save_peer(&self, peer: &Value) {
        let _g = self.meta_lock.lock_or_recover();
        let mut peers = self.get_peers();
        let id = peer.get("id").as_str().unwrap_or("").to_string();
        peers.set(&id, peer.clone());
        self.set_meta("peers", &peers);
    }

    /// A device removed meanwhile stays removed.
    fn update_peer(&self, peer: &Value) {
        let _g = self.meta_lock.lock_or_recover();
        let mut peers = self.get_peers();
        let id = peer.get("id").as_str().unwrap_or("").to_string();
        let current = peers.get(&id);
        if current.is_obj() && current.get("token").as_str() == peer.get("token").as_str() {
            let mut next = peer.clone();
            if !current.has("firstSync") { next.delete("firstSync"); }
            let mut urls = str_vals(&urls_of(&next));
            urls.extend(str_vals(&urls_of(current)));
            next.set("urls", Value::from(str_vals(&unique(urls))));
            peers.set(&id, next);
            self.set_meta("peers", &peers);
        }
    }

    /// Cheap summary of KV blobs (`assets/`, `inlay_meta/`, `coldstorage/`) and
    /// `save/inlays/` files so `sync_version()` notices blob-only changes.
    /// Cached by `(kv.blob_generation(), InlayStore::generation())` (with a 10s
    /// TTL fallback for external disk edits) so `/api/sync/version` never stalls
    /// scanning thousands of asset rows or inlay files under a probe timeout.
    fn blob_version(&self) -> String {
        let kv_gen = self.kv().blob_generation();
        let inlay_gen = crate::inlays::InlayStore::generation();
        {
            let vol = self.vol.lock_or_recover();
            if let Some((kg, ig, at, ref cached)) = vol.blob_summary_cache {
                if kg == kv_gen && ig == inlay_gen && at.elapsed() < BLOB_SUMMARY_CACHE_TTL {
                    return cached.clone();
                }
            }
        }
        let (ac, ab, au) = crate::assets::blob_sync_summary(self.kv()).unwrap_or((0, 0, 0));
        let (ic, ib, iu) = crate::inlays::InlayStore::new(&self.state.cfg.save_dir()).summary_raw().unwrap_or((0, 0, 0));
        // A peer upgrading from 1.5.1 must invalidate settled file pairs
        // even if every file is unchanged. It can now receive empty-file repairs.
        let summary = format!("r1.{ac}.{ab}.{au}.{ic}.{ib}.{iu}");
        self.vol.lock_or_recover().blob_summary_cache = Some((kv_gen, inlay_gen, Instant::now(), summary.clone()));
        summary
    }

    /// Device pointers and blob summaries live outside undo snapshots but do affect
    /// a peer's synced state. Keep them after the final `|` so `rsplit_once('|')`
    /// recovers `data_version()`.
    fn sync_version(&self) -> String {
        let epoch = self.meta("devicesEpoch").and_then(|v| v.as_f64()).unwrap_or(0.0);
        format!("{}|{epoch}:{}", self.data_version(), self.blob_version())
    }

    /// dataVersion(): database.bin's version (including in-process generation to
    /// prevent same-millisecond write collisions) plus the plugin rows.
    fn data_version(&self) -> String {
        let db_part = self.db_version();
        let gen = self.state.db.doc.generation();
        let rows = self
            .plugin_rows()
            .into_iter()
            .map(|(k, size, upd)| Value::from(vec![Value::from(k.as_str()), Value::Num(size as f64), upd.map(|u| Value::Num(u as f64)).unwrap_or(Value::Null)]))
            .collect::<Vec<_>>();
        let json = crate::jsjson::stringify(&Value::from(rows)).unwrap_or_default();
        format!("{db_part}:{gen}|{}", sha256_hex(&json))
    }

    /// database.bin's own version (Node `deps.dataVersion()`): its write time, or `pending:` while a save is not written yet.
    fn db_version(&self) -> String {
        if self.state.db.persist_pending() || self.state.db.persist_in_flight() {
            format!("pending:{}:{}", now_ms(), rand_f64())
        } else {
            self.state.db.doc.updated_at().ok().flatten().unwrap_or(0).to_string()
        }
    }

    /// Plugin storage rows: (key, size, updated_at).
    fn plugin_rows(&self) -> Vec<(String, i64, Option<i64>)> {
        crate::plugin_storage::list_versioned(&self.kv().lock()).unwrap_or_default()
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
        let lang = self.vol.lock_or_recover().language.clone();
        match lang.as_deref() {
            Some("ko") => "충돌 사본".into(),
            Some("en") => "conflict copy".into(),
            Some(_) => "conflict copy".into(),
            None => "충돌 사본".into(),
        }
    }

    fn touch_cache(&self) {
        self.cache.lock_or_reset().last_used = Some(Instant::now());
        let gen = {
            let mut vol = self.vol.lock_or_recover();
            vol.cache_gen = vol.cache_gen.wrapping_add(1);
            vol.cache_gen
        };
        let weak = self.weak.lock_or_recover().clone();
        tokio::spawn(async move {
            tokio::time::sleep(CACHE_TTL + Duration::from_millis(50)).await;
            if let Some(s) = weak.upgrade() {
                if s.vol.lock_or_recover().cache_gen != gen {
                    return;
                }
                let freed = {
                    let mut c = s.cache.lock_or_reset();
                    if c.last_used.map(|t| t.elapsed() >= CACHE_TTL).unwrap_or(true) {
                        let had_data = c.projected.is_some() || c.db.is_some() || !c.hashes.is_empty() || !c.archive.is_empty();
                        *c = DecodedCache::default();
                        had_data
                    } else {
                        false
                    }
                };
                if freed {
                    crate::memory::purge_os_allocator();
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

macro_rules! sync_or_resp {
    ($r:expr) => {
        match $r.get() {
            Ok(s) => s,
            Err(e) => return e,
        }
    };
}

macro_rules! check_auth {
    ($s:expr, $h:expr) => {
        if let Err(e) = $s.state.check_auth($h) {
            return e;
        }
    };
}

mod host;
mod chat_blocks;
mod projected;
mod remote;
mod connect;
mod handoff;
mod draft;
mod report;
mod passes;
mod peer_routes;
mod ui_routes;
mod setup;

use host::*;
use remote::*;
use report::*;
use peer_routes::*;
use ui_routes::*;
pub use setup::router;

#[allow(dead_code)]
fn _assert_send() {
    fn is_send<T: Send>(_: T) {}
    let _ = |s: Arc<Sync>| is_send(async move { s.sync_peer(Value::Null, false).await });
    let _: Option<Index> = None;
}
