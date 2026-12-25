//! An explicitly shared composer draft is volatile. It is bound to the next
//! matching direct handoff, never to the synced database, a relay or a backup.
use super::*;
use handoff::{ticket, Ticket};

const LIFETIME: Duration = Duration::from_secs(10 * 60);
const MAX_BYTES: usize = 64 * 1024;

pub(super) struct Draft {
    id: String,
    target: String,
    body: Value,
    incoming: bool,
    bound: Option<Ticket>,
    until: Instant,
}

fn text(v: &Value, name: &str) -> Option<String> {
    let s = v.get(name).as_str()?;
    (!s.is_empty() && s.len() <= 512).then(|| s.to_owned())
}

impl Draft {
    fn new(v: &Value, target: &str, bound: Option<Ticket>) -> Option<Self> {
        let (cha, chat) = (text(v, "chaId")?, text(v, "chatId")?);
        let (m, t) = (v.get("m").as_str()?, v.get("t").as_str()?);
        if m.len() + t.len() > MAX_BYTES || (m.is_empty() && t.is_empty()) {
            return None;
        }
        Some(Self {
            id: uuid::Uuid::new_v4().to_string(),
            target: target.to_string(),
            // Do not copy the request, even if a client includes attachments.
            body: jsobj! {"chaId" => cha, "chatId" => chat, "m" => m, "t" => t},
            incoming: bound.is_some(),
            bound,
            until: Instant::now() + LIFETIME,
        })
    }

    fn valid(&self) -> bool {
        self.until > Instant::now()
    }

    fn bind(&mut self, source: &str, next: &Value) -> bool {
        if self.incoming || self.bound.is_some() || !self.valid() {
            return false;
        }
        let Some(key) = ticket(next) else {
            return false;
        };
        if key.0 != self.target || key.2 != source {
            return false;
        }
        self.bound = Some(key);
        true
    }

    fn for_peer(&self, did: &str, key: &Ticket) -> bool {
        !self.incoming && self.valid() && self.target == did && self.bound.as_ref() == Some(key)
    }

    fn summary(&self) -> Value {
        if !self.incoming || !self.valid() {
            return Value::Undefined;
        }
        jsobj! {"id" => self.id.as_str(), "chaId" => self.body.get("chaId").clone(),
        "chatId" => self.body.get("chatId").clone()}
    }
}

impl Vol {
    pub(super) fn activate_draft(&mut self, source: &str, next: &Value) {
        if self.draft.as_mut().is_some_and(|d| !d.bind(source, next)) {
            self.draft = None;
        }
    }

    pub(super) fn draft_summary(&self) -> Value {
        self.draft
            .as_ref()
            .map(Draft::summary)
            .unwrap_or(Value::Undefined)
    }
}

impl Sync {
    fn hold_draft(&self, v: &mut Vol, draft: Draft) {
        let id = draft.id.clone();
        let weak = self.weak.lock_or_recover().clone();
        v.draft = Some(draft);
        tokio::spawn(async move {
            tokio::time::sleep(LIFETIME).await;
            let Some(s) = weak.upgrade() else {
                return;
            };
            let mut v = s.vol.lock_or_recover();
            if v.draft.as_ref().is_some_and(|d| d.id == id) {
                v.draft = None;
                drop(v);
                s.notify_ui();
            }
        });
    }

    /// Only the current local writer may offer its own draft. A change of
    /// owner, even to the same device again, invalidates the previous offer.
    pub(super) fn release_with_draft(&self, session: &str, value: &Value) -> bool {
        let _guard = self.meta_lock.lock_or_recover();
        let Some(to) = text(value, "to") else {
            return false;
        };
        let Some(draft) = Draft::new(value, &to, None) else {
            return false;
        };
        let active = self.meta("activeDevice").unwrap_or(Value::Null);
        if to == self.device_id
            || active
                .get("id")
                .as_str()
                .is_some_and(|id| id != self.device_id)
            || self.paused_since().is_some()
            || self.updating()
        {
            return false;
        }
        let paired = self.get_peers().has(&to)
            || self
                .meta("tokens")
                .as_ref()
                .and_then(Value::as_obj)
                .is_some_and(|tokens| {
                    tokens
                        .values()
                        .any(|t| t.get("deviceId").as_str() == Some(to.as_str()))
                });
        if !paired {
            return false;
        }
        let state = self.state.session_lock.peek(session);
        let released = if state == "active" {
            self.state.session_lock.release(session)
        } else if matches!(state, "fresh" | "free") && self.state.session_lock.active_id().is_none() {
            self.state.session_lock.revoke_all();
            true
        } else {
            false
        };
        if !released {
            return false;
        }
        self.hold_draft(&mut self.vol.lock_or_recover(), draft);
        true
    }

    pub(super) fn incoming_draft(&self, v: &mut Vol, key: &Ticket, body: &Value) {
        if key.0 != self.device_id {
            return;
        }
        if let Some(draft) = Draft::new(body, &self.device_id, Some(key.clone())) {
            self.hold_draft(v, draft);
        }
    }

    pub(super) fn draft_for_peer(&self, did: &str, key: &Ticket) -> Value {
        self.vol
            .lock_or_recover()
            .draft
            .as_ref()
            .filter(|d| d.for_peer(did, key))
            .map(|d| d.body.clone())
            .unwrap_or(Value::Undefined)
    }

    pub(super) fn draft_offered(&self, did: &str, active: &Value) -> bool {
        let Some(key) = ticket(active) else {
            return false;
        };
        self.vol
            .lock_or_recover()
            .draft
            .as_ref()
            .is_some_and(|d| d.for_peer(did, &key))
    }

    pub(super) fn read_draft(&self, did: &str, body: &Value) -> Value {
        let _guard = self.meta_lock.lock_or_recover();
        let Some(key) = ticket(body.get("readDraft")) else {
            return Value::Undefined;
        };
        if key.0 != did
            || key.2 != self.device_id
            || self.meta("activeDevice").as_ref().and_then(ticket).as_ref() != Some(&key)
            || self.paused_since().is_some()
            || self.updating()
            || !self.can_exchange()
            || body.get("snapshot").as_str() != Some(self.sync_version().as_str())
        {
            return Value::Undefined;
        }
        self.draft_for_peer(did, &key)
    }
}

/// Local UI only. The status contains a random receipt id and destination
/// identifiers. Deliver text only on request, and discard by exact receipt.
pub(super) async fn local_draft(Extension(r): Extension<SyncRef>, req: Request) -> Resp {
    let s = sync_or_resp!(r);
    check_auth!(s, req.headers());
    let (headers, body) = match read_json(req).await {
        Ok(v) => v,
        Err(e) => return e,
    };
    let id = header_str(&headers, "x-session-id").unwrap_or("");
    let receipt = body.get("id").as_str();
    let lock_ok = !id.is_empty()
        && (s.state.session_lock.active_id().as_deref() == Some(id)
            || (s.state.session_lock.active_id().is_none()
                && matches!(s.state.session_lock.peek(id), "active" | "fresh" | "free")));
    if !lock_ok {
        return json_resp(409, jsobj! {"ok" => false});
    }
    let mut v = s.vol.lock_or_recover();
    let Some(d) = v
        .draft
        .as_ref()
        .filter(|d| d.incoming && d.valid() && Some(d.id.as_str()) == receipt)
    else {
        return json_resp(404, jsobj! {"ok" => false});
    };
    if body.get("dismiss").as_bool() == Some(true) {
        v.draft = None;
        drop(v);
        s.notify_ui();
        return json_resp(200, jsobj! {"ok" => true});
    }
    let mut reply = json_resp(200, d.body.clone());
    reply.headers_mut().insert(
        axum::http::header::CACHE_CONTROL,
        axum::http::HeaderValue::from_static("no-store"),
    );
    reply
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Value {
        jsobj! {"chaId" => "c", "chatId" => "room", "m" => "letter", "t" => "", "files" => "private"}
    }

    #[test]
    fn one_target_and_one_activation_only() {
        let active = jsobj! {"id" => "pc", "counter" => 4.0, "from" => "phone"};
        let key = ticket(&active).unwrap();
        let mut v = Vol {
            draft: Draft::new(&sample(), "pc", None),
            ..Vol::default()
        };
        let d = v.draft.as_ref().unwrap();
        assert!(!d.for_peer("pc", &key));
        assert!(d.summary().is_undefined());
        assert!(!d.body.has("files"));
        v.activate_draft("phone", &active);
        let d = v.draft.as_ref().unwrap();
        assert!(d.for_peer("pc", &key));
        assert!(!d.for_peer("hub", &key));
        assert!(!d.for_peer("pc", &("pc".into(), 5, "phone".into())));
        v.activate_draft("phone", &active);
        assert!(v.draft.is_none());
    }

    #[test]
    fn reject_expired_oversized_and_unrelated_drafts() {
        let mut raw = sample();
        raw.set("m", "가".repeat(MAX_BYTES).into());
        assert!(Draft::new(&raw, "pc", None).is_none());
        let mut v = Vol {
            draft: Draft::new(&sample(), "pc", None),
            ..Vol::default()
        };
        v.activate_draft(
            "phone",
            &jsobj! {"id" => "another", "counter" => 1.0, "from" => "phone"},
        );
        assert!(v.draft.is_none());
        let key = ("pc".into(), 5, "phone".into());
        let mut d = Draft::new(&sample(), "pc", Some(key.clone())).unwrap();
        assert!(!d.summary().has("m"));
        assert!(!d.for_peer("pc", &key));
        d.until = Instant::now();
        assert!(d.summary().is_undefined());
    }
}
