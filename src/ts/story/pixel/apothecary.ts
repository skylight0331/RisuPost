import { Artwork, mix, PI, sin, cos, sqrt } from './paints'
import { View } from './perspective'
import { timber, metal, lip } from './surface'
import { roomShell, windowBay, interior, lightPatch } from './room'
import { arc, turned } from './lathe'
import { table, papers } from './furniture'
import { taper } from './supper'
import { type } from './architecture'
import { cask } from './inn'

const gold = 0xd39b51,
    brass = 0x986137,
    gleam = 0xffdb81
const walnut = 0x652e27
const hues = [0x4ccca3, 0x9b80ea, 0xcf587a, 0xdd842b, 0x398fce, 0x859337]

function glass(a: Artwork, x: number, y: number, s: number, c: number, variant: number) {
    const { front: g, p, rng: r } = a
    const color = mix(p.glass, c, 0.43),
        ink = mix(p.ink, c, 0.16)
    const v = y - 8 * s,
        h = variant % 2 ? 23 : 18,
        w = variant === 2 ? 6 : 8
    g.oval(x, y + s, s * w, 2 * s, p.ink)
    // Light reflected in the lip is the same colour as the serum.
    g.rect(x - 3 * s, y - h * s, 6 * s, (h - 10) * s, color)
    g.rect(x - 2 * s, y - h * s, 4 * s, (h - 10) * s, ink)
    g.rect(x - 4 * s, y - h * s, 8 * s, 2 * s, color)
    g.rect(x - 2 * s, y - (h + 2) * s, 4 * s, 3 * s, 0xc3793a)
    g.span(x - 2 * s, y - (h + 2) * s, 4 * s, gleam)
    if (variant === 1) {
        g.poly(
            [
                [x - 2.6 * s, y - 16 * s],
                [x + 2.6 * s, y - 16 * s],
                [x + w * s, y],
                [x - w * s, y]
            ],
            color
        )
        g.poly(
            [
                [x - 1.9 * s, y - 16 * s],
                [x + 1.9 * s, y - 16 * s],
                [x + (w - 1) * s, y - s],
                [x - (w - 1) * s, y - s]
            ],
            ink
        )
    } else {
        g.oval(x, v, w * s, 8 * s, color)
        g.oval(x, v, (w - 0.7) * s, 7.37 * s, ink)
    }
    for (let j = 0; j < 7; j++) {
        const u = variant === 1 ? 4 + j * 0.47 : (w - 0.8) * sqrt(1 - (j * j) / 55)
        g.rect(x - u * s, v + j * s, u * 2 * s, s + 0.11, mix(c, ink, 0.11 + 0.06 * j))
    }
    g.oval(x, v, (variant === 1 ? 4.3 : w - 0.8) * s, 1.26 * s, mix(c, p.sun, 0.26))
    for (let j = 0; j < 4; j++)
        g.oval(x + r.int(-2, 2) * s, v + r.unit() * 4 * s, s * 0.51, s * 0.56, mix(p.sun, c, 0.34))
    if (variant !== 1) arc(g, x, v, (w - 2) * s, s * 6, p.sun, 3.34, 4.46, 0.68 * s)
    else g.line(x - s, v - 7 * s, x - 5 * s, y - 3 * s, color, s * 0.8)
    g.oval(x - 2 * s, v - 5 * s, 0.92 * s, 0.81 * s, p.sun)
    g.span(x - 3 * s, v + 5 * s, s * 4, color)
    if (variant === 2) {
        g.rect(x - 4 * s, v - s, 8 * s, 5 * s, mix(gleam, c, 0.17))
        g.line(x - 2 * s, v + s, x + 2 * s, v + s, walnut, 0.61 * s)
    }
    g.glow(x, v, 12 * s, c, 0.24)
}
function distiller(a: Artwork, x: number, y: number) {
    const { front: g, p } = a
    const tube = (u: number, v: number, c: number) => {
        g.path(
            [
                [x - 12 + u, y - 43 + v],
                [x - 12 + u, y - 63 + v],
                [x + 8 + u, y - 75 + v],
                [x + 29 + u, y - 62 + v],
                [x + 47 + u, y - 62 + v],
                [x + 47 + u, y - 37 + v]
            ],
            c,
            2
        )
    }
    g.oval(x, y, 39, 5, p.ink)
    for (const d of [-1, 1]) {
        g.line(x + 26 * d, y - 1, x + 17 * d, y - 19, p.ink, 3)
        g.line(x + 26 * d, y - 1, x + 17 * d, y - 19, gold)
    }
    turned(
        g,
        x,
        y - 59,
        [
            [0, 7],
            [3, 7, 0.38],
            [18, 7],
            [24, 17, 0.09],
            [31, 23],
            [44, 23],
            [50, 16, -0.19],
            [53, 10, 0.21]
        ],
        0xbd6932,
        p.ink,
        gleam,
        0.16,
        0.87
    )
    for (const h of [-26, -13]) arc(g, x, y + h, 22, 3, brass, 0, PI, 2)
    for (let i = 0; i < 3; i++) tube(-1.5 * i, -i, [p.ink, brass, gleam][i])
    g.oval(x + 47, y - 54, 12, 11, 0x461e29)
    for (let j = 0; j < 5; j++) arc(g, x + 47, y - 64 + j * 5, 12, 3, j % 2 ? gleam : gold, -0.7, 2.9, 2.67)
    g.rect(x + 46, y - 42, 2, 7, gold)
    g.animate('drop', x + 47, y - 35, 17, 0x83f6d5)
    glass(a, x + 47, y, 1.24, 0x41c4af, 1)
    g.animate('steam', x - 3, y - 60, 20, p.sun)
    g.glow(x, y - 2, 23, 0xff961f, 0.47, 0.53)
}
function shelves(a: Artwork, x: number, y: number, w: number, n: number, magic: boolean) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    timber(a, g, x - 5, y - 6, w + 11, n * 31 + 8, m.dark)
    for (let i = 0; i < n; i++) {
        const v = y + 30 + i * 31
        g.fade(x, v - 30, w, 30, p.ink, mix(walnut, p.ink, 0.54))
        for (let u = x + 10; u < x + w - 6;) {
            const c = r.one(hues)
            if (magic || r.unit() < 0.26) {
                glass(a, u, v - 1, r.unit() * 0.27 + 0.76, c, r.int(0, 3))
            } else {
                const h = r.int(13, 21)
                turned(
                    g,
                    u,
                    v - h,
                    [
                        [0, 7],
                        [2, 7, 0.33],
                        [3, 6, -0.34],
                        [h - 3, 6],
                        [h - 1, 5, -0.35]
                    ],
                    mix(c, p.ink, 0.32),
                    p.ink,
                    gleam,
                    0.12,
                    0.42
                )
                g.rect(u - 4, v - 10, 8, 5, 0xffdf97)
                g.span(u - 2, v - 8, 5, walnut)
            }
            u += r.int(15, 25)
        }
        timber(a, g, x - 5, v, w + 11, 5, walnut)
        g.span(x, v, w, gold)
        lip(a, g, x, v + 5, w, 5)
    }
    for (const u of [x - 7, x + w]) {
        timber(a, g, u, y - 13, 8, n * 31 + 21, walnut)
        for (const v of [y - 16, y + n * 31]) metal(a, g, u - 1, v, 10, 5, brass)
    }
}

function orbital(a: Artwork, x: number, y: number) {
    const { front: g, p } = a
    g.oval(x, y, 62, 62, p.ink)
    g.oval(x, y, 57, 57, 0)
    for (let j = 0; j < 10; j++) {
        const t = (j * PI) / 5
        const rad = j % 2 ? 43 : 52
        g.path(
            [
                [x + cos(t - 0.64) * 56, y + sin(t - 0.64) * 56],
                [x + cos(t) * 23, y + sin(t) * 23],
                [x + cos(t + 0.64) * 56, y + sin(t + 0.64) * 56]
            ],
            0x302242,
            2
        )
        g.oval(x + cos(t) * rad, y + sin(t) * rad, 3.12, 3.12, j % 2 ? 0x9f5c4b : 0x43959d)
        g.oval(x + cos(t) * rad, y + sin(t) * rad, 1.3, 1.3, j % 2 ? gleam : p.mint)
    }
    for (const r of [22, 37, 56, 60]) g.ring(x, y, r, r % 2 ? p.ink : brass, r > 50 ? 1.43 : 0.8)
    for (let i = 0; i < 48; i++) {
        const t = (i * PI) / 24
        g.line(
            x + 50 * cos(t),
            y + 50 * sin(t),
            x + (i % 3 ? 52 : 54) * cos(t),
            y + (i % 3 ? 52 : 54) * sin(t),
            gold,
            1
        )
    }
    g.oval(x, y, 19, 19, p.ink)
    g.oval(x, y, 15, 15, gleam)
    g.oval(x + 6, y - 4, 14, 14, 0x302342)
    g.poly(
        [
            [x + 5, y - 9],
            [x + 7, y - 4],
            [x + 12, y - 2],
            [x + 7, y],
            [x + 5, y + 5],
            [x + 3, y],
            [x - 2, y - 2],
            [x + 3, y - 4]
        ],
        gleam
    )
    g.glow(x - 9, y + 3, 31, 0xffb758, 0.37)
    g.animate('light', x + 5, y, 8, 0xffcc71)
}

function cauldron(a: Artwork, x: number, y: number) {
    const { front: g, p } = a
    const body = 0x243449,
        liquid = 0x42ebbf
    g.oval(x, y + 2, 41, 10, p.ink)
    for (const d of [-1, 1]) {
        g.line(x + 16 * d, y - 11, x + 23 * d, y + 3, p.ink, 7)
        g.line(x + 16 * d, y - 10, x + 24 * d, y + 3, brass, 2)
        g.ring(x + 35 * d, y - 26, 8, p.ink, 4)
        arc(g, x + 35 * d, y - 26, 8, 8, brass, 3.27, 6.24, 2)
    }
    turned(
        g,
        x,
        y - 47,
        [
            [0, 33],
            [4, 33, 0.14],
            [8, 29, -0.28],
            [17, 36],
            [26, 37],
            [33, 35],
            [40, 28],
            [45, 17, -0.14],
            [46, 10, -0.31]
        ],
        body,
        p.ink,
        0x8dd2c4,
        0.27,
        0.39
    )
    arc(g, x, y - 43, 33, 9, liquid, 0.06, PI - 0.12, 1.73)
    arc(g, x, y - 40, 31, 8, gold, 0.11, PI - 0.07, 0.75)
    for (const v of [-23, -14]) arc(g, x, y + v, 34, 9, brass, 0.09, PI - 0.09, 1.4)
    for (let j = 1; j < 10; j++) {
        const t = (j * PI) / 10,
            u = x + cos(t) * 36,
            v = y - 17 + sin(t) * 8
        const m = sin(t) * 2.5
        g.poly(
            [
                [u - m, v],
                [u, v - 4],
                [u + m, v],
                [u, v + 4]
            ],
            gold
        )
        g.oval(u, v, m * 0.51, 1.26, j % 2 ? p.ink : liquid)
    }
    g.oval(x, y - 47, 33, 9, 0x3b6578)
    g.oval(x, y - 47, 31, 8, p.ink)
    g.oval(x, y - 46, 30, 7, 0x1ba589)
    for (let k = 0; k < 4; k++)
        arc(g, x, y - 46, 26 - k * 5, 6.8 - k * 1.35, k % 2 ? 0xbefca7 : liquid, k * 0.56, PI * 1.11 + k, 0.76)
    g.line(x + 11, y - 46, x + 31, y - 85, 0x371b34, 5)
    g.line(x + 11, y - 46, x + 31, y - 85, 0xac633d, 2)
    g.oval(x + 32, y - 86, 3.1, 3.1, brass)
    g.glow(x, y - 52, 50, liquid, 0.53, 0.86)
    g.glow(x, y - 45, 28, 0xacffd7, 0.57, 0.42)
    g.animate('brew', x, y - 46, 27, liquid)
    g.animate('steam', x - 9, y - 53, 66, 0x65fad6)
    g.animate('steam', x + 7, y - 55, 43, 0x7cfcd2)
}

function bundles(a: Artwork, x: number, y: number, w: number) {
    const { front: g, rng: r } = a
    timber(a, g, x, y, w, 6, 0x65382b)
    for (let i = 0; i < 5; i++) {
        const u = x + 9 + (i * (w - 20)) / 4,
            v = y + r.int(8, 25)
        g.line(u, y + 4, u, v, 0xb5926d)
        for (let j = 0; j < 7; j++) {
            const f = r.int(-7, 7)
            const t = v + r.int(7, 17)
            g.line(u, v, u + f, t, 0x60723b, 1.6)
            for (let k = 0; k < 4; k++) {
                g.oval(
                    u + f * (0.54 + 0.13 * k),
                    t + k - 4,
                    1.9,
                    2.98,
                    r.one(
                        i === 2
                            ? [0x534f3c, 0xb36532, 0xbd3730]
                            : i % 2
                              ? [0x6d8842, 0xb5a649, 0x517044]
                              : [0x795789, 0x8863b1, 0x865b8c]
                    )
                )
            }
        }
        g.span(u - 3, v + 1, 6, gold)
    }
}

export function alchemy(a: Artwork) {
    const { front: g, p } = a,
        m = interior(a)
    const view = new View(250, 95, 177)
    roomShell(a, {
        view,
        side: 46,
        roof: 18,
        brick: true,
        floor: 'stone',
        wall: mix(p.shade, walnut, 0.37),
        outside: 'valley'
    })
    for (const x of [32, 172, 330, 460]) timber(a, g, x, 0, 14, 182, m.wood)
    for (let j = 0; j < 2; j++) {
        const d = j ? 1 : -1
        timber(a, g, j ? 336 : 21, 18, 153, 8, walnut)
        g.line(252 + 80 * d, 67, 252 + 46 * d, 7, p.ink, 12)
        g.line(252 + 80 * d, 67, 252 + 46 * d, 7, walnut, 5)
    }
    orbital(a, 252, 75)
    shelves(a, 51, 34, 109, 4, true)
    shelves(a, 349, 35, 108, 4, true)
    bundles(a, 104, 14, 107)
    bundles(a, 310, 8, 98)
    lightPatch(a, 183, 175, 131, 75, 4, 0.55)
    for (const x of [79, 451]) cask(a, x, 200, 1.01)
    table(a, g, 37, 250, 432, 54, 71)
    timber(a, g, 88, 204, 320, 45, m.dark)
    for (const x of [91, 171, 251, 331]) {
        timber(a, g, x, 207, 75, 36, m.wood)
        for (let k = 0; k < 2; k++) {
            timber(a, g, x + 3, 208 + k * 16, 69, 15, m.dark)
            timber(a, g, x + 5, 210 + k * 16, 65, 10, walnut)
            arc(g, x + 37, 214 + 16 * k, 4, 3, brass, 0, PI, 1.43)
            for (const d of [-1, 1]) g.oval(x + 37 + d * 4, 214 + 16 * k, 1.25, 1.25, gold)
        }
    }
    lip(a, g, 89, 204, 320, 25)
    for (let i = 0; i < 5; i++) timber(a, g, 89 - i * 10, 159 + i * 7.35, 326 + i * 20, 7.35, i % 2 ? walnut : 0x56352e)
    papers(a, g, 405, 180, 43, 6)
    distiller(a, 127, 172)
    glass(a, 211, 169, 1.39, hues[1], 3)
    for (let j = 0; j < 4; j++) glass(a, 308 + j * 24, 171 + (j % 2) * 8, 1.65 - 0.16 * j, hues[j + 1], j)
    cauldron(a, 254, 176)
    for (const x of [193, 302]) glass(a, x, 192, 1.16, x === 193 ? hues[3] : hues[4], 1)
    taper(a, 66, 188, 2.54)
    taper(a, 417, 151, 2.59)
    g.glow(266, 207, 95, 0x4fc7b2, 0.18, 0.75)
    g.glow(228, 181, 114, 0x62e9b7, 0.21, 0.33)
    g.glow(111, 70, 153, 0x934dcf, 0.18)
    g.glow(456, 163, 97, 0x7c4fba, 0.21)
    g.glow(261, 61, 119, p.sun, 0.22 * p.light)
}

function scale(a: Artwork, x: number, y: number, s: number) {
    const { front: g, p } = a
    g.oval(x, y + 4 * s, 27 * s, 5 * s, p.ink)
    turned(
        g,
        x,
        y - 61 * s,
        [
            [0, 2 * s],
            [7 * s, 4 * s, 0.59],
            [11 * s, 1.7 * s],
            [29 * s, 2 * s, 0.09],
            [32 * s, 4 * s],
            [36 * s, 2 * s, 0.29],
            [48 * s, 3 * s],
            [55 * s, 7 * s, 0.08],
            [57 * s, 15 * s],
            [60 * s, 21 * s, -0.29]
        ],
        gold,
        0x4a2427,
        gleam,
        0.19,
        1
    )
    arc(g, x, y - 50 * s, 11 * s, 12 * s, 0xe2ae63, -0.19, PI + 0.19, 1.3 * s)
    for (let i = 0; i < 9; i++) {
        const t = (PI * i) / 8
        g.line(
            x + 9 * s * cos(t),
            y - 50 * s + 10 * s * sin(t),
            x + 12 * s * cos(t),
            y - 50 * s + 13 * s * sin(t),
            gold,
            0.85 * s
        )
    }
    g.line(x, y - 54 * s, x + 2 * s, y - 37 * s, 0xb51f29, 1.32 * s)
    for (const d of [-1, 1]) {
        const u = x + d * 31 * s,
            v = y - 54 * s + d * 2 * s
        const h = v + 33 * s
        g.path(
            [
                [x, y - 56 * s],
                [u - d * 4 * s, v - s],
                [u, v]
            ],
            p.ink,
            4 * s
        )
        g.line(x, y - 56 * s, u, v, brass, 2.8 * s)
        g.line(x, y - 56 * s, u, v, gleam, 0.85 * s)
        g.ring(u, v + 3 * s, 3 * s, gold, s * 0.96)
        for (const n of [-1, 0, 1]) {
            const m = u + n * 13 * s
            g.line(u, v + 5 * s, m, h, brass, 0.78 * s)
            for (let j = 0; j < 14; j++) {
                const z = j / 14
                g.oval(u + (m - u) * z, v + (5 + 28 * z) * s, 0.55 * s, 0.7 * s, j % 2 ? gold : gleam)
            }
        }
        turned(
            g,
            u,
            h,
            [
                [0, 14 * s],
                [2 * s, 13 * s, 0.29],
                [5 * s, 8 * s],
                [6 * s, 4 * s, -0.31]
            ],
            0xd18635,
            0x542421,
            0xffe89c,
            0.18
        )
        g.oval(u, h, 14 * s, 1.68 * s, 0xac7433)
        g.oval(u, h, 12 * s, 1.23 * s, 0x61341c)
        if (d < 0) {
            for (let k = -1; k <= 1; k++) {
                const u1 = u + k * 4.3 * s
                g.oval(u1, h - 1 * s, 4 * s, 3 * s, k === 0 ? 0xd3a631 : 0xb33929)
                g.oval(u1 + s, h - 2 * s, 0.83 * s, 0.8 * s, gleam)
                g.line(u1, h - 3 * s, u1 + s, h - 5 * s, 0x7c8a38, s)
            }
        } else {
            turned(
                g,
                u,
                h - 9 * s,
                [
                    [0, 2 * s],
                    [2 * s, 2 * s, 0.46],
                    [3 * s, 1.5 * s],
                    [4 * s, 4 * s],
                    [9 * s, 5 * s]
                ],
                0x8a7860,
                p.ink,
                gleam,
                0.2,
                0.77
            )
        }
        arc(g, u, h, 14 * s, 1.8 * s, gleam, 0, PI, 1.2 * s)
        g.glow(u, h - 1, 18 * s, 0xffb147, 0.26, 0.76)
    }
    g.oval(x, y - 55 * s, 4.3 * s, 4.4 * s, brass)
    g.oval(x, y - 55 * s, 2 * s, 2 * s, p.ink)
    g.oval(x, y - 62 * s, 2.48 * s, 3.3 * s, gleam)
}
function drawers(a: Artwork, x: number, y: number, cols: number, rows: number) {
    const { p, front: g, rng: r } = a
    const hue = a.is('shop') ? 0x2a695e : 0x62362e
    for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
            const u = x + 31 * i,
                v = y + 17 * j,
                c = mix(hue, p.shade, 0.05 + r.unit() * 0.41)
            timber(a, g, u, v, 31, 17, p.ink)
            timber(a, g, u + 1, v + 1, 29, 15, c)
            g.rect(u + 8, v + 4, 15, 6, brass)
            g.rect(u + 9, v + 4, 13, 4, mix(gleam, p.glass, 0.52))
            g.span(u + 10, v + 6, r.int(4, 10), 0x734637)
            arc(g, u + 15, v + 9, 4, 3, p.ink, 0, PI, 1.7)
            arc(g, u + 15, v + 9, 4, 3, gold, 0, PI, 0.86)
        }
    }
}
export function store(a: Artwork) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    const view = new View(240, 96, 176, 298)
    roomShell(a, { side: 42, roof: 19, wall: m.wood, view, outside: 'city' })
    shelves(a, 49, 26, 98, 4, false)
    shelves(a, 348, 26, 105, 4, false)
    windowBay(a, 169, 34, 162, 67, 4)
    for (let i = 0; i < 3; i++) {
        const u = 192 + i * 57
        g.line(u, 0, u, 39 + (i % 2) * 5, p.ink, 1.4)
        g.oval(u, 39 + (i % 2) * 5, 2, 2, gold)
        g.oval(u, 52, 9, 14, 0x9a5e2e)
        g.oval(u, 53, 8, 10, 0xffe298)
        for (const d of [-1, 0, 1]) g.line(u + d * 5, 43, u + d * 7, 61, brass)
        g.glow(u, 52, 37, 0xffce69, 0.55)
        g.animate('light', u, 52, 10, gold)
    }
    timber(a, g, 15, 8, 482, 12, walnut)
    for (const x of [41, 447]) bundles(a, x - 24, 10, 69)
    drawers(a, 155, 106, 6, 3)
    for (const d of [-1, 1]) cask(a, 249 + 204 * d, 207, 1.24)
    lightPatch(a, 144, 171, 178, 84, 4, 0.88)
    table(a, g, 84, 247, 334, 64, 59)
    for (let j = 0; j < 5; j++)
        timber(a, g, 133 - 12 * j, 149 + j * 6.69, 244 + 24 * j, 6.8, j % 2 ? 0xb2723e : 0xb58250)
    for (const x of [100, 350]) {
        for (let j = 0; j < 3; j++) {
            const u = x + 16 + j * 14,
                v = 154 - j * 3
            turned(
                g,
                u,
                v - 28,
                [
                    [0, 7],
                    [2, 7, 0.33],
                    [3, 6, -0.28],
                    [25, 6],
                    [27, 7]
                ],
                hues[j],
                p.ink,
                gleam,
                0.23,
                0.56
            )
        }
    }
    drawers(a, 96, 193, 10, 3)
    lip(a, g, 93, 192, 312, 14)
    scale(a, 248, 161, 1.29)
    papers(a, g, 344, 162, 39, 3)
    for (let i = 0; i < 4; i++) {
        const x = 278 + i * 12,
            y = 171 + (i % 2) * 4
        const n = r.int(3, 9)
        g.oval(x + 2, y + 1.2, 7, 2.46, p.ink)
        for (let j = 0; j < n; j++) {
            const u = x + r.unit() * 1.24,
                v = y - j * 1.56
            g.oval(u, v, 5.5, 1.92, 0x794321)
            g.oval(u, v - 1, 5.21, 1.38, gold)
            g.span(u - 4, v - 1, 2.8, gleam)
            arc(g, u, v - 1, 5.06, 1.13, gleam, 0.96, 2.41, 0.53)
            arc(g, u, v - 1, 3.48, 0.84, brass, 0, PI * 2, 0.46)
        }
    }
    for (let j = 0; j < 2; j++) {
        const x = 169 - j * 33,
            y = 157 + j * 12
        const c = j ? 0x96472e : 0x78523a
        g.oval(x, y, 20, 5, p.ink)
        turned(
            g,
            x,
            y - 28,
            [
                [0, 15],
                [4, 15, 0.29],
                [9, 12, -0.21],
                [18, 18],
                [23, 18],
                [28, 14]
            ],
            c,
            p.ink,
            gold,
            0.27,
            0.37
        )
        g.oval(x, y - 28, 14, 3, p.ink)
        for (let k = 0; k < 26; k++) {
            const u = x + r.int(-11, 11)
            g.oval(u, y - 28 + r.int(-3, 1), 2.56, 2, r.one(j ? [0xc44728, 0xd69530] : [0x8b9131, 0x455a38]))
        }
        g.rect(x - 7, y - 16, 15, 13, 0xeed394)
        type(g, j ? '08' : '12', x - 5, y - 13, walnut)
    }
    for (const [x, y] of [
        [326, 172],
        [270, 177],
        [233, 171]
    ]) {
        g.oval(x + 1, y + 1, 5.5, 1.86, 0x8b5427)
        g.oval(x, y, 5, 1.72, gleam)
        g.oval(x, y, 3, 1.11, gold)
        g.span(x - 2, y, 3, 0xffda79)
    }
    glass(a, 212, 175, 1.29, hues[2], 0)
    glass(a, 351, 177, 1.53, hues[4], 1)
    taper(a, 403, 171, 2.63)
    g.glow(270, 127, 145, gold, 0.31, 0.86)
    g.glow(190, 82, 117, p.sun, p.light * 0.23, 1.24)
}
