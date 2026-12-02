// Responses a provider plugin opened for a reply, closed once the reply is over.
//
// A provider plugin fetches the model's answer with nativeFetch. If it stops
// reading early without cancelling — at an end event the upstream does not
// follow with a close ([DONE], message_stop, ...), or after Stop when the
// upstream has stalled — the response stays open, and through the app's own
// server (/proxy2) it keeps one of the browser's six connections to it. Six
// of those and every save, chat load and send waits until a restart
// (measured, 0.8.3).
//
// Rule one: a response that is being read normally is never cut.
//
// The tracker is per plugin and conservative:
// - Only event streams (text/event-stream, ndjson) opened while a provider
//   call of this plugin is running are tracked. Everything else — fetches
//   outside provider calls (model lists, token refresh, the settings
//   screen) and ordinary responses opened during one (JSON, files) — is
//   returned untouched.
// - A provider call lasts until its promise settles with a plain result, or
//   until the reply stream it handed back ends, errors or is cancelled —
//   however long the app takes to read it; or until its abort signal fires
//   (Stop).
// - Cleanup happens only when no provider call of the plugin is running any
//   more, after a grace period; a call that starts meanwhile postpones it.
// - A response the plugin has read to the end (or cancelled itself) is not
//   touched. One that handed a chunk to its reader within ACTIVE_MS is still
//   being read: it is left alone and looked at again later. Only a body
//   nobody has taken anything from for that long is cut, and its reader gets
//   an AbortError, not a normal end, so a cut answer never looks complete.

export const PROVIDER_FETCH_GRACE_MS = 3000
/** A tracked body that handed a chunk to its reader this recently is in use. */
export const PROVIDER_FETCH_ACTIVE_MS = 10_000

export interface ProviderCall {
    /** Marks the call over (idempotent). */
    end(): void
    /** Passes the reply stream through; its end, error or cancel ends the call. */
    wrapContent<T>(content: ReadableStream<T>): ReadableStream<T>
}

export interface ProviderFetchTracker {
    begin(): ProviderCall
    /** Number of provider calls running now. */
    active(): number
    /** Opened-while-active check is taken by the caller when the fetch starts. */
    track(res: Response, openedDuringCall: boolean): Response
    /** Bodies still tracked (tests). */
    openCount(): number
}

/** Responses worth tracking: event streams, the kind that can be left open after the answer. */
export function isEventStreamResponse(res: Response): boolean {
    const type = (res.headers?.get?.('content-type') ?? '').toLowerCase()
    return type.includes('text/event-stream') || type.includes('ndjson')
}

function abortError(): Error {
    const message = 'The plugin left this response open after its reply ended; closed by RisuPost.'
    try { return new DOMException(message, 'AbortError') } catch {
        const e = new Error(message); e.name = 'AbortError'; return e
    }
}

export function createProviderFetchTracker(
    graceMs: number = PROVIDER_FETCH_GRACE_MS,
    activeMs: number = PROVIDER_FETCH_ACTIVE_MS,
    now: () => number = Date.now,
): ProviderFetchTracker {
    let running = 0
    type Entry = { close(): void, lastChunkAt: number }
    const open = new Set<Entry>()
    let timer: ReturnType<typeof setTimeout> | undefined

    const schedule = (ms: number) => {
        if (timer !== undefined) clearTimeout(timer)
        timer = setTimeout(sweep, ms)
    }
    function sweep() {
        timer = undefined
        if (running > 0) return
        const t = now()
        let soonest = Infinity
        for (const entry of [...open]) {
            const idle = t - entry.lastChunkAt
            if (idle < activeMs) {
                // Still being read: look again once it could have gone quiet.
                soonest = Math.min(soonest, activeMs - idle)
                continue
            }
            open.delete(entry)
            entry.close()
        }
        if (open.size > 0 && soonest !== Infinity) schedule(Math.max(soonest, 50))
    }
    const callEnded = () => {
        running = Math.max(0, running - 1)
        if (running > 0 || open.size === 0) return
        schedule(graceMs)
    }

    return {
        begin() {
            running++
            if (timer !== undefined) { clearTimeout(timer); timer = undefined }
            let ended = false
            const end = () => { if (ended) return; ended = true; callEnded() }
            return {
                end,
                wrapContent<T>(content: ReadableStream<T>): ReadableStream<T> {
                    const reader = content.getReader()
                    return new ReadableStream<T>({
                        async pull(c) {
                            try {
                                const r = await reader.read()
                                if (r.done) { end(); c.close() } else c.enqueue(r.value)
                            } catch (err) {
                                end(); c.error(err)
                            }
                        },
                        cancel(reason) {
                            end()
                            return reader.cancel(reason)
                        },
                    })
                },
            }
        },
        active: () => running,
        openCount: () => open.size,
        track(res: Response, openedDuringCall: boolean): Response {
            if (!openedDuringCall || !(res instanceof Response) || !res.body) return res
            if (!isEventStreamResponse(res)) return res
            const inner = res.body.getReader()
            let finished = false
            let controller: ReadableStreamDefaultController<Uint8Array> | undefined
            const entry: Entry = {
                lastChunkAt: now(),
                close() {
                    if (finished) return
                    finished = true
                    // An error, not a normal end: a reader waiting on it, or
                    // reading later, must not take a cut answer as complete.
                    try { controller?.error(abortError()) } catch { /* already closed */ }
                    inner.cancel().catch(() => {})
                },
            }
            const done = () => { finished = true; open.delete(entry) }
            open.add(entry)
            // The call may have ended while the fetch was still on its way.
            if (running === 0 && timer === undefined) schedule(graceMs)
            const body = new ReadableStream<Uint8Array>({
                start(c) { controller = c },
                async pull(c) {
                    try {
                        const r = await inner.read()
                        if (finished) return
                        if (r.done) { done(); c.close() }
                        else { entry.lastChunkAt = now(); c.enqueue(r.value) }
                    } catch (err) {
                        if (finished) return
                        done(); try { c.error(err) } catch { /* already errored */ }
                    }
                },
                cancel(reason) {
                    done()
                    return inner.cancel(reason)
                },
            // No read-ahead: a chunk is taken from upstream only when the
            // plugin asks for one, so lastChunkAt is when its reader got one.
            }, { highWaterMark: 0 })
            return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers })
        },
    }
}
