//! 0.8.6 guard: a data folder written by RisuPost 0.9.0 or later in its new
//! storage format (rows instead of the one `database/database.bin` document)
//! is never opened as an empty database.
//!
//! Without this guard a 0.8.x server finds no `database/database.bin` in such
//! a folder and serves an empty database: a paired device then reads that as
//! "everything was deleted here" and deletes it too (measured on 0.8.5 —
//! `conformance/guard-e2e.mjs`), and the screen writes a fresh empty database.
//!
//! Contract with 0.9.0 (`.claude/release-check/0.9.0-storage-design.md`,
//! "0.8.6 가드와의 계약"):
//! - marker: kv row `doc/meta` (in the `kv` table, never chunked), a small
//!   UTF-8 JSON object `{"format": <int ≥ 2>, "state": "migrating" | "active", ...}`;
//! - no `doc/meta` row → the old format, nothing changes here (0.8.5 behaviour);
//! - `state: "migrating"` **and** `database/database.bin` present → 0.9 stopped
//!   in the middle of moving; the old document is still the data → normal;
//! - anything else (`active`, any other or missing state, a value that is not
//!   JSON, `migrating` without `database.bin`) → the folder is locked: every
//!   read and write of the database, sync, snapshots and maintenance are
//!   refused with [`ERROR_CODE`]; nothing is deleted.
//!
//! The answer is fixed when the server starts ([`crate::db::DbCtx::new`]):
//! 0.8.x never writes or removes `doc/meta` itself.

use crate::express::{self, Resp};
use crate::kv::{Kv, KvResult, DB_BLOB_KEY};

/// The marker row 0.9.0+ keeps while its row format is in use.
pub const DOC_META_KEY: &str = "doc/meta";
/// Error code every refusal carries (HTTP 409); the screen shows its own notice for it.
pub const ERROR_CODE: &str = "NEW_STORAGE_FORMAT";
pub const MESSAGE: &str = "This data was moved to a newer storage format by RisuPost 0.9.0 or later. This version cannot open it; update the app. Nothing was deleted.";

/// What the marker says about the folder (fields as read; unknown → None).
#[derive(Debug, Clone, PartialEq)]
pub struct Lock {
    pub format: Option<f64>,
    pub state: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Folder {
    /// No marker: the format this version reads.
    Legacy,
    /// 0.9 was moving the data and stopped; `database.bin` is still the data.
    Migrating,
    /// The data lives in the new format: open nothing.
    NewFormat(Lock),
}

impl Folder {
    pub fn lock(self) -> Option<Lock> {
        match self {
            Folder::NewFormat(l) => Some(l),
            _ => None,
        }
    }
}

/// Reads the marker (two point lookups).
pub fn inspect(kv: &Kv) -> KvResult<Folder> {
    let Some(meta) = kv.get(DOC_META_KEY)? else { return Ok(Folder::Legacy) };
    let parsed = serde_json::from_slice::<serde_json::Value>(&meta).ok();
    let format = parsed.as_ref().and_then(|v| v.get("format")).and_then(|f| f.as_f64());
    let state = parsed.as_ref().and_then(|v| v.get("state")).and_then(|s| s.as_str()).map(str::to_string);
    if state.as_deref() == Some("migrating") && kv.size(DB_BLOB_KEY)?.is_some() {
        return Ok(Folder::Migrating);
    }
    Ok(Folder::NewFormat(Lock { format, state }))
}

/// For code that only has the kv (snapshot rotation): true when locked.
/// A failed read counts as locked — that code then does nothing.
pub fn is_locked(kv: &Kv) -> bool {
    !matches!(inspect(kv), Ok(Folder::Legacy | Folder::Migrating))
}

/// The refusal every guarded route answers with.
pub fn refusal(lock: &Lock) -> Resp {
    express::json(
        409,
        &serde_json::json!({
            "error": MESSAGE,
            "code": ERROR_CODE,
            "format": lock.format,
            "state": lock.state,
        }),
    )
}

/// Routes refused on a locked folder (`/api/sync/*` is guarded inside the
/// sync module, which also serves the LAN listener). `key` = the decoded
/// `file-path` header of `/api/read`, when present.
pub fn refuses(method: &axum::http::Method, path: &str, key: Option<&str>) -> bool {
    const ALWAYS: [&str; 13] = [
        "/api/chat-content/",
        "/api/plugin-storage/",
        "/api/asset-manifests/",
        "/api/characters/",
        "/api/backup/",
        "/api/migrate/",
        "/api/maintenance/",
        "/api/containers/",
        "/api/search/",
        "/api/inlays/",
        "/api/chat-stats",
        "/api/risu-account/",
        "/api/db/",
    ];
    match path {
        // Reads of other keys (assets, settings rows) stay: they change nothing.
        "/api/read" => key.map(|k| k.starts_with("database/") || k.starts_with("doc/")).unwrap_or(false),
        "/api/write" | "/api/remove" | "/api/patch" | "/api/assets/bulk-write" => true,
        // Nothing can be pending (the database never loads): a no-op the
        // Android shell calls before installing an update.
        "/api/db/flush" => false,
        // The boot screen asks whether an account import is running.
        "/api/risu-account/status" | "/api/risu-account/config" => method != axum::http::Method::GET,
        _ => ALWAYS.iter().any(|p| path.starts_with(p) || path == p.trim_end_matches('/')),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kv() -> Kv {
        Kv::open_in_memory(16 * 1024 * 1024).unwrap()
    }

    #[test]
    fn no_marker_is_the_old_format() {
        let kv = kv();
        assert_eq!(inspect(&kv).unwrap(), Folder::Legacy);
        kv.set(DB_BLOB_KEY, b"x").unwrap();
        assert_eq!(inspect(&kv).unwrap(), Folder::Legacy);
        assert!(!is_locked(&kv));
    }

    #[test]
    fn active_marker_locks_with_or_without_the_old_document() {
        let kv = kv();
        kv.set(DOC_META_KEY, br#"{"format":2,"state":"active","rev":3}"#).unwrap();
        assert_eq!(inspect(&kv).unwrap(), Folder::NewFormat(Lock { format: Some(2.0), state: Some("active".into()) }));
        // A database.bin next to an active marker is one a 0.8.5 screen wrote: still locked.
        kv.set(DB_BLOB_KEY, b"x").unwrap();
        assert!(is_locked(&kv));
    }

    #[test]
    fn migrating_is_normal_only_while_the_old_document_is_there() {
        let kv = kv();
        kv.set(DOC_META_KEY, br#"{"format":2,"state":"migrating"}"#).unwrap();
        assert!(is_locked(&kv), "migrating without database.bin: locked");
        kv.set(DB_BLOB_KEY, b"x").unwrap();
        assert_eq!(inspect(&kv).unwrap(), Folder::Migrating);
        assert!(!is_locked(&kv));
    }

    #[test]
    fn unreadable_or_unknown_markers_lock() {
        let kv = kv();
        kv.set(DB_BLOB_KEY, b"x").unwrap();
        for v in [&b""[..], b"not json", b"[]", br#"{"format":3}"#, br#"{"format":2,"state":"reverting"}"#, br#"{"state":"MIGRATING"}"#] {
            kv.set(DOC_META_KEY, v).unwrap();
            assert!(is_locked(&kv), "{}", String::from_utf8_lossy(v));
        }
    }

    #[test]
    fn route_table() {
        use axum::http::Method;
        let g = Method::GET;
        let p = Method::POST;
        assert!(refuses(&g, "/api/read", Some(DB_BLOB_KEY)));
        assert!(refuses(&g, "/api/read", Some("database/dbbackup-1.bin")));
        assert!(refuses(&g, "/api/read", Some("doc/meta")));
        assert!(!refuses(&g, "/api/read", Some("assets/a.png")));
        assert!(refuses(&p, "/api/write", Some("assets/a.png")));
        assert!(refuses(&g, "/api/remove", None));
        assert!(refuses(&p, "/api/patch", None));
        assert!(refuses(&g, "/api/chat-content/a/0", None));
        assert!(refuses(&g, "/api/chat-stats", None));
        assert!(refuses(&g, "/api/backup/export", None));
        assert!(refuses(&p, "/api/db/snapshots/restore", None));
        assert!(refuses(&g, "/api/db/stats", None));
        assert!(!refuses(&p, "/api/db/flush", None));
        assert!(!refuses(&g, "/api/risu-account/status", None));
        assert!(refuses(&p, "/api/risu-account/apply", None));
        assert!(!refuses(&g, "/api/asset/abcd", None));
        assert!(!refuses(&g, "/api/list", None));
        assert!(!refuses(&p, "/api/login", None));
        assert!(!refuses(&p, "/api/app/update/check", None));
        assert!(!refuses(&g, "/api/sync/status", None));
    }
}
