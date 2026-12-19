//! The one server a mobile shell process runs: start it (or hand back the
//! running one's port), stop it with a bounded wait, and never let two servers
//! open one data folder. Shared by the Android (`crates/android`, JNI) and iOS
//! (`crates/ios`, C ABI) shells, which only differ in how they build the
//! [`Config`](crate::Config) and what they keep next to the running server.
//!
//! A `stop` that times out leaves the shutdown running on its own thread; the
//! next `start` waits for it (up to [`PREVIOUS_STOP_WAIT`]).

use crate::lock::LockExt;
use crate::ServerHandle;
use std::sync::{Arc, Condvar, Mutex};
use std::time::Duration;

/// How long `start` waits for an earlier shutdown that `stop` gave up on.
pub const PREVIOUS_STOP_WAIT: Duration = Duration::from_secs(30);
/// Upper bound for the background shutdown itself.
pub const SHUTDOWN_LIMIT: Duration = Duration::from_secs(600);

/// A shutdown running on its own thread; `done` flips when flush + checkpoint finished.
type Stopping = Arc<(Mutex<bool>, Condvar)>;

struct Slot<X> {
    running: Option<ServerHandle>,
    stopping: Option<Stopping>,
    /// What the shell keeps about the last server it started (iOS: its data folder).
    extra: X,
}

/// Holds the process's server. `X` is whatever the shell keeps next to it
/// (set on each successful start, kept after stop); `()` when nothing.
pub struct ServerSlot<X> {
    slot: Mutex<Slot<X>>,
}

impl<X> ServerSlot<X> {
    pub const fn new(extra: X) -> Self {
        ServerSlot { slot: Mutex::new(Slot { running: None, stopping: None, extra }) }
    }

    /// Start the server, or return the running one's port. With no server
    /// running, waits for an earlier shutdown first, then calls `launch`
    /// (still holding the slot, so two starts never race), which starts the
    /// server and returns it with the shell's `extra`.
    pub fn start_with(&self, launch: impl FnOnce() -> Result<(ServerHandle, X), String>) -> Result<u16, String> {
        let mut slot = self.slot.lock_or_recover();
        if let Some(h) = slot.running.as_ref() {
            if h.is_alive() {
                return Ok(h.port);
            }
            log::warn!("[Server] previous server thread exited unexpectedly on port {}; restarting", h.port);
            slot.running = None;
        }
        if !wait_previous(&mut slot, PREVIOUS_STOP_WAIT) {
            return Err("the previous server is still shutting down".into());
        }
        let (h, extra) = launch()?;
        let port = h.port;
        slot.running = Some(h);
        slot.extra = extra;
        Ok(port)
    }

    /// Shut down (flush + WAL checkpoint). True when it finished within `timeout`.
    pub fn stop(&self, timeout: Duration) -> bool {
        let stopping = {
            let mut slot = self.slot.lock_or_recover();
            match slot.running.take() {
                Some(h) => {
                    let s: Stopping = Arc::new((Mutex::new(false), Condvar::new()));
                    slot.stopping = Some(s.clone());
                    let signal = s.clone();
                    let spawned = std::thread::Builder::new().name("risupost-stop".into()).spawn(move || {
                        if !h.shutdown(SHUTDOWN_LIMIT) {
                            log::error!("[Server] shutdown did not finish within {SHUTDOWN_LIMIT:?}");
                        }
                        let (lock, cv) = &*signal;
                        *lock.lock_or_recover() = true;
                        cv.notify_all();
                    });
                    if let Err(e) = spawned {
                        log::error!("[Server] could not start the shutdown thread: {e}");
                        return false;
                    }
                    s
                }
                // Nothing running; maybe an earlier stop is still finishing.
                None => match slot.stopping.clone() {
                    Some(s) => s,
                    None => return true,
                },
            }
        };
        let (lock, cv) = &*stopping;
        let done = lock.lock_or_recover();
        let (done, _) = cv.wait_timeout_while(done, timeout, |d| !*d).unwrap_or_else(|e| e.into_inner());
        let finished = *done;
        drop(done);
        if finished {
            let mut slot = self.slot.lock_or_recover();
            if slot.stopping.as_ref().is_some_and(|s| Arc::ptr_eq(s, &stopping)) {
                slot.stopping = None;
            }
            log::info!("[Server] native server stopped");
        } else {
            log::warn!("[Server] shutdown still running after {timeout:?}; it continues in the background");
        }
        finished
    }

    /// The running server's port, 0 when none runs.
    pub fn port(&self) -> u16 {
        let slot = self.slot.lock_or_recover();
        slot.running.as_ref().filter(|h| h.is_alive()).map(|h| h.port).unwrap_or(0)
    }

    /// Reads what the shell keeps next to the server.
    pub fn with_extra<R>(&self, f: impl FnOnce(&X) -> R) -> R {
        f(&self.slot.lock_or_recover().extra)
    }
}

/// Wait for a shutdown that an earlier `stop` timed out on. True when none is left.
fn wait_previous<X>(slot: &mut Slot<X>, limit: Duration) -> bool {
    let Some(s) = slot.stopping.clone() else { return true };
    let (lock, cv) = &*s;
    let done = lock.lock_or_recover();
    let (done, _) = cv.wait_timeout_while(done, limit, |d| !*d).unwrap_or_else(|e| e.into_inner());
    if *done {
        slot.stopping = None;
        true
    } else {
        false
    }
}

/// The message of a caught panic payload.
pub fn panic_text(p: &(dyn std::any::Any + Send)) -> String {
    p.downcast_ref::<&str>()
        .map(|s| s.to_string())
        .or_else(|| p.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "unknown panic".into())
}

/// Puts every panic (caught or not) in the log, then runs the previous hook.
/// The shell's stderr may go nowhere (Android) or only to a console.
pub fn log_panics() {
    let default = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        log::error!("[Server] panic: {info}");
        default(info);
    }));
}
