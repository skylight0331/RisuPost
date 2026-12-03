// Classic Anthropic streaming (requestClaudeHTTP): a failed read of the
// response body used to be retried forever on the same broken reader
// (`catch { await sleep(1) }`), leaving the generation loading for good.

import { afterEach, describe, expect, test, vi } from 'vitest'

const fetchNative = vi.fn()

vi.mock('src/ts/globalApi.svelte', () => ({
    fetchNative: (...args: unknown[]) => fetchNative(...args),
    globalFetch: vi.fn(),
    textifyReadableStream: async () => '',
}))
vi.mock('src/ts/storage/database.svelte', () => ({ getDatabase: () => ({}) }))
vi.mock('src/ts/observer.svelte', () => ({ registerClaudeObserver: vi.fn() }))
vi.mock('src/ts/model/modellist', () => ({ LLMFlags: {}, LLMFormat: {} }))
vi.mock('src/ts/model/types', () => ({ resolveClaudeThinkingType: vi.fn() }))
vi.mock('src/ts/util', () => ({ replaceAsync: vi.fn(), simplifySchema: vi.fn(), sleep: (ms: number) => new Promise((r) => setTimeout(r, ms)) }))
vi.mock('../mcp/mcp', () => ({ callTool: vi.fn(), decodeToolCall: vi.fn(), encodeToolCall: vi.fn() }))
vi.mock('../templates/jsonSchema', () => ({ extractJSON: vi.fn() }))
vi.mock('./logSource', () => ({ toLogSource: () => 'chat' }))
// Something in the import graph loads stores.svelte, whose $effect runs
// moduleUpdate() against the (mocked) database; keep it inert here.
vi.mock('src/ts/process/modules', () => ({ moduleUpdate: vi.fn(), getModules: () => [] }))
vi.mock('./shared',() => ({ applyAdditionalParameters: vi.fn(), applyParameters: vi.fn(), getAdditionalParameters: vi.fn() }))

import { requestClaudeHTTP } from './anthropic'

const enc = new TextEncoder()

function sseBody() {
    let c!: ReadableStreamDefaultController<Uint8Array>
    const state = { cancelled: false }
    const stream = new ReadableStream<Uint8Array>({
        start(controller) { c = controller },
        cancel() { state.cancelled = true },
    })
    return {
        stream,
        state,
        event(data: unknown) { c.enqueue(enc.encode(`event: x\ndata: ${JSON.stringify(data)}\n\n`)) },
        error(e: unknown) { c.error(e) },
    }
}

function textDelta(text: string) {
    return { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }
}

async function start(body: ReturnType<typeof sseBody>, signal?: AbortSignal) {
    fetchNative.mockResolvedValueOnce(new Response(body.stream, { status: 200, headers: { 'content-type': 'text/event-stream' } }))
    const res = await requestClaudeHTTP('https://api.anthropic.example/v1/messages', {}, { messages: [] }, {
        useStreaming: true,
        abortSignal: signal,
        chatId: 'gen-1',
        mode: 'model',
    } as any)
    expect(res.type).toBe('streaming')
    return (res as { result: ReadableStream<Record<string, string>> }).result
}

/** Reads until the end or an error, with a time limit so a hang fails the test. */
async function readAll(stream: ReadableStream<Record<string, string>>, limitMs = 2000) {
    const reader = stream.getReader()
    const out = { last: '', error: null as unknown, ended: false }
    const run = (async () => {
        try {
            for (;;) {
                const r = await reader.read()
                if (r.done) { out.ended = true; return }
                out.last = r.value['0'] ?? out.last
            }
        } catch (e) {
            out.error = e
        }
    })()
    let timer: ReturnType<typeof setTimeout> | undefined
    const hung = await Promise.race([
        run.then(() => false),
        new Promise<boolean>((r) => { timer = setTimeout(() => r(true), limitMs) }),
    ])
    clearTimeout(timer)
    return { ...out, hung }
}

afterEach(() => { fetchNative.mockReset() })

describe('requestClaudeHTTP streaming', () => {
    test('a body read error ends the stream with that error instead of spinning, partial text delivered first', async () => {
        const body = sseBody()
        const stream = await start(body)
        body.event(textDelta('Hello'))
        await new Promise((r) => setTimeout(r, 10))
        const boom = new TypeError('network error')
        body.error(boom)
        const out = await readAll(stream)
        expect(out.hung).toBe(false)
        expect(out.last).toBe('Hello')
        expect(out.error).toBe(boom)
    })

    test('a read error after Stop ends the stream normally', async () => {
        const body = sseBody()
        const ctl = new AbortController()
        const stream = await start(body, ctl.signal)
        body.event(textDelta('Hi'))
        await new Promise((r) => setTimeout(r, 10))
        ctl.abort()
        body.error(new DOMException('The operation was aborted.', 'AbortError'))
        const out = await readAll(stream)
        expect(out.hung).toBe(false)
        expect(out.error).toBeNull()
        expect(out.ended).toBe(true)
    })

    test('cancelling the reply stream cancels the response body', async () => {
        const body = sseBody()
        const stream = await start(body)
        const reader = stream.getReader()
        body.event(textDelta('a'))
        await reader.read()
        await reader.cancel()
        await new Promise((r) => setTimeout(r, 10))
        expect(body.state.cancelled).toBe(true)
    })
})
