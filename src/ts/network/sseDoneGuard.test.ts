import { describe, expect, it } from 'vitest'
import { guardSseResponse, sseDoneGuard } from './sseDoneGuard'

const enc = new TextEncoder()
const dec = new TextDecoder()

/** An upstream that sends `chunks` and then never closes (pings optional), with a cancel spy. */
function openUpstream(chunks: string[]) {
    const state = { cancelled: false }
    const stream = new ReadableStream<Uint8Array>({
        start(c) { for (const ch of chunks) c.enqueue(enc.encode(ch)) },
        cancel() { state.cancelled = true },
    })
    return { stream, state }
}

async function readAll(s: ReadableStream<Uint8Array>, timeoutMs = 2000): Promise<string> {
    const reader = s.getReader()
    let out = ''
    const deadline = Date.now() + timeoutMs
    while (true) {
        const left = deadline - Date.now()
        if (left <= 0) throw new Error('stream did not end; read so far: ' + out)
        const r = await Promise.race([reader.read(), new Promise<'t'>((res) => setTimeout(() => res('t'), left))])
        if (r === 't') throw new Error('stream did not end; read so far: ' + out)
        if (r.done) return out
        out += dec.decode(r.value, { stream: true })
    }
}

describe('sseDoneGuard', () => {
    it('ends the stream and cancels the source when the upstream stays open after [DONE]', async () => {
        const { stream, state } = openUpstream(['data: {"a":1}\n\n', 'data: [DONE]\n\n', ': ping\n\n'])
        const text = await readAll(sseDoneGuard(stream, 20))
        expect(text).toBe('data: {"a":1}\n\ndata: [DONE]\n\n: ping\n\n')
        await new Promise((r) => setTimeout(r, 0))
        expect(state.cancelled).toBe(true)
    })

    it('finds [DONE] split across chunks and with CRLF', async () => {
        const { stream, state } = openUpstream(['data: x\r\n\r\ndata: [DO', 'NE]\r\n\r\n'])
        await readAll(sseDoneGuard(stream, 20))
        await new Promise((r) => setTimeout(r, 0))
        expect(state.cancelled).toBe(true)
    })

    it('does nothing to a stream that ends on its own', async () => {
        let cancels = 0
        const stream = new ReadableStream<Uint8Array>({
            start(c) { c.enqueue(enc.encode('data: a\n\ndata: [DONE]\n\n')); c.close() },
            cancel() { cancels++ },
        })
        expect(await readAll(sseDoneGuard(stream, 20))).toBe('data: a\n\ndata: [DONE]\n\n')
        expect(cancels).toBe(0)
    })

    it('does not end a stream without [DONE] (a "[DONE]" inside data is not the end)', async () => {
        const { stream, state } = openUpstream(['data: {"text":"[DONE]"}\n\n'])
        await expect(readAll(sseDoneGuard(stream, 20), 150)).rejects.toThrow('did not end')
        expect(state.cancelled).toBe(false)
    })

    it('passes a reader cancel through to the source', async () => {
        const { stream, state } = openUpstream(['data: a\n\n'])
        const guarded = sseDoneGuard(stream, 20)
        await guarded.cancel()
        await new Promise((r) => setTimeout(r, 0))
        expect(state.cancelled).toBe(true)
    })
})

describe('guardSseResponse', () => {
    it('guards event streams only', async () => {
        const { stream } = openUpstream(['data: [DONE]\n\n'])
        const sse = guardSseResponse(new Response(stream, { headers: { 'content-type': 'text/event-stream; charset=utf-8' } }), 20)
        expect(await readAll(sse.body!)).toBe('data: [DONE]\n\n')
        const json = new Response('{"a":1}', { headers: { 'content-type': 'application/json' } })
        expect(guardSseResponse(json, 20)).toBe(json)
    })
})
