import { describe, expect, test } from 'vitest'
import { FINGER_CLEARANCE, firstIndex, lastIndex, moveIndex, placeAtAnchor, placeAtPoint, placeAtTouch, placeSubmenu, tidyEntries, typeaheadIndex, type MenuEntry } from './menuModel'

const vp = { width: 1000, height: 800 }
const size = { width: 200, height: 300 }

describe('placeAtPoint', () => {
    test('opens down-right of the pointer when it fits', () => {
        expect(placeAtPoint({ x: 100, y: 100 }, size, vp)).toEqual({ x: 100, y: 100, flippedX: false, flippedY: false })
    })
    test('flips left at the right edge and up at the bottom edge', () => {
        expect(placeAtPoint({ x: 900, y: 700 }, size, vp)).toEqual({ x: 700, y: 400, flippedX: true, flippedY: true })
    })
    test('stays inside the window even when a flip would leave it', () => {
        // Flipped up from y=250 would start at -50: clamped to the margin.
        const p = placeAtPoint({ x: 150, y: 250 }, { width: 200, height: 600 }, { width: 1000, height: 700 })
        expect(p.y).toBe(8)
        expect(p.y + 600).toBeLessThanOrEqual(700 - 8)
    })
    test('a menu larger than the window starts at the margin', () => {
        const p = placeAtPoint({ x: 50, y: 50 }, { width: 400, height: 2000 }, { width: 360, height: 640 })
        expect(p).toMatchObject({ x: 8, y: 8 })
    })
    test('phone width: right-edge pointer flips and keeps the 8px margin', () => {
        const p = placeAtPoint({ x: 370, y: 100 }, { width: 200, height: 200 }, { width: 375, height: 812 })
        expect(p.x).toBe(167)
        expect(p.flippedX).toBe(true)
    })
})

describe('placeAtAnchor', () => {
    const btn = { left: 800, top: 100, right: 832, bottom: 132 }
    test('under the button, right edges aligned with align end', () => {
        expect(placeAtAnchor(btn, size, vp, 'end')).toMatchObject({ x: 632, y: 136, flippedY: false })
    })
    test('align start flips to right alignment when it would overflow', () => {
        const p = placeAtAnchor(btn, size, vp, 'start')
        expect(p.x).toBe(632)
        expect(p.flippedX).toBe(true)
    })
    test('above the button when there is no room below', () => {
        const low = { left: 100, top: 700, right: 132, bottom: 732 }
        const p = placeAtAnchor(low, size, vp, 'start')
        expect(p.flippedY).toBe(true)
        expect(p.y).toBe(700 - 4 - 300)
    })
    test('align end at the left edge flips to start', () => {
        const left = { left: 10, top: 10, right: 42, bottom: 42 }
        expect(placeAtAnchor(left, size, vp, 'end')).toMatchObject({ x: 10, flippedX: true })
    })
})

describe('placeSubmenu', () => {
    test('to the right of the item, or to the left when it does not fit', () => {
        expect(placeSubmenu({ left: 100, top: 100, right: 300, bottom: 132 }, size, vp)).toMatchObject({ x: 298, y: 96, flippedX: false })
        expect(placeSubmenu({ left: 700, top: 100, right: 900, bottom: 132 }, size, vp)).toMatchObject({ x: 502, flippedX: true })
    })
})

const entries: MenuEntry[] = [
    { label: 'Open', onSelect: () => {} },
    { type: 'separator' },
    { label: 'Hidden', disabled: true },
    { label: 'Export' },
    { label: 'Edit' },
    { type: 'separator' },
    { label: 'Delete', danger: true },
]

describe('keyboard movement', () => {
    test('arrows skip separators and disabled items and wrap', () => {
        expect(moveIndex(entries, -1, 1)).toBe(0)
        expect(moveIndex(entries, 0, 1)).toBe(3)
        expect(moveIndex(entries, 3, 1)).toBe(4)
        expect(moveIndex(entries, 4, 1)).toBe(6)
        expect(moveIndex(entries, 6, 1)).toBe(0)
        expect(moveIndex(entries, 0, -1)).toBe(6)
        expect(moveIndex(entries, -1, -1)).toBe(6)
        expect(firstIndex(entries)).toBe(0)
        expect(lastIndex(entries)).toBe(6)
    })
    test('nothing selectable: -1', () => {
        expect(moveIndex([{ type: 'separator' }, { label: 'x', disabled: true }], -1, 1)).toBe(-1)
        expect(moveIndex([], 0, 1)).toBe(-1)
    })
    test('first letter jumps to the next match, case-insensitive, wrapping', () => {
        expect(typeaheadIndex(entries, -1, 'e')).toBe(3)
        expect(typeaheadIndex(entries, 3, 'E')).toBe(4)
        expect(typeaheadIndex(entries, 4, 'e')).toBe(3)
        expect(typeaheadIndex(entries, 0, 'h')).toBe(-1) // disabled
        expect(typeaheadIndex(entries, 0, ' ')).toBe(-1)
        expect(typeaheadIndex([{ label: '복사' }, { label: '삭제' }], 0, '삭')).toBe(1)
    })
})

describe('tidyEntries', () => {
    test('drops leading, trailing and doubled separators and empty slots', () => {
        const out = tidyEntries([{ type: 'separator' }, null, { label: 'A' }, false, { type: 'separator' }, { type: 'separator' }, { label: 'B' }, { type: 'separator' }, undefined])
        expect(out.map((e) => e.type === 'separator' ? '-' : e.label)).toEqual(['A', '-', 'B'])
    })
    test('tidies submenus too', () => {
        const out = tidyEntries([{ label: 'More', submenu: [{ type: 'separator' }, { label: 'x' }] }])
        expect((out[0] as any).submenu).toHaveLength(1)
    })
})

describe('placeAtTouch', () => {
    const phone = { width: 375, height: 812 }
    const menu = { width: 220, height: 280 }
    test('above the finger, centered on it, clear of the fingertip', () => {
        const p = placeAtTouch({ x: 180, y: 600 }, menu, phone)
        expect(p).toEqual({ x: 70, y: 600 - FINGER_CLEARANCE - 280, flippedX: false, flippedY: true })
        expect(p.y + menu.height).toBeLessThanOrEqual(600 - FINGER_CLEARANCE)
    })
    test('below when there is no room above; clamped inside the screen sideways', () => {
        const p = placeAtTouch({ x: 360, y: 120 }, menu, phone)
        expect(p.y).toBe(120 + FINGER_CLEARANCE)
        expect(p.flippedY).toBe(false)
        expect(p.x).toBe(375 - 8 - 220)
        expect(placeAtTouch({ x: 5, y: 120 }, menu, phone).x).toBe(8)
    })
    test('fits neither way: the side with more room, kept inside the window', () => {
        const tall = { width: 220, height: 600 }
        const low = placeAtTouch({ x: 180, y: 500 }, tall, phone)
        expect(low.flippedY).toBe(true)
        expect(low.y).toBe(8)
        const high = placeAtTouch({ x: 180, y: 300 }, tall, phone)
        expect(high.flippedY).toBe(false)
        expect(high.y + tall.height).toBeLessThanOrEqual(812 - 8)
    })
})
