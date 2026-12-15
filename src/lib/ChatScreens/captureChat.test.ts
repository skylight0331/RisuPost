import { expect, test } from 'vitest'
import { captureEnd, imagePageSize } from './captureChat'

test('capture batches bound both characters and nodes and do not skip oversized turns', () => {
    const rows = [30001, 30000, 100, 80000, ...new Array(13).fill(1)].map(n => ({ data: 'x'.repeat(n) }))
    const ends: number[] = []
    for (let start = 0; start < rows.length;) {
        const end = captureEnd(rows, start, rows.length)
        expect(end).toBeGreaterThan(start)
        ends.push(end)
        start = end
    }
    expect(ends).toEqual([1, 3, 4, 16, 17])
    expect(captureEnd([], 0, 0)).toBe(0)
    for (const w of [320, 820, 1500, 3840]) {
        const p = imagePageSize(w, 3)
        expect(p.width * p.height).toBeLessThanOrEqual(6_000_000)
        expect(p.height).toBeLessThanOrEqual(8192)
    }
})
