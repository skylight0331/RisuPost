import { describe, expect, it, vi } from 'vitest'
import { dimensions, maxDocumentsPerBatch, turnKey } from './documents'
import { VectorRows } from './vectorRows'
import type { IndexedDoc } from './vectors'

function doc(id: number): IndexedDoc {
    return { key: turnKey(String(id)), stamp: id.toString(16).padStart(16, '0'),
        parts: [{ v: new Int8Array(dimensions).fill(id), start: 0, end: 1 }] }
}

function store(legacy: IndexedDoc[] = []) {
    const disk = new Map<string, IndexedDoc | IndexedDoc[]>(legacy.map(row => [row.key, row]))
    const save = vi.fn(async (room: string, records: IndexedDoc[][], deletes: string[]) => {
        expect(room).toBe('room')
        for (const key of deletes) disk.delete(key)
        for (const row of records) {
            expect(disk.has(row[0].key)).toBe(false)
            disk.set(row[0].key, structuredClone(row.length === 1 ? row[0] : row))
        }
    })
    const load = () => new VectorRows('room', [...disk.values()], save)
    return { load, save, disk }
}

describe('batched vector storage', () => {
    it('reads the original individual keys and can remove them with a batch', async () => {
        const [a,b,c,d] = [1,2,3,4].map(doc)
        const { load, disk, save } = store([a])
        await load().add([b,c,d])
        expect(disk.size).toBe(2)
        const index = load()
        expect(index.docs.size).toBe(4)
        expect(await index.remove([a.key, c.key, c.key])).toBe(2)
        expect(save).toHaveBeenLastCalledWith('room', [[b,d]], [a.key, b.key])
        expect([...load().docs.values()]).toEqual([b,d])
        expect(await index.remove([b.key, d.key])).toBe(2)
        expect(disk.size).toBe(0)
    })

    it('re-keys survivors before reusing the first key for an edited message', async () => {
        const [a,b,c,d] = [1,2,3,4].map(doc)
        const { load, disk } = store()
        const index = load()
        await index.add([a,b,c])
        await index.remove([a.key])
        const edited = { ...a, stamp: doc(12).stamp }
        await index.add([edited, d])
        expect([...disk.keys()]).toEqual([b.key, a.key])
        const reopened = load()
        expect(await reopened.remove([d.key, b.key])).toBe(2)
        expect(reopened.docs.get(a.key)).toEqual(edited)
        expect(load().docs.get(c.key)).toEqual(c)
        expect(await reopened.remove([a.key])).toBe(1)
        expect([...load().docs.values()]).toEqual([c])
    })

    it('keeps the previous directory until a transaction commits', async () => {
        const { load, save } = store()
        const [a,b,c] = [1,2,3].map(doc)
        const index = load()
        await index.add([a,b])
        save.mockRejectedValueOnce(Error('quota'))
        await expect(index.remove([a.key])).rejects.toThrow('quota')
        expect([...index.docs.values()]).toEqual([a,b])
        expect(await index.remove([a.key])).toBe(1)
        save.mockRejectedValueOnce(Error('storage'))
        await expect(index.add([c])).rejects.toThrow('storage')
        expect([...index.docs.values()]).toEqual([b])
        expect([...load().docs.values()]).toEqual([b])
    })

    it('rejects ambiguous writes and skips damaged or oversized records', async () => {
        const { save } = store()
        const oversized = Array.from({ length: maxDocumentsPerBatch + 1 }, (_, i) => doc(i + 20))
        const a = doc(1), b = doc(2)
        const index = new VectorRows('room', [a, [b, null], oversized], save)
        expect([...index.docs.values()]).toEqual([a])
        await expect(index.add([a])).rejects.toThrow('index')
        await expect(index.add([b,b])).rejects.toThrow('index')
        await expect(index.add(oversized)).rejects.toThrow('index')
        expect(save).not.toHaveBeenCalled()
    })
})
