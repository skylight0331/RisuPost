import { type Artwork, type Layer, type Point, W, H, abs, max, PI, sin, cos, mix, round } from './paints'
import { blades, leaves, tuft, broadleaf } from './grove'
import { ashlar, timber } from './surface'
import { rivet } from './props'

export function lamp(a: Artwork, x: number, y: number, h: number, g = a.back) {
    const { p } = a,
        w = h * 0.11,
        top = y - h
    const iron = mix(p.ink, 0x1a3631, 0.4 * p.light)
    const rim = mix(iron, p.lit, 0.41)
    const warm = p.night ? p.sun : mix(p.glass, p.sun, 0.61)
    g.oval(x, y, w * 0.92, w * 0.22, p.ink)
    for (const [k, yy, hh] of [
        [0.36, 1, 1],
        [0.74, 0.96, 0.06],
        [0.61, 0.92, 0.04],
        [0.51, 0.89, 0.04],
        [0.45, 0.71, 0.22],
        [0.54, 0.68, 0.04],
        [0.48, 0.66, 0.04],
        [0.61, 0.071, 0.057]
    ]) {
        const v = y - h * (1 - yy)
        g.rect(x - w * k * 0.5, v - h * hh, w * k, h * hh, iron)
        g.line(x - w * k * 0.21, v - h * hh, x - w * k * 0.21, v, rim, max(0.31, w * 0.086))
        if (k > 0.4) g.line(x - w * k * 0.54, v - h * hh, x + w * k * 0.52, v - h * hh, p.stone, 0.57)
    }
    g.path(
        [
            [x - w * 0.51, top - w * 0.32],
            [x, top + w * 0.62],
            [x + w * 0.53, top - w * 0.32]
        ],
        iron,
        w * 0.11
    )
    const front: Point[] = [
        [x - w * 0.73, top - w * 1.62],
        [x + w * 0.73, top - w * 1.62],
        [x + w * 0.47, top],
        [x - w * 0.45, top]
    ]
    g.poly(front, iron)
    g.poly(
        [
            [x - w * 0.57, top - w * 1.48],
            [x + w * 0.57, top - w * 1.48],
            [x + w * 0.36, top - w * 0.13],
            [x - w * 0.36, top - w * 0.13]
        ],
        warm
    )
    for (const d of [-1, 1])
        g.line(x + d * w * 0.18, top - w * 0.12, x + d * w * 0.26, top - w * 1.54, rim, max(0.51, w * 0.086))
    g.poly(
        [
            [x - w, top - w * 1.62],
            [x - w * 0.41, top - w * 2.09],
            [x, top - w * 2.46],
            [x + w * 0.43, top - w * 2.09],
            [x + w, top - w * 1.62]
        ],
        iron
    )
    g.line(x - w * 0.82, top - w * 1.66, x + w * 0.75, top - w * 1.66, p.stone, 0.63)
    g.line(x, top - w * 2.37, x - w * 0.41, top - w * 1.75, rim, w * 0.11)
    g.oval(x, top - w * 2.49, w * 0.12, w * 0.15, iron)
    g.line(x, top - w * 2.46, x, top - w * 2.79, p.ink, 0.71)
    if (p.night) {
        g.glow(x, top - w * 0.83, w * 4, p.gold, 0.56)
        g.glow(x, y, w * 6, p.gold, 0.39, 0.36)
        g.animate('light', x, top - w * 0.82, w, p.hot)
    }
}
function bench(a: Artwork, x: number, y: number, w: number) {
    const { back: g, p } = a
    const h = w * 0.52,
        v = y - h
    const chestnut = mix(p.shade, 0x954723, 0.12 + 0.78 * p.light)
    const iron = mix(p.ink, 0x1e3837, 0.47 * p.light),
        rim = mix(iron, p.lit, 0.4)
    const point = (u: number, t: number): Point => [x + u * (1 + t * 0.143) - t * 7, y - h * (0.52 - 0.144 * t)]
    g.poly(
        [
            [x - 7, y + 5],
            [x + w * 1.12, y + 6],
            [x + w - 12, y - 7],
            [x - 18, y - 6]
        ],
        mix(p.ink, p.shade, 0.23)
    )
    for (const q of [0.09, 0.5, 0.91]) {
        const u = x + q * w
        g.line(u, v - 0.72, u, y - 0.09 * h, iron, 2.61)
        g.line(u, v, u, y - 0.1 * h, rim, 0.67)
        g.line(u, y - 1, u - 4, y - 0.35 * h, p.ink, 2.43)
        g.line(u - 4, y - 0.34 * h, u + 4, y - 0.1 * h, p.ink, 1.41)
    }
    for (let i = 0; i < 4; i++) {
        const hh = h * 0.113,
            yy = v + i * h * 0.134
        timber(a, g, x, yy, w, hh, mix(chestnut, p.lit, i * 0.041))
        g.line(x, yy + hh, x + w, yy + hh, iron, 0.63)
        for (const q of [0.1, 0.51, 0.92]) rivet(g, x + q * w, yy + hh * 0.38, p.lit, iron)
    }
    for (let i = 0; i < 5; i++) {
        const t = i / 5,
            n = t + 0.2
        const tone = mix(chestnut, p.lit, 0.36 - 0.056 * i)
        g.poly([point(0, t), point(w, t), point(w, n), point(0, n)], tone)
        g.line(...point(0, n), ...point(w, n), mix(iron, chestnut, 0.29), 0.56)
        g.line(...point(w * 0.14, t), ...point(w * 0.41, t), mix(tone, p.sun, 0.26), 0.43)
    }
    const [u, z] = point(0, 1)
    timber(a, g, u, z, 1.143 * w, h * 0.062, chestnut)
    for (const d of [-1, 1]) {
        const xx = x + w * (d < 0 ? 0.066 : 0.943)
        const [post, v] = point(w * (d < 0 ? 0.086 : 0.916), 1)
        const knee = y - h * 0.26
        const curl: Point[] = [
            [xx, y - h * 0.683],
            [post + d * 3, y - h * 0.678],
            [post + d * 7, y - h * 0.635],
            [post + d * 7, y - h * 0.573],
            [post + d * 5, y - h * 0.532],
            [post + d * 2, y - h * 0.556],
            [post + d * 3, y - h * 0.59]
        ]
        g.path(curl, iron, 1.87)
        g.path(curl, rim, 0.45)
        g.line(post, y - h * 0.666, post + d, v, iron, 2.37)
        g.line(post - 0.31, y - h * 0.666, post + d - 0.31, v, rim, 0.69)
        g.ring(post + d * 3, v - 3.8, 2.73, iron, 1.29)
        g.poly(
            [
                [post - 3, v],
                [post + 4, v],
                [post + 2, knee],
                [post + d * 3 + 1.3, y + 2],
                [post + d * 3 - 2, y + 2],
                [post - 2, knee]
            ],
            iron
        )
        g.path(
            [
                [post - d * 11, v + 2],
                [post - d * 4, knee],
                [post, y - 4],
                [post + d * 3, y + 3]
            ],
            iron,
            2.1
        )
        g.line(post, v + 1, post + d * 3, y + 3, rim, 0.73)
        g.rect(post + d * 3 - 3, y + 2, 7, 2, iron)
        rivet(g, post, v + 1, p.lit, iron)
    }
}
export function promenade(a: Artwork) {
    const { p, rng: r, back: g, front: f } = a
    const c = leaves(a),
        flowers = a.is('sakura')
    const pink = leaves(a, 0xee86ae)
    for (const side of [-1, 1]) {
        for (let j = 0; j < 4; j++) {
            const x = 235 + side * (37 + 40 * j)
            const h = 54 + j * 22
            broadleaf(a, g, x, 142 + j * 9, h, flowers ? pink : c, -side * (4 + j * 7))
        }
    }
    if (flowers) {
        for (let i = 0; i < 371; i++) {
            const x = r.int(0, W),
                v = r.int(148, H),
                w = (v - 136) * 0.021
            g.line(x, v, x + w, v - 0.84, mix(p.hot, pink[2], r.unit() * 0.68), max(0.61, w * 0.48))
        }
        for (let j = 0; j < 18; j++) {
            const x = r.int(7, 497),
                h = r.int(17, 47)
            f.line(x, 0, x + 2, h - 7, p.ink, 0.68)
            f.oval(x, h, 5.21, 7.44, 0x9a2838)
            f.oval(x, h, 4.38, 6.97, mix(0xdd4a44, p.hot, 0.35))
            for (let k = -5; k <= 5; k += 2) f.line(x - 3.77, h + k, x + 3.77, h + k, 0x983134, 0.48)
            f.rect(x - 2.51, h - 7.82, 5.31, 1.74, p.dark)
            f.rect(x - 2.41, h + 6.17, 5.28, 1.72, p.dark)
            if (p.night) f.glow(x, h, 17, p.gold, 0.41)
        }
        lamp(a, 278, 168, 62)
        bench(a, 280, 206, 81)
        return
    }
    const stone = mix(p.shade, p.glass, 0.42)
    for (let j = 0; j < 9; j++) {
        const v = 179 + 0.81 * j + 1.11 * j * j
        const w = 84 + j * 4.8
        const t = 202 + (j % 2) * 14
        const h = 0.8 + 2.22 * j
        for (let x = t - w * 0.4 - 2 * (26 + 3 * j); x < 429; x += 26 + 3 * j) {
            const lit = mix(stone, p.ink, 0.27 * r.unit())
            g.poly(
                [
                    [x, v],
                    [x + 25.74 + 3 * j, v],
                    [x + 30 + 3 * j, v + h],
                    [x + 2, v + h]
                ],
                lit
            )
            g.line(x, v, x + 25 + 3 * j, v, mix(lit, p.sun, 0.21), 0.61)
        }
    }
    for (let j = 0; j < 3; j++) {
        const x = 185 + 16 * j
        lamp(a, x, 156 - j * 4, 52 - 13 * j)
    }
    lamp(a, 240, 199, 108)
    bench(a, 257, 214, 99)
    const grass = leaves(a, 0x3b7054)
    for (let i = 0; i < 79; i++) {
        const x = r.int(302, 390),
            v = r.int(232, H + 4)
        blades(f, r, x, v, r.int(2, 11), grass, 0.83)
    }
    for (let j = 0; j < 51; j++) {
        const x = r.int(138, 398),
            v = r.int(199, H)
        const color = mix(0xa9632e, p.shade, r.unit() * 0.64)
        g.line(x, v, x + 2.61, v - 0.54, color, 1)
    }
}

function grave(a: Artwork, x: number, y: number, h: number, kind: number) {
    const { back: g, p, rng: r } = a
    const worn = mix(p.shade, p.glass, r.unit() * 0.29 + 0.17),
        shadow = mix(p.ink, worn, 0.35)
    const dark = mix(p.ink, worn, 0.17),
        rim = mix(worn, p.sun, 0.21 + 0.21 * p.light)
    const moss = leaves(a, 0x556d35),
        w = h * (0.43 + 0.17 * r.unit()),
        v = y - h
    g.poly(
        [
            [x - w * 0.68, y],
            [x + w * 0.87, y - 1.6],
            [x + w * 1.66, y + h * 0.09],
            [x + w * 0.42, y + h * 0.14]
        ],
        p.ink
    )
    const stone = (u: number, z: number, l: number, height: number) => {
        g.rect(u - 0.09 * w, z, l + w * 0.09, height, shadow)
        g.fade(u, z, l, height, worn, mix(worn, shadow, 0.49), 6)
        g.line(u, z, u + l, z, rim, max(0.41, h * 0.028))
        g.line(u + l, z, u + l, z + height, mix(worn, rim, 0.47), max(0.4, h * 0.024))
        for (let j = 0; j < 7; j++) {
            const ux = u + r.unit() * l,
                vy = z + r.unit() * height
            g.line(ux, vy, ux, vy + height * 0.114, mix(worn, shadow, r.unit() * 0.76), 0.47)
        }
    }
    if (kind === 0) {
        stone(x - w * 0.54, y - 0.47 * h, w * 1.08, h * 0.44)
        stone(x - w * 0.15, v, w * 0.28, h * 0.59)
        stone(x - w * 0.47, v + h * 0.145, w * 0.93, h * 0.141)
        g.line(x, v + 0.065 * h, x, v + 0.4 * h, dark, 0.91)
        g.line(x - w * 0.36, v + 0.22 * h, x + w * 0.36, v + 0.22 * h, dark, 0.91)
        if (h > 32) {
            g.ring(x, v + h * 0.209, w * 0.257, shadow, w * 0.043)
            stone(x - w * 0.19, v + h * 0.097, w * 0.38, h * 0.217)
            g.oval(x, v + h * 0.207, w * 0.101, h * 0.053, dark)
            g.line(x - 0.069 * w, v + 0.203 * h, x + 0.079 * w, v + 0.203 * h, rim, 0.71)
            g.line(x, v + 0.16 * h, x, v + 0.249 * h, rim, 0.71)
        }
    } else {
        if (kind === 1) {
            g.oval(x - w * 0.07, v + w * 0.34, w * 0.51, w * 0.46, dark)
            g.oval(x, v + w * 0.32, w * 0.5, w * 0.43, worn)
            g.oval(x, v + w * 0.27, w * 0.36, w * 0.34, shadow)
            g.oval(x, v + w * 0.29, w * 0.31, w * 0.3, worn)
        } else {
            g.poly(
                [
                    [x - 0.57 * w, v + 0.2 * h],
                    [x - w * 0.31, v + 0.1 * h],
                    [x, v],
                    [x + 0.3 * w, v + 0.09 * h],
                    [x + 0.5 * w, v + 0.2 * h]
                ],
                worn
            )
            g.path(
                [
                    [x - 0.55 * w, v + 0.2 * h],
                    [x, v],
                    [x + 0.5 * w, v + 0.2 * h]
                ],
                rim,
                0.62
            )
        }
        stone(x - w * 0.47, v + h * 0.18, w * 0.94, h * 0.72)
        if (kind === 2) stone(x - w * 0.57, v + 0.17 * h, w * 1.14, h * 0.09)
        g.line(x - w * 0.33, v + 0.24 * h, x - w * 0.33, y - 0.22 * h, shadow, 0.64)
        g.line(x + w * 0.33, v + 0.26 * h, x + w * 0.33, y - 0.22 * h, rim, 0.57)
        g.ring(x, v + 0.37 * h, w * 0.108, shadow, max(0.48, h * 0.034))
        g.line(x, v + 0.298 * h, x, v + 0.48 * h, dark, max(0.38, h * 0.019))
        g.line(x - 0.092 * w, v + 0.365 * h, x + 0.092 * w, v + 0.365 * h, dark, 0.39 + h * 0.012)
    }
    for (let i = 0; i < 3; i++) {
        const size = w * (0.31 + 0.2 * r.unit())
        const yy = v + (0.54 + 0.072 * i) * h
        g.line(x - size * 0.5, yy, x + size * 0.5, yy, dark, 0.32 + 0.014 * h)
        g.line(x - size * 0.5, yy + 0.021 * h, x + size * 0.34, yy + 0.021 * h, worn, 0.37)
    }
    stone(x - w * 0.59, y - 0.19 * h, 1.18 * w, 0.11 * h)
    stone(x - w * 0.71, y - 0.08 * h, 1.42 * w, 0.08 * h)
    if (h > 25) {
        for (let j = 0; j < 8; j++) {
            const u = x - w * 0.6 + w * 1.2 * r.unit(),
                v = y - 0.12 * h * r.unit()
            g.oval(u, v, 0.06 * w, 0.03 * w, moss[r.int(1, 2)])
            blades(g, r, u, y, h * (r.unit() * 0.15 + 0.07), moss, 0.43)
        }
        if (kind === 2)
            g.path(
                [
                    [x + w * 0.24, v + h * 0.25],
                    [x + w * 0.16, v + h * 0.41],
                    [x + w * 0.29, v + h * 0.58],
                    [x + w * 0.19, v + h * 0.7]
                ],
                dark,
                0.67
            )
    }
}
export function cemetery(a: Artwork) {
    const { p, rng: r, back: g, front: f, horizon: y } = a
    const c = leaves(a)
    for (const x of [15, 65, 138, 211, 315, 410, 475]) {
        const h = r.int(52, 103)
        broadleaf(a, g, x, y + 9, h, c, x > 256 ? -11 : 13)
    }
    const up = y - 18
    for (let x = 0; x < W; x += 4) {
        const tip = up + sin(x / 23) * 3 - 5
        g.line(x, tip, x, y + 6, p.ink, 0.73)
        g.poly(
            [
                [x - 1, tip + 2],
                [x, tip - 2.68],
                [x + 1, tip + 2]
            ],
            p.ink
        )
        if (x % 24 === 0) g.rect(x - 1, tip - 4, 2.61, y + 12 - tip, p.dark)
    }
    for (let j = 0; j < 2; j++) g.rect(0, up + 4 + j * 9, W, 1.58, p.dark)
    const grass = leaves(a, 0x446245)
    for (let row = 0; row < 6; row++) {
        const depth = 1 / (6.8 - row)
        const v = y - 2 + 110 * depth
        for (let i = 0; i < 19; i++) {
            const x = (i - 9.5) * 108 * depth + 242 + 3 * sin(i * 8.6)
            if (x < -14 || x > W + 14 || abs(x - 259) < 12 + 65 * depth) continue
            grave(a, x, v + r.unit() * 3, (52 + 24 * r.unit()) * depth, r.int(0, 2))
        }
    }
    const center = 249
    for (let j = 0; j < 11; j++) {
        const t = (2.4 + j) / 13.4,
            u = center - 39 * t ** 1.67,
            z = y + 101 * t * t
        const w = 9.5 * t
        g.oval(u, z, w, w * 0.29, p.dark)
        g.oval(u, z - 0.14 * w, 0.91 * w, 0.24 * w, p.stone)
        for (let k = 0; k < 6; k++) blades(g, r, u + (r.unit() - 0.5) * w * 3, z + 2, w * 0.82, grass, -0.42)
    }
    grave(a, 276, y + 76, 61, 0)
    grave(a, 190, y + 81, 47, 1)
    grave(a, 226, y + 97, 39, 2)
    for (let j = 0; j < 81; j++) {
        const x = r.int(147, 327)
        blades(f, r, x, y + r.int(78, 132), r.int(3, 13), grass, 0.4)
    }
    for (const x of [261, 268, 292]) {
        const v = y + 84 + r.int(-1, 4)
        g.oval(x, v, 4, 1, p.ink)
        g.rect(x - 2, v - 6, 4, 6, mix(p.shade, p.hot, 0.72))
        g.oval(x, v - 6, 1.91, 0.51, p.glass)
        g.oval(x, v - 8, 0.76, 1.61, p.sun)
        g.glow(x, v - 8, 16, p.gold, 0.67)
        g.animate('light', x, v - 8, 4, p.hot)
        f.glow(x, v - 6, 14, p.gold, 0.42)
    }
    g.animate('motes', 252, 110, 215, p.glass, 96)
}

function blossom(a: Artwork, g: Layer, x: number, y: number, size: number) {
    const { p, rng: r } = a
    const red = mix(p.shade, r.one([0xdc2154, 0xea5a65, 0xbd223a, 0xce1a3f, 0xeb7993]), 0.44 + 0.56 * p.light)
    const pink = mix(red, p.sun, 0.41),
        burgundy = mix(red, p.ink, 0.56)
    g.oval(x, y, size, size * 0.9, burgundy)
    for (let j = 0; j < 9; j++) {
        const angle = j * 2.36,
            t = 1 - j / 11
        const u = x + sin(angle) * size * 0.66 * t,
            v = y + cos(angle) * size * t * 0.56
        const w = (1 - j * 0.056) * size * 0.48
        g.oval(u, v, w, w * 0.81, j % 3 ? red : mix(red, burgundy, 0.48))
        if (size > 1.6) {
            g.line(u - w * 0.69, v - 0.32 * w, u + w * 0.56, v - 0.61 * w, pink, w * 0.38)
            g.line(u - w * 0.53, v + 0.61 * w, u + w * 0.36, v + 0.31 * w, burgundy, w * 0.28)
        }
    }
    g.oval(x, y - 0.31, size * 0.19, size * 0.13, p.gold)
}
export function roses(a: Artwork) {
    const { back: g, front: f, p, rng: r } = a
    const c = leaves(a, 0x407247)
    for (let row = 0; row < 6; row++) {
        const q = 1 / (6.37 - row)
        const w = 51 * q,
            h = 36 * q,
            x0 = 252 + sin(row * 0.83) * 5
        const v = 131 + 61 * q
        for (const side of [-1, 1]) {
            const x = x0 + side * w
            const col = mix(c[1], p.fog, 0.31 / (1 + q))
            const start = side > 0 ? x : x - 235
            g.rect(start, v - h, 235, h, col)
            g.rect(start, v - h - 3, 235, 3 + 4 * q, c[2])
            for (let i = 0; i < 410; i++) {
                const u = start + 235 * r.unit(),
                    y = v - h * r.unit()
                g.oval(u, y, q * r.unit() * 3 + 0.4, q + r.unit(), c[r.int(0, 2)])
            }
            for (let i = 0; i < 54; i++) {
                const u = start + 235 * r.unit(),
                    y = v - h + q * r.int(-3, 4)
                tuft(g, r, u, y, q * 3 + 1, c, side)
                if (i % 4 === 0) blossom(a, g, u, y, q + r.unit() * 1.22)
            }
            g.line(x, v - h - 1, x, v, c[2], q * 0.71)
        }
    }
    // Side corridors meet the main path at different depths.
    for (const d of [-1, 1]) {
        for (const [t, n] of [
            [0.21, 0.38],
            [0.51, 0.69],
            [0.84, 1.24]
        ]) {
            const pos = (z: number, k: number): Point => [251 + 112 * d * z, 136 + z * (109 - 85 * k)]
            g.poly([pos(t, 0), pos(t, 1), pos(n, 1), pos(n, 0)], c[1])
            for (let j = 0; j < 151; j++) {
                const z = t + r.unit() * (n - t)
                const [u, v] = pos(z, r.unit())
                g.oval(u, v, z * 2.7, z * 1.67, c[r.int(0, 2)])
            }
            for (let j = 0; j < 27; j++) {
                const z = t + r.unit() * (n - t)
                const [u, v] = pos(z, 1)
                tuft(g, r, u, v, z * 6, c)
                if (j % 6 === 0) blossom(a, g, u, v, z * 4)
            }
        }
    }
    for (let i = 0; i < 3; i++) {
        const q = 1 / (3.1 - i),
            x = 251 + sin(i) * 6,
            v = 137 + 87 * q
        const w = 58 * q,
            mid = v - 114 * q
        const iron = mix(p.ink, 0x1c3f34, p.light * 0.52),
            edge = mix(iron, p.gold, 0.36)
        for (const k of [-1, 1]) {
            const u = x + w * k
            g.oval(u + 4 * q * k, v, 9 * q, 1.9 * q, c[0])
            for (let j = 0; j < 2; j++) {
                const xx = u + j * 8 * q * k
                g.line(xx, v, xx, mid, iron, 2 * q)
                g.line(xx, mid, xx, v, edge, 0.56 * q)
            }
            for (let j = 0; j < 13; j++) {
                const y = mid + j * 8 * q
                g.path(
                    [
                        [u, y],
                        [u + k * 8 * q, y + 5 * q],
                        [u, y + 10 * q]
                    ],
                    iron,
                    q * 0.92
                )
            }
        }
        const arch = (phi: number, z: number): Point => [x + cos(phi) * (w + z * q), mid - sin(phi) * (w + z * q)]
        for (let j = 0; j < 35; j++) {
            const t = (j * PI) / 35,
                n = ((j + 1) * PI) / 35
            g.line(...arch(t, 0), ...arch(n, 0), iron, q * 2.71)
            g.line(...arch(t, 8), ...arch(n, 8), iron, q * 1.86)
            g.line(...arch(t, 0), ...arch(n, 8), edge, q * 1.14)
            if (j % 4 === 0) g.ring(...arch(t, 4), q * 3, iron, 0.83)
        }
        const shoot = (u: number, y: number, w: number) => {
            tuft(g, r, u, y, w, c)
            if (r.unit() > 0.33) blossom(a, g, u - 1, y - 0.31 * w, w * (0.34 + 0.31 * r.unit()))
        }
        for (let j = 0; j < 63; j++) {
            const t = PI * r.unit()
            shoot(...arch(t, r.int(-3, 12)), q * (6 + r.unit() * 6))
        }
        for (const side of [-1, 1]) {
            for (let j = 0; j < 24; j++) {
                const u = x + w * side + side * q * (4 + sin(j * 0.4) * 7)
                const y = mid + q * j * 4.47
                if (j % 5 !== 0) shoot(u, y, (5 + 6 * r.unit()) * q)
            }
        }
    }
    for (const side of [-1, 1]) {
        const start = 257 + side * 49
        for (let i = 0; i < 49; i++) {
            const q = i / 49,
                x = start + side * (q * 197 + r.int(-5, 5))
            const v = 217 + sin(q * 8) * 12 + r.int(-6, 6)
            tuft(f, r, x, v, 13 + 5 * r.unit(), c)
            if (i % 2) blossom(a, f, x, v - 3, 2 + 5 * r.unit())
            tuft(f, r, x + 4, v + 26, 18, c)
            if (i % 3) blossom(a, f, x, v + 23, 4 + 5 * r.unit())
        }
    }
    f.animate('leaf', 245, 2, 22, 0xe66782, 414)
}

function booth(a: Artwork, x: number, y: number, w: number, h: number, bold: number) {
    const { p, front: g } = a
    const awning = mix(bold, p.shade, p.night ? 0.29 : 0.13)
    const cream = mix(p.glass, p.sun, 0.46)
    const panel = mix(awning, p.ink, 0.44)
    g.rect(x, y - h, w, h, p.ink)
    g.rect(x + 2, y - h + 1, w - 4, h * 0.7, p.night ? p.gold : cream)
    for (let i = 0; i < 5; i++) {
        const u = x + 3 + i * (w - 6) * 0.2
        g.rect(u, y - h + 2, (w - 6) * 0.17, h * 0.56, mix(p.dark, p.hot, 0.21))
        const price = i % 2 ? awning : cream
        g.oval(u + w * 0.081, y - 0.52 * h, w * 0.052, h * 0.09, price)
        g.rect(u + w * 0.06, y - 0.49 * h, 2, 0.12 * h, p.ink)
        g.line(u + 1, y - 0.81 * h, u + w * 0.09, y - 0.81 * h, p.sun, 0.84)
    }
    timber(a, g, x, y - h * 0.32, w, h * 0.32, panel)
    g.rect(x - 1, y - h * 0.37, w + 2, 2.41, cream)
    for (let i = 0; i < 7; i++) {
        const u = x + (w * i) / 7,
            v = u + w / 7
        const color = i % 2 ? cream : awning
        const m = x + w * 0.5
        g.poly(
            [
                [u, y - h],
                [m + (u - m) * 0.76, y - h * 1.26],
                [m + (v - m) * 0.76, y - h * 1.26],
                [v, y - h]
            ],
            color
        )
        g.rect(u, y - h, w / 7, 2, color)
        g.oval((u + v) / 2, y - h + 2, w / 14, 1.87, color)
        if (p.night) {
            g.oval(u + 1, y - h + 0.66, 0.58, 0.61, p.sun)
            if (i % 2) g.animate('light', u, y - h, 3, p.gold)
        }
    }
    g.line(x + w * 0.11, y - h * 1.27, x + w * 0.89, y - h * 1.27, p.stone, 0.71)
    g.line(x + w * 0.5, y - h * 1.28, x + w * 0.5, y - h * 1.53, p.dark, 0.82)
    g.animate('flag', x + w * 0.5, y - h * 1.53, round(w * 0.21), bold)
}
export function amusement(a: Artwork) {
    const { p, back: g, front: f, rng: r } = a
    const x = 299,
        v = 87,
        radius = 64
    const steel = mix(p.shade, p.lit, 0.52),
        cream = mix(p.stone, p.sun, 0.67)
    const cyan = mix(p.dark, 0x318795, 0.61),
        red = mix(p.dark, 0xc2364c, 0.81)
    for (let i = 0; i < 70; i++) {
        const u = i * 7.36,
            w = u + 7.36
        const y = (t: number) => 122 + sin(t * 0.034 + 2) * 11 + cos(t * 0.061) * 6 + sin(t * 0.021) * 24
        if (i % 2 === 0) g.rect(u, y(u), 1.5, 155 - y(u), p.dark)
        g.line(u, y(u), w, y(w), red, 2.44)
        g.line(u, y(u), w, y(w), cream, 0.58)
        if (p.night) g.oval(u, y(u), 0.73, 0.57, p.sun)
    }
    for (const k of [-1, 1]) {
        const end = x + k * 42
        for (const h of [-3, 3]) {
            g.line(x + h, v, end + h * 1.8, 171, p.ink, 2.74)
            g.line(x + h, v, end + h * 1.8, 171, steel, 0.68)
        }
        for (let j = 0; j < 10; j++) {
            const phi = j / 10,
                q = phi + 0.1
            const side = j % 2 ? 1 : -1
            g.line(
                x + 42 * k * phi + side * (3 + 2.4 * phi),
                v + phi * 84,
                x + 42 * k * q - side * (3 + 2.4 * q),
                v + q * 84,
                p.dark,
                1.02
            )
        }
        ashlar(g, end - 8, 163, 17, 11, p.stone, p.ink, p.lit, 4)
    }
    for (let k = -1; k <= 1; k++) {
        const w = radius + k * 4.51
        g.ring(x, v, w, p.ink, 2.2)
        g.ring(x, v, w, steel, 0.78)
    }
    g.animate('wheel', x, v, radius, p.hot)
    timber(a, f, x - 36, 165, 72, 5, p.stone)
    f.rect(x - 34, 170, 68, 4, p.ink)
    for (let j = 0; j < 4; j++) {
        f.rect(x - 24 - j * 1.7, 171 + 2.26 * j, 46 + 3 * j, 2.4, j % 2 ? p.dark : p.stone)
    }
    for (let i = 0; i < 11; i++) f.line(x - 32 + i * 6, 165, x - 32 + i * 6, 156, steel, 0.83)
    f.line(x - 33, 156, x + 29, 156, steel, 0.95)
    for (const k of [-1, 1]) {
        const side = 254 + k * 63
        for (let j = 0; j < 6; j++) {
            const z = j / 5,
                xx = side + k * j * 34
            const size = 21 + z * 38
            booth(a, xx - size / 2, 172 + 53 * z, size, 21 + 29 * z, j % 2 ? cyan : red)
        }
        for (let i = 0; i < 12; i++) {
            const u = 252 + k * 43 + k * i * 11,
                z = 168 + i * 3.81
            f.rect(u, z - 8, 1.48, 9, p.ink)
            f.line(u, z - 8, u + k * 11, z - 4, mix(p.dark, p.stone, 0.29), 1.23)
            f.oval(u, z - 9, 0.96, 1, p.gold)
        }
    }
    booth(a, 322, 190, 51, 37, 0xbb324c)
    lamp(a, 201, 218, 97, f)
    for (let i = 0; i < 2; i++) {
        const x = i ? 414 : 0,
            y = i ? -3 : 18
        const cable = (u: number) => y + sin((u / 240) * PI) * 26
        if (!i) {
            f.rect(239, y - 4, 3.1, 153, p.dark)
            f.rect(239.4, y - 4, 0.73, 153, p.stone)
            f.oval(240.5, y - 5, 2.14, 2.36, p.gold)
        }
        for (let j = 0; j < 15; j++) {
            const xx = 16 * j
            f.line(x + xx, cable(xx), x + xx + 16, cable(xx + 16), p.ink, 1.17)
            f.oval(x + xx, cable(xx) + 2.8, 1.51, 2.43, i % 2 ? p.mint : p.sun)
            if (p.night) f.glow(x + xx, cable(xx) + 3, 8, p.gold, 0.38)
        }
    }
    for (let j = 0; j < 73; j++) {
        const y = r.int(184, 254),
            x = r.int(232, 317)
        const hue = r.one([cyan, red, p.gold, p.lit])
        g.line(x, y, x + r.unit() * 1.87, y - 0.34, hue, 0.71)
    }
}
