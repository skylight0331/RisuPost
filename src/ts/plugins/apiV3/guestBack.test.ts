import { afterEach, describe, expect, test, vi } from 'vitest'
import { guestHandleBack } from './guestBack'

const cleanups: (() => void)[] = []
afterEach(() => { for (const c of cleanups.splice(0)) c() })
function on<K extends string>(target: EventTarget, type: K, fn: (e: Event) => void) {
    target.addEventListener(type, fn)
    cleanups.push(() => target.removeEventListener(type, fn))
}

describe('back key inside the plugin frame (guest bridge)', () => {
    test('a plugin that takes risupostback answers handled and gets no Escape', () => {
        const keys = vi.fn()
        on(window, 'risupostback', e => e.preventDefault())
        on(document, 'keydown', keys)
        expect(guestHandleBack(window, document)).toBe(true)
        expect(keys).not.toHaveBeenCalled()
    })

    test('otherwise the focused element gets Escape (bubbling to the document) and the answer is not handled', () => {
        const input = document.createElement('textarea')
        document.body.appendChild(input); input.focus()
        cleanups.push(() => input.remove())
        const seen: string[] = []
        on(document, 'keydown', e => seen.push(`down ${(e as KeyboardEvent).code} ${(e.target as Element).tagName}`))
        on(document, 'keyup', e => seen.push(`up ${(e as KeyboardEvent).key}`))
        expect(guestHandleBack(window, document)).toBe(false)
        expect(seen).toEqual(['down Escape TEXTAREA', 'up Escape'])
    })

    test('its source runs on its own (it is put into the bridge as text)', () => {
        const fn = new Function('w', 'd', `return (${guestHandleBack.toString()})(w, d)`)
        on(window, 'risupostback', e => e.preventDefault())
        expect(fn(window, document)).toBe(true)
    })
})
