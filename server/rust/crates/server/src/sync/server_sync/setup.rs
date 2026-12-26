//! Building the routes and the sync state, and the background loops.

use super::*;

/// The sync routes (peer + UI) and `/api/session/release`; starts the
/// background loop. Call once, inside the runtime (from `routes::router`).
pub fn router(state: &AppState) -> Router<AppState> {
    let device_id = std::fs::read_to_string(state.cfg.save_dir().join("__instance_id")).map(|s| s.trim().to_string()).unwrap_or_default();
    let device_name = state.cfg.env.get("POCKETRISU_DEVICE_NAME").filter(|s| !s.is_empty()).cloned().unwrap_or_else(hostname);
    // A moved LAN address can now belong to a different device. Never
    // forward pairing headers/passwords through HTTP redirects or a proxy.
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .tcp_nodelay(true)
        .tcp_keepalive(Duration::from_secs(15))
        .pool_max_idle_per_host(6)
        .pool_idle_timeout(Duration::from_secs(60))
        .connect_timeout(Duration::from_secs(12))
        .build()
        .expect("sync HTTP client");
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
        update_hold: tokio::sync::watch::channel(None).0,
        running: Mutex::new(None),
        question_wake: Arc::new(tokio::sync::Notify::new()),
        peer_event: tokio::sync::watch::channel(crate::auth::now_ms() as u64).0,
        ui_event: tokio::sync::watch::channel(crate::auth::now_ms() as u64).0,
        pass_wake: Arc::new(tokio::sync::Notify::new()),
        standby_wake: Arc::new(tokio::sync::Notify::new()),
        weak: Mutex::new(Weak::new()),
    });
    *sync.weak.lock_or_recover() = Arc::downgrade(&sync);
    let relay = sync.meta("settings").is_some_and(|v| v.get("relay").as_bool() == Some(true));
    let persisted_received = sync.meta("receivedTicket").as_ref().and_then(handoff::ticket);
    {
        let mut vol = sync.vol.lock_or_recover();
        vol.presence.relay = relay;
        vol.received = persisted_received;
    }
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
        .route("/api/sync/handoff-draft", post(draft::local_draft))
        .route("/api/sync/events/{last}", get(events_route))
        .route("/api/sync/peers", post(peers_add))
        .route("/api/sync/peers/{id}", delete(peers_delete))
        .route("/api/sync/peers/{id}/urls", post(peers_urls))
        .route("/api/sync/peers/{id}/first-sync", post(peers_first_sync))
        .route("/api/sync/probe", post(probe_route))
        .route("/api/sync/history", get(history))
        .route("/api/sync/run", post(run_route))
        .route("/api/sync/answer", post(answer))
        .route("/api/sync/settings", post(settings))
        .route("/api/sync/presence", post(presence))
        .route("/api/sync/update-hold", post(update_hold))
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

pub(super) fn start(sync: &Arc<Sync>) {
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
            // Stop all periodic probes, LAN discovery, and DB decoding when no
            // peer was found on the network; resume on manual sync or peer contact.
            if s.is_offline_halted() {
                continue;
            }
            // Fast-skip when this device has no paired peers or inbound tokens
            // so idle single-device installs do zero background sync work.
            let (has_peers, has_partners) = s
                .blocking(|s| {
                    let has_p = s.get_peers().as_obj().map(|o| !o.is_empty()).unwrap_or(false);
                    let has_t = s.meta("tokens").and_then(|t| t.as_obj().map(|o| !o.is_empty())).unwrap_or(false);
                    (has_p, has_p || has_t)
                })
                .await;
            if !has_partners {
                continue;
            }
            if has_peers {
                let f = s.sync_all();
                drop(s);
                f.await;
            }
            if let Some(s) = weak.upgrade() {
                if !s.is_offline_halted() {
                    s.notice(false);
                }
            }
        }
    });
    // A presence change, incoming activation or remote revision can arrive
    // during a pass. Coalesce bursts and run one pass *after* the busy one.
    let weak = Arc::downgrade(sync);
    let wake = sync.pass_wake.clone();
    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = wake.notified() => {}
                _ = tokio::time::sleep(Duration::from_secs(60)) => {
                    if weak.strong_count() == 0 { break; }
                    continue;
                }
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
            let Some(s) = weak.upgrade() else { break };
            if s.is_offline_halted() { continue; }
            let current = s.running.lock_or_recover().clone();
            if let Some(pass) = current { pass.await; }
            s.sync_all().await;
        }
    });
    // Entering standby must interrupt the long idle sleep. A blocked or
    // buffered /watch cannot delay a handoff past the UI's 12 s deadline.
    // Do not issue an immediate follow-up pass on every standby response.
    let weak = Arc::downgrade(sync);
    let wake = sync.standby_wake.clone();
    tokio::spawn(async move {
        let idle_poll = Duration::from_millis(poll.max(30_000));
        loop {
            let Some(s) = weak.upgrade() else { break };
            let (active, fast_handoff) = (s.poll_standby(), s.is_active_handoff());
            drop(s);
            if !active {
                tokio::select! {
                    _ = wake.notified() => {}
                    _ = tokio::time::sleep(idle_poll) => {}
                }
                continue;
            }
            let wait_ms = if fast_handoff { poll.min(400) } else { poll };
            tokio::time::sleep(Duration::from_millis(wait_ms)).await;
            let Some(s) = weak.upgrade() else { break };
            if s.poll_standby() {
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
            let open = !s.is_offline_halted() && !s.vol.lock_or_recover().questions.is_empty();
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
            if !s.is_offline_halted() && !s.vol.lock_or_recover().questions.is_empty() {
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
        // Let the initial cold-boot /api/read claim the storage queue first
        // before starting background peer synchronization.
        tokio::time::sleep(Duration::from_millis(1500)).await;
        let f = s.sync_all();
        drop(s);
        f.await;
    });
}
