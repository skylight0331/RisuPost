import { describe, expect, test } from 'vitest'
import { clampFloatPos, floatPosFromBox, parseFloatPos } from './yumiFloatingDrag'

const view = { width: 1000, height: 800 }
const size = { width: 200, height: 60 }

describe('Yumi status window position', () => {
    test('anchors to the nearest corner', () => {
        expect(floatPosFromBox(10, 20, size, view)).toEqual({ h: 'left', x: 10, v: 'top', y: 20 })
        expect(floatPosFromBox(700, 600, size, view)).toEqual({ h: 'right', x: 100, v: 'bottom', y: 140 })
    })
    test('stays inside the window', () => {
        expect(floatPosFromBox(-50, -30, size, view)).toEqual({ h: 'left', x: 0, v: 'top', y: 0 })
        expect(floatPosFromBox(990, 790, size, view)).toEqual({ h: 'right', x: 0, v: 'bottom', y: 0 })
        // the window got smaller than the saved distance
        expect(clampFloatPos({ h: 'right', x: 900, v: 'top', y: 900 }, size, { width: 390, height: 600 })).toEqual({ h: 'right', x: 190, v: 'top', y: 540 })
        // a box larger than the window pins to the anchored edge
        expect(clampFloatPos({ h: 'left', x: 30, v: 'top', y: 30 }, { width: 500, height: 900 }, { width: 320, height: 640 })).toEqual({ h: 'left', x: 0, v: 'top', y: 0 })
    })
    test('saved value is checked', () => {
        expect(parseFloatPos('{"h":"right","x":10,"v":"top","y":58}')).toEqual({ h: 'right', x: 10, v: 'top', y: 58 })
        expect(parseFloatPos('')).toBeNull()
        expect(parseFloatPos('nope')).toBeNull()
        expect(parseFloatPos('{"h":"middle","x":1,"v":"top","y":1}')).toBeNull()
        expect(parseFloatPos('{"h":"left","x":"1","v":"top","y":1}')).toBeNull()
    })
})
