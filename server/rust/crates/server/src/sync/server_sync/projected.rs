//! Content-addressed chat rows for protocol 6. The outline is used only
//! inside a storage-queue call. A requested value is always read from disk.
//! When applying a chat edit we can retain an untouched row only if it is
//! still the exact outline allocation we indexed under that character/id.
//! Any ambiguous shape or structural change uses the full document path.
use super::*;

#[cfg(test)]
#[path = "projected_tests.rs"]
mod tests;
use crate::doc_rows::{self, RowSource, Shape};
use crate::doc_store::{DocKind, PreparedDoc, RowId};
use crate::sync::entities::{decompose, entity_hash, key_field_of, Entities};
use crate::sync::store::ReadPurpose;

// A disposable local cache, keyed by SHA-256 of the *stored* row bytes.
// Change this key if normalization or the protocol entity hash changes.
const HASHES: &str = "sync/meta/chat-row-entities-v1";

struct Row {
    key: String,
    outline: Value,
    entity_hash: String,
}

pub(super) struct Projection {
    generation: u64,
    fingerprint: Vec<u8>,
    source: RowSource,
    rows: HashMap<String, Row>,
    pub(super) view: Value,
}

fn valid_digest(d: &str) -> bool {
    d.len() == 27 && d.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn can_project(purpose: &ReadPurpose<'_>) -> bool {
    match purpose {
        ReadPurpose::Apply(change) => change.removes.is_empty() && change.upserts.iter().all(|(id, upsert)| {
            id.starts_with("device:") || (id.starts_with("chat:") && upsert.v.get("message").is_arr()
                && !upsert.v.get("_stub").truthy() && id.rsplit_once(':').is_some_and(|(_, chat)| Some(chat) == upsert.v.get("id").as_str()))
        }),
        _ => true,
    }
}

impl Projection {
    fn make(ctx: &DbCtx, fp: Vec<u8>) -> Result<Option<Self>, String> {
        let generation = ctx.doc.generation();
        let (source, mut view) = {
            let c = ctx.kv.lock();
            let src = RowSource::live(&c).map_err(|e| e.to_string())?;
            let view = doc_rows::compose(&c, &src, true, Shape::View).map_err(|e| e.to_string())?;
            (src, view)
        };
        // No migration, archived-character composition, duplicate ids,
        // embedded chat body, hybrid stub or implicit id creation here.
        if view.get("botPresets").as_arr().is_some_and(|a| a.iter().any(|v| v.is_object_like() && !v.get("id").truthy()))
            || view.get(local_data::STUBS).as_arr().is_some_and(|a| !a.is_empty())
            || !ctx.view_only_safe(&mut view) {
            return Ok(None);
        }
        let Some(chars) = view.get("characters").as_arr() else { return Ok(None) };
        if key_field_of(chars, &["chaId"]).is_none() { return Ok(None); }
        let mut slots = Vec::new();
        for c in chars {
            let cha = c.get("chaId").as_str().unwrap_or_default();
            if c.has(local_data::ARCHIVED) { return Ok(None); }
            let Some(chats) = c.get("chats").as_arr() else { return Ok(None) };
            if !chats.is_empty() && key_field_of(chats, &["id"]).is_none() { return Ok(None); }
            for v in chats {
                let chat = v.get("id").as_str().unwrap_or_default();
                let key = doc_rows::row_key(&RowId::Chat(cha.to_owned(), chat.to_owned()));
                let Some(content) = source.hash(&key) else { return Ok(None) };
                slots.push((format!("chat:{cha}:{chat}"), key, content.to_owned(), v.clone()));
            }
        }
        if slots.is_empty() { return Ok(None); }
        let previous: HashMap<String, String> = ctx.kv.get(HASHES).ok().flatten()
            .and_then(|v| serde_json::from_slice(&v).ok()).unwrap_or_default();
        // Serialize in stable document order. A hash table's random order
        // would dirty every page of the cache after a one-chat change.
        let mut digests = Obj::with_capacity(slots.len());
        let mut rows = HashMap::with_capacity(slots.len());
        let mut decoded = 0;
        for (id, key, content, outline) in slots {
            let digest = match previous.get(&content).filter(|v| valid_digest(v)) {
                Some(h) => h.clone(),
                None => {
                    // At most one new chat body is retained while indexing.
                    let body = source.read(&ctx.kv.lock(), &key, true).map_err(|e| e.to_string())?;
                    if body.get("id").as_str() != outline.get("id").as_str() || !body.get("message").is_arr() {
                        return Ok(None);
                    }
                    decoded += 1;
                    entity_hash(&id, &body)
                }
            };
            digests.insert(content, Value::from(digest.as_str()));
            rows.insert(id, Row { key, outline, entity_hash: digest });
        }
        if generation != ctx.doc.generation() { return Err("document changed while indexing chat rows".into()); }
        if decoded > 0 || previous.len() != digests.len() {
            let _ = ctx.kv.set(HASHES, &crate::jsjson::to_vec(&Value::from(digests)));
        }
        log::debug!("[Sync] indexed {} chat rows, decoded {decoded}", rows.len());
        Ok(Some(Self { generation, fingerprint: fp, source, rows, view }))
    }

    pub(super) fn hash(&self, id: &str, v: &Value) -> Option<&str> {
        let row = self.rows.get(id)?;
        row.outline.ptr_eq(v).then_some(row.entity_hash.as_str())
    }

    fn valid(&self, entities: &Entities) -> bool {
        self.rows.iter().all(|(id, row)| entities.get(id).is_some_and(|v| row.outline.ptr_eq(v)))
    }

    fn hydrate(&self, ctx: &DbCtx, entities: &mut Entities, ids: &[String]) -> Result<(), String> {
        for id in ids {
            if let Some(row) = self.rows.get(id) {
                let body = self.source.read(&ctx.kv.lock(), &row.key, true).map_err(|e| e.to_string())?;
                if entity_hash(id, &body) != row.entity_hash {
                    // Repair a corrupt local digest cache on the next pass.
                    let _ = ctx.kv.del(HASHES);
                    return Err("chat row changed during sync".into());
                }
                entities.insert(id.clone(), body);
            }
        }
        Ok(())
    }

    pub(super) fn prepare(&self, gen: u64, db: &Value, edits: &HashSet<String>) -> Result<PreparedDoc, String> {
        if gen != self.generation { return Err("document changed during sync".into()); }
        let mut seen = HashSet::new();
        let mut retain = HashSet::new();
        for c in db.get("characters").as_arr().into_iter().flatten() {
            let cha = c.get("chaId").as_str().ok_or("missing character id")?;
            for v in c.get("chats").as_arr().into_iter().flatten() {
                let id = format!("chat:{cha}:{}", v.get("id").as_str().ok_or("missing chat id")?);
                let row = self.rows.get(&id).ok_or("unexpected chat during projected sync")?;
                if row.outline.ptr_eq(v) {
                    retain.insert(row.key.as_str());
                } else if !edits.contains(&id) || !v.get("message").is_arr() {
                    return Err("unverified chat replacement during sync".into());
                }
                if !seen.insert(id) { return Err("duplicate chat during sync".into()); }
            }
        }
        if seen.len() != self.rows.len() { return Err("chat missing during sync".into()); }
        let split = doc_rows::split(db, &|key| !retain.contains(key));
        if split.rows.iter().filter(|(_, enc)| enc.is_none()).count() != retain.len() {
            return Err("could not retain all untouched chat rows".into());
        }
        Ok(PreparedDoc::from_split(split))
    }
}

impl ServerHost<'_> {
    pub(super) fn entities_for(&mut self, purpose: ReadPurpose<'_>) -> Result<Entities, String> {
        self.projected = None;
        self.edits.clear();
        if self.ctx.doc.kind() == DocKind::Rows(doc_rows::FORMAT) && !self.ctx.doc.verifies_writes() && can_project(&purpose) {
            self.ctx.refuse_if_locked().map_err(|e| e.message)?;
            self.ctx.flush_pending(self.st).map_err(|e| e.message)?;
            self.ctx.migrate_remote_blocks(self.st).map_err(|e| e.message)?;
            if let Some(fp) = self.ctx.doc.fingerprint().map_err(|e| e.to_string())? {
                let cached = self.sync.cache.lock_or_reset().projected.clone()
                    .filter(|p| p.generation == self.ctx.doc.generation() && p.fingerprint == fp);
                let projected = match cached {
                    Some(p) => Some(p),
                    None => {
                        let next = Projection::make(self.ctx, fp)?.map(Arc::new);
                        self.sync.cache.lock_or_reset().projected = next.clone();
                        next
                    }
                };
                if let Some(p) = projected {
                    if let ReadPurpose::Apply(change) = &purpose {
                        self.edits.extend(change.upserts.keys().filter(|id| id.starts_with("chat:")).cloned());
                    }
                    if self.edits.iter().all(|id| p.rows.contains_key(id)) {
                        self.projected = Some(p.clone());
                        let mut entities = decompose(&self.read_full_db()?);
                        if p.valid(&entities) {
                            if let ReadPurpose::Values(ids) = purpose {
                                if let Err(e) = p.hydrate(self.ctx, &mut entities, ids) {
                                    self.sync.cache.lock_or_reset().projected = None;
                                    return Err(e);
                                }
                            }
                            let mut cache = self.sync.cache.lock_or_reset();
                            if cache.db.take().is_some() {
                                cache.fingerprint = None;
                                cache.hashes.retain(|id, _| !id.starts_with("chat:"));
                            }
                            return Ok(entities);
                        }
                        self.projected = None;
                    }
                }
            }
        }
        Ok(decompose(&self.read_full_db()?))
    }
}
