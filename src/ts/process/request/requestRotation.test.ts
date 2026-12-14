// 0.9.4 model rotation in the request layer (real requestChatData /
// requestChatDataMain): the request goes to the model the send picked, a 429
// moves it to the next model of the list (one lap, each model once), an
// abort or a stream already handed out never moves it, plugin models count
// only by the status their own fetch got (attributed per provider call, as
// v3.svelte.ts wires it), and fallbackModels behave as before.
//
// Fake: the network (globalThis.fetch; custom models on 127.0.0.1 go through
// plain fetch), plugin providers (pluginV2.providers), alerts, MCP tools.
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    notices: [] as string[],
    fetches: [] as { model: string, status: number, stream?: boolean }[],
    /** model internal id → statuses to answer in order (last one repeats) */
    script: {} as Record<string, number[]>,
}))

vi.mock('src/ts/alert', async (orig) => ({
    ...(await orig<any>()),
    notifyInfo: (m: unknown) => { h.notices.push(String(m)) },
}))
vi.mock('../mcp/mcp', () => ({
    getTools: async () => [],
    callTool: async () => [],
    encodeToolCall: () => '',
    decodeToolCall: () => null,
}))

const { setDatabase, getDatabase } = await import('../../storage/database.svelte')
const { requestChatData } = await import('./request')
const { pluginV2, customV3ProviderMetaStore } = await import('../../plugins/pluginRegistry')
const { createPluginCallScopes, watchAttempt, attemptWasRateLimited, attemptStatusOf } = await import('../../network/attemptStatus')
const { wireProviderCall, noteFetchStatus } = await import('../../plugins/apiV3/providerCallWiring')
const { createProviderFetchTracker } = await import('../../plugins/apiV3/providerFetchTracker')
const { LLMFormat, LLMFlags, LLMTokenizer, LLMProvider } = await import('../../model/modellist')

function custom(name: string) {
    return {
        id: `xcustom:::${name}`, internalId: name, url: `http://127.0.0.1:9/${name}/v1/chat/completions`,
        format: LLMFormat.OpenAICompatible, tokenizer: LLMTokenizer.tiktokenCl100kBase, key: 'fake-key',
        name, params: '', flags: [LLMFlags.hasFullSystemPrompt],
    }
}

const realFetch = globalThis.fetch
// Not vi.stubGlobal: unstubAllGlobals would also drop vitest.setup.ts's safeStructuredClone.
function setFetch(fn: any) { globalThis.fetch = fn }

function stubNetwork() {
    setFetch(vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const m = /127\.0\.0\.1:9\/([^/]+)\//.exec(url)
        if (!m) return new Response('blocked', { status: 599 })
        const model = m[1]
        const list = h.script[model] ?? [200]
        const status = list.length > 1 ? list.shift()! : list[0]
        h.fetches.push({ model, status })
        if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
        let wantsStream = false
        try {
            const raw: any = init?.body
            const text = typeof raw === 'string' ? raw
                : raw instanceof ArrayBuffer || ArrayBuffer.isView(raw) ? new TextDecoder().decode(raw as any)
                : '{}'
            wantsStream = !!JSON.parse(text).stream
        } catch { /* not JSON */ }
        h.fetches[h.fetches.length - 1].stream = wantsStream
        if (status !== 200) {
            return new Response(JSON.stringify({ error: { message: `status ${status}` } }), { status, headers: { 'content-type': 'application/json' } })
        }
        if (wantsStream) {
            const enc = new TextEncoder()
            const body = new ReadableStream<Uint8Array>({ start(c) {
                c.enqueue(enc.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: `reply from ${model}` } }] })}\n\n`))
                c.enqueue(enc.encode('data: [DONE]\n\n'))
                c.close()
            } })
            return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
        }
        return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: `reply from ${model}` } }] }), {
            status: 200, headers: { 'content-type': 'application/json' },
        })
    }))
}

/**
 * A plugin provider wired by the code v3.svelte.ts uses (providerCallWiring.ts):
 * `fetched(status)` is the plugin's nativeFetch answering with that status
 * (after a network turn), attributed to the provider call it started in.
 */
type Fetched = (status: number, opts?: { delay?: number }) => Promise<{ status: number }>
function plugin(name: string, run: (fetched: Fetched, signal?: AbortSignal) => Promise<{ success: boolean, content: any }>) {
    const scopes = createPluginCallScopes()
    const fetched: Fetched = (status, opts = {}) => noteFetchStatus(scopes, () => new Promise((r) => setTimeout(() => r({ status }), opts.delay ?? 1)))
    const provider = wireProviderCall(async (_arg: any, signal?: AbortSignal) => run(fetched, signal), createProviderFetchTracker(50, 1000), scopes)
    pluginV2.providers.set(name, provider)
    customV3ProviderMetaStore.push({
        id: `pluginmodel:::${name}`, name, shortName: name, fullName: name, internalID: name,
        provider: LLMProvider.AsIs, format: LLMFormat.Plugin, flags: [LLMFlags.hasFullSystemPrompt], parameters: [],
        tokenizer: LLMTokenizer.Unknown,
    } as any)
    return `pluginmodel:::${name}`
}

function rotation(models: string[], index = 0, retryOn429 = true, switches: string[] = []) {
    return { models, index, retryOn429, onSwitch: (_f: string, to: string, i: number) => { switches.push(`${to}@${i}`) } }
}

const arg = (extra: any = {}) => ({ formated: [{ role: 'user' as const, content: 'hi' }], bias: {}, useStreaming: false, ...extra })

beforeEach(() => {
    h.notices = []; h.fetches = []; h.script = {}
    const db: any = {}
    setDatabase(db)
    const d = getDatabase()
    d.aiModel = 'xcustom:::main'
    d.customModels = ['main', 'a', 'b', 'c', 'fb'].map(custom)
    d.requestRetrys = 2
    d.useStreaming = false
    d.fallbackModels = { model: [], memory: [], emotion: [], translate: [], otherAx: [] }
    stubNetwork()
})
// The real fetch comes back only after the file: work a test left running
// (request logs, a stream reader) must not reach the network in between.
afterAll(() => { globalThis.fetch = realFetch })
afterEach(() => {
    pluginV2.providers.clear()
    customV3ProviderMetaStore.length = 0
})

describe('rotation model reaches the request', () => {
    test('the picked model is requested, not db.aiModel', async () => {
        const r = await requestChatData(arg({ rotation: rotation(['xcustom:::a', 'xcustom:::b'], 1) }), 'model')
        expect(r.type).toBe('success')
        expect(r.result).toBe('reply from b')
        expect(r.model).toBe('xcustom:::b')
        expect(h.fetches.map((f) => f.model)).toEqual(['b'])
    })
    test('without rotation: db.aiModel, unchanged', async () => {
        const r = await requestChatData(arg(), 'model')
        expect(r.result).toBe('reply from main')
        expect(h.fetches.map((f) => f.model)).toEqual(['main'])
    })
    test('aux modes ignore rotation', async () => {
        getDatabase().subModel = 'xcustom:::c'
        const r = await requestChatData(arg({ rotation: rotation(['xcustom:::a', 'xcustom:::b']) }), 'submodel')
        expect(r.result).toBe('reply from c')
    })
})

describe('429 → next model', () => {
    test('moves on at once, one lap, reports the switch', async () => {
        h.script = { a: [429], b: [429], c: [200] }
        const switches: string[] = []
        const r = await requestChatData(arg({ rotation: rotation(['xcustom:::a', 'xcustom:::b', 'xcustom:::c'], 0, true, switches) }), 'model')
        expect(r.result).toBe('reply from c')
        expect(r.model).toBe('xcustom:::c')
        expect(h.fetches.map((f) => f.model)).toEqual(['a', 'b', 'c'])
        expect(switches).toEqual(['xcustom:::b@1', 'xcustom:::c@2'])
        expect(h.notices).toHaveLength(2)
    })
    test('starts after the picked model and wraps', async () => {
        h.script = { c: [429], a: [200] }
        const r = await requestChatData(arg({ rotation: rotation(['xcustom:::a', 'xcustom:::b', 'xcustom:::c'], 2) }), 'model')
        expect(r.result).toBe('reply from a')
        expect(h.fetches.map((f) => f.model)).toEqual(['c', 'a'])
    })
    test('all 429: at most one lap, then the last failure', async () => {
        h.script = { a: [429], b: [429] }
        const r = await requestChatData(arg({ rotation: rotation(['xcustom:::a', 'xcustom:::b']) }), 'model')
        expect(r.type).toBe('fail')
        expect(r.model).toBe('xcustom:::b')
        expect(h.fetches.map((f) => f.model)).toEqual(['a', 'b'])
    })
    test('all 429 with fallback models: the fallbacks follow', async () => {
        h.script = { a: [429], b: [429], fb: [200] }
        getDatabase().fallbackModels.model = ['xcustom:::fb']
        const r = await requestChatData(arg({ rotation: rotation(['xcustom:::a', 'xcustom:::b']) }), 'model')
        expect(r.result).toBe('reply from fb')
        expect(h.fetches.map((f) => f.model)).toEqual(['a', 'b', 'fb'])
    })
    test('off (retryOn429 false): the usual retries on the same model', async () => {
        h.script = { a: [429] }
        const r = await requestChatData(arg({ rotation: rotation(['xcustom:::a', 'xcustom:::b'], 0, false) }), 'model')
        expect(r.type).toBe('fail')
        expect(h.fetches.map((f) => f.model)).toEqual(['a', 'a', 'a'])
    })
    test('other errors are not 429: the usual retries, no switch', async () => {
        h.script = { a: [500] }
        const r = await requestChatData(arg({ rotation: rotation(['xcustom:::a', 'xcustom:::b']) }), 'model')
        expect(r.type).toBe('fail')
        expect(h.fetches.map((f) => f.model)).toEqual(['a', 'a', 'a'])
    })
    test('stopped: no switch', async () => {
        h.script = { a: [429] }
        const ctl = new AbortController()
        setFetch(vi.fn(async () => {
            h.fetches.push({ model: 'a', status: 429 })
            ctl.abort()
            return new Response('{}', { status: 429, headers: { 'content-type': 'application/json' } })
        }))
        const r = await requestChatData(arg({ rotation: rotation(['xcustom:::a', 'xcustom:::b']) }), 'model', ctl.signal)
        expect(r).toMatchObject({ type: 'fail', result: 'Aborted' })
        expect(h.fetches).toHaveLength(1)
    })
    test('two requests at once: each sees only its own 429', async () => {
        h.script = { a: [429], b: [200], c: [200] }
        const [r1, r2] = await Promise.all([
            requestChatData(arg({ rotation: rotation(['xcustom:::a', 'xcustom:::c']) }), 'model'),
            requestChatData(arg({ rotation: rotation(['xcustom:::b', 'xcustom:::c']) }), 'model'),
        ])
        expect(r1.result).toBe('reply from c')
        expect(r2.result).toBe('reply from b')
        expect(h.fetches.filter((f) => f.model === 'c')).toHaveLength(1)
    })
})

describe('plugin models', () => {
    test('a 429 the plugin\'s own fetch got moves on at once (no same-model retries)', async () => {
        const calls: string[] = []
        const p1 = plugin('yumiA', async (fetched) => { calls.push('A'); await fetched(429); return { success: false, content: 'proxy busy' } })
        const p2 = plugin('yumiB', async (fetched) => { calls.push('B'); await fetched(200); return { success: true, content: 'reply from B' } })
        const r = await requestChatData(arg({ rotation: rotation([p1, p2]) }), 'model')
        expect(r.result).toBe('reply from B')
        expect(r.model).toBe(p2)
        expect(calls).toEqual(['A', 'B'])
    })
    test('a failure text alone (no 429 seen) is not a 429: plugin fails as before', async () => {
        const calls: string[] = []
        const p1 = plugin('yumiA', async (fetched) => { calls.push('A'); await fetched(500); return { success: false, content: '429 Too Many Requests' } })
        const p2 = plugin('yumiB', async () => { calls.push('B'); return { success: true, content: 'x' } })
        const r = await requestChatData(arg({ rotation: rotation([p1, p2]) }), 'model')
        expect(r.type).toBe('fail')
        expect(calls.filter((c) => c === 'B')).toHaveLength(0)
    })
    test('overlapping calls of one plugin: not attributed, no switch', async () => {
        let release!: () => void
        const gate = new Promise<void>((r) => { release = r })
        const calls: string[] = []
        const p1 = plugin('yumiA', async (fetched) => {
            calls.push('A')
            await gate
            await fetched(429)
            return { success: false, content: 'busy' }
        })
        const p2 = plugin('yumiB', async () => { calls.push('B'); return { success: true, content: 'b' } })
        const both = Promise.all([
            requestChatData(arg({ rotation: rotation([p1, p2]) }), 'model'),
            requestChatData(arg({ rotation: rotation([p1, p2]) }), 'model'),
        ])
        await new Promise((r) => setTimeout(r, 20))
        release()
        const [r1, r2] = await both
        expect(r1.type).toBe('fail')
        expect(r2.type).toBe('fail')
        expect(calls.filter((c) => c === 'B')).toHaveLength(0)
    })
    test('a stream already handed out is returned, never moved', async () => {
        const p1 = plugin('yumiA', async (fetched) => {
            await fetched(200)
            return { success: true, content: new ReadableStream<string>({ start(c) { c.enqueue('part'); c.error(new Error('429 later')) } }) }
        })
        const p2 = plugin('yumiB', async () => ({ success: true, content: 'b' }))
        const r = await requestChatData(arg({ rotation: rotation([p1, p2]) }), 'model')
        expect(r.type).toBe('streaming')
        expect(r.model).toBe(p1)
    })
})

describe('fallbackModels without rotation (unchanged)', () => {
    test('the fallback list is used as before', async () => {
        h.script = { fb: [200] }
        getDatabase().fallbackModels.model = ['xcustom:::fb']
        const r = await requestChatData(arg(), 'model')
        expect(r.result).toBe('reply from fb')
        expect(r.model).toBe('xcustom:::fb')
        expect(h.fetches.map((f) => f.model)).toEqual(['fb'])
    })
    test('a plugin model that fails is returned, not moved to a fallback', async () => {
        const p1 = plugin('yumiA', async (fetched) => { await fetched(429); return { success: false, content: 'busy' } })
        getDatabase().fallbackModels.model = [p1, 'xcustom:::fb']
        const r = await requestChatData(arg(), 'model')
        expect(r.type).toBe('fail')
        expect(h.fetches).toHaveLength(0)
    })
})

async function readStream(r: any): Promise<string> {
    const reader = (r.result as ReadableStream<any>).getReader()
    let out = ''
    for (;;) {
        const x = await reader.read()
        if (x.done) break
        out += typeof x.value === 'string' ? x.value : Object.values(x.value ?? {}).join('')
    }
    return out
}

describe('review fixes (0.9.4)', () => {
    test('streaming: the 429 status is recorded and the next model streams', async () => {
        getDatabase().useStreaming = true
        h.script = { a: [429] }
        const switches: string[] = []
        const r = await requestChatData(arg({ useStreaming: true, rotation: rotation(['xcustom:::a', 'xcustom:::b'], 0, true, switches) }), 'model')
        expect(h.fetches.map((f) => `${f.model}:${f.status}:${f.stream}`)).toEqual(['a:429:true', 'b:200:true'])
        expect(r.type).toBe('streaming')
        expect(r.model).toBe('xcustom:::b')
        expect(await readStream(r)).toContain('reply from b')
        expect(switches).toEqual(['xcustom:::b@1'])
    })
    test('all 429 from a picked plugin model: no fallbacks, whatever answered last', async () => {
        const p1 = plugin('yumiA', async (fetched) => { await fetched(429); return { success: false, content: 'busy' } })
        h.script = { b: [429], fb: [200] }
        getDatabase().fallbackModels.model = ['xcustom:::fb']
        const r = await requestChatData(arg({ rotation: rotation([p1, 'xcustom:::b']) }), 'model')
        expect(r.type).toBe('fail')
        expect(h.fetches.map((f) => f.model)).toEqual(['b'])
    })
    test('all 429 from a picked built-in model ending on a plugin: the fallbacks follow', async () => {
        const p1 = plugin('yumiA', async (fetched) => { await fetched(429); return { success: false, content: 'busy' } })
        h.script = { b: [429], fb: [200] }
        getDatabase().fallbackModels.model = ['xcustom:::fb']
        const r = await requestChatData(arg({ rotation: rotation(['xcustom:::b', p1]) }), 'model')
        expect(r.result).toBe('reply from fb')
        expect(h.fetches.map((f) => f.model)).toEqual(['b', 'fb'])
    })
    test('every attempt link to the send signal is removed when the attempt is over', async () => {
        // Listeners left on the send's signal: three attempts leave no more than one.
        async function leftovers(script: Record<string, number[]>, index: number) {
            h.script = script
            const ctl = new AbortController()
            const live = new Set<unknown>()
            const add = ctl.signal.addEventListener.bind(ctl.signal)
            const rem = ctl.signal.removeEventListener.bind(ctl.signal)
            ;(ctl.signal as any).addEventListener = (t: string, f: any, o: any) => { if (t === 'abort') live.add(f); return add(t, f, o) }
            ;(ctl.signal as any).removeEventListener = (t: string, f: any, o: any) => { if (t === 'abort') live.delete(f); return rem(t, f, o) }
            const r = await requestChatData(arg({ rotation: rotation(['xcustom:::a', 'xcustom:::b', 'xcustom:::c'], index) }), 'model', ctl.signal)
            expect(r.result).toBe('reply from c')
            return live.size
        }
        const three = await leftovers({ a: [429], b: [429], c: [200] }, 0)
        h.fetches = []
        const one = await leftovers({ c: [200] }, 2)
        expect(three).toBe(one)
    })
})

describe('plugin call wiring (providerCallWiring.ts, as v3.svelte.ts uses it)', () => {
    function wired(run: (fetched: (status: number) => Promise<unknown>, signal?: AbortSignal) => Promise<any>) {
        const scopes = createPluginCallScopes()
        const fetched = (status: number) => noteFetchStatus(scopes, () => new Promise<{ status: number }>((r) => setTimeout(() => r({ status }), 1)))
        const call = wireProviderCall(async (_a: unknown, sig?: AbortSignal) => run(fetched, sig), createProviderFetchTracker(50, 1000), scopes)
        return { call, fetched }
    }
    test('a call aborted mid-way ends its scope: the next call is not ambiguous', async () => {
        let hang!: () => void
        const gate = new Promise<void>((r) => { hang = r })
        let n = 0
        const w = wired(async (fetched) => {
            n++
            if (n === 1) { await gate; return { success: false, content: 'stopped' } }
            await fetched(429)
            return { success: false, content: 'busy' }
        })
        const c1 = new AbortController(); watchAttempt(c1.signal)
        const first = w.call({}, c1.signal)
        c1.abort()
        const c2 = new AbortController(); watchAttempt(c2.signal)
        await w.call({}, c2.signal)
        expect(attemptWasRateLimited(c2.signal)).toBe(true)
        hang(); await first
    })
    test('a call that answered with a stream has ended its scope: a later call is not ambiguous', async () => {
        let n = 0
        const w = wired(async (fetched) => {
            n++
            if (n === 1) {
                await fetched(200)
                return { success: true, content: new ReadableStream<string>({ start(c) { c.enqueue('x') } }) }
            }
            await fetched(429)
            return { success: false, content: 'busy' }
        })
        const c1 = new AbortController(); watchAttempt(c1.signal)
        const r1 = await w.call({}, c1.signal)
        expect(r1.content).toBeInstanceOf(ReadableStream)
        const c2 = new AbortController(); watchAttempt(c2.signal)
        await w.call({}, c2.signal)
        expect(attemptWasRateLimited(c2.signal)).toBe(true)
        expect(attemptWasRateLimited(c1.signal)).toBe(false)
    })
    test('two calls at once: neither is judged', async () => {
        const w = wired(async (fetched) => { await new Promise((r) => setTimeout(r, 5)); await fetched(429); return { success: false, content: 'busy' } })
        const c1 = new AbortController(); watchAttempt(c1.signal)
        const c2 = new AbortController(); watchAttempt(c2.signal)
        await Promise.all([w.call({}, c1.signal), w.call({}, c2.signal)])
        expect(attemptWasRateLimited(c1.signal)).toBe(false)
        expect(attemptWasRateLimited(c2.signal)).toBe(false)
    })
    test('a fetch the plugin starts after its call ended belongs to no call', async () => {
        let late!: Promise<unknown>
        const w = wired(async (fetched) => {
            setTimeout(() => { late = fetched(429) }, 5)
            return { success: true, content: 'ok' }
        })
        const c1 = new AbortController(); watchAttempt(c1.signal)
        await w.call({}, c1.signal)
        await new Promise((r) => setTimeout(r, 20))
        await late
        expect(attemptStatusOf(c1.signal)?.lastStatus).toBeUndefined()
    })
})

test('a same-model retry starts with the original prompt before plugin hooks', async () => {
    const seen: string[] = []
    const hook = async (messages: any[]) => {
        seen.push(messages[0].content)
        messages[0].content += ' changed'
        return messages
    }
    h.script = { main: [500, 200] }
    pluginV2.replacerbeforeRequest.add(hook)
    try {
        expect((await requestChatData(arg(), 'model')).type).toBe('success')
        expect(seen).toEqual(['hi', 'hi'])
    } finally {
        pluginV2.replacerbeforeRequest.delete(hook)
    }
})
