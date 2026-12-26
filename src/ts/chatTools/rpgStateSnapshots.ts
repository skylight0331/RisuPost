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

// Keep the newest complete entry in the old array format so an older client
// can still read it. Walk backwards through changes to reconstruct older
// states. null marks a variable that did not exist before the change.
type VarPatch = Record<string, ScriptStateMap[string] | null>
type PreviousTurn = Omit<TurnVarSnapshot, 'vars'> & { changes: VarPatch }
type StoredTurn = TurnVarSnapshot & { previous?: PreviousTurn[] }
type StoredSnapshotMap = Record<string, StoredTurn[]>

let memCache: StoredSnapshotMap | null = null

export function cloneVars(vars: ScriptStateMap | undefined | null): ScriptStateMap {
    const out: ScriptStateMap = {}
    if (!vars || typeof vars !== 'object') return out
    for (const [k, v] of Object.entries(vars)) {
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
            if (k === '__proto__') Object.defineProperty(out, k, { value: v, enumerable: true, writable: true, configurable: true })
            else out[k] = v
        }
    }
    return out
}

function loadStore(): StoredSnapshotMap {
    if (memCache) return memCache
    try {
        const raw = localStorage.getItem(SNAPSHOTS_KEY)
        if (raw) {
            const parsed = JSON.parse(raw)
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                memCache = Object.assign(Object.create(null), parsed)
                return memCache
            }
        }
    } catch {}
    return memCache = Object.create(null)
}

function previousTurn(older: TurnVarSnapshot, newer: TurnVarSnapshot): PreviousTurn {
    const changes: VarPatch = Object.create(null)
    for (const key of Object.keys(older.vars)) {
        if (older.vars[key] !== newer.vars[key]) changes[key] = older.vars[key]
    }
    for (const key of Object.keys(newer.vars)) {
        if (!Object.hasOwn(older.vars, key)) changes[key] = null
    }
    return { turnIndex: older.turnIndex, at: older.at, msgId: older.msgId, changes }
}

function pack(list: TurnVarSnapshot[]): StoredTurn {
    const newest = list.at(-1)!
    const previous: PreviousTurn[] = []
    for (let i = list.length - 2; i >= 0 && previous.length < MAX_SNAPSHOTS_PER_CHAT - 1; i--) {
        previous.push(previousTurn(list[i], list[i + 1]))
    }
    return { ...newest, vars: cloneVars(newest.vars), previous }
}

function saveHistory(chatId: string, latest?: StoredTurn) {
    const store: StoredSnapshotMap = Object.assign(Object.create(null), loadStore())
    if (latest) store[chatId] = [latest]
    else delete store[chatId]
    const keys = Object.keys(store)
    if (keys.length > MAX_CHATS) {
        const last = (id: string) => store[id]?.[store[id].length - 1]?.at ?? 0
        const older = keys.filter(id => id !== chatId).sort((a, b) => last(a) - last(b))
        for (const id of older.slice(0, keys.length - MAX_CHATS)) delete store[id]
    }
    // Commit only a complete history. Under quota pressure shorten the old
    // tail, never clear the last good save to make room for an oversized turn.
    let remaining = latest?.previous?.length ?? 0
    while (true) {
        try {
            if (typeof localStorage !== 'undefined') localStorage.setItem(SNAPSHOTS_KEY, JSON.stringify(store))
            memCache = store
            return
        } catch {
            if (remaining === 0) return
            remaining = Math.floor(remaining / 2)
            store[chatId] = [{ ...latest!, previous: latest!.previous!.slice(0, remaining) }]
        }
    }
}

// A first reroll/branch needs the state from before scripts processed the
// first reply. Keep it in the send until that reply actually succeeds.
export function captureInitialTurn(chat: {
    id?: string, message: readonly { role: string, chatId?: string }[], scriptstate?: ScriptStateMap
}): TurnVarSnapshot | undefined {
    if (!chat.id || loadStore()[chat.id]?.length) return
    const turnIndex = chat.message.length - 1
    const last = chat.message[turnIndex]
    if (last?.role !== 'user' || !last.chatId) return
    return { turnIndex, msgId: last.chatId, at: Date.now(), vars: cloneVars(chat.scriptstate) }
}

export function recordTurnScriptState(
    chatId: string | undefined,
    turnIndex: number,
    scriptstate: ScriptStateMap | undefined,
    msgId?: string,
    initial?: TurnVarSnapshot,
): TurnVarSnapshot | null {
    if (!chatId || !Number.isSafeInteger(turnIndex) || turnIndex < 0) return null
    const entry: TurnVarSnapshot = { turnIndex, msgId, at: Date.now(), vars: cloneVars(scriptstate) }
    const stored = loadStore()[chatId]
    const last = Array.isArray(stored) && stored.length === 1 ? stored[0] : undefined
    if (last?.vars && last.turnIndex < turnIndex && (!msgId || last.msgId !== msgId) && Array.isArray(last.previous)) {
        // The usual append only diffs the newest two states.
        saveHistory(chatId, { ...entry, vars: cloneVars(entry.vars), previous: [previousTurn(last, entry), ...last.previous.slice(0, MAX_SNAPSHOTS_PER_CHAT - 2)] })
    } else {
        const list = getTurnSnapshots(chatId).filter(s => s.turnIndex < turnIndex && (!msgId || msgId !== s.msgId))
        if (!list.length && initial && initial.turnIndex < turnIndex && initial.msgId !== msgId) list.push(initial)
        saveHistory(chatId, pack([...list, entry]))
    }
    return entry
}

export function getTurnSnapshots(chatId: string | undefined): TurnVarSnapshot[] {
    if (!chatId) return []
    const records = loadStore()[chatId]
    if (!Array.isArray(records)) return []
    const newestFirst: TurnVarSnapshot[] = []
    // Also accepts uncompressed v1 arrays and appends from an older client.
    for (let i = records.length - 1; i >= 0 && newestFirst.length < MAX_SNAPSHOTS_PER_CHAT; i--) {
        const row = records[i]
        if (!row?.vars || !Number.isSafeInteger(row.turnIndex)) continue
        let vars = cloneVars(row.vars)
        newestFirst.push({ turnIndex: row.turnIndex, msgId: row.msgId, at: row.at, vars })
        if (!Array.isArray(row.previous)) continue
        for (const prev of row.previous) {
            if (newestFirst.length >= MAX_SNAPSHOTS_PER_CHAT || !prev?.changes || !Number.isSafeInteger(prev.turnIndex)) break
            vars = Object.assign(Object.create(null), vars)
            for (const [key, value] of Object.entries(prev.changes)) {
                if (value === null) delete vars[key]
                else vars[key] = value
            }
            newestFirst.push({ turnIndex: prev.turnIndex, msgId: prev.msgId, at: prev.at, vars })
        }
    }
    return newestFirst.reverse()
}

export function findSnapshotForTurn(
    chatId: string | undefined,
    maxTurnIndex: number,
    lastMsgId?: string,
): TurnVarSnapshot | null {
    const list = getTurnSnapshots(chatId)
    if (lastMsgId) {
        const exact = list.findLast(s => s.msgId === lastMsgId)
        if (exact) return exact
    }
    return list.findLast(s => s.turnIndex <= maxTurnIndex) ?? null
}

type MessageRef = { chatId?: string }

/** A deleted/replaced message's numeric position can be reused. Only apply
 * an id-bearing snapshot if that id still exists in the remaining prefix. */
export function snapshotsForMessages(chatId: string | undefined, messages: readonly MessageRef[]) {
    const list = getTurnSnapshots(chatId)
    if (!list.length || !messages.length) return []
    let positions: Map<string, number> | undefined
    return list.flatMap(s => {
        if (!s.msgId) return s.turnIndex < messages.length ? [s] : []
        if (messages[s.turnIndex]?.chatId === s.msgId) return [s]
        positions ??= new Map(messages.map((m, i) => [m.chatId, i]))
        const turnIndex = positions.get(s.msgId)
        return turnIndex === undefined ? [] : [{ ...s, turnIndex }]
    }).sort((a, b) => a.turnIndex - b.turnIndex)
}

export function replaceTurnSnapshots(chatId: string | undefined, snapshots: TurnVarSnapshot[]) {
    if (!chatId) return
    if (!snapshots.length && !loadStore()[chatId]) return
    saveHistory(chatId, snapshots.length ? pack(snapshots) : undefined)
}

export function clearChatSnapshots(chatId: string) {
    replaceTurnSnapshots(chatId, [])
}

export function resetRpgSnapshotMemoryCache() {
    memCache = null
}

if (typeof window !== 'undefined') {
    window.addEventListener('storage', event => {
        if (!event.key || event.key === SNAPSHOTS_KEY) resetRpgSnapshotMemoryCache()
    })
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
