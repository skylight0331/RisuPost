import { Artwork, mix, PI, sin, cos, type Point } from './paints'
import { View } from './perspective'
import { timber, ashlar, metal, lip } from './surface'
import { interior, roomShell, windowBay, lightPatch } from './room'
import { arc, turned } from './lathe'
import { cask } from './inn'
import { arch } from './masonry'

const coal = 0x211a22,
    rust = 0x7f3f2f,
    firelight = 0xff8739,
    steel = 0x667285
function link(a: Artwork, x: number, y: number, h: number, s = 1) {
    const { p, front: g } = a
    for (let i = 0; i < h; i++) {
        const v = y + i * 4.4 * s
        if (i % 2 === 0) {
            arc(g, x, v, 2 * s, 3 * s, p.ink, 0, PI * 2, 1.6 * s)
            arc(g, x, v, 2 * s, 3 * s, 0xab6b49, 0.27 * PI, 1.19 * PI, 0.67 * s)
        } else {
            g.line(x, v - 2 * s, x, v + 2 * s, coal, 2 * s)
            g.line(x, v - 2 * s, x, v + 2 * s, rust, 0.72 * s)
        }
    }
}
function burn(a: Artwork, x: number) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    ashlar(g, x - 81, 55, 162, 103, 0x683635, 0x351821, 0xe57432, 11)
    arch(g, x, 148, 57, 91, 11, 0x643438, 0xe56c2b, p.ink, coal)
    for (let k = 0; k < 6; k++) {
        const y = 92 + 8 * k
        for (let j = 0; j < 7; j++) {
            const u = x - 44 + 14 * j - (k % 2) * 7
            g.rect(u, y, 13, 7, mix(coal, rust, 0.15 + k * 0.09 + r.unit() * 0.19))
            g.span(u, y + 6, 12, mix(coal, firelight, k * 0.096))
        }
    }
    g.glow(x, 133, 78, 0xff5708, 0.82)
    for (let i = 0; i < 44; i++) {
        const u = x + r.int(-55, 48),
            v = r.int(133, 143),
            w = r.int(4, 9)
        const c = r.one([p.ink, coal, 0xe94b18, 0x9f2f1c, 0x49262c])
        g.poly(
            [
                [u - w, v],
                [u - w * 0.41, v - 4],
                [u + w * 0.72, v - 3],
                [u + w, v],
                [u + w * 0.34, v + 3],
                [u - w * 0.52, v + 2]
            ],
            c
        )
        g.line(u - w, v, u - w * 0.41, v - 4, r.one([firelight, 0xce5424, 0xffcc77]), 0.78)
    }
    for (const [d, s] of [
        [-40, 25],
        [38, 22],
        [-13, 45],
        [18, 34],
        [5, 51]
    ])
        g.animate('fire', x + d, 135, s, 0xff912f)
    for (let i = -3; i <= 3; i++) {
        const u = x + 21 * i
        g.line(u, 143, u + 4, 128, 0x241f28, 3)
        g.line(u, 143, u + 4, 128, rust, 1)
    }
    ashlar(g, x - 91, 143, 182, 37, m.dark, p.ink, 0xe17736, 10)
    metal(a, g, x - 93, 142, 186, 8, 0x683937, 8)
    g.span(x - 91, 142, 181, 0xff7d2f)
    g.glow(x, 144, 102, 0xfa5613, 0.47, 0.65)
    // Heat-darkened hood, two thicknesses of sheet stock and rolled seams.
    turned(
        g,
        x,
        -6,
        [
            [0, 26],
            [29, 26, 0.07],
            [32, 31, -0.39],
            [35, 31, 0.31]
        ],
        0x604445,
        coal,
        0xffac55,
        0.18,
        0.4
    )
    for (let j = 0; j < 8; j++) {
        const t = j / 4 - 1,
            c = mix(coal, 0x836254, 0.17 + cos(3 * t + 1) * 0.16 + r.unit() * 0.2)
        const u = x + 34 * t,
            v = x + 86 * t
        g.poly(
            [
                [u, 29],
                [u + 8.65, 29],
                [v + 21.72, 69],
                [v, 69]
            ],
            c
        )
        g.line(u, 29, v, 69, coal, 2)
        g.line(u + 1, 29, v + 1, 69, 0x976041, 0.78)
        for (let k = 0; k < 4; k++) {
            const f = 0.12 + 0.24 * k,
                dx = u + (v - u) * f
            g.oval(dx + 3, 29 + 40 * f, 1.1, 1.1, p.ink)
            g.dot(dx + 2.75, 28.4 + 40 * f, 0xc48152)
        }
    }
    metal(a, g, x - 93, 66, 186, 10, 0x533536, 12)
    g.rect(x - 89, 75, 178, 5, coal)
    g.span(x - 88, 79, 175, 0xe86d23)
    for (const d of [-1, 1]) {
        link(a, x + d * 69, 59, 12, 0.9)
        g.ring(x + d * 69, 108, 6, p.ink, 2)
        arc(g, x + d * 69, 108, 6, 6, firelight, 1.76, 3.46, 0.84)
    }
    g.glow(x, 84, 65, 0xff6b23, 0.46, 0.58)
}
function tongs(a: Artwork, x: number, y: number, h: number, s: number) {
    const { front: g, p } = a
    for (const d of [-1, 1]) {
        const points: Point[] = [
            [x + d * 5 * s, y],
            [x, y + 0.72 * h],
            [x - d * 4 * s, y + 0.87 * h],
            [x - d * 2 * s, y + h]
        ]
        g.path(points, p.ink, 3 * s)
        g.path(points, mix(steel, p.ink, 0.5), 1.62 * s)
        g.line(x + 5 * d * s, y, x, y + 0.72 * h, rust, 0.73 * s)
    }
    g.oval(x, y + h * 0.72, 3 * s, 3 * s, rust)
    g.oval(x, y + h * 0.72, 1.6 * s, 1.6 * s, p.ink)
    g.dot(x - s, y + h * 0.72 - s, firelight)
}
function hanging(a: Artwork, x: number) {
    const { front: g, p } = a
    timber(a, g, x, 49, 92, 12, 0x69412f)
    for (let k = 0; k < 4; k++) {
        const u = x + 12 + 22 * k
        g.oval(u, 55, 4, 4, p.ink)
        g.oval(u, 54, 2.56, 2.56, rust)
        g.oval(u - 1, 53, 1.42, 0.78, firelight)
        if (k % 2) tongs(a, u, 55, 48 + 5 * k, 1)
        else {
            g.line(u, 54, u + 2, 124, p.ink, 4)
            g.line(u, 54, u + 2, 124, 0x9e5a31, 2)
            for (let j = 0; j < 5; j++) g.span(u, 99 + 4 * j, 4, 0x372532)
            metal(a, g, u - 9, 59, 20, k === 0 ? 12 : 21, 0x454759)
            g.line(u - 9, 60, u + 8, 60, firelight)
        }
    }
}
function anvil(a: Artwork, x: number, y: number) {
    const { front: g, p, rng: r } = a
    const st = 0x393644
    g.oval(x + 5, y + 86, 62, 17, p.ink)
    for (let j = 0; j < 17; j++) {
        const t = (j * PI) / 17
        const u = x + cos(t) * 48,
            v = y + 49 + sin(t) * 10
        timber(a, g, u - 7, v - 6, 9, 40, mix(rust, coal, r.unit() * 0.65))
    }
    g.oval(x, y + 44, 51, 11, 0x965430)
    for (let i = 0; i < 7; i++) arc(g, x - 1, y + 43, 47 - i * 6, 9 - i, 0x713323, 0, 2 * PI, 0.85)
    for (let k = 0; k < 2; k++) {
        const v = y + 53 + 26 * k
        arc(g, x - 1, v, 48, 11, coal, 0, PI, 5)
        arc(g, x - 1, v, 48, 11, 0x80605b, 0, PI, 1)
        for (let j = 1; j < 9; j++) {
            const t = (j * PI) / 9
            g.oval(x - 1 + cos(t) * 47, v + sin(t) * 11 + 2, 1.8, 1.69, p.ink)
            g.dot(x - 1 + cos(t) * 47, v + sin(t) * 11 + 1, 0xb2764e)
        }
    }
    g.oval(x - 3, y + 44, 41, 6, coal)
    const pts = (list: Point[]): Point[] => list.map(([u, v]) => [x + u, y + v])
    g.poly(
        pts([
            [-61, 1],
            [47, 1],
            [45, 13],
            [32, 14],
            [21, 20],
            [12, 29],
            [18, 35],
            [32, 38],
            [32, 45],
            [-35, 45],
            [-34, 38],
            [-19, 34],
            [-15, 25],
            [-21, 19],
            [-33, 16],
            [-47, 12]
        ]),
        0x171b27
    )
    g.poly(
        pts([
            [-30, 13],
            [28, 13],
            [15, 21],
            [7, 29],
            [13, 35],
            [21, 39],
            [-25, 39],
            [-14, 34],
            [-10, 24],
            [-21, 16]
        ]),
        st
    )
    g.poly(
        pts([
            [-62, 0],
            [-25, -2],
            [48, -2],
            [44, 5],
            [-26, 6]
        ]),
        0x7b8793
    )
    g.poly(
        pts([
            [-62, 1],
            [-42, 6],
            [-26, 6],
            [-32, 15],
            [-50, 10]
        ]),
        0x414352
    )
    g.line(x - 61, y + 1, x - 33, y + 14, 0xee8541, 1.2)
    metal(a, g, x - 27, y + 4, 72, 9, 0x4b4a51)
    g.span(x - 27, y + 4, 71, 0xffa34d)
    g.poly(
        pts([
            [-25, 39],
            [-12, 28],
            [-15, 35],
            [-9, 38]
        ]),
        0x785043
    )
    g.flecks(r, x - 12, y + 16, 21, 20, 45, 0xb14c28, 0.48, 2)
    g.rect(x - 34, y + 38, 66, 5, 0x353443)
    g.span(x - 34, y + 38, 66, steel)
    for (const d of [-1, 1]) {
        g.rect(x + d * 24, y + 39, 5, 6, coal)
        g.span(x + d * 24, y + 39, 5, rust)
    }
    // The unquenched blank casts a narrow hot line across the worn face.
    g.poly(
        pts([
            [-41, 1],
            [-35, -3],
            [18, -3],
            [34, 0],
            [14, 3],
            [-36, 3]
        ]),
        0xdd3222
    )
    g.poly(
        pts([
            [-40, 0],
            [-29, -1.4],
            [13, -1.8],
            [31, 0],
            [-28, 1.62]
        ]),
        0xffc353
    )
    g.line(x - 33, y, x + 9, y - 0.6, 0xfff4a3, 1.31)
    g.glow(x - 15, y, 49, 0xff5916, 0.75, 0.34)
    g.glow(x - 16, y, 32, 0xffab30, 0.47, 0.11)
    g.animate('light', x - 13, y, 11, firelight)
    // Hammer leaning across the heel.
    g.line(x + 25, y - 10, x + 74, y - 37, coal, 8)
    g.line(x + 25, y - 10, x + 74, y - 37, 0x884527, 5)
    g.line(x + 25, y - 10, x + 74, y - 37, 0xdc9457, 1)
    for (let j = 0; j < 6; j++) g.line(x + 54 + 3 * j, y - 25 - 1.6 * j, x + 55 + 3 * j, y - 21 - 1.6 * j, coal, 1.36)
    g.poly(
        pts([
            [9, -18],
            [33, -20],
            [42, -15],
            [42, -8],
            [34, -4],
            [9, -3]
        ]),
        coal
    )
    metal(a, g, x + 11, y - 17, 23, 12, 0x505362)
    g.span(x + 12, y - 17, 21, firelight)
    g.span(x + 11, y - 6, 22, 0xff6923)
    g.rect(x + 15, y - 16, 2, 9, p.stone)
    g.glow(x + 19, y - 2, 33, 0xff8333, 0.33, 0.62)
}

export function smithy(a: Artwork) {
    const { front: g, p } = a,
        m = interior(a)
    const v = new View(221, 91, 178)
    roomShell(a, {
        view: v,
        side: 45,
        roof: 18,
        wall: mix(p.stone, 0x664437, 0.42),
        brick: true,
        floor: 'stone',
        outside: 'valley'
    })
    windowBay(a, 53, 34, 87, 94, 3)
    for (const x of [42, 141, 327, 445]) {
        timber(a, g, x, -5, 14, 195, m.dark)
        metal(a, g, x - 1, 137, 16, 9, p.ink)
    }
    timber(a, g, 0, 11, 512, 16, m.dark)
    lightPatch(a, 55, 177, 86, 75, 3, 0.67)
    burn(a, 246)
    hanging(a, 346)
    for (const x of [19, 462]) {
        for (let j = 0; j < 5; j++) link(a, x + j * 9, 2, 16 + j * 4)
    }
    for (const x of [20, 334]) {
        timber(a, g, x, 143, 147, 13, 0x5c3426)
        for (let k = 0; k < 2; k++) timber(a, g, x + 9 + 113 * k, 154, 13, 44, m.wood)
        g.span(x, 143, 147, 0xa56e43)
        lip(a, g, x, 155, 145, 12)
    }
    timber(a, g, 33, 59, 120, 11, 0x4d2824)
    timber(a, g, 32, 109, 118, 9, m.wood)
    for (const u of [34, 145]) timber(a, g, u, 58, 7, 85, 0x75462f)
    for (let j = 0; j < 3; j++) {
        const x = 44 + j * 39
        g.line(x, 42, x, 142, p.ink, 5)
        g.line(x, 43, x, 63, 0xdb9d4d, 3)
        metal(a, g, x - 11, 60, 24, 4, 0xa2602b)
        g.poly(
            [
                [x - 5, 65],
                [x + 5, 65],
                [x + 4, 132],
                [x, 142],
                [x - 4, 132]
            ],
            steel
        )
        g.poly(
            [
                [x, 65],
                [x + 5, 65],
                [x, 142]
            ],
            p.glass
        )
        g.line(x - 3, 68, x - 3, 126, p.shade)
        g.oval(x, 42, 4, 4, 0xb67843)
        g.span(x - 5, 109, 12, 0x714636)
        g.span(x - 5, 110, 12, 0xe1a766)
    }
    cask(a, 371, 222, 1.69)
    g.oval(371, 149, 22, 4, 0x415166)
    g.oval(369, 148, 18, 1, p.glass)
    g.animate('steam', 374, 150, 37, p.glass)
    g.animate('steam', 363, 148, 44, p.glass)
    cask(a, 94, 229, 1.38)
    link(a, 344, 0, 26, 1.32)
    anvil(a, 266, 162)
    g.glow(266, 235, 83, 0xea622a, 0.15, 0.97)
    g.glow(191, 153, 107, firelight, 0.22, 0.77)
    g.glow(412, 174, 146, coal, 0.45)
}
