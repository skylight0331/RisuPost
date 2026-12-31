import { type Artwork, type Point, W, H, sin, cos, PI, max, mix, clip } from './paints'
import { View } from './perspective'

function ball(a: Artwork, x: number, y: number, r: number) {
    const { front: g, p } = a
    const deep = mix(0x151b27, p.ink, 0.31)
    g.oval(x - 3, y + r - 1, r * 1.47, r * 0.26, deep)
    g.oval(x, y + r - 1, r * 0.88, r * 0.19, p.ink)
    g.oval(x, y, r + 0.81, r + 0.81, p.dark)
    const pt = (u: number, v: number): Point => [x + u * r, y + v * r]
    const edge = (u: number, v: number): Point => pt(u * 0.948 - v * 0.31, u * 0.31 + v * 0.948)
    const white = mix(0xfff3d1, p.glass, 0.39)
    g.oval(x, y, r, r, white)
    const patch: Point[] = []
    const pentagon = (k: number, rad: number, dx = 0, dy = 0): Point => {
        const t = PI * k * 0.4 - PI * 0.5
        return edge(rad * cos(t) + dx, rad * sin(t) + dy)
    }
    const ink = mix(deep, 0x373f60, 0.26)
    for (let k = 0; k < 5; k++) {
        const q = pentagon(k, 0.357, -0.097, 0.035)
        patch.push(q)
        const rim = pentagon(k, 0.66)
        g.line(...q, ...rim, mix(p.stone, deep, 0.55), 0.79)
        const a = pentagon(k - 0.42, 0.91),
            b = pentagon(k + 0.42, 0.91)
        g.poly([rim, a, pentagon(k - 0.25, 1), pentagon(k + 0.2, 1), b], deep)
        g.line(...b, ...pentagon(k + 0.58, 0.91), p.stone, 0.68)
    }
    g.poly(patch, ink)
    g.path([...patch, patch[0]], p.ink, 0.84)
    for (let dy = -r; dy <= r; dy++) {
        const width = Math.sqrt(r * r - dy * dy)
        for (let dx = -width; dx < width; dx++) {
            const slope = Math.sqrt(max(0, 1 - (dx * dx + dy * dy) / r / r))
            const light = (dx * 0.49 - dy * 0.77) / r + 0.68 * slope
            if (light < 0.61) g.shade(x + dx, y + dy, deep, clip((0.65 - light) * 0.47))
            else if (light > 1) g.shade(x + dx, y + dy, p.sun, (light - 1) * 0.58)
        }
    }
    g.glow(x + r * 0.47, y - r * 0.56, r * 0.49, p.sun, 0.24)
    for (let j = -11; j <= 11; j++) {
        const u = x + j * r * 0.046,
            v = y + r + (j % 3) * 0.67
        g.line(u, v, u + 0.74, v - ((j * j) % 5), mix(p.shade, 0x76a442, 0.51), 0.82)
    }
}

function goal(a: Artwork) {
    const { front: g, p } = a
    // The frame is just left of the camera. Only the near upright, the
    // side net and part of the crossbar survive a tall crop.
    const white = mix(0xfff5df, p.glass, 0.49),
        dull = mix(p.stone, white, 0.43)
    const corner: Point = [186, 43],
        foot: Point = [186, 203]
    const rear: Point = [151, 68],
        backFoot: Point = [129, 171]
    const segment = (from: Point, to: Point, t: number): Point => [
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t
    ]
    const point = (u: number, v: number): Point => {
        // More net depth towards the foot and a slight sag in the centre.
        const upper = segment(corner, rear, u),
            lower = segment(foot, backFoot, u)
        const [x, y] = segment(upper, lower, v)
        return [x - 3.76 * sin(v * PI) * sin(PI * u), y + 5.4 * sin(u * PI) * (0.46 + v * 0.54)]
    }
    for (let j = 0; j < 2; j++) {
        const from = j ? rear : backFoot
        g.line(...from, -20, from[1] + (j ? -14 : 8), p.stone, 2)
    }
    for (let i = 0; i <= 7; i++) {
        const u = i / 7
        let prev = point(u, 0)
        for (let k = 1; k <= 18; k++) {
            const next = point(u, k / 18)
            g.line(...prev, ...next, dull, 0.93 - 0.27 * u)
            if ((i + k) % 2 === 0) g.oval(...next, 0.72, 0.79, white)
            prev = next
        }
    }
    for (let k = 0; k <= 18; k++) {
        let prev = point(0, k / 18)
        for (let i = 1; i <= 7; i++) {
            const n = point(i / 7, k / 18)
            g.line(...prev, ...n, white, 0.78)
            prev = n
        }
    }
    const rearPoint = (u: number, v: number): Point => {
        const [x, y] = point(1, v)
        const spread = 1 + u * 0.225
        return [901 + (x - 901) * spread, 132 + (y - 132) * spread + 3 * sin(PI * u)]
    }
    for (let j = 0; j <= 19; j++) {
        const u = j / 19
        for (let m = 1; m <= 5; m++) g.line(...rearPoint(u, (m - 1) / 5), ...rearPoint(u, m / 5), dull, 0.87)
    }
    for (let j = 0; j <= 18; j++)
        for (let k = 0; k < 12; k++)
            g.line(...rearPoint(k / 12, j / 18), ...rearPoint((k + 1) / 12, j / 18), dull, 0.75)
    g.line(...rear, ...corner, dull, 2.14)
    g.line(...backFoot, ...foot, white, 2.17)
    g.line(...foot, -3, 222, dull, 3.21)
    g.line(-8, 21, ...corner, p.dark, 8)
    g.line(-8, 21, ...corner, dull, 6.3)
    g.line(-8, 20, ...corner, white, 2.24)
    g.rect(182, 44, 8, 161, p.shade)
    g.rect(183, 44, 6, 161, dull)
    g.rect(185, 44, 4, 158, white)
    g.rect(187, 45, 2, 158, 0xfff8d9)
    g.oval(186, 46, 4, 4, dull)
    g.oval(186, 45, 3, 3, white)
    for (let j = 0; j < 4; j++) {
        g.rect(183, 54 + j * 42, 6, 1, p.stone)
        g.oval(183.3, 54.67 + j * 42, 0.66, 0.88, p.dark)
    }
    g.oval(186, 204, 5.32, 1.42, p.stone)
    g.span(182, 205, 8, white)
    g.glow(187, 62, 17, p.sun, p.night ? 0.41 : 0.16, 1.41)
}

export function pitch(a: Artwork) {
    const { p, rng: r, back: g } = a
    const turf = mix(0x488543, 0x194d4f, p.night ? 0.61 : 0.13)
    const shadow = mix(turf, p.ink, 0.62),
        sunlit = mix(turf, p.sun, 0.41)
    const v = new View(60, 132, 156, 214)
    const chalk = mix(0xe9efcf, p.glass, 0.51)
    g.fade(0, 151, W, H - 151, sunlit, shadow)
    for (let y = 152; y < H; y++) {
        const u = v.ground(y),
            z = v.depth(u)
        const band = Math.sin(z * 0.183) < 0
        const c = mix(turf, band ? shadow : sunlit, 0.19)
        const color = mix(c, shadow, clip((y - 191) * 0.011))
        g.span(0, y, W, color)
        for (let i = 0; i < 279; i++) {
            const x = r.int(0, W - 1)
            const rim = mix(color, r.unit() < 0.48 ? shadow : sunlit, r.unit() * 0.57)
            g.span(x, y, r.unit() * (0.48 + u * 0.66), rim)
        }
    }
    // The far touchline runs to the same offscreen vanishing point as
    // the crossbar, and its perpendicular meets the side of the net at 60.
    const ground = (x: number) => 132 + (71 * (901 - x)) / (901 - 186)
    const paint = (u: number, y: number, v: number, end: number) => {
        const thick = (v: number) => (v - 132) * 0.048
        g.poly(
            [
                [u, y],
                [v, end],
                [v, end + thick(end)],
                [u, y + thick(y)]
            ],
            chalk
        )
    }
    const corner = 474,
        flag = ground(corner)
    paint(-2, ground(-2), corner, flag)
    for (const x of [corner, 395]) {
        const y = ground(x)
        paint(x, y, 60 + ((x - 60) * (257 - 132)) / (y - 132), 257)
    }
    g.rect(corner - 1, flag - 30, 1.71, 30, whiteFlag)
    g.poly(
        [
            [corner, flag - 30],
            [corner + 14, flag - 26],
            [corner, flag - 18]
        ],
        0xeb5342
    )
    g.oval(corner, flag - 30, 1.4, 1.43, p.gold)
    const crest = [0x295677, 0xab4740, 0x277e7f, 0x626073]
    for (let i = 0; i < 12; i++) {
        const x = 47 * i - 21
        g.rect(x, 143, 47, 12, p.ink)
        g.rect(x + 1, 144, 45, 10, mix(crest[i % 4], p.ink, 0.21))
        for (let j = 0; j < 5; j++) g.line(x + 5 + j * 6, 151, x + 8 + j * 6, 146, mix(p.glass, p.sun, 0.21), 1.41)
        g.oval(x + 39, 149, 3.22, 3.21, p.glass)
        g.oval(x + 39, 149, 1.68, 1.7, crest[i % 4])
        if (i % 2) g.glow(x + 16, 153, 28, crest[i % 4], 0.23, 0.29)
    }
    g.glow(263, 158, 194, p.sun, 0.19, 0.13)
    for (let j = 0; j < 3204; j++) {
        const u = r.int(0, W),
            y = r.int(176, H + 3),
            s = ((y - 146) / 115) ** 2
        const c = mix(g.at(u, y), r.one([sunlit, shadow, 0x8bba5c]), r.unit() * 0.89)
        g.line(u, y, u - s * r.int(-2, 2), y - s * r.int(1, 5), c, 0.49 + s * 0.61)
    }
    for (let j = 0; j < 4; j++) g.line(186, 203, 35 - j * 2, 246 + j, mix(turf, p.ink, 0.65), 1.3)
    goal(a)
    ball(a, 238, 213, 16)
}
const whiteFlag = 0xf3f2c4
