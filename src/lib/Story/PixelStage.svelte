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

    $effect(() => {
        const host = holder
        if (!host || !signature) return
        const scene = untrack(() => sceneFrom(code))
        if (!scene) return
        let closed = false,
            canvas: HTMLCanvasElement,
            player: ReturnType<typeof play> | undefined
        const settings = untrack(() => config)
        failed = false
        if (!settings.scaleTime) scene.time = 'afternoon'
        if (!settings.weather) scene.weather = 'clear'
        function ready() {
            if (closed) return
            const old = active
            active = canvas
            canvas.style.opacity = '1'
            if (old && old !== canvas) {
                if (reduced || sample) old.remove()
                else setTimeout(() => old.remove(), 360)
            }
            onReady?.()
        }
        async function run() {
            const { play } = await import('src/ts/story/pixel/player')
            if (closed) return
            canvas = document.createElement('canvas')
            canvas.style.opacity = '0'
            if (!reduced && !sample) canvas.style.transition = 'opacity .32s ease'
            host.appendChild(canvas)
            player = play(canvas, scene, {
                paused,
                still: reduced || sample,
                fps: settings.fps,
                speed: settings.speed / 100,
                intensity: settings.strength / 100,
                quality: sample ? 'economy' : settings.quality,
                camera: settings.focus >= 0 ? settings.focus : undefined,
                zoom: settings.zoom / 100,
                worker: () =>
                    new Worker(new URL('../../ts/story/pixel/worker.ts', import.meta.url), { type: 'module' }),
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
            player?.destroy()
            if (current === player) current = undefined
            if (canvas !== active) canvas?.remove()
        }
    })
    $effect(() => {
        const stop = paused
        current?.pause(stop)
    })
    onDestroy(() => active?.remove())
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
