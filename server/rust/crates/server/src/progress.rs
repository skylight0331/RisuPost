//! In-memory progress registry for long-running server jobs (backup import,
//! backup self-test, cleanup) — `server/node/progress.cjs`. Polled through
//! `GET /api/progress`. Nothing is persisted: a restart forgets every job.
//!
//! **Public API (확정, PORTING.md 0절 "progress API")** — used by the backup
//! (3), maintenance (5) and sync (6) groups:
//!
//! ```ignore
//! let job = crate::progress::start("orphan-purge", Some(&client_id), 0.0, "scan");
//! job.phase("delete", 0.0, Some(n as f64));   // switch phase, reset done
//! job.update(Some(i as f64), None, None);      // absolute progress
//! job.finish("done");                          // or job.fail("message")
//! ```
//! Like Node, the registry is process-wide (one per process, not per data
//! folder) and a job handle stays valid after the job was pruned or replaced.

use crate::value::Value;
use std::sync::{Arc, LazyLock, Mutex};

pub const FINISHED_TTL_MS: i64 = 10 * 60 * 1000;
pub const MAX_JOBS: usize = 50;

#[derive(Clone, Debug, PartialEq)]
pub enum JobState {
    Running,
    Done,
    Error,
}

impl JobState {
    pub fn as_str(&self) -> &'static str {
        match self {
            JobState::Running => "running",
            JobState::Done => "done",
            JobState::Error => "error",
        }
    }
}

#[derive(Clone, Debug)]
struct JobData {
    id: String,
    kind: String,
    done: f64,
    total: f64,
    phase: String,
    state: JobState,
    error: Option<String>,
    started_at: i64,
    updated_at: i64,
}

/// What `GET /api/progress` reports for one job.
#[derive(Clone, Debug)]
pub struct Snapshot {
    pub id: String,
    pub kind: String,
    pub done: f64,
    pub total: f64,
    /// `null` when the total is unknown and the job has not finished.
    pub percent: Option<f64>,
    pub phase: String,
    pub state: JobState,
    pub error: Option<String>,
    pub started_at: i64,
    pub updated_at: i64,
}

impl Snapshot {
    /// JSON shape of progress.cjs `snapshot(job)` (JS number formatting).
    pub fn to_value(&self) -> Value {
        crate::jsobj! {
            "id" => self.id.as_str(),
            "kind" => self.kind.as_str(),
            "done" => self.done,
            "total" => self.total,
            "percent" => self.percent.map(Value::Num).unwrap_or(Value::Null),
            "phase" => self.phase.as_str(),
            "state" => self.state.as_str(),
            "error" => self.error.as_deref().map(Value::str).unwrap_or(Value::Null),
            "startedAt" => self.started_at as f64,
            "updatedAt" => self.updated_at as f64,
        }
    }
}

fn snapshot(j: &JobData) -> Snapshot {
    let percent = if j.total > 0.0 {
        Some(((j.done / j.total) * 1000.0).floor() / 10.0).map(|p| p.clamp(0.0, 100.0)).filter(|p| !p.is_nan())
    } else if j.state == JobState::Done {
        Some(100.0)
    } else {
        None
    };
    Snapshot {
        id: j.id.clone(),
        kind: j.kind.clone(),
        done: j.done,
        total: j.total,
        percent,
        phase: j.phase.clone(),
        state: j.state.clone(),
        error: j.error.clone(),
        started_at: j.started_at,
        updated_at: j.updated_at,
    }
}

type Slot = Arc<Mutex<JobData>>;

/// Insertion-ordered like the JS `Map` (re-setting an id keeps its position).
struct Registry {
    jobs: Vec<(String, Slot)>,
    seq: u64,
}

static REG: LazyLock<Mutex<Registry>> = LazyLock::new(|| Mutex::new(Registry { jobs: Vec::new(), seq: 0 }));

fn now_ms() -> i64 {
    crate::auth::now_ms()
}

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// `/^[\w.:-]{1,80}$/`
pub fn is_safe_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 80 && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'.' | b':' | b'-'))
}

fn prune(reg: &mut Registry) {
    let now = now_ms();
    reg.jobs.retain(|(_, s)| {
        let j = lock(s);
        !(j.state != JobState::Running && now - j.updated_at > FINISHED_TTL_MS)
    });
    if reg.jobs.len() > MAX_JOBS {
        let mut by_age: Vec<(i64, String)> = reg.jobs.iter().map(|(id, s)| (lock(s).updated_at, id.clone())).collect();
        by_age.sort_by_key(|(t, _)| *t); // stable, like Array.prototype.sort
        let drop: Vec<String> = by_age.into_iter().take(reg.jobs.len() - MAX_JOBS).map(|(_, id)| id).collect();
        reg.jobs.retain(|(id, _)| !drop.contains(id));
    }
}

/// Handle returned by [`start`]; cheap to clone, `Send + Sync`.
#[derive(Clone)]
pub struct Job {
    id: String,
    slot: Slot,
}

impl Job {
    pub fn id(&self) -> &str {
        &self.id
    }
    /// Set absolute progress; every argument is optional (`None` or a
    /// non-finite number leaves that field alone, like Node).
    pub fn update(&self, done: Option<f64>, total: Option<f64>, phase: Option<&str>) {
        let mut j = lock(&self.slot);
        if let Some(d) = done.filter(|d| d.is_finite()) {
            j.done = d;
        }
        if let Some(t) = total.filter(|t| t.is_finite()) {
            j.total = t;
        }
        if let Some(p) = phase {
            j.phase = p.to_string();
        }
        j.updated_at = now_ms();
    }
    /// Switch phase, resetting `done` (and `total` when given).
    pub fn phase(&self, name: &str, done: f64, total: Option<f64>) {
        let mut j = lock(&self.slot);
        j.phase = name.to_string();
        j.done = done;
        if let Some(t) = total.filter(|t| t.is_finite()) {
            j.total = t;
        }
        j.updated_at = now_ms();
    }
    /// Mark done (`done = total` when a total is known).
    pub fn finish(&self, phase: &str) {
        let mut j = lock(&self.slot);
        j.state = JobState::Done;
        j.phase = phase.to_string();
        if j.total > 0.0 {
            j.done = j.total;
        }
        j.updated_at = now_ms();
    }
    /// Mark failed (Node: `String(error?.message || error || 'failed')`).
    pub fn fail(&self, error: &str) {
        let mut j = lock(&self.slot);
        j.state = JobState::Error;
        j.error = Some(if error.is_empty() { "failed".to_string() } else { error.to_string() });
        j.updated_at = now_ms();
    }
    pub fn snapshot(&self) -> Snapshot {
        snapshot(&lock(&self.slot))
    }
}

/// Start (or restart) a job. A safe client-supplied `id` is used as is so
/// the client can poll before its long request returns; otherwise
/// `<kind>-<ms base36>-<seq base36>`.
pub fn start(kind: &str, id: Option<&str>, total: f64, phase: &str) -> Job {
    let mut reg = lock(&REG);
    prune(&mut reg);
    let job_id = match id.filter(|i| is_safe_id(i)) {
        Some(i) => i.to_string(),
        None => {
            reg.seq += 1;
            format!("{kind}-{}-{}", base36(now_ms() as u64), base36(reg.seq))
        }
    };
    let now = now_ms();
    let data = JobData {
        id: job_id.clone(),
        kind: kind.to_string(),
        done: 0.0,
        total: if total.is_finite() { total } else { 0.0 },
        phase: phase.to_string(),
        state: JobState::Running,
        error: None,
        started_at: now,
        updated_at: now,
    };
    let slot = Arc::new(Mutex::new(data));
    match reg.jobs.iter_mut().find(|(k, _)| *k == job_id) {
        Some((_, s)) => *s = slot.clone(),
        None => reg.jobs.push((job_id.clone(), slot.clone())),
    }
    Job { id: job_id, slot }
}

pub fn get(id: &str) -> Option<Snapshot> {
    let reg = lock(&REG);
    reg.jobs.iter().find(|(k, _)| k == id).map(|(_, s)| snapshot(&lock(s)))
}

/// All jobs (optionally of one kind), oldest registration first.
pub fn list(kind: Option<&str>) -> Vec<Snapshot> {
    let mut reg = lock(&REG);
    prune(&mut reg);
    reg.jobs
        .iter()
        .map(|(_, s)| snapshot(&lock(s)))
        .filter(|j| kind.map(|k| k.is_empty() || j.kind == k).unwrap_or(true))
        .collect()
}

fn base36(mut n: u64) -> String {
    if n == 0 {
        return "0".into();
    }
    let mut out = Vec::new();
    while n > 0 {
        let d = (n % 36) as u8;
        out.push(if d < 10 { b'0' + d } else { b'a' + d - 10 });
        n /= 36;
    }
    out.reverse();
    String::from_utf8(out).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn lifecycle() {
        let j = start("t-kind-a", Some("t-job-1"), 10.0, "scan");
        assert_eq!(j.id(), "t-job-1");
        j.update(Some(3.0), None, None);
        let s = get("t-job-1").unwrap();
        assert_eq!(s.percent, Some(30.0));
        assert_eq!(s.phase, "scan");
        j.phase("delete", 0.0, Some(3.0));
        j.update(Some(1.0), None, None);
        assert_eq!(get("t-job-1").unwrap().percent, Some(33.3));
        j.finish("done");
        let s = get("t-job-1").unwrap();
        assert_eq!((s.state, s.done, s.percent), (JobState::Done, 3.0, Some(100.0)));
        let k = start("t-kind-a", Some("bad id!"), 0.0, "");
        assert!(k.id().starts_with("t-kind-a-"));
        assert_eq!(get(k.id()).unwrap().percent, None);
        k.fail("");
        assert_eq!(get(k.id()).unwrap().error.as_deref(), Some("failed"));
        assert!(list(Some("t-kind-a")).len() >= 2);
        assert_eq!(base36(35), "z");
        assert_eq!(base36(36), "10");
    }
}
