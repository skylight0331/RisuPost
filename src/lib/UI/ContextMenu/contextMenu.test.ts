import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { closeMenu, closeMenuForBack, isMenuOpen, isMenuOwnedBy, menuState, openMenu, registerMenuElement, resetMenuForTests, selectEntry, toggleMenu } from './contextMenu.svelte'
import { contextMenu, contextMenuPointerType, decideUnhandled, isMenuKey, nativeMenuReason, noteTouchStart, resetTouchStateForTests, touchMenuConfig } from './contextMenuAction'

const item = (label: string, onSelect = () => {}) => ({ label, onSelect })

let host: HTMLElement
let unregister: () => void

beforeEach(() => {
    document.body.innerHTML = '<button id="opener">open</button><div id="other"><p id="para">text</p></div><div id="menu"><button id="inside">x</button></div>'
    host = document.getElementById('menu')!
    unregister = registerMenuElement(host)
})
afterEach(() => {
    getSelection()?.removeAllRanges()
    unregister()
    resetMenuForTests()
})

describe('open / close', () => {
    test('only one menu at a time; empty lists do not open', () => {
        expect(openMenu({ x: 1, y: 2 }, [])).toBe(false)
        expect(openMenu({ x: 1, y: 2 }, [{ type: 'separator' }, null])).toBe(false)
        expect(isMenuOpen()).toBe(false)
        openMenu({ x: 1, y: 2 }, [item('A')])
        const s1 = menuState.serial
        openMenu({ x: 5, y: 6 }, [item('B')])
        expect(menuState.serial).toBe(s1 + 1)
        expect((menuState.entries[0] as any).label).toBe('B')
        expect(menuState.point).toEqual({ x: 5, y: 6 })
    })

    test('closes on a press outside, not inside the menu', () => {
        openMenu({ x: 1, y: 1 }, [item('A')])
        document.getElementById('inside')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
        expect(isMenuOpen()).toBe(true)
        document.getElementById('para')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
        expect(isMenuOpen()).toBe(false)
    })

    test('closes on Esc, scroll keys, wheel, resize, blur and another right-click', () => {
        const cases: (() => void)[] = [
            () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })),
            () => document.getElementById('para')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true })),
            () => document.getElementById('other')!.dispatchEvent(new Event('wheel', { bubbles: true })),
            () => window.dispatchEvent(new Event('resize')),
            () => window.dispatchEvent(new Event('blur')),
            () => document.getElementById('para')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true })),
        ]
        for (const fire of cases) {
            openMenu({ x: 1, y: 1 }, [item('A')])
            fire()
            expect(isMenuOpen()).toBe(false)
        }
        // Scrolling inside the menu itself keeps it.
        openMenu({ x: 1, y: 1 }, [item('A')])
        host.dispatchEvent(new Event('wheel', { bubbles: true }))
        expect(isMenuOpen()).toBe(true)
        // Other keys keep it.
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
        expect(isMenuOpen()).toBe(true)
    })

    test('Esc returns focus to what had it; a press outside does not steal focus back', () => {
        const opener = document.getElementById('opener') as HTMLButtonElement
        opener.focus()
        openMenu({ x: 1, y: 1 }, [item('A')])
        ;(document.getElementById('inside') as HTMLButtonElement).focus()
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        expect(document.activeElement).toBe(opener)
    })

    test('the owner button toggles; a press on it is not "outside"', () => {
        const opener = document.getElementById('opener') as HTMLButtonElement
        toggleMenu(opener, [item('A')])
        expect(isMenuOwnedBy(opener)).toBe(true)
        expect(menuState.anchor).not.toBeNull()
        opener.dispatchEvent(new Event('pointerdown', { bubbles: true }))
        expect(isMenuOpen()).toBe(true)
        toggleMenu(opener, [item('A')])
        expect(isMenuOpen()).toBe(false)
    })

    test('choosing runs the action after the menu closed; disabled / submenu entries do nothing', async () => {
        const run = vi.fn(() => { expect(isMenuOpen()).toBe(false) })
        openMenu({ x: 1, y: 1 }, [{ label: 'A', onSelect: run }])
        selectEntry(menuState.entries[0])
        await Promise.resolve()
        expect(run).toHaveBeenCalledOnce()
        const never = vi.fn()
        openMenu({ x: 1, y: 1 }, [{ label: 'B', disabled: true, onSelect: never }, { label: 'C', submenu: [item('D')] }])
        selectEntry(menuState.entries[0])
        selectEntry(menuState.entries[1])
        await Promise.resolve()
        expect(never).not.toHaveBeenCalled()
        expect(isMenuOpen()).toBe(true)
        closeMenu()
    })

    // Review 0.7.5 (A-2): the app scrolling by itself (streaming keeps the
    // chat in place, scroll anchoring) does not close the menu; the user
    // scrolling, or its element moving or leaving, does.
    test('programmatic scroll keeps the menu unless its element moved', async () => {
        const anchor = document.getElementById('para')!
        let top = 100
        vi.spyOn(anchor, 'getBoundingClientRect').mockImplementation(() => ({ left: 0, top, right: 10, bottom: top + 10, width: 10, height: 10, x: 0, y: top, toJSON() {} }) as DOMRect)
        openMenu({ x: 1, y: 1 }, [item('A')], { anchorEl: anchor })
        document.getElementById('other')!.dispatchEvent(new Event('scroll'))
        expect(isMenuOpen()).toBe(true)
        top = 102 // within tolerance
        window.dispatchEvent(new Event('scroll'))
        await new Promise((r) => setTimeout(r, 250))
        expect(isMenuOpen()).toBe(true)
        // moved for a moment, then back (the chat keeping its place): stays
        top = 160
        window.dispatchEvent(new Event('scroll'))
        top = 100
        await new Promise((r) => setTimeout(r, 250))
        expect(isMenuOpen()).toBe(true)
        top = 160
        window.dispatchEvent(new Event('scroll'))
        await new Promise((r) => setTimeout(r, 250))
        expect(isMenuOpen()).toBe(false)
        // touchmove is the user scrolling
        openMenu({ x: 1, y: 1 }, [item('A')], { anchorEl: anchor })
        document.getElementById('other')!.dispatchEvent(new Event('touchmove', { bubbles: true }))
        expect(isMenuOpen()).toBe(false)
        // element removed from the page
        top = 100
        openMenu({ x: 1, y: 1 }, [item('A')], { anchorEl: anchor })
        anchor.remove()
        await new Promise((r) => setTimeout(r, 0))
        expect(isMenuOpen()).toBe(false)
    })

    // Review 0.7.5 (A-8): a keyboard-opened menu has focus; a right-click elsewhere
    // opens a new menu, whose focus return must be the original element, not a dead item.
    test('focus return is inherited from the menu being replaced', () => {
        const opener = document.getElementById('opener') as HTMLButtonElement
        opener.focus()
        openMenu(opener, [item('A')], { source: 'keyboard', returnFocus: opener })
        const inside = document.getElementById('inside') as HTMLButtonElement
        inside.focus()
        // another right-click: the capture listener closes, then a target opens its menu
        document.getElementById('para')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
        openMenu({ x: 5, y: 5 }, [item('B')])
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        expect(document.activeElement).toBe(opener)
    })

    // Review 0.7.5 (A-7): a plugin's fullscreen screen would cover the menu.
    test('a plugin fullscreen frame showing closes the menu', async () => {
        const { noteFullscreenPluginFrameShown } = await import('src/ts/plugins/apiV3/pluginOverlays')
        openMenu({ x: 1, y: 1 }, [item('A')])
        noteFullscreenPluginFrameShown(document.createElement('iframe'), false)
        expect(isMenuOpen()).toBe(false)
    })

    test('back key closes an open menu', () => {
        expect(closeMenuForBack()).toBe(false)
        openMenu({ x: 1, y: 1 }, [item('A')])
        expect(closeMenuForBack()).toBe(true)
        expect(isMenuOpen()).toBe(false)
    })
})

describe('native menu policy', () => {
    test('text fields, links, pictures and selected text keep the browser menu', () => {
        document.body.innerHTML = '<input id="i"><textarea id="t"></textarea><div contenteditable="true"><span id="ce">x</span></div><a href="https://example.invalid/" id="a"><span id="as">l</span></a><img id="img"><p id="p">hello world</p><p id="q">other</p>'
        const $ = (id: string) => document.getElementById(id)!
        expect(nativeMenuReason($('i'), null)).toBe('editable')
        expect(nativeMenuReason($('t'), null)).toBe('editable')
        expect(nativeMenuReason($('as'), null)).toBe('link')
        expect(nativeMenuReason($('img'), null)).toBe('media')
        expect(nativeMenuReason($('p'), null)).toBe(null)
        const sel = getSelection()!
        const range = document.createRange()
        range.selectNodeContents($('p'))
        sel.removeAllRanges()
        sel.addRange(range)
        // The selection's line boxes (happy-dom has no layout: stub one rect).
        const spy = vi.spyOn(Range.prototype, 'getClientRects').mockReturnValue([{ left: 10, top: 10, right: 110, bottom: 30, width: 100, height: 20 }] as any)
        expect(nativeMenuReason($('p'), sel, { point: { x: 50, y: 20 } })).toBe('selection')
        // Review 0.7.5 (A-5): an ancestor / sibling / the body beside the selection is not "on" it.
        expect(nativeMenuReason(document.body, sel, { point: { x: 300, y: 200 } })).toBe(null)
        expect(nativeMenuReason($('q'), sel, { point: { x: 50, y: 60 } })).toBe(null)
        // Without a point (keyboard) selected text never decides.
        expect(nativeMenuReason($('p'), sel)).toBe(null)
        spy.mockRestore()
        sel.removeAllRanges()
    })

    test('text fields seen through composedPath count (shadow roots)', () => {
        document.body.innerHTML = '<div id="host"></div>'
        const input = document.createElement('input')
        expect(nativeMenuReason(document.getElementById('host'), null, { path: [input, document.getElementById('host')!] })).toBe('editable')
    })

    test('a keyboard contextmenu is never taken for a long press', () => {
        const ev = new MouseEvent('contextmenu', { button: 0 })
        expect(contextMenuPointerType(ev)).toBe('keyboard')
    })

    test('desktop shells use the app link menu and preserve native text editing', () => {
        document.body.innerHTML = '<p id="p">x</p><a id="a" href="https://example.invalid/">l</a><input id="i">'
        const $ = (id: string) => document.getElementById(id)!
        expect(decideUnhandled(null, $('p'), null, 'mouse')).toBe('leave')
        expect(decideUnhandled('android', $('p'), null, 'touch')).toBe('leave')
        expect(decideUnhandled('windows', $('p'), null, 'mouse')).toBe('suppress')
        expect(decideUnhandled('linux', $('a'), null, 'mouse')).toBe('link-menu')
        expect(decideUnhandled('linux', $('p'), null, 'touch')).toBe('leave')
        expect(decideUnhandled('linux', $('i'), null, 'mouse')).toBe('leave')
        expect(decideUnhandled('macos', $('a'), null, 'mouse')).toBe('link-menu')
        expect(decideUnhandled('macos', $('i'), null, 'mouse')).toBe('leave')
        expect(decideUnhandled('macos', $('p'), null, 'mouse')).toBe('suppress')
        expect(decideUnhandled('windows', $('a'), null, 'mouse')).toBe('link-menu')
        expect(decideUnhandled('windows', $('i'), null, 'mouse')).toBe('leave')
        expect(decideUnhandled('windows', $('p'), null, 'touch')).toBe('leave')
    })

    test('menu keys: Shift+F10 and the context menu key', () => {
        expect(isMenuKey(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true }))).toBe(true)
        expect(isMenuKey(new KeyboardEvent('keydown', { key: 'ContextMenu' }))).toBe(true)
        expect(isMenuKey(new KeyboardEvent('keydown', { key: 'F10' }))).toBe(false)
        expect(isMenuKey(new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, ctrlKey: true }))).toBe(false)
    })
})

describe('use:contextMenu', () => {
    function setup(params: Parameters<typeof contextMenu>[1]) {
        document.body.innerHTML = '<ul id="list"><li data-row="1" id="r1" tabindex="0">One <input id="in"></li><li data-row="2" id="r2">Two</li><li id="gap">gap</li></ul>'
        const list = document.getElementById('list')!
        return { list, action: contextMenu(list, params) }
    }

    test('right-click on an item opens its entries at the pointer', () => {
        const seen: string[] = []
        const { action } = setup({ itemSelector: '[data-row]', items: (el) => { seen.push(el.id); return [item('A')] } })
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 40, button: 2 })
        document.getElementById('r2')!.dispatchEvent(ev)
        expect(ev.defaultPrevented).toBe(true)
        expect(seen).toEqual(['r2'])
        expect(menuState.point).toEqual({ x: 30, y: 40 })
        action.destroy()
    })

    test('no item and no empty-space entries: the event is left alone; with empty(): that menu', () => {
        const { list, action } = setup({ itemSelector: '[data-row]', items: () => [item('A')] })
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 1, clientY: 1 })
        document.getElementById('gap')!.dispatchEvent(ev)
        expect(ev.defaultPrevented).toBe(false)
        expect(isMenuOpen()).toBe(false)
        action.update({ itemSelector: '[data-row]', items: () => [item('A')], empty: () => [item('New')] })
        const ev2 = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 1, clientY: 1 })
        document.getElementById('gap')!.dispatchEvent(ev2)
        expect(ev2.defaultPrevented).toBe(true)
        expect((menuState.entries[0] as any).label).toBe('New')
        void list
        action.destroy()
    })

    test('a text field inside the item keeps the browser menu', () => {
        const { action } = setup({ itemSelector: '[data-row]', items: () => [item('A')] })
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 1, clientY: 1 })
        document.getElementById('in')!.dispatchEvent(ev)
        expect(ev.defaultPrevented).toBe(false)
        expect(isMenuOpen()).toBe(false)
        action.destroy()
    })

    test("the browser's own long-press contextmenu: left alone once touch events arrive (touchHold.ts decides), used where none arrive", () => {
        resetTouchStateForTests()
        const { action } = setup({ itemSelector: '[data-row]', items: () => [item('A')] })
        const touch = () => {
            const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 0, clientX: 5, clientY: 5 })
            Object.defineProperty(ev, 'pointerType', { value: 'touch' })
            document.getElementById('r1')!.dispatchEvent(ev)
            return ev
        }
        // No touch events seen (an engine without them): as before with touch on.
        expect(touch().defaultPrevented).toBe(true)
        expect(isMenuOpen()).toBe(true)
        closeMenu()
        noteTouchStart()
        expect(touch().defaultPrevented).toBe(false)
        expect(isMenuOpen()).toBe(false)
        // touch: false never takes it.
        resetTouchStateForTests()
        action.update({ itemSelector: '[data-row]', items: () => [item('A')], touch: false })
        expect(touch().defaultPrevented).toBe(false)
        expect(isMenuOpen()).toBe(false)
        action.destroy()
    })

    test('marks the element for the long-press detector: on by default, off with touch: false, none when disabled', () => {
        const { list, action } = setup({ itemSelector: '[data-row]', items: () => [item('A')], native: ['editable'], touchText: '.body' })
        expect(list.getAttribute('data-touch-menu')).toBe('on')
        expect(touchMenuConfig(list)).toEqual({ native: ['editable'], textSelector: '.body' })
        action.update({ itemSelector: '[data-row]', items: () => [item('A')], touch: false })
        expect(list.getAttribute('data-touch-menu')).toBe('off')
        action.update({ itemSelector: '[data-row]', items: () => [item('A')], enabled: false })
        expect(list.hasAttribute('data-touch-menu')).toBe(false)
        action.update({ itemSelector: '[data-row]', items: () => [item('A')] })
        expect(touchMenuConfig(list).native).toEqual(['editable', 'selection', 'link'])
        action.destroy()
        expect(list.hasAttribute('data-touch-menu')).toBe(false)
    })

    test('an inner handler that already took the event wins', () => {
        const { action } = setup({ itemSelector: '[data-row]', items: () => [item('Outer')] })
        document.getElementById('r1')!.addEventListener('contextmenu', (e) => e.preventDefault())
        document.getElementById('r1')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 1, clientY: 1 }))
        expect(isMenuOpen()).toBe(false)
        action.destroy()
    })

    test('Shift+F10 on a focused item opens under it with the first item active', () => {
        const { action } = setup({ itemSelector: '[data-row]', items: () => [item('A')] })
        const r1 = document.getElementById('r1')!
        r1.focus()
        const ev = new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true })
        r1.dispatchEvent(ev)
        expect(ev.defaultPrevented).toBe(true)
        expect(isMenuOpen()).toBe(true)
        expect(menuState.source).toBe('keyboard')
        expect(menuState.anchor).not.toBeNull()
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
        expect(document.activeElement).toBe(r1)
        action.destroy()
    })
})
