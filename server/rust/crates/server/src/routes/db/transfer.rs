//! One-click migration. Only complete bodies for fresh chat IDs are staged
//! here. As with chat_content_post the ordinary DB patch lists them afterwards.
use super::{err500, invalidate_prefix_fp, read_staged_chat, SAVE_INTERVAL};
use crate::express::{self, Resp};
use crate::state::{ActiveOpts, AppState};
use crate::value::Value;
use crate::{jshash, risusave};
use axum::extract::{Request, State};
use bytes::Bytes;
use std::collections::HashSet;

// Keep these limits in sync with storage/transferChats.ts.
const MAX_ROWS: usize = 128;
const MAX_BYTES: usize = 8 * 1024 * 1024;
const MAX_KEYS: usize = 256 * 1024;

type Row = (String, String, Value);

fn decode_rows(body: Bytes) -> Option<Vec<Row>> {
    // A single MessagePack array of [owner, chat] pairs. No archive/container
    // decoding: the byte limit also bounds the uncompressed input.
    let data = risusave::unpack(&body, true).ok()?;
    let rows = data.as_arr()?;
    if rows.is_empty() || rows.len() > MAX_ROWS {
        return None;
    }
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let [owner, chat] = row.as_arr()?.as_slice() else {
            return None;
        };
        let owner = owner.as_str().filter(|s| !s.is_empty())?;
        let id = chat.get("id").as_str().filter(|s| !s.is_empty())?;
        if !chat.get("message").is_arr()
            || chat.get("_stub").truthy()
            || chat.get("_placeholder").truthy()
            || !seen.insert((owner, id))
        {
            return None;
        }
        out.push((owner.to_owned(), id.to_owned(), chat.clone()));
    }
    Some(out)
}

pub async fn import(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let _guard = match s.check_active_session(req.headers(), ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let Ok(body) = axum::body::to_bytes(req.into_body(), MAX_BYTES).await else {
        return express::error(413, "Chat import batch too large");
    };
    let rows = match tokio::task::spawn_blocking(move || decode_rows(body)).await {
        Ok(Some(rows)) => rows,
        Ok(None) => return express::error(400, "Invalid chat import batch"),
        Err(e) => return err500(e),
    };
    s.with_db(move |ctx, st| {
        if let Err(e) = ctx.ensure_chat_store(st) {
            return err500(e);
        }
        // Check the entire batch before staging anything. A lost response
        // permits an identical retry but cannot turn an import into an edit.
        for (owner, id, chat) in &rows {
            let existing = st
                .chat_store
                .as_ref()
                .and_then(|m| m.get(owner))
                .and_then(|m| m.get(id));
            if existing.is_some_and(|stored| !stored.deep_eq(chat)) {
                return express::error(409, "Chat already exists");
            }
        }
        let count = rows.len();
        for (owner, id, chat) in rows {
            invalidate_prefix_fp(&owner, &id);
            ctx.stage_chat(st, owner.clone(), id.clone(), chat);
            ctx.record_chat_post(st, &owner, &id);
        }
        ctx.schedule_persist(SAVE_INTERVAL);
        express::ok_json(serde_json::json!({"imported": count}))
    })
    .await
}

pub async fn verify(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let Ok(body) = axum::body::to_bytes(req.into_body(), MAX_KEYS).await else {
        return express::error(413, "Chat verification batch too large");
    };
    let keys = match serde_json::from_slice::<Vec<(String, String)>>(&body) {
        Ok(keys) if !keys.is_empty() && keys.len() <= MAX_ROWS => keys,
        _ => return express::error(400, "Invalid verification keys"),
    };
    // Snapshot the same staged view as GET. Cold, missing or evicted bodies
    // are explicitly marked for a normal GET, never accepted as verified.
    let rows = s
        .with_db(move |ctx, st| {
            ctx.refuse_if_locked()?;
            let mut rows = Vec::with_capacity(keys.len());
            for (owner, id) in keys {
                let chat = st
                    .chat_store
                    .as_ref()
                    .and_then(|m| m.get(&owner))
                    .and_then(|m| m.get(&id));
                let chat = chat
                    .filter(|c| {
                        c.get("id").as_str() == Some(id.as_str())
                            && c.get("message").is_arr()
                            && !c.get("_stub").truthy()
                            && !ctx.is_cold_chat(c)
                    })
                    .map(|c| read_staged_chat(ctx, st, &owner, &id, c.clone()));
                rows.push(chat);
            }
            Ok::<_, crate::db::DbError>(rows)
        })
        .await;
    let rows = match rows {
        Ok(rows) => rows,
        Err(e) => return err500(e),
    };
    // Hash whole bodies outside the database queue. This is the existing
    // transfer receipt's snapshot('chats', ...) with isStreaming omitted.
    match tokio::task::spawn_blocking(move || {
        let hashes: Vec<_> = rows
            .into_iter()
            .map(|row| {
                row.map(|mut chat| {
                    chat.delete("isStreaming");
                    jshash::message_fingerprint(&chat)
                })
            })
            .collect();
        express::ok_json(serde_json::json!({"snapshots": hashes}))
    })
    .await
    {
        Ok(r) => r,
        Err(e) => err500(e),
    }
}

// The ordinary asset endpoint is KV-only. Chat media lives in the inlay
// directory, with a sidecar for the gallery and a separate owner record.
// Only fresh, planner-assigned IDs go through this path. A replay can finish
// an interrupted batch but cannot replace bytes, another extension or owner.
struct NewInlay {
    id: String,
    info: crate::inlays::Sidecar,
    data: Bytes,
    owner: Bytes,
}

fn new_inlays(body: Bytes) -> Option<Vec<NewInlay>> {
    use sha2::{Digest, Sha256};
    let decoded = risusave::unpack(&body, false).ok()?;
    let rows = decoded
        .as_arr()
        .filter(|a| !a.is_empty() && a.len() <= MAX_ROWS)?;
    let mut ids = HashSet::new();
    let now = crate::auth::now_ms();
    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        let [id, ext, char_id, chat_id, hash, Value::Bin(data)] = row.as_arr()?.as_slice() else {
            return None;
        };
        let id = id.as_str()?;
        // Canonical lowercase IDs also avoid case-only aliases on Windows.
        let uuid = uuid::Uuid::parse_str(id).ok()?;
        if uuid.get_version_num() != 4 || uuid.to_string() != id || !ids.insert(id) {
            return None;
        }
        let ext = ext.as_str()?;
        let kind = match ext {
            "png" | "jpg" | "gif" | "avif" | "webp" => "image",
            "wav" | "ogg" | "mp3" => "audio",
            "mp4" | "webm" => "video",
            _ => return None,
        };
        if data.is_empty() || hash.as_str()? != hex::encode(Sha256::digest(data)) {
            return None;
        }
        let mut owner = serde_json::json!({"createdAt": now, "updatedAt": now});
        for (key, value) in [("charId", char_id), ("chatId", chat_id)] {
            if !matches!(value, Value::Null) {
                let s = value.as_str().filter(|s| {
                    !s.is_empty() && s.len() <= 1024 && !s.chars().any(char::is_control)
                })?;
                owner[key] = serde_json::json!(s);
            }
        }
        let info = crate::inlays::Sidecar {
            ext: ext.to_string(),
            name: format!("{id}.{ext}"),
            kind: kind.to_string(),
            height: None,
            width: None,
        };
        items.push(NewInlay {
            id: id.to_string(),
            info,
            data: data.clone(),
            owner: Bytes::from(owner.to_string()),
        });
    }
    Some(items)
}

fn install_inlays(
    store: &crate::inlays::InlayStore,
    kv: &crate::kv::Kv,
    items: Vec<NewInlay>,
) -> std::io::Result<Vec<String>> {
    use sha2::{Digest, Sha256};
    use std::io::{Error, ErrorKind};
    let conflict = || Error::new(ErrorKind::AlreadyExists, "Inlay ID in use");
    store.ensure_dir()?;
    // One enumeration for a batch rather than resolving every missing ID
    // with another full directory scan (and another per-file stat).
    let wanted: std::collections::HashMap<_, _> = items
        .iter()
        .map(|v| (v.id.as_str(), &v.info.name))
        .collect();
    for entry in std::fs::read_dir(store.dir())? {
        let entry = entry?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        let Some((id, _)) = name.split_once('.') else {
            continue;
        };
        if id.len() != 36 {
            continue;
        }
        if let Some(expected) = wanted.get(id.to_ascii_lowercase().as_str()) {
            if !entry.file_type()?.is_file()
                || id.bytes().any(|b| b.is_ascii_uppercase())
                || (name != **expected && name != format!("{id}.meta.json"))
            {
                return Err(conflict());
            }
        }
    }
    for item in &items {
        let id = &item.id;
        if kv
            .size(&format!("inlay/{id}"))
            .map_err(Error::other)?
            .is_some()
            || kv
                .size(&format!("inlay_info/{id}"))
                .map_err(Error::other)?
                .is_some()
        {
            return Err(conflict());
        }
        let file = store.dir().join(&item.info.name);
        let exists = file.try_exists()?;
        if exists
            && (std::fs::symlink_metadata(&file)?.len() != item.data.len() as u64
                || std::fs::read(&file)?[..] != item.data[..])
        {
            return Err(conflict());
        }
        if store.sidecar_path(id)?.try_exists()? {
            let info = store.read_sidecar(id).ok_or_else(conflict)?;
            if !exists
                || info.ext != item.info.ext
                || info.kind != item.info.kind
                || info.name != item.info.name
            {
                return Err(conflict());
            }
        }
        if !exists
            && kv
                .size(&format!("inlay_meta/{id}"))
                .map_err(Error::other)?
                .is_some()
        {
            return Err(conflict());
        }
    }
    let chunks = crate::transfer_io::file_chunks(
        &items,
        || Error::other("Inlay worker unavailable"),
        |rows| {
            let mut hashes = Vec::with_capacity(rows.len());
            for item in rows {
                let id = &item.id;
                let name = &item.info.name;
                crate::transfer_io::publish_file(store, name, &item.data)?;
                // Read the actual destination back before returning a digest. A
                // concurrent sync writer may have won the insert-if-absent race.
                let path = store.dir().join(name);
                let metadata = std::fs::symlink_metadata(&path)?;
                if !metadata.is_file() || metadata.len() != item.data.len() as u64 {
                    return Err(conflict());
                }
                let saved = std::fs::read(path)?;
                if saved[..] != item.data[..] {
                    return Err(conflict());
                }
                crate::transfer_io::publish_file(
                    store,
                    &format!("{id}.meta.json"),
                    &item.info.to_json(),
                )?;
                let info = store
                    .read_sidecar(id)
                    .ok_or_else(|| Error::other("Missing inlay sidecar"))?;
                if info.ext != item.info.ext || info.kind != item.info.kind || info.name != *name {
                    return Err(conflict());
                }
                hashes.push(hex::encode(Sha256::digest(&saved)));
            }
            Ok(hashes)
        },
    )?;
    let owners: Vec<_> = items
        .into_iter()
        .map(|item| (format!("inlay_meta/{}", item.id), item.owner))
        .collect();
    crate::assets::write_many_if_missing(kv, &owners).map_err(Error::other)?;
    Ok(chunks.into_iter().flatten().collect())
}

pub async fn inlays(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let (parts, body) = req.into_parts();
    let Ok(body) = axum::body::to_bytes(body, MAX_BYTES + MAX_KEYS).await else {
        return express::error(413, "Inlay batch too large");
    };
    let items = match tokio::task::spawn_blocking(move || new_inlays(body)).await {
        Ok(Some(rows)) => rows,
        Ok(None) => return express::error(400, "Invalid inlay batch"),
        Err(e) => return err500(e),
    };
    let active = match s.check_active_session(&parts.headers, ActiveOpts::default()) {
        Ok(g) => g,
        Err(r) => return r,
    };
    let queue = s.storage_queue.clone().lock_owned().await;
    let store = crate::inlays::InlayStore::new(&s.cfg.save_dir());
    let result = s
        .kv(move |kv| {
            let _guards = (active, queue);
            install_inlays(&store, kv, items)
        })
        .await;
    match result {
        Ok(hashes) => express::ok_json(serde_json::json!({"hashes": hashes})),
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            express::error(409, "Inlay ID in use")
        }
        Err(e) => err500(e),
    }
}

// Only names generated by the transfer planner, never database or inlay keys.
// Passing null instead of bytes checks an existing item without writing it.
fn asset_name(key: &str) -> bool {
    let Some((name, ext)) = key.strip_prefix("assets/").and_then(|s| s.split_once('.')) else {
        return false;
    };
    ((name.len() == 64 && name.bytes().all(|b| b.is_ascii_hexdigit()))
        || (name.len() == 36 && uuid::Uuid::parse_str(name).is_ok()))
        && !ext.is_empty()
        && ext.len() <= 16
        && ext.bytes().all(|b| b.is_ascii_alphanumeric())
}

pub async fn assets(State(s): State<AppState>, req: Request) -> Resp {
    use sha2::{Digest, Sha256};
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let (parts, body) = req.into_parts();
    let Ok(body) = axum::body::to_bytes(body, MAX_BYTES + 65536).await else {
        return express::error(413, "Asset batch too large");
    };
    let parsed = tokio::task::spawn_blocking(move || {
        let decoded = risusave::unpack(&body, false).ok()?;
        let rows = decoded
            .as_arr()
            .filter(|r| !r.is_empty() && r.len() <= MAX_ROWS)?;
        let mut keys = Vec::with_capacity(rows.len());
        let mut seen = HashSet::new();
        let mut writes = Vec::new();
        for row in rows {
            let [key, payload] = row.as_arr()?.as_slice() else {
                return None;
            };
            let key = key.as_str().filter(|k| asset_name(k) && seen.insert(*k))?;
            match payload {
                Value::Null => {}
                Value::Bin(bytes) if !bytes.is_empty() => {
                    let name = key[7..].split_once('.')?.0;
                    if name.len() == 64 && name != hex::encode(Sha256::digest(bytes)) {
                        return None;
                    }
                    writes.push((key.to_owned(), bytes.clone()));
                }
                _ => return None,
            }
            keys.push(key.to_owned());
        }
        Some((keys, writes))
    })
    .await;
    let (keys, writes) = match parsed {
        Ok(Some(data)) => data,
        Ok(None) => return express::error(400, "Invalid asset batch"),
        Err(e) => return err500(e),
    };
    let _guard = if writes.is_empty() {
        None
    } else {
        match s.check_active_session(&parts.headers, ActiveOpts::default()) {
            Ok(g) => Some(g),
            Err(r) => return r,
        }
    };
    // Insert-if-absent in a single transaction, then hash readback outside the KV queue
    // in parallel so large asset batches never hold the KV lock during SHA-256.
    let stored = s
        .kv(move |kv| -> crate::kv::KvResult<Vec<Option<Vec<u8>>>> {
            crate::assets::write_many_if_missing(kv, &writes)?;
            let mut blobs = Vec::with_capacity(keys.len());
            for key in keys {
                let data = kv.get(&key)?.filter(|d| !d.is_empty());
                blobs.push(data);
            }
            Ok(blobs)
        })
        .await;
    let blobs = match stored {
        Ok(blobs) => blobs,
        Err(e) => return err500(e),
    };
    let hashed = tokio::task::spawn_blocking(move || {
        crate::transfer_io::file_chunks(
            &blobs,
            || "Asset hash worker unavailable",
            |slice| {
                Ok(slice
                    .iter()
                    .map(|blob| blob.as_ref().map(|v| hex::encode(Sha256::digest(v))))
                    .collect::<Vec<_>>())
            },
        )
        .map(|chunks| chunks.into_iter().flatten().collect::<Vec<_>>())
    })
    .await;
    match hashed {
        Ok(Ok(hashes)) => express::ok_json(serde_json::json!({"hashes": hashes})),
        Ok(Err(e)) => err500(e),
        Err(e) => err500(e),
    }
}
