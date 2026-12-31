//! Route table. One module per 경로 묶음 (PORTING.md); each next-stage agent
//! owns its module file and adds its routes in `router()` below only.

pub mod assets; // 묶음 E·I 일부 (2번)
pub mod auth;
pub mod backup;
pub mod containers; // 0.8.0 W4 (카드·모듈 풀기/묶기)
pub mod db;
pub mod misc;
pub mod proxy;
pub mod stats;
pub mod storage;

use crate::state::AppState;
use axum::routing::{get, post};
use axum::Router;

pub fn router(state: &AppState) -> Router<AppState> {
    let mut r = Router::new()
        // GET / (index injection); other dist files come from statics::static_layer.
        .route("/", get(crate::statics::index))
        // ── 인증 ──
        .route("/api/test_auth", get(auth::test_auth))
        .route("/api/login", post(auth::login))
        .route("/api/token/refresh", post(auth::token_refresh))
        .route("/api/session/lock-status", get(auth::lock_status))
        .route("/api/session/claim", post(auth::session_claim))
        .route("/api/session", post(auth::session))
        .route("/api/set_password", post(auth::set_password))
        .route("/api/crypto", post(auth::crypto))
        // ── 저장소 기본 ──
        .route("/api/read", get(storage::read))
        .route("/api/write", post(storage::write))
        .route("/api/remove", get(storage::remove))
        .route("/api/list", get(storage::list))
        .route("/api/assets/bulk-read", post(storage::bulk_read))
        .route("/api/assets/bulk-write", post(storage::bulk_write))
        // ── DB 문서·패치·대화 ──
        .route("/api/db/flush", post(db::db_flush))
        .route("/api/db/transfer-assets", post(db::transfer::assets))
        .route("/api/db/transfer-inlays", post(db::transfer::inlays))
        .route("/api/db/storage-format", get(db::storage_format_get))
        .route("/api/db/storage-format/revert", post(db::storage_format_revert))
        .route("/api/db/storage-format/setting", post(db::storage_format_setting))
        .route("/api/db/storage-format/drop-legacy-copy", post(db::storage_format_drop_legacy_copy))
        .route("/api/patch", post(db::patch))
        .route("/api/chat-content/import", post(db::transfer::import))
        .route("/api/chat-content/verify", post(db::transfer::verify))
        .route("/api/chat-content/{cha}/{idx}", get(db::chat_content_get).post(db::chat_content_post).patch(db::chat_content_post))
        .route("/api/plugin-storage/index", get(db::plugin_storage_index))
        .route("/api/plugin-storage/all", get(db::plugin_storage_all))
        .route("/api/asset-manifests/stats", get(db::manifests_stats))
        .route("/api/asset-manifests/owner/{kind}/{owner}", get(db::manifests_owner_get).patch(db::manifests_owner_patch))
        .route("/api/asset-manifests/resolve", post(db::manifests_resolve))
        .route("/api/asset-manifests/{id}", get(db::manifests_get))
        .route("/api/characters/archive-batch", post(db::archive_batch))
        .route("/api/characters/archived/inline", get(db::archived_inline))
        .route("/api/characters/{cha}/archive", post(db::archive_one).delete(db::archive_delete))
        .route("/api/characters/{cha}/activate", post(db::activate))
        .route("/api/db/archive/purge-orphans", post(db::purge_orphans));
    r = r.merge(proxy::router(state)); // 묶음 G/H (proxy, model-jobs, logs)
    r = r.merge(assets::router(state)); // 묶음 E·I 일부 (asset, inlays, progress, search)
    r = r.merge(misc::router()); // 묶음 L (비활성 응답·termux-notify)
    r = r.merge(crate::chat_stats::router()); // 0.5.0 채팅 관리 (GET /api/chat-stats)
    if let Some(a) = crate::app_shell::router(state) { r = r.merge(a); } // 묶음 J (토큰 있을 때만)
    r = r.merge(crate::maintenance::router(state)).merge(stats::router()); // 묶음 I (유지 관리·통계)
    r = r.merge(backup::router()); // 묶음 F (backup·snapshots·migration)
    r = r.merge(crate::asset_compress::router()); // 1.4.0 에셋 WebP 압축·정리
    r = r.merge(crate::auto_backup::router(state)); // 1.4.0 자동 백업 스케줄러
    r = r.merge(crate::web_push::router()); // 1.4.0 웹 푸시 & 클라우드 동기화 프록시
    r = r.merge(containers::router(state)); // 0.8.0 W4 (/api/containers/*; RISUPOST_CONTAINERS=0 끔)
    r = r.merge(crate::sync::router(state)); // 묶음 K (동기화, /api/session/release)
    if state.auth.shell_enabled() {
        r = r.route("/api/shell-login", post(auth::shell_login));
    }
    r
}
