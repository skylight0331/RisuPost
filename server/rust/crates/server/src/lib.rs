//! RisuPost server core — Rust port of `server/node` (see `server/rust/PORTING.md`).
//!
//! Embedding:
//! - Tauri (Windows): `risupost_server::start(Config { .. })` inside the shell
//!   process, `handle.shutdown(..)` on exit.
//! - Android: `risupost-android` (JNI cdylib) calls the same `start`.
//! - Dev/tests: the `risupost-server` binary (`crates/server-bin`).

pub mod account_import; // 묶음 F
pub mod app_shell;
mod transfer_io;
pub mod archive;
pub mod asset_compress;
pub mod asset_manifest;
pub mod assets; // 묶음 E (2번): kv 에셋
pub mod auto_backup;
pub mod inlays; // 묶음 E (2번): 인레이 파일
pub mod progress; // 묶음 I (2번)
pub mod search; // 묶음 I (2번)
pub mod chat_stats; // 0.5.0 채팅 관리: GET /api/chat-stats
pub mod thumbs; // 묶음 E (2번): 썸네일·webp
pub mod auth;
pub mod backup;
pub mod body;
pub mod card_container; // 0.8.0 W4: charx / card PNG / risum unpack + pack
mod compressible_table;
pub mod config;
pub mod db;
pub mod doc_store; // R11 S1: the database document's storage layer (legacy database.bin; rows from S2)
pub mod doc_rows; // R11 S2-S4: the row format of the database document (format 2)
pub mod express;
pub mod jscoerce;
pub mod jshash;
pub mod jsjson;
pub mod jsonpatch;
pub mod kv;
pub mod lock; // 0.9.0 R8: poison-tolerant locking
pub mod logging;
pub mod logs_db;
pub mod maintenance;
pub mod memory; // 0.6.0: release_memory() for memory pressure
pub mod model_jobs;
pub mod plugin_storage;
pub mod proxy;
pub mod proxy_stream;
pub mod request_logs;
mod mime_table;
pub mod risusave;
pub mod routes;
pub mod rpack; // 0.8.0 W4: .risum byte map (src/ts/rpack)
mod browser_server;
#[cfg(feature = "personal-web")]
pub mod web_host;
pub mod server;
pub mod session_lock;
pub mod shell_slot; // 0.9.0 R8: start/stop of the one server in a mobile shell (Android, iOS)
pub mod snapshots;
pub mod state;
pub mod statics;
pub mod statics_zip; // dist straight out of a zip (APK asset)
pub mod storage_format; // 0.8.6: refuse a folder 0.9.0+ moved to its row format
pub mod sync;
pub mod value;
pub mod web_push;

pub use config::{AppZip, Config};
pub use memory::{flush_pending_now, release_memory};
pub use server::{run, start, ServerHandle, StartError};
