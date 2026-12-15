// G17 send pipeline golden (0.9.0 R3 safety net): what the real sendChat →
// sendChatPinned hands to the request layer and leaves in the chat, for a
// few representative settings. Taken with the pre-R3 pipeline; R3 splits
// sendChatPinned into stages and must keep every snapshot here unchanged.
//
// Real: sendChat / sendChatPinned, generationPin, generationState, prompt
// assembly, lorebook, CBS parser, regex scripts (processScript*), triggers,
// setDatabase defaults. Fake (recording): the request layer
// (requestChatData answers from a per-test script: text, a stream, a
// failure), the tokenizer (one token per character), the Lua edit hook,
// HypaV3 memory (records what it was given and hands back a fixed memory
// chat), alerts, save scheduling, the generation tracker. Off: TTS, images,
// embeddings, modules.
//
// What each snapshot holds: every requestChatData call (arguments, the
// prompt messages in order), every recorded side call in order (alerts,
// Lua editRequest, memory, tracker, saves), the token-count calls, sendChat's
// return value, and the chat afterwards (messages, variables).
// Snapshots: test/golden/snapshots/G17/*.json.
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

type Responder = (arg: any, model: string) => any | Promise<any>

const h = vi.hoisted(() => ({
    responses: [] as Responder[],
    calls: [] as any[],
    requests: [] as any[],
    tokenCalls: 0,
    tokenTotal: 0,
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

vi.mock('./request/request', async () => {
    const { yieldLane } = await import('./generationPin')
    return {
        requestChatData: async (arg: any, model: string, signal?: AbortSignal) => {
            h.requests.push({ model, signal: !!signal, arg: snapshotArg(arg) })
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
    globalFetch: async () => ({ ok: false, data: null }),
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

const SNAP = '../../../test/golden/snapshots/G17/'

// ─── normalisation ──────────────────────────────────────────────────────────
function normalize(value: unknown): unknown {
    const ids = new Map<string, string>()
    const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g
    const json = JSON.stringify(value, (k, v) => {
        if (v === undefined) return '<undefined>'
        if ((k === 'time' || k === 'lastInteraction') && typeof v === 'number') return '<time>'
        if (k === 'stageTiming' && v && typeof v === 'object') return Object.fromEntries(Object.keys(v).map((x) => [x, '<ms>']))
        return v
    })
    return JSON.parse(json.replace(uuid, (m) => {
        if (!ids.has(m)) ids.set(m, `<uuid:${ids.size + 1}>`)
        return ids.get(m)!
    }))
}
const pretty = (v: unknown) => JSON.stringify(v, null, 2) + '\n'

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

function chatAfter(chaId: string) {
    const c = stores.DBState.db.characters.find((x: any) => x.chaId === chaId)
    const chat = c.chats[0]
    return {
        messages: chat.message.map((m: any) => ({ role: m.role, data: m.data, saying: m.saying, chatId: m.chatId, generationInfo: m.generationInfo, promptInfo: m.promptInfo })),
        scriptstate: chat.scriptstate,
        hypaV3Data: chat.hypaV3Data,
        isStreaming: chat.isStreaming,
    }
}

async function record(name: string, run: () => Promise<unknown>) {
    const result = await run()
    const out = normalize({
        result,
        requests: h.requests,
        calls: h.calls,
        tokens: { calls: h.tokenCalls, total: h.tokenTotal },
        chatA: chatAfter('A'),
        chatB: chatAfter('B'),
        generating: [...get(gs.generationStates).keys()],
    })
    await expect(pretty(out)).toMatchFileSnapshot(`${SNAP}${name}.json`)
    return out as any
}

beforeEach(() => {
    h.responses = []
    h.calls = []
    h.requests = []
    h.tokenCalls = 0
    h.tokenTotal = 0
    ;(h as any).streamCtl = null
    pin.resetGenerationPins()
    gs.endAllGenerations()
    freshDb()
    stores.selectedCharID.set(0)
})
afterEach(() => {
    gs.endAllGenerations()
    pin.resetGenerationPins()
})

async function waitFor(cond: () => boolean, what: string) {
    for (let i = 0; i < 400; i++) {
        if (cond()) return
        await new Promise((r) => setTimeout(r, 5))
    }
    throw new Error('timed out waiting for ' + what + ': ' + JSON.stringify(h.calls))
}

describe('G17 send pipeline (real sendChat, recording request layer)', () => {
    test('default order: lorebook, regex, triggers, non-streaming reply', async () => {
        h.responses = [text('A reply about the dragon colour.')]
        await record('default-order', () => sendChat())
    })

    test('prompt template with memory card, sendName, jailbreak, chat as system, cache point', async () => {
        const db = stores.DBState.db
        db.promptTemplate = promptTemplate
        db.promptSettings = { ...db.promptSettings, sendName: true, sendChatAsSystem: false, postEndInnerFormat: 'POST END', maxThoughtTagDepth: -1 }
        db.jailbreakToggle = true
        db.automaticCachePoint = true
        db.promptInfoInsideChat = true
        db.promptTextInfoInsideChat = true
        h.responses = [text('Template reply.')]
        await record('template', () => sendChat())
    })

    test('HypaV3 memory on (fake memory: what it is given and how its chats are placed)', async () => {
        const db = stores.DBState.db
        db.promptTemplate = promptTemplate
        stores.DBState.db.characters[0].chats[0].memoryPresetId = db.memoryPresets?.[0]?.id
        h.responses = [text('Reply with memory.')]
        const out = await record('hypa-on', () => sendChat())
        expect(out.calls.some((c: any) => c.hypaMemoryV3)).toBe(true)
    })

    test('HypaV3 memory on, default order (memory as previous conversation)', async () => {
        const db = stores.DBState.db
        stores.DBState.db.characters[0].chats[0].memoryPresetId = db.memoryPresets?.[0]?.id
        h.responses = [text('Reply with memory, default order.')]
        await record('hypa-on-default-order', () => sendChat())
    })

    test('streaming reply, display optimisation off (each chunk post-processed)', async () => {
        stores.DBState.db.streamingDisplayOptimizationMode = 'off'
        h.responses = [stream(['A rep', 'A reply in', 'A reply in pieces.'])]
        await record('stream-off', () => sendChat())
    })

    test('streaming reply, balanced (coalesced display)', async () => {
        stores.DBState.db.streamingDisplayOptimizationMode = 'balanced'
        h.responses = [stream(['B rep', 'B reply coalesced.'])]
        await record('stream-balanced', () => sendChat())
    })

    test('streaming reply, strong (post-processing deferred to the end)', async () => {
        stores.DBState.db.streamingDisplayOptimizationMode = 'strong'
        h.responses = [stream(['C rep', 'C reply deferred.'])]
        await record('stream-strong', () => sendChat())
    })

    test('auto-continue: a reply without final punctuation continues once', async () => {
        stores.DBState.db.autoContinueChat = true
        stores.DBState.db.aiModel = 'gpt35'
        h.responses = [text('First part without an end'), text(' and the end.')]
        await record('auto-continue', () => sendChat())
    })

    test('continue arg on the last reply', async () => {
        const chat = stores.DBState.db.characters[0].chats[0]
        chat.message.push({ role: 'char', data: 'The librarian is', chatId: 'm-c2', saying: 'A' })
        h.responses = [text(' in the back room.')]
        await record('continue', () => sendChat(-1, { continue: true }))
    })

    test('resend: an output trigger asks for another reply (sendAIprompt)', async () => {
        const char = stores.DBState.db.characters[0]
        char.lowLevelAccess = true
        char.triggerscript.push({ comment: '', type: 'output', conditions: [{ type: 'var', var: 'replies', value: '1', operator: '=' }], effect: [
            { type: 'v2SendAIprompt', indent: 0 },
        ] })
        h.responses = [text('first answer.'), text('second answer.')]
        await record('resend', () => sendChat())
    })

    test('multiline reply (several messages, the first one kept)', async () => {
        h.responses = [() => ({ type: 'multiline', result: [['char', 'line reply one.'], ['char', 'line reply two.']] })]
        await record('multiline', () => sendChat())
    })

    test('request failure: alert', async () => {
        h.responses = [fail('upstream said no')]
        await record('fail-alert', () => sendChat())
    })

    test('request failure: error card in the chat (inlayErrorResponse)', async () => {
        stores.DBState.db.inlayErrorResponse = true
        h.responses = [fail('upstream said no')]
        await record('fail-inlay', () => sendChat())
    })

    test.each([false, true])('local recall reaches the final prompt exactly once (memory slot %s)', async slot => {
        const db = stores.DBState.db
        db.maxContext = 4096
        if (slot) db.promptTemplate = promptTemplate
        const { recallBlock } = await import('./memory/recallProfiles')
        db.memoryPresets.push({ id: 'local', name: 'Local', blocks: [recallBlock('balanced')] })
        const room = db.characters[0].chats[0]
        room.memoryPresetId = 'local'
        room.message = [
            { role: 'char', data: 'vault code HIDDEN', chatId: 'removed' },
            { role: 'user', disabled: 'allBefore', data: 'boundary', chatId: 'cut' },
            { role: 'char', data: 'vault code DISABLED', disabled: true, chatId: 'excluded' },
            { role: 'user', data: 'I gave the vault code 9071 to Nina.', chatId: 'remember' },
            ...Array.from({ length: 100 }, (_, i) => ({
                role: i % 2 ? 'user' as const : 'char' as const,
                data: 'The sea rolled past the window and the wind blew through the eaves. ' + i,
                chatId: 'filler-' + i,
            })),
            { role: 'user', data: 'What was the vault code?', chatId: 'latest' },
        ]
        await sendChat(-1, { preview: true })
        const body = indexModule.previewFormated.map(m => m.content).join(' ')
        expect(body.match(/9071/g)).toHaveLength(1)
        expect(body).toContain('What was the vault code?')
        expect(body).not.toMatch(/HIDDEN|DISABLED/)
        expect(h.requests).toHaveLength(0)
        expect(h.calls.some(c => c.hypaMemoryV3)).toBe(false)
    })

    test('economy mode reduces a long prompt even on a large context model', async () => {
        const db = stores.DBState.db
        db.maxContext = 65536
        const { recallBlock } = await import('./memory/recallProfiles')
        db.memoryPresets.push({ id: 'short', name: 'Economy', blocks: [recallBlock('economy')] })
        const room = db.characters[0].chats[0]
        room.memoryPresetId = 'short'
        room.message = [
            { role: 'user', data: 'The amber compass is in the cradle.', chatId: 'a1' },
            { role: 'char', data: 'irrelevant sentence 6020', chatId: 'a2' },
            ...Array.from({ length: 150 }, (_, i) => ({
                role: i % 2 ? 'user' as const : 'char' as const,
                data: 'The silver river was quiet beneath the crossing. ' + i, chatId: 'long-' + i,
            })),
            { role: 'user', data: 'Where is the amber compass?', chatId: 'now' },
        ]
        await sendChat(-1, { preview: true })
        const body = indexModule.previewFormated.map(m => m.content).join(' ')
        expect(body).toContain('cradle')
        expect(body).not.toContain('6020')
        expect(body).toContain('crossing. 149')
        expect(body.length).toBeLessThan(6000)
        expect(room.message.length).toBe(153)
        expect(h.requests).toHaveLength(0)
    })

    test('too many tokens: error before any request', async () => {
        stores.DBState.db.maxContext = 50
        stores.DBState.db.maxResponse = 10
        await record('too-many-tokens', () => sendChat())
    })

    test('IGP prompt: a second request appended to the reply', async () => {
        stores.DBState.db.igpPrompt = '@@user\nDescribe the scene for {{char}}.'
        h.responses = [text('Main answer.'), text(' [IGP]')]
        await record('igp', () => sendChat())
    })

    test('preview: the assembled prompt, no request', async () => {
        const out = await record('preview', () => sendChat(-1, { preview: true }))
        expect(out.requests).toEqual([])
        await expect(pretty(normalize(indexModule.previewFormated))).toMatchFileSnapshot(`${SNAP}preview-formated.json`)
    })

    test('Stop mid-stream: the partial reply is kept and post-processed, send returns false', async () => {
        stores.DBState.db.streamingDisplayOptimizationMode = 'off'
        h.responses = [stream(['Partial rep'], { hold: true })]
        await record('stop-mid-stream', async () => {
            const done = sendChat()
            await waitFor(() => stores.DBState.db.characters[0].chats[0].message.at(-1)?.data === 'Partial rep', 'first chunk')
            gs.abortGeneration(gs.chatGenKey('chat-a'))
            return await done
        })
    })

    test('Stop before the request: nothing is sent', async () => {
        h.responses = [text('never')]
        await record('stop-before-request', async () => {
            const done = sendChat()
            gs.abortGeneration(gs.chatGenKey('chat-a'))
            return await done
        })
    })

    test('Stop while the model thinks (non-streaming): reply dropped, send returns false', async () => {
        let answer!: (v: any) => void
        h.responses = [() => new Promise((r) => { answer = r })]
        await record('stop-while-waiting', async () => {
            const done = sendChat()
            await waitFor(() => h.requests.length === 1, 'request')
            gs.abortGeneration(gs.chatGenKey('chat-a'))
            answer({ type: 'success', result: 'late reply.' })
            return await done
        })
    })
})
