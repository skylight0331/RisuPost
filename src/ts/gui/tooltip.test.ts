import { afterEach, describe, expect, test } from 'vitest'
import { tooltip, tooltipRight } from './tooltip'

// 0.8.0 W9b: tooltips are made on first hover/focus, not at mount.
type TippyRef = HTMLElement & { _tippy?: { props: { content: unknown, placement: string }, state: { isVisible: boolean, isShown?: boolean } } }

function el(): TippyRef {
    const b = document.createElement('button')
    document.body.appendChild(b)
    return b as TippyRef
}

afterEach(() => { document.body.innerHTML = '' })

describe('lazy tooltip', () => {
    test('no tippy instance until the element is hovered', () => {
        const b = el()
        const a = tooltip(b, 'hello')
        expect(b._tippy).toBeUndefined()
        b.dispatchEvent(new MouseEvent('mouseenter'))
        expect(b._tippy).toBeDefined()
        expect(b._tippy!.props.content).toBe('hello')
        a.destroy()
        expect(b._tippy).toBeUndefined()
    })

    test('the first hover is handed to tippy (it starts showing)', () => {
        const b = el()
        const a = tooltipRight(b, 'right')
        b.dispatchEvent(new MouseEvent('mouseenter'))
        expect(b._tippy!.props.placement).toBe('right')
        expect(b._tippy!.state.isVisible).toBe(true)
        a.destroy()
    })

    test('keyboard focus also makes it, once', () => {
        const b = el()
        const a = tooltip(b, 'f')
        b.dispatchEvent(new FocusEvent('focus'))
        const first = b._tippy
        expect(first).toBeDefined()
        expect(first!.state.isVisible).toBe(true)
        b.dispatchEvent(new FocusEvent('blur'))
        b.dispatchEvent(new MouseEvent('mouseenter'))
        expect(b._tippy).toBe(first)
        a.destroy()
    })

    test('a tip changed before the first hover is the one shown', () => {
        const b = el()
        const a = tooltip(b, 'old')
        a.update('new')
        b.dispatchEvent(new MouseEvent('mouseenter'))
        expect(b._tippy!.props.content).toBe('new')
        a.update('newer')
        expect(b._tippy!.props.content).toBe('newer')
        a.destroy()
    })

    test('destroyed before any hover: hovering later makes nothing', () => {
        const b = el()
        const a = tooltip(b, 'x')
        a.destroy()
        b.dispatchEvent(new MouseEvent('mouseenter'))
        expect(b._tippy).toBeUndefined()
    })
})
