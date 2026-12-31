import { Artwork, Layer, sin, cos, mix, PI, type Point } from './paints'
import { metal } from './surface'
import { turned } from './lathe'
import { type } from './architecture'
import { chain } from './undercroft'
import { phones } from './soundRoom'

const black = 0x101221,
    steel = 0x64758a,
    edge = 0xa1bac5,
    pearl = 0xcbf6ef,
    amber = 0xf9a94f
const red = 0xe24538
export function breach(a: Artwork) {
    const { front: g, p, rng: r } = a
    const x = a.view.x
    g.rect(x - 23, 81, 46, 56, black)
    metal(a, g, x - 21, 83, 42, 55, 0x332439)
    g.rect(x - 17, 86, 34, 51, 0x231c29)
    for (let j = 0; j < 15; j++) g.rect(x - 15 + j * 2, 87, 1, 48, mix(0x281423, p.dark, r.unit()))
    g.rect(x - 11, 91, 22, 17, black)
    g.fade(x - 9, 93, 18, 13, 0xcc3541, 0x722535)
    g.path(
        [
            [x + 1, 93],
            [x - 3, 96],
            [x + 2, 102],
            [x - 4, 106]
        ],
        black,
        1.3
    )
    for (let j = 0; j < 3; j++) g.rect(x - 10 + j * 7, 92, 1.44, 15, black)
    g.rect(x + 8, 112, 8, 13, p.dark)
    g.oval(x + 12, 117, 2.36, 2.56, steel)
    g.glow(x, 99, 53, red, 0.36)
    g.rect(x - 14, 72, 27, 8, p.ink)
    g.rect(x - 13, 73, 25, 6, 0x5a313d)
    type(g, 'EXIT', x - 9, 73.6, 0xe09787, 0.71)
    for (let k = 0; k < 4; k++) {
        const pts: Point[] = []
        for (let j = 0; j <= 36; j++) {
            const q = j / 36
            pts.push([x - 103 + 176 * q + 17 * k, 2 + sin(q * PI) * (29 + 8 * k) + q * 13])
        }
        g.path(pts, k % 2 ? 0x48293a : p.ink, 1.72)
    }
    chain(g, x - 46, 4, 17, 1.3, steel)
    chain(g, x + 57, 6, 10, 1.14, steel)
    for (let k = 0; k < 6; k++) {
        const u = x - 116 + 45 * k
        g.oval(u, 157 + sin(k * 2.1) * 11, 18 + r.int(8, 35), r.int(3, 11), p.ink)
        for (let j = 0; j < 18; j++)
            g.rect(u + r.int(-22, 22), 157 + sin(k * 2.1) * 11 + r.int(-4, 4), r.int(1, 13), 0.73, p.shade)
    }
    for (let j = 0; j < 4; j++) {
        const u = x + r.int(-63, 70)
        g.rect(u, 187 + r.int(-2, 2), 7, 0.81, edge)
        g.animate('drop', u, 36, 148, p.glass)
    }
    for (let i = 0; i < 3; i++) {
        const u = x + 104 - i * 41,
            y = 217 - 18 * i
        metal(a, g, u, y - 32, 18, 33, 0x5b3433)
        g.rect(u + 6, y - 37, 5, 7, steel)
        g.rect(u + 2, y - 25, 14, 19, mix(amber, p.ink, 0.52))
        g.line(u + 3, y - 12, u + 16, y - 23, black, 4)
    }
    for (let i = 0; i < 2; i++) {
        const d = i === 0 ? 1 : -1
        const u = x - 91
        g.line(u, 151 - 28 * d, u + 179, 151 + 28 * d, 0xceb045, 7.3)
        for (let j = 0; j < 21; j++) {
            const q = j / 21
            g.line(u + 179 * q - 1, 148 + (q * 56 - 28) * d, u + 179 * q + 3, 154 + (q * 56 - 28) * d, black, 3.54)
        }
    }
    for (const u of [x - 94, x + 87]) {
        g.oval(u, 206, 14, 3, black)
        metal(a, g, u - 2, 115, 6, 91, steel)
        g.oval(u, 116, 4, 3.82, red)
        g.animate('light', u, 116, 8, red)
    }
}
export function tank(a: Artwork, x: number, k: number) {
    const { front: g, p, rng: r } = a
    const c = [0xff8d95, 0x8ae3ff, 0x68f5cf][k]
    g.rect(x - 37, 48, 74, 127, p.ink)
    g.fade(x - 33, 52, 66, 118, 0x2a4150, 0x1c2031)
    for (const d of [-1, 1]) {
        metal(a, g, x + 31 * d - 2.5, 55, 5, 109, steel)
        for (let j = 0; j < 13; j++) g.rect(x + 31 * d - 1.6, 65 + j * 6.88, 3.11, 0.7, j % 3 ? black : c)
    }
    g.fade(x - 26, 64, 52, 89, mix(c, p.ink, 0.68), mix(c, p.dark, 0.35))
    g.oval(x, 68, 26, 5.73, black)
    g.oval(x, 68, 19, 3.26, c)
    for (const v of [48, 151]) {
        turned(
            g,
            x,
            v,
            [
                [0, 32],
                [3, 33],
                [5, 32, -0.29],
                [14, 34],
                [20, 29]
            ],
            steel,
            black,
            pearl,
            0.103
        )
        g.rect(x - 17, v + 6, 34, 4, black)
        for (let i = 0; i < 7; i++) g.rect(x - 16 + i * 4.78, v + 7, 3.37, 2, c)
    }
    g.oval(x, 152, 31, 3.76, steel)
    g.oval(x, 151, 23, 2.66, c)
    type(g, '0' + (k + 1), x - 4.5, 163, c, 0.81)
    for (let j = 0; j < 23; j++) {
        const u = r.int(x - 21, x + 21),
            y = r.int(72, 151)
        g.oval(u, y, r.unit() + 0.37, r.unit() + 0.37, mix(c, whiteIce, p.light * 0.5))
    }
    g.rect(x - 22, 72, 3, 74, mix(c, pearl, 0.54))
    g.rect(x - 17, 76, 0.83, 69, pearl)
    g.rect(x + 16, 71, 3.43, 78, mix(c, black, 0.56))
    g.animate('helix', x, 76, 56, c, k)
    g.glow(x, 109, 51, c, 0.29)
}
const whiteIce = 0xcdfff3
export function helix(g: Layer, x: number, y: number, h: number, c: number, n: number, t: number) {
    const line = (i: number, d: number): Point => [x + d * 13.2 * cos(i * 0.31 + t * 0.45 + n * 2), y + (h * i) / 36]
    for (let k = 0; k < 36; k += 3) g.line(...line(k, 1), ...line(k, -1), mix(c, pearl, 0.6), 1.16)
    for (const d of [-1, 1])
        for (let i = 0; i < 36; i++) {
            const depth = sin(i * 0.31 + t * 0.45 + n * 2) * d * 0.5 + 0.5
            const u = line(i, d)
            const tint = mix(mix(black, c, 0.33), d === 1 ? pearl : amber, depth)
            g.line(...u, ...line(i + 1, d), tint, 1.76)
            if (i % 3 === 0) {
                g.oval(...u, 1.46 + depth, 1.42 + depth, tint)
                g.oval(u[0] - 0.46, u[1] - 0.63, 0.64, 0.71, pearl)
            }
        }
}

export function communications(a: Artwork) {
    const { front: g, p } = a
    const base = 0x3f484d,
        dark = 0x1a1f26
    for (let i = 0; i < 6; i++) {
        const u = 247 + (i % 3) * 64,
            v = 61 + 41 * Math.floor(i / 3)
        if (i % 2) {
            for (let k = 1; k < 4; k++) g.ring(u + 26, v + 17, 3.6 * k, 0x3d8984, 0.57)
            g.line(u + 7, v + 17, u + 46, v + 17, 0x4f8c7d, 0.64)
            g.line(u + 26, v + 2, u + 26, v + 32, 0x4f8c7d, 0.64)
            g.animate('radar', u + 26, v + 17, 14, p.mint)
        }
        type(g, 'C-' + (i + 1), u + 44, v + 32, edge, 0.53)
        g.oval(u + 51, v + 6, 1.51, 1.51, i % 2 ? amber : p.mint)
    }
    for (const x of [209, 379]) {
        metal(a, g, x, 123, 62, 28, base)
        g.rect(x + 3, 126, 56, 22, dark)
        for (let j = 0; j < 2; j++) {
            const u = x + 10 + j * 17
            g.rect(u - 4, 129, 14, 7.79, 0xd4995e)
            g.line(u + 3, 136, u + 1 + j * 6, 129, black, 0.88)
            for (let i = 0; i < 8; i++) g.rect(u - 3 + i * 1.57, 129, 0.54, 2, black)
        }
        for (let j = 0; j < 5; j++) {
            g.rect(x + 6 + j * 7, 140, 5.41, 4.77, steel)
            g.rect(x + 6 + j * 7, 140, 5.41, 2.31, j % 2 ? pearl : amber)
        }
        g.ring(x + 49, 136, 8.5, steel, 1.25)
        g.oval(x + 49, 136, 6.3, 6.3, base)
        g.line(x + 49, 136, x + 46, 132, pearl, 0.93)
        g.rect(x + 41, 87, 1.45, 36, p.ink)
        g.rect(x + 40, 88, 0.77, 35, edge)
    }
    for (let j = 0; j < 3; j++) {
        const x = 284 + j * 25
        g.rect(x, 146, 24, 6, base)
        for (let k = 0; k < 6; k++) g.rect(x + k * 4 + 0.41, 147, 3.45, 3.79, k === 3 ? amber : dark)
    }
    for (const x of [146, 468]) {
        const d = x === 146 ? 1 : -1
        g.path(
            [
                [x, 38],
                [x + d * 41, 38],
                [x + d * 61, 52],
                [x + d * 61, 128]
            ],
            p.ink,
            4
        )
        g.path(
            [
                [x, 38],
                [x + d * 41, 38],
                [x + d * 61, 52],
                [x + d * 61, 128]
            ],
            steel,
            1.5
        )
    }
    metal(a, g, 222, 159, 61, 44, base)
    g.rect(229, 181, 45, 8, dark)
    for (let j = 0; j < 3; j++) g.rect(231, 165 + j * 4, 38, 2, dark)
    type(g, 'SECTOR 4', 233, 182, edge, 0.76)
    phones(a, 386, 151, 0.76, amber)
    const u = 212
    g.oval(u, 228, 44, 9, p.ink)
    metal(a, g, u - 30, 188, 60, 37, base)
    for (const dx of [-21, 18]) {
        g.rect(u + dx, 187, 5, 37, dark)
        g.rect(u + dx, 199, 5, 8, amber)
    }
    metal(a, g, u - 19, 176, 38, 18, base)
    g.rect(u - 14, 180, 18, 8, dark)
    type(g, '07', u - 11, 181, p.mint, 0.78)
    g.rect(u + 7, 180, 7, 7, amber)
    for (let j = 0; j < 4; j++) g.oval(u - 15 + 8 * j, 191, 1.94, 1.91, j % 2 ? p.lit : dark)
    g.rect(u - 15, 151, 2, 26, dark)
    g.rect(u + 12, 163, 1.78, 16, steel)
    g.animate('light', u + 11, 183, 4, amber)
}
export function scope(a: Artwork, x: number, y: number) {
    const { front: g, p } = a
    g.oval(x, y, 18, 3, p.ink)
    g.oval(x, y - 2, 17, 3.5, edge)
    g.path(
        [
            [x + 4, y - 3],
            [x + 12, y - 8],
            [x + 14, y - 25],
            [x + 3, y - 38]
        ],
        black,
        7.6
    )
    g.path(
        [
            [x + 4, y - 3],
            [x + 12, y - 8],
            [x + 14, y - 25],
            [x + 3, y - 38]
        ],
        steel,
        4.91
    )
    g.line(x - 11, y - 46, x + 2, y - 38, black, 6.92)
    g.line(x - 7, y - 42, x - 2, y - 40, pearl, 2.11)
    g.line(x - 15, y - 48, x - 9, y - 44, black, 10.61)
    turned(
        g,
        x,
        y - 40,
        [
            [0, 6],
            [7, 7],
            [12, 3],
            [17, 4]
        ],
        edge,
        steel,
        pearl
    )
    g.oval(x, y - 29, 9, 2.43, black)
    for (const i of [-1, 0, 1]) g.line(x + 4 * i, y - 28, x + 6 * i, y - 22, edge, 2.67)
    g.oval(x - 1, y - 12, 7, 3, p.mint)
    g.glow(x, y - 16, 8, p.mint, 0.74)
    g.oval(x + 11, y - 22, 5.11, 5.11, black)
    g.oval(x + 10, y - 23, 3, 3, steel)
    g.rect(x - 12, y - 15, 22, 3, black)
    g.rect(x - 11, y - 16, 16, 1.14, pearl)
    g.animate('light', x, y - 15, 3, p.mint)
}
