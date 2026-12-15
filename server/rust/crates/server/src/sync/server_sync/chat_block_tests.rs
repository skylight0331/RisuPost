use super::*;

const ID: &str = "chat:alice:a1";

fn chat(n: usize, edit: usize) -> Value {
    let rows: Vec<_> = (0..n).map(|i| jsobj! {
        "role" => if i % 2 == 0 { "user" } else { "char" },
        "chatId" => format!("m{i}"), "time" => 1_700_000_000_000.0 + i as f64,
        "data" => if i == edit { "다른 답변".to_owned() } else { format!("the quiet evening {i} 🌙 ").repeat(80) }
    }).collect();
    jsobj! {"id" => "a1", "message" => Value::from(rows), "name" => "대화", "note" => "", "localLore" => Value::new_arr()}
}

fn roundtrip(v: &Value) -> Value {
    crate::risusave::unpack(&bytes::Bytes::from(crate::risusave::pack(v)), false).unwrap()
}

#[test]
fn edits_appends_and_branches_roundtrip_exactly() {
    let base = chat(1035, 2000);
    let signatures = signatures(&IndexMap::from([(ID.to_owned(), base.clone())]));
    for n in [1024, 1034, 1035, 1036, 1100] {
        let mut next = chat(n, 57);
        next.set("postMemory", jsobj! {"budget" => 300.0, "cards" => Value::new_arr()});
        let sent = split(ID, &next, roundtrip(&signatures).get(ID)).unwrap();
        assert!(crate::risusave::pack(&sent).len() < crate::risusave::pack(&next).len() / 6);
        let restored = join(ID, &base, &roundtrip(&sent)).unwrap();
        assert_eq!(crate::risusave::pack(&restored), crate::risusave::pack(&next));
    }
}

#[test]
fn cannot_apply_to_a_changed_basis_or_wrong_chat_or_tamper_with_parts() {
    let base = chat(128, 200);
    let sig = signatures(&IndexMap::from([(ID.to_owned(), base.clone())]));
    let next = chat(129, 57);
    let patch = split(ID, &next, sig.get(ID)).unwrap();
    assert!(join(ID, &chat(128, 1), &patch).is_none());
    assert!(join(ID, &chat(63, 200), &patch).is_none());
    assert!(join("chat:alice:a2", &base, &patch).is_none());
    let mut damaged = patch.clone();
    damaged.set("head", jsobj! {"id" => "a1", "message" => Value::Null});
    assert!(join(ID, &base, &damaged).is_none());
    let mut wrong = patch.get("blocks").as_arr().unwrap().clone();
    wrong[1] = Value::Null;
    damaged = patch.clone();
    damaged.set("blocks", Value::from(wrong));
    assert!(join(ID, &base, &damaged).is_none());
    assert!(split(ID, &next, &Value::Undefined).is_none());
    assert!(split("other", &next, sig.get(ID)).is_none());
    assert!(split(ID, &chat(7, 0), sig.get(ID)).is_none());
    assert!(split(ID, &chat(32, 0), sig.get(ID)).is_none());
}

#[test]
fn compressed_first_push_is_a_standard_gzip_body() {
    use std::io::Read;
    assert!(!encode(&chat(1, 8)).1);
    let chat = chat(140, 8);
    let (bytes, zipped) = encode(&chat);
    assert!(zipped);
    let mut out = Vec::new();
    flate2::read::GzDecoder::new(bytes.as_slice()).read_to_end(&mut out).unwrap();
    assert_eq!(out, crate::risusave::pack(&chat));
}
