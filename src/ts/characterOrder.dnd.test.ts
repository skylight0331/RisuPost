import { describe, expect, it } from 'vitest'
import { edgesInContainer, moveOrderEntry, moveVisibleStep, type OrderEntry } from './characterOrder'
import { computeDrop } from 'src/lib/NewUI/charDrag'

// a, [f1: b, c], d, [f2: ]
function sample(): OrderEntry[] {
    return [
        'a',
        { id: 'f1', name: 'One', color: 'red', imgFile: 'img1', img: 'blob:1', data: ['b', 'c'] },
        'd',
        { id: 'f2', name: 'Two', color: '', data: [] },
    ]
}
const ids = (o: OrderEntry[] | null) => o && o.map((e) => (typeof e === 'string' ? e : `${e.id}(${e.data.join(',')})`))

describe('moveOrderEntry (drag and drop)', () => {
    it('reorders top-level characters, never mutating the input', () => {
        const before = sample()
        const frozen = JSON.stringify(before)
        expect(ids(moveOrderEntry(before, { kind: 'char', chaId: 'a', index: 0 }, { kind: 'slot', index: 3 }))).toEqual(['f1(b,c)', 'd', 'a', 'f2()'])
        expect(ids(moveOrderEntry(before, { kind: 'char', chaId: 'd', index: 2 }, { kind: 'slot', index: 0 }))).toEqual(['d', 'a', 'f1(b,c)', 'f2()'])
        expect(ids(moveOrderEntry(before, { kind: 'char', chaId: 'a', index: 0 }, { kind: 'slot', index: 4 }))).toEqual(['f1(b,c)', 'd', 'f2()', 'a'])
        expect(JSON.stringify(before)).toBe(frozen)
    })

    it('dropping where it already is changes nothing (null)', () => {
        expect(moveOrderEntry(sample(), { kind: 'char', chaId: 'd', index: 2 }, { kind: 'slot', index: 2 })).toBeNull()
        expect(moveOrderEntry(sample(), { kind: 'char', chaId: 'd', index: 2 }, { kind: 'slot', index: 3 })).toBeNull()
        expect(moveOrderEntry(sample(), { kind: 'char', chaId: 'b', folderId: 'f1', index: 0 }, { kind: 'slot', folderId: 'f1', index: 1 })).toBeNull()
        expect(moveOrderEntry(sample(), { kind: 'folder', folderId: 'f1' }, { kind: 'slot', index: 1 })).toBeNull()
        expect(moveOrderEntry(sample(), { kind: 'folder', folderId: 'f1' }, { kind: 'slot', index: 2 })).toBeNull()
    })

    it('moves into and out of folders, and within a folder', () => {
        expect(ids(moveOrderEntry(sample(), { kind: 'char', chaId: 'a', index: 0 }, { kind: 'into', folderId: 'f2' }))).toEqual(['f1(b,c)', 'd', 'f2(a)'])
        expect(ids(moveOrderEntry(sample(), { kind: 'char', chaId: 'd', index: 2 }, { kind: 'slot', folderId: 'f1', index: 1 }))).toEqual(['a', 'f1(b,d,c)', 'f2()'])
        expect(ids(moveOrderEntry(sample(), { kind: 'char', chaId: 'c', folderId: 'f1', index: 1 }, { kind: 'slot', index: 0 }))).toEqual(['c', 'a', 'f1(b)', 'd', 'f2()'])
        expect(ids(moveOrderEntry(sample(), { kind: 'char', chaId: 'b', folderId: 'f1', index: 0 }, { kind: 'slot', folderId: 'f1', index: 2 }))).toEqual(['a', 'f1(c,b)', 'd', 'f2()'])
        expect(ids(moveOrderEntry(sample(), { kind: 'char', chaId: 'c', folderId: 'f1', index: 1 }, { kind: 'into', folderId: 'f2' }))).toEqual(['a', 'f1(b)', 'd', 'f2(c)'])
    })

    it('moves folders among top-level entries only and keeps their other fields', () => {
        const next = moveOrderEntry(sample(), { kind: 'folder', folderId: 'f1' }, { kind: 'slot', index: 4 })
        expect(ids(next)).toEqual(['a', 'd', 'f2()', 'f1(b,c)'])
        expect(next![3]).toMatchObject({ name: 'One', color: 'red', imgFile: 'img1' })
        expect(ids(moveOrderEntry(sample(), { kind: 'folder', folderId: 'f2' }, { kind: 'slot', index: 0 }))).toEqual(['f2()', 'a', 'f1(b,c)', 'd'])
        expect(moveOrderEntry(sample(), { kind: 'folder', folderId: 'f1' }, { kind: 'into', folderId: 'f2' })).toBeNull()
        expect(moveOrderEntry(sample(), { kind: 'folder', folderId: 'f1' }, { kind: 'slot', folderId: 'f2', index: 0 })).toBeNull()
        expect(moveOrderEntry(sample(), { kind: 'folder', folderId: 'ghost' }, { kind: 'slot', index: 0 })).toBeNull()
    })

    it('a character listed twice ends up once, where it was dropped (like Classic "move to folder")', () => {
        const order: OrderEntry[] = ['x', { id: 'fav', name: 'Fav', color: '', data: ['x', 'y'] }, 'y']
        expect(ids(moveOrderEntry(order, { kind: 'char', chaId: 'x', folderId: 'fav', index: 0 }, { kind: 'slot', index: 3 }))).toEqual(['fav(y)', 'y', 'x'])
        expect(ids(moveOrderEntry(order, { kind: 'char', chaId: 'x', index: 0 }, { kind: 'slot', index: 3 }))).toEqual(['fav(y)', 'y', 'x'])
    })

    // Review 0.7.5 (A-3): the top-level copy dropped into a folder that already holds it.
    it('no duplicate inside the target folder', () => {
        const order: OrderEntry[] = ['a', { id: 'f', name: 'F', color: '', data: ['a', 'b'] }]
        expect(ids(moveOrderEntry(order, { kind: 'char', chaId: 'a', index: 0 }, { kind: 'into', folderId: 'f' }))).toEqual(['f(b,a)'])
        expect(ids(moveOrderEntry(order, { kind: 'char', chaId: 'a', index: 0 }, { kind: 'slot', folderId: 'f', index: 0 }))).toEqual(['f(a,b)'])
    })

    it('a bad index is refused or falls back to the id (review A)', () => {
        expect(moveOrderEntry(['a', 'b', 'c'], { kind: 'char', chaId: 'c', index: NaN }, { kind: 'slot', index: NaN })).toBeNull()
        expect(ids(moveOrderEntry(['a', 'b', 'c'], { kind: 'char', chaId: 'c', index: NaN }, { kind: 'slot', index: 0 }))).toEqual(['c', 'a', 'b'])
    })

    // Review 0.7.5 (A-6): hidden entries never make a move the list does not show.
    it('a drop that changes only where hidden entries sit is no move, and draws nothing', () => {
        const order: OrderEntry[] = ['a', 'h', 'b']
        const visible = (e: OrderEntry) => e !== 'h'
        const rows = [
            { kind: 'char' as const, orderIndex: 0, top: 0, bottom: 10 },
            { kind: 'char' as const, orderIndex: 2, top: 10, bottom: 20 },
        ]
        const d = computeDrop(rows, 12, { kind: 'char', chaId: 'a', index: 0 }, 3)!
        expect(moveOrderEntry(order, { kind: 'char', chaId: 'a', index: 0 }, d.target, visible)).toBeNull()
        // Below b is a real move; h keeps its place relative to the rest.
        expect(moveOrderEntry(order, { kind: 'char', chaId: 'a', index: 0 }, { kind: 'slot', index: 3 }, visible)).toEqual(['h', 'b', 'a'])
        // A hidden folder member does not count either.
        const f: OrderEntry[] = [{ id: 'f', name: 'F', color: '', data: ['x', 'h'] }]
        expect(moveOrderEntry(f, { kind: 'char', chaId: 'x', folderId: 'f', index: 0 }, { kind: 'slot', folderId: 'f', index: 2 }, visible)).toBeNull()
    })

    it('move up / down steps past hidden entries; edges count only shown ones', () => {
        const order: OrderEntry[] = ['a', 'h1', 'b', 'h2', { id: 'f', name: 'F', color: '', data: ['x', 'h', 'y'] }]
        const visible = (e: OrderEntry) => typeof e !== 'string' || !e.startsWith('h')
        expect(ids(moveVisibleStep(order, 'b', -1, undefined, visible))).toEqual(['b', 'a', 'h1', 'h2', 'f(x,h,y)'])
        expect(ids(moveVisibleStep(order, 'a', 1, undefined, visible))).toEqual(['h1', 'b', 'a', 'h2', 'f(x,h,y)'])
        expect(ids(moveVisibleStep(order, 'y', -1, 'f', visible))).toEqual(['a', 'h1', 'b', 'h2', 'f(y,x,h)'])
        expect(moveVisibleStep(order, 'a', -1, undefined, visible)).toBeNull()
        expect(moveVisibleStep(order, 'f', 1, undefined, visible)).toBeNull()
        expect(edgesInContainer(['h0', 'a', 'b', 'h9'], 'a', undefined, (e) => !String(e).startsWith('h'))).toEqual({ first: true, last: false })
        expect(edgesInContainer(['h0', 'a', 'b', 'h9'], 'b', undefined, (e) => !String(e).startsWith('h'))).toEqual({ first: false, last: true })
    })

    it('a stale source index falls back to the id; unknown ids and folders are refused', () => {
        expect(ids(moveOrderEntry(sample(), { kind: 'char', chaId: 'd', index: 9 }, { kind: 'slot', index: 0 }))).toEqual(['d', 'a', 'f1(b,c)', 'f2()'])
        expect(moveOrderEntry(sample(), { kind: 'char', chaId: 'zz', index: 0 }, { kind: 'slot', index: 0 })).toBeNull()
        expect(moveOrderEntry(sample(), { kind: 'char', chaId: 'a', index: 0 }, { kind: 'into', folderId: 'ghost' })).toBeNull()
        expect(moveOrderEntry(sample(), { kind: 'char', chaId: 'b', folderId: 'ghost', index: 0 }, { kind: 'slot', index: 0 })).toBeNull()
    })

    it('out-of-range target indexes are clamped to the container', () => {
        expect(ids(moveOrderEntry(sample(), { kind: 'char', chaId: 'a', index: 0 }, { kind: 'slot', index: 99 }))).toEqual(['f1(b,c)', 'd', 'f2()', 'a'])
        expect(ids(moveOrderEntry(sample(), { kind: 'char', chaId: 'd', index: 2 }, { kind: 'slot', index: -5 }))).toEqual(['d', 'a', 'f1(b,c)', 'f2()'])
    })

    it('a filtered view cannot reach it: only positions of the real order are used', () => {
        // The list hides 'a' (hidden / trashed): the row after it still names raw index 2.
        const next = moveOrderEntry(sample(), { kind: 'char', chaId: 'd', index: 2 }, { kind: 'slot', index: 1 })
        expect(ids(next)).toEqual(['a', 'd', 'f1(b,c)', 'f2()'])
    })

    it('edgesInContainer tells first / last for move up / down', () => {
        expect(edgesInContainer(sample(), 'a')).toEqual({ first: true, last: false })
        expect(edgesInContainer(sample(), 'f2')).toEqual({ first: false, last: true })
        expect(edgesInContainer(sample(), 'c', 'f1')).toEqual({ first: false, last: true })
        expect(edgesInContainer(sample(), 'b', 'f1')).toEqual({ first: true, last: false })
        expect(edgesInContainer(sample(), 'zz')).toEqual({ first: true, last: true })
    })
})
