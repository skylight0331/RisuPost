// 0.9.4 model rotation at the send level (real sendChat with the G17
// harness: recording request layer, fake tokenizer). What send/setup.ts picks
// reaches requestChatData (rotation.models[index]) and the message's
// generationInfo; previews do not move the turn, a reroll moves it, continue
// keeps the model of the continued reply; a model-preset chat is left alone;
// rotation off leaves the request arguments as they were.
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

type Responder = (arg: any, model: string) => any | Promise<any>

const h = vi.hoisted(() => ({
    responses: [] as Responder[],
    calls: [] as any[],
    requests: [] as any[],
    tokenCalls: 0,
    tokenTotal: 0,
    /** Use the real request layer (requestChatData) instead of the scripted responses. */
    realRequest: false,
    /** The network under the real request layer (globalFetch). */
    net: null as null | ((url: string, arg: any) => Promise<any>),
}))

function snapshotArg(arg: any): any {
    return JSON.parse(JSON.stringify(arg, (k, v) => {
        if (k === 'currentChar') return v ? `<char:${v.chaId}>` : v
        if (k === 'laneHold') return v ? '<hold>' : v
        if (typeof v === 'function') return '<fn>'
        if (v === undefined) return '<undefined>'
        return v
    }))
}

vi.mock('./mcp/mcp', () => ({ getTools: async () => [], callTool: async () => [], encodeToolCall: () => '', decodeToolCall: () => null }))
vi.mock('./request/request', async (importOriginal) => {
    const { yieldLane } = await import('./generationPin')
    const actual = await importOriginal<any>()
    return {
        ...actual,
        requestChatData: async (arg: any, model: string, signal?: AbortSignal) => {
            h.requests.push({ model, signal: !!signal, arg: snapshotArg(arg) })
            if (h.realRequest) return actual.requestChatData(arg, model, signal)
            const next = h.responses.shift()
            if (!next) return { type: 'fail', result: 'no response scripted' }
            return await yieldLane(arg.laneHold, () => next(arg, model))
        },
    }
})
vi.mock('../tokenizer', () => {
    const count = async (s: unknown) => { h.tokenCalls++; const n = String(s ?? '').length; h.tokenTotal += n; return n }
    return {
        tokenize: count,
        tokenizeNum: async (s: unknown) => [...String(s ?? '')].map((_, i) => i),
        encode: async (s: unknown) => [...String(s ?? '')].map((_, i) => i),
        ChatTokenizer: class {
            async tokenizeChat(m: any) { h.tokenCalls++; const n = String(m?.content ?? '').length + 1; h.tokenTotal += n; return n }
            async tokenizeChats(ms: any[]) { let n = 0; for (const m of ms) n += String(m?.content ?? '').length + 1; h.tokenCalls++; h.tokenTotal += n; return n }
            async tokenizeMultiModal() { return 0 }
        },
    }
})
vi.mock('../globalApi.svelte', () => ({
    forageStorage: { realStorage: null, isAccount: false },
    readImage: async () => new Uint8Array(),
    requestImmediateSave: async () => { h.calls.push({ save: 'immediate' }) },
    resolvePrioritizedAssetManifestNames: () => [],
    trackCharacterForSave: (chaId: string) => { h.calls.push({ trackCharacterForSave: chaId }) },
    trackChatForSave: (chaId: string, chatId: string) => { h.calls.push({ trackChatForSave: [chaId, chatId] }) },
    aiWatermarkingLawApplies: () => false,
    getFileSrc: async (p: string) => p,
    prefetchAssetManifests: () => {},
    loadAssetManifestItems: async () => [],
    downloadFile: () => {},
    saveAsset: async () => '',
    globalFetch: async (url: string, arg: any) => h.net ? h.net(url, arg) : ({ ok: false, data: null }),
}))
vi.mock('../alert', () => {
    const rec = (kind: string) => (m: unknown) => { h.calls.push({ [kind]: String(m) }) }
    return {
        alertError: rec('alertError'), alertNormal: rec('alertNormal'), notifyError: rec('notifyError'),
        notifyInfo: rec('notifyInfo'), notifySuccess: rec('notifySuccess'), notifyWarning: rec('notifyWarning'),
        alertInput: async () => '', alertSelect: async () => '0', alertConfirm: async () => true, alertWait: rec('alertWait'),
        alertClear: () => {}, alertToast: rec('alertToast'), alertStore: writable({ type: 'none', msg: '' }),
        alertMd: rec('alertMd'),
    }
})
const langProxy = () => {
    const deep = (pathName: string): any => new Proxy({}, {
        get: (_t, k) => k === Symbol.toPrimitive ? () => pathName : k === 'toString' ? () => pathName : deep(`${pathName}.${String(k)}`),
    })
    return { language: deep('language'), changeLanguage: () => {} }
}
vi.mock('../../lang', () => langProxy())
vi.mock('src/lang', () => langProxy())
vi.mock('./tts', () => ({ sayTTS: async (_c: unknown, text: string) => { h.calls.push({ tts: text }) } }))
vi.mock('./stableDiff', () => ({ stableDiff: async () => false, generateAIImage: async () => false }))
vi.mock('./embedding/addinfo', () => ({ additionalInformations: async () => '' }))
vi.mock('./transformers', () => ({ runImageEmbedding: async () => [] }))
vi.mock('./inlayScreen', () => ({ runInlayScreen: (_c: unknown, text: string) => ({ text }) }))
vi.mock('./scriptings', () => ({
    runLuaEditTrigger: async (_c: unknown, mode: string, d: any) => {
        h.calls.push({ luaEdit: mode, messages: Array.isArray(d) ? d.length : typeof d })
        return d
    },
    runScripted: async (_code: string, arg: any) => ({ chat: arg.chat, stopSending: false }),
    runLuaButtonTrigger: async () => {},
}))
vi.mock('./memory/hypav3', () => ({
    hypaMemoryV3: async (chats: any[], currentTokens: number, maxContextTokens: number, room: any, char: any, _tok: unknown, hold: unknown) => {
        h.calls.push({ hypaMemoryV3: { chats: chats.length, currentTokens, maxContextTokens, room: room?.id, char: char?.chaId, hold: !!hold } })
        const kept = chats.slice(-2)
        return {
            currentTokens: 40,
            chats: [{ role: 'system', content: 'MEMORY SUMMARY', memo: 'hypaMemory' }, ...kept],
            memory: { summaries: [{ text: 'MEMORY SUMMARY', chatMemos: [], isImportant: false }], lastSelectedSummaries: [] },
        }
    },
}))
vi.mock('./memory/hypamemory', () => ({ HypaProcesser: class { async addText() {} async similaritySearch() { return [] } async similaritySearchScored() { return [] } } }))
vi.mock('./modules', () => ({
    getModules: () => [], getModuleAssets: () => [], getModuleLorebooks: () => [], getModuleRegexScripts: () => [],
    getModuleTriggers: () => [], getModuleToggles: () => '', moduleUpdate: () => {}, refreshModules: () => {},
}))
vi.mock('../notifications/generationTracker.svelte', () => {
    const rec = (name: string) => () => { h.calls.push({ tracker: name }) }
    return {
        systemNoticeBody: () => '', trackGenerationChunk: () => {}, trackGenerationPrepare: rec('prepare'),
        trackGenerationReceived: rec('received'), trackGenerationResponse: rec('response'), trackGenerationStart: rec('start'),
        noteGenerationStage: () => {}, alertGenerationError: () => {},
    }
})

const { setDatabase } = await import('../storage/database.svelte')
const stores = await import('../stores.svelte')
const pin = await import('./generationPin')
const gs = await import('./generationState')
const indexModule = await import('./index.svelte')
const { sendChat } = indexModule

// ─── fixtures ───────────────────────────────────────────────────────────────
const lore = (key: string, content: string, extra: Record<string, unknown> = {}) => ({
    key, secondkey: '', insertorder: 100, comment: key || 'constant', content, mode: 'normal',
    alwaysActive: false, selective: false, ...extra,
})

function character(chaId: string, name: string, chatId: string, messages: any[]) {
    return {
        type: 'character', chaId, name, desc: `{{char}} is ${name}. Talks to {{user}}.`, firstMessage: `Hello, I am {{char}}.`, chatPage: 0,
        notes: '', personality: `${name} is curious`, scenario: 'A quiet library', exampleMessage: '', systemPrompt: '',
        postHistoryInstructions: '', alternateGreetings: [], tags: [], creator: '', characterVersion: '', creatorNotes: '',
        globalLore: [
            lore('dragon', 'Dragons sleep under the library.'),
            lore('', 'The library never closes.', { alwaysActive: true }),
            lore('unicorn', 'Never seen.'),
        ],
        customscript: [
            { comment: 'process', in: 'colour', out: 'color', type: 'editprocess' },
            { comment: 'output', in: 'reply', out: 'REPLY', type: 'editoutput' },
            { comment: 'input', in: 'hey', out: 'hello', type: 'editinput' },
        ],
        triggerscript: [{ comment: '', type: 'output', conditions: [], effect: [
            { type: 'v2SetVar', operator: '=', var: 'repliedBy', value: '{{char}}', valueType: 'value', indent: 0 },
            { type: 'v2SetVar', operator: '+=', var: 'replies', value: '1', valueType: 'value', indent: 0 },
        ] }, { comment: '', type: 'start', conditions: [], effect: [
            { type: 'v2SetVar', operator: '+=', var: 'starts', value: '1', valueType: 'value', indent: 0 },
        ] }],
        emotionImages: [], bias: [['badword', -5]], viewScreen: 'none',
        chaIdHistory: [], utilityBot: false, sdData: [], additionalAssets: [], ttsMode: '', ttsSpeech: '',
        loreSettings: undefined, lorePlus: false, inlayViewScreen: false, newGenData: undefined, image: '',
        chats: [{
            id: chatId, name: 'Chat', note: 'Author note for {{char}}', localLore: [], fmIndex: -1, scriptstate: {},
            message: messages,
        }],
    }
}

const baseMessages = () => [
    { role: 'user', data: 'Is there a dragon here? I like the colour blue.', chatId: 'm-u1' },
    { role: 'char', data: 'Maybe. Ask the librarian.', chatId: 'm-c1', saying: 'A' },
    { role: 'user', data: 'Where is the librarian?', chatId: 'm-u2' },
]

function freshDb() {
    const db: any = {}
    setDatabase(db)
    db.characters = [
        character('A', 'Alice', 'chat-a', baseMessages()),
        character('B', 'Bob', 'chat-b', [{ role: 'user', data: 'question for B', chatId: 'm-b1' }]),
    ]
    db.useStreaming = false
    db.autoContinueChat = false
    db.emotionPrompt2 = ''
    db.ttsAutoSpeech = false
    db.translator = ''
    db.autoTranslate = false
    db.useAutoTranslateInput = false
    db.username = 'Tester'
    db.personaPrompt = '{{user}} is a student.'
    db.maxContext = 4000
    db.maxResponse = 300
    return db
}

const promptTemplate: any[] = [
    { type: 'plain', type2: 'main', text: 'Main prompt for {{char}}.', role: 'system' },
    { type: 'description', innerFormat: '<desc>{{slot}}</desc>' },
    { type: 'persona', innerFormat: '<persona>{{slot}}</persona>' },
    { type: 'lorebook' },
    { type: 'memory', innerFormat: '<memory>{{slot}}</memory>' },
    { type: 'chat', rangeStart: 0, rangeEnd: 'end' },
    { type: 'authornote', innerFormat: '<note>{{slot}}</note>', defaultText: '' },
    { type: 'plain', type2: 'globalNote', text: 'Global note.', role: 'system' },
    { type: 'jailbreak', type2: 'normal', text: 'Jailbreak text.', role: 'system' },
]

// ─── responses ──────────────────────────────────────────────────────────────
const text = (t: string): Responder => () => ({ type: 'success', result: t })
const fail = (t: string): Responder => () => ({ type: 'fail', result: t })
const stream = (chunks: string[], opts: { hold?: boolean } = {}): Responder => () => ({
    type: 'streaming',
    result: new ReadableStream({
        start(c) {
            for (const ch of chunks) c.enqueue({ '0': ch })
            if (!opts.hold) c.close()
            else (h as any).streamCtl = c
        },
    }),
})


const rot = await import('./request/modelRotation.svelte')

function rotate(models: string[], extra: Record<string, unknown> = {}) {
    stores.DBState.db.modelRotation = { enabled: true, models, retryOn429: false, ...extra }
}
// The harness leaves a finished send's generation entry behind; the app
// clears it when the reply is shown. Clear it between sends here.
async function send(...a: Parameters<typeof sendChat>) {
    const r = await sendChat(...a)
    gs.endAllGenerations()
    return r
}
const lastReq = () => h.requests[h.requests.length - 1]
const picked = (r: any) => r.arg.rotation ? r.arg.rotation.models[r.arg.rotation.index] : undefined

beforeEach(() => {
    h.responses = []; h.calls = []; h.requests = []; h.tokenCalls = 0; h.tokenTotal = 0
    h.realRequest = false; h.net = null
    pin.resetGenerationPins()
    gs.endAllGenerations()
    freshDb()
    stores.selectedCharID.set(0)
    rot.rotationTurn.last = undefined
    rot.rotationTurn.index = -1
    try { localStorage.removeItem(rot.MODEL_ROTATION_TURN_KEY) } catch { /* none */ }
})
afterEach(() => {
    gs.endAllGenerations()
    pin.resetGenerationPins()
})

describe('model rotation through sendChat', () => {
    test('off: no rotation argument at all', async () => {
        h.responses = [text('r')]
        await send()
        expect('rotation' in lastReq().arg).toBe(false)
        stores.DBState.db.modelRotation = { enabled: true, models: ['gpt35'], retryOn429: true }
        h.responses = [text('r')]
        await send()
        expect('rotation' in lastReq().arg).toBe(false)
    })

    test('each send takes the next model; the message records it', async () => {
        rotate(['claude-3-haiku-20240307', 'gpt35', 'gemini-2.0-flash'])
        const seen: string[] = []
        for (let i = 0; i < 4; i++) {
            h.responses = [text(`reply ${i}.`)]
            await send()
            seen.push(picked(lastReq()))
            const msg = stores.DBState.db.characters[0].chats[0].message.at(-1)
            expect(msg.generationInfo.model).toBe(picked(lastReq()))
        }
        expect(seen).toEqual(['claude-3-haiku-20240307', 'gpt35', 'gemini-2.0-flash', 'claude-3-haiku-20240307'])
        expect(rot.rotationTurn.last).toBe('claude-3-haiku-20240307')
        // The global main model is never written.
        expect(stores.DBState.db.aiModel).not.toBe('claude-3-haiku-20240307')
    })

    test('the request model and the send model agree (CBS {{model}} in the prompt)', async () => {
        rotate(['gpt35', 'gemini-2.0-flash'])
        stores.DBState.db.characters[0].desc = 'Model is {{model}}.'
        h.responses = [text('r')]
        await send()
        const prompt = JSON.stringify(lastReq().arg.formated)
        expect(prompt).toContain('Model is gpt35.')
        h.responses = [text('r')]
        await send()
        expect(JSON.stringify(lastReq().arg.formated)).toContain('Model is gemini-2.0-flash.')
        // Outside a send: the global model again.
        expect(pin.pinnedMainModel()).toBeUndefined()
    })

    test('preview does not move the turn', async () => {
        rotate(['gpt35', 'gemini-2.0-flash'])
        await send(-1, { preview: true })
        await send(-1, { preview: true })
        expect(rot.rotationTurn.last).toBeUndefined()
        h.responses = [text('r')]
        await send()
        expect(picked(lastReq())).toBe('gpt35')
    })

    test('previewPrompt (request body preview) goes to the next model without moving the turn, no 429 retry', async () => {
        rotate(['gpt35', 'gemini-2.0-flash'], { retryOn429: true })
        h.responses = [text('{}')]
        await send(-1, { previewPrompt: true })
        expect(picked(lastReq())).toBe('gpt35')
        expect(lastReq().arg.rotation.retryOn429).toBe(false)
        expect(rot.rotationTurn.last).toBeUndefined()
    })

    test('continue keeps the model that wrote the reply and does not move the turn', async () => {
        rotate(['gpt35', 'gemini-2.0-flash', 'claude-3-haiku-20240307'])
        h.responses = [text('First part')]
        await send()
        expect(picked(lastReq())).toBe('gpt35')
        h.responses = [text('Second reply')]
        await send()
        expect(picked(lastReq())).toBe('gemini-2.0-flash')
        // Continue the last reply (gemini wrote it).
        h.responses = [text(' continued.')]
        await send(-1, { continue: true })
        expect(picked(lastReq())).toBe('gemini-2.0-flash')
        expect(rot.rotationTurn.last).toBe('gemini-2.0-flash')
        // A reply whose model is not in the list: the current turn.
        const chat = stores.DBState.db.characters[0].chats[0]
        chat.message.at(-1).generationInfo = { model: 'something-else' }
        h.responses = [text(' more.')]
        await send(-1, { continue: true })
        expect(picked(lastReq())).toBe('gemini-2.0-flash')
        h.responses = [text('next')]
        await send()
        expect(picked(lastReq())).toBe('claude-3-haiku-20240307')
    })

    test('a 429 switch moves the turn and the recorded model', async () => {
        rotate(['gpt35', 'gemini-2.0-flash', 'claude-3-haiku-20240307'], { retryOn429: true })
        h.responses = [(arg: any) => {
            arg.rotation.onSwitch('gpt35', 'gemini-2.0-flash', 1)
            return { type: 'success', result: 'switched reply.', model: 'gemini-2.0-flash' }
        }]
        await send()
        expect(rot.rotationTurn.last).toBe('gemini-2.0-flash')
        expect(stores.DBState.db.characters[0].chats[0].message.at(-1).generationInfo.model).toBe('gemini-2.0-flash')
        h.responses = [text('r')]
        await send()
        expect(picked(lastReq())).toBe('claude-3-haiku-20240307')
    })

    test('a chat bound to a model preset: no rotation', async () => {
        rotate(['gpt35', 'gemini-2.0-flash'])
        stores.DBState.db.nodeOnlyModelModeLock = 'none'
        const chat = stores.DBState.db.characters[0].chats[0]
        chat.useModelPreset = true
        chat.modelBinding = { main: '@legacy:gpt4o', sub: '' } as any
        h.responses = [text('r')]
        await send()
        expect('rotation' in (lastReq()?.arg ?? {})).toBe(false)
        expect(rot.rotationTurn.last).toBeUndefined()
    })
})

describe('model rotation: concurrency, follow-ups, request layer', () => {
    test('two sends started together (two chats) get different models', async () => {
        rotate(['gpt35', 'gemini-2.0-flash', 'claude-3-haiku-20240307'])
        let release!: () => void
        const gate = new Promise<void>((r) => { release = r })
        const slow: Responder = async () => { await gate; return { type: 'success', result: 'a.' } }
        h.responses = [slow, slow]
        const s1 = sendChat(-1, { target: { chaId: 'A', chatId: 'chat-a' } })
        const s2 = sendChat(-1, { target: { chaId: 'B', chatId: 'chat-b' } })
        for (let i = 0; i < 100 && h.requests.length < 2; i++) await new Promise((r) => setTimeout(r, 10))
        release()
        await Promise.all([s1, s2])
        const models = h.requests.map(picked)
        expect(models).toHaveLength(2)
        expect(new Set(models).size).toBe(2)
        expect(rot.rotationTurn.last).toBe('gemini-2.0-flash')
    })

    test('while a send waits on the network, another chat reads db.aiModel', async () => {
        rotate(['gpt35', 'gemini-2.0-flash'])
        let seen: string | undefined = 'unset'
        // The responder runs inside the send's network wait (after its synchronous start).
        h.responses = [async () => { await new Promise((r) => setTimeout(r, 0)); seen = pin.pinnedMainModel(); return { type: 'success', result: 'r.' } }]
        await send()
        expect(seen).toBeUndefined()
    })

    test('a trigger resend keeps the send model and takes no extra turn', async () => {
        rotate(['gpt35', 'gemini-2.0-flash', 'claude-3-haiku-20240307'])
        const c = stores.DBState.db.characters[0]
        c.lowLevelAccess = true
        c.triggerscript.push({ comment: 'resend once', type: 'output',
            conditions: [{ type: 'var', var: 'resent', value: '', operator: 'null' }],
            effect: [{ type: 'setvar', operator: '=', var: 'resent', value: '1' }, { type: 'sendAIprompt' }] })
        h.responses = [text('first.'), text('second.')]
        await send()
        expect(h.requests.map(picked)).toEqual(['gpt35', 'gpt35'])
        expect(rot.rotationTurn.last).toBe('gpt35')
        h.responses = [text('next.')]
        await send()
        expect(picked(lastReq())).toBe('gemini-2.0-flash')
    })

    test('real request layer: a 429 moves to the next model, the send records it and the turn follows', async () => {
        const { noteAttemptStatus } = await import('../network/attemptStatus')
        const db = stores.DBState.db
        db.customModels = ['a', 'b', 'c'].map((n) => ({
            id: `xcustom:::${n}`, internalId: n, url: `http://127.0.0.1:9/${n}/v1/chat/completions`,
            format: 0, tokenizer: 1, key: 'fake-key', name: n, params: '', flags: [],
        }))
        db.requestRetrys = 1
        db.fallbackModels = { model: [], memory: [], emotion: [], translate: [], otherAx: [] }
        rotate(['xcustom:::a', 'xcustom:::b', 'xcustom:::c'], { retryOn429: true })
        h.realRequest = true
        const hits: string[] = []
        h.net = async (url: string, arg: any) => {
            const m = /127\.0\.0\.1:9\/([^/]+)\//.exec(url)
            const model = m ? m[1] : '?'
            const status = model === 'a' ? 429 : 200
            hits.push(`${model}:${status}`)
            // What the real transport does (network/globalFetch.ts).
            noteAttemptStatus(arg.abortSignal, status)
            return status === 200
                ? { ok: true, status, data: { choices: [{ message: { role: 'assistant', content: `reply from ${model}.` } }] }, headers: {} }
                : { ok: false, status, data: { error: { message: 'rate limited' } }, headers: {} }
        }
        await send()
        expect(hits).toEqual(['a:429', 'b:200'])
        const msg = db.characters[0].chats[0].message.at(-1)
        expect(msg.data).toContain('from b.')
        expect(msg.generationInfo.model).toBe('xcustom:::b')
        expect(rot.rotationTurn).toMatchObject({ last: 'xcustom:::b', index: 1 })
        hits.length = 0
        await send()
        expect(hits).toEqual(['c:200'])
    })
})
