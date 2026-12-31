import { drawBalloon } from './balloon'
import { sketch } from './pencil'
import { getInlayAssetBlob } from '../process/files/inlays'
import { artId } from '../postTools/illustrations'
import { downloadFile } from '../storage/fileIO'
import { type Sheet, type Frame, type Placed, placeLetters } from './comicLayout'
import { type Box, type Episode, unfinished } from './edition'

type Context = CanvasRenderingContext2D
const font = (size: number) =>
    '600 ' + size + 'px "Pretendard","Malgun Gothic","Apple SD Gothic Neo","Noto Sans CJK KR",sans-serif'
export function placements(ctx: Context, frame: Frame, manga: boolean) {
    return placeLetters(frame, manga, (text, size) => {
        ctx.font = font(size)
        return ctx.measureText(text).width
    })
}
function bubble(ctx: Context, p: Placed, b: Box, textOnly = false) {
    const { letter: l, rect: r, rows, line } = p
    const cx = r.x + r.w / 2,
        cy = r.y + r.h / 2
    const tx = b.x + (l.tailX * b.w) / 100,
        ty = b.y + (l.tailY * b.h) / 100
    const thin = l.kind === 'caption' || l.kind === 'cover'
    ctx.save()
    ctx.lineWidth = 3.6
    ctx.strokeStyle = '#16171b'
    ctx.fillStyle = '#fff'
    if (l.oval && (l.kind === 'speech' || l.kind === 'thought')) {
        drawBalloon(ctx, r, l, p.font, rows.length, textOnly ? undefined : { x: tx, y: ty })
    } else if (l.kind !== 'overlay') {
        ctx.beginPath()
        if (l.kind === 'shout') {
            for (let i = 0; i < 48; i++) {
                const angle = (i * Math.PI) / 24
                const length = i % 2 ? 1 : 1.16
                const dx = Math.sign(Math.cos(angle)) * Math.pow(Math.abs(Math.cos(angle)), 0.5)
                const dy = Math.sign(Math.sin(angle)) * Math.pow(Math.abs(Math.sin(angle)), 0.5)
                ctx.lineTo(cx + dx * length * r.w * 0.48, cy + dy * length * r.h * 0.48)
            }
            ctx.closePath()
        } else ctx.roundRect(r.x, r.y, r.w, r.h, thin ? 4 : Math.min(r.h * 0.42, r.w * 0.33))
        ctx.fill()
        if (l.kind !== 'cover') ctx.stroke()
        if (!textOnly && l.kind === 'speech' && !(tx > r.x && tx < r.x + r.w && ty > r.y && ty < r.y + r.h)) {
            const dx = tx - cx,
                dy = ty - cy
            const d = Math.hypot(dx, dy) || 1
            const f = 0.38 / Math.max(Math.abs(dx) / r.w, Math.abs(dy) / r.h)
            const px = cx + f * dx,
                py = cy + f * dy,
                wide = Math.min(d * 0.1, 16)
            ctx.beginPath()
            ctx.moveTo(px + (wide * dy) / d, py - (wide * dx) / d)
            ctx.lineTo(tx, ty)
            ctx.lineTo(px - (wide * dy) / d, py + (wide * dx) / d)
            ctx.stroke()
            ctx.fill()
        }
        if (!textOnly && l.kind === 'thought') {
            for (const [f, radius] of [
                [0.78, 11],
                [0.93, 6]
            ]) {
                ctx.beginPath()
                ctx.arc(cx + (tx - cx) * f, cy + (ty - cy) * f, radius, 0, 2 * Math.PI)
                ctx.fill()
                ctx.stroke()
            }
        }
    }
    ctx.fillStyle = '#15151a'
    ctx.font = font(p.font)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    rows.forEach((row, i) => {
        const y = cy + (i - (rows.length - 1) * 0.5) * line
        if (l.kind === 'overlay') {
            ctx.strokeStyle = 'white'
            ctx.lineWidth = 6
            ctx.strokeText(row, cx, y)
        }
        ctx.fillText(row, cx, y)
    })
    ctx.restore()
}
const IMAGE_CACHE_MAX = 24
const imageCache = new Map<string, Promise<HTMLImageElement>>()
const dotTileCache = new Map<number, HTMLCanvasElement>()
const interludeTileCache = new Map<boolean, HTMLCanvasElement>()

function loadImageCached(id: string) {
    const existing = imageCache.get(id)
    if (existing) {
        imageCache.delete(id)
        imageCache.set(id, existing)
        return existing
    }
    const pending = (async () => {
        const data = await getInlayAssetBlob(id)
        if (!data || data.type !== 'image') throw Error('asset')
        const url = URL.createObjectURL(data.data)
        try {
            const img = new Image()
            img.src = url
            await img.decode()
            return img
        } finally {
            URL.revokeObjectURL(url)
        }
    })()
    pending.catch(() => {
        if (imageCache.get(id) === pending) imageCache.delete(id)
    })
    imageCache.set(id, pending)
    while (imageCache.size > IMAGE_CACHE_MAX) {
        const oldest = imageCache.keys().next().value
        if (oldest === undefined) break
        imageCache.delete(oldest)
    }
    return pending
}

async function image(ref: string, signal: AbortSignal) {
    const id = artId(ref)
    if (!id) throw Error('asset')
    signal.throwIfAborted()
    const img = await loadImageCached(id)
    signal.throwIfAborted()
    return img
}

function dotTile(dots: number) {
    let tile = dotTileCache.get(dots)
    if (!tile) {
        tile = document.createElement('canvas')
        tile.width = tile.height = 10
        const c = tile.getContext('2d')
        if (c) {
            c.fillStyle = 'rgba(15,15,20,.32)'
            c.beginPath()
            c.arc(5, 5, 0.04 * dots, 0, Math.PI * 2)
            c.fill()
        }
        if (dotTileCache.size >= 32) dotTileCache.clear()
        dotTileCache.set(dots, tile)
    }
    return tile
}

function interludeTile(night: boolean) {
    let tile = interludeTileCache.get(night)
    if (!tile) {
        tile = document.createElement('canvas')
        tile.width = tile.height = 18
        const dot = tile.getContext('2d')
        if (dot) {
            dot.fillStyle = night ? '#fff' : '#151515'
            for (const n of [4.5, 13.5]) {
                dot.beginPath()
                dot.arc(n, n, 3, 0, Math.PI * 2)
                dot.fill()
            }
        }
        interludeTileCache.set(night, tile)
    }
    return tile
}

export type PageLook = Pick<Episode, 'tone' | 'dots' | 'format' | 'paper'>
function draw(ctx: Context, img: HTMLImageElement, { cut, box: b }: Frame, look: PageLook) {
    const crop = cut.crop ?? { x: 0, y: 0, w: 100, h: 100 }
    const sw = (img.naturalWidth * crop.w) / 100,
        sh = (img.naturalHeight * crop.h) / 100
    const sx = (img.naturalWidth * crop.x) / 100,
        sy = (img.naturalHeight * crop.y) / 100
    const scale = (cut.fit ? Math.min : Math.max)(b.w / sw, b.h / sh) * cut.zoom
    ctx.save()
    const contrast = look.tone === 'ink' ? 1.32 : 1
    const filter = typeof ctx.filter === 'string'
    if (filter && look.tone !== 'color') ctx.filter = 'grayscale(1) contrast(' + contrast + ')'
    ctx.drawImage(
        img,
        sx,
        sy,
        sw,
        sh,
        b.x + ((b.w - sw * scale) * cut.x) / 100,
        b.y + ((b.h - sh * scale) * cut.y) / 100,
        sw * scale,
        sh * scale
    )
    ctx.restore()
    if (!filter && look.tone !== 'color') {
        const data = ctx.getImageData(b.x, b.y, b.w, b.h),
            v = data.data
        for (let i = 0; i < v.length; i += 4) {
            const light = 0.213 * v[i] + 0.715 * v[i + 1] + 0.072 * v[i + 2]
            v[i] = v[i + 1] = v[i + 2] = (light - 128) * contrast + 128
        }
        ctx.putImageData(data, b.x, b.y)
    }
    if (look.dots > 0) {
        const pat = ctx.createPattern(dotTile(look.dots), 'repeat')
        if (pat) {
            ctx.fillStyle = pat
            ctx.fillRect(b.x, b.y, b.w, b.h)
        }
    }
}

/** A lettered interlude without artwork. Nothing is drawn over an imported
 * image. Deterministic so the preview and the saved strip match exactly. */
function interlude(ctx: Context, { cut, box: b }: Frame, look: PageLook) {
    const night = cut.textBackground === 'night'
    const mono = look.format === 'manga' || look.tone !== 'color'
    const ramp = ctx.createLinearGradient(b.x, b.y, b.x + b.w * 0.28, b.y + b.h)
    const colors = night
        ? mono
            ? ['#0d0d0d', '#242424', '#585858']
            : ['#121a35', '#3d4564', '#956786']
        : mono
          ? ['#e8e8e8', '#fff', '#f6f6f6']
          : ['#c7d6ea', '#f6f3f3', '#f1d3c6']
    ramp.addColorStop(0, colors[0])
    ramp.addColorStop(0.62, colors[1])
    ramp.addColorStop(1, colors[2])
    ctx.fillStyle = cut.textBackground === 'blank' ? look.paper : ramp
    ctx.fillRect(b.x, b.y, b.w, b.h)
    if (cut.textBackground === 'blank') return
    ctx.save()
    if (mono) {
        ctx.globalAlpha = night ? 0.16 : 0.29
        const pat = ctx.createPattern(interludeTile(night), 'repeat')
        if (pat) {
            ctx.fillStyle = pat
            ctx.fillRect(b.x, b.y, b.w, b.h)
        }
        ctx.globalAlpha = 1
        const fade = ctx.createLinearGradient(b.x, b.y, b.x + b.w * 0.2, b.y + b.h)
        fade.addColorStop(0, 'transparent')
        fade.addColorStop(0.44, night ? '#1a1a1a' : '#fff')
        fade.addColorStop(1, 'transparent')
        ctx.fillStyle = fade
        ctx.fillRect(b.x, b.y, b.w, b.h)
    }
    if (night || !mono) {
        ctx.fillStyle = '#fff'
        for (let i = 1; i <= 52; i++) {
            const x = b.x + b.w * ((i * 0.618034) % 1),
                y = b.y + b.h * (((i * 71) % 101) / 101)
            ctx.globalAlpha = 0.3 + 0.65 * ((i * 0.33217) % 1)
            ctx.beginPath()
            ctx.arc(x, y, (i % 3) + 1.5, 0, 2 * Math.PI)
            ctx.fill()
            if (i % 13 === 0) {
                ctx.fillRect(x - 10, y - 1, 20, 2)
                ctx.fillRect(x - 1, y - 15, 2, 30)
            }
        }
    }
    ctx.restore()
}

export type PageIssue = { id: string; type: 'missing' | 'empty' | 'overlap' | 'overflow' }
export async function paint(
    canvas: HTMLCanvasElement,
    sheet: Sheet,
    look: PageLook,
    signal: AbortSignal,
    editing = false
) {
    canvas.width = sheet.w
    canvas.height = sheet.h
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('canvas')
    ctx.fillStyle = look.paper
    ctx.fillRect(0, 0, sheet.w, sheet.h)
    const issues: PageIssue[] = []
    const hits: { cut: string; placed: Placed }[] = []
    const images = new Map<string, HTMLImageElement>()
    const manga = look.format === 'manga'
    for (const frame of sheet.frames) {
        signal.throwIfAborted()
        const { cut, box: b } = frame
        ctx.save()
        ctx.beginPath()
        ctx.rect(b.x, b.y, b.w, b.h)
        ctx.clip()
        if (cut.ref && !cut.textOnly) {
            try {
                let img = images.get(cut.ref)
                if (!img) {
                    img = await image(cut.ref, signal)
                    images.set(cut.ref, img)
                }
                draw(ctx, img, frame, look)
            } catch {
                signal.throwIfAborted()
                issues.push({ id: cut.id, type: 'missing' })
            }
        } else {
            if (unfinished(cut)) issues.push({ id: cut.id, type: 'empty' })
            if (cut.textOnly) interlude(ctx, frame, look)
            else {
                ctx.fillStyle = '#e4e6eb'
                ctx.fillRect(b.x, b.y, b.w, b.h)
            }
            if (editing && !cut.textOnly && cut.composition) sketch(ctx, frame, manga)
            else if (editing && !cut.textOnly) {
                ctx.strokeStyle = '#b1b4c1'
                ctx.lineWidth = 2
                ctx.beginPath()
                ctx.moveTo(b.x, b.y)
                ctx.lineTo(b.x + b.w, b.y + b.h)
                ctx.moveTo(b.x + b.w, b.y)
                ctx.lineTo(b.x, b.y + b.h)
                ctx.stroke()
            }
        }
        const letters = placements(ctx, frame, manga)
        for (const placed of letters) {
            if (placed.overflow) issues.push({ id: cut.id, type: 'overflow' })
            if (placed.overlap) issues.push({ id: cut.id, type: 'overlap' })
            bubble(ctx, placed, b, cut.textOnly)
            hits.push({ cut: cut.id, placed })
        }
        if (manga) {
            ctx.strokeStyle = '#18191a'
            ctx.lineWidth = 9
            ctx.strokeRect(b.x, b.y, b.w, b.h)
        }
        if (editing && cut.guard) {
            const g = cut.guard
            ctx.strokeStyle = '#ee7d14'
            ctx.lineWidth = 5
            ctx.setLineDash([10, 8])
            ctx.strokeRect(b.x + (b.w * g.x) / 100, b.y + (b.h * g.y) / 100, (b.w * g.w) / 100, (b.h * g.h) / 100)
        }
        ctx.restore()
    }
    return { issues, hits }
}
export function exportName(title: string) {
    return (
        title
            .trim()
            .replace(/[/\\:*?"<>|\x00-\x1f]/g, '_')
            .slice(0, 90)
            .replace(/[. ]+$/g, '') || 'RisuPost'
    )
}
export async function printPages(
    episode: Episode,
    pages: Sheet[],
    signal: AbortSignal,
    progress: (page: number) => void,
    zip: boolean
) {
    const chunks: BlobPart[] = []
    const { Zip, ZipPassThrough } = await import('fflate')
    const archive = new Zip((err, data) => {
        if (err) throw err
        chunks.push(data as Uint8Array<ArrayBuffer>)
    })
    const base = exportName(episode.title)
    const canvas = document.createElement('canvas')
    try {
        for (const page of pages) {
            progress(page.number)
            const result = await paint(canvas, page, episode, signal)
            const issue = result.issues.find((i) => i.type !== 'overlap')
            if (issue) throw Error(issue.type)
            const blob = await new Promise<Blob>((resolve, reject) =>
                canvas.toBlob((data) => (data ? resolve(data) : reject(Error('canvas'))), 'image/png')
            )
            signal.throwIfAborted()
            const filename = base + '_' + String(page.number).padStart(3, '0') + '.png'
            if (!zip) {
                await downloadFile(filename, blob)
                return
            }
            const entry = new ZipPassThrough(filename)
            archive.add(entry)
            entry.push(new Uint8Array(await blob.arrayBuffer()), true)
        }
        signal.throwIfAborted()
        archive.end()
        await downloadFile(base + '.zip', new Blob(chunks, { type: 'application/zip' }))
    } finally {
        canvas.width = canvas.height = 1
    }
}
