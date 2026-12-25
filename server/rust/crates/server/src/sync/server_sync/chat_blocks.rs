//! Negotiated chat transfers. Reuse only the same message positions from
//! a verified local row. Wire data cannot duplicate a block, choose a file
//! or address a different conversation. The fully reconstructed entity still
//! goes through the usual expected-hash, screen, backup and commit checks.
use super::*;
use crate::doc_store::DocKind;

const WIDTH: usize = 32;
const MIN: usize = 192 * 1024;
const MAX_BASIS: usize = 64 * 1024 * 1024;
pub(super) const MAX_CHATS: usize = 8;
const MAX_BLOCKS: usize = 8192;

type Chats = IndexMap<String, Value>;

#[cfg(test)]
#[path = "chat_block_tests.rs"]
mod tests;

/// Gzip larger first transfers too. Already compressed blobs never use
/// this path. Keep the original bytes if compression saves less than 12.5%.
pub(super) fn encode(value: &Value) -> (Vec<u8>, bool) {
    use std::io::Write;
    let raw = crate::risusave::pack(value);
    if raw.len() >= 32 * 1024 {
        let mut writer = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
        if writer.write_all(&raw).is_ok() {
            if let Ok(zipped) = writer.finish() {
                if zipped.len() < raw.len() - raw.len() / 8 { return (zipped, true); }
            }
        }
    }
    (raw, false)
}

fn eligible(id: &str, chat: &Value) -> bool {
    let Some((_, target)) = id.strip_prefix("chat:").and_then(|s| s.split_once(':')) else { return false };
    !target.is_empty() && !target.contains(':') && chat.get("id").as_str() == Some(target)
        && !chat.get("_stub").truthy() && !chat.get("_placeholder").truthy()
        && chat.get("message").as_arr().is_some_and(|a| (WIDTH..=WIDTH * MAX_BLOCKS).contains(&a.len()))
}

/// Limit extra work on imports or huge character collections. For tiny or
/// legacy rows, fall through to protocol 6 without decoding an extra chat.
pub(super) fn bases(host: &mut ServerHost<'_>, ids: &[String]) -> Chats {
    if host.ctx.doc.kind() == DocKind::Legacy { return Chats::new(); }
    let mut left = MAX_BASIS;
    let mut wanted = Vec::new();
    {
        let c = host.ctx.kv.lock();
        for id in ids.iter().filter(|id| id.starts_with("chat:")).take(64) {
            let Some((cha, chat)) = id.strip_prefix("chat:").and_then(|s| s.split_once(':')) else { continue };
            let Ok(Some(size)) = crate::doc_rows::chat_size(&c, cha, chat) else { continue };
            if size >= MIN && size <= left && !wanted.contains(id) {
                left -= size;
                wanted.push(id.clone());
                if wanted.len() >= MAX_CHATS { break; }
            }
        }
    }
    if wanted.is_empty() { return Chats::new(); }
    let mut picked = store::entities(host, &wanted).unwrap_or_default();
    picked.retain(|id, val| eligible(id, val));
    picked
}

/// The push direction needs one round trip for the receiver's signatures.
/// Only ask about large conversations known to exist at both ends.
pub(super) fn requested(change: &Change) -> Vec<String> {
    change.upserts.iter().filter_map(|(id, upsert)| {
        if change.expect.get(id)?.is_none() || !eligible(id, &upsert.v) { return None; }
        let mut bytes = 0;
        for m in upsert.v.get("message").as_arr()? {
            bytes += m.get("data").as_str().map_or(0, str::len);
            if bytes >= MIN { return Some(id.clone()); }
        }
        None
    }).take(MAX_CHATS).collect()
}

fn digest(value: &Value) -> [u8; 32] {
    Sha256::digest(crate::risusave::pack(value)).into()
}

pub(super) fn signatures(bases: &Chats) -> Value {
    let mut out = Obj::new();
    for (id, v) in bases {
        if let Some(messages) = v.get("message").as_arr() {
            let parts: Vec<Value> = messages.chunks(WIDTH)
                .map(|chunk| Value::from(hex::encode(digest(&Value::from(chunk.to_vec()))))).collect();
            out.insert(id.as_str(), Value::from(parts));
        }
    }
    Value::from(out)
}

/// Each null denotes one unchanged block at its own position, never a range
/// supplied by a peer. The final proof binds all messages, order and metadata.
pub(super) fn split(id: &str, value: &Value, known: &Value) -> Option<Value> {
    let known = known.as_arr()?;
    if known.is_empty() || known.len() > MAX_BLOCKS || !eligible(id, value) { return None; }
    let mut head = value.clone();
    head.set("message", Value::Null);
    let mut proof = Sha256::new();
    proof.update(digest(&head));
    let mut blocks = Vec::new();
    let mut kept = 0;
    for (i, messages) in value.get("message").as_arr()?.chunks(WIDTH).enumerate() {
        let part = Value::from(messages.to_vec());
        let hash = digest(&part);
        proof.update(hash);
        if known.get(i).and_then(Value::as_str).is_some_and(|s| s == hex::encode(hash)) {
            kept += messages.len();
            blocks.push(Value::Null);
        } else {
            blocks.push(part);
        }
    }
    if kept == 0 { return None; }
    log::debug!("[Sync] chat blocks: reused {kept} messages");
    Some(jsobj! {"head" => head, "blocks" => Value::from(blocks), "proof" => hex::encode(proof.finalize())})
}

fn join(id: &str, base: &Value, delta: &Value) -> Option<Value> {
    if !eligible(id, base) { return None; }
    let mut head = delta.get("head").clone();
    if !matches!(head.get("message"), Value::Null) { return None; }
    let parts = delta.get("blocks").as_arr()?;
    if parts.is_empty() || parts.len() > MAX_BLOCKS { return None; }
    let before = base.get("message").as_arr()?;
    let mut messages = Vec::new();
    let mut proof = Sha256::new();
    proof.update(digest(&head));
    for (i, p) in parts.iter().enumerate() {
        let part = match p {
            Value::Null => Value::from(before.get(i * WIDTH..before.len().min((i + 1) * WIDTH))?.to_vec()),
            Value::Arr(_) => p.clone(),
            _ => return None,
        };
        let block = part.as_arr()?;
        if block.is_empty() || block.len() > WIDTH || (i + 1 != parts.len() && block.len() != WIDTH) { return None; }
        proof.update(digest(&part));
        messages.extend_from_slice(block);
    }
    if delta.get("proof").as_str()? != hex::encode(proof.finalize()) { return None; }
    head.set("message", Value::from(messages));
    eligible(id, &head).then_some(head)
}

pub(super) fn unpack(bases: &Chats, deltas: &Value) -> Option<Chats> {
    let mut out = Chats::new();
    for (id, delta) in deltas.as_obj()?.iter() {
        let id = id.as_str();
        if out.len() >= MAX_CHATS || out.contains_key(id) { return None; }
        out.insert(id.to_owned(), join(id, bases.get(id)?, delta)?);
    }
    Some(out)
}

/// Read the basis and apply under the same storage lock. A changed basis is
/// an ordinary optimistic conflict. No partial writes, including other keys.
pub(super) fn apply(host: &mut ServerHost<'_>, mut change: Change, deltas: Value) -> Result<ApplyResult, String> {
    let Some(parts) = deltas.as_obj().filter(|o| !o.is_empty() && o.len() <= MAX_CHATS) else {
        return Err("invalid chat blocks".into());
    };
    let mut ids = Vec::new();
    for (id, _) in parts.iter() {
        let key = id.as_str();
        if !key.starts_with("chat:") || !change.expect.get(key).is_some_and(Option::is_some)
            || !change.upserts.get(key).is_some_and(|u| u.v.is_undefined()) {
            return Err("unbound chat block".into());
        }
        ids.push(key.to_owned());
    }
    let local = bases(host, &ids);
    let Some(decoded) = unpack(&local, &deltas) else {
        return Ok(ApplyResult { ok:false, rev:String::new(), changed:Some(ids), refused:None });
    };
    for (id, chat) in decoded {
        change.upserts.get_mut(&id).unwrap().v = chat;
    }
    if change.upserts.values().any(|u| u.v.is_undefined()) { return Err("incomplete upsert".into()); }
    store::apply(host, change)
}
