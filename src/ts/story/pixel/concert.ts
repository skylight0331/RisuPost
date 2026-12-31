import { type } from './architecture'
import { View } from './perspective'
import { roomShell, interior } from './room'
import { stemware } from './props'
import { Artwork, mix, PI, sin, cos, abs, type Point } from './paints'
import { arch } from './masonry'
import { turned, arc } from './lathe'
import { timber, metal } from './surface'
import { chandelier, taper } from './supper'

const brass = 0xd89841,
    high = 0xffdc8a,
    deep = 0x72362c,
    velvet = 0x8f142e,
    ink = 0x120f1d
/** Pitched lid, supporting prop, foreshortened key bed, brass casters. */
export function grand(a: Artwork, x: number, y: number, s: number) {
    const { front: g } = a
    const pts = (points: Point[]) => points.map(([u, v]): Point => [x + u * s, y + v * s])
    const line = (u: number, v: number, b: number, h: number, c: number, w = 1) =>
        g.line(x + s * u, y + s * v, x + s * b, y + s * h, c, w * s)
    const rect = (u: number, v: number, w: number, h: number, c: number) =>
        g.rect(x + s * u, y + s * v, w * s, h * s, c)
    const oval = (u: number, v: number, w: number, h: number, c: number) =>
        g.oval(x + s * u, y + s * v, w * s, h * s, c)
    oval(1, -1, 49, 4.6, 0x4a2828)
    oval(-7, -1, 37, 3, 0x30192a)
    for (const [u, v] of [
        [-25, -5],
        [36, -4],
        [-16, 1]
    ]) {
        g.poly(
            pts([
                [u - 3, v - 24],
                [u + 3, v - 24],
                [u + 1.6, v - 4],
                [u - 1.5, v - 4]
            ]),
            ink
        )
        rect(u - 1, v - 20, 0.62, 14, 0x79748a)
        rect(u - 2, v - 5, 4, 2, brass)
        oval(u, v - 1.7, 1.55, 1.57, ink)
        oval(u - 0.36, v - 1.9, 1.11, 1.07, brass)
        rect(u - 3, v - 21, 6, 1, deep)
    }
    for (let i = 0; i < 3; i++) {
        line(5, -24, -7 + i * 1.7, -5, ink, 1.5)
        line(-7 + i * 1.7, -5, -10 + i * 1.6, -4, brass, 1.02)
    }
    // The satin underside and rim have different reflection directions.
    g.poly(
        pts([
            [-21, -59],
            [-18, -62],
            [17, -54],
            [31, -48],
            [39, -39],
            [42, -34],
            [38, -32],
            [-20, -56]
        ]),
        ink
    )
    g.poly(
        pts([
            [-16, -58],
            [15, -52],
            [29, -46],
            [38, -35],
            [4, -47]
        ]),
        0x342236
    )
    line(-17, -62, 20, -53, 0xe59560, 0.92)
    line(19, -53, 32, -47, 0xe59560, 0.82)
    line(-16, -58, 24, -40, 0x927252, 0.7)
    line(-10, -33, -5, -50, ink, 1.92)
    line(-10, -33, -5, -50, brass, 0.59)
    g.poly(
        pts([
            [-24, -31],
            [-14, -36],
            [29, -37],
            [43, -34],
            [46, -31],
            [43, -26],
            [21, -26],
            [9, -25],
            [-19, -24]
        ]),
        0x433042
    )
    g.poly(
        pts([
            [-18, -31],
            [-11, -35],
            [30, -35],
            [42, -33],
            [17, -29]
        ]),
        brass
    )
    for (let i = 0; i < 6; i++) line(-9, -35 + 0.66 * i, 29 - i * 1.4, -34 + 0.45 * i, 0xfbd798, 0.34)
    g.poly(
        pts([
            [-22, -32],
            [-3, -30],
            [15, -30],
            [35, -33],
            [45, -33],
            [44, -23],
            [14, -20],
            [-20, -21]
        ]),
        ink
    )
    line(-18, -22, 14, -21, 0x716277, 0.7)
    line(18, -30, 40, -33, 0xae9789, 0.69)
    for (let i = 0; i < 6; i++) line(24 + 2 * i, -30, 24 + 2 * i, -23, mix(0x4d3c50, ink, i * 0.14), 0.83)
    line(2, -25, 8, -25, brass, 1)
    // A fold in the open score and individual sets of black keys.
    rect(-25, -45, 13, 14, ink)
    for (let j = 0; j < 2; j++) {
        const u = -26 + 6 * j
        g.poly(
            pts([
                [u, -45 + j],
                [u + 5.8, -44 - j],
                [u + 5.8, -34 - j],
                [u, -35 + j]
            ]),
            0xffeacf
        )
        for (let k = 0; k < 5; k++) line(u + 1, -42 + k * 1.48, u + 4.55, -42 + k * 1.48, deep, 0.32)
    }
    g.poly(
        pts([
            [-23, -34],
            [-16, -30],
            [-16, -21],
            [-34, -23],
            [-34, -28]
        ]),
        ink
    )
    g.poly(
        pts([
            [-35, -29],
            [-25, -32],
            [-18, -29],
            [-25, -25]
        ]),
        0xf3e7ce
    )
    for (let k = 0; k < 16; k++) {
        const d = k / 15
        line(-34 + 9 * d, -29.1 + 3.2 * d, -26 + 8 * d, -32 + 3 * d, 0x584854, 0.23)
        if (![2, 6].includes(k % 7)) line(-31 + 10 * d, -30 + 3 * d, -26 + 8 * d, -32 + 3 * d, ink, 0.63)
    }
    line(-36, -28, -25, -25, 0x9c724c, 0.77)
    for (let d = 0; d < 2; d++) {
        rect(-52 + d * 11, -13, 2, 14, ink)
        rect(-52 + d * 11, -3, 2, 2, brass)
    }
    oval(-46, 1, 12, 1.62, 0x402124)
    rect(-54, -16, 17, 4, ink)
    rect(-54, -17, 16, 2, 0x5b2d38)
    line(-53, -17, -40, -17, 0xb8826e, 0.62)
    g.glow(x + 5 * s, y - 9 * s, 44 * s, 0x866db0, 0.16, 0.67)
}

function rosette(a: Artwork, x: number, y: number, s: number) {
    const { front: g, p } = a
    g.oval(x, y, 7 * s, 7 * s, deep)
    for (let j = 0; j < 8; j++) {
        const t = (PI * j) / 4
        g.oval(x + cos(t) * 4 * s, y + sin(t) * 4 * s, 2.26 * s, 2.2 * s, j % 2 ? brass : high)
        g.line(x, y, x + cos(t) * 4 * s, y + sin(t) * 4 * s, deep, 0.82 * s)
    }
    g.oval(x, y, 2.97 * s, 3.11 * s, brass)
    g.oval(x - 0.56 * s, y - s, 1.74 * s, 1.52 * s, p.sun)
}
function balcony(a: Artwork, wall: number, d: number, k: number, row: number) {
    const { front: g, p, view: t } = a
    const y = 42 + row * 53
    const far = t.scale(39 * k),
        near = t.scale(39 * (k + 1))
    const u0 = t.u(wall, far),
        u1 = t.u(wall, near)
    const w = abs(u0 - u1)
    if (Math.min(u0, u1) > 515 || Math.max(u0, u1) < -3) return
    for (let i = 0; i <= w; i++) {
        const f = i / w,
            q = far + (near - far) * f,
            bow = sin(f * PI)
        const x = u0 + d * i,
            v = t.v(y, q) + 4 * bow
        const c = mix(velvet, ink, 0.57 + 0.21 * sin(f * 35) + 0.16 * bow)
        g.rect(x, v - q * 46, 1, 46 * q, c)
        g.rect(x, v - 42 * q, 1, q * (7 - bow * 5), velvet)
        g.rect(x, v - q * (35 + bow * 5), 1, 1.56, high)
        g.rect(x, v - 6 * q, 1, q * 16, deep)
        g.rect(x, v - 5 * q, 1, q * 11, mix(brass, deep, 0.13 + 0.19 * sin(16 * f) - 0.18 * bow))
        g.rect(x, v - 7 * q, 1, 2 * q, high)
        g.rect(x, v - 10 * q, 1, 3 * q, velvet)
        g.rect(x, v + 6 * q, 1, 1.67 * q, high)
        g.rect(x, v + 9 * q, 1, 2 * q, deep)
        g.dot(x, v + 7 * q, p.sun)
    }
    const mid = (near + far) * 0.5,
        mx = (u0 + u1) * 0.5
    const y0 = t.v(y, mid)
    rosette(a, mx, y0 + 4, mid * 0.83)
    const xx = u0 - 1.76 * far
    turned(
        g,
        xx,
        t.v(y - 43, far),
        [
            [0, 3 * far],
            [4 * far, 2 * far, 0.21],
            [31 * far, 2.6 * far],
            [36 * far, 4 * far, 0.5]
        ],
        brass,
        deep,
        high,
        0.09
    )
    g.oval(xx, y0 - 17 * mid, 2.47 * mid, 4.43 * mid, high)
    g.glow(xx, y0 - 17 * mid, 18 * mid, p.gold, 0.55)
    for (const f of [-1, 1]) {
        const u = mx + f * w * 0.32
        arc(g, u, y0 + 1, w * 0.166, 3.61 * mid, deep, 0, PI, 0.9 * mid)
        g.oval(u, y0 + 1, 1.81 * mid, 2.4 * mid, high)
    }
}

export function operaSet(a: Artwork, cx: number) {
    const { front: g, p } = a
    for (let k = 0; k < 8; k++) {
        const r = 111 - k * 2.82
        arc(g, cx, 39, r, r * 0.51, mix(velvet, ink, k % 3 === 0 ? 0.52 : 0.18), 0.11, PI - 0.11, 4)
    }
    arc(g, cx, 39, 111, 58, brass, 0.13, PI - 0.13, 2)
    for (let i = 1; i < 68; i++) {
        const t = (i * PI) / 68
        g.line(cx + cos(t) * 111, 40 + sin(t) * 58, cx + cos(t) * 111, 43 + sin(t) * 58, i % 2 ? high : brass, 0.56)
    }
    for (const x of [cx - 97, cx + 97]) {
        for (let j = 0; j < 27; j++) {
            g.fade(
                x - 14 + j,
                50,
                1,
                89,
                mix(velvet, ink, 0.31 - 0.26 * sin(j * 0.62)),
                mix(velvet, ink, 0.52 - 0.35 * sin(j * 0.62))
            )
        }
        g.rect(x - 15, 95, 30, 4, brass)
        g.span(x - 14, 96, 28, high)
    }
    g.glow(cx, 120, 96, 0xf6bd62, 0.39, 0.41)
    g.oval(cx, 139, 78, 6, 0xf8b95b)
    g.oval(cx - 1, 139, 63, 4, 0xffdb8d)
    grand(a, cx + 3, 141, 1.19)
    for (const d of [-1, 1]) {
        const start = cx + d * 131
        for (let j = 0; j < 3; j++) for (let i = 0; i < 4; i++) balcony(a, start, d, i, j)
        const u = start - d * 5
        timber(a, g, u - 7, 0, 14, 166, 0x80402a)
        g.rect(u, 0, 3, 166, p.gold)
        for (let j = 0; j < 4; j++) rosette(a, u, 28 + j * 39, 1.19)
    }
    arch(g, cx, 165, 112, 157, 10, deep, high, p.ink)
    arch(g, cx, 165, 108, 153, 7, brass, high, deep)
    for (let i = -12; i <= 12; i++) {
        const t = (i * PI) / 24
        rosette(a, cx + sin(t) * 118, 120 - cos(t) * 118, 0.67)
    }
    chandelier(a, cx, 6, 1.37)
    g.glow(cx, 17, 85, 0xffab41, 0.34, 0.96)
    for (const u of [cx - 95, cx + 83]) g.glow(u, 77, 43, 0xff7757, 0.36, 1.21)
}

function bass(a: Artwork, x: number, y: number, s: number) {
    const { front: g } = a
    const wood = 0xa44428,
        rim = 0xffb152
    const at = (u: number, v: number): Point => [x + (u + v * 0.079) * s, y - v * s]
    g.oval(x, y, 19 * s, 3.26 * s, ink)
    g.line(...at(0, 0), ...at(0, 14), ink, 2.38 * s)
    g.line(...at(0.31, -0.41), ...at(0.31, 14), high, 0.61 * s)
    const contours = [0, 10, 13, 16, 17, 14, 12, 14, 14, 12, 8, 4, 3]
    for (let j = 0; j < 60; j++) {
        const t = j / 5,
            i = Math.floor(t),
            f = t - i
        const w = contours[i] + (contours[i + 1] - contours[i]) * sin((f * PI) / 2)
        const [u, v] = at(0, j + 10)
        g.rect(u - (w + 3) * s, v, (w * 2 + 3) * s, s + 0.14, mix(0x2e1123, 0x642431, (1 + cos(j * 0.36)) * 0.5))
        for (let k = -Math.round(w); k <= w; k++) {
            const q = k / (w + 1),
                reflection = 0.5 + 0.41 * cos(q * 4 + 0.8)
            const c = mix(0x4e1721, wood, reflection + 0.07 * cos(k * 1.41))
            g.rect(
                u + k * s,
                v,
                s + 0.13,
                s + 0.14,
                mix(c, rim, 0.12 * reflection + 0.48 * Math.exp(-((q + 0.53) ** 2) * 38))
            )
        }
        for (const d of [-1, 1]) g.rect(u + (w + 0.25) * s * d, v, s * 0.79, s + 0.16, d === 1 ? brass : rim)
    }
    g.line(...at(0, 58), ...at(0, 111), ink, 5 * s)
    g.line(...at(-1, 58), ...at(-1, 109), wood, 2.4 * s)
    g.path([at(-1, 67), at(-2, 100), at(-4, 107), at(2, 114), at(4, 109), at(1, 105), at(2, 98)], wood, 2.51 * s)
    g.oval(...at(0, 113), 4.48 * s, 4.91 * s, wood)
    arc(g, ...at(0, 113), 3.14 * s, 3.5 * s, brass, 0, 5.71, s)
    for (const d of [-1, 1]) {
        for (let i = 0; i < 2; i++) {
            const v = 99 + i * 6 + d * 1.67
            g.line(...at(d, v), ...at(d * 6, v), brass, 1.49 * s)
            g.oval(...at(d * 5.68, v), s * 1.42, s * 1.91, high)
        }
        const u = 8 * d
        g.path(
            [at(u - 2 * d, 47), at(u, 48), at(u + d, 46), at(u - 1 * d, 38), at(u, 35), at(u + 2 * d, 37)],
            ink,
            1.6 * s
        )
        g.oval(...at(u - 1.8 * d, 47), s * 1.4, s * 1.3, ink)
        g.oval(...at(u + 2 * d, 37), s * 1.3, s * 1.24, ink)
    }
    g.poly([at(-2, 95), at(2, 95), at(3.8, 48), at(-3.9, 48)], ink)
    g.poly([at(-2, 10), at(-4, 30), at(4, 30), at(2, 10)], ink)
    g.line(...at(-5, 37), ...at(5, 37), high, 2.81 * s)
    for (let j = 0; j < 4; j++) {
        const u = j - 1.5
        g.path([at(u * 0.91, 98), at(u * 1.6, 39), at(u * 1.42, 26)], j === 0 ? high : 0xc69674, 0.41 * s)
        g.oval(...at(u * 1.33, 25), 0.52 * s, 0.93 * s, brass)
    }
}

function kit(a: Artwork, x: number, y: number, s: number) {
    const { front: g, p } = a
    const silver = 0xb3b4c9,
        rose = 0x9d322e
    const pt = (u: number, v: number): Point => [x + u * s, y + v * s]
    g.oval(x, y, 69 * s, 9 * s, ink)
    for (const [u, h, w] of [
        [-46, 56, 17],
        [-28, 79, 21],
        [40, 68, 25],
        [60, 43, 12]
    ]) {
        g.line(...pt(u, -h - 2), ...pt(u, -6), ink, 3.01 * s)
        g.line(...pt(u + 0.45, -h - 4), ...pt(u + 0.45, -6), silver, 1.02 * s)
        for (const d of [-1, 1]) {
            g.line(...pt(u, -15), ...pt(u + d * 11, -4), silver, 1.42 * s)
            g.oval(...pt(u + d * 11, -4), 2.1 * s, s, ink)
        }
        g.oval(...pt(u, -h), w * s, 3.48 * s, brass)
        g.oval(...pt(u, -h + 0.51), w * 0.85 * s, s * 1.79, deep)
        g.oval(...pt(u, -h - 2), 5 * s, 3.15 * s, brass)
        arc(g, ...pt(u, -h), w * s, 3 * s, high, 3.21, 5.41, s)
        g.oval(...pt(u, -h - 5), 2.1 * s, s * 1.69, ink)
    }
    for (const [u, h, w, d] of [
        [-29, 38, 16, 11],
        [32, 34, 18, 24],
        [-12, 57, 12, 15],
        [13, 56, 13, 16]
    ]) {
        const [cx, cy] = pt(u, -h)
        turned(
            g,
            cx,
            cy,
            [
                [0, w * s],
                [2 * s, w * s, 0.59],
                [(d - 2) * s, w * s],
                [d * s, w * s, 0.73]
            ],
            rose,
            ink,
            silver,
            0.18,
            0.64
        )
        g.oval(cx, cy, w * s, 3 * s, silver)
        g.oval(cx, cy, (w - 1) * s, s * 2.15, p.stone)
        for (let j = -2; j <= 2; j++) {
            const dx = cx + j * w * 0.41 * s,
                dy = cy + (4 - abs(j) * 0.67) * s
            g.line(dx, dy, dx, dy + (d - 3) * s, silver, 0.87 * s)
            g.oval(dx, dy, s * 1.29, s * 1.27, 0xfff5ca)
        }
    }
    for (const [u, h] of [
        [-29, 27],
        [32, 14],
        [-12, 43],
        [13, 41]
    ]) {
        g.line(...pt(u, -h - 1), ...pt(u, -4), ink, 3 * s)
        g.line(...pt(u, -h - 1), ...pt(u, -4), silver, 0.81 * s)
        for (const d of [-1, 1]) g.line(...pt(u, -10), ...pt(u + 7 * d, -4), silver, s)
    }
    g.oval(x, y - 21 * s, 24 * s, 24 * s, ink)
    g.oval(x, y - 21 * s, 21 * s, 21 * s, 0xbcc2cb)
    g.ring(x, y - 21 * s, 19 * s, 0x80777d, 1.37 * s)
    for (let j = 0; j < 10; j++) {
        const t = (j * PI) / 5
        g.oval(...pt(cos(t) * 22, -21 + sin(t) * 22), 1.75 * s, 1.75 * s, silver)
    }
    g.oval(...pt(8, -13), 5.5 * s, 5.5 * s, ink)
    type(g, 'BLUE', x - 11 * s, y - 29 * s, ink, s)
    g.glow(x, y - 20 * s, s * 30, 0xffb963, 0.19)
}

function mic(a: Artwork, x: number, y: number, s: number) {
    const { front: g, p } = a
    const chrome = 0xc9c1bd
    g.line(x, y - 65 * s, x, y, ink, 3.6 * s)
    g.line(x + s, y - 64 * s, x + s, y, chrome, 0.82 * s)
    g.oval(x, y, 13 * s, 2.4 * s, ink)
    g.oval(x, y - s, 8 * s, s, chrome)
    g.rect(x - 2 * s, y - 43 * s, 5 * s, 5 * s, p.dark)
    g.span(x - 2 * s, y - 42 * s, 5 * s, chrome)
    const v = y - 75 * s
    g.oval(x, v, 6 * s, 10.3 * s, chrome)
    g.rect(x - 6 * s, v - 3 * s, 12 * s, 8 * s, chrome)
    for (let j = -2; j <= 2; j++) {
        g.rect(x - 4.81 * s, v + 2.65 * s * j, s * 9.62, s * 1.44, ink)
        g.rect(x - 0.87 * s, v + 2.65 * s * j, 1.4 * s, s * 1.48, p.sun)
    }
    arc(g, x, v + 3 * s, 8.5 * s, 9 * s, chrome, -0.32, 3.36, 2 * s)
    g.path(
        [
            [x - 5 * s, v + 9 * s],
            [x - 7 * s, v + 15 * s],
            [x - 2 * s, v + 26 * s],
            [x - 3 * s, y - 5 * s],
            [x - 11 * s, y + 2 * s],
            [x - 39 * s, y + 4 * s],
            [x - 53 * s, y + 2 * s]
        ],
        ink,
        s
    )
}

export function jazz(a: Artwork) {
    const { p, front: g, rng: r } = a,
        m = interior(a)
    const v = new View(253, 90, 177)
    roomShell(a, { view: v, side: 45, brick: true, wall: 0x442139, height: 177, roof: 18, floor: 'carpet' })
    for (let i = 0; i < 23; i++) timber(a, g, 58 + 17.4 * i, 28, 17.5, 127, m.dark)
    for (let i = 0; i < 407; i++) {
        const c = mix(velvet, ink, 0.14 + 0.68 * (0.54 + 0.35 * sin(i * 0.32) + 0.21 * sin(i * 0.64)))
        g.fade(53 + i, 22, 1, 137, mix(ink, c, 0.44), c)
    }
    for (const y of [7, 21]) metal(a, g, 0, y, 512, 6, p.dark, 11)
    for (const x of [71, 135, 200, 260, 324, 395, 443]) {
        const c = x > 300 ? 0xa266df : x === 260 ? 0xfe7954 : 0xe9904a
        g.rect(x - 11, 7, 22, 19, ink)
        g.rect(x - 7, 11, 14, 8, p.shade)
        g.oval(x, 25, 9, 4, c)
        g.oval(x, 25, 6, 2.8, p.sun)
        g.glow(x, 52, 37, c, 0.38, 2.27)
        g.animate('light', x, 27, 11, c)
    }
    timber(a, g, 24, 176, 472, 29, 0x472133)
    for (let j = 0; j < 5; j++)
        timber(a, g, 61 - j * 9, 151 + j * 5, 390 + j * 19, 5, mix(0x9b4d30, m.dark, r.unit() * 0.62))
    for (let i = 0; i < 10; i++) {
        const u = 45 + i * 46
        g.oval(u, 187, 2, 2, high)
        g.glow(u, 185, 19, 0xff7439, 0.54)
    }
    type(g, 'AFTER BLUE', 195, 36, 0xffdf9a, 2)
    g.glow(251, 43, 83, 0xf23924, 0.45, 0.32)
    for (const u of [141, 242, 354]) {
        const v = u + 11
        for (let h = 0; h < 101; h++) {
            const radius = 9 + h * 0.32
            for (let i = -radius; i < radius; i++)
                g.shade(v + i, 56 + h, u > 300 ? 0x936ee3 : 0xff9c4e, 0.12 * (1 - abs(i) / radius))
        }
    }
    g.oval(110, 154, 108, 9, p.ink)
    g.glow(110, 141, 152, 0x7089f3, 0.27, 0.33)
    grand(a, 114, 154, 1.59)
    kit(a, 368, 157, 1.19)
    bass(a, 236, 166, 0.94)
    mic(a, 277, 171, 1.06)
    for (const x of [45, 465]) {
        metal(a, g, x - 18, 118, 36, 51, 0x2e2231)
        g.oval(x, 150, 13, 13, ink)
        g.ring(x, 150, 11, p.stone)
        g.oval(x, 150, 4, 4, p.shade)
        g.oval(x, 129, 6, 6, p.ink)
        g.ring(x, 129, 4, p.stone)
    }
    g.glow(243, 119, 89, 0xff9f4b, 0.26, 1.21)
    g.glow(351, 105, 109, 0x715ced, 0.31)
    g.glow(127, 83, 79, 0xa04d9c, 0.34)
    for (const [x, y] of [
        [30, 218],
        [474, 216],
        [197, 234],
        [345, 251]
    ]) {
        g.oval(x, y + 6, 74, 19, ink)
        g.oval(x, y, 74, 17, 0x704235)
        g.oval(x, y - 1, 72, 16, 0x482435)
        arc(g, x, y, 73, 16, brass, 1.25, 2.71)
        taper(a, x + 9, y - 4, 1.62)
        stemware(a, x - 25, y, 1.44, true)
        stemware(a, x + 37, y + 2, 1.25, false)
    }
    for (const x of [29, 197, 345, 474]) {
        g.glow(x, x === 197 ? 236 : 224, 66, 0xff9845, 0.16, 0.35)
    }
    g.animate('motes', 253, 20, 363, 0xefbb64, 139)
}
