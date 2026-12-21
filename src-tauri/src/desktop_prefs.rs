//! Desktop shell preferences (tray residency & OS autostart), stored in
//! `<default_data_dir>/desktop-prefs.json` so they survive data folder moves.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Mutex;

pub const PREFS_FILE: &str = "desktop-prefs.json";
pub const PREFS_TMP: &str = "desktop-prefs.json.tmp";

/// Set to true only when the user explicitly clicks "Quit" in the tray menu
/// (or the updater triggers a restart), allowing `CloseRequested` / `ExitRequested`
/// to actually terminate the process.
pub static QUITTING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopPrefs {
    #[serde(default)]
    pub close_to_tray: bool,
    #[serde(default)]
    pub start_minimized: bool,
    #[serde(default)]
    pub autostart: bool,
}

pub struct PrefsState {
    pub default_dir: PathBuf,
    pub prefs: Mutex<DesktopPrefs>,
    pub server_origin: Mutex<Option<String>>,
}

impl PrefsState {
    pub fn load(default_dir: PathBuf) -> Self {
        let prefs = read_prefs(&default_dir);
        Self {
            default_dir,
            prefs: Mutex::new(prefs),
            server_origin: Mutex::new(None),
        }
    }

    pub fn current(&self) -> DesktopPrefs {
        self.prefs.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn set_origin(&self, origin: String) {
        *self.server_origin.lock().unwrap_or_else(|e| e.into_inner()) = Some(origin);
    }

    pub fn origin(&self) -> Option<String> {
        self.server_origin.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn update(&self, patch: &serde_json::Value) -> Result<DesktopPrefs, String> {
        let mut next = self.current();
        if let Some(v) = patch.get("closeToTray").and_then(|v| v.as_bool()) {
            next.close_to_tray = v;
        }
        if let Some(v) = patch.get("startMinimized").and_then(|v| v.as_bool()) {
            next.start_minimized = v;
        }
        if let Some(v) = patch.get("autostart").and_then(|v| v.as_bool()) {
            apply_autostart(v)?;
            next.autostart = v;
        }
        write_prefs(&self.default_dir, &next)?;
        *self.prefs.lock().unwrap_or_else(|e| e.into_inner()) = next.clone();
        Ok(next)
    }
}

pub fn read_prefs(default_dir: &Path) -> DesktopPrefs {
    fs::read_to_string(default_dir.join(PREFS_FILE))
        .ok()
        .and_then(|s| serde_json::from_str::<DesktopPrefs>(&s).ok())
        .unwrap_or_default()
}

pub fn write_prefs(default_dir: &Path, prefs: &DesktopPrefs) -> Result<(), String> {
    let tmp = default_dir.join(PREFS_TMP);
    let fin = default_dir.join(PREFS_FILE);
    let data = serde_json::to_vec_pretty(prefs).map_err(|e| e.to_string())?;
    fs::write(&tmp, data).map_err(|e| format!("Cannot write {PREFS_FILE}: {e}"))?;
    fs::rename(&tmp, &fin).map_err(|e| format!("Cannot commit {PREFS_FILE}: {e}"))?;
    Ok(())
}

/// Enable or disable OS login autostart (launching minimized to tray).
pub fn apply_autostart(enable: bool) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| format!("Cannot locate executable: {e}"))?;
    let exe_str = crate::plain(exe).to_string_lossy().into_owned();

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
        let mut cmd = std::process::Command::new("reg.exe");
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        if enable {
            let val = format!("\"{exe_str}\" --minimized");
            cmd.args(["add", RUN_KEY, "/v", "RisuPost", "/t", "REG_SZ", "/d", &val, "/f"]);
        } else {
            cmd.args(["delete", RUN_KEY, "/v", "RisuPost", "/f"]);
        }
        let out = cmd.output().map_err(|e| format!("reg.exe failed: {e}"))?;
        if enable && !out.status.success() {
            return Err(format!(
                "Failed to register Windows autostart: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            ));
        }
        Ok(())
    }

    #[cfg(target_os = "linux")]
    {
        let base = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
            .ok_or("Cannot determine XDG config directory")?;
        let dir = base.join("autostart");
        let file = dir.join("risupost.desktop");
        if enable {
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let content = format!(
                "[Desktop Entry]\nType=Application\nName=RisuPost\nExec=\"{exe_str}\" --minimized\nX-GNOME-Autostart-enabled=true\n"
            );
            fs::write(&file, content).map_err(|e| e.to_string())?;
        } else {
            let _ = fs::remove_file(&file);
        }
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        let home = std::env::var_os("HOME").map(PathBuf::from).ok_or("Cannot determine HOME")?;
        let dir = home.join("Library").join("LaunchAgents");
        let file = dir.join("app.risupost.desktop.plist");
        if enable {
            fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let escaped = exe_str
                .replace('&', "&amp;")
                .replace('<', "&lt;")
                .replace('>', "&gt;");
            let plist = format!(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\">\n<dict>\n  <key>Label</key><string>app.risupost.desktop</string>\n  <key>ProgramArguments</key><array><string>{escaped}</string><string>--minimized</string></array>\n  <key>RunAtLoad</key><true/>\n</dict>\n</plist>\n"
            );
            fs::write(&file, plist).map_err(|e| e.to_string())?;
        } else {
            let _ = fs::remove_file(&file);
        }
        Ok(())
    }
}
