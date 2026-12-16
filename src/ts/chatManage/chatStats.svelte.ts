import { standaloneWeb } from '../web/standalone'
// Client side of GET /api/chat-stats: per-character cache of the server's
// chat counts, plus the device-local "show counts in the chat list" switch.
// See chatManage.ts for why placeholders need these numbers.
import type { ChatStat } from './chatManage'

interface Entry {
    stats: ChatStat[] | null
    loading: boolean
    error: boolean
    /** Date.now() of the last finished fetch. */
    at: number
}

export const chatStatsState = $state<{ byCha: Record<string, Entry> }>({ byCha: {} })

const inflight = new Map<string, Promise<ChatStat[] | null>>()

/** Fetch counts from the server (no cache). Null when the server cannot answer. */
export async function fetchChatStats(chaId: string): Promise<ChatStat[] | null> {
    if (standaloneWeb) return (await import('../web/query')).localStats(chaId)
    const { forageStorage } = await import('src/ts/globalApi.svelte')
    const res = await fetch(`/api/chat-stats?cha=${encodeURIComponent(chaId)}`, {
        headers: { 'risu-auth': await forageStorage.createAuth() },
    })
    if (!res.ok) return null
    const json = await res.json()
    return Array.isArray(json?.chats) ? json.chats as ChatStat[] : null
}

/**
 * Refresh the cached counts of `chaId`. Calls within `maxAgeMs` of the last
 * fetch reuse it unless `force`; concurrent calls share one request.
 */
export function refreshChatStats(chaId: string, opts: { force?: boolean, maxAgeMs?: number } = {}): Promise<ChatStat[] | null> {
    if (!chaId || chaId === '§playground') return Promise.resolve(null)
    const running = inflight.get(chaId)
    if (running) return running
    const cur = chatStatsState.byCha[chaId]
    if (!opts.force && cur && !cur.error && Date.now() - cur.at < (opts.maxAgeMs ?? 2000)) return Promise.resolve(cur.stats)
    chatStatsState.byCha[chaId] = { stats: cur?.stats ?? null, loading: true, error: false, at: cur?.at ?? 0 }
    const p = fetchChatStats(chaId)
        .catch(() => null)
        .then((stats) => {
            chatStatsState.byCha[chaId] = { stats: stats ?? cur?.stats ?? null, loading: false, error: stats === null, at: Date.now() }
            return stats
        })
        .finally(() => inflight.delete(chaId))
    inflight.set(chaId, p)
    return p
}

export function cachedChatStats(chaId: string | undefined): ChatStat[] | null {
    return chaId ? chatStatsState.byCha[chaId]?.stats ?? null : null
}

// ── "Show counts in the chat list" (this device, default on) ──

const SHOW_KEY = 'risupost-chat-list-stats'

function readShow(): boolean {
    try { return localStorage.getItem(SHOW_KEY) !== '0' } catch { return true }
}

export const chatListPrefs = $state({ showStats: readShow() })

export function setShowChatStats(on: boolean) {
    chatListPrefs.showStats = on
    try { localStorage.setItem(SHOW_KEY, on ? '1' : '0') } catch {}
}
