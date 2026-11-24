//! Port of `server/node/sync/reconcile.cjs`: three-way reconciliation of two
//! entity indexes against the base both sides last agreed on. Works on
//! content hashes only. Iteration order follows Node's (`new Set([...local
//! keys, ...remote keys])`, `Set` insertion order for every output list) so
//! plans are identical, not just equivalent.

use super::index::{Entry, Index};
use indexmap::{IndexMap, IndexSet};

pub type Base = IndexMap<String, String>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Local,
    Remote,
}

impl Side {
    pub fn name(self) -> &'static str {
        match self {
            Side::Local => "local",
            Side::Remote => "remote",
        }
    }
    pub fn other(self) -> Side {
        match self {
            Side::Local => Side::Remote,
            Side::Remote => Side::Local,
        }
    }
    pub fn parse(s: &str) -> Option<Side> {
        match s {
            "local" => Some(Side::Local),
            "remote" => Some(Side::Remote),
            _ => None,
        }
    }
}

/// A user's pick for one entity: a side, or `both` (keep a copy).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pick {
    Local,
    Remote,
    Both,
}

impl Pick {
    pub fn parse(s: &str) -> Option<Pick> {
        match s {
            "local" => Some(Pick::Local),
            "remote" => Some(Pick::Remote),
            "both" => Some(Pick::Both),
            _ => None,
        }
    }
    pub fn name(self) -> &'static str {
        match self {
            Pick::Local => "local",
            Pick::Remote => "remote",
            Pick::Both => "both",
        }
    }
    fn side(self) -> Option<Side> {
        match self {
            Pick::Local => Some(Side::Local),
            Pick::Remote => Some(Side::Remote),
            Pick::Both => None,
        }
    }
}

/// The side that changed an entity later (automatic sync, decide::change_order);
/// None: cannot tell.
pub type OrderFn = std::sync::Arc<dyn Fn(&str) -> Option<Side> + Send + Sync>;

#[derive(Default, Clone)]
pub struct Opts {
    pub local_id: String,
    pub remote_id: String,
    pub prefer: Option<Side>,
    pub picks: IndexMap<String, Pick>,
    /// In place of comparing `t`; a None answer falls back to it and marks the conflict uncertain.
    pub order: Option<OrderFn>,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Conflict {
    pub id: String,
    pub kind: &'static str,
    pub winner: Option<Side>,
    /// The order of the two changes could not be told (automatic sync).
    pub uncertain: bool,
}

#[derive(Default, Debug, Clone)]
pub struct Changes {
    pub upsert: IndexSet<String>,
    pub remove: IndexSet<String>,
}

#[derive(Default, Debug, Clone)]
pub struct Plan {
    pub to_local: Changes,
    pub to_remote: Changes,
    /// (chat id, losing side)
    pub copies: Vec<(String, Side)>,
    /// (list id, side whose order goes first)
    pub merges: Vec<(String, Side)>,
    pub conflicts: Vec<Conflict>,
    pub skipped: Vec<String>,
}

fn hash_of<'a>(index: &'a Index, id: &str) -> Option<&'a str> {
    index.get(id).and_then(|e| e.h.as_deref())
}

fn t_of(index: &Index, id: &str) -> f64 {
    index.get(id).and_then(|e| e.t).unwrap_or(0.0)
}

pub fn reconcile(local: &Index, remote: &Index, base: &Base, opts: &Opts) -> Plan {
    let local_wins_ties = super::entities::js_cmp(&opts.local_id, &opts.remote_id) != std::cmp::Ordering::Greater;
    let skipped = find_shape_mismatches(local, remote);
    let mut plan = Plan::default();

    // (side, whether the order of the changes was uncertain)
    let newer_side = |id: &str| -> (Side, bool) {
        if let Some(p) = opts.prefer {
            return (p, false);
        }
        let mut uncertain = false;
        if let Some(order) = &opts.order {
            if let Some(side) = order(id) {
                return (side, false);
            }
            uncertain = true;
        }
        let lt = t_of(local, id);
        let rt = t_of(remote, id);
        if lt != rt {
            return (if lt > rt { Side::Local } else { Side::Remote }, uncertain);
        }
        (if local_wins_ties { Side::Local } else { Side::Remote }, uncertain)
    };

    let mut ids: IndexSet<&str> = IndexSet::with_capacity(local.len() + remote.len());
    ids.extend(local.keys().map(|k| k.as_str()));
    ids.extend(remote.keys().map(|k| k.as_str()));

    for id in ids {
        if skipped.contains(&group_of(id)) {
            continue;
        }
        let l = hash_of(local, id);
        let r = hash_of(remote, id);
        if l == r {
            continue;
        }
        let b = base.get(id).map(|s| s.as_str());
        let send = |plan: &mut Plan, winner: Side| match winner {
            Side::Local => plan.to_remote.upsert.insert(id.to_string()),
            Side::Remote => plan.to_local.upsert.insert(id.to_string()),
        };
        if l == b {
            if r.is_none() {
                plan.to_local.remove.insert(id.to_string());
            } else {
                plan.to_local.upsert.insert(id.to_string());
            }
        } else if r == b {
            if l.is_none() {
                plan.to_remote.remove.insert(id.to_string());
            } else {
                plan.to_remote.upsert.insert(id.to_string());
            }
        } else if l.is_none() || r.is_none() {
            let deleter = if l.is_none() { Side::Local } else { Side::Remote };
            if opts.picks.get(id).and_then(|p| p.side()) == Some(deleter) && !id.starts_with("char:") {
                match deleter {
                    Side::Local => plan.to_remote.remove.insert(id.to_string()),
                    Side::Remote => plan.to_local.remove.insert(id.to_string()),
                };
                plan.conflicts.push(Conflict { id: id.to_string(), kind: "delete-picked", winner: Some(deleter), uncertain: false });
                continue;
            }
            let winner = deleter.other();
            send(&mut plan, winner);
            plan.conflicts.push(Conflict { id: id.to_string(), kind: "edit-over-delete", winner: Some(winner), uncertain: false });
        } else if id.starts_with("list:") || id.starts_with("chats:") {
            plan.merges.push((id.to_string(), newer_side(id).0));
            plan.conflicts.push(Conflict { id: id.to_string(), kind: "order-merged", winner: None, uncertain: false });
        } else {
            let picked = opts.picks.get(id).and_then(|p| p.side());
            let (winner, uncertain) = match picked {
                Some(p) => (p, false),
                None => newer_side(id),
            };
            send(&mut plan, winner);
            if picked.is_some() {
                plan.conflicts.push(Conflict { id: id.to_string(), kind: "picked", winner: Some(winner), uncertain: false });
            } else if id.starts_with("chat:") {
                plan.copies.push((id.to_string(), winner.other()));
                plan.conflicts.push(Conflict { id: id.to_string(), kind: "chat-copy-kept", winner: Some(winner), uncertain });
            } else {
                plan.conflicts.push(Conflict { id: id.to_string(), kind: "newest-wins", winner: Some(winner), uncertain });
            }
        }
    }

    keep_parents_of_surviving_chats(local, remote, &mut plan);
    keep_chats_of_surviving_characters(local, remote, &mut plan);
    plan.skipped = skipped.into_iter().collect();
    plan
}

/// Entities that only make sense together: a top-level key, or a character.
pub fn group_of(id: &str) -> String {
    fn upto_colon(s: &str) -> &str {
        match s.find(':') {
            Some(i) => &s[..i],
            None => {
                // JS slice(5, -1): drop the last UTF-16 unit
                let mut end = s.len();
                if let Some(c) = s.chars().last() {
                    end -= c.len_utf8();
                }
                &s[..end]
            }
        }
    }
    if let Some(k) = id.strip_prefix("root:") {
        return format!("key:{k}");
    }
    if let Some(k) = id.strip_prefix("list:") {
        return format!("key:{k}");
    }
    if let Some(k) = id.strip_prefix("item:") {
        return format!("key:{}", upto_colon(k));
    }
    if let Some(k) = id.strip_prefix("char:") {
        return format!("cha:{k}");
    }
    if let Some(k) = id.strip_prefix("chats:") {
        return format!("cha:{k}");
    }
    if let Some(k) = id.strip_prefix("chat:") {
        return format!("cha:{}", upto_colon(k));
    }
    format!("key:{id}")
}

fn present(index: &Index, id: &str) -> bool {
    hash_of(index, id).is_some()
}

/// Groups the two sides split differently (damaged data) are left untouched.
pub fn find_shape_mismatches(local: &Index, remote: &Index) -> IndexSet<String> {
    let mut skipped: IndexSet<String> = IndexSet::new();
    let check = |a: &Index, b: &Index, skipped: &mut IndexSet<String>| {
        for (id, entry) in a.iter() {
            if entry.h.is_none() {
                continue;
            }
            if let Some(key) = id.strip_prefix("root:") {
                if present(b, &format!("list:{key}")) {
                    skipped.insert(if key == "characters" { "key:characters".into() } else { format!("key:{key}") });
                }
            } else if let Some(key) = id.strip_prefix("list:") {
                if let Some(other) = b.get(id.as_str()) {
                    if other.h.is_some() {
                        if let (Some(Some(ef)), Some(Some(of))) = (&entry.f, &other.f) {
                            if !ef.is_empty() && !of.is_empty() && ef != of {
                                skipped.insert(format!("key:{key}"));
                            }
                        }
                    }
                }
            } else if let Some(cha) = id.strip_prefix("char:") {
                let chats = format!("chats:{cha}");
                if present(b, id) && present(a, &chats) != present(b, &chats) {
                    skipped.insert(format!("cha:{cha}"));
                }
            }
        }
    };
    check(local, remote, &mut skipped);
    check(remote, local, &mut skipped);
    if skipped.contains("key:characters") {
        for index in [local, remote] {
            for id in index.keys() {
                let g = group_of(id);
                if g.starts_with("cha:") {
                    skipped.insert(g);
                }
            }
        }
    }
    skipped
}

fn sides<'a>(plan: &'a mut Plan, side: Side) -> (&'a mut IndexSet<String>, &'a mut IndexSet<String>) {
    // (removals this side is about to receive, the other side's restore set)
    match side {
        Side::Local => (&mut plan.to_local.remove, &mut plan.to_remote.upsert),
        Side::Remote => (&mut plan.to_remote.remove, &mut plan.to_local.upsert),
    }
}

fn keep_parents_of_surviving_chats(local: &Index, remote: &Index, plan: &mut Plan) {
    for side in [Side::Local, Side::Remote] {
        let (own, other) = match side {
            Side::Local => (local, remote),
            Side::Remote => (remote, local),
        };
        let doomed: Vec<String> = {
            let (removals, _) = sides(plan, side);
            removals.iter().filter_map(|id| id.strip_prefix("char:").map(str::to_string)).collect()
        };
        for cha in doomed {
            let prefix = format!("chat:{cha}:");
            let group = format!("cha:{cha}");
            let (removals, restore) = sides(plan, side);
            if !restore.iter().any(|id| id.starts_with(&prefix)) {
                continue;
            }
            for id in own.keys() {
                if group_of(id) != group || !present(own, id) {
                    continue;
                }
                removals.shift_remove(id.as_str());
                if !present(other, id) {
                    restore.insert(id.clone());
                }
            }
            plan.conflicts.push(Conflict { id: format!("char:{cha}"), kind: "edit-over-delete", winner: Some(side), uncertain: false });
        }
    }
}

fn keep_chats_of_surviving_characters(local: &Index, remote: &Index, plan: &mut Plan) {
    let conflicts: Vec<Conflict> = plan.conflicts.clone();
    for c in conflicts {
        if c.kind != "edit-over-delete" || !c.id.starts_with("char:") {
            continue;
        }
        let Some(winner) = c.winner else { continue };
        let (own, other) = match winner {
            Side::Local => (local, remote),
            Side::Remote => (remote, local),
        };
        let group = format!("cha:{}", &c.id[5..]);
        let (removals, restore) = sides(plan, winner);
        for member in own.keys() {
            if group_of(member) != group || !present(own, member) {
                continue;
            }
            removals.shift_remove(member.as_str());
            if !present(other, member) {
                restore.insert(member.clone());
            }
        }
    }
}

/// mergeOrders: the newer side's order, then whatever only the older side lists.
pub fn merge_orders(first: &crate::value::Value, second: &crate::value::Value) -> crate::value::Value {
    use crate::value::{Obj, Value};
    let mut order: Vec<Value> = Vec::new();
    let mut seen: Vec<Value> = Vec::new();
    let mut seen_str: std::collections::HashSet<String> = std::collections::HashSet::new();
    for list in [first.get("order"), second.get("order")] {
        let Some(items) = list.as_arr() else {
            // `[...(x?.order ?? [])]`: a non-iterable order throws in Node; treat as empty.
            continue;
        };
        for key in items.iter() {
            let fresh = match key.as_str() {
                Some(s) => seen_str.insert(s.to_string()),
                None => {
                    if seen.iter().any(|s| same_value_zero(s, key)) {
                        false
                    } else {
                        seen.push(key.clone());
                        true
                    }
                }
            };
            if fresh {
                order.push(key.clone());
            }
        }
    }
    let field = [first.get("field"), second.get("field")].into_iter().find(|f| !f.is_nullish()).cloned().unwrap_or(Value::Null);
    let mut o = Obj::with_capacity(2);
    o.insert("field", field);
    o.insert("order", Value::from(order));
    Value::from(o)
}

fn same_value_zero(a: &crate::value::Value, b: &crate::value::Value) -> bool {
    use crate::value::Value;
    match (a, b) {
        (Value::Num(x), Value::Num(y)) => x == y || (x.is_nan() && y.is_nan()),
        _ => super::entities::strict_eq(a, b),
    }
}

impl Entry {
    pub fn live(&self) -> bool {
        self.h.is_some()
    }
}
