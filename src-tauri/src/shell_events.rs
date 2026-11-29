// Native requests from the server, which the window's pages cannot make
// themselves (they are on the server's origin and have no IPC): OS
// notifications, the folder dialog, and files opened with the app.
//
// In-process Rust server (default): the server calls `Hooks` directly
// (risupost_server::app_shell::ShellHooks) and opened files go to its bridge.
//
// Node sidecar (`node-sidecar` feature): this module
// long-polls GET /api/app/shell-events with the shell token instead:
//   { id, type: "notify", title, body }
//   { id, type: "pick-folder", title?, start? } -> POST /api/app/shell-events/reply
// and hands opened files to POST /api/app/open-files.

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

/// The in-process server's side of notify / pick-folder.
#[cfg(not(feature = "node-sidecar"))]
pub struct Hooks(pub AppHandle);

#[cfg(not(feature = "node-sidecar"))]
impl risupost_server::app_shell::ShellHooks for Hooks {
    fn notify(&self, title: &str, body: &str) {
        notify(&self.0, title, body);
    }
    fn pick_folder(&self, title: &str, start: &Path) -> Option<PathBuf> {
        pick_folder(&self.0, title, start)
    }
    fn update_status(&self) -> Option<serde_json::Value> {
        Some(crate::updater::status(&self.0))
    }
    fn update_check(&self, force: bool) -> Option<serde_json::Value> {
        Some(crate::updater::check(&self.0, force))
    }
    fn update_install(&self) -> Option<serde_json::Value> {
        Some(crate::updater::install(&self.0))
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
        .filter(|path| {
            path.is_file()
                && path
                    .extension()
                    .map(|ext| OPENABLE_EXTENSIONS.iter().any(|x| ext.eq_ignore_ascii_case(x)))
                    .unwrap_or(false)
        })
        .collect()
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

/// Node sidecar: the HTTP channel to server/node/app-shell.cjs.
#[cfg(feature = "node-sidecar")]
pub mod http {
    use std::sync::atomic::Ordering;
    use std::thread;
    use std::time::Duration;

    use serde_json::{json, Value};
    use tauri::{AppHandle, Manager};

    use super::Channel;

    pub const SHELL_HEADER: &str = "x-risupost-shell";

    fn agent() -> ureq::Agent {
        ureq::AgentBuilder::new()
            .timeout_connect(Duration::from_secs(5))
            .timeout_read(Duration::from_secs(60))
            .build()
    }

    /// Starts polling once the server listens at `origin`.
    pub fn start(app: &AppHandle, origin: String) {
        let token = app.state::<Channel>().token.clone();
        let files_origin = origin.clone();
        super::connect(
            app,
            Box::new(move |paths| {
                agent()
                    .post(&format!("{files_origin}/api/app/open-files"))
                    .set(SHELL_HEADER, &token)
                    .send_json(json!({ "paths": paths }))
                    .is_ok()
            }),
        );
        let app = app.clone();
        thread::spawn(move || poll(app, origin));
    }

    fn poll(app: AppHandle, origin: String) {
        let agent = agent();
        let url = format!("{origin}/api/app/shell-events");
        let mut failures = 0u32;
        loop {
            let channel = app.state::<Channel>();
            if channel.stopping.load(Ordering::SeqCst) {
                return;
            }
            match agent.get(&url).set(SHELL_HEADER, &channel.token).call() {
                Ok(response) => {
                    failures = 0;
                    let body: Value = response.into_json().unwrap_or(Value::Null);
                    if let Some(events) = body.get("events").and_then(Value::as_array) {
                        for event in events {
                            handle(&app, &origin, event);
                        }
                    }
                }
                // A server without the app shell module.
                Err(ureq::Error::Status(404, _)) => return,
                Err(_) => {
                    failures = failures.saturating_add(1);
                    thread::sleep(Duration::from_secs(if failures > 5 { 10 } else { 2 }));
                }
            }
        }
    }

    fn handle(app: &AppHandle, origin: &str, event: &Value) {
        let text = |key: &str| event.get(key).and_then(Value::as_str).unwrap_or("").to_string();
        match event.get("type").and_then(Value::as_str) {
            Some("notify") => super::notify(app, &text("title"), &text("body")),
            Some("pick-folder") => {
                let app = app.clone();
                let origin = origin.to_string();
                let (id, title, start) = (text("id"), text("title"), text("start"));
                thread::spawn(move || {
                    let picked = super::pick_folder(&app, &title, std::path::Path::new(&start))
                        .map(|path| path.to_string_lossy().into_owned());
                    let token = app.state::<Channel>().token.clone();
                    let _ = agent()
                        .post(&format!("{origin}/api/app/shell-events/reply"))
                        .set(SHELL_HEADER, &token)
                        .send_json(json!({ "id": id, "path": picked }));
                });
            }
            _ => {}
        }
    }
}
