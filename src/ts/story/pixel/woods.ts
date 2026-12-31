import {
    type Artwork,
    type Layer,
    type Point,
    type Random,
    W,
    H,
    abs,
    clip,
    cos,
    max,
    mix,
    PI,
    round,
    sin
} from './paints'
import { blades, tuft } from './grove'

function forestPalette(a: Artwork) {
    const { p } = a
    const autumn = a.is('autumn')
    const teal = a.is('mushroom', 'dark-forest')
    const jungle = a.is('jungle', 'prehistoric')
    const green = a.is('bamboo') ? 0x5d9362 : teal ? 0x217975 : autumn ? 0xcb4726 : jungle ? 0x18805a : 0x487641
    const base = mix(p.ink, green, 0.35 + p.light * 0.58)
    const bright = mix(base, autumn ? 0xff9e26 : teal ? 0x68dcd2 : 0xc0dc5d, 0.19 + p.light * 0.52)
    return [p.ink, mix(p.ink, base, 0.47), base, bright, mix(bright, p.sun, 0.49)]
}

// Irregular clusters with broken edges. Keep the brightest tips on the
// side of the opening and leave a cooler band below each clump.
function canopy(g: Layer, r: Random, x: number, y: number, w: number, h: number, c: number[], side: number) {
    const n = round(w * 1.9)
    for (let i = 0; i < n; i++) {
        const t = r.unit() * PI * 2,
            d = Math.sqrt(r.unit())
        const u = cos(t) * d,
            v = sin(t) * d,
            xx = x + u * w,
            yy = y + v * h
        const light = clip(round(1.32 + u * side * 1.21 - v * 1.94 + r.unit() * 0.66), 0, 4)
        const size = (0.12 + r.unit() * 0.23) * w * (1 - 0.63 * d * d)
        const v1 = size * (0.36 + 0.45 * r.unit())
        g.poly(
            [
                [xx - size, yy],
                [xx - size * 0.52, yy - v1],
                [xx + size * 0.51, yy - v1 * 0.86],
                [xx + size, yy - v1 * 0.03],
                [xx + size * 0.61, yy + v1 * 0.72],
                [xx - size * 0.41, yy + v1 * 0.95]
            ],
            c[light]
        )
        for (let k = 0; k < 4; k++) {
            const dx = xx + (r.unit() - 0.54) * size * 2.7,
                dy = yy + (r.unit() - 0.81) * v1 * 2.8
            const l = 0.31 + r.unit() * size * 0.62
            const tone = c[clip(light + r.int(-1, 1), 0, 4)]
            g.line(dx, dy, dx + l, dy + l * (0.52 - r.unit()), tone, max(0.4, l * 0.46))
        }
    }
    g.animate('wind', x, y, w, c[3])
}

function branch(g: Layer, points: Point[], width: number, shadow: number, rim: number, side = 1) {
    for (let i = 1; i < points.length; i++) {
        const [x, y] = points[i - 1],
            [u, v] = points[i]
        const w = width * (1 - (i - 1) / points.length),
            h = w - width / points.length
        const nx = (v - y) / max(1, Math.hypot(u - x, v - y)),
            ny = (x - u) / max(1, Math.hypot(u - x, v - y))
        g.poly(
            [
                [x - nx * w, y - ny * w],
                [u - nx * h, v - ny * h],
                [u + nx * h, v + ny * h],
                [x + nx * w, y + ny * w]
            ],
            shadow
        )
        g.line(x - w * nx * side, y - w * ny * side, u - h * nx * side, v - h * ny * side, rim, max(0.43, w * 0.26))
        if (i < points.length - 1) g.oval(u, v, h * 0.95, h * 0.95, shadow)
    }
}

// Use the same tilted axis for the shadow, bark grooves and root flare.
function trunk(a: Artwork, g: Layer, x: number, y: number, w: number, lean: number, c: number[], depth: number) {
    const { p, rng: r } = a
    const red = a.is('redwoods'),
        autumn = a.is('autumn')
    const side = x < 258 ? 1 : -1
    const shade = mix(p.ink, p.fog, depth * 0.53)
    const bark = mix(shade, red ? 0xb64a2b : autumn ? 0x895036 : 0x725638, (0.24 + p.light * 0.58) * (1 - depth * 0.55))
    const rim = mix(bark, p.sun, 0.14 + 0.27 * p.light),
        base = mix(shade, bark, 0.66)
    const phase = r.unit() * PI * 2
    function edge(t: number, k: number): Point {
        const bulge = 1 - 0.38 * t + 0.59 * (1 - clip(t * 4.5)) ** 2
        return [
            x + lean * t + w * (k * bulge + sin(phase + t * 7) * 0.14 + sin(t * 14 + k * 3) * 0.052),
            y - (y + 8) * t
        ]
    }
    const bands = clip(round(w * 1.35), 7, 31)
    const splits = red ? 9 : 12
    g.poly(
        [
            [x - w * 1.97, y],
            [x - w * 0.92, y - w * 0.29],
            [x + w * 0.81, y - w * 0.37],
            [x + w * 2.31, y + w * 0.22],
            [x + w * 0.54, y + w * 0.31],
            [x - w * 1.24, y + w * 0.18],
            [x - w * 2.43, y + w * 0.3]
        ],
        mix(c[0], c[1], 0.37)
    )
    for (let j = 0; j < bands; j++) {
        const k = (2 * j) / bands - 1,
            l = k + 2 / bands
        const amount = clip(0.47 + k * side * 0.46 + r.unit() * 0.46 - 0.24)
        const hue = mix(shade, bark, amount)
        for (let i = 0; i < splits; i++) {
            const t = i / splits,
                z = (i + 1) / splits
            const color = mix(hue, i % 4 ? base : shade, r.unit() * 0.37)
            g.poly([edge(t, k), edge(z, k), edge(z, l), edge(t, l)], color)
            if (w > 4) {
                const start = t + r.unit() * 0.03,
                    finish = z - 0.032 * r.unit()
                const sun = (j === 0 && side < 0) || (j === bands - 1 && side > 0)
                g.line(
                    ...edge(start, k),
                    ...edge(finish, k),
                    sun ? rim : mix(hue, r.int(0, 4) ? shade : rim, 0.39),
                    0.41 + 0.67 * r.unit()
                )
                if (w > 10 && r.unit() > 0.4) {
                    const [u, v] = edge(t + 0.03, l)
                    g.line(u, v, u + side * w * 0.047, v - w * 0.17, mix(hue, rim, 0.28), 0.49)
                }
            }
        }
    }
    for (let n = 0; n < (red ? 3 : 5); n++) {
        const q = n % 2 ? -side : side
        const [u, v] = edge((red ? 0.54 : 0.57) + 0.073 * n + 0.126 * r.unit(), 0.61 * q)
        const dx = q * w * (red ? 0.45 + r.unit() * 0.68 : 1.83 + 1.72 * r.unit())
        const h = r.int(17, 39)
        const tx = u + dx,
            ty = v - h
        branch(
            g,
            [
                [u, v],
                [u + dx * 0.23, v - h * 0.42],
                [u + dx * 0.6, v - h * 0.65],
                [tx, ty]
            ],
            max(1.4, w * (red ? 0.122 : 0.22)),
            shade,
            bark,
            q
        )
        if (red) continue
        branch(
            g,
            [
                [u + dx * 0.46, v - h * 0.55],
                [u + dx * 0.4, v - h * 0.86],
                [u + dx * 0.53, v - h * 1.24]
            ],
            w * 0.087,
            shade,
            bark,
            q
        )
        if (v > 5) canopy(g, r, tx, ty, max(7, abs(dx) * 0.52), h * 0.47, c, side)
    }
    if (w <= 5) return
    if (w > 10) {
        const [u, v] = edge(0.24 + 0.18 * r.unit(), -0.38 * side)
        for (let i = 4; i > 0; i--) {
            const t = i * 0.25
            g.oval(u - t * side, v - t, w * 0.22 * t, w * 0.49 * t, i === 1 ? shade : i % 2 === 0 ? base : bark)
        }
        for (let n = 0; n < 10; n++) {
            const [xx, yy] = edge(0.11 + 0.21 * r.unit(), (r.unit() * 2 - 1) * 0.86)
            g.line(xx, yy, xx - 0.66 * side, yy + w * r.unit() * 0.52, mix(bark, shade, 0.66), 0.63)
        }
    }
    for (let j = 0; j < 9; j++) {
        const d = j % 2 ? -1 : 1,
            k = 0.14 + r.unit() * 0.72
        const [u, v] = edge(r.unit() * 0.11 + 0.04, d * k)
        const len = (0.53 + r.unit() * 1.28) * w * d,
            end = y + w * r.unit() * 0.74
        const bone: Point[] = [
            [u, v],
            [u + len * 0.16, y - w * 0.32],
            [u + len * 0.5, y],
            [u + len * 0.78, end - w * 0.09],
            [u + len, end]
        ]
        branch(g, bone, w * (0.13 + 0.14 * r.unit()), shade, mix(base, rim, 0.29), d)
        for (let k = 1; k < 4; k++) {
            const [xx, yy] = bone[k]
            if (r.unit() > 0.44) blades(g, r, xx, yy, w * 0.18, c, -d * 0.67)
        }
    }
}

// A leaf bunch has a thin spine and narrow blades which droop under their own weight.
function bambooLeaves(g: Layer, r: Random, u: number, v: number, dx: number, c: number[]) {
    const h = abs(dx)
    g.path(
        [
            [u, v],
            [u + dx * 0.58, v - h * 0.28],
            [u + dx, v - h * 0.18]
        ],
        c[1],
        max(0.48, h * 0.035)
    )
    for (let k = 0; k < 9; k++) {
        const t = k / 10 + 0.12,
            sign = k % 2 ? 1 : -1
        const x = u + dx * t,
            y = v - h * 0.23 * sin(t * 2.36)
        const length = dx * (0.2 + 0.46 * r.unit())
        const dy = (r.unit() * 0.54 + 0.14) * h * sign + h * 0.13
        const w = abs(length) * 0.18
        g.poly(
            [
                [x, y],
                [x + length * 0.56, y + dy * 0.27 - w],
                [x + length, y + dy],
                [x + length * 0.52, y + dy * 0.35 + w]
            ],
            c[r.int(1, 3)]
        )
        if (k % 3 === 0) g.line(x, y, x + length * 0.81, y + dy * 0.62, c[3], 0.49)
    }
}
function bambooStem(a: Artwork, x: number, y: number, w: number, lean: number, dist: number, c: number[]) {
    const { p, rng: r, back: g } = a
    const side = x < 255 ? 1 : -1
    const palette = c.map((col) => mix(col, p.fog, dist * 0.7 + r.unit() * 0.14))
    const center = (v: number) => x + lean * (1 - v / y)
    const edge = (v: number, k: number): Point => [center(v) + w * k * (0.57 + (0.43 * v) / y), v]
    const steps = 1 + round(y / (13 + w * 1.87))
    const widths = [-1, -0.61, -0.32, 0.21, 0.44, 0.75, 0.95, 1]
    for (let j = 0; j < steps; j++) {
        const v = y - ((y + 5) * j) / steps,
            h = y - ((y + 5) * (j + 1)) / steps
        const colors = [
            palette[0],
            palette[1],
            mix(palette[1], palette[2], 0.61),
            palette[2],
            mix(palette[2], palette[3], 0.47),
            palette[3],
            palette[1]
        ]
        for (let k = 0; k < colors.length; k++) {
            const l = widths[k] * side,
                z = widths[k + 1] * side
            g.poly([edge(v, l), edge(v, z), edge(h, z), edge(h, l)], mix(colors[k], palette[0], 0.13 * r.unit()))
        }
        const d = max(0.5, w * 0.24)
        g.line(...edge(h, -1.2), ...edge(h, 1.2), palette[0], d * 1.5)
        g.line(...edge(h + d, -1.19), ...edge(h + d, 1.17), palette[2], d * 0.62)
        g.line(...edge(h + d * 1.5, -0.38 * side), ...edge(h + d * 1.5, side), palette[3], d * 0.45)
        if (w > 2.8)
            for (let k = 0; k < 4; k++) {
                const z = r.unit() * 1.71 - 0.84
                g.line(
                    ...edge(h + 2 + r.unit(), z),
                    ...edge(h + 4 + r.unit() * (v - h - 5), z + 0.02),
                    r.unit() > 0.62 ? palette[2] : palette[1],
                    0.48
                )
            }
        if (r.unit() > 0.58 && h < 104) {
            const k = side * (j % 2 ? 1 : -1),
                dx = (1.68 + r.unit() * 2.4) * w * k
            const xx = center(h)
            g.path(
                [
                    [xx, h + 1],
                    [xx + dx * 0.42, h - w * 1.63],
                    [xx + dx, h - w * 2.21]
                ],
                palette[1],
                max(0.41, w * 0.24)
            )
            bambooLeaves(g, r, xx + dx, h - w * 2.21, k * (8 + r.unit() * w * 1.93), palette)
        }
    }
}
function bambooForest(a: Artwork, c: number[]) {
    const { horizon: y, back: g, front: f, rng: r, p } = a
    trail(a, g, c, true)
    underbrush(a, g, c)
    for (let i = 0; i < 89; i++) {
        const side = i % 2 ? 1 : -1,
            depth = i / 89
        const x = 254 + side * (16 + depth * 28 + r.unit() * 175)
        const w = 0.98 + 2.9 * depth + 0.82 * r.unit()
        bambooStem(a, x, y + round(depth * 39), w, r.int(-24, 21) - side * 8, 0.76 - 0.65 * depth, c)
    }
    for (let i = 0; i < 15; i++) {
        const sign = i % 2 ? 1 : -1
        const u = 254 + sign * (19 + r.unit() * 87),
            v = r.int(1, 58)
        bambooLeaves(g, r, u, v, -sign * r.int(11, 27), c)
    }
    bambooStem(a, 209, 184, 5.2, 9, 0.12, c)
    bambooStem(a, 312, 194, 6.7, -7, 0.12, c)
    sunlight(a, g, c)
    for (const [x, w, dx] of [
        [181, 7.3, 13],
        [332, 8.4, -13],
        [117, 9.8, 16],
        [365, 9.1, -8],
        [26, 11, -15],
        [475, 9.2, 14]
    ])
        bambooStem(a, x, 221, w, dx, 0.01, c)
    const earth = mix(p.shade, 0x8e5935, 0.14 + 0.71 * p.light),
        light = mix(earth, p.gold, 0.23 + 0.44 * p.light)
    const dark = mix(p.ink, earth, 0.43)
    for (const side of [-1, 1]) {
        // Diminishing spacing from the near fence to the vanishing point.
        const pt = (z: number, k: number): Point => [254 + (4 + side * 114) * z, y - 16 + z * (151 - k * 78)]
        const near = pt(2.5, 0),
            top = pt(2.5, 1)
        f.poly([pt(0.032, 0), pt(0.032, 1), top, near], dark)
        for (let x = 4; x < 262; x += 0.64 + r.unit() * 0.52) {
            const z = x / 114,
                [u, v] = pt(z, 0),
                h = pt(z, 1)[1]
            const color = mix(earth, r.unit() > 0.48 ? dark : light, r.unit() * 0.76)
            const tilt = r.int(-4, 5) * z
            const peak = h - 17 * z * r.unit()
            f.line(u, v, u + tilt, peak, color, max(0.51, 1.08 * z))
            f.line(u + tilt * 0.71, h + 5 * z, u + tilt, peak, r.unit() > 0.4 ? light : dark, 0.45)
            f.line(u + tilt, peak, u + tilt + 3 * z, peak + 2 * z, color, 0.49)
        }
        for (const k of [0, 0.28, 0.83]) {
            f.poly([pt(0.037, k), pt(2.5, k), pt(2.5, k + 0.052), pt(0.037, k + 0.052)], p.ink)
            f.line(...pt(0.037, k + 0.043), ...pt(2.5, k + 0.043), earth, 1.43)
            f.line(...pt(0.037, k + 0.052), ...pt(2.5, k + 0.052), light, 0.71)
        }
        for (let z = 2.17; z > 0.041; z = 1 / (1 / z + 0.57)) {
            const [u, v] = pt(z, 0),
                h = pt(z, 0.91)[1],
                w = max(1, z * 5.71)
            f.rect(u - w * 0.5, h, w, v - h, dark)
            f.rect(u - w * 0.18, h, w * 0.44, v - h, earth)
            f.line(u - w * 0.28, h, u - w * 0.28, v, light, 0.52)
            f.oval(u, h, w * 0.45, w * 0.13, light)
            if (z > 0.31)
                for (const k of [0.31, 0.852]) {
                    const [u, v] = pt(z, k)
                    f.line(u - w * 0.72, v - w * 0.76, u + w * 0.67, v + w * 0.71, p.ink, z)
                    f.line(u - w * 0.7, v + w * 0.76, u + w * 0.69, v - w * 0.73, p.ink, z)
                }
        }
    }
    for (let i = 0; i < 170; i++) {
        const x = r.int(4, W),
            z = r.unit(),
            v = y - 12 + z * (H - y + 12)
        const col = mix(earth, p.gold, r.unit() * 0.47)
        const len = z * (2 + r.unit() * 5),
            h = r.unit() * 3 * z
        f.poly(
            [
                [x, v],
                [x + len * 0.41, v - h],
                [x + len, v],
                [x + len * 0.49, v - h * 0.3]
            ],
            col
        )
    }
}

function fungi(a: Artwork) {
    const { front: g, back: b, p, rng: r } = a
    function cap(x: number, y: number, h: number, teal: boolean) {
        const glow = teal ? 0x29e3d5 : 0x9682ff,
            moon = teal ? 0xc6ffe3 : 0xffc4fa
        const skin = mix(p.ink, glow, 0.38),
            shade = mix(p.ink, glow, 0.19)
        const w = h * (0.41 + r.unit() * 0.31),
            tip = x + (0.5 - r.unit()) * 0.67 * w,
            v = y - h * 0.71
        const slope = (r.unit() - 0.5) * 0.56
        const lip = (t: number, k: number): Point => [
            tip + w * t,
            v + t * w * slope + k * w * 0.161 * Math.sqrt(max(0, 1 - t * t))
        ]
        const dome = (t: number, k: number): Point => [
            tip + w * (t - 0.079 * (1 - t * t)),
            v + t * w * slope - w * (1 - t * t) ** 0.69 * k
        ]
        g.oval(x, y, w * 0.73, h * 0.043, p.ink)
        g.poly(
            [
                [x - w * 0.28, y],
                [x - w * 0.14, y - h * 0.24],
                [tip - w * 0.16, v],
                [tip + w * 0.22, v],
                [x + w * 0.13, y - h * 0.16],
                [x + w * 0.22, y]
            ],
            skin
        )
        g.line(tip - w * 0.12, v, x - 0.11 * w, y, mix(glow, shade, 0.72), 0.12 * w)
        g.line(tip - w * 0.17, v, x - 0.17 * w, y, mix(glow, moon, 0.34), 0.052 * w)
        for (let n = 0; n < 24; n++) {
            const t = n / 12 - 1,
                z = t + 1 / 12
            g.poly(
                [dome(t, 0.69), dome(z, 0.69), lip(z, 0), lip(t, 0)],
                mix(skin, shade, 0.26 + t * 0.18 + r.unit() * 0.24)
            )
            g.poly([dome(t, 0.62), dome(z, 0.62), dome(z, 0.7), dome(t, 0.7)], mix(skin, glow, 0.29 - 0.27 * t))
            if (n % 2 === 1) g.line(...dome(t, 0.51), ...lip(t, -1), skin, max(0.31, w * 0.037))
            g.poly([lip(t, -1), lip(z, -1), lip(z, 1), lip(t, 1)], mix(skin, glow, 0.21 + 0.52 * r.unit()))
            g.line(tip, v - 0.04 * w, ...lip(z, 1), mix(glow, moon, 0.26 + r.unit() * 0.52), max(0.31, w * 0.024))
            g.line(...lip(t, 1), ...lip(z, 1), moon, 0.046 * w)
            if (h > 12 && n % 2 === 0) {
                const u = t * 0.74
                const [xx, yy] = dome(u, 0.15 + 0.37 * r.unit())
                g.oval(xx, yy, w * 0.044, w * 0.032, mix(glow, moon, 0.23))
            }
        }
        g.glow(tip, v, w * 1.36, glow, 0.52, 0.81)
        g.glow(tip, v, w * 1.04, moon, 0.44, 0.32)
        b.glow(tip, v, w * 3.72, glow, 0.32)
        g.animate('light', tip, v, round(w * 0.66), moon)
    }
    for (const [x, y, h] of [
        [80, 204, 32],
        [139, 190, 24],
        [212, 173, 18],
        [293, 163, 13],
        [320, 185, 24],
        [395, 171, 12],
        [474, 199, 42],
        [136, 239, 46],
        [201, 226, 41],
        [224, 236, 19],
        [290, 214, 23],
        [320, 250, 43],
        [396, 227, 32]
    ]) {
        const color = r.unit() > 0.37
        cap(x, y, h, color)
        for (let j = 0; j < 6; j++) {
            const offset = (0.39 + r.unit() * 0.52) * (j % 2 ? -1 : 1)
            cap(x + offset * h * 0.66, y + h * r.unit() * 0.19, h * (0.13 + r.unit() * 0.26), j % 4 ? color : !color)
        }
    }
    g.animate('motes', 261, 132, 414, p.mint, 103)
}

function vines(a: Artwork, c: number[], primeval: boolean) {
    const { rng: r, front: f, back: g, p } = a
    const bark = mix(p.dark, 0x694429, 0.55 * p.light)
    // Vines drape between limbs. Free ends fall vertically, with staggered leaf pairs.
    for (let j = 0; j < (primeval ? 19 : 31); j++) {
        const sign = j % 2 ? 1 : -1
        const u = 256 + sign * (14 + r.unit() * 216),
            v = r.int(-27, 5)
        const h = 35 + r.unit() * 131
        const len = (r.unit() - 0.5) * 165
        const hang = j % 3 > 0
        const w = (0.65 + 1.83 * r.unit()) * (primeval ? 1.28 : 0.83)
        const point = (t: number): Point => [
            u + (hang ? len * 0.15 * t + 3 * sin(t * 6 + j) : len * t),
            v + h * (hang ? t : 3.2 * t * (1 - t))
        ]
        for (let i = 0; i < 21; i++) {
            const t = i / 21,
                z = (i + 1) / 21
            const [x, y] = point(t)
            const [xx, yy] = point(z)
            f.line(x, y, xx, yy, c[0], w + 0.28)
            f.line(x, y, xx, yy, i % 4 ? c[1] : bark, w * 0.68)
            if (r.unit() > 0.53) {
                const s = w * (1.28 + 2.19 * r.unit()),
                    k = i % 2 ? 1 : -1
                f.poly(
                    [
                        [x, y],
                        [x + k * s * 0.76, y + 0.13 * s],
                        [x + k * s, y + s * 1.42],
                        [x + k * 0.31 * s, y + 0.93 * s]
                    ],
                    c[2]
                )
                f.line(x, y, x + k * 0.76 * s, y + s * 0.91, c[1], 0.53)
            }
        }
    }
    for (let j = 0; j < 27; j++) {
        const side = j % 2 ? 1 : -1
        const x = 256 + side * (r.unit() * 213 + 41)
        const v = 173 + r.unit() * 89,
            h = 18 + 29 * r.unit()
        fern(f, r, x, v, h, c, !primeval)
        if (!primeval && j % 4 === 0) {
            for (let i = 0; i < 6; i++) {
                const dx = (i % 2 ? -1 : 1) * (0.07 + 0.16 * r.unit()) * h
                const y = v - h + i * h * 0.052
                const orange = mix(p.dark, i % 3 ? 0xe54f29 : 0xffb431, 0.49 + 0.51 * p.light)
                f.line(x, v, x, y, c[2], 0.71)
                f.poly(
                    [
                        [x, y],
                        [x + dx * 0.72, y - 0.04 * h],
                        [x + dx, y - 0.16 * h],
                        [x + 0.21 * dx, y - 0.074 * h]
                    ],
                    orange
                )
            }
        }
    }
    if (primeval) {
        for (const [x, y, h] of [
            [195, 187, 86],
            [310, 181, 56],
            [165, 225, 112],
            [411, 228, 91]
        ]) {
            const u = x + (x > 256 ? -1 : 1) * h * 0.14,
                v = y - h
            g.poly(
                [
                    [x - h * 0.055, y],
                    [x + h * 0.052, y],
                    [u + h * 0.031, v],
                    [u - h * 0.028, v]
                ],
                c[1]
            )
            for (let i = 0; i < h * 0.26; i++) {
                const t = i / (h * 0.26)
                g.line(x + (u - x) * t - h * 0.031, y - h * t, x + (u - x) * t + h * 0.031, y - h * t + 1, bark, 0.79)
            }
            fern(g, r, u, v, h * 0.48, c)
            for (let k = 0; k < 4; k++) {
                const d = k % 2 ? 1 : -1
                const end = d * (0.23 + k * 0.067) * h
                for (let i = 0; i < 18; i++) {
                    const t = i / 18,
                        xx = u + t * end,
                        yy = v + h * (0.27 * t - 0.13 * sin(t * PI))
                    const w = sin(t * PI) * h * 0.089
                    g.line(xx, yy, xx + end / 18, yy + ((0.27 - 0.41 * cos(t * PI)) * h) / 18, c[2], 0.73)
                    g.line(xx, yy, xx + w * d * 0.51, yy + w, c[i % 3 ? 1 : 2], max(0.53, w * 0.18))
                    g.line(xx, yy, xx + w * d * 0.71, yy - w * 0.49, c[2], max(0.53, w * 0.18))
                }
            }
        }
    }
}

function trail(a: Artwork, g: Layer, c: number[], bamboo: boolean) {
    const { p, rng: r, horizon } = a
    const autumn = a.is('autumn')
    const untracked = a.is('jungle', 'prehistoric', 'mushroom')
    const earth = mix(p.shade, autumn ? 0xb74e29 : bamboo ? 0xb08a6d : 0x8c673e, 0.16 + 0.69 * p.light)
    const dust = mix(earth, p.sun, 0.11 + 0.37 * p.light),
        shade = mix(earth, p.ink, 0.51)
    const entry = horizon - 9
    const bank = (t: number, side: number) =>
        254 +
        (bamboo ? 4 * t : sin(t * 7.5) * 17 - 5 * t - 17 * (1 - clip(t * 5)) ** 2) +
        side * (3.4 + t * (0.44 + 0.56 * t) * (bamboo ? 82 : untracked ? 27 : 67))
    g.fade(0, entry, W, H - entry, mix(c[2], p.lit, 0.37), c[0])
    for (let i = 0; i < 1190; i++) {
        const xx = r.int(-8, W + 8),
            yy = r.int(entry, H + 7)
        const t = (yy - entry) / (H - entry),
            size = (0.26 + t) * r.int(1, 12)
        const col = mix(c[1], r.one([c[0], c[2], c[3]]), 0.17 + r.unit() * 0.55)
        g.poly(
            [
                [xx - size * 1.9, yy],
                [xx - size * 0.87, yy - size * 0.29],
                [xx + size * 0.6, yy - size * 0.41],
                [xx + size * 2.11, yy - size * 0.15],
                [xx + size * 1.29, yy + size * 0.19],
                [xx - size * 0.9, yy + size * 0.26]
            ],
            col
        )
        g.line(xx - size, yy, xx + size * 0.42, yy - 0.92, c[1], 0.57)
    }
    for (let v = entry; v < H; v++) {
        const t = (v - entry) / (H - entry),
            jitter = bamboo ? 0 : r.unit() * t * 6
        const l = bank(t, -1) - jitter,
            u = bank(t, 1) + jitter
        const col = mix(dust, shade, t * 0.87)
        g.span(l - 1, v, u - l + 2, shade)
        g.span(l, v, u - l, col)
        for (const side of [-1, 1]) {
            const k = bank(t, side)
            for (let i = 0; i < 3; i++) {
                const x = k + side * (r.unit() * 84 + t * 1.63)
                blades(g, r, x, v, (0.43 + r.unit() * 1.23) * (0.6 + t * 6.7), c, side * 0.72)
            }
        }
        for (let i = 0; i < t * 11 + 2; i++) {
            const x = l + (u - l) * r.unit(),
                w = 0.6 + r.unit() * 7 * t
            const tone = mix(col, r.one([p.ink, dust, c[2]]), r.unit() * 0.43)
            g.line(x, v, x + w, v + 0.32 * r.unit(), tone, 0.56 + t * 0.61)
            if (autumn && r.unit() < 0.59) {
                const leaf = r.one([0xed751e, 0xc7391b, 0xfac342, 0xa63428])
                const shade = mix(earth, leaf, 0.32 + p.light * 0.68)
                g.poly(
                    [
                        [x, v],
                        [x + w * 0.72, v - t * 1.76],
                        [x + w * 0.59, v + 0.09],
                        [x + w, v + t * 0.64],
                        [x + w * 0.36, v + t * 1.37]
                    ],
                    shade
                )
            }
        }
    }
    if (untracked) {
        for (let i = 0; i < 260; i++) {
            const t = r.unit(),
                v = entry + t * (H - entry),
                x = bank(t, r.unit() * 2 - 1)
            const w = 1.3 + 5.5 * t
            const dark = mix(c[0], c[1], 0.52)
            g.oval(x, v, w * 1.6, w * 0.49, dark)
            g.line(x - w * 0.82, v - w * 0.26, x + w * 0.83, v - w * 0.32, c[1], 0.34 + t)
            if (i % 3 === 0) blades(g, r, x, v, w, c, 1)
        }
        return
    }
    for (let j = 0; j < 79; j++) {
        const t = r.unit(),
            x = bank(t, r.unit() * 2 - 1),
            v = entry + t * (H - entry)
        const w = t * 9 * r.unit() + 0.74
        const sun = mix(dust, p.hot, 0.32)
        if (!bamboo && r.unit() < 0.46) {
            g.oval(x, v + 0.4, w * 0.51, w * 0.2, shade)
            g.poly(
                [
                    [x - w * 0.57, v],
                    [x - w * 0.31, v - w * 0.3],
                    [x + w * 0.34, v - w * 0.34],
                    [x + w * 0.61, v]
                ],
                mix(earth, p.lit, 0.19)
            )
            g.line(x - w * 0.31, v - w * 0.3, x + w * 0.34, v - w * 0.34, sun, 0.48)
        } else {
            const shade = mix(earth, sun, 0.12 + 0.3 * r.unit())
            for (let z = 0; z < 6; z++) {
                const u = x + w * (r.unit() - 0.5) * 2.1,
                    y = v + (r.unit() - 0.5) * w * 0.69
                g.line(u, y, u + w * (0.16 + 0.89 * r.unit()), y - 0.63, shade, 0.48 + w * r.unit() * 0.18)
            }
        }
    }
}

function underbrush(a: Artwork, g: Layer, c: number[]) {
    const { horizon: y, rng: r, p } = a
    const sunny = mix(p.horizon, c[3], 0.43)
    for (let k = 0; k < 3; k++) {
        const tone = c.map((s) => mix(s, sunny, 0.73 - 0.19 * k))
        for (let x = -5; x < W + 17; x += r.int(7, 14)) {
            const h = y - 12 + k * 6
            if (x > 224 + k * 4 && x < 247 + k * 11 && k) continue
            const w = r.int(9, 24)
            tuft(g, r, x, h + r.int(-4, 5), w * 0.61, tone)
            if (k > 0 && r.unit() > 0.46) fern(g, r, x, h + 6, w * 0.42, tone)
        }
    }
}

function sunlight(a: Artwork, g: Layer, c: number[]) {
    const { p, rng: r } = a
    const opening = a.is('dark-forest', 'mushroom') ? 0x7ee1d8 : p.sun
    const fx = (p.obscure ? 0.49 : 1) * (0.36 + 0.64 * p.light)
    const tilt = a.sunX > 254 ? -0.39 : 0.44
    const x = 258 - tilt * 104
    g.glow(253, 108, 121, opening, 0.35 * fx)
    g.glow(242, 143, 94, c[3], 0.36 * fx, 0.48)
    for (let i = 0; i < 15; i++) {
        const u = x + r.int(-104, 105)
        const w = r.int(1, 18),
            alpha = (0.045 + 0.135 * r.unit()) * fx
        const h = r.int(130, 222)
        if (g.outside(u + tilt * h * 0.5, abs(tilt * h) * 0.5 + w * 2)) continue
        for (let j = 0; j < h; j++) {
            const left = round(u + tilt * j),
                width = round(w * (0.71 + j * 0.007))
            const opacity = alpha * clip((h - j) / 41)
            g.fine?.shade(left, j, opening, opacity, width, 1)
            for (let k = max(0, left) + j * W; k < Math.min(W, left + width) + j * W; k++) {
                if (g.pixels[k]) g.pixels[k] = mix(g.pixels[k], opening, opacity)
            }
        }
    }
    g.animate('motes', 260, 45, 267, opening, 133)
}
function backdrop(a: Artwork, g: Layer, c: number[]) {
    const { p, rng: r, horizon: y } = a
    const open = a.is('bamboo'),
        far = mix(c[2], p.fog, 0.56)
    const sky = mix(p.horizon, c[3], 0.43)
    g.fade(0, 0, W, y + 5, far, sky)
    for (let j = 0; j < 3; j++) {
        const dist = 0.73 - j * 0.2
        for (let x = -4; x < W + 21; x += r.int(6, 17) + 3 * j) {
            const h = y - r.int(3, 21) + j * 6
            const w = (0.53 + r.unit() * 0.83) * (1.21 + j * 1.24)
            const tone = mix(c[1], sky, dist + 0.16 * r.unit())
            const u = x + (257 - x) * 0.082 + r.int(-9, 10)
            g.poly(
                [
                    [x - w, h],
                    [u - w * 0.56, -2],
                    [u + w * 0.52, -2],
                    [x + w, h]
                ],
                tone
            )
            const n = r.int(25, 85),
                b = x + ((u - x) * (h - n)) / h
            if (!open) {
                g.path(
                    [
                        [b, n],
                        [b - 14, n - 11],
                        [b - 18, n - 24]
                    ],
                    tone,
                    w * 0.46
                )
                g.line(b, n - 9, b + 20, n - 28, tone, w * 0.38)
            }
            if (x % 2 === 0 || r.unit() > 0.7) {
                const colors = c.map((s) => mix(s, sky, dist))
                tuft(g, r, b, n - 18, r.int(11, 28), colors)
                tuft(g, r, x, h, r.int(7, 19), colors)
            }
        }
    }
    g.glow(253, 110, 161, sky, 0.67)
    g.glow(260, 117, 71, p.night ? c[3] : p.sun, 0.33)
}
export function woods(a: Artwork) {
    const { back: g, front: f, p, rng: r, horizon: y } = a,
        c = forestPalette(a)
    const tall = a.is('redwoods'),
        autumn = a.is('autumn'),
        jungle = a.is('jungle', 'prehistoric')
    backdrop(a, g, c)
    if (a.is('bamboo')) return bambooForest(a, c)
    trail(a, g, c, false)
    underbrush(a, g, c)
    for (let i = 0; i < 34; i++) {
        const side = i % 2 ? 1 : -1,
            d = i / 34
        const x = 258 + (30 + 185 * r.unit() + d * 34) * side
        const depth = 0.68 - 0.57 * d
        const foliage = c.map((s) => mix(s, p.fog, depth * 0.81))
        trunk(
            a,
            g,
            x,
            y + 1 + round(32 * d),
            (2.5 + 3 * d + 3 * r.unit()) * (tall ? 1.39 : 1),
            r.int(-12, 12) - side * 6,
            foliage,
            depth
        )
    }
    const placement = tall
        ? [
              [191, y + 47, 21, 6],
              [314, y + 33, 17, -4],
              [367, 199, 33, -11],
              [116, 209, 35, 14]
          ]
        : [
              [204, y + 24, 10, 11],
              [302, y + 31, 9, -21],
              [153, 184, 15, 31],
              [348, 193, 13, -8]
          ]
    for (const [x, v, w, lean] of placement) trunk(a, g, x, v, w, lean, c, 0.1)
    sunlight(a, g, c)
    for (let x = -20; x < W + 55; x += r.int(24, 46)) {
        const width = r.int(21, 48)
        canopy(f, r, x, r.int(-6, 16), width, width * 0.81, c, x < 257 ? 1 : -1)
    }
    for (const [x, v, w, dx] of [
        [17, 226, 36, 23],
        [452, 218, 22, 14],
        [86, 214, 18, 15],
        [395, 226, 29, -41],
        [498, 253, 29, -19]
    ])
        trunk(a, f, x, v, w * (tall ? 1.37 : 1), dx, c, 0)
    for (let i = 0; i < 99; i++) {
        const t = i / 98,
            side = i % 2 ? 1 : -1,
            xx = 253 + side * (37 + t * 37 + r.unit() * 189),
            v = y + 19 + t * 112
        const w = 3 + r.unit() * 8 + t * 13
        if (i % 4 === 0) tuft(f, r, xx, v, w * 0.82, c)
        else fern(f, r, xx, v, w, c, jungle && i % 3 === 0)
    }
    for (const [x, v, w] of [
        [193, 218, 19],
        [316, 212, 23],
        [181, 251, 24],
        [342, 252, 31],
        [88, 255, 37],
        [451, 248, 31]
    ]) {
        fern(f, r, x, v, w * (jungle ? 1.6 : 1), c, jungle)
    }
    if (a.is('mushroom')) fungi(a)
    if (jungle) vines(a, c, a.is('prehistoric'))
    if (autumn) f.animate('leaf', 258, 4, 28, c[2], 540)
}

function fern(g: Layer, r: Random, x: number, y: number, h: number, c: number[], broad = false) {
    const count = broad ? 7 : 6
    for (let i = 0; i < count; i++) {
        const q = i % 2 ? 1 : -1,
            z = i / count
        const len = h * (0.27 + 0.71 * z + r.unit() * 0.24) * q
        const tall = h * (0.99 - z * 0.89 + r.unit() * 0.17)
        const arc = h * (0.12 + r.unit() * 0.16)
        const axis = (t: number): Point => [x + len * t, y - tall * t - 4 * t * (1 - t) * arc]
        const tone = c[i % 3 === 0 ? 1 : 2],
            tip = c[i % 2 ? 3 : 2]
        const n = broad ? 14 : 10
        for (let j = 0; j < n; j++) {
            const t = j / n,
                t1 = (j + 1) / n
            const [u, v] = axis(t),
                [xx, yy] = axis(t1)
            const w = h * sin(PI * t) ** 0.7 * (broad ? 0.16 : 0.11),
                w2 = h * sin(PI * t1) ** 0.7 * 0.16
            for (const d of [-1, 1]) {
                const dx = d * q * 0.79,
                    dy = d * (abs(len) / h) * 0.86
                if (broad) {
                    const hole = j > 3 && j < 11 && r.unit() > 0.73
                    g.poly(
                        [
                            [u, v],
                            [u + dx * w, v + dy * w],
                            [xx + dx * w2 * (hole ? 0.35 : 1), yy + dy * w2 * (hole ? 0.35 : 1)],
                            [xx, yy]
                        ],
                        d > 0 ? tone : c[1]
                    )
                    if (j % 3 === 0) g.line(u, v, u + dx * w, v + dy * w - h * 0.05, d < 0 ? tone : tip, 0.59)
                } else if (j > 1) {
                    g.poly(
                        [
                            [u, v],
                            [xx + dx * w, yy + dy * w - h * 0.069],
                            [xx, yy]
                        ],
                        d < 0 ? c[1] : tip
                    )
                }
            }
            g.line(u, v, xx, yy, j < 2 ? c[1] : i % 3 ? tip : c[3], max(0.39, h * 0.017))
        }
    }
}
