import { sandstone, ruins, templeTrim } from './relics'
import { portico } from './manor'
import { arena } from './arena'
import { railStop, waterTower, timberWatch, campLine } from './outpost'
import { cast, lip, plaster, timber } from './surface'
import { Artwork, Layer, W, H, PI, mix, cos, sin, max, min, abs, round } from './paints'
import { hills, water, cloud } from './horizon'
import { broadleaf, leaves, pine, tuft, hedge, palm, lawn, path, post, flame } from './grove'
import { material, arch, turret, lancet, stonework } from './masonry'
import { type } from './architecture'

function battlements(a: Artwork, g: Layer, x: number, y: number, w: number, h: number) {
    const { p, rng: r } = a,
        m = material(a)
    const v = y - h
    const unit = max(3, round(h * 0.13))
    const rim = p.cold || a.is('citadel') ? p.glass : m.lit
    stonework(g, r, x, v, w, h, m.body, m.seam, m.lit, unit)
    for (let j = x; j < x + w - 1; j += unit * 2 + 1) {
        g.rect(j, v - unit, unit + 1, unit + 2, m.body)
        g.rect(j, v - unit, 2, unit + 2, m.seam)
        g.span(j, v - unit, unit + 1, rim)
        g.rect(j, v + 5, max(2, unit - 2), 3, m.dark)
    }
    g.rect(x - 1, v, w + 2, 5, m.dark)
    g.span(x - 1, v, w + 2, rim)
    g.span(x - 1, v + 2, w + 2, m.body)
    lip(a, g, x, v + 5, w, h * 0.29)
    for (let j = x + 7; j < x + w - 4; j += unit * 4) {
        g.rect(j, v + h * 0.45, 3, h * 0.32, p.ink)
        g.rect(j, v + h * 0.46, 1, h * 0.31, m.lit)
        if (p.night) g.rect(j + 1, v + h * 0.52, 1, h * 0.18, p.gold)
    }
}
function door(a: Artwork, g: Layer, x: number, y: number, w: number, h: number) {
    const { p } = a,
        m = material(a),
        v = y - h
    arch(g, x, y, w, h, 6, m.body, m.lit, m.dark, p.ink, 4)
    const wood = mix(0x934537, p.dark, p.night ? 0.68 : 0.44)
    for (let j = -w + 2; j < w - 1; j++) {
        const top = round(v + 2 + w - Math.sqrt(w * w - j * j) + abs(j) * 0.23)
        const c = j % 4 === 0 ? p.ink : j % 4 === 1 ? m.seam : wood
        g.rect(x + j, top, 1, y - top, c)
    }
    lip(a, g, x - w + 2, v + 7, w * 2 - 2, h * 0.36)
    g.rect(x - 1, v + 2, 3, h - 2, p.ink)
    for (const d of [-1, 1]) {
        for (let i = 0; i < 2; i++) {
            const u = x + d * (w - 1),
                t = v + round(h * (0.53 + i * 0.31))
            g.line(u, t, x + d * 4, t, p.ink, 2)
            g.dot(u - 4 * d, t, p.lit)
            g.dot(x + 6 * d, t, p.glass)
        }
        g.ring(x + d * 5, y - h * 0.37, 2, p.gold)
    }
    g.span(x - w, y - 1, 2 * w, p.ink)
}

function castle(a: Artwork) {
    const { p, front: f, back: g, rng: r, horizon: y } = a,
        m = material(a)
    const distant = a.is('fortress-port', 'citadel')
    const high = a.is('citadel')
    const x = high ? 337 : distant ? 170 : 277
    const v = distant ? y - 12 : 164
    for (let j = 0; j < 38; j++) pine(a, g, r.int(0, 511), y + 9, r.int(6, 34), mix(p.fog, p.ink, 0.53), high)
    const silhouette = [
        [-107, 10, 11, 48],
        [-71, 0, 15, 60],
        [-54, -34, 9, 29],
        [-18, 0, 10, 99],
        [7, -9, 18, 63],
        [55, 2, 10, 77],
        [79, 10, 13, 56],
        [98, 5, 9, 34]
    ]
    for (const [dx, dy, rad, h] of silhouette) {
        const n = distant ? 0.73 : 1
        turret(a, g, x + dx * n, v + dy * n - 13, round(rad * n), h * n, h > 83 ? 'spire-flag' : 'spire')
    }
    const w = distant ? 91 : 143
    battlements(a, g, x - w, v + 2, w * 2, distant ? 31 : 46)
    battlements(a, g, x - w * 0.47, v, w * 0.94, distant ? 43 : 67)
    const left = round(w * 0.39)
    for (const d of [-1, 1]) {
        turret(a, g, x + d * (w - 5), v + 6, distant ? 12 : 19, distant ? 49 : 66, 'merlon')
        turret(a, g, x + d * left, v + 1, distant ? 12 : 20, distant ? 51 : 77, d === -1 ? 'spire' : 'merlon')
        for (let i = 0; i < 2; i++) {
            const u = x + d * (left + 21 + i * 26)
            if (abs(u - x) < w - 15) lancet(a, g, u, v - 9, 4, 17, p.night)
        }
        if (!distant) {
            for (const j of [1, 2]) {
                const u = x + d * (left + 19 + j * 19)
                g.rect(u - 4, v - 40, 9, 29, p.ink)
                g.poly(
                    [
                        [u - 3, v - 40],
                        [u + 4, v - 40],
                        [u + 4, v - 16],
                        [u, v - 10],
                        [u - 3, v - 16]
                    ],
                    0x942946
                )
                g.span(u - 3, v - 37, 7, p.gold)
                g.rect(u - 1, v - 30, 3, 6, p.gold)
            }
        }
    }
    const scale = distant ? 0.64 : 1
    door(a, g, x, v, round(18 * scale), round(39 * scale))
    if (!distant) {
        for (let i = -1; i <= 1; i++) lancet(a, g, x + i * 14, v - 47, 4, 12, p.night)
    }
    if (high) {
        g.fade(0, y, W, H - y, mix(p.stone, p.fog, 0.31), p.shade, 13)
        for (let j = 0; j < 83; j++) {
            const u = r.int(192, 521),
                height = r.int(34, 94)
            const base = 215 + abs(u - x) * 0.16,
                top = max(v + 2, v - 8 + abs(u - x) * 0.39 + r.int(-5, 9)),
                width = r.int(6, 21)
            const tip = mix(p.shade, p.glass, 0.27 + r.unit() * 0.23)
            g.poly(
                [
                    [u - width, base],
                    [u - width * 0.27, top],
                    [u + width * 0.27, top - 3],
                    [u + width, base]
                ],
                p.dark
            )
            g.poly(
                [
                    [u - width, base],
                    [u - width * 0.27, top],
                    [u + width * 0.27, top - 3],
                    [u + width * 0.31, top + 11],
                    [u - 2, base]
                ],
                tip
            )
            g.poly(
                [
                    [u - width * 0.49, top + 7],
                    [u - width * 0.27, top],
                    [u + width * 0.27, top - 3],
                    [u + width * 0.4, top + 9],
                    [u, top + 4],
                    [u - 3, top + 5]
                ],
                p.glass
            )
            g.line(u - width * 0.37, top + 7, u - width * 0.5, top + height * 0.39, p.stone)
        }
        for (let i = 0; i < 67; i++) {
            const u = r.int(204, 507)
            const b = v + abs(u - x) * 0.43 + r.int(11, 57)
            pine(a, g, u, b, r.int(9, 29), p.dark, true)
        }
        for (let j = 0; j < 4; j++) {
            const u = x - 20 - 38 * j,
                b = v + 21 + 10 * j
            arch(g, u, b + 54, 14, 68, 5, m.body, p.glass, m.dark)
            g.line(u - 22, b - 9, u + 22, b - 19, p.shade, 4)
            g.line(u - 23, b - 10, u + 22, b - 20, p.glass, 2)
        }
        for (let i = 0; i < 37; i++) pine(a, g, r.int(2, 211), r.int(182, 215), r.int(25, 82), p.dark, true)
        for (let i = 0; i < W; i++) {
            const t = 177 + sin((i - 121) * 0.009) * 23 + sin(i * 0.031) * 6 + r.int(-1, 1)
            g.rect(i, t, 1, H - t, p.stone)
            g.rect(i, t, 1, 11 + r.int(0, 3), p.glass)
            if (i % 7 < 4) g.span(i, t + r.int(13, 31), 9, mix(p.glass, p.stone, 0.48))
        }
        g.flecks(r, 0, 191, W, 62, 843, p.glass, 0.39, 11)
        for (let i = 0; i < 13; i++)
            pine(a, f, i < 9 ? r.int(0, 143) : r.int(419, 511), r.int(219, 265), r.int(71, 174), p.ink, true)
        return
    }
    water(a, v + 5)
    if (distant) {
        for (const d of [359, 414, 441]) {
            const b = r.int(183, 234)
            f.oval(d, b, 35, 7, p.ink)
            f.rect(d - 1, b - 89, 2, 87, p.dark)
            f.poly(
                [
                    [d + 2, b - 81],
                    [d + 2, b - 18],
                    [d + 34, b - 14]
                ],
                p.lit
            )
            f.poly(
                [
                    [d - 3, b - 69],
                    [d - 28, b - 17],
                    [d - 4, b - 15]
                ],
                p.stone
            )
            f.animate('flag', d, b - 89, 21, 0xc14744)
        }
        f.rect(0, 216, 274, 40, p.dark)
        for (let i = 0; i < 11; i++) f.line(i * 24, 216, i * 34 - 32, 256, p.shade, 2)
        for (const u of [20, 156, 248]) f.rect(u, 202, 10, 38, p.ink)
        post(a, f, 69, 222, 91)
    } else {
        for (let j = 0; j < 11; j++) {
            const t = j / 11,
                k = (j + 1) / 11
            const u = x - 36 * t * t,
                u1 = x - 36 * k * k
            const half = 20 + 114 * t * t,
                h1 = 20 + 114 * k * k
            const v0 = v + 95 * t * t,
                v1 = v + 95 * k * k
            g.poly(
                [
                    [u - half, v0],
                    [u + half, v0],
                    [u1 + h1, v1],
                    [u1 - h1, v1]
                ],
                j % 2 ? m.seam : m.body
            )
            g.line(u - half, v0, u + half, v0, m.lit)
            g.flecks(r, u - half + 3, v0, half * 2 - 8, max(1, v1 - v0 - 1), 12 + j * 9, m.lit, 0.31, 7)
            for (let i = 0; i < 4; i++)
                g.line(
                    u - half + ((i * 2 + (j % 2)) * half) / 4,
                    v0,
                    u1 - h1 + ((i * 2 + (j % 2)) * h1) / 4,
                    v1,
                    m.dark
                )
            for (const d of [-1, 1]) {
                const l = u + d * half,
                    end = u1 + d * h1
                const upper = v0 - 6 - t * 16
                g.poly(
                    [
                        [l, upper],
                        [end, v1 - 6 - k * 16],
                        [end, v1 + 4],
                        [l, v0 + 4]
                    ],
                    m.dark
                )
                g.line(l, upper, end, v1 - 6 - k * 16, m.lit, 3)
                if (j % 4 === 2) {
                    g.rect(l - 6, upper - 10, 13, 11 + t * 26, m.dark)
                    g.rect(l - 5, upper - 10, 10, 13 + t * 23, m.body)
                    g.rect(l - 6, upper - 10, 12, 3, m.lit)
                    if (j > 2 || p.night) flame(g, l, upper - 12, 0.29 + t * 0.4)
                }
            }
        }
        for (const [u, h] of [
            [9, 166],
            [69, 122],
            [481, 181],
            [503, 151]
        ])
            pine(a, f, u, 234, h)
        hedge(a, f, 219, -12, 96, 30)
        hedge(a, f, 235, 389, 528, 29)
    }
}
export function oldtown(a: Artwork) {
    hills(a, a.is('citadel') ? 1.77 : 0.91, a.is('citadel'))
    if (a.is('castle', 'citadel', 'fortress-port')) castle(a)
    else if (a.is('medieval', 'western', 'cabin')) lane(a)
    else if (a.is('mansion')) manor(a)
    else if (a.is('steampunk', 'clocktower', 'clockwork', 'tower')) clockTown(a)
    else if (a.is('arena')) arena(a)
    else if (a.is('aqueduct')) aqueduct(a)
    else if (a.is('desert-ruins')) sandstone(a)
    else if (a.is('ruins')) ruins(a)
    else if (a.is('sky-temple', 'ancient', 'temple')) antiquity(a)
    else bastion(a)
}

function halfTimber(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, log = false) {
    const { p, rng: r } = a,
        m = material(a)
    const ox = mix(p.ink, 0x552831, 0.51)
    const board = mix(m.body, 0xb1724b, 0.57)
    const lime = mix(m.body, p.sun, 0.47)
    const roof = mix(p.dark, r.one([0xa83b40, 0xb15e40, 0x345975, 0x7e3a54]), p.night ? 0.48 : 0.7)
    const top = y - h,
        b = x - w / 2
    const ridge = top - w * 0.53
    g.rect(b, top, w, h, ox)
    plaster(a, g, b + 3, top + 3, w - 6, h - 6, log ? board : lime)
    if (log)
        for (let v = top + 8; v < y; v += 6) {
            timber(a, g, b, v - 4, w, 5, board)
            g.rect(b, v, w, 2, ox)
            g.span(b + 1, v + 2, w - 3, m.lit)
            for (const u of [b, b + w]) g.oval(u, v, 3, 3, board)
        }
    g.rect(x + w * 0.21, ridge + 2, 11, w * 0.49, m.seam)
    g.rect(x + w * 0.21 - 2, ridge + 3, 15, 6, m.body)
    g.span(x + w * 0.21 - 2, ridge + 3, 15, m.lit)
    if (log || w > 98) g.animate('steam', x + w * 0.21 + 5, ridge + 2, 32, p.glass)
    g.poly(
        [
            [b - 5, top + 4],
            [x, ridge],
            [x + w * 0.5 + 5, top + 4]
        ],
        ox
    )
    g.poly(
        [
            [b + 6, top],
            [x, ridge + 9],
            [x + w * 0.5 - 6, top]
        ],
        lime
    )
    for (let j = -2; j <= 2; j++) {
        const u = x + j * w * 0.123
        const pos = ridge + w * 0.145 * abs(j) + 7
        timber(a, g, u, pos, max(2, w * 0.04), top - pos, ox)
    }
    for (const d of [-1, 1]) {
        g.line(x, ridge - 5, x + d * (w / 2 + 11), top + 4, ox, 7)
        g.line(x, ridge - 7, x + d * (w / 2 + 11), top + 2, roof, 6)
        g.line(x, ridge - 7, x + d * (w / 2 + 11), top + 2, p.cold ? p.glass : m.lit, 2)
    }
    const band = top + h * 0.44
    if (w > 52) {
        g.rect(b - 3, band, w + 6, 6, ox)
        g.span(b - 3, band, w + 6, board)
        g.rect(x - 1, top, 3, h * 0.45, ox)
        for (const d of [-1, 1]) {
            const u = x + d * w * 0.429
            g.line(u, top + 1, x + d * w * 0.17, band, ox, 3)
            const light = p.night ? p.hot : p.glass
            g.rect(x + d * w * 0.19 - 9, top + 4, 19, h * 0.36, ox)
            g.fade(x + d * w * 0.19 - 7, top + 6, 15, h * 0.36 - 4, mix(light, ox, 0.52), light, 6)
            g.rect(x + d * w * 0.19, top + 6, 2, h * 0.36 - 2, ox)
            g.span(x + d * w * 0.19 - 8, top + 12, 17, ox)
            if (p.night) g.glow(x + d * w * 0.19, top + 14, 16, p.gold, 0.37)
        }
        g.rect(b - 3, top - 2, w + 6, 6, ox)
        g.span(b - 3, top - 2, w + 6, m.lit)
        door(a, g, x - w * 0.13, y, round(w * 0.09), round(h * 0.38))
        lancet(a, g, x + w * 0.23, y - 11, 7, 15, p.night)
        if (w > 88) {
            g.rect(x + w * 0.11, y - 9, 28, 6, ox)
            for (let j = 0; j < 10; j++)
                g.oval(x + w * 0.15 + j * 2, y - 11 + r.int(-3, 1), 2, 2, j % 2 ? p.hot : 0x598474)
        }
    } else {
        g.rect(x - 4, y - h * 0.36, 8, h * 0.36, ox)
        for (let j = -1; j <= 1; j += 2) g.rect(x + j * w * 0.24 - 3, top + 4, 6, 9, p.night ? p.gold : p.shade)
    }
    if (w > 45) lancet(a, g, x, top - 5, 5, 11, p.night)
    lip(a, g, b, top + 3, w, h * 0.28)
    cast(a, g, b, top, w, h, 0.3, true)
}
function lane(a: Artwork) {
    const { back: g, front: f, rng: r, p, horizon: y } = a,
        m = material(a)
    const cabin = a.is('cabin'),
        west = a.is('western')
    const road = mix(m.body, 0xe6a458, west ? 0.37 : 0.16)
    if (!cabin) {
        if (west) {
            for (const [u, h] of [
                [107, 69],
                [213, 47],
                [252, 32],
                [330, 59],
                [388, 79]
            ]) {
                const c = mix(0xac5c3f, p.fog, 0.49)
                g.poly(
                    [
                        [u - 50, y + 8],
                        [u - 17, y - h * 0.71],
                        [u - 13, y - h],
                        [u + 14, y - h],
                        [u + 18, y - h * 0.39],
                        [u + 49, y + 8]
                    ],
                    c
                )
                g.poly(
                    [
                        [u - 16, y - h * 0.73],
                        [u - 11, y - h],
                        [u, y - h],
                        [u + 7, y + 5],
                        [u - 31, y + 5]
                    ],
                    mix(c, p.shade, 0.36)
                )
                g.span(u - 12, y - h, 26, p.glass)
            }
            for (let j = 0; j < 14; j++) g.rect(127 + j * 19, y - 5, 2, 24, p.dark)
            g.span(128, y - 3, 236, m.dark)
            waterTower(a, 231, 148)
        }
        if (!west) {
            for (const u of [172, 236, 294, 323]) turret(a, g, u, y, 10, r.int(37, 81), 'spire')
            battlements(a, g, 0, y, W, 29)
            for (let k = 0; k < 13; k++) if (k !== 5 && k !== 6) halfTimber(a, g, k * 44, 155, 46, r.int(26, 41))
            battlements(a, g, 207, 154, 97, 50)
            door(a, g, 255, 150, 11, 28)
            for (const u of [226, 285]) turret(a, g, u, 150, 9, 53, 'merlon')
            for (const u of [244, 255, 266]) lancet(a, g, u, 116, 2, 8, p.night)
        }
        g.fade(0, 149, W, 107, road, p.shade, 16)
        for (let j = 0; j < 15; j++) {
            const t = j / 15,
                v = 149 + 104 * t * t
            const size = 5 + round(t * 15)
            for (let u = -12; u < W; u += size)
                g.span(u + (j % 2) * size * 0.5, v, size - 2, mix(p.shade, road, r.unit()))
        }
        g.flecks(r, 0, 150, W, 104, 1250, p.ink, 0.33, 5)
        if (!west) {
            for (let j = 0; j < 5; j++) {
                g.rect(227 - j * 2, 149 + j * 2, 56 + j * 4, 3, m.dark)
                g.span(227 - j * 2, 149 + j * 2, 56 + j * 4, m.lit)
            }
            for (let i = 0; i < 105; i++) {
                const u = r.int(144, 379),
                    v = r.int(176, 255)
                const size = 5 + (v - 176) / 9
                g.span(u, v, size, mix(road, p.sun, r.unit() * 0.21))
                g.span(u, v + 3, size, mix(m.seam, p.dark, 0.19))
            }
            for (let i = 0; i < 25; i++)
                g.glow(i % 2 === 0 ? r.int(15, 159) : r.int(372, 478), r.int(179, 217), 32, p.ink, 0.24, 0.36)
        }
        for (const d of [-1, 1])
            for (let j = 0; j < 3; j++) {
                const x = 256 + d * (70 + 77 * j),
                    v = 160 + j * 27
                if (west) {
                    const k = 2 * j + (d === 1 ? 1 : 0)
                    frontier(
                        a,
                        g,
                        x + d * (j === 2 ? -15 : j === 1 ? -19 : 0),
                        v,
                        [59, 56, 75, 78, 122, 107][k],
                        [86, 76, 109, 111, 118, 132][k],
                        k
                    )
                } else {
                    const k = 2 * j + (d === 1 ? 1 : 0)
                    guildFront(
                        a,
                        g,
                        x + (d === 1 ? 3 : -1),
                        v,
                        [73, 64, 94, 112, 114, 126][k],
                        [66, 75, 90, 81, 108, 128][k],
                        k
                    )
                }
            }
        if (west) {
            railStop(a)
            for (let j = 0; j < 28; j++) {
                const u = r.int(205, 322),
                    v = r.int(179, 226)
                g.oval(u, v, r.int(2, 5), 1, m.seam)
            }
        } else {
            for (let i = 0; i < 6; i++) {
                const u = 47 + i * 83,
                    v = 86 + sin((i * PI) / 5) * 17
                g.line(u, v, u + 83, 86 + sin(((i + 1) * PI) / 5) * 17, p.dark)
                if (i < 5)
                    for (let j = 0; j < 4; j++) {
                        const xx = u + j * 21,
                            yy = 86 + sin(((i + j * 0.25) * PI) / 5) * 17
                        g.poly(
                            [
                                [xx, yy],
                                [xx + 13, yy + 1],
                                [xx + 6, yy + 13]
                            ],
                            j % 2 ? 0xdb9d4e : 0xad3247
                        )
                        g.span(xx, yy + 1, 12, m.lit)
                    }
            }
            for (const [u, v, size] of [
                [98, 220, 14],
                [118, 222, 10],
                [375, 193, 11],
                [462, 215, 15]
            ]) {
                f.oval(u, v, size + 7, 4, p.ink)
                f.oval(u, v - size, size, size * 1.2, m.seam)
                f.rect(u - size * 0.78, v - size * 2, size * 1.56, size * 2, m.body)
                for (let j = 0; j < 4; j++) f.rect(u - size * 0.6 + j * size * 0.41, v - size * 2, 1, size * 2, m.seam)
                for (const j of [1.89, 1.6, 0.46, 0.21]) f.rect(u - size * 0.94, v - size * j, size * 1.88, 2, p.dark)
                f.oval(u, v - size * 2, size * 0.79, size * 0.18, m.lit)
            }
            post(a, f, 159, 212, 84)
            post(a, f, 402, 232, 107)
            hedge(a, f, 232, -15, 95, 27)
            hedge(a, f, 239, 436, 540, 24)
        }
    } else {
        for (let i = 0; i < 57; i++) pine(a, g, r.int(0, W - 1), y + 4, r.int(28, 101))
        lawn(a, g, y)
        path(a, g, 245, y + 7, 96, -61)
        halfTimber(a, g, 263, y + 10, 116, 68, true)
        for (const u of [44, 412, 460, 504]) pine(a, f, u, r.int(197, 239), r.int(145, 227), p.ink)
        post(a, f, 186, y + 25, 49)
        hedge(a, f, 218, 328, W, 31)
        hedge(a, f, 218, -20, 118, 29)
    }
}

function manor(a: Artwork) {
    const { p, back: g, front: f, rng: r, horizon: y } = a,
        m = material(a)
    const v = y + 18
    lawn(a, g, y)
    path(a, g, 256, y, 123)
    stonework(g, r, 114, v - 77, 284, 77, m.body, m.seam, m.lit, 6)
    g.poly(
        [
            [104, v - 78],
            [143, v - 112],
            [366, v - 112],
            [409, v - 78]
        ],
        m.roof
    )
    for (let i = 0; i < 7; i++) g.span(143 - i * 5, v - 111 + i * 5, 225 + 10 * i, m.cap)
    for (let j = 0; j < 2; j++)
        for (let i = 0; i < 9; i++) lancet(a, g, 135 + i * 30, v - j * 35 - 12, 7, 24, p.night && i % 3 !== 0)
    for (const u of [126, 385]) turret(a, g, u, v, 19, 92, 'spire')
    stonework(g, r, 209, v - 94, 94, 94, m.body, m.seam, m.lit, 6)
    g.poly(
        [
            [198, v - 94],
            [256, v - 137],
            [314, v - 94]
        ],
        m.dark
    )
    g.poly(
        [
            [209, v - 98],
            [256, v - 131],
            [303, v - 98]
        ],
        m.body
    )
    g.rect(201, v - 93, 110, 6, m.dark)
    g.span(201, v - 93, 110, m.lit)
    for (let i = 0; i < 3; i++) lancet(a, g, 232 + 24 * i, v - 56, 7, 26, p.night)
    door(a, g, 256, v, 16, 39)
    for (let j = 0; j < 4; j++) {
        g.rect(218 - j * 3, v + j * 3, 76 + j * 6, 4, m.dark)
        g.span(218 - j * 3, v + j * 3, 76 + j * 6, m.lit)
    }
    for (const d of [-1, 1]) {
        const x = 256 + d * 165
        broadleaf(a, f, x, 197, 141, leaves(a), d * 25)
        post(a, f, 256 + d * 83, 192, 57)
        hedge(a, f, 216, x - 74, x + 71, 23, 0x44654a)
    }
    portico(a, v)
}

function guildFront(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, k: number) {
    const { p, rng: r } = a,
        m = material(a)
    const b = round(x - w / 2),
        end = x + round(w / 2),
        top = round(y - h)
    const wood = mix(p.dark, k === 1 ? 0x334857 : 0x6b362b, 0.63)
    const grain = mix(wood, p.lit, 0.32)
    const shade = mix(p.ink, wood, 0.28)
    const tile = mix(p.dark, [0x985240, 0x42606e, 0x923846, 0x39727a, 0x3c425f, 0xa4482c][k], p.night ? 0.68 : 0.86)
    const cloth = mix(tile, p.hot, 0.41)
    const shell = mix(m.body, k === 1 ? 0xacc6b8 : 0xfbe2bb, p.night ? 0.17 : 0.6)
    const far = k <= 1
    const height = far ? 30 : 42
    const shopY = y - height - 8
    const winH = max(16, round((shopY - top - 12) * 0.69))
    const pitch = w * (k % 2 ? 0.31 : 0.42)
    const ax = k % 2 === 0 ? x + 7 : x - 9
    const peak = top - pitch
    // Shadowed recess above a low, roughly coursed stone foundation.
    stonework(g, r, b, shopY, w, height + 8, m.seam, m.dark, m.lit, 4)
    g.rect(b - 2, top, w + 4, shopY - top + 4, shade)
    plaster(a, g, b + 3, top + 3, w - 6, shopY - top - 5, shell)
    g.flecks(r, b, top, w - 2, shopY - top, round(w * h * 0.018), wood, 0.27, 5)
    const apex = k === 2 || k === 5
    // A few eaves face the street. Others expose the gable.
    if (apex) {
        g.poly(
            [
                [b - 4, top],
                [ax, peak],
                [end + 4, top]
            ],
            wood
        )
        g.poly(
            [
                [b + 5, top - 2],
                [ax, peak + 9],
                [end - 5, top - 2]
            ],
            shell
        )
        for (let j = -3; j <= 3; j++) {
            const u = ax + j * w * 0.11,
                v = peak + abs(j) * pitch * 0.233 + 6
            timber(a, g, u, v, 4, top - v, wood)
            g.rect(u + 1, v, 1, top - v, grain)
        }
        for (const pos of [b - 9, end + 8]) {
            g.line(pos, top + 8, ax, peak, shade, 7)
            g.line(pos, top + 6, ax, peak - 2, tile, 5)
            g.line(pos, top + 6, ax, peak - 3, m.lit)
        }
        lancet(a, g, ax, top - 7, 5, 15, p.night)
    } else {
        for (let j = 0; j < pitch; j += 4) {
            const v = peak + j,
                offset = (pitch - j) * 0.45
            const start = b - 7 + offset,
                width = w + 14 - offset * 2
            g.rect(start, v, width, 5, shade)
            for (let u = start; u < start + width - 5; u += 6) {
                const xx = u + (j % 8 ? 3 : 0)
                g.rect(xx, v, 6, 4, mix(tile, m.lit, r.unit() * 0.25))
                g.span(xx, v + 3, 4, mix(tile, p.dark, 0.35))
                g.dot(xx + 5, v + 1, grain)
            }
        }
        g.rect(b + pitch * 0.45 - 5, peak - 3, w + 12 - pitch, 5, shade)
        g.span(b + pitch * 0.45 - 5, peak - 3, w + 12 - pitch, m.lit)
        if (k >= 3) {
            const u = x - 16
            g.rect(u - 12, peak + 14, 26, pitch - 14, wood)
            g.poly(
                [
                    [u - 18, peak + 18],
                    [u, peak + 1],
                    [u + 18, peak + 18]
                ],
                shade
            )
            g.poly(
                [
                    [u - 12, peak + 16],
                    [u, peak + 6],
                    [u + 12, peak + 16]
                ],
                shell
            )
            lancet(a, g, u, top - 6, 6, pitch - 24, p.night)
            g.line(u - 19, peak + 17, u, peak + 1, grain, 2)
            g.line(u, peak + 1, u + 19, peak + 17, grain, 2)
        }
        if (k % 2) {
            const u = end - 24
            stonework(g, r, u, peak - 15, 14, 29, wood, shade, p.hot, 4)
            g.rect(u - 2, peak - 17, 18, 5, shade)
            g.span(u - 2, peak - 17, 18, m.lit)
            g.animate('steam', u + 7, peak - 17, 24, p.glass)
        }
    }
    for (const v of [top - 1, shopY - 2]) {
        g.rect(b - 4, v, w + 8, 6, shade)
        timber(a, g, b - 4, v, w + 8, 3, wood)
        lip(a, g, b - 1, v + 5, w + 1, 16, 0.54)
        g.span(b - 4, v, w + 8, grain)
        for (let u = b; u < end; u += 11) {
            g.rect(u, v + 3, 5, 5, shade)
            g.span(u, v + 4, 4, grain)
        }
    }
    for (const u of [b + 3, x, end - 3]) {
        timber(a, g, u - 2, top + 2, 5, shopY - top - 3, wood)
        g.rect(u, top + 2, 1, shopY - top - 3, grain)
    }
    for (const d of [-1, 1]) {
        const u = x + d * w * 0.23,
            sy = top + 10
        g.line(x + d * (w * 0.5 - 5), top + 4, x + d * w * 0.34, shopY - 1, wood, 3)
        g.rect(u - 14, sy - 3, 29, winH + 8, shade)
        timber(a, g, u - 12, sy - 2, 25, winH + 5, wood)
        g.rect(u - 10, sy, 21, winH, shade)
        const lit = p.night && k % 3 !== 2
        g.fade(u - 9, sy + 1, 19, winH - 3, mix(shade, lit ? p.gold : p.glass, 0.29), lit ? p.gold : p.glass, 6)
        g.rect(u - 1, sy, 3, winH, shade)
        for (let j = 4; j < winH; j += 6) g.span(u - 10, sy + j, 20, mix(shade, wood, 0.62))
        for (let j = 0; j < 3; j++) g.rect(u - 9 + j * 8, sy + 1, 1, winH - 3, wood)
        timber(a, g, u - 13, sy + winH, 27, 3, wood)
        lip(a, g, u - 11, sy + winH + 3, 25, min(8, shopY - sy - winH), 0.54)
        g.span(u - 13, sy + winH, 27, grain)
        if (lit) g.glow(u, sy + winH * 0.5, 22, p.hot, 0.28)
        if (k > 1) {
            g.rect(u - 13, sy + winH - 4, 27, 6, shade)
            for (let j = 0; j < 9; j++) {
                g.oval(u - 10 + 2 * j, sy + winH - 6, 3, 2, mix(p.dark, 0x689266, r.unit()))
                g.dot(u - 10 + 2 * j, sy + winH - r.int(6, 9), j % 3 ? p.hot : p.gold)
            }
        }
    }
    const d = k % 2 ? 1 : -1
    const entry = x + d * w * 0.26
    door(a, g, entry, y, round(w * 0.09), height - 5)
    const start = d > 0 ? b + 6 : x - 3
    const width = round(w * 0.49)
    const counter = y - 10
    g.rect(start, shopY + 7, width, height - 7, shade)
    g.fade(start + 4, shopY + 8, width - 8, height - 10, wood, mix(p.hot, p.shade, 0.39), 9)
    for (let i = 0; i < width - 12; i += 5) {
        const u = start + 6 + i
        const color = r.one([p.hot, p.gold, 0x769d5d, 0x984141, p.glass])
        if (k % 3 === 0) {
            g.rect(u, counter - 15, 2, 4, color)
            g.rect(u - 1, counter - 12, 4, 8, color)
            g.span(u - 1, counter - 9, 4, p.sun)
        } else {
            g.oval(u, counter - 6, 3, 3, color)
            g.oval(u + 1, counter - 10 + r.int(-3, 1), 3, 2, mix(color, p.hot, 0.44))
            g.span(u, counter - 8, 2, p.sun)
        }
    }
    timber(a, g, start - 1, counter - 4, width + 2, 13, wood)
    for (let i = 0; i < width; i += 6) g.rect(start + 1 + i, counter - 4, 1, 12, shade)
    g.span(start - 1, counter - 4, width + 3, m.lit)
    g.rect(start - 4, shopY + 5, width + 8, 14, shade)
    for (let i = 0; i < width + 6; i += 6) {
        const u = start + i - 4
        const c = i % 12 === 0 ? cloth : shell
        g.fade(u, shopY + 4, 6, 11, mix(c, shade, 0.38), c, 6)
        g.rect(u, shopY + 5, 1, 10, mix(c, shade, 0.33))
        g.oval(u + 3, shopY + 15, 3, 3, mix(c, shade, 0.23))
    }
    for (const u of [b + 3, end - 4]) {
        g.rect(u - 2, shopY + 4, 6, height + 4, shade)
        g.rect(u, shopY + 5, 2, height, wood)
        g.rect(u - 4, y - 8, 10, 8, m.dark)
        g.span(u - 4, y - 8, 10, m.lit)
    }
    cast(a, g, b, top, w, h, k === 3 ? 0.39 : 0.23, k > 3)
    lip(a, g, start, shopY + 17, width, 9, 0.39)
    if (!far) {
        const u = x - d * w * 0.025,
            v = y - 31
        g.rect(u - 4, v, 10, 11, shade)
        g.rect(u - 2, v + 1, 6, 8, p.gold)
        g.span(u - 2, v + 2, 6, p.sun)
        g.rect(u, v - 12, 2, 12, shade)
        g.glow(u, v + 5, 24, p.hot, 0.53)
        g.animate('light', u, v + 3, 4, p.gold)
    }
}

function clockTown(a: Artwork) {
    const { p, rng: r, back: g, front: f, horizon: y } = a,
        m = material(a)
    const magic = a.is('tower')
    const engine = a.is('steampunk', 'clockwork')
    const x = magic ? 316 : engine ? 195 : 269,
        radius = a.is('clockwork') ? 41 : magic ? 22 : 28
    for (let k = 0; k < 13; k++) {
        const u = r.int(0, W - 1)
        turret(a, g, u, y + 18, r.int(8, 16), r.int(34, 78), engine ? 'dome' : 'spire')
        if (engine) {
            const top = r.int(55, 101)
            g.rect(u - 8, top, 16, y - top + 11, m.dark)
            g.rect(u - 10, top - 2, 20, 6, p.dark)
            g.span(u - 10, top - 2, 20, p.lit)
            for (let j = 0; j < 4; j++) g.rect(u - 9, top + 8 + j * 14, 18, 3, m.body)
            g.rect(u - 6, top, 6, y - top + 11, m.seam)
            g.span(u - 8, top, 16, m.lit)
            g.animate('steam', u, top, 41, p.fog)
        }
    }
    battlements(a, g, 0, y + 19, W, 29)
    g.fade(0, y + 18, W, H - y - 18, m.seam, m.dark)
    for (let j = 0; j < 11; j++) {
        const v = y + 18 + j * 9
        g.span(0, v, W, m.dark)
        for (let u = -(j % 2) * 16; u < W; u += 32) g.rect(u, v, 1, 9, m.dark)
    }
    g.flecks(r, 0, y + 18, W, 96, 2341, p.lit, 0.24, 6)
    for (let j = 0; j < 22; j++) {
        const u = r.int(2, 511)
        if (engine) {
            g.rect(u, y - 1, 16, r.int(19, 40), m.dark)
            g.rect(u + 2, y + 4, 9, 16, m.seam)
        } else tuft(g, r, u, y + 18, 13, leaves(a))
    }
    turret(a, g, x, 204, radius + 6, 141, engine ? 'dome' : 'spire-flag')
    if (!magic) for (const d of [-1, 1]) turret(a, g, x + d * (radius + 21), 196, 14, 94, 'spire')
    const glow = magic ? p.mint : p.gold
    const v = 96
    g.oval(x, v, radius + 6, radius + 6, m.dark)
    for (let j = 0; j < 6; j++) g.ring(x, v, radius + j, j % 2 ? m.seam : j === 2 ? p.hot : m.lit)
    g.oval(x, v, radius - 1, radius - 1, magic ? 0x243363 : mix(p.sun, p.gold, 0.53))
    g.ring(x, v, radius - 4, m.body)
    for (let i = 0; i < 12; i++) {
        const angle = (i * PI) / 6
        const dx = sin(angle),
            dy = cos(angle)
        g.line(
            x + dx * (radius - 2),
            v + dy * (radius - 2),
            x + dx * (radius - 7),
            v + dy * (radius - 7),
            magic ? p.mint : p.ink,
            2
        )
        if (engine) g.rect(x + dx * (radius + 7) - 2, v + dy * (radius + 7) - 2, 5, 5, m.lit)
        if (magic)
            g.line(
                x + dx * (radius - 4),
                v + dy * (radius - 4),
                x + sin(angle + (PI * 2) / 3) * (radius - 4),
                v + cos(angle + (PI * 2) / 3) * (radius - 4),
                p.mint
            )
    }
    if (magic) g.animate('planet', x, v, 61, p.mint)
    else g.animate('clock', x, v, radius - 1, p.ink)
    g.glow(x, v, radius * 1.74, glow, 0.24)
    door(a, g, x, 202, 12, 36)
    if (engine) {
        for (let i = 0; i < 3; i++) {
            const color = [m.seam, 0xbd6b3e, m.body][i]
            const u = 297 + i * 18
            g.path(
                [
                    [u, 234],
                    [u, 165 - i * 13],
                    [u + 11, 155 - i * 13],
                    [W, 155 - i * 13]
                ],
                p.dark,
                14
            )
            g.path(
                [
                    [u + 2, 234],
                    [u + 2, 165 - i * 13],
                    [u + 12, 157 - i * 13],
                    [W, 157 - i * 13]
                ],
                color,
                9
            )
            g.span(u + 14, 158 - i * 13, W - u, m.lit)
            for (let j = 0; j < 8; j++) g.rect(u + 19 + j * 27, 154 - i * 13, 5, 15, m.dark)
        }
        f.rect(0, 211, W, 45, p.ink)
        for (let i = 0; i < 3; i++) f.rect(0, 210 + 12 * i, W, 8, m.seam)
        for (let j = 0; j < 9; j++) {
            const u = j * 63
            f.rect(u, 184, 6, 52, m.dark)
            f.rect(u, 184, 1, 52, m.lit)
            f.rect(u - 2, 178, 10, 9, m.dark)
            f.span(u - 1, 178, 8, m.lit)
            f.line(u + 3, 208, u + 62, 187, m.dark, 2)
            f.line(u + 4, 187, u + 62, 208, m.dark, 2)
        }
        f.rect(0, 183, W, 5, p.dark)
        f.span(0, 182, W, p.lit)
        f.animate('vent', 421, 209, 37, p.glass)
        if (a.is('steampunk')) g.animate('distant', 231, 35, 32, p.dark, 11)
    } else {
        for (let j = 0; j < 7; j++) {
            g.rect(x - 46 - j * 9, 201 + j * 5, 92 + j * 18, 5, m.seam)
            g.span(x - 46 - j * 9, 201 + j * 5, 92 + j * 18, m.lit)
            g.span(x - 46 - j * 9, 205 + j * 5, 92 + j * 18, m.dark)
        }
        for (const d of [1, -1]) {
            const u = x + d * (magic ? 117 : 157)
            if (magic) pine(a, f, u, 230, 127)
            else guildFront(a, f, u, 220, 109, 118, d + 3)
            post(a, f, x + d * 78, 205, 69)
            hedge(a, f, 242, u - 111, u + 105, 29)
        }
    }
}

function bastion(a: Artwork) {
    const { p, back: g, front: f, rng: r, horizon: y } = a,
        m = material(a)
    if (a.is('arabian')) {
        for (let j = 0; j < 16; j++) {
            const x = r.int(0, W)
            turret(a, g, x, y + 6, r.int(10, 22), r.int(11, 44), 'dome')
        }
        for (const [x, w, h] of [
            [132, 13, 90],
            [373, 13, 93],
            [201, 25, 57],
            [321, 26, 62],
            [257, 38, 73]
        ]) {
            turret(a, g, x, y + 11, w, h, 'dome')
        }
        battlements(a, g, 17, y + 9, 476, 27)
        for (let i = 0; i < 7; i++) {
            const u = 127 + i * 43
            arch(g, u, y + 11, 15, 37, 6, m.body, p.lit, m.dark, p.ink, 13)
            g.rect(u - 6, y - 11, 13, 21, m.seam)
            g.span(u - 7, y - 12, 15, m.lit)
            if (i % 2 === 0) g.glow(u, y - 5, 19, p.gold, 0.6)
        }
        water(a, y + 11, 0x2e6e77)
        for (const [x, h] of [
            [48, 157],
            [101, 98],
            [407, 142],
            [467, 119]
        ]) {
            f.oval(x, 224, 85, 26, m.seam)
            f.oval(x, 218, 76, 18, m.body)
            f.flecks(r, x - 53, 208, 104, 17, 245, m.lit, 0.42, 6)
            palm(a, f, x, 214, h)
        }
        hedge(a, f, 236, -4, 129, 24)
        hedge(a, f, 236, 387, W + 1, 23)
        return
    }
    const war = a.is('battlefield')
    battlements(a, g, -3, y + 1, W + 6, 27)
    for (const x of [18, 182, 331, 483]) turret(a, g, x, y + 3, 16, r.int(41, 56), war ? 'merlon' : 'spire')
    lawn(a, g, y + 3, 0, H - y, war ? [p.ink, p.dark, m.dark, m.seam, m.body] : leaves(a))
    path(a, g, 251, y, 137)
    if (!war) {
        for (const [u, v] of [
            [80, 192],
            [341, 173]
        ]) {
            halfTimber(a, g, u + 25, v - 74, 62, 36, true)
            timberWatch(a, u, v)
            g.animate('flag', u + 39, v - 152, 29, 0xc45442)
        }
        for (let j = 0; j < 32; j++) {
            const u = j * 17
            if (u > 139 && u < 407) continue
            const v = 125 + r.int(-5, 8)
            g.rect(u, v, 16, 78, m.dark)
            g.poly(
                [
                    [u, v + 1],
                    [u + 7, v - 16],
                    [u + 16, v + 2]
                ],
                m.dark
            )
            g.rect(u + 2, v, 6, 68, m.seam)
            g.span(u, v + 51, 18, p.dark)
        }
        post(a, f, 163, 211, 60)
        hedge(a, f, 222, -18, 105, 26)
        hedge(a, f, 222, 419, 529, 24)
    } else {
        campLine(a)
        for (let j = 0; j < 9; j++) {
            const x = r.int(0, 490),
                v = r.int(156, 191)
            flame(g, x, v, 0.49 + r.unit() * 0.42)
            g.animate('steam', x, v - 8, r.int(43, 96), p.dark)
        }
        for (const x of [76, 407]) {
            f.line(x, 234, x - 13, 55, p.ink, 4)
            f.animate('flag', x - 11, 61, 56, 0x9f273c)
            f.oval(x, 227, 44, 10, p.ink)
            f.oval(x + 8, 217, 21, 23, m.dark)
            f.ring(x + 8, 217, 21, m.body)
            f.oval(x + 8, 217, 5, 6, m.lit)
        }
        f.flecks(r, 0, 196, W, 50, 310, p.lit, 0.35)
    }
}

function frontier(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, k: number) {
    const { p, rng: r } = a
    const base = mix(p.shade, [0xa4523d, 0xb9936a, 0x997665, 0xb87049, 0xb37652, 0x6f8d84][k], p.night ? 0.46 : 0.84)
    const wood = mix(0x673830, p.dark, 0.42)
    const pale = mix(p.glass, 0xffdc92, 0.42)
    const dark = mix(wood, p.ink, 0.56)
    const top = y - h,
        b = x - w * 0.5
    const deck = k > 1,
        cornice = k % 3 === 1
    const band = deck ? 24 : 16
    const doors = round(w * 0.12)
    g.oval(x, y + 3, w * 0.69, 7, mix(p.shade, wood, 0.49))
    g.rect(b, top, w, h, dark)
    for (let row = top + 3; row < y; row += 5) timber(a, g, b + 2, row, w - 4, 5, mix(base, wood, r.unit() * 0.23))
    for (const d of [-1, 1]) timber(a, g, x + d * (w / 2 - 3), top, 4, h, wood)
    if (cornice) {
        g.poly(
            [
                [b + 6, top],
                [x, top - 15],
                [b + w - 5, top]
            ],
            dark
        )
        g.poly(
            [
                [b + 12, top],
                [x, top - 12],
                [b + w - 12, top]
            ],
            base
        )
        g.rect(x - 11, top - 7, 22, 7, base)
        g.span(x - 8, top - 4, 16, pale)
        g.span(x - 12, top - 2, 23, pale)
    } else {
        for (let j = 1; j <= 3; j++) {
            const len = j * w * 0.078
            timber(a, g, b + len, top - j * 4, w - 2 * len, 4, j % 2 ? wood : base)
        }
    }
    timber(a, g, b - 4, top - 2, w + 8, 6, wood)
    timber(a, g, b + 3, top + 3, w - 6, band, wood)
    g.span(b + 7, top + 5, w - 14, pale)
    g.span(b + 7, top + band + 1, w - 14, pale)
    for (const u of [b + 5, b + w - 6]) {
        g.rect(u, top + 5, 1, band - 3, pale)
        for (const v of [top + 6, top + band - 2]) g.rect(u - 1, v, 3, 3, p.gold)
    }
    const label = ['GOLD', 'POST', 'BAR', 'BANK', 'SALOON', 'HOTEL'][k]
    const scale = k >= 4 ? 2 : 1,
        tx = round(x - label.length * scale * 3),
        ty = top + round((band - scale * 7) / 2) + 3
    type(g, label, tx + 1, ty + 1, p.ink, scale)
    type(g, label, tx, ty, pale, scale)
    lip(a, g, b, top + band + 3, w, 8, 0.63)
    const v = y - 46
    if (deck && v - top > band + 14) {
        const n = k === 4 ? 4 : 3
        for (let i = 0; i < n; i++) {
            const u = b + (w / n) * (i + 0.5),
                yy = top + band + 8
            const height = v - yy - 3
            g.rect(u - 9, yy - 2, 18, height + 5, dark)
            g.fade(u - 7, yy, 14, height, mix(p.air, p.ink, 0.69), i % 2 ? p.hot : p.glass, 7)
            g.rect(u, yy, 1, height, wood)
            g.span(u - 7, yy + height * 0.47, 14, wood)
            for (let j = 0; j < 3; j++) g.span(u - 7, yy + j * 3, 14, mix(pale, wood, 0.32))
            g.rect(u - 10, yy + height, 21, 3, wood)
            g.span(u - 10, yy + height, 21, pale)
        }
        if (k >= 4) {
            for (let u = b; u < b + w; u += 6) timber(a, g, u, v - 13, 3, 17, wood)
            timber(a, g, b - 3, v - 14, w + 6, 4, wood)
        }
    }
    const entry = x + (k % 2 ? -5 : 3)
    g.rect(entry - doors - 4, y - 39, doors * 2 + 8, 39, wood)
    g.rect(entry - doors, y - 37, doors * 2, 37, p.ink)
    for (const d of [-1, 1]) {
        const u = entry + d * doors * 0.51
        timber(a, g, u - doors * 0.46, y - 27, doors * 0.86, 21, base)
        for (let j = 0; j < 6; j++) g.span(u - doors * 0.38, y - 24 + j * 3, doors * 0.74, wood)
        g.rect(u + d * 4, y - 29, 2, 25, wood)
        const win = x + d * w * 0.322
        g.rect(win - 10, y - 35, 20, 26, dark)
        g.fade(win - 8, y - 34, 16, 22, mix(p.ink, p.sky, 0.34), p.night ? p.gold : p.glass, 7)
        g.rect(win - 1, y - 34, 2, 22, wood)
        g.span(win - 8, y - 24, 16, wood)
        g.span(win - 7, y - 33, 14, pale)
        timber(a, g, win - 11, y - 12, 22, 3, wood)
    }
    lip(a, g, b, v + 7, w, 29, 0.74)
    for (let j = 0; j < 4; j++) timber(a, g, b - 5, y - 4 + j * 3, w + 10, 3, j % 2 ? wood : base)
    for (const d of [-1, 1]) {
        const pos = x + d * (w / 2 - 6)
        timber(a, g, pos - 2, v + 3, 6, 44, wood)
        g.line(pos, v + 16, pos - d * 12, v + 4, dark, 4)
        g.line(pos, v + 14, pos - d * 12, v + 3, base)
        g.rect(pos - 4, y - 4, 9, 5, dark)
        for (let j = 0; j < 4; j++) timber(a, g, pos - d * (2 + j * 5), y - 17, 3, 14, wood)
        timber(a, g, pos - (d > 0 ? 20 : 0), y - 17, 23, 3, base)
    }
    g.poly(
        [
            [b - 6, v + 6],
            [b + 3, v - 3],
            [b + w - 2, v - 3],
            [b + w + 6, v + 6]
        ],
        base
    )
    for (let u = b; u < b + w; u += 6) g.line(u, v - 3, u + (u - x) * 0.14, v + 5, wood)
    timber(a, g, b - 6, v + 4, w + 12, 5, wood)
    cast(a, g, b, top + 3, w, h - 3, 0.31)
    for (const d of [-1, 1]) {
        const u = x + d * 0.32 * w
        if (p.night) {
            g.glow(u, y - 20, 21, p.gold, 0.37)
            g.animate('light', u, y - 26, 3, p.gold)
        }
    }
}

function column(a: Artwork, g: Layer, x: number, y: number, w: number, h: number) {
    const m = material(a)
    const top = y - h,
        left = x - w / 2
    for (let i = 0; i < w; i++) {
        const d = abs(i - w / 2) / (w / 2)
        const c = i % 4 === 0 ? m.seam : mix(m.lit, m.dark, d * 0.46 + (i / w) * 0.37)
        g.rect(left + i, top, 1, h, c)
    }
    for (let j = top + h * 0.25; j < y - 10; j += h * 0.24) {
        g.span(left, j, w, m.seam)
        g.span(left + 1, j + 1, w * 0.56, m.lit)
    }
    for (let step = 0; step < 2; step++) {
        for (let j = 0; j < 4; j++) {
            const off = j % 2 ? 4 : 2
            const v = step === 0 ? y - 3 - 3 * j : top - 4 + 3 * j
            g.rect(left - off, v, w + 2 * off, 4, m.dark)
            g.span(left - off, v, w + 2 * off, m.lit)
            g.span(left + 1, v + 1, w, m.body)
        }
    }
}

function antiquity(a: Artwork) {
    const { p, back: g, front: f, rng: r, horizon: y } = a,
        m = material(a)
    const sky = a.is('sky-temple')
    const fountain = a.is('ancient')
    if (sky) {
        for (let j = 0; j < 28; j++)
            cloud(g, r, r.int(-41, W), r.int(92, 217), r.int(57, 181), r.int(18, 47), p.sun, p.lit, p.fog)
    } else lawn(a, g, y)
    const x = sky ? 207 : 256,
        length = fountain ? 223 : 189
    const left = round(x - length / 2),
        v = y + 15,
        top = v - (fountain ? 94 : 81)
    g.rect(left - 3, top, length + 6, v - top, m.dark)
    for (let j = 0; j < 5; j++) {
        const u = left + 17 + (j * (length - 34)) / 4
        arch(g, u, v, 12, v - top - 13, 5, m.body, m.cap, m.seam, p.ink, 6)
        if (j % 2 === 0) {
            const c = sky ? p.mint : p.gold
            g.glow(u, v - 23, 20, c, 0.32)
            g.rect(u - 4, v - 19, 9, 19, m.seam)
            g.rect(u - 7, v - 21, 15, 4, m.body)
            g.span(u - 7, v - 21, 15, m.lit)
            g.oval(u, v - 24, 3, 5, c)
            g.animate('light', u, v - 24, 5, c)
        }
    }
    g.poly(
        [
            [left - 14, top],
            [x, top - 38],
            [left + length + 14, top]
        ],
        m.dark
    )
    g.poly(
        [
            [left - 3, top - 4],
            [x, top - 33],
            [left + length + 3, top - 4]
        ],
        m.body
    )
    g.poly(
        [
            [left + 18, top - 9],
            [x, top - 28],
            [left + length - 18, top - 9]
        ],
        m.seam
    )
    g.oval(x, top - 16, 7, 7, m.dark)
    g.ring(x, top - 16, 6, p.gold)
    for (let j = -4; j <= 4; j++) g.line(x + j * 13, top - 10, x + j * 6, top - 21, m.body, 2)
    g.span(left - 13, top - 2, length + 28, m.lit)
    g.rect(left - 12, top + 1, length + 24, 6, m.seam)
    for (let j = 0; j < length + 18; j += 7) g.rect(left - 8 + j, top + 1, 3, 5, m.lit)
    for (let j = 0; j < 6; j++) column(a, g, left + j * (length / 5), v, 14, v - top - 9)
    for (let i = 0; i < 10; i++) {
        const u = left - i * 5 - 4
        g.rect(u, v + i * 4, length + 8 + i * 10, 4, m.seam)
        g.span(u, v + i * 4, length + 8 + i * 10, m.lit)
    }
    if (fountain) water(a, v + 39)
    else if (!sky) path(a, g, x, v + 38, 111)
    templeTrim(a, x, v, top, length, sky)
    if (sky) g.animate('planet', x, top - 12, 87, p.mint)
    for (const u of [64, 449]) {
        column(a, f, u, 225, 34, 215)
        if (!sky) hedge(a, f, 225, u - 68, u + 66, 27)
        if (!sky) post(a, f, u + (u > 256 ? -61 : 61), 210, 58)
        if (sky) cloud(f, r, u - 107, 248, 183, 43, p.sun, p.lit, p.fog)
    }
}

function aqueduct(a: Artwork) {
    const { back: g, front: f, rng: r, horizon: y } = a,
        m = material(a)
    const span = 76
    for (let i = -1; i < 1 + W / span; i++) {
        const x = i * span,
            base = y + 21,
            top = base - 81
        arch(g, x, base, span * 0.39, base - top - 8, span * 0.084, m.body, m.lit, m.seam)
        stonework(g, r, x - span * 0.5, top - 9, span + 1, 14, m.body, m.seam, m.lit, 4)
        g.span(x - span * 0.5, top - 9, span + 1, m.lit)
        for (let k = 0; k < 2; k++) arch(g, x - 19 + 38 * k, top - 7, 14, 18, 4, m.body, m.lit, m.dark)
        g.rect(x - 38, top - 34, 77, 6, m.seam)
        g.span(x - 38, top - 34, 77, m.lit)
    }
    water(a, y + 18)
    for (let i = 0; i < 6; i++) pine(a, f, r.int(-5, 79), r.int(189, 229), r.int(119, 191))
    broadleaf(a, f, 448, 218, 140, leaves(a), -21)
    hedge(a, f, 225, 375, 522, 28)
    hedge(a, f, 226, -13, 100, 27)
}
