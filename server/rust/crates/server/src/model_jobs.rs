//! Model jobs (model-jobs.cjs): the server makes the provider request,
//! appends the raw response bytes to `save/model-jobs/<id>.journal`, and any
//! client can replay the journal from byte 0 plus the live tail. Metadata in
//! `save/model-jobs.db` (no URL query, headers or body at rest). Also the
//! pending-send tombstones.
//!
//! Threading: SQLite runs on the blocking pool in short steps. A running job
//! holds no thread: it appends each upstream chunk to its journal itself
//! (tokio file; the upstream is read no faster than the disk takes it),
//! readers read the file in 64 KiB steps and wait on the job's `watch`
//! channel instead of polling.

use crate::lock::LockExt;
use crate::express::{self, Resp};
use crate::jscoerce::{self, finite_number, js_round, slice_utf16, truthy};
use axum::body::Body;
use axum::http::{HeaderValue, Response, StatusCode};
use bytes::Bytes;
use futures_util::StreamExt;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::AsyncWriteExt;
use tokio::sync::watch;

const DEFAULT_TIMEOUT_MS: f64 = 600_000.0;
const MAX_TIMEOUT_MS: f64 = 3_600_000.0;
const TAIL_FALLBACK: Duration = Duration::from_millis(1000);
pub const CLEANUP_INTERVAL: Duration = Duration::from_secs(10 * 60);
const MAX_RETAINED_TERMINAL: i64 = 50;
const MAX_RETAINED_AGE_MS: i64 = 7 * 24 * 60 * 60 * 1000;
const PENDING_SEND_MAX_AGE_MS: i64 = 48 * 60 * 60 * 1000;

/// Finds the end-of-stream event of an OpenAI-style SSE answer, exactly as
/// the page's parser (`src/ts/preset/adapter/sse.ts` + openaiCompatible.ts)
/// sees it: an event (ended by a blank line: `\r\n\r\n`, `\n\n` or `\r\r`)
/// whose data lines joined by `\n` are exactly `[DONE]`. Lines end in CRLF,
/// LF or CR; `:` lines are comments; one space after `data:` is dropped and
/// nothing else is trimmed. A variant the page would read past is not taken.
#[derive(Default)]
pub(crate) struct SseDoneEvent {
    /// the current event so far (dropped once it is too long to be the end)
    event: Vec<u8>,
    /// the current event outgrew `MAX`: it is not the end event
    long: bool,
    /// the last bytes seen, to find an event border across chunks
    tail: [u8; 3],
}

impl SseDoneEvent {
    const MAX: usize = 256;

    /// Feeds a chunk; true once a complete end event has passed.
    pub(crate) fn feed(&mut self, chunk: &[u8]) -> bool {
        let mut found = false;
        for &b in chunk {
            let t = self.tail;
            self.tail = [t[1], t[2], b];
            if !self.long {
                self.event.push(b);
                if self.event.len() > Self::MAX {
                    self.long = true;
                    self.event.clear();
                }
            }
            // the borders sse.ts looks for: \r\n\r\n, \n\n, \r\r
            let cut = if b == b'\n' && t == [b'\r', b'\n', b'\r'] {
                Some(4)
            } else if (b == b'\n' || b == b'\r') && t[2] == b {
                Some(2)
            } else {
                None
            };
            if let Some(n) = cut {
                if !self.long {
                    let block = &self.event[..self.event.len().saturating_sub(n)];
                    if Self::is_done(block) {
                        found = true;
                    }
                }
                self.event.clear();
                self.long = false;
                self.tail = [0; 3];
            }
        }
        found
    }

    /// `parseSseEventBlock(block).data === '[DONE]'`
    fn is_done(block: &[u8]) -> bool {
        let mut data: Vec<&[u8]> = Vec::new();
        let mut saw_field = false;
        let mut rest = block;
        while !rest.is_empty() {
            let end = rest.iter().position(|&c| c == b'\n' || c == b'\r').unwrap_or(rest.len());
            let line = &rest[..end];
            let mut next = end;
            if next < rest.len() {
                next += if rest[next] == b'\r' && rest.get(next + 1) == Some(&b'\n') { 2 } else { 1 };
            }
            rest = &rest[next..];
            if line.is_empty() || line[0] == b':' {
                continue;
            }
            saw_field = true;
            let (field, value) = match line.iter().position(|&c| c == b':') {
                Some(i) => {
                    let v = &line[i + 1..];
                    (&line[..i], v.strip_prefix(b" ").unwrap_or(v))
                }
                None => (line, &b""[..]),
            };
            if field == b"data" {
                data.push(value);
            }
        }
        saw_field && data.len() == 1 && data[0] == b"[DONE]"
    }
}

fn normalize_timeout(t: f64) -> u64 {
    if !t.is_finite() || t <= 0.0 {
        return DEFAULT_TIMEOUT_MS as u64;
    }
    MAX_TIMEOUT_MS.min(t.floor().max(1.0)) as u64
}

/// normalizeUpstreamHeaders: lower-cased string values, strip list, identity encoding.
pub fn normalize_upstream_headers(input: Option<&Value>) -> Vec<(String, String)> {
    let mut out: Vec<(String, String)> = Vec::new();
    if let Some(Value::Object(m)) = input {
        for (k, v) in m {
            if let Value::String(s) = v {
                let lk = k.to_lowercase();
                match out.iter_mut().find(|(n, _)| *n == lk) {
                    Some((_, val)) => *val = s.clone(),
                    None => out.push((lk, s.clone())),
                }
            }
        }
    }
    out.retain(|(k, _)| !matches!(k.as_str(), "risu-auth" | "risu-timeout-ms" | "host" | "connection" | "content-length"));
    match out.iter_mut().find(|(k, _)| k == "accept-encoding") {
        Some((_, v)) => *v = "identity".into(),
        None => out.push(("accept-encoding".into(), "identity".into())),
    }
    out
}

/// node:http header object → reqwest headers (latin1 values; bad ones fail
/// like `ClientRequest.setHeader`).
pub fn raw_header_map(list: &[(String, String)]) -> Result<reqwest::header::HeaderMap, String> {
    let mut hm = reqwest::header::HeaderMap::new();
    for (k, v) in list {
        let name = reqwest::header::HeaderName::from_bytes(k.as_bytes()).map_err(|_| format!("Header name must be a valid HTTP token [\"{k}\"]"))?;
        let mut bytes = Vec::with_capacity(v.len());
        for c in v.chars() {
            if (c as u32) > 255 {
                return Err(format!("Invalid character in header content [\"{k}\"]"));
            }
            bytes.push(c as u8);
        }
        let val = HeaderValue::from_bytes(&bytes).map_err(|_| format!("Invalid character in header content [\"{k}\"]"))?;
        hm.append(name, val);
    }
    // node:http with the keep-alive global agent.
    if !hm.contains_key("connection") {
        hm.insert("connection", HeaderValue::from_static("keep-alive"));
    }
    Ok(hm)
}

/// node:http style message for a client error (`err.message`).
pub fn node_error_message(e: &reqwest::Error, url: &url::Url) -> String {
    let mut src: Option<&(dyn std::error::Error + 'static)> = Some(e);
    while let Some(s) = src {
        if let Some(io) = s.downcast_ref::<std::io::Error>() {
            let addr = format!("{}:{}", url.host_str().unwrap_or("").trim_matches(['[', ']']), url.port_or_known_default().unwrap_or(0));
            return match io.kind() {
                std::io::ErrorKind::ConnectionRefused => format!("connect ECONNREFUSED {addr}"),
                std::io::ErrorKind::ConnectionReset => "read ECONNRESET".into(),
                std::io::ErrorKind::TimedOut => format!("connect ETIMEDOUT {addr}"),
                _ => io.to_string(),
            };
        }
        src = s.source();
    }
    if e.is_connect() {
        return format!("getaddrinfo ENOTFOUND {}", url.host_str().unwrap_or(""));
    }
    if e.is_body() || e.is_decode() {
        return "aborted".into();
    }
    "socket hang up".into()
}

struct ActiveJob {
    abort: watch::Sender<bool>,
    bytes: AtomicU64,
    /// Bumped on every journal write, upstream-header capture and at the end.
    events: watch::Sender<u64>,
}

impl ActiveJob {
    fn bump(&self) {
        self.events.send_modify(|v| *v = v.wrapping_add(1));
    }
}

pub struct ModelJobs {
    db: Mutex<Connection>,
    journal_dir: PathBuf,
    active: Mutex<HashMap<String, Arc<ActiveJob>>>,
}

#[derive(Clone)]
struct Row {
    id: String,
    chat_id: String,
    generation_id: Option<String>,
    adapter_kind: Option<String>,
    model: Option<String>,
    model_label: Option<String>,
    target_origin: Option<String>,
    kind: String,
    streaming: i64,
    input_tokens: Option<i64>,
    output_tokens: Option<i64>,
    max_context: Option<i64>,
    status: String,
    upstream_status: Option<i64>,
    content_type: Option<String>,
    error: Option<String>,
    created_at: i64,
    ended_at: Option<i64>,
    bytes: i64,
    claimed: i64,
}

fn read_row(r: &rusqlite::Row) -> rusqlite::Result<Row> {
    Ok(Row {
        id: r.get("id")?,
        chat_id: r.get("chat_id")?,
        generation_id: r.get("generation_id")?,
        adapter_kind: r.get("adapter_kind")?,
        model: r.get("model")?,
        model_label: r.get("model_label")?,
        target_origin: r.get("target_origin")?,
        kind: r.get("kind")?,
        streaming: r.get("streaming")?,
        input_tokens: r.get("input_tokens")?,
        output_tokens: r.get("output_tokens")?,
        max_context: r.get("max_context")?,
        status: r.get("status")?,
        upstream_status: r.get("upstream_status")?,
        content_type: r.get("content_type")?,
        error: r.get("error")?,
        created_at: r.get("created_at")?,
        ended_at: r.get("ended_at")?,
        bytes: r.get("bytes")?,
        claimed: r.get("claimed")?,
    })
}

fn row_json(r: &Row, active: Option<&Arc<ActiveJob>>) -> Value {
    let mut m = Map::new();
    let mut put = |k: &str, v: Value| {
        m.insert(k.into(), v);
    };
    let opt = |v: &Option<String>| v.clone().map(Value::String).unwrap_or(Value::Null);
    put("id", json!(r.id));
    put("chatId", json!(r.chat_id));
    put("generationId", opt(&r.generation_id));
    put("adapterKind", opt(&r.adapter_kind));
    if let Some(v) = &r.model {
        put("model", json!(v));
    }
    if let Some(v) = &r.model_label {
        put("modelLabel", json!(v));
    }
    if let Some(v) = &r.target_origin {
        put("targetOrigin", json!(v));
    }
    put("kind", json!(r.kind));
    put("streaming", json!(r.streaming != 0));
    put("status", json!(r.status));
    put("upstreamStatus", json!(r.upstream_status));
    put("contentType", opt(&r.content_type));
    if let Some(v) = &r.error {
        put("error", json!(v));
    }
    put("createdAt", json!(r.created_at));
    if let Some(v) = r.ended_at {
        put("endedAt", json!(v));
    }
    put("bytes", json!(active.map(|a| a.bytes.load(Ordering::SeqCst) as i64).unwrap_or(r.bytes)));
    for (k, v) in [("inputTokens", r.input_tokens), ("outputTokens", r.output_tokens), ("maxContext", r.max_context)] {
        if let Some(v) = v {
            put(k, json!(v));
        }
    }
    put("claimed", json!(r.claimed != 0));
    Value::Object(m)
}

/// Result of createJob: `Ok(jobId)` or `(status, body)`.
pub type CreateResult = Result<String, (u16, Value)>;

struct RunArgs {
    target: url::Url,
    headers: Vec<(String, String)>,
    body: Option<Bytes>,
    timeout_ms: u64,
}

static ACTIVE_JOBS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
static LAST_JOB_END_MS: std::sync::atomic::AtomicI64 = std::sync::atomic::AtomicI64::new(0);

/// True while any server-side LLM generation job is running or finished within `cooldown_ms`.
/// Used to keep heavy background work (scheduled auto-backup) away from generation peaks.
pub fn busy_or_recent(cooldown_ms: i64) -> bool {
    if ACTIVE_JOBS.load(Ordering::SeqCst) > 0 {
        return true;
    }
    let last = LAST_JOB_END_MS.load(Ordering::SeqCst);
    last > 0 && crate::auth::now_ms().saturating_sub(last) < cooldown_ms
}

impl ModelJobs {
    pub fn open(save_dir: &Path) -> rusqlite::Result<ModelJobs> {
        let journal_dir = save_dir.join("model-jobs");
        let _ = std::fs::create_dir_all(&journal_dir);
        let db = Connection::open(save_dir.join("model-jobs.db"))?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        db.pragma_update(None, "synchronous", "NORMAL")?;
        #[cfg(any(target_os = "android", target_os = "ios"))]
        let cache_kb: i64 = -1000;
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        let cache_kb: i64 = -2000;
        db.pragma_update(None, "cache_size", cache_kb)?;
        db.pragma_update(None, "journal_size_limit", 16 * 1024 * 1024i64)?;
        db.pragma_update(None, "busy_timeout", 5000)?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS model_jobs (
                id TEXT PRIMARY KEY,
                chat_id TEXT NOT NULL,
                generation_id TEXT,
                adapter_kind TEXT,
                model TEXT,
                model_label TEXT,
                target_origin TEXT,
                kind TEXT NOT NULL DEFAULT 'main',
                streaming INTEGER NOT NULL DEFAULT 0,
                input_tokens INTEGER,
                output_tokens INTEGER,
                max_context INTEGER,
                status TEXT NOT NULL,
                upstream_status INTEGER,
                content_type TEXT,
                error TEXT,
                created_at INTEGER NOT NULL,
                ended_at INTEGER,
                bytes INTEGER NOT NULL DEFAULT 0,
                claimed INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_model_jobs_chat ON model_jobs(chat_id, status);",
        )?;
        let user_ver: i64 = db.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap_or(0);
        if user_ver < 1 {
            for col in [
                "kind TEXT NOT NULL DEFAULT 'main'",
                "model TEXT",
                "target_origin TEXT",
                "model_label TEXT",
                "input_tokens INTEGER",
                "output_tokens INTEGER",
                "max_context INTEGER",
            ] {
                let _ = db.execute_batch(&format!("ALTER TABLE model_jobs ADD COLUMN {col}"));
            }
            let _ = db.pragma_update(None, "user_version", 1i64);
        }
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS pending_sends (
                chat_id TEXT PRIMARY KEY,
                generation_id TEXT,
                created_at INTEGER NOT NULL
            );",
        )?;
        let me = ModelJobs { db: Mutex::new(db), journal_dir, active: Mutex::new(HashMap::new()) };
        me.mark_running_failed("server restart")?;
        Ok(me)
    }

    pub fn journal_path(&self, id: &str) -> PathBuf {
        self.journal_dir.join(format!("{id}.journal"))
    }

    /// `PRAGMA shrink_memory`, skipped when the connection is busy.
    pub fn try_shrink_memory(&self) -> bool {
        match self.db.try_lock() {
            Ok(c) => c.execute_batch("PRAGMA shrink_memory").is_ok(),
            Err(_) => false,
        }
    }

    fn mark_running_failed(&self, reason: &str) -> rusqlite::Result<()> {
        self.db
            .lock_or_recover()
            .execute("UPDATE model_jobs SET status = 'failed', error = ?, ended_at = ? WHERE status = 'running'", params![reason, crate::auth::now_ms()])?;
        Ok(())
    }

    /// cleanupTerminalJobs (boot + every 10 min).
    pub fn cleanup_terminal(&self) -> rusqlite::Result<()> {
        let db = self.db.lock_or_recover();
        let now = crate::auth::now_ms();
        let mut ids: Vec<String> = db
            .prepare("SELECT id FROM model_jobs WHERE status IN ('done', 'failed', 'aborted') AND (claimed = 1 OR kind = 'aux') AND ended_at < ?")?
            .query_map([now - MAX_RETAINED_AGE_MS], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        let overflow: Vec<String> = db
            .prepare(
                "SELECT id FROM model_jobs WHERE status IN ('done', 'failed', 'aborted')
                 ORDER BY (CASE WHEN claimed = 0 AND kind = 'main' THEN 0 ELSE 1 END) ASC, ended_at DESC
                 LIMIT -1 OFFSET ?",
            )?
            .query_map([MAX_RETAINED_TERMINAL], |r| r.get(0))?
            .collect::<Result<_, _>>()?;
        ids.extend(overflow);
        ids.sort();
        ids.dedup();
        for id in &ids {
            db.execute("DELETE FROM model_jobs WHERE id = ?", [id])?;
            let _ = std::fs::remove_file(self.journal_path(id));
        }
        db.execute("DELETE FROM pending_sends WHERE created_at < ?", [now - PENDING_SEND_MAX_AGE_MS])?;
        Ok(())
    }

    fn get_row(&self, id: &str) -> rusqlite::Result<Option<Row>> {
        self.db.lock_or_recover().query_row("SELECT * FROM model_jobs WHERE id = ?", [id], read_row).optional()
    }

    fn active_job(&self, id: &str) -> Option<Arc<ActiveJob>> {
        self.active.lock_or_recover().get(id).cloned()
    }

    pub fn get_job(&self, id: &str) -> rusqlite::Result<Option<Value>> {
        Ok(self.get_row(id)?.map(|r| row_json(&r, self.active_job(id).as_ref())))
    }

    pub fn list_jobs(&self, active: bool) -> rusqlite::Result<Value> {
        let sql = if active {
            "SELECT * FROM model_jobs WHERE status = 'running' AND kind = 'main' ORDER BY created_at DESC"
        } else {
            "SELECT * FROM model_jobs WHERE status IN ('done', 'failed') AND claimed = 0 AND kind = 'main' ORDER BY created_at ASC"
        };
        let rows: Vec<Row> = self.db.lock_or_recover().prepare(sql)?.query_map([], read_row)?.collect::<Result<_, _>>()?;
        let act = self.active.lock_or_recover();
        Ok(Value::Array(rows.iter().map(|r| row_json(r, act.get(&r.id))).collect()))
    }

    /// createJob validation + insert + journal touch (blocking). Returns the
    /// job id and its run arguments.
    fn create_blocking(self: &Arc<Self>, b: &Map<String, Value>) -> Result<(String, Arc<ActiveJob>, RunArgs), (u16, Value)> {
        let err = |m: &str| (400u16, json!({"error": m}));
        let chat_id = match b.get("chatId") {
            Some(Value::String(s)) if !s.is_empty() => s.clone(),
            _ => return Err(err("chatId is required")),
        };
        let target_raw = match b.get("targetUrl") {
            Some(Value::String(s)) => s.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}').to_string(),
            _ => String::new(),
        };
        let target = match url::Url::parse(&target_raw) {
            Ok(u) if u.scheme() == "http" || u.scheme() == "https" => u,
            _ => return Err(err("Invalid target URL")),
        };
        let method = match b.get("method") {
            Some(Value::String(s)) => s.to_uppercase(),
            _ => "POST".into(),
        };
        if method != "POST" {
            return Err(err("Invalid method"));
        }
        let body = match b.get("body") {
            None | Some(Value::Null) => None,
            Some(Value::String(s)) => Some(Bytes::from(s.clone())),
            Some(_) => return Err(err("Body must be a string")),
        };
        let kind = if b.get("kind").and_then(Value::as_str) == Some("aux") { "aux" } else { "main" };
        let s = |k: &str| b.get(k).and_then(Value::as_str).map(str::to_string);
        let tok = |k: &str| finite_number(b.get(k)).map(|n| js_round(n).max(0.0) as i64);
        let id = uuid::Uuid::new_v4().to_string();
        {
            let db = self.db.lock_or_recover();
            if kind == "main" {
                let running: Option<(String, Option<String>)> = db
                    .query_row(
                        "SELECT id, generation_id FROM model_jobs WHERE chat_id = ? AND status = 'running' AND kind = 'main' LIMIT 1",
                        [&chat_id],
                        |r| Ok((r.get(0)?, r.get(1)?)),
                    )
                    .optional()
                    .map_err(|e| (500u16, json!({"error": e.to_string()})))?;
                if let Some((jid, gid)) = running {
                    return Err((409, json!({"error": "A job is already running for this chat", "jobId": jid, "generationId": gid})));
                }
            }
            let origin = format!("{}{}", target.origin().ascii_serialization(), target.path());
            db.execute(
                "INSERT INTO model_jobs (id, chat_id, generation_id, adapter_kind, model, model_label, target_origin, kind, streaming, input_tokens, output_tokens, max_context, status, created_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'running', ?)",
                params![
                    id,
                    chat_id,
                    s("generationId"),
                    s("adapterKind"),
                    s("model").map(|m| slice_utf16(&m, 128)),
                    s("modelLabel").map(|m| slice_utf16(&m, 128)),
                    origin,
                    kind,
                    truthy(b.get("streaming")) as i64,
                    tok("inputTokens"),
                    tok("outputTokens"),
                    tok("maxContext"),
                    crate::auth::now_ms()
                ],
            )
            .map_err(|e| (500u16, json!({"error": e.to_string()})))?;
            let (abort, _) = watch::channel(false);
            let (events, _) = watch::channel(0u64);
            let job = Arc::new(ActiveJob { abort, bytes: AtomicU64::new(0), events });
            self.active.lock_or_recover().insert(id.clone(), job.clone());
            ACTIVE_JOBS.fetch_add(1, Ordering::SeqCst);
            // Touch the journal so a reader attaching right after the POST finds it.
            let _ = std::fs::File::create(self.journal_path(&id));
            let args = RunArgs {
                target,
                headers: normalize_upstream_headers(b.get("headers")),
                body,
                timeout_ms: normalize_timeout(jscoerce::to_number(b.get("timeoutMs"))),
            };
            Ok((id, job, args))
        }
    }

    /// POST /api/model-jobs.
    pub async fn create(self: &Arc<Self>, body: Map<String, Value>) -> CreateResult {
        let me = self.clone();
        let (id, job, args) = tokio::task::spawn_blocking(move || me.create_blocking(&body))
            .await
            .map_err(|e| (500u16, json!({"error": e.to_string()})))??;
        let me = self.clone();
        let jid = id.clone();
        tokio::spawn(async move { me.run_job(jid, job, args).await });
        Ok(id)
    }

    async fn db_blocking<T: Send + 'static>(self: &Arc<Self>, f: impl FnOnce(&ModelJobs) -> T + Send + 'static) -> T {
        let me = self.clone();
        tokio::task::spawn_blocking(move || f(&me)).await.expect("model-jobs db task")
    }

    async fn run_job(self: Arc<Self>, id: String, job: Arc<ActiveJob>, args: RunArgs) {
        let path = self.journal_path(&id);
        // The journal is written from this task (tokio's file: each write a
        // short step on the blocking pool). A job lives as long as its
        // upstream — minutes, or until timeoutMs for one that never closes —
        // so it must hold no thread meanwhile: a pool thread per job left
        // eight jobs owning the whole pool (no storage, status or DELETE),
        // and a thread of its own per job would still grow without bound (0.8.3).
        let mut write_result: std::io::Result<()> = Ok(());
        let mut journal = match tokio::fs::OpenOptions::new().append(true).create(true).open(&path).await {
            Ok(f) => Some(f),
            Err(e) => {
                write_result = Err(e);
                None
            }
        };
        let mut abort_rx = job.abort.subscribe();
        let timeout = Duration::from_millis(args.timeout_ms);
        let timeout_msg = format!("Upstream request timed out after {}ms", args.timeout_ms);
        let url = args.target.clone();

        // Ok(()) = done, Err(None) = aborted, Err(Some(msg)) = failed
        let result: Result<(), Option<String>> = async {
            let headers = raw_header_map(&args.headers).map_err(Some)?;
            let mut rb = crate::proxy::raw_client().post(args.target.clone()).headers(headers);
            if let Some(b) = args.body {
                rb = rb.body(b);
            }
            let resp = tokio::select! {
                r = tokio::time::timeout(timeout, rb.send()) => match r {
                    Ok(Ok(r)) => r,
                    Ok(Err(e)) => return Err(Some(node_error_message(&e, &url))),
                    Err(_) => return Err(Some(timeout_msg.clone())),
                },
                _ = abort_rx.wait_for(|a| *a) => return Err(None),
            };
            let status = resp.status().as_u16() as i64;
            let ct = resp.headers().get("content-type").map(|v| v.as_bytes().iter().map(|&b| b as char).collect::<String>());
            let sse = ct.as_deref().map(|c| c.to_ascii_lowercase().contains("text/event-stream")).unwrap_or(false);
            {
                let id = id.clone();
                let _ = self
                    .db_blocking(move |m| {
                        m.db.lock_or_recover().execute("UPDATE model_jobs SET upstream_status = ?, content_type = ? WHERE id = ?", params![status, ct, id])
                    })
                    .await;
            }
            job.bump();
            let mut done_event = SseDoneEvent::default();
            let mut stream = resp.bytes_stream();
            loop {
                let next = tokio::select! {
                    n = tokio::time::timeout(timeout, stream.next()) => n,
                    _ = abort_rx.wait_for(|a| *a) => return Err(None),
                };
                match next {
                    Err(_) => return Err(Some(timeout_msg.clone())),
                    Ok(None) => return Ok(()),
                    Ok(Some(Err(e))) => return Err(Some(node_error_message(&e, &url))),
                    Ok(Some(Ok(chunk))) => {
                        if chunk.is_empty() {
                            continue;
                        }
                        let ended = sse && done_event.feed(&chunk);
                        let Some(f) = journal.as_mut() else { return Err(Some("journal write failed".into())) };
                        // A stalled disk must not outlive a DELETE.
                        let w = tokio::select! {
                            r = async { f.write_all(&chunk).await?; f.flush().await } => r,
                            _ = abort_rx.wait_for(|a| *a) => return Err(None),
                        };
                        if let Err(e) = w {
                            write_result = Err(e);
                            return Err(Some("journal write failed".into()));
                        }
                        job.bytes.fetch_add(chunk.len() as u64, Ordering::SeqCst);
                        job.bump();
                        // The `[DONE]` event ends an OpenAI-style stream: the
                        // page stops reading there, so the job is done even
                        // when the upstream keeps the connection open (0.8.3).
                        if ended {
                            return Ok(());
                        }
                    }
                }
            }
        }
        .await;
        // A DELETE can cancel a write after tokio's file took the chunk: its
        // write still runs on the pool. Wait for it here, so no byte lands in
        // the journal after the status row below (bounded: a stuck disk
        // must not keep the job's slot).
        if let Some(mut f) = journal.take() {
            let _ = tokio::time::timeout(Duration::from_secs(5), f.flush()).await;
        }
        let (status, message) = match (&result, &write_result) {
            (Err(None), _) => ("aborted", None),
            (_, Err(e)) => ("failed", Some(e.to_string())),
            (Ok(()), Ok(())) => ("done", None),
            (Err(Some(m)), _) => ("failed", Some(m.clone())),
        };
        let status = if *job.abort.borrow() && status != "done" { "aborted" } else { status };
        let message = if status == "failed" { message } else { None };
        let bytes = job.bytes.load(Ordering::SeqCst) as i64;
        let id2 = id.clone();
        let _ = self
            .db_blocking(move |m| {
                m.db.lock_or_recover().execute(
                    "UPDATE model_jobs SET status = ?, error = ?, ended_at = ?, bytes = ? WHERE id = ?",
                    params![status, message, crate::auth::now_ms(), bytes, id2],
                )
            })
            .await;
        if self.active.lock_or_recover().remove(&id).is_some() {
            LAST_JOB_END_MS.store(crate::auth::now_ms(), Ordering::SeqCst);
            let mut cur = ACTIVE_JOBS.load(Ordering::SeqCst);
            while cur > 0 {
                match ACTIVE_JOBS.compare_exchange(cur, cur - 1, Ordering::SeqCst, Ordering::SeqCst) {
                    Ok(_) => break,
                    Err(next) => cur = next,
                }
            }
        }
        job.bump();
    }

    pub fn claim_job(&self, id: &str) -> rusqlite::Result<(u16, Value)> {
        let Some(row) = self.get_row(id)? else { return Ok((404, json!({"error": "Job not found"}))) };
        if row.status == "running" {
            return Ok((409, json!({"error": "Job is still running"})));
        }
        self.db.lock_or_recover().execute("UPDATE model_jobs SET claimed = 1 WHERE id = ?", [id])?;
        Ok((200, json!({"success": true})))
    }

    pub fn delete_job(&self, id: &str) -> rusqlite::Result<(u16, Value)> {
        if self.get_row(id)?.is_none() {
            return Ok((404, json!({"error": "Job not found"})));
        }
        if let Some(a) = self.active_job(id) {
            let _ = a.abort.send(true);
            return Ok((200, json!({"success": true, "aborted": true})));
        }
        self.db.lock_or_recover().execute("DELETE FROM model_jobs WHERE id = ?", [id])?;
        let _ = std::fs::remove_file(self.journal_path(id));
        Ok((200, json!({"success": true, "deleted": true})))
    }

    pub fn register_pending(&self, b: &Value) -> rusqlite::Result<(u16, Value)> {
        let chat_id = match b.get("chatId") {
            Some(Value::String(s)) if !s.is_empty() => s.clone(),
            _ => return Ok((400, json!({"error": "chatId is required"}))),
        };
        let gid = b.get("generationId").and_then(Value::as_str).map(str::to_string);
        self.db.lock_or_recover().execute(
            "INSERT INTO pending_sends (chat_id, generation_id, created_at) VALUES (?, ?, ?)
             ON CONFLICT(chat_id) DO UPDATE SET generation_id = excluded.generation_id, created_at = excluded.created_at",
            params![chat_id, gid, crate::auth::now_ms()],
        )?;
        Ok((200, json!({"success": true})))
    }

    pub fn clear_pending(&self, chat_id: &str) -> rusqlite::Result<usize> {
        self.db.lock_or_recover().execute("DELETE FROM pending_sends WHERE chat_id = ?", [chat_id])
    }

    pub fn list_pending(&self) -> rusqlite::Result<Value> {
        let db = self.db.lock_or_recover();
        let mut st = db.prepare("SELECT chat_id, generation_id, created_at FROM pending_sends ORDER BY created_at ASC")?;
        let rows: Vec<Value> = st
            .query_map([], |r| {
                Ok(json!({"chatId": r.get::<_, String>(0)?, "generationId": r.get::<_, Option<String>>(1)?, "createdAt": r.get::<_, i64>(2)?}))
            })?
            .collect::<Result<_, _>>()?;
        Ok(Value::Array(rows))
    }

    /// GET /api/model-jobs/:id/stream — replay + live tail.
    pub async fn stream(self: &Arc<Self>, id: String) -> Resp {
        let me = self.clone();
        let id2 = id.clone();
        let Ok(Ok(Some(mut row))) = tokio::task::spawn_blocking(move || me.get_row(&id2)).await else {
            return express::json(404, &json!({"error": "Job not found"}));
        };
        // Wait for the upstream headers (or the end of the job) before ours.
        if let Some(job) = self.active_job(&id) {
            let mut ev = job.events.subscribe();
            while row.status == "running" && row.upstream_status.is_none() && self.active_job(&id).is_some() {
                let _ = tokio::time::timeout(Duration::from_millis(25), ev.changed()).await;
                let me = self.clone();
                let id2 = id.clone();
                match tokio::task::spawn_blocking(move || me.get_row(&id2)).await {
                    Ok(Ok(Some(r))) => row = r,
                    _ => break,
                }
            }
        }
        let ct = crate::proxy::express_set_content_type(row.content_type.as_deref().unwrap_or("application/octet-stream"));
        let mut resp = Response::new(self.tail_body(id.clone()));
        *resp.status_mut() = StatusCode::OK;
        let h = resp.headers_mut();
        let hv = |s: &str| HeaderValue::from_bytes(&s.chars().map(|c| c as u32 as u8).collect::<Vec<_>>()).unwrap_or(HeaderValue::from_static(""));
        h.insert("content-type", hv(&ct));
        h.insert("cache-control", HeaderValue::from_static("no-cache, no-transform"));
        h.insert("x-accel-buffering", HeaderValue::from_static("no"));
        h.insert("x-model-job-id", hv(&row.id));
        h.insert("x-model-job-status", hv(&row.status));
        if let Some(us) = row.upstream_status {
            h.insert("x-model-job-upstream-status", HeaderValue::from(us));
        }
        resp
    }

    fn tail_body(self: &Arc<Self>, id: String) -> Body {
        let me = self.clone();
        crate::proxy::async_stream_body(move |tx| async move {
            let path = me.journal_path(&id);
            let Ok(mut f) = tokio::fs::File::open(&path).await else { return };
            let job = me.active_job(&id);
            let mut ev = job.as_ref().map(|j| j.events.subscribe());
            drop(job);
            let mut saw_terminal = false;
            loop {
                use tokio::io::AsyncReadExt;
                let mut buf = vec![0u8; 64 * 1024];
                let n = match f.read(&mut buf).await {
                    Ok(n) => n,
                    Err(_) => return,
                };
                if n > 0 {
                    buf.truncate(n);
                    if tx.send(Ok(Bytes::from(buf))).await.is_err() {
                        return;
                    }
                    continue;
                }
                if saw_terminal {
                    return;
                }
                if me.active_job(&id).is_none() {
                    saw_terminal = true;
                    continue;
                }
                match ev.as_mut() {
                    Some(rx) => {
                        let _ = tokio::time::timeout(TAIL_FALLBACK, rx.changed()).await;
                    }
                    None => tokio::time::sleep(TAIL_FALLBACK).await,
                }
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upstream_headers() {
        let h = json!({"Authorization": "Bearer x", "Risu-Auth": "t", "Accept-Encoding": "gzip", "n": 5, "Host": "h"});
        let out = normalize_upstream_headers(Some(&h));
        assert_eq!(out, vec![("authorization".to_string(), "Bearer x".to_string()), ("accept-encoding".to_string(), "identity".to_string())]);
        assert_eq!(normalize_timeout(f64::NAN), 600_000);
        assert_eq!(normalize_timeout(5e9), 3_600_000);
        assert_eq!(normalize_timeout(0.5), 1);
    }

    #[test]
    fn sse_done_event() {
        // as src/ts/preset/adapter/sse.ts + openaiCompatible.ts read them
        let whole = |chunks: &[&str]| {
            let mut d = SseDoneEvent::default();
            chunks.iter().map(|c| d.feed(c.as_bytes())).collect::<Vec<_>>()
        };
        let one = |s: &str| whole(&[s])[0];
        assert_eq!(whole(&["data: {\"a\":1}\n\ndata: [DONE]\n\n"]), vec![true]);
        // across chunk borders, CRLF
        assert_eq!(whole(&["data: {\"a\":1}\r\n\r\nda", "ta: [DO", "NE]\r\n\r", "\n"]), vec![false, false, false, true]);
        assert!(one("data:[DONE]\n\n"));
        // bare CR line ends (an event ends at \r\r)
        assert!(one("data: {\"a\":1}\r\rdata: [DONE]\r\r"));
        assert_eq!(whole(&["data: [DONE]\r", "\r"]), vec![false, true]);
        // other fields and comments in the same event
        assert!(one(": keep-alive\nevent: end\nid: 7\ndata: [DONE]\n\n"));
        // the event is not complete yet: the page has not seen it either
        assert_eq!(whole(&["data: [DONE]\n", "data: [DONE]"]), vec![false, false]);
        // multi-line data: the page reads "x\n[DONE]" (or "[DONE]\nx"), not the end
        assert!(!one("data: x\ndata: [DONE]\n\n"));
        assert!(!one("data: [DONE]\ndata: x\n\n"));
        assert!(!one("data:\ndata: [DONE]\n\n"));
        // the page trims nothing but one space after "data:"
        assert!(!one("data: [DONE] \n\n"));
        assert!(!one("data: [DONE]\t\n\n"));
        assert!(!one("data:  [DONE]\n\n"));
        // not the data field / inside JSON / a comment
        assert!(!one("xdata: [DONE]\n\n"));
        assert!(!one(": data: [DONE]\n\n"));
        assert!(!one("data: {\"t\":\"data: [DONE]\"}\n\n"));
        assert!(!one("event: message_stop\ndata: {}\n\n"));
        // \n\r\n is not a border for the page: still one open event
        assert!(!one("data: [DONE]\n\r\n"));
        // a long event resets at its border; the next one is still found
        let long = format!("data: {}\n\ndata: [DONE]\n\n", "x".repeat(1000));
        assert!(one(&long));
        let long_then = [format!("data: {}", "y".repeat(600)), "\n\n".into(), "data: [DONE]\n\n".into()];
        let refs: Vec<&str> = long_then.iter().map(String::as_str).collect();
        assert_eq!(whole(&refs), vec![false, false, true]);
        // an over-long event whose data is [DONE] (long id line) is let through: the old behaviour
        assert!(!one(&format!("id: {}\ndata: [DONE]\n\n", "z".repeat(400))));
    }
}
