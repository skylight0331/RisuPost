// The provider reply chain as v3.svelte.ts wires it (addProvider wrapper and
// nativeFetch): upstream event stream -> guardSseResponse (ends the stream a
// while after [DONE] when the upstream keeps it open) -> providerFetches.track
// -> the plugin reads it (here also across a MessageChannel, as the plugin
// iframe does) -> the plugin's reply -> call.wrapContent -> the app reads it.
// Fixed: the call ends, nothing stays tracked, no AbortError reaches a
// plugin that reads normally (0.8.3, wt3 check of the Yumi warm-up).

import { describe, expect, it } from 'vitest'
import { guardSseResponse } from 'src/ts/network/sseDoneGuard'
import { createProviderFetchTracker } from './providerFetchTracker'

const enc = new TextEncoder()
const dec = new TextDecoder()
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Three SSE events; closes afterwards, or stays open after [DONE] (keep-alive). */
function upstream(closeAfter: boolean) {
    const state = { cancelled: false }
    const body = new ReadableStream<Uint8Array>({
        async start(c) {
            for (const t of ['data: {"t":"a"}\n\n', 'data: {"t":"b"}\n\n', 'data: [DONE]\n\n']) {
                await wait(5)
                c.enqueue(enc.encode(t))
            }
            if (closeAfter) c.close()
        },
        cancel() { state.cancelled = true },
    })
    return { res: new Response(body, { headers: { 'content-type': 'text/event-stream' } }), state }
}

/** The iframe boundary: the body crosses as a transferred stream. */
async function acrossFrame(res: Response): Promise<Response> {
    if (typeof MessageChannel === 'undefined' || !res.body) return res
    const { port1, port2 } = new MessageChannel()
    const got = new Promise<ReadableStream<Uint8Array>>((resolve) => { port2.onmessage = (e) => resolve(e.data) })
    try {
        port1.postMessage(res.body, [res.body as unknown as Transferable])
    } catch {
        port1.close(); port2.close()
        return res // no transferable streams here
    }
    const body = await got
    port1.close(); port2.close()
    return new Response(body, { status: res.status, headers: res.headers })
}

type Shape = 'stream' | 'string'

/** One provider call the way v3 runs it, with a plugin that reads its fetch to the end. */
async function runProviderCall(opts: { closeAfter: boolean, shape: Shape, frame: boolean }) {
    const tracker = createProviderFetchTracker(100, 1000)
    const call = tracker.begin()
    const up = upstream(opts.closeAfter)

    // nativeFetch, as wired: guard, then track (taken while the call runs).
    const during = tracker.active() > 0
    let res = tracker.track(guardSseResponse(up.res, 50), during)
    if (opts.frame) res = await acrossFrame(res)

    // The plugin.
    let pluginError: unknown = null
    const readAll = async () => {
        const reader = res.body!.getReader()
        let text = ''
        try {
            for (;;) {
                const r = await reader.read()
                if (r.done) break
                text += dec.decode(r.value, { stream: true })
            }
        } catch (e) { pluginError = e }
        return text
    }

    let replyText = ''
    if (opts.shape === 'string') {
        const text = await readAll()
        call.end() // a plain result ends the call (v3: call.end() before return)
        replyText = text
    } else {
        const content = new ReadableStream<string>({
            async start(c) {
                const text = await readAll()
                c.enqueue(text)
                c.close()
            },
        })
        const wrapped = call.wrapContent(content)
        const reader = wrapped.getReader()
        for (;;) {
            const r = await reader.read()
            if (r.done) break
            replyText += r.value
        }
    }
    await wait(1300) // past grace + activeMs: any sweep has run
    return { tracker, replyText, pluginError, up }
}

describe('provider reply chain (v3 wiring)', () => {
    for (const shape of ['stream', 'string'] as Shape[]) {
        for (const frame of [false, true]) {
            it(`${shape} reply${frame ? ' across the frame' : ''}: upstream closes -> call ends, nothing tracked`, async () => {
                const { tracker, replyText, pluginError } = await runProviderCall({ closeAfter: true, shape, frame })
                expect(replyText).toContain('[DONE]')
                expect(pluginError).toBeNull()
                expect(tracker.active()).toBe(0)
                expect(tracker.openCount()).toBe(0)
            })
            it(`${shape} reply${frame ? ' across the frame' : ''}: upstream stays open after [DONE] -> the guard ends it, call ends`, async () => {
                const { tracker, replyText, pluginError, up } = await runProviderCall({ closeAfter: false, shape, frame })
                expect(replyText).toContain('[DONE]')
                expect(pluginError).toBeNull()
                expect(tracker.active()).toBe(0)
                expect(tracker.openCount()).toBe(0)
                expect(up.state.cancelled).toBe(true) // connection released
            })
        }
    }
})
