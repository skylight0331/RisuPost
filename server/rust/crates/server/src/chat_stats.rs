//! GET /api/chat-stats?cha=<chaId> — per-chat counts of one character
//! (Node: `server/node/chat-stats.cjs`). The client keeps unopened chats as
//! placeholders (`message: []`), so it cannot tell an empty chat from an
//! unloaded one; the server owns the bodies and answers with numbers only.
//! Read-only: cold storage is decoded without restoring or migrating.
//!
//! 200 `{success, chaId, chats: [{id, index, messages, userMessages, chars,
//! firstMessageAt, lastMessageAt}]}` in stored order; an unreadable body gives
//! `null` for every number. 400 `{error: "cha required"}`, 404
//! `{error: "Character not found"}` (also for trashed/archived characters).

use crate::express::{self, Resp};
use crate::jscoerce::Query;
use crate::state::AppState;
use crate::value::Value;
use axum::extract::{Request, State};
use axum::routing::get;
use axum::Router;
use std::sync::Arc;

pub fn router() -> Router<AppState> {
    Router::new().route("/api/chat-stats", get(chat_stats))
}

/// Counts of one message array (`statsOfMessages`). `None` = unknown body.
pub fn stats_of_messages(messages: Option<&[Value]>) -> Value {
    let Some(messages) = messages else {
        return crate::jsobj! {"messages" => Value::Null, "userMessages" => Value::Null, "chars" => Value::Null, "firstMessageAt" => Value::Null, "lastMessageAt" => Value::Null};
    };
    let mut user = 0.0;
    let mut chars = 0.0;
    let mut first: Option<f64> = None;
    let mut last: Option<f64> = None;
    for m in messages {
        if m.get("role").as_str() == Some("user") {
            user += 1.0;
        }
        if let Some(d) = m.get("data").as_str() {
            // JS `.length`: UTF-16 code units.
            chars += if d.is_ascii() { d.len() } else { d.encode_utf16().count() } as f64;
        }
        if let Value::Num(t) = m.get("time") {
            let t = *t;
            if t.is_finite() && t > 0.0 {
                if first.is_none_or(|f| t < f) {
                    first = Some(t);
                }
                if last.is_none_or(|l| t > l) {
                    last = Some(t);
                }
            }
        }
    }
    let opt = |v: Option<f64>| v.map(Value::Num).unwrap_or(Value::Null);
    crate::jsobj! {"messages" => messages.len() as f64, "userMessages" => user, "chars" => chars, "firstMessageAt" => opt(first), "lastMessageAt" => opt(last)}
}

fn with_stats(id: &Value, index: usize, stats: Value) -> Value {
    let mut out = crate::jsobj! {"id" => if id.as_str().is_some() { id.clone() } else { Value::Null }, "index" => index as f64};
    if let Some(o) = stats.as_obj() {
        for (k, v) in o.iter() {
            out.set(k.as_str(), v.clone());
        }
    }
    out
}

async fn chat_stats(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let q = Query::parse(req.uri().query());
    let cha = match q.str("cha") {
        Some(c) if !c.is_empty() => c.to_string(),
        _ => return express::json_value(400, &crate::jsobj! {"error" => "cha required"}),
    };
    let cha2 = cha.clone();
    let dev_debug = s.is_dev_debug();
    // Under the storage queue: the live character's stubs and their bodies
    // (cheap Arc clones); counting happens outside the queue.
    let loaded = s
        .with_db(move |ctx, st| -> Result<Option<Vec<(Value, Option<Value>)>>, String> {
            if !ctx.load_cache_if_missing(st, false).map_err(|e| e.to_string())? {
                return Ok(None);
            }
            let view = st.cache.clone().unwrap_or_default();
            let found = view.get("characters").as_arr().and_then(|a| {
                a.iter().find(|c| c.get("chaId").as_str() == Some(cha2.as_str()) && c.get("chats").is_arr() && c.get("trashTime").as_f64().is_none()).cloned()
            });
            let Some(c) = found else { return Ok(None) };
            let raw_chats = c.get("chats").as_arr().cloned().unwrap_or_default();
            if dev_debug {
                // Avoid decoding every chat of every character in the DB when only one
                // character's stats are requested: try deferred per-chat lookup first,
                // falling back to ensure_chat_store only if a stub isn't deferred.
                let mut resolved: Vec<(Value, Option<Value>)> = Vec::with_capacity(raw_chats.len());
                let mut need_full_store = false;
                for stub in &raw_chats {
                    if !stub.get("_stub").truthy() {
                        resolved.push((stub.get("id").clone(), Some(stub.clone())));
                        continue;
                    }
                    let cid = crate::jsjson::to_js_string(stub.get("id"));
                    if let Some(body) = ctx.deferred_chat(st, &cha2, &cid).map_err(|e| e.to_string())? {
                        resolved.push((stub.get("id").clone(), Some(body)));
                    } else if let Some(body) = st.chat_store.as_ref().and_then(|m| m.get(&cha2)).and_then(|m| m.get(&cid)).cloned() {
                        resolved.push((stub.get("id").clone(), Some(body)));
                    } else {
                        need_full_store = true;
                        break;
                    }
                }
                if !need_full_store {
                    return Ok(Some(resolved));
                }
            }
            ctx.ensure_chat_store(st).map_err(|e| e.to_string())?;
            let chars_store = st.chat_store.as_ref().and_then(|m| m.get(&cha2));
            let chats = raw_chats
                .iter()
                .map(|stub| {
                    let body = if stub.get("_stub").truthy() {
                        chars_store.and_then(|m| m.get(&crate::jsjson::to_js_string(stub.get("id")))).cloned()
                    } else {
                        Some(stub.clone())
                    };
                    (stub.get("id").clone(), body)
                })
                .collect();
            Ok(Some(chats))
        })
        .await;
    let chats = match loaded {
        Ok(Some(c)) => c,
        Ok(None) => return express::json_value(404, &crate::jsobj! {"error" => "Character not found"}),
        Err(e) => {
            log::warn!("[ChatStats] failed: {e}");
            return express::error(500, e);
        }
    };
    let kv = s.kv.clone();
    let list = tokio::task::spawn_blocking(move || {
        chats
            .iter()
            .enumerate()
            .map(|(i, (id, body))| {
                let msgs: Option<Arc<Vec<Value>>> = body.as_ref().and_then(|b| crate::routes::assets::cold_messages(&kv, b));
                with_stats(id, i, stats_of_messages(msgs.as_deref().map(|v| v.as_slice())))
            })
            .collect::<Vec<Value>>()
    })
    .await
    .expect("chat-stats task panicked");
    express::json_value(200, &crate::jsobj! {"success" => true, "chaId" => cha.as_str(), "chats" => list})
}

#[cfg(test)]
mod tests {
    use super::*;

    fn msg(role: &str, data: &str, time: Option<f64>) -> Value {
        let mut m = crate::jsobj! {"role" => role, "data" => data};
        if let Some(t) = time {
            m.set("time", Value::Num(t));
        }
        m
    }

    #[test]
    fn counts() {
        let ms = vec![msg("user", "ab", Some(30.0)), msg("char", "가😀", Some(10.0)), msg("char", "x", None), crate::jsobj! {"data" => 5.0, "time" => -1.0}];
        let v = stats_of_messages(Some(&ms));
        assert_eq!(v.get("messages").as_f64(), Some(4.0));
        assert_eq!(v.get("userMessages").as_f64(), Some(1.0));
        assert_eq!(v.get("chars").as_f64(), Some(6.0)); // 2 + (1 + 2) + 1
        assert_eq!(v.get("firstMessageAt").as_f64(), Some(10.0));
        assert_eq!(v.get("lastMessageAt").as_f64(), Some(30.0));
        let none = stats_of_messages(None);
        assert!(matches!(none.get("messages"), Value::Null));
        let empty = stats_of_messages(Some(&[]));
        assert_eq!(empty.get("messages").as_f64(), Some(0.0));
        assert!(matches!(empty.get("lastMessageAt"), Value::Null));
    }
}
