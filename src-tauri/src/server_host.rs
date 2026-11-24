// Runs the server for the window. Two builds, one interface:
//
//  - default: the Rust server (server/rust/crates/server) inside this process,
//    `risupost_server::start(Config)` on its own thread and runtime; quitting
//    calls `ServerHandle::shutdown` (pending saves flushed, WAL truncated).
//  - `node-sidecar` feature (Cargo.toml; RISUPOST_BUNDLE_NODE=1):
//    the 0.3 layout, `node.exe server-main.cjs` as a child process; quitting
//    closes its stdin (sidecar/server-main.cjs flushes and exits).
//
// Both write the server log to <data>/logs/server.log.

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

/// The folder holding dist.zip or dist/ (and, for the sidecar, server/ and
/// node_modules/): the first `markers` file found there decides.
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

#[cfg(not(feature = "node-sidecar"))]
mod imp {
    use std::collections::HashMap;
    use std::sync::Arc;

    use risupost_server::{app_shell, statics_zip::ZipIndex, AppZip, Config, ServerHandle};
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
        panics_to_log(&log)?;
        risupost_server::logging::init_with(Box::new(log));
        let app_zip = dist_zip(&app_root);
        let has_folder = folder_is_ours(app, &app_root);
        if app_zip.is_none() && !has_folder {
            return Err(DAMAGED.into());
        }

        // Everything the Node sidecar got through its environment, as fields.
        // The process environment still reaches `env` for the tuning knobs
        // (RISUPOST_LOG, POCKETRISU_*_MS ...), as it did for the sidecar.
        let env: HashMap<String, String> = std::env::vars().collect();
        let mut cfg = Config::from_map(env, launch.data_dir.to_path_buf());
        cfg.port = launch.port;
        cfg.host = Some("127.0.0.1".into());
        cfg.app_root = app_root;
        cfg.shell_token = launch.shell_token.to_string();
        cfg.default_data_dir = Some(launch.default_dir.to_path_buf());
        cfg.shell_platform = "windows".into();
        // Not a PocketRisu release: no update channel, no cloudflared tunnel.
        cfg.update_check = false;
        cfg.tunnel_disabled = true;
        cfg.exit_on_stdin_close = false;
        cfg.app_zip = app_zip;

        let bridge = app_shell::bridge(&cfg.data_dir);
        bridge.set_hooks(Arc::new(shell_events::Hooks(app.clone())));
        let from_zip = cfg.app_zip.is_some();
        let mut handle = risupost_server::start(cfg.clone()).map_err(|e| format!("The server did not start: {e}"))?;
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
        let zip = AppZip { path, offset: 0, length: None, prefer_gzip: true };
        match ZipIndex::open(&zip) {
            Ok(_) => Some(zip),
            Err(e) => {
                log::error!("[Shell] Cannot read {}: {e}; trying the dist folder", zip.path.display());
                None
            }
        }
    }

    /// A panic (one request's bug; see Cargo.toml `panic`) prints to stderr,
    /// which this GUI process does not have: point it at logs/server.log too.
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

#[cfg(feature = "node-sidecar")]
mod imp {
    use std::net::{Ipv4Addr, SocketAddr, TcpStream};
    use std::path::PathBuf;
    use std::process::{Child, Command, Stdio};
    use std::thread;
    use std::time::{Duration, Instant};

    use tauri::AppHandle;

    use super::{Launch, SHUTDOWN_TIMEOUT};

    const STARTUP_TIMEOUT: Duration = Duration::from_secs(120);

    pub struct Running(Child);

    impl Running {
        pub fn stop(mut self) {
            drop(self.0.stdin.take());
            let deadline = Instant::now() + SHUTDOWN_TIMEOUT;
            while Instant::now() < deadline {
                match self.0.try_wait() {
                    Ok(Some(_)) => return,
                    Ok(None) => thread::sleep(Duration::from_millis(50)),
                    Err(_) => break,
                }
            }
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    pub fn start(app: &AppHandle, launch: &Launch) -> Result<Running, String> {
        let app_root = super::app_root(app, &["server/node/server.cjs"]).ok_or("The bundled server files are missing.")?;
        let (node, entry) = if app_root.join("server-main.cjs").is_file() {
            (app_root.join("bin").join("node.exe"), app_root.join("server-main.cjs"))
        } else {
            // Development checkout: the Node on PATH.
            (PathBuf::from("node.exe"), PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("sidecar/server-main.cjs"))
        };
        let log = super::open_log(launch.data_dir)?;
        let log_err = log.try_clone().map_err(|e| e.to_string())?;
        let mut command = Command::new(&node);
        command
            .arg(&entry)
            // The server keeps save/ and backups/ under its working directory.
            .current_dir(launch.data_dir)
            .env("PORT", launch.port.to_string())
            .env("POCKETRISU_HOST", "127.0.0.1")
            .env("POCKETRISU_APP_ROOT", &app_root)
            .env("POCKETRISU_SHELL_TOKEN", launch.shell_token)
            // Where data-location.json lives (server/node/app-shell.cjs).
            .env("RISUPOST_DEFAULT_DATA_DIR", launch.default_dir)
            .env("RISUPOST_SHELL_PLATFORM", "windows")
            // This app is not a PocketRisu release; its update channel does not apply.
            .env("RISU_UPDATE_CHECK", "false")
            .env("RISU_TUNNEL_DISABLED", "true")
            // Closing this pipe is the shutdown signal (see sidecar/server-main.cjs).
            .stdin(Stdio::piped())
            .stdout(Stdio::from(log))
            .stderr(Stdio::from(log_err));
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        let mut child = command.spawn().map_err(|e| format!("Cannot start {}: {e}", node.display()))?;

        let address = SocketAddr::from((Ipv4Addr::LOCALHOST, launch.port));
        let started = Instant::now();
        loop {
            if TcpStream::connect_timeout(&address, Duration::from_millis(300)).is_ok() {
                break;
            }
            match child.try_wait() {
                Ok(Some(status)) => return Err(format!("The server exited during startup ({status}).")),
                Err(e) => return Err(format!("Cannot watch the server process: {e}")),
                Ok(None) => {}
            }
            if started.elapsed() > STARTUP_TIMEOUT {
                Running(child).stop();
                return Err("The server did not start listening in time.".into());
            }
            thread::sleep(Duration::from_millis(150));
        }
        crate::shell_events::http::start(app, format!("http://127.0.0.1:{}", launch.port));
        Ok(Running(child))
    }
}
