import { Artwork, Layer, PI, mix, cos, sin, type Point } from './paints'
import { View } from './perspective'
import { roomShell } from './room'
import { chandelier } from './supper'
import { arc, turned } from './lathe'
import { type } from './architecture'
import { timber, lip } from './surface'

const amber = 0xd79a4d,
    rose = 0xbe3046,
    black = 0x170e20,
    lemon = 0xffdc86
const satin = 0x842337,
    walnut = 0x7b3924,
    wood = 0x462334,
    ivory = 0xffedce
const sequence = [
    0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29,
    7, 28, 12, 35, 3, 26
]
const lean = 0.428
function roulette(g: Layer, x: number, y: number) {
    const rim = (radius: number, c: number, offset = 0) => g.oval(x, y + offset, radius, radius * lean, c)
    rim(84, 0x102c2d, 13)
    turned(
        g,
        x,
        y,
        [
            [0, 79],
            [2, 79, 0.36],
            [4, 78, -0.16],
            [8, 76],
            [10, 70, -0.46],
            [13, 70]
        ],
        walnut,
        black,
        amber,
        lean,
        0.66
    )
    rim(79, black)
    rim(78, amber)
    rim(77, wood)
    rim(76, walnut)
    for (let i = 0; i < 10; i++)
        arc(
            g,
            x,
            y,
            76 - i * 0.6,
            (76 - i * 0.6) * lean,
            mix(walnut, amber, 0.14 + 0.21 * cos(i * 2.71)),
            0,
            2 * PI,
            0.61
        )
    rim(69, black)
    rim(67, amber)
    rim(66.4, 0xa87442)
    rim(63.3, wood, 1)
    rim(62, black, 1)
    const angle = (2 * PI) / sequence.length
    const point = (th: number, r: number): Point => [x + cos(th) * r, y + 1 + sin(th) * r * lean]
    for (let i = 0; i < sequence.length; i++) {
        const th = angle * i + 0.14
        g.poly(
            [point(th, 59), point(th + angle, 59), point(th + angle, 45), point(th, 45)],
            i === 0 ? 0x118b61 : i % 2 ? rose : black
        )
        const [u, v] = point(th + angle * 0.5, 52)
        const label = String(sequence[i])
        type(g, label, u - label.length * 1.16, v - 1.23, ivory, 0.378)
        g.line(...point(th, 60), ...point(th, 35), amber, 0.42)
        g.line(...point(th, 43), ...point(th, 36), lemon, 0.74)
        if (i % 4 === 0) g.oval(...point(th, 64), 1.2, 0.76, ivory)
    }
    arc(g, x, y + 1, 59.4, 59.4 * lean, lemon, 0, PI * 2, 0.56)
    arc(g, x, y + 1, 44, 44 * lean, lemon, 0, PI * 2, 0.61)
    rim(35, amber, 1)
    rim(34, wood, 1)
    turned(
        g,
        x,
        y - 20,
        [
            [0, 8],
            [8, 9, 0.15],
            [14, 14],
            [20, 33]
        ],
        0x9f5040,
        black,
        lemon,
        lean,
        0.55
    )
    turned(
        g,
        x,
        y - 34,
        [
            [0, 3],
            [3, 6],
            [7, 4, 0.7],
            [9, 3],
            [12, 5],
            [13, 8],
            [16, 8, 0.56],
            [18, 6]
        ],
        amber,
        wood,
        ivory,
        lean
    )
    g.oval(x, y - 35, 4, 2.9, amber)
    g.oval(x - 1, y - 36, 1.66, 0.94, lemon)
    for (let i = 0; i < 4; i++) {
        const q = (i * PI) / 2 + 0.49
        const u = x + 24 * cos(q),
            v = y - 28 + 10 * sin(q)
        g.line(x, y - 28, u, v, wood, 2.5)
        g.line(x, y - 29, u, v - 1, amber, 1.48)
        g.line(x, y - 29, u, v - 1, lemon, 0.51)
        g.oval(u, v, 3.34, 2.2, walnut)
        g.oval(u, v - 0.96, 3, 1.72, amber)
        g.oval(u - 0.67, v - 1.2, 1.4, 0.83, ivory)
    }
    g.animate('roulette', x, y, 61, ivory, lean)
}
function chips(g: Layer, x: number, y: number, c: number, count: number) {
    g.oval(x + 2, y + 1, 9, 4, 0x0d3231)
    for (let i = 0; i < count; i++) {
        const h = y - i * 2.31
        g.oval(x, h, 7.8, 3.2, black)
        g.oval(x, h - 0.57, 7.75, 3.12, mix(c, black, 0.36))
        for (let j = 0; j < 4; j++) {
            const q = 0.24 + j * 0.76 + sin(i) * 0.15
            g.rect(x + 7.27 * cos(q) - 0.86, h + 2.53 * sin(q) - 1.6, 1.77, 1.78, ivory)
        }
        g.oval(x, h - 1.94, 7.8, 3.11, c)
    }
    const top = y - count * 2.31 + 0.37
    arc(g, x, top, 5.7, 2.28, ivory, 0, 2 * PI, 0.49)
    g.oval(x, top, 2.2, 1.19, ivory)
}
function slot(a: Artwork, x: number, y: number, s: number, i: number) {
    const { front: g, rng: r } = a
    const color = [rose, 0x398c96, 0x972358][i % 3],
        h = y - s * 84
    g.oval(x, y, 26 * s, 6 * s, black)
    g.rect(x - 19 * s, h, 38 * s, 84 * s, black)
    g.fade(x - 18 * s, h + 2 * s, 36 * s, 80 * s, satin, wood)
    g.oval(x, h, 19 * s, 10 * s, amber)
    g.oval(x, h, 17 * s, 9 * s, black)
    g.oval(x, h, 13 * s, 6 * s, color)
    type(g, '777', x - 8 * s, h - 3.5 * s, lemon, s)
    for (let k = 0; k < 19; k++) {
        const q = (k * PI) / 9.5
        g.oval(x + 16 * cos(q) * s, h + 8 * sin(q) * s, 0.88 * s, s, k % 2 ? amber : lemon)
    }
    g.rect(x - 16 * s, h + 11 * s, 32 * s, 33 * s, black)
    for (let j = 0; j < 3; j++) {
        const u = x + s * (j * 10 - 14)
        g.fade(u, h + 14 * s, 9 * s, 27 * s, amber, ivory)
        for (let k = 0; k < 3; k++)
            type(g, String(r.one([3, 5, 7, 7, 8])), u + s * 2, h + s * (14.5 + k * 9), k === 1 ? rose : wood, s)
    }
    for (let j = 0; j < 10; j++) g.oval(x + s * (j * 3 - 13), h + 48 * s, 1.2 * s, 1.4 * s, j % 3 ? amber : color)
    g.rect(x - 19 * s, h + 51 * s, 38 * s, 5 * s, black)
    g.rect(x - 18 * s, h + 51 * s, 36 * s, s, amber)
    g.rect(x - 12 * s, h + 59 * s, s * 24, s * 19, black)
    g.rect(x - 10 * s, h + 61 * s, s * 20, s * 3, walnut)
    g.glow(x, h, 34 * s, color, 0.29)
    g.animate('light', x, h, 9 * s, lemon)
}

export function salon(a: Artwork) {
    const { front: g, rng: r } = a
    const v = new View(266, 102, 158, 312)
    roomShell(a, { view: v, side: 100, roof: 35, wall: 0x452030, floor: 'carpet' })
    for (const j of [8, 16, 30]) {
        const c = j === 16 ? walnut : amber
        g.rect(102, j, 308, 8, wood)
        g.rect(102, j, 308, 1.33, c)
        g.line(102, j, v.u(102, 2), v.v(j, 2), c, 2)
        g.line(410, j, v.u(410, 2), v.v(j, 2), c, 2)
    }
    for (let i = 0; i < 7; i++) {
        const x = 118 + 46 * i
        timber(a, g, x - 18, 37, 42, 121, wood)
        g.rect(x - 13, 40, 32, 104, black)
        for (let j = 0; j < 8; j++) {
            const u = x - 13 + j * 4
            g.line(u, 40, u + 8, 48, amber, 0.55)
            g.line(u + 6, 40, u - 2, 48, amber, 0.55)
        }
        g.oval(x + 3, 82, 16, 31, mix(rose, black, 0.44))
        for (const d of [-1, 1]) g.rect(x + 2 + 16 * d, 39, 1.31, 104, amber)
    }
    g.oval(256, 95, 61, 61, black)
    for (let j = 0; j < 8; j++) arc(g, 256, 95, 60 - j, 60 - j, j % 3 ? walnut : amber, PI, 2 * PI, 1.12)
    g.rect(195, 94, 122, 63, black)
    for (let j = -17; j <= 17; j++) {
        const u = 256 + 3 * j,
            y = 96 - Math.sqrt(52 ** 2 - 9 * j * j)
        g.fade(u, y, 3.4, 153 - y, mix(satin, black, 0.39 + 0.29 * sin(j * 3.73)), black)
        if (j % 3 === 0) g.line(u, y, 256, 102, amber, 0.51)
    }
    const sun = 86
    for (let j = 0; j < 3; j++) g.ring(256, sun, 21 + j * 1.73, j % 2 ? rose : amber, 0.84)
    g.oval(256, sun, 20, 20, black)
    g.poly(
        [
            [256, 72],
            [265, 85],
            [256, 99],
            [247, 85]
        ],
        amber
    )
    g.poly(
        [
            [256, 75],
            [261, 85],
            [256, 96],
            [251, 85]
        ],
        satin
    )
    g.glow(256, sun, 75, lemon, 0.24)
    for (const d of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
            const s = 0.73 + i * 0.14,
                x = 256 + d * (60 + 36 * i + 3 * i * i)
            slot(a, x, 152 + i * 9, s, i + (d > 0 ? 1 : 0))
        }
        chandelier(a, 256 + d * 102, 13, 0.96)
        chandelier(a, 256 + d * 213, 4, 1.41)
        chandelier(a, 256 + d * 43, 28, 0.53)
    }
    chandelier(a, 256, -5, 1.4)
    g.oval(256, 198, 264, 78, black)
    turned(
        g,
        256,
        186,
        [
            [0, 252],
            [3, 251, 0.48],
            [5, 251],
            [12, 243],
            [24, 242, -0.64]
        ],
        wood,
        black,
        amber,
        0.264,
        0.73
    )
    g.oval(256, 185, 252, 67, amber)
    g.oval(256, 185, 249, 66, wood)
    g.oval(256, 185, 236, 63, lemon)
    g.oval(256, 185, 234, 62, 0x165041)
    g.flecks(r, 78, 147, 345, 80, 2248, ivory, 0.068, 1.5)
    for (let j = 0; j < 3; j++) arc(g, 256, 184, 225 - j * 5, 58 - j, amber, 0, PI * 2, 0.57)
    for (const d of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
            const x = 256 + d * (101 + i * 27)
            for (let k = 0; k < 6; k++) {
                const y = 150 + k * 10
                const value = 1 + i + 3 * k + (d > 0 ? 18 : 0)
                g.rect(x - 13, y - 1.3, 26, 9.82, mix(sequence.indexOf(value) % 2 ? rose : black, black, 0.16))
                g.rect(x - 13, y - 1.3, 26, 0.58, lemon)
                const glyph = String(value)
                type(g, glyph, x - glyph.length * 2.41, y + 0.3, ivory, 0.86)
            }
        }
        for (let k = 0; k < 4; k++)
            chips(g, 256 + d * (89 + 19 * k), 214 - k * 3, [rose, 0x2c62bb, 0x293043, amber][k], r.int(3, 9))
    }
    roulette(g, 256, 161)
    g.glow(251, 155, 125, lemon, 0.13, 0.66)
    for (const d of [-1, 1]) {
        for (let k = 0; k < 3; k++)
            chips(g, 256 + d * (36 + 18 * k), 230 - 2 * k, [0x3154a4, rose, 0x312135][k], r.int(2, 7))
        const x = 256 + 15 * d
        g.rect(x - 11, 217, 22, 13.4, black)
        g.rect(x - 11, 216, 22, 13.1, ivory)
        type(g, d < 0 ? 'A' : 'J', x - 9, 217, d < 0 ? rose : black, 0.69)
        if (d < 0)
            g.poly(
                [
                    [x, 218],
                    [x + 3, 222],
                    [x, 226.5],
                    [x - 3, 222]
                ],
                rose
            )
        else {
            g.poly(
                [
                    [x, 218],
                    [x + 3.4, 222],
                    [x - 3.4, 222]
                ],
                black
            )
            g.oval(x + 1.5, 222.5, 1.94, 1.88, black)
            g.oval(x - 1.5, 222.5, 1.94, 1.88, black)
            g.poly(
                [
                    [x, 222],
                    [x - 1.38, 226],
                    [x + 1.38, 226]
                ],
                black
            )
        }
    }
    lip(a, g, 0, 0, 512, 12, 0.33)
}
