//! Deactivated (archived) characters — server.cjs 7040-7780: rows
//! `archive/<chaId>/<archivedAt>` (RisuSave msgpack, chunk-routed) and
//! `archive-meta/<chaId>/<archivedAt>` (JSON index), stubs in
//! `nodeOnlyArchivedCharacters`, and the guards the DB paths run.

use crate::jshash::calculate_hash;
use crate::jsjson;
use crate::kv::Kv;
use crate::risusave;
use crate::value::{Obj, Value};
use bytes::Bytes;

pub const PREFIX: &str = "archive/";
pub const META_PREFIX: &str = "archive-meta/";

pub fn is_archivable_cha_id(id: &str) -> bool {
    !id.is_empty() && id.encode_utf16().count() <= 256 && !id.contains('/') && id != "§temp" && id != "§playground"
}

pub fn is_valid_archived_at(v: &Value) -> bool {
    matches!(v, Value::Num(n) if n.fract() == 0.0 && *n > 0.0 && n.is_finite())
}

pub fn row_key(cha: &str, at: i64) -> String {
    format!("{PREFIX}{cha}/{at}")
}
pub fn meta_key(cha: &str, at: i64) -> String {
    format!("{META_PREFIX}{cha}/{at}")
}

/// `<prefix><chaId>/<archivedAt>` → (chaId, archivedAt).
pub fn parse_row_key(key: &str, prefix: &str) -> Option<(String, i64)> {
    let rest = key.strip_prefix(prefix)?;
    let slash = rest.rfind('/')?;
    if slash == 0 {
        return None;
    }
    let cha = &rest[..slash];
    let tail = &rest[slash + 1..];
    // Number(tail): integer > 0
    let at: f64 = if tail.trim().is_empty() { 0.0 } else { tail.trim().parse().ok()? };
    if !is_archivable_cha_id(cha) || !(at.fract() == 0.0 && at > 0.0) {
        return None;
    }
    Some((cha.to_string(), at as i64))
}

/// Valid stubs of `nodeOnlyArchivedCharacters`.
pub fn archived_stubs(db: &Value) -> Vec<Value> {
    db.get("nodeOnlyArchivedCharacters")
        .as_arr()
        .map(|l| l.iter().filter(|s| s.get("chaId").as_str().is_some() && is_valid_archived_at(s.get("archivedAt"))).cloned().collect())
        .unwrap_or_default()
}

pub fn has_any_payload(kv: &Kv, cha: &str) -> bool {
    kv.list(Some(&format!("{PREFIX}{cha}/"))).map(|l| !l.is_empty()).unwrap_or(false)
}

/// decodeArchivePayload → (normalized payload, stored bytes).
pub fn decode_payload(kv: &Kv, cha: &str, at: i64) -> Result<Option<(Value, usize)>, String> {
    let Some(raw) = kv.get(&row_key(cha, at)).map_err(|e| e.to_string())? else { return Ok(None) };
    let len = raw.len();
    let payload = risusave::decode(&Bytes::from(raw), &risusave::DecodeOptions { normalize: true, ..Default::default() }).map_err(|e| e.to_string())?;
    let c = payload.get("character");
    if !c.is_obj() || c.get("chaId").as_str() != Some(cha) || payload.get("archivedAt").as_f64() != Some(at as f64) || !c.get("chats").is_arr() {
        return Err(format!("archive payload malformed: {cha}/{at}"));
    }
    Ok(Some((payload, len)))
}

fn patch_touches_character_lists(patch: Option<&[Value]>) -> bool {
    let Some(p) = patch else { return true };
    p.iter().any(|op| {
        op.get("path").as_str().map(|s| s.is_empty() || s.starts_with("/characters") || s.starts_with("/nodeOnlyArchivedCharacters")).unwrap_or(false)
    })
}

/// findArchiveConflicts; `has_chats(chaId)` = fullChatStore.has(chaId).
pub fn find_conflicts(kv: &Kv, prev: Option<&Value>, next: &Value, patch: Option<&[Value]>, has_chats: impl Fn(&str) -> bool) -> Option<String> {
    if !next.is_object_like() || !patch_touches_character_lists(patch) {
        return None;
    }
    let archived: Vec<String> = archived_stubs(next).iter().filter_map(|s| s.get("chaId").as_str().map(str::to_string)).collect();
    let empty = Vec::new();
    let next_chars = next.get("characters").as_arr().unwrap_or(&empty);
    if !archived.is_empty() {
        for c in next_chars {
            if let Some(id) = c.get("chaId").as_str().filter(|s| !s.is_empty()) {
                if archived.iter().any(|a| a == id) {
                    return Some(format!("character {id} is both active and deactivated"));
                }
            }
        }
    }
    let prev_ids: Vec<String> = prev
        .and_then(|p| p.get("characters").as_arr())
        .map(|l| l.iter().filter_map(|c| c.get("chaId").as_str().filter(|s| !s.is_empty()).map(str::to_string)).collect())
        .unwrap_or_default();
    for c in next_chars {
        let Some(id) = c.get("chaId").as_str().filter(|s| !s.is_empty()) else { continue };
        if prev_ids.iter().any(|p| p == id) || !has_any_payload(kv, id) {
            continue;
        }
        let has_stub = c.get("chats").as_arr().map(|l| l.iter().any(|ch| matches!(ch.get("_stub"), Value::Bool(true)))).unwrap_or(false);
        if has_stub && !has_chats(id) {
            return Some(format!("character {id} returned from the archive without activation"));
        }
    }
    None
}

/// findUnmergedArchivedChats.
pub fn find_unmerged(kv: &Kv, full: &Value) -> Vec<String> {
    let mut out = Vec::new();
    for c in full.get("characters").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        let Some(id) = c.get("chaId").as_str().filter(|s| !s.is_empty()) else { continue };
        let Some(chats) = c.get("chats").as_arr() else { continue };
        if !chats.iter().any(|ch| matches!(ch.get("_stub"), Value::Bool(true))) {
            continue;
        }
        if has_any_payload(kv, id) {
            out.push(id.to_string());
        }
    }
    out
}

/// restoreUnmergedArchivedChats → (db, restored, unresolved). Fails closed on unreadable rows.
pub fn restore_unmerged(kv: &Kv, full: &Value) -> Result<(Value, Vec<String>, Vec<String>), String> {
    let lacks = |ch: &Value| matches!(ch.get("_stub"), Value::Bool(true)) && !ch.get("message").is_arr();
    let mut restored = Vec::new();
    let mut unresolved = Vec::new();
    let Some(chars) = full.get("characters").as_arr() else { return Ok((full.clone(), restored, unresolved)) };
    let mut next: Option<Vec<Value>> = None;
    for (i, c) in chars.iter().enumerate() {
        let Some(cha) = c.get("chaId").as_str().filter(|s| !s.is_empty()) else { continue };
        let Some(chats) = c.get("chats").as_arr() else { continue };
        if !chats.iter().any(|ch| lacks(ch)) {
            continue;
        }
        let mut rows: Vec<i64> = kv
            .list(Some(&format!("{PREFIX}{cha}/")))
            .map_err(|e| e.to_string())?
            .iter()
            .filter_map(|k| parse_row_key(k, PREFIX))
            .filter(|(c2, _)| c2 == cha)
            .map(|(_, at)| at)
            .collect();
        if rows.is_empty() {
            continue;
        }
        rows.sort_by(|a, b| b.cmp(a));
        let wanted: Vec<String> = chats.iter().filter(|ch| lacks(ch)).filter_map(|ch| ch.get("id").as_str().filter(|s| !s.is_empty()).map(str::to_string)).collect();
        let mut found: Vec<(String, Value)> = Vec::new();
        for at in rows {
            if found.len() == wanted.len() {
                break;
            }
            let decoded = decode_payload(kv, cha, at)?;
            if let Some((p, _)) = decoded {
                for ch in p.get("character").get("chats").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
                    if let Some(id) = ch.get("id").as_str() {
                        if wanted.iter().any(|w| w == id) && !found.iter().any(|(f, _)| f == id) && ch.get("message").is_arr() {
                            found.push((id.to_string(), ch.clone()));
                        }
                    }
                }
            }
        }
        let new_chats: Vec<Value> = chats
            .iter()
            .map(|ch| {
                if !lacks(ch) {
                    return ch.clone();
                }
                let id = ch.get("id").as_str().unwrap_or("");
                match found.iter().find(|(f, _)| !id.is_empty() && f == id) {
                    None => {
                        unresolved.push(format!("{cha}/{}", if id.is_empty() { "?" } else { id }));
                        ch.clone()
                    }
                    Some((_, body)) => {
                        restored.push(format!("{cha}/{id}"));
                        crate::db::merge_chat_stub(ch, Some(body))
                    }
                }
            })
            .collect();
        if !found.is_empty() {
            let mut nc = c.clone();
            nc.set("chats", Value::from(new_chats));
            next.get_or_insert_with(|| chars.to_vec())[i] = nc;
        }
    }
    let mut out = full.clone();
    if let Some(n) = next {
        out.set("characters", Value::from(n));
    }
    Ok((out, restored, unresolved))
}

/// buildArchivedCharacterStub.
pub fn build_stub(c: &Value, at: i64, bytes: usize) -> Value {
    let chats = c.get("chats").as_arr().cloned().unwrap_or_default();
    let mut o = Obj::new();
    o.insert("chaId", c.get("chaId").clone());
    o.insert("name", Value::from(c.get("name").as_str().unwrap_or("")));
    o.insert("image", Value::from(c.get("image").as_str().unwrap_or("")));
    o.insert("tags", Value::from(c.get("tags").as_arr().map(|t| t.iter().filter(|x| x.as_str().is_some()).cloned().collect::<Vec<Value>>()).unwrap_or_default()));
    o.insert("lastInteraction", Value::Num(c.get("lastInteraction").as_f64().unwrap_or(0.0)));
    o.insert("archivedAt", Value::Num(at as f64));
    o.insert("bytes", Value::Num(bytes as f64));
    o.insert("chatCount", Value::Num(chats.len() as f64));
    o.insert("chatIds", Value::from(chats.iter().filter_map(|ch| ch.get("id").as_str().map(Value::from)).collect::<Vec<_>>()));
    if let Some(n) = c.get("nickname").as_str() {
        o.insert("nickname", Value::from(n));
    }
    if let Some(d) = c.get("creation_date").as_f64() {
        o.insert("creation_date", Value::Num(d));
    }
    Value::from(o)
}

// ── reference walkers used by the archive index row ──────────────────────

fn basename(v: &Value) -> String {
    if !v.truthy() {
        return String::new();
    }
    let s = jsjson::to_js_string(v).replace('\\', "/");
    s.rsplit('/').next().unwrap_or("").to_string()
}

/// buildUncleanableSet({characters:[full]}) — character branch only.
pub fn character_asset_refs(c: &Value) -> Vec<String> {
    let mut set: Vec<String> = Vec::new();
    let mut add = |v: &Value| {
        let b = basename(v);
        if !b.is_empty() && !set.contains(&b) {
            set.push(b);
        }
    };
    if !c.truthy() {
        return Vec::new();
    }
    add(c.get("image"));
    for em in c.get("emotionImages").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(em.at(1));
    }
    for em in c.get("additionalAssets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(em.at(1));
    }
    if let Some(files) = c.get("vits").get("files").as_obj() {
        for v in files.values() {
            add(v);
        }
    }
    for a in c.get("ccAssets").as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        add(a.get("uri"));
    }
    add(c.get("gptSoVitsConfig").get("ref_audio_data").get("assetId"));
    set
}

/// `{{inlay::id}}` / `{{inlayed::id}}` / `{{inlayeddata::id}}` ids in `s`.
pub fn inlay_refs_in(s: &str, mut f: impl FnMut(&str)) {
    let mut i = 0;
    while let Some(p) = s[i..].find("{{") {
        let start = i + p + 2;
        let rest = &s[start..];
        let mut matched = None;
        for pre in ["inlay::", "inlayed::", "inlayeddata::"] {
            if rest.starts_with(pre) {
                let body = &rest[pre.len()..];
                // `.+?` then `}}`: at least one non-line-terminator char
                let mut end = None;
                let mut chars = body.char_indices();
                let mut first = true;
                while let Some((j, ch)) = chars.next() {
                    if matches!(ch, '\n' | '\r' | '\u{2028}' | '\u{2029}') {
                        break;
                    }
                    if !first && body[j..].starts_with("}}") {
                        end = Some(j);
                        break;
                    }
                    first = false;
                }
                if end.is_none() && !first {
                    // body may end with "}}" right after the first char loop exit
                }
                if let Some(e) = end {
                    matched = Some((pre.len(), e));
                    break;
                }
            }
        }
        match matched {
            Some((pl, e)) => {
                f(&rest[pl..pl + e]);
                i = start + pl + e + 2;
            }
            None => i = start - 1,
        }
        if i >= s.len() {
            break;
        }
    }
}

/// Count message bodies once, including references kept only by alternate
/// swipes or script variables. Shared by active chats and new archive rows.
pub fn visit_chat_inlays(chat: &Value, mut visit: impl FnMut(&str)) -> usize {
    let mut scan = |text: &str| {
        if text.contains("{{inlay") {
            inlay_refs_in(text, &mut visit);
        }
    };
    if let Some(vars) = chat.get("scriptstate").as_obj() {
        for value in vars.values().filter_map(Value::as_str) {
            scan(value);
        }
    }
    if let Some(art) = chat.get("postArt").get("items").as_arr() {
        for reference in art.iter().filter_map(|item| item.get("ref").as_str()) {
            scan(reference);
        }
    }
    let mut count = 0;
    if let Some(messages) = chat.get("message").as_arr() {
        for msg in messages.iter() {
            let current = msg.get("data").as_str();
            if let Some(text) = current {
                count += 1;
                scan(text);
            }
            if let Some(swipes) = msg.get("swipes").as_arr() {
                for text in swipes.iter().filter_map(Value::as_str) {
                    if Some(text) != current {
                        scan(text);
                    }
                }
            }
        }
    }
    count
}

pub fn chat_inlay_ref_counts(chats: &Value) -> Obj {
    let mut counts = Obj::new();
    for chat in chats.as_arr().map(|a| a.as_slice()).unwrap_or(&[]) {
        visit_chat_inlays(chat, |id| {
            let n = counts.get(id).and_then(|v| v.as_f64()).unwrap_or(0.0);
            counts.insert(id, Value::Num(n + 1.0));
        });
    }
    counts
}

/// collectInlayRefsDeep → sorted (UTF-16 order).
pub fn deep_inlay_refs(v: &Value) -> Vec<String> {
    let mut unique = std::collections::HashSet::new();
    let mut stack = vec![v];
    while let Some(x) = stack.pop() {
        match x {
            Value::Str(s) => {
                if s.contains("{{inlay") {
                    inlay_refs_in(s, |id| {
                        if !unique.contains(id) { unique.insert(id.to_string()); }
                    });
                }
            }
            Value::Arr(a) => stack.extend(a.iter()),
            Value::Obj(o) => stack.extend(o.values()),
            _ => {}
        }
    }
    let mut out: Vec<String> = unique.into_iter().collect();
    out.sort_by(|a, b| a.encode_utf16().cmp(b.encode_utf16()));
    out
}

/// storeArchiveRow: write + verify + index row. Returns the stub.
pub fn store_row(kv: &Kv, cha: &str, full: &Value) -> Result<Value, (u16, &'static str, String)> {
    let mut full = full.clone();
    full.delete("trashTime");
    let mut at = crate::auth::now_ms();
    while kv.size(&row_key(cha, at)).ok().flatten().unwrap_or(0) > 0 || kv.get(&meta_key(cha, at)).ok().flatten().is_some() {
        at += 1;
    }
    let payload = crate::jsobj! {"v" => 1.0, "chaId" => cha, "archivedAt" => at as f64, "character" => full.clone()};
    let encoded = risusave::encode_legacy(&payload);
    kv.set(&row_key(cha, at), &encoded).map_err(|e| (500, "ARCHIVE_FAILED", e.to_string()))?;
    let verified = match decode_payload(kv, cha, at) {
        Ok(Some((p, _))) if calculate_hash(p.get("character")) == calculate_hash(&full) => Ok(()),
        Ok(_) => Err("read-back does not match".to_string()),
        Err(e) => Err(e),
    };
    if let Err(e) = verified {
        let _ = kv.del(&row_key(cha, at));
        log::error!("[Archive] verification failed for {cha}: {e}");
        return Err((500, "ARCHIVE_VERIFY_FAILED", format!("Archive verification failed: {e}")));
    }
    let chats = full.get("chats").clone();
    let mut card = full.clone();
    card.delete("chats");
    let json_len = |v: &Value| jsjson::stringify(v).map(|s| s.encode_utf16().count()).unwrap_or(0) as f64;
    let mut meta = Obj::new();
    meta.insert("v", Value::Num(1.0));
    meta.insert("chaId", Value::from(cha));
    meta.insert("archivedAt", Value::Num(at as f64));
    meta.insert("name", Value::from(full.get("name").as_str().unwrap_or("")));
    meta.insert("image", Value::from(full.get("image").as_str().unwrap_or("")));
    meta.insert("bytes", Value::Num(encoded.len() as f64));
    let chat_list = chats.as_arr().cloned().unwrap_or_default();
    meta.insert("chatCount", Value::Num(chat_list.len() as f64));
    meta.insert("chatIds", Value::from(chat_list.iter().filter_map(|c| c.get("id").as_str().map(Value::from)).collect::<Vec<_>>()));
    meta.insert("cardBytes", Value::Num(json_len(&card)));
    meta.insert("chatBytes", Value::Num(if chats.is_undefined() { 0.0 } else { json_len(&chats) }));
    meta.insert("assetRefs", Value::from(character_asset_refs(&full).into_iter().map(Value::from).collect::<Vec<_>>()));
    meta.insert("inlayRefs", Value::from(chat_inlay_ref_counts(&chats)));
    meta.insert("inlayRefsAll", Value::from(deep_inlay_refs(&full).into_iter().map(Value::from).collect::<Vec<_>>()));
    meta.insert("inlayRefsVersion", Value::Num(2.0));
    let ref_count = meta.get("assetRefs").and_then(|v| v.as_arr()).map(|a| a.len()).unwrap_or(0);
    kv.set(&meta_key(cha, at), &jsjson::to_vec(&Value::from(meta))).map_err(|e| (500, "ARCHIVE_FAILED", e.to_string()))?;
    log::info!("[Archive] deactivated {cha}@{at} ({} bytes, {} chats, {ref_count} asset refs)", encoded.len(), chat_list.len());
    Ok(build_stub(&full, at, encoded.len()))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn includes_swipes_and_variables() {
        let chat = crate::jsjson::parse(br#"{"scriptstate":{"img":"{{inlay::a}}"},"message":[{"data":"{{inlay::b}}","swipes":["{{inlay::b}}","{{inlayed::c}}"]}]}"#).unwrap();
        let mut ids = Vec::new();
        assert_eq!(visit_chat_inlays(&chat, |id| ids.push(id.to_string())), 1);
        assert_eq!(ids, ["a", "b", "c"]);
        assert_eq!(deep_inlay_refs(&chat), ["a", "b", "c"]);
        let ill = crate::jsjson::parse(br#"{"postArt":{"items":[{"ref":"{{inlay::art}}"}]},"message":[]}"#).unwrap();
        let mut refs = vec![];
        assert_eq!(visit_chat_inlays(&ill, |id| refs.push(id.to_string())), 0);
        assert_eq!(refs, ["art"]);
        assert_eq!(deep_inlay_refs(&ill), ["art"]);
    }
    #[test]
    fn inlay_refs() {
        let mut got = Vec::new();
        inlay_refs_in("a {{inlay::x1}} b {{inlayed::y}}{{inlayeddata::z}} {{inlay::}} {{inlay::q}x}}", |s| got.push(s.to_string()));
        assert_eq!(got, vec!["x1", "y", "z", "}} {{inlay::q}x"]);
    }
}
