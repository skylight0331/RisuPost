<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { sceneFrom, titleOf } from 'src/ts/story/pixel/catalog'
    import type { play } from 'src/ts/story/pixel/player'
    import type { StageSettings } from 'src/ts/story/stageSettings'

    let {
        code,
        config,
        ko,
        reduced = false,
        paused = false,
        sample = false,
        onReady
    }: {
        code: string
        config: StageSettings
        ko: boolean
        reduced?: boolean
        paused?: boolean
        sample?: boolean
        onReady?: () => void
    } = $props()
    let holder = $state<HTMLDivElement>()
    let current: ReturnType<typeof play> | undefined
    let active: HTMLCanvasElement | undefined
    let sharedWorker: Worker | undefined
    const retiring = new Map<HTMLCanvasElement, ReturnType<typeof setTimeout>>()
    let zOrder = 1
    let failed = $state(false)
    const label = $derived(sceneFrom(code))
    const signature = $derived(
        JSON.stringify([
            code,
            config.scaleTime,
            config.weather,
            config.quality,
            config.fps,
            config.strength,
            config.speed,
            config.focus,
            config.zoom,
            reduced,
            sample
        ])
    )

    function ensureWorker() {
        if (typeof OffscreenCanvas !== 'function' || typeof Worker !== 'function') return undefined
        if (!sharedWorker) {
            try {
                sharedWorker = new Worker(new URL('../../ts/story/pixel/worker.ts', import.meta.url), {
                    type: 'module'
                })
            } catch {
                sharedWorker = undefined
            }
        }
        return sharedWorker
    }

    function retireCanvas(old: HTMLCanvasElement | undefined, instant: boolean) {
        if (!old) return
        const existing = retiring.get(old)
        if (existing) clearTimeout(existing)
        if (instant) {
            retiring.delete(old)
            old.remove()
            return
        }
        const timer = setTimeout(() => {
            retiring.delete(old)
            old.remove()
        }, 900)
        retiring.set(old, timer)
    }

    $effect(() => {
        const host = holder
        if (!host || !signature) return
        const scene = untrack(() => sceneFrom(code))
        if (!scene) return
        let closed = false,
            canvas: HTMLCanvasElement | undefined,
            player: ReturnType<typeof play> | undefined,
            fadeFrame = 0
        const settings = untrack(() => config)
        failed = false
        if (!settings.scaleTime) scene.time = 'afternoon'
        if (!settings.weather) scene.weather = 'clear'
        const instant = reduced || sample

        function ready() {
            if (closed || !canvas) return
            const incoming = canvas
            const old = active
            active = incoming
            if (instant) {
                incoming.style.opacity = '1'
                retireCanvas(old && old !== incoming ? old : undefined, true)
                onReady?.()
                return
            }
            // Force a layout + rAF commit before transitioning opacity so even synchronous
            // non-Worker fallbacks crossfade smoothly (pixel-bg 0.85s cinematic curve).
            void incoming.getBoundingClientRect()
            fadeFrame = requestAnimationFrame(() => {
                if (closed) return
                incoming.style.transition = 'opacity 0.85s cubic-bezier(0.25, 0.1, 0.25, 1)'
                incoming.style.opacity = '1'
                if (old && old !== incoming) retireCanvas(old, false)
                onReady?.()
            })
        }

        async function run() {
            const { play } = await import('src/ts/story/pixel/player')
            if (closed) return
            canvas = document.createElement('canvas')
            canvas.style.opacity = '0'
            canvas.style.transition = 'none'
            canvas.style.zIndex = String(++zOrder)
            host.appendChild(canvas)
            // Reuse one warm Web Worker across scene changes to eliminate cold-boot stutter.
            // Small static economy samples render directly without spinning up a fresh Worker.
            const worker = sample ? undefined : ensureWorker()
            player = play(canvas, scene, {
                paused,
                still: instant,
                fps: settings.fps,
                speed: settings.speed / 100,
                intensity: settings.strength / 100,
                quality: sample ? 'economy' : settings.quality,
                camera: settings.focus >= 0 ? settings.focus : undefined,
                zoom: settings.zoom / 100,
                sharedWorker: worker,
                onReady: ready
            })
            current = player
        }
        void run().catch(() => {
            if (!closed) {
                failed = true
                canvas?.remove()
                onReady?.()
            }
        })
        return () => {
            closed = true
            cancelAnimationFrame(fadeFrame)
            player?.destroy()
            if (current === player) current = undefined
            if (canvas && canvas !== active) canvas.remove()
        }
    })
    $effect(() => {
        const stop = paused
        current?.pause(stop)
    })
    onDestroy(() => {
        for (const [el, timer] of retiring) {
            clearTimeout(timer)
            el.remove()
        }
        retiring.clear()
        active?.remove()
        sharedWorker?.terminate()
        sharedWorker = undefined
    })
</script>

<div class="rp-pixels" bind:this={holder} role="img" aria-label={label ? titleOf(label, ko) : ''}>
    {#if failed}<span>{ko ? '배경을 그리지 못했어요.' : 'Could not draw the backdrop.'}</span>{/if}
</div>

<style>
    .rp-pixels,
    .rp-pixels :global(canvas) {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        pointer-events: none;
    }
    .rp-pixels {
        overflow: hidden;
        isolation: isolate;
    }
    span {
        position: absolute;
        inset: 8% 10%;
        color: inherit;
        font-size: 0.78rem;
    }
</style>
