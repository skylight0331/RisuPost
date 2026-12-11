// 0.9.4 model rotation: the rotated main model of a send is read only by that
// send's own code (while it holds the send lock, or in its withSendScope).
// While it waits on the network, or another send holds the lock, everything
// else (other chats' rendering, token counts of the editor, aux work outside
// the send) reads db.aiModel. An aux request of the send reads its own model.
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const selectedCharID = writable(0)
const DBState = { db: { characters: [] as any[], globalChatVariables: {} as Record<string, string> } }

vi.mock('../stores.svelte', () => ({ DBState, selectedCharID }))
vi.mock('../util', () => ({ parseKeyValue: () => [] }))

const pin = await import('./generationPin')

const A = { ref: { chaId: 'A', chatId: 'a1' }, at: { charIndex: 0, chatIndex: 0 } }
const B = { ref: { chaId: 'B', chatId: 'b1' }, at: { charIndex: 1, chatIndex: 0 } }

beforeEach(() => {
    pin.resetGenerationPins()
    DBState.db.characters = [
        { chaId: 'A', chatPage: 0, chats: [{ id: 'a1', message: [] }] },
        { chaId: 'B', chatPage: 0, chats: [{ id: 'b1', message: [] }] },
    ]
})

describe('pinnedMainModel scope', () => {
    test('the send holding the lock reads its model; nothing outside a send does', async () => {
        expect(pin.pinnedMainModel()).toBeUndefined()
        await pin.runPinned(A.ref, A.at, undefined, (hold) => {
            pin.setSendMainModel(hold, 'rot-1')
            expect(pin.pinnedMainModel()).toBe('rot-1')
            expect(pin.withSendScope(hold, () => pin.pinnedMainModel())).toBe('rot-1')
            // Another character's render scope (not the send's) reads the global one.
            expect(pin.withCharacterScope(1, () => pin.pinnedMainModel())).toBeUndefined()
        })
        expect(pin.pinnedMainModel()).toBeUndefined()
    })

    test('while the send waits on the network, other code reads db.aiModel', async () => {
        let seenDuringWait: string | undefined = 'unset'
        let release!: () => void
        const gate = new Promise<void>((r) => { release = r })
        const run = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            pin.setSendMainModel(hold, 'rot-1')
            await pin.yieldLane(hold, () => gate)
            // Back with the lock: its own model again.
            expect(pin.pinnedMainModel()).toBe('rot-1')
        })
        await new Promise((r) => setTimeout(r, 5))
        seenDuringWait = pin.pinnedMainModel()
        release()
        await run
        expect(seenDuringWait).toBeUndefined()
    })

    test('another (non-rotating) send holding the lock reads db.aiModel', async () => {
        let release!: () => void
        const gate = new Promise<void>((r) => { release = r })
        let seenByB: string | undefined = 'unset'
        const runA = pin.runPinned(A.ref, A.at, undefined, async (hold) => {
            pin.setSendMainModel(hold, 'rot-1')
            await pin.yieldLane(hold, () => gate)
        })
        await new Promise((r) => setTimeout(r, 5))
        await pin.runPinned(B.ref, B.at, undefined, () => { seenByB = pin.pinnedMainModel() })
        release()
        await runA
        expect(seenByB).toBeUndefined()
    })

    test('an aux request of the rotating send reads its own model, then the send model again', async () => {
        await pin.runPinned(A.ref, A.at, undefined, (hold) => {
            pin.setSendMainModel(hold, 'rot-1')
            const aux = pin.enterAuxRequest()!
            expect(aux).toBeDefined()
            // Before the request knows its model: not the rotated one.
            expect(pin.pinnedMainModel()).toBeUndefined()
            aux.setModel('sub-model')
            expect(pin.pinnedMainModel()).toBe('sub-model')
            aux.end()
            expect(pin.pinnedMainModel()).toBe('rot-1')
        })
    })

    test('no rotating send: enterAuxRequest does nothing', async () => {
        expect(pin.enterAuxRequest()).toBeUndefined()
        await pin.runPinned(A.ref, A.at, undefined, () => {
            expect(pin.enterAuxRequest()).toBeUndefined()
        })
    })
})
