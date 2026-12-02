// An OpenAI-style event stream is over at `data: [DONE]`, but the connection
// under it ends only when the upstream closes it. Some keep it open (keep-alive
// pings after [DONE]). A reader that stops at [DONE] without cancelling — the
// legacy OpenAI stream transform, a provider plugin — then leaves the request
// open for good. Through the app's own server (/proxy2) that is one of the
// browser's six connections to it; six such replies and every save, chat load
// and send waits behind them until the app is restarted (measured, 0.8.3).
//
// sseDoneGuard passes the bytes through unchanged and, once a `data: [DONE]`
// line has gone by, gives the upstream `graceMs` to close on its own; then it
// ends the stream for the reader and cancels the source, which closes the
// connection.

const DONE_LINE = /^data:\s*\[DONE\]\s*$/

export const SSE_DONE_GRACE_MS = 2000

export function sseDoneGuard(
    source: ReadableStream<Uint8Array>,
    graceMs: number = SSE_DONE_GRACE_MS,
): ReadableStream<Uint8Array> {
    const decoder = new TextDecoder()
    let partial = ''
    let seenDone = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const clear = () => { if (timer !== undefined) { clearTimeout(timer); timer = undefined } }

    const guard = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
            controller.enqueue(chunk)
            if (seenDone) return
            const lines = (partial + decoder.decode(chunk, { stream: true })).split(/\r\n|\n|\r/)
            partial = lines.pop() ?? ''
            if (!lines.some((l) => DONE_LINE.test(l))) return
            seenDone = true
            partial = ''
            timer = setTimeout(() => {
                timer = undefined
                // Closes the reader's side; the pipe below then cancels the source.
                try { controller.terminate() } catch { /* already ended */ }
            }, graceMs)
        },
        flush() { clear() },
    })
    source.pipeTo(guard.writable).catch(() => { clear() })
    return guard.readable
}

/** The same guard on a Response (an event stream only; anything else is returned as is). */
export function guardSseResponse(res: Response, graceMs: number = SSE_DONE_GRACE_MS): Response {
    try {
        if (!(res instanceof Response) || !res.body) return res
        if (!/text\/event-stream/i.test(res.headers.get('content-type') ?? '')) return res
        return new Response(sseDoneGuard(res.body, graceMs), { status: res.status, statusText: res.statusText, headers: res.headers })
    } catch {
        return res
    }
}
