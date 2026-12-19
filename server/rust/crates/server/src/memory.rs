//! `release_memory()`: drop what can be rebuilt when the shell reports memory
//! pressure (Android `onTrimMemory` / `onLowMemory`). See PORTING.md 0절.
//!
//! Dropped: the asset manifest LRU, the encoded DB client view and the DB
//! patch-hash cache, the injected index.html, the SQLite page caches (main
//! kv connection, logs.db), and whatever other modules registered with
//! [`add_releaser`] (the sync decode caches). Every request rebuilds what it
//! needs on its next use, with the same results.
//!
//! Kept on purpose: the DB client view (`DbState::cache`) and the chat body
//! store — they carry changes not yet written (debounced persist) and
//! in-memory-only state (pending activations, unlisted posts) — and any
//! running request's state. Nothing here waits: busy locks are skipped.

use crate::state::{AppState, Inner};
use std::sync::{Arc, LazyLock, Mutex, Weak};

type Releaser = Box<dyn Fn() -> bool + Send + Sync>;

static SERVERS: LazyLock<Mutex<Vec<Weak<Inner>>>> = LazyLock::new(|| Mutex::new(Vec::new()));
static RELEASERS: LazyLock<Mutex<Vec<Releaser>>> = LazyLock::new(|| Mutex::new(Vec::new()));

/// Called once per started server (`server.rs`).
pub(crate) fn register_server(state: &AppState) {
    let mut v = SERVERS.lock().unwrap_or_else(|e| e.into_inner());
    v.retain(|w| w.strong_count() > 0);
    v.push(Arc::downgrade(&state.0));
}

/// Hook for caches owned elsewhere (e.g. `sync/`): `f` drops them and
/// returns false once its owner is gone (it is then unregistered). It must
/// not block (use `try_lock`) — it may run on the Android main thread.
pub fn add_releaser(f: impl Fn() -> bool + Send + Sync + 'static) {
    RELEASERS.lock().unwrap_or_else(|e| e.into_inner()).push(Box::new(f));
}

/// What one call dropped (for the log line / tests).
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Released {
    pub servers: usize,
    pub manifest_entries: usize,
    pub db_derived: usize,
    /// Storage queue was busy: the DB-derived caches were left this time.
    pub db_busy: usize,
    pub sqlite: usize,
    pub hooks: usize,
}

/// Drop rebuildable caches of every running server in this process. Safe to
/// call any time, from any thread (inside or outside a tokio runtime); it
/// never blocks on a running query or storage operation.
pub fn release_memory() -> Released {
    let mut r = Released::default();
    let servers: Vec<Arc<Inner>> = {
        let mut v = SERVERS.lock().unwrap_or_else(|e| e.into_inner());
        v.retain(|w| w.strong_count() > 0);
        v.iter().filter_map(Weak::upgrade).collect()
    };
    for s in &servers {
        r.servers += 1;
        r.manifest_entries += s.db.manifests.clear_cache();
        match s.storage_queue.try_lock() {
            Ok(mut st) => r.db_derived += s.db.release_derived(&mut st),
            Err(_) => r.db_busy += 1,
        }
        s.statics.clear_index_cache();
        if s.kv.try_shrink_memory() {
            r.sqlite += 1;
        }
        if let Some(l) = crate::logs_db::LogsDb::existing(&s.cfg.save_dir()) {
            if l.try_shrink_memory() {
                r.sqlite += 1;
            }
        }
    }
    {
        let mut hooks = RELEASERS.lock().unwrap_or_else(|e| e.into_inner());
        hooks.retain(|f| {
            let alive = f();
            if alive {
                r.hooks += 1;
            }
            alive
        });
    }
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    {
        extern "C" {
            fn malloc_trim(pad: usize) -> std::ffi::c_int;
        }
        unsafe {
            let _ = malloc_trim(0);
        }
    }
    #[cfg(windows)]
    {
        #[link(name = "kernel32")]
        extern "system" {
            fn GetCurrentProcess() -> *mut std::ffi::c_void;
            fn SetProcessWorkingSetSize(h_process: *mut std::ffi::c_void, min: usize, max: usize) -> i32;
        }
        unsafe {
            let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
        }
    }
    log::info!(
        "[Server] release memory: {} server(s), {} manifest cache entr(ies), {} DB cache(s) dropped{}, {} SQLite cache(s) shrunk, {} hook(s)",
        r.servers,
        r.manifest_entries,
        r.db_derived,
        if r.db_busy > 0 { " (storage busy, DB caches kept)" } else { "" },
        r.sqlite,
        r.hooks
    );
    r
}

/// Write every running server's pending (debounced) database changes to disk
/// now: the in-process form of `POST /api/db/flush`, for a shell that is
/// about to be suspended and has no session cookie to send (iOS). Blocking:
/// call it from a plain thread, never from inside the server's runtime.
/// Waits at most `timeout` for each storage queue (a long write holds it);
/// true when every server flushed (or had nothing pending).
pub fn flush_pending_now(timeout: std::time::Duration) -> bool {
    let deadline = std::time::Instant::now() + timeout;
    let servers: Vec<Arc<Inner>> = {
        let mut v = SERVERS.lock().unwrap_or_else(|e| e.into_inner());
        v.retain(|w| w.strong_count() > 0);
        v.iter().filter_map(Weak::upgrade).collect()
    };
    let mut ok = true;
    for s in &servers {
        let mut st = loop {
            match s.storage_queue.try_lock() {
                Ok(st) => break Some(st),
                Err(_) if std::time::Instant::now() < deadline => std::thread::sleep(std::time::Duration::from_millis(10)),
                Err(_) => break None,
            }
        };
        match st.as_mut() {
            Some(st) => {
                if let Err(e) = s.db.flush_pending(st) {
                    log::error!("[Server] flush (shell request) failed: {e}");
                    ok = false;
                }
            }
            None => {
                log::warn!("[Server] flush (shell request): storage busy for {timeout:?}, skipped");
                ok = false;
            }
        }
    }
    ok
}
