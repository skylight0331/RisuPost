// 0.8.5 second review A1: processScriptFull of a send (editprocess /
// editoutput) waits on an await (asset hydration, a plugin editprocess
// handler); Stop force-releases the send meanwhile and another chat's send
// takes the lock. When it resumed, its @@inject wrote "the current chat" (the
// other chat) at the same message index. The send now names itself (owner):
// it stops instead, and while it is live its writes go to its own chat.
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const selectedCharID = writable(0)
const DBState = { db: { characters: [] as any[] } as any }
let hydrateGate: Promise<void> | null = null
let variable = ''
const pluginV2 = { editprocess: new Set<(d: string) => any>(), editoutput: new Set(), editinput: new Set(), editdisplay: new Set() }

vi.mock('../stores.svelte', () => ({ DBState, selectedCharID, CharEmotion: writable({}) }))
vi.mock('../storage/database.svelte', () => ({
    getDatabase: () => DBState.db,
    getShownCharacter: () => DBState.db.characters[0],
    getShownChat: () => DBState.db.characters[0]?.chats?.[0],
}))
vi.mock('../globalApi.svelte', () => ({ downloadFile: vi.fn(), loadAssetManifestItems: vi.fn(async () => []) }))
vi.mock('../alert', () => ({ alertError: vi.fn(), notifySuccess: vi.fn() }))
vi.mock('src/lang', () => ({ language: {} }))
vi.mock('../util', () => ({ selectSingleFile: vi.fn() }))
vi.mock('../parser/parser.svelte', () => ({
    assetRegex: /{{(raw|path|img|image|video|audio|bgm|bg|emotion|asset|video-img|source)::(.+?)}}/gms,
    risuChatParser: vi.fn((text: string) => text.replace('{{value}}', variable)),
    tryRapidDisplay: vi.fn(),
    hasPotentialCbs: (text: string) => text.includes('{{'),
}))
vi.mock('../parser/assetListHydration', () => ({ hydrateAssetListsForCbs: vi.fn(async () => { if (hydrateGate) await hydrateGate }) }))
vi.mock('./modules', () => ({ getModuleAssets: () => [], getModuleRegexScripts: () => [], getModules: () => [] }))
vi.mock('./memory/hypamemory', () => ({ HypaProcesser: vi.fn() }))
vi.mock('./scriptings', () => ({ runLuaEditTrigger: vi.fn(async (_c: unknown, _m: unknown, d: unknown) => d) }))
vi.mock('../plugins/plugins.svelte', () => ({ pluginV2 }))
// scripts.ts reads pluginV2 from pluginRegistry (0.9.0 R5).
vi.mock('../plugins/pluginRegistry', async (importOriginal) => ({ ...(await importOriginal<typeof import('../plugins/pluginRegistry')>()), pluginV2 }))
vi.mock('./triggers', () => ({ runTrigger: vi.fn() }))

const pin = await import('./generationPin')
const gs = await import('./generationState')
const { processScriptFull, resetScriptCache } = await import('./scripts')

const A = { ref: { chaId: 'A', chatId: 'a1' }, at: { charIndex: 0, chatIndex: 0 } }
const B = { ref: { chaId: 'B', chatId: 'b1' }, at: { charIndex: 1, chatIndex: 0 } }
const injectScript = { comment: '', type: 'editprocess', in: 'secret', out: '@@inject', flag: 'g', ableFlag: false }

function deferred<T = void>() {
    let resolve!: (v: T) => void
    const promise = new Promise<T>((r) => { resolve = r })
    return { promise, resolve }
}
const wait = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms))

beforeEach(() => {
    pin.resetGenerationPins()
    gs.endAllGenerations()
    resetScriptCache()
    hydrateGate = null
    pluginV2.editprocess.clear()
    pluginV2.editdisplay.clear()
    DBState.db = {
        presetRegex: [],
        characters: [
            { chaId: 'A', type: 'character', chatPage: 0, customscript: [injectScript], chats: [{ id: 'a1', message: [{ role: 'user', data: 'A0' }] }] },
            { chaId: 'B', type: 'character', chatPage: 0, customscript: [], chats: [{ id: 'b1', message: [{ role: 'user', data: 'B0' }] }] },
        ],
    }
})
afterEach(() => {
    gs.endAllGenerations()
    pin.resetGenerationPins()
})

vi.mock('../storage/fileIO', () => ({ downloadFile: vi.fn() }))
vi.mock('../plugins/profiler.svelte', () => ({ recordPluginCall: vi.fn() }))
const { SandboxHost } = await import('../plugins/apiV3/factory')
const { SandboxLifetime, SandboxTerminatedError } = await import('../plugins/apiV3/sandboxLifetime')

test('an editdisplay cancelled during hydration does not run synchronous CBS or inject into the chat', async () => {
    const { hydrateAssetListsForCbs } = await import('../parser/assetListHydration')
    const { risuChatParser, tryRapidDisplay } = await import('../parser/parser.svelte')
    const ready = deferred(), resume = deferred()
    vi.mocked(hydrateAssetListsForCbs).mockImplementationOnce(async () => {
        ready.resolve()
        await resume.promise
    })
    vi.mocked(risuChatParser).mockClear()
    vi.mocked(tryRapidDisplay).mockClear()
    DBState.db.useRapidCbs = true
    DBState.db.rapidCbsVersion = 2
    const char = DBState.db.characters[0]
    char.customscript = [{ ...injectScript, type: 'editdisplay' }]
    const controller = new AbortController()
    const source = 'secret{{#each [1,2] as n}}' + 'x'.repeat(300) + '{{/each}}'
    const work = processScriptFull(char, source, 'editdisplay', 0, {}, undefined, controller.signal)
    await ready.promise
    controller.abort()
    resume.resolve()
    expect(await work).toEqual({ data: '', emoChanged: false })
    expect(risuChatParser).not.toHaveBeenCalled()
    expect(tryRapidDisplay).not.toHaveBeenCalled()
    expect(char.chats[0].message[0].data).toBe('A0')
})

describe('plugin reload while rendering a message', () => {
    function guest() {
        const host = new SandboxHost({})
        const posted = deferred()
        const postMessage = vi.fn(() => posted.resolve())
        ;(host as any).iframe = { contentWindow: { postMessage }, remove: vi.fn() }
        const [handler] = (host as any).deserializeArgs([{ __type: 'CALLBACK_REF', id: 'cb1' }])
        return { host, handler, posted, postMessage }
    }
    const render = () => processScriptFull(DBState.db.characters[0], 'body', 'editdisplay', 0)

    test('a callback retained after termination does not break display or get retried', async () => {
        const { host, handler, postMessage } = guest()
        pluginV2.editdisplay.add((data: string) => data + '-first')
        pluginV2.editdisplay.add(handler)
        pluginV2.editdisplay.add((data: string) => data + '-last')
        host.terminate()
        expect((await render()).data).toBe('body-first-last')
        expect(pluginV2.editdisplay.has(handler)).toBe(false)
        expect(postMessage).not.toHaveBeenCalled()
    })

    test('a host closed mid-call defers the new instance until the next render', async () => {
        if (typeof ImageBitmap === 'undefined') vi.stubGlobal('ImageBitmap', class {})
        const { host, handler, posted } = guest()
        const old = new SandboxLifetime()
        const next = new SandboxLifetime()
        pluginV2.editdisplay.add(handler)
        old.add(() => pluginV2.editdisplay.delete(handler))
        const current = render()
        await posted.promise
        for (const cleanup of old.close()) cleanup()
        const replacement = (data: string) => data + '!'
        pluginV2.editdisplay.add(replacement)
        next.add(() => pluginV2.editdisplay.delete(replacement))
        pluginV2.editdisplay.add(handler)
        old.add(() => pluginV2.editdisplay.delete(handler))
        expect(old.close()).toHaveLength(0)
        host.terminate()
        expect((await current).data).toBe('body')
        expect((await render()).data).toBe('body!')
        expect(pluginV2.editdisplay.size).toBe(1)
        vi.unstubAllGlobals()
    })

    test('an ordinary plugin exception with the same message is still reported', async () => {
        const ordinary = new Error('Sandbox terminated')
        pluginV2.editdisplay.add(() => { throw ordinary })
        await expect(render()).rejects.toBe(ordinary)
        expect(pluginV2.editdisplay.size).toBe(1)
    })

    test('a send cannot silently skip an interrupted edit hook', async () => {
        const { host, handler } = guest()
        pluginV2.editprocess.add(handler)
        host.terminate()
        await expect(processScriptFull(DBState.db.characters[0], 'body', 'editprocess', 0))
            .rejects.toBeInstanceOf(SandboxTerminatedError)
    })
})

describe('script cache across renders', () => {
    test('unchanged input still performs @@inject after a chat edit', async () => {
        const char = DBState.db.characters[0]
        await processScriptFull(char, 'A0 secret', 'editprocess', 0)
        char.chats[0].message[0].data = 'edited'
        await processScriptFull(char, 'A0 secret', 'editprocess', 0)
        expect(char.chats[0].message[0].data).toBe('A0 secret')
    })

    test('cache keys distinguish templates even when the old delimiter moves', async () => {
        const char = DBState.db.characters[0]
        const script = { ...injectScript, in: 'a', out: 'b|||c' }
        char.customscript = [script]
        const edit = async () => (await processScriptFull(char, 'a', 'editprocess', 0)).data
        expect(await edit()).toBe('b|||c')
        script.in = 'a|||b'
        script.out = 'c'
        expect(await edit()).toBe('cc')
        script.in = 'a'
        script.out = ''
        expect(await edit()).toBe('')
        expect(await edit()).toBe('')
    })

    test('CBS created inside a replacement is evaluated again on identical input', async () => {
        const char = DBState.db.characters[0]
        char.customscript = [{ ...injectScript, in: 'secret', out: '{{value}}' }]
        variable = 'one'
        expect((await processScriptFull(char, 'secret', 'editprocess', 0)).data).toBe('one')
        variable = 'two'
        expect((await processScriptFull(char, 'secret', 'editprocess', 0)).data).toBe('two')
    })
})

describe('processScriptFull for a send (owner)', () => {
    test.each(['asset hydration', 'plugin editprocess handler'] as const)(
        '@@inject of a send force-released during its %s never writes the chat holding the lock',
        async (where) => {
            const stuck = deferred<void>()
            if (where === 'asset hydration') hydrateGate = stuck.promise
            else pluginV2.editprocess.add(async (d: string) => { await stuck.promise; return d })
            gs.startGeneration('a1', 'gen-a')
            pin.tagLaneGeneration(A.ref, A.at, 'gen-a')
            let outcome: unknown = 'pending'
            const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
                const charA = DBState.db.characters[0]
                // sendChatPinned's editprocess loop, message 0, holding the lock.
                outcome = await processScriptFull(charA, 'A0 secret', 'editprocess', 0, {}, hold).then(() => 'wrote', (e) => e)
            })
            await wait()
            gs.stopGeneration('a1', { graceMs: 0 })
            await wait(5)
            const gateB = deferred<void>()
            const runB = pin.runPinned(B.ref, B.at, undefined, async () => {
                stuck.resolve() // A wakes while B holds the lock
                await wait(5)
                await gateB.promise
            })
            await wait(10)
            expect(outcome).toBeInstanceOf(pin.LaneReleasedError)
            gateB.resolve()
            await Promise.all([runA, runB])
            expect(DBState.db.characters[1].chats[0].message[0].data).toBe('B0')
            expect(DBState.db.characters[0].chats[0].message[0].data).toBe('A0')
        },
    )

    test('@@inject of a live send writes its own chat even while another chat is current', async () => {
        const net = deferred<void>()
        let holdA: any
        const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            holdA = hold
            await pin.yieldLane(hold, () => net.promise)
        })
        await wait()
        await pin.runPinned(B.ref, B.at, undefined, async () => {
            expect(pin.activeCharIndex()).toBe(1)
            const out = await processScriptFull(DBState.db.characters[0], 'A0 secret', 'editprocess', 0, {}, holdA)
            expect(out.data).toBe('A0 ')
        })
        net.resolve()
        await runA
        expect(DBState.db.characters[0].chats[0].message[0].data).toBe('A0 secret')
        expect(DBState.db.characters[1].chats[0].message[0].data).toBe('B0')
    })

    test('without an owner (the screen and other callers) it works on the current chat as before', async () => {
        await pin.runPinned(B.ref, B.at, undefined, async () => {
            const charA = DBState.db.characters[0]
            await processScriptFull(charA, 'B0 secret', 'editprocess', 0)
        })
        // "Current" was B: the unchanged path writes there (callers without a send).
        expect(DBState.db.characters[1].chats[0].message[0].data).toBe('B0 secret')
    })
})

test('reader display keeps regex text transformations without editing the shown chat or running hooks', async () => {
    const char = DBState.db.characters[0]
    const script = { ...injectScript, type: 'editdisplay' }
    char.emotionImages = [['test', 'asset']]
    char.customscript = [{ ...script, out: '@@emo test' }, script, { ...script, in: 'hello', out: 'welcome' }]
    const plugin = vi.fn((text: string) => text)
    pluginV2.editdisplay.add(plugin)
    const { runLuaEditTrigger } = await import('./scriptings')
    const { runTrigger } = await import('./triggers')
    vi.mocked(runLuaEditTrigger).mockClear()
    vi.mocked(runTrigger).mockClear()
    const read = await processScriptFull(char, 'secret hello', 'editdisplay', 0, {}, undefined, undefined, { readOnly: true })
    expect(read).toEqual({ data: ' welcome', emoChanged: false })
    expect(char.chats[0].message[0].data).toBe('A0')
    expect(plugin).not.toHaveBeenCalled()
    expect(runLuaEditTrigger).not.toHaveBeenCalled()
    expect(runTrigger).not.toHaveBeenCalled()
    const normal = await processScriptFull(char, 'secret hello', 'editdisplay', 0)
    expect(normal.emoChanged).toBe(true)
    expect(plugin).toHaveBeenCalledOnce()
    expect(char.chats[0].message[0].data).toBe('secret hello')
})
