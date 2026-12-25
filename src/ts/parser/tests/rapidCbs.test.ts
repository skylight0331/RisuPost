import { readFileSync } from 'node:fs'
import path from 'node:path'
import { writable } from 'svelte/store'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => {
    process.env.TZ = 'UTC'
    return { db: { characters: [] } as any }
})

vi.mock('../../storage/database.svelte', async () => {
    const pin = await import('../../process/generationPin')
    return {
        appVer: '1.4.1-test',
        getDatabase: () => h.db,
        setDatabase: (v: any) => { h.db = v },
        getCurrentCharacter: () => pin.activeCharacter(),
        getCurrentChat: () => pin.activeChat(),
    }
})
vi.mock('../../stores.svelte', () => ({
    DBState: { get db() { return h.db } },
    selectedCharID: writable(0),
    selIdState: { selId: 0 },
    ReloadGUIPointer: writable(0),
    CurrentTriggerIdStore: writable('trig-42'),
    CharEmotion: writable({}),
}))
vi.mock('../../globalApi.svelte', () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: (p: string) => Promise.resolve(`/assets/${p}`),
    prefetchAssetManifests: () => {},
    resolvePrioritizedAssetManifestNames: () => [],
    loadAssetManifestItems: async () => [],
}))
vi.mock('src/lang', () => ({ language: new Proxy({}, { get: (_t, k) => String(k) }) }))
vi.mock('../../../lang', () => ({ language: new Proxy({}, { get: (_t, k) => String(k) }) }))
vi.mock('../../process/scripts', () => ({ processScriptFull: async (_c: any, s: string) => ({ data: s, emojione: false }) }))
vi.mock('../../process/files/inlays', () => ({ getInlayInfosBatch: async () => new Map() }))
vi.mock('../../process/modules', () => ({
    getModules: () => h.db.modules ?? [],
    getModuleAssets: () => [],
    getModuleLorebooks: () => [
        { key: 'mod', comment: 'Mod', content: 'Module lore.', mode: 'normal', insertorder: 50, alwaysActive: false, secondkey: '', selective: false },
    ],
    getModuleRegexScripts: () => [],
    getModuleTriggers: () => [],
}))

const { hasPotentialCbs, risuChatParser } = await import('../parser.svelte')
const { ensureRapidCbsReady, isRapidCbsReady, syncRapidCbsState } = await import('../rapidCbs')
const pin = await import('../../process/generationPin')

const NOW = Date.UTC(2026, 0, 2, 3, 4, 5)
const wasmBytes = readFileSync(path.join(process.cwd(), 'node_modules/@panpka/rapidcbs/dist/rcbs.wasm'))

function makeDb(useRapidCbs = false) {
    const charA = {
        type: 'character',
        chaId: 'char-a',
        name: 'Alice',
        nickname: '',
        desc: 'Alice is a {{user}}-friendly knight.',
        personality: 'brave',
        scenario: 'a castle',
        exampleMessage: '<START>\n{{char}}: hello',
        firstMessage: 'Greetings.',
        alternateGreetings: ['Alt hi.'],
        systemPrompt: 'char main prompt',
        postHistoryInstructions: 'char jb',
        replaceGlobalNote: '',
        defaultVariables: 'hp=10',
        chatPage: 0,
        prebuiltAssetCommand: true,
        prebuiltAssetExclude: ['asset-secret.png'],
        emotionImages: [['happy', 'emo-happy.png'], ['sad', 'emo-sad.png']],
        additionalAssets: [
            ['map', 'asset-map.png', 'png'],
            ['secret', 'asset-secret.png', 'png'],
            ['theme', 'asset-theme.mp3', 'mp3'],
        ],
        globalLore: [
            { key: 'castle', comment: 'Castle', content: 'A big castle.', mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false },
        ],
        chats: [{
            id: 'chat-a',
            name: 'Chat A',
            fmIndex: -1,
            note: 'the author note',
            localLore: [
                { key: 'chatlore', comment: 'Local', content: 'Chat lore.', mode: 'normal', insertorder: 10, alwaysActive: false, secondkey: '', selective: false },
            ],
            scriptstate: { $gold: '5', $list: '["a","b","c"]', $dict: '{"k":"v"}' },
            message: [
                { role: 'char', data: 'Hi there.', time: NOW - 3_600_000 },
                { role: 'user', data: 'Hello Alice', time: NOW - 600_000 },
                { role: 'char', data: 'How can I help?', time: NOW - 120_000 },
                { role: 'user', data: 'Tell me a story', time: NOW - 60_000 },
            ],
        }],
    }
    const charB = {
        ...structuredClone(charA),
        chaId: 'char-b',
        name: 'Bella',
        chats: [{
            id: 'chat-b',
            name: 'Chat B',
            fmIndex: -1,
            note: 'bella note',
            localLore: [],
            scriptstate: { $gold: '99' },
            message: [{ role: 'user', data: 'Hey Bella', time: NOW - 10_000 }],
        }],
    }
    return {
        useRapidCbs,
        language: 'ko',
        characters: [charA, charB],
        username: 'Bob',
        personaPrompt: 'Bob is a traveller.',
        selectedPersona: 0,
        personas: [{ name: 'Bob', personaPrompt: 'Bob is a traveller.', icon: '' }],
        mainPrompt: 'global main prompt',
        jailbreak: 'global jailbreak',
        jailbreakToggle: true,
        globalNote: 'global note',
        maxContext: 8000,
        aiModel: 'gpt4o',
        subModel: 'gpt4o-mini',
        templateDefaultVariables: 'tmpl=1',
        globalChatVariables: { gv: 'global value' },
        modules: [{ id: 'm1', name: 'Mod One', namespace: 'modone', assets: [['sword', 'sword.png', 'png']] }],
        enabledModules: ['m1'],
        characterOrder: [],
        promptTemplate: undefined,
    }
}

beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    for (const m of ['toLocaleTimeString', 'toLocaleDateString', 'toLocaleString'] as const) {
        const orig = Date.prototype[m]
        vi.spyOn(Date.prototype, m).mockImplementation(function (this: Date, loc?: any, opt?: any) {
            return orig.call(this, loc ?? 'en-US', opt)
        })
    }
})

afterAll(async () => {
    await syncRapidCbsState(false)
    vi.useRealTimers()
    vi.restoreAllMocks()
})

beforeEach(() => {
    pin.resetGenerationPins()
})

describe('RapidCBS opt-in engine & #each optimization', () => {
    test('opt-in starts unloaded and falls back cleanly to built-in parser when disabled', async () => {
        await syncRapidCbsState(false)
        expect(isRapidCbsReady()).toBe(false)
        h.db = makeDb(false)
        expect(risuChatParser('Hello {{user}} & {{char}}!', { chara: h.db.characters[0] })).toBe('Hello Bob & Alice!')
        expect(isRapidCbsReady()).toBe(false)
    })

    test('built-in #each optimization handles nested loops accurately and quickly', async () => {
        await syncRapidCbsState(false)
        h.db = makeDb(false)
        const rows = JSON.stringify(Array.from({ length: 40 }, (_, i) => i))
        const cols = JSON.stringify(Array.from({ length: 40 }, (_, j) => j))
        const tpl = `{{#each::keep ${rows} as r}}{{#each::keep ${cols} as c}}x{{/each}}{{/each}}`
        const out = risuChatParser(tpl, { chara: h.db.characters[0] })
        expect(out.length).toBe(1600)
        expect(out).toBe('x'.repeat(1600))
    })

    test('matches built-in JS parser across CBS macros and variable mutations when enabled', async () => {
        expect(await ensureRapidCbsReady(wasmBytes)).toBe(true)
        expect(isRapidCbsReady()).toBe(true)

        const cases: { expr: string; opts?: Record<string, unknown> }[] = [
            { expr: 'Hello <user> & <char> / {{bot}}!' },
            { expr: '{{personality}}|{{description}}|{{scenario}}|{{persona}}|{{mainprompt}}|{{jb}}|{{globalnote}}|{{authornote}}' },
            { expr: '{{trigger_id}}|{{maxcontext}}|{{jbtoggled}}|{{model}}|{{axmodel}}|{{prefillsupported}}' },
            { expr: '{{metadata::version}}|{{metadata::language}}|{{metadata::maxcontext}}|{{metadata::imateapot}}|{{metadata::unknownkey}}' },
            { expr: '{{previouscharchat}}|{{previoususerchat}}|{{lastmessage}}|{{lastmessageid}}|{{chatindex}}|{{firstmsgindex}}' },
            { expr: '{{previouscharchat}}|{{previoususerchat}}|{{chatindex}}|{{role}}|{{isfirstmsg}}', opts: { chatID: 2 } },
            { expr: '{{history}}|{{history::role}}|{{userhistory}}|{{charhistory}}' },
            { expr: '{{messagetime}}|{{messagedate}}|{{messageidleduration}}|{{idleduration}}|{{messageunixtimearray}}', opts: { chatID: 2 } },
            { expr: '{{getvar::gold}}|{{getvar::hp}}|{{getvar::tmpl}}|{{getvar::missing}}|{{getglobalvar::gv}}|{{getglobalvar::missing}}' },
            { expr: '{{setvar::gold::42}}{{addvar::gold::8}}{{setdefaultvar::gold::99}}{{setdefaultvar::fresh::7}}{{getvar::gold}}|{{getvar::fresh}}', opts: { runVar: true } },
            { expr: '{{setvar::gold::999}}kept', opts: { rmVar: true } },
            { expr: '{{#when::{{equal::{{getvar::gold}}::5}}}}yes{{:else}}no{{/when}}' },
            { expr: '{{#each [1,2,3] as n}}[{{slot::n}}]{{/each}}' },
            { expr: '{{#func add}}{{calc::{{arg::1}}+{{arg::2}}}}{{/func}}{{call::add::19::23}}' },
            { expr: '{{emotionlist}}|{{assetlist}}|{{chardisplayasset}}|{{moduleenabled::modone}}|{{moduleenabled::nope}}|{{moduleassetlist::modone}}|{{lorebook}}' },
            { expr: '{{risu}}|{{risu::60}}|{{button::Go::cmd}}|{{comment::hi}}', opts: { visualize: true } },
            { expr: '{{char}}|{{user}}', opts: { consistantChar: true } },
        ]

        for (const { expr, opts = {} } of cases) {
            h.db = makeDb(false)
            const jsOut = risuChatParser(expr, { chara: h.db.characters[0], ...opts })
            const jsState = JSON.stringify(h.db.characters[0].chats[0].scriptstate)

            h.db = makeDb(true)
            const rapidOut = risuChatParser(expr, { chara: h.db.characters[0], ...opts })
            const rapidState = JSON.stringify(h.db.characters[0].chats[0].scriptstate)

            expect(rapidOut, `output mismatch for: ${expr}`).toBe(jsOut)
            expect(rapidState, `scriptstate mismatch for: ${expr}`).toBe(jsState)
        }
    })

    test('honors generationPin character scoping and arg.var declarations cleanly', async () => {
        expect(await ensureRapidCbsReady(wasmBytes)).toBe(true)
        h.db = makeDb(true)

        // Pin generation on char-a: rendering char-a sees pinned toggles, while
        // rendering char-b scopes to char-b's own name/vars and ignores char-a's pin.
        const token = pin.pinGenerationTarget({ chaId: 'char-a', chatId: 'chat-a' }, { charIndex: 0, chatIndex: 0 }, { toggle_t: 'pinned-on' })
        try {
            const pinnedOut = risuChatParser('{{char}}|{{getvar::gold}}|{{getglobalvar::toggle_t}}', { chara: h.db.characters[0] })
            expect(pinnedOut).toBe('Alice|5|pinned-on')
            const scopedOut = risuChatParser('{{char}}|{{getvar::gold}}|{{getglobalvar::toggle_t}}', { chara: h.db.characters[1] })
            expect(scopedOut).toBe('Bella|99|null')
        } finally {
            pin.releaseGenerationPin(token)
        }

        // Caller passing `var` expects `{{declare::...}}` mutation via built-in parser.
        const declVars: Record<string, string> = {}
        expect(risuChatParser('{{declare::flag}}ok', { chara: h.db.characters[0], var: declVars })).toBe('ok')
        expect(declVars['__declared_flag__']).toBe('1')
    })

    test('does not mangle minified CSS {#id selectors under RapidCBS and caches defaultVariables accurately', async () => {
        expect(await ensureRapidCbsReady(wasmBytes)).toBe(true)
        h.db = makeDb(true)

        const minifiedCss = '<style>@media(max-width:600px){#panel{color:red}}.card{#title{font-weight:bold}}</style>'
        expect(hasPotentialCbs(minifiedCss)).toBe(false)
        expect(risuChatParser(minifiedCss, { chara: h.db.characters[0] })).toBe(minifiedCss)

        // Legacy {#...#} block still triggers CBS when paired with #}
        expect(hasPotentialCbs('{#if 1}ok#}')).toBe(true)

        // Default variable cache stays accurate when defaultVariables string changes
        expect(risuChatParser('{{getvar::hp}}', { chara: h.db.characters[0] })).toBe('10')
        h.db.characters[0].defaultVariables = 'hp=99\nmp=50'
        expect(risuChatParser('{{getvar::hp}}|{{getvar::mp}}', { chara: h.db.characters[0] })).toBe('99|50')
    })

    test('unloads WASM cleanly when toggled off', async () => {
        expect(await ensureRapidCbsReady(wasmBytes)).toBe(true)
        expect(isRapidCbsReady()).toBe(true)
        await syncRapidCbsState(false)
        expect(isRapidCbsReady()).toBe(false)
    })
})
