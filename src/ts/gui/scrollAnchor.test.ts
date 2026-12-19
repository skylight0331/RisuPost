import { describe, expect, it } from 'vitest'
import {
    correctionFor,
    createScrollAnchorKeeper,
    distanceFromBottom,
    isScrollAnchorSuspended,
    isScrollgodPluginActive,
    isUserScrolling,
    MESSAGE_KEY_ATTR,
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
    it('accepts recovery when a short chat transiently collapsed to clientHeight', () => {
        // Content collapsed to 400px inside an 800px viewport (scrollHeight clamped to 800),
        // then expanded by +2380px to 2780px (dh = 1980 <= 2380).
        expect(snapshotConsistent({
            snapClientHeight: 800,
            clientHeight: 800,
            snapScrollHeight: 800,
            scrollHeight: 2780,
            snapScrollTop: 0,
            scrollTop: 0,
            observedDelta: 2380,
        })).toBe(true)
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

describe('createScrollAnchorKeeper collapse-and-clamp recovery', () => {
    it('holds the pre-collapse anchor across clamp at scrollTop=0 and intermediate resizes until async content restores', () => {
        // Simulate a column-reverse scroller (viewport height 800) with two messages:
        // child[0] = newest streaming message (starts at 2500px), child[1] = previous message (400px).
        // User scrolled up to scrollTop = -1400 so child[1] straddles the top edge.
        let roCb: ResizeObserverCallback | null = null
        const prevRO = globalThis.ResizeObserver
        class MockRO {
            constructor(cb: ResizeObserverCallback) { roCb = cb }
            observe() {}
            unobserve() {}
            disconnect() {}
        }
        globalThis.ResizeObserver = MockRO as unknown as typeof ResizeObserver

        try {
            const scroller = document.createElement('div')
            const body = document.createElement('div')
            const msg0 = document.createElement('div')
            msg0.setAttribute(MESSAGE_KEY_ATTR, 'id:stream-1')
            const msg1 = document.createElement('div')
            msg1.setAttribute(MESSAGE_KEY_ATTR, 'id:prev-0')
            body.append(msg0, msg1)
            scroller.append(body)

            const clientHeight = 800
            let h0 = 2500
            const h1 = 400
            let scrollTop = -1400
            const scrollHeight = () => Math.max(clientHeight, h0 + h1)
            const clampScroll = (v: number) => {
                const min = -Math.max(0, scrollHeight() - clientHeight)
                return Math.max(min, Math.min(0, v))
            }

            Object.defineProperty(scroller, 'clientHeight', { get: () => clientHeight, configurable: true })
            Object.defineProperty(scroller, 'scrollHeight', { get: scrollHeight, configurable: true })
            Object.defineProperty(scroller, 'scrollTop', {
                get: () => scrollTop,
                set: (v: number) => { scrollTop = clampScroll(v) },
                configurable: true,
            })
            scroller.getBoundingClientRect = () => ({ top: 0, bottom: clientHeight, height: clientHeight } as DOMRect)
            // In column-reverse, msg0 sits at bottom (clientY = clientHeight - scrollTop)
            msg0.getBoundingClientRect = () => {
                const bottom = clientHeight - scrollTop
                return { top: bottom - h0, bottom, height: h0 } as DOMRect
            }
            msg1.getBoundingClientRect = () => {
                const bottom = clientHeight - scrollTop - h0
                return { top: bottom - h1, bottom, height: h1 } as DOMRect
            }

            let t = 100
            const keeper = createScrollAnchorKeeper({ scroller, body, isEnabled: () => true, now: () => t })
            keeper.observe(msg0)
            keeper.observe(msg1)

            // 1. Initial settled snapshot before streaming finishes
            keeper.beforeMutation()
            const targetMsg1TopBefore = msg1.getBoundingClientRect().top // -700

            // 2. Streaming message transiently collapses 2500 -> 120 (browser clamps scrollTop -> 0)
            h0 = 120
            scrollTop = clampScroll(scrollTop)
            keeper.afterMutation({ sameChat: true })
            expect(scrollTop).toBe(0) // clamped while collapsed

            // 3. Intermediate partial resize (e.g. avatar/spinner loads, 120 -> 200): STILL clamped at 0.
            // Must NOT overwrite the held anchor with distance = 0!
            t += 20
            h0 = 200
            roCb?.([{ target: msg0, borderBoxSize: [{ blockSize: h0 }] } as unknown as ResizeObserverEntry], {} as ResizeObserver)
            expect(scrollTop).toBe(0)

            // 4. Async markdown finishes rendering (200 -> 2500): must restore exact pre-collapse reading position!
            t += 30
            h0 = 2500
            roCb?.([{ target: msg0, borderBoxSize: [{ blockSize: h0 }] } as unknown as ResizeObserverEntry], {} as ResizeObserver)
            expect(scrollTop).toBe(-1400)
            expect(msg1.getBoundingClientRect().top).toBe(targetMsg1TopBefore)

            keeper.destroy()
        } finally {
            globalThis.ResizeObserver = prevRO
        }
    })

    it('expires held snapshot after HOLD_WINDOW_MS without extending deadline on intermediate resizes, and cancels hold on programmatic scroll', () => {
        let roCb: ResizeObserverCallback | null = null
        const prevRO = globalThis.ResizeObserver
        class MockRO {
            constructor(cb: ResizeObserverCallback) { roCb = cb }
            observe() {}
            unobserve() {}
            disconnect() {}
        }
        globalThis.ResizeObserver = MockRO as unknown as typeof ResizeObserver

        try {
            const scroller = document.createElement('div')
            const body = document.createElement('div')
            const msg0 = document.createElement('div')
            msg0.setAttribute(MESSAGE_KEY_ATTR, 'id:stream-1')
            const msg1 = document.createElement('div')
            msg1.setAttribute(MESSAGE_KEY_ATTR, 'id:prev-0')
            body.append(msg0, msg1)
            scroller.append(body)

            const clientHeight = 800
            let h0 = 2500
            const h1 = 400
            let scrollTop = -1400
            const scrollHeight = () => Math.max(clientHeight, h0 + h1)
            const clampScroll = (v: number) => {
                const min = -Math.max(0, scrollHeight() - clientHeight)
                return Math.max(min, Math.min(0, v))
            }

            Object.defineProperty(scroller, 'clientHeight', { get: () => clientHeight, configurable: true })
            Object.defineProperty(scroller, 'scrollHeight', { get: scrollHeight, configurable: true })
            Object.defineProperty(scroller, 'scrollTop', {
                get: () => scrollTop,
                set: (v: number) => { scrollTop = clampScroll(v) },
                configurable: true,
            })
            scroller.getBoundingClientRect = () => ({ top: 0, bottom: clientHeight, height: clientHeight } as DOMRect)
            msg0.getBoundingClientRect = () => {
                const bottom = clientHeight - scrollTop
                return { top: bottom - h0, bottom, height: h0 } as DOMRect
            }
            msg1.getBoundingClientRect = () => {
                const bottom = clientHeight - scrollTop - h0
                return { top: bottom - h1, bottom, height: h1 } as DOMRect
            }

            let t = 100
            const keeper = createScrollAnchorKeeper({ scroller, body, isEnabled: () => true, now: () => t })
            keeper.observe(msg0)
            keeper.observe(msg1)

            // 1. Snapshot at scrollTop = -1400, then collapse to hold.
            keeper.beforeMutation()
            h0 = 120
            scrollTop = clampScroll(scrollTop)
            keeper.afterMutation({ sameChat: true })
            expect(scrollTop).toBe(0)

            // 2. Repeated intermediate resizes at +1500ms and +2600ms: deadline must NOT extend past t=100+2500=2600!
            t = 1600
            h0 = 180
            roCb?.([{ target: msg0, borderBoxSize: [{ blockSize: h0 }] } as unknown as ResizeObserverEntry], {} as ResizeObserver)
            expect(scrollTop).toBe(0)

            // Now past the original deadline (t=2700 > 2600): hold is expired, so late expansion must NOT yank scrollTop back to -1400.
            t = 2700
            h0 = 2500
            roCb?.([{ target: msg0, borderBoxSize: [{ blockSize: h0 }] } as unknown as ResizeObserverEntry], {} as ResizeObserver)
            expect(scrollTop).toBe(0)

            // 3. Programmatic jump without shrink cancels an active hold immediately.
            scrollTop = -1400
            keeper.refresh()
            // Simulate a replaced-node hold (e.g., remounted message with same height, not shrunk)
            const msg1Replacement = document.createElement('div')
            msg1Replacement.setAttribute(MESSAGE_KEY_ATTR, 'id:prev-0')
            msg1Replacement.getBoundingClientRect = msg1.getBoundingClientRect
            body.replaceChild(msg1Replacement, msg1)
            keeper.afterMutation({ sameChat: true })
            // Programmatic jump to bottom while scrollHeight did NOT shrink
            scrollTop = 0
            scroller.dispatchEvent(new Event('scroll'))
            // Subsequent resize must NOT snap back to -1400 because programmatic scroll cancelled the hold
            t += 50
            h0 = 2550
            roCb?.([{ target: msg0, borderBoxSize: [{ blockSize: h0 }] } as unknown as ResizeObserverEntry], {} as ResizeObserver)
            expect(scrollTop).toBe(0)

            keeper.destroy()
        } finally {
            globalThis.ResizeObserver = prevRO
        }
    })
})
