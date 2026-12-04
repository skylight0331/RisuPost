//! Bit-for-bit comparison with the Node sync modules (fixtures from
//! `conformance/gen-sync-fixtures.cjs`, removed with the Node server in
//! 0.9.0: the fixtures are now the frozen reference).

use super::super::decide;
use super::super::entities::{compose, decompose, hash_value};
use super::super::index::{Entry, Index};
use super::super::local_data::{self, MemoryLocal};
use super::super::reconcile::{find_shape_mismatches, merge_orders, reconcile, Base, Opts, Pick, Side};
use super::super::store::{self, rev_of};
use crate::risusave;
use crate::value::Value;
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::Value as J;

fn fixtures() -> J {
    serde_json::from_str(include_str!("fixtures.json")).unwrap()
}

fn mp(s: &J) -> Value {
    let b = STANDARD.decode(s.as_str().unwrap()).unwrap();
    risusave::unpack(&bytes::Bytes::from(b), false).unwrap()
}

fn mp_bytes(s: &J) -> Vec<u8> {
    STANDARD.decode(s.as_str().unwrap()).unwrap()
}

fn js(v: &J) -> Value {
    crate::jsjson::from_serde(v)
}

fn json_str(v: &Value) -> String {
    crate::jsjson::stringify(v).unwrap_or_else(|| "undefined".into())
}

#[test]
fn hashes_match_node() {
    let f = fixtures();
    let mut n = 0;
    for (i, s) in f["hash"].as_array().unwrap().iter().enumerate() {
        let v = mp(&s[0]);
        assert_eq!(hash_value(&v), s[1].as_str().unwrap(), "hash sample {i}: {:?}", v);
        n += 1;
    }
    assert!(n > 450);
}

#[test]
fn decompose_compose_match_node() {
    let f = fixtures();
    for (i, s) in f["db"].as_array().unwrap().iter().enumerate() {
        let db = mp(&s["db"]);
        let e = decompose(&db);
        let got: Vec<(String, String)> = e.iter().map(|(id, v)| (id.clone(), super::super::entities::entity_hash(id, v))).collect();
        let want: Vec<(String, String)> = s["entities"].as_array().unwrap().iter().map(|p| (p[0].as_str().unwrap().to_string(), p[1].as_str().unwrap().to_string())).collect();
        assert_eq!(got, want, "db sample {i} entities");
        match (&s["compose"], compose(&e)) {
            (J::String(_), Ok(c)) => assert_eq!(risusave::pack(&c), mp_bytes(&s["compose"]), "db sample {i} compose bytes: {}", json_str(&c)),
            (J::Null, Err(_)) => {}
            (want, got) => panic!("db sample {i}: compose node={want} rust={:?}", got.map(|v| json_str(&v))),
        }
        let index: Index = e.iter().map(|(id, v)| (id.clone(), Entry { h: Some(super::super::entities::entity_hash(id, v)), ..Default::default() })).collect();
        assert_eq!(rev_of(&index), s["rev"].as_str().unwrap(), "db sample {i} rev");
    }
}

fn index_of(v: &J) -> Index {
    v.as_array()
        .unwrap()
        .iter()
        .map(|p| {
            let e = &p[1];
            let f = e.get("f").map(|f| f.as_str().map(str::to_string));
            (p[0].as_str().unwrap().to_string(), Entry { h: e["h"].as_str().map(str::to_string), t: e["t"].as_f64(), f, m: e.get("m").and_then(|m| m.as_f64()), k: None, l: e.get("l").and_then(|l| l.as_f64()) })
        })
        .collect()
}

fn base_of(v: &J) -> Base {
    v.as_array().unwrap().iter().map(|p| (p[0].as_str().unwrap().to_string(), p[1].as_str().unwrap().to_string())).collect()
}

fn strs(v: &J) -> Vec<String> {
    v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect()
}

#[test]
fn reconcile_and_classify_match_node() {
    let f = fixtures();
    for (i, c) in f["reconcile"].as_array().unwrap().iter().enumerate() {
        let local = index_of(&c["local"]);
        let remote = index_of(&c["remote"]);
        let base = base_of(&c["base"]);
        let o = &c["opts"];
        let mut opts = Opts { local_id: o["localId"].as_str().unwrap().into(), remote_id: o["remoteId"].as_str().unwrap().into(), ..Default::default() };
        opts.prefer = o["prefer"].as_str().and_then(Side::parse);
        if let Some(p) = o["picks"].as_array() {
            for x in p {
                opts.picks.insert(x[0].as_str().unwrap().into(), Pick::parse(x[1].as_str().unwrap()).unwrap());
            }
        }
        let plan = reconcile(&local, &remote, &base, &opts);
        let p = &c["plan"];
        let set = |s: &indexmap::IndexSet<String>| s.iter().cloned().collect::<Vec<_>>();
        assert_eq!(set(&plan.to_local.upsert), strs(&p["toLocal"]["upsert"]), "case {i} toLocal.upsert");
        assert_eq!(set(&plan.to_local.remove), strs(&p["toLocal"]["remove"]), "case {i} toLocal.remove");
        assert_eq!(set(&plan.to_remote.upsert), strs(&p["toRemote"]["upsert"]), "case {i} toRemote.upsert");
        assert_eq!(set(&plan.to_remote.remove), strs(&p["toRemote"]["remove"]), "case {i} toRemote.remove");
        let copies: Vec<(String, String)> = plan.copies.iter().map(|(id, s)| (id.clone(), s.name().into())).collect();
        let want: Vec<(String, String)> = p["copies"].as_array().unwrap().iter().map(|x| (x["id"].as_str().unwrap().into(), x["loser"].as_str().unwrap().into())).collect();
        assert_eq!(copies, want, "case {i} copies");
        let merges: Vec<(String, String)> = plan.merges.iter().map(|(id, s)| (id.clone(), s.name().into())).collect();
        let want: Vec<(String, String)> = p["merges"].as_array().unwrap().iter().map(|x| (x["id"].as_str().unwrap().into(), x["first"].as_str().unwrap().into())).collect();
        assert_eq!(merges, want, "case {i} merges");
        assert_eq!(json_str(&super::super::session::conflicts_to_value(&plan.conflicts)), serde_json::to_string(&p["conflicts"]).unwrap(), "case {i} conflicts");
        assert_eq!(plan.skipped, strs(&p["skipped"]), "case {i} skipped");

        let skipped = find_shape_mismatches(&local, &remote);
        let diff = decide::classify(&local, &remote, &base, &skipped);
        let cl = &c["classify"];
        assert_eq!(diff.signature, cl["signature"].as_str().unwrap(), "case {i} signature");
        let items: Vec<String> = diff.items.iter().map(|x| format!("{}|{:?}|{:?}|{:?}", x.id, x.side, x.l, x.r)).collect();
        let want: Vec<String> = cl["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|x| {
                let side = match x["side"].as_str().unwrap() {
                    "local" => decide::DiffSide::Local,
                    "remote" => decide::DiffSide::Remote,
                    _ => decide::DiffSide::Both,
                };
                format!("{}|{:?}|{:?}|{:?}", x["id"].as_str().unwrap(), side, x["l"].as_str().map(str::to_string), x["r"].as_str().map(str::to_string))
            })
            .collect();
        assert_eq!(items, want, "case {i} classify items");
        assert_eq!(diff.quiet, strs(&cl["quiet"]), "case {i} quiet");
        let adopted: Vec<(String, String)> = decide::adopt_base(&local, &base).into_iter().collect();
        assert_eq!(adopted, base_of(&c["adoptLocal"]).into_iter().collect::<Vec<_>>(), "case {i} adoptBase");
    }
}

#[test]
fn merge_orders_match_node() {
    let f = fixtures();
    for (i, c) in f["merge"].as_array().unwrap().iter().enumerate() {
        let a = if c["aUndef"].as_bool().unwrap() { Value::Undefined } else { mp(&c["a"]) };
        let b = if c["bUndef"].as_bool().unwrap() { Value::Undefined } else { mp(&c["b"]) };
        assert_eq!(risusave::pack(&merge_orders(&a, &b)), mp_bytes(&c["out"]), "merge case {i}");
    }
}

#[test]
fn decide_helpers_match_node() {
    let f = fixtures();
    for (i, c) in f["decide"].as_array().unwrap().iter().enumerate() {
        let q = js(&c["question"]);
        assert_eq!(json_str(&decide::flip_question(&q)), serde_json::to_string(&c["flipped"]).unwrap(), "case {i} flipQuestion");
        let raw = js(&c["raw"]);
        let got = decide::sanitize_decision(&raw, Some(&q), 777.0).map(|mut d| {
            if c["raw"]["at"].is_null() {
                d.set("at", Value::Null);
            }
            d
        });
        let want = &c["sanitized"];
        match (&got, want) {
            (None, J::Null) => {}
            (Some(d), w) => {
                assert_eq!(json_str(d), serde_json::to_string(w).unwrap(), "case {i} sanitize");
                assert_eq!(json_str(&decide::flip_decision(d)), serde_json::to_string(&c["flippedDecision"]).unwrap(), "case {i} flipDecision");
            }
            (None, w) => panic!("case {i}: node sanitized to {w}"),
        }
    }
    for k in f["kinds"].as_array().unwrap() {
        assert_eq!(decide::kind_of(k[0].as_str().unwrap()), k[1].as_str().unwrap(), "kindOf {}", k[0]);
    }
}

#[test]
fn recent_device_matches_node() {
    let f = fixtures();
    let cases = f["recent"].as_array().unwrap();
    assert!(cases.len() >= 100);
    let (mut refused, mut resolved) = (0, 0);
    for (i, c) in cases.iter().enumerate() {
        let input = &c["input"];
        let clock = input["clock"].as_object().map(|o| decide::Clock { offset: o["offset"].as_f64().unwrap(), uncertainty: o["uncertainty"].as_f64().unwrap() });
        let recent = decide::recent_of(input["localAt"].as_f64(), input["remoteAt"].as_f64(), clock, input["margin"].as_f64().unwrap());
        assert_eq!(json_str(&recent), serde_json::to_string(&c["recent"]).unwrap(), "case {i} recentOf");
        assert_eq!(json_str(&decide::flip_recent(&recent)), serde_json::to_string(&c["flippedRecent"]).unwrap(), "case {i} flipRecent");
        let q = js(&c["question"]);
        assert_eq!(json_str(&decide::flip_question(&q)), serde_json::to_string(&c["flipped"]).unwrap(), "case {i} flipQuestion");
        let raw = js(&c["raw"]);
        match decide::resolve_recent(&raw, Some(&q)) {
            Err(e) => {
                refused += 1;
                assert_eq!(Some(e.0), c["refused"].as_str(), "case {i} refused");
            }
            Ok(r) => {
                resolved += 1;
                assert!(c["refused"].is_null(), "case {i}: node refused");
                assert_eq!(json_str(&r), serde_json::to_string(&c["resolved"]).unwrap(), "case {i} resolveRecent");
                let s = decide::sanitize_decision(&r, Some(&q), 777.0).expect("sanitized");
                assert_eq!(json_str(&s), serde_json::to_string(&c["sanitized"]).unwrap(), "case {i} sanitize");
                assert_eq!(json_str(&decide::flip_decision(&s)), serde_json::to_string(&c["flippedDecision"]).unwrap(), "case {i} flipDecision");
            }
        }
    }
    assert!(refused > 10 && resolved > 10, "refused {refused}, resolved {resolved}");
}

#[test]
fn local_data_matches_node() {
    let f = fixtures();
    for (i, c) in f["local"].as_array().unwrap().iter().enumerate() {
        let b = &c["before"];
        let mut store = MemoryLocal {
            db: mp(&b["db"]),
            plugins: b["plugins"].as_array().unwrap().iter().map(|p| (p[0].as_str().unwrap().to_string(), js(&p[1]))).collect(),
            rows: b["rows"].as_array().unwrap().iter().map(|p| (p[0].as_str().unwrap().to_string(), js(&p[1]))).collect(),
            now: std::sync::Arc::new(std::sync::atomic::AtomicI64::new(5000)),
            fail_reads: false,
        };
        let read = local_data::read_full_db(&mut store);
        match (&read, &c["read"]) {
            (Ok((v, _)), J::String(_)) => assert_eq!(risusave::pack(v), mp_bytes(&c["read"]), "local {i} read: {}", json_str(v)),
            (Err(_), J::Null) => continue,
            (r, w) => panic!("local {i}: read rust={:?} node={w} ({})", r.as_ref().map(|x| json_str(&x.0)), c["readError"]),
        }
        let rep = &c["replaced"];
        if rep.is_null() {
            continue;
        }
        let r = local_data::replace_full_db(&mut store, mp(&rep["next"]));
        if rep.get("error").is_some() {
            assert!(r.is_err(), "local {i}: node failed to replace: {}", rep["error"]);
            continue;
        }
        r.unwrap();
        assert_eq!(json_str(&store.db), json_str(&mp(&rep["db"])), "local {i} replaced db");
        let plugins: Vec<String> = store.plugins.iter().map(|(k, v)| format!("{k}={}", json_str(v))).collect();
        let want: Vec<String> = rep["plugins"].as_array().unwrap().iter().map(|p| format!("{}={}", p[0].as_str().unwrap(), json_str(&js(&p[1])))).collect();
        let (mut a, mut w) = (plugins.clone(), want.clone());
        a.sort();
        w.sort();
        assert_eq!(a, w, "local {i} plugins");
        let rows: Vec<String> = store.rows.iter().map(|(k, v)| format!("{k}={}", json_str(v))).collect();
        let want: Vec<String> = rep["rows"].as_array().unwrap().iter().map(|p| format!("{}={}", p[0].as_str().unwrap(), json_str(&js(&p[1])))).collect();
        assert_eq!(rows, want, "local {i} rows");
    }
    let _ = store::TOMBSTONE_TTL_MS;
}

#[test]
fn change_order_matches_node() {
    let f = fixtures();
    let cases = f["order"].as_array().unwrap();
    assert!(cases.len() >= 100);
    let mut told = 0;
    for (i, c) in cases.iter().enumerate() {
        let input = &c["input"];
        let clock = input["clock"].as_object().map(|o| decide::Clock { offset: o["offset"].as_f64().unwrap(), uncertainty: o["uncertainty"].as_f64().unwrap() });
        let got = decide::change_order(input["localAt"].as_f64(), input["remoteAt"].as_f64(), clock, input["margin"].as_f64().unwrap());
        assert_eq!(got.map(|s| s.name()), c["out"].as_str(), "case {i} changeOrder");
        if got.is_some() {
            told += 1;
        }
    }
    assert!(told > 20 && told < cases.len(), "told {told}");
}

#[test]
fn automatic_reconcile_matches_node() {
    let f = fixtures();
    let cases = f["auto"].as_array().unwrap();
    assert!(cases.len() >= 100);
    let mut uncertain = 0;
    for (i, c) in cases.iter().enumerate() {
        let local = index_of(&c["local"]);
        let remote = index_of(&c["remote"]);
        let base = base_of(&c["base"]);
        let clock = c["clock"].as_object().map(|o| decide::Clock { offset: o["offset"].as_f64().unwrap(), uncertainty: o["uncertainty"].as_f64().unwrap() });
        let margin = c["margin"].as_f64().unwrap();
        let (l2, r2) = (local.clone(), remote.clone());
        let order: super::super::reconcile::OrderFn = std::sync::Arc::new(move |id: &str| {
            decide::change_order(l2.get(id).and_then(|e| e.m), r2.get(id).and_then(|e| e.m), clock, margin)
        });
        let o = &c["opts"];
        let opts = Opts { local_id: o["localId"].as_str().unwrap().into(), remote_id: o["remoteId"].as_str().unwrap().into(), order: Some(order), ..Default::default() };
        let plan = reconcile(&local, &remote, &base, &opts);
        let p = &c["plan"];
        let set = |s: &indexmap::IndexSet<String>| s.iter().cloned().collect::<Vec<_>>();
        assert_eq!(set(&plan.to_local.upsert), strs(&p["toLocal"]["upsert"]), "case {i} toLocal.upsert");
        assert_eq!(set(&plan.to_remote.upsert), strs(&p["toRemote"]["upsert"]), "case {i} toRemote.upsert");
        assert_eq!(set(&plan.to_local.remove), strs(&p["toLocal"]["remove"]), "case {i} toLocal.remove");
        assert_eq!(set(&plan.to_remote.remove), strs(&p["toRemote"]["remove"]), "case {i} toRemote.remove");
        let merges: Vec<(String, String)> = plan.merges.iter().map(|(id, s)| (id.clone(), s.name().into())).collect();
        let want: Vec<(String, String)> = p["merges"].as_array().unwrap().iter().map(|x| (x["id"].as_str().unwrap().into(), x["first"].as_str().unwrap().into())).collect();
        assert_eq!(merges, want, "case {i} merges");
        let copies: Vec<(String, String)> = plan.copies.iter().map(|(id, s)| (id.clone(), s.name().into())).collect();
        let want: Vec<(String, String)> = p["copies"].as_array().unwrap().iter().map(|x| (x["id"].as_str().unwrap().into(), x["loser"].as_str().unwrap().into())).collect();
        assert_eq!(copies, want, "case {i} copies");
        assert_eq!(json_str(&super::super::session::conflicts_to_value(&plan.conflicts)), serde_json::to_string(&p["conflicts"]).unwrap(), "case {i} conflicts");
        uncertain += plan.conflicts.iter().filter(|x| x.uncertain).count();
    }
    assert!(uncertain > 10, "uncertain {uncertain}");
}
