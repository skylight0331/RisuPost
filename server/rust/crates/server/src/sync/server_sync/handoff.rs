//! Protocol 6 extensions. A missing heartbeat is never proof that edits
//! reached disk. A background page explicitly confirms its final flush.
//! Long polls carry revision numbers only. The authenticated version and
//! status routes remain the source of truth after a wake or a restart.
use super::*;

#[derive(Default)]
pub(super) struct Screens {
    reports: IndexMap<String, (String, f64, f64)>,
    clean_background: bool,
    pub(super) relay: bool,
    screen_seen: bool,
}

impl Screens {
    pub(super) fn report(&mut self, id: String, kind: &str, now: f64, serial: f64, flushed: bool) -> bool {
        self.screen_seen = true;
        let old = self.reports.get(&id);
        if old.is_some_and(|(_, _, n)| serial > 0.0 && *n >= serial) {
            return false;
        }
        // A "saving" report is transient. Do not let another tab on home
        // bypass this tab's save. Legacy clients send no serial or flushed.
        let kind = match kind {
            "hidden" if flushed => "saved",
            "hidden" if serial > 0.0 => "saving",
            other => other,
        };
        let moved = old.map(|(k, _, _)| k.as_str()) != Some(kind);
        self.reports.insert(id, (kind.to_owned(), now, serial));
        self.clean_background = kind == "saved" && self.reports.values().all(|(k, _, _)| k == "saved");
        moved
    }

    /// True if another tab/screen has reported an active, non-closed state
    /// recently (so auto-adoption must not steal ownership from an open tab).
    pub(super) fn has_other_live_screen(&self, exclude: &str, now: f64) -> bool {
        self.reports.iter().any(|(id, (kind, at, _))| {
            if id == exclude {
                return false;
            }
            let age = now - *at;
            match kind.as_str() {
                "home" | "sync" | "other" => age <= 12_000.0,
                "saving" => age <= 4_000.0,
                _ => false,
            }
        })
    }

    fn state(&mut self, now: f64, ttl: f64) -> (&'static str, bool) {
        self.reports.retain(|_, (_, at, _)| now - *at <= ttl);
        let mut visible = false;
        for (kind, _, _) in self.reports.values() {
            match kind.as_str() {
                "home" | "sync" => visible = true,
                "hidden" | "saved" => {}
                _ => return ("busy", false),
            }
        }
        // A user-approved unattended server can relay after a restart.
        // Once a page has opened, a lost heartbeat never implies a save.
        if visible { ("ready", true) } else { ("none", self.clean_background || (self.relay && !self.screen_seen)) }
    }
}

pub(super) async fn wait_change(mut revision: tokio::sync::watch::Receiver<u64>, last: u64) -> Resp {
    if *revision.borrow_and_update() == last {
        let _ = tokio::time::timeout(Duration::from_secs(20), revision.changed()).await;
    }
    let current = *revision.borrow();
    let mut result = json_resp(200, jsobj! {"revision" => current as f64});
    result.headers_mut().insert(axum::http::header::CACHE_CONTROL, axum::http::HeaderValue::from_static("no-store"));
    result
}

pub(super) type Ticket = (String, u64, String);

pub(super) fn ticket(active: &Value) -> Option<Ticket> {
    let owner = active.get("id").as_str()?;
    let n = active.get("counter").as_f64()?;
    let from = active.get("from").as_str().filter(|f| !f.is_empty() && *f != owner)?;
    (n.fract() == 0.0 && (1.0..=9007199254740990.0).contains(&n)).then(|| (owner.to_owned(), n as u64, from.to_owned()))
}

impl Sync {
    pub(super) fn availability(&self) -> (&'static str, bool) {
        let ttl = env_num(&self.state, "POCKETRISU_SYNC_PRESENCE_TTL_MS").filter(|n| *n > 0.0).unwrap_or(DEFAULT_PRESENCE_TTL_MS);
        self.vol.lock_or_recover().presence.state(now_ms(), ttl)
    }

    pub(super) fn can_exchange(&self) -> bool {
        self.availability().1
    }

    pub(super) fn is_active_handoff(&self) -> bool {
        self.vol
            .lock_or_recover()
            .handoff_started
            .is_some_and(|(at, _)| at.elapsed() < Duration::from_secs(15))
    }

    pub(super) fn poll_standby(&self) -> bool {
        if self.is_offline_halted() {
            return false;
        }
        let waiting = {
            let v = self.vol.lock_or_recover();
            let switching = v.handoff_started.filter(|(at, _)| at.elapsed() < Duration::from_secs(15));
            // A relay can already be idle when the previous writer is busy.
            // Poll briefly until the recipient sees its receipt, even when
            // the relay itself never entered standby or its watch is stuck.
            let awaiting = matches!(switching, Some((_, true))) && v.received.is_none();
            awaiting || v.status.iter().any(|(id, st)| {
                st.get("state").as_str() == Some("standby") && (switching.is_some() || !v.watching.contains_key(id))
            })
        };
        waiting && self.can_exchange() && !self.updating()
    }

    pub(super) fn notify_peers(&self) {
        self.peer_event.send_modify(|v| *v += 1);
    }

    pub(super) fn notify_ui(&self) {
        self.ui_event.send_modify(|v| *v += 1);
    }

    /// One cancellable watch per outgoing pairing. Never retain the server
    /// across a network wait. Resume via ordinary version checks on failure.
    pub(super) fn watch_peer(&self, id: &str, remote: &Remote, revision: Option<u64>) {
        let Some(mut last) = revision else { return };
        let mut v = self.vol.lock_or_recover();
        if let Some((url, tok, task)) = v.watching.get(id) {
            if url == &remote.url && tok == &remote.token && !task.is_finished() { return; }
            task.abort();
        }
        let weak = self.weak.lock_or_recover().clone();
        let pid = id.to_owned();
        let other = remote.clone();
        let task = tokio::spawn(async move {
            // Probe once with a non-matching revision. A working watch
            // responds immediately. This also detects a proxy that accepts
            // the request and never sends a response, before a user switches.
            #[derive(Clone, Copy)]
            enum Mode { Probe, Watch, Poll(Instant) }
            let mut mode = Mode::Probe;
            loop {
                let start = Instant::now();
                let was_probe = matches!(mode, Mode::Probe);
                let update = match mode {
                    Mode::Probe => tokio::time::timeout(Duration::from_secs(3), other.watch(u64::MAX))
                        .await.ok().and_then(Result::ok),
                    // A cached reply must not cause a spin.
                    Mode::Watch => other.watch(last).await.ok()
                        .filter(|&n| n != last || start.elapsed() >= Duration::from_secs(1)),
                    Mode::Poll(_) => match other.revision().await {
                        Ok(n) => Some(n),
                        Err(_) => break, // unreachable or unpaired, return to the normal reconnect interval
                    },
                };
                if let Some(next) = update {
                    if next != last {
                        last = next;
                        let Some(s) = weak.upgrade() else { return };
                        s.pass_wake.notify_one();
                    }
                    if let Mode::Poll(retry) = mode {
                        tokio::time::sleep(Duration::from_secs(3)).await;
                        if Instant::now() >= retry { mode = Mode::Probe; }
                    } else {
                        mode = Mode::Watch;
                    }
                } else {
                    // The blocked device may be the only one that can open
                    // a connection. Poll even before it learns of a switch.
                    mode = Mode::Poll(Instant::now() + Duration::from_secs(60));
                }
                let Some(s) = weak.upgrade() else { return };
                if s.updating() || s.is_offline_halted() { break; }
                let key = pid.clone();
                let current = s.blocking(move |s| s.get_peers().get(&key).clone()).await;
                if current.get("token").as_str() != Some(&other.token) || current.get("url").as_str() != Some(&other.url) { break; }
                // Skip redundant identify() right after the initial Probe (connect() just verified it).
                if !was_probe && !other.url.starts_with("https://") {
                    if other.identify(&pid).await.is_err() {
                        break;
                    }
                    s.vol.lock_or_recover().verified.insert(pid.clone(), (other.url.clone(), Instant::now()));
                }
            }
            if let Some(s) = weak.upgrade() {
                let mut v = s.vol.lock_or_recover();
                if v.watching.get(&pid).is_some_and(|(_, _, t)| t.id() == tokio::task::id()) {
                    v.watching.remove(&pid);
                    v.verified.remove(&pid);
                    s.standby_wake.notify_one();
                }
            }
        });
        v.watching.insert(id.to_owned(), (remote.url.clone(), remote.token.clone(), task.abort_handle()));
    }

    /// A selected previous owner may be behind a shared hub. The hub can
    /// advertise a receipt only *after* the source has finished its pass.
    pub(super) fn received(&self, active: &Value) -> bool {
        ticket(active).is_some_and(|t| self.vol.lock_or_recover().received.as_ref() == Some(&t))
    }

    pub(super) fn receive(&self, active: &Value, draft: &Value) -> bool {
        let Some(t) = ticket(active) else { return false };
        let _g = self.meta_lock.lock_or_recover();
        if self.meta("activeDevice").as_ref().and_then(ticket).as_ref() != Some(&t) { return false; }
        let mut v = self.vol.lock_or_recover();
        if v.received.as_ref() == Some(&t) { return true; }
        self.incoming_draft(&mut v, &t, draft);
        v.received = Some(t.clone());
        drop(v);
        // Persist completed handoff receipt so restarting the server/app on the
        // active device never forgets that the handoff finished.
        self.set_meta(
            "receivedTicket",
            &jsobj! {"id" => t.0.as_str(), "counter" => t.1 as f64, "from" => t.2.as_str()},
        );
        self.notify_ui();
        self.notify_peers();
        true
    }

    /// A data version can be settled before the previous writer has flushed.
    /// Track only the peers that still have a receipt to exchange.
    pub(super) fn pending_ticket(&self, id: &str, answer: &VersionAnswer) -> Option<Ticket> {
        let key = ticket(&answer.active)?;
        let source = key.2 == self.device_id;
        let receiver = key.0 == self.device_id;
        let ready = self.received(&answer.active);
        if (ready && (receiver || answer.received)) || (source && answer.received)
            || (!source && !ready && key.2 != id && !answer.received) { return None; }
        Some(key)
    }

    /// Called only for a settled pass, never for standby, conflicts still
    /// awaiting a choice, a network error or an unverified older protocol.
    pub(super) async fn confirm_pass(&self, id: &str, other: &Remote, answer: &VersionAnswer) {
        if !answer.can_sync || !self.can_exchange() || self.updating() { return; }
        let active = &answer.active;
        let Some(key) = self.pending_ticket(id, answer) else { return };
        let source = key.2 == self.device_id;
        let receiver = key.0 == self.device_id;
        let ready = self.received(active);
        let Some(settled) = ({
            let v = self.vol.lock_or_recover();
            if v.questions.contains_key(id) || v.inbound_questions.contains_key(id) { return; }
            v.settled.get(id).cloned()
        }) else { return };
        // A ticket is acknowledged only after both final indexes are still
        // current. This probe is only needed during a pending switch.
        let Ok(fresh) = other.version(PROBE_TIMEOUT).await else { return };
        if fresh.paused || !fresh.can_sync || ticket(&fresh.active).as_ref() != Some(&key) { return; }
        let remote_version = crate::jsjson::to_js_string(&fresh.version);
        let (current, ours) = self.blocking(|s| {
            let current = if s.paused_since().is_some() { None } else { s.meta("activeDevice").as_ref().and_then(ticket) };
            (current, s.sync_version())
        }).await;
        if current.as_ref() != Some(&key) || self.updating() || !self.can_exchange() { return; }
        if settled != format!("{ours}|{remote_version}") {
            self.pass_wake.notify_one();
            return;
        }
        if !source && (key.2 == id || fresh.received) && !ready {
            // A direct recipient may fetch an explicitly offered draft. If
            // that transfer fails, keep the source's copy and retry the pass.
            let draft = if receiver && key.2 == id && fresh.drafts && fresh.offers_draft {
                let Ok(reply) = other.question(jsobj! {"readDraft" => active.clone(), "snapshot" => remote_version.as_str()}).await else { return; };
                if !reply.get("draft").is_obj() {
                    // The source may have saved again between the version and
                    // the draft read. Re-sample instead of issuing a receipt.
                    self.pass_wake.notify_one();
                    return;
                }
                let valid = self.blocking(move |s| s.sync_version() == ours).await;
                if !valid || !self.can_exchange() || self.updating() { return; }
                reply.get("draft").clone()
            } else { Value::Undefined };
            let value = active.clone();
            self.blocking(move |s| s.receive(&value, &draft)).await;
        }
        if receiver || fresh.received || (!source && !self.received(active)) { return; }
        let draft = if source && key.0 == id && fresh.drafts { self.draft_for_peer(id, &key) } else { Value::Undefined };
        let _ = other.question(jsobj! {
            "handoffAck" => active.clone(), "snapshot" => remote_version, "relayed" => !source, "draft" => draft
        }).await;
    }

    pub(super) fn previous_owner(&self, requested: Option<String>) -> Option<String> {
        let active = self.meta("activeDevice").unwrap_or(Value::Null);
        let mut paired: Vec<String> = self.get_peers().as_obj().map(|o| o.keys().map(|k| k.to_string()).collect()).unwrap_or_default();
        if let Some(o) = self.meta("tokens").as_ref().and_then(|t| t.as_obj()) {
            paired.extend(o.values().filter_map(|v| v.get("deviceId").as_str().map(str::to_owned)));
        }
        if paired.is_empty() { return None; }
        let rows = self.other_rows();
        if let Some(id) = requested.filter(|id| paired.contains(id) || rows.has(id)) { return Some(id); }
        if let Some(id) = active.get("id").as_str() {
            if id != self.device_id { return Some(id.to_owned()); }
            if !self.received(&active) {
                return active.get("from").as_str().map(str::to_owned);
            }
            return None;
        }
        paired.into_iter().max_by_key(|id| rows.get(id).get("at").as_f64().unwrap_or_default() as u64)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_confirmed_background_save_opens_the_gate() {
        let mut v = Screens::default();
        assert_eq!(v.state(0., 25.), ("none", false));
        v.report("chat".into(), "other", 0., 1., false);
        v.report("chat".into(), "hidden", 1., 2., false);
        assert!(!v.state(1., 25.).1);
        v.report("chat".into(), "hidden", 2., 3., true);
        assert_eq!(v.state(100., 25.), ("none", true));
        v.report("chat".into(), "other", 100., 5., false);
        assert!(!v.report("chat".into(), "hidden", 101., 4., true));
        assert_eq!(v.state(101., 25.), ("busy", false));
        assert_eq!(v.state(200., 25.), ("none", false));
    }

    #[test]
    fn relay_does_not_turn_a_lost_heartbeat_into_a_successful_save() {
        let mut v = Screens { relay: true, ..Default::default() };
        assert_eq!(v.state(0., 25.), ("none", true));
        v.report("a".into(), "other", 0., 1., false);
        assert_eq!(v.state(1., 25.), ("busy", false));
        assert_eq!(v.state(99., 25.), ("none", false));
        v.report("a".into(), "hidden", 100., 2., true);
        assert_eq!(v.state(150., 25.), ("none", true));
    }

    #[test]
    fn a_different_tab_cannot_certify_an_unsaved_chat() {
        let mut v = Screens::default();
        v.report("a".into(), "other", 0., 1., false);
        v.report("b".into(), "hidden", 0., 1., true);
        assert!(!v.state(0., 25.).1);
        v.report("a".into(), "hidden", 1., 2., true);
        assert!(v.state(1., 25.).1);
        v.report("b".into(), "hidden", 2., 3., false);
        assert!(!v.state(3., 25.).1);
    }

    #[test]
    fn reject_urls_that_hide_another_authority_or_swallow_the_api_path() {
        for url in ["http://alice:pw@wrong", "https://wrong/#fragment", "https://wrong/?url=abc", "http://", "javascript:bad"] {
            assert!(!valid_address(url));
        }
        for url in ["https://private.example.net/risupost", "http://[::1]:2345", "http://192.168.0.2"] {
            assert!(valid_address(url));
        }
    }
}
