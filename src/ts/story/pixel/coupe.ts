import { Artwork, type Layer, type Point, cos, sin, PI, mix } from './paints'
import { type } from './architecture'

/** A low three-quarter view. Front axle and rear tyre use different
 * diameters. Door seams, reflections and sill follow their common axis. */
export function coupe(a: Artwork, g: Layer, cx: number, base: number, scale: number, police = false) {
    const { p } = a,
        s = scale
    const x = cx + (police ? 108 : -108) * s,
        y = base - 99 * s,
        d = police ? -1 : 1
    const q = (u: number, v: number): Point => [x + d * u * s, y + v * s]
    const path = (c: number, ...points: number[][]) =>
        g.poly(
            points.map(([u, v]) => q(u, v)),
            c
        )
    const line = (c: number, u: number, v: number, b: number, w: number, r = 1) =>
        g.line(...q(u, v), ...q(b, w), c, s * r)
    const oval = (u: number, v: number, w: number, h: number, c: number) =>
        g.oval(x + u * d * s - 0.5, y + v * s - 0.5, w * s, h * s, c)
    const body = police ? mix(p.glass, 0xf1f2ee, 0.63) : mix(0x3273a4, p.shade, 0.13 + 0.38 * (1 - p.light))
    const ink = mix(p.ink, 0x060d19, 0.67),
        dark = mix(ink, body, 0.33),
        shade = mix(ink, body, 0.6)
    const mid = mix(body, p.air, 0.37),
        bright = mix(body, p.glass, 0.62),
        shine = mix(p.sun, 0xfff8e3, 0.56)
    const trim = mix(ink, 0xb1c7cd, 0.53 + p.light * 0.21),
        glass = mix(p.sky, 0x152944, 0.71)
    const patrol = 0x215fa2
    const lights = p.night || p.obscure
    const fire = lights ? 0xfff3bd : mix(bright, 0xfef5ce, 0.43)
    const brake = 0xe74b43
    // Pooled contact shadow and a broken reflection of the bumper on wet tarmac
    oval(105, 88, 110, 11, ink)
    path(ink, [5, 87], [61, 97], [142, 92], [221, 77], [164, 70], [41, 76])
    if (p.wet) {
        for (let i = 0; i < 36; i++) {
            const u = (i * 61) % 201,
                v = 96 - u * 0.068 + ((i * 17) % 22)
            line(mix(ink, i % 3 ? body : bright, 0.23), u, v, u + 4 + (i % 11), v, 1 + (i % 3) * 0.6)
        }
    }
    // Far tyres, arches, body lower and upper
    oval(20, 78, 12, 17, ink)
    oval(157, 70, 11, 16, ink)
    path(
        ink,
        [1, 62],
        [6, 53],
        [26, 44],
        [57, 39],
        [87, 17],
        [100, 12],
        [149, 12],
        [161, 16],
        [187, 34],
        [210, 36],
        [216, 43],
        [217, 67],
        [213, 75],
        [189, 80],
        [71, 94],
        [18, 92],
        [0, 87]
    )
    path(dark, [3, 63], [60, 52], [185, 36], [212, 38], [215, 46], [215, 68], [210, 72], [168, 78], [65, 91], [3, 86])
    path(
        body,
        [8, 54],
        [32, 44],
        [58, 39],
        [85, 19],
        [100, 14],
        [142, 13],
        [157, 16],
        [187, 35],
        [211, 37],
        [215, 43],
        [200, 54],
        [69, 69],
        [5, 65]
    )
    path(mid, [53, 40], [90, 16], [104, 13], [146, 13], [155, 16], [121, 17], [85, 41])
    path(bright, [86, 18], [100, 14], [140, 13], [152, 15], [113, 15])
    line(shine, 95, 14, 141, 13, 1.3)
    // Curved windscreen, dashboard and reflected overhead lamps
    path(ink, [57, 41], [86, 18], [93, 16], [137, 17], [103, 43])
    path(glass, [62, 38], [87, 19], [92, 18], [131, 19], [103, 40])
    path(mix(glass, p.air, 0.51), [63, 38], [87, 19], [93, 18], [132, 19], [124, 23], [79, 31])
    path(mix(glass, p.glass, 0.46), [72, 31], [88, 19], [110, 19], [104, 21], [88, 23])
    line(trim, 68, 35, 92, 19, 1.1)
    for (let i = 0; i < 2; i++) {
        const u = 76 + 21 * i
        path(ink, [u, 38], [u + 2, 33], [u + 6, 31], [u + 10, 32], [u + 11, 39])
        line(shade, u + 3, 33, u + 8, 32, 0.9)
        line(ink, 61 + i * 18, 39, 82 + i * 18, 36, 1.12)
    }
    line(ink, 105, 19, 104, 23, 1.8)
    line(ink, 100, 23, 109, 23, 1.7)
    // Side glass: opaque pillars, strip of reflected sky and chrome
    path(ink, [105, 43], [136, 18], [147, 17], [156, 18], [180, 35], [157, 39])
    path(glass, [112, 40], [138, 20], [147, 19], [153, 20], [154, 35])
    path(mix(glass, mid, 0.42), [136, 22], [144, 20], [151, 20], [119, 36])
    path(glass, [158, 21], [175, 34], [159, 35])
    line(trim, 109, 42, 180, 35, 1.5)
    line(bright, 119, 31, 137, 18, 1.7)
    line(shine, 138, 17, 154, 17, 1.08)
    line(shade, 155, 19, 158, 36, 1.48)
    line(mid, 163, 22, 182, 35, 1.23)
    // Side plane with reflected road stripe and door
    path(shade, [68, 60], [97, 45], [108, 43], [204, 35], [213, 39], [211, 53], [172, 62], [75, 74])
    path(body, [71, 58], [98, 45], [114, 43], [205, 36], [211, 39], [160, 45], [132, 49], [97, 54])
    path(mid, [77, 54], [102, 44], [130, 42], [110, 47])
    path(mix(shade, body, 0.35), [104, 58], [182, 48], [166, 62], [117, 74])
    path(body, [107, 74], [171, 64], [169, 73], [105, 82])
    path(police ? patrol : shade, [94, 55], [211, 41], [210, 47], [100, 62])
    line(bright, 71, 59, 211, 41, 1.96)
    line(shine, 103, 55, 148, 49, 0.9)
    line(ink, 105, 78, 174, 70, 1.08)
    line(trim, 105, 80, 171, 72, 1)
    line(ink, 112, 47, 114, 73, 1)
    line(ink, 158, 39, 161, 60, 0.99)
    line(ink, 161, 60, 155, 73, 1.2)
    line(ink, 153, 73, 117, 78, 0.9)
    line(ink, 145, 51, 154, 50, 3)
    line(bright, 146, 51, 152, 50, 1)
    path(ink, [115, 38], [127, 38], [126, 43], [120, 45], [111, 45])
    path(body, [117, 37], [125, 37], [128, 40], [116, 41])
    line(bright, 117, 37, 124, 37, 1.22)
    // Hood, recessed grille, headlights and bumper
    path(mid, [4, 54], [28, 45], [56, 40], [102, 43], [70, 58], [37, 59])
    path(bright, [8, 53], [25, 47], [54, 41], [91, 43], [41, 47], [21, 53])
    path(body, [26, 55], [53, 46], [99, 44], [66, 56])
    line(shine, 8, 54, 67, 58, 1.26)
    line(bright, 62, 57, 98, 44, 1.43)
    line(shade, 16, 53, 39, 45, 0.79)
    path(ink, [2, 55], [67, 59], [72, 69], [64, 75], [1, 70])
    path(shade, [0, 70], [60, 74], [75, 69], [70, 86], [57, 90], [3, 86])
    path(body, [2, 69], [62, 73], [76, 68], [75, 72], [58, 77], [2, 73])
    path(ink, [12, 74], [51, 77], [48, 86], [10, 84])
    for (const k of [0, 2, 4]) line(shade, 14, 76 + k, 48, 79 + k, 1.12)
    for (const [u, v, b, w] of [
        [3, 57, 16, 59],
        [43, 60, 68, 59]
    ]) {
        path(mix(fire, shade, 0.39), [u, v], [b, w], [b - 2, w + 8], [u + 2, v + 7])
        line(fire, u, v + 1, b, w + 1, 2)
        line(shine, u + 2, v + 4, b - 3, w + 4, 1.2)
        for (let j = u + 3; j < b - 1; j += 5) {
            oval(j, v + 4, 1.5, 2.5, fire)
        }
        line(0xffad4f, b - 3, w + 1, b - 4, w + 7, 2)
        if (lights) {
            g.glow(...q((u + b) * 0.5, v + 4), 22 * s, fire, 0.66, 0.65)
            g.glow(...q((u + b) * 0.5 - 8, 98), 18 * s, fire, p.wet ? 0.51 : 0.23, p.wet ? 1.42 : 0.31)
        }
    }
    for (let i = 0; i < 4; i++) line(shade, 20, 60 + i * 2, 40, 62 + i * 2, 0.72)
    line(trim, 29, 63, 32, 63, 2.3)
    line(ink, 1, 85, 56, 90, 2.65)
    line(bright, 1, 84, 54, 88, 1.24)
    line(ink, 57, 90, 74, 84, 2.56)
    path(0xf3edcb, [21, 73], [42, 75], [42, 82], [21, 80])
    for (let i = 0; i < 6; i++) line(ink, 23 + i * 3, 75 + i * 0.3, 23 + i * 3, 78 + i * 0.3, 1.8)
    line(trim, 5, 77, 9, 78, 2.2)
    line(trim, 55, 80, 65, 79, 2.9)
    line(brake, 210, 42, 216, 41, 4)
    if (lights) g.glow(...q(214, 43), 12 * s, brake, 0.57, 0.58)
    // Tyre sidewalls, machined lip, radial spokes and wheel nuts
    for (const [u, v, r] of [
        [91, 80, 19],
        [188, 68, 16.3]
    ]) {
        oval(u - 1, v - 1, r * 0.88, r * 1.12, ink)
        for (let i = 0; i < 18; i++) {
            const z = (i * PI) / 18
            line(
                i < 11 ? mid : bright,
                u - cos(z) * r * 0.91,
                v - 2 - sin(z) * r * 1.15,
                u - cos(z + 0.19) * r * 0.91,
                v - 2 - sin(z + 0.19) * r * 1.15,
                1.65
            )
        }
        oval(u + 1, v, r * 0.78, r, ink)
        oval(u + 2, v, r * 0.58, r * 0.76, trim)
        oval(u + 2, v, r * 0.52, r * 0.66, dark)
        for (let i = 0; i < 10; i++) {
            const z = i * PI * 0.2 + 0.3
            line(
                trim,
                u + 2 + cos(z) * r * 0.19,
                v + sin(z) * r * 0.18,
                u + 2 + cos(z + 0.16) * r * 0.52,
                v + sin(z + 0.16) * r * 0.68,
                1.62
            )
        }
        oval(u + 2, v, r * 0.19, r * 0.25, mid)
        oval(u + 2, v, 1.6, 2, ink)
        line(shine, u - 4, v - r * 0.62, u + 4, v - r * 0.7, 1.19)
    }
    if (police) {
        path(patrol, [25, 49], [56, 42], [88, 43], [53, 54], [38, 54])
        oval(56, 48, 6, 3, p.gold)
        g.rect(...q(132, 9), 28 * s, 5 * s, ink)
        g.rect(...q(132, 6), 12 * s, 6 * s, 0x3387ec)
        g.rect(...q(118, 6), 13 * s, 6 * s, brake)
        g.rect(...q(129, 6), 21 * s, 1.37 * s, shine)
        type(g, '112', q(147, 60)[0], q(147, 60)[1], patrol, 1.43 * s)
    } else {
        line(shade, 189, 35, 192, 28, 2)
        line(shade, 205, 35, 209, 29, 2.5)
        path(ink, [183, 28], [213, 26], [216, 30], [187, 31])
        line(bright, 183, 28, 213, 26, 1.81)
    }
}
