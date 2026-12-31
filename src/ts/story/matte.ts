import type { Artist, MarkStroke, StageSettings } from './stageSettings'
import { hash64 } from '../storage/chatFingerprint'

export type Matte = {
    remove: boolean
    threshold: number
    grow: number
    trim: number
    feather: number
    outline: number
    color: string
}
export type Bounds = {
    top: number
    bottom: number
    left: number
    right: number
    head: number
    center: number
    opaque: boolean
}
export const frameBounds: Bounds = { top: 0, bottom: 1, left: 0, right: 1, head: 0.33, center: 0.5, opaque: true }
export const bounded = (v: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Number.isFinite(v) ? v : min))
export function trimSettings(config: StageSettings, person: Artist = {}): Matte {
    const choose = person.outlineColor ?? config.outlineColor
    return {
        remove: person.cut === 'remove' || (person.cut !== 'keep' && config.knockout),
        threshold: bounded(person.threshold ?? config.threshold, 1, 130),
        grow: bounded(person.grow ?? config.grow, -10, 10),
        trim: bounded(person.trim ?? config.trim, 0, 48),
        feather: bounded(person.featherMask ?? config.featherMask, 0, 8),
        outline: bounded(person.outline ?? config.outline, 0, 12),
        color: /^#[0-9a-f]{6}$/i.test(choose) ? choose : '#ffffff'
    }
}
export const maskId = (asset: string) => hash64(asset)

/** Flood from the paper edges only. Disconnected regions such as white
 * shirts, teeth and eye highlights must survive background removal. */
function removePaper(rgba: Uint8ClampedArray, w: number, h: number, alpha: Uint8Array, threshold: number) {
    const samples: number[] = []
    const take = (x: number, y: number) => {
        const n = x + y * w
        if (alpha[n] > 230) samples.push(n * 4)
    }
    for (let i = 0; i < 13; i++) {
        const x = Math.round(((w - 1) * i) / 12),
            y = Math.round(((h - 1) * i) / 12)
        take(x, 0)
        take(0, y)
        take(w - 1, y)
    }
    const squared = (i: number, j: number) =>
        (rgba[i] - rgba[j]) ** 2 + (rgba[i + 1] - rgba[j + 1]) ** 2 + (rgba[i + 2] - rgba[j + 2]) ** 2
    const colors: number[] = []
    let rest = samples
    const band = Math.max(80, threshold ** 2 * 0.85)
    for (let c = 0; c < 3 && rest.length; c++) {
        let winner = -1,
            best = 0
        for (const i of rest) {
            let n = 0
            for (const j of rest) if (squared(i, j) < band) n++
            if (n > best) {
                winner = i
                best = n
            }
        }
        if (best < 7 || (colors.length && squared(winner, colors[0]) > band * 8)) break
        colors.push(winner)
        // A typical waist-up sprite touches the bottom edge. Never turn a
        // dark coat or hair into a second background on a flat color key.
        if (best > samples.length * 0.65) break
        rest = rest.filter((j) => squared(winner, j) >= band)
    }
    if (!colors.length) return
    const queue = new Uint32Array(w * h),
        visited = new Uint8Array(w * h)
    let read = 0,
        write = 0,
        removed = 0
    const max = threshold * threshold * 3
    const check = (i: number) => {
        if (visited[i]) return
        visited[i] = 1
        if (alpha[i] > 15) {
            let min = Infinity
            for (const c of colors) min = Math.min(min, squared(i * 4, c))
            if (min > max) return
            removed++
        }
        queue[write++] = i
    }
    for (let x = 0; x < w; x++) {
        check(x)
        check((h - 1) * w + x)
    }
    for (let y = 0; y < h; y++) {
        check(y * w)
        check(y * w + w - 1)
    }
    while (read < write) {
        const n = queue[read++]
        if (n % w !== 0) check(n - 1)
        if (n % w !== w - 1) check(n + 1)
        if (n >= w) check(n - w)
        if (n + w < w * h) check(n + w)
    }
    // Keep the original on solid or nearly blank images.
    if (removed && write < w * h * 0.985) {
        for (let i = 0; i < write; i++) alpha[queue[i]] = 0
        // On a smooth chroma matte, recover small strands and gaps between
        // locks of hair. Do not key internal grays, whites or dark clothes.
        const key = colors[0]
        const triplet = [rgba[key], rgba[key + 1], rgba[key + 2]]
        if (colors.length === 1 && Math.max(...triplet) - Math.min(...triplet) > 35 && removed > w * h * 0.08) {
            const exact = Math.min(550, max * 0.13)
            for (let i = 0; i < w * h; i++) if (alpha[i] && squared(i * 4, key) < exact) alpha[i] = 0
        }
    }
}

// Square morphology in linear time, including for a 3x mobile preview.
// The two passes visit independent rows then independent columns.
function filter(src: Uint8Array, w: number, h: number, r: number, type: 'expand' | 'shrink' | 'soft') {
    if (r < 1) return src
    const temp = new Uint8Array(w * h)
    const queue = new Int32Array(Math.max(w, h))
    const pass = (a: Uint8Array, out: Uint8Array, length: number, count: number, step: number, pitch: number) => {
        for (let y = 0; y < count; y++) {
            let head = 0,
                end = 0,
                j = 0,
                total = 0,
                from = 0
            const off = y * pitch
            for (let i = 0; i < length; i++) {
                const right = Math.min(length - 1, i + r),
                    left = Math.max(0, i - r)
                if (type === 'soft') {
                    while (j <= right) total += a[off + j++ * step]
                    while (from < left) total -= a[off + from++ * step]
                    out[off + i * step] = Math.round(total / (right - left + 1))
                } else {
                    while (j <= right) {
                        const value = a[off + j * step]
                        while (end > head) {
                            const last = a[off + queue[end - 1] * step]
                            if (type === 'expand' ? last >= value : last <= value) break
                            end--
                        }
                        queue[end++] = j++
                    }
                    while (head < end && queue[head] < left) head++
                    out[off + i * step] = a[off + queue[head] * step]
                }
            }
        }
    }
    pass(src, temp, w, h, 1, w)
    const result = new Uint8Array(w * h)
    pass(temp, result, h, w, w, 1)
    return result
}
function paintMask(alpha: Uint8Array, rgba: Uint8ClampedArray, w: number, h: number, stroke: MarkStroke) {
    const radius = bounded(Math.round(stroke.size * Math.min(w, h) * 0.5), 1, Math.ceil(Math.min(w, h) * 0.25))
    const circle = (cx: number, cy: number) => {
        for (let y = Math.max(0, cy - radius); y < Math.min(h, cy + radius + 1); y++) {
            const wide = Math.floor(Math.sqrt(radius ** 2 - (y - cy) ** 2))
            for (let x = Math.max(0, cx - wide); x < Math.min(w, cx + wide + 1); x++) {
                const i = y * w + x
                alpha[i] = stroke.restore ? rgba[i * 4 + 3] : 0
            }
        }
    }
    let lastX = 0,
        lastY = 0
    for (let i = 0; i + 1 < stroke.xy.length; i += 2) {
        const x = Math.round(bounded(stroke.xy[i], 0, 1) * (w - 1)),
            y = Math.round(bounded(stroke.xy[i + 1], 0, 1) * (h - 1))
        const steps = i ? Math.max(1, Math.ceil(Math.hypot(x - lastX, y - lastY) / Math.max(1, radius * 0.45))) : 1
        for (let j = 1; j <= steps; j++)
            circle(Math.round(lastX + ((x - lastX) * j) / steps), Math.round(lastY + ((y - lastY) * j) / steps))
        lastX = x
        lastY = y
    }
}
export function matte(rgba: Uint8ClampedArray, w: number, h: number, opt: Matte, brush: MarkStroke[] = []) {
    let alpha: Uint8Array = new Uint8Array(w * h)
    let clear = 0
    for (let i = 0; i < w * h; i++) {
        const value = rgba[i * 4 + 3]
        alpha[i] = value
        if (value < 8) clear++
    }
    const k = Math.max(w, h) / 800
    if (opt.remove && clear < w * h * 0.03) removePaper(rgba, w, h, alpha, opt.threshold)
    const trim = opt.remove ? Math.min(Math.floor(Math.min(w, h) * 0.22), Math.round(opt.trim * k)) : 0
    if (trim)
        for (let y = 0; y < h; y++) {
            if (y < trim || y >= h - trim) alpha.fill(0, y * w, (y + 1) * w)
            else {
                alpha.fill(0, y * w, y * w + trim)
                alpha.fill(0, (y + 1) * w - trim, (y + 1) * w)
            }
        }
    if (opt.remove && opt.grow)
        alpha = filter(alpha, w, h, Math.ceil(Math.abs(opt.grow) * k), opt.grow > 0 ? 'expand' : 'shrink')
    for (const stroke of brush) paintMask(alpha, rgba, w, h, stroke)
    if ((opt.remove || brush.length) && opt.feather) alpha = filter(alpha, w, h, Math.ceil(opt.feather * k), 'soft')
    return {
        alpha,
        border: opt.outline ? filter(alpha, w, h, Math.ceil(opt.outline * k), 'expand') : undefined,
        bounds: measure(alpha, w, h)
    }
}

/** Subject extents and an estimate of the head from the upper silhouette.
 * This is intentionally not a face/identity detector. */
export function measure(alpha: Uint8Array, w: number, h: number): Bounds {
    let top = h,
        bottom = -1,
        left = w,
        right = -1,
        count = 0
    const lines: { a: number; b: number; width: number }[] = []
    for (let y = 0; y < h; y++) {
        let a = w,
            b = -1,
            n = 0
        for (let x = 0; x < w; x++)
            if (alpha[y * w + x] > 100) {
                if (x < a) a = x
                b = x
                n++
            }
        count += n
        lines.push({ a, b, width: n })
        if (n < Math.max(1, w * 0.008)) continue
        left = Math.min(left, a)
        right = Math.max(right, b)
        top = Math.min(top, y)
        bottom = y
    }
    if (top >= bottom || left >= right || count > w * h * 0.975)
        return { ...frameBounds, head: bounded((w / h) * 0.49, 0.2, 0.6) }
    const height = bottom - top + 1
    const crown = lines.slice(top + Math.floor(height * 0.06), top + Math.ceil(height * 0.25))
    const xs = crown
        .filter((c) => c.width > 0)
        .map((c) => (c.a + c.b) / 2)
        .sort((a, b) => a - b)
    const center = xs[Math.floor(xs.length / 2)] ?? (left + right) / 2
    const widths = crown.map((c) => c.width).sort((a, b) => a - b)
    const breadth = widths[Math.floor(widths.length * 0.62)] ?? right - left
    const head = bounded((breadth * 1.06) / height, 0.12, 0.5)
    return {
        top: top / h,
        bottom: (bottom + 1) / h,
        left: left / w,
        right: (right + 1) / w,
        center: center / w,
        head: (head * height) / h,
        opaque: false
    }
}

export function paintSprite(canvas: HTMLCanvasElement, image: HTMLImageElement, opt: Matte, brush: MarkStroke[]) {
    const w = image.naturalWidth,
        h = image.naturalHeight
    if (!w || !h || w * h > 80000000) throw Error('image')
    const k = Math.min(1, 960 / Math.max(w, h))
    const sw = Math.max(1, Math.round(w * k)),
        sh = Math.max(1, Math.round(h * k))
    const work = document.createElement('canvas')
    work.width = sw
    work.height = sh
    const probe = work.getContext('2d', { willReadFrequently: true })
    probe.drawImage(image, 0, 0, sw, sh)
    const buffer = probe.getImageData(0, 0, sw, sh)
    const { alpha, border, bounds } = matte(buffer.data, sw, sh, opt, brush)
    // Measure on a small surface, retain the original sprite pixels.
    const factor = Math.min(1, 3072 / Math.max(w, h), Math.sqrt(5184000 / (w * h)))
    const width = (canvas.width = Math.max(1, Math.round(w * factor)))
    const height = (canvas.height = Math.max(1, Math.round(h * factor)))
    const dst = canvas.getContext('2d')
    dst.imageSmoothingEnabled = true
    dst.imageSmoothingQuality = 'high'
    dst.drawImage(image, 0, 0, width, height)
    if (opt.remove || brush.length) {
        for (let i = 0; i < alpha.length; i++) buffer.data[i * 4 + 3] = alpha[i]
        probe.putImageData(buffer, 0, 0)
        dst.globalCompositeOperation = 'destination-in'
        dst.drawImage(work, 0, 0, width, height)
    }
    if (border) {
        const value = parseInt(opt.color.slice(1), 16)
        for (let i = 0; i < alpha.length; i++) {
            buffer.data[i * 4] = value >> 16
            buffer.data[i * 4 + 1] = (value >> 8) & 255
            buffer.data[i * 4 + 2] = value & 255
            buffer.data[i * 4 + 3] = border[i]
        }
        probe.putImageData(buffer, 0, 0)
        dst.globalCompositeOperation = 'destination-over'
        dst.drawImage(work, 0, 0, width, height)
    }
    dst.globalCompositeOperation = 'source-over'
    work.width = work.height = 1
    return bounds
}
export function placement(
    w: number,
    h: number,
    ratio: number,
    b: Bounds,
    profile: Artist,
    config: StageSettings,
    side: number,
    active: boolean,
    count: number,
    mirror: boolean,
    zoom = 1
) {
    const narrow = bounded((0.95 - w / Math.max(1, h)) / 0.45, 0, 1)
    const top = bounded(config.headTop / 100 + (count > 1 ? 0.055 : 0) * narrow, 0, 0.38)
    const height = Math.max(0.05, b.bottom - b.top)
    const lower = Math.min(config.minScale, config.maxScale) / 100
    const upper = Math.max(config.minScale, config.maxScale) / 100
    const headHeight = Math.max(0.1, b.head)
    const target =
        config.align === 'head'
            ? bounded(config.headSize / (headHeight * 100), lower, upper)
            : config.align === 'native'
              ? 1
              : bounded((1 - top) / height, lower, upper)
    // On narrow screens, keep faces in separate lanes even when shoulders
    // and transparent margins overlap the viewport or the next actor.
    const spread = count > 2 ? 0.32 : count > 1 ? 0.235 : 0.18
    const x = 0.5 + side * spread + (profile.x ?? 0) / 100
    const subjectWidth = Math.max(0.1, b.right - b.left) * ratio
    const room = count > 2 ? 0.38 - 0.072 * narrow : count > 1 ? 0.56 - 0.134 * narrow : 0.97
    const cap = (room * w) / Math.min(subjectWidth, b.opaque ? subjectWidth : Math.max(0.95 * headHeight, 0.2))
    const balanced = count > 1 && !b.opaque && config.align === 'height' ? 1 - narrow * (count === 2 ? 0.085 : 0.13) : 1
    const length =
        (Math.min(h * target * balanced * (active ? 1 + config.enlarge / 100 : 1) * zoom, cap) *
            (profile.zoom ?? 100)) /
        100
    const width = length * ratio
    const center = config.center ? b.center : 0.5
    const left = w * x - width * (mirror ? 1 - center : center)
    const gap = Math.max(0, h * (1 - top) - length * height)
    const y = top * h + gap * (config.align === 'head' ? 0.08 : 0.34) - b.top * length + (h * (profile.y ?? 0)) / 100
    return {
        left,
        top: y,
        width,
        height: length,
        head: (b.top + b.head * 0.6) * length,
        center: width * (mirror ? 1 - center : center)
    }
}
