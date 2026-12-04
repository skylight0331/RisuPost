// G13 HypaV3 memory golden (0.9.0 R0, for R3's "memory" stage): pins what
// hypaMemoryV3 does with a chat that does / does not fit the context — which
// messages it summarises, the summary request body it sends, the chats it
// hands back, the token count and the hypaV3Data it leaves on the chat.
// Snapshots: test/golden/snapshots/G13/*.json.
//
// Real: hypaMemoryV3 (main implementation), summarize, memory preset lookup,
// setDatabase defaults, generationPin. Fake: the request layer
// (requestChatData answers "SUMMARY n of <first message>"), the tokenizer
// (one token per character + 1 per message), Math.random. Not covered: the
// similarity part (embeddings: similarMemoryRatio is 0 here), the experimental
// implementation, local WebLLM summarisation.
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ requests: [] as any[], n: 0 }))

vi.mock('../request/request', () => ({
    requestChatData: async (arg: any, model: string) => {
        h.requests.push({ model, formated: arg.formated, useStreaming: arg.useStreaming, noMultiGen: arg.noMultiGen })
        const body = String(arg.formated.find((m: any) => m.role === 'user')?.content ?? '')
        return { type: 'success', result: `<Thoughts>hidden</Thoughts>SUMMARY ${++h.n} of ${body.split('\n')[0]}` }
    },
}))
vi.mock('../webllm', () => ({ chatCompletion: async () => { throw new Error('local model not expected') }, unloadEngine: async () => {} }))
vi.mock('./hypamemory', () => ({
    HypaProcesser: class {}, similarity: () => 0, contextHash: () => '', getPersistedHypaVector: async () => null, setPersistedHypaVector: async () => {},
}))
vi.mock('./hypamemoryv2', () => ({ HypaProcessorV2: class {} }))
vi.mock('./contextualEmbedding', () => ({ isContextModel: () => false, getContextProvider: () => null }))
vi.mock('../../stores.svelte', () => {
    const state: { db: any } = { db: {} }
    return { DBState: state, selectedCharID: writable(0), selIdState: { selId: 0 }, hypaV3ProgressStore: writable({}) }
})
vi.mock('../../globalApi.svelte', () => ({ forageStorage: { realStorage: null }, downloadFile: () => {}, saveAsset: async () => '' }))
vi.mock('../../alert', () => ({ notifySuccess: () => {}, notifyWarning: () => {}, alertError: () => {} }))
vi.mock('../../../lang', () => ({ language: {}, changeLanguage: () => {} }))

const { setDatabase } = await import('../../storage/database.svelte')
const stores = await import('../../stores.svelte')
const pin = await import('../generationPin')
const { hypaMemoryV3 } = await import('./hypav3')

const SNAP = '../../../../test/golden/snapshots/G13/'
const pretty = (v: unknown) => JSON.stringify(v, (_k, val) => val === undefined ? '<undefined>' : val, 2) + '\n'

const tokenizer = {
    async tokenizeChat(m: any) { return String(m?.content ?? '').length + 1 },
    async tokenizeChats(ms: any[]) { let n = 0; for (const m of ms) n += String(m?.content ?? '').length + 1; return n },
}

function chats(count: number) {
    const out: any[] = []
    for (let i = 0; i < count; i++) {
        const role = i % 2 === 0 ? 'user' : 'assistant'
        out.push({ role, content: `${role === 'user' ? 'U' : 'A'}${i}: ${'word '.repeat(8)}`.trim(), memo: `m${i}` })
    }
    return out
}

function setup(settings: Record<string, unknown>, room: Record<string, unknown> = {}) {
    const db: any = {}
    setDatabase(db)
    db.maxResponse = 50
    db.subModel = 'gpt4o-mini'
    Object.assign(db.hypaV3Presets[0].settings, settings)
    // the memory preset setDatabase migrated from hypaV3Presets[0] is the active one
    for (const p of db.memoryPresets ?? []) if (p.canon?.settings) Object.assign(p.canon.settings, settings)
    // the chat uses the HypaV3 memory preset setDatabase made from the defaults
    const chat = { id: 'chat-1', message: [], note: '', memoryPresetId: db.memoryPresets?.[0]?.id, ...room }
    db.characters = [{ type: 'character', chaId: 'A', name: 'Alice', chatPage: 0, chats: [chat] }]
    stores.DBState.db = db
    return { db, char: db.characters[0], room: chat }
}

async function run(name: string, n: number, currentTokens: number, maxContext: number, settings: Record<string, unknown>, room: Record<string, unknown> = {}) {
    h.requests = []
    h.n = 0
    const { char, room: chat } = setup(settings, room)
    const input = chats(n)
    let result: any
    let error: string | null = null
    try {
        result = await hypaMemoryV3(input, currentTokens, maxContext, chat as any, char as any, tokenizer as any)
    } catch (e: any) {
        error = String(e?.message ?? e)
    }
    return { name, input: { messages: n, currentTokens, maxContext, settings }, error, result, hypaV3Data: (chat as any).hypaV3Data, requests: h.requests }
}

const base = { summarizationModel: 'subModel', similarMemoryRatio: 0, recentMemoryRatio: 0.5, memoryTokensRatio: 0.2, extraSummarizationRatio: 0, maxChatsPerSummary: 4, queryChatCount: 2, enableSimilarityCorrection: false, preserveOrphanedMemory: false, doNotSummarizeUserMessage: false, summaryChunkSeparator: '\\n\\n', useExperimentalImpl: false }

beforeEach(() => {
    pin.resetGenerationPins()
    let seq = 0
    vi.spyOn(Math, 'random').mockImplementation(() => [0.2, 0.7, 0.4, 0.9, 0.1][seq++ % 5])
    vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('G13 hypaMemoryV3 golden', () => {
    test('chat fits: nothing summarised', async () => {
        const total = (await tokenizer.tokenizeChats(chats(6))) + 50
        await expect(pretty(await run('fits', 6, total, 10_000, base))).toMatchFileSnapshot(SNAP + 'fits.json')
    })
    test('chat over the limit: summarises the oldest messages in chunks', async () => {
        const total = (await tokenizer.tokenizeChats(chats(14))) + 50
        await expect(pretty(await run('over-limit', 14, total, 420, base))).toMatchFileSnapshot(SNAP + 'over-limit.json')
    })
    test('over the limit with room for memory: recent and random summaries are injected', async () => {
        const total = (await tokenizer.tokenizeChats(chats(20))) + 50
        const settings = { ...base, memoryTokensRatio: 0.5, recentMemoryRatio: 0.4 }
        await expect(pretty(await run('over-limit-roomy', 20, total, 700, settings))).toMatchFileSnapshot(SNAP + 'over-limit-roomy.json')
    })
    test('summary prompt with {{slot}} (ChatML), user messages skipped', async () => {
        const total = (await tokenizer.tokenizeChats(chats(14))) + 50
        const settings = { ...base, doNotSummarizeUserMessage: true, summarizationPrompt: '<|im_start|>system\nSummarize:\n{{slot}}<|im_end|>' }
        await expect(pretty(await run('slot-prompt', 14, total, 420, settings))).toMatchFileSnapshot(SNAP + 'slot-prompt.json')
    })
    test('existing summary: resumes after it, drops an orphaned one', async () => {
        const total = (await tokenizer.tokenizeChats(chats(14))) + 50
        const hypaV3Data = { summaries: [
            { text: 'old summary of m0-m3', chatMemos: ['m0', 'm1', 'm2', 'm3'], isImportant: true },
            { text: 'orphan', chatMemos: ['gone-1'], isImportant: false },
        ] }
        await expect(pretty(await run('resume', 14, total, 420, base, { hypaV3Data }))).toMatchFileSnapshot(SNAP + 'resume.json')
    })
    test('too few messages to summarise returns an error result', async () => {
        await expect(pretty(await run('too-few', 3, 5000, 100, base))).toMatchFileSnapshot(SNAP + 'too-few.json')
    })
    test('recent + similar ratio above 1 returns an error result', async () => {
        await expect(pretty(await run('bad-ratio', 4, 100, 1000, { ...base, recentMemoryRatio: 0.8, similarMemoryRatio: 0.5 }))).toMatchFileSnapshot(SNAP + 'bad-ratio.json')
    })
})
