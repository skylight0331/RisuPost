import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PROVIDER_FETCH_ACTIVE_MS, createProviderFetchTracker } from './providerFetchTracker'

const enc = new TextEncoder()

/** A response whose body sends `first` and then stays open, with a cancel spy. */
function openResponse(first = 'data: a\n\n') {
    const state = { cancelled: false }
    const body = new ReadableStream<Uint8Array>({
        start(c) { c.enqueue(enc.encode(first)) },
        cancel() { state.cancelled = true },
    })
    return { res: new Response(body, { headers: { 'content-type': 'text/event-stream' } }), state }
}

function closedResponse(text = 'whole') {
    const state = { cancelled: false }
    const body = new ReadableStream<Uint8Array>({
        start(c) { c.enqueue(enc.encode(text)); c.close() },
        cancel() { state.cancelled = true },
    })
    return { res: new Response(body, { headers: { 'content-type': 'text/event-stream' } }), state }
}

/** An event stream the test feeds by hand (a live upstream). */
function liveResponse(type = 'text/event-stream') {
    const state = { cancelled: false }
    let ctl!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({
        start(c) { ctl = c },
        cancel() { state.cancelled = true },
    })
    return { res: new Response(body, { headers: { 'content-type': type } }), state, push: (t: string) => ctl.enqueue(enc.encode(t)) }
}

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }

describe('createProviderFetchTracker', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it('returns a response opened outside any provider call untouched', () => {
        const t = createProviderFetchTracker(1000, 1000)
        const { res } = openResponse()
        expect(t.track(res, t.active() > 0)).toBe(res)
        expect(t.openCount()).toBe(0)
    })

    it('cancels a body still open after the call ended, once the grace period has passed', async () => {
        const t = createProviderFetchTracker(1000, 1000)
        const call = t.begin()
        const { res, state } = openResponse()
        const tracked = t.track(res, t.active() > 0)
        const reader = tracked.body!.getReader()
        await reader.read() // the plugin read the first event and stopped (no cancel)
        call.end()
        await vi.advanceTimersByTimeAsync(999)
        expect(state.cancelled).toBe(false)
        await vi.advanceTimersByTimeAsync(1)
        await flush()
        expect(state.cancelled).toBe(true)
        // An error, not a normal end: a cut answer must not look complete.
        await expect(reader.read()).rejects.toMatchObject({ name: 'AbortError' })
        expect(t.openCount()).toBe(0)
    })

    it('leaves a body the plugin read to the end', async () => {
        const t = createProviderFetchTracker(1000, 1000)
        const call = t.begin()
        const { res, state } = closedResponse()
        const tracked = t.track(res, true)
        expect(await tracked.text()).toBe('whole')
        call.end()
        await vi.advanceTimersByTimeAsync(5000)
        expect(state.cancelled).toBe(false)
        expect(t.openCount()).toBe(0)
    })

    it('does not cut a body while another provider call of the plugin is running', async () => {
        const t = createProviderFetchTracker(1000, 1000)
        const a = t.begin()
        const b = t.begin()
        const { res, state } = openResponse()
        t.track(res, true)
        a.end()
        await vi.advanceTimersByTimeAsync(5000)
        expect(state.cancelled).toBe(false)
        b.end()
        await vi.advanceTimersByTimeAsync(1000)
        await flush()
        expect(state.cancelled).toBe(true)
    })

    it('postpones the cleanup when a new call starts during the grace period', async () => {
        const t = createProviderFetchTracker(1000, 1000)
        const a = t.begin()
        const { res, state } = openResponse()
        t.track(res, true)
        a.end()
        await vi.advanceTimersByTimeAsync(500)
        const b = t.begin()
        await vi.advanceTimersByTimeAsync(5000)
        expect(state.cancelled).toBe(false)
        b.end()
        await vi.advanceTimersByTimeAsync(1000)
        await flush()
        expect(state.cancelled).toBe(true)
    })

    it('treats end() as idempotent (abort plus stream end count once)', async () => {
        const t = createProviderFetchTracker(1000, 1000)
        const a = t.begin()
        const b = t.begin()
        a.end(); a.end()
        expect(t.active()).toBe(1)
        b.end()
        expect(t.active()).toBe(0)
    })

    it('ends the call when the reply stream it handed back ends, errors or is cancelled', async () => {
        const t = createProviderFetchTracker(1000, 1000)
        const call = t.begin()
        const reply = new ReadableStream<string>({ start(c) { c.enqueue('hi'); c.close() } })
        const wrapped = call.wrapContent(reply)
        const r = wrapped.getReader()
        expect((await r.read()).value).toBe('hi')
        expect(t.active()).toBe(1)
        expect((await r.read()).done).toBe(true)
        expect(t.active()).toBe(0)

        const call2 = t.begin()
        const stalled = call2.wrapContent(new ReadableStream<string>({}))
        await stalled.cancel()
        expect(t.active()).toBe(0)
    })

    it('cleans a body whose fetch resolved after its call had already ended', async () => {
        const t = createProviderFetchTracker(1000, 1000)
        const call = t.begin()
        const during = t.active() > 0 // taken when the fetch started
        call.end()
        const { res, state } = openResponse()
        t.track(res, during)
        await vi.advanceTimersByTimeAsync(1000)
        await flush()
        expect(state.cancelled).toBe(true)
    })

    it('returns ordinary responses opened during a call untouched (only event streams are tracked)', async () => {
        const t = createProviderFetchTracker(1000, 1000)
        const call = t.begin()
        const live = liveResponse('application/json')
        expect(t.track(live.res, t.active() > 0)).toBe(live.res)
        expect(t.openCount()).toBe(0)
        call.end()
        await vi.advanceTimersByTimeAsync(60_000)
        expect(live.state.cancelled).toBe(false)
    })

    it('tracks ndjson streams like event streams', () => {
        const t = createProviderFetchTracker(1000, 1000)
        t.begin()
        const live = liveResponse('application/x-ndjson')
        expect(t.track(live.res, true)).not.toBe(live.res)
        expect(t.openCount()).toBe(1)
    })

    it('never cuts a body that is still being read, however long after the call ended', async () => {
        const t = createProviderFetchTracker(1000) // default activeMs
        const call = t.begin()
        const live = liveResponse()
        const reader = t.track(live.res, true).body!.getReader()
        call.end()
        // Read a chunk every 2 s for a minute: always in use.
        for (let i = 0; i < 30; i++) {
            live.push(`data: ${i}\n\n`)
            const r = await reader.read()
            expect(r.done).toBe(false)
            await vi.advanceTimersByTimeAsync(2000)
            expect(live.state.cancelled).toBe(false)
        }
        // A last, slow chunk: the reader waits on it and gets it.
        const pending = reader.read()
        await vi.advanceTimersByTimeAsync(PROVIDER_FETCH_ACTIVE_MS - 2500)
        live.push('data: last\n\n')
        expect((await pending).done).toBe(false)
        expect(live.state.cancelled).toBe(false)
        // Then nobody takes anything for ACTIVE_MS: now it is cut.
        await vi.advanceTimersByTimeAsync(PROVIDER_FETCH_ACTIVE_MS + 100)
        await flush()
        expect(live.state.cancelled).toBe(true)
        expect(t.openCount()).toBe(0)
    })

    it('gives a reader still waiting on a stalled stream an AbortError when it is cut (Stop)', async () => {
        const t = createProviderFetchTracker(1000, 1000)
        const call = t.begin()
        const live = liveResponse()
        const reader = t.track(live.res, true).body!.getReader()
        live.push('data: a\n\n')
        await reader.read()
        const waiting = reader.read() // the upstream stalls
        waiting.catch(() => {}) // checked below; rejects while the timers run
        call.end() // Stop
        await vi.advanceTimersByTimeAsync(1000)
        await flush()
        await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
        expect(live.state.cancelled).toBe(true)
    })

    it('a body cancelled by the plugin is left alone', async () => {
        const t = createProviderFetchTracker(1000, 1000)
        const call = t.begin()
        const live = liveResponse()
        const tracked = t.track(live.res, true)
        await tracked.body!.cancel()
        expect(t.openCount()).toBe(0)
        call.end()
        await vi.advanceTimersByTimeAsync(5000)
        expect(t.openCount()).toBe(0)
    })
})
