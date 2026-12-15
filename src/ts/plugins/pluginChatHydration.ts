// Chats handed to plugins, and chats plugins hand back.
//
// RisuPost (like PocketRisu) loads a chat's messages when it is opened. Until
// then the chat is a placeholder in memory (`_placeholder: true`,
// `message: []`). Upstream RisuAI keeps every chat in memory, and plugins are
// written for that: a placeholder looks like an empty chat to them, so they
// delete it as empty, count it as 0 messages, or decide nothing references an
// asset it uses.
//
// Reads: a plugin's detached copy gets the server's body filled in (see
// createPluginChatHydrator). DBState itself stays lazy — only the copy changes.
// Writes: mergePluginChats decides, chat by chat, what a plugin's write-back
// may change, so that a placeholder (or a filled copy the plugin did not edit)
// never replaces real content, and a chat that is generating keeps its reply.
//
// Pure apart from the injected loader: unit tested in pluginChatHydration.test.ts.

export type PluginChat = {
    id?: string
    name?: string
    message?: any[]
    _placeholder?: boolean
    isStreaming?: boolean
    activeStreamingDisplayOptimizationMode?: unknown
    [key: string]: any
}

/** Fields a placeholder carries from database.bin (chatToStub); everything else is the body. */
export const CHAT_STUB_KEYS = ['name', 'lastDate', 'folderId', 'modules'] as const

const NON_CONTENT_KEYS = new Set<string>(['id', ...CHAT_STUB_KEYS, '_placeholder', '_stub', 'isStreaming', 'activeStreamingDisplayOptimizationMode'])

export function isPlaceholderChat(chat: unknown): boolean {
    return !!chat && typeof chat === 'object' && (chat as PluginChat)._placeholder === true
}

function fnv(text: string): string {
    let a = 0x811c9dc5, b = 0x01000193
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i)
        a = Math.imul(a ^ c, 0x01000193)
        b = Math.imul(b ^ c, 0x2f0b4a3d) + 0x9e3779b9
    }
    return `${text.length}:${(a >>> 0).toString(16)}:${(b >>> 0).toString(16)}`
}

/** JSON of the chat body (no stub metadata, no streaming flags). */
function contentJson(chat: PluginChat): string {
    const body: Record<string, unknown> = {}
    for (const key of Object.keys(chat)) {
        if (!NON_CONTENT_KEYS.has(key)) body[key] = chat[key]
    }
    return JSON.stringify(body)
}

/** Fingerprint of everything in a chat except its stub metadata. */
export function chatContentFingerprint(chat: PluginChat): string {
    return fnv(contentJson(chat))
}

/**
 * True when a placeholder carries nothing beyond what stubToPlaceholder puts
 * in it — i.e. a plugin wrote it back without touching its (unloaded) body.
 */
export function isUntouchedPlaceholderBody(chat: PluginChat): boolean {
    for (const key of Object.keys(chat)) {
        if (NON_CONTENT_KEYS.has(key)) continue
        const value = chat[key]
        if (value === undefined || value === null) continue
        if ((key === 'message' || key === 'localLore') && Array.isArray(value) && value.length === 0) continue
        if (key === 'note' && value === '') continue
        if (key === 'fmIndex' && value === -1) continue
        return false
    }
    return true
}

/** Copies the stub fields of `from` onto `to`, keeping key presence like chatToStub. */
export function applyStubFields(to: PluginChat, from: PluginChat): void {
    for (const key of CHAT_STUB_KEYS) {
        if (key in from) to[key] = from[key]
        else if (key in to) delete to[key]
    }
}

export type ChatLoader = (chaId: string, chatIndex: number, chatId: string) => Promise<PluginChat | null>

type CacheEntry = { body: PluginChat; fp: string; bytes: number }

export interface FillOptions {
    /** Load at most this many bytes (estimated) from the server in this call; cached bodies are always used. */
    loadBudgetBytes?: number
    /** Concurrent server reads. */
    concurrency?: number
}

export interface FillResult {
    filled: number
    /** Placeholders left as they are (budget reached, load failed, chat gone). */
    left: number
    loadedBytes: number
}

/**
 * Loads and caches chat bodies for plugin copies. The cache is keyed by
 * character and chat id and bounded by bytes (LRU). A body is only valid for
 * a chat that is still a placeholder in memory: an opened chat is read from
 * memory, and every write path invalidates its entry.
 */
export function createPluginChatHydrator(load: ChatLoader, options: { cacheLimitBytes?: number } = {}) {
    const cacheLimit = options.cacheLimitBytes ?? 96 * 1024 * 1024
    const cache = new Map<string, CacheEntry>()
    let cacheBytes = 0
    // Fingerprint of the body last handed out per chat. Outlives cache
    // eviction, so a write-back can still be recognised as "unchanged".
    const handedOut = new Map<string, string>()
    const HANDED_OUT_LIMIT = 8192
    const inflight = new Map<string, Promise<CacheEntry | null>>()

    const keyOf = (chaId: string, chatId: string) => `${chaId}/${chatId}`

    function remember(key: string, entry: CacheEntry) {
        const old = cache.get(key)
        if (old) {
            cache.delete(key)
            cacheBytes -= old.bytes
        }
        if (entry.bytes <= cacheLimit) {
            cache.set(key, entry)
            cacheBytes += entry.bytes
        }
        for (const [k, e] of cache) {
            if (cacheBytes <= cacheLimit) break
            cache.delete(k)
            cacheBytes -= e.bytes
        }
        if (handedOut.size >= HANDED_OUT_LIMIT && !handedOut.has(key)) {
            handedOut.delete(handedOut.keys().next().value as string)
        }
        handedOut.set(key, entry.fp)
    }

    async function loadEntry(chaId: string, chatIndex: number, chatId: string): Promise<CacheEntry | null> {
        const key = keyOf(chaId, chatId)
        const hit = cache.get(key)
        if (hit) {
            cache.delete(key)
            cache.set(key, hit)
            return hit
        }
        const running = inflight.get(key)
        if (running) return running
        const promise: Promise<CacheEntry | null> = load(chaId, chatIndex, chatId).then(body => {
            // A write or incoming sync superseded this load. Never hand a
            // stale snapshot to a plugin or overwrite a newer fingerprint.
            if (inflight.get(key) !== promise || !body || !Array.isArray(body.message)) return null
            if (body.id && body.id !== chatId) return null
            body.id = chatId
            body.isStreaming = false
            delete body._placeholder
            delete body._stub
            const json = contentJson(body)
            const entry: CacheEntry = { body, fp: fnv(json), bytes: json.length * 2 }
            remember(key, entry)
            return entry
        })
        inflight.set(key, promise)
        try {
            return await promise
        } finally {
            // An invalidation may already have started a fresher request.
            if (inflight.get(key) === promise) inflight.delete(key)
        }
    }

    /** A plugin copy of a placeholder with its body filled in (new object; the message array is shared with the cache). */
    function filledCopy(placeholder: PluginChat, body: PluginChat): PluginChat {
        const out: PluginChat = { ...body }
        applyStubFields(out, placeholder)
        out.id = placeholder.id
        return out
    }

    return {
        /** One chat's body (for getChatFromIndex). Null when the server has none. */
        async loadChat(chaId: string, chatIndex: number, placeholder: PluginChat): Promise<PluginChat | null> {
            if (!placeholder?.id) return null
            const entry = await loadEntry(chaId, chatIndex, placeholder.id)
            return entry ? filledCopy(placeholder, entry.body) : null
        },

        /**
         * Fills the placeholders of a detached chats array in place. Chats
         * that stay placeholders keep `_placeholder: true` (the explicit
         * "not loaded" mark).
         */
        async fillChats(chats: PluginChat[] | undefined, chaId: string, opts: FillOptions = {}): Promise<FillResult> {
            const result: FillResult = { filled: 0, left: 0, loadedBytes: 0 }
            if (!Array.isArray(chats) || !chaId) return result
            const budget = opts.loadBudgetBytes ?? Number.POSITIVE_INFINITY
            const concurrency = Math.max(1, opts.concurrency ?? 6)
            const todo: number[] = []
            for (let i = 0; i < chats.length; i++) {
                const chat = chats[i]
                if (!isPlaceholderChat(chat) || !chat.id) continue
                const hit = cache.get(keyOf(chaId, chat.id))
                if (hit) {
                    cache.delete(keyOf(chaId, chat.id))
                    cache.set(keyOf(chaId, chat.id), hit)
                    chats[i] = filledCopy(chat, hit.body)
                    handedOut.set(keyOf(chaId, chat.id), hit.fp)
                    result.filled++
                } else {
                    todo.push(i)
                }
            }
            let next = 0
            const worker = async () => {
                while (next < todo.length) {
                    if (result.loadedBytes >= budget) return
                    const i = todo[next++]
                    const chat = chats[i]
                    try {
                        const entry = await loadEntry(chaId, i, chat.id!)
                        if (entry) {
                            chats[i] = filledCopy(chat, entry.body)
                            result.filled++
                            result.loadedBytes += entry.bytes
                        }
                    } catch (error) {
                        console.warn('[plugin] failed to load a chat for a plugin copy', error)
                    }
                }
            }
            await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker))
            for (const chat of chats) if (isPlaceholderChat(chat)) result.left++
            return result
        },

        /** Fingerprint of the body handed out for this chat, if any. */
        handedOutFingerprint(chaId: string, chatId: string): string | undefined {
            return handedOut.get(keyOf(chaId, chatId))
        },

        /** Drop cached bodies: one chat, one character, or everything. */
        invalidate(chaId?: string, chatId?: string) {
            if (chaId === undefined) {
                cache.clear()
                inflight.clear()
                cacheBytes = 0
                handedOut.clear()
                return
            }
            const prefix = chatId === undefined ? `${chaId}/` : keyOf(chaId, chatId)
            for (const key of inflight.keys()) {
                if (chatId === undefined ? key.startsWith(prefix) : key === prefix) inflight.delete(key)
            }
            for (const [key, entry] of cache) {
                if (chatId === undefined ? key.startsWith(prefix) : key === prefix) {
                    cache.delete(key)
                    cacheBytes -= entry.bytes
                }
            }
            for (const key of [...handedOut.keys()]) {
                if (chatId === undefined ? key.startsWith(prefix) : key === prefix) handedOut.delete(key)
            }
        },

        stats() {
            return { entries: cache.size, bytes: cacheBytes, handedOut: handedOut.size }
        },
    }
}

export type PluginChatHydrator = ReturnType<typeof createPluginChatHydrator>

// ── Write-back ──────────────────────────────────────────────────────────────

export type ChatWriteOutcome =
    /** Nothing in the body changed: the stored chat stays (stub fields applied). */
    | 'unchanged'
    /** The plugin's chat replaces the stored one; its body must be saved. */
    | 'changed'
    /** A chat id the character did not have. */
    | 'new'
    /** Refused: a blind write would have emptied a chat whose content the plugin never saw. */
    | 'refused'
    /** The stored chat is generating; apply after it ends (see protectGeneratedMessages). */
    | 'deferred'

export interface ChatMergeContext {
    chaId: string
    hydrator: Pick<PluginChatHydrator, 'handedOutFingerprint'>
    /** True while a reply for this chat id is being generated. */
    isGenerating?: (chatId: string) => boolean
    /** Deep equality for an incoming chat against an in-memory (full) one. */
    equal: (a: unknown, b: unknown) => boolean
}

export interface ChatMergeEntry {
    chatId?: string
    outcome: ChatWriteOutcome
    incoming: PluginChat
}

/**
 * Decides one incoming chat against the stored chat with the same id.
 * Returns the chat object to store (the stored one when nothing may change).
 * `stored` may be mutated (stub fields) — pass the live object.
 */
export function mergePluginChat(incoming: PluginChat, stored: PluginChat | undefined, ctx: ChatMergeContext): { chat: PluginChat; outcome: ChatWriteOutcome } {
    if (!stored) {
        return { chat: incoming, outcome: 'new' }
    }
    const storedIsPlaceholder = isPlaceholderChat(stored)
    if (isPlaceholderChat(incoming)) {
        // A placeholder carries no body: only its stub fields can be meant.
        if (!isUntouchedPlaceholderBody(incoming)) {
            console.warn('[plugin] edits to the body of a chat that was not loaded were ignored; read it with getChatFromIndex first')
        }
        applyStubFields(stored, incoming)
        return { chat: stored, outcome: 'unchanged' }
    }
    if (stored.id && ctx.isGenerating?.(stored.id)) {
        if (!storedIsPlaceholder && ctx.equal(incoming, stored)) return { chat: stored, outcome: 'unchanged' }
        return { chat: stored, outcome: 'deferred' }
    }
    if (storedIsPlaceholder) {
        const handed = stored.id ? ctx.hydrator.handedOutFingerprint(ctx.chaId, stored.id) : undefined
        if (handed !== undefined && handed === chatContentFingerprint(incoming)) {
            applyStubFields(stored, incoming)
            return { chat: stored, outcome: 'unchanged' }
        }
        if (handed === undefined && (!Array.isArray(incoming.message) || incoming.message.length === 0)) {
            console.warn('[plugin] a chat that was not loaded was written back without messages — kept the stored chat (read it with getChatFromIndex first)')
            return { chat: stored, outcome: 'refused' }
        }
        if (!incoming.id && stored.id) incoming.id = stored.id
        delete incoming._placeholder
        return { chat: incoming, outcome: 'changed' }
    }
    if (ctx.equal(incoming, stored)) {
        return { chat: stored, outcome: 'unchanged' }
    }
    if (!incoming.id && stored.id) incoming.id = stored.id
    return { chat: incoming, outcome: 'changed' }
}

/**
 * Merges a plugin's chats array for one character against the stored one.
 * Chats are matched by id; a chat the plugin left out is removed (its
 * intent), a chat without id is kept as given (legacy). Returns the array to
 * store and what happened to each chat.
 */
export function mergePluginChats(incoming: PluginChat[], stored: PluginChat[] | undefined, ctx: ChatMergeContext): { chats: PluginChat[]; entries: ChatMergeEntry[] } {
    const byId = new Map<string, PluginChat>()
    for (const chat of stored ?? []) {
        if (chat?.id && !byId.has(chat.id)) byId.set(chat.id, chat)
    }
    const used = new Set<string>()
    const chats: PluginChat[] = []
    const entries: ChatMergeEntry[] = []
    for (const chat of incoming) {
        if (!chat || typeof chat !== 'object') {
            chats.push(chat)
            continue
        }
        const match = chat.id && !used.has(chat.id) ? byId.get(chat.id) : undefined
        if (chat.id) used.add(chat.id)
        const { chat: out, outcome } = match ? mergePluginChat(chat, match, ctx) : { chat, outcome: 'new' as const }
        chats.push(out)
        entries.push({ chatId: chat.id, outcome, incoming: chat })
    }
    return { chats, entries }
}

// ── Generation guard ────────────────────────────────────────────────────────

function messageKey(message: any): string {
    if (message?.chatId) return `id:${message.chatId}`
    return `v:${message?.role}\u0000${message?.time ?? ''}\u0000${message?.data ?? ''}`
}

/**
 * A plugin wrote a chat while a reply for it was generating; the write is
 * applied after the generation ends. The plugin's copy may predate the user's
 * message, or hold the reply half-streamed. Messages created since the
 * generation started (`sinceMs`, with a little slack for the user's message
 * that started it) are taken from the stored chat: their stored version wins,
 * and those missing from the plugin's copy are appended in stored order.
 * Everything older follows the plugin (edits and deletions are its intent).
 */
export function protectGeneratedMessages(incoming: any[], stored: any[], sinceMs: number, slackMs = 60_000): any[] {
    const fresh = stored.filter((m) => typeof m?.time === 'number' && m.time >= sinceMs - slackMs)
    if (fresh.length === 0) return incoming
    const freshByKey = new Map(fresh.map((m) => [messageKey(m), m]))
    const seen = new Set<string>()
    const out = incoming.map((m) => {
        const key = messageKey(m)
        const live = freshByKey.get(key)
        if (live) {
            seen.add(key)
            return live
        }
        return m
    })
    for (const m of fresh) {
        if (!seen.has(messageKey(m))) out.push(m)
    }
    return out
}
