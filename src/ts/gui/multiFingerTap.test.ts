import { describe, expect, it } from 'vitest'
import { createTapTracker, judgeMultiFingerTap, TAP_LIMITS, type TapGesture } from './multiFingerTap'

const p = (id: number, x = 100 + id * 40, y = 300) => ({ id, x, y })

function fingers(n: number, opts: { downs?: number[], ups?: number[], moves?: number[] } = {}): TapGesture['fingers'] {
    return Array.from({ length: n }, (_, i) => ({
        downAt: opts.downs?.[i] ?? 0,
        upAt: opts.ups?.[i] ?? 100,
        maxMove: opts.moves?.[i] ?? 0,
    }))
}

describe('judgeMultiFingerTap', () => {
    it('recognizes clean 2, 3 and 4 finger taps', () => {
        for (const n of [2, 3, 4]) {
            expect(judgeMultiFingerTap({ fingers: fingers(n), overlapBroken: false, cancelled: false })).toBe(n)
        }
    })

    it('ignores one finger and five or more', () => {
        expect(judgeMultiFingerTap({ fingers: fingers(1), overlapBroken: false, cancelled: false })).toBeNull()
        expect(judgeMultiFingerTap({ fingers: fingers(5), overlapBroken: false, cancelled: false })).toBeNull()
    })

    it('rejects movement past the slop (pinch, two-finger scroll)', () => {
        const g = { fingers: fingers(2, { moves: [3, TAP_LIMITS.maxMovePx + 1] }), overlapBroken: false, cancelled: false }
        expect(judgeMultiFingerTap(g)).toBeNull()
        const ok = { fingers: fingers(2, { moves: [TAP_LIMITS.maxMovePx, 2] }), overlapBroken: false, cancelled: false }
        expect(judgeMultiFingerTap(ok)).toBe(2)
    })

    it('rejects a long press', () => {
        const g = { fingers: fingers(2, { ups: [TAP_LIMITS.maxDurationMs + 1, TAP_LIMITS.maxDurationMs + 1] }), overlapBroken: false, cancelled: false }
        expect(judgeMultiFingerTap(g)).toBeNull()
    })

    it('requires the fingers to land and lift together', () => {
        const lateLand = { fingers: fingers(2, { downs: [0, TAP_LIMITS.maxLandSpreadMs + 1], ups: [200, 200] }), overlapBroken: false, cancelled: false }
        expect(judgeMultiFingerTap(lateLand)).toBeNull()
        const lateLift = { fingers: fingers(2, { ups: [50, 50 + TAP_LIMITS.maxLiftSpreadMs + 1] }), overlapBroken: false, cancelled: false }
        expect(judgeMultiFingerTap(lateLift)).toBeNull()
    })

    it('rejects fingers that were never all down at once', () => {
        const g = { fingers: fingers(2, { downs: [0, 60], ups: [40, 120] }), overlapBroken: false, cancelled: false }
        expect(judgeMultiFingerTap(g)).toBeNull()
    })

    it('rejects cancelled or rolling gestures', () => {
        expect(judgeMultiFingerTap({ fingers: fingers(2), overlapBroken: false, cancelled: true })).toBeNull()
        expect(judgeMultiFingerTap({ fingers: fingers(2), overlapBroken: true, cancelled: false })).toBeNull()
    })
})

describe('createTapTracker', () => {
    it('reports a three-finger tap once, on the last release', () => {
        const t = createTapTracker()
        t.down(0, [p(1)], 1)
        t.down(20, [p(2), p(3)], 3)
        t.move(60, [{ id: 2, x: 183, y: 302 }])
        expect(t.up(130, [p(1)], 2)).toBeNull()
        expect(t.up(150, [p(2), p(3)], 0)).toBe(3)
    })

    it('counts four fingers as four, not three', () => {
        const t = createTapTracker()
        t.down(0, [p(1), p(2), p(3)], 3)
        t.down(40, [p(4)], 4)
        expect(t.up(140, [p(1), p(2), p(3), p(4)], 0)).toBe(4)
    })

    it('does not fire for a pinch', () => {
        const t = createTapTracker()
        t.down(0, [p(1, 100, 300), p(2, 200, 300)], 2)
        t.move(50, [{ id: 1, x: 80, y: 300 }, { id: 2, x: 220, y: 300 }])
        expect(t.up(150, [{ id: 1, x: 80, y: 300 }, { id: 2, x: 220, y: 300 }], 0)).toBeNull()
    })

    it('does not fire when lifting far from the landing point', () => {
        const t = createTapTracker()
        t.down(0, [p(1, 100, 300), p(2, 200, 300)], 2)
        expect(t.up(100, [{ id: 1, x: 100, y: 330 }, { id: 2, x: 200, y: 330 }], 0)).toBeNull()
    })

    it('does not join quick single taps into a chord', () => {
        const t = createTapTracker()
        t.down(0, [p(1)], 1)
        expect(t.up(40, [p(1)], 0)).toBeNull()
        t.down(60, [p(2)], 1)
        expect(t.up(100, [p(2)], 0)).toBeNull()
    })

    it('voids the gesture on touchcancel and starts fresh afterwards', () => {
        const t = createTapTracker()
        t.down(0, [p(1), p(2)], 2)
        t.cancel()
        expect(t.up(80, [p(1), p(2)], 0)).toBeNull()
        t.down(500, [p(1), p(2)], 2)
        expect(t.up(580, [p(1), p(2)], 0)).toBe(2)
    })

    it('does not fire for a two-finger hold', () => {
        const t = createTapTracker()
        t.down(0, [p(1), p(2)], 2)
        expect(t.up(900, [p(1), p(2)], 0)).toBeNull()
    })
})
