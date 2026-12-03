import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('src/ts/log', () => ({ addLog: vi.fn() }))

import { addLog } from 'src/ts/log'
import {
    raceRead,
    safeHost,
    StreamStalledError,
    watchResponse,
    watchStream,
    type VisibilitySource,
} from './streamWatchdog'

const enc = new TextEncoder()
const dec = new TextDecoder()

/** A visibility source the test flips, firing listeners like `visibilitychange`. */
function fakeVisibility(hidden = false) {
    const listeners = new Set<() => void>()
    const source: VisibilitySource = {
        isHidden: () => hidden,
        subscribe(cb) { listeners.add(cb); return () => listeners.delete(cb) },
    }
    return {
        source,
        set(h: boolean) { hidden = h; for (const cb of [...listeners]) cb() },
        listenerCount: () => listeners.size,
    }
}

/** A source stream the test pushes chunks into by hand. */
function manualSource() {
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const state = { cancelled: false as boolean, reason: undefined as unknown }
    const stream = new ReadableStream<Uint8Array>({
        start(c) { controller = c },
        cancel(reason) { state.cancelled = true; state.reason = reason },
    })
    return {
        stream,
        state,
        push(text: string) { controller.enqueue(enc.encode(text)) },
        close() { controller.close() },
        error(e: unknown) { controller.error(e) },
    }
}

/** Reads everything; resolves with the text and the error (if any). */
function collect(stream: ReadableStream<Uint8Array>) {
    const reader = stream.getReader()
    const out = { text: '', error: null as unknown, done: false }
    const finished = (async () => {
        try {
            for (;;) {
                const r = await reader.read()
                if (r.done) break
                out.text += dec.decode(r.value, { stream: true })
            }
        } catch (e) {
            out.error = e
        }
        out.done = true
    })()
    return { out, finished }
}

beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(addLog).mockClear()
})
afterEach(() => {
    vi.useRealTimers()
})

describe('watchStream', () => {
    test('passes bytes through unchanged and ends with the source', async () => {
        const vis = fakeVisibility()
        const src = manualSource()
        const { out, finished } = collect(watchStream(src.stream, { idleMs: 1000, visibility: vis.source }))
        src.push('data: a\n\n')
        await vi.advanceTimersByTimeAsync(500)
        src.push('data: b\n\n')
        await vi.advanceTimersByTimeAsync(900) // gaps under the limit
        src.push('data: [DONE]\n\n')
        src.close()
        await finished
        expect(out.text).toBe('data: a\n\ndata: b\n\ndata: [DONE]\n\n')
        expect(out.error).toBeNull()
        expect(vis.listenerCount()).toBe(0) // visibility listener released
        expect(vi.getTimerCount()).toBe(0) // no timer left behind
    })

    test('(i) a gap longer than idleMs cuts the stream with StreamStalledError and cancels the source', async () => {
        const src = manualSource()
        const onTrip = vi.fn()
        const { out, finished } = collect(watchStream(src.stream, { idleMs: 1000, visibility: fakeVisibility().source, onTrip, label: 'api.example' }))
        src.push('part')
        await vi.advanceTimersByTimeAsync(999)
        expect(out.done).toBe(false)
        await vi.advanceTimersByTimeAsync(2)
        await finished
        expect(out.text).toBe('part') // what came in stays with the reader
        expect(out.error).toBeInstanceOf(StreamStalledError)
        expect(src.state.cancelled).toBe(true)
        expect(onTrip).toHaveBeenCalledWith(expect.objectContaining({ reason: 'idle', chunks: 1, bytes: 4, label: 'api.example' }))
    })

    test('(i) every chunk restarts the gap timer', async () => {
        const src = manualSource()
        const { out } = collect(watchStream(src.stream, { idleMs: 1000, visibility: fakeVisibility().source }))
        for (let i = 0; i < 5; i++) {
            await vi.advanceTimersByTimeAsync(800)
            src.push(String(i))
        }
        await vi.advanceTimersByTimeAsync(800)
        expect(out.done).toBe(false)
        expect(out.text).toBe('01234')
    })

    test('(i) a quiet thinking model is not cut before idleMs, however long the wait for the first byte', async () => {
        const src = manualSource()
        const { out } = collect(watchStream(src.stream, { idleMs: 600_000, visibility: fakeVisibility().source }))
        await vi.advanceTimersByTimeAsync(599_000)
        expect(out.done).toBe(false)
        src.push('finally')
        await vi.advanceTimersByTimeAsync(10)
        expect(out.text).toBe('finally')
        expect(out.error).toBeNull()
    })

    test('time only counts while the consumer is waiting (no read-ahead)', async () => {
        const src = manualSource()
        const watched = watchStream(src.stream, { idleMs: 1000, visibility: fakeVisibility().source })
        const reader = watched.getReader()
        src.push('a')
        expect(dec.decode((await reader.read()).value)).toBe('a')
        // The consumer is busy for far longer than idleMs without reading.
        await vi.advanceTimersByTimeAsync(10_000)
        src.push('b')
        const r = await reader.read()
        expect(dec.decode(r.value)).toBe('b')
    })

    test('(ii) back from the background with nothing since hiding: cut after the resume grace', async () => {
        const vis = fakeVisibility()
        const src = manualSource()
        const onTrip = vi.fn()
        const { out, finished } = collect(watchStream(src.stream, { idleMs: 600_000, resumeCheck: true, resumeGraceMs: 20_000, visibility: vis.source, onTrip }))
        src.push('a'); await vi.advanceTimersByTimeAsync(100)
        src.push('b'); await vi.advanceTimersByTimeAsync(100)
        vis.set(true) // to the background; the connection dies silently
        await vi.advanceTimersByTimeAsync(60_000)
        vis.set(false) // back
        await vi.advanceTimersByTimeAsync(19_000)
        expect(out.done).toBe(false)
        await vi.advanceTimersByTimeAsync(1_100)
        await finished
        expect(out.text).toBe('ab')
        expect(out.error).toBeInstanceOf(StreamStalledError)
        expect(src.state.cancelled).toBe(true)
        expect(onTrip).toHaveBeenCalledWith(expect.objectContaining({ reason: 'resume' }))
    })

    test('(ii) a chunk within the grace keeps the stream going', async () => {
        const vis = fakeVisibility()
        const src = manualSource()
        const { out } = collect(watchStream(src.stream, { idleMs: 600_000, resumeCheck: true, resumeGraceMs: 20_000, visibility: vis.source }))
        src.push('a'); await vi.advanceTimersByTimeAsync(100)
        src.push('b'); await vi.advanceTimersByTimeAsync(100)
        vis.set(true)
        await vi.advanceTimersByTimeAsync(30_000)
        vis.set(false)
        await vi.advanceTimersByTimeAsync(15_000)
        src.push('c')
        await vi.advanceTimersByTimeAsync(60_000) // the grace is disarmed by the chunk
        expect(out.done).toBe(false)
        expect(out.text).toBe('abc')
    })

    test('(ii) chunks that arrived while hidden mean the connection is alive: no resume cut', async () => {
        const vis = fakeVisibility()
        const src = manualSource()
        const { out } = collect(watchStream(src.stream, { idleMs: 600_000, resumeCheck: true, resumeGraceMs: 20_000, visibility: vis.source }))
        src.push('a'); src.push('b')
        await vi.advanceTimersByTimeAsync(100)
        vis.set(true)
        await vi.advanceTimersByTimeAsync(5_000)
        src.push('c') // still streaming in the background
        await vi.advanceTimersByTimeAsync(5_000)
        vis.set(false)
        await vi.advanceTimersByTimeAsync(120_000)
        expect(out.done).toBe(false)
        expect(out.error).toBeNull()
    })

    test('(ii) never applies before the reply has streamed (thinking model still silent)', async () => {
        const vis = fakeVisibility()
        const src = manualSource()
        const { out } = collect(watchStream(src.stream, { idleMs: 600_000, resumeCheck: true, resumeGraceMs: 20_000, visibility: vis.source }))
        src.push('{"role":"assistant"}') // one chunk only, then the model thinks
        await vi.advanceTimersByTimeAsync(100)
        vis.set(true)
        await vi.advanceTimersByTimeAsync(60_000)
        vis.set(false)
        await vi.advanceTimersByTimeAsync(120_000)
        expect(out.done).toBe(false)
        expect(out.error).toBeNull()
    })

    test('(ii) the grace stretches to twice the longest gap the reply already had', async () => {
        const vis = fakeVisibility()
        const src = manualSource()
        const { out, finished } = collect(watchStream(src.stream, { idleMs: 600_000, resumeCheck: true, resumeGraceMs: 20_000, visibility: vis.source }))
        src.push('a')
        await vi.advanceTimersByTimeAsync(30_000) // a 30 s pause mid-reply
        src.push('b')
        await vi.advanceTimersByTimeAsync(100)
        vis.set(true)
        await vi.advanceTimersByTimeAsync(10_000)
        vis.set(false)
        await vi.advanceTimersByTimeAsync(50_000)
        expect(out.done).toBe(false) // 20 s grace would have cut by now
        await vi.advanceTimersByTimeAsync(11_000)
        await finished
        expect(out.error).toBeInstanceOf(StreamStalledError)
    })

    test('a real visibilitychange on document drives (ii)', async () => {
        let state: DocumentVisibilityState = 'visible'
        const spy = vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state)
        try {
            const src = manualSource()
            const { out, finished } = collect(watchStream(src.stream, { idleMs: 600_000, resumeCheck: true, resumeGraceMs: 20_000, onTrip: () => {} }))
            src.push('a'); src.push('b')
            await vi.advanceTimersByTimeAsync(100)
            state = 'hidden'; document.dispatchEvent(new Event('visibilitychange'))
            await vi.advanceTimersByTimeAsync(30_000)
            state = 'visible'; document.dispatchEvent(new Event('visibilitychange'))
            await vi.advanceTimersByTimeAsync(20_500)
            await finished
            expect(out.error).toBeInstanceOf(StreamStalledError)
        } finally {
            spy.mockRestore()
        }
    })

    test('a source error passes through as is, cleanup done', async () => {
        const vis = fakeVisibility()
        const src = manualSource()
        const { out, finished } = collect(watchStream(src.stream, { idleMs: 1000, visibility: vis.source }))
        src.push('x')
        await vi.advanceTimersByTimeAsync(10)
        const boom = new TypeError('network')
        src.error(boom)
        await finished
        expect(out.error).toBe(boom)
        expect(vis.listenerCount()).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('cancel by the consumer cancels the source and releases everything', async () => {
        const vis = fakeVisibility()
        const src = manualSource()
        const watched = watchStream(src.stream, { idleMs: 1000, visibility: vis.source })
        const reader = watched.getReader()
        const pending = reader.read()
        await reader.cancel('stop')
        await pending
        expect(src.state.cancelled).toBe(true)
        expect(vis.listenerCount()).toBe(0)
        await vi.advanceTimersByTimeAsync(5000)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('the default trip handler writes a system log line without the URL details', async () => {
        const src = manualSource()
        const { finished } = collect(watchStream(src.stream, { idleMs: 1000, visibility: fakeVisibility().source, label: safeHost('https://api.example.com/v1/chat?key=SECRET') }))
        await vi.advanceTimersByTimeAsync(1100)
        await finished
        expect(addLog).toHaveBeenCalledTimes(1)
        const entry = vi.mocked(addLog).mock.calls[0][0]
        expect(entry.source).toBe('stream-watchdog')
        expect(entry.message).toContain('api.example.com')
        expect(entry.message).not.toContain('SECRET')
        expect(entry.message).not.toContain('/v1/chat')
    })
})

describe('watchResponse', () => {
    test('wraps event streams and ndjson only', () => {
        const opts = { idleMs: 1000, visibility: fakeVisibility().source }
        const sse = new Response('x', { headers: { 'content-type': 'text/event-stream' } })
        const nd = new Response('x', { headers: { 'content-type': 'application/x-ndjson' } })
        const json = new Response('{}', { headers: { 'content-type': 'application/json' } })
        expect(watchResponse(sse, opts)).not.toBe(sse)
        expect(watchResponse(nd, opts)).not.toBe(nd)
        expect(watchResponse(json, opts)).toBe(json)
        expect(watchResponse(sse, { ...opts, idleMs: 0 })).toBe(sse)
    })

    test('keeps status and headers', async () => {
        const res = new Response('data: a\n\n', { status: 200, headers: { 'content-type': 'text/event-stream', 'x-k': 'v' } })
        const w = watchResponse(res, { idleMs: 1000, visibility: fakeVisibility().source })
        expect(w.status).toBe(200)
        expect(w.headers.get('x-k')).toBe('v')
        expect(await w.text()).toBe('data: a\n\n')
    })
})

describe('raceRead', () => {
    test('resolves with the read when it comes first', async () => {
        const r = raceRead(Promise.resolve(42), { idleMs: 1000, visibility: fakeVisibility().source })
        await expect(r).resolves.toEqual({ kind: 'read', value: 42 })
        expect(vi.getTimerCount()).toBe(0)
    })

    test('wakes on silence without consuming the read', async () => {
        let resolveRead!: (v: string) => void
        const pending = new Promise<string>((r) => { resolveRead = r })
        const first = raceRead(pending, { idleMs: 1000, visibility: fakeVisibility().source })
        await vi.advanceTimersByTimeAsync(1000)
        await expect(first).resolves.toEqual({ kind: 'wake', reason: 'idle' })
        // Race the same read again: the value still arrives.
        const second = raceRead(pending, { idleMs: 1000, visibility: fakeVisibility().source })
        resolveRead('late chunk')
        await expect(second).resolves.toEqual({ kind: 'read', value: 'late chunk' })
    })

    test('wakes when the screen comes back (hidden -> visible only)', async () => {
        const vis = fakeVisibility()
        const pending = new Promise<string>(() => {})
        const r = raceRead(pending, { idleMs: 60_000, visibility: vis.source })
        vis.set(false) // visible -> visible: nothing
        vis.set(true)
        await vi.advanceTimersByTimeAsync(1000)
        vis.set(false)
        await expect(r).resolves.toEqual({ kind: 'wake', reason: 'visible' })
        expect(vis.listenerCount()).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
    })

    test('a read rejection rejects', async () => {
        const err = new TypeError('net')
        await expect(raceRead(Promise.reject(err), { idleMs: 1000, visibility: fakeVisibility().source })).rejects.toBe(err)
    })
})

describe('watchStream in the provider reply chain (fetchNativeRaw -> guardSseResponse -> providerFetches.track)', () => {
    test('upstream left open after [DONE]: the guard ends it, the watchdog lets the source go, nothing trips', async () => {
        vi.useRealTimers()
        const { guardSseResponse } = await import('src/ts/network/sseDoneGuard')
        const { createProviderFetchTracker } = await import('src/ts/plugins/apiV3/providerFetchTracker')
        const vis = fakeVisibility()
        const src = manualSource()
        const onTrip = vi.fn()
        const tracker = createProviderFetchTracker(50, 200)
        const call = tracker.begin()
        const upstream = new Response(src.stream, { headers: { 'content-type': 'text/event-stream' } })
        const watched = watchResponse(upstream, { idleMs: 1000, idleFloorMs: 0, visibility: vis.source, onTrip })
        const res = tracker.track(guardSseResponse(watched, 30), tracker.active() > 0)
        const { out, finished } = collect(res.body!)
        src.push('data: {"t":"a"}\n\n')
        src.push('data: [DONE]\n\n') // and the upstream never closes
        await finished
        call.end()
        expect(out.error).toBeNull()
        expect(out.text).toBe('data: {"t":"a"}\n\ndata: [DONE]\n\n')
        await new Promise((r) => setTimeout(r, 50))
        expect(src.state.cancelled).toBe(true) // connection released through the watchdog
        expect(onTrip).not.toHaveBeenCalled()
        expect(vis.listenerCount()).toBe(0)
        expect(tracker.openCount()).toBe(0)
        await new Promise((r) => setTimeout(r, 1100)) // past idleMs: still no trip
        expect(onTrip).not.toHaveBeenCalled()
    })

    test('a dead upstream under the chain: the watchdog error reaches the reader (not a clean end)', async () => {
        vi.useRealTimers()
        const { guardSseResponse } = await import('src/ts/network/sseDoneGuard')
        const { createProviderFetchTracker } = await import('src/ts/plugins/apiV3/providerFetchTracker')
        const src = manualSource()
        const tracker = createProviderFetchTracker(50, 10_000)
        const call = tracker.begin()
        const upstream = new Response(src.stream, { headers: { 'content-type': 'text/event-stream' } })
        const watched = watchResponse(upstream, { idleMs: 80, idleFloorMs: 0, visibility: fakeVisibility().source, onTrip: () => {} })
        const res = tracker.track(guardSseResponse(watched, 30), tracker.active() > 0)
        const { out, finished } = collect(res.body!)
        src.push('data: {"t":"a"}\n\n') // then silence, no [DONE], no FIN
        await finished
        call.end()
        expect(out.text).toBe('data: {"t":"a"}\n\n')
        expect(out.error).toBeInstanceOf(StreamStalledError)
        expect(src.state.cancelled).toBe(true)
    })
})
describe('watchStream review fixes', () => {
    afterEach(() => { delete (globalThis as { RisuPostApp?: unknown }).RisuPostApp })

    test('(ii) is off outside the Android app: a desktop tab switch never cuts a quiet stream', async () => {
        const vis = fakeVisibility()
        const src = manualSource()
        const { out } = collect(watchStream(src.stream, { idleMs: 600_000, visibility: vis.source }))
        src.push('a'); src.push('b')
        await vi.advanceTimersByTimeAsync(100)
        vis.set(true)
        await vi.advanceTimersByTimeAsync(30_000)
        vis.set(false)
        await vi.advanceTimersByTimeAsync(300_000)
        expect(out.done).toBe(false)
        expect(vis.listenerCount()).toBe(0) // not even listening
    })

    test('(ii) is on by default in the Android app, with at least 60 s of grace', async () => {
        ;(globalThis as { RisuPostApp?: unknown }).RisuPostApp = { notify() {} }
        const vis = fakeVisibility()
        const src = manualSource()
        const { out, finished } = collect(watchStream(src.stream, { idleMs: 600_000, visibility: vis.source, onTrip: () => {} }))
        src.push('a'); src.push('b')
        await vi.advanceTimersByTimeAsync(100)
        vis.set(true)
        await vi.advanceTimersByTimeAsync(30_000)
        vis.set(false)
        await vi.advanceTimersByTimeAsync(59_000)
        expect(out.done).toBe(false) // 20 s would have cut it
        await vi.advanceTimersByTimeAsync(1_500)
        await finished
        expect(out.error).toBeInstanceOf(StreamStalledError)
    })

    test('watchResponse never lets the gap limit go under 10 minutes', async () => {
        const src = manualSource()
        const res = watchResponse(new Response(src.stream, { headers: { 'content-type': 'text/event-stream' } }), {
            idleMs: 30_000, // a request timeout shortened for the header wait
            visibility: fakeVisibility().source,
            onTrip: () => {},
        })
        const { out, finished } = collect(res.body!)
        src.push('a')
        await vi.advanceTimersByTimeAsync(599_000)
        expect(out.done).toBe(false)
        await vi.advanceTimersByTimeAsync(2_000)
        await finished
        expect(out.error).toBeInstanceOf(StreamStalledError)
    })

    test('a body nobody reads holds no listener, timer or reader; cancelling it cancels the source', async () => {
        ;(globalThis as { RisuPostApp?: unknown }).RisuPostApp = { notify() {} }
        const vis = fakeVisibility()
        const src = manualSource()
        const watched = watchStream(src.stream, { idleMs: 1000, visibility: vis.source })
        await vi.advanceTimersByTimeAsync(5_000)
        expect(vis.listenerCount()).toBe(0)
        expect(vi.getTimerCount()).toBe(0)
        expect(src.stream.locked).toBe(false)
        await watched.cancel('unused')
        expect(src.state.cancelled).toBe(true)
        expect(src.state.reason).toBe('unused')
    })

    test('the listener is taken at the first read and released at the end', async () => {
        const vis = fakeVisibility()
        const src = manualSource()
        const reader = watchStream(src.stream, { idleMs: 1000, resumeCheck: true, visibility: vis.source }).getReader()
        expect(vis.listenerCount()).toBe(0)
        const first = reader.read()
        await vi.advanceTimersByTimeAsync(0)
        expect(vis.listenerCount()).toBe(1)
        src.push('x')
        await first
        src.close()
        expect((await reader.read()).done).toBe(true)
        expect(vis.listenerCount()).toBe(0)
    })
})