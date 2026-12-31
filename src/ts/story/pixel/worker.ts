import { raster, type Draw } from './raster'

// Never transfer the host canvas. Svelte can reuse it after a scene
// change, and browsers with partial OffscreenCanvas support can fall back.
let canvas: OffscreenCanvas | undefined
let paint: ReturnType<typeof raster> | undefined
self.onmessage = ({ data: { stage, time, token } }: MessageEvent<Draw>) => {
    try {
        if (stage) {
            paint = undefined
            canvas = new OffscreenCanvas(stage.view.width, stage.view.height)
            const ctx = canvas.getContext('2d', { alpha: false })
            if (!ctx) throw new Error('Canvas 2D unavailable')
            paint = raster(stage, ctx)
        }
        if (paint && canvas) {
            paint(time)
            const bitmap = canvas.transferToImageBitmap()
            self.postMessage({ bitmap, token }, { transfer: [bitmap] })
        }
    } catch {
        self.postMessage({ failed: true, token })
    }
}
