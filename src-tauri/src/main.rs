// Desktop shell: runs the RisuPost server bound to loopback (in this process,
// see server_host.rs), with its data in the app
// data directory (or a folder the user chose, see data_location.rs), and shows
// its UI in a window. Pages never use IPC; native requests go through the
// server (shell_events.rs).

#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod data_location;
mod desktop_prefs;
mod phone_window;
mod server_host;
mod shell_events;
mod tray;
#[cfg(windows)]
mod updater;
#[cfg(windows)]
mod webview_watch;

use std::fs;
use std::net::{Ipv4Addr, TcpListener};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use std::thread;
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

use data_location::{Config, LastResult, Step};

const DEFAULT_PORT: u16 = 16001;
const PORT_CANDIDATES: u16 = 20;

/// Windows Win32 window class name for the main window.
/// Tauri/tao defaults to the generic `"Window Class"`, which causes OBS Studio's
/// Automatic window capture to fall back to BitBlt (producing a blank/glitched
/// WebView2 frame) and collides with other Tauri apps in window matching.
/// Including `"Chrome"` matches OBS's `wgc_partial_match_classes` so Automatic
/// mode selects Windows Graphics Capture (WGC), while the `RisuPost_` prefix
/// keeps the class unique to this app.
#[cfg(windows)]
const WINDOW_CLASSNAME: &str = "RisuPost_Chrome_WidgetWin_1";

/// WebView2 flags for reliable audio playback and OBS audio capture on Windows:
///  - `AudioServiceOutOfProcess` disabled: keeps WASAPI audio in the direct
///    `msedgewebview2.exe` child process instead of a detached/sandboxed
///    AudioService utility subprocess, improving OBS process-tree audio capture.
///  - `autoplay-policy=no-user-gesture-required`: matches Android's
///    `mediaPlaybackRequiresUserGesture = false` so TTS/SFX/plugin audio plays
///    without being silently blocked.
#[cfg(windows)]
const BASE_BROWSER_ARGS: &str = "--disable-features=AudioServiceOutOfProcess --autoplay-policy=no-user-gesture-required";

/// Update test builds only (`update-test`, test identifier; build.rs): nothing
/// may leave the machine while they run, including after the installer
/// restarted them (a fresh environment): the server's outgoing requests go to
/// a dead proxy, the window's to nowhere but loopback. Not in other builds.
#[cfg(feature = "update-test")]
const TEST_BROWSER_ARGS: &str = "--host-resolver-rules=\"MAP * ~NOTFOUND, EXCLUDE 127.0.0.1\" --remote-debugging-port=9334";

#[cfg(windows)]
fn browser_args() -> String {
    #[cfg(feature = "update-test")]
    {
        format!("{BASE_BROWSER_ARGS} {TEST_BROWSER_ARGS}")
    }
    #[cfg(not(feature = "update-test"))]
    {
        BASE_BROWSER_ARGS.to_string()
    }
}

#[cfg(feature = "update-test")]
fn isolate_test_build() {
    for key in ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"] {
        std::env::set_var(key, "http://127.0.0.1:9");
    }
    std::env::set_var("NO_PROXY", "127.0.0.1");
    std::env::set_var("no_proxy", "127.0.0.1");
}

fn main() {
    #[cfg(feature = "update-test")]
    isolate_test_build();
    let shell_token = random_token().expect("random token");
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(window) = app.get_webview_window("main").or_else(|| phone_window::current(app)) {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            let files = shell_events::openable_files(args, Path::new(&cwd));
            shell_events::queue_files(app, files);
        }))
        // The native navigation and popup handlers below open external links.
        // The plugin's default click interceptor would cancel target="_blank"
        // first, then try to invoke IPC from a page that has no IPC grants.
        .plugin(tauri_plugin_opener::Builder::new()
            .open_js_links_on_click(false)
            .build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init());
    // The signed updater channel contains only NSIS installers.
    #[cfg(windows)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updater::State::default());
    let app = builder
        .manage(server_host::Host::default())
        .manage(shell_events::Channel::new(shell_token))
        .setup(|app| {
            start(app.handle())?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to build the app");

    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Opened { urls } = &event {
            shell_events::queue_files(app, shell_events::finder_files(urls));
        }
        if let RunEvent::ExitRequested { api, .. } = &event {
            if !desktop_prefs::QUITTING.load(Ordering::SeqCst) {
                let close_to_tray = app
                    .try_state::<desktop_prefs::PrefsState>()
                    .map(|s| s.current().close_to_tray)
                    .unwrap_or(false);
                if close_to_tray {
                    api.prevent_exit();
                }
            }
        }
        if let RunEvent::Exit = event {
            app.state::<shell_events::Channel>().stopping.store(true, Ordering::SeqCst);
            server_host::stop(app);
        }
    });
}

fn start(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let default_dir = data_dir(app)?;
    fs::create_dir_all(&default_dir)?;
    let prefs_state = desktop_prefs::PrefsState::load(default_dir.clone());
    let start_hidden = std::env::args().any(|a| a == "--minimized") || prefs_state.current().start_minimized;
    let config = data_location::read_config(&default_dir);
    // The port record travels with the data; read it where the data will be.
    let port_dir = match &config.pending {
        Some(p) if p.mode == "use-existing" => p.target.clone(),
        _ => config.current.clone().unwrap_or_else(|| default_dir.clone()),
    };
    let port = choose_port(&port_dir);
    let origin = format!("http://127.0.0.1:{port}");
    prefs_state.set_origin(origin.clone());
    app.manage(prefs_state);
    if let Err(err) = tray::install(app) {
        log::warn!("[Tray] Failed to install tray icon: {err}");
    }
    // Per-launch secret that signs this window in without the server
    // password (/api/shell-login). It reaches only the server's environment
    // and this window's pages on the server origin; never a URL.
    let shell_token = app.state::<shell_events::Channel>().token.clone();
    let cwd = std::env::current_dir().unwrap_or_default();
    shell_events::queue_files(app, shell_events::openable_files(std::env::args(), &cwd));

    // When there is no pending data-folder move (the common case), start the
    // embedded Rust server in parallel with WebView2 window creation so the
    // server is already listening by the time the window finishes initializing.
    let early_server = if config.can_start_early() {
        let data_dir = config.current.clone().unwrap_or_else(|| default_dir.clone());
        let app_srv = app.clone();
        let default_srv = default_dir.clone();
        let token_srv = shell_token.clone();
        let (tx, rx) = std::sync::mpsc::sync_channel::<Result<PathBuf, (PathBuf, String)>>(1);
        thread::spawn(move || {
            let _ = fs::remove_file(data_dir.join(data_location::MOVING_MARKER));
            let _ = fs::write(data_dir.join("desktop-port"), port.to_string());
            let launch = server_host::Launch {
                data_dir: &data_dir,
                default_dir: &default_srv,
                port,
                shell_token: &token_srv,
            };
            match server_host::start(&app_srv, launch) {
                Ok(()) => { let _ = tx.send(Ok(data_dir)); }
                Err(message) => { let _ = tx.send(Err((data_dir, message))); }
            }
        });
        Some(rx)
    } else {
        None
    };

    let shell_script = format!(
        "if (location.origin === {origin}) window.__RISUPOST_SHELL__ = Object.freeze({{ token: {token}, platform: {platform} }});",
        platform = serde_json::to_string(std::env::consts::OS)?,
        origin = serde_json::to_string(&origin)?,
        token = serde_json::to_string(&shell_token)?,
    );

    let nav_origin = origin.clone();
    let nav_app = app.clone();
    let popup_origin = origin.clone();
    let popup_app = app.clone();
    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()));
    #[cfg(windows)]
    let builder = builder
        .window_classname(WINDOW_CLASSNAME)
        .additional_browser_args(&browser_args());
    #[cfg(all(not(windows), feature = "update-test"))]
    let builder = builder.additional_browser_args(TEST_BROWSER_ARGS);
    if let Err(err) = builder
        .title("RisuPost")
        .visible(!start_hidden)
        .inner_size(1200.0, 800.0)
        .min_inner_size(360.0, 500.0)
        .initialization_script(&shell_script)
        // Tauri's own drop handler turns WebView2's external drops off
        // (SetAllowExternalDrop(false)) to emit native DragDropEvents, which
        // nothing here uses. Off, files dragged onto the window reach the
        // page as HTML5 drop events (App.svelte imports them).
        .disable_drag_drop_handler()
        .on_navigation(move |url| {
            if is_internal(url, &nav_origin) {
                return true;
            }
            open_external(&nav_app, url);
            false
        })
        .on_new_window(move |url, _features| {
            if is_internal(&url, &popup_origin) {
                return NewWindowResponse::Allow;
            }
            open_external(&popup_app, &url);
            NewWindowResponse::Deny
        })
        .build()
    {
        #[cfg(windows)]
        app.dialog()
            .message(format!(
                "RisuPost 창을 열지 못했습니다. Microsoft Edge WebView2 런타임이 없거나 손상되었을 수 있습니다.\n\n해결 방법:\n1. Microsoft Edge WebView2 런타임(Evergreen Standalone Installer x64)을 설치한 뒤 다시 실행하세요.\n   (Google Chrome 재설치나 기본 브라우저 변경은 영향을 주지 않습니다.)\n2. 문제가 계속되면 RisuPost-Web(개인용 웹 서버) 패키지를 사용하면 Firefox/Chrome에서 바로 실행할 수 있습니다.\n\n상세 오류: {err}"
            ))
            .title("RisuPost")
            .kind(MessageDialogKind::Error)
            .blocking_show();
        return Err(err.into());
    }
    if let Some(window) = app.get_webview_window("main") {
        #[cfg(windows)]
        webview_watch::install(app, &window);
        let win_for_events = window.clone();
        let app_for_events = app.clone();
        window.on_window_event(move |event| match event {
            tauri::WindowEvent::Focused(focused) => {
                shell_events::WINDOW_FOCUSED.store(*focused, Ordering::SeqCst);
                if !*focused && win_for_events.is_minimized().unwrap_or(false) {
                    thread::spawn(|| {
                        let _ = risupost_server::release_memory();
                    });
                }
            }
            tauri::WindowEvent::CloseRequested { api, .. } => {
                if !desktop_prefs::QUITTING.load(Ordering::SeqCst) {
                    let close_to_tray = app_for_events
                        .try_state::<desktop_prefs::PrefsState>()
                        .map(|s| s.current().close_to_tray)
                        .unwrap_or(false);
                    if close_to_tray {
                        api.prevent_close();
                        let _ = win_for_events.hide();
                        shell_events::WINDOW_FOCUSED.store(false, Ordering::SeqCst);
                        thread::spawn(|| {
                            let _ = risupost_server::release_memory();
                        });
                    }
                }
            }
            _ => {}
        });
    }

    let app = app.clone();
    thread::spawn(move || {
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        if let Some(rx) = early_server {
            match rx.recv() {
                Ok(Ok(_data_dir)) => {
                    let url: Url = format!("{origin}/").parse().expect("valid server url");
                    #[cfg(windows)]
                    webview_watch::set_page_url(url.clone());
                    let _ = window.navigate(url);
                }
                Ok(Err((data_dir, message))) => {
                    let log = data_dir.join("logs").join("server.log");
                    show_error(&window, &format!("{message}\n\n{}", log.display()));
                }
                Err(_) => {
                    show_error(&window, "The server startup thread ended unexpectedly.");
                }
            }
            return;
        }
        let data_dir = match resolve_data_dir(&app, &window, &default_dir, config) {
            Ok(dir) => dir,
            Err(message) => {
                show_error(&window, &message);
                return;
            }
        };
        // The folder the server runs in is live data now, whatever a move
        // marker left there says (one cut off right after it was recorded,
        // say); the server must never offer to clear it.
        let _ = fs::remove_file(data_dir.join(data_location::MOVING_MARKER));
        let _ = fs::write(data_dir.join("desktop-port"), port.to_string());
        splash(&window, "showStatus", &serde_json::json!(["서버를 시작하는 중…"]));

        let launch = server_host::Launch {
            data_dir: &data_dir,
            default_dir: &default_dir,
            port,
            shell_token: &shell_token,
        };
        match server_host::start(&app, launch) {
            Ok(()) => {
                let url: Url = format!("{origin}/").parse().expect("valid server url");
                #[cfg(windows)]
                webview_watch::set_page_url(url.clone());
                let _ = window.navigate(url);
            }
            Err(message) => {
                let log = data_dir.join("logs").join("server.log");
                show_error(&window, &format!("{message}\n\n{}", log.display()));
            }
        }
    });
    Ok(())
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Carries out a data move the settings page asked for, then returns the
/// folder the server should use. A failed move leaves the data where it was.
fn resolve_data_dir(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    default_dir: &Path,
    mut config: Config,
) -> Result<PathBuf, String> {
    let current = config.current.clone().unwrap_or_else(|| default_dir.to_path_buf());
    if let Some(pending) = config.pending.take() {
        let target = plain(pending.target.clone());
        // Ok((message, warning)) or Err((message, code)).
        let mut outcome: Result<(String, Option<String>), (String, Option<String>)> = Ok((String::new(), None));
        let mut warning: Option<String> = None;
        let result: Result<String, String> = if data_location::same_path(&target, &current) {
            Ok("The data is already in that folder.".into())
        } else if data_location::interrupted_move(&target) {
            // A half copy from a move that was cut off; never used as data.
            // Choosing the folder again clears it (server/node/app-shell.cjs).
            outcome = Err((
                format!(
                    "An earlier move into {} was interrupted. The original data is unchanged and still in use.",
                    target.display()
                ),
                Some("INTERRUPTED".into()),
            ));
            Err(String::new())
        } else if pending.mode == "use-existing" {
            if data_location::has_risupost_data(&target) {
                Ok(format!("Using the RisuPost data in {}.", target.display()))
            } else {
                Err(format!("{} has no RisuPost data.", target.display()))
            }
        } else if data_location::has_risupost_data(&target) {
            Err(format!(
                "{} already has other RisuPost data; it was not overwritten.",
                target.display()
            ))
        } else {
            let mut exclude = vec![
                data_location::CONFIG_FILE,
                "data-location.json.tmp",
                desktop_prefs::PREFS_FILE,
                desktop_prefs::PREFS_TMP,
            ];
            // The release data folder also holds the debug build's dev/ folder.
            if data_location::same_path(&current, default_dir) && !cfg!(debug_assertions) {
                exclude.push("dev");
            }
            // Recorded before the originals are deleted (see move_data).
            let mut committed = config.clone();
            committed.current = if data_location::same_path(&target, default_dir) { None } else { Some(target.clone()) };
            committed.last_result = Some(LastResult {
                ok: true,
                message: format!("Moved to {}.", target.display()),
                at: now_ms(),
                code: None,
                warning: None,
            });
            data_location::move_data(
                &current,
                &target,
                &exclude,
                |percent, step| {
                    let label = match step {
                        Step::Scanning => "옮길 파일을 확인하는 중",
                        Step::Copying => "데이터를 복사하는 중",
                        Step::Verifying => "복사한 데이터를 확인하는 중",
                        Step::Cleaning => "원래 위치를 정리하는 중",
                    };
                    let message = format!("{label}… 창을 닫지 마세요.");
                    splash(window, "showProgress", &serde_json::json!([percent, message]));
                },
                || {
                    data_location::write_config(default_dir, &committed)
                        .map_err(|e| format!("Cannot save {}: {e}", data_location::CONFIG_FILE))
                },
            )
            .map(|report| {
                let message = format!("Moved {} files ({} bytes) to {}.", report.files, report.bytes, target.display());
                if !report.leftovers.is_empty() {
                    warning = Some(format!(
                        "Some originals could not be deleted: {}",
                        report.leftovers.join("; ")
                    ));
                }
                message
            })
        };
        if outcome.is_ok() {
            outcome = match result {
                Ok(message) => Ok((message, warning)),
                Err(message) => Err((message, None)),
            };
        }
        match outcome {
            Ok((message, warning)) => {
                config.current = if data_location::same_path(&target, default_dir) { None } else { Some(target) };
                config.last_result = Some(LastResult { ok: true, message, at: now_ms(), code: None, warning });
            }
            Err((message, code)) => {
                let headline = if code.as_deref() == Some("INTERRUPTED") {
                    "지난번 데이터 옮기기가 중간에 멈췄습니다. 원래 데이터는 그대로이며 원래 위치에서 시작합니다.\n그 폴더를 다시 고르면 처음부터 다시 옮깁니다."
                } else {
                    "데이터를 옮기지 못했습니다. 원래 위치에서 그대로 시작합니다."
                };
                config.last_result = Some(LastResult { ok: false, message: message.clone(), at: now_ms(), code, warning: None });
                app.dialog()
                    .message(format!("{headline}\n\n{message}"))
                    .title("RisuPost")
                    .kind(MessageDialogKind::Error)
                    .blocking_show();
            }
        }
        if let Err(e) = data_location::write_config(default_dir, &config) {
            return Err(format!("Cannot save {}: {e}", data_location::CONFIG_FILE));
        }
    }

    let dir = config.current.clone().unwrap_or_else(|| default_dir.to_path_buf());
    if dir.is_dir() {
        return Ok(dir);
    }
    if data_location::same_path(&dir, default_dir) {
        fs::create_dir_all(&dir).map_err(|e| format!("Cannot create {}: {e}", dir.display()))?;
        return Ok(dir);
    }
    // A chosen folder that is gone (an unplugged drive, say): never start
    // with fresh empty data there without asking.
    let use_default = app
        .dialog()
        .message(format!(
            "데이터 폴더를 찾을 수 없습니다.\n{}\n\n드라이브가 연결되어 있는지 확인하세요. 이번에만 기본 위치로 시작할까요?",
            dir.display()
        ))
        .title("RisuPost")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("기본 위치로 시작".into(), "취소".into()))
        .blocking_show();
    if use_default {
        Ok(default_dir.to_path_buf())
    } else {
        Err(format!("The data folder was not found: {}", dir.display()))
    }
}

/// Never pass a dropped file, arbitrary custom protocol or script to the OS.
fn open_external(app: &AppHandle, url: &Url) {
    if matches!(url.scheme(), "https" | "http" | "mailto" | "tel") {
        if let Err(error) = app.opener().open_url(url.as_str(), None::<&str>) {
            log::warn!("[Shell] Cannot open external link: {error}");
        }
    }
}

/// True for the splash page, the embedded server, and in-page schemes.
fn is_internal(url: &Url, origin: &str) -> bool {
    match url.scheme() {
        "tauri" | "about" | "blob" | "data" => true,
        "http" | "https" => {
            url.host_str() == Some("tauri.localhost") || url.origin().ascii_serialization() == origin
        }
        _ => false,
    }
}

fn data_dir(app: &AppHandle) -> Result<PathBuf, tauri::Error> {
    let dir = plain(app.path().app_data_dir()?);
    // A debug build must never open the data of an installed release build.
    Ok(if cfg!(debug_assertions) {
        dir.join("dev")
    } else {
        dir
    })
}

/// Reuses the port of the previous run so the web UI keeps its origin (and
/// with it the session cookie and browser-side caches).
fn choose_port(data_dir: &Path) -> u16 {
    let record = data_dir.join("desktop-port");
    let previous = fs::read_to_string(&record)
        .ok()
        .and_then(|text| text.trim().parse::<u16>().ok());
    let candidates = previous
        .into_iter()
        .chain(DEFAULT_PORT..DEFAULT_PORT + PORT_CANDIDATES);
    let port = candidates
        .into_iter()
        .find(|port| TcpListener::bind((Ipv4Addr::LOCALHOST, *port)).is_ok())
        .or_else(|| {
            let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).ok()?;
            Some(listener.local_addr().ok()?.port())
        })
        .unwrap_or(DEFAULT_PORT);
    let _ = fs::write(&record, port.to_string());
    port
}

fn random_token() -> Result<String, String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| format!("Cannot generate a random token: {e}"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Calls a function of the splash page (splash/index.html), waiting for it to load.
fn splash(window: &tauri::WebviewWindow, function: &str, args: &serde_json::Value) {
    let args = args.to_string();
    let call = format!("window.{function}.apply(null, {args})");
    let _ = window.eval(format!(
        "window.{function} ? {call} : document.addEventListener('DOMContentLoaded', () => {call})"
    ));
}

fn show_error(window: &tauri::WebviewWindow, message: &str) {
    splash(window, "showStartupError", &serde_json::json!([message]));
}

/// Node cannot `require` a `\\?\C:\...` path; Windows APIs often return one.
pub(crate) fn plain(path: PathBuf) -> PathBuf {
    if cfg!(windows) {
        if let Some(text) = path.to_str() {
            if let Some(rest) = text.strip_prefix(r"\\?\") {
                if !rest.starts_with("UNC\\") {
                    return PathBuf::from(rest);
                }
            }
        }
    }
    path
}
