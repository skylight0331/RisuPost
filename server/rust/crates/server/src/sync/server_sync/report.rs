//! What a pass reports: the UI summary and the history entries.

use super::*;

// ── reports ────────────────────────────────────────────────────────────────

pub(super) fn attention_count(conflicts: &Value) -> f64 {
    conflicts.as_arr().map(|a| a.iter().filter(|c| matches!(c.get("kind").as_str(), Some("chat-copy-kept" | "edit-over-delete"))).count()).unwrap_or(0) as f64
}

fn slice_arr(v: &Value, n: usize) -> Value {
    Value::from(v.as_arr().map(|a| a.iter().take(n).cloned().collect::<Vec<_>>()).unwrap_or_default())
}

/// summarize(report): what the UI needs; the conflict list kept short.
pub(super) fn summarize(report: &Value) -> Value {
    if report.get("question").truthy() {
        return jsobj! {"question" => true, "stale" => report.get("stale").truthy(), "files" => report.get("files").clone()};
    }
    // Waiting for both devices to be on the home or sync screen.
    if report.get("standby").truthy() {
        return jsobj! {"standby" => true, "screens" => report.get("screens").clone(), "files" => report.get("files").clone()};
    }
    jsobj! {
        "pulled" => report.get("pulled").clone(),
        "pushed" => report.get("pushed").clone(),
        "removedHere" => report.get("removedHere").clone(),
        "removedThere" => report.get("removedThere").clone(),
        "diverged" => report.get("diverged").clone(),
        "rowsPulled" => report.get("rowsPulled").as_f64().unwrap_or(0.0),
        "skipped" => report.get("skipped").clone(),
        "files" => report.get("files").clone(),
        "conflicts" => slice_arr(report.get("conflicts"), 50),
        "conflictCount" => attention_count(report.get("conflicts")),
        "auto" => report.get("auto").truthy(),
        "uncertain" => report.get("uncertain").as_f64().unwrap_or(0.0),
    }
}

/// historyConflict: what, which side it was settled on, and its name.
pub(super) fn history_conflict(c: &Value, names: &Value) -> Value {
    let mut o = Obj::new();
    o.insert("id", c.get("id").clone());
    o.insert("kind", c.get("kind").clone());
    if c.get("winner").truthy() {
        o.insert("winner", c.get("winner").clone());
    }
    let id = c.get("id").as_str().unwrap_or("");
    if let Some(n) = names.get(id).as_str().filter(|n| !n.is_empty()) {
        o.insert("name", Value::from(n));
    }
    if c.get("uncertain").truthy() {
        o.insert("uncertain", Value::Bool(true));
    }
    Value::from(o)
}

pub(super) fn report_value(r: &session::Report, files: &blobs::Counts) -> Value {
    jsobj! {
        "peer" => r.peer.as_str(),
        "pulled" => r.pulled as f64,
        "rowsPulled" => r.rows_pulled as f64,
        "pushed" => r.pushed as f64,
        "removedHere" => r.removed_here as f64,
        "removedThere" => r.removed_there as f64,
        "conflicts" => session::conflicts_to_value(&r.conflicts),
        "skipped" => Value::from(str_vals(&r.skipped)),
        "diverged" => r.diverged as f64,
        "attempts" => r.attempts as f64,
        "files" => files.to_value(),
        "auto" => r.auto,
        "uncertain" => r.uncertain as f64,
        "names" => Value::from(r.names.iter().fold(Obj::new(), |mut o, (k, v)| { o.insert(k.as_str(), Value::from(v.as_str())); o })),
    }
}

pub(super) fn merged(base: &Value, extra: Value) -> Value {
    let mut out = if base.is_obj() { base.clone() } else { Value::new_obj() };
    if let Some(o) = extra.as_obj() {
        for (k, v) in o.iter() {
            out.set(k, v.clone());
        }
    }
    out
}
