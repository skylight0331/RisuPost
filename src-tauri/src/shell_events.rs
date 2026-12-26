// Native requests from the server, which the window's pages cannot make
// themselves (they are on the server's origin and have no IPC): OS
// notifications, the folder dialog, and files opened with the app.
//
// The in-process Rust server calls `Hooks` directly
// (risupost_server::app_shell::ShellHooks) and opened files go to its bridge.
// (The 0.3 Node sidecar long-polled /api/app/shell-events instead; that
// build was removed in 0.9.0.)

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tauri::{AppHandle, Manager, UserAttentionType};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;

pub const OPENABLE_EXTENSIONS: [&str; 3] = ["charx", "risum", "risup"];

/// Whether the main window has focus, kept by its Focused events (main.rs).
/// `notify` runs on a server thread; asking the window would wait on the UI
/// thread, which can be busy or, while quitting, waiting on the server.
pub static WINDOW_FOCUSED: AtomicBool = AtomicBool::new(false);

/// Hands opened files to the running server; false = try again later.
pub type FileSink = Box<dyn Fn(&[String]) -> bool + Send + Sync>;

pub struct Channel {
    pub token: String,
    pub stopping: AtomicBool,
    pub pending_files: Mutex<Vec<PathBuf>>,
    sink: Mutex<Option<FileSink>>,
}

impl Channel {
    pub fn new(token: String) -> Self {
        Channel {
            token,
            stopping: AtomicBool::new(false),
            pending_files: Mutex::new(Vec::new()),
            sink: Mutex::new(None),
        }
    }
}

/// Called once the server is up; delivers files queued before that.
pub fn connect(app: &AppHandle, sink: FileSink) {
    let channel = app.state::<Channel>();
    *channel.sink.lock().unwrap() = Some(sink);
    flush_files(&channel);
}

/// Shows an OS notification unless the window is in front. Clicking a toast
/// starts the app again, which single-instance turns into focusing this window.
pub fn notify(app: &AppHandle, title: &str, body: &str) {
    if let Some(window) = app.get_webview_window("main") {
        // A minimized or hidden window has lost focus too.
        if WINDOW_FOCUSED.load(Ordering::SeqCst) {
            log::info!("[Shell] Notification skipped: the window is in front");
            return;
        }
        let _ = window.request_user_attention(Some(UserAttentionType::Informational));
    }
    let shown = app
        .notification()
        .builder()
        .title(if title.is_empty() { "RisuPost" } else { title })
        .body(body)
        .show();
    match shown {
        Ok(()) => log::info!("[Shell] Notification shown"),
        Err(e) => log::warn!("[Shell] Notification failed: {e}"),
    }
}

/// Native folder dialog over the main window (blocks the calling thread).
pub fn pick_folder(app: &AppHandle, title: &str, start: &Path) -> Option<PathBuf> {
    let mut dialog = app.dialog().file();
    if !title.is_empty() {
        dialog = dialog.set_title(title);
    }
    if start.is_dir() {
        dialog = dialog.set_directory(start);
    }
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    dialog.blocking_pick_folder().and_then(|path| path.into_path().ok())
}

/// Native file dialog over the main window (blocks the calling thread).
pub fn pick_file(app: &AppHandle, title: &str, filter_name: &str, exts: &[&str]) -> Option<PathBuf> {
    let mut dialog = app.dialog().file();
    if !title.is_empty() {
        dialog = dialog.set_title(title);
    }
    if !exts.is_empty() {
        dialog = dialog.add_filter(if filter_name.is_empty() { "Files" } else { filter_name }, exts);
    }
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.set_parent(&window);
    }
    dialog.blocking_pick_file().and_then(|path| path.into_path().ok())
}

/// Keeps the desktop display and system awake on demand (per-device toggle).
pub fn set_keep_awake(on: bool) {
    #[cfg(windows)]
    {
        use std::sync::{mpsc, OnceLock};
        const ES_CONTINUOUS: u32 = 0x8000_0000;
        const ES_SYSTEM_REQUIRED: u32 = 0x0000_0001;
        const ES_DISPLAY_REQUIRED: u32 = 0x0000_0002;
        #[link(name = "kernel32")]
        extern "system" {
            fn SetThreadExecutionState(es_flags: u32) -> u32;
        }
        static TX: OnceLock<mpsc::Sender<bool>> = OnceLock::new();
        let tx = TX.get_or_init(|| {
            let (tx, rx) = mpsc::channel::<bool>();
            let _ = std::thread::Builder::new()
                .name("risupost-keep-awake".into())
                .spawn(move || {
                    while let Ok(enable) = rx.recv() {
                        let flags = if enable {
                            ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED
                        } else {
                            ES_CONTINUOUS
                        };
                        unsafe {
                            let _ = SetThreadExecutionState(flags);
                        }
                    }
                    unsafe {
                        let _ = SetThreadExecutionState(ES_CONTINUOUS);
                    }
                });
            tx
        });
        let _ = tx.send(on);
    }
    #[cfg(target_os = "macos")]
    {
        use std::process::{Child, Command};
        static CAFFEINATE: Mutex<Option<Child>> = Mutex::new(None);
        let mut guard = CAFFEINATE.lock().unwrap_or_else(|e| e.into_inner());
        if on {
            if guard.is_none() {
                let pid = std::process::id().to_string();
                if let Ok(child) = Command::new("/usr/bin/caffeinate")
                    .args(["-di", "-w", &pid])
                    .spawn()
                {
                    *guard = Some(child);
                }
            }
        } else if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        let _ = on;
    }
}

/// The in-process server's side of notify / pick-folder.
pub struct Hooks(pub AppHandle);

impl risupost_server::app_shell::ShellHooks for Hooks {
    fn set_keep_awake(&self, on: bool) {
        set_keep_awake(on);
    }
    fn supports_phone_windows(&self) -> bool {
        cfg!(any(windows, target_os = "linux")) && !cfg!(feature = "update-test")
    }
    fn open_phone_window(
        &self, phone: risupost_server::app_shell::PhoneWindow,
    ) -> risupost_server::app_shell::PhoneWindowResult {
        crate::phone_window::open(&self.0, phone)
    }
    fn notify(&self, title: &str, body: &str) {
        notify(&self.0, title, body);
    }
    fn pick_folder(&self, title: &str, start: &Path) -> Option<PathBuf> {
        pick_folder(&self.0, title, start)
    }
    fn pick_file(&self, title: &str, filter_name: &str, exts: &[&str]) -> Option<PathBuf> {
        pick_file(&self.0, title, filter_name, exts)
    }
    #[cfg(windows)]
    fn update_status(&self) -> Option<serde_json::Value> {
        Some(crate::updater::status(&self.0))
    }
    #[cfg(windows)]
    fn update_check(&self, force: bool) -> Option<serde_json::Value> {
        Some(crate::updater::check(&self.0, force))
    }
    #[cfg(windows)]
    fn update_install_guarded(
        &self,
        version: Option<&str>,
        permit: risupost_server::app_shell::InstallPermit,
    ) -> Option<serde_json::Value> {
        Some(match version {
            Some(v) => crate::updater::install_version(&self.0, v, permit),
            None => crate::updater::install(&self.0, permit),
        })
    }
    #[cfg(windows)]
    fn supports_version_switch(&self) -> bool {
        true
    }
    fn desktop_prefs_get(&self) -> Option<serde_json::Value> {
        let prefs = self.0.try_state::<crate::desktop_prefs::PrefsState>()?.current();
        serde_json::to_value(prefs).ok()
    }
    fn desktop_prefs_set(&self, patch: serde_json::Value) -> Result<Option<serde_json::Value>, String> {
        let Some(state) = self.0.try_state::<crate::desktop_prefs::PrefsState>() else {
            return Ok(None);
        };
        let next = state.update(&patch)?;
        serde_json::to_value(next).map(Some).map_err(|e| e.to_string())
    }
}

/// Files the app was started with, or that a second launch passed on.
pub fn openable_files<I: IntoIterator<Item = String>>(args: I, cwd: &Path) -> Vec<PathBuf> {
    args.into_iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .map(|arg| {
            let path = PathBuf::from(&arg);
            if path.is_absolute() { path } else { cwd.join(path) }
        })
        .filter(|path| is_openable_file(path))
        .collect()
}

/// Finder delivers file URLs on launch and while the app is open.
#[cfg(any(target_os = "macos", test))]
pub fn finder_files(urls: &[tauri::Url]) -> Vec<PathBuf> {
    urls.iter()
        .filter(|url| url.scheme() == "file" && !url.has_host())
        .filter_map(|url| url.to_file_path().ok())
        .filter(|path| is_openable_file(path))
        .collect()
}

fn is_openable_file(path: &Path) -> bool {
    path.extension()
        .is_some_and(|ext| OPENABLE_EXTENSIONS.iter().any(|x| ext.eq_ignore_ascii_case(x)))
        && path.is_file()
}

pub fn queue_files(app: &AppHandle, files: Vec<PathBuf>) {
    if files.is_empty() {
        return;
    }
    let channel = app.state::<Channel>();
    channel.pending_files.lock().unwrap().extend(files);
    let app = app.clone();
    std::thread::spawn(move || flush_files(&app.state::<Channel>()));
}

/// Hands queued files to the server once it is up; the page asks before importing.
fn flush_files(channel: &Channel) {
    let sink = channel.sink.lock().unwrap();
    let Some(sink) = sink.as_ref() else {
        return;
    };
    let files: Vec<PathBuf> = std::mem::take(&mut *channel.pending_files.lock().unwrap());
    if files.is_empty() {
        return;
    }
    let paths: Vec<String> = files.iter().map(|p| p.to_string_lossy().into_owned()).collect();
    if !sink(&paths) {
        channel.pending_files.lock().unwrap().extend(files);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tauri::Url;

    #[test]
    fn finder_decodes_local_documents_and_uses_the_desktop_allowlist() {
        let root = std::env::temp_dir().join(format!("risupost-finder-{}", std::process::id()));
        fs::create_dir(&root).unwrap();
        let card = root.join("테스트 #1.CHARX");
        let other = root.join("other.txt");
        fs::write(&card, b"card").unwrap();
        fs::write(&other, b"other").unwrap();
        let selected = finder_files(&[
            Url::from_file_path(&card).unwrap(),
            Url::from_file_path(&other).unwrap(),
            Url::from_file_path(root.join("missing.risum")).unwrap(),
            Url::parse("https://example.invalid/card.charx").unwrap(),
            Url::parse("file://remote/preset.risup").unwrap(),
        ]);
        fs::remove_file(&other).unwrap();
        fs::remove_file(&card).unwrap();
        fs::remove_dir(&root).unwrap();
        assert_eq!(selected, [card]);
    }
}

