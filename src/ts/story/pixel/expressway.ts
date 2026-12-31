import { Artwork, W, H, mix, max, abs, type Layer, type Point } from './paints'
import { block } from './towers'
import { leaves, tuft } from './grove'
import { type } from './architecture'
import { View } from './perspective'
import { coupe } from './coupe'
import { vehicleEnd } from './vehicles'
import { metal, plaster } from './surface'

function deck(a: Artwork, g: Layer, v: View) {
    const { p } = a
    const vx = v.x,
        y = v.y
    // A ramp curves into the left margin. Each edge is a projected sweep,
    // including the underside ribs and the lamp fittings on its outer curb.
    const at = (s: number, x: number, h: number): Point => [
        vx - 151 * s - 64 * s * s + x * s,
        y + 0.8 - 28 * s - 12 * s * s + h * s
    ]
    const paths = [
        [-63, 0, -63, 17, p.ink],
        [-63, 16, 55, 15, p.shade],
        [-48, 14, -35, 14, p.ink],
        [2, 13, 13, 13, p.ink],
        [25, 14, 36, 14, p.ink],
        [53, 14, 69, 14, p.ink],
        [54, 3, 54, 15, p.ink],
        [54, 1, 61, 2, p.dark],
        [61, 2, 61, 13, p.shade],
        [61, 11, 61, 15, p.dark],
        [61, 10, 61, 11, p.stone],
        [61, -4, 61, 2, mix(p.stone, p.glass, 0.26)],
        [61, -4, 61, -3, p.glass],
        [61, 0.6, 61, 2, p.dark]
    ]
    for (let i = 0; i < 10; i++) {
        const s = v.recede(i * 115) * 1.55
        const [x, top] = at(s, -8, 10)
        const base = top + 130 * s
        g.rect(x - 10 * s, top, 21 * s, base - top, p.shade)
        g.rect(x - 10 * s, top, 6 * s, base - top, p.dark)
        g.rect(x + 8 * s, top, 2 * s, base - top, mix(p.stone, p.glass, 0.23))
        g.poly(
            [
                [x - 22 * s, top],
                [x + 21 * s, top],
                [x + 10 * s, top + 22 * s],
                [x - 10 * s, top + 22 * s]
            ],
            p.dark
        )
        g.rect(x - 16 * s, top + 7 * s, 32 * s, 3 * s, p.ink)
        for (let k = 0; k < 6; k++) g.rect(x - 5 * s, top + (k * 19 + 22) * s, 12 * s, 0.8 * s, p.dark)
    }
    for (let i = 0; i < 106; i++) {
        const k = 0.03 + i * 0.014,
            d = k + 0.016
        for (const [l, t, r, b, c] of paths) g.poly([at(k, l, t), at(k, r, b), at(d, r, b), at(d, l, t)], c)
        if (i % 2 === 0) {
            g.line(...at(k, -40, 16), ...at(k, 60, 14), p.dark, 1.1 * k)
            g.line(...at(k, 60, -7), ...at(k, 60, 1), p.ink, 0.86 * k)
        }
        if (i % 8 === 0) {
            g.line(...at(k, 61, 2), ...at(k, 61, 11), p.dark, k * 0.8)
            g.line(...at(k, 61, 4), ...at(k, 61, 6), p.sun, k * 0.8)
            const [u, l] = at(k, 56, 14)
            g.rect(u, l, k * 2, 0.9, p.gold)
            if (p.night || p.wet) g.glow(u, l, k * 10, p.gold, 0.48)
        }
    }
    for (const h of [-5, -7])
        for (let i = 0; i < 32; i++) {
            const k = i * 0.05
            g.line(...at(k, 60, h), ...at(k + 0.05, 60, h), p.dark, k * 0.96)
        }
    for (let i = 0; i < 14; i++) {
        const s = 1 / (0.51 + i * 0.45)
        const [x, y0] = at(s, 50, -7)
        g.rect(x, y0 - s * 37, 1.28 * s, 38 * s, p.dark)
        g.line(x, y0 - s * 37, x + 10 * s, y0 - s * 41, p.dark, 1.24 * s)
        g.rect(x + 9 * s, y0 - s * 42, 5 * s, 2 * s, p.gold)
        if (p.night) g.glow(x + 12 * s, y0 - s * 41, 23 * s, p.gold, 0.58)
    }
}

export function lamps(a: Artwork, g: Layer, x: number, y: number, dir: number, s: number) {
    const { p } = a
    const height = s * 131
    const cx = x + dir * 36 * s,
        cy = y - height
    g.rect(x - 1.5 * s, cy + 9 * s, s * 3, height - 9 * s, p.ink)
    g.rect(x - 0.25 * s, cy + 9 * s, 0.88 * s, height - 9 * s, p.stone)
    g.line(x - s, cy + 10 * s, cx - 15 * s * dir, cy, p.ink, 2.15 * s)
    g.line(x, cy + 22 * s, cx - 20 * s * dir, cy + 4 * s, p.stone, s)
    g.line(cx - 16 * s * dir, cy, cx, cy, p.dark, 2.6 * s)
    g.line(cx - 12 * s * dir, cy + 2.2 * s, cx, cy + 2.2 * s, p.gold, 1.5 * s)
    g.rect(x - 2.5 * s, y - 8 * s, 5 * s, 8 * s, p.dark)
    g.rect(x - 2.2 * s, y - 7 * s, 4.4 * s, 1.6 * s, p.hot)
    if (p.night || p.obscure) {
        g.glow(cx - 5 * s * dir, cy + 4 * s, 28 * s, p.gold, 0.56)
        g.glow(cx - 5 * s * dir, cy + 2 * s, 8 * s, p.sun, 0.75)
        g.glow(cx, y, 53 * s, p.gold, 0.28, 0.27)
    }
}

function gantry(a: Artwork, g: Layer, v: View) {
    const { p } = a
    const x = v.x,
        y = v.y - 11,
        w = 88
    for (const dir of [-1, 1]) {
        const u = x + dir * w
        metal(a, g, u - 1.6, y, 3.4, 68, p.stone)
        g.rect(u - 2.3, y + 60, 5, 10, p.dark)
        for (let i = 0; i < 4; i++) g.rect(u - 2, y + 60 + i * 3, 4.2, 1.2, i === 2 ? p.hot : p.glass)
    }
    for (let j = 0; j < 20; j++) {
        const xx = x - w + (2 * w * j) / 20
        g.line(xx, y + 7, xx + w / 20, y, p.shade, 0.92)
        g.line(xx + w / 20, y, xx + w / 10, y + 7, p.dark, 0.93)
    }
    for (const d of [-1, 1]) {
        g.rect(x - w - 2, y + 3.5 * d + 3, w * 2 + 5, 1.7, p.dark)
        g.rect(x - w - 2, y + 3.5 * d + 3, w * 2 + 5, 0.66, p.stone)
    }
    const base = mix(0x09726a, p.ink, p.night ? 0.43 : 0.19)
    g.rect(x + 6, y - 7, 77, 25, p.ink)
    g.rect(x + 7, y - 6, 75, 23, 0xd7ede4)
    g.rect(x + 7.6, y - 5.4, 73.8, 21.8, base)
    g.rect(x + 54, y - 5.4, 1, 21.8, 0xc4e2d9)
    g.rect(x + 55, y - 5.4, 26.5, 5.8, p.gold)
    type(g, 'EXIT 7', x + 58, y - 4.4, p.ink, 0.55)
    type(g, 'CITY', x + 24, y - 2, 0xe2fbeb, 0.95)
    type(g, 'EAST', x + 61, y + 2, 0xe2fbeb, 0.65)
    type(g, '400 M', x + 63, y + 10, 0xe2fbeb, 0.52)
    g.rect(x + 10.6, y - 1.6, 9, 9, 0xf0ffee)
    g.rect(x + 11.2, y - 1, 7.8, 7.7, 0x315e8e)
    type(g, '27', x + 12.2, y + 0.7, 0xf0ffee, 0.55)
    for (const u of [x + 25, x + 42, x + 57.5]) {
        const v = y + 8,
            z = u > x + 50 ? 3 : 0
        g.line(u, v + 6, u + z, v, p.mint, 1.1)
        g.line(u + z, v, u + z - 2.7, v + 2.5 - z * 0.51, p.mint, 0.84)
        g.line(u + z, v, u + z + 2.3 - z * 0.57, v + 2.6, p.mint, 0.84)
    }
    for (const u of [x + 17, x + 40, x + 69]) {
        g.rect(u, y - 9, 1, 3, p.ink)
        g.rect(u - 2, y - 10, 5, 2, p.ink)
        g.rect(u - 1.5, y - 9, 4.2, 0.66, p.sun)
        if (p.night) g.glow(u, y - 5, 13, p.mint, 0.32)
    }
}

export function motorway(a: Artwork) {
    const { back: g, front: f, p, horizon: y, rng: r } = a
    const v = new View(254, y, 256, 335),
        x = v.x
    const asphalt = mix(p.ink, p.fog, p.wet ? 0.27 : 0.16)
    g.fade(0, y, W, H - y, mix(p.stone, p.air, 0.23), asphalt)
    const plants = leaves(a, 0x437444)
    for (const side of [-1, 1]) {
        // Median of an adjacent service road with low trees behind a
        // reflective sound screen. Space the ribs uniformly in world space.
        g.poly(v.plane(x + 184 * side, x + 3100 * side, 256, 0.012, 1.16), mix(p.ink, p.dark, 0.46))
        for (let i = 0; i < 10; i++) {
            const xx = x + side * (54 + i * 27) - 14
            block(a, g, xx, y + 25 + i * 6, 28 + r.int(-3, 5), r.int(28, 49) + i * 5, false)
        }
        for (let i = 0; i < 51; i++) {
            const s = 1 / (0.79 + (50 - i) * 0.149)
            const [u, z] = v.point(x + (234 + r.int(-6, 18)) * side, 215, s)
            tuft(g, r, u, z, s * r.int(23, 54), plants, -side)
        }
    }
    deck(a, g, v)
    for (const d of [-1, 1]) {
        const edge = x + d * 199
        const near = x + d * 7
        const barrier = x + 206 * d
        const sky = mix(p.stone, p.sky, 0.38)
        const grass = leaves(a)
        if (d > 0) {
            for (let i = 43; i >= 0; i--) {
                const t = 1 / (0.778 + 0.24 * i),
                    s = 1 / (1.024 + 0.24 * i)
                const face = (top: number, bottom: number, col: number) =>
                    g.poly(
                        [
                            v.point(barrier, top, t),
                            v.point(barrier, top, s),
                            v.point(barrier, bottom, s),
                            v.point(barrier, bottom, t)
                        ],
                        col
                    )
                face(181, 255, mix(sky, p.ink, (i % 3) * 0.045 + 0.29))
                face(182, 207, mix(sky, p.air, 0.24))
                face(221, 243, mix(sky, p.ink, 0.46))
                for (const k of [179, 206, 220, 232, 238]) {
                    face(k, k + 1.75, p.dark)
                    face(k + 2, k + 3.46, k > 210 ? sky : p.stone)
                }
                g.poly(
                    [
                        v.point(barrier, 182, s),
                        v.point(barrier, 182, (t + s) * 0.5),
                        v.point(barrier, 204, t),
                        v.point(barrier, 204, t * 0.66 + s * 0.34)
                    ],
                    mix(sky, p.air, 0.39)
                )
                g.line(...v.point(barrier, 177, t), ...v.point(barrier, 246, t), p.dark, 3 * t)
                g.line(...v.point(barrier, 179, t), ...v.point(barrier, 240, t), p.glass, t)
            }
        } else {
            for (let i = 73; i >= 0; i--) {
                const s = 1 / (0.79 + i * 0.108)
                const [u, z] = v.point(barrier + 9 * d, 247, s)
                tuft(g, r, u, z, 12 * s, grass, -1)
            }
        }
        const stripe = mix(asphalt, p.glass, p.wet ? 0.46 : 0.71)
        for (let i = 0; i < 3; i++) {
            const l = x + d * (5 + i * 61)
            for (let j = 0; j < 2; j++) {
                const mark = l + d * (13 + j * 34)
                g.poly(v.plane(mark, mark + 6 * d, 256, 0.07, 1.05), mix(asphalt, p.ink, 0.095 + i * 0.024))
            }
            if (i)
                for (let j = 1; j < 100; j++) {
                    const s = v.recede(j * 146 - 113),
                        z = v.recede(j * 146 - 187)
                    g.poly(v.plane(l, l + 2.6 * d, 256, s, z), j > 14 ? mix(stripe, p.stone, 0.58) : stripe)
                }
        }
        for (const u of [near, edge - 10 * d])
            g.poly(v.plane(u, u + 2 * d, 256, 0.04, 1.08), u === near ? p.gold : stripe)
        // The concrete divider and shoulders have distinct top and side planes.
        for (const [u, h] of [
            [edge, 16],
            [near - 3 * d, 13]
        ]) {
            const tip = 256 - h
            const b = d * (u === edge ? 1 : -1)
            for (const [a, c, col] of [
                [256, tip, p.shade],
                [256, 253, p.ink],
                [253, tip + 4, p.stone],
                [tip + 3, tip + 1, p.dark]
            ]) {
                g.poly([v.point(u, a, 0.04), v.point(u, c, 0.04), v.point(u, c, 1.26), v.point(u, a, 1.26)], col)
            }
            g.poly(v.plane(u, u + b * (u === edge ? 5 : 4.4), tip, 0.04, 1.24), mix(p.glass, p.stone, 0.34))
            for (let i = 0; i < 26; i++) {
                const s = v.recede(i * 82 - 47)
                g.line(...v.point(u, tip + 0.66, s), ...v.point(u, 255, s), p.ink, 1.76 * s)
                g.line(
                    ...v.point(u + b * 0.5, tip + 2, s),
                    ...v.point(u + b * 0.5, tip + 6, s),
                    u === edge ? p.hot : p.gold,
                    1.56 * s
                )
            }
        }
        for (let i = 25; i >= 0; i--) {
            const s = v.recede(387 * i + 37)
            const [u, z] = v.point(edge + 13 * d, 251, s)
            lamps(a, g, u, z, -d, s)
        }
        if (p.night || p.wet) {
            for (let n = 0; n < 38; n++) {
                const t = r.unit(),
                    s = 0.046 + t ** 1.9 * 0.84
                const [xx, yy] = v.point(x + d * ((n % 3) * 83 + r.int(2, 34)), 256, s)
                g.glow(xx, yy, 1 + s * 10, n % 5 === 1 ? p.mint : p.gold, 0.15 + (p.wet ? 0.12 : 0), 2)
            }
        }
    }
    for (let j = 0; j < 2100; j++) {
        const s = r.unit(),
            u = r.int(0, W),
            v = y + (256 - y) * s
        const c = r.one([p.stone, p.dark, p.glass])
        if (abs(u - x) > 191 * s) continue
        g.shade(u, v, c, r.unit() * 0.23)
        if (j % 6 === 0) {
            const d = (u - x) * 0.037
            g.line(u, v, u + d, v + (v - y) * 0.037, mix(asphalt, c, 0.16), s * 0.66)
        }
    }
    for (const d of [-1, 1]) {
        const u = x + d * 157
        const mark = (s: number, z: number) => v.point(u + z * d, 256, s)
        const stripe = mix(p.stone, p.glass, 0.65)
        const s = d === 1 ? 0.91 : 0.65
        const toward = (k: number) => s - d * k
        g.poly(
            [
                mark(s, -3),
                mark(s, 3),
                mark(toward(0.135), 3),
                mark(toward(0.135), 11),
                mark(toward(0.22), 0),
                mark(toward(0.135), -11),
                mark(toward(0.135), -3)
            ],
            stripe
        )
    }
    g.animate('traffic', x, y, 1, p.gold)
    gantry(a, f, v)
}

function roofAccess(a: Artwork, g: Layer, x: number, y: number) {
    const { p } = a
    const wall = mix(p.stone, p.fog, 0.32),
        blue = mix(0x164fac, p.shade, 0.31)
    g.poly(
        [
            [x - 21, y - 4],
            [x, y],
            [x, y - 57],
            [x - 21, y - 54]
        ],
        p.shade
    )
    plaster(a, g, x, y - 57, 66, 57, wall)
    g.rect(x - 1, y - 56, 3, 56, mix(wall, p.ink, 0.36))
    g.rect(x, y - 3, 66, 3, p.dark)
    g.rect(x, y - 51, 66, 4, mix(wall, p.ink, 0.42))
    g.rect(x - 2, y - 55, 70, 4, p.dark)
    g.rect(x - 2, y - 56, 70, 1, p.glass)
    for (let i = 0; i < 7; i++) g.line(x - 23, y - 55 + i * 0.9, x - 2, y - 57 + i * 0.9, i ? p.ink : p.glass, 0.91)
    g.rect(x + 8, y - 39, 23, 37, p.ink)
    g.rect(x + 9, y - 38, 21, 35, p.shade)
    g.rect(x + 10, y - 37, 19, 34, mix(p.lit, p.stone, 0.23))
    for (let i = 0; i < 2; i++) {
        g.rect(x + 11 + i * 9.5, y - 34, 7.5, 10, p.ink)
        g.rect(x + 11.8 + i * 9.5, y - 33, 5.83, 7.9, p.night ? p.gold : p.glass)
    }
    g.rect(x + 24, y - 20, 3, 1.6, p.ink)
    g.rect(x + 6, y - 42, 27, 2, p.ink)
    g.rect(x + 14, y - 42, 11, 1.2, p.sun)
    g.rect(x + 19, y - 37, 0.86, 33, p.dark)
    g.rect(x + 35, y - 40, 20, 26, blue)
    type(g, '5F', x + 37, y - 37, p.glass, 1.41)
    type(g, 'LIFT', x + 38, y - 21, p.mint, 0.62)
    for (let i = 0; i < 5; i++) {
        g.line(x - 18, y - 42 + i * 3, x - 6, y - 43 + i * 3, p.ink, 1.48)
        g.line(x - 18, y - 41 + i * 3, x - 6, y - 42 + i * 3, p.stone, 0.56)
    }
    for (const i of [3, 58]) {
        metal(a, g, x + i, y - 13, 2.85, 15, 0xc99836)
        for (let t = 0; t < 3; t++) g.rect(x + i, y - 4 - t * 4, 2.81, 1.5, p.ink)
        g.rect(x + i - 1.24, y + 0.2, 5.3, 2, p.dark)
    }
    for (const i of [7, 12]) g.rect(x + i, y - 79, 1.4, 24, p.dark)
    for (let i = 0; i < 5; i++) g.rect(x + 7, y - 58 - i * 5, 5, 0.85, p.dark)
    g.rect(x + 33, y - 67, 21, 10, p.shade)
    for (let i = 0; i < 6; i++) g.rect(x + 36 + i * 2.85, y - 65, 1.59, 7, p.ink)
    if (p.night) g.glow(x + 19, y - 41, 17, p.gold, 0.59)
}
export function parking(a: Artwork) {
    const { back: g, front: f, p, rng: r } = a
    const h = 156
    const road = mix(p.ink, p.stone, p.wet ? 0.41 : 0.53)
    const white = mix(road, p.glass, 0.78)
    g.fade(0, h - 8, W, H - h + 8, mix(road, p.fog, 0.34), p.ink)
    plaster(a, g, 0, h - 11, W, 10, mix(p.stone, p.lit, 0.18))
    g.rect(0, h - 12, W, 1.5, p.glass)
    g.rect(0, h - 2, W, 2, p.ink)
    for (const j of [h - 28, h - 24, h - 17]) {
        g.rect(0, j, W, 1.86, p.dark)
        g.rect(0, j, W, 0.57, mix(p.glass, p.stone, 0.5))
    }
    for (let x = 1; x < W; x += 18) {
        g.rect(x, h - 29, 1.8, 17, p.dark)
        g.rect(x + 0.23, h - 28, 0.41, 16, p.lit)
        g.rect(x, h - 12, 1, 11, p.shade)
        for (const u of [x - 3, x + 6]) g.rect(u, h - 8, 3, 2.2, p.night ? p.hot : p.lit)
        if (x % 36 === 1) g.rect(x + 2, h - 4, 13, 1, mix(p.stone, p.ink, 0.33))
    }
    for (const x of [17, 180, 354, 495]) {
        const lamp = mix(p.gold, p.mint, x === 354 ? 0.64 : 0.19)
        g.line(x, h - 4, x, 52, p.ink, 2.75)
        g.line(x + 0.67, h - 4, x + 0.67, 52, p.stone, 0.78)
        g.rect(x - 2, h - 14, 6.67, 15, p.dark)
        g.rect(x - 2, h - 12, 6.67, 3, p.stone)
        for (const d of [-1, 1]) {
            g.line(x, 54, x + d * 12, 47, p.ink, 2)
            g.line(x, 60, x + d * 9, 48, p.shade, 1.2)
            g.rect(x + 11 * d - 3, 46, 9, 3, p.dark)
            g.rect(x + 11 * d - 2, 48, 7.3, 1.25, lamp)
            g.rect(x + 11 * d - 3, 46, 9, 0.61, p.glass)
            g.line(x, h, x + (x - a.sunX) * 0.49, h + 18, p.shade, 1.7)
            if (p.night || p.obscure) {
                g.glow(x + 11 * d, 50, 22, lamp, 0.5)
                g.glow(x + 11 * d, 49, 9, lamp, 0.72, 0.65)
                g.glow(x + 11 * d, h + 16, 49, lamp, 0.36, 0.45)
            }
        }
    }
    g.poly(
        [
            [72, h],
            [145, h],
            [222, h + 23],
            [103, h + 17]
        ],
        mix(road, p.ink, 0.46)
    )
    roofAccess(a, g, 77, h)
    // Wheel stops and drainage channels on the far row
    const v = new View(248, 122, 255, 337)
    for (let i = -7; i <= 7; i++) {
        const u = 248 + i * 126
        g.poly(v.plane(u, u + 4, 255, 0.266, 0.429), white)
        const x = v.u(u + 60, 0.295)
        g.rect(x - 10, 158, 20, 4, p.ink)
        g.rect(x - 9, 157, 18, 3, mix(p.gold, p.stone, 0.29))
        for (let j = 0; j < 3; j++) g.rect(x - 7 + j * 6, 157, 2.89, 3, p.dark)
    }
    for (const [i, c, b] of [
        [-6, 0xc24938, 1],
        [-4, 0xe2e7e9, 0],
        [-1, 0xa3b2be, 1],
        [0, 0x94363a, 0],
        [4, 0x1c3946, 0],
        [5, 0xc0c7c4, 1]
    ]) {
        const x = v.u(248 + i * 126 + 60, 0.323)
        vehicleEnd(a, g, x, 166, 24, (v.x - x) * 0.056, c, i % 2 === 0, b)
    }
    for (let i = 0; i < 2; i++) {
        g.rect(0, 178 + i * 3, W, 1.2, mix(road, p.gold, 0.57))
        g.rect(0, 178.78 + i * 3, W, 0.67, p.shade)
    }
    for (let x = 13; x < W; x += 65) {
        g.rect(x, 184, 15, 2, p.ink)
        for (let k = 0; k < 11; k++) g.rect(x + k * 1.36, 184, 0.54, 2, p.stone)
    }
    // The near row runs diagonally. Its long edges meet a second
    // vanishing point at the same eye level as the end markings.
    const edge = (u: number, v: number, delta: number) => v + ((122 - v) * delta) / (937 - u)
    for (let j = -6; j <= 3; j++) {
        const x = 253 + j * 65,
            y = 211 + j * 10.4
        const len = 127 + j * 15
        const near = x + len,
            end = edge(x, y, len)
        if (y < 193) continue
        g.poly(
            [
                [x, y],
                [near, end],
                [near, end + 1.54],
                [x, y + 1.92]
            ],
            white
        )
        g.line(x, y, x + 22, y + 3.51, white, 1.63)
        g.line(x, y, x - 13, y - 2.1, white, 1.62)
        const u = near + 17,
            vv = end + 3.77
        g.poly(
            [
                [u, vv],
                [u + 24, vv + 3.39],
                [u + 27, vv + 10.4],
                [u, vv + 6]
            ],
            p.ink
        )
        g.poly(
            [
                [u, vv - 1.36],
                [u + 24, vv + 1.88],
                [u + 24, vv + 7],
                [u, vv + 3]
            ],
            mix(p.gold, p.stone, 0.24)
        )
        for (const k of [5, 16]) g.line(u + k, vv + k * 0.15, u + k, vv + 3.4 + k * 0.15, p.ink, 3.76)
    }
    for (const k of [0, 1, 2, 3]) {
        const x = 5 + 49 * k
        g.poly(
            [
                [x, 256],
                [x + 74, 194],
                [x + 88, 194],
                [x + 18, 256]
            ],
            mix(p.stone, road, 0.4)
        )
    }
    for (let k = 0; k < 2600; k++) {
        const x = r.int(0, W),
            v = r.int(156, 256),
            len = r.int(2, 12)
        g.shade(x, v, r.one([p.glass, p.ink, p.lit]), r.unit() * 0.35)
        if (k % 5 === 0) {
            const c = p.wet ? g.at(x, max(20, 150 - (v - 156) * 1.6)) : p.glass
            const below = g.at(x, v)
            if (below && c)
                g.rect(x, v, len, r.unit() * 0.62 + 0.17, mix(below, c, p.wet ? 0.21 + r.unit() * 0.34 : 0.07))
        }
    }
    // Enamel roof sign with a separate mounting plate and stainless straps.
    const u = 281,
        z = 104
    metal(a, g, u, z, 3.28, 54, p.stone)
    g.rect(u - 11, z - 10, 25, 30, p.ink)
    g.rect(u - 10, z - 9, 23, 28, 0xe0f2f4)
    g.rect(u - 9.27, z - 8.36, 21.5, 26.54, mix(0x07569f, p.ink, p.night ? 0.29 : 0.12))
    type(g, 'P', u - 4.6, z - 6.4, 0xe0f2f4, 2.49)
    type(g, '5F', u - 2, z + 12.45, 0xe0f2f4, 0.63)
    g.rect(u - 1.4, z + 24, 6, 1.48, p.glass)
    g.rect(u - 2.3, z + 50, 8, 4, p.ink)
    if (p.night) g.glow(u, z, 19, p.mint, 0.22)
    coupe(a, f, 319, 217, 0.548)
}
