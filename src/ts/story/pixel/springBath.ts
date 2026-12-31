import { Artwork, Layer, W, PI, sin, mix, type Point } from './paints'
import { outside, interior } from './room'
import { blades, leaves, broadleaf, tuft } from './grove'
import { indoorWater } from './natatorium'
import { lantern } from './pond'
import { timber } from './surface'
import { arc, turned } from './lathe'
import { cup } from './furniture'

function granite(a: Artwork, g: Layer, x: number, y: number, w: number, h: number) {
    const { p, rng: r } = a
    const mid = mix(p.shade, 0x8d7671, 0.14 + 0.37 * r.unit()),
        dark = mix(mid, p.ink, 0.68)
    const rim = mix(mid, p.cold ? p.glass : p.sun, p.cold ? 0.8 : 0.31)
    const dx = w * (0.6 + r.unit() * 0.34)
    const l: Point = [x - dx, y - h * 0.39],
        u: Point = [x - 0.6 * w, y - h * 0.84],
        t: Point = [x + 0.24 * w, y - h],
        v: Point = [x + w * 0.68, y - h * 0.71]
    const q: Point = [x + 0.15 * w, y - h * 0.58],
        b: Point = [x - 0.36 * w, y - h * 0.47]
    g.oval(x, y, w * 1.14, h * 0.19, p.ink)
    g.poly(
        [
            [x - w, y],
            l,
            u,
            t,
            v,
            [x + w * 0.94, y - h * 0.3],
            [x + w * 0.73, y + h * 0.09],
            [x - w * 0.43, y + h * 0.08]
        ],
        dark
    )
    g.poly([l, u, t, v, q, b], mid)
    g.poly(
        [b, q, v, [x + w * 0.35, y - h * 0.19], [x + w * 0.11, y - h * 0.31], [x - w * 0.32, y - h * 0.12]],
        mix(mid, dark, 0.44)
    )
    g.poly([l, u, t, [x + 0.41 * w, y - h * 0.86], [x - 0.29 * w, y - h * 0.71]], rim)
    g.line(...q, x + w * 0.11, y - h * 0.31, dark, 0.6)
    g.line(...b, x - w * 0.41, y - h * 0.19, mid, 0.8)
    g.flecks(r, x - 0.53 * w, y - h * 0.78, w, h * 0.71, w * 2.47, p.glass, 0.33, 2)
    if (p.cold) {
        g.poly([l, u, t, v, [x + w * 0.39, y - h * 0.74], [x - w * 0.37, y - h * 0.68]], p.glass)
        for (let j = 0; j < 5; j++) {
            const q = j * 0.235 - 0.58,
                dy = (1 - Math.abs(q) * 0.33) * h
            g.oval(x + w * q, y - dy, w * 0.24, r.int(1, 3) + 0.058 * h, p.glass)
            if (j % 2 === 0) g.oval(x + w * q, y - dy - h * 0.1, w * 0.19, h * 0.088, mix(p.sun, p.glass, 0.46))
        }
    } else if (r.unit() > 0.44) tuft(g, r, x - w * 0.31, y - h * 0.79, h * 0.29, leaves(a, 0x799343))
}
function spout(a: Artwork) {
    const { front: g, p, rng: r } = a
    const wood = mix(p.dark, 0xc67e41, 0.62),
        light = mix(wood, p.sun, 0.59),
        edge = mix(wood, p.ink, 0.53)
    timber(a, g, 276, 113, 44, 38, edge)
    for (let j = 0; j < 4; j++) timber(a, g, 278 + 10 * j, 114, 9, 35, wood)
    g.poly(
        [
            [281, 108],
            [319, 108],
            [309, 120],
            [266, 120]
        ],
        edge
    )
    for (const d of [0, 35]) {
        g.poly(
            [
                [280 + d, 101],
                [285 + d, 102],
                [272 + d, 116],
                [266 + d, 115]
            ],
            light
        )
        g.poly(
            [
                [280 + d, 101],
                [266 + d, 115],
                [266 + d, 122],
                [280 + d, 109]
            ],
            wood
        )
        timber(a, g, 266 + d, 115, 6, 7, wood)
    }
    g.poly(
        [
            [286, 106],
            [315, 106],
            [301, 118],
            [272, 118]
        ],
        mix(p.mint, p.dark, 0.43)
    )
    for (let i = 0; i < 12; i++) {
        const start = 286 - i * 1.13
        g.rect(start, 106 + i, 28.33, 0.96, mix(p.mint, p.dark, 0.26 + 0.28 * r.unit()))
        for (let j = 0; j < 2; j++)
            g.rect(start + r.int(2, 22), 106 + i, r.int(1, 6), 0.68, mix(p.mint, p.glass, 0.5 * r.unit()))
    }
    g.line(285, 106, 272, 118, mix(p.ink, p.mint, 0.33), 1.12)
    timber(a, g, 266, 118, 41, 5, edge)
    for (let i = 0; i < 29; i++) {
        const x = 272 + i,
            v = 163 + r.int(-2, 2)
        const c = mix(p.glass, p.mint, r.unit() * 0.71)
        g.line(x, 117, x - 2, v, mix(c, p.ink, r.unit() * 0.51), 1.06)
        g.rect(x, 117, 1, r.int(1, 5), mix(p.glass, c, 0.26))
        g.oval(x - 2, v, r.int(2, 5), 1.54, c)
    }
    g.animate('fall', 270, 119, 29, p.glass, 44)
    for (let j = 0; j < 4; j++)
        arc(g, 285, 163, 18 + j * 4, 3 + j * 1.33, mix(p.glass, p.dark, 0.17 + j * 0.15), j * 0.23, PI - j * 0.04, 0.68)
}
export function hotSpring(a: Artwork) {
    const { front: g, back: b, rng: r, p } = a
    const m = interior(a),
        green = leaves(a, 0x4b7548)
    outside(a, 'valley')
    for (const x of [49, 158, 401, 486])
        broadleaf(a, b, x, 143, r.int(99, 148), leaves(a, x === 158 ? 0xbf4a26 : 0x576a31), x < 256 ? 0.31 : -0.25)
    for (let i = 0; i < 120; i++) {
        const x = i * 4.44,
            y = 100 + 17 * sin(x * 0.022 + 1)
        timber(a, g, x, y, 4.4, 153 - y, mix(m.wood, 0x936441, 0.41))
        g.oval(x + 2, y, 2.16, 0.86, m.edge)
        for (let k = 0; k < 2; k++) g.rect(x, y + 10 + 18 * k, 4, 0.74, m.dark)
    }
    for (let i = 0; i < 13; i++) {
        const x = i * 45
        timber(a, g, x, 94 + 17 * sin(x * 0.022 + 1), 6, 65, m.dark)
        for (let k = 0; k < 2; k++) {
            const y = 108 + 15 * k
            const v = y + 17 * sin(x * 0.022 + 1)
            g.line(x, v, x + 45, y + 17 * sin((x + 45) * 0.022 + 1), m.wood, 3.6)
            for (let j = 0; j < 3; j++) g.line(x + j * 1.4, v - 2, x + 2 + j * 1.38, v + 3, p.ink, 0.82)
        }
    }
    for (let x = 0; x < W; x += 16) tuft(g, r, x, 136, r.int(6, 19), green)
    for (let x = 0; x < W + 10; x += 31) granite(a, g, x, 149, r.int(18, 37), r.int(14, 38))
    for (const x of [67, 222, 435]) lantern(a, g, x, 138, r.int(54, 71))
    for (let i = 0; i < 13; i++) blades(g, r, r.int(5, 511), 144, r.int(16, 51), green, r.unit() - 0.5)
    indoorWater(a, 151, mix(0x448583, p.shade, 0.33))
    for (let x = 0; x < W + 10; x += 29) granite(a, g, x, 156, r.int(16, 25), r.int(9, 23))
    spout(a)
    for (let j = 0; j < 9; j++) g.animate('steam', 25 + j * 55, 186, 57, p.glass)
    for (let j = 0; j < 21; j++) {
        const u = r.int(0, 512),
            v = r.int(164, 245)
        g.glow(u, v, 38, p.glass, 0.08, 0.46)
        arc(g, u, v, 6, 1.64, p.glass, 0.12, PI * 0.55, 0.53)
    }
    const wood = mix(m.wood, 0xc68c47, 0.36)
    turned(
        g,
        239,
        203,
        [
            [0, 34],
            [5, 34],
            [7, 33]
        ],
        wood,
        m.dark,
        m.edge,
        0.246,
        0.68
    )
    g.oval(239, 203, 34, 8.36, wood)
    arc(g, 239, 203, 33, 7.94, m.edge, 0, PI * 2, 0.97)
    cup(a, g, 249, 205, m.paper)
    turned(
        g,
        228,
        182,
        [
            [0, 4],
            [3, 3.1],
            [6, 3.1],
            [14, 7.5],
            [21, 7],
            [22, 5]
        ],
        m.paper,
        p.shade,
        p.sun,
        0.29,
        0.45
    )
    g.oval(228, 182, 4, 1.31, m.paper)
    g.oval(228, 182, 3, 0.79, p.dark)
    arc(g, 228, 199, 7.1, 2, p.stone, 0.12, 3.04, 1)
    for (let x = 0; x < W + 33; x += 39) granite(a, g, x, r.int(253, 267), r.int(27, 45), r.int(16, 40))
    a.indoor = false
}
