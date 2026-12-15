//! Proxy stream jobs (server.cjs 2241-2745, 3883-3945, GC 9757): a local /
//! private-network request whose response is relayed as JSON events over a
//! WebSocket (`/proxy-stream-jobs/<id>/ws?risu-auth=`). Events are buffered
//! (512 events / 2 MiB, oldest dropped) while no client is attached.

use crate::lock::LockExt;
use crate::express::{self, Resp};
use crate::state::AppState;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use base64::Engine;
use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::{mpsc, watch};

const DEFAULT_TIMEOUT_MS: f64 = 600_000.0;
const MAX_TIMEOUT_MS: f64 = 3_600_000.0;
const DEFAULT_HEARTBEAT_SEC: f64 = 15.0;
pub const GC_INTERVAL: Duration = Duration::from_secs(60);
const DONE_GRACE_MS: i64 = 30_000;
const MAX_ACTIVE_JOBS: usize = 64;
const MAX_PENDING_EVENTS: usize = 512;
const MAX_PENDING_BYTES: usize = 2 * 1024 * 1024;
const MAX_BODY_BASE64_BYTES: usize = 8 * 1024 * 1024;

fn is_private_ipv4(host: &str) -> bool {
    let parts: Vec<&str> = host.split('.').collect();
    if parts.len() != 4 {
        return false;
    }
    let mut o = [0u32; 4];
    for (i, p) in parts.iter().enumerate() {
        // Number.parseInt(part, 10): leading digits
        let d: String = p.trim_start().chars().take_while(|c| c.is_ascii_digit()).collect();
        match d.parse::<u32>() {
            Ok(v) if v <= 255 => o[i] = v,
            _ => return false,
        }
    }
    let (a, b) = (o[0], o[1]);
    a == 10 || a == 127 || a == 0 || (a == 192 && b == 168) || (a == 172 && (16..=31).contains(&b)) || (a == 169 && b == 254)
}

/// isLocalNetworkHost on `URL.hostname` (IPv6 literals keep their brackets
/// there, so they never match — same as Node).
pub fn is_local_network_host(hostname: &str) -> bool {
    if hostname.trim().is_empty() {
        return false;
    }
    let lower = hostname.to_lowercase();
    let h = lower.strip_suffix('.').unwrap_or(&lower);
    let h = h.split('%').next().unwrap_or("");
    if h == "localhost" || h == "::1" || h.ends_with(".local") {
        return true;
    }
    if !h.is_empty() && h.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-') {
        return true;
    }
    if h.parse::<std::net::Ipv4Addr>().is_ok() {
        return is_private_ipv4(h);
    }
    if let Ok(v6) = h.parse::<std::net::Ipv6Addr>() {
        if let Some(rest) = h.strip_prefix("::ffff:") {
            return rest.parse::<std::net::Ipv4Addr>().is_ok() && is_private_ipv4(rest);
        }
        if h.starts_with("fc") || h.starts_with("fd") {
            return true;
        }
        if h.len() >= 3 && h.starts_with("fe") && matches!(h.as_bytes()[2], b'8' | b'9' | b'a' | b'b') {
            return true;
        }
        return v6.is_loopback() && h == "::1";
    }
    false
}

/// sanitizeTargetUrl.
pub fn sanitize_target_url(raw: &str) -> Option<String> {
    if raw.trim().is_empty() {
        return None;
    }
    let mut u = url::Url::parse(raw).ok()?;
    if u.scheme() != "http" && u.scheme() != "https" {
        return None;
    }
    if !is_local_network_host(u.host_str().unwrap_or("")) {
        return None;
    }
    let _ = u.set_username("");
    let _ = u.set_password(None);
    Some(u.to_string())
}

/// normalizeForwardHeaders (utils.cjs): string values, exact-key strip list.
pub fn normalize_forward_headers(v: Option<&Value>) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    if let Some(Value::Object(m)) = v {
        for (k, v) in m {
            if let Value::String(s) = v {
                out.push((k.clone(), s.clone()));
            }
        }
    }
    out.retain(|(k, _)| !matches!(k.as_str(), "risu-auth" | "risu-timeout-ms" | "host" | "connection" | "content-length"));
    out
}

struct Job {
    done: bool,
    cleanup_at: i64,
    updated_at: i64,
    deadline_at: i64,
    timeout_ms: u64,
    heartbeat_sec: u64,
    clients: Vec<(u64, mpsc::UnboundedSender<Option<String>>)>,
    pending: std::collections::VecDeque<String>,
    pending_bytes: usize,
    abort: watch::Sender<bool>,
}

#[derive(Default)]
pub struct ProxyStreamJobs {
    jobs: Mutex<HashMap<String, Job>>,
    next_client: std::sync::atomic::AtomicU64,
}

fn now() -> i64 {
    crate::auth::now_ms()
}

impl ProxyStreamJobs {
    fn push_event(&self, id: &str, ev: Value) {
        let text = ev.to_string();
        let mut jobs = self.jobs.lock_or_recover();
        let Some(job) = jobs.get_mut(id) else { return };
        job.updated_at = now();
        if job.clients.is_empty() {
            job.pending_bytes += text.len();
            job.pending.push_back(text);
            while job.pending.len() > MAX_PENDING_EVENTS || job.pending_bytes > MAX_PENDING_BYTES {
                match job.pending.pop_front() {
                    Some(r) => job.pending_bytes -= r.len(),
                    None => break,
                }
            }
            return;
        }
        for (_, c) in &job.clients {
            let _ = c.send(Some(text.clone()));
        }
    }

    fn mark_done(job: &mut Job) {
        if job.done {
            return;
        }
        job.done = true;
        job.cleanup_at = now() + DONE_GRACE_MS;
    }

    fn mark_done_id(&self, id: &str) {
        if let Some(j) = self.jobs.lock_or_recover().get_mut(id) {
            Self::mark_done(j);
        }
    }

    fn cleanup(jobs: &mut HashMap<String, Job>, id: &str) {
        if let Some(job) = jobs.remove(id) {
            for (_, c) in job.clients {
                let _ = c.send(None); // close
            }
        }
    }

    /// The 60 s GC pass.
    pub fn gc(&self) {
        let t = now();
        let mut jobs = self.jobs.lock_or_recover();
        let ids: Vec<String> = jobs.keys().cloned().collect();
        for id in ids {
            let Some(job) = jobs.get_mut(&id) else { continue };
            if !job.done && t >= job.deadline_at && !*job.abort.borrow() {
                let _ = job.abort.send(true);
            }
            if job.done && job.clients.is_empty() && job.cleanup_at > 0 && t >= job.cleanup_at {
                Self::cleanup(&mut jobs, &id);
                continue;
            }
            let limit = (DEFAULT_TIMEOUT_MS as i64).max(job.timeout_ms as i64 * 2);
            if !job.done && t - job.updated_at > limit {
                Self::cleanup(&mut jobs, &id);
            }
        }
    }

    /// POST /proxy-stream-jobs.
    pub fn create(self: &Arc<Self>, b: &Value, client_ip: IpAddr) -> Resp {
        let raw_url = b.get("url").and_then(Value::as_str).unwrap_or("");
        let Some(url) = sanitize_target_url(raw_url) else {
            return express::json(400, &json!({"error": "Invalid target URL. Only local/private network http(s) endpoints are allowed."}));
        };
        let method = match b.get("method") {
            Some(Value::String(s)) => s.to_uppercase(),
            _ => "POST".into(),
        };
        if !["POST", "GET", "PUT", "DELETE", "PATCH"].contains(&method.as_str()) {
            return express::json(400, &json!({"error": "Invalid method"}));
        }
        let body_b64 = b.get("bodyBase64").and_then(Value::as_str).unwrap_or("").to_string();
        // JS string length is UTF-16 units; base64 is ASCII in practice.
        if body_b64.encode_utf16().count() > MAX_BODY_BASE64_BYTES {
            return express::json(413, &json!({"error": "Request body too large"}));
        }
        let mut jobs = self.jobs.lock_or_recover();
        if jobs.len() >= MAX_ACTIVE_JOBS {
            return express::json(429, &json!({"error": "Too many active stream jobs. Retry shortly."}));
        }
        let headers = normalize_forward_headers(b.get("headers"));
        let hb = crate::jscoerce::to_number(b.get("heartbeatSec"));
        let heartbeat = if hb.is_finite() { hb.floor().clamp(5.0, 60.0) } else { DEFAULT_HEARTBEAT_SEC } as u64;
        let t = crate::jscoerce::to_number(b.get("timeoutMs"));
        let timeout_ms = if !t.is_finite() || t <= 0.0 { DEFAULT_TIMEOUT_MS } else { MAX_TIMEOUT_MS.min(t.floor().max(1.0)) } as u64;
        let id = uuid::Uuid::new_v4().to_string();
        let created = now();
        let (abort, abort_rx) = watch::channel(false);
        jobs.insert(
            id.clone(),
            Job {
                done: false,
                cleanup_at: 0,
                updated_at: created,
                deadline_at: created + timeout_ms as i64,
                timeout_ms,
                heartbeat_sec: heartbeat,
                clients: Vec::new(),
                pending: Default::default(),
                pending_bytes: 0,
                abort,
            },
        );
        drop(jobs);
        let me = self.clone();
        let jid = id.clone();
        tokio::spawn(async move { me.run(jid, url, method, headers, body_b64, client_ip, timeout_ms, abort_rx).await });
        express::ok_json(json!({"jobId": id, "heartbeatSec": heartbeat}))
    }

    #[allow(clippy::too_many_arguments)]
    async fn run(
        self: Arc<Self>,
        id: String,
        target: String,
        method: String,
        mut headers: Vec<(String, String)>,
        body_b64: String,
        client_ip: IpAddr,
        timeout_ms: u64,
        mut abort: watch::Receiver<bool>,
    ) {
        if !headers.iter().any(|(k, v)| k == "x-forwarded-for" && !v.is_empty()) {
            headers.retain(|(k, _)| k != "x-forwarded-for");
            headers.push(("x-forwarded-for".into(), client_ip.to_string()));
        }
        let body = if body_b64.is_empty() { None } else { Some(bytes::Bytes::from(crate::auth::node_b64url_decode(&body_b64))) };
        let timeout = Duration::from_millis(timeout_ms);
        let url = match url::Url::parse(&target) {
            Ok(u) => u,
            Err(e) => {
                self.push_event(&id, json!({"type": "error", "status": 504, "message": format!("TypeError: {e}")}));
                self.mark_done_id(&id);
                return;
            }
        };
        let result: Result<(), Option<String>> = async {
            let hm = crate::model_jobs::raw_header_map(&headers).map_err(|m| Some(format!("TypeError: {m}")))?;
            let m = reqwest::Method::from_bytes(method.as_bytes()).unwrap_or(reqwest::Method::POST);
            let mut rb = crate::proxy::raw_client().request(m.clone(), url.clone()).headers(hm);
            if let Some(b) = body {
                if m != reqwest::Method::GET && m != reqwest::Method::HEAD {
                    rb = rb.body(b);
                }
            }
            let resp = tokio::select! {
                r = tokio::time::timeout(timeout, rb.send()) => match r {
                    Ok(Ok(r)) => r,
                    Ok(Err(e)) => return Err(Some(format!("Error: {}", crate::model_jobs::node_error_message(&e, &url)))),
                    Err(_) => return Err(Some(format!("Error: Upstream request timed out after {timeout_ms}ms"))),
                },
                _ = abort.wait_for(|a| *a) => return Err(None),
            };
            // IncomingMessage.headers: lower-case, duplicates joined with ", ".
            let mut hdrs = Map::new();
            for name in resp.headers().keys() {
                let n = name.as_str();
                if matches!(n, "content-security-policy" | "content-security-policy-report-only" | "clear-site-data") {
                    continue;
                }
                let vals: Vec<String> = resp.headers().get_all(name).iter().map(|v| v.as_bytes().iter().map(|&b| b as char).collect()).collect();
                hdrs.insert(n.to_string(), Value::String(vals.join(", ")));
            }
            self.push_event(&id, json!({"type": "upstream_headers", "status": resp.status().as_u16(), "headers": hdrs}));
            let sse = resp.headers().get("content-type").map(|v| String::from_utf8_lossy(v.as_bytes()).to_ascii_lowercase().contains("text/event-stream")).unwrap_or(false);
            // As /proxy2 (proxy::SSE_DONE_GRACE): an SSE answer ends a little
            // after its `[DONE]` event even if the upstream keeps it open.
            let mut done_event = sse.then(crate::model_jobs::SseDoneEvent::default);
            let mut grace: Option<std::pin::Pin<Box<tokio::time::Sleep>>> = None;
            let mut stream = resp.bytes_stream();
            loop {
                let next = tokio::select! {
                    n = tokio::time::timeout(timeout, stream.next()) => n,
                    _ = abort.wait_for(|a| *a) => return Ok(()),
                    _ = async { match grace.as_mut() { Some(g) => g.await, None => std::future::pending().await } } => return Ok(()),
                };
                match next {
                    Err(_) => return Err(Some(format!("Error: Upstream request timed out after {timeout_ms}ms"))),
                    Ok(None) => return Ok(()),
                    Ok(Some(Err(e))) => return Err(Some(format!("Error: {}", crate::model_jobs::node_error_message(&e, &url)))),
                    Ok(Some(Ok(c))) => {
                        // later bytes do not re-arm the grace (see RelayBody)
                        if grace.is_none() && done_event.as_mut().map(|d| d.feed(&c)).unwrap_or(false) {
                            grace = Some(Box::pin(tokio::time::sleep(crate::proxy::SSE_DONE_GRACE)));
                        }
                        if !c.is_empty() {
                            let b64 = base64::engine::general_purpose::STANDARD.encode(&c);
                            self.push_event(&id, json!({"type": "chunk", "dataBase64": b64}));
                        }
                    }
                }
            }
        }
        .await;
        match result {
            Ok(()) => self.push_event(&id, json!({"type": "done"})),
            Err(None) => self.push_event(&id, json!({"type": "error", "status": 504, "message": "Proxy stream job aborted"})),
            Err(Some(m)) => self.push_event(&id, json!({"type": "error", "status": 504, "message": m})),
        }
        self.mark_done_id(&id);
    }

    /// DELETE /proxy-stream-jobs/:jobId.
    pub fn delete(&self, id: &str) -> Resp {
        let mut jobs = self.jobs.lock_or_recover();
        if let Some(job) = jobs.get_mut(id) {
            let _ = job.abort.send(true);
            Self::mark_done(job);
            Self::cleanup(&mut jobs, id);
        }
        express::ok_json(json!({"success": true}))
    }

    pub fn exists(&self, id: &str) -> bool {
        self.jobs.lock_or_recover().contains_key(id)
    }

    /// The `upgrade` handler of setupProxyStreamWebSocket.
    pub fn upgrade(self: &Arc<Self>, s: &AppState, ws: WebSocketUpgrade, job_id: String, query_auth: Option<String>, header_auth: Option<String>, stop: Option<crate::browser_server::BrowserStop>) -> Resp {
        let auth = query_auth.filter(|a| !a.is_empty()).or(header_auth).unwrap_or_default();
        if s.auth.check_jwt(if auth.is_empty() { None } else { Some(&auth) }, false).is_err() {
            return express::end(401);
        }
        if !self.exists(&job_id) {
            return express::end(404);
        }
        let me = self.clone();
        ws.on_upgrade(move |socket| async move { me.connection(socket, job_id, stop).await })
    }

    async fn connection(self: Arc<Self>, socket: WebSocket, id: String, mut stop: Option<crate::browser_server::BrowserStop>) {
        let (tx, mut rx) = mpsc::unbounded_channel::<Option<String>>();
        let cid = self.next_client.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let heartbeat = {
            let mut jobs = self.jobs.lock_or_recover();
            let Some(job) = jobs.get_mut(&id) else { return };
            let _ = tx.send(Some(json!({"type": "job_accepted", "jobId": id}).to_string()));
            for ev in job.pending.drain(..) {
                let _ = tx.send(Some(ev));
            }
            job.pending_bytes = 0;
            job.clients.push((cid, tx.clone()));
            job.heartbeat_sec
        };
        let (mut sink, mut incoming) = socket.split();
        let mut ping = tokio::time::interval_at(tokio::time::Instant::now() + Duration::from_secs(heartbeat), Duration::from_secs(heartbeat));
        loop {
            tokio::select! {
                _ = async {
                    if let Some(signal) = &mut stop { let _ = signal.0.changed().await; }
                    else { std::future::pending::<()>().await; }
                } => break,
                out = rx.recv() => match out {
                    Some(Some(text)) => {
                        if sink.send(Message::Text(text.into())).await.is_err() { break; }
                    }
                    _ => { let _ = sink.send(Message::Close(None)).await; break; }
                },
                _ = ping.tick() => {
                    let msg = json!({"type": "ping", "ts": now()}).to_string();
                    if sink.send(Message::Text(msg.into())).await.is_err() { break; }
                },
                inc = incoming.next() => match inc {
                    Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                    _ => {}
                },
            }
        }
        let mut jobs = self.jobs.lock_or_recover();
        if let Some(job) = jobs.get_mut(&id) {
            job.clients.retain(|(c, _)| *c != cid);
            if job.done && job.clients.is_empty() {
                Self::cleanup(&mut jobs, &id);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_hosts() {
        for h in ["localhost", "127.0.0.1", "10.1.2.3", "192.168.0.5", "172.20.0.1", "169.254.1.1", "ollama", "box.local", "0.0.0.0"] {
            assert!(is_local_network_host(h), "{h}");
        }
        for h in ["example.com", "8.8.8.8", "172.32.0.1", "[::1]", "a.b"] {
            assert!(!is_local_network_host(h), "{h}");
        }
        assert_eq!(sanitize_target_url("http://u:p@127.0.0.1:8080/x?y").as_deref(), Some("http://127.0.0.1:8080/x?y"));
        assert_eq!(sanitize_target_url("http://127.1/").as_deref(), Some("http://127.0.0.1/"));
        assert!(sanitize_target_url("ftp://127.0.0.1/").is_none());
        assert!(sanitize_target_url("http://[::1]/").is_none());
    }
}
