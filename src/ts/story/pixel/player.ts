import { displaySettings, raster, type Display, type Send, type Stage } from './raster'
import type { Scene } from './catalog'

export { sceneFrom, families, locations, weather, times, sceneKey } from './catalog'
export { centerOf } from './definition'
export type Playback = Display & {
    fps?: number
    speed?: number
    paused?: boolean
    pixelRatio?: number
    worker?: () => Worker
    sharedWorker?: Worker
    onReady?: () => void
}

let nextWorkerToken = 1

export function play(canvas: HTMLCanvasElement, scene: Scene, options: Playback = {}) {
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Canvas 2D unavailable')
    const ctx = context
    const runToken = nextWorkerToken++
    let time = 1.23,
        prior = 0,
        id = 0,
        timer: ReturnType<typeof setTimeout>
    let resizeTimer: ReturnType<typeof setTimeout>
    let paused = !!options.paused,
        visible = true,
        destroyed = false,
        busy = false,
        dirty = false,
        ready = false
    let worker: Worker | undefined,
        ownsWorker = false,
        stage: Stage | undefined,
        paint: ReturnType<typeof raster> | undefined
    const fps = Math.max(1, Math.min(30, options.fps ?? 15))
    const canRun = () => !destroyed && !paused && !document.hidden && visible && !options.still
    function frameSize(w: number, h: number) {
        if (canvas.width === w && canvas.height === h) return
        canvas.width = w
        canvas.height = h
        ctx.imageSmoothingEnabled = false
    }
    function received() {
        if (!ready) {
            ready = true
            options.onReady?.()
        }
    }
    function render() {
        if (!stage || destroyed || busy) return
        if (worker) {
            busy = true
            const next = dirty ? stage : undefined
            dirty = false
            worker.postMessage({ time, stage: next, token: runToken })
            return
        }
        if (dirty || !paint) {
            dirty = false
            paint = undefined
            frameSize(stage.view.width, stage.view.height)
            paint = raster(stage, ctx)
        }
        paint(time)
        received()
    }
    function detachWorker() {
        if (!worker) return
        if (ownsWorker) worker.terminate()
        else {
            worker.onerror = null
            worker.onmessageerror = null
            worker.onmessage = null
        }
        worker = undefined
        ownsWorker = false
    }
    function fallback() {
        detachWorker()
        busy = false
        dirty = true
        render()
    }
    if ((options.sharedWorker || options.worker) && typeof OffscreenCanvas === 'function') {
        try {
            if (options.sharedWorker) {
                worker = options.sharedWorker
                ownsWorker = false
            } else if (options.worker) {
                worker = options.worker()
                ownsWorker = true
            }
            if (worker) {
                worker.onerror = fallback
                worker.onmessageerror = fallback
                worker.onmessage = ({ data }: MessageEvent<Send>) => {
                    if (data.token !== undefined && data.token !== runToken) {
                        if ('bitmap' in data) data.bitmap.close()
                        return
                    }
                    if ('failed' in data) {
                        fallback()
                        return
                    }
                    busy = false
                    const bitmap = data.bitmap
                    if (!destroyed && !dirty) {
                        frameSize(bitmap.width, bitmap.height)
                        ctx.drawImage(bitmap, 0, 0)
                        received()
                    }
                    bitmap.close()
                    if (dirty) render()
                }
            }
        } catch {
            detachWorker()
        }
    }
    function resize() {
        if (destroyed) return
        const rect = canvas.getBoundingClientRect()
        const next = displaySettings(
            scene,
            rect.width || canvas.width,
            rect.height || canvas.height,
            options.pixelRatio || window.devicePixelRatio || 1,
            options
        )
        if (stage?.view.width === next.view.width && stage.view.height === next.view.height) return
        stage = next
        dirty = true
        render()
    }
    function queueResize() {
        clearTimeout(resizeTimer)
        resizeTimer = setTimeout(resize, 110)
    }
    function run(now: number) {
        if (!canRun()) return
        if (prior !== 0) time += Math.min(200, now - prior) * 0.001 * (options.speed ?? 1)
        prior = now
        render()
        const cap = (stage?.view.width ?? 0) * (stage?.view.height ?? 0)
        const hz = Math.min(fps, cap > 4800000 ? 12 : cap > 3000000 ? 18 : 30)
        timer = setTimeout(
            () => {
                id = requestAnimationFrame(run)
            },
            Math.max(2, 1000 / hz - 7 - (performance.now() - now))
        )
    }
    function stop() {
        clearTimeout(timer)
        cancelAnimationFrame(id)
        prior = 0
    }
    function sync() {
        stop()
        if (canRun()) id = requestAnimationFrame(run)
    }
    const observer =
        typeof IntersectionObserver === 'function'
            ? new IntersectionObserver((entries) => {
                  visible = entries[0]?.isIntersecting ?? true
                  sync()
              })
            : undefined
    const sizing = typeof ResizeObserver === 'function' ? new ResizeObserver(queueResize) : undefined
    resize()
    sizing?.observe(canvas)
    observer?.observe(canvas)
    window.addEventListener('resize', queueResize)
    document.addEventListener('visibilitychange', sync)
    sync()
    return {
        pause(value: boolean) {
            paused = value
            sync()
        },
        destroy() {
            destroyed = true
            stop()
            clearTimeout(resizeTimer)
            detachWorker()
            paint = undefined
            observer?.disconnect()
            sizing?.disconnect()
            window.removeEventListener('resize', queueResize)
            document.removeEventListener('visibilitychange', sync)
        }
    }
}
