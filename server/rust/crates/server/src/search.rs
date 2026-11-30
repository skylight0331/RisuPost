//! Global chat search — `server/node/search.cjs` (`GET /api/search/chats`).
//!
//! Same results, order, paging cursor, snippet cutting and `scanned` counts
//! as Node (offsets are UTF-16 code units, `toLowerCase` matching, AND of
//! terms). Faster on big libraries: message text is matched as UTF-8 bytes
//! (UTF-16 positions are computed only for hits), lowercasing reuses one
//! buffer per thread (ASCII fast path), and chats are scanned in parallel
//! segments whose hits are merged back in sequential order.

use crate::value::{Obj, Value};
use base64::Engine;
use std::sync::Arc;

pub const DEFAULT_LIMIT: f64 = 50.0;
pub const MAX_LIMIT: f64 = 200.0;
pub const MAX_QUERY_LENGTH: usize = 200;
pub const MAX_TERMS: usize = 8;
pub const SNIPPET_BEFORE: usize = 60;
pub const SNIPPET_AFTER: usize = 120;
const MAX_SAFE_INTEGER: f64 = 9007199254740991.0;
/// Messages per parallel segment.
const SEGMENT_MESSAGES: usize = 40_000;

use crate::inlays::is_js_space;

/// `parseQuery`: NFC, first 200 UTF-16 units, `"phrases"` or `\S+` runs,
/// trimmed + lowercased, deduped, at most 8.
pub fn parse_query(q: Option<&str>) -> Vec<String> {
    let Some(q) = q else { return Vec::new() };
    let nfc = icu_normalizer::ComposingNormalizerBorrowed::new_nfc().normalize(q);
    let text = crate::jscoerce::slice_utf16(&nfc, MAX_QUERY_LENGTH);
    let chars: Vec<char> = text.chars().collect();
    let mut terms: Vec<String> = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        if is_js_space(c) {
            i += 1;
            continue;
        }
        let raw: String;
        if c == '"' && i + 1 < chars.len() && chars[i + 1] != '"' && chars[i + 1..].contains(&'"') {
            let close = i + 1 + chars[i + 1..].iter().position(|&x| x == '"').unwrap();
            raw = chars[i + 1..close].iter().collect();
            i = close + 1;
        } else {
            let mut j = i;
            while j < chars.len() && !is_js_space(chars[j]) {
                j += 1;
            }
            raw = chars[i..j].iter().collect();
            i = j;
        }
        let term = crate::inlays::js_trim(&raw).to_lowercase();
        if !term.is_empty() && !terms.contains(&term) {
            terms.push(term);
        }
        if terms.len() >= MAX_TERMS {
            break;
        }
    }
    terms
}

/// Characters whose lowercase is themselves and that are common in chat
/// text: Hangul syllables/jamo, CJK ideographs, kana, CJK punctuation and
/// fullwidth forms other than A-Z. Copied as bytes (no table lookup).
#[inline]
fn lowercase_is_identity(c: char) -> bool {
    matches!(c as u32,
        0x1100..=0x11FF | 0x3000..=0x303F | 0x3040..=0x30FF | 0x3130..=0x318F
        | 0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xAC00..=0xD7A3 | 0xF900..=0xFAFF
        | 0xFF01..=0xFF20 | 0xFF3B..=0xFFEF
        | 0x2000..=0x206F)
}

/// `text.toLowerCase()` into a reused buffer — the same result as
/// `str::to_lowercase` (which applies `char::to_lowercase` per char, with a
/// context rule only for 'Σ'), without allocating a new String per message.
fn lower_into(text: &str, buf: &mut String) {
    buf.clear();
    if text.is_ascii() {
        buf.push_str(text);
        buf.make_ascii_lowercase();
        return;
    }
    buf.reserve(text.len());
    let mut run = 0; // start of the pending identity run (bytes)
    for (i, c) in text.char_indices() {
        if c.is_ascii() {
            if !c.is_ascii_uppercase() {
                continue;
            }
        } else if lowercase_is_identity(c) {
            continue;
        } else if c == 'Σ' {
            // final-sigma depends on context: let std do the whole text.
            buf.clear();
            buf.push_str(&text.to_lowercase());
            return;
        }
        buf.push_str(&text[run..i]);
        if c.is_ascii() {
            buf.push(c.to_ascii_lowercase());
        } else {
            buf.extend(c.to_lowercase());
        }
        run = i + c.len_utf8();
    }
    buf.push_str(&text[run..]);
}

/// Byte offset in `s` → UTF-16 offset.
fn utf16_at(s: &str, byte: usize) -> usize {
    let b = byte.min(s.len());
    if s.is_ascii() {
        return b;
    }
    s[..b].chars().map(char::len_utf16).sum()
}

/// `findMatches` over an already lowercased text; ranges in UTF-16 units
/// of the lowercased text (Node applies them to the original text).
fn match_ranges(lower: &str, terms: &[String], finders: &[memchr::memmem::Finder<'_>]) -> Option<Vec<(usize, usize)>> {
    if lower.is_empty() || terms.is_empty() {
        return None;
    }
    let hay = lower.as_bytes();
    // AND test first (cheap, bytes only).
    for f in finders {
        f.find(hay)?;
    }
    let mut ranges = Vec::new();
    for (t, f) in terms.iter().zip(finders) {
        let tl = t.len();
        let t16 = t.encode_utf16().count();
        let mut from = 0;
        while let Some(p) = f.find(&hay[from..]) {
            let at = from + p;
            let s16 = utf16_at(lower, at);
            ranges.push((s16, s16 + t16));
            from = at + tl;
        }
    }
    ranges.sort();
    let mut merged: Vec<(usize, usize)> = Vec::new();
    for r in ranges {
        match merged.last_mut() {
            Some(last) if r.0 <= last.1 => last.1 = last.1.max(r.1),
            _ => merged.push(r),
        }
    }
    Some(merged)
}

/// `findMatches(text, terms)` (tests / callers with raw text).
pub fn find_matches(text: &str, terms: &[String]) -> Option<Vec<(usize, usize)>> {
    let mut lower = String::new();
    lower_into(text, &mut lower);
    let finders: Vec<_> = terms.iter().map(|t| memchr::memmem::Finder::new(t.as_bytes())).collect();
    match_ranges(&lower, terms, &finders)
}

#[derive(Debug, Clone, PartialEq)]
pub struct Snippet {
    pub text: String,
    pub highlights: Vec<(usize, usize)>,
    pub before: bool,
    pub after: bool,
}

/// `buildSnippet` (UTF-16 offsets, surrogate pairs kept whole).
pub fn build_snippet(text: &str, ranges: &[(usize, usize)], before: usize, after: usize) -> Snippet {
    let u: Vec<u16> = text.encode_utf16().collect();
    let len = u.len();
    let first = ranges[0];
    let mut start = first.0.saturating_sub(before);
    let mut end = (first.1 + after).min(len);
    if start > 0 && start < len && (0xDC00..=0xDFFF).contains(&u[start]) {
        start -= 1;
    }
    if end < len && end > 0 && (0xD800..=0xDBFF).contains(&u[end - 1]) {
        end += 1;
    }
    let mut highlights = Vec::new();
    for &(s, e) in ranges {
        if e <= start || s >= end {
            continue;
        }
        highlights.push((s.max(start) - start, e.min(end) - start));
    }
    let slice = if start < end && start < len { String::from_utf16_lossy(&u[start..end.min(len)]) } else { String::new() };
    Snippet { text: slice, highlights, before: start > 0, after: end < len }
}

// ── scan ─────────────────────────────────────────────────────────────────

/// Where a chat's messages come from (`getMessages`).
#[derive(Clone)]
pub enum Messages {
    /// The chat object; messages = `coldMessages(chat)`.
    Chat(Value),
    /// No body (stub without a stored chat).
    None,
}

#[derive(Clone)]
pub struct ChatRef {
    pub id: Value,
    pub name: Value,
    pub last_date: Value,
    pub index: usize,
    pub messages: Messages,
}

#[derive(Clone)]
pub struct CharRef {
    pub cha_id: Value,
    pub name: Value,
    pub archived: bool,
    pub trashed: bool,
    pub chats: Vec<ChatRef>,
}

/// Resolves a chat object to its message array (cold storage aware).
/// `None` = not an array / unreadable (skipped, not counted).
pub type Resolver = dyn Fn(&Value) -> Option<Arc<Vec<Value>>> + Send + Sync;

/// Cursor position.
#[derive(Debug, Clone)]
pub struct Pos {
    pub ci: f64,
    pub hi: f64,
    pub mi: f64,
    pub cha: Value,
    pub chat: Value,
}

pub fn encode_cursor(ci: usize, hi: usize, mi: f64, cha: &Value, chat: &Value) -> String {
    let v = crate::jsobj! {"ci" => ci as f64, "hi" => hi as f64, "mi" => mi, "cha" => cha.clone(), "chat" => chat.clone()};
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(crate::jsjson::to_vec(&v))
}

fn is_integer(v: &Value) -> bool {
    matches!(v, Value::Num(n) if n.is_finite() && n.fract() == 0.0)
}

pub fn decode_cursor(c: Option<&str>) -> Option<Pos> {
    let c = c.filter(|c| !c.is_empty())?;
    let raw = crate::auth::node_b64url_decode(c);
    let text = String::from_utf8_lossy(&raw);
    let v = crate::jsjson::parse(text.as_bytes()).ok()?;
    if !v.is_object_like() {
        return None;
    }
    if !is_integer(v.get("ci")) || !is_integer(v.get("hi")) || !is_integer(v.get("mi")) {
        return None;
    }
    Some(Pos { ci: v.get("ci").as_f64()?, hi: v.get("hi").as_f64()?, mi: v.get("mi").as_f64()?, cha: v.get("cha").clone(), chat: v.get("chat").clone() })
}

/// JS `===` for the primitives cursor fields can hold.
fn strict_eq(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Undefined, Value::Undefined) | (Value::Null, Value::Null) => true,
        (Value::Bool(x), Value::Bool(y)) => x == y,
        (Value::Num(x), Value::Num(y)) => x == y,
        (Value::Str(x), Value::Str(y)) => x == y,
        _ => false,
    }
}

fn recency(c: &ChatRef) -> f64 {
    c.last_date.as_f64().unwrap_or(0.0)
}

fn cmp_desc(a: f64, b: f64) -> std::cmp::Ordering {
    b.partial_cmp(&a).unwrap_or(std::cmp::Ordering::Equal)
}

/// `orderCharacters`: newest chats first, characters by their newest chat (stable).
pub fn order_characters(mut chars: Vec<CharRef>) -> Vec<CharRef> {
    for c in chars.iter_mut() {
        c.chats.sort_by(|a, b| cmp_desc(recency(a), recency(b)));
    }
    let newest = |c: &CharRef| c.chats.first().map(recency).unwrap_or(0.0);
    chars.sort_by(|a, b| cmp_desc(newest(a), newest(b)));
    chars
}

#[derive(Debug, Clone)]
pub struct Hit {
    pub ci: usize,
    pub hi: usize,
    pub mi: usize,
    pub role_user: bool,
    pub time: Option<f64>,
    pub snippet: Snippet,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Scanned {
    pub chats: u64,
    pub messages: u64,
}

pub struct SearchOut {
    pub hits: Vec<Hit>,
    pub chars: Vec<CharRef>,
    pub next_cursor: Option<String>,
    pub scanned: Scanned,
}

pub enum SearchError {
    /// Node's TypeError path (negative cursor position): 500 via next(err).
    Type(String),
}

struct Item {
    ci: usize,
    hi: usize,
    resume: Option<f64>,
    est: usize,
}

struct SegHit {
    hit: Hit,
    msgs_at: u64,
    chats_at: u64,
}

struct SegOut {
    hits: Vec<SegHit>,
    msgs: u64,
    chats: u64,
}

fn scan_segment(chars: &[CharRef], items: &[Item], terms: &[String], need: usize, resolve: &Resolver) -> SegOut {
    let finders: Vec<_> = terms.iter().map(|t| memchr::memmem::Finder::new(t.as_bytes())).collect();
    let mut lower = String::new();
    let mut out = SegOut { hits: Vec::new(), msgs: 0, chats: 0 };
    for it in items {
        let chat = &chars[it.ci].chats[it.hi];
        let msgs = match &chat.messages {
            Messages::Chat(c) => resolve(c),
            Messages::None => None,
        };
        let Some(msgs) = msgs else { continue };
        out.chats += 1;
        let len = msgs.len();
        let resume_at = match it.resume {
            Some(m) => {
                if m < 0.0 {
                    0
                } else {
                    (m.min(len as f64)) as usize
                }
            }
            None => len,
        };
        for mi in (0..resume_at).rev() {
            out.msgs += 1;
            let msg = &msgs[mi];
            let text = msg.get("data").as_str().unwrap_or("");
            if text.is_empty() {
                continue;
            }
            lower_into(text, &mut lower);
            let Some(ranges) = match_ranges(&lower, terms, &finders) else { continue };
            let snippet = build_snippet(text, &ranges, SNIPPET_BEFORE, SNIPPET_AFTER);
            out.hits.push(SegHit {
                hit: Hit { ci: it.ci, hi: it.hi, mi, role_user: msg.get("role").as_str() == Some("user"), time: msg.get("time").as_f64(), snippet },
                msgs_at: out.msgs,
                chats_at: out.chats,
            });
            if out.hits.len() >= need {
                return out;
            }
        }
    }
    out
}

/// `searchCharacters`. `limit` = `Number(req.query.limit)` (None/NaN/0 → 50).
pub fn search_characters(characters: Vec<CharRef>, terms: &[String], limit: Option<f64>, cursor: Option<&str>, resolve: &Resolver, threads: usize) -> Result<SearchOut, SearchError> {
    let l = limit.filter(|l| !l.is_nan() && *l != 0.0).unwrap_or(DEFAULT_LIMIT);
    let lim = l.max(1.0).min(MAX_LIMIT);
    let need_total = lim.ceil() as usize; // results.length >= lim
    let chars = order_characters(characters);
    if terms.is_empty() {
        return Ok(SearchOut { hits: Vec::new(), chars, next_cursor: None, scanned: Scanned::default() });
    }
    // resolveStart
    let pos = decode_cursor(cursor);
    let (start_ci, start_hi, start_mi): (f64, f64, Option<f64>) = match &pos {
        None => (0.0, 0.0, None),
        Some(p) => match chars.iter().position(|c| strict_eq(&c.cha_id, &p.cha)) {
            Some(ci) => match chars[ci].chats.iter().position(|h| strict_eq(&h.id, &p.chat)) {
                Some(hi) => (ci as f64, hi as f64, Some(p.mi)),
                None => (ci as f64, p.hi.min(chars[ci].chats.len() as f64), None),
            },
            None => (p.ci.min(chars.len() as f64), 0.0, None),
        },
    };
    if start_ci < 0.0 {
        return Err(SearchError::Type("Cannot read properties of undefined (reading 'chats')".into()));
    }
    let sci = start_ci as usize;
    // Flatten (ci, hi) in scan order.
    let mut items: Vec<Item> = Vec::new();
    for ci in sci..chars.len() {
        let first = if ci == sci { start_hi } else { 0.0 };
        let first = if first < 0.0 { 0 } else { first as usize };
        for hi in first..chars[ci].chats.len() {
            let resume = if ci == sci && (hi as f64) == start_hi { start_mi } else { None };
            let est = match &chars[ci].chats[hi].messages {
                Messages::Chat(c) => c.get("message").as_arr().map(|a| a.len()).unwrap_or(1).max(1),
                Messages::None => 1,
            };
            items.push(Item { ci, hi, resume, est });
        }
    }
    // Segments of ~SEGMENT_MESSAGES messages.
    let mut segs: Vec<std::ops::Range<usize>> = Vec::new();
    let mut s0 = 0;
    let mut acc = 0;
    for (i, it) in items.iter().enumerate() {
        acc += it.est;
        if acc >= SEGMENT_MESSAGES {
            segs.push(s0..i + 1);
            s0 = i + 1;
            acc = 0;
        }
    }
    if s0 < items.len() {
        segs.push(s0..items.len());
    }
    let threads = threads.max(1);
    let mut hits: Vec<Hit> = Vec::new();
    let mut scanned = Scanned::default();
    let mut si = 0;
    while si < segs.len() {
        let need = need_total - hits.len();
        let wave: Vec<std::ops::Range<usize>> = segs[si..(si + threads).min(segs.len())].to_vec();
        si += wave.len();
        let outs: Vec<SegOut> = if wave.len() == 1 {
            vec![scan_segment(&chars, &items[wave[0].clone()], terms, need, resolve)]
        } else {
            std::thread::scope(|sc| {
                let hs: Vec<_> = wave.iter().map(|r| {
                    let part = &items[r.clone()];
                    let chars = &chars;
                    sc.spawn(move || scan_segment(chars, part, terms, need, resolve))
                }).collect();
                hs.into_iter().map(|h| h.join().unwrap_or(SegOut { hits: Vec::new(), msgs: 0, chats: 0 })).collect()
            })
        };
        for o in outs {
            let left = need_total - hits.len();
            if o.hits.len() >= left {
                let last = &o.hits[left - 1];
                scanned.messages += last.msgs_at;
                scanned.chats += last.chats_at;
                let taken: Vec<Hit> = o.hits.into_iter().take(left).map(|h| h.hit).collect();
                hits.extend(taken);
                let h = hits.last().unwrap();
                let ch = &chars[h.ci];
                let next = if h.mi > 0 {
                    encode_cursor(h.ci, h.hi, h.mi as f64, &ch.cha_id, &ch.chats[h.hi].id)
                } else {
                    let nid = ch.chats.get(h.hi + 1).map(|c| c.id.clone()).filter(|v| !v.is_nullish()).unwrap_or(Value::Null);
                    encode_cursor(h.ci, h.hi + 1, MAX_SAFE_INTEGER, &ch.cha_id, &nid)
                };
                return Ok(SearchOut { hits, chars, next_cursor: Some(next), scanned });
            }
            scanned.messages += o.msgs;
            scanned.chats += o.chats;
            hits.extend(o.hits.into_iter().map(|h| h.hit));
        }
    }
    Ok(SearchOut { hits, chars, next_cursor: None, scanned })
}

fn nullish_or(v: &Value, d: &str) -> Value {
    if v.is_nullish() {
        Value::str(d)
    } else {
        v.clone()
    }
}

/// Result rows as Node sends them.
pub fn hits_to_value(out: &SearchOut) -> Value {
    let rows: Vec<Value> = out
        .hits
        .iter()
        .map(|h| {
            let c = &out.chars[h.ci];
            let chat = &c.chats[h.hi];
            let hl: Vec<Value> = h.snippet.highlights.iter().map(|&(s, e)| crate::jsobj! {"start" => s as f64, "end" => e as f64}).collect();
            let mut o = Obj::new();
            o.insert("chaId", c.cha_id.clone());
            o.insert("characterName", nullish_or(&c.name, ""));
            o.insert("chatId", chat.id.clone());
            o.insert("chatIndex", Value::Num(chat.index as f64));
            o.insert("chatName", nullish_or(&chat.name, ""));
            o.insert("messageIndex", Value::Num(h.mi as f64));
            o.insert("role", Value::str(if h.role_user { "user" } else { "char" }));
            o.insert("time", h.time.map(Value::Num).unwrap_or(Value::Null));
            o.insert("archived", Value::Bool(c.archived));
            o.insert("trashed", Value::Bool(c.trashed));
            o.insert(
                "snippet",
                crate::jsobj! {"text" => h.snippet.text.as_str(), "highlights" => hl, "before" => h.snippet.before, "after" => h.snippet.after},
            );
            Value::from(o)
        })
        .collect();
    Value::from(rows)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }
    fn chat(id: &str, last: f64, texts: &[&str]) -> ChatRef {
        let msgs: Vec<Value> = texts
            .iter()
            .enumerate()
            .map(|(i, t)| crate::jsobj! {"role" => if i % 2 == 1 { "char" } else { "user" }, "data" => *t, "time" => 1000.0 + i as f64})
            .collect();
        ChatRef { id: Value::str(id), name: Value::from(format!("chat {id}")), last_date: Value::Num(last), index: 0, messages: Messages::Chat(crate::jsobj! {"message" => msgs}) }
    }
    fn resolver() -> Box<Resolver> {
        Box::new(|c: &Value| match c.get("message") {
            Value::Arr(a) => Some(a.clone()),
            _ => None,
        })
    }
    fn chars() -> Vec<CharRef> {
        vec![
            CharRef { cha_id: Value::str("a"), name: Value::str("Alice"), archived: false, trashed: false, chats: vec![chat("a1", 10.0, &["apple one", "nothing", "apple two"])] },
            CharRef { cha_id: Value::str("b"), name: Value::str("Bob"), archived: false, trashed: false, chats: vec![chat("b1", 20.0, &["apple three"]), chat("b2", 5.0, &["apple four"])] },
        ]
    }
    #[test]
    fn query() {
        assert_eq!(parse_query(Some("Hello  WORLD hello")), s(&["hello", "world"]));
        assert_eq!(parse_query(Some("\"red apple\" 사과")), s(&["red apple", "사과"]));
        assert_eq!(parse_query(Some("   ")), Vec::<String>::new());
        assert_eq!(parse_query(None), Vec::<String>::new());
        assert_eq!(parse_query(Some("\"\" x \"open")), s(&["\"\"", "x", "\"open"]));
        assert_eq!(parse_query(Some("a b c d e f g h i j")).len(), 8);
        // NFD input → NFC term
        assert_eq!(parse_query(Some("\u{1100}\u{1161}")), s(&["\u{ac00}"]));
    }
    #[test]
    fn matches() {
        assert_eq!(find_matches("The Quick brown fox", &s(&["quick", "fox"])), Some(vec![(4, 9), (16, 19)]));
        assert_eq!(find_matches("The Quick brown fox", &s(&["quick", "cat"])), None);
        assert_eq!(find_matches("안녕하세요 반가워요", &s(&["하세"])), Some(vec![(2, 4)]));
        assert_eq!(find_matches("aaaa", &s(&["aa", "aaa"])), Some(vec![(0, 4)]));
        assert_eq!(find_matches("😀 x", &s(&["x"])), Some(vec![(3, 4)]));
    }
    #[test]
    fn lower_into_equals_to_lowercase() {
        // every char in the identity table really lowercases to itself
        for u in 0..=0x10FFFFu32 {
            if let Some(c) = char::from_u32(u) {
                if lowercase_is_identity(c) {
                    let mut it = c.to_lowercase();
                    assert_eq!((it.next(), it.next()), (Some(c), None), "U+{u:04X}");
                }
            }
        }
        let mut buf = String::new();
        let samples = [
            "", "abc", "ABC Def", "안녕 하세요 ABC", "ÀÉÎ Ölçü İstanbul", "ΣΑΣ ΟΔΟΣ σΣ", "Ｆｕｌｌ ＡＢＣ ｱｲｳ", "日本語テキスト「ＡＢ」",
            "Ǆ ǅ ǆ ẞ ß Ω K Å", "😀 X 😀Y", "\u{0130}\u{0307}", "мир МИР", "a\u{0301}B",
        ];
        for s in samples {
            lower_into(s, &mut buf);
            assert_eq!(buf, s.to_lowercase(), "{s:?}");
        }
        // every char once, mixed with Hangul/ASCII
        let mut all = String::new();
        for u in 0..=0x10FFFFu32 {
            if let Some(c) = char::from_u32(u) {
                all.push(c);
                if u % 7 == 0 {
                    all.push_str("가A");
                }
            }
        }
        lower_into(&all, &mut buf);
        assert_eq!(buf, all.to_lowercase());
        // and without 'Σ' (the per-char path, not the fallback)
        let no_sigma = all.replace('Σ', "");
        lower_into(&no_sigma, &mut buf);
        assert_eq!(buf, no_sigma.to_lowercase());
    }
    #[test]
    fn snippet() {
        let text = format!("{}needle{}", "x".repeat(100), "y".repeat(200));
        let r = find_matches(&text, &s(&["needle"])).unwrap();
        let sn = build_snippet(&text, &r, 10, 20);
        assert!(sn.before && sn.after);
        let u: Vec<u16> = sn.text.encode_utf16().collect();
        assert_eq!(String::from_utf16_lossy(&u[sn.highlights[0].0..sn.highlights[0].1]), "needle");
        let sn = build_snippet("needle here", &[(0, 6)], 60, 120);
        assert_eq!((sn.before, sn.after, sn.text.as_str()), (false, false, "needle here"));
        // never split a surrogate pair
        let t = format!("{}😀needle", "a".repeat(59));
        let r = find_matches(&t, &s(&["needle"])).unwrap();
        let sn = build_snippet(&t, &r, 60, 120);
        assert!(sn.text.starts_with('a') || sn.text.starts_with('😀'));
        let t2 = format!("{}😀needle", "a".repeat(10));
        let r2 = find_matches(&t2, &s(&["needle"])).unwrap();
        let sn2 = build_snippet(&t2, &r2, 1, 0);
        assert_eq!(sn2.text, "😀needle");
    }
    #[test]
    fn order_and_paging() {
        let r = resolver();
        let out = search_characters(chars(), &s(&["apple"]), None, None, &*r, 1).ok().unwrap();
        let texts: Vec<&str> = out.hits.iter().map(|h| h.snippet.text.as_str()).collect();
        assert_eq!(texts, vec!["apple three", "apple four", "apple two", "apple one"]);
        assert!(out.next_cursor.is_none());
        assert_eq!(out.scanned, Scanned { chats: 3, messages: 5 });
        let v = hits_to_value(&out);
        assert_eq!(v.at(0).get("chaId").as_str(), Some("b"));
        assert_eq!(v.at(0).get("role").as_str(), Some("user"));
        for threads in [1, 3] {
            let mut seen = Vec::new();
            let mut cursor: Option<String> = None;
            for _ in 0..10 {
                let page = search_characters(chars(), &s(&["apple"]), Some(1.0), cursor.as_deref(), &*r, threads).ok().unwrap();
                seen.extend(page.hits.iter().map(|h| h.snippet.text.clone()));
                cursor = page.next_cursor;
                if let Some(c) = &cursor {
                    assert!(decode_cursor(Some(c)).is_some());
                } else {
                    break;
                }
            }
            assert_eq!(seen, vec!["apple three", "apple four", "apple two", "apple one"]);
        }
        assert!(search_characters(chars(), &[], None, None, &*r, 1).ok().unwrap().hits.is_empty());
    }
    #[test]
    fn parallel_equals_sequential() {
        // many chats, segments smaller than the data
        let mut cs = Vec::new();
        for c in 0..30 {
            let mut chats = Vec::new();
            for h in 0..5 {
                let texts: Vec<String> = (0..3000).map(|m| if (m * 7 + c + h) % 97 == 0 { format!("hit {c} {h} {m}") } else { format!("miss {m}") }).collect();
                let refs: Vec<&str> = texts.iter().map(|x| x.as_str()).collect();
                chats.push(chat(&format!("{c}-{h}"), (c * 10 + h) as f64, &refs));
            }
            cs.push(CharRef { cha_id: Value::from(format!("c{c}")), name: Value::Null, archived: false, trashed: false, chats });
        }
        let r = resolver();
        for lim in [7.0, 200.0] {
            let a = search_characters(cs.clone(), &s(&["hit"]), Some(lim), None, &*r, 1).ok().unwrap();
            let b = search_characters(cs.clone(), &s(&["hit"]), Some(lim), None, &*r, 4).ok().unwrap();
            assert_eq!(a.scanned, b.scanned);
            assert_eq!(a.next_cursor, b.next_cursor);
            assert_eq!(a.hits.iter().map(|h| (h.ci, h.hi, h.mi)).collect::<Vec<_>>(), b.hits.iter().map(|h| (h.ci, h.hi, h.mi)).collect::<Vec<_>>());
        }
    }
}
