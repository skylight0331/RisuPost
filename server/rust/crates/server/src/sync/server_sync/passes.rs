//! Passes: connecting to a paired device, questions and answers, one pass
//! per device ([`Sync::sync_peer`]), and pairing.

use super::*;
use super::connect::Connection;
use futures_util::stream::{self, StreamExt};

// ── passes ─────────────────────────────────────────────────────────────────

impl Sync {
    pub(super) fn set_progress(&self, peer: &str, phase: &str, done: f64, total: f64, files: Option<(u64, u64)>) {
        let percent = if total > 0.0 { (100.0f64).min((done * 100.0 / total).floor()) } else { 0.0 };
        let mut p = jsobj! {"peerId" => peer, "phase" => phase, "done" => done, "total" => total, "percent" => percent, "unit" => if phase == "files" { "bytes" } else { "items" }};
        if let Some((d, t)) = files {
            p.set("files", jsobj! {"done" => d as f64, "total" => t as f64});
        }
        let should_notify = {
            let mut vol = self.vol.lock_or_recover();
            vol.progress = Some(p);
            let phase_changed = vol.last_progress_phase.as_deref() != Some(phase);
            let done_now = total > 0.0 && done >= total;
            let interval_elapsed = vol.last_progress_notify.is_none_or(|t| t.elapsed() >= Duration::from_millis(350));
            if phase_changed || done_now || interval_elapsed {
                vol.last_progress_notify = Some(Instant::now());
                vol.last_progress_phase = Some(phase.to_string());
                true
            } else {
                false
            }
        };
        if should_notify {
            self.notify_ui();
        }
    }

    pub(super) fn remote_for(&self, peer: &Value, url: &str) -> Remote {
        Remote {
            local: None,
            peer_id: peer.get("id").as_str().map(str::to_string),
            hold: self.update_hold.subscribe(),
            client: self.client.clone(),
            url: url.to_string(),
            token: peer.get("token").as_str().unwrap_or("").to_string(),
        }
    }

    async fn relocate(&self, peer: &Value) -> Option<Value> {
        let interval = self.state.cfg.env.get("POCKETRISU_SYNC_RELOCATE_INTERVAL_MS").map(|v| v.trim().parse::<f64>().unwrap_or(f64::NAN)).unwrap_or(DEFAULT_RELOCATE_INTERVAL_MS);
        let id = peer.get("id").as_str().unwrap_or("").to_string();
        {
            let mut vol = self.vol.lock_or_recover();
            let last = vol.relocated_at.get(&id).copied().unwrap_or(0.0);
            if now_ms() - last < interval {
                return None;
            }
            vol.relocated_at.insert(id.clone(), now_ms());
        }
        let found = self.lan.discover_peer(&id, DISCOVER_TIMEOUT).await?;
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

    /// The answer to apply: one given here or on the other device, whichever came first.
    fn decision_for(&self, peer_id: &str, from_remote: &Value) -> Option<(Value, bool)> {
        let vol = self.vol.lock_or_recover();
        let sig = vol.questions.get(peer_id).map(|q| q.get("signature").clone());
        let ok = |d: &Value| d.truthy() && d.get("choice").as_str() != Some("later") && sig.as_ref().map(|s| crate::sync::entities::strict_eq(d.get("signature"), s) && s.is_str_like()).unwrap_or(false);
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
        let q = self.vol.lock_or_recover().questions.get(peer_id).cloned();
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
            let mut vol = self.vol.lock_or_recover();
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
            self.vol.lock_or_recover().told_standby.remove(peer_id);
        }
    }

    fn set_question(&self, peer: &Value, question: Value) {
        let id = peer.get("id").as_str().unwrap_or("").to_string();
        let mut vol = self.vol.lock_or_recover();
        let sig = question.get("signature").clone();
        let created = match vol.questions.get(&id) {
            Some(p) if crate::sync::entities::strict_eq(p.get("signature"), &sig) => p.get("createdAt").clone(),
            _ => Value::Num(now_ms()),
        };
        let mut q = question;
        q.set("peerName", peer.get("name").clone());
        q.set("createdAt", created);
        vol.questions.insert(id.clone(), q);
        if !vol.decisions.get(&id).map(|d| crate::sync::entities::strict_eq(d.get("signature"), &sig)).unwrap_or(false) {
            vol.decisions.remove(&id);
        }
        drop(vol);
        self.question_wake.notify_one();
        self.notify_ui();
    }

    pub(super) async fn sync_peer(&self, peer: Value, relocated: bool) -> Result<Option<Value>, SyncError> {
        self.sync_connected(peer, relocated, None).await
    }

    pub(super) async fn register_paired_peer(&self, peer: &Value) {
        let pid = peer.get("id").as_str().unwrap_or("");
        let saved = peer.clone();
        self.blocking(move |s| s.save_peer(&saved)).await;
        {
            let mut vol = self.vol.lock_or_recover();
            vol.settled.remove(pid);
            vol.files_settled.remove(pid);
            vol.status.remove(pid);
            vol.verified.remove(pid);
        }
        self.resume_offline_search();
        self.notify_ui();
    }

    /// Reserve the pass before publishing the new peer. Otherwise a background
    /// pass can consume firstSync and its file counts between save and lock,
    /// leaving a successful synchronous POST /api/sync/peers with a null report.
    pub(super) async fn register_and_sync_peer(&self, peer: Value) -> Result<Option<Value>, SyncError> {
        struct RunningGuard<'a> {
            sync: &'a Sync,
            tx: Option<tokio::sync::oneshot::Sender<Value>>,
            payload: Value,
        }
        impl Drop for RunningGuard<'_> {
            fn drop(&mut self) {
                *self.sync.running.lock_or_recover() = None;
                if let Some(tx) = self.tx.take() {
                    let _ = tx.send(std::mem::replace(&mut self.payload, Value::Null));
                }
                self.sync.notify_ui();
            }
        }
        let pid = peer.get("id").as_str().unwrap_or("").to_string();
        loop {
            let acquired: Result<tokio::sync::oneshot::Sender<Value>, Shared<BoxFuture<'static, Value>>> = {
                let mut running = self.running.lock_or_recover();
                if let Some(r) = running.as_ref() {
                    Err(r.clone())
                } else {
                    let (tx, rx) = tokio::sync::oneshot::channel::<Value>();
                    let fut: BoxFuture<'static, Value> = async move { rx.await.unwrap_or(Value::Null) }.boxed();
                    *running = Some(fut.shared());
                    Ok(tx)
                }
            };
            match acquired {
                Ok(tx) => {
                    let mut guard = RunningGuard { sync: self, tx: Some(tx), payload: Value::Null };
                    self.register_paired_peer(&peer).await;
                    let res = self.sync_peer(peer, false).await;
                    let summary = res.as_ref().ok().and_then(|v| v.clone()).unwrap_or(Value::Null);
                    let mut reports = Obj::new();
                    reports.insert(pid, summary);
                    guard.payload = Value::from(reports);
                    drop(guard);
                    return res;
                }
                Err(existing) => {
                    existing.await;
                }
            }
        }
    }

    async fn sync_connected(&self, peer: Value, relocated: bool, probe: Option<Result<Connection, SyncError>>) -> Result<Option<Value>, SyncError> {
        let id = peer.get("id").as_str().unwrap_or("").to_string();
        let before = self.vol.lock_or_recover().status.get(&id).cloned().unwrap_or_else(Value::new_obj);
        let started = now_ms();
        let mut reached = peer.clone();
        if self.updating() { return Ok(None); }
        let mut result = self.sync_peer_inner(&id, &before, started, &mut reached, probe).await;
        if matches!(&result, Err(e) if e.code.as_deref() == Some("SYNC_MODE_CHANGED")) {
            // No writes were dispatched. Re-evaluate once with a fresh
            // version so the user gets the question for the current data.
            self.vol.lock_or_recover().settled.remove(&id);
            result = self.sync_peer_inner(&id, &before, started, &mut reached, None).await;
        }
        let out = match result {
            Ok(r) => Ok(r),
            Err(error) => {
                if error.code.as_deref() == Some("SYNC_NOT_READY") {
                    // A screen moved away from home just before the write;
                    // nothing was written on the side that refused.
                    let (screen, available) = self.availability();
                    let here = if available { "ready" } else { screen };
                    let there = if error.side.as_deref() == Some("remote") { "busy" } else { "ready" };
                    let screens = jsobj! {"here" => here, "there" => there};
                    let mut vol = self.vol.lock_or_recover();
                    vol.settled.remove(&id);
                    vol.status.insert(id.clone(), merged(&before, jsobj! {"state" => "standby", "screens" => screens.clone(), "lastError" => Value::Null}));
                    drop(vol);
                    self.standby_wake.notify_one();
                    self.clear_progress(&id);
                    return Ok(Some(jsobj! {"standby" => true, "screens" => screens, "files" => jsobj! {"pulled" => 0.0, "pushed" => 0.0}}));
                }
                if error.code.as_deref() == Some("SYNC_PAUSED") {
                    let paused_here = self.updating() || self.blocking(|s| s.paused_since()).await.is_some();
                    let mut vol = self.vol.lock_or_recover();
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
                self.vol.lock_or_recover().status.insert(
                    id.clone(),
                    merged(&before, jsobj! {"state" => if offline { "offline" } else { "error" }, "lastError" => if offline { Value::Null } else { Value::from(msg.as_str()) }}),
                );
                if !offline {
                    log::warn!("[Sync] {}: {msg}", peer_label(&peer));
                }
                if !offline || before.get("state").as_str() != Some("offline") {
                    let stopped = self.vol.lock_or_recover().progress.as_ref().filter(|p| p.get("peerId").as_str() == Some(id.as_str())).map(|p| jsobj! {"phase" => p.get("phase").clone(), "percent" => p.get("percent").clone()}).unwrap_or(Value::Null);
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
        let cleared = {
            let mut vol = self.vol.lock_or_recover();
            if vol.progress.as_ref().map(|p| p.get("peerId").as_str() == Some(id)).unwrap_or(false) {
                vol.progress = None;
                vol.last_progress_notify = None;
                vol.last_progress_phase = None;
                true
            } else {
                false
            }
        };
        if cleared {
            self.notify_ui();
        }
    }

    async fn sync_peer_inner(&self, id: &str, before: &Value, started: f64, reached_out: &mut Value, probe: Option<Result<Connection, SyncError>>) -> Result<Option<Value>, SyncError> {
        let (reached, mut remote, mut answer) = match probe {
            Some(result) => result?,
            None => self.connect(reached_out).await?,
        };
        if answer.blocks { remote.local = Some(Arc::downgrade(&self.me())); }
        *reached_out = reached.clone();
        self.watch_peer(id, &remote, answer.revision);
        // The version probe tells us the peer's state, not vice versa.
        // Use the verified connection and retry a missed signal next time.
        let resuming = self.vol.lock_or_recover().resume_pending.remove(id);
        if resuming && self.blocking(|s| s.paused_since().is_none()).await {
            if remote.question(jsobj! {"paused" => false}).await.is_err() {
                self.vol.lock_or_recover().resume_pending.insert(id.to_string());
            }
        }
        if answer.revision.is_some() && !answer.paused {
            let other = answer.active.clone();
            let owner = self.blocking(move |s| s.activation(&other, None)).await;
            if owner.has("id") && (owner.get("counter").as_f64() != answer.active.get("counter").as_f64()
                || owner.get("id").as_str() != answer.active.get("id").as_str()) {
                // The previous owner may still be writing. Take the snapshot
                // for this pass only after it knows the new owner's ticket.
                remote.question(jsobj! {"activation" => owner}).await?;
                answer = remote.version(PROBE_TIMEOUT).await?;
            }
        }
        if answer.paused {
            self.vol.lock_or_recover().status.insert(id.to_string(), merged(before, jsobj! {"state" => "paused", "lastError" => Value::Null}));
            return Ok(None);
        }
        let (dv, ask_here) = self.blocking(|s| (s.sync_version(), s.ask_every_time())).await;
        let versions = format!("{dv}|{}", crate::jsjson::to_js_string(&answer.version));
        let first_sync = reached.get("firstSync").clone();
        let asking = !first_sync.truthy() && (ask_here || answer.ask);
        let withdrawn = {
            let mut vol = self.vol.lock_or_recover();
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
                    self.vol.lock_or_recover().status.insert(id.to_string(), merged(before, jsobj! {"state" => "paused", "lastError" => Value::Null}));
                    return Ok(None);
                }
                decision = self.decision_for(id, &fresh.decision);
            }
        }
        let answered_here = matches!(decision, Some((_, true)));
        if asking {
            self.publish_question(&remote, id, Some(answer.question.clone())).await;
        }
        let (screen, available) = self.availability();
        let blocked = !available || !answer.can_sync;
        let waiting_for_save = blocked && self.pending_ticket(id, &answer).is_some();
        let (settled_now, standby) = {
            let mut vol = self.vol.lock_or_recover();
            let settled = vol.settled.get(id) == Some(&versions) && decision.is_none();
            let standby = settled && waiting_for_save && !vol.questions.contains_key(id) && !vol.inbound_questions.contains_key(id);
            if settled && !standby {
                let state = if vol.questions.contains_key(id) { "waiting" } else { "idle" };
                vol.status.insert(id.to_string(), merged(before, jsobj! {"state" => state, "lastError" => Value::Null}));
            }
            (settled, standby)
        };
        if settled_now && !standby {
            self.tell_standby(&remote, id, None).await;
            self.confirm_pass(id, &remote, &answer).await;
            return Ok(None);
        }
        // Files first, so data that arrives next never points at a file this device lacks.
        // Key `files_settled` by the two devices' blob summaries (after the final `|...:`
        // separator in `sync_version()`) when both sides expose them, so chat-only edits
        // skip full asset/inlay scans on both devices.
        let blob_pair = |local_sv: &str, remote_sv: &str| -> String {
            let lb = local_sv.rsplit_once('|').and_then(|(_, tail)| tail.split_once(':')).map(|(_, b)| b);
            let rb = remote_sv.rsplit_once('|').and_then(|(_, tail)| tail.split_once(':')).map(|(_, b)| b);
            match (lb, rb) {
                (Some(l), Some(r)) if !l.is_empty() && !r.is_empty() => format!("blob:{l}|{r}"),
                _ => format!("{local_sv}|{remote_sv}"),
            }
        };
        let remote_v_str = crate::jsjson::to_js_string(&answer.version);
        let files_key = blob_pair(&dv, &remote_v_str);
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
        let here = if available { "ready" } else { screen };
        let there = if answer.can_sync { "ready" } else { answer.screen };
        if standby || (auto && blocked) {
            let files_due = !settled_now && self.vol.lock_or_recover().files_settled.get(id) != Some(&files_key);
            let mut files = blobs::Counts::default();
            let screens = jsobj! {"here" => here, "there" => there};
            if files_due {
                files = sync_files().await?;
                if !files.incomplete {
                    let next_fk = if files.pulled > 0 || files.pushed > 0 {
                        let local_sv = self.blocking(|s| s.sync_version()).await;
                        let remote_sv = remote.version(PROBE_TIMEOUT).await.ok().map(|v| crate::jsjson::to_js_string(&v.version)).unwrap_or_else(|| remote_v_str.clone());
                        blob_pair(&local_sv, &remote_sv)
                    } else {
                        files_key.clone()
                    };
                    self.vol.lock_or_recover().files_settled.insert(id.to_string(), next_fk);
                }
                if files.pulled > 0 || files.pushed > 0 {
                    let entry = jsobj! {
                        "at" => started, "durationMs" => now_ms() - started, "peerId" => id, "peerName" => reached.get("name").clone(), "direction" => "outgoing",
                        "url" => reached.get("url").clone(), "ok" => true, "error" => Value::Null, "pulled" => 0.0, "pushed" => 0.0, "removedHere" => 0.0, "removedThere" => 0.0,
                        "files" => files.to_value(), "conflictCount" => 0.0, "conflicts" => Value::new_arr(), "changed" => true, "standby" => screens.clone(),
                    };
                    self.blocking(move |s| s.record_history(entry)).await;
                }
            }
            self.vol.lock_or_recover().status.insert(id.to_string(), merged(before, jsobj! {"state" => "standby", "screens" => screens.clone(), "lastError" => Value::Null}));
            self.standby_wake.notify_one();
            self.tell_standby(&remote, id, Some((here, there))).await;
            return Ok(Some(jsobj! {"standby" => true, "screens" => screens, "files" => files.to_value()}));
        }
        let t_files = Instant::now();
        // Skip full asset/inlay listing when neither device's blob summary changed
        // since the last completed file exchange.
        let files_due = self.vol.lock_or_recover().files_settled.get(id) != Some(&files_key);
        let files = if files_due { sync_files().await? } else { blobs::Counts::default() };
        if files_due && !files.incomplete {
            let next_fk = if files.pulled > 0 || files.pushed > 0 {
                let local_sv = self.blocking(|s| s.sync_version()).await;
                let remote_sv = remote.version(PROBE_TIMEOUT).await.ok().map(|v| crate::jsjson::to_js_string(&v.version)).unwrap_or_else(|| remote_v_str.clone());
                blob_pair(&local_sv, &remote_sv)
            } else {
                files_key.clone()
            };
            self.vol.lock_or_recover().files_settled.insert(id.to_string(), next_fk);
        }
        let versions = if files.pulled > 0 || files.pushed > 0 {
            let local_sv = self.blocking(|s| s.sync_version()).await;
            let remote_sv = remote.version(PROBE_TIMEOUT).await.ok().map(|v| crate::jsjson::to_js_string(&v.version)).unwrap_or_else(|| remote_v_str.clone());
            format!("{local_sv}|{remote_sv}")
        } else {
            versions
        };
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
            stopped: Box::new(move || me3.updating() || me3.paused_since().is_some()),
            auto: if auto { Some(self.change_margin()) } else { None },
            ready: if auto {
                let me4 = self.me();
                Some(Arc::new(move || me4.can_exchange() && !me4.ask_every_time()))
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
                    let mut vol = self.vol.lock_or_recover();
                    vol.questions.shift_remove(id);
                    vol.decisions.remove(id);
                }
                self.finish_unapplied(id, &reached, &remote, &versions, decision.is_some(), false, before, started, &files, &answer).await;
                self.confirm_pass(id, &remote, &answer).await;
                Ok(None)
            }
            Outcome::Done(report) => {
                let rv = report_value(&report, &files);
                let was_asked = {
                    let mut vol = self.vol.lock_or_recover();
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
                if files.incomplete {
                    self.vol.lock_or_recover().files_settled.remove(id);
                }
                // Use the versions sampled *with* the final two indexes.
                // A /version probe made after an edit could mark that unseen
                // edit as already synchronized. For old peers which cannot
                // attach a snapshot, a version read after a push is safe
                // only if a subsequent index still has the agreed revision.
                if report.diverged == 0 && !files.incomplete {
                    let here = report.snapshots.0.as_deref().unwrap_or(&dv);
                    let mut there = report.snapshots.1.clone().unwrap_or_else(|| crate::jsjson::to_js_string(&answer.version));
                    if report.snapshots.1.is_none() && report.pushed + report.removed_there > 0 {
                        if let Ok(sample) = remote.version(PROBE_TIMEOUT).await {
                            if !sample.paused && remote.index().await.is_ok_and(|i| i.rev == report.peer_revision) {
                                there = crate::jsjson::to_js_string(&sample.version);
                            }
                        }
                    }
                    let settled = format!("{here}|{there}");
                    self.vol.lock_or_recover().settled.insert(id.to_string(), settled);
                    self.confirm_pass(id, &remote, &answer).await;
                } else {
                    self.vol.lock_or_recover().settled.remove(id);
                }
                self.vol.lock_or_recover().status.insert(id.to_string(), jsobj! {"state" => "idle", "lastSyncAt" => now_ms(), "lastError" => Value::Null, "lastReport" => summarize(&rv)});
                self.tell_standby(&remote, id, None).await;
                // What this pass wrote is not a change to notice again.
                if let Some(ours) = &report.snapshots.0 {
                    self.vol.lock_or_recover().noticed_version = ours.rsplit_once('|').map(|(v, _)| v.to_owned());
                }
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
            let mut vol = self.vol.lock_or_recover();
            if had_decision {
                vol.decisions.remove(id);
            }
            if !files.incomplete {
                vol.settled.insert(id.to_string(), versions.to_string());
            }
        }
        let held = if had_decision || is_question { None } else { Some(answer.question.clone()) };
        self.publish_question(remote, id, held).await;
        self.vol.lock_or_recover().status.insert(id.to_string(), merged(before, jsobj! {"state" => if is_question { "waiting" } else { "idle" }, "lastError" => Value::Null}));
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
    pub(super) fn sync_all(&self) -> Shared<BoxFuture<'static, Value>> {
        let mut running = self.running.lock_or_recover();
        if let Some(r) = running.as_ref() {
            return r.clone();
        }
        let me = self.me();
        let fut: BoxFuture<'static, Value> = async move {
            let mut reports = Obj::new();
            let mut ran_any_peer = false;
            let paused = me.blocking(|s| s.paused_since()).await.is_some();
            if !paused && !me.updating() && !me.locked() && !me.is_offline_halted() {
                let started_epoch = me.vol.lock_or_recover().resume_epoch;
                let peers = me.blocking(|s| s.get_peers()).await;
                if let Some(o) = peers.as_obj() {
                    // Overlap only the small GETs. The shared database, undo
                    // point, progress and merge bases still have one writer.
                    let inputs: Vec<_> = o.iter().map(|(pid, peer)| (pid.clone(), peer.clone())).collect();
                    let total_peers = inputs.len();
                    ran_any_peer = total_peers > 0;
                    let mut any_reachable = false;
                    let mut aborted_early = false;
                    let mut ready = stream::iter(inputs).map(|(pid, peer)| {
                        let sync = me.clone();
                        async move {
                            let probe = sync.connect(&peer).await;
                            (pid, peer, probe)
                        }
                    }).buffer_unordered(4);
                    while let Some((pid, peer, probe)) = ready.next().await {
                        if me.updating() || me.blocking(|s| s.paused_since().is_some()).await {
                            aborted_early = true;
                            break;
                        }
                        let r = me.sync_connected(peer, false, Some(probe)).await;
                        match &r {
                            Ok(_) => any_reachable = true,
                            Err(e) if !e.offline => any_reachable = true,
                            Err(_) => {}
                        }
                        reports.insert(pid, r.ok().flatten().unwrap_or(Value::Null));
                    }
                    if total_peers > 0 && !aborted_early {
                        if !any_reachable {
                            // Require 3 consecutive all-offline passes (and no concurrent
                            // resume/inbound peer) before latching offline halt so brief
                            // boot/Wi-Fi delays never permanently kill auto-sync.
                            let should_halt = {
                                let mut vol = me.vol.lock_or_recover();
                                if vol.resume_epoch == started_epoch {
                                    vol.offline_strikes = vol.offline_strikes.saturating_add(1);
                                    vol.offline_strikes >= 3
                                } else {
                                    false
                                }
                            };
                            if should_halt {
                                me.halt_offline_search();
                            }
                        } else {
                            me.resume_offline_search();
                        }
                    }
                }
            }
            *me.running.lock_or_recover() = None;
            if ran_any_peer {
                me.notify_ui();
            }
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

    pub(super) fn question_list(&self, peers: &Value, tokens: &Value) -> Vec<Value> {
        let vol = self.vol.lock_or_recover();
        let mut out = Vec::new();
        for (pid, q) in vol.questions.iter() {
            if !peers.has(pid) {
                continue;
            }
            let sig = q.get("signature").clone();
            let pname = peers.get(pid).get("name");
            let name = if pname.truthy() { pname.clone() } else if q.get("peerName").truthy() { q.get("peerName").clone() } else { Value::from(pid.as_str()) };
            let answered = vol.decisions.get(pid).filter(|d| crate::sync::entities::strict_eq(d.get("signature"), &sig)).map(|d| d.get("choice").clone()).unwrap_or(Value::Null);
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

    pub(super) async fn probe_address(&self, url: &str) -> Value {
        let start = Instant::now();
        let resp = match self.client.get(format!("{url}/api/sync/hello")).timeout(Duration::from_secs(6)).send().await {
            Ok(r) => r,
            Err(e) => {
                let ms = start.elapsed().as_millis() as f64;
                let (code, msg) = if e.is_timeout() {
                    ("TIMEOUT", "The operation was aborted due to timeout")
                } else {
                    ("UNREACHABLE", "fetch failed")
                };
                return jsobj! {"ok" => false, "code" => code, "error" => msg, "ms" => ms};
            }
        };
        let status = resp.status();
        let mut r = resp;
        let mut bytes = bytes::BytesMut::new();
        while let Some(chunk) = match r.chunk().await {
            Ok(c) => c,
            Err(e) => {
                let ms = start.elapsed().as_millis() as f64;
                let (code, msg) = if e.is_timeout() {
                    ("TIMEOUT", "The operation was aborted due to timeout")
                } else {
                    ("UNREACHABLE", "fetch failed")
                };
                return jsobj! {"ok" => false, "code" => code, "error" => msg, "ms" => ms};
            }
        } {
            if bytes.len() + chunk.len() > 16 * 1024 {
                let ms = start.elapsed().as_millis() as f64;
                return jsobj! {"ok" => false, "code" => "NOT_A_DEVICE", "error" => "That address is not a compatible device.", "ms" => ms};
            }
            bytes.extend_from_slice(&chunk);
        }
        let ms = start.elapsed().as_millis() as f64;
        let hello = crate::jsjson::parse(&bytes).unwrap_or_else(|_| Value::new_obj());
        if !status.is_success() || hello.get("app").as_str() != Some(APP_TAG) {
            return jsobj! {"ok" => false, "code" => "NOT_A_DEVICE", "error" => "That address is not a compatible device.", "ms" => ms};
        }
        let protocol = hello.get("protocol").as_f64();
        let compatible = protocol == Some(PROTOCOL as f64);
        let did = hello.get("deviceId").as_str().unwrap_or("").to_string();
        let name = hello.get("name").as_str().unwrap_or("").to_string();
        let is_self = !did.is_empty() && did == self.device_id;
        let did_check = did.clone();
        let paired = if did_check.is_empty() {
            false
        } else {
            self.blocking(move |s| s.get_peers().has(&did_check)).await
        };
        jsobj! {
            "ok" => true,
            "deviceId" => did.as_str(),
            "name" => name.as_str(),
            "protocol" => protocol.map(Value::Num).unwrap_or(Value::Null),
            "compatible" => compatible,
            "isSelf" => is_self,
            "paired" => paired,
            "ms" => ms,
        }
    }

    pub(super) async fn pair_with(&self, url: &str, password: &str) -> Result<Value, SyncError> {
        let read_bounded = |mut r: reqwest::Response, limit: usize| async move {
            let status = r.status();
            let ok = status.is_success();
            let mut bytes = bytes::BytesMut::new();
            while let Some(chunk) = r.chunk().await.map_err(|e| transport_error("", e))? {
                if bytes.len() + chunk.len() > limit {
                    return Err(SyncError::coded("That address is not a compatible device.", "NOT_A_DEVICE"));
                }
                bytes.extend_from_slice(&chunk);
            }
            Ok::<_, SyncError>((status.as_u16(), ok, crate::jsjson::parse(&bytes).unwrap_or_else(|_| Value::new_obj())))
        };
        // Retry once on transient timeout/connect failure (e.g. Tailscale DERP
        // cold wake-up or phone Wi-Fi radio resume) before surfacing timeout.
        let get_retry = |path: &'static str, timeout: Duration| {
            let client = self.client.clone();
            let full_url = format!("{url}{path}");
            async move {
                for attempt in 0..2 {
                    match client.get(&full_url).timeout(timeout).send().await {
                        Ok(r) => return Ok(r),
                        Err(e) if attempt == 0 => {
                            let _ = e;
                            tokio::time::sleep(Duration::from_millis(600)).await;
                        }
                        Err(e) => return Err(transport_error("", e)),
                    }
                }
                unreachable!()
            }
        };
        let post_retry = |path: &'static str, body: Value, token: Option<&str>, timeout: Duration, retries: usize| {
            let client = self.client.clone();
            let full_url = format!("{url}{path}");
            let payload = crate::jsjson::to_vec(&body);
            let token_owned = token.map(str::to_string);
            async move {
                for attempt in 0..=retries {
                    let mut r = client
                        .post(&full_url)
                        .timeout(timeout)
                        .header("content-type", "application/json")
                        .body(payload.clone());
                    if let Some(ref t) = token_owned {
                        r = r.header("risu-auth", t.as_str());
                    }
                    match r.send().await {
                        Ok(resp) => return Ok(resp),
                        Err(e) if attempt < retries => {
                            let _ = e;
                            tokio::time::sleep(Duration::from_millis(600)).await;
                        }
                        Err(e) => return Err(transport_error("", e)),
                    }
                }
                unreachable!()
            }
        };
        let (_, ok, hello) = read_bounded(get_retry("/api/sync/hello", Duration::from_secs(12)).await?, 16 * 1024).await?;
        if !ok || hello.get("app").as_str() != Some(APP_TAG) {
            return Err(SyncError::coded("That address is not a compatible device.", "NOT_A_DEVICE"));
        }
        if hello.get("protocol").as_f64() != Some(PROTOCOL as f64) {
            return Err(SyncError::coded("The other device runs an incompatible version.", "PROTOCOL_MISMATCH"));
        }
        let (login_status, ok, login) =
            read_bounded(post_retry("/api/login", jsobj! {"password" => sha256_hex(password)}, None, Duration::from_secs(20), 1).await?, 64 * 1024).await?;
        if login_status == 429 {
            return Err(SyncError::coded("Too many login attempts. Please wait 30 seconds and try again.", "RATE_LIMITED"));
        }
        let token = login.get("token");
        if !ok || !token.truthy() {
            return Err(SyncError::coded("The password was not accepted.", "BAD_PASSWORD"));
        }
        let token = crate::jsjson::to_js_string(token);
        let (_, ok, paired) = read_bounded(
            post_retry("/api/sync/pair", jsobj! {"deviceId" => self.device_id.as_str(), "name" => self.device_name.as_str()}, Some(&token), Duration::from_secs(30), 1).await?,
            64 * 1024,
        )
        .await?;
        if !ok || !paired.get("token").truthy() {
            return Err(SyncError::coded("Pairing was refused.", "PAIR_REFUSED"));
        }
        Ok(jsobj! {
            "id" => paired.get("deviceId").clone(), "name" => paired.get("name").clone(), "url" => url, "token" => paired.get("token").clone(),
            "addresses" => if paired.get("addresses").is_arr() { paired.get("addresses").clone() } else { Value::new_arr() },
        })
    }

    pub(super) fn lan_router(self: &Arc<Self>) -> Router {
        let weak = Arc::downgrade(self);
        peer_routes(Router::new())
            .route("/api/login", post(crate::routes::auth::login))
            .fallback(lan_fallback)
            .layer(Extension(SyncRef(weak)))
            .layer(axum::middleware::from_fn(express::express_layer))
            .with_state(self.state.clone())
    }
}

pub(super) fn peer_label(peer: &Value) -> String {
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
