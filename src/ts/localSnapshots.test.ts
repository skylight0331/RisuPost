import { beforeEach, describe, expect, it } from 'vitest'
import { setDevDebugMode } from './devDebugMode.svelte'
import { computeObjectDiffSummary, deleteSnapshot, listSnapshots, saveSnapshot } from './localSnapshots'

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

describe('localSnapshots', () => {
    beforeEach(() => {
        installMockStorage()
        setDevDebugMode(true)
    })

    it('blocks saving when developer debug mode is OFF', () => {
        setDevDebugMode(false)
        expect(saveSnapshot('character:c1', 'character', { name: 'A' }, 'v1')).toBeNull()
        expect(listSnapshots('character:c1')).toEqual([])
    })

    it('keeps a rolling cap of 10 snapshots per scope and supports deletion', () => {
        for (let i = 1; i <= 12; i++) {
            saveSnapshot('character:c1', 'character', { name: `v${i}` }, `Snap ${i}`)
        }
        const list = listSnapshots<{ name: string }>('character:c1')
        expect(list).toHaveLength(10)
        expect(list[0].label).toBe('Snap 12')
        expect(list[9].label).toBe('Snap 3')

        expect(deleteSnapshot('character:c1', list[0].id)).toBe(true)
        expect(listSnapshots('character:c1')).toHaveLength(9)
    })

    it('computes concise diffs for objects and arrays', () => {
        const objDiff = computeObjectDiffSummary(
            { name: 'Old', desc: 'Same', removed: 1 },
            { name: 'New', desc: 'Same', added: 2 },
        )
        expect(objDiff.map(d => [d.field, d.status])).toEqual([
            ['name', 'changed'],
            ['removed', 'removed'],
            ['added', 'added'],
        ])

        const arrDiff = computeObjectDiffSummary(
            [{ comment: 'Lore 1', content: 'A' }],
            [{ comment: 'Lore 1', content: 'B' }, { comment: 'Lore 2', content: 'C' }],
        )
        expect(arrDiff[0]).toEqual({ field: 'count', status: 'changed', preview: '1 → 2' })
        expect(arrDiff.some(d => d.status === 'changed')).toBe(true)
        expect(arrDiff.some(d => d.status === 'added')).toBe(true)
    })
})
