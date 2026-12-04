// 0.9.0 R3: a send finds where it writes from its own pin
// (generationPin.pinnedTargetOf, used by send/writers.ts sendStartTarget)
// instead of "the current chat". While the send holds the send lock, that must
// give exactly what activeCharIndex()/activeChatIndexOf() gave before.
import { writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const selectedCharID = writable(0)
const DBState = { db: { characters: [] as any[], globalChatVariables: {} as Record<string, string> } }

vi.mock('../../stores.svelte', () => ({ DBState, selectedCharID }))
vi.mock('../../util', () => ({ parseKeyValue: () => [] }))

const pin = await import('../generationPin')

const chat = (id: string | undefined) => ({ id, message: [] }) as any
const char = (chaId: string | undefined, chats: any[], chatPage = 0) => ({ chaId, chats, chatPage }) as any

function current() {
    const charIndex = pin.activeCharIndex()
    return { charIndex, chatIndex: pin.activeChatIndexOf(DBState.db.characters[charIndex]) }
}

beforeEach(() => {
    pin.resetGenerationPins()
    selectedCharID.set(0)
    DBState.db.characters = [
        char('A', [chat('a1'), chat('a2')]),
        char('B', [chat('b1'), chat('b2'), chat('b3')], 0),
    ]
})

describe('pinnedTargetOf = "the current chat" of the send holding the lock', () => {
    const cases: [string, number, number, () => void][] = [
        ['as pinned', 1, 1, () => {}],
        ['character moved', 1, 1, () => { DBState.db.characters.reverse() }],
        ['chat moved', 1, 1, () => { DBState.db.characters[1].chats.reverse() }],
        ['chat deleted', 1, 1, () => { DBState.db.characters[1].chats.splice(1, 1) }],
        ['character deleted', 1, 1, () => { DBState.db.characters.splice(1, 1) }],
        ['screen moved elsewhere', 1, 2, () => { selectedCharID.set(0); DBState.db.characters[1].chatPage = 0 }],
        ['legacy chat without id', 0, 1, () => { DBState.db.characters[0].chats[1].id = undefined }],
    ]
    for (const [name, charIndex, chatIndex, change] of cases) {
        test(name, async () => {
            if (name === 'legacy chat without id') change()
            const c = DBState.db.characters[charIndex]
            const ref = { chaId: c.chaId, chatId: c.chats[chatIndex].id }
            await pin.runPinned(ref, { charIndex, chatIndex }, undefined, async (hold) => {
                change()
                const before = current()
                expect(pin.pinnedTargetOf(hold)).toEqual(before)
                await Promise.resolve()
                expect(pin.pinnedTargetOf(hold)).toEqual(current())
            })
        })
    }

    test('null when another send holds the lock or inside a synchronous scope', async () => {
        let holdA: any
        let open!: () => void
        const gate = { promise: new Promise<void>((r) => { open = r }), resolve: () => open() }
        const a = pin.runPinned({ chaId: 'A', chatId: 'a2' }, { charIndex: 0, chatIndex: 1 }, undefined, async (hold) => {
            holdA = hold
            expect(pin.withCharacterScope(1, () => pin.pinnedTargetOf(hold))).toBeNull()
            await pin.yieldLane(hold, () => gate.promise)
        })
        await Promise.resolve()
        await new Promise((r) => setTimeout(r, 0))
        // A let the lock go while it waits: whoever holds it now, not A.
        await pin.runPinned({ chaId: 'B', chatId: 'b1' }, { charIndex: 1, chatIndex: 0 }, undefined, async (holdB) => {
            expect(pin.pinnedTargetOf(holdA)).toBeNull()
            expect(pin.pinnedTargetOf(holdB)).toEqual({ charIndex: 1, chatIndex: 0 })
        })
        gate.resolve()
        await a
    })
})
