import { replyProgress } from '../../native/mobileWork'
// Watchdogs for reply streams that stop arriving without ever ending.
//
// On Android a generation can be left loading forever when the app goes to
// the background mid-reply: the radio switches or sleeps, the TCP connection
// under the reply dies without a FIN, and the page's read() waits on it for
// good. Nothing else notices — the generation state deliberately has no
// inactivity timer, because a thinking model can stay silent for minutes
// (generationState.ts, stopGeneration). So these watchdogs never decide on
// silence alone where something better is known:
//
// - raceRead (server job path, jobFetch.ts): silence or the screen coming
//   back only triggers a *question* to the app's server, which knows whether
//   the job is still running and how many bytes it has. The answer decides.
// - watchStream (direct and /proxy2 path, fetchNativeRaw): the page has no
//   one to ask, so
//   (i)  a gap between chunks longer than the user's request timeout
//        (localNetworkTimeoutSec — the same limit the app's server applies to
//        the upstream), but never under STREAM_IDLE_FLOOR_MS (10 min: a user
//        who shortened that setting for the header wait must not have
//        reasoning silences cut), ends the stream with an error; and
//   (ii) Android app only (the WebView shell, where the backgrounded
//        connection actually dies; a desktop tab switch does not kill it):
//        after the screen comes back, a reply that was already streaming
//        (at least `minChunksForResume` chunks), got nothing while hidden and
//        still gets nothing within max(resumeGraceMs = 60 s, twice the
//        longest gap the reply has had so far) is treated as a dead
//        connection. A model still thinking before its first output has not
//        streamed yet, so (ii) never applies to it.
//
// Each watchdog is per request: it holds its own timers and visibility
// listener, taken at the first read and released when the stream ends,
// errors or is cancelled (a body nobody ever reads holds nothing).

import { language } from 'src/lang'
import { addLog } from 'src/ts/log'

export const STREAM_IDLE_FLOOR_MS = 600_000
export const STREAM_RESUME_GRACE_MS = 60_000
export const STREAM_MIN_CHUNKS_FOR_RESUME = 2

/** The Android app shell (MainActivity's `RisuPostApp` interface). Checked
 *  here rather than via native/shell.ts, which imports globalApi (cycle). */
export function isAndroidAppShell(): boolean {
    try {
        const bridge = (globalThis as { RisuPostApp?: { notify?: unknown } }).RisuPostApp
        return !!bridge && typeof bridge.notify === 'function'
    } catch {
        return false
    }
}

export interface VisibilitySource {
    isHidden(): boolean
    /** Called on every visibility change; returns the unsubscribe function. */
    subscribe(cb: () => void): () => void
}

const noVisibility: VisibilitySource = { isHidden: () => false, subscribe: () => () => {} }

export function documentVisibility(): VisibilitySource {
    if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return noVisibility
    return {
        isHidden: () => document.visibilityState === 'hidden',
        subscribe(cb) {
            document.addEventListener('visibilitychange', cb)
            return () => document.removeEventListener('visibilitychange', cb)
        },
    }
}

export class StreamStalledError extends Error {
    constructor() {
        super(language.errors?.streamStalled ?? 'The response stopped arriving and the connection was closed.')
        this.name = 'StreamStalledError'
    }
}

/** System log entry (설정 > 시스템 > 시스템 로그). Never pass URLs with
 *  queries, keys or bodies here — callers give a host at most. */
export function logStreamWatchdog(message: string, level: 'warning' | 'info' = 'warning'): void {
    try {
        addLog({ level, source: 'stream-watchdog', message: `[StreamWatchdog] ${message}` })
    } catch { /* logging must never break a request */ }
    try { console.warn(`[StreamWatchdog] ${message}`) } catch { /* ignore */ }
}

/** Host only (no path, query or credentials) for log lines. */
export function safeHost(url: string): string {
    try { return new URL(url, 'http://localhost').host || 'local' } catch { return 'unknown' }
}

export type RaceReadResult<T> =
    | { kind: 'read', value: T }
    | { kind: 'wake', reason: 'idle' | 'visible' }

/**
 * Waits for `pending` (a reader.read() already in flight), but wakes up
 * after `idleMs` without a result or when the screen turns visible again.
 * A wake does NOT consume the read: the caller keeps the same promise and
 * may race it again. A rejection of `pending` rejects this too.
 */
export function raceRead<T>(
    pending: Promise<T>,
    opts: { idleMs: number, visibility?: VisibilitySource },
): Promise<RaceReadResult<T>> {
    const visibility = opts.visibility ?? documentVisibility()
    return new Promise<RaceReadResult<T>>((resolve, reject) => {
        let settled = false
        let wasHidden = visibility.isHidden()
        const finish = () => {
            settled = true
            clearTimeout(timer)
            unsubscribe()
        }
        const timer = setTimeout(() => {
            if (settled) return
            finish()
            resolve({ kind: 'wake', reason: 'idle' })
        }, Math.max(0, opts.idleMs))
        const unsubscribe = visibility.subscribe(() => {
            if (settled) return
            const hidden = visibility.isHidden()
            if (wasHidden && !hidden) {
                finish()
                resolve({ kind: 'wake', reason: 'visible' })
                return
            }
            wasHidden = hidden
        })
        pending.then(
            (value) => { if (!settled) { finish(); resolve({ kind: 'read', value }) } },
            (err) => { if (!settled) { finish(); reject(err) } },
        )
    })
}

export interface StreamWatchOptions {
    /** (i) Longest wait for the next chunk while the reader is waiting. */
    idleMs: number
    /** (ii) on/off. Default: only in the Android app shell (isAndroidAppShell). */
    resumeCheck?: boolean
    /** (ii) Least wait after the screen comes back before a silent reply counts as dead. */
    resumeGraceMs?: number
    /** (ii) applies only once the reply has streamed this many chunks. */
    minChunksForResume?: number
    visibility?: VisibilitySource
    now?: () => number
    /** Short label for the log line (a host, never a full URL). */
    label?: string
    /** Called once when the watchdog cuts the stream. Defaults to the system log. */
    onTrip?: (info: StreamTripInfo) => void
}

export interface StreamTripInfo {
    reason: 'idle' | 'resume'
    silentMs: number
    chunks: number
    bytes: number
    label?: string
}

/**
 * Passes `source` through unchanged and cuts it (cancel + StreamStalledError)
 * when it stops arriving, by rules (i) and (ii) above. Pull-based with no
 * read-ahead: time only counts while the consumer is actually waiting, so a
 * slow consumer is never mistaken for a silent upstream. Nothing (reader,
 * listener, timer) is taken before the first read.
 */
export function watchStream(source: ReadableStream<Uint8Array>, opts: StreamWatchOptions): ReadableStream<Uint8Array> {
    const now = opts.now ?? Date.now
    const resumeCheck = opts.resumeCheck ?? isAndroidAppShell()
    const resumeGraceMs = opts.resumeGraceMs ?? STREAM_RESUME_GRACE_MS
    const minChunks = opts.minChunksForResume ?? STREAM_MIN_CHUNKS_FOR_RESUME

    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null
    let unsubscribe: () => void = () => {}
    let finished = false
    let chunks = 0
    let bytes = 0
    let lastChunkAt = 0
    let maxGap = 0
    let hiddenAt: number | null = null
    let resumeDeadline: number | null = null
    // The pull currently waiting, so a visibility change can re-time it.
    let waiting: { reschedule(): void } | null = null

    // First read: take the source and (Android only) watch the screen.
    const begin = (): ReadableStreamDefaultReader<Uint8Array> => {
        if (reader) return reader
        reader = source.getReader()
        lastChunkAt = now()
        if (resumeCheck) {
            const visibility = opts.visibility ?? documentVisibility()
            hiddenAt = visibility.isHidden() ? now() : null
            unsubscribe = visibility.subscribe(() => {
                if (finished) return
                if (visibility.isHidden()) {
                    if (hiddenAt === null) hiddenAt = now()
                    return
                }
                const wentHiddenAt = hiddenAt
                hiddenAt = null
                if (wentHiddenAt === null) return
                // Nothing came in while hidden, and the reply was already streaming.
                if (chunks >= minChunks && lastChunkAt <= wentHiddenAt) {
                    resumeDeadline = now() + Math.max(resumeGraceMs, 2 * maxGap)
                    waiting?.reschedule()
                }
            })
        }
        return reader
    }

    const cleanup = () => {
        if (finished) return
        finished = true
        waiting = null
        unsubscribe()
    }

    const trip = (reason: 'idle' | 'resume', controller: ReadableStreamDefaultController<Uint8Array>) => {
        const info: StreamTripInfo = { reason, silentMs: now() - lastChunkAt, chunks, bytes, label: opts.label }
        cleanup()
        try {
            if (opts.onTrip) opts.onTrip(info)
            else {
                logStreamWatchdog(
                    `${opts.label ?? 'stream'}: no data for ${Math.round(info.silentMs / 1000)}s `
                    + `(${reason === 'idle' ? 'gap limit' : 'after returning to the app'}), `
                    + `cut after ${chunks} chunks / ${bytes} bytes`,
                )
            }
        } catch { /* ignore */ }
        reader?.cancel().catch(() => {})
        try { controller.error(new StreamStalledError()) } catch { /* already ended */ }
    }

    let pendingRead: Promise<ReadableStreamReadResult<Uint8Array>> | null = null

    return new ReadableStream<Uint8Array>({
        async pull(controller) {
            if (finished) return
            const r0 = begin()
            if (!pendingRead) {
                pendingRead = r0.read()
                pendingRead.catch(() => {})
            }
            const waitStart = now()
            const outcome = await new Promise<'read' | 'idle' | 'resume'>((resolve) => {
                let timer: ReturnType<typeof setTimeout> | undefined
                let done = false
                const settle = (v: 'read' | 'idle' | 'resume') => {
                    if (done) return
                    done = true
                    if (timer !== undefined) clearTimeout(timer)
                    resolve(v)
                }
                const reschedule = () => {
                    if (done) return
                    if (timer !== undefined) clearTimeout(timer)
                    const idleAt = waitStart + opts.idleMs
                    const deadline = resumeDeadline !== null ? Math.min(idleAt, resumeDeadline) : idleAt
                    timer = setTimeout(() => {
                        const t = now()
                        if (resumeDeadline !== null && t >= resumeDeadline) settle('resume')
                        else if (t >= idleAt) settle('idle')
                        else reschedule()
                    }, Math.max(0, deadline - now()))
                }
                waiting = { reschedule }
                reschedule()
                pendingRead!.then(() => settle('read'), () => settle('read'))
            })
            if (finished) return
            waiting = null
            if (outcome !== 'read') {
                pendingRead = null
                trip(outcome, controller)
                return
            }
            const current = pendingRead!
            pendingRead = null
            let r: ReadableStreamReadResult<Uint8Array>
            try {
                r = await current
            } catch (err) {
                cleanup()
                try { controller.error(err) } catch { /* already ended */ }
                return
            }
            if (r.done) {
                cleanup()
                try { controller.close() } catch { /* already ended */ }
                return
            }
            const t = now()
            if (chunks > 0) maxGap = Math.max(maxGap, t - lastChunkAt)
            lastChunkAt = t
            chunks++
            bytes += r.value?.byteLength ?? 0
            resumeDeadline = null
            if (r.value?.byteLength) replyProgress()
            controller.enqueue(r.value)
        },
        cancel(reason) {
            cleanup()
            // Never read: the source is not locked, cancel it directly.
            return reader ? reader.cancel(reason) : source.cancel(reason)
        },
    }, { highWaterMark: 0 })
}

/** Streaming replies only (SSE / ndjson); anything else is left alone. */
export function isStreamingReply(res: Response): boolean {
    const type = (res.headers?.get?.('content-type') ?? '').toLowerCase()
    return type.includes('text/event-stream') || type.includes('ndjson')
}

/** watchStream on a Response body; non-streaming responses are returned as is. */
export function watchResponse(res: Response, opts: StreamWatchOptions & {
    /** (i) is never shorter than this (default STREAM_IDLE_FLOOR_MS): the
     *  configured request timeout may have been shortened for the header wait. */
    idleFloorMs?: number
}): Response {
    try {
        if (!(res instanceof Response) || !res.body || !isStreamingReply(res)) return res
        if (!(opts.idleMs > 0)) return res
        const idleMs = Math.max(opts.idleMs, opts.idleFloorMs ?? STREAM_IDLE_FLOOR_MS)
        return new Response(watchStream(res.body, { ...opts, idleMs }), { status: res.status, statusText: res.statusText, headers: res.headers })
    } catch {
        return res
    }
}
