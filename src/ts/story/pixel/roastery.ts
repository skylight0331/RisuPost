import { Artwork, mix, PI, cos, sin, type Point } from './paints'
import { View } from './perspective'
import { roomShell, windowBay, lightPatch, interior, greenery, light } from './room'
import { type } from './architecture'
import { arc, turned } from './lathe'
import { timber, metal, lip } from './surface'

const mid = 0xc77143,
    brass = 0xffbf75,
    deep = 0x471f25,
    pale = 0xffeac0
function pipe(a: Artwork, route: Point[], w: number) {
    const { front: g, p } = a
    for (const [d, c] of [
        [0.79, p.ink],
        [0, deep],
        [0.18, mid],
        [0.36, brass],
        [0.51, 0x91492e],
        [0.72, deep]
    ]) {
        const o = w * d
        g.path(
            route.map(([x, y]) => [x + o, y + o]),
            c,
            d === 0.79 ? w * 0.42 : w * (1 - d * 0.87)
        )
    }
    for (let i = 1; i < route.length; i++) {
        const [x, y] = route[i - 1],
            [u, v] = route[i]
        const length = Math.hypot(u - x, v - y)
        for (let j = 0; j < length - 8; j += 34) {
            const t = (j + 6) / length,
                c = x + (u - x) * t,
                b = y + (v - y) * t
            if (x === u) {
                g.rect(c - 1, b, w + 2, 3, p.ink)
                g.rect(c - 1, b, w + 2, 2, mid)
                g.span(c + 1, b, w * 0.47, pale)
            } else if (y === v) {
                g.rect(c, b - 1, 3, w + 2, p.ink)
                g.rect(c, b - 1, 2, w + 2, mid)
                g.rect(c, b, 0.78, w * 0.45, pale)
            }
        }
    }
}

function sack(a: Artwork, x: number, y: number, r: number, tag: string) {
    const { front: g, p, rng: b } = a
    g.oval(x + 4, y + 2, r + 4, 0.31 * r, p.ink)
    const tan = mix(0xcf9453, p.glass, 0.17)
    turned(
        g,
        x,
        y,
        [
            [0, r, -0.42],
            [-r * 0.24, r + 1, -0.08],
            [-r * 1.12, r * 0.89, 0.14],
            [-r * 1.39, r * 0.74, -0.06],
            [-r * 1.53, r * 0.85, 0.26]
        ],
        tan,
        0x542f2a,
        0xffdba2,
        0.3,
        0.37
    )
    g.flecks(b, x - r * 0.7, y - r * 1.34, r * 1.4, r * 1.4, r * 8, 0x502725, 0.46, 2)
    for (let j = 0; j < 4; j++) {
        const u = x - r * 0.64 + j * r * 0.46
        g.line(u, y - r * 1.33, u + 2, y - r * 1.08, 0x93633a)
    }
    g.oval(x, y - r * 1.49, r * 0.81, r * 0.25, deep)
    for (let i = 0; i < r * 4; i++) {
        const t = b.unit() * PI * 2,
            f = b.unit() ** 0.6
        const u = x + r * 0.69 * f * cos(t),
            v = y - r * 1.51 + r * 0.24 * f * sin(t)
        g.oval(u, v, 1.67, 1.18, b.one([0x512e27, 0x8c5135, 0x2f1c21]))
        g.shade(u, v - 0.5, tan, 0.71)
    }
    g.rect(x - r * 0.69, y - r * 0.96, r * 1.27, r * 0.72, mix(tan, p.sun, 0.26))
    type(g, tag, x - 2.9 * tag.length, y - r * 0.82, 0x4b2923)
    g.span(x - r * 0.53, y - r * 0.37, r, deep)
}

function load(a: Artwork, x: number, y: number) {
    const { front: g, p, rng: r } = a
    const enamel = mix(0x274346, p.shade, 0.4)
    g.oval(x + 11, y + 184, 84, 15, p.ink)
    for (const u of [x - 50, x + 32]) {
        metal(a, g, u, y + 109, 18, 73, enamel)
        g.rect(u - 3, y + 176, 25, 4, p.ink)
    }
    turned(
        g,
        x,
        y + 28,
        [
            [0, 11],
            [4, 14, 0.41],
            [8, 11],
            [13, 11, -0.17],
            [16, 28, 0.18],
            [22, 37],
            [31, 43, 0.18],
            [37, 44],
            [86, 44, -0.12],
            [105, 38, -0.3],
            [127, 30, -0.48]
        ],
        mid,
        deep,
        pale,
        0.112
    )
    for (let i = 0; i < 7; i++) {
        const f = (i * PI) / 6
        g.line(x + cos(f) * 43, y + 61 + sin(f) * 6, x + cos(f) * 43, y + 98 + sin(f) * 6, 0x884236, 0.62)
    }
    // Fluted feed hopper and valve.
    turned(
        g,
        x,
        y,
        [
            [0, 24],
            [3, 25, 0.39],
            [5, 24, -0.2],
            [17, 24],
            [28, 11],
            [32, 10, -0.2],
            [33, 12, 0.46]
        ],
        mid,
        deep,
        pale,
        0.15
    )
    g.oval(x, y, 24, 3, 0xa65d31)
    g.oval(x, y, 21, 2, deep)
    g.rect(x + 10, y + 30, 21, 3, p.ink)
    g.oval(x + 29, y + 30, 5, 3, 0xab3726)
    g.span(x + 27, y + 28, 4, 0xf88941)
    const h = y + 86
    g.rect(x - 59, h - 21, 116, 53, p.ink)
    metal(a, g, x - 57, h - 19, 114, 49, enamel, 5)
    g.oval(x, h, 43, 43, p.ink)
    g.ring(x, h, 41, mid, 3)
    arc(g, x, h, 41, 41, brass, PI, PI * 1.9, 1.6)
    arc(g, x, h, 37, 37, deep, 0.3, PI, 2.4)
    g.oval(x, h, 36, 36, 0x13313a)
    g.oval(x, h - 1, 33, 33, enamel)
    g.glow(x - 8, h - 23, 27, 0x70abb2, 0.32)
    for (let i = 0; i < 19; i++) {
        const t = (i * 2 * PI) / 19,
            u = x + 39 * cos(t),
            v = h + 39 * sin(t)
        g.oval(u, v, 1.73, 1.73, 0x4c3030)
        g.oval(u - 0.2, v - 0.47, 1.16, 1.16, brass)
        g.dot(u - 0.44, v - 0.73, pale)
    }
    for (const d of [-1, 1]) {
        const u = x + 23 * d
        g.oval(u, h - 9, 8, 8, p.ink)
        g.oval(u, h - 9, 7, 7, mid)
        g.oval(u, h - 9, 6, 6, pale)
        for (let j = 1; j < 11; j += 2)
            g.dot(u + cos((j * PI) / 8 + 2.63) * 5, h - 9 + sin((j * PI) / 8 + 2.63) * 5, p.ink)
        g.line(u, h - 8, u + d * 3, h - 12, 0x9e402f)
        g.rect(u - 4, h + 6, 8, 11, p.dark)
        g.rect(u - 3, h + 8, 6, 7, 0x3e656e)
        g.rect(u - 2, h + 10, 4, 2, 0xed542d)
        g.animate('light', u, h + 10, 4, 0xff9229)
    }
    type(g, 'ROAST', x - 14, h - 26, brass)
    g.oval(x, h, 15, 15, p.ink)
    g.ring(x, h, 13, 0xcb823e, 2)
    g.oval(x, h, 10, 10, 0x462424)
    for (let j = 0; j < 23; j++) {
        const t = r.unit() * PI * 2,
            f = r.unit() * 7
        g.oval(x + cos(t) * f, h + 3 + sin(t) * f * 0.67, 1.87, 1.32, r.one([deep, 0x7a3a28, mid]))
    }
    arc(g, x, h, 9, 9, pale, 3.39, 4.51, 1.36)
    for (let i = 0; i < 4; i++) g.rect(x - 8 + i * 5, h + 16, 2, 5, brass)
    g.rect(x - 13, h + 19, 26, 8, p.ink)
    g.poly(
        [
            [x - 13, h + 24],
            [x + 13, h + 24],
            [x + 19, h + 40],
            [x - 18, h + 40]
        ],
        mid
    )
    g.poly(
        [
            [x - 11, h + 24],
            [x + 11, h + 24],
            [x + 16, h + 40],
            [x - 16, h + 40]
        ],
        deep
    )
    for (const d of [-1, 1]) {
        pipe(
            a,
            [
                [x + 41 * d, h + 14],
                [x + 41 * d, h + 33],
                [x + 29 * d, h + 39]
            ],
            4
        )
    }
    turned(
        g,
        x,
        h + 57,
        [
            [0, 58],
            [4, 59, 0.39],
            [7, 59, -0.38],
            [26, 58],
            [28, 58, -0.5],
            [30, 55, 0.22]
        ],
        0x49747a,
        p.ink,
        pale,
        0.22
    )
    g.oval(x, h + 57, 58, 13, 0xc1774b)
    g.oval(x, h + 57, 55, 11, deep)
    for (let j = 0; j < 330; j++) {
        const t = r.unit() * PI * 2,
            f = r.unit() ** 0.44
        const u = x + cos(t) * 51 * f,
            v = h + 57 + sin(t) * 10 * f
        g.oval(u, v, 1.91, 1.2, r.one([0x93512e, 0x713b25, 0x441e21, 0x261520]))
        g.line(u - 0.6, v - 0.7, u + 0.6, v - 0.3, 0xc77541, 0.4)
    }
    g.animate('agitator', x, h + 56, 51, brass)
    for (let j = -8; j <= 8; j++) {
        const t = (j * PI) / 18,
            u = x + sin(t) * 57,
            v = h + 69 + cos(t) * 13
        g.line(u, v, u, v + 10, p.ink, 1.6)
        g.line(u + 1, v, u + 1, v + 8, mid, 0.8)
    }
    g.animate('steam', x - 16, h + 45, 37, 0xffe8c6)
    g.animate('steam', x + 12, h + 41, 28, 0xffe8c6)
    g.glow(x - 18, y + 32, 53, 0xffbd58, 0.26)
}

export function roastery(a: Artwork) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    const view = new View(201, 89, 168)
    roomShell(a, { floor: 'wood', wall: mix(m.wood, 0x6a392f, 0.51), side: 38, brick: true, roof: 27, view })
    windowBay(a, 68, 47, 135, 91, 4, false, false, false)
    for (const x of [46, 215, 396, 464]) metal(a, g, x, 13, 8, 169, p.dark)
    for (const y of [18, 28]) {
        g.rect(0, y, 512, 6, p.ink)
        g.span(0, y, 512, p.stone)
    }
    for (let i = 0; i < 15; i++) g.line(i * 38, 0, i * 38 + 36, 28, p.ink, 4)
    for (let j = 0; j < 4; j++)
        pipe(
            a,
            [
                [-7, 11 + j * 9],
                [220 + j * 17, 11 + j * 9],
                [229 + j * 17, 21 + j * 9],
                [229 + j * 17, 138]
            ],
            5
        )
    pipe(
        a,
        [
            [332, 111],
            [332, 39],
            [346, 25],
            [496, 25]
        ],
        9
    )
    pipe(
        a,
        [
            [378, 152],
            [378, 53],
            [397, 35],
            [512, 35]
        ],
        6
    )
    pipe(
        a,
        [
            [364, 152],
            [364, 17],
            [384, -3]
        ],
        6
    )
    pipe(
        a,
        [
            [285, 70],
            [285, 29],
            [271, 15],
            [136, 15]
        ],
        7
    )
    pipe(
        a,
        [
            [309, 28],
            [309, 10],
            [301, 0]
        ],
        4
    )
    for (let i = 0; i < 4; i++) {
        const y = 68 + 24 * i
        timber(a, g, 403, y, 63, 5, m.wood)
        lip(a, g, 403, y + 5, 62, 7)
        for (let j = 0; j < 4; j++) {
            const u = 406 + 15 * j
            timber(a, g, u, y - 17, 13, 17, r.one([0x904727, 0x9c6f42, 0xcc9767]))
            g.rect(u + 2, y - 12, 8, 6, r.one([p.sun, 0x3e6351, 0x714335]))
            g.span(u + 4, y - 10, 4, m.dark)
        }
    }
    for (const x of [80, 190, 402]) {
        light(a, g, x, 55, 12, p.gold)
        g.glow(x, 69, 35, p.gold, 0.27, 0.92)
    }
    for (const x of [23, 171, 437]) {
        timber(a, g, x, 141, 67, 47, m.dark)
        for (let i = 0; i < 5; i++) timber(a, g, x + 2 + 13 * i, 142, 12, 44, m.wood)
        for (let k = 0; k < 2; k++) timber(a, g, x, 141 + k * 39, 67, 6, m.edge)
        g.line(x, 182, x + 61, 141, m.wood, 6)
        g.line(x + 1, 181, x + 62, 141, m.edge, 1)
    }
    lightPatch(a, 66, 172, 131, 85, 4)
    for (let i = 0; i < 2; i++) sack(a, 37 + i * 34, 139, 18, i ? 'PERU' : 'JAVA')
    sack(a, 206, 137, 21, 'BLEND')
    sack(a, 145, 182, 22, 'DECAF')
    sack(a, 107, 184, 24, 'GUJI')
    load(a, 300, 23)
    sack(a, 414, 196, 27, 'JAVA')
    sack(a, 453, 218, 34, 'BLEND')
    for (let i = 0; i < 33; i++) {
        const x = r.int(345, 420),
            y = r.int(202, 231)
        g.oval(x, y, 2.4, 1.29, deep)
        g.line(x - 1, y - 0.4, x + 1, y + 0.2, mid, 0.48)
    }
    for (let i = 0; i < 6; i++) {
        const y = 203 + i * 9
        const end = view.u(220, (y - 89) / 52)
        timber(a, g, -7, y, end + 7, 9, mix(0xab5b39, m.wood, 0.51), false)
        g.poly(
            [
                [end, y],
                [end, y + 9],
                [end + 3.33, y + 9]
            ],
            0x632e25
        )
    }
    g.line(242, 203, 261, 256, mid, 2)
    g.line(246, 203, 266, 256, deep, 2)
    for (let j = 0; j < 3; j++) {
        const x = 72 + j * 62,
            y = 219 + (j % 2) * 13
        g.oval(x + 6, y + 3, 24, 5, p.ink)
        g.oval(x, y, 23, 6, p.glass)
        g.oval(x, y - 1, 21, 5, m.paper)
        g.ring(x + 12, y - 10, 6, m.paper, 3)
        turned(
            g,
            x,
            y - 17,
            [
                [0, 12],
                [10, 11, 0.26],
                [15, 8],
                [17, 7, -0.26]
            ],
            m.paper,
            m.wood,
            p.sun,
            0.26,
            0.41
        )
        g.oval(x, y - 17, 12, 4, p.sun)
        g.oval(x, y - 17, 11, 3, deep)
        arc(g, x, y - 17, 8, 2, mid, 0.21, 4.7, 0.84)
        g.animate('steam', x, y - 22, 22, p.sun)
    }
    greenery(a, g, 28, 225, 37)
    g.glow(215, 121, 153, p.sun, 0.19 * p.light)
    g.glow(410, 181, 138, p.ink, 0.52, 0.88)
}
