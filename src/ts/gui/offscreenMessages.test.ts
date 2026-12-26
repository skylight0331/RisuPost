import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createOffscreenSkipper, hasPinnedContent, matchableSelector, revealMessage } from './offscreenMessages'

describe('matchableSelector', () => {
    it('drops pseudo-elements and state pseudo-classes, keeping the selector as broad', () => {
        expect(matchableSelector('.hud::before')).toBe('.hud')
        expect(matchableSelector('.a:hover > .b:after, .c')).toBe('.a > .b, .c')
        expect(matchableSelector('.x > ::marker')).toBe('.x > *')
        expect(matchableSelector('::before')).toBe('*')
        expect(matchableSelector('.tip:focus-visible')).toBe('.tip')
    })
})

describe('hasPinnedContent', () => {
    afterEach(() => { document.head.innerHTML = ''; document.body.innerHTML = '' })
    const message = (html: string) => {
        const el = document.createElement('div')
        el.className = 'chat-message-container'
        el.innerHTML = html
        document.body.appendChild(el)
        return el
    }
    const sheet = (css: string) => {
        const style = document.createElement('style')
        style.textContent = css
        document.head.appendChild(style)
    }

    it('finds inline fixed or sticky positioning (also -webkit-sticky)', () => {
        expect(hasPinnedContent(message('<p>text</p><div style="top:0; position : fixed">overlay</div>'))).toBe(true)
        expect(hasPinnedContent(message('<p style="position: sticky">h</p>'))).toBe(true)
        expect(hasPinnedContent(message('<p style="position:-webkit-sticky">h</p>'))).toBe(true)
        expect(hasPinnedContent(message('<p style="position: relative">h</p><span>fixed</span>'))).toBe(false)
    })
    it('finds content a stylesheet rule pins, also through a pseudo-element or a state selector', () => {
        sheet('.x-risu-hud { position: fixed; top: 0 } .x-risu-deco::before { content: ""; position: fixed } .x-risu-tip:hover { position: sticky }')
        expect(hasPinnedContent(message('<div class="x-risu-plain">a</div>'))).toBe(false)
        expect(hasPinnedContent(message('<div class="x-risu-hud">a</div>'))).toBe(true)
        expect(hasPinnedContent(message('<div class="x-risu-deco">a</div>'))).toBe(true)
        expect(hasPinnedContent(message('<div class="x-risu-tip">a</div>'))).toBe(true)
    })
    it('queries repeated HUD selectors once and notices same-length replacements immediately', () => {
        const el = message('<div class="b-hud"></div>')
        for (let i = 0; i < 40; i++) sheet('.a-hud { position: absolute }')
        const queries = vi.spyOn(el, 'querySelectorAll')
        expect(hasPinnedContent(el)).toBe(false)
        expect(queries.mock.calls.filter(([s]) => s === '.a-hud')).toHaveLength(1)
        document.head.firstElementChild?.remove()
        sheet('.b-hud { position: absolute }')
        expect(hasPinnedContent(el)).toBe(true)
    })
    it('absolute content: fine with a positioned ancestor inside the message, pinned without one', () => {
        expect(hasPinnedContent(message('<div style="position:relative"><span style="position:absolute;top:0">badge</span></div>'))).toBe(false)
        expect(hasPinnedContent(message('<div><span style="position:absolute;top:0">deco</span></div>'))).toBe(true)
        sheet('.x-risu-corner { position: absolute; right: 0 } .x-risu-box { position: relative }')
        expect(hasPinnedContent(message('<div class="x-risu-box"><i class="x-risu-corner">*</i></div>'))).toBe(false)
        expect(hasPinnedContent(message('<div><i class="x-risu-corner">*</i></div>'))).toBe(true)
    })
})

describe('createOffscreenSkipper', () => {
    type IOEntry = { target: Element, isIntersecting: boolean, boundingClientRect: { height: number } }
    type ROEntry = { target: Element, borderBoxSize: { blockSize: number }[] }
    let fireIO: ((entries: IOEntry[]) => void) | null = null
    let fireRO: ((entries: ROEntry[]) => void) | null = null
    const observed = new Set<Element>()
    class FakeIO {
        constructor(cb: (entries: IOEntry[]) => void) { fireIO = cb }
        observe(el: Element) { observed.add(el) }
        unobserve(el: Element) { observed.delete(el) }
        disconnect() { observed.clear() }
    }
    class FakeRO {
        constructor(cb: (entries: ROEntry[]) => void) { fireRO = cb }
        observe() {}
        unobserve() {}
        disconnect() {}
    }
    let t = 0
    const now = () => t
    beforeEach(() => {
        vi.useFakeTimers()
        vi.stubGlobal('IntersectionObserver', FakeIO)
        vi.stubGlobal('ResizeObserver', FakeRO)
        t = 0
    })
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); fireIO = fireRO = null; observed.clear(); document.body.innerHTML = '' })

    const size = (el: Element, h: number) => fireRO!([{ target: el, borderBoxSize: [{ blockSize: h }] }])
    const far = (el: Element) => fireIO!([{ target: el, isIntersecting: false, boundingClientRect: { height: 1 } }])
    const nearBy = (el: Element) => fireIO!([{ target: el, isIntersecting: true, boundingClientRect: { height: 1 } }])
    const skipped = (el: Element) => el.hasAttribute('data-offscreen-skip')
    const list = (n: number) => {
        const scroller = document.createElement('div')
        const body = document.createElement('div')
        scroller.appendChild(body)
        document.body.appendChild(scroller)
        const items = Array.from({ length: n }, (_, i) => {
            const el = document.createElement('div')
            el.className = 'chat-message-container'
            el.dataset.i = String(i)
            body.appendChild(el) // DOM order: newest first (column-reverse)
            return el
        })
        return { scroller, items }
    }

    it('skips a far container only once its content came in and held still, at that height', () => {
        const { scroller, items: [el] } = list(1)
        const s = createOffscreenSkipper({ scroller, mode: 'measured', now })
        s.observe(el)
        size(el, 40)            // mounted, body not rendered yet
        far(el)
        expect(skipped(el)).toBe(false)
        t = 50; size(el, 812.4) // body rendered
        t = 400; vi.advanceTimersByTime(400)
        expect(skipped(el)).toBe(true)
        expect(el.style.getPropertyValue('contain-intrinsic-block-size')).toBe('auto 812.4px')
        nearBy(el)
        expect(skipped(el)).toBe(false)
        s.destroy()
    })

    it('never skips the newest message, and lets the former newest be skipped', () => {
        const { scroller, items: [a, b] } = list(2)
        const s = createOffscreenSkipper({ scroller, mode: 'measured', now })
        s.observe(a); s.observe(b)
        size(a, 10); size(b, 10); t = 10; size(a, 900); size(b, 700)
        s.setNewest(a)
        t = 2000
        far(a); far(b)
        expect(skipped(a)).toBe(false)
        expect(skipped(b)).toBe(true)
        s.setNewest(b)          // a new message arrived; b is newest now
        expect(skipped(b)).toBe(false)
        s.destroy()
    })

    it('starts far-mounted containers skipped with an estimate; never skips pinned content', () => {
        const { scroller, items: [farEl, pinnedEl] } = list(2)
        pinnedEl.innerHTML = '<div style="position:fixed">x</div>'
        const s = createOffscreenSkipper({ scroller, mode: 'estimate', now })
        s.observe(farEl, true)
        s.observe(pinnedEl, false)
        expect(farEl.style.getPropertyValue('content-visibility')).toBe('auto')
        size(pinnedEl, 300); t = 2000
        far(pinnedEl)
        expect(skipped(pinnedEl)).toBe(false)
        s.unobserve(farEl)
        expect(observed.has(farEl)).toBe(false)
        s.destroy()
    })

    it('a re-mounted container takes over the skipped state and stored height of the one it replaces', () => {
        const { scroller, items: [old, fresh, keptNear, fresh2] } = list(4)
        const s = createOffscreenSkipper({ scroller, mode: 'measured', now })
        s.observe(old); s.observe(keptNear)
        size(old, 10); t = 5; size(old, 2400); t = 2000
        far(old)
        expect(skipped(old)).toBe(true)
        s.observe(fresh, false, old)
        expect(fresh.style.getPropertyValue('contain-intrinsic-block-size')).toBe('auto 2400px')
        s.observe(fresh2, false, keptNear) // the replaced one was not skipped: neither is the new one
        expect(skipped(fresh2)).toBe(false)
        s.destroy()
    })

    it('a container skipped at an estimate hands the estimate over too', () => {
        const { scroller, items: [old, fresh] } = list(2)
        const s = createOffscreenSkipper({ scroller, mode: 'estimate', now })
        s.observe(old, true)
        s.observe(fresh, false, old)
        expect(fresh.style.getPropertyValue('contain-intrinsic-block-size')).toBe('auto 600px')
        s.destroy()
    })

    it('revealMessage holds the target, neighbours and the messages below it out of skipping until released', () => {
        const { scroller, items } = list(8)
        const s = createOffscreenSkipper({ scroller, mode: 'estimate', now })
        items.forEach((el) => s.observe(el, true))
        expect(items.every(skipped)).toBe(true)
        const target = items[5]
        const release = revealMessage(target, { around: 1, belowPx: 1000 })
        // target, one older (6), and newer ones below it (4, then 3: 2 × 600 estimate ≥ 1000)
        expect([3, 4, 5, 6].map((i) => skipped(items[i]))).toEqual([false, false, false, false])
        expect(skipped(items[7])).toBe(true)
        expect(skipped(items[0])).toBe(true)
        t = 5000
        far(target)              // the observer may not skip a held message
        expect(skipped(target)).toBe(false)
        observed.clear()
        release()
        expect(observed.has(target)).toBe(true) // handed back to the observer
        s.destroy()
    })

    it('does nothing when off', () => {
        const { scroller, items: [el] } = list(1)
        const s = createOffscreenSkipper({ scroller, mode: 'off' })
        s.observe(el, true)
        expect(observed.size).toBe(0)
        expect(skipped(el)).toBe(false)
    })
})
