import { Artwork, mix, sin } from './paints'
import { View } from './perspective'
import { timber, metal, lip } from './surface'
import { interior, roomShell } from './room'
import { type } from './architecture'
import { arc, turned } from './lathe'

const black = 0x101122,
    steel = 0x596579,
    edge = 0x9eacbc
const mint = 0x49e3bf,
    coral = 0xff6c64,
    gold = 0xf6b554
const trackColors = [0x418dc9, 0x62beb1, 0xcc5266, 0xeb8c56, 0x6a74be, 0x71bf75]
export function speaker(a: Artwork, x: number, y: number, s: number, rim: number) {
    const { p, front: g } = a
    g.oval(x + 4 * s, y, s * 19, s * 3, p.ink)
    g.rect(x - s * 17, y - 54 * s, 34 * s, 55 * s, black)
    g.fade(x - s * 16, y - 53 * s, 32 * s, 52 * s, 0x363749, 0x222138)
    for (const [v, r] of [
        [-17, 13.8],
        [-41, 7.6]
    ]) {
        const h = y + s * v
        g.oval(x, h, r * s, r * s, p.ink)
        g.ring(x, h, (r - 1) * s, mix(steel, rim, 0.33), s)
        g.oval(x, h, r * 0.76 * s, r * 0.76 * s, 0x353446)
        arc(g, x, h, r * 0.74 * s, r * 0.74 * s, rim, -1.1, 0.8, 0.83 * s)
        g.oval(x, h, s * r * 0.54, s * r * 0.54, black)
        g.oval(x, h, s * r * 0.27, s * r * 0.27, mix(rim, p.shade, 0.37))
        g.glow(x - s * 2, h - s * 2, r * s, rim, 0.16)
    }
    for (const d of [-1, 1]) for (const v of [-3, -51]) g.oval(x + 14 * d * s, y + v * s, 0.81 * s, 0.81 * s, edge)
    g.rect(x - 8 * s, y - 32 * s, s * 16, s, black)
    g.oval(x + s * 10, y - s * 43, s, s, rim)
    g.animate('light', x + s * 10, y - s * 43, 3.8 * s, rim)
}
export function phones(a: Artwork, x: number, y: number, s: number, c: number) {
    const { front: g, p } = a
    arc(g, x, y, 16 * s, 19 * s, p.ink, 2.95, 6.49, 4 * s)
    arc(g, x, y, 18 * s, 22 * s, c, 3.36, 5.81, 1.14 * s)
    arc(g, x, y, 17 * s, 20 * s, p.stone, 3.91, 5.32, 2.6 * s)
    for (const d of [-1, 1]) {
        const u = x + 14 * s * d
        g.oval(u, y + 5 * s, s * 6.8, s * 10, p.ink)
        g.oval(u + d * 2 * s, y + 5 * s, s * 4.1, s * 8, steel)
        g.oval(u + d * 3 * s, y + 5 * s, s * 3.1, s * 6.47, c)
        g.oval(u + d * 3 * s, y + 5 * s, s * 2.2, s * 5.6, black)
        g.line(u + 4 * s * d, y - 5 * s, u + 3 * s * d, y - 2 * s, edge, 1.3 * s)
    }
    g.path(
        [
            [x - 15 * s, y + 13 * s],
            [x - 16 * s, y + 18 * s],
            [x - 26 * s, y + 22 * s],
            [x - 35 * s, y + 23 * s],
            [x - 47 * s, y + 22 * s]
        ],
        p.ink,
        1.4 * s
    )
}

function booth(a: Artwork) {
    const { front: g, p } = a
    timber(a, g, 117, 14, 276, 110, 0x67382f)
    const trim = mix(p.ink, 0x251c22, 0.45)
    g.rect(126, 19, 258, 101, p.ink)
    g.rect(130, 24, 251, 94, 0x231d29)
    for (let j = 0; j < 31; j++) {
        const x = 131 + 8 * j
        timber(a, g, x, 25, 8, 84, mix(0x673d2c, trim, 0.35 + 0.27 * sin(j * 0.58)))
    }
    g.fade(194, 26, 116, 84, 0x39242b, 0x704837)
    for (const x of [139, 170, 314, 345]) {
        g.rect(x, 35, 26, 58, trim)
        for (let j = 0; j < 7; j++) {
            const c = mix(0x63494e, p.ink, 0.27 + 0.14 * sin(j * 3.5))
            g.rect(x + 2 + j * 3, 38, 2, 53, c)
            g.rect(x + 2 + j * 3, 38, 1, 53, mix(c, 0xe5ad6e, 0.17))
        }
    }
    for (const x of [212, 291]) {
        g.rect(x, 23, 1, 20, trim)
        g.oval(x, 43, 8, 6, trim)
        g.oval(x, 48, 8, 2, p.sun)
        g.glow(x, 52, 35, gold, 0.61, 1.43)
    }
    g.line(237, 108, 237, 72, black, 2)
    g.line(237, 74, 258, 49, steel, 1.85)
    g.line(256, 49, 273, 54, black, 3)
    g.path(
        [
            [233, 79],
            [237, 70],
            [234, 59],
            [242, 43],
            [255, 43],
            [258, 51]
        ],
        black,
        1.36
    )
    // Suspended microphone and pop screen can be seen through the booth glass.
    turned(
        g,
        258,
        47,
        [
            [0, 3],
            [4, 5],
            [13, 4, 0.36],
            [17, 4, -0.12],
            [19, 3]
        ],
        steel,
        p.ink,
        p.glass,
        0.23,
        0.8
    )
    for (let j = 0; j < 5; j++) g.span(255, 52 + 1.54 * j, 7, 0x403543)
    g.path(
        [
            [251, 47],
            [254, 64],
            [262, 63],
            [266, 47]
        ],
        black,
        1.36
    )
    g.oval(270, 59, 5, 10, black)
    g.oval(270, 59, 4, 8, 0x403443)
    g.path(
        [
            [270, 67],
            [266, 71],
            [250, 69],
            [234, 74]
        ],
        p.ink,
        1.47
    )
    g.line(283, 79, 283, 105, p.ink, 1.4)
    g.poly(
        [
            [272, 72],
            [294, 68],
            [296, 82],
            [274, 85]
        ],
        p.ink
    )
    g.poly(
        [
            [274, 73],
            [293, 70],
            [294, 80],
            [276, 83]
        ],
        p.glass
    )
    for (let k = 0; k < 3; k++) g.line(277, 75 + 2 * k, 291, 73 + 2 * k, p.stone, 0.6)
    g.glow(257, 52, 36, 0xffaa54, 0.22)
    for (const x of [182, 195, 356])
        for (let j = 0; j < 77; j++) {
            const u = x - j * 0.48
            for (let k = 0; k < (x === 195 ? 3 : 10); k++) g.shade(u + k, j + 25, p.glass, 0.113)
        }
    g.rect(238, 13, 36, 15, p.ink)
    g.rect(240, 15, 32, 11, 0x982739)
    type(g, 'REC', 248, 17, 0xffdecb)
    g.oval(244, 20, 1.92, 1.92, coral)
    g.glow(245, 20, 19, 0xff3139, 0.37)
    g.animate('light', 244, 20, 4, coral)
}

function display(a: Artwork, x: number, y: number, w: number, h: number) {
    const { p, front: g, rng: r } = a
    g.rect(x - 6, y + h, 12, 9, p.ink)
    g.rect(x - w / 2 - 3, y - 3, w + 6, h + 6, black)
    g.fade(x - w / 2, y, w, h, 0x1d1f35, 0x2f3049)
    const u = x - w / 2 + 4
    for (let i = 0; i < 12; i++) g.rect(u + i * 5, y + 2, 4, 2, i % 3 ? steel : edge)
    for (let i = 0; i < 12; i++) g.rect(u + 12 + (i * (w - 17)) / 12, y + 7, 0.55, h - 10, 0x39435b)
    for (let i = 0; i < 6; i++) {
        const v = y + ((h - 9) * i) / 6 + 7,
            hue = trackColors[i]
        g.rect(u, v, 10, 4, hue)
        const u0 = u + r.int(13, 23),
            length = r.int(26, w - 32)
        g.rect(u0, v, length, 4, mix(hue, p.ink, 0.27))
        for (let j = 0; j < length; j++) {
            const t = r.unit() * 1.6
            g.rect(u0 + j, v + 1.9 - t, 1, t * 2 + 0.22, mix(hue, p.sun, r.unit() * 0.72))
        }
    }
    g.rect(x + w * 0.18, y + 4, 0.65, h - 5, coral)
    g.glow(x, y + h / 2, w * 0.8, 0x4c6cc2, 0.16, 0.63)
}

function mixBoard(a: Artwork, x: number, y: number, w: number, h: number, n: number) {
    const { p, front: g, rng: r, view: v } = a
    const left = x - w / 2,
        right = x + w / 2,
        far = v.recede(h * 2.15),
        top = v.v(y, far)
    const col = w / n
    const at = (j: number, k: number) => v.point(left + col * j, y, far + (1 - far) * k)
    g.poly(v.plane(left, right, y, far, 1), p.ink)
    for (let j = 0; j < n; j++) {
        const tone = j % 8 < 4 ? 0x454550 : 0x354152,
            c = trackColors[Math.floor(j / 6) % 6]
        const u = left + col * j
        g.poly(v.plane(u + 0.4, u + col - 0.34, y, far, 1), tone)
        g.line(...at(j, 0.45), ...at(j + 1, 0.45), c, 1.2)
        g.poly(v.plane(u + col * 0.11, u + col * 0.89, y, far, far + 0.09 * (1 - far)), p.ink)
        for (let k = 0; k < 4; k++) {
            const [u1, v1] = at(j + 0.5, 0.13 + k * 0.087)
            g.oval(u1, v1, col * 0.209, col * 0.171, p.ink)
            g.oval(u1, v1 - 0.82, col * 0.192, col * 0.147, k === 0 ? c : steel)
            g.dot(u1 + sin(j) * 0.4, v1 - 1.44, p.glass)
        }
        g.line(...at(j + 0.5, 0.55), ...at(j + 0.5, 0.882), black, 1.54)
        for (let k = 0; k < 7; k++)
            g.line(...at(j + 0.1, 0.55 + k * 0.055), ...at(j + 0.27, 0.55 + k * 0.055), edge, 0.48)
        g.line(...at(j + 0.12, 0.495), ...at(j + 0.84, 0.495), mix(c, p.sun, 0.47), 1.6)
        for (let i = 0; i < 3; i++)
            g.line(...at(j + 0.19 + i * 0.16, 0.49), ...at(j + 0.19 + i * 0.16, 0.5), black, 0.54)
        const [cx, cy] = at(j + 0.5, 0.58 + r.unit() * 0.27)
        g.rect(cx - col * 0.27, cy, col * 0.55, 3, black)
        g.rect(cx - col * 0.25, cy - 0.9, col * 0.52, 2.1, j % 6 ? 0xe5dfc3 : c)
        for (let k = 0; k < 2; k++)
            g.rect(...at(j + 0.18 + k * 0.4, 0.92), col * 0.29, 2.1, r.unit() > 0.51 ? mint : coral)
    }
    timber(a, g, left - 4, y, w + 8, 11, 0x472629)
    lip(a, g, left, y + 11, w, 13, 0.68)
    const u = v.u(left, far)
    g.animate('meters', u, top + 3, w * far, mint, n)
}

export function recording(a: Artwork) {
    const { p, front: g } = a,
        m = interior(a)
    const v = new View(256, 58, 186, 219)
    roomShell(a, { view: v, side: 54, wall: m.wood, floor: 'carpet', roof: 21 })
    for (let j = 0; j < 7; j++) {
        const x = 30 + j * 70
        timber(a, g, x, 13, 65, 123, m.dark)
        for (let k = 0; k < 10; k++) {
            const u = x + 3 + 6 * k
            g.rect(u, 15, 4, 114, 0x713d2f)
            g.rect(u, 16, 1, 114, 0xa55e46)
        }
    }
    for (const x of [28, 428]) {
        g.rect(x, 42, 51, 94, black)
        for (let j = 0; j < 9; j++) {
            const u = x + 4 + j * 5
            g.rect(u, 45, 4, 87, 0x2b2437)
            g.rect(u, 45, 1, 87, 0x6b4251)
        }
    }
    booth(a)
    timber(a, g, 7, 144, 496, 81, m.dark)
    timber(a, g, 0, 132, 512, 15, m.wood)
    for (const x of [75, 439]) {
        speaker(a, x, 138, 1.6, coral)
        for (let j = 0; j < 6; j++) {
            const y = 154 + j * 9
            metal(a, g, x - 39, y, 78, 9, black)
            for (let k = 0; k < 10; k++) g.oval(x - 32 + k * 6, y + 4, 1.89, 1.86, k % 4 ? edge : coral)
        }
    }
    display(a, 256, 81, 88, 47)
    for (const x of [177, 335]) speaker(a, x, 137, 1.06, mint)
    for (const x of [139, 371]) {
        g.oval(x, 143, 18, 2, p.ink)
        g.line(x, 141, x, 111, steel, 3)
        phones(a, x, 125, 0.86, 0x8a9cbd)
    }
    timber(a, g, 36, 217, 445, 47, m.wood)
    mixBoard(a, 256, 222, 349, 118, 40)
    g.glow(256, 138, 103, 0x719bff, 0.27, 0.7)
    for (const x of [70, 440]) g.glow(x, 74, 94, 0xff7c39, 0.26)
}
