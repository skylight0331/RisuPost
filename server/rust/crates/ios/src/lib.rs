//! C entry points for the iOS shell (`ios/`, Swift + WKWebView). The server
//! runs inside the app process, as on Android (`crates/android`) and Windows
//! (`src-tauri/src/server_host.rs`); the page loads `http://127.0.0.1:<port>/`.
//! The C declarations are in `include/risupost_ios.h`; keep both in step.
//!
//! Every entry point catches panics (release profile keeps `panic=unwind`):
//! a bug must fail the call, never unwind into Swift.
//!
//! Contract with the shell (see ios/README.md):
//!  - `risupost_ios_init(data_dir)` once, first: logging to
//!    `<data_dir>/logs/server.log` (and stderr).
//!  - `risupost_ios_start(...)` blocks until the server listens; returns the
//!    port (> 0) or -1 (`risupost_ios_last_error` says why). A server that
//!    is already running just returns its port.
//!  - Going to the background: `risupost_ios_set_visible(false)` +
//!    `risupost_ios_flush(ms)` (pending saves to disk without a session
//!    cookie). Memory warning: `risupost_ios_release_memory()`.
//!  - `risupost_ios_stop(ms)`: flush + WAL checkpoint, then the port is free.
//!  - Files opened with the app: `risupost_ios_open_file(copy, name)`; the
//!    page picks them up through `/api/app/page-events` (as on Windows).
//!  - Callbacks (`risupost_ios_set_callbacks`): notifications and opening a
//!    URL in the system browser. Called from server threads.

mod update;

use risupost_server::{app_shell, Config, ServerHandle};
use std::collections::HashMap;
use std::ffi::{c_char, CStr, CString};
use std::io::Write;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Condvar, Mutex, RwLock};
use std::time::Duration;

/// A shutdown running on its own thread; `done` flips when flush + checkpoint finished.
type Stopping = Arc<(Mutex<bool>, Condvar)>;

struct Slot {
    running: Option<ServerHandle>,
    stopping: Option<Stopping>,
    data_dir: Option<PathBuf>,
}

static SLOT: Mutex<Slot> = Mutex::new(Slot { running: None, stopping: None, data_dir: None });
static LAST_ERROR: Mutex<String> = Mutex::new(String::new());

/// How long `start` waits for an earlier shutdown that `stop` gave up on.
const PREVIOUS_STOP_WAIT: Duration = Duration::from_secs(30);
/// Upper bound for the background shutdown itself.
const SHUTDOWN_LIMIT: Duration = Duration::from_secs(600);
/// server.log is started over when it is bigger than this at launch.
const LOG_LIMIT: u64 = 4 * 1024 * 1024;

pub type NotifyFn = extern "C" fn(title: *const c_char, body: *const c_char);
pub type OpenUrlFn = extern "C" fn(url: *const c_char);

#[derive(Clone, Copy, Default)]
pub(crate) struct Callbacks {
    pub notify: Option<NotifyFn>,
    pub open_url: Option<OpenUrlFn>,
}

static CALLBACKS: RwLock<Callbacks> = RwLock::new(Callbacks { notify: None, open_url: None });

pub(crate) fn callbacks() -> Callbacks {
    *CALLBACKS.read().unwrap_or_else(|e| e.into_inner())
}

fn set_error(e: impl Into<String>) {
    let e = e.into();
    log::error!("[Server] {e}");
    *LAST_ERROR.lock().unwrap_or_else(|p| p.into_inner()) = e;
}

fn panic_text(p: &(dyn std::any::Any + Send)) -> String {
    p.downcast_ref::<&str>()
        .map(|s| s.to_string())
        .or_else(|| p.downcast_ref::<String>().cloned())
        .unwrap_or_else(|| "unknown panic".into())
}

/// A C string argument (NULL = empty). Invalid UTF-8 is replaced, never fatal.
unsafe fn arg(p: *const c_char) -> String {
    if p.is_null() {
        String::new()
    } else {
        CStr::from_ptr(p).to_string_lossy().into_owned()
    }
}

pub(crate) fn c_string(s: &str) -> CString {
    CString::new(s.replace('\0', " ")).unwrap_or_default()
}

// ── logging ─────────────────────────────────────────────────────────────────

/// Every line to server.log and to stderr (the simulator console in CI).
struct Tee(Option<std::fs::File>);

impl Write for Tee {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        let _ = std::io::stderr().write_all(buf);
        if let Some(f) = self.0.as_mut() {
            let _ = f.write_all(buf);
        }
        Ok(buf.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        if let Some(f) = self.0.as_mut() {
            let _ = f.flush();
        }
        Ok(())
    }
}

fn open_log(data_dir: &Path) -> Option<std::fs::File> {
    let dir = data_dir.join("logs");
    std::fs::create_dir_all(&dir).ok()?;
    let path = dir.join("server.log");
    let too_big = std::fs::metadata(&path).map(|m| m.len() > LOG_LIMIT).unwrap_or(false);
    let mut o = std::fs::OpenOptions::new();
    o.create(true);
    if too_big {
        o.write(true).truncate(true);
    } else {
        o.append(true);
    }
    o.open(path).ok()
}

pub fn init_logging(data_dir: &Path) {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        let file = if data_dir.as_os_str().is_empty() { None } else { open_log(data_dir) };
        risupost_server::logging::init_with(Box::new(Tee(file)));
        let default = std::panic::take_hook();
        std::panic::set_hook(Box::new(move |info| {
            log::error!("[Server] panic: {info}");
            default(info);
        }));
    });
}

// ── server ──────────────────────────────────────────────────────────────────

/// What the shell hands over at start.
pub struct Launch {
    pub data_dir: String,
    /// payload.zip in the app bundle (entries under `dist/`).
    pub app_zip: String,
    pub preferred_port: u16,
    /// How many ports from `preferred_port` on may be tried (at least 1).
    pub port_attempts: u16,
    pub shell_token: String,
    pub device_name: String,
    /// CFBundleShortVersionString, for the new-version notice.
    pub app_version: String,
}

/// The same variables the Android shell passes (crates/android `android_config`),
/// with `RISUPOST_SHELL_PLATFORM=ios`.
pub fn ios_config(l: &Launch, port: u16) -> Config {
    let mut env = HashMap::new();
    if !l.app_zip.is_empty() {
        env.insert("RISUPOST_APP_ZIP".into(), l.app_zip.clone());
        // Loopback WebView: hand stored deflate over as gzip instead of re-encoding to br.
        env.insert("RISUPOST_APP_ZIP_PREFER_GZIP".into(), "1".into());
        if let Some(dir) = Path::new(&l.app_zip).parent() {
            env.insert("POCKETRISU_APP_ROOT".into(), dir.to_string_lossy().into_owned());
        }
    }
    env.insert("PORT".into(), port.to_string());
    env.insert("POCKETRISU_HOST".into(), "127.0.0.1".into());
    env.insert("POCKETRISU_SHELL_TOKEN".into(), l.shell_token.clone());
    env.insert("RISUPOST_SHELL_PLATFORM".into(), "ios".into());
    env.insert("RISU_TUNNEL_DISABLED".into(), "true".into());
    env.insert("RISU_UPDATE_CHECK".into(), "false".into());
    env.insert("NODE_ENV".into(), "production".into());
    if !l.device_name.is_empty() {
        env.insert("POCKETRISU_DEVICE_NAME".into(), l.device_name.clone());
    }
    Config::from_map(env, PathBuf::from(&l.data_dir))
}

/// The first port in `[preferred, preferred + attempts)` that 127.0.0.1 can bind now.
pub fn pick_port(preferred: u16, attempts: u16) -> Option<u16> {
    let attempts = attempts.max(1);
    (0..attempts).filter_map(|i| preferred.checked_add(i)).filter(|p| *p != 0).find(|p| std::net::TcpListener::bind(("127.0.0.1", *p)).is_ok())
}

/// Wait for a shutdown that an earlier `stop` timed out on. True when none is left.
fn wait_previous(slot: &mut Slot, limit: Duration) -> bool {
    let Some(s) = slot.stopping.clone() else { return true };
    let (lock, cv) = &*s;
    let done = lock.lock().unwrap_or_else(|e| e.into_inner());
    let (done, _) = cv.wait_timeout_while(done, limit, |d| !*d).unwrap_or_else(|e| e.into_inner());
    if *done {
        slot.stopping = None;
        true
    } else {
        false
    }
}

/// Start the server, or return the running one's port.
pub fn start_server(l: Launch) -> Result<u16, String> {
    let mut slot = SLOT.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(h) = slot.running.as_ref() {
        return Ok(h.port);
    }
    if !wait_previous(&mut slot, PREVIOUS_STOP_WAIT) {
        return Err("the previous server is still shutting down".into());
    }
    if l.data_dir.is_empty() {
        return Err("no data directory".into());
    }
    if l.shell_token.is_empty() {
        return Err("no shell token".into());
    }
    if !l.app_zip.is_empty() && !Path::new(&l.app_zip).is_file() {
        return Err(format!("the app files are missing ({})", l.app_zip));
    }
    std::fs::create_dir_all(&l.data_dir).map_err(|e| format!("cannot create the data folder: {e}"))?;
    let port = pick_port(l.preferred_port, l.port_attempts).ok_or_else(|| {
        format!("no free port in {}..{}", l.preferred_port, l.preferred_port.saturating_add(l.port_attempts.max(1) - 1))
    })?;
    let cfg = ios_config(&l, port);
    let bridge = app_shell::bridge(&cfg.data_dir);
    bridge.set_hooks(Arc::new(update::Hooks::new(l.app_version.clone())));
    let data_dir = cfg.data_dir.clone();
    let h = risupost_server::start(cfg).map_err(|e| e.to_string())?;
    let port = h.port;
    log::info!("[Server] native server listening on 127.0.0.1:{port} (iOS)");
    slot.running = Some(h);
    slot.data_dir = Some(data_dir);
    Ok(port)
}

/// Shut down (flush + WAL checkpoint). True when it finished within `timeout`.
pub fn stop_server(timeout: Duration) -> bool {
    let stopping = {
        let mut slot = SLOT.lock().unwrap_or_else(|e| e.into_inner());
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
                    *lock.lock().unwrap_or_else(|e| e.into_inner()) = true;
                    cv.notify_all();
                });
                if let Err(e) = spawned {
                    log::error!("[Server] could not start the shutdown thread: {e}");
                    return false;
                }
                s
            }
            None => match slot.stopping.clone() {
                Some(s) => s,
                None => return true,
            },
        }
    };
    let (lock, cv) = &*stopping;
    let done = lock.lock().unwrap_or_else(|e| e.into_inner());
    let (done, _) = cv.wait_timeout_while(done, timeout, |d| !*d).unwrap_or_else(|e| e.into_inner());
    let finished = *done;
    drop(done);
    if finished {
        let mut slot = SLOT.lock().unwrap_or_else(|e| e.into_inner());
        if slot.stopping.as_ref().is_some_and(|s| Arc::ptr_eq(s, &stopping)) {
            slot.stopping = None;
        }
        log::info!("[Server] native server stopped");
    } else {
        log::warn!("[Server] shutdown still running after {timeout:?}; it continues in the background");
    }
    finished
}

pub fn running_port() -> u16 {
    SLOT.lock().unwrap_or_else(|e| e.into_inner()).running.as_ref().map(|h| h.port).unwrap_or(0)
}

/// Memory warning: drop rebuildable caches, then hand freed heap back to the system.
pub fn release_memory() {
    risupost_server::release_memory();
    let purged = purge_allocator();
    log::info!("[Server] memory warning: allocator pressure relief {}", if purged { "done" } else { "not available" });
}

#[cfg(target_vendor = "apple")]
fn purge_allocator() -> bool {
    extern "C" {
        fn malloc_zone_pressure_relief(zone: *mut std::ffi::c_void, goal: usize) -> usize;
    }
    // NULL zone = every zone, goal 0 = as much as possible.
    unsafe { malloc_zone_pressure_relief(std::ptr::null_mut(), 0) };
    true
}

#[cfg(not(target_vendor = "apple"))]
fn purge_allocator() -> bool {
    false
}

pub fn open_file(path: &Path, name: &str) -> bool {
    let data_dir = SLOT.lock().unwrap_or_else(|e| e.into_inner()).data_dir.clone();
    let Some(data_dir) = data_dir else { return false };
    let ok = app_shell::bridge(&data_dir).open_named_file(path, name);
    log::info!("[Shell] opened file {name:?}: {}", if ok { "handed to the page" } else { "refused" });
    ok
}

// ── C ABI ───────────────────────────────────────────────────────────────────

/// Logging (`<data_dir>/logs/server.log` + stderr). Call once, before anything else.
#[no_mangle]
pub unsafe extern "C" fn risupost_ios_init(data_dir: *const c_char) {
    let dir = arg(data_dir);
    let _ = catch_unwind(|| init_logging(Path::new(&dir)));
}

/// Starts the server (or returns the running one's port). Blocks until it listens.
/// Returns the port, or -1 (see `risupost_ios_last_error`).
#[no_mangle]
pub unsafe extern "C" fn risupost_ios_start(
    data_dir: *const c_char,
    app_zip: *const c_char,
    preferred_port: u16,
    port_attempts: u16,
    shell_token: *const c_char,
    device_name: *const c_char,
    app_version: *const c_char,
) -> i32 {
    let launch = Launch {
        data_dir: arg(data_dir),
        app_zip: arg(app_zip),
        preferred_port,
        port_attempts,
        shell_token: arg(shell_token),
        device_name: arg(device_name),
        app_version: arg(app_version),
    };
    init_logging(Path::new(&launch.data_dir));
    let result = catch_unwind(AssertUnwindSafe(|| start_server(launch))).unwrap_or_else(|p| Err(format!("panic: {}", panic_text(&*p))));
    match result {
        Ok(p) => {
            LAST_ERROR.lock().unwrap_or_else(|e| e.into_inner()).clear();
            p as i32
        }
        Err(e) => {
            set_error(format!("start failed: {e}"));
            -1
        }
    }
}

/// Flush + WAL checkpoint, waits up to `timeout_ms`; true when finished. When it
/// times out the shutdown keeps going in the background and the next start waits for it.
#[no_mangle]
pub extern "C" fn risupost_ios_stop(timeout_ms: u64) -> bool {
    match catch_unwind(|| stop_server(Duration::from_millis(timeout_ms))) {
        Ok(v) => v,
        Err(p) => {
            set_error(format!("stop panicked: {}", panic_text(&*p)));
            false
        }
    }
}

/// The running server's port, 0 when none runs.
#[no_mangle]
pub extern "C" fn risupost_ios_port() -> i32 {
    catch_unwind(running_port).map(i32::from).unwrap_or(0)
}

/// Writes pending saves to disk now (going to the background). True when done.
#[no_mangle]
pub extern "C" fn risupost_ios_flush(timeout_ms: u64) -> bool {
    catch_unwind(|| {
        if running_port() == 0 {
            return true;
        }
        let ok = risupost_server::flush_pending_now(Duration::from_millis(timeout_ms));
        log::info!("[Shell] flush on background: {}", if ok { "done" } else { "not finished" });
        ok
    })
    .unwrap_or(false)
}

/// The app's screen is showing (true) or the app went to the background (false).
#[no_mangle]
pub extern "C" fn risupost_ios_set_visible(visible: bool) {
    let _ = catch_unwind(|| app_shell::set_screen_visible(visible));
}

/// Memory warning from the system.
#[no_mangle]
pub extern "C" fn risupost_ios_release_memory() {
    let _ = catch_unwind(release_memory);
}

/// A file opened with the app: `path` = the shell's copy, `name` = its real name
/// (.charx/.png/.risum/.risup). True when the page will be offered it.
#[no_mangle]
pub unsafe extern "C" fn risupost_ios_open_file(path: *const c_char, name: *const c_char) -> bool {
    let (path, name) = (arg(path), arg(name));
    catch_unwind(|| open_file(Path::new(&path), &name)).unwrap_or(false)
}

/// Native callbacks; NULL leaves that one unset. They run on server threads.
#[no_mangle]
pub extern "C" fn risupost_ios_set_callbacks(notify: Option<NotifyFn>, open_url: Option<OpenUrlFn>) {
    let mut c = CALLBACKS.write().unwrap_or_else(|e| e.into_inner());
    c.notify = notify;
    c.open_url = open_url;
}

/// One line from the shell into the same log.
#[no_mangle]
pub unsafe extern "C" fn risupost_ios_log(message: *const c_char) {
    let m = arg(message);
    log::info!("[Shell] {m}");
}

/// Copies the last error (UTF-8, NUL-terminated, cut to fit) into `buf`.
/// Returns the full length in bytes without the NUL.
#[no_mangle]
pub unsafe extern "C" fn risupost_ios_last_error(buf: *mut c_char, capacity: usize) -> usize {
    let e = LAST_ERROR.lock().unwrap_or_else(|p| p.into_inner()).clone();
    if !buf.is_null() && capacity > 0 {
        let mut n = e.len().min(capacity - 1);
        while n > 0 && !e.is_char_boundary(n) {
            n -= 1;
        }
        std::ptr::copy_nonoverlapping(e.as_ptr(), buf as *mut u8, n);
        *buf.add(n) = 0;
    }
    e.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn config_matches_the_shell_contract() {
        let l = Launch {
            data_dir: "/data".into(),
            app_zip: "/bundle/payload.zip".into(),
            preferred_port: 6117,
            port_attempts: 20,
            shell_token: "t".repeat(64),
            device_name: "iPhone".into(),
            app_version: "0.8.0".into(),
        };
        let cfg = ios_config(&l, 6120);
        assert_eq!(cfg.port, 6120);
        assert_eq!(cfg.host.as_deref(), Some("127.0.0.1"));
        assert_eq!(cfg.shell_platform, "ios");
        assert_eq!(cfg.shell_token, "t".repeat(64));
        assert!(cfg.tunnel_disabled);
        assert!(!cfg.update_check);
        let zip = cfg.app_zip.expect("zip");
        assert_eq!(zip.path, PathBuf::from("/bundle/payload.zip"));
        assert!(zip.prefer_gzip);
        assert_eq!(cfg.app_root, PathBuf::from("/bundle"));
        assert_eq!(cfg.env.get("POCKETRISU_DEVICE_NAME").map(String::as_str), Some("iPhone"));
    }

    #[test]
    fn pick_port_skips_a_busy_one() {
        let busy = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let p = busy.local_addr().unwrap().port();
        if p < u16::MAX {
            let got = pick_port(p, 2);
            assert_ne!(got, Some(p));
        }
        assert_eq!(pick_port(p, 1), None);
    }

    #[test]
    fn last_error_is_cut_on_a_char_boundary() {
        *LAST_ERROR.lock().unwrap() = "가나다".into();
        let mut buf = [0 as c_char; 5];
        let n = unsafe { risupost_ios_last_error(buf.as_mut_ptr(), buf.len()) };
        assert_eq!(n, 9);
        let s = unsafe { CStr::from_ptr(buf.as_ptr()) }.to_str().unwrap();
        assert_eq!(s, "가");
    }

    #[test]
    fn start_refuses_without_a_token() {
        let l = Launch {
            data_dir: std::env::temp_dir().join("risupost-ios-test").to_string_lossy().into_owned(),
            app_zip: String::new(),
            preferred_port: 6117,
            port_attempts: 1,
            shell_token: String::new(),
            device_name: String::new(),
            app_version: String::new(),
        };
        assert!(start_server(l).unwrap_err().contains("token"));
    }
}
