//! Runtime configuration. Mirrors the environment variables the Node server
//! reads (see PORTING.md "환경 변수"). Shells may also build a `Config`
//! directly instead of going through the process environment.

use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Clone, Debug)]
pub struct Config {
    /// `PORT` (default 6001).
    pub port: u16,
    /// `POCKETRISU_HOST`. `None` = all interfaces (dual-stack `::`), like Node.
    pub host: Option<String>,
    /// `POCKETRISU_APP_ROOT` (default: data dir). Holds `dist/`.
    pub app_root: PathBuf,
    /// Data directory (Node: `process.cwd()`). `save/` and `backups/` live here.
    pub data_dir: PathBuf,
    /// `POCKETRISU_SHELL_TOKEN`. Empty = no shell routes.
    pub shell_token: String,
    /// `RISUPOST_DEFAULT_DATA_DIR`.
    pub default_data_dir: Option<PathBuf>,
    /// `RISUPOST_SHELL_PLATFORM` (`windows` / `android` / empty).
    pub shell_platform: String,
    /// `POCKETRISU_CHUNK_THRESHOLD` (default 16 MiB).
    pub chunk_threshold: usize,
    /// `POCKETRISU_SESSION_WRITE_MAX_MS` (default 5 min).
    pub session_write_max_ms: u64,
    /// `POCKETRISU_BACKUP_INTERVAL_MS` (default 5 min).
    pub backup_interval_ms: u64,
    /// `RISU_UPDATE_CHECK` != "false".
    pub update_check: bool,
    /// `RISU_TUNNEL_DISABLED` == "true".
    pub tunnel_disabled: bool,
    /// Exit when stdin closes (shell contract of `server-main.cjs`).
    pub exit_on_stdin_close: bool,
    /// Every other variable, for the routes ported later (PORTING.md list).
    pub env: HashMap<String, String>,
    /// Serve the SPA (`dist/`) straight out of a zip instead of the
    /// `app_root/dist` folder (PORTING.md 0절 "정적 파일 zip 출처"). Env:
    /// `RISUPOST_APP_ZIP` (path), `RISUPOST_APP_ZIP_OFFSET`, `RISUPOST_APP_ZIP_LENGTH`
    /// (a zip stored uncompressed inside a bigger file, e.g. an APK asset).
    pub app_zip: Option<AppZip>,
    /// None on native builds and developer servers. Some("") is local only.
    #[cfg(feature = "personal-web")]
    pub web_origin: Option<String>,
}

/// A zip archive holding the SPA files: either a whole file (`offset` 0,
/// `length` None) or the byte range `[offset, offset + length)` of a larger
/// file (Android `AssetFileDescriptor`: APK path + start offset + length of a
/// `noCompress` asset). Entries may sit at the root (`index.html`,
/// `assets/…`) or under `dist/` — found automatically.
#[derive(Clone, Debug)]
pub struct AppZip {
    pub path: PathBuf,
    pub offset: u64,
    pub length: Option<u64>,
    /// Hand deflated entries over as gzip whenever the client takes gzip, even
    /// when it also takes br (Node would pick br): no inflate + brotli per
    /// request — the loopback WebView gains nothing from br. Content is the
    /// same after decoding. Env `RISUPOST_APP_ZIP_PREFER_GZIP=1`.
    pub prefer_gzip: bool,
}

fn parse_num<T: std::str::FromStr>(v: Option<&String>) -> Option<T> {
    v.and_then(|s| s.trim().parse::<T>().ok())
}

impl Config {
    /// Build from the process environment; data dir = current directory.
    pub fn from_env() -> Self {
        let env: HashMap<String, String> = std::env::vars().collect();
        let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        Self::from_map(env, cwd)
    }

    pub fn from_map(env: HashMap<String, String>, data_dir: PathBuf) -> Self {
        let get = |k: &str| env.get(k).filter(|v| !v.is_empty());
        let app_root = get("POCKETRISU_APP_ROOT")
            .map(PathBuf::from)
            .unwrap_or_else(|| data_dir.clone());
        Config {
            #[cfg(feature = "personal-web")]
            web_origin: None,
            port: parse_num(get("PORT")).unwrap_or(6001),
            host: get("POCKETRISU_HOST").cloned(),
            app_root,
            shell_token: get("POCKETRISU_SHELL_TOKEN").cloned().unwrap_or_default(),
            default_data_dir: get("RISUPOST_DEFAULT_DATA_DIR").map(PathBuf::from),
            shell_platform: get("RISUPOST_SHELL_PLATFORM").cloned().unwrap_or_default(),
            chunk_threshold: parse_num(get("POCKETRISU_CHUNK_THRESHOLD")).unwrap_or(16 * 1024 * 1024),
            session_write_max_ms: parse_num(get("POCKETRISU_SESSION_WRITE_MAX_MS")).unwrap_or(5 * 60 * 1000),
            backup_interval_ms: parse_num(get("POCKETRISU_BACKUP_INTERVAL_MS")).unwrap_or(5 * 60 * 1000),
            update_check: get("RISU_UPDATE_CHECK").map(|v| v != "false").unwrap_or(true),
            tunnel_disabled: get("RISU_TUNNEL_DISABLED").map(|v| v == "true").unwrap_or(false),
            exit_on_stdin_close: get("RISUPOST_EXIT_ON_STDIN_CLOSE").map(|v| v == "1").unwrap_or(false),
            data_dir,
            app_zip: get("RISUPOST_APP_ZIP").map(|p| AppZip {
                path: PathBuf::from(p),
                offset: parse_num(get("RISUPOST_APP_ZIP_OFFSET")).unwrap_or(0),
                length: parse_num(get("RISUPOST_APP_ZIP_LENGTH")),
                prefer_gzip: get("RISUPOST_APP_ZIP_PREFER_GZIP").map(|v| v == "1").unwrap_or(false),
            }),
            env,
        }
    }

    pub fn save_dir(&self) -> PathBuf {
        self.data_dir.join("save")
    }

    pub fn dist_dir(&self) -> PathBuf {
        self.app_root.join("dist")
    }
}
