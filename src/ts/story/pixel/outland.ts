import { Artwork, Layer, mix, PI, sin, cos, abs, type Point } from './paints'
import { arc } from './lathe'
import { water } from './horizon'

const purple = 0x452145,
    haze = 0x935580,
    shade = 0x241635,
    peach = 0xf99c9d,
    glint = 0xffde9b
const aqua = 0x67dece,
    surf = 0xd5ffdf
// The raised salt shelves share a vanishing line with their reflections.
export function lagoons(a: Artwork) {
    const { back: g, front: f, rng: r, horizon } = a
    const y = horizon + 6
    function vent(g: Layer, x: number, y: number, size: number, shadow: number) {
        const k = size,
            top = y - k,
            edge = x - k * 0.21
        const z = r.int(-15, 19) * k * 0.013
        const rim: Point[] = [
            [x - k * 0.32, y],
            [edge + z, top + k * 0.18],
            [x + z, top],
            [x + k * 0.2 + z, top + k * 0.07],
            [x + k * 0.31, y]
        ]
        g.poly(rim, shadow)
        g.poly(
            [rim[0], rim[1], rim[2], [x - k * 0.02 + z, top + k * 0.21], [x - k * 0.081, y]],
            mix(shadow, haze, 0.69)
        )
        for (let i = 0; i < 19; i++) {
            const v = (i + r.unit() * 0.72) / 20
            const u = x - k * 0.22 + z * (1 - v) - k * v * 0.09,
                b = top + v * k * 0.8 + k * 0.19
            g.line(u, b, u + k * (0.08 + r.unit() * 0.08), b - k * 0.05, mix(haze, peach, r.unit() * 0.48), 0.69)
            if (i % 4 === 0) g.line(u + k * 0.28, b + 2, u + k * 0.46, b, mix(purple, haze, 0.43), 0.88)
        }
        g.path([rim[0], rim[1], rim[2], rim[3]], peach, 0.83)
        g.line(x + k * 0.02 + z, top + k * 0.015, x + k * 0.09 + z, top + k * 0.047, glint, 0.76)
        g.path([[edge + z, top + k * 0.19], [x - k * 0.02 + z, top + k * 0.24], rim[3]], glint, 0.57)
    }
    for (let i = 0; i < 49; i++) {
        const x = r.int(-18, 530)
        const s = r.int(6, 27) * (1 + abs(x - 313) * 0.0033)
        vent(g, x, y, s, mix(haze, purple, 0.36))
    }
    water(a, y, 0x215075)
    function bloom(x: number, y: number, h: number, d: number) {
        const w = h * 0.39
        const p = (t: number, bend: number): Point => [x + (sin(t * 1.51) * w * 0.59 + bend * t * h) * d, y - h * t]
        for (let j = 0; j < 4; j++) {
            const m = [0.21, -0.089, 0.32, -0.238][j],
                k = 1 - j * 0.137
            for (let i = 0; i < 13; i++) {
                const u = (i / 13) * k,
                    b = ((i + 1) / 13) * k
                f.line(...p(u, m), ...p(b, m), j % 2 ? haze : purple, 1 + h * (1 - u) * 0.027)
                if (i % 2 === 0 && i > 1) {
                    const [a, b] = p(u, m)
                    f.line(a, b, a - d * (j % 2 === 0 ? 1 : -1) * (1 - u) * w * 0.56, b - h * 0.091, peach, 0.73)
                }
            }
            const [u, v] = p(k, m)
            const n = w * (0.24 - j * 0.023)
            f.oval(u, v, n, n * 1.17, purple)
            f.path(
                [
                    [u + n, v],
                    [u + n * 1.52, v - n * 0.4],
                    [u + n * 1.31, v - n]
                ],
                aqua,
                0.76
            )
            f.path(
                [
                    [u - n, v],
                    [u - n * 1.52, v - n * 0.4],
                    [u - n * 1.31, v - n]
                ],
                aqua,
                0.7
            )
            f.oval(u, v - 0.53, n * 0.87, n, 0xe46898)
            f.oval(u - d * 0.13 * n, v - 0.54 * n, n * 0.71, n * 0.6, peach)
            f.oval(u - d * 0.25 * n, v - 0.76 * n, n * 0.48, n * 0.33, glint)
            if (j === 0) f.animate('light', u, v - 2, n * 1.83, peach)
            f.glow(u, v - 2, n * 2.5, peach, 0.37)
        }
        for (let i = 0; i < 11; i++) {
            const dx = r.int(-12, 12) * h * 0.024,
                dy = r.int(3, 17) * h * 0.025
            f.poly(
                [
                    [x - 1, y],
                    [x + dx, y - dy],
                    [x + dx * 0.71 + 2, y - dy * 0.36],
                    [x + 1, y]
                ],
                i % 3 ? 0x26708a : aqua
            )
        }
    }
    for (let j = 0; j < 19; j++) {
        const d = j % 2 ? 1 : -1
        const w = r.int(31, 93),
            v = y + 7 + j * 5.9,
            x = r.int(0, 192) + (d === 1 ? 304 : 0)
        const h = (v - y) * 0.092 + 2
        const u = x - w,
            z = x + w
        f.oval(x, v + h, w + 5, h * 1.13, 0x4c95a2)
        f.oval(x, v + h, w, h, surf)
        f.oval(x, v + h - 0.51, w, h, 0x1a334d)
        for (let t = 0; t < 5; t++) {
            const b = (5 - t) * h * 0.25
            f.oval(x, v + b, w * (0.74 + 0.052 * t), h, t % 2 ? purple : shade)
            arc(f, x, v + b, w * (0.74 + 0.052 * t), h, t % 2 ? haze : purple, 0, PI, 0.79)
        }
        f.oval(x, v, w, h, mix(0x50244c, aqua, 0.28 + 0.12 * cos(j * 1.8)))
        for (let m = 0; m < 5; m++)
            arc(
                f,
                x,
                v,
                w * (0.76 + m * 0.047),
                h * (0.76 + m * 0.048),
                m % 2 ? 0x724068 : 0x8c6279,
                j * 0.58,
                j * 0.58 + 3.2,
                0.62
            )
        f.flecks(r, u + w * 0.21, v - h * 0.71, w * 1.47, h * 1.4, 55, peach, 0.62, 4)
        if (j % 3) vent(f, x, v, 7 + (v - y) * r.unit() * 0.52, shade)
        for (let k = 0; k < 4; k++) {
            const px = r.int(u + 8, z - 8),
                py = v + r.int(0, 3)
            if (k === 1 && j % 3 === 0) bloom(px, py, 12 + (v - y) * 0.33, d)
            f.oval(px, py, 3, 1.24, 0x245a6e)
            f.oval(px, py - 1, 1.5, 0.84, aqua)
        }
    }
    for (const [x, v, h, d] of [
        [39, 220, 115, -1],
        [284, 247, 76, -1],
        [431, 237, 96, 1]
    ]) {
        f.oval(x, v + 6, h * 0.81, 18, haze)
        f.oval(x, v + 8, h * 0.83, 18, shade)
        bloom(x, v, h, d)
        for (let i = 0; i < 27; i++) {
            const u = x + r.int(-53, 53),
                v1 = v + r.int(0, 19)
            f.oval(u, v1, 3.5, 1.9, 0x314066)
            f.oval(u, v1 - 1, 2, 0.84, 0x388fa2)
            if (i % 3 === 0) f.oval(u, v1 - 2, 1, 0.9, surf)
        }
    }
    f.animate('motes', 258, 200, 43, aqua, 240)
}

export function singularity(a: Artwork, x: number, y: number) {
    const { back: g, rng: r } = a
    const core = 0x030211,
        cold = 0x5e4eb2,
        rose = 0xef8ec9
    const tilt = -0.176
    const point = (angle: number, rad: number, z = 0): Point => {
        const u = rad * cos(angle),
            v = rad * sin(angle)
        const bend = Math.exp(-(u * u) / 2680)
        return [x + u, y + v * 0.155 + u * tilt - bend * (v < 0 ? 34 : 7) + z]
    }
    g.glow(x, y, 192, cold, 0.62)
    g.glow(x, y, 94, rose, 0.33)
    for (const face of [0, 1]) {
        if (face) {
            for (const [k, c] of [
                [44, cold],
                [43, rose],
                [42, glint],
                [41, peach],
                [39, core]
            ])
                g.oval(x, y - 5, k, k, c)
            g.glow(x - 25, y - 39, 33, glint, 0.49)
        }
        for (let j = 0; j < 53; j++) {
            const rad = 64 + j * 1.78
            const hue = mix(glint, peach, 0.48 + 0.5 * sin(j * 0.57))
            const c = mix(hue, cold, j / 50)
            for (let m = 0; m < 5; m++) {
                const t = (1 - face) * PI + (PI * m) / 5
                const p: Point[] = []
                for (let k = 0; k <= 43; k++) p.push(point(t + (PI * k) / 215, rad, j * 0.062))
                if (j > 21 && j % 3) continue
                g.path(p, mix(c, core, (j > 19 ? 0.75 : 0.34) * r.unit() + j * 0.004), j > 21 ? 0.48 : 0.91)
            }
        }
        for (let i = 0; i < 4100; i++) {
            const rad = 65 + 104 * r.unit() ** 2,
                t = (1 - face) * PI + r.unit() * PI
            const [u, v] = point(t, rad, r.int(-6, 8))
            g.shade(u, v, r.one([rose, glint, peach]), r.unit() * 0.86)
        }
    }
    g.animate('gravity', x, y, 1, glint)
}

export function ringLights(g: Layer, x: number, y: number, t: number) {
    for (let j = 0; j < 31; j++) {
        const v = t * (0.45 + 0.23 * cos(j * 15)) + 17.1 * j,
            u = cos(v) * (87 + 34 * sin(j * 7))
        if (sin(v) < 0) continue
        const dx = x + u,
            dy = y + sin(v) * (15 + 5 * sin(j * 7)) - u * 0.176 - Math.exp(-(u * u) / 2680) * 7
        g.line(dx, dy, dx + sin(v) * 6, dy - 1.03 - cos(v) * 0.8, j % 4 ? peach : glint, 0.64)
        if (j % 4 === 0) g.glow(dx, dy, 6, peach, 0.79)
    }
}
