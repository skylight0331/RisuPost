import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { closeTopLayerFromShell, INSPECTOR_TABS, parseInspectorTab, startBackHandling, stopBackHandling, syncLayer } from './nav.svelte'

// history.back()/go() are stubbed: each test decides whether (and when) the
// browser answers with a popstate.
let back: ReturnType<typeof vi.fn>
let go: ReturnType<typeof vi.fn>
let closed: string[]

function pop() {
    window.dispatchEvent(new PopStateEvent('popstate'))
}

function open(id: string) {
    syncLayer(id, true, () => closed.push(id))
}

beforeEach(() => {
    vi.useFakeTimers()
    closed = []
    back = vi.fn()
    go = vi.fn()
    vi.spyOn(history, 'back').mockImplementation(back as any)
    vi.spyOn(history, 'go').mockImplementation(go as any)
    vi.spyOn(history, 'pushState').mockImplementation(() => {})
    startBackHandling()
})

afterEach(() => {
    stopBackHandling()
    vi.restoreAllMocks()
    vi.useRealTimers()
})

describe('New UI back from the app shell', () => {
    test('popstate arrives: closes the top layer once', () => {
        open('chat'); open('sheet')
        expect(closeTopLayerFromShell()).toBe(true)
        expect(back).toHaveBeenCalledTimes(1)
        expect(closed).toEqual([])
        pop()
        expect(closed).toEqual(['sheet'])
        vi.advanceTimersByTime(2000)
        expect(closed).toEqual(['sheet'])
        // The next browser back closes the next layer as before.
        pop()
        expect(closed).toEqual(['sheet', 'chat'])
    })

    test('no popstate (history out of step): closes the top layer itself', () => {
        open('chat')
        expect(closeTopLayerFromShell()).toBe(true)
        vi.advanceTimersByTime(349)
        expect(closed).toEqual([])
        vi.advanceTimersByTime(1)
        expect(closed).toEqual(['chat'])
        // Nothing left: the shell sends the app to the background.
        expect(closeTopLayerFromShell()).toBe(false)
    })

    test('late popstate after closing directly does not close another layer', () => {
        open('chat'); open('settings')
        expect(closeTopLayerFromShell()).toBe(true)
        vi.advanceTimersByTime(400)
        expect(closed).toEqual(['settings'])
        pop()
        expect(closed).toEqual(['settings'])
        // A real back afterwards still works.
        pop()
        expect(closed).toEqual(['settings', 'chat'])
    })

    test('a late popstate that never comes stops being expected', () => {
        open('chat'); open('settings')
        closeTopLayerFromShell()
        vi.advanceTimersByTime(400)
        expect(closed).toEqual(['settings'])
        vi.advanceTimersByTime(1000)
        pop()
        expect(closed).toEqual(['settings', 'chat'])
    })

    test('second press while waiting closes the next layer, nothing more', () => {
        open('chat'); open('settings'); open('sheet')
        expect(closeTopLayerFromShell()).toBe(true)
        expect(closeTopLayerFromShell()).toBe(true)
        expect(back).toHaveBeenCalledTimes(2)
        pop(); pop()
        expect(closed).toEqual(['sheet', 'settings'])
        vi.advanceTimersByTime(2000)
        expect(closed).toEqual(['sheet', 'settings'])
    })

    test('second press while waiting, no popstates: both close directly', () => {
        open('chat'); open('settings')
        closeTopLayerFromShell()
        closeTopLayerFromShell()
        // Every open layer is already on its way out.
        expect(closeTopLayerFromShell()).toBe(false)
        vi.advanceTimersByTime(400)
        expect(closed).toEqual(['settings', 'chat'])
    })

    test('layer closed from the screen while a shell back waits', () => {
        open('chat'); open('sheet')
        closeTopLayerFromShell()
        // The sheet closes itself (its $effect reports it closed).
        syncLayer('sheet', false, () => {})
        // history.back() already walks the sheet's entry: no extra go().
        expect(go).not.toHaveBeenCalled()
        pop()
        vi.advanceTimersByTime(2000)
        expect(closed).toEqual([])
        pop()
        expect(closed).toEqual(['chat'])
    })

    test('shell back right after a screen close keeps both popstates apart', () => {
        open('chat'); open('sheet')
        syncLayer('sheet', false, () => {})
        expect(go).toHaveBeenCalledWith(-1)
        closeTopLayerFromShell()
        pop() // from go(-1): swallowed
        expect(closed).toEqual([])
        pop() // from history.back()
        expect(closed).toEqual(['chat'])
        vi.advanceTimersByTime(2000)
        expect(closed).toEqual(['chat'])
    })

    test('browser back alone works as before', () => {
        open('chat'); open('sheet')
        pop()
        expect(closed).toEqual(['sheet'])
        vi.advanceTimersByTime(2000)
        pop()
        expect(closed).toEqual(['sheet', 'chat'])
        expect(closeTopLayerFromShell()).toBe(false)
    })
})

describe('Chat panel tab preference', () => {
    test('every tab is accepted, in strip order', () => {
        expect([...INSPECTOR_TABS]).toEqual(['settings', 'chats', 'character', 'modules', 'plugins'])
        for (const tab of INSPECTOR_TABS) expect(parseInspectorTab(tab)).toBe(tab)
    })
    test('missing or unknown values fall back to the chat list', () => {
        expect(parseInspectorTab(null)).toBe('chats')
        expect(parseInspectorTab(undefined)).toBe('chats')
        expect(parseInspectorTab('')).toBe('chats')
        expect(parseInspectorTab('lorebook')).toBe('chats')
    })
})
