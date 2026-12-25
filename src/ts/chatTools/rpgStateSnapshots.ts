import { isDevDebugMode } from '../devDebugMode.svelte'

export type ScriptStateMap = Record<string, string | number | boolean>

export interface TurnVarSnapshot {
    turnIndex: number
    msgId?: string
    at: number
    vars: ScriptStateMap
}

const SNAPSHOTS_KEY = 'risupost:rpgVarSnapshots'
const PINNED_KEY = 'risupost:rpgPinnedVars'
const MAX_SNAPSHOTS_PER_CHAT = 40
const MAX_CHATS = 25

type StoredSnapshotMap = Record<string, TurnVarSnapshot[]>

let memCache: StoredSnapshotMap | null = null

export function cloneVars(vars: ScriptStateMap | undefined | null): ScriptStateMap {
    const out: ScriptStateMap = {}
    if (!vars || typeof vars !== 'object') return out
    for (const [k, v] of Object.entries(vars)) {
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
            out[k] = v
        }
    }
    return out
}

function loadStore(): StoredSnapshotMap {
    if (memCache) return memCache
    try {
        if (typeof localStorage !== 'undefined') {
            const raw = localStorage.getItem(SNAPSHOTS_KEY)
            if (raw) {
                const parsed = JSON.parse(raw)
                if (parsed && typeof parsed === 'object') {
                    memCache = parsed as StoredSnapshotMap
                    return memCache
                }
            }
        }
    } catch {}
    memCache = {}
    return memCache
}

function saveStore(store: StoredSnapshotMap) {
    memCache = store
    try {
        if (typeof localStorage === 'undefined') return
        const keys = Object.keys(store)
        if (keys.length > MAX_CHATS) {
            keys.sort((a, b) => {
                const aLast = store[a]?.[store[a].length - 1]?.at ?? 0
                const bLast = store[b]?.[store[b].length - 1]?.at ?? 0
                return aLast - bLast
            })
            for (const k of keys.slice(0, keys.length - MAX_CHATS)) {
                delete store[k]
            }
        }
        localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(store))
    } catch {
        // QuotaExceededError: drop half the oldest chats and retry once
        try {
            const keys = Object.keys(store)
            for (const k of keys.slice(0, Math.ceil(keys.length / 2))) {
                delete store[k]
            }
            if (typeof localStorage !== 'undefined') {
                localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(store))
            }
        } catch {}
    }
}

export function recordTurnScriptState(
    chatId: string | undefined,
    turnIndex: number,
    scriptstate: ScriptStateMap | undefined,
    msgId?: string,
): TurnVarSnapshot | null {
    if (!isDevDebugMode() || !chatId || !Number.isFinite(turnIndex) || turnIndex < 0) return null
    const vars = cloneVars(scriptstate)
    const store = loadStore()
    const list = (store[chatId] ?? []).filter(s => s.turnIndex < turnIndex)
    const entry: TurnVarSnapshot = {
        turnIndex,
        msgId,
        at: Date.now(),
        vars,
    }
    list.push(entry)
    if (list.length > MAX_SNAPSHOTS_PER_CHAT) {
        list.splice(0, list.length - MAX_SNAPSHOTS_PER_CHAT)
    }
    store[chatId] = list
    saveStore(store)
    return entry
}

export function getTurnSnapshots(chatId: string | undefined): TurnVarSnapshot[] {
    if (!chatId) return []
    const store = loadStore()
    return [...(store[chatId] ?? [])]
}

export function findSnapshotForTurn(
    chatId: string | undefined,
    maxTurnIndex: number,
    lastMsgId?: string,
): TurnVarSnapshot | null {
    if (!chatId) return null
    const list = loadStore()[chatId]
    if (!list || list.length === 0) return null
    if (lastMsgId) {
        for (let i = list.length - 1; i >= 0; i--) {
            if (list[i].msgId === lastMsgId) return list[i]
        }
    }
    for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].turnIndex <= maxTurnIndex) return list[i]
    }
    return null
}

export function clearChatSnapshots(chatId: string) {
    const store = loadStore()
    delete store[chatId]
    saveStore(store)
}

export function resetRpgSnapshotMemoryCache() {
    memCache = null
}

export function getPinnedVarKeys(chaId: string | undefined): string[] {
    if (!chaId) return []
    try {
        if (typeof localStorage === 'undefined') return []
        const raw = localStorage.getItem(PINNED_KEY)
        if (!raw) return []
        const parsed = JSON.parse(raw) as Record<string, string[]>
        return Array.isArray(parsed?.[chaId]) ? parsed[chaId] : []
    } catch {
        return []
    }
}

export function togglePinnedVarKey(chaId: string | undefined, key: string): string[] {
    if (!chaId || !key) return []
    try {
        if (typeof localStorage === 'undefined') return []
        const raw = localStorage.getItem(PINNED_KEY)
        const parsed: Record<string, string[]> = raw ? JSON.parse(raw) : {}
        const cur = Array.isArray(parsed[chaId]) ? parsed[chaId] : []
        const next = cur.includes(key) ? cur.filter(k => k !== key) : [...cur, key]
        parsed[chaId] = next
        localStorage.setItem(PINNED_KEY, JSON.stringify(parsed))
        return next
    } catch {
        return []
    }
}
