import { forageStorage } from "../globalApi.svelte"

// Per-chat composer drafts. The unsent text in the message input is stored
// outside the chat content so that unmounting the chat view (e.g. opening
// Settings) does not lose it. Each draft is its own forage key (a single row in
// the server SQLite `kv` table), keyed by character + chat id, so it:
//   - stays on this server (separate device-sync peers keep their own drafts),
//   - is isolated from the chat body (a draft write never re-uploads the chat),
//   - never touches the Chat schema (no data-compat concerns).
//
// Writes are debounced (each is a network round-trip) and flushed immediately on
// blur / chat switch / unmount / page hide. All writes run through one serialized
// queue so a delayed save can never land after a later remove (which would
// resurrect a sent draft). Drafts of deleted chats are NOT cleaned per-delete;
// sweepOrphanDrafts() clears them in a single boot pass instead.

export interface ChatDraft {
    /** Raw message input. */
    m: string
    /** Translate-input buffer (input-translation feature). */
    t: string
    /** Local inlay identifiers. Encoded as references for the server's garbage collector. */
    files?: string[]
}

const attached = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(s)
function snapshot(draft: ChatDraft): ChatDraft {
    const files = draft.files?.filter(attached)
    return { m: draft.m, t: draft.t, ...(files?.length ? { files } : {}) }
}

function decode(bytes: Uint8Array): ChatDraft {
    const obj = JSON.parse(new TextDecoder().decode(bytes))
    if (!obj || typeof obj !== 'object' || (obj.m != null && typeof obj.m !== 'string') ||
        (obj.t != null && typeof obj.t !== 'string')) throw Error('Malformed draft')
    const files = Array.isArray(obj.refs) ? obj.refs.map(ref => typeof ref === 'string' &&
        /^\{\{inlay::([a-zA-Z0-9_-]{1,128})\}\}$/.exec(ref)?.[1]).filter(attached) : []
    return snapshot({ m: obj.m ?? '', t: obj.t ?? '', files })
}

const PREFIX = 'drafts/'
const DEBOUNCE_MS = 800

export function chatDraftKey(chaId: string, chatId: string): string {
    return `${PREFIX}${chaId}/${chatId}`
}

// In-memory index of keys known to have a draft. Loaded once per session via a
// single prefix list, so opening a chat without a draft costs no server round
// trip. Stale only w.r.t. drafts another device creates mid-session (picked up
// on next load) — acceptable for drafts.
let draftKeys: Set<string> | null = null
let indexLoading: Promise<void> | null = null

async function ensureIndex(): Promise<void> {
    if (draftKeys) return
    if (!indexLoading) {
        indexLoading = forageStorage.keys(PREFIX)
            .then((keys) => { draftKeys = new Set(keys) })
            .catch(() => { draftKeys = new Set() })
    }
    await indexLoading
}

// Keys for which a server write was attempted. The server may hold the value
// even if the response was lost (so the key never made it into `draftKeys`); a
// later remove must still fire for these, or a sent draft could reappear next
// session. Keys never written stay out, so no needless remove round trips.
const maybeSaved = new Set<string>()
// Keep only the most recent confirmed snapshot. A blur, hide and handoff
// often request the same write. A failed write clears this comparison.
let confirmed: { key: string, value: ChatDraft } | null = null
const failedReads = new Set<string>()
const unsaved = new Map<string, ChatDraft>()
let revision = 0
export const draftRevision = () => revision
const equal = (a: ChatDraft, b: ChatDraft) => a.m === b.m && a.t === b.t &&
    (a.files?.length ?? 0) === (b.files?.length ?? 0) && (!a.files || a.files.every((id,i) => b.files?.[i] === id))

// Serialized write queue. Every persist runs after the previous one settles, so
// operations on the same key keep their submission order. Errors are swallowed:
// a failed draft write must never disrupt chatting.
let writeChain: Promise<void> = Promise.resolve()
function enqueue(op: () => Promise<void>): Promise<boolean> {
    const result = writeChain.then(op).then(() => true, () => false)
    writeChain = result.then(() => {})
    return result
}

let checkpoint: (() => Promise<boolean>) | undefined

/** Checkpoint the local composer before yielding the writer lock. */
export function registerDraftCheckpoint(save: () => Promise<boolean>) {
    checkpoint = save
    revision++
    return () => {
        if (checkpoint === save) {
            checkpoint = undefined
            revision++
        }
    }
}

export async function checkpointChatDraft(): Promise<boolean> {
    if (checkpoint && !await checkpoint()) return false
    await writeChain
    if (!unsaved.size) return true
    return enqueue(async () => {
        for (const [key, draft] of unsaved) await persistSave(key, draft)
    })
}

async function persistSave(key: string, draft: ChatDraft, sent = false): Promise<void> {
    if (confirmed?.key === key && equal(confirmed.value, draft)) return
    confirmed = null
    try {
        if (!draft.m && !draft.t && !draft.files?.length) {
            // A failed read leaves a blank composer. Never interpret the
            // untouched blank as the user's decision to discard that draft.
            if (!sent && failedReads.has(key)) return
            await persistRemove(key)
        } else {
            await ensureIndex()
            const { m, t, files } = draft
            const bytes = new TextEncoder().encode(JSON.stringify({ m, t, refs: files?.map(id => '{{inlay::' + id + '}}') }))
            maybeSaved.add(key) // the server may commit even if its response is lost
            await forageStorage.setItem(key, bytes)
            draftKeys!.add(key)
        }
        failedReads.delete(key)
        unsaved.delete(key)
        confirmed = { key, value: draft }
    } catch (e) {
        unsaved.set(key, draft)
        throw e
    }
}

async function persistRemove(key: string): Promise<void> {
    await ensureIndex()
    // Skip only when nothing was ever written for this key; `maybeSaved` covers
    // a save whose response was lost (server has it, but it is not in the index).
    if (!draftKeys!.has(key) && !maybeSaved.has(key)) return
    await forageStorage.removeItem(key)
    draftKeys!.delete(key)
    maybeSaved.delete(key)
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
let pendingKey = ''

/** A gallery scan must see every draft write, including a slow unmount
 * or a late file picker. A changed snapshot must not drive deletion. */
export async function scanWithSavedDrafts<T>(scan: () => Promise<T>): Promise<T> {
    if (!await checkpointChatDraft() || saveTimer || unsaved.size) throw Error('Draft save not confirmed')
    const saved = writeChain
    const start = revision
    await saved
    if (saved !== writeChain || start !== revision || unsaved.size) throw Error('Draft changed before scan')
    const result = await scan()
    if (saved !== writeChain || start !== revision || unsaved.size) throw Error('Draft changed during scan')
    return result
}

function cancelPending(key?: string) {
    if (key && pendingKey !== key) return
    if (saveTimer) {
        clearTimeout(saveTimer)
        saveTimer = null
    }
}

/** Load a chat's draft, or null if none. No round trip when the index says none. */
export async function loadChatDraft(chaId: string, chatId: string): Promise<ChatDraft | null> {
    if (!chaId || !chatId) return null
    const key = chatDraftKey(chaId, chatId)
    await ensureIndex()
    // Let any in-flight writes land first so a quick leave→return reads the value
    // we just saved, not a stale one.
    await writeChain
    return readSaved(key)
}

async function readSaved(key: string): Promise<ChatDraft | null> {
    const latest = unsaved.get(key)
    if (latest) return snapshot(latest)
    if (!draftKeys!.has(key)) return null
    try {
        const buf = await forageStorage.getItem(key)
        if (!buf || buf.length === 0) return null
        const result = decode(buf)
        failedReads.delete(key)
        return result
    } catch {
        failedReads.add(key)
        return null
    }
}

/** A paste or file picker can finish after its originating chat closed.
 * Append atomically with respect to the unmount write, preserving its text. */
export function appendDraftFiles(chaId: string, chatId: string, ids: string[]) {
    if (!chaId || !chatId || !ids.length || !ids.every(attached)) return Promise.resolve(false)
    const key = chatDraftKey(chaId, chatId)
    revision++
    return enqueue(async () => {
        await ensureIndex()
        const current = await readSaved(key) ?? { m: '', t: '' } as ChatDraft
        if (failedReads.has(key)) throw Error('Could not safely append attachments')
        await persistSave(key, { ...current, files: [...new Set([...(current.files ?? []), ...ids])] })
    })
}

/** Debounced save while the user is typing. */
export function scheduleSaveChatDraft(chaId: string, chatId: string, draft: ChatDraft): void {
    if (!chaId || !chatId) return
    const key = chatDraftKey(chaId, chatId)
    const pending = snapshot(draft)
    revision++
    cancelPending()
    pendingKey = key
    saveTimer = setTimeout(() => {
        saveTimer = null
        enqueue(() => persistSave(key, pending))
    }, DEBOUNCE_MS)
}

/** Immediate save (blur / chat switch / unmount / page hide). Cancels any pending debounce. */
export function flushChatDraft(chaId: string, chatId: string, draft: ChatDraft): Promise<boolean> {
    if (!chaId || !chatId) return Promise.resolve(true)
    cancelPending(chatDraftKey(chaId, chatId))
    const value = snapshot(draft)
    return enqueue(() => persistSave(chatDraftKey(chaId, chatId), value))
}

// A slow send can be queued behind another generation. Keep any new
// draft entered while waiting, and remove only the files that were sent.
export function afterSend(current: ChatDraft, sent: ChatDraft): ChatDraft {
    const rest = (value: string, previous: string) => value.startsWith(previous) ? value.slice(previous.length) : value
    const files = current.files?.slice()
    for (const id of sent.files ?? []) {
        const i = files?.indexOf(id) ?? -1
        if (i >= 0) files.splice(i, 1)
    }
    return snapshot({ m: rest(current.m, sent.m), t: rest(current.t, sent.t), files })
}

export function removeChatDraft(chaId: string, chatId: string, sent?: ChatDraft): void {
    if (!chaId || !chatId) return
    const key = chatDraftKey(chaId, chatId)
    cancelPending(key)
    revision++
    enqueue(async () => {
        let rest = { m: '', t: '' }
        if (sent) {
            await ensureIndex()
            const current = await readSaved(key)
            if (!current && failedReads.has(key)) return // do not overwrite an unread newer edit
            if (current) rest = afterSend(current, sent)
        }
        await persistSave(key, rest, true)
    })
}

/**
 * Remove drafts whose chat no longer exists. One boot pass handles every way a
 * chat can disappear (chat/character deletion, trash purge, plugin/script
 * removal), so individual delete paths need no draft-cleanup wiring. On
 * boot, build the chat index only if there are drafts, after the server
 * responds. A keystroke or handoff invalidates outstanding removals.
 */
export async function sweepOrphanDrafts(
    valid: ReadonlySet<string> | (() => ReadonlySet<string>),
    allowed: () => boolean = () => true,
): Promise<void> {
    try {
        const start = revision
        // An immediate checkpoint may replace the queued write without a
        // new keystroke. Only this sweep's own queue entries may intervene.
        let expected = writeChain
        const current = () => start === revision && expected === writeChain && allowed()
        if (!current()) return
        await expected
        if (!current()) return
        const keys = await forageStorage.keys(PREFIX)
        if (!keys.length || !current()) return
        const validKeys = typeof valid === 'function' ? valid() : valid
        for (const key of keys) {
            if (validKeys.has(key)) continue
            if (!current()) return
            const removal = enqueue(async () => {
                if (!current()) return
                await forageStorage.removeItem(key)
                draftKeys?.delete(key)
                maybeSaved.delete(key)
                unsaved.delete(key)
                failedReads.delete(key)
                if (confirmed?.key === key) confirmed = null
            })
            expected = writeChain
            if (!await removal) return
        }
    } catch {
        // best-effort: orphan drafts are harmless until the next sweep
    }
}
