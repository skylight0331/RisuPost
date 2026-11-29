// Notification center: the list and its operations as pure functions.
// The runtime store (center.svelte.ts) holds one array and replaces it with
// the result of these functions, so everything here is testable without a
// DOM, storage or timers. Notifications live on this device only.

export type NotificationKind = 'generation' | 'sync' | 'system'
export type NotificationFilter = 'all' | NotificationKind
export type NotificationLevel = 'info' | 'success' | 'warning' | 'error'

export const NOTIFICATION_KINDS: NotificationKind[] = ['generation', 'sync', 'system']

/** Where a click on the notification goes. */
export type NotificationTarget =
    | { type: 'chat', chaId: string, chatId?: string }
    | { type: 'settings', page: number }
    | { type: 'syncQuestion', signature?: string }
    | { type: 'appUpdate' }

export type NotificationMeta = Record<string, string | number | boolean | null>

export interface AppNotification {
    id: string
    kind: NotificationKind
    /** Finer event name, e.g. 'generation.done', 'sync.applied'. */
    event: string
    level: NotificationLevel
    title: string
    body: string
    at: number
    read: boolean
    target?: NotificationTarget
    meta?: NotificationMeta
    /** Notifications with the same key within the merge window become one row. */
    mergeKey?: string
    /** How many events this row stands for (1 unless merged). */
    count: number
}

export interface NotificationInput {
    id?: string
    kind: NotificationKind
    event: string
    level?: NotificationLevel
    title: string
    body?: string
    target?: NotificationTarget
    meta?: NotificationMeta
    mergeKey?: string
    mergeWindowMs?: number
    /** Numeric meta keys that add up when rows merge (e.g. items applied). */
    sumMeta?: string[]
    /** Body text of a merged row, from the merged meta (e.g. the summed counts). */
    mergeBody?: (meta: NotificationMeta) => string
}

export const NOTIFICATION_LIMIT = 300
export const DEFAULT_MERGE_WINDOW_MS = 60_000

const MAX_TITLE = 200
const MAX_BODY = 1000

function clip(text: unknown, max: number): string {
    const s = typeof text === 'string' ? text : text == null ? '' : String(text)
    return s.length > max ? s.slice(0, max - 1) + '…' : s
}

/**
 * Drops rows over the limit: the oldest read ones first, then the oldest
 * unread ones. The list is newest first.
 */
export function capNotifications(list: AppNotification[], limit = NOTIFICATION_LIMIT): AppNotification[] {
    if (list.length <= limit) return list
    const next = list.slice()
    while (next.length > limit) {
        let index = -1
        for (let i = next.length - 1; i >= 0; i--) {
            if (next[i].read) { index = i; break }
        }
        if (index === -1) index = next.length - 1
        next.splice(index, 1)
    }
    return next
}

export interface AddResult {
    list: AppNotification[]
    notification: AppNotification
    merged: boolean
}

export function addNotification(
    list: AppNotification[],
    input: NotificationInput,
    now: number,
    makeId: () => string,
    limit = NOTIFICATION_LIMIT,
): AddResult {
    const window = input.mergeWindowMs ?? DEFAULT_MERGE_WINDOW_MS
    const base = {
        kind: input.kind,
        event: input.event,
        level: input.level ?? 'info',
        title: clip(input.title, MAX_TITLE),
        body: clip(input.body ?? '', MAX_BODY),
        target: input.target,
        mergeKey: input.mergeKey,
    }
    if (input.mergeKey) {
        const index = list.findIndex(n => n.mergeKey === input.mergeKey && now - n.at <= window && now >= n.at)
        if (index !== -1) {
            const old = list[index]
            const meta: NotificationMeta = { ...(old.meta ?? {}), ...(input.meta ?? {}) }
            for (const key of input.sumMeta ?? []) {
                const a = Number(old.meta?.[key] ?? 0)
                const b = Number(input.meta?.[key] ?? 0)
                meta[key] = (Number.isFinite(a) ? a : 0) + (Number.isFinite(b) ? b : 0)
            }
            const merged: AppNotification = {
                ...old,
                ...base,
                body: input.mergeBody ? clip(input.mergeBody(meta), MAX_BODY) : base.body,
                meta,
                at: now,
                read: false,
                count: old.count + 1,
            }
            const rest = list.slice(0, index).concat(list.slice(index + 1))
            return { list: capNotifications([merged, ...rest], limit), notification: merged, merged: true }
        }
    }
    const notification: AppNotification = {
        ...base,
        id: input.id ?? makeId(),
        meta: input.meta,
        at: now,
        read: false,
        count: 1,
    }
    // An explicit id replaces the row it names (a generation's row is updated in place).
    const rest = input.id ? list.filter(n => n.id !== input.id) : list
    return { list: capNotifications([notification, ...rest], limit), notification, merged: false }
}

export function matchesFilter(n: AppNotification, filter: NotificationFilter): boolean {
    return filter === 'all' || n.kind === filter
}

export function filterNotifications(list: AppNotification[], filter: NotificationFilter): AppNotification[] {
    return filter === 'all' ? list : list.filter(n => n.kind === filter)
}

export function countUnread(list: AppNotification[], filter: NotificationFilter = 'all'): number {
    let count = 0
    for (const n of list) if (!n.read && matchesFilter(n, filter)) count++
    return count
}

/** Marks the given rows (or every row matching the filter) read or unread. */
export function setRead(list: AppNotification[], ids: string[] | 'all', read: boolean, filter: NotificationFilter = 'all'): AppNotification[] {
    const set = ids === 'all' ? null : new Set(ids)
    let changed = false
    const next = list.map(n => {
        const hit = set ? set.has(n.id) : matchesFilter(n, filter)
        if (!hit || n.read === read) return n
        changed = true
        return { ...n, read }
    })
    return changed ? next : list
}

export function removeNotification(list: AppNotification[], id: string): AppNotification[] {
    const next = list.filter(n => n.id !== id)
    return next.length === list.length ? list : next
}

/** "Clear read": removes read rows (of the filtered kind only). */
export function removeRead(list: AppNotification[], filter: NotificationFilter = 'all'): AppNotification[] {
    const next = list.filter(n => !(n.read && matchesFilter(n, filter)))
    return next.length === list.length ? list : next
}

export function removeAll(list: AppNotification[], filter: NotificationFilter = 'all'): AppNotification[] {
    return filter === 'all' ? [] : list.filter(n => !matchesFilter(n, filter))
}

export function updateNotification(list: AppNotification[], id: string, patch: Partial<Omit<AppNotification, 'id'>>): AppNotification[] {
    const index = list.findIndex(n => n.id === id)
    if (index === -1) return list
    const next = list.slice()
    next[index] = {
        ...next[index],
        ...patch,
        title: patch.title !== undefined ? clip(patch.title, MAX_TITLE) : next[index].title,
        body: patch.body !== undefined ? clip(patch.body, MAX_BODY) : next[index].body,
    }
    return next
}

export type DayGroupKey = 'today' | 'yesterday' | 'earlier'
export interface DayGroup {
    key: DayGroupKey
    /** Local midnight of the day the rows belong to. */
    day: number
    items: AppNotification[]
}

function startOfDay(t: number): number {
    const d = new Date(t)
    d.setHours(0, 0, 0, 0)
    return d.getTime()
}

/** Groups a newest-first list by local calendar day. */
export function groupByDay(list: AppNotification[], now: number): DayGroup[] {
    const today = startOfDay(now)
    const yesterday = startOfDay(today - 1)
    const groups: DayGroup[] = []
    for (const n of list) {
        const day = startOfDay(n.at)
        let group = groups[groups.length - 1]
        if (!group || group.day !== day) {
            group = { key: day === today ? 'today' : day === yesterday ? 'yesterday' : 'earlier', day, items: [] }
            groups.push(group)
        }
        group.items.push(n)
    }
    return groups
}

// ─── Reading back from storage ──────────────────────────────────────────────

function isKind(v: unknown): v is NotificationKind {
    return v === 'generation' || v === 'sync' || v === 'system'
}
function isLevel(v: unknown): v is NotificationLevel {
    return v === 'info' || v === 'success' || v === 'warning' || v === 'error'
}

function sanitizeTarget(raw: unknown): NotificationTarget | undefined {
    if (!raw || typeof raw !== 'object') return undefined
    const t = raw as Record<string, unknown>
    if (t.type === 'chat' && typeof t.chaId === 'string') {
        return { type: 'chat', chaId: t.chaId, chatId: typeof t.chatId === 'string' ? t.chatId : undefined }
    }
    if (t.type === 'settings' && typeof t.page === 'number' && Number.isFinite(t.page)) return { type: 'settings', page: t.page }
    if (t.type === 'syncQuestion') return { type: 'syncQuestion', signature: typeof t.signature === 'string' ? t.signature : undefined }
    if (t.type === 'appUpdate') return { type: 'appUpdate' }
    return undefined
}

function sanitizeMeta(raw: unknown): NotificationMeta | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
    const out: NotificationMeta = {}
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        if (v === null || typeof v === 'string' || typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) {
            out[k] = typeof v === 'string' ? clip(v, 300) : v as number | boolean | null
        }
    }
    return out
}

/** Accepts whatever storage returned; keeps only well-formed rows, newest first. */
export function sanitizeNotifications(raw: unknown, limit = NOTIFICATION_LIMIT): AppNotification[] {
    if (!Array.isArray(raw)) return []
    const out: AppNotification[] = []
    const seen = new Set<string>()
    for (const item of raw) {
        if (!item || typeof item !== 'object') continue
        const r = item as Record<string, unknown>
        if (typeof r.id !== 'string' || seen.has(r.id) || !isKind(r.kind) || typeof r.at !== 'number' || !Number.isFinite(r.at)) continue
        seen.add(r.id)
        out.push({
            id: r.id,
            kind: r.kind,
            event: typeof r.event === 'string' ? r.event : r.kind,
            level: isLevel(r.level) ? r.level : 'info',
            title: clip(r.title, MAX_TITLE),
            body: clip(r.body, MAX_BODY),
            at: r.at,
            read: r.read === true,
            target: sanitizeTarget(r.target),
            meta: sanitizeMeta(r.meta),
            mergeKey: typeof r.mergeKey === 'string' ? r.mergeKey : undefined,
            count: typeof r.count === 'number' && r.count >= 1 ? Math.floor(r.count) : 1,
        })
    }
    out.sort((a, b) => b.at - a.at)
    return capNotifications(out, limit)
}

// ─── Settings (device-local) ────────────────────────────────────────────────

export type GenerationCardDetail = 'brief' | 'detailed'

export interface NotificationSettings {
    kinds: Record<NotificationKind, { record: boolean, toast: boolean }>
    /** How long a notice toast stays, in seconds. */
    toastSeconds: number
    /** Live "generating" card for every model. */
    generationCard: boolean
    generationDetail: GenerationCardDetail
}

export const TOAST_SECONDS_MIN = 2
export const TOAST_SECONDS_MAX = 30

export function defaultNotificationSettings(): NotificationSettings {
    return {
        kinds: {
            generation: { record: true, toast: true },
            sync: { record: true, toast: true },
            system: { record: true, toast: true },
        },
        toastSeconds: 5,
        generationCard: true,
        generationDetail: 'brief',
    }
}

export function sanitizeNotificationSettings(raw: unknown): NotificationSettings {
    const out = defaultNotificationSettings()
    if (!raw || typeof raw !== 'object') return out
    const r = raw as Record<string, unknown>
    const kinds = r.kinds as Record<string, unknown> | undefined
    if (kinds && typeof kinds === 'object') {
        for (const kind of NOTIFICATION_KINDS) {
            const k = kinds[kind] as Record<string, unknown> | undefined
            if (!k || typeof k !== 'object') continue
            if (typeof k.record === 'boolean') out.kinds[kind].record = k.record
            if (typeof k.toast === 'boolean') out.kinds[kind].toast = k.toast
        }
    }
    if (typeof r.toastSeconds === 'number' && Number.isFinite(r.toastSeconds)) {
        out.toastSeconds = Math.min(TOAST_SECONDS_MAX, Math.max(TOAST_SECONDS_MIN, Math.round(r.toastSeconds)))
    }
    if (typeof r.generationCard === 'boolean') out.generationCard = r.generationCard
    if (r.generationDetail === 'brief' || r.generationDetail === 'detailed') out.generationDetail = r.generationDetail
    return out
}
