import { studyDesk } from './armillary'
import { alchemy, store } from './apothecary'
import { smithy } from './smithy'
import { porcelain, stemware } from './props'
import { Artwork, W, H, PI, cos, sin, min, max, round, floor, abs, mix, clip, type Layer, type Point } from './paints'
import { View } from './perspective'
import { arch, lancet, material } from './masonry'
import { timber, metal, lip } from './surface'
import { light, interior, greenery, bookshelf, windowBay, roomShell } from './room'
import { chair, table, papers } from './furniture'
import { tavern, guild } from './inn'
import { stage } from './auditorium'
import { creative, collection, bottles } from './indoor'

export function roseWindow(a: Artwork, x: number, y: number, r: number, accent: number) {
    const { p, front: g, rng } = a,
        m = material(a)
    const colors = [0x4dc3e4, 0xf6c478, 0xb45796, accent, 0xf2e5bf, 0x5060ba]
    g.oval(x, y, r + 6, r + 6, m.dark)
    g.ring(x, y, r + 5, m.lit)
    g.ring(x, y, r + 2, m.body, 2)
    const glass = g.fine
    if (glass) g.fine = undefined
    for (let j = -r; j <= r; j++)
        for (let k = -r; k <= r; k++) {
            const d = Math.hypot(k, j) / r
            if (d > 1) continue
            const angle = Math.atan2(k, j)
            const petal = abs(sin(angle * 6))
            const offset = d + 0.11 * petal
            const seam =
                petal * d < 0.047 || abs(offset - 0.68) < 0.037 || abs(offset - 0.38) < 0.039 || abs(d - 0.88) < 0.036
            const shade = colors[(floor(((angle + PI) * 6) / PI) + floor(offset * 6)) % 6]
            const c = mix(shade, p.sun, rng.unit() * 0.29)
            g.dot(x + k, y + j, seam ? p.ink : mix(c, p.ink, p.night ? 0.23 : 0.04))
        }
    if (glass) {
        g.fine = glass
        const dark = mix(p.ink, accent, 0.11)
        glass.detail(x - r, y - r, 2 * r + 1, 2 * r + 1, (u, v, c) => {
            const dx = u - x - 0.5,
                dy = v - y - 0.5
            const d = Math.sqrt(dx * dx + dy * dy) / r
            if (d > 1) return c
            const theta = Math.atan2(dx, dy) + PI
            const wedge = (theta * 6) / PI
            const q = abs(wedge - floor(wedge) - 0.5) * 2
            const vein = abs(sin(theta * 6))
            const offset = d + 0.117 * vein
            const bezel = min(
                vein * d * 0.52,
                abs(offset - 0.697),
                abs(offset - 0.389),
                abs(d - 0.89),
                abs(d - 0.96),
                abs(d - 0.16)
            )
            if (bezel < 0.012) return dark
            if (bezel < 0.019) return mix(dark, p.sun, q * 0.33 + 0.14)
            const face = colors[(floor(wedge) + floor(offset * 6)) % 6]
            const delta = sin(dx * 1.3 + dy * 0.51) * 0.064 + cos(dy * 2.1 - dx * 0.41) * 0.073
            const facet = abs(q - 0.5 - (d - 0.5) * 0.6) < 0.029 ? 0.34 : 0
            const cut = clip(0.15 + delta + 0.11 * sin(theta * 3 + 0.4) + 0.06 * q + facet)
            return mix(mix(face, p.sun, cut), p.ink, (p.night ? 0.24 : 0.11) + 0.19 * q)
        })
        for (let i = 0; i < 12; i++) {
            const angle = ((i + 0.5) * PI) / 6
            for (const q of [0.21, 0.685]) {
                const u = x + sin(angle) * q * r,
                    v = y + cos(angle) * q * r
                const d = q > 0.5 ? 2.1 : 1.08
                glass.oval(u, v, d, d, m.dark)
                glass.oval(u, v, d - 0.42, d - 0.42, p.gold)
                glass.oval(u, v, d - 0.98, d - 0.98, accent)
                glass.rect(u - 0.16, v - 0.37, 0.61, 0.57, p.sun)
            }
        }
        glass.oval(x, y, 5.17, 5.17, m.dark)
    }
    g.oval(x, y, 4, 4, p.sun)
    g.glow(x, y, r * 2, accent, p.night ? 0.29 : 0.44)
}

function pillar(a: Artwork, x: number, y: number, w: number, top: number) {
    const { p, front: g } = a,
        m = material(a)
    const copper = a.is('ballroom', 'hall', 'throne')
    const hue = copper ? 0xb67b4e : m.body
    const rim = copper ? p.gold : m.lit
    g.oval(x, y, w * 0.89, w * 0.23, p.ink)
    for (let j = 0; j < w; j++) {
        const f = j / w
        const c = mix(hue, m.dark, 0.12 + (f - 0.33) ** 2 * 1.64 + (sin(PI * f * 10) + 1) * 0.084)
        g.rect(x + j - w * 0.5, top, 1, y - top, c)
    }
    g.flecks(a.rng, x - w * 0.5, top, w, y - top, round((y - top) * w * 0.071), m.lit, 0.16, 2)
    for (const v of [top, top + w * 0.37, y - w * 0.71, y - w * 0.36]) {
        const span = w * 0.62 + (v === top || v > y - w * 0.5 ? 3 : 0)
        g.fade(x - span, v, span * 2, w * 0.32, rim, m.dark, 6)
        g.span(x - span, v, span * 2, p.ink)
        g.span(x - span + 2, v + 1, span * 2 - 4, rim)
    }
    g.rect(x - w * 0.5, top, 1, y - top, p.ink)
    g.rect(x + w * 0.5, top, 1, y - top, p.ink)
}
export function candle(a: Artwork, g: Layer, x: number, y: number, h = 13) {
    const { p } = a
    const w = max(2, h * 0.25)
    g.rect(x - w * 0.5, y - h, w, h, p.gold)
    g.rect(x - w * 0.5, y - h, 1, h, p.sun)
    g.rect(x - 1, y - h - 4, 2, 4, p.dark)
    g.oval(x, y - h - 5, w * 0.52, 3, p.sun)
    g.glow(x, y - h - 4, h * 2.75, p.gold, 0.46)
    g.animate('fire', x, y - h, h * 0.41, p.gold)
}
function chandelier(a: Artwork, x: number, y: number, size: number) {
    const { front: g, p } = a
    metal(a, g, x - 1, 0, 3, y, p.gold)
    for (let k = -3; k <= 3; k++) {
        const u = x + (k * size) / 3,
            v = y - (k % 2) * 3 + cos(k) * size * 0.21
        g.path(
            [
                [x, y - 22],
                [u, y - 12],
                [u, v],
                [x, y + 3]
            ],
            0x936346,
            2
        )
        g.line(u, v + 2, u, v + 13 - abs(k) * 2, p.glass)
        g.oval(u, v + 14 - abs(k) * 2, 2, 3, p.sun)
        candle(a, g, u, v, round(size * 0.27))
    }
    g.glow(x, y - 7, size * 2.6, p.gold, 0.38, 0.65)
}
export function runner(a: Artwork, half: number, color: number, trim: number) {
    const { view: t, front: g, p } = a
    const s = t.ground(H)
    g.poly(t.plane(t.x - half, t.x + half, t.base, 1, s), color)
    for (let y = t.base; y < H; y++) {
        const k = t.ground(y)
        for (const d of [-1, 1]) {
            const u = t.x + d * k * (half - 4)
            g.span(u, y, k, trim)
            g.span(u - d * k * 4, y, k, p.ink)
            if (floor(t.depth(k)) % 9 < 3) g.span(u - d * k * 2, y, 2 * k, trim)
        }
        if (y % 3 === 1) g.span(t.x - (half - 9) * k, y, (half - 9) * 2 * k, mix(color, p.ink, 0.11))
    }
}
function sanctuary(a: Artwork) {
    const cathedral = a.is('cathedral'),
        throne = a.is('throne'),
        ball = a.is('ballroom')
    const { p, front: g, rng: r } = a,
        m = material(a)
    const t = new View(throne ? 216 : ball ? 313 : 256, 104, 154, 293)
    const x = t.x
    const tint = cathedral ? 0x5978bf : ball ? 0x67868f : 0x803042
    roomShell(a, {
        view: t,
        left: x - 113,
        right: x + 113,
        roof: 9,
        brick: true,
        wall: m.body,
        floor: 'stone',
        outside: 'valley'
    })
    // A central apse framed by three successive bays. The feet of the
    // columns share the depth of the aisle and the transverse vaults.
    for (let i = -4; i <= 4; i++) {
        const u = x + i * 24
        if (abs(i) < 2 && !ball) continue
        lancet(a, g, u, 131, 9, 120 - abs(i) * 7, true, i % 2 ? p.glass : tint)
        if (abs(i) % 2) g.glow(u, 75, 38, i < 0 ? p.glass : p.lit, 0.26, 1.81)
    }
    if (!ball) {
        roseWindow(a, x, 48, 34, tint)
        for (let j = -1; j <= 1; j++) lancet(a, g, x + j * 19, 124, 7, 37, true, j ? p.lit : p.glass)
    }
    if (!ball) runner(a, 32, throne ? 0x762338 : mix(tint, p.shade, 0.48), p.gold)
    else {
        for (let v = 155; v < H; v++) {
            const s = t.ground(v),
                depth = t.depth(s)
            for (let u = 0; u < W; u++) {
                const dx = (u - x) / s
                const color = (floor((dx + depth) * 0.049) + floor((dx - depth) * 0.049)) % 2 ? 0xcd997d : 0x412f4c
                g.shade(u, v, color, 0.48)
                g.shade(u, v, g.at(x + dx, 150 - depth * 0.94), 0.16)
            }
        }
    }
    for (const d of [-1, 1]) {
        for (let u = x + 113 * d; u >= 0 && u < W; u += d) {
            const s = abs(u - x) / 113,
                z = t.depth(s)
            const bay = z % 70,
                offset = (bay - 35) / 22
            const v = (y: number) => t.v(y, s)
            if (abs(offset) < 1) {
                const archY = 62 - 34 * Math.sqrt(1 - offset * offset) + 11 * abs(offset)
                const bottom = 122 - max(0, abs(offset) - 0.94) * 39
                const high = v(archY)
                g.rect(u, high - 7 * s, 1, (bottom - archY + 9) * s, m.dark)
                g.dot(u, high - 7 * s, m.lit)
                const c = mix(tint, d < 0 ? p.sun : p.glass, ball ? 0.5 : 0.33)
                const lit = bay % 7 > 0.91 && abs(offset) < 0.954
                for (let v0 = max(0, round(high)); v0 < v(bottom); v0++) {
                    const h = (v0 - high) / s
                    const bar = h % 19 < 0.9 || abs(h - 51) < 2
                    g.dot(u, v0, lit && !bar ? mix(c, p.sun, 0.12 + 0.17 * sin(h * 0.37 + bay * 0.35)) : m.seam)
                }
                g.rect(u, v(bottom), 1, 2 * s, m.lit)
                g.rect(u, v(bottom + 3), 1, 4 * s, m.dark)
            } else {
                for (let v0 = 0; v0 < v(151); v0++) {
                    const k = (v0 - t.y) / s
                    if (floor(k + 125) % 10 === 0 || floor(bay + 12 * (floor(k / 10) % 2)) % 21 === 1)
                        g.shade(u, v0, m.dark, 0.61)
                }
            }
            g.rect(u, v(134), 1, 18 * s, mix(m.seam, m.dark, 0.27 + 0.19 * sin(z * 0.51)))
            g.rect(u, v(134), 1, 2 * s, m.lit)
            g.rect(u, v(137), 1, 3 * s, m.dark)
        }
    }
    for (let j = 0; j < 3; j++) {
        const s = t.scale(j * 70)
        const v = t.v(t.base, s),
            w = 96 * s
        arch(g, x, v, round(w), 173 * s, round(9 * s), m.seam, m.lit, p.ink, 0, cathedral ? 20 * s : 0)
        for (const d of [-1, 1]) {
            const u = t.u(x + 101 * d, s)
            const top = t.v(cathedral ? 91 : 79, s)
            pillar(a, u, v, 16 * s, top)
            if (!cathedral) {
                g.fade(u - 5 * s, top + 8 * s, 10 * s, 38 * s, tint, mix(tint, p.ink, 0.6))
                g.oval(u, top + 19 * s, 4 * s, 4 * s, p.gold)
                g.poly(
                    [
                        [u - 6 * s, top + 45 * s],
                        [u + 6 * s, top + 45 * s],
                        [u, top + 53 * s]
                    ],
                    tint
                )
            }
        }
    }
    if (!ball) {
        for (let k = 0; k < 4; k++) {
            const w = 48 + 5 * k
            g.rect(x - w, 143 + 4 * k, w * 2, 4, m.dark)
            g.span(x - w, 143 + 4 * k, w * 2, m.lit)
        }
        if (throne) {
            timber(a, g, x - 20, 67, 40, 77, 0x6b4029)
            g.fade(x - 15, 71, 30, 66, 0xb74142, 0x571938)
            for (let j = -1; j <= 1; j++) {
                const u = x + j * 15
                g.poly(
                    [
                        [u - 7, 77],
                        [u, 53 + abs(j) * 6],
                        [u + 7, 77]
                    ],
                    0xb48248
                )
                g.oval(u, 57 + abs(j) * 6, 2, 4, p.sun)
            }
            for (const d of [-1, 1]) {
                const u = x + d * 22
                timber(a, g, u - 4, 115, 9, 29, m.dark)
                g.oval(u, 114, 5, 4, p.gold)
                g.rect(u - 1, 118, 2, 24, p.gold)
            }
            g.rect(x - 18, 126, 37, 9, 0x962c4b)
            g.span(x - 18, 127, 38, p.lit)
            for (const d of [-1, 1]) chandelier(a, x + d * 142, 49, 26)
        } else {
            timber(a, g, x - 26, 119, 52, 24, 0x63392b)
            g.rect(x - 29, 116, 58, 5, p.glass)
            g.rect(x - 8, 118, 16, 23, 0x65446c)
            g.rect(x - 1, 123, 2, 13, p.gold)
            g.span(x - 5, 127, 11, p.gold)
        }
        for (const u of [x - 36, x - 28, x + 28, x + 36]) candle(a, g, u, 125, 12)
    } else for (const u of [x - 150, x, x + 143]) chandelier(a, u, u === x ? 68 : 48, u === x ? 42 : 26)
    for (let k = 0; k < (cathedral ? 6 : 2); k++) {
        const s = t.scale(48 + k * 28),
            y = t.v(t.base, s)
        for (const d of [-1, 1]) {
            const u = t.x + d * (cathedral ? 61 : 89) * s
            if (cathedral) {
                const x0 = u - 28 * s
                timber(a, g, x0, y - 20 * s, 56 * s, 18 * s, mix(0x774033, p.ink, k * 0.11))
                timber(a, g, x0 - 1, y - 21 * s, 56 * s + 2, 3 * s, 0x623525)
                g.span(x0, y - 21 * s, 56 * s, m.lit)
                g.rect(x0 + 6 * s, y - 16 * s, 44 * s, 11 * s, m.dark)
                timber(a, g, x0 + 7 * s, y - 15 * s, 42 * s, 9 * s, mix(0x764136, m.dark, k * 0.12))
                g.span(x0 + 7 * s, y - 14 * s, 42 * s, m.seam)
                for (const dir of [-1, 1]) g.rect(u + dir * 25 * s - 2 * s, y - 24 * s, 4 * s, 24 * s, m.dark)
            } else if (k === 1) greenery(a, g, u, y, 28, true)
        }
    }
    for (let i = 0; i < 5; i++) {
        const from = x - 112 + 24 * i
        for (let v = 23; v < H; v++) {
            const len = (v - 23) * 0.33
            const ray = from + len * (ball ? -1.3 : 1.6)
            const w = 7 + len * 0.18
            for (let j = -w; j <= w; j++)
                g.shade(ray + j, v, i % 2 ? p.sun : p.glass, (0.095 + 0.16 * p.light) * (1 - abs(j / w)))
        }
    }
    for (let i = 0; i < 156; i++) g.shade(r.int(0, W), r.int(12, H), p.lit, r.unit() * 0.63)
    g.glow(x, 72, 155, ball ? p.gold : tint, 0.22)
}
export function hall(a: Artwork) {
    if (a.is('opera')) stage(a)
    else if (a.is('forge')) smithy(a)
    else if (a.is('shop')) store(a)
    else if (a.is('alchemy')) alchemy(a)
    else if (a.is('guild')) guild(a)
    else if (a.is('tavern')) tavern(a)
    else if (a.is('archive')) collection(a)
    else if (a.is('greenhouse')) creative(a)
    else if (a.is('dining', 'courtroom', 'hall')) banquet(a)
    else if (a.is('throne', 'ballroom', 'cathedral')) sanctuary(a)
    else workshop(a)
}

function banquet(a: Artwork) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    const feast = a.is('hall'),
        court = a.is('courtroom')
    const t = new View(feast ? 256 : court ? 241 : 283, 78, court ? 171 : 166, 314)
    const cx = t.x
    roomShell(a, { view: t, side: court ? 58 : 109, floor: court ? 'carpet' : 'wood', brick: feast, outside: 'valley' })
    if (!court) windowBay(a, feast ? 188 : 206, 41, 142, 86, 3, true)
    for (const d of [-1, 1]) {
        const x = 256 + d * (court ? 155 : 114)
        timber(a, g, x - 21, 24, 42, 145, m.wood)
        for (let j = 0; j < 5; j++) timber(a, g, x - 20 + j * 8, 27, 8, 138, m.wood)
        timber(a, g, x - 25, 117, 50, 8, m.edge)
        timber(a, g, x - 25, 36, 50, 8, m.edge)
        if (feast) chandelier(a, x + d * 42, 73, 26)
        else if (court) light(a, g, x + d * 18, 68, 13)
        else greenery(a, g, x + d * 88, 201, 47)
    }
    if (court) {
        g.oval(cx, 54, 25, 25, m.dark)
        g.ring(cx, 54, 21, p.gold, 2)
        g.rect(cx - 1, 41, 3, 24, p.gold)
        g.span(cx - 14, 46, 30, p.gold)
        for (const d of [-1, 1]) {
            const x = cx + 13 * d
            g.path(
                [
                    [x - 7, 59],
                    [x, 46],
                    [x + 7, 59]
                ],
                p.gold
            )
            g.oval(x, 59, 7, 2, p.gold)
        }
        for (const x of [152, cx, 332]) {
            chair(a, g, x, 143, x === cx ? 47 : 38, m.wood)
            papers(a, g, x - 24, 117, 27, 2)
        }
        timber(a, g, 68, 117, 370, 63, m.wood)
        timber(a, g, 66, 114, 375, 7, m.dark)
        for (let j = 0; j < 9; j++) {
            const u = 73 + j * 40
            timber(a, g, u, 125, 38, 48, m.dark)
            timber(a, g, u + 4, 130, 30, 39, m.wood)
        }
        table(a, g, cx - 53, 226, 106, 61, 13)
        g.rect(cx - 32, 161, 3, 5, p.ink)
        g.line(cx - 32, 161, cx - 21, 149, p.ink, 2)
        g.oval(cx - 20, 149, 4, 2, p.stone)
        papers(a, g, cx, 161, 35, 3)
        for (const x of [-27, 396]) {
            table(a, g, x, 243, 149, 61, 18)
            chair(a, g, x + 60, 248, 52, m.wood)
        }
        return
    }
    const n = feast ? 2 : 1
    for (let j = 0; j < n; j++) {
        const x = cx + (j - (n - 1) / 2) * 153
        const w = feast ? 37 : 64,
            v = t.base - 39,
            near = t.scale(173)
        for (let k = 0; k < 6; k++)
            for (const d of [-1, 1]) {
                const s = t.scale(15 + k * 31)
                chair(a, g, t.u(x + d * (w + 8), s), t.v(t.base, s), 34 * s, feast ? 0x972f43 : m.wood)
            }
        g.poly(t.plane(x - w, x + w, v, 1.04, near), m.wood)
        for (let k = -w + 6; k <= w; k += 8) {
            g.line(...t.point(x + k, v, 1.04), ...t.point(x + k, v, near), k % 3 ? m.edge : m.dark)
        }
        g.rect(t.u(x - w, near), t.v(v, near), 2 * w * near, 12, m.dark)
        g.poly(t.plane(x - w * 0.33, x + w * 0.33, v, 1.04, near), feast ? 0x973747 : m.cloth)
        for (const d of [-1, 1]) {
            g.line(...t.point(x + w * 0.27 * d, v, 1.04), ...t.point(x + w * 0.27 * d, v, near), p.gold)
            const u = t.u(x + (w - 8) * d, near)
            timber(a, g, u - 8, t.v(v, near) + 9, 17, 63, m.wood)
        }
        for (let k = 0; k < 6; k++) {
            const s = t.scale(25 + k * 28)
            const y = t.v(v, s)
            for (const dir of [-1, 1]) {
                const u = t.u(x + w * 0.63 * dir, s)
                porcelain(a, u, y, s * (feast ? 0.81 : 1), k + dir + 2, feast || k % 2 === 0)
                if (feast || k % 2 !== 1) stemware(a, u + (feast ? 8 : 14) * s * dir, y - 3 * s, s * 0.86, k !== 1)
            }
            const axis = t.u(x, s)
            if (k % 2) {
                g.oval(axis, y, 6 * s, 2 * s, m.dark)
                g.oval(axis, y - s, 5 * s, 1.4 * s, p.gold)
                metal(a, g, axis - s, y - 8 * s, 2 * s, 8 * s, p.gold)
                g.oval(axis, y - 8 * s, 4 * s, s, p.gold)
                candle(a, g, axis, y - 8 * s, 11 * s)
            } else {
                g.oval(axis, y, 13 * s, 5 * s, p.gold)
                for (let l = 0; l < 9; l++)
                    g.oval(
                        axis + r.int(-8, 8) * s,
                        y - r.int(2, 8) * s,
                        3 * s,
                        3 * s,
                        r.one([p.hot, p.gold, 0xb43339, 0x705487])
                    )
            }
        }
    }
    if (!feast) chandelier(a, cx - 20, 48, 42)
}
function workshop(a: Artwork) {
    const { front: g } = a,
        m = interior(a)
    const study = a.is('tower-study')
    const t = new View(study ? 290 : 251, 93, 175, 301)
    roomShell(a, { view: t, side: 53, brick: true, wall: m.wood, outside: 'valley', floor: study ? 'wood' : 'stone' })
    if (study) {
        windowBay(a, 188, 31, 181, 112, 3, true)
        bookshelf(a, g, 37, 181, 119, 156)
        bookshelf(a, g, 390, 183, 99, 163)
        table(a, g, 132, 228, 255, 52, 34)
        studyDesk(a)
        chair(a, g, 382, 232, 52, m.cloth)
        chair(a, g, 178, 248, 51, m.wood)
    } else {
        roseWindow(a, 250, 59, 42, 0x6baac8)
        for (const start of [68, 361]) {
            for (let j = 0; j < 4; j++) {
                const y = 51 + 29 * j
                timber(a, g, start, y, 86, 6, m.dark)
                bottles(a, g, start + 4, y - 1, 80, 22, true)
                lip(a, g, start, y + 6, 86, 5)
            }
        }
        circle(a, 249, 201, 138, 0x8ccefd)
        for (let j = 0; j < 8; j++) {
            const angle = (j * PI) / 4
            candle(a, g, 249 + cos(angle) * 151, 202 + sin(angle) * 41, 18)
        }
        g.glow(250, 146, 79, 0x437cca, 0.39)
        g.animate('formula', 250, 140, 33, 0x8ccefd)
        g.animate('motes', 254, 96, 141, 0xaccbef, 80)
    }
}

export function circle(a: Artwork, x: number, y: number, r: number, tint: number) {
    const { front: g, p, view: t } = a
    const loc = (angle: number, radius: number) => {
        const s = t.scale(radius * cos(angle) * r * 0.48 * min(1, (y - t.y) / 93))
        return t.point(x + sin(angle) * r * radius, y, s)
    }
    for (const size of [0.44, 0.79, 0.92, 1]) {
        let last: Point = loc(0, size)
        for (let j = 1; j <= 196; j++) {
            const pt = loc((2 * PI * j) / 196, size)
            g.line(...last, ...pt, tint)
            last = pt
        }
    }
    for (let j = 0; j < 8; j++) {
        const v = j * PI * 0.25,
            u = loc(v, 0.91)
        g.line(...u, ...loc(v + 0.75 * PI, 0.91), tint)
        g.oval(...u, 5, 3, p.sun)
        g.glow(...u, 23, tint, 0.54)
        g.animate('light', ...u, 6, tint)
    }
    g.glow(x, y, r, tint, 0.34, 0.37)
}
