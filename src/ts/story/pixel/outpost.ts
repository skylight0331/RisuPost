import { Artwork, Layer, PI, sin, cos, mix, type Point } from './paints'
import { timber, metal } from './surface'
import { material } from './masonry'
import { type } from './architecture'
import { arc, turned } from './lathe'
import { blades, leaves } from './grove'

function wagonWheel(a: Artwork, g: Layer, x: number, y: number, s: number) {
    const { p } = a,
        m = material(a)
    const hue = mix(0x8f3925, m.body, 0.4),
        rim = mix(hue, m.lit, 0.47)
    g.oval(x, y + 17 * s, 17 * s, 2 * s, m.dark)
    for (let j = 0; j < 14; j++) {
        const q = (j * PI) / 7
        const u = x + 14 * s * cos(q),
            v = y + 15 * s * sin(q)
        g.line(x, y, u, v, p.ink, 1.9 * s)
        g.line(x, y - 1, u, v - 1, rim, 0.87 * s)
    }
    for (const [dy, r, c, w] of [
        [1, 16, p.ink, 3.6],
        [0, 16, rim, 2.41],
        [0, 15, hue, 1.44],
        [0, 18, p.ink, 0.84]
    ]) {
        arc(g, x, y + dy * s, 0.91 * r * s, r * s, c, 0, PI * 2, w * s)
    }
    g.oval(x, y, 4.37 * s, 4.6 * s, p.ink)
    g.oval(x + s, y - s, 4 * s, 4 * s, hue)
    g.oval(x + s, y - s, 2 * s, 2 * s, m.lit)
}
export function wagon(a: Artwork, x: number, y: number, s: number) {
    const { p, front: g } = a,
        m = material(a)
    const wood = mix(m.body, 0x8b4532, 0.58),
        rust = mix(m.dark, 0x572c25, 0.51)
    const flax = mix(m.lit, p.glass, 0.41)
    g.oval(x, y - 3 * s, 63 * s, 6 * s, m.dark)
    const pt = (u: number, v: number): Point => [x + u * s, y + v * s]
    const bar = (l: number, t: number, r: number, b: number, c: number, w = 2) =>
        g.line(...pt(l, t), ...pt(r, b), c, w * s)
    wagonWheel(a, g, ...pt(-30, -25), 0.81 * s)
    wagonWheel(a, g, ...pt(21, -21), 0.73 * s)
    for (let i = 0; i < 4; i++) {
        const u = -47 + i * 27
        bar(u, -32, u + 7, -15, rust, 4)
    }
    for (const z of [-3, 3]) {
        bar(17, -21 + z, 79, -13 + z, rust, 3.43)
        bar(17, -22 + z, 79, -14 + z, m.body, 0.86)
    }
    for (let j = 0; j < 4; j++) {
        const v = -41 + 5 * j
        timber(a, g, ...pt(-50, v), 83 * s, 5 * s, j === 2 ? wood : mix(wood, rust, 0.31))
        g.poly([pt(33, v), pt(45, v - 5), pt(45, v), pt(33, v + 5)], j % 2 ? m.seam : rust)
    }
    for (let i = 0; i < 6; i++) {
        const u = -48 + i * 15
        bar(u, -42, u + 1, -21, rust, 2.84)
        for (let j = 0; j < 3; j++) g.oval(...pt(u + 0.61, -39 + 7 * j), 0.66 * s, 0.73 * s, m.lit)
    }
    for (let k = 0; k < 4; k++) {
        const u = -49 + k * 21
        for (let j = 0; j < 21; j++) {
            const bend = Math.sin((j * PI) / 20)
            const h = -77 + 2.84 * bend
            const c = mix(flax, wood, 0.13 * bend + 0.056 * sin(j * 0.68 + k))
            g.fade(...pt(u + j, h), s + 0.07, s * (-41 - h), c, mix(c, m.dark, 0.47), 13)
            if (j < 4 || j > 17)
                bar(u + j, h + 2, u + j + (j < 5 ? 2 : -2), h + 13 - (j % 3) * 1.74, mix(c, wood, 0.22), 0.51)
            bar(u + j, h, u + j + 0.89, h + 0.2, m.lit, 1.16)
        }
        bar(u, -77, u - 1, -41, rust, 2.1)
        bar(u - 1, -76, u - 2, -42, m.lit, 0.91)
        bar(u, -41, u + 18, -44, wood, 1.2)
        for (let j = 1; j < 6; j++) bar(u + j * 3, -42.2 - j * 0.41, u + j * 3 + 0.5, -41.8 - j * 0.41, rust, 0.74)
    }
    g.oval(...pt(35, -58), 13.56 * s, 19.13 * s, flax)
    g.oval(...pt(37, -58), 11 * s, 16 * s, wood)
    g.oval(...pt(38, -57), 9.69 * s, 15 * s, m.dark)
    for (let j = 0; j < 6; j++) {
        const q = 1.73 + j * 0.58
        g.oval(...pt(37 + 10 * cos(q), -58 + 17 * sin(q)), 0.88 * s, 0.92 * s, flax)
    }
    bar(24, -42, 43, -46, m.lit, 2.13)
    wagonWheel(a, g, ...pt(-30, -18), s)
    wagonWheel(a, g, ...pt(24, -14), 0.82 * s)
}

export function waterTower(a: Artwork, x: number, y: number) {
    const { back: g, rng: r, p } = a,
        m = material(a)
    const c = mix(m.body, 0xad5733, 0.48),
        rim = mix(c, p.sun, 0.54)
    for (let j = 0; j < 4; j++) {
        const h = y - 58 + 15 * j
        const k = j * 1.28
        for (const d of [-1, 1]) {
            g.line(x + (11 + k) * d, h, x - (11 + k) * d, h + 13, m.dark, 2.31)
            g.line(x + (11 + k) * d, h, x + (12 + k) * d, h + 15, m.seam, 3)
            g.line(x + (11 + k) * d - 1, h, x + (12 + k) * d - 1, h + 15, c, 0.84)
        }
        g.rect(x - 11 - k, h, 24 + 2 * k, 3, m.dark)
        g.rect(x - 11 - k, h, 24 + 2 * k, 1, c)
    }
    timber(a, g, x - 20, y - 62, 40, 5, m.seam)
    turned(
        g,
        x,
        y - 93,
        [
            [0, 18],
            [3, 18],
            [28, 18],
            [32, 17]
        ],
        c,
        m.dark,
        rim,
        0.12,
        0.51
    )
    for (let i = -16; i < 17; i += 2) g.rect(x + i, y - 91, 0.46, 29, mix(c, m.dark, 0.42 + r.unit() * 0.49))
    for (const v of [91, 86, 70, 64]) arc(g, x, y - v, 18, 2, m.dark, 0, PI, 1.32)
    g.poly(
        [
            [x - 22, y - 93],
            [x, y - 106],
            [x + 22, y - 93]
        ],
        m.roof
    )
    g.poly(
        [
            [x, y - 106],
            [x + 22, y - 93],
            [x + 4, y - 93]
        ],
        m.seam
    )
    for (let k = -2; k <= 2; k++) g.line(x, y - 106, x + k * 9, y - 94, m.dark, 0.59)
    g.span(x - 23, y - 94, 46, rim)
    type(g, 'WEST', x - 12, y - 81, p.sun, 0.99)
    g.line(x + 16, y - 87, x + 16, y - 11, m.dark, 1.34)
    g.line(x + 22, y - 87, x + 22, y - 7, m.dark, 1.34)
    for (let k = 0; k < 15; k++) g.line(x + 16, y - 85 + k * 5, x + 22, y - 85 + k * 5, m.lit, 0.67)
    for (let i = 0; i < 14; i++) blades(g, r, r.int(211, 300), y + 4, r.int(7, 15), leaves(a, 0xc69534), 0.35)
}
export function railStop(a: Artwork) {
    const { front: g, rng: r, p } = a,
        m = material(a)
    for (let k = 0; k < 3; k++) {
        const x = 148 + 45 * k,
            y = 214 - k * 8
        timber(a, g, x, y - 31, 5, 32, m.seam)
        for (let j = 0; j < 2; j++) {
            g.line(x, y - 27 + 9 * j, x - 45, y - 19 + 9 * j, m.dark, 3.66)
            g.line(x, y - 27 + 9 * j, x - 45, y - 19 + 9 * j, m.body, 1)
        }
        g.span(x - 1, y - 31, 7, m.lit)
    }
    for (let k = 0; k < 15; k++) {
        const x = r.int(30, 503)
        blades(g, r, x, r.int(211, 226), r.int(8, 21), leaves(a, 0xc69846), -0.3)
    }
    for (const u of [57, 153, 399, 437]) {
        const c = mix(m.body, 0xab5e2b, 0.34)
        g.oval(u, 232, 17, 3.5, m.dark)
        turned(
            g,
            u,
            204,
            [
                [0, 12],
                [6, 14],
                [15, 15],
                [23, 14],
                [28, 12]
            ],
            c,
            m.dark,
            m.lit,
            0.24,
            0.52
        )
        for (let j = -5; j <= 5; j++)
            g.path(
                [
                    [u + 2.28 * j, 206],
                    [u + 2.88 * j, 218],
                    [u + 2.38 * j, 232]
                ],
                m.dark,
                0.63
            )
        for (const j of [4, 7, 22, 25]) arc(g, u, 204 + j, 14, 3.2, p.ink, 0, PI, 1.21)
        g.oval(u, 204, 12, 2.84, c)
        g.oval(u, 204, 10.67, 2.03, m.dark)
    }
    wagon(a, 311, 219, 1.06)
    for (let j = 0; j < 7; j++) timber(a, g, 0, 228 + j * 4, 512, 4, m.seam)
    for (let j = 0; j < 5; j++) {
        const x = 205 + j * 73
        g.line(x, 228, x + (x - 248) * 0.21, 256, m.dark, 1.81)
        for (let k = 0; k < 6; k++) g.oval(x + 3 + (x - 248) * k * 0.027, 230 + k * 4, 0.6, 0.49, m.lit)
    }
}

export function timberWatch(a: Artwork, u: number, v: number) {
    const { back: g, p, rng: r } = a,
        m = material(a)
    const wood = mix(0x79452d, p.ink, 0.28),
        edge = mix(0xd4965e, p.dark, 0.38)
    g.oval(u + 31, v + 1, 41, 5, p.ink)
    for (const z of [0, 1, 2]) {
        const y = v - z * 26
        for (const d of [-1, 1]) {
            const l = d < 0 ? u + 2 : u + 49
            g.line(l, y, l - d * 47, y - 25, m.dark, 5.34)
            g.line(l, y - 1, l - d * 47, y - 26, wood, 3.34)
            g.line(l, y - 2, l - d * 47, y - 27, edge, 0.89)
        }
        timber(a, g, u - 1, y - 26, 53, 4, wood)
        g.oval(u + 25, y - 15, 2.73, 2.76, m.dark)
        g.oval(u + 25, y - 15, 1.33, 1.37, m.lit)
    }
    for (const x of [u, u + 47]) {
        timber(a, g, x, v - 81, 6, 81, wood)
        for (let j = 0; j < 4; j++) {
            metal(a, g, x - 0.46, v - 9 - j * 22, 7, 4, m.dark)
            g.dot(x + 2, v - 7 - j * 22, m.lit)
        }
        g.rect(x - 2, v - 4, 10, 6, m.seam)
        for (let j = 0; j < 10; j++) blades(g, r, x + r.int(-3, 6), v + 1, r.int(5, 11), leaves(a), 0.63)
    }
    timber(a, g, u - 12, v - 75, 76, 6, wood)
    for (let j = 0; j < 10; j++) timber(a, g, u - 11 + j * 8, v - 87, 2.33, 15, wood)
    timber(a, g, u - 14, v - 88, 80, 3, wood)
    for (const d of [1, 14]) {
        g.line(u + d, v - 72, u + d - 15, v + 16, m.dark, 3.45)
        g.line(u + d - 0.72, v - 72, u + d - 15.72, v + 16, edge, 1.1)
    }
    for (let j = 0; j < 14; j++) {
        const x = u - j * 0.99,
            y = v - 68 + j * 6
        g.rect(x, y, 13, 2.76, m.dark)
        g.rect(x, y, 13, 1.17, edge)
    }
    const x = u - 24
    g.poly(
        [
            [x - 6, v + 16],
            [x - 3, v - 7],
            [x, v - 16],
            [x + 3, v - 7],
            [x + 5, v + 16]
        ],
        wood
    )
    timber(a, g, x - 17, v - 13, 35, 16, wood)
    g.rect(x - 15, v - 11, 31, 12, m.dark)
    type(g, 'KEEP', x - 12, v - 9, p.gold)
    g.rect(x - 1, v - 22, 2, 10, m.dark)
    g.rect(x - 3, v - 31, 7, 13, p.gold)
    g.rect(x - 5, v - 32, 11, 2, m.dark)
    g.rect(x - 5, v - 19, 11, 2, m.dark)
    for (const d of [-1, 1]) g.rect(x + 3 * d, v - 30, 0.85, 11, p.ink)
    g.rect(x - 3, v - 25, 6, 0.72, m.dark)
    g.glow(x, v - 24, 24, p.hot, 0.55)
    g.animate('light', x, v - 24, 9, p.gold)
}
function shield(a: Artwork, g: Layer, x: number, y: number, s: number, c: number) {
    const { p } = a,
        m = material(a)
    const edge = mix(p.stone, p.sun, 0.38)
    g.oval(x, y, 23 * s, 23 * s, p.ink)
    g.oval(x - s, y - s, 21.85 * s, 21.85 * s, c)
    for (let i = -4; i < 5; i++) {
        const u = x + i * 4.44 * s,
            h = Math.sqrt(21 * 21 - (i * 4.44) ** 2) * s
        g.line(u, y - h, u, y + h, m.dark, 0.77 * s)
    }
    const corner = (u: number, v: number): Point => [x + u * s, y + v * s]
    g.poly([corner(-21, -4), corner(0, -13), corner(21, -4), corner(21, 4), corner(0, -5), corner(-20, 5)], m.lit)
    g.poly([corner(-18, 8), corner(0, 1), corner(18, 8), corner(16, 12), corner(0, 7), corner(-16, 12)], m.body)
    g.ring(x, y, 20.61 * s, m.seam, 3 * s)
    g.ring(x, y, 22 * s, edge, 0.81 * s)
    for (let i = 0; i < 16; i++) {
        const q = (i * PI) / 8
        g.oval(x + 20.88 * cos(q) * s, y + 20.88 * sin(q) * s, 0.86 * s, 0.81 * s, edge)
    }
    g.oval(x, y, 6 * s, 6 * s, m.dark)
    g.oval(x - 0.7 * s, y - 0.77 * s, 5.34 * s, 5.34 * s, p.stone)
    g.oval(x - 2 * s, y - 3 * s, 2.5 * s, 1.81 * s, edge)
}
export function campLine(a: Artwork) {
    const { p, rng: r, back: g, front: f } = a,
        m = material(a)
    const dark = mix(0x7c1622, p.ink, 0.38),
        silver = mix(p.glass, p.stone, 0.39)
    for (const x of [50, 169, 230, 391, 431]) {
        const y = r.int(146, 158),
            s = r.unit() * 0.4 + 0.88
        const cloth = x % 2 ? m.lit : dark
        g.rect(x - 24 * s, y - 26 * s, 48 * s, 26 * s, cloth)
        g.rect(x - 22 * s, y - 14 * s, 44 * s, 13 * s, m.seam)
        g.poly(
            [
                [x - 29 * s, y - 23 * s],
                [x, y - 54 * s],
                [x + 29 * s, y - 23 * s]
            ],
            m.body
        )
        for (let i = -3; i < 3; i++) {
            const u = x + i * 9.55 * s
            g.poly(
                [
                    [u, y - 23 * s],
                    [x, y - 54 * s],
                    [u + 4.32 * s, y - 23 * s]
                ],
                cloth
            )
            g.oval(u + 2 * s, y - 22 * s, 3 * s, 4 * s, cloth)
        }
        g.poly(
            [
                [x - 9 * s, y],
                [x, y - 24 * s],
                [x + 13 * s, y]
            ],
            p.ink
        )
        g.line(x, y - 53 * s, x, y - 61 * s, m.dark, 1.34)
        g.animate('flag', x, y - 61 * s, 9 * s, 0xb34040)
        for (const d of [-1, 1]) g.line(x + 24 * s * d, y - 23 * s, x + 37 * s * d, y + 2 * s, silver, 0.71)
    }
    for (let j = 0; j < 13; j++) {
        const x = r.int(36, 475),
            y = r.int(161, 227)
        const q = r.unit() * 0.96 - 0.47
        const point = (u: number, v: number): Point => [x + u * cos(q) + v * sin(q), y + v * cos(q) - u * sin(q)]
        f.oval(x, y, 9, 1.71, m.dark)
        f.line(x, y, x + 14 + q * 8, y + 2, m.seam, 1.72)
        f.poly([point(0, 0), point(-3, -33), point(3, -33)], silver)
        f.line(...point(0, 0), ...point(2, -32), p.shade, 1.35)
        f.line(...point(-10, -32), ...point(10, -32), p.dark, 3.41)
        f.line(...point(-10, -32), ...point(10, -32), m.lit, 1.15)
        f.line(...point(0, -33), ...point(0, -44), m.seam, 4)
        f.oval(...point(0, -44), 2.5, 2.64, silver)
        if (j % 3 === 1) shield(a, f, x + 10, y - 11, 0.67, m.roof)
    }
    const x = 275
    f.oval(x, 224, 52, 7, p.ink)
    f.line(x, 225, x + 13, 68, p.ink, 4.33)
    f.line(x, 225, x + 13, 68, m.lit, 1.3)
    f.poly(
        [
            [x + 10, 70],
            [x + 15, 53],
            [x + 16, 71]
        ],
        silver
    )
    f.animate('flag', x + 14, 70, 41, 0xb33841)
    shield(a, f, x + 9, 203, 1.13, dark)
    const u = x - 29
    f.oval(u, 209, 16, 17, p.dark)
    f.oval(u - 1, 208, 15, 16, p.stone)
    arc(f, u, 209, 15, 16, silver, 3.84, 5.12, 2.18)
    f.rect(u - 16, 208, 32, 11, p.stone)
    f.rect(u - 14, 206, 28, 4, p.ink)
    f.rect(u, 197, 3, 23, m.seam)
    for (let k = 0; k < 5; k++) f.rect(u - 13 + 2.62 * k, 213, 1.24, 5, p.ink)
    f.animate('motes', 237, 107, 103, p.hot, 129)
}
