import { Artwork, mix, PI, sin, cos, sqrt, abs, min, max } from './paints'
import { timber, cast } from './surface'
import { View } from './perspective'
import { roomShell, windowBay, lightPatch, interior, greenery } from './room'
import { arc, turned } from './lathe'
import { porcelain, stemware } from './props'

export function taper(a: Artwork, x: number, y: number, s: number) {
    const { front: g, p } = a
    g.oval(x, y, 3.5 * s, s, 0x642e2f)
    g.oval(x, y - s, 3 * s, s, 0xffb34d)
    g.rect(x - 0.83 * s, y - 8 * s, 1.67 * s, s * 7, 0xffede0)
    g.rect(x + 0.62 * s, y - 8 * s, 0.43 * s, 7 * s, 0xc9815b)
    g.rect(x, y - 9 * s, 0.6 * s, s, p.ink)
    g.oval(x, y - 10 * s, 0.82 * s, 1.94 * s, 0xffd65f)
    g.oval(x, y - 9.4 * s, 0.51 * s, 1.17 * s, 0xfffee2)
    g.glow(x, y - 10 * s, s * 14, 0xff9b34, 0.52)
    g.animate('light', x, y - 10 * s, s * 4, 0xffbb49)
}

export function chandelier(a: Artwork, x: number, y: number, s: number, diamonds = true) {
    const { front: g, p } = a
    const gilt = 0xd39249,
        patina = 0x693e39
    g.rect(x - s, -1, 2 * s, y + 1, patina)
    for (let i = y - 2 * s; i > 1; i -= 7 * s) g.ring(x, i, 2 * s, gilt, 0.81 * s)
    turned(
        g,
        x,
        y - 4 * s,
        [
            [0, 2 * s],
            [4 * s, 5 * s, 0.19],
            [6 * s, 2 * s],
            [14 * s, 4 * s],
            [25 * s, 2 * s],
            [28 * s, 6 * s, 0.33],
            [31 * s, 2 * s]
        ],
        gilt,
        p.ink,
        p.sun,
        0.18
    )
    for (const d of [-1, 1]) {
        for (let j = 0; j < 2; j++) {
            const y0 = y + j * 4 * s,
                rx = (26 - j * 11) * s * d
            for (let i = 0; i <= 17; i++) {
                const f = i / 17,
                    xx = x + rx * f,
                    v = y0 + s * (3 + f * 13 + sin(f * PI) * 6)
                if (diamonds) {
                    g.oval(xx, v, 0.59 * s, 0.79 * s, i % 2 ? p.glass : 0xffd383)
                    if (i % 4 === 0 && i !== 0)
                        g.poly(
                            [
                                [xx, v],
                                [xx + 1.46 * s, v + 2 * s],
                                [xx, v + 5 * s],
                                [xx - 1.4 * s, v + 2 * s]
                            ],
                            mix(p.sun, p.glass, 0.52)
                        )
                } else if (i % 2 === 0) g.oval(xx, v, 1.1 * s, s, patina)
                if (i > 0) {
                    const k = (i - 1) / 17
                    const h = (u: number) => y0 + s * (21 - 5 * u + sin(u * PI) * 7)
                    g.line(x + rx * k, h(k), xx, h(f), patina, 2.8 * s)
                    g.line(x + rx * k, h(k), xx, h(f), gilt, 1.31 * s)
                }
            }
            taper(a, x + rx, y0 + 16 * s, s)
            g.oval(x + rx, y0 + 17 * s, 3 * s, 1.4 * s, gilt)
        }
    }
    if (diamonds)
        for (let j = -3; j <= 3; j++) {
            const u = x + j * 2.5 * s,
                h = (6 - abs(j)) * 1.6 * s
            g.line(u, y + 27 * s, u, y + 27 * s + h, 0xddaa64, 0.7)
            g.oval(u, y + 27 * s + h, s, 2.4 * s, j % 2 ? p.sun : p.glass)
            g.span(u - 0.47 * s, y + 26 * s + h, 0.94 * s, 0xffffff)
        }
    g.oval(x, y + 23 * s, s * 4, s * 4, 0xd29949)
    g.oval(x - s, y + 22 * s, s * 1.7, s * 1.7, p.sun)
    g.glow(x, y + 18 * s, s * 52, 0xffab48, 0.37, 0.79)
}

// The hems hang down from an ellipse. Different arc lengths bunch up at
// the silhouettes, where neighbouring pleats nearly overlap.
function cloth(a: Artwork, x: number, y: number, s: number) {
    const { p, front: g, rng: r } = a
    const rx = s * 54,
        ry = s * 11,
        h = s * 33
    const white = mix(0xffe3bf, p.glass, 0.22),
        shade = mix(0x674251, p.stone, 0.42)
    g.oval(x, y + h + 4 * s, rx + s * 9, ry * 1.43, p.ink)
    g.oval(x, y + h + 3 * s, rx - s, ry, p.shade)
    for (let i = -Math.ceil(rx); i <= rx; i++) {
        const t = i / rx,
            u = sqrt(max(0, 1 - t * t)),
            theta = Math.asin(min(1, max(-1, t)))
        const f = cos(theta * 23 + 0.67 * sin(theta * 11))
        const len = ry * u + h + s * (f * 1.07 + sin(theta * 7) * 2.4)
        const light = mix(
            shade,
            white,
            (0.65 + 0.14 * sin(theta * 10) + 0.1 * cos(theta * 41 + 0.3) + 0.14 * f) * (0.46 + 0.57 * u)
        )
        g.fade(x + i, y, 1, len, mix(white, light, 0.4), light, 12)
        g.shade(x + i, y + len - 1, p.ink, 0.42)
        for (let j = 0; j < 2; j++) g.shade(x + i, y + len - 4 - 3 * j, 0xc48855, 0.62)
    }
    g.oval(x, y, rx, ry, white)
    g.oval(x, y - 1, rx - 2 * s, ry - 0.6 * s, mix(white, p.sun, 0.4))
    arc(g, x, y, rx, ry, p.sun, 0.18, PI - 0.16, s)
    g.flecks(r, x - 0.77 * rx, y + 9 * s, 1.54 * rx, h * 0.72, 121, shade, 0.17, 2)
}

function fauteuil(a: Artwork, x: number, y: number, s: number, near = false) {
    const { front: g, p } = a
    const b = mix(0x733745, p.shade, 0.35)
    const w = s * 14,
        h = y + 26 * s
    for (const d of [-1, 1]) {
        g.line(x + w * d, h - 40 * s, x + w * 1.28 * d, h + 8 * s, p.ink, s * 3)
        g.line(x + w * d, h - 40 * s, x + w * 1.28 * d, h + 8 * s, 0xd49244, s * 0.62)
    }
    g.oval(x, h - 14 * s, w * 1.4, 6 * s, p.ink)
    g.oval(x, h - 17 * s, w * 1.35, 5 * s, b)
    for (const [k, c] of [
        [3, p.ink],
        [2, 0xb57147],
        [1, 0xffce73],
        [0.27, 0x481933],
        [0, b]
    ]) {
        g.oval(x, y - 8 * s, w + s * k, (21 + k) * s, c)
    }
    g.glow(x - 3 * s, y - 15 * s, 19 * s, near ? 0x904134 : 0xdd6152, 0.6, 1.36)
    for (let j = -3; j <= 3; j++) {
        for (let k = -2; k <= 2; k++) {
            const t = k + (j % 2) * 0.5
            if ((t * t) / 5 + (j * j) / 11 > 1) continue
            const u = x + t * 5 * s,
                v = y + (-8 + j * 5) * s
            for (const d of [-1, 1]) {
                for (const l of [-1, 1]) {
                    g.line(u, v, u + l * 1.31 * s, v + d * 2.64 * s, mix(b, p.ink, 0.43), s * 0.44)
                    g.line(
                        u,
                        v + 0.61 * s,
                        u + l * 0.83 * s,
                        v + d * 1.62 * s + 0.61 * s,
                        mix(b, 0xee9572, 0.29),
                        s * 0.41
                    )
                }
            }
            g.oval(u, v, 0.54 * s, 0.5 * s, p.ink)
            g.oval(u, v - 0.18 * s, 0.35 * s, 0.35 * s, 0xdc8443)
        }
    }
    arc(g, x, y - 8 * s, w - 2 * s, 19 * s, 0xed9950, 3.22, 5.66, 0.56 * s)
}

function service(a: Artwork, x: number, y: number, s: number, index: number) {
    const { front: g, p } = a
    for (const d of [-1, 1]) fauteuil(a, x + 26 * s * d, y - 4 * s, s)
    cloth(a, x, y, s)
    for (const d of [-1, 1]) {
        const u = x + d * 28 * s,
            v = y + 3 * s
        porcelain(a, u, v, s * 1.24, index + 1, index % 2 === 0)
        if (index === 0) {
            const terracotta = 0xc45431
            for (let j = 0; j < 4; j++) {
                const m = u + (j * 2 - 5) * s
                const vy = v - (1 + sin(j * 0.9) * 0.7) * s
                g.oval(m, vy, 2.7 * s, 1.45 * s, d < 0 ? 0x71282a : 0xd65e27)
                g.oval(m, vy - 0.55 * s, 2.43 * s, 1.04 * s, d < 0 ? 0xcb6b4a : 0xffb155)
                g.line(m - 0.32 * s, vy - 0.82 * s, m + 0.6 * s, vy + 0.24 * s, d < 0 ? 0x8f412c : 0xffedc1, 0.6 * s)
            }
            for (let j = 0; j < 5; j++) {
                const m = u + (j * 0.73 + 2) * s
                g.line(m, v, m + (j - 2) * 1.11 * s, v - (3 + sin(j)) * s, j % 2 ? 0x3c6331 : 0x81a148, s * 0.94)
                g.oval(m, v - s, s * 0.85, s * 0.72, j % 2 === 1 ? terracotta : 0xffc546)
            }
            g.oval(u - 4.5 * s, v - 3.56 * s, 1.54 * s, 0.84 * s, 0x51772c)
        }
        stemware(a, x + d * 17 * s, y - 2 * s, s * 1.27, index !== 1)
    }
    if (index === 0) {
        turned(
            g,
            x,
            y - s * 16,
            [
                [0, 2 * s],
                [4 * s, 2 * s],
                [5 * s, 5 * s, 0.32],
                [8 * s, 2 * s],
                [14 * s, s],
                [17 * s, 6 * s, 0.26]
            ],
            0xe8aa57,
            p.ink,
            p.sun,
            0.32
        )
        for (let i = -1; i <= 1; i++) {
            const v = y - 18 * s + abs(i) * s * 3
            arc(g, x + i * 4 * s, v, 4 * s, s * 4, 0xc9783a, 0, PI, s)
            taper(a, x + i * 7 * s, v, 1.19 * s)
        }
    } else {
        greenery(a, g, x, y + 1, 16 * s, true)
        taper(a, x - 11 * s, y + 2 * s, s)
    }
    g.glow(x, y - 8 * s, s * 45, 0xffbd5d, 0.23, 0.76)
    if (index === 0) for (const d of [-1, 1]) fauteuil(a, x + d * 58 * s, y + 19 * s, 1.11 * s, true)
}

export function supper(a: Artwork) {
    const { p, front: g } = a,
        m = interior(a)
    const view = new View(262, 89, 165)
    roomShell(a, { view, side: 38, roof: 22, wall: m.wood, floor: 'carpet', outside: 'water' })
    windowBay(a, 64, 31, 384, 111, 3, true)
    for (const x of [185, 321]) {
        timber(a, g, x, 23, 10, 138, m.dark)
        g.rect(x + 2, 25, 2, 135, m.edge)
        g.rect(x + 8, 25, 1, 135, m.edge)
        for (const y of [29, 146])
            for (let k = 0; k < 4; k++) g.rect(x - 5 + k, y + 2 * k, 20 - 2 * k, 2, k % 2 ? m.dark : 0xd69752)
    }
    timber(a, g, 21, 15, 470, 9, m.dark)
    g.span(20, 19, 475, 0xd79346)
    for (let i = 0; i < 3; i++) {
        const x = 98 + i * 128
        for (let j = 0; j < 4; j++) {
            const r = 24 - j * 1.74
            arc(g, x + 32, 24, 64, r, [m.dark, m.edge, 0xb37345, m.dark][j], 0, PI, 2)
        }
        for (let j = 1; j < 7; j++) {
            const t = (j * PI) / 7
            g.line(x + 32 + cos(t) * 64, 24 + sin(t) * 24, x + 32 + cos(t) * 64, 24 + sin(t) * 24 + 3, 0xf2b35f, 0.8)
        }
    }
    for (const x of [41, 469]) {
        greenery(a, g, x, 178, 56)
        cast(a, g, x - 25, 5, 40, 91, 0.21)
    }
    lightPatch(a, 82, 164, 306, 84, 6)
    for (const x of [117, 254, 397]) chandelier(a, x, x === 254 ? 18 : 26, x === 254 ? 1.36 : 0.81)
    service(a, 107, 148, 1.06, 1)
    service(a, 394, 148, 1.06, 2)
    for (const x of [3, 493]) fauteuil(a, x, 213, 2.22, true)
    service(a, 245, 173, 1.77, 0)
    for (const x of [199, 291]) g.glow(x, 241, 77, p.ink, 0.48, 1.38)
    g.glow(237, 105, 97, p.sun, p.light * 0.15, 0.97)
}
