import { Artwork, W, H, type Layer, type Point, mix, cos, sin, PI } from './paints'
import { metal, plaster, timber } from './surface'
import { water } from './horizon'
import { leaves, tuft } from './grove'
import { yacht } from './maritime'
import { type } from './architecture'

function observation(a: Artwork, x: number, y: number) {
    const { p, back: g, rng: r } = a
    const wall = mix(p.fog, p.stone, 0.34),
        lamp = p.night ? 0x67dbed : p.lit
    const hill = mix(p.shade, 0x28504a, 0.33)
    // An observation tower rises from a wooded saddle behind the bridge.
    for (let j = -92; j < 101; j++) {
        const z = y - 30 * Math.exp(-((j / 47) ** 2)) + sin(j * 0.15) * 1.5
        const tone = mix(hill, p.stone, r.unit() * 0.18)
        g.rect(x + j, z, 1, y - z + 1, tone)
        if (r.unit() > 0.3) g.line(x + j, z, x + j, z - r.int(1, 4), tone, 0.91)
        if (r.unit() > 0.67) g.rect(x + j, z + 6, 1.4, 0.7, p.night ? p.gold : p.glass)
    }
    const top = y - 87
    metal(a, g, x - 3, top + 7, 6, 52, wall)
    g.rect(x - 2, top + 12, 1, 44, lamp)
    g.rect(x, top + 7, 2, 51, p.shade)
    for (const i of [34, 45, 52]) {
        g.rect(x - 3, top + i, 6, 1.7, p.shade)
        g.rect(x - 4, top + i, 8, 0.79, p.stone)
    }
    g.rect(x - 1, top - 28, 2, 33, wall)
    g.rect(x - 0.39, top - 35, 0.9, 9, p.shade)
    for (let i = 0; i < 6; i++) g.rect(x - 1, top - 27 + i * 4, 2, 2, 0xd65e4c)
    for (const i of [-5, -2]) {
        g.rect(x - 5.5, top + i, 11, 1.57, p.ink)
        g.rect(x - 5.5, top + i, 11, 0.75, lamp)
    }
    g.poly(
        [
            [x - 9, top + 2],
            [x + 9, top + 2],
            [x + 7, top + 11],
            [x + 2, top + 16],
            [x - 3, top + 16],
            [x - 7, top + 11]
        ],
        p.shade
    )
    for (let j = 0; j < 3; j++) {
        g.rect(x - 8 + j * 0.32, top + 3 + j * 3, 16 - j * 0.67, 1.4, lamp)
        for (let k = 0; k < 8; k++) g.rect(x - 7 + k * 2, top + 3 + j * 3, 0.55, 1.74, p.dark)
    }
    g.rect(x - 10, top + 1, 20, 1.92, p.glass)
    g.rect(x - 9, top, 18, 1.03, p.shade)
    if (p.night) g.glow(x, top + 4, 18, 0x58b8ee, 0.54, 0.47)
    g.animate('light', x, top - 35, 1.6, 0xfd4a46)
}

function promenade(a: Artwork, g: Layer, park: boolean) {
    const { p, rng: r } = a
    // A wooden viewing deck overlooks the river from above a cycle path.
    const y = 216,
        step = 27
    g.fade(0, y, W, H - y, p.stone, p.ink)
    for (let i = 0; i < 7; i++) {
        const v = i * (3.65 + i * 0.66)
        timber(a, g, 0, y + v, W, 3.95 + i * 1.3, mix(p.shade, 0x7c5740, p.light * 0.45 + 0.05), false)
        for (let j = 0; j < 7; j++) {
            const xx = (j * 92 + 31 * i) % W
            g.rect(xx, y + v, 0.86, 3.8 + i * 1.3, p.ink)
            g.rect(xx - 2, y + v + 1, 0.55, 0.54, p.lit)
        }
    }
    // Projected shadows stay attached to their corresponding balusters.
    for (let i = 0; i < W; i += step) {
        const d = (i - a.sunX) * 0.39
        g.line(i, y, i + d, 256, p.ink, 1.8)
        g.line(i + 5.6, y, i + 5.6 + d, 256, p.dark, 0.91)
    }
    g.rect(0, 244, W, 2.5, p.dark)
    g.rect(0, 248, W, 0.91, p.ink)
    for (let j = 0; j < 3; j++) {
        g.rect(0, 188 + 10 * j, W, j === 0 ? 3 : 0.98, p.ink)
        g.rect(0, 188 + 10 * j, W, 0.39, p.stone)
    }
    metal(a, g, 0, 182, W, 5.2, mix(p.dark, p.stone, 0.57))
    g.rect(0, 181, W, 1.39, p.glass)
    for (let i = 0; i < W; i += step) {
        g.rect(i - 2.81, 214, 8, 3, p.ink)
        g.rect(i - 2, 214, 7, 0.83, p.stone)
        g.rect(i - 1, 183, 4, 32, p.ink)
        g.rect(i + 0.26, 187, 1, 26, p.stone)
        for (let j = 0; j < 3; j++) g.rect(i - 1, 188 + 10 * j, 4, 2, p.ink)
        if (!park) {
            for (let j = 1; j < 4; j++) {
                g.rect(i + 6.93 * j, 190, 0.87, 24, p.ink)
                g.rect(i + 6.93 * j - 0.52, 191, 0.57, 16, p.shade)
            }
        }
    }
    for (const x of [43, park ? 409 : 266]) {
        const night = p.night || p.wet
        const pole = mix(p.shade, p.air, 0.12)
        metal(a, g, x, 114, 4.72, 106, pole)
        metal(a, g, x - 2, 198, 8.73, 23, p.shade)
        g.rect(x - 4, 218, 13, 4, p.ink)
        g.rect(x - 4, 218, 13, 0.71, p.lit)
        g.rect(x - 7, 108, 19, 7, p.dark)
        g.rect(x - 8, 105, 21, 4, p.ink)
        g.rect(x - 6, 108, 16, 3.99, night ? p.gold : p.glass)
        g.rect(x - 7, 105, 19, 0.79, p.lit)
        g.line(x + 1, 123, x - 6, 111, p.shade, 1.63)
        g.line(x + 3, 123, x + 10, 111, p.shade, 1.63)
        if (night) {
            g.glow(x + 2, 111, 24, p.gold, 0.68)
            g.glow(x + 2, 215, 41, p.gold, 0.38, 0.29)
        }
    }
    for (let i = 0; i < 12; i++) {
        const x = i % 2 ? r.int(0, 55) : r.int(438, 512)
        tuft(g, r, x, r.int(229, 256), r.int(14, 30), leaves(a, 0x43864c))
    }
}

function cycleRack(a: Artwork, g: Layer, x: number, y: number) {
    const { p } = a
    const body = mix(0x21b7a4, p.shade, p.night ? 0.34 : 0.21)
    const rim = mix(p.glass, p.fog, 0.37)
    g.oval(x + 24, y, 44, 3.72, p.ink)
    for (let i = 0; i < 2; i++) {
        const u = x + 45 * i,
            v = y - 16
        g.ring(u, v, 16.1, p.ink, 2.42)
        g.ring(u, v, 14.35, rim, 0.73)
        for (let j = 0; j < 14; j++) {
            const t = (PI * j) / 7
            g.line(u, v, u + 14 * sin(t), v - 14 * cos(t), p.stone, 0.46)
        }
        g.oval(u, v, 1.87, 1.85, p.ink)
        g.oval(u, v, 0.91, 0.88, p.lit)
        for (let j = 0; j < 12; j++) {
            const t = (j - 5) * 0.168
            g.line(
                u + 16.7 * sin(t),
                v - 16.7 * cos(t),
                u + 16.7 * sin(t + 0.17),
                v - 16.7 * cos(t + 0.17),
                p.dark,
                1.48
            )
            g.line(u + 17.4 * sin(t), v - 17.4 * cos(t), u + 17.4 * sin(t + 0.17), v - 17.4 * cos(t + 0.17), rim, 0.62)
        }
    }
    const frame: Point[] = [
        [x, y - 16],
        [x + 13, y - 34],
        [x + 36, y - 36],
        [x + 20, y - 14],
        [x, y - 16]
    ]
    g.path(frame, p.ink, 3.88)
    g.path(frame, body, 2.54)
    g.line(x + 20, y - 14, x + 11, y - 39, p.ink, 3.18)
    g.line(x + 20, y - 14, x + 13, y - 34, body, 1.33)
    g.line(x + 45, y - 16, x + 33, y - 43, p.ink, 3.57)
    g.line(x + 45, y - 16, x + 35, y - 38, body, 1.53)
    g.line(x + 33, y - 43, x + 42, y - 51, p.ink, 1.86)
    g.line(x + 38, y - 50, x + 44, y - 51, rim, 1.12)
    g.rect(x + 29, y - 51, 11, 2.15, p.ink)
    g.rect(x + 5, y - 40, 13, 3.38, p.ink)
    g.rect(x + 5, y - 40, 11, 0.72, p.stone)
    g.rect(x - 6, y - 36, 18, 1.82, p.ink)
    g.rect(x - 7, y - 36, 2.4, 2.4, 0xfb6d57)
    g.line(x - 6, y - 36, x, y - 16, p.ink, 1.12)
    g.line(x, y - 13, x + 20, y - 10, p.dark, 0.96)
    g.ring(x + 20, y - 14, 4.7, p.ink, 1.83)
    g.ring(x + 20, y - 14, 3.79, rim, 0.64)
    g.line(x + 20, y - 14, x + 25, y - 20, p.ink, 0.99)
    g.rect(x + 23, y - 21, 5.1, 1.62, p.ink)
    g.poly(
        [
            [x + 39, y - 46],
            [x + 55, y - 46],
            [x + 53, y - 35],
            [x + 41, y - 35]
        ],
        p.shade
    )
    for (let i = 0; i < 5; i++) g.line(x + 39 + 4 * i, y - 46, x + 41 + i * 3, y - 35, p.ink, 0.81)
    for (let i = 0; i < 3; i++) g.rect(x + 39, y - 45 + i * 4, 16, 0.87, p.stone)
    g.rect(x + 39, y - 46, 16, 1.02, body)
}

function bridgeDeck(a: Artwork, g: Layer, y: number) {
    const { p } = a
    const night = p.night || p.obscure
    g.rect(0, y, W, 14, p.ink)
    g.rect(0, y + 1, W, 8, p.shade)
    g.rect(0, y + 4, W, 3, mix(p.shade, p.stone, 0.44))
    g.rect(0, y, W, 1, p.glass)
    g.rect(0, y + 10, W, 1, p.stone)
    for (let i = 0; i < W; i += 8.1) {
        g.rect(i, y + 2, 1.3, 7, p.ink)
        g.rect(i, y + 2, 0.49, 7, p.stone)
        g.line(i, y + 3, i + 7, y + 9, p.dark, 0.74)
        g.line(i, y + 8, i + 8, y + 3, p.ink, 0.63)
        g.rect(i, y - 3, 0.7, 4, p.ink)
        g.rect(i + 1, y + 6, 0.92, 1, p.stone)
    }
    for (let i = 0; i < W; i += 29) {
        g.rect(i + 2, y - 11, 0.96, 12, p.shade)
        g.line(i + 2, y - 11, i + 5, y - 13, p.ink, 0.89)
        g.rect(i + 4, y - 13, 3.2, 1.23, night ? p.gold : p.lit)
        if (night) {
            g.glow(i + 5, y - 12, 7, p.gold, 0.42)
            g.glow(i + 3, y, 11, p.gold, 0.34, 0.37)
        }
    }
    for (const h of [-2.5, -1.19]) g.rect(0, y + h, W, 0.67, p.shade)
    g.animate('car', 0, y - 2, 12, p.sun, W)
}
export function riverside(a: Artwork) {
    const { back: g, front: f, p, rng: r, horizon: y } = a
    const v = y - 19
    observation(a, 290, y)
    bridgeDeck(a, g, v)
    for (let x = 3; x < W; x += 52) {
        g.rect(x, y - 7, 12, 7, p.dark)
        g.rect(x + 4, y - 7, 7, 7, p.shade)
    }
    water(a, y, mix(0x1b5080, p.dark, 0.42), 217)
    for (let x = 3; x < W; x += 52) {
        g.rect(x, y, 12, 9, p.dark)
        g.rect(x + 4, y, 7, 8, p.shade)
        g.rect(x - 2, y + 6, 16, 5, p.ink)
        g.rect(x - 2, y + 6, 16, 1, p.stone)
        if (p.night) {
            g.glow(x + 3, y - 4, 11, p.gold, 0.51)
            g.glow(x + 7, y + 13, 8, p.gold, 0.31, 2)
        }
        for (let k = 0; k < 22; k++) {
            const u = x + 5 + r.int(-6, 6),
                h = y + r.int(11, 27)
            g.rect(u, h, r.int(1, 5), 0.56, mix(p.dark, k % 4 === 0 ? p.gold : p.glass, r.unit() * 0.63))
        }
    }
    g.animate('riverjet', 0, v + 4, 8, p.glass, W)
    promenade(a, f, true)
    cycleRack(a, f, 306, 228)
    for (const x of [105, 190, 427]) {
        const turn = x < 250 ? -1 : 1
        g.rect(x, v - 11, 1.2, 12, p.ink)
        g.poly(
            [
                [x, v - 11],
                [x + turn * 11, v - 8],
                [x, v - 5]
            ],
            0xa74849
        )
    }
    f.rect(147, 188, 26, 10, p.ink)
    f.rect(148, 189, 24, 7, p.shade)
    type(f, 'RIVER', 150, 191, p.lit, 0.64)
}

function suspend(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, main: boolean) {
    const { p } = a
    const surface = mix(0xac4235, p.shade, 0.29 + 0.26 * (1 - p.light))
    const shade = mix(surface, p.ink, 0.69)
    const edge = mix(surface, p.hot, main ? 0.52 : 0.31)
    const span = main ? w * 0.53 : w * 0.37
    const leg = (u: number, b: number) => {
        const x1 = x + u
        g.poly(
            [
                [x1 - 5, y],
                [x1 + 5, y],
                [x + b + 5, y - h + 5],
                [x + b + 3, y - h],
                [x + b - 3, y - h],
                [x + b - 5, y - h + 5]
            ],
            shade
        )
        g.line(x1 - 4, y, x + b - 3, y - h + 5, surface, 6.35)
        g.line(x1 - 5, y, x + b - 4, y - h + 5, edge, 1.37)
        g.line(x1 + 1, y, x + b + 1, y - h + 7, shade, 1.22)
        for (let i = 0; i < 12; i++) {
            const y0 = y - (i * h) / 12
            const z = x1 + ((b - u) * i) / 12
            g.rect(z - 4, y0 - 1, 8, 0.69, p.ink)
            g.rect(z - 3, y0 - 1.87, 1, 0.71, edge)
            g.rect(z + 1, y0 - 1.87, 1, 0.71, edge)
        }
        g.rect(x + b - 3, y - h + 1, 7, 3.67, p.dark)
        g.rect(x + b - 1, y - h - 4, 2.26, 6, p.ink)
        g.animate('light', x + b, y - h - 4, 1.7, 0xff5747)
    }
    leg(span, span * 0.71)
    for (const k of [0.33, 0.65, 0.9]) {
        const z = y - k * h,
            d = span * (1 - k * 0.29)
        g.rect(x - d, z, 2 * d, 6.5, shade)
        g.rect(x - d, z, 2 * d, 4.3, surface)
        g.rect(x - d, z, 2 * d, 0.87, edge)
        for (let j = x - d + 1; j < x + d - 4; j += 4) g.rect(j, z + 2, 1, 1, shade)
        if (k > 0.4)
            g.path(
                [
                    [x - d, z - 12],
                    [x, z - 1],
                    [x + d, z - 12]
                ],
                surface,
                2.56
            )
    }
    leg(-span, -span * 0.71)
}
export function redBridge(a: Artwork) {
    const { back: g, front: f, p, horizon: y } = a
    const v = y - 28
    const towers = [147, 381],
        rust = mix(0xb35634, p.shade, 0.39)
    // Two suspended planes are offset in depth; each vertical suspender
    // meets the same parabola as its cable, including the side spans.
    const wire = (offset: number) => {
        for (const [l, r, h0, h1, drop] of [
            [-115, 147, 32, 101, 42],
            [147, 381, 101, 94, 71],
            [381, 583, 94, 28, 39]
        ]) {
            const h = (x: number) => {
                const t = (x - l) / (r - l)
                return v - h0 * (1 - t) - h1 * t + 4 * drop * t * (1 - t)
            }
            for (let x = l; x < r; x += 3) {
                const u = x + offset,
                    z = h(x),
                    light = offset > 0 ? p.shade : rust
                if ((x - l) % 9 === 0 && z < v - 6) {
                    g.line(u, z, u, v - 1, offset > 0 ? p.shade : p.ink, 0.86)
                    g.line(u + 0.63, z, u + 0.63, v - 1, rust, 0.33)
                    if (p.night) {
                        g.rect(u - 0.5, z, 1.6, 1.6, p.gold)
                        g.glow(u, z, 5, p.gold, 0.37)
                    }
                }
                g.line(u, z, u + 3, h(x + 3), p.ink, 2.21)
                g.line(u, z - 0.38, u + 3, h(x + 3) - 0.38, light, 1.41)
                g.line(u, z - 0.46, u + 3, h(x + 3) - 0.46, p.hot, 0.51)
            }
        }
    }
    wire(12)
    for (const [i, x] of towers.entries()) {
        suspend(a, g, x, v + 14, 35, i ? 111 : 118, true)
        plaster(a, g, x - 24, v + 11, 48, 20, p.shade)
        g.rect(x - 24, v + 22, 48, 2, p.dark)
    }
    bridgeDeck(a, g, v)
    wire(-12)
    water(a, y, undefined, 217)
    for (const x of towers) {
        g.rect(x - 24, y, 48, 8, p.shade)
        g.rect(x + 14, y, 10, 9, p.dark)
        g.rect(x - 27, y + 6, 55, 6, p.ink)
        g.rect(x - 27, y + 6, 55, 1, p.stone)
        for (let j = 0; j < 7; j++) {
            const c = x + j * 7 - 23
            g.rect(c, y, 2.4, 6, p.dark)
            if (p.night) g.glow(c, y + 6, 14, p.gold, 0.17)
        }
        g.rect(x - 4, y, 8, 4, p.gold)
        g.rect(x - 3, y + 0.86, 6.1, 2, p.ink)
    }
    yacht(a, f, 321, 173, 35, false, 0xa64643)
    promenade(a, f, false)
}
