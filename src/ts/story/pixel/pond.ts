import { type Artwork, type Layer, type Point, H, abs, max, mix, sin, cos, PI } from './paints'
import { leaves, blades, tuft, pine } from './grove'
import { timber, ashlar, metal } from './surface'
import { rivet } from './props'

export function lantern(a: Artwork, g: Layer, x: number, y: number, h: number) {
    const { p, rng: r } = a
    const stone = mix(p.shade, p.glass, 0.34),
        rim = mix(stone, p.sun, 0.34),
        dark = mix(p.ink, stone, 0.22)
    const moss = leaves(a, 0x567335)
    const block = (v: number, w: number, hh: number) => {
        const top = y - h * v,
            l = x - h * w * 0.5
        g.rect(l, top, h * w, h * hh, dark)
        g.rect(l + h * w * 0.12, top + 0.31, h * w * 0.83, h * hh - 0.62, stone)
        g.rect(l + h * w * 0.68, top + 0.31, h * w * 0.19, h * hh - 0.62, mix(stone, rim, 0.41))
        g.line(l, top, l + h * w, top, rim, h * 0.018)
        for (let i = 0; i < w * 21; i++) {
            const u = l + h * w * r.unit(),
                v = top + h * hh * r.unit()
            g.line(u, v, u + h * r.unit() * 0.031, v - 0.26, mix(stone, dark, r.unit() * 0.51), 0.39)
        }
    }
    block(0.13, 0.49, 0.13)
    block(0.19, 0.33, 0.07)
    block(0.52, 0.14, 0.37)
    block(0.57, 0.31, 0.1)
    block(0.59, 0.42, 0.046)
    const glass = p.night || p.light < 0.69 ? p.hot : p.glass
    const u = y - h * 0.79
    g.rect(x - 0.17 * h, u, 0.34 * h, h * 0.21, dark)
    g.rect(x - 0.126 * h, u + h * 0.037, 0.249 * h, h * 0.14, glass)
    for (const k of [-1, 0, 1]) g.rect(x + k * 0.071 * h, u + 0.021 * h, h * 0.021, h * 0.21, dark)
    g.line(x - 0.17 * h, u + 0.119 * h, x + 0.17 * h, u + 0.119 * h, dark, 0.019 * h)
    if (p.night || p.light < 0.69) {
        g.glow(x, u + 0.08 * h, h * 0.42, p.gold, 0.68)
        g.animate('light', x, u + 0.081 * h, h * 0.074, p.gold)
    }
    const roof = y - h * 0.94
    g.poly(
        [
            [x - 0.31 * h, u + h * 0.01],
            [x - 0.17 * h, u - 0.031 * h],
            [x, roof],
            [x + 0.21 * h, u - 0.039 * h],
            [x + 0.31 * h, u + h * 0.01],
            [x + 0.29 * h, u + h * 0.058],
            [x - 0.29 * h, u + h * 0.058]
        ],
        dark
    )
    g.poly(
        [
            [x - 0.31 * h, u + h * 0.01],
            [x - 0.17 * h, u - 0.031 * h],
            [x, roof],
            [x + 0.21 * h, u - 0.039 * h],
            [x + 0.31 * h, u + h * 0.01]
        ],
        stone
    )
    g.line(x, roof, x + h * 0.189, u - 0.041 * h, rim, h * 0.016)
    g.oval(x, roof, h * 0.074, h * 0.028, stone)
    g.oval(x, roof - h * 0.045, h * 0.042, h * 0.043, mix(stone, rim, 0.28))
    g.line(x, roof - 0.041 * h, x, roof - 0.12 * h, dark, 0.023 * h)
    for (let i = 0; i < 12; i++) {
        const k = (r.unit() - 0.5) * 0.49 * h
        g.oval(x + k, u - h * 0.121 + abs(k) * 0.54, h * 0.033, h * 0.018, moss[r.int(1, 3)])
    }
}
export function pad(a: Artwork, x: number, y: number, w: number, bloom: boolean) {
    const { p, front: f, rng: r } = a,
        c = leaves(a, 0x438751)
    const phase = r.unit() * PI * 2
    const green = mix(c[2], c[3], r.unit() * 0.62)
    const point = (phi: number, k = 1): Point => [
        x + w * k * cos(phi),
        y - 0.071 * w + w * k * 0.29 * sin(phi) + 0.046 * w * cos(phi * 3 + phase)
    ]
    f.oval(x, y + 0.12 * w, w * 1.04, w * 0.28, mix(p.ink, p.air, 0.19))
    for (let j = 0; j < 27; j++) {
        const q = phase + (j * PI) / 14,
            z = q + PI / 14
        const col = mix(green, c[1], 0.11 + r.unit() * 0.19)
        f.poly([[x, y], point(q), point(z)], col)
        if (j % 3 === 1) f.line(x, y, ...point(q, 0.93), mix(col, c[4], 0.28), max(0.29, w * 0.027))
        f.line(...point(q), ...point(z), sin(q) < 0 ? c[3] : c[1], max(0.36, w * 0.049))
    }
    if (!bloom) return
    const u = x + w * (r.unit() - 0.57),
        v = y - w * (0.36 + r.unit() * 0.63)
    f.line(x, y, u, v, c[1], w * 0.089)
    f.line(x + 0.12, y, u + 0.16, v, c[3], w * 0.039)
    const rose = mix(p.stone, 0xf24682, 0.52 + 0.47 * p.light)
    const light = mix(rose, p.sun, 0.72),
        dark = mix(rose, p.ink, 0.47)
    const bud = (k: number, height: number, z: number, color: number) => {
        const dx = k * w,
            dy = height * w,
            v1 = v + w * z
        const pt = (t: number, side: number): Point => {
            const arc = sin(t * PI) ** 0.78,
                spread = w * 0.131 * arc * side
            return [u + t * dx + spread * (1 - abs(k) * 0.65), v1 - t * dy - dx * 0.16 * arc * side]
        }
        for (let j = 0; j < 8; j++) {
            const t = j / 8,
                q = (j + 1) / 8
            const shade = mix(light, color, t * 0.87)
            f.poly([pt(t, -1), pt(q, -1), pt(q, 1), pt(t, 1)], shade)
            f.line(...pt(t, -1), ...pt(q, -1), mix(shade, rose, 0.62), max(0.32, w * 0.027))
            f.line(...pt(t, 1), ...pt(q, 1), mix(shade, light, 0.46), max(0.29, w * 0.024))
        }
    }
    for (let i = -3; i <= 3; i++) bud(i * 0.17, 0.73 - abs(i) * 0.11, 0, i % 2 ? rose : dark)
    f.oval(u, v - 0.15 * w, 0.27 * w, 0.14 * w, p.gold)
    for (let j = -3; j <= 3; j++)
        f.line(u + j * 0.061 * w, v - 0.15 * w, u + j * 0.091 * w, v - w * (0.29 + 0.073 * r.unit()), p.sun, 0.49)
    for (let i = -2; i <= 2; i++) bud(i * 0.31, 0.31 - 0.051 * abs(i), 0.061, mix(light, rose, 0.24 * abs(i)))
}
export function lotus(a: Artwork) {
    const { rng: r, front: f, p } = a
    for (let j = 0; j < 87; j++) {
        const t = j / 87
        const x = r.int(17, 495),
            y = 152 + t * 103
        const w = (3 + t * 21) * (0.43 + r.unit() * 0.65)
        if (y > 181 && x > 182 && x < 331) continue
        pad(a, x, y, w, j % 4 === 1)
    }
    for (const [x, v, w, flower] of [
        [228, 176, 6, 1],
        [291, 181, 9, 0],
        [311, 186, 14, 1],
        [236, 202, 14, 0],
        [196, 213, 19, 1],
        [297, 219, 16, 0],
        [256, 227, 25, 1],
        [219, 248, 21, 0],
        [311, 252, 23, 1]
    ])
        pad(a, x, v, w, !!flower)
    for (const s of [-1, 1]) {
        const c = leaves(a)
        for (let j = 0; j < 51; j++) {
            const u = 256 + s * (75 + r.unit() * 167),
                v = 201 + r.unit() * 61
            blades(f, r, u, v, 9 + r.unit() * 21, c, s * 0.4)
        }
    }
    f.animate('motes', 254, 105, 326, p.sun, 79)
}
export function poolEdge(a: Artwork, x: number, c: number[]) {
    const { p, rng: r, front: f } = a
    f.oval(x, 220, 134, 19, p.dark)
    f.oval(x, 220, 129, 17, c[1])
    for (let j = 0; j < 84; j++) {
        const u = x + (r.unit() - 0.5) * 235,
            y = 193 + sin(u * 0.03) * 6 + 37 * r.unit(),
            w = r.int(4, 13)
        f.poly(
            [
                [u - w, y],
                [u - w * 0.63, y - w * 0.71],
                [u + w * 0.26, y - w * 0.91],
                [u + w, y],
                [u + w * 0.39, y + w * 0.21]
            ],
            p.shade
        )
        f.line(u - w * 0.64, y - w * 0.69, u + w * 0.26, y - w * 0.92, p.stone, 1.12)
        if (j % 2 === 0) blades(f, r, u, y, w, c, 1)
    }
    for (let k = 0; k < 22; k++) tuft(f, r, x + r.int(-93, 92), r.int(203, 233), r.int(4, 19), c)
}

export function bridge(a: Artwork, x: number, y: number, w: number, h: number) {
    const { front: g, p, rng: r } = a
    const red = mix(p.ink, 0xc84023, 0.41 + 0.54 * p.light)
    const rim = mix(red, p.sun, 0.28 + p.light * 0.19)
    const shade = mix(p.ink, red, 0.36)
    const surface = (t: number) => y - h * (1 - t * t)
    const pos = (t: number, k: number): Point => [x + t * w, surface(t) + k]
    for (let j = -7; j <= 7; j++) {
        const t = j / 8,
            [u, v] = pos(t, 0)
        for (const d of [-1, 1]) {
            g.line(u + d * 1.2, v + 8, u + d * (w * 0.067), v + 1, shade, 2.13)
            g.line(u + d * 1.2, v + 8, u + d * (w * 0.067), v + 1, red, 0.74)
        }
        g.rect(u - 2.18, v + 2, 4.37, y + 8 - v, p.ink)
        g.line(u - 1.44, v + 2, u - 1.44, y + 9, shade, 0.97)
        g.rect(u - 4, y + 8, 8, 2.91, p.dark)
        g.line(u - 4, y + 8, u + 4, y + 8, p.stone, 0.72)
        for (let k = 0; k < 7; k++)
            g.line(
                u - 4 + r.unit() * 3,
                y + 13 + k * 2,
                u + 4 + r.unit() * 3,
                y + 13 + k * 2,
                mix(p.dark, p.air, r.unit() * 0.52),
                0.68
            )
    }
    for (let i = -140; i < 140; i++) {
        const t = i / 140,
            n = t + 1 / 140
        for (const [k, color, weight] of [
            [3, p.ink, 4.62],
            [1, shade, 3.53],
            [-1, red, 2.11],
            [-1, rim, 0.54]
        ]) {
            g.line(...pos(t, k), ...pos(n, k), color, weight)
        }
        const edge = y + 11 + (y - surface(t)) * 0.63
        if (r.unit() > 0.42)
            g.line(x + t * w, edge, x + t * w + 2, edge + r.unit() - 0.5, mix(red, p.shade, 0.49), 1.22)
    }
    for (let k = -36; k <= 36; k++) {
        const t = k / 36
        const [u, v] = pos(t, 0)
        const post = k % 3 === 0,
            width = post ? 2.67 : 1.29
        const length = post ? 19 : 12
        g.rect(u - width * 0.5, v - length, width, length, shade)
        g.line(u, v - length, u, v - 1, red, width * 0.49)
        if (post) {
            g.rect(u - 1.66, v - 20, 3.41, 4.86, p.ink)
            g.oval(u, v - 20.39, 1.77, 1.34, p.stone)
            g.oval(u - 0.22, v - 20.93, 0.72, 0.64, p.gold)
            g.line(u - 1.31, v - 15.6, u + 1.31, v - 15.6, rim, 0.51)
        }
    }
    for (let i = -110; i < 110; i++) {
        const t = i / 110,
            n = (i + 1) / 110
        for (const [k, width] of [
            [-5, 1.6],
            [-13, 2.98]
        ]) {
            g.line(...pos(t, k + 0.61), ...pos(n, k + 0.61), shade, width + 0.51)
            g.line(...pos(t, k), ...pos(n, k), red, width)
            g.line(...pos(t, k), ...pos(n, k), rim, 0.57)
        }
    }
}

export function royal(a: Artwork, x: number, y: number) {
    const { p, back: g, rng: r } = a
    const red = mix(p.dark, 0xbd481f, 0.37 + 0.49 * p.light),
        light = mix(red, p.hot, 0.61)
    const jade = mix(p.dark, 0x158771, 0.39 + 0.51 * p.light)
    const stone = mix(p.stone, p.glass, 0.46),
        slate = mix(p.ink, 0x3e4a5e, 0.37)
    const top = y - 73,
        base = y - 36
    for (let i = 0; i < 43; i++) pine(a, g, r.int(27, 478), y, r.int(19, 68), mix(p.shade, jade, 0.32))
    ashlar(g, x - 137, y - 6, 274, 10, p.stone, p.dark, stone, 5)
    for (let row = 1; row >= 0; row--) {
        for (let i = -4; i <= 4; i++) {
            const u = x + i * (26 - row * 3)
            const tone = row === 1 ? mix(stone, p.ink, 0.58) : stone
            const side = mix(tone, p.ink, 0.51)
            const h = y - 7 - base
            g.rect(u - 4, base, 8, h, side)
            g.rect(u - 3, base, 5.11, h, tone)
            g.line(u - 2.61, base + 2, u - 2.61, y - 9, mix(tone, p.lit, row ? 0.12 : 0.46), 0.74)
            g.rect(u - 5.4, y - 10, 10.83, 4.5, side)
            g.rect(u - 5.4, y - 10, 9.41, 1.22, tone)
            g.rect(u - 5.52, base, 11.04, 4.12, tone)
        }
        g.rect(x - 111, base - 5, 222, 9, row ? slate : p.ink)
    }
    g.rect(x - 109, top, 218, 36, p.ink)
    for (let i = -4; i < 4; i++) {
        const u = x + i * 26
        const paper = p.night ? mix(0xff732f, p.sun, 0.39) : mix(p.glass, p.lit, 0.5)
        g.fade(u + 2, top + 9, 22, 21, mix(paper, p.dark, 0.59), paper, 13)
        for (let j = 1; j <= 7; j++) {
            g.line(u + j * 3, top + 9, u + j * 3, top + 30, p.dark, j === 4 ? 1.68 : 0.59)
            if (j % 2) g.line(u + 2, top + 10 + j * 2.4, u + 23, top + 10 + j * 2.4, red, 0.67)
        }
        if (p.night) g.glow(u + 11, top + 24, 11, p.gold, 0.35)
    }
    for (let i = -4; i <= 4; i++) {
        const u = x + i * 26
        timber(a, g, u - 2, top, 5, 34, red)
        g.line(u - 1.41, top + 5, u - 1.41, base - 5, light, 0.53)
        for (let j = 0; j < 3; j++) {
            const w = 9 - 2 * j
            g.rect(u - w, top + j * 2.61, w * 2, 2.62, j % 2 ? red : jade)
            g.line(u - w, top + j * 2.61, u + w, top + j * 2.61, p.gold, 0.49)
            g.oval(u, top + j * 2.61 + 1.31, 0.71, 0.76, light)
        }
    }
    for (let i = -17; i <= 17; i++) {
        g.rect(x + i * 6.39, base - 9, 2, 6, red)
        g.line(x + i * 6.39, base - 8, x + i * 6.39, base - 4, light, 0.41)
        if (i % 4 === 0) g.oval(x + i * 6.39, base - 11, 1.44, 1.39, p.gold)
    }
    for (const v of [base - 10, base - 4]) {
        g.rect(x - 113, v, 226, 2.44, red)
        g.line(x - 113, v, x + 113, v, light, 0.82)
    }
    g.rect(x - 111, base, 222, 1.81, jade)
    g.rect(x - 115, top - 5, 230, 5, jade)
    const axis = (t: number, k: number): Point => [x + t * (74 + 60 * k), top - 35 - 5 * t * t + k * (33 - 11 * t ** 4)]
    for (let j = -29; j < 29; j++) {
        const t = j / 29,
            q = (j + 1) / 29
        g.poly([axis(t, 0), axis(q, 0), axis(q, 1), axis(t, 1)], slate)
        g.line(...axis(t, 0), ...axis(t, 1), p.ink, 1.98)
        g.line(...axis(t, 0), ...axis(t, 1), mix(slate, p.lit, 0.41), 0.84)
        for (let k = 0.18; k < 1; k += 0.16) g.line(...axis(t, k), ...axis(q, k), mix(slate, p.stone, 0.51), 0.42)
        const [u, v] = axis(t, 1)
        g.line(u, v, u + 1, v + 5, p.dark, 2.8)
        g.oval(u, v, 1.87, 1.41, p.stone)
        g.oval(u, v, 0.91, 0.85, p.ink)
        g.rect(u - 0.5, v + 3, 2.41, 2.63, jade)
        g.oval(u + 0.24, v + 4, 0.71, 0.61, p.gold)
        g.line(...axis(t, 0), ...axis(q, 0), p.ink, 2.73)
        g.line(...axis(t, 0), ...axis(q, 0), p.stone, 0.73)
    }
    for (const d of [-1, 1]) {
        const [u, v] = axis(d, 1),
            [xx, yy] = axis(d, 0)
        g.line(u, v, xx, yy, p.ink, 3)
        g.line(u, v, xx, yy, p.stone, 0.81)
        g.path(
            [
                [xx - 4 * d, yy],
                [xx + 4 * d, yy - 2],
                [xx + 8 * d, yy - 9]
            ],
            p.ink,
            3.14
        )
        for (let i = 0; i < 6; i++) {
            const t = (i + 1) / 7
            g.oval(u + (xx - u) * t, v + (yy - v) * t - 1.33, 1.45, 1.91, p.dark)
        }
    }
    metal(a, g, x - 10, top + 2, 20, 9, p.ink)
    for (let i = -1; i <= 1; i++) {
        const u = x + i * 5
        g.path(
            [
                [u - 1, top + 3],
                [u + 1, top + 4],
                [u - 1, top + 6],
                [u + 1, top + 7]
            ],
            p.gold,
            0.74
        )
    }
}

export function lane(a: Artwork) {
    const { p, back: g, rng: r } = a
    const stone = mix(p.shade, p.gold, 0.34)
    const plaster = mix(stone, p.sun, 0.56)
    const tile = mix(p.shade, p.ink, 0.51)
    const eye = 131,
        center = 229
    g.fade(0, 151, 512, H - 151, plaster, stone)
    const point = (z: number, d: number, k = 0): Point => [center + d * 88 * z, eye + z * (99 - k)]
    for (let j = 0; j < 19; j++) {
        const t = j / 19,
            z = (j + 1) / 19,
            q = 0.19 + 1.41 * t * t,
            n = 0.19 + 1.41 * z * z
        const color = mix(stone, p.lit, 0.32)
        for (let i = -3; i <= 2; i++) {
            const d = i * 0.32 + (j % 2 ? 0.08 : 0)
            g.poly(
                [point(q, d), point(q, d + 0.32), point(n, d + 0.32), point(n, d)],
                mix(color, p.dark, 0.23 * r.unit())
            )
            g.line(...point(q, d), ...point(n, d), stone, max(0.31, q * 0.89))
            g.line(...point(n, d), ...point(n, d + 0.32), p.shade, max(0.42, q * 0.53))
        }
    }
    for (const d of [-1, 1]) {
        const top = d > 0 ? 134 : 112
        for (let j = 0; j < 33; j++) {
            const t = 0.19 + 2.71 * (j / 28) ** 2,
                n = 0.19 + 2.71 * ((j + 1) / 28) ** 2
            const wall = (v: number, k: number) => point(v, d, k)
            g.poly([wall(t, 0), wall(n, 0), wall(n, top), wall(t, top)], mix(plaster, p.shade, 0.22 + 0.24 * r.unit()))
            g.poly([wall(t, 0), wall(n, 0), wall(n, 29), wall(t, 29)], tile)
            for (let k = 0; k < 4; k++) {
                const v = k * 7
                g.line(
                    ...wall(t, v + 3),
                    ...wall(n, v + 3),
                    mix(tile, p.stone, 0.37 + r.unit() * 0.39),
                    max(0.43, t * 3.31)
                )
                g.line(...wall(t, v), ...wall(n, v), p.ink, max(0.39, t * 0.47))
            }
            const wood = mix(p.ink, 0x573627, 0.31 + 0.59 * p.light)
            for (let k = 0; k < 13; k++) {
                const z = t + (n - t) * r.unit()
                const tone = mix(plaster, p.shade, 0.32 + 0.28 * r.unit())
                const h = r.int(31, top - 18)
                g.line(...wall(z, h), ...wall(z, h + t * 5 * r.unit()), tone, 0.36)
            }
            for (let k = 0; k < 5; k++) {
                const z = (j % 2 === 0 ? 0.4 : 0.71) * (n - t) + t,
                    q = k * 5.61
                g.line(...wall(z, q), ...wall(z, q + 4.29), tile, max(0.32, t * 0.81))
            }
            g.line(...wall(t, 24), ...wall(t, top), wood, t * 3.41)
            g.line(...wall(t + 0.024, 24), ...wall(t + 0.024, top), mix(wood, p.lit, 0.2), t * 0.6)
            if (j % 4 === 1 && t > 0.27) {
                for (let i = 0; i < 5; i++) {
                    const z = t + (n - t) * (0.19 + 0.14 * i)
                    const dark = mix(wood, p.ink, 0.27)
                    g.line(...wall(z, 53), ...wall(z, 78), dark, max(0.41, t * 1.81))
                }
                for (const h of [52, 65, 79]) g.line(...wall(t, h), ...wall(n, h), wood, t * 1.83)
            }
            if (j % 5 === 0) g.line(...wall(t, 29), ...wall(t, top - 11), mix(wood, stone, 0.53), 0.81 * t)
            for (const k of [29, top - 7, top]) {
                g.line(...wall(t, k), ...wall(n, k), wood, t * 4.61)
                g.line(...wall(t, k), ...wall(n, k), p.stone, t * 0.81)
            }
            const over = (v: number): Point => point(v, d * 0.84, top + 6)
            g.poly([wall(t, top), wall(n, top), over(n), over(t)], p.dark)
            g.poly([over(t), over(n), point(n, d * 1.61, top + 54), point(t, d * 1.61, top + 54)], tile)
            for (let j = 0; j < 4; j++) {
                const z = t + ((n - t) * j) / 4
                const [u, v] = over(z)
                g.line(u, v, ...point(z, d * 1.61, top + 54), p.ink, z * 2.11)
                g.line(u, v, ...point(z, d * 1.61, top + 54), p.stone, z * 0.57)
                g.oval(u, v, 1.97 * z, 1.61 * z, p.ink)
                g.oval(u, v, 1.34 * z, 1.3 * z, p.stone)
            }
        }
        for (const z of [0.46, 0.88, 1.41]) {
            const [u, v] = point(z, d * 0.85, top + 2)
            g.line(u, v, u, v + 26 * z, p.ink, max(0.61, z))
            g.oval(u, v + 37 * z, z * 9, z * 14, 0xa43122)
            g.oval(u, v + 37 * z, z * 7, z * 13, mix(p.hot, 0xd92a21, 0.64))
            for (let j = 0; j < 11; j++)
                g.line(u - 6 * z, v + (27 + 2 * j) * z, u + 6 * z, v + (27 + j * 2) * z, 0x993124, 0.68 * z)
            g.rect(u - 5 * z, v + 22 * z, z * 10, z * 3, p.ink)
            g.rect(u - 5 * z, v + 49 * z, z * 10, z * 3, p.ink)
            if (p.night) g.glow(u, v + 33 * z, 27 * z, p.gold, 0.51)
        }
    }
    for (let j = 0; j < 178; j++) {
        const x = r.int(99, 357),
            v = r.int(172, H)
        g.line(x, v, x + r.int(1, 3), v - 0.58, mix(p.dark, p.gold, r.unit() * 0.72), 0.66)
    }
}
export function maple(a: Artwork) {
    const { p, front: f, rng: r } = a,
        c = leaves(a, 0xe34718)
    bridge(a, 241, 181, 191, 19)
    const island = leaves(a, 0x5e8134)
    f.oval(369, 233, 89, 15, p.ink)
    for (let i = 0; i < 17; i++) {
        const x = 294 + i * 9,
            v = 229 + r.unit() * 12,
            w = r.int(9, 19)
        f.poly(
            [
                [x - w, v],
                [x - w * 0.51, v - w * 0.63],
                [x + w * 0.21, v - w * 0.72],
                [x + w, v],
                [x, v + w * 0.17]
            ],
            p.shade
        )
        f.line(x - 0.54 * w, v - w * 0.62, x + 0.21 * w, v - 0.69 * w, p.stone, 0.92)
        f.oval(x, v - w * 0.42, w * 0.65, w * 0.24, island[1])
        tuft(f, r, x, v - w * 0.69, w * 0.61, island)
    }
    lantern(a, f, 325, 219, 67)
    const branch: Point[] = [
        [426, 1],
        [373, 14],
        [339, 14],
        [298, 30],
        [260, 36],
        [221, 54],
        [177, 78]
    ]
    for (let i = 1; i < branch.length; i++) {
        const [x, v] = branch[i],
            w = 15 - i * 2.33
        f.oval(x + w * 0.5, v + w * 0.5, w * 0.51, w * 0.49, p.ink)
        f.line(...branch[i - 1], x, v, p.ink, w)
        f.line(...branch[i - 1], x, v, mix(p.shade, c[2], 0.43), w * 0.22)
        for (const d of [-1, 1]) {
            const end = x - 13 - r.unit() * 23,
                level = v + d * (16 + r.unit() * 24)
            f.line(x, v, end, level, p.dark, max(0.51, w * 0.27))
            f.line(end, level, end - 26, level + 3, p.dark, 1.18)
            for (let j = 0; j < 31; j++) {
                const u = end + r.int(-34, 13),
                    z = level + r.int(-12, 10)
                const size = r.int(3, 8)
                const tone = mix(c[1], r.one([0xf35014, 0xee2228, 0xffad2e]), 0.33 + 0.57 * p.light)
                const rot = r.unit() * 2.71 - 1.31
                const point = (phi: number, k: number): Point => [
                    u + sin(phi + rot) * size * k,
                    z + cos(phi + rot) * size * k
                ]
                for (let k = -2; k <= 2; k++) {
                    const len = 1 - 0.14 * abs(k),
                        t = k * 0.69
                    f.poly(
                        [
                            [u, z],
                            point(t - 0.49, 0.42),
                            point(t - 0.22, 0.51),
                            point(t, len),
                            point(t + 0.27, 0.47),
                            point(t + 0.43, 0.37)
                        ],
                        tone
                    )
                }
                f.line(u, z, ...point(0, 0.74), mix(tone, p.gold, 0.54), 0.47)
                for (let k = 0; k < 6; k++) {
                    const dx = r.int(-size, size),
                        dy = r.int(-size, size)
                    const t = mix(tone, k % 3 ? p.gold : p.ink, r.unit() * 0.53)
                    f.line(u + dx, z + dy, u + dx + 1.21, z + dy - 0.41, t, 0.64)
                }
            }
        }
    }
    f.animate('leaf', 266, 0, 31, c[2], 404)
}

export function approach(a: Artwork, x: number, y: number, s: number) {
    const { p, rng: r, back: g, front: f, horizon } = a
    const stone = mix(p.shade, p.glass, 0.49)
    const vermilion = mix(0xd64324, p.ink, p.night ? 0.52 : 0.13)
    const seam = mix(vermilion, p.ink, 0.62),
        rim = mix(vermilion, p.hot, 0.56)
    const far = horizon + 2
    const steps = 13
    for (let j = 0; j < steps; j++) {
        const v = far + (H - far) * (j / steps) ** 2.04
        const z = far + (H - far) * ((j + 1) / steps) ** 2.04
        const w = 21 + (v - far) * 0.87,
            k = 21 + (z - far) * 0.87
        const color = mix(stone, p.dark, 0.09 + (0.37 * j) / steps)
        g.poly(
            [
                [x - w, v],
                [x + w, v],
                [x + k, z],
                [x - k, z]
            ],
            color
        )
        for (let i = -2; i <= 2; i++) {
            const n = i * 0.41 + (j % 2 ? 0.17 : 0)
            g.line(x + w * n, v, x + k * n, z, p.shade, 0.39 + j * 0.031)
        }
        for (let i = 0; i < k * 0.48; i++) {
            const u = x + (r.unit() - 0.5) * w * 1.92
            const q = v + r.unit() * (z - v)
            g.line(u, q, u + r.unit() * j * 0.48, q - 0.34, mix(color, p.ink, 0.24 * r.unit()), 0.41 + 0.17 * r.unit())
        }
        g.line(x - k, z - 1, x + k, z - 1, p.ink, 0.44 + 0.147 * j)
        g.line(x - k, z - 1.47 - j * 0.12, x + k, z - 1.47 - j * 0.12, mix(stone, p.sun, 0.41), 0.36 + 0.053 * j)
        for (const d of [-1, 1]) g.line(x + d * w, v, x + d * k, z, p.stone, 1.42 + j * 0.31)
    }
    for (const d of [-1, 1]) {
        for (let j = 0; j < 5; j++) {
            const t = (j + 1) / 5
            const u = x + d * (22 + 51 * t * t),
                v = far + 5 + 64 * t * t
            lantern(a, g, u, v, 10 + 43 * t * t)
        }
        pine(a, g, x + 119 * d, 187, 124)
        pine(a, g, x + 159 * d, 187, 167)
        const u = x + d * 48 * s
        g.oval(u - 1, y + 1, 17, 2.4, mix(p.ink, p.stone, 0.29))
        g.rect(u - 9 * s, y - 5 * s, 18 * s, 6 * s, p.ink)
        g.rect(u - 9 * s, y - 4.3 * s, 18 * s, 3.1 * s, p.stone)
        g.line(u - 9 * s, y - 5 * s, u + 9 * s, y - 5 * s, p.glass, 0.91)
        timber(a, g, u - 5 * s, y - 106 * s, 10 * s, 101 * s, vermilion)
        g.rect(u + 2 * s, y - 105 * s, 3.24 * s, 101 * s, seam)
        g.line(u - 3.73 * s, y - 102 * s, u - 3.73 * s, y - 16 * s, rim, 0.81)
        g.line(u - 4.8 * s, y - 101 * s, u - 4.8 * s, y - 16 * s, seam, 0.97)
        metal(a, g, u - 5.71 * s, y - 17 * s, 11.42 * s, 12 * s, p.ink)
        for (const z of [6, 16, 86, 91, 99]) {
            const v = y - z * s
            g.rect(u - 6.34 * s, v - 1.51 * s, 12.67 * s, 2.52 * s, p.ink)
            g.line(u - 6.34 * s, v - 1.51 * s, u + 6.34 * s, v - 1.51 * s, z < 17 ? p.stone : p.gold, 0.58)
            for (const t of [-1, 1]) rivet(g, u + t * 3.24 * s, v - 0.61, p.lit, p.dark)
        }
        g.rect(u - 7.21 * s, y - 104 * s, 14.42 * s, 4.74 * s, seam)
        g.line(u - 7 * s, y - 100 * s, u + 6 * s, y - 100 * s, rim, 0.86)
        g.rect(u - 8.34 * s, y - 109 * s, 16.68 * s, 4.91 * s, p.ink)
    }
    timber(a, g, x - 66 * s, y - 87 * s, 132 * s, 7 * s, vermilion)
    g.line(x - 66 * s, y - 80 * s, x + 66 * s, y - 80 * s, p.ink, 2.18)
    for (let k = -83; k <= 83; k++) {
        const bend = 12 * (k / 83) ** 4
        const u = x + k * s,
            v = y - (114 + bend) * s
        g.rect(u, v, s + 0.54, 14 * s, p.ink)
        g.rect(u, v + s, s + 0.54, s, p.stone)
        g.rect(u, v + 2 * s, s + 0.54, 4 * s, p.dark)
        g.rect(u, v + 7 * s, s + 0.54, 6 * s, vermilion)
        g.rect(u, v + 7 * s, s + 0.54, s, rim)
        g.rect(u, v + 12 * s, s + 0.54, s, seam)
        if ((k + 84) % 5 === 1) g.line(u, v + 3 * s, u - 1, v + 6 * s, p.shade, 0.62)
    }
    metal(a, g, x - 10 * s, y - 105 * s, 20 * s, 28 * s, p.ink)
    g.rect(x - 7 * s, y - 103 * s, 14 * s, 23 * s, mix(p.ink, p.gold, 0.42))
    g.rect(x - 6 * s, y - 102 * s, 12 * s, 21 * s, p.ink)
    for (let j = 0; j < 9; j++) {
        const phi = (j * PI * 2) / 9
        const v = y - 92 * s
        g.line(x + sin(phi) * s, v + cos(phi) * s, x + sin(phi) * 4.91 * s, v + cos(phi) * 4.91 * s, p.gold, 1.37 * s)
    }
    g.oval(x, y - 92 * s, 1.54 * s, 1.54 * s, rim)
    const rope = (t: number): Point => [x + t * 47 * s, y - (66 + 11 * t * t) * s]
    for (let i = -48; i < 48; i++) {
        const t = i / 48,
            z = t + 1 / 48
        const [u, v] = rope(t),
            [xx, vv] = rope(z)
        g.line(u, v, xx, vv, p.ink, 2.82 * s)
        g.line(u, v, xx, vv, mix(stone, p.gold, 0.74), 1.93 * s)
        g.line(u, v, xx, vv + 1.91 * s, mix(p.gold, p.dark, 0.67), 0.53 * s)
    }
    for (let j = -2; j <= 2; j++) {
        const [u, v] = rope(j * 0.36)
        for (let i = 0; i < 4; i++) {
            const x1 = u + (i % 2 ? 1.5 : 0) * s,
                y1 = v + s * (i * 2.71 + 1.31)
            g.poly(
                [
                    [x1, y1],
                    [x1 + 3.21 * s, y1 - 1],
                    [x1 + 2 * s, y1 + 3.73 * s],
                    [x1 - 1.32 * s, y1 + 4.28 * s]
                ],
                i % 2 ? p.sun : p.glass
            )
        }
    }
    for (const d of [-1, 1]) {
        lantern(a, f, x + 72 * d, 238, 61)
        const c = leaves(a, 0x4f793c)
        for (let i = 0; i < 13; i++) {
            const u = x + d * (64 + r.unit() * 36)
            tuft(f, r, u, 244 + r.unit() * 7, r.int(5, 11), c)
        }
    }
}
