//! JS coercions the proxy / model-jobs / logs routes apply to request JSON
//! (`String(x)`, `Number(x)`, truthiness, UTF-16 `slice`), plus the `qs`-style
//! query reading those routes need. Owned by 묶음 G/H.

use serde_json::Value;

/// `String(v)` for a JSON value (`undefined` is the caller's business).
pub fn js_string(v: &Value) -> String {
    match v {
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => crate::jsjson::number_to_string(n.as_f64().unwrap_or(f64::NAN)),
        Value::String(s) => s.clone(),
        // Array.prototype.toString: join(","), null/undefined elements empty.
        Value::Array(a) => a
            .iter()
            .map(|x| if x.is_null() { String::new() } else { js_string(x) })
            .collect::<Vec<_>>()
            .join(","),
        Value::Object(_) => "[object Object]".into(),
    }
}

/// JS truthiness.
pub fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().map(|f| f != 0.0 && !f.is_nan()).unwrap_or(false),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

const JS_WS: &[char] = &[
    '\u{9}', '\u{a}', '\u{b}', '\u{c}', '\u{d}', ' ', '\u{a0}', '\u{1680}', '\u{2000}', '\u{2001}', '\u{2002}', '\u{2003}',
    '\u{2004}', '\u{2005}', '\u{2006}', '\u{2007}', '\u{2008}', '\u{2009}', '\u{200a}', '\u{2028}', '\u{2029}', '\u{202f}',
    '\u{205f}', '\u{3000}', '\u{feff}',
];

/// `Number(str)` (StringToNumber).
pub fn number_from_str(s: &str) -> f64 {
    let t = s.trim_matches(JS_WS);
    if t.is_empty() {
        return 0.0;
    }
    match t {
        "Infinity" | "+Infinity" => return f64::INFINITY,
        "-Infinity" => return f64::NEG_INFINITY,
        _ => {}
    }
    let radix = |p: &str, r: u32| -> f64 {
        if p.is_empty() || !p.chars().all(|c| c.is_digit(r)) {
            return f64::NAN;
        }
        p.chars().fold(0f64, |acc, c| acc * r as f64 + c.to_digit(r).unwrap() as f64)
    };
    let lower = t.to_ascii_lowercase();
    if let Some(p) = lower.strip_prefix("0x") {
        return radix(p, 16);
    }
    if let Some(p) = lower.strip_prefix("0o") {
        return radix(p, 8);
    }
    if let Some(p) = lower.strip_prefix("0b") {
        return radix(p, 2);
    }
    // StrDecimalLiteral: digits, one dot, optional exponent. Rust's parser
    // also takes "inf"/"nan" — refuse anything with letters other than e/E.
    let ok = t.chars().all(|c| c.is_ascii_digit() || matches!(c, '.' | 'e' | 'E' | '+' | '-'));
    if !ok {
        return f64::NAN;
    }
    t.parse::<f64>().unwrap_or(f64::NAN)
}

/// `Number(v)` for a JSON value; `None` input is `undefined` (NaN).
pub fn to_number(v: Option<&Value>) -> f64 {
    match v {
        None => f64::NAN,
        Some(Value::Null) => 0.0,
        Some(Value::Bool(b)) => {
            if *b {
                1.0
            } else {
                0.0
            }
        }
        Some(Value::Number(n)) => n.as_f64().unwrap_or(f64::NAN),
        Some(Value::String(s)) => number_from_str(s),
        Some(v @ Value::Array(_)) => number_from_str(&js_string(v)),
        Some(Value::Object(_)) => f64::NAN,
    }
}

/// `Number.isFinite(v)` → the number.
pub fn finite_number(v: Option<&Value>) -> Option<f64> {
    match v {
        Some(Value::Number(n)) => n.as_f64().filter(|f| f.is_finite()),
        _ => None,
    }
}

/// `Math.round`.
pub fn js_round(x: f64) -> f64 {
    if !x.is_finite() || x == 0.0 {
        return x;
    }
    let r = (x + 0.5).floor();
    // Math.round(-0.4) is -0; integers stay as they are (x+0.5 may round up for 2^52+).
    if x.fract() == 0.0 {
        x
    } else {
        r
    }
}

/// `s.slice(0, n)` counted in UTF-16 code units. A surrogate pair cut in half
/// leaves a lone surrogate, which SQLite/better-sqlite3 stores as U+FFFD.
pub fn slice_utf16(s: &str, n: usize) -> String {
    let mut units = 0usize;
    let mut out = String::new();
    for c in s.chars() {
        let w = c.len_utf16();
        if units + w > n {
            if units < n {
                out.push('\u{FFFD}');
            }
            return out;
        }
        units += w;
        out.push(c);
    }
    out
}

/// `Buffer.from(s).subarray(0, max).toString('utf8')`.
pub fn truncate_bytes_lossy(s: &str, max: usize) -> String {
    let b = &s.as_bytes()[..max.min(s.len())];
    String::from_utf8_lossy(b).into_owned()
}

/// Express `req.query` (qs) reduced to what these routes read: a repeated
/// key becomes an array, otherwise a string. `+` is a space.
#[derive(Debug, Default)]
pub struct Query(pub Vec<(String, Vec<String>)>);

impl Query {
    pub fn parse(q: Option<&str>) -> Query {
        let mut out: Vec<(String, Vec<String>)> = Vec::new();
        if let Some(q) = q {
            for (k, v) in url::form_urlencoded::parse(q.as_bytes()) {
                let k = k.into_owned();
                match out.iter_mut().find(|(kk, _)| *kk == k) {
                    Some((_, vs)) => vs.push(v.into_owned()),
                    None => out.push((k, vec![v.into_owned()])),
                }
            }
        }
        Query(out)
    }

    fn get_all(&self, k: &str) -> Option<&Vec<String>> {
        self.0.iter().find(|(kk, _)| kk == k).map(|(_, v)| v)
    }

    /// `typeof req.query[k] === 'string' ? req.query[k] : undefined`
    pub fn str(&self, k: &str) -> Option<&str> {
        match self.get_all(k) {
            Some(v) if v.len() == 1 => Some(v[0].as_str()),
            _ => None,
        }
    }

    /// Truthiness of `req.query[k]` (arrays are truthy).
    pub fn truthy(&self, k: &str) -> bool {
        match self.get_all(k) {
            Some(v) if v.len() == 1 => !v[0].is_empty(),
            Some(_) => true,
            None => false,
        }
    }

    /// `v ? Number(v) : undefined` (request-logs `parseNum`, /api/logs).
    pub fn num(&self, k: &str) -> Option<f64> {
        match self.get_all(k) {
            Some(v) if v.len() == 1 => {
                if v[0].is_empty() {
                    None
                } else {
                    Some(number_from_str(&v[0]))
                }
            }
            Some(v) => Some(number_from_str(&v.join(","))),
            None => None,
        }
    }

    /// parseCsv: string → split(',').filter(Boolean), else undefined.
    pub fn csv(&self, k: &str) -> Option<Vec<String>> {
        let s = self.str(k)?;
        if s.is_empty() {
            return None;
        }
        Some(s.split(',').filter(|x| !x.is_empty()).map(str::to_string).collect())
    }
}

/// A JS number bound through better-sqlite3: integral values in i64 range as
/// INTEGER, NaN as NULL, the rest as REAL.
pub fn sql_num(x: f64) -> rusqlite::types::Value {
    use rusqlite::types::Value as V;
    if x.is_nan() {
        V::Null
    } else if x.fract() == 0.0 && x.abs() < 9.2e18 {
        V::Integer(x as i64)
    } else {
        V::Real(x)
    }
}

/// A SQLite cell as the JS value better-sqlite3 returns.
pub fn cell_json(v: rusqlite::types::ValueRef<'_>) -> Value {
    use rusqlite::types::ValueRef as R;
    match v {
        R::Null => Value::Null,
        R::Integer(i) => Value::from(i),
        // JS prints integral doubles without ".0".
        R::Real(f) if f.fract() == 0.0 && f.abs() < 9.0e15 => Value::from(f as i64),
        R::Real(f) => serde_json::Number::from_f64(f).map(Value::Number).unwrap_or(Value::Null),
        R::Text(t) => Value::String(String::from_utf8_lossy(t).into_owned()),
        R::Blob(b) => Value::String(String::from_utf8_lossy(b).into_owned()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn coercions() {
        assert_eq!(js_string(&json!([1, null, [2, 3], "a"])), "1,,2,3,a");
        assert_eq!(js_string(&json!({"a": 1})), "[object Object]");
        assert_eq!(js_string(&json!(1.5)), "1.5");
        assert_eq!(number_from_str(" 12 "), 12.0);
        assert_eq!(number_from_str("0x10"), 16.0);
        assert!(number_from_str("inf").is_nan());
        assert!(number_from_str("12abc").is_nan());
        assert_eq!(number_from_str(""), 0.0);
        assert_eq!(js_round(2.5), 3.0);
        assert_eq!(js_round(-2.5), -2.0);
        assert_eq!(slice_utf16("a😀b", 2), "a\u{FFFD}");
        assert_eq!(slice_utf16("a😀b", 3), "a😀");
        assert!(truthy(Some(&json!([]))));
        assert!(!truthy(Some(&json!(""))));
    }

    #[test]
    fn query() {
        let q = Query::parse(Some("a=1&b=x+y&a=2&c=&d=%ZZ"));
        assert_eq!(q.str("a"), None);
        assert!(q.truthy("a"));
        assert_eq!(q.str("b"), Some("x y"));
        assert_eq!(q.num("c"), None);
        assert!(!q.truthy("c"));
        assert_eq!(q.str("d"), Some("%ZZ"));
    }
}

/// `Number(v)` for a [`crate::value::Value`].
pub fn js_number(v: &crate::value::Value) -> f64 {
    use crate::value::Value as V;
    match v {
        V::Undefined => f64::NAN,
        V::Null => 0.0,
        V::Bool(b) => *b as u8 as f64,
        V::Num(n) => *n,
        V::Str(s) => number_from_str(s.as_str()),
        V::Arr(_) => number_from_str(&crate::jsjson::to_js_string(v)),
        _ => f64::NAN,
    }
}
