// setDatabase golden (0.9.0 R0, for R2): pins the whole database setDatabase
// produces (defaults + migrations) for a few representative inputs, before R2
// moves it into its own module and turns the defaults into a table. A default
// that changes value here changes existing users' settings: a snapshot change
// needs a written reason (test/golden/README.md).
// Snapshots: test/golden/snapshots/G14/*.json.
//
// Real: setDatabase and everything it calls (preset defaults, memory preset
// and translator preset migrations, prompt template normalisation).
// Fixed: uuid v4 (counter), Date.now (fake clock), Math.random. Mocked: the
// store holder, globalApi, alerts, lang (changeLanguage recorded).
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { Unpackr } from 'msgpackr'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({ uuid: 0, calls: [] as any[] }))

vi.mock('uuid', () => ({
    v4: () => `uuid-${String(++h.uuid).padStart(4, '0')}`,
}))
vi.mock('../stores.svelte', () => {
    const state: { db: any } = { db: {} }
    const noopStore = { subscribe: (fn: (v: unknown) => void) => { fn(0); return () => {} }, set: () => {}, update: () => {} }
    return { DBState: state, selectedCharID: noopStore, selIdState: { selId: -1 } }
})
vi.mock('../globalApi.svelte', () => ({
    forageStorage: { realStorage: null },
    downloadFile: () => {},
    saveAsset: () => Promise.resolve(''),
}))
vi.mock('../alert', () => ({
    notifySuccess: (m: string) => { h.calls.push({ notifySuccess: m }) },
    notifyWarning: (m: string) => { h.calls.push({ notifyWarning: m }) },
    alertError: (m: string) => { h.calls.push({ alertError: m }) },
}))
// setDatabase reads no language string; the real module costs minutes to transform.
vi.mock('../../lang', () => ({
    language: {},
    changeLanguage: (l: string) => { h.calls.push({ changeLanguage: l }) },
}))

const { setDatabase } = await import('./database.svelte')
const stores = await import('../stores.svelte')

const SNAP = '../../../test/golden/snapshots/G14/'
const pretty = (v: unknown) => JSON.stringify(v, (_k, val) => {
    if (val === undefined) return '<undefined>'
    if (typeof val === 'number' && !Number.isFinite(val)) return `<${val}>`
    if (val instanceof Uint8Array) return `<bytes ${val.length}>`
    return val
}, 2) + '\n'

function run(input: any) {
    h.uuid = 0
    h.calls = []
    const data = structuredClone(input)
    setDatabase(data)
    return {
        sameObjectInStore: stores.DBState.db === data,
        calls: h.calls,
        db: data,
    }
}

beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-02T03:04:05.000Z'))
})
afterAll(() => {
    vi.useRealTimers()
})
beforeEach(() => {
    vi.spyOn(Math, 'random').mockReturnValue(0.25)
})

// A database with only what the screen needs to show one character and chat.
const minimal = {
    characters: [{
        type: 'character', chaId: 'char-1', name: 'Alice', desc: 'd', firstMessage: 'hi', chatPage: 0,
        chats: [{ id: 'chat-1', name: 'Chat 1', message: [{ role: 'char', data: 'hi' }], note: '', localLore: [], fmIndex: -1, isStreaming: true }],
    }],
    username: 'Me',
    language: 'ko',
}

// Fields written by older versions (RisuAI / PocketRisu / earlier RisuPost)
// that setDatabase migrates or repairs.
const legacy = {
    characters: [
        {
            type: 'character', chaId: 'char-1', name: 'Alice', chatPage: 0,
            chats: [
                { id: 'chat-1', message: [], note: '', isStreaming: true, activeStreamingDisplayOptimizationMode: 'off' },
                { id: 'chat-2', _stub: true },
                null,
            ],
        },
        { type: 'group', chaId: 'group-1', name: 'Group', chatPage: 0, chats: [] },
    ],
    username: 'Old User',
    userIcon: 'icon-asset',
    userNote: 'old note',
    personas: [],
    language: 'en',
    apiType: 'openrouter',
    aiModel: 'openrouter',
    top_p: '0.9',
    temperature: 60,
    formatingOrder: ['main', 'description', 'chats', 'lastChat', 'jailbreak', 'lorebook', 'globalNote', 'authorNote'],
    openrouterProvider: 'Anthropic',
    antiClaudeOverload: true,
    largeChatPerformanceMode: 'off',
    showFolderName: true,
    characterOrder: ['char-1', { id: 'folder-1', name: 'F', data: ['group-1'], color: '' }, { id: 'folder-2', name: 'G', data: [], color: '', nodeOnlyDisplay: 'icon' }],
    loreBook: [{ name: 'Only', data: [] }],
    loreBookPage: 5,
    sdProvider: 'kei',
    NAIImgConfig: { width: 832, height: 1216, sampler: 'k_euler', steps: 28, scale: 5 },
    nodeOnlyStandardChatWidth: 'giant',
    colorSchemeName: 'default',
    colorScheme: { bgcolor: '#000000', darkbg: '#111111', borderc: '#222222', selected: '#333333', draculared: '#ff5555', textcolor: '#ffffff', textcolor2: '#aaaaaa', darkBorderc: '#444444', darkbutton: '#555555', type: 'light' },
    enableScrollToActiveChar: false,
    hotkeys: [{ key: 'r', ctrl: true, alt: true, action: 'reroll' }],
    fallbackModels: { model: ['', 'gpt-4o'], memory: [''], emotion: [], translate: [], otherAx: [] },
    hypaCustomSettings: { url: 'http://x' },
    supaMemoryPrompt: 'old summarize prompt',
    hypaV3Settings: { memoryTokensRatio: 0.3, extraSummarizationRatio: 0, maxChatsPerSummary: 6 },
    hypaV3: true,
    hypav2: false,
    promptTemplate: [{ type: 'plain', text: 'main', role: 'system', type2: 'main' }, { type: 'chat', rangeStart: 0, rangeEnd: 'end' }],
    botPresets: [
        { name: 'Old A', apiType: 'gpt35', openrouterProvider: 'OpenAI', promptTemplate: [{ type: 'plain', text: 'x', role: 'system', type2: 'normal' }] },
        { name: 'Old B', id: 'preset-b', localNetworkMode: 'yes', localNetworkTimeoutSec: 'soon' },
    ],
    botPresetsId: 0,
    localNetworkMode: 'yes',
}

function frozenBackupDb() {
    // The 0.7.4 backup G7 keeps frozen (test/golden/fixtures/backup): its
    // database.risudat frame, decoded the way G7 decodes it.
    const buf = readFileSync(path.join(process.cwd(), 'test/golden/fixtures/backup/golden-0.7.4.bin'))
    let o = 0
    while (o < buf.length) {
        const nl = buf.readUInt32LE(o); o += 4
        const name = buf.toString('utf-8', o, o + nl); o += nl
        const dl = buf.readUInt32LE(o); o += 4
        const data = buf.subarray(o, o + dl); o += dl
        if (name !== 'database.risudat') continue
        const MAGIC = Buffer.from([0, 82, 73, 83, 85, 83, 65, 86, 69, 0])
        if (!data.subarray(0, 10).equals(MAGIC) || data[10] !== 7) throw new Error('unexpected risudat header')
        return new Unpackr({ int64AsType: 'number', useRecords: false }).decode(data.subarray(11))
    }
    throw new Error('no database frame')
}

describe('G14 setDatabase golden', () => {
    test('empty database {}', async () => {
        await expect(pretty(run({}))).toMatchFileSnapshot(SNAP + 'empty.json')
    })
    test('minimal database (one character, one chat)', async () => {
        await expect(pretty(run(minimal))).toMatchFileSnapshot(SNAP + 'minimal.json')
    })
    test('database with legacy fields', async () => {
        await expect(pretty(run(legacy))).toMatchFileSnapshot(SNAP + 'legacy.json')
    })
    test('frozen 0.7.4 backup database (G7 fixture)', async () => {
        await expect(pretty(run(frozenBackupDb()))).toMatchFileSnapshot(SNAP + 'frozen-0.7.4.json')
    })
    test('setDatabase is idempotent on its own output (empty and legacy)', () => {
        for (const input of [{}, legacy, minimal]) {
            const once = run(input).db
            const twice = run(once).db
            expect(pretty(twice)).toBe(pretty(once))
        }
    })
})
