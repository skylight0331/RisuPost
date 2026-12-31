/** Normalized source coordinates. Reopening a crop always starts from the
 * original file, never a compressed preview or the previously cut image. */
export type ArtCrop = { x: number; y: number; w: number; h: number }
export type CropHandle = 'tl' | 'tr' | 'bl' | 'br' | 'move'
export const whole: ArtCrop = { x: 0, y: 0, w: 1, h: 1 }
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))
const step = 0.04

export function readCrop(input: unknown): ArtCrop | undefined {
    const r = input as ArtCrop
    if (
        !r ||
        ![r.x, r.y, r.w, r.h].every(Number.isFinite) ||
        r.x < 0 ||
        r.y < 0 ||
        r.w < step - 1e-6 ||
        r.h < step - 1e-6 ||
        r.x + r.w > 1 + 1e-6 ||
        r.y + r.h > 1 + 1e-6
    )
        return
    return { x: r.x, y: r.y, w: r.w, h: r.h }
}
export function reshape(r: ArtCrop, handle: CropHandle, dx: number, dy: number): ArtCrop {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return r
    if (handle === 'move') return { ...r, x: clamp(r.x + dx, 0, 1 - r.w), y: clamp(r.y + dy, 0, 1 - r.h) }
    const x = handle.endsWith('l') ? clamp(r.x + dx, 0, r.x + r.w - step) : r.x
    const y = handle.startsWith('t') ? clamp(r.y + dy, 0, r.y + r.h - step) : r.y
    const right = handle.endsWith('r') ? clamp(r.x + r.w + dx, x + step, 1) : r.x + r.w
    const bottom = handle.startsWith('b') ? clamp(r.y + r.h + dy, y + step, 1) : r.y + r.h
    return { x, y, w: right - x, h: bottom - y }
}
export function cropPixels(r: ArtCrop, width: number, height: number) {
    if (!readCrop(r) || ![width, height].every((n) => Number.isSafeInteger(n) && n >= 1 && n <= 32768)) return
    // Stay within the visible selection down to the pixel boundary.
    const x = clamp(Math.ceil(r.x * width - 1e-6), 0, width - 1)
    const y = clamp(Math.ceil(r.y * height - 1e-6), 0, height - 1)
    const w = clamp(Math.floor((r.x + r.w) * width + 1e-6) - x, 1, width - x)
    const h = clamp(Math.floor((r.y + r.h) * height + 1e-6) - y, 1, height - y)
    return { x, y, w, h }
}
export function cropRatio(width: number, height: number, ratio: number): ArtCrop {
    if (width <= 0 || height <= 0 || ratio <= 0) return whole
    const w = clamp((height * ratio) / width, step, 1)
    const h = clamp(width / (height * ratio), step, 1)
    return { x: (1 - w) / 2, y: (1 - h) / 2, w, h }
}
export async function slicedImage(input: HTMLImageElement, r: ArtCrop) {
    const src = cropPixels(r, input.naturalWidth, input.naturalHeight)
    if (!src) throw Error('Invalid crop')
    const canvas = document.createElement('canvas')
    try {
        const scale = Math.min(1, 2048 / Math.max(src.w, src.h))
        const width = (canvas.width = Math.max(1, Math.round(src.w * scale)))
        const height = (canvas.height = Math.max(1, Math.round(src.h * scale)))
        const context = canvas.getContext('2d')
        if (!context) throw Error('Canvas unavailable')
        context.imageSmoothingQuality = 'high'
        context.drawImage(input, src.x, src.y, src.w, src.h, 0, 0, width, height)
        const blob = await new Promise<Blob>((resolve) => canvas.toBlob(resolve, 'image/png'))
        if (!blob?.size) throw Error('Image encoding failed')
        return { data: blob, width, height, ext: 'png' }
    } finally {
        canvas.width = canvas.height = 0
    }
}
