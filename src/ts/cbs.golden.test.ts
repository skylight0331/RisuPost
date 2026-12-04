// G15 CBS golden (0.9.0 R0, for R4): pins the output of the CBS functions
// registerCBS registers, through the real parser (risuChatParser), before R4
// splits registerCBS into one file per category. Existing CBS tests
// (parser/tests/cbs) cover the block syntax (#if/#when/#each/#escape...), and
// G4/G5 a handful of functions; this file covers the rest of the functions
// whose output is deterministic once the clock, Math.random and the time zone
// are fixed. A changed snapshot needs a written reason (test/golden/README.md).
// Snapshot: test/golden/snapshots/G15/*.json.
//
// Each expression is parsed twice: plain ({ chara }) and with runVar (the
// pass that runs setvar & co.); the second is recorded only when it differs.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { writable } from 'svelte/store'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'

const h = vi.hoisted(() => {
    // dateTimeFormat & co. use local time; pin the zone so the snapshot does
    // not depend on the machine (Node reads TZ when it changes).
    process.env.TZ = 'UTC'
    return { db: { characters: [] } as any }
})

vi.mock('./storage/database.svelte', async () => {
    const pin = await import('./process/generationPin')
    return {
        appVer: '0.0.0-golden',
        getDatabase: () => h.db,
        setDatabase: (v: any) => { h.db = v },
        getCurrentCharacter: () => pin.activeCharacter(),
        getCurrentChat: () => pin.activeChat(),
    }
})
vi.mock('./stores.svelte', () => ({
    DBState: { get db() { return h.db } },
    selectedCharID: writable(0),
    selIdState: { selId: 0 },
    ReloadGUIPointer: writable(0),
    CurrentTriggerIdStore: writable('trigger-7'),
    CharEmotion: writable({}),
}))
vi.mock('./globalApi.svelte', () => ({
    aiWatermarkingLawApplies: () => false,
    getFileSrc: (p: string) => Promise.resolve(`/assets/${p}`),
    prefetchAssetManifests: () => {},
    resolvePrioritizedAssetManifestNames: () => [],
    loadAssetManifestItems: async () => [],
}))
vi.mock('./process/modules', () => ({
    getModules: () => h.db.modules ?? [],
    getModuleAssets: () => [],
    getModuleLorebooks: () => [],
    getModuleRegexScripts: () => [],
    getModuleTriggers: () => [],
}))

const { risuChatParser } = await import('./parser/parser.svelte')
const pin = await import('./process/generationPin')

const SNAP = '../../test/golden/snapshots/G15/'
const NOW = Date.UTC(2026, 0, 2, 3, 4, 5) // 2026-01-02T03:04:05Z, a Friday
const pretty = (v: unknown) => JSON.stringify(v, (_k, val) => val === undefined ? '<undefined>' : val, 2) + '\n'

function makeDb() {
    const char = {
        type: 'character',
        chaId: 'A',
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
        emotionImages: [['happy', 'emo-happy.png'], ['sad', 'emo-sad.png']],
        additionalAssets: [['map', 'asset-map.png', 'png'], ['theme', 'asset-theme.mp3', 'mp3']],
        globalLore: [
            { key: 'castle', comment: 'Castle', content: 'A big castle.', mode: 'normal', insertorder: 100, alwaysActive: false, secondkey: '', selective: false },
        ],
        chats: [{
            id: 'chat-1',
            name: 'Chat 1',
            fmIndex: -1,
            note: 'the author note',
            localLore: [],
            scriptstate: { $gold: '5', $list: '["a","b","c"]', $dict: '{"k":"v"}' },
            message: [
                { role: 'char', data: 'Hi there.', time: NOW - 3_600_000 },
                { role: 'user', data: 'Hello Alice', time: NOW - 600_000 },
                { role: 'char', data: 'How can I help?', time: NOW - 120_000 },
                { role: 'user', data: 'Tell me a story', time: NOW - 60_000 },
            ],
        }],
    }
    return {
        characters: [char],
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
        modules: [{ id: 'm1', name: 'Mod One', namespace: 'modone' }],
        enabledModules: ['m1'],
        characterOrder: [],
        promptTemplate: undefined,
    }
}

// Expressions grouped by the category R4 would split them into; { e, o }
// adds parser options (chatID, role...).
type Entry = string | { e: string, o: Record<string, unknown> }
const groups: Record<string, Entry[]> = {
    'character-and-prompt': [
        '{{char}} / {{bot}}', '{{user}}', '{{trigger_id}}', '{{personality}}', '{{description}}', '{{scenario}}',
        '{{exampledialogue}}', '{{persona}}', '{{mainprompt}}', '{{lorebook}}', '{{jb}}', '{{globalnote}}',
        '{{authornote}}', '{{maxcontext}}', '{{jbtoggled}}', '{{model}}', '{{axmodel}}', '{{prefillsupported}}',
        '{{emotionlist}}', '{{metadata::version}}', '{{metadata::language}}', '{{metadata::risutype}}', '{{metadata::modelname}}',
        '{{metadata::maxcontext}}', '{{metadata::unknownkey}}',
    ],
    'chat-and-history': [
        '{{previouscharchat}}', '{{previoususerchat}}', '{{userhistory}}', '{{charhistory}}', '{{chatindex}}', '{{firstmsgindex}}',
        '{{lastmessage}}', '{{lastmessageid}}', '{{role}}', '{{isfirstmsg}}', '{{history}}', '{{history::role}}',
        '{{previouschatlog::1}}', '{{previouschatlog::99}}',
        // as when parsing message 2 of the chat (chatID), and as a user message
        { e: '{{previouscharchat}}|{{previoususerchat}}|{{chatindex}}|{{isfirstmsg}}|{{lastmessageid}}', o: { chatID: 2 } },
        { e: '{{previouscharchat}}|{{previoususerchat}}|{{chatindex}}|{{isfirstmsg}}', o: { chatID: 3 } },
        { e: '{{chatindex}}|{{isfirstmsg}}', o: { chatID: 0 } },
        { e: '{{role}}', o: { role: 'user' } },
        { e: '{{role}}', o: { chatID: 1 } },
        { e: '{{char}}|{{user}}', o: { consistantChar: true } },
    ],
    'time': [
        '{{messagetime}}', '{{messagedate}}', '{{messageunixtimearray}}', '{{unixtime}}', '{{time}}', '{{isotime}}', '{{isodate}}',
        '{{messageidleduration}}', '{{idleduration}}', '{{date}}', '{{date::YYYY-MM-DD HH:mm:ss}}', '{{date::YYYY/MM/DD::1640995200000}}',
        '{{datetimeformat::DD.MM.YY}}', '{{time::HH:mm}}',
        { e: '{{messagetime}}|{{messagedate}}|{{messageidleduration}}', o: { chatID: 2 } },
        { e: '{{messagetime}}|{{messagedate}}|{{messageidleduration}}', o: { chatID: 0 } },
        { e: '{{messageidleduration}}', o: { chatID: 3 } },
    ],
    'variables': [
        '{{getvar::gold}}', '{{getvar::hp}}', '{{getvar::tmpl}}', '{{getvar::missing}}', '{{setvar::gold::7}}{{getvar::gold}}',
        '{{addvar::gold::3}}{{getvar::gold}}', '{{setdefaultvar::gold::99}}{{setdefaultvar::fresh::1}}{{getvar::fresh}}',
        '{{getglobalvar::gv}}', '{{getglobalvar::none}}', '{{tempvar::t}}', '{{settempvar::t::x}}{{tempvar::t}}',
        '{{return::early}} never', '{{declare::name}}', '{{// a comment}}x', '{{comment::shown?}}',
    ],
    'logic-and-math': [
        '{{equal::a::a}}{{equal::a::b}}', '{{notequal::a::b}}', '{{greater::10::5}}{{greater::5::10}}', '{{less::5::10}}',
        '{{greaterequal::10::10}}', '{{lessequal::5::4}}', '{{and::1::1}}{{and::1::0}}', '{{or::1::0}}{{or::0::0}}', '{{not::1}}{{not::0}}',
        '{{all::1::1::1}}{{all::1::0}}', '{{any::0::1}}{{any::0::0}}', '{{min::5::2::8}}', '{{max::5::2::8}}', '{{sum::1::2::3}}',
        '{{average::2::4::6}}', '{{fixnum::3.14159::2}}', '{{round::3.5}}', '{{floor::3.9}}', '{{ceil::3.1}}', '{{abs::-5}}',
        '{{remaind::10::3}}', '{{pow::2::10}}', '{{tonumber::abc123.45def}}', '{{calc::(1+2)*3}}', '{{? 2*3+4}}',
        '{{fromhex::FF}}', '{{tohex::255}}', '{{iserror::Error: failed}}{{iserror::fine}}', '{{min::[3,1,2]}}', '{{sum::[1,2,3]}}',
    ],
    'strings': [
        '{{startswith::Hello World::Hello}}', '{{endswith::Hello World::World}}', '{{contains::Hello World::lo Wo}}',
        '{{replace::Hello World::o::0}}', '{{split::a,b,c::,}}', '{{join::["a","b"]::-}}', '{{spread::["a","b"]}}',
        '{{trim::  hi  }}', '{{length::Hello}}', '{{lower::Hello WORLD}}', '{{capitalize::hello world}}', '{{reverse::abc}}',
        '{{unicodeencode::A}}', '{{unicodeencode::AB::1}}', '{{unicodedecode::65}}', '{{u::41}}', '{{ue::41}}',
        '{{hash::hello}}', '{{xor::hello}}', '{{xordecrypt::{{xor::hello}}}}', '{{crypt::hello}}', '{{crypt::{{crypt::hello}}}}',
        '{{crypt::hello::1000}}', '{{hidden_key::secret}}', '{{hiddenkey::secret}}', '{{upper::Hello world}}', '{{__::x}}', '{{br}}', '{{cbr}}', '{{cbr::3}}', '{{blank}}', '{{displayescapedcolon}}',
        'abc {{bkspc}} d', 'hello world. what {{erase}} x', '{{position::pos1}}',
    ],
    'arrays-and-dicts': [
        '{{arraylength::["a","b"]}}', '{{arraylength::not array}}', '{{arrayelement::["a","b","c"]::1}}', '{{arrayelement::["a"]::5}}',
        '{{dictelement::{"k":"v"}::k}}', '{{objectassert::{"a":1}::b::2}}', '{{objectassert::{"a":1}::a::2}}',
        '{{element::{"a": {"b": ["x","y"]} }::a::b::1}}', '{{element::{"a":{"b":["x","y"]}}::a::b::1}}', '{{arrayshift::["a","b"]}}', '{{arraypop::["a","b"]}}',
        '{{arraypush::["a"]::b}}', '{{arraysplice::["a","b","c"]::1::1::X}}', '{{arrayassert::["a"]::3::z}}',
        '{{makearray::a::b::c}}', '{{makedict::name=John::age=25}}', '{{range::[5]}}', '{{range::[2,8,2]}}',
        '{{filter::["a","","b","a"]::nonempty}}', '{{filter::["a","","b","a"]::unique}}', '{{filter::["a","","b","a"]::all}}',
        '{{getvar::list}}', '{{arraylength::{{getvar::list}}}}', '{{dictelement::{{getvar::dict}}::k}}',
        '{{#each [1,2,3] as n}}<{{slot::n}}>{{/each}}',
    ],
    'random-and-dice': [
        '{{random}}', '{{random::a,b,c}}', '{{random::a::b::c}}', '{{pick::a,b,c}}', '{{pick::a::b::c}}', '{{randint::1::10}}',
        '{{dice::2d6}}', '{{roll::2d6}}', '{{roll::20}}', '{{rollp::2d6}}', '{{rollp::20}}',
    ],
    'display-and-assets': [
        '{{button::Click Me::trigger_command}}', '{{risu}}', '{{risu::60}}', '{{file::a.txt::aGVsbG8=}}', '{{ruby::漢字::かんじ}}',
        '{{codeblock::let x = 1}}', '{{codeblock::js::let x = 1}}', '{{tex::E=mc^2}}', '{{screenwidth}}', '{{screenheight}}',
        '{{asset::map}}', '{{emotion::happy}}', '{{audio::theme}}', '{{bg::map}}', '{{bgm::theme}}', '{{video::map}}',
        '{{video-img::map}}', '{{image::map}}', '{{img::map}}', '{{path::map}}', '{{raw::map}}', '{{source::user}}', '{{source::char}}',
        '{{inlay::abc}}', '{{inlayed::abc}}', '{{inlayeddata::abc}}', '{{moduleenabled::modone}}', '{{moduleenabled::nope}}',
        '{{chardisplayasset}}', '{{assetlist}}', '{{moduleassetlist::modone}}',
    ],
}

let randomSeq: number[] = []

function evaluate(entry: Entry) {
    const expr = typeof entry === 'string' ? entry : entry.e
    const extra = typeof entry === 'string' ? {} : entry.o
    h.db = makeDb()
    pin.resetGenerationPins()
    randomSeq = [0.1, 0.6, 0.9, 0.3, 0.75, 0.05, 0.5, 0.95]
    const char = h.db.characters[0]
    const run = (opts: Record<string, unknown>) => {
        try {
            return risuChatParser(expr, { chara: char, ...extra, ...opts })
        } catch (e: any) {
            return `<threw ${e?.name}: ${e?.message}>`
        }
    }
    const plain = run({})
    const state0 = JSON.stringify(char.chats[0].scriptstate)
    h.db = makeDb()
    randomSeq = [0.1, 0.6, 0.9, 0.3, 0.75, 0.05, 0.5, 0.95]
    const char2 = h.db.characters[0]
    const ran = (() => {
        try { return risuChatParser(expr, { chara: char2, ...extra, runVar: true }) } catch (e: any) { return `<threw ${e?.name}: ${e?.message}>` }
    })()
    const state1 = JSON.stringify(char2.chats[0].scriptstate)
    const out: Record<string, unknown> = typeof entry === 'string' ? { in: expr, out: plain } : { in: expr, options: extra, out: plain }
    if (ran !== plain) out.runVar = ran
    const initial = JSON.stringify(makeDb().characters[0].chats[0].scriptstate)
    if (state0 !== initial) out.scriptstateAfterPlain = JSON.parse(state0)
    if (state1 !== initial) out.scriptstateAfterRunVar = JSON.parse(state1)
    return out
}

beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    vi.spyOn(Math, 'random').mockImplementation(() => randomSeq.length ? randomSeq.shift()! : 0.5)
    // messagetime/messagedate format with the machine's default locale
    // (toLocaleTimeString() without arguments); pin it to en-US here.
    for (const m of ['toLocaleTimeString', 'toLocaleDateString', 'toLocaleString'] as const) {
        const orig = Date.prototype[m]
        vi.spyOn(Date.prototype, m).mockImplementation(function (this: Date, loc?: any, opt?: any) {
            return orig.call(this, loc ?? 'en-US', opt)
        })
    }
})
afterAll(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe('G15 CBS function golden', () => {
    for (const [group, exprs] of Object.entries(groups)) {
        test(group, async () => {
            await expect(pretty(exprs.map(evaluate))).toMatchFileSnapshot(SNAP + group + '.json')
        })
    }

    // Which registered functions this file and the older CBS tests leave
    // uncovered (by name or alias). Pinned so a newly registered function, or
    // one dropped from the cases, shows up here.
    test('coverage of registered CBS functions', async () => {
        // 0.9.0 R4: registerCBS calls one register function per file under
        // src/ts/cbsFunctions/; read cbs.ts plus those files in call order.
        const cbsSrc = readFileSync(path.join(process.cwd(), 'src/ts/cbs.ts'), 'utf-8')
        const fileOf = new Map([...cbsSrc.matchAll(/^import \{ (\w+) \} from '\.\/(cbsFunctions\/\w+)';$/gm)].map((m) => [m[1], m[2]]))
        const body = cbsSrc.slice(cbsSrc.indexOf('export function registerCBS('))
        const calls = [...body.matchAll(/^ {4}(register\w+CBS)\(arg\);$/gm)].map((m) => m[1])
        expect(calls.length).toBeGreaterThan(0)
        expect(calls.every((c) => fileOf.has(c))).toBe(true)
        const src = [cbsSrc, ...calls.map((c) => readFileSync(path.join(process.cwd(), `src/ts/${fileOf.get(c)}.ts`), 'utf-8'))].join('\n')
        const fns: { name: string, alias: string[] }[] = []
        for (const block of src.split(/registerFunction\(\{/).slice(1)) {
            const n = /^\s*name:\s*["']([^"']+)["']/.exec(block)
            if (!n) continue
            const a = /alias:\s*\[([^\]]*)\]/.exec(block)
            fns.push({ name: n[1], alias: a ? [...a[1].matchAll(/["']([^"']+)["']/g)].map((x) => x[1]) : [] })
        }
        const testText = [
            Object.values(groups).flat().map((x) => typeof x === 'string' ? x : x.e).join('\n'),
            ...['conditionals', 'escapes', 'loop', 'strings'].map((f) => readFileSync(path.join(process.cwd(), `src/ts/parser/tests/cbs/${f}.test.ts`), 'utf-8')),
        ].join('\n').toLowerCase()
        const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        const used = (n: string) => new RegExp('\\{\\{\\s*' + esc(n.toLowerCase()) + '(\\s*(::|:|\\}\\}|\\s))').test(testText) ||
            new RegExp("cbs\\(\\s*['\"]" + esc(n.toLowerCase()) + "['\"]").test(testText)
        const uncovered = fns.filter((f) => ![f.name, ...f.alias].some(used)).map((f) => f.name)
        await expect(pretty({ registered: fns.length, uncovered })).toMatchFileSnapshot(SNAP + '_coverage.json')
    })
})
