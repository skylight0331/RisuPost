//! RFC 6902 JSON Patch with fast-json-patch 3.1.1 semantics
//! (`applyPatch(doc, patch, validate=true)`, mutate mode, prototype ban).
//! The root is copy-on-write: untouched branches stay shared with the input.

use crate::value::{JsStr, Value};
use std::sync::Arc;

#[derive(Debug, Clone)]
pub struct PatchError {
    pub name: &'static str,
    pub message: String,
    pub index: usize,
}

impl std::fmt::Display for PatchError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}\nname: {}\nindex: {}", self.message, self.name, self.index)
    }
}

fn err(name: &'static str, message: &str, index: usize) -> PatchError {
    PatchError { name, message: message.to_string(), index }
}

pub fn unescape(seg: &str) -> String {
    if seg.contains('~') {
        seg.replace("~1", "/").replace("~0", "~")
    } else {
        seg.to_string()
    }
}

/// fast-json-patch `isInteger`: digits only (empty string counts).
fn is_integer(s: &str) -> bool {
    s.bytes().all(|b| b.is_ascii_digit())
}

fn child<'a>(v: &'a Value, key: &str) -> Option<&'a Value> {
    match v {
        Value::Obj(o) => o.get(key).filter(|x| !x.is_undefined()),
        Value::Arr(a) => {
            if key.is_empty() || !is_integer(key) {
                None
            } else {
                key.parse::<usize>().ok().and_then(|i| a.get(i))
            }
        }
        _ => None,
    }
}

/// getValueByPointer.
pub fn get_pointer<'a>(doc: &'a Value, ptr: &str) -> Option<&'a Value> {
    if ptr.is_empty() {
        return Some(doc);
    }
    let mut cur = doc;
    for seg in ptr.split('/').skip(1) {
        cur = child(cur, &unescape(seg))?;
    }
    Some(cur)
}

#[derive(Clone, Copy, PartialEq)]
enum Op {
    Add,
    Remove,
    Replace,
    Move,
    Copy,
    Test,
    Get,
}

fn parse_op(s: &str) -> Option<Op> {
    Some(match s {
        "add" => Op::Add,
        "remove" => Op::Remove,
        "replace" => Op::Replace,
        "move" => Op::Move,
        "copy" => Op::Copy,
        "test" => Op::Test,
        "_get" => Op::Get,
        _ => return None,
    })
}

/// Outcome of one op: removed value (for move).
struct Outcome {
    removed: Option<Value>,
}

/// Apply `patch` (a JSON array of operations) to `doc`. Returns the new
/// document and the number of results (= operations applied).
pub fn apply_patch(doc: &Value, patch: &[Value]) -> Result<(Value, usize), PatchError> {
    let mut cur = doc.clone();
    for (i, op) in patch.iter().enumerate() {
        cur = apply_operation(cur, op, i)?;
    }
    Ok((cur, patch.len()))
}

fn validate_shape(op: &Value, index: usize) -> Result<(Op, String, Option<String>, Option<Value>), PatchError> {
    let Some(o) = op.as_obj() else {
        return Err(err("OPERATION_NOT_AN_OBJECT", "Operation is not an object", index));
    };
    let Some(kind) = o.get("op").and_then(|v| v.as_str()).and_then(parse_op).filter(|k| *k != Op::Get) else {
        return Err(err("OPERATION_OP_INVALID", "Operation `op` property is not one of operations defined in RFC-6902", index));
    };
    let Some(path) = o.get("path").and_then(|v| v.as_str()) else {
        return Err(err("OPERATION_PATH_INVALID", "Operation `path` attribute must be a string", index));
    };
    if !path.is_empty() && !path.starts_with('/') {
        return Err(err("OPERATION_PATH_INVALID", "Operation `path` property must start with \"/\"", index));
    }
    let from = o.get("from").and_then(|v| v.as_str()).map(str::to_string);
    if matches!(kind, Op::Move | Op::Copy) && from.is_none() {
        return Err(err("OPERATION_FROM_REQUIRED", "Operation `from` property is not present (applicable in `move` and `copy` operations)", index));
    }
    let value = o.get("value").filter(|v| !v.is_undefined()).cloned();
    if matches!(kind, Op::Add | Op::Replace | Op::Test) && value.is_none() {
        return Err(err("OPERATION_VALUE_REQUIRED", "Operation `value` property is not present (applicable in `add`, `replace` and `test` operations)", index));
    }
    Ok((kind, path.to_string(), from, value))
}

fn apply_operation(doc: Value, op: &Value, index: usize) -> Result<Value, PatchError> {
    let (kind, path, from, value) = validate_shape(op, index)?;
    run(doc, kind, &path, from.as_deref(), value, index, true).map(|(d, _)| d)
}

/// Shared core of applyOperation (also used for the internal add/remove of move/copy).
fn run(mut doc: Value, kind: Op, path: &str, from: Option<&str>, value: Option<Value>, index: usize, validate: bool) -> Result<(Value, Outcome), PatchError> {
    if validate && matches!(kind, Op::Move | Op::Copy) {
        if get_pointer(&doc, from.unwrap_or("")).is_none() && !from.unwrap_or("").is_empty() {
            return Err(err("OPERATION_FROM_UNRESOLVABLE", "Cannot perform the operation from a path that does not exist", index));
        }
    }
    if path.is_empty() {
        return Ok(match kind {
            Op::Add | Op::Replace => (value.unwrap(), Outcome { removed: Some(doc) }),
            Op::Move | Op::Copy => {
                let v = get_pointer(&doc, from.unwrap_or("")).cloned().unwrap_or_default();
                (v, Outcome { removed: if kind == Op::Move { Some(doc) } else { None } })
            }
            Op::Test => {
                if !doc.deep_eq(value.as_ref().unwrap()) {
                    return Err(err("TEST_OPERATION_FAILED", "Test operation failed", index));
                }
                (doc, Outcome { removed: None })
            }
            Op::Remove => (Value::Null, Outcome { removed: Some(doc) }),
            Op::Get => (doc, Outcome { removed: None }),
        });
    }
    // move/copy are add (+ remove) on the same document.
    if kind == Op::Move || kind == Op::Copy {
        let f = from.unwrap();
        let moved = get_pointer(&doc, f).cloned().unwrap_or_default();
        let removed_at_path = get_pointer(&doc, path).cloned();
        if kind == Op::Move {
            let (d, o) = run(doc, Op::Remove, f, None, None, index, false)?;
            let original = o.removed.unwrap_or_default();
            let (d, _) = run(d, Op::Add, path, None, Some(original), index, false)?;
            return Ok((d, Outcome { removed: removed_at_path }));
        }
        let (d, _) = run(doc, Op::Add, path, None, Some(moved), index, false)?;
        return Ok((d, Outcome { removed: None }));
    }

    let segs: Vec<String> = path.split('/').skip(1).map(unescape).collect();
    for (t, k) in segs.iter().enumerate() {
        if k == "__proto__" || (k == "prototype" && t > 0 && segs[t - 1] == "constructor") {
            return Err(err("TypeError", "JSON-Patch: modifying `__proto__` or `constructor/prototype` prop is banned for security reasons, if this was on purpose, please set `banPrototypeModifications` flag false and pass it to this function. More info in fast-json-patch README", index));
        }
    }
    // Validation walk (read-only), exactly like the JS loop's existingPathFragment.
    if validate {
        let mut obj = &doc;
        let mut existing: Option<String> = None;
        for (t, key) in segs.iter().enumerate() {
            let last = t == segs.len() - 1;
            let exists = match obj {
                Value::Obj(o) => o.get(key).map(|v| !v.is_undefined()).unwrap_or(false),
                Value::Arr(a) => {
                    (!key.is_empty() && is_integer(key) && (key == "0" || !key.starts_with('0')) && key.parse::<usize>().map(|i| i < a.len()).unwrap_or(false))
                        || key == "length"
                }
                Value::Str(_) => false,
                _ => false,
            };
            if !exists {
                existing = Some(path.split('/').take(t + 1).collect::<Vec<_>>().join("/"));
            } else if last {
                existing = Some(path.to_string());
            }
            if let Some(ex) = &existing {
                check_fragment(kind, path, ex, index)?;
                break;
            }
            if let Value::Arr(_) = obj {
                if key != "-" && !is_integer(key) {
                    return Err(err("OPERATION_PATH_ILLEGAL_ARRAY_INDEX", "Expected an unsigned base-10 integer value, making the new referenced value the array element with the zero-based index", index));
                }
            }
            obj = child(obj, key).unwrap();
            if !last && !obj.is_object_like() {
                return Err(err("OPERATION_PATH_UNRESOLVABLE", "Cannot perform operation at the desired path", index));
            }
        }
    }
    let outcome = mutate(&mut doc, &segs, kind, value, index, validate)?;
    Ok((doc, outcome))
}

fn check_fragment(kind: Op, path: &str, existing: &str, index: usize) -> Result<(), PatchError> {
    match kind {
        Op::Add => {
            let pl = path.split('/').count();
            let el = existing.split('/').count();
            if pl != el + 1 && pl != el {
                return Err(err("OPERATION_PATH_CANNOT_ADD", "Cannot perform an `add` operation at the desired path", index));
            }
        }
        Op::Replace | Op::Remove | Op::Get => {
            if path != existing {
                return Err(err("OPERATION_PATH_UNRESOLVABLE", "Cannot perform the operation at a path that does not exist", index));
            }
        }
        _ => {}
    }
    Ok(())
}

fn mutate(doc: &mut Value, segs: &[String], kind: Op, value: Option<Value>, index: usize, validate: bool) -> Result<Outcome, PatchError> {
    let (key, parents) = segs.split_last().unwrap();
    let mut obj = doc;
    for (t, k) in parents.iter().enumerate() {
        let next = match obj {
            Value::Obj(o) => Arc::make_mut(o).get_mut(k),
            Value::Arr(a) => {
                if !is_integer(k) {
                    None
                } else {
                    k.parse::<usize>().ok().and_then(|i| Arc::make_mut(a).get_mut(i))
                }
            }
            _ => None,
        };
        match next {
            Some(n) if n.is_object_like() => obj = n,
            _ => {
                let _ = t;
                return Err(err("OPERATION_PATH_UNRESOLVABLE", "Cannot perform operation at the desired path", index));
            }
        }
    }
    match obj {
        Value::Arr(a) => {
            let len = a.len();
            let i = if key == "-" {
                len
            } else if is_integer(key) {
                key.parse::<usize>().unwrap_or(usize::MAX)
            } else {
                return Err(err("OPERATION_PATH_ILLEGAL_ARRAY_INDEX", "Expected an unsigned base-10 integer value, making the new referenced value the array element with the zero-based index", index));
            };
            if validate && kind == Op::Add && i > len {
                return Err(err("OPERATION_VALUE_OUT_OF_BOUNDS", "The specified index MUST NOT be greater than the number of elements in the array", index));
            }
            let arr = Arc::make_mut(a);
            Ok(match kind {
                Op::Add => {
                    if i > arr.len() {
                        arr.resize(i, Value::Undefined);
                    }
                    arr.insert(i, value.unwrap());
                    Outcome { removed: None }
                }
                Op::Remove => {
                    if i < arr.len() {
                        Outcome { removed: Some(arr.remove(i)) }
                    } else {
                        Outcome { removed: None }
                    }
                }
                Op::Replace => {
                    if i >= arr.len() {
                        arr.resize(i + 1, Value::Undefined);
                    }
                    let old = std::mem::replace(&mut arr[i], value.unwrap());
                    Outcome { removed: Some(old) }
                }
                Op::Test => {
                    let cur = arr.get(i).cloned().unwrap_or_default();
                    if !cur.deep_eq(value.as_ref().unwrap()) {
                        return Err(err("TEST_OPERATION_FAILED", "Test operation failed", index));
                    }
                    Outcome { removed: None }
                }
                _ => Outcome { removed: None },
            })
        }
        Value::Obj(o) => {
            let o = Arc::make_mut(o);
            Ok(match kind {
                Op::Add | Op::Replace => {
                    let old = o.get(key).cloned();
                    o.insert(JsStr::from(key.as_str()), value.unwrap());
                    Outcome { removed: old }
                }
                Op::Remove => Outcome { removed: o.remove(key) },
                Op::Test => {
                    let cur = o.get(key).cloned().unwrap_or_default();
                    if !cur.deep_eq(value.as_ref().unwrap()) {
                        return Err(err("TEST_OPERATION_FAILED", "Test operation failed", index));
                    }
                    Outcome { removed: None }
                }
                _ => Outcome { removed: None },
            })
        }
        _ => Err(err("TypeError", "Cannot create property on a primitive value", index)),
    }
}

/// Top-level keys touched by `path`/`from` (patch-hash-cache.cjs collectTouchedTopLevelKeys).
pub fn touched_top_level_keys(patch: &[Value]) -> (Vec<String>, bool) {
    let mut keys: Vec<String> = Vec::new();
    let mut root = false;
    for op in patch {
        for field in ["path", "from"] {
            let Some(p) = op.get(field).as_str() else { continue };
            if p.is_empty() || !p.starts_with('/') {
                root = true;
                continue;
            }
            let seg = p[1..].split('/').next().unwrap_or("");
            let k = unescape(seg);
            if !keys.contains(&k) {
                keys.push(k);
            }
        }
    }
    (keys, root)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::jsjson::{parse, stringify};

    fn apply(doc: &str, patch: &str) -> Result<String, PatchError> {
        let d = parse(doc.as_bytes()).unwrap();
        let p = parse(patch.as_bytes()).unwrap();
        apply_patch(&d, p.as_arr().unwrap()).map(|(v, _)| stringify(&v).unwrap())
    }

    #[test]
    fn basic_ops() {
        assert_eq!(apply(r#"{"a":[1,2]}"#, r#"[{"op":"add","path":"/a/-","value":3}]"#).unwrap(), r#"{"a":[1,2,3]}"#);
        assert_eq!(apply(r#"{"a":[1,2]}"#, r#"[{"op":"add","path":"/a/0","value":0}]"#).unwrap(), r#"{"a":[0,1,2]}"#);
        assert_eq!(apply(r#"{"a":[1,2]}"#, r#"[{"op":"remove","path":"/a/0"}]"#).unwrap(), r#"{"a":[2]}"#);
        assert_eq!(apply(r#"{"a":{"b":1}}"#, r#"[{"op":"replace","path":"/a/b","value":2}]"#).unwrap(), r#"{"a":{"b":2}}"#);
        assert_eq!(apply(r#"{"a":{"b":1},"c":{}}"#, r#"[{"op":"move","from":"/a/b","path":"/c/d"}]"#).unwrap(), r#"{"a":{},"c":{"d":1}}"#);
        assert_eq!(apply(r#"{"a":{"b":1}}"#, r#"[{"op":"copy","from":"/a","path":"/x"}]"#).unwrap(), r#"{"a":{"b":1},"x":{"b":1}}"#);
        assert_eq!(apply(r#"{"a":1}"#, r#"[{"op":"replace","path":"","value":{"z":1}}]"#).unwrap(), r#"{"z":1}"#);
        assert_eq!(apply(r#"{"a/b":1,"m~n":2}"#, r#"[{"op":"remove","path":"/a~1b"},{"op":"remove","path":"/m~0n"}]"#).unwrap(), "{}");
    }

    #[test]
    fn validation_errors() {
        assert_eq!(apply(r#"{"a":[1]}"#, r#"[{"op":"add","path":"/a/5","value":1}]"#).unwrap_err().name, "OPERATION_VALUE_OUT_OF_BOUNDS");
        assert_eq!(apply(r#"{"a":1}"#, r#"[{"op":"remove","path":"/b"}]"#).unwrap_err().name, "OPERATION_PATH_UNRESOLVABLE");
        assert_eq!(apply(r#"{"a":1}"#, r#"[{"op":"replace","path":"/x/y","value":1}]"#).unwrap_err().name, "OPERATION_PATH_UNRESOLVABLE");
        assert_eq!(apply(r#"{"a":1}"#, r#"[{"op":"add","path":"/x/y/z","value":1}]"#).unwrap_err().name, "OPERATION_PATH_CANNOT_ADD");
        assert_eq!(apply(r#"{"a":[1]}"#, r#"[{"op":"add","path":"/a/x","value":1}]"#).unwrap_err().name, "OPERATION_PATH_ILLEGAL_ARRAY_INDEX");
        assert_eq!(apply(r#"{"a":1}"#, r#"[{"op":"test","path":"/a","value":2}]"#).unwrap_err().name, "TEST_OPERATION_FAILED");
        assert_eq!(apply(r#"{"a":1}"#, r#"[{"op":"bogus","path":"/a"}]"#).unwrap_err().name, "OPERATION_OP_INVALID");
        assert_eq!(apply(r#"{"a":1}"#, r#"[{"op":"add","path":"/__proto__/x","value":1}]"#).unwrap_err().name, "TypeError");
    }

    #[test]
    fn shares_untouched_branches() {
        let d = parse(br#"{"a":{"x":1},"b":{"y":2}}"#).unwrap();
        let p = parse(br#"[{"op":"replace","path":"/a/x","value":5}]"#).unwrap();
        let (n, _) = apply_patch(&d, p.as_arr().unwrap()).unwrap();
        assert!(n.get("b").ptr_eq(d.get("b")));
        assert_eq!(stringify(&d).unwrap(), r#"{"a":{"x":1},"b":{"y":2}}"#);
    }
}
