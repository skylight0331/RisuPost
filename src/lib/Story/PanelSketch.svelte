<script lang="ts">
    import type { Cut } from 'src/ts/story/edition'
    import type { Sheet } from 'src/ts/story/comicLayout'
    import { sketch } from 'src/ts/story/pencil'

    let {
        cut,
        sheet,
        page = false,
        manga,
        label
    }: {
        cut: Cut
        sheet?: Sheet
        page?: boolean
        manga: boolean
        label: string
    } = $props()
    let canvas: HTMLCanvasElement
    $effect(() => {
        if (!canvas) return
        const box = sheet?.frames.find((f) => f.cut.id === cut.id)?.box
        const ratio = page && sheet ? sheet.h / sheet.w : box ? box.h / box.w : cut.ratio || 1
        const w = Math.round(580 / Math.max(1, ratio)),
            h = Math.max(1, Math.round(w * ratio))
        canvas.width = w
        canvas.height = h
        const g = canvas.getContext('2d')
        if (!g) return
        if (sheet && page) {
            g.fillStyle = '#fffefa'
            g.fillRect(0, 0, w, h)
            g.scale(w / sheet.w, h / sheet.h)
            for (const frame of sheet.frames) {
                const b = frame.box
                g.save()
                g.beginPath()
                g.rect(b.x, b.y, b.w, b.h)
                g.clip()
                sketch(g, frame, manga)
                g.restore()
                g.strokeStyle = '#374253'
                g.lineWidth = 6
                g.strokeRect(b.x, b.y, b.w, b.h)
            }
        } else sketch(g, { box: { x: 0, y: 0, w, h }, cut }, manga)
    })
</script>

<canvas bind:this={canvas} aria-label={label}></canvas>

<style>
    canvas {
        display: block;
        max-width: 100%;
        max-height: var(--guide-height, 188px);
        height: auto;
        margin: auto;
        border-radius: 4px;
    }
</style>
