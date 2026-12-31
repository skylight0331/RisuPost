import { type Artwork, type Layer, W, H, mix, cos, sin, PI, abs, round, floor, type Point } from './paints'
import { type as print, tiles } from './architecture'
import { View } from './perspective'
import { metal, lip, plaster } from './surface'
import { tuft, leaves } from './grove'

const champagne = 0xffdfa2,
    brass = 0xc89356,
    rose = 0xb5566c,
    coal = 0x231e31,
    porcelain = 0xfcecd1

function cornice(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, c: number) {
    metal(a, g, x, y, w, h, c)
    g.rect(x, y + h - 2, w, 2, a.p.ink)
    g.span(x, y, w, champagne)
    g.span(x, y + h - 3, w, brass)
    for (let j = 0; j < w - 4; j += 7.82) {
        if (h < 19 || abs(x + j + 3 - 256) > 43) g.oval(x + j + 3, y + h * 0.59, 1.07, 0.83, porcelain)
    }
    lip(a, g, x, y + h, w, 5)
}
function vault(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, depth: number, glass: boolean) {
    // The arch and its radial divisions are ellipses in the same plane.
    const { p } = a,
        b = glass ? champagne : mix(p.glass, champagne, 0.47)
    const pt = (i: number, z: number): Point => [x - (w - z) * cos(i * PI), y - (h - z) * sin(i * PI)]
    const edge = (z: number, c: number, width: number, end = 1) => {
        let last = pt(0, z)
        for (let i = 1; i <= 52; i++) {
            const u = pt((i / 52) * end, z)
            g.line(...last, ...u, c, width)
            last = u
        }
    }
    const tint = glass ? mix(0x182342, p.air, 0.09 + 0.32 * p.light) : coal
    g.oval(x, y, w + 1, h + 1, p.ink)
    g.oval(x, y, w - 1, h - 1, tint)
    g.rect(x - w, y, w * 2, depth, tint)
    const count = glass ? 18 : 10
    for (let j = 0; j < count; j++) {
        const u = j / count,
            v = (j + 1) / count
        const c = glass
            ? mix(tint, j % 4 < 2 ? p.sky : p.air, 0.09 + 0.31 * Math.cos(j * 0.81) ** 2)
            : mix(coal, brass, (j % 4) * 0.13)
        g.poly([pt(u, 5), pt(v, 5), [x, y]], c)
        g.line(...pt(u, 4), x, y, b, 0.72)
        const [xx, yy] = pt(u + 0.5 / count, 6)
        g.oval(xx, yy, 0.88, 0.88, porcelain)
    }
    if (glass) edge(h * 0.18, mix(p.stone, brass, 0.43), 0.61)
    edge(0, p.ink, 3.4)
    edge(2.4, brass, 2)
    edge(4.9, b, 0.95)
    edge(h * 0.45, mix(b, brass, 0.59), 1.1)
    for (const d of [-1, 1]) {
        const u = x + d * (w - 1)
        g.line(u, y, u, y + depth, brass, 2)
        g.line(u - d * 3, y, u - d * 3, y + depth, b, 1)
    }
    g.span(x - w, y, w * 2, brass)
    g.glow(x, y, w * 0.81, brass, glass ? 0.21 : 0.29, 0.67)
}
function dresser(a: Artwork, g: Layer, x: number, y: number, i: number) {
    const { p } = a,
        c = mix(p.stone, [rose, 0x2c5461, 0xe2b478, 0x734058][i % 4], 0.86)
    g.oval(x, y, 10, 1.79, p.dark)
    g.oval(x, y - 33, 2.6, 3.6, porcelain)
    for (const d of [-1, 1]) {
        g.line(x + 2 * d, y - 14, x + 2 * d, y - 1, champagne, 1.34)
        g.line(x + 4 * d, y - 27, x + 6 * d, y - 18, porcelain, 1.33)
    }
    g.poly(
        [
            [x - 2, y - 30],
            [x - 5, y - 28],
            [x - 3, y - 23],
            [x - 7, y - 12],
            [x + 8, y - 12],
            [x + 3, y - 21],
            [x + 5, y - 27],
            [x + 2, y - 30]
        ],
        c
    )
    g.poly(
        [
            [x - 2, y - 30],
            [x, y - 25],
            [x + 3, y - 30]
        ],
        champagne
    )
    g.span(x - 4, y - 21, 8, mix(c, p.dark, 0.55))
    g.line(x - 3, y - 21, x - 6, y - 12, mix(c, p.lit, 0.39), 0.88)
    g.rect(x + 5, y - 21, 5, 5, coal)
    g.span(x + 6, y - 20, 3, brass)
}
function vitrine(a: Artwork, g: Layer, x: number, y: number, i: number) {
    const { p, rng: r } = a
    vault(a, g, x, y, 35, 29, 58, false)
    g.fade(x - 30, y + 1, 61, 54, mix(brass, p.dark, 0.68), mix(brass, p.ink, 0.34))
    g.rect(x - 30, y + 1, 61, 3, coal)
    for (let j = 0; j < 2; j++) {
        const u = x - 13 + j * 26
        g.poly(
            [
                [u - 4, y + 7],
                [u + 4, y + 7],
                [u + 17, y + 54],
                [u - 14, y + 54]
            ],
            mix(brass, champagne, 0.17)
        )
        g.rect(u - 6, y + 4, 12, 3, p.sun)
        g.glow(u, y + 14, 24, champagne, 0.58, 1.25)
        dresser(a, g, u, y + 53, i + j)
    }
    for (let k = 0; k < 2; k++) {
        const sx = x + 10 + k * 21
        for (let j = 0; j < 58; j++)
            for (let m = 0; m < 5; m++) g.shade(sx - j * 0.67 + m, y + j, p.glass, 0.09 + 0.1 * r.unit())
    }
    g.rect(x - 1, y, 2, 58, coal)
    g.rect(x, y, 1, 58, p.stone)
    cornice(a, g, x - 32, y + 56, 64, 7, coal)
}

function escalator(a: Artwork, g: Layer) {
    const { p } = a
    const rear = mix(0xa37767, p.ink, 0.49)
    g.fade(197, 76, 118, 106, mix(p.stone, brass, 0.62), rear, 16)
    for (let j = 0; j < 3; j++) {
        const y = 82 + 33 * j
        g.rect(197, y, 118, 5, coal)
        g.span(197, y + 3, 118, champagne)
        for (let i = 0; i < 8; i++) {
            const x = 199 + i * 14
            g.fade(x, y + 5, 13, 27, champagne, rear)
            g.rect(x + 3, y + 15, 3, 16, mix(coal, brass, 0.46))
            g.rect(x + 8, y + 18, 3, 13, coal)
            g.span(x, y + 18, 13, brass)
            g.glow(x + 7, y + 10, 17, champagne, 0.42)
        }
        for (let i = 0; i < 14; i++) g.rect(198 + i * 9, y + 22, 1, 11, p.dark)
        g.rect(197, y + 22, 118, 1.2, coal)
    }
    for (let k = 0; k < 2; k++) {
        const x = k ? 285 : 224,
            y = 117 + k * 32,
            d = k ? -1 : 1
        const s = (u: number, v: number): Point => [x + d * u, y - v]
        g.poly([s(-9, 0), s(0, 0), s(58, 32), s(73, 32), s(73, 24), s(58, 24), s(4, -8), s(-9, -8)], coal)
        g.line(...s(2, -3), ...s(58, 28), brass, 2.1)
        g.line(...s(0, 0), ...s(58, 32), champagne, 1.4)
        g.path([s(-9, 8), s(0, 8), s(58, 40), s(72, 40)], coal, 1.3)
        for (let j = 0; j < 17; j++) {
            const u = j * 3.41
            g.line(...s(u, u * 0.55), ...s(u + 3.14, u * 0.55), p.glass, 0.68)
            if (!((j + 1) % 3)) g.line(...s(u, u * 0.55), ...s(u, u * 0.55 + 8), p.stone, 0.73)
        }
    }
    for (const d of [-1, 1]) {
        const u = d < 0 ? 182 : 305
        g.rect(u, 76, 21, 103, coal)
        g.rect(u + 1, 78, 18, 99, brass)
        for (let j = 0; j < 4; j++) {
            const x = u + 1 + j * 5
            g.rect(x, 78, 2, 99, mix(coal, brass, 0.36))
            g.rect(x + 2, 78, 1, 99, champagne)
        }
    }
}

function centralGate(a: Artwork, g: Layer) {
    const { p } = a
    vault(a, g, 256, 77, 74, 70, 114, true)
    // The suspended light is visible through the arched skylight.
    for (let j = -5; j <= 5; j++) {
        const x = 256 + j * 4.76,
            top = 22 + abs(j) * 0.97,
            bottom = 63 - abs(j) * 3.5
        g.line(x, top, x, bottom, mix(champagne, p.stone, 0.47), 0.54)
        const crystal = mix(p.glass, champagne, 0.76)
        for (let y = top + 3; y < bottom; y += 3.24) g.oval(x, y, 0.79, 0.84, crystal)
        g.poly(
            [
                [x, bottom - 4],
                [x + 2, bottom],
                [x, bottom + 4],
                [x - 2, bottom]
            ],
            champagne
        )
        g.oval(x, bottom - 0.3, 0.89, 1.42, porcelain)
        if (j % 2 === 0) g.animate('light', x, bottom, 3, champagne)
    }
    g.glow(256, 52, 37, champagne, p.night ? 0.63 : 0.39)
    escalator(a, g)
    for (let j = 0; j < 6; j++) {
        const x = 202 + j * 21.2
        g.rect(x, 77, 1.42, 51, p.dark)
        g.rect(x + 0.78, 77, 0.62, 51, champagne)
    }
    for (const y of [98, 118, 137]) g.span(199, y, 114, mix(brass, p.glass, 0.73))
    for (let j = 0; j < 4; j++) {
        const x = 202 + 27 * j
        g.rect(x, 151, 28, 41, p.ink)
        g.fade(x + 2, 152, 24, 36, mix(0x8c9ba4, p.ink, 0.79), mix(0xd89d66, p.dark, 0.38))
        g.rect(x + 2, 153, 23, 6, mix(brass, champagne, 0.67))
        g.rect(x + 3, 161, 3, 24, p.glass)
        g.rect(x + 11, 161, 2, 22, mix(brass, p.ink, 0.57))
        g.rect(x + 22, 161, 2, 22, p.shade)
        g.rect(x + 17, 167, 1.5, 12, champagne)
        g.span(x + 4, 174, 19, brass)
        g.line(x + 10, 163, x + 3, 179, mix(p.stone, champagne, 0.24), 1.1)
        g.glow(x + 15, 159, 11, champagne, 0.37)
    }
    g.poly(
        [
            [195, 155],
            [317, 155],
            [342, 139],
            [170, 139]
        ],
        p.ink
    )
    for (let j = 0; j < 10; j++) {
        const x = 175 + 17.4 * j
        g.line(x, 141, 256 + (x - 256) * 0.73, 155, brass, 1.2)
        g.oval(256 + (x - 256) * 0.81, 148, 1.57, 0.85, p.sun)
    }
    cornice(a, g, 162, 118, 188, 22, coal)
    print(g, 'LUMIERE', 215, 120, champagne, 2)
    for (const d of [-1, 1]) {
        for (let j = 0; j < 3; j++) {
            const w = 14 + 9 * j
            g.rect(256 + d * (49 + w) - (d > 0 ? w : 0), 125 + j * 2, w, 1, brass)
        }
    }
    g.glow(256, 128, 92, brass, 0.17, 0.31)
    g.animate('escalator', 224, 117, 1, champagne)
    // Ribbed brass surrounds and scalloped glass lanterns.
    for (const u of [193, 318]) {
        g.rect(u - 5, 144, 11, 50, p.ink)
        g.rect(u - 3, 144, 7, 47, brass)
        g.rect(u - 2, 144, 1.7, 47, p.sun)
        g.rect(u + 1, 144, 1, 47, coal)
        cornice(a, g, u - 8, 144, 17, 7, coal)
        g.rect(u - 7, 180, 15, 14, coal)
        g.span(u - 7, 181, 15, champagne)
        g.rect(u - 5, 158, 11, 14, p.dark)
        g.fade(u - 4, 159, 9, 11, p.sun, brass)
        g.oval(u, 164, 2.54, 5.4, porcelain)
        g.glow(u, 164, 17, champagne, 0.51, 1.3)
    }
    for (let j = 0; j < 4; j++) {
        const x = 180 - j * 5,
            y = 190 + j * 4
        g.rect(x, y, 512 - 2 * x, 4, p.shade)
        g.span(x, y, 512 - 2 * x, mix(brass, p.glass, 0.55))
    }
    for (const d of [-1, 1]) {
        for (let j = 0; j < 4; j++) {
            const u = 256 + d * (69 + 7 * j),
                v = 190 + j * 5
            g.oval(u, v + 1, 6.4, 1.54, p.ink)
            g.rect(u - 1, v - 17, 3, 17, brass)
            g.rect(u, v - 16, 0.8, 16, champagne)
            g.oval(u, v - 17, 2.4, 2.44, champagne)
            if (j > 0)
                g.path(
                    [
                        [u - d * 7, v - 22],
                        [u - d * 4, v - 18],
                        [u, v - 17]
                    ],
                    rose,
                    1.34
                )
        }
    }
}

export function department(a: Artwork) {
    const { p, rng: r, back: g, front: f } = a
    const pavement = mix(p.shade, 0x655a69, 0.29)
    g.fade(0, 179, W, H - 179, mix(brass, pavement, 0.43), p.ink)
    tiles(a, g, new View(256, 124, 181), 27, 34)
    const wall = mix(p.stone, 0x8f7369, 0.49)
    plaster(a, g, 0, 0, W, 185, wall)
    for (let i = 0; i < 15; i++) g.rect(i * 38, 0, 1, 179, mix(p.ink, wall, 0.61))
    for (let j = 0; j < 7; j++) g.rect(0, j * 31, W, 1, mix(p.ink, wall, 0.4))
    for (let i = 0; i < 6; i++) {
        const x = 38 + 87 * i
        if (i === 2 || i === 3) continue
        vault(a, g, x, 31, 34, 52, 55, true)
        g.fade(x - 29, 34, 59, 49, p.ink, mix(0x233657, p.stone, 0.69))
        for (let j = 0; j < 9; j++) g.rect(x - 29 + j * 7, 34, 1, 49, brass)
        for (let j = 0; j < 4; j++) g.rect(x - 29, 37 + j * 13, 58, 0.77, p.stone)
        cornice(a, g, x - 42, 83, 85, 10, coal)
        vitrine(a, g, x, 119, i)
    }
    for (const x of [76, 163, 335, 424]) {
        metal(a, g, x, 0, 13, 185, mix(brass, p.dark, 0.54))
        for (const u of [x + 2, x + 8]) g.rect(u, 0, 1.8, 184, champagne)
        for (let y = 7; y < 177; y += 13) g.oval(x + 6.5, y, 1.54, 2.18, p.sun)
        g.glow(x + 6, 100, 12, champagne, 0.29, 8)
    }
    centralGate(a, g)
    // Reflect the buildings opposite. Store windows carry the blue sky in
    // daylight; at dusk the warm interior becomes the dominant light.
    for (const [left, right, top, end] of [
        [12, 63, 119, 172],
        [95, 155, 119, 172],
        [356, 413, 119, 172],
        [445, 499, 119, 172],
        [202, 310, 77, 117],
        [202, 309, 152, 189]
    ]) {
        for (let x = left; x <= right; x++) {
            const limit = end - (end - top) * (0.32 + 0.29 * sin(floor(x / 11) * 6.8))
            for (let y = top; y < end; y++) {
                const glint = (x + y * 0.48) % 37 < 5
                const mirror = y > limit ? p.shade : p.air
                g.shade(x, y, glint ? p.glass : mirror, (glint ? 0.21 : 0.071) + (glint ? 0.27 : 0.22) * p.light)
            }
        }
    }
    if (p.night)
        for (let j = 0; j < 7; j++) {
            const x = 183 + j * 24
            g.glow(x, 202, 16, champagne, 0.19, 1.61)
            g.glow(x, 143, 15, brass, 0.27, 0.68)
        }
    for (let i = 0; i < 2774; i++) {
        const y = r.int(208, 256),
            x = r.int(0, W - 1),
            u = round(x + r.int(-3, 3))
        const reflected = g.at(u, 407 - y - r.int(1, 9))
        for (let k = 0; k < r.int(1, 9); k++) g.shade(x + k, y, reflected, r.unit() * (p.wet ? 0.61 : 0.29))
    }
    for (const x of [44, 119, 393, 472]) {
        g.glow(x, 196, 49, champagne, 0.29, 0.49)
        g.animate('light', x, 121, 6, champagne)
        f.oval(x, 205, 30, 4, p.ink)
        f.poly(
            [
                [x - 17, 184],
                [x + 17, 184],
                [x + 12, 205],
                [x - 12, 205]
            ],
            coal
        )
        f.rect(x - 16, 187, 32, 2, brass)
        const colors = leaves(a, 0x326055)
        for (let j = 0; j < 4; j++) tuft(f, r, x + r.int(-7, 7), 184 - j * 8, 17 - j * 3, colors, 1)
        for (let j = 0; j < 20; j++) {
            const u = r.int(x - 12, x + 12),
                v = r.int(161, 184)
            f.oval(u, v, 0.83, 0.97, p.sun)
            f.glow(u, v, 3.6, brass, 0.61)
        }
        f.animate('light', x, 172, 5, champagne)
    }
}

export function shoppers(a: Artwork, g: Layer, t: number) {
    const { p } = a
    for (let i = 0; i < 2; i++) {
        const q = ((t + i * 5.3) % 11) / 11
        const x = 218 + 57 * q,
            v = 119 - 32 * q
        const tone = mix(coal, i ? 0x966a4d : 0x446475, 0.21 + q * 0.67)
        const clip = round(v - 3)
        const top = round(v - 16)
        for (let y = top; y < clip; y++) {
            if (y < 82 || y >= 117) continue
            const r = y - top < 4 ? 1.7 : y - top === 4 ? 1.2 : 2.34
            for (let u = round(x - r); u <= round(x + r); u++) {
                if ((u - 202) % 21 < 2) continue
                const ref = g.at(u, y)
                g.shade(u, y, tone, ref === p.glass ? 0.25 : 0.76)
            }
        }
    }
}
