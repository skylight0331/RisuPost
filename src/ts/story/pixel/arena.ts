import { Artwork, Layer, W, H, PI, sin, cos, mix, abs, type Point } from './paints'
import { material, arch } from './masonry'
import { flame } from './grove'
import { arc, turned } from './lathe'
import { timber } from './surface'

const eye = 131
const scale = (q: number) => 1 / (0.4 + 0.6 * cos(q))
const wall = (q: number, y: number): Point => [256 + 180 * sin(q) * scale(q), eye + (y - eye) * scale(q)]
const red = 0xa92830,
    gilt = 0xe9aa58
function band(g: Layer, y: number, h: number, c: number) {
    for (let j = -27; j < 27; j++) {
        const l = j * 0.05,
            u = l + 0.05
        g.poly([wall(l, y), wall(u, y), wall(u, y + h), wall(l, y + h)], c)
    }
}
function spectator(a: Artwork, x: number, y: number, s: number) {
    const { back: g, rng: r, p } = a,
        m = material(a)
    const tunic = mix(r.one([red, 0xf0dfc9, 0xc78146, 0x696978, 0x374e57, 0xac4049, 0x5c3046]), m.dark, 0.42)
    const face = mix(r.one([0xd99562, 0x875236, 0xe5c89e]), p.shade, 0.33)
    const sway = r.int(-1, 1) * s * 0.54
    const h = y - r.int(3, 5) * s
    const u = x + sway
    g.oval(x, y, 2.8 * s, 0.84 * s, m.dark)
    g.poly(
        [
            [u - 1.41 * s, h],
            [u + 1.56 * s, h],
            [x + 2.21 * s, y],
            [x - 2.3 * s, y]
        ],
        tunic
    )
    g.line(u - 1.14 * s, h, x - 1.83 * s, y, mix(tunic, m.lit, 0.34), 0.66 * s)
    g.oval(u, h - s, 1.34 * s, 1.5 * s, face)
    g.oval(u - 0.13 * s, h - 1.86 * s, 1.54 * s, 0.89 * s, r.one([p.dark, m.dark, m.seam, m.lit]))
    g.rect(u - 0.74 * s, h - 1.27 * s, 1.08 * s, 0.44 * s, m.dark)
    if (r.unit() < 0.43) {
        const d = r.unit() < 0.5 ? -1 : 1
        g.path(
            [
                [u + d * s, h + s],
                [u + d * 2.3 * s, h - 0.31 * s],
                [u + d * 2.9 * s, h - 2.6 * s]
            ],
            face,
            0.84 * s
        )
    }
}
export function banner(g: Layer, x: number, y: number, w: number, h: number, body = red) {
    const tip = y + h
    for (let k = 0; k < 30; k++) {
        const t = k / 30,
            c = mix(body, 0x290f2b, 0.07 + 0.47 * (0.5 + 0.5 * sin(4 * t * PI + 2.2)))
        g.rect(x + (t - 0.5) * w, y, w / 30 + 0.09, h * (1 - 0.27 * abs(t - 0.5) * 2), c)
    }
    g.path(
        [
            [x - w * 0.41, y],
            [x - w * 0.41, tip - h * 0.27],
            [x, tip - h * 0.048],
            [x + w * 0.41, tip - h * 0.27],
            [x + w * 0.41, y]
        ],
        gilt,
        0.71
    )
    const mid = y + h * 0.39
    for (let j = 0; j < 8; j++) {
        const q = j * 0.785
        g.line(x, mid, x + cos(q) * w * 0.31, mid + sin(q) * w * 0.31, gilt, 0.079 * w)
    }
    g.oval(x, mid, w * 0.178, w * 0.178, 0xffd76c)
}
export function arena(a: Artwork) {
    const { p, back: g, front: f, rng: r } = a,
        m = material(a)
    const sand = mix(m.lit, 0xe6ac69, 0.33)
    g.fade(0, 156, W, H - 156, sand, mix(sand, m.seam, 0.46))
    band(g, 42, 127, m.seam)
    for (let i = -8; i <= 8; i++) {
        const q = i * 0.17,
            s = scale(q),
            [x, y] = wall(q, 79)
        g.poly(
            [wall(q - 0.085, 44), wall(q + 0.085, 44), wall(q + 0.085, 81), wall(q - 0.085, 81)],
            mix(m.body, m.seam, r.unit() * 0.5)
        )
        arch(g, x, y, 10.34 * s, 26 * s, 3.2 * s, m.lit, m.lit, m.dark, m.dark)
        if (i % 2 === 0) {
            const [u, v] = wall(q, 41)
            g.rect(u - 1, v - 19 * s, 1.43 * s, 20 * s, p.dark)
            g.animate('flag', u, v - 18 * s, 16 * s, i % 4 ? red : 0x395597)
        }
    }
    for (const v of [41, 47, 79, 86, 109, 134]) {
        band(g, v, 4, m.dark)
        band(g, v, 2.48, m.body)
        band(g, v, 0.93, m.lit)
    }
    for (let j = 0; j < 8; j++) {
        const v = 88 + j * 5.93
        band(g, v - 3, 6.8, m.dark)
        band(g, v, 1.3, m.body)
        for (let k = -46; k <= 46; k++) {
            const angle = k * 0.027 + (j % 2) * 0.012
            if (abs(k % 16) < 2 || r.unit() < (j % 3 === 2 ? 0.19 : 0.12)) continue
            const [x, y] = wall(angle, v + 0.23)
            spectator(a, x, y, scale(angle) * (0.74 + j * 0.033))
        }
    }
    for (let j = -3; j <= 3; j++) {
        const q = j * 0.432
        for (let i = 0; i < 16; i++) {
            const v = 84 + i * 3.17,
                h = 0.032 + i * 0.00066
            g.poly([wall(q - h, v), wall(q + h, v), wall(q + h, v + 4), wall(q - h, v + 4)], m.seam)
            g.line(...wall(q - h, v), ...wall(q + h, v), m.lit, 0.98)
        }
    }
    band(g, 133, 37, m.body)
    for (let i = 0; i < 6; i++) {
        const y = 134 + 6 * i
        band(g, y, 1, m.seam)
        for (let j = -19; j < 20; j++) {
            const q = (j + (i % 2) * 0.5) * 0.072
            g.line(...wall(q, y), ...wall(q, y + 6), m.seam, 0.64)
        }
    }
    for (const j of [133, 162, 166]) {
        band(g, j, 3.61, m.seam)
        band(g, j, 1, m.lit)
    }
    for (let j = -5; j <= 5; j++) {
        const q = j * 0.23
        if (j === 0) continue
        const [x, y] = wall(q, 131)
        banner(g, x, y, 12.16 * scale(q), 26 * scale(q), j % 3 ? red : 0x375986)
    }
    for (const y of [193, 195, 226, 227])
        arc(g, 256, 227, 228, y === 193 || y === 195 ? 32 : 51, y % 2 ? m.lit : m.body, 0, 2 * PI, 1)
    g.flecks(r, 0, 173, W, 82, 1850, m.seam, 0.31, 4)
    g.oval(256, 172, 52, 3, m.seam)
    g.rect(224, 110, 64, 59, m.seam)
    arch(g, 256, 170, 22, 54, 7, m.body, m.lit, m.dark, p.ink)
    for (let j = 0; j < 10; j++) {
        const x = 236.5 + 4.29 * j
        const y = 140 - Math.sqrt(22 * 22 - (x - 256) ** 2)
        timber(a, g, x, y, 2.23, 166 - y, m.dark)
        g.poly(
            [
                [x, 165],
                [x + 2.11, 165],
                [x + 1, 170]
            ],
            m.dark
        )
    }
    for (const y of [143, 154]) g.rect(235, y, 42, 2, m.dark)
    g.rect(220, 107, 72, 6, m.body)
    g.span(220, 107, 72, m.lit)
    g.oval(256, 111, 10.72, 10.72, m.dark)
    g.ring(256, 111, 9, gilt, 1.65)
    for (let j = 0; j < 12; j++) {
        const q = (PI * j) / 6
        g.line(256, 111, 256 + cos(q) * 7, 111 + sin(q) * 7, gilt, 0.95)
    }
    for (const d of [-1, 1]) {
        const x = 256 + 33 * d
        for (const u of [x, x + d * 19]) {
            g.rect(u, 108, 2, 64, m.dark)
            g.span(u - 2, 107, 6, m.lit)
        }
        banner(g, x + d * 10, 110, 17, 46)
        for (const u of [x, 256 + 177 * d]) {
            const y = u === x ? 167 : 220,
                k = u === x ? 0.77 : 1.65
            g.oval(u, y, 14 * k, 2.14 * k, m.seam)
            turned(
                g,
                u,
                y - 28 * k,
                [
                    [0, 4 * k],
                    [7 * k, 2.81 * k],
                    [22 * k, 4 * k],
                    [26 * k, 10 * k],
                    [30 * k, 10 * k]
                ],
                m.body,
                m.dark,
                m.lit
            )
            turned(
                g,
                u,
                y - 36 * k,
                [
                    [0, 11 * k],
                    [3 * k, 10 * k, 0.46],
                    [9 * k, 5 * k]
                ],
                m.seam,
                p.ink,
                gilt
            )
            flame(g, u, y - 36 * k, k)
        }
    }
    for (let j = 0; j < 20; j++) {
        const th = j * PI * 0.1
        const point = (q: number, s: number): Point => [256 + cos(q) * s, 225 + sin(q) * s * 0.28]
        f.poly([point(th - 0.1, 16), point(th, 47), point(th + 0.1, 16)], mix(sand, m.lit, 0.5))
    }
    arc(f, 256, 225, 51, 14, m.lit, 0, PI * 2, 0.78)
    arc(f, 256, 225, 16, 4.4, m.body, 0, PI * 2, 0.86)
    f.flecks(r, 198, 211, 105, 29, 166, m.seam, 0.21, 3)
}
