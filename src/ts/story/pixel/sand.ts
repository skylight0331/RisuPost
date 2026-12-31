import { type Artwork, type Point, W, H, sin, cos, abs, max, round, clip, mix, Random } from './paints'
import { crag } from './headland'
import { hedge, palm } from './grove'
import { cable } from './maritime'

export function dunes(a: Artwork) {
    const { p, horizon: y, back: g, rng: r } = a
    const sand = mix(p.stone, 0xe4944e, 0.24 + p.light * 0.63)
    const shadow = mix(sand, p.shade, 0.49)
    const light = mix(sand, p.sun, 0.53)
    for (let i = 0; i < 3; i++) {
        for (let x = 0; x < W; x++) {
            const q = x / (i * 21 + 69) + i * 2
            const h = (1 - i * 0.32) * (48 + 24 * sin(q) + 9 * cos(3 * q + 0.1))
            const top = y - h
            const slope = 24 * cos(q) - 27 * sin(3 * q + 0.1)
            const c = mix(shadow, light, clip(slope / 31 + 0.45) * 0.65 + i * 0.08)
            g.rect(x, top, 1, h + 1, c)
            g.rect(x, top, 1, 1.12, light)
            const v = top + h * (0.31 + 0.17 * sin(x / 38))
            g.rect(x, v, 1, y - v, mix(c, shadow, 0.31))
            if (r.unit() < 0.26) g.rect(x, v - r.unit() * 5, 1, 0.61, mix(c, p.glass, 0.46))
        }
    }
    for (const x of [64, 138, 239, 363, 469]) {
        const w = r.int(26, 45)
        g.oval(x, y, w, 5, sand)
        hedge(a, g, y - 4, x - w * 0.87, x + w * 0.87, 6)
        for (let i = 0; i < 4; i++) palm(a, g, x + r.int(-w * 0.71, w * 0.65), y - 4, r.int(32, 75))
    }
    for (let x = 0; x < W; x += 7) crag(a, g, x, y + 2, r.int(6, 17), r.int(2, 8), shadow)
}
function saltCrust(a: Artwork) {
    const { front: g, p, horizon: y, rng: r } = a
    const warm = mix(p.glass, p.sun, 0.29 + p.light * 0.48)
    const ice = mix(p.glass, p.air, 0.36)
    // Irregular polygons are joined in world space. Their sides shorten
    // towards the distant wet part of the salar, where they submerge.
    const node = (i: number, j: number): Point => {
        const rnd = new Random(((i * 1421) ^ (j * 2841) ^ 0x73467) | 1)
        const z = j * 1.26 + rnd.unit() * 0.37
        const s = 1 / (1 + z * 0.096)
        return [261 + (i * 21 - 5 + rnd.unit() * 8) * s, y + 139 * s]
    }
    for (let j = 21; j >= -1; j--) {
        for (let i = -48 + 3 * (j % 2); i < 48; i += 6) {
            const points = [
                node(i, j),
                node(i + 2, j),
                node(i + 3, j + 1),
                node(i + 2, j + 2),
                node(i, j + 2),
                node(i - 1, j + 1)
            ]
            const b = points[0][1],
                k = clip((b - y - 24) / 133)
            if (points.every(([x]) => x < 0 || x > W)) continue
            const fill = mix(ice, warm, 0.21 + r.unit() * 0.19)
            if (b < y + 46) continue
            g.poly(points, fill)
            for (let q = 0; q < points.length; q++) {
                const [x0, y0] = points[q],
                    [x1, y1] = points[(q + 1) % points.length]
                for (let p0 = 0; p0 < 9; p0++) {
                    const d = p0 / 9
                    const x = x0 + (x1 - x0) * d,
                        v = y0 + (y1 - y0) * d
                    const l = x + (x1 - x0) / 9,
                        t = v + (y1 - y0) / 9
                    const ht = r.unit() * k * 1.7
                    g.line(x, v + ht, l, t + ht, mix(fill, p.shade, 0.14 + 0.18 * k), k * 1.7)
                    g.line(x, v - ht * 0.5, l, t - ht * 0.5, warm, k * (0.81 + r.unit() * 1.55))
                }
            }
        }
    }
    g.flecks(r, 0, y + 38, W, H - y - 38, 1700, p.glass, 0.36, 3)
}
function sandpiper(a: Artwork, x: number, b: number, k: number, d: number) {
    const { p, front: g } = a
    const white = mix(p.glass, p.sun, 0.46 * p.light)
    const feathers = mix(p.stone, p.ink, 0.58)
    const at = (u: number, y: number): Point => [x + u * k * d, b - y * k]
    for (let j = 0; j < 2; j++) {
        g.path([at(j ? 2 : -1, 6), at(j ? 0.2 : -2, 2), at(j ? 1.4 : -2, 0)], p.dark, 0.64 * k)
        g.line(...at(j ? 1.4 : -2, -0.5), ...at(j ? 1 : -1, -3), p.stone, 0.59 * k)
    }
    g.oval(x, b - 6.54 * k, 4.95 * k, 2.29 * k, white)
    g.poly([at(-8, 9), at(1, 8.9), at(4, 7.1), at(-2, 6.2)], feathers)
    g.line(...at(-6, 8), ...at(0.47, 7.7), p.stone, 0.54 * k)
    g.oval(...at(4, 9), 1.82 * k, 1.83 * k, white)
    g.oval(...at(4.12, 9.6), 1.69 * k, 1.33 * k, feathers)
    g.line(...at(5.3, 9.33), ...at(9, 8.43), p.ink, 0.76 * k)
    g.oval(...at(4.31, 9.7), 0.48 * k, 0.38 * k, p.sun)
}
function estuary(a: Artwork) {
    const { p, front: g, horizon: y, rng: r } = a
    const sediment = mix(p.stone, 0x997353, p.light * 0.52)
    const dark = mix(sediment, p.shade, 0.61)
    const sheen = mix(p.fog, p.sun, 0.13)
    for (let j = y + 5; j < H; j++) {
        const f = (j - y) / (H - y)
        const x = 233 + sin(f * 11.6 + 0.7) * 91 * f + f * 75
        const w = 28 * f + sin(j / 5) * 4 + 9
        const c = mix(dark, sheen, 0.73 - f * 0.59)
        for (let u = 0; u < W; u += 2) {
            const k = abs(u - x) + sin(u * 0.061 + j * 0.46) * 17 * f + cos(u * 0.032) * 11
            if (k < w || sin(u * 0.021 + j * 0.46) * 13 + cos(u * 0.044 - j * 0.3) * 6 > 15.7) continue
            const col = mix(c, sediment, r.unit() * 0.26 + 0.09 * sin(j * 1.1))
            g.rect(u, j, 2, 1.06, k < w + 2.2 ? p.glass : col)
        }
    }
    for (let j = 0; j < 760; j++) {
        const x = r.int(0, W),
            v = r.int(y + 20, H)
        if (!g.at(x, v)) continue
        g.rect(x, v, r.int(1, 6), 0.51, r.unit() > 0.61 ? dark : mix(p.glass, sediment, 0.62))
    }
    for (let i = 0; i < 6; i++) {
        const x = 206 + i * 49,
            v = y + 12 + i * 6,
            h = 17 + i * 6
        g.line(x + 1, v, x, v - h, p.ink, 0.82 + i * 0.25)
        g.line(x, v - h, x, v - h + 4, p.glass, 0.63 + i * 0.19)
        if (i) cable(g, x - 49, v - h + 6, x, v - h + 6, 6 + i * 2, p.shade, 0.54)
        if (i === 3) g.animate('flag', x, v - h, 8, p.hot)
        for (let k = 0; k < 16; k++) g.line(x - 0.74 + sin(k) * 2, v + k, x + 1 + sin(k) * 2, v + k, p.stone, 0.54)
    }
    for (let i = 0; i < 17; i++) {
        const f = i / 16
        sandpiper(a, 207 + sin(7 * i) * 39 + r.int(-24, 24), y + 31 + f * 53, 0.29 + 0.59 * f, i % 4 === 0 ? 1 : -1)
    }
    for (const x of [58, 144, 360, 435]) {
        g.oval(x, 233, 43, 9, dark)
        for (let j = 0; j < 99; j++) {
            const u = x + r.int(-39, 39),
                v = 233 + r.int(-8, 8)
            g.line(
                u,
                v,
                u + r.int(-3, 3),
                v - r.int(2, 13),
                mix(dark, r.one([p.hot, p.lit, p.dark]), r.unit() * 0.71),
                1.03
            )
        }
    }
}
export function beach(a: Artwork) {
    if (a.is('tidal-flat')) return estuary(a)
    if (a.is('salt-flat')) return saltCrust(a)
    const { front: g, p, rng: r, horizon: y } = a
    const lake = a.is('oasis'),
        reef = a.is('lagoon')
    const tint = lake ? 0xe89d57 : reef ? 0xffeda5 : 0xeeb677
    const sand = mix(p.stone, tint, 0.26 + p.light * 0.51)
    const foam = mix(p.glass, 0xf7fbf8, p.light * 0.74)
    const wet = mix(sand, p.sky, 0.29)
    if (reef) {
        for (let j = 0; j < 92; j++) {
            const x = r.int(30, 486),
                v = r.int(y + 28, y + 64),
                w = r.int(3, 13)
            const c = mix(mix(p.dark, 0x24918a, p.light * 0.76), p.fog, 0.11)
            g.oval(x, v, w, w * 0.36, c)
            for (let i = 0; i < 7; i++)
                g.oval(
                    x + r.int(-w, w),
                    v + r.int(-3, 2),
                    w * 0.36,
                    w * 0.13,
                    mix(c, i % 5 ? p.mint : p.hot, r.unit() * 0.43)
                )
        }

        for (let k = 0; k < 8; k++) {
            const cx = 153 + k * 31 + r.int(-8, 10),
                v = y + r.int(35, 59)
            const w = r.int(5, 13)
            const reef = mix(0x228e99, p.shade, 0.73 - p.light * 0.51)
            g.oval(cx, v, w, 2, reef)
            for (let j = 0; j < 8; j++) {
                const d = r.unit() * 2 - 1,
                    q = r.unit() * w * 0.91
                const x = cx + w * d,
                    rise = v - q
                const stem = mix(k % 3 === 1 ? 0xce654f : 0xad7788, reef, 0.74 - p.light * 0.27)
                g.line(cx + d * w * 0.38, v, x, rise, stem, 1.39)
                for (let t = 0; t < 3; t++) {
                    const y0 = rise + q * r.unit() * 0.72
                    const x0 = x + ((cx - x) * (y0 - rise)) / max(q, 1)
                    const u = x0 + r.unit() * 6 - 3
                    g.line(x0, y0, u, y0 - 2.31, mix(stem, p.air, 0.13), 1.2)
                    g.oval(u, y0 - 2.37, 0.78, 0.61, mix(stem, p.sun, 0.44))
                }
            }
            for (let i = 0; i < 16; i++)
                g.rect(
                    cx + r.int(-11, 6),
                    v - r.int(0, 10),
                    r.int(2, 9),
                    r.unit() * 0.38 + 0.32,
                    mix(p.air, reef, 0.57)
                )
        }
    }
    for (let x = 0; x < W; x++) {
        const k = sin(x / 69) + cos(x / 37) * 0.5
        const level = y + 60 + round(13 * k + sin(x / 13) * 1.67 + (reef ? 18 : 0))
        const start = round(level - 1 + sin(x / 5) * 0.83)
        const band = 4 + 4 * cos(x / 24) + r.int(1, 3)
        g.rect(x, start, 1, H - start, sand)
        g.rect(x, start, 1, band + 1, wet)
        for (let j = start; j < H; j += 3) {
            if (j < start + band) continue
            g.rect(x, j, 1, 3, mix(sand, p.shade, (j - start) * 0.003 + 0.04 * r.unit()))
        }
        if (!lake) {
            g.rect(x, start - 1, 1, r.int(1, 3), foam)
            if (r.unit() > 0.47) g.dot(x, start + r.int(1, 4), p.glass)
            if (r.unit() > 0.28)
                g.rect(x, level - 11 + sin(x / 39) * 5 + sin(x / 3) * 0.76, 1, 0.71 + r.unit(), mix(foam, p.air, 0.38))
            if (r.unit() > 0.53) g.rect(x, level - 19 + sin(x / 36) * 4, 1, 0.63, mix(foam, p.air, 0.49))
        }
    }
    for (let i = 0; i < 930; i++) {
        const x = r.int(0, W),
            v = r.int(y + 43, H)
        if (!g.at(x, v)) continue
        const shade = mix(sand, i % 3 ? p.dark : p.sun, r.unit() * 0.47)
        g.rect(x, v, r.int(1, 6), 0.36 + r.unit() * 0.57, shade)
        if (i % 19 === 0) g.oval(x, v, 1.73, 0.71, mix(sand, p.shade, 0.53))
    }
    if (a.is('islet', 'lagoon', 'oasis')) {
        palm(a, g, 86, 220, 166)
        palm(a, g, 456, 254, 131)
        hedge(a, g, 232, 0, 103, 23)
        hedge(a, g, 236, 421, W, 25)
    }
    if (!lake) g.animate('breaker', 0, y + 60 + (reef ? 18 : 0), W, foam)
}
