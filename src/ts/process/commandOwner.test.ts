// 0.8.5 third review, defect 1: commands typed in chat A (`/trigger x|/setvar
// key=y 1`) run in the screen's send step. The manual trigger hangs, the user
// presses Stop, and after the grace period the step is force-released
// (stopPreparing); chat B's send then takes the lock. When the trigger
// returned, `/trigger` wrote its result with setCurrentChat and `/setvar` wrote
// "the current chat": both resolved to B, so A's chat replaced B's. The step
// now passes its hold: the commands stop instead, and write A by id otherwise.
import { writable } from 'svelte/store'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const selectedCharID = writable(0)
const DBState = { db: { characters: [] as any[] } as any }
let triggerGate: Promise<void> | null = null

vi.mock('../stores.svelte', () => ({ DBState, selectedCharID }))
vi.mock('../util', () => ({ parseKeyValue: () => [] }))
vi.mock('../alert', () => ({ alertInput: vi.fn(), alertMd: vi.fn(), alertNormal: vi.fn(), alertSelect: vi.fn() }))
vi.mock('./tts', () => ({ sayTTS: vi.fn() }))
vi.mock('../parser/parser.svelte', () => ({ risuChatParser: (text: string) => text }))
vi.mock('./index.svelte', () => ({ sendChat: vi.fn(async () => true) }))
vi.mock('./lorebook.svelte', () => ({ loadLoreBookV3Prompt: vi.fn(async () => ({ actives: [] })) }))
vi.mock('./triggers', () => ({
    runTrigger: vi.fn(async (_char: any, _mode: string, arg: { chat: any }) => {
        if (triggerGate) await triggerGate
        return { chat: { ...arg.chat, message: [...arg.chat.message, { role: 'char', data: 'from trigger' }] } }
    }),
}))
// The "current" helpers as database.svelte has them (through generationPin),
// without its write guard: what the command code itself does is under test.
vi.mock('../storage/database.svelte', async () => {
    const pin = await import('./generationPin')
    return {
        getDatabase: () => DBState.db,
        setDatabase: vi.fn(),
        getCurrentCharacter: () => pin.activeCharacter(),
        getCurrentChat: () => pin.activeChat(),
        setCurrentChat: (chat: any) => {
            const char: any = pin.activeCharacter()
            char.chats[pin.activeChatIndexOf(char)] = chat
        },
    }
})

const pin = await import('./generationPin')
const gs = await import('./generationState')
const { processMultiCommand } = await import('./command')

const A = { ref: { chaId: 'A', chatId: 'a1' }, at: { charIndex: 0, chatIndex: 0 } }
const B = { ref: { chaId: 'B', chatId: 'b1' }, at: { charIndex: 1, chatIndex: 0 } }

function deferred<T = void>() {
    let resolve!: (v: T) => void
    const promise = new Promise<T>((r) => { resolve = r })
    return { promise, resolve }
}

beforeEach(() => {
    pin.resetGenerationPins()
    triggerGate = null
    selectedCharID.set(1)
    DBState.db = {
        characters: [
            { chaId: 'A', type: 'character', chatPage: 0, chats: [{ id: 'a1', message: [{ role: 'user', data: 'A0' }], scriptstate: {} }] },
            { chaId: 'B', type: 'character', chatPage: 0, chats: [{ id: 'b1', message: [{ role: 'user', data: 'B0' }], scriptstate: {} }] },
        ],
    }
})
afterEach(() => {
    vi.useRealTimers()
    gs.endAllGenerations()
    pin.resetGenerationPins()
})

describe('commands of the screen send step (owner)', () => {
    test('a hung /trigger force-released by Stop writes nothing into the chat holding the lock, and the rest of the commands do not run', async () => {
        vi.useFakeTimers()
        const gate = deferred<void>()
        triggerGate = gate.promise
        const prep = gs.beginPreparing('a1')!
        pin.tagLaneGeneration(A.ref, A.at, gs.preparingIdOf('a1', prep)!)
        let outcome: unknown = 'pending'
        const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            outcome = await processMultiCommand('/trigger x|/setvar key=v 1', hold).then(() => 'ran', (e) => e)
        }, null, prep.signal)
        await vi.advanceTimersByTimeAsync(0)
        gs.stopPreparing('a1')
        await vi.advanceTimersByTimeAsync(gs.STOP_GRACE_MS)
        const bChat = DBState.db.characters[1].chats[0]
        await pin.runPinned(B.ref, B.at, undefined, async () => {
            gate.resolve() // the trigger returns while B holds the lock
            await vi.advanceTimersByTimeAsync(0)
        })
        await runA
        expect(outcome).toBeInstanceOf(pin.LaneReleasedError)
        expect(DBState.db.characters[1].chats[0]).toBe(bChat)
        expect(bChat.message).toEqual([{ role: 'user', data: 'B0' }])
        expect(bChat.scriptstate).toEqual({})
        expect(DBState.db.characters[0].chats[0].scriptstate).toEqual({})
    })

    test('with its owner live, /trigger and /setvar write its own chat by id while another chat is current', async () => {
        const net = deferred<void>()
        let holdA: any
        const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            holdA = hold
            await pin.yieldLane(hold, () => net.promise)
        })
        await new Promise((r) => setTimeout(r, 0))
        await pin.runPinned(B.ref, B.at, undefined, async () => {
            // The chat list moved meanwhile: found by id.
            DBState.db.characters[0].chats.unshift({ id: 'a0', message: [], scriptstate: {} })
            await processMultiCommand('/trigger x|/setvar key=v 1', holdA)
        })
        net.resolve()
        await runA
        const a1 = DBState.db.characters[0].chats.find((c: any) => c.id === 'a1')
        expect(a1.message.map((m: any) => m.data)).toEqual(['A0', 'from trigger'])
        expect(a1.scriptstate).toEqual({ $v: '1' })
        expect(DBState.db.characters[0].chats[0]).toEqual({ id: 'a0', message: [], scriptstate: {} })
        expect(DBState.db.characters[1].chats[0].message).toEqual([{ role: 'user', data: 'B0' }])
        expect(DBState.db.characters[1].chats[0].scriptstate).toEqual({})
    })

    test('without an owner the commands use the current chat as before', async () => {
        await pin.runPinned(B.ref, B.at, undefined, async () => {
            await processMultiCommand('/setvar key=v 2')
        })
        expect(DBState.db.characters[1].chats[0].scriptstate).toEqual({ $v: '2' })
    })
})
