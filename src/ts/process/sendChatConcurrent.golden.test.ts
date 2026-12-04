// G11 concurrent sends through the real sendChat (0.9.0 R0, for R3): two
// chats send at the same time and each reply must land in its own chat only,
// whichever chat the screen shows and in whichever order the model answers.
// Unlike concurrentSends.test.ts (a stand-in pipeline with sendChat's shape),
// this runs the real sendChat → sendChatPinned with the real generationPin,
// generationState, prompt assembly, CBS parser, scripts and triggers; only the
// request layer is fake (requestChatData answers when the test says so), plus
// leaves that need a browser or the network (tokenizer counts characters,
// alerts and save scheduling are recorded, TTS / image / embeddings / Lua /
// memory are off). R3 changes how the send names its target chat; these
// tests must keep passing through it.
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

type Gate = { prompt: string, model: string, answer: (text: string) => void }

const h = vi.hoisted(() => ({
    gates: [] as Gate[],
    waiting: [] as (() => void)[],
    calls: [] as any[],
}))

// The fake model request. Like the real transports (request/*.ts → globalFetch),
// it waits for the answer inside yieldLane(arg.laneHold): the send lets the
// send lock go while the model is thinking, so another chat can send.
vi.mock('./request/request', async () => {
    const { yieldLane } = await import('./generationPin')
    return {
        requestChatData: async (arg: any, model: string) => {
            const lastUser = [...(arg.formated ?? [])].reverse().find((m: any) => m.role === 'user')
            const prompt = String(lastUser?.content ?? '')
            h.calls.push({ request: prompt, model })
            const text = await yieldLane(arg.laneHold, () => new Promise<string>((answer) => {
                h.gates.push({ prompt, model, answer })
                for (const w of h.waiting.splice(0)) w()
            }))
            return { type: 'success', result: text }
        },
    }
})
vi.mock('../tokenizer', () => {
    const count = async (s: unknown) => String(s ?? '').length
    return {
        tokenize: count,
        tokenizeNum: async (s: unknown) => [...String(s ?? '')].map((_, i) => i),
        encode: async (s: unknown) => [...String(s ?? '')].map((_, i) => i),
        ChatTokenizer: class {
            async tokenizeChat(m: any) { return String(m?.content ?? '').length + 1 }
            async tokenizeChats(ms: any[]) { let n = 0; for (const m of ms) n += String(m?.content ?? '').length + 1; return n }
            async tokenizeMultiModal() { return 0 }
        },
    }
})
vi.mock('../globalApi.svelte', () => ({
    forageStorage: { realStorage: null, isAccount: false },
    readImage: async () => new Uint8Array(),
    requestImmediateSave: async () => { h.calls.push({ save: 'immediate' }) },
    resolvePrioritizedAssetManifestNames: () => [],
    trackCharacterForSave: () => {},
    trackChatForSave: (chaId: string, chatId: string) => { h.calls.push({ trackChatForSave: [chaId, chatId] }) },
    aiWatermarkingLawApplies: () => false,
    getFileSrc: async (p: string) => p,
    prefetchAssetManifests: () => {},
    loadAssetManifestItems: async () => [],
    downloadFile: () => {},
    saveAsset: async () => '',
    globalFetch: async () => ({ ok: false, data: null }),
}))
vi.mock('../alert', () => {
    const rec = (kind: string) => (m: unknown) => { h.calls.push({ [kind]: String(m) }) }
    return {
        alertError: rec('alertError'), alertNormal: rec('alertNormal'), notifyError: rec('notifyError'),
        notifyInfo: rec('notifyInfo'), notifySuccess: rec('notifySuccess'), notifyWarning: rec('notifyWarning'),
        alertInput: async () => '', alertSelect: async () => '0', alertConfirm: async () => true, alertWait: rec('alertWait'),
        alertClear: () => {}, alertToast: rec('alertToast'), alertStore: writable({ type: 'none', msg: '' }),
    }
})
vi.mock('../../lang', () => {
    const deep = (pathName: string): any => new Proxy({}, {
        get: (_t, k) => k === Symbol.toPrimitive ? () => pathName : k === 'toString' ? () => pathName : deep(`${pathName}.${String(k)}`),
    })
    return { language: deep('language'), changeLanguage: () => {} }
})
vi.mock('src/lang', () => {
    const deep = (pathName: string): any => new Proxy({}, {
        get: (_t, k) => k === Symbol.toPrimitive ? () => pathName : k === 'toString' ? () => pathName : deep(`${pathName}.${String(k)}`),
    })
    return { language: deep('language'), changeLanguage: () => {} }
})
vi.mock('./tts', () => ({ sayTTS: async () => {} }))
vi.mock('./stableDiff', () => ({ stableDiff: async () => false, generateAIImage: async () => false }))
vi.mock('./embedding/addinfo', () => ({ additionalInformations: async () => '' }))
vi.mock('./transformers', () => ({ runImageEmbedding: async () => [] }))
vi.mock('./inlayScreen', () => ({ runInlayScreen: (_c: unknown, text: string) => ({ text }) }))
vi.mock('./scriptings', () => ({
    runLuaEditTrigger: async (_c: unknown, _m: unknown, d: unknown) => d,
    runScripted: async (_code: string, arg: any) => ({ chat: arg.chat, stopSending: false }),
    runLuaButtonTrigger: async () => {},
}))
vi.mock('./memory/hypav3', () => ({ hypaMemoryV3: async () => ({ currentTokens: 0, chats: [] }) }))
vi.mock('./memory/hypamemory', () => ({ HypaProcesser: class { async addText() {} async similaritySearch() { return [] } } }))
vi.mock('./modules', () => ({
    getModules: () => [], getModuleAssets: () => [], getModuleLorebooks: () => [], getModuleRegexScripts: () => [],
    getModuleTriggers: () => [], getModuleToggles: () => '', moduleUpdate: () => {}, refreshModules: () => {},
}))
vi.mock('../notifications/generationTracker.svelte', () => ({
    systemNoticeBody: () => '', trackGenerationChunk: () => {}, trackGenerationPrepare: () => {},
    trackGenerationReceived: () => {}, trackGenerationResponse: () => {}, trackGenerationStart: () => {},
    noteGenerationStage: () => {}, alertGenerationError: () => {},
}))

const { setDatabase } = await import('../storage/database.svelte')
const stores = await import('../stores.svelte')
const pin = await import('./generationPin')
const gs = await import('./generationState')
const { sendChat } = await import('./index.svelte')

const tick = () => new Promise<void>((r) => setTimeout(r, 0))
async function nextRequest(): Promise<Gate> {
    for (let i = 0; i < 200; i++) {
        const g = h.gates.shift()
        if (g) return g
        await new Promise<void>((r) => { h.waiting.push(r); setTimeout(r, 5) })
    }
    throw new Error('no request reached the model: ' + JSON.stringify(h.calls))
}

function character(chaId: string, name: string, chatId: string, userText: string) {
    return {
        type: 'character', chaId, name, desc: `${name} desc`, firstMessage: `I am ${name}.`, chatPage: 0,
        notes: '', personality: '', scenario: '', exampleMessage: '', systemPrompt: '', postHistoryInstructions: '',
        alternateGreetings: [], tags: [], creator: '', characterVersion: '', creatorNotes: '',
        globalLore: [], customscript: [],
        // an output trigger that writes the replying character's name (CBS,
        // read through "the current character") into a chat variable
        triggerscript: [{ comment: '', type: 'output', conditions: [], effect: [
            { type: 'v2SetVar', operator: '=', var: 'repliedBy', value: '{{char}}', valueType: 'value', indent: 0 },
            { type: 'v2SetVar', operator: '+=', var: 'replies', value: '1', valueType: 'value', indent: 0 },
        ] }], emotionImages: [], bias: [], viewScreen: 'none',
        chaIdHistory: [], utilityBot: false, sdData: [], additionalAssets: [], ttsMode: '', ttsSpeech: '',
        loreSettings: undefined, lorePlus: false, inlayViewScreen: false, newGenData: undefined, image: '',
        chats: [{
            id: chatId, name: 'Chat', note: '', localLore: [], fmIndex: -1, scriptstate: {},
            message: [{ role: 'user', data: userText, chatId: `${chatId}-m0` }],
        }],
    }
}

function freshDb() {
    const db: any = {}
    setDatabase(db)
    db.characters = [
        character('A', 'Alice', 'chat-a', 'question for A'),
        character('B', 'Bob', 'chat-b', 'question for B'),
    ]
    db.useStreaming = false
    db.autoContinueChat = false
    db.emotionPrompt2 = ''
    db.ttsAutoSpeech = false
    db.translator = ''
    db.autoTranslate = false
    db.useAutoTranslateInput = false
    return db
}

function chatView() {
    return stores.DBState.db.characters.map((c: any) => ({
        chaId: c.chaId,
        messages: c.chats[0].message.map((m: any) => `${m.role}: ${m.data}`),
    }))
}
function varView() {
    return stores.DBState.db.characters.map((c: any) => ({ chaId: c.chaId, scriptstate: c.chats[0].scriptstate }))
}
const bothReplied = [
    { chaId: 'A', scriptstate: { $repliedBy: 'Alice', $replies: '1' } },
    { chaId: 'B', scriptstate: { $repliedBy: 'Bob', $replies: '1' } },
]

beforeEach(() => {
    h.gates = []
    h.waiting = []
    h.calls = []
    pin.resetGenerationPins()
    gs.endAllGenerations()
    freshDb()
    stores.selectedCharID.set(0)
})
afterEach(() => {
    gs.endAllGenerations()
    pin.resetGenerationPins()
})

describe('G11 two chats send at once (real sendChat, fake request layer)', () => {
    test('B is sent before A reaches the model (waits for the send lock), answers in reverse order', async () => {
        const sendA = sendChat()
        stores.selectedCharID.set(1)
        const sendB = sendChat()
        const first = await nextRequest()
        const second = await nextRequest()
        const byPrompt = (t: string) => [first, second].find((g) => g.prompt.includes(t))!
        expect([first, second].map((g) => g.prompt.includes('question for A') ? 'A' : 'B').sort()).toEqual(['A', 'B'])
        byPrompt('question for B').answer('reply to B')
        byPrompt('question for A').answer('reply to A')
        expect(await Promise.all([sendA, sendB])).toEqual([true, true])
        expect(chatView()).toEqual([
            { chaId: 'A', messages: ['user: question for A', 'char: reply to A'] },
            { chaId: 'B', messages: ['user: question for B', 'char: reply to B'] },
        ])
        expect(varView()).toEqual(bothReplied)
    })

    test('a single send writes its reply into its chat', async () => {
        const done = sendChat()
        const g = await nextRequest()
        expect(g.prompt).toContain('question for A')
        g.answer('reply to A')
        expect(await done).toBe(true)
        expect(chatView()).toEqual([
            { chaId: 'A', messages: ['user: question for A', 'char: reply to A'] },
            { chaId: 'B', messages: ['user: question for B'] },
        ])
    })

    test('B answers first while the screen shows B: each reply lands in its own chat', async () => {
        const sendA = sendChat()
        const gateA = await nextRequest()
        // the user opens B and sends there while A is still waiting for its reply
        stores.selectedCharID.set(1)
        const sendB = sendChat()
        const gateB = await nextRequest()
        expect(gateA.prompt).toContain('question for A')
        expect(gateB.prompt).toContain('question for B')
        gateB.answer('reply to B')
        expect(await sendB).toBe(true)
        gateA.answer('reply to A')
        expect(await sendA).toBe(true)
        expect(chatView()).toEqual([
            { chaId: 'A', messages: ['user: question for A', 'char: reply to A'] },
            { chaId: 'B', messages: ['user: question for B', 'char: reply to B'] },
        ])
        expect(varView()).toEqual(bothReplied)
    })

    test('A answers first while the screen shows B, then the screen goes back to A before B answers', async () => {
        const sendA = sendChat()
        const gateA = await nextRequest()
        stores.selectedCharID.set(1)
        const sendB = sendChat()
        const gateB = await nextRequest()
        gateA.answer('reply to A')
        expect(await sendA).toBe(true)
        stores.selectedCharID.set(0)
        await tick()
        gateB.answer('reply to B')
        expect(await sendB).toBe(true)
        expect(chatView()).toEqual([
            { chaId: 'A', messages: ['user: question for A', 'char: reply to A'] },
            { chaId: 'B', messages: ['user: question for B', 'char: reply to B'] },
        ])
        expect(varView()).toEqual(bothReplied)
    })
})
