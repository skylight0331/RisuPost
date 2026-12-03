import { derived, get, writable, type Readable } from "svelte/store"

// Per-chat generation state, keyed by the REAL chat id (chat.id) — not the
// per-request generationId that flows through request args as `chatId` (see
// .agent/notes/generation-state-keying.md §1-bis). Keyed-Map pattern modeled
// on status/requestStatus.ts.
//
// Compatibility layer: the historical global stores `doingChat` /
// `chatProcessStage` live here (re-exported from process/index.svelte for
// existing consumers) and are fed from the map, so with a single active
// generation behavior is unchanged. All lifecycle writes go through the
// helpers below so the stores and the map never diverge.
//
// Non-persistent, memory only: never touches db/localStorage/.bin.

export interface GenState {
    generationId: string
    // 'live' = a send running in this client (feeds the global doingChat
    // compat store). 'background' = a server-side job reattached by
    // jobRecovery: it holds the per-chat send guard but must NOT flip the
    // global doingChat (that would lock every send UI and character switching
    // for up to the job-poll deadline).
    kind: 'live' | 'background'
    abortController?: AbortController
    startedAt: number
}

export const generationStates = writable<Map<string, GenState>>(new Map())

// Compat stores. Kept writable: Suggestion.svelte pulses doingChat true→false
// to retrigger its subscriber (only while nothing is generating, so the pulse
// cannot diverge from the map).
export const doingChat = writable(false)
export const chatProcessStage = writable(0)
// Prompt building stage per chat key (0.8.5: several replies can generate at
// once, so the screen shows the stage of the chat it shows, not the last one
// any send wrote). chatProcessStage above stays as "the last stage written".
export const generationStages = writable<Map<string, number>>(new Map())

export const isAnyGenerating: Readable<boolean> = derived(generationStates, (m) => m.size > 0)

// How many replies may generate at once (live sends and reattached server
// jobs alike). Each holds a connection to the local server, which answers
// over HTTP/1.1 (six connections per origin in a browser), and the rest of the
// app (saves, assets, plugins) needs some of those too.
export const MAX_CONCURRENT_GENERATIONS = 3

/**
 * Sends the screen is preparing (input trigger, commands) before their
 * generation starts. They take a slot already (so two chats pressing Send at
 * once cannot both pass the cap and one be refused after its message went
 * in), show as working in their chat, and Stop cancels them while they wait
 * for their turn at the send lock.
 */
export const preparingGenerations = writable<Map<string, { startedAt: number, controller: AbortController, id: string }>>(new Map())

let preparingSeq = 0

/** null: this chat is already preparing a send. */
export function beginPreparing(chatKey: string): AbortController | null {
    if (get(preparingGenerations).has(chatKey)) return null
    const controller = new AbortController()
    const id = `prepare-${Date.now()}-${++preparingSeq}`
    preparingGenerations.update((m) => {
        const next = new Map(m)
        next.set(chatKey, { startedAt: Date.now(), controller, id })
        return next
    })
    return controller
}

/**
 * The id the preparing work runs under (tag its lane with it, generationPin
 * tagLaneGeneration): stopPreparing force-releases that lane by it.
 */
export function preparingIdOf(chatKey: string, controller: AbortController): string | undefined {
    const entry = get(preparingGenerations).get(chatKey)
    return entry?.controller === controller ? entry.id : undefined
}

/**
 * Stop for a send still being prepared (stopGeneration for one that started).
 * Aborting stops it while it waits for its turn; when its preparing work
 * (input trigger, editinput plugin, command) holds the send lock and does not
 * return, its lane is force-released after graceMs and its slot freed, so
 * the other chats do not wait for it forever.
 */
export function stopPreparing(chatKey: string, opts: { graceMs?: number, onForceReleased?: (chatKey: string) => void } = {}): void {
    const entry = get(preparingGenerations).get(chatKey)
    if (!entry) return
    entry.controller.abort()
    setTimeout(() => {
        if (get(preparingGenerations).get(chatKey) !== entry) return
        endPreparing(chatKey, entry.controller)
        try { forceReleaseListener?.(chatKey, entry.id) } catch (e) { console.error('[generation] lock release failed', e) }
        opts.onForceReleased?.(chatKey)
    }, opts.graceMs ?? STOP_GRACE_MS)
}

export function endPreparing(chatKey: string, controller: AbortController): void {
    preparingGenerations.update((m) => {
        if (m.get(chatKey)?.controller !== controller) return m
        const next = new Map(m)
        next.delete(chatKey)
        return next
    })
}

/** Whether a new send for `chatKey` fits beside the replies already generating (or being prepared). */
export function generationSlotAvailable(
    chatKey: string,
    states: Map<string, GenState> = get(generationStates),
    preparing: Map<string, unknown> = get(preparingGenerations),
): boolean {
    const others = new Set<string>()
    for (const key of states.keys()) if (key !== chatKey) others.add(key)
    for (const key of preparing.keys()) if (key !== chatKey) others.add(key)
    return others.size < MAX_CONCURRENT_GENERATIONS
}

/** Whether any reply other than the one of `chatKey` generates in this client (live). */
export function otherLiveGeneration(chatKey: string, states: Map<string, GenState> = get(generationStates)): [string, GenState] | null {
    for (const [key, entry] of states) {
        if (key !== chatKey && entry.kind === 'live') return [key, entry]
    }
    return null
}

/** The stage of the chat with this key (0 when it is not building a prompt). */
export function generationStageOf(chatKey: string, stages: Map<string, number> = get(generationStages)): number {
    return stages.get(chatKey) ?? 0
}

// Which chat each generation id writes to, for the request log's per-chat
// cost attribution: a log can be recorded after its send let go of "the
// current chat" (a streamed reply, several replies at once). Bounded; only
// recent generations matter.
const generationRefs = new Map<string, { chaId?: string, chatId?: string }>()
const GENERATION_REF_LIMIT = 64

export function rememberGenerationRef(generationId: string, ref: { chaId?: string, chatId?: string }): void {
    if (!generationId) return
    generationRefs.delete(generationId)
    generationRefs.set(generationId, { chaId: ref.chaId, chatId: ref.chatId })
    while (generationRefs.size > GENERATION_REF_LIMIT) {
        const oldest = generationRefs.keys().next().value
        if (oldest === undefined) break
        generationRefs.delete(oldest)
    }
}

export function generationRefOf(generationId: string | undefined | null): { chaId?: string, chatId?: string } | undefined {
    return generationId ? generationRefs.get(generationId) : undefined
}

// Abort controllers registered by the UI before sendChat creates the map entry
// (the screen creates the controller, then sendChat registers the generation).
// Entries are copied — not moved — into the generation and survive the
// end/restart churn of auto-continue/resend (those endGeneration calls pass
// keepPendingAbort) so the Stop button can still reach the controller
// mid-send. A terminal endGeneration deletes the entry so a later unrelated
// generation cannot adopt a stale controller. Overwritten by the next
// registerAbort for the chat.
const pendingAborts = new Map<string, AbortController>()

// Legacy chats can lack chat.id; those share one fallback key so the guard and
// cleanup still pair up (same single-generation behavior as before).
export function chatGenKey(chatId: string | undefined): string {
    return chatId ?? 'nochat'
}

// Global compat store = "any LIVE generation running". Background entries hold
// only the per-chat guard. Exported so the Suggestion.svelte pulse can
// re-converge the store with the map after its true→false toggle.
export function syncDoingChat(): void {
    let anyLive = false
    for (const entry of get(generationStates).values()) {
        if (entry.kind === 'live') {
            anyLive = true
            break
        }
    }
    doingChat.set(anyLive)
}

// Counts BOTH kinds: a chat with a background job must still block a new send.
export function isChatGenerating(chatKey: string): boolean {
    return get(generationStates).has(chatKey)
}

/** Whether the chat with this id has a reply generating (live or background). */
export function isChatIdGenerating(chatId: string | undefined | null): boolean {
    return !!chatId && get(generationStates).has(chatId)
}

/**
 * Whether any chat of this character has a reply generating. Deleting or
 * deactivating such a character (or chat) is refused until it ends: the
 * reply would be dropped (0.7.2: the user can now reach those screens while
 * a reply generates).
 */
export function isCharacterGenerating(char: { chats?: ({ id?: string } | null | undefined)[] } | null | undefined): boolean {
    const states = get(generationStates)
    if (states.size === 0 || !char?.chats) return false
    return char.chats.some((c) => !!c?.id && states.has(c.id))
}

export function startGeneration(chatKey: string, generationId: string, kind: 'live' | 'background' = 'live'): void {
    const abortController = pendingAborts.get(chatKey)
    generationStates.update((m) => {
        const next = new Map(m)
        next.set(chatKey, { generationId, kind, abortController, startedAt: Date.now() })
        return next
    })
    syncDoingChat()
}

// Per chat key (generationStages), plus the global compat store (last writer
// wins, as before).
export function setGenerationStage(chatKey: string, stage: number): void {
    generationStages.update((m) => {
        if (m.get(chatKey) === stage) return m
        const next = new Map(m)
        next.set(chatKey, stage)
        return next
    })
    chatProcessStage.set(stage)
}

function clearGenerationStage(chatKey: string): void {
    generationStages.update((m) => {
        if (!m.has(chatKey)) return m
        const next = new Map(m)
        next.delete(chatKey)
        return next
    })
}

// keepPendingAbort: the auto-continue/resend restart paths end and immediately
// restart the generation under the same key mid-send; they keep the pending
// controller so the restarted entry re-adopts it. Terminal ends (the default)
// drop it so it cannot be adopted by a later unrelated generation.
//
// generationId / controller scope the end to its owner: a send that was
// force-released (stopGeneration) and wakes up later must not tear down the
// entry of a NEWER generation that took the same chat key meanwhile. Returns
// false when the entry belongs to someone else (nothing was touched).
export function endGeneration(chatKey: string, opts?: { keepPendingAbort?: boolean, generationId?: string, controller?: AbortController }): boolean {
    const entry = get(generationStates).get(chatKey)
    if (entry && opts?.generationId && entry.generationId !== opts.generationId) return false
    if (entry && opts?.controller && entry.abortController && entry.abortController !== opts.controller) return false
    if (!entry && opts?.controller && pendingAborts.has(chatKey) && pendingAborts.get(chatKey) !== opts.controller) return false
    if (!opts?.keepPendingAbort) {
        pendingAborts.delete(chatKey)
    }
    rebaseListeners.delete(chatKey)
    generationStates.update((m) => {
        if (!m.has(chatKey)) return m
        const next = new Map(m)
        next.delete(chatKey)
        return next
    })
    // A follow-up (auto-continue, resend) restarts under the same key and
    // sets its own stage; a terminal end leaves nothing to show.
    if (!opts?.keepPendingAbort) clearGenerationStage(chatKey)
    syncDoingChat()
    return true
}

// generationPin releases the force-released send's hold on the send lock
// (registered there: this module stays free of imports).
let forceReleaseListener: ((chatKey: string, generationId?: string) => void) | null = null
export function setForceReleaseListener(fn: ((chatKey: string, generationId?: string) => void) | null): void {
    forceReleaseListener = fn
}

export const STOP_GRACE_MS = 8000

// Stop that cannot be ignored. abortGeneration only signals the controller; a
// pipeline stuck in an await that ignores the signal (a stalled plugin stream,
// a half-open connection) never reaches its endGeneration, and the global send
// lock then held until a reload (#85). If the SAME live generation is still
// registered after graceMs, drop its entry so sending works again. The stale
// pipeline, if it ever wakes, sees its aborted signal and skips its writes;
// its own endGeneration is owner-scoped and cannot touch a newer entry.
// Background entries are left alone: their job poll loop owns the release.
// No inactivity timer on purpose: a long thinking response can stay silent
// for minutes, so only an explicit Stop escalates.
export function stopGeneration(chatKey: string, opts: { graceMs?: number, onForceReleased?: (chatKey: string) => void } = {}): void {
    const target = get(generationStates).get(chatKey)
    abortGeneration(chatKey)
    if (!target || target.kind !== 'live') return
    setTimeout(() => {
        const current = get(generationStates).get(chatKey)
        if (!current || current.generationId !== target.generationId) return
        if (endGeneration(chatKey, { generationId: target.generationId })) {
            // The stuck send may hold the send lock (generationPin): other
            // chats would wait for it forever.
            try { forceReleaseListener?.(chatKey, target.generationId) } catch (e) { console.error('[generation] lock release failed', e) }
            opts.onForceReleased?.(chatKey)
        }
    }, opts.graceMs ?? STOP_GRACE_MS)
}

// Blanket reset — replaces the old external `doingChat.set(false)` cleanup
// writes (multisend / hotkey preview / DevTool / plugin apiV3) so the map and
// the compat store clear together. Does not abort: neither did the old writes.
// Background entries (reattached server-side jobs) survive: these cleanup
// writes concern the live send pipeline and must not orphan a running job's
// guard (its poll loop still needs to release it).
export function endAllGenerations(): void {
    generationStates.update((m) => {
        const next = new Map<string, GenState>()
        for (const [key, entry] of m) {
            if (entry.kind === 'background') next.set(key, entry)
        }
        return next
    })
    const survivors = get(generationStates)
    for (const key of [...pendingAborts.keys()]) {
        if (!survivors.has(key)) pendingAborts.delete(key)
    }
    for (const key of [...rebaseListeners.keys()]) {
        if (!survivors.has(key)) rebaseListeners.delete(key)
    }
    generationStages.update((m) => {
        const next = new Map<string, number>()
        for (const [key, stage] of m) {
            if (survivors.has(key)) next.set(key, stage)
        }
        return next
    })
    syncDoingChat()
}

// A save conflict can replace the whole database (rebase on another device's
// revision) while a send is streaming into it. The send pipeline addresses
// its target by numeric character/chat index captured at start, so it must
// re-resolve those against the new database or it would write into whatever
// now sits at the old index. Listeners live as long as the generation entry.
const rebaseListeners = new Map<string, () => void>()

export function onDatabaseRebased(chatKey: string, listener: () => void): void {
    rebaseListeners.set(chatKey, listener)
}

export function notifyDatabaseRebased(): void {
    for (const listener of [...rebaseListeners.values()]) {
        try { listener() } catch (e) { console.error('[Save] rebase listener failed', e) }
    }
}

// Called by the UI right before sendChat, while the map entry does not exist
// yet; startGeneration adopts the pending controller into the entry.
export function registerAbort(chatKey: string, controller: AbortController): void {
    const entry = get(generationStates).get(chatKey)
    if (entry) {
        generationStates.update((m) => {
            const cur = m.get(chatKey)
            if (!cur) return m
            const next = new Map(m)
            next.set(chatKey, { ...cur, abortController: controller })
            return next
        })
    } else {
        pendingAborts.set(chatKey, controller)
    }
}

// Abort THIS chat's generation (registered or still pending). Returns whether
// a not-yet-aborted controller was actually aborted — false when nothing was
// wired (or everything reachable had already been aborted).
export function abortGeneration(chatKey: string): boolean {
    const entry = get(generationStates).get(chatKey)
    const pending = pendingAborts.get(chatKey)
    let aborted = false
    for (const controller of new Set([entry?.abortController, pending])) {
        if (controller && !controller.signal.aborted) {
            controller.abort()
            aborted = true
        }
    }
    return aborted
}

/**
 * Whether `error` is only what a Stop left behind: an AbortError (a fetch
 * whose signal was aborted rejects with the signal's reason, "signal is
 * aborted without reason", whose stack is the Stop button's), raised after
 * the send's own `signal` was aborted. Such an error is the stop itself, not
 * a failure: it must not open an error dialog. Without `signal` only the
 * error's name counts.
 */
export function isStoppedError(error: unknown, signal?: AbortSignal | null): boolean {
    if (signal && !signal.aborted) return false
    if (signal && error !== undefined && error === signal.reason) return true
    return (error as { name?: unknown } | null)?.name === 'AbortError'
}

// ─── Plugin code the app is awaiting (0.6.0) ────────────────────────────────
// A plugin write to a generating chat (setChatToIndex) waits for the reply to
// end (pluginChatAccess.applyChatAfterGeneration). If that write is made from
// plugin code the send pipeline itself is awaiting (a beforeRequest /
// afterRequest replacer, a script handler, a chat output listener), waiting
// would be a cycle: the reply cannot end before the hook returns. The
// pipeline marks those calls so such a write applies (or queues) without
// waiting.
//
// 0.8.5: several sends can run at once, so the count is kept per send: a
// hook runs while its send holds the send lock (generationPin), and the
// provider below names that send's chat key. Hooks outside any send (an aux
// request from the screen) count apart, as before.
const awaitedHooksByChat = new Map<string, number>()
let unscopedAwaitedHooks = 0
let hookScopeProvider: (() => string | null) | null = null

/** generationPin: the chat key of the send holding the send lock, if any. */
export function setPluginHookScopeProvider(fn: (() => string | null) | null): void {
    hookScopeProvider = fn
}

function currentHookScope(): string | null {
    try { return hookScopeProvider?.() ?? null } catch { return null }
}

/** The chat key of the send whose code runs right now (it holds the send lock), if any. */
export function currentGenerationScope(): string | null {
    return currentHookScope()
}
// The reply is being streamed into its message by position: a write that
// moves messages must not land now.
const streamingReplies = new Set<string>()

// Provider calls among them (0.6.3), with the generation each one serves (or
// undefined for a request that is not a chat reply). The reply card reads the
// model response a provider fetches meanwhile, and only when exactly one
// provider call is awaited can that response be tied to its reply.
const awaitedProviders = new Map<symbol, string | undefined>()

// The send each awaited hook runs for (generationPin: the lane holding the
// lock when the hook started; null outside any send).
let hookOwnerProvider: (() => unknown) | null = null
const awaitedHookOwners = new Map<symbol, unknown>()

/** generationPin: the lane of the send holding the send lock, if any. */
export function setPluginHookOwnerProvider(fn: (() => unknown) | null): void {
    hookOwnerProvider = fn
}

/** The sends (lanes) whose awaited plugin hooks are running now (null: outside any send). */
export function awaitedPluginHookOwners(): unknown[] {
    return [...awaitedHookOwners.values()]
}

export async function runAwaitedPluginHook<T>(fn: () => T | Promise<T>, provider?: { generationId?: string }): Promise<T> {
    const scope = currentHookScope()
    if (scope !== null) awaitedHooksByChat.set(scope, (awaitedHooksByChat.get(scope) ?? 0) + 1)
    else unscopedAwaitedHooks++
    const token = provider ? Symbol('provider') : undefined
    if (token) awaitedProviders.set(token, provider?.generationId)
    const hookToken = Symbol('hook')
    let owner: unknown = null
    try { owner = hookOwnerProvider?.() ?? null } catch { owner = null }
    awaitedHookOwners.set(hookToken, owner)
    try {
        return await fn()
    } finally {
        awaitedHookOwners.delete(hookToken)
        if (scope !== null) {
            const left = (awaitedHooksByChat.get(scope) ?? 1) - 1
            if (left > 0) awaitedHooksByChat.set(scope, left)
            else awaitedHooksByChat.delete(scope)
        }
        else unscopedAwaitedHooks--
        if (token) awaitedProviders.delete(token)
    }
}

/**
 * Whether plugin code the app awaits is running. With `chatKey`: code the
 * send of that chat awaits (or code outside any send, as before). Without:
 * code awaited by the send holding the send lock, or by anything when no
 * send holds it.
 */
export function isInAwaitedPluginHook(chatKey?: string): boolean {
    if (unscopedAwaitedHooks > 0) return true
    if (chatKey !== undefined) return (awaitedHooksByChat.get(chatKey) ?? 0) > 0
    const scope = currentHookScope()
    if (scope !== null) return (awaitedHooksByChat.get(scope) ?? 0) > 0
    return awaitedHooksByChat.size > 0
}

/** Generations whose plugin provider call the app is awaiting now. */
export function awaitedProviderGenerations(): (string | undefined)[] {
    return [...awaitedProviders.values()]
}

export function setReplyStreaming(chatKey: string, streaming: boolean): void {
    if (streaming) streamingReplies.add(chatKey)
    else streamingReplies.delete(chatKey)
}

export function isReplyStreaming(chatKey: string): boolean {
    return streamingReplies.has(chatKey)
}

/**
 * Settles with the promise, or rejects with an AbortError as soon as the
 * signal aborts, whichever comes first. For plugin code that may ignore the
 * signal: Stop must not wait for it.
 */
export function raceAbort<T>(promise: T | Promise<T>, signal?: AbortSignal | null): Promise<T> {
    const p = Promise.resolve(promise)
    if (!signal) return p
    if (signal.aborted) {
        p.catch(() => {})
        return Promise.reject(abortError())
    }
    return new Promise<T>((resolve, reject) => {
        const onAbort = () => {
            p.catch(() => {})
            reject(abortError())
        }
        signal.addEventListener('abort', onAbort, { once: true })
        p.then(
            (v) => { signal.removeEventListener('abort', onAbort); resolve(v) },
            (e) => { signal.removeEventListener('abort', onAbort); reject(e) },
        )
    })
}

/**
 * Like raceAbort, but after the signal aborts the promise still gets
 * graceMs to settle: Stop keeps post-processing the partial reply (output
 * scripts) when that is quick, and a handler that never returns cannot hold
 * the stopped send.
 */
export function raceAbortAfterGrace<T>(promise: Promise<T>, signal: AbortSignal | null | undefined, graceMs: number): Promise<T> {
    if (!signal) return promise
    return new Promise<T>((resolve, reject) => {
        let timer: ReturnType<typeof setTimeout> | undefined
        const arm = () => {
            timer = setTimeout(() => {
                promise.catch(() => {})
                reject(abortError())
            }, graceMs)
        }
        const done = () => {
            clearTimeout(timer)
            signal.removeEventListener('abort', arm)
        }
        if (signal.aborted) arm()
        else signal.addEventListener('abort', arm, { once: true })
        promise.then((v) => { done(); resolve(v) }, (e) => { done(); reject(e) })
    })
}

function abortError(): Error {
    try { return new DOMException('The generation was stopped', 'AbortError') } catch { /* older engines */ }
    const e = new Error('The generation was stopped')
    e.name = 'AbortError'
    return e
}
