// Optional zero-RisuRealm-call sidecar metadata client (Cloudflare Workers + D1).
// Stores and fetches ONLY user-generated metadata keyed by cardId — never card text or images.
import { validId } from './search'

export const sidecarKey = 'risuregion.sidecar.v1'
export const voterKey = 'risuregion.voter.v1'
export const syncCodeKey = 'risuregion.syncCode.v1'
export const localMetaKey = 'risuregion.localMeta.v1'
export const MAX_USER_TAGS_PER_CARD = 5
export const NSFW_TAG_THRESHOLD = 3
export const BROKEN_TAG_THRESHOLD = 3

export type SidecarTag = { tag: string, up: number, down: number, mine?: number }
export type SidecarCompat = { model: string, great: number, ok: number, poor: number, mine?: 'great' | 'ok' | 'poor' }
export type SidecarCardMeta = {
    tags: SidecarTag[]
    flags: { nsfw_unflagged: number, broken_link: number }
    myFlags?: string[]
    compat: SidecarCompat[]
    recommends?: number
    myRecommend?: boolean
}

export function isCommunityNsfw(meta?: SidecarCardMeta | null): boolean {
    if (!meta) return false
    if ((meta.flags?.nsfw_unflagged ?? 0) >= NSFW_TAG_THRESHOLD) return true
    return (meta.tags ?? []).some(t => /^nsfw$/i.test(t.tag) && t.up >= NSFW_TAG_THRESHOLD)
}

export function isCommunityBroken(meta?: SidecarCardMeta | null): boolean {
    if (!meta) return false
    if ((meta.flags?.broken_link ?? 0) >= BROKEN_TAG_THRESHOLD) return true
    return (meta.tags ?? []).some(t => /^(?:고장|broken)$/i.test(t.tag) && t.up >= BROKEN_TAG_THRESHOLD)
}

export function readLocalMeta(): Record<string, SidecarCardMeta> {
    try {
        const raw = localStorage.getItem(localMetaKey)
        if (!raw) return {}
        const parsed = JSON.parse(raw)
        return parsed && typeof parsed === 'object' ? parsed : {}
    } catch { return {} }
}

export function writeLocalCardMeta(cardId: string, meta: SidecarCardMeta) {
    try {
        const all = readLocalMeta()
        all[cardId] = meta
        localStorage.setItem(localMetaKey, JSON.stringify(all))
    } catch { /* ignore */ }
}
export type SidecarCollection = {
    slug: string
    title: string
    description: string
    tags: string[]
    items: { id: string, name?: string }[]
    likes: number
    createdAt: number
}

export const COMPAT_MODELS = ['claude', 'gemini', 'gpt', 'deepseek', 'local'] as const
export type CompatModel = (typeof COMPAT_MODELS)[number]
export type CompatRating = 'great' | 'ok' | 'poor'

export function sidecarBase(raw: string): string {
    const trimmed = raw.trim().replace(/\/+$/, '')
    if (!trimmed) return ''
    try {
        const u = new URL(trimmed)
        if (u.protocol !== 'https:' && !(u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost'))) return ''
        if (u.username || u.password) return ''
        return u.origin + u.pathname.replace(/\/+$/, '')
    } catch {
        return ''
    }
}

export function getVoterToken(): string {
    try {
        let token = localStorage.getItem(voterKey)
        if (!token || token.length < 16) {
            const bytes = new Uint8Array(18)
            crypto.getRandomValues(bytes)
            token = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
            localStorage.setItem(voterKey, token)
        }
        return token
    } catch {
        return 'ephemeral-voter-token'
    }
}

async function req<T>(base: string, path: string, init: RequestInit = {}): Promise<T> {
    const url = sidecarBase(base)
    if (!url) throw Error('Sidecar URL not configured')
    const headers: Record<string, string> = {
        'X-Voter-Token': getVoterToken(),
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers as Record<string, string> | undefined),
    }
    const res = await fetch(url + path, {
        ...init,
        headers,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
    })
    if (!res.ok) throw Error(`Sidecar HTTP ${res.status}`)
    return await res.json() as T
}

export async function fetchBatchMeta(base: string, ids: string[], signal?: AbortSignal): Promise<Record<string, SidecarCardMeta>> {
    const clean = ids.filter(validId).slice(0, 50)
    if (!clean.length || !sidecarBase(base)) return {}
    const data = await req<{ items: Record<string, SidecarCardMeta> }>(base, '/api/meta/batch', {
        method: 'POST',
        body: JSON.stringify({ ids: clean }),
        signal,
    })
    return data.items ?? {}
}

export async function voteTag(base: string, cardId: string, tag: string, vote: 1 | -1 | 0): Promise<SidecarTag[]> {
    const data = await req<{ tags: SidecarTag[] }>(base, '/api/tags/vote', {
        method: 'POST',
        body: JSON.stringify({ cardId, tag: tag.trim(), vote }),
    })
    return data.tags ?? []
}

export async function voteFlag(base: string, cardId: string, flag: 'nsfw_unflagged' | 'broken_link', active: boolean): Promise<{ nsfw_unflagged: number, broken_link: number }> {
    const data = await req<{ flags: { nsfw_unflagged: number, broken_link: number } }>(base, '/api/flags/vote', {
        method: 'POST',
        body: JSON.stringify({ cardId, flag, active }),
    })
    return data.flags
}

export async function voteCompat(base: string, cardId: string, model: CompatModel, rating: CompatRating): Promise<SidecarCompat[]> {
    const data = await req<{ compat: SidecarCompat[] }>(base, '/api/compat/vote', {
        method: 'POST',
        body: JSON.stringify({ cardId, model, rating }),
    })
    return data.compat ?? []
}

export async function fetchTrendingTags(base: string, signal?: AbortSignal): Promise<{ tag: string, score: number, cards: number }[]> {
    if (!sidecarBase(base)) return []
    const data = await req<{ tags: { tag: string, score: number, cards: number }[] }>(base, '/api/tags/trending', { signal })
    return data.tags ?? []
}

export async function fetchRecommendations(base: string, cardId: string, signal?: AbortSignal): Promise<string[]> {
    if (!validId(cardId) || !sidecarBase(base)) return []
    const data = await req<{ ids: string[] }>(base, `/api/recommend/${encodeURIComponent(cardId)}`, { signal })
    return (data.ids ?? []).filter(validId)
}

export async function syncCooccurrence(base: string, cardIds: string[]): Promise<void> {
    const clean = cardIds.filter(validId).slice(0, 100)
    if (clean.length < 2 || !sidecarBase(base)) return
    await req(base, '/api/cooccur/sync', {
        method: 'POST',
        body: JSON.stringify({ ids: clean }),
    }).catch(() => {})
}

export async function publishCollection(base: string, payload: { title: string, description: string, tags: string[], items: { id: string, name?: string }[] }): Promise<SidecarCollection> {
    return await req<SidecarCollection>(base, '/api/collections', {
        method: 'POST',
        body: JSON.stringify(payload),
    })
}

export async function fetchCollection(base: string, slug: string, signal?: AbortSignal): Promise<SidecarCollection> {
    return await req<SidecarCollection>(base, `/api/collections/${encodeURIComponent(slug)}`, { signal })
}

export async function likeCollection(base: string, slug: string): Promise<{ likes: number }> {
    return await req<{ likes: number }>(base, `/api/collections/${encodeURIComponent(slug)}/like`, { method: 'POST' })
}

export async function voteRecommend(base: string, cardId: string, active: boolean): Promise<{ recommends: number, myRecommend: boolean }> {
    return await req<{ recommends: number, myRecommend: boolean }>(base, '/api/recommend-vote', {
        method: 'POST',
        body: JSON.stringify({ cardId, active }),
    })
}

export async function fetchTopRecommended(base: string, signal?: AbortSignal): Promise<{ cardId: string, count: number }[]> {
    if (!sidecarBase(base)) return []
    const data = await req<{ items: { cardId: string, count: number }[] }>(base, '/api/recommend-top', { signal })
    return data.items ?? []
}

export async function pushCloudSync(base: string, syncKey: string, payload: string): Promise<void> {
    await req(base, `/api/sync/${encodeURIComponent(syncKey)}`, {
        method: 'PUT',
        body: JSON.stringify({ payload }),
    })
}

export async function pullCloudSync(base: string, syncKey: string): Promise<string | null> {
    const data = await req<{ payload: string | null }>(base, `/api/sync/${encodeURIComponent(syncKey)}`)
    return data.payload ?? null
}
