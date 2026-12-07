import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { isMenuOpen, menuState, openMenu, resetMenuForTests } from './contextMenu.svelte'
import { contextMenu, isTouchHoldEvent, resetTouchStateForTests } from './contextMenuAction'
import { createHoldTracker, HOLD_MS, installTouchContextMenu, pointOnText, touchMenuHost } from './touchHold'

const item = (label: string, onSelect = () => {}) => ({ label, onSelect })

describe('createHoldTracker', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    function make(used = true) {
        const fired = vi.fn(() => used)
        const ended = vi.fn()
        return { t: createHoldTracker({ onFire: fired, onEnd: ended }), fired, ended }
    }

    test('one finger held still for 500 ms fires once, not before', () => {
        const { t, fired } = make()
        t.down(1, 100, 100, 1)
        vi.advanceTimersByTime(HOLD_MS - 1)
        expect(fired).not.toHaveBeenCalled()
        expect(t.phase).toBe('pending')
        vi.advanceTimersByTime(1)
        expect(fired).toHaveBeenCalledTimes(1)
        expect(t.phase).toBe('held')
    })

    test('a tremble within 10 px keeps it; more is a scroll or drag and cancels', () => {
        const { t, fired, ended } = make()
        t.down(1, 100, 100, 1)
        expect(t.move(1, 108, 92)).toBe('none')
        expect(t.move(1, 100, 111)).toBe('cancel')
        vi.advanceTimersByTime(HOLD_MS * 2)
        expect(fired).not.toHaveBeenCalled()
        expect(ended).toHaveBeenCalledTimes(1)
        expect(t.phase).toBe('idle')
    })

    test('a second finger (pinch, two-finger scroll) cancels; a press with two fingers never starts', () => {
        const { t, fired } = make()
        t.down(1, 100, 100, 1)
        t.down(2, 200, 200, 2)
        vi.advanceTimersByTime(HOLD_MS * 2)
        expect(fired).not.toHaveBeenCalled()
        t.down(3, 100, 100, 2)
        expect(t.phase).toBe('idle')
    })

    test('lifting early is a tap: no fire, no release', () => {
        const { t, fired } = make()
        t.down(1, 100, 100, 1)
        vi.advanceTimersByTime(HOLD_MS - 50)
        expect(t.up(1)).toBe('none')
        vi.advanceTimersByTime(HOLD_MS)
        expect(fired).not.toHaveBeenCalled()
    })

    test('after it fired: moving away is a drag, lifting is the release; other fingers are ignored', () => {
        const { t } = make()
        t.down(1, 100, 100, 1)
        vi.advanceTimersByTime(HOLD_MS)
        expect(t.move(7, 300, 300)).toBe('none')
        expect(t.up(7)).toBe('none')
        expect(t.move(1, 105, 105)).toBe('none')
        expect(t.up(1)).toBe('release')
        expect(t.phase).toBe('idle')
        t.down(1, 100, 100, 1)
        vi.advanceTimersByTime(HOLD_MS)
        expect(t.move(1, 100, 140)).toBe('drag')
    })

    test("the browser's long press first (Android): fires right away, once", () => {
        const { t, fired } = make()
        t.down(1, 100, 100, 1)
        vi.advanceTimersByTime(300)
        expect(t.fireNow()).toBe(true)
        expect(fired).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(HOLD_MS)
        expect(fired).toHaveBeenCalledTimes(1)
        expect(t.fireNow()).toBe(false)
    })

    test('nothing used it (no menu there): back to idle, the release is an ordinary one', () => {
        const { t, ended } = make(false)
        t.down(1, 100, 100, 1)
        vi.advanceTimersByTime(HOLD_MS)
        expect(t.phase).toBe('idle')
        expect(ended).toHaveBeenCalledTimes(1)
        expect(t.up(1)).toBe('none')
    })
})

describe('pointOnText', () => {
    function fakeDoc(hit: { node: Node, offset: number } | null, rects: { left: number, top: number, right: number, bottom: number }[]) {
        return {
            caretPositionFromPoint: () => hit ? { offsetNode: hit.node, offset: hit.offset } : null,
            createRange: () => ({ setStart() {}, setEnd() {}, getClientRects: () => rects }),
        } as unknown as Document
    }
    const text = document.createTextNode('ab cd')

    test('on a character: true; beside the text (the caret snaps to the nearest one): false', () => {
        expect(pointOnText(10, 10, fakeDoc({ node: text, offset: 1 }, [{ left: 5, top: 5, right: 15, bottom: 20 }]))).toBe(true)
        expect(pointOnText(80, 10, fakeDoc({ node: text, offset: 5 }, [{ left: 5, top: 5, right: 15, bottom: 20 }]))).toBe(false)
    })

    test('not a text node (an element, nothing): false; no caret API at all: true (keep the browser behavior)', () => {
        expect(pointOnText(10, 10, fakeDoc({ node: document.createElement('div'), offset: 0 }, [{ left: 0, top: 0, right: 99, bottom: 99 }]))).toBe(false)
        expect(pointOnText(10, 10, fakeDoc(null, []))).toBe(false)
        expect(pointOnText(10, 10, { createRange: () => null } as unknown as Document)).toBe(true)
    })
})

describe('long press on touch → the menu', () => {
    let remove: () => void
    let actions: { destroy(): void }[] = []

    beforeEach(() => {
        vi.useFakeTimers()
        resetTouchStateForTests()
        document.body.innerHTML = `
            <ul id="list">
                <li data-row="1" id="r1">One <input id="in"> <a id="link" href="https://example.invalid/">link</a></li>
                <li data-row="2" id="r2">Two</li>
            </ul>
            <div id="msg"><div class="head" id="head">Name</div><div class="body" id="body">Body text</div></div>
            <div id="plain">no menu here</div>
            <div id="trigger-list" data-touch-menu="on"><button id="trigger">T</button></div>`
        remove = installTouchContextMenu()
    })
    afterEach(() => {
        remove()
        for (const a of actions) a.destroy()
        actions = []
        resetMenuForTests()
        vi.useRealTimers()
    })

    function attach(el: HTMLElement, params: Parameters<typeof contextMenu>[1]) {
        const a = contextMenu(el, params)
        actions.push(a)
        return a
    }

    let nextId = 1
    function touchAt(target: Element, x: number, y: number, id: number) {
        return new Touch({ identifier: id, target, clientX: x, clientY: y })
    }
    /** One finger: down, optional moves, hold `ms`, up. Returns the touchend event. */
    function press(target: Element, opts: { x?: number, y?: number, ms?: number, moveTo?: { x: number, y: number }, lift?: boolean } = {}) {
        const id = nextId++
        const x = opts.x ?? 20, y = opts.y ?? 20
        const down = touchAt(target, x, y, id)
        target.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [down], changedTouches: [down] }))
        if (opts.moveTo) {
            const m = touchAt(target, opts.moveTo.x, opts.moveTo.y, id)
            target.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, cancelable: true, touches: [m], changedTouches: [m] }))
        }
        vi.advanceTimersByTime(opts.ms ?? HOLD_MS)
        if (opts.lift === false) return { id, end: null as TouchEvent | null }
        return { id, end: lift(target, id, opts.moveTo?.x ?? x, opts.moveTo?.y ?? y) }
    }
    function lift(target: Element, id: number, x: number, y: number) {
        const up = touchAt(target, x, y, id)
        const end = new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [up] })
        target.dispatchEvent(end)
        return end
    }

    test('a still finger opens the row menu while down, placed for touch; no contextmenu from the browser needed (iOS)', () => {
        const seen: string[] = []
        attach(document.getElementById('list')!, { itemSelector: '[data-row]', items: (el, e) => { seen.push(el.id + ':' + isTouchHoldEvent(e)); return [item('A')] } })
        const r2 = document.getElementById('r2')!
        const { id } = press(r2, { x: 40, y: 50, lift: false })
        expect(isMenuOpen()).toBe(true)
        expect(seen).toEqual(['r2:true'])
        expect(menuState.source).toBe('touch')
        expect(menuState.point).toEqual({ x: 40, y: 50 })
        expect(r2.getAttribute('data-context-open')).toBe('true')
        // While timed and held: no text selection / callout on the list.
        expect(document.getElementById('list')!.hasAttribute('data-touch-pressing')).toBe(true)
        const end = lift(r2, id, 40, 50)
        expect(end.defaultPrevented).toBe(true)
        expect(isMenuOpen()).toBe(true)
        expect(document.getElementById('list')!.hasAttribute('data-touch-pressing')).toBe(false)
    })

    test('the release does not click: a click near the finger right after is swallowed, one elsewhere is not', () => {
        attach(document.getElementById('list')!, { itemSelector: '[data-row]', items: () => [item('A')] })
        const clicks: string[] = []
        document.addEventListener('click', (e) => clicks.push((e.target as HTMLElement).id))
        const r1 = document.getElementById('r1')!
        press(r1, { x: 30, y: 30 })
        r1.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 32, clientY: 31 }))
        expect(clicks).toEqual([])
        document.getElementById('r2')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 200, clientY: 200 }))
        expect(clicks).toEqual(['r2'])
        // A new finger right after is a deliberate tap: its click goes through.
        press(r1, { x: 30, y: 30 })
        const t = touchAt(r1, 30, 30, 999)
        r1.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t], changedTouches: [t] }))
        r1.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], changedTouches: [t] }))
        r1.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 30, clientY: 30 }))
        expect(clicks).toEqual(['r2', 'r1'])
    })

    test('a tap, a scroll and a two-finger touch open nothing', () => {
        attach(document.getElementById('list')!, { itemSelector: '[data-row]', items: () => [item('A')] })
        const r1 = document.getElementById('r1')!
        const tap = press(r1, { ms: 200 })
        expect(isMenuOpen()).toBe(false)
        expect(tap.end!.defaultPrevented).toBe(false)
        press(r1, { moveTo: { x: 20, y: 60 } })
        expect(isMenuOpen()).toBe(false)
        const a = touchAt(r1, 20, 20, 90), b = touchAt(r1, 80, 80, 91)
        r1.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [a], changedTouches: [a] }))
        r1.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [a, b], changedTouches: [b] }))
        vi.advanceTimersByTime(HOLD_MS * 2)
        expect(isMenuOpen()).toBe(false)
    })

    test('text fields, links and selected text keep the browser long press (not even timed)', () => {
        attach(document.getElementById('list')!, { itemSelector: '[data-row]', items: () => [item('A')] })
        for (const id of ['in', 'link']) {
            const el = document.getElementById(id)!
            press(el, { lift: false })
            expect(isMenuOpen()).toBe(false)
            expect(document.getElementById('list')!.hasAttribute('data-touch-pressing')).toBe(false)
            lift(el, nextId - 1, 20, 20)
        }
    })

    test('touch: false and enabled: false: nothing; elements without a menu: nothing', () => {
        const list = document.getElementById('list')!
        const a = attach(list, { itemSelector: '[data-row]', items: () => [item('A')], touch: false })
        press(document.getElementById('r1')!)
        expect(isMenuOpen()).toBe(false)
        a.update({ itemSelector: '[data-row]', items: () => [item('A')], enabled: false })
        press(document.getElementById('r1')!)
        expect(isMenuOpen()).toBe(false)
        press(document.getElementById('plain')!)
        expect(isMenuOpen()).toBe(false)
    })

    test("the browser's own long-press contextmenu (Android): ours opens now, its menu / selection never shows", () => {
        attach(document.getElementById('list')!, { itemSelector: '[data-row]', items: () => [item('A')] })
        const r1 = document.getElementById('r1')!
        const { id } = press(r1, { ms: 400, lift: false })
        expect(isMenuOpen()).toBe(false)
        const native = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })
        Object.defineProperty(native, 'pointerType', { value: 'touch' })
        r1.dispatchEvent(native)
        expect(native.defaultPrevented).toBe(true)
        expect(isMenuOpen()).toBe(true)
        const serial = menuState.serial
        // A second one while held: dropped, the menu stays.
        const again = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 20 })
        r1.dispatchEvent(again)
        expect(again.defaultPrevented).toBe(true)
        expect(isMenuOpen()).toBe(true)
        expect(menuState.serial).toBe(serial)
        vi.advanceTimersByTime(HOLD_MS)
        expect(menuState.serial).toBe(serial)
        lift(r1, id, 20, 20)
    })

    test('after it opened: a tremble keeps the menu, moving away closes it (a drag can take over)', () => {
        attach(document.getElementById('list')!, { itemSelector: '[data-row]', items: () => [item('A')] })
        const r1 = document.getElementById('r1')!
        const { id } = press(r1, { x: 50, y: 50, lift: false })
        expect(isMenuOpen()).toBe(true)
        const small = touchAt(r1, 55, 46, id)
        r1.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [small], changedTouches: [small] }))
        expect(isMenuOpen()).toBe(true)
        const far = touchAt(r1, 50, 90, id)
        r1.dispatchEvent(new TouchEvent('touchmove', { bubbles: true, touches: [far], changedTouches: [far] }))
        expect(isMenuOpen()).toBe(false)
        const end = lift(r1, id, 50, 90)
        expect(end.defaultPrevented).toBe(false)
    })

    test('a plain oncontextmenu handler on a marked list gets the long press too (trigger list), opened for touch', () => {
        const btn = document.getElementById('trigger')!
        btn.addEventListener('contextmenu', (e) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }, [item('Copy')]) })
        press(btn, { x: 12, y: 34, lift: false })
        expect(isMenuOpen()).toBe(true)
        expect(menuState.source).toBe('touch')
        lift(btn, nextId - 1, 12, 34)
    })

    test('a menu that is already open: a new long press elsewhere replaces it', () => {
        attach(document.getElementById('list')!, { itemSelector: '[data-row]', items: (el) => [item(el.id)] })
        press(document.getElementById('r1')!)
        expect((menuState.entries[0] as any).label).toBe('r1')
        press(document.getElementById('r2')!)
        expect(isMenuOpen()).toBe(true)
        expect((menuState.entries[0] as any).label).toBe('r2')
    })

    test('touchText: text in the body keeps text selection; the name and blank space open the menu', () => {
        const msg = document.getElementById('msg')!
        attach(msg, { items: () => [item('Copy')], touchText: '.body' })
        const textNode = document.getElementById('body')!.firstChild!
        const onText = {
            caretPositionFromPoint: () => ({ offsetNode: textNode, offset: 1 }),
            createRange: () => ({ setStart() {}, setEnd() {}, getClientRects: () => [{ left: 0, top: 0, right: 50, bottom: 50 }] }),
        } as unknown as Document
        const offText = { ...onText, createRange: () => ({ setStart() {}, setEnd() {}, getClientRects: () => [{ left: 300, top: 300, right: 310, bottom: 310 }] }) } as unknown as Document
        const body = document.getElementById('body')!
        expect(touchMenuHost(body, undefined, { x: 10, y: 10 }, null, onText)).toBeNull()
        expect(touchMenuHost(body, undefined, { x: 10, y: 10 }, null, offText)).toBe(msg)
        expect(touchMenuHost(document.getElementById('head')!, undefined, { x: 10, y: 10 }, null, onText)).toBe(msg)
    })
})
