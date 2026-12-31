import { Artwork, Layer, PI, sin, cos, mix } from './paints'
import { arc, turned } from './lathe'
import { interior } from './room'
import { timber, metal } from './surface'
import { porcelain } from './props'

const silver = 0xacbdc8,
    shadow = 0x364659,
    shine = 0xfff8d8
function tap(g: Layer, x: number, y: number, s: number, drip: number) {
    turned(
        g,
        x,
        y - s * 8,
        [
            [0, 3 * s],
            [3 * s, 3 * s],
            [5 * s, 6 * s, 0.28],
            [7 * s, 6 * s]
        ],
        silver,
        shadow,
        shine
    )
    for (const [j, w, c] of [
        [0, 5, shadow],
        [-0.4, 3.33, silver],
        [-0.68, 1.09, shine]
    ]) {
        const u = x + j * s,
            h = y - s * 17 + j * s
        g.line(u, h, u, y - 4 * s, c, w * s)
        arc(g, u + 9 * s, h, 9 * s, 11 * s, c, PI, 2 * PI, w * s)
        g.line(u + 18 * s, h, u + 18 * s, h + 6 * s, c, w * s)
    }
    turned(
        g,
        x + 18 * s,
        y - 14 * s,
        [
            [0, 3 * s],
            [3 * s, 3 * s],
            [4 * s, 2 * s]
        ],
        silver,
        shadow,
        shine,
        0.24
    )
    for (const d of [-1, 1]) {
        const u = x + d * 10 * s
        turned(
            g,
            u,
            y - 6 * s,
            [
                [0, 2 * s],
                [4 * s, 3 * s],
                [6 * s, 4 * s]
            ],
            silver,
            shadow,
            shine
        )
        g.line(u - 3 * s, y - 6 * s, u + 3 * s, y - 6 * s, shadow, 2.5 * s)
        g.line(u - 3 * s, y - 7 * s, u + 3 * s, y - 7 * s, silver, 1.3 * s)
        g.oval(u, y - 6 * s, 1.71 * s, 1.42 * s, d > 0 ? 0x4b8fd3 : 0xdd5243)
    }
    if (drip) g.animate('drop', x + 18 * s, y - 9 * s, drip, shine)
}
function pump(g: Layer, x: number, y: number, s: number, c: number) {
    turned(
        g,
        x,
        y - 21 * s,
        [
            [0, 2 * s],
            [4 * s, 2 * s],
            [7 * s, 5 * s],
            [20 * s, 5 * s],
            [21 * s, 4 * s]
        ],
        c,
        shadow,
        shine,
        0.24,
        0.54
    )
    g.rect(x - 2 * s, y - 24 * s, 4 * s, 5 * s, shadow)
    g.rect(x - 2 * s, y - 24 * s, 9 * s, 1.87 * s, silver)
    g.rect(x - 3.5 * s, y - 13 * s, 7 * s, 7 * s, shine)
    g.rect(x - 1.16 * s, y - 12 * s, 2.32 * s, 3 * s, c)
}
export function basin(a: Artwork) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    g.rect(76, 83, 114, 1.26, m.paper)
    tap(g, 138, 122, 0.78, 0)
    for (let k = 0; k < 10; k++) {
        const x = r.int(81, 180),
            v = r.int(51, 119)
        g.oval(x, v, 1, 1.69, mix(shadow, p.glass, 0.57))
        g.dot(x, v - 0.86, m.paper)
    }
    pump(g, 189, 131, 0.81, m.cloth)
    pump(g, 203, 130, 0.92, 0xbb6960)
    for (let j = 0; j < 5; j++) {
        const v = 75 + j * 11
        g.rect(451, v, 37, 9, j === 3 ? 0x559eaa : m.paper)
        g.rect(452, v + 6, 34, 2, mix(m.cloth, p.glass, 0.57))
        g.oval(452, v + 4, 3.17, 4, m.paper)
        g.oval(453, v + 4, 2, 2, p.stone)
    }
    metal(a, g, 446, 130, 49, 4, shadow)
    const tile = mix(m.cloth, p.stone, 0.32)
    for (let k = 0; k < 29; k++) {
        const x = 226 + k * 9
        g.poly(
            [
                [x, 131],
                [x + 4, 136],
                [x, 141],
                [x - 4, 136]
            ],
            k % 3 ? tile : p.glass
        )
        g.oval(x, 136, 1.11, 1.03, m.paper)
    }
    tap(g, 320, 154, 1.27, 34)
    for (let j = 0; j < 111; j++) {
        const q = r.unit() * 2 * PI,
            u = 351 + cos(q) * r.int(65, 105),
            v = 186 + sin(q) * r.int(13, 25),
            w = r.int(1, 4)
        g.oval(u, v, w, w * 0.76, mix(m.paper, p.glass, r.unit()))
        g.oval(u - 0.29 * w, v - 0.41 * w, w * 0.32, w * 0.23, shine)
    }
    for (let j = 0; j < 3; j++)
        arc(g, 343, 177, 7 + j * 4, 1.6 + j * 1.4, mix(m.paper, p.glass, 0.39), 0.31, PI * 0.77, 0.54)
    g.oval(279, 215, 41, 11, p.stone)
    timber(a, g, 241, 209, 72, 7, m.wood)
    g.poly(
        [
            [255, 157],
            [302, 157],
            [313, 209],
            [241, 209]
        ],
        m.edge
    )
    for (let j = 0; j < 12; j++) {
        const y = 158 + 4.5 * j,
            s = j / 11
        g.line(255 - s * 14, y, 302 + s * 11, y, m.wood, 1.25)
        g.line(255 - s * 14, y + 0.91, 302 + s * 11, y, mix(m.edge, p.sun, 0.32), 0.66)
    }
    pump(g, 269, 176, 1.06, 0x3a8988)
    pump(g, 286, 181, 1.44, 0xc9854c)
    for (let j = 0; j < 3; j++) {
        const y = 201 - j * 5
        g.oval(277, y, 20, 3.86, p.stone)
        g.oval(277, y - 1, 20, 3.86, j === 1 ? m.cloth : m.paper)
        g.rect(259, y - 2, 27, 2, mix(p.glass, m.cloth, 0.42))
    }
    g.glow(307, 159, 58, p.sun, p.night ? 0.21 : 0.31, 0.76)
}
export function kitchenSink(a: Artwork) {
    const { front: g, p } = a,
        m = interior(a)
    g.rect(200, 115, 93, 10, shadow)
    g.fade(203, 116, 87, 7, silver, shadow)
    for (let i = 0; i < 6; i++) g.rect(260 + i * 4, 116, 1.31, 6, p.glass)
    tap(g, 227, 117, 0.9, 11)
    pump(g, 208, 117, 0.92, m.cloth)
    g.rect(292, 115, 55, 4, shadow)
    for (let i = 0; i < 8; i++) {
        const x = 309 + 4 * i
        g.oval(x, 105, 7, 12, p.stone)
        g.oval(x + 1, 105, 6.47, 12, m.paper)
        arc(g, x + 2, 105, 4, 9, i % 2 ? m.cloth : m.edge, -1.45, 1.52, 0.59)
        g.rect(x, 107, 0.77, 10, p.dark)
    }
    g.rect(297, 108, 48, 1.71, silver)
    g.rect(300, 109, 1.28, 8, p.dark)
    g.rect(342, 109, 1.28, 8, p.dark)
    for (let k = 0; k < 6; k++) {
        const x = 353 + k * 2.42,
            y = 87 - (k % 3) * 4
        g.line(358, 113, x, y, m.wood, 2)
        if (k % 2) g.oval(x, y, 2.64, 4.5, m.edge)
    }
    turned(
        g,
        358,
        98,
        [
            [0, 8],
            [3, 8],
            [17, 7],
            [20, 6]
        ],
        m.cloth,
        p.dark,
        p.glass,
        0.18,
        0.52
    )
    metal(a, g, 369, 117, 79, 7, shadow)
    for (let i = 0; i < 3; i++) {
        const x = 376 + i * 25
        g.oval(x, 121, 3, 2, p.ink)
        g.oval(x, 120, 2.3, 1.46, silver)
    }
    g.oval(394, 115, 21, 4, p.dark)
    g.oval(394, 115, 18, 3, 0x519edf)
    for (let k = 0; k < 5; k++) g.oval(381 + k * 6, 113, 2.48, 3, p.mint)
    const pot = 0xb83231
    turned(
        g,
        394,
        94,
        [
            [0, 18],
            [2, 19],
            [15, 18],
            [18, 17, 0.23]
        ],
        pot,
        m.dark,
        0xffda8a,
        0.18,
        0.67
    )
    g.oval(394, 94, 19, 4.33, shadow)
    g.oval(394, 93, 18.5, 4.33, 0xd65740)
    arc(g, 394, 93, 17, 3.7, p.lit, 3.4, 4.6, 0.76)
    g.oval(394, 91, 4.3, 2.53, p.dark)
    for (const d of [-1, 1]) g.oval(394 + d * 21, 97, 6, 1.82, p.dark)
    g.glow(393, 116, 27, 0x459aff, 0.28, 0.38)
    g.animate('steam', 397, 89, 36, p.glass)
    g.rect(334, 130, 13, 23, 0x988883)
    g.fade(333, 132, 12, 20, m.paper, 0xc5987a)
    g.rect(334, 147, 10, 1.45, 0x724f49)
    g.rect(329, 130, 19, 1.97, p.stone)
    g.line(297, 109, 297, 116, silver, 1.2)
    porcelain(a, 274, 193, 0.81, 2, true)
}
