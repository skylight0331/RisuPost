import { type Artwork, type Layer, type Point, W, H, PI, cos, sin, mix, abs, max, min, clip } from './paints'
import { View } from './perspective'
import { type as letters } from './architecture'
import { metal, lip } from './surface'
import { rivet } from './props'

// Each module is a tilted rectangle, with the clamps and bus bars projected
// on that same plane. Near and far rows share the maintenance aisle.
export function solarRoof(a: Artwork) {
    const { front: g, p } = a
    const v = new View(184, 77, 195, 220)
    const frame = mix(p.stone, p.glass, 0.69)
    const line = mix(p.stone, 0xabcbdf, 0.24 + p.light * 0.41)
    const walk = 241
    g.fade(0, 157, W, H - 157, p.stone, p.shade)
    for (let x = 0; x < 524; x += 19) {
        g.rect(x, 138, 1.3, 19, p.dark)
        g.span(x - 2, 155, 5, p.ink)
    }
    for (const y of [137, 143, 150]) g.rect(0, y, W, 1, p.dark)
    g.span(0, 136, W, frame)
    metal(a, g, 0, 155, W, 5, p.shade, 26)
    const left = walk - 14,
        right = walk + 14
    g.poly(v.plane(left, right, 195, 0.68, 1.59), frame)
    for (let z = -108; z <= 89; z += 3.6) {
        const s = v.scale(z)
        const base = v.v(195, s)
        for (let i = 0; i < 5; i++)
            g.rect(
                v.u(left + 1.5 + 5.24 * i, s),
                base,
                4.38 * s,
                max(0.45, 0.85 * s),
                mix(p.dark, p.glass, i % 2 ? 0.14 : 0.31)
            )
    }
    for (const x of [left, right]) {
        g.line(...v.point(x, 195, 0.68), ...v.point(x, 195, 1.61), p.dark, 2.25)
        g.line(...v.point(x + 0.19, 195, 0.68), ...v.point(x + 0.19, 195, 1.61), p.glass, 0.97)
    }
    for (const z of [-98, -45, 8, 61]) {
        const far = v.scale(z),
            near = v.scale(z + 36)
        for (let k = -9; k < 9; k++) {
            const x = k < 0 ? left + 35 * k - 5 : right + 35 * k + 6
            const w = 33.5
            const top = 166,
                foot = 186
            const pt = (u: number, t: number): Point => v.point(x + w * u, top + (foot - top) * t, v.scale(z + 36 * t))
            const minX = min(v.u(x, far), v.u(x, near)),
                maxX = max(v.u(x + w, far), v.u(x + w, near))
            if (g.outside((minX + maxX) / 2, (maxX - minX) / 2)) continue
            g.poly(v.plane(x - 2, x + w + 2, 195, far, near), p.ink)
            for (const off of [2.5, w - 3]) {
                const bx = x + off
                for (const s of [far, near]) {
                    g.rect(v.u(bx, s), v.v(s === far ? top : foot, s), 2 * s, (s === far ? 29 : 9) * s, p.shade)
                    g.rect(v.u(bx, s), v.v(s === far ? top : foot, s), 0.7 * s, (s === far ? 29 : 9) * s, line)
                    g.rect(v.u(bx - 2, s), v.v(193, s), 6 * s, 2 * s, p.shade)
                    g.span(v.u(bx - 2, s), v.v(193, s), 5 * s, frame)
                }
                g.line(...v.point(bx, 195, far), ...v.point(bx, foot, near), p.stone, near)
            }
            const low = v.v(foot, near),
                frontX = v.u(x, near)
            g.rect(frontX, low, w * near, 2.7 * near, p.dark)
            g.rect(frontX + 0.3, low, w * near - 1, 1.5 * near, frame)
            const plane = (u: number, t: number, b: number, h: number, c: number) =>
                g.poly([pt(u, t), pt(b, t), pt(b, h), pt(u, h)], c)
            plane(0, 0, 1, 1, line)
            plane(0.022, 0.025, 0.978, 0.975, p.ink)
            const glass = mix(p.dark, 0x244a8a, 0.24 + p.light * 0.58)
            for (let j = 0; j < 9; j++) {
                const t = j * 0.104 + 0.035
                for (let i = 0; i < 6; i++) {
                    const b = i * 0.157 + 0.029
                    const [u, y] = pt(b + 0.071, t + 0.053)
                    const q = Math.exp(-(((u - a.sunX + (y - 202) * 0.66) / 31) ** 2))
                    const shade = 0.28 + 0.1 * cos(k * 7 + i + j * 4 + z) + sin(u * 0.025 - y * 0.144) * 0.17
                    const c = mix(mix(glass, p.sky, clip(shade)), p.glass, q * 0.52 * p.light)
                    const cut = 0.013
                    g.poly(
                        [
                            pt(b + cut, t),
                            pt(b + 0.149 - cut, t),
                            pt(b + 0.149, t + cut),
                            pt(b + 0.149, t + 0.085),
                            pt(b + 0.149 - cut, t + 0.095),
                            pt(b + cut, t + 0.095),
                            pt(b, t + 0.085),
                            pt(b, t + cut)
                        ],
                        c
                    )
                    g.line(...pt(b + 0.073, t), ...pt(b + 0.073, t + 0.096), mix(c, line, 0.41), near * 0.28)
                    g.line(...pt(b, t), ...pt(b + 0.143, t), mix(c, line, 0.32), near * 0.27)
                    g.line(...pt(b, t + 0.053), ...pt(b + 0.149, t + 0.053), mix(c, line, 0.13), near * 0.21)
                }
            }
            for (const c of [0, 1]) g.line(...pt(c, 0), ...pt(c, 1), p.glass, near * 0.65)
            for (const u of [0, 0.33, 0.66, 1]) g.rect(...pt(u, 1), 1.3 * near, 2.17 * near, p.shade)
            if (k === -1 || k === 0) {
                const x0 = frontX + (k === -1 ? w - 4 : 4) * near
                const d = k === -1 ? 1 : -1
                g.path(
                    [
                        [x0, low + 2],
                        [x0, low + 6 * near],
                        [x0 + 6 * d * near, low + 6 * near],
                        [x0 + 6 * d * near, low - 5 * near]
                    ],
                    0xc26940,
                    0.69 * near
                )
            }
        }
    }
    if (!p.obscure) {
        const x = clip(a.sunX, 12, 490)
        g.glow(x, 207, 78, p.sun, 0.19 * p.light, 0.89)
        g.glow(x, 208, 27, p.sun, 0.39 * p.light, 0.5)
        g.glow(x, 208, 83, p.sun, 0.38 * p.light, 0.048)
    }
    // Raised DC combiner box at the far end of the access path.
    const x = v.u(walk, 0.725)
    for (const u of [x - 8, x + 6]) metal(a, g, u, 124, 2.6, 39, p.stone)
    for (let j = 0; j < 4; j++)
        g.path(
            [
                [x - 6 + j * 3, 148],
                [x - 6 + j * 3, 157],
                [x - 10 + j, 161],
                [x - 16, 161]
            ],
            j === 1 ? 0xb76345 : p.dark,
            1.06
        )
    metal(a, g, x - 11, 120, 21, 30, frame)
    g.poly(
        [
            [x + 10, 120],
            [x + 13, 118.5],
            [x + 13, 147.6],
            [x + 10, 150]
        ],
        p.shade
    )
    g.rect(x - 12, 118.6, 25.3, 1.85, p.shade)
    lip(a, g, x - 9, 122, 16.4, 26)
    g.rect(x - 7, 124, 12, 5.2, p.ink)
    letters(g, 'DC', x - 5, 124.4, p.mint, 0.52)
    g.poly(
        [
            [x, 132],
            [x - 4, 139],
            [x + 4, 139]
        ],
        0xffc24b
    )
    g.path(
        [
            [x + 0.2, 134],
            [x - 1.2, 136.5],
            [x + 0.5, 136.5],
            [x - 0.3, 138]
        ],
        p.ink,
        0.69
    )
    for (let j = 0; j < 4; j++) g.rect(x - 6, 142 + 1.3 * j, 10, 0.66, p.shade)
    g.rect(x + 6, 131, 1.15, 4, p.dark)
}

export function fanRotor(g: Layer, x: number, y: number, r: number, t: number, light: number, dark: number) {
    for (let j = 0; j < 5; j++) {
        const theta = (2 * PI * j) / 5 + t * 2.55
        const pt = (s: number, b: number): Point => [x + r * s * cos(theta + b), y + r * s * sin(theta + b)]
        g.poly([pt(0.13, -0.3), pt(0.86, -0.27), pt(0.95, 0.11), pt(0.9, 0.41), pt(0.48, 0.47), pt(0.16, 0.19)], light)
        g.poly([pt(0.16, 0.11), pt(0.83, 0.2), pt(0.9, 0.41), pt(0.48, 0.47), pt(0.16, 0.19)], mix(light, dark, 0.4))
    }
    for (const rad of [0.32, 0.58, 0.79, 0.97]) g.ring(x, y, r * rad, dark, 0.55)
    for (let i = -3; i <= 3; i++) {
        const dx = (i * r) / 4,
            dy = Math.sqrt(r * r - dx * dx)
        g.line(x + dx, y - dy, x + dx, y + dy, dark, 0.6)
    }
    g.oval(x, y, r * 0.21, r * 0.21, dark)
    g.oval(x - 0.3, y - 0.64, r * 0.16, r * 0.16, light)
}

function condenser(a: Artwork, g: Layer, x: number, y: number, s: number) {
    const { p } = a
    const steel = mix(p.fog, p.glass, 0.26),
        rim = mix(p.stone, p.sun, 0.41)
    const side = (256 - x) * 0.14
    const panel = (u: number, v: number, w: number, h: number, c: number) =>
        g.rect(x + u * s, y + v * s, w * s, h * s, c)
    const pt = (u: number, v: number): Point => [x + u * s, y + v * s]
    g.poly([pt(-2, 1), pt(73, 1), pt(86, 5), pt(6, 7)], p.ink)
    for (const u of [5, 61]) {
        panel(u, -8, 5, 8, p.dark)
        panel(u - 2, -2, 9, 2, p.stone)
    }
    g.poly([pt(67, -4), pt(67 + side, -12), pt(67 + side, -49), pt(67, -42)], p.shade)
    for (let i = 0; i < 8; i++) g.line(...pt(69, -15 - 3.6 * i), ...pt(66 + side, -21 - 3.6 * i), p.ink, 0.91 * s)
    g.poly([pt(-1, -42), pt(side, -49), pt(67 + side, -49), pt(68, -42)], rim)
    for (let j = 0; j < 3; j++)
        g.line(
            ...pt(4 + (side * (j + 1)) / 4, -42 - 1.71 * (j + 1)),
            ...pt(57 + (side * (j + 1)) / 4, -42 - 1.71 * (j + 1)),
            p.stone,
            0.78 * s
        )
    metal(a, g, x, y - 42 * s, 67 * s, 38 * s, steel)
    panel(-1, -42, 69, 1.4, p.glass)
    panel(0, -6, 67, 2, p.dark)
    const u = x + 20 * s,
        v = y - 23 * s
    g.oval(u, v, 16.1 * s, 16.1 * s, p.shade)
    g.ring(u, v, 16 * s, p.glass, 1.2 * s)
    g.oval(u, v, 14 * s, 14 * s, p.ink)
    g.animate('rotor', u, v, 14 * s, p.stone)
    panel(41, -38, 1, 30, p.stone)
    panel(44, -37, 19, 9, p.shade)
    letters(g, 'AIR', x + 47 * s, y - 35 * s, p.glass, 0.71 * s)
    for (let j = 0; j < 7; j++) panel(46, -25 + j * 2.26, 14, 0.86, p.dark)
    for (const dx of [2.33, 64]) for (const dy of [-8, -39]) rivet(g, ...pt(dx, dy), p.sun, p.dark)
    panel(67, -17, 3, 8, p.ink)
    for (let i = 0; i < 2; i++) {
        const u = 71 + 5 * i
        const path = [
            pt(69, -15 + 4 * i),
            pt(u, -15 + 4 * i),
            pt(u + 2, -13 + 4 * i),
            pt(u + 2, -2 + 4 * i),
            pt(u + 7, 2 + 4 * i),
            pt(u + 37 + 6 * i, 2 + 4 * i),
            pt(u + 40 + 6 * i, -1 + 4 * i),
            pt(u + 40 + 6 * i, (204 - y) / s)
        ]
        g.path(path, p.ink, 3.4 * s)
        g.path(path, mix(p.stone, i ? 0xb85842 : p.glass, 0.65), 1.76 * s)
        for (let j = 0; j < 3; j++) panel(u + 10 + j * 11, -0.1 + 4 * i, 1.8, 4, p.dark)
    }
}

export function cityDeck(a: Artwork) {
    const { p, front: g } = a
    condenser(a, g, 70, 211, 0.78)
    condenser(a, g, 148, 229, 1.04)
    condenser(a, g, 374, 237, 1.22)
    for (const u of [132, 382]) {
        const side = u === 132 ? 1 : -1
        g.rect(u, 70, 2, 135, p.ink)
        g.rect(u, 80, 0.64, 122, p.stone)
        for (let j = 0; j < 4; j++) {
            const v = 105 + j * 23
            g.rect(u - 1, v, 4, 3, p.shade)
            g.line(u + 1, v, u + 1, v + 3, p.hot, 0.7)
        }
        g.line(u - 9, 93, u + 22, 85, p.dark, 1.55)
        for (let j = 0; j < 6; j++) {
            const x = u - 10 + j * 6,
                y = 93 - j * 1.54,
                h = j + 4
            g.line(x - 3, y - h, x + 3, y + h, p.dark, 1.12)
            g.line(x - 3, y - h, x - 2.7, y - h + 2, p.glass, 0.7)
        }
        const pts: Point[] = []
        for (let i = 0; i <= 48; i++) pts.push([u - i * 3.47 * side, 101 - i * 0.64 + sin((i / 48) * PI) * 32])
        g.path(pts, p.dark, 0.9)
    }
    const orange = mix(0xe0923a, p.shade, p.night ? 0.72 : 0.38)
    for (const x of [292, 318]) {
        g.path(
            [
                [x, 225],
                [x, 161],
                [x + 3, 157],
                [x + 8, 157],
                [x + 11, 161],
                [x + 11, 195]
            ],
            p.ink,
            3.9
        )
        g.path(
            [
                [x, 225],
                [x, 161],
                [x + 3, 157],
                [x + 8, 157],
                [x + 11, 161],
                [x + 11, 195]
            ],
            orange,
            2.53
        )
        g.rect(x - 2, 215, 5, 12, p.dark)
        g.rect(x - 5, 225, 11, 3, p.shade)
        g.span(x - 4, 225, 9, p.glass)
    }
    for (let j = 0; j < 4; j++) metal(a, g, 292, 177 + j * 11, 26, 3.26, p.shade)
}

export function landmark(a: Artwork, base: number) {
    const { p, back: g } = a
    const x = 236,
        y = 49
    const steel = mix(p.dark, p.fog, 0.31)
    g.poly(
        [
            [x - 11, base],
            [x - 5, y],
            [x + 4, y],
            [x + 11, base]
        ],
        p.shade
    )
    g.poly(
        [
            [x - 11, base],
            [x - 5, y],
            [x - 2, y],
            [x - 5, base]
        ],
        mix(p.fog, p.lit, 0.5)
    )
    for (let j = 0; j < 11; j++) {
        for (const d of [-1, 1])
            g.line(x + (0.38 * j + 4) * d, y + 6 + j * 7.5, x - (0.38 * j + 4) * d, y + 13.5 + j * 7.5, steel, 0.71)
        g.rect(x - 5 - 0.34 * j, y + 5 + j * 7.5, 10 + 0.68 * j, 0.82, p.dark)
    }
    for (let j = 0; j < 2; j++) {
        const w = 17 - j * 5,
            t = y - 13 * j
        g.oval(x, t + 6, w - 3, 3.81, p.stone)
        g.oval(x, t + 3, w, 4.7, p.dark)
        g.rect(x - w, t - 3, w * 2, 6, p.dark)
        for (let i = -w + 1; i < w; i += 2) {
            const d = cos((PI * i) / (2 * w))
            g.rect(x + i, t - 3 + d * 3, 1.38, 4, mix(steel, j ? p.mint : p.hot, 0.37 + abs(sin(i * 64)) * 0.48))
        }
        g.oval(x, t - 3, w + 0.58, 3.47, p.stone)
        g.oval(x, t - 4, w - 1, 2.67, p.glass)
        g.oval(x, t - 4, w - 4, 2.26, p.shade)
        g.rect(x - 5, t - 12, 10, 9, p.shade)
        g.rect(x - 5, t - 12, 2, 9, p.stone)
    }
    g.rect(x - 1, 9, 2, 17, p.shade)
    for (let i = 0; i < 3; i++) g.rect(x - 1, 13 + i * 5, 2, 2, p.hot)
    g.animate('light', x, 9, 1.35, 0xff5c55)
}
