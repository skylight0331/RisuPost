//! JSON with JS semantics for [`Value`]: `JSON.stringify` output (number
//! formatting of `Number.prototype.toString`, undefined handling, typed
//! arrays as index objects, Dates as ISO strings) and `JSON.parse`.

use crate::value::{JsStr, Obj, Value};
use serde::de::{self, Deserialize, Deserializer, MapAccess, SeqAccess, Visitor};
use std::fmt;
use std::sync::Arc;

/// JS `Number.prototype.toString()` (also the JSON form of finite numbers).
pub fn number_to_string(n: f64) -> String {
    if n == 0.0 {
        return "0".into(); // -0 prints "0"
    }
    if n.is_nan() {
        return "NaN".into();
    }
    if n.is_infinite() {
        return if n > 0.0 { "Infinity".into() } else { "-Infinity".into() };
    }
    let mut b = ryu_js::Buffer::new();
    b.format(n).to_string()
}

fn write_str(out: &mut Vec<u8>, s: &str) {
    out.push(b'"');
    let bytes = s.as_bytes();
    let mut start = 0;
    for (i, &c) in bytes.iter().enumerate() {
        let esc: Option<&[u8]> = match c {
            b'"' => Some(b"\\\""),
            b'\\' => Some(b"\\\\"),
            b'\n' => Some(b"\\n"),
            b'\r' => Some(b"\\r"),
            b'\t' => Some(b"\\t"),
            0x08 => Some(b"\\b"),
            0x0c => Some(b"\\f"),
            0..=0x1f => None,
            _ => continue,
        };
        out.extend_from_slice(&bytes[start..i]);
        match esc {
            Some(e) => out.extend_from_slice(e),
            None => out.extend_from_slice(format!("\\u{c:04x}").as_bytes()),
        }
        start = i + 1;
    }
    out.extend_from_slice(&bytes[start..]);
    out.push(b'"');
}

/// JS `Number(v)`.
pub fn to_number(v: &Value) -> f64 {
    fn from_str(s: &str) -> f64 {
        let t = s.trim();
        if t.is_empty() {
            return 0.0;
        }
        match t {
            "Infinity" | "+Infinity" => return f64::INFINITY,
            "-Infinity" => return f64::NEG_INFINITY,
            _ => {}
        }
        for (p, r) in [("0x", 16), ("0X", 16), ("0o", 8), ("0O", 8), ("0b", 2), ("0B", 2)] {
            if let Some(d) = t.strip_prefix(p) {
                return u64::from_str_radix(d, r).map(|n| n as f64).unwrap_or(f64::NAN);
            }
        }
        if t.bytes().all(|b| b.is_ascii_digit() || matches!(b, b'.' | b'e' | b'E' | b'+' | b'-')) {
            t.parse().unwrap_or(f64::NAN)
        } else {
            f64::NAN
        }
    }
    match v {
        Value::Undefined => f64::NAN,
        Value::Null => 0.0,
        Value::Bool(b) => *b as u8 as f64,
        Value::Num(n) => *n,
        Value::Str(s) => from_str(s),
        Value::Arr(_) | Value::Bin(_) => from_str(&to_js_string(v)),
        _ => f64::NAN,
    }
}

/// JS `String(v)`.
pub fn to_js_string(v: &Value) -> String {
    match v {
        Value::Undefined => "undefined".into(),
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Num(n) => number_to_string(*n),
        Value::Str(s) => s.to_string(),
        Value::Arr(a) => a.iter().map(|x| if x.is_nullish() { String::new() } else { to_js_string(x) }).collect::<Vec<_>>().join(","),
        Value::Bin(b) => b.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(","),
        Value::Obj(_) | Value::Ext(..) => "[object Object]".into(),
    }
}

/// JSON string literal of `s` (JSON.stringify(s)).
pub fn quote(s: &str) -> String {
    let mut v = Vec::with_capacity(s.len() + 2);
    write_str(&mut v, s);
    String::from_utf8(v).unwrap()
}

/// Appends JSON for `v`. Returns false when `v` is undefined at top level
/// (JSON.stringify returns undefined).
pub fn write(out: &mut Vec<u8>, v: &Value) -> bool {
    match v {
        Value::Undefined => return false,
        Value::Null => out.extend_from_slice(b"null"),
        Value::Bool(b) => out.extend_from_slice(if *b { b"true" } else { b"false" }),
        Value::Num(n) => {
            if n.is_finite() {
                out.extend_from_slice(number_to_string(*n).as_bytes())
            } else {
                out.extend_from_slice(b"null")
            }
        }
        Value::Str(s) => write_str(out, s),
        Value::Bin(b) => {
            out.push(b'{');
            for (i, x) in b.iter().enumerate() {
                if i > 0 {
                    out.push(b',');
                }
                out.extend_from_slice(format!("\"{i}\":{x}").as_bytes());
            }
            out.push(b'}');
        }
        Value::Ext(-1, data) => match crate::risusave::ext_date_ms(data) {
            Some(ms) if ms.is_finite() => write_str(out, &crate::kv::iso_from_ms(ms as i64)),
            _ => out.extend_from_slice(b"null"),
        },
        Value::Ext(..) => out.extend_from_slice(b"{}"),
        Value::Arr(a) => {
            out.push(b'[');
            for (i, x) in a.iter().enumerate() {
                if i > 0 {
                    out.push(b',');
                }
                if !write(out, x) {
                    out.extend_from_slice(b"null");
                }
            }
            out.push(b']');
        }
        Value::Obj(o) => {
            out.push(b'{');
            let mut first = true;
            for (k, x) in o.iter() {
                if x.is_undefined() {
                    continue;
                }
                if !first {
                    out.push(b',');
                }
                first = false;
                write_str(out, k);
                out.push(b':');
                write(out, x);
            }
            out.push(b'}');
        }
    }
    true
}

/// `JSON.stringify(v)`; None when the result is `undefined`.
pub fn stringify(v: &Value) -> Option<String> {
    let mut out = Vec::new();
    write(&mut out, v).then(|| String::from_utf8(out).unwrap())
}

/// JSON bytes (undefined → `null`).
pub fn to_vec(v: &Value) -> Vec<u8> {
    let mut out = Vec::new();
    if !write(&mut out, v) {
        out.extend_from_slice(b"null");
    }
    out
}

/// `JSON.parse(text)`.
pub fn parse(text: &[u8]) -> Result<Value, String> {
    let mut de = serde_json::Deserializer::from_slice(text);
    let v = Value::deserialize(&mut de).map_err(|e| e.to_string())?;
    de.end().map_err(|e| e.to_string())?;
    Ok(v)
}

struct ValueVisitor;

impl<'de> Visitor<'de> for ValueVisitor {
    type Value = Value;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("any JSON value")
    }
    fn visit_bool<E>(self, v: bool) -> Result<Value, E> {
        Ok(Value::Bool(v))
    }
    fn visit_i64<E>(self, v: i64) -> Result<Value, E> {
        Ok(Value::Num(v as f64))
    }
    fn visit_u64<E>(self, v: u64) -> Result<Value, E> {
        Ok(Value::Num(v as f64))
    }
    fn visit_f64<E>(self, v: f64) -> Result<Value, E> {
        Ok(Value::Num(v))
    }
    fn visit_str<E: de::Error>(self, v: &str) -> Result<Value, E> {
        Ok(Value::Str(JsStr::from(v)))
    }
    fn visit_string<E: de::Error>(self, v: String) -> Result<Value, E> {
        Ok(Value::Str(JsStr::from(v)))
    }
    fn visit_unit<E>(self) -> Result<Value, E> {
        Ok(Value::Null)
    }
    fn visit_none<E>(self) -> Result<Value, E> {
        Ok(Value::Null)
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<Value, A::Error> {
        let mut v = Vec::with_capacity(seq.size_hint().unwrap_or(0));
        while let Some(x) = seq.next_element::<Value>()? {
            v.push(x);
        }
        Ok(Value::Arr(Arc::new(v)))
    }
    fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Value, A::Error> {
        let mut o = Obj::new();
        while let Some(k) = map.next_key::<String>()? {
            let v: Value = map.next_value()?;
            if o.len() < 64 {
                o.insert(k, v);
            } else {
                o.push_new(JsStr::from(k), v);
            }
        }
        Ok(Value::from(o))
    }
}

impl<'de> Deserialize<'de> for Value {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Value, D::Error> {
        d.deserialize_any(ValueVisitor)
    }
}

/// serde_json value → Value (request bodies parsed by `body.rs`).
pub fn from_serde(v: &serde_json::Value) -> Value {
    match v {
        serde_json::Value::Null => Value::Null,
        serde_json::Value::Bool(b) => Value::Bool(*b),
        serde_json::Value::Number(n) => Value::Num(n.as_f64().unwrap_or(f64::NAN)),
        serde_json::Value::String(s) => Value::str(s),
        serde_json::Value::Array(a) => Value::from(a.iter().map(from_serde).collect::<Vec<_>>()),
        serde_json::Value::Object(m) => {
            let mut o = Obj::with_capacity(m.len());
            for (k, x) in m {
                o.insert(k.as_str(), from_serde(x));
            }
            Value::from(o)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn js_numbers() {
        for (n, s) in [(1.0, "1"), (-0.0, "0"), (0.1, "0.1"), (1e21, "1e+21"), (1.5e-7, "1.5e-7"), (123456789012.0, "123456789012"), (2f64.powi(53), "9007199254740992")] {
            assert_eq!(number_to_string(n), s);
        }
    }
    #[test]
    fn roundtrip() {
        let t = br#"{"b":1,"a":[1.5,"x\u0001\n",null,true],"2":{},"1":-3e-9}"#;
        let v = parse(t).unwrap();
        assert_eq!(stringify(&v).unwrap(), r#"{"1":-3e-9,"2":{},"b":1,"a":[1.5,"x\u0001\n",null,true]}"#);
    }
}
