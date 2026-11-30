//! Shell hooks for iOS (`app_shell::ShellHooks`): notifications go to the
//! Swift callback; the in-app update routes (`/api/app/update*`, the same
//! ones the Windows page uses) only tell the page that a newer version is
//! out. An iOS app cannot replace itself (sideloaded, re-signed by the user),
//! so "install" opens the release page in the system browser and the user
//! re-installs with their sideloading tool.
//!
//! What is checked is fixed at compile time (build.rs): the `latest.json` of
//! the latest GitHub release of `release-repo.txt`, the manifest the Windows
//! updater reads (`src-tauri/src/updater.rs`). https only; the request and
//! every redirect must stay on github.com or its release download hosts.
//! Only a strictly newer plain semver counts. Nothing is downloaded besides
//! that small manifest.

use risupost_server::app_shell::ShellHooks;
use serde_json::{json, Value as J};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const RELEASES_PAGE: &str = concat!("https://github.com/", env!("RISUPOST_RELEASE_REPO"), "/releases/latest");
const MANIFEST_URL: &str = concat!("https://github.com/", env!("RISUPOST_RELEASE_REPO"), "/releases/latest/download/latest.json");
const ALLOWED_HOSTS: [&str; 4] = [
    "github.com",
    "objects.githubusercontent.com",
    "release-assets.githubusercontent.com",
    "github-releases.githubusercontent.com",
];
const MAX_REDIRECTS: usize = 6;
const CHECK_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_MANIFEST_BYTES: usize = 1024 * 1024;
/// Automatic checks: at most this often, whatever the page asks.
const AUTO_RECHECK: Duration = Duration::from_secs(10 * 60);
/// "Check now": at most this often.
const FORCED_RECHECK: Duration = Duration::from_secs(15);
const MAX_NOTES_CHARS: usize = 20_000;

#[derive(Clone, Default)]
struct State {
    phase: &'static str,
    available: Option<(String, String, Option<f64>)>,
    checked_at: Option<f64>,
    checked_instant: Option<Instant>,
    error: Option<(String, String)>,
}

pub struct Hooks {
    current: String,
    state: Mutex<State>,
}

fn now_ms() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as f64).unwrap_or(0.0)
}

impl Hooks {
    pub fn new(current: String) -> Self {
        Hooks { current: current.trim().trim_start_matches('v').to_string(), state: Mutex::new(State { phase: "idle", ..Default::default() }) }
    }

    fn status(&self) -> J {
        let st = self.state.lock().unwrap_or_else(|e| e.into_inner()).clone();
        json!({
            "supported": true,
            "platform": "ios",
            "current": self.current,
            "phase": st.phase,
            "available": st.available.as_ref().map(|(v, notes, date)| json!({"version": v, "notes": notes, "date": date})),
            "checkedAt": st.checked_at,
            "error": st.error.as_ref().map(|(code, message)| json!({"code": code, "message": message})),
            "progress": J::Null,
            "releasePage": RELEASES_PAGE,
            "testBuild": false,
        })
    }

    fn check(&self, force: bool) {
        {
            let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
            let gap = if force { FORCED_RECHECK } else { AUTO_RECHECK };
            if st.phase == "checking" || st.checked_instant.is_some_and(|t| t.elapsed() < gap) {
                return;
            }
            st.phase = "checking";
        }
        let result = fetch_manifest();
        let mut st = self.state.lock().unwrap_or_else(|e| e.into_inner());
        st.checked_at = Some(now_ms());
        st.checked_instant = Some(Instant::now());
        match result {
            Ok(m) => {
                st.error = None;
                if is_newer(&self.current, &m.version) {
                    log::info!("[Update] {} is out (running {})", m.version, self.current);
                    st.available = Some((m.version, m.notes, m.date));
                    st.phase = "available";
                } else {
                    st.available = None;
                    st.phase = "upToDate";
                }
            }
            Err(e) => {
                log::warn!("[Update] check failed: {e}");
                st.error = Some(("CHECK_FAILED".into(), e));
                st.phase = "failed";
            }
        }
    }
}

impl ShellHooks for Hooks {
    fn notify(&self, title: &str, body: &str) {
        if let Some(f) = crate::callbacks().notify {
            let (t, b) = (crate::c_string(title), crate::c_string(body));
            f(t.as_ptr(), b.as_ptr());
        }
    }

    fn pick_folder(&self, _title: &str, _start: &Path) -> Option<PathBuf> {
        None
    }

    fn update_status(&self) -> Option<J> {
        Some(self.status())
    }

    fn update_check(&self, force: bool) -> Option<J> {
        self.check(force);
        Some(self.status())
    }

    /// Opens the release page in the system browser; nothing is installed here.
    fn update_install(&self) -> Option<J> {
        let available = self.state.lock().unwrap_or_else(|e| e.into_inner()).available.is_some();
        if !available {
            return Some(json!({"status": "none"}));
        }
        match crate::callbacks().open_url {
            Some(f) => {
                let u = crate::c_string(RELEASES_PAGE);
                f(u.as_ptr());
                Some(json!({"status": "opened"}))
            }
            None => None,
        }
    }
}

struct Manifest {
    version: String,
    notes: String,
    date: Option<f64>,
}

fn url_allowed(u: &reqwest::Url) -> bool {
    u.scheme() == "https" && u.host_str().is_some_and(|h| ALLOWED_HOSTS.contains(&h)) && u.port().is_none()
}

/// The hook runs on the server's blocking pool, inside its runtime.
fn fetch_manifest() -> Result<Manifest, String> {
    let handle = tokio::runtime::Handle::try_current().map_err(|_| "no runtime".to_string())?;
    handle.block_on(async {
        let client = reqwest::Client::builder()
            .timeout(CHECK_TIMEOUT)
            .redirect(reqwest::redirect::Policy::custom(|a| {
                if a.previous().len() >= MAX_REDIRECTS || !url_allowed(a.url()) {
                    a.stop()
                } else {
                    a.follow()
                }
            }))
            .user_agent(concat!("RisuPost-iOS/", env!("CARGO_PKG_VERSION")))
            .build()
            .map_err(|e| e.to_string())?;
        let mut resp = client.get(MANIFEST_URL).send().await.map_err(|e| e.to_string())?;
        if !url_allowed(resp.url()) {
            return Err("redirected outside GitHub".into());
        }
        if !resp.status().is_success() {
            return Err(format!("HTTP {}", resp.status().as_u16()));
        }
        let mut body = Vec::new();
        while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
            if body.len() + chunk.len() > MAX_MANIFEST_BYTES {
                return Err("manifest too large".into());
            }
            body.extend_from_slice(&chunk);
        }
        parse_manifest(&body)
    })
}

fn parse_manifest(body: &[u8]) -> Result<Manifest, String> {
    let v: J = serde_json::from_slice(body).map_err(|e| format!("manifest: {e}"))?;
    let version = v.get("version").and_then(J::as_str).ok_or("manifest without version")?.trim().trim_start_matches('v').to_string();
    if parse_semver(&version).is_none() {
        return Err(format!("manifest version {version:?} is not semver"));
    }
    let notes: String = v.get("notes").and_then(J::as_str).unwrap_or("").chars().take(MAX_NOTES_CHARS).collect();
    // RFC 3339 dates are left to the page as null; only the version matters here.
    Ok(Manifest { version, notes, date: None })
}

/// (core, pre-release identifiers), build metadata dropped; None when not plain semver.
fn parse_semver(s: &str) -> Option<([u64; 3], Vec<String>)> {
    let s = s.split('+').next()?;
    let (core, pre) = match s.split_once('-') {
        Some((c, p)) => (c, p.split('.').map(str::to_string).collect::<Vec<_>>()),
        None => (s, Vec::new()),
    };
    if pre.iter().any(|p| p.is_empty()) {
        return None;
    }
    let mut parts = core.split('.');
    let mut out = [0u64; 3];
    for slot in &mut out {
        let p = parts.next()?;
        if p.is_empty() || !p.bytes().all(|b| b.is_ascii_digit()) || (p.len() > 1 && p.starts_with('0')) {
            return None;
        }
        *slot = p.parse().ok()?;
    }
    if parts.next().is_some() {
        return None;
    }
    Some((out, pre))
}

/// Strictly newer (semver order, as src/ts/native/appUpdateModel.ts).
pub fn is_newer(current: &str, offered: &str) -> bool {
    let (Some((a, ap)), Some((b, bp))) = (parse_semver(current), parse_semver(offered)) else { return false };
    if a != b {
        return b > a;
    }
    if ap.is_empty() || bp.is_empty() {
        return bp.is_empty() && !ap.is_empty();
    }
    for i in 0..ap.len().max(bp.len()) {
        let (Some(x), Some(y)) = (ap.get(i), bp.get(i)) else { return bp.len() > ap.len() };
        let (xn, yn) = (x.parse::<u64>().ok().filter(|_| x.bytes().all(|c| c.is_ascii_digit())), y.parse::<u64>().ok().filter(|_| y.bytes().all(|c| c.is_ascii_digit())));
        let ord = match (xn, yn) {
            (Some(p), Some(q)) => p.cmp(&q),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => x.cmp(y),
        };
        if ord != std::cmp::Ordering::Equal {
            return ord == std::cmp::Ordering::Less;
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_order() {
        assert!(is_newer("0.8.0", "0.8.1"));
        assert!(is_newer("0.8.0", "1.0.0"));
        assert!(!is_newer("0.8.0", "0.8.0"));
        assert!(!is_newer("0.8.1", "0.8.0"));
        assert!(is_newer("0.8.0-beta.1", "0.8.0"));
        assert!(!is_newer("0.8.0", "0.8.0-beta.2"));
        assert!(is_newer("0.8.0-beta.1", "0.8.0-beta.2"));
        assert!(is_newer("0.8.0-beta", "0.8.0-beta.1"));
        assert!(is_newer("0.8.0-1", "0.8.0-alpha"));
        assert!(!is_newer("0.8.0", "nightly"));
        assert!(!is_newer("0.8.0", "08.1.0"));
    }

    #[test]
    fn manifest_parsing() {
        let m = parse_manifest(br#"{"version":"v0.9.0","notes":"new","pub_date":"2026-12-01T00:00:00Z","platforms":{}}"#).unwrap();
        assert_eq!(m.version, "0.9.0");
        assert_eq!(m.notes, "new");
        assert!(parse_manifest(br#"{"notes":"x"}"#).is_err());
        assert!(parse_manifest(br#"{"version":"latest"}"#).is_err());
    }

    #[test]
    fn only_github_hosts() {
        assert!(url_allowed(&"https://github.com/a/b/releases/latest/download/latest.json".parse().unwrap()));
        assert!(url_allowed(&"https://release-assets.githubusercontent.com/x".parse().unwrap()));
        assert!(!url_allowed(&"http://github.com/a".parse().unwrap()));
        assert!(!url_allowed(&"https://github.com:8443/a".parse().unwrap()));
        assert!(!url_allowed(&"https://example.com/a".parse().unwrap()));
    }

    #[test]
    fn status_shape_matches_the_page() {
        let h = Hooks::new("v0.8.0".into());
        let s = h.status();
        assert_eq!(s["supported"], true);
        assert_eq!(s["platform"], "ios");
        assert_eq!(s["current"], "0.8.0");
        assert_eq!(s["phase"], "idle");
        assert!(s["releasePage"].as_str().unwrap().starts_with("https://github.com/"));
        assert_eq!(h.update_install().unwrap()["status"], "none");
    }
}
