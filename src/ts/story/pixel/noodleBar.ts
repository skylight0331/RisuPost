import { Artwork, mix, PI, sin, cos } from './paints'
import { timber, metal, lip } from './surface'
import { interior, roomShell, windowBay, lightPatch } from './room'
import { type } from './architecture'
import { bottles } from './indoor'
import { View } from './perspective'
import { arc, turned } from './lathe'

function pot(a: Artwork, x: number, y: number, r: number, h: number, lid: boolean) {
    const { front: g, p } = a
    g.oval(x, y + h + 3, r + 8, 3, p.ink)
    g.oval(x, y + h + 1, r + 2, 2, 0x3574a7)
    for (const d of [-1, 1]) {
        const u = x + r * d
        g.path(
            [
                [u, y + 3],
                [u + d * 6, y + 3],
                [u + d * 5, y + 7],
                [u, y + 8]
            ],
            p.ink,
            2
        )
        g.line(u, y + 3, u + d * 6, y + 3, p.glass)
    }
    turned(
        g,
        x,
        y,
        [
            [0, r + 1],
            [2, r, 0.3],
            [3, r, -0.3],
            [h - 2, r],
            [h, r - 1, -0.3]
        ],
        0x91a2a8,
        0x2c3042,
        0xfff4d4,
        0.075
    )
    g.oval(x, y, r + 1, 2, 0xf6dda5)
    g.oval(x, y, r - 1, 1, lid ? 0x788197 : p.ink)
    if (lid) {
        g.oval(x, y - 2, r - 4, 2, p.glass)
        g.rect(x - 4, y - 6, 8, 4, p.ink)
        g.span(x - 2, y - 6, 3, p.sun)
    } else {
        g.line(x - 4, y, x + 7, y - 20, 0x5e3435, 2)
        g.line(x - 4, y, x + 7, y - 20, p.gold)
    }
    g.animate('steam', x + (lid ? r - 3 : 0), y - 1, 21, p.sun)
}
function bowl(a: Artwork, x: number, y: number, s = 1) {
    const { front: g, p, rng: r } = a
    const ellipse = (u: number, v: number, w: number, h: number, c: number) =>
        g.oval(x + s * u, y + s * v, w * s, h * s, c)
    ellipse(4, 23, 43, 9, 0x451e22)
    ellipse(1, 23, 31, 7, p.ink)
    for (const [h, r0, r1, c] of [
        [27, 15, 3, 0x462737],
        [24, 15, 5, 0xb15e43],
        [23, 16, 5, 0xffdd98]
    ]) {
        ellipse(0, h, r0, r1, c)
    }
    const body = 0xffecd3
    turned(
        g,
        x,
        y,
        [
            [0, 36],
            [3 * s, 35, 0.4],
            [5 * s, 34, -0.26],
            [11 * s, 31, 0.34],
            [16 * s, 27, 0.28],
            [21 * s, 21, 0.21],
            [24 * s, 15, -0.13]
        ].map(([v, w, d]) => [v, w * s, d]),
        body,
        0x95746a,
        0xfffbe7,
        0.29,
        0.48
    )
    for (let i = 0; i < 3; i++)
        arc(
            g,
            x,
            y + s * (1 + i * 1.9),
            s * (35 - i * 0.5),
            s * 10,
            0x9c2e32,
            0.04,
            PI - 0.05,
            i === 1 ? 1.2 * s : 0.57 * s
        )
    for (let i = 0; i <= 10; i++) {
        const t = (PI * (i + 0.5)) / 11
        const u = x + cos(t) * 29 * s,
            v = y + (9 + sin(t) * 8) * s
        g.path(
            [
                [u - s * 1.15, v],
                [u, v - 1.9 * s],
                [u + s * 1.15, v],
                [u, v + s * 1.9],
                [u - s * 1.15, v]
            ],
            0xa62d36,
            0.85
        )
    }
    ellipse(0, 0, 36, 11, 0xfff2cd)
    ellipse(0, 0, 34, 9.5, 0x9d4031)
    ellipse(0, 0.4, 33, 9, 0xcf772c)
    for (let i = 0; i < 32; i++) {
        const t = r.unit() * PI * 2,
            f = r.unit() * 0.9
        const u = cos(t) * 30 * f,
            v = sin(t) * 7 * f
        arc(
            g,
            x + u * s,
            y + v * s,
            r.int(3, 7) * s,
            1.6 * s,
            i % 4 ? 0xffd36c : 0x97512b,
            r.unit() * PI,
            PI * (1.15 + r.unit()),
            0.7 * s
        )
    }
    for (let i = 0; i < 3; i++) {
        const u = x + s * (1 + 7 * i),
            v = y - s * (6 - i * 0.9)
        const d = s * (i * 3.6 - 3.9)
        g.poly(
            [
                [u, v],
                [u + d, v - 17 * s],
                [u + d + 9 * s, v - 16 * s],
                [u + 9 * s, v + 2 * s]
            ],
            0x1c2c27
        )
        g.line(u + d, v - 16 * s, u + 8 * s + d, v - 15 * s, 0x80845a, 0.76)
        for (let j = 0; j < 6; j++) {
            const t = r.unit() * 0.8
            g.line(
                u + d * t + s * j,
                v - 16 * t * s,
                u + d * (t + 0.16) + s * j,
                v - (t + 0.16) * 16 * s,
                j % 2 ? 0x586347 : 0x424a35,
                0.84
            )
        }
    }
    for (const [u, v] of [
        [-17, -6],
        [-9, -2]
    ]) {
        ellipse(u, v, 10, 6, 0x702c23)
        ellipse(u - 0.6, v - 1, 9.5, 5.7, 0xca643f)
        for (let i = 0; i < 2; i++)
            arc(g, x + s * u, y + s * (v - 1), (8 - i * 4) * s, (4.2 - i * 2) * s, 0xffb172, -1.5, 4, 0.94 * s)
        ellipse(u - 2, v - 2, 2, 1, 0xffda96)
    }
    for (const [u, v] of [
        [22, -3],
        [16, 1]
    ]) {
        ellipse(u, v, 8, 5, 0xa74a22)
        ellipse(u, v - 1, 8, 5.5, 0xfff3ce)
        ellipse(u - 0.5, v - 1.4, 4.5, 3.3, 0xdf660f)
        ellipse(u - 1, v - 2, 3.3, 2, 0xffad12)
        ellipse(u - 2, v - 2.5, 1.6, 0.7, 0xffffcf)
    }
    for (let i = 0; i < 23; i++) {
        const u = r.int(-4, 8),
            v = r.int(-4, 3)
        ellipse(u, v, 1.9, 1.16, i % 3 ? 0x396634 : 0x819323)
        ellipse(u - 0.2, v - 0.2, 1.06, 0.62, 0xd9e05e)
    }
    for (const u of [-10, 1, 13]) g.animate('steam', x + u * s, y - 3, 32 * s, 0xfff7dc)
}

function tare(a: Artwork, x: number, y: number) {
    const { front: g, p, rng: r } = a
    g.oval(x - 2, y + 3, 31, 6, 0x5d2223)
    for (let j = 0; j < 16; j++) {
        const u = x + 12 + r.int(-6, 6),
            d = r.int(-5, 6),
            v = y - r.int(37, 46)
        g.line(u, y - 10, u + d, v, r.one([0xf2b269, 0xa43928, 0xffcc86, 0x56242a]), 1.22)
        g.line(u + d, v, u + d, v + 2, p.ink)
    }
    turned(
        g,
        x + 12,
        y - 24,
        [
            [0, 9],
            [2, 9, 0.3],
            [4, 8, -0.61],
            [22, 7],
            [25, 6, -0.4]
        ],
        0xba3825,
        p.ink,
        0xffda91,
        0.23,
        0.72
    )
    for (let i = 0; i < 2; i++) {
        const u = x - 16 + i * 15,
            v = y - (i ? 16 : 24),
            h = i ? 16 : 24
        turned(
            g,
            u,
            v,
            [
                [0, 4],
                [3, 4, 0.2],
                [h / 2, 7],
                [h, 6]
            ],
            i ? 0xcc4f33 : 0x462023,
            p.ink,
            p.sun,
            0.26,
            0.67
        )
        g.oval(u, v, 5, 2, p.ink)
        g.oval(u, v - 1, 4, 2, i ? p.lit : 0xc53022)
        g.span(u - 2, v - 2, 3, p.sun)
        if (!i) g.line(u - 3, v + 2, u - 9, v - 1, 0x741b20, 2)
        g.rect(u - 3, y - 10, 7, 7, 0xffd490)
        g.rect(u - 1, y - 9, 2, 5, 0x5c2922)
    }
}

function noren(a: Artwork, x: number, y: number, width: number, height: number, index: number) {
    const { p, rng: r, front: g } = a
    const c = mix(0xcc3026, 0x530f23, 0.08 + p.light * 0.08),
        paper = 0xffe5ab
    const cy = y + height * 0.56,
        cx = x + width / 2
    for (let j = 0; j < width; j++) {
        const v = height + 1.6 * sin(j * 0.16 + index)
        const tone = 0.23 * sin(j * 0.32 + index) + 0.12 * sin(j * 0.47) + 0.1 * sin(j * 0.84 + 2)
        g.fade(x + j, y, 1, v, mix(0x520e25, c, 0.4 + tone), mix(c, 0x561428, 0.24 + tone))
        if (j % 3 === 0) g.shade(x + j, cy + 5, 0xe68451, 0.24)
        g.dot(x + j, y + v - 3, 0xde8046)
        g.shade(x + j, y + v - 2, 0x2b0c25, 0.55)
    }
    g.flecks(r, x + 1, y + 1, width - 3, height - 4, 76, p.sun, 0.13, 1)
    for (let i = 0; i < 4; i++) g.rect(x + 2 + (i * (width - 6)) / 3, y - 5, 4, 7, 0x9c2728)
    if (index % 3 === 1) {
        g.ring(cx, cy, 14, paper, 0.86)
        arc(g, cx, cy + 1, 9, 7, paper, 0, PI, 1.53)
        g.line(cx - 10, cy, cx + 10, cy, paper, 1.8)
        for (let k = -4; k < 6; k += 4)
            g.path(
                [
                    [cx + k, cy - 3],
                    [cx + k + 1.4, cy - 6],
                    [cx + k - 0.4, cy - 9]
                ],
                paper,
                1.4
            )
        g.span(cx - 3, cy + 8, 7, paper)
    } else {
        const d = index % 3 ? 1 : -1
        for (let i = 0; i < 3; i++) {
            g.path(
                [
                    [cx - d * 13, cy + 6 - i * 4],
                    [cx - d * 4, cy - 2 - i * 3],
                    [cx + d * 2, cy + 3 - i * 3],
                    [cx + d * 7, cy - i * 3],
                    [cx + d * 12, cy + 4 - i * 3]
                ],
                paper,
                1.06
            )
        }
        g.oval(cx + d * 7, cy - 8, 2.6, 2.6, paper)
        g.span(cx - 9, cy + 8, 20, paper)
    }
}
function paperLamp(a: Artwork, x: number, y: number, h: number) {
    const { front: g, p } = a
    const r = h * 0.36
    g.rect(x - 1, 0, 2, y, p.ink)
    g.oval(x, y + h * 0.5, r + 1, h * 0.5, 0x68212c)
    for (let j = 0; j < 2; j++) {
        g.oval(x - j * 2, y + h * 0.48, r - j * 2 - 0.6, h * 0.5 - 1, j ? 0xffbd60 : 0xf27337)
    }
    g.glow(x - 2, y + h * 0.45, r, 0xfff0af, 1, 1.37)
    for (let i = 0; i < 13; i++) {
        const f = i / 14 + 0.05,
            w = r * Math.sqrt(1 - (2 * f - 1) ** 2)
        arc(g, x, y + f * h, w, 0.7, mix(0x7b2025, 0xffbd50, sin(PI * f) * 0.58), 0, PI, 0.54)
    }
    for (const v of [y - 1, y + h - 3]) {
        g.rect(x - r * 0.53, v, r * 1.06, 5, p.ink)
        g.span(x - r * 0.43, v + 1, r * 0.53, 0x835445)
    }
    g.glow(x, y + h * 0.39, h * 1.24, 0xff9e43, 0.38)
}

export function ramen(a: Artwork) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    const v = new View(208, 78, 175, 288)
    roomShell(a, { floor: 'tile', roof: 25, side: 40, wall: m.wood, view: v })
    windowBay(a, 45, 37, 96, 121, 3)
    for (const u of [39, 142, 421, 468]) timber(a, g, u, 0, 12, 184, m.dark)
    for (let i = 0; i < 8; i++) timber(a, g, 431 + 5 * i, 32, 4, 127, m.wood)
    for (let j = 0; j < 9; j++)
        for (let k = 0; k < 19; k++) {
            const x = 153 + k * 14,
                y = 39 + j * 10
            const tile = mix(p.shade, 0xaaa9a1, 0.46 + r.unit() * 0.32)
            g.rect(x, y, 14, 10, mix(0x8b7e6c, p.ink, 0.42))
            g.rect(x, y, 13, 9, tile)
            g.span(x, y, 13, mix(tile, p.sun, 0.27))
            g.span(x + 2, y + 2, 3, mix(tile, p.sun, 0.2))
        }
    g.poly(
        [
            [222, 23],
            [360, 23],
            [377, 64],
            [206, 64]
        ],
        0x575558
    )
    for (let k = 0; k < 10; k++) g.line(226 + k * 14, 24, 215 + k * 17, 62, mix(p.ink, 0xaca6a3, k / 15))
    metal(a, g, 202, 58, 181, 13, 0x6b7782, 4)
    g.rect(205, 70, 175, 6, p.ink)
    for (let i = 0; i < 52; i++) g.line(209 + 3.19 * i, 74, 212 + 3.19 * i, 71, 0x635355)
    for (const x of [234, 314]) {
        g.rect(x, 74, 39, 3, 0xffedb1)
        g.glow(x + 18, 80, 33, 0xffbf6a, 0.66, 0.7)
        g.animate('light', x + 18, 77, 11, 0xffc793)
    }
    for (const [x, w] of [
        [154, 53],
        [381, 39]
    ]) {
        for (let j = 0; j < 3; j++) {
            const y = 74 + j * 21
            timber(a, g, x, y, w, 4, 0x8d4333)
            lip(a, g, x, y + 4, w, 4)
            if (j === 0 || (j === 2 && x === 154)) bottles(a, g, x + 2, y, w - 3, 18)
            else
                for (let i = 0; i < 2; i++)
                    for (let k = 0; k < 4; k++) {
                        const u = x + (w * (i + 0.5)) / 2,
                            v = y - 4 - k * 3.4
                        g.poly(
                            [
                                [u - 8, v],
                                [u + 8, v],
                                [u + 4, v + 4],
                                [u - 5, v + 4]
                            ],
                            k % 2 ? m.paper : p.glass
                        )
                        g.span(u - 7, v + 1, 15, 0x724146)
                    }
        }
    }
    for (let i = 0; i < 9; i++) {
        const x = 212 + 13 * i,
            y = 77
        const h = r.int(7, 18)
        g.rect(x, y, 1, h, p.ink)
        g.ring(x + 0.4, y + h, 3.36, r.one([m.dark, m.wood, p.stone]), 1.67)
        g.span(x - 2, y + h - 2, 4, p.sun)
    }
    metal(a, g, 153, 118, 268, 28, 0x717681, 6)
    g.rect(203, 114, 176, 6, p.ink)
    g.span(205, 118, 172, m.paper)
    pot(a, 235, 96, 17, 16, true)
    pot(a, 278, 87, 16, 25, false)
    pot(a, 322, 92, 18, 20, true)
    pot(a, 362, 96, 11, 16, false)
    timber(a, g, 107, 119, 363, 17, 0x723631)
    timber(a, g, 101, 117, 377, 6, 0x9b5936)
    lip(a, g, 107, 123, 363, 9)
    for (let i = 0; i < 8; i++) {
        const x = 162 + 30 * i
        timber(a, g, x, 6, 26, 34, 0xca864e)
        g.rect(x + 4, 12, 2, 8, 0xab3322)
        for (let j = 0; j < 5; j++) {
            const w = r.int(3, 11)
            g.span(x + 12 - w / 2, 11 + 4 * j, w, 0x47212a)
            g.rect(x + 12, 10 + j * 4, 1, 3, m.dark)
        }
    }
    timber(a, g, 0, 4, 512, 9, 0x783632)
    for (let i = 0; i < 7; i++) noren(a, 125 + 47 * i, 11, 45, 46 + (i % 2 ? -2 : 1), i)
    for (let i = 0; i < 5; i++) {
        const u = 5 + 20 * i
        timber(a, g, u, 29, 18, 45, 0xc6844d)
        g.rect(u + 4, 33, 9, 3, 0xa72420)
        for (let j = 0; j < 7; j++) {
            const w = r.int(4, 11),
                h = 39 + 4 * j
            g.rect(u + 7, h, 2, 3, m.dark)
            g.span(u + 9 - w / 2, h + 1, w, m.dark)
        }
        g.span(u + 3, 70, 11, 0xffca7f)
    }
    for (const x of [104, 204, 363, 464]) paperLamp(a, x, x === 104 ? 33 : 23, x === 104 ? 54 : 43)
    type(g, 'OPEN', 68, 100, 0xffa35c, 1)
    g.glow(81, 100, 20, 0xf44532, 0.43)
    g.oval(215, 237, 152, 18, p.ink)
    // Broad front board and a projecting return on the left.
    timber(a, g, 92, 157, 420, 91, 0x441f26)
    for (let i = 0; i < 30; i++) timber(a, g, 92 + 14 * i, 158, 13, 83, m.wood)
    timber(a, g, 79, 176, 448, 9, 0x4c2523)
    for (let j = 0; j < 4; j++) {
        const far = 1 + j * 0.195,
            near = far + 0.2
        const u = v.u(129, far),
            u2 = v.u(129, near)
        const y = v.v(130, far),
            y2 = v.v(130, near)
        g.poly(v.plane(129, 523, 130, far, near), 0x713324)
        timber(a, g, u, y, 525 - u, y2 - y + 0.4, mix(0xb46a3b, 0xe4ad66, j * 0.17))
        g.poly(
            [
                [u, y],
                [u, y2],
                [u2, y2]
            ],
            0xa86236
        )
    }
    timber(a, g, 67, 171, 453, 11, 0x945332)
    lip(a, g, 74, 182, 442, 33, 0.88)
    lightPatch(a, 91, 130, 216, 42, 4, 1.14 * p.light)
    for (let j = 0; j < 3; j++) {
        const x = 147 + j * 138
        g.oval(x, 254, 49, 12, p.ink)
        turned(
            g,
            x,
            215,
            [
                [0, 8],
                [33, 7],
                [38, 26],
                [39, 26, 0.23]
            ],
            0x79858c,
            0x1a1c27,
            0xffe8b8
        )
        arc(g, x, 239, 22, 6, 0x929499, -PI, PI, 2)
        turned(
            g,
            x,
            205,
            [
                [0, 40],
                [7, 40, 0.2],
                [13, 39],
                [15, 37, -0.5],
                [16, 39, -0.25],
                [19, 36, -0.65]
            ],
            0xbc332b,
            0x320e23,
            0xffcb8a,
            0.25,
            0.54
        )
        g.oval(x, 205, 40, 10, 0xb0322a)
        g.oval(x + 3, 204, 35, 8, 0x973023)
        arc(g, x, 205, 39, 10, 0xff9862, 0.6, 2.95, 0.94)
        for (let i = 0; i < 13; i++) g.dot(x + 38 * cos((i * PI) / 12), 220 + sin((i * PI) / 12) * 9.45, 0xe2a460)
        g.glow(x, 165, 79, 0xff922a, 0.28, 0.84)
    }
    tare(a, 213, 146)
    tare(a, 399, 141)
    for (const u of [434, 469]) {
        g.oval(u + 3, 158, 16, 4, 0x64332b)
        turned(
            g,
            u,
            135,
            [
                [0, 10],
                [3, 10, -0.16],
                [4, 10, 0.39],
                [6, 10],
                [21, 8],
                [23, 7, -0.41]
            ],
            0x4d8a92,
            p.ink,
            p.glass,
            0.24
        )
        g.oval(u, 135, 10, 2.7, p.sun)
        g.oval(u, 135, 9, 2, 0x75652b)
        g.animate('steam', u, 131, 19, p.sun)
    }
    g.glow(194, 97, 211, p.sun, 0.32 * p.light, 1)
    g.glow(345, 41, 116, 0xe4452b, 0.26 * (1 - p.light), 0.94)
    for (const [x, s] of [
        [147, 0.78],
        [288, 1.12]
    ]) {
        g.oval(x + 53, 161, 5, 1, p.ink)
        g.oval(x + 53, 160, 5, 2, 0xffdc91)
        for (const d of [0, 3]) {
            g.line(x + 47 + d, 169, x + 61 + d, 136, 0x522325, 2)
            g.line(x + 47 + d, 169, x + 61 + d, 136, 0xf5ab60, 0.8)
        }
        bowl(a, x, 142, s)
    }
    g.glow(287, 128, 89, 0xffb04c, 0.12, 0.89)
    if (p.light > 0.35) {
        lightPatch(a, 115, 192, 137, 70, 3, 0.8 * p.light)
        g.glow(165, 92, 209, p.glass, 0.34 * p.light, 0.84)
    } else {
        g.glow(215, 207, 145, p.ink, 0.64 * (1 - p.light), 0.68)
        g.glow(324, 145, 71, 0xffab37, 0.24, 0.9)
    }
}
