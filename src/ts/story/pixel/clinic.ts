import { Artwork, Layer, mix, sin, cos, PI } from './paints'
import { interior, greenery } from './room'
import { type } from './architecture'
import { arc, turned } from './lathe'
import { metal, lip } from './surface'
import { chair, table, monitor, papers } from './furniture'

const blue = 0x215b85,
    cool = 0x77caca,
    ink = 0x122439,
    mist = 0xc6dedf,
    trim = 0x88a5b4
function film(g: Layer, x: number, y: number, s: number) {
    g.fade(x - 15 * s, y, 30 * s, 32 * s, 0x37617a, ink)
    for (const d of [-1, 1]) {
        g.oval(x + 6.41 * d * s, y + 16 * s, 5.41 * s, 11 * s, 0x132c42)
        g.oval(x + 5.4 * d * s, y + 18 * s, 4.52 * s, 8.4 * s, 0x183951)
        g.path(
            [
                [x, y + 7 * s],
                [x + 8 * s * d, y + 3 * s],
                [x + 12 * s * d, y + 5 * s]
            ],
            trim,
            1.31 * s
        )
        for (let i = 0; i < 9; i++) {
            const u = x + (5 + 0.44 * sin(i * 0.38)) * d * s,
                h = y + s * (7.6 + i * 2.08)
            arc(
                g,
                u,
                h,
                (5.81 + sin(i * 0.55)) * s,
                s * 4.2,
                mix(trim, blue, i * 0.044),
                d > 0 ? 4.43 : PI,
                d > 0 ? 6.37 : 4.99,
                0.6 * s
            )
            g.line(x + 0.86 * d * s, h - 0.06 * s, u, h - 4 * s, mist, 0.37 * s)
        }
        g.line(x, y + 11 * s, x + 5.6 * s * d, y + 15 * s, trim, 0.81 * s)
    }
    g.oval(x + 2 * s, y + 21 * s, 4.3 * s, 4.62 * s, 0x53718a)
    g.rect(x - 0.87 * s, y, 1.82 * s, 30 * s, 0x7ca3b3)
    for (let i = 0; i < 14; i++) g.rect(x - s * 1.3, y + i * 2.19 * s, 2.7 * s, 0.8 * s, mist)
    type(g, 'R', x - 14 * s, y + 2 * s, mist, 0.48 * s)
}
function examLamp(a: Artwork) {
    const { front: g, p } = a
    g.oval(325, 150, 14, 2.5, p.dark)
    for (const w of [6, 4, 1.3]) {
        const c = w === 6 ? p.shade : w === 4 ? trim : mist
        g.path(
            [
                [325, 147],
                [325, 102],
                [348, 65],
                [310, 70],
                [304, 79]
            ],
            c,
            w
        )
        g.line(320, 100, 341, 65, c, w * 0.6)
    }
    for (const [u, y] of [
        [325, 102],
        [347, 65],
        [310, 70]
    ]) {
        g.oval(u, y, 5, 5, p.dark)
        g.oval(u, y, 4, 4, trim)
        g.oval(u - 0.34, y - 0.31, 2, 2, mist)
    }
    g.poly(
        [
            [303, 75],
            [311, 80],
            [307, 96],
            [284, 84]
        ],
        blue
    )
    g.line(284, 85, 307, 97, trim, 3.43)
    g.line(285, 86, 305, 96, 0xffffd7, 1.57)
    g.glow(293, 93, 39, p.sun, 0.49)
    g.glow(277, 119, 49, p.sun, 0.24)
}
export function exam(a: Artwork) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    const cold = mix(0x96d8dc, p.stone, 0.16)
    metal(a, g, 67, 41, 103, 83, m.paper)
    g.rect(72, 46, 93, 73, ink)
    film(g, 74, 48, 1.46)
    film(g, 120, 48, 1.43)
    for (let j = 0; j < 2; j++) {
        type(g, 'XR', 76 + 45 * j, 101, cold, 0.71)
        for (let k = 0; k < 3; k++) g.rect(77 + j * 45, 109 + k * 3, r.int(17, 37), 0.68, trim)
    }
    g.glow(116, 80, 74, p.glass, 0.24)
    greenery(a, g, 59, 207, 42)
    // Task light and a backlit viewer, behind the consultation desk.
    table(a, g, 126, 215, 207, 65, 17, true)
    examLamp(a)
    papers(a, g, 163, 149, 43, 4)
    for (let i = 0; i < 5; i++) {
        const x = 139 + i * 6
        const y = 143 - (i % 3) * 3
        g.rect(x, y - 24, 5.6, 28, i % 2 ? m.cloth : cold)
        g.rect(x + 1, y - 18, 3.7, 9, m.paper)
        g.oval(x + 2.81, y - 5, 1.12, 1.16, p.ink)
    }
    monitor(a, g, 211, 145, 76, 51, true)
    g.rect(213, 87, 72, 44, 0x16344d)
    g.rect(213, 87, 72, 5, blue)
    g.rect(215, 89, 17, 1.12, mist)
    for (let i = 0; i < 3; i++) g.oval(274 + i * 4, 89, 1, 1, cool)
    film(g, 232, 94, 1.08)
    g.rect(251, 94, 32, 35, mist)
    for (let i = 0; i < 4; i++) {
        g.rect(253, 96 + i * 5, 6, 2.4, blue)
        g.rect(260, 96 + i * 5, r.int(8, 22), 1.1, trim)
    }
    for (let j = 0; j < 10; j++) {
        const h = r.int(2, 11)
        g.rect(253 + j * 2.94, 128 - h, 2.22, h, j === 6 ? 0xe37263 : 0x438384)
    }
    for (let j = 0; j < 2; j++) for (let k = 0; k < 24; k++) g.rect(212 + k * 3.13, 148 + 1.84 * j, 2.29, 1.11, p.stone)
    g.oval(299, 147, 4.36, 2.26, m.paper)
    g.span(296, 147, 6, trim)
    for (let i = 0; i < 3; i++) {
        const y = 162 + i * 17
        g.rect(276, y, 48, 16, trim)
        g.rect(277, y, 46, 15, mix(m.paper, p.stone, 0.25))
        g.rect(293, y + 4, 15, 2, m.dark)
        g.rect(295, y + 4, 11, 1, mist)
        lip(a, g, 277, y, 46, 4, 0.21)
    }
    chair(a, g, 199, 231, 51, p.stone)
    chair(a, g, 364, 210, 42, m.cloth)
    const x = 279
    g.oval(x, 232, 30, 5, m.dark)
    for (let i = 0; i < 5; i++) {
        const q = i * 1.26,
            u = x + cos(q) * 23,
            v = 230 + sin(q) * 5
        g.line(x, 222, u, v - 1, ink, 2.8)
        g.line(x, 221, u, v - 2, trim, 1.12)
        g.oval(u, v, 3, 2.7, ink)
        g.oval(u, v, 1.42, 1.61, trim)
    }
    turned(
        g,
        x,
        203,
        [
            [0, 6],
            [6, 5],
            [7, 3],
            [17, 3],
            [19, 6]
        ],
        trim,
        ink,
        mist
    )
    turned(
        g,
        x,
        192,
        [
            [0, 22],
            [3, 23],
            [9, 22],
            [11, 17]
        ],
        0x5baca9,
        blue,
        0x82cdc5,
        0.3,
        0.65
    )
    g.oval(x, 192, 22, 6.7, cold)
    arc(g, x, 192, 22, 6.7, mist, PI, PI * 2, 0.71)
    g.glow(297, 135, 53, p.sun, 0.16)
    g.animate('light', 281, 133, 4, cool)
}

export function dropStand(a: Artwork, u: number, y: number) {
    const { front: g, p } = a,
        m = interior(a)
    g.oval(u, y + 2, 18, 4, p.shade)
    for (const d of [-1, 1]) {
        g.line(u, y - 8, u + d * 15, y - 0.54, p.ink, 3)
        g.line(u, y - 9, u + d * 15, y - 1.13, trim, 1.2)
        g.oval(u + d * 15, y, 2.3, 2.21, ink)
    }
    metal(a, g, u, 51, 3, y - 55, trim)
    g.line(u + 1, 51, u + 1, y - 28, mist, 0.81)
    g.path(
        [
            [u - 17, 52],
            [u - 13, 56],
            [u - 8, 52],
            [u + 10, 52],
            [u + 14, 56],
            [u + 18, 52]
        ],
        p.dark,
        2.17
    )
    g.path(
        [
            [u - 17, 52],
            [u - 13, 56],
            [u - 8, 52],
            [u + 10, 52],
            [u + 14, 56],
            [u + 18, 52]
        ],
        mist,
        0.8
    )
    g.rect(u - 14, 55, 2, 9, p.dark)
    turned(
        g,
        u - 13,
        59,
        [
            [0, 2],
            [4, 7],
            [28, 7],
            [31, 3],
            [34, 2]
        ],
        mist,
        trim,
        0xf3ffff
    )
    g.fade(u - 18.61, 70, 11.22, 16.6, cool, 0x639aaa)
    g.oval(u - 13, 70, 5.61, 1.45, 0xc6faf1)
    g.rect(u - 18, 64, 1, 20, m.paper)
    for (let i = 0; i < 5; i++) g.rect(u - 11, 68 + i * 3, 2.12, 0.68, m.paper)
    g.rect(u - 14, 92, 2, 4, trim)
    g.rect(u - 15, 96, 4, 8, m.paper)
    g.animate('iv', u - 13, 97, 5, 0x4fb6c1)
    g.path(
        [
            [u - 13, 104],
            [u - 13, 137],
            [u - 6, 145],
            [u + 9, 147],
            [u + 18, 144],
            [u + 40, 161]
        ],
        trim,
        1.68
    )
    g.path(
        [
            [u - 13, 104],
            [u - 13, 137],
            [u - 6, 145],
            [u + 9, 147],
            [u + 18, 144],
            [u + 40, 161]
        ],
        m.paper,
        0.8
    )
    g.rect(u - 15, 122, 4, 7, blue)
    g.rect(u - 9, 112, 23, 21, trim)
    g.rect(u - 9, 111, 22, 20, m.paper)
    g.rect(u - 6, 113, 16, 9, ink)
    type(g, '061', u - 4, 115, cool, 0.78)
    for (let i = 0; i < 4; i++) g.oval(u - 5 + i * 4, 126, 1.47, 1.63, i ? blue : 0xd8645e)
}
export function vitals(a: Artwork, x: number, y: number) {
    const { front: g, p } = a,
        m = interior(a)
    g.path(
        [
            [x + 33, y + 41],
            [x + 33, 145],
            [x + 50, 149],
            [x + 55, 165]
        ],
        p.dark,
        3.1
    )
    g.oval(x + 34, 223, 26, 4, p.shade)
    metal(a, g, x + 30, y + 50, 7, 218 - y - 50, trim)
    g.rect(x + 31, y + 51, 1.5, 217 - y - 51, m.paper)
    g.rect(x + 28, 181, 11, 6, p.dark)
    for (const d of [-1, 1]) {
        g.line(x + 32, 211, x + 32 + d * 19, 221, ink, 4)
        g.line(x + 32, 210, x + 32 + d * 19, 220, trim, 1.75)
        g.oval(x + 32 + d * 19, 222, 3.58, 3.21, ink)
        g.oval(x + 32 + d * 19, 222, 1.71, 1.71, trim)
    }
    metal(a, g, x, y, 74, 57, trim)
    g.rect(x - 1, y - 1, 73, 56, m.paper)
    g.rect(x + 2, y + 2, 67, 42, ink)
    for (let k = 0; k < 9; k++) g.rect(x + 3 + k * 5.2, y + 3, 0.52, 39, 0x1d3a4e)
    for (let k = 0; k < 8; k++) g.rect(x + 3, y + 4 + k * 5, 45, 0.54, 0x1d3a4e)
    for (let k = 0; k < 3; k++) {
        const c = [0x8df3b6, 0x74cffa, 0xffba70][k],
            v = y + 12 + k * 12
        type(g, ['72', '98', '16'][k], x + 52, v - 6, c, 1.12)
        for (let j = 0; j < 44; j++) {
            const u = j % 20
            const h =
                k === 0
                    ? [0, 0, 0, -1, -2, -1, 0, 0, 0, 1, 3, -6, 1, 0, 0, -1, -1, 0, 0, 0][u]
                    : k === 1
                      ? Math.max(-3, Math.min(3, 5 * sin(u * 0.314 + 0.5) - 1.5 * sin(u * 0.628 - 0.8)))
                      : 2.51 * sin(j * 0.29)
            g.rect(x + 4 + j, v + h, 1.03, k === 0 && u === 11 ? 9 : 1.12, c)
        }
    }
    g.animate('sign', x + 3, y + 3, 45, 0x81e9da, 39)
    for (let k = 0; k < 4; k++) g.rect(x + 8 + k * 9, y + 48, 7, 3.42, k === 0 ? cool : trim)
    g.oval(x + 62, y + 49, 3.74, 3.8, p.dark)
    g.oval(x + 61.5, y + 48.7, 3, 3, trim)
    g.animate('light', x + 52, y + 49, 3, 0x82e79a)
}
