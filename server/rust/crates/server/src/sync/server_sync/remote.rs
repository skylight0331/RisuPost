//! The other device, over HTTP: [`Remote`] as a [`SyncSide`] and [`BlobSide`].

use super::*;

// ── the other device, over HTTP ────────────────────────────────────────────

#[derive(Clone)]
pub(super) struct Remote {
    pub(super) hold: tokio::sync::watch::Receiver<Option<Instant>>,
    pub(super) client: reqwest::Client,
    pub(super) url: String,
    pub(super) token: String,
}

enum Body {
    None,
    Packed(Value),
    Json(Value),
}

pub(super) fn transport_error(path: &str, e: reqwest::Error) -> SyncError {
    let _ = path;
    let msg = if e.is_timeout() { "The operation was aborted due to timeout".to_string() } else { "fetch failed".to_string() };
    SyncError::offline(msg)
}

pub(super) struct VersionAnswer {
    pub(super) version: Value,
    pub(super) addresses: Vec<String>,
    pub(super) paused: bool,
    pub(super) ask: bool,
    pub(super) decision: Value,
    pub(super) question: Option<String>,
    /// When the other device was last used (its clock), if it says.
    pub(super) last_used_at: Option<f64>,
    /// Its screens (ready | busy | none); its mode travels as `ask`.
    pub(super) screen: &'static str,
    /// Its clock relative to this one, from the round trip.
    pub(super) clock: Option<decide::Clock>,
}

impl Remote {
    async fn call(&self, path: &str, method: reqwest::Method, body: Body, timeout: Duration) -> Result<Value, SyncError> {
        let mut hold = self.hold.clone();
        let paused = || SyncError::coded("Sync paused for update", "SYNC_PAUSED");
        if hold.borrow_and_update().is_some_and(|until| until > Instant::now()) {
            return Err(paused());
        }
        // Cancel pending reads, including a probe of an offline device.
        // Already dispatched writes must finish at the transaction boundary.
        let read = method == reqwest::Method::GET || matches!(path, "/api/sync/entities" | "/api/sync/blobs/read");
        tokio::select! {
            biased;
            _ = hold.wait_for(|v| v.is_some_and(|until| until > Instant::now())), if read => Err(paused()),
            result = self.send_request(path, method, body, timeout) => result,
        }
    }

    async fn send_request(&self, path: &str, method: reqwest::Method, body: Body, timeout: Duration) -> Result<Value, SyncError> {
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

    pub(super) async fn version(&self, timeout: Duration) -> Result<VersionAnswer, SyncError> {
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

    pub(super) async fn question(&self, body: Value) -> Result<Value, SyncError> {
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

#[cfg(test)]
mod update_tests {
    use super::*;

    #[tokio::test]
    async fn update_interrupts_outstanding_reads_and_releases() {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let (tx, hold) = tokio::sync::watch::channel(None);
        let remote = Remote {
            client: reqwest::Client::builder().no_proxy().build().unwrap(),
            url: format!("http://{}", listener.local_addr().unwrap()),
            token: String::new(),
            hold,
        };
        let probe = remote.clone();
        let pending = tokio::spawn(async move { probe.version(Duration::from_secs(30)).await });
        let _connection = tokio::time::timeout(Duration::from_secs(5), listener.accept()).await.unwrap().unwrap();
        tx.send_replace(Some(Instant::now() + Duration::from_secs(120)));
        let result = tokio::time::timeout(Duration::from_secs(2), pending).await.unwrap().unwrap();
        assert_eq!(result.err().unwrap().code.as_deref(), Some("SYNC_PAUSED"));
        assert_eq!(remote.index().await.err().unwrap().code.as_deref(), Some("SYNC_PAUSED"));
        drop(listener);
        for release in [None, Some(Instant::now())] {
            tx.send_replace(release);
            assert_ne!(remote.index().await.err().unwrap().code.as_deref(), Some("SYNC_PAUSED"));
        }
    }
}
