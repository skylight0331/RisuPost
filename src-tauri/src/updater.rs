// In-app update (Windows). The page asks through the server's
// /api/app/update routes (risupost_server::app_shell, ShellHooks
// update_status / update_check / update_install); everything that decides
// what gets installed happens here:
//
//  - The manifest address is fixed at compile time: the latest GitHub release
//    of RISUPOST_RELEASE_REPO (../release-repo.txt, build.rs), asset
//    latest.json (tauri-plugin-updater's static manifest). Nothing at run time
//    can change it. Only a test build (`update-test` feature, test identifier,
//    build.rs) reads a loopback address instead.
//  - https only; the manifest, the installer and every redirect must be on
//    github.com or GitHub's release download hosts (url_allowed).
//  - The installer must carry a minisign signature from the key whose public
//    half is in tauri.conf.json (plugins.updater.pubkey), made for exactly the
//    announced version (requireSignedVersion). The plugin checks both after
//    downloading and again right before running it.
//  - Only a strictly newer version (semver) is offered or installed.
//  - The user confirms in a native dialog the page cannot click for them.
//  - Before the installer runs, the server saves what it holds in memory and
//    stops (on_before_exit). The installer runs passive with /UPDATE: it
//    replaces the program files only (no uninstall, no "delete app data"),
//    then starts the app again (installer-hooks.nsh notes why that is safe).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use tauri::{AppHandle, Manager, Url};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_updater::{Update, UpdaterExt};

const RELEASES_PAGE: &str = concat!("https://github.com/", env!("RISUPOST_RELEASE_REPO"), "/releases/latest");

#[cfg(not(feature = "update-test"))]
const MANIFEST_URL: &str = concat!(
    "https://github.com/",
    env!("RISUPOST_RELEASE_REPO"),
    "/releases/latest/download/latest.json"
);
#[cfg(feature = "update-test")]
const MANIFEST_URL: &str = env!("RISUPOST_UPDATE_TEST_ENDPOINT");

/// Test builds also accept plain http on 127.0.0.1 (and nothing else extra).
const TEST_BUILD: bool = cfg!(feature = "update-test");

/// Hosts a GitHub release download goes through: the release URL itself
/// (github.com), then its redirect to the asset storage.
const ALLOWED_HOSTS: [&str; 4] = [
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
];
const MAX_REDIRECTS: usize = 6;
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
/// Automatic checks: at most this often, whatever the page asks.
const AUTO_RECHECK: Duration = Duration::from_secs(10 * 60);
/// "Check now": at most this often.
const FORCED_RECHECK: Duration = Duration::from_secs(15);
const MAX_NOTES_CHARS: usize = 20_000;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Phase {
    Idle,
    Checking,
    UpToDate,
    Available,
    Confirming,
    Downloading,
    Installing,
    Failed,
}

impl Phase {
    fn name(self) -> &'static str {
        match self {
            Phase::Idle => "idle",
            Phase::Checking => "checking",
            Phase::UpToDate => "upToDate",
            Phase::Available => "available",
            Phase::Confirming => "confirming",
            Phase::Downloading => "downloading",
            Phase::Installing => "installing",
            Phase::Failed => "failed",
        }
    }
    fn busy(self) -> bool {
        matches!(self, Phase::Checking | Phase::Confirming | Phase::Downloading | Phase::Installing)
    }
}

struct Inner {
    phase: Phase,
    update: Option<Update>,
    checked_at: Option<u64>,
    last_attempt: Option<Instant>,
    error: Option<(&'static str, String)>,
    received: u64,
    total: Option<u64>,
}

pub struct State {
    inner: Mutex<Inner>,
    /// Set once on_before_exit stopped the server: a failed installer start
    /// must then restart the app rather than leave it without its server.
    server_stopped: AtomicBool,
}

impl Default for State {
    fn default() -> Self {
        State {
            inner: Mutex::new(Inner {
                phase: Phase::Idle,
                update: None,
                checked_at: None,
                last_attempt: None,
                error: None,
                received: 0,
                total: None,
            }),
            server_stopped: AtomicBool::new(false),
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
}

/// Whether the updater may fetch `url` (the manifest, the installer, or a
/// redirect on the way): https on port 443 to a GitHub release host, no
/// credentials in the URL. A test build also takes http://127.0.0.1.
pub fn url_allowed(url: &Url, test_build: bool) -> bool {
    if !url.username().is_empty() || url.password().is_some() {
        return false;
    }
    if test_build && url.scheme() == "http" && url.host_str() == Some("127.0.0.1") {
        return true;
    }
    url.scheme() == "https"
        && url.port_or_known_default() == Some(443)
        && url.host_str().map(|h| ALLOWED_HOSTS.contains(&h)).unwrap_or(false)
}

/// The client both the manifest check and the download use: the redirect
/// policy above, https only (outside test builds), bounded waits.
fn client(builder: reqwest::ClientBuilder) -> reqwest::ClientBuilder {
    let builder = builder
        .redirect(reqwest::redirect::Policy::custom(|attempt| {
            if attempt.previous().len() >= MAX_REDIRECTS {
                attempt.error("too many redirects")
            } else if url_allowed(attempt.url(), TEST_BUILD) {
                attempt.follow()
            } else {
                attempt.error("redirect outside the GitHub release hosts")
            }
        }))
        .connect_timeout(Duration::from_secs(20))
        .read_timeout(Duration::from_secs(60));
    if TEST_BUILD {
        // The test server is on loopback; never send that through a proxy.
        builder.no_proxy()
    } else {
        builder.https_only(true)
    }
}

/// Strictly newer only: never the same version or an older one.
pub fn is_newer(current: &semver::Version, offered: &semver::Version) -> bool {
    offered > current
}

fn status_locked(app: &AppHandle, inner: &Inner) -> Value {
    let available = inner.update.as_ref().map(|u| {
        let notes: String = u.body.clone().unwrap_or_default().chars().take(MAX_NOTES_CHARS).collect();
        json!({
            "version": u.version,
            "notes": notes,
            "date": u.date.map(|d| d.unix_timestamp() * 1000),
        })
    });
    let progress = matches!(inner.phase, Phase::Downloading | Phase::Installing)
        .then(|| json!({ "received": inner.received, "total": inner.total }));
    json!({
        "supported": true,
        "platform": "windows",
        "current": app.package_info().version.to_string(),
        "phase": inner.phase.name(),
        "available": available,
        "checkedAt": inner.checked_at,
        "error": inner.error.as_ref().map(|(code, message)| json!({ "code": code, "message": message })),
        "progress": progress,
        "releasePage": RELEASES_PAGE,
        "testBuild": TEST_BUILD,
    })
}

pub fn status(app: &AppHandle) -> Value {
    let state = app.state::<State>();
    let inner = state.inner.lock().unwrap();
    status_locked(app, &inner)
}

/// Runs `future` on Tauri's runtime and waits for it on this (blocking) thread.
fn run_blocking<T: Send + 'static>(future: impl std::future::Future<Output = T> + Send + 'static) -> Option<T> {
    let (tx, rx) = mpsc::channel();
    tauri::async_runtime::spawn(async move {
        let _ = tx.send(future.await);
    });
    rx.recv().ok()
}

fn updater(app: &AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
    let endpoint: Url = MANIFEST_URL.parse().map_err(|e| format!("bad manifest address: {e}"))?;
    if !url_allowed(&endpoint, TEST_BUILD) {
        return Err("the manifest address is not allowed".into());
    }
    let stop_app = app.clone();
    app.updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|e| e.to_string())?
        .timeout(CHECK_TIMEOUT)
        .configure_client(client)
        .version_comparator(|current, release| is_newer(&current, &release.version))
        // Runs right before the installer starts and this process exits:
        // the server writes what it holds and stops (the Exit event does not
        // run on this path).
        .on_before_exit(move || {
            log::info!("[Update] Stopping the server before the installer runs");
            crate::desktop_prefs::QUITTING.store(true, Ordering::SeqCst);
            stop_app.state::<crate::shell_events::Channel>().stopping.store(true, Ordering::SeqCst);
            crate::server_host::stop(&stop_app);
            stop_app.state::<State>().server_stopped.store(true, Ordering::SeqCst);
            stop_app.cleanup_before_exit();
        })
        .build()
        .map_err(|e| e.to_string())
}

/// Checks the release manifest (blocking; called on the server's blocking
/// pool). `force` = the user pressed "check now".
pub fn check(app: &AppHandle, force: bool) -> Value {
    let state = app.state::<State>();
    {
        let mut inner = state.inner.lock().unwrap();
        let wait = if force { FORCED_RECHECK } else { AUTO_RECHECK };
        if inner.phase.busy() || inner.last_attempt.map(|t| t.elapsed() < wait).unwrap_or(false) {
            return status_locked(app, &inner);
        }
        inner.phase = Phase::Checking;
        inner.last_attempt = Some(Instant::now());
        inner.error = None;
    }
    let result = match updater(app) {
        Ok(updater) => run_blocking(async move { updater.check().await.map_err(|e| e.to_string()) })
            .unwrap_or_else(|| Err("the check was cut off".into())),
        Err(e) => Err(e),
    };
    let current = app.package_info().version.clone();
    let mut inner = state.inner.lock().unwrap();
    inner.checked_at = Some(now_ms());
    match result {
        Ok(Some(update)) => {
            let offered = semver::Version::parse(update.version.trim_start_matches('v')).ok();
            if !offered.map(|v| is_newer(&current, &v)).unwrap_or(false) {
                inner.update = None;
                inner.phase = Phase::UpToDate;
            } else if !url_allowed(&update.download_url, TEST_BUILD) {
                log::warn!("[Update] {} announces a download outside the GitHub release hosts; ignored", update.version);
                inner.update = None;
                inner.phase = Phase::Failed;
                inner.error = Some(("BAD_URL", "The update's download address is not a GitHub release.".into()));
            } else {
                log::info!("[Update] {} is available (this is {current})", update.version);
                inner.update = Some(update);
                inner.phase = Phase::Available;
            }
        }
        Ok(None) => {
            inner.update = None;
            inner.phase = Phase::UpToDate;
        }
        Err(message) => {
            // Quietly kept: the page decides whether to show it.
            log::warn!("[Update] Check failed: {message}");
            inner.phase = if inner.update.is_some() { Phase::Available } else { Phase::Failed };
            inner.error = Some(("CHECK_FAILED", message));
        }
    }
    status_locked(app, &inner)
}

fn fail(app: &AppHandle, code: &'static str, message: String) {
    log::error!("[Update] {code}: {message}");
    let state = app.state::<State>();
    let mut inner = state.inner.lock().unwrap();
    inner.phase = if inner.update.is_some() { Phase::Available } else { Phase::Failed };
    inner.error = Some((code, message));
    inner.received = 0;
    inner.total = None;
}

fn error_code(error: &tauri_plugin_updater::Error) -> &'static str {
    use tauri_plugin_updater::Error as E;
    match error {
        E::Minisign(_) | E::SignedVersionMismatch { .. } | E::MissingSignedVersion => "BAD_SIGNATURE",
        _ => "DOWNLOAD_FAILED",
    }
}

/// Asks the user (native dialog), then downloads, verifies and runs the
/// installer. Blocking until the user answered; the download goes on in the
/// background and the page follows it through `status`.
pub fn install(app: &AppHandle) -> Value {
    let state = app.state::<State>();
    let update = {
        let mut inner = state.inner.lock().unwrap();
        match (&inner.update, inner.phase) {
            (Some(update), Phase::Available | Phase::Failed) => {
                let update = update.clone();
                inner.phase = Phase::Confirming;
                inner.error = None;
                update
            }
            (_, phase) if phase.busy() => return json!({ "status": "busy", "phase": phase.name() }),
            _ => return json!({ "status": "none" }),
        }
    };
    let current = app.package_info().version.to_string();
    let mut dialog = app
        .dialog()
        .message(format!(
            "RisuPost {}(으)로 업데이트할까요? (지금 {current})\n\n대화·캐릭터 같은 데이터는 그대로 남습니다. 업데이트 파일을 내려받은 뒤 앱이 잠시 닫혔다가 새 버전으로 다시 켜집니다.",
            update.version
        ))
        .title("RisuPost 업데이트")
        .kind(MessageDialogKind::Info)
        .buttons(MessageDialogButtons::OkCancelCustom("지금 업데이트".into(), "나중에".into()));
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.parent(&window);
    }
    if !dialog.blocking_show() {
        let mut inner = state.inner.lock().unwrap();
        inner.phase = Phase::Available;
        return json!({ "status": "cancelled" });
    }
    {
        let mut inner = state.inner.lock().unwrap();
        inner.phase = Phase::Downloading;
        inner.received = 0;
        inner.total = None;
    }
    log::info!("[Update] Downloading {} from {}", update.version, update.download_url);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let progress_app = app.clone();
        let downloaded = update
            .download(
                move |chunk, total| {
                    let state = progress_app.state::<State>();
                    let mut inner = state.inner.lock().unwrap();
                    inner.received += chunk as u64;
                    inner.total = total;
                },
                || {},
            )
            .await;
        let bytes = match downloaded {
            Ok(bytes) => bytes,
            Err(e) => return fail(&app, error_code(&e), e.to_string()),
        };
        log::info!("[Update] {} downloaded ({} bytes) and its signature verified", update.version, bytes.len());
        app.state::<State>().inner.lock().unwrap().phase = Phase::Installing;
        // install() blocks (it stops the server) and, when the installer
        // started, ends this process; keep it off the async runtime.
        std::thread::spawn(move || {
            let result = update.install(&bytes);
            // Only reached when the installer could not be started.
            let message = match result {
                Ok(()) => "the installer did not start".to_string(),
                Err(e) => e.to_string(),
            };
            if app.state::<State>().server_stopped.load(Ordering::SeqCst) {
                log::error!("[Update] The installer did not run ({message}); restarting the app");
                crate::desktop_prefs::QUITTING.store(true, Ordering::SeqCst);
                app.request_restart();
            } else {
                fail(&app, "INSTALL_FAILED", message);
            }
        });
    });
    json!({ "status": "started" })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        s.parse().unwrap()
    }

    #[test]
    fn only_github_release_hosts_over_https() {
        for ok in [
            "https://github.com/a/b/releases/latest/download/latest.json",
            "https://objects.githubusercontent.com/x",
            "https://release-assets.githubusercontent.com/x?sig=1",
            "https://github.com:443/a",
        ] {
            assert!(url_allowed(&url(ok), false), "{ok}");
        }
        for bad in [
            "http://github.com/a",
            "https://github.com:8443/a",
            "https://evil.com/a",
            "https://github.com.evil.com/a",
            "https://raw.githubusercontent.com/a",
            "https://user:pw@github.com/a",
            "http://127.0.0.1:9/a",
            "file:///C:/x",
        ] {
            assert!(!url_allowed(&url(bad), false), "{bad}");
        }
    }

    #[test]
    fn test_builds_add_loopback_http_only() {
        assert!(url_allowed(&url("http://127.0.0.1:6300/latest.json"), true));
        assert!(!url_allowed(&url("http://localhost:6300/latest.json"), true));
        assert!(!url_allowed(&url("http://127.0.0.2:6300/latest.json"), true));
        assert!(!url_allowed(&url("http://192.168.0.2/latest.json"), true));
        assert!(url_allowed(&url("https://github.com/a"), true));
    }

    #[test]
    fn newer_means_strictly_newer() {
        let v = |s: &str| semver::Version::parse(s).unwrap();
        assert!(is_newer(&v("0.6.3"), &v("0.7.0")));
        assert!(is_newer(&v("0.6.3"), &v("0.6.10")));
        assert!(is_newer(&v("0.7.0-beta.1"), &v("0.7.0")));
        assert!(!is_newer(&v("0.6.3"), &v("0.6.3")));
        assert!(!is_newer(&v("0.6.3"), &v("0.6.2")));
        assert!(!is_newer(&v("0.7.0"), &v("0.7.0-beta.1")));
        assert!(!is_newer(&v("1.0.0"), &v("0.99.99")));
    }

    #[test]
    fn the_release_address_is_github() {
        assert!(env!("RISUPOST_RELEASE_REPO").contains('/'));
        assert!(RELEASES_PAGE.starts_with("https://github.com/"));
        if !TEST_BUILD {
            assert!(url_allowed(&url(MANIFEST_URL), false));
            assert!(MANIFEST_URL.ends_with("/releases/latest/download/latest.json"));
        }
    }
}
