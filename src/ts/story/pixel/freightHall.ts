import { type Artwork, type Layer, type Point, Random, W, H, mix, sin, cos, PI, round } from './paints'
import { textureLayer } from './definition'
import { project, type as lettering } from './architecture'
import { metal, lip, timber } from './surface'

function carton(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, z: number, index: number) {
    const { p } = a
    const tone = [0xac734c, 0xd7ae71, 0x9c6945, 0xdcbe89, 0xb39d78][index % 5]
    const body = mix(p.dark, tone, 0.36 + 0.43 * p.light)
    const shade = mix(body, p.ink, 0.54),
        tape = mix(body, p.glass, 0.55),
        top = mix(body, p.lit, 0.39)
    const dy = -z * 0.49
    g.poly(
        [
            [x, y],
            [x - z, y + dy],
            [x - z, y + dy - h],
            [x, y - h]
        ],
        shade
    )
    g.poly(
        [
            [x, y - h],
            [x - z, y + dy - h],
            [x + w - z, y + dy - h],
            [x + w, y - h]
        ],
        top
    )
    g.fade(x, y - h, w, h, body, mix(body, p.dark, 0.19), 8)
    g.line(x, y - h, x - z, y - h + dy, p.stone, 0.63)
    g.span(x, y - h, w, tape)
    g.rect(x, y - 0.72, w, 0.76, p.ink)
    g.rect(x, y - h, 0.87, h, mix(body, p.lit, 0.2))
    const mid = x + w * 0.51
    g.line(mid, y - h, mid - z, y - h + dy, tape, 1.87)
    g.rect(mid, y - h, 2, h * 0.27, tape)
    if (index % 2) {
        g.rect(x + w * 0.56, y - h * 0.54, w * 0.32, h * 0.32, mix(p.glass, 0xeee6da, 0.45))
        for (let i = 0; i < 6; i++)
            g.rect(x + w * (0.59 + 0.046 * i), y - h * 0.46, 0.51, h * (i % 2 ? 0.12 : 0.18), p.ink)
    } else {
        for (let i = 0; i < 2; i++) {
            const u = x + 3 + 4 * i,
                v = y - h * 0.43
            g.line(u, v, u, v - 3.1, p.dark, 0.7)
            g.path(
                [
                    [u - 1.36, v - 1.87],
                    [u, v - 3.76],
                    [u + 1.3, v - 1.87]
                ],
                p.dark,
                0.58
            )
        }
    }
    if (index % 3 === 1) for (const k of [0.14, 0.92]) g.rect(x + w * k, y - h, 1, h, p.ink)
}

function bay(a: Artwork, i: number) {
    const { p } = a,
        g = textureLayer(a.back, 150, 188)
    const r = new Random(95103 + i * 9427)
    const open = i === 2 || i === 5
    const tin = mix(p.stone, 0x54758c, 0.45),
        deep = mix(p.ink, 0x172337, 0.43)
    const gold = mix(p.gold, 0xeea941, 0.6)
    metal(a, g, 0, 0, 150, 188, tin, 50)
    for (let u = 1; u < 150; u += 4) {
        g.rect(u, 4, 2, 162, mix(tin, p.ink, 0.43))
        g.rect(u + 1.87, 4, 0.71, 162, mix(tin, p.glass, 0.27))
        for (let j = 0; j < 5; j++) g.rect(u + 0.42, j * 34 + 6, 0.8, 0.91, p.lit)
    }
    for (const y of [2, 17, 34]) {
        g.rect(0, y, 150, 2, deep)
        g.span(0, y, 150, p.stone)
    }
    g.rect(3, 3, 4, 176, p.dark)
    g.rect(4, 3, 1, 176, p.stone)
    g.rect(9, 68, 24, 14, deep)
    g.rect(10, 69, 22, 12, mix(p.glass, 0xbad2d6, 0.49))
    lettering(g, '0' + (i + 1), 12, 70, deep, 1.49)
    g.rect(16, 111, 17, 31, p.dark)
    g.rect(17, 112, 15, 28, p.stone)
    for (let j = 0; j < 3; j++) g.span(19, 115 + j * 2, 11, p.dark)
    for (let j = 0; j < 2; j++) g.oval(21 + j * 6, 126, 2.5, 2.5, j ? 0xce4d38 : p.mint)
    g.path(
        [
            [24, 111],
            [24, 91],
            [3, 91]
        ],
        p.ink,
        1.64
    )
    g.rect(31, 60, 110, 105, deep)
    g.rect(33, 61, 104, 6, p.shade)
    const shade = mix(p.ink, tin, 0.27)
    if (open) {
        // The rear rack and the nearest two rows share the threshold
        // but recede to separate depths inside the loading door.
        g.fade(39, 66, 93, 95, p.shade, p.ink)
        for (let n = 0; n < 3; n++) {
            const x = 65 + n * 18
            g.rect(x, 98, 1.4, 49, p.stone)
            for (let j = 0; j < 4; j++) {
                const y = 111 + j * 11
                carton(a, g, x + 1, y, 14, 8, 1, n + j)
                g.span(x, y, 17, 0x995033)
            }
        }
        g.poly(
            [
                [39, 165],
                [71, 140],
                [99, 140],
                [134, 165]
            ],
            p.shade
        )
        for (const d of [-1, 1]) {
            for (let j = 0; j < 5; j++) {
                const x = 85 + d * (19 + j * 6),
                    y = 142 + j * 5,
                    h = 39 + j * 9
                g.rect(x - (d > 0 ? 0 : 6), y - h, 7, h, mix(p.ink, p.stone, 0.49))
                for (let k = 0; k < 4; k++) {
                    const v = y - (k * h) / 4,
                        tone = mix(r.one([0xe2bd79, 0x97a49d, 0x815541]), deep, 0.41)
                    g.rect(x - (d > 0 ? 0 : 6), v - h * 0.2, 6, h * 0.18, tone)
                    g.rect(x - (d > 0 ? 0 : 6), v - 1.1, 6, 1.65, mix(0xe47e31, deep, 0.21))
                }
                g.rect(x, y - h, 1.41, h, deep)
            }
        }
        for (let j = 0; j < 3; j++) {
            const y = 91 + j * 6
            g.rect(75 + j * 2, y, 20 - j * 4, 1.31, p.sun)
            g.glow(85, y, 13, p.gold, 0.35, 0.53)
        }
    }
    for (let j = 0; j < (open ? 4 : 18); j++) {
        const y = 66 + j * 5.63
        g.rect(38, y, 94, 5.97, deep)
        g.rect(38, y + 0.76, 94, 4.31, mix(tin, p.glass, 0.24 - (0.16 * j) / 18))
        g.span(38, y + 1, 94, p.stone)
        if (!open && j === 9) for (let k = 0; k < 3; k++) g.rect(48 + k * 26, y, 20, 6, p.dark)
    }
    for (const x of [33, 132]) {
        g.rect(x, 65, 7, 102, deep)
        for (let j = 0; j < 10; j++) {
            const y = 72 + j * 9.2
            g.poly(
                [
                    [x, y + 4],
                    [x + 7, y],
                    [x + 7, y + 4],
                    [x, y + 8]
                ],
                gold
            )
        }
        g.rect(x - 2, 145, 11, 26, shade)
        g.rect(x, 145, 3, 26, p.dark)
    }
    g.rect(0, 166, 150, 22, shade)
    lip(a, g, 0, 166, 150, 7)
    for (let j = 0; j < 2; j++) {
        g.rect(41 + j * 74, 167, 15, 16, p.ink)
        g.span(41 + j * 74, 167, 15, p.stone)
    }
    g.rect(58, 164, 50, 21, deep)
    for (let j = 0; j < 4; j++) g.span(62, 166 + j * 4, 43, tin)
    g.span(0, 164, 150, gold)
    g.rect(61, 48, 48, 9, deep)
    g.rect(62, 48, 46, 5, p.stone)
    g.rect(63, 52, 44, 3, p.sun)
    g.glow(85, 55, 52, p.sun, 0.39, 0.51)
    g.oval(24, 100, 5, 5, deep)
    g.oval(24, 100, 3, 3, open ? 0x75df8f : 0xe44539)
    return g
}

function pallet(a: Artwork, g: Layer, x: number, y: number, s: number) {
    const { p } = a
    g.oval(x + 14 * s, y + 1, 39 * s, 4 * s, p.ink)
    timber(a, g, x, y - 5, 45 * s, 6, mix(p.stone, 0xb07c43, 0.43), false)
    for (let j = 0; j < 2; j++) g.rect(x + 5 + j * 21 * s, y - 3.7, 15 * s, 3, p.ink)
    const side = 18 * s
    carton(a, g, x + 23 * s, y - 6, 21 * s, 16 * s, side, 13)
    carton(a, g, x + 1 * s, y - 6, 21 * s, 16 * s, side, 2)
    carton(a, g, x + 3 * s, y - 6 - 16 * s, 29 * s, 14 * s, side * 0.79, 9)
    carton(a, g, x + 10 * s, y - 6 - 30 * s, 17 * s, 10 * s, side * 0.53, 8)
}
function truck(a: Artwork, x: number, y: number) {
    const { p, front: g } = a
    const q = (u: number, v: number): Point => [x + u, y - v]
    const draw = (c: number, ...pts: Point[]) =>
        g.poly(
            pts.map(([u, v]) => q(u, v)),
            c
        )
    const rect = (u: number, v: number, w: number, h: number, c: number) => g.rect(...q(u, v + h), w, h, c)
    const gold = mix(0xed9b2a, p.stone, p.night ? 0.51 : 0.21),
        orange = mix(gold, p.ink, 0.42)
    g.oval(x + 4, y + 0.5, 53, 3.7, mix(p.ink, p.stone, 0.178))
    g.oval(x + 1, y - 0.51, 39, 2.36, p.ink)
    draw(orange, [-27, 9], [-33, 12], [-33, 24], [-25, 28], [-22, 13])
    g.line(...q(-31, 24), ...q(-25, 27), gold, 1.13)
    g.line(...q(-33, 18), ...q(-27, 15), p.ink, 0.87)
    rect(-28, 8, 49, 18, p.ink)
    rect(-25, 8, 35, 22, orange)
    draw(gold, [-27, 24], [-24, 28], [3, 30], [5, 22], [-27, 18])
    draw(orange, [-27, 22], [-27, 9], [-19, 5], [-11, 9], [-16, 20])
    draw(p.shade, [-22, 28], [-18, 53], [10, 54], [14, 49], [10, 31], [8, 51], [-16, 50], [-19, 28])
    rect(-18, 26, 2, 25, p.dark)
    rect(-21, 50, 34, 3, p.ink)
    rect(-20, 53, 32, 1, p.stone)
    rect(-2, 48, 7, 2, p.stone)
    rect(-18, 31, 1, 19, p.stone)
    rect(9, 33, 1, 16, p.stone)
    rect(-15, 44, 3, 3, p.dark)
    g.line(...q(-17, 46), ...q(-14, 46), p.stone, 0.91)
    draw(p.shade, [-10, 6], [4, 6], [3, 8], [-11, 8])
    for (let j = 0; j < 3; j++) rect(-9 + j * 4, 7, 2, 0.77, p.stone)
    for (let j = 0; j < 3; j++) {
        g.line(...q(1 + j * 2, 25), ...q(-2 + j * 2, 30 + j), p.dark, 0.65)
        g.oval(...q(-2 + j * 2, 30 + j), 0.78, 0.81, p.gold)
    }
    rect(-16, 54, 5, 3, 0xf18b35)
    g.animate('light', x - 13, y - 57, 3, p.gold)
    draw(p.ink, [-13, 38], [-10, 37], [-8, 31], [0, 30], [0, 27], [-12, 27])
    g.line(...q(5, 26), ...q(8, 36), p.ink, 2)
    g.line(...q(4, 36), ...q(12, 38), p.ink, 2)
    rect(-26, 10, 5, 4, 0xcb5346)
    rect(-11, 10, 14, 13, gold)
    lettering(g, '3', x - 8, y - 20, p.ink)
    for (let j = 0; j < 4; j++) rect(-25, 15 + j * 2, 9, 1, p.ink)
    rect(7, 20, 13, 7, gold)
    rect(13, 21, 5, 5, p.sun)
    for (const [i, u] of [-16, 15].entries()) {
        const r = i ? 10 : 8
        g.oval(...q(u, r), r, r, p.ink)
        g.oval(...q(u, r), r * 0.64, r * 0.64, p.stone)
        g.oval(...q(u, r), r * 0.4, r * 0.4, p.dark)
        for (let j = 0; j < 5; j++)
            g.oval(...q(u + cos(j * PI * 0.4) * 3, r + sin(j * PI * 0.4) * 3), 0.59, 0.59, p.lit)
    }
    for (const u of [20, 25]) {
        rect(u, 8, 4, 57, p.ink)
        rect(u + 0.6, 10, 1, 54, p.stone)
    }
    rect(31, 4.5, 26, 1, p.ink)
    rect(22, 17, 1.51, 33, p.stone)
    rect(27, 9, 1, 39, mix(p.glass, gold, 0.36))
    g.path([q(24, 22), q(26, 52), q(30, 57), q(31, 55), q(30, 21)], p.ink, 0.84)
    for (const v of [26, 51, 61]) rect(19, v, 12, 2, p.dark)
    rect(28, 6, 3, 25, p.ink)
    rect(29, 5, 36, 2, p.dark)
    rect(29, 7, 36, 0.77, p.stone)
}
export function freightHall(a: Artwork) {
    const { back: g, front: f, p, rng: r } = a
    const y = 114
    g.fade(0, 129, W, H - 129, p.stone, p.ink)
    // The edges of the building converge off screen to the right.
    // Each successive bay is the same depth in space.
    const n0 = -212,
        far = 1044
    const at = (j: number) => {
        const s = 1 / (1 + 0.175 * j)
        return { x: far + (n0 - far) * s, y: y + 106 * s, s }
    }
    for (let i = 0; i < 8; i++) {
        const b = at(i),
            c = at(i + 1)
        if (b.x >= W) break
        project(g, bay(a, i), 150, 188, b.x, c.x, b.y, c.y, y, p.sky, 0.021 * i, 219 * b.s)
        const x = b.x,
            v = b.y
        g.line(x, v - 219 * b.s, c.x, c.y - 219 * c.s, p.ink, 5 * b.s)
        g.line(x, v - 220 * b.s, c.x, c.y - 220 * c.s, p.glass, 1)
        g.line(x, v, c.x, c.y, p.ink, 3 * b.s)
        const stripe = x + 23 * b.s
        const end = stripe + ((stripe - 136) * (H - v - 3)) / (v + 3 - y)
        g.line(stripe, v + 3, end, H, mix(p.gold, p.stone, 0.31), 2.3 * b.s)
        const lightX = x + (c.x - x) * 0.58,
            lightY = v - 151 * b.s
        g.glow(lightX, lightY, 43 * b.s, p.sun, 0.34, 0.68)
        g.glow(lightX, v + 16, 59 * b.s, p.gold, p.night ? 0.18 : 0.061, 0.22)
        if (p.wet) g.glow(lightX, v + 10, 17 * b.s, p.sun, 0.31, 4)
    }
    for (let j = 0; j < 1360; j++) {
        const x = r.int(0, W),
            v = r.int(round(206 - x * 0.082), H)
        g.span(x, v, r.int(1, 7), mix(g.at(x, v), r.unit() > 0.68 ? p.stone : p.dark, r.unit() * 0.41))
    }
    g.line(0, 251, W, 184, p.ink, 1.5)
    g.line(0, 253, W, 186, p.stone, 0.87)
    for (let j = 0; j < 30; j++) {
        const u = j * 17
        const v = 251 - u * 0.13
        g.line(u, v, 136 + ((u - 136) * (256 - y)) / (v - y), 256, mix(p.stone, p.ink, 0.69), 0.65)
    }
    pallet(a, g, 79, 219, 1.1)
    pallet(a, g, 328, 204, 0.75)
    pallet(a, g, 371, 201, 0.67)
    pallet(a, f, 18, 235, 1.26)
    truck(a, 189, 226)
    for (const u of [115, 144, 264, 331]) {
        const v = 216 - u * 0.074,
            h = 35 - u * 0.037
        f.oval(u, v, 6, 2, p.dark)
        f.rect(u - 3, v - h, 6, h, p.ink)
        for (let k = 0; k < 3; k++) {
            f.rect(u - 3, v - h + 1 + (k * h) / 3, 6, h / 6, p.gold)
            f.rect(u + 1, v - h + 1 + (k * h) / 3, 1.21, h / 6, p.glass)
        }
    }
}
