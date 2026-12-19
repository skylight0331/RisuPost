// RisuRegion Sidecar Metadata API (Cloudflare Workers + D1)
// Strictly ZERO requests to RisuRealm; stores ONLY cardId + user-generated metadata.
// No comments/reviews endpoints or tables.

export interface Env {
    DB: D1Database
    ALLOWED_ORIGIN?: string
    STATS_TOKEN?: string
}

const VALID_ID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/
const VALID_TAG = /^[\p{L}\p{N}_\- ]{1,32}$/u
const VALID_SLUG = /^[a-z0-9]{6,24}$/
const VALID_VERSION = /^[0-9a-zA-Z._-]{1,24}$/
const VALID_LANG = /^[a-zA-Z-]{2,8}$/
const TELEMETRY_PLATFORMS = new Set(['android', 'ios', 'windows', 'macos', 'linux', 'web', 'personal-web', 'region-web', 'unknown'])
const COMPAT_MODELS = new Set(['claude', 'gemini', 'gpt', 'deepseek', 'local'])
const COMPAT_RATINGS = new Set(['great', 'ok', 'poor'])
const FLAGS = new Set(['nsfw_unflagged', 'broken_link'])

function kstDay(nowMs = Date.now()): string {
    return new Date(nowMs + 9 * 3600_000).toISOString().slice(0, 10)
}

function kstDayOffset(daysAgo: number): string {
    return kstDay(Date.now() - daysAgo * 86_400_000)
}

const MAX_JSON_BYTES = 524_288 // 512 KiB (for cloud sync payloads)
const COOCCUR_COOLDOWN_MS = 6 * 60 * 60 * 1000 // 6 hours per voter

function corsHeaders(env: Env, req: Request): Record<string, string> {
    const origin = env.ALLOWED_ORIGIN || req.headers.get('Origin') || '*'
    return {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, X-Voter-Token, Authorization',
        'Access-Control-Max-Age': '86400',
        'Vary': 'Origin',
    }
}

function json(data: unknown, status: number, env: Env, req: Request): Response {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            ...corsHeaders(env, req),
        },
    })
}

async function sha256Hex(input: string): Promise<string> {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
    return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('')
}

async function voterHash(req: Request): Promise<string> {
    const token = (req.headers.get('X-Voter-Token') || '').trim().slice(0, 96)
    const ip = req.headers.get('CF-Connecting-IP') || 'local'
    const raw = token.length >= 16 ? `t:${token}` : `ip:${ip}`
    return (await sha256Hex(raw)).slice(0, 32)
}

async function readJson<T>(req: Request, maxBytes = 32_768): Promise<T | null> {
    const text = await req.text()
    if (text.length > maxBytes) return null
    try {
        return JSON.parse(text) as T
    } catch {
        return null
    }
}

function normalizeTag(raw: unknown): string | null {
    if (typeof raw !== 'string') return null
    const t = raw.trim().replace(/^#+/, '').replace(/\s+/g, ' ').toLowerCase()
    if (!t || !VALID_TAG.test(t)) return null
    return t
}

async function loadCardTags(db: D1Database, cardId: string, vHash: string) {
    const rows = await db.prepare(`
        SELECT
            tag,
            SUM(CASE WHEN vote = 1 THEN 1 ELSE 0 END) AS up,
            SUM(CASE WHEN vote = -1 THEN 1 ELSE 0 END) AS down,
            MAX(CASE WHEN voter_hash = ? THEN vote ELSE 0 END) AS mine
        FROM tag_votes
        WHERE card_id = ?
        GROUP BY tag
        HAVING (up - down) > -3
        ORDER BY (up - down) DESC, up DESC, tag ASC
        LIMIT 25
    `).bind(vHash, cardId).all<{ tag: string, up: number, down: number, mine: number }>()
    return (rows.results || []).map(r => ({
        tag: r.tag,
        up: Number(r.up || 0),
        down: Number(r.down || 0),
        ...(r.mine ? { mine: Number(r.mine) } : {}),
    }))
}

async function loadCardFlags(db: D1Database, cardId: string, vHash: string) {
    const rows = await db.prepare(`
        SELECT flag, COUNT(*) AS cnt, MAX(CASE WHEN voter_hash = ? THEN 1 ELSE 0 END) AS mine
        FROM flag_votes
        WHERE card_id = ?
        GROUP BY flag
    `).bind(vHash, cardId).all<{ flag: string, cnt: number, mine: number }>()
    const flags = { nsfw_unflagged: 0, broken_link: 0 }
    const myFlags: string[] = []
    for (const r of rows.results || []) {
        if (r.flag === 'nsfw_unflagged') flags.nsfw_unflagged = Number(r.cnt || 0)
        if (r.flag === 'broken_link') flags.broken_link = Number(r.cnt || 0)
        if (r.mine) myFlags.push(r.flag)
    }
    return { flags, myFlags }
}

async function loadCardCompat(db: D1Database, cardId: string, vHash: string) {
    const rows = await db.prepare(`
        SELECT
            model,
            SUM(CASE WHEN rating = 'great' THEN 1 ELSE 0 END) AS great,
            SUM(CASE WHEN rating = 'ok' THEN 1 ELSE 0 END) AS ok,
            SUM(CASE WHEN rating = 'poor' THEN 1 ELSE 0 END) AS poor,
            MAX(CASE WHEN voter_hash = ? THEN rating ELSE NULL END) AS mine
        FROM compat_votes
        WHERE card_id = ?
        GROUP BY model
    `).bind(vHash, cardId).all<{ model: string, great: number, ok: number, poor: number, mine: string | null }>()
    return (rows.results || []).map(r => ({
        model: r.model,
        great: Number(r.great || 0),
        ok: Number(r.ok || 0),
        poor: Number(r.poor || 0),
        ...(r.mine ? { mine: r.mine } : {}),
    }))
}

function makeSlug(): string {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789'
    const bytes = new Uint8Array(10)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, b => chars[b % chars.length]).join('')
}

export default {
    async fetch(req: Request, env: Env): Promise<Response> {
        if (req.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: corsHeaders(env, req) })
        }

        const url = new URL(req.url)
        const path = url.pathname.replace(/\/+$/, '') || '/'

        if (req.method === 'GET' && path === '/health') {
            return json({ ok: true, service: 'risuregion-api' }, 200, env, req)
        }

        try {
            const vHash = await voterHash(req)

            // 1. Batch metadata overlay for result cards
            if (req.method === 'POST' && path === '/api/meta/batch') {
                const body = await readJson<{ ids?: unknown }>(req)
                const ids = Array.isArray(body?.ids)
                    ? Array.from(new Set(body.ids.filter((x): x is string => typeof x === 'string' && VALID_ID.test(x)))).slice(0, 50)
                    : []
                if (!ids.length) return json({ items: {} }, 200, env, req)

                const placeholders = ids.map(() => '?').join(',')
                const items: Record<string, {
                    tags: { tag: string, up: number, down: number, mine?: number }[]
                    flags: { nsfw_unflagged: number, broken_link: number }
                    myFlags: string[]
                    compat: { model: string, great: number, ok: number, poor: number, mine?: string }[]
                    recommends: number
                    myRecommend: boolean
                }> = {}
                for (const id of ids) {
                    items[id] = { tags: [], flags: { nsfw_unflagged: 0, broken_link: 0 }, myFlags: [], compat: [], recommends: 0, myRecommend: false }
                }

                const [tagRows, flagRows, compatRows, recRows] = await Promise.all([
                    env.DB.prepare(`
                        SELECT card_id, tag,
                            SUM(CASE WHEN vote = 1 THEN 1 ELSE 0 END) AS up,
                            SUM(CASE WHEN vote = -1 THEN 1 ELSE 0 END) AS down,
                            MAX(CASE WHEN voter_hash = ? THEN vote ELSE 0 END) AS mine
                        FROM tag_votes
                        WHERE card_id IN (${placeholders})
                        GROUP BY card_id, tag
                        HAVING (up - down) > -3
                        ORDER BY (up - down) DESC, up DESC
                    `).bind(vHash, ...ids).all<{ card_id: string, tag: string, up: number, down: number, mine: number }>(),
                    env.DB.prepare(`
                        SELECT card_id, flag, COUNT(*) AS cnt,
                            MAX(CASE WHEN voter_hash = ? THEN 1 ELSE 0 END) AS mine
                        FROM flag_votes
                        WHERE card_id IN (${placeholders})
                        GROUP BY card_id, flag
                    `).bind(vHash, ...ids).all<{ card_id: string, flag: string, cnt: number, mine: number }>(),
                    env.DB.prepare(`
                        SELECT card_id, model,
                            SUM(CASE WHEN rating = 'great' THEN 1 ELSE 0 END) AS great,
                            SUM(CASE WHEN rating = 'ok' THEN 1 ELSE 0 END) AS ok,
                            SUM(CASE WHEN rating = 'poor' THEN 1 ELSE 0 END) AS poor,
                            MAX(CASE WHEN voter_hash = ? THEN rating ELSE NULL END) AS mine
                        FROM compat_votes
                        WHERE card_id IN (${placeholders})
                        GROUP BY card_id, model
                    `).bind(vHash, ...ids).all<{ card_id: string, model: string, great: number, ok: number, poor: number, mine: string | null }>(),
                    env.DB.prepare(`
                        SELECT card_id, COUNT(*) AS cnt,
                            MAX(CASE WHEN voter_hash = ? THEN 1 ELSE 0 END) AS mine
                        FROM user_recommends
                        WHERE card_id IN (${placeholders})
                        GROUP BY card_id
                    `).bind(vHash, ...ids).all<{ card_id: string, cnt: number, mine: number }>(),
                ])

                for (const r of tagRows.results || []) {
                    const entry = items[r.card_id]
                    if (entry && entry.tags.length < 25) {
                        entry.tags.push({
                            tag: r.tag,
                            up: Number(r.up || 0),
                            down: Number(r.down || 0),
                            ...(r.mine ? { mine: Number(r.mine) } : {}),
                        })
                    }
                }
                for (const r of flagRows.results || []) {
                    const entry = items[r.card_id]
                    if (!entry) continue
                    if (r.flag === 'nsfw_unflagged') entry.flags.nsfw_unflagged = Number(r.cnt || 0)
                    if (r.flag === 'broken_link') entry.flags.broken_link = Number(r.cnt || 0)
                    if (r.mine) entry.myFlags.push(r.flag)
                }
                for (const r of compatRows.results || []) {
                    const entry = items[r.card_id]
                    if (!entry) continue
                    entry.compat.push({
                        model: r.model,
                        great: Number(r.great || 0),
                        ok: Number(r.ok || 0),
                        poor: Number(r.poor || 0),
                        ...(r.mine ? { mine: r.mine } : {}),
                    })
                }
                for (const r of recRows.results || []) {
                    const entry = items[r.card_id]
                    if (!entry) continue
                    entry.recommends = Number(r.cnt || 0)
                    entry.myRecommend = Boolean(r.mine)
                }
                return json({ items }, 200, env, req)
            }

            // 1b. User recommend vote & top recommended
            if (req.method === 'POST' && path === '/api/recommend-vote') {
                const body = await readJson<{ cardId?: unknown, active?: unknown }>(req)
                const cardId = typeof body?.cardId === 'string' && VALID_ID.test(body.cardId) ? body.cardId : null
                const active = Boolean(body?.active)
                if (!cardId) return json({ error: 'Invalid input' }, 400, env, req)
                if (active) {
                    await env.DB.prepare(`
                        INSERT OR IGNORE INTO user_recommends (card_id, voter_hash, created_at)
                        VALUES (?, ?, ?)
                    `).bind(cardId, vHash, Date.now()).run()
                } else {
                    await env.DB.prepare('DELETE FROM user_recommends WHERE card_id = ? AND voter_hash = ?')
                        .bind(cardId, vHash).run()
                }
                const row = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM user_recommends WHERE card_id = ?')
                    .bind(cardId).first<{ cnt: number }>()
                return json({ recommends: Number(row?.cnt || 0), myRecommend: active }, 200, env, req)
            }

            if (req.method === 'GET' && path === '/api/recommend-top') {
                const rows = await env.DB.prepare(`
                    SELECT card_id, COUNT(*) AS cnt
                    FROM user_recommends
                    GROUP BY card_id
                    ORDER BY cnt DESC
                    LIMIT 60
                `).all<{ card_id: string, cnt: number }>()
                return json({
                    items: (rows.results || []).map(r => ({ cardId: r.card_id, count: Number(r.cnt || 0) })),
                }, 200, env, req)
            }

            // 2. Community tag up/down vote (max 5 tags per voter per card)
            if (req.method === 'POST' && path === '/api/tags/vote') {
                const body = await readJson<{ cardId?: unknown, tag?: unknown, vote?: unknown }>(req)
                const cardId = typeof body?.cardId === 'string' && VALID_ID.test(body.cardId) ? body.cardId : null
                const tag = normalizeTag(body?.tag)
                const vote = body?.vote === 1 || body?.vote === -1 || body?.vote === 0 ? body.vote : null
                if (!cardId || !tag || vote === null) return json({ error: 'Invalid input' }, 400, env, req)

                if (vote === 0) {
                    await env.DB.prepare('DELETE FROM tag_votes WHERE card_id = ? AND tag = ? AND voter_hash = ?')
                        .bind(cardId, tag, vHash).run()
                } else {
                    // Enforce max 5 distinct tags per user per card (when adding a new tag vote)
                    const existing = await env.DB.prepare('SELECT 1 FROM tag_votes WHERE card_id = ? AND tag = ? AND voter_hash = ?')
                        .bind(cardId, tag, vHash).first()
                    if (!existing && vote === 1) {
                        const cntRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM tag_votes WHERE card_id = ? AND voter_hash = ? AND vote = 1')
                            .bind(cardId, vHash).first<{ cnt: number }>()
                        if (Number(cntRow?.cnt || 0) >= 5) {
                            return json({ error: 'Max 5 tags per card' }, 400, env, req)
                        }
                    }
                    await env.DB.prepare(`
                        INSERT INTO tag_votes (card_id, tag, voter_hash, vote, updated_at)
                        VALUES (?, ?, ?, ?, ?)
                        ON CONFLICT(card_id, tag, voter_hash)
                        DO UPDATE SET vote = excluded.vote, updated_at = excluded.updated_at
                    `).bind(cardId, tag, vHash, vote, Date.now()).run()
                }
                const tags = await loadCardTags(env.DB, cardId, vHash)
                return json({ tags }, 200, env, req)
            }

            // 3. Trending community tags
            if (req.method === 'GET' && path === '/api/tags/trending') {
                const rows = await env.DB.prepare(`
                    SELECT tag, SUM(vote) AS score, COUNT(DISTINCT card_id) AS cards
                    FROM tag_votes
                    GROUP BY tag
                    HAVING score > 0
                    ORDER BY score DESC, cards DESC
                    LIMIT 20
                `).all<{ tag: string, score: number, cards: number }>()
                return json({
                    tags: (rows.results || []).map(r => ({
                        tag: r.tag,
                        score: Number(r.score || 0),
                        cards: Number(r.cards || 0),
                    })),
                }, 200, env, req)
            }

            // 4. Community flags (unflagged NSFW / broken link)
            if (req.method === 'POST' && path === '/api/flags/vote') {
                const body = await readJson<{ cardId?: unknown, flag?: unknown, active?: unknown }>(req)
                const cardId = typeof body?.cardId === 'string' && VALID_ID.test(body.cardId) ? body.cardId : null
                const flag = typeof body?.flag === 'string' && FLAGS.has(body.flag) ? body.flag : null
                const active = Boolean(body?.active)
                if (!cardId || !flag) return json({ error: 'Invalid input' }, 400, env, req)

                if (active) {
                    await env.DB.prepare(`
                        INSERT INTO flag_votes (card_id, flag, voter_hash, updated_at)
                        VALUES (?, ?, ?, ?)
                        ON CONFLICT(card_id, flag, voter_hash)
                        DO UPDATE SET updated_at = excluded.updated_at
                    `).bind(cardId, flag, vHash, Date.now()).run()
                } else {
                    await env.DB.prepare('DELETE FROM flag_votes WHERE card_id = ? AND flag = ? AND voter_hash = ?')
                        .bind(cardId, flag, vHash).run()
                }
                const { flags } = await loadCardFlags(env.DB, cardId, vHash)
                return json({ flags }, 200, env, req)
            }

            // 5. Model compatibility votes (ProtonDB-style)
            if (req.method === 'POST' && path === '/api/compat/vote') {
                const body = await readJson<{ cardId?: unknown, model?: unknown, rating?: unknown }>(req)
                const cardId = typeof body?.cardId === 'string' && VALID_ID.test(body.cardId) ? body.cardId : null
                const model = typeof body?.model === 'string' && COMPAT_MODELS.has(body.model) ? body.model : null
                const rating = typeof body?.rating === 'string' && COMPAT_RATINGS.has(body.rating) ? body.rating : null
                if (!cardId || !model || !rating) return json({ error: 'Invalid input' }, 400, env, req)

                await env.DB.prepare(`
                    INSERT INTO compat_votes (card_id, model, voter_hash, rating, updated_at)
                    VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(card_id, model, voter_hash)
                    DO UPDATE SET rating = excluded.rating, updated_at = excluded.updated_at
                `).bind(cardId, model, vHash, rating, Date.now()).run()

                const compat = await loadCardCompat(env.DB, cardId, vHash)
                return json({ compat }, 200, env, req)
            }

            // 6. Curated shareable collections
            if (req.method === 'POST' && path === '/api/collections') {
                const body = await readJson<{ title?: unknown, description?: unknown, tags?: unknown, items?: unknown }>(req, 65_536)
                const title = typeof body?.title === 'string' ? body.title.trim().slice(0, 80) : ''
                const description = typeof body?.description === 'string' ? body.description.trim().slice(0, 300) : ''
                const tags = Array.isArray(body?.tags)
                    ? body.tags.map(normalizeTag).filter((x): x is string => Boolean(x)).slice(0, 10)
                    : []
                const rawItems = Array.isArray(body?.items) ? body.items : []
                const seen = new Set<string>()
                const items: { id: string, name?: string }[] = []
                for (const it of rawItems) {
                    if (!it || typeof it !== 'object') continue
                    const id = (it as { id?: unknown }).id
                    if (typeof id !== 'string' || !VALID_ID.test(id) || seen.has(id)) continue
                    seen.add(id)
                    const name = typeof (it as { name?: unknown }).name === 'string'
                        ? (it as { name: string }).name.trim().slice(0, 80)
                        : undefined
                    items.push(name ? { id, name } : { id })
                    if (items.length >= 100) break
                }
                if (!title || !items.length) return json({ error: 'Title and at least 1 valid card ID required' }, 400, env, req)

                const slug = makeSlug()
                const now = Date.now()
                await env.DB.prepare(`
                    INSERT INTO collections (slug, title, description, tags_json, items_json, likes, creator_hash, created_at)
                    VALUES (?, ?, ?, ?, ?, 0, ?, ?)
                `).bind(slug, title, description, JSON.stringify(tags), JSON.stringify(items), vHash, now).run()

                return json({ slug, title, description, tags, items, likes: 0, createdAt: now }, 201, env, req)
            }

            const colMatch = path.match(/^\/api\/collections\/([a-z0-9]{6,24})(\/like)?$/)
            if (colMatch) {
                const slug = colMatch[1]
                const isLike = Boolean(colMatch[2])
                if (!VALID_SLUG.test(slug)) return json({ error: 'Invalid slug' }, 400, env, req)

                if (req.method === 'GET' && !isLike) {
                    const row = await env.DB.prepare(`
                        SELECT slug, title, description, tags_json, items_json, likes, created_at
                        FROM collections WHERE slug = ?
                    `).bind(slug).first<{
                        slug: string, title: string, description: string,
                        tags_json: string, items_json: string, likes: number, created_at: number
                    }>()
                    if (!row) return json({ error: 'Not found' }, 404, env, req)
                    return json({
                        slug: row.slug,
                        title: row.title,
                        description: row.description,
                        tags: JSON.parse(row.tags_json || '[]'),
                        items: JSON.parse(row.items_json || '[]'),
                        likes: Number(row.likes || 0),
                        createdAt: Number(row.created_at || 0),
                    }, 200, env, req)
                }

                if (req.method === 'POST' && isLike) {
                    const exists = await env.DB.prepare('SELECT 1 FROM collections WHERE slug = ?').bind(slug).first()
                    if (!exists) return json({ error: 'Not found' }, 404, env, req)
                    const inserted = await env.DB.prepare(`
                        INSERT OR IGNORE INTO collection_likes (slug, voter_hash, created_at)
                        VALUES (?, ?, ?)
                    `).bind(slug, vHash, Date.now()).run()
                    if ((inserted.meta?.changes ?? 0) > 0) {
                        await env.DB.prepare('UPDATE collections SET likes = likes + 1 WHERE slug = ?').bind(slug).run()
                    }
                    const row = await env.DB.prepare('SELECT likes FROM collections WHERE slug = ?').bind(slug).first<{ likes: number }>()
                    return json({ likes: Number(row?.likes || 0) }, 200, env, req)
                }
            }

            // 7. Collaborative filtering (co-bookmarked pairs)
            if (req.method === 'POST' && path === '/api/cooccur/sync') {
                const body = await readJson<{ ids?: unknown }>(req)
                const ids = Array.isArray(body?.ids)
                    ? Array.from(new Set(body.ids.filter((x): x is string => typeof x === 'string' && VALID_ID.test(x)))).slice(0, 30)
                    : []
                if (ids.length < 2) return json({ ok: true, skipped: true }, 200, env, req)

                const now = Date.now()
                const prev = await env.DB.prepare('SELECT synced_at FROM cooccur_sync_log WHERE voter_hash = ?')
                    .bind(vHash).first<{ synced_at: number }>()
                if (prev && now - Number(prev.synced_at) < COOCCUR_COOLDOWN_MS) {
                    return json({ ok: true, throttled: true }, 200, env, req)
                }

                const stmts: D1PreparedStatement[] = [
                    env.DB.prepare(`
                        INSERT INTO cooccur_sync_log (voter_hash, synced_at) VALUES (?, ?)
                        ON CONFLICT(voter_hash) DO UPDATE SET synced_at = excluded.synced_at
                    `).bind(vHash, now),
                ]
                const pairStmt = env.DB.prepare(`
                    INSERT INTO cooccur_pairs (card_a, card_b, weight, updated_at)
                    VALUES (?, ?, 1, ?)
                    ON CONFLICT(card_a, card_b)
                    DO UPDATE SET weight = weight + 1, updated_at = excluded.updated_at
                `)
                let count = 0
                for (let i = 0; i < ids.length && count < 120; i++) {
                    for (let j = i + 1; j < ids.length && count < 120; j++) {
                        const [a, b] = ids[i] < ids[j] ? [ids[i], ids[j]] : [ids[j], ids[i]]
                        stmts.push(pairStmt.bind(a, b, now))
                        count++
                    }
                }
                await env.DB.batch(stmts)
                return json({ ok: true, pairs: count }, 200, env, req)
            }

            const recMatch = path.match(/^\/api\/recommend\/([0-9a-fA-F\-]{36})$/)
            if (req.method === 'GET' && recMatch) {
                const cardId = recMatch[1]
                if (!VALID_ID.test(cardId)) return json({ error: 'Invalid cardId' }, 400, env, req)
                const rows = await env.DB.prepare(`
                    SELECT other_id, SUM(weight) AS total FROM (
                        SELECT card_b AS other_id, weight FROM cooccur_pairs WHERE card_a = ?
                        UNION ALL
                        SELECT card_a AS other_id, weight FROM cooccur_pairs WHERE card_b = ?
                    )
                    GROUP BY other_id
                    ORDER BY total DESC
                    LIMIT 12
                `).bind(cardId, cardId).all<{ other_id: string, total: number }>()
                return json({ ids: (rows.results || []).map(r => r.other_id) }, 200, env, req)
            }

            // 8. Zero-account cloud bookmark sync
            const syncMatch = path.match(/^\/api\/sync\/([^/]+)$/)
            if (syncMatch) {
                const rawKey = decodeURIComponent(syncMatch[1]).trim()
                if (rawKey.length < 8 || rawKey.length > 128) {
                    return json({ error: 'Sync key must be 8-128 characters' }, 400, env, req)
                }
                const keyHash = await sha256Hex(`sync:${rawKey}`)

                if (req.method === 'PUT') {
                    const body = await readJson<{ payload?: unknown }>(req, MAX_JSON_BYTES)
                    if (typeof body?.payload !== 'string' || body.payload.length > MAX_JSON_BYTES) {
                        return json({ error: 'Invalid or oversized payload' }, 400, env, req)
                    }
                    await env.DB.prepare(`
                        INSERT INTO cloud_sync (sync_key_hash, payload, updated_at)
                        VALUES (?, ?, ?)
                        ON CONFLICT(sync_key_hash)
                        DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at
                    `).bind(keyHash, body.payload, Date.now()).run()
                    return json({ ok: true }, 200, env, req)
                }

                if (req.method === 'GET') {
                    const row = await env.DB.prepare('SELECT payload FROM cloud_sync WHERE sync_key_hash = ?')
                        .bind(keyHash).first<{ payload: string }>()
                    return json({ payload: row?.payload ?? null }, 200, env, req)
                }
            }

            // 9. Anonymous active-user telemetry (DAU/WAU/MAU + platform/version)
            if (req.method === 'POST' && path === '/api/telemetry/ping') {
                const body = await readJson<{ clientId?: unknown, platform?: unknown, version?: unknown, lang?: unknown }>(req, 4096)
                const rawClientId = typeof body?.clientId === 'string' ? body.clientId.trim() : ''
                if (rawClientId.length < 16 || rawClientId.length > 64) {
                    return json({ error: 'Invalid clientId' }, 400, env, req)
                }
                const rawPlatform = typeof body?.platform === 'string' ? body.platform.trim().toLowerCase() : 'unknown'
                const platform = TELEMETRY_PLATFORMS.has(rawPlatform) ? rawPlatform : 'unknown'
                const rawVersion = typeof body?.version === 'string' ? body.version.trim() : '0.0.0'
                const version = VALID_VERSION.test(rawVersion) ? rawVersion : '0.0.0'
                const rawLang = typeof body?.lang === 'string' ? body.lang.trim() : ''
                const lang = VALID_LANG.test(rawLang) ? rawLang : ''

                const clientHash = (await sha256Hex(`telemetry:${rawClientId}`)).slice(0, 32)
                const day = kstDay()
                const now = Date.now()

                await env.DB.batch([
                    env.DB.prepare(`
                        INSERT INTO app_pings (day, client_hash, platform, version, lang, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?)
                        ON CONFLICT(day, client_hash)
                        DO UPDATE SET platform = excluded.platform, version = excluded.version, lang = excluded.lang, updated_at = excluded.updated_at
                    `).bind(day, clientHash, platform, version, lang, now),
                    env.DB.prepare(`
                        INSERT INTO app_clients (client_hash, first_day, last_day, platform, version, updated_at)
                        VALUES (?, ?, ?, ?, ?, ?)
                        ON CONFLICT(client_hash)
                        DO UPDATE SET last_day = excluded.last_day, platform = excluded.platform, version = excluded.version, updated_at = excluded.updated_at
                    `).bind(clientHash, day, day, platform, version, now),
                ])

                // Keep ping table bounded (~90 days retention, occasional low-cost cleanup)
                if (Math.random() < 0.02) {
                    const cutoff = kstDayOffset(90)
                    await env.DB.prepare('DELETE FROM app_pings WHERE day < ?').bind(cutoff).run()
                }
                return json({ ok: true, day }, 200, env, req)
            }

            if (req.method === 'GET' && path === '/api/telemetry/stats') {
                if (env.STATS_TOKEN) {
                    const authHeader = req.headers.get('Authorization') || ''
                    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : ''
                    const queryToken = url.searchParams.get('token') || ''
                    if (bearer !== env.STATS_TOKEN && queryToken !== env.STATS_TOKEN) {
                        return json({ error: 'Unauthorized' }, 401, env, req)
                    }
                }
                const today = kstDay()
                const yesterday = kstDayOffset(1)
                const weekStart = kstDayOffset(6)
                const monthStart = kstDayOffset(29)

                const [dauRow, yestRow, wauRow, mauRow, totalRow, newTodayRow, platformRows, versionRows, dailyRows] = await Promise.all([
                    env.DB.prepare('SELECT COUNT(DISTINCT client_hash) AS cnt FROM app_pings WHERE day = ?').bind(today).first<{ cnt: number }>(),
                    env.DB.prepare('SELECT COUNT(DISTINCT client_hash) AS cnt FROM app_pings WHERE day = ?').bind(yesterday).first<{ cnt: number }>(),
                    env.DB.prepare('SELECT COUNT(DISTINCT client_hash) AS cnt FROM app_pings WHERE day >= ?').bind(weekStart).first<{ cnt: number }>(),
                    env.DB.prepare('SELECT COUNT(DISTINCT client_hash) AS cnt FROM app_pings WHERE day >= ?').bind(monthStart).first<{ cnt: number }>(),
                    env.DB.prepare('SELECT COUNT(*) AS cnt FROM app_clients').first<{ cnt: number }>(),
                    env.DB.prepare('SELECT COUNT(*) AS cnt FROM app_clients WHERE first_day = ?').bind(today).first<{ cnt: number }>(),
                    env.DB.prepare('SELECT platform, COUNT(*) AS cnt FROM app_clients WHERE last_day >= ? GROUP BY platform ORDER BY cnt DESC').bind(monthStart).all<{ platform: string, cnt: number }>(),
                    env.DB.prepare('SELECT version, COUNT(*) AS cnt FROM app_clients WHERE last_day >= ? GROUP BY version ORDER BY cnt DESC LIMIT 20').bind(monthStart).all<{ version: string, cnt: number }>(),
                    env.DB.prepare('SELECT day, COUNT(DISTINCT client_hash) AS cnt FROM app_pings WHERE day >= ? GROUP BY day ORDER BY day ASC').bind(monthStart).all<{ day: string, cnt: number }>(),
                ])

                return json({
                    today,
                    dau: Number(dauRow?.cnt || 0),
                    yesterdayDau: Number(yestRow?.cnt || 0),
                    wau: Number(wauRow?.cnt || 0),
                    mau: Number(mauRow?.cnt || 0),
                    totalInstalls: Number(totalRow?.cnt || 0),
                    newToday: Number(newTodayRow?.cnt || 0),
                    platforms: Object.fromEntries((platformRows.results || []).map(r => [r.platform, Number(r.cnt || 0)])),
                    versions: Object.fromEntries((versionRows.results || []).map(r => [r.version, Number(r.cnt || 0)])),
                    daily: (dailyRows.results || []).map(r => ({ day: r.day, active: Number(r.cnt || 0) })),
                }, 200, env, req)
            }

            return json({ error: 'Not found' }, 404, env, req)
        } catch (err) {
            console.error('risuregion-api error:', err)
            return json({ error: 'Internal server error' }, 500, env, req)
        }
    },
}
