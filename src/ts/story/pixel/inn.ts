import { Artwork, mix, PI, sin, cos, abs, round, type Point } from './paints'
import { View } from './perspective'
import { arch } from './masonry'
import { timber, ashlar, metal, lip } from './surface'
import { roomShell, windowBay, lightPatch, interior } from './room'
import { arc, turned } from './lathe'
import { table, chair } from './furniture'
import { bottles } from './indoor'
import { chandelier, taper } from './supper'
import { type } from './architecture'

const walnut = 0x663a2b,
    ochre = 0xb66e3c,
    brass = 0xe8ad65,
    gilt = 0xffdb8e
export function cask(a: Artwork, x: number, y: number, s: number, onEnd = true) {
    const { front: g, p } = a
    const wood = mix(walnut, p.ink, 0.22)
    if (onEnd) g.oval(x, y + 1, 21 * s, 5 * s, p.ink)
    if (onEnd) {
        turned(
            g,
            x,
            y - 43 * s,
            [
                [0, 15 * s],
                [2 * s, 16 * s],
                [19 * s, 18 * s],
                [28 * s, 18 * s],
                [41 * s, 16 * s],
                [43 * s, 15 * s]
            ],
            ochre,
            p.ink,
            brass,
            0.22,
            0.42
        )
        for (let j = -3; j <= 3; j++) {
            const d = sin((j * PI) / 7)
            const v = y + 3 * s * cos((j * PI) / 7)
            g.path(
                [
                    [x + d * s * 15, v - 43 * s],
                    [x + d * 18 * s, v - 22 * s],
                    [x + d * 15 * s, v]
                ],
                wood,
                0.85 * s
            )
        }
        for (const [h, w] of [
            [2, 16],
            [10, 17.5],
            [33, 18],
            [40, 16.5]
        ]) {
            const v = y + s * (h - 43)
            turned(
                g,
                x,
                v,
                [
                    [0, w * s],
                    [s, w * s, 0.38],
                    [3 * s, w * s, -0.12]
                ],
                0x736260,
                p.ink,
                brass,
                0.21,
                0.41
            )
            for (let j = -1; j <= 1; j++) g.oval(x + j * 12 * s, v + (5 - j * j) * s * 0.85, s * 0.79, s * 0.62, brass)
        }
        g.oval(x, y - 43 * s, 16 * s, 4 * s, ochre)
        g.oval(x, y - 43 * s, 14.2 * s, 3.4 * s, wood)
    } else {
        const v = y - 17 * s
        g.oval(x, v, 17 * s, 17 * s, p.ink)
        g.oval(x, v, 16 * s, 16 * s, ochre)
        g.oval(x, v, 14 * s, 14 * s, walnut)
        for (let j = -2; j <= 2; j++) {
            const h = Math.sqrt(190 - 25 * j * j) * s
            g.line(x + j * 5 * s, v - h, x + j * 5 * s, v + h, wood, 1.6 * s)
            g.line(x + j * 5 * s + s, v - h, x + j * 5 * s + s, v + h, ochre, 0.55 * s)
        }
        arc(g, x, v, 17 * s, 17 * s, brass, 3.54, 5.38, s * 0.9)
        g.oval(x, v + 7 * s, 3 * s, 3 * s, p.ink)
        g.rect(x - s, v + 6 * s, s * 2, 6 * s, brass)
        g.span(x - 3 * s, v + 8 * s, 6 * s, gilt)
    }
}

function stein(a: Artwork, x: number, y: number, s: number, d = 1) {
    const { front: g, p, rng: r } = a
    g.oval(x, y + 3 * s, 12 * s, 2 * s, p.ink)
    for (let i = 0; i < 2; i++) g.ring(x + 9 * d * s, y - 8 * s, 5 * s, i ? ochre : p.ink, (3 - i) * s)
    turned(
        g,
        x,
        y - 19 * s,
        [
            [0, 8 * s],
            [1.6 * s, 8 * s, 0.6],
            [2 * s, 8 * s, -0.31],
            [15 * s, 8 * s],
            [16 * s, 8 * s, 0.53],
            [18 * s, 8 * s, -0.32],
            [19 * s, 8 * s]
        ],
        0xb37542,
        0x402028,
        0xffdc95,
        0.21,
        0.64
    )
    for (const k of [-1, 0, 1]) g.line(x + 4 * s * k, y - 14 * s, x + 4 * s * k, y - 2 * s, walnut, 0.64 * s)
    g.oval(x, y - 19 * s, 8 * s, 1.82 * s, gilt)
    for (let j = -3; j <= 3; j++)
        g.oval(x + j * 2 * s, y - s * (19 + r.unit() * 2), 2.4 * s, (1.8 + r.unit()) * s, j % 3 ? 0xffe7b0 : 0xffcc83)
    g.oval(x - 5 * s, y - 16 * s, 1.52 * s, 4 * s, 0xffe5a6)
    g.oval(x - 5 * s, y - 10 * s, 0.88 * s, 1.23 * s, gilt)
}

function horns(a: Artwork, x: number, y: number) {
    const { p, front: g } = a
    for (const d of [-1, 1]) {
        const u = (n: number) => x + d * n
        const branch: Point[] = [
            [x, y + 2],
            [u(14), y + 5],
            [u(32), y + 1],
            [u(41), y - 9],
            [u(43), y - 21]
        ]
        for (let i = 0; i < 4; i++) {
            const [u1, v1] = branch[i],
                [u2, v2] = branch[i + 1]
            g.line(u1, v1, u2, v2, p.ink, 5 - i * 0.9)
            g.line(u1, v1 - 1, u2, v2 - 1, ochre, 4 - i * 0.9)
            g.line(u1, v1 - 1, u2, v2 - 1, gilt, 1)
        }
        for (const [j, h] of [
            [8, 12],
            [21, 18],
            [32, 25]
        ]) {
            const v = y + 6 - j * 0.14
            g.poly(
                [
                    [u(j), v],
                    [u(j - 4), v - h * 0.53],
                    [u(j - 1), v - h],
                    [u(j), v - h * 0.44],
                    [u(j + 4), v]
                ],
                ochre
            )
            g.line(u(j - 4), v - h * 0.53, u(j - 1), v - h, gilt)
            if (j > 16) g.line(u(j - 2), v - h * 0.42, u(j - 10), v - h * 0.8, brass, 1.86)
        }
        g.poly(
            [
                [u(9), y + 16],
                [u(23), y + 11],
                [u(16), y + 20],
                [u(7), y + 22]
            ],
            ochre
        )
    }
    g.poly(
        [
            [x - 11, y + 6],
            [x, y + 1],
            [x + 11, y + 6],
            [x + 9, y + 19],
            [x + 5, y + 31],
            [x - 5, y + 31],
            [x - 9, y + 17]
        ],
        walnut
    )
    g.poly(
        [
            [x - 9, y + 7],
            [x - 2, y + 4],
            [x + 6, y + 5],
            [x - 2, y + 18],
            [x - 4, y + 26]
        ],
        ochre
    )
    for (const d of [-1, 1]) {
        g.oval(x + 6 * d, y + 14, 2.42, 2, p.ink)
        g.dot(x + 6 * d, y + 13, gilt)
        g.line(x + 2 * d, y + 10, x + 8 * d, y + 8, 0xcb8149, 1.79)
    }
    g.oval(x, y + 27, 5, 4, brass)
    g.oval(x, y + 25, 3.5, 2, p.ink)
}

function hearth(a: Artwork, x: number) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    const stone = mix(p.stone, 0x975943, 0.52)
    ashlar(g, x - 61, -6, 122, 99, stone, p.ink, brass, 11)
    ashlar(g, x - 80, 67, 160, 106, stone, p.ink, brass, 13)
    for (const d of [-1, 1]) {
        timber(a, g, x + d * 62 - 3, 0, 7, 66, m.dark)
        g.line(x + d * 62, 8, x + d * 13, 36, m.dark, 6)
        g.line(x + d * 62, 8, x + d * 13, 36, walnut, 3)
    }
    timber(a, g, x - 90, 60, 180, 10, walnut)
    g.span(x - 89, 60, 178, ochre)
    lip(a, g, x - 81, 70, 161, 18, 0.83)
    for (const k of [-4, -3, 3, 4]) taper(a, x + 18 * k, 59, k % 2 ? 1.26 : 1.69)
    g.oval(x, 30, 27, 26, p.ink)
    g.oval(x, 30, 24, 24, walnut)
    g.oval(x, 30, 21, 22, m.dark)
    g.ring(x, 30, 24, ochre, 1.3)
    horns(a, x, 25)
    arch(g, x, 169, 51, 81, 13, 0x693d37, 0xe39e5e, p.ink, p.ink)
    g.fade(x - 50, 137, 101, 31, p.ink, 0xa33118)
    g.glow(x, 159, 67, 0xed5516, 0.83, 1.14)
    for (let j = 0; j < 7; j++) {
        const y = 116 + j * 7
        const edge = j < 3 ? 41 + j * 3.33 : 48
        for (let d = -1; d <= 1; d += 2) g.span(x + d * edge - (d > 0 ? 19 : 0), y, 15, 0x79302a)
    }
    g.rect(x - 49, 106, 99, 3, p.ink)
    for (let j = 106; j < 133; j += 4) g.ring(x, j, 2.35, p.ink, 1.6)
    for (let i = 0; i < 27; i++) {
        const u = r.int(-44, 44),
            y = r.int(157, 165)
        g.oval(x + u, y, r.int(2, 5), 2, r.one([p.ink, 0xff7143, 0xb85223]))
    }
    for (const d of [-1, 1]) {
        g.line(x + d * 41, 158, x - d * 13, 149, 0x281827, 7)
        g.line(x + d * 41, 158, x - d * 13, 149, 0xeb6025, 1.5)
        g.line(x + d * 41, 162, x - d * 13, 153, 0x5a2a25, 2.4)
        g.oval(x + d * 42, 161, 4, 4, 0x8e4428)
        g.oval(x + d * 42, 161, 3, 3, m.dark)
    }
    for (const k of [-26, 27, 7, -12]) g.animate('fire', x + k, 155, abs(k) > 20 ? 23 : k < 0 ? 41 : 36, p.gold)
    g.animate('motes', x, 114, 82, 0xffc75f, 40)
    for (let j = -3; j <= 3; j++) {
        const u = x + 21 * j
        ashlar(g, u - 10, 167, 21, 10, stone, p.ink, m.edge, 11)
        g.span(u - 10, 167, 20, 0xf7aa5d)
    }
    g.glow(x, 149, 128, 0xff680e, 0.46, 0.91)
    g.glow(x, 173, 95, 0xff8d37, 0.49, 0.38)
    g.glow(x, 60, 51, 0xf5933b, 0.26, 0.9)
}

function rafters(a: Artwork) {
    const { front: g, p } = a,
        m = interior(a)
    for (let j = 0; j < 17; j++) timber(a, g, j * 31, 0, 31, 24, j % 2 ? m.dark : m.wood)
    for (const x of [30, 201, 383, 466]) {
        timber(a, g, x, 0, 13, 184, walnut)
        for (const y of [27, 44, 158]) {
            metal(a, g, x - 1, y, 15, 7, p.dark)
            for (const d of [2, 8]) g.oval(x + d, y + 3, 1.3, 1.3, brass)
        }
        for (const d of [-1, 1]) {
            g.line(x + 1, 92, x + d * 63, 15, m.dark, 11)
            for (let k = 0; k < 4; k++)
                g.line(x + k * 2.4, 93, x + k * 2.4 + d * 63, 17, [walnut, m.wood, walnut, m.dark][k], 1.57)
        }
    }
    timber(a, g, 0, 14, 512, 15, walnut)
    lip(a, g, 0, 29, 512, 12, 0.61)
}

export function tavern(a: Artwork) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    const view = new View(286, 87, 171)
    roomShell(a, { side: 41, roof: 22, brick: true, wall: m.wood, outside: 'woods', view })
    windowBay(a, 77, 48, 94, 101, 2, true)
    for (let x = 80; x < 168; x += 10) {
        for (let y = 50; y < 137; y += 14) {
            g.line(x, y, x + 8, y + 12, m.dark, 0.75)
            g.line(x, y + 12, x + 8, y, m.dark, 0.75)
        }
    }
    rafters(a)
    for (let j = 0; j < 3; j++) {
        const y = 72 + 32 * j
        bottles(a, g, 394, y, 72, 25)
        timber(a, g, 388, y, 85, 7, walnut)
        lip(a, g, 389, y + 6, 78, 8)
    }
    lightPatch(a, 60, 171, 132, 77, 4, 0.54)
    hearth(a, 295)
    for (const x of [26, 77, 127]) {
        cask(a, x, 161, 1.3, false)
        if (x < 100) cask(a, x + 25, 119, 1.2, false)
    }
    chandelier(a, 176, 47, 1.06, false)
    table(a, g, 2, 213, 199, 64, 16)
    for (let i = 0; i < 13; i++) timber(a, g, 1 + i * 15.4, 155, 15, 56, i % 2 ? m.wood : walnut)
    timber(a, g, 0, 151, 204, 7, walnut)
    lip(a, g, 1, 157, 200, 28, 0.81)
    bottles(a, g, 31, 143, 62, 31)
    for (const x of [113, 147]) stein(a, x, 145, 1.3)
    taper(a, 182, 143, 2.3)
    cask(a, 212, 206, 0.96)
    cask(a, 430, 201, 1.44)
    cask(a, 472, 218, 1.29)
    for (const x of [23, 96, 150]) {
        chair(a, g, x, 241, 38, m.wood)
        g.glow(x, 182, 66, 0xff9128, 0.21)
    }
    const back = table(a, g, 145, 313, 347, 72, 52).rear
    g.glow(296, 221, 132, 0xff9439, 0.38, 0.53)
    for (let k = 0; k < 6; k++) {
        const v = back + k * 8.72
        const f = (v - view.y) / (241 - view.y),
            u = view.u(146, f)
        const edge = view.u(487, f)
        timber(a, g, u, v, edge - u, 8.91, mix(0xa8603b, walnut, r.unit()))
        for (let i = 0; i < 45; i++) {
            const cx = r.int(u + 11, edge - 17),
                cy = v + r.unit() * 8
            g.line(cx, cy, cx + r.int(2, 17), cy - 0.26, mix(m.wood, ochre, r.unit()), 0.54)
        }
    }
    g.oval(314, 223, 47, 11, m.dark)
    g.oval(314, 220, 47, 10, ochre)
    g.oval(314, 220, 42, 8, m.wood)
    for (const [x, y] of [
        [301, 216],
        [331, 219],
        [311, 222]
    ]) {
        g.oval(x, y, 16, 7, m.dark)
        g.oval(x, y - 3, 16, 8, 0xaa5326)
        g.oval(x - 1, y - 5, 14, 5, 0xdb8547)
        for (const u of [-6, 0, 6]) g.line(x + u - 2, y - 9, x + u + 3, y - 5, 0xffc467, 2)
        g.flecks(r, x - 12, y - 8, 23, 6, 41, p.sun, 0.51, 1)
    }
    for (const [x, y, s, d] of [
        [250, 221, 1.93, -1],
        [377, 231, 2.11, 1],
        [422, 199, 1.03, 1]
    ])
        stein(a, x, y, s, d)
    g.glow(281, 190, 108, 0xff9b36, 0.32, 0.42)
    taper(a, 202, 222, 3.13)
    g.glow(293, 115, 96, 0xff8832, 0.22, 0.9)
    for (const x of [49, 477]) g.glow(x, 147, 183, p.ink, 0.48, 1.16)
}

function notice(a: Artwork, x: number, y: number, w: number, h: number, kind: number) {
    const { front: g, p, rng: r } = a
    const ink = 0x5b2e28,
        cx = x + w * 0.5
    const paper = mix(0xf2d696, 0x8b4a2c, 0.13 + r.unit() * 0.39)
    const slope = (r.unit() - 0.5) * 0.24
    for (let j = 0; j < h; j++) {
        const u = x + (j - h / 2) * slope
        const c = mix(paper, walnut, 0.09 * cos(j * 0.46) + 0.11 * sin(j * 0.42))
        g.span(u + 1, y + j + 2, w + 1, p.ink)
        g.span(u, y + j, w, c)
        g.shade(u, y + j, gilt, 0.68)
    }
    g.flecks(r, x + 2, y + 3, w - 6, h - 5, 37, ink, 0.26, 1)
    g.oval(cx, y + 1, 1.6, 1.6, p.ink)
    g.dot(cx - 0.5, y + 0.5, brass)
    const q = y + h * 0.35
    if (kind % 4 === 0) {
        // A destination sketched on a stained map.
        for (const j of [-1, 0, 1]) {
            const u = cx + j * 4,
                v = q + abs(j) * 2
            g.path(
                [
                    [u - 3, v + 1],
                    [u - 0.5, v - 5],
                    [u + 3, v + 1]
                ],
                ink,
                0.85
            )
        }
        for (let i = 0; i < 11; i++) g.shade(cx - 6 + i, q + 1 + sin(i * 0.64) * 1.77, 0x323353, 0.75)
        g.line(cx + 2, q + 2, cx + 6, q + 6, 0x9d2520, 1.1)
        g.line(cx + 2, q + 6, cx + 6, q + 2, 0x9d2520, 1.1)
    } else if (kind % 4 === 1) {
        g.oval(cx, q - 2, w * 0.154, h * 0.12, ink)
        g.poly(
            [
                [cx - 7, q + 4],
                [cx - 5, q + 1],
                [cx - 1, q],
                [cx + 5, q + 1],
                [cx + 7, q + 4]
            ],
            ink
        )
        g.oval(cx, q - 1, w * 0.09, h * 0.061, paper)
        for (let j = 0; j < 2; j++) g.dot(cx - 1.4 + 2.8 * j, q - 1.6, ink)
    } else if (kind % 4 === 2) {
        // Winged monster, horns and two points of light.
        for (const d of [-1, 1]) {
            g.poly(
                [
                    [cx, q],
                    [cx + 3 * d, q - 3],
                    [cx + 8 * d, q - 5],
                    [cx + 6 * d, q + 2],
                    [cx + 5 * d, q],
                    [cx + 2 * d, q + 3]
                ],
                ink
            )
            g.line(cx, q, cx + 3 * d, q - 6, ink)
        }
        g.oval(cx, q + 1, 3.3, 4, ink)
        g.span(cx - 2, q, 1.3, gilt)
        g.span(cx + 1, q, 1.3, gilt)
    } else {
        g.ring(cx, q, 5, ink, 0.9)
        g.path(
            [
                [cx, q - 6],
                [cx + 4, q + 2],
                [cx - 4, q + 2],
                [cx, q - 6]
            ],
            ink,
            0.94
        )
        g.oval(cx, q, 0.85, 0.85, ink)
    }
    if (h > 30) g.span(cx - w * 0.26, y + 4, w * 0.52, ink)
    for (let j = h * 0.59; j < h - 4; j += 2.7) {
        const u = x + (j - h / 2) * slope + 2.5
        const end = r.int(7, w - 6)
        g.line(u, y + j, u + end, y + j, ink, r.unit() * 0.64 + 0.34)
        if (end > 10) g.dot(u + r.int(4, 9), y + j, paper)
    }
    if (kind % 3 !== 2) {
        const u = x + w - 5 + h * 0.42 * slope
        g.poly(
            [
                [u - 3, y + h - 5],
                [u + 3, y + h - 5],
                [u + 3, y + h + 3],
                [u, y + h],
                [u - 3, y + h + 3]
            ],
            0x832629
        )
        g.oval(u, y + h - 5, 3.1, 3.1, 0x7c1f29)
        g.ring(u, y + h - 5, 2.1, 0xde4b2b)
        g.dot(u, y + h - 6, gilt)
    }
}
function pennant(a: Artwork, x: number, y: number, s: number) {
    const { front: g, p } = a
    const w = 16 * s
    for (let j = -w; j < w; j++) {
        const f = j / w,
            v = y + s * (61 - abs(f) * 10)
        const c = mix(0x1c7270, p.ink, 0.42 + 0.33 * sin(f * 11))
        g.fade(x + j, y, 1, v - y, mix(c, p.ink, 0.38), c)
        g.rect(x + j, v - 4, 1, 1.6, brass)
    }
    for (const d of [-1, 1]) {
        g.line(x + d * (w - 2 * s), y, x + d * (w - 2 * s), y + 49 * s, brass, s)
        g.line(x + d * (w - 4 * s), y, x + d * (w - 4 * s), y + 46 * s, brass, s * 0.51)
    }
    g.line(x - w * 1.25, y, x + w * 1.25, y, walnut, 3 * s)
    g.line(x - w * 1.25, y, x + w * 1.25, y, brass, s)
    g.ring(x, y + 25 * s, 9 * s, brass, s * 0.82)
    g.poly(
        [
            [x, y + 10 * s],
            [x + 3 * s, y + 22 * s],
            [x + 11 * s, y + 25 * s],
            [x + 3 * s, y + 28 * s],
            [x, y + 39 * s],
            [x - 3 * s, y + 28 * s],
            [x - 11 * s, y + 25 * s],
            [x - 3 * s, y + 22 * s]
        ],
        gilt
    )
    g.oval(x, y + 25 * s, 2.3 * s, 2.3 * s, p.dark)
}
function desk(a: Artwork) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    table(a, g, 94, 245, 318, 65, 44)
    for (let i = 0; i < 13; i++) {
        const u = 95 + i * 24.4
        timber(a, g, u, 187, 24, 58, mix(walnut, m.wood, r.unit() * 0.68))
        g.rect(u + 2, 192, 18, 41, m.dark)
        timber(a, g, u + 4, 193, 15, 39, walnut)
        g.path(
            [
                [u + 11, 194],
                [u + 18, 212],
                [u + 11, 231],
                [u + 6, 212],
                [u + 11, 194]
            ],
            ochre
        )
    }
    timber(a, g, 92, 179, 322, 9, walnut)
    timber(a, g, 92, 235, 322, 10, walnut)
    lip(a, g, 96, 188, 316, 12)
    for (let i = 0; i < 7; i++) {
        const u = 115 + 44 * i
        g.oval(u, 183, 1.85, 1.85, p.ink)
        g.dot(u - 0.6, 182, brass)
    }
    g.poly(
        [
            [213, 179],
            [285, 179],
            [285, 231],
            [250, 255],
            [213, 231]
        ],
        0x18454d
    )
    for (let k = -35; k < 35; k++) {
        const t = k / 35,
            h = 71 - abs(t) * 22
        const c = mix(0x23706e, 0x0a2030, 0.41 + 0.23 * cos(t * 7) + 0.23 * sin(t * 14))
        g.fade(249 + k, 179, 1, h, mix(c, p.ink, 0.6), c)
        g.flecks(r, 249 + k, 181, 1, round(h) - 5, 2, p.sun, 0.16, 1)
    }
    g.path(
        [
            [216, 179],
            [216, 229],
            [250, 251],
            [282, 229],
            [282, 179]
        ],
        brass,
        2
    )
    for (const d of [-1, 1]) {
        const x = 249 + d * 9
        g.line(x, 216, 249 + d * 22, 193, brass, 2)
        g.poly(
            [
                [249 + d * 4, 207],
                [249 + d * 26, 193],
                [249 + d * 21, 204],
                [249 + d * 14, 205],
                [249 + d * 17, 210],
                [249 + d * 6, 218]
            ],
            ochre
        )
    }
    g.ring(249, 212, 15, gilt, 2)
    g.line(249, 189, 249, 236, gilt, 2.31)
    g.path(
        [
            [236, 210],
            [250, 199],
            [262, 210],
            [250, 224],
            [236, 210]
        ],
        brass,
        1.41
    )
    // Laid-open ledger with curled pages.
    g.poly(
        [
            [208, 173],
            [219, 153],
            [270, 152],
            [280, 174],
            [249, 177]
        ],
        p.ink
    )
    for (const d of [-1, 1]) {
        g.poly(
            [
                [246, 155],
                [246 + 22 * d, 150],
                [246 + 32 * d, 171],
                [246, 174]
            ],
            0x95492b
        )
        g.poly(
            [
                [246, 154],
                [246 + 22 * d, 149],
                [246 + 30 * d, 169],
                [246, 173]
            ],
            0xf5d18f
        )
        for (let i = 0; i < 7; i++) {
            const u = 246 + d * (5 + i * 0.2),
                v = 155 + i * 2.34
            g.line(u, v, u + d * r.int(8, 17), v - 1.7, walnut, 0.65)
        }
    }
    g.line(246, 154, 246, 173, walnut)
    g.line(251, 154, 255, 178, 0xa12828, 1.6)
    g.oval(292, 172, 10, 2, p.ink)
    turned(
        g,
        291,
        160,
        [
            [0, 4],
            [2, 5, 0.43],
            [5, 7],
            [10, 7, -0.35]
        ],
        0x363242,
        p.ink,
        brass,
        0.35
    )
    g.poly(
        [
            [295, 151],
            [295, 139],
            [303, 123],
            [314, 113],
            [310, 130],
            [305, 139]
        ],
        m.paper
    )
    for (let i = 0; i < 12; i++)
        g.line(296 + i, 148 - 2 * i, 294 + i * 1.27, 141 - 2 * i, i % 2 ? gilt : 0xcd9658, 0.65)
    g.line(291, 162, 312, 117, brass, 1.3)
    g.oval(191, 170, 17, 3, p.ink)
    g.oval(191, 168, 15, 3, 0x92472c)
    turned(
        g,
        191,
        154,
        [
            [0, 4],
            [2, 8, 0.28],
            [9, 11],
            [12, 14, 0.26]
        ],
        ochre,
        p.ink,
        gilt,
        0.26
    )
    g.oval(191, 153, 2.2, 2.2, gilt)
    for (let i = 0; i < 4; i++) {
        const u = 335 + r.int(-5, 5),
            v = 165 - i * 5
        g.rect(u, v, 34, 6, m.dark)
        g.rect(u + 3, v + 1, 31, 4, 0xd4a165)
        g.rect(u - 2, v, 5, 6, i % 2 ? 0x842930 : 0x1e5551)
    }
    taper(a, 349, 148, 1.76)
    taper(a, 126, 164, 2.22)
}

export function guild(a: Artwork) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    const view = new View(245, 86, 166)
    roomShell(a, {
        floor: 'wood',
        side: 35,
        view,
        brick: true,
        roof: 19,
        wall: mix(p.stone, walnut, 0.57),
        outside: 'valley'
    })
    for (const x of [50, 374]) windowBay(a, x, 40, 84, 99, 2)
    rafters(a)
    timber(a, g, 154, 43, 194, 100, m.dark)
    for (let j = 0; j < 12; j++) timber(a, g, 160 + j * 15, 47, 15, 90, j % 2 ? walnut : 0x552e24)
    for (let j = 0; j < 4; j++) {
        const y = 44 - j
        timber(a, g, 154 - j * 4, y, 194 + 8 * j, 7, m.wood)
    }
    for (const y of [43, 132]) {
        timber(a, g, 151, y, 202, 8, walnut)
        g.span(152, y, 201, ochre)
    }
    for (const x of [155, 345]) {
        timber(a, g, x - 5, 31, 12, 117, walnut)
        for (const v of [37, 124]) {
            metal(a, g, x - 6, v, 14, 12, m.dark)
            g.oval(x, v + 5, 2.21, 2.21, brass)
            g.dot(x - 1, v + 4, p.sun)
        }
    }
    lip(a, g, 161, 51, 179, 12, 0.54)
    for (let j = 0; j < 2; j++) {
        for (let i = 0; i < 6; i++) {
            const x = 165 + i * 28.5,
                y = 56 + j * 38
            notice(a, x + r.int(0, 3), y + r.int(-3, 4), r.int(20, 26), r.int(26, 34), i + j * 7)
        }
    }
    for (const x of [128, 376]) pennant(a, x, 24, 1.86)
    for (const x of [13, 491]) chandelier(a, x, 44, 1.01, false)
    timber(a, g, 190, 17, 120, 26, walnut)
    timber(a, g, 193, 20, 114, 20, m.dark)
    type(g, 'GUILD', 221, 23, gilt, 2)
    for (const d of [-1, 1]) {
        const x = 250 + 44 * d
        g.ring(x, 30, 7, brass)
        g.line(x - 6, 30, x + 6, 30, gilt)
        g.line(x, 24, x, 36, gilt)
    }
    lightPatch(a, 42, 166, 104, 90, 2, 0.69)
    for (const d of [-1, 1]) {
        const x = 247 + d * 127
        for (let j = 0; j < 14; j++) {
            const u = x + d * j * 9
            timber(a, g, u, 163 + j * 5, 13, 51, m.dark)
            timber(a, g, u, 162 + j * 5, 14, 5, walnut)
        }
    }
    desk(a)
    for (const x of [72, 439]) {
        for (const d of [-1, 1]) {
            const u = x + 18 * d
            g.line(u, 118, x - 16 * d, 204, p.ink, 5)
            g.line(u, 118, x - 16 * d, 204, ochre, 2)
            g.poly(
                [
                    [u + 14 * d, 88],
                    [u + 14 * d, 114],
                    [u + 5 * d, 126],
                    [u - 8 * d, 110]
                ],
                p.glass
            )
            g.poly(
                [
                    [u + 14 * d, 88],
                    [u + 14 * d, 114],
                    [u + 5 * d, 126],
                    [u + 3 * d, 115]
                ],
                p.stone
            )
            g.line(u + 14 * d, 88, u + 4 * d, 123, p.sun, 0.72)
        }
        g.oval(x, 167, 32, 41, m.dark)
        g.oval(x, 165, 30, 39, ochre)
        g.oval(x, 165, 27, 36, m.wood)
        g.oval(x, 165, 24, 33, 0x194049)
        for (let j = 0; j < 16; j++) {
            const t = (j * PI) / 8
            g.oval(x + sin(t) * 28, 165 + cos(t) * 37, 1.13, 1.13, gilt)
        }
        for (const d of [-1, 1]) {
            g.line(x + d * 14, 145, x - d * 14, 185, brass, 3)
        }
        g.oval(x, 165, 9, 10, 0x743723)
        g.oval(x - 2, 163, 7, 8, ochre)
        g.glow(x - 4, 160, 10, p.sun, 0.72)
    }
    for (const x of [36, 466]) cask(a, x, 233, 1.47)
    g.glow(202, 99, 129, 0xffb74e, 0.22, 0.93)
    g.glow(349, 119, 51, 0xffa52f, 0.39)
    g.glow(127, 134, 52, 0xffa550, 0.43)
}
