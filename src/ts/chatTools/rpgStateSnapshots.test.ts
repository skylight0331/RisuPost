import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
    clearChatSnapshots,
    cloneVars,
    findSnapshotForTurn,
    getPinnedVarKeys,
    getTurnSnapshots,
    recordTurnScriptState,
    resetRpgSnapshotMemoryCache,
    snapshotsForMessages,
    togglePinnedVarKey,
} from './rpgStateSnapshots'

function installMockStorage() {
    const map = new Map<string, string>()
    const mock = {
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => { map.set(k, v) },
        removeItem: (k: string) => { map.delete(k) },
        clear: () => { map.clear() },
    }
    Object.defineProperty(globalThis, 'localStorage', { value: mock, configurable: true })
}

describe('rpgStateSnapshots', () => {
    beforeEach(() => {
        installMockStorage()
        resetRpgSnapshotMemoryCache()
    })

    it('ignores invalid chat ids or negative turn indices', () => {
        expect(recordTurnScriptState(undefined, 0, { hp: 100 }, 'm0')).toBeNull()
        expect(recordTurnScriptState('chat-1', -1, { hp: 100 }, 'm0')).toBeNull()
        expect(getTurnSnapshots('chat-1')).toEqual([])
    })

    it('records per-turn variable snapshots and restores the right turn on rollback', () => {
        recordTurnScriptState('chat-1', 1, { hp: 100, gold: 50 }, 'm1')
        recordTurnScriptState('chat-1', 3, { hp: 75, gold: 80 }, 'm3')
        recordTurnScriptState('chat-1', 5, { hp: 40, gold: 120 }, 'm5')

        expect(getTurnSnapshots('chat-1')).toHaveLength(3)
        const snap = findSnapshotForTurn('chat-1', 4, 'm4')
        expect(snap?.turnIndex).toBe(3)
        expect(snap?.vars).toEqual({ hp: 75, gold: 80 })

        const exact = findSnapshotForTurn('chat-1', 10, 'm1')
        expect(exact?.vars).toEqual({ hp: 100, gold: 50 })

        // Recording an earlier/rewritten turn truncates future turns
        recordTurnScriptState('chat-1', 3, { hp: 90, gold: 60 }, 'm3b')
        expect(getTurnSnapshots('chat-1').map(s => s.turnIndex)).toEqual([1, 3])
        expect(cloneVars(getTurnSnapshots('chat-1')[1].vars)).toEqual({ hp: 90, gold: 60 })

        clearChatSnapshots('chat-1')
        expect(getTurnSnapshots('chat-1')).toEqual([])
    })

    it('pins and unpins variable keys per character', () => {
        expect(getPinnedVarKeys('char-a')).toEqual([])
        expect(togglePinnedVarKey('char-a', 'hp')).toEqual(['hp'])
        expect(togglePinnedVarKey('char-a', 'gold')).toEqual(['hp', 'gold'])
        expect(togglePinnedVarKey('char-a', 'hp')).toEqual(['gold'])
        expect(getPinnedVarKeys('char-a')).toEqual(['gold'])
    })

    it('keeps the last complete save after quota failure, including after reload', () => {
        const write = localStorage.setItem.bind(localStorage)
        vi.spyOn(localStorage, 'setItem').mockImplementation((key, text) => {
            if (text.length > 1000) throw new DOMException('quota', 'QuotaExceededError')
            write(key, text)
        })
        recordTurnScriptState('only', 0, { place: 'street' }, 'q')
        recordTurnScriptState('only', 1, { html: 'x'.repeat(1200) }, 'r')
        resetRpgSnapshotMemoryCache()
        expect(getTurnSnapshots('only')).toMatchObject([{ msgId: 'q', vars: { place: 'street' } }])
    })

    it('round-trips additions, deletions and falsey values without repeating a large unchanged variable', () => {
        const html = 'x'.repeat(26000)
        for (let i = 0; i < 44; i++) {
            recordTurnScriptState('chat', i, { html, hp: i, ...(i % 2 ? { on: false, value: '' } : { off: 0 }) }, 'm' + i)
        }
        const raw = localStorage.getItem('risupost:rpgVarSnapshots')!
        expect(raw.length).toBeLessThan(35000)
        expect(JSON.parse(raw).chat.at(-1).vars.hp).toBe(43)
        resetRpgSnapshotMemoryCache()
        const saved = getTurnSnapshots('chat')
        expect(saved).toHaveLength(40)
        for (const [i, s] of saved.entries()) {
            expect(s.vars).toEqual({ html, hp: i + 4, ...(i % 2 ? { on: false, value: '' } : { off: 0 }) })
        }
        saved[0].vars.hp = 0
        expect(getTurnSnapshots('chat')[0].vars.hp).toBe(4)
    })

    it('upgrades legacy full snapshots and matches shifted replies by id, never by a reused index', () => {
        localStorage.setItem('risupost:rpgVarSnapshots', JSON.stringify({ chat: [
            { turnIndex: 0, at: 10, msgId: 'a', vars: { hp: 100 } },
            { turnIndex: 1, at: 11, msgId: 'b', vars: { hp: 60 } },
        ] }))
        recordTurnScriptState('chat', 2, { hp: 30 }, 'c')
        resetRpgSnapshotMemoryCache()
        expect(getTurnSnapshots('chat').map(s => s.vars.hp)).toEqual([100, 60, 30])
        expect(snapshotsForMessages('chat', [{ chatId: 'b' }, { chatId: 'new' }]))
            .toMatchObject([{ turnIndex: 0, msgId: 'b', vars: { hp: 60 } }])
    })
})
