import { Artwork, Layer, PI, mix, cos, sin, type Point } from './paints'
import { View } from './perspective'
import { roomShell } from './room'
import { speaker, phones } from './soundRoom'
import { arc, turned } from './lathe'
import { metal } from './surface'

const pink = 0xff4c9f,
    blue = 0x46beff,
    ice = 0xaafaff,
    base = 0x0a0b1d,
    steel = 0x505a83
function platter(g: Layer, x: number, y: number, d: number) {
    const hue = d > 0 ? blue : pink,
        r = 31
    const plate = (v: number, u: number, s: number): Point => [x + u * s, y + v]
    g.poly([plate(-20, -36, 0.84), plate(-20, 36, 0.84), plate(25, 36, 1.18), plate(25, -36, 1.18)], base)
    g.poly([plate(-19, -35, 0.85), plate(-19, 35, 0.85), plate(24, 35, 1.17), plate(24, -35, 1.17)], 0x212340)
    g.oval(x, y + 2, r + 1, 14, base)
    turned(
        g,
        x,
        y,
        [
            [0, r],
            [1.3, r, 0.53],
            [2.4, r],
            [3.4, r - 1, -0.42]
        ],
        steel,
        base,
        hue,
        0.42
    )
    g.oval(x, y, r, 13, mix(hue, steel, 0.42))
    g.oval(x, y - 0.5, r - 1, 12.1, base)
    for (let i = 0; i < 10; i++) {
        const rad = 28 - i * 2
        arc(g, x, y - 0.44, rad, 0.39 * rad, 0x272340, 0, PI * 2, 0.29)
        for (const j of [0, PI])
            arc(g, x, y - 0.44, rad, 0.39 * rad, mix(steel, hue, i * 0.052), j + 0.62, j + 1.31, 0.42)
    }
    for (let i = 0; i < 50; i++) {
        const q = i * 0.063
        g.oval(x + r * cos(q), y + 13 * sin(q) + 1, 0.41, 0.37, ice)
    }
    g.oval(x, y, 9, 3.5, hue)
    g.oval(x, y, 1.4, 1, ice)
    g.animate('deck', x, y, 6, ice)
    const u = x + d * 26
    turned(
        g,
        u,
        y - 16,
        [
            [0, 4],
            [2, 4],
            [3, 4.3]
        ],
        steel,
        base,
        hue,
        0.34
    )
    g.oval(u, y - 16, 4, 1.8, steel)
    const arm: Point[] = [
        [u, y - 17],
        [x + 30 * d, y - 8],
        [x + 25 * d, y],
        [x + 21 * d, y + 3]
    ]
    g.path(arm, base, 2.46)
    g.path(arm, 0xacaec4, 1.25)
    g.line(x + 25 * d, y, x + 20 * d, y + 3, hue, 2)
    g.oval(x - 25 * d, y - 14, 3.7, 1.82, base)
    g.oval(x - 25 * d, y - 14, 3, 1.3, hue)
    for (let i = 0; i < 8; i++) {
        const u = x - 29 + (i % 4) * 6.73,
            v = y + 16 + Math.floor(i / 4) * 4
        g.rect(u, v, 6, 3, base)
        g.rect(u + 0.4, v + 0.34, 5.15, 2.2, [hue, ice, 0x8e69d1][i % 3])
    }
    g.rect(x + 4, y + 16, 25, 5, base)
    g.animate('meters', x + 5, y + 20, 23, hue, 12)
}
function booth(a: Artwork) {
    const { front: g, p } = a
    g.poly(
        [
            [126, 183],
            [386, 183],
            [496, 257],
            [16, 257]
        ],
        base
    )
    g.poly(
        [
            [128, 184],
            [384, 184],
            [492, 257],
            [20, 257]
        ],
        0x2a2740
    )
    g.line(128, 184, 384, 184, 0x57ccec, 1.2)
    for (const d of [-1, 1]) {
        const x = 256 + d * 49,
            c = d > 0 ? blue : pink
        g.rect(x - 19, 175, 38, 18, base)
        g.fade(x - 18, 176, 36, 15, 0x271b3a, 0x130f2a)
        for (let j = 0; j < 53; j++) {
            const h = (0.2 + Math.abs(sin(j * 0.31 + d))) * (0.35 + Math.abs(sin(j * 2.1))) * 2.3
            g.rect(x - 16 + j * 0.604, 182 - h, 0.49, h * 2, c)
        }
        g.animate('meters', x - 16, 190, 33, ice, 21)
        platter(g, 256 + 63 * d, 220, d)
        g.glow(x, 220, 67, c, 0.12, 0.63)
        speaker(a, 256 + 133 * d, 215, 1.18, c)
    }
    g.poly(
        [
            [235, 188],
            [277, 188],
            [289, 246],
            [223, 246]
        ],
        base
    )
    for (let k = 0; k < 8; k++) {
        const dx = (k - 3.5) * 4.37,
            hue = k < 4 ? pink : ice
        for (let n = 0; n < 6; n++) {
            const s = 1 + n * 0.072,
                u = 256 + dx * s,
                v = 193 + 4.98 * n
            g.oval(u, v, 2.3 * s, 1.17 * s, steel)
            g.oval(u, v - 0.54, 1.95 * s, 1.04 * s, n === 2 ? hue : base)
            g.line(u, v - 0.8, u + sin(k * 0.9 + n) * s, v - 1.71, mix(p.glass, hue, 0.65), 0.63)
        }
        const z = 0.22 + 0.36 * (1 + cos(k * 2.1))
        g.line(256 + dx * 1.44, 222, 256 + dx * 1.67, 238, steel, 1.59)
        const x = 256 + dx * (1.44 + z * 0.23),
            y = 222 + 16 * z
        g.rect(x - 3, y, 6, 3.55, base)
        g.rect(x - 3, y, 6, 1.8, 0x8582a6)
        g.rect(x - 3, y + 0.6, 6, 0.63, hue)
        g.rect(256 + dx * 1.78 - 2, 240, 4.6, 2.18, hue)
    }
    phones(a, 125, 231, 0.85, 0xbb84e4)
    metal(a, g, 0, 250, 512, 9, 0x171324)
}

export function club(a: Artwork) {
    const { front: g, rng: r } = a
    const v = new View(256, 104, 134, 248)
    roomShell(a, { view: v, side: 177, wall: 0x221333, floor: 'tile', roof: 63 })
    g.fade(0, 0, 512, 134, base, 0x361947)
    g.fade(0, 134, 512, 122, 0x291641, 0x0d1126)
    for (const d of [-1, 1]) {
        for (let i = 0; i < 65; i++) {
            const k = v.scale(i * 2.77)
            const x = v.u(256 + d * 80, k),
                y = v.v(62, k),
                end = v.v(134, k)
            const c = d < 0 ? pink : blue
            g.line(x, y - 23 * k, x, end, mix(base, c, i % 3 === 0 ? 0.11 : 0.035), k)
            for (let j = 0; j < 4; j++) {
                const q = v.v(76 + j * 5.68, k)
                g.rect(x, q, 0.45 * k, 4 * k, mix(steel, c, 0.41))
            }
            g.line(x, end, x, end + 4 * k, base, k)
        }
    }
    for (let z = 0; z < 200; z += 14) {
        const far = v.scale(z),
            near = v.scale(z + 13.72)
        for (let i = -7; i < 7; i++) {
            const x = 256 + i * 16
            g.poly(v.plane(x, x + 15.8, 134, far, near), mix(base, i < 0 ? pink : blue, r.unit() * 0.14 + 0.05))
            g.line(...v.point(x, 134, far), ...v.point(x + 15.8, 134, far), mix(steel, base, 0.58), 0.34)
            if (i % 3 === 0) g.line(...v.point(x, 134, far), ...v.point(x, 134, near), mix(steel, pink, 0.4), 0.5)
        }
    }
    for (const d of [-1, 1]) {
        const c = d < 0 ? pink : blue
        for (let i = 0; i < 7; i++) {
            const s = v.scale(i * 26),
                x = v.u(256 + 79 * d, s)
            g.line(x, v.v(52, s), x, v.v(134, s), base, 4 * s)
            g.line(x, v.v(72, s), x, v.v(124, s), c, 1.15 * s)
            g.oval(x, v.v(135, s), 3 * s, 0.81 * s, ice)
            g.glow(x, v.v(135, s), 25 * s, c, 0.57, 0.28)
            if (i % 2 === 0) speaker(a, x - 9 * d * s, v.v(135, s), 0.64 * s, c)
        }
        for (const y of [64, 67, 96, 99]) {
            const x = 256 + 81 * d
            g.line(x, y, v.u(x, 3.8), v.v(y, 3.8), c, 1.1)
        }
    }
    g.rect(191, 65, 130, 68, base)
    for (let j = 0; j < 7; j++) {
        const x = 195 + j * 18
        const c = mix(0xee257e, 0x566cff, j / 6)
        g.fade(x, 72, 15.8, 52, mix(base, c, 0.17), mix(base, c, 0.53))
        for (let k = 0; k < 21; k++) {
            const h = r.int(1, 14)
            g.rect(x + k * 0.73, 119 - h, 0.45, h, c)
        }
        for (let k = 0; k < 35; k++) g.rect(x, 76 + k * 1.3, 15.8, 0.39, base)
    }
    for (let j = 0; j < 8; j++) g.ring(256, 98, 22 - j * 1.08, mix(pink, base, 0.12 * j), 0.68)
    g.oval(256, 98, 17, 17, base)
    arc(g, 256, 98, 25, 7, ice, 0.14, 3.72, 1.7)
    g.oval(277, 101, 2.1, 2.1, ice)
    g.glow(277, 101, 15, ice, 0.47)
    for (let j = 0; j < 3; j++) {
        g.rect(187 - j * 4, 124 + j * 4, 138 + 8 * j, 5, base)
        g.rect(188 - j * 4, 125 + j * 4, 136 + 8 * j, 0.71, j % 2 ? blue : pink)
    }
    g.glow(256, 111, 84, 0xcb42e9, 0.34, 0.69)
    for (const d of [-1, 1]) {
        const c = d > 0 ? blue : pink
        const x = 256 + 50 * d
        for (let k = 0; k < 4; k++) {
            const u = x + d * (k - 1) * 8
            for (let h = 0; h < 51; h++) {
                const n = h / 51,
                    start = u - d * n * (56 + k * 2)
                const w = 1.6 + 2.2 * n
                for (let q = -3; q <= 3; q++) {
                    g.shade(start + q, 120 - h, c, (0.85 - 0.74 * n) * Math.max(0, 1 - Math.abs(q) / w))
                }
            }
            g.rect(u - 3, 121, 6, 4, base)
            g.oval(u, 121, 2.44, 1.23, c)
        }
        g.glow(x, 120, 69, c, 0.39)
        g.glow(x - d * 24, 97, 36, c, 0.22)
        for (let k = 0; k < 3; k++) g.line(x + 9 * d * k, 121, x - d * (24 - k * 12), 72, mix(c, base, 0.31), 0.39)
        g.glow(x, 151, 37, c, 0.44, 0.8)
        for (let n = 0; n < 80; n++) {
            const u = x + d * r.int(-13, 24),
                y = r.int(138, 178)
            g.rect(u, y, r.int(1, 7), 0.42, mix(c, base, r.unit() * 0.72 + 0.19))
        }
    }
    // Suspend four frames in depth. The far corner of each roof diamond
    // lies directly over the dance floor, the near corner over the decks.
    for (let i = 0; i < 4; i++) {
        const z = 14 + i * 44
        const frame = (h: number): Point[] => [
            v.point(256, h, v.scale(z - 25)),
            v.point(343, h, v.scale(z)),
            v.point(256, h, v.scale(z + 30)),
            v.point(169, h, v.scale(z)),
            v.point(256, h, v.scale(z - 25))
        ]
        const roof = frame(59),
            foot = frame(63)
        g.path(roof, base, 5)
        g.path(foot, base, 6)
        for (let k = 0; k < 4; k++) {
            const [x, y] = roof[k],
                [u, f] = roof[k + 1],
                [o, l] = foot[k],
                [b, w] = foot[k + 1]
            for (let j = 0; j < 18; j++) {
                const m = j / 18,
                    n = (j + 0.5) / 18
                g.line(x + m * (u - x), y + m * (f - y), o + n * (b - o), l + n * (w - l), mix(steel, base, 0.31), 0.86)
                if (j % 3 === 0) g.rect(o + m * (b - o), l + m * (w - l) + 2, 3.5, 3, j % 2 ? pink : blue)
            }
        }
        g.path(roof, steel, 0.92)
        g.path(foot, i % 2 ? pink : blue, 1.22)
        g.path(frame(63.8), i % 2 ? 0xffbcca : ice, 0.48)
        const h = foot[2][1]
        g.glow(256, h, 56, i % 2 ? pink : blue, 0.37, 0.47)
    }
    for (const d of [-1, 1]) {
        const x = 256 + d * 79,
            c = d < 0 ? blue : pink
        g.oval(x, 36, 8, 7, base)
        g.oval(x, 40, 5.7, 2.7, c)
        g.glow(x, 40, 32, c, 0.52)
        g.animate('spotlight', x, 40, -d * 91, c)
    }
    booth(a)
}
