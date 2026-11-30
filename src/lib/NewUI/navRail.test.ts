import { afterEach, describe, expect, test, vi } from 'vitest'
import { canCollapseNav, isNavToggleShortcut, layoutForWidth, navShowsRail, navShortcutLabel } from './navRail'

describe('layout breakpoints (same as NewApp.svelte)', () => {
    test('phone < 720 ≤ narrow < 1024 ≤ wide', () => {
        expect(layoutForWidth(375)).toBe('phone')
        expect(layoutForWidth(719)).toBe('phone')
        expect(layoutForWidth(720)).toBe('narrow')
        expect(layoutForWidth(1023)).toBe('narrow')
        expect(layoutForWidth(1024)).toBe('wide')
        expect(layoutForWidth(1920)).toBe('wide')
    })
    test('only the wide navigator folds; drawer and phone keep their behavior', () => {
        expect(canCollapseNav('wide')).toBe(true)
        expect(canCollapseNav('narrow')).toBe(false)
        expect(canCollapseNav('phone')).toBe(false)
        expect(navShowsRail('wide', true)).toBe(true)
        expect(navShowsRail('wide', false)).toBe(false)
        expect(navShowsRail('narrow', true)).toBe(false)
        expect(navShowsRail('phone', true)).toBe(false)
    })
})

describe('Ctrl+B / ⌘B', () => {
    const key = (o: Partial<KeyboardEvent> & { target?: EventTarget | null }) => ({ key: 'b', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, repeat: false, target: document.body, ...o })
    test('Ctrl+B and ⌘B toggle on wide windows', () => {
        expect(isNavToggleShortcut(key({ ctrlKey: true }), 'wide')).toBe(true)
        expect(isNavToggleShortcut(key({ metaKey: true, key: 'B' }), 'wide')).toBe(true)
    })
    test('not on narrow / phone, not with other modifiers, not other keys, not repeats or IME', () => {
        expect(isNavToggleShortcut(key({ ctrlKey: true }), 'narrow')).toBe(false)
        expect(isNavToggleShortcut(key({ ctrlKey: true }), 'phone')).toBe(false)
        expect(isNavToggleShortcut(key({ ctrlKey: true, shiftKey: true }), 'wide')).toBe(false)
        expect(isNavToggleShortcut(key({ ctrlKey: true, altKey: true }), 'wide')).toBe(false)
        expect(isNavToggleShortcut(key({}), 'wide')).toBe(false)
        expect(isNavToggleShortcut(key({ ctrlKey: true, key: 'k' }), 'wide')).toBe(false)
        expect(isNavToggleShortcut(key({ ctrlKey: true, repeat: true }), 'wide')).toBe(false)
        expect(isNavToggleShortcut(key({ ctrlKey: true, isComposing: true }), 'wide')).toBe(false)
    })
    test('never while typing (text fields keep Ctrl+B)', () => {
        document.body.innerHTML = '<textarea id="t"></textarea><input id="i"><div contenteditable="true"><span id="ce">x</span></div><button id="b">x</button>'
        const $ = (id: string) => document.getElementById(id)!
        expect(isNavToggleShortcut(key({ ctrlKey: true, target: $('t') }), 'wide')).toBe(false)
        expect(isNavToggleShortcut(key({ ctrlKey: true, target: $('i') }), 'wide')).toBe(false)
        expect(isNavToggleShortcut(key({ ctrlKey: true, target: $('ce') }), 'wide')).toBe(false)
        expect(isNavToggleShortcut(key({ ctrlKey: true, target: $('b') }), 'wide')).toBe(true)
    })
    test('label', () => {
        expect(navShortcutLabel(false)).toBe('Ctrl+B')
        expect(navShortcutLabel(true)).toBe('⌘B')
    })
})

describe('remembered per device', () => {
    afterEach(() => { localStorage.clear(); vi.resetModules() })
    test('setNavCollapsed writes the pref; a fresh load reads it back', async () => {
        localStorage.clear()
        let nav = await import('./nav.svelte')
        expect(nav.nuState.navCollapsed).toBe(false)
        nav.setNavCollapsed(true)
        expect(localStorage.getItem('risupost-newui-navCollapsed')).toBe('collapsed')
        vi.resetModules()
        nav = await import('./nav.svelte')
        expect(nav.nuState.navCollapsed).toBe(true)
        nav.setNavCollapsed(false)
        expect(localStorage.getItem('risupost-newui-navCollapsed')).toBe('open')
    })
})
