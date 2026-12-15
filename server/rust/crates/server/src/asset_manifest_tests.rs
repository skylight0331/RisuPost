use super::*;
use crate::jsobj;

fn storage() -> AssetManifestStore {
    AssetManifestStore::new(Arc::new(Kv::open_in_memory(64 * 1024).unwrap()), None).unwrap()
}

fn sample(n: usize) -> Value {
    let characters: Vec<Value> = (0..n).map(|i| {
        let tuple = Value::from(vec![Value::from("box"), Value::from(format!("assets/{i}")), Value::from("png")]);
        jsobj! { "chaId" => format!("char-{i}"), "additionalAssets" => Value::from(vec![tuple]) }
    }).collect();
    jsobj! { "characters" => Value::from(characters) }
}

#[test]
fn repeated_reads_are_read_only_even_after_cache_release() {
    let store = storage();
    let db = sample(200);
    let view = store.strip(&db, Activate::Reconcile).unwrap();
    let changes = store.kv.lock().total_changes();
    for _ in 0..2 {
        assert_eq!(jsjson::to_vec(&store.strip(&db, Activate::Reconcile).unwrap()), jsjson::to_vec(&view));
        assert_eq!(jsjson::to_vec(&store.hydrate(&view).unwrap()), jsjson::to_vec(&db));
        assert_eq!(store.kv.lock().total_changes(), changes);
        assert_eq!(store.clear_cache(), 200);
    }
}

#[test]
fn corruption_never_hides_behind_decoded_items() {
    for bad in ["payload = X'00'", "item_count = 42", "owner_id = 'other'", "raw_bytes = 5", "content_hash = 'bad'", "format_version = 2"] {
        let store = storage();
        let db = sample(1);
        let view = store.strip(&db, Activate::Reconcile).unwrap();
        assert!(store.hydrate(&view).is_ok());
        store.kv.lock().execute(&format!("UPDATE asset_manifests SET {bad}"), []).unwrap();
        assert!(store.hydrate(&view).is_err(), "hydrated {bad}");
        assert!(store.strip(&db, Activate::Reconcile).is_err(), "reconciled {bad}");
    }
}

#[test]
fn invalid_owner_in_a_batch_rolls_back_pointers_and_cache() {
    let store = storage();
    let db = sample(3);
    let view = store.strip(&db, Activate::Reconcile).unwrap();
    let mut changed = db.clone();
    let mut chars = db.get("characters").clone();
    let items = Value::from(vec![Value::from(vec![Value::from("new"), Value::from("assets/new")])]);
    chars.arr_mut().unwrap()[0].set("additionalAssets", items);
    chars.arr_mut().unwrap()[2].set("additionalAssets", Value::from(vec![Value::from("bad")]));
    changed.set("characters", chars);
    assert!(store.strip(&changed, Activate::Reconcile).is_err());
    assert_eq!(jsjson::to_vec(&store.hydrate(&view).unwrap()), jsjson::to_vec(&db));
    let live = store.live_descriptor("character", "char-0").unwrap().unwrap();
    assert_eq!(live.get("id").as_str(), view.get("characters").at(0).get("additionalAssetManifest").get("id").as_str());
    assert_eq!(store.clear_cache(), 3);
}

#[test]
fn pages_count_all_matches_without_returning_extras() {
    let store = storage();
    let items: Vec<Value> = (0..10000).map(|i| Value::from(vec![Value::from(format!("Label{i}")), Value::from("asset")])).collect();
    let d = store.put_manifest("module", "x", &items, true).unwrap();
    let id = d.get("id").as_str().unwrap();
    for (query, offset, count, returned) in [("", 9999., 10000., 1), ("lABel", 30., 10000., 6), ("label1", 1109., 1111., 2), ("", 1e32, 10000., 0)] {
        let page = store.page(id, offset, 6., query).unwrap().unwrap();
        assert_eq!(page.get("total").as_f64(), Some(count));
        assert_eq!(page.get("items").as_arr().unwrap().len(), returned);
    }
}
