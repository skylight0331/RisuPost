//! RisuAI account import (risu-account-import.cjs): reads a risuai.xyz
//! account (database, assets, cold storage) into a staging folder, then
//! applies it through the backup import engine. The account server address
//! is `POCKETRISU_RISU_ACCOUNT_URL` (default https://sv.risuai.xyz).

use crate::lock::LockExt;
use crate::jsjson;
use crate::risusave::{self, DecodeOptions};
use crate::value::Value;
use bytes::Bytes;
use sha2::{Digest, Sha256};
use std::collections::{HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

pub const DEFAULT_URL: &str = "https://sv.risuai.xyz";
const COLD_HEADER: &str = "\u{EF01}COLDSTORAGE\u{EF01}";
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);
const MAX_LISTED_MISSING: usize = 200;
const DISK_RESERVE: u64 = 256 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct AccErr {
    pub message: String,
    pub code: &'static str,
    pub status: u16,
}
fn acc(message: impl Into<String>, code: &'static str, status: u16) -> AccErr {
    AccErr { message: message.into(), code, status }
}
fn login_expired() -> AccErr {
    acc("The RisuAI account rejected the login. Log in again to continue.", "ACCOUNT_LOGIN_EXPIRED", 409)
}
fn unexpected(label: &str, status: u16) -> AccErr {
    acc(format!("RisuAI account returned HTTP {status} ({label})"), "ACCOUNT_REQUEST_FAILED", 424)
}

fn safe_name(s: &str) -> bool {
    let b = s.as_bytes();
    !b.is_empty() && b.len() <= 200 && b[0].is_ascii_alphanumeric() && b.iter().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'.' | b'_' | b'-'))
}
fn hashed_asset(name: &str) -> Option<&str> {
    let (h, ext) = name.split_once('.')?;
    (h.len() == 64 && h.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) && !ext.is_empty() && ext.bytes().all(|b| b.is_ascii_alphanumeric())).then_some(h)
}
fn token_ok(t: &str) -> bool {
    (8..=4096).contains(&t.len()) && t.bytes().all(|b| (0x21..=0x7e).contains(&b))
}

/// Abort signal shared with background work.
#[derive(Default)]
pub struct Abort {
    flag: AtomicBool,
    notify: tokio::sync::Notify,
}
impl Abort {
    fn abort(&self) {
        self.flag.store(true, Ordering::SeqCst);
        self.notify.notify_waiters();
    }
    fn aborted(&self) -> bool {
        self.flag.load(Ordering::SeqCst)
    }
    async fn sleep(&self, d: Duration) -> Result<(), AccErr> {
        if self.aborted() {
            return Err(acc("cancelled", "ABORTED", 409));
        }
        let n = self.notify.notified();
        tokio::select! {
            _ = tokio::time::sleep(d) => Ok(()),
            _ = n => Err(acc("cancelled", "ABORTED", 409)),
        }
    }
}

// ── key listing (same fields as upstream) ────────────────────────────────

fn add_character_assets(c: &Value, add: &mut dyn FnMut(&Value)) {
    if !c.is_obj() {
        return;
    }
    add(c.get("image"));
    for e in c.get("emotionImages").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(e.at(1));
    }
    if c.get("type").as_str() == Some("group") {
        return;
    }
    for a in c.get("additionalAssets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(a.at(1));
    }
    if let Some(f) = c.get("vits").get("files").as_obj() {
        for v in f.values() {
            add(v);
        }
    }
    for a in c.get("ccAssets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(a.get("uri"));
    }
}

pub fn list_asset_keys(db: &Value) -> Vec<String> {
    let mut keys: Vec<String> = Vec::new();
    let mut add = |v: &Value| {
        if let Some(s) = v.as_str().filter(|s| s.starts_with("assets/")) {
            if !keys.iter().any(|k| k == s) {
                keys.push(s.to_string());
            }
        }
    };
    add(db.get("customBackground"));
    add(db.get("userIcon"));
    for c in db.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add_character_assets(c, &mut add);
    }
    for m in db.get("modules").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        for a in m.get("assets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
            add(a.at(1));
        }
        add(m.get("icon"));
    }
    for p in db.get("personas").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(p.get("icon"));
        let em = p.get("embeddedModule");
        for a in em.get("assets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
            add(a.at(1));
        }
        add(em.get("icon"));
    }
    for it in db.get("characterOrder").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if it.is_obj() {
            add(it.get("imgFile"));
        }
    }
    keys
}

pub fn list_plugin_cold_keys(db: &Value) -> Vec<String> {
    let mut out = Vec::new();
    let ps = db.get("pluginCustomStorage");
    if let Some(m) = ps.get("_coldplugin").as_obj() {
        for v in m.values() {
            if let Some(s) = v.as_str().filter(|s| !s.is_empty()) {
                out.push(s.to_string());
            }
        }
    }
    if let Some(p) = ps.get("_coldpluginIndex").as_str().filter(|s| !s.is_empty()) {
        out.push(p.to_string());
    }
    out
}

pub fn list_cold_keys(db: &Value) -> Vec<String> {
    let mut keys: Vec<String> = Vec::new();
    let mut add = |s: &str| {
        if !s.is_empty() && !keys.iter().any(|k| k == s) {
            keys.push(s.to_string());
        }
    };
    for c in db.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        if !c.truthy() {
            continue;
        }
        if c.get("coldstorage").truthy() {
            if let Some(s) = c.get("coldstorage").as_str() {
                add(s);
            }
            for id in c.get("coldStoragedChats").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                if let Some(s) = id.as_str() {
                    add(s);
                }
            }
        }
        for ch in c.get("chats").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
            if let Some(d) = ch.get("message").at(0).get("data").as_str() {
                if let Some(id) = d.strip_prefix(COLD_HEADER) {
                    add(id);
                }
            }
        }
    }
    for id in list_plugin_cold_keys(db) {
        add(&id);
    }
    keys
}

fn is_valid_cold_item(item: &Option<Value>, plugin: bool) -> bool {
    let Some(item) = item else { return false };
    if plugin {
        return true;
    }
    item.is_arr() || (item.is_obj() && (item.has("character") || item.has("message")))
}

fn plugin_index_cold_keys(item: &Value) -> Vec<String> {
    if item.get("type").as_str() != Some("risu-plugin-storage-index") {
        return Vec::new();
    }
    item.get("entries").as_arr().map(|a| a.iter().filter_map(|e| e.get("l").as_str().filter(|s| !s.is_empty()).map(str::to_string)).collect()).unwrap_or_default()
}

/// Cold items arrive gzipped; plain JSON is accepted too.
pub fn parse_cold_item(b: &[u8]) -> Option<Value> {
    if let Ok(t) = risusave::gunzip(b) {
        if let Ok(v) = jsjson::parse(&t) {
            return Some(v);
        }
    }
    jsjson::parse(b).ok()
}

// ── state ────────────────────────────────────────────────────────────────

struct Job {
    account_id: String,
    assets: Vec<String>,
    cold: Vec<String>,
    plugin_cold: HashSet<String>,
    summary: Value,
    phase: Option<&'static str>,
    steps: Option<Steps>,
    missing: Vec<Value>,
    abort: Option<Arc<Abort>>,
}

#[derive(Clone, Default)]
struct Step {
    done: u64,
    total: u64,
    bytes: u64,
}
#[derive(Clone, Default)]
struct Steps {
    cold: Step,
    assets: Step,
    apply: Option<(u64, u64)>,
}

#[derive(Clone)]
struct Started {
    account_id: String,
    started_at: f64,
    summary: Value,
    files: Value,
}

struct Preparing {
    abort: Arc<Abort>,
    progress: Value,
}

#[derive(Default)]
struct Inner {
    state: &'static str,
    token: Option<String>,
    job: Option<Job>,
    preparing: Option<Preparing>,
    prep_gen: u64,
    job_gen: u64,
    cancelling: bool,
    last_error: Option<Value>,
    last_result: Option<Value>,
    started: Option<Started>,
}

/// How the import applies: the backup import engine (set by the server).
pub type ApplyFn = Arc<dyn Fn(Vec<(String, PathBuf)>, PathBuf, u64, Arc<dyn Fn(u64) + Send + Sync>) -> futures_util::future::BoxFuture<'static, Result<Value, AccErr>> + Send + Sync>;

pub struct AccountImport {
    base_url: String,
    origin: String,
    staging: PathBuf,
    gap: Duration,
    retry_delays: Vec<u64>,
    max_retry_after_ms: u64,
    client: reqwest::Client,
    st: Mutex<Inner>,
    gate: tokio::sync::Mutex<Instant>,
    apply: Mutex<Option<ApplyFn>>,
    disk_dir: PathBuf,
    blocking: Arc<AtomicBool>,
}

struct Resp {
    status: u16,
    retry_after: Option<String>,
    body: Bytes,
    unreadable: bool,
}

fn now_ms() -> f64 {
    crate::auth::now_ms() as f64
}

impl AccountImport {
    /// `blocking` mirrors isBlocking() (an import is started) for
    /// checkActiveSession; it is updated whenever that changes.
    pub fn new(base_url: Option<String>, gap_ms: Option<u64>, staging: PathBuf, disk_dir: PathBuf, blocking: Arc<AtomicBool>) -> Arc<AccountImport> {
        let base = base_url.filter(|s| !s.is_empty()).unwrap_or_else(|| DEFAULT_URL.to_string());
        let origin = url::Url::parse(&base).map(|u| u.origin().ascii_serialization()).unwrap_or_else(|_| base.clone());
        let mut inner = Inner { state: "idle", ..Default::default() };
        let meta = std::fs::read(staging.join("meta.json")).ok().and_then(|b| jsjson::parse(&b).ok());
        if let Some(m) = meta {
            if m.get("startedAt").truthy() {
                inner.started = Some(Started {
                    account_id: jsjson::to_js_string(m.get("accountId")),
                    started_at: m.get("startedAt").as_f64().unwrap_or(0.0),
                    summary: if m.get("summary").is_undefined() { Value::Null } else { m.get("summary").clone() },
                    files: if m.get("files").is_undefined() { Value::Null } else { m.get("files").clone() },
                });
                inner.state = "needs-login";
                inner.last_error = Some(crate::jsobj! {"message" => "The server restarted during the import. Log in again to continue.", "code" => "ACCOUNT_IMPORT_INTERRUPTED"});
            } else {
                let _ = std::fs::remove_dir_all(&staging);
            }
        }
        Arc::new(AccountImport {
            base_url: base,
            origin,
            staging,
            gap: Duration::from_millis(gap_ms.unwrap_or(1000)),
            retry_delays: vec![2000, 5000, 15000],
            max_retry_after_ms: 60_000,
            client: reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(REQUEST_TIMEOUT).build().expect("http client"),
            st: Mutex::new(inner),
            gate: tokio::sync::Mutex::new(Instant::now()),
            apply: Mutex::new(None),
            disk_dir,
            blocking,
        })
        .pipe(|a| {
            a.sync_blocking(&a.lock());
            a
        })
    }

    pub fn set_apply(&self, f: ApplyFn) {
        *self.apply.lock_or_recover() = Some(f);
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.st.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn is_blocking(&self) -> bool {
        self.lock().started.is_some()
    }

    fn sync_blocking(&self, s: &Inner) {
        self.blocking.store(s.started.is_some(), Ordering::SeqCst);
    }

    fn assets_dir(&self) -> PathBuf {
        self.staging.join("assets")
    }
    fn cold_dir(&self) -> PathBuf {
        self.staging.join("cold")
    }
    fn db_path(&self) -> PathBuf {
        self.staging.join("database.risudat")
    }
    fn meta_path(&self) -> PathBuf {
        self.staging.join("meta.json")
    }

    pub fn config(&self) -> Value {
        crate::jsobj! {"loginUrl" => format!("{}/hub/login", self.base_url), "loginOrigin" => self.origin.as_str()}
    }

    fn redact(&self, m: &str) -> String {
        match &self.lock().token {
            Some(t) if !t.is_empty() => m.replace(t.as_str(), "<token>"),
            _ => m.to_string(),
        }
    }

    fn error_info(&self, e: &AccErr) -> Value {
        crate::jsobj! {"message" => self.redact(&e.message), "code" => if e.code.is_empty() || e.code == "ABORTED" { Value::Null } else { Value::from(e.code) }}
    }

    fn estimate(&self, requests: u64) -> f64 {
        ((requests as f64) * (self.gap.as_millis() as f64 + 700.0) / 1000.0).ceil()
    }

    fn count_staged(&self) -> u64 {
        let mut n = 0;
        for d in [self.assets_dir(), self.cold_dir()] {
            if let Ok(rd) = std::fs::read_dir(d) {
                n += rd.flatten().filter(|e| !e.file_name().to_string_lossy().ends_with(".tmp")).count() as u64;
            }
        }
        n
    }

    pub fn status(&self) -> Value {
        let staged_files = { self.count_staged() };
        let s = self.lock();
        let job = s.job.as_ref();
        let steps = job.and_then(|j| j.steps.clone());
        let step_v = |x: &Step| crate::jsobj! {"done" => x.done as f64, "total" => x.total as f64, "bytes" => x.bytes as f64};
        let remaining = match (&steps, s.state) {
            (Some(st), "downloading") => Value::Num(self.estimate(st.cold.total - st.cold.done.min(st.cold.total) + st.assets.total - st.assets.done.min(st.assets.total))),
            _ => Value::Null,
        };
        let missing: Vec<Value> = job.map(|j| j.missing.iter().take(MAX_LISTED_MISSING).cloned().collect()).unwrap_or_default();
        crate::jsobj! {
            "state" => s.state,
            "blocking" => s.started.is_some(),
            "error" => s.last_error.clone().unwrap_or(Value::Null),
            "accountId" => job.map(|j| Value::from(j.account_id.as_str())).or_else(|| s.started.as_ref().map(|x| Value::from(x.account_id.as_str()))).unwrap_or(Value::Null),
            "summary" => job.map(|j| j.summary.clone()).or_else(|| s.started.as_ref().map(|x| x.summary.clone())).unwrap_or(Value::Null),
            "progress" => s.preparing.as_ref().map(|p| p.progress.clone()).unwrap_or(Value::Null),
            "phase" => job.and_then(|j| j.phase).map(Value::from).unwrap_or(Value::Null),
            "steps" => steps.as_ref().map(|st| crate::jsobj!{"cold" => step_v(&st.cold), "assets" => step_v(&st.assets),
                "apply" => st.apply.map(|(d, t)| crate::jsobj!{"done" => d as f64, "total" => t as f64}).unwrap_or(Value::Null)}).unwrap_or(Value::Null),
            "remainingSeconds" => remaining,
            "missingCount" => job.map(|j| j.missing.len()).unwrap_or(0) as f64,
            "missing" => missing,
            "result" => s.last_result.clone().unwrap_or(Value::Null),
            "staged" => if s.started.is_some() && job.is_none() { crate::jsobj!{"files" => staged_files as f64, "total" => s.started.as_ref().unwrap().files.clone()} } else { Value::Null }
        }
    }

    // ── requests ──

    async fn request(&self, path: &str, headers: &[(&str, String)], abort: &Abort) -> Result<Resp, String> {
        let mut gate = self.gate.lock().await;
        let wait = gate.saturating_duration_since(Instant::now());
        if !wait.is_zero() {
            abort.sleep(wait).await.map_err(|e| e.message)?;
        }
        let token = self.lock().token.clone().unwrap_or_default();
        let mut rb = self.client.get(format!("{}{}", self.base_url, path)).header("x-risu-auth", token);
        for (k, v) in headers {
            rb = rb.header(*k, v.as_str());
        }
        let r = async {
            let resp = rb.send().await.map_err(|e| e.to_string())?;
            let status = resp.status().as_u16();
            let ra = resp.headers().get("retry-after").and_then(|v| v.to_str().ok()).map(str::to_string);
            let body = resp.bytes().await.map_err(|e| e.to_string())?;
            Ok::<_, String>(Resp { status, retry_after: ra, body, unreadable: false })
        };
        let n = abort.notify.notified();
        let out = tokio::select! {
            r = r => r,
            _ = n => Err("cancelled".to_string()),
        };
        *gate = Instant::now() + self.gap;
        if abort.aborted() {
            return Err("cancelled".into());
        }
        out
    }

    async fn read_key(&self, key: &str, abort: &Abort) -> Result<Resp, String> {
        let suffix = if key.contains("database") { format!("|{}", uuid::Uuid::new_v4()) } else { String::new() };
        let path = format!("/api/account/read/{}{suffix}", hex::encode(key.as_bytes()));
        self.request(&path, &[("x-risu-key", key.to_string()), ("x-risu-save-date", "0".into())], abort).await
    }

    async fn read_cold(&self, id: &str, abort: &Abort) -> Result<Resp, String> {
        self.request("/hub/account/coldstorage", &[("x-risu-key", id.to_string())], abort).await
    }

    fn parse_retry_after(v: &Option<String>) -> Option<u64> {
        let v = v.as_deref()?.trim();
        if v.is_empty() {
            return None;
        }
        if let Ok(s) = v.parse::<f64>() {
            if s.is_finite() && s >= 0.0 {
                return Some((s * 1000.0) as u64);
            }
        }
        let at = httpdate::parse_http_date(v).ok()?;
        Some(at.duration_since(std::time::SystemTime::now()).map(|d| d.as_millis() as u64).unwrap_or(0))
    }

    /// withRetry: network errors, 5xx, 429 and failing content checks retry.
    async fn with_retry<'a>(&self, label: &str, cold: Option<&str>, key: Option<&str>, abort: &Abort, check: Option<&(dyn Fn(&Resp) -> bool + Send + Sync + 'a)>) -> Result<Resp, AccErr> {
        let mut attempt = 0usize;
        loop {
            let r = match (cold, key) {
                (Some(id), _) => self.read_cold(id, abort).await,
                (_, Some(k)) => self.read_key(k, abort).await,
                _ => unreachable!(),
            };
            if abort.aborted() {
                return Err(acc("cancelled", "ABORTED", 409));
            }
            let (resp, failure) = match r {
                Ok(x) => (Some(x), None),
                Err(e) => (None, Some(e)),
            };
            let bad = resp.as_ref().map(|x| x.status == 200 && check.map(|c| !c(x)).unwrap_or(false)).unwrap_or(false);
            let retryable = failure.is_some() || bad || resp.as_ref().map(|x| x.status == 429 || x.status >= 500).unwrap_or(false);
            if !retryable {
                return Ok(resp.unwrap());
            }
            if attempt >= self.retry_delays.len() {
                if bad {
                    let mut r = resp.unwrap();
                    r.unreadable = true;
                    return Ok(r);
                }
                let reason = failure.map(|f| self.redact(&f)).unwrap_or_else(|| format!("HTTP {}", resp.as_ref().unwrap().status));
                return Err(acc(format!("RisuAI account request failed ({label}): {reason}"), "ACCOUNT_REQUEST_FAILED", 424));
            }
            let mut delay = self.retry_delays[attempt];
            if let Some(ra) = resp.as_ref().and_then(|x| Self::parse_retry_after(&x.retry_after)) {
                if ra > self.max_retry_after_ms {
                    return Err(acc(format!("RisuAI asked to wait {} min before more requests", (ra as f64 / 60000.0).ceil()), "ACCOUNT_RATE_LIMITED", 424));
                }
                delay = delay.max(ra);
            }
            log::warn!("[AccountImport] {label}: retrying in {delay}ms");
            abort.sleep(Duration::from_millis(delay)).await?;
            attempt += 1;
        }
    }

    fn ensure_disk(&self, bytes: u64) -> Result<(), AccErr> {
        if let Some(free) = crate::backup::disk_free(&self.disk_dir) {
            if free < bytes + DISK_RESERVE {
                return Err(acc("Not enough free disk space to keep downloading", "ACCOUNT_DISK_FULL", 507));
            }
        }
        Ok(())
    }

    fn write_atomic(path: &Path, data: &[u8]) -> std::io::Result<()> {
        let tmp = PathBuf::from(format!("{}.{}.tmp", path.to_string_lossy(), std::process::id()));
        std::fs::write(&tmp, data)?;
        std::fs::rename(&tmp, path)
    }

    fn write_started_meta(&self, s: &Started) {
        let v = crate::jsobj! {"preparedAt" => now_ms(), "accountId" => s.account_id.as_str(), "startedAt" => s.started_at, "summary" => s.summary.clone(), "files" => s.files.clone()};
        let _ = Self::write_atomic(&self.meta_path(), &jsjson::to_vec(&v));
    }

    // ── prepare ──

    fn assert_not_busy(s: &Inner) -> Result<(), AccErr> {
        if s.cancelling || matches!(s.state, "preparing" | "downloading" | "applying") {
            let what = if s.cancelling { "cancelling" } else { s.state };
            return Err(acc(format!("An account import is {what}"), "ACCOUNT_IMPORT_BUSY", 409));
        }
        Ok(())
    }

    /// Validates the token and starts reading the account in the background.
    pub fn prepare(self: &Arc<Self>, token: &Value, id: &Value) -> Result<(), AccErr> {
        let (abort, generation) = {
            let mut s = self.lock();
            Self::assert_not_busy(&s)?;
            if s.started.is_some() && s.state != "needs-login" {
                return Err(acc(format!("Cannot log in again while {}", s.state), "ACCOUNT_IMPORT_STATE", 409));
            }
            let Some(t) = token.as_str().filter(|t| token_ok(t)) else {
                return Err(acc("Invalid RisuAI login token", "ACCOUNT_TOKEN_INVALID", 400));
            };
            let abort = Arc::new(Abort::default());
            s.prep_gen += 1;
            s.preparing = Some(Preparing { abort: abort.clone(), progress: crate::jsobj! {"phase" => "database", "done" => 0.0, "total" => Value::Null, "bytes" => 0.0} });
            s.job = None;
            s.state = "preparing";
            s.last_error = None;
            s.last_result = None;
            s.token = Some(t.to_string());
            (abort, s.prep_gen)
        };
        let me = self.clone();
        let id = id.as_str().map(str::to_string);
        tokio::spawn(async move {
            if let Err(e) = me.run_prepare(id, abort.clone(), generation).await {
                let info = me.error_info(&e);
                let mut s = me.lock();
                if s.prep_gen == generation && s.preparing.is_some() {
                    s.last_error = Some(info);
                    s.preparing = None;
                    s.token = None;
                    s.state = if s.started.is_some() { "needs-login" } else { "idle" };
                }
            }
        });
        Ok(())
    }

    async fn run_prepare(self: &Arc<Self>, id: Option<String>, abort: Arc<Abort>, generation: u64) -> Result<(), AccErr> {
        let dbr = self.with_retry("database", None, Some("database/database.bin"), &abort, None).await?;
        match dbr.status {
            403 => return Err(acc("The RisuAI account rejected the login.", "ACCOUNT_LOGIN_FAILED", 400)),
            204 => return Err(acc("This RisuAI account has no saved data. Turn on \"Save data in account\" in RisuAI first.", "ACCOUNT_NO_DATA", 400)),
            200 => {}
            s => return Err(unexpected("database", s)),
        }
        let started = self.lock().started.clone();
        let (db, account_id, unresolved, damaged) = match &started {
            Some(st) => self.read_approved_database(id, dbr.body, st, &abort).await?,
            None => self.read_account_database(id, dbr.body, abort.clone(), generation).await?,
        };
        let mut assets = Vec::new();
        let mut skipped = Vec::new();
        for k in list_asset_keys(&db) {
            if safe_name(&k["assets/".len()..]) {
                assets.push(k)
            } else {
                skipped.push(k)
            }
        }
        let mut cold = Vec::new();
        for k in list_cold_keys(&db) {
            if safe_name(&k) {
                cold.push(k)
            } else {
                skipped.push(k)
            }
        }
        if started.is_none() {
            let meta = std::fs::read(self.meta_path()).ok().and_then(|b| jsjson::parse(&b).ok());
            if meta.map(|m| jsjson::to_js_string(m.get("accountId"))) != Some(account_id.clone()) {
                let _ = std::fs::remove_dir_all(&self.staging);
            }
        }
        std::fs::create_dir_all(self.assets_dir()).map_err(|e| acc(e.to_string(), "ACCOUNT_IO", 500))?;
        std::fs::create_dir_all(self.cold_dir()).map_err(|e| acc(e.to_string(), "ACCOUNT_IO", 500))?;
        if started.is_none() {
            let mut enc = risusave::MAGIC.to_vec();
            enc[10] = 8;
            enc.extend_from_slice(&risusave::gzip(&risusave::pack(&db)));
            self.ensure_disk(enc.len() as u64)?;
            Self::write_atomic(&self.db_path(), &enc).map_err(|e| acc(e.to_string(), "ACCOUNT_IO", 500))?;
        }
        let assets_staged = assets.iter().filter(|k| self.assets_dir().join(&k["assets/".len()..]).exists()).count();
        let cold_staged = cold.iter().filter(|k| self.cold_dir().join(k).exists()).count();
        let requests = (assets.len() - assets_staged + cold.len() - cold_staged) as u64;
        let chats: usize = db.get("characters").as_arr().map(|a| a.iter().map(|c| c.get("chats").as_arr().map(|x| x.len()).unwrap_or(0)).sum()).unwrap_or(0);
        let summary = crate::jsobj! {
            "accountId" => account_id.as_str(), "characters" => db.get("characters").as_arr().map(|a| a.len()).unwrap_or(0) as f64,
            "chats" => chats as f64, "assets" => assets.len() as f64, "assetsStaged" => assets_staged as f64,
            "cold" => cold.len() as f64, "coldStaged" => cold_staged as f64, "skipped" => skipped.len() as f64,
            "unresolvedRemotes" => unresolved as f64, "damaged" => damaged.len() as f64,
            "damagedNames" => damaged.iter().take(20).map(|s| Value::from(s.as_str())).collect::<Vec<_>>(),
            "estimatedSeconds" => self.estimate(requests)
        };
        let mut meta = crate::jsobj! {"accountId" => account_id.as_str(), "preparedAt" => now_ms()};
        if let Some(st) = &started {
            meta.set("startedAt", Value::Num(st.started_at));
            meta.set("summary", summary.clone());
            meta.set("files", st.files.clone());
        }
        Self::write_atomic(&self.meta_path(), &jsjson::to_vec(&meta)).map_err(|e| acc(e.to_string(), "ACCOUNT_IO", 500))?;
        if abort.aborted() {
            return Err(acc("cancelled", "ABORTED", 409));
        }
        let resume = {
            let mut s = self.lock();
            if s.prep_gen != generation {
                return Ok(());
            }
            if let Some(st) = s.started.as_mut() {
                st.summary = summary.clone();
            }
            s.job = Some(Job {
                account_id: account_id.clone(),
                assets,
                cold,
                plugin_cold: list_plugin_cold_keys(&db).into_iter().collect(),
                summary,
                phase: None,
                steps: None,
                missing: Vec::new(),
                abort: None,
            });
            s.preparing = None;
            s.state = "ready";
            s.started.is_some()
        };
        log::info!("[AccountImport] Prepared");
        if resume {
            let _ = self.start_download();
        }
        Ok(())
    }

    async fn read_account_database(self: &Arc<Self>, id: Option<String>, body: Bytes, abort: Arc<Abort>, generation: u64) -> Result<(Value, String, usize, Vec<String>), AccErr> {
        let me = self.clone();
        let handle = tokio::runtime::Handle::current();
        let r = tokio::task::spawn_blocking(move || {
            let unresolved = std::sync::atomic::AtomicUsize::new(0);
            let failure: Mutex<Option<AccErr>> = Mutex::new(None);
            let resolved: Mutex<HashSet<String>> = Mutex::new(HashSet::new());
            let damaged: Mutex<Vec<String>> = Mutex::new(Vec::new());
            let resolver = |name: &str, ty: i32| -> Option<Bytes> {
                if failure.lock_or_recover().is_some() {
                    return None;
                }
                if !safe_name(name) || !(ty == 2 || ty == 7) || !resolved.lock_or_recover().insert(name.to_string()) {
                    unresolved.fetch_add(1, Ordering::SeqCst);
                    return None;
                }
                let key = format!("remotes/{name}.local.bin");
                let r = handle.block_on(me.with_retry(&format!("remote {name}"), None, Some(&key), &abort, None));
                match r {
                    Ok(resp) => {
                        {
                            let mut s = me.lock();
                            if s.prep_gen == generation {
                                if let Some(p) = s.preparing.as_mut() {
                                    let done = p.progress.get("done").as_f64().unwrap_or(0.0) + 1.0;
                                    let bytes = p.progress.get("bytes").as_f64().unwrap_or(0.0) + resp.body.len() as f64;
                                    p.progress = crate::jsobj! {"phase" => "remotes", "done" => done, "total" => Value::Null, "bytes" => bytes};
                                }
                            }
                        }
                        match resp.status {
                            403 => {
                                *failure.lock_or_recover() = Some(login_expired());
                                None
                            }
                            204 => {
                                unresolved.fetch_add(1, Ordering::SeqCst);
                                None
                            }
                            200 => Some(resp.body),
                            s => {
                                *failure.lock_or_recover() = Some(unexpected(&format!("remote {name}"), s));
                                None
                            }
                        }
                    }
                    Err(e) => {
                        *failure.lock_or_recover() = Some(e);
                        None
                    }
                }
            };
            let on_err = |name: &str, ty: i32| {
                if failure.lock_or_recover().is_none() {
                    damaged.lock_or_recover().push(if name.is_empty() { format!("#{ty}") } else { name.to_string() });
                }
            };
            let db = risusave::decode(&body, &DecodeOptions { normalize: false, exact: false, resolve_remote: Some(&resolver), on_block_error: Some(&on_err) });
            if let Some(f) = failure.lock_or_recover().take() {
                return Err(f);
            }
            let db = db.ok().filter(|d| d.is_obj() && d.get("characters").is_arr()).ok_or_else(|| acc("The RisuAI account database could not be read.", "ACCOUNT_DB_UNREADABLE", 422))?;
            Ok((db, unresolved.load(Ordering::SeqCst), crate::lock::into_inner_or_recover(damaged)))
        })
        .await
        .map_err(|e| acc(e.to_string(), "ACCOUNT_IO", 500))?;
        let (mut db, unresolved, damaged) = r?;
        if self.lock().preparing.as_ref().map(|p| p.abort.aborted()).unwrap_or(true) {
            return Err(acc("cancelled", "ABORTED", 409));
        }
        let account_id: String = match id.filter(|s| !s.is_empty()) {
            Some(i) => i,
            None => {
                let a = db.get("account").get("id");
                if a.truthy() {
                    jsjson::to_js_string(a)
                } else {
                    String::new()
                }
            }
        }
        .encode_utf16()
        .take(100)
        .collect::<Vec<u16>>()
        .pipe(|u| String::from_utf16_lossy(&u));
        db.delete("account");
        Ok((db, account_id, unresolved, damaged))
    }

    async fn read_approved_database(&self, id: Option<String>, body: Bytes, st: &Started, abort: &Abort) -> Result<(Value, String, usize, Vec<String>), AccErr> {
        let account_id = match id.filter(|s| !s.is_empty()) {
            Some(i) => i,
            None => {
                let none = |_: &str, _: i32| -> Option<Bytes> { None };
                let quiet = |_: &str, _: i32| {};
                let d = risusave::decode(&body, &DecodeOptions { normalize: false, exact: false, resolve_remote: Some(&none), on_block_error: Some(&quiet) }).unwrap_or_default();
                let a = d.get("account").get("id");
                if a.is_nullish() {
                    String::new()
                } else {
                    jsjson::to_js_string(a)
                }
            }
        };
        let account_id: String = String::from_utf16_lossy(&account_id.encode_utf16().take(100).collect::<Vec<u16>>());
        if account_id != st.account_id {
            return Err(acc("This is not the account the import started with", "ACCOUNT_MISMATCH", 409));
        }
        let db = std::fs::read(self.db_path()).ok().and_then(|b| risusave::decode(&Bytes::from(b), &DecodeOptions::default()).ok());
        if abort.aborted() {
            return Err(acc("cancelled", "ABORTED", 409));
        }
        let db = db.filter(|d| d.is_obj() && d.get("characters").is_arr()).ok_or_else(|| acc("The downloaded account data cannot be read. Cancel the import and start again.", "ACCOUNT_STAGED_UNREADABLE", 409))?;
        let sm = &st.summary;
        let damaged = sm.get("damagedNames").as_arr().map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()).unwrap_or_default();
        Ok((db, account_id, sm.get("unresolvedRemotes").as_f64().unwrap_or(0.0) as usize, damaged))
    }

    // ── download ──

    pub fn start_download(self: &Arc<Self>) -> Result<Value, AccErr> {
        let (abort, generation) = {
            let mut s = self.lock();
            if s.job.is_none() || !matches!(s.state, "ready" | "paused") {
                return Err(acc(format!("Cannot start downloading while {}", s.state), "ACCOUNT_IMPORT_STATE", 409));
            }
            if s.token.is_none() {
                return Err(login_expired());
            }
            if s.started.is_none() {
                let j = s.job.as_ref().unwrap();
                let st = Started { account_id: j.account_id.clone(), started_at: now_ms(), summary: j.summary.clone(), files: Value::Num((j.cold.len() + j.assets.len()) as f64) };
                self.write_started_meta(&st);
                s.started = Some(st);
                self.sync_blocking(&s);
                log::info!("[AccountImport] Started; PocketRisu is blocked until the import ends");
            }
            s.state = "downloading";
            s.last_error = None;
            s.job_gen += 1;
            let g = s.job_gen;
            let j = s.job.as_mut().unwrap();
            j.missing.clear();
            j.steps = Some(Steps { cold: Step { done: 0, total: j.cold.len() as u64, bytes: 0 }, assets: Step { done: 0, total: j.assets.len() as u64, bytes: 0 }, apply: None });
            let a = Arc::new(Abort::default());
            j.abort = Some(a.clone());
            (a, g)
        };
        let me = self.clone();
        tokio::spawn(async move {
            let r = async {
                me.download_cold(&abort, generation).await?;
                {
                    let mut s = me.lock();
                    if s.job_gen == generation {
                        let files = s.job.as_ref().map(|j| (j.cold.len() + j.assets.len()) as f64).unwrap_or(0.0);
                        if let Some(st) = s.started.as_mut() {
                            st.files = Value::Num(files);
                            let st = st.clone();
                            drop(s);
                            me.write_started_meta(&st);
                        }
                    }
                }
                me.download_assets(&abort, generation).await
            }
            .await;
            let apply_now = {
                let mut s = me.lock();
                if s.job_gen != generation || abort.aborted() {
                    return;
                }
                match r {
                    Err(e) => {
                        s.last_error = Some(crate::jsobj! {"message" => me.redact_locked(&s, &e.message), "code" => e.code});
                        if e.code == "ACCOUNT_LOGIN_EXPIRED" {
                            s.token = None;
                            s.state = "needs-login";
                        } else {
                            s.state = "paused";
                        }
                        log::warn!("[AccountImport] Download stopped ({})", s.state);
                        false
                    }
                    Ok(()) => {
                        s.state = "downloaded";
                        s.job.as_ref().map(|j| j.missing.is_empty()).unwrap_or(false) && me.apply.lock_or_recover().is_some()
                    }
                }
            };
            if apply_now {
                let _ = me.start_apply();
            }
        });
        Ok(crate::jsobj! {"ok" => true})
    }

    fn redact_locked(&self, s: &Inner, m: &str) -> String {
        match &s.token {
            Some(t) if !t.is_empty() => m.replace(t.as_str(), "<token>"),
            _ => m.to_string(),
        }
    }

    fn with_job<T>(&self, generation: u64, f: impl FnOnce(&mut Job) -> T) -> Option<T> {
        let mut s = self.lock();
        if s.job_gen != generation {
            return None;
        }
        s.job.as_mut().map(f)
    }

    async fn download_cold(&self, abort: &Abort, generation: u64) -> Result<(), AccErr> {
        let Some((mut queue, plugin)) = self.with_job(generation, |j| {
            j.phase = Some("cold");
            let mut q: Vec<String> = j.cold.clone();
            q.sort_by_key(|id| !j.plugin_cold.contains(id));
            (q.into_iter().collect::<VecDeque<String>>(), j.plugin_cold.clone())
        }) else {
            return Ok(());
        };
        let mut plugin = plugin;
        let mut seen: HashSet<String> = queue.iter().cloned().collect();
        while let Some(id) = queue.pop_front() {
            if abort.aborted() {
                return Err(acc("cancelled", "ABORTED", 409));
            }
            let is_plugin = plugin.contains(&id);
            let path = self.cold_dir().join(&id);
            let mut item = std::fs::read(&path).ok().and_then(|b| parse_cold_item(&b));
            if !is_valid_cold_item(&item, is_plugin) {
                item = None;
                let _ = std::fs::remove_file(&path);
                let parsed: Mutex<Option<Value>> = Mutex::new(None);
                let check = |r: &Resp| {
                    let v = parse_cold_item(&r.body);
                    let ok = is_valid_cold_item(&v, is_plugin);
                    *parsed.lock_or_recover() = v;
                    ok
                };
                let resp = self.with_retry(&format!("cold {id}"), Some(&id), None, abort, Some(&check)).await?;
                match resp.status {
                    403 => return Err(login_expired()),
                    404 => {
                        self.with_job(generation, |j| j.missing.push(crate::jsobj! {"kind" => "cold", "key" => id.as_str(), "status" => 404.0, "reason" => "not-found"}));
                    }
                    200 if resp.unreadable => {
                        self.with_job(generation, |j| j.missing.push(crate::jsobj! {"kind" => "cold", "key" => id.as_str(), "status" => 200.0, "reason" => "unreadable"}));
                    }
                    200 => {
                        self.ensure_disk(resp.body.len() as u64)?;
                        Self::write_atomic(&path, &resp.body).map_err(|e| acc(e.to_string(), "ACCOUNT_IO", 500))?;
                        item = crate::lock::into_inner_or_recover(parsed);
                        let n = resp.body.len() as u64;
                        self.with_job(generation, |j| {
                            if let Some(s) = j.steps.as_mut() {
                                s.cold.bytes += n;
                            }
                        });
                    }
                    s => return Err(unexpected(&format!("cold {id}"), s)),
                }
            }
            if let Some(it) = &item {
                let refs: Vec<String> = plugin_index_cold_keys(it).into_iter().filter(|r| safe_name(r)).collect();
                let mut new_assets: Vec<String> = Vec::new();
                if it.is_obj() && it.get("character").truthy() {
                    add_character_assets(it.get("character"), &mut |v: &Value| {
                        if let Some(s) = v.as_str().filter(|s| s.starts_with("assets/") && safe_name(&s["assets/".len()..])) {
                            new_assets.push(s.to_string());
                        }
                    });
                }
                for r in &refs {
                    plugin.insert(r.clone());
                }
                let mut pushed = Vec::new();
                for r in refs {
                    if seen.insert(r.clone()) {
                        queue.push_back(r.clone());
                        pushed.push(r);
                    }
                }
                let pl = plugin.clone();
                self.with_job(generation, |j| {
                    j.plugin_cold = pl;
                    j.cold.extend(pushed);
                    for a in new_assets {
                        if !j.assets.contains(&a) {
                            j.assets.push(a);
                        }
                    }
                });
            }
            let qlen = queue.len() as u64;
            self.with_job(generation, |j| {
                let n = j.assets.len() as u64;
                if let Some(s) = j.steps.as_mut() {
                    s.cold.done += 1;
                    s.cold.total = s.cold.done + qlen;
                    s.assets.total = n;
                }
            });
        }
        Ok(())
    }

    async fn download_assets(&self, abort: &Abort, generation: u64) -> Result<(), AccErr> {
        let Some(keys) = self.with_job(generation, |j| {
            j.phase = Some("assets");
            if let Some(s) = j.steps.as_mut() {
                s.assets = Step { done: 0, total: j.assets.len() as u64, bytes: 0 };
            }
            j.assets.clone()
        }) else {
            return Ok(());
        };
        for key in keys {
            if abort.aborted() {
                return Err(acc("cancelled", "ABORTED", 409));
            }
            let name = key["assets/".len()..].to_string();
            let path = self.assets_dir().join(&name);
            let hash = hashed_asset(&name).map(str::to_string);
            let staged_ok = hash.as_ref().map(|h| std::fs::read(&path).map(|b| hex::encode(Sha256::digest(&b)) == *h).unwrap_or(false)).unwrap_or(false);
            if !staged_ok {
                let _ = std::fs::remove_file(&path);
                let check = |r: &Resp| hash.as_ref().map(|h| hex::encode(Sha256::digest(&r.body)) == *h).unwrap_or(true);
                let resp = self.with_retry(&format!("asset {name}"), None, Some(&key), abort, Some(&check)).await?;
                match resp.status {
                    403 => return Err(login_expired()),
                    204 => {
                        self.with_job(generation, |j| j.missing.push(crate::jsobj! {"kind" => "asset", "key" => key.as_str(), "status" => 204.0, "reason" => "not-found"}));
                    }
                    200 if resp.unreadable => {
                        self.with_job(generation, |j| j.missing.push(crate::jsobj! {"kind" => "asset", "key" => key.as_str(), "status" => 200.0, "reason" => "unreadable"}));
                    }
                    200 => {
                        self.ensure_disk(resp.body.len() as u64)?;
                        Self::write_atomic(&path, &resp.body).map_err(|e| acc(e.to_string(), "ACCOUNT_IO", 500))?;
                        let n = resp.body.len() as u64;
                        self.with_job(generation, |j| {
                            if let Some(s) = j.steps.as_mut() {
                                s.assets.bytes += n;
                            }
                        });
                    }
                    s => return Err(unexpected(&format!("asset {name}"), s)),
                }
            }
            self.with_job(generation, |j| {
                if let Some(s) = j.steps.as_mut() {
                    s.assets.done += 1;
                }
            });
        }
        Ok(())
    }

    // ── apply / cancel ──

    pub fn start_apply(self: &Arc<Self>) -> Result<Value, AccErr> {
        let apply = self.apply.lock_or_recover().clone();
        let (entries, generation) = {
            let mut s = self.lock();
            if s.job.is_none() || s.state != "downloaded" {
                return Err(acc(format!("Nothing downloaded to apply ({})", s.state), "ACCOUNT_IMPORT_STATE", 409));
            }
            if apply.is_none() {
                return Err(acc("Applying is not available", "ACCOUNT_IMPORT_STATE", 409));
            }
            s.state = "applying";
            s.last_error = None;
            let g = s.job_gen;
            let j = s.job.as_mut().unwrap();
            j.phase = Some("apply");
            let missing: HashSet<String> = j.missing.iter().map(|m| format!("{}:{}", m.get("kind").as_str().unwrap_or(""), m.get("key").as_str().unwrap_or(""))).collect();
            let mut entries: Vec<(String, PathBuf)> = Vec::new();
            for k in &j.assets {
                if !missing.contains(&format!("asset:{k}")) {
                    entries.push((k["assets/".len()..].to_string(), self.assets_dir().join(&k["assets/".len()..])));
                }
            }
            for id in &j.cold {
                if !missing.contains(&format!("cold:{id}")) {
                    entries.push((format!("coldstorage/{id}"), self.cold_dir().join(id)));
                }
            }
            (entries, g)
        };
        let me = self.clone();
        tokio::spawn(async move {
            let size = |p: &Path| std::fs::metadata(p).map(|m| m.len()).unwrap_or(0);
            let total = size(&me.db_path()) + entries.iter().map(|(_, p)| size(p)).sum::<u64>();
            me.with_job(generation, |j| {
                if let Some(s) = j.steps.as_mut() {
                    s.apply = Some((0, total));
                }
            });
            let me2 = me.clone();
            let progress: Arc<dyn Fn(u64) + Send + Sync> = Arc::new(move |done| {
                me2.with_job(generation, |j| {
                    if let Some(s) = j.steps.as_mut() {
                        s.apply = Some((done, total));
                    }
                });
            });
            let r = (apply.unwrap())(entries, me.db_path(), total, progress).await;
            match r {
                Err(e) => {
                    let mut s = me.lock();
                    s.state = "downloaded";
                    let info = crate::jsobj! {"message" => me.redact_locked(&s, &e.message), "code" => if e.code.is_empty() { Value::Null } else { Value::from(e.code) }};
                    s.last_error = Some(info);
                    log::warn!("[AccountImport] Apply failed: {}", e.message);
                }
                Ok(mut result) => {
                    {
                        let mut s = me.lock();
                        let missing = s.job.as_ref().map(|j| j.missing.len()).unwrap_or(0);
                        result.set("missing", Value::Num(missing as f64));
                        s.last_result = Some(result);
                        s.token = None;
                        s.job = None;
                        s.started = None;
                        me.sync_blocking(&s);
                    }
                    let _ = std::fs::remove_file(me.meta_path());
                    log::info!("[AccountImport] Applied");
                    let _ = tokio::fs::remove_dir_all(&me.staging).await;
                    me.lock().state = "idle";
                }
            }
        });
        Ok(crate::jsobj! {"ok" => true})
    }

    pub async fn cancel(&self) -> Result<(), AccErr> {
        let (prep, job_abort) = {
            let mut s = self.lock();
            if s.state == "applying" || s.cancelling {
                let what = if s.cancelling { "cancelling" } else { s.state };
                return Err(acc(format!("Cannot cancel while {what}"), "ACCOUNT_IMPORT_BUSY", 409));
            }
            let _ = std::fs::remove_file(self.meta_path());
            s.started = None;
            self.sync_blocking(&s);
            let prep = s.preparing.take().map(|p| p.abort);
            let ja = s.job.take().and_then(|j| j.abort);
            s.prep_gen += 1;
            s.job_gen += 1;
            s.token = None;
            s.state = "idle";
            s.last_error = None;
            s.last_result = None;
            s.cancelling = true;
            (prep, ja)
        };
        if let Some(a) = prep {
            a.abort();
        }
        if let Some(a) = job_abort {
            a.abort();
        }
        // let in-flight requests notice the abort before the files go
        let _ = self.gate.lock().await;
        let _ = tokio::fs::remove_dir_all(&self.staging).await;
        self.lock().cancelling = false;
        Ok(())
    }
}

trait Pipe: Sized {
    fn pipe<T>(self, f: impl FnOnce(Self) -> T) -> T {
        f(self)
    }
}
impl<T> Pipe for T {}
