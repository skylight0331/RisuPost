//! Hashes that must match the browser/Node bit for bit:
//! - [`calculate_hash`]: utils.cjs `calculateHash` (patch optimistic locking),
//!   including JS number semantics (`Math.imul`, float sums, `>>> 0`,
//!   UTF-16 code units, `Number.prototype.toString`).
//! - [`RootHashes`]: patch-hash-cache.cjs (per top-level key hashes).
//! - [`message_fingerprint`] / [`prefix_fingerprint`]: chatFingerprint.cjs.

use crate::jsjson::{number_to_string, quote};
use crate::value::{JsStr, Value};

const SEED_OBJECT: f64 = 17.0;
const SEED_ARRAY: u32 = 19;

#[inline]
fn imul(a: i32, b: i32) -> i32 {
    a.wrapping_mul(b)
}

/// ECMAScript ToUint32 of an integral (or not) finite double.
#[inline]
fn to_uint32(x: f64) -> u32 {
    if !x.is_finite() {
        return 0;
    }
    let t = x.trunc();
    let m = t.rem_euclid(4294967296.0);
    m as u32
}

#[inline]
fn to_int32(x: f64) -> i32 {
    to_uint32(x) as i32
}

fn fnv_utf16(units: impl Iterator<Item = u16>) -> u32 {
    let mut h: u32 = 2166136261;
    for c in units {
        h = ((h as i32 ^ c as i32) as u32).wrapping_mul(16777619);
    }
    h
}

/// Hash of a string (`713 + fnv`), exposed for key hashing.
pub fn hash_str(s: &str) -> f64 {
    713.0 + fnv_utf16(s.encode_utf16()) as f64
}

fn hash_num(n: f64) -> f64 {
    let num_hash: u32 = if n.fract() == 0.0 && n.is_finite() && (-2147483648.0..=2147483647.0).contains(&n) {
        to_uint32(n)
    } else {
        let s = number_to_string(n);
        fnv_utf16(s.encode_utf16())
    };
    899.0 + num_hash as f64
}

/// `calculateHash(node)` as a JS number (always a non-negative integer).
pub fn calculate_hash(v: &Value) -> f64 {
    match v {
        Value::Null | Value::Undefined => 37.0,
        Value::Bool(b) => 961.0 + if *b { 1.0 } else { 0.0 },
        Value::Num(n) => hash_num(*n),
        Value::Str(s) => hash_str(s),
        Value::Arr(a) => {
            let mut h = SEED_ARRAY;
            for item in a.iter() {
                h = to_uint32(imul(h as i32, 31) as f64 + calculate_hash(item));
            }
            h as f64
        }
        Value::Obj(o) => {
            let mut h = SEED_OBJECT;
            for (k, x) in o.iter() {
                h += imul(to_int32(hash_str(k)), 31) as f64 + calculate_hash(x);
            }
            to_uint32(h) as f64
        }
        Value::Bin(b) => {
            // typeof 'object', not an array: for…in walks the index keys.
            let mut h = SEED_OBJECT;
            for (i, x) in b.iter().enumerate() {
                h += imul(to_int32(hash_str(&i.to_string())), 31) as f64 + hash_num(*x as f64);
            }
            to_uint32(h) as f64
        }
        // Date / other extension objects have no enumerable keys.
        Value::Ext(..) => SEED_OBJECT,
    }
}

/// `hash.toString(16)`.
pub fn hex(h: f64) -> String {
    format!("{:x}", h as u64)
}

/// Per top-level key hashes of an object root (patch-hash-cache.cjs).
#[derive(Clone, Default)]
pub struct RootHashes {
    keys: Vec<(JsStr, f64)>,
}

impl RootHashes {
    pub fn build(root: &Value) -> RootHashes {
        let mut keys = Vec::new();
        if let Some(o) = root.as_obj() {
            for (k, v) in o.iter() {
                keys.push((k.clone(), calculate_hash(v)));
            }
        }
        RootHashes { keys }
    }

    fn get(&self, k: &str) -> Option<f64> {
        self.keys.iter().find(|(x, _)| x.as_str() == k).map(|(_, h)| *h)
    }

    /// Root hash composed from the cached key hashes (missing keys computed).
    pub fn compose(&mut self, root: &Value) -> f64 {
        let Some(o) = root.as_obj() else { return calculate_hash(root) };
        let mut h = SEED_OBJECT;
        for (k, v) in o.iter() {
            let vh = match self.get(k) {
                Some(x) => x,
                None => {
                    let x = calculate_hash(v);
                    self.keys.push((k.clone(), x));
                    x
                }
            };
            h += imul(to_int32(hash_str(k)), 31) as f64 + vh;
        }
        to_uint32(h) as f64
    }

    /// Hashes per key in root order (for the 409 diagnostics).
    pub fn key_hashes(&mut self, root: &Value) -> Vec<(JsStr, f64)> {
        let _ = self.compose(root);
        root.as_obj()
            .map(|o| o.keys().map(|k| (k.clone(), self.get(k).unwrap_or(0.0))).collect())
            .unwrap_or_default()
    }

    /// `update(prev, next, patch)`: rehash only the touched top-level keys.
    pub fn update(&self, next: &Value, touched: &[String], touches_root: bool) -> RootHashes {
        if touches_root || !next.is_obj() {
            return RootHashes::build(next);
        }
        let mut keys = self.keys.clone();
        for t in touched {
            keys.retain(|(k, _)| k.as_str() != t);
            if let Some(v) = next.as_obj().and_then(|o| o.get(t)) {
                keys.push((JsStr::from(t.as_str()), calculate_hash(v)));
            }
        }
        RootHashes { keys }
    }
}

// ── chat message fingerprints (chatFingerprint.cjs) ──────────────────────

fn cmp_utf16(a: &str, b: &str) -> std::cmp::Ordering {
    a.encode_utf16().cmp(b.encode_utf16())
}

/// `canon(value)`.
pub fn canon(v: &Value, out: &mut String) {
    match v {
        Value::Null | Value::Undefined => out.push_str("null"),
        Value::Str(s) => out.push_str(&quote(s)),
        Value::Num(n) => {
            if n.is_finite() {
                out.push_str(&number_to_string(*n))
            } else {
                out.push_str("null")
            }
        }
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Arr(a) => {
            out.push('[');
            for (i, x) in a.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                canon(x, out);
            }
            out.push(']');
        }
        Value::Bin(b) => {
            out.push_str("\"b:");
            for x in b.iter() {
                out.push_str(&format!("{x:02x}"));
            }
            out.push('"');
        }
        Value::Obj(o) => {
            let mut keys: Vec<&JsStr> = o.keys().collect();
            keys.sort_by(|a, b| cmp_utf16(a, b));
            out.push('{');
            let mut first = true;
            for k in keys {
                let x = o.get(k).unwrap();
                if x.is_nullish() {
                    continue;
                }
                if !first {
                    out.push(',');
                }
                first = false;
                out.push_str(&quote(k));
                out.push(':');
                canon(x, out);
            }
            out.push('}');
        }
        Value::Ext(..) => out.push_str("{}"),
    }
}

/// `hash64(str)` → 16 hex chars.
pub fn hash64(s: &str) -> String {
    let units: Vec<u16> = s.encode_utf16().collect();
    let len = units.len() as u32;
    let mut h1: u32 = 0xdeadbeef ^ len;
    let mut h2: u32 = 0x41c6ce57 ^ len;
    for &ch in &units {
        h1 = (h1 ^ ch as u32).wrapping_mul(2654435761);
        h2 = (h2 ^ ch as u32).wrapping_mul(1597334677);
    }
    h1 = (h1 ^ (h1 >> 16)).wrapping_mul(2246822507) ^ (h2 ^ (h2 >> 13)).wrapping_mul(3266489909);
    h2 = (h2 ^ (h2 >> 16)).wrapping_mul(2246822507) ^ (h1 ^ (h1 >> 13)).wrapping_mul(3266489909);
    format!("{h2:08x}{h1:08x}")
}

pub fn message_fingerprint(m: &Value) -> String {
    let mut s = String::new();
    canon(m, &mut s);
    hash64(&s)
}

/// Fingerprint of the first `count` messages.
pub fn prefix_fingerprint(messages: &[Value], count: usize) -> String {
    let mut s = format!("{count}|");
    for m in messages.iter().take(count) {
        s.push_str(&message_fingerprint(m));
    }
    hash64(&s)
}

#[cfg(test)]
mod tests;
