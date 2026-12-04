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
    risuChatParser: (text: string) => text,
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
