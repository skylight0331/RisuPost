//! Port of `server/node/sync/blobs.cjs`: files the database refers to but
//! does not contain — assets (kv rows `assets/*`) and inlay files
//! (`save/inlays/*`). Syncing them is a union: each side fetches what it
//! lacks, including repairs of empty targets. Nonempty files are never
//! replaced or deleted. The local side reads kv and
//! the inlay folder directly, like Node (no dependency on the inlay routes).
//!
//! Over Node: the next batch is read while the previous one is being
//! written (one request in flight each way), and listing only reads sizes.

use super::session::SyncError;
use crate::kv::Kv;
use crate::value::{Obj, Value};
use bytes::Bytes;
use std::future::Future;
use std::path::PathBuf;
use std::sync::Arc;

pub const ASSET_PREFIX: &str = "assets/";
/// 8 MiB / 64 items per batch keeps mobile RAM spikes small, SQLite locks brief,
/// progress bars smooth, and Wi-Fi/Tailscale transfers well within HTTP timeouts.
pub const MAX_BATCH_BYTES: u64 = 8 * 1024 * 1024;
pub const MAX_BATCH_ITEMS: usize = 64;

/// Safe raw inlay file name in `save/inlays/` (matching `InlayStore::is_raw_name`).
pub fn is_inlay_name(name: &str) -> bool {
    crate::inlays::InlayStore::is_raw_name(name)
}

pub fn is_asset_key(key: &str) -> bool {
    crate::assets::is_sync_key(key)
}

#[derive(Default, Clone, Debug)]
pub struct Listing {
    /// Advertised by receivers that can atomically repair zero-length files.
    pub repairs_empty: bool,
    pub assets: Vec<(String, u64)>,
    pub inlays: Vec<(String, u64)>,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Assets,
    Inlays,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Assets => "assets",
            Kind::Inlays => "inlays",
        }
    }
}

impl Listing {
    fn of(&self, k: Kind) -> &Vec<(String, u64)> {
        match k {
            Kind::Assets => &self.assets,
            Kind::Inlays => &self.inlays,
        }
    }
    pub fn to_value(&self) -> Value {
        let pairs = |l: &Vec<(String, u64)>| Value::from(l.iter().map(|(n, s)| Value::from(vec![Value::from(n.as_str()), Value::Num(*s as f64)])).collect::<Vec<_>>());
        let mut o = Obj::new();
        if self.repairs_empty { o.insert("repairsEmpty", Value::Bool(true)); }
        o.insert("assets", pairs(&self.assets));
        o.insert("inlays", pairs(&self.inlays));
        Value::from(o)
    }
    pub fn from_value(v: &Value) -> Listing {
        let pairs = |l: &Value| -> Vec<(String, u64)> {
            l.as_arr()
                .map(|a| a.iter().filter_map(|p| Some((p.at(0).as_str()?.to_string(), p.at(1).as_f64().filter(|n| *n >= 0.0).unwrap_or(0.0) as u64))).collect())
                .unwrap_or_default()
        };
        Listing { repairs_empty: v.get("repairsEmpty").as_bool() == Some(true), assets: pairs(v.get("assets")), inlays: pairs(v.get("inlays")) }
    }
}

/// `{assets: {key: bytes}, inlays: {name: bytes}}` (one kind per batch).
pub type Payload = Vec<(String, Bytes)>;

pub fn payload_to_value(kind: Kind, items: &Payload) -> Value {
    let mut inner = Obj::new();
    for (k, b) in items {
        inner.insert(k.as_str(), Value::Bin(b.clone()));
    }
    let mut o = Obj::new();
    o.insert("assets", if kind == Kind::Assets { Value::from(inner.clone()) } else { Value::new_obj() });
    o.insert("inlays", if kind == Kind::Inlays { Value::from(inner) } else { Value::new_obj() });
    Value::from(o)
}

/// `Buffer.from(value)` of what arrived: a binary, or (from JSON-ish senders) an index object / array.
pub fn bytes_of(v: &Value) -> Option<Bytes> {
    match v {
        Value::Bin(b) => Some(b.clone()),
        Value::Str(s) => Some(Bytes::copy_from_slice(s.as_bytes())),
        Value::Arr(a) => Some(Bytes::from(a.iter().map(|x| x.as_f64().unwrap_or(0.0) as i64 as u8).collect::<Vec<u8>>())),
        _ => None,
    }
}

pub trait BlobSide: Sync {
    fn list(&self) -> impl Future<Output = Result<Listing, SyncError>> + Send;
    fn read(&self, kind: Kind, names: Vec<String>) -> impl Future<Output = Result<Payload, SyncError>> + Send;
    fn write(&self, kind: Kind, items: Payload) -> impl Future<Output = Result<u64, SyncError>> + Send;
}

/// This device's files, through the shared asset / inlay APIs (`assets.rs`,
/// `inlays.rs`, 0절: same name rules and partial-file rename as Node).
#[derive(Clone)]
pub struct LocalBlobs {
    pub kv: Arc<Kv>,
    /// The data folder's `save/` (inlays live in `save/inlays`).
    pub save_dir: PathBuf,
}

impl LocalBlobs {
    fn inlays(&self) -> crate::inlays::InlayStore {
        crate::inlays::InlayStore::new(&self.save_dir)
    }

    pub fn list_sync(&self) -> Result<Listing, String> {
        let assets = crate::assets::list_sync_blobs(&self.kv).map_err(|e| e.to_string())?.into_iter().map(|(k, s)| (k, s.max(0) as u64)).collect();
        let inlays = self.inlays().list_raw().map_err(|e| e.to_string())?;
        Ok(Listing { repairs_empty: true, assets, inlays })
    }

    pub fn read_sync(&self, kind: Kind, names: &[String]) -> Result<Payload, String> {
        let mut out = Vec::new();
        match kind {
            Kind::Assets => {
                out = crate::assets::read_many(&self.kv, names).map_err(|e| e.to_string())?;
            }
            Kind::Inlays => {
                let st = self.inlays();
                for name in names.iter().filter(|n| is_inlay_name(n)) {
                    if let Some(b) = st.read_raw(name).map_err(|e| e.to_string())? {
                        out.push((name.clone(), Bytes::from(b)));
                    }
                }
            }
        }
        Ok(out)
    }

    /// Stores what is missing; never replaces a file this device already has.
    pub fn write_sync(&self, kind: Kind, items: Payload) -> Result<u64, String> {
        let mut written = 0;
        match kind {
            Kind::Assets => {
                written += crate::assets::write_many_if_missing(&self.kv, &items).map_err(|e| e.to_string())?;
            }
            Kind::Inlays => {
                let st = self.inlays();
                written += st.write_raw_many_if_missing(&items).map_err(|e| e.to_string())?;
            }
        }
        Ok(written)
    }
}

impl BlobSide for LocalBlobs {
    async fn list(&self) -> Result<Listing, SyncError> {
        let me = self.clone();
        tokio::task::spawn_blocking(move || me.list_sync()).await.map_err(|e| SyncError::new(e.to_string()))?.map_err(SyncError::new)
    }
    async fn read(&self, kind: Kind, names: Vec<String>) -> Result<Payload, SyncError> {
        let me = self.clone();
        tokio::task::spawn_blocking(move || me.read_sync(kind, &names)).await.map_err(|e| SyncError::new(e.to_string()))?.map_err(SyncError::new)
    }
    async fn write(&self, kind: Kind, items: Payload) -> Result<u64, SyncError> {
        let me = self.clone();
        tokio::task::spawn_blocking(move || me.write_sync(kind, items)).await.map_err(|e| SyncError::new(e.to_string()))?.map_err(SyncError::new)
    }
}

/// Splits (name, size) pairs into groups small enough for one request.
pub fn batches(items: &[(String, u64)]) -> Vec<Vec<String>> {
    let mut result = Vec::new();
    let mut current: Vec<String> = Vec::new();
    let mut bytes = 0u64;
    for (name, size) in items {
        if !current.is_empty() && (bytes + size > MAX_BATCH_BYTES || current.len() >= MAX_BATCH_ITEMS) {
            result.push(std::mem::take(&mut current));
            bytes = 0;
        }
        current.push(name.clone());
        bytes += size;
    }
    if !current.is_empty() {
        result.push(current);
    }
    result
}

#[derive(Default, Clone, Copy, Debug, PartialEq)]
pub struct Counts {
    pub pulled: u64,
    pub pushed: u64,
    /// True when any requested batch returned fewer items than listed (e.g. a file
    /// vanished, was filtered out, or failed to read mid-transfer), so callers
    /// should not mark file sync as settled for the current version pair.
    pub incomplete: bool,
}

impl Counts {
    pub fn to_value(&self) -> Value {
        let mut o = Obj::new();
        o.insert("pulled", Value::Num(self.pulled as f64));
        o.insert("pushed", Value::Num(self.pushed as f64));
        Value::from(o)
    }
}

#[derive(Default, Clone, Copy, Debug)]
pub struct Progress {
    pub bytes: u64,
    pub total_bytes: u64,
    pub files: u64,
    pub total_files: u64,
}

async fn with_transient_retry<T, F, Fut>(mut op: F) -> Result<T, SyncError>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<T, SyncError>>,
{
    let delays_ms = [350u64, 1_000];
    let mut attempt = 0usize;
    loop {
        match op().await {
            Ok(v) => return Ok(v),
            Err(e) if e.offline && attempt < delays_ms.len() => {
                tokio::time::sleep(std::time::Duration::from_millis(delays_ms[attempt])).await;
                attempt += 1;
            }
            Err(e) => return Err(e),
        }
    }
}

/// syncBlobs: copies to each side the files only the other has. Each batch
/// is stored as soon as it arrives.
pub async fn sync_blobs<L: BlobSide, R: BlobSide>(local: &L, remote: &R, on_progress: &(dyn Fn(Progress) + Send + Sync)) -> Result<Counts, SyncError> {
    let (here, there) = tokio::join!(local.list(), with_transient_retry(|| remote.list()));
    let (here, there) = (here?, there?);
    let mut counts = Counts::default();
    let missing = |from: &Listing, to: &Listing, k: Kind| -> Vec<(String, u64)> {
        let have: std::collections::HashMap<&str, u64> = to.of(k).iter().map(|(n, s)| (n.as_str(), *s)).collect();
        from.of(k).iter().filter(|(n, s)| match have.get(n.as_str()) {
            None => true,
            // Old peers ignore writes to existing keys. Never send them a
            // repair or interpret an actual failed write as a legacy refusal.
            Some(0) => to.repairs_empty && *s > 0,
            Some(_) => false,
        }).cloned().collect()
    };
    // (pull?, kind, items)
    let mut plan: Vec<(bool, Kind, Vec<(String, u64)>)> = Vec::new();
    for pull in [true, false] {
        for k in [Kind::Assets, Kind::Inlays] {
            let items = if pull { missing(&there, &here, k) } else { missing(&here, &there, k) };
            if !items.is_empty() {
                plan.push((pull, k, items));
            }
        }
    }
    let mut progress = Progress::default();
    for (_, _, items) in &plan {
        for (_, s) in items {
            progress.total_bytes += s;
            progress.total_files += 1;
        }
    }
    on_progress(progress);
    for (pull, kind, items) in &plan {
        let sizes: std::collections::HashMap<&str, u64> = items.iter().map(|(n, s)| (n.as_str(), *s)).collect();
        let groups = batches(items);
        // Pipeline: the next batch is read while the previous one is written.
        let read = |names: Vec<String>| async move {
            if *pull {
                with_transient_retry(|| remote.read(*kind, names.clone())).await
            } else {
                local.read(*kind, names).await
            }
        };
        let mut pending = match groups.first() {
            Some(g) => Some(read(g.clone()).await?),
            None => None,
        };
        for (i, names) in groups.iter().enumerate() {
            let mut payload = pending.take().unwrap_or_default();
            // A source truncated since listing must not create a new empty
            // target. Retry in the next pass, when we have a fresh listing.
            payload.retain(|(name, bytes)| sizes.get(name.as_str()).is_some_and(|&size| size == 0 || !bytes.is_empty()));
            let payload_len = payload.len() as u64;
            if payload.len() < names.len() {
                counts.incomplete = true;
            }
            let write = async {
                if payload_len == 0 {
                    Ok(0u64)
                } else if *pull {
                    local.write(*kind, payload).await
                } else {
                    with_transient_retry(|| remote.write(*kind, payload.clone())).await
                }
            };
            let next = groups.get(i + 1).cloned();
            let (written, next_payload) = match next {
                Some(n) => {
                    let (w, p) = tokio::join!(write, read(n));
                    (w?, Some(p?))
                }
                None => (write.await?, None),
            };
            pending = next_payload;
            counts.incomplete |= written < payload_len;
            if *pull {
                counts.pulled += written;
            } else {
                counts.pushed += written;
            }
            for n in names {
                progress.bytes += sizes.get(n.as_str()).copied().unwrap_or(0);
            }
            progress.files += names.len() as u64;
            on_progress(progress);
        }
    }
    Ok(counts)
}

#[cfg(test)]
mod retry_tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    #[tokio::test]
    async fn retries_transient_offline_errors_and_stops_on_fatal() {
        let attempts = AtomicUsize::new(0);
        let ok = with_transient_retry(|| {
            let n = attempts.fetch_add(1, Ordering::SeqCst);
            async move {
                if n < 2 {
                    Err(SyncError::offline("The operation was aborted due to timeout"))
                } else {
                    Ok(42usize)
                }
            }
        })
        .await
        .unwrap();
        assert_eq!(ok, 42);
        assert_eq!(attempts.load(Ordering::SeqCst), 3);

        let fatal_attempts = AtomicUsize::new(0);
        let err = with_transient_retry(|| {
            fatal_attempts.fetch_add(1, Ordering::SeqCst);
            async move { Err::<usize, _>(SyncError::coded("unauthorized", "SYNC_UNAUTHORIZED")) }
        })
        .await
        .unwrap_err();
        assert_eq!(err.code.as_deref(), Some("SYNC_UNAUTHORIZED"));
        assert_eq!(fatal_attempts.load(Ordering::SeqCst), 1);
    }

    fn temp_save_dir(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("risupost-blobs-unit-{tag}-{}-{}", std::process::id(), crate::auth::random_hex(4)));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[tokio::test]
    async fn sync_blobs_repairs_zero_byte_assets_and_inlays_both_directions() {
        let a = LocalBlobs { kv: Arc::new(Kv::open_in_memory(64).unwrap()), save_dir: temp_save_dir("repair-a") };
        let b = LocalBlobs { kv: Arc::new(Kv::open_in_memory(64).unwrap()), save_dir: temp_save_dir("repair-b") };
        std::fs::create_dir_all(a.save_dir.join("inlays")).unwrap();
        std::fs::create_dir_all(b.save_dir.join("inlays")).unwrap();

        // A has 0-byte asset + 0-byte inlay that B has valid data for (pull repair).
        a.kv.set("assets/pull.png", b"").unwrap();
        b.kv.set("assets/pull.png", b"from-b").unwrap();
        std::fs::write(a.save_dir.join("inlays").join("pull.png"), b"").unwrap();
        std::fs::write(b.save_dir.join("inlays").join("pull.png"), b"inlay-b").unwrap();

        // B has 0-byte asset + 0-byte inlay that A has valid data for (push repair).
        a.kv.set("assets/push.png", b"from-a").unwrap();
        b.kv.set("assets/push.png", b"").unwrap();
        std::fs::write(a.save_dir.join("inlays").join("push.png"), b"inlay-a").unwrap();
        std::fs::write(b.save_dir.join("inlays").join("push.png"), b"").unwrap();

        // Both have valid non-empty data with different contents: must never overwrite.
        a.kv.set("assets/keep.png", b"a-valid").unwrap();
        b.kv.set("assets/keep.png", b"b-valid").unwrap();
        std::fs::write(a.save_dir.join("inlays").join("keep.png"), b"a-inlay").unwrap();
        std::fs::write(b.save_dir.join("inlays").join("keep.png"), b"b-inlay").unwrap();

        let counts = sync_blobs(&a, &b, &|_| {}).await.unwrap();
        assert!(!counts.incomplete);
        assert_eq!((counts.pulled, counts.pushed), (2, 2));
        assert_eq!(a.kv.get("assets/pull.png").unwrap().as_deref(), Some(&b"from-b"[..]));
        assert_eq!(b.kv.get("assets/push.png").unwrap().as_deref(), Some(&b"from-a"[..]));
        assert_eq!(std::fs::read(a.save_dir.join("inlays").join("pull.png")).unwrap(), b"inlay-b");
        assert_eq!(std::fs::read(b.save_dir.join("inlays").join("push.png")).unwrap(), b"inlay-a");
        assert_eq!(a.kv.get("assets/keep.png").unwrap().as_deref(), Some(&b"a-valid"[..]));
        assert_eq!(b.kv.get("assets/keep.png").unwrap().as_deref(), Some(&b"b-valid"[..]));
        assert_eq!(std::fs::read(a.save_dir.join("inlays").join("keep.png")).unwrap(), b"a-inlay");
        assert_eq!(std::fs::read(b.save_dir.join("inlays").join("keep.png")).unwrap(), b"b-inlay");

        let _ = std::fs::remove_dir_all(&a.save_dir);
        let _ = std::fs::remove_dir_all(&b.save_dir);
    }

    #[tokio::test]
    async fn sync_blobs_avoids_endless_retry_on_legacy_151_peer_without_masking_incomplete() {
        use std::collections::HashMap;
        use std::sync::Mutex;

        struct Legacy151Peer {
            assets: Mutex<HashMap<String, Bytes>>,
            write_batches: Mutex<Vec<Vec<String>>>,
            drop_absent_writes: bool,
        }
        impl BlobSide for Legacy151Peer {
            async fn list(&self) -> Result<Listing, SyncError> {
                let assets = self.assets.lock().unwrap().iter().map(|(k, v)| (k.clone(), v.len() as u64)).collect();
                Ok(Listing { repairs_empty: false, assets, inlays: Vec::new() })
            }
            async fn read(&self, _kind: Kind, _names: Vec<String>) -> Result<Payload, SyncError> {
                Ok(Vec::new())
            }
            async fn write(&self, _kind: Kind, items: Payload) -> Result<u64, SyncError> {
                self.write_batches.lock().unwrap().push(items.iter().map(|(k, _)| k.clone()).collect());
                let mut map = self.assets.lock().unwrap();
                let mut written = 0u64;
                for (k, v) in items {
                    // Legacy 1.5.1 behavior: skips any existing key, even 0-byte rows.
                    if map.contains_key(&k) {
                        continue;
                    }
                    if self.drop_absent_writes {
                        continue;
                    }
                    map.insert(k, v);
                    written += 1;
                }
                Ok(written)
            }
        }

        let local = LocalBlobs { kv: Arc::new(Kv::open_in_memory(1 << 20).unwrap()), save_dir: temp_save_dir("legacy") };
        local.kv.set("assets/new.png", b"brand-new").unwrap();
        local.kv.set("assets/z-big.png", &vec![1u8; 5000]).unwrap();
        local.kv.set("assets/z-small.png", &vec![2u8; 100]).unwrap();
        local.kv.set("assets/z-mid.png", &vec![3u8; 2000]).unwrap();

        // Case 1: Legacy 1.5.1 peer accepts absent file and ignores 0-byte repairs.
        let mut init = HashMap::new();
        init.insert("assets/z-big.png".to_string(), Bytes::new());
        init.insert("assets/z-small.png".to_string(), Bytes::new());
        init.insert("assets/z-mid.png".to_string(), Bytes::new());
        let peer_ok = Legacy151Peer { assets: Mutex::new(init.clone()), write_batches: Mutex::new(Vec::new()), drop_absent_writes: false };
        let counts = sync_blobs(&local, &peer_ok, &|_| {}).await.unwrap();
        assert!(!counts.incomplete, "legacy 1.5.1 zero-byte refusal must not cause endless retry");
        assert_eq!(counts.pushed, 1);
        let batches = peer_ok.write_batches.lock().unwrap().clone();
        assert_eq!(batches.len(), 1, "do not send repairs to legacy peers");
        assert_eq!(batches[0], vec!["assets/new.png"]);
        let listing = peer_ok.list().await.unwrap().to_value();
        assert!(!listing.has("repairsEmpty"));
        assert!(!Listing::from_value(&listing).repairs_empty);
        assert!(Listing::from_value(&local.list().await.unwrap().to_value()).repairs_empty);

        // Case 2: Incomplete absent write must NOT be masked even alongside legacy 0-byte rows.
        let peer_drop = Legacy151Peer { assets: Mutex::new(init), write_batches: Mutex::new(Vec::new()), drop_absent_writes: true };
        let counts2 = sync_blobs(&local, &peer_drop, &|_| {}).await.unwrap();
        assert!(counts2.incomplete, "incomplete absent write must stay incomplete");
        assert_eq!(counts2.pushed, 0);

        // Case 3: Both total and partial failures on a repair-capable peer must stay incomplete.
        struct PartialRepairPeer(u64);
        impl BlobSide for PartialRepairPeer {
            async fn list(&self) -> Result<Listing, SyncError> {
                Ok(Listing {
                    repairs_empty: true,
                    assets: vec![
                        ("assets/z-big.png".into(), 0),
                        ("assets/z-small.png".into(), 0),
                        ("assets/z-mid.png".into(), 0),
                        ("assets/new.png".into(), 9),
                    ],
                    inlays: Vec::new(),
                })
            }
            async fn read(&self, _kind: Kind, _names: Vec<String>) -> Result<Payload, SyncError> {
                Ok(Vec::new())
            }
            async fn write(&self, _kind: Kind, items: Payload) -> Result<u64, SyncError> {
                assert_eq!(items.len(), 3);
                Ok(self.0)
            }
        }
        for written in [0, 1, 3] {
            let counts3 = sync_blobs(&local, &PartialRepairPeer(written), &|_| {}).await.unwrap();
            assert_eq!(counts3.incomplete, written < 3);
            assert_eq!(counts3.pushed, written);
        }

        let _ = std::fs::remove_dir_all(&local.save_dir);
    }
}
