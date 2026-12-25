//! Shared server state and request helpers (checkAuth, checkActiveSession,
//! loopback test, storage queue).

use crate::lock::LockExt;
use crate::auth::Auth;
use crate::config::Config;
use crate::db::{DbCtx, DbState};
use crate::express::{self, Resp};
use crate::kv::Kv;
use crate::session_lock::SessionLock;
use crate::statics::Statics;
use axum::http::HeaderMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[derive(Clone)]
pub struct AppState(pub Arc<Inner>);

pub struct Inner {
    pub cfg: Config,
    pub kv: Arc<Kv>,
    pub auth: Auth,
    pub session_lock: Arc<SessionLock>,
    /// `queueStorageOperation`: one FIFO queue for every kv / DB-cache
    /// mutation; holding it gives the DB state (see `db.rs`, [`AppState::with_db`]).
    pub storage_queue: Arc<tokio::sync::Mutex<DbState>>,
    /// DB context (kv, asset manifests, persist timer).
    pub db: Arc<DbCtx>,
    pub statics: Statics,
    /// risuAccountImport.isBlocking().
    pub account_import_blocking: Arc<AtomicBool>,
    /// RisuAI account import (묶음 F, `account_import.rs`).
    pub account_import: Arc<crate::account_import::AccountImport>,
    /// `importInProgress` (backup import/restore, save-folder, account apply).
    pub import_in_progress: AtomicBool,
    /// Server backup folder (`backupsDir`; kv `config/server-backup-path`).
    pub backups_dir: Mutex<std::path::PathBuf>,
    /// Set once the final flush begins: no storage write may follow it (a
    /// card import running on its own thread checks this under the queue).
    pub stopping: AtomicBool,
    /// Card imports running on their own threads (`routes::containers`);
    /// shutdown waits for them, as it waited for the blocking pool.
    pub import_threads: std::sync::atomic::AtomicUsize,
    /// Per-server chunked backup upload sessions (owned by `AppState` so
    /// shutting down a server drops every session without leaking `Kv` handles).
    pub backup_sessions: Mutex<std::collections::HashMap<String, Arc<crate::routes::backup::ChunkedSession>>>,
    /// Runtime gate for RisuPost Developer Debug Mode optimizations (Part A Rust).
    pub dev_debug: AtomicBool,
}

impl std::ops::Deref for AppState {
    type Target = Inner;
    fn deref(&self) -> &Inner {
        &self.0
    }
}

/// Response for code paths that exist in Node but are not ported yet.
pub fn not_ported(what: &str) -> Resp {
    express::json(
        501,
        &serde_json::json!({"error": format!("Not implemented in the Rust server yet: {what}"), "code": "RUST_NOT_PORTED"}),
    )
}

pub fn header_str<'a>(h: &'a HeaderMap, name: &str) -> Option<&'a str> {
    h.get(name).and_then(|v| v.to_str().ok())
}

/// Header value as Node sees it (bytes as latin1), for values that may
/// carry obs-text (0x80-0xff).
pub fn header_latin1(h: &HeaderMap, name: &str) -> Option<String> {
    h.get(name).map(|v| v.as_bytes().iter().map(|&b| b as char).collect())
}

/// Same loopback rule as /api/termux-notify and /api/shell-login.
pub fn is_loopback(addr: SocketAddr, h: &HeaderMap) -> bool {
    if h.contains_key("x-forwarded-for") {
        return false;
    }
    match addr.ip() {
        IpAddr::V4(v4) => v4.octets() == [127, 0, 0, 1],
        IpAddr::V6(v6) => v6.is_loopback() || v6.to_ipv4_mapped().map(|v| v.octets() == [127, 0, 0, 1]).unwrap_or(false),
    }
}

/// Client IP as express `req.ip` (no trust proxy), IPv4-mapped kept as v6.
pub fn client_ip(addr: SocketAddr) -> IpAddr {
    addr.ip()
}

pub fn parse_session_cookie(h: &HeaderMap) -> Option<String> {
    let cookie = header_str(h, "cookie")?;
    for part in cookie.split(';') {
        if let Some(eq) = part.find('=') {
            if part[..eq].trim() == "risu-session" {
                return Some(part[eq + 1..].trim().to_string());
            }
        }
    }
    None
}

#[derive(Clone, Copy)]
pub struct ActiveOpts {
    pub allow_during_account_import: bool,
    pub changes_data: bool,
    pub replaces_data: bool,
}

impl Default for ActiveOpts {
    fn default() -> Self {
        ActiveOpts { allow_during_account_import: false, changes_data: true, replaces_data: false }
    }
}

/// Counted write (checkActiveSession `changesData`): ends when dropped,
/// i.e. when the handler has produced its response.
pub struct WriteGuard {
    state: Arc<Mutex<WriteState>>,
    lock: Arc<SessionLock>,
}

#[derive(PartialEq)]
enum WriteState {
    Running,
    Released,
    Ended,
}

impl Drop for WriteGuard {
    fn drop(&mut self) {
        let mut s = self.state.lock_or_recover();
        match *s {
            WriteState::Ended => {}
            WriteState::Released => self.lock.revoke_all(),
            WriteState::Running => self.lock.write_ended(),
        }
        *s = WriteState::Ended;
    }
}

impl AppState {
    /// Whether RisuPost Developer Debug Mode optimizations are currently enabled.
    pub fn is_dev_debug(&self) -> bool {
        self.dev_debug.load(Ordering::Relaxed)
    }

    /// Run `f` with the storage queue held, on the blocking pool (FIFO with
    /// every other storage operation).
    pub async fn with_db<T: Send + 'static>(&self, f: impl FnOnce(&DbCtx, &mut DbState) -> T + Send + 'static) -> T {
        let guard = self.storage_queue.clone().lock_owned().await;
        let ctx = self.db.clone();
        tokio::task::spawn_blocking(move || {
            let mut g = guard;
            f(&ctx, &mut g)
        })
        .await
        .expect("db task panicked")
    }

    /// Run a kv closure on the blocking pool.
    pub async fn kv<T: Send + 'static>(&self, f: impl FnOnce(&Kv) -> T + Send + 'static) -> T {
        let kv = self.kv.clone();
        tokio::task::spawn_blocking(move || f(&kv)).await.expect("kv task panicked")
    }

    /// `checkAuth(req, res)`: Ok or the Express error response.
    pub fn check_auth(&self, h: &HeaderMap) -> Result<(), Resp> {
        self.check_auth_opts(h, false)
    }

    pub fn check_auth_opts(&self, h: &HeaderMap, allow_expired: bool) -> Result<(), Resp> {
        match self.auth.check_jwt(header_str(h, "risu-auth"), allow_expired) {
            Ok(()) => Ok(()),
            Err(e) => {
                log::info!("{}", e.1);
                Err(express::json(e.0, &serde_json::json!({"error": e.1})))
            }
        }
    }

    /// sessionAuthMiddleware: cookie only, else 401 with an empty body.
    pub fn check_session_cookie(&self, h: &HeaderMap) -> Result<(), Resp> {
        if self.auth.session_valid(parse_session_cookie(h).as_deref()) {
            Ok(())
        } else {
            Err(express::end(401))
        }
    }

    /// checkActiveSession. `Ok(Some(guard))` = counted write; keep the guard
    /// alive until the response is ready.
    pub fn check_active_session(&self, h: &HeaderMap, opts: ActiveOpts) -> Result<Option<WriteGuard>, Resp> {
        if self.account_import_blocking.load(Ordering::SeqCst) {
            if opts.allow_during_account_import {
                return Ok(None);
            }
            return Err(express::json(
                423,
                &serde_json::json!({"error": "A RisuAI account import is in progress", "code": "ACCOUNT_IMPORT_ACTIVE"}),
            ));
        }
        let id = header_str(h, "x-session-id").unwrap_or("");
        let user_active = header_str(h, "x-user-active") == Some("1");
        let r = self.session_lock.check_write(id, user_active);
        if r.took_over {
            log::info!("[Session] Write lock taken over by a freshly-booted session");
        }
        if !r.ok {
            return Err(express::json(423, &serde_json::json!({"error": "Session deactivated"})));
        }
        if !opts.changes_data {
            return Ok(None);
        }
        self.session_lock.write_started();
        let state = Arc::new(Mutex::new(WriteState::Running));
        if !opts.replaces_data {
            let st = state.clone();
            let lock = self.session_lock.clone();
            let queue = self.storage_queue.clone();
            let max = self.cfg.session_write_max_ms;
            tokio::spawn(async move {
                tokio::time::sleep(Duration::from_millis(max)).await;
                let _q = queue.lock().await; // let queued storage work land first
                let mut s = st.lock_or_recover();
                if *s == WriteState::Running {
                    *s = WriteState::Released;
                    lock.write_ended();
                }
            });
        }
        Ok(Some(WriteGuard { state, lock: self.session_lock.clone() }))
    }

    /// whenSessionWritesIdle(onIdle): waits up to 10 s for counted writes.
    pub async fn when_session_writes_idle(&self, on_idle: impl FnOnce()) -> bool {
        let deadline = tokio::time::Instant::now() + Duration::from_secs(10);
        while !self.session_lock.is_idle() {
            let left = deadline.saturating_duration_since(tokio::time::Instant::now());
            if left.is_zero() || !self.session_lock.when_idle(left).await {
                return false;
            }
        }
        on_idle();
        true
    }
}
