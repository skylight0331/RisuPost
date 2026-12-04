//! Compares against fixtures produced by the Node reference
//! (`server/rust/conformance/gen-hash-fixtures.cjs`, removed with the Node
//! server in 0.9.0: `fixtures.json` is now the frozen reference).

use super::*;
use crate::risusave::unpack;
use base64::Engine;
use bytes::Bytes;

fn b64(s: &str) -> Bytes {
    Bytes::from(base64::engine::general_purpose::STANDARD.decode(s).unwrap())
}

#[test]
fn matches_node_fixtures() {
    let raw = include_str!("fixtures.json");
    let fx: serde_json::Value = serde_json::from_str(raw).unwrap();
    let samples = fx["samples"].as_array().unwrap();
    assert!(samples.len() > 400);
    let mut bad = Vec::new();
    for (i, s) in samples.iter().enumerate() {
        let bytes = b64(s["msgpack"].as_str().unwrap());
        let v = unpack(&bytes, false).unwrap();
        let h = hex(calculate_hash(&v));
        if h != s["hash"].as_str().unwrap() {
            bad.push(format!("#{i} hash {h} != {} for {v:?}", s["hash"]));
        }
        let n = v.normalized();
        let nh = hex(calculate_hash(&n));
        if nh != s["normHash"].as_str().unwrap() {
            bad.push(format!("#{i} normHash {nh} != {}", s["normHash"]));
        }
        // decode-time normalization must agree with normalized()
        let n2 = unpack(&bytes, true).unwrap();
        if hex(calculate_hash(&n2)) != s["normHash"].as_str().unwrap() {
            bad.push(format!("#{i} decode-normalized hash differs"));
        }
        if let Some(j) = s["normJson"].as_str() {
            let mine = crate::jsjson::stringify(&n).unwrap_or_default();
            if mine != j {
                bad.push(format!("#{i} json {mine} != {j}"));
            }
        }
        let fp = message_fingerprint(&v);
        if fp != s["fp"].as_str().unwrap() {
            bad.push(format!("#{i} fp {fp} != {}", s["fp"]));
        }
        // msgpack round trip keeps the value
        let back = unpack(&Bytes::from(crate::risusave::pack(&v)), false).unwrap();
        if !back.deep_eq(&v) && !matches!(v, Value::Num(n) if n.is_nan()) {
            bad.push(format!("#{i} pack roundtrip differs"));
        }
    }
    let msgs = unpack(&b64(fx["prefix"]["messages"].as_str().unwrap()), false).unwrap();
    for c in fx["prefix"]["cases"].as_array().unwrap() {
        let k = c["count"].as_u64().unwrap() as usize;
        let fp = prefix_fingerprint(msgs.as_arr().unwrap(), k);
        if fp != c["fp"].as_str().unwrap() {
            bad.push(format!("prefix {k}: {fp} != {}", c["fp"]));
        }
    }
    assert!(bad.is_empty(), "{} mismatches:\n{}", bad.len(), bad.iter().take(20).cloned().collect::<Vec<_>>().join("\n"));
}

#[test]
fn root_hashes_compose_like_full_hash() {
    let v = crate::jsjson::parse(br#"{"a":[1,2,{"b":"x"}],"characters":[{"chaId":"1"}],"n":1.5}"#).unwrap();
    let mut rh = RootHashes::build(&v);
    assert_eq!(rh.compose(&v), calculate_hash(&v));
    let mut next = v.clone();
    next.set("n", Value::Num(2.0));
    next.delete("a");
    let mut r2 = rh.update(&next, &["n".into(), "a".into()], false);
    assert_eq!(r2.compose(&next), calculate_hash(&next));
}
