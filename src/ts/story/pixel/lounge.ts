import { Artwork, mix, PI, sin, cos, abs } from './paints'
import { View } from './perspective'
import { arc, turned } from './lathe'
import { timber, metal, lip } from './surface'
import { roomShell, windowBay, interior } from './room'
import { type } from './architecture'

const plum = 0x351734,
    peach = 0xffad70,
    maroon = 0x602643
function bottle(a: Artwork, x: number, y: number, h: number, id: number, bright: number) {
    const { front: g, p } = a
    const w = Math.max(2.6, h * [0.149, 0.216, 0.142, 0.168][id % 4])
    const tint = [0x9f4047, 0x9b6452, 0x36847e, 0x563e91, 0xf09b47, 0x5a716e, 0x762445][id % 7]
    const c = mix(p.ink, tint, 0.68),
        rim = mix(tint, bright, 0.69)
    g.oval(x, y, w + 0.6, 1.5, p.ink)
    const top = y - h,
        u = top + h * (id % 4 === 1 ? 0.51 : 0.32)
    g.rect(x - 0.42 * w, top, w * 0.84, u - top + 1, c)
    g.rect(x - 0.34 * w, top, 1, u - top, rim)
    g.oval(x, u + 2, w, 0.16 * h, c)
    for (let i = 0; i < w * 2; i++)
        g.rect(x - w + i, u + 2, 1, y - u - 3, mix(c, p.dark, 0.33 + 0.28 * cos((i * PI) / w)))
    g.rect(x - w + 1, u + 1, 0.8, y - u - 4, rim)
    g.oval(x - 0.4 * w, u + 0.2, 1.24, 0.77, bright)
    g.span(x - 0.5 * w, y - 1, w, rim)
    g.rect(x - w * 0.56, top - 1, w * 1.1, 2, id % 2 ? peach : 0xd9e7dd)
    const label = id % 3 ? peach : 0xbbcbdf
    g.rect(x - w * 0.56, y - h * 0.4, w * 1.33, h * 0.25, mix(label, c, 0.35))
    g.span(x - w * 0.44, y - h * 0.28, w * 0.99, c)
    if (h > 22) g.rect(x - 0.91, y - h * 0.38, 1.9, 2.26, bright)
}
function shelf(a: Artwork, x: number, w: number, lit: number) {
    const { p, front: g, rng: r } = a,
        m = interior(a)
    timber(a, g, x - 4, 17, w + 9, 128, p.ink)
    const base = mix(p.ink, plum, 0.61)
    for (let k = 0; k < 3; k++) {
        const v = 61 + k * 35
        g.fade(x, v - 34, w, 34, base, mix(base, lit, 0.34))
        g.rect(x, v - 34, w, 2, mix(lit, p.sun, 0.46))
        for (let j = 0; j < 2; j++) g.glow(x + w * (0.15 + 0.62 * j), v - 28, 48, lit, 0.26, 0.43)
        for (let u = x + 7; u <= x + w - 6;) {
            const h = r.int(15, 27),
                i = r.int(1, 65)
            bottle(a, u, v - 2, h, i, lit)
            u += h * 0.42 + r.int(2, 6)
        }
        timber(a, g, x - 2, v - 1, w + 3, 4, m.dark)
        g.span(x, v, w, mix(lit, m.wood, 0.34))
        g.span(x, v + 1, w, p.ink)
        for (let j = 0; j < 4; j++) g.rect(x + (j * w) / 3 - 1, v - 8, 1.46, 8, peach)
        g.span(x, v - 7, w, mix(0xbe8a52, p.ink, 0.41))
    }
    for (const u of [x - 5, x + w]) {
        metal(a, g, u, 15, 6, 125, 0x8d5f47)
        for (const v of [24, 116]) g.rect(u - 1, v, 9, 3, peach)
    }
}

function drink(a: Artwork, x: number, y: number, s: number, id: number) {
    const { p, front: g } = a
    const rim = 0xfaf7dd
    const c = [0xd34464, 0x629ebd, 0xd88924][id % 3],
        chill = mix(c, 0xffeef8, 0.56)
    const r = 18 * s,
        h = 29 * s,
        u = y - h
    g.oval(x + 5 * s, y + 1.41 * s, s * 16, 2.34 * s, p.ink)
    g.oval(x, y, 10 * s, s * 2.52, mix(p.stone, c, 0.61))
    arc(g, x, y, 10 * s, 2.51 * s, rim, 0.35, PI - 0.42, 0.7 * s)
    g.oval(x - s, y - 1.3 * s, 6 * s, 1.16 * s, chill)
    g.line(x + 0.6 * s, y - h * 0.54, x + s, y, 0x9a799b, 1.38 * s)
    g.line(x - 0.46 * s, y - h * 0.48, x - 0.41 * s, y - 1.72 * s, rim, 0.74 * s)
    g.oval(x, y - h * 0.46, s * 2, s * 1.8, chill)
    for (let k = 0; k < 16 * s; k++) {
        const f = k / s / 16
        const w = r * (1 - f)
        const fill = k > 4 * s ? mix(chill, c, (1 - f) * 1.46) : mix(p.stone, p.glass, 0.16 + f)
        g.span(x - w, u + k, 2 * w, fill)
        g.span(x - w, u + k, 1.02 * s, 0xd4adc4)
        g.span(x + w, u + k, 0.87 * s, rim)
        if (k > 4 * s && f < 0.84) g.span(x - w * 0.68, u + k, 0.83 * s, mix(chill, p.sun, 0.45))
    }
    g.oval(x, u, r, s * 3.69, rim)
    g.oval(x, u, r - 0.86 * s, s * 2.89, mix(c, p.ink, 0.48))
    g.oval(x, u + 2.2 * s, s * 15, s * 2.87, c)
    arc(g, x, u + 2.4 * s, 15 * s, 2.52 * s, chill, 0.24, 2.86, 0.7 * s)
    g.line(x - r + 2 * s, u - r * 0.51, x + r * 0.38, u + 6 * s, p.sun, 0.81 * s)
    if (id % 2) {
        const u0 = x - r * 0.63,
            v = u - s * 3.7
        g.oval(u0, v, 6.8 * s, 6.8 * s, 0xffad31)
        g.oval(u0, v, 5.93 * s, 5.93 * s, 0xffeb8b)
        for (let j = 0; j < 7; j++) {
            const t = (j * PI * 2) / 7
            g.line(u0, v, u0 + cos(t) * 5 * s, v + sin(t) * 5 * s, 0xf69c23, 0.8 * s)
        }
    } else {
        const q = x - r * 0.67,
            v = u - 5 * s
        g.oval(q, v, 4.5 * s, s * 4.63, 0x710b2b)
        g.oval(q - s, v - s * 0.6, 3.4 * s, s * 3.7, 0xef2849)
        g.oval(q - 1.82 * s, v - 2.41 * s, 1.26 * s, 0.79 * s, p.sun)
        g.path(
            [
                [q, v - 3 * s],
                [q + 2 * s, v - 10 * s],
                [q + 5 * s, v - 12 * s]
            ],
            0x91b65c,
            0.87 * s
        )
    }
    g.glow(x, u + 10, 29 * s, c, 0.27, 0.78)
    g.glow(x, y + 9 * s, 22 * s, c, 0.34, 0.56)
    g.animate('light', x + r - 2 * s, u, 3 * s, p.sun)
}

export function lounge(a: Artwork) {
    const { front: g, p, rng: r } = a
    const v = new View(221, 94, 182)
    roomShell(a, { view: v, roof: 19, wall: plum, brick: true, side: 26 })
    windowBay(a, 178, 29, 158, 116, 3, false, false, false)
    for (let i = 0; i < 2; i++) {
        const d = i ? 1 : -1,
            u = 257 + d * 81
        for (let k = 0; k < 6; k++) g.line(u - 6 * d * k, 24, u - 6 * d * k, 55 - k * 4, plum, 3)
        arc(g, 257, 84, 81, 66, i ? 0x72d0ed : 0xffb462, PI + (i * PI) / 2, PI * 1.5 + (i * PI) / 2, 3.54)
    }
    shelf(a, 37, 128, peach)
    shelf(a, 348, 128, 0x9858de)
    for (const [x, c] of [
        [86, 0xed6c4d],
        [431, 0x8352d1]
    ]) {
        g.glow(x, 96, 103, c, 0.33)
        for (let j = 0; j < 7; j++) {
            const u = x - 40 + j * 17
            g.rect(u, 2, 1.28, 13 + (j % 2) * 3, p.glass)
            g.oval(u, 20 + (j % 2) * 3, 5, 6, p.glass)
            g.oval(u + 0.8, 21 + (j % 2) * 3, 3.6, 5, p.ink)
            g.span(u - 4, 25 + (j % 2) * 3, 8, peach)
        }
    }
    for (let j = 0; j < 3; j++) {
        const x = 200 + j * 56,
            y = j === 1 ? 19 : 42
        g.rect(x - 0.73, 0, 1.5, y, p.ink)
        g.rect(x - 3, y - 4, 6, 7, 0x8c5a45)
        g.oval(x, y + 9, 8, 11, 0xffa65a)
        g.oval(x, y + 10, 6, 7, 0xffefaa)
        for (let k = -2; k <= 2; k++)
            arc(
                g,
                x,
                y + 9,
                abs(k) * 5 + 2,
                12,
                0x6d3936,
                k > 0 ? -PI * 0.5 : PI * 0.5,
                k > 0 ? PI * 0.5 : PI * 1.5,
                0.69
            )
        for (const v of [-2, 19]) g.span(x - 5, y + v, 10, p.ink)
        g.glow(x, y + 11, 39, peach, 0.71)
        g.animate('light', x, y + 10, 11, peach)
    }
    for (const x of [228, 274]) {
        g.line(x, 22, x, 61, p.ink, 1.14)
        for (let j = 0; j < 12; j++) g.oval(x, 25 + 3 * j, 0.64, 0.88, 0xa67952)
    }
    g.oval(251, 71, 39, 13, 0x16152e)
    arc(g, 251, 71, 38, 13, 0xc04762, 0, PI * 2, 1.7)
    type(g, 'LAST CALL', 225, 68, 0xffdab0)
    g.glow(245, 71, 52, 0xff456c, 0.49, 0.5)
    g.animate('light', 268, 71, 14, 0xff4262)
    g.rect(0, 135, 512, 90, p.dark)
    for (let i = 0; i < 48; i++) timber(a, g, 11 * i, 168, 10, 53, mix(plum, p.ink, 0.1 + r.unit() * 0.53))
    g.fade(0, 136, 512, 41, 0x1b1329, mix(0x663147, p.ink, 0.45))
    for (let i = 0; i < 218; i++) {
        const u = r.int(0, 512),
            y = r.int(138, 175)
        g.span(u, y, r.int(2, 31), mix(p.ink, u > 300 ? 0x814ba2 : 0xd06966, r.unit() * 0.26 + 0.12))
    }
    for (let j = 0; j < 3; j++) {
        const x = 200 + j * 56
        for (let k = 0; k < 32; k++) {
            const w = r.int(5, 23)
            g.span(x - w * 0.5 + r.int(-4, 4), 138 + k, w, mix(peach, plum, r.unit() * 0.6 + 0.3))
        }
        g.glow(x, 155, 29, peach, 0.32, 1.22)
    }
    metal(a, g, 0, 175, 512, 6, 0xaa6e4c)
    lip(a, g, 0, 182, 512, 32, 0.85)
    for (const u of [66, 417]) {
        for (let k = 0; k < 3; k++) bottle(a, u + 19 * k, 148, 28 + 7 * k, k + 1, peach)
        g.glow(u, 129, 57, u < 250 ? 0xff694a : 0x8541d3, 0.46)
    }
    for (let i = 0; i < 4; i++) {
        const x = i * 123 + 63
        g.oval(x, 254, 48, 9, p.ink)
        turned(
            g,
            x,
            212,
            [
                [0, 8],
                [31, 8],
                [38, 29],
                [42, 30, -0.4]
            ],
            0x7f6e87,
            p.ink,
            p.glass,
            0.19,
            0.81
        )
        arc(g, x, 235, 23, 5, p.glass, 0, PI, 1.84)
        turned(
            g,
            x,
            198,
            [
                [0, 39],
                [11, 38, 0.1],
                [15, 37, -0.13],
                [16, 37, 0.42],
                [20, 28, -0.45]
            ],
            maroon,
            p.ink,
            0xe18c87,
            0.23,
            0.38
        )
        g.oval(x, 198, 39, 9, maroon)
        g.oval(x, 198, 36, 7, 0x4f1b37)
        arc(g, x, 198, 38, 8.6, 0xd66b69, -1, 2.98, 0.91)
        for (let j = 0; j < 15; j++) g.dot(x + cos((j * PI) / 14) * 36, 211 + sin((j * PI) / 14) * 8, peach)
    }
    for (let i = 0; i < 2; i++) drink(a, 223 + i * 67, 163 - i * 8, 1.34 - i * 0.14, i)
    g.glow(114, 155, 126, 0xff8037, 0.39)
    g.glow(385, 163, 141, 0x9650ed, 0.44)
    for (let i = 0; i < 5; i++) {
        const x = 179 + i * 45
        g.line(x, 175, x + 16, 175, mix(0xf8b863, p.ink, i * 0.11), 0.7)
        g.span(x + 10, 179, 12, 0x593c54)
    }
    g.glow(306, 230, 165, p.ink, 0.32, 1.3)
    g.glow(280, 96, 127, p.sun, 0.27 * p.light)
}
