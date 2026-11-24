// Keeps the main window's page alive when WebView2's processes fail.
//
// WebView2 runs the page in child processes (browser, renderer, GPU). When one
// dies (a crash, the system ending it, a GPU driver reset) or the renderer
// hangs, the window shows a dead or frozen page and Tauri does nothing about
// it. The server runs in this process and is unaffected, so the page only has
// to be loaded again:
//
//  - renderer exited: load the server page again (same origin; the shell
//    token script is registered on the webview and runs again).
//  - renderer unresponsive (WebView2's own hang report, or no answer to a
//    trivial script for 60 s while the window is showing): ask before
//    reloading, since a long-running script may still finish.
//  - browser process exited: the webview is gone for good; tell the user and
//    restart the app (the Exit handler saves and stops the server first).
//  - GPU and helper processes: WebView2 starts them again itself; logged.
//
// More than MAX_RELOADS reloads within RELOAD_WINDOW and it stops reloading
// and offers a restart instead.

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager, Url, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

const MAX_RELOADS: usize = 3;
const RELOAD_WINDOW: Duration = Duration::from_secs(300);
const PING_EVERY: Duration = Duration::from_secs(30);
/// Unanswered pings in a row (while the window shows) before asking.
const PING_MISSES: u32 = 2;
/// A browser-process loss this soon after start would only repeat.
const MIN_UPTIME_FOR_RESTART: Duration = Duration::from_secs(60);

#[derive(Default)]
struct State {
    page_url: OnceLock<Url>,
    reloads: Mutex<VecDeque<Instant>>,
    asking: AtomicBool,
    gave_up: AtomicBool,
    /// Serial of the last ping the page answered.
    answered: AtomicU64,
}

static STATE: OnceLock<Arc<State>> = OnceLock::new();
static STARTED: OnceLock<Instant> = OnceLock::new();

fn state() -> &'static Arc<State> {
    STATE.get_or_init(|| Arc::new(State::default()))
}

/// The server page the window shows once the server is up.
pub fn set_page_url(url: Url) {
    let _ = state().page_url.set(url);
}

/// Hooks the main window's WebView2 and starts the hang watch.
pub fn install(app: &AppHandle, window: &WebviewWindow) {
    let _ = STARTED.set(Instant::now());
    #[cfg(windows)]
    {
        let app = app.clone();
        let hooked = window.with_webview(move |webview| {
            if let Err(e) = imp::hook(&app, &webview) {
                log::warn!("[Shell] Cannot watch WebView2 process failures: {e}");
            }
        });
        if let Err(e) = hooked {
            log::warn!("[Shell] Cannot reach the WebView2 control: {e}");
        }
    }
    let app = app.clone();
    let _ = thread::Builder::new().name("webview-watch".into()).spawn(move || watch(app));
}

/// What a ProcessFailed report asks for.
#[derive(Clone, Copy, Debug)]
enum Failure {
    RendererExited,
    RendererUnresponsive,
    BrowserExited,
    /// The kind's value, shown in the log.
    #[allow(dead_code)]
    Other(i32),
}

fn on_failure(app: &AppHandle, failure: Failure, detail: &str) {
    log::warn!("[Shell] WebView2 process failure: {failure:?} {detail}");
    match failure {
        Failure::RendererExited => reload(app, "the page's process ended"),
        Failure::RendererUnresponsive => ask_reload(app),
        Failure::BrowserExited => browser_gone(app),
        Failure::Other(_) => {}
    }
}

/// Loads the page again, unless that keeps happening.
fn reload(app: &AppHandle, why: &str) {
    let st = state();
    if st.gave_up.load(Ordering::SeqCst) {
        return;
    }
    {
        let now = Instant::now();
        let mut reloads = st.reloads.lock().unwrap();
        while reloads.front().is_some_and(|t| now.duration_since(*t) > RELOAD_WINDOW) {
            reloads.pop_front();
        }
        if reloads.len() >= MAX_RELOADS {
            st.gave_up.store(true, Ordering::SeqCst);
            log::error!("[Shell] The page failed {} times in {} s; offering a restart", reloads.len() + 1, RELOAD_WINDOW.as_secs());
            drop(reloads);
            offer_restart(app, "화면을 다시 불러오지 못했습니다.");
            return;
        }
        reloads.push_back(now);
    }
    log::warn!("[Shell] Reloading the page: {why}");
    let app = app.clone();
    // Not from inside the WebView2 event handler.
    thread::spawn(move || {
        thread::sleep(Duration::from_millis(500));
        let Some(window) = app.get_webview_window("main") else { return };
        let result = match state().page_url.get() {
            Some(url) => window.navigate(url.clone()),
            None => window.reload(),
        };
        if let Err(e) = result {
            log::error!("[Shell] Reloading the page failed: {e}");
        }
    });
}

/// A hung page may still recover on its own; the user decides.
fn ask_reload(app: &AppHandle) {
    let st = state();
    if st.gave_up.load(Ordering::SeqCst) || st.asking.swap(true, Ordering::SeqCst) {
        return;
    }
    let handle = app.clone();
    let mut dialog = app
        .dialog()
        .message("화면이 응답하지 않습니다. 다시 불러올까요?\n\n저장된 데이터는 그대로입니다. 작성 중이던 입력은 사라질 수 있습니다.")
        .title("RisuPost")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("다시 불러오기".into(), "기다리기".into()));
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.parent(&window);
    }
    dialog.show(move |reload_now| {
        state().asking.store(false, Ordering::SeqCst);
        if reload_now {
            reload(&handle, "the page stopped responding");
        }
    });
}

fn browser_gone(app: &AppHandle) {
    let uptime = STARTED.get().map(|t| t.elapsed()).unwrap_or_default();
    if uptime < MIN_UPTIME_FOR_RESTART {
        state().gave_up.store(true, Ordering::SeqCst);
        let handle = app.clone();
        app.dialog()
            .message("화면을 표시하는 WebView2가 계속 종료됩니다. RisuPost를 닫습니다.\n\n데이터는 저장되어 있습니다. Microsoft Edge WebView2 런타임을 다시 설치해 보세요.")
            .title("RisuPost")
            .kind(MessageDialogKind::Error)
            .show(move |_| handle.exit(1));
        return;
    }
    offer_restart(app, "화면을 표시하는 WebView2가 종료되었습니다.");
}

/// Restarts the app (the Exit handler stops the server, saving first), or quits.
fn offer_restart(app: &AppHandle, headline: &str) {
    if state().asking.swap(true, Ordering::SeqCst) {
        return;
    }
    let handle = app.clone();
    app.dialog()
        .message(format!("{headline}\n\nRisuPost를 다시 시작합니다. 데이터는 저장되어 있습니다."))
        .title("RisuPost")
        .kind(MessageDialogKind::Error)
        .buttons(MessageDialogButtons::OkCancelCustom("다시 시작".into(), "닫기".into()))
        .show(move |restart| {
            if restart {
                log::warn!("[Shell] Restarting the app after a WebView2 failure");
                handle.request_restart();
            } else {
                handle.exit(0);
            }
        });
}

/// Every PING_EVERY, while the window is showing, asks the page to evaluate a
/// trivial script. Hidden or minimized windows are never judged (WebView2
/// throttles them), and a gap in the loop's own timing (sleep, hibernation)
/// starts the count over.
fn watch(app: AppHandle) {
    let mut serial: u64 = 0;
    let mut misses: u32 = 0;
    let mut last_tick = Instant::now();
    loop {
        thread::sleep(PING_EVERY);
        let now = Instant::now();
        let gap = now.duration_since(last_tick);
        last_tick = now;
        let st = state();
        if st.gave_up.load(Ordering::SeqCst) {
            return;
        }
        let Some(window) = app.get_webview_window("main") else { return };
        let showing = window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(true);
        // Only judge the page once it is the server's page (not the splash).
        if !showing || st.page_url.get().is_none() || gap > PING_EVERY * 2 || st.asking.load(Ordering::SeqCst) {
            misses = 0;
            serial += 1;
            continue;
        }
        if serial > 0 && st.answered.load(Ordering::SeqCst) < serial {
            misses += 1;
            log::warn!("[Shell] The page did not answer a ping for {} s", PING_EVERY.as_secs() * misses as u64);
        } else {
            misses = 0;
        }
        if misses >= PING_MISSES {
            misses = 0;
            ask_reload(&app);
        }
        serial += 1;
        #[cfg(windows)]
        imp::ping(&window, serial);
    }
}

#[cfg(windows)]
mod imp {
    use std::sync::atomic::Ordering;

    use tauri::webview::PlatformWebview;
    use tauri::{AppHandle, WebviewWindow};
    use webview2_com::Microsoft::Web::WebView2::Win32::*;
    use webview2_com::{ExecuteScriptCompletedHandler, ProcessFailedEventHandler};
    use windows_core::{HSTRING, PCWSTR};

    use super::{on_failure, state, Failure};

    pub fn hook(app: &AppHandle, webview: &PlatformWebview) -> windows_core::Result<()> {
        let app = app.clone();
        unsafe {
            let core = webview.controller().CoreWebView2()?;
            let handler = ProcessFailedEventHandler::create(Box::new(move |_sender, args| {
                let Some(args) = args else { return Ok(()) };
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                args.ProcessFailedKind(&mut kind)?;
                let failure = match kind {
                    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED => Failure::RendererExited,
                    COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_UNRESPONSIVE => Failure::RendererUnresponsive,
                    COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED => Failure::BrowserExited,
                    other => Failure::Other(other.0),
                };
                let detail = detail(&args);
                on_failure(&app, failure, &detail);
                Ok(())
            }));
            let mut token = 0i64;
            core.add_ProcessFailed(&handler, &mut token)?;
        }
        log::info!("[Shell] Watching WebView2 process failures");
        Ok(())
    }

    /// Reason and exit code, where the runtime reports them (ICoreWebView2ProcessFailedEventArgs2).
    fn detail(args: &ICoreWebView2ProcessFailedEventArgs) -> String {
        use windows_core::Interface;
        let Ok(args2) = args.cast::<ICoreWebView2ProcessFailedEventArgs2>() else { return String::new() };
        let mut reason = COREWEBVIEW2_PROCESS_FAILED_REASON::default();
        let mut code = 0i32;
        unsafe {
            let _ = args2.Reason(&mut reason);
            let _ = args2.ExitCode(&mut code);
        }
        format!("(reason {}, exit code {code:#x})", reason.0)
    }

    pub fn ping(window: &WebviewWindow, serial: u64) {
        let _ = window.with_webview(move |webview| unsafe {
            let Ok(core) = webview.controller().CoreWebView2() else { return };
            let handler = ExecuteScriptCompletedHandler::create(Box::new(move |result, _json| {
                if result.is_ok() {
                    state().answered.fetch_max(serial, Ordering::SeqCst);
                }
                Ok(())
            }));
            let script = HSTRING::from("1");
            let _ = core.ExecuteScript(PCWSTR(script.as_ptr()), &handler);
        });
    }
}
