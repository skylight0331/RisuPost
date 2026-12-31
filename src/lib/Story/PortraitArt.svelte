<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { getFileSrc } from 'src/ts/globalApi.svelte'
    import {
        frameBounds,
        getCachedSprite,
        peekCachedSprite,
        loadSpriteImage,
        type Bounds,
        type CachedSprite,
        type Matte
    } from 'src/ts/story/matte'
    import { createWebGLPuppet, type PuppetController } from 'src/ts/story/puppet'
    import { localAsset } from 'src/ts/story/vnCast'
    import type { MarkStroke } from 'src/ts/story/stageSettings'

    let {
        asset,
        opt,
        strokes = [],
        name,
        report,
        puppet = false,
        power = 0.5,
        breath = true,
        sway = true,
        head = true,
        speaking = false,
        still = false,
        paused = false
    }: {
        asset: string
        opt: Matte
        strokes?: MarkStroke[]
        name: string
        report?: (aspect: number, bounds: Bounds) => void
        puppet?: boolean
        power?: number
        breath?: boolean
        sway?: boolean
        head?: boolean
        speaking?: boolean
        still?: boolean
        paused?: boolean
    } = $props()

    let glCanvas = $state<HTMLCanvasElement>()
    let fallbackCanvas = $state<HTMLCanvasElement>()
    let prevCanvas = $state<HTMLCanvasElement>()
    let loaded = $state.raw<{ file: string; image: HTMLImageElement }>()
    let error = $state(false)
    let ready = $state(false)
    let crossfading = $state(false)
    let rendered = $state('')
    let webglActive = $state(false)
    let currentSprite = $state.raw<CachedSprite>()
    let controller: PuppetController | null = null
    let fadeTimer: ReturnType<typeof setTimeout> | undefined
    let lastReportedKey = ''

    export function snapshot() {
        return ready && asset === rendered ? currentSprite?.canvas : undefined
    }

    /** Alpha-accurate hit test so clicking transparent sprite margins passes through. */
    export function opaqueAt(normX: number, normY: number): boolean {
        const s = currentSprite
        if (!s || !s.alphaMap.length) return true
        const x = Math.max(0, Math.min(s.alphaW - 1, Math.floor(normX * s.alphaW)))
        const y = Math.max(0, Math.min(s.alphaH - 1, Math.floor(normY * s.alphaH)))
        return s.alphaMap[y * s.alphaW + x] > 36
    }

    const settings = $derived(JSON.stringify([opt, strokes]))

    function applySprite(file: string, sprite: CachedSprite) {
        const out = fallbackCanvas
        const prev = prevCanvas
        const hadPrevious = ready && rendered && rendered !== file
        currentSprite = sprite
        if (controller && webglActive) {
            controller.setSource(sprite.canvas, !hadPrevious)
        } else if (out) {
            // Preserve previous frame on prevCanvas for a zero-blink 250ms crossfade
            if (hadPrevious && prev && !still && out.width > 1 && out.height > 1) {
                if (prev.width !== out.width || prev.height !== out.height) {
                    prev.width = out.width
                    prev.height = out.height
                }
                const pctx = prev.getContext('2d')
                pctx?.clearRect(0, 0, prev.width, prev.height)
                pctx?.drawImage(out, 0, 0)
                crossfading = true
                clearTimeout(fadeTimer)
                fadeTimer = setTimeout(() => (crossfading = false), 260)
            }
            if (out.width !== sprite.canvas.width || out.height !== sprite.canvas.height) {
                out.width = sprite.canvas.width
                out.height = sprite.canvas.height
            }
            const ctx = out.getContext('2d')
            ctx?.clearRect(0, 0, out.width, out.height)
            ctx?.drawImage(sprite.canvas, 0, 0)
        }
        const reportKey = `${file}|${sprite.aspect}|${sprite.bounds.top}|${sprite.bounds.bottom}|${sprite.bounds.left}|${sprite.bounds.right}|${sprite.bounds.opaque}`
        if (reportKey !== lastReportedKey) {
            lastReportedKey = reportKey
            report?.(sprite.aspect, sprite.bounds)
        }
        rendered = file
        ready = true
        error = false
    }

    $effect(() => {
        const file = asset
        const options = settings
        const cacheKey = `${file}|${options}`
        error = false
        // Synchronous zero-stall fast path when sprite is already in the LRU cache
        const cached = peekCachedSprite(cacheKey)
        if (cached) {
            loaded = undefined
            untrack(() => applySprite(file, cached))
            return
        }
        let gone = false
        void (async () => {
            if (!localAsset(file)) throw Error('image')
            const image = await loadSpriteImage(file, getFileSrc)
            if (!gone) loaded = { file, image }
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
        const usePuppet = puppet && !still
        const canvas = glCanvas
        const actor = name
        if (!usePuppet || !canvas) {
            controller?.destroy()
            controller = null
            webglActive = false
            return
        }
        const ctrl = createWebGLPuppet(canvas, actor, {
            power,
            breath,
            sway,
            head,
            speaking,
            still,
            paused
        })
        if (!ctrl) {
            webglActive = false
            return
        }
        controller = ctrl
        webglActive = true
        if (currentSprite) ctrl.setSource(currentSprite.canvas, true)
        return () => {
            ctrl.destroy()
            if (controller === ctrl) controller = null
            webglActive = false
        }
    })

    $effect(() => {
        controller?.update({ power, breath, sway, head, speaking, still, paused })
    })

    $effect(() => {
        const entry = loaded
        const options = settings
        if (!entry) return
        const currentOpt = untrack(() => opt)
        const currentStrokes = untrack(() => strokes)
        const frame = requestAnimationFrame(() => {
            try {
                const cacheKey = `${entry.file}|${options}`
                const sprite = getCachedSprite(cacheKey, entry.image, currentOpt, currentStrokes)
                applySprite(entry.file, sprite)
            } catch {
                error = true
            }
        })
        return () => cancelAnimationFrame(frame)
    })

    onDestroy(() => {
        clearTimeout(fadeTimer)
        controller?.destroy()
        controller = null
    })
</script>

<canvas
    bind:this={prevCanvas}
    class="prev"
    class:show={crossfading && !webglActive}
    aria-hidden="true"
></canvas>
<canvas
    bind:this={fallbackCanvas}
    class:fadeIn={crossfading && !webglActive}
    style:visibility={ready && !webglActive ? 'visible' : 'hidden'}
    aria-label={webglActive ? undefined : name}
    aria-hidden={webglActive}
></canvas>
<canvas
    bind:this={glCanvas}
    class="puppet-canvas"
    style:visibility={ready && webglActive ? 'visible' : 'hidden'}
    aria-label={webglActive ? name : undefined}
    aria-hidden={!webglActive}
></canvas>
{#if error}<span>{name}</span>{/if}

<style>
    canvas {
        position: absolute;
        inset: 0;
        display: block;
        width: 100%;
        height: 100%;
        max-width: none;
        max-height: none;
        pointer-events: none;
    }
    canvas.prev {
        opacity: 0;
        visibility: hidden;
    }
    canvas.prev.show {
        visibility: visible;
        animation: sprite-fade-out 0.25s ease-out forwards;
    }
    canvas.fadeIn {
        animation: sprite-fade-in 0.25s ease-out both;
    }
    @keyframes sprite-fade-out {
        from {
            opacity: 1;
        }
        to {
            opacity: 0;
        }
    }
    @keyframes sprite-fade-in {
        from {
            opacity: 0;
        }
        to {
            opacity: 1;
        }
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
