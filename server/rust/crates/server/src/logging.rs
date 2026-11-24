//! Minimal `log` backend: one line per record to stdout (the shells redirect
//! stdout to `logs/server.log` / logcat), or to a writer the shell passes
//! (`init_with`). No formatting crates, no threads.

use std::io::Write;
use std::sync::Mutex;

struct Logger {
    level: log::LevelFilter,
    /// None = stdout.
    sink: Option<Mutex<Box<dyn Write + Send>>>,
}

impl log::Log for Logger {
    fn enabled(&self, metadata: &log::Metadata) -> bool {
        metadata.level() <= self.level
    }

    fn log(&self, record: &log::Record) {
        if !self.enabled(record.metadata()) {
            return;
        }
        let line = match record.level() {
            log::Level::Info => format!("{}\n", record.args()),
            lvl => format!("[{}] {}\n", lvl, record.args()),
        };
        match &self.sink {
            Some(w) => {
                let mut w = w.lock().unwrap_or_else(|e| e.into_inner());
                let _ = w.write_all(line.as_bytes());
                let _ = w.flush();
            }
            None => {
                let _ = std::io::stdout().lock().write_all(line.as_bytes());
            }
        }
    }

    fn flush(&self) {
        match &self.sink {
            Some(w) => {
                let _ = w.lock().unwrap_or_else(|e| e.into_inner()).flush();
            }
            None => {
                let _ = std::io::stdout().flush();
            }
        }
    }
}

fn env_level() -> log::LevelFilter {
    match std::env::var("RISUPOST_LOG").as_deref() {
        Ok("debug") => log::LevelFilter::Debug,
        Ok("trace") => log::LevelFilter::Trace,
        Ok("warn") => log::LevelFilter::Warn,
        _ => log::LevelFilter::Info,
    }
}

static LOGGER: std::sync::OnceLock<Logger> = std::sync::OnceLock::new();

fn install(logger: Logger) {
    let level = logger.level;
    let l = LOGGER.get_or_init(|| logger);
    if log::set_logger(l).is_ok() {
        log::set_max_level(level);
    }
}

/// Install the stdout logger once. Safe to call more than once (later calls no-op).
pub fn init() {
    install(Logger { level: env_level(), sink: None });
}

/// Install a logger that writes every line to `writer` (flushed per line),
/// e.g. the shell's `<data>/logs/server.log`. Only the first `init`/`init_with`
/// call in a process takes effect.
pub fn init_with(writer: Box<dyn Write + Send>) {
    install(Logger { level: env_level(), sink: Some(Mutex::new(writer)) });
}
