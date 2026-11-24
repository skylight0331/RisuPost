// Chat list management for one character: empty-chat cleanup, renumbering,
// pins, month folders and the sort keys behind them. Pure functions only —
// the screens (src/lib/ChatManage/**) read the database and apply the plans.
//
// Chats open lazily: a chat this device has not opened is a placeholder
// (`_placeholder: true`, `message: []`). Its real counts come from the server
// (GET /api/chat-stats, see chatStats.svelte.ts). Anything that would delete
// or judge a chat by its content must use those numbers, never the
// placeholder's empty array.
//
// The default-name pattern and the "renumber only default names" rule follow
// 💬 Risu 채팅 마스터 v1.0.0 by Canister (GPL-3.0-only,
// github.com/canister2668/Risu-chat-master, `DEFAULT_NAME_RE` /
// `isDefaultName` / `planRenumber` in src/core/chats.js). RisuPost is
// GPL-3.0 as well.

/** Server counts of one chat (one row of /api/chat-stats). Null = unknown. */
export interface ChatStat {
    id: string | null
    index: number
    messages: number | null
    userMessages: number | null
    chars: number | null
    firstMessageAt: number | null
    lastMessageAt: number | null
}

/** What the list needs to know about a chat, whichever side it came from. */
export interface ChatInfo {
    /** Null when neither this device nor the server could tell. */
    messages: number | null
    userMessages: number | null
    firstMessageAt: number | null
    lastMessageAt: number | null
    /** Counts come from the message array in memory (opened chat). */
    loaded: boolean
}

/** The parts of a chat these helpers read. */
export interface ChatLike {
    id?: string
    name?: string
    folderId?: string | null
    lastDate?: number
    message?: { role?: string, time?: number }[]
    _placeholder?: boolean
    isStreaming?: boolean
}

export interface FolderLike {
    id: string
    name?: string
}

const validTime = (t: unknown): t is number => typeof t === 'number' && Number.isFinite(t) && t > 0

/** Counts of a chat whose messages are in memory. */
export function infoFromMessages(messages: readonly { role?: string, time?: number }[]): ChatInfo {
    let user = 0
    let first: number | null = null
    let last: number | null = null
    for (const m of messages) {
        if (m?.role === 'user') user++
        const t = m?.time
        if (validTime(t)) {
            if (first === null || t < first) first = t
            if (last === null || t > last) last = t
        }
    }
    return { messages: messages.length, userMessages: user, firstMessageAt: first, lastMessageAt: last, loaded: true }
}

const UNKNOWN: ChatInfo = { messages: null, userMessages: null, firstMessageAt: null, lastMessageAt: null, loaded: false }

/**
 * The server row for `chat` at `index`. Rows are matched by id; the same
 * index breaks ties when copies share an id, and an id that is still
 * ambiguous gives null (unknown) rather than another chat's numbers.
 */
export function matchStat(stats: readonly ChatStat[] | null | undefined, chat: ChatLike, index: number): ChatStat | null {
    if (!stats || !chat?.id) return null
    const same = stats[index]
    if (same && same.id === chat.id) return same
    let found: ChatStat | null = null
    for (const s of stats) {
        if (s.id !== chat.id) continue
        if (found) return null
        found = s
    }
    return found
}

/** Loaded chats answer from memory (fresher), placeholders from the server. */
export function chatInfo(chat: ChatLike, stat: ChatStat | null): ChatInfo {
    if (chat && !chat._placeholder && Array.isArray(chat.message)) return infoFromMessages(chat.message)
    if (!stat || stat.messages === null) return UNKNOWN
    return { messages: stat.messages, userMessages: stat.userMessages, firstMessageAt: stat.firstMessageAt, lastMessageAt: stat.lastMessageAt, loaded: false }
}

/** Last use: the newest message time or the chat's own `lastDate`. */
export function lastUsedAt(chat: ChatLike, info: ChatInfo): number | null {
    const a = info.lastMessageAt
    const b = validTime(chat?.lastDate) ? chat.lastDate : null
    if (a === null) return b
    if (b === null) return a
    return Math.max(a, b)
}

// ── Pins ────────────────────────────────────────────────────────────────────
// Pins live on the character (`pinnedChats`: chat ids), not on the chat: a
// chat this device has not opened only carries its stub fields (id, name,
// lastDate, folderId, modules) between client and server, so a new chat field
// set on it would not reach the server. Character fields travel with every
// database patch and with the sync `char:` entity.

export function isPinned(pins: readonly string[] | null | undefined, chat: ChatLike): boolean {
    return !!chat?.id && !!pins && pins.includes(chat.id)
}

/** New pin list with `id` pinned or unpinned; ids of deleted chats are dropped. */
export function setPinned(pins: readonly string[] | null | undefined, id: string, pinned: boolean, chats: readonly ChatLike[]): string[] {
    const live = new Set(chats.map((c) => c?.id).filter(Boolean))
    const next = (pins ?? []).filter((p) => p !== id && live.has(p))
    if (pinned && live.has(id)) next.unshift(id)
    return next
}

/** Pinned items first, each group keeping its order. Never mutates `items`. */
export function orderWithPins<T>(items: readonly T[], pinned: (item: T) => boolean): T[] {
    const top: T[] = []
    const rest: T[] = []
    for (const item of items) (pinned(item) ? top : rest).push(item)
    return top.length ? [...top, ...rest] : [...items]
}

// ── Empty-chat cleanup ──────────────────────────────────────────────────────

export interface CleanupCandidate {
    index: number
    id: string
    name: string
    /** 'empty' = no stored message (the screen shows only the greeting);
     *  'greeting' = one character message and nothing else. */
    kind: 'empty' | 'greeting'
}

export interface CleanupPlan {
    candidates: CleanupCandidate[]
    /** Chats whose counts are unknown (never picked). */
    unknown: number
}

/**
 * Chats that can be deleted as empty. Rules (all must hold):
 * - the server knows the body and counts 0 messages (or, with
 *   `includeGreetingOnly`, exactly one message and no user message);
 * - when the chat is open in memory, its message array agrees;
 * - not the open chat, not pinned, not streaming, id unique;
 * - at least one chat is left over.
 */
export function planCleanup(
    chats: readonly ChatLike[],
    stats: readonly ChatStat[] | null | undefined,
    opts: { includeGreetingOnly?: boolean, currentIndex?: number, pins?: readonly string[] | null } = {},
): CleanupPlan {
    const ids = new Map<string, number>()
    for (const c of chats) if (c?.id) ids.set(c.id, (ids.get(c.id) ?? 0) + 1)
    const candidates: CleanupCandidate[] = []
    let unknown = 0
    chats.forEach((chat, index) => {
        if (!chat?.id || ids.get(chat.id) !== 1) { unknown++; return }
        const stat = matchStat(stats, chat, index)
        if (!stat || stat.messages === null || stat.userMessages === null) { unknown++; return }
        if (index === opts.currentIndex || chat.isStreaming || isPinned(opts.pins, chat)) return
        const kind = stat.messages === 0 ? 'empty'
            : (opts.includeGreetingOnly && stat.messages === 1 && stat.userMessages === 0) ? 'greeting'
            : null
        if (!kind) return
        if (!chat._placeholder) {
            const mem = Array.isArray(chat.message) ? chat.message : null
            if (!mem) return
            if (kind === 'empty' && mem.length !== 0) return
            if (kind === 'greeting' && !(mem.length === 1 && mem[0]?.role !== 'user')) return
        }
        candidates.push({ index, id: chat.id, name: chat.name ?? '', kind })
    })
    // Never leave the character without a chat.
    if (candidates.length >= chats.length) candidates.length = Math.max(0, chats.length - 1)
    return { candidates, unknown }
}

// ── Renumbering ─────────────────────────────────────────────────────────────

/** Names the app (or RisuAI/RisuPost history) gives new chats. */
const DEFAULT_NAME_RE = /^\s*(?:new\s*chat|chat|새\s*채팅|새로운\s*채팅)\s*#?\s*(\d+)?\s*$/i
export const DEFAULT_CHAT_PREFIX = 'New Chat'

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** True for "Chat 3", "New Chat 12", "새 채팅 2", "" and `<prefix> N`. */
export function isNumberedName(name: string | null | undefined, prefix = DEFAULT_CHAT_PREFIX): boolean {
    const s = String(name ?? '')
    if (s.trim() === '') return true
    if (DEFAULT_NAME_RE.test(s)) return true
    const p = prefix.trim()
    return !!p && new RegExp(`^\\s*${escapeRe(p)}\\s*#?\\s*\\d*\\s*$`, 'i').test(s)
}

export interface RenameStep {
    index: number
    id: string | undefined
    from: string
    to: string
}

/**
 * New names for numbered chats in list order. `from: 'bottom'` (default)
 * gives the last chat 1 — the app adds new chats at the top with the next
 * number, so this keeps that reading. Names a user wrote are left alone and
 * do not take a number. Only chats whose name changes are returned.
 */
export function planRenumber(chats: readonly ChatLike[], opts: { prefix?: string, from?: 'top' | 'bottom' } = {}): RenameStep[] {
    const prefix = (opts.prefix ?? '').trim() || DEFAULT_CHAT_PREFIX
    const order = chats.map((_, i) => i)
    if ((opts.from ?? 'bottom') === 'bottom') order.reverse()
    const out: RenameStep[] = []
    let n = 0
    for (const i of order) {
        const c = chats[i]
        if (!isNumberedName(c?.name, prefix)) continue
        n++
        const to = `${prefix} ${n}`
        if ((c?.name ?? '') !== to) out.push({ index: i, id: c?.id, from: c?.name ?? '', to })
    }
    return out
}

// ── Month folders ───────────────────────────────────────────────────────────

/** "2026-11" in local time. */
export function monthKey(time: number): string {
    const d = new Date(time)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export interface MonthGroup {
    key: string
    /** Existing folder with that name, or null when it will be created. */
    folderId: string | null
    indices: number[]
}

export interface MonthPlan {
    months: MonthGroup[]
    /** Chats with no time at all (left where they are). */
    noDate: number
    /** Chats already in a folder and left alone. */
    kept: number
    /** Chats that actually change folder. */
    moves: number
}

/**
 * Group chats by the month they were last used (or, without that, the month
 * of their first message). Months are newest first. A folder already named
 * like the month is reused.
 */
export function planMonthFolders(
    chats: readonly ChatLike[],
    folders: readonly FolderLike[] | null | undefined,
    timeOf: (chat: ChatLike, index: number) => number | null,
    opts: { keepFoldered?: boolean } = {},
): MonthPlan {
    const keepFoldered = opts.keepFoldered ?? true
    const known = new Set((folders ?? []).map((f) => f.id))
    const byName = new Map<string, string>()
    for (const f of folders ?? []) if (f.name && !byName.has(f.name)) byName.set(f.name, f.id)
    const groups = new Map<string, number[]>()
    let noDate = 0
    let kept = 0
    chats.forEach((chat, i) => {
        if (keepFoldered && chat?.folderId && known.has(chat.folderId)) { kept++; return }
        const t = timeOf(chat, i)
        if (!validTime(t)) { noDate++; return }
        const key = monthKey(t)
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key)!.push(i)
    })
    const months = [...groups.keys()].sort().reverse().map((key) => ({ key, folderId: byName.get(key) ?? null, indices: groups.get(key)! }))
    let moves = 0
    for (const m of months) for (const i of m.indices) if (m.folderId === null || chats[i]?.folderId !== m.folderId) moves++
    return { months, noDate, kept, moves }
}

// ── Sort keys ───────────────────────────────────────────────────────────────

/** Keys for `sortForView` (src/ts/folders.ts) of one chat. */
export function chatSortKeys(chat: ChatLike, info: ChatInfo): { name: string, recent: number, messages: number } {
    return { name: chat?.name ?? '', recent: lastUsedAt(chat, info) ?? 0, messages: info.messages ?? -1 }
}
