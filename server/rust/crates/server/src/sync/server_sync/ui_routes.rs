//! Routes this device's own screens call (status, devices, answers,
//! settings, presence, pause, LAN, undo, discovery).

use super::*;

// ── routes this device's own UI calls ──

pub(super) async fn events_route(Extension(r): Extension<SyncRef>, Path(last): Path<u64>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let receiver = s.ui_event.subscribe();
    drop(s);
    handoff::wait_change(receiver, last).await
}

pub(super) async fn status_route(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let event_revision = *s.ui_event.borrow();
    let drafts = header_str(req.headers(), "x-risu-handoff-draft") == Some("1");
    let screen = header_str(req.headers(), "x-session-id").unwrap_or("").to_string();
    let activation_screen = header_str(req.headers(), "x-activation-screen")
        .filter(|v| !v.is_empty() && v.len() <= 128)
        .unwrap_or("")
        .to_string();
    let now = crate::auth::now_ms();
    let (mode, last_used, paused, epoch, undo, peers, tokens, mut active, mut owner, devices, devices_epoch) = s
        .blocking(|s| {
            (
                s.sync_mode(),
                s.last_used_at(),
                s.paused_since(),
                s.meta("epoch").and_then(|v| v.as_f64()).unwrap_or(0.0),
                s.undo_state(),
                s.get_peers(),
                s.meta("tokens").filter(|t| t.is_obj()).unwrap_or_else(Value::new_obj),
                s.meta("activeDevice"),
                s.meta("activeScreen"),
                s.other_rows(),
                s.meta("devicesEpoch").and_then(|v| v.as_f64()).unwrap_or(0.0),
            )
        })
        .await;
    if !s.is_offline_halted() {
        s.probe_activation(&peers, false);
    }
    let ask = mode == "ask";
    let (screen_now, can_sync) = s.availability();
    let handoff_ready = active.as_ref().is_some_and(|a| !a.has("from") || s.received(a));
    let (other_screens, has_other_live) = {
        let mut vol = s.vol.lock_or_recover();
        if !screen.is_empty() {
            vol.screens.insert(screen.clone(), now);
        }
        vol.screens.retain(|_, seen| now - *seen <= SCREEN_SEEN_MS);
        let others = vol.screens.keys().filter(|id| **id != screen).count();
        let other_live = vol.presence.has_other_live_screen(&screen, now as f64);
        (others, other_live)
    };
    // Reopening the last active device after closing the app/tab creates a new
    // per-tab screenId (sessionStorage is cleared). Atomically adopt it when no
    // other live tab or active writer session holds this device, so the user
    // never gets trapped on the "resting" screen on their own active device
    // (including when sync is locally paused).
    let active_writer = s.state.session_lock.active_id();
    let other_writer_active = active_writer.as_deref().is_some_and(|a| !a.is_empty() && a != screen)
        || (!s.state.session_lock.is_idle() && active_writer.as_deref() != Some(screen.as_str()));
    if !activation_screen.is_empty()
        && !has_other_live
        && !other_writer_active
        && handoff_ready
        && active.as_ref().and_then(|a| a.get("id").as_str()) == Some(s.device_id.as_str())
        && owner.as_ref().and_then(|v| v.as_str()) != Some(activation_screen.as_str())
    {
        let next_owner = activation_screen.clone();
        let expected_owner = owner.as_ref().and_then(|v| v.as_str()).map(str::to_string);
        let (fresh_active, fresh_owner, adopted) = s
            .blocking(move |s| {
                let _g = s.meta_lock.lock_or_recover();
                let cur_active = s.meta("activeDevice");
                let cur_owner = s.meta("activeScreen");
                let still_ours = cur_active.as_ref().and_then(|a| a.get("id").as_str()) == Some(s.device_id.as_str());
                let still_ready = cur_active.as_ref().is_some_and(|a| !a.has("from") || s.received(a));
                let owner_unchanged = cur_owner.as_ref().and_then(|v| v.as_str()) == expected_owner.as_deref();
                if still_ours && still_ready && owner_unchanged {
                    let val = Value::from(next_owner.as_str());
                    s.set_meta("activeScreen", &val);
                    (cur_active, Some(val), true)
                } else {
                    (cur_active, cur_owner, false)
                }
            })
            .await;
        active = fresh_active;
        owner = fresh_owner;
        if adopted {
            s.notify_ui();
        }
    }
    let questions = s.question_list(&peers, &tokens);
    let vol = s.vol.lock_or_recover();
    let peer_list: Vec<Value> = peers
        .as_obj()
        .map(|o| {
            o.values()
                .map(|p| {
                    let pid = p.get("id").as_str().unwrap_or("");
                    let mut e = jsobj! {"id" => p.get("id").clone(), "name" => p.get("name").clone(), "url" => p.get("url").clone(), "urls" => Value::from(str_vals(&urls_of(p)))};
                    if let Some(fs) = p.get("firstSync").as_str() {
                        e.set("pendingFirstSync", Value::from(fs));
                    }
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
    let syncing = s.running.lock_or_recover().is_some();
    let body = jsobj! {
        "deviceId" => s.device_id.as_str(),
        "name" => s.device_name.as_str(),
        "syncing" => syncing,
        "offlineHalted" => vol.offline_halted,
        "ask" => ask,
        "mode" => mode, "relay" => vol.presence.relay,
        "screen" => screen_now, "canSync" => can_sync,
        "eventRevision" => event_revision as f64, "handoffReady" => handoff_ready,
        "draftTransfer" => if drafts { Value::Num(1.0) } else { Value::Undefined },
        "incomingDraft" => if drafts { vol.draft_summary() } else { Value::Undefined },
        "lastUsedAt" => last_used.map(Value::Num).unwrap_or(Value::Null),
        "paused" => match paused { Some(at) => jsobj! {"at" => at}, None => Value::Null },
        "activeDevice" => active.unwrap_or(Value::Null),
        "activeScreen" => owner.unwrap_or(Value::Null),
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

pub(super) async fn peers_add(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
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
    if !valid_address(&url) {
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
    let pid_check = pid.clone();
    let (existing, has_base) = s
        .blocking(move |s| (s.get_peers().get(&pid_check).clone(), s.meta(&format!("base/{pid_check}")).is_some()))
        .await;
    let saved = if existing.truthy() {
        let mut e = existing.clone();
        e.set("name", paired.get("name").clone());
        e.set("token", paired.get("token").clone());
        e.set("url", paired.get("url").clone());
        let mut all = vec![paired.get("url").clone()];
        all.extend(str_vals(&urls_of(&existing)));
        all.extend(addresses);
        e.set("urls", Value::from(str_vals(&unique(all))));
        // If the initial sync has never completed yet, honor the newly chosen mode.
        if !has_base {
            e.set("firstSync", first_sync);
        }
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
    {
        let mut vol = s.vol.lock_or_recover();
        vol.settled.remove(&pid);
        vol.files_settled.remove(&pid);
        vol.status.remove(&pid);
        vol.verified.remove(&pid);
    }
    s.resume_offline_search();
    s.notify_ui();
    if body.get("asyncFirstSync").as_bool() == Some(true) {
        // Always wake the pass loop as well so a newly paired peer is never
        // missed when an older background sync_all() pass is already in flight.
        s.pass_wake.notify_one();
        let _ = s.sync_all();
        return json_resp(
            200,
            jsobj! {"ok" => true, "started" => true, "peer" => jsobj! {"id" => peer.get("id").clone(), "name" => peer.get("name").clone(), "url" => peer.get("url").clone()}},
        );
    }
    match s.sync_peer_serialized(saved).await {
        Ok(report) => json_resp(
            200,
            jsobj! {"ok" => true, "peer" => jsobj! {"id" => peer.get("id").clone(), "name" => peer.get("name").clone(), "url" => peer.get("url").clone()}, "report" => report.map(|r| summarize(&r)).unwrap_or(Value::Null)},
        ),
        Err(e) => json_resp(502, jsobj! {"error" => e.message.as_str(), "code" => "FIRST_SYNC_FAILED", "peer" => jsobj! {"id" => peer.get("id").clone()}}),
    }
}

pub(super) async fn probe_route(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let url = clean_url(body.get("url"));
    if !valid_address(&url) {
        return json_resp(400, jsobj! {"error" => "url must start with http:// or https://", "code" => "INVALID_URL"});
    }
    let reply = s.probe_address(&url).await;
    json_resp(200, reply)
}

pub(super) async fn peers_first_sync(Extension(r): Extension<SyncRef>, Path(id): Path<String>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    if let Err(e) = locked_refusal(&s) {
        return e;
    }
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let first_sync = body.get("firstSync").clone();
    if !first_sync.as_str().map(|m| session::FIRST_SYNC_MODES.contains(&m)).unwrap_or(false) {
        return json_resp(400, jsobj! {"error" => "firstSync is required", "modes" => Value::from(session::FIRST_SYNC_MODES.iter().map(|m| Value::from(*m)).collect::<Vec<_>>())});
    }
    let id_check = id.clone();
    let updated = s
        .blocking(move |s| {
            let _g = s.meta_lock.lock_or_recover();
            let mut peers = s.get_peers();
            let current = peers.get(&id_check).clone();
            if !current.is_obj() {
                return Err((404u16, "Unknown device"));
            }
            if !current.has("firstSync") && s.meta(&format!("base/{id_check}")).is_some() {
                return Err((409u16, "Initial sync already completed for this device."));
            }
            let mut next = current;
            next.set("firstSync", first_sync);
            peers.set(&id_check, next);
            s.set_meta("peers", &peers);
            Ok(())
        })
        .await;
    if let Err((status, msg)) = updated {
        return json_resp(status, jsobj! {"error" => msg});
    }
    {
        let mut vol = s.vol.lock_or_recover();
        vol.settled.remove(&id);
        vol.files_settled.remove(&id);
        vol.status.remove(&id);
    }
    s.resume_offline_search();
    s.notify_ui();
    s.pass_wake.notify_one();
    let _ = s.sync_all();
    json_resp(200, jsobj! {"ok" => true, "started" => true})
}

pub(super) async fn peers_delete(Extension(r): Extension<SyncRef>, Path(id): Path<String>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let id2 = id.clone();
    let remaining_peers = s
        .blocking(move |s| {
            let _g = s.meta_lock.lock_or_recover();
            let mut peers = s.get_peers();
            peers.delete(&id2);
            s.set_meta("peers", &peers);
            peers.as_obj().map(|o| o.len()).unwrap_or(0)
        })
        .await;
    let mut vol = s.vol.lock_or_recover();
    if let Some((_, _, task)) = vol.watching.remove(&id) { task.abort(); }
    vol.verified.remove(&id);
    vol.files_settled.remove(&id);
    vol.status.remove(&id);
    vol.settled.remove(&id);
    vol.relocated_at.remove(&id);
    vol.told_standby.remove(&id);
    vol.resume_pending.remove(&id);
    vol.snoozed.remove(&format!("out:{id}"));
    vol.questions.shift_remove(&id);
    vol.decisions.remove(&id);
    if remaining_peers == 0 {
        vol.offline_halted = false;
        vol.offline_strikes = 0;
    }
    drop(vol);
    s.notify_ui();
    json_resp(200, jsobj! {"ok" => true})
}

pub(super) async fn peers_urls(Extension(r): Extension<SyncRef>, Path(id): Path<String>, req: Request) -> Resp {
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
    // Diagnostics only use already paired addresses. No token, password
    // or write is ever sent to a path being checked.
    if body.get("probe").as_bool() == Some(true) {
        let paths = urls_of(&peer);
        let checks = paths.iter().map(|url| {
            let remote = s.remote_for(&peer, url);
            let expected = id.as_str();
            async move {
                let start = Instant::now();
                let result = remote.identify(expected).await;
                jsobj! {"url" => url.as_str(), "ok" => result.is_ok(), "ms" => start.elapsed().as_millis() as f64}
            }
        });
        let paths = futures_util::future::join_all(checks).await;
        return json_resp(200, jsobj! {"ok" => true, "paths" => Value::from(paths)});
    }
    let url = clean_url(body.get("url"));
    if !valid_address(&url) {
        return json_resp(400, jsobj! {"error" => "url must start with http:// or https://"});
    }
    if let Err(error) = s.remote_for(&peer, &url).identify(&id).await {
        if error.code.as_deref() == Some("OTHER_DEVICE") {
            return json_resp(409, jsobj! {"error" => error.message, "code" => "OTHER_DEVICE"});
        }
        return json_resp(502, jsobj! {"error" => error.message, "code" => "UNREACHABLE"});
    }
    let mut saved = peer.clone();
    let mut all = str_vals(&urls_of(&peer));
    all.insert(1.min(all.len()), Value::from(url.as_str()));
    saved.set("urls", Value::from(str_vals(&unique(all))));
    let sv = saved.clone();
    s.blocking(move |s| s.update_peer(&sv)).await;
    s.resume_offline_search();
    s.pass_wake.notify_one();
    json_resp(200, jsobj! {"ok" => true, "urls" => Value::from(str_vals(&urls_of(&saved)))})
}

pub(super) async fn history(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let h = s.blocking(|s| s.meta("history")).await.filter(|h| !h.is_nullish()).unwrap_or_else(Value::new_arr);
    json_resp(200, jsobj! {"entries" => h})
}

pub(super) async fn run_route(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    if let Err(e) = locked_refusal(&s) {
        return e;
    }
    if s.blocking(|s| s.paused_since()).await.is_some() {
        return json_resp(409, jsobj! {"error" => "This device is resting.", "code" => "SYNC_PAUSED"});
    }
    // Asked for by hand: bring back snoozed questions and clear settled caches
    // so both entities and blobs are re-checked instead of skipped from cache.
    s.resume_offline_search();
    {
        let mut vol = s.vol.lock_or_recover();
        vol.snoozed.clear();
        vol.settled.clear();
        vol.files_settled.clear();
    }
    s.notify_peers();
    // A manual request can race the last auto-pass, which may have read
    // both sides *before* the user's save or mode change. Join that pass,
    // then require one that began after the request. Preserve any useful
    // work it already did in the response.
    let running = s.running.lock_or_recover().clone();
    let previous = match running { Some(r) => r.await, None => Value::Null };
    let reports = s.sync_all().await;
    let mut out = Obj::new();
    if let Some(o) = reports.as_obj() {
        let vol = s.vol.lock_or_recover();
        for (k, v) in o.iter() {
            let prior = previous.get(k);
            let stale_question = prior.get("question").truthy() && !vol.questions.contains_key(k.as_str());
            let keep = prior.truthy() && !prior.get("standby").truthy() && !stale_question;
            out.insert(k.clone(), if v.truthy() { summarize(v) } else if keep { summarize(prior) } else { Value::Null });
        }
    }
    json_resp(200, jsobj! {"ok" => true, "reports" => Value::from(out)})
}

pub(super) async fn answer(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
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
        let vol = s.vol.lock_or_recover();
        if outgoing { vol.questions.get(&peer_id).cloned() } else { vol.inbound_questions.get(&peer_id).cloned() }
    };
    let mut raw = body.clone();
    raw.set("at", Value::Num(now_ms()));
    let unknown = || json_resp(400, jsobj! {"error" => "Unknown answer", "choices" => Value::from(decide::CHOICES.iter().map(|c| Value::from(*c)).collect::<Vec<_>>())});
    let Some(checked) = decide::sanitize_decision(&raw, question.as_ref(), now_ms()) else {
        return unknown();
    };
    let Some(question) = question.filter(|q| crate::sync::entities::strict_eq(q.get("signature"), checked.get("signature"))) else {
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
        s.vol.lock_or_recover().snoozed.insert(snooze_key, question.get("signature").as_str().unwrap_or("").to_string());
        s.notify_ui();
        return json_resp(200, jsobj! {"ok" => true, "later" => true});
    }
    s.vol.lock_or_recover().snoozed.remove(&snooze_key);
    if !outgoing {
        // Wake the paired client immediately.
        s.vol.lock_or_recover().inbound_decisions.insert(peer_id, decide::flip_decision(&decision));
        s.notify_peers();
        s.notify_ui();
        return json_resp(200, jsobj! {"ok" => true, "waiting" => "peer", "choice" => choice_via.0, "via" => choice_via.1});
    }
    s.resume_offline_search();
    s.vol.lock_or_recover().decisions.insert(peer_id.clone(), decision.clone());
    if s.blocking(|s| s.paused_since()).await.is_some() {
        return json_resp(200, jsobj! {"ok" => true, "waiting" => "paused"});
    }
    // A pass already under way read the state before this answer.
    s.sync_all().await;
    if s.vol.lock_or_recover().decisions.contains_key(&peer_id) {
        s.sync_all().await;
    }
    let vol = s.vol.lock_or_recover();
    let open = vol.questions.get(&peer_id).cloned();
    let waiting = match &open {
        Some(_) if vol.decisions.contains_key(&peer_id) => {
            Value::from(if vol.status.get(&peer_id).map(|s| s.get("state").as_str() == Some("paused")).unwrap_or(false) { "peer-paused" } else { "retry" })
        }
        _ => Value::Null,
    };
    let asked = open.as_ref().map(|o| !crate::sync::entities::strict_eq(o.get("signature"), decision.get("signature"))).unwrap_or(false);
    drop(vol);
    json_resp(200, jsobj! {"ok" => true, "choice" => choice_via.0, "via" => choice_via.1, "applied" => open.is_none(), "asked" => asked, "waiting" => waiting})
}

pub(super) async fn settings(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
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
    let relay = body.get("relay").as_bool();
    let now_mode = s
        .blocking(move |s| {
            let _g = s.meta_lock.lock_or_recover();
            let mut st = s.meta("settings").filter(|v| v.is_obj()).unwrap_or_else(Value::new_obj);
            st.delete("ask");
            st.set("mode", Value::from(mode));
            if let Some(on) = relay { st.set("relay", Value::Bool(on)); }
            s.set_meta("settings", &st);
            if let Some(on) = relay { s.vol.lock_or_recover().presence.relay = on; }
            drop(_g);
            s.sync_mode()
        })
        .await;
    s.resume_offline_search();
    {
        let mut vol = s.vol.lock_or_recover();
        vol.settled.clear();
        vol.files_settled.clear();
    }
    s.notify_peers();
    s.pass_wake.notify_one();
    json_resp(200, jsobj! {"ok" => true, "mode" => now_mode, "ask" => now_mode == "ask"})
}

/// A screen of this device tells where it is: home, sync, other or hidden.
/// Repeated every few seconds while shown; a screen that stops is forgotten
/// after the presence TTL. Arriving on home or sync starts a pass soon.
pub(super) async fn presence(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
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
    let before = s.availability();
    let serial = body.get("serial").as_f64().filter(|v| v.is_finite() && *v > 0.).unwrap_or(0.);
    let flushed = body.get("flushed").as_bool() == Some(true);
    let moved = s.vol.lock_or_recover().presence.report(id, &screen, now_ms(), serial, flushed);
    let (now, can_sync) = s.availability();
    let (paused, has_peers, epoch, devices_epoch) = s
        .blocking(|s| {
            (
                s.paused_since().is_some(),
                s.get_peers().as_obj().map(|o| !o.is_empty()).unwrap_or(false),
                s.meta("epoch").and_then(|v| v.as_f64()).unwrap_or(0.0),
                s.meta("devicesEpoch").and_then(|v| v.as_f64()).unwrap_or(0.0),
            )
        })
        .await;
    // Arrived on home or sync with every screen: catch up within seconds (the
    // pass dates what changed). Otherwise date what changed on the screen left.
    let resume = body.get("resume").as_bool() == Some(true);
    let network_online = body.get("networkOnline").as_bool() == Some(true);
    if network_online && !paused {
        s.resume_offline_search();
    }
    let halted = s.is_offline_halted();
    let arrived = can_sync && (!before.1 || moved) && !paused;
    if !paused && (arrived || resume || network_online) {
        s.notify_peers();
        if has_peers && !halted { s.pass_wake.notify_one(); }
    }
    // Even while offline_halted, keep dating local edits when leaving a screen
    // so conflict ordering preserves real edit timestamps once reconnected.
    if moved && !(arrived && has_peers && !halted) { s.notice_soon(); }
    let syncing = s.running.lock_or_recover().is_some();
    json_resp(200, jsobj! {"ok" => true, "screen" => now, "canSync" => can_sync, "dataEpoch" => epoch, "devicesEpoch" => devices_epoch, "syncing" => syncing})
}

/// Never change the user's persistent pause, pairing or active device.
pub(super) async fn update_hold(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let Some(hold) = body.get("hold").as_bool() else {
        return json_resp(400, jsobj! {"error" => "hold must be boolean"});
    };
    s.update_hold.send_replace(hold.then(|| Instant::now() + Duration::from_secs(120)));
    json_resp(200, jsobj! {"ok" => true})
}

pub(super) async fn pause(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let (_, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let Some(paused) = body.get("paused").as_bool() else {
        return json_resp(400, jsobj! {"error" => "paused must be true or false"});
    };
    // An explicit pause survives screen changes on a shared phone host.
    // With no external handoff, only the host's writer changes. Older
    // clients still resume their peers with paused:false as before.
    let keep_paused = !paused && body.get("keepPaused").as_bool() == Some(true)
        && body.get("activate").as_str().is_some_and(|v| !v.is_empty() && v.len() <= 128);
    let (was_paused, since, peers) = s
        .blocking(move |s| {
            let was_paused = s.paused_since().is_some();
            if paused && !was_paused {
                s.set_meta("paused", &jsobj! {"at" => now_ms()});
            }
            if !paused && !keep_paused {
                s.set_meta("paused", &Value::Null);
            }
            (was_paused, s.paused_since(), s.get_peers())
        })
        .await;
    if was_paused && since.is_none() {
        if let Some(o) = peers.as_obj() {
            s.vol.lock_or_recover().resume_pending.extend(o.keys().map(|id| id.to_string()));
        }
    }
    let mut active = Value::Null;
    if !paused && !keep_paused {
        // Clear offline halt BEFORE activation() fires pass_wake so the wakeup is never dropped.
        s.resume_offline_search();
    }
    if !paused {
        if let Some(screen) = body.get("activate").as_str().filter(|v| !v.is_empty() && v.len() <= 128) {
            let screen = screen.to_string();
            active = s.blocking(move |s| {
                let mut request = Value::new_obj();
                if since.is_none() && body.get("awaitSync").as_bool() == Some(true) {
                    if let Some(from) = s.previous_owner(body.get("from").as_str().map(str::to_owned)) {
                        request.set("from", Value::from(from));
                    }
                }
                s.activation(&request, Some(screen))
            }).await;
        }
    }
    if keep_paused && since.is_some() {
        s.notify_ui();
        return json_resp(200, jsobj! {"ok" => true, "activeDevice" => active, "paused" => jsobj! {"at" => since.unwrap_or_default()}});
    }
    s.notify_peers();
    s.notify_ui();
    if paused {
        // Let the devices this one syncs with show it as resting. Best effort.
        if let Some(o) = peers.as_obj() {
            for peer in o.values() {
                let peer = peer.clone();
                let s2 = s.clone();
                tokio::spawn(async move {
                    let _ = s2.signal_peer(&peer, jsobj! {"paused" => true}).await;
                    // A slow pause notification can land after a fast
                    // resume. Correct the remote marker on the next pass.
                    if s2.blocking(|s| s.paused_since().is_none()).await {
                        if let Some(id) = peer.get("id").as_str() {
                            s2.vol.lock_or_recover().resume_pending.insert(id.to_string());
                            s2.pass_wake.notify_one();
                        }
                    }
                });
            }
        }
    } else {
        {
            let mut vol = s.vol.lock_or_recover();
            vol.snoozed.clear();
            vol.settled.clear();
        }
        // A pass may have started before this resume. Queue a follow-up
        // only on a real transition, not on every screen activation.
        if was_paused {
            s.pass_wake.notify_one();
        }
        let _ = s.sync_all();
    }
    json_resp(200, jsobj! {"ok" => true, "activeDevice" => active, "paused" => match since { Some(at) => jsobj! {"at" => at}, None => Value::Null }})
}

pub(super) async fn lan_get(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let st = s.blocking(|s| s.lan.state()).await;
    let body = st.to_json_async().await;
    express::json(200, &body)
}

pub(super) async fn lan_post(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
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
            let body = st.to_json_async().await;
            express::json(200, &body)
        }
        Err((code, e)) => json_resp(409, jsobj! {"error" => e.as_str(), "code" => if e.contains("EADDRINUSE") { "EADDRINUSE" } else if e.contains("EACCES") { "EACCES" } else { code }}),
    }
}

pub(super) async fn undo(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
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
                        ctx.doc.restore_from_in(c, SYNC_UNDO_KEY)?;
                        crate::plugin_storage::restore_from(c, SYNC_UNDO_ID)
                    })
                    .map_err(|e| e.to_string())?;
                let _ = crate::snapshots::trim(&*ctx.doc, None);
                ctx.invalidate(st);
                let _ = ctx.kv.del(crate::db::REMOTE_MIGRATION_MARKER);
                if let Ok(Some(raw)) = ctx.doc.read_encoded() {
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
                let mut c = s2.cache.lock_or_reset();
                c.projected = None;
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

pub(super) async fn discover(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let paired = s.blocking(|s| s.get_peers()).await;
    let devices: Vec<Value> = s
        .lan
        .discover(MANUAL_DISCOVER_TIMEOUT)
        .await
        .into_iter()
        .map(|(id, name, url)| jsobj! {"deviceId" => id.as_str(), "name" => name, "url" => url, "paired" => paired.has(&id)})
        .collect();
    json_resp(200, jsobj! {"devices" => Value::from(devices)})
}

/// POST /api/session/release (server.cjs 4082): the holder sets itself aside.
pub(super) async fn session_release(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let id = header_str(req.headers(), "x-session-id").unwrap_or("").to_string();
    if header_str(req.headers(), "x-risu-handoff-draft") == Some("1") {
        let (_, body) = match read_json(req).await {
            Ok(v) => v,
            Err(e) => return e,
        };
        let released = s.blocking(move |s| s.release_with_draft(&id, &body)).await;
        return json_resp(if released { 200 } else { 409 }, jsobj! {"ok" => released, "released" => released, "offered" => released});
    }
    json_resp(200, jsobj! {"ok" => true, "released" => s.state.session_lock.release(&id)})
}
