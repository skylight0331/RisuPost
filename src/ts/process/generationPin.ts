import { get } from "svelte/store"
import { DBState, selectedCharID } from "../stores.svelte"
import { awaitedPluginHookOwners, chatGenKey, generationStates, isInAwaitedPluginHook, setForceReleaseListener, setPluginHookOwnerProvider, setPluginHookScopeProvider } from "./generationState"

// Which chat "the current chat" means while a reply is being generated (0.7.2).
//
// The send pipeline (sendChat and everything it calls: triggers, Lua API,
// lorebook, modules, memory, the request builder, chat variables, the parser)
// was written for a screen that cannot move while it runs, and reads "the
// current character / chat" (getCurrentCharacter, getCurrentChat,
// selectedCharID + chatPage) again and again. Since the user may now go home,
// open another character or another chat mid-reply, those reads resolve to
// the chat the send started in for as long as it runs: sendChat pins its
// target here and releases it when it ends.
//
// Screen code that must act on what is shown (the chat list, lorebook editor,
// toggles, persona/prompt binding...) reads the screen selection instead
// (getShownCharacter / getShownChat in storage/database.svelte.ts).
//
// ─── Several sends at once (0.8.5) ──────────────────────────────────────────
// "Current" can still mean only one chat at a time, so the sends take turns:
// each chat has a lane (its pins), and one lane at a time holds the send lock
// (FIFO). Whatever reads "the current chat" while a lane holds the lock reads
// that lane's chat. A send holds the lock for everything it does except
// waiting on the network: the model request's fetch (yieldLane) and reading
// the streamed reply. Each piece of the stream that runs scripts takes the
// lock again for that moment (inLane). So the code that reads "current" only
// ever runs while its own send holds the lock, and two sends can still wait
// on their models at the same time.
//
// Pins nest (auto-continue / resend re-enter sendChat): within a lane the
// newest pin wins and each release removes only its own pin.

export interface GenerationPinRef {
    chaId?: string
    chatId?: string
}

interface Pin extends GenerationPinRef {
    token: symbol
    /** Position when pinned; kept for legacy characters/chats without ids. */
    charIndex: number
    chatIndex: number
    /** Prompt toggle values (globalChatVariables toggle_*) when the send started. */
    toggles?: Record<string, string>
    /** 0.9.4: the main model this send picked from the rotation list (setSendMainModel). */
    mainModel?: string
    /** 0.9.4: aux requests (mode !== 'model') this send runs right now (enterAuxRequest). */
    aux?: { model?: string }[]
    /** Creation order: without a lock holder the newest pin wins (as before 0.8.5). */
    seq: number
}

export interface Lane {
    key: string
    /** generationState key of the lane's chat (chatGenKey). */
    genKey: string
    pins: Pin[]
    /** Holds of this lane that currently count toward owning the lock. */
    activeHolds: number
    /** Force-released after Stop (generationState.stopGeneration): never locks again. */
    dead: boolean
    /** Generation ids of the sends that ran in this lane: Stop's force
     *  release finds the lane by its generation, not by the chat key (old
     *  chats without an id all share one key). */
    generations: Set<string>
    /** Scripts started while this lane held the lock and still running. */
    scriptRuns: number
    /** When Stop force-released it (see deadLanes). */
    deadSince?: number
}

/**
 * One claim on a lane's turn at the send lock: runPinned and inLane make
 * one for the code they run. A send passes its own to yieldLane to let the
 * lock go while it waits on the network.
 */
export interface LaneHold {
    readonly lane: Lane
    active: boolean
    /** The send this one continues (auto-continue / resend awaits it): yields together. */
    readonly parent?: LaneHold
}

/** Thrown where a send would continue after Stop force-released its lane, or was stopped while it waited for its turn. */
export class LaneReleasedError extends Error {
    constructor() {
        super('The generation was stopped')
        this.name = 'AbortError'
    }
}

interface Waiter {
    lane: Lane
    holds: LaneHold[]
    /** inLane: work of a send already running (needs its pin to be there). */
    ofSend: boolean
    /** runPinned's first wait for the lock (a send or the screen's input
     *  step waiting behind another chat), not work of a send already running. */
    first: boolean
    since: number
    resolve: () => void
    reject: (e: unknown) => void
}

const lanes = new Map<string, Lane>()
// Force-released lanes whose send has not returned yet. Their pins stay, so
// that send's own code (still finishing an await Stop could not cut short)
// keeps resolving to its own chat while nothing else runs, as before 0.8.5;
// with another send running they are not used (see activePin), and the
// send checks before it writes (sendChatPinned: owned / withSendScope).
// Only for a while (DEAD_PIN_TTL_MS), or until that send returns (its pins
// go): a send that never returns must not keep "current" on its chat for
// good. Writes through "current" while it resolves to a dead pin are refused
// (currentIsReleased): only the released send's own late code reads there.
const deadLanes = new Set<Lane>()
export const DEAD_PIN_TTL_MS = 60_000

function deadPinUsable(lane: Lane): boolean {
    return lane.pins.length > 0 && Date.now() - (lane.deadSince ?? 0) < DEAD_PIN_TTL_MS
}
let holder: Lane | null = null
const waiting: Waiter[] = []
let pinSeq = 0
// Scripts (Lua / Python) running now. Their engines are shared per mode and
// guarded by a mutex: letting the send lock go while its script waits (a
// /send from a script) could leave another send holding the lock while it
// waits for that same mutex. A lane does not yield while a script it started
// runs (Lane.scriptRuns). Scripts started with no send holding the lock (the
// screen: display scripts, buttons) are counted apart.
let unscopedScriptRuns = 0
// The hold of the yieldLane call whose `fn` is starting right now
// (synchronously): the transport reads it to run plugin body interceptors in
// the send's turn (globalApi fetchNative).
let yieldingHold: LaneHold | null = null

// Synchronous scopes that read another character/chat than the pin (the
// parser rendering a character that is not generating, or anything drawn for
// the screen). Only ever pushed and popped around synchronous code, so it
// cannot leak across awaits. chatIndex undefined: that character's open chat.
interface SyncScope {
    charIndex: number
    chatIndex?: number
    /** withSendScope: a send's own chat, read with that send's toggles. */
    send?: boolean
    toggles?: Record<string, string>
    mainModel?: string
}
const syncScopes: SyncScope[] = []

function laneKeyOf(ref: GenerationPinRef, at: { chatIndex: number }): string {
    return ref.chatId ? `chat:${ref.chatId}` : `legacy:${ref.chaId ?? ''}:${at.chatIndex}`
}

function laneFor(ref: GenerationPinRef, at: { chatIndex: number }): Lane {
    const key = laneKeyOf(ref, at)
    let lane = lanes.get(key)
    if (!lane) {
        lane = { key, genKey: chatGenKey(ref.chatId), pins: [], activeHolds: 0, dead: false, generations: new Set(), scriptRuns: 0 }
        lanes.set(key, lane)
    }
    return lane
}

function dropLaneIfIdle(lane: Lane): void {
    if (lane.dead) {
        if (lane.pins.length === 0) deadLanes.delete(lane)
        return
    }
    if (lane.pins.length > 0 || lane.activeHolds > 0) return
    if (waiting.some((w) => w.lane === lane)) return
    if (lanes.get(lane.key) === lane) lanes.delete(lane.key)
}

function activate(holds: LaneHold[]): void {
    for (const h of holds) {
        if (h.active) continue
        h.active = true
        h.lane.activeHolds++
    }
}

function deactivate(holds: LaneHold[]): void {
    for (const h of holds) {
        if (!h.active) continue
        h.active = false
        h.lane.activeHolds = Math.max(0, h.lane.activeHolds - 1)
    }
}

function grant(): void {
    while (holder === null && waiting.length > 0) {
        const first = waiting.shift()!
        if (first.lane.dead) {
            first.reject(new LaneReleasedError())
            continue
        }
        holder = first.lane
        activate(first.holds)
        first.resolve()
        // Everything else queued for the same chat goes too: same pin.
        for (let i = 0; i < waiting.length;) {
            if (waiting[i].lane === holder) {
                const w = waiting.splice(i, 1)[0]
                activate(w.holds)
                w.resolve()
            }
            else i++
        }
    }
}

/**
 * null: acquired right away (no await, so nothing runs in between).
 * `signal`: Stop while waiting takes the wait out of the queue (rejects with
 * LaneReleasedError), so stopped work never runs later.
 */
function acquire(holds: LaneHold[], signal?: AbortSignal | null, ofSend = false, first = false): Promise<void> | null {
    const lane = holds[0].lane
    if (lane.dead || signal?.aborted) return Promise.reject(new LaneReleasedError())
    if (holder === null && waiting.length > 0) grant()
    if (holder === lane || holder === null) {
        holder = lane
        activate(holds)
        return null
    }
    return new Promise<void>((resolve, reject) => {
        let onAbort: (() => void) | null = null
        const done = () => { if (onAbort) signal?.removeEventListener('abort', onAbort) }
        const entry: Waiter = {
            lane, holds, ofSend, first, since: Date.now(),
            resolve: () => { done(); resolve() },
            reject: (e) => { done(); reject(e) },
        }
        if (signal) {
            onAbort = () => {
                const i = waiting.indexOf(entry)
                if (i === -1) return
                waiting.splice(i, 1)
                entry.reject(new LaneReleasedError())
                dropLaneIfIdle(lane)
            }
            signal.addEventListener('abort', onAbort, { once: true })
        }
        waiting.push(entry)
    })
}

function release(holds: LaneHold[]): void {
    if (holds.length === 0) return
    deactivate(holds)
    const lane = holds[0].lane
    if (holder === lane && lane.activeHolds === 0) {
        holder = null
        grant()
    }
}

function pushPin(lane: Lane, ref: GenerationPinRef, at: { charIndex: number, chatIndex: number }, toggles?: Record<string, string>): Pin {
    const pin: Pin = {
        ...ref,
        token: Symbol('generation-pin'),
        charIndex: at.charIndex,
        chatIndex: at.chatIndex,
        // A follow-up send (auto-continue, resend) keeps the toggles of the send it continues.
        toggles: toggles ?? lane.pins[lane.pins.length - 1]?.toggles,
        seq: ++pinSeq,
    }
    lane.pins.push(pin)
    return pin
}

function removePin(lane: Lane, token: symbol): void {
    const i = lane.pins.findIndex((p) => p.token === token)
    if (i !== -1) lane.pins.splice(i, 1)
}

/**
 * Runs `fn` as a send (or other work) for this chat: waits for the chat's
 * turn at the send lock, pins the chat, runs, then unpins and lets the lock
 * go. Re-entrant for the chat holding the lock (a follow-up send). `parent`:
 * the hold of the send this one continues and that awaits it (auto-continue,
 * resend), so a network wait of the follow-up lets the whole send yield.
 * `signal`: Stop while waiting for the turn rejects with LaneReleasedError.
 */
export async function runPinned<T>(
    ref: GenerationPinRef,
    at: { charIndex: number, chatIndex: number },
    toggles: Record<string, string> | undefined,
    fn: (hold: LaneHold) => T | Promise<T>,
    parent?: LaneHold | null,
    signal?: AbortSignal | null,
): Promise<T> {
    const lane = laneFor(ref, at)
    const hold: LaneHold = { lane, active: false, parent: parent && parent.lane === lane ? parent : undefined }
    const wait = acquire([hold], signal, false, true)
    if (wait) {
        try { await wait }
        catch (e) { dropLaneIfIdle(lane); throw e }
    }
    const pin = pushPin(lane, ref, at, toggles)
    try {
        return await fn(hold)
    }
    finally {
        removePin(lane, pin.token)
        release([hold])
        // The send is over: work of it still waiting for its turn (a stream
        // flush Stop gave up on) must never run, "current" is no longer its chat.
        if (lane.pins.length === 0) {
            for (let i = 0; i < waiting.length;) {
                if (waiting[i].lane === lane && waiting[i].ofSend) waiting.splice(i, 1)[0].reject(new LaneReleasedError())
                else i++
            }
        }
        dropLaneIfIdle(lane)
    }
}

/** Marks the lane of this chat as running this generation (see Lane.generations). */
export function tagLaneGeneration(ref: GenerationPinRef, at: { chatIndex: number }, generationId: string): void {
    laneFor(ref, at).generations.add(generationId)
}

/**
 * Runs `fn` with the lane's chat as "current", waiting for its turn at the
 * send lock: a send's own work while it is not holding the lock (a piece of
 * its streamed reply, a tool its model called from the stream). No lane:
 * runs `fn` as is. Throws LaneReleasedError instead of running `fn` when the
 * send is over (no pin left: "current" would be another chat), was
 * force-released, or `signal` aborts while it waits.
 */
export async function inLane<T>(lane: Lane | LaneHold | null | undefined, fn: () => T | Promise<T>, signal?: AbortSignal | null): Promise<T> {
    const l = lane ? ('lane' in lane ? lane.lane : lane) : null
    if (!l) return await fn()
    if (l.pins.length === 0) throw new LaneReleasedError()
    const hold: LaneHold = { lane: l, active: false }
    const wait = acquire([hold], signal, true)
    if (wait) await wait
    try {
        // The send may have ended while this waited.
        if (l.pins.length === 0 || l.dead) throw new LaneReleasedError()
        return await fn()
    }
    finally {
        release([hold])
        dropLaneIfIdle(l)
    }
}

/**
 * Lets the send lock go while the send waits on `fn` (network), then waits
 * for its turn again before returning. The synchronous start of `fn` still
 * runs with the lock (a request log scope reads the chat there). Runs `fn`
 * without yielding when `hold` does not own the lock right now, or while a
 * script this lane started runs (see Lane.scriptRuns). Throws
 * LaneReleasedError when Stop force-released the lane meanwhile.
 */
export async function yieldLane<T>(hold: LaneHold | null | undefined, fn: () => T | Promise<T>): Promise<T> {
    // A force-released send starts nothing more (it would run as another chat).
    if (hold?.lane.dead) throw new LaneReleasedError()
    if (!hold || !hold.active || holder !== hold.lane || hold.lane.scriptRuns > 0) {
        return await fn()
    }
    const chain: LaneHold[] = []
    for (let h: LaneHold | undefined = hold; h; h = h.parent) {
        if (h.active && h.lane === hold.lane) chain.push(h)
    }
    let pending: Promise<T>
    const outer = yieldingHold
    yieldingHold = hold
    try { pending = Promise.resolve(fn()) }
    catch (e) { pending = Promise.reject(e) }
    finally { yieldingHold = outer }
    release(chain)
    try {
        return await pending
    }
    finally {
        const wait = acquire(chain)
        if (wait) await wait
    }
}

/** The hold of the yieldLane call whose work is starting right now (read synchronously at the start of a transport call). */
export function currentYieldingHold(): LaneHold | null {
    return yieldingHold
}

/** Whether the send of this chat holds the send lock now. */
export function isLaneHolding(ref: GenerationPinRef, at: { chatIndex: number }): boolean {
    return holder !== null && !holder.dead && holder.key === laneKeyOf(ref, at)
}

/**
 * Whether a send for this chat, started now, would wait for the send lock on
 * the very code that called it: another chat's send holds the lock and is
 * awaiting a script (the script engines are shared: the one starting this
 * send may be the one it waits for) or a plugin hook. Waiting would never
 * end, so such a send is refused (as every second send was before 0.8.5).
 */
export function lockHeldByAwaitingSend(ref: GenerationPinRef, at: { chatIndex: number }): boolean {
    if (!holder || holder.dead || holder.key === laneKeyOf(ref, at)) return false
    return holder.scriptRuns > 0 || unscopedScriptRuns > 0 || isInAwaitedPluginHook(holder.genKey)
}

/** Whether this chat still has a send (or other pinned work) running. */
export function isLanePinned(ref: GenerationPinRef, at: { chatIndex: number }): boolean {
    return (lanes.get(laneKeyOf(ref, at))?.pins.length ?? 0) > 0
}

/**
 * A send (or the screen's input step) of this chat (generationState key)
 * waiting to start because another chat's work holds the send lock: since
 * when, which chat holds it, and `wait`, the identity of this wait (the same
 * object for as long as it waits). Work of a send already running waiting
 * for its turn (a piece of its stream, its return from the network) does not
 * count: that send runs. null: not waiting.
 */
export function laneWaitOf(genKey: string): { since: number, holderGenKey: string | null, wait: object } | null {
    const w = waiting.find((x) => x.first && x.lane.genKey === genKey)
    if (!w) return null
    return { since: w.since, holderGenKey: holder && !holder.dead ? holder.genKey : null, wait: w }
}

/** Whether the wait laneWaitOf returned is still waiting. */
export function isStillWaiting(wait: object): boolean {
    return waiting.includes(wait as Waiter)
}

/**
 * Returns a token for exitScriptRun: the lane the script counts for (null:
 * none). `owner`: the send the script runs for, when the caller names it;
 * otherwise the lane holding the lock now.
 */
export function enterScriptRun(owner?: Lane | null): Lane | null {
    const lane = owner !== undefined ? (owner && !owner.dead ? owner : null) : (holder && !holder.dead ? holder : null)
    if (lane) lane.scriptRuns++
    else unscopedScriptRuns++
    return lane
}

export function exitScriptRun(token: Lane | null): void {
    if (token) token.scriptRuns = Math.max(0, token.scriptRuns - 1)
    else unscopedScriptRuns = Math.max(0, unscopedScriptRuns - 1)
}

// Stop that could not stop the send (generationState.stopGeneration): its
// lane must not keep the lock, or every other chat would wait for it. Found
// by the generation (old chats without ids share one chat key).
function forceReleaseLanes(genKey: string, generationId?: string): void {
    for (const lane of [...lanes.values()]) {
        if (generationId ? !lane.generations.has(generationId) : lane.genKey !== genKey) continue
        lane.dead = true
        lane.deadSince = Date.now()
        lanes.delete(lane.key)
        if (lane.pins.length > 0) deadLanes.add(lane)
        lane.activeHolds = 0
        for (let i = 0; i < waiting.length;) {
            if (waiting[i].lane === lane) waiting.splice(i, 1)[0].reject(new LaneReleasedError())
            else i++
        }
        if (holder === lane) holder = null
    }
    grant()
}

setForceReleaseListener(forceReleaseLanes)
setPluginHookScopeProvider(() => (holder && !holder.dead ? holder.genKey : null))
setPluginHookOwnerProvider(() => (holder && !holder.dead ? holder : null))

/**
 * Whether a plugin write API called now (setChar / setCharacter,
 * setChatToIndex) must be refused: it is called from plugin code an app hook
 * awaits, no live send that holds the lock awaits a hook (so the call cannot
 * be its), and a hook of a send Stop force-released (within DEAD_PIN_TTL_MS)
 * is still running. That
 * call is then that released send's handler waking up: "the current
 * character" it would write resolves to another chat (or the screen), so the
 * write is refused instead. Calls from plugin code no hook awaits (panels,
 * buttons) are never refused.
 */
export function pluginWriteRefused(): boolean {
    if (!isInAwaitedPluginHook()) return false
    if (holder && !holder.dead && isInAwaitedPluginHook(holder.genKey)) return false
    // For as long as its dead pin counts (DEAD_PIN_TTL_MS): a hook that never
    // returns must not refuse other sends' plugin writes for good.
    return awaitedPluginHookOwners().some((owner) => {
        const lane = owner as Lane | null
        return !!lane?.dead && Date.now() - (lane.deadSince ?? 0) < DEAD_PIN_TTL_MS
    })
}

/** Throws LaneReleasedError when pluginWriteRefused(). */
export function assertPluginWriteAllowed(): void {
    if (pluginWriteRefused()) throw new LaneReleasedError()
}

// ─── Reads outside the lock (development check) ─────────────────────────────
// With no send holding the lock, "current" falls back to the newest pin (as
// before 0.8.5). That is right while one send runs; with several, a read there
// may get the wrong chat. Such a read is a missed spot in the pipeline (code
// that should run inside its send's turn): log where it came from. Logs only,
// once per call site, and a few times per session at most.
const MAX_AMBIGUOUS_WARNINGS = 20
let ambiguousWarnings = 0
const warnedSites = new Set<string>()

function warnAmbiguousRead(): void {
    if (ambiguousWarnings >= MAX_AMBIGUOUS_WARNINGS) return
    try {
        const stack = new Error().stack ?? ''
        const frames = stack.split('\n').map((l) => l.trim()).filter((l) => l.startsWith('at ') || l.includes('@'))
        const site = frames.slice(2, 6).join(' <- ')
        if (warnedSites.has(site)) return
        warnedSites.add(site)
        ambiguousWarnings++
        console.warn(`[generationPin] "the current chat" was read while ${liveLaneCount()} replies generate and none holds the send lock; it may not be the chat meant. Caller: ${site || 'unknown'}`)
    } catch { /* a check only */ }
}

function liveLaneCount(): number {
    let n = 0
    for (const lane of lanes.values()) {
        if (!lane.dead && lane.pins.length > 0) n++
    }
    return n
}

function activePin(): Pin | undefined {
    if (holder && !holder.dead && holder.pins.length > 0) return holder.pins[holder.pins.length - 1]
    let newest: Pin | undefined
    let count = 0
    for (const lane of lanes.values()) {
        if (lane.dead || lane.pins.length === 0) continue
        count++
        const top = lane.pins[lane.pins.length - 1]
        if (!newest || top.seq > newest.seq) newest = top
    }
    if (count > 1) warnAmbiguousRead()
    if (newest) return newest
    // Only force-released sends left (still finishing an await): their own
    // code keeps reading its chat, as before 0.8.5.
    for (const lane of deadLanes) {
        if (!deadPinUsable(lane)) continue
        const top = lane.pins[lane.pins.length - 1]
        if (top && (!newest || top.seq > newest.seq)) newest = top
    }
    return newest
}

// ─── Pins without the lock (kept for callers and tests from before 0.8.5) ───

export function pinGenerationTarget(ref: GenerationPinRef, at: { charIndex: number, chatIndex: number }, toggles?: Record<string, string>): symbol {
    return pushPin(laneFor(ref, at), ref, at, toggles).token
}

/**
 * Opening another chat applies that chat's saved prompt toggles to the global
 * toggle values. A send still running reads the values it started with.
 * undefined: not pinned (or rendering another character) — read the live value.
 */
export function pinnedToggleValue(key: string): string | undefined | null {
    if (syncScopes.length > 0) {
        // A send's own scope (withSendScope) reads that send's toggles.
        const scope = syncScopes[syncScopes.length - 1]
        if (!scope.send || !scope.toggles || !key.startsWith('toggle_')) return undefined
        return scope.toggles[key] ?? null
    }
    const pin = activePin()
    if (!pin?.toggles || !key.startsWith('toggle_')) return undefined
    return pin.toggles[key] ?? null
}

/**
 * 0.9.4 model rotation: the main model this send uses when it differs from
 * the global db.aiModel (it picked one from the rotation list, or moved to
 * another after a 429). Code that reads "the main model" while the send runs
 * (CBS {{model}}, the tokenizer's default, image-input checks) reads it via
 * pinnedMainModel(). Set on the send's own (newest) pin; follow-up sends
 * (auto-continue, resend) set their own.
 */
export function setSendMainModel(hold: LaneHold, model: string | undefined): void {
    const pin = hold.lane.pins[hold.lane.pins.length - 1]
    if (pin) pin.mainModel = model
}

/** An aux request (summary, memory, emotion, translation...) of a rotating send. */
export interface AuxRequestScope {
    /** The model the aux request goes to, once the request code knows it. */
    setModel(model: string | undefined): void
    end(): void
}

/**
 * An aux request starts (requestChatData with mode !== 'model'). While it
 * runs in a rotating send, "the main model" read by its own code (encode()'s
 * default, bias tokens) is the aux request's model, never the rotated main
 * model. Outside a rotating send that holds the lock: undefined, nothing to do.
 */
export function enterAuxRequest(): AuxRequestScope | undefined {
    const pin = holderPin()
    if (!pin || pin.mainModel === undefined) return undefined
    const entry: { model?: string } = {}
    ;(pin.aux ??= []).push(entry)
    return {
        setModel(model) { entry.model = model },
        end() {
            const i = pin.aux?.indexOf(entry) ?? -1
            if (i !== -1) pin.aux!.splice(i, 1)
        },
    }
}

/** The pin of the send that holds the send lock right now (none while it waits on the network). */
function holderPin(): Pin | undefined {
    if (holder && !holder.dead && holder.pins.length > 0) return holder.pins[holder.pins.length - 1]
    return undefined
}

/**
 * The running send's rotated main model (see setSendMainModel), or undefined:
 * read db.aiModel. Only that send's own code sees it: inside its
 * withSendScope, or while it holds the send lock. While it waits on the
 * network (or another send holds the lock) everything else reads db.aiModel.
 * During one of its aux requests: that request's model (undefined until known).
 */
export function pinnedMainModel(): string | undefined {
    if (syncScopes.length > 0) {
        const scope = syncScopes[syncScopes.length - 1]
        return scope.send ? scope.mainModel : undefined
    }
    const pin = holderPin()
    if (!pin || pin.mainModel === undefined) return undefined
    if (pin.aux && pin.aux.length > 0) return pin.aux[pin.aux.length - 1].model
    return pin.mainModel
}

export function releaseGenerationPin(token: symbol): void {
    for (const lane of lanes.values()) {
        const before = lane.pins.length
        removePin(lane, token)
        if (lane.pins.length !== before) {
            dropLaneIfIdle(lane)
            return
        }
    }
}

/**
 * Whether "the current chat" resolves right now to a send Stop force-released
 * (only its dead pin is left, see deadLanes): writes through "current"
 * (setChatVar, setCurrentChat, setCurrentCharacter) are refused then, so a
 * released send's late code never writes, not even into its own chat (a new
 * send may run there by then).
 */
export function currentIsReleased(): boolean {
    if (syncScopes.length > 0) return false
    const pin = activePin()
    if (!pin) return false
    for (const lane of deadLanes) if (lane.pins.includes(pin)) return true
    return false
}

export function hasGenerationPin(): boolean {
    if (liveLaneCount() > 0) return true
    for (const lane of deadLanes) if (deadPinUsable(lane)) return true
    return false
}

export function pinnedGenerationRef(): GenerationPinRef | null {
    const pin = activePin()
    return pin ? { chaId: pin.chaId, chatId: pin.chatId } : null
}

function locatePinnedChar(pin: Pin): number {
    const chars = DBState.db?.characters ?? []
    if (!pin.chaId) return pin.charIndex
    if (chars[pin.charIndex]?.chaId === pin.chaId) return pin.charIndex
    const found = chars.findIndex((c) => c?.chaId === pin.chaId)
    if (found !== -1) pin.charIndex = found
    return found
}

/**
 * Index of the character "the current character" means: the generating one
 * while a send runs, otherwise the one on screen.
 */
export function activeCharIndex(): number {
    if (syncScopes.length > 0) return syncScopes[syncScopes.length - 1].charIndex
    const pin = activePin()
    if (!pin) return get(selectedCharID)
    const idx = locatePinnedChar(pin)
    // The pinned character is gone (deleted elsewhere): the send stops on its
    // own (relocateSendTarget); until then point at nothing rather than at
    // whatever is on screen.
    return idx
}

/**
 * 0.9.0 R3: the chat a send writes to, read from that send's own pin (by id,
 * as activeCharIndex()/activeChatIndexOf() do) instead of from "whichever
 * send holds the lock". Gives the same indices those give while `hold`'s send
 * holds the lock with no synchronous scope open; null otherwise (the caller
 * then keeps the old "current" reading, send/writers.ts sendStartTarget).
 */
export function pinnedTargetOf(hold: LaneHold): { charIndex: number, chatIndex: number } | null {
    if (syncScopes.length > 0) return null
    const lane = hold.lane
    if (holder !== lane || lane.dead || lane.pins.length === 0) return null
    const pin = lane.pins[lane.pins.length - 1]
    const charIndex = locatePinnedChar(pin)
    const char = DBState.db?.characters?.[charIndex]
    if (!char) return { charIndex, chatIndex: -1 }
    return { charIndex, chatIndex: pinnedChatIndexOf(pin, char) }
}

// activeChatIndexOf's pinned case, for `pin`.
function pinnedChatIndexOf(pin: Pin, char: { chaId?: string, chatPage?: number, chats?: ({ id?: string } | null | undefined)[] }): number {
    if (!pin.chaId || char.chaId !== pin.chaId) return char.chatPage ?? 0
    const chats = char.chats ?? []
    if (!pin.chatId) return pin.chatIndex
    if (chats[pin.chatIndex]?.id === pin.chatId) return pin.chatIndex
    const found = chats.findIndex((c) => c?.id === pin.chatId)
    if (found !== -1) {
        pin.chatIndex = found
        return found
    }
    // The pinned chat is gone (deleted or replaced elsewhere): point at
    // nothing rather than at the chat the character has open, so a running
    // send's variables and triggers never land in another chat.
    return -1
}

/**
 * Chat index within `char` that "the current chat" means: the generating
 * chat when `char` is the pinned character, otherwise its open chat.
 */
export function activeChatIndexOf(char: { chaId?: string, chatPage?: number, chats?: ({ id?: string } | null | undefined)[] } | null | undefined): number {
    if (!char) return -1
    if (syncScopes.length > 0) {
        const scope = syncScopes[syncScopes.length - 1]
        if (scope.chatIndex !== undefined && DBState.db?.characters?.[scope.charIndex] === char) return scope.chatIndex
        return char.chatPage ?? 0
    }
    const pin = activePin()
    if (!pin) return char.chatPage ?? 0
    return pinnedChatIndexOf(pin, char)
}

/** The character "the current character" means (see activeCharIndex). */
export function activeCharacter<T = any>(): T | undefined {
    const idx = activeCharIndex()
    return idx >= 0 ? DBState.db?.characters?.[idx] as T : undefined
}

/** The chat "the current chat" means (see activeChatIndexOf). */
export function activeChat<T = any>(): T | undefined {
    const char = activeCharacter<any>()
    if (!char) return undefined
    return char.chats?.[activeChatIndexOf(char)] as T
}

/**
 * Runs synchronous `fn` with "current" meaning the given character (its open
 * chat). For the parser rendering a character other than the generating one:
 * its variables and macros must read that character, not the pinned one.
 * Must not be used around async work.
 */
export function withCharacterScope<T>(charIndex: number, fn: () => T, chatIndex?: number): T {
    syncScopes.push({ charIndex, chatIndex })
    try {
        return fn()
    } finally {
        syncScopes.pop()
    }
}

/**
 * Runs synchronous `fn` with "current" meaning the chat of this send (its
 * newest pin, found again by id each time) with the toggles it started with,
 * whichever chat's send holds the send lock. For a send's own code that must
 * not depend on holding the lock (it may resume from an await after Stop
 * force-released it). Throws LaneReleasedError instead of running `fn` when
 * the send was force-released or is over, or its chat is gone: nothing may be
 * written for it then. Must not be used around async work.
 */
export function withSendScope<T>(hold: LaneHold, fn: () => T): T {
    const lane = hold.lane
    const pin = lane.pins[lane.pins.length - 1]
    if (lane.dead || !pin) throw new LaneReleasedError()
    const charIndex = locatePinnedChar(pin)
    const char = DBState.db?.characters?.[charIndex]
    if (!char) throw new LaneReleasedError()
    let chatIndex = pin.chatIndex
    if (pin.chatId) {
        const chats = char.chats ?? []
        if (chats[pin.chatIndex]?.id !== pin.chatId) {
            chatIndex = chats.findIndex((c: any) => c?.id === pin.chatId)
            if (chatIndex === -1) throw new LaneReleasedError()
            pin.chatIndex = chatIndex
        }
    }
    syncScopes.push({ charIndex, chatIndex, send: true, toggles: pin.toggles, mainModel: pin.mainModel })
    try {
        return fn()
    } finally {
        syncScopes.pop()
    }
}

/** Whether a synchronous scope (withCharacterScope / withShownScope) is active. */
export function inCharacterScope(): boolean {
    return syncScopes.length > 0
}

/**
 * Runs synchronous `fn` with "current" meaning what the screen shows (the
 * selected character and its open chat), as before 0.7.2. For code that
 * draws the screen or acts on it (display scripts, the module assets and
 * toggles of the open chat, the user name shown on it) while a reply
 * generates elsewhere. Without a pin it changes nothing. Must not be used
 * around async work.
 */
export function withShownScope<T>(fn: () => T): T {
    if (!hasGenerationPin() && syncScopes.length === 0) return fn()
    return withCharacterScope(get(selectedCharID), fn)
}

/**
 * Runs synchronous `fn` with "current" meaning the given character's given
 * chat, both found in the database (the character by identity or chaId, the
 * chat by identity or id). For code that runs for a chat it was handed (a
 * trigger, a button on a message) rather than for "the current chat": while
 * two replies generate and neither holds the send lock, "the current chat"
 * names no chat in particular. A character not in the database (a simple
 * character argument) reads the chat on screen; no chat given reads the
 * character's open chat. Must not be used around async work.
 */
export function withChatScope<T>(
    char: { chaId?: string } | null | undefined,
    chat: { id?: string } | null | undefined,
    fn: () => T,
): T {
    const chars = DBState.db?.characters ?? []
    let charIndex = char ? chars.indexOf(char as any) : -1
    if (charIndex === -1 && char?.chaId) charIndex = chars.findIndex((c) => c?.chaId === char.chaId)
    if (charIndex === -1) return withShownScope(fn)
    const chats: any[] = chars[charIndex]?.chats ?? []
    if (!chat) return withCharacterScope(charIndex, fn)
    let chatIndex = chats.indexOf(chat)
    if (chatIndex === -1 && chat.id) chatIndex = chats.findIndex((c) => c?.id === chat.id)
    // A copy of a chat without an id (from before chat ids): "current" as before.
    if (chatIndex === -1) return fn()
    return withCharacterScope(charIndex, fn, chatIndex)
}

/** generationState key of the chat on screen. Guarded: also read while drawing. */
export function shownChatGenKey(): string {
    const char = DBState.db?.characters?.[get(selectedCharID)]
    return chatGenKey(char?.chats?.[char?.chatPage ?? -1]?.id)
}

/** Whether the chat on screen has a reply generating (live or a reattached job). */
export function isShownChatGenerating(): boolean {
    return get(generationStates).has(shownChatGenKey())
}

/**
 * Another live send's pin for a different chat, if any. Before 0.8.5 a
 * second, unrelated send was refused while one ran; sendChat no longer uses
 * this (the send lock keeps them apart). `isLive` tells whether that pin's
 * generation still runs.
 */
export function conflictingGenerationPin(ref: GenerationPinRef, isLive: (other: GenerationPinRef) => boolean): GenerationPinRef | null {
    for (const lane of lanes.values()) {
        for (const pin of lane.pins) {
            if (pin.chaId === ref.chaId && pin.chatId === ref.chatId) continue
            const other = { chaId: pin.chaId, chatId: pin.chatId }
            if (isLive(other)) return other
        }
    }
    return null
}

/**
 * "Current character" for plugin API calls: inside plugin code the send is
 * awaiting (a request hook, provider, script handler) it is the generating
 * character; any other plugin call (a panel, a button) acts on the screen.
 */
export function pluginCharIndex(): number {
    return isInAwaitedPluginHook() ? activeCharIndex() : get(selectedCharID)
}

/**
 * Where a plugin's setChar/setCharacter writes: the character the plugin
 * hands back, found by its chaId, when that is not the one pluginCharIndex
 * points at. A plugin may read a character, then write it after the screen
 * moved, or while a hook the send awaits runs (pluginCharIndex is then the
 * generating character): writing by position alone would put one
 * character's data over another's.
 */
export function pluginWriteCharIndex(incomingChaId: unknown): number {
    assertPluginWriteAllowed()
    const idx = pluginCharIndex()
    if (typeof incomingChaId !== 'string' || !incomingChaId) return idx
    const chars = DBState.db?.characters ?? []
    if (chars[idx]?.chaId === incomingChaId) return idx
    const found = chars.findIndex((c) => c?.chaId === incomingChaId)
    return found !== -1 ? found : idx
}

/** Chat index of `char` for plugin API calls (see pluginCharIndex). */
export function pluginChatIndexOf(char: { chaId?: string, chatPage?: number, chats?: ({ id?: string } | null | undefined)[] } | null | undefined): number | undefined {
    if (!char) return undefined
    return isInAwaitedPluginHook() ? activeChatIndexOf(char) : char.chatPage
}

/** Test hook. */
export function resetGenerationPins(): void {
    for (const w of waiting.splice(0)) w.reject(new LaneReleasedError())
    lanes.clear()
    deadLanes.clear()
    holder = null
    unscopedScriptRuns = 0
    yieldingHold = null
    syncScopes.length = 0
    ambiguousWarnings = 0
    warnedSites.clear()
}
