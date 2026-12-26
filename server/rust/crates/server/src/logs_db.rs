//! `save/logs.db` — system log (logs.cjs): client entries from `/api/logs`
//! and server-side `logger.*` records. Same schema, pragmas, masking,
//! truncation and rotation (keep 5000 rows, checked every 100 inserts).
//!
//! Other groups get the per-data-folder instance with [`LogsDb::for_save_dir`]
//! and call [`LogsDb::server`] where Node calls `logger.error/warn/info`.

use crate::lock::LockExt;
use crate::jscoerce::{self, slice_utf16, truncate_bytes_lossy};
use regex::Regex;
use rusqlite::{params_from_iter, Connection};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, Weak};

const MAX_ROWS: i64 = 5000;
const MAX_DESCRIPTION_BYTES: usize = 10 * 1024;
pub const MAX_BATCH_SIZE: usize = 1000;
const ROTATE_EVERY_N_ROWS: u32 = 100;
const BACKGROUND_SOURCES: [&str; 4] = ["console", "uncaught", "promise", "express"];

/// logs.cjs MASK_PATTERNS, same order. JS `$1` → regex `${1}`.
static MASKS: LazyLock<Vec<(Regex, &'static str)>> = LazyLock::new(|| {
    [
        (r"eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", "[REDACTED_JWT]"),
        (r#"(?i)"((?:x-)?api[-_]?key)"\s*:\s*"[^"]*""#, r#""${1}":"[REDACTED_API_KEY]""#),
        (r#"(?i)"authorization"\s*:\s*"[^"]*""#, r#""authorization":"[REDACTED_TOKEN]""#),
        (r"(?i)Bearer\s+[A-Za-z0-9_.\-+/=]{10,}", "Bearer [REDACTED_TOKEN]"),
        (r"(?i)(Authorization\s*[:=]\s*)[^\s,;)}{]+", "${1}[REDACTED_TOKEN]"),
        (r#"(?i)((?:x-)?api[-_]?key\s*[:=]\s*)['"]?[^'"\s,;)}{]+"#, "${1}[REDACTED_API_KEY]"),
        (r#"(?i)"(x-goog-api-key|x-goog-iam-authorization-token)"\s*:\s*"[^"]*""#, r#""${1}":"[REDACTED_API_KEY]""#),
        (r#"(?i)"(x-amz-security-token|x-amz-credential|x-amz-signature)"\s*:\s*"[^"]*""#, r#""${1}":"[REDACTED_TOKEN]""#),
        (r#"(?i)"(cookie|set-cookie)"\s*:\s*"[^"]*""#, r#""${1}":"[REDACTED_COOKIE]""#),
        (
            r#"(?i)"([a-z0-9_-]*(?:secret|password|passwd|private[-_]?key|access[-_]?token|refresh[-_]?token|auth[-_]?key|session[-_]?key))"\s*:\s*"[^"]*""#,
            r#""${1}":"[REDACTED]""#,
        ),
        (r"ya29\.[A-Za-z0-9_\-]{20,}", "[REDACTED_TOKEN]"),
        (r"-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----", "[REDACTED_PRIVATE_KEY]"),
        (r"sk-ant-[A-Za-z0-9_\-]{20,}", "[REDACTED_API_KEY]"),
        (r"AIza[0-9A-Za-z_\-]{35}", "[REDACTED_API_KEY]"),
        (r"sk-[A-Za-z0-9_\-]{20,}", "[REDACTED_API_KEY]"),
    ]
    .into_iter()
    .map(|(re, rep)| (Regex::new(re).expect("mask regex"), rep))
    .collect()
});

/// logs.cjs `maskSensitive`.
pub fn mask_sensitive(s: &str) -> String {
    let mut out = s.to_string();
    for (re, rep) in MASKS.iter() {
        if re.is_match(&out) {
            out = re.replace_all(&out, *rep).into_owned();
        }
    }
    out
}

fn truncate(s: String, max: usize) -> String {
    if s.len() <= max {
        return s;
    }
    truncate_bytes_lossy(&s, max) + "...[truncated]"
}

/// `Node · <platform>` (logs.cjs serverPlatform — no hostname).
pub fn server_platform() -> String {
    let p = match std::env::consts::OS {
        "macos" => "macOS",
        "linux" => "Linux",
        "windows" => "Windows",
        "android" => "Android",
        "freebsd" => "FreeBSD",
        "openbsd" => "OpenBSD",
        o => o,
    };
    format!("Node · {p}")
}

/// One entry as logs.cjs `insertEntry` receives it.
#[derive(Default, Clone)]
pub struct Entry {
    pub timestamp: Option<f64>,
    pub level: Option<String>,
    pub origin_server: bool,
    pub message: String,
    pub description: Option<String>,
    pub source: Option<String>,
    pub count: Option<f64>,
    pub platform: Option<String>,
    pub client_id: Option<String>,
    pub user_agent: Option<String>,
}

pub struct LogsDb {
    conn: Mutex<Connection>,
    inserted_since_rotate: Mutex<u32>,
}

static REGISTRY: LazyLock<Mutex<HashMap<PathBuf, Weak<LogsDb>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

impl LogsDb {
    pub fn open(save_dir: &Path) -> rusqlite::Result<LogsDb> {
        let _ = std::fs::create_dir_all(save_dir);
        let conn = Connection::open(save_dir.join("logs.db"))?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        #[cfg(any(target_os = "android", target_os = "ios"))]
        let cache_kb: i64 = -1000;
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        let cache_kb: i64 = -2000;
        conn.pragma_update(None, "cache_size", cache_kb)?;
        conn.pragma_update(None, "journal_size_limit", 16 * 1024 * 1024i64)?;
        conn.pragma_update(None, "busy_timeout", 5000)?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp INTEGER NOT NULL,
                level TEXT NOT NULL,
                origin TEXT NOT NULL,
                message TEXT NOT NULL,
                description TEXT,
                source TEXT,
                count INTEGER NOT NULL DEFAULT 1,
                platform TEXT,
                client_id TEXT,
                user_agent TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON logs(timestamp DESC);
            CREATE INDEX IF NOT EXISTS idx_logs_level ON logs(level);",
        )?;
        let user_ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap_or(0);
        if user_ver < 1 {
            let platform = server_platform();
            if conn.execute(
                "UPDATE logs SET platform = ?1 WHERE platform LIKE 'Node · %' AND platform != ?1",
                [&platform],
            ).is_ok() {
                let _ = conn.pragma_update(None, "user_version", 1i64);
            }
        }
        Ok(LogsDb { conn: Mutex::new(conn), inserted_since_rotate: Mutex::new(0) })
    }

    /// The process-wide instance for a data folder (opened on first use).
    pub fn for_save_dir(save_dir: &Path) -> rusqlite::Result<Arc<LogsDb>> {
        let mut reg = REGISTRY.lock_or_recover();
        let key = save_dir.to_path_buf();
        if let Some(db) = reg.get(&key).and_then(Weak::upgrade) {
            return Ok(db);
        }
        let db = Arc::new(LogsDb::open(save_dir)?);
        reg.insert(key, Arc::downgrade(&db));
        Ok(db)
    }

    /// The already open logs.db of `save_dir`, if any (does not open one).
    pub fn existing(save_dir: &Path) -> Option<Arc<LogsDb>> {
        REGISTRY.lock().ok()?.get(save_dir).and_then(Weak::upgrade)
    }

    /// `PRAGMA shrink_memory`, skipped when the connection is busy.
    pub fn try_shrink_memory(&self) -> bool {
        match self.conn.try_lock() {
            Ok(c) => c.execute_batch("PRAGMA shrink_memory").is_ok(),
            Err(_) => false,
        }
    }

    fn insert_all(&self, entries: &[Entry]) -> rusqlite::Result<()> {
        let mut conn = self.conn.lock_or_recover();
        let tx = conn.transaction()?;
        {
            let mut st = tx.prepare_cached(
                "INSERT INTO logs (timestamp, level, origin, message, description, source, count, platform, client_id, user_agent)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )?;
            for e in entries {
                let ts = e.timestamp.unwrap_or_else(|| crate::auth::now_ms() as f64);
                let level = match e.level.as_deref() {
                    Some(l @ ("error" | "warning" | "info")) => l.to_string(),
                    _ => "info".into(),
                };
                let origin = if e.origin_server { "server" } else { "client" };
                let message = slice_utf16(&mask_sensitive(&e.message), 1000);
                let description = e.description.as_ref().map(|d| truncate(mask_sensitive(d), MAX_DESCRIPTION_BYTES));
                let source = e.source.as_ref().filter(|s| !s.is_empty()).map(|s| slice_utf16(s, 64));
                let count = e.count.filter(|c| c.fract() == 0.0 && *c > 0.0).unwrap_or(1.0);
                let platform = e.platform.as_ref().filter(|s| !s.is_empty()).map(|s| slice_utf16(s, 128));
                let client_id = e.client_id.as_ref().filter(|s| !s.is_empty()).map(|s| slice_utf16(s, 64));
                let ua = e.user_agent.as_ref().filter(|s| !s.is_empty()).map(|s| slice_utf16(s, 512));
                st.execute(rusqlite::params![
                    jscoerce::sql_num(ts),
                    level,
                    origin,
                    message,
                    description,
                    source,
                    jscoerce::sql_num(count),
                    platform,
                    client_id,
                    ua
                ])?;
            }
        }
        tx.commit()?;
        drop(conn);
        self.maybe_rotate(entries.len() as u32)
    }

    fn maybe_rotate(&self, added: u32) -> rusqlite::Result<()> {
        let mut n = self.inserted_since_rotate.lock_or_recover();
        *n += added;
        if *n < ROTATE_EVERY_N_ROWS {
            return Ok(());
        }
        *n = 0;
        drop(n);
        self.conn
            .lock_or_recover()
            .execute("DELETE FROM logs WHERE id NOT IN (SELECT id FROM logs ORDER BY id DESC LIMIT ?)", [MAX_ROWS])?;
        Ok(())
    }

    /// addLogBatch: keeps the newest 1000. Returns rows written.
    pub fn add_batch(&self, entries: &[Entry]) -> rusqlite::Result<usize> {
        if entries.is_empty() {
            return Ok(0);
        }
        let capped = if entries.len() > MAX_BATCH_SIZE { &entries[entries.len() - MAX_BATCH_SIZE..] } else { entries };
        self.insert_all(capped)?;
        Ok(capped.len())
    }

    /// Server-side `logger.<level>(message, description)`; never fails the caller.
    pub fn server(&self, level: &str, source: &str, message: &str, description: Option<&str>) {
        let e = Entry {
            timestamp: Some(crate::auth::now_ms() as f64),
            level: Some(level.into()),
            origin_server: true,
            message: message.into(),
            description: description.map(str::to_string),
            source: Some(source.into()),
            platform: Some(server_platform()),
            ..Default::default()
        };
        if let Err(err) = self.insert_all(&[e]) {
            log::error!("[logs] failed to persist log entry: {err}");
        }
    }

    pub fn clear(&self) -> rusqlite::Result<()> {
        self.conn.lock_or_recover().execute("DELETE FROM logs", [])?;
        *self.inserted_since_rotate.lock_or_recover() = 0;
        Ok(())
    }

    /// GET /api/logs body: `{success, content, total}`.
    pub fn query(&self, f: &Filter, before_id: Option<f64>, limit: Option<f64>) -> rusqlite::Result<Value> {
        let (mut conds, mut ps) = f.where_parts();
        let (cw, cp) = (conds.clone(), ps.clone());
        if let Some(b) = before_id {
            conds.push("id < ?".into());
            ps.push(jscoerce::sql_num(b));
        }
        let lim = match limit {
            Some(l) if l != 0.0 && !l.is_nan() => l.clamp(1.0, 5000.0),
            _ => 500.0,
        };
        ps.push(jscoerce::sql_num(lim.trunc()));
        let wh = if conds.is_empty() { String::new() } else { format!("WHERE {}", conds.join(" AND ")) };
        let conn = self.conn.lock_or_recover();
        let mut st = conn.prepare(&format!("SELECT * FROM logs {wh} ORDER BY id DESC LIMIT ?"))?;
        let rows = st.query_map(params_from_iter(ps.iter()), |r| {
            Ok(json!({
                "id": jscoerce::cell_json(r.get_ref(0)?),
                "timestamp": jscoerce::cell_json(r.get_ref(1)?),
                "level": jscoerce::cell_json(r.get_ref(2)?),
                "origin": jscoerce::cell_json(r.get_ref(3)?),
                "message": jscoerce::cell_json(r.get_ref(4)?),
                "description": jscoerce::cell_json(r.get_ref(5)?),
                "source": jscoerce::cell_json(r.get_ref(6)?),
                "count": jscoerce::cell_json(r.get_ref(7)?),
                "platform": jscoerce::cell_json(r.get_ref(8)?),
                "clientId": jscoerce::cell_json(r.get_ref(9)?),
                "userAgent": jscoerce::cell_json(r.get_ref(10)?),
            }))
        })?;
        let content: Vec<Value> = rows.collect::<Result<_, _>>()?;
        let cwh = if cw.is_empty() { String::new() } else { format!("WHERE {}", cw.join(" AND ")) };
        let total: i64 = conn.query_row(&format!("SELECT COUNT(*) as n FROM logs {cwh}"), params_from_iter(cp.iter()), |r| r.get(0))?;
        Ok(json!({"success": true, "content": content, "total": total}))
    }
}

/// buildFilterWhere options.
#[derive(Default)]
pub struct Filter {
    pub level: Option<String>,
    pub origin: Option<String>,
    pub since: Option<f64>,
    pub exclude_levels: Option<Vec<String>>,
    pub exclude_origins: Option<Vec<String>>,
    pub exclude_background: bool,
}

impl Filter {
    fn where_parts(&self) -> (Vec<String>, Vec<rusqlite::types::Value>) {
        use rusqlite::types::Value as V;
        let mut c = Vec::new();
        let mut p = Vec::new();
        if let Some(l) = self.level.as_ref().filter(|s| !s.is_empty()) {
            c.push("level = ?".to_string());
            p.push(V::Text(l.clone()));
        }
        if let Some(o) = self.origin.as_ref().filter(|s| !s.is_empty()) {
            c.push("origin = ?".to_string());
            p.push(V::Text(o.clone()));
        }
        if let Some(s) = self.since {
            c.push("timestamp >= ?".to_string());
            p.push(jscoerce::sql_num(s));
        }
        for (col, list) in [("level", &self.exclude_levels), ("origin", &self.exclude_origins)] {
            if let Some(l) = list.as_ref().filter(|l| !l.is_empty()) {
                c.push(format!("{col} NOT IN ({})", vec!["?"; l.len()].join(",")));
                p.extend(l.iter().map(|s| V::Text(s.clone())));
            }
        }
        if self.exclude_background {
            c.push(format!("(source IS NULL OR source NOT IN ({}))", vec!["?"; BACKGROUND_SOURCES.len()].join(",")));
            p.extend(BACKGROUND_SOURCES.iter().map(|s| V::Text(s.to_string())));
        }
        (c, p)
    }
}

/// `/api/logs` POST body → entries (filter: object with string message).
pub fn entries_from_body(body: &Value) -> Vec<Entry> {
    let list: Vec<&Value> = match body {
        Value::Array(a) => a.iter().collect(),
        v => vec![v],
    };
    list.into_iter()
        .filter_map(|e| {
            let o = e.as_object()?;
            let message = o.get("message")?.as_str()?.to_string();
            let s = |k: &str| o.get(k).filter(|v| jscoerce::truthy(Some(v))).map(jscoerce::js_string);
            Some(Entry {
                timestamp: o.get("timestamp").and_then(Value::as_f64),
                level: o.get("level").and_then(Value::as_str).map(str::to_string),
                origin_server: false,
                message,
                description: o.get("description").filter(|v| !v.is_null()).map(jscoerce::js_string),
                source: s("source"),
                count: o.get("count").and_then(Value::as_f64),
                platform: s("platform"),
                client_id: s("clientId"),
                user_agent: s("userAgent"),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_like_logs_cjs() {
        assert_eq!(mask_sensitive("Authorization: abcdef"), "Authorization: [REDACTED_TOKEN]");
        assert_eq!(mask_sensitive(r#"{"x-api-key": "zz"}"#), r#"{"x-api-key":"[REDACTED_API_KEY]"}"#);
        assert_eq!(mask_sensitive("key sk-abcdefghijklmnopqrstuvwxyz"), "key [REDACTED_API_KEY]");
        assert_eq!(mask_sensitive("Bearer abcdefghijklmnop"), "Bearer [REDACTED_TOKEN]");
        assert_eq!(mask_sensitive(r#""client_secret":"s""#), r#""client_secret":"[REDACTED]""#);
        assert_eq!(mask_sensitive("u?key=AIza01234567890123456789012345678901234"), "u?key=[REDACTED_API_KEY]");
    }

    #[test]
    fn rotation_and_query() {
        let dir = std::env::temp_dir().join(format!("risupost-logs-{}", crate::auth::random_hex(6)));
        let db = LogsDb::open(&dir).unwrap();
        let mk = |i: usize| Entry { message: format!("m{i}"), level: Some("error".into()), ..Default::default() };
        for chunk in (0..5200).collect::<Vec<_>>().chunks(1000) {
            let es: Vec<Entry> = chunk.iter().map(|&i| mk(i)).collect();
            db.add_batch(&es).unwrap();
        }
        let v = db.query(&Filter::default(), None, Some(2.0)).unwrap();
        assert_eq!(v["total"], 5000);
        assert_eq!(v["content"][0]["message"], "m5199");
        drop(db);
        let _ = std::fs::remove_dir_all(dir);
    }
}
