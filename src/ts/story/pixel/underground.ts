import { breach, tank, communications, scope } from './facility'
import { altar, memorial, bunk, holdingDoor, conduit } from './undercroft'
import { basalt, springMouth, cavePool } from './grotto'
import { textureLayer } from './definition'
import { Artwork, Layer, W, H, PI, abs, sin, cos, round, floor, mix, clip, type Point } from './paints'
import { View } from './perspective'
import { arch, lancet, material } from './masonry'
import { circle, candle } from './hall'
import { ashlar, timber, metal } from './surface'
import { interior, roomShell } from './room'
import { table, monitor, papers, chair } from './furniture'
import { hallway, labStand, bottles } from './indoor'
import { water } from './horizon'
import { type, project } from './architecture'

function shard(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, hue: number, slant: number) {
    const { p } = a,
        top = y - h,
        tip: Point = [x + slant, top]
    const mid: Point = [x + slant * 0.69 + w * 0.26, top + h * 0.34]
    const left: Point = [x + slant * 0.77 - w, top + h * 0.27]
    const right: Point = [x + slant * 0.67 + w, top + h * 0.21]
    const side: Point = [x - w, y],
        end: Point = [x + w, y]
    g.poly([tip, left, mid], mix(p.sun, hue, 0.64))
    g.poly([tip, mid, right], mix(hue, p.ink, 0.12))
    g.poly([left, mid, [x + w * 0.19, y], side], mix(p.ink, hue, 0.47))
    g.poly([mid, right, end, [x + w * 0.19, y]], mix(p.ink, hue, 0.24))
    g.path([side, left, tip, right], hue)
    g.line(...mid, ...tip, p.sun)
    g.line(...mid, x + w * 0.19, y, hue)
    g.glow(...mid, w * 3, hue, 0.42, 2)
    g.animate('light', ...tip, 5, hue)
}

function stone(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, body: number, light: number) {
    const { p, rng: r } = a
    const crest = x + w * r.unit() * 0.84
    const pts: Point[] = [
        [x - w, y],
        [x - w * 0.68, y - h * 0.76],
        [crest - w * 0.5, y - h],
        [x + w * 0.67, y - h * 0.64],
        [x + w, y]
    ]
    g.poly(pts, body)
    g.poly([pts[0], pts[1], pts[2], [x + 0.21 * w, y - h * 0.66], [x - w * 0.26, y - h * 0.52]], mix(body, light, 0.44))
    g.poly([pts[2], pts[3], pts[4], [x + w * 0.34, y], [x + 0.24 * w, y - h * 0.64]], mix(body, p.ink, 0.43))
    g.path(pts.slice(0, 3), mix(body, light, 0.58))
    if (h > 8) g.flecks(r, x - w * 0.6, y - h * 0.55, w, h * 0.5, round(w * 0.49), light, 0.21, 3)
}

function cavern(a: Artwork) {
    const { back: g, front: f, p, rng: r } = a
    const ice = a.is('ice-cave'),
        lava = a.is('magma-chamber'),
        jewel = a.is('crystal')
    const glow = ice ? 0x93eafa : lava ? 0xff742d : jewel ? 0xb962ff : 0x5ea2ad
    const base = ice ? 0x224575 : lava ? 0x421735 : jewel ? 0x311360 : 0x183147
    const horizon = ice ? 154 : lava ? 166 : 149,
        cx = ice ? 175 : jewel ? 324 : 253
    a.indoor = true
    g.fade(0, 0, W, horizon, base, mix(glow, p.sun, 0.39))
    for (let j = 0; j < 5; j++) {
        const c = mix(glow, p.ink, 0.44 + j * 0.101)
        const y = horizon + j * 3
        let x = -32
        while (x < W + 36) {
            const w = r.int(9, 48)
            const h = round((abs(x - cx) / 260) ** 1.9 * r.int(100, 246)) + r.int(7, 26)
            stone(a, g, x, y, w, h, c, glow)
            x += round(w * r.unit() + 9)
        }
        const phase = r.unit() * 6
        for (let u = 0; u < W; u++) {
            const d = (u - cx) / 262
            const v = 79 - 19 * j + sin(u * 0.059 + phase) * 5 + sin(u * 0.17 + phase) * 2 + 87 * d * d
            g.rect(u, 0, 1, v, c)
            g.dot(u, v, mix(c, glow, 0.21))
        }
        for (let i = 0; i < 28; i++) {
            const u = r.int(0, W),
                h = r.int(9, 68),
                w = r.int(2, 19)
            const end = 64 - 16 * j + h + 71 * ((u - cx) / 256) ** 2
            g.poly(
                [
                    [u - w, 0],
                    [u + w, 0],
                    [u, end]
                ],
                c
            )
            g.line(u, end, u + w * 0.53, end * 0.5, mix(c, glow, 0.32))
            if (i % 8 === 0 && !lava) g.animate('drop', u, end, 63, p.glass)
        }
    }
    g.glow(cx, 118, 140, glow, 0.38, 0.68)
    if (!ice && !lava && !jewel) springMouth(a, cx, horizon)
    water(a, horizon, lava ? 0xec4c1b : ice ? 0x3a8db6 : base)
    if (lava) {
        basalt(a, cx, horizon)
        for (let j = 0; j < 14; j++) {
            const x = r.int(0, W),
                y = r.int(52, 164)
            if (abs(x - cx) < 130) continue
            g.fade(x, y, r.int(1, 9), horizon - y, 0x942045, 0xffbf43)
            g.glow(x, horizon, 41, glow, 0.74)
            g.animate('fire', x, horizon, r.int(10, 18), 0xff8e33)
        }
    }
    for (let i = 0; i < 110; i++) {
        const x = r.int(-28, W + 30),
            y = r.int(164, H + 19)
        if (abs(x - cx) < (y - 153) * 1.48 + 22 && y < 246) continue
        const w = r.int(5, 39),
            h = r.int(6, 21) + abs(x - cx) ** 2 * 0.00037
        stone(a, f, x, y, w, h, mix(base, p.ink, clip((y - 90) / 187)), glow)
    }
    if (ice || jewel) {
        for (let d = 0; d < 7; d++) {
            const x = d * 83 + 12,
                y = r.int(169, 237)
            if (abs(x - cx) < 74) continue
            for (let j = -2; j <= 2; j++) {
                const w = r.int(6, 17),
                    h = r.int(46, 127) - abs(j) * 12
                const c = j % 2 ? (ice ? 0x74cef5 : 0x3fc8ee) : glow
                shard(a, f, x + j * 13, y, w, h, c, j * 13)
            }
            stone(a, f, x, y + 12, 53, 24, base, glow)
        }
    } else if (lava) {
        for (let j = -3; j <= 3; j++) {
            if (j === 0) continue
            const x = cx + j * 38
            stone(a, f, x, 238 - abs(j) * 9, 27, 36 - abs(j) * 6, 0x321326, glow)
        }
        f.glow(cx, 195, 143, 0xff651a, 0.43, 0.53)
    } else {
        cavePool(a, f, cx)
        for (let i = 0; i < 19; i++) {
            const x = r.int(23, 477)
            if (abs(x - cx) < 100) continue
            const v = r.int(188, 244)
            f.rect(x, v - 11, 2, 12, p.glass)
            f.oval(x, v - 11, 7, 3, p.mint)
            f.glow(x, v - 9, 23, p.mint, 0.51)
        }
    }
}

function passage(a: Artwork) {
    const { p, front: g, back: b, rng: r } = a,
        m = material(a)
    const mine = a.is('mine'),
        rail = a.is('subway-tunnel'),
        sewer = a.is('sewer'),
        canal = sewer || a.is('catacomb')
    const t = new View(mine ? 189 : rail ? 315 : sewer ? 228 : 263, 107, 135, 349)
    const x = t.x,
        l = x - 58,
        h = x + 58
    const tint = mine ? 0xa75a3c : rail ? 0x394065 : sewer ? 0x216361 : 0x463652
    const glow = rail ? p.mint : sewer ? 0x9fdf76 : a.is('catacomb') ? 0x77cfea : p.gold
    roomShell(a, { view: t, left: l, right: h, roof: 36, wall: tint, floor: 'stone', brick: true })
    g.fade(l, 36, h - l, t.base - 36, mix(tint, p.ink, 0.38), p.ink)
    arch(g, x, t.base, 31, 81, 9, m.seam, m.lit, p.ink, p.ink)
    if (!rail) g.glow(x, 118, 74, glow, 0.34)
    else {
        g.oval(x + 11, 119, 3, 3, 0xff444b)
        g.animate('light', x + 11, 119, 4, 0xff3c39)
    }
    if (canal) {
        b.pixels.set(g.pixels)
        if (g.fine) b.fine?.pixels.set(g.fine.pixels)
        water(a, t.base, mix(tint, 0x2e8072, 0.62))
        g.poly(t.plane(x - 19, x + 19, t.base, 1, t.ground(H)), 0)
    }
    for (let u = 0; u < W; u++) {
        const s = abs(u - x) / 58
        if (s < 1) continue
        const z = t.depth(s)
        for (let v = 0; v < t.v(135, s); v++) {
            const y = t.y + (v - t.y) / s
            const row = floor(y / 9)
            const edge = floor((z + (row % 2) * 11) % 21)
            if (y % 9 < 0.9 || edge === 0) g.shade(u, v, p.ink, 0.5)
            if (floor(y % 9) === 1 && edge > 2) g.shade(u, v, glow, 0.067)
            if (v < t.v(42, s)) g.shade(u, v, p.ink, 0.57)
        }
    }
    if (mine || rail) {
        for (let z = 0; z < t.depth(t.ground(H)); z += 17) {
            const s = t.scale(z)
            g.poly(t.plane(x - 29, x + 29, t.base, s, t.scale(z + 3.5)), mine ? 0x442c29 : p.ink)
        }
        for (const d of [-1, 1]) {
            const u = x + 19 * d
            g.poly(t.plane(u - 1, u + 1, t.base, 1, t.ground(H)), p.ink)
            g.line(u, t.base, t.u(u, t.ground(H)), H, p.stone, 2)
        }
    }
    for (let k = 0; k < 8; k++) {
        const z = k * 38,
            s = t.scale(z)
        const base = t.v(t.base, s)
        if (mine) {
            for (const d of [-1, 1]) {
                const u = x + d * 48 * s
                timber(a, g, u - 4 * s, t.v(57, s), 8 * s, 78 * s, 0x4d312c)
                g.line(u, t.v(81, s), x + d * 22 * s, t.v(59, s), 0x2e1f26, 6 * s)
            }
            timber(a, g, x - 57 * s, t.v(51, s), 114 * s, 9 * s, 0x583930)
        } else {
            const rad = round(50 * s)
            arch(g, x, base, rad, 92 * s, round(6 * s), mix(tint, p.ink, 0.23), m.seam, p.ink)
        }
        for (const d of [-1, 1]) {
            const u = x + d * 47 * s
            const v = t.v(94, s)
            if (!mine) {
                const body = t.u(x + d * 53, s)
                for (let j = 0; j < 6; j++) {
                    const y = base - 11 * s * (j + 1)
                    const fill = mix(tint, p.ink, 0.29 + 0.075 * sin(j * 13 + k))
                    g.rect(body - 3 * s, y, 6 * s, 11 * s, fill)
                    g.rect(body - 3 * s, y, 6 * s, 0.68 * s, p.ink)
                    g.rect(body - d * 3 * s, y + s, 0.7 * s, 9 * s, mix(fill, p.glass, 0.17))
                    g.flecks(r, body - 2.5 * s, y, 4 * s, 9 * s, round(4 * s), p.ink, 0.31, 2)
                }
                metal(a, g, body - 4 * s, base - 6 * s, 8 * s, 6 * s, m.seam)
            }
            if (canal) {
                g.line(x + d * 22, t.base, t.u(x + d * 22, t.ground(H)), H, m.dark, 3)
                g.line(x + d * 21, t.base, t.u(x + d * 21, t.ground(H)), H, p.stone)
            }
            if ((k + d) % 3 === 0 || k % 2 === 1) {
                metal(a, g, u - 2 * s, v, 4 * s, 12 * s, p.ink)
                const metalColor = mix(p.stone, p.ink, 0.36)
                g.line(u, v + 5 * s, u + 5 * s * d, v + 8 * s, metalColor, round(1.6 * s))
                g.oval(u, v + 3 * s, 3 * s, 1.44 * s, p.ink)
                g.oval(u, v, 2 * s, 4 * s, glow)
                if (rail || sewer || canal) {
                    g.rect(u - 3 * s, v - 4 * s, 6 * s, s, p.ink)
                    for (const offset of [-1, 1]) g.rect(u + offset * 1.55 * s, v - 4 * s, 0.56 * s, 7 * s, metalColor)
                    g.span(u - 2 * s, v + s, 4 * s, m.dark)
                    g.span(u - s, v - 2 * s, s, p.sun)
                } else {
                    g.rect(u - s, v + 4 * s, 1.7 * s, 8 * s, 0x684234)
                    for (let j = 1; j < 4; j++) g.span(u - 2 * s, v + j * s, 4 * s, mix(0x784041, p.ink, j * 0.17))
                }
                g.glow(u, v, 29 * s, glow, 0.55)
                g.animate(mine || a.is('dungeon') ? 'fire' : 'light', u, v, 5 * s, glow)
                g.glow(u, base, 30 * s, glow, 0.24, 0.32)
            }
        }
    }
    if (sewer || rail)
        for (const d of [-1, 1]) {
            for (let k = 0; k < 3; k++) {
                const u = x + d * (35 + k * 5),
                    y = 65 + 5 * k
                g.poly(t.plane(u - 2, u + 2, y, 1, 6), p.ink)
                g.line(u, y, t.u(u, 6), t.v(y, 6), m.lit)
            }
        }
    for (let j = 0; j < 132; j++) {
        const y = r.int(139, 255),
            s = t.ground(y)
        const u = t.u(r.int(l, h), s)
        if (canal && abs(u - x) < 21 * s) continue
        const length = s * r.int(1, 3)
        const grey = mix(tint, p.ink, r.unit() * 0.46)
        g.rect(u, y, length, s, grey)
        if (s > 1.5) {
            g.span(u + 1, y, length * 0.71, mix(grey, glow, 0.26))
            g.span(u, y + s, length, p.ink)
        }
    }
    if (a.is('dungeon')) {
        arch(g, x, t.base, 23, 69, 5, m.dark, m.lit, p.ink, p.ink)
        for (let k = -4; k <= 4; k++) {
            const top = 77 + k * k * 0.52
            g.rect(x + 4 * k, top, 2, 58 - k * k * 0.52, m.seam)
            g.rect(x + 4 * k, top, 1, 57 - k * k * 0.52, m.dark)
        }
        g.rect(x - 17, 110, 35, 3, m.dark)
        g.rect(x - 17, 117, 35, 3, m.dark)
        g.glow(x + 4, 114, 46, 0x834649, 0.45)
        holdingDoor(a, x)
    }
    if (rail || mine) {
        for (let i = 0; i < 3; i++) {
            const u = x + (mine ? 1 : -1) * (58 + i * 6),
                y = 119 - i * 3
            g.line(u, y, t.u(u, 6), t.v(y, 6), p.ink, 2)
        }
        if (rail) {
            const u = x - 135
            metal(a, g, u, 126, 12, 72, p.ink)
            metal(a, g, u - 5, 68, 23, 69, 0x272b3d)
            for (let k = 0; k < 3; k++) {
                const y = 81 + k * 21
                g.oval(u + 6, y, 8, 9, p.ink)
                g.oval(u + 6, y, 6, 7, k === 0 ? 0xf44339 : 0x313544)
                g.span(u + 2, y - 3, 6, k === 0 ? 0xffb082 : p.stone)
                g.span(u - 3, y - 9, 18, p.stone)
            }
            g.glow(u + 6, 81, 38, 0xff1726, 0.61)
            g.animate('light', u + 6, 81, 7, 0xff1726)
        } else {
            const u = x + 112
            for (let j = 0; j < 5; j++) stone(a, g, u + r.int(0, 39), 166, 19, r.int(14, 38), m.dark, p.stone)
            for (const x0 of [u - 6, u + 47]) {
                g.oval(x0, 203, 11, 11, p.ink)
                g.ring(x0, 203, 8, p.stone, 2)
                g.oval(x0, 203, 3, 3, p.stone)
            }
            g.poly(
                [
                    [u - 28, 159],
                    [u + 68, 159],
                    [u + 55, 196],
                    [u - 17, 196]
                ],
                m.dark
            )
            for (let j = 0; j < 4; j++) metal(a, g, u - 25 + j * 3, 160 + j * 8, 92 - j * 5, 8, mix(tint, m.seam, 0.42))
            g.rect(u + 9, 161, 5, 33, p.ink)
        }
    }
    if (canal) {
        for (let j = 0; j < 12; j++) g.animate('drop', r.int(0, 511), r.int(0, 106), r.int(45, 153), p.glass)
        g.animate('haze', x, 169, 44, glow, W)
        if (sewer) conduit(a, x)
    }
}

export function underground(a: Artwork) {
    if (a.is('abandoned')) {
        hallway(a)
        breach(a)
    } else if (a.is('cave', 'crystal', 'ice-cave', 'magma-chamber')) cavern(a)
    else if (a.is('prison', 'ritual', 'crypt')) cell(a)
    else if (a.is('server')) datacenter(a)
    else if (a.is('lab', 'bunker')) bunker(a)
    else passage(a)
}

function cell(a: Artwork) {
    const { p, front: g, rng: r } = a,
        m = material(a)
    const prison = a.is('prison'),
        ritual = a.is('ritual')
    const t = new View(ritual ? 260 : 214, 92, 166, 318)
    roomShell(a, { view: t, side: 58, floor: 'stone', wall: m.seam, brick: true })
    const tint = ritual ? 0xe9598c : prison ? p.glass : 0x8a7ae3
    if (prison) {
        metal(a, g, 154, 48, 109, 49, m.dark)
        g.rect(159, 53, 99, 37, 0)
        for (let u = 162; u < 259; u += 16) metal(a, g, u, 51, 5, 42, p.stone)
        for (let u = 160; u < 254; u += 16) {
            for (let j = 0; j < 95; j++) {
                const x = u - j * 1.27
                for (let k = 0; k < 11; k++) g.shade(x + k, 97 + j, p.sun, 0.22 * (1 - j / 151))
            }
        }
        table(a, g, 261, 192, 144, 34, 18, true)
        g.fade(259, 137, 147, 20, m.body, m.dark)
        g.rect(271, 134, 37, 12, m.lit)
        for (let i = 0; i < 12; i++) g.span(r.int(309, 352), r.int(137, 156), r.int(6, 24), p.shade)
        metal(a, g, 73, 121, 38, 47, m.body)
        g.oval(92, 122, 22, 7, p.glass)
        g.oval(92, 122, 19, 5, p.stone)
        bunk(a)
        for (let i = 0; i < 9; i++) {
            const u = -8 + i * 69
            g.rect(u - 3, 0, 14, H, p.ink)
            metal(a, g, u, 0, 8, H, m.dark)
            g.rect(u, 0, 2, H, m.seam)
            if (i > 1 && i < 6) g.glow(u, 62, 27, p.glass, 0.13, 1.76)
        }
        metal(a, g, 0, 18, W, 13, m.dark, 71)
        metal(a, g, 0, 217, W, 17, m.dark, 71)
        metal(a, g, 381, 105, 71, 65, m.dark)
        metal(a, g, 386, 110, 61, 55, m.seam)
        g.oval(416, 129, 9, 9, p.ink)
        g.rect(413, 132, 7, 17, p.ink)
        for (const x of [391, 439]) for (const y of [115, 159]) g.oval(x, y, 2, 2, p.glass)
        return
    }
    const cx = t.x
    for (const d of [-1, 1])
        for (let j = 0; j < 2; j++) {
            const x = cx + d * (98 + 63 * j)
            arch(g, x, 151, 23, 103, 6, m.body, m.lit, p.ink, p.ink)
            if (!ritual) {
                for (let k = 0; k < 3; k++) {
                    const y = 150 - k * 27
                    timber(a, g, x - 21, y, 42, 5, m.dark)
                    for (let j = -1; j <= 1; j += 2) {
                        const u = x + 9 * j
                        g.oval(u, y - 11, 7, 8, m.lit)
                        g.rect(u - 5, y - 10, 10, 9, m.body)
                        g.oval(u - 3, y - 10, 2, 2, p.ink)
                        g.oval(u + 3, y - 10, 2, 2, p.ink)
                        g.span(u - 2, y - 4, 5, p.ink)
                        g.dot(u, y - 6, m.dark)
                    }
                }
            } else lancet(a, g, x, 135, 10, 64, true, tint)
            candle(a, g, x - 11, 166, r.int(12, 24))
        }
    if (ritual) {
        g.ring(cx, 73, 42, p.ink, 4)
        g.ring(cx, 73, 41, tint)
        for (let n = 0; n < 6; n++) {
            const v = (n * PI) / 3
            g.line(
                cx + cos(v) * 37,
                73 + sin(v) * 37,
                cx + cos(v + (PI * 2) / 3) * 37,
                73 + sin(v + (PI * 2) / 3) * 37,
                tint
            )
        }
        g.glow(cx, 67, 83, tint, 0.31)
        ashlar(g, cx - 52, 127, 104, 34, m.seam, m.dark, m.lit)
        timber(a, g, cx - 56, 122, 112, 8, m.dark)
        circle(a, cx, 198, 116, tint)
        altar(a, cx)
        for (let n = 0; n < 8; n++) {
            const v = (n * PI) / 4
            candle(a, g, cx + cos(v) * 132, 198 + sin(v) * 36, 19)
        }
    } else {
        const stoneColor = mix(m.body, 0x3b3342, 0.37)
        for (let j = 0; j < 3; j++) g.rect(cx - 47 - j * 9, 166 + 6 * j, 94 + 18 * j, 6, j % 2 ? m.dark : stoneColor)
        arch(g, cx, 154, 42, 109, 10, m.body, m.lit, p.ink, p.ink)
        ashlar(g, cx - 61, 131, 122, 48, stoneColor, m.dark, m.lit)
        metal(a, g, cx - 68, 126, 136, 12, m.seam)
        g.rect(cx - 21, 142, 42, 22, m.dark)
        for (let j = 0; j < 4; j++) g.span(cx - 16, 146 + 3 * j, 30 - j * 3, m.lit)
        for (const x of [cx - 51, cx + 48]) candle(a, g, x, 126, 17)
        memorial(a, cx)
        g.glow(cx, 85, 117, tint, 0.23)
    }
    for (let j = 0; j < 67; j++) {
        const x = r.int(-8, W),
            y = r.int(174, 262)
        if (abs(x - cx) > 136) stone(a, g, x, y, r.int(9, 36), r.int(7, 18), m.dark, tint)
    }
}
function datacenter(a: Artwork) {
    const { front: g, p, rng: r } = a
    const t = new View(271, 111, 144, 314)
    const l = t.x - 58,
        h = t.x + 58
    roomShell(a, { view: t, left: l, right: h, wall: 0x202b44, roof: 51, floor: 'tile' })
    metal(a, g, t.x - 21, 80, 42, 64, 0x314459)
    g.rect(t.x - 15, 91, 30, 18, p.ink)
    g.span(t.x - 11, 86, 22, p.mint)
    for (const d of [-1, 1]) {
        const side = d < 0 ? l : h
        const rack = textureLayer(g, 82, 185)
        for (let k = 0; k < 7; k++) {
            const s = t.scale(k * 34),
                next = t.scale(k * 34 + 33)
            const u = t.u(side, s),
                x = t.u(side, next)
            const y = t.v(t.base, s),
                v = t.v(t.base, next)
            rack.rect(0, 0, 82, 185, 0x11172d)
            for (let j = 0; j < 17; j++) {
                const base = 7 + 10 * j
                rack.rect(4, base, 73, 9, 0x283047)
                rack.span(7, base + 1, 64, p.ink)
                for (let n = 0; n < 10; n++) rack.rect(19 + n * 4, base + 3, 2, 4, p.ink)
                for (let n = 0; n < 4; n++) rack.rect(7 + 3 * n, base + 3, 2, 2, r.unit() > 0.44 ? p.mint : p.stone)
                rack.rect(66, base + 2, 7, 3, r.unit() > 0.68 ? p.hot : p.glass)
                rack.rect(66, base + 6, 7, 2, p.ink)
                if (j % 6 === 3) rack.span(19, base + 4, 29, p.glass)
            }
            project(g, rack, 82, 185, x, u, v, y, t.y, p.dark, 0.23, 80 * next)
            g.rect(x - 1, t.v(64, next), 2 * next, 80 * next, 0x151b30)
            if (x > 0 && x < W) {
                g.glow(x, 129, 37 * next, 0x316cda, 0.17)
                for (let j = 0; j < 6; j++)
                    g.animate(
                        'light',
                        t.u(side, (s + next) * 0.5),
                        t.v(71 + j * 10, (s + next) * 0.5),
                        2 * next,
                        j % 2 ? p.mint : 0x6e9cf9
                    )
            }
        }
        for (const y of [58, 143]) g.line(side, y, t.u(side, 5), t.v(y, 5), 0x73ccfd, 2)
    }
    for (let j = 0; j < 8; j++) {
        const s = t.scale(29 * j),
            w = 16 * s,
            y = t.v(54, s)
        g.rect(t.x - w, y, 2 * w, 2 * s, p.glass)
        g.glow(t.x, y, 53 * s, 0x7bcdf9, 0.25, 0.26)
        g.glow(t.x, t.v(t.base, s), 49 * s, 0x649aef, 0.28, 0.28)
    }
}

function bunker(a: Artwork) {
    const lab = a.is('lab')
    const { front: g, p, rng: r } = a
    const m = interior(a)
    const t = new View(lab ? 278 : 203, 94, 174, 317)
    roomShell(a, { view: t, brick: !lab, wall: lab ? 0x536f7b : 0x484033, side: 43, floor: 'tile' })
    for (let i = 0; i < 3; i++) {
        const y = i * 9 + 17
        metal(a, g, 0, y, W, 9, p.shade, 47)
        g.span(0, y + 1, W, p.stone)
    }
    if (lab) {
        for (let i = 0; i < 3; i++) tank(a, 96 + i * 88, i)
        metal(a, g, 339, 47, 105, 128, p.stone)
        for (let j = 0; j < 4; j++) {
            const y = 81 + j * 27
            g.rect(347, y - 20, 89, 22, p.dark)
            bottles(a, g, 352, y - 1, 79, 18)
        }
        table(a, g, 178, 235, 241, 54, 17, true)
        monitor(a, g, 319, 176, 81, 48)
        scope(a, 292, 179)
        labStand(a, g, 214, 177)
        labStand(a, g, 240, 175)
        papers(a, g, 257, 178, 26)
    } else {
        metal(a, g, 65, 47, 143, 136, m.dark)
        metal(a, g, 73, 53, 127, 127, 0x626352, 21)
        g.ring(133, 116, 33, p.ink, 7)
        g.ring(133, 116, 33, p.stone, 3)
        for (let k = 0; k < 6; k++)
            g.line(133, 116, 133 + 32 * sin((k * PI) / 3), 116 + 32 * cos((k * PI) / 3), p.dark, 4)
        g.oval(134, 118, 8, 8, p.stone)
        g.oval(132, 116, 6, 6, p.dark)
        g.rect(93, 65, 74, 14, m.dark)
        type(g, 'B-07', 116, 68, p.gold)
        g.oval(128, 38, 6, 6, p.hot)
        g.glow(128, 37, 37, p.hot, 0.57)
        g.animate('light', 128, 38, 8, p.hot)
        metal(a, g, 241, 55, 197, 94, p.ink)
        for (let j = 0; j < 6; j++) {
            const u = 247 + (j % 3) * 64,
                v = 61 + 41 * floor(j / 3)
            g.rect(u, v, 58, 37, 0x254341)
            g.flecks(r, u, v, 58, 36, 104, p.mint, 0.21, 4)
            for (let y = 3; y < 36; y += 4) g.span(u, v + y, 58, 0x203237)
            if (j % 2) g.ring(u + 26, v + 17, 14, p.mint)
            else for (let y = 0; y < 6; y++) g.span(u + 6, v + 4 + y * 4, r.int(6, 35), p.mint)
        }
        g.glow(331, 86, 124, p.mint, 0.21)
        table(a, g, 217, 204, 231, 52, 13, true)
        chair(a, g, 320, 225, 52, m.dark)
        papers(a, g, 267, 146, 31)
        communications(a)
        for (const u of [31, 106]) {
            metal(a, g, u, 169, 68, 46, 0x474535)
            for (const dx of [8, 49]) metal(a, g, u + dx, 168, 7, 48, p.ink)
            type(g, '02', u + 23, 188, p.glass)
        }
    }
}
