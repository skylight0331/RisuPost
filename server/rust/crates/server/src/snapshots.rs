//! DB snapshots (`database/dbbackup-<n>.bin` + plugin-storage map) —
//! server.cjs createBackupAndRotate / trimSnapshotsToLimits / deleteSnapshot.
//! Routes (/api/db/snapshots*) belong to the 백업·스냅샷 묶음; this module is
//! the shared core the persist path needs.

use crate::doc_store::DocStore;
use crate::lock::LockExt;
use crate::kv::{raw, Kv, KvResult};
use crate::plugin_storage;

pub const PREFIX: &str = "database/dbbackup-";
pub const LIMIT_COUNT_KEY: &str = "config/snapshot-max-count";
pub const LIMIT_BYTES_KEY: &str = "config/snapshot-max-bytes";
pub const DEFAULT_COUNT: i64 = 20;
pub const DEFAULT_BYTES: i64 = 500 * 1024 * 1024;
pub const MIN_COUNT: i64 = 1;
pub const MAX_COUNT: i64 = 100;
pub const MIN_BYTES: i64 = 10 * 1024 * 1024;
pub const MAX_BYTES: i64 = 50 * 1024 * 1024 * 1024;

/// `^database/dbbackup-(\d+)\.bin$` → id digits.
pub fn snapshot_id(key: &str) -> Option<&str> {
    let d = key.strip_prefix(PREFIX)?.strip_suffix(".bin")?;
    (!d.is_empty() && d.bytes().all(|b| b.is_ascii_digit())).then_some(d)
}

fn read_int(kv: &Kv, key: &str, fallback: i64, min: i64, max: i64) -> i64 {
    match kv.get(key) {
        Ok(Some(v)) => {
            let t = String::from_utf8_lossy(&v).trim().to_string();
            // parseInt: leading digits (with sign)
            let num: String = t.chars().enumerate().take_while(|(i, c)| c.is_ascii_digit() || (*i == 0 && (*c == '-' || *c == '+'))).map(|(_, c)| c).collect();
            match num.parse::<i64>() {
                Ok(n) => n.clamp(min, max),
                Err(_) => fallback,
            }
        }
        _ => fallback,
    }
}

pub fn limits(kv: &Kv) -> (i64, i64) {
    (read_int(kv, LIMIT_COUNT_KEY, DEFAULT_COUNT, MIN_COUNT, MAX_COUNT), read_int(kv, LIMIT_BYTES_KEY, DEFAULT_BYTES, MIN_BYTES, MAX_BYTES))
}

pub fn list_keys(kv: &Kv) -> KvResult<Vec<String>> {
    Ok(kv.list(Some(PREFIX))?.into_iter().filter(|k| snapshot_id(k).is_some()).collect())
}

pub fn delete_snapshot(kv: &Kv, key: &str) -> KvResult<()> {
    let Some(id) = snapshot_id(key) else { return Ok(()) };
    let id = id.to_string();
    kv.tx(|c| {
        raw::del(c, key)?;
        plugin_storage::drop_snapshot(c, &id)
    })
}

/// trimSnapshotsToLimits (never deletes the newest or `protect`).
pub fn trim(doc: &dyn DocStore, protect: Option<&str>) -> KvResult<(usize, usize)> {
    let kv = doc.kv();
    let (max_count, max_bytes) = limits(kv);
    let sizes = kv.tx(|c| plugin_storage::snapshot_sizes(c))?;
    let mut entries: Vec<(String, i64, i64)> = Vec::new();
    for key in list_keys(kv)? {
        let id = snapshot_id(&key).unwrap().to_string();
        let plugin = match sizes.get(&id) {
            Some((b, _)) => *b,
            None => kv.tx(|c| plugin_storage::legacy_snapshot_bytes(c, &id))?,
        };
        let size = doc.snapshot_cost(&key)? + plugin;
        let ts = id.parse::<i64>().unwrap_or(0);
        entries.push((key, size, ts));
    }
    entries.sort_by(|a, b| b.2.cmp(&a.2));
    let mut running = 0i64;
    let mut del = Vec::new();
    for (i, (key, size, _)) in entries.iter().enumerate() {
        if Some(key.as_str()) == protect {
            continue;
        }
        if i == 0 || ((i as i64) < max_count && running + size <= max_bytes) {
            running += size;
        } else {
            del.push(key.clone());
        }
    }
    for k in &del {
        delete_snapshot(kv, k)?;
    }
    if !del.is_empty() {
        // Row store: content only the deleted snapshots held.
        doc.gc()?;
    }
    Ok((entries.len() - del.len(), del.len()))
}

/// Snapshot a restore is reading from (`restoringSnapshotKey`): the flush
/// before a restore may rotate, and must not trim this one.
pub static RESTORING: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

/// createBackupAndRotate. `last` is the cooldown clock (ms) kept by the caller.
pub fn create_backup_and_rotate(doc: &dyn DocStore, last: &mut Option<i64>, interval_ms: u64, force: bool) -> KvResult<()> {
    let kv = doc.kv();
    let now = crate::auth::now_ms();
    if !force {
        if let Some(l) = *last {
            if (now - l) < interval_ms as i64 {
                return Ok(());
            }
        }
    }
    // 0.8.6: on a folder in 0.9.0+'s format a database.bin can only be one a
    // 0.8.5 screen wrote over the real data: never rotate the old snapshots out for it.
    if !doc.exists()? || crate::storage_format::is_locked(kv) {
        *last = Some(now);
        return Ok(());
    }
    // (now / 100).toFixed() rounds half away from zero.
    let id = ((now as f64) / 100.0).round() as i64;
    let key = format!("{PREFIX}{id}.bin");
    let id_s = id.to_string();
    kv.tx(|c| {
        doc.snapshot_to_in(c, &key)?;
        plugin_storage::snapshot_to(c, &id_s)
    })?;
    *last = Some(now);
    let protect = RESTORING.lock_or_recover().clone();
    trim(doc, protect.as_deref())?;
    Ok(())
}
