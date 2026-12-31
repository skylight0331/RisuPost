import { Artwork, Layer, PI, sin, cos, mix, type Point } from './paints'
import { material } from './masonry'
import { candle, roseWindow } from './hall'
import { arc, turned } from './lathe'
import { timber, metal } from './surface'

const gold = 0xc98a48,
    bronze = 0x7e4040,
    ink = 0x131126,
    rose = 0xf479a1,
    paper = 0xf7d299
export function chain(g: Layer, x: number, y: number, n: number, k: number, c: number) {
    for (let i = 0; i < n; i++) {
        const w = i % 2 ? 1.81 : 0.91,
            u = x + sin(i * 0.71) * 0.42,
            v = y + i * 5 * k
        arc(g, u, v, w * k, 3.6 * k, ink, 0, PI * 2, 1.83 * k)
        arc(g, u, v, w * k, 3.61 * k, c, -0.72, 2.61, 0.63 * k)
    }
}
export function runeWheel(g: Layer, x: number, y: number, s: number, c: number, t: number) {
    const coord = (q: number, r: number): Point => [x + s * cos(q) * r, y + s * sin(q) * r]
    for (let i = 0; i < 24; i++) {
        const q = (i * PI) / 12 + t * 0.07
        const u = coord(q, 1.06),
            v = coord(q, 1.19)
        g.line(...u, ...v, c, i % 6 === 0 ? 1.47 : 0.57)
        if (i % 2 === 0) g.line(...coord(q - 0.04, 1.13), ...coord(q + 0.04, 1.13), c, 0.8)
        if (i % 3 === 0) g.oval(...v, 1.17, 1.15, paper)
        if (i % 4 === 0) g.line(...coord(q + 0.18, 0.48), ...coord(q - 0.6, 0.21), c, 0.51)
    }
    for (let i = 0; i < 4; i++) {
        const q = -t * 0.21 + (i * PI) / 2
        const [u, v] = coord(q, 0.96)
        g.oval(u, v, 2.17, 2.16, paper)
        g.glow(u, v, 11, c, 0.62)
    }
}
export function altar(a: Artwork, x: number) {
    const { front: g, rng: r, p } = a
    g.ring(x, 73, 50, bronze, 2.34)
    g.ring(x, 73, 50.68, rose, 0.76)
    g.ring(x, 73, 23, paper, 0.66)
    g.oval(x, 73, 10, 10, ink)
    g.ring(x, 73, 10, rose, 0.72)
    g.poly(
        [
            [x, 64],
            [x + 5, 72],
            [x, 82],
            [x - 5, 72]
        ],
        rose
    )
    g.poly(
        [
            [x, 64],
            [x + 1, 73],
            [x - 5, 72]
        ],
        paper
    )
    g.glow(x, 73, 21, rose, 0.59)
    g.animate('runes', x, 73, 41, rose)
    for (const d of [-1, 1]) {
        const u = x + d * 58,
            v = d < 0 ? 56 : 70
        chain(g, u, 1, Math.floor(v / 4.2), 0.84, gold)
        g.poly(
            [
                [u, v],
                [u - 7, v + 7],
                [u - 6, v + 19],
                [u, v + 27],
                [u + 6, v + 19],
                [u + 7, v + 7]
            ],
            bronze
        )
        g.oval(u, v + 12, 5, 7, rose)
        g.oval(u, v + 12, 2.14, 5, paper)
        g.glow(u, v + 12, 24, rose, 0.5)
        g.animate('light', u, v + 12, 8, rose)
        const b = x + 33 * d
        candle(a, g, b, 123, 19)
        candle(a, g, b + 11 * d, 123, 13)
        for (const u0 of [b, b + 11 * d]) {
            turned(
                g,
                u0,
                118,
                [
                    [0, 2],
                    [2, 4],
                    [5, 6]
                ],
                gold,
                ink,
                p.sun
            )
        }
        const q = (u: number, v: number): Point => [x + d * u, v]
        g.poly([q(0, 116), q(21, 106), q(26, 119), q(0, 125)], bronze)
        g.poly([q(0, 115), q(15, 105), q(21, 105), q(25, 118), q(9, 120), q(0, 124)], paper)
        for (let j = 0; j < 5; j++)
            g.line(
                ...q(3, 115 + j * 1.68),
                ...q(19 + j * 0.3, 109 + j * 1.64),
                mix(bronze, paper, r.unit() * 0.53),
                0.74
            )
        for (let j = 0; j < 4; j++) {
            const u0 = x + d * (16 + 8 * j)
            turned(
                g,
                u0,
                131,
                [
                    [0, 2.3],
                    [17, 1.6],
                    [24, 2.4]
                ],
                gold,
                ink,
                paper,
                0.21,
                0.66
            )
        }
    }
    g.rect(x - 12, 131, 24, 27, 0x64203a)
    g.poly(
        [
            [x - 12, 157],
            [x + 12, 157],
            [x, 171]
        ],
        0x64203a
    )
    g.path(
        [
            [x - 10, 131],
            [x - 10, 156],
            [x, 168],
            [x + 10, 156],
            [x + 10, 131]
        ],
        gold,
        0.97
    )
    g.ring(x, 145, 7, paper, 0.67)
    g.line(x, 134, x, 158, paper, 0.71)
    g.animate('motes', x, 90, 95, rose, 91)
}
export function memorial(a: Artwork, x: number) {
    const { front: g, p } = a,
        m = material(a)
    roseWindow(a, x, 83, 29, 0x766ace)
    g.oval(x, 83, 10, 10, ink)
    g.ring(x, 83, 10, gold, 0.77)
    g.rect(x - 1, 75, 2, 16, m.lit)
    g.rect(x - 6, 80, 12, 2, m.lit)
    for (const d of [-1, 1]) {
        const u = x + d * 32
        turned(
            g,
            u,
            103,
            [
                [0, 6],
                [3, 6],
                [6, 3.5],
                [14, 3],
                [16, 6],
                [23, 4.7]
            ],
            m.body,
            m.dark,
            p.sun
        )
        g.oval(u, 103, 6, 1.5, m.seam)
        for (let j = 0; j < 6; j++) {
            const q = j * 1.27 + u
            const u0 = u + 7 * cos(q),
                v = 95 + 7 * sin(q)
            g.line(u, 104, u0, v, 0x537d59, 0.78)
            g.oval(u0, v, 3, 2.21, p.glass)
            g.oval(u0 + 0.81, v + 0.75, 1.83, 1.46, p.lit)
        }
        g.rect(x + 46 * d - 3, 140, 6, 39, m.dark)
        for (let j = 0; j < 5; j++) g.oval(x + 46 * d, 144 + j * 7, 1.47, 1.47, m.lit)
        for (let j = 0; j < 4; j++) {
            const u = x + (23 + j * 8) * d
            candle(a, g, u, 188 + (j % 2) * 6, 9 + ((j * 11) % 14))
            g.oval(u, 188 + (j % 2) * 6, 5, 1.49, m.body)
        }
        chain(g, x + d * 65, 0, 17, 0.82, m.lit)
        g.ring(x + d * 65, 74, 5, gold, 1.37)
        g.poly(
            [
                [x + 65 * d - 4, 79],
                [x + 65 * d + 4, 79],
                [x + d * 65, 92]
            ],
            gold
        )
    }
    for (let i = 0; i < 2; i++) {
        g.rect(x - 19, 143 + 18 * i, 38, 1, gold)
        g.rect(x - 18 + i * 36, 143, 1, 19, gold)
    }
    g.glow(x, 171, 42, 0x916dd8, 0.31, 1.52)
}

export function bunk(a: Artwork) {
    const { front: g, p, rng: r } = a,
        m = material(a)
    const cloth = mix(0x526967, p.shade, 0.38)
    g.rect(248, 103, 152, 2, p.ink)
    g.rect(248, 105, 152, 3, m.body)
    for (const x of [251, 392]) g.line(x, 107, x, 142, p.ink, 2.24)
    for (let i = 0; i < 3; i++) {
        const u = 274 + i * 8
        g.rect(u, 85 + (i % 2) * 4, 7, 17 - (i % 2) * 4, i === 1 ? p.shade : m.dark)
        g.rect(u + 1, 90, 5, 6, m.lit)
    }
    turned(
        g,
        324,
        91,
        [
            [0, 6],
            [11, 5]
        ],
        m.lit,
        p.ink,
        p.sun,
        0.22
    )
    g.oval(324, 91, 6, 1.44, m.seam)
    for (let j = 0; j < 4; j++) {
        const u = 272 + 18 * j
        for (let i = 0; i < 4; i++) g.line(u + 3 * i, 116, u + 3 * i - 1, 127, m.lit, 0.66)
        if (j !== 3) g.line(u - 2, 124, u + 10, 118, m.lit, 0.72)
    }
    g.rect(257, 145, 151, 13, m.seam)
    for (let j = 0; j < 94; j++) {
        const x = 308 + j,
            h = 135 + sin(j * 0.15) * 1.64 + sin(j * 0.54) * 0.64
        g.fade(x, h, 1, 163 - h, mix(cloth, p.glass, 0.31 + 0.21 * cos(j * 0.26)), mix(cloth, p.ink, 0.51), 11)
    }
    for (const u of [311, 317, 388]) g.line(u, 136, u, 162, m.lit, 1.26)
    for (const x of [259, 404]) {
        metal(a, g, x, 126, 4, 64, p.stone)
        g.oval(x + 2, 126, 2, 2, p.glass)
    }
    timber(a, g, 145, 139, 72, 4, m.body)
    for (const x of [146, 212]) timber(a, g, x, 143, 4, 28, m.dark)
    turned(
        g,
        193,
        129,
        [
            [0, 5.33],
            [10, 5]
        ],
        p.stone,
        p.ink,
        m.lit,
        0.18
    )
    g.oval(193, 129, 5.34, 1.3, p.dark)
    for (let k = 0; k < 9; k++) g.span(153, 134 + k * 0.42, 26, mix(m.lit, m.seam, r.unit()))
    g.oval(239, 185, 16, 4, m.dark)
    turned(
        g,
        239,
        164,
        [
            [0, 11],
            [17, 9],
            [20, 9]
        ],
        p.stone,
        p.dark,
        m.lit,
        0.26
    )
    g.oval(239, 164, 11, 2.86, p.ink)
    arc(g, 239, 163, 9.27, 9.64, m.lit, PI, 2 * PI, 0.81)
    g.animate('motes', 211, 68, 73, p.glass, 109)
    g.animate('drop', 173, 90, 75, p.glass)
}
export function holdingDoor(a: Artwork, x: number) {
    const { front: g, p } = a,
        m = material(a)
    const steel = mix(p.stone, p.dark, 0.29)
    for (const d of [-1, 1]) {
        const u = x + 31 * d
        chain(g, x + 48 * d, 0, d === 1 ? 14 : 11, 1.26, m.lit)
        g.ring(x + 48 * d, d === 1 ? 90 : 72, 6.47, steel, 2.23)
        turned(
            g,
            u,
            119,
            [
                [0, 3.6],
                [4, 3.6],
                [16, 4.22]
            ],
            m.seam,
            m.dark,
            m.lit
        )
        const w = x + d * 63
        for (let k = 0; k < 2; k++) {
            const y = 197 + k * 18,
                r = 12 + k * 5,
                xx = w + 16 * d * k
            turned(
                g,
                xx,
                y - 31,
                [
                    [0, r],
                    [4, r + 0.8],
                    [16, r + 3],
                    [31, r]
                ],
                0x87533b,
                p.ink,
                p.gold,
                0.24,
                0.59
            )
            g.oval(xx, y - 31, r, r * 0.23, m.dark)
            g.oval(xx, y - 31, r - 1.54, r * 0.18, 0x623d30)
            for (const j of [4, 9, 23, 29]) arc(g, xx, y - 31 + j, r + 1.61, r * 0.26, steel, 0, PI, 2.46)
        }
    }
    g.rect(x - 17, 108, 35, 7, m.seam)
    g.rect(x - 17, 108, 35, 1, p.stone)
    for (let k = 0; k < 6; k++) g.oval(x - 15 + k * 6, 111.51, 0.89, 0.77, p.glass)
    g.ring(x, 113, 5.2, m.lit, 1.63)
    g.rect(x - 6, 114, 12, 11, m.dark)
    g.rect(x - 5, 114, 10, 10, mix(gold, m.seam, 0.5))
    g.oval(x, 118, 1.34, 1.32, p.ink)
    g.rect(x - 0.75, 118, 1.56, 4, p.ink)
    g.oval(x - 18, 145, 15, 2.19, p.ink)
    for (const k of [0, 5, 13]) arc(g, x - 18, 145, 5 + k, 1 + k * 0.17, p.stone, k * 0.32, PI * 1.32, 0.69)
    g.animate('drop', x - 18, 42, 103, p.glass)
}
export function conduit(a: Artwork, x: number) {
    const { front: g, p, rng: r } = a,
        m = material(a)
    const tint = 0x487370
    for (let k = 0; k < 2; k++) {
        const u = x + 41 + k * 55,
            v = 174 + 27 * k
        const w = 14 + 9 * k
        g.rect(u - w, -1, w * 2, v, p.ink)
        for (let j = -w + 1; j < w; j++)
            g.rect(u + j, 0, 1, v, mix(tint, m.dark, 0.12 + 0.38 * (1 + sin((j / w) * PI - 1))))
        for (let i = 0; i < 5; i++) {
            const y = v - 11 - i * (v / 5)
            metal(a, g, u - w - 2, y, 2 * w + 4, 7, p.stone)
            for (let z = 0; z < 4; z++) g.oval(u - w + 3 + 0.51 * w * z, y + 4, 1.26, 1.26, m.dark)
        }
        g.oval(u, v, w, w * 0.22, m.dark)
        g.oval(u, v - 1, w * 0.8, w * 0.14, p.ink)
        if (k === 0) {
            g.fade(u - 7, v, 14, 25, 0x3f827b, 0x81d7a4)
            g.animate('fall', u - 7, v, 14, 0xb9ffaf, 24)
            for (let j = 0; j < 4; j++) arc(g, u, v + 25, 7 + 4 * j, 2 + j, p.mint, 0.12, PI - 0.19, 0.81)
            const y = 131
            g.ring(u, y, 16, p.ink, 4)
            g.ring(u, y, 16, 0xbd4634, 2.73)
            for (let i = 0; i < 5; i++)
                g.line(u, y, u + 16 * cos(i * PI * 0.4), y + 16 * sin(i * PI * 0.4), 0xb54c39, 2.33)
            g.oval(u, y, 4.87, 4.92, p.ink)
            g.oval(u - 0.81, y - 0.82, 3.21, 3, p.stone)
        }
    }
    for (let j = 0; j < 22; j++) {
        const u = x - r.int(9, 39),
            y = r.int(155, 235)
        g.oval(u, y, r.int(1, 4), 0.76, mix(tint, p.sun, 0.36))
    }
}
