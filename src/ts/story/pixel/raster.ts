import { illustrate } from './illustrate'
import { frame } from './motion'
import { Layer } from './paints'
import { aperture, NativePlane, type Aperture } from './definition'
import type { Scene } from './catalog'

export type Quality = 'economy' | 'auto' | 'high' | 'ultra'
export type Display = {
    quality?: Quality
    camera?: number
    zoom?: number
    intensity?: number
    still?: boolean
}
export interface Stage {
    view: Aperture
    scene: Scene
    strength: number
    still: boolean
}
export type Draw = { time: number; stage?: Stage }
export type Send = { bitmap: ImageBitmap } | { failed: true }

export function displaySettings(
    scene: Scene,
    cssWidth: number,
    cssHeight: number,
    ratio: number,
    settings: Display = {}
): Stage {
    const quality = settings.quality ?? 'auto'
    const w = Math.max(1, cssWidth),
        h = Math.max(1, cssHeight)
    // Work to a pixel budget, not a fixed horizontal width. A tall screen
    // merits the same number of samples as a wide screen of the same area.
    const pixels = { economy: 921600, auto: 3732480, high: 5242880, ultra: 8294400 }[quality]
    const floor = { economy: 1, auto: 1, high: 1.25, ultra: 1.5 }[quality]
    const maxEdge = quality === 'ultra' ? 4096 : 3072
    const scale = Math.min(
        maxEdge / Math.max(w, h),
        Math.sqrt(pixels / (w * h)),
        Math.max(floor, ratio * floor, quality === 'economy' ? 0 : Math.min(2, 1080 / Math.max(w, h)))
    )
    const width = Math.max(1, Math.round(w * scale)),
        height = Math.max(1, Math.round(h * scale))
    const view = aperture(scene, width, height, settings.camera, 128, settings.zoom)
    return { view, scene, strength: settings.intensity ?? 1, still: !!settings.still }
}

export function raster(
    { view, scene, strength, still }: Stage,
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
) {
    const art = illustrate(scene, view),
        target = new Layer()
    const plane = (target.fine = new NativePlane(view))
    const image = ctx.createImageData(view.width, view.height)
    return (time: number) => {
        frame(art, time, target, strength, still)
        plane.rgba(image.data)
        ctx.putImageData(image, 0, 0)
    }
}
