import { type Artwork, Layer, W, H, mix, abs, round, min, max, sin, clip, Random } from './paints'

// Detail has its own random stream. Adding a knot must not move a tree.
function grainAt(x: number, y: number, salt: number) {
    return new Random(((round(x * 37) * 2617) ^ (round(y * 113) * 83) ^ salt) | 1)
}
const litSide = (a: Artwork, x: number) => (x < a.sunX ? 1 : -1)
// An oriented timber with a light-catching bevel, long split fibres,
// uneven edges and the occasional dark knot. Used for trim and plank walls.
export function timber(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, c: number, vertical = h >= w) {
    const { p } = a,
        r = grainAt(x, y, 5917)
    const length = round(vertical ? h : w),
        width = round(vertical ? w : h)
    if (width <= 0 || length <= 0) return
    const side = vertical ? litSide(a, x) : -1
    const bright = mix(c, p.sun, 0.21 + 0.14 * p.light),
        shade = mix(c, p.ink, 0.53)
    const stripe = (u: number, v: number, n: number, t: number) => {
        const count = min(n, length - u)
        if (vertical) g.rect(x + v, y + u, 1, count, t)
        else g.span(x + u, y + v, count, t)
    }
    const edge = side < 0 ? 0 : width - 1
    g.rect(x, y, w, h, c)
    const base = mix(c, p.ink, 0.21)
    if (width > 1) stripe(0, width - edge - 1, length, shade)
    if (width > 4) stripe(0, side > 0 ? 1 : width - 2, length, base)
    for (let u = 0; u < length;) {
        const n = r.int(3, 19)
        stripe(u, edge, n, mix(bright, c, r.unit() * 0.68))
        u += n + r.int(0, 5)
    }
    if (width < 3) return
    for (let j = 0; j < (length * min(width, 12)) / 39; j++) {
        const u = r.int(1, length - 1),
            v = r.int(1, width - 2)
        const n = r.int(3, 16)
        const color = r.unit() < 0.57 ? base : mix(c, bright, 0.44)
        stripe(u, v, n, color)
        if (width > 4 && n > 9) stripe(u + n, v + r.one([-1, 1]), r.int(1, 6), color)
    }
    if (width > 5 && length > 19) {
        for (let j = 0; j < length / 85; j++) {
            const u = r.int(5, length - 8),
                v = r.int(2, width - 3)
            stripe(u, v, 5, shade)
            stripe(u + 1, v + 1, 3, base)
            stripe(u - 4, v - 1, 7, base)
            stripe(u + 1, v - 2, 5, mix(bright, c, 0.47))
            stripe(u + 5, v - 1, 3, shade)
        }
    }
    const fine = g.fine
    if (fine && fine.scale > 1.35) {
        const lines = grainAt(x, y, 9851)
        const stroke = vertical
            ? (u: number, v: number, len: number, gauge: number, color: number) =>
                  fine.rect(x + v, y + u, gauge, len, color)
            : (u: number, v: number, len: number, gauge: number, color: number) =>
                  fine.rect(x + u, y + v, len, gauge, color)
        for (let i = 0; i < (length * width) / 14; i++) {
            const u = lines.unit() * (length - 1),
                v = 0.56 + lines.unit() * (width - 1.44)
            const n = min(length - u, 1.2 + lines.unit() * 8)
            const shade = lines.unit() > 0.54 ? mix(c, bright, 0.46) : mix(c, base, 0.84)
            stroke(u, v, n, 0.21, shade)
            if (n > 4) stroke(u + 1.1, v + 0.39, n * 0.33, 0.19, mix(shade, c, 0.56))
        }
        stroke(0, side === -1 ? 0.05 : width - 0.32, length, 0.24, mix(bright, p.sun, 0.13))
        if (length > 28 && width > 5) {
            const u = length * (0.29 + lines.unit() * 0.39),
                v = width * (0.33 + lines.unit() * 0.32)
            const k = vertical ? x + v : x + u,
                q = vertical ? y + u : y + v
            fine.oval(k, q, vertical ? 0.64 : 3.12, vertical ? 3.12 : 0.64, mix(base, c, 0.25), 0.29)
            fine.oval(k, q, vertical ? 0.25 : 1.18, vertical ? 1.18 : 0.25, mix(base, shade, 0.54))
        }
    }
}

export function metal(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, body: number, seams = 0) {
    const { p } = a
    const r = grainAt(x, y, 337)
    const edge = mix(body, p.sun, 0.37),
        dark = mix(body, p.ink, 0.51)
    const tilt = litSide(a, x) * 0.46
    const cut = round(w * 0.32)
    g.fade(x, y, w, h, mix(body, p.ink, 0.31), body, 6)
    for (let j = 0; j < h; j++) {
        const offset = round(cut + tilt * j)
        const shade = j % 4 === 0 ? 0.04 : 0.0
        const u = abs(offset) % max(1, w)
        const size = min(w - u, w * 0.15)
        const c = mix(body, edge, 0.26 + shade)
        g.span(x + u, y + j, size, c)
        if (u > 6) g.span(x + u - 5, y + j, 2, c)
    }
    for (let j = 0; j < (w * h) / 103; j++) {
        const u = r.int(0, max(0, w - 4)),
            v = r.int(0, h - 1)
        for (let k = 0; k < min(r.int(2, 13), w - u); k++)
            g.shade(x + u + k, y + v, r.unit() > 0.36 ? edge : dark, 0.25)
    }
    for (let u = 0; u < w; u += seams || w) {
        g.rect(x + u, y, 1, h, dark)
        g.rect(x + u + 1, y, 1, h, edge)
        if (h > 6 && w > 7) {
            g.rect(x + u + 3, y + 2, 2, 2, dark)
            g.dot(x + u + 3, y + 2, edge)
        }
    }
    g.span(x, y, w, edge)
    g.span(x, y + h - 1, w, dark)
    if (g.fine && g.fine.scale > 1.25) {
        g.fine.rect(x, y + 0.29, w, 0.27, mix(edge, p.sun, 0.39))
        g.fine.rect(x + 0.12, y + h - 0.39, w - 0.12, 0.29, mix(dark, p.ink, 0.42))
        const seed = grainAt(x, y, 3357)
        for (let j = 0; j < (w * h) / 42; j++) {
            const u = seed.unit() * w,
                v = 0.15 + seed.unit() * (h - 0.68)
            g.fine.shade(x + u, y + v, seed.unit() > 0.24 ? edge : dark, 0.47, min(w - u, seed.unit() * 7 + 0.34), 0.22)
        }
    }
}
export function plaster(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, c: number) {
    const { p } = a,
        r = grainAt(x, y, 2359)
    const side = litSide(a, x + w / 2)
    const patch = mix(c, p.lit, 0.26)
    const shade = mix(c, p.dark, 0.39)
    const rim = mix(c, p.sun, 0.42)
    g.fade(x, y, w, h, mix(c, p.dark, 0.33), c, 10)
    // Clusters of exposed brick and limewash near joints. Preserve a quiet
    // central area for the silhouette of the character.
    for (let i = 0; i < (w * h) / 173; i++) {
        const u = x + r.int(2, w - 7),
            v = y + r.int(5, h - 4)
        const k = (v - y) / h
        const t = abs(u - x - w * 0.5) / w
        if (t < 0.32 && k < 0.76 && r.unit() < 0.73) continue
        const color = r.unit() < 0.35 ? patch : mix(shade, c, r.unit() * 0.58)
        const count = r.int(1, 4)
        for (let j = 0; j < count; j++) {
            const u0 = clip(u + r.int(-5, 6), x, x + w - 2),
                v0 = clip(v + r.int(-3, 3), y + 2, y + h - 2)
            const length = min(x + w - u0, r.int(2, 8))
            g.span(u0, v0, length, color)
            if (j % 2 === 0) {
                g.span(u0 + 1, v0 + 1, max(1, length - 2), color)
                g.span(u0, v0 - 1, max(1, length - 3), mix(rim, c, 0.51))
            }
        }
    }
    for (let u = 0; u < w; u++) {
        const n = (1 + sin(u * 0.23 + y) * 0.22) * 4
        for (let j = 0; j < n; j++) g.shade(x + u, y + h - 1 - j, shade, 1 - j / n)
        const edge = side < 0 ? w - u : u
        if (edge <= 6) for (let v = 0; v < h; v++) g.shade(x + u, y + v, shade, (6 - edge) * 0.13)
    }
}
export function lip(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, strength = 0.56) {
    const dark = mix(a.p.ink, 0x241429, 0.18)
    const direction = litSide(a, x + w * 0.5)
    for (let v = 0; v < h; v++) {
        const from = max(0, round(x - direction * v * 0.31)),
            to = min(W, round(x + w - direction * v * 0.31))
        const alpha = strength * (v < h * 0.4 ? 1 - (v / h) * 0.29 : 0.7 * (1 - v / h))
        for (let j = from; j < to; j++) g.shade(j, y + v, dark, alpha)
    }
}

// One off-frame neighbour or tree casts a broken edge across the facade.
// The contour changes with height, and the edge stays hard on sunny days.
export function cast(
    a: Artwork,
    g: Layer,
    x: number,
    y: number,
    w: number,
    h: number,
    fraction = 0.33,
    foliage = false,
    reverse = false
) {
    const p = a.p
    const direction = (reverse ? -1 : 1) * litSide(a, x + w / 2)
    const start = max(0, round(y)),
        end = min(H, round(y + h))
    const blend = p.night ? 0.19 : p.obscure ? 0.24 : 0.48
    const slope = 0.23 + (1 - p.light) * 0.61
    const dark = mix(p.ink, p.sky, 0.26)
    const r = grainAt(x, y, 7927)
    const edge = (v: number) => fraction * w + (v - y - h * 0.51) * slope
    const pos = (u: number) => (direction < 0 ? x + w - 1 - u : x + u)
    for (let v = start; v < end; v++) {
        const n = clip(round(edge(v) + (v < y + h * 0.36 ? -3 : v > y + h * 0.72 ? 8 : 0)), 0, w)
        for (let j = 0; j < n; j++) g.shade(pos(j), v, dark, blend)
        for (let j = n; j < min(w, n + 2); j++) g.shade(pos(j), v, dark, blend * 0.49)
        if (v < y + h * 0.3) continue
        const length = min(23, w * 0.21)
        for (let j = 0; j < length; j++) g.shade(pos(w - 1 - j), v, p.sun, 0.117 * p.light * (1 - j / length))
    }
    if (foliage) {
        for (let k = 0; k < h * 0.62; k++) {
            const dy = r.int(start, end - 1)
            const u = edge(dy) + r.int(1, round(w * 0.23))
            const rad = r.int(2, 7)
            for (let j = -rad; j < rad; j++) {
                if (dy + j < start || dy + j >= end) continue
                const l = round(rad - abs(j) * 0.68) + r.int(-1, 2)
                for (let i = -l; i <= l; i++)
                    if (u + i >= 0 && u + i < w) g.shade(pos(u + i), dy + j, dark, blend * 0.65)
            }
        }
    }
}

export function ashlar(
    g: Layer,
    x: number,
    y: number,
    w: number,
    h: number,
    body: number,
    shade: number,
    rim: number,
    unit = 6
) {
    const r = grainAt(x, y, 7265)
    const dark = mix(shade, 0x0b1024, 0.24)
    const mortar = mix(body, shade, 0.66)
    g.rect(x, y, w, h, mortar)
    for (let j = 0; j < h; j += unit) {
        const hh = min(unit - 1, h - j)
        let i = 0
        while (i < w) {
            const size = i === 0 && j % (unit * 2) ? unit : r.int(unit + 1, unit * 3)
            const width = min(size, w - i)
            const u = x + i,
                v = y + j
            const bright = r.unit()
            const face =
                bright > 0.67 ? mix(body, rim, (bright - 0.67) * 0.53) : mix(body, shade, (0.69 - bright) * 0.49)
            const cap = mix(face, rim, 0.25 + r.unit() * 0.31)
            const low = mix(face, dark, 0.39)
            g.rect(u, v, width - 1, hh, face)
            g.span(u + 1, v, max(1, width - r.int(2, 4)), cap)
            if (width > 3 && hh >= 3) {
                g.span(u + 2, v + hh - 1, width - 3, low)
                g.rect(u + width - 2, v + 1, 1, hh - 1, low)
                if (r.unit() > 0.39) g.rect(u, v + 1, 1, r.int(1, hh - 1), cap)
                if (r.unit() > 0.57) {
                    const x0 = r.int(1, width - 3)
                    const v0 = v + r.int(1, hh - 2)
                    g.span(u + x0, v0, min(width - 1 - x0, r.int(2, 4)), mix(face, shade, 0.32))
                    g.span(u + x0 - 1, v0 + 1, 2, mix(rim, face, 0.75))
                }
                if (g.fine && g.fine.scale > 1.35) {
                    const detail = g.fine
                    const seed = grainAt(u, v, 354)
                    detail.rect(u + 0.29, v + 0.18, width - 1.75, 0.24, mix(cap, rim, 0.39))
                    detail.rect(u + 0.36, v + hh - 0.58, width - 1.5, 0.3, mix(low, dark, 0.5))
                    for (let f = 0; f < (width * hh) / 8; f++) {
                        const a = u + 0.29 + seed.unit() * (width - 2.41),
                            b = v + 0.42 + seed.unit() * (hh - 1.4)
                        const sh = seed.unit() > 0.52 ? cap : low
                        detail.shade(a, b, sh, 0.49, 0.17 + seed.unit() * 0.6, 0.23 + seed.unit() * 0.31)
                    }
                    if (bright < 0.32) detail.line(u + 0.4, v + 0.16, u + 1.61, v + 1.54, dark, 0.26)
                }
                if (bright < 0.27) {
                    g.span(u, v, 2, mortar)
                    g.dot(u, v + 1, dark)
                    g.span(u, v + 2, 2, cap)
                    g.span(u + width - 2, v + hh - 1, 2, dark)
                }
            }
            i += width
        }
    }
}
