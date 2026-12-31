import { type Artwork, type Point, W, H, mix, PI, sin, cos, abs } from './paints'
import { lawn, blades, leaves, hedge, pine } from './grove'
import { cable } from './maritime'
import { timber, metal } from './surface'
import { crag } from './headland'

function lantern(a: Artwork, x: number, y: number) {
    const { front: g, p } = a
    g.ring(x, y - 13, 4.55, p.ink, 1.06)
    g.oval(x, y - 7, 4.79, 6.27, p.dark)
    g.oval(x, y - 7, 3.26, 5.13, p.gold)
    g.rect(x - 0.71, y - 9, 1.51, 6, p.sun)
    for (const d of [-1, 1]) {
        g.line(x + d * 4.1, y - 2, x + d * 4.1, y - 12, p.ink, 1.13)
        g.line(x + d * 2.72, y - 2, x - d * 2.72, y - 11, p.shade, 0.54)
    }
    g.rect(x - 4.74, y - 13, 9.41, 1.96, p.dark)
    g.rect(x - 3, y - 15, 6, 2.32, p.ink)
    g.rect(x - 5, y - 2, 10, 2.48, p.shade)
    g.oval(x, y, 6.31, 0.91, p.ink)
    g.glow(x, y - 7, 28, p.gold, 0.52)
    g.animate('light', x, y - 6, 5, p.gold)
}
function tent(a: Artwork, x: number, y: number, s: number, blue = false) {
    const { p, front: g } = a
    const pt = (k: number, h: number): Point => [x + k * s, y - h * s]
    const line = (i: number, j: number, u: number, v: number, c: number, w = 1) =>
        g.line(...pt(i, j), ...pt(u, v), c, s * w)
    const poly = (shape: Point[], c: number) =>
        g.poly(
            shape.map(([i, j]) => pt(i, j)),
            c
        )
    const cloth = mix(p.shade, blue ? 0x317881 : 0xff872c, 0.59 + p.light * 0.33)
    const lit = mix(cloth, p.sun, p.night ? 0.53 : 0.3)
    const shade = mix(cloth, p.shade, 0.47)
    const stitch = mix(cloth, p.glass, 0.49)
    g.oval(...pt(26, -0.4), 74 * s, 4 * s, p.ink)
    // Tension between the ridge and the two end pegs pulls the seams
    // away from a perfect triangle. The front flap is rolled and tied.
    poly(
        [
            [-44, 0],
            [-21, 36],
            [-5, 62],
            [0, 72],
            [66, 68],
            [80, 43],
            [99, 7],
            [43, 0]
        ],
        cloth
    )
    poly(
        [
            [0, 72],
            [25, 68],
            [47, 67],
            [66, 68],
            [80, 43],
            [99, 7],
            [43, 0],
            [24, 33]
        ],
        shade
    )
    poly(
        [
            [6, 67],
            [26, 65],
            [51, 64],
            [66, 65],
            [78, 39],
            [92, 11],
            [46, 7],
            [27, 39]
        ],
        mix(cloth, p.shade, 0.24)
    )
    poly(
        [
            [23, 67],
            [45, 65],
            [78, 7],
            [45, 6]
        ],
        mix(cloth, p.ink, 0.17)
    )
    poly(
        [
            [8, 65],
            [39, 19],
            [43, 4],
            [27, 32]
        ],
        mix(cloth, p.sun, 0.18)
    )
    poly(
        [
            [24, 62],
            [43, 57],
            [51, 40],
            [32, 42]
        ],
        p.dark
    )
    for (let n = 0; n < 6; n++)
        line(26 + n * 2.9, 59 - n * 0.7, 33 + n * 3.07, 43 - n * 0.44, mix(p.dark, p.glass, 0.39), 0.74)
    line(31, 51, 47, 48, p.shade, 0.81)
    poly(
        [
            [21, 65],
            [46, 61],
            [44, 56],
            [23, 59]
        ],
        cloth
    )
    poly(
        [
            [43, 0],
            [99, 7],
            [98, 11],
            [43, 5]
        ],
        p.dark
    )
    poly(
        [
            [0, 72],
            [4, 63],
            [28, 27],
            [43, 0],
            [-44, 0],
            [-21, 36],
            [-5, 62]
        ],
        lit
    )
    poly(
        [
            [-43, 4],
            [-2, 65],
            [-9, 31],
            [-20, 13]
        ],
        cloth
    )
    poly(
        [
            [-35, 2],
            [-1, 59],
            [27, 4],
            [18, 1]
        ],
        p.dark
    )
    poly(
        [
            [-29, 3],
            [-3, 52],
            [16, 3]
        ],
        mix(p.ink, cloth, 0.17)
    )
    poly(
        [
            [-32, 2],
            [-21, 11],
            [10, 11],
            [22, 2]
        ],
        mix(p.shade, 0x8e5134, 0.53)
    )
    for (let k = 0; k < 3; k++) line(-27 + k * 2, 3 + k * 2, 17 - k * 2, 3 + k * 2, p.stone, 0.67)
    poly(
        [
            [-3, 60],
            [11, 39],
            [28, 3],
            [14, 0],
            [0, 22],
            [-8, 27]
        ],
        cloth
    )
    poly(
        [
            [-2, 60],
            [-3, 35],
            [-8, 26],
            [1, 28],
            [6, 36]
        ],
        lit
    )
    line(-9, 27, 1, 28, p.ink, 2.16)
    line(-8, 27, -4, 22, stitch, 1.05)
    line(-42, 1, -2, 67, stitch, 1.42)
    line(0, 70, 43, 2, stitch, 1.34)
    line(4, 71, 66, 68, stitch, 1.58)
    line(66, 68, 99, 7, stitch, 1.14)
    line(-43, 0, 42, 0, p.ink, 2.42)
    for (const [u, h, v, b] of [
        [-1, 71, -63, -1],
        [66, 67, 114, 3],
        [46, 13, 71, -3],
        [-35, 13, -54, -5]
    ]) {
        g.line(...pt(u, h), ...pt(v, b), p.dark, 1.38 * s)
        g.line(...pt(u, h), ...pt(v, b), p.glass, 0.64 * s)
        line(v, b + 4, v + 1, b - 2, p.dark, 1.47)
        line(v - 0.4, b + 4, v + 2, b + 4, p.glass, 0.76)
    }
    line(-4, 55, -4, 17, p.ink, 1.18)
    line(-6, 22, -3, 22, p.shade, 1.32)
    line(-7, 14, 0, 14, p.shade, 0.91)
    g.oval(...pt(-4, 17), 2.5 * s, 3.4 * s, p.gold)
    g.glow(...pt(-3, 18), 37 * s, p.hot, 0.4)
    g.glow(...pt(18, 35), 61 * s, p.gold, p.night ? 0.26 : 0.11)
    g.animate('light', ...pt(-4, 17), 5 * s, p.gold)
}
function firepit(a: Artwork, x: number, y: number) {
    const { front: g, p, rng: r } = a
    const coal = mix(p.ink, 0x6d2619, 0.47)
    g.oval(x, y + 2, 37, 10, p.ink)
    g.oval(x, y, 31, 8, coal)
    for (let k = 0; k < 18; k++) {
        const theta = (PI * k) / 9,
            u = x + cos(theta) * 31,
            v = y + sin(theta) * 8
        crag(a, g, u, v + 3, r.int(8, 14), r.int(5, 11), mix(p.stone, p.ink, 0.31))
    }
    for (let k = 0; k < 56; k++)
        g.oval(x + r.int(-18, 18), y + r.int(-4, 2), r.unit() * 2, 0.63, k % 3 ? 0xfe6d29 : p.gold)
    for (let j = 0; j < 4; j++) {
        const d = j % 2 ? 1 : -1,
            u = x + d * (21 - j * 2),
            v = y + 4 - j * 2
        g.line(u - 3, v - 3, x - 0.48 * d, y - 16 + j, 0x462628, 5.72)
        g.line(u - 3, v - 3, x - 0.48 * d, y - 16 + j, 0xbd5b2f, 1.62)
        g.oval(u, v, 3.56, 3.3, p.ink)
        g.oval(u - 0.26, v - 0.26, 2.76, 2.28, 0xb76131)
        g.oval(u - 0.19, v - 0.19, 1.81, 1.65, coal)
        g.oval(u, v, 0.85, 0.83, p.hot)
    }
    g.animate('fire', x, y - 5, 27, 0xff8533)
    g.glow(x, y - 9, 88, 0xff732d, 0.47, 0.66)
    g.glow(x, y + 3, 76, 0xff9641, 0.32, 0.22)
}
function chair(a: Artwork, x: number, y: number, d: number) {
    const { front: g, p } = a
    const body = mix(p.dark, 0x99934b, p.light * 0.62 + 0.17)
    const pt = (i: number, j: number): Point => [x + i * d, y - j]
    const rod = (i: number, j: number, u: number, v: number) => {
        g.line(...pt(i, j), ...pt(u, v), p.ink, 2.37)
        g.line(...pt(i, j), ...pt(u, v), p.stone, 0.86)
    }
    g.oval(x, y, 29, 5, p.ink)
    for (let i = 0; i < 2; i++) {
        const u = i * 17,
            v = i * 7
        rod(-18 + u, v, 6 + u, 27 + v)
        rod(-24 + u, 48 + v, 5 + u, v)
        g.oval(...pt(-6 + u, 14 + v), 1.77, 1.69, p.glass)
    }
    g.poly([pt(-24, 47), pt(-7, 54), pt(3, 25), pt(21, 24), pt(5, 14), pt(-15, 18)], body)
    g.poly([pt(-24, 47), pt(-8, 54), pt(3, 25), pt(-15, 18)], mix(body, p.shade, 0.57))
    rod(-24, 48, -15, 18)
    rod(-25, 48, -7, 55)
    rod(-15, 18, 6, 14)
    rod(-17, 29, 6, 27)
}
function telescope(a: Artwork, x: number, y: number) {
    const { front: g, p } = a
    const chrome = mix(p.stone, p.glass, 0.43)
    g.oval(x, y, 31, 5, p.ink)
    for (const d of [-1, 0, 1]) {
        const t = x + d * 23,
            v = y + (d === 0 ? 3 : -2)
        g.line(x, y - 47, t, v, p.ink, 3.22)
        g.line(x, y - 47, t, v, chrome, 0.87)
        g.rect(t - 1.31, v - 1, 5, 2.02, p.ink)
        g.line(x, y - 20, x + d * 12, y - 22, p.dark, 1.65)
    }
    g.oval(x, y - 46, 5, 6, p.dark)
    g.line(x - 16, y - 42, x + 31, y - 76, p.ink, 11)
    g.line(x - 16, y - 42, x + 30, y - 76, p.glass, 7.34)
    g.line(x - 14, y - 42, x + 29, y - 74, p.fog, 3)
    for (let i = 0; i < 4; i++) {
        const u = x - 12 + i * 13.86,
            v = y - 46 - i * 10.21
        g.line(u, v, u + 6.7, v + 9, p.ink, 1.91)
        g.line(u + 0.56, v, u + 7, v + 8, chrome, 0.81)
    }
    g.line(x + 27, y - 74, x + 36, y - 80, p.ink, 11.12)
    g.line(x + 34, y - 79, x + 37, y - 81, p.stone, 8.75)
    g.poly(
        [
            [x + 34, y - 80],
            [x + 39, y - 83],
            [x + 47, y - 74],
            [x + 41, y - 70]
        ],
        p.ink
    )
    g.line(x + 39, y - 82, x + 46, y - 74, p.fog, 1.61)
    g.line(x - 9, y - 48, x + 27, y - 74, p.glass, 0.88)
    g.oval(x + 1, y - 46, 3.75, 3.35, p.stone)
    g.oval(x + 1, y - 46, 2.13, 2.19, p.ink)
    g.line(x + 4, y - 45, x + 14, y - 48, p.glass, 0.91)
    g.oval(x + 14, y - 48, 2, 1.28, p.dark)
    g.line(x - 24, y - 35, x - 10, y - 45, p.ink, 3)
    g.line(x - 26, y - 37, x - 23, y - 33, p.stone, 2.7)
    g.line(x - 10, y - 54, x + 7, y - 66, p.ink, 2.82)
    g.line(x - 2, y - 59, x + 1, y - 54, p.dark, 1.34)
}

export function campsite(a: Artwork) {
    const { front: g, p, rng: r } = a
    const watch = a.is('star-camp')
    const dark = mix(p.ink, 0x493527, p.light * 0.51)
    const grass = leaves(a, 0x54683d)
    lawn(a, g, 182, 0, H - 182, grass)
    for (let i = 0; i < 34; i++) {
        const q = r.int(0, 127),
            x = i % 2 ? q : W - q
        pine(a, g, x, 185 + r.int(0, 16), r.int(41, 156), p.dark)
    }
    for (const x of [36, 81, 423, 469]) pine(a, g, x, 204, r.int(138, 203))
    for (let i = 0; i < 430; i++) {
        const u = r.int(83, 415),
            v = r.int(193, H)
        const k = abs(v - 218) / 37 + abs(u - 251) / 206
        if (k + r.unit() * 0.71 > 1.72) continue
        const c = mix(dark, p.stone, 0.11 + r.unit() * 0.27)
        g.oval(u, v, r.int(3, 28), r.unit() * 3.61, c)
        if (i % 4 === 0) blades(g, r, u, v, 3 + r.unit() * 6, grass, 0.66)
    }
    g.flecks(r, 114, 199, 291, 53, 581, p.stone, 0.32, 5)
    for (let i = 0; i < 23; i++) {
        const x = r.int(112, 412)
        blades(g, r, x, 226 + sin(x * 0.1) * 22, r.int(4, 11), grass, 0.65)
    }
    if (watch) {
        tent(a, 151, 204, 0.82, true)
        const x = 192
        timber(a, g, x - 30, 222, 55, 8, p.shade)
        g.rect(x - 30, 230, 55, 9, p.dark)
        metal(a, g, x - 18, 233, 31, 2, p.stone)
        g.rect(x - 8, 229, 9, 4, p.glass)
        lantern(a, 189, 222)
        telescope(a, 272, 226)
        chair(a, 350, 231, -1)
        g.animate('motes', 198, 172, 93, p.gold, 49)
    } else {
        const strand = (x: number) => 76 + 32 * sin(((x - 104) * PI) / 279) + (x - 104) * 0.091
        for (const x of [105, 384]) {
            timber(a, g, x - 1, strand(x) - 8, 4, 218 - strand(x), p.dark)
            cable(g, x, strand(x), x + (x === 105 ? -38 : 39), 214, 4, p.stone, 0.89)
        }
        for (let i = 0; i < 13; i++) {
            const u = 105 + 23.23 * i,
                v = strand(u)
            if (i < 12) g.line(u, v, u + 23.23, strand(u + 23.23), p.ink, 1.19)
            const ext = 4 + (i % 3) * 2
            g.rect(u - 0.59, v, 1.22, ext + 2, p.dark)
            g.oval(u, v + ext + 2, 1.94, 2.13, p.gold)
            g.oval(u, v + ext + 1.46, 0.97, 1.31, p.sun)
            if (p.night) g.glow(u, v + ext + 2, 16, p.gold, 0.62)
            if (i % 3 === 0) g.animate('light', u, v + ext + 1, 3, p.hot)
        }
        tent(a, 283, 203, 1)
        chair(a, 147, 228, 1)
        firepit(a, 223, 226)
        // Camp table, enamel mug and lantern.
        for (const u of [325, 373]) g.line(u, 220, u - 3, 243, p.ink, 3)
        g.poly(
            [
                [311, 223],
                [331, 214],
                [392, 214],
                [383, 224]
            ],
            p.stone
        )
        timber(a, g, 312, 223, 71, 5, dark)
        for (let j = 0; j < 3; j++) g.line(319 + j * 5, 221 - j * 2, 381 + j * 4, 221 - j * 2, p.shade, 0.52)
        lantern(a, 338, 219)
        g.ring(365, 215, 2.98, p.glass, 1.21)
        g.rect(355, 211, 9, 9, p.glass)
        g.oval(359.51, 211, 4.72, 1.43, p.ink)
        g.animate('steam', 359, 210, 9, p.glass)
        for (let i = 0; i < 3; i++) {
            const u = 79 + i * 29
            timber(a, g, u, 236 - i * 5, 46, 8, dark)
            g.oval(u + 45, 240 - i * 5, 4, 4, p.stone)
            g.ring(u + 45, 240 - i * 5, 2.6, p.ink, 0.77)
        }
    }
    if (p.night) {
        g.glow(251, 232, 118, watch ? p.fog : p.stone, 0.29, 0.51)
        if (!watch) g.glow(229, 217, 93, p.gold, 0.22, 0.38)
    }
    hedge(a, g, 250, -8, 109, 23)
    hedge(a, g, 252, 402, W + 14, 24)
    for (let j = 0; j < 160; j++) {
        const u = r.int(0, W)
        blades(g, r, u, r.int(249, 264), r.int(6, 16) * (abs(u - 250) > 120 ? 1.6 : 0.8), grass, -0.51)
    }
}
