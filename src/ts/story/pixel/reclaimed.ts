import { type Artwork, type Layer, type Point, W, PI, sin, cos, mix, abs } from './paints'
import { blades, broadleaf, hedge, lawn, leaves, tuft } from './grove'
import { block } from './towers'
import { hills } from './horizon'

function vines(a: Artwork, g: Layer, x: number, y: number, w: number, len: number) {
    const { rng: r } = a
    const c = leaves(a, r.unit() > 0.56 ? 0x78a834 : 0x428855)
    for (let j = 0; j < w; j += 1.9) {
        const h = len * (0.43 + 0.52 * sin((j * PI) / w)) * (0.26 + 0.85 * r.unit())
        const left = x + j - w * 0.5
        tuft(g, r, left, y, r.int(1, 4), c)
        for (let i = 0; i < h; i += 1.4) {
            const u = left + 1.41 * sin(i * 0.21 + j * 0.06) + 0.53 * sin(i * 1.61)
            const t = 1 - i / h
            g.rect(u, y + i, 0.92, 1.53, c[1])
            if (r.unit() < t + 0.13) {
                const e = r.int(1, 3),
                    d = i % 3 > 1 ? -1 : 1
                g.poly(
                    [
                        [u, y + i],
                        [u + d * (1 + t), y + i + 0.53],
                        [u + d * (1.4 + t), y + i + 2.5],
                        [u, y + i + 1.5]
                    ],
                    c[e]
                )
                if (e === 3) g.rect(u, y + i, 1.69, 0.61, c[4])
            }
        }
    }
}

function brokenTower(a: Artwork, g: Layer, x: number, y: number, floors: number, lean: number, s: number) {
    const { rng, p } = a
    const dark = mix(p.ink, p.fog, 0.12)
    const wall = mix(p.shade, 0xad9b7d, 0.16 + p.light * 0.43)
    const rim = mix(wall, p.glass, 0.67)
    const flank = x < 220 ? -1 : 1
    const pt = (u: number, t: number): Point => [x + s * (u + lean * t), y + s * (-t + lean * u)]
    function slab(u: number, t: number, w: number, h: number, c: number) {
        g.poly([pt(u, t), pt(u + w, t), pt(u + w, t + h), pt(u, t + h)], c)
    }
    const gaps = Array.from(
        { length: 8 },
        (_, i) => floors - rng.int(0, 3) - ((flank === -1 && i > 4) || (flank === 1 && i < 3) ? 2 : 0)
    )
    for (let j = 0; j < floors; j++) {
        const h = j * 13
        const shade = mix(wall, dark, 0.11 + 0.24 * rng.unit())
        if (j < gaps[flank < 0 ? 0 : 7]) {
            const u = flank < 0 ? -48 : 29
            slab(u, h, 19, 13, dark)
            slab(u, h, 19, 1.3, shade)
            for (let i = 0; i < 3; i++) {
                slab(u + 1 + i * 6, h + 2, 3.8, 8, p.ink)
                slab(u + 1 + i * 6, h + 7, 3.7, 2, rng.unit() > 0.5 ? p.stone : p.shade)
            }
        }
        for (let i = 0; i < 8; i++) {
            if (gaps[i] < j) continue
            const u = -30 + 7.5 * i
            const open = j === gaps[i]
            if (!open || rng.unit() < 0.5) slab(u, h, 7.7, open ? rng.int(2, 8) : 13, dark)
            slab(u, h, 7.68, 2.7, shade)
            slab(u, h + 1.81, 7.63, 0.87, rim)
            if (!open) {
                const glass = mix(p.dark, p.air, 0.15 + 0.27 * rng.unit())
                if (rng.unit() > 0.53) slab(u + 0.72, h + 3.62, 5.82, 7.45, glass)
                else
                    g.poly(
                        [pt(u + 1, h + 3), pt(u + 4, h + 3), pt(u + 3, h + 5), pt(u + 6, h + 6), pt(u + 2, h + 10)],
                        p.shade
                    )
                if (rng.unit() > 0.53) slab(u + 3.75, h + 2.1, 0.54, 9, p.ink)
                if (rng.unit() > 0.64) slab(u, h + 11, 7.5, 0.65, p.glass)
            }
            const high = open ? rng.int(3, 9) : 13
            slab(u, h, 1.48, high, wall)
            slab(u, h + 1, 0.48, high - 1, rim)
            if (open) {
                for (const b of [0, 0.89])
                    g.path([pt(u + b, h + high), pt(u + b, h + high + 5), pt(u + b + 1.3, h + high + 9)], p.dark, 0.58)
                for (let k = 0; k < 3; k++) slab(u + rng.int(0, 5), h + 1.4, 2.71, rng.int(1, 4), wall)
            }
        }
    }
    for (let i = 0; i < 8; i++) {
        const u = -29 + 7.5 * i,
            h = 13 * gaps[i]
        if (i % 3 === 1) broadleaf(a, g, ...pt(u, h + 1), s * rng.int(10, 22), leaves(a, 0x6e9337))
        if (rng.unit() < 0.72) vines(a, g, ...pt(u + 4, h + 1), 9 * s, rng.int(11, 44) * s)
        if (rng.unit() < 0.47) vines(a, g, ...pt(u, h - 39), 9 * s, rng.int(8, 53) * s)
    }
    for (let i = 0; i < 4; i++) {
        const u = rng.int(-32, 21),
            t = rng.int(9, 13 * (floors - 6))
        g.path([pt(u, t), pt(u + 8, t + 5), pt(u + 6, t + 7), pt(u + 15, t + 12), pt(u + 17, t + 24)], p.ink, s * 1.21)
    }
}

function collapse(a: Artwork, g: Layer, x: number, side: number, down: number) {
    const { p, rng: r } = a
    const base = 113 + down
    const edge = mix(p.lit, p.stone, 0.53)
    const pt = (u: number, t: number): Point => [x + u * side, base + t - (u * down) / 91]
    const post = pt(39, 0)[0]
    g.poly(
        [
            [post - 6, base],
            [post + 9, base - 10],
            [post + 12, 174],
            [post - 8, 174]
        ],
        p.shade
    )
    g.rect(post - 4, base + 6, 4, 61, p.stone)
    g.rect(post + 3, base + 12, 2, 46, p.ink)
    g.poly([pt(1, 0), pt(285, 0), pt(285, 14), pt(19, 14), pt(11, 11), pt(15, 7), pt(7, 7), pt(9, 4)], p.ink)
    for (let i = 0; i < 3; i++)
        g.line(...pt(9 + i * 4, i * 5), ...pt(261, i * 5), i === 0 ? edge : p.stone, i === 0 ? 2.8 : 1.55)
    for (let i = 14; i < 261; i += 8) g.line(...pt(i, 0), ...pt(i, -6), p.dark, 1.2)
    g.line(...pt(4, -5), ...pt(261, -5), p.ink, 1.5)
    g.line(...pt(7, -3), ...pt(260, -3), p.stone, 0.81)
    for (let i = 0; i < 8; i++) {
        const dx = r.int(-16, -4),
            v = r.int(0, 9)
        g.path([pt(12, v), pt(dx + 9, v + 3), pt(dx, v + r.int(3, 12))], p.dark, 0.69)
    }
    for (let j = 0; j < 13; j++) {
        const u = 12 + j * 18
        const [xx, y] = pt(u, 0)
        if (j % 4 === 1) broadleaf(a, g, xx, y, r.int(16, 34), leaves(a, 0x71a248))
        vines(a, g, xx, y, r.int(11, 26), r.int(12, 44))
    }
}

export function reclaimed(a: Artwork) {
    const { rng: r, back: g, front: f, p } = a
    hills(a, 0.56)
    for (let x = -12; x < W;) {
        const w = r.int(9, 20)
        block(a, g, x, 160, w, r.int(22, 68), false)
        x += w - 2
    }
    g.glow(232, 113, 186, p.fog, 0.49)
    for (const [x, h, k] of [
        [72, 13, 0.11],
        [131, 15, 0.16],
        [305, 10, -0.05],
        [422, 14, -0.3],
        [488, 17, 0.021]
    ])
        brokenTower(a, g, x, 171, h, k, 0.71)
    brokenTower(a, g, 189, 172, 13, 0.162, 0.9)
    brokenTower(a, g, 349, 176, 14, -0.14, 0.98)
    g.glow(240, 135, 145, p.glass, p.light * 0.41)
    hedge(a, g, 172, 0, W, 19, 0x508d34)
    collapse(a, g, 229, -1, 3)
    collapse(a, g, 272, 1, 23)
    const field = leaves(a, 0x87ae3e)
    lawn(a, g, 166, 0xe6dfb8, 90, field)
    // Cracked asphalt tapers into the overpass. Each surviving patch is
    // surrounded by finer weeds and fragments from the broken railing.
    for (let i = 0; i < 500; i++) {
        const s = i / 500,
            y = 167 + 91 * s
        const x = 245 + cos(4 * s) * 14 + (r.unit() - 0.5) * (19 + 140 * s)
        const w = (0.2 + s) * r.int(6, 27),
            h = (0.28 + s) * r.int(1, 7)
        const dark = mix(p.dark, p.stone, r.unit() * 0.63)
        const col = mix(dark, field[2], r.unit() * 0.32)
        g.poly(
            [
                [x - w, y],
                [x - 0.45 * w, y - h],
                [x + 0.63 * w, y - 0.64 * h],
                [x + w, y],
                [x, y + 0.48 * h]
            ],
            col
        )
        g.line(x - w, y, x - 0.45 * w, y - h, mix(col, p.glass, 0.31), 0.61)
        if (i % 3 === 0) blades(g, r, x + w, y, h * 1.62, field, 0.66)
    }
    for (const [u, v] of [
        [199, 184],
        [173, 202],
        [137, 217],
        [97, 242],
        [52, 261]
    ]) {
        f.line(u, v, u + (v - 188) * 0.08, v - 14 - (v - 174) * 0.12, p.ink, (v - 174) * 0.07 + 1.5)
    }
    for (const n of [0, 6]) {
        const pts: Point[] = [
            [209, 166 + n],
            [194, 171 + n],
            [174, 182 + n],
            [140, 187 + n],
            [95, 224 + n],
            [43, 229 + n],
            [27, 226 + n]
        ]
        f.path(pts, p.dark, 4.3)
        f.path(pts, mix(p.stone, 0xae7443, 0.58), 2.68)
        f.path(pts, p.glass, 0.66)
    }
    for (const u of [20, 108, 383, 461, 510]) broadleaf(a, f, u, 197, r.int(69, 145), leaves(a, 0x609d47))
    for (const side of [-1, 1]) {
        const u = side === -1 ? 169 : 337
        f.poly(
            [
                [u, 178],
                [u + side * 256, 144],
                [u + side * 256, 256],
                [u + side * 66, 256]
            ],
            field[1]
        )
        for (let j = 0; j < 164; j++) {
            const d = r.int(-12, 214)
            const x = u + side * d,
                y = r.int(177, 262) - abs(d) * 0.137
            tuft(f, r, x, y, r.int(4, 14), field)
            blades(f, r, x, y + 1, r.int(5, 17), field, 0.24)
        }
    }
    const rusty = mix(p.stone, 0xb3542f, 0.57)
    f.line(288, 221, 297, 164, p.ink, 3.28)
    f.line(288, 221, 297, 164, rusty, 0.97)
    f.poly(
        [
            [281, 150],
            [314, 155],
            [311, 176],
            [277, 170]
        ],
        p.ink
    )
    f.poly(
        [
            [282, 151],
            [313, 156],
            [310, 175],
            [278, 169]
        ],
        mix(rusty, p.ink, 0.46)
    )
    f.path(
        [
            [282, 152],
            [312, 157],
            [309, 174],
            [279, 168],
            [282, 152]
        ],
        p.glass,
        0.95
    )
    const face = (u: number, v: number): Point => [281 + u - v * 0.19, 150 + v + u * 0.156]
    for (const [u, v, j, k] of [
        [5, 11, 23, 11],
        [18, 6, 24, 11],
        [18, 16, 24, 11]
    ]) {
        f.line(...face(u, v), ...face(j, k), p.glass, 2.1)
    }
    for (let j = 0; j < 53; j++) {
        const u = r.int(4, 29),
            v = r.int(2, 18)
        f.rect(...face(u, v), r.unit() * 1.36, r.unit() * 1.03, mix(p.dark, rusty, r.unit() * 0.77))
    }
    vines(a, f, 308, 155, 14, 33)
    for (let i = 0; i < 470; i++) {
        const x = r.int(0, W),
            y = r.int(176, 264)
        if (abs(x - 239) < (y - 171) * 0.64 && r.unit() < 0.87) continue
        blades(f, r, x, y, r.int(4, 8) + (y - 174) * 0.092, field, 0.87)
        if (i % 9 === 0) {
            const y0 = y - r.int(6, 13)
            f.line(x, y, x + 1, y0, field[3], 0.78)
            const col = r.one([p.gold, p.glass, p.sun])
            for (let j = 0; j < 5; j++) f.oval(x + 1 + cos(j * 1.26) * 0.94, y0 + sin(j * 1.26) * 0.94, 0.87, 0.71, col)
            f.oval(x + 1, y0, 0.63, 0.51, rusty)
        }
    }
    f.glow(245, 161, 64, p.sun, p.light * 0.24, 0.73)
    f.animate('leaf', 216, 0, 16, field[3], 309)
}
