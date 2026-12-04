//! JS value tree — the in-memory form of the RisuAI database document, chat
//! bodies, archive payloads and every other msgpack/JSON value the server
//! handles. **Public API (확정, PORTING.md "value API").**
//!
//! Semantics follow what Node sees after `msgpackr` / `JSON.parse`:
//! - numbers are `f64` (JS number), integers included;
//! - objects keep JS property order: integer-index keys ("0", "1", …) first
//!   in ascending order, then string keys in insertion order;
//! - `Undefined` exists (msgpackr fixext 0/0), `Bin` is a `Uint8Array`,
//!   `Ext` keeps any other msgpack extension (type -1 = Date) verbatim.
//!
//! Cheap to clone: strings/binaries are `bytes::Bytes` (zero-copy slices of
//! the decoded buffer), arrays/objects are `Arc`. Mutation goes through
//! `Arc::make_mut` (copy-on-write), so a changed document shares every
//! untouched branch with the previous one (path copying).

use bytes::Bytes;
use std::sync::Arc;

/// Immutable UTF-8 string backed by `Bytes` (may point into a decoded buffer).
#[derive(Clone, Default)]
pub struct JsStr(Bytes);

impl JsStr {
    /// Wrap bytes already known to be UTF-8.
    ///
    /// # Safety
    /// `b` must be valid UTF-8.
    pub unsafe fn from_utf8_unchecked(b: Bytes) -> Self {
        JsStr(b)
    }
    /// Validate and wrap (lossy copy when invalid, like a JS TextDecoder).
    pub fn from_utf8_bytes(b: Bytes) -> Self {
        if std::str::from_utf8(&b).is_ok() {
            JsStr(b)
        } else {
            JsStr(Bytes::from(String::from_utf8_lossy(&b).into_owned()))
        }
    }
    pub fn from_static(s: &'static str) -> Self {
        JsStr(Bytes::from_static(s.as_bytes()))
    }
    pub fn as_str(&self) -> &str {
        // SAFETY: constructors guarantee UTF-8.
        unsafe { std::str::from_utf8_unchecked(&self.0) }
    }
    pub fn as_bytes(&self) -> &[u8] {
        &self.0
    }
    pub fn bytes(&self) -> &Bytes {
        &self.0
    }
    pub fn len(&self) -> usize {
        self.0.len()
    }
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl From<String> for JsStr {
    fn from(s: String) -> Self {
        JsStr(Bytes::from(s))
    }
}
impl From<&str> for JsStr {
    fn from(s: &str) -> Self {
        JsStr(Bytes::copy_from_slice(s.as_bytes()))
    }
}
impl std::ops::Deref for JsStr {
    type Target = str;
    fn deref(&self) -> &str {
        self.as_str()
    }
}
impl PartialEq for JsStr {
    fn eq(&self, o: &Self) -> bool {
        self.0 == o.0
    }
}
impl Eq for JsStr {}
impl PartialEq<str> for JsStr {
    fn eq(&self, o: &str) -> bool {
        self.as_bytes() == o.as_bytes()
    }
}
impl PartialEq<&str> for JsStr {
    fn eq(&self, o: &&str) -> bool {
        self.as_bytes() == o.as_bytes()
    }
}
impl std::hash::Hash for JsStr {
    fn hash<H: std::hash::Hasher>(&self, h: &mut H) {
        self.0.hash(h)
    }
}
impl std::fmt::Debug for JsStr {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        std::fmt::Debug::fmt(self.as_str(), f)
    }
}
impl std::fmt::Display for JsStr {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

/// JS array index key ("0".."4294967294", canonical form): sorts first.
pub fn array_index_key(k: &str) -> Option<u32> {
    let b = k.as_bytes();
    if b.is_empty() || b.len() > 10 || (b.len() > 1 && b[0] == b'0') || !b.iter().all(u8::is_ascii_digit) {
        return None;
    }
    let n: u64 = k.parse().ok()?;
    (n < 4294967295).then_some(n as u32)
}

/// Plain JS object: ordered `(key, value)` entries.
#[derive(Clone, Default)]
pub struct Obj {
    entries: Vec<(JsStr, Value)>,
}

impl Obj {
    pub fn new() -> Self {
        Obj { entries: Vec::new() }
    }
    pub fn with_capacity(n: usize) -> Self {
        Obj { entries: Vec::with_capacity(n) }
    }
    pub fn len(&self) -> usize {
        self.entries.len()
    }
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }
    fn position(&self, key: &str) -> Option<usize> {
        self.entries.iter().position(|(k, _)| k.as_str() == key)
    }
    pub fn get(&self, key: &str) -> Option<&Value> {
        self.entries.iter().find(|(k, _)| k.as_str() == key).map(|(_, v)| v)
    }
    pub fn get_mut(&mut self, key: &str) -> Option<&mut Value> {
        self.entries.iter_mut().find(|(k, _)| k.as_str() == key).map(|(_, v)| v)
    }
    pub fn contains_key(&self, key: &str) -> bool {
        self.position(key).is_some()
    }
    /// `obj[key] = value` (an existing key keeps its position).
    pub fn insert(&mut self, key: impl Into<JsStr>, value: Value) {
        let key = key.into();
        if let Some(i) = self.position(&key) {
            self.entries[i].1 = value;
            return;
        }
        self.push_new(key, value);
    }
    /// Append keeping duplicates in arrival order (an equal index key goes
    /// after the one already there): R11's exact decode of stored bytes.
    pub fn push_stable(&mut self, key: JsStr, value: Value) {
        if let Some(n) = array_index_key(&key) {
            // Fast path (bytes this crate encoded): index keys arrive ascending.
            let fits_last = match self.entries.last() {
                None => true,
                Some((k, _)) => array_index_key(k).is_some_and(|m| m <= n),
            };
            if fits_last {
                self.entries.push((key, value));
                return;
            }
            let mut at = 0;
            while at < self.entries.len() {
                match array_index_key(&self.entries[at].0) {
                    Some(m) if m <= n => at += 1,
                    _ => break,
                }
            }
            self.entries.insert(at, (key, value));
        } else {
            self.entries.push((key, value));
        }
    }
    /// Append a key known not to exist yet (decoders), honoring index order.
    pub fn push_new(&mut self, key: JsStr, value: Value) {
        if let Some(n) = array_index_key(&key) {
            // Fast paths: all-index ascending (decoders), or no index keys yet.
            match self.entries.last().map(|(k, _)| array_index_key(k)) {
                None => {
                    self.entries.push((key, value));
                    return;
                }
                Some(Some(m)) if m < n => {
                    self.entries.push((key, value));
                    return;
                }
                _ => {}
            }
            if array_index_key(&self.entries[0].0).is_none() {
                self.entries.insert(0, (key, value));
                return;
            }
            // insert among the leading index keys, ascending
            let mut at = 0;
            while at < self.entries.len() {
                match array_index_key(&self.entries[at].0) {
                    Some(m) if m < n => at += 1,
                    _ => break,
                }
            }
            self.entries.insert(at, (key, value));
        } else {
            self.entries.push((key, value));
        }
    }
    /// `delete obj[key]`; returns the removed value.
    pub fn remove(&mut self, key: &str) -> Option<Value> {
        self.position(key).map(|i| self.entries.remove(i).1)
    }
    pub fn iter(&self) -> impl Iterator<Item = (&JsStr, &Value)> {
        self.entries.iter().map(|(k, v)| (k, v))
    }
    pub fn iter_mut(&mut self) -> impl Iterator<Item = (&JsStr, &mut Value)> {
        self.entries.iter_mut().map(|(k, v)| (&*k, v))
    }
    pub fn keys(&self) -> impl Iterator<Item = &JsStr> {
        self.entries.iter().map(|(k, _)| k)
    }
    pub fn values(&self) -> impl Iterator<Item = &Value> {
        self.entries.iter().map(|(_, v)| v)
    }
    pub fn retain(&mut self, mut f: impl FnMut(&JsStr, &Value) -> bool) {
        self.entries.retain(|(k, v)| f(k, v))
    }
    /// Entries exactly as given: no deduplication, no index-key ordering
    /// (R11 row store: rebuilds an object it took apart, entry for entry).
    pub fn from_entries_raw(entries: Vec<(JsStr, Value)>) -> Obj {
        Obj { entries }
    }
    /// Some key appears more than once (only big decoded maps can hold that).
    pub fn has_duplicate_keys(&self) -> bool {
        if self.entries.len() < 2 {
            return false;
        }
        let mut seen = std::collections::HashSet::with_capacity(self.entries.len());
        self.entries.iter().any(|(k, _)| !seen.insert(k.as_str()))
    }
}

impl FromIterator<(JsStr, Value)> for Obj {
    fn from_iter<I: IntoIterator<Item = (JsStr, Value)>>(iter: I) -> Self {
        let mut o = Obj::new();
        for (k, v) in iter {
            o.insert(k, v);
        }
        o
    }
}

#[derive(Clone, Default)]
pub enum Value {
    #[default]
    Undefined,
    Null,
    Bool(bool),
    Num(f64),
    Str(JsStr),
    /// Uint8Array / Buffer.
    Bin(Bytes),
    Arr(Arc<Vec<Value>>),
    Obj(Arc<Obj>),
    /// Other msgpack extension (type, data). Type -1 is a Date.
    Ext(i8, Bytes),
}

impl std::fmt::Debug for Value {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&crate::jsjson::stringify(self).unwrap_or_else(|| "undefined".into()))
    }
}

impl From<&str> for Value {
    fn from(s: &str) -> Self {
        Value::Str(s.into())
    }
}
impl From<String> for Value {
    fn from(s: String) -> Self {
        Value::Str(s.into())
    }
}
impl From<JsStr> for Value {
    fn from(s: JsStr) -> Self {
        Value::Str(s)
    }
}
impl From<f64> for Value {
    fn from(n: f64) -> Self {
        Value::Num(n)
    }
}
impl From<i64> for Value {
    fn from(n: i64) -> Self {
        Value::Num(n as f64)
    }
}
impl From<bool> for Value {
    fn from(b: bool) -> Self {
        Value::Bool(b)
    }
}
impl From<Obj> for Value {
    fn from(o: Obj) -> Self {
        Value::Obj(Arc::new(o))
    }
}
impl From<Vec<Value>> for Value {
    fn from(a: Vec<Value>) -> Self {
        Value::Arr(Arc::new(a))
    }
}

impl Value {
    pub fn new_obj() -> Value {
        Value::Obj(Arc::new(Obj::new()))
    }
    pub fn new_arr() -> Value {
        Value::Arr(Arc::new(Vec::new()))
    }
    pub fn str(s: &str) -> Value {
        Value::Str(s.into())
    }

    // ── type tests (JS `typeof` / Array.isArray) ──
    pub fn is_undefined(&self) -> bool {
        matches!(self, Value::Undefined)
    }
    /// `v === null || v === undefined`
    pub fn is_nullish(&self) -> bool {
        matches!(self, Value::Undefined | Value::Null)
    }
    pub fn is_obj(&self) -> bool {
        matches!(self, Value::Obj(_))
    }
    pub fn is_arr(&self) -> bool {
        matches!(self, Value::Arr(_))
    }
    /// `typeof v === 'object' && v !== null` (arrays, objects, binaries, dates).
    pub fn is_object_like(&self) -> bool {
        matches!(self, Value::Obj(_) | Value::Arr(_) | Value::Bin(_) | Value::Ext(..))
    }
    /// JS truthiness.
    pub fn truthy(&self) -> bool {
        match self {
            Value::Undefined | Value::Null => false,
            Value::Bool(b) => *b,
            Value::Num(n) => *n != 0.0 && !n.is_nan(),
            Value::Str(s) => !s.is_empty(),
            _ => true,
        }
    }

    // ── accessors ──
    pub fn as_obj(&self) -> Option<&Obj> {
        match self {
            Value::Obj(o) => Some(o),
            _ => None,
        }
    }
    pub fn as_arr(&self) -> Option<&Vec<Value>> {
        match self {
            Value::Arr(a) => Some(a),
            _ => None,
        }
    }
    pub fn as_str(&self) -> Option<&str> {
        match self {
            Value::Str(s) => Some(s.as_str()),
            _ => None,
        }
    }
    pub fn as_jsstr(&self) -> Option<&JsStr> {
        match self {
            Value::Str(s) => Some(s),
            _ => None,
        }
    }
    pub fn as_f64(&self) -> Option<f64> {
        match self {
            Value::Num(n) => Some(*n),
            _ => None,
        }
    }
    pub fn as_bool(&self) -> Option<bool> {
        match self {
            Value::Bool(b) => Some(*b),
            _ => None,
        }
    }
    /// `v?.[key]` on objects (Undefined otherwise / when absent).
    pub fn get(&self, key: &str) -> &Value {
        static UNDEF: Value = Value::Undefined;
        match self {
            Value::Obj(o) => o.get(key).unwrap_or(&UNDEF),
            _ => &UNDEF,
        }
    }
    /// `key in obj` for plain objects.
    pub fn has(&self, key: &str) -> bool {
        self.as_obj().map(|o| o.contains_key(key)).unwrap_or(false)
    }
    /// `v?.[i]` on arrays.
    pub fn at(&self, i: usize) -> &Value {
        static UNDEF: Value = Value::Undefined;
        match self {
            Value::Arr(a) => a.get(i).unwrap_or(&UNDEF),
            _ => &UNDEF,
        }
    }
    /// Mutable object (copy-on-write). None if not an object.
    pub fn obj_mut(&mut self) -> Option<&mut Obj> {
        match self {
            Value::Obj(o) => Some(Arc::make_mut(o)),
            _ => None,
        }
    }
    /// Mutable array (copy-on-write). None if not an array.
    pub fn arr_mut(&mut self) -> Option<&mut Vec<Value>> {
        match self {
            Value::Arr(a) => Some(Arc::make_mut(a)),
            _ => None,
        }
    }
    /// Set a key on an object value (no-op on non-objects).
    pub fn set(&mut self, key: &str, v: Value) {
        if let Some(o) = self.obj_mut() {
            o.insert(key, v);
        }
    }
    /// Delete a key from an object value.
    pub fn delete(&mut self, key: &str) -> Option<Value> {
        self.obj_mut().and_then(|o| o.remove(key))
    }
    /// Same allocation (cheap identity test for cached derived data).
    pub fn ptr_eq(&self, other: &Value) -> bool {
        match (self, other) {
            (Value::Obj(a), Value::Obj(b)) => Arc::ptr_eq(a, b),
            (Value::Arr(a), Value::Arr(b)) => Arc::ptr_eq(a, b),
            _ => false,
        }
    }
    /// fast-json-patch `_areEquals` (deep, NaN != NaN, key order ignored).
    pub fn deep_eq(&self, other: &Value) -> bool {
        match (self, other) {
            (Value::Undefined, Value::Undefined) | (Value::Null, Value::Null) => true,
            (Value::Bool(a), Value::Bool(b)) => a == b,
            (Value::Num(a), Value::Num(b)) => a == b,
            (Value::Str(a), Value::Str(b)) => a == b,
            (Value::Bin(a), Value::Bin(b)) => a == b,
            (Value::Ext(t, a), Value::Ext(u, b)) => t == u && a == b,
            (Value::Arr(a), Value::Arr(b)) => Arc::ptr_eq(a, b) || (a.len() == b.len() && a.iter().zip(b.iter()).all(|(x, y)| x.deep_eq(y))),
            (Value::Obj(a), Value::Obj(b)) => {
                Arc::ptr_eq(a, b)
                    || (a.len() == b.len() && a.iter().all(|(k, v)| b.get(k).map(|w| v.deep_eq(w)).unwrap_or(false)))
            }
            _ => false,
        }
    }

    /// JSON-pointer style lookup with already-decoded segments.
    pub fn pointer<'a>(&'a self, segs: &[&str]) -> Option<&'a Value> {
        let mut cur = self;
        for s in segs {
            cur = match cur {
                Value::Obj(o) => o.get(s)?,
                Value::Arr(a) => a.get(s.parse::<usize>().ok()?)?,
                _ => return None,
            };
        }
        Some(cur)
    }

    /// `normalizeJSON` (utils.cjs): undefined → dropped in objects / null in
    /// arrays, non-finite numbers → null, Uint8Array → `{"0":b0,…}`,
    /// Date → ISO string, other extensions → `{}`. Shares unchanged branches.
    pub fn normalized(&self) -> Value {
        match normalize_inner(self) {
            Some(v) => v,
            None => Value::Null,
        }
    }

    /// Already normalized (no Undefined/Bin/Ext/non-finite anywhere)?
    pub fn is_normalized(&self) -> bool {
        match self {
            Value::Undefined | Value::Bin(_) | Value::Ext(..) => false,
            Value::Num(n) => n.is_finite(),
            Value::Arr(a) => a.iter().all(|v| v.is_normalized()),
            Value::Obj(o) => o.values().all(|v| v.is_normalized()),
            _ => true,
        }
    }
}

/// Some(value) or None = "undefined" (dropped).
fn normalize_inner(v: &Value) -> Option<Value> {
    Some(match v {
        Value::Undefined => return None,
        Value::Null | Value::Bool(_) | Value::Str(_) => v.clone(),
        Value::Num(n) => {
            if n.is_finite() {
                v.clone()
            } else {
                Value::Null
            }
        }
        Value::Bin(b) => {
            let mut o = Obj::with_capacity(b.len());
            for (i, x) in b.iter().enumerate() {
                o.entries.push((JsStr::from(i.to_string()), Value::Num(*x as f64)));
            }
            Value::from(o)
        }
        Value::Ext(-1, data) => match crate::risusave::ext_date_ms(data) {
            Some(ms) if ms.is_finite() => Value::from(crate::kv::iso_from_ms(ms as i64)),
            _ => Value::Null,
        },
        Value::Ext(..) => Value::new_obj(),
        Value::Arr(a) => {
            if a.iter().all(|x| x.is_normalized()) {
                return Some(v.clone());
            }
            Value::from(a.iter().map(|x| normalize_inner(x).unwrap_or(Value::Null)).collect::<Vec<_>>())
        }
        Value::Obj(o) => {
            if o.values().all(|x| x.is_normalized()) {
                return Some(v.clone());
            }
            let mut out = Obj::with_capacity(o.len());
            for (k, x) in o.iter() {
                if let Some(n) = normalize_inner(x) {
                    out.entries.push((k.clone(), n));
                }
            }
            Value::from(out)
        }
    })
}

/// Build an object literal: `obj!{"a" => v, ...}`.
#[macro_export]
macro_rules! jsobj {
    ($($k:expr => $v:expr),* $(,)?) => {{
        #[allow(unused_mut)]
        let mut o = $crate::value::Obj::new();
        $( o.insert($k, $crate::value::Value::from($v)); )*
        $crate::value::Value::from(o)
    }};
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn key_order_is_js() {
        let mut o = Obj::new();
        o.insert("b", Value::Null);
        o.insert("10", Value::Null);
        o.insert("a", Value::Null);
        o.insert("2", Value::Null);
        o.insert("01", Value::Null);
        let keys: Vec<&str> = o.keys().map(|k| k.as_str()).collect();
        assert_eq!(keys, vec!["2", "10", "b", "a", "01"]);
    }
    #[test]
    fn cow_shares_branches() {
        let mut a = jsobj! {"x" => jsobj!{"y" => 1.0}, "z" => jsobj!{}};
        let before = a.clone();
        a.obj_mut().unwrap().get_mut("x").unwrap().set("y", Value::Num(2.0));
        assert!(a.get("z").ptr_eq(before.get("z")));
        assert!(!a.get("x").ptr_eq(before.get("x")));
        assert_eq!(before.get("x").get("y").as_f64(), Some(1.0));
    }
    #[test]
    fn normalize() {
        let v = Value::from(vec![Value::Undefined, Value::Num(f64::NAN), Value::Bin(Bytes::from_static(&[7, 8]))]);
        let n = v.normalized();
        assert_eq!(crate::jsjson::stringify(&n).unwrap(), r#"[null,null,{"0":7,"1":8}]"#);
    }
}
