-- RisuRegion Sidecar Metadata Schema (Cloudflare D1 / SQLite)
-- Zero-RisuRealm-call design: stores ONLY cardId + user-generated metadata.
-- Never stores card text, images, prompts, or comments.

CREATE TABLE IF NOT EXISTS tag_votes (
    card_id TEXT NOT NULL,
    tag TEXT NOT NULL,
    voter_hash TEXT NOT NULL,
    vote INTEGER NOT NULL CHECK (vote IN (-1, 1)),
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (card_id, tag, voter_hash)
);
CREATE INDEX IF NOT EXISTS idx_tag_votes_card ON tag_votes(card_id);
CREATE INDEX IF NOT EXISTS idx_tag_votes_tag ON tag_votes(tag);

CREATE TABLE IF NOT EXISTS flag_votes (
    card_id TEXT NOT NULL,
    flag TEXT NOT NULL CHECK (flag IN ('nsfw_unflagged', 'broken_link')),
    voter_hash TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (card_id, flag, voter_hash)
);
CREATE INDEX IF NOT EXISTS idx_flag_votes_card ON flag_votes(card_id);

CREATE TABLE IF NOT EXISTS compat_votes (
    card_id TEXT NOT NULL,
    model TEXT NOT NULL CHECK (model IN ('claude', 'gemini', 'gpt', 'deepseek', 'local')),
    voter_hash TEXT NOT NULL,
    rating TEXT NOT NULL CHECK (rating IN ('great', 'ok', 'poor')),
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (card_id, model, voter_hash)
);
CREATE INDEX IF NOT EXISTS idx_compat_votes_card ON compat_votes(card_id);

CREATE TABLE IF NOT EXISTS collections (
    slug TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    items_json TEXT NOT NULL DEFAULT '[]',
    likes INTEGER NOT NULL DEFAULT 0,
    creator_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_collections_created ON collections(created_at DESC);

CREATE TABLE IF NOT EXISTS collection_likes (
    slug TEXT NOT NULL,
    voter_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (slug, voter_hash)
);

CREATE TABLE IF NOT EXISTS cooccur_pairs (
    card_a TEXT NOT NULL,
    card_b TEXT NOT NULL,
    weight INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (card_a, card_b)
);
CREATE INDEX IF NOT EXISTS idx_cooccur_a ON cooccur_pairs(card_a, weight DESC);
CREATE INDEX IF NOT EXISTS idx_cooccur_b ON cooccur_pairs(card_b, weight DESC);

CREATE TABLE IF NOT EXISTS cooccur_sync_log (
    voter_hash TEXT PRIMARY KEY,
    synced_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_recommends (
    card_id TEXT NOT NULL,
    voter_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (card_id, voter_hash)
);
CREATE INDEX IF NOT EXISTS idx_user_recommends_card ON user_recommends(card_id);

CREATE TABLE IF NOT EXISTS cloud_sync (
    sync_key_hash TEXT PRIMARY KEY,
    payload TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

-- Privacy-friendly anonymous active-user telemetry (DAU/WAU/MAU + platform/version).
-- Stores ONLY SHA-256 of a random per-install UUID, KST day, platform, version, and lang.
-- Never stores IP addresses, chats, prompts, or user identities.
CREATE TABLE IF NOT EXISTS app_pings (
    day TEXT NOT NULL,
    client_hash TEXT NOT NULL,
    platform TEXT NOT NULL,
    version TEXT NOT NULL,
    lang TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (day, client_hash)
);
CREATE INDEX IF NOT EXISTS idx_app_pings_day ON app_pings(day);
CREATE INDEX IF NOT EXISTS idx_app_pings_client ON app_pings(client_hash);

CREATE TABLE IF NOT EXISTS app_clients (
    client_hash TEXT PRIMARY KEY,
    first_day TEXT NOT NULL,
    last_day TEXT NOT NULL,
    platform TEXT NOT NULL,
    version TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_app_clients_last_day ON app_clients(last_day);
