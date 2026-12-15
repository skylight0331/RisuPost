import { describe, test, expect, vi, beforeEach } from 'vitest'

// In-memory forage stub. `setItemDelay` lets a save be made slower than a
// following remove (so the ordering test fails loudly if writes ever run
// concurrently again); `setItemThrowsAfterStore` simulates a write the server
// commits but whose response is lost.
const { mockStore, mockState } = vi.hoisted(() => ({
    mockStore: new Map<string, Uint8Array>(),
    mockState: { setItemDelay: 0, setItemThrowsAfterStore: false, writes: 0, failReads: false },
}))

vi.mock('../globalApi.svelte', () => ({
    forageStorage: {
        async keys(prefix = '') {
            return [...mockStore.keys()].filter((k) => k.startsWith(prefix))
        },
        async setItem(key: string, value: Uint8Array) {
            if (mockState.setItemDelay) await new Promise((r) => setTimeout(r, mockState.setItemDelay))
            mockState.writes++
            mockStore.set(key, value) // server commits
            if (mockState.setItemThrowsAfterStore) throw new Error('response lost') // ...but the response is dropped
        },
        async getItem(key: string) {
            if (mockState.failReads) throw Error('read failed')
            return mockStore.get(key) ?? null
        },
        async removeItem(key: string) {
            mockStore.delete(key)
        },
    },
}))

const {
    checkpointChatDraft, registerDraftCheckpoint, scanWithSavedDrafts, appendDraftFiles, afterSend,
    loadChatDraft,
    flushChatDraft,
    removeChatDraft,
    sweepOrphanDrafts,
    chatDraftKey,
} = await import('./chatDraft')

beforeEach(() => {
    mockStore.clear()
    mockState.writes = 0
    mockState.failReads = false
    mockState.setItemDelay = 0
    mockState.setItemThrowsAfterStore = false
})

// Each test uses a distinct character id so the module-level index cannot leak
// between cases.

describe('chatDraft write ordering', () => {
    test('unused-file scans wait for draft attachments, and abort on changes or a failed save', async () => {
        const key = chatDraftKey('gallery', 'one')
        mockState.setItemDelay = 15
        const saving = flushChatDraft('gallery', 'one', { m: '', t: '', files: ['art'] })
        expect(await scanWithSavedDrafts(async () => new TextDecoder().decode(mockStore.get(key))))
            .toContain('{{inlay::art}}')
        expect(await saving).toBe(true)
        await expect(scanWithSavedDrafts(async () => {
            await appendDraftFiles('gallery', 'one', ['new'])
            return []
        })).rejects.toThrow('Draft changed')
        mockState.setItemThrowsAfterStore = true
        const scan = vi.fn(async () => [])
        expect(await flushChatDraft('gallery', 'one', { m: '', t: '', files: ['changed'] })).toBe(false)
        await expect(scanWithSavedDrafts(scan)).rejects.toThrow('not confirmed')
        expect(scan).not.toHaveBeenCalled()
        mockState.setItemThrowsAfterStore = false
        await scanWithSavedDrafts(scan)
        expect(scan).toHaveBeenCalledOnce()
    })

    test('a handoff waits for the current draft and can retry after a lost response', async () => {
        const detach = registerDraftCheckpoint(() => flushChatDraft('handoff', 'c1', { m: 'unsent', t: '' }))
        try {
            mockState.setItemThrowsAfterStore = true
            expect(await checkpointChatDraft()).toBe(false)
            mockState.setItemThrowsAfterStore = false
            expect(await checkpointChatDraft()).toBe(true)
            expect((await loadChatDraft('handoff', 'c1'))?.m).toBe('unsent')
        } finally { detach() }
    })
    test('a delayed save cannot resurrect a draft a later remove deleted', async () => {
        mockState.setItemDelay = 50 // make the save land well after the remove would
        flushChatDraft('ser', 'c1', { m: 'hello', t: '' })
        removeChatDraft('ser', 'c1') // sent: must still win the race
        const loaded = await loadChatDraft('ser', 'c1') // drains the queue, then reads
        expect(loaded).toBeNull()
        expect(mockStore.has(chatDraftKey('ser', 'c1'))).toBe(false)
    })

    test('a sent chat can still hold a new draft afterwards', async () => {
        flushChatDraft('ser2', 'c1', { m: 'first', t: '' })
        removeChatDraft('ser2', 'c1') // message sent
        flushChatDraft('ser2', 'c1', { m: 'second', t: '' }) // user types again
        const loaded = await loadChatDraft('ser2', 'c1')
        expect(loaded).toEqual({ m: 'second', t: '' })
    })

    test('send removes a draft whose save response was lost (server has it, index does not)', async () => {
        mockState.setItemThrowsAfterStore = true
        flushChatDraft('lost', 'c1', { m: 'sent text', t: '' }) // server stores it, response dropped
        await new Promise((r) => setTimeout(r, 0)) // let the failed save settle (not indexed)
        mockState.setItemThrowsAfterStore = false
        expect(mockStore.has(chatDraftKey('lost', 'c1'))).toBe(true) // stale draft sits on the server
        removeChatDraft('lost', 'c1') // sent: must remove despite the missing index entry
        await loadChatDraft('lost', 'c1') // drain
        expect(mockStore.has(chatDraftKey('lost', 'c1'))).toBe(false)
    })
})

describe('sweepOrphanDrafts', () => {
    test('a library with no drafts does not scan the characters and chats', async () => {
        const index = vi.fn(() => new Set<string>())
        await sweepOrphanDrafts(index)
        expect(index).not.toHaveBeenCalled()
    })

    test('the screen that gave up its lock cannot delete drafts after the lookup', async () => {
        const orphan = chatDraftKey('other-device', 'c1')
        mockStore.set(orphan, new Uint8Array([1]))
        let active = true
        const pending = sweepOrphanDrafts(new Set(), () => active)
        active = false
        await pending
        expect(mockStore.has(orphan)).toBe(true)
    })

    test('stops further deletions if a handoff occurs while the sweep is running', async () => {
        const first = chatDraftKey('gone', 'c1')
        const second = chatDraftKey('gone', 'c2')
        for (const key of [first, second]) mockStore.set(key, new Uint8Array([1]))
        await sweepOrphanDrafts(new Set(), () => mockStore.has(first))
        expect(mockStore.has(first)).toBe(false)
        expect(mockStore.has(second)).toBe(true)
    })

    test('a new draft wins a race with a sweep using an out-of-date chat list', async () => {
        const key = chatDraftKey('restored', 'c1')
        mockStore.set(key, new Uint8Array([1]))
        const pending = sweepOrphanDrafts(new Set())
        await flushChatDraft('restored', 'c1', { m: 'new on this screen', t: '' })
        await pending
        expect(mockStore.has(key)).toBe(true)
        expect((await loadChatDraft('restored', 'c1'))?.m).toBe('new on this screen')
    })

    test('removes drafts whose chat is gone, keeps existing ones', async () => {
        flushChatDraft('keep', 'c1', { m: 'still here', t: '' })
        flushChatDraft('gone', 'c1', { m: 'orphan', t: '' })
        flushChatDraft('gone', 'c2', { m: 'second', t: '' })
        await loadChatDraft('keep', 'c1') // drain the saves
        await sweepOrphanDrafts(new Set([chatDraftKey('keep', 'c1')]))
        await loadChatDraft('keep', 'c1') // drain the sweep removes
        expect(mockStore.has(chatDraftKey('keep', 'c1'))).toBe(true)
        expect(mockStore.has(chatDraftKey('gone', 'c1'))).toBe(false)
        expect(mockStore.has(chatDraftKey('gone', 'c2'))).toBe(false)
    })
})

describe('draft attachments and handoff', () => {
    test('persists a stable snapshot of ids, recognized by inlay retention, without file bodies', async () => {
        const files = ['png-1','video_2', '../foo', 'invalid}}']
        const write = flushChatDraft('image','c1', { m:'', t:'', files })
        files.length = 0
        expect(await write).toBe(true)
        const raw = new TextDecoder().decode(mockStore.get(chatDraftKey('image','c1')))
        expect(JSON.parse(raw).refs).toEqual(['{{inlay::png-1}}','{{inlay::video_2}}'])
        expect(await loadChatDraft('image','c1')).toEqual({ m:'', t:'', files:['png-1','video_2'] })
    })
    test('blur, hiding and a checkpoint with identical data perform one write', async () => {
        const save = () => flushChatDraft('same','c1', { m:'typing', t:'', files:['abc'] })
        expect(await Promise.all([save(),save(),save()])).toEqual([true,true,true])
        expect(mockState.writes).toBe(1)
    })
    test('late files go to their originating draft without erasing newer text', async () => {
        mockState.setItemDelay = 10
        void flushChatDraft('late','c1',{ m:'keep me', t:'', files:['a'] })
        expect(await appendDraftFiles('late','c1',['b'])).toBe(true)
        expect(await loadChatDraft('late','c1')).toEqual({ m:'keep me', t:'', files:['a','b'] })
    })
    test('preserves the next input and attachments if a queued send completes in a different room', async () => {
        const sent = { m:'first', t:'uno', files:['old'] }
        expect(afterSend({m:'first and next', t:'uno', files:['old','new']}, sent)).toEqual({ m:' and next', t:'', files:['new'] })
        await flushChatDraft('next','c1',{ m:'second', t:'', files:['new'] })
        removeChatDraft('next','c1',sent)
        expect(await loadChatDraft('next','c1')).toEqual({ m:'second', t:'', files:['new'] })
    })
    test('a failed read is never a reason to discard an existing draft', async () => {
        await flushChatDraft('offline','c1',{ m:'retry', t:'' })
        mockState.failReads = true
        expect(await loadChatDraft('offline','c1')).toBeNull()
        await flushChatDraft('offline','c1',{ m:'', t:'' })
        mockState.failReads = false
        expect((await loadChatDraft('offline','c1'))?.m).toBe('retry')
    })
    test('handoff also retries a write that failed during an earlier unmount', async () => {
        mockState.setItemThrowsAfterStore = true
        expect(await flushChatDraft('retry','c1',{ m:'recover', t:'' })).toBe(false)
        expect(await checkpointChatDraft()).toBe(false)
        mockState.setItemThrowsAfterStore = false
        expect(await checkpointChatDraft()).toBe(true)
        expect((await loadChatDraft('retry','c1'))?.m).toBe('recover')
    })
})

describe('chatDraft round trip', () => {
    test('load returns a saved draft including the translate buffer', async () => {
        flushChatDraft('load', 'c1', { m: 'remember me', t: 'tr' })
        const loaded = await loadChatDraft('load', 'c1')
        expect(loaded).toEqual({ m: 'remember me', t: 'tr' })
    })

    test('load returns null for a chat with no draft', async () => {
        const loaded = await loadChatDraft('empty', 'c1')
        expect(loaded).toBeNull()
    })
})
