import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    _activeHoldCount,
    _resetHoldsForTest,
    HOLD_MAX_MS,
    HOLD_SETTLE_MS,
    holdHeightWhileRerendering,
    holdTarget,
    shouldRelease,
} from './bodyHeightHold'

describe('shouldRelease', () => {
    const base = { natural: 0, held: 1000, elapsed: 50, stableFor: 0, pendingImages: false }
    it('holds while the new body is still empty or growing', () => {
        expect(shouldRelease(base)).toBe(false)
        expect(shouldRelease({ ...base, natural: 600, stableFor: 100 })).toBe(false)
    })
    it('releases once the content caught up (or grew past)', () => {
        expect(shouldRelease({ ...base, natural: 999.5 })).toBe(true)
        expect(shouldRelease({ ...base, natural: 1400 })).toBe(true)
    })
    it('releases a body that settled shorter', () => {
        expect(shouldRelease({ ...base, natural: 600, stableFor: HOLD_SETTLE_MS })).toBe(true)
    })
    it('does not take an empty or image-loading body as settled', () => {
        expect(shouldRelease({ ...base, natural: 0, stableFor: HOLD_SETTLE_MS * 3 })).toBe(false)
        expect(shouldRelease({ ...base, natural: 600, stableFor: HOLD_SETTLE_MS * 3, pendingImages: true })).toBe(false)
    })
    it('always releases at the time limit', () => {
        expect(shouldRelease({ ...base, natural: 0, elapsed: HOLD_MAX_MS, pendingImages: true })).toBe(true)
    })
})

describe('holdTarget', () => {
    it('prefers the chat list message container', () => {
        const container = document.createElement('div')
        container.className = 'chat-message-container'
        const mid = document.createElement('div')
        const body = document.createElement('span')
        mid.appendChild(body)
        container.appendChild(mid)
        expect(holdTarget(body)).toBe(container)
    })
    it('falls back to the body parent (first message, bookmarks)', () => {
        const parent = document.createElement('div')
        const body = document.createElement('span')
        parent.appendChild(body)
        expect(holdTarget(body)).toBe(parent)
    })
})

describe('holdHeightWhileRerendering', () => {
    afterEach(() => {
        _resetHoldsForTest()
        document.body.innerHTML = ''
        vi.restoreAllMocks()
    })

    function setup(height: number) {
        const container = document.createElement('div')
        container.className = 'chat-message-container'
        container.style.minHeight = '12px'
        const body = document.createElement('span')
        container.appendChild(body)
        document.body.appendChild(container)
        vi.spyOn(container, 'getBoundingClientRect').mockReturnValue({ height, top: 0, bottom: height, left: 0, right: 100, width: 100, x: 0, y: 0, toJSON() {} } as DOMRect)
        return { container, body }
    }

    it('pins the container at its current height', () => {
        const { container, body } = setup(840)
        holdHeightWhileRerendering(body)
        expect(container.style.minHeight).toBe('840px')
        expect(_activeHoldCount()).toBe(1)
    })

    it('a second rebuild before release keeps the original height and the previous style', async () => {
        const { container, body } = setup(840)
        holdHeightWhileRerendering(body)
        ;(container.getBoundingClientRect as any).mockReturnValue({ height: 30, top: 0, bottom: 30 } as DOMRect)
        holdHeightWhileRerendering(body)
        expect(container.style.minHeight).toBe('840px')
        expect(_activeHoldCount()).toBe(1)
    })

    it('ignores detached or zero-height bodies', () => {
        const loose = document.createElement('span')
        holdHeightWhileRerendering(loose)
        const { body } = setup(0)
        holdHeightWhileRerendering(body)
        expect(_activeHoldCount()).toBe(0)
    })

    it('restores the previous min-height on release', async () => {
        const { container, body } = setup(840)
        const range = { selectNodeContents: () => {}, getBoundingClientRect: () => ({ top: 0, bottom: 900, height: 900, width: 100 }) }
        vi.spyOn(document, 'createRange').mockReturnValue(range as unknown as Range)
        holdHeightWhileRerendering(body)
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))
        expect(_activeHoldCount()).toBe(0)
        expect(container.style.minHeight).toBe('12px')
    })
})
