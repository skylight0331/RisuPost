//! Routes other devices call (pairing, version, index, entities, apply,
//! files, base). Reached through [`SyncRef`], a weak reference.

use super::*;

// ── routes ─────────────────────────────────────────────────────────────────

/// Handlers reach the sync state through a weak reference, so the LAN
/// listener never keeps a stopped server alive.
#[derive(Clone)]
pub(super) struct SyncRef(pub(super) Weak<Sync>);

impl SyncRef {
    pub(super) fn get(&self) -> Result<Arc<Sync>, Resp> {
        self.0.upgrade().ok_or_else(|| express::error(503, "Sync is shutting down"))
    }
}

pub(super) fn peer_routes(r: Router<AppState>) -> Router<AppState> {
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


// ── routes other devices call ──

fn authorize_device(s: &Sync, h: &axum::http::HeaderMap) -> Result<Value, Resp> {
    let token = header_str(h, TOKEN_HEADER).unwrap_or("");
    let device = if token.is_empty() { None } else { s.meta("tokens").map(|t| t.get(&sha256_hex(token)).clone()).filter(|d| d.truthy()) };
    match device {
        Some(d) => {
            s.vol.lock_or_recover().inbound_seen.insert(d.get("deviceId").as_str().unwrap_or("").to_string(), now_ms());
            Ok(d)
        }
        None => Err(json_resp(401, jsobj! {"error" => "Unknown sync token", "code" => "SYNC_UNAUTHORIZED"})),
    }
}

/// 0.8.6: every data route (ours and the other device's) on a folder in
/// 0.9.0+'s format answers `409 NEW_STORAGE_FORMAT`.
pub(super) fn locked_refusal(s: &Sync) -> Result<(), Resp> {
    match &s.state.db.format_lock {
        Some(l) => Err(crate::storage_format::refusal(l)),
        None => Ok(()),
    }
}

fn paused_refusal(s: &Sync) -> Result<(), Resp> {
    if s.updating() || s.paused_since().is_some() {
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

pub(super) async fn read_json(req: Request) -> Result<(axum::http::HeaderMap, Value), Resp> {
    let (parts, b) = req.into_parts();
    let body = match crate::body::parse_js(&parts.headers, b).await? {
        crate::body::JsBody::Json(v) => v,
        _ => Value::new_obj(),
    };
    Ok((parts.headers, body))
}

pub(super) async fn hello(Extension(r): Extension<SyncRef>) -> Resp {
    let s = sync_or_resp!(r);
    json_resp(200, jsobj! {"app" => APP_TAG, "protocol" => PROTOCOL as f64, "deviceId" => s.device_id.as_str(), "name" => s.device_name.as_str()})
}

pub(super) async fn pair(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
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
        let _g = s.meta_lock.lock_or_recover();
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

pub(super) async fn version(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    let device = match peer_gate(&s, req.headers(), false).await {
        Ok(d) => d,
        Err(e) => return e,
    };
    let did = device.get("deviceId").as_str().unwrap_or("").to_string();
    let (paused, dv, mode, last_used) = s
        .blocking(|s| {
            let paused = s.updating() || s.paused_since().is_some();
            (paused, s.data_version(), s.sync_mode(), if paused { None } else { s.last_used_at() })
        })
        .await;
    let ask = mode == "ask";
    let screen = s.screen_state();
    let addresses = Value::from(str_vals(&s.lan.own_addresses()));
    if paused {
        return json_resp(200, jsobj! {"protocol" => PROTOCOL as f64, "paused" => true, "addresses" => addresses});
    }
    let vol = s.vol.lock_or_recover();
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
    if body.has("activation") {
        let active = s.blocking(move |s| s.activation(body.get("activation"), None)).await;
        return json_resp(200, jsobj! {"ok" => true, "activation" => active});
    }
    let mut vol = s.vol.lock_or_recover();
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
        let keep = vol.inbound_decisions.get(&did).map(|d| qsig.as_ref().map(|qs| crate::sync::entities::strict_eq(d.get("signature"), qs)).unwrap_or(d.get("signature").is_undefined())).unwrap_or(true);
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
        let files = s.vol.lock_or_recover().inbound_files.remove(&did).unwrap_or(0.0);
        let entry = jsobj! {
            "at" => now_ms(), "durationMs" => Value::Null, "peerId" => did.as_str(), "peerName" => device.get("name").clone(), "direction" => "incoming",
            "ok" => true, "error" => Value::Null, "pulled" => n_up as f64, "pushed" => 0.0, "removedHere" => n_rm as f64, "removedThere" => 0.0,
            "files" => jsobj! {"pulled" => files, "pushed" => 0.0}, "conflictCount" => 0.0, "conflicts" => Value::new_arr(), "changed" => !rows_only || files > 0.0,
        };
        s.blocking(move |s| s.record_history(entry)).await;
    }
    json_resp(200, result.to_value())
}

pub(super) fn local_blobs(s: &Sync) -> LocalBlobs {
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
        *s.vol.lock_or_recover().inbound_files.entry(did).or_insert(0.0) += written as f64;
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
