import { beforeEach, describe, expect, it } from 'vitest'
import { setDevDebugMode } from '../devDebugMode.svelte'
import {
    clearChatSnapshots,
    cloneVars,
    findSnapshotForTurn,
    getPinnedVarKeys,
    getTurnSnapshots,
    recordTurnScriptState,
    resetRpgSnapshotMemoryCache,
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
        setDevDebugMode(true)
    })

    it('is a no-op when developer debug mode is OFF', () => {
        setDevDebugMode(false)
        expect(recordTurnScriptState('chat-1', 0, { hp: 100 }, 'm0')).toBeNull()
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
})
