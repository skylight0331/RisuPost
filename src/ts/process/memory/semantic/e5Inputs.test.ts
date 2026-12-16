import { describe, expect, it } from 'vitest'
import { dimensions } from './documents'
import { batchEnd, e5Inputs, meanPool } from './e5Inputs'

describe('pinned E5 model input', () => {
    it('keeps long text out of six-item batches at a size boundary', () => {
        const rows = [1, 4, 15, 72, 80, 85, 94, 100, 350, 810].map(n => ({ tokens: new Int32Array(n) }))
        expect(batchEnd(rows, 0)).toBe(6)
        expect(batchEnd(rows, 6)).toBe(7)
        expect(batchEnd(rows, 7)).toBe(9)
        expect(batchEnd(rows, 9)).toBe(10)
    })

    it('adds the XLM-R boundaries and masks padding independently per row', () => {
        const { ids, mask, width, lengths } = e5Inputs([Int32Array.of(41, 1294, 12), Int32Array.of(46692)])
        expect(width).toBe(5)
        expect(lengths).toEqual([5, 3])
        expect([...ids]).toEqual([0n, 41n, 1294n, 12n, 2n, 0n, 46692n, 2n, 1n, 1n])
        expect([...mask]).toEqual([1n, 1n, 1n, 1n, 1n, 1n, 1n, 1n, 0n, 0n])
    })

    it('retains the final separator when a query exceeds the context limit', () => {
        const { ids, mask, lengths, width } = e5Inputs([new Int32Array(1200).fill(5)])
        expect(lengths).toEqual([512])
        expect(width).toBe(512)
        expect(ids[510]).toBe(5n)
        expect(ids[511]).toBe(2n)
        expect(mask.every(v => v === 1n)).toBe(true)
    })

    it('pools only real tokens and normalizes each row independently', () => {
        const hidden = new Float32Array(dimensions * 6)
        hidden[0] = 3
        hidden[dimensions + 1] = 4
        hidden[2 * dimensions + 2] = 120
        hidden[3 * dimensions + 3] = -3
        hidden[4 * dimensions + 3] = 2
        hidden[5 * dimensions + 3] = 2
        const vectors = meanPool(hidden, [2, 3], 3)
        expect(vectors.length).toBe(dimensions * 2)
        expect(vectors[0]).toBeCloseTo(.6)
        expect(vectors[1]).toBeCloseTo(.8)
        expect(vectors[2]).toBe(0)
        expect(vectors[dimensions + 3]).toBe(1)
        expect(() => meanPool(hidden, [2], 3)).toThrow('model')
        expect(() => meanPool(hidden, [2, 4], 3)).toThrow('model')
        hidden[0] = NaN
        expect(() => meanPool(hidden, [2, 3], 3)).toThrow('model')
    })
})
