import { type Artwork, type Point, PI, W, cos, sin, max, abs, mix, round } from './paints'
import { arch, material, turret } from './masonry'
import { ashlar, lip, metal } from './surface'
import { leaves, tuft } from './grove'

export function palace(a: Artwork) {
    const { p, back: g, horizon: y, rng: r } = a
    const { body, seam, lit, dark, cap, roof } = material(a)
    for (let k = 0; k < 3; k++) {
        const x = 256 + (k === 1 ? -1 : k === 2 ? 1 : 0) * 133
        const h = k ? 34 : 53,
            w = k ? 136 : 158,
            top = y - h
        ashlar(g, x - w * 0.5, top, w, h, body, seam, lit, 5)
        g.poly(
            [
                [x - w * 0.5, top],
                [x - w * 0.39, top - 17],
                [x + w * 0.39, top - 17],
                [x + w * 0.5, top]
            ],
            roof
        )
        for (let i = -9; i <= 9; i++) {
            const u = x + (w * 0.5 * i) / 10
            g.line(x + (u - x) * 0.8, top - 16, u, top, cap, 0.61)
            if (i % 3 === 0 && abs(i) < 9) {
                g.rect(u - 3, top - 12, 6, 8, body)
                g.rect(u - 1.5, top - 11, 3, 6, p.ink)
                g.poly(
                    [
                        [u - 5, top - 12],
                        [u, top - 15],
                        [u + 5, top - 12]
                    ],
                    seam
                )
                g.line(u - 5, top - 12, u, top - 15, lit, 0.69)
            }
        }
        g.rect(x - w * 0.52, top - 2, w * 1.04, 5, dark)
        g.rect(x - w * 0.53, top - 4, w * 1.06, 3, lit)
        for (let j = -4; j <= 4; j++) {
            const u = x + j * (k ? 14 : 16)
            arch(g, u, y - 3, 4, 20, 2, body, lit, dark, p.ink)
            if (!k) {
                const v = y - 43
                g.rect(u - 3.9, v, 8, 13, dark)
                g.rect(u - 3.2, v + 0.61, 6.42, 11.3, j % 3 === 0 ? p.gold : p.stone)
                g.line(u, v, u, v + 13, dark, 0.78)
                g.line(u - 4, v + 5, u + 4, v + 5, dark, 0.76)
                g.rect(u - 5, v - 1, 10, 1.4, lit)
                g.rect(u - 4.7, v + 13, 9.4, 1.89, lit)
            }
            g.line(u + 6, y - 3, u + 6, top + 4, lit, 1.14)
            g.line(u + 7, y - 3, u + 7, top + 4, seam, 0.81)
        }
        if (!k) {
            g.poly(
                [
                    [x - 44, top - 3],
                    [x, top - 23],
                    [x + 44, top - 3]
                ],
                dark
            )
            g.poly(
                [
                    [x - 37, top - 4],
                    [x, top - 21],
                    [x + 37, top - 4]
                ],
                body
            )
            g.path(
                [
                    [x - 44, top - 4],
                    [x, top - 24],
                    [x + 44, top - 4]
                ],
                lit,
                1.81
            )
            g.oval(x, top - 11, 5.73, 5.73, roof)
            g.ring(x, top - 11, 5.84, lit, 1.13)
            g.path(
                [
                    [x - 2, top - 13],
                    [x, top - 11],
                    [x, top - 14]
                ],
                p.gold,
                0.57
            )
        }
    }
    for (const x of [47, 174, 338, 465]) turret(a, g, x, y, 15, 54, 'dome')
    const c = leaves(a)
    for (let i = 0; i < 91; i++) {
        const x = r.int(0, W)
        tuft(g, r, x, y + 4, r.int(3, 8), c)
    }
    ashlar(g, 0, y + 3, W, 5, body, seam, lit, 4)
    lip(a, g, 0, y + 1, W, 2)
}
export function fountain(a: Artwork, x: number, y: number) {
    const { p, front: g, rng: r } = a
    const stone = mix(p.shade, p.glass, 0.61),
        rim = mix(stone, p.sun, 0.69)
    const dark = mix(p.ink, stone, 0.34),
        gold = mix(p.stone, p.gold, 0.64)
    const blue = mix(p.air, p.mint, 0.23)
    const basin = (v: number, w: number, depth: number, flat = false) => {
        const minor = 0.191 * w
        g.oval(x, v + depth, w * (flat ? 1 : 0.64), minor, dark)
        for (let j = 0; j < depth; j++) {
            const t = j / depth
            const radius = w * (flat ? 1 : 0.62 + 0.38 * sin(t * 1.61))
            g.oval(x, v + depth - j, radius, minor, mix(dark, stone, t * 0.82))
        }
        const point = (phi: number, d: number): Point => [
            x + (w - (flat ? 0 : w * 0.36 * d)) * cos(phi),
            v + sin(phi) * minor + d * depth
        ]
        const count = round(w * 0.87)
        for (let i = 0; i < count; i++) {
            const phi = (i * PI) / count
            g.line(...point(phi, 0), ...point(phi, 1), mix(stone, i % 4 ? dark : rim, 0.47), flat ? 0.67 : 1.18)
        }
        g.oval(x, v, w + 0.8, minor, rim)
        g.oval(x, v - 0.62, w - 1.74, minor * 0.82, dark)
        g.oval(x, v, w - 2.81, minor * 0.71, blue)
        for (let i = 0; i < w * 1.14; i++) {
            const phi = r.unit() * PI * 2,
                q = r.unit() * 0.76
            const u = x + w * q * cos(phi),
                z = v + minor * 0.84 * q * sin(phi)
            const col = mix(blue, r.one([p.glass, p.ink, p.sun]), r.unit() * 0.57)
            g.line(u, z, u + r.unit() * w * 0.064, z, col, 0.53)
        }
    }
    const stem = (v: number, w: number, h: number) => {
        metal(a, g, x - w * 0.56, v - h, w * 1.12, h, stone)
        for (let i = 0; i < 6; i++) {
            const u = x + w * (i / 6 - 0.44)
            g.line(u, v - h * 0.89, u, v - h * 0.12, i % 2 ? rim : dark, max(0.39, w * 0.092))
        }
        for (const q of [0, 0.13, 0.87, 1]) {
            g.oval(x, v - h * q, w * (q === 0 || q === 1 ? 1.17 : 0.83), w * 0.33, dark)
            g.oval(x, v - h * q - 1.31, w * (q === 0 || q === 1 ? 1.17 : 0.83), w * 0.31, q === 0.87 ? gold : stone)
            g.line(x - w * 0.71, v - h * q - 1.93, x + w * 0.79, v - h * q - 1.93, rim, 0.71)
        }
    }
    basin(y, 98, 9, true)
    stem(y + 1, 12, 27)
    basin(y - 33, 42, 9)
    stem(y - 33, 7, 23)
    basin(y - 62, 24, 8)
    stem(y - 62, 4.4, 12)
    g.oval(x, y - 78, 2.74, 3.28, gold)
    g.oval(x - 1.14, y - 79, 0.89, 1.16, rim)
    for (const [u, v, w, h] of [
        [x, y - 78, 18, 16],
        [x, y - 65, 32, 32],
        [x, y - 37, 64, 36]
    ]) {
        for (const d of [-1, 1]) {
            const start = u + (h === 16 ? 0 : h === 32 ? d * 12 : d * 26)
            const reach = w - (start - u) * d
            const height = h === 16 ? 27 : h === 32 ? 12 : 7
            const pos = (t: number): Point => [start + d * t * reach, v + t * (h + height * 1.8) * t - 1.8 * height * t]
            for (let j = 0; j < 24; j++) {
                g.line(...pos(j / 24), ...pos((j + 1) / 24), mix(blue, p.sun, 0.56), 1.32)
                const [xx, yy] = pos(j / 24)
                g.line(xx, yy, xx + 0.34, yy + 0.47, p.sun, 0.59)
            }
            const [xx, yy] = pos(1)
            g.oval(xx, yy, 5.9, 1.32, p.sun)
            g.oval(xx, yy, 4.3, 0.79, p.glass)
            g.animate('jet', start, v, d * reach, p.glass, h)
        }
    }
    for (const [v, w, h] of [
        [y - 62, 23, 29],
        [y - 33, 41, 34]
    ]) {
        for (const side of [-1, 1]) {
            const u = x + side * w
            for (let i = 0; i < 8; i++) {
                const dx = side * r.unit() * 7.3
                g.line(u + dx * 0.14, v + 2, u + dx, v + h, mix(p.glass, blue, r.unit()), 0.67)
            }
            g.animate('fall', u - 4, v + 1, 8, p.sun, h)
            g.oval(u, v + h, 6, 1.21, p.glass)
        }
    }
}
