//! Port of `server/node/sync/session.cjs`: one sync pass between this device
//! (`local`) and another (`remote`), both behind [`SyncSide`] so `remote` can
//! be an in-memory store in tests and an HTTP client in the server.

use super::decide;
use super::index::Index;
use super::reconcile::{find_shape_mismatches, merge_orders, reconcile, Base, Conflict, Opts, Pick, Side};
use super::store::{ApplyResult, Change, IndexResult, Upsert};
use crate::value::{Obj, Value};
use indexmap::{IndexMap, IndexSet};
use std::future::Future;

pub const MAX_ATTEMPTS: u32 = 4;
pub const FIRST_SYNC_MODES: [&str; 4] = ["adopt-remote", "adopt-local", "merge-local", "merge-remote"];

#[derive(Debug, Clone, Default)]
pub struct SyncError {
    pub message: String,
    pub code: Option<String>,
    /// Network-level failure (Node `isOffline`): timeouts, refused connections, fetch failures.
    pub offline: bool,
    pub status: Option<u16>,
    /// SYNC_NOT_READY: which side's screens refused ("local" | "remote").
    pub side: Option<String>,
}

impl SyncError {
    pub fn new(message: impl Into<String>) -> SyncError {
        SyncError { message: message.into(), ..Default::default() }
    }
    pub fn coded(message: impl Into<String>, code: &str) -> SyncError {
        SyncError { message: message.into(), code: Some(code.into()), ..Default::default() }
    }
    pub fn offline(message: impl Into<String>) -> SyncError {
        SyncError { message: message.into(), offline: true, ..Default::default() }
    }
}

impl std::fmt::Display for SyncError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl From<String> for SyncError {
    fn from(m: String) -> Self {
        SyncError::new(m)
    }
}

pub trait SyncSide: Sync {
    fn index(&self) -> impl Future<Output = Result<IndexResult, SyncError>> + Send;
    /// Recheck an automatic exchange after reading the entities. An earlier
    /// version probe can predate a switch to asking before each sync.
    fn check_automatic(&self) -> impl Future<Output = Result<(), SyncError>> + Send {
        std::future::ready(Ok(()))
    }
    fn entities(&self, ids: Vec<String>) -> impl Future<Output = Result<IndexMap<String, Value>, SyncError>> + Send;
    fn apply(&self, change: Change) -> impl Future<Output = Result<ApplyResult, SyncError>> + Send;
    fn set_base(&self, peer: &str, base: Base) -> impl Future<Output = Result<(), SyncError>> + Send;
}

/// The local side also keeps the bases.
pub trait LocalSide: SyncSide {
    fn get_base(&self, peer: &str) -> impl Future<Output = Option<Base>> + Send;
}

pub struct SyncOpts<'a> {
    pub first_sync: Option<String>,
    pub copy_label: Box<dyn Fn() -> String + Send + Sync + 'a>,
    pub device_names: IndexMap<String, String>,
    pub now: Option<Box<dyn Fn() -> f64 + Send + Sync + 'a>>,
    pub on_progress: Box<dyn Fn(&str, f64, f64) + Send + Sync + 'a>,
    pub ask: bool,
    pub decision: Option<Value>,
    pub stopped: Box<dyn Fn() -> bool + Send + Sync + 'a>,
    /// Automatic sync (0.6.0): Some(margin) — where both changed, the side
    /// that changed it later wins (decide::change_order).
    pub auto: Option<f64>,
    /// Asked right before each side writes (this side directly, the other
    /// through apply's requireReady); false aborts with SYNC_NOT_READY.
    pub ready: Option<std::sync::Arc<dyn Fn() -> bool + Send + Sync>>,
    /// Other clock − this clock. None: same clock (tests); Some(None): not
    /// known, `m` times are not carried.
    pub clock: Option<Option<decide::Clock>>,
}

impl<'a> Default for SyncOpts<'a> {
    fn default() -> Self {
        SyncOpts {
            first_sync: None,
            copy_label: Box::new(|| "충돌 사본".to_string()),
            device_names: IndexMap::new(),
            now: None,
            on_progress: Box::new(|_, _, _| {}),
            ask: false,
            decision: None,
            stopped: Box::new(|| false),
            auto: None,
            ready: None,
            clock: None,
        }
    }
}

#[derive(Debug, Clone)]
pub struct Report {
    pub peer: String,
    pub snapshots: (Option<String>, Option<String>),
    pub peer_revision: String,
    pub pulled: usize,
    pub pushed: usize,
    pub removed_here: usize,
    pub removed_there: usize,
    pub conflicts: Vec<Conflict>,
    pub skipped: Vec<String>,
    pub diverged: usize,
    pub attempts: u32,
    pub auto: bool,
    /// Of `pulled`, other devices' "what I had open" rows (no reload needed).
    pub rows_pulled: usize,
    /// Conflicts whose order could not be told (automatic sync).
    pub uncertain: usize,
    /// Conflict id -> name, for the history.
    pub names: IndexMap<String, String>,
}

#[derive(Debug, Clone)]
pub enum Outcome {
    /// Nothing applied; the user must answer.
    Question { peer: String, question: Value, stale: bool, attempts: u32 },
    /// Only device rows differ: nothing applied, nothing asked.
    Quiet { peer: String, attempts: u32 },
    Done(Report),
}

pub async fn sync_once<L: LocalSide, R: SyncSide>(local: &L, remote: &R, opts: &SyncOpts<'_>) -> Result<Outcome, SyncError> {
    let mut attempt = 1;
    loop {
        if let Some(mut out) = attempt_sync(local, remote, opts).await? {
            match &mut out {
                Outcome::Question { attempts, .. } | Outcome::Quiet { attempts, .. } => *attempts = attempt,
                Outcome::Done(r) => r.attempts = attempt,
            }
            return Ok(out);
        }
        if attempt >= MAX_ATTEMPTS {
            return Err(SyncError::coded("Data kept changing during sync; will retry later.", "SYNC_BUSY"));
        }
        attempt += 1;
    }
}

fn live_hashes(entries: &Index) -> Base {
    entries.iter().filter_map(|(id, e)| e.h.clone().map(|h| (id.clone(), h))).collect()
}

fn expectation(index: &Index, upserts: &IndexMap<String, Upsert>, removes: &[String]) -> IndexMap<String, Option<String>> {
    let mut expect = IndexMap::new();
    for id in upserts.keys().chain(removes.iter()) {
        expect.insert(id.clone(), index.get(id.as_str()).and_then(|e| e.h.clone()));
    }
    expect
}

async fn ask<L: LocalSide, R: SyncSide>(diff: &decide::Diff, li: &IndexResult, ri: &IndexResult, local: &L, remote: &R, stale: bool) -> Result<Option<Outcome>, SyncError> {
    let (lw, rw) = decide::question_wants(diff);
    let (lv, rv) = tokio::join!(
        async { if lw.is_empty() { Ok(IndexMap::new()) } else { local.entities(lw).await } },
        async { if rw.is_empty() { Ok(IndexMap::new()) } else { remote.entities(rw).await } }
    );
    let question = decide::build_question(diff, &li.entries, &ri.entries, &lv?, &rv?);
    Ok(Some(Outcome::Question { peer: ri.device_id.clone(), question, stale, attempts: 0 }))
}

async fn attempt_sync<L: LocalSide, R: SyncSide>(local: &L, remote: &R, opts: &SyncOpts<'_>) -> Result<Option<Outcome>, SyncError> {
    let progress = &opts.on_progress;
    progress("compare", 0.0, 1.0);
    let (li, ri) = tokio::join!(local.index(), remote.index());
    let (li, ri) = (li?, ri?);
    let mut base = local.get_base(&ri.device_id).await;
    let base_existed = base.is_some();
    let original_base = base.clone();
    let mut prefer: Option<Side> = None;
    let mut picks: IndexMap<String, Pick> = IndexMap::new();
    let mut decided_prefer: Option<Side> = None;
    if let Some(b) = base.as_ref().filter(|_| opts.ask || opts.decision.is_some()) {
        let skipped = find_shape_mismatches(&li.entries, &ri.entries);
        let diff = decide::classify(&li.entries, &ri.entries, b, &skipped);
        if !diff.items.is_empty() {
            let Some(decision) = opts.decision.as_ref() else { return ask(&diff, &li, &ri, local, remote, false).await };
            if decision.get("signature").as_str() != Some(diff.signature.as_str()) {
                return ask(&diff, &li, &ri, local, remote, true).await;
            }
            match decision.get("choice").as_str() {
                Some(c @ ("merge-local" | "merge-remote")) => {
                    decided_prefer = Some(if c == "merge-local" { Side::Local } else { Side::Remote });
                    if let Some(p) = decision.get("picks").as_obj() {
                        for (id, pick) in p.iter() {
                            if let Some(pk) = pick.as_str().and_then(Pick::parse) {
                                picks.insert(id.to_string(), pk);
                            }
                        }
                    }
                }
                Some("take-remote") => base = Some(decide::adopt_base(&li.entries, b)),
                Some("take-local") => base = Some(decide::adopt_base(&ri.entries, b)),
                _ => return ask(&diff, &li, &ri, local, remote, false).await,
            }
        } else if !diff.quiet.is_empty() && opts.decision.is_none() {
            return Ok(Some(Outcome::Quiet { peer: ri.device_id.clone(), attempts: 0 }));
        }
    }
    let base = match base {
        Some(b) => b,
        None => {
            let mode = opts.first_sync.as_deref().filter(|m| FIRST_SYNC_MODES.contains(m));
            match mode {
                None => return Err(SyncError::coded("These devices have never synced; choose how to combine their data.", "FIRST_SYNC_CHOICE_REQUIRED")),
                Some("adopt-remote") => live_hashes(&li.entries),
                Some("adopt-local") => live_hashes(&ri.entries),
                Some(m) => {
                    prefer = Some(if m == "merge-local" { Side::Local } else { Side::Remote });
                    Base::new()
                }
            }
        }
    };

    // First sync merge: the preferred side's entries all read as newer.
    let stamped = |index: &Index, side: Side| -> Index {
        match prefer {
            Some(p) => index
                .iter()
                .map(|(id, e)| {
                    let mut e = e.clone();
                    e.t = Some(if side == p { 1.0 } else { 0.0 });
                    (id.clone(), e)
                })
                .collect(),
            None => index.clone(),
        }
    };
    let clock: Option<decide::Clock> = match opts.clock {
        None => Some(decide::Clock { offset: 0.0, uncertainty: 0.0 }),
        Some(c) => c,
    };
    let order: Option<super::reconcile::OrderFn> = match opts.auto {
        Some(margin) if prefer.is_none() => {
            let lm: IndexMap<String, f64> = li.entries.iter().filter_map(|(id, e)| e.m.map(|m| (id.clone(), m))).collect();
            let rm: IndexMap<String, f64> = ri.entries.iter().filter_map(|(id, e)| e.m.map(|m| (id.clone(), m))).collect();
            Some(std::sync::Arc::new(move |id: &str| decide::change_order(lm.get(id).copied(), rm.get(id).copied(), clock, margin)))
        }
        _ => None,
    };
    let ropts = Opts { local_id: li.device_id.clone(), remote_id: ri.device_id.clone(), prefer: decided_prefer, picks, order };
    let plan = if prefer.is_some() {
        reconcile(&stamped(&li.entries, Side::Local), &stamped(&ri.entries, Side::Remote), &base, &ropts)
    } else {
        reconcile(&li.entries, &ri.entries, &base, &ropts)
    };

    let mut need_local: IndexSet<String> = plan.to_remote.upsert.clone();
    let mut need_remote: IndexSet<String> = plan.to_local.upsert.clone();
    for (id, _) in &plan.merges {
        need_local.insert(id.clone());
        need_remote.insert(id.clone());
    }
    for (id, loser) in &plan.copies {
        match loser {
            Side::Local => need_local.insert(id.clone()),
            Side::Remote => need_remote.insert(id.clone()),
        };
    }
    progress("compare", 1.0, 1.0);
    let wanted = (need_local.len() + need_remote.len()) as f64;
    progress("transfer", 0.0, wanted);
    let lf = async {
        if need_local.is_empty() {
            Ok(IndexMap::new())
        } else {
            local.entities(need_local.iter().cloned().collect()).await
        }
    };
    let rf = async {
        if need_remote.is_empty() {
            Ok(IndexMap::new())
        } else {
            remote.entities(need_remote.iter().cloned().collect()).await
        }
    };
    let (local_values, remote_values) = tokio::join!(lf, rf);
    let (local_values, remote_values) = (local_values?, remote_values?);
    progress("transfer", wanted, wanted);

    let time_of = |index: &IndexResult, id: &str| index.entries.get(id).and_then(|e| e.t);
    // When it really changed, converted to the receiving side's clock.
    let changed_of = |index: &IndexResult, id: &str| index.entries.get(id).and_then(|e| e.m);
    let in_local_clock = |m: Option<f64>| -> Option<f64> { clock.and_then(|c| m.filter(|m| m.is_finite()).map(|m| js_round(m - c.offset))) };
    let in_remote_clock = |m: Option<f64>| -> Option<f64> { clock.and_then(|c| m.filter(|m| m.is_finite()).map(|m| js_round(m + c.offset))) };
    let mut to_local: IndexMap<String, Upsert> = IndexMap::new();
    let mut to_remote: IndexMap<String, Upsert> = IndexMap::new();
    for id in &plan.to_local.upsert {
        let Some(v) = remote_values.get(id) else {
            return Ok(None);
        };
        to_local.insert(id.clone(), Upsert { v: v.clone(), t: time_of(&ri, id), m: in_local_clock(changed_of(&ri, id)) });
    }
    for id in &plan.to_remote.upsert {
        let Some(v) = local_values.get(id) else {
            return Ok(None);
        };
        to_remote.insert(id.clone(), Upsert { v: v.clone(), t: time_of(&li, id), m: in_remote_clock(changed_of(&li, id)) });
    }
    for (id, first) in &plan.merges {
        let (a, b) = if *first == Side::Local { (&local_values, &remote_values) } else { (&remote_values, &local_values) };
        let (Some(av), Some(bv)) = (a.get(id), b.get(id)) else {
            return Ok(None);
        };
        let merged = merge_orders(av, bv);
        let t = time_of(&li, id).unwrap_or(0.0).max(time_of(&ri, id).unwrap_or(0.0));
        let m = match (changed_of(&li, id).filter(|m| m.is_finite()), in_local_clock(changed_of(&ri, id))) {
            (Some(a), Some(b)) => Some(a.max(b)),
            (a, b) => a.or(b),
        };
        to_local.insert(id.clone(), Upsert { v: merged.clone(), t: Some(t), m });
        to_remote.insert(id.clone(), Upsert { v: merged, t: Some(t), m: in_remote_clock(m) });
    }
    for (id, loser) in &plan.copies {
        let values = if *loser == Side::Local { &local_values } else { &remote_values };
        let Some(chat) = values.get(id).filter(|c| c.truthy()) else {
            return Ok(None);
        };
        let loser_index = if *loser == Side::Local { &li } else { &ri };
        let winner_index = if *loser == Side::Local { &ri } else { &li };
        let loser_id = loser_index.device_id.clone();
        // Deterministic conflict copy UUID derived from (loser device, entity id,
        // loser hash, winner hash) so retrying after a partial apply is idempotent
        // and never produces duplicate conflict copies.
        let loser_hash = loser_index.entries.get(id.as_str()).and_then(|e| e.h.as_deref()).unwrap_or("");
        let winner_hash = winner_index.entries.get(id.as_str()).and_then(|e| e.h.as_deref()).unwrap_or("");
        let copy_id = {
            use sha2::{Digest, Sha256};
            let mut h = Sha256::new();
            h.update(b"risupost-conflict-copy-v1\0");
            h.update(loser_id.as_bytes());
            h.update([0]);
            h.update(id.as_bytes());
            h.update([0]);
            h.update(loser_hash.as_bytes());
            h.update([0]);
            h.update(winner_hash.as_bytes());
            let mut b = [0u8; 16];
            b.copy_from_slice(&h.finalize()[..16]);
            b[6] = (b[6] & 0x0f) | 0x50;
            b[8] = (b[8] & 0x3f) | 0x80;
            uuid::Uuid::from_bytes(b).to_string()
        };
        let label = (opts.copy_label)();
        let colon = id.rfind(':').unwrap();
        let from = opts.device_names.get(&loser_id).filter(|n| !n.is_empty()).cloned().unwrap_or(loser_id);
        let mut marker = Obj::new();
        marker.insert("of", Value::from(&id[colon + 1..]));
        marker.insert("from", Value::from(from));
        marker.insert("at", Value::Num(opts.now.as_ref().map(|n| n()).unwrap_or_else(|| crate::auth::now_ms() as f64)));
        let name = chat.get("name");
        let name = if name.is_nullish() { String::new() } else { crate::jsjson::to_js_string(name) };
        let mut copy = match chat {
            Value::Obj(o) => (**o).clone(),
            _ => Obj::new(),
        };
        copy.insert("id", Value::from(copy_id.as_str()));
        copy.insert("name", Value::from(format!("{name} ({label})").trim_matches(is_js_trim).to_string()));
        copy.insert("syncConflict", Value::from(marker));
        let copy = Value::from(copy);
        let entity_id = format!("{}:{copy_id}", &id[..colon]);
        let t = time_of(loser_index, id);
        // The copy holds the loser's version: it last changed when that did.
        let m = if *loser == Side::Local { changed_of(&li, id) } else { in_local_clock(changed_of(&ri, id)) };
        to_local.insert(entity_id.clone(), Upsert { v: copy.clone(), t, m });
        to_remote.insert(entity_id, Upsert { v: copy, t, m: in_remote_clock(m) });
    }

    progress("apply", 0.0, 2.0);
    let stop_if_resting = || -> Result<(), SyncError> {
        if (opts.stopped)() {
            return Err(SyncError::coded("This device is resting.", "SYNC_PAUSED"));
        }
        Ok(())
    };
    // A character's lastInteraction (left out of its hash) goes along with
    // whatever of that character this pass moves: both sides keep the later.
    let cha_of = |id: &str| -> Option<String> {
        if let Some(c) = id.strip_prefix("char:") {
            return Some(c.to_string());
        }
        if let Some(c) = id.strip_prefix("chats:") {
            return Some(c.to_string());
        }
        let rest = id.strip_prefix("chat:")?;
        Some(rest[..rest.find(':').unwrap_or(rest.len())].to_string())
    };
    let mut touched: IndexSet<String> = IndexSet::new();
    for id in to_local.keys().chain(to_remote.keys()) {
        if let Some(c) = cha_of(id) {
            touched.insert(c);
        }
    }
    let mut last_interaction: IndexMap<String, f64> = IndexMap::new();
    for cha in &touched {
        let id = format!("char:{cha}");
        let times = [li.entries.get(&id).and_then(|e| e.l), ri.entries.get(&id).and_then(|e| e.l)];
        if let Some(at) = times.into_iter().flatten().filter(|n| n.is_finite()).reduce(f64::max) {
            last_interaction.insert(cha.clone(), at);
        }
    }
    let not_ready = |side: &str| {
        let mut e = SyncError::coded("Both devices must be on the home or sync screen.", "SYNC_NOT_READY");
        e.side = Some(side.to_string());
        e
    };
    stop_if_resting()?;
    let remove_remote: Vec<String> = plan.to_remote.remove.iter().cloned().collect();
    let remove_local: Vec<String> = plan.to_local.remove.iter().cloned().collect();
    let pushed = to_remote.len();
    let pulled = to_local.len();
    let rows_pulled = to_local.keys().filter(|id| id.starts_with("device:")).count();
    let remote_wrote = !to_remote.is_empty() || !remove_remote.is_empty();
    let local_wrote = !to_local.is_empty() || !remove_local.is_empty();
    if opts.auto.is_some() && (local_wrote || remote_wrote) {
        remote.check_automatic().await?;
        local.check_automatic().await?;
        stop_if_resting()?;
    }
    if opts.ready.as_ref().is_some_and(|ready| !ready()) {
        return Err(not_ready("local"));
    }
    if remote_wrote {
        let remote_change = Change {
            expect: expectation(&ri.entries, &to_remote, &remove_remote),
            upserts: to_remote,
            removes: remove_remote.clone(),
            guard: None,
            require_ready: opts.ready.is_some(),
            last_interaction: last_interaction.clone(),
        };
        let remote_result = remote.apply(remote_change).await?;
        if remote_result.refused.as_deref() == Some("screen") {
            return Err(not_ready("remote"));
        }
        if !remote_result.ok {
            return Ok(None);
        }
    }
    progress("apply", 1.0, 2.0);
    stop_if_resting()?;
    if local_wrote {
        let guard: Option<super::store::Guard> = opts.ready.clone().map(|r| Box::new(move || r()) as super::store::Guard);
        let local_change = Change {
            expect: expectation(&li.entries, &to_local, &remove_local),
            upserts: to_local,
            removes: remove_local.clone(),
            guard,
            require_ready: false,
            last_interaction,
        };
        let local_result = local.apply(local_change).await?;
        if local_result.refused.as_deref() == Some("screen") {
            return Err(not_ready("local"));
        }
        if !local_result.ok {
            return Ok(None);
        }
    }
    progress("apply", 2.0, 2.0);

    let (updated_local, updated_remote) = match (local_wrote, remote_wrote) {
        (true, true) => {
            let (l, r) = tokio::join!(local.index(), remote.index());
            (Some(l?), Some(r?))
        }
        (true, false) => (Some(local.index().await?), None),
        (false, true) => (None, Some(remote.index().await?)),
        (false, false) => (None, None),
    };
    let after = updated_local.as_ref().unwrap_or(&li);
    let remote_after = updated_remote.as_ref().unwrap_or(&ri);
    // An unrelated edit can land between the initial index and apply. Forgetting
    // a divergent key's base would turn a deletion into an insertion next pass.
    // Only a hash observed on both sides (or their previous base) is evidence
    // of agreement. Never use the synthetic base from a first-sync choice.
    let carry_divergence = |id: &str, agreed: &mut Base| {
        let l = li.entries.get(id).and_then(|e| e.h.as_ref());
        let r = ri.entries.get(id).and_then(|e| e.h.as_ref());
        let common = if l == r { l } else { original_base.as_ref().and_then(|base| base.get(id)) };
        if let Some(h) = common {
            agreed.insert(id.to_string(), h.clone());
        }
    };
    let mut agreed = Base::new();
    let mut diverged = 0;
    for (id, e) in after.entries.iter() {
        let Some(h) = &e.h else { continue };
        if remote_after.entries.get(id.as_str()).and_then(|r| r.h.as_ref()) == Some(h) {
            agreed.insert(id.clone(), h.clone());
        } else {
            carry_divergence(id, &mut agreed);
            diverged += 1;
        }
    }
    for (id, e) in remote_after.entries.iter() {
        if e.h.is_some() && after.entries.get(id.as_str()).and_then(|x| x.h.as_ref()).is_none() {
            carry_divergence(id, &mut agreed);
            diverged += 1;
        }
    }
    let base_unchanged = base_existed && !local_wrote && !remote_wrote && original_base.as_ref() == Some(&agreed);
    if !base_unchanged {
        let (lb, rb) = tokio::join!(
            local.set_base(&remote_after.device_id, agreed.clone()),
            remote.set_base(&after.device_id, agreed),
        );
        lb?;
        rb?;
    }

    // Names for the history: what was settled which way, in words.
    let mut names = IndexMap::new();
    for c in &plan.conflicts {
        let preferred = if c.winner == Some(Side::Remote) { &remote_values } else { &local_values };
        let value = preferred.get(&c.id).or_else(|| local_values.get(&c.id)).or_else(|| remote_values.get(&c.id));
        if let Some(v) = value {
            let name = decide::name_of(&c.id, Some(v));
            if !name.is_empty() {
                names.insert(c.id.clone(), name);
            }
        }
    }
    let uncertain = plan.conflicts.iter().filter(|c| c.uncertain).count();

    Ok(Some(Outcome::Done(Report {
        peer: remote_after.device_id.clone(),
        snapshots: (after.snapshot.clone(), remote_after.snapshot.clone()),
        peer_revision: remote_after.rev.clone(),
        pulled,
        pushed,
        removed_here: remove_local.len(),
        removed_there: remove_remote.len(),
        conflicts: plan.conflicts,
        skipped: plan.skipped,
        diverged,
        attempts: 0,
        auto: opts.auto.is_some(),
        rows_pulled,
        uncertain,
        names,
    })))
}

/// Math.round: halves round toward +Infinity.
fn js_round(n: f64) -> f64 {
    (n + 0.5).floor()
}

fn is_js_trim(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\u{0B}' | '\u{0C}' | '\r' | ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'..='\u{200A}' | '\u{2028}' | '\u{2029}' | '\u{202F}' | '\u{205F}' | '\u{3000}' | '\u{FEFF}')
}

/// Conflict list as the report / history JSON carries it.
pub fn conflicts_to_value(conflicts: &[Conflict]) -> Value {
    Value::from(
        conflicts
            .iter()
            .map(|c| {
                let mut o = Obj::new();
                o.insert("id", Value::from(c.id.as_str()));
                o.insert("kind", Value::from(c.kind));
                if let Some(w) = c.winner {
                    o.insert("winner", Value::from(w.name()));
                }
                if c.uncertain {
                    o.insert("uncertain", Value::Bool(true));
                }
                Value::from(o)
            })
            .collect::<Vec<_>>(),
    )
}
