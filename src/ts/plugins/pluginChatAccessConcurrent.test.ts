// 0.8.5 review #5: a plugin hook that chat A's send awaits writes chat B
// while B is generating. A holds the send lock until the hook returns, so B
// cannot end meanwhile: the write must be queued, not awaited (it used to
// hold both sends until the 15-minute wait limit).
import { beforeEach, describe, expect, it, vi } from 'vitest'

const DBState = { db: { characters: [] as any[] } }
vi.mock('../stores.svelte', async () => {
    const { writable } = await import('svelte/store')
    return { DBState, selectedCharID: writable(0) }
})
vi.mock('../storage/database.svelte', () => ({ normalizeChat: (c: any) => c }))
vi.mock('../storage/chatStorage', () => ({ fetchChatFromServer: vi.fn(), saveChatToServer: vi.fn() }))
vi.mock('../globalApi.svelte', () => ({ requestImmediateSave: vi.fn(), trackCharacterForSave: vi.fn(), trackChatForSave: vi.fn() }))
vi.mock('./pluginChatHydration', () => ({
    applyStubFields: (x: any) => x,
    createPluginChatHydrator: () => ({}),
    isPlaceholderChat: () => false,
    isUntouchedPlaceholderBody: () => false,
    mergePluginChat: (incoming: any) => ({ chat: incoming, outcome: 'changed' }),
    mergePluginChats: () => [],
    protectGeneratedMessages: (incoming: any[]) => incoming,
}))

const gen = await import('../process/generationState')
const pin = await import('../process/generationPin')
const { applyChatAfterGeneration, applyPluginChatWrite } = await import('./pluginChatAccess.svelte')

beforeEach(() => {
    gen.generationStates.set(new Map())
    gen.endAllGenerations()
    DBState.db.characters = [
        { chaId: 'A', chatPage: 0, chats: [{ id: 'a1', message: [] }] },
        { chaId: 'B', chatPage: 0, chats: [{ id: 'b1', message: [{ role: 'user', data: 'old' }] }] },
    ]
})

describe('plugin chat write from another send\'s hook', () => {
    it('does not wait for the generating chat; applies once it ends', async () => {
        gen.startGeneration('a1', 'gen-a')
        gen.startGeneration('b1', 'gen-b')
        gen.setPluginHookScopeProvider(() => 'a1') // A's send holds the lock
        let returned = false
        try {
            await gen.runAwaitedPluginHook(async () => {
                await Promise.race([
                    applyChatAfterGeneration('B', 'b1', { id: 'b1', message: [{ role: 'user', data: 'new' }] } as any).then(() => { returned = true }),
                    new Promise((r) => setTimeout(r, 50)),
                ])
            })
        } finally {
            gen.setPluginHookScopeProvider(null)
        }
        expect(returned).toBe(true)
        // Held until B's reply ends.
        expect(DBState.db.characters[1].chats[0].message[0].data).toBe('old')
        gen.endGeneration('b1')
        await new Promise((r) => setTimeout(r, 10))
        expect(DBState.db.characters[1].chats[0].message[0].data).toBe('new')
        gen.endGeneration('a1')
    })
})

// 0.8.5 third review, defect 4: an output handler of chat A's send awaits;
// Stop force-releases A; when the handler wakes, its setChatToIndex /
// setChar (indices from "the current character", which no longer means A)
// must be refused, not written over another chat.
describe('plugin writes from a hook of a force-released send', () => {
    it('are refused; the same write outside any hook still applies', async () => {
        pin.resetGenerationPins()
        const A = { ref: { chaId: 'A', chatId: 'a1' }, at: { charIndex: 0, chatIndex: 0 } }
        const handler = { resolve: () => {} }
        const waitHandler = new Promise<void>((r) => { handler.resolve = r })
        let late: unknown = 'not called'
        gen.startGeneration('a1', 'gen-a')
        pin.tagLaneGeneration(A.ref, A.at, 'gen-a')
        const runA = pin.runPinned(A.ref, A.at, undefined, async () => {
            await gen.runAwaitedPluginHook(async () => {
                await waitHandler
                late = await applyPluginChatWrite(1, 0, { id: 'b1', message: [{ role: 'user', data: 'from A handler' }] }).then(() => 'wrote', (e) => e)
            })
        }).catch(() => undefined)
        await new Promise((r) => setTimeout(r, 0))
        gen.stopGeneration('a1', { graceMs: 0 })
        await new Promise((r) => setTimeout(r, 5))
        handler.resolve()
        await runA
        expect(late).toBeInstanceOf(pin.LaneReleasedError)
        expect(DBState.db.characters[1].chats[0].message[0].data).toBe('old')
        gen.endAllGenerations()
        pin.resetGenerationPins()
    })
})
