import { textureLayer } from './definition'
import { View } from './perspective'
import { ashlar, cast, lip, timber, metal as brushedMetal } from './surface'
import { boutique } from './boutique'
import {
    Layer,
    Artwork,
    W,
    H,
    Random,
    abs,
    min,
    max,
    sin,
    cos,
    PI,
    floor,
    round,
    mix,
    clip,
    hash,
    type Palette
} from './paints'
import { leaves, tuft, hedge, broadleaf } from './grove'

const glyphs: Record<string, number[]> = {
    A: [14, 17, 17, 31, 17, 17, 17],
    B: [30, 17, 17, 30, 17, 17, 30],
    C: [15, 16, 16, 16, 16, 16, 15],
    D: [30, 17, 17, 17, 17, 17, 30],
    E: [31, 16, 16, 30, 16, 16, 31],
    F: [31, 16, 16, 30, 16, 16, 16],
    G: [15, 16, 16, 23, 17, 17, 15],
    H: [17, 17, 17, 31, 17, 17, 17],
    I: [14, 4, 4, 4, 4, 4, 14],
    J: [7, 2, 2, 2, 2, 18, 12],
    K: [17, 18, 20, 24, 20, 18, 17],
    L: [16, 16, 16, 16, 16, 16, 31],
    M: [17, 27, 21, 21, 17, 17, 17],
    N: [17, 25, 21, 19, 17, 17, 17],
    O: [14, 17, 17, 17, 17, 17, 14],
    P: [30, 17, 17, 30, 16, 16, 16],
    Q: [14, 17, 17, 17, 21, 18, 13],
    R: [30, 17, 17, 30, 20, 18, 17],
    S: [15, 16, 16, 14, 1, 1, 30],
    T: [31, 4, 4, 4, 4, 4, 4],
    U: [17, 17, 17, 17, 17, 17, 14],
    V: [17, 17, 17, 17, 17, 10, 4],
    W: [17, 17, 17, 21, 21, 21, 10],
    X: [17, 17, 10, 4, 10, 17, 17],
    Y: [17, 17, 10, 4, 4, 4, 4],
    Z: [31, 1, 2, 4, 8, 16, 31],
    '2': [14, 17, 1, 2, 4, 8, 31],
    '4': [2, 6, 10, 18, 31, 2, 2],
    '0': [14, 17, 19, 21, 25, 17, 14],
    '7': [31, 1, 2, 4, 8, 8, 8],
    '1': [4, 12, 4, 4, 4, 4, 14],
    '-': [0, 0, 0, 14, 0, 0, 0],
    '5': [31, 16, 16, 30, 1, 1, 30],
    '6': [14, 16, 16, 30, 17, 17, 14],
    '8': [14, 17, 17, 14, 17, 17, 14],
    '9': [14, 17, 17, 15, 1, 1, 14],
    '=': [0, 31, 0, 0, 31, 0, 0],
    '/': [1, 1, 2, 4, 8, 16, 16],
    '.': [0, 0, 0, 0, 0, 0, 4],
    '(': [2, 4, 8, 8, 8, 4, 2],
    ')': [8, 4, 2, 2, 2, 4, 8],
    '3': [30, 1, 1, 14, 1, 1, 30],
    '+': [0, 4, 4, 31, 4, 4, 0],
    '·': [0, 0, 0, 4, 0, 0, 0]
}
export function type(g: Layer, str: string, x: number, y: number, c: number, scale = 1, v = false) {
    for (let i = 0; i < str.length; i++) {
        const data = glyphs[str[i]]
        if (!data) continue
        const xx = x + (v ? 0 : i * 6 * scale),
            yy = y + (v ? i * 9 * scale : 0)
        for (let j = 0; j < 7; j++)
            for (let k = 0; k < 5; k++) if (data[j] & (16 >> k)) g.rect(xx + k * scale, yy + j * scale, scale, scale, c)
    }
}
const copper = 0xd56a4d
const cream = 0xffe9bc
const indigo = 0x1d2349
const asphalt = 0x252036
const finish = (p: Palette, c: number, t = 0.5) => mix(p.shade, c, t * (0.63 + p.light * 0.37))

// Map a hand-built pixel facade onto the two edges of a receding wall.
// World coordinates of all floors, rails, signs and fixtures share a horizon.
export function project(
    target: Layer,
    source: Layer,
    width: number,
    height: number,
    x0: number,
    x1: number,
    base: number,
    end: number,
    eye: number,
    tint = 0,
    shadow = 0,
    drawHeight = height
) {
    const span = x1 - x0,
        h0 = max(1, base - eye),
        h1 = max(1, end - eye),
        w = abs(span)
    if (w < 1) return
    target.fine?.project(source, width, height, x0, x1, base, end, eye, tint, shadow, drawHeight)
    const start = max(0, min(x0, x1)),
        limit = min(W, max(x0, x1) + 1)
    const shades = new Map<number, number>()
    for (let x = round(start); x < limit; x++) {
        const q = clip((x - x0) / span)
        const scale = h0 * (1 - q) + h1 * q
        const column = min(width - 1, round(((q * h1) / scale) * (width - 1)))
        const sx = span < 0 ? width - 1 - column : column
        const bottom = eye + scale,
            dy = (drawHeight * scale) / h0
        const top = bottom - dy,
            step = height / dy
        for (let y = max(0, Math.ceil(top)); y < min(H, bottom); y++) {
            const color = source.pixels[floor((y - top) * step) * W + sx]
            if (!color) continue
            if (!shadow) target.pixels[y * W + x] = color
            else {
                let value = shades.get(color)
                if (value === undefined) {
                    value = mix(color, tint, shadow)
                    shades.set(color, value)
                }
                target.pixels[y * W + x] = value
            }
        }
    }
}

export function campus(a: Artwork, g: Layer) {
    const { p, rng: r, front: f } = a
    const eye = 119,
        cx = 256,
        base = 150
    const v = (a.view = new View(cx, eye, base))
    const concrete = mix(p.stone, p.glass, 0.64),
        sand = mix(concrete, p.sun, 0.14)
    const bronze = mix(p.stone, 0xba7954, 0.34),
        edge = mix(p.gold, concrete, 0.42)
    const back = facade(a, 'SCHOOL', 286, 152, 1)
    const wing = facade(a, 'SCHOOL', 208, 188, 2)
    const side = facade(a, 'SCHOOL', 137, 188, 4, true)
    g.fade(0, 142, W, 114, sand, p.shade)
    project(g, back, 286, 152, 126, 386, 146, 146, eye, p.air, 0.17, 89)
    project(g, wing, 208, 188, 0, 125, 158, 158, eye, p.air, 0.1, 122)
    project(g, side, 137, 188, 126, 166, 158, eye + (39 * 90) / 130, eye, p.shade, 0.26, 122)
    project(g, wing, 208, 188, 387, 512, 158, 158, eye, p.air, 0.07, 122)
    project(g, side, 137, 188, 386, 346, 158, eye + (39 * 90) / 130, eye, p.shade, 0.31, 122)
    for (let k = 0; k < 4; k++) {
        const u = 232 + k * 12
        box(g, u, 124, 12, 22, p.shade, concrete, p.dark)
        g.fade(u + 1, 125, 10, 19, p.glass, p.dark)
        g.span(u, 131, 11, p.dark)
        g.span(u + 1, 137, 11, sand)
        g.line(u + 3, 134, u + 3, 140, concrete)
    }
    g.poly(
        [
            [229, 121],
            [283, 121],
            [290, 126],
            [222, 126]
        ],
        p.shade
    )
    brushedMetal(a, g, 221, 120, 71, 4, concrete, 17)
    lip(a, g, 222, 124, 69, 11, 0.67)
    for (const u of [225, 284]) {
        g.rect(u, 124, 3, 22, p.shade)
        g.rect(u, 124, 1, 22, sand)
    }
    // Recessed clock tower, shadow on the classroom wing and projecting crown.
    cast(a, g, 275, 58, 21, 62, 0.5)
    g.rect(234, 37, 45, 83, p.shade)
    g.rect(236, 32, 41, 88, mix(p.shade, p.ink, 0.28))
    for (let i = 0; i < 8; i++) {
        const u = 237 + i * 5
        g.fade(u, 34, 3.6, 83, sand, bronze, 13)
        g.rect(u, 34, 1, 83, p.stone)
        for (let j = 0; j < 5; j++) g.span(u, 45 + j * 17, 3, p.shade)
    }
    for (const u of [234, 276]) {
        g.rect(u, 34, 2, 86, concrete)
        g.rect(u, 34, 0.7, 86, p.glass)
    }
    lip(a, g, 235, 34, 42, 10)
    cast(a, g, 235, 35, 42, 74, 0.17)
    box(g, 232, 30, 49, 5, concrete, p.glass, p.shade)
    g.rect(238, 28, 36, 2, p.stone)
    g.span(238, 27, 36, sand)
    g.rect(237, 108, 39, 10, mix(p.dark, 0x103c53, 0.31))
    type(g, 'SCHOOL', 239, 109, sand)
    g.oval(cx + 2, 66, 16, 16, p.shade)
    g.oval(cx, 63, 16, 16, edge)
    g.oval(cx, 63, 15.3, 15.3, p.ink)
    g.oval(cx, 63, 13, 13, mix(p.glass, cream, 0.71))
    for (let j = 0; j < 12; j++)
        g.rect(cx - 0.5 + sin((j * PI) / 6) * 11, 62.5 - cos((j * PI) / 6) * 11, 1.2, 1.2, p.dark)
    g.animate('clock', cx, 63, 10, p.ink)
    g.glow(cx, 63, 31, p.sun, p.night ? 0.23 : 0.09)
    g.flecks(r, 0, 151, W, 105, 2310, p.dark, 0.19, 5)
    for (let j = 0; j < 4; j++) {
        const x = 222 - j * 2,
            y = 145 + 1.65 * j
        g.rect(x, y, 68 + 4 * j, 1.7, p.shade)
        g.span(x, y, 68 + 4 * j, sand)
    }
    tiles(a, g, v, 12, 27)
    const lawn = leaves(a, 0x68a038),
        sakura = leaves(a, 0xf69cb7)
    if (!p.cold) {
        sakura[0] = mix(sakura[1], 0x71374c, 0.19)
        sakura[1] = mix(sakura[1], sakura[2], 0.45)
    }
    const petal = mix(sakura[3], 0xffdee1, p.night ? 0.24 : 0.5)
    for (const d of [-1, 1]) {
        const ray = (u: number, s: number) => v.point(cx + u * d, base, s)
        const far = 1,
            near = v.ground(209)
        const strip = (u: number, end: number, c: number) =>
            g.poly([ray(u, far), ray(end, far), ray(end, near), ray(u, near)], c)
        strip(17, 119, lawn[2])
        strip(16, 17, lawn[1])
        strip(15, 16, sand)
        for (let i = 0; i < 5; i++) {
            const scale = v.scale(12 + i * 48),
                [x, y] = ray(i > 2 ? 30 : 34, scale)
            broadleaf(a, g, x, y, (i === 4 ? 41 : 38) * scale, sakura, d * scale * 1.5)
            const [u] = ray(21, scale)
            tuft(g, r, u, y, 4.6 * scale, lawn, -d)
        }
        for (let i = 0; i < 170; i++) {
            const scale = v.scale(r.int(8, 197))
            const [x, y] = ray(18 + r.unit() * 3, scale)
            g.rect(x, y - r.unit() * 3 * scale, scale, 0.58 * scale, r.one([lawn[4], sakura[3], petal, p.hot]))
        }
        // Stretched patches of leaves across only the sunlit approach.
        for (let j = 0; j < 4; j++) {
            const scale = v.scale(38 + j * 55)
            const [x, y] = ray(12, scale)
            for (let k = 0; k < 99; k++) {
                const u = x + d * r.int(-10, 4) * scale,
                    h = y + r.int(-3, 3) * scale + (u - x) * d * 0.21
                for (let l = 0; l < scale * 2; l++) g.shade(u + l, h, p.dark, 0.082 * p.light)
            }
        }
    }
    g.glow(254, 164, 70, p.sun, p.night ? 0.08 : 0.24, 0.67)
    for (let i = 0; i < 248; i++) {
        const y = r.int(161, 255),
            s = v.ground(y)
        const x = cx + s * r.int(-16, 16)
        g.line(x, y, x + s * 0.51, y + r.unit() - 0.28, r.one([petal, sakura[2], sakura[3]]), s * 0.27)
    }
    for (const d of [-1, 1]) {
        const l = d < 0,
            pillar = l ? 189 : 300,
            hinge = l ? 212 : 300
        const x = l ? 0 : 317
        ashlar(g, x, 159, 195, 49, p.shade, p.dark, concrete, 7)
        cast(a, g, x, 159, 195, 49, 0.43, true)
        lip(a, g, x, 159, 195, 7, 0.53)
        box(g, x, 154, 195, 6, p.stone, concrete, p.dark)
        for (let j = 0; j < 36; j++) {
            const u = x + j * 5.6
            g.rect(u, 119, 1.5, 35, p.dark)
            g.line(u, 119, u, 154, p.shade, 0.54)
            g.poly(
                [
                    [u - 1, 119],
                    [u + 0.7, 114],
                    [u + 2, 119]
                ],
                p.dark
            )
        }
        for (const y of [123, 147]) g.rect(x, y, 195, 2, p.dark)
        const u = l ? 165 : 347
        g.line(u, 67, u, 154, concrete, 1.5)
        g.oval(u + 0.5, 66, 2, 2, edge)
        g.animate('flag', u + 1, 69, 22, l ? p.glass : p.shade)
        // The two open gates share the vanishing point of the footpath.
        const bar = (y: number, s: number) => v.point(hinge, y, s)
        for (const h of [124, 130, 187, 199]) {
            g.path([bar(h, 1), bar(h, 0.62)], p.ink, 2)
            g.path([bar(h - 1, 1), bar(h - 1, 0.62)], p.stone, 0.64)
        }
        for (let i = 0; i < 9; i++) {
            const scale = 1 / (1 + i * 0.076)
            const [q, t] = bar(119, scale),
                [, b] = bar(200, scale)
            g.line(q, t, q, b, p.ink, i === 8 || !i ? 2.4 : 1.08)
            g.line(q, t, q, b, p.stone, 0.41)
            g.oval(q + 0.4, t - 1, 1.35 * scale, 2 * scale, edge)
        }
        g.rect(pillar - 1, 115, 25, 98, p.dark)
        ashlar(g, pillar, 116, 23, 95, bronze, p.dark, sand, 5)
        g.rect(l ? pillar + 19 : pillar, 116, 4, 95, mix(p.shade, bronze, 0.24))
        lip(a, g, pillar, 119, 23, 12, 0.71)
        box(g, pillar - 2, 110, 27, 8, concrete, p.glass, p.ink)
        box(g, pillar, 106, 23, 4, sand, p.glass, bronze)
        const dx = pillar + (l ? 4 : 7)
        brushedMetal(a, g, dx, 130, 12, 48, p.dark)
        if (l) {
            // 푸른고교
            const sign = [
                [254, 68, 68, 254, 0, 254, 16, 16, 16],
                [254, 2, 254, 128, 254, 0, 255, 128, 254],
                [254, 2, 2, 2, 18, 18, 16, 16, 255],
                [254, 2, 2, 2, 2, 42, 40, 40, 255]
            ]
            for (const [j, marks] of sign.entries())
                for (let y = 0; y < marks.length; y++)
                    for (let k = 0; k < 8; k++)
                        if ((marks[y] >> (7 - k)) & 1) g.dot(dx + 2 + k, 134 + j * 11 + y, p.gold)
        } else {
            g.oval(dx + 5.5, 137, 4, 4, p.gold)
            g.oval(dx + 5.5, 137, 2, 2, p.shade)
            for (let j = 0; j < 5; j++) g.span(dx + 2, 146 + j * 6, r.int(4, 8), p.glass)
        }
        const tree = l ? 94 : 410
        broadleaf(a, f, tree, 220, l ? 157 : 163, sakura, 12 * -d)
        hedge(a, f, 219, l ? 0 : 327, l ? 185 : W, 17)
    }
    bike(a, f, 122, 228)
    if (!p.cold) f.animate('leaf', 253, 0, 47, petal, 386)
}

export function shelter(a: Artwork) {
    const { p, rng: r, front: g, back } = a
    const metal = mix(p.stone, p.ink, 0.29)
    back.fade(0, 143, W, 27, p.stone, p.dark)
    for (let k = 0; k < 3; k++) back.rect(0, 141 + 6 * k, W, 1.6, p.ink)
    back.rect(0, 150, W, 1.66, p.lit)
    back.animate('bus', 0, 164, 68, p.air)
    pavement(a, g, 187)
    g.poly(
        [
            [115, 186],
            [354, 188],
            [387, 217],
            [135, 208]
        ],
        mix(p.ink, p.shade, 0.37)
    )
    const stop = mix(p.glass, 0x359391, 0.7)
    // A translucent back wall, timetable and route plate behind the bench.
    for (let x = 124; x < 352; x++)
        for (let v = 89; v < 185; v++) back.shade(x, v, v > 159 ? p.shade : stop, 0.27 + 0.23 * sin((x - 113) / 26))
    for (let i = 0; i < 15; i++) {
        const u = r.int(141, 344)
        g.line(u, 99, u - 24, 164, mix(back.at(u, 121) || stop, p.glass, 0.38), 0.52)
    }
    for (const x of [124, 170, 213, 260, 304, 350]) {
        brushedMetal(a, g, x, 87, 4, 105, p.dark)
        g.rect(x, 88, 1, 103, stop)
        g.rect(x - 1, 185, 6, 7, p.ink)
    }
    for (const x of [121, 352]) {
        g.line(x, 87, x - 15, 113, p.shade, 2)
        g.line(x, 186, x - 14, 190, p.dark, 2)
    }
    g.poly(
        [
            [100, 70],
            [343, 73],
            [368, 92],
            [115, 89]
        ],
        p.shade
    )
    for (let j = 0; j < 11; j++) g.line(106 + 23 * j, 71, 122 + 23 * j, 86, p.stone)
    box(g, 101, 75, 269, 15, stop, p.glass, p.dark)
    g.rect(192, 79, 2, 7, p.ink)
    type(g, 'RIVERSIDE PARK', 136, 79, p.ink, 0.64)
    type(g, '04-127', 198, 79, p.ink, 0.64)
    g.rect(135, 86, 105, 0.83, p.mint)
    for (let i = 0; i < 3; i++) {
        g.rect(245 + 21 * i, 78, 19.56, 7, [0x225c94, 0x146858, 0x393661][i])
        type(g, ['204', '72', 'N10'][i], 249 + i * 21, 79.45, cream, 0.58)
    }
    g.rect(119, 91, 227, 0.84, p.glass)
    type(g, 'BUS', 317, 79, p.ink)
    g.rect(116, 90, 242, 4, p.ink)
    for (let j = 0; j < 2; j++) {
        g.rect(139 + 114 * j, 93, 81, 3, p.sun)
        g.glow(178 + 114 * j, 95, 73, p.gold, 0.31, 0.47)
    }
    // An LED arrival board with a row of lit pixels per route.
    for (const u of [204, 287]) g.rect(u, 94, 2, 8, p.dark)
    brushedMetal(a, g, 196, 100, 101, 26, p.ink)
    g.rect(198, 102, 97, 22, 0x091723)
    for (let j = 0; j < 3; j++) {
        const y = 104 + j * 6.74
        type(g, ['204', '72', 'N10'][j], 201, y, [0x71d4fc, p.mint, p.gold][j], 0.68)
        type(g, ['CENTRAL', 'ART HALL', 'EAST END'][j], 224, y, 0xc5e6e3, 0.65)
        type(g, ['1 MIN', '4 MIN', '9 MIN'][j], 271, y, j ? p.mint : 0xff945b, 0.68)
        for (let i = 0; i < 32; i++) g.rect(199 + i * 3, y + 5.21, 1.42, 0.36, 0x27394a)
    }
    g.glow(247, 115, 52, 0x5ecfd4, 0.17, 0.44)
    for (let j = 0; j < 2; j++) {
        const u = 259 + j * 43,
            y = 129 - j * 13
        brushedMetal(a, g, u, y, 40, 55, mix(p.ink, p.stone, 0.38))
        g.rect(u + 2, y + 1.71, 36, 50.24, cream)
        g.rect(u + 3, y + 2.6, 34, 6, j ? 0x346a94 : 0xb74c41)
        type(g, j ? '72' : '204', u + 5, y + 3.45, cream, 0.62)
        if (j === 0) {
            for (let k = 0; k < 9; k++) {
                const v = y + 12.4 + k * 4.31
                g.rect(u + 8, v, r.int(8, 15), 0.94, p.dark)
                g.rect(u + 8, v + 1.52, r.int(6, 12), 0.53, p.stone)
                g.rect(u + 26, v, 8, 0.78, p.shade)
                g.oval(u + 5.45, v, 0.8, 0.78, k === 3 ? 0xbc4445 : stop)
            }
            g.rect(u + 5.5, y + 12, 1, 35, stop)
        } else {
            g.rect(u + 5, y + 11, 30, 35, 0xcbd2c4)
            for (let i = 0; i < 8; i++) g.rect(u + 6 + i * 4, y + 12, 1, 33, cream)
            for (let i = 0; i < 6; i++) g.rect(u + 5, y + 13 + i * 6, 31, 0.94, cream)
            g.path(
                [
                    [u + 29, y + 12],
                    [u + 29, y + 22],
                    [u + 17, y + 26],
                    [u + 17, y + 31],
                    [u + 8, y + 37],
                    [u + 8, y + 45]
                ],
                0x197281,
                1.23
            )
            g.path(
                [
                    [u + 4, y + 17],
                    [u + 9, y + 17],
                    [u + 17, y + 26],
                    [u + 26, y + 30],
                    [u + 26, y + 40],
                    [u + 34, y + 40]
                ],
                0xcf5345,
                1.42
            )
            for (const [b, c] of [
                [8, 37],
                [17, 26],
                [29, 22],
                [26, 30],
                [9, 17]
            ]) {
                g.oval(u + b, y + c, 1.57, 1.61, p.ink)
                g.oval(u + b, y + c, 0.75, 0.72, cream)
            }
        }
        g.rect(u + 4, y + 48, 31, 1.34, j ? 0x488488 : 0xa45451)
    }
    for (const x of [140, 187, 239]) {
        brushedMetal(a, g, x, 140, 4.5, 55, p.dark)
        g.rect(x - 2, 194, 8.6, 2, p.ink)
    }
    for (let j = 0; j < 4; j++) {
        const v = 139 + j * 6.87
        timber(a, g, 135, v, 113, 6.4, mix(copper, p.stone, 0.46), false)
        for (const x of [141, 244]) {
            g.oval(x, v + 2.4, 0.94, 0.94, p.ink)
            g.rect(x, v + 2.1, 0.48, 0.58, p.glass)
        }
    }
    for (let j = 0; j < 3; j++)
        box(g, 134 - j * 1.3, 166 + j * 1.85, 114 + j * 2.7, 2, mix(copper, p.ink, 0.41), p.lit, p.ink)
    timber(a, g, 131, 171, 120, 5, mix(copper, p.ink, 0.52), false)
    for (const x of [138, 240]) {
        g.path(
            [
                [x, 165],
                [x, 156],
                [x + 6, 156],
                [x + 7, 172]
            ],
            p.ink,
            2
        )
        g.line(x + 0.58, 156, x + 6, 156, p.glass, 0.65)
    }
    // A folded umbrella with an enamel hook.
    g.ring(224, 155, 3.67, p.gold, 1.32)
    g.line(227, 155, 222, 193, p.ink, 1.46)
    g.poly(
        [
            [220, 162],
            [229, 162],
            [222, 191]
        ],
        0x9d3430
    )
    g.line(223, 162, 222, 187, 0xe6744e, 0.78)
    g.rect(220, 169, 7, 2, p.gold)
    g.rect(377, 91, 5, 114, p.dark)
    g.rect(378, 91, 2, 114, p.stone)
    g.oval(379, 91, 17, 17, metal)
    g.oval(379, 91, 15, 15, stop)
    g.rect(371, 82, 16, 15, p.glass)
    g.rect(373, 84, 12, 6, p.stone)
    g.rect(373, 92, 12, 2, p.dark)
    g.rect(360, 112, 38, 15, metal)
    type(g, '204', 371, 116, p.sun)
    g.rect(373, 192, 13, 14, p.ink)
    g.rect(0, 226, W, 3, p.glass)
    for (let x = 0; x < W; x += 22) {
        g.rect(x, 202, 21.6, 7, mix(p.gold, p.stone, 0.38))
        for (let i = 0; i < 7; i++)
            for (let k = 0; k < 2; k++) {
                g.oval(x + i * 3 + 1, 203 + k * 2.9, 1, 1, p.shade)
                g.oval(x + i * 3 + 0.86, 202.77 + k * 2.9, 0.87, 0.66, p.gold)
            }
    }
    g.fade(0, 215, W, 41, p.dark, p.ink)
    for (let x = 0; x < W; x += 47) g.rect(x, 227, 32, 2, p.glass)
    g.flecks(r, 0, 216, W, 40, 327, p.lit, 0.17, 8)
    if (p.night || p.wet) {
        g.glow(201, 206, 77, p.gold, 0.35, 0.34)
        g.glow(292, 212, 57, p.mint, 0.24, 0.63)
    }
    if (p.wet) {
        for (let j = 0; j < 280; j++) {
            const u = r.int(100, 393),
                v = r.int(194, 254)
            const c = u > 237 ? p.mint : p.gold
            if (v > 215 || v < 202)
                g.rect(u, v, r.int(2, 15), 0.67, mix(p.ink, c, r.unit() * r.unit() * (v > 215 ? 0.42 : 0.25)))
        }
    }
}

function box(g: Layer, x: number, y: number, w: number, h: number, base: number, light: number, dark: number) {
    g.rect(x, y, w, h, base)
    g.span(x, y, w, light)
    g.rect(x + w - 1, y, 1, h, dark)
    g.span(x, y + h - 1, w, dark)
}

export function fan(g: Layer, p: Palette, x: number, y: number) {
    const tint = mix(p.glass, p.stone, 0.46)
    g.rect(x + 1, y + 1, 24, 16, p.ink)
    box(g, x, y, 23, 14, tint, p.glass, p.shade)
    g.oval(x + 7, y + 6, 6, 6, p.stone)
    g.oval(x + 7, y + 6, 5, 5, p.dark)
    for (let j = 0; j < 3; j++) {
        const angle = (j * PI * 2) / 3
        g.oval(x + 7 + cos(angle) * 3, y + 6 + sin(angle) * 3, 2, 2, p.stone)
    }
    for (let k = 0; k < 4; k++) g.span(x + 15, y + 4 + k * 2, 5, p.shade)
    g.rect(x + 6, y + 5, 2, 2, p.glass)
    g.rect(x + 16, y + 1, 4, 1, 0x229398)
    for (const u of [x + 2, x + 17]) g.rect(u, y + 14, 3, 2, p.ink)
}
function pot(a: Artwork, g: Layer, r: Random, x: number, y: number, size: number) {
    g.rect(x - size * 0.62, y - size * 0.79, size * 1.3, size * 0.8, a.p.dark)
    g.rect(x - size * 0.63, y - size * 0.75, size * 0.85, size * 0.63, mix(a.p.stone, 0xd4674d, 0.39))
    g.rect(x - size * 0.82, y - size * 0.81, size * 1.7, 2, a.p.lit)
    tuft(g, r, x, y - size * 1.54, size * 0.85, leaves(a, r.one([0x537c52, 0x278977, 0x986457])))
}

export function pane(
    a: Artwork,
    g: Layer,
    r: Random,
    x: number,
    y: number,
    w: number,
    h: number,
    c: number,
    awning = false
) {
    const { p } = a
    const bright = r.unit() < (p.night ? 0.56 : 0.17)
    const light = bright ? r.one([p.sun, 0xffba72, 0xfcb37b, 0x9bcece]) : mix(p.air, p.glass, 0.39)
    const deep = mix(p.dark, bright ? 0xae6545 : p.sky, 0.42)
    g.rect(x - 3, y - 3, w + 7, h + 8, mix(p.ink, c, 0.46))
    g.rect(x - 2, y - 2, w + 4, h + 5, mix(p.glass, c, 0.48))
    g.rect(x - 1, y - 1, w + 2, h + 3, p.ink)
    g.fade(x, y, w, h, deep, light, 11)
    const curtain = mix(light, c, 0.46)
    if (r.unit() > 0.43) {
        const reach = r.int(2, round(w * 0.35))
        g.rect(x, y, reach, h, curtain)
        for (let k = 0; k < reach; k += 3) g.rect(x + k, y, 1, h, mix(curtain, p.dark, 0.24))
        g.rect(x + w - 4, y, 4, h, curtain)
    } else {
        const top = r.int(3, round(h * 0.8))
        for (let k = 1; k < top; k += 3) g.rect(x, y + k, w, 2, curtain)
        g.rect(x + w - 3, y, 1, min(h, top + 5), p.dark)
    }
    if (bright) {
        g.span(x + w * 0.26, y + 4, w * 0.5, p.sun)
        g.glow(x + w * 0.47, y + 6, w * 0.74, light, 0.54)
        for (let k = 0; k < 4; k++) g.rect(x + r.int(0, w - 4), y + h - r.int(4, 8), 3, 4, mix(deep, p.dark, 0.42))
    } else {
        for (let k = 0; k < 4; k++) g.line(x + 4 + k, y + h - 3, x + w * 0.57 + k, y + 2, mix(light, deep, 0.38))
        g.span(x + 1, y + h - 2, w - 3, mix(p.stone, p.glass, 0.49))
    }
    g.rect(x + round(w * 0.53), y, 2, h, p.dark)
    g.rect(x + round(w * 0.53) + 2, y, 1, h, p.stone)
    g.rect(x, y, w, 2, mix(c, p.ink, 0.67))
    g.span(x - 3, y + h + 2, w + 8, p.glass)
    g.rect(x - 3, y + h + 3, w + 8, 2, p.shade)
    if (awning) {
        g.rect(x - 5, y - 6, w + 10, 6, p.shade)
        for (let k = 0; k < w + 8; k += 4) g.rect(x - 4 + k, y - 5, 2, 4, p.stone)
        g.span(x - 6, y, w + 12, p.ink)
    }
}

export function balcony(a: Artwork, g: Layer, r: Random, x: number, y: number, w: number) {
    const { p } = a
    g.rect(x - 1, y + 3, w + 5, 6, p.ink)
    box(g, x, y, w, 7, p.stone, p.lit, p.dark)
    for (let i = 2; i < w; i += 5) g.rect(x + i, y - 11, 1, 12, p.dark)
    g.rect(x - 2, y - 12, w + 4, 2, p.ink)
    g.span(x - 2, y - 12, w + 4, p.stone)
    if (r.unit() > 0.44) {
        const tone = r.one([p.glass, p.lit, 0x527583])
        g.rect(x + w * 0.48, y - 14, 12, 15, tone)
        g.rect(x + w * 0.48 + 2, y - 14, 1, 15, mix(p.stone, tone, 0.5))
        g.rect(x + w * 0.48 + 15, y - 14, 7, 10, p.stone)
    }
    if (w > 32 && r.unit() > 0.37) pot(a, g, r, x + 7, y, 6)
}
function stock(a: Artwork, g: Layer, r: Random, x: number, y: number, w: number, h: number) {
    const { p } = a
    const colors = [0xd45657, 0xf69a59, 0x68acb0, 0x619e80, 0x53658f, p.glass, p.sun, p.mint]
    const step = round(h / 3)
    for (let i = 0; i < 3; i++) {
        const v = y + step * (i + 1)
        g.rect(x, v - 3, w, 3, p.dark)
        g.span(x, v - 3, w, p.glass)
        g.span(x, v - 1, w, mix(p.gold, p.shade, 0.4))
        for (let u = x; u < x + w - 5;) {
            const ww = r.int(2, 6),
                height = r.int(4, step - 4)
            const c = mix(r.one(colors), p.glass, 0.25)
            box(g, u, v - 3 - height, ww, height, c, mix(c, cream, 0.32), p.stone)
            if (ww > 2) g.span(u, v - height + 1, ww - 1, cream)
            if (ww < 4) g.rect(u + 1, v - 6 - height, 1, 3, c)
            u += ww + r.int(0, 1)
        }
    }
}
type Business =
    | 'CAFE'
    | 'BAR'
    | 'RAMEN'
    | 'BAKE'
    | 'BLOOM'
    | 'MARKET'
    | 'OPEN 24'
    | 'BOOKS'
    | 'POLICE'
    | 'ARCADE'
    | 'RECORD'
    | 'LOFT'
    | 'MART'
    | 'MOTEL'
    | 'TOWN'
    | 'HOUSE'
    | 'SCHOOL'
const shops: Business[] = ['CAFE', 'BAR', 'RAMEN', 'BAKE', 'BLOOM', 'MARKET', 'BOOKS', 'RECORD', 'MART', 'MOTEL']
function shopLight(p: Palette, name: Business) {
    if (name === 'BLOOM') return 0xa5efce
    if (name === 'BAR' || name === 'MOTEL') return 0xff7a9b
    if (name === 'POLICE' || name === 'OPEN 24' || name === 'ARCADE') return 0x93e9fa
    if (name === 'RECORD') return 0xef98ec
    return p.sun
}
function display(a: Artwork, g: Layer, r: Random, w: number, base: number, name: Business, c: number) {
    const { p } = a
    const amber = shopLight(p, name)
    const liquor = name === 'BAR' || name === 'CAFE' || name === 'RAMEN'
    const bakery = name === 'BAKE' || name === 'BLOOM' || name === 'BOOKS' || name === 'CAFE'
    const electric = name === 'RECORD' || name === 'ARCADE' || name === 'MOTEL' || name === 'BAR'
    const brand =
        name === 'OPEN 24'
            ? 0x13838a
            : name === 'BLOOM'
              ? 0x346955
              : name === 'POLICE'
                ? 0x2a559a
                : bakery
                  ? 0x9a4e46
                  : electric
                    ? 0x452453
                    : 0xa34138
    const h = base > 170 ? 67 : 56
    const y = base - h - 4
    const dshade = mix(p.ink, brand, 0.29)
    const white = mix(cream, p.glass, 0.33)
    // Deep window recess, ceiling lines, fittings, distant reflected light.
    g.rect(4, y - 4, w - 8, h + 7, p.ink)
    g.fade(8, y, w - 16, h, mix(dshade, amber, 0.53), mix(dshade, amber, 0.16), 14)
    g.rect(10, y + 4, w - 20, 4, mix(p.ink, amber, 0.32))
    for (let i = 0; i < 4; i++) {
        const x = 14 + (i * (w - 26)) / 4
        if (liquor) {
            g.rect(x, y, 1, 15, dshade)
            g.poly(
                [
                    [x - 6, y + 16],
                    [x, y + 10],
                    [x + 6, y + 16]
                ],
                dshade
            )
            g.span(x - 4, y + 17, 9, white)
            g.glow(x, y + 19, 23, amber, 0.59)
        } else {
            g.rect(x, y + 7, (w - 26) / 5, 2, 0xfff9de)
            g.glow(x + w / 12, y + 9, w / 5, amber, 0.49, 0.47)
        }
    }
    if (name === 'POLICE' || name === 'MOTEL') {
        for (let j = 0; j < 3; j++) {
            const x = 13 + (j * (w - 33)) / 3
            g.rect(x, y + 26, 28, 24, white)
            g.rect(x + 2, y + 28, 24, 5, brand)
            for (let k = 0; k < 5; k++) g.span(x + 3, y + 35 + 2 * k, r.int(9, 20), p.stone)
        }
    } else {
        stock(a, g, r, 12, y + 18, w - 24, h - 22)
        if (liquor || bakery) {
            g.rect(8, y + h - 21, w - 16, 20, mix(dshade, copper, 0.26))
            g.rect(8, y + h - 23, w - 16, 3, mix(copper, cream, 0.4))
            for (let i = 0; i < 5; i++) {
                const x = 17 + (i * (w - 22)) / 5
                if (name === 'BAKE') {
                    g.oval(x, y + h - 27, 7, 3, p.gold)
                    for (let k = -4; k <= 4; k += 4) g.line(x + k, y + h - 29, x + k - 2, y + h - 27, cream)
                } else if (name === 'BLOOM') pot(a, g, r, x, y + h - 23, 6)
                else {
                    g.rect(x, y + h - 15, 13, 4, p.dark)
                    g.rect(x + 1, y + h - 12, 2, 11, p.ink)
                    g.rect(x + 10, y + h - 12, 2, 11, p.ink)
                    g.rect(x + 4, y + h - 29, 5, 6, cream)
                }
            }
        }
        if (name === 'RECORD')
            for (let x = 28; x < w - 8; x += 38) {
                g.oval(x, y + 32, 13, 13, asphalt)
                g.ring(x, y + 32, 10, indigo)
                g.oval(x, y + 32, 4, 4, p.hot)
            }
    }
    const axis = w * 0.49
    for (let j = 0; j < 8; j++) {
        const left = r.int(17, w - 31)
        for (let k = 0; k < 18; k++)
            for (let u = 0; u < r.int(1, 4); u++) g.shade(left - k + u, y + 12 + k * 2, white, 0.29)
    }
    for (let u = 6; u < w - 1; u += round((w - 13) / (w > 150 ? 6 : 4))) {
        g.rect(u, y, 3, h, p.ink)
        g.rect(u + 2, y, 1, h, mix(dshade, white, 0.37))
    }
    g.rect(6, y + 13, w - 13, 2, dshade)
    g.rect(7, base - 13, w - 15, 12, mix(dshade, c, 0.4))
    g.rect(7, base - 13, w - 15, 2, p.ink)
    g.rect(axis - 17, y - 1, 34, h + 5, p.ink)
    g.fade(axis - 15, y + 2, 30, h, mix(amber, c, 0.24), mix(dshade, p.fog, 0.22))
    g.rect(axis - 1, y + 1, 2, h + 2, dshade)
    g.rect(axis - 16, y + 12, 32, 3, dshade)
    g.rect(axis - 15, y + 32, 30, 2, brand)
    g.rect(axis - 4, y + 36, 2, 10, white)
    g.rect(axis + 3, y + 36, 2, 10, white)
    g.rect(axis - 11, y + 17, 8, 11, white)
    g.rect(axis - 10, y + 19, 5, 3, copper)
    g.rect(axis - 19, base - 2, 38, 4, p.stone)
    g.span(axis - 19, base - 2, 38, p.glass)
    // Fascia occupies a different plane from the glazing.
    const height = bakery ? 27 : 30
    const top = y - height - 4
    g.rect(0, top - 2, w, height + 9, p.ink)
    brushedMetal(a, g, 1, top, w - 2, height + 2, electric ? dshade : brand)
    if (name === 'OPEN 24') {
        g.fade(1, top + 3, w - 2, 22, 0xe9b68f, 0xffebc6, 6)
        for (let k = 0; k < w; k += 53) g.rect(k, top + 3, 1, 22, 0xd2946c)
        g.rect(1, top + 4, w - 2, 2, 0xe7833e)
        g.rect(1, top + 22, w - 2, 2, 0xe7833e)
    }
    if (electric) {
        g.rect(4, top + 2, w - 8, 1, amber)
        g.rect(4, top + height - 1, w - 8, 1, amber)
        g.glow(w / 2, top + 12, 62, amber, 0.23, 0.43)
    }
    const scale = name === 'POLICE' ? 1.8 : name.length * 12 < w - 22 ? 2 : 1
    const tx = name === 'POLICE' ? 58 : round((w - (name.length * 6 - 1) * scale) / 2),
        ty = top + floor((height - 7 * scale) / 2)
    if (name === 'POLICE') {
        const cx = 41,
            cy = ty + 5
        g.poly(
            [
                [cx - 10, cy - 7],
                [cx, cy - 10],
                [cx + 10, cy - 7],
                [cx + 8, cy + 4],
                [cx, cy + 10],
                [cx - 8, cy + 4]
            ],
            0xffda76
        )
        g.poly(
            [
                [cx - 8, cy - 6],
                [cx, cy - 8],
                [cx + 8, cy - 6],
                [cx + 6, cy + 3],
                [cx, cy + 8],
                [cx - 6, cy + 3]
            ],
            0x1f3b71
        )
        g.path(
            [
                [cx - 5, cy],
                [cx, cy + 3],
                [cx + 5, cy]
            ],
            0xffca61,
            1.5
        )
        g.oval(cx, cy - 2, 2.6, 2.6, white)
        type(g, '112', w - 63, ty, 0xffe3ad, 1.8)
        g.rect(w - 78, ty - 3, 1.1, 18, mix(p.lit, brand, 0.3))
    }
    type(g, name, tx + 1, ty + 1, name === 'OPEN 24' ? p.glass : p.ink, scale)
    type(g, name, tx, ty, name === 'OPEN 24' ? 0x0d5b62 : electric ? amber : white, scale)
    for (const u of [3, w - 9]) {
        g.rect(u, top + 2, 4, 2, p.lit)
        g.rect(u, top + height - 5, 4, 2, p.lit)
    }
    if (bakery || (liquor && name !== 'RAMEN')) {
        for (let k = 0; k < w; k += 9) {
            const color = k % 18 ? mix(brand, p.hot, 0.35) : white
            g.rect(k, top + height, 9, 11, color)
            g.oval(k + 4, top + height + 10, 4, 3, mix(color, p.ink, 0.26))
        }
    } else if (name === 'RAMEN') {
        g.rect(0, y, w, 6, p.shade)
    } else {
        g.rect(0, y - 3, w, 4, dshade)
        lip(a, g, 6, y + 2, w - 12, 11, 0.51)
        for (let j = 0; j < 3; j++) g.span(11 + j * (w / 3), y + 1, w * 0.15, white)
    }
    if (p.night || p.wet) {
        g.glow(w * 0.29, y + 11, w * 0.37, amber, 0.18)
        g.glow(w * 0.75, y + 13, w * 0.32, amber, 0.16)
    }
}
export function facade(a: Artwork, name: Business, w: number, h: number, salt: number, side = false) {
    const { p } = a
    const r = new Random(hash(a.key + name + salt))
    const g = textureLayer(a.front, w, h)
    const residential = name === 'HOUSE' || name === 'LOFT' || name === 'SCHOOL'
    const metal = name === 'POLICE' || name === 'SCHOOL'
    const tone = r.one([0xac6a57, 0x879ca6, 0xdca083, 0x82a093, 0x666d94, 0xb6a596, 0x9d6556])
    const wall = finish(p, metal ? 0xa0a2a1 : tone, 0.71)
    const shade = mix(wall, p.dark, 0.46)
    const beam = mix(wall, p.ink, 0.68)
    const lit = mix(wall, p.glass, 0.63)
    const floors = residential || side ? h : h - 101
    g.rect(0, 0, w, h, wall)
    if (metal) {
        brushedMetal(a, g, 0, 0, w, h, wall, 27)
        for (let j = 0; j < w; j += 7) g.rect(j, 0, 1, h, mix(wall, p.ink, 0.25))
        for (let j = 0; j < h; j += 27) g.rect(0, j, w, 1, mix(wall, p.ink, 0.19))
    } else if (r.unit() > 0.37) ashlar(g, 0, 0, w, h, wall, mix(wall, beam, 0.38), lit, 5)
    else {
        g.fade(0, 0, w, h, wall, shade)
        g.flecks(r, 0, 1, w - 1, h - 2, (w * h) / 20, p.glass, 0.19, 2)
        for (let j = 11; j < h; j += 14) g.span(0, j, w, mix(shade, wall, 0.52))
    }
    // Drainage, layered coping and the small unlit strip under every ledge.
    for (const u of [1, w - 6]) {
        g.rect(u, 0, 6, h, beam)
        g.rect(u + 2, 0, 3, h, wall)
        for (let j = 6; j < h; j += 23) g.rect(u + 1, j, 4, 2, lit)
    }
    for (let j = 9; j < floors - 21; j += 53) {
        const y = j + 5,
            bays = max(1, floor((w - 10) / (name === 'SCHOOL' ? 32 : 49))),
            span = floor((w - 14) / bays)
        for (let i = 0; i < bays; i++) {
            const x = 8 + i * span
            if (side && r.unit() > 0.55) {
                fan(g, p, x + 3, y + 8)
                g.path(
                    [
                        [x + 22, y + 18],
                        [x + 31, y + 18],
                        [x + 31, y - 4],
                        [w - 4, y - 4]
                    ],
                    shade,
                    2
                )
            } else {
                pane(a, g, r, x + 5, y, span - 12, min(27, max(12, floors - y - 8)), wall, r.unit() > 0.59)
                if (!metal && span > 34 && j + 41 < floors && r.unit() > 0.28) balcony(a, g, r, x + 1, y + 29, span - 4)
            }
        }
        if (j + 46 < floors) {
            g.rect(0, j + 44, w, 6, beam)
            g.rect(0, j + 43, w, 3, shade)
            g.span(0, j + 43, w, lit)
            lip(a, g, 0, j + 47, w, 14)
        }
    }
    box(g, 0, 0, w, 7, shade, lit, beam)
    g.rect(0, 7, w, 3, beam)
    if (side) {
        const u = r.int(9, 16)
        g.rect(u, 0, 3, h, beam)
        g.rect(u + 1, 0, 1, h, lit)
        box(g, w - 21, h - 61, 15, 28, shade, lit, beam)
        for (let k = 0; k < 5; k++) g.span(w - 18, h - 46 + k * 2, 9, beam)
        g.rect(0, h - 15, w, 15, shade)
        g.rect(0, h - 7, w, 7, beam)
    } else if (!residential) display(a, g, r, w, h - 1, name, wall)
    else {
        box(g, w * 0.47 - 12, h - 51, 34, 51, shade, lit, beam)
        g.rect(w * 0.47 - 8, h - 47, 26, 46, p.ink)
        g.rect(w * 0.47 - 6, h - 46, 21, 42, beam)
        g.rect(w * 0.47 - 4, h - 42, 17, 14, p.glass)
        g.rect(w * 0.47 - 10, h - 25, 3, 4, p.gold)
        g.rect(w * 0.47 - 15, h - 3, 41, 3, lit)
    }
    cast(a, g, 1, 9, w - 2, h - 9, side ? 0.64 : 0.23, !metal && salt === 17)
    lip(a, g, 0, 9, w, 10, 0.59)
    return g
}

function rooftop(a: Artwork, g: Layer, x: number, y: number, w: number, style: number) {
    const { p } = a
    if (style === 0) {
        for (let k = 0; k < 3; k++) {
            g.rect(x + k * 7, y - 21, 2, 21, p.ink)
            g.line(x, y - 13, x + k * 7, y, p.ink)
        }
        g.rect(x - 6, y - 39, 28, 25, p.shade)
        for (let i = 0; i < 14; i++) g.rect(x - 5 + i * 2, y - 37, 1, 23, i % 2 ? p.stone : p.dark)
        g.oval(x + 8, y - 38, 14, 4, p.stone)
        g.poly(
            [
                [x - 8, y - 39],
                [x + 7, y - 48],
                [x + 23, y - 39]
            ],
            p.dark
        )
        for (let k = 0; k < 3; k++) g.rect(x - 7, y - 36 + k * 10, 30, 2, p.ink)
    } else if (style === 1) {
        g.rect(x, y - 39, 2, 39, p.dark)
        for (let i = 0; i < 6; i++) g.rect(x - 14 + i * 4, y - 39 + i, 1, 10, p.ink)
        g.line(x - 14, y - 34, x + 12, y - 29, p.dark)
        g.line(x, y - 19, x + w * 0.31, y, p.dark)
        g.rect(x + w * 0.19, y - 14, 25, 14, p.shade)
        for (let i = 0; i < 4; i++) g.span(x + w * 0.19 + 3, y - 11 + i * 2, 17, p.ink)
    } else {
        g.poly(
            [
                [x - w * 0.14, y + 3],
                [x + w * 0.35, y - 29],
                [x + w * 0.93, y + 7]
            ],
            p.shade
        )
        g.line(x - w * 0.14 - 3, y + 2, x + w * 0.35, y - 31, p.ink, 4)
        g.line(x + w * 0.35, y - 31, x + w * 0.93 + 2, y + 4, p.dark, 5)
        for (let j = 0; j < 3; j++) g.span(x + w * 0.32, y - 17 + j * 4, 11 + j * 2, p.ink)
    }
}
function projectingSign(a: Artwork, g: Layer, x: number, y: number, r: Random, biz: Business, scale = 1) {
    const { p } = a
    const full = biz.split(' ')[0]
    const name = full.slice(0, scale < 0 ? 1 : scale === 0 ? 3 : 6)
    scale = 1
    const hot = r.one([p.hot, p.mint, 0xff6192, 0xffd480, 0x7de7fd, 0xe79cfb])
    const h = (name.length * 9 + 8) * scale,
        w = 12 * scale
    const d = x < 256 ? -1 : 1
    for (const v of [y + 4, y + h - 13]) g.line(x + 5, v, x + 16 * d, v, p.ink, 3)
    g.rect(x + 3, y + 2, w + 1, h + 1, p.ink)
    box(g, x, y, w, h, mix(p.dark, hot, 0.14), hot, hot)
    g.rect(x, y, 1, h, hot)
    type(g, name, x + round(3 * scale), y + 4 * scale, hot, scale, true)
    if (p.night || a.is('alley', 'night-market', 'lantern-alley', 'cyber')) {
        g.glow(x + w / 2, y + h * 0.55, w * 1.56, hot, 0.27, h / w)
        g.animate('sign', x, y, w, hot, h)
    }
}
export function tiles(a: Artwork, g: Layer, t: View, unit: number, step: number) {
    const { p } = a,
        shade = mix(p.stone, p.ink, 0.44),
        glint = mix(p.stone, p.glass, 0.31)
    const near = t.ground(H)
    for (let x = (t.x % unit) - unit; x < W + unit; x += unit) {
        g.line(x, t.base, t.u(x, near), H, shade)
        g.line(x + 1, t.base, t.u(x, near) + 1, H, mix(glint, shade, 0.57))
    }
    for (let z = 0; z < t.depth(near); z += step) {
        const y = t.v(t.base, t.scale(z))
        g.span(0, y, W, shade)
        g.span(0, y + 1, W, glint)
    }
}
function pavement(a: Artwork, g: Layer, base: number) {
    const { p, rng: r } = a
    const c = mix(p.stone, 0x493f53, 0.21)
    g.fade(0, base - 23, W, H - base + 23, mix(c, p.glass, 0.17), p.ink)
    tiles(a, g, new View(253, 109, base - 23), 32, 26)
    g.flecks(r, 0, base - 10, W, H - base + 10, 1224, p.lit, 0.19, 4)
    g.rect(0, base + 19, W, 8, p.ink)
    g.rect(0, base + 20, W, 3, mix(c, p.glass, 0.35))
    for (let u = 0; u < W; u += 18) g.rect(u, base + 19, 1, 6, p.ink)
    for (let u = 0; u < W; u += 53) g.rect(u, base + 32, 37, 2, p.lit)
    g.oval(168, base + 39, 22, 5, p.ink)
    for (let i = 0; i < 8; i++) g.rect(155 + i * 4, base + 37, 2, 5, p.shade)
}
export function vending(a: Artwork, g: Layer, x: number, y: number, col: number) {
    const { p, rng: r } = a
    g.rect(x - 4, y - 53, 32, 55, p.ink)
    box(g, x, y - 52, 30, 52, col, p.glass, p.ink)
    g.rect(x + 2, y - 49, 25, 25, p.dark)
    for (let i = 0; i < 3; i++) {
        g.rect(x + 3, y - 47 + i * 7, 23, 6, p.glass)
        for (let j = 0; j < 5; j++) {
            const u = x + 4 + j * 4,
                v = y - 46 + i * 7
            g.rect(u, v, 3, 4, r.one([0x457fa1, p.hot, p.dark, 0x2aba88]))
            g.dot(u + 1, v + 1, cream)
            g.dot(u + 1, v + 5, p.mint)
        }
    }
    g.rect(x + 3, y - 15, 15, 5, p.ink)
    g.rect(x + 20, y - 22, 7, 15, p.dark)
    g.rect(x + 21, y - 19, 5, 2, p.mint)
    g.rect(x + 2, y - 6, 26, 3, p.shade)
    g.glow(x + 14, y - 41, 29, p.mint, 0.32)
    g.glow(x + 12, y + 4, 24, p.mint, 0.25, 0.35)
}
function bike(a: Artwork, g: Layer, x: number, y: number) {
    const { p } = a
    const c = mix(p.glass, 0x518da0, 0.57)
    for (let n = 0; n < 2; n++) {
        const u = x + n * 27
        g.ring(u, y - 9, 9, p.ink, 2)
        g.ring(u, y - 9, 7, c)
        for (let j = 0; j < 5; j++) g.line(u, y - 9, u + cos(j * PI * 0.4) * 7, y - 9 + sin(j * PI * 0.4) * 7, p.stone)
    }
    g.path(
        [
            [x, y - 9],
            [x + 9, y - 19],
            [x + 23, y - 19],
            [x + 13, y - 8],
            [x, y - 9]
        ],
        c,
        2
    )
    g.line(x + 12, y - 8, x + 6, y - 23, p.dark, 2)
    g.line(x + 27, y - 9, x + 22, y - 26, p.ink, 2)
    g.span(x + 19, y - 26, 9, p.dark)
    g.rect(x + 3, y - 24, 8, 2, p.ink)
    g.rect(x + 23, y - 23, 10, 7, p.shade)
    for (let k = 0; k < 3; k++) g.span(x + 22, y - 23 + k * 2, 12, c)
}

export function mainStreet(a: Artwork, g: Layer) {
    const { p, rng: r } = a
    const name: Business = a.is('police')
        ? 'POLICE'
        : a.is('convenience')
          ? 'OPEN 24'
          : a.is('flower-shop')
            ? 'BLOOM'
            : a.is('record-shop')
              ? 'RECORD'
              : 'BAKE'
    const height = a.is('convenience') ? 126 : a.is('bakery') ? 162 : a.is('flower-shop') ? 124 : 194
    const w = a.is('flower-shop') ? 193 : a.is('record-shop') ? 242 : 267
    const x = a.is('bakery') ? 147 : a.is('flower-shop') ? 188 : 126
    const y = 207,
        end = 187,
        eye = 109
    const light = shopLight(p, name)
    pavement(a, g, y)
    for (const [i, k] of [-8, 420].entries()) {
        const y0 = i ? 180 : 164
        const floor0 = i ? 152 : 191
        const backdrop = facade(a, i ? 'LOFT' : 'HOUSE', 151, floor0, 5)
        project(g, backdrop, 151, floor0, k, k + 151, y0, y0 - 6, eye, p.sky, 0.26)
        rooftop(a, g, k + 24, y0 - floor0 + 6, 97, i)
    }
    if (a.is('bakery', 'flower-shop')) {
        boutique(a, g, type)
        if (a.is('flower-shop')) bike(a, g, 83, 223)
        return
    }
    if (a.is('convenience')) {
        const flat = facade(a, 'LOFT', 204, 134, 3)
        project(g, flat, 204, 134, 226, 396, 164, 160, eye, p.sky, 0.42)
        rooftop(a, g, 328, 32, 116, 0)
        for (let u = 385; u < 461; u += 3) g.rect(u, r.int(35, 64), 3, 126, p.dark)
        for (let u = 380; u < 466; u += 5) g.span(u, 62, 6, p.stone)
        rooftop(a, g, 163, 81, 146, 1)
    }
    const flank = facade(a, name, 151, height, 4, true)
    project(g, flank, 151, height, x, x - 94, y, 169, eye, p.ink, 0.24)
    const store = facade(a, name, w, height, 17)
    project(g, store, w, height, x, x + w, y, end, eye)
    const roof = y - height
    const roofFar = end - (height * (end - eye)) / (y - eye)
    g.path(
        [
            [x - 95, 169 - (height * 60) / 98],
            [x, roof],
            [x + w, roofFar]
        ],
        p.ink,
        4
    )
    g.path(
        [
            [x - 95, 168 - (height * 60) / 98],
            [x, roof - 1],
            [x + w, roofFar - 1]
        ],
        p.lit
    )
    g.line(x, y - height + 4, x, y - 1, p.dark, 3)
    if (!a.is('convenience')) rooftop(a, g, x + 91, roof, 140, 0)
    if (a.is('record-shop')) {
        g.oval(x + 193, 76, 35, 35, asphalt)
        for (let n = 0; n < 7; n++) g.ring(x + 193, 76, 16 + n * 3, n % 2 ? p.shade : p.ink)
        g.oval(x + 193, 76, 11, 11, p.hot)
        g.oval(x + 193, 76, 3, 3, p.ink)
    }
    projectingSign(a, g, x - 17, y - 127, r, a.is('convenience') ? 'OPEN 24' : name, 1)
    vending(a, g, x + w + 6, end + 6, a.is('convenience') ? 0xb24350 : 0x286d8f)
    g.rect(x + w + 43, end - 38, 19, 42, p.dark)
    g.rect(x + w + 45, end - 35, 14, 25, p.stone)
    g.rect(x + w + 47, end - 32, 10, 2, p.ink)
    for (let i = 0; i < 4; i++) {
        const u = i % 2 ? r.int(x + w - 55, x + w + 7) : r.int(x - 22, x + 54)
        pot(a, g, r, u, y - (u - x) / 14 + r.int(0, 5), r.int(7, 10))
    }
    const board = x + w * 0.72
    g.line(board + 16, 169, board + 23, 200, p.ink, 3)
    box(g, board - 7, 171, 22, 29, mix(p.stone, copper, 0.36), p.gold, p.dark)
    g.rect(board - 4, 174, 16, 22, 0x163239)
    for (let j = 0; j < 6; j++) g.span(board - 2, 177 + j * 3, r.int(5, 11), j === 0 ? p.gold : p.glass)
    if (!a.is('police', 'bakery', 'record-shop')) bike(a, g, 80, 213)
    if (p.night || p.wet) {
        g.glow(x + w * 0.51, y + 4, w * 0.52, light, 0.35, 0.29)
        for (let i = 0; i < 427; i++) {
            const u = r.int(x - 6, x + w),
                v = r.int(y, 255)
            const alpha = r.unit() * 0.32
            const c = g.at(u, max(0, y - (v - y) * 1.32 - 21))
            for (let j = 0; j < r.int(3, 12); j++) g.shade(u + j, v, c, alpha)
        }
        g.animate('light', x + w * 0.5, y - 91, 7, light)
    }
    g.rect(0, 241, W, 2, mix(p.ink, p.stone, 0.67))
    if (!a.is('police')) {
        broadleaf(a, a.front, 485, 215, 161)
        hedge(a, a.front, 204, 474, W + 13, 18)
    }
    for (let i = 0; i < 6; i++) {
        const u = i * 100 + 14
        if (u >= 184 && u < 396) continue
        g.rect(u, 207, 6, 17, p.ink)
        g.rect(u + 1, 208, 3, 14, p.stone)
        g.rect(u, 210, 6, 2, p.gold)
    }
}

// A section of street is composed from opposing building faces. Every
// wall shares the vanishing point, even if roof heights and setbacks vary.
export function vanishing(a: Artwork, g: Layer, streetSide: number) {
    const { p, rng: r } = a
    const close = a.is('alley', 'lantern-alley', 'night-market', 'laundry-lane')
    const { x: vx, y: eye } = a.view
    const edge = streetSide === 1 ? W + 24 : -31
    const pad = close ? 104 : 74
    const widths = [1, 0.64, 0.406, 0.242, 0.15, 0.091]
    for (let i = 4; i >= 0; i--) {
        const scale = widths[i],
            next = widths[i + 1]
        const w = r.int(126, 194)
        const h = r.int(145, 242)
        const height = round(h * scale)
        const base = round(eye + pad * scale)
        const end = round(eye + pad * next)
        const setback = r.int(-7, 7)
        const x0 = round(vx + (edge + setback - vx) * scale)
        const x1 = round(vx + (edge + setback - vx) * next)
        const out = x0 + streetSide * r.int(15, 47)
        const name = a.is('alley')
            ? ((streetSide > 0
                  ? ['RAMEN', 'LOFT', 'MOTEL', 'BAR', 'HOUSE']
                  : ['CAFE', 'ARCADE', 'HOUSE', 'MARKET', 'LOFT'])[i] as Business)
            : r.one(shops)
        const fade = i * 0.11
        const face = facade(a, name, w, h, streetSide * 17 + i)
        project(g, face, w, h, x0, x1, base, end, eye, p.air, fade, height)
        // A return wall is visible when a neighbour is set back.
        const lip = round(2 + scale * 6)
        const shade = mix(p.stone, p.ink, 0.69)
        const start = base - height
        g.poly(
            [
                [out, start + 4],
                [x0, start],
                [x0, base],
                [out, base + lip]
            ],
            shade
        )
        for (let j = 0; j < 4; j++)
            g.line(x0 + j * streetSide, start, x0 + j * streetSide, base, j % 2 ? p.ink : p.stone)
        g.line(x0, start, x1, end - h * next, p.dark, round(1 + 3 * scale))
        g.line(x0, start - 1, x1, end - h * next - 1, p.lit)
        if (i <= 2) {
            g.line(x0, base - 3, x1, end - 3, p.stone, 2)
            if (i === 0) fan(g, p, x0 + streetSide * 5 - 10, base - 43)
            if (name !== 'HOUSE' && name !== 'LOFT' && (!a.is('market', 'night-market', 'lantern-alley') || i === 0))
                projectingSign(
                    a,
                    g,
                    streetSide === 1 ? x1 - 3 : x1 - 9,
                    end - round((close ? 137 : 128) * next),
                    r,
                    name,
                    1 - i
                )
            if (i === 1 || i === 2) rooftop(a, g, x0 + streetSide * 3, start + 2, round(w * 0.31), 1)
        }
        if (p.night || p.wet) {
            const neon = shopLight(p, name)
            const xx = round((x0 + x1) / 2)
            g.glow(xx, (base + end) / 2 - 53 * scale, 75 * scale, neon, 0.28)
            g.glow(xx, base - 3, 63 * scale, neon, 0.33, 0.27)
        }
    }
    // Slabs and curb drain close to the viewer, patched tarmac in the middle.
    const curb = close ? 0.77 : 0.8
    const dx = (edge - vx) * curb
    const ratio = (H - eye) / pad
    const cornerX = vx + (edge - vx) * ratio
    const curbX = vx + dx * ratio
    const st = mix(p.shade, p.stone, 0.32)
    g.poly(
        [
            [vx, eye],
            [cornerX, H],
            [curbX, H]
        ],
        st
    )
    const dist = round(abs(cornerX - curbX))
    for (let v = eye + 4; v < H; v++) {
        const s = (v - eye) / (H - eye)
        const k = ((a.view.depth(s) % 37) + 37) % 37
        const u = vx + (min(cornerX, curbX) - vx) * s
        if (k < 1.8 / s) g.span(u, v, dist * s, mix(p.ink, st, 0.36))
        const edge0 = vx + (curbX - vx) * s
        g.span(edge0 - 2 * s, v, 4 * s, p.stone)
        g.dot(edge0 - streetSide * 3 * s, v, p.dark)
        if (!close && ((a.view.depth(s) % 132) + 132) % 132 < 78)
            g.span(edge0 - streetSide * 19 * s, v, max(1, s * 5), mix(p.glass, p.stone, 0.37))
    }
    g.flecks(r, min(curbX, cornerX), H - 30, dist + 11, 30, 134, p.lit, 0.23, 4)
    if (close) {
        const left = streetSide === -1
        const color = left ? 0xfb6476 : 0x38cacc
        if (left) {
            vending(a, g, 28, 224, 0xb5414c)
            bike(a, g, 69, 215)
        } else {
            g.rect(466, 170, 42, 61, p.ink)
            g.rect(468, 172, 38, 51, p.shade)
            for (let i = 0; i < 8; i++) g.span(469, 173 + i * 6, 34, p.dark)
            fan(g, p, 474, 187)
            fan(g, p, 474, 205)
            for (let j = 0; j < 4; j++) pot(a, g, r, 415 + j * 14, 213 + j * 3, 9)
        }
        for (let j = 0; j < 180; j++) {
            const u = r.int(0, 125)
            const v = r.int(0, 46)
            const x = left ? u + 50 : W - u - 79
            const y = 212 + v - u * 0.19
            const c = mix(p.shade, color, r.unit() * 0.55)
            for (let k = 0; k < r.int(2, 14); k++) g.shade(x + k, y, c, 0.66)
        }
    }
}
