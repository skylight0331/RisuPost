// 0.9.0 R3 residual paths: "Stop → force release → the released send's late
// code wakes up while another chat's send runs → it writes into that chat".
// Each test drives the real sendChat for chat A, stops it while some code of
// A is parked in an await the pipeline cannot cut short, force-releases it
// (stopGeneration with no grace), lets chat B send and wait on its model, and
// only then wakes A's parked code. Each asserts the correct outcome: nothing
// of A's lands in B (and A writes nothing after its release). Written before
// the fixes (they failed for the leak), plain tests since R3 closed the path —
// except the plugin one, still open, which pins today's leak (see there).
//
// Real: sendChat / sendChatPinned, generationPin, generationState, prompt
// assembly, triggers + commands, HypaV3 memory (main implementation),
// plugin chat writes. Fake: request layer, tokenizer, alerts, saves, Lua.
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    requests: [] as { model: string, prompt: string }[],
    gates: [] as { prompt: string, model: string, answer: (t: string) => void }[],
    stallTokenizer: null as null | ((m: any) => boolean),
    stallGate: null as null | Promise<void>,
    onStall: null as null | (() => void),
    inputGate: null as null | Promise<string>,
    onInput: null as null | (() => void),
}))

vi.mock('./request/request', async () => {
    const { yieldLane } = await import('./generationPin')
    return {
        requestChatData: async (arg: any, model: string) => {
            const prompt = (arg.formated ?? []).map((m: any) => `${m.role}: ${m.content}`).join('\n')
            h.requests.push({ model, prompt })
            if (model === 'memory') {
                return await yieldLane(arg.laneHold, () => ({ type: 'success', result: 'SUMMARY' }))
            }
            const text = await yieldLane(arg.laneHold, () => new Promise<string>((answer) => {
                h.gates.push({ prompt, model, answer })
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
            async tokenizeChat(m: any) {
                if (h.stallTokenizer?.(m)) {
                    h.stallTokenizer = null
                    h.onStall?.()
                    await h.stallGate
                }
                return String(m?.content ?? '').length + 1
            }
            async tokenizeChats(ms: any[]) { let n = 0; for (const m of ms) n += String(m?.content ?? '').length + 1; return n }
            async tokenizeMultiModal() { return 0 }
        },
    }
})
vi.mock('../globalApi.svelte', () => ({
    forageStorage: { realStorage: null, isAccount: false },
    readImage: async () => new Uint8Array(),
    requestImmediateSave: async () => {},
    resolvePrioritizedAssetManifestNames: () => [],
    trackCharacterForSave: () => {},
    trackChatForSave: () => {},
    aiWatermarkingLawApplies: () => false,
    getFileSrc: async (p: string) => p,
    prefetchAssetManifests: () => {},
    loadAssetManifestItems: async () => [],
    downloadFile: () => {},
    saveAsset: async () => '',
    globalFetch: async () => ({ ok: false, data: null }),
}))
vi.mock('../alert', () => {
    const none = () => {}
    return {
        alertError: none, alertNormal: none, notifyError: none, notifyInfo: none, notifySuccess: none, notifyWarning: none,
        alertInput: async () => {
            if (h.inputGate) { h.onInput?.(); return await h.inputGate }
            return ''
        },
        alertSelect: async () => '0', alertConfirm: async () => true, alertWait: none, alertMd: none,
        alertClear: none, alertToast: none, alertStore: writable({ type: 'none', msg: '' }),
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
vi.mock('./webllm', () => ({ chatCompletion: async () => { throw new Error('local model not expected') }, unloadEngine: async () => {} }))
vi.mock('./memory/hypamemory', () => ({
    HypaProcesser: class { async addText() {} async similaritySearch() { return [] } async similaritySearchScored() { return [] } },
    similarity: () => 0, contextHash: () => '', getPersistedHypaVector: async () => null, setPersistedHypaVector: async () => {},
}))
vi.mock('./memory/hypamemoryv2', () => ({ HypaProcessorV2: class {} }))
vi.mock('./memory/contextualEmbedding', () => ({ isContextModel: () => false, getContextProvider: () => null }))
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
const { pluginV2 } = await import('../plugins/plugins.svelte')
const { applyPluginChatWrite } = await import('../plugins/pluginChatAccess.svelte')
const { runSendInputStep } = await import('./sendInput')

function deferred<T = void>() {
    let resolve!: (v: T) => void
    const promise = new Promise<T>((r) => { resolve = r })
    return { promise, resolve }
}
const tick = () => new Promise<void>((r) => setTimeout(r, 0))
async function until(cond: () => boolean, what: string) {
    for (let i = 0; i < 500; i++) {
        if (cond()) return
        await new Promise((r) => setTimeout(r, 2))
    }
    throw new Error('timed out waiting for ' + what)
}
async function nextGate() {
    await until(() => h.gates.length > 0, 'a model request')
    return h.gates.shift()!
}

function character(chaId: string, name: string, chatId: string, messages: any[]) {
    return {
        type: 'character', chaId, name, desc: `${name} desc`, firstMessage: `I am ${name}.`, chatPage: 0,
        notes: '', personality: '', scenario: '', exampleMessage: '', systemPrompt: '', postHistoryInstructions: '',
        alternateGreetings: [], tags: [], creator: '', characterVersion: '', creatorNotes: '',
        globalLore: [], customscript: [], triggerscript: [] as any[], emotionImages: [], bias: [], viewScreen: 'none',
        chaIdHistory: [], utilityBot: false, sdData: [], additionalAssets: [], ttsMode: '', ttsSpeech: '',
        loreSettings: undefined, lorePlus: false, inlayViewScreen: false, newGenData: undefined, image: '',
        chats: [{ id: chatId, name: 'Chat', note: '', localLore: [], fmIndex: -1, scriptstate: {} as Record<string, string>, message: messages }],
    }
}

function freshDb() {
    const db: any = {}
    setDatabase(db)
    db.characters = [
        character('A', 'Alice', 'chat-a', [{ role: 'user', data: 'question for A', chatId: 'a-m0' }]),
        character('B', 'Bob', 'chat-b', [{ role: 'user', data: 'question for B', chatId: 'b-m0' }]),
    ]
    db.useStreaming = false
    db.autoContinueChat = false
    db.ttsAutoSpeech = false
    db.translator = ''
    return db
}

const chatOf = (i: number) => stores.DBState.db.characters[i].chats[0]

// Stops A's send and force-releases it (as Stop does after its grace period).
async function forceRelease(chatId: string) {
    gs.stopGeneration(gs.chatGenKey(chatId), { graceMs: 0 })
    await until(() => !get(gs.generationStates).has(gs.chatGenKey(chatId)), 'the force release')
    await tick()
}

// B sends and waits on its model (it let the send lock go: "the current chat"
// then falls back to B's pin).
async function sendBAndWait() {
    stores.selectedCharID.set(1)
    const sendB = sendChat()
    const gateB = await nextGate()
    expect(gateB.prompt).toContain('question for B')
    return { sendB, gateB }
}

beforeEach(() => {
    h.requests = []
    h.gates = []
    h.stallTokenizer = null
    h.stallGate = null
    h.onStall = null
    h.inputGate = null
    h.onInput = null
    pin.resetGenerationPins()
    gs.endAllGenerations()
    pluginV2.chatOutput.clear()
    freshDb()
    stores.selectedCharID.set(0)
})
afterEach(() => {
    vi.restoreAllMocks()
    pluginV2.chatOutput.clear()
    gs.endAllGenerations()
    pin.resetGenerationPins()
})

describe('a force-released send that wakes up late writes nothing into another chat', () => {
    for (const effect of [
        { name: 'v2Command', make: (v: string) => ({ type: 'v2Command', value: v, valueType: 'value', indent: 0 }) },
        { name: 'command (v1)', make: (v: string) => ({ type: 'command', value: v }) },
    ]) {
        test(`trigger effect ${effect.name}: /input then /setvar, input answered after the release`, async () => {
            (stores.DBState.db.characters[0] as any).triggerscript = [{ comment: '', type: 'output', conditions: [], effect: [
                effect.make('/input q|/setvar key=leak 1'),
            ] }]
            const input = deferred<string>()
            const inputOpen = deferred()
            h.inputGate = input.promise
            h.onInput = () => inputOpen.resolve()
            const sendA = sendChat()
            ;(await nextGate()).answer('reply to A')
            await inputOpen.promise // A's output trigger waits for /input
            h.inputGate = null
            await forceRelease('chat-a')
            const { sendB, gateB } = await sendBAndWait()
            input.resolve('typed') // A's command goes on while B waits on its model
            expect(await sendA).toBe(false)
            gateB.answer('reply to B')
            expect(await sendB).toBe(true)
            expect(chatOf(1).scriptstate).toEqual({})
            expect(chatOf(0).scriptstate).toEqual({})
            expect(chatOf(1).message.map((m: any) => m.data)).toEqual(['question for B', 'reply to B'])
        })
    }

    test('HypaV3: a summary started after the release is not built from the other chat\'s memory preset', async () => {
        const db = stores.DBState.db
        const presetA = db.memoryPresets[0]
        presetA.canon.settings.summarizationPrompt = 'PRESET-A {{slot}}'
        presetA.canon.settings.summarizationModel = 'subModel'
        const presetB = structuredClone($stateSnapshot(presetA))
        presetB.id = 'preset-b'
        presetB.name = 'B'
        presetB.canon.settings.summarizationPrompt = 'PRESET-B {{slot}}'
        db.memoryPresets.push(presetB)
        const long: any[] = []
        for (let i = 0; i < 30; i++) long.push({ role: i % 2 ? 'char' : 'user', data: `A message ${i} ` + 'lorem ipsum '.repeat(8), chatId: `a-m${i}` })
        chatOf(0).message = long
        chatOf(0).memoryPresetId = presetA.id
        chatOf(1).memoryPresetId = presetB.id
        db.maxContext = 1500
        db.maxResponse = 100
        const stall = deferred()
        const stalled = deferred()
        h.stallGate = stall.promise
        h.onStall = () => stalled.resolve()
        // the first memory-size count of A's HypaV3 parks here
        h.stallTokenizer = (m) => m?.role === 'system' && String(m?.content ?? '').includes('<')
        const sendA = sendChat()
        await stalled.promise
        await forceRelease('chat-a')
        const before = h.requests.length
        const { sendB, gateB } = await sendBAndWait()
        stall.resolve() // A's memory goes on while B waits on its model
        expect(await sendA).toBe(false)
        gateB.answer('reply to B')
        expect(await sendB).toBe(true)
        const late = h.requests.slice(before).filter((r) => r.model === 'memory')
        expect(late.filter((r) => r.prompt.includes('PRESET-B'))).toEqual([])
        expect(late).toEqual([])
        // B's own send runs HypaV3 too (its chat is short: no summary); none of
        // A's summaries lands in B.
        expect(chatOf(1).hypaV3Data?.summaries ?? []).toEqual([])
    })

    // A trigger effect parked in an await (here an input dialog) wakes after
    // the release, after a NEW send of the same chat added a message. The
    // effects after it must not run: v2SetCharacterDesc puts back the whole
    // character copied when the trigger started (losing the new message), and
    // the trigger's end writes its chat variables.
    for (const mode of ['output', 'start'] as const) {
        for (const during of ['B holds the send lock', 'no send runs'] as const) {
            test(`${mode} trigger: effects after an input answered after the release do not run (${during})`, async () => {
                const charA = stores.DBState.db.characters[0] as any
                charA.triggerscript = [{ comment: '', type: mode, conditions: [], effect: [
                    { type: 'v2GetAlertInput', displayType: 'value', display: 'q', outputVar: 'answer', indent: 0 },
                    { type: 'v2SetCharacterDesc', valueType: 'value', value: 'desc from the released trigger', indent: 0 },
                ] }]
                const input = deferred<string>()
                const inputOpen = deferred()
                h.inputGate = input.promise
                h.onInput = () => inputOpen.resolve()
                const sendA = sendChat()
                if (mode === 'output') (await nextGate()).answer('reply to A')
                await inputOpen.promise
                h.inputGate = null
                await forceRelease('chat-a')
                // the same chat sends again (its trigger is gone now) and grows
                charA.triggerscript = []
                const sendA2 = sendChat()
                ;(await nextGate()).answer('reply to A2')
                expect(await sendA2).toBe(true)
                const grown = chatOf(0).message.map((m: any) => m.data)
                expect(grown).toContain('reply to A2')
                let sendB: Promise<boolean> | null = null
                const stall = deferred()
                if (during === 'B holds the send lock') {
                    const stalled = deferred()
                    h.stallGate = stall.promise
                    h.onStall = () => stalled.resolve()
                    h.stallTokenizer = (m) => String(m?.content ?? '').includes('question for B')
                    stores.selectedCharID.set(1)
                    sendB = sendChat()
                    await stalled.promise // B is parked in its own turn: it holds the lock
                }
                input.resolve('typed') // A's trigger wakes
                expect(await sendA).toBe(false)
                for (let i = 0; i < 30; i++) await tick()
                if (sendB) {
                    stall.resolve()
                    ;(await nextGate()).answer('reply to B')
                    expect(await sendB).toBe(true)
                    expect(chatOf(1).message.map((m: any) => m.data)).toEqual(['question for B', 'reply to B'])
                    expect(chatOf(1).scriptstate).toEqual({})
                }
                const charNow = stores.DBState.db.characters[0] as any
                expect(chatOf(0).message.map((m: any) => m.data)).toEqual(grown)
                expect(charNow.desc).toBe('Alice desc')
                expect(chatOf(0).scriptstate).toEqual({})
            })
        }
    }

    // The screen's input step (Send with text: input trigger → editinput →
    // the user's message), Stop pressed while the input trigger waits on a
    // dialog, force-released (stopPreparing), the same chat sends again, then
    // the dialog is answered (0.9.0 verify D1, browser c2-release.mjs).
    for (const during of ['B holds the send lock', 'no send runs'] as const) {
        test(`input trigger: effects after an input answered after Stop do not run (${during})`, async () => {
            const charA = stores.DBState.db.characters[0] as any
            charA.triggerscript = [{ comment: '', type: 'input', conditions: [], effect: [
                { type: 'v2GetAlertInput', displayType: 'value', display: 'q', outputVar: 'answer', indent: 0 },
                { type: 'v2SetCharacterDesc', valueType: 'value', value: 'desc from the stopped input trigger', indent: 0 },
            ] }]
            const input = deferred<string>()
            const inputOpen = deferred()
            h.inputGate = input.promise
            h.onInput = () => inputOpen.resolve()
            const ref = { chaId: 'A', chatId: 'chat-a' }
            const at = { charIndex: 0, chatIndex: 0 }
            const key = gs.chatGenKey('chat-a')
            const prep = gs.beginPreparing(key)!
            pin.tagLaneGeneration(ref, at, gs.preparingIdOf(key, prep)!)
            let stepOutcome: unknown = 'pending'
            void pin.runPinned(ref, at, undefined, (hold) => runSendInputStep(hold, 'typed by the user', ref, at, () => {}), null, prep.signal)
                .then((v) => { stepOutcome = v }, (e) => { stepOutcome = e })
            await inputOpen.promise
            h.inputGate = null
            gs.stopPreparing(key, { graceMs: 0 })
            await until(() => !get(gs.preparingGenerations).has(key), 'the force release')
            await tick()
            // the same chat sends again (its trigger is gone now) and grows
            charA.triggerscript = []
            const sendA2 = sendChat()
            ;(await nextGate()).answer('reply to A2')
            expect(await sendA2).toBe(true)
            const grown = chatOf(0).message.map((m: any) => m.data)
            expect(grown).toEqual(['question for A', 'reply to A2'])
            let sendB: Promise<boolean> | null = null
            const stall = deferred()
            if (during === 'B holds the send lock') {
                const stalled = deferred()
                h.stallGate = stall.promise
                h.onStall = () => stalled.resolve()
                h.stallTokenizer = (m) => String(m?.content ?? '').includes('question for B')
                stores.selectedCharID.set(1)
                sendB = sendChat()
                await stalled.promise
            }
            input.resolve('answer') // the old dialog is answered
            for (let i = 0; i < 30; i++) await tick()
            if (sendB) {
                stall.resolve()
                ;(await nextGate()).answer('reply to B')
                expect(await sendB).toBe(true)
                expect(chatOf(1).message.map((m: any) => m.data)).toEqual(['question for B', 'reply to B'])
                expect(chatOf(1).scriptstate).toEqual({})
            }
            expect(stepOutcome).toBeInstanceOf(pin.LaneReleasedError)
            expect(chatOf(0).message.map((m: any) => m.data)).toEqual(grown)
            expect((stores.DBState.db.characters[0] as any).desc).toBe('Alice desc')
            expect(chatOf(0).scriptstate).toEqual({})
        })
    }

    // (verify D1 b) Not about Stop: a trigger effect that changes the
    // character (here its description) used to put back the whole copy of
    // the character taken when the trigger started, undoing what changed
    // meanwhile.
    test('input trigger setting the description keeps the user message (no Stop)', async () => {
        const charA = stores.DBState.db.characters[0] as any
        charA.triggerscript = [{ comment: '', type: 'input', conditions: [], effect: [
            { type: 'v2SetCharacterDesc', valueType: 'value', value: 'desc from the input trigger', indent: 0 },
        ] }]
        const ref = { chaId: 'A', chatId: 'chat-a' }
        const at = { charIndex: 0, chatIndex: 0 }
        const next = await pin.runPinned(ref, at, undefined, (hold) => runSendInputStep(hold, 'typed by the user', ref, at, () => {}))
        expect(next).toBe('send')
        expect((stores.DBState.db.characters[0] as any).desc).toBe('desc from the input trigger')
        expect(chatOf(0).message.map((m: any) => m.data)).toEqual(['question for A', 'typed by the user'])
    })

    test('manual trigger (no send) waiting on input keeps messages that arrived meanwhile', async () => {
        const { runTrigger } = await import('./triggers')
        const charA = stores.DBState.db.characters[0] as any
        charA.triggerscript = [{ comment: 'btn', type: 'manual', conditions: [], effect: [
            { type: 'v2GetAlertInput', displayType: 'value', display: 'q', outputVar: 'answer', indent: 0 },
            { type: 'v2SetCharacterDesc', valueType: 'value', value: 'desc from the button', indent: 0 },
        ] }]
        const input = deferred<string>()
        const inputOpen = deferred()
        h.inputGate = input.promise
        h.onInput = () => inputOpen.resolve()
        const done = runTrigger(charA, 'manual', { chat: chatOf(0), manualName: 'btn' })
        await inputOpen.promise
        h.inputGate = null
        chatOf(0).message.push({ role: 'char', data: 'arrived meanwhile', chatId: 'a-m1' })
        input.resolve('answer')
        await done
        expect((stores.DBState.db.characters[0] as any).desc).toBe('desc from the button')
        expect(chatOf(0).message.map((m: any) => m.data)).toEqual(['question for A', 'arrived meanwhile'])
        expect(chatOf(0).scriptstate).toEqual({ $answer: 'answer' })
    })

    // STILL OPEN (not closed in R3): a plugin's own code after its own await
    // cannot be told apart from another chat's (no async context, and the
    // plugin API's names and values stay). This pins what happens today — A's
    // late write lands in B — so a fix shows up here: when the path is closed,
    // flip the assertions marked LEAK to the commented correct outcome.
    test('plugin chat-output handler of A writes "the current chat" after the release (past the dead-pin window) — open path, current behavior', async () => {
        const wake = deferred()
        const parked = deferred()
        let writeError: unknown = null
        let wrote = false
        pluginV2.chatOutput.add((async () => {
            parked.resolve()
            await wake.promise
            try {
            // what a plugin does with getCurrentCharacterIndex / getCurrentChatIndex / setChatToIndex
            const ci = pin.pluginCharIndex()
            const char = stores.DBState.db.characters[ci]
            const chi = pin.pluginChatIndexOf(char)!
            const chat = structuredClone($stateSnapshot(char.chats[chi]))
            chat.message.push({ role: 'char', data: 'written by A\'s plugin' })
            await applyPluginChatWrite(ci, chi, chat)
            wrote = true
            } catch (e) { writeError = e }
        }) as any)
        const sendA = sendChat()
        ;(await nextGate()).answer('reply to A')
        await parked.promise
        await forceRelease('chat-a')
        await sendA
        const { sendB, gateB } = await sendBAndWait()
        const realNow = Date.now
        vi.spyOn(Date, 'now').mockImplementation(() => realNow() + pin.DEAD_PIN_TTL_MS + 1000)
        wake.resolve()
        await until(() => writeError !== null || wrote, 'the plugin write')
        vi.restoreAllMocks()
        gateB.answer('reply to B')
        expect(await sendB).toBe(true)
        expect(writeError).toBeNull()
        expect(wrote).toBe(true)
        // LEAK — correct: toEqual(['question for B', 'reply to B'])
        expect(chatOf(1).message.map((m: any) => m.data)).toEqual(['question for B', 'reply to B', "written by A's plugin"])
    })
})

function $stateSnapshot<T>(v: T): T { return JSON.parse(JSON.stringify(v)) }
