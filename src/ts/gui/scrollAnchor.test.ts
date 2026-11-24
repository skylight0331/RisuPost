import { describe, expect, it } from 'vitest'
import {
    correctionFor,
    distanceFromBottom,
    isScrollAnchorSuspended,
    isScrollgodPluginActive,
    isUserScrolling,
    NEAR_BOTTOM_PX,
    pickTopEdgeIndex,
    skipReason,
    snapshotConsistent,
    snapshotCurrent,
    suspendScrollAnchor,
} from './scrollAnchor'

// Column-reverse list: DOM index 0 is the newest (visually lowest) message.
// heights[i] stacked bottom→top from `bottom`.
function bottomsOf(heights: number[], bottom: number) {
    const out: number[] = []
    let y = bottom
    for (const h of heights) { out.push(y); y -= h }
    return out
}

describe('pickTopEdgeIndex', () => {
    it('picks the message straddling the top edge', () => {
        // bottoms: 1000, 800, 500, 100, -300 (tops: 800, 500, 100, -300, -700)
        const b = bottomsOf([200, 300, 400, 400, 400], 1000)
        expect(pickTopEdgeIndex(b.length, (i) => b[i], 0)).toBe(3) // spans -300..100
    })
    it('picks the first fully visible one when an edge falls between messages', () => {
        const b = bottomsOf([200, 300, 400], 1000) // tops 800, 500, 100
        expect(pickTopEdgeIndex(b.length, (i) => b[i], 100)).toBe(2) // top exactly on the edge
        expect(pickTopEdgeIndex(b.length, (i) => b[i], 50)).toBe(2)  // gap above the oldest: first fully visible
    })
    it('returns -1 when everything is above the edge', () => {
        const b = bottomsOf([100, 100], -50)
        expect(pickTopEdgeIndex(b.length, (i) => b[i], 0)).toBe(-1)
    })
    it('returns the oldest when all are below the edge', () => {
        const b = bottomsOf([100, 100, 100], 900)
        expect(pickTopEdgeIndex(b.length, (i) => b[i], 0)).toBe(2)
    })
    it('handles empty lists and zero-height entries', () => {
        expect(pickTopEdgeIndex(0, () => 0, 0)).toBe(-1)
        const b = bottomsOf([100, 0, 0, 100], 150) // bottoms 150, 50, 50, 50
        expect(pickTopEdgeIndex(b.length, (i) => b[i], 0)).toBe(3)
    })
})

describe('pickTopEdgeIndex boundary', () => {
    it('a message whose bottom sits exactly on the edge is not picked', () => {
        const b = [500, 100, 0]
        expect(pickTopEdgeIndex(b.length, (i) => b[i], 100)).toBe(0)
    })
})

describe('distanceFromBottom', () => {
    it('modern engines: negative scrollTop counts up from the bottom', () => {
        expect(distanceFromBottom(0, 5000, 800)).toBe(0)
        expect(distanceFromBottom(-1234, 5000, 800)).toBe(1234)
    })
    it('legacy engines: positive scrollTop with the bottom at max', () => {
        expect(distanceFromBottom(4200, 5000, 800)).toBe(0)
        expect(distanceFromBottom(1000, 5000, 800)).toBe(3200)
    })
})

describe('correctionFor', () => {
    it('returns how far the anchor moved, ignoring sub-pixel noise', () => {
        expect(correctionFor(120, 120.4)).toBe(0)
        expect(correctionFor(120, -647)).toBe(-767) // reading message grew upward
        expect(correctionFor(120, 574)).toBe(454)
    })
})

describe('isUserScrolling', () => {
    it('touch, scrollbar drag, or a recent input window', () => {
        expect(isUserScrolling({ touching: true, dragging: false, userScrollUntil: 0 }, 10)).toBe(true)
        expect(isUserScrolling({ touching: false, dragging: true, userScrollUntil: 0 }, 10)).toBe(true)
        expect(isUserScrolling({ touching: false, dragging: false, userScrollUntil: 100 }, 99)).toBe(true)
        expect(isUserScrolling({ touching: false, dragging: false, userScrollUntil: 100 }, 100)).toBe(false)
    })
})

describe('skipReason', () => {
    const base = { enabled: true, suspended: false, userScrolling: false, hasSnapshot: true, distanceFromBottom: 2000, sameChat: true }
    it('corrects in the plain case', () => {
        expect(skipReason(base)).toBeNull()
    })
    it('skips in each excluded situation', () => {
        expect(skipReason({ ...base, enabled: false })).toBe('disabled')
        expect(skipReason({ ...base, sameChat: false })).toBe('chat-changed')
        expect(skipReason({ ...base, suspended: true })).toBe('suspended')
        expect(skipReason({ ...base, userScrolling: true })).toBe('user')
        expect(skipReason({ ...base, hasSnapshot: false })).toBe('no-anchor')
        expect(skipReason({ ...base, distanceFromBottom: NEAR_BOTTOM_PX - 1 })).toBe('bottom')
        expect(skipReason({ ...base, distanceFromBottom: NEAR_BOTTOM_PX })).toBeNull()
    })
})

describe('snapshotConsistent', () => {
    const base = { snapClientHeight: 800, clientHeight: 800, snapScrollHeight: 9000, scrollHeight: 9420, snapScrollTop: -3000, scrollTop: -3000, observedDelta: 420 }
    it('accepts a snapshot when only the observed elements changed', () => {
        expect(snapshotConsistent(base)).toBe(true)
    })
    it('rejects it when something else changed too', () => {
        expect(snapshotConsistent({ ...base, scrollHeight: 9520 })).toBe(false) // an unwatched element grew 100px meanwhile
        expect(snapshotConsistent({ ...base, clientHeight: 700 })).toBe(false)  // viewport resized
        expect(snapshotConsistent({ ...base, scrollTop: -3080 })).toBe(false)   // scrolled since (event not seen yet)
    })
})

describe('snapshotCurrent', () => {
    const base = { snapClientHeight: 800, clientHeight: 800, snapScrollTop: -3000, scrollTop: -3000 }
    it('is current until the list scrolls or the viewport resizes', () => {
        expect(snapshotCurrent(base)).toBe(true)
        expect(snapshotCurrent({ ...base, scrollTop: -3000.4 })).toBe(true)
        expect(snapshotCurrent({ ...base, scrollTop: -2920 })).toBe(false) // the scroll that just triggered "load older"
        expect(snapshotCurrent({ ...base, clientHeight: 500 })).toBe(false) // soft keyboard opened
    })
})

describe('isScrollgodPluginActive', () => {
    it('matches the enabled plugin by its @name', () => {
        expect(isScrollgodPluginActive([{ name: 'scrollgod', enabled: true }])).toBe(true)
        expect(isScrollgodPluginActive([{ name: ' ScrollGod ', enabled: true }])).toBe(true)
        expect(isScrollgodPluginActive([{ name: 'scrollgod', enabled: false }])).toBe(false)
        expect(isScrollgodPluginActive([{ name: 'scrollgod' }])).toBe(false)
        expect(isScrollgodPluginActive([{ name: 'cocktail', enabled: true }])).toBe(false)
        expect(isScrollgodPluginActive(undefined)).toBe(false)
    })
})

describe('suspendScrollAnchor', () => {
    it('nests and releases once per handle', () => {
        expect(isScrollAnchorSuspended()).toBe(false)
        const a = suspendScrollAnchor()
        const b = suspendScrollAnchor()
        a(); a()
        expect(isScrollAnchorSuspended()).toBe(true)
        b()
        expect(isScrollAnchorSuspended()).toBe(false)
    })
})
