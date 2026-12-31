import { type Artwork, type Layer, type Point, W, H, mix, PI, sin, cos, max, abs } from './paints'
import { leaves, blades, hedge, broadleaf, tuft, lawn, path } from './grove'
import { timber, plaster } from './surface'
import { cable } from './maritime'

function leaf(g: Layer, x: number, y: number, d: number, l: number, c: number, rim: number) {
    const v = y - abs(l) * 0.47
    g.poly(
        [
            [x, y],
            [x + d * l * 0.45, v - 0.31 * l],
            [x + d * l, v - 0.11 * l],
            [x + d * l * 0.69, y - 0.06 * l],
            [x + d * l * 0.37, y + l * 0.07]
        ],
        c
    )
    g.line(x, y, x + d * l * 0.89, v, mix(c, rim, 0.51), max(l * 0.048, 0.32))
}
function blossom(a: Artwork, g: Layer, x: number, y: number, size: number, paint: number, sunflower = false) {
    const { p, rng: r } = a
    const phase = r.unit() * 3,
        n = sunflower ? 15 : 6
    const bend = 0.52 + r.unit() * 0.52
    const color = mix(p.shade, paint, 0.36 + 0.64 * p.light)
    const across = (i: number, f: number): Point => [
        x + sin(phase + (PI * i * 2) / n) * size * f,
        y + cos(phase + (PI * i * 2) / n) * size * f * bend
    ]
    for (let j = 0; j < n; j++) {
        const c = mix(color, j % 3 ? p.sun : p.hot, r.unit() * 0.41)
        g.poly([across(j, 0.24), across(j - 0.63, 0.71), across(j, 1 + r.unit() * 0.23), across(j + 0.62, 0.8)], c)
        if (size > 7) g.line(...across(j, 0.49), ...across(j, 0.81), mix(c, p.lit, 0.43), 0.45)
    }
    const w = size * (sunflower ? 0.51 : 0.29)
    g.oval(x, y, w, w * bend, sunflower ? mix(0x4f311f, p.ink, 0.5) : p.gold)
    for (let j = 0; j < 2 * w; j++) {
        const a = r.unit(),
            t = r.unit() * PI * 2
        g.oval(
            x + cos(t) * w * a,
            y + sin(t) * a * bend * w,
            0.42,
            0.31,
            sunflower ? mix(pollen(p.light), p.stone, 0.42) : p.sun
        )
    }
}
const pollen = (light: number) => mix(0x463223, 0xf3a04a, light * 0.61)
function grape(a: Artwork, x: number, y: number, s: number) {
    const { front: g, p, rng: r } = a
    g.line(x, y - 7 * s, x, y, p.shade, 1.19 * s)
    const c = mix(p.ink, 0x764370, 0.57 + 0.43 * p.light)
    for (let j = 3; j >= 0; j--) {
        const n = 4 - j
        for (let k = 0; k < n; k++) {
            const u = x + (k - (n - 1) / 2) * s * 3.1 + r.unit() * 0.54,
                v = y + 3.35 * s * j + r.unit() * 0.58
            g.oval(u, v, 2.56 * s, 2.62 * s, p.ink)
            g.oval(u - 0.28 * s, v - 0.32 * s, 2.37 * s, 2.39 * s, mix(c, p.fog, r.unit() * 0.21))
            g.oval(u - 0.84 * s, v - 1.18 * s, 0.77 * s, 0.66 * s, mix(c, p.glass, 0.54))
        }
    }
}
export function terraces(a: Artwork) {
    const { p, back: g, front: f, horizon: y, rng: r } = a
    const vine = a.is('vineyard'),
        lavender = a.is('lavender'),
        tea = a.is('tea-garden')
    const green = leaves(a, vine ? 0x738e39 : tea ? 0x78a84a : 0x456f48)
    const violet = mix(0x9057cb, p.shade, 0.59 - 0.54 * p.light)
    const root = vine ? 243 : tea ? 223 : 214
    const rows = lavender ? 21 : vine ? 11 : 13
    const spread = lavender ? 0.48 : vine ? 0.74 : 0.88
    const inner = (i: number, t: number) =>
        root + (i + 0.5) * spread * (t * 85 + 10) + (tea ? 49 * sin(t * 4 - 1) : lavender ? 31 : -28) * t
    // The earth between the lines is still visible in the far field.
    g.fade(0, y, W, H - y, mix(p.stone, p.gold, 0.52), mix(p.dark, 0x7f5d3e, 0.49), 34)
    g.flecks(r, 0, y, W, H - y, 2300, p.dark, 0.49, 4)
    for (let j = 0; j < 6; j++) {
        const x = 49 + j * 79 + r.int(-15, 16),
            u = a.is('vineyard') ? 31 : 19
        if (j === 1 || j === 4) {
            const v = y + 4
            plaster(a, g, x - u, v - 26, u * 2.7, 25, mix(p.lit, p.stone, 0.46))
            g.poly(
                [
                    [x - u - 4, v - 24],
                    [x - u + 7, v - 37],
                    [x + u * 1.34, v - 37],
                    [x + u * 1.7 + 4, v - 24]
                ],
                mix(p.shade, 0xab4931, 0.62)
            )
            g.rect(x + u * 0.49, v - 44, 3, 9, p.shade)
            for (let k = 0; k < 4; k++) g.rect(x - 0.86 * u + k * 0.65 * u, v - 20, 4.64, 7, p.night ? p.gold : p.dark)
        } else {
            for (let n = -2; n <= 2; n++) {
                const h = r.int(12, 33)
                const u = x + n * 11
                g.line(u, y + 4, u, y - h, green[0], 1.21)
                for (let j = 0; j < 8; j++)
                    tuft(g, r, u + sin(j) * 0.97, y - h + j * h * 0.131, 1.57 + sin(j * 0.354) * h * 0.11, green, -1)
            }
        }
    }
    hedge(a, g, y + 4, 0, W, 5, 0x648936)
    for (let j = 0; j < 13; j++) {
        const x = j * 41 + 14
        if (abs(x - 135) < 51 || abs(x - 365) < 49) continue
        const h = r.int(14, 38)
        for (let i = 0; i < 8; i++) {
            const t = i / 8
            tuft(g, r, x + sin(j * 2 + i * 0.33), y - h + h * t, 2.71 + 3.5 * t, green, 1)
        }
    }
    if (lavender) broadleaf(a, g, 291, y + 9, 57, leaves(a, 0x537238), 8)
    // Rows are sorted by depth. Cross-ties and grape clusters are
    // projected from the same root as the leaves, so they stay attached.
    for (let i = -rows * 2; i < rows * 2; i++) {
        const side = i < 0 ? -1 : 1
        const base = (i: number, t: number): Point => [inner(i, t), y + 4 + t * (H - y + 9)]
        const plant = (t: number, j: number): Point => [inner(i, t) + (6 + 81 * t) * j * spread, base(i, t)[1]]
        if (tea) {
            const pts: Point[] = []
            for (let j = 0; j <= 32; j++) pts.push(plant(j / 32, -0.46))
            for (let j = 32; j >= 0; j--) pts.push(plant(j / 32, 0.46))
            g.poly(pts, green[1])
        } else g.poly([plant(0, -0.42), plant(1, -0.39), plant(1, 0.39), plant(0, 0.42)], mix(green[1], p.ink, 0.35))
        if (vine)
            for (let j = 0; j <= 4; j++) {
                const t0 = (j / 5) ** 1.67,
                    t = ((j + 1) / 5) ** 1.67
                const [x, b] = base(i, t),
                    h = 9 + t * 58,
                    s = 0.18 + t
                if (x < -85 || x > W + 85) break
                const [u, v] = base(i, t0)
                for (let k = 0; k < 3; k++) {
                    const f = 0.46 + 0.24 * k
                    cable(a.front, u, v - (9 + 58 * t0) * f, x, b - h * f, 1.4 * s, p.ink, 0.73 * s)
                }
                timber(a, a.front, x - 2.73 * s, b - h, 5.46 * s, h, mix(p.stone, 0x735339, 0.45))
                for (const d of [-1, 1]) a.front.line(x, b - h * 0.61, x + d * 6 * s, b - h * 0.96, p.shade, 0.84 * s)
            }
        const steps = vine ? 18 : tea ? 50 : 84
        for (let j = 0; j < steps; j++) {
            const t = (j / steps) ** 1.43,
                [u, v] = base(i, t),
                scale = 0.11 + t
            if (u < -65 || u > W + 65) continue
            if (vine) {
                const b = v - 6 - t * 29
                const x = u + r.unit() * 7
                tuft(f, r, x, b, 17 * scale, green, -side)
                if (j % 3 === 1 || r.unit() > 0.64) grape(a, x - side * 11 * scale, b + 9 * scale, scale * 1.36)
                leaf(f, x - side * 8 * scale, b + 7 * scale, -side, 13 * scale, green[2], green[4])
            } else if (tea) {
                const w = 4 + t * 34
                g.oval(u, v - w * 0.36, w * 0.93, w * 0.47, green[1])
                for (let k = 0; k < 6; k++) {
                    const x = u + (r.unit() - 0.5) * w * 1.4
                    const h = w * sqrtShape((x - u) / w)
                    g.oval(x, v - h * 0.82, w * 0.21, w * 0.117, r.one([green[2], green[3]]))
                    leaf(g, x, v - h * 0.79, k % 2 ? -1 : 1, w * 0.2, green[3], green[4])
                    if (j > 34)
                        for (let d = 0; d < 4; d++) {
                            const u = x + (r.unit() - 0.5) * w * 0.34
                            leaf(g, u, v - h * 0.54, d % 2 ? 1 : -1, w * 0.23, green[(d % 3) + 1], green[3])
                        }
                }
            } else {
                for (let n = 0; n < 4; n++) {
                    const w = 1.51 + t * 17,
                        x = u + (r.unit() - 0.5) * w * 1.91,
                        b = v - r.unit() * (2 + t * 6)
                    const h = (0.62 + r.unit() * 0.78) * w,
                        tip = x + sin(u * 0.054 + n) * h * 0.38
                    g.line(x, b, tip, b - h, green[1 + (n % 3)], 0.64 + scale * 0.91)
                    const paint = mix(violet, n % 3 ? 0xe8cafe : 0x56388d, r.unit() * 0.54)
                    g.line(tip, b - h, tip + (x - tip) * 0.41, b - h * 0.61, paint, 0.52 + scale * 1.81)
                    if (t > 0.33)
                        for (let q = 0; q < 4; q++)
                            g.oval(
                                tip + (x - tip) * q * 0.096,
                                b - h * (1 - q * 0.108),
                                scale * 0.83,
                                scale * 0.63,
                                mix(paint, p.glass, q % 2 ? 0.26 : 0.07)
                            )
                }
            }
        }
    }
    if (vine) {
        for (const d of [-1, 1]) {
            const u = inner(d === 1 ? 0 : -1, 1)
            for (let k = 0; k < 9; k++) {
                const x = u + d * (k - 1) * 8
                tuft(f, r, x, 227 + k, 10 + r.unit() * 7, green, -1)
                leaf(f, x - d * 3, 225 + k, -d, 13 + k, green[2], green[4])
            }
            for (let j = 0; j < 3; j++) {
                const x = u + d * j * 23
                grape(a, x, 232 + sin(x) * 4, 1.39 - j * 0.19)
                leaf(f, x, 231, -d, 12 + r.unit() * 7, green[3], green[4])
            }
        }
    }
    f.animate('wind', 242, 212, 112, p.glass)
}
const sqrtShape = (d: number) => Math.sqrt(max(0.12, 1 - d * d * 1.46))
export function flowers(a: Artwork) {
    const { p, back: g, front: f, rng: r, horizon: y } = a
    const sun = a.is('sunflower'),
        plain = a.is('plain'),
        meadow = a.is('meadow')
    const accent = plain ? 0 : sun ? 0xeb9c31 : meadow ? 0xf7ecda : 0xee7290
    const green = leaves(a, plain ? 0x7e994d : 0x507539)
    lawn(a, g, y + 3, accent, H - y - 3, green)
    const tree = plain ? 228 : sun ? 326 : 159
    for (let i = 0; i < 13; i++) {
        const u = tree + (r.unit() - 0.5) * 72
        g.oval(u, y + 19 + r.unit() * 4, r.int(11, 34), r.unit() * 1.73 + 1, mix(green[1], green[2], r.unit() * 0.61))
    }
    broadleaf(a, g, tree, y + 17, plain ? 96 : 72, green, 8)
    for (let i = 0; i < 19; i++) blades(g, r, tree + r.int(-24, 27), y + 19 + r.int(1, 5), r.int(3, 9), green, -0.38)
    if (plain) {
        path(a, g, 182, y + 4, 39, 84)
        for (let k = 0; k < 64; k++) {
            const x = r.int(0, W),
                v = r.int(198, H)
            if (x > 216 && x < 271) continue
            blades(f, r, x, v, 26, green, 0.79)
        }
    } else {
        for (let i = 0; i < 1156; i++) {
            const t = i / 1156,
                v = y + t * (H + 5 - y) + r.unit() * 8,
                x = r.int(0, W)
            const h = (0.33 + 0.78 * r.unit()) * (2.1 + t * t * (sun ? 72 : 39)),
                k = h * (sun ? 0.29 : 0.22)
            const u = x + sin(x * 0.16 + i) * h * 0.21,
                b = v - h
            const stem = mix(green[1], green[3], r.unit() * 0.73)
            g.line(x, v, u, b, stem, max(0.43, h * 0.047))
            if (h > 9) {
                for (const d of [-1, 1])
                    leaf(
                        g,
                        x + (u - x) * (d > 0 ? 0.45 : 0.66),
                        v - h * (d > 0 ? 0.45 : 0.66),
                        d,
                        h * 0.42,
                        stem,
                        green[3]
                    )
            }
            const c = sun
                ? r.one([0xf9b730, 0xffb020, 0xea8826])
                : meadow
                  ? r.one([0xfffadc, 0xf2c366, 0xfff5ef])
                  : r.one([0xf39093, 0xc43153, 0xffdfa8, 0xebe4fe, 0xe26181])
            if (k < 2.61) g.oval(u, b, k, k * 0.72, mix(c, p.shade, 0.62 - p.light * 0.52))
            else blossom(a, g, u, b, k, c, sun)
        }
        if (!sun) path(a, g, 214, y + 7, 32, 55)
    }
    hedge(a, f, 262, -6, 135, 21)
    hedge(a, f, 267, 384, W + 13, 24)
    f.animate('wind', 260, 217, 91, p.glass)
}
