import { type Artwork, type Layer, PI, sin, cos, mix, abs, type Point } from './paints'
import { metal, timber } from './surface'
import { broadleaf, leaves, tuft } from './grove'
import { type as letters } from './architecture'
import { rivet } from './props'

export function telescope(a: Artwork) {
    const { p, front: g } = a
    const steel = mix(p.stone, p.glass, 0.57),
        light = mix(steel, p.sun, 0.56),
        brass = mix(p.gold, p.shade, 0.52)
    const x = 328,
        y = 145
    g.glow(x, 213, 64, p.ink, 0.6, 0.29)
    for (const [u, v] of [
        [335, 194],
        [292, 221],
        [367, 213]
    ]) {
        g.line(x, y, u, v, p.ink, 5)
        g.line(x + 1, y, u + 1, v, steel, 2.47)
        const l = x + (u - x) * 0.51,
            h = y + (v - y) * 0.51
        g.line(x + 1, y, l + 1, h, p.shade, 4)
        g.line(x + 1, y, l + 1, h, p.glass, 0.68)
        g.rect(l - 1, h - 3, 8, 7, p.ink)
        g.rect(l, h - 2, 6, 1.67, brass)
        rivet(g, l + 2, h + 1, light, p.ink)
        g.rect(u - 1, v - 4, 8, 5, p.ink)
        g.span(u - 1, v - 4, 7, steel)
        g.line(l + 1, h, x, 187, p.dark, 2.25)
    }
    g.oval(x, 187, 18, 4, p.ink)
    g.oval(x, 186, 17, 3, p.stone)
    for (let i = 0; i < 4; i++) g.oval(x - 12 + i * 6.7, 186, 1.7, 1, p.ink)
    metal(a, g, x - 5, 131, 12, 23, steel)
    g.oval(x, 154, 10, 3, p.ink)
    g.oval(x, 153, 10, 2, steel)
    g.line(321, 132, 352, 162, p.ink, 4.3)
    g.line(322, 132, 352, 162, p.stone, 1.32)
    for (let i = 0; i < 3; i++) {
        g.line(337 + i * 4, 159 + 4 * i, 349 + i * 4, 147 + i * 4, p.ink, 4.52)
        g.line(338 + i * 4, 158 + 4 * i, 347 + i * 4, 149 + i * 4, p.stone, 0.97)
    }
    // Rotate the entire optical assembly around a common pivot.
    const point = (l: number, o: number): Point => [x + l * 0.848 + o * 0.53, y - 15 - l * 0.53 + o * 0.848]
    const tube = (from: number, to: number, radius: number, body: number) => {
        g.poly([point(from, -radius), point(to, -radius), point(to, radius), point(from, radius)], p.ink)
        for (let i = -radius + 1; i <= radius - 1; i += 0.62) {
            const q = i / radius
            const tone = mix(body, q > 0 ? p.ink : p.glass, (q > 0 ? 0.52 : 0.32) * abs(q))
            g.line(...point(from + 0.5, i), ...point(to - 0.56, i), tone, 0.8)
        }
        g.line(...point(from, -radius * 0.61), ...point(to, -radius * 0.61), mix(body, light, 0.58), 1.17)
        g.line(...point(from, radius * 0.62), ...point(to, radius * 0.62), mix(body, p.ink, 0.59), 0.78)
    }
    tube(-58, -25, 4, p.dark)
    tube(-59, -53, 5.36, p.ink)
    tube(-47, -37, 5, steel)
    tube(-35, 44, 10.4, steel)
    tube(41, 72, 13.68, steel)
    for (const n of [-36, -21, 21, 39, 65]) tube(n, n + 5, n >= 39 ? 14 : 11.45, p.ink)
    tube(69, 74, 14, p.shade)
    g.line(...point(74, -12), ...point(74, 12), p.ink, 1.18)
    g.line(...point(74, -10), ...point(74, -5), p.mint, 0.77)
    g.line(...point(-15, -7), ...point(-15, -18), p.ink, 2)
    tube(-23, -18, 12.3, brass)
    g.line(...point(-27, -18), ...point(-2, -18), p.dark, 4)
    g.line(...point(-26, -18), ...point(-2, -18), light, 0.83)
    g.oval(x, y - 14, 8, 8, p.dark)
    g.oval(x, y - 14, 5, 5, brass)
    g.oval(x, y - 14, 3, 3, p.ink)
    rivet(g, x - 0.46, y - 14.4, light, p.shade)
    g.path(
        [
            [321, 136],
            [302, 148],
            [300, 159],
            [310, 167],
            [310, 176]
        ],
        p.ink,
        1.2
    )
    metal(a, g, 306, 169, 9, 16, p.dark)
    g.rect(308, 171, 5, 5, p.mint)
    for (let k = 0; k < 2; k++) g.rect(308, 177.75 + k * 2.47, 5, 1, p.ink)
    g.animate('light', 310, 173, 3, p.mint)
    g.oval(265, 226, 29, 4, p.ink)
    metal(a, g, 242, 203, 46, 21, p.shade)
    g.rect(241, 202, 48, 6, p.ink)
    g.rect(259, 198, 13, 3, steel)
    g.rect(261, 199, 9, 3, p.ink)
    for (const u of [248, 278]) {
        g.rect(u, 206, 4, 6, p.stone)
        g.span(u, 206, 4, p.glass)
        g.rect(u + 1, 208, 2, 2, p.dark)
    }
    letters(g, 'N 4', 258, 213, light, 0.62)
}

function planter(a: Artwork, g: Layer, x: number, y: number, w: number, n: number) {
    const { rng: r, p } = a
    const c = leaves(a, n % 2 ? 0x77a34c : 0x398954)
    const wood = mix(p.dark, 0x98583d, 0.34 + p.light * 0.41)
    g.oval(x, y, w * 0.58, 4, p.ink)
    for (let j = 0; j < 3; j++) timber(a, g, x - w * 0.5, y - 19 + 6 * j, w, 6, mix(wood, p.ink, 0.13 * j), false)
    for (const u of [x - w * 0.5 + 2, x + w * 0.5 - 7]) {
        timber(a, g, u, y - 21, 5, 21, wood)
        rivet(g, u + 1.75, y - 5, p.gold, p.dark)
        rivet(g, u + 1.75, y - 17, p.gold, p.dark)
    }
    g.rect(x - w * 0.5 - 1, y - 22, w + 2, 3, p.ink)
    for (let j = 0; j < w / 4; j++) {
        const u = x + r.int(-w * 0.44, w * 0.44),
            v = y - r.int(22, 45)
        g.line(u, y - 21, u - 1.83, v, c[2], 0.93)
        tuft(g, r, u, y - 25, 8, c)
        const color = n % 3 === 0 ? 0xe0969e : n % 3 === 1 ? 0xfcbe4f : 0xb995c7
        if (j % 3 !== 0) {
            const tone = mix(color, p.sun, r.unit() * 0.53)
            for (let k = 0; k < 5; k++) {
                const t = k * PI * 0.4
                g.oval(u + cos(t) * 2, v + sin(t) * 2, 1.4, 1.27, tone)
            }
            g.oval(u, v, 0.88, 0.78, p.gold)
        }
    }
    timber(a, g, x - w * 0.5 - 1, y - 22, w + 2, 3, mix(wood, p.gold, 0.16), false)
}
export function rooftopGarden(a: Artwork) {
    const { front: g, p, rng: r } = a
    broadleaf(a, g, 73, 184, 146)
    const wood = mix(p.shade, 0x914e35, 0.6)
    for (const u of [135, 404]) {
        timber(a, g, u, 31, 9, 185, wood)
        for (const d of [-1, 1]) g.line(u + 3, 64, u + 23 * d, 42, wood, 4)
        for (let j = 0; j < 23; j++) tuft(g, r, u + 4 + sin(j * 0.81) * 6, 52 + 5 * j, 5, leaves(a, 0x6f9a49))
    }
    timber(a, g, 100, 33, 350, 9, wood)
    for (let i = 0; i < 18; i++) {
        const x = 106 + 19.35 * i
        timber(a, g, x, 25, 11, 9, wood)
        g.rect(x, 30, 11, 3, p.dark)
        if (i % 3) tuft(g, r, x, 34, 9, leaves(a))
    }
    for (let k = 0; k < 35; k++) {
        const u = 144 + k * 7.46,
            v = 46 + 28 * sin((PI * k) / 35),
            next = 46 + 28 * sin((PI * (k + 1)) / 35)
        g.line(u, v, u + 7.46, next, p.ink, 0.91)
        if (k % 3 === 0) {
            g.rect(u - 1.5, v, 3, 5, p.dark)
            g.oval(u, v + 6.5, 2.8, 3.2, p.gold)
            g.oval(u, v + 6.11, 1.52, 2.1, p.sun)
            g.glow(u, v + 6, 23, p.gold, p.night ? 0.61 : 0.24)
            if (p.night) g.animate('light', u, v + 7, 5, p.gold)
        }
    }
    for (let k = 0; k < 4; k++) planter(a, g, [71, 148, 358, 428][k], 212, k % 2 ? 71 : 63, k + 1)
    for (let j = 0; j < 4; j++) timber(a, g, 206, 156 + j * 6, 99, 5, mix(wood, p.dark, j * 0.07), false)
    for (const u of [211, 294]) {
        g.rect(u, 151, 4, 64, p.dark)
        g.line(u, 185, u - 7, 217, p.ink, 3.44)
        g.oval(u + 1.5, 151, 3.14, 3.14, p.dark)
        rivet(g, u + 1, 151, p.gold, p.ink)
    }
    g.poly(
        [
            [206, 179],
            [304, 179],
            [309, 190],
            [203, 190]
        ],
        wood
    )
    for (let i = 0; i < 3; i++) g.span(204, 181 + 3 * i, 102, p.shade)
    timber(a, g, 202, 190, 109, 4, wood)
    planter(a, g, 18, 233, 66, 3)
    planter(a, g, 482, 238, 80, 1)
    g.oval(181, 228, 21, 4, p.ink)
    g.oval(177, 207, 11, 10, p.mint)
    g.oval(177, 207, 8, 7, p.dark)
    g.line(181, 218, 200, 204, p.mint, 3)
    g.line(199, 201, 202, 205, p.stone, 2)
    g.fade(167, 206, 20, 20, p.mint, 0x27596a)
    g.oval(177, 206, 10, 2, p.shade)
    g.oval(177, 225, 10, 2, 0x27596a)
    g.rect(169, 210, 2, 11, p.glass)
}
