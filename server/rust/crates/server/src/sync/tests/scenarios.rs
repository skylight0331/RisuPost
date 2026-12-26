//! Whole passes between in-memory devices: the Node fixture passes replayed
//! (same reports, questions and resulting databases), and ports of the
//! scenario tests in sync.test.ts / local-data.test.ts / setup-bundles.test.ts
//! / blobs.test.ts.

use super::super::blobs::{self, sync_blobs, BlobSide, Kind, LocalBlobs};
use super::super::entities::hash_value;
use super::super::index::Index;
use super::super::local_data::{self, MemoryLocal};
use super::super::reconcile::Base;
use super::super::session::{conflicts_to_value, sync_once, LocalSide, Outcome, SyncError, SyncOpts, SyncSide};
use super::super::store::{self, ApplyResult, Change, Host, IndexResult, MemoryHost};
use crate::jsobj;
use crate::value::{Obj, Value};
use indexmap::IndexMap;
use std::sync::atomic::{AtomicI64, Ordering};
use std::sync::{Arc, Mutex};

// ── devices ──

struct Dev<H: Host + Send> {
    host: Mutex<H>,
}

impl<H: Host + Send> SyncSide for Dev<H> {
    async fn index(&self) -> Result<IndexResult, SyncError> {
        store::index(&mut *self.host.lock().unwrap()).map_err(SyncError::new)
    }
    async fn entities(&self, ids: Vec<String>) -> Result<IndexMap<String, Value>, SyncError> {
        store::entities(&mut *self.host.lock().unwrap(), &ids).map_err(SyncError::new)
    }
    async fn apply(&self, change: Change) -> Result<ApplyResult, SyncError> {
        store::apply(&mut *self.host.lock().unwrap(), change).map_err(SyncError::new)
    }
    async fn set_base(&self, peer: &str, base: Base) -> Result<(), SyncError> {
        store::set_base(&mut *self.host.lock().unwrap(), peer, &base);
        Ok(())
    }
}

impl<H: Host + Send> LocalSide for Dev<H> {
    async fn get_base(&self, peer: &str) -> Option<Base> {
        store::get_base(&mut *self.host.lock().unwrap(), peer)
    }
}

type Clock = Arc<AtomicI64>;

fn dev(id: &str, db: Value, clock: &Clock) -> Dev<MemoryHost> {
    Dev { host: Mutex::new(MemoryHost::new(id, db, clock.clone())) }
}

impl Dev<MemoryHost> {
    fn db(&self) -> Value {
        self.host.lock().unwrap().db.clone()
    }
    fn edit(&self, path: &[&str], f: impl FnOnce(&mut Value)) {
        edit(&mut self.host.lock().unwrap().db, path, f)
    }
}

/// Mutate the value at `path` (object keys / array indexes; "-1" = last).
fn edit(root: &mut Value, path: &[&str], f: impl FnOnce(&mut Value)) {
    let mut cur = root;
    for seg in path {
        cur = match cur {
            Value::Arr(_) => {
                let a = cur.arr_mut().unwrap();
                let i = if *seg == "-1" { a.len() - 1 } else { seg.parse::<usize>().unwrap() };
                &mut a[i]
            }
            Value::Obj(_) => {
                let o = cur.obj_mut().unwrap();
                if !o.contains_key(seg) {
                    o.insert(*seg, Value::Undefined);
                }
                o.get_mut(seg).unwrap()
            }
            _ => panic!("cannot walk into {seg}"),
        };
    }
    f(cur)
}

fn push(v: &mut Value, item: Value) {
    v.arr_mut().unwrap().push(item);
}

fn j(text: &str) -> Value {
    crate::jsjson::parse(text.as_bytes()).unwrap()
}

fn s(v: &Value) -> String {
    crate::jsjson::stringify(v).unwrap_or_else(|| "undefined".into())
}

fn sample_db() -> Value {
    j(r#"{"temperature":80,"formatingOrder":["main","chats"],"botPresetsId":1,"botPresets":[{"name":"Default","temp":1},{"name":"Creative","temp":2}],"modules":[{"id":"m1","name":"Module one"}],
    "characters":[{"chaId":"alice","name":"Alice","desc":"first","chatPage":1,"chats":[{"id":"a1","name":"Chat 1","message":[{"role":"user","data":"hi"}]},{"id":"a2","name":"Chat 2","message":[]}]},
    {"chaId":"bob","name":"Bob","desc":"second","chatPage":0,"chats":[{"id":"b1","name":"Chat 1","message":[{"role":"char","data":"yo"}]}]}]}"#)
}

fn first(mode: &str) -> SyncOpts<'static> {
    SyncOpts { first_sync: Some(mode.into()), ..Default::default() }
}

fn report_json(o: &Outcome) -> Value {
    match o {
        Outcome::Done(r) => jsobj! {
            "peer" => r.peer.as_str(), "auto" => r.auto,
            "names" => Value::from(r.names.iter().fold(Obj::new(), |mut o, (k, v)| { o.insert(k.as_str(), Value::from(v.as_str())); o })),
            "uncertain" => r.uncertain as f64, "pulled" => r.pulled as f64, "rowsPulled" => r.rows_pulled as f64, "pushed" => r.pushed as f64, "removedHere" => r.removed_here as f64, "removedThere" => r.removed_there as f64,
            "conflicts" => conflicts_to_value(&r.conflicts), "skipped" => Value::from(r.skipped.iter().map(|x| Value::from(x.as_str())).collect::<Vec<_>>()),
            "diverged" => r.diverged as f64, "attempts" => r.attempts as f64,
        },
        Outcome::Question { peer, question, stale, attempts } => {
            let mut v = jsobj! {"peer" => peer.as_str(), "question" => question.clone()};
            if *stale {
                v.set("stale", Value::Bool(true));
            }
            v.set("attempts", Value::Num(*attempts as f64));
            v
        }
        Outcome::Quiet { peer, attempts } => jsobj! {"peer" => peer.as_str(), "quiet" => true, "attempts" => *attempts as f64},
    }
}

fn strip(v: &Value) -> Value {
    match v {
        Value::Obj(o) => {
            let mut out = Obj::new();
            for (k, x) in o.iter() {
                let x = match x {
                    Value::Num(n) if k.as_str() == "at" && *n > 1e12 => Value::from("NOW"),
                    _ => strip(x),
                };
                out.insert(k.clone(), x);
            }
            Value::from(out)
        }
        Value::Arr(a) => Value::from(a.iter().map(strip).collect::<Vec<_>>()),
        _ => v.clone(),
    }
}

fn scrub(db: &Value) -> String {
    let re = regex::Regex::new(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}").unwrap();
    let text = s(&strip(db));
    // Node's JSON.parse(JSON.stringify()) round trip of the scrubbed text.
    s(&j(&re.replace_all(&text, "UUID")))
}

fn json_of(j: &serde_json::Value) -> String {
    s(&crate::jsjson::from_serde(j))
}

async fn run(a: &Dev<MemoryHost>, b: &Dev<MemoryHost>, opts: &SyncOpts<'_>) -> Outcome {
    sync_once(a, b, opts).await.unwrap()
}

fn idx_now(d: &Dev<MemoryHost>) {
    store::index(&mut *d.host.lock().unwrap()).unwrap();
}

// ── Node fixture passes, replayed ──

#[tokio::test]
async fn fixture_passes_match_node() {
    let f: serde_json::Value = serde_json::from_str(include_str!("fixtures.json")).unwrap();
    let passes = f["passes"].as_array().unwrap();
    let want = |label: &str| -> Vec<serde_json::Value> { passes.iter().find(|p| p["label"] == label).unwrap()["log"].as_array().unwrap().clone() };
    let check = |label: &str, got: Vec<(String, String)>| {
        let w = want(label);
        assert_eq!(got.len(), w.len(), "{label}: steps");
        for (i, (kind, g)) in got.iter().enumerate() {
            let entry = &w[i];
            assert_eq!(entry[0].as_str().unwrap(), kind, "{label} step {i}");
            let ws = if kind == "dbs" || kind == "used" || kind == "m" { format!("{}|{}", json_of(&entry[1]), json_of(&entry[2])) } else { json_of(&entry[1]) };
            assert_eq!(g, &ws, "{label} step {i} ({kind})");
        }
    };

    // pair-adopt-then-edits
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let a = dev("A", sample_db(), &clock);
    let b = dev("B", Value::new_obj(), &clock);
    let mut log = Vec::new();
    log.push(("report".into(), s(&strip(&report_json(&run(&b, &a, &first("adopt-remote")).await)))));
    clock.store(2000, Ordering::SeqCst);
    a.edit(&["characters", "0", "chats", "0", "message"], |m| push(m, j(r#"{"role":"char","data":"from A"}"#)));
    b.edit(&["characters", "1", "desc"], |d| *d = "edited on B".into());
    b.edit(&["botPresets"], |p| push(p, j(r#"{"name":"Made on B"}"#)));
    a.edit(&["botPresets"], |p| push(p, j(r#"{"name":"Made on A"}"#)));
    log.push(("report".into(), s(&strip(&report_json(&run(&b, &a, &SyncOpts::default()).await)))));
    log.push(("dbs".into(), format!("{}|{}", scrub(&a.db()), scrub(&b.db()))));
    clock.store(3000, Ordering::SeqCst);
    a.edit(&["characters", "0", "chats", "0", "message"], |m| push(m, j(r#"{"role":"user","data":"A again"}"#)));
    idx_now(&a);
    clock.store(4000, Ordering::SeqCst);
    b.edit(&["characters", "0", "chats", "0", "message"], |m| push(m, j(r#"{"role":"user","data":"B again"}"#)));
    idx_now(&b);
    let mut names = IndexMap::new();
    names.insert("A".to_string(), "Phone".to_string());
    let opts = SyncOpts { device_names: names, now: Some(Box::new(|| 4242.0)), copy_label: Box::new(|| "conflict copy".into()), ..Default::default() };
    log.push(("report".into(), s(&strip(&report_json(&run(&b, &a, &opts).await)))));
    log.push(("dbs".into(), format!("{}|{}", scrub(&a.db()), scrub(&b.db()))));
    clock.store(5000, Ordering::SeqCst);
    a.edit(&["temperature"], |t| *t = Value::Num(10.0));
    idx_now(&a);
    clock.store(6000, Ordering::SeqCst);
    b.edit(&["temperature"], |t| *t = Value::Num(20.0));
    b.edit(&["modules"], |m| push(m, j(r#"{"id":"m2","name":"B mod"}"#)));
    idx_now(&b);
    let q = run(&a, &b, &SyncOpts { ask: true, ..Default::default() }).await;
    log.push(("question".into(), s(&strip(&report_json(&q)))));
    let Outcome::Question { question, .. } = &q else { panic!("expected a question") };
    let decision = jsobj! {"signature" => question.get("signature").clone(), "choice" => "merge-local", "picks" => jsobj!{"root:temperature" => "remote"}};
    log.push(("report".into(), s(&strip(&report_json(&run(&a, &b, &SyncOpts { decision: Some(decision), ..Default::default() }).await)))));
    log.push(("dbs".into(), format!("{}|{}", scrub(&a.db()), scrub(&b.db()))));
    check("pair-adopt-then-edits", log);

    // merge-first-sync
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let a = dev("A", sample_db(), &clock);
    let mut other = sample_db();
    other.set("temperature", Value::Num(55.0));
    other.set("characters", j(r#"[{"chaId":"carol","name":"Carol","chatPage":0,"chats":[{"id":"c1","name":"Chat 1","message":[]}]}]"#));
    let b = dev("B", other, &clock);
    let mut log = Vec::new();
    log.push(("report".into(), s(&strip(&report_json(&run(&a, &b, &first("merge-remote")).await)))));
    log.push(("dbs".into(), format!("{}|{}", scrub(&a.db()), scrub(&b.db()))));
    check("merge-first-sync", log);

    // auto-later-wins (0.6.0): dated by when each side's storage was written
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let wa: Clock = Arc::new(AtomicI64::new(1000));
    let wb: Clock = Arc::new(AtomicI64::new(1000));
    let a = dev("A", sample_db(), &clock);
    a.host.lock().unwrap().written = Some(wa.clone());
    let b = dev("B", Value::new_obj(), &clock);
    b.host.lock().unwrap().written = Some(wb.clone());
    run(&b, &a, &first("adopt-remote")).await;
    wb.store(20000, Ordering::SeqCst);
    clock.store(21000, Ordering::SeqCst);
    b.edit(&["temperature"], |t| *t = Value::Num(2.0));
    b.edit(&["characters", "0", "chats", "0", "message"], |m| push(m, j(r#"{"role":"user","data":"on B"}"#)));
    b.edit(&["characters", "1", "chatPage"], |p| *p = Value::Num(0.0));
    idx_now(&b);
    wa.store(10000, Ordering::SeqCst);
    clock.store(30000, Ordering::SeqCst);
    a.edit(&["temperature"], |t| *t = Value::Num(1.0));
    a.edit(&["characters", "0", "chats", "0", "message"], |m| push(m, j(r#"{"role":"user","data":"on A"}"#)));
    a.edit(&["characters", "1", "desc"], |d| *d = "only on A".into());
    idx_now(&a);
    let used = |d: &Dev<MemoryHost>| s(&store::last_used_at(&mut *d.host.lock().unwrap()).map(Value::Num).unwrap_or(Value::Null));
    let ms = |d: &Dev<MemoryHost>| {
        let ix = store::index(&mut *d.host.lock().unwrap()).unwrap();
        let re = regex::Regex::new(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}").unwrap();
        let mut v: Vec<(String, f64)> = ix.entries.iter().filter_map(|(k, e)| e.m.map(|m| (re.replace_all(k, "UUID").to_string(), m))).collect();
        v.sort_by(|x, y| super::super::entities::js_cmp(&x.0, &y.0));
        s(&Value::from(v.into_iter().map(|(k, m)| Value::from(vec![Value::from(k.as_str()), Value::Num(m)])).collect::<Vec<_>>()))
    };
    let mut log = Vec::new();
    log.push(("used".into(), format!("{}|{}", used(&a), used(&b))));
    let opts = SyncOpts {
        auto: Some(5000.0),
        clock: Some(Some(super::super::decide::Clock { offset: 100.0, uncertainty: 2.0 })),
        now: Some(Box::new(|| 4242.0)),
        copy_label: Box::new(|| "conflict copy".into()),
        ..Default::default()
    };
    log.push(("report".into(), s(&strip(&report_json(&run(&b, &a, &opts).await)))));
    log.push(("dbs".into(), format!("{}|{}", scrub(&a.db()), scrub(&b.db()))));
    log.push(("m".into(), format!("{}|{}", ms(&a), ms(&b))));
    log.push(("used".into(), format!("{}|{}", used(&a), used(&b))));
    wa.store(40000, Ordering::SeqCst);
    wb.store(41000, Ordering::SeqCst);
    clock.store(42000, Ordering::SeqCst);
    a.edit(&["temperature"], |t| *t = Value::Num(3.0));
    b.edit(&["temperature"], |t| *t = Value::Num(4.0));
    let opts = SyncOpts { auto: Some(5000.0), clock: Some(Some(super::super::decide::Clock { offset: 0.0, uncertainty: 0.0 })), ..Default::default() };
    log.push(("report".into(), s(&strip(&report_json(&run(&b, &a, &opts).await)))));
    log.push(("dbs".into(), format!("{}|{}", scrub(&a.db()), scrub(&b.db()))));
    check("auto-later-wins", log);

    // rows-apart (0.6.0): other devices' open-chat rows kept apart from the database
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let a = dev("A", sample_db(), &clock);
    a.host.lock().unwrap().rows = Some(IndexMap::new());
    let b = dev("B", Value::new_obj(), &clock);
    b.host.lock().unwrap().rows = Some(IndexMap::new());
    run(&b, &a, &first("adopt-remote")).await;
    let counts = |a: &Dev<MemoryHost>, b: &Dev<MemoryHost>| format!("{}|{}", a.host.lock().unwrap().writes, b.host.lock().unwrap().writes);
    let rows_of = |d: &Dev<MemoryHost>| {
        let h = d.host.lock().unwrap();
        let mut o = Obj::new();
        for (k, v) in h.rows.as_ref().unwrap() {
            o.insert(k.as_str(), v.clone());
        }
        s(&Value::from(o))
    };
    let mut log = Vec::new();
    clock.store(2000, Ordering::SeqCst);
    a.edit(&["risuPostDevices"], |d| *d = j(r#"{"A":{"chaId":"alice","chatId":"a1","at":2000}}"#));
    log.push(("report".into(), s(&strip(&report_json(&run(&b, &a, &SyncOpts::default()).await)))));
    log.push(("dbs".into(), format!("{}|{}", scrub(&a.db()), scrub(&b.db()))));
    log.push(("used".into(), counts(&a, &b)));
    log.push(("used".into(), format!("{}|{}", rows_of(&a), rows_of(&b))));
    clock.store(3000, Ordering::SeqCst);
    a.edit(&["risuPostDevices"], |d| *d = j(r#"{"A":{"chaId":"bob","chatId":"b1","at":3000}}"#));
    a.edit(&["temperature"], |t| *t = Value::Num(5.0));
    log.push(("report".into(), s(&strip(&report_json(&run(&b, &a, &SyncOpts::default()).await)))));
    log.push(("dbs".into(), format!("{}|{}", scrub(&a.db()), scrub(&b.db()))));
    log.push(("used".into(), counts(&a, &b)));
    log.push(("used".into(), format!("{}|{}", rows_of(&a), rows_of(&b))));
    check("rows-apart", log);

    // last-interaction (0.6.0)
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let a = dev("A", sample_db(), &clock);
    let b = dev("B", Value::new_obj(), &clock);
    run(&b, &a, &first("adopt-remote")).await;
    let mut log = Vec::new();
    clock.store(2000, Ordering::SeqCst);
    a.edit(&["characters", "0", "lastInteraction"], |v| *v = Value::Num(5000.0));
    log.push(("report".into(), s(&strip(&report_json(&run(&b, &a, &SyncOpts::default()).await)))));
    log.push(("dbs".into(), format!("{}|{}", scrub(&a.db()), scrub(&b.db()))));
    clock.store(3000, Ordering::SeqCst);
    b.edit(&["characters", "1", "lastInteraction"], |v| *v = Value::Num(9000.0));
    a.edit(&["characters", "1", "lastInteraction"], |v| *v = Value::Num(7000.0));
    a.edit(&["characters", "0", "chats", "0", "message"], |m| push(m, j(r#"{"role":"user","data":"sent on A"}"#)));
    a.edit(&["characters", "1", "chats", "0", "message"], |m| push(m, j(r#"{"role":"user","data":"and here"}"#)));
    log.push(("report".into(), s(&strip(&report_json(&run(&b, &a, &SyncOpts::default()).await)))));
    log.push(("dbs".into(), format!("{}|{}", scrub(&a.db()), scrub(&b.db()))));
    check("last-interaction", log);

    // deletions
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let a = dev("A", sample_db(), &clock);
    let b = dev("B", Value::new_obj(), &clock);
    run(&b, &a, &first("adopt-remote")).await;
    clock.store(2000, Ordering::SeqCst);
    a.edit(&["characters"], |c| c.arr_mut().unwrap().retain(|x| x.get("chaId").as_str() != Some("alice")));
    b.edit(&["characters", "0", "chats", "0", "message"], |m| push(m, j(r#"{"role":"user","data":"still talking"}"#)));
    b.edit(&["characters"], |c| c.arr_mut().unwrap().retain(|x| x.get("chaId").as_str() != Some("bob")));
    a.edit(&["modules"], |m| *m = Value::new_arr());
    let mut log = Vec::new();
    log.push(("report".into(), s(&strip(&report_json(&run(&b, &a, &SyncOpts::default()).await)))));
    log.push(("dbs".into(), format!("{}|{}", scrub(&a.db()), scrub(&b.db()))));
    clock.store(3000, Ordering::SeqCst);
    b.edit(&["risuPostDevices"], |d| *d = j(r#"{"B":{"chaId":"x","at":3}}"#));
    log.push(("report".into(), s(&strip(&report_json(&run(&b, &a, &SyncOpts { ask: true, ..Default::default() }).await)))));
    log.push(("dbs".into(), format!("{}|{}", scrub(&a.db()), scrub(&b.db()))));
    check("deletions", log);
}

// ── ports of sync.test.ts ──

fn same(a: &Dev<MemoryHost>, b: &Dev<MemoryHost>) -> bool {
    hash_value(&a.db()) == hash_value(&b.db())
}

fn character(d: &Dev<MemoryHost>, cha: &str) -> Value {
    d.db().get("characters").as_arr().and_then(|a| a.iter().find(|c| c.get("chaId").as_str() == Some(cha)).cloned()).unwrap_or_default()
}

fn chat(d: &Dev<MemoryHost>, cha: &str, id: &str) -> Value {
    character(d, cha).get("chats").as_arr().and_then(|a| a.iter().find(|c| c.get("id").as_str() == Some(id)).cloned()).unwrap_or_default()
}

fn last_data(chat: &Value) -> String {
    chat.get("message").as_arr().and_then(|m| m.last()).map(|m| m.get("data").as_str().unwrap_or("").to_string()).unwrap_or_default()
}

async fn paired(clock: &Clock) -> (Dev<MemoryHost>, Dev<MemoryHost>) {
    let a = dev("A", sample_db(), clock);
    let b = dev("B", Value::new_obj(), clock);
    run(&b, &a, &first("adopt-remote")).await;
    assert!(same(&a, &b));
    (a, b)
}

fn done(o: Outcome) -> super::super::session::Report {
    match o {
        Outcome::Done(r) => r,
        other => panic!("expected a report, got {:?}", report_json(&other)),
    }
}

#[tokio::test]
async fn refuses_to_guess_first_sync() {
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let a = dev("A", sample_db(), &clock);
    let b = dev("B", sample_db(), &clock);
    let e = sync_once(&a, &b, &SyncOpts::default()).await.unwrap_err();
    assert_eq!(e.code.as_deref(), Some("FIRST_SYNC_CHOICE_REQUIRED"));
}

#[tokio::test]
async fn keeps_both_versions_of_a_chat() {
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let (a, b) = paired(&clock).await;
    clock.store(2000, Ordering::SeqCst);
    a.edit(&["characters", "0", "chats", "0", "message"], |m| push(m, j(r#"{"role":"user","data":"older, on A"}"#)));
    idx_now(&a);
    clock.store(3000, Ordering::SeqCst);
    b.edit(&["characters", "0", "chats", "0", "message"], |m| push(m, j(r#"{"role":"user","data":"newer, on B"}"#)));
    idx_now(&b);
    let r = done(run(&b, &a, &SyncOpts::default()).await);
    assert!(same(&a, &b));
    assert!(r.conflicts.iter().any(|c| c.id == "chat:alice:a1" && c.kind == "chat-copy-kept"));
    assert_eq!(last_data(&chat(&a, "alice", "a1")), "newer, on B");
    let copies: Vec<Value> = character(&a, "alice").get("chats").as_arr().unwrap().iter().filter(|c| c.get("name").as_str().unwrap_or("").contains("충돌 사본")).cloned().collect();
    assert_eq!(copies.len(), 1);
    assert_eq!(last_data(&copies[0]), "older, on A");
    let again = done(run(&b, &a, &SyncOpts::default()).await);
    assert_eq!((again.pulled, again.pushed), (0, 0));
}

#[tokio::test]
async fn deletions_and_edit_over_delete() {
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let (a, b) = paired(&clock).await;
    clock.store(2000, Ordering::SeqCst);
    character(&a, "alice");
    a.edit(&["characters", "0"], |c| {
        let chats = c.get("chats").as_arr().unwrap().iter().filter(|x| x.get("id").as_str() != Some("a2")).cloned().collect::<Vec<_>>();
        c.set("chats", Value::from(chats));
        c.set("chatPage", Value::Num(0.0));
    });
    a.edit(&["characters"], |c| c.arr_mut().unwrap().retain(|x| x.get("chaId").as_str() != Some("bob")));
    run(&b, &a, &SyncOpts::default()).await;
    assert!(same(&a, &b));
    assert!(chat(&b, "alice", "a2").is_undefined());
    assert!(character(&b, "bob").is_undefined());

    // A character deleted on one device survives when the other wrote in it.
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let (a, b) = paired(&clock).await;
    clock.store(2000, Ordering::SeqCst);
    a.edit(&["characters"], |c| c.arr_mut().unwrap().retain(|x| x.get("chaId").as_str() != Some("alice")));
    b.edit(&["characters", "0", "chats", "0", "message"], |m| push(m, j(r#"{"role":"user","data":"still talking"}"#)));
    run(&b, &a, &SyncOpts::default()).await;
    assert!(same(&a, &b));
    assert_eq!(last_data(&chat(&a, "alice", "a1")), "still talking");
    assert!(chat(&a, "alice", "a2").truthy());
}

#[tokio::test]
async fn apply_refuses_when_planned_entity_changed() {
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let a = dev("A", sample_db(), &clock);
    let planned = store::index(&mut *a.host.lock().unwrap()).unwrap().entries.get("char:bob").unwrap().h.clone();
    a.edit(&["characters", "1", "desc"], |d| *d = "edited after planning".into());
    let mut change = Change::default();
    change.expect.insert("char:bob".into(), planned);
    change.upserts.insert("char:bob".into(), store::Upsert { m: None, v: j(r#"{"body":{"chaId":"bob","name":"Overwritten"},"selectedChat":"b1","inlineChats":false}"#), t: None });
    let r = store::apply(&mut *a.host.lock().unwrap(), change).unwrap();
    assert!(!r.ok);
    assert_eq!(character(&a, "bob").get("desc").as_str(), Some("edited after planning"));
}

#[tokio::test]
async fn asks_then_applies_each_choice() {
    async fn diverged() -> (Clock, Dev<MemoryHost>, Dev<MemoryHost>) {
        let clock: Clock = Arc::new(AtomicI64::new(1000));
        let (a, b) = paired(&clock).await;
        clock.store(2000, Ordering::SeqCst);
        a.edit(&["temperature"], |t| *t = Value::Num(10.0));
        a.edit(&["characters", "0", "chats", "0", "message"], |m| push(m, j(r#"{"role":"user","data":"on A"}"#)));
        a.edit(&["characters", "1", "desc"], |d| *d = "only on A".into());
        idx_now(&a);
        clock.store(3000, Ordering::SeqCst);
        b.edit(&["temperature"], |t| *t = Value::Num(20.0));
        b.edit(&["characters", "0", "chats", "0", "message"], |m| push(m, j(r#"{"role":"user","data":"on B"}"#)));
        b.edit(&["modules"], |m| push(m, j(r#"{"id":"m2","name":"Made on B"}"#)));
        idx_now(&b);
        (clock, a, b)
    }
    async fn ask(a: &Dev<MemoryHost>, b: &Dev<MemoryHost>) -> Value {
        match run(a, b, &SyncOpts { ask: true, ..Default::default() }).await {
            Outcome::Question { question, .. } => question,
            o => panic!("no question: {:?}", report_json(&o)),
        }
    }
    async fn answer(a: &Dev<MemoryHost>, b: &Dev<MemoryHost>, q: &Value, choice: &str, picks: Value) -> Outcome {
        run(a, b, &SyncOpts { decision: Some(jsobj! {"signature" => q.get("signature").clone(), "choice" => choice, "picks" => picks}), ..Default::default() }).await
    }
    // Asking leaves both as they were, and the question is stable.
    let (_c, a, b) = diverged().await;
    let (ba, bb) = (hash_value(&a.db()), hash_value(&b.db()));
    let q = ask(&a, &b).await;
    assert_eq!((hash_value(&a.db()), hash_value(&b.db())), (ba.clone(), bb));
    assert_eq!(s(q.get("counts")), r#"{"local":1,"remote":1,"both":2}"#);
    assert_eq!(s(q.get("kinds")), r#"{"local":{"character":1},"remote":{"module":1},"both":{"chat":1,"setting":1}}"#);
    assert_eq!(s(q.get("discard")), r#"{"local":3,"remote":3}"#);
    let chat_item = q.get("conflicts").as_arr().unwrap().iter().find(|c| c.get("id").as_str() == Some("chat:alice:a1")).unwrap().clone();
    assert_eq!(chat_item.get("parent").as_str(), Some("Alice"));
    assert_eq!(s(chat_item.get("local")), r#"{"at":2000,"deleted":false,"messages":2,"last":"on A"}"#);
    assert_eq!(ask(&a, &b).await.get("signature").as_str(), q.get("signature").as_str());
    // "later" changes nothing.
    match answer(&a, &b, &q, "later", Value::new_obj()).await {
        Outcome::Question { question, .. } => assert_eq!(question.get("signature").as_str(), q.get("signature").as_str()),
        _ => panic!("later applied something"),
    }
    assert_eq!(hash_value(&a.db()), ba);
    // merge-local
    done(answer(&a, &b, &q, "merge-local", Value::new_obj()).await);
    assert!(same(&a, &b));
    assert_eq!(a.db().get("temperature").as_f64(), Some(10.0));
    assert_eq!(last_data(&chat(&a, "alice", "a1")), "on A");
    // take-remote
    let (_c, a, b) = diverged().await;
    let q = ask(&a, &b).await;
    let bb = hash_value(&b.db());
    done(answer(&a, &b, &q, "take-remote", Value::new_obj()).await);
    assert_eq!(hash_value(&b.db()), bb);
    assert!(same(&a, &b));
    // per-item picks
    let (_c, a, b) = diverged().await;
    let q = ask(&a, &b).await;
    done(answer(&a, &b, &q, "merge-local", jsobj! {"root:temperature" => "remote", "chat:alice:a1" => "local"}).await);
    assert!(same(&a, &b));
    assert_eq!(a.db().get("temperature").as_f64(), Some(20.0));
    assert!(character(&a, "alice").get("chats").as_arr().unwrap().iter().all(|c| !c.has("syncConflict")));
    // stale answer
    let (c, a, b) = diverged().await;
    let q = ask(&a, &b).await;
    c.store(5000, Ordering::SeqCst);
    b.edit(&["temperature"], |t| *t = Value::Num(99.0));
    let before = (hash_value(&a.db()), hash_value(&b.db()));
    match answer(&a, &b, &q, "merge-local", Value::new_obj()).await {
        Outcome::Question { stale, question, .. } => {
            assert!(stale);
            assert_ne!(question.get("signature").as_str(), q.get("signature").as_str());
        }
        _ => panic!("stale answer applied"),
    }
    assert_eq!((hash_value(&a.db()), hash_value(&b.db())), before);
    // resting device writes nothing
    let (_c, a, b) = diverged().await;
    let q = ask(&a, &b).await;
    let before = (hash_value(&a.db()), hash_value(&b.db()));
    let opts = SyncOpts { decision: Some(jsobj! {"signature" => q.get("signature").clone(), "choice" => "merge-local", "picks" => Value::new_obj()}), stopped: Box::new(|| true), ..Default::default() };
    assert_eq!(sync_once(&a, &b, &opts).await.unwrap_err().code.as_deref(), Some("SYNC_PAUSED"));
    assert_eq!((hash_value(&a.db()), hash_value(&b.db())), before);
}

#[tokio::test]
async fn quiet_device_rows_and_progress_steps() {
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let (a, b) = paired(&clock).await;
    clock.store(2000, Ordering::SeqCst);
    a.edit(&["risuPostDevices"], |d| *d = j(r#"{"A":{"chaId":"alice","chatId":"a1","at":2000}}"#));
    let before = hash_value(&b.db());
    assert!(matches!(run(&a, &b, &SyncOpts { ask: true, ..Default::default() }).await, Outcome::Quiet { .. }));
    assert_eq!(hash_value(&b.db()), before);

    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let (a, b) = paired(&clock).await;
    clock.store(2000, Ordering::SeqCst);
    b.edit(&["characters", "1", "desc"], |d| *d = "edited on B".into());
    let steps = Arc::new(Mutex::new(Vec::<String>::new()));
    let s2 = steps.clone();
    let opts = SyncOpts { on_progress: Box::new(move |p, d, t| s2.lock().unwrap().push(format!("{p} {d}/{t}"))), ..Default::default() };
    run(&a, &b, &opts).await;
    assert_eq!(steps.lock().unwrap().join(","), "compare 0/1,compare 1/1,transfer 0/1,transfer 1/1,apply 0/2,apply 1/2,apply 2/2");
}

#[tokio::test]
async fn setup_bundles_added_on_both() {
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let bundle = |id: &str| j(&format!(r#"{{"id":"{id}","name":"{id}","areas":{{"model":true}},"modules":[],"plugins":[]}}"#));
    let a = dev("A", jsobj! {"temperature" => 1.0, "setupBundles" => Value::from(vec![bundle("b0")])}, &clock);
    let b = dev("B", Value::new_obj(), &clock);
    run(&b, &a, &first("adopt-remote")).await;
    clock.store(2000, Ordering::SeqCst);
    a.edit(&["setupBundles"], |x| push(x, bundle("ba")));
    b.edit(&["setupBundles"], |x| push(x, bundle("bb")));
    run(&a, &b, &SyncOpts::default()).await;
    for d in [&a, &b] {
        let mut ids: Vec<String> = d.db().get("setupBundles").as_arr().unwrap().iter().map(|x| x.get("id").as_str().unwrap().to_string()).collect();
        ids.sort();
        assert_eq!(ids, vec!["b0", "ba", "bb"]);
    }
}

// ── local-data.test.ts ports: plugin rows and deactivated characters ──

struct LocalHost {
    id: String,
    local: MemoryLocal,
    meta: std::collections::HashMap<String, Vec<u8>>,
    clock: Clock,
}

impl Host for LocalHost {
    fn device_id(&self) -> String {
        self.id.clone()
    }
    fn now(&self) -> f64 {
        self.clock.load(Ordering::SeqCst) as f64
    }
    fn read_full_db(&mut self) -> Result<Value, String> {
        local_data::read_full_db(&mut self.local).map(|(v, _)| v)
    }
    fn replace_full_db(&mut self, db: Value) -> Result<(), String> {
        local_data::replace_full_db(&mut self.local, db)
    }
    fn get_meta(&mut self, key: &str) -> Option<Value> {
        self.meta.get(key).and_then(|b| crate::jsjson::parse(b).ok())
    }
    fn set_meta(&mut self, key: &str, v: &Value) {
        self.meta.insert(key.into(), crate::jsjson::to_vec(v));
    }
}

fn local_dev(id: &str, db: Value, clock: &Clock) -> Dev<LocalHost> {
    Dev { host: Mutex::new(LocalHost { id: id.into(), local: MemoryLocal { db, plugins: IndexMap::new(), rows: IndexMap::new(), now: clock.clone(), fail_reads: false }, meta: Default::default(), clock: clock.clone() }) }
}

#[tokio::test]
async fn plugin_rows_and_deactivated_characters() {
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let a = local_dev("A", sample_db(), &clock);
    let b = local_dev("B", Value::new_obj(), &clock);
    a.host.lock().unwrap().local.plugins.insert("settings".into(), j(r#"{"theme":"dark"}"#));
    sync_once(&b, &a, &first("adopt-remote")).await.unwrap();
    assert_eq!(s(b.host.lock().unwrap().local.plugins.get("settings").unwrap()), r#"{"theme":"dark"}"#);
    assert!(!b.host.lock().unwrap().local.db.has("$pluginStorage"));

    // Removal travels.
    clock.store(2000, Ordering::SeqCst);
    a.host.lock().unwrap().local.plugins.shift_remove("settings");
    sync_once(&b, &a, &SyncOpts::default()).await.unwrap();
    assert!(b.host.lock().unwrap().local.plugins.is_empty());

    // Deactivate bob on A: a row there, a stub in the DB.
    clock.store(3000, Ordering::SeqCst);
    {
        let mut h = a.host.lock().unwrap();
        let bob = h.local.db.get("characters").at(1).clone();
        let stub = local_data::LocalStore::archive_write(&mut h.local, &bob).unwrap();
        let mut db = h.local.db.clone();
        edit(&mut db, &["characters"], |c| c.arr_mut().unwrap().retain(|x| x.get("chaId").as_str() != Some("bob")));
        db.set("nodeOnlyArchivedCharacters", Value::from(vec![stub]));
        h.local.db = db;
    }
    sync_once(&b, &a, &SyncOpts::default()).await.unwrap();
    {
        let h = b.host.lock().unwrap();
        assert!(h.local.db.get("characters").as_arr().unwrap().iter().all(|c| c.get("chaId").as_str() != Some("bob")));
        assert_eq!(h.local.db.get("nodeOnlyArchivedCharacters").at(0).get("chaId").as_str(), Some("bob"));
        assert_eq!(h.local.rows.len(), 1, "B stored a row of its own");
    }
    // Nothing left to do.
    let r = done(sync_once(&b, &a, &SyncOpts::default()).await.unwrap());
    assert_eq!((r.pulled, r.pushed, r.diverged), (0, 0, 0));

    // An unreadable row stops the pass instead of reading as a deletion.
    a.host.lock().unwrap().local.fail_reads = true;
    let before = hash_value(&b.host.lock().unwrap().local.db);
    assert!(sync_once(&b, &a, &SyncOpts::default()).await.is_err());
    assert_eq!(hash_value(&b.host.lock().unwrap().local.db), before);
}

#[tokio::test]
async fn device_settings_stay_on_each_device() {
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let mut d1 = sample_db();
    d1.set("language", "ko".into());
    d1.set("zoomsize", Value::Num(130.0));
    let mut d2 = Value::new_obj();
    d2.set("language", "en".into());
    let a = local_dev("A", d1, &clock);
    let b = local_dev("B", d2, &clock);
    sync_once(&b, &a, &first("adopt-remote")).await.unwrap();
    let bdb = b.host.lock().unwrap().local.db.clone();
    assert_eq!(bdb.get("language").as_str(), Some("en"));
    assert!(bdb.get("zoomsize").is_undefined());
    assert_eq!(bdb.get("temperature").as_f64(), Some(80.0));
}

// ── blobs.test.ts ports ──

fn temp_dir(name: &str) -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("risupost-b6-blobs-{name}-{}-{}", std::process::id(), crate::auth::random_hex(4)));
    std::fs::create_dir_all(&d).unwrap();
    d
}

#[tokio::test]
async fn blobs_union_never_replaces_and_ignores_bad_names() {
    let mk = |n: &str| LocalBlobs { kv: Arc::new(crate::kv::Kv::open_in_memory(16 << 20).unwrap()), save_dir: temp_dir(n) };
    let a = mk("a");
    let b = mk("b");
    a.kv.set("assets/one.png", b"one").unwrap();
    b.kv.set("assets/two.png", b"two").unwrap();
    b.kv.set("assets/one.png", b"B's own").unwrap();
    std::fs::create_dir_all(&a.save_dir.join("inlays")).unwrap();
    std::fs::write(a.save_dir.join("inlays").join("x1.png"), b"inlay").unwrap();
    std::fs::write(a.save_dir.join("inlays").join(".thumbs"), b"no").unwrap();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let s2 = seen.clone();
    let counts = sync_blobs(&a, &b, &move |p: blobs::Progress| s2.lock().unwrap().push((p.bytes, p.total_bytes, p.files, p.total_files))).await.unwrap();
    assert_eq!((counts.pulled, counts.pushed), (1, 1));
    assert_eq!(a.kv.get("assets/two.png").unwrap().as_deref(), Some(&b"two"[..]));
    assert_eq!(b.kv.get("assets/one.png").unwrap().as_deref(), Some(&b"B's own"[..]));
    assert_eq!(std::fs::read(b.save_dir.join("inlays").join("x1.png")).unwrap(), b"inlay");
    assert!(!b.save_dir.join("inlays").join(".thumbs").exists());
    assert_eq!(*seen.lock().unwrap().last().unwrap(), (8, 8, 2, 2));
    // Names that could reach outside storage are ignored.
    let written = b.write(Kind::Inlays, vec![("../evil".into(), bytes::Bytes::from_static(b"x")), ("ok.png".into(), bytes::Bytes::from_static(b"y"))]).await.unwrap();
    assert_eq!(written, 1);
    assert!(!b.save_dir.join("evil").exists());
    assert!(std::fs::read_dir(&b.save_dir.join("inlays")).unwrap().flatten().all(|e| !e.file_name().to_string_lossy().starts_with(".partial-")));
    for d in [&a, &b] {
        let _ = std::fs::remove_dir_all(&d.save_dir);
    }
}

#[test]
fn blob_batches_respect_limits() {
    let items: Vec<(String, u64)> = (0..200).map(|i| (format!("f{i}"), if i == 5 { 30 << 20 } else { 1 << 20 })).collect();
    let b = blobs::batches(&items);
    for g in &b {
        assert!(g.len() <= blobs::MAX_BATCH_ITEMS);
        let bytes: u64 = g.iter().map(|n| items.iter().find(|(m, _)| m == n).unwrap().1).sum();
        assert!(bytes <= blobs::MAX_BATCH_BYTES || g.len() == 1);
    }
    assert_eq!(b.iter().map(|g| g.len()).sum::<usize>(), 200);
}

#[allow(dead_code)]
fn _unused(_: Index) {}

// ── 0.6.0: when a device was really used, and the screen guard ──

#[tokio::test]
async fn dates_only_real_changes_made_here() {
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let (a, b) = paired(&clock).await;
    let used = |d: &Dev<MemoryHost>| store::last_used_at(&mut *d.host.lock().unwrap());
    assert_eq!(used(&a), None);
    assert_eq!(used(&b), None);
    clock.store(2000, Ordering::SeqCst);
    a.edit(&["characters", "0", "chatPage"], |p| *p = Value::Num(0.0));
    a.edit(&["characters", "0", "lastInteraction"], |p| *p = Value::Num(2000.0));
    a.edit(&["risuPostDevices"], |d| *d = j(r#"{"A":{"chat":"a1"}}"#));
    let ix = store::index(&mut *a.host.lock().unwrap()).unwrap();
    assert_eq!(used(&a), None);
    assert_eq!(ix.entries.get("char:alice").unwrap().m, None);
    clock.store(3000, Ordering::SeqCst);
    a.edit(&["characters", "0", "desc"], |d| *d = "changed".into());
    let ix = store::index(&mut *a.host.lock().unwrap()).unwrap();
    assert_eq!(ix.entries.get("char:alice").unwrap().m, Some(3000.0));
    assert_eq!(ix.entries.get("char:alice").unwrap().k, None, "k stays in the stored index");
    assert_eq!(used(&a), Some(3000.0));
    clock.store(4000, Ordering::SeqCst);
    run(&b, &a, &SyncOpts::default()).await;
    assert_eq!(store::index(&mut *b.host.lock().unwrap()).unwrap().entries.get("char:alice").unwrap().m, Some(3000.0));
    assert_eq!(used(&b), None);
}

#[tokio::test]
async fn refuses_to_write_when_the_screens_say_no() {
    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let (a, b) = paired(&clock).await;
    a.edit(&["temperature"], |t| *t = Value::Num(1.0));
    let before = s(&b.db());
    let opts = SyncOpts { auto: Some(5000.0), ready: Some(Arc::new(|| false)), ..Default::default() };
    let err = sync_once(&b, &a, &opts).await.err().expect("refused");
    assert_eq!(err.code.as_deref(), Some("SYNC_NOT_READY"));
    assert_eq!(err.side.as_deref(), Some("local"));
    assert_eq!(s(&b.db()), before);
    let mut change = Change::default();
    change.upserts.insert("root:temperature".into(), store::Upsert { v: Value::Num(5.0), t: None, m: None });
    change.guard = Some(Box::new(|| false));
    let r = store::apply(&mut *b.host.lock().unwrap(), change).unwrap();
    assert_eq!((r.ok, r.refused.as_deref()), (false, Some("screen")));
    assert_eq!(s(&b.db()), before);
}

#[tokio::test]
async fn blobs_sync_includes_inlay_meta_coldstorage_and_unicode_inlays() {
    let mk = |n: &str| LocalBlobs { kv: Arc::new(crate::kv::Kv::open_in_memory(16 << 20).unwrap()), save_dir: temp_dir(n) };
    let a = mk("extra-a");
    let b = mk("extra-b");
    a.kv.set("assets/a.webp", b"img").unwrap();
    a.kv.set("inlay_meta/인레이1", br#"{"createdAt":100,"charId":"c1"}"#).unwrap();
    a.kv.set("coldstorage/old-item", b"cold-bytes").unwrap();
    std::fs::create_dir_all(a.save_dir.join("inlays")).unwrap();
    std::fs::write(a.save_dir.join("inlays").join("인레이 1.png"), b"pngdata").unwrap();
    std::fs::write(a.save_dir.join("inlays").join("_leading.meta.json"), b"{}").unwrap();

    let counts = sync_blobs(&b, &a, &|_| {}).await.unwrap();
    assert!(!counts.incomplete);
    assert_eq!((counts.pulled, counts.pushed), (5, 0));
    assert_eq!(b.kv.get("inlay_meta/인레이1").unwrap().as_deref(), Some(&br#"{"createdAt":100,"charId":"c1"}"#[..]));
    assert_eq!(b.kv.get("coldstorage/old-item").unwrap().as_deref(), Some(&b"cold-bytes"[..]));
    assert_eq!(std::fs::read(b.save_dir.join("inlays").join("인레이 1.png")).unwrap(), b"pngdata");
    assert_eq!(std::fs::read(b.save_dir.join("inlays").join("_leading.meta.json")).unwrap(), b"{}");

    for d in [&a, &b] {
        let _ = std::fs::remove_dir_all(&d.save_dir);
    }
}

#[tokio::test]
async fn blobs_sync_marks_incomplete_when_source_drops_listed_file() {
    struct FlakySource;
    impl BlobSide for FlakySource {
        async fn list(&self) -> Result<blobs::Listing, SyncError> {
            Ok(blobs::Listing {
                repairs_empty: true,
                assets: vec![("assets/a.png".into(), 3), ("assets/missing.png".into(), 4)],
                inlays: vec![],
            })
        }
        async fn read(&self, _kind: Kind, _names: Vec<String>) -> Result<blobs::Payload, SyncError> {
            Ok(vec![("assets/a.png".into(), bytes::Bytes::from_static(b"abc"))])
        }
        async fn write(&self, _kind: Kind, _items: blobs::Payload) -> Result<u64, SyncError> {
            Ok(0)
        }
    }

    let local = LocalBlobs { kv: Arc::new(crate::kv::Kv::open_in_memory(16 << 20).unwrap()), save_dir: temp_dir("incomplete") };
    let counts = sync_blobs(&local, &FlakySource, &|_| {}).await.unwrap();
    assert!(counts.incomplete, "missing item from source read must mark counts.incomplete");
    assert_eq!(counts.pulled, 1);
    let _ = std::fs::remove_dir_all(&local.save_dir);
}

#[tokio::test]
async fn session_retries_when_planned_entity_is_missing_on_fetch() {
    struct DropOnceRemote {
        inner: Dev<MemoryHost>,
        dropped: std::sync::atomic::AtomicBool,
    }
    impl super::super::session::SyncSide for DropOnceRemote {
        async fn index(&self) -> Result<store::IndexResult, SyncError> { self.inner.index().await }
        async fn entities(&self, ids: Vec<String>) -> Result<indexmap::IndexMap<String, Value>, SyncError> {
            let mut map = self.inner.entities(ids).await?;
            if !self.dropped.swap(true, Ordering::SeqCst) {
                map.shift_remove("root:temperature");
            }
            Ok(map)
        }
        async fn apply(&self, change: Change) -> Result<store::ApplyResult, SyncError> { self.inner.apply(change).await }
        async fn set_base(&self, peer_id: &str, base: super::super::reconcile::Base) -> Result<(), SyncError> { self.inner.set_base(peer_id, base).await }
    }

    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let (a, b) = paired(&clock).await;
    clock.store(2000, Ordering::SeqCst);
    b.edit(&["temperature"], |t| *t = Value::Num(42.0));
    let flaky = DropOnceRemote { inner: b, dropped: std::sync::atomic::AtomicBool::new(false) };
    let Outcome::Done(r) = sync_once(&a, &flaky, &SyncOpts::default()).await.unwrap() else { panic!("expected Done") };
    assert_eq!(r.attempts, 2, "must retry instead of silently dropping missing planned entity");
    assert_eq!(r.diverged, 0);
    assert_eq!(a.db().get("temperature").as_f64(), Some(42.0));
}

#[tokio::test]
async fn an_unrelated_write_does_not_undo_a_concurrent_deletion_on_either_side() {
    for delete_on_local in [true, false] {
        let clock: Clock = Arc::new(AtomicI64::new(1000));
        let (a, b) = paired(&clock).await;
        clock.store(2000, Ordering::SeqCst);
        // Both devices moved to the same new value since the last saved base.
        for device in [&a, &b] {
            device.edit(&["temperature"], |v| *v = Value::Num(72.0));
        }
        let (dest, source) = if delete_on_local { (&a, &b) } else { (&b, &a) };
        source.edit(&["anotherSetting"], |v| *v = Value::Bool(true));
        let opts = SyncOpts {
            on_progress: Box::new(|phase, n, _| {
                if phase == "apply" && n == 0.0 {
                    dest.edit(&[], |db| { db.delete("temperature"); });
                }
            }),
            ..Default::default()
        };
        let first = done(run(&a, &b, &opts).await);
        assert_eq!(first.diverged, 1);
        assert!(!dest.db().has("temperature"));
        assert!(source.db().has("temperature"));
        let next = done(run(&a, &b, &SyncOpts::default()).await);
        assert_eq!(next.removed_here + next.removed_there, 1);
        assert_eq!(next.diverged, 0);
        for device in [&a, &b] {
            assert!(!device.db().has("temperature"));
            assert_eq!(device.db().get("anotherSetting").as_bool(), Some(true));
        }
    }
}

#[tokio::test]
async fn session_counts_remote_live_vs_local_tombstone_as_diverged() {
    struct TombstoneAfterLocal {
        inner: Dev<MemoryHost>,
        calls: std::sync::atomic::AtomicUsize,
    }
    impl super::super::session::SyncSide for TombstoneAfterLocal {
        async fn index(&self) -> Result<store::IndexResult, SyncError> {
            let mut ix = self.inner.index().await?;
            if self.calls.fetch_add(1, Ordering::SeqCst) >= 1 {
                // Simulate local holding a tombstone (h: None) for an entity still live on remote.
                ix.entries.insert("root:temperature".into(), crate::sync::index::Entry { h: None, t: Some(3000.0), m: None, l: None, k: None, f: None });
            }
            Ok(ix)
        }
        async fn entities(&self, ids: Vec<String>) -> Result<indexmap::IndexMap<String, Value>, SyncError> { self.inner.entities(ids).await }
        async fn apply(&self, change: Change) -> Result<store::ApplyResult, SyncError> { self.inner.apply(change).await }
        async fn set_base(&self, peer_id: &str, base: super::super::reconcile::Base) -> Result<(), SyncError> { self.inner.set_base(peer_id, base).await }
    }
    impl super::super::session::LocalSide for TombstoneAfterLocal {
        async fn get_base(&self, peer_id: &str) -> Option<super::super::reconcile::Base> { self.inner.get_base(peer_id).await }
    }

    let clock: Clock = Arc::new(AtomicI64::new(1000));
    let (a, b) = paired(&clock).await;
    clock.store(2000, Ordering::SeqCst);
    b.edit(&["temperature"], |t| *t = Value::Num(99.0));
    let local = TombstoneAfterLocal { inner: a, calls: std::sync::atomic::AtomicUsize::new(0) };
    let Outcome::Done(r) = sync_once(&local, &b, &SyncOpts::default()).await.unwrap() else { panic!("expected Done") };
    assert_eq!(r.diverged, 1, "local tombstone vs remote live entry must be counted as diverged");
}
