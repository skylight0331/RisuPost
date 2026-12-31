import { type Artwork, type Layer, Random, type Point, W, H, mix, sin, cos, PI, round, min, max, clip } from './paints'
import { textureLayer } from './definition'
import { View } from './perspective'
import { project, pane, balcony, fan } from './architecture'
import { ashlar, plaster, lip, cast, timber } from './surface'
import { broadleaf, tuft, leaves } from './grove'

// A descending lane. The centre of the view for *horizontal* edges stays at
// eye level. The gutter and the foot of the retaining walls use a lower
// point instead; each house sits on a level foundation above its own step.
const eye = 102,
    vx = 268,
    road = new View(vx, 149, 218, 293)
function stucco(a: Artwork, r: Random) {
    const { p } = a
    return mix(p.shade, r.one([0xe0d4bd, 0xe0e2e1, 0xc1b096, 0xf5c6a7, 0x91adab, 0xd4ccae]), 0.15 + 0.54 * p.light)
}
function houseWall(a: Artwork, r: Random, w: number, h: number, body: number, side = false) {
    const { p } = a,
        g = textureLayer(a.back, w, h)
    const wood = mix(0x602e25, p.ink, 0.68 - 0.28 * p.light)
    plaster(a, g, 0, 0, w, h, body)
    for (let i = 0; i < 4; i++) {
        const u = r.int(4, w - 6)
        g.rect(u, 7, 0.75, h - 8, mix(body, p.dark, 0.14))
    }
    const split = round(h * 0.52)
    for (const y of [7, split]) {
        const n = side ? 2 : 3,
            span = w / n
        for (let j = 0; j < n; j++) {
            const u = round(j * span),
                door = y === split && !side && j === 1
            if (door) {
                timber(a, g, u + 4, y + 12, span - 8, h - y - 13, wood, true)
                for (let k = 0; k < 5; k++) g.rect(u + 10 + k * 5, y + 16, 3, h - y - 26, mix(p.sky, p.dark, 0.56))
                g.rect(u + span - 10, h - 29, 2, 9, p.glass)
                g.rect(u + 12, y + 2, 19, 6, p.shade)
                g.rect(u + 13, y + 3, 16, 3, p.night ? p.sun : p.lit)
            } else {
                const wide = r.unit() < 0.54
                const ww = round(span * (wide ? 0.72 : 0.52))
                pane(a, g, r, u + round((span - ww) / 2), y + 10, ww, r.int(28, 41), body, side && y === split)
            }
        }
    }
    if (!side && r.unit() > 0.2) balcony(a, g, r, 8, split - 6, w - 17)
    else {
        g.rect(0, split - 3, w, 3, p.ink)
        g.span(0, split - 4, w, mix(p.stone, wood, 0.5))
        lip(a, g, 0, split, w, 8)
    }
    g.rect(0, 0, 4, h, wood)
    g.rect(0, 0, 1, h, p.lit)
    g.rect(w - 6, 0, 4, h, p.shade)
    g.rect(w - 6, 0, 1, h, p.stone)
    g.rect(0, h - 6, w, 6, p.stone)
    lip(a, g, 0, 0, w, 12)
    cast(a, g, 2, 0, w - 2, h - 5, r.unit() * 0.41, true)
    if (side) fan(g, p, 7, h - 25)
    return g
}

function house(a: Artwork, d: number, i: number, n: number, f: number) {
    const { back: g, p } = a
    const r = new Random(54753 + d * 2671 + i * 377)
    const body = stucco(a, r),
        slate = mix(p.shade, r.one([0x285675, 0x604450, 0x884e4b, 0x526883, p.ink]), p.light * 0.55)
    const width = 142,
        height = r.int(147, 181),
        span = 107
    const lateral = r.int(176, 197)
    const x = (s: number, off = 0) => vx + d * (lateral + off) * s
    const near = x(n),
        far = x(f),
        outer = x(n, span)
    const y = road.v(road.base, n),
        end = eye + ((y - eye) * f) / n,
        bottom = road.v(road.base, f)
    const top = y - height * n,
        pitch = 39,
        peak = top - pitch * n
    const fade = 0.43 * clip((0.75 - n) / 0.59)
    const color = (c: number) => mix(c, p.air, fade)
    g.poly(
        [
            [near, y - 3],
            [far, end - 3],
            [far, bottom],
            [near, y]
        ],
        color(mix(p.stone, p.ink, 0.64))
    )
    project(g, houseWall(a, r, width, height, body), width, height, near, far, y, end, eye, p.air, fade, height * n)
    if (max(near, outer) > 0 && min(near, outer) < W) {
        const wall = houseWall(a, r, span, height, body, true)
        project(g, wall, span, height, near, outer, y, y, eye, p.sky, fade + 0.19, height * n)
    }
    const pitchX = span * 0.49
    const roof = (off: number, h: number, s: number): Point => [x(s, off), eye + ((top - h * n - eye) * s) / n]
    g.poly([roof(-7, 0, n), roof(pitchX, pitch, n), roof(span + 7, 0, n)], color(mix(body, p.shade, 0.36)))
    g.poly([roof(-7, 0, n), roof(-7, 0, f), roof(pitchX, pitch, f), roof(pitchX, pitch, n)], color(slate))
    for (let j = 0; j < 9; j++) {
        const t = j / 9,
            off = -7 + (pitchX + 7) * t
        g.path([roof(off, pitch * t, n), roof(off, pitch * t, f)], color(mix(slate, p.dark, 0.66)), max(0.55, n * 1.6))
        g.path(
            [roof(off, pitch * t + 0.9, n), roof(off, pitch * t + 0.9, f)],
            color(mix(slate, p.glass, 0.29)),
            n * 0.67
        )
    }
    for (let j = 1; j < 25; j++) {
        const s = n / (1 + (j / 25) * (n / f - 1))
        g.path([roof(-7, 0.8, s), roof(pitchX, pitch, s)], color(mix(slate, p.ink, 0.35)), 0.65 * s)
    }
    for (const [off, h] of [
        [pitchX, pitch],
        [-7, 0]
    ]) {
        g.path([roof(off, h, n), roof(off, h, f)], color(p.dark), 2 * n)
        g.path([roof(off, h + 1, n), roof(off, h + 1, f)], color(mix(slate, p.glass, 0.42)), 0.7 * n)
    }
    g.path([roof(-7, 0, n), roof(pitchX, pitch, n), roof(span + 7, 0, n)], color(p.ink), 4 * n)
    g.path([roof(-7, 0.7, n), roof(pitchX, pitch + 0.7, n), roof(span + 7, 0.7, n)], color(p.stone), 1.7 * n)
    const mid = x(n, pitchX)
    for (let j = 0; j < 4; j++) g.rect(mid - 9 * n, top - (20 - j * 3) * n, 18 * n, 1.6 * n, color(p.shade))
    if (i % 3 !== 2 && n < 0.71) {
        const u = x(f, pitchX),
            pt = eye + ((peak - eye) * f) / n
        g.line(u, pt + 3, u, pt - 49 * f, color(p.dark))
        g.line(u - 10 * f, pt - 38 * f, u + 11 * f, pt - 42 * f, color(p.ink))
        for (let j = 0; j < 5; j++) {
            const q = u + (j * 5 - 10) * f,
                v = pt - (38 + j) * f
            g.line(q - 2 * f, v - 5 * f, q + 2 * f, v + 4 * f, color(p.dark))
        }
    }
}

// Hydrangeas grow in clumps with a shaded underside, a sunlit shoulder
// and separate four-petal florets. Stems lean out over the gutter stones.
function flowers(a: Artwork, x: number, y: number, size: number, side: number) {
    const { front: g, p, rng: r } = a
    const leaf = leaves(a, 0x397861)
    tuft(g, r, x, y - size * 0.61, size, leaf, side)
    for (let j = 0; j < size * 1.2; j++) {
        const rad = r.unit() * PI * 2,
            dist = r.unit() * size
        const xx = x + dist * sin(rad),
            yy = y - size * 0.51 + dist * 0.61 * cos(rad)
        const w = size * 0.41,
            h = 0.18 * size,
            d = r.unit() < 0.5 ? -1 : 1
        g.poly(
            [
                [xx, yy],
                [xx + d * w * 0.37, yy - h * 1.2],
                [xx + w * d, yy - h],
                [xx + w * 0.62 * d, yy + h * 0.2]
            ],
            r.one(leaf.slice(1, 4))
        )
        g.line(xx, yy, xx + w * d * 0.87, yy - h, leaf[r.unit() > 0.6 ? 4 : 2], 0.45)
    }
    for (let j = 0; j < 4; j++) {
        const xx = x + size * ((j % 2) - 0.52) * 1.23 + r.unit() * 4,
            yy = y - size * (j < 2 ? 0.98 : 0.43) + r.int(-2, 2)
        const radius = size * (0.21 + 0.25 * r.unit())
        const hue = mix(p.shade, r.one([0x91a5f1, 0x777ada, 0xb481c5, 0x5881cf]), 0.34 + p.light * 0.61)
        g.oval(xx, yy, radius, radius * 0.82, mix(leaf[0], hue, 0.68))
        for (let k = 0; k < radius * 4; k++) {
            const angle = r.unit() * PI * 2,
                dist = Math.sqrt(r.unit())
            const dx = dist * sin(angle),
                dy = dist * cos(angle) * 0.81
            const u = xx + radius * dx,
                v = yy + radius * dy
            const tone = mix(hue, dy > 0 ? p.ink : p.sun, Math.abs(dy * 0.68 - dx * 0.15 * side))
            const s = 0.08 * size
            g.rect(u - s, v - s * 0.4, s * 2, s, tone)
            g.rect(u - s * 0.4, v - s, s, 1.85 * s, tone)
            if (r.unit() > 0.35) g.rect(u, v, s * 0.5, s * 0.5, mix(tone, p.sun, 0.73))
        }
    }
}

function boundary(a: Artwork, d: number, n: number, f: number, i: number) {
    const { p, back: g, rng: r } = a
    const w = 164,
        h = 73,
        wall = textureLayer(g, w, h)
    const white = mix(p.stone, p.glass, 0.46),
        slate = mix(p.stone, p.dark, 0.3)
    const dark = mix(0x49312b, p.ink, 0.63)
    const y = road.v(road.base, n),
        end = road.v(road.base, f)
    const post = 139
    const x0 = road.u(vx + d * post, n),
        x1 = road.u(vx + d * post, f)
    const u = d === 1 ? 0 : 40
    ashlar(wall, u, 23, 124, h - 23, white, slate, p.glass, 10)
    for (let j = 0; j < 6; j++) {
        const pos = u + j * 20 + 3
        wall.rect(pos, 28, 13, 7, slate)
        for (let k = 0; k < 2; k++) {
            const x = pos + 4 + 5 * k
            wall.oval(x, 31, 2.3, 2.2, p.dark)
            wall.dot(x, 31, p.ink)
        }
    }
    wall.rect(u, 19, 124, 5, p.stone)
    wall.span(u, 19, 124, p.glass)
    lip(a, wall, u, 24, 124, 7)
    const gate = d === 1 ? 124 : 0
    timber(a, wall, gate, 12, 40, h - 12, dark, true)
    for (let k = 1; k < 40; k += 4) wall.rect(gate + k, 13, 1, 59, p.ink)
    wall.rect(gate, 9, 40, 4, p.shade)
    wall.rect(gate + 18, 44, 3, 8, p.stone)
    const plaque = d === 1 ? 108 : 41
    wall.rect(plaque, 16, 15, h, slate)
    wall.rect(plaque - 1, 13, 17, 4, p.shade)
    wall.rect(plaque + 2, 23, 11, 4, p.glass)
    wall.rect(plaque + 1, 30, 13, 8, p.dark)
    wall.rect(plaque + 1, 29, 12, 3, i % 2 ? mix(0x9b4535, p.dark, 0.23) : white)
    wall.rect(plaque + 3, 42, 5, 9, p.ink)
    wall.rect(plaque + 4, 48, 3, 2, p.lit)
    cast(a, wall, 0, 24, w, h - 24, 0.42, true)
    // Slope of the foundation, with level coping above and a stepped join.
    const endLevel = eye + ((y - eye) * f) / n
    const rise = end - endLevel
    g.poly(
        [
            [x0, y - 2 * n],
            [x1, endLevel - 2 * f],
            [x1, end],
            [x0, y]
        ],
        slate
    )
    for (let j = 1; j <= 3; j++) g.line(x0, y - j * n, x1, endLevel + (rise * j) / 3 - j * f, p.shade, 0.6 * f)
    project(g, wall, w, h, x0, x1, y, endLevel, eye, p.air, i * 0.051, h * n)
    const pal = leaves(a, i % 2 ? 0x65953e : 0x377b64)
    for (let j = 0; j < 13; j++) {
        const factor = 0.22 + (0.78 * j) / 13
        const s = (n * f) / (n + (f - n) * factor)
        const u = vx + d * post * s
        const v = eye + ((y - eye) / n - 51) * s
        tuft(g, r, u, v - r.int(4, 14) * s, 9 * s, pal, -d)
        if (j % 5 === 3) for (let k = 0; k < 11; k++) tuft(g, r, u + r.int(-5, 5) * s, v + k * 2 * s, 3 * s, pal, -d)
    }
}

function bitumen(a: Artwork) {
    const { p, back: g, rng: r } = a
    const shade = mix(p.ink, 0x826873, p.light * 0.39),
        dust = mix(p.stone, p.lit, 0.28)
    g.fade(0, 149, W, 107, mix(dust, p.air, 0.1), shade)
    for (let y = 151; y < H; y++) {
        const s = road.ground(y),
            z = road.depth(s)
        const joint = ((z % 32) + 32) % 32 < 1.25 / s
        for (const d of [-1, 1]) {
            const paint = (a: number, b: number, c: number) => g.span(vx + (d === 1 ? a : -b) * s, y, (b - a) * s, c)
            paint(135, 240, p.shade)
            paint(115, 137, joint ? p.ink : dust)
            paint(116, 119, p.shade)
            paint(133, 134, p.dark)
            if (((z % 152) + 152) % 152 < 23) paint(119, 134, joint || round(z) % 3 ? p.dark : p.stone)
            paint(103, 108, mix(p.glass, p.sun, 0.28))
        }
        for (let j = 0; j < 22; j++) {
            const x = vx + r.int(-137, 137) * s
            const old = g.at(x, y)
            const tone = r.unit() > 0.73 ? p.glass : p.ink
            g.span(x, y, 1 + r.unit() * s * 6, mix(old, tone, r.unit() * 0.27))
        }
    }
    for (let i = 0; i < 6; i++) {
        const u = vx + r.int(-97, 97),
            v = road.v(road.base, r.unit() + 0.49)
        for (let k = 0; k < 12; k++) {
            const x = u + k * 2 + r.int(-3, 3)
            g.line(x, v + k, x + 3, v + k + 1, mix(g.at(x, v + k), p.dark, 0.45), 0.6)
        }
    }
    const cover = road.point(vx - 20, road.base, 1.15)
    g.oval(...cover, 16, 5.4, p.ink)
    g.oval(...cover, 15.3, 4.8, dust)
    g.oval(...cover, 14.2, 4, p.shade)
    for (let i = 0; i < 11; i++)
        g.line(cover[0] - 11 + i * 2, cover[1] - 2, cover[0] - 9 + i * 2, cover[1] + 2, p.stone, 0.6)
}

function wires(a: Artwork) {
    const { p, back: g } = a
    let last: [number, number, number] = [-80, -44, 2.57]
    const steel = mix(p.ink, p.stone, 0.42)
    for (const s of [1.08, 0.56, 0.32, 0.17, 0.09]) {
        const [x, y] = road.point(vx - 128, road.base, s)
        const top = y - 193 * s
        g.rect(x - 2.7 * s, top, 5.4 * s, y - top, p.ink)
        g.rect(x - 1.7 * s, top, 2.8 * s, y - top, steel)
        g.rect(x + 0.7 * s, top, 1.2 * s, y - top, p.stone)
        g.rect(x - 4 * s, top + 24 * s, 8 * s, 5 * s, p.ink)
        g.rect(x - 12 * s, top + 39 * s, 10 * s, 25 * s, steel)
        g.rect(x - 5 * s, top + 39 * s, 2 * s, 25 * s, p.stone)
        for (let j = 0; j < 2; j++) {
            g.rect(x - 15 * s, top + (7 + j * 29) * s, 31 * s, 2 * s, p.ink)
            for (let k = 0; k < 4; k++) {
                const u = x + (k * 8 - 12) * s,
                    t = top + (4 + j * 29) * s
                g.rect(u, t, 2 * s, 4 * s, p.dark)
                const start = last[0] + (k * 8 - 12) * last[2],
                    v0 = last[1] + (4 + j * 29) * last[2]
                let prev: Point = [start, v0]
                for (let m = 1; m <= 25; m++) {
                    const z = m / 25
                    const pt: Point = [
                        start + (u - start) * z,
                        v0 + (t - v0) * z + z * (1 - z) * (36 + 4 * k) * last[2]
                    ]
                    g.path([prev, pt], p.ink, max(0.32, 0.96 * s))
                    prev = pt
                }
            }
        }
        const lap = y - 37 * s
        g.rect(x - 2 * s, lap, 4 * s, 16 * s, mix(0xede9d9, p.stone, 0.39))
        for (let j = 0; j < 4; j++) g.rect(x, lap + (2 + j * 3) * s, 1.4 * s, s, p.shade)
        last = [x, top, s]
    }
}
export function residential(a: Artwork) {
    const { p, back: g, rng: r } = a
    a.view = road
    bitumen(a)
    // Short side street and terraced roofs at the far end of the slope.
    const body = mix(p.air, p.shade, 0.5)
    for (let j = 0; j < 2; j++)
        for (let k = 0; k < 10; k++) {
            const x = 173 + k * 19 + j * 7,
                y = 141 + j * 7,
                h = r.int(9, 18)
            g.rect(x, y - h, 18, h, mix(body, p.glass, r.unit() * 0.4))
            g.rect(x, y - h, 5, h, body)
            g.poly(
                [
                    [x - 2, y - h],
                    [x + 3, y - h - 5],
                    [x + 15, y - h - 5],
                    [x + 20, y - h]
                ],
                mix(body, p.ink, r.unit() * 0.42)
            )
            for (let i = 0; i < 3; i++)
                g.rect(x + 6 + i * 4, y - 7, 3, 5, mix(p.night && k % 3 ? p.gold : p.shade, body, 0.33))
            g.span(x, y, 19, p.stone)
        }
    for (let j = 0; j < 8; j++) {
        const x = 202 + j * 18
        g.rect(x, 144, 1, 10, p.shade)
        g.span(x, 145, 18, p.dark)
        g.span(x, 146, 18, p.lit)
    }
    g.span(229, 153, 75, mix(p.glass, body, 0.38))
    for (let i = 0; i < 5; i++) g.span(250 + i * 7, 151, 4, p.glass)
    for (const d of [-1, 1]) {
        const scale =
            d === 1 ? [1.38, 0.746, 0.485, 0.363, 0.261, 0.17, 0.116] : [1.64, 0.811, 0.55, 0.37, 0.25, 0.16, 0.105]
        for (let i = 5; i >= 0; i--) {
            const s = scale[i],
                end = scale[i + 1]
            house(a, d, i, s * 0.988, end * 1.035)
            if ((i === 1 && d === 1) || (i === 2 && d === -1)) {
                const [x, y] = road.point(vx + d * 155, road.base, s)
                broadleaf(a, g, x, y, 125 * s, leaves(a), -d * 17)
            }
        }
        for (let i = 5; i >= 0; i--) boundary(a, d, scale[i], scale[i + 1], i)
        for (let j = 0; j < 12; j++) {
            const s = 0.38 + j * 0.108
            if ((d === 1 && j === 4) || (d === -1 && (j === 7 || j === 3))) continue
            const [x, y] = road.point(vx + d * r.int(123, 141), road.base, s)
            g.oval(x, y, 19 * s, 4 * s, p.dark)
            flowers(a, x, y, r.int(11, 16) * s, -d)
        }
    }
    wires(a)
    if (!p.cold) g.animate('cat', 213, 210, 1, p.sun)
    g.glow(vx, 133, 67, p.horizon, 0.31)
    if (!p.night) g.glow(vx - 32, 125, 102, p.sun, 0.17)
    else for (const x of [164, 354]) g.glow(x, 132, 42, p.gold, 0.15)
}

// A cat sits on the warm edge of the lane. Its tail has a fixed root;
// the tip lags behind a change in direction, and one ear follows the gaze.
export function laneCat(a: Artwork, g: Layer, x: number, base: number, t: number) {
    if (g.outside(x, 33)) return
    const { p } = a
    const white = mix(0xf6e4bf, p.stone, p.night ? 0.58 : 0.19)
    const orange = mix(0xb86535, p.dark, p.night ? 0.51 : 0.34)
    const cream = mix(white, orange, 0.18),
        black = mix(p.ink, 0x242034, 0.27)
    const shade = mix(white, p.ink, 0.34),
        fur = mix(0x524142, p.dark, 0.38)
    const sit = sin(t * 2.6) * 0.28,
        turn = (sin(t * 0.86) + 1) * 0.69
    const twitch = sin(3 * t) > 0.86 ? 1 : 0
    const draw = (v: number, w: number) => [x + v, base + w] as Point
    const oval = (u: number, v: number, w: number, h: number, c: number) => g.oval(...draw(u, v), w, h, c)
    const stroke = (u: number, v: number, w: number, h: number, c: number, thick = 0.69) =>
        g.line(...draw(u, v), ...draw(w, h), c, thick)
    const patch = (c: number, ...points: Point[]) =>
        g.poly(
            points.map(([u, v]) => draw(u, v)),
            c
        )
    oval(-2, 1, 16, 2.8, mix(p.ink, p.shade, 0.3))
    oval(0, 0.25, 10, 1.7, black)
    let prev = draw(-6, -4)
    for (let j = 1; j < 17; j++) {
        const u = j / 16
        const pos = draw(
            -6 - 17 * u + 1.14 * sin(3 * u) * u,
            -3 + sin(PI * u) - 4.1 * u * u + sin(t * 2 + u * 3) * u * u * 3.8
        )
        g.line(...prev, ...pos, j >= 14 ? cream : j < 5 || j % 5 < 3 ? black : fur, 2.4 - u * 0.45)
        prev = pos
    }
    oval(-2, -6, 8.7, 6.4, black)
    patch(black, [-9, -6], [-7, -11], [0, -15], [2, -18], [8, -17], [6, -6], [7, 0], [-5, 0])
    oval(-2, -6.9, 7.9, 5.5, white)
    patch(cream, [-3, -9], [-4, -12], [1, -15], [2, -17], [8, -17], [5, -5], [6, -1], [3, 0], [1, -4])
    oval(-5, -8.7, 4.2, 3.5, orange)
    oval(-6, -5, 4.1, 3, black)
    oval(-3.2, -4.3, 3.3, 2.4, fur)
    oval(-2, -1.4, 3.8, 1.1, white)
    patch(orange, [0, -14], [3, -16], [4, -10], [1, -9], [-1, -12])
    stroke(2, -6, 3, -1, shade, 1.2)
    stroke(4.6, -7, 6, -1, shade)
    oval(6, -0.45, 1.6, 0.8, white)
    oval(3.5, -0.4, 1.9, 0.8, cream)
    const u = 3.6 + turn * 0.61,
        y = -17 + sit
    patch(black, [u - 4.5, y], [u - 5 + twitch * 0.41, y - 5.4], [u - 0.6, y - 2.8], [u + 3.3, y - 5.6], [u + 3.6, y])
    oval(u, y, 4.6, 4.1, black)
    oval(u + 0.15, y + 0.21, 3.98, 3.46, white)
    oval(u - 2, y - 0.9, 2, 2, orange)
    oval(u + 1.4, y - 1.85, 1.7, 1.5, black)
    const blink = (t + 1.7) % 5 < 0.194
    for (const j of [-1, 1]) {
        const ex = u + turn + 1.71 * j
        oval(ex, y + 0.17, 0.59, blink ? 0.21 : 0.81, black)
        if (!blink) oval(ex + 0.19, y - 0.16, 0.2, 0.23, p.gold)
        stroke(u + j * 2, y + 1, u + j * 5.3, y + 0.63, cream, 0.27)
        stroke(u + j * 2, y + 1, u + j * 5.2, y + 1.7, cream, 0.27)
    }
    oval(u + turn, y + 1.4, 0.6, 0.41, orange)
    stroke(1.1, -13.7, 7, -13.1, 0xa13b34, 1.06)
    oval(6.1, -12.1, 0.79, 0.81, p.gold)
}
