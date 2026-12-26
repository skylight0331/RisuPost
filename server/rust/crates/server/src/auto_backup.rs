//! Scheduled automatic `.bin` backup & retention rotation (v1.4.0).
//!
//! Creates `risu-auto-backup-<ts>.bin` in the configured server backups directory
//! on a configurable interval (default 24h) and retains the latest `keepCount`
//! scheduled backups without touching manually saved `risu-backup-*.bin` files.

use crate::backup::{self, ExportPlan};
use crate::body::{self, JsBody};
use crate::value::Value;
use crate::express::{self, Resp};
use crate::routes::backup::{backups_dir, build_plan};
use crate::state::{ActiveOpts, AppState};
use axum::extract::{Request, State};
use axum::routing::{get, post};
use axum::Router;
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

const KV_SETTINGS: &str = "config/maintenance/auto-backup-settings";
const KV_LAST: &str = "config/maintenance/auto-backup-last";
const AUTO_PREFIX: &str = "risu-auto-backup-";
const BOOT_DELAY: Duration = Duration::from_secs(180);
const CHECK_INTERVAL: Duration = Duration::from_secs(600);

static AUTO_RUNNING: AtomicBool = AtomicBool::new(false);

struct AutoGuard;
impl Drop for AutoGuard {
    fn drop(&mut self) {
        AUTO_RUNNING.store(false, Ordering::SeqCst);
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoBackupSettings {
    pub enabled: bool,
    pub interval_hours: u32,
    pub keep_count: usize,
}

impl Default for AutoBackupSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            interval_hours: 24,
            keep_count: 5,
        }
    }
}

impl AutoBackupSettings {
    fn normalized(mut self) -> Self {
        self.interval_hours = self.interval_hours.clamp(1, 720);
        self.keep_count = self.keep_count.clamp(1, 30);
        self
    }
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoBackupLast {
    pub last_run_at: i64,
    #[serde(default)]
    pub started_at: i64,
    #[serde(default)]
    pub finished_at: i64,
    pub ok: bool,
    pub filename: Option<String>,
    pub bytes: u64,
    pub pruned: usize,
    pub error: Option<String>,
}

impl AutoBackupLast {
    fn normalized(mut self) -> Self {
        if self.finished_at == 0 {
            self.finished_at = self.last_run_at;
        }
        if self.started_at == 0 {
            self.started_at = self.finished_at;
        }
        if self.last_run_at == 0 {
            self.last_run_at = self.finished_at;
        }
        self
    }
}

pub fn is_auto_backup_filename(name: &str) -> bool {
    name.strip_prefix(AUTO_PREFIX)
        .and_then(|r| r.strip_suffix(".bin"))
        .map(|d| !d.is_empty() && d.bytes().all(|b| b.is_ascii_digit()))
        .unwrap_or(false)
}

pub fn prune_old_auto_backups(dir: &Path, keep_count: usize) -> usize {
    let Ok(rd) = std::fs::read_dir(dir) else { return 0 };
    let mut files: Vec<(u64, std::path::PathBuf)> = Vec::new();
    for entry in rd.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !is_auto_backup_filename(&name) {
            continue;
        }
        let ts = name[AUTO_PREFIX.len()..name.len() - 4].parse::<u64>().unwrap_or(0);
        files.push((ts, entry.path()));
    }
    if files.len() <= keep_count {
        return 0;
    }
    files.sort_by(|a, b| b.0.cmp(&a.0));
    let mut pruned = 0usize;
    for (_, path) in files.into_iter().skip(keep_count) {
        if std::fs::remove_file(path).is_ok() {
            pruned += 1;
        }
    }
    pruned
}

fn read_settings(s: &AppState) -> AutoBackupSettings {
    s.kv.get(KV_SETTINGS)
        .ok()
        .flatten()
        .and_then(|b| serde_json::from_slice::<AutoBackupSettings>(&b).ok())
        .map(AutoBackupSettings::normalized)
        .unwrap_or_default()
}

fn write_settings(s: &AppState, cfg: &AutoBackupSettings) -> Result<(), String> {
    let bytes = serde_json::to_vec(cfg).map_err(|e| e.to_string())?;
    s.kv.set(KV_SETTINGS, &bytes).map_err(|e| e.to_string())
}

fn read_last(s: &AppState) -> Option<AutoBackupLast> {
    s.kv.get(KV_LAST)
        .ok()
        .flatten()
        .and_then(|b| serde_json::from_slice::<AutoBackupLast>(&b).ok())
}

fn write_last(s: &AppState, last: &AutoBackupLast) {
    if let Ok(bytes) = serde_json::to_vec(last) {
        let _ = s.kv.set(KV_LAST, &bytes);
    }
}

pub async fn run_scheduled_backup(s: &AppState, keep_count: usize) -> AutoBackupLast {
    let now = crate::auth::now_ms();
    if s.import_in_progress.load(Ordering::SeqCst) || s.stopping.load(Ordering::SeqCst) {
        return AutoBackupLast {
            last_run_at: now,
            started_at: now,
            finished_at: crate::auth::now_ms(),
            ok: false,
            filename: None,
            bytes: 0,
            pruned: 0,
            error: Some("Skipped because backup/import or shutdown is in progress".into()),
        };
    }
    if AUTO_RUNNING.swap(true, Ordering::SeqCst) {
        return AutoBackupLast {
            last_run_at: now,
            started_at: now,
            finished_at: crate::auth::now_ms(),
            ok: false,
            filename: None,
            bytes: 0,
            pruned: 0,
            error: Some("Scheduled backup already running".into()),
        };
    }
    let _guard = AutoGuard;
    let dir = backups_dir(s);
    if let Err(e) = std::fs::create_dir_all(&dir) {
        let res = AutoBackupLast {
            last_run_at: now,
            started_at: now,
            finished_at: crate::auth::now_ms(),
            ok: false,
            filename: None,
            bytes: 0,
            pruned: 0,
            error: Some(format!("Cannot create backups directory: {e}")),
        };
        write_last(s, &res);
        return res;
    }

    let plan = match build_plan(s, false, false, true).await {
        Ok(Some(p)) => p,
        Ok(None) => ExportPlan {
            entries: backup::export_entries(&s.kv, &s.cfg.save_dir(), false, None, true).unwrap_or_default(),
            db: None,
        },
        Err(e) => {
            let res = AutoBackupLast {
                last_run_at: now,
                started_at: now,
                finished_at: crate::auth::now_ms(),
                ok: false,
                filename: None,
                bytes: 0,
                pruned: 0,
                error: Some(e),
            };
            write_last(s, &res);
            return res;
        }
    };

    let need = (plan.total_bytes() as f64 * 1.05).ceil() as u64;
    if let Some(free) = backup::disk_free(&dir) {
        if need > 0 && free < need {
            let res = AutoBackupLast {
                last_run_at: now,
                started_at: now,
                finished_at: crate::auth::now_ms(),
                ok: false,
                filename: None,
                bytes: 0,
                pruned: 0,
                error: Some(format!(
                    "Insufficient disk space (need ~{} MB, free {} MB)",
                    need / 1048576,
                    free / 1048576
                )),
            };
            write_last(s, &res);
            return res;
        }
    }

    let kv = Arc::clone(&s.kv);
    let write_res = tokio::task::spawn_blocking(move || -> Result<(String, u64, usize), String> {
        use std::io::Write;
        let filename = format!("{AUTO_PREFIX}{now}.bin");
        let fin = dir.join(&filename);
        let tmp = dir.join(format!("{filename}.tmp"));
        let res = (|| -> std::io::Result<u64> {
            let mut f = std::io::BufWriter::with_capacity(1 << 20, std::fs::File::create(&tmp)?);
            for e in &plan.entries {
                let Some(v) = backup::read_entry(&kv, e).or_else(|| backup::read_entry(&kv, e)) else {
                    return Err(std::io::Error::other(format!("Backup entry disappeared while saving: {}", e.name)));
                };
                let hdr = backup::try_entry_header(&e.name, v.len() as u64).map_err(std::io::Error::other)?;
                f.write_all(&hdr)?;
                f.write_all(&v)?;
            }
            if let Some(db) = plan.db.as_ref().filter(|d| !d.is_empty()) {
                let hdr = backup::try_entry_header("database.risudat", db.len() as u64).map_err(std::io::Error::other)?;
                f.write_all(&hdr)?;
                f.write_all(db)?;
            }
            f.flush()?;
            drop(f);
            std::fs::rename(&tmp, &fin)?;
            Ok(std::fs::metadata(&fin)?.len())
        })();
        match res {
            Ok(bytes) => {
                let pruned = prune_old_auto_backups(&dir, keep_count);
                let _ = crate::memory::purge_os_allocator();
                Ok((filename, bytes, pruned))
            }
            Err(e) => {
                let _ = std::fs::remove_file(&tmp);
                let _ = crate::memory::purge_os_allocator();
                Err(e.to_string())
            }
        }
    })
    .await;

    let finished_at = crate::auth::now_ms();
    let last = match write_res {
        Ok(Ok((filename, bytes, pruned))) => {
            log::info!(
                "[AutoBackup] Saved {} ({:.1} MB), pruned {} old auto backup(s)",
                filename,
                bytes as f64 / 1048576.0,
                pruned
            );
            AutoBackupLast {
                last_run_at: finished_at,
                started_at: now,
                finished_at,
                ok: true,
                filename: Some(filename),
                bytes,
                pruned,
                error: None,
            }
        }
        Ok(Err(e)) => {
            log::warn!("[AutoBackup] Failed: {e}");
            AutoBackupLast {
                last_run_at: finished_at,
                started_at: now,
                finished_at,
                ok: false,
                filename: None,
                bytes: 0,
                pruned: 0,
                error: Some(e),
            }
        }
        Err(e) => AutoBackupLast {
            last_run_at: finished_at,
            started_at: now,
            finished_at,
            ok: false,
            filename: None,
            bytes: 0,
            pruned: 0,
            error: Some(e.to_string()),
        },
    };
    write_last(s, &last);
    last
}

pub fn router(state: &AppState) -> Router<AppState> {
    let is_test = state.cfg.env.get("VITEST").is_some() || std::env::var("VITEST").is_ok();
    if !is_test {
        if let Ok(rt) = tokio::runtime::Handle::try_current() {
            let weak = Arc::downgrade(&state.0);
            rt.spawn(async move {
                tokio::time::sleep(BOOT_DELAY).await;
                let mut tick = tokio::time::interval(CHECK_INTERVAL);
                loop {
                    tick.tick().await;
                    let Some(inner) = weak.upgrade() else { return };
                    let app = AppState(inner);
                    if app.stopping.load(Ordering::SeqCst) {
                        return;
                    }
                    let cfg = read_settings(&app);
                    if !cfg.enabled {
                        continue;
                    }
                    let interval_ms = (cfg.interval_hours as i64) * 3_600_000;
                    let last_at = read_last(&app).map(|l| l.last_run_at).unwrap_or(0);
                    let now = crate::auth::now_ms();
                    if now.saturating_sub(last_at) >= interval_ms {
                        // Never run a scheduled full-DB backup during or right after
                        // an LLM generation (avoids end-of-reply RAM spikes / LMK kills).
                        if crate::model_jobs::busy_or_recent(60_000) {
                            continue;
                        }
                        // On mobile shells, never start heavy full-DB backups while
                        // backgrounded under strict OS LMK limits.
                        #[cfg(any(target_os = "android", target_os = "ios"))]
                        if !crate::app_shell::screen_visible() {
                            continue;
                        }
                        let _ = run_scheduled_backup(&app, cfg.keep_count).await;
                    }
                }
            });
        }
    }
    Router::new()
        .route("/api/backup/auto/settings", get(settings_get).put(settings_put))
        .route("/api/backup/auto/run", post(run_now))
}

fn status_payload(s: &AppState, cfg: &AutoBackupSettings, last: Option<AutoBackupLast>) -> serde_json::Value {
    let last = last.map(AutoBackupLast::normalized);
    let next_due_at = if cfg.enabled {
        let base = last.as_ref().map(|l| l.finished_at).unwrap_or_else(crate::auth::now_ms);
        Some(base + (cfg.interval_hours as i64) * 3_600_000)
    } else {
        None
    };
    let dir = backups_dir(s).to_string_lossy().into_owned();
    json!({
        "ok": last.as_ref().map(|l| l.ok).unwrap_or(true),
        "settings": cfg,
        "last": last,
        "nextDueAt": next_due_at,
        "dir": dir,
        "running": AUTO_RUNNING.load(Ordering::SeqCst),
    })
}

async fn settings_get(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    let cfg = read_settings(&s);
    let last = read_last(&s);
    express::json(200, &status_payload(&s, &cfg, last))
}

async fn settings_put(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    if let Err(r) = s.check_active_session(req.headers(), ActiveOpts { changes_data: false, ..Default::default() }) {
        return r;
    }
    let (parts, raw_body) = req.into_parts();
    let body = match body::parse_js(&parts.headers, raw_body).await {
        Ok(JsBody::Json(v)) => v,
        Ok(_) => Value::new_obj(),
        Err(r) => return r,
    };
    let mut cfg = read_settings(&s);
    if !body.get("enabled").is_undefined() {
        cfg.enabled = body.get("enabled").truthy();
    }
    if let Some(h) = body.get("intervalHours").as_f64() {
        cfg.interval_hours = h.round() as u32;
    }
    if let Some(k) = body.get("keepCount").as_f64() {
        cfg.keep_count = k.round() as usize;
    }
    cfg = cfg.normalized();
    if let Err(e) = write_settings(&s, &cfg) {
        return express::error(500, e);
    }
    let last = read_last(&s);
    express::json(200, &status_payload(&s, &cfg, last))
}

async fn run_now(State(s): State<AppState>, req: Request) -> Resp {
    if let Err(r) = s.check_auth(req.headers()) {
        return r;
    }
    if let Err(r) = s.check_active_session(req.headers(), ActiveOpts { changes_data: false, ..Default::default() }) {
        return r;
    }
    let cfg = read_settings(&s);
    let last = run_scheduled_backup(&s, cfg.keep_count).await;
    let status = if last.ok { 200 } else { 500 };
    let mut payload = status_payload(&s, &cfg, Some(last.clone()));
    if !last.ok {
        payload["error"] = json!(last.error.unwrap_or_else(|| "Auto-backup failed".into()));
    }
    express::json(status, &payload)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prunes_only_auto_backups_beyond_keep_count() {
        let dir = std::env::temp_dir().join(format!("risupost_auto_backup_test_{}", crate::auth::now_ms()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        for ts in [1000u64, 2000, 3000, 4000] {
            std::fs::write(dir.join(format!("risu-auto-backup-{ts}.bin")), b"x").unwrap();
        }
        // Manual backup must NEVER be pruned
        std::fs::write(dir.join("risu-backup-500.bin"), b"manual").unwrap();

        let pruned = prune_old_auto_backups(&dir, 2);
        assert_eq!(pruned, 2);
        assert!(dir.join("risu-auto-backup-4000.bin").exists());
        assert!(dir.join("risu-auto-backup-3000.bin").exists());
        assert!(!dir.join("risu-auto-backup-2000.bin").exists());
        assert!(!dir.join("risu-auto-backup-1000.bin").exists());
        assert!(dir.join("risu-backup-500.bin").exists());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
