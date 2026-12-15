// Keep at most one page and one source tile as raw pixels. The old export
// kept a canvas per message, then allocated a second full-height bitmap.
// Long rooms now produce numbered, lossless PNGs in a single ZIP download.
import { getFontEmbedCSS, toCanvas } from 'html-to-image'
import { Zip, ZipPassThrough } from 'fflate'

const PAGE_PIXELS = 6_000_000
const MAX_EDGE = 8192

export function imagePageSize(width: number, density: number) {
    const ratio = Math.min(2, Math.max(1, density), 2048 / Math.max(1, width))
    const w = Math.max(1, Math.ceil(width * ratio))
    return { width: w, height: Math.min(MAX_EDGE, Math.floor(PAGE_PIXELS / w)), ratio }
}

function encode(canvas: HTMLCanvasElement) {
    return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(b => b ? resolve(b) : reject(Error('Could not encode a PNG page')), 'image/png')
    })
}

// A single large reply can exceed the whole budget. Always make progress
// and let the page tiler split it into as many PNGs as needed.
export function captureEnd(rows: readonly { data: string }[], start: number, total: number) {
    let chars = 0
    let end = start
    while (end < Math.min(start + 12, total)) {
        const length = rows[end]?.data?.length || 0
        if (end > start && chars + length > 60_000) break
        chars += length
        end++
    }
    return end
}

export async function captureChat(rows: AsyncIterable<HTMLElement>, signal?: AbortSignal): Promise<{ file: Blob, ext: string }> {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('Canvas unavailable')
    let y = 0
    let dimensions: ReturnType<typeof imagePageSize> | undefined
    let css: string | undefined
    let background = ''
    let first: Blob | null = null
    let zip: Zip | undefined
    let count = 0
    const parts: Blob[] = []

    async function append(blob: Blob) {
        const entry = new ZipPassThrough('chat-' + String(++count).padStart(5, '0') + '.png')
        zip!.add(entry)
        entry.push(new Uint8Array(await blob.arrayBuffer()), true)
    }

    async function finishPage() {
        if (!dimensions || !y) return
        let output = canvas
        if (y < canvas.height) {
            output = document.createElement('canvas')
            output.width = canvas.width
            output.height = y
            const crop = output.getContext('2d')
            if (!crop) throw Error('Canvas unavailable')
            crop.drawImage(canvas, 0, 0)
        }
        const blob = await encode(output)
        if (output !== canvas) output.width = output.height = 0
        if (!zip && !first) first = blob
        else {
            if (!zip) {
                zip = new Zip((err, data) => {
                    if (err) throw err
                    parts.push(new Blob([new Uint8Array(data)]))
                })
                await append(first!)
                first = null
            }
            await append(blob)
        }
        y = 0
    }

    try {
        for await (const row of rows) {
            const width = Math.ceil(row.getBoundingClientRect().width)
            const height = Math.ceil(row.getBoundingClientRect().height)
            if (width <= 0 || height <= 0) continue
            if (!dimensions) {
                dimensions = imagePageSize(width, window.devicePixelRatio || 1)
                canvas.width = dimensions.width
                canvas.height = dimensions.height
                background = getComputedStyle(row).getPropertyValue('--risu-theme-bgcolor').trim() || getComputedStyle(document.body).backgroundColor
                css = await getFontEmbedCSS(row).catch(() => '')
            }
            const scale = dimensions.width / width
            const rowHeight = Math.max(1, Math.round(height * scale))
            // Move whole messages to the next page whenever they fit.
            if (y && y + rowHeight > canvas.height) await finishPage()
            for (let offset = 0; offset < rowHeight;) {
                signal?.throwIfAborted()
                const h = Math.min(rowHeight - offset, canvas.height - y)
                if (y === 0) {
                    ctx.clearRect(0, 0, canvas.width, canvas.height)
                    ctx.fillStyle = background
                    ctx.fillRect(0, 0, canvas.width, canvas.height)
                }
                const tile = await toCanvas(row, {
                    width, height: h / scale, canvasWidth: canvas.width, canvasHeight: h,
                    style: { height: height + 'px', transform: 'translateY(-' + offset / scale + 'px)' },
                    pixelRatio: 1, fontEmbedCSS: css, skipFonts: !css,
                })
                signal?.throwIfAborted()
                ctx.drawImage(tile, 0, y)
                tile.width = tile.height = 0
                offset += h
                y += h
                if (y === canvas.height) await finishPage()
            }
        }
        await finishPage()
        if (zip) {
            zip.end()
            return { file: new Blob(parts, {type: 'application/zip'}), ext: 'zip' }
        }
        if (!first) throw Error('No messages to capture')
        return { file: first, ext: 'png' }
    } finally {
        canvas.width = canvas.height = 0
        zip?.terminate()
    }
}
