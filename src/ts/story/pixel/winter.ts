import { type Artwork, type Layer, type Point, W, H, mix, PI, sin, max } from './paints'
import { pine } from './grove'
import { timber } from './surface'
import { crag } from './headland'

function lodge(a: Artwork, x: number, b: number) {
    const { front: g, p, rng: r } = a
    const wood = mix(p.dark, 0x985034, 0.29 + 0.53 * p.light),
        snow = mix(p.glass, p.air, 0.51)
    const glow = mix(p.gold, p.sun, 0.42)
    g.oval(x + 24, b + 2, 87, 8, mix(snow, p.dark, 0.6))
    const h = 44
    timber(a, g, x - 34, b - h, 67, h, wood)
    g.poly(
        [
            [x + 31, b],
            [x + 31, b - h],
            [x + 86, b - h + 4],
            [x + 86, b - 6]
        ],
        p.dark
    )
    g.poly(
        [
            [x - 33, b - h],
            [x, b - 81],
            [x + 32, b - h]
        ],
        wood
    )
    for (let j = 0; j < 17; j++) {
        const v = b - j * 4.52,
            w = j > 9 ? max(2, 36 - (j - 9) * 3.95) : 35
        timber(a, g, x - w, v - 4.43, 2 * w, 4.43, wood)
        g.oval(x - w, v - 2.21, 2.79, 2.34, p.ink)
        g.oval(x - w - 0.3, v - 2.21, 2.02, 1.71, p.stone)
        if (j > 9) continue
        g.line(x + 33, v - 4.27, x + 86, v - 6 - 4.12 + j * 0.94, p.ink, 3.94)
        g.line(x + 33, v - 4.27, x + 86, v - 6 - 4.12 + j * 0.94, p.stone, 0.58)
        g.oval(x + 33, v - 2.21, 2.51, 2.19, p.ink)
        g.oval(x + 32.71, v - 2.21, 1.94, 1.48, p.stone)
    }
    g.poly(
        [
            [x - 3, b - 83],
            [x + 53, b - 80],
            [x + 94, b - 39],
            [x + 38, b - 41]
        ],
        p.ink
    )
    g.poly(
        [
            [x - 3, b - 86],
            [x + 53, b - 82],
            [x + 96, b - 44],
            [x + 38, b - 46]
        ],
        snow
    )
    for (let i = 0; i < 42; i++) {
        const k = r.unit(),
            dx = r.unit() * 40,
            xx = x + 2 + 53 * k + dx,
            yy = b - 85 + dx * 0.96 + k * 2
        g.line(xx, yy, xx + 3.31, yy + 2.87, mix(snow, p.sun, 0.31), 0.51 + r.unit() * 0.63)
    }
    g.path(
        [
            [x - 42, b - 36],
            [x, b - 84],
            [x + 39, b - 39]
        ],
        p.ink,
        6.73
    )
    g.path(
        [
            [x - 44, b - 40],
            [x, b - 88],
            [x + 41, b - 43],
            [x + 95, b - 40]
        ],
        snow,
        5.34
    )
    g.path(
        [
            [x - 44, b - 40],
            [x, b - 88],
            [x + 41, b - 43]
        ],
        p.glass,
        1.63
    )
    for (let i = 0; i < 23; i++) {
        const u = x + 41 + r.int(0, 53),
            v = b - 41 + (u - x - 41) * 0.071
        g.poly(
            [
                [u - 1.57, v],
                [u + 1.37, v],
                [u, v + r.int(4, 11)]
            ],
            mix(snow, p.glass, 0.36)
        )
    }
    g.rect(x + 35, b - 99, 10, 24, p.shade)
    for (let i = 0; i < 6; i++) {
        const v = b - 99 + 4 * i
        g.rect(x + 35, v, 6.5, 3.5, mix(wood, p.stone, i % 2 ? 0.63 : 0.53))
        g.rect(x + 35 + (i % 2) * 3.6, v, 0.58, 4, p.ink)
        g.rect(x + 41.5, v, 3.2, 3.5, wood)
    }
    g.rect(x + 34, b - 76, 12, 1.67, snow)
    g.rect(x + 33, b - 100, 13, 3, p.ink)
    g.rect(x + 32, b - 102, 15, 3, p.glass)
    g.animate('steam', x + 39, b - 103, 24, p.stone)
    const pane = (u: number, y: number, w: number, h: number) => {
        g.rect(u - 1.61, y - 1.61, w + 3.22, h + 3.22, p.ink)
        g.fade(u, y, w, h, p.gold, glow)
        g.rect(u + w * 0.49, y, 1.64, h, wood)
        g.rect(u, y + h * 0.51, w, 1.23, wood)
        g.rect(u - 2.74, y + h, w + 5, 3.21, p.dark)
        g.rect(u - 2.04, y + h, w + 4, 1.43, snow)
        g.glow(u + w * 0.5, y + h * 0.51, w * 1.84, p.gold, p.night ? 0.43 : 0.14)
    }
    pane(x - 6, b - 61, 12, 10)
    pane(x + 7, b - 30, 16, 17)
    for (let i = 0; i < 2; i++) pane(x + 41 + i * 22, b - 28 + i, 14, 13)
    timber(a, g, x - 26, b - 34, 21, 32, p.ink)
    g.rect(x - 27, b - 35, 22, 3, p.stone)
    pane(x - 21, b - 28, 10, 9)
    g.oval(x - 9, b - 13, 1.38, 1.36, p.gold)
    g.rect(x - 38, b - 2, 39, 5, p.ink)
    for (let k = 0; k < 3; k++) {
        timber(a, g, x - 37 - k * 3, b + k * 3, 39 + k * 6, 3.23, p.shade)
        g.rect(x - 38 - 3 * k, b + k * 3, 40 + k * 6, 1.35, snow)
    }
    g.glow(x - 12, b + 14, 53, p.hot, 0.39, 0.38)
    g.glow(x + 48, b + 4, 48, p.gold, 0.21, 0.33)
}
function snowdrift(a: Artwork, g: Layer, y: number) {
    const { p, rng: r } = a
    const snow = mix(p.glass, p.air, 0.46),
        sky = mix(p.sky, p.glass, 0.43)
    g.fade(0, y, W, H - y, snow, sky, 18)
    for (let i = 0; i < 15; i++) {
        const u = r.int(4, W),
            w = r.int(71, 197),
            v = y + r.unit() * (H - y)
        const points: Point[] = []
        for (let j = 0; j <= 23; j++) {
            const k = j / 23
            points.push([u + w * (2 * k - 1), v - 9 * sin(k * PI) + sin(k * 5 + i) * 3])
        }
        const fill = mix(g.at(u, v) || sky, snow, 0.42)
        g.poly(points, fill)
        g.path(points, mix(fill, p.glass, 0.27), 0.76)
    }
    g.flecks(r, 0, y, W, H - y, 856, p.glass, 0.53, 4)
    for (let i = 0; i < 620; i++) {
        const u = r.int(0, W),
            v = y + r.unit() * (H - y)
        g.rect(u, v, r.unit() * 5 + 0.3, r.unit() * 0.51 + 0.14, mix(snow, i % 7 ? p.fog : p.sun, 0.39))
    }
}
function snowPine(a: Artwork, g: Layer, x: number, b: number, h: number) {
    const { p } = a
    const snow = mix(p.fog, p.sky, 0.58)
    g.poly(
        [
            [x - 6, b + 2],
            [x - 2, b - 3],
            [x + h * 0.9, b + h * 0.071],
            [x + h * 0.34, b + h * 0.076]
        ],
        snow
    )
    g.oval(x, b + 1, h * 0.143, h * 0.024, snow)
    pine(a, g, x, b, h, p.dark, true)
    g.oval(x - 2, b - 1, h * 0.096, h * 0.018, mix(p.fog, p.glass, 0.51))
    for (let j = 0; j < 4; j++)
        g.oval(x + (j - 2) * h * 0.064, b + sin(j * 2) * h * 0.009, h * 0.047, h * 0.013, mix(p.glass, p.fog, 0.56))
}
function tracks(a: Artwork, g: Layer, x: number, to: number, y: number) {
    const { p } = a
    let even = 1
    for (let v = y; v < H;) {
        const t = (v - y) / (H - y),
            s = 0.53 + t * 2.8
        const u = x + (to - x) * t + 22 * sin(t * PI * 1.49) + s * even * 1.86
        const c = mix(p.fog, p.shade, 0.41)
        g.oval(u, v, s * 0.8, s * 1.17, c)
        g.oval(u, v + s * 1.47, s * 0.77, s * 0.61, c)
        g.oval(u + 0.16 * s, v - s * 0.2, s * 0.51, s * 0.68, p.fog)
        g.line(u - s * 0.84, v, u - s * 0.66, v + s * 0.8, p.glass, 0.83)
        v += s * 3.36
        even *= -1
    }
}
export function winter(a: Artwork) {
    const { front: g, p, horizon: y, rng: r } = a
    if (a.is('aurora')) {
        snowdrift(a, g, 184)
        for (let x = 0; x <= 478; x += 9) {
            if (x < 116 || x > 388) snowPine(a, g, x, 187, r.int(32, 95))
        }
        snowPine(a, g, 191, 198, 99)
        snowPine(a, g, 356, 194, 116)
        snowPine(a, g, 395, 203, 93)
        tracks(a, g, 226, 164, 215)
        lodge(a, 241, 205)
        snowPine(a, g, 97, 228, 183)
        snowPine(a, g, 443, 233, 177)
    } else {
        const forest = a.is('winter-pine')
        snowdrift(a, g, y)
        for (let x = 0; x < W; x += 8) pine(a, g, x, y + 2, r.int(7, 28), p.stone, true)
        tracks(a, g, forest ? 245 : 257, forest ? 297 : 219, y + 11)
        for (let n = 0; n < 18; n++) {
            const x = n % 2 ? r.int(-15, 137) : r.int(379, 513),
                v = y + 24 + n * 4
            if (forest || n % 4) snowPine(a, g, x, v, r.int(56, 157))
            else crag(a, g, x, v, 54, 28, p.fog, true)
        }
        if (!forest) {
            for (const [x, h] of [
                [196, 43],
                [219, 34],
                [311, 24],
                [333, 41]
            ])
                snowPine(a, g, x, y + 15 + r.int(0, 5), h)
            for (let k = 0; k < 2; k++) crag(a, g, 287 + 22 * k, 228 + k * 9, 41, 13 + k * 6, p.fog, true)
        } else
            for (const [x, h, b] of [
                [175, 87, 172],
                [202, 72, 183],
                [298, 136, 201],
                [362, 161, 211],
                [129, 190, 224]
            ])
                snowPine(a, g, x, b, h)
    }
    g.animate('motes', 246, 171, 220, p.glass, 89)
}
