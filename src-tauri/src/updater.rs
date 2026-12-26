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
use std::sync::{mpsc, Arc, Mutex};
use risupost_server::app_shell::{InstallHold, InstallPermit};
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
/// Versions older than 0.9.0 cannot open the current row-format database (`doc/meta`).
const MIN_SWITCH_VERSION: (u64, u64, u64) = (0, 9, 0);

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
    target_version: Option<String>,
    target_is_downgrade: bool,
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
                target_version: None,
                target_is_downgrade: false,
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

/// Validates a user-selected target release for manual version switch / downgrade.
/// Only plain `major.minor.patch` releases `>= 0.9.0` (compatible with row-format storage)
/// and different from the running version are accepted.
pub fn validate_switch_target(current: &semver::Version, raw: &str) -> Result<semver::Version, (&'static str, String)> {
    let trimmed = raw.trim().strip_prefix('v').unwrap_or(raw.trim());
    let target = semver::Version::parse(trimmed)
        .map_err(|_| ("INVALID_VERSION", "Invalid release version format.".to_string()))?;
    if !target.pre.is_empty() || !target.build.is_empty() {
        return Err(("INVALID_VERSION", "Only stable release versions can be installed.".into()));
    }
    let min = semver::Version::new(MIN_SWITCH_VERSION.0, MIN_SWITCH_VERSION.1, MIN_SWITCH_VERSION.2);
    if target < min {
        return Err((
            "UNSUPPORTED_VERSION",
            format!("Versions older than {min} cannot open the current database format."),
        ));
    }
    if &target == current {
        return Err(("SAME_VERSION", "You are already running this version.".into()));
    }
    Ok(target)
}

/// Builds the compile-time fixed GitHub manifest URL for an explicit release tag `vX.Y.Z`.
pub fn version_manifest_url(target: &semver::Version) -> Result<Url, String> {
    let raw = format!(
        "https://github.com/{}/releases/download/v{target}/latest.json",
        env!("RISUPOST_RELEASE_REPO")
    );
    let url: Url = raw.parse().map_err(|e| format!("bad manifest address: {e}"))?;
    if !url_allowed(&url, TEST_BUILD) {
        return Err("the manifest address is not allowed".into());
    }
    Ok(url)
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
        "targetVersion": inner.target_version,
        "targetIsDowngrade": inner.target_is_downgrade,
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

fn updater_for<F>(app: &AppHandle, endpoint: Url, comparator: F) -> Result<tauri_plugin_updater::Updater, String>
where
    F: Fn(semver::Version, tauri_plugin_updater::RemoteRelease) -> bool + Send + Sync + 'static,
{
    if !url_allowed(&endpoint, TEST_BUILD) {
        return Err("the manifest address is not allowed".into());
    }
    let stop_app = app.clone();
    app.updater_builder()
        .endpoints(vec![endpoint])
        .map_err(|e| e.to_string())?
        .timeout(CHECK_TIMEOUT)
        .configure_client(client)
        .version_comparator(comparator)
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

fn updater(app: &AppHandle) -> Result<tauri_plugin_updater::Updater, String> {
    let endpoint: Url = MANIFEST_URL.parse().map_err(|e| format!("bad manifest address: {e}"))?;
    updater_for(app, endpoint, |current, release| is_newer(&current, &release.version))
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
        inner.target_version = None;
        inner.target_is_downgrade = false;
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
    inner.target_version = None;
    inner.target_is_downgrade = false;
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
pub fn install(app: &AppHandle, permit: InstallPermit) -> Value {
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
    let Some(hold) = permit.accept() else { return expired_confirmation(app) };
    {
        let mut inner = state.inner.lock().unwrap();
        inner.phase = Phase::Downloading;
        inner.received = 0;
        inner.total = None;
        inner.target_version = Some(update.version.clone());
        inner.target_is_downgrade = false;
    }
    spawn_download_and_install(app.clone(), update, hold);
    json!({ "status": "started" })
}

fn expired_confirmation(app: &AppHandle) -> Value {
    let message = "설치 확인 시간이 지났습니다. 다시 시도해 주세요.";
    fail(app, "CONFIRM_EXPIRED", message.to_string());
    json!({ "status": "error", "code": "CONFIRM_EXPIRED", "message": message })
}

fn spawn_download_and_install(app: AppHandle, update: Update, hold: Arc<InstallHold>) {
    log::info!("[Update] Downloading {} from {}", update.version, update.download_url);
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
            let _hold = hold;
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
}

/// Fetches the signed manifest for a specific official release (`vX.Y.Z`, >= 0.9.0),
/// asks the user in a native confirmation dialog, verifies its minisign signature,
/// and runs the passive NSIS installer (preserving all user data).
pub fn install_version(app: &AppHandle, raw_version: &str, permit: InstallPermit) -> Value {
    let current = app.package_info().version.clone();
    let target = match validate_switch_target(&current, raw_version) {
        Ok(v) => v,
        Err((code, message)) => return json!({ "status": "error", "code": code, "message": message }),
    };
    let is_downgrade = target < current;
    let endpoint = match version_manifest_url(&target) {
        Ok(u) => u,
        Err(message) => return json!({ "status": "error", "code": "BAD_URL", "message": message }),
    };
    let state = app.state::<State>();
    let prev_phase = {
        let mut inner = state.inner.lock().unwrap();
        if inner.phase.busy() {
            return json!({ "status": "busy", "phase": inner.phase.name() });
        }
        let prev = inner.phase;
        inner.phase = Phase::Checking;
        inner.error = None;
        inner.received = 0;
        inner.total = None;
        inner.target_version = Some(target.to_string());
        inner.target_is_downgrade = is_downgrade;
        prev
    };
    let expected = target.clone();
    let check_res = match updater_for(app, endpoint, move |_cur, release| release.version == expected) {
        Ok(up) => run_blocking(async move { up.check().await.map_err(|e| e.to_string()) })
            .unwrap_or_else(|| Err("the manifest check was cut off".into())),
        Err(e) => Err(e),
    };
    let update = match check_res {
        Ok(Some(u)) => {
            let parsed = semver::Version::parse(u.version.trim_start_matches('v')).ok();
            if parsed.as_ref() != Some(&target) {
                let msg = format!("Manifest version mismatch (expected {target}, got {})", u.version);
                fail(app, "BAD_PACKAGE", msg.clone());
                return json!({ "status": "error", "code": "BAD_PACKAGE", "message": msg });
            }
            if !url_allowed(&u.download_url, TEST_BUILD) {
                let msg = "The release download address is not a GitHub release.".to_string();
                fail(app, "BAD_URL", msg.clone());
                return json!({ "status": "error", "code": "BAD_URL", "message": msg });
            }
            u
        }
        Ok(None) => {
            let msg = format!("Release v{target} does not include a signed Windows updater package.");
            fail(app, "NO_PACKAGE", msg.clone());
            return json!({ "status": "error", "code": "NO_PACKAGE", "message": msg });
        }
        Err(message) => {
            let code = if message.contains("404") || message.contains("Not Found") { "NO_PACKAGE" } else { "CHECK_FAILED" };
            fail(app, code, message.clone());
            return json!({ "status": "error", "code": code, "message": message });
        }
    };

    {
        let mut inner = state.inner.lock().unwrap();
        inner.phase = Phase::Confirming;
    }
    let (title, body, ok_label, kind) = if is_downgrade {
        (
            "RisuPost 다운그레이드",
            format!(
                "RisuPost v{target}(으)로 다운그레이드할까요? (현재 v{current})\n\n대화·캐릭터 같은 데이터는 그대로 유지됩니다. 단, 최신 버전에서 추가된 일부 설정이나 기능은 이전 버전에서 표시되지 않을 수 있습니다.\n\n서명된 공식 설치 파일을 내려받은 뒤 앱이 잠시 닫혔다가 v{target}(으)로 다시 켜집니다."
            ),
            "다운그레이드 진행",
            MessageDialogKind::Warning,
        )
    } else {
        (
            "RisuPost 버전 변경",
            format!(
                "RisuPost v{target}(으)로 설치할까요? (현재 v{current})\n\n대화·캐릭터 같은 데이터는 그대로 유지됩니다. 서명된 공식 설치 파일을 내려받은 뒤 앱이 잠시 닫혔다가 v{target}(으)로 다시 켜집니다."
            ),
            "설치 진행",
            MessageDialogKind::Info,
        )
    };
    let mut dialog = app
        .dialog()
        .message(body)
        .title(title)
        .kind(kind)
        .buttons(MessageDialogButtons::OkCancelCustom(ok_label.into(), "취소".into()));
    if let Some(window) = app.get_webview_window("main") {
        dialog = dialog.parent(&window);
    }
    if !dialog.blocking_show() {
        let mut inner = state.inner.lock().unwrap();
        inner.phase = if inner.update.is_some() { Phase::Available } else { prev_phase };
        inner.target_version = None;
        inner.target_is_downgrade = false;
        return json!({ "status": "cancelled" });
    }
    let Some(hold) = permit.accept() else { return expired_confirmation(app) };
    {
        let mut inner = state.inner.lock().unwrap();
        inner.phase = Phase::Downloading;
        inner.received = 0;
        inner.total = None;
    }
    spawn_download_and_install(app.clone(), update, hold);
    json!({ "status": "started", "version": target.to_string(), "downgrade": is_downgrade })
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

    #[test]
    fn switch_target_validation_and_manifest_url() {
        let cur = semver::Version::parse("1.5.2").unwrap();
        assert_eq!(validate_switch_target(&cur, "1.5.1").unwrap(), semver::Version::new(1, 5, 1));
        assert_eq!(validate_switch_target(&cur, "v0.9.5").unwrap(), semver::Version::new(0, 9, 5));
        assert_eq!(validate_switch_target(&cur, "1.5.2").unwrap_err().0, "SAME_VERSION");
        assert_eq!(validate_switch_target(&cur, "0.8.9").unwrap_err().0, "UNSUPPORTED_VERSION");
        assert_eq!(validate_switch_target(&cur, "1.5.1-beta.1").unwrap_err().0, "INVALID_VERSION");
        assert_eq!(validate_switch_target(&cur, "../evil").unwrap_err().0, "INVALID_VERSION");

        let manifest = version_manifest_url(&semver::Version::new(1, 5, 0)).unwrap();
        assert!(url_allowed(&manifest, false));
        assert!(manifest.as_str().ends_with("/releases/download/v1.5.0/latest.json"));
    }
}
