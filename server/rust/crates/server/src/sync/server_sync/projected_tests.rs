use super::*;
use crate::doc_store::DocOptions;
use crate::sync::entities::compose;
use crate::risusave;

fn database() -> (DbCtx, Value) {
    let kv = Arc::new(Kv::open_in_memory(1024).unwrap());
    let options = DocOptions { want_rows: true, ..Default::default() };
    let ctx = DbCtx::with_options(kv, None, 300_000, 30_000, options).unwrap();
    let chats = (0..12).map(|i| {
        jsobj! {
            "id" => format!("room/{i}%"), "name" => format!("room {i}"),
            "message" => Value::from(vec![jsobj! {"data" => format!("{i}: {}", "내용".repeat(600)), "role" => "user"}]),
            "note" => "kept", "postMemory" => jsobj! {"cards" => Value::new_arr()},
            "postArt" => jsobj! {"items" => Value::from(vec![jsobj! {"ref" => "{{inlay::xyz}}"}])}
        }
    }).collect::<Vec<_>>();
    let character = jsobj! {"chaId" => "c/가%", "name" => "은서", "chats" => Value::from(chats), "chatPage" => 3.0};
    let db = jsobj! {"characters" => Value::from(vec![character]), "temperature" => 60.0};
    ctx.doc.write(&ctx.doc.prepare(&db)).unwrap();
    (ctx, db)
}

fn project(ctx: &DbCtx) -> Option<Projection> {
    Projection::make(ctx, ctx.doc.fingerprint().unwrap().unwrap()).unwrap()
}

#[test]
fn cold_and_cached_outlines_have_the_full_index_and_return_real_requested_bodies() {
    let (ctx, db) = database();
    let all = decompose(&db);
    for _ in 0..2 {
        let p = project(&ctx).unwrap();
        let mut entries = decompose(&p.view);
        assert!(p.valid(&entries));
        for (id, value) in &entries {
            let hash = p.hash(id, value).map(str::to_owned).unwrap_or_else(|| entity_hash(id, value));
            assert_eq!(hash, entity_hash(id, &all[id]));
        }
        let id = "chat:c/가%:room/9%".to_owned();
        assert!(entries[&id].get("message").as_arr().unwrap().is_empty());
        p.hydrate(&ctx, &mut entries, std::slice::from_ref(&id)).unwrap();
        assert_eq!(risusave::pack(&entries[&id]), risusave::pack(&all[&id]));
    }
}

#[test]
fn rewriting_one_room_preserves_all_other_bodies_and_rejects_an_unknown_replacement() {
    let (ctx, db) = database();
    let p = project(&ctx).unwrap();
    let mut full = decompose(&db);
    let mut short = decompose(&p.view);
    let id = "chat:c/가%:room/3%".to_owned();
    let mut edited = full[&id].clone();
    edited.set("note", "new note".into());
    full.insert(id.clone(), edited.clone());
    short.insert(id.clone(), edited);
    let next = compose(&short).unwrap();
    let gen = ctx.doc.generation();
    assert!(p.prepare(gen, &next, &HashSet::new()).is_err());
    let writes = p.prepare(gen, &next, &HashSet::from([id])).unwrap();
    assert_eq!(writes.split().unwrap().rows.iter().filter(|(_, data)| data.is_none()).count(), 11);
    ctx.doc.write(&writes).unwrap();
    assert_eq!(ctx.doc.read_encoded().unwrap().unwrap(), risusave::encode_legacy(&compose(&full).unwrap()));
    assert!(p.prepare(ctx.doc.generation(), &next, &HashSet::new()).is_err());
    let again = project(&ctx).unwrap();
    assert_eq!(again.rows["chat:c/가%:room/3%"].entity_hash, entity_hash("chat:c/가%:room/3%", &full["chat:c/가%:room/3%"]));
}

#[test]
fn fallback_for_missing_ids_inline_chats_and_archived_characters() {
    let (ctx, db) = database();
    for room in [jsobj! {"name" => "no id", "message" => Value::new_arr()}, jsobj! {"id" => "no messages"}] {
        let c = jsobj! {"chaId" => "c", "chats" => Value::from(vec![room])};
        let db = jsobj! {"characters" => Value::from(vec![c])};
        ctx.doc.write(&ctx.doc.prepare(&db)).unwrap();
        assert!(project(&ctx).is_none());
    }
    let mut archived = db;
    archived.set(local_data::STUBS, Value::from(vec![jsobj! {"chaId" => "other"}]));
    ctx.doc.write(&ctx.doc.prepare(&archived)).unwrap();
    assert!(project(&ctx).is_none());
}
