import { describe, expect, it } from 'vitest'
import { cropPixels, cropRatio, readCrop, reshape, whole } from './artCrop'
describe('non-destructive reference cropping', () => {
    it('keeps the source area inside the image for all handles and sizes', () => {
        for (const h of ['move', 'tl', 'tr', 'bl', 'br'] as const) {
            for (const x of [-2, -0.1, 0, 0.05, 0.95, 2]) {
                for (const y of [-2, -0.8, 0, 0.1, 0.95, 1]) {
                    const r = reshape({ x: 0.05, y: 0.25, w: 0.8, h: 0.65 }, h, x, y)
                    expect(readCrop(r)).toEqual(r)
                    const p = cropPixels(r, 1281, 754)
                    expect(p.x + p.w).toBeLessThanOrEqual(1281)
                    expect(p.y + p.h).toBeLessThanOrEqual(754)
                    expect(p.w).toBeGreaterThan(0)
                    expect(p.h).toBeGreaterThan(0)
                }
            }
        }
    })
    it('uses source pixels, not the viewport, and does not include pixels beyond a selected half', () => {
        expect(cropPixels(whole, 1281, 751)).toEqual({ x: 0, y: 0, w: 1281, h: 751 })
        expect(cropPixels({ x: 0.5, w: 0.5, y: 0, h: 1 }, 1281, 751)).toEqual({ x: 641, y: 0, w: 640, h: 751 })
        expect(cropPixels(cropRatio(2000, 1000, 0.8), 2000, 1000)).toEqual({ x: 600, y: 0, w: 800, h: 1000 })
        expect(cropPixels(cropRatio(800, 1200, 1), 800, 1200)).toEqual({ x: 0, y: 200, w: 800, h: 800 })
    })
    it('ignores invalid persisted crops and bad dimensions', () => {
        expect(readCrop({ ...whole, h: Infinity })).toBeUndefined()
        expect(readCrop({ ...whole, w: 0.01 })).toBeUndefined()
        expect(readCrop({ ...whole, x: -1 })).toBeUndefined()
        expect(cropPixels({ ...whole, w: 2 }, 100, 200)).toBeUndefined()
        expect(cropPixels(whole, 0, 0)).toBeUndefined()
        expect(reshape(whole, 'tl', NaN, 0)).toEqual(whole)
    })
})
