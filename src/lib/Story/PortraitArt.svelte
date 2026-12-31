<script lang="ts">
    import { getFileSrc } from 'src/ts/globalApi.svelte'
    import { frameBounds, paintSprite, type Bounds, type Matte } from 'src/ts/story/matte'
    import { localAsset } from 'src/ts/story/vnCast'
    import type { MarkStroke } from 'src/ts/story/stageSettings'
    let {
        asset,
        opt,
        strokes = [],
        name,
        report
    }: {
        asset: string
        opt: Matte
        strokes?: MarkStroke[]
        name: string
        report?: (aspect: number, bounds: Bounds) => void
    } = $props()
    let canvas = $state<HTMLCanvasElement>()
    let loaded = $state.raw<HTMLImageElement>()
    let error = $state(false)
    let ready = $state(false)
    let rendered = $state('')
    export function snapshot() {
        return ready && asset === rendered ? canvas : undefined
    }
    const settings = $derived(JSON.stringify([opt, strokes]))
    $effect(() => {
        let gone = false
        const file = asset
        error = false
        loaded = undefined
        ready = false
        const image = new Image()
        void (async () => {
            if (!localAsset(file)) throw Error('image')
            image.src = await getFileSrc(file)
            if (gone || !image.src) return
            await image.decode()
            if (!gone) loaded = image
        })().catch(() => {
            if (!gone) {
                error = true
                report?.(0.75, frameBounds)
            }
        })
        return () => {
            gone = true
        }
    })
    $effect(() => {
        const input = loaded,
            out = canvas,
            options = settings
        if (!input || !out) return
        const frame = requestAnimationFrame(() => {
            try {
                const [opt, mask] = JSON.parse(options)
                const info = paintSprite(out, input, opt, mask)
                report?.(input.naturalWidth / input.naturalHeight, info)
                rendered = asset
                ready = true
            } catch {
                error = true
            }
        })
        return () => cancelAnimationFrame(frame)
    })
</script>

<canvas bind:this={canvas} style:visibility={ready ? 'visible' : 'hidden'} aria-label={name}></canvas>
{#if error}<span>{name}</span>{/if}

<style>
    canvas {
        display: block;
        width: 100%;
        height: 100%;
        max-width: none;
        max-height: none;
        pointer-events: none;
    }
    span {
        position: absolute;
        inset: 0;
        display: grid;
        place-items: center;
        opacity: 0.55;
        font-size: 18px;
        color: white;
        text-shadow: 0 2px 6px black;
    }
</style>
