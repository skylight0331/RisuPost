// G10 trigger golden (0.9.0 R0): pins what runTrigger does today, effect by
// effect, before R4 splits it into one handler per effect. Input = trigger
// definitions + character/chat state, output = the returned object, the
// database afterwards and every call that left runTrigger. The values are the
// current code's actual output; a change here needs a written reason
// (test/golden/README.md). Snapshots: test/golden/snapshots/G10/*.json.
//
// Real: runTrigger, the CBS parser (risuChatParser), generationPin, calcString,
// parseChatML. Fake (recorded, deterministic): the request layer
// (requestChatData), alerts, commands (processMultiCommand), image generation,
// inlay writing, HypaProcesser similarity, Lua (runScripted), tokenizer
// (character count), module triggers, Math.random. So effects that reach those
// are pinned only up to the call they make and what they do with the answer.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { get, writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => ({
    db: { characters: [] } as any,
    calls: [] as any[],
    moduleTriggers: [] as any[],
    alertInputAnswers: [] as string[],
    alertSelectAnswers: [] as string[],
    requestAnswers: [] as any[],
    imageAnswers: [] as (string | false)[],
}))

vi.mock('../storage/database.svelte', async () => {
    const pin = await import('./generationPin')
    return {
        appVer: '0.0.0-golden',
        getDatabase: () => h.db,
        setDatabase: (v: any) => { h.db = v },
        getCurrentCharacter: () => pin.activeCharacter(),
        getCurrentChat: () => pin.activeChat(),
    }
})
vi.mock('../stores.svelte', () => ({
    DBState: { get db() { return h.db } },
    selectedCharID: writable(0),
    selIdState: { selId: 0 },
    ReloadGUIPointer: writable(0),
    ReloadChatPointer: writable({} as Record<number, number>),
    CurrentTriggerIdStore: writable(null as string | null),
    CharEmotion: writable({}),
}))
vi.mock('../globalApi.svelte', () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: () => Promise.resolve(''),
}))
vi.mock('../tokenizer', () => ({
    tokenize: async (s: string) => { h.calls.push({ tokenize: s }); return [...s].length },
}))
vi.mock('./modules', () => ({
    getModuleTriggers: () => h.moduleTriggers.map((t) => ({ ...t })),
    getModules: () => [],
    getModuleAssets: () => [],
    getModuleLorebooks: () => [],
    getModuleRegexScripts: () => [],
}))
vi.mock('./command', () => ({
    processMultiCommand: async (cmd: string) => { h.calls.push({ command: cmd }); return '' },
}))
vi.mock('../alert', () => ({
    alertError: (m: string) => { h.calls.push({ alertError: m }) },
    alertNormal: (m: string) => { h.calls.push({ alertNormal: m }) },
    alertInput: async (m: string) => { const a = h.alertInputAnswers.shift() ?? ''; h.calls.push({ alertInput: m, answer: a }); return a },
    alertSelect: async (opts: string[], display?: string) => { const a = h.alertSelectAnswers.shift() ?? '0'; h.calls.push({ alertSelect: opts, display: display ?? null, answer: a }); return a },
}))
vi.mock('./request/request', () => ({
    requestChatData: async (arg: any, model: string) => {
        h.calls.push({ requestChatData: { formated: arg.formated, useStreaming: arg.useStreaming, noMultiGen: arg.noMultiGen, moduleId: arg.moduleId ?? null }, model })
        return h.requestAnswers.shift() ?? { type: 'success', result: 'fake reply' }
    },
}))
vi.mock('./request/shared', () => ({
    collectStreamingText: async (s: string[]) => { h.calls.push({ collectStreamingText: true }); return s.join('') },
}))
vi.mock('./stableDiff', () => ({
    generateAIImage: async (prompt: string, _char: any, neg: string, kind: string) => {
        h.calls.push({ generateAIImage: { prompt, neg, kind } })
        return h.imageAnswers.shift() ?? 'data:image/png;base64,AAAA'
    },
}))
vi.mock('./files/inlays', () => ({
    writeInlayImage: async (img: any) => { h.calls.push({ writeInlayImage: img.src }); return 'inlay-id-1' },
}))
vi.mock('./memory/hypamemory', () => ({
    // Fake similarity: texts that share the most characters with the query first.
    HypaProcesser: class {
        texts: string[] = []
        async addText(t: string[]) { h.calls.push({ hypaAddText: t }); this.texts.push(...t) }
        async similaritySearch(q: string) {
            h.calls.push({ hypaSearch: q })
            const score = (t: string) => [...new Set(t)].filter((c) => q.includes(c)).length
            return [...this.texts].sort((a, b) => score(b) - score(a) || a.localeCompare(b))
        }
    },
}))
vi.mock('./scriptings', () => ({
    runScripted: async (code: string, arg: any) => {
        h.calls.push({ runScripted: code, mode: arg.mode, lowLevelAccess: arg.lowLevelAccess, moduleId: arg.moduleId ?? null })
        // what a script doing setVar('lua', getVar('lua') .. 'x') and adding a message would do
        arg.setVar('lua', arg.getVar('lua') + 'x')
        const chat = { ...arg.chat, message: [...arg.chat.message, { role: 'char', data: 'from lua' }] }
        return { chat, stopSending: code.includes('stop') }
    },
}))

const pin = await import('./generationPin')
const stores = await import('../stores.svelte')
const { runTrigger } = await import('./triggers')

const SNAP = '../../../test/golden/snapshots/G10/'
const pretty = (v: unknown) => JSON.stringify(v, (_k, val) => val === undefined ? '<undefined>' : val, 2) + '\n'

// ---- fixtures -------------------------------------------------------------

function lore(comment: string, key: string, content: string, extra: Record<string, unknown> = {}) {
    return { key, comment, content, mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false, ...extra }
}

function makeChar(over: Record<string, any> = {}) {
    return {
        type: 'character',
        chaId: 'A',
        name: 'Alice',
        desc: 'Alice desc',
        firstMessage: 'Hello, I am {{char}}.',
        alternateGreetings: ['alt zero', 'alt one'],
        defaultVariables: 'hp=10\nmood=calm',
        replaceGlobalNote: 'char global note',
        lowLevelAccess: false,
        chatPage: 0,
        globalLore: [
            lore('Castle', 'castle', 'A big castle.'),
            lore('Forest', 'forest,woods', 'A dark forest.', { insertorder: 50 }),
        ],
        triggerscript: [] as any[],
        chats: [
            {
                id: 'chat-a1',
                name: 'Chat 1',
                fmIndex: -1,
                note: 'author note',
                scriptstate: { $gold: '5' } as Record<string, any>,
                message: [
                    { role: 'char', data: 'Welcome to the castle.' },
                    { role: 'user', data: 'I walk into the forest' },
                    { role: 'char', data: 'The woods are dark' },
                    { role: 'user', data: 'Look around 42' },
                ],
            },
            { id: 'chat-a2', name: 'Chat 2', fmIndex: 1, note: '', scriptstate: {}, message: [{ role: 'char', data: 'other chat' }] },
        ],
        ...over,
    }
}

function makeDb(char: any) {
    return {
        characters: [char, makeChar({ chaId: 'B', name: 'Bob', triggerscript: [], chats: [{ id: 'chat-b1', fmIndex: -1, note: '', scriptstate: {}, message: [] }] })],
        templateDefaultVariables: 'tmpl=fromTemplate\nhp=99',
        globalChatVariables: {},
        personaPrompt: 'current persona prompt',
        selectedPersona: 0,
        personas: [{ name: 'Me', personaPrompt: 'saved persona prompt', icon: '' }],
        username: 'User',
        modules: [],
        enabledModules: [],
    }
}

type Eff = Record<string, any>
const ef = (type: string, props: Eff = {}): Eff => ({ type, indent: 0, ...props })
const trig = (effect: Eff[], over: Eff = {}) => ({ comment: over.comment ?? '', type: over.type ?? 'output', conditions: over.conditions ?? [], effect, ...over })

interface Case {
    name: string
    triggers: any[]
    mode?: string
    char?: Record<string, any>
    arg?: Record<string, any>
    moduleTriggers?: any[]
    alertInput?: string[]
    alertSelect?: string[]
    requests?: any[]
    images?: (string | false)[]
    random?: number[]
    chatOverride?: any
    /** selectedCharID while the trigger runs (the screen shows another character) */
    selected?: number
}

const usedTypes = new Set<string>()

function collectTypes(triggers: any[]) {
    for (const t of triggers) for (const e of t.effect) usedTypes.add(e.type)
}

function dbView(db: any) {
    return {
        characters: db.characters.map((c: any) => ({
            chaId: c.chaId,
            desc: c.desc,
            replaceGlobalNote: c.replaceGlobalNote,
            globalLore: c.globalLore,
            chats: c.chats.map((ch: any) => ({ id: ch.id, note: ch.note, scriptstate: ch.scriptstate, message: ch.message })),
        })),
        personaPrompt: db.personaPrompt,
        personas: db.personas,
    }
}

async function runCase(c: Case) {
    collectTypes(c.triggers)
    collectTypes(c.moduleTriggers ?? [])
    const char = makeChar({ ...(c.char ?? {}), triggerscript: c.triggers })
    h.db = makeDb(char)
    h.calls = []
    h.moduleTriggers = c.moduleTriggers ?? []
    h.alertInputAnswers = [...(c.alertInput ?? [])]
    h.alertSelectAnswers = [...(c.alertSelect ?? [])]
    h.requestAnswers = [...(c.requests ?? [])]
    h.imageAnswers = [...(c.images ?? [])]
    stores.selectedCharID.set(c.selected ?? 0)
    stores.ReloadGUIPointer.set(0)
    stores.ReloadChatPointer.set({})
    stores.CurrentTriggerIdStore.set('before')
    const randoms = [...(c.random ?? [])]
    const rnd = vi.spyOn(Math, 'random').mockImplementation(() => randoms.shift() ?? 0.5)
    const log = vi.spyOn(console, 'log').mockImplementation((...a: any[]) => { h.calls.push({ consoleLog: a }) })
    let result: any
    let error: string | null = null
    try {
        const chat = c.chatOverride ?? char.chats[0]
        result = await runTrigger(char as any, (c.mode ?? 'output') as any, { chat, ...(c.arg ?? {}) })
    } catch (e: any) {
        error = String(e?.message ?? e)
    } finally {
        rnd.mockRestore()
        log.mockRestore()
    }
    return {
        name: c.name,
        mode: c.mode ?? 'output',
        error,
        returned: result === undefined ? '<undefined>' : result,
        db: dbView(h.db),
        calls: h.calls,
        stores: {
            ReloadGUIPointer: get(stores.ReloadGUIPointer),
            ReloadChatPointer: get(stores.ReloadChatPointer),
            CurrentTriggerIdStore: get(stores.CurrentTriggerIdStore),
        },
    }
}

async function runGroup(cases: Case[]) {
    const out = []
    for (const c of cases) out.push(await runCase(c))
    return out
}

beforeEach(() => {
    pin.resetGenerationPins()
})
afterEach(() => {
    pin.resetGenerationPins()
})

// Shorthands for v2 operands: "v" = literal value, "r" = read from a variable.
const V = 'value', R = 'var'

// ---- cases ----------------------------------------------------------------

const variableCases: Case[] = [
    {
        name: 'v1 setvar: every operator, CBS in var name and value, default variables',
        triggers: [trig([
            ef('setvar', { operator: '=', var: 'who', value: '{{char}}' }),
            ef('setvar', { operator: '+=', var: 'gold', value: '3' }),
            ef('setvar', { operator: '-=', var: 'hp', value: '4' }),
            ef('setvar', { operator: '*=', var: 'tmpl', value: '2' }),
            ef('setvar', { operator: '/=', var: 'missing', value: '0' }),
            ef('setvar', { operator: '=', var: 'v_{{char}}', value: '1+1' }),
            ef('setvar', { operator: '/=', var: 'gold', value: '3' }),
        ])],
    },
    {
        name: 'v2SetVar: every operator, value from a variable, NaN start',
        triggers: [trig([
            ef('v2SetVar', { operator: '=', var: 'a', value: '7', valueType: V }),
            ef('v2SetVar', { operator: '+=', var: 'a', value: 'gold', valueType: R }),
            ef('v2SetVar', { operator: '-=', var: 'a', value: '2', valueType: V }),
            ef('v2SetVar', { operator: '*=', var: 'a', value: '3', valueType: V }),
            ef('v2SetVar', { operator: '/=', var: 'a', value: '4', valueType: V }),
            ef('v2SetVar', { operator: '%=', var: 'a', value: '4', valueType: V }),
            ef('v2SetVar', { operator: '+=', var: 'mood', value: '1', valueType: V }),
            ef('v2SetVar', { operator: '=', var: 'copy', value: 'nope', valueType: R }),
            ef('v2SetVar', { operator: '=', var: 'gold', value: '5', valueType: V }),
        ])],
    },
    {
        name: 'v2DeclareLocalVar: shadows, writes stay local, gone after the block ends',
        triggers: [trig([
            ef('v2SetVar', { operator: '=', var: 'x', value: 'global', valueType: V }),
            ef('v2If', { source: 'gold', target: '5', targetType: V, condition: '=', indent: 0 }),
            ef('v2DeclareLocalVar', { var: 'x', value: 'local', valueType: V, indent: 1 }),
            ef('v2SetVar', { operator: '=', var: 'seenInside', value: 'x', valueType: R, indent: 1 }),
            ef('v2SetVar', { operator: '=', var: 'x', value: 'changed-local', valueType: V, indent: 1 }),
            ef('v2SetVar', { operator: '=', var: 'seenInside2', value: 'x', valueType: R, indent: 1 }),
            ef('v2DeclareLocalVar', { var: 'fromVar', value: 'gold', valueType: R, indent: 1 }),
            ef('v2SetVar', { operator: '=', var: 'seenFromVar', value: 'fromVar', valueType: R, indent: 1 }),
            ef('v2EndIndent', { indent: 1 }),
            ef('v2SetVar', { operator: '=', var: 'seenAfter', value: 'x', valueType: R }),
            ef('v2SetVar', { operator: '=', var: 'fromVarAfter', value: 'fromVar', valueType: R }),
        ])],
    },
    {
        name: 'conditions: var/value/chatindex operators, exists strict/loose/regex',
        triggers: [
            ['var', 'gold', '5', '='], ['var', 'gold', '6', '!='], ['var', 'gold', '4', '>'], ['var', 'gold', '6', '<'],
            ['var', 'gold', '5', '>='], ['var', 'gold', '5', '<='], ['var', 'nothing', '', 'null'], ['var', 'gold', '', 'true'],
            ['var', 'hp', '10', '='], ['value', '{{char}}', 'Alice', '='], ['chatindex', '', '4', '='], ['chatindex', '', '3', '>'],
            ['var', 'gold', '6', '='], ['var', 'gold', '5', '!='],
        ].map(([type, v, value, operator], i) => trig(
            [ef('setvar', { operator: '=', var: `c${i}`, value: 'pass' })],
            { conditions: [{ type, var: v, value, operator }] },
        )).concat([
            trig([ef('setvar', { operator: '=', var: 'existsStrict', value: 'pass' })], { conditions: [{ type: 'exists', value: 'forest', type2: 'strict', depth: 3 }] }),
            trig([ef('setvar', { operator: '=', var: 'existsStrictMiss', value: 'pass' })], { conditions: [{ type: 'exists', value: 'castle.', type2: 'strict', depth: 3 }] }),
            trig([ef('setvar', { operator: '=', var: 'existsLoose', value: 'pass' })], { conditions: [{ type: 'exists', value: 'WOODS', type2: 'loose', depth: 2 }] }),
            trig([ef('setvar', { operator: '=', var: 'existsRegex', value: 'pass' })], { conditions: [{ type: 'exists', value: '\\d+$', type2: 'regex', depth: 1 }] }),
            trig([ef('setvar', { operator: '=', var: 'existsDepthMiss', value: 'pass' })], { conditions: [{ type: 'exists', value: 'Welcome', type2: 'loose', depth: 1 }] }),
            trig([ef('setvar', { operator: '=', var: 'twoConditions', value: 'pass' })], { conditions: [
                { type: 'var', var: 'gold', value: '5', operator: '=' },
                { type: 'var', var: 'hp', value: '1', operator: '=' },
            ] }),
        ]),
    },
    {
        name: 'setVar of an unchanged value does not mark the chat changed (no GUI reload)',
        triggers: [trig([ef('v2SetVar', { operator: '=', var: 'gold', value: '5', valueType: V })])],
    },
]

const ifOps: [string, string, string][] = [
    ['=', '5', '5.0'], ['=', 'abc', 'abd'], ['!=', '1', '1.0'], ['!=', 'a', 'b'],
    ['>', '3', '2'], ['<', '3', '2'], ['>=', '2', '2'], ['<=', '3', '2'],
    ['∈', 'b', '["a","b"]'], ['∈', 'b', 'not json'], ['∋', '["a","b"]', 'a'], ['∋', 'oops', 'a'],
    ['∉', 'c', '["a","b"]'], ['∉', 'c', 'not json'], ['∌', '["a","b"]', 'a'], ['∌', 'bad', 'a'],
    ['≒', 'Hello World', 'helloworld'], ['≒', '1.00001', '1'], ['≒', '1.1', '1'],
    ['≡', '1', 'true'], ['≡', 'yes', 'false'], ['≡', 'x', 'x'], ['≡', 'true', 'false'],
]

const controlCases: Case[] = [
    {
        name: 'v2IfAdvanced: every operator (value vs value), then/else',
        triggers: [trig(ifOps.flatMap(([op, s, t], i) => [
            ef('v2IfAdvanced', { source: s, sourceType: V, target: t, targetType: V, condition: op, indent: 0 }),
            ef('v2SetVar', { operator: '=', var: `if${i}`, value: 'then', valueType: V, indent: 1 }),
            ef('v2EndIndent', { indent: 1 }),
            ef('v2Else', { indent: 0 }),
            ef('v2SetVar', { operator: '=', var: `if${i}`, value: 'else', valueType: V, indent: 1 }),
            ef('v2EndIndent', { indent: 1 }),
        ]))],
    },
    {
        name: 'v2If: source is always a variable name, target value or variable; nested if',
        triggers: [trig([
            ef('v2If', { source: 'gold', target: '5', targetType: V, condition: '=', indent: 0 }),
            ef('v2If', { source: 'hp', target: 'gold', targetType: R, condition: '>', indent: 1 }),
            ef('v2SetVar', { operator: '=', var: 'nested', value: 'yes', valueType: V, indent: 2 }),
            ef('v2EndIndent', { indent: 2 }),
            ef('v2Else', { indent: 1 }),
            ef('v2SetVar', { operator: '=', var: 'nested', value: 'no', valueType: V, indent: 2 }),
            ef('v2EndIndent', { indent: 2 }),
            ef('v2EndIndent', { indent: 1 }),
            ef('v2If', { source: 'gold', target: '99', targetType: V, condition: '=', indent: 0 }),
            ef('v2SetVar', { operator: '=', var: 'skipped', value: 'ran', valueType: V, indent: 1 }),
            ef('v2EndIndent', { indent: 1 }),
            ef('v2SetVar', { operator: '=', var: 'after', value: 'ran', valueType: V }),
        ])],
    },
    {
        name: 'v2LoopNTimes runs the body N times; v2Loop + v2BreakLoop; nested loops',
        triggers: [trig([
            ef('v2LoopNTimes', { value: '3', valueType: V, indent: 0 }),
            ef('v2SetVar', { operator: '+=', var: 'n', value: '1', valueType: V, indent: 1 }),
            ef('v2LoopNTimes', { value: 'two', valueType: R, indent: 1 }),
            ef('v2SetVar', { operator: '+=', var: 'inner', value: '1', valueType: V, indent: 2 }),
            ef('v2EndIndent', { indent: 2, endOfLoop: true }),
            ef('v2EndIndent', { indent: 1, endOfLoop: true }),
            ef('v2Loop', { indent: 0 }),
            ef('v2SetVar', { operator: '+=', var: 'm', value: '1', valueType: V, indent: 1 }),
            ef('v2If', { source: 'm', target: '4', targetType: V, condition: '>=', indent: 1 }),
            ef('v2BreakLoop', { indent: 2 }),
            ef('v2EndIndent', { indent: 2 }),
            ef('v2EndIndent', { indent: 1, endOfLoop: true }),
            ef('v2LoopNTimes', { value: 'abc', valueType: V, indent: 0 }),
            ef('v2SetVar', { operator: '+=', var: 'nanLoop', value: '1', valueType: V, indent: 1 }),
            ef('v2EndIndent', { indent: 1, endOfLoop: true }),
        ])],
        char: { defaultVariables: 'two=2' },
    },
    {
        name: 'v2LoopNTimes 150 times (passes the 100-iteration yield)',
        triggers: [trig([
            ef('v2LoopNTimes', { value: '150', valueType: V, indent: 0 }),
            ef('v2SetVar', { operator: '+=', var: 'n', value: '1', valueType: V, indent: 1 }),
            ef('v2EndIndent', { indent: 1, endOfLoop: true }),
        ])],
    },
    {
        name: 'v2StopTrigger ends only its trigger; v2Header, v2Comment, v2ConsoleLog',
        triggers: [
            trig([
                ef('v2Header', { code: '', indent: 0 }),
                ef('v2Comment', { value: 'just a note', indent: 0 }),
                ef('v2ConsoleLog', { source: 'gold', sourceType: R }),
                ef('v2ConsoleLog', { source: 'literal {{char}}', sourceType: V }),
                ef('v2SetVar', { operator: '=', var: 'first', value: '1', valueType: V }),
                ef('v2StopTrigger', {}),
                ef('v2SetVar', { operator: '=', var: 'afterStop', value: '1', valueType: V }),
            ]),
            trig([ef('v2SetVar', { operator: '=', var: 'secondTrigger', value: '1', valueType: V })]),
        ],
    },
    {
        name: 'trigger type must match the mode; manualName runs by comment',
        triggers: [
            trig([ef('v2SetVar', { operator: '=', var: 'out', value: '1', valueType: V })], { type: 'output' }),
            trig([ef('v2SetVar', { operator: '=', var: 'inp', value: '1', valueType: V })], { type: 'input' }),
            trig([ef('v2SetVar', { operator: '=', var: 'start', value: '1', valueType: V })], { type: 'start' }),
            trig([ef('v2SetVar', { operator: '=', var: 'manual', value: '1', valueType: V })], { type: 'manual', comment: 'btn' }),
        ],
        mode: 'input',
    },
    {
        name: 'manual run by name (arg.manualName) ignores type',
        triggers: [
            trig([ef('v2SetVar', { operator: '=', var: 'byName', value: '1', valueType: V })], { type: 'output', comment: 'btn' }),
            trig([ef('v2SetVar', { operator: '=', var: 'other', value: '1', valueType: V })], { type: 'manual', comment: 'other' }),
        ],
        mode: 'manual',
        arg: { manualName: 'btn', triggerId: 'trig-1' },
    },
    {
        name: 'runtrigger / v2RunTrigger call manual triggers and carry chat, prompts, stop',
        triggers: [
            trig([
                ef('runtrigger', { value: 'sub' }),
                ef('v2RunTrigger', { target: 'sub2' }),
                ef('v2SetVar', { operator: '=', var: 'seenCount', value: 'count', valueType: R }),
            ]),
            trig([
                ef('v2SetVar', { operator: '+=', var: 'count', value: '1', valueType: V }),
                ef('v2Impersonate', { role: 'char', value: 'from sub', valueType: V }),
                ef('v2SystemPrompt', { location: 'start', value: 'sub prompt', valueType: V }),
            ], { type: 'manual', comment: 'sub' }),
            trig([
                ef('v2SetVar', { operator: '+=', var: 'count', value: '10', valueType: V }),
                ef('v2StopPromptSending', {}),
            ], { type: 'manual', comment: 'sub2' }),
        ],
    },
    {
        name: 'v2RunTrigger recursion is cut at 10 without low-level access',
        triggers: [
            trig([ef('v2RunTrigger', { target: 'loop' })]),
            trig([
                ef('v2SetVar', { operator: '+=', var: 'depth', value: '1', valueType: V }),
                ef('v2RunTrigger', { target: 'loop' }),
            ], { type: 'manual', comment: 'loop' }),
        ],
    },
    {
        name: 'stop and sendAIprompt (v1 and v2); sendAIprompt needs low-level access',
        triggers: [trig([
            ef('stop', {}),
            ef('sendAIprompt', {}),
            ef('v2SendAIprompt', {}),
        ])],
    },
    {
        name: 'sendAIprompt with low-level access',
        triggers: [trig([ef('v2SendAIprompt', {}), ef('sendAIprompt', {})])],
        char: { lowLevelAccess: true },
    },
    {
        name: 'module triggers run after the character triggers',
        triggers: [trig([ef('v2SetVar', { operator: '=', var: 'order', value: 'char', valueType: V })])],
        moduleTriggers: [trig([
            ef('v2SetVar', { operator: '=', var: 'seen', value: 'order', valueType: R }),
            ef('v2SetVar', { operator: '=', var: 'order', value: 'module', valueType: V }),
        ]), { ...trig([ef('v2SetVar', { operator: '=', var: 'moduleId', value: 'had', valueType: V })]), moduleId: 'mod-1' }],
    },
    {
        name: 'no triggers at all returns null',
        triggers: [],
    },
]

const displayCases: Case[] = [
    {
        name: 'display mode: only the allow list runs, vars go to tempVars, display state round trip',
        mode: 'display',
        arg: { displayMode: true, displayData: '<p>shown</p>', tempVars: { pre: 'set' } },
        triggers: [trig([
            ef('v2GetDisplayState', { outputVar: 'shown' }),
            ef('v2ConcatString', { source1: 'shown', source1Type: R, source2: ' + more', source2Type: V, outputVar: 'next' }),
            ef('v2SetDisplayState', { value: 'next', valueType: R }),
            ef('v2SetVar', { operator: '=', var: 'gold', value: '1', valueType: V }),
            ef('v2SetVar', { operator: '=', var: 'pre2', value: 'pre', valueType: R }),
            ef('v2Impersonate', { role: 'user', value: 'not allowed in display', valueType: V }),
            ef('v2SetAuthorNote', { value: 'not allowed', valueType: V }),
            ef('v2Calculate', { expression: '1+2', expressionType: V, outputVar: 'calc' }),
        ], { type: 'display' })],
    },
    {
        name: 'display state effects outside display mode end the whole run (returns undefined)',
        triggers: [trig([
            ef('v2SetVar', { operator: '=', var: 'before', value: '1', valueType: V }),
            ef('v2GetDisplayState', { outputVar: 'shown' }),
            ef('v2SetVar', { operator: '=', var: 'after', value: '1', valueType: V }),
        ])],
    },
    {
        name: 'v2ShowAlert in display mode is skipped (not on the allow list)',
        mode: 'display',
        arg: { displayMode: true, displayData: 'x' },
        triggers: [trig([ef('v2ShowAlert', { value: 'hi', valueType: V })], { type: 'display' })],
    },
    {
        name: 'request mode: request state get/set/role/length on the JSON in displayData',
        mode: 'request',
        arg: { displayMode: true, displayData: JSON.stringify([{ role: 'system', content: 'sys' }, { role: 'user', content: 'hello' }]) },
        triggers: [trig([
            ef('v2GetRequestStateLength', { outputVar: 'len' }),
            ef('v2GetRequestState', { index: '1', indexType: V, outputVar: 'c1' }),
            ef('v2GetRequestStateRole', { index: '0', indexType: V, outputVar: 'r0' }),
            ef('v2GetRequestState', { index: '5', indexType: V, outputVar: 'c5' }),
            ef('v2SetRequestState', { index: '1', indexType: V, value: 'edited {{char}}', valueType: V }),
            ef('v2SetRequestStateRole', { index: '1', indexType: V, value: 'assistant', valueType: V }),
            ef('v2SetRequestStateRole', { index: '0', indexType: V, value: 'char', valueType: V }),
            ef('v2SetDisplayState', { value: 'not in request list', valueType: V }),
        ], { type: 'request' })],
    },
    {
        name: 'request state effects outside display mode end the run (returns undefined)',
        mode: 'request',
        triggers: [trig([
            ef('v2SetVar', { operator: '=', var: 'before', value: '1', valueType: V }),
            ef('v2GetRequestStateLength', { outputVar: 'len' }),
        ], { type: 'request' })],
    },
    {
        name: 'request mode without displayMode: v2SetRequestState / role / get role end the run',
        mode: 'request',
        triggers: [
            trig([ef('v2SetRequestState', { index: '0', indexType: V, value: 'x', valueType: V })], { type: 'request' }),
        ],
    },
    {
        name: 'request mode without displayMode: role effects',
        mode: 'request',
        triggers: [
            trig([ef('v2GetRequestStateRole', { index: '0', indexType: V, outputVar: 'r' })], { type: 'request' }),
            trig([ef('v2SetRequestStateRole', { index: '0', indexType: V, value: 'user', valueType: V })], { type: 'request' }),
        ],
    },
    {
        name: 'v2SetDisplayState outside display mode ends the run',
        triggers: [trig([ef('v2SetDisplayState', { value: 'x', valueType: V })])],
    },
]

const stringCases: Case[] = [
    {
        name: 'v2ExtractRegex: groups, $&, $$, no match, from variables',
        char: { defaultVariables: 're=(\\w+)@(\\w+)\nfl=i' },
        triggers: [trig([
            ef('v2ExtractRegex', { value: 'mail: bob@example now', valueType: V, regex: '(\\w+)@(\\w+)', regexType: V, flags: '', flagsType: V, result: '$2/$1 [$&] $$ $9', resultType: V, outputVar: 'm1' }),
            ef('v2ExtractRegex', { value: 'nothing here', valueType: V, regex: '\\d+', regexType: V, flags: 'g', flagsType: V, result: 'n=$1 [$&] $$', resultType: V, outputVar: 'm2' }),
            ef('v2ExtractRegex', { value: 'X@Y', valueType: V, regex: 're', regexType: R, flags: 'fl', flagsType: R, result: '$1', resultType: V, outputVar: 'm3' }),
        ])],
    },
    {
        name: 'v1 extractRegex needs low-level access',
        triggers: [trig([ef('extractRegex', { value: 'a1b2', regex: '(\\d)', flags: 'g', result: '<$1|$&|$$>', inputVar: 'x' })])],
    },
    {
        name: 'v1 extractRegex with low-level access',
        char: { lowLevelAccess: true },
        triggers: [trig([ef('extractRegex', { value: 'a1b2', regex: '(\\d)', flags: 'g', result: '<$1|$&|$$>', inputVar: 'x' })])],
    },
    {
        name: 'v2RegexTest: match, no match, bad pattern',
        triggers: [trig([
            ef('v2RegexTest', { value: 'Hello', valueType: V, regex: '^h', regexType: V, flags: 'i', flagsType: V, outputVar: 't1' }),
            ef('v2RegexTest', { value: 'Hello', valueType: V, regex: '^h', regexType: V, flags: '', flagsType: V, outputVar: 't2' }),
            ef('v2RegexTest', { value: 'Hello', valueType: V, regex: '(', regexType: V, flags: '', flagsType: V, outputVar: 't3' }),
        ])],
    },
    {
        name: 'char-level string effects',
        triggers: [trig([
            ef('v2GetCharAt', { source: 'héllo', sourceType: V, index: '1', indexType: V, outputVar: 'at1' }),
            ef('v2GetCharAt', { source: 'abc', sourceType: V, index: '9', indexType: V, outputVar: 'at9' }),
            ef('v2GetCharCount', { source: '한글abc', sourceType: V, outputVar: 'count' }),
            ef('v2GetCharCount', { source: 'gold', sourceType: R, outputVar: 'countVar' }),
            ef('v2ToLowerCase', { source: 'MiXeD Ä', sourceType: V, outputVar: 'lower' }),
            ef('v2ToUpperCase', { source: 'mixed ß', sourceType: V, outputVar: 'upper' }),
            ef('v2SetCharAt', { source: 'abc', sourceType: V, index: '1', indexType: V, value: 'XYZ', valueType: V, outputVar: 'set1' }),
            ef('v2SetCharAt', { source: 'abc', sourceType: V, index: '5', indexType: V, value: 'Z', valueType: V, outputVar: 'set5' }),
            ef('v2ConcatString', { source1: 'gold', source1Type: R, source2: '{{char}}', source2Type: V, outputVar: 'cat' }),
        ])],
    },
    {
        name: 'v2SplitString: value, var, regex with and without slashes, bad regex',
        char: { defaultVariables: 'sep=-' },
        triggers: [trig([
            ef('v2SplitString', { source: 'a,b,,c', sourceType: V, delimiter: ',', delimiterType: V, outputVar: 's1' }),
            ef('v2SplitString', { source: 'a-b-c', sourceType: V, delimiter: 'sep', delimiterType: R, outputVar: 's2' }),
            ef('v2SplitString', { source: 'a1B2c', sourceType: V, delimiter: '/[0-9]/g', delimiterType: 'regex', outputVar: 's3' }),
            ef('v2SplitString', { source: 'aXbxc', sourceType: V, delimiter: '/x/i', delimiterType: 'regex', outputVar: 's4' }),
            ef('v2SplitString', { source: 'a b  c', sourceType: V, delimiter: '\\s+', delimiterType: 'regex', outputVar: 's5' }),
            ef('v2SplitString', { source: 'a(b', sourceType: V, delimiter: '(', delimiterType: 'regex', outputVar: 's6' }),
        ])],
    },
    {
        name: 'v2ReplaceString: $0, $1 target group, format string, flags, bad pattern',
        triggers: [trig([
            ef('v2ReplaceString', { source: 'cat bat', sourceType: V, regex: '(\\w)at', regexType: V, result: '$0', resultType: V, replacement: 'dog', replacementType: V, flags: 'g', flagsType: V, outputVar: 'r0' }),
            ef('v2ReplaceString', { source: 'cat bat', sourceType: V, regex: '(\\w)at', regexType: V, result: '$1', resultType: V, replacement: 'H', replacementType: V, flags: 'g', flagsType: V, outputVar: 'r1' }),
            ef('v2ReplaceString', { source: 'cat bat', sourceType: V, regex: '(\\w)(at)', regexType: V, result: '[$2-$1|$&|$$]', resultType: V, replacement: '', replacementType: V, flags: '', flagsType: V, outputVar: 'r2' }),
            ef('v2ReplaceString', { source: 'abc', sourceType: V, regex: '(', regexType: V, result: '$0', resultType: V, replacement: 'x', replacementType: V, flags: '', flagsType: V, outputVar: 'r3' }),
            ef('v2ReplaceString', { source: 'aaa', sourceType: V, regex: '(x)?a', regexType: V, result: '$1', resultType: V, replacement: 'Q', replacementType: V, flags: 'g', flagsType: V, outputVar: 'r4' }),
        ])],
    },
    {
        name: 'v2Calculate: $var substitution, non-number var, operators, broken expression',
        triggers: [trig([
            ef('v2Calculate', { expression: '$gold * 2 + 1', expressionType: V, outputVar: 'c1' }),
            ef('v2Calculate', { expression: '$mood + 3', expressionType: V, outputVar: 'c2' }),
            ef('v2Calculate', { expression: '(10 - 4) / 4', expressionType: V, outputVar: 'c3' }),
            ef('v2Calculate', { expression: '2 ^ 3 % 5', expressionType: V, outputVar: 'c4' }),
            ef('v2Calculate', { expression: '1 + * 2', expressionType: V, outputVar: 'c5' }),
            ef('v2Calculate', { expression: '3 > 2', expressionType: V, outputVar: 'c6' }),
        ])],
    },
    {
        name: 'v2Random uses Math.random (stubbed) between min and max',
        random: [0, 0.999, 0.5],
        triggers: [trig([
            ef('v2Random', { min: '1', minType: V, max: '6', maxType: V, outputVar: 'd1' }),
            ef('v2Random', { min: '1', minType: V, max: '6', maxType: V, outputVar: 'd2' }),
            ef('v2Random', { min: 'gold', minType: R, max: '15', maxType: V, outputVar: 'd3' }),
        ])],
    },
    {
        name: 'v2Tokenize (fake tokenizer: character count)',
        triggers: [trig([ef('v2Tokenize', { value: 'hello {{char}}', valueType: V, outputVar: 'tok' })])],
    },
    {
        name: 'v2QuickSearchChat: strict, loose, regex, NaN depth',
        triggers: [trig([
            ef('v2QuickSearchChat', { value: 'forest', valueType: V, depth: '3', depthType: V, condition: 'strict', outputVar: 'q1' }),
            ef('v2QuickSearchChat', { value: 'DARK', valueType: V, depth: '2', depthType: V, condition: 'loose', outputVar: 'q2' }),
            ef('v2QuickSearchChat', { value: '^Welcome', valueType: V, depth: '10', depthType: V, condition: 'regex', outputVar: 'q3' }),
            ef('v2QuickSearchChat', { value: 'Welcome', valueType: V, depth: 'x', depthType: V, condition: 'loose', outputVar: 'q4' }),
            ef('v2QuickSearchChat', { value: 'Look', valueType: V, depth: '0', depthType: V, condition: 'loose', outputVar: 'q5' }),
        ])],
    },
]

const collectionCases: Case[] = [
    {
        name: 'array variables',
        triggers: [trig([
            ef('v2MakeArrayVar', { var: 'arr' }),
            ef('v2PushArrayVar', { var: 'arr', value: 'a', valueType: V }),
            ef('v2PushArrayVar', { var: 'arr', value: 'gold', valueType: R }),
            ef('v2UnshiftArrayVar', { var: 'arr', value: 'z', valueType: V }),
            ef('v2SpliceArrayVar', { var: 'arr', start: '1', startType: V, item: 'ins', itemType: V }),
            ef('v2GetArrayVarLength', { var: 'arr', outputVar: 'len' }),
            ef('v2GetArrayVar', { var: 'arr', index: '1', indexType: V, outputVar: 'at1' }),
            ef('v2GetArrayVar', { var: 'arr', index: '9', indexType: V, outputVar: 'at9' }),
            ef('v2SetArrayVar', { var: 'arr', index: '0', indexType: V, value: 'first', valueType: V }),
            ef('v2SetArrayVar', { var: 'arr', index: 'x', indexType: V, value: 'nan', valueType: V }),
            ef('v2SetArrayVar', { var: 'arr', index: '6', indexType: V, value: 'far', valueType: V }),
            ef('v2SliceArrayVar', { var: 'arr', start: '1', startType: V, end: '3', endType: V, outputVar: 'slice' }),
            ef('v2GetIndexOfValueInArrayVar', { var: 'arr', value: 'a', valueType: V, outputVar: 'idxA' }),
            ef('v2GetIndexOfValueInArrayVar', { var: 'arr', value: 'zz', valueType: V, outputVar: 'idxZZ' }),
            ef('v2JoinArrayVar', { var: 'arr', varType: R, delimiter: '|', delimiterType: V, outputVar: 'joined' }),
            ef('v2JoinArrayVar', { var: '["x","y"]', varType: V, delimiter: '+', delimiterType: V, outputVar: 'joinedLit' }),
            ef('v2PopArrayVar', { var: 'arr', outputVar: 'popped' }),
            ef('v2ShiftArrayVar', { var: 'arr', outputVar: 'shifted' }),
            ef('v2RemoveIndexFromArrayVar', { var: 'arr', index: '1', indexType: V }),
        ])],
    },
    {
        name: 'array effects on a variable that is not JSON',
        char: { defaultVariables: 'bad=notjson' },
        triggers: [trig([
            ef('v2GetArrayVarLength', { var: 'bad', outputVar: 'len' }),
            ef('v2GetArrayVar', { var: 'bad', index: '0', indexType: V, outputVar: 'at' }),
            ef('v2SliceArrayVar', { var: 'bad', start: '0', startType: V, end: '1', endType: V, outputVar: 'slice' }),
            ef('v2GetIndexOfValueInArrayVar', { var: 'bad', value: 'a', valueType: V, outputVar: 'idx' }),
            ef('v2JoinArrayVar', { var: 'bad', varType: R, delimiter: ',', delimiterType: V, outputVar: 'joined' }),
            ef('v2SetArrayVar', { var: 'bad', index: '0', indexType: V, value: 'x', valueType: V }),
            ef('v2PopArrayVar', { var: 'p1', outputVar: 'pop' }),
            ef('v2ShiftArrayVar', { var: 'p2', outputVar: 'shift' }),
            ef('v2PushArrayVar', { var: 'p3', value: 'a', valueType: V }),
            ef('v2UnshiftArrayVar', { var: 'p4', value: 'a', valueType: V }),
            ef('v2SpliceArrayVar', { var: 'p5', start: '0', startType: V, item: 'a', itemType: V }),
            ef('v2RemoveIndexFromArrayVar', { var: 'p6', index: '0', indexType: V }),
            ef('v2SetVar', { operator: '=', var: 'bad2', value: 'bad', valueType: R }),
        ])],
    },
    {
        name: 'v2MakeArrayVar with a [bracketed] name ends the run (returns undefined)',
        triggers: [trig([
            ef('v2SetVar', { operator: '=', var: 'before', value: '1', valueType: V }),
            ef('v2MakeArrayVar', { var: '[x]' }),
            ef('v2SetVar', { operator: '=', var: 'after', value: '1', valueType: V }),
        ])],
    },
    {
        name: 'dict variables',
        triggers: [trig([
            ef('v2MakeDictVar', { var: 'd' }),
            ef('v2SetDictVar', { var: 'd', varType: R, key: 'k1', keyType: V, value: 'v1', valueType: V }),
            ef('v2SetDictVar', { var: 'd', varType: R, key: 'k2', keyType: V, value: 'gold', valueType: R }),
            ef('v2SetDictVar', { var: '{"a":1}', varType: V, key: 'x', keyType: V, value: 'y', valueType: V }),
            ef('v2GetDictVar', { var: 'd', varType: R, key: 'k2', keyType: V, outputVar: 'g2' }),
            ef('v2GetDictVar', { var: 'd', varType: R, key: 'nope', keyType: V, outputVar: 'gNone' }),
            ef('v2GetDictVar', { var: '{"lit":"L"}', varType: V, key: 'lit', keyType: V, outputVar: 'gLit' }),
            ef('v2HasDictKey', { var: 'd', varType: R, key: 'k1', keyType: V, outputVar: 'has1' }),
            ef('v2HasDictKey', { var: 'd', varType: R, key: 'toString', keyType: V, outputVar: 'hasProto' }),
            ef('v2GetDictSize', { var: 'd', varType: R, outputVar: 'size' }),
            ef('v2GetDictKeys', { var: 'd', varType: R, outputVar: 'keys' }),
            ef('v2GetDictValues', { var: 'd', varType: R, outputVar: 'values' }),
            ef('v2DeleteDictKey', { var: 'd', varType: R, key: 'k1', keyType: V }),
            ef('v2DeleteDictKey', { var: 'd', varType: V, key: 'k2', keyType: V }),
            ef('v2SetVar', { operator: '=', var: 'afterDelete', value: 'd', valueType: R }),
            ef('v2ClearDict', { var: 'd' }),
        ])],
    },
    {
        name: 'dict effects on a variable that is not JSON',
        char: { defaultVariables: 'bad=notjson' },
        triggers: [trig([
            ef('v2SetDictVar', { var: 'bad', varType: R, key: 'k', keyType: V, value: 'v', valueType: V }),
            ef('v2GetDictVar', { var: 'zz', varType: R, key: 'k', keyType: V, outputVar: 'g' }),
            ef('v2HasDictKey', { var: 'zz', varType: R, key: 'k', keyType: V, outputVar: 'h' }),
            ef('v2GetDictSize', { var: 'zz', varType: R, outputVar: 's' }),
            ef('v2GetDictKeys', { var: 'zz', varType: R, outputVar: 'k' }),
            ef('v2GetDictValues', { var: 'zz', varType: R, outputVar: 'v' }),
            ef('v2DeleteDictKey', { var: 'zz2', varType: R, key: 'k', keyType: V }),
        ])],
    },
    {
        name: 'v2MakeDictVar / v2ClearDict with a {braced} name end the run (returns undefined)',
        triggers: [
            trig([ef('v2SetVar', { operator: '=', var: 'before', value: '1', valueType: V }), ef('v2ClearDict', { var: '{x}' })]),
            trig([ef('v2SetVar', { operator: '=', var: 'never', value: '1', valueType: V })]),
        ],
    },
    {
        name: 'v2MakeDictVar with a {braced} name ends the run',
        triggers: [trig([ef('v2MakeDictVar', { var: '{x}' }), ef('v2SetVar', { operator: '=', var: 'never', value: '1', valueType: V })])],
    },
]

const chatCases: Case[] = [
    {
        name: 'v1 chat effects: cutchat, modifychat, impersonate, systemprompt (tokens)',
        triggers: [trig([
            ef('modifychat', { index: '0', value: 'edited by {{char}}' }),
            ef('modifychat', { index: '9', value: 'no such message' }),
            ef('impersonate', { role: 'user', value: 'user says' }),
            ef('impersonate', { role: 'char', value: 'char says' }),
            ef('impersonate', { role: 'system', value: 'ignored role' }),
            ef('cutchat', { start: '1', end: '5' }),
            ef('systemprompt', { location: 'start', value: 'S1' }),
            ef('systemprompt', { location: 'historyend', value: 'H1' }),
            ef('systemprompt', { location: 'promptend', value: 'P1' }),
            ef('systemprompt', { location: 'start', value: 'S2' }),
        ])],
    },
    {
        name: 'v2 chat effects: modify/cut/impersonate/system prompt from variables',
        char: { defaultVariables: 'idx=1\ntxt=from var\nstartAt=x' },
        triggers: [trig([
            ef('v2ModifyChat', { index: 'idx', indexType: R, value: 'txt', valueType: R }),
            ef('v2ModifyChat', { index: '3', indexType: V, value: 'literal', valueType: V }),
            ef('v2Impersonate', { role: 'user', value: 'txt', valueType: R }),
            ef('v2Impersonate', { role: 'char', value: 'v2 char', valueType: V }),
            ef('v2CutChat', { start: 'startAt', startType: R, end: '-1', endType: V }),
            ef('v2SystemPrompt', { location: 'promptend', value: 'txt', valueType: R }),
        ])],
    },
    {
        name: 'v2CutChat with NaN end keeps everything from start',
        triggers: [trig([ef('v2CutChat', { start: '2', startType: V, end: 'nope', endType: V })])],
    },
    {
        name: 'message readers',
        triggers: [trig([
            ef('v2GetLastMessage', { outputVar: 'last' }),
            ef('v2GetMessageAtIndex', { index: '0', indexType: V, outputVar: 'at0' }),
            ef('v2GetMessageAtIndex', { index: '99', indexType: V, outputVar: 'at99' }),
            ef('v2GetMessageCount', { outputVar: 'count' }),
            ef('v2GetLastUserMessage', { outputVar: 'lastUser' }),
            ef('v2GetLastCharMessage', { outputVar: 'lastChar' }),
            ef('v2GetFirstMessage', { outputVar: 'first' }),
        ])],
    },
    {
        name: 'message readers on an empty chat; first message from an alternate greeting',
        chatOverride: { id: 'chat-a1', fmIndex: 1, note: '', scriptstate: {}, message: [] },
        triggers: [trig([
            ef('v2GetLastMessage', { outputVar: 'last' }),
            ef('v2GetLastUserMessage', { outputVar: 'lastUser' }),
            ef('v2GetLastCharMessage', { outputVar: 'lastChar' }),
            ef('v2GetMessageCount', { outputVar: 'count' }),
            ef('v2GetFirstMessage', { outputVar: 'first' }),
        ])],
    },
    {
        name: 'author note get/set; GUI and chat reload pointers; wait 0',
        triggers: [trig([
            ef('v2GetAuthorNote', { outputVar: 'noteBefore' }),
            ef('v2SetAuthorNote', { value: 'new note {{char}}', valueType: V }),
            ef('v2GetAuthorNote', { outputVar: 'noteAfter' }),
            ef('v2UpdateGUI', {}),
            ef('v2UpdateChatAt', { index: 2 }),
            ef('v2UpdateChatAt', { index: 2 }),
            ef('v2Wait', { value: '0', valueType: V }),
        ])],
    },
    {
        name: 'writes go to the chat the trigger runs for, not the open chat',
        char: { chatPage: 1 },
        triggers: [trig([
            ef('v2SetVar', { operator: '=', var: 'mark', value: 'here', valueType: V }),
            ef('v2SetAuthorNote', { value: 'note for chat-a1', valueType: V }),
        ])],
    },
]

const characterCases: Case[] = [
    {
        name: 'new lorebook effects: create, read, modify with {{slot}}, always active, delete',
        triggers: [trig([
            ef('v2GetLorebookCountNew', { outputVar: 'n0' }),
            ef('v2CreateLorebook', { name: 'Town', nameType: V, key: 'town', keyType: V, content: 'A town near {{char}}.', contentType: V, insertOrder: 'x', insertOrderType: V }),
            ef('v2CreateLorebook', { name: 'Sea', nameType: V, key: 'sea', keyType: V, content: 'Salt.', contentType: V, insertOrder: '7', insertOrderType: V }),
            ef('v2GetAllLorebooks', { outputVar: 'all' }),
            ef('v2GetLorebookByName', { name: '^(castle|sea)$', nameType: V, outputVar: 'byName' }),
            ef('v2GetLorebookByIndex', { index: '2', indexType: V, outputVar: 'byIdx' }),
            ef('v2GetLorebookByIndex', { index: '-1', indexType: V, outputVar: 'byIdxBad' }),
            ef('v2ModifyLorebookByIndex', { index: '0', indexType: V, name: '{{slot}} (old)', nameType: V, key: '{{slot}},keep', keyType: V, content: 'New: {{slot}}', contentType: V, insertOrder: '{{slot}}', insertOrderType: V }),
            ef('v2ModifyLorebookByIndex', { index: '9', indexType: V, name: 'x', nameType: V, key: 'x', keyType: V, content: 'x', contentType: V, insertOrder: '1', insertOrderType: V }),
            ef('v2SetLorebookAlwaysActive', { index: '1', indexType: V, value: true }),
            ef('v2SetLorebookAlwaysActive', { index: '50', indexType: V, value: true }),
            ef('v2DeleteLorebookByIndex', { index: '3', indexType: V }),
            ef('v2DeleteLorebookByIndex', { index: 'x', indexType: V }),
            ef('v2GetLorebookCountNew', { outputVar: 'n1' }),
        ])],
    },
    {
        name: 'old lorebook effects (written for [key, content, active] arrays) on lorebook objects',
        triggers: [trig([
            ef('v2GetLorebookCount', { outputVar: 'count' }),
            ef('v2GetLorebook', { target: 'Castle', targetType: V, outputVar: 'byKey' }),
            ef('v2GetLorebookEntry', { index: '1', indexType: V, outputVar: 'entry1' }),
            ef('v2GetLorebookEntry', { index: 'x', indexType: V, outputVar: 'entryNaN' }),
            ef('v2GetLorebookIndexViaName', { name: 'Castle', nameType: V, outputVar: 'idx' }),
            ef('v2ModifyLorebook', { target: 'Castle', targetType: V, value: 'changed', valueType: V }),
            ef('v2SetLorebookActivation', { index: '0', indexType: V, value: true }),
        ])],
    },
    {
        name: 'old lorebook effects on [key, content, active] array entries',
        char: { globalLore: [['castle', 'A big castle.', false], ['forest', 'A dark forest.', true]] },
        triggers: [trig([
            ef('v2GetLorebook', { target: 'castle', targetType: V, outputVar: 'byKey' }),
            ef('v2GetLorebookEntry', { index: '1', indexType: V, outputVar: 'entry1' }),
            ef('v2GetLorebookIndexViaName', { name: 'forest', nameType: V, outputVar: 'idx' }),
            ef('v2ModifyLorebook', { target: 'castle', targetType: V, value: 'changed', valueType: V }),
            ef('v2SetLorebookActivation', { index: '1', indexType: V, value: false }),
        ])],
    },
    {
        name: 'character description, replace global note, persona description',
        triggers: [trig([
            ef('v2GetCharacterDesc', { outputVar: 'desc' }),
            ef('v2SetCharacterDesc', { value: 'New desc for {{char}}', valueType: V }),
            ef('v2GetCharacterDesc', { outputVar: 'desc2' }),
            ef('v2GetReplaceGlobalNote', { outputVar: 'rgn' }),
            ef('v2SetReplaceGlobalNote', { value: 'new rgn', valueType: V }),
            ef('v2GetPersonaDesc', { outputVar: 'persona' }),
            ef('v2SetPersonaDesc', { value: 'new persona', valueType: V }),
            ef('v2GetPersonaDesc', { outputVar: 'persona2' }),
        ])],
    },
    {
        name: 'character writes go to the owning character while another is selected',
        triggers: [trig([
            ef('v2SetCharacterDesc', { value: 'owner desc', valueType: V }),
            ef('v2CreateLorebook', { name: 'N', nameType: V, key: 'n', keyType: V, content: 'c', contentType: V, insertOrder: '1', insertOrderType: V }),
        ])],
        selected: 1,
    },
]

const externalCases: Case[] = [
    {
        name: 'command / v2Command reach processMultiCommand',
        triggers: [trig([
            ef('command', { value: '/echo {{char}}' }),
            ef('v2Command', { value: 'cmd', valueType: R }),
        ])],
        char: { defaultVariables: 'cmd=/send hi' },
    },
    {
        name: 'v1 showAlert without low-level access does nothing',
        triggers: [trig([ef('showAlert', { alertType: 'normal', value: 'x', inputVar: '' })])],
    },
    {
        name: 'v1 showAlert (all types) and v2 alerts with fake answers',
        char: { lowLevelAccess: true },
        alertInput: ['typed answer', 'second typed'],
        alertSelect: ['1', '2'],
        triggers: [trig([
            ef('showAlert', { alertType: 'normal', value: 'normal {{char}}', inputVar: '' }),
            ef('showAlert', { alertType: 'error', value: 'error!', inputVar: '' }),
            ef('showAlert', { alertType: 'input', value: 'type:', inputVar: 'in1' }),
            ef('showAlert', { alertType: 'select', value: 'a§b§c', inputVar: 'sel1' }),
            ef('v2ShowAlert', { value: 'v2 alert', valueType: V }),
            ef('v2GetAlertInput', { display: 'ask', displayType: V, outputVar: 'in2' }),
            ef('v2GetAlertSelect', { display: 'pick', displayType: V, value: 'x|y|z', valueType: V, outputVar: 'sel2' }),
        ])],
    },
    {
        name: 'v2GetAlertInput in display mode is skipped (not on the allow list)',
        mode: 'display',
        arg: { displayMode: true, displayData: 'd' },
        triggers: [trig([ef('v2GetAlertInput', { display: 'ask', displayType: V, outputVar: 'x' })], { type: 'display' })],
    },
    // displayMode with a mode other than display/request: the allow list does
    // not apply, and the alert effects end the run before asking anything.
    ...([
        ef('v2ShowAlert', { value: 'hi', valueType: V }),
        ef('v2GetAlertInput', { display: 'ask', displayType: V, outputVar: 'x' }),
        ef('v2GetAlertSelect', { display: 'pick', displayType: V, value: 'a|b', valueType: V, outputVar: 'x' }),
        ef('showAlert', { alertType: 'input', value: 'ask', inputVar: 'x' }),
    ].map((alert): Case => ({
        name: `displayMode outside display mode: ${alert.type} ends the run`,
        char: { lowLevelAccess: true },
        arg: { displayMode: true, displayData: 'd', tempVars: {} },
        triggers: [trig([ef('v2SetVar', { operator: '=', var: 'before', value: '1', valueType: V }), alert])],
    }))),
    {
        name: 'runLLM / v2RunLLM: gated, ChatML parsing, success, fail, streaming',
        char: { lowLevelAccess: true },
        requests: [
            { type: 'success', result: 'v1 reply' },
            { type: 'fail', result: 'boom' },
            { type: 'success', result: 'v2 reply' },
            { type: 'fail', result: 'boom2' },
            { type: 'streaming', result: ['str', 'eamed'] },
            { type: 'multiline', result: [['a', 'b']] },
        ],
        triggers: [trig([
            ef('runLLM', { value: 'plain prompt {{char}}', inputVar: 'r1' }),
            ef('runLLM', { value: '<|im_start|>system\nbe brief<|im_end|>\n<|im_start|>user\nhi<|im_end|>', inputVar: 'r2' }),
            ef('v2RunLLM', { value: 'v2 prompt', valueType: V, model: 'model', outputVar: 'r3' }),
            ef('v2RunLLM', { value: 'v2 prompt', valueType: V, model: 'submodel', outputVar: 'r4' }),
            ef('v2RunLLM', { value: 'stream me', valueType: V, model: 'model', streaming: true, outputVar: 'r5' }),
            ef('v2RunLLM', { value: 'multi', valueType: V, model: 'model', outputVar: 'r6' }),
        ])],
    },
    {
        name: 'runLLM / v2RunLLM / similarity / image without low-level access do nothing',
        triggers: [trig([
            ef('runLLM', { value: 'x', inputVar: 'r1' }),
            ef('v2RunLLM', { value: 'x', valueType: V, model: 'model', outputVar: 'r2' }),
            ef('checkSimilarity', { value: 'a§b', source: 'a', inputVar: 's1' }),
            ef('v2CheckSimilarity', { value: 'a§b', valueType: V, source: 'a', sourceType: V, outputVar: 's2' }),
            ef('runImgGen', { value: 'cat', negValue: 'dog', inputVar: 'i1' }),
            ef('v2ImgGen', { value: 'cat', valueType: V, negValue: 'dog', negValueType: V, outputVar: 'i2' }),
        ])],
    },
    {
        name: 'checkSimilarity / v2CheckSimilarity with a fake ranker',
        char: { lowLevelAccess: true },
        triggers: [trig([
            ef('checkSimilarity', { value: 'apple§banana§cherry', source: 'nan', inputVar: 's1' }),
            ef('v2CheckSimilarity', { value: 'red§blue§green', valueType: V, source: 'blue', sourceType: V, outputVar: 's2' }),
        ])],
    },
    {
        name: 'runImgGen / v2ImgGen with a fake generator, success and failure',
        char: { lowLevelAccess: true },
        images: ['data:image/png;base64,ONE', false, 'data:image/png;base64,TWO', false],
        triggers: [trig([
            ef('runImgGen', { value: 'a cat {{char}}', negValue: 'blurry', inputVar: 'i1' }),
            ef('runImgGen', { value: 'fails', negValue: '', inputVar: 'i2' }),
            ef('v2ImgGen', { value: 'a dog', valueType: V, negValue: 'neg', negValueType: R, outputVar: 'i3' }),
            ef('v2ImgGen', { value: 'fails', valueType: V, negValue: '', negValueType: V, outputVar: 'i4' }),
        ])],
    },
    {
        name: 'triggerlua runs first-effect Lua triggers in any mode (fake runScripted)',
        mode: 'input',
        triggers: [
            trig([{ type: 'triggerlua', code: 'stop' }], { type: 'output' }),
            { ...trig([{ type: 'triggerlua', code: 'plain' }], { type: 'output' }), lowLevelAccess: true },
        ],
    },
    {
        name: 'triggerlua in manual mode passes the manual name as the mode',
        mode: 'manual',
        arg: { manualName: 'luaBtn' },
        triggers: [trig([{ type: 'triggerlua', code: 'plain' }], { type: 'manual', comment: 'other' })],
    },
]

// ---- tests ----------------------------------------------------------------

describe('G10 runTrigger golden', () => {
    test('variables and trigger conditions', async () => {
        await expect(pretty(await runGroup(variableCases))).toMatchFileSnapshot(SNAP + 'variables.json')
    })
    test('control flow, modes, nested runs, module triggers', async () => {
        await expect(pretty(await runGroup(controlCases))).toMatchFileSnapshot(SNAP + 'control.json')
    })
    test('display and request modes', async () => {
        await expect(pretty(await runGroup(displayCases))).toMatchFileSnapshot(SNAP + 'display-request.json')
    })
    test('string, regex, math and search effects', async () => {
        await expect(pretty(await runGroup(stringCases))).toMatchFileSnapshot(SNAP + 'strings.json')
    })
    test('array and dict variables', async () => {
        await expect(pretty(await runGroup(collectionCases))).toMatchFileSnapshot(SNAP + 'collections.json')
    })
    test('chat effects', async () => {
        await expect(pretty(await runGroup(chatCases))).toMatchFileSnapshot(SNAP + 'chat.json')
    })
    test('lorebook, character and persona effects', async () => {
        await expect(pretty(await runGroup(characterCases))).toMatchFileSnapshot(SNAP + 'character.json')
    })
    test('effects that reach outside (fake request, alert, command, image, similarity, Lua)', async () => {
        await expect(pretty(await runGroup(externalCases))).toMatchFileSnapshot(SNAP + 'external.json')
    })

    // Runs last: every effect type the runTrigger switch handles appears in a case above.
    test('every effect type in the runTrigger switch is exercised', () => {
        // 0.9.0 R4: the switch became the effect-type -> handler table of
        // triggerEffects/index.ts (one `['type', handler],` line per old case label).
        const src = readFileSync(path.join(process.cwd(), 'src/ts/process/triggerEffects/index.ts'), 'utf-8')
        const handled = [...src.matchAll(/^ {8}\['([A-Za-z0-9]+)', \w+\],$/gm)].map((m) => m[1])
        expect(handled.length).toBe(116)
        expect(new Set(handled).size).toBe(116)
        const missing = handled.filter((t) => !usedTypes.has(t))
        expect(missing).toEqual([])
    })
})

test('request serialization is lazy and accounts for module hooks', async () => {
    const char = makeChar({ triggerscript: [trig([], { type: 'output' })] })
    h.db = makeDb(char)
    h.moduleTriggers = []
    const requestData = vi.fn(() => '[]')
    const run = () => runTrigger(char as any, 'request', { chat: char.chats[0] as any, displayMode: true, requestData })
    expect(await run()).toBeNull()
    expect(requestData).not.toHaveBeenCalled()
    h.moduleTriggers = [trig([], { type: 'request' })]
    try {
        expect(await run()).toMatchObject({ displayData: '[]' })
        expect(requestData).toHaveBeenCalledTimes(1)
    } finally {
        h.moduleTriggers = []
    }
})
