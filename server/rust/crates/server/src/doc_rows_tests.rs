//! R11 S2–S4 tests: lossless split/compose, the row store, migration,
//! revert, interruption at every step (0.8.6 contract states), and the
//! partial writes of the server's persist.

use super::*;
use crate::doc_store::{open_with, DocOptions, DocStore, LegacyDoc};
use crate::jsobj;
use crate::storage_format::{self, Folder};

fn kv_with(threshold: usize) -> Arc<Kv> {
    Arc::new(Kv::open_in_memory(threshold).unwrap())
}

fn enc(v: &Value) -> Vec<u8> {
    risusave::encode_legacy(v)
}

fn raw_dec(b: &[u8], normalize: bool) -> Value {
    risusave::decode_raw(&Bytes::copy_from_slice(b), &DecodeOptions { normalize, ..Default::default() }).unwrap()
}

/// An empty row-format folder and its store.
fn rows_store(threshold: usize) -> (Arc<Kv>, RowsDoc) {
    let kv = kv_with(threshold);
    assert_eq!(migrate(&kv, &Failpoint::default()), Migrated::Done);
    let s = RowsDoc::new(kv.clone(), FORMAT, false);
    (kv, s)
}

/// What a legacy store gives back for `v` (write, read, decode): the
/// document in "decoded" form — the only form the server ever holds.
fn legacy_rt(v: &Value) -> Value {
    raw_dec(&enc(v), false)
}

/// The row store keeps `v` exactly: the stored document, the normalized
/// load and the view equal what the legacy bytes give.
fn check_roundtrip(name: &str, store: &RowsDoc, v: &Value) {
    let x = legacy_rt(v);
    let bytes = enc(&x);
    store.write(&store.prepare(&x)).unwrap();
    let got = store.read_encoded().unwrap().unwrap();
    if got[..] != bytes[..] {
        let at = got.iter().zip(bytes.iter()).position(|(a, b)| a != b).unwrap_or(got.len().min(bytes.len()));
        let lo = at.saturating_sub(40);
        panic!(
            "{name}: document bytes differ at {at} at {:?} (got {} / want {} bytes)\n got: {:?}\nwant: {:?}\nvalue: {:?}",
            path(&raw_dec(&got, false), &x, String::new()),
            got.len(),
            bytes.len(),
            String::from_utf8_lossy(&got[lo..(at + 60).min(got.len())]),
            String::from_utf8_lossy(&bytes[lo..(at + 60).min(bytes.len())]),
            x
        );
    }
    let norm = store.load_full_value(true).unwrap().unwrap();
    assert_eq!(enc(&norm), enc(&raw_dec(&bytes, true)), "{name}: normalized load");
    let view = store.load_view_value().unwrap().unwrap();
    let want_view = risusave::decode_view_raw(&Bytes::from(bytes.clone())).unwrap();
    assert_eq!(enc(&view), enc(&want_view), "{name}: view");
    // The same bytes written as a legacy document (import path) give the same rows.
    store.write(&PreparedDoc::from_encoded(bytes.clone())).unwrap();
    assert_eq!(store.read_encoded().unwrap().as_deref(), Some(bytes.as_slice()), "{name}: from encoded bytes");
}

    pub(super) fn path(a: &Value, b: &Value, p: String) -> Option<String> {
        match (a, b) {
            (Value::Obj(x), Value::Obj(y)) => {
                if x.len() != y.len() {
                    return Some(format!("{p} (obj {} vs {})", x.len(), y.len()));
                }
                for ((ka, va), (kb, vb)) in x.iter().zip(y.iter()) {
                    if ka != kb {
                        return Some(format!("{p}.{ka} vs {kb}"));
                    }
                    if let Some(r) = path(va, vb, format!("{p}.{ka}")) {
                        return Some(r);
                    }
                }
                None
            }
            (Value::Arr(x), Value::Arr(y)) => {
                if x.len() != y.len() {
                    return Some(format!("{p} (arr {} vs {})", x.len(), y.len()));
                }
                x.iter().zip(y.iter()).enumerate().find_map(|(i, (va, vb))| path(va, vb, format!("{p}[{i}]")))
            }
            _ => (enc(a) != enc(b)).then(|| p),
        }
    }

fn arr(v: Vec<Value>) -> Value {
    Value::from(v)
}

fn obj_raw(entries: Vec<(&str, Value)>) -> Value {
    Value::from(Obj::from_entries_raw(entries.into_iter().map(|(k, v)| (JsStr::from(k), v)).collect()))
}

fn chat(id: &str, n: usize) -> Value {
    jsobj! {"id" => id, "name" => format!("Chat {id}"), "message" => arr((0..n).map(|i| jsobj! {"role" => "user", "data" => format!("메시지 {i} 🌙\u{E000}")}).collect()), "note" => "", "lastDate" => 1_700_000_000_000.0, "folderId" => Value::Null}
}

fn character(cha: &str, chats: Vec<Value>) -> Value {
    jsobj! {"chaId" => cha, "name" => format!("캐릭터 {cha}"), "desc" => "d", "chats" => arr(chats), "chatFolders" => Value::new_arr()}
}

fn big_obj_with_dups() -> Value {
    let mut e: Vec<(JsStr, Value)> = (0..70).map(|i| (JsStr::from(format!("k{i}")), Value::Num(i as f64))).collect();
    e.push((JsStr::from("k3"), Value::str("again")));
    e.push((JsStr::from("k5"), Value::Undefined));
    Value::from(Obj::from_entries_raw(e))
}

#[test]
fn edge_cases_roundtrip() {
    let (_kv, s) = rows_store(1 << 20);
    let date = Value::Ext(-1, Bytes::from_static(&[0, 0, 0, 1, 2, 3, 4, 5]));
    let cases: Vec<(&str, Value)> = vec![
        ("empty object", Value::new_obj()),
        ("null root", Value::Null),
        ("array root", arr(vec![Value::Num(1.0)])),
        ("string root", Value::str("x")),
        ("plain", jsobj! {"temperature" => 80.0, "characters" => arr(vec![character("a", vec![chat("c1", 3), chat("c2", 0)])]), "botPresets" => arr(vec![jsobj! {"name" => "P"}])}),
        ("characters not an array", jsobj! {"characters" => jsobj! {"a" => 1.0}, "x" => 1.0}),
        ("characters null", jsobj! {"characters" => Value::Null}),
        ("character without chaId", jsobj! {"characters" => arr(vec![jsobj! {"name" => "n", "chats" => arr(vec![chat("c", 1)])}])}),
        ("numeric chaId", jsobj! {"characters" => arr(vec![jsobj! {"chaId" => 5.0, "chats" => arr(vec![chat("c", 1)])}])}),
        ("duplicate chaId", jsobj! {"characters" => arr(vec![character("a", vec![chat("c1", 1)]), character("a", vec![chat("c1", 2)])])}),
        ("duplicate chat id", jsobj! {"characters" => arr(vec![character("a", vec![chat("c1", 1), chat("c1", 2), chat("", 1)])])}),
        ("chats not an array", jsobj! {"characters" => arr(vec![jsobj! {"chaId" => "a", "chats" => "nope"}])}),
        ("odd chats", jsobj! {"characters" => arr(vec![character("a", vec![Value::Null, Value::Undefined, Value::Num(3.0), jsobj! {"id" => "s", "_stub" => true, "name" => "stub only"}, jsobj! {"id" => "h", "_stub" => true, "message" => arr(vec![])}, jsobj! {"message" => "text"}])])}),
        ("ids with slashes", jsobj! {"characters" => arr(vec![character("a/b%2F", vec![chat("c/1%", 1), chat("c%2F1", 1)])])}),
        ("non-character entries", jsobj! {"characters" => arr(vec![Value::Null, Value::Num(1.0), arr(vec![]), Value::Undefined, character("z", vec![])])}),
        ("undefined and odd values", jsobj! {"a" => Value::Undefined, "nan" => f64::NAN, "inf" => f64::INFINITY, "negzero" => -0.0, "bin" => Value::Bin(Bytes::from_static(b"\x00\x01")), "date" => date.clone(), "ext" => Value::Ext(5, Bytes::from_static(b"xyz")), "modules" => Value::Undefined, "characters" => arr(vec![character("a", vec![jsobj! {"id" => "u", "message" => arr(vec![Value::Undefined, date.clone()]), "x" => Value::Undefined}])])}),
        ("index-like keys", jsobj! {"0" => 1.0, "1" => 2.0, "b" => 3.0, "characters" => arr(vec![])}),
        ("__proto__ key", jsobj! {"__proto__" => 1.0, "characters" => arr(vec![])}),
        ("root with duplicate keys", Value::from(Obj::from_entries_raw({
            let mut e: Vec<(JsStr, Value)> = (0..70).map(|i| (JsStr::from(format!("s{i}")), Value::Num(i as f64))).collect();
            e.push((JsStr::from("characters"), arr(vec![character("a", vec![chat("c", 1)])])));
            e.push((JsStr::from("s3"), Value::str("dup")));
            e.push((JsStr::from("modules"), arr(vec![])));
            e
        }))),
        ("character with duplicate keys", jsobj! {"characters" => arr(vec![{
            let mut c = big_obj_with_dups();
            c.set("chaId", Value::str("d"));
            c.set("chats", arr(vec![chat("c", 2)]));
            c
        }])}),
        ("chat with 64+ keys", jsobj! {"characters" => arr(vec![character("a", vec![{
            let mut c = chat("big", 2);
            for i in 0..70 { c.set(&format!("f{i}"), Value::Num(i as f64)); }
            c
        }])])}),
        ("chat with duplicate keys", jsobj! {"characters" => arr(vec![character("a", vec![{
            let mut c = big_obj_with_dups();
            c.set("id", Value::str("dd"));
            c.set("message", arr(vec![]));
            c
        }])])}),
        ("split keys of every kind", jsobj! {"modules" => Value::Null, "botPresets" => jsobj! {"x" => 1.0}, "personas" => Value::str("p"), "plugins" => arr(vec![big_obj_with_dups()]), "loadouts" => Value::Num(3.0), "characters" => arr(vec![])}),
        ("chat stub fields in odd order", jsobj! {"characters" => arr(vec![character("a", vec![obj_raw(vec![("modules", arr(vec![])), ("message", arr(vec![Value::Num(1.0)])), ("folderId", Value::str("f")), ("zz", Value::Num(1.0)), ("id", Value::str("o")), ("lastDate", Value::Undefined)])])])}),
        ("5000 messages", jsobj! {"characters" => arr(vec![character("long", vec![chat("l", 5000)])])}),
    ];
    for (name, v) in &cases {
        check_roundtrip(name, &s, v);
    }
}

// ── random documents ──

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }
    fn below(&mut self, n: u64) -> u64 {
        self.next() % n.max(1)
    }
    fn chance(&mut self, p: u64) -> bool {
        self.below(100) < p
    }
}

fn rand_key(r: &mut Rng) -> String {
    match r.below(10) {
        0 => r.below(5).to_string(),
        1 => ["id", "name", "_stub", "message", "chaId", "chats", "lastDate", "folderId", "modules", "botPresets"][r.below(10) as usize].to_string(),
        2 => "__proto__".into(),
        3 => format!("키{}", r.below(50)),
        _ => format!("k{}", r.below(40)),
    }
}

fn rand_scalar(r: &mut Rng) -> Value {
    match r.below(14) {
        0 => Value::Undefined,
        1 => Value::Null,
        2 => Value::Bool(r.chance(50)),
        3 => Value::Num(r.below(300) as f64 - 100.0),
        4 => Value::Num((r.next() as f64) / 3.0),
        5 => Value::Num([f64::NAN, -0.0, f64::INFINITY, 1e300, -2147483649.0, 4294967296.0][r.below(6) as usize]),
        6 => Value::Bin(Bytes::from((0..r.below(40)).map(|i| i as u8).collect::<Vec<_>>())),
        7 => Value::Ext(-1, Bytes::from(if r.chance(50) { vec![0, 0, 1, 2] } else { vec![0, 0, 0, 1, 2, 3, 4, 5] })),
        8 => Value::Ext(3, Bytes::from_static(b"ab")),
        9 => Value::str(&"가나다 🌙 \u{E000} \"q\"".repeat(r.below(4) as usize)),
        _ => Value::str(&format!("s{}", r.below(1000))),
    }
}

fn rand_value(r: &mut Rng, depth: u32) -> Value {
    if depth == 0 || r.chance(45) {
        return rand_scalar(r);
    }
    if r.chance(50) {
        arr((0..r.below(6)).map(|_| rand_value(r, depth - 1)).collect())
    } else {
        let n = if r.chance(8) { 64 + r.below(10) } else { r.below(7) };
        let e: Vec<(JsStr, Value)> = (0..n).map(|i| (JsStr::from(if n >= 64 && r.chance(90) { format!("w{i}") } else { rand_key(r) }), rand_value(r, depth - 1))).collect();
        Value::from(Obj::from_entries_raw(e))
    }
}

fn rand_chat(r: &mut Rng, i: usize) -> Value {
    if r.chance(10) {
        return rand_value(r, 2);
    }
    let mut c = jsobj! {"name" => format!("chat {i}"), "message" => arr((0..r.below(5)).map(|_| rand_value(r, 2)).collect())};
    if !r.chance(10) {
        c.set("id", if r.chance(5) { Value::Num(i as f64) } else { Value::from(format!("c{}", r.below(6))) });
    }
    for _ in 0..r.below(3) {
        let k = rand_key(r);
        c.set(&k, rand_value(r, 2));
    }
    c
}

fn rand_doc(r: &mut Rng) -> Value {
    let mut root = Obj::new();
    for _ in 0..r.below(8) {
        root.insert(rand_key(r), rand_value(r, 3));
    }
    for k in SPLIT_KEYS {
        if r.chance(40) {
            root.insert(*k, rand_value(r, 3));
        }
    }
    let chars: Vec<Value> = (0..r.below(6))
        .map(|i| {
            if r.chance(10) {
                return rand_value(r, 2);
            }
            let mut c = jsobj! {"chaId" => if r.chance(8) { Value::Undefined } else { Value::from(format!("ch{}", r.below(5))) }, "name" => format!("n{i}")};
            if !r.chance(10) {
                c.set("chats", arr((0..r.below(5) as usize).map(|j| rand_chat(r, j)).collect()));
            }
            for _ in 0..r.below(3) {
                let k = rand_key(r);
                c.set(&k, rand_value(r, 2));
            }
            c
        })
        .collect();
    let pos = r.below(root.len() as u64 + 1) as usize;
    let mut e: Vec<(JsStr, Value)> = root.iter().map(|(k, v)| (k.clone(), v.clone())).collect();
    if !e.iter().any(|(k, _)| k.as_str() == "characters") {
        e.insert(pos.min(e.len()), (JsStr::from("characters"), if r.chance(5) { rand_value(r, 1) } else { arr(chars) }));
    }
    Value::from(Obj::from_entries_raw(e))
}

#[test]
fn random_documents_roundtrip() {
    for (threshold, seed) in [(1 << 20, 0x9E3779B97F4A7C15u64), (64, 0x1234567u64)] {
        let (_kv, s) = rows_store(threshold);
        let mut r = Rng(seed);
        for i in 0..400 {
            let d = rand_doc(&mut r);
            check_roundtrip(&format!("random #{i} (threshold {threshold})"), &s, &d);
        }
    }
}

#[test]
fn node_fixture_databases_roundtrip() {
    use base64::Engine;
    let f: serde_json::Value = serde_json::from_str(include_str!("sync/tests/fixtures.json")).unwrap();
    let (_kv, s) = rows_store(4096);
    let mut n = 0;
    for (i, sample) in f["db"].as_array().unwrap().iter().enumerate() {
        let b = base64::engine::general_purpose::STANDARD.decode(sample["db"].as_str().unwrap()).unwrap();
        let v = risusave::unpack(&Bytes::from(b), false).unwrap();
        check_roundtrip(&format!("fixture db {i}"), &s, &v);
        n += 1;
    }
    assert!(n > 100, "{n} fixture databases");
}

fn golden_074_db() -> Vec<u8> {
    let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../test/golden/fixtures/backup/golden-0.7.4.bin");
    let data = std::fs::read(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()));
    let mut fp = crate::backup::FrameParser::default();
    fp.push(&data);
    while let Some((name, bytes)) = fp.next_entry() {
        if name == "database.risudat" {
            return bytes.to_vec();
        }
    }
    panic!("no database.risudat in the golden backup");
}

#[test]
fn golden_074_backup_document_roundtrip_and_migrates() {
    let db = golden_074_db();
    let (_kv, s) = rows_store(1 << 20);
    check_roundtrip("golden 0.7.4", &s, &raw_dec(&db, false));
    // As a legacy folder that migrates.
    let kv = kv_with(1 << 20);
    kv.set(DB_BLOB_KEY, &db).unwrap();
    let o = open_with(kv.clone(), &DocOptions { want_rows: true, ..Default::default() }).unwrap();
    assert_eq!(o.store.kind(), DocKind::Rows(FORMAT));
    assert_eq!(o.store.read_encoded().unwrap().unwrap(), enc(&raw_dec(&db, false)));
    assert_eq!(kv.get(LEGACY_KEPT_KEY).unwrap().unwrap(), db, "the old document is kept, byte for byte");
    assert_eq!(kv.get(DB_BLOB_KEY).unwrap(), None);
}

// ── the store ──

#[test]
fn chunked_rows_and_garbage_collection() {
    let (kv, s) = rows_store(4096);
    let d = jsobj! {"characters" => arr(vec![character("a", vec![chat("long", 3000)])]), "x" => 1.0};
    check_roundtrip("chunked", &s, &d);
    assert!(s.is_chunked().unwrap());
    let blobs = |kv: &Kv| -> (i64, i64) {
        let c = kv.lock();
        (c.query_row("SELECT COUNT(*) FROM doc_blobs", [], |r| r.get(0)).unwrap(), c.query_row("SELECT COUNT(*) FROM doc_chunks", [], |r| r.get(0)).unwrap())
    };
    let (b0, c0) = blobs(&kv);
    // Append to the long chat: most chunks stay; the old blob goes.
    let mut d2 = legacy_rt(&d);
    let mut ch = d2.get("characters").at(0).get("chats").at(0).clone();
    let mut m = ch.get("message").as_arr().unwrap().clone();
    m.push(jsobj! {"role" => "char", "data" => "새 메시지"});
    ch.set("message", arr(m));
    let mut c = d2.get("characters").at(0).clone();
    c.set("chats", arr(vec![ch]));
    d2.set("characters", arr(vec![c]));
    s.write(&s.prepare(&d2)).unwrap();
    assert_eq!(s.read_encoded().unwrap().unwrap(), enc(&d2));
    let (b1, c1) = blobs(&kv);
    assert_eq!(b1, b0, "replaced blobs are collected");
    assert!(c1 < c0 + 5, "an append adds a few chunks ({c0} → {c1})");
    // Nothing references a blob that is gone.
    let missing: i64 = kv.lock().query_row("SELECT COUNT(*) FROM doc_rows r WHERE NOT EXISTS (SELECT 1 FROM doc_blobs b WHERE b.hash = r.hash)", [], |r| r.get(0)).unwrap();
    assert_eq!(missing, 0);
}

#[test]
fn damaged_rows_are_refused_not_dropped() {
    let (kv, s) = rows_store(1 << 20);
    s.write(&s.prepare(&jsobj! {"characters" => arr(vec![character("a", vec![chat("c", 2)])])})).unwrap();
    kv.lock().execute("UPDATE doc_blobs SET data = X'00' WHERE hash = (SELECT hash FROM doc_rows WHERE id = 'doc/chat/a/c')", []).unwrap();
    let e = s.read_encoded().unwrap_err().to_string();
    assert!(e.contains("damaged"), "{e}");
    // The view does not need the chat row.
    assert!(s.load_view_value().unwrap().is_some());
}

#[test]
fn snapshots_on_rows() {
    let (kv, s) = rows_store(1 << 20);
    let one = legacy_rt(&jsobj! {"v" => 1.0, "characters" => arr(vec![character("a", vec![chat("c", 5)])])});
    let two = legacy_rt(&jsobj! {"v" => 2.0, "characters" => arr(vec![character("a", vec![chat("c", 6)]), character("b", vec![])])});
    s.snapshot_to("database/dbbackup-1.bin").unwrap();
    assert_eq!(kv.get("database/dbbackup-1.bin").unwrap(), None, "no document, no snapshot");
    s.write(&s.prepare(&one)).unwrap();
    s.snapshot_to("database/dbbackup-1.bin").unwrap();
    assert_eq!(kv.get("database/dbbackup-1.bin").unwrap().unwrap(), SNAP_MARKER);
    assert_eq!(s.snapshot_cost("database/dbbackup-1.bin").unwrap(), 0, "shares every row with the live document");
    s.write(&s.prepare(&two)).unwrap();
    assert!(s.snapshot_cost("database/dbbackup-1.bin").unwrap() > 0);
    assert!(s.snapshot_size("database/dbbackup-1.bin").unwrap().unwrap() > 0);
    assert_eq!(s.read_snapshot_encoded("database/dbbackup-1.bin").unwrap().unwrap(), enc(&one));
    // A legacy snapshot from before the migration still restores.
    kv.set("database/dbbackup-2.bin", &enc(&two)).unwrap();
    kv.tx(|c| s.restore_from_in(c, "database/dbbackup-1.bin")).unwrap();
    assert_eq!(s.read_encoded().unwrap().unwrap(), enc(&one));
    kv.tx(|c| s.restore_from_in(c, "database/dbbackup-2.bin")).unwrap();
    assert_eq!(s.read_encoded().unwrap().unwrap(), enc(&two));
    kv.tx(|c| s.restore_from_in(c, "database/dbbackup-missing.bin")).unwrap();
    assert_eq!(s.read_encoded().unwrap().unwrap(), enc(&two), "a missing snapshot changes nothing");
    // Deleting the marker (snapshot rotation) frees what only it held.
    kv.del("database/dbbackup-1.bin").unwrap();
    s.gc().unwrap();
    let left: i64 = kv.lock().query_row("SELECT COUNT(*) FROM doc_snapshot_rows", [], |r| r.get(0)).unwrap();
    assert_eq!(left, 0);
    let unused: i64 = kv.lock().query_row("SELECT COUNT(*) FROM doc_blobs b WHERE NOT EXISTS (SELECT 1 FROM doc_rows r WHERE r.hash = b.hash)", [], |r| r.get(0)).unwrap();
    assert_eq!(unused, 0);
}

#[test]
fn snapshot_rotation_through_the_shared_code() {
    let (kv, s) = rows_store(1 << 20);
    kv.set(crate::snapshots::LIMIT_COUNT_KEY, b"2").unwrap();
    let mut last = None;
    for i in 0..5 {
        s.write(&s.prepare(&jsobj! {"i" => i as f64, "characters" => arr(vec![character("a", vec![chat("c", i + 1)])])})).unwrap();
        crate::snapshots::create_backup_and_rotate(&s, &mut last, 0, true).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(120));
    }
    let keys = crate::snapshots::list_keys(&kv).unwrap();
    assert_eq!(keys.len(), 2);
    let snaps: i64 = kv.lock().query_row("SELECT COUNT(DISTINCT snap) FROM doc_snapshot_rows", [], |r| r.get(0)).unwrap();
    assert_eq!(snaps, 2, "maps of rotated-out snapshots are collected");
}

// ── migration, revert, interruption ──

fn legacy_folder(threshold: usize) -> (Arc<Kv>, Value) {
    let kv = kv_with(threshold);
    let d = legacy_rt(&jsobj! {"temperature" => 80.0, "botPresets" => arr(vec![jsobj! {"id" => "p", "name" => "P"}]),
        "characters" => arr(vec![character("a", vec![chat("c1", 40), chat("c2", 2)]), character("b", vec![chat("d1", 1)])])});
    kv.set(DB_BLOB_KEY, &enc(&d)).unwrap();
    kv.set("database/dbbackup-100.bin", &enc(&d)).unwrap();
    (kv, d)
}

fn folder(kv: &Kv) -> Folder {
    storage_format::inspect(kv).unwrap()
}

fn rows_count(kv: &Kv) -> i64 {
    kv.lock().query_row("SELECT COUNT(*) FROM doc_rows", [], |r| r.get(0)).unwrap_or(0)
}

#[test]
fn migration_success() {
    let (kv, d) = legacy_folder(4096);
    let o = open_with(kv.clone(), &DocOptions { want_rows: true, ..Default::default() }).unwrap();
    assert!(o.lock.is_none());
    assert_eq!(o.store.kind(), DocKind::Rows(FORMAT));
    assert_eq!(o.store.read_encoded().unwrap().unwrap(), enc(&d));
    assert!(matches!(folder(&kv), Folder::NewFormat(ref l) if l.state.as_deref() == Some("active")), "0.8.6 locks this folder");
    assert_eq!(kv.get(LEGACY_KEPT_KEY).unwrap().unwrap(), enc(&d));
    assert_eq!(kv.get(DB_BLOB_KEY).unwrap(), None);
    // Reopened without the flag: stays rows (the data lives there).
    let o = open_with(kv.clone(), &DocOptions::default()).unwrap();
    assert_eq!(o.store.kind(), DocKind::Rows(FORMAT));
    // The old snapshot still restores.
    kv.tx(|c| o.store.restore_from_in(c, "database/dbbackup-100.bin")).unwrap();
    assert_eq!(o.store.read_encoded().unwrap().unwrap(), enc(&d));
}

#[test]
fn flag_off_changes_nothing() {
    let (kv, d) = legacy_folder(4096);
    let before: i64 = kv.lock().query_row("SELECT COUNT(*) FROM sqlite_master", [], |r| r.get(0)).unwrap();
    let o = open_with(kv.clone(), &DocOptions::default()).unwrap();
    assert_eq!(o.store.kind(), DocKind::Legacy);
    let after: i64 = kv.lock().query_row("SELECT COUNT(*) FROM sqlite_master", [], |r| r.get(0)).unwrap();
    assert_eq!(before, after, "no table is created");
    assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), enc(&d));
    assert_eq!(kv.get(DOC_META_KEY).unwrap(), None);
}

#[test]
fn migration_interrupted_at_every_step() {
    for &fp_name in FAILPOINTS.iter().filter(|f| f.starts_with("migrate:")) {
        // The process dies there (no clean-up).
        let (kv, d) = legacy_folder(4096);
        let fp = Failpoint { name: Some(fp_name.into()), mode: Some(FailMode::Die), ..Default::default() };
        assert_eq!(migrate(&kv, &fp), Migrated::Died, "{fp_name}");
        let f = folder(&kv);
        if fp_name == "migrate:after-commit" {
            assert!(matches!(f, Folder::NewFormat(_)), "{fp_name}: committed → 0.8.6 locks: {f:?}");
        } else {
            assert_eq!(f, Folder::Migrating, "{fp_name}: 0.8.6 opens it normally");
            assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), enc(&d), "{fp_name}: database.bin untouched");
            // 0.8.6 may write meanwhile: the next migration takes that along.
            let d2 = legacy_rt(&jsobj! {"temperature" => 1.0, "characters" => arr(vec![character("z", vec![chat("z1", 3)])])});
            kv.set(DB_BLOB_KEY, &enc(&d2)).unwrap();
            // Restart without the flag: the rows go, legacy as before.
            let kv2 = kv.clone();
            let o = open_with(kv2, &DocOptions::default()).unwrap();
            assert_eq!(o.store.kind(), DocKind::Legacy, "{fp_name}");
            assert_eq!(folder(&kv), Folder::Legacy);
            assert_eq!(rows_count(&kv), 0, "{fp_name}: leftover rows removed");
            assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), enc(&d2));
            // Put it back in the interrupted state and restart with the flag: migrates afresh.
            assert_eq!(migrate(&kv, &fp), Migrated::Died);
            let o = open_with(kv.clone(), &DocOptions { want_rows: true, ..Default::default() }).unwrap();
            assert_eq!(o.store.kind(), DocKind::Rows(FORMAT), "{fp_name}");
            assert_eq!(o.store.read_encoded().unwrap().unwrap(), enc(&d2), "{fp_name}: what 0.8.6 wrote was carried over");
            continue;
        }
        let o = open_with(kv.clone(), &DocOptions::default()).unwrap();
        assert_eq!(o.store.read_encoded().unwrap().unwrap(), enc(&d), "{fp_name}");
    }
}

#[test]
fn migration_errors_roll_back_to_legacy() {
    for &fp_name in FAILPOINTS.iter().filter(|f| f.starts_with("migrate:") && **f != "migrate:after-commit") {
        let (kv, d) = legacy_folder(4096);
        let fp = Failpoint { name: Some(fp_name.into()), mode: Some(FailMode::Error), ..Default::default() };
        assert!(matches!(migrate(&kv, &fp), Migrated::Failed(_)), "{fp_name}");
        assert_eq!(folder(&kv), Folder::Legacy, "{fp_name}: marker removed with the rows (contract 4)");
        assert_eq!(rows_count(&kv), 0);
        assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), enc(&d));
        assert_eq!(tries(&kv), 1);
    }
    // After MAX_TRIES failures the start stops trying.
    let (kv, _d) = legacy_folder(4096);
    for _ in 0..MAX_TRIES {
        let _ = migrate(&kv, &Failpoint { name: Some("migrate:after-rows".into()), mode: Some(FailMode::Error), ..Default::default() });
    }
    let o = open_with(kv.clone(), &DocOptions { want_rows: true, ..Default::default() }).unwrap();
    assert_eq!(o.store.kind(), DocKind::Legacy);
}

#[test]
fn a_document_that_does_not_decode_stays_legacy() {
    let kv = kv_with(4096);
    kv.set(DB_BLOB_KEY, b"\x00RISUSAVE\x00\x07\xc1garbage").unwrap();
    let o = open_with(kv.clone(), &DocOptions { want_rows: true, ..Default::default() }).unwrap();
    assert_eq!(o.store.kind(), DocKind::Legacy);
    assert_eq!(folder(&kv), Folder::Legacy);
    assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), b"\x00RISUSAVE\x00\x07\xc1garbage");
}

fn migrated_with_snapshot(threshold: usize) -> (Arc<Kv>, Arc<dyn DocStore>, Value, Value) {
    let (kv, d) = legacy_folder(threshold);
    let o = open_with(kv.clone(), &DocOptions { want_rows: true, ..Default::default() }).unwrap();
    o.store.snapshot_to("database/dbbackup-200.bin").unwrap();
    let d2 = legacy_rt(&jsobj! {"temperature" => 5.0, "characters" => arr(vec![character("a", vec![chat("c1", 41)])])});
    o.store.write(&o.store.prepare(&d2)).unwrap();
    (kv, o.store, d, d2)
}

#[test]
fn revert_writes_the_old_format_back() {
    let (kv, store, d, d2) = migrated_with_snapshot(4096);
    revert(&kv, &Failpoint::default()).unwrap();
    assert_eq!(folder(&kv), Folder::Legacy, "0.8.x opens it");
    assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), enc(&d2));
    assert_eq!(kv.get("database/dbbackup-200.bin").unwrap().unwrap(), enc(&d), "row snapshot written back");
    assert_eq!(kv.get("database/dbbackup-100.bin").unwrap().unwrap(), enc(&d), "legacy snapshot untouched");
    assert_eq!(rows_count(&kv), 0);
    assert_eq!(kv.get(SETTING_KEY).unwrap().unwrap(), b"legacy");
    drop(store);
    let o = open_with(kv.clone(), &DocOptions::default()).unwrap();
    assert_eq!(o.store.kind(), DocKind::Legacy);
    assert_eq!(LegacyDoc::new(kv.clone()).read_encoded().unwrap().unwrap(), enc(&d2));
}

#[test]
fn revert_interrupted_at_every_step() {
    for &fp_name in FAILPOINTS.iter().filter(|f| f.starts_with("revert:")) {
        let (kv, _store, _d, d2) = migrated_with_snapshot(4096);
        let fp = Failpoint { name: Some(fp_name.into()), mode: Some(FailMode::Die), ..Default::default() };
        assert!(revert(&kv, &fp).is_err(), "{fp_name}");
        // The marker is still there: 0.8.6 locks (with or without database.bin).
        assert!(matches!(folder(&kv), Folder::NewFormat(ref l) if l.state.as_deref() == Some("active")), "{fp_name}");
        // 0.9 opens the rows as before; the data is whole.
        let o = open_with(kv.clone(), &DocOptions::default()).unwrap();
        assert_eq!(o.store.kind(), DocKind::Rows(FORMAT), "{fp_name}");
        assert_eq!(o.store.read_encoded().unwrap().unwrap(), enc(&d2), "{fp_name}");
        // And the revert can be done again.
        revert(&kv, &Failpoint::default()).unwrap();
        assert_eq!(folder(&kv), Folder::Legacy);
        assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), enc(&d2), "{fp_name}");
    }
}

#[test]
fn start_rules_for_leftovers_and_foreign_markers() {
    // Rows without a marker (a clean-up that stopped): removed, legacy kept.
    let (kv, d) = legacy_folder(4096);
    kv.tx(|c| {
        ensure_tables(c)?;
        c.execute("INSERT INTO doc_rows (id, hash, size, updated_at) VALUES ('doc/root', 'x', 1, 1)", [])?;
        Ok(())
    })
    .unwrap();
    let o = open_with(kv.clone(), &DocOptions::default()).unwrap();
    assert_eq!(o.store.kind(), DocKind::Legacy);
    assert_eq!(rows_count(&kv), 0);
    assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), enc(&d));
    // An active marker this build did not write (no `doc` field): locked as in 0.8.6.
    let kv = kv_with(4096);
    kv.set(DOC_META_KEY, br#"{"format":2,"state":"active","rev":1}"#).unwrap();
    assert!(open_with(kv.clone(), &DocOptions { want_rows: true, ..Default::default() }).unwrap().lock.is_some());
    // An active marker whose rows are gone: locked, never an empty database.
    kv.set(DOC_META_KEY, br#"{"format":2,"state":"active","rev":1,"doc":true}"#).unwrap();
    assert!(open_with(kv.clone(), &DocOptions::default()).unwrap().lock.is_some());
    // A newer format: locked.
    kv.set(DOC_META_KEY, br#"{"format":3,"state":"active","doc":false}"#).unwrap();
    assert!(open_with(kv.clone(), &DocOptions::default()).unwrap().lock.is_some());
    // A new folder with the flag: an empty row store (no document, a new user).
    let kv = kv_with(4096);
    let o = open_with(kv.clone(), &DocOptions { want_rows: true, ..Default::default() }).unwrap();
    assert_eq!(o.store.kind(), DocKind::Rows(FORMAT));
    assert!(o.lock.is_none());
    assert_eq!(o.store.size().unwrap(), None);
    assert_eq!(o.store.fingerprint().unwrap(), None);
}

// ── the server's persist: only changed rows, same document ──

mod persist {
    use super::*;
    use crate::db::{DbCtx, DbState, REMOTE_MIGRATION_MARKER};

    fn ctx() -> DbCtx {
        ctx_with(false)
    }

    fn ctx_with(verify: bool) -> DbCtx {
        let kv = kv_with(64 * 1024);
        kv.set(REMOTE_MIGRATION_MARKER, b"done").unwrap();
        DbCtx::with_options(kv, None, 300_000, 30_000, DocOptions { want_rows: true, verify, ..Default::default() }).unwrap()
    }

    /// The rows on disk are exactly the rows a full write of `expected`
    /// gives (ids and content hashes) — no verify mode, no rewrite behind
    /// the test's back.
    fn rows_equal_full_write(ctx: &DbCtx, expected: &Value, what: &str) {
        let mut want: Vec<(String, String)> = split(expected, &|_| true).rows.into_iter().map(|(id, b)| (id, sha_hex(&b.unwrap()))).collect();
        want.sort();
        let got: Vec<(String, String)> = {
            let c = ctx.kv.lock();
            let mut s = c.prepare("SELECT id, hash FROM doc_rows ORDER BY id").unwrap();
            s.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(|r| r.unwrap()).collect()
        };
        if got != want {
            let wrong: Vec<&String> = want.iter().filter(|w| !got.contains(w)).map(|w| &w.0).collect();
            let extra: Vec<&String> = got.iter().filter(|g| !want.contains(g)).map(|g| &g.0).collect();
            panic!("{what}: rows differ from a full write; stale/missing {wrong:?}, extra {extra:?}");
        }
        assert_eq!(ctx.doc.read_encoded().unwrap().unwrap(), enc(expected), "{what}: document bytes");
    }

    fn msg(i: usize) -> Value {
        jsobj! {"role" => if i % 2 == 0 { "user" } else { "char" }, "data" => format!("메시지 {i}"), "chatId" => format!("m{i}")}
    }

    fn start_doc() -> Value {
        jsobj! {"temperature" => 80.0, "botPresets" => arr(vec![jsobj! {"id" => "p1", "name" => "Default"}]), "botPresetsId" => 0.0,
            "modules" => arr(vec![jsobj! {"id" => "mod-1", "name" => "M"}]), "personas" => Value::new_arr(),
            "characters" => arr((0..6).map(|c| jsobj! {"chaId" => format!("c{c}"), "name" => format!("n{c}"), "chatFolders" => Value::new_arr(),
                "chats" => arr((0..3).map(|k| jsobj! {"id" => format!("c{c}-{k}"), "name" => format!("Chat {k}"), "message" => arr((0..4).map(msg).collect()), "lastDate" => 1.0}).collect())}).collect())}
    }

    fn rows_written(ctx: &DbCtx) -> Vec<(String, i64)> {
        let c = ctx.kv.lock();
        let mut s = c.prepare("SELECT id, updated_at FROM doc_rows ORDER BY id").unwrap();
        s.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().map(|r| r.unwrap()).collect()
    }

    #[test]
    fn lazy_reads_and_saves_match_full_hydration_including_renames() {
        let lazy = ctx();
        let full = ctx();
        let initial = start_doc();
        for db in [&lazy, &full] { db.doc.write(&db.doc.prepare(&initial)).unwrap(); }
        let (mut a, mut b) = (DbState::default(), DbState::default());
        lazy.load_cache_if_missing(&mut a, false).unwrap();
        full.load_cache_if_missing(&mut b, false).unwrap();
        full.ensure_chat_store(&mut b).unwrap();
        assert!(lazy.claim_warm(&mut a).is_none());
        for n in 0..40 {
            let ci = n % 6;
            let index = n % 3;
            let cha = format!("c{ci}");
            let id = format!("{cha}-{index}");
            let mut chat = lazy.deferred_chat(&a, &cha, &id).unwrap().unwrap();
            assert_eq!(enc(&chat), enc(&b.chat_store.as_ref().unwrap()[&cha][&id]));
            chat.set("message", arr((0..10 + n).map(msg).collect()));
            chat.set("note", Value::from(format!("save {n}")));
            for (db, st) in [(&lazy, &mut a), (&full, &mut b)] {
                db.stage_chat(st, cha.clone(), id.clone(), chat.clone());
                let mut view = st.cache.clone().unwrap();
                view.set("temperature", Value::Num(n as f64));
                // Change the name of another chat in the same character row.
                let mut chars = view.get("characters").clone();
                let mut rooms = chars.at(ci).get("chats").clone();
                rooms.arr_mut().unwrap()[(index + 1) % 3].set("name", format!("new {n}").into());
                chars.arr_mut().unwrap()[ci].set("chats", rooms);
                view.set("characters", chars);
                db.set_cache(st, view, None);
                db.persist_cache_with_chats(st).unwrap();
            }
            assert!(a.chat_store.is_none());
            assert_eq!(lazy.doc.read_encoded().unwrap(), full.doc.read_encoded().unwrap(), "edit {n}");
        }
    }

    #[test]
    fn structural_fallback_includes_pending_writes_before_materializing() {
        let db = ctx();
        let mut st = DbState::default();
        db.doc.write(&db.doc.prepare(&start_doc())).unwrap();
        db.load_cache_if_missing(&mut st, false).unwrap();
        let mut chat = db.deferred_chat(&st, "c2", "c2-1").unwrap().unwrap();
        chat.set("note", "fresh".into());
        db.stage_chat(&mut st, "c2".into(), "c2-1".into(), chat.clone());
        assert_eq!(db.deferred_chat(&st, "c2", "c2-1").unwrap().unwrap().get("note").as_str(), Some("fresh"));
        let mut view = st.cache.clone().unwrap();
        let mut chars = view.get("characters").clone();
        chars.arr_mut().unwrap().pop();
        view.set("characters", chars);
        db.set_cache(&mut st, view, None);
        db.persist_cache_with_chats(&mut st).unwrap();
        let loaded = db.doc.load_full_value(true).unwrap().unwrap();
        assert_eq!(loaded.get("characters").as_arr().unwrap().len(), 5);
        assert_eq!(enc(loaded.get("characters").at(2).get("chats").at(1)), enc(&chat));
        assert!(st.chat_store.is_some());
    }

    #[test]
    fn random_edits_write_the_same_document_as_a_full_write() {
        for seed in [0xDEADBEEFu64, 0x5EED_0001, 0x5EED_0002] {
            random_edits(seed);
        }
    }

    fn chat_ids(view: &Value, ci: usize) -> Vec<String> {
        view.get("characters").at(ci).get("chats").as_arr().map(|a| a.iter().filter_map(|c| c.get("id").as_str().map(str::to_string)).collect()).unwrap_or_default()
    }

    fn random_edits(seed: u64) {
        let ctx = ctx();
        assert_eq!(ctx.doc.kind(), DocKind::Rows(FORMAT));
        ctx.doc.write(&ctx.doc.prepare(&start_doc())).unwrap();
        let mut st = DbState::default();
        assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
        ctx.ensure_chat_store(&mut st).unwrap();
        let mut r = Rng(seed);
        let mut partial_writes = 0;
        let mut kinds = [0usize; 12];
        for step in 0..200 {
            let mut view = st.cache.clone().unwrap();
            let n_chars = view.get("characters").as_arr().unwrap().len();
            let kind = r.below(12) as usize;
            kinds[kind] += 1;
            match kind {
                0 => view.set("temperature", Value::Num(step as f64)),
                1 => {
                    let mut p = view.get("botPresets").clone();
                    p.arr_mut().unwrap().push(jsobj! {"id" => format!("p{step}"), "name" => "x"});
                    view.set("botPresets", p);
                }
                2 if n_chars > 0 => {
                    let i = r.below(n_chars as u64) as usize;
                    let mut chars = view.get("characters").clone();
                    chars.arr_mut().unwrap()[i].set("desc", Value::from(format!("d{step}")));
                    view.set("characters", chars);
                }
                3 => {
                    let mut chars = view.get("characters").clone();
                    chars.arr_mut().unwrap().push(jsobj! {"chaId" => format!("new{step}"), "name" => "new", "chats" => arr(vec![jsobj! {"id" => format!("new{step}-0"), "name" => "Chat", "_stub" => true}])});
                    view.set("characters", chars);
                    st.chat_store.as_mut().unwrap().entry(format!("new{step}")).or_default().insert(format!("new{step}-0"), jsobj! {"id" => format!("new{step}-0"), "name" => "Chat", "message" => arr(vec![msg(0)])});
                }
                4 if n_chars > 1 => {
                    let i = r.below(n_chars as u64) as usize;
                    let mut chars = view.get("characters").clone();
                    let removed = chars.arr_mut().unwrap().remove(i);
                    view.set("characters", chars);
                    if let Some(id) = removed.get("chaId").as_str() {
                        st.chat_store.as_mut().unwrap().remove(id);
                    }
                }
                5 if n_chars > 1 => {
                    let mut chars = view.get("characters").clone();
                    chars.arr_mut().unwrap().swap(0, n_chars - 1);
                    view.set("characters", chars);
                }
                // Only a chat's stub in the view changes (/api/patch of
                // name / folderId / lastDate / modules): the body is the same.
                6 | 7 if n_chars > 0 => {
                    let i = r.below(n_chars as u64) as usize;
                    let n_chats = view.get("characters").at(i).get("chats").as_arr().map(|a| a.len()).unwrap_or(0);
                    if n_chats == 0 {
                        continue;
                    }
                    let k = r.below(n_chats as u64) as usize;
                    let mut chars = view.get("characters").clone();
                    let mut c = chars.at(i).clone();
                    let mut chats = c.get("chats").clone();
                    let stub = &mut chats.arr_mut().unwrap()[k];
                    match r.below(4) {
                        0 => stub.set("name", Value::from(format!("renamed {step}"))),
                        1 => {
                            // to a folder that exists (a load repairs orphan folder ids)
                            stub.set("folderId", Value::from(format!("folder{step}")));
                            let mut folders = c.get("chatFolders").clone();
                            if !folders.is_arr() {
                                folders = Value::new_arr();
                            }
                            folders.arr_mut().unwrap().push(jsobj! {"id" => format!("folder{step}"), "name" => "F"});
                            c.set("chatFolders", folders);
                        }
                        2 => stub.set("lastDate", Value::Num(step as f64)),
                        _ => stub.set("modules", arr(vec![Value::from(format!("mod{step}"))])),
                    }
                    c.set("chats", chats);
                    chars.arr_mut().unwrap()[i] = c;
                    view.set("characters", chars);
                }
                // A chat moves to another character (stub and body).
                8 if n_chars > 1 => {
                    let a = r.below(n_chars as u64) as usize;
                    let b = (a + 1 + r.below(n_chars as u64 - 1) as usize) % n_chars;
                    let ids = chat_ids(&view, a);
                    if ids.is_empty() {
                        continue;
                    }
                    let k = r.below(ids.len() as u64) as usize;
                    let (cha_a, cha_b) = (view.get("characters").at(a).get("chaId").as_str().unwrap().to_string(), view.get("characters").at(b).get("chaId").as_str().unwrap().to_string());
                    if chat_ids(&view, b).contains(&ids[k]) {
                        continue;
                    }
                    let mut chars = view.get("characters").clone();
                    let mut ca = chars.at(a).clone();
                    let mut chats_a = ca.get("chats").clone();
                    let mut stub = chats_a.arr_mut().unwrap().remove(k);
                    // its folder belongs to the old character
                    if stub.get("folderId").truthy() {
                        stub.set("folderId", Value::Null);
                    }
                    ca.set("chats", chats_a);
                    let mut cb = chars.at(b).clone();
                    let mut chats_b = cb.get("chats").clone();
                    if !chats_b.is_arr() {
                        chats_b = Value::new_arr();
                    }
                    chats_b.arr_mut().unwrap().push(stub);
                    cb.set("chats", chats_b);
                    chars.arr_mut().unwrap()[a] = ca;
                    chars.arr_mut().unwrap()[b] = cb;
                    view.set("characters", chars);
                    let store = st.chat_store.as_mut().unwrap();
                    if let Some(body) = store.get_mut(&cha_a).and_then(|m| m.remove(&ids[k])) {
                        store.entry(cha_b).or_default().insert(ids[k].clone(), body);
                    }
                }
                // A chat body crosses the 64-key line (own row ↔ inline in its character row).
                9 => {
                    let store = st.chat_store.as_mut().unwrap();
                    let chas: Vec<String> = store.keys().filter(|k| !store[*k].is_empty()).cloned().collect();
                    if chas.is_empty() {
                        continue;
                    }
                    let cha = &chas[r.below(chas.len() as u64) as usize];
                    let m = store.get_mut(cha).unwrap();
                    let ids: Vec<String> = m.keys().cloned().collect();
                    let ch = m.get_mut(&ids[r.below(ids.len() as u64) as usize]).unwrap();
                    let n = ch.as_obj().unwrap().len();
                    if n < 64 {
                        for x in 0..(64 - n) {
                            ch.set(&format!("x{x}"), Value::Num(x as f64));
                        }
                    } else {
                        for x in 0..70 {
                            ch.delete(&format!("x{x}"));
                        }
                    }
                }
                _ => {
                    // A message added to some chat (the chat-content route's change).
                    let store = st.chat_store.as_mut().unwrap();
                    let chas: Vec<String> = store.keys().filter(|k| !store[*k].is_empty()).cloned().collect();
                    if chas.is_empty() {
                        continue;
                    }
                    let cha = &chas[r.below(chas.len() as u64) as usize];
                    let m = store.get_mut(cha).unwrap();
                    let ids: Vec<String> = m.keys().cloned().collect();
                    let id = &ids[r.below(ids.len() as u64) as usize];
                    let ch = m.get_mut(id).unwrap();
                    let mut msgs = ch.get("message").clone();
                    msgs.arr_mut().unwrap().push(msg(step));
                    ch.set("message", msgs);
                }
            }
            ctx.set_cache(&mut st, view.clone(), None);
            let expected = ctx.hydrate_for_disk(&st, &view).unwrap();
            let before = rows_written(&ctx);
            ctx.persist_cache_with_chats(&mut st).unwrap();
            rows_equal_full_write(&ctx, &expected, &format!("seed {seed:x} step {step} (edit {kind})"));
            let after = rows_written(&ctx);
            if after.iter().filter(|r| before.contains(r)).count() > 0 {
                partial_writes += 1;
            }
            // Every few steps, a reload from the rows gives the same view.
            if step % 25 == 24 {
                // The same document loaded by the legacy store (its view is
                // derived from disk the same way; key order of an edited stub
                // in memory may differ from the reloaded one in both formats).
                let v1 = {
                    let kv = kv_with(64 * 1024);
                    kv.set(REMOTE_MIGRATION_MARKER, b"done").unwrap();
                    let l = DbCtx::with_options(kv, None, 300_000, 30_000, DocOptions::default()).unwrap();
                    assert_eq!(l.doc.kind(), DocKind::Legacy);
                    l.doc.write(&l.doc.prepare(&expected)).unwrap();
                    let mut s2 = DbState::default();
                    assert!(l.load_cache_if_missing(&mut s2, false).unwrap());
                    l.view_bytes(&mut s2).unwrap()
                };
                ctx.invalidate(&mut st);
                assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
                let v2 = ctx.view_bytes(&mut st).unwrap();
                if v2 != v1 {
                    panic!("seed {seed:x} step {step}: view after reload differs at {:?}", path(&raw_dec(&v1, false), &raw_dec(&v2, false), String::new()));
                }
                ctx.ensure_chat_store(&mut st).unwrap();
            }
        }
        assert!(partial_writes > 100, "partial writes left rows alone ({partial_writes})");
        assert!(kinds[6] + kinds[7] > 10 && kinds[8] > 5 && kinds[9] > 5, "every edit kind ran: {kinds:?}");
    }

    /// Review finding (2026-12-04): a chat rename through /api/patch changes
    /// only the stub in the view; the chat row must follow.
    #[test]
    fn stub_only_edit_reaches_the_chat_row() {
        let ctx = ctx();
        ctx.doc.write(&ctx.doc.prepare(&start_doc())).unwrap();
        let mut st = DbState::default();
        assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
        ctx.ensure_chat_store(&mut st).unwrap();
        let v0 = st.cache.clone().unwrap();
        ctx.set_cache(&mut st, v0, None);
        ctx.persist_cache_with_chats(&mut st).unwrap();
        let mut view = st.cache.clone().unwrap();
        let mut chars = view.get("characters").clone();
        let mut c1 = chars.at(1).clone();
        let mut chats = c1.get("chats").clone();
        chats.arr_mut().unwrap()[0].set("name", Value::from("RENAMED"));
        chats.arr_mut().unwrap()[0].set("folderId", Value::from("F1"));
        c1.set("chats", chats);
        chars.arr_mut().unwrap()[1] = c1;
        view.set("characters", chars);
        ctx.set_cache(&mut st, view.clone(), None);
        let expected = ctx.hydrate_for_disk(&st, &view).unwrap();
        assert_eq!(expected.get("characters").at(1).get("chats").at(0).get("name").as_str(), Some("RENAMED"));
        ctx.persist_cache_with_chats(&mut st).unwrap();
        rows_equal_full_write(&ctx, &expected, "stub-only rename");
        let full = ctx.doc.load_full_value(true).unwrap().unwrap();
        assert_eq!(full.get("characters").at(1).get("chats").at(0).get("name").as_str(), Some("RENAMED"));
        assert_eq!(full.get("characters").at(1).get("chats").at(0).get("folderId").as_str(), Some("F1"));
    }

    #[test]
    fn view_only_load_and_background_chat_bodies() {
        let ctx = ctx();
        let mut small = start_doc();
        let mut chars = small.get("characters").clone();
        chars.arr_mut().unwrap().truncate(4);
        small.set("characters", chars);
        ctx.doc.write(&ctx.doc.prepare(&small)).unwrap();
        let mut st = DbState::default();
        assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
        assert!(st.chat_store.is_none(), "view-only load from the character rows");
        let (bytes, filler) = ctx.claim_warm(&mut st).expect("a background load of the chat bodies");
        assert!(bytes.is_empty());
        let rx = filler.decode_in_background(bytes);
        assert!(rx.blocking_recv().unwrap());
        ctx.install_warm(&mut st).unwrap();
        let store = st.chat_store.as_ref().expect("installed");
        assert_eq!(store.len(), 4);
        assert_eq!(store["c3"]["c3-1"].get("message").as_arr().unwrap().len(), 4);
    }

    #[test]
    fn verify_mode_still_loads_all_bodies_for_large_documents() {
        let ctx = ctx_with(true);
        ctx.doc.write(&ctx.doc.prepare(&start_doc())).unwrap();
        let mut st = DbState::default();
        ctx.load_cache_if_missing(&mut st, false).unwrap();
        assert!(!ctx.has_deferred_chat(&st, "c1", "c1-2"));
        assert!(ctx.claim_warm(&mut st).is_some());
    }

    #[test]
    fn revert_switches_the_running_server() {
        let ctx = ctx();
        ctx.doc.write(&ctx.doc.prepare(&start_doc())).unwrap();
        let mut st = DbState::default();
        assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
        let view = ctx.view_bytes(&mut st).unwrap();
        ctx.revert_to_legacy(&mut st).unwrap();
        assert_eq!(ctx.doc.kind(), DocKind::Legacy);
        assert!(ctx.kv.get(crate::kv::DB_BLOB_KEY).unwrap().is_some());
        assert!(ctx.load_cache_if_missing(&mut st, false).unwrap());
        assert_eq!(ctx.view_bytes(&mut st).unwrap(), view, "same view from database.bin");
        assert!(ctx.revert_to_legacy(&mut st).is_err(), "already legacy");
    }
}

/// Verify mode is per store and does what it says: a partial write that
/// leaves a changed row out is caught, counted and repaired; without it
/// the stale row stays (what `rows_equal_full_write` in the persist tests
/// would catch).
#[test]
fn verify_mode_catches_a_wrong_partial_write() {
    use crate::doc_store::{DocChanges, RowId};
    let doc = || jsobj! {"temperature" => 1.0, "characters" => arr(vec![character("a", vec![chat("a1", 2)])])};
    for verify in [false, true] {
        let kv = kv_with(1 << 20);
        assert_eq!(migrate(&kv, &Failpoint::default()), Migrated::Done);
        let s = RowsDoc::new(kv.clone(), FORMAT, verify);
        let v0 = legacy_rt(&doc());
        s.write(&s.prepare(&v0)).unwrap();
        let mut v1 = v0.clone();
        let mut chars = v1.get("characters").clone();
        let mut c = chars.at(0).clone();
        let mut chats = c.get("chats").clone();
        chats.arr_mut().unwrap()[0].set("note", Value::from("changed"));
        c.set("chats", chats);
        chars.arr_mut().unwrap()[0] = c;
        v1.set("characters", chars);
        // Only the root row said to have changed: the chat row is left out on purpose.
        let changes = DocChanges { everything: false, rows: [RowId::Root].into_iter().collect() };
        s.persist(&v1, &changes).unwrap();
        let got = s.read_encoded().unwrap().unwrap();
        let mismatches = s.status()["verifyMismatches"].as_u64().unwrap();
        if verify {
            assert_eq!(mismatches, 1);
            assert_eq!(got, enc(&v1), "verify mode rewrote every row");
        } else {
            assert_eq!(mismatches, 0);
            assert_eq!(got, enc(&v0), "without verify mode the stale chat row stays");
        }
    }
}

// ── review fixes (0.9.0 S2–S4 review) ──

/// A RisuSave block file: the root block plus one REMOTE block (type 6)
/// naming the character kept in `remotes/<name>.local.bin`.
fn blocks_with_remote(name: &str) -> Vec<u8> {
    let block = |ty: u8, n: &str, content: &[u8]| {
        let mut b = vec![ty, 0, n.len() as u8];
        b.extend_from_slice(n.as_bytes());
        b.extend_from_slice(&(content.len() as u32).to_le_bytes());
        b.extend_from_slice(content);
        b
    };
    let mut out = b"RISUSAVE\0".to_vec();
    out.extend(block(1, "root", br#"{"temperature":7}"#));
    out.extend(block(6, "remote", format!(r#"{{"name":"{name}","type":2}}"#).as_bytes()));
    out
}

fn remote_char() -> Vec<u8> {
    br#"{"chaId":"far","name":"Far away","chats":[{"id":"f1","name":"Chat","message":[{"role":"user","data":"kept"}]}]}"#.to_vec()
}

fn char_names(v: &Value) -> Vec<String> {
    v.get("characters").as_arr().map(|a| a.iter().map(|c| c.get("chaId").as_str().unwrap_or("").to_string()).collect()).unwrap_or_default()
}

/// A REMOTE block whose item is not there (0.9.0 decision, like the old
/// format's load): left out with a warning, the rest of the document kept.
/// The migration stays strict (the folder is not moved).
#[test]
fn unresolvable_remote_blocks_are_left_out_of_a_write() {
    let (kv, s) = rows_store(4096);
    let mut doc_bytes = blocks_with_remote("far");
    // A second REMOTE block whose item is there.
    let block = |ty: u8, n: &str, content: &[u8]| {
        let mut b = vec![ty, 0, n.len() as u8];
        b.extend_from_slice(n.as_bytes());
        b.extend_from_slice(&(content.len() as u32).to_le_bytes());
        b.extend_from_slice(content);
        b
    };
    doc_bytes.extend(block(6, "remote", br#"{"name":"near","type":2}"#));
    kv.set("remotes/near.local.bin", br#"{"chaId":"near","name":"Near","chats":[]}"#).unwrap();
    let doc = crate::doc_store::PreparedDoc::from_encoded(doc_bytes.clone());
    kv.tx(|c| s.write_in(c, &doc)).unwrap();
    let got = raw_dec(&s.read_encoded().unwrap().unwrap(), false);
    assert_eq!(char_names(&got), vec!["near"], "far left out, near kept");
    assert_eq!(got.get("temperature").as_f64(), Some(7.0), "the root kept");
    // With the item there, it is resolved.
    kv.set("remotes/far.local.bin", &remote_char()).unwrap();
    kv.tx(|c| s.write_in(c, &doc)).unwrap();
    let got = raw_dec(&s.read_encoded().unwrap().unwrap(), false);
    assert_eq!(char_names(&got), vec!["far", "near"]);
    // The migration: strict.
    let kv = kv_with(4096);
    kv.set(DB_BLOB_KEY, &blocks_with_remote("gone")).unwrap();
    kv.set(crate::db::REMOTE_MIGRATION_MARKER, b"done").unwrap();
    assert!(matches!(migrate(&kv, &Failpoint::default()), Migrated::Failed(m) if m.contains("remotes/gone.local.bin")));
    assert_eq!(folder(&kv), Folder::Legacy);
}

/// Review item 2: a hex save folder lists `database/database.bin`
/// (6461…) before `remotes/…` (7265…); the database is written last, so
/// its REMOTE blocks find their items.
#[test]
fn hex_import_writes_the_database_last() {
    use crate::db::{DbCtx, REMOTE_MIGRATION_MARKER};
    for rows in [false, true] {
        let kv = kv_with(4096);
        kv.set(REMOTE_MIGRATION_MARKER, b"done").unwrap();
        let ctx = DbCtx::with_options(kv.clone(), None, 300_000, 30_000, DocOptions { want_rows: rows, ..Default::default() }).unwrap();
        let entries = vec![(DB_BLOB_KEY.to_string(), blocks_with_remote("far")), ("remotes/far.local.bin".to_string(), remote_char())];
        kv.tx(|c| crate::routes::backup::apply_hex_entries(&*ctx.doc, c, entries.clone())).unwrap();
        // What the legacy load does next (resolves REMOTE blocks once).
        let mut st = crate::db::DbState::default();
        ctx.migrate_remote_blocks(&mut st).unwrap();
        let got = raw_dec(&ctx.doc.read_encoded().unwrap().unwrap(), false);
        assert_eq!(char_names(&got), vec!["far"], "rows={rows}");
    }
}

/// Review items 2 and 4: the storage's own keys are not imported from a
/// hex folder.
#[test]
fn hex_import_refuses_internal_keys() {
    use crate::db::DbCtx;
    for key in [DOC_META_KEY, "doc/root", SETTING_KEY, ATTEMPTS_KEY, LEGACY_KEPT_KEY] {
        let kv = kv_with(4096);
        let ctx = DbCtx::with_options(kv.clone(), None, 300_000, 30_000, DocOptions { want_rows: true, ..Default::default() }).unwrap();
        let entries = vec![(DB_BLOB_KEY.to_string(), enc(&jsobj! {"temperature" => 1.0})), (key.to_string(), b"x".to_vec())];
        assert!(kv.tx(|c| crate::routes::backup::apply_hex_entries(&*ctx.doc, c, entries)).is_err(), "{key}");
        assert!(is_internal_key(key), "{key}");
    }
    assert!(!is_internal_key("database/database.bin") && !is_internal_key("assets/a.png") && !is_internal_key("database/dbbackup-1.bin"));
}

/// Review item 3: a migration the process did not survive (OOM, power)
/// counts as an attempt; after MAX_TRIES of them the start stays legacy
/// with the data whole, until the attempts are reset.
#[test]
fn interrupted_migrations_count_as_attempts() {
    let (kv, d) = legacy_folder(4096);
    let dying = DocOptions { want_rows: true, failpoint: Failpoint { name: Some("migrate:mid-rows".into()), mode: Some(FailMode::Die), ..Default::default() }, ..Default::default() };
    for n in 1..=MAX_TRIES {
        let o = open_with(kv.clone(), &dying).unwrap();
        assert_eq!(o.store.kind(), DocKind::Legacy, "attempt {n}");
        assert_eq!(tries(&kv), n, "attempt {n} recorded before it started");
    }
    // The 4th start: no failpoint, but the migration is not tried again.
    let o = open_with(kv.clone(), &DocOptions { want_rows: true, ..Default::default() }).unwrap();
    assert_eq!(o.store.kind(), DocKind::Legacy);
    assert_eq!(folder(&kv), Folder::Legacy);
    assert_eq!(rows_count(&kv), 0, "the interrupted rows are gone");
    assert_eq!(o.store.read_encoded().unwrap().unwrap(), enc(&d), "data whole");
    // Reset (the storage-format setting API): tried again, and it works.
    reset_attempts(&kv).unwrap();
    let o = open_with(kv.clone(), &DocOptions { want_rows: true, ..Default::default() }).unwrap();
    assert_eq!(o.store.kind(), DocKind::Rows(FORMAT));
    assert_eq!(o.store.read_encoded().unwrap().unwrap(), enc(&d));
    assert_eq!(kv.get(ATTEMPTS_KEY).unwrap(), None, "a migration that commits clears the record");
}

/// Review item 3: a failure that is reported (not a death) counts once.
#[test]
fn a_reported_failure_counts_once() {
    let (kv, _d) = legacy_folder(4096);
    assert!(matches!(migrate(&kv, &Failpoint { name: Some("migrate:after-rows".into()), mode: Some(FailMode::Error), ..Default::default() }), Migrated::Failed(_)));
    assert_eq!(tries(&kv), 1);
    let rec: serde_json::Value = serde_json::from_slice(&kv.get(ATTEMPTS_KEY).unwrap().unwrap()).unwrap();
    assert!(rec["error"].as_str().unwrap().contains("failpoint"), "{rec}");
    assert!(rec["startedAt"].is_number() && rec["failedAt"].is_number(), "{rec}");
}

/// Review item 7: a damaged row snapshot does not stop the revert; it is
/// left out (named in the result) and the document goes back.
#[test]
fn revert_skips_a_damaged_snapshot() {
    let (kv, store, _d, d2) = migrated_with_snapshot(4096);
    store.snapshot_to("database/dbbackup-300.bin").unwrap();
    kv.lock().execute("UPDATE doc_snapshot_rows SET hash = 'missing' WHERE snap = 'database/dbbackup-200.bin' AND id = 'doc/root'", []).unwrap();
    let skipped = revert(&kv, &Failpoint::default()).unwrap();
    assert_eq!(skipped, vec!["database/dbbackup-200.bin".to_string()]);
    assert_eq!(folder(&kv), Folder::Legacy);
    assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), enc(&d2));
    assert_eq!(kv.get("database/dbbackup-300.bin").unwrap().unwrap(), enc(&d2), "the good snapshot written back");
    assert_eq!(kv.get("database/dbbackup-200.bin").unwrap(), None, "the damaged one is not left as a marker 0.8.x cannot read");
    assert_eq!(rows_count(&kv), 0);
}

/// Review item 6: the migration check decodes the stored bytes on its own
/// for every container (not a re-encoding of the document it split), and
/// that check passes for each container a legacy folder can hold.
#[test]
fn migration_checks_every_container_against_its_own_decode() {
    let d = legacy_rt(&jsobj! {"temperature" => 80.0, "botPresets" => arr(vec![jsobj! {"id" => "p", "name" => "P"}]),
        "characters" => arr(vec![character("a", vec![chat("c1", 5)])])});
    let with_header = |h: u8| {
        let mut b = risusave::MAGIC.to_vec();
        b[10] = h;
        b.extend_from_slice(&risusave::gzip(&risusave::pack(&d)));
        b
    };
    let mut no_presets = b"RISUSAVE\0".to_vec();
    for (ty, name, content) in [(1u8, "root", br#"{"temperature":3}"#.to_vec()), (2u8, "a", br#"{"chaId":"a","chats":[{"id":"x","message":[]}]}"#.to_vec())] {
        no_presets.extend([ty, 0, name.len() as u8]);
        no_presets.extend(name.as_bytes());
        no_presets.extend((content.len() as u32).to_le_bytes());
        no_presets.extend(content);
    }
    let remote_resolved = blocks_with_remote("far");
    for (what, bytes, remote) in [("compressed", with_header(8), false), ("stream", with_header(9), false), ("blocks without presets", no_presets, false), ("blocks with a REMOTE item", remote_resolved, true)] {
        let kv = kv_with(4096);
        kv.set(DB_BLOB_KEY, &bytes).unwrap();
        if remote {
            kv.set("remotes/far.local.bin", &remote_char()).unwrap();
            kv.set(crate::db::REMOTE_MIGRATION_MARKER, b"done").unwrap();
        }
        let want = raw_dec(&{
            let c = kv.lock();
            risusave::encode_legacy(&decode_stored(&c, &bytes).unwrap())
        }, false);
        assert_eq!(migrate(&kv, &Failpoint::default()), Migrated::Done, "{what}");
        let s = RowsDoc::new(kv.clone(), FORMAT, false);
        let mut got = raw_dec(&s.read_encoded().unwrap().unwrap(), false);
        let mut want = want;
        if what.starts_with("blocks") {
            // A preset is made up, with a random id, at every decode.
            for v in [&mut got, &mut want] {
                let mut p = v.get("botPresets").clone();
                p.arr_mut().unwrap()[0].set("id", Value::from("random"));
                v.set("botPresets", p);
            }
        }
        assert_eq!(enc(&got), enc(&want), "{what}");
        assert_eq!(kv.get(LEGACY_KEPT_KEY).unwrap().unwrap(), bytes, "{what}: the stored bytes kept as they were");
    }
}

/// Memory guard: a start without enough free memory for the migration
/// stays legacy, does not count an attempt and says why.
#[test]
fn migration_is_not_tried_without_enough_memory() {
    let (kv, d) = legacy_folder(4096);
    let short = DocOptions { want_rows: true, failpoint: Failpoint { mem_available: Some(1 << 20), ..Default::default() }, ..Default::default() };
    let o = open_with(kv.clone(), &short).unwrap();
    assert_eq!(o.store.kind(), DocKind::Legacy);
    let note = o.note.clone().unwrap();
    assert!(note.text.starts_with("migration skipped: not enough free memory"), "{note:?}");
    assert_eq!(note.code, note_code::SKIPPED_MEMORY);
    assert_eq!(note.data["freeBytes"], 1u64 << 20);
    assert_eq!(note.data["needBytes"].as_u64().unwrap(), note.data["docBytes"].as_u64().unwrap() * MIGRATE_MEM_FACTOR + MIGRATE_MEM_BASE);
    assert!(note.data["limitBytes"].is_null());
    assert_eq!(tries(&kv), 0, "not an attempt");
    assert_eq!(folder(&kv), Folder::Legacy);
    assert_eq!(rows_count(&kv), 0);
    assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), enc(&d));
    // Enough memory: migrates.
    let plenty = DocOptions { want_rows: true, failpoint: Failpoint { mem_available: Some(1 << 40), ..Default::default() }, ..Default::default() };
    assert_eq!(open_with(kv.clone(), &plenty).unwrap().store.kind(), DocKind::Rows(FORMAT));
    // Unknown free memory: only documents up to the cap.
    assert!(memory_shortfall(&enc(&d), None).is_none());
    let big = vec![0u8; (MIGRATE_MAX_DOC_UNKNOWN_MEMORY + 1) as usize];
    let unknown = memory_shortfall(&big, None).unwrap();
    assert_eq!(unknown.code, note_code::SKIPPED_MEMORY);
    assert!(unknown.data["freeBytes"].is_null() && unknown.data["needBytes"].is_null());
    assert_eq!(unknown.data["docBytes"], big.len() as u64);
    assert_eq!(unknown.data["limitBytes"], MIGRATE_MAX_DOC_UNKNOWN_MEMORY);
}

/// The screen's status fields: every start note has its code and numbers,
/// the wording stays what the page's pattern matching knows.
#[test]
fn start_notes_carry_a_code_and_numbers() {
    let want = DocOptions { want_rows: true, ..Default::default() };
    // Migrated.
    let (kv, _d) = legacy_folder(4096);
    let n = open_with(kv.clone(), &want).unwrap().note.unwrap();
    assert_eq!((n.text.as_str(), n.code, n.data.clone()), ("migrated", note_code::MIGRATED, serde_json::Value::Null));
    // Failed (reported), then a failpoint death: tries on record and the cap.
    let (kv, _d) = legacy_folder(4096);
    let failing = DocOptions { want_rows: true, failpoint: Failpoint { name: Some("migrate:after-rows".into()), mode: Some(FailMode::Error), ..Default::default() }, ..Default::default() };
    let n = open_with(kv.clone(), &failing).unwrap().note.unwrap();
    assert!(n.text.starts_with("migration failed: "), "{n:?}");
    assert_eq!(n.code, note_code::FAILED);
    assert_eq!(n.data, serde_json::json!({"tries": 1, "max": MAX_TRIES}));
    let dying = DocOptions { want_rows: true, failpoint: Failpoint { name: Some("migrate:mid-rows".into()), mode: Some(FailMode::Die), ..Default::default() }, ..Default::default() };
    let n = open_with(kv.clone(), &dying).unwrap().note.unwrap();
    assert_eq!((n.text.as_str(), n.code), ("migration stopped at a failpoint", note_code::FAILED));
    assert_eq!(n.data, serde_json::json!({"tries": 2, "max": MAX_TRIES}));
    let _ = open_with(kv.clone(), &dying).unwrap();
    // Gave up.
    let n = open_with(kv.clone(), &want).unwrap().note.unwrap();
    assert_eq!((n.text.as_str(), n.code), ("migration not retried (failed too often)", note_code::GAVE_UP));
    assert_eq!(n.data, serde_json::json!({"tries": 3, "max": MAX_TRIES}));
    // An unfinished migration (marker "migrating") without a wish to move.
    let (kv, _d) = legacy_folder(4096);
    kv.set(DOC_META_KEY, br#"{"format":2,"state":"migrating"}"#).unwrap();
    let n = open_with(kv.clone(), &DocOptions::default()).unwrap().note.unwrap();
    assert_eq!((n.text.as_str(), n.code), ("an unfinished migration was discarded", note_code::DISCARDED_UNFINISHED));
    // REMOTE blocks not converted yet.
    let kv = kv_with(4096);
    kv.set(DB_BLOB_KEY, &blocks_with_remote("far")).unwrap();
    let n = open_with(kv.clone(), &want).unwrap().note.unwrap();
    assert!(n.text.starts_with("migration skipped: database.bin still has REMOTE blocks"), "{n:?}");
    assert_eq!(n.code, note_code::SKIPPED_OLD_DATA);
    assert_eq!(tries(&kv), 0);
}

/// `setting` is read when asked (a change shows at once), `formatFromEnv`
/// is what the start read, and a revert leaves its outcome in `lastRevert`.
#[test]
fn storage_status_shows_setting_env_and_last_revert() {
    use crate::db::{DbCtx, DbState};
    assert_eq!(format_name(None), None);
    assert_eq!(format_name(Some("  ")), None);
    assert_eq!(format_name(Some(" ROWS ")), Some("rows"));
    assert_eq!(format_name(Some("legacy")), Some("legacy"));
    assert_eq!(format_name(Some("0")), Some("legacy"), "anything but rows keeps the old format, as wanted() reads it");
    let env: std::collections::HashMap<String, String> = [(ENV_FORMAT.to_string(), "rows".to_string())].into();
    let (kv, _d) = legacy_folder(4096);
    let opts = DocOptions::from_env(&env, &kv);
    assert_eq!(opts.format_from_env, Some("rows"));
    let ctx = DbCtx::with_options(kv.clone(), None, 300_000, 30_000, opts).unwrap();
    let s = ctx.storage_status();
    assert_eq!(s["format"], "rows");
    assert_eq!(s["formatFromEnv"], "rows");
    assert_eq!(s["setting"], serde_json::Value::Null);
    assert_eq!(s["startNote"], "migrated");
    assert_eq!(s["startNoteCode"], "migrated");
    assert_eq!(s["startNoteData"], serde_json::Value::Null);
    assert_eq!(s["lastRevert"], serde_json::Value::Null);
    kv.set(SETTING_KEY, b"rows").unwrap();
    assert_eq!(ctx.storage_status()["setting"], "rows", "read now, not at start");
    let mut st = DbState::default();
    assert!(ctx.revert_to_legacy(&mut st).unwrap().is_empty());
    let s = ctx.storage_status();
    assert_eq!(s["format"], "legacy");
    assert_eq!(s["setting"], "legacy", "the revert writes the setting");
    assert_eq!(s["lastRevert"]["ok"], true);
    assert!(s["lastRevert"]["finishedAt"].is_number() && s["lastRevert"]["error"].is_null(), "{s}");
    assert_eq!(s["lastRevert"]["skippedSnapshots"], serde_json::json!([]));
    // A refused one is kept too (already legacy: refused before it starts, not recorded).
    assert!(ctx.revert_to_legacy(&mut st).is_err());
    assert_eq!(ctx.storage_status()["lastRevert"]["ok"], true, "the refusal does not hide the finished revert");
    // No env, no setting: the row format is the default (moved at start).
    let (kv, _d) = legacy_folder(4096);
    let ctx = DbCtx::with_options(kv.clone(), None, 300_000, 30_000, DocOptions::from_env(&Default::default(), &kv)).unwrap();
    let s = ctx.storage_status();
    assert_eq!((s["format"].clone(), s["wanted"].clone(), s["setting"].clone(), s["formatFromEnv"].clone(), s["startNoteCode"].clone()), ("rows".into(), "rows".into(), serde_json::Value::Null, serde_json::Value::Null, "migrated".into()));
    // The setting `legacy` (a revert, the setting API) keeps the old format.
    let (kv, _d) = legacy_folder(4096);
    kv.set(SETTING_KEY, b"legacy").unwrap();
    let ctx = DbCtx::with_options(kv.clone(), None, 300_000, 30_000, DocOptions::from_env(&Default::default(), &kv)).unwrap();
    let s = ctx.storage_status();
    assert_eq!((s["format"].clone(), s["wanted"].clone(), s["setting"].clone(), s["startNote"].clone()), ("legacy".into(), "legacy".into(), "legacy".into(), serde_json::Value::Null));
    // The environment wins over the setting, both ways.
    let legacy_env: std::collections::HashMap<String, String> = [(ENV_FORMAT.to_string(), "legacy".to_string())].into();
    let (kv, _d) = legacy_folder(4096);
    kv.set(SETTING_KEY, b"rows").unwrap();
    assert!(!DocOptions::from_env(&legacy_env, &kv).want_rows);
    assert!(DocOptions::from_env(&env, &kv_with(4096)).want_rows);
}

/// 0.9.0: no environment and no setting = the row format; `legacy` in
/// either keeps the old one.
#[test]
fn the_row_format_is_the_default() {
    let kv = kv_with(4096);
    assert!(wanted(None, &kv), "nothing set");
    assert!(wanted(Some(""), &kv), "an empty variable is not set");
    assert!(!wanted(Some("legacy"), &kv));
    kv.set(SETTING_KEY, b"legacy").unwrap();
    assert!(!wanted(None, &kv), "the setting a revert writes");
    assert!(wanted(Some("rows"), &kv), "the environment wins");
    kv.set(SETTING_KEY, b"rows").unwrap();
    assert!(wanted(None, &kv));
    kv.set(SETTING_KEY, b"  ").unwrap();
    assert!(wanted(None, &kv), "an empty setting is not set");
}

/// The revert removes the copy kept at the migration (database.bin, written
/// before, is the data) in its last transaction, and finds row snapshots by
/// their keys, a marker whose rows are gone included.
#[test]
fn revert_drops_the_kept_copy_and_finds_snapshots_by_key() {
    let (kv, d) = legacy_folder(4096);
    assert_eq!(migrate(&kv, &Failpoint::default()), Migrated::Done);
    assert!(kv.get(LEGACY_KEPT_KEY).unwrap().is_some());
    let store = RowsDoc::new(kv.clone(), FORMAT, false);
    store.snapshot_to("database/dbbackup-100.bin").unwrap();
    store.snapshot_to("migration-backup/pre-remote-fix-1.bin").unwrap();
    // A marker without rows (damaged) and an asset that happens to hold the marker bytes.
    kv.set("database/dbbackup-200.bin", SNAP_MARKER).unwrap();
    kv.set("assets/x.png", SNAP_MARKER).unwrap();
    let c = kv.lock();
    assert_eq!(snapshot_marker_keys(&c).unwrap(), vec!["database/dbbackup-100.bin", "database/dbbackup-200.bin", "migration-backup/pre-remote-fix-1.bin"]);
    drop(c);
    let skipped = revert(&kv, &Failpoint::default()).unwrap();
    assert_eq!(skipped, vec!["database/dbbackup-200.bin"]);
    assert_eq!(kv.get(LEGACY_KEPT_KEY).unwrap(), None, "the kept copy is gone");
    assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), enc(&d));
    assert_eq!(kv.get("database/dbbackup-100.bin").unwrap().unwrap(), enc(&d));
    assert_eq!(kv.get("migration-backup/pre-remote-fix-1.bin").unwrap().unwrap(), enc(&d));
    assert_eq!(kv.get("assets/x.png").unwrap().unwrap(), SNAP_MARKER, "other keys are not touched");
}

/// A revert stopped before its last transaction keeps the copy.
#[test]
fn a_stopped_revert_keeps_the_kept_copy() {
    let (kv, _d) = legacy_folder(4096);
    assert_eq!(migrate(&kv, &Failpoint::default()), Migrated::Done);
    let fp = Failpoint { name: Some("revert:in-final-tx".into()), mode: Some(FailMode::Error), ..Default::default() };
    assert!(revert(&kv, &fp).is_err());
    assert!(kv.get(LEGACY_KEPT_KEY).unwrap().is_some());
    assert!(matches!(folder(&kv), Folder::NewFormat(_)), "still the row format");
}

/// A revert that fails leaves its error in `lastRevert` (the page's request
/// may have been cut off before the answer).
#[test]
fn a_failed_revert_is_kept_for_the_status() {
    use crate::db::{DbCtx, DbState};
    let (kv, _d) = legacy_folder(4096);
    let opts = DocOptions { want_rows: true, failpoint: Failpoint { name: Some("revert:after-db".into()), mode: Some(FailMode::Error), ..Default::default() }, ..Default::default() };
    let ctx = DbCtx::with_options(kv, None, 300_000, 30_000, opts).unwrap();
    let mut st = DbState::default();
    assert!(ctx.revert_to_legacy(&mut st).is_err());
    let s = ctx.storage_status();
    assert_eq!(s["format"], "rows");
    assert_eq!(s["lastRevert"]["ok"], false);
    assert!(s["lastRevert"]["error"].as_str().unwrap().contains("failpoint"), "{s}");
}

#[test]
fn decoded_size_is_estimated_per_container() {
    let d = legacy_rt(&jsobj! {"characters" => arr(vec![character("a", vec![chat("c1", 200)])])});
    let plain = enc(&d);
    assert_eq!(decoded_size_estimate(&plain), plain.len() as u64);
    let packed = risusave::pack(&d);
    let mut gz = risusave::MAGIC.to_vec();
    gz[10] = 8;
    gz.extend_from_slice(&risusave::gzip(&packed));
    assert!(gz.len() < packed.len());
    assert_eq!(decoded_size_estimate(&gz), packed.len() as u64, "gzip trailer");
    let blocks = blocks_with_remote("far");
    assert_eq!(decoded_size_estimate(&blocks), blocks.len() as u64);
}

/// The streaming writers give exactly what compose + encode gives: bytes,
/// byte count and digest (random documents, both chunk thresholds).
#[test]
fn streamed_encoding_matches_compose_and_encode() {
    use sha2::Digest;
    let mut r = Rng(0x57EA);
    for i in 0..60 {
        let threshold = if i % 2 == 0 { 4096 } else { 1 << 20 };
        let (kv, s) = rows_store(threshold);
        let v = legacy_rt(&rand_doc(&mut r));
        s.write(&s.prepare(&v)).unwrap();
        let c = kv.lock();
        let src = RowSource::live(&c).unwrap();
        let want = enc(&compose(&c, &src, false, Shape::Full).unwrap());
        assert_eq!(encode_rows(&c, &src).unwrap(), want, "doc {i}");
        let mut n = risusave::CountOut::default();
        pack_full(&c, &src, &mut n).unwrap();
        assert_eq!(n.0 as usize, want.len(), "doc {i}: count");
        let mut d = risusave::Digester::default();
        pack_full(&c, &src, &mut d).unwrap();
        let sha: [u8; 32] = sha2::Sha256::digest(&want).into();
        assert_eq!(d.finish(), sha, "doc {i}: digest");
        let whole: [u8; 32] = sha2::Sha256::digest(enc(&v)).into();
        assert_eq!(risusave::legacy_digest(&v), whole, "doc {i}: legacy_digest");
    }
}

/// The copy kept at the migration can be dropped in the row format; a
/// revert afterwards still works (it writes database.bin from the rows).
/// In the old format, or without a copy, nothing happens.
#[test]
fn the_kept_copy_can_be_dropped_and_revert_still_works() {
    use crate::db::{DbCtx, DbState};
    let (kv, d) = legacy_folder(4096);
    let legacy = DbCtx::with_options(kv.clone(), None, 300_000, 30_000, DocOptions { want_rows: false, ..Default::default() }).unwrap();
    assert_eq!(legacy.drop_legacy_copy().unwrap(), (None, Some("notRowFormat")));
    drop(legacy);
    let ctx = DbCtx::with_options(kv.clone(), None, 300_000, 30_000, DocOptions { want_rows: true, ..Default::default() }).unwrap();
    let kept = kv.size(LEGACY_KEPT_KEY).unwrap().unwrap();
    assert!(ctx.storage_status()["legacyKept"].is_number());
    assert_eq!(ctx.drop_legacy_copy().unwrap(), (Some(kept), None));
    assert_eq!(kv.get(LEGACY_KEPT_KEY).unwrap(), None);
    assert!(ctx.storage_status()["legacyKept"].is_null());
    let n: i64 = kv.lock().query_row("SELECT COUNT(*) FROM manifest_chunks WHERE manifest_key = ?", [LEGACY_KEPT_KEY], |r| r.get(0)).unwrap();
    assert_eq!(n, 0, "its chunk list is gone");
    assert_eq!(ctx.drop_legacy_copy().unwrap(), (None, Some("noCopy")), "again: harmless");
    assert!(matches!(folder(&kv), Folder::NewFormat(_)), "still the row format");
    let mut st = DbState::default();
    assert!(ctx.revert_to_legacy(&mut st).unwrap().is_empty());
    assert_eq!(kv.get(DB_BLOB_KEY).unwrap().unwrap(), enc(&d), "the revert writes the document from the rows");
    assert_eq!(folder(&kv), Folder::Legacy);
}
