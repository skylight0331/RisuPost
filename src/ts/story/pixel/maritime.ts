import { type Artwork, type Layer, type Point, mix, sin, cos, PI, round, max, W, H } from './paints'
import { timber, metal } from './surface'

// Project each strand rather than spacing dots along the screen. Lines
// meet at their own tie points even when the rail is seen end-on.
export function cable(g: Layer, x: number, y: number, u: number, v: number, sag: number, c: number, thickness = 0.67) {
    const path: Point[] = []
    for (let n = 0; n <= 16; n++) {
        const d = n / 16
        path.push([x + (u - x) * d, y + (v - y) * d + 4 * d * (1 - d) * sag])
    }
    g.path(path, c, thickness)
}
export function mooring(a: Artwork, g: Layer, x: number, y: number, h: number, w: number) {
    const { p } = a
    const wood = mix(p.dark, 0x804837, p.light * 0.67)
    timber(a, g, x - w / 2, y - h, w, h, wood)
    g.oval(x, y - h, w * 0.51, w * 0.164, mix(wood, p.lit, 0.56))
    g.oval(x - 0.1 * w, y - h, w * 0.34, w * 0.117, wood)
    g.oval(x - 0.08 * w, y - h, w * 0.24, w * 0.081, mix(wood, p.lit, 0.41))
    for (let i = 0; i < 3; i++) {
        const t = y - h + w * (0.31 + i * 0.18)
        g.line(x - 0.55 * w, t, x + 0.47 * w, t + 0.106 * w, p.ink, w * 0.19)
        g.line(x - 0.5 * w, t, x + 0.49 * w, t + 0.088 * w, mix(p.stone, p.gold, 0.3), w * 0.122)
        g.line(x - 0.38 * w, t, x - 0.11 * w, t + 0.044 * w, p.lit, 0.43)
    }
}
function reflection(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, c: number) {
    const { p, rng: r } = a
    for (let n = 0; n < round(w * 1.4); n++) {
        const d = r.unit(),
            u = x + (r.unit() - 0.5) * w * (0.79 + d * 0.38)
        const v = y + 1 + h * d
        const col = mix(d < 0.14 ? p.dark : c, a.back.at(u, v) || p.shade, 0.19 + d * 0.75 + r.unit() * 0.22)
        g.rect(u, v, w * (0.02 + 0.128 * r.unit()), 0.25 + r.unit() * 1.3, col)
    }
}
export function yacht(a: Artwork, g: Layer, x: number, y: number, w: number, furled = false, paint = 0) {
    const { p } = a
    const light = mix(p.glass, p.sun, p.light * 0.72)
    const hull = paint || mix(p.dark, 0x196b86, p.light * 0.52)
    const white = mix(light, p.fog, 0.21),
        trim = mix(hull, p.ink, 0.68)
    reflection(a, g, x, y, w, w * 0.57, furled ? hull : white)
    const u = (k: number) => x + k * w,
        v = (k: number) => y - k * w
    const pt = (i: number, j: number): Point => [u(i), v(j)]
    const line = (i: number, j: number, l: number, h: number, c: number, weight = 0.009) =>
        g.line(u(i), v(j), u(l), v(h), c, max(0.29, w * weight))
    const poly = (shape: Point[], c: number) =>
        g.poly(
            shape.map(([i, j]) => pt(i, j)),
            c
        )
    const pole = 1.24
    line(-0.05, 0.119, -0.05, pole, trim, 0.018)
    line(-0.056, 0.129, -0.056, pole, light, 0.006)
    line(-0.05, pole - 0.045, 0.49, 0.179, trim, 0.005)
    line(-0.05, pole - 0.069, -0.47, 0.157, trim, 0.005)
    line(-0.17, 0.85, 0.061, 0.85, p.shade, 0.01)
    line(-0.05, 0.312, -0.46, 0.312, trim, 0.019)
    if (!furled) {
        // Headsail and main are cut separately. Curved panels, stays,
        // narrow battens and folded hems all scale with the hull.
        for (const d of [-1, 1]) {
            const head = d < 0 ? 1.19 : 1.073
            const foot = d < 0 ? 0.339 : 0.234
            const tip = d < 0 ? 0.417 : 0.486
            const s = d < 0 ? light : white
            const sail = (t: number, l: number): Point => {
                const cloth = sin(PI * t)
                const i = -0.05 + d * (0.019 + 0.015 * cloth + (t * tip + 0.044 * cloth) * l)
                const j = head - (head - foot) * t - 0.022 * sin(PI * l) * t - (d < 0 ? -0.026 : 0.01) * l * t
                return pt(i, j)
            }
            for (let k = 0; k < 12; k++) {
                const f = k / 12,
                    b = (k + 1) / 12
                for (let j = 0; j < 6; j++) {
                    const l = j / 6,
                        n = (j + 1) / 6
                    const c = mix(s, d < 0 ? p.lit : p.shade, 0.028 + 0.27 * (1 - sin((l + 0.13) * PI)) + 0.068 * f)
                    g.poly([sail(f, l), sail(f, n), sail(b, n), sail(b, l)], c)
                }
                g.line(...sail(f, 1), ...sail(b, 1), mix(s, p.stone, 0.58), w * 0.009)
                if (k % 3 === 2) g.line(...sail(b, 0), ...sail(b, 1), mix(s, p.stone, 0.28), w * 0.0043)
                if (k === 9 && d === -1)
                    g.poly([sail(f, 0), sail(f, 0.98), sail(b, 0.98), sail(b, 0)], mix(hull, p.hot, 0.71))
            }
        }
    } else {
        line(-0.06, 0.326, -0.43, 0.326, hull, 0.042)
        for (let k = 1; k <= 4; k++) line(-0.08 * k - 0.06, 0.344, -0.08 * k - 0.07, 0.316, p.glass)
        line(-0.05, pole, -0.16, 0.85, p.stone, 0.004)
        line(-0.16, 0.85, -0.22, 0.2, p.dark, 0.004)
    }
    poly(
        [
            [-0.34, 0.12],
            [-0.25, 0.223],
            [0.088, 0.223],
            [0.26, 0.145]
        ],
        white
    )
    for (let k = -2; k < 2; k++)
        poly(
            [
                [k * 0.088 - 0.027, 0.2],
                [k * 0.088 + 0.035, 0.2],
                [k * 0.089 + 0.052, 0.161],
                [k * 0.09 - 0.03, 0.161]
            ],
            trim
        )
    poly(
        [
            [-0.52, 0.158],
            [-0.14, 0.128],
            [0.286, 0.142],
            [0.526, 0.196],
            [0.429, 0.06],
            [0.28, 0],
            [-0.36, 0],
            [-0.487, 0.06]
        ],
        trim
    )
    poly(
        [
            [-0.487, 0.14],
            [-0.13, 0.118],
            [0.349, 0.147],
            [0.496, 0.177],
            [0.418, 0.067],
            [0.16, 0.036],
            [-0.379, 0.049],
            [-0.471, 0.078]
        ],
        hull
    )
    line(-0.45, 0.048, 0.37, 0.048, mix(hull, p.hot, 0.78), 0.012)
    g.path([pt(-0.5, 0.159), pt(-0.23, 0.144), pt(0.13, 0.144), pt(0.34, 0.16), pt(0.516, 0.197)], white, w * 0.026)
    for (let k = -4; k <= 4; k++) {
        const b = 0.149 + 0.035 * (k / 4) ** 2
        line(k * 0.108, b + 0.002, k * 0.111, b + 0.058, trim, 0.005)
        if (k < 4) line(k * 0.111, b + 0.058, (k + 1) * 0.111, 0.207 + 0.035 * ((k + 1) / 4) ** 2, p.glass, 0.005)
        if (k % 2 === 0) g.oval(u(k * 0.083), v(0.088), w * 0.016, w * 0.012, p.glass)
    }
    line(-0.49, 0.206, -0.49, 0.134, trim)
    line(-0.42, 0.205, -0.49, 0.205, p.glass, 0.007)
    for (const d of [-1, 1]) g.line(u(d * 0.47), v(0.01), u(d * 0.63), y, mix(p.glass, p.sun, 0.33), w * 0.012)
    if (w > 32) {
        for (const d of [-1, 1]) {
            const start = d === 1 ? 0.38 : 0.33
            for (let i = 0; i < 15; i++) {
                const t = i / 15,
                    k = start + t * (d > 0 ? 0.21 : 0.57)
                const a0 = 0.008 + 0.024 * sin(k * 54) * (1 - t)
                line(d * k, a0, d * (k + 0.018 + 0.04 * t), a0 * 0.39, mix(white, p.air, 0.57 * t), 0.009)
                line(d * (k + 0.044), a0 + 0.024 * (1 - t), d * (k + 0.054), a0 + 0.025 * (1 - t), white, 0.005)
            }
        }
        if (p.night)
            for (let k = -2; k < 1; k++) {
                g.rect(u(k * 0.089 - 0.023), v(0.197), w * 0.054, w * 0.034, p.gold)
                g.glow(u(k * 0.089), v(0.174), w * 0.13, p.gold, 0.21)
            }
        line(-0.49, 0.195, -0.05, pole - 0.07, p.stone, 0.005)
    }
    if (w > 14) g.animate('flag', u(-0.05), v(pole), max(4, w * 0.162), mix(p.hot, 0xba3545, 0.47))
}

function helm(a: Artwork, x: number, y: number) {
    const { p, front: g } = a
    const brass = mix(p.gold, p.stone, 0.35),
        wood = mix(p.dark, 0xb55229, p.light * 0.66)
    const deep = mix(wood, p.ink, 0.57),
        edge = mix(wood, p.lit, 0.56)
    g.oval(x + 8, y + 46, 36, 5, p.ink)
    g.oval(x - 1, y + 44, 20, 3.5, deep)
    timber(a, g, x - 9, y - 6, 17, 51, wood)
    metal(a, g, x - 11, y + 33, 21, 6, p.dark)
    g.oval(x, y - 2, 14, 11, p.ink)
    for (let j = 0; j < 10; j++) {
        const t = (PI * 2 * (j + 0.08)) / 10
        const pt = (n: number, offset = 0): Point => [x + sin(t) * n * 0.93 + offset, y - cos(t) * n]
        g.line(...pt(2), ...pt(37), p.ink, 3.75)
        g.line(...pt(7), ...pt(38), wood, 2.7)
        g.line(...pt(8, -0.15), ...pt(36, -0.15), edge, 0.65)
        for (const d of [10, 19, 30, 34, 38]) {
            g.oval(...pt(d, 0.94), 2.45, 2.05, p.ink)
            g.oval(...pt(d - 0.47, 0.87), 2.07, 1.74, d === 30 || d === 10 ? brass : wood)
            g.oval(...pt(d - 0.74, 0.04), 1.03, 0.73, edge)
        }
    }
    for (const [radius, weight, c] of [
        [27, 5.8, p.ink],
        [26, 4, wood],
        [24.1, 0.75, deep],
        [27.66, 0.52, brass],
        [26.77, 0.6, edge],
        [25, 0.3, p.stone]
    ]) {
        const pts: Point[] = []
        for (let j = 0; j <= 72; j++)
            pts.push([
                x + 0.95 + sin((j * PI) / 36) * radius * 0.93 - weight / 2,
                y + 1 - cos((j * PI) / 36) * radius - weight / 2
            ])
        g.path(pts, c, weight)
    }
    for (let i = 0; i < 10; i++) {
        const ang = (2 * PI * (i + 0.08)) / 10
        g.oval(x + sin(ang) * 24.3 + 0.85, y - cos(ang) * 26 + 0.71, 0.94, 0.84, brass)
    }
    for (const [r, c] of [
        [10, p.ink],
        [8, brass],
        [6, deep],
        [4, p.stone],
        [3, brass],
        [1.65, p.dark]
    ])
        g.oval(x + 0.5, y + 0.5, r, r, c)
    g.oval(x - 1.6, y - 1.6, 1.3, 0.73, p.sun)
}
function ratlines(a: Artwork, d: number) {
    const { p, front: g } = a
    const pos = (n: number, k: number): Point => [236 + d * (98 + 31 * k + ((53 * k + 113) * n) / 6), -12 + 196 * k]
    for (let i = 1; i < 26; i++) {
        const t = i / 26.5
        for (let j = 0; j < 6; j++) cable(g, ...pos(j, t), ...pos(j + 1, t), 0.83 * t, p.dark, 0.51 + 0.25 * t)
    }
    for (let i = 0; i < 7; i++) {
        g.line(...pos(i, 0), ...pos(i, 1), p.ink, 1.58)
        const [x, y] = pos(i, 0.905)
        g.line(...pos(i, 0), x, y, mix(p.stone, p.gold, 0.22), 0.42)
        for (const offset of [0, 12]) {
            g.oval(x + 0.88, y + offset, 4, 5, p.ink)
            g.oval(x, y + offset, 3, 4, p.stone)
            g.oval(x, y + offset, 2.4, 3, p.dark)
            g.oval(x - 0.9, y + offset - 1, 0.8, 0.7, p.gold)
        }
        for (let j = -2; j <= 2; j += 2) g.line(x + j, y + 3, x + j, y + 11, mix(p.lit, p.dark, 0.37), 0.83)
    }
}
export function ship(a: Artwork) {
    const { p, front: g, horizon: y, rng: r } = a
    const dark = mix(p.dark, 0x593429, p.light * 0.56),
        wood = mix(dark, p.lit, 0.34),
        brass = mix(p.stone, p.gold, 0.45)
    const sail = mix(p.glass, p.sun, 0.47 * p.light)
    // Converge the deck planks on the waterline. Stagger joints and
    // project the caulking, plugs and reflected stripes with the boards.
    const vx = 233
    const xAt = (i: number, t: number) => vx + i * (t - y) * 0.31
    g.fade(0, 190, W, H - 190, wood, dark)
    for (let i = -21; i <= 22; i++) {
        const plank = mix(dark, wood, 0.34 + r.unit() * 0.56)
        const at = (n: number, t: number): Point => [xAt(i + n, t), t]
        g.poly([at(0, 190), at(1, 190), at(1, H), at(0, H)], plank)
        g.line(...at(0, 190), ...at(0, H), p.ink, 1.16)
        g.line(...at(0.061, 190), ...at(0.051, H), mix(plank, p.lit, 0.39), 0.47)
        for (let j = 0; j < 8; j++) {
            const t = r.int(191, H),
                l = 0.09 + r.unit() * 0.8
            g.line(...at(l, t), ...at(l, t + r.int(2, 21)), mix(plank, j % 2 ? p.ink : p.gold, 0.21), r.unit() + 0.12)
        }
        const t = 195 + (((i + 22) * 16) % 59)
        g.line(...at(0, t), ...at(1, t), p.ink, 0.72)
        for (const d of [0.15, 0.85]) for (const e of [-2, 2]) g.oval(...at(d, t + e), 0.97, 0.43, p.ink)
    }
    const rails: Point[] = [
        [0, 215],
        [145, 188],
        [226, 181],
        [314, 188],
        [W, 219]
    ]
    for (let i = 1; i < rails.length; i++) {
        const [x, b] = rails[i - 1],
            [u, v] = rails[i],
            m = round((u - x) / 18)
        g.poly(
            [
                [x, b - 6],
                [u, v - 6],
                [u, v + 5],
                [x, b + 5]
            ],
            dark
        )
        for (let j = 0; j <= m; j++) {
            const left = x + ((u - x) * j) / m,
                base = b + ((v - b) * j) / m,
                h = (base - y) * 0.67
            timber(a, g, left - 2, base - h, 5, h, wood)
            g.rect(left - 2, base - h * 0.69, 5, 2, brass)
        }
        for (const h of [0.14, 0.41, 0.67]) {
            const l = b - (b - y) * h,
                t = v - (v - y) * h
            g.line(x, l, u, t, p.ink, h === 0.41 ? 2 : 4)
            g.line(x, l, u, t, h === 0.67 ? wood : dark, h === 0.41 ? 1 : 3)
            g.line(x, l, u, t, h === 0.67 ? p.lit : p.stone, 0.64)
        }
        // Chainplates at the base of the shrouds.
        g.line(x, b - 1, u, v - 1, p.ink, 4)
        g.line(x, b - 2, u, v - 2, brass, 1)
    }
    for (const d of [-1, 1]) {
        ratlines(a, d)
        for (let i = 0; i < 3; i++)
            cable(g, 261 + i * 8, 0, 224 + d * (110 + i * 31), 172, 25 - i * 4, p.dark, 0.7 + i * 0.43)
    }
    // Broad curved sections with their own seams and belly shadows.
    for (let k = 0; k < 2; k++) {
        const a0 = k ? 313 : -50,
            b0 = k ? 558 : 186
        const edge = (t: number): Point => [a0 + (b0 - a0) * t, 43 + sin(t * PI) * 35 + 17 * t]
        const points: Point[] = []
        for (let i = 0; i < 17; i++) points.push(edge(i / 16))
        g.poly([[a0 + 29, -10], ...points, [b0 - 16, -10]], sail)
        for (let i = 0; i < 16; i++) {
            const t = i / 16
            const top = a0 + 29 + (b0 - a0 - 45) * t
            g.poly(
                [[top, -10], [top + (b0 - a0 - 45) / 16, -10], edge(t + 1 / 16), edge(t)],
                mix(sail, p.shade, 0.04 + 0.22 * (0.5 + 0.5 * cos(t * PI * 2 - 1)) + 0.031 * (i % 2))
            )
            g.line(top, -10, ...edge(t), mix(p.stone, p.glass, 0.46), 0.39)
            const [x, b] = edge(t)
            g.line(top + 4, 5, x + 6, b - 3, mix(p.glass, p.shade, 0.17), 0.28)
        }
        g.path(points, p.shade, 2)
        g.path(points, p.lit, 0.8)
        const [mx, my] = edge(k ? 0 : 1)
        const attach = k ? 396 : 108,
            base = k ? 197 : 190
        g.line(mx, my, attach, base, p.dark, 1.24)
        g.line(mx + 1, my, attach + 1, base, brass, 0.46)
        g.oval(attach, base, 2.7, 2.03, p.ink)
        g.oval(attach, base, 1.36, 1.07, brass)
    }
    const x = 321
    g.poly(
        [
            [x - 10, 201],
            [x + 14, 197],
            [475, 256],
            [377, 256]
        ],
        mix(p.ink, dark, 0.34)
    )
    timber(a, g, x - 11, -3, 24, 208, wood)
    timber(a, g, x + 2, 0, 10, 204, dark)
    for (let i = 0; i < 4; i++) {
        const yy = 17 + 54 * i
        for (let k = 0; k < 5; k++) {
            g.line(x - 12, yy + k * 1.77, x + 12, yy + k * 1.77 + 1, p.ink, 2.1)
            g.line(x - 12, yy + k * 1.77, x + 10, yy + k * 1.77 + 1, mix(brass, wood, 0.36), 0.96)
        }
    }
    metal(a, g, x - 13, 187, 28, 14, p.shade)
    metal(a, g, x - 16, 199, 35, 8, dark)
    for (const u of [x - 7, x, x + 7]) g.oval(u, 192, 1.28, 1.26, brass)
    const coil: Point[] = [
        [318, 204],
        [323, 209],
        [340, 206],
        [353, 206]
    ]
    for (let j = 0; j < 245; j++) {
        const t = (j * PI) / 24 - 0.5 * PI,
            radius = 21 - j * 0.066
        coil.push([352 + cos(t) * radius, 215 + sin(t) * radius * 0.4 + j * 0.001])
    }
    g.path(coil, p.ink, 3.27)
    g.path(coil, mix(brass, wood, 0.66), 2.04)
    g.path(coil, brass, 0.62)
    for (let k = 6; k < coil.length; k += 2) g.line(...coil[k], coil[k][0] + 1.25, coil[k][1] + 1.69, dark, 0.4)
    // Blocks with working ropes and a suspended lantern.
    for (const u of [190, 359, 482]) {
        const t = u === 359 ? 109 : 115
        cable(g, u - 44, -6, u, t, -7, p.ink, 1.29)
        cable(g, u + 16, -6, u, t, -1, p.shade, 0.82)
        g.oval(u, t, 5, 8, p.ink)
        g.oval(u - 0.42, t, 3.55, 6.61, wood)
        g.ring(u, t, 2.65, p.dark, 1.15)
        g.oval(u, t, 1.26, 1.26, brass)
        g.line(u, t + 6, u - 10, 194, p.ink, 1.33)
        g.line(u - 1, t + 6, u - 11, 194, brass, 0.67)
        g.oval(u - 10, 194, 2.6, 1.88, dark)
    }
    timber(a, g, 93, 133, 8, 94, dark)
    metal(a, g, 88, 128, 19, 8, p.dark)
    g.fade(91, 113, 13, 16, p.hot, p.gold)
    for (const u of [89, 95, 103]) g.rect(u, 111, 1.29, 19, p.dark)
    g.poly(
        [
            [86, 113],
            [94, 105],
            [100, 105],
            [108, 113]
        ],
        p.dark
    )
    g.ring(97, 104, 2.9, p.ink)
    g.glow(97, 121, 38, p.gold, p.night ? 0.67 : 0.15)
    helm(a, 262, 187)
    if (!p.obscure) g.glow(203, 117, 117, p.sun, 0.115)
}
