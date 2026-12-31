import { describe, it, expect } from 'vitest'
import { trimSettings, matte, placement, frameBounds } from './matte'
import { productionDefaults as settings } from './stageSettings'

describe('VN portrait masks', () => {
    const config = { ...settings, knockout: true, featherMask: 0 }
    const opt = trimSettings(config)
    const width = 160,
        height = 180
    function create(bg = [190, 239, 212]) {
        const rgba = new Uint8ClampedArray(width * height * 4)
        const fill = (x: number, y: number, w: number, h: number, color: number[]) => {
            for (let j = y; j < y + h; j++)
                for (let i = x; i < x + w; i++) rgba.set([...color, 255], (j * width + i) * 4)
        }
        fill(0, 0, width, height, bg)
        fill(36, 10, 76, 95, [33, 25, 48])
        fill(15, 96, 134, 84, [25, 27, 53])
        fill(18, 99, 8, 6, bg)
        return rgba
    }
    const at = (x: number, y: number) => y * width + x
    it('keeps the entire bottom-touching coat and dark hair when sampling a colored backdrop', () => {
        const { alpha, bounds } = matte(create(), width, height, opt)
        expect(alpha[at(36, 11)]).toBe(255)
        expect(alpha[at(80, 179)]).toBe(255)
        expect(alpha[at(0, 5)]).toBe(0)
        expect(alpha[at(19, 100)]).toBe(0)
        expect(bounds.top).toBeCloseTo(10 / height, 3)
        expect(bounds.bottom).toBe(1)
    })
    it('preserves enclosed white regions and separately replays normalized brush strokes', () => {
        const pixels = create([255, 255, 255])
        const point = { restore: false, xy: [0.4, 0.5, 0.52, 0.52], size: 0.04 }
        const draw = (restore = false) =>
            matte(pixels, width, height, opt, restore ? [point, { ...point, restore: true }] : [point])
        const m = draw()
        expect(m.alpha[at(19, 100)]).toBe(255)
        expect(m.alpha[at(64, 90)]).toBe(0)
        expect(draw(true).alpha[at(64, 90)]).toBe(255)
        expect(pixels[at(64, 90) * 4 + 3]).toBe(255)
    })
    it('uses a soft edge and an independent rounded white outline, including native transparency', () => {
        const pixels = create()
        const m = matte(pixels, width, height, { ...opt, outline: 5, feather: 2 })
        expect(m.border[at(35, 40)]).toBe(255)
        expect(m.alpha[at(35, 40)]).toBeGreaterThan(0)
        expect(m.alpha[at(35, 40)]).toBeLessThan(255)
        // Octagonal outline rounds far diagonal corners instead of forming a hard square
        expect(m.border[at(31, 5)]).toBe(0)
        for (let i = 0; i < width * height; i++) if (i % width < 20) pixels[i * 4 + 3] = 0
        const next = matte(pixels, width, height, opt)
        expect(next.alpha[at(0, 179)]).toBe(0)
        expect(next.alpha[at(80, 179)]).toBe(255)
    })
    it('removes smooth gradient backdrops with Cutout v2 planar model', () => {
        const grad = new Uint8ClampedArray(width * height * 4)
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const r = Math.round(220 + (x / width) * 28)
                const g = Math.round(225 + (y / height) * 24)
                const b = Math.round(235 + ((x + y) / (width + height)) * 18)
                grad.set([r, g, b, 255], (y * width + x) * 4)
            }
        }
        // Dark character silhouette in center touching bottom
        for (let y = 24; y < height; y++) {
            for (let x = 44; x < 116; x++) grad.set([38, 30, 52, 255], (y * width + x) * 4)
        }
        const m = matte(grad, width, height, opt)
        expect(m.alpha[at(2, 2)]).toBe(0)
        expect(m.alpha[at(157, 170)]).toBe(0)
        expect(m.alpha[at(80, 80)]).toBe(255)
        expect(m.alpha[at(80, 179)]).toBe(255)
    })
    it('preserves headroom and left/right order on tall and wide screens', () => {
        const b = { ...frameBounds, top: 0.13, center: 0.63, head: 0.23, opaque: false }
        for (const [w, h] of [
            [320, 690],
            [2160, 3840],
            [1536, 615]
        ]) {
            const poses = [-1, 0, 1].map((side) => placement(w, h, 0.7, b, {}, settings, side, true, 3, side > 0))
            const x = poses.map((p) => p.left + p.center)
            expect(x[0]).toBeLessThan(x[1])
            expect(x[1]).toBeLessThan(x[2])
            expect(x[0]).toBeGreaterThan(0)
            expect(x[2]).toBeLessThan(w)
            expect(poses.every((p) => p.top + p.height * b.top >= h * 0.05)).toBe(true)
        }
    })
})
