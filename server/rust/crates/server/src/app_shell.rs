//! App shell routes (app-shell.cjs), installed only when the shell started the
//! server with a shell token. Page side (JWT): `/api/app/info`,
//! `data-location`, `pick-folder`, `notify`, `page-events` (long poll),
//! `open-files/:id`. Shell side (`x-risupost-shell` + loopback):
//! `shell-events` (long poll), `shell-events/reply`, `open-files`.
//! In-app update (JWT + loopback + `x-risupost-shell`, RisuPost only):
//! `GET /api/app/update`, `POST update/check`, `POST update/install`, passed
//! to [`ShellHooks`] `update_*` (404 `{supported:false}` without them).
//!
//! **Shell hooks.** In Node the shell talks to the server over HTTP: it
//! long-polls `/api/app/shell-events` for `notify` / `pick-folder` requests
//! and posts opened files to `/api/app/open-files`. When the Rust server runs
//! inside the shell process the shell can instead register [`ShellHooks`] on
//! the data folder's [`ShellBridge`] (`app_shell::bridge(data_dir)`): then
//! notifications and folder picks call the hooks directly and
//! [`ShellBridge::open_files`] replaces the POST. Without hooks (the
//! standalone `risupost-server`, or a shell that keeps its HTTP poller) the
//! routes behave exactly like Node's. The page-side routes are the same in
//! both modes.

use crate::lock::{LockExt, RwLockExt};
use crate::express::{self, Resp};
use crate::state::AppState;
use axum::body::Body;
use axum::extract::{ConnectInfo, Path as AxPath, Request, State};
use axum::http::{HeaderValue, Response, StatusCode};
use axum::routing::{get, post};
use axum::Router;
use serde_json::{json, Map, Value as J};
use std::collections::{HashMap, VecDeque};
use std::net::SocketAddr;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, LazyLock, Mutex, RwLock};
use std::time::Duration;
use tokio::sync::oneshot;

pub(crate) mod phone;
pub use phone::{PhoneWindow, PhoneWindowResult};

pub const CONFIG_FILE: &str = "data-location.json";
pub const MOVING_MARKER: &str = ".risupost-moving";
const LONG_POLL: Duration = Duration::from_millis(25_000);
const PICK_TIMEOUT: Duration = Duration::from_millis(10 * 60_000);
const EVENT_TTL_MS: i64 = 10 * 60_000;
const SHELL_SEEN_MS: i64 = 60_000;
const SIZE_CACHE_MS: i64 = 60_000;
const MAX_OPEN_FILE_BYTES: u64 = 2 * 1024 * 1024 * 1024;

fn not_moved(n: &str) -> bool {
    n == CONFIG_FILE
        || n == "data-location.json.tmp"
        || n == "desktop-prefs.json"
        || n == "desktop-prefs.json.tmp"
        || n == "dev"
}

// ── public hook API ─────────────────────────────────────────────────────────

static SCREEN_VISIBLE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

// A throttled or closed WebView cannot keep the JS lease alive. A native
// confirmation owns its own hold, handed to the installer only on acceptance.
static INSTALLS: AtomicUsize = AtomicUsize::new(0);
pub struct InstallHold(());
impl Drop for InstallHold {
    fn drop(&mut self) {
        INSTALLS.fetch_sub(1, Ordering::SeqCst);
    }
}

pub(crate) fn installing() -> bool {
    INSTALLS.load(Ordering::SeqCst) > 0
}

/// spawn_blocking cannot cancel an open OS dialog. Only a request still
/// awaiting its response can hand an accepted install to the downloader.
pub struct InstallPermit {
    pending: std::sync::Weak<InstallHold>,
    deadline: std::time::Instant,
}

impl InstallPermit {
    fn begin() -> (Arc<InstallHold>, Self) {
        INSTALLS.fetch_add(1, Ordering::SeqCst);
        let hold = Arc::new(InstallHold(()));
        let permit = Self {
            pending: Arc::downgrade(&hold),
            deadline: std::time::Instant::now() + PICK_TIMEOUT - Duration::from_secs(2),
        };
        (hold, permit)
    }

    pub fn accept(self) -> Option<Arc<InstallHold>> {
        if std::time::Instant::now() >= self.deadline {
            return None;
        }
        self.pending.upgrade()
    }
}

/// The shell says whether the app's screen is showing (Android: activity
/// started/stopped). Heavy optional background work (the scheduled backup
/// self-test) waits while it is hidden, when the system is most likely to
/// reclaim memory. Shells that never call this count as always visible.
pub fn set_screen_visible(visible: bool) {
    SCREEN_VISIBLE.store(visible, std::sync::atomic::Ordering::Relaxed);
}

pub fn screen_visible() -> bool {
    SCREEN_VISIBLE.load(std::sync::atomic::Ordering::Relaxed)
}

/// What the shell does for the server when it runs in-process.
pub trait ShellHooks: Send + Sync + 'static {
    /// Show an OS notification (Node: shell event `{type: "notify", title, body}`).
    fn notify(&self, title: &str, body: &str);
    /// Native folder dialog. Blocking is fine (called on the blocking pool,
    /// cut off after 10 minutes). `None` = cancelled.
    fn pick_folder(&self, title: &str, start: &Path) -> Option<PathBuf>;
    /// Native file picker (used by desktop backup import to stream multi-GB `.bin`
    /// files straight from disk without crossing WebView or loopback HTTP).
    fn pick_file(&self, _title: &str, _filter_name: &str, _exts: &[&str]) -> Option<PathBuf> {
        None
    }
    /// Only a desktop shell with network access should probe a phone.
    fn supports_phone_windows(&self) -> bool { false }
    /// Open a separate, non-privileged view of a verified phone server.
    fn open_phone_window(&self, _phone: PhoneWindow) -> PhoneWindowResult {
        PhoneWindowResult::Unsupported
    }
    /// Keep the screen and system awake while the app is open (`/api/app/keep-awake`).
    fn set_keep_awake(&self, _on: bool) {}
    /// In-app update (`/api/app/update*`), for shells that update themselves
    /// (Windows). `None` = not supported here (the default). The shell owns
    /// everything: where updates come from, signature checks, the user's
    /// confirmation; these only pass the page's request on. Blocking is fine
    /// (called on the blocking pool).
    fn update_status(&self) -> Option<J> {
        None
    }
    /// Checks for a newer version; `force` = the user asked ("check now").
    fn update_check(&self, _force: bool) -> Option<J> {
        None
    }
    /// Asks the user (natively) and, when they agree, starts the update.
    fn update_install(&self) -> Option<J> {
        None
    }
    /// Whether this shell can automatically install a specific release version
    /// (including downgrading to an earlier compatible release).
    fn supports_version_switch(&self) -> bool {
        false
    }
    /// Asks the user (natively) and installs the requested release version.
    fn update_install_version(&self, _version: &str) -> Option<J> {
        None
    }
    /// Shells installing a binary keep the accepted hold through installation.
    /// Notification-only shells may simply open their release page.
    fn update_install_guarded(&self, version: Option<&str>, _permit: InstallPermit) -> Option<J> {
        match version {
            Some(v) => self.update_install_version(v),
            None => self.update_install(),
        }
    }
    /// Desktop tray residency & OS autostart preferences (`/api/app/desktop-prefs`).
    /// `None` = not supported on this shell.
    fn desktop_prefs_get(&self) -> Option<J> {
        None
    }
    fn desktop_prefs_set(&self, _patch: J) -> Result<Option<J>, String> {
        Ok(None)
    }
}

/// Per data folder channel between the shell and the app-shell routes.
pub struct ShellBridge {
    hooks: RwLock<Option<Arc<dyn ShellHooks>>>,
    shell_events: EventQueue,
    page_events: EventQueue,
    pending_picks: Mutex<HashMap<String, oneshot::Sender<Option<String>>>>,
    open_files: Mutex<HashMap<String, OpenFile>>,
    picked_backups: Mutex<HashMap<String, OpenFile>>,
    last_shell_poll: Mutex<i64>,
    active_polls: AtomicUsize,
    size_cache: Mutex<Option<(i64, (u64, u64))>>,
}

#[derive(Clone)]
struct OpenFile {
    path: PathBuf,
    size: u64,
    expires: i64,
}

// Kept for the life of the process (one small struct per data folder), so
// hooks set before `start` survive until the routes look them up.
static BRIDGES: LazyLock<Mutex<HashMap<PathBuf, Arc<ShellBridge>>>> = LazyLock::new(|| Mutex::new(HashMap::new()));

/// The bridge for a data folder (the `Config::data_dir` the server runs on).
/// Register hooks before or after `start`; the routes look them up per call.
pub fn bridge(data_dir: &Path) -> Arc<ShellBridge> {
    let key = resolve(data_dir);
    let mut m = BRIDGES.lock_or_recover();
    if let Some(b) = m.get(&key) {
        return b.clone();
    }
    let b = Arc::new(ShellBridge {
        hooks: RwLock::new(None),
        shell_events: EventQueue::default(),
        page_events: EventQueue::default(),
        pending_picks: Mutex::new(HashMap::new()),
        open_files: Mutex::new(HashMap::new()),
        picked_backups: Mutex::new(HashMap::new()),
        last_shell_poll: Mutex::new(0),
        active_polls: AtomicUsize::new(0),
        size_cache: Mutex::new(None),
    });
    m.insert(key, b.clone());
    b
}

impl ShellBridge {
    pub fn set_hooks(&self, hooks: Arc<dyn ShellHooks>) {
        *self.hooks.write_or_recover() = Some(hooks);
    }
    pub fn clear_hooks(&self) {
        *self.hooks.write_or_recover() = None;
    }
    fn hooks(&self) -> Option<Arc<dyn ShellHooks>> {
        self.hooks.read_or_recover().clone()
    }

    /// Registers a desktop-picked `.bin` backup path under a one-time token
    /// (valid for 1 hour, no 2 GiB cap) so `/api/backup/import/local` can stream
    /// multi-GB files directly from disk without ever accepting arbitrary paths.
    pub fn register_picked_backup(&self, path: PathBuf, size: u64) -> String {
        let now = crate::auth::now_ms();
        let mut map = self.picked_backups.lock_or_recover();
        map.retain(|_, e| e.expires >= now);
        let id = crate::auth::random_hex(16);
        map.insert(id.clone(), OpenFile { path, size, expires: now + 3_600_000 });
        id
    }

    /// Consumes a one-time token previously issued by [`Self::register_picked_backup`].
    pub fn take_picked_backup(&self, id: &str) -> Option<(PathBuf, u64)> {
        let now = crate::auth::now_ms();
        let mut map = self.picked_backups.lock_or_recover();
        map.retain(|_, e| e.expires >= now);
        map.remove(id).map(|e| (e.path, e.size))
    }

    /// Files opened with the app (the in-process form of POST /api/app/open-files).
    /// Returns how many were accepted (.charx/.risum/.risup, ≤ 2 GiB, at most 50).
    pub fn open_files(&self, paths: &[String]) -> usize {
        let now = crate::auth::now_ms();
        self.open_files.lock_or_recover().retain(|_, e| e.expires >= now);
        let mut accepted = 0;
        for raw in paths.iter().take(50) {
            let p = Path::new(raw);
            if !p.is_absolute() {
                continue;
            }
            let ext = p.extension().and_then(|e| e.to_str()).map(|e| e.to_lowercase());
            let kind = match ext.as_deref() {
                Some("charx") => "character",
                Some("risum") => "module",
                Some("risup") => "preset",
                _ => continue,
            };
            let Ok(md) = std::fs::metadata(p) else { continue };
            if !md.is_file() || md.len() > MAX_OPEN_FILE_BYTES {
                continue;
            }
            let id = crate::auth::random_hex(16);
            let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            self.open_files.lock_or_recover().insert(id.clone(), OpenFile { path: p.to_path_buf(), size: md.len(), expires: now + EVENT_TTL_MS });
            self.page_events.push(json!({"type": "open-file", "name": name, "kind": kind, "size": md.len(), "url": format!("/api/app/open-files/{id}")}));
            accepted += 1;
        }
        accepted
    }

    /// One file opened with the app whose type is told by `name`, not by its
    /// path (iOS hands the shell a copy under a temporary name). Also takes
    /// character card PNGs (`.png`), which the page imports by name like the
    /// Android shell's files. Same limits and page event as [`Self::open_files`];
    /// that function and the POST route keep their own rules. True when accepted.
    pub fn open_named_file(&self, path: &Path, name: &str) -> bool {
        let now = crate::auth::now_ms();
        self.open_files.lock_or_recover().retain(|_, e| e.expires >= now);
        if !path.is_absolute() || name.is_empty() || name.contains(['/', '\\']) {
            return false;
        }
        let ext = Path::new(name).extension().and_then(|e| e.to_str()).map(|e| e.to_lowercase());
        let kind = match ext.as_deref() {
            Some("charx") | Some("png") => "character",
            Some("risum") => "module",
            Some("risup") => "preset",
            _ => return false,
        };
        let Ok(md) = std::fs::metadata(path) else { return false };
        if !md.is_file() || md.len() > MAX_OPEN_FILE_BYTES {
            return false;
        }
        let id = crate::auth::random_hex(16);
        self.open_files.lock_or_recover().insert(id.clone(), OpenFile { path: path.to_path_buf(), size: md.len(), expires: now + EVENT_TTL_MS });
        self.page_events.push(json!({"type": "open-file", "name": name, "kind": kind, "size": md.len(), "url": format!("/api/app/open-files/{id}")}));
        true
    }

    fn shell_connected(&self) -> bool {
        self.hooks().is_some()
            || self.active_polls.load(Ordering::SeqCst) > 0
            || crate::auth::now_ms() - *self.last_shell_poll.lock_or_recover() < SHELL_SEEN_MS
    }
}

// ── event queue (createEventQueue) ──────────────────────────────────────────

#[derive(Default)]
struct EventQueue {
    st: Mutex<QState>,
}

#[derive(Default)]
struct QState {
    items: Vec<(J, i64)>,
    waiters: VecDeque<(u64, oneshot::Sender<Vec<J>>)>,
    next: u64,
}

impl EventQueue {
    fn push(&self, event: J) {
        let mut o = Map::new();
        o.insert("id".into(), J::String(crate::auth::random_hex(8)));
        if let J::Object(m) = event {
            for (k, v) in m {
                o.insert(k, v);
            }
        }
        let mut st = self.st.lock_or_recover();
        st.items.push((J::Object(o), crate::auth::now_ms() + EVENT_TTL_MS));
        Self::flush(&mut st);
    }

    fn flush(st: &mut QState) {
        let now = crate::auth::now_ms();
        st.items.retain(|(_, exp)| *exp > now);
        while !st.items.is_empty() {
            let Some((_, tx)) = st.waiters.pop_front() else { return };
            let out: Vec<J> = st.items.iter().map(|(e, _)| e.clone()).collect();
            if tx.send(out).is_ok() {
                st.items.clear();
                return;
            }
        }
    }

    /// One long poll: the queued events (delivered once) or `[]` after `timeout`.
    async fn wait(&self, timeout: Duration) -> Vec<J> {
        let (tx, rx) = oneshot::channel();
        let id = {
            let mut st = self.st.lock_or_recover();
            st.next += 1;
            let id = st.next;
            st.waiters.push_back((id, tx));
            Self::flush(&mut st);
            id
        };
        struct Unregister<'a>(&'a EventQueue, u64);
        impl Drop for Unregister<'_> {
            fn drop(&mut self) {
                self.0.st.lock_or_recover().waiters.retain(|(i, _)| *i != self.1);
            }
        }
        let _guard = Unregister(self, id);
        tokio::time::timeout(timeout, rx).await.ok().and_then(Result::ok).unwrap_or_default()
    }
}

// ── path helpers (validateTarget & co.) ─────────────────────────────────────

/// `path.resolve(p)`.
pub fn resolve(p: &Path) -> PathBuf {
    let abs = std::path::absolute(p).unwrap_or_else(|_| p.to_path_buf());
    let mut out = PathBuf::new();
    for c in abs.components() {
        match c {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

fn norm_cmp(p: &Path, win: bool) -> String {
    let mut t = resolve(p).to_string_lossy().into_owned();
    if win {
        t = t.replace('/', "\\").to_lowercase();
    }
    t.trim_end_matches(['\\', '/']).to_string()
}

pub fn same_path(a: &Path, b: &Path, win: bool) -> bool {
    norm_cmp(a, win) == norm_cmp(b, win)
}

pub fn is_inside(child: &Path, parent: &Path, win: bool) -> bool {
    let c = norm_cmp(child, win);
    let p = norm_cmp(parent, win);
    let sep = if win { "\\" } else { "/" };
    let pre = if p.ends_with(sep) { p.clone() } else { format!("{p}{sep}") };
    c != p && c.starts_with(&pre)
}

fn has_risupost_data(dir: &Path) -> bool {
    dir.join("save").is_dir()
}

fn list_entries(dir: &Path) -> Vec<String> {
    std::fs::read_dir(dir).map(|rd| rd.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).collect()).unwrap_or_default()
}

/// Entries an interrupted move left in `dir`, or None when it has no marker.
pub fn read_moving_marker(dir: &Path) -> Option<Vec<String>> {
    let text = std::fs::read_to_string(dir.join(MOVING_MARKER)).ok()?;
    let entries: Vec<String> = serde_json::from_str::<J>(&text)
        .ok()
        .and_then(|v| v.get("entries").and_then(J::as_array).cloned())
        .unwrap_or_default()
        .into_iter()
        .filter_map(|v| v.as_str().map(str::to_string))
        .collect();
    let never = |n: &str| {
        let l = n.to_lowercase();
        l == CONFIG_FILE
            || l == "data-location.json.tmp"
            || l == "desktop-prefs.json"
            || l == "desktop-prefs.json.tmp"
            || l == "dev"
            || l == MOVING_MARKER
    };
    Some(
        entries
            .into_iter()
            .filter(|n| !n.is_empty() && n != "." && n != ".." && !n.contains(['\\', '/', ':', '\0']) && !never(n))
            .collect(),
    )
}

/// Removes what an interrupted move copied into `dir` (only what its marker lists), then the marker.
pub fn clear_interrupted_move(dir: &Path) -> std::io::Result<()> {
    let Some(entries) = read_moving_marker(dir) else { return Ok(()) };
    for name in entries {
        let p = dir.join(&name);
        match std::fs::symlink_metadata(&p) {
            Ok(md) if md.is_dir() => std::fs::remove_dir_all(&p)?,
            Ok(_) => std::fs::remove_file(&p)?,
            Err(_) => {}
        }
    }
    std::fs::remove_file(dir.join(MOVING_MARKER))
}

#[derive(Debug, PartialEq)]
pub struct Checked {
    pub ok: bool,
    pub code: Option<&'static str>,
    pub error: Option<String>,
    pub path: Option<PathBuf>,
    pub interrupted: bool,
}

fn fail(code: &'static str, error: impl Into<String>, path: Option<PathBuf>) -> Checked {
    Checked { ok: false, code: Some(code), error: Some(error.into()), path, interrupted: false }
}

/// validateTarget.
pub fn validate_target(raw: Option<&str>, current: &Path, default: Option<&Path>, win: bool) -> Checked {
    let Some(given) = raw.map(str::trim).filter(|g| !g.is_empty()) else { return fail("INVALID", "No folder given", None) };
    let absolute = if win {
        let b = given.as_bytes();
        b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/')
    } else {
        given.starts_with('/')
    };
    if !absolute {
        return fail("INVALID", "Use a full path such as D:\\RisuPost", None);
    }
    if given.contains('\0') {
        return fail("INVALID", "Invalid path", None);
    }
    let target = resolve(Path::new(given));
    let t = Some(target.clone());
    if same_path(&target, current, win) {
        return fail("SAME", "This is the current data folder", t);
    }
    if is_inside(&target, current, win) || is_inside(current, &target, win) {
        return fail("NESTED", "The folder must not be inside the current data folder or contain it", t);
    }
    if let Some(d) = default {
        if !same_path(&target, d, win) && is_inside(&target, d, win) {
            return fail("NESTED", "The folder must not be inside the default data folder", t);
        }
    }
    let md = std::fs::metadata(&target).ok();
    if let Some(m) = &md {
        if !m.is_dir() {
            return fail("NOT_DIR", "That path is a file", t);
        }
    }
    let leftover = if md.is_some() { read_moving_marker(&target) } else { None };
    let fold = |n: &str| if win { n.to_lowercase() } else { n.to_string() };
    let leftover_names: std::collections::HashSet<String> = leftover.iter().flatten().map(|n| fold(n)).collect();
    if md.is_some() {
        if leftover.is_none() && has_risupost_data(&target) && !default.map(|d| same_path(&target, d, win)).unwrap_or(false) {
            return fail("HAS_DATA", "The folder already has RisuPost data", t);
        }
        let entries = list_entries(&target);
        let existing: std::collections::HashSet<String> =
            entries.iter().filter(|n| n.as_str() != MOVING_MARKER && !leftover_names.contains(&fold(n))).map(|n| fold(n)).collect();
        if let Some(clash) = list_entries(current).into_iter().filter(|n| !not_moved(n) && n != MOVING_MARKER).find(|n| existing.contains(&fold(n))) {
            return fail("CONFLICT", format!("The folder already contains \"{clash}\""), t);
        }
        let other = entries.into_iter().find(|n| {
            let l = n.to_lowercase();
            !not_moved(n) && n != MOVING_MARKER && !leftover_names.contains(&fold(n)) && l != "desktop.ini" && l != "thumbs.db"
        });
        if let Some(other) = other {
            return fail("NOT_EMPTY", format!("The folder is not empty (\"{other}\")"), t);
        }
    }
    Checked { ok: true, code: None, error: None, path: t, interrupted: leftover.is_some() }
}

/// probeWritable: proves `target` (created if missing, then removed) takes a file.
fn probe_writable(target: &Path) -> Option<String> {
    let mut created: Option<PathBuf> = None;
    if !target.exists() {
        // the first directory mkdir -p creates (what fsp.mkdir returns)
        let mut p = target.to_path_buf();
        while let Some(parent) = p.parent() {
            if parent.exists() {
                break;
            }
            p = parent.to_path_buf();
        }
        if let Err(e) = std::fs::create_dir_all(target) {
            return Some(e.to_string());
        }
        created = Some(p);
    }
    let probe = target.join(format!(".risupost-probe-{}-{}", std::process::id(), crate::auth::now_ms()));
    let r = std::fs::write(&probe, "probe").and_then(|_| std::fs::remove_file(&probe));
    if let Some(c) = created {
        let _ = std::fs::remove_dir_all(c);
    }
    r.err().map(|e| e.to_string())
}

/// freeBytes: free space of the nearest existing ancestor.
pub fn free_bytes(dir: &Path) -> Option<u64> {
    let mut p = resolve(dir);
    loop {
        if let Ok(v) = fs4::available_space(&p) {
            return Some(v);
        }
        match p.parent() {
            Some(par) if par != p => p = par.to_path_buf(),
            _ => return None,
        }
    }
}

fn folder_size(dir: &Path) -> (u64, u64) {
    let (mut bytes, mut files) = (0u64, 0u64);
    let mut stack = vec![dir.to_path_buf()];
    while let Some(cur) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&cur) else { continue };
        for e in rd.flatten() {
            if cur == dir && not_moved(&e.file_name().to_string_lossy()) {
                continue;
            }
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_dir() {
                stack.push(e.path());
            } else if ft.is_file() {
                if let Ok(md) = e.metadata() {
                    bytes += md.len();
                    files += 1;
                }
            }
        }
    }
    (bytes, files)
}

fn read_config(default: &Path) -> Map<String, J> {
    std::fs::read(default.join(CONFIG_FILE)).ok().and_then(|b| serde_json::from_slice::<J>(&b).ok()).and_then(|v| v.as_object().cloned()).unwrap_or_default()
}

fn write_config(default: &Path, cfg: &Map<String, J>) -> std::io::Result<()> {
    let file = default.join(CONFIG_FILE);
    let tmp = default.join(format!("{CONFIG_FILE}.tmp"));
    std::fs::write(&tmp, serde_json::to_string_pretty(&J::Object(cfg.clone())).unwrap_or_default())?;
    std::fs::rename(tmp, file)
}

// ── routes ──────────────────────────────────────────────────────────────────

struct Ctx {
    bridge: Arc<ShellBridge>,
    current: PathBuf,
    default: Option<PathBuf>,
    platform: String,
    can_move: bool,
    win: bool,
}

type Ext = axum::Extension<Arc<Ctx>>;

/// Routes, or None without a shell token (Node registers nothing then).
pub fn router(state: &AppState) -> Option<Router<AppState>> {
    if !state.auth.shell_enabled() {
        return None;
    }
    let default = state.cfg.default_data_dir.clone().filter(|d| !d.as_os_str().is_empty());
    let ctx = Arc::new(Ctx {
        bridge: bridge(&state.cfg.data_dir),
        current: resolve(&state.cfg.data_dir),
        can_move: default.is_some() && matches!(state.cfg.shell_platform.as_str(), "windows" | "linux"),
        default,
        platform: state.cfg.shell_platform.clone(),
        win: cfg!(windows),
    });
    Some(
        Router::new()
            .route("/api/app/info", get(info))
            .route("/api/app/data-location", post(data_location))
            .route("/api/app/pick-folder", post(pick_folder))
            .route("/api/app/pick-backup", post(pick_backup))
            .route("/api/app/notify", post(notify))
            .route("/api/app/keep-awake", post(keep_awake))
            .route("/api/app/phone-window", post(phone::connect))
            .route("/api/app/page-events", get(page_events))
            .route("/api/app/open-files/{id}", get(open_file_get))
            .route("/api/app/shell-events", get(shell_events))
            .route("/api/app/shell-events/reply", post(shell_reply))
            .route("/api/app/open-files", post(open_files_post))
            .route("/api/app/update", get(update_status))
            .route("/api/app/update/check", post(update_check))
            .route("/api/app/update/install", post(update_install))
            .route("/api/app/update/releases", get(update_releases))
            .route("/api/app/update/install-version", post(update_install_version))
            .route("/api/app/desktop-prefs", get(desktop_prefs_get).put(desktop_prefs_set))
            .layer(axum::Extension(ctx)),
    )
}

fn page_guard(s: &AppState, addr: SocketAddr, req: &Request, loopback: bool) -> Result<(), Resp> {
    s.check_auth(req.headers())?;
    if loopback && !crate::state::is_loopback(addr, req.headers()) {
        return Err(express::json(403, &json!({"error": "Only the app window can do this"})));
    }
    Ok(())
}

fn shell_guard(s: &AppState, addr: SocketAddr, req: &Request) -> Result<(), Resp> {
    let given = crate::state::header_str(req.headers(), "x-risupost-shell").unwrap_or("");
    if given.is_empty() || !crate::state::is_loopback(addr, req.headers()) || !s.auth.shell_token_matches(given) {
        return Err(express::json(403, &json!({"error": "Shell only"})));
    }
    Ok(())
}

/// Updates and phone windows require the page's session (JWT), loopback, and the shell token
/// the shell gives only its own window's top document (main.rs
/// `__RISUPOST_SHELL__`). Plugin iframes (sandboxed, opaque origin) have
/// neither the session nor the token.
fn desktop_guard(s: &AppState, addr: SocketAddr, req: &Request) -> Result<(), Resp> {
    page_guard(s, addr, req, true)?;
    let given = crate::state::header_str(req.headers(), "x-risupost-shell").unwrap_or("");
    if given.is_empty() || !s.auth.shell_token_matches(given) {
        return Err(express::json(403, &json!({"error": "Only the app window can do this"})));
    }
    Ok(())
}

fn update_unsupported() -> Resp {
    express::json(404, &json!({"supported": false}))
}

async fn update_status(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = desktop_guard(&s, addr, &req) {
        return r;
    }
    let Some(h) = c.bridge.hooks() else { return update_unsupported() };
    match tokio::task::spawn_blocking(move || h.update_status()).await.ok().flatten() {
        Some(v) => express::ok_json(v),
        None => update_unsupported(),
    }
}

async fn update_check(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = desktop_guard(&s, addr, &req) {
        return r;
    }
    let Some(h) = c.bridge.hooks() else { return update_unsupported() };
    let body = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let force = body.get("force").truthy();
    // The shell bounds its own request (30 s); this only guards against a hang.
    let job = tokio::task::spawn_blocking(move || h.update_check(force));
    match tokio::time::timeout(Duration::from_secs(90), job).await {
        Ok(Ok(Some(v))) => express::ok_json(v),
        Ok(Ok(None)) => update_unsupported(),
        _ => express::json(504, &json!({"error": "The update check did not finish"})),
    }
}

async fn update_install(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = desktop_guard(&s, addr, &req) {
        return r;
    }
    let Some(h) = c.bridge.hooks() else { return update_unsupported() };
    // Waits for the user's answer in the shell's dialog.
    let (_hold, permit) = InstallPermit::begin();
    let job = tokio::task::spawn_blocking(move || h.update_install_guarded(None, permit));
    match tokio::time::timeout(PICK_TIMEOUT, job).await {
        Ok(Ok(Some(v))) => express::ok_json(v),
        Ok(Ok(None)) => update_unsupported(),
        _ => express::json(504, &json!({"error": "No answer"})),
    }
}

const RELEASE_REPO_RAW: &str = include_str!("../../../../../release-repo.txt");
const MIN_SWITCH_VERSION: (u64, u64, u64) = (0, 9, 0);
const RELEASES_CACHE_TTL: Duration = Duration::from_secs(5 * 60);
const RELEASES_FORCE_COOLDOWN: Duration = Duration::from_secs(15);
const MAX_RELEASE_NOTES_CHARS: usize = 12_000;

struct ReleasesCache {
    fetched_at: std::time::Instant,
    cached_at_ms: i64,
    releases: Vec<J>,
}

static RELEASES_CACHE: LazyLock<Mutex<Option<ReleasesCache>>> = LazyLock::new(|| Mutex::new(None));

/// Parses plain `major.minor.patch` (optional leading `v`, no pre-release/build suffix).
fn parse_core_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw.trim().strip_prefix('v').unwrap_or(raw.trim());
    let mut parts = trimmed.split('.');
    let parse_part = |part: Option<&str>| -> Option<u64> {
        let p = part?;
        if p.is_empty() || (p.len() > 1 && p.starts_with('0')) || !p.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        p.parse::<u64>().ok()
    };
    let maj = parse_part(parts.next())?;
    let min = parse_part(parts.next())?;
    let pat = parse_part(parts.next())?;
    if parts.next().is_some() {
        return None;
    }
    Some((maj, min, pat))
}

fn parse_github_releases(raw: &[J], repo: &str, min_ver: (u64, u64, u64)) -> Vec<J> {
    let dl_prefix = format!("https://github.com/{repo}/releases/download/");
    let rel_prefix = format!("https://github.com/{repo}/releases/");
    let mut parsed: Vec<((u64, u64, u64), J)> = Vec::new();
    for item in raw {
        if item.get("draft").and_then(J::as_bool).unwrap_or(false)
            || item.get("prerelease").and_then(J::as_bool).unwrap_or(false)
        {
            continue;
        }
        let Some(tag) = item.get("tag_name").and_then(J::as_str).map(str::trim) else {
            continue;
        };
        let Some(ver) = parse_core_semver(tag) else {
            continue;
        };
        if ver < min_ver {
            continue;
        }
        let version = format!("{}.{}.{}", ver.0, ver.1, ver.2);
        let html_url = item
            .get("html_url")
            .and_then(J::as_str)
            .filter(|u| u.starts_with(&rel_prefix))
            .map(str::to_string)
            .unwrap_or_else(|| format!("https://github.com/{repo}/releases/tag/{tag}"));
        let published_at = item
            .get("published_at")
            .and_then(J::as_str)
            .or_else(|| item.get("created_at").and_then(J::as_str))
            .map(str::to_string);
        let notes: String = item
            .get("body")
            .and_then(J::as_str)
            .unwrap_or("")
            .chars()
            .take(MAX_RELEASE_NOTES_CHARS)
            .collect();

        let mut has_updater_manifest = false;
        let mut windows_setup: Option<String> = None;
        let mut macos_dmg: Option<String> = None;
        let mut linux_appimage: Option<String> = None;
        let mut linux_deb: Option<String> = None;
        let mut android_arm64: Option<String> = None;
        let mut android_universal: Option<String> = None;
        let mut android_fallback: Option<String> = None;
        let mut ios_ipa: Option<String> = None;

        if let Some(assets) = item.get("assets").and_then(J::as_array) {
            for asset in assets {
                let Some(name) = asset.get("name").and_then(J::as_str) else { continue };
                let Some(url) = asset
                    .get("browser_download_url")
                    .and_then(J::as_str)
                    .filter(|u| u.starts_with(&dl_prefix))
                else {
                    continue;
                };
                let lower = name.to_ascii_lowercase();
                if lower == "latest.json" {
                    has_updater_manifest = true;
                } else if lower.ends_with("-setup.exe") || lower.ends_with("_x64-setup.exe") {
                    windows_setup.get_or_insert_with(|| url.to_string());
                } else if lower.ends_with(".dmg") {
                    macos_dmg.get_or_insert_with(|| url.to_string());
                } else if lower.ends_with(".appimage") {
                    linux_appimage.get_or_insert_with(|| url.to_string());
                } else if lower.ends_with(".deb") {
                    linux_deb.get_or_insert_with(|| url.to_string());
                } else if lower.ends_with("_arm64.apk") || lower.ends_with("-arm64.apk") {
                    android_arm64.get_or_insert_with(|| url.to_string());
                } else if lower.ends_with("_universal.apk") || lower.ends_with("-universal.apk") {
                    android_universal.get_or_insert_with(|| url.to_string());
                } else if lower.ends_with(".apk") {
                    android_fallback.get_or_insert_with(|| url.to_string());
                } else if lower.ends_with(".ipa") {
                    ios_ipa.get_or_insert_with(|| url.to_string());
                }
            }
        }
        if android_arm64.is_none() {
            android_arm64 = android_fallback;
        }
        parsed.push((
            ver,
            json!({
                "version": version,
                "tag": tag,
                "publishedAt": published_at,
                "notes": notes,
                "url": html_url,
                "hasUpdaterManifest": has_updater_manifest,
                "assets": {
                    "windowsSetup": windows_setup,
                    "macosDmg": macos_dmg,
                    "linuxAppImage": linux_appimage,
                    "linuxDeb": linux_deb,
                    "androidArm64": android_arm64,
                    "androidUniversal": android_universal,
                    "iosIpa": ios_ipa,
                }
            }),
        ));
    }
    parsed.sort_by(|a, b| b.0.cmp(&a.0));
    parsed.into_iter().map(|(_, v)| v).collect()
}

async fn update_releases(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = page_guard(&s, addr, &req, true) {
        return r;
    }
    let force = req
        .uri()
        .query()
        .unwrap_or("")
        .split('&')
        .any(|kv| kv == "force=1" || kv == "force=true");
    let repo = RELEASE_REPO_RAW.trim();
    let platform = if c.platform.is_empty() {
        crate::routes::misc::node_platform().to_string()
    } else {
        c.platform.clone()
    };
    let can_auto_switch = c.bridge.hooks().map(|h| h.supports_version_switch()).unwrap_or(false);
    let current = env!("CARGO_PKG_VERSION").to_string();
    let min_version = format!("{}.{}.{}", MIN_SWITCH_VERSION.0, MIN_SWITCH_VERSION.1, MIN_SWITCH_VERSION.2);

    if let Some(cached) = RELEASES_CACHE.lock_or_recover().as_ref() {
        let ttl = if force { RELEASES_FORCE_COOLDOWN } else { RELEASES_CACHE_TTL };
        if cached.fetched_at.elapsed() < ttl {
            return express::ok_json(json!({
                "current": current,
                "repo": repo,
                "platform": platform,
                "canAutoSwitch": can_auto_switch,
                "minVersion": min_version,
                "cachedAt": cached.cached_at_ms,
                "releases": cached.releases,
            }));
        }
    }

    let api_url = format!("https://api.github.com/repos/{repo}/releases?per_page=30");
    let client = match reqwest::Client::builder()
        .https_only(true)
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(25))
        .user_agent(format!("RisuPost/{current}"))
        .build()
    {
        Ok(cl) => cl,
        Err(e) => return express::json(500, &json!({"error": format!("HTTP client error: {e}")})),
    };
    let resp = match client
        .get(&api_url)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
        .send()
        .await
    {
        Ok(r) => r,
        Err(e) => return express::json(502, &json!({"error": format!("Failed to fetch GitHub releases: {e}")})),
    };
    let status = resp.status();
    if !status.is_success() {
        let code = if status.as_u16() == 403 || status.as_u16() == 429 { "RATE_LIMITED" } else { "UPSTREAM_ERROR" };
        return express::json(
            502,
            &json!({"code": code, "error": format!("GitHub Releases API returned HTTP {}", status.as_u16())}),
        );
    }
    let bytes = match resp.bytes().await {
        Ok(b) => b,
        Err(e) => return express::json(502, &json!({"error": format!("Failed to read GitHub releases: {e}")})),
    };
    let raw: Vec<J> = match serde_json::from_slice(&bytes) {
        Ok(v) => v,
        Err(e) => return express::json(502, &json!({"error": format!("Invalid GitHub releases response: {e}")})),
    };
    let releases = parse_github_releases(&raw, repo, MIN_SWITCH_VERSION);
    let now = crate::auth::now_ms();
    *RELEASES_CACHE.lock_or_recover() = Some(ReleasesCache {
        fetched_at: std::time::Instant::now(),
        cached_at_ms: now,
        releases: releases.clone(),
    });
    express::ok_json(json!({
        "current": current,
        "repo": repo,
        "platform": platform,
        "canAutoSwitch": can_auto_switch,
        "minVersion": min_version,
        "cachedAt": now,
        "releases": releases,
    }))
}

async fn update_install_version(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = desktop_guard(&s, addr, &req) {
        return r;
    }
    let Some(h) = c.bridge.hooks() else { return update_unsupported() };
    let body = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let version = body.get("version").as_str().unwrap_or("").trim().to_string();
    if version.is_empty() || version.len() > 32 || parse_core_semver(&version).is_none() {
        return express::json(400, &json!({"status": "error", "code": "INVALID_VERSION", "message": "Invalid target version"}));
    }
    let (_hold, permit) = InstallPermit::begin();
    let job = tokio::task::spawn_blocking(move || h.update_install_guarded(Some(&version), permit));
    match tokio::time::timeout(PICK_TIMEOUT, job).await {
        Ok(Ok(Some(v))) => express::ok_json(v),
        Ok(Ok(None)) => update_unsupported(),
        _ => express::json(504, &json!({"error": "No answer"})),
    }
}

async fn desktop_prefs_get(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = desktop_guard(&s, addr, &req) {
        return r;
    }
    let Some(h) = c.bridge.hooks() else {
        return express::json(404, &json!({"supported": false}));
    };
    match tokio::task::spawn_blocking(move || h.desktop_prefs_get()).await.ok().flatten() {
        Some(v) => express::ok_json(v),
        None => express::json(404, &json!({"supported": false})),
    }
}

async fn desktop_prefs_set(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = desktop_guard(&s, addr, &req) {
        return r;
    }
    let Some(h) = c.bridge.hooks() else {
        return express::json(404, &json!({"supported": false}));
    };
    let bytes = match axum::body::to_bytes(req.into_body(), 64 * 1024).await {
        Ok(b) => b,
        Err(_) => return express::json(400, &json!({"error": "Invalid request body"})),
    };
    let patch: J = match serde_json::from_slice(&bytes) {
        Ok(v) => v,
        Err(_) => return express::json(400, &json!({"error": "Invalid JSON body"})),
    };
    match tokio::task::spawn_blocking(move || h.desktop_prefs_set(patch)).await {
        Ok(Ok(Some(v))) => express::ok_json(v),
        Ok(Ok(None)) => express::json(404, &json!({"supported": false})),
        Ok(Err(e)) => express::json(500, &json!({"error": e})),
        Err(e) => express::json(500, &json!({"error": e.to_string()})),
    }
}

async fn json_body(req: Request) -> Result<crate::value::Value, Resp> {
    let (parts, b) = req.into_parts();
    Ok(match crate::body::parse_js(&parts.headers, b).await? {
        crate::body::JsBody::Json(v) => v,
        _ => crate::value::Value::Undefined,
    })
}

async fn data_size(c: &Ctx) -> (u64, u64) {
    let now = crate::auth::now_ms();
    if let Some((at, v)) = *c.bridge.size_cache.lock_or_recover() {
        if now - at < SIZE_CACHE_MS {
            return v;
        }
    }
    let dir = c.current.clone();
    let v = tokio::task::spawn_blocking(move || folder_size(&dir)).await.unwrap_or((0, 0));
    *c.bridge.size_cache.lock_or_recover() = Some((now, v));
    v
}

fn pathstr(p: &Path) -> String {
    p.to_string_lossy().into_owned()
}

async fn info(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = page_guard(&s, addr, &req, false) {
        return r;
    }
    let config = c.default.as_deref().map(read_config).unwrap_or_default();
    let (bytes, files) = data_size(&c).await;
    let cur = c.current.clone();
    let free = tokio::task::spawn_blocking(move || free_bytes(&cur)).await.ok().flatten();
    let nonnull = |k: &str| config.get(k).filter(|v| crate::jscoerce::truthy(Some(v))).cloned().unwrap_or(J::Null);
    express::ok_json(json!({
        "platform": if c.platform.is_empty() { crate::routes::misc::node_platform().to_string() } else { c.platform.clone() },
        "dataDir": pathstr(&c.current),
        "defaultDataDir": c.default.as_deref().map(pathstr),
        "isDefault": c.default.as_deref().map(|d| same_path(&c.current, d, c.win)).unwrap_or(true),
        "freeBytes": free,
        "dataBytes": bytes,
        "dataFiles": files,
        "canMove": c.can_move,
        "canPickFolder": c.can_move && c.bridge.shell_connected(),
        "pending": nonnull("pending"),
        "lastResult": nonnull("lastResult"),
    }))
}

fn conflict(code: &str, error: &str, path: Option<&Path>) -> Resp {
    let mut m = Map::new();
    m.insert("code".into(), json!(code));
    m.insert("error".into(), json!(error));
    if let Some(p) = path {
        m.insert("path".into(), json!(pathstr(p)));
    }
    express::json(409, &J::Object(m))
}

async fn data_location(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = page_guard(&s, addr, &req, true) {
        return r;
    }
    if !c.can_move {
        return express::json(404, &json!({"error": "Not supported here"}));
    }
    let body = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let def = c.default.clone().unwrap();
    let c2 = c.clone();
    tokio::task::spawn_blocking(move || data_location_blocking(&c2, &def, &body)).await.unwrap_or_else(|e| express::error(500, e.to_string()))
}

fn data_location_blocking(c: &Ctx, def: &Path, body: &crate::value::Value) -> Resp {
    let mut config = read_config(def);
    let write = |config: &Map<String, J>| write_config(def, config).map_err(|e| express::error(500, e.to_string()));
    if body.get("cancel").truthy() {
        config.insert("pending".into(), J::Null);
        if let Err(r) = write(&config) {
            return r;
        }
        return express::ok_json(json!({"status": "cancelled"}));
    }
    let mode = if body.get("mode").as_str() == Some("use-existing") { "use-existing" } else { "move" };
    let raw = body.get("path").as_str();
    let checked = validate_target(raw, &c.current, Some(def), c.win);
    if !checked.ok {
        if checked.code == Some("SAME") {
            config.insert("pending".into(), J::Null);
            if let Err(r) = write(&config) {
                return r;
            }
            return express::ok_json(json!({"status": "unchanged", "path": checked.path.as_deref().map(pathstr)}));
        }
        let usable = checked.code == Some("HAS_DATA") && mode == "use-existing";
        if !usable {
            return conflict(checked.code.unwrap_or(""), checked.error.as_deref().unwrap_or(""), checked.path.as_deref());
        }
    }
    let target = checked.path.clone().unwrap();
    if mode == "use-existing" && checked.interrupted {
        return conflict("INTERRUPTED", "The folder holds an unfinished copy from an interrupted move, not usable data", Some(&target));
    }
    if mode == "move" && checked.interrupted {
        if let Err(e) = clear_interrupted_move(&target) {
            return conflict("NOT_WRITABLE", &format!("Cannot clear the unfinished copy: {e}"), Some(&target));
        }
        log::info!("[AppShell] Cleared the unfinished copy of an interrupted move in {}", target.display());
    }
    if mode == "use-existing" && !has_risupost_data(&target) {
        return conflict("NO_DATA", "The folder has no RisuPost data", Some(&target));
    }
    if mode == "move" {
        if let Some(err) = probe_writable(&target) {
            return conflict("NOT_WRITABLE", &err, Some(&target));
        }
        let free = free_bytes(&target);
        let (bytes, _) = {
            let now = crate::auth::now_ms();
            let cached = *c.bridge.size_cache.lock_or_recover();
            match cached {
                Some((at, v)) if now - at < SIZE_CACHE_MS => v,
                _ => {
                    let v = folder_size(&c.current);
                    *c.bridge.size_cache.lock_or_recover() = Some((now, v));
                    v
                }
            }
        };
        let needed = (bytes as f64 * 1.1).ceil() as u64 + 64 * 1024 * 1024;
        if let Some(f) = free {
            if f < needed {
                return express::json(
                    409,
                    &json!({"code": "NO_SPACE", "error": "Not enough free space", "path": pathstr(&target), "freeBytes": f, "neededBytes": needed}),
                );
            }
        }
    }
    config.insert("pending".into(), json!({"target": pathstr(&target), "mode": mode, "requestedAt": crate::auth::now_ms()}));
    if let Err(r) = write(&config) {
        return r;
    }
    log::info!("[AppShell] Data folder {mode} to {} scheduled for the next start", target.display());
    express::ok_json(json!({"status": "scheduled", "path": pathstr(&target), "mode": mode}))
}

fn not_connected() -> Resp {
    express::json(503, &json!({"error": "The app shell is not connected"}))
}

async fn pick_folder(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = page_guard(&s, addr, &req, true) {
        return r;
    }
    if !c.can_move || !c.bridge.shell_connected() {
        return not_connected();
    }
    let body = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let title = js_or_empty(body.get("title"));
    let picked: Option<String> = if let Some(h) = c.bridge.hooks() {
        let start = c.current.clone();
        let job = tokio::task::spawn_blocking(move || h.pick_folder(&title, &start));
        match tokio::time::timeout(PICK_TIMEOUT, job).await {
            Ok(Ok(p)) => p.map(|p| pathstr(&p)),
            _ => None,
        }
    } else {
        let id = crate::auth::random_hex(8);
        let (tx, rx) = oneshot::channel();
        c.bridge.pending_picks.lock_or_recover().insert(id.clone(), tx);
        c.bridge.shell_events.push(json!({"id": id, "type": "pick-folder", "title": title, "start": pathstr(&c.current)}));
        let r = tokio::time::timeout(PICK_TIMEOUT, rx).await.ok().and_then(Result::ok).flatten();
        c.bridge.pending_picks.lock_or_recover().remove(&id);
        r
    };
    express::ok_json(json!({"path": picked.filter(|p| !p.is_empty())}))
}

async fn pick_backup(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = desktop_guard(&s, addr, &req) {
        return r;
    }
    let Some(h) = c.bridge.hooks() else {
        return express::json(404, &json!({"supported": false}));
    };
    let body = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let title = js_or_empty(body.get("title"));
    let job = tokio::task::spawn_blocking(move || h.pick_file(&title, "RisuAI Backup", &["bin"]));
    let picked = match tokio::time::timeout(PICK_TIMEOUT, job).await {
        Ok(Ok(p)) => p,
        _ => return express::json(504, &json!({"error": "File picker timed out"})),
    };
    let Some(path) = picked else {
        return express::ok_json(json!({"ok": true, "cancelled": true}));
    };
    let Ok(md) = std::fs::metadata(&path) else {
        return express::json(404, &json!({"error": "Selected backup file could not be read"}));
    };
    if !md.is_file() {
        return express::json(400, &json!({"error": "Selected path is not a file"}));
    }
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "backup.bin".into());
    let size = md.len();
    let token = c.bridge.register_picked_backup(path, size);
    express::ok_json(json!({"ok": true, "cancelled": false, "token": token, "name": name, "size": size}))
}

/// `String(v || '')`.
fn js_or_empty(v: &crate::value::Value) -> String {
    if v.truthy() {
        crate::jsjson::to_js_string(v)
    } else {
        String::new()
    }
}

async fn keep_awake(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = desktop_guard(&s, addr, &req) {
        return r;
    }
    let body = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let on = body.get("on").truthy();
    if let Some(h) = c.bridge.hooks() {
        let _ = tokio::task::spawn_blocking(move || h.set_keep_awake(on)).await;
    }
    express::ok_json(json!({"ok": true, "on": on}))
}

async fn notify(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = page_guard(&s, addr, &req, true) {
        return r;
    }
    if !c.bridge.shell_connected() {
        return not_connected();
    }
    let body = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let t = js_or_empty(body.get("title"));
    let title = crate::jscoerce::slice_utf16(if t.is_empty() { "RisuPost" } else { &t }, 200);
    let text = crate::jscoerce::slice_utf16(&js_or_empty(body.get("body")), 500);
    match c.bridge.hooks() {
        Some(h) => {
            let _ = tokio::task::spawn_blocking(move || h.notify(&title, &text)).await;
        }
        None => c.bridge.shell_events.push(json!({"type": "notify", "title": title, "body": text})),
    }
    express::ok_json(json!({"status": "queued"}))
}

async fn page_events(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = page_guard(&s, addr, &req, true) {
        return r;
    }
    let events = c.bridge.page_events.wait(LONG_POLL).await;
    express::ok_json(json!({"events": events}))
}

async fn open_file_get(
    State(s): State<AppState>,
    axum::Extension(c): Ext,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    AxPath(id): AxPath<String>,
    req: Request,
) -> Resp {
    if let Err(r) = page_guard(&s, addr, &req, true) {
        return r;
    }
    let entry = c.bridge.open_files.lock_or_recover().get(&id).cloned();
    let Some(entry) = entry.filter(|e| e.expires >= crate::auth::now_ms()) else {
        return express::json(404, &json!({"error": "Gone"}));
    };
    c.bridge.open_files.lock_or_recover().remove(&id);
    let file = match tokio::fs::File::open(&entry.path).await {
        Ok(f) => f,
        Err(e) => {
            log::error!("[AppShell] Reading an opened file failed: {e}");
            return express::end(500);
        }
    };
    // Streamed without Content-Length, like Node (its compression middleware
    // drops the length): the express layer compresses it chunk by chunk
    // (express.rs `encode_stream`), so nothing is buffered whole.
    let _ = entry.size;
    let stream = tokio_util_reader(file);
    let mut resp = Response::new(Body::from_stream(stream));
    *resp.status_mut() = StatusCode::OK;
    resp.headers_mut().insert("content-type", HeaderValue::from_static("application/octet-stream"));
    resp
}

fn tokio_util_reader(f: tokio::fs::File) -> impl futures_util::Stream<Item = std::io::Result<bytes::Bytes>> + Send {
    futures_util::stream::unfold(f, |mut f| async move {
        use tokio::io::AsyncReadExt;
        let mut buf = vec![0u8; 256 * 1024];
        match f.read(&mut buf).await {
            Ok(0) => None,
            Ok(n) => {
                buf.truncate(n);
                Some((Ok(bytes::Bytes::from(buf)), f))
            }
            Err(e) => Some((Err(e), f)),
        }
    })
}

async fn shell_events(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = shell_guard(&s, addr, &req) {
        return r;
    }
    struct Poll<'a>(&'a ShellBridge);
    impl Drop for Poll<'_> {
        fn drop(&mut self) {
            self.0.active_polls.fetch_sub(1, Ordering::SeqCst);
            *self.0.last_shell_poll.lock_or_recover() = crate::auth::now_ms();
        }
    }
    *c.bridge.last_shell_poll.lock_or_recover() = crate::auth::now_ms();
    c.bridge.active_polls.fetch_add(1, Ordering::SeqCst);
    let _p = Poll(&c.bridge);
    let events = c.bridge.shell_events.wait(LONG_POLL).await;
    express::ok_json(json!({"events": events}))
}

async fn shell_reply(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = shell_guard(&s, addr, &req) {
        return r;
    }
    let body = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let id = js_or_empty(body.get("id"));
    if let Some(tx) = c.bridge.pending_picks.lock_or_recover().remove(&id) {
        let _ = tx.send(body.get("path").as_str().map(str::to_string));
    }
    express::ok_json(json!({"status": "ok"}))
}

async fn open_files_post(State(s): State<AppState>, axum::Extension(c): Ext, ConnectInfo(addr): ConnectInfo<SocketAddr>, req: Request) -> Resp {
    if let Err(r) = shell_guard(&s, addr, &req) {
        return r;
    }
    let body = match json_body(req).await {
        Ok(b) => b,
        Err(r) => return r,
    };
    let paths: Vec<String> = body.get("paths").as_arr().map(|a| a.iter().take(50).map(|v| v.as_str().map(str::to_string).unwrap_or_default()).collect()).unwrap_or_default();
    let b = c.bridge.clone();
    let accepted = tokio::task::spawn_blocking(move || b.open_files(&paths)).await.unwrap_or(0);
    express::ok_json(json!({"accepted": accepted}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn late_native_confirmation_cannot_start_an_installer() {
        let (request, permit) = InstallPermit::begin();
        drop(request);
        assert!(permit.accept().is_none());

        let (_request, mut permit) = InstallPermit::begin();
        permit.deadline = std::time::Instant::now();
        assert!(permit.accept().is_none());
        drop(_request);

        let (request, permit) = InstallPermit::begin();
        let weak = Arc::downgrade(&request);
        let installer = permit.accept().unwrap();
        drop(request);
        assert!(installing());
        assert!(weak.upgrade().is_some());
        drop(installer);
        assert!(weak.upgrade().is_none());
    }

    fn tmp() -> PathBuf {
        let d = std::env::temp_dir().join(format!("risupost-appshell-{}", crate::auth::random_hex(6)));
        std::fs::create_dir_all(d.join("current").join("save")).unwrap();
        std::fs::write(d.join("current").join("desktop-port"), "16001").unwrap();
        d
    }

    // app-shell.test.ts "target folder validation", case for case.
    #[test]
    fn validation() {
        let win = cfg!(windows);
        let root = tmp();
        let cur = root.join("current");
        let def = root.join("default");
        let v = |p: &Path| validate_target(Some(&pathstr(p)), &cur, Some(&def), win);
        assert!(v(&root.join("new")).ok);
        assert_eq!(validate_target(Some("relative\\dir"), &cur, Some(&def), win).code, Some("INVALID"));
        assert_eq!(validate_target(Some(""), &cur, Some(&def), win).code, Some("INVALID"));
        assert_eq!(v(&cur).code, Some("SAME"));
        assert_eq!(v(&cur.join("inner")).code, Some("NESTED"));
        assert_eq!(v(&root).code, Some("NESTED"));
        std::fs::create_dir_all(root.join("other").join("save")).unwrap();
        assert_eq!(v(&root.join("other")).code, Some("HAS_DATA"));
        std::fs::create_dir_all(root.join("busy")).unwrap();
        std::fs::write(root.join("busy").join("desktop-port"), "x").unwrap();
        assert_eq!(v(&root.join("busy")).code, Some("CONFLICT"));
        std::fs::write(root.join("file.txt"), "x").unwrap();
        assert_eq!(v(&root.join("file.txt")).code, Some("NOT_DIR"));
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::write(root.join("docs").join("notes.txt"), "x").unwrap();
        assert_eq!(v(&root.join("docs")).code, Some("NOT_EMPTY"));
        std::fs::create_dir_all(root.join("blank")).unwrap();
        std::fs::write(root.join("blank").join("desktop.ini"), "x").unwrap();
        assert!(v(&root.join("blank")).ok);
        let half = root.join("half");
        std::fs::create_dir_all(half.join("save")).unwrap();
        std::fs::write(half.join("desktop-port"), "1").unwrap();
        std::fs::write(half.join(MOVING_MARKER), r#"{"entries":["save","desktop-port"]}"#).unwrap();
        let r = v(&half);
        assert!(r.ok && r.interrupted);
        std::fs::write(half.join("notes.txt"), "x").unwrap();
        assert_eq!(v(&half).code, Some("NOT_EMPTY"));
        if win {
            assert_eq!(v(&root.join("CURRENT")).code, Some("SAME"));
        }
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn clears_only_what_the_marker_lists() {
        let root = tmp();
        let half = root.join("half");
        std::fs::create_dir_all(half.join("save").join("sub")).unwrap();
        std::fs::write(half.join("save").join("sub").join("a.bin"), "x").unwrap();
        std::fs::write(half.join("keep.txt"), "keep").unwrap();
        std::fs::write(half.join("data-location.json"), "{}").unwrap();
        std::fs::write(root.join("outside.txt"), "outside").unwrap();
        std::fs::write(half.join(MOVING_MARKER), r#"{"entries":["save","keep.txt/..","..","../outside.txt","data-location.json"]}"#).unwrap();
        clear_interrupted_move(&half).unwrap();
        assert!(!half.join("save").exists());
        assert!(!half.join(MOVING_MARKER).exists());
        assert_eq!(std::fs::read_to_string(half.join("keep.txt")).unwrap(), "keep");
        assert!(half.join("data-location.json").exists());
        assert!(root.join("outside.txt").exists());
        clear_interrupted_move(&root.join("current")).unwrap();
        assert!(root.join("current").join("save").exists());
        let _ = std::fs::remove_dir_all(root);
    }

    #[tokio::test]
    async fn event_queue_delivers_once() {
        let q = EventQueue::default();
        q.push(json!({"type": "notify", "title": "a"}));
        let first = q.wait(Duration::from_millis(50)).await;
        assert_eq!(first.len(), 1);
        assert_eq!(first[0]["type"], "notify");
        assert!(first[0]["id"].is_string());
        let second = q.wait(Duration::from_millis(20)).await;
        assert!(second.is_empty());
    }

    #[tokio::test]
    async fn open_named_file_judges_by_name() {
        let root = tmp();
        let copy = root.join("incoming-1234");
        std::fs::write(&copy, b"card").unwrap();
        let b = bridge(&root.join("named-open"));
        assert!(b.open_named_file(&copy, "Alice.PNG"));
        assert!(b.open_named_file(&copy, "pack.risum"));
        assert!(!b.open_named_file(&copy, "notes.txt"));
        assert!(!b.open_named_file(&copy, "../evil.charx"));
        assert!(!b.open_named_file(Path::new("relative.charx"), "relative.charx"));
        assert!(!b.open_named_file(&root.join("missing"), "missing.charx"));
        let events = b.page_events.wait(Duration::from_millis(50)).await;
        assert_eq!(events.len(), 2);
        assert_eq!(events[0]["name"], "Alice.PNG");
        assert_eq!(events[0]["kind"], "character");
        assert_eq!(events[1]["kind"], "module");
        assert_eq!(events[0]["size"], 4);
        // The path-based form keeps its own rule: no PNGs.
        assert_eq!(b.open_files(&[root.join("x.png").to_string_lossy().into_owned()]), 0);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn parses_github_releases_with_version_floor_and_host_allowlist() {
        let repo = "skylight0331/RisuPost";
        let raw = vec![
            json!({
                "tag_name": "v1.5.1",
                "draft": false,
                "prerelease": false,
                "published_at": "2026-12-26T00:00:00Z",
                "html_url": "https://github.com/skylight0331/RisuPost/releases/tag/v1.5.1",
                "body": "Release 1.5.1",
                "assets": [
                    {"name": "latest.json", "browser_download_url": "https://github.com/skylight0331/RisuPost/releases/download/v1.5.1/latest.json"},
                    {"name": "RisuPost_1.5.1_windows_x64-setup.exe", "browser_download_url": "https://github.com/skylight0331/RisuPost/releases/download/v1.5.1/RisuPost_1.5.1_windows_x64-setup.exe"},
                    {"name": "RisuPost_1.5.1_android_arm64.apk", "browser_download_url": "https://github.com/skylight0331/RisuPost/releases/download/v1.5.1/RisuPost_1.5.1_android_arm64.apk"},
                    {"name": "evil.dmg", "browser_download_url": "https://evil.example/evil.dmg"}
                ]
            }),
            json!({
                "tag_name": "v0.8.9",
                "draft": false,
                "prerelease": false,
                "assets": []
            }),
            json!({
                "tag_name": "v1.6.0-beta.1",
                "draft": false,
                "prerelease": true,
                "assets": []
            }),
            json!({
                "tag_name": "v1.5.0",
                "draft": false,
                "prerelease": false,
                "html_url": "https://evil.example/phish",
                "assets": [
                    {"name": "RisuPost_1.5.0_macos_universal.dmg", "browser_download_url": "https://github.com/skylight0331/RisuPost/releases/download/v1.5.0/RisuPost_1.5.0_macos_universal.dmg"}
                ]
            }),
        ];
        let list = parse_github_releases(&raw, repo, (0, 9, 0));
        assert_eq!(list.len(), 2);
        assert_eq!(list[0]["version"], "1.5.1");
        assert_eq!(list[0]["hasUpdaterManifest"], true);
        assert!(list[0]["assets"]["windowsSetup"].as_str().unwrap().ends_with("-setup.exe"));
        assert!(list[0]["assets"]["androidArm64"].as_str().unwrap().ends_with("_arm64.apk"));
        assert!(list[0]["assets"]["macosDmg"].is_null(), "off-repo download URL must be ignored");
        assert_eq!(list[1]["version"], "1.5.0");
        assert_eq!(list[1]["url"], "https://github.com/skylight0331/RisuPost/releases/tag/v1.5.0");
        assert!(list[1]["assets"]["macosDmg"].as_str().unwrap().ends_with(".dmg"));
    }
}
