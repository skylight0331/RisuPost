import { describe, expect, it } from 'vitest'
import { groupByFolder } from './folders'

const folders = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]

describe('groupByFolder', () => {
    it('groups indexes by folder in folder order, uncategorized last', () => {
        const groups = groupByFolder(['b', undefined, 'a', 'b'], folders)
        expect(groups.map(g => [g.folder?.id ?? null, g.indexes])).toEqual([
            ['a', [2]],
            ['b', [0, 3]],
            [null, [1]],
        ])
    })

    it('treats items pointing at a missing folder as uncategorized', () => {
        const groups = groupByFolder(['gone', 'a'], folders)
        expect(groups.find(g => g.folder === null)?.indexes).toEqual([0])
    })

    it('always yields an uncategorized group even with no folders', () => {
        const groups = groupByFolder([undefined, undefined], [])
        expect(groups).toEqual([{ folder: null, indexes: [0, 1] }])
    })
})

import { moveToEdge, rangeBetween, sortForView, defaultSortDir, loadOrganizeSort } from './folders'

describe('organize helpers', () => {
    const items = [
        { name: 'b', recent: 3, created: 1 },
        { name: 'a', recent: 1, created: 5 },
        { name: 'c', recent: 3, created: 2 },
    ]
    const keys = (x: typeof items[number]) => x

    it('custom sort keeps the stored order', () => {
        expect(sortForView(items, keys, { mode: 'custom', dir: 'desc' }).map(x => x.name)).toEqual(['b', 'a', 'c'])
    })

    it('sorts by name both ways', () => {
        expect(sortForView(items, keys, { mode: 'name', dir: 'asc' }).map(x => x.name)).toEqual(['a', 'b', 'c'])
        expect(sortForView(items, keys, { mode: 'name', dir: 'desc' }).map(x => x.name)).toEqual(['c', 'b', 'a'])
    })

    it('sorts by date with name as tie breaker and does not mutate', () => {
        expect(sortForView(items, keys, { mode: 'recent', dir: 'desc' }).map(x => x.name)).toEqual(['b', 'c', 'a'])
        expect(sortForView(items, keys, { mode: 'created', dir: 'asc' }).map(x => x.name)).toEqual(['b', 'c', 'a'])
        expect(items.map(x => x.name)).toEqual(['b', 'a', 'c'])
    })

    it('picks natural default directions', () => {
        expect(defaultSortDir('name')).toBe('asc')
        expect(defaultSortDir('recent')).toBe('desc')
    })

    it('moves selected entries to an edge keeping relative order', () => {
        expect(moveToEdge([1, 2, 3, 4, 5], x => x === 4 || x === 2, 'top')).toEqual([2, 4, 1, 3, 5])
        expect(moveToEdge([1, 2, 3, 4, 5], x => x === 1 || x === 3, 'bottom')).toEqual([2, 4, 5, 1, 3])
    })

    it('returns the inclusive range in either direction', () => {
        expect(rangeBetween([1, 2, 3, 4], 3, 1)).toEqual([1, 2, 3])
        expect(rangeBetween([1, 2, 3, 4], 9, 2)).toEqual([2])
    })

    it('falls back to custom when nothing valid is stored', () => {
        expect(loadOrganizeSort('missing-key-for-test', ['custom', 'name'])).toEqual({ mode: 'custom', dir: 'asc' })
    })
})
