//! `save/request-logs.db` — provider request log + token usage statistics
//! (request-logs.cjs): same schema, migrations, masking, head+tail body
//! truncation, byte-budget rotation (every 20 inserts and at boot),
//! incremental vacuum and `day` in the server's local time zone.

use crate::lock::LockExt;
use crate::jscoerce::{self, js_round, js_string, sql_num, Query};
use crate::logs_db::mask_sensitive;
use rusqlite::types::Value as SqlV;
use rusqlite::{params_from_iter, Connection};
use serde_json::{json, Map, Value};
use std::path::Path;
use std::sync::Mutex;

#[cfg(any(target_os = "android", target_os = "ios"))]
const MAX_TOTAL_BYTES: i64 = 48 * 1024 * 1024;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
const MAX_TOTAL_BYTES: i64 = 256 * 1024 * 1024;
#[cfg(any(target_os = "android", target_os = "ios"))]
const MAX_PLUGIN_BYTES: i64 = 8 * 1024 * 1024;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
const MAX_PLUGIN_BYTES: i64 = 32 * 1024 * 1024;
const MIN_ROWS: i64 = 50;
const MAX_BODY_BYTES: usize = 2 * 1024 * 1024;
const MAX_HEADER_BYTES: usize = 16 * 1024;
const MAX_BATCH_SIZE: usize = 50;
const ROTATE_EVERY_N_ROWS: u32 = 20;

const CATEGORIES: [&str; 6] = ["llm", "tts", "image", "translate", "embedding", "other"];
const ROUTES: [&str; 3] = ["direct", "proxy", "job"];
const SOURCES: [&str; 11] = ["main", "translate", "memory", "emotion", "sub", "preview", "test", "tts", "image", "plugin", "other"];

/// truncateBody: keep head and tail halves.
pub fn truncate_body(s: String, max: usize) -> (String, bool) {
    if s.len() <= max {
        return (s, false);
    }
    let half = max / 2;
    let b = s.as_bytes();
    let head = String::from_utf8_lossy(&b[..half]);
    let tail = String::from_utf8_lossy(&b[b.len() - half..]);
    let omitted = js_round((b.len() - max) as f64 / 1024.0);
    (format!("{head}\n\n...[{} KB omitted]...\n\n{tail}", crate::jsjson::number_to_string(omitted)), true)
}

/// truncateTail.
pub fn truncate_tail(s: String, max: usize) -> (String, bool) {
    if s.len() <= max {
        return (s, false);
    }
    (jscoerce::truncate_bytes_lossy(&s, max) + "...[truncated]", true)
}

/// dayKey: local calendar day of a JS timestamp.
pub fn day_key(ts: f64) -> String {
    use chrono::{Datelike, Local, TimeZone};
    if !ts.is_finite() || ts.abs() > 8.64e15 {
        return "NaN-NaN-NaN".into();
    }
    let ms = ts.trunc() as i64;
    match Local.timestamp_millis_opt(ms) {
        // `${getFullYear()}` is the plain number; month/day padded to 2.
        chrono::LocalResult::Single(d) | chrono::LocalResult::Ambiguous(d, _) => format!("{}-{:02}-{:02}", d.year(), d.month(), d.day()),
        chrono::LocalResult::None => "NaN-NaN-NaN".into(),
    }
}

/// toInt / toNonNegInt.
fn to_int(v: Option<&Value>) -> Option<f64> {
    jscoerce::finite_number(v).map(js_round)
}

fn str_max(v: Option<&Value>, max: usize) -> Option<String> {
    match v {
        None | Some(Value::Null) => None,
        Some(x) => Some(jscoerce::slice_utf16(&js_string(x), max)),
    }
}

struct Row {
    timestamp: f64,
    category: String,
    source: String,
    chat_id: Option<String>,
    cha_id: Option<String>,
    chat_uid: Option<String>,
    generation_id: Option<String>,
    model: Option<String>,
    provider: Option<String>,
    url: String,
    method: Option<String>,
    status: Option<f64>,
    success: i64,
    aborted: i64,
    route: Option<String>,
    streaming: i64,
    duration_ms: Option<f64>,
    first_token_ms: Option<f64>,
    input_tokens: Option<f64>,
    output_tokens: Option<f64>,
    cached_tokens: Option<f64>,
    reasoning_tokens: Option<f64>,
    request_headers: Option<String>,
    request_body: Option<String>,
    response_body: Option<String>,
    response_type: Option<String>,
    error_message: Option<String>,
    truncated: i64,
    size_bytes: i64,
    client_id: Option<String>,
}

fn pick<'a>(list: &[&'a str], v: Option<&Value>) -> Option<&'a str> {
    let s = v?.as_str()?;
    list.iter().copied().find(|x| *x == s)
}

fn normalize(e: &Map<String, Value>) -> Row {
    let g = |k: &str| e.get(k);
    let timestamp = g("timestamp").and_then(Value::as_f64).unwrap_or_else(|| crate::auth::now_ms() as f64);
    let text = |k: &str| g(k).filter(|v| !v.is_null()).map(js_string);
    let (headers, ht) = match text("requestHeaders") {
        Some(s) => {
            let (t, tr) = truncate_tail(mask_sensitive(&s), MAX_HEADER_BYTES);
            (Some(t), tr)
        }
        None => (None, false),
    };
    let (body, bt) = match text("requestBody") {
        Some(s) => {
            let (t, tr) = truncate_body(mask_sensitive(&s), MAX_BODY_BYTES);
            (Some(t), tr)
        }
        None => (None, false),
    };
    let (response, rt) = match text("responseBody") {
        Some(s) => {
            let (t, tr) = truncate_tail(mask_sensitive(&s), MAX_BODY_BYTES);
            (Some(t), tr)
        }
        None => (None, false),
    };
    let size = [&headers, &body, &response].iter().map(|x| x.as_ref().map(|s| s.len()).unwrap_or(0)).sum::<usize>() as i64;
    let url_raw = match g("url") {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(v) => js_string(v),
    };
    Row {
        timestamp,
        category: pick(&CATEGORIES, g("category")).unwrap_or("other").into(),
        source: pick(&SOURCES, g("source")).unwrap_or("other").into(),
        chat_id: str_max(g("chatId"), 128),
        cha_id: str_max(g("chaId"), 256),
        chat_uid: str_max(g("chatUid"), 128),
        generation_id: str_max(g("generationId"), 128),
        model: str_max(g("model"), 128),
        provider: str_max(g("provider"), 64),
        url: jscoerce::slice_utf16(&mask_sensitive(&url_raw), 2048),
        method: str_max(g("method"), 16),
        status: to_int(g("status")),
        success: jscoerce::truthy(g("success")) as i64,
        aborted: jscoerce::truthy(g("aborted")) as i64,
        route: pick(&ROUTES, g("route")).map(str::to_string),
        streaming: jscoerce::truthy(g("streaming")) as i64,
        duration_ms: to_int(g("durationMs")),
        first_token_ms: to_int(g("firstTokenMs")),
        input_tokens: to_int(g("inputTokens")),
        output_tokens: to_int(g("outputTokens")),
        cached_tokens: to_int(g("cachedTokens")),
        reasoning_tokens: to_int(g("reasoningTokens")),
        request_headers: headers,
        request_body: body,
        response_body: response,
        response_type: str_max(g("responseType"), 32),
        error_message: text("errorMessage").map(|s| jscoerce::slice_utf16(&mask_sensitive(&s), 2000)),
        truncated: (ht || bt || rt) as i64,
        size_bytes: size,
        client_id: str_max(g("clientId"), 64),
    }
}

fn opt_num(v: Option<f64>) -> SqlV {
    v.map(sql_num).unwrap_or(SqlV::Null)
}
fn opt_text(v: &Option<String>) -> SqlV {
    v.clone().map(SqlV::Text).unwrap_or(SqlV::Null)
}
fn non_neg(v: Option<f64>) -> SqlV {
    match v {
        Some(n) if n >= 0.0 => sql_num(n),
        _ => SqlV::Integer(0),
    }
}

const LIST_COLUMNS: &str = "id, timestamp, category, source, chat_id, cha_id, chat_uid, generation_id, model, provider, url, method,
    status, success, aborted, route, streaming, duration_ms, first_token_ms,
    input_tokens, output_tokens, cached_tokens, reasoning_tokens,
    response_type, error_message, truncated, size_bytes, client_id";

const SUMS: &str = "COUNT(*) AS requests,
    SUM(CASE WHEN success = 0 THEN 1 ELSE 0 END) AS failed,
    SUM(input_tokens) AS inputTokens,
    SUM(output_tokens) AS outputTokens,
    SUM(cached_tokens) AS cachedTokens,
    SUM(reasoning_tokens) AS reasoningTokens,
    AVG(duration_ms) AS avgDurationMs";

/// rowToEntry: column name → JSON key (`?? null` for cha_id/chat_uid; bool columns).
fn row_to_entry(r: &rusqlite::Row) -> rusqlite::Result<Value> {
    let mut m = Map::new();
    let names: Vec<String> = r.as_ref().column_names().iter().map(|s| s.to_string()).collect();
    for (i, name) in names.iter().enumerate() {
        let v = jscoerce::cell_json(r.get_ref(i)?);
        let (key, v) = match name.as_str() {
            "success" | "aborted" | "streaming" | "truncated" => (camel(name), Value::Bool(jscoerce::truthy(Some(&v)))),
            _ => (camel(name), v),
        };
        m.insert(key, v);
    }
    // Fixed key order of rowToEntry (matters only for byte-level readers).
    const ORDER: [&str; 30] = [
        "id", "timestamp", "category", "source", "chatId", "chaId", "chatUid", "generationId", "model", "provider", "url", "method",
        "status", "success", "aborted", "route", "streaming", "durationMs", "firstTokenMs", "inputTokens", "outputTokens",
        "cachedTokens", "reasoningTokens", "requestHeaders", "requestBody", "responseBody", "responseType", "errorMessage",
        "truncated", "sizeBytes",
    ];
    let mut out = Map::new();
    for k in ORDER.iter().chain(["clientId"].iter()) {
        if let Some(v) = m.remove(*k) {
            out.insert(k.to_string(), v);
        } else if *k == "chaId" || *k == "chatUid" {
            out.insert(k.to_string(), Value::Null);
        }
    }
    Ok(Value::Object(out))
}

fn camel(col: &str) -> String {
    let mut o = String::new();
    let mut up = false;
    for c in col.chars() {
        if c == '_' {
            up = true;
        } else if up {
            o.extend(c.to_uppercase());
            up = false;
        } else {
            o.push(c);
        }
    }
    o
}

fn zero_fill(r: &rusqlite::Row, off: usize) -> rusqlite::Result<Map<String, Value>> {
    let g = |i: usize| -> rusqlite::Result<Value> { Ok(jscoerce::cell_json(r.get_ref(off + i)?)) };
    let z = |v: Value| if v.is_null() { json!(0) } else { v };
    let mut m = Map::new();
    m.insert("requests".into(), z(g(0)?));
    m.insert("failed".into(), z(g(1)?));
    m.insert("inputTokens".into(), z(g(2)?));
    m.insert("outputTokens".into(), z(g(3)?));
    m.insert("cachedTokens".into(), z(g(4)?));
    m.insert("reasoningTokens".into(), z(g(5)?));
    let avg = g(6)?;
    m.insert(
        "avgDurationMs".into(),
        match avg.as_f64() {
            Some(f) => {
                let r = js_round(f);
                serde_json::Number::from_f64(r).map(|n| if r.fract() == 0.0 { json!(r as i64) } else { Value::Number(n) }).unwrap_or(Value::Null)
            }
            None => Value::Null,
        },
    );
    Ok(m)
}

pub struct RequestLogs {
    conn: Mutex<Connection>,
    inserted_since_rotate: Mutex<u32>,
    max_total_bytes: i64,
    max_plugin_bytes: i64,
    min_rows: i64,
    rotate_every: u32,
}

#[derive(Default)]
pub struct ReqFilter {
    pub categories: Option<Vec<String>>,
    pub sources: Option<Vec<String>>,
    pub chat_id: Option<String>,
    pub success_only: bool,
    pub failed_only: bool,
    pub since: Option<f64>,
    pub until: Option<f64>,
}

#[derive(Default)]
pub struct UsageFilter {
    pub categories: Option<Vec<String>>,
    pub sources: Option<Vec<String>>,
    pub models: Option<Vec<String>>,
    pub since: Option<f64>,
    pub until: Option<f64>,
    pub success_only: bool,
}

fn in_list(c: &mut Vec<String>, p: &mut Vec<SqlV>, col: &str, l: &Option<Vec<String>>) {
    if let Some(l) = l.as_ref().filter(|l| !l.is_empty()) {
        c.push(format!("{col} IN ({})", vec!["?"; l.len()].join(",")));
        p.extend(l.iter().map(|s| SqlV::Text(s.clone())));
    }
}

impl ReqFilter {
    pub fn from_query(q: &Query) -> Self {
        ReqFilter {
            categories: q.csv("categories"),
            sources: q.csv("sources"),
            chat_id: q.str("chat_id").map(str::to_string),
            success_only: q.str("success") == Some("1"),
            failed_only: q.str("failed") == Some("1"),
            since: q.num("since"),
            until: q.num("until"),
        }
    }
    fn parts(&self) -> (Vec<String>, Vec<SqlV>) {
        let (mut c, mut p) = (Vec::new(), Vec::new());
        in_list(&mut c, &mut p, "category", &self.categories);
        in_list(&mut c, &mut p, "source", &self.sources);
        if let Some(id) = self.chat_id.as_ref().filter(|s| !s.is_empty()) {
            c.push("chat_id = ?".into());
            p.push(SqlV::Text(id.clone()));
        }
        if self.success_only {
            c.push("success = 1".into());
        }
        if self.failed_only {
            c.push("success = 0".into());
        }
        if let Some(s) = self.since {
            c.push("timestamp >= ?".into());
            p.push(sql_num(s));
        }
        if let Some(u) = self.until {
            c.push("timestamp <= ?".into());
            p.push(sql_num(u));
        }
        (c, p)
    }
}

impl UsageFilter {
    pub fn from_query(q: &Query) -> Self {
        UsageFilter {
            categories: q.csv("categories"),
            sources: q.csv("sources"),
            models: q.csv("models"),
            since: q.num("since"),
            until: q.num("until"),
            success_only: q.str("success") == Some("1"),
        }
    }
    fn parts(&self) -> (Vec<String>, Vec<SqlV>) {
        let (mut c, mut p) = (Vec::new(), Vec::new());
        in_list(&mut c, &mut p, "category", &self.categories);
        in_list(&mut c, &mut p, "source", &self.sources);
        in_list(&mut c, &mut p, "model", &self.models);
        if let Some(s) = self.since {
            c.push("timestamp >= ?".into());
            p.push(sql_num(s));
        }
        if let Some(u) = self.until {
            c.push("timestamp <= ?".into());
            p.push(sql_num(u));
        }
        if self.success_only {
            c.push("success = 1".into());
        }
        (c, p)
    }
}

fn where_sql(c: &[String]) -> String {
    if c.is_empty() {
        String::new()
    } else {
        format!("WHERE {}", c.join(" AND "))
    }
}

impl RequestLogs {
    pub fn open(save_dir: &Path) -> rusqlite::Result<RequestLogs> {
        Self::open_with(save_dir, MAX_TOTAL_BYTES, MAX_PLUGIN_BYTES, MIN_ROWS, ROTATE_EVERY_N_ROWS)
    }

    pub fn open_with(save_dir: &Path, max_total: i64, max_plugin: i64, min_rows: i64, rotate_every: u32) -> rusqlite::Result<RequestLogs> {
        let _ = std::fs::create_dir_all(save_dir);
        let conn = Connection::open(save_dir.join("request-logs.db"))?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        #[cfg(any(target_os = "android", target_os = "ios"))]
        let (cache_kb, journal_limit): (i64, i64) = (-1000, 16 * 1024 * 1024);
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        let (cache_kb, journal_limit): (i64, i64) = (-4000, 67_108_864);
        conn.pragma_update(None, "cache_size", cache_kb)?;
        conn.pragma_update(None, "busy_timeout", 5000)?;
        conn.pragma_update(None, "journal_size_limit", journal_limit)?;
        conn.pragma_update(None, "auto_vacuum", "INCREMENTAL")?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS requests (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp INTEGER NOT NULL,
                category TEXT NOT NULL,
                source TEXT NOT NULL DEFAULT 'other',
                chat_id TEXT,
                generation_id TEXT,
                model TEXT,
                provider TEXT,
                url TEXT NOT NULL,
                method TEXT,
                status INTEGER,
                success INTEGER NOT NULL,
                aborted INTEGER NOT NULL DEFAULT 0,
                route TEXT,
                streaming INTEGER NOT NULL DEFAULT 0,
                duration_ms INTEGER,
                first_token_ms INTEGER,
                input_tokens INTEGER,
                output_tokens INTEGER,
                cached_tokens INTEGER,
                reasoning_tokens INTEGER,
                request_headers TEXT,
                request_body TEXT,
                response_body TEXT,
                response_type TEXT,
                error_message TEXT,
                truncated INTEGER NOT NULL DEFAULT 0,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                client_id TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_requests_timestamp ON requests(timestamp DESC);
            CREATE INDEX IF NOT EXISTS idx_requests_chat ON requests(chat_id);
            CREATE INDEX IF NOT EXISTS idx_requests_category ON requests(category);

            CREATE TABLE IF NOT EXISTS usage (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp INTEGER NOT NULL,
                day TEXT NOT NULL,
                category TEXT NOT NULL,
                source TEXT NOT NULL DEFAULT 'other',
                model TEXT,
                provider TEXT,
                success INTEGER NOT NULL,
                streaming INTEGER NOT NULL DEFAULT 0,
                duration_ms INTEGER,
                input_tokens INTEGER NOT NULL DEFAULT 0,
                output_tokens INTEGER NOT NULL DEFAULT 0,
                cached_tokens INTEGER NOT NULL DEFAULT 0,
                reasoning_tokens INTEGER NOT NULL DEFAULT 0
            );
            CREATE INDEX IF NOT EXISTS idx_usage_day ON usage(day);
            CREATE INDEX IF NOT EXISTS idx_usage_timestamp ON usage(timestamp DESC);
            CREATE INDEX IF NOT EXISTS idx_usage_model ON usage(model);",
        )?;
        let user_ver: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap_or(0);
        if user_ver < 1 {
            for table in ["requests", "usage"] {
                let cols: Vec<String> = {
                    let mut st = conn.prepare(&format!("PRAGMA table_info({table})"))?;
                    let r = st.query_map([], |r| r.get::<_, String>(1))?.collect::<Result<_, _>>()?;
                    r
                };
                if !cols.iter().any(|c| c == "cha_id") {
                    conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN cha_id TEXT"))?;
                }
                if !cols.iter().any(|c| c == "chat_uid") {
                    conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN chat_uid TEXT"))?;
                }
            }
        }
        conn.execute_batch("CREATE INDEX IF NOT EXISTS idx_usage_cha ON usage(cha_id, chat_uid)")?;
        let me = RequestLogs {
            conn: Mutex::new(conn),
            inserted_since_rotate: Mutex::new(0),
            max_total_bytes: max_total,
            max_plugin_bytes: max_plugin,
            min_rows,
            rotate_every,
        };
        if user_ver < 1 {
            if me.remask_urls().is_ok() {
                let _ = me.conn.lock_or_recover().pragma_update(None, "user_version", 1i64);
            }
        }
        Ok(me)
    }

    fn remask_urls(&self) -> rusqlite::Result<()> {
        let mut conn = self.conn.lock_or_recover();
        let leaky: Vec<(i64, String)> = {
            let mut st = conn.prepare("SELECT id, url FROM requests WHERE url LIKE '%key=%' OR url LIKE '%token=%'")?;
            let r = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<Result<_, _>>()?;
            r
        };
        if leaky.is_empty() {
            return Ok(());
        }
        let tx = conn.transaction()?;
        for (id, url) in leaky {
            let m = mask_sensitive(&url);
            if m != url {
                tx.execute("UPDATE requests SET url = ? WHERE id = ?", rusqlite::params![m, id])?;
            }
        }
        tx.commit()
    }

    pub fn rotate_now(&self) -> rusqlite::Result<()> {
        *self.inserted_since_rotate.lock_or_recover() = 0;
        let conn = self.conn.lock_or_recover();
        conn.execute(
            "DELETE FROM requests WHERE id IN (
                SELECT id FROM (
                    SELECT id, SUM(size_bytes) OVER (ORDER BY id DESC) AS running
                    FROM requests WHERE source = 'plugin'
                ) WHERE running > ?)",
            [self.max_plugin_bytes],
        )?;
        conn.execute(
            "DELETE FROM requests WHERE id IN (
                SELECT id FROM (
                    SELECT id,
                           SUM(size_bytes) OVER (ORDER BY id DESC) AS running,
                           ROW_NUMBER() OVER (ORDER BY id DESC) AS rn
                    FROM requests
                ) WHERE running > ? AND rn > ?)",
            [self.max_total_bytes, self.min_rows],
        )?;
        let _ = conn.execute_batch("PRAGMA incremental_vacuum");
        Ok(())
    }

    /// addRequestLogBatch over the POST body (single entry or array).
    pub fn add_from_body(&self, body: &Value) -> rusqlite::Result<usize> {
        let entries: Vec<&Value> = match body {
            Value::Array(a) => a.iter().collect(),
            v => vec![v],
        };
        if entries.is_empty() {
            return Ok(0);
        }
        let capped = if entries.len() > MAX_BATCH_SIZE { &entries[entries.len() - MAX_BATCH_SIZE..] } else { &entries[..] };
        let rows: Vec<Row> = capped
            .iter()
            .filter_map(|e| e.as_object())
            .filter(|o| o.get("url").map(Value::is_string).unwrap_or(false))
            .map(normalize)
            .collect();
        if rows.is_empty() {
            return Ok(0);
        }
        {
            let mut conn = self.conn.lock_or_recover();
            let tx = conn.transaction()?;
            {
                let mut ins = tx.prepare_cached(
                    "INSERT INTO requests (
                        timestamp, category, source, chat_id, cha_id, chat_uid, generation_id, model, provider,
                        url, method, status, success, aborted, route, streaming,
                        duration_ms, first_token_ms,
                        input_tokens, output_tokens, cached_tokens, reasoning_tokens,
                        request_headers, request_body, response_body, response_type,
                        error_message, truncated, size_bytes, client_id
                    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                )?;
                let mut usage = tx.prepare_cached(
                    "INSERT INTO usage (
                        timestamp, day, category, source, model, provider, success, streaming, duration_ms,
                        input_tokens, output_tokens, cached_tokens, reasoning_tokens, cha_id, chat_uid
                    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                )?;
                for r in &rows {
                    let vals: Vec<SqlV> = vec![
                        sql_num(r.timestamp),
                        SqlV::Text(r.category.clone()),
                        SqlV::Text(r.source.clone()),
                        opt_text(&r.chat_id),
                        opt_text(&r.cha_id),
                        opt_text(&r.chat_uid),
                        opt_text(&r.generation_id),
                        opt_text(&r.model),
                        opt_text(&r.provider),
                        SqlV::Text(r.url.clone()),
                        opt_text(&r.method),
                        opt_num(r.status),
                        SqlV::Integer(r.success),
                        SqlV::Integer(r.aborted),
                        opt_text(&r.route),
                        SqlV::Integer(r.streaming),
                        opt_num(r.duration_ms),
                        opt_num(r.first_token_ms),
                        opt_num(r.input_tokens),
                        opt_num(r.output_tokens),
                        opt_num(r.cached_tokens),
                        opt_num(r.reasoning_tokens),
                        opt_text(&r.request_headers),
                        opt_text(&r.request_body),
                        opt_text(&r.response_body),
                        opt_text(&r.response_type),
                        opt_text(&r.error_message),
                        SqlV::Integer(r.truncated),
                        SqlV::Integer(r.size_bytes),
                        opt_text(&r.client_id),
                    ];
                    ins.execute(params_from_iter(vals.iter()))?;
                    if r.category != "llm" {
                        continue;
                    }
                    let u: Vec<SqlV> = vec![
                        sql_num(r.timestamp),
                        SqlV::Text(day_key(r.timestamp)),
                        SqlV::Text(r.category.clone()),
                        SqlV::Text(r.source.clone()),
                        opt_text(&r.model),
                        opt_text(&r.provider),
                        SqlV::Integer(r.success),
                        SqlV::Integer(r.streaming),
                        opt_num(r.duration_ms),
                        non_neg(r.input_tokens),
                        non_neg(r.output_tokens),
                        non_neg(r.cached_tokens),
                        non_neg(r.reasoning_tokens),
                        opt_text(&r.cha_id),
                        opt_text(&r.chat_uid),
                    ];
                    usage.execute(params_from_iter(u.iter()))?;
                }
            }
            tx.commit()?;
        }
        let rotate = {
            let mut n = self.inserted_since_rotate.lock_or_recover();
            *n += rows.len() as u32;
            *n >= self.rotate_every
        };
        if rotate {
            self.rotate_now()?;
        }
        Ok(rows.len())
    }

    pub fn query(&self, f: &ReqFilter, before_id: Option<f64>, limit: Option<f64>, with_bodies: bool) -> rusqlite::Result<Value> {
        let (mut c, mut p) = f.parts();
        let (cc, cp) = (c.clone(), p.clone());
        if let Some(b) = before_id {
            c.push("id < ?".into());
            p.push(sql_num(b));
        }
        let lim = match limit {
            Some(l) if l != 0.0 && !l.is_nan() => l.clamp(1.0, 500.0),
            _ => 50.0,
        };
        p.push(sql_num(lim.trunc()));
        let cols = if with_bodies { "*" } else { LIST_COLUMNS };
        let conn = self.conn.lock_or_recover();
        let mut st = conn.prepare(&format!("SELECT {cols} FROM requests {} ORDER BY id DESC LIMIT ?", where_sql(&c)))?;
        let content: Vec<Value> = st.query_map(params_from_iter(p.iter()), row_to_entry)?.collect::<Result<_, _>>()?;
        let total: i64 = conn.query_row(&format!("SELECT COUNT(*) as n FROM requests {}", where_sql(&cc)), params_from_iter(cp.iter()), |r| r.get(0))?;
        Ok(json!({"success": true, "content": content, "total": total}))
    }

    pub fn get(&self, id: f64) -> rusqlite::Result<Option<Value>> {
        let conn = self.conn.lock_or_recover();
        let mut st = conn.prepare("SELECT * FROM requests WHERE id = ?")?;
        let mut rows = st.query([sql_num(id)])?;
        match rows.next()? {
            Some(r) => Ok(Some(row_to_entry(r)?)),
            None => Ok(None),
        }
    }

    pub fn clear(&self, usage_too: bool) -> rusqlite::Result<()> {
        let conn = self.conn.lock_or_recover();
        conn.execute("DELETE FROM requests", [])?;
        *self.inserted_since_rotate.lock_or_recover() = 0;
        let _ = conn.execute_batch("PRAGMA incremental_vacuum");
        if usage_too {
            conn.execute("DELETE FROM usage", [])?;
            let _ = conn.execute_batch("PRAGMA incremental_vacuum");
        }
        Ok(())
    }

    /// GET /api/request-logs/usage body.
    pub fn usage(&self, f: &UsageFilter) -> rusqlite::Result<Value> {
        let (c, p) = f.parts();
        let wh = where_sql(&c);
        let conn = self.conn.lock_or_recover();
        let ps = || params_from_iter(p.iter());
        let total = conn.query_row(&format!("SELECT {SUMS} FROM usage {wh}"), ps(), |r| zero_fill(r, 0))?;
        let group = |sql: String, keys: &[&str]| -> rusqlite::Result<Vec<Value>> {
            let mut st = conn.prepare(&sql)?;
            let n = keys.len();
            let rows = st.query_map(ps(), |r| {
                let mut m = Map::new();
                for (i, k) in keys.iter().enumerate() {
                    m.insert(k.to_string(), jscoerce::cell_json(r.get_ref(i)?));
                }
                m.extend(zero_fill(r, n)?);
                Ok(Value::Object(m))
            })?;
            rows.collect()
        };
        let order = "ORDER BY (SUM(input_tokens) + SUM(output_tokens)) DESC";
        let daily = group(format!("SELECT day, {SUMS} FROM usage {wh} GROUP BY day ORDER BY day ASC"), &["day"])?;
        let by_model = group(format!("SELECT model, provider, {SUMS} FROM usage {wh} GROUP BY model, provider {order}"), &["model", "provider"])?;
        let by_source = group(format!("SELECT source, {SUMS} FROM usage {wh} GROUP BY source {order}"), &["source"])?;
        let by_cha = group(format!("SELECT cha_id AS chaId, {SUMS} FROM usage {wh} GROUP BY cha_id {order}"), &["chaId"])?;
        let by_chat = group(
            format!("SELECT cha_id AS chaId, chat_uid AS chatUid, {SUMS} FROM usage {wh} GROUP BY cha_id, chat_uid {order}"),
            &["chaId", "chatUid"],
        )?;
        let col = |sql: &str| -> rusqlite::Result<Vec<Value>> {
            let mut st = conn.prepare(sql)?;
            let r = st.query_map([], |r| Ok(jscoerce::cell_json(r.get_ref(0)?)))?.collect();
            r
        };
        let dims = json!({
            "models": col("SELECT DISTINCT model FROM usage WHERE model IS NOT NULL ORDER BY model")?,
            "categories": col("SELECT DISTINCT category FROM usage ORDER BY category")?,
            "sources": col("SELECT DISTINCT source FROM usage ORDER BY source")?,
        });
        Ok(json!({
            "success": true,
            "total": total,
            "daily": daily,
            "byModel": by_model,
            "bySource": by_source,
            "byCharacter": by_cha,
            "byChat": by_chat,
            "dimensions": dims,
        }))
    }

    /// `PRAGMA shrink_memory`, skipped when the connection is busy.
    pub fn try_shrink_memory(&self) -> bool {
        match self.conn.try_lock() {
            Ok(c) => c.execute_batch("PRAGMA shrink_memory").is_ok(),
            Err(_) => false,
        }
    }

    pub fn stats(&self) -> rusqlite::Result<Value> {
        let conn = self.conn.lock_or_recover();
        let (n, bytes): (i64, i64) =
            conn.query_row("SELECT COUNT(*) AS n, COALESCE(SUM(size_bytes), 0) AS bytes FROM requests", [], |r| Ok((r.get(0)?, r.get(1)?)))?;
        let u: i64 = conn.query_row("SELECT COUNT(*) AS n FROM usage", [], |r| r.get(0))?;
        Ok(json!({
            "success": true,
            "requestCount": n,
            "requestBytes": bytes,
            "usageCount": u,
            "maxTotalBytes": self.max_total_bytes,
            "maxPluginBytes": self.max_plugin_bytes,
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp() -> std::path::PathBuf {
        std::env::temp_dir().join(format!("risupost-reqlogs-{}", crate::auth::random_hex(6)))
    }

    #[test]
    fn truncation() {
        let big = "a".repeat(1000) + &"b".repeat(1000);
        let (t, tr) = truncate_body(big, 1000);
        assert!(tr);
        assert!(t.starts_with(&"a".repeat(500)));
        assert!(t.ends_with(&"b".repeat(500)));
        assert!(t.contains("...[1 KB omitted]..."));
        let (t, tr) = truncate_tail("x".repeat(20), 10);
        assert!(tr && t == "xxxxxxxxxx...[truncated]");
    }

    #[test]
    fn insert_rotate_usage() {
        let dir = tmp();
        let rl = RequestLogs::open_with(&dir, 1000, 300, 2, 1).unwrap();
        for i in 0..6 {
            let body = json!({"url": "https://x/?key=AIza01234567890123456789012345678901234", "category": "llm", "requestBody": "y".repeat(200),
                "inputTokens": 10.4, "outputTokens": -3, "success": i % 2, "model": "m", "source": if i == 5 {"plugin"} else {"main"}});
            assert_eq!(rl.add_from_body(&body).unwrap(), 1);
        }
        let v = rl.query(&ReqFilter::default(), None, None, false).unwrap();
        // budget 1000 B at 200 B each → 5 rows survive (running ≤ 1000), at least 2.
        assert_eq!(v["total"], 5);
        assert!(v["content"][0].get("requestBody").is_none());
        assert!(v["content"][0]["url"].as_str().unwrap().contains("[REDACTED_API_KEY]"));
        let u = rl.usage(&UsageFilter::default()).unwrap();
        assert_eq!(u["total"]["requests"], 6);
        assert_eq!(u["total"]["inputTokens"], 60);
        assert_eq!(u["total"]["outputTokens"], 0);
        assert_eq!(u["total"]["failed"], 3);
        let id = v["content"][0]["id"].as_f64().unwrap();
        assert!(rl.get(id).unwrap().unwrap().get("requestBody").is_some());
        rl.clear(false).unwrap();
        assert_eq!(rl.stats().unwrap()["usageCount"], 6);
        drop(rl);
        let _ = std::fs::remove_dir_all(dir);
    }
}
