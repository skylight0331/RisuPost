// 0.9.0 R3: send/writers.ts settleTarget — the writes kept after a force
// release (streaming flag reset, the HypaV3 summary already paid for, the
// error card) go to the send's own chat, but not once a NEW send of the same
// chat runs (it owns that chat now), and the error card's lookup never stops
// a generation (it did not before 0.9.0).
import { get, writable } from 'svelte/store'
import { beforeEach, describe, expect, test, vi } from 'vitest'

const selectedCharID = writable(0)
const DBState = { db: { characters: [] as any[], globalChatVariables: {} as Record<string, string> } }

vi.mock('../../stores.svelte', () => ({ DBState, selectedCharID }))
vi.mock('../../util', () => ({ parseKeyValue: () => [] }))

const gs = await import('../generationState')
const { attachChatWriters } = await import('./writers')

const GEN_KEY = 'chat:c1'
const aborted = () => get(gs.generationStates).get(GEN_KEY)?.abortController?.signal.aborted ?? null

function makeCtx(dead: boolean) {
    const ctx: any = {
        hold: { lane: { dead }, active: true },
        genKey: GEN_KEY,
        generationId: 'gen-old',
        sendTarget: { chaId: 'A', chatId: 'c1' },
        selectedChar: 0,
        selectedChat: 0,
    }
    attachChatWriters(ctx)
    return ctx
}

beforeEach(() => {
    gs.endAllGenerations()
    DBState.db.characters = [{ chaId: 'A', chats: [{ id: 'c1', message: [] }] }]
})

describe('settleTarget after a force release', () => {
    test('no newer send of the chat: writes its own chat (cleanup kept)', () => {
        const ctx = makeCtx(true)
        expect(ctx.superseded()).toBe(false)
        expect(ctx.settleTarget()?.chat).toBe(DBState.db.characters[0].chats[0])
    })

    test('the same send still registered: writes its own chat', () => {
        gs.startGeneration(GEN_KEY, 'gen-old')
        const ctx = makeCtx(true)
        expect(ctx.superseded()).toBe(false)
        expect(ctx.settleTarget()).not.toBeNull()
    })

    test('a newer send of the same chat runs: nothing to write to', () => {
        gs.startGeneration(GEN_KEY, 'gen-new')
        const ctx = makeCtx(true)
        expect(ctx.superseded()).toBe(true)
        expect(ctx.settleTarget()).toBeNull()
        expect(ctx.settleTarget({ noAbort: true })).toBeNull()
    })

    test('not released: a running send is never superseded', () => {
        gs.startGeneration(GEN_KEY, 'gen-new')
        const ctx = makeCtx(false)
        expect(ctx.superseded()).toBe(false)
        expect(ctx.settleTarget()).not.toBeNull()
    })
})

describe('settleTarget({ noAbort }) (the error card)', () => {
    test('chat gone: null, and the generation is not stopped', () => {
        gs.registerAbort(GEN_KEY, new AbortController())
        gs.startGeneration(GEN_KEY, 'gen-old')
        const ctx = makeCtx(false)
        DBState.db.characters[0].chats = [{ id: 'other', message: [] }]
        expect(ctx.settleTarget({ noAbort: true })).toBeNull()
        expect(aborted()).toBe(false)
    })

    test('chat moved: found by id', () => {
        const ctx = makeCtx(false)
        DBState.db.characters[0].chats = [{ id: 'other', message: [] }, { id: 'c1', message: [] }]
        expect(ctx.settleTarget({ noAbort: true })?.chatIndex).toBe(1)
    })

    test('without noAbort (stream / memory, as before): chat gone stops the generation', () => {
        gs.registerAbort(GEN_KEY, new AbortController())
        gs.startGeneration(GEN_KEY, 'gen-old')
        const ctx = makeCtx(false)
        DBState.db.characters[0].chats = []
        expect(ctx.settleTarget()).toBeNull()
        expect(aborted()).toBe(true)
    })
})
