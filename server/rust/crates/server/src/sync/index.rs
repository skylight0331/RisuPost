//! Entity index entries `{h, t, f?, m?}` and their JSON / msgpack forms (the
//! stored `sync/meta/index`, which also keeps `k`, and the `/api/sync/index` answer).

use crate::value::{Obj, Value};
use indexmap::IndexMap;

/// h: content hash (None once deleted). t: when this device saw it change.
/// f: (list entities) the identifying field; outer None = key absent.
/// m: when it last really changed, in this device's clock (0.6.0; None: not known).
/// k: (characters, stored here only) the hash without the selected chat.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Entry {
    pub h: Option<String>,
    pub t: Option<f64>,
    pub f: Option<Option<String>>,
    pub m: Option<f64>,
    pub k: Option<String>,
    /// (characters) lastInteraction, left out of `h` (0.6.0).
    pub l: Option<f64>,
}

pub type Index = IndexMap<String, Entry>;

impl Entry {
    /// As another device sees it (no `k`).
    pub fn to_value(&self) -> Value {
        self.to_value_with(false)
    }

    /// As kept in `sync/meta/index` (Node order: h, t, f, k, m).
    pub fn to_stored_value(&self) -> Value {
        self.to_value_with(true)
    }

    fn to_value_with(&self, keep_k: bool) -> Value {
        let mut o = Obj::with_capacity(5);
        o.insert("h", self.h.as_deref().map(Value::from).unwrap_or(Value::Null));
        // JSON.stringify drops an undefined t; msgpackr would pack undefined.
        o.insert("t", self.t.map(Value::Num).unwrap_or(Value::Undefined));
        if let Some(f) = &self.f {
            o.insert("f", f.as_deref().map(Value::from).unwrap_or(Value::Null));
        }
        if keep_k {
            if let Some(k) = &self.k {
                o.insert("k", Value::from(k.as_str()));
            }
        }
        if let Some(m) = self.m.filter(|m| m.is_finite()) {
            o.insert("m", Value::Num(m));
        }
        if let Some(l) = self.l.filter(|l| l.is_finite()) {
            o.insert("l", Value::Num(l));
        }
        Value::from(o)
    }

    /// Strict reading of another device's (or the stored) entry. A hash that
    /// is neither a string nor null makes the whole index unusable: guessing
    /// would read as a deletion or an edit.
    pub fn from_value(v: &Value) -> Result<Entry, String> {
        if !v.is_obj() {
            return Err("index entry is not an object".into());
        }
        let h = match v.get("h") {
            Value::Str(s) => Some(s.to_string()),
            Value::Null | Value::Undefined => None,
            _ => return Err("index entry hash is not a string".into()),
        };
        let t = match v.get("t") {
            Value::Num(n) => Some(*n),
            _ => None,
        };
        let f = if v.has("f") {
            Some(match v.get("f") {
                Value::Str(s) => Some(s.to_string()),
                _ => None,
            })
        } else {
            None
        };
        let m = match v.get("m") {
            Value::Num(n) if n.is_finite() => Some(*n),
            _ => None,
        };
        let k = match v.get("k") {
            Value::Str(s) => Some(s.to_string()),
            _ => None,
        };
        let l = match v.get("l") {
            Value::Num(n) if n.is_finite() => Some(*n),
            _ => None,
        };
        Ok(Entry { h, t, f, m, k, l })
    }
}

pub fn index_to_value(index: &Index) -> Value {
    let mut o = Obj::with_capacity(index.len());
    for (id, e) in index.iter() {
        o.insert(id.as_str(), e.to_value());
    }
    Value::from(o)
}

/// The stored form (`sync/meta/index`), with `k`.
pub fn index_to_stored_value(index: &Index) -> Value {
    let mut o = Obj::with_capacity(index.len());
    for (id, e) in index.iter() {
        o.insert(id.as_str(), e.to_stored_value());
    }
    Value::from(o)
}

pub fn index_from_value(v: &Value) -> Result<Index, String> {
    let mut out = Index::new();
    match v {
        Value::Obj(o) => {
            for (id, e) in o.iter() {
                out.insert(id.to_string(), Entry::from_value(e)?);
            }
            Ok(out)
        }
        Value::Undefined | Value::Null => Ok(out),
        _ => Err("index is not an object".into()),
    }
}
