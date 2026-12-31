import { artId } from './illustrations'
import { maxPanels, type ComicLayout, type Reading } from './panelOptions'

export const bubbleKinds = ['speech', 'thought', 'caption', 'none'] as const
export const bubbleSpots = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const
export type ComicFrame = {
    ref: string, scene: string, seed?: number, text: string
    kind: typeof bubbleKinds[number], spot: typeof bubbleSpots[number]
}
export type ComicPage = { layout: ComicLayout, reading: Reading, frames: ComicFrame[] }
type Box = { x: number, y: number, width: number, height: number }

export function comicPage(value?: ComicPage): ComicPage | undefined {
    if (!Array.isArray(value?.frames) || value.frames.length < 1 || value.frames.length > maxPanels) return
    if (!value.frames.every(f => artId(f?.ref))) return
    return {
        layout: value.layout === 'strip' || value.layout === 'vertical' ? value.layout : 'page',
        reading: value.reading === 'rtl' ? 'rtl' : 'ltr',
        frames: value.frames.map(f => ({
            ref: f.ref, scene: typeof f.scene === 'string' ? f.scene.slice(0, 4000) : '',
            seed: Number.isInteger(f.seed) && f.seed >= 0 && f.seed <= 0xffffffff ? f.seed : undefined,
            text: typeof f.text === 'string' ? f.text.slice(0, 120) : '',
            kind: bubbleKinds.includes(f.kind) ? f.kind : 'speech',
            spot: bubbleSpots.includes(f.spot) ? f.spot : 'top-left',
        })),
    }
}

/** Keep logical order in storage. RTL mirrors columns only, never the art,
 * lettering or the order of top-to-bottom panels. */
export function panelGrid(page: Pick<ComicPage,'layout' | 'reading'> & {frames: {length:number}}) {
    const n = page.frames.length
    const strip = page.layout === 'strip'
    const columns = strip ? n : page.layout === 'vertical' || n <= 2 ? 1 : 2
    const rows = Math.ceil(n / columns)
    const gutter = page.layout === 'vertical' ? 46 : 14
    const width = strip ? Math.min(4096, 720 * n) : page.layout === 'vertical' ? 1000 : 1440
    const padding = 24
    const unit = (width - padding * 2 - gutter * (columns - 1)) / columns
    // Keep even a six-panel strip within a 4096px mobile canvas.
    const h = strip ? 660 : page.layout === 'vertical' ? Math.min(730, Math.floor((4096 - 2 * padding - (n - 1) * gutter) / n)) : 880
    const boxes = Array.from({ length:n }, (_, i) => {
        const lead = n % 2 === 1 && columns === 2
        const full = lead && !i
        const index = lead ? i + 1 : i
        const column = page.reading === 'rtl' ? columns - 1 - index % columns : index % columns
        return {
            x: full ? padding : padding + column * (unit + gutter),
            y: padding + Math.floor(index / columns) * (h + gutter),
            width: full ? width - 2 * padding : unit, height: h,
        }
    })
    return { width, height: 2 * padding + rows * h + (rows - 1) * gutter, boxes }
}

export function dialogue(text: string) {
    return [...text.matchAll(/["“「『]([^"“”「」『』\n]{1,120})["”」』]/gu)].map(m => m[1].trim()).filter(Boolean)
}

/** Balance short dialogue over its lines. Break at a word boundary when
 * possible, with a character fallback for long CJK runs without spaces. */
export function dialogueLines(text: string, budget: number, measure: (s:string) => number) {
    const lines: string[] = []
    for (const part of text.split('\n')) {
        const words = part.trim().split(/\s+/).filter(Boolean)
        if (!words.length) continue
        function fit(limit: number) {
            const rows: string[] = []
            let row = ''
            for (const word of words) {
                if (row && measure(row + ' ' + word) > limit) { rows.push(row); row = '' }
                if (row) row += ' '
                if (measure(word) <= limit) { row += word; continue }
                for (const c of word) {
                    if (row && measure(row + c) > limit) { rows.push(row); row = '' }
                    row += c
                }
            }
            if (row) rows.push(row)
            return rows
        }
        const initial = fit(budget)
        let best = initial
        if (initial.length > 1) {
            const longest = Math.max(...words.map(measure))
            let min = longest > budget ? 0 : longest
            let max = budget
            for (let i = 0; i < 7; i++) {
                const mid = (min + max) / 2
                const trial = fit(mid)
                if (trial.length > initial.length) min = mid
                else { max = mid; best = trial }
            }
        }
        lines.push(...best)
    }
    return lines
}

function drawBubble(ctx: CanvasRenderingContext2D, frame: ComicFrame, area: Box) {
    if (!frame.text.trim() || frame.kind === 'none') return
    ctx.save()
    const caption = frame.kind === 'caption'
    const right = frame.spot.endsWith('right')
    const bottom = frame.spot.startsWith('bottom')
    const spacing = 25
    const limit = area.width * (caption ? .82 : .64)
    let size = Math.min(43, Math.round(area.width * .052))
    let lines: string[]
    do {
        ctx.font = '600 ' + size + 'px system-ui, "Malgun Gothic", sans-serif'
        lines = dialogueLines(frame.text,limit,s => ctx.measureText(s).width)
        if (lines.length * size * 1.33 < area.height * .52 || size <= 21) break
        size -= 2
    } while (true)
    const leading = Math.round(size * 1.33)
    const maxLines = Math.max(1, Math.floor((area.height - 140) / leading))
    if (lines.length > maxLines) {
        lines.length = maxLines
        lines[maxLines - 1] = lines[maxLines - 1].slice(0, -1) + '…'
    }
    const w = Math.ceil(Math.max(...lines.map(l => ctx.measureText(l).width))) + 2 * spacing
    const h = lines.length * leading + 32
    const x = area.x + (right ? area.width - w - spacing : spacing)
    const y = area.y + (bottom ? area.height - h - spacing : spacing)
    ctx.lineWidth = 4
    ctx.fillStyle = '#fffefa'
    ctx.strokeStyle = '#18171d'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, caption ? 3 : Math.min(40, h * .44))
    ctx.fill()
    ctx.stroke()
    const ax = x + w * (right ? .36 : .64)
    const ay = bottom ? y : y + h
    const dir = bottom ? -1 : 1
    if (frame.kind === 'speech') {
        ctx.beginPath()
        ctx.moveTo(ax - 12, ay - dir * 3)
        ctx.lineTo(ax + (right ? -18 : 18), ay + 34 * dir)
        ctx.lineTo(ax + 12, ay - dir * 3)
        ctx.stroke()
        ctx.fill()
    } else if (frame.kind === 'thought') {
        for (const [dx,dy,r] of [[0,17,10],[12,40,6]]) {
            ctx.beginPath()
            ctx.arc(ax + dx * (right ? -1 : 1), ay + dy * dir, r, 0, Math.PI*2)
            ctx.fill()
            ctx.stroke()
        }
    }
    ctx.fillStyle = '#16151c'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    lines.forEach((line, i) => ctx.fillText(line, x + w / 2, y + 16 + leading * (i + .5), w - 16))
    ctx.restore()
}

/** Render a portable PNG. Individual inlays remain available for local
 * re-lettering without making an image request or changing the chat text. */
export async function renderComic(raw: ComicPage, read: (id: string) => Promise<{ type: string, data: Blob } | null>, signal: AbortSignal) {
    const page = comicPage(raw)
    if (!page) throw Error('Invalid comic page')
    signal.throwIfAborted()
    const { width, height, boxes } = panelGrid(page)
    const assets = await Promise.all(
        page.frames.map(async (frame) => {
            const asset = await read(artId(frame.ref))
            signal.throwIfAborted()
            if (asset?.type !== 'image' || !asset.data?.size || asset.data.size > 32 * 1024 * 1024)
                throw Error('Panel image unavailable')
            return asset.data
        })
    )
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('Canvas unavailable')
    try {
        ctx.fillStyle = '#fffefc'
        ctx.fillRect(0, 0, width, height)
        const decoded = await Promise.all(
            assets.map(async (blob) => {
                const url = URL.createObjectURL(blob)
                const img = new Image()
                try {
                    img.src = url
                    await img.decode()
                    return img
                } finally {
                    URL.revokeObjectURL(url)
                }
            })
        )
        signal.throwIfAborted()
        for (const [i, frame] of page.frames.entries()) {
            const img = decoded[i]
            const b = boxes[i]
            const scale = Math.max(b.width / img.naturalWidth, b.height / img.naturalHeight)
            const w = img.naturalWidth * scale, h = img.naturalHeight * scale
            ctx.save()
            ctx.beginPath()
            ctx.rect(b.x, b.y, b.width, b.height)
            ctx.clip()
            ctx.drawImage(img, b.x + (b.width - w) / 2, b.y + (b.height - h) / 2, w, h)
            drawBubble(ctx, frame, b)
            ctx.restore()
            ctx.lineWidth = 5
            ctx.strokeStyle = '#19181d'
            ctx.strokeRect(b.x, b.y, b.width, b.height)
        }
        const data = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('PNG export failed')), 'image/png'))
        signal.throwIfAborted()
        return { width, height, data, ext: 'png' }
    } finally {
        canvas.width = canvas.height = 1
    }
}
