import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'

// The tracker's app wiring, reduced to what these tests drive.
vi.mock('./center.svelte', () => ({
    notificationState: { settings: { generationCard: true, generationDetail: 'brief', kinds: { generation: { record: true } } } },
    notify: () => ({ id: 'n1' }),
    patchNotification: () => {},
}))
vi.mock('../../lang', () => ({ language: { notifications: new Proxy({}, { get: (_t, k) => k === 'genDone' ? '완료' : k === 'genWords' ? (n: string) => n + '단어' : (...a: unknown[]) => a.join(' ') }), risuHome: {} } }))
vi.mock('../stores.svelte', () => ({ DBState: { db: { characters: [] } }, alertStore: writable(null) }))
vi.mock('../requestLog', () => ({ observeRequestLogs: () => () => {} }))
vi.mock('../tokenizer', () => ({ encodeWithTokenizer: async () => [] }))
vi.mock('../model/usagePricingCatalog', () => ({ peekUsagePriceTable: async () => null }))

import { generationStates, runAwaitedPluginHook } from '../process/generationState'
import {
    generationCards, noticeBody, startTracker, systemNoticeBody, tapProviderResponse, trackGenerationChunk, trackGenerationReceived, trackGenerationResponse, trackGenerationStart,
} from './generationTracker.svelte'

const card = (id: string) => generationCards.items.find(r => r.id === id)

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
    await startTracker()
})
afterEach(() => {
    generationStates.set(new Map())
    vi.advanceTimersByTime(20_000)
    vi.useRealTimers()
})

function begin(id: string, chatKey = `chat-${id}`) {
    generationStates.set(new Map([...(generationStatesValue()), [chatKey, { generationId: id } as any]]))
    trackGenerationStart({ generationId: id, chatKey, model: 'pluginmodel:::[PM] gemini-4-argon (Vertex AI)' })
    vi.advanceTimersByTime(200)
}
function generationStatesValue(): Map<string, any> {
    let v = new Map()
    generationStates.subscribe(m => { v = new Map(m) })()
    return v
}

describe('generation card phases and words', () => {
    it('streaming with thinking: waiting -> thinking -> responding -> done', () => {
        begin('g1')
        expect(card('g1')?.phase).toBe('waiting')
        expect(card('g1')?.words ?? 0).toBe(0)

        trackGenerationChunk('g1', '<Thoughts>\n\n')
        vi.advanceTimersByTime(200)
        expect(card('g1')?.phase).toBe('thinking')

        trackGenerationChunk('g1', '<Thoughts>\n\n생각 하나 둘')
        vi.advanceTimersByTime(200)
        expect(card('g1')).toMatchObject({ phase: 'thinking', thinkingWords: 3, words: 0 })

        trackGenerationChunk('g1', '<Thoughts>\n\n생각 하나 둘\n</Thoughts>\n\n답은')
        vi.advanceTimersByTime(200)
        expect(card('g1')).toMatchObject({ phase: 'responding', thinkingWords: 3, words: 1 })

        trackGenerationChunk('g1', '<Thoughts>\n\n생각 하나 둘\n</Thoughts>\n\n답은 이렇게 된다')
        vi.advanceTimersByTime(200)
        expect(card('g1')?.words).toBe(3)

        trackGenerationReceived('g1')
        generationStates.set(new Map())
        vi.advanceTimersByTime(200)
        expect(card('g1')).toMatchObject({ phase: 'done', words: 3, thinkingWords: 3 })
    })

    it('whole reply at the end: waiting with no numbers, then the final count', () => {
        begin('g2')
        vi.advanceTimersByTime(5000)
        const waiting = card('g2')
        expect(waiting?.phase).toBe('waiting')
        expect(waiting?.words).toBeUndefined()
        expect(waiting?.thinkingWords).toBeUndefined()
        expect(waiting?.outputTokens).toBeUndefined()

        trackGenerationResponse('g2', { type: 'success', result: '<Thoughts>\n\n속으로 생각\n</Thoughts>\n\n한 번에 온 답' })
        vi.advanceTimersByTime(200)
        expect(card('g2')).toMatchObject({ phase: 'finishing', words: 4, thinkingWords: 2 })
    })

    it('keeps each card on its own generation when two run at once', () => {
        begin('a')
        begin('b')
        trackGenerationChunk('a', '하나 둘 셋')
        trackGenerationChunk('b', '<Thoughts>\n\n생각')
        vi.advanceTimersByTime(200)
        expect(card('a')).toMatchObject({ phase: 'responding', words: 3 })
        expect(card('b')).toMatchObject({ phase: 'thinking', thinkingWords: 1, words: 0 })
    })

    it('a stopped reply ends as aborted with its partial count', () => {
        const ac = new AbortController()
        generationStates.set(new Map([['chat-s', { generationId: 's' } as any]]))
        trackGenerationStart({ generationId: 's', chatKey: 'chat-s', abortSignal: ac.signal })
        trackGenerationChunk('s', '부분 답')
        vi.advanceTimersByTime(200)
        ac.abort()
        generationStates.set(new Map())
        vi.advanceTimersByTime(10)
        expect(card('s')).toMatchObject({ phase: 'aborted', words: 2 })
    })

    it('a plugin returning the reply whole: words read from the model response it fetched', async () => {
        begin('up')
        const events = [
            { candidates: [{ content: { parts: [{ text: '생각 하나 둘', thought: true }] } }] },
            { candidates: [{ content: { parts: [{ text: '답은 ' }] } }] },
            { candidates: [{ content: { parts: [{ text: '세 단어다' }] } }] },
        ].map(e => new TextEncoder().encode(`data: ${JSON.stringify(e)}\r\n\r\n`))
        let push: (i: number) => void = () => {}
        const upstream = new ReadableStream<Uint8Array>({ start(c) { push = (i) => i < events.length ? c.enqueue(events[i]) : c.close() } })
        const received: Uint8Array[] = []
        let plugin!: ReadableStreamDefaultReader<Uint8Array>
        await runAwaitedPluginHook(async () => {
            const res = tapProviderResponse(new Response(upstream, { headers: { 'content-type': 'text/event-stream' } }))
            plugin = res.body!.getReader()
        }, { generationId: 'up' })
        const step = async (i: number) => {
            push(i)
            const r = await plugin.read()
            if (r.value) received.push(r.value)
            await vi.advanceTimersByTimeAsync(200)
        }
        await step(0)
        expect(card('up')).toMatchObject({ phase: 'thinking', thinkingWords: 3, wordSource: 'upstream' })
        await step(1)
        await step(2)
        expect(card('up')).toMatchObject({ phase: 'responding', words: 3, thinkingWords: 3 })
        // the plugin got the very same bytes
        expect(received.map(b => new TextDecoder().decode(b))).toEqual(events.map(b => new TextDecoder().decode(b)))
        // then the plugin hands its own text: it takes over (thinking it did not pass on stays)
        trackGenerationResponse('up', { type: 'success', result: '답은 세 단어다 끝' })
        await vi.advanceTimersByTimeAsync(200)
        expect(card('up')).toMatchObject({ words: 4, thinkingWords: 3, wordSource: 'reply' })
    })

    it('a response fetched while two provider calls are awaited is not given to either card', async () => {
        begin('p1')
        begin('p2')
        const body = new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: '남의 답' } }] })}\n\n`)
        let release!: () => void
        const hold = new Promise<void>(r => { release = r })
        const a = runAwaitedPluginHook(() => hold, { generationId: 'p1' })
        let text = ''
        await runAwaitedPluginHook(async () => {
            text = await tapProviderResponse(new Response(body)).text()
        }, { generationId: 'p2' })
        release(); await a
        await vi.advanceTimersByTimeAsync(200)
        expect(text).toContain('남의 답')
        expect(card('p1')?.words ?? 0).toBe(0)
        expect(card('p2')?.words ?? 0).toBe(0)
        expect(card('p1')?.receivedBytes ?? 0).toBe(0)
    })

    it('notices carry the word count: center entry and system notification', () => {
        begin('n1')
        trackGenerationResponse('n1', { type: 'success', result: '하나 둘 셋 넷' })
        vi.advanceTimersByTime(200)
        expect(systemNoticeBody('n1', '하나 둘 셋 넷')).toBe('gemini-4-argon · 완료 · 4단어\n하나 둘 셋 넷')
        expect(systemNoticeBody(undefined, '답')).toBe('완료 · 1단어\n답')
        const rec = card('n1')!
        expect(noticeBody({ ...rec, phase: 'done', endedAt: rec.startedAt + 1000 }).startsWith('gemini-4-argon · 4단어 · ')).toBe(true)
    })

    it('a long stream stays cheap (incremental count)', () => {
        begin('long')
        let text = '<Thoughts>\n\n'
        const started = process.hrtime.bigint()
        for (let i = 0; i < 4000; i++) {
            text += `생각${i} `
            trackGenerationChunk('long', text)
            if (i % 20 === 0) vi.advanceTimersByTime(150)
        }
        text += '\n</Thoughts>\n\n'
        for (let i = 0; i < 20000; i++) {
            text += `단어${i} `
            trackGenerationChunk('long', text)
            if (i % 20 === 0) vi.advanceTimersByTime(150)
        }
        vi.advanceTimersByTime(150)
        expect(card('long')).toMatchObject({ phase: 'responding', words: 20000, thinkingWords: 4000 })
        expect(Number(process.hrtime.bigint() - started) / 1e6).toBeLessThan(3000)
    })
})

describe('errors of several replies (0.8.5)', () => {
    it('an error the screen shows for reply A lands on A only, while B holds the send lock', async () => {
        const { setPluginHookScopeProvider } = await import('../process/generationState')
        const { alertStore } = await import('../stores.svelte') as any
        const { alertGenerationError } = await import('./generationTracker.svelte')
        begin('ea', 'chat-ea')
        begin('eb', 'chat-eb')
        setPluginHookScopeProvider(() => 'chat-eb') // B's send holds the lock now
        try {
            alertGenerationError('chat-ea', new Error('A failed'), (e) => alertStore.set({ type: 'error', msg: String((e as Error).message) }))
        } finally {
            setPluginHookScopeProvider(null)
            alertStore.set(null)
        }
        generationStates.set(new Map())
        vi.advanceTimersByTime(200)
        expect(card('ea')?.phase).toBe('failed')
        expect(card('eb')?.phase).toBe('done')
    })

    it('an error raised in the send holding the lock still lands on that send', async () => {
        const { setPluginHookScopeProvider } = await import('../process/generationState')
        const { alertStore } = await import('../stores.svelte') as any
        begin('ha', 'chat-ha')
        begin('hb', 'chat-hb')
        setPluginHookScopeProvider(() => 'chat-hb')
        try {
            alertStore.set({ type: 'error', msg: 'B failed' })
        } finally {
            setPluginHookScopeProvider(null)
            alertStore.set(null)
        }
        generationStates.set(new Map())
        vi.advanceTimersByTime(200)
        expect(card('hb')?.phase).toBe('failed')
        expect(card('ha')?.phase).toBe('done')
    })
})
