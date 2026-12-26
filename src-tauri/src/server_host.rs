// Runs the server for the window: the Rust server (server/rust/crates/server)
// inside this process, `risupost_server::start(Config)` on its own thread and
// runtime; quitting calls `ServerHandle::shutdown` (pending saves flushed, WAL
// truncated). The server log goes to <data>/logs/server.log.
//
// (Up to 0.8 a `node-sidecar` build could run the 0.3 layout, a bundled
// node.exe; the Node server was removed in 0.9.0.)

use std::fs::{self, File, OpenOptions};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Manager};

use crate::plain;

// The server flushes pending saves on shutdown; give it time before giving up.
const SHUTDOWN_TIMEOUT: Duration = Duration::from_secs(20);
const LOG_ROTATE_BYTES: u64 = 5 * 1024 * 1024;

pub struct Launch<'a> {
    pub data_dir: &'a Path,
    /// Where data-location.json lives (the app data directory).
    pub default_dir: &'a Path,
    pub port: u16,
    pub shell_token: &'a str,
}

#[derive(Default)]
pub struct Host {
    running: Mutex<Option<imp::Running>>,
}

/// Starts the server and returns once it accepts connections on `launch.port`.
pub fn start(app: &AppHandle, launch: Launch) -> Result<(), String> {
    let running = imp::start(app, &launch)?;
    *app.state::<Host>().running.lock().unwrap() = Some(running);
    Ok(())
}

/// Stops the server, waiting for it to write pending data.
pub fn stop(app: &AppHandle) {
    let running = app.state::<Host>().running.lock().unwrap().take();
    if let Some(running) = running {
        running.stop();
    }
}

/// Opens <data>/logs/server.log for appending (rotated past 5 MiB).
fn open_log(data_dir: &Path) -> Result<File, String> {
    let log_dir = data_dir.join("logs");
    fs::create_dir_all(&log_dir).map_err(|e| format!("Cannot create {}: {e}", log_dir.display()))?;
    let log_path = log_dir.join("server.log");
    if fs::metadata(&log_path).map(|m| m.len() > LOG_ROTATE_BYTES).unwrap_or(false) {
        let _ = fs::rename(&log_path, log_dir.join("server.previous.log"));
    }
    OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .map_err(|e| format!("Cannot open {}: {e}", log_path.display()))
}

/// The folder holding dist.zip or dist/: the first `markers` file found there
/// decides.
fn app_root(app: &AppHandle, markers: &[&str]) -> Option<PathBuf> {
    if let Ok(resources) = app.path().resource_dir() {
        let root = plain(resources).join("app");
        if markers.iter().any(|marker| root.join(marker).is_file()) {
            return Some(root);
        }
    }
    // Development: the checkout (or RISUPOST_DEV_APP_ROOT, a preview build laid
    // out like it).
    #[cfg(debug_assertions)]
    {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let root = std::env::var_os("RISUPOST_DEV_APP_ROOT")
            .map(PathBuf::from)
            .or_else(|| manifest_dir.parent().map(Path::to_path_buf))?;
        if root.join("dist/index.html").is_file() {
            return Some(root);
        }
    }
    None
}

mod imp {
    use std::collections::HashMap;
    use std::sync::Arc;

    use risupost_server::{app_shell, AppZip, Config, ServerHandle};
    use tauri::AppHandle;

    use super::{Launch, SHUTDOWN_TIMEOUT};
    use crate::shell_events;

    const DIST_ZIP: &str = "dist.zip";
    /// app/dist/<FOLDER_STAMP> = the app version that folder belongs to.
    const FOLDER_STAMP: &str = "risupost-app-version.txt";
    const DAMAGED: &str = "The app files are damaged or missing. Reinstall RisuPost; your data is not affected.";

    pub struct Running(ServerHandle);

    impl Running {
        pub fn stop(self) {
            if !self.0.shutdown(SHUTDOWN_TIMEOUT) {
                log::warn!("[Shell] The server did not finish shutting down in time");
            }
        }
    }

    pub fn start(app: &AppHandle, launch: &Launch) -> Result<Running, String> {
        let app_root = super::app_root(app, &[DIST_ZIP, "dist/index.html"]).ok_or("The bundled app files are missing.")?;
        let log = super::open_log(launch.data_dir)?;
        // Linux inherits stderr from the launcher. Only the Windows GUI
        // subsystem needs a replacement handle.
        #[cfg(windows)]
        panics_to_log(&log)?;
        risupost_server::logging::init_with(Box::new(log));
        let app_zip = dist_zip(&app_root);
        let has_folder = folder_is_ours(app, &app_root);
        if app_zip.is_none() && !has_folder {
            return Err(DAMAGED.into());
        }

        // Everything the 0.3 Node sidecar got through its environment, as fields.
        // The process environment still reaches `env` for the tuning knobs
        // (RISUPOST_LOG, POCKETRISU_*_MS ...), as it did for the sidecar.
        let mut env: HashMap<String, String> = std::env::vars().collect();
        // Only install the authenticated, shell-only control. The HTTPS
        // listener is created on an explicitly chosen private IP on demand.
        env.insert("RISUPOST_MOBILE_BROWSER".into(), "1".into());
        let mut cfg = Config::from_map(env, launch.data_dir.to_path_buf());
        cfg.port = launch.port;
        cfg.host = Some("127.0.0.1".into());
        cfg.app_root = app_root;
        cfg.shell_token = launch.shell_token.to_string();
        cfg.default_data_dir = Some(launch.default_dir.to_path_buf());
        cfg.shell_platform = std::env::consts::OS.into();
        // Not a PocketRisu release: no update channel, no cloudflared tunnel.
        cfg.update_check = false;
        cfg.tunnel_disabled = true;
        cfg.exit_on_stdin_close = false;
        cfg.app_zip = app_zip;

        let bridge = app_shell::bridge(&cfg.data_dir);
        bridge.set_hooks(Arc::new(shell_events::Hooks(app.clone())));
        let from_zip = cfg.app_zip.is_some();
        let mut handle = match risupost_server::start(cfg.clone()) {
            Ok(h) => h,
            Err(e) if from_zip && has_folder => {
                log::error!("[Shell] Cannot start with {DIST_ZIP} ({e}); falling back to the dist folder");
                cfg.app_zip = None;
                risupost_server::start(cfg.clone()).map_err(|e2| format!("The server did not start: {e2}"))?
            }
            Err(e) => return Err(format!("The server did not start: {e}")),
        };
        let from_zip = cfg.app_zip.is_some();
        if handle.port != launch.port {
            log::warn!("[Shell] The server listens on {} instead of {}", handle.port, launch.port);
        }
        // The page must actually load: a zip that opened but serves no page
        // (a wrong offset or layout) falls back to the dist folder.
        if let Err(e) = serves_page(handle.port) {
            if !from_zip || !has_folder {
                let _ = handle.shutdown(SHUTDOWN_TIMEOUT);
                log::error!("[Shell] The app page does not load: {e}");
                return Err(DAMAGED.into());
            }
            log::error!("[Shell] The app page does not load from {DIST_ZIP} ({e}); using the dist folder");
            if !handle.shutdown(SHUTDOWN_TIMEOUT) {
                return Err("The server did not restart in time.".into());
            }
            cfg.app_zip = None;
            handle = risupost_server::start(cfg).map_err(|e| format!("The server did not start: {e}"))?;
            serves_page(handle.port).map_err(|e| {
                log::error!("[Shell] The app page does not load: {e}");
                DAMAGED.to_string()
            })?;
        }
        shell_events::connect(
            app,
            Box::new(move |paths| {
                bridge.open_files(paths);
                true
            }),
        );
        Ok(Running(handle))
    }

    /// `GET /` on loopback answers 200 with an HTML page.
    fn serves_page(port: u16) -> Result<(), String> {
        use std::io::{Read, Write};
        use std::net::{Ipv4Addr, SocketAddr, TcpStream};
        use std::time::Duration;
        let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
        let mut stream = TcpStream::connect_timeout(&address, Duration::from_secs(5)).map_err(|e| e.to_string())?;
        stream.set_read_timeout(Some(Duration::from_secs(10))).map_err(|e| e.to_string())?;
        stream
            .write_all(b"GET / HTTP/1.1
Host: 127.0.0.1
Accept-Encoding: identity
Connection: close

")
            .map_err(|e| e.to_string())?;
        let mut reply = Vec::new();
        stream.take(256 * 1024).read_to_end(&mut reply).map_err(|e| e.to_string())?;
        let text = String::from_utf8_lossy(&reply);
        let status = text.lines().next().unwrap_or("").to_string();
        if !status.starts_with("HTTP/1.1 200") {
            return Err(format!("GET / answered {status:?}"));
        }
        if !text.to_ascii_lowercase().contains("<html") {
            return Err("GET / answered without an HTML page".into());
        }
        Ok(())
    }

    /// The bundle ships the SPA as one zip (scripts/prepare-bundle.mjs); the
    /// server reads it in place, no unpacking. A missing or unreadable zip
    /// falls back to an app/dist folder (development runs use the checkout's).
    /// Whether app/dist may stand in for dist.zip. A release bundle ships no
    /// folder, so one found there is normally what a 0.3 install left behind
    /// (its installer only adds files): its old pages must never be served.
    /// It counts only with a FOLDER_STAMP naming this exact app version.
    /// Development runs serve the checkout's dist/ as they are.
    fn folder_is_ours(app: &AppHandle, app_root: &std::path::Path) -> bool {
        let dist = app_root.join("dist");
        if !dist.join("index.html").is_file() {
            return false;
        }
        if cfg!(debug_assertions) {
            return true;
        }
        let version = app.package_info().version.to_string();
        let stamp = std::fs::read_to_string(dist.join(FOLDER_STAMP)).unwrap_or_default();
        if stamp.trim() == version {
            return true;
        }
        log::warn!("[Shell] Ignoring {}: not the app files of {version}", dist.display());
        false
    }

    fn dist_zip(app_root: &std::path::Path) -> Option<AppZip> {
        let path = app_root.join(DIST_ZIP);
        if !path.is_file() {
            return None;
        }
        // Over loopback, CPU matters more than bytes: deflated entries go out
        // as gzip as they are stored, even to a client that takes br.
        // Avoid parsing the zip central directory twice; risupost_server::start
        // validates it once and start() falls back to dist/ on error.
        Some(AppZip { path, offset: 0, length: None, prefer_gzip: true })
    }

    /// A panic (one request's bug; see Cargo.toml `panic`) prints to stderr,
    /// which this GUI process does not have: point it at logs/server.log too.
    #[cfg(windows)]
    fn panics_to_log(log: &std::fs::File) -> Result<(), String> {
        use std::os::windows::io::IntoRawHandle;
        const STD_ERROR_HANDLE: u32 = -12i32 as u32;
        #[link(name = "kernel32")]
        extern "system" {
            fn SetStdHandle(which: u32, handle: *mut std::ffi::c_void) -> i32;
        }
        let err = log.try_clone().map_err(|e| e.to_string())?;
        // The handle stays open for the life of the process.
        unsafe {
            SetStdHandle(STD_ERROR_HANDLE, err.into_raw_handle());
        }
        Ok(())
    }
}

