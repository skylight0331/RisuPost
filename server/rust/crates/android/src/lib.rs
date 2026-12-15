//! JNI entry points for the Android shell. Replaces the `libnode.so` child
//! process: `ServerService` loads `librisupost_android.so` and calls
//!
//! ```kotlin
//! object NativeServer {
//!     init { System.loadLibrary("risupost_android") }
//!     // Starts the server (or returns the port of the one already running).
//!     // Returns the bound port; on failure throws IllegalStateException
//!     // (message = reason, also in logcat, tag "RisuPost") and returns -1.
//!     // appZip/appZipOffset/appZipLength: the screen (dist) as a zip inside a
//!     // bigger file (assets/payload.zip stored in the APK); appZip "" = serve
//!     // appRoot/dist from disk instead; appZipLength < 0 = to the end of the file.
//!     @JvmStatic external fun start(dataDir: String, appRoot: String, appZip: String, appZipOffset: Long, appZipLength: Long, port: Int, shellToken: String, deviceName: String): Int
//!     // Flush + WAL checkpoint, waits up to timeoutMs; true when finished.
//!     // When it times out the shutdown keeps going in the background and the
//!     // next start() waits for it, so two servers never open one data folder.
//!     @JvmStatic external fun stop(timeoutMs: Long): Boolean
//! }
//! ```
//! The values ServerService.kt used to pass to Node as environment variables
//! go into `Config` here (`android_config`).
//!
//! Shell hooks (`app_shell::ShellHooks`) are not installed: on Android the
//! page talks to the shell directly through the WebView's `RisuPostApp`
//! JavaScript interface (notifications, opened/shared files), as it did with
//! the Node server. Folder picking / data-location are Windows-only.

use jni::objects::{JClass, JString};
use jni::sys::{jboolean, jint, jlong, JNI_FALSE, JNI_TRUE};
use jni::JNIEnv;
use risupost_server::shell_slot::{self, panic_text, ServerSlot};
use risupost_server::Config;
use std::collections::HashMap;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;
use std::time::Duration;

/// The server this process runs (start/stop/wait for an earlier stop: `shell_slot`).
static SLOT: ServerSlot<()> = ServerSlot::new(());

#[cfg(target_os = "android")]
mod alog {
    use std::ffi::CString;
    use std::os::raw::{c_char, c_int};
    #[link(name = "log")]
    extern "C" {
        fn __android_log_write(prio: c_int, tag: *const c_char, text: *const c_char) -> c_int;
    }
    pub struct Logcat;
    impl log::Log for Logcat {
        fn enabled(&self, m: &log::Metadata) -> bool {
            m.level() <= log::Level::Info
        }
        fn log(&self, r: &log::Record) {
            if !self.enabled(r.metadata()) {
                return;
            }
            let prio = match r.level() {
                log::Level::Error => 6,
                log::Level::Warn => 5,
                log::Level::Info => 4,
                _ => 3,
            };
            let msg = CString::new(r.args().to_string().replace('\0', " ")).unwrap_or_default();
            let tag = c"RisuPost";
            unsafe { __android_log_write(prio, tag.as_ptr(), msg.as_ptr()) };
        }
        fn flush(&self) {}
    }
    pub fn init() {
        static L: Logcat = Logcat;
        if log::set_logger(&L).is_ok() {
            log::set_max_level(log::LevelFilter::Info);
        }
    }
}

fn init_logging() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        #[cfg(target_os = "android")]
        alog::init();
        #[cfg(not(target_os = "android"))]
        risupost_server::logging::init();
        // stderr goes nowhere on Android; put panics (caught or not) in logcat.
        shell_slot::log_panics();
    });
}

fn jstr(env: &mut JNIEnv, s: &JString) -> String {
    env.get_string(s).map(|s| s.into()).unwrap_or_default()
}

/// Same variables ServerService.kt passed to the Node process (0.3.1).
pub fn android_config(
    data_dir: String,
    app_root: String,
    app_zip: Option<(String, u64, Option<u64>)>,
    port: u16,
    shell_token: String,
    device_name: String,
) -> Config {
    let mut env = HashMap::new();
    // 0.4.0: the screen straight out of the APK (Config.app_zip, PORTING.md 0절).
    if let Some((path, offset, length)) = app_zip {
        env.insert("RISUPOST_APP_ZIP".into(), path);
        env.insert("RISUPOST_APP_ZIP_OFFSET".into(), offset.to_string());
        if let Some(length) = length {
            env.insert("RISUPOST_APP_ZIP_LENGTH".into(), length.to_string());
        }
        // Loopback WebView: hand stored deflate over as gzip instead of re-encoding to br.
        env.insert("RISUPOST_APP_ZIP_PREFER_GZIP".into(), "1".into());
    }
    env.insert("PORT".into(), port.to_string());
    env.insert("RISUPOST_MOBILE_BROWSER".into(), "1".into());
    env.insert("POCKETRISU_HOST".into(), "127.0.0.1".into());
    env.insert("POCKETRISU_APP_ROOT".into(), app_root);
    env.insert("POCKETRISU_SHELL_TOKEN".into(), shell_token);
    env.insert("RISUPOST_SHELL_PLATFORM".into(), "android".into());
    env.insert("RISU_TUNNEL_DISABLED".into(), "true".into());
    env.insert("RISU_UPDATE_CHECK".into(), "false".into());
    env.insert("NODE_ENV".into(), "production".into());
    if !device_name.is_empty() {
        env.insert("POCKETRISU_DEVICE_NAME".into(), device_name);
    }
    Config::from_map(env, PathBuf::from(data_dir))
}

/// Start the server, or return the running one's port.
pub fn start_server(cfg: Config) -> Result<u16, String> {
    SLOT.start_with(|| {
        if cfg.data_dir.as_os_str().is_empty() {
            return Err("no data directory".into());
        }
        let h = risupost_server::start(cfg).map_err(|e| e.to_string())?;
        let port = h.port;
        log::info!("[Server] native server listening on 127.0.0.1:{port}");
        Ok((h, ()))
    })
}

/// Shut down (flush + WAL checkpoint). True when it finished within `timeout`.
/// When it times out the shutdown keeps going in the background and the next
/// `start_server` waits for it.
pub fn stop_server(timeout: Duration) -> bool {
    SLOT.stop(timeout)
}

#[no_mangle]
pub extern "system" fn Java_dev_risupost_local_NativeServer_start<'l>(
    mut env: JNIEnv<'l>,
    _cls: JClass<'l>,
    data_dir: JString<'l>,
    app_root: JString<'l>,
    app_zip: JString<'l>,
    app_zip_offset: jlong,
    app_zip_length: jlong,
    port: jint,
    shell_token: JString<'l>,
    device_name: JString<'l>,
) -> jint {
    init_logging();
    let zip_path = jstr(&mut env, &app_zip);
    let zip = (!zip_path.is_empty()).then(|| {
        (zip_path, app_zip_offset.max(0) as u64, (app_zip_length >= 0).then_some(app_zip_length as u64))
    });
    let cfg = android_config(
        jstr(&mut env, &data_dir),
        jstr(&mut env, &app_root),
        zip,
        port.clamp(0, 65535) as u16,
        jstr(&mut env, &shell_token),
        jstr(&mut env, &device_name),
    );
    let result = catch_unwind(AssertUnwindSafe(|| start_server(cfg))).unwrap_or_else(|p| Err(format!("panic: {}", panic_text(&*p))));
    match result {
        Ok(p) => p as jint,
        Err(e) => {
            log::error!("[Server] start failed: {e}");
            let _ = env.throw_new("java/lang/IllegalStateException", format!("Server start failed: {e}"));
            -1
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_dev_risupost_local_NativeServer_stop<'l>(_env: JNIEnv<'l>, _cls: JClass<'l>, timeout_ms: jlong) -> jboolean {
    init_logging();
    let timeout = Duration::from_millis(timeout_ms.max(0) as u64);
    match catch_unwind(AssertUnwindSafe(|| stop_server(timeout))) {
        Ok(true) => JNI_TRUE,
        Ok(false) => JNI_FALSE,
        Err(p) => {
            log::error!("[Server] stop panicked: {}", panic_text(&*p));
            JNI_FALSE
        }
    }
}

/// Memory pressure from Android (`ComponentCallbacks2.onTrimMemory` level).
/// Drops the server's rebuildable caches (`risupost_server::release_memory`,
/// never blocks), then hands freed heap back to the system.
pub fn trim_memory(level: i32) {
    risupost_server::release_memory();
    let purged = purge_allocator();
    log::info!("[Server] trim memory (level {level}): allocator purge {}", if purged { "done" } else { "not available" });
}

/// bionic `mallopt(M_PURGE_ALL / M_PURGE)` (API 34 / 28+), looked up at run
/// time so the library still loads on API 24..27, which lack the options.
#[cfg(target_os = "android")]
fn purge_allocator() -> bool {
    use std::os::raw::{c_char, c_int, c_void};
    const RTLD_NOW: c_int = 2;
    const M_PURGE: c_int = -101;
    const M_PURGE_ALL: c_int = -104;
    #[link(name = "dl")]
    extern "C" {
        fn dlopen(name: *const c_char, flags: c_int) -> *mut c_void;
        fn dlsym(handle: *mut c_void, symbol: *const c_char) -> *mut c_void;
    }
    unsafe {
        let libc = dlopen(c"libc.so".as_ptr(), RTLD_NOW);
        if libc.is_null() {
            return false;
        }
        let sym = dlsym(libc, c"mallopt".as_ptr());
        if sym.is_null() {
            return false;
        }
        let mallopt: extern "C" fn(c_int, c_int) -> c_int = std::mem::transmute(sym);
        mallopt(M_PURGE_ALL, 0) == 1 || mallopt(M_PURGE, 0) == 1
    }
}

#[cfg(not(target_os = "android"))]
fn purge_allocator() -> bool {
    false
}

#[no_mangle]
pub extern "system" fn Java_dev_risupost_local_NativeServer_trimMemory<'l>(_env: JNIEnv<'l>, _cls: JClass<'l>, level: jint) {
    init_logging();
    if let Err(p) = catch_unwind(|| trim_memory(level)) {
        log::error!("[Server] trim memory panicked: {}", panic_text(&*p));
    }
}

/// The activity is started (true) or stopped (false); see `app_shell::set_screen_visible`.
#[no_mangle]
pub extern "system" fn Java_dev_risupost_local_NativeServer_setScreenVisible<'l>(_env: JNIEnv<'l>, _cls: JClass<'l>, visible: jboolean) {
    risupost_server::app_shell::set_screen_visible(visible != JNI_FALSE);
}
