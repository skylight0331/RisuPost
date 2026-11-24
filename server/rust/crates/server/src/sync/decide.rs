//! Port of `server/node/sync/decide.cjs` ("ask every time"): classify what
//! differs, build the question the screen shows, flip it to the other
//! device's side, sanitize answers, and the base that turns "make equal"
//! into an ordinary merge. Questions and decisions are JSON values
//! ([`Value`]) because they travel between devices as they are.

use super::entities::js_cmp;
use super::index::{Entry, Index};
use super::reconcile::{group_of, Base};
use crate::value::{Obj, Value};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use indexmap::{IndexMap, IndexSet};
use sha2::{Digest, Sha256};

/// merge-recent: combine; where both changed, the device used more recently
/// wins. Turned into merge-local or merge-remote when answered
/// ([`resolve_recent`]); never applied as such.
pub const CHOICES: [&str; 6] = ["merge-local", "merge-remote", "merge-recent", "take-remote", "take-local", "later"];
/// Last uses closer than this (after correcting for the clock difference and
/// its uncertainty) do not tell which device was used more recently.
pub const RECENT_MARGIN_MS: f64 = 2.0 * 60.0 * 1000.0;
/// Changes to one entity closer than this (after the same correction) do not
/// tell which device changed it later (change_order).
pub const CHANGE_MARGIN_MS: f64 = 5.0 * 1000.0;
pub const PICKS: [&str; 3] = ["local", "remote", "both"];
pub const MAX_LISTED: usize = 100;

fn item_kind(array_key: &str) -> &'static str {
    match array_key {
        "modules" => "module",
        "botPresets" | "modelPresets" => "preset",
        "personas" => "persona",
        "plugins" => "plugin",
        "hypaV3Presets" => "memoryPreset",
        "setupBundles" => "setupBundle",
        _ => "other",
    }
}

pub fn kind_of(id: &str) -> &'static str {
    if id.starts_with("chat:") {
        return "chat";
    }
    if id.starts_with("char:") {
        return "character";
    }
    if id.starts_with("chats:") || id.starts_with("list:") {
        return "order";
    }
    if let Some(rest) = id.strip_prefix("item:") {
        return match rest.find(':') {
            Some(i) => item_kind(&rest[..i]),
            None => "other",
        };
    }
    if id.starts_with("plugin:") {
        return "pluginData";
    }
    if id.starts_with("root:") {
        return "setting";
    }
    "other"
}

pub fn is_quiet(id: &str) -> bool {
    id.starts_with("device:")
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DiffSide {
    Local,
    Remote,
    Both,
}

impl DiffSide {
    fn name(self) -> &'static str {
        match self {
            DiffSide::Local => "local",
            DiffSide::Remote => "remote",
            DiffSide::Both => "both",
        }
    }
}

#[derive(Clone, Debug)]
pub struct Item {
    pub id: String,
    pub side: DiffSide,
    pub l: Option<String>,
    pub r: Option<String>,
}

#[derive(Clone, Debug)]
pub struct Diff {
    pub items: Vec<Item>,
    pub quiet: Vec<String>,
    pub signature: String,
}

pub fn classify(local: &Index, remote: &Index, base: &Base, skipped: &IndexSet<String>) -> Diff {
    let mut items = Vec::new();
    let mut quiet = Vec::new();
    let mut ids: IndexSet<&str> = IndexSet::with_capacity(local.len() + remote.len());
    ids.extend(local.keys().map(|k| k.as_str()));
    ids.extend(remote.keys().map(|k| k.as_str()));
    for id in ids {
        if skipped.contains(&group_of(id)) {
            continue;
        }
        let l = local.get(id).and_then(|e| e.h.clone());
        let r = remote.get(id).and_then(|e| e.h.clone());
        if l == r {
            continue;
        }
        if is_quiet(id) {
            quiet.push(id.to_string());
            continue;
        }
        let b = base.get(id);
        let side = if l.as_ref() == b {
            DiffSide::Remote
        } else if r.as_ref() == b {
            DiffSide::Local
        } else {
            DiffSide::Both
        };
        items.push(Item { id: id.to_string(), side, l, r });
    }
    items.sort_by(|a, b| js_cmp(&a.id, &b.id));
    let mut json = Vec::with_capacity(items.len() * 80);
    json.push(b'[');
    for (i, it) in items.iter().enumerate() {
        if i > 0 {
            json.push(b',');
        }
        json.push(b'[');
        json.extend_from_slice(crate::jsjson::quote(&it.id).as_bytes());
        for h in [&it.l, &it.r] {
            json.push(b',');
            match h {
                Some(s) => json.extend_from_slice(crate::jsjson::quote(s).as_bytes()),
                None => json.extend_from_slice(b"null"),
            }
        }
        json.push(b']');
    }
    json.push(b']');
    let signature = URL_SAFE_NO_PAD.encode(Sha256::digest(&json));
    Diff { items, quiet, signature }
}

fn count_kinds(items: &[Item]) -> (Value, Value) {
    let mut kinds = Obj::new();
    let mut counts = Obj::new();
    for side in [DiffSide::Local, DiffSide::Remote, DiffSide::Both] {
        let own: Vec<&Item> = items.iter().filter(|i| i.side == side).collect();
        let real: Vec<&Item> = own.iter().copied().filter(|i| kind_of(&i.id) != "order").collect();
        let pick = if real.is_empty() { &own } else { &real };
        let mut k = Obj::new();
        for item in pick.iter() {
            let kind = kind_of(&item.id);
            let n = k.get(kind).and_then(|v| v.as_f64()).unwrap_or(0.0);
            k.insert(kind, Value::Num(n + 1.0));
        }
        counts.insert(side.name(), Value::Num(pick.len() as f64));
        kinds.insert(side.name(), Value::from(k));
    }
    (Value::from(kinds), Value::from(counts))
}

/// JS `\s` / String.prototype.trim whitespace.
fn is_js_space(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\u{0B}' | '\u{0C}' | '\r' | ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'..='\u{200A}' | '\u{2028}' | '\u{2029}' | '\u{202F}' | '\u{205F}' | '\u{3000}' | '\u{FEFF}')
}

/// `text(value, max)`: whitespace runs → one space, trimmed, cut to `max` UTF-16 units with '…'.
pub fn text(v: &Value, max: usize) -> String {
    let Some(s) = v.as_str() else { return String::new() };
    let mut flat = String::with_capacity(s.len());
    let mut in_space = false;
    for c in s.chars() {
        if is_js_space(c) {
            if !in_space {
                flat.push(' ');
            }
            in_space = true;
        } else {
            flat.push(c);
            in_space = false;
        }
    }
    let flat = flat.trim_matches(is_js_space);
    let units: Vec<u16> = flat.encode_utf16().collect();
    if units.len() > max {
        let mut cut = String::from_utf16_lossy(&units[..max - 1]);
        cut.push('…');
        cut
    } else {
        flat.to_string()
    }
}

pub fn name_of(id: &str, value: Option<&Value>) -> String {
    let v = value.unwrap_or(&Value::Undefined);
    if id.starts_with("chat:") {
        return text(v.get("name"), 60);
    }
    if id.starts_with("char:") {
        return text(v.get("body").get("name"), 60);
    }
    if id.starts_with("item:") {
        let name = if v.get("name").is_nullish() { v.get("title") } else { v.get("name") };
        let t = text(name, 60);
        if !t.is_empty() {
            return t;
        }
        let after = id[5..].find(':').map(|i| &id[5 + i + 1..]).unwrap_or(id);
        return after.to_string();
    }
    if let Some(k) = id.strip_prefix("plugin:") {
        return k.to_string();
    }
    if let Some(k) = id.strip_prefix("root:") {
        return k.to_string();
    }
    id.to_string()
}

fn side_detail(id: &str, entry: Option<&Entry>, value: Option<&Value>) -> Value {
    let mut d = Obj::new();
    d.insert("at", entry.and_then(|e| e.t).map(Value::Num).unwrap_or(Value::Null));
    d.insert("deleted", Value::Bool(entry.and_then(|e| e.h.as_ref()).is_none()));
    if id.starts_with("chat:") {
        if let Some(msgs) = value.and_then(|v| v.get("message").as_arr()) {
            d.insert("messages", Value::Num(msgs.len() as f64));
            let last = msgs.last().map(|m| m.get("data")).unwrap_or(&Value::Undefined);
            d.insert("last", Value::from(text(last, 80)));
        }
    }
    Value::from(d)
}

fn parent_of(item: &Item) -> Option<String> {
    item.id.strip_prefix("chat:").map(|rest| format!("char:{}", rest.split(':').next().unwrap_or("")))
}

/// The conflicts the question lists, and the entity ids it reads on each side to name them.
pub fn question_wants(diff: &Diff) -> (Vec<String>, Vec<String>) {
    let listed = listed(diff);
    let want = |local: bool| {
        let mut set: IndexSet<String> = IndexSet::new();
        for item in &listed {
            let present = if local { item.l.is_some() } else { item.r.is_some() };
            if present {
                set.insert(item.id.clone());
            }
            if let Some(p) = parent_of(item) {
                set.insert(p);
            }
        }
        set.into_iter().collect::<Vec<_>>()
    };
    (want(true), want(false))
}

fn both(diff: &Diff) -> Vec<&Item> {
    diff.items.iter().filter(|i| i.side == DiffSide::Both && kind_of(&i.id) != "order").collect()
}

fn listed(diff: &Diff) -> Vec<&Item> {
    both(diff).into_iter().take(MAX_LISTED).collect()
}

/// buildQuestion, from this (local) device's side. `local_values` /
/// `remote_values` are the entities fetched for [`question_wants`].
pub fn build_question(diff: &Diff, li: &Index, ri: &Index, local_values: &IndexMap<String, Value>, remote_values: &IndexMap<String, Value>) -> Value {
    let (kinds, counts) = count_kinds(&diff.items);
    let all_both = both(diff);
    let conflicts: Vec<Value> = all_both
        .iter()
        .take(MAX_LISTED)
        .map(|item| {
            let lv = local_values.get(&item.id);
            let rv = remote_values.get(&item.id);
            let kind = kind_of(&item.id);
            let deleted_on_one_side = item.l.is_none() || item.r.is_none();
            let choices: Vec<Value> = if deleted_on_one_side && kind == "character" {
                vec![]
            } else if kind == "chat" && !deleted_on_one_side {
                vec!["local".into(), "remote".into(), "both".into()]
            } else {
                vec!["local".into(), "remote".into()]
            };
            let mut e = Obj::new();
            e.insert("id", Value::from(item.id.as_str()));
            e.insert("kind", Value::from(kind));
            let mut name = name_of(&item.id, lv.or(rv));
            if name.is_empty() {
                name = name_of(&item.id, rv);
            }
            e.insert("name", Value::from(name));
            e.insert("local", side_detail(&item.id, li.get(&item.id), lv));
            e.insert("remote", side_detail(&item.id, ri.get(&item.id), rv));
            e.insert("choices", Value::from(choices));
            if kind == "chat" {
                let parent = parent_of(item).unwrap();
                let pv = local_values.get(&parent).or_else(|| remote_values.get(&parent));
                e.insert("parent", Value::from(name_of(&parent, pv)));
            }
            Value::from(e)
        })
        .collect();
    let n = |side: &str| counts.get(side).as_f64().unwrap_or(0.0);
    let mut discard = Obj::new();
    discard.insert("local", Value::Num(n("local") + n("both")));
    discard.insert("remote", Value::Num(n("remote") + n("both")));
    let mut q = Obj::new();
    q.insert("signature", Value::from(diff.signature.as_str()));
    q.insert("counts", counts);
    q.insert("kinds", kinds);
    q.insert("discard", Value::from(discard));
    q.insert("conflicts", Value::from(conflicts));
    q.insert("conflictsTotal", Value::Num(all_both.len() as f64));
    Value::from(q)
}

fn swap_pair(v: &Value, keep_both: bool) -> Value {
    // {local: x.remote, remote: x.local, both?: x.both}, keys in that order (object literal).
    let mut o = Obj::new();
    o.insert("local", v.get("remote").clone());
    o.insert("remote", v.get("local").clone());
    if keep_both {
        o.insert("both", v.get("both").clone());
    }
    Value::from(o)
}

/// flipQuestion: the same question from the other device's side.
pub fn flip_question(q: &Value) -> Value {
    if !q.truthy() {
        return Value::Null;
    }
    let mut out = q.clone();
    out.set("counts", swap_pair(q.get("counts"), true));
    out.set("kinds", swap_pair(q.get("kinds"), true));
    out.set("discard", swap_pair(q.get("discard"), false));
    let conflicts: Vec<Value> = q
        .get("conflicts")
        .as_arr()
        .map(|a| {
            a.iter()
                .map(|c| {
                    let mut n = c.clone();
                    let (l, r) = (c.get("local").clone(), c.get("remote").clone());
                    n.set("local", r);
                    n.set("remote", l);
                    n
                })
                .collect()
        })
        .unwrap_or_default();
    out.set("conflicts", Value::from(conflicts));
    if q.has("recent") {
        out.set("recent", flip_recent(q.get("recent")));
    }
    out
}

/// The other device's clock relative to this one: `offset` = other − this,
/// give or take `uncertainty` (half the round trip).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Clock {
    pub offset: f64,
    pub uncertainty: f64,
}

/// recentOf: which device was used more recently, in this device's clock.
/// `remote_at` is in the other device's clock.
pub fn recent_of(local_at: Option<f64>, remote_at: Option<f64>, clock: Option<Clock>, margin: f64) -> Value {
    let offset = clock.map(|c| c.offset).unwrap_or(0.0);
    let local = local_at.filter(|n| n.is_finite());
    let remote = match (remote_at.filter(|n| n.is_finite()), clock) {
        (Some(r), Some(_)) => Some(r - offset),
        _ => None,
    };
    let num = |n: Option<f64>| n.map(Value::Num).unwrap_or(Value::Null);
    let (winner, reason) = match (local, remote) {
        (Some(l), Some(r)) => {
            if (l - r).abs() < margin + clock.map(|c| c.uncertainty).unwrap_or(0.0) {
                (Value::Null, Value::from("close"))
            } else {
                (Value::from(if l > r { "local" } else { "remote" }), Value::Null)
            }
        }
        _ => (Value::Null, Value::from("missing")),
    };
    let mut o = Obj::new();
    o.insert("local", num(local));
    o.insert("remote", num(remote));
    o.insert("offset", Value::Num(offset));
    o.insert("winner", winner);
    o.insert("reason", reason);
    Value::from(o)
}

/// changeOrder (automatic sync): of an entity both devices changed, the side
/// that changed it later by each side's `m` (the other's in its own clock).
/// None when a time or the clock is missing, or the two are closer than
/// `margin` plus the clock's uncertainty.
pub fn change_order(local_at: Option<f64>, remote_at: Option<f64>, clock: Option<Clock>, margin: f64) -> Option<super::reconcile::Side> {
    let clock = clock.filter(|c| c.offset.is_finite())?;
    let l = local_at.filter(|n| n.is_finite())?;
    let r = remote_at.filter(|n| n.is_finite())? - clock.offset;
    if (l - r).abs() < margin + clock.uncertainty {
        return None;
    }
    Some(if l > r { super::reconcile::Side::Local } else { super::reconcile::Side::Remote })
}

/// Why an answer of "recently used first" is refused.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RecentRefused(pub &'static str);

impl RecentRefused {
    pub const MESSAGE: &'static str = "It is not certain which device was used more recently.";
}

/// resolveRecent: "recently used first" becomes "this device first" or "the
/// other first", by the question the user saw. Refused when that question
/// could not tell (RECENT_UNCERTAIN), or names another device than the one
/// the screen showed (RECENT_CHANGED). Other answers pass unchanged.
pub fn resolve_recent(raw: &Value, question: Option<&Value>) -> Result<Value, RecentRefused> {
    if raw.get("choice").as_str() != Some("merge-recent") {
        return Ok(raw.clone());
    }
    let winner = question.map(|q| q.get("recent").get("winner")).unwrap_or(&Value::Undefined);
    if !winner.truthy() {
        return Err(RecentRefused("RECENT_UNCERTAIN"));
    }
    let seen = raw.get("recentWinner");
    if !seen.is_undefined() && !super::entities::strict_eq(seen, winner) {
        return Err(RecentRefused("RECENT_CHANGED"));
    }
    let mut out = raw.clone();
    out.set("choice", Value::from(if winner.as_str() == Some("local") { "merge-local" } else { "merge-remote" }));
    out.set("via", Value::from("merge-recent"));
    Ok(out)
}

/// flipRecent: the same "which was used more recently", from the other device (its clock, its sides).
pub fn flip_recent(recent: &Value) -> Value {
    if !recent.truthy() {
        return if recent.is_nullish() { Value::Null } else { recent.clone() };
    }
    let offset = recent.get("offset");
    let shift = |at: &Value| -> Value {
        if at.is_nullish() {
            return Value::Null;
        }
        match (at, offset) {
            (Value::Num(a), Value::Num(o)) => Value::Num(a + o),
            _ => Value::Num(f64::NAN),
        }
    };
    let neg = match offset {
        Value::Num(o) => Value::Num(-o),
        _ => Value::Num(f64::NAN),
    };
    let winner = swap_side(recent.get("winner"));
    let mut o = Obj::new();
    o.insert("local", shift(recent.get("remote")));
    o.insert("remote", shift(recent.get("local")));
    o.insert("offset", neg);
    o.insert("winner", if winner.is_nullish() { Value::Null } else { winner });
    o.insert("reason", recent.get("reason").clone());
    Value::from(o)
}

fn swap_side(s: &Value) -> Value {
    match s.as_str() {
        Some("local") => "remote".into(),
        Some("remote") => "local".into(),
        _ => s.clone(),
    }
}

fn swap_choice(c: &str) -> Value {
    match c {
        "merge-local" => "merge-remote".into(),
        "merge-remote" => "merge-local".into(),
        "merge-recent" => "merge-recent".into(),
        "take-remote" => "take-local".into(),
        "take-local" => "take-remote".into(),
        "later" => "later".into(),
        _ => Value::Undefined,
    }
}

/// flipDecision: an answer given on the other device, turned to this side.
pub fn flip_decision(d: &Value) -> Value {
    if !d.truthy() {
        return Value::Null;
    }
    let mut picks = Obj::new();
    if let Some(p) = d.get("picks").as_obj() {
        for (id, pick) in p.iter() {
            picks.insert(id.clone(), swap_side(pick));
        }
    }
    let mut out = d.clone();
    let choice = d.get("choice").as_str().map(swap_choice).unwrap_or(Value::Undefined);
    if out.is_obj() {
        out.set("choice", choice);
        out.set("picks", Value::from(picks));
    }
    out
}

/// sanitizeDecision: only known choices; picks only for items offering them.
pub fn sanitize_decision(raw: &Value, question: Option<&Value>, now_ms: f64) -> Option<Value> {
    let choice = raw.get("choice").as_str()?;
    if !CHOICES.contains(&choice) {
        return None;
    }
    let signature = raw.get("signature").as_str()?;
    let mut picks = Obj::new();
    if choice == "merge-local" || choice == "merge-remote" {
        let allowed: Vec<(&str, &Value)> = question
            .and_then(|q| q.get("conflicts").as_arr())
            .map(|a| a.iter().filter_map(|c| c.get("id").as_str().map(|id| (id, c.get("choices")))).collect())
            .unwrap_or_default();
        if let Some(p) = raw.get("picks").as_obj() {
            for (id, pick) in p.iter() {
                let Some(ps) = pick.as_str() else { continue };
                if !PICKS.contains(&ps) {
                    continue;
                }
                // Map: the last conflict with that id wins.
                let ok = allowed.iter().rev().find(|(cid, _)| *cid == id.as_str()).map(|(_, ch)| ch.as_arr().map(|a| a.iter().any(|x| x.as_str() == Some(ps))).unwrap_or(false)).unwrap_or(false);
                if ok {
                    picks.insert(id.clone(), Value::from(ps));
                }
            }
        }
    }
    let at = match raw.get("at") {
        Value::Num(n) if n.is_finite() => *n,
        _ => now_ms,
    };
    let mut o = Obj::new();
    o.insert("signature", Value::from(signature));
    o.insert("choice", Value::from(choice));
    o.insert("picks", Value::from(picks));
    o.insert("at", Value::Num(at));
    // Kept so the history shows the user chose "recently used first".
    if raw.get("via").as_str() == Some("merge-recent") && (choice == "merge-local" || choice == "merge-remote") {
        o.insert("via", Value::from("merge-recent"));
    }
    Some(Value::from(o))
}

/// adoptBase: everything on the replaced side reads as unchanged; device rows keep their real base.
pub fn adopt_base(replaced: &Index, base: &Base) -> Base {
    let mut adopted = Base::new();
    for (id, e) in replaced.iter() {
        if let Some(h) = &e.h {
            if !is_quiet(id) {
                adopted.insert(id.clone(), h.clone());
            }
        }
    }
    for (id, h) in base.iter() {
        if is_quiet(id) {
            adopted.insert(id.clone(), h.clone());
        }
    }
    adopted
}
