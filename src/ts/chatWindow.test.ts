import { describe, expect, it } from 'vitest'
import { focusWindow, latestWindow, messageRange, pageWindow } from './chatWindow'

describe('long chat windows', () => {
    it('centers jumps at stable indices regardless of distance, including the greeting', () => {
        for (const total of [0, 1, 19, 5000, 1_000_000]) {
            for (const target of [-1, 0, 3, Math.floor(total / 2), total - 2, total - 1]) {
                if (target >= total || target < -1) continue
                const r = messageRange(total, focusWindow(total, target))
                expect(r.start).toBeLessThanOrEqual(Math.max(0, target))
                expect(r.end).toBeGreaterThan(target)
                expect(r.end).toBeLessThanOrEqual(total)
                expect(r.end - r.start).toBeLessThanOrEqual(31)
            }
        }
    })

    it('can read to the beginning and back, with overlap and bounded mounts', () => {
        for (const page of [1, 15, 200_000]) {
            let view = latestWindow(30)
            for (const direction of ['older', 'newer'] as const) {
                let steps = 0
                for (;;) {
                    const a = messageRange(800, view)
                    const next = pageWindow(800, view, page, direction)
                    if (next === view) break
                    expect(++steps).toBeLessThan(800)
                    const b = messageRange(800, next)
                    expect(b.end - b.start).toBeLessThanOrEqual(96)
                    expect(Math.min(a.end, b.end)).toBeGreaterThan(Math.max(a.start, b.start))
                    if (direction === 'older') expect(b.start).toBeLessThan(a.start)
                    else expect(b.end).toBeGreaterThan(a.end)
                    view = next
                }
                const r = messageRange(800, view)
                if (direction === 'older') expect(r.start).toBe(0)
                else expect(view.end).toBeNull()
            }
        }
    })

    it('tracks the live tail, keeps a historical window steady and tolerates deletions', () => {
        const view = focusWindow(5000, 250)
        expect(messageRange(5001, view)).toEqual(messageRange(5000, view))
        expect(messageRange(5001, latestWindow(30))).toEqual({start: 4971, end: 5001})
        expect(messageRange(12, view)).toEqual({start: 0, end: 12})
        expect(messageRange(9000, latestWindow(1_000_000))).toEqual({start: 8760, end: 9000})
    })
})
