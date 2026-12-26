//! This device's side of a pass: the storage host that runs inside the
//! storage queue ([`ServerHost`]), the decoded-database and hash caches it
//! keeps, and [`ServerLocal`] / [`MetaOnly`] for the session code.

use super::*;

// ── the storage host (runs inside the storage queue) ───────────────────────

/// True when running on Android/iOS (compile-time or shell platform config).
fn is_mobile_platform(shell_platform: &str) -> bool {
    cfg!(any(target_os = "android", target_os = "ios"))
        || shell_platform.eq_ignore_ascii_case("android")
        || shell_platform.eq_ignore_ascii_case("ios")
}

/// Only pre-warm the client DB view cache after sync on non-mobile platforms
/// while the screen is visible; mobile and hidden shells load lazily on demand
/// to avoid post-sync heap spikes under strict OS LMK limits.
fn should_prewarm_view_cache(shell_platform: &str, screen_visible: bool) -> bool {
    !is_mobile_platform(shell_platform) && screen_visible
}

/// Content fingerprint of the database document (`DocStore::fingerprint`;
/// legacy: database.bin's bytes, or the chunk hashes of a chunked value).
fn db_fingerprint(ctx: &DbCtx) -> Result<Option<Vec<u8>>, String> {
    ctx.doc.fingerprint().map_err(|e| e.to_string())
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

pub(super) struct ServerHost<'a> {
    pub(super) sync: &'a Sync,
    pub(super) ctx: &'a DbCtx,
    pub(super) st: &'a mut DbState,
    pub(super) projected: Option<Arc<projected::Projection>>,
    pub(super) edits: HashSet<String>,
}

impl ServerHost<'_> {
    pub(super) fn index_snapshot(&mut self) -> Result<IndexResult, String> {
        let mut result = store::index(self)?;
        result.snapshot = Some(self.sync.sync_version());
        Ok(result)
    }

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
        let saved = match self.ctx.doc.size().map_err(|e| e.to_string())? {
            Some(_) => {
                let doc = &self.ctx.doc;
                self.ctx
                    .kv
                    .tx(|c| {
                        doc.snapshot_to_in(c, SYNC_UNDO_KEY)?;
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
    fn read_entities(&mut self, purpose: store::ReadPurpose<'_>) -> Result<crate::sync::entities::Entities, String> {
        self.entities_for(purpose)
    }
    fn read_full_db(&mut self) -> Result<Value, String> {
        let (db, lang) = local_data::read_full_db(self)?;
        self.sync.vol.lock_or_recover().language = lang;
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
        let mut c = self.sync.cache.lock_or_reset();
        if let Some((old, h)) = c.hashes.get(id) {
            if same_tree(old, v) {
                return h.clone();
            }
        }
        drop(c);
        let h = crate::sync::entities::entity_hash(id, v);
        c = self.sync.cache.lock_or_reset();
        c.hashes.insert(id.to_string(), (v.clone(), h.clone()));
        h
    }
    /// Same values as `hash_entity` one by one; the entities the cache does
    /// not answer for are hashed on up to 4 threads (a freshly decoded
    /// database hashes every chat).
    fn hash_entities(&mut self, entities: &crate::sync::entities::Entities) -> Vec<String> {
        let mut out: Vec<Option<String>> = vec![None; entities.len()];
        let mut misses: Vec<usize> = Vec::new();
        {
            let c = self.sync.cache.lock_or_reset();
            for (i, (id, v)) in entities.iter().enumerate() {
                if let Some(hash) = self.projected.as_ref().and_then(|p| p.hash(id, v)) {
                    out[i] = Some(hash.to_owned());
                    continue;
                }
                match c.hashes.get(id) {
                    Some((old, h)) if same_tree(old, v) => out[i] = Some(h.clone()),
                    _ => misses.push(i),
                }
            }
        }
        let computed = hash_in_parallel(entities, &misses);
        let mut c = self.sync.cache.lock_or_reset();
        // A live watch keeps extending the cache lifetime. Do not retain
        // removed plugins, or whole chat bodies superseded by row digests.
        c.hashes.retain(|id, _| entities.contains_key(id) && !(self.projected.is_some() && id.starts_with("chat:")));
        for (&i, h) in misses.iter().zip(computed) {
            let (id, v) = entities.get_index(i).expect("index in range");
            c.hashes.insert(id.clone(), (v.clone(), h.clone()));
            out[i] = Some(h);
        }
        out.into_iter().map(|h| h.expect("every entity hashed")).collect()
    }
}

/// `entity_hash` of `entities[i]` for each i of `which`, in that order.
fn hash_in_parallel(entities: &crate::sync::entities::Entities, which: &[usize]) -> Vec<String> {
    use std::sync::atomic::{AtomicUsize, Ordering};
    let one = |i: usize| {
        let (id, v) = entities.get_index(i).expect("index in range");
        crate::sync::entities::entity_hash(id, v)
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
        if let Some(p) = &self.projected { return Ok(Some(p.view.clone())); }
        // Locked: "no database.bin" must not read as an empty database.
        self.ctx.refuse_if_locked().map_err(|e| e.message)?;
        let t = Instant::now();
        let pending = self.ctx.persist_pending();
        self.ctx.flush_pending(self.st).map_err(|e| e.message)?;
        if pending {
            log::debug!("[Sync] read: flush {} ms", t.elapsed().as_millis());
        }
        let fp = db_fingerprint(self.ctx)?;
        let Some(fp) = fp else { return Ok(None) };
        {
            let c = self.sync.cache.lock_or_reset();
            if c.fingerprint.as_deref() == Some(fp.as_slice()) {
                if let Some(db) = &c.db {
                    return Ok(Some(db.clone()));
                }
            }
        }
        log::debug!("[Sync] read: cache miss after {} ms", t.elapsed().as_millis());
        // Legacy: the stored bytes decoded; the row store: rebuilt from its rows.
        let Some(db) = self.ctx.decode_stored(self.st, false).map_err(|e| e.message)? else { return Ok(None) };
        log::debug!("[Sync] read: decode {} ms", t.elapsed().as_millis());
        let unmerged = !crate::archive::find_unmerged(&self.ctx.kv, &db).is_empty();
        let db = if unmerged { self.ctx.restore_archived_chats_for_disk(self.st, &db, "sync")? } else { db };
        if !unmerged {
            // The decode may have rewritten the blob (id fixes): key the cache by what is stored now.
            if let Ok(Some(after)) = db_fingerprint(self.ctx) {
                let mut c = self.sync.cache.lock_or_reset();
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
        let encoded = match &self.projected {
            Some(p) => p.prepare(self.ctx.doc.generation(), &db, &self.edits)?,
            None => self.ctx.doc.prepare(&db),
        };
        lap("encode");
        drop(db);
        let doc = &self.ctx.doc;
        {
            let mut c = self.sync.cache.lock_or_reset();
            c.projected = None;
            c.fingerprint = None;
            c.db = None;
        }
        self.ctx
            .kv
            .tx(|c| {
                doc.write_in(c, &encoded)?;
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
        // Invalidate stale view + chat store. On desktop with a visible screen,
        // pre-warm the lightweight client view cache so the reloading page's
        // GET /api/read returns from warm memory; skip on mobile or hidden
        // screens to avoid post-sync RAM spikes under OS LMK limits.
        self.ctx.invalidate(self.st);
        let platform = self.sync.state.cfg.shell_platform.as_str();
        if should_prewarm_view_cache(platform, crate::app_shell::screen_visible()) {
            if self.ctx.load_cache_if_missing(self.st, false).unwrap_or(false) {
                let _ = self.ctx.view_bytes(self.st);
                let _ = self.ctx.refresh_etag(self.st);
            }
        } else if is_mobile_platform(platform) {
            let _ = crate::memory::purge_os_allocator();
        }
        Ok(())
    }

    fn plugins_read_all(&mut self) -> Result<IndexMap<String, Value>, String> {
        // Reusing a value requires identical bytes. Neither the length
        // nor a millisecond timestamp can distinguish rapid plugin writes.
        let mut old = std::mem::take(&mut self.sync.cache.lock_or_reset().plugins);
        let mut rows = Vec::with_capacity(old.len());
        self.ctx.kv.tx(|c| crate::plugin_storage::visit_raw(c, |key, bytes| {
            let hash: [u8; 32] = Sha256::digest(bytes).into();
            let value = match old.remove(&key) {
                Some((previous, value)) if hash == previous => Ok(value),
                _ => Err(bytes.to_vec()),
            };
            rows.push((key, hash, value));
        })).map_err(|e| e.to_string())?;
        drop(old);
        let mut out = IndexMap::with_capacity(rows.len());
        let mut next = HashMap::with_capacity(rows.len());
        for (k, hash, value) in rows {
            let v = match value {
                Ok(cached) => cached,
                Err(raw) => crate::jsjson::parse(String::from_utf8_lossy(&raw).as_bytes())
                    .map_err(|e| format!("plugin storage value {k} is unreadable: {e}"))?,
            };
            next.insert(k.clone(), (hash, v.clone()));
            out.insert(k, v);
        }
        self.sync.cache.lock_or_reset().plugins = next;
        Ok(out)
    }

    fn archive_read(&mut self, stub: &Value) -> Result<Value, String> {
        let cha = stub.get("chaId").as_str().unwrap_or("").to_string();
        let at = stub.get("archivedAt").as_f64().unwrap_or(0.0) as i64;
        let key = crate::archive::row_key(&cha, at);
        let size = self.ctx.kv.size(&key).ok().flatten().unwrap_or(-1);
        let upd = self.ctx.kv.updated_at(&key).ok().flatten().unwrap_or(-1);
        if let Some((s, u, v)) = self.sync.cache.lock_or_reset().archive.get(&key) {
            if *s == size && *u == upd && size >= 0 {
                return Ok(v.clone());
            }
        }
        let name = stub.get("name").as_str().filter(|s| !s.is_empty()).unwrap_or(&cha).to_string();
        match crate::archive::decode_payload(&self.ctx.kv, &cha, at)? {
            Some((payload, _)) => {
                let c = payload.get("character").clone();
                self.sync.cache.lock_or_reset().archive.insert(key, (size, upd, c.clone()));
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
pub(super) struct ServerLocal(pub(super) Arc<Sync>);

impl ServerLocal {
    pub(super) async fn run<T: Send + 'static>(&self, f: impl FnOnce(&mut ServerHost) -> Result<T, String> + Send + 'static) -> Result<T, SyncError> {
        let sync = self.0.clone();
        let t = Instant::now();
        let r = self
            .0
            .state
            .with_db(move |ctx, st| {
                log::debug!("[Sync] local: queue wait {} ms", t.elapsed().as_millis());
                let mut host = ServerHost { sync: &sync, ctx, st, projected: None, edits: HashSet::new() };
                f(&mut host)
            })
            .await;
        log::debug!("[Sync] local: done {} ms", t.elapsed().as_millis());
        self.0.touch_cache();
        r.map_err(SyncError::new)
    }
}

impl SyncSide for ServerLocal {
    async fn check_automatic(&self) -> Result<(), SyncError> {
        if self.0.blocking(|s| s.ask_every_time()).await {
            return Err(SyncError::coded("Sync now requires confirmation.", "SYNC_MODE_CHANGED"));
        }
        Ok(())
    }

    async fn index(&self) -> Result<IndexResult, SyncError> {
        self.run(|h| h.index_snapshot()).await
    }
    async fn entities(&self, ids: Vec<String>) -> Result<IndexMap<String, Value>, SyncError> {
        self.run(move |h| store::entities(h, &ids)).await
    }
    async fn apply(&self, change: Change) -> Result<ApplyResult, SyncError> {
        if self.0.updating() {
            return Err(SyncError::coded("Sync paused for update", "SYNC_PAUSED"));
        }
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
pub(super) struct MetaOnly<'a>(pub(super) &'a Sync);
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

#[cfg(test)]
mod prewarm_tests {
    use super::*;

    struct VisibleGuard(bool);
    impl Drop for VisibleGuard {
        fn drop(&mut self) {
            crate::app_shell::set_screen_visible(self.0);
        }
    }

    fn make_sync_for_platform(platform: &str) -> (Arc<Sync>, std::path::PathBuf) {
        let dir = std::env::temp_dir().join(format!("risupost-host-prewarm-{platform}-{}-{}", std::process::id(), crate::auth::random_hex(4)));
        std::fs::create_dir_all(&dir).unwrap();
        let mut env = HashMap::new();
        env.insert("RISUPOST_SHELL_PLATFORM".into(), platform.into());
        let cfg = crate::config::Config::from_map(env, dir.clone());
        let state = crate::server::init_state(cfg).unwrap();
        let lan = Arc::new(Lan::new(APP_TAG, "dev-test".into(), "test".into(), 0));
        let sync = Arc::new(Sync {
            state,
            device_id: "dev-test".into(),
            device_name: "test".into(),
            client: reqwest::Client::builder().no_proxy().build().unwrap(),
            vol: Mutex::new(Vol::default()),
            meta_lock: Mutex::new(()),
            cache: Mutex::new(DecodedCache::default()),
            lan,
            update_hold: tokio::sync::watch::channel(None).0,
            running: Mutex::new(None),
            question_wake: Arc::new(tokio::sync::Notify::new()),
            peer_event: tokio::sync::watch::channel(0).0,
            ui_event: tokio::sync::watch::channel(0).0,
            pass_wake: Arc::new(tokio::sync::Notify::new()),
            standby_wake: Arc::new(tokio::sync::Notify::new()),
            weak: Mutex::new(Weak::new()),
        });
        *sync.weak.lock_or_recover() = Arc::downgrade(&sync);
        (sync, dir)
    }

    #[test]
    fn prewarm_policy_skips_mobile_and_hidden() {
        assert!(!should_prewarm_view_cache("android", true));
        assert!(!should_prewarm_view_cache("android", false));
        assert!(!should_prewarm_view_cache("ios", true));
        assert!(!should_prewarm_view_cache("ios", false));
        assert!(!should_prewarm_view_cache("windows", false));
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            assert!(should_prewarm_view_cache("windows", true));
            assert!(should_prewarm_view_cache("", true));
        }
    }

    #[tokio::test]
    async fn replace_raw_db_skips_prewarm_on_mobile_and_hidden_screens() {
        let _restore = VisibleGuard(crate::app_shell::screen_visible());
        let sample = crate::jsjson::parse(br#"{"temperature":80,"characters":[],"botPresets":[]}"#).unwrap();

        // 1) Mobile (android), even when visible: must NOT eagerly pre-warm cache/view_bytes.
        crate::app_shell::set_screen_visible(true);
        let (mobile_sync, mobile_dir) = make_sync_for_platform("android");
        let (m_cache, m_view, m_persisted) = mobile_sync
            .state
            .with_db({
                let sync = mobile_sync.clone();
                let db = sample.clone();
                move |ctx, st| {
                    let mut host = ServerHost { sync: &sync, ctx, st, projected: None, edits: HashSet::new() };
                    host.replace_raw_db(db, PluginWrites::default()).unwrap();
                    (host.st.cache.is_some(), host.ctx.release_derived(host.st) > 0, host.ctx.doc.size().unwrap().is_some())
                }
            })
            .await;
        assert!(m_persisted);
        assert!(!m_cache, "mobile must not eagerly pre-warm DB cache after replace_raw_db");
        assert!(!m_view, "mobile must not eagerly pre-warm view_bytes after replace_raw_db");
        drop(mobile_sync);
        let _ = std::fs::remove_dir_all(&mobile_dir);

        // 2) Desktop when screen is hidden: must NOT eagerly pre-warm.
        crate::app_shell::set_screen_visible(false);
        let (hidden_sync, hidden_dir) = make_sync_for_platform("windows");
        let (h_cache, h_view, h_persisted) = hidden_sync
            .state
            .with_db({
                let sync = hidden_sync.clone();
                let db = sample.clone();
                move |ctx, st| {
                    let mut host = ServerHost { sync: &sync, ctx, st, projected: None, edits: HashSet::new() };
                    host.replace_raw_db(db, PluginWrites::default()).unwrap();
                    (host.st.cache.is_some(), host.ctx.release_derived(host.st) > 0, host.ctx.doc.size().unwrap().is_some())
                }
            })
            .await;
        assert!(h_persisted);
        assert!(!h_cache, "hidden screen must not eagerly pre-warm DB cache");
        assert!(!h_view, "hidden screen must not eagerly pre-warm view_bytes");
        drop(hidden_sync);
        let _ = std::fs::remove_dir_all(&hidden_dir);

        // 3) Desktop when screen is visible: pre-warms cache and view_bytes.
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        {
            crate::app_shell::set_screen_visible(true);
            let (desk_sync, desk_dir) = make_sync_for_platform("windows");
            let (d_cache, d_view) = desk_sync
                .state
                .with_db({
                    let sync = desk_sync.clone();
                    let db = sample;
                    move |ctx, st| {
                        let mut host = ServerHost { sync: &sync, ctx, st, projected: None, edits: HashSet::new() };
                        host.replace_raw_db(db, PluginWrites::default()).unwrap();
                        (host.st.cache.is_some(), host.ctx.release_derived(host.st) > 0)
                    }
                })
                .await;
            assert!(d_cache, "visible desktop should pre-warm DB cache");
            assert!(d_view, "visible desktop should pre-warm view_bytes");
            drop(desk_sync);
            let _ = std::fs::remove_dir_all(&desk_dir);
        }
    }
}
