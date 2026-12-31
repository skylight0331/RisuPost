import { type Artwork, type Layer, type Point, W, mix, abs, min, max, PI, sin, cos, clip } from './paints'
import { hedge, leaves, palm, pine, tuft } from './grove'
import { plaster, ashlar } from './surface'

// Fractures follow the same top edge as the cliff. A forward-facing
// column can catch the light on its cap and still be dark at sea level.
export function crag(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, c: number, ice = false) {
    const { p, rng: r } = a
    const key = ice ? mix(0xbaf4ff, p.glass, 0.54) : p.lit
    const rim = mix(c, ice ? p.sun : key, ice ? 0.61 : 0.32 + p.light * 0.17)
    const shade = mix(c, ice ? p.sky : p.ink, ice ? 0.68 : 0.59)
    const seam = mix(c, ice ? p.dark : p.ink, 0.52)
    const x0 = x - w * 0.5,
        x1 = x + w * 0.51
    const peak = y - h,
        tilt = (r.unit() - 0.5) * w * 0.41
    const tall = h > w * 1.09
    const lip = tall ? 0.052 : 0.15
    const flake = clip(0.39 + 0.56 * sin(x * 2.6 + h * 1.55), 0.04, 1)
    const cap = ice ? 0.36 + 0.48 * flake : clip(18 / h, 0.16, 1) * flake
    const ridge: Point[] = [
        [x0 + w * 0.068, peak + h * (tall ? 0.34 * cap : 0.24 + 0.44 * flake)],
        [x + tilt - w * 0.22, peak + h * (0.003 + r.unit() * 0.15) * cap],
        [x + tilt + w * 0.13, peak],
        [x1 - w * 0.16, peak + h * (0.11 + r.unit() * 0.25) * cap],
        [x1 - w * 0.033, peak + h * (tall ? 0.42 * cap : 0.26 + 0.28 * flake)]
    ]
    const base = (i: number) => x0 + [0, 0.196, 0.55, 0.92, 1][i] * w
    const ledge = ridge.map(([u, v], i): Point => [u + w * [0, 0.09, -0.1, 0.02, 0][i], v + lip * h * (0.4 + r.unit())])
    g.poly([[x0, y], ...ridge, [x1, y]], shade)
    g.poly([...ridge, ...ledge.slice().reverse()], rim)
    g.poly([ridge[2], ridge[3], ridge[4], ledge[4], ledge[2]], mix(rim, c, 0.47))
    for (let i = 0; i < 4; i++) {
        const b = base(i),
            e = base(i + 1),
            [u, v] = ledge[i]
        const [x2, y2] = ledge[i + 1],
            side = i === 1 || i === 0
        const light = side
            ? mix(c, key, (ice ? 0.28 : 0.21) * (i === 0 ? 0.36 : 1))
            : mix(c, shade, 0.15 + r.unit() * 0.71)
        g.poly(
            [
                [u, v],
                [x2, y2],
                [e, y],
                [b, y]
            ],
            light
        )
        if (w < 6) continue
        const at = (l: number, t: number): Point => [
            u + (x2 - u) * l + (b + (e - b) * l - u - (x2 - u) * l) * t,
            (v + (y2 - v) * l) * (1 - t) + y * t
        ]
        for (let j = 0; j < 4; j++) {
            const u0 = r.unit() * 0.8,
                t = r.unit() * 0.74
            const color = mix(light, j % 3 === 0 ? rim : shade, r.unit() * 0.39)
            g.poly([at(u0, t), at(u0 + 0.08, t + 0.043), at(u0 + 0.137, 1), at(u0 - 0.018, 1)], color)
        }
        if (h > 9) {
            const t = 0.25 + r.unit() * 0.46
            const cut = [at(0, 0.02), at(0.035, t * 0.68), at(0.22, t), at(0.14, t + 0.1), at(0.2, 1)]
            g.path(cut, mix(light, seam, 0.77), min(0.84, w * 0.032))
            if (i % 2) g.line(...at(0.054, 0.04), ...at(0.104, t * 0.66), mix(light, rim, 0.52), 0.5)
            g.line(...at(0.067, 0.01), ...at(0.72, 0.02), mix(light, rim, 0.53), 0.51)
            for (let j = 0; j < min(12, max(1, (w * h) / 115)); j++) {
                const t = r.unit(),
                    q = r.unit() * 0.7
                const [a0, b0] = at(q, t)
                if (r.unit() < 0.4) g.line(a0, b0, ...at(q + 0.32, t + 0.015), mix(light, seam, 0.4), 0.38)
                else g.line(a0, b0, ...at(q + 0.024, min(1, t + 0.11)), mix(light, rim, 0.19), 0.46)
            }
        }
    }
    g.path(ridge, mix(rim, key, ice ? 0.49 : 0.22), 0.4 + 0.36 * flake)
    g.line(x - w * 0.44, y, x + w * 0.468, y, seam, 0.71)
}
function tower(a: Artwork, x: number, b: number) {
    const { p, back: g, rng: r } = a
    const ivory = mix(p.glass, 0xfff9e0, p.light * 0.81)
    const tile = mix(p.dark, 0xbe3939, 0.41 + 0.46 * p.light)
    const brass = mix(p.stone, p.gold, 0.44)
    const slate = mix(p.dark, p.stone, 0.21)
    const beam = mix(p.sun, 0xfffde7, 0.43)
    // Attached keeper's house and its separate shadowed gable.
    const u = x + 15,
        y = b - 2
    g.rect(u + 14, y - 32, 4.5, 19, p.shade)
    g.rect(u + 13, y - 32, 6.7, 2, slate)
    plaster(a, g, u, y - 15, 29, 16, ivory)
    g.poly(
        [
            [u + 28, y - 14],
            [u + 37, y - 27],
            [u + 46, y - 14],
            [u + 46, y + 1],
            [u + 28, y + 1]
        ],
        mix(ivory, p.shade, 0.52)
    )
    g.poly(
        [
            [u - 4, y - 14],
            [u + 4, y - 27],
            [u + 37, y - 27],
            [u + 29, y - 14]
        ],
        tile
    )
    for (let i = 0; i < 6; i++) {
        const v = y - 26 + i * 2.15,
            t = u + 4 - i * 1.41
        g.span(t, v, 32, mix(tile, p.dark, 0.29))
        for (let j = 0; j < 10; j++) g.line(t + j * 3.26, v, t + j * 3.26 - 1.4, v + 2, mix(tile, p.lit, 0.34), 0.33)
    }
    g.path(
        [
            [u - 4, y - 14],
            [u + 26, y - 14],
            [u + 37, y - 27],
            [u + 47, y - 14]
        ],
        p.dark,
        1.66
    )
    g.line(u + 28, y - 14, u + 37, y - 27, ivory, 0.72)
    g.rect(u, y - 14, 27, 2, mix(ivory, p.dark, 0.43))
    for (const v of [u + 4, u + 16, u + 34]) {
        g.rect(v - 1, y - 11, 7, 9, p.shade)
        g.rect(v, y - 10, 5, 7, p.night ? p.gold : slate)
        g.span(v, y - 9, 5, p.night ? p.sun : p.glass)
        g.rect(v + 2, y - 10, 0.61, 7, brass)
        g.span(v, y - 7, 5, brass)
        g.span(v - 1.4, y - 2, 8, ivory)
        if (p.night) g.glow(v + 2, y - 7, 12, p.gold, 0.35)
    }
    g.oval(u + 37, y - 17, 2.76, 2.76, p.dark)
    g.oval(u + 37, y - 17, 1.93, 1.93, brass)
    g.rect(u - 1, y, 50, 3, p.dark)
    const h = 64,
        top = b - h
    for (let i = 0; i <= h; i++) {
        const w = 16.5 - i * 0.086
        const red = (i > 17 && i < 31) || (i > 43 && i < 54)
        const wall = red ? tile : ivory
        const v = b - i
        g.span(x - w, v, w * 2, mix(wall, p.ink, 0.44))
        for (let j = 0; j < 14; j++) {
            const t = j / 14,
                lo = x + w * (2 * t - 1)
            const k = clip(0.55 * (sin((t - 0.52) * PI) + 0.67))
            let c = mix(wall, p.shade, k * 0.8 + 0.023 * r.unit())
            if (i > 58) c = mix(c, p.dark, 0.49)
            if (i % 4 === 1) c = mix(c, p.shade, 0.104)
            if (j === 1 || j === 2) c = mix(c, p.sun, 0.16)
            if (j === 13) c = mix(c, p.fog, 0.22)
            g.span(lo, v, w * 0.15, c)
            if (i % 4 === 1 && j % 4 === ((i >> 2) % 2) * 2) g.rect(lo, v, 0.25, 3.61, mix(c, p.ink, 0.21))
        }
    }
    for (let i = 0; i < 180; i++) {
        const yy = r.int(1, 56)
        g.shade(x + r.int(-11, 11), b - yy, r.one([p.dark, ivory]), 0.16 * r.unit())
    }
    for (const dy of [12, 26, 40, 54]) {
        const u = x - 3 + dy * 0.061,
            v = b - dy
        g.oval(u, v - 1, 2.69, 2.55, p.shade)
        g.rect(u - 2.69, v - 1, 5.38, 4.91, p.shade)
        g.rect(u - 1.71, v - 1, 3.4, 4.11, p.ink)
        g.rect(u - 1.11, v - 1, 0.74, 2.76, p.night ? p.hot : p.glass)
        g.rect(u - 3.24, v + 3.29, 6.68, 1.14, ivory)
        g.span(u - 2.5, v + 4.49, 5.74, slate)
    }
    g.rect(x - 18, b - 4, 36, 6, p.shade)
    ashlar(g, x - 18, b - 4, 36, 6, p.shade, p.dark, p.stone, 3)
    g.span(x - 18, b - 4, 36, ivory)
    for (let i = -3; i <= 3; i++) g.line(x + 3.38 * i, top + 7, x + 4.7 * i, top + 1, p.shade, 2.26)
    for (let i = 0; i < 3; i++) g.oval(x, top - i, 16 + i * 1.11, 2.16, i === 2 ? tile : p.ink)
    // Fresnel lantern with a faceted glazing cage and exterior service deck.
    g.rect(x - 9, top - 19, 18, 18, slate)
    g.fade(x - 8, top - 17, 16, 13, brass, p.glass)
    g.oval(x, top - 11, 5.11, 6.21, beam)
    for (let j = 0; j < 9; j++) g.rect(x - 4, top - 15 + j, 8, 0.39, mix(p.gold, beam, 0.48))
    for (let k = -2; k <= 2; k++) g.line(x + 4.5 * k, top - 18, x + 4.5 * k, top - 3, p.dark, 0.78)
    for (let k = 0; k < 4; k++) g.line(x - 8.64 + 4.42 * k, top - 16, x - 6.14 + 4.42 * k, top - 12, ivory, 0.45)
    g.oval(x, top - 19.5, 11, 6.4, tile)
    g.poly(
        [
            [x - 11, top - 19],
            [x - 1.4, top - 29],
            [x + 2, top - 29],
            [x + 11, top - 19]
        ],
        tile
    )
    g.poly(
        [
            [x + 1, top - 28],
            [x + 10, top - 20],
            [x + 4, top - 20]
        ],
        slate
    )
    g.line(x - 9, top - 20, x - 2, top - 27, brass, 0.81)
    g.rect(x - 12, top - 20, 24, 2, p.dark)
    g.rect(x - 1.82, top - 30, 3.6, 3, slate)
    g.line(x, top - 36, x, top - 28, p.dark, 1.13)
    g.oval(x + 0.5, top - 35, 1.21, 1.21, brass)
    g.line(x - 3.25, top - 32, x + 3.75, top - 32, slate, 0.74)
    for (let k = -5; k <= 5; k++) {
        const t = k / 5
        g.line(x + t * 17, top - 8.33 + 1.34 * t * t, x + t * 17, top - 2 + p.light * 0.35, slate, 0.91)
    }
    for (let j = 0; j < 2; j++) {
        for (let k = -4; k <= 3; k++) {
            g.line(
                x + k * 4.29,
                top - 8.13 + (k / 4) ** 2 * 1.34 + j * 3.28,
                x + (k + 1) * 4.29,
                top - 8.13 + ((k + 1) / 4) ** 2 * 1.34 + j * 3.28,
                p.ink,
                0.89
            )
        }
    }
    g.glow(x, top - 11, 21, beam, p.night ? 0.76 : 0.29)
    g.animate('beacon', x, top - 11, 213, beam)
}

export function headland(a: Artwork) {
    const { back: g, horizon: y, rng: r, p } = a
    const ice = a.is('glacier'),
        lamp = a.is('lighthouse'),
        tropical = a.is('lagoon', 'islet')
    const body = ice ? mix(p.air, 0x87d2e1, p.light * 0.78) : mix(p.shade, p.stone, 0.19)
    const x = lamp ? 325 : a.is('cliff-sea') ? 322 : a.is('coast') ? 418 : ice ? 286 : 306
    const ground = y - (lamp ? 24 : 30)
    if (lamp) {
        for (let i = 0; i < 60; i++) {
            const u = r.int(22, 161),
                ht = r.int(3, 11) + 9 * (1 - abs(u - 109) / 85)
            crag(a, g, u, y, r.int(10, 25), ht, mix(p.fog, p.shade, 0.23))
        }
        g.poly(
            [
                [x - 89, y],
                [x - 55, ground + 2],
                [x - 18, ground - 5],
                [x + 49, ground - 6],
                [x + 164, y]
            ],
            body
        )
        hedge(a, g, ground + 1, x - 41, x + 80, 7)
        tower(a, x, ground - 1)
        for (let j = -5; j < 9; j++) {
            const u = x + j * 10,
                b = ground + 6 + max(0, -j - 2) * 3 + max(0, j - 4) * 2
            g.rect(u, b - 9, 1.21, 8, p.dark)
            g.line(u, b - 7, u + 10, b - 7 + (j < -2 ? -3 : j > 3 ? 2 : 0), p.ink, 0.68)
        }
    }
    const top = (q: number) => {
        if (lamp) return max(0, 23 - max(0, -q - 32) * 0.41 - max(0, q - 48) * 0.28)
        if (ice) return max(0, 64 + 19 * cos(q / 9) + 15 * sin(q / 12) - abs(q) * 0.27)
        if (tropical) return max(0, 16 + 5 * cos(q / 15) - abs(q) * 0.126)
        if (a.is('cliff-sea')) return max(0, 49 + 19 * sin(q / 26) + cos(q / 15) * 6 + q * 0.29)
        return max(0, 51 + 13 * sin(q / 23) + q * 0.42)
    }
    if (!lamp)
        for (let j = -14; j <= 16; j++) {
            const u = x + 13 * j,
                ht = top(u - x)
            if (ht < 3) continue
            const h = ht * (ice ? 1.21 : 1.06) + r.int(0, ice ? 15 : 6)
            crag(a, g, u, y, r.int(22, 45), h, body, ice)
            if (!ice && !tropical && ht > 24) {
                if (r.unit() < 0.39) pine(a, g, u + 2, y - h + 6, r.int(8, 19), mix(p.fog, p.shade, 0.7))
                tuft(g, r, u - 3, y - h + 3, r.int(4, 9), leaves(a), -1)
            }
        }
    for (let u = x - 206; u < x + 224;) {
        const w = r.int(7, ice ? 26 : 17)
        u += w * 0.74
        const ht = top(u - x)
        if (ht < 1) continue
        const c = mix(body, ice ? p.glass : p.dark, r.unit() * 0.36)
        const h = ht * (ice ? 0.82 : 0.91) + r.int(-1, lamp ? 2 : 5)
        crag(a, g, u, y + 1, w, h, c, ice)
        if (!ice && !lamp && !tropical && ht > 23 && sin(u * 0.064) > 0.2)
            tuft(g, r, u - 1, y - h + 2, r.int(3, 7), leaves(a), 1)
    }
    if (tropical) {
        hedge(a, g, y - 16, x - 59, x + 49, 8)
        for (let i = 0; i < 6; i++) palm(a, g, x - 43 + i * 16 + r.int(-3, 4), y - r.int(11, 21), r.int(27, 62))
        if (a.is('lagoon'))
            for (let u = -30; u < 116; u += 9) {
                const h = max(4, 67 - u * 0.51 + sin(u * 0.14) * 8)
                crag(a, g, u, y, 23, h, p.shade)
                tuft(g, r, u, y - h + 4, 11, leaves(a), 1)
            }
    }
    const n = ice ? 46 : 32
    for (let i = 0; i < n; i++) {
        const u = x + r.int(-129, 175)
        if (top(u - x) <= 1 && r.unit() < 0.81) continue
        const w = r.int(4, 22)
        crag(a, g, u, y, w, r.int(3, 11), ice ? mix(body, p.sky, r.unit() * 0.63) : p.dark, ice)
    }
}
export function surf(a: Artwork) {
    const { front: g, p, horizon: y, rng: r } = a
    const ice = a.is('glacier')
    const foam = mix(0xfffeed, p.air, 0.87 - p.light * 0.58)
    for (let i = 0; i < (ice ? 66 : 31); i++) {
        const x = r.int(0, W),
            d = r.unit() ** 2
        const v = y + 3 + d * (ice ? 108 : 37)
        if (!ice && x < (a.is('lighthouse') ? 217 : 181) && r.unit() > 0.24) continue
        const w = r.int(3, 15) * (1 + d * (ice ? 3 : 1))
        const c = ice ? mix(p.fog, p.glass, 0.16 + d * 0.44) : mix(p.ink, p.shade, 0.8 - d * 0.6)
        g.oval(x + 2, v + 1, w * 0.78, w * 0.094, mix(c, p.dark, 0.43))
        crag(a, g, x, v, w, w * (ice ? 0.16 + r.unit() * 0.39 : 0.38), c, ice)
        if (ice) {
            g.line(x - w * 0.43, v - w * 0.074, x + w * 0.39, v - w * 0.13, p.glass, 0.89)
        }
        for (let j = 0; j < 8; j++) {
            const q = r.unit() - 0.52
            const u = x + w * q * 2.18
            const t = v + abs(q) * -5 + r.unit() * 3
            g.line(u, t, u + r.int(1, 7), t - 0.26, mix(foam, p.fog, r.unit() * 0.72), 0.63)
        }
    }
    if (a.is('cliff-sea')) {
        for (let u = 0; u <= 157; u += 17) {
            const ht = 131 - u * 0.69 + sin(u * 0.12) * 7
            crag(a, g, u, 211, 46, ht, p.shade)
            tuft(g, r, u - 6, 219 - ht, 14, leaves(a), 1)
        }
        for (let i = 0; i < 35; i++) {
            const u = r.int(37, 172),
                v = 217 - r.int(0, 6)
            crag(a, g, u, v, 17 + r.int(0, 21), r.int(11, 29), p.dark)
        }
    }
    if (a.is('lighthouse', 'cliff-sea', 'coast')) g.animate('bird', a.is('coast') ? 366 : 300, 76, 4, p.shade)
}
