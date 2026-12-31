import {
    type Artwork,
    type Layer,
    type Point,
    type Random,
    W,
    H,
    PI,
    abs,
    clip,
    cos,
    max,
    mix,
    round,
    sin
} from './paints'
import { hills, ridge } from './horizon'
import { blades, leaves, pine } from './grove'

function chip(g: Layer, r: Random, x: number, y: number, w: number, h: number, c: number, cap: number, shadow: number) {
    const left = x - w * (0.21 + 0.46 * r.unit()),
        right = x + w * (0.08 + 0.56 * r.unit())
    const cut = y - h * (0.57 + 0.41 * r.unit())
    g.poly(
        [
            [x - w, y],
            [x - 0.73 * w, cut],
            [left, y - h],
            [right, y - h * 0.94],
            [x + w * 0.85, cut],
            [x + w, y]
        ],
        shadow
    )
    g.poly(
        [
            [x - w, y],
            [x - 0.73 * w, cut],
            [left, y - h],
            [x + w * 0.41, cut],
            [x + 0.13 * w, y - 0.14 * h]
        ],
        c
    )
    g.poly(
        [
            [x - 0.73 * w, cut],
            [left, y - h],
            [right, y - h * 0.94],
            [x + w * 0.59, cut],
            [x + 0.13 * w, y - h * 0.47]
        ],
        cap
    )
    if (w > 3) {
        g.line(left, y - h, left + w * 0.172, cut, shadow, 0.54)
        g.poly(
            [
                [x - w * 0.59, y],
                [x - w * 0.51, cut],
                [x - w * 0.19, y - h * 0.42],
                [x - w * 0.12, y]
            ],
            mix(shadow, c, 0.44)
        )
        g.line(x + 0.61 * w, cut, x + 0.74 * w, y - 0.17 * h, mix(shadow, cap, 0.21), 0.62)
    }
}
function dune(
    g: Layer,
    r: Random,
    x: number,
    y: number,
    w: number,
    h: number,
    d: number,
    sun: number,
    shade: number,
    rim: number
) {
    // The ridge curls downwind. The slip face recedes much more steeply
    // than the windward slope, then spills into the next dune at its foot.
    const point = (t: number, k: number): Point => [x + d * w * k, y + h * t]
    const crest = (t: number) => 0.094 * sin(t * 6.6) - t * 0.13 + t * t * 0.46
    const slices = round(h * 1.4)
    for (let j = 0; j < slices; j++) {
        const t = j / slices,
            n = (j + 1) / slices
        const side = (v: number) => v ** 0.71 * (0.77 + v * 0.41) + sin(v * 6.13) * 0.029
        const u = crest(t),
            v = crest(n)
        const back = (t: number) => -(t ** 0.78) * (1.37 - 0.28 * t) + sin(t * 6.28) * 0.076
        const sunny = mix(sun, shade, 0.039 + 0.173 * t)
        const dark = mix(shade, sun, 0.07 + 0.126 * t)
        g.poly([point(t, back(t)), point(t, u), point(n, v), point(n, back(n))], sunny)
        g.poly([point(t, u), point(t, side(t)), point(n, side(n)), point(n, v)], dark)
        if (h > 42) {
            for (let k = 0; k < 7; k++) {
                const q = k / 8,
                    amount = 0.023 + 0.14 * q * q
                g.line(
                    ...point(t, u + (side(t) - u) * q),
                    ...point(n, v + (side(n) - v) * q),
                    mix(shade, sun, amount),
                    0.68
                )
                if (k % 2 === 0) {
                    const dx = u + (side(t) - u) * q
                    g.line(...point(t, dx), ...point(t + 0.009, dx + 0.013), mix(shade, sun, 0.17), 0.39)
                }
            }
        }
        g.poly(
            [point(t, u), point(t, u * 0.71 + side(t) * 0.29), point(n, v * 0.71 + side(n) * 0.29), point(n, v)],
            mix(shade, sun, 0.018)
        )
        g.line(...point(t, back(t)), ...point(n, back(n)), rim, 0.76)
        g.line(...point(t, u), ...point(n, v), mix(rim, sun, t * 0.81), 0.67)
        if (h > 39) {
            for (let i = 0; i < 4; i++) {
                const dx = back(t) + (u - back(t)) * r.unit()
                g.line(...point(t, dx), ...point(n, dx - r.unit() * 0.039), mix(sunny, r.one([rim, shade]), 0.09), 0.47)
            }
        }
    }
}
export function desert(a: Artwork) {
    const { back: g, front: f, rng: r, p } = a
    const light = mix(p.stone, 0xffb255, 0.13 + 0.82 * p.light)
    const earth = mix(p.shade, 0xc6572f, 0.13 + 0.76 * p.light)
    const rust = mix(p.ink, 0x863934, 0.07 + 0.67 * p.light)
    const rim = mix(light, p.sun, 0.18 + 0.49 * p.light)
    const cold = mix(rust, p.ink, 0.38)
    g.fade(0, 120, W, H - 120, mix(light, p.horizon, 0.58), earth)
    for (let x = -38; x < W + 96; x += r.int(41, 81)) {
        const y = r.int(97, 114)
        dune(g, r, x, y, r.int(52, 96), 152 - y, 1, mix(light, p.horizon, 0.35), mix(earth, p.fog, 0.38), rim)
    }
    for (const [x, y, w, s] of [
        [398, 88, 195, 1],
        [55, 81, 183, -1],
        [276, 69, 186, -1],
        [167, 109, 169, 1],
        [477, 78, 163, -1],
        [356, 124, 176, -1]
    ]) {
        dune(
            g,
            r,
            x,
            y,
            w,
            196 - y,
            s,
            x === 276 ? light : mix(light, earth, r.unit() * 0.4),
            x === 276 ? cold : rust,
            rim
        )
    }
    for (const [x, y, w, s] of [
        [6, 123, 278, 1],
        [491, 133, 256, 1],
        [230, 147, 189, 1]
    ])
        dune(g, r, x, y, w, 258 - y, s, light, rust, rim)
    const floor = (x: number) => 182 + sin(x * 0.025) * 10 + sin(x * 0.014) * 8 + sin(x * 0.047) * 2.7
    for (let x = 0; x < W; x++) {
        const y = floor(x)
        f.fade(x, y, 1, H + 1 - y, mix(light, rim, 0.15), mix(earth, cold, 0.33), 24)
    }
    for (let n = 0; n < 19; n++) {
        const t = n / 19
        const row = (x: number) => floor(x) + t ** 1.64 * 109 + (0.16 + 2 * t) * sin(x * 0.079 + t * 15)
        for (let x = 0; x < W; x += 3) {
            const alpha = clip(0.38 + sin(x * 0.087 + t * 25) * 0.13 + sin(x * 0.021 - t * 12) * 0.21)
            const y = row(x),
                v = row(x + 3)
            const dark = mix(light, rust, alpha * 0.42 + t * 0.61)
            f.line(x, y, x + 3, v, dark, 0.31 + t * 1.1)
            if ((x + n) % 5)
                f.line(
                    x,
                    y - 0.41 - t * 1.11,
                    x + 3,
                    v - 0.41 - t * 1.11,
                    mix(dark, rim, 0.31 + 0.61 * alpha),
                    0.37 + t * 0.71
                )
        }
    }
    for (let i = 0; i < 1188; i++) {
        const x = r.int(0, W),
            y = floor(x) + r.unit() * 91
        f.line(x, y, x + 0.22 + r.unit() * 1.6, y, r.unit() > 0.5 ? earth : light, 0.37)
    }
    for (let i = 20; i >= 0; i--) {
        const t = 1 / (1 + i * 0.17)
        const x = 238 + 51 * t + 12 * sin(6 * t) + (i % 2 ? -5 : 5) * t
        const y = 174 + 79 * t
        const w = 0.17 + t * 2.18
        const dx = (0.61 * (51 + 72 * cos(t * 6))) / 79 + (i % 2 ? -0.24 : 0.21)
        const mark = (u: number, v: number): Point => [x + w * (u + dx * v), y + w * v]
        const dark = mix(rust, earth, 0.31)
        f.poly(
            [
                mark(-0.65, -1.84),
                mark(0.37, -1.9),
                mark(0.77, -1.13),
                mark(0.43, -0.32),
                mark(-0.41, -0.31),
                mark(-0.83, -1.09)
            ],
            dark
        )
        f.poly([mark(-0.51, 0.09), mark(0.52, 0.11), mark(0.61, 0.95), mark(0.31, 1.31), mark(-0.56, 1.17)], dark)
        f.line(...mark(-0.52, 1.38), ...mark(0.56, 1.36), rim, 0.23 + w * 0.21)
        f.line(...mark(-0.72, -0.89), ...mark(0.61, -0.73), earth, 0.19 + w * 0.13)
        f.line(...mark(-0.61, -1.31), ...mark(0.48, -1.26), earth, 0.16 + w * 0.14)
        f.line(...mark(0.71, -1.43), ...mark(0.67, -0.37), light, 0.27 + w * 0.11)
    }
    for (let i = 0; i < 115; i++) {
        const x = i % 2 ? r.int(0, 155) : r.int(341, W),
            y = r.int(round(floor(x) + 4), H)
        chip(f, r, x, y, r.int(1, 4), r.int(1, 4), earth, light, rust)
    }
    g.animate('sandrift', 276, 69, 52, rim, 109)
}

// A mesa is split into cliff faces with sharp vertical joints. Bedding
// planes run across all of the faces, with smaller debris on the talus.
function mesa(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, haze: number, wide = false) {
    const { p, rng: r } = a
    const sun = mix(mix(p.stone, 0xec8743, p.light * 0.78 + 0.2), p.fog, haze)
    const rust = mix(mix(p.dark, 0xb34228, 0.1 + 0.83 * p.light), p.fog, haze)
    const dark = mix(mix(p.ink, 0x511f27, 0.61 * p.light), p.fog, haze)
    const top = mix(sun, p.sun, 0.17 + 0.28 * p.light)
    const side = a.sunX > x ? 1 : -1
    const count = clip(round(w * 0.51), 9, 31)
    const stripes = Array.from({ length: 5 }, (_, i) => i * 0.124 + r.unit() * 0.08 + 0.05)
    const shoulder = 0.47 + 0.2 * r.unit()
    const edge = (t: number, z: number): Point => {
        const off = t - 0.5
        const u = clip((z - shoulder) / (1 - shoulder))
        const spread = wide ? 1.19 : 0.64
        const k = spread + z * 0.18 + 0.16 * z * z + 2.12 * u ** 1.56
        const irregular = sin(t * 26.12) * 0.18 + sin(t * 19) * 0.28 + sin(t * 53) * 0.12
        const depth = 1 - abs(off * 2)
        const height = w * 0.021 * (irregular + depth)
        const chips =
            (t < 0.069 || t > 0.92 ? 0.044 : 0) + 0.009 * sin(t * 19) + 0.007 * sin(t * 47) + 0.008 * sin(t * 12)
        return [
            x + w * off * k + (irregular + sin(z * 35) * 0.48) * 0.023 * w,
            y - h * (1 - z) * (1 - chips) + height * 0.45 + 0.51 * w * depth * z ** 5 * 0.11
        ]
    }
    for (let i = 0; i < count; i++) {
        const t = i / count,
            n = (i + 1) / count
        const q = sin(t * 78.2) * 0.113 + r.unit() * 0.31
        const shadow = side * (t - 0.5) + q
        const face =
            shadow > 0.28
                ? mix(rust, sun, 0.19 + 0.49 * r.unit())
                : mix(dark, rust, clip(0.43 + shadow + 0.34 * r.unit()))
        const light = mix(face, top, 0.21 + 0.31 * r.unit())
        for (let j = 0; j < 19; j++) {
            const z = j / 19,
                u = (j + 1) / 19
            const stone = mix(face, j % 3 ? dark : sun, r.unit() * 0.16)
            const base = z < shoulder ? stone : mix(stone, rust, 0.24 + 0.39 * z)
            g.poly([edge(t, z), edge(n, z), edge(n, u), edge(t, u)], base)
            if (w > 28 && j % 2 === 0) g.line(...edge(t, z), ...edge(t, u), mix(base, j % 4 ? light : dark, 0.52), 0.57)
            if (r.unit() > 0.57) {
                const xx = t + (n - t) * r.unit()
                g.line(...edge(xx, z + 0.013), ...edge(xx, u), mix(base, r.one([dark, sun]), 0.32), 0.39)
            }
        }
        g.line(...edge(t, 0), ...edge(n, 0), light, max(0.39, w * 0.021))
        if (shadow > 0.12) g.line(...edge(t, 0.005), ...edge(t, 0.07 + 0.46 * r.unit()), light, 0.51)
        for (const z of stripes) {
            if (r.unit() > 0.21)
                g.line(...edge(t, z), ...edge(n, z), mix(face, light, r.unit() * 0.82), 0.48 + h * 0.005)
            g.line(...edge(t, z + 0.017), ...edge(n, z + 0.017), mix(face, dark, 0.33), 0.67)
        }
    }
    for (let j = 0; j < w * 1.29; j++) {
        const t = r.unit(),
            z = 0.74 + 0.26 * r.unit()
        const [u, v] = edge(t, z)
        const size = 0.36 + w * 0.041 * r.unit()
        g.line(u, v, u + size, v - 0.26 * size, t > 0.47 ? sun : rust, max(0.36, size * 0.46))
    }
}
function redBridge(a: Artwork) {
    const { front: f, p, rng: r } = a
    const rope = mix(p.ink, 0x54372d, p.light * 0.65),
        edge = mix(rope, p.gold, 0.3 + 0.41 * p.light)
    const shadow = mix(p.ink, p.stone, 0.21),
        side = mix(p.dark, 0x8a4432, 0.21 + 0.63 * p.light)
    const surface = mix(side, p.lit, 0.46)
    // Two catenaries carry planks which recede across the gorge.
    const point = (t: number, d: number, h = 0): Point => [
        104 + 280 * t + d * (3 - 2 * t),
        157 - 13 * t + sin(PI * t) * 28 - d * (4.3 - 2.9 * t) - h * (1 - 0.42 * t)
    ]
    for (const d of [1, -1]) {
        for (let j = 0; j < 54; j++) {
            const t = j / 54,
                q = t + 1 / 54
            if (d > 0) {
                const k = q - 0.0019
                const tone = mix(side, edge, r.unit() * 0.64)
                f.poly([point(t, 1), point(k, 1), point(k, -1), point(t, -1)], tone)
                f.line(...point(t, -1), ...point(t, 1), shadow, 0.47)
                f.line(...point(t, -1, -1), ...point(q, -1, -1), shadow, 1.31)
            }
            f.line(...point(t, d), ...point(q, d), rope, 0.84)
            for (const h of [12, 23]) {
                f.line(...point(t, d, h), ...point(q, d, h), p.ink, h === 23 ? 1.42 : 0.53)
                if (h === 23) f.line(...point(t, d, h + 0.21), ...point(q, d, h + 0.21), edge, 0.46)
            }
            f.line(...point(t, d), ...point(t, d, 24), j % 4 ? rope : shadow, j % 4 ? 0.45 : 1.11)
            if (j % 3 === 0) f.line(...point(t, d), ...point(t, d, 23), surface, 0.46)
            if (j % 6 === 0) f.line(...point(t, d, 21), ...point(q + 0.031, d), rope, 0.49)
        }
    }
    for (const end of [0, 1]) {
        const x = end ? 384 : 104,
            h = end ? 151 : 169,
            sign = end ? 1 : -1
        for (let j = 0; j < 3; j++) {
            const dx = sign * (j * 6 - 14),
                v = h - (j === 0 ? 41 : 32)
            f.rect(x + dx, v, 4, h - v, shadow)
            f.rect(x + dx + 1, v, 1, h - v, surface)
            f.line(x + dx, v, x + 39 * sign, h, rope, 1.26)
            f.line(x + dx, v + 5, x + dx + 4, v + 5, edge, 1.22)
        }
    }
}
export function canyon(a: Artwork) {
    const { back: g, front: f, p, rng: r } = a,
        bridge = a.is('ravine')
    const sun = mix(p.stone, 0xf18f49, 0.16 + 0.82 * p.light)
    const red = mix(p.shade, 0xac482a, 0.11 + 0.73 * p.light)
    const dark = mix(p.ink, 0x4d2528, 0.7 * p.light)
    const rim = mix(sun, p.gold, 0.42)
    const plants = leaves(a, 0x9d8633)
    g.fade(0, 121, W, H - 121, mix(sun, p.fog, 0.52), red)
    ridge(g, r, 129, 29, mix(red, p.fog, 0.56), p.lit, 7)
    for (let x = -25; x < W + 36; x += r.int(31, 86)) {
        const y = r.int(119, 133),
            h = r.int(29, 63)
        mesa(a, g, x, y, r.int(26, 59), h, 0.59, true)
    }
    const cliffs = bridge
        ? [
              [49, 146, 106, 73],
              [133, 143, 62, 63],
              [219, 133, 31, 53],
              [269, 142, 23, 41],
              [339, 132, 34, 57],
              [384, 144, 64, 95]
          ]
        : [
              [51, 139, 131, 91],
              [141, 148, 78, 84],
              [335, 145, 44, 57],
              [399, 154, 96, 88],
              [458, 151, 71, 54]
          ]
    for (const [x, y, w, h] of cliffs) mesa(a, g, x, y, w, h, 0.35)
    if (!bridge) {
        mesa(a, g, 215, 148, 37, 59, 0.21)
        mesa(a, g, 292, 158, 19, 89, 0.09)
        mesa(a, g, 261, 160, 56, 118, 0.05)
    } else {
        mesa(a, g, 102, 193, 93, 110, 0.13, true)
        mesa(a, g, 414, 196, 114, 153, 0.14, true)
    }
    if (bridge) {
        // Follow each bend in the river with successively closer rock faces.
        for (const [x, v, w, h] of [
            [181, 159, 53, 48],
            [319, 165, 44, 47],
            [153, 181, 65, 83],
            [353, 191, 61, 79],
            [189, 203, 55, 59],
            [322, 217, 53, 66],
            [168, 243, 60, 93],
            [356, 258, 61, 74],
            [201, 274, 60, 69]
        ]) {
            mesa(a, g, x, v, w, h, max(0.04, (302 - v) * 0.0021), true)
        }
    }
    const horizon = bridge ? 145 : 161
    for (let y = horizon; y < H; y++) {
        const t = (y - horizon) / (H - horizon)
        const center = 254 + sin(t * 10.31 + 0.63) * 21 + sin(t * 3 + 4) * 28 * t
        const w = 0.28 + t ** 1.3 * 38
        const col = mix(red, p.ink, t * 0.45)
        if (bridge) {
            const bed = mix(p.air, p.ink, 0.29 + 0.42 * t)
            g.span(center - w * 1.19, y, w * 2.38, mix(red, dark, 0.63))
            g.span(center - w, y, w * 2, bed)
            g.span(center - w + 0.12, y, r.unit() * max(1, w * 0.49), mix(bed, p.lit, 0.34))
            g.span(center + (r.unit() - 0.5) * w, y, w * 0.41 * r.unit(), mix(bed, p.glass, 0.52))
            for (const side of [-1, 1]) {
                const size = 0.16 + t * 12
                const bank = center + side * w
                const xx = bank + side * (0.7 + 1.15 * r.unit()) * size
                const h = (0.32 + 0.75 * r.unit()) * size
                g.line(bank, y, bank + 0.89 * size * side, y, mix(dark, red, 0.63 * r.unit()), 0.7 + t * 0.88)
                if (r.unit() > 0.23) chip(g, r, xx, y, h * 0.91, h * 0.79, mix(red, dark, 0.42), red, dark)
                if (r.unit() > 0.56) blades(g, r, xx, y, h * 0.94, plants, side * 0.37)
            }
        }
        if (!bridge)
            for (let j = 0; j < 18; j++) {
                const x = r.int(0, W),
                    l = r.int(4, 23) * (0.62 + t)
                g.line(
                    x,
                    y,
                    x + l,
                    y + sin(x / 28),
                    mix(mix(col, j % 4 ? dark : sun, r.unit() * 0.45), mix(sun, p.fog, 0.35), 0.37 * (1 - t)),
                    0.42 + 0.93 * t
                )
                if (j < 3) blades(g, r, x, y, t * 4, plants, -0.64)
            }
    }
    if (bridge) {
        redBridge(a)
    } else {
        for (let i = 0; i < 891; i++) {
            const x = r.int(1, W),
                y = r.int(161, 238),
                t = (y - 160) / 95
            const w = 0.39 + t * 5 * r.unit(),
                height = w * (0.14 + 0.21 * r.unit())
            const tint = mix(mix(sun, p.fog, 0.29), dark, 0.16 + r.unit() * 0.47)
            g.line(x - w, y, x + w, y + height * 0.36, tint, max(0.36, height))
            if (i % 3 === 0 && y > 193) blades(g, r, x, y, w * 1.28, plants, -0.38)
        }
    }
    for (const d of [-1, 1]) {
        const edge = bridge ? (d < 0 ? 105 : 386) : d < 0 ? 175 : 337
        const y = bridge ? (d < 0 ? 149 : 136) : 186
        const w = bridge ? 17 : 64
        const k = bridge ? 1 : 0.72
        const foot = (t: number): Point => [
            edge + d * (sin(t * 7.4) * w + cos(t * 16) * w * 0.19 - t * t * 58),
            y + t * (H - y)
        ]
        for (let i = 0; i < 51; i++) {
            const t = i / 51,
                n = (i + 1) / 51
            const [u, v] = foot(t),
                [x, h] = foot(n)
            const col = mix(dark, red, 0.17 + r.unit() * 0.34)
            f.poly(
                [
                    [u, v],
                    [x, h],
                    [x + 310 * d, h],
                    [u + d * 310, v]
                ],
                col
            )
            f.line(u, v, x, h, sun, k)
            for (let j = 0; j < 10; j++) {
                const z = d * r.unit() * 211
                const l = r.unit() * 17
                f.line(u + z, v, u + z + l * d, h - 0.82, mix(col, j % 4 ? dark : sun, r.unit() * 0.71), 0.74)
            }
        }
        const cap = bridge ? 16 : 39
        for (let i = 0; i < 264; i++) {
            const t = r.unit(),
                [x, v] = foot(t)
            const dx = x + d * r.unit() * 162,
                y = v + r.unit() * 4
            const w = 0.61 + (0.34 + t) * r.unit() * 5
            chip(f, r, dx, y, w, w * 0.87, red, sun, dark)
            if (i % 6 === 0) blades(f, r, dx, y, w * 1.88, plants, d)
        }
        for (let j = 0; j < 23; j++) {
            const x = edge + d * (r.int(3, 157) + cap * 0.12)
            chip(f, r, x, y + 5, j % 2 ? 5 : 14, r.int(3, 12), red, sun, dark)
        }
    }
    for (let i = 0; i < 347; i++) {
        const x = r.int(0, W),
            v = r.int(211, H + 5)
        if (bridge && v < 259 - abs(x - 262) * 0.16) continue
        const w = r.unit() * 7
        if (bridge || v > 236) chip(f, r, x, v, w, w * 0.72, red, rim, dark)
        if (i % 4 === 0) blades(f, r, x, v, w * 1.62, plants, 1.23)
    }
}

function lava(g: Layer, r: Random, path: Point[], width: number) {
    const stream: [number, number, number][] = []
    const [u, v] = path[0]
    stream.push([u, v, width * 0.36])
    for (let i = 1; i < path.length; i++) {
        const [x, y] = path[i - 1],
            [u, v] = path[i]
        const dx = u - x,
            dy = v - y
        const count = round(Math.hypot(dx, dy) * 0.49) + 1
        for (let j = 1; j <= count; j++) {
            const t = j / count
            const w = max(0.39, width * (0.7 + r.unit() * 0.48) * (0.36 + i / path.length))
            const xx = x + dx * t + (j === count ? 0 : (r.unit() - 0.5) * 0.56 * w)
            const yy = y + dy * t + (j === count ? 0 : (r.unit() - 0.5) * 0.27 * w)
            stream.push([xx, yy, w])
        }
    }
    function drawBand(scale: number, color: number) {
        for (let j = 1; j < stream.length; j++) {
            const [x, y, w] = stream[j - 1],
                [u, v, h] = stream[j]
            const k = w * scale * 0.72,
                q = h * scale * 0.72
            const dx = u - x,
                dy = v - y,
                len = max(0.01, Math.hypot(dx, dy))
            const nx = dy / len,
                ny = -dx / len
            const c = mix(color, 0xff9330, r.unit() * 0.24)
            g.poly(
                [
                    [x + nx * k, y + ny * k],
                    [u + nx * q, v + ny * q],
                    [u - nx * q, v - ny * q],
                    [x - nx * k, y - ny * k]
                ],
                c
            )
            if (w > 1.22) g.oval(x, y, k * 0.95, k * 0.95, c)
            else g.line(x, y, u, v, c, max(0.29, k))
        }
    }
    drawBand(1.13, 0xa01d24)
    drawBand(0.74, 0xe93b16)
    drawBand(0.39, 0xff8124)
    for (let j = 1; j < stream.length; j++) {
        const [x, y, w] = stream[j],
            [u, v] = stream[j - 1]
        if (w > 2.31) {
            const k = (r.unit() - 0.5) * w * 0.34
            g.line(u, v + k, x, y + k, j % 4 ? 0xffb42e : 0xff7221, w * 0.17)
            if (j % 2 === 0) chip(g, r, x + w * (r.unit() - 0.5), y, w * 0.26, w * 0.14, 0x8e251b, 0xc9331b, 0x6f1d1d)
            if (r.unit() > 0.57) g.line(u, v, u + w * 0.52, v - 0.22 * w, 0xffd969, 0.53)
        } else if (j % 4) g.line(u, v, x, y, 0xffb329, max(0.33, w * 0.19))
        if (j % 6 === 0) g.glow(x, y, w * 3 + 4, 0xff5317, 0.24)
    }
}

export function volcano(a: Artwork) {
    const { back: g, front: f, rng: r, p } = a
    const dark = mix(p.ink, 0x200e20, 0.41),
        stone = mix(p.shade, 0x3f1e2a, 0.52)
    const red = mix(stone, 0xad3928, 0.54)
    const peak = 277,
        lip = 76
    hills(a, 0.79)
    g.fade(0, a.horizon + 1, W, H - a.horizon, p.shade, dark)
    const plume = mix(0x342033, p.fog, 0.24)
    for (let i = 0; i < 43; i++) {
        const t = i / 42,
            v = -12 + t * 86,
            w = (1 - t) * 65 + 6
        const x = peak + w * sin(t * 6.51 + 1.41) + w * (r.unit() - 0.54)
        const size = 6 + r.unit() * 9 + w * 0.26
        const hue = mix(plume, stone, 0.6 * t)
        for (let j = 0; j < 14; j++) {
            const u = x + size * (r.unit() - 0.5) * 1.84,
                y = v + (r.unit() - 0.5) * size
            const h = size * (0.19 + r.unit() * 0.52)
            const warm = mix(hue, 0xe44a24, t ** 4)
            g.oval(u, y, h, h * 0.81, mix(warm, p.ink, r.unit() * 0.46))
            g.oval(u, y - 0.15 * h, h * 0.88, h * 0.71, mix(warm, p.ink, r.unit() * 0.59))
            g.line(
                u - h * 0.57,
                y + 0.59 * h,
                u + h * 0.11,
                y + h * 0.72,
                mix(warm, red, 0.24 + 0.48 * t),
                max(0.57, h * 0.11)
            )
        }
    }
    const ridgeX = (t: number, k: number) => peak + k * (18 + t * 82 + t * t * 87) + sin(k * 31 + t * 12) * t * 3
    const side = (t: number, k: number): Point => [
        ridgeX(t, k),
        lip + 95 * t + sin(19 * k) * 2 + sin(k * 7) * 3 + 3 * abs(k)
    ]
    for (let n = -46; n < 46; n++) {
        const k = n / 46,
            end = (n + 1) / 46
        const shadow = mix(dark, stone, r.unit() * 0.79)
        const hot = mix(shadow, red, r.unit() ** 2 * 0.61)
        for (let j = 0; j < 23; j++) {
            const t = j / 23,
                q = t + 1 / 23
            const color = mix(hot, stone, 0.23 * r.unit())
            g.poly([side(t, k), side(t, end), side(q, end), side(q, k)], color)
            if (r.unit() > 0.46) g.line(...side(t, k), ...side(q, k), mix(color, dark, r.unit() * 0.92), 0.72)
        }
    }
    g.oval(peak, lip, 18, 2.71, 0xe73f17)
    g.oval(peak, lip - 1, 15, 1.22, 0xffc744)
    for (let i = 0; i < 10; i++) {
        const t = -0.91 + i * 0.2
        const line: Point[] = [[peak + t * 17, lip - 1]]
        const len = r.int(11, 19)
        for (let j = 0; j < len; j++) line.push(side(j / 18, t + 0.11 * sin(j * 0.67 + i) + 0.074 * r.unit()))
        lava(g, r, line, i % 3 === 0 ? 1.64 : 0.71)
    }
    g.glow(peak, lip - 9, 109, 0xfb361b, 0.56, 0.81)
    g.glow(peak, lip - 3, 39, 0xff9e22, 0.61, 0.46)
    g.animate('ejecta', peak, lip, 49, 0xffb53d)
    const field = (x: number) => 156 + sin(x * 0.049) * 6 + sin(x * 0.026) * 4
    for (let x = 0; x < W; x++) f.rect(x, field(x), 1, H - field(x) + 2, dark)
    for (let j = 0; j < 1481; j++) {
        const x = r.int(0, W),
            t = j / 1481,
            v = field(x) + 100 * t
        const w = (0.46 + t) * r.int(1, 9)
        chip(
            f,
            r,
            x,
            v,
            w,
            w * (0.22 + r.unit() * 0.33),
            mix(stone, dark, 0.34),
            mix(red, stone, r.unit() * 0.83),
            dark
        )
    }
    lava(
        f,
        r,
        [
            [13, 199],
            [43, 183],
            [77, 181],
            [126, 191],
            [181, 186],
            [193, 191],
            [221, 189],
            [269, 193]
        ],
        2.31
    )
    lava(
        f,
        r,
        [
            [470, 174],
            [423, 169],
            [387, 179],
            [353, 177],
            [314, 182],
            [287, 177],
            [252, 191]
        ],
        2.11
    )
    lava(
        g,
        r,
        [
            [276, 76],
            [270, 104],
            [279, 114],
            [264, 124],
            [260, 134],
            [269, 141],
            [275, 154],
            [264, 164]
        ],
        2.81
    )
    lava(
        f,
        r,
        [
            [275, 151],
            [264, 164],
            [279, 169],
            [269, 171],
            [239, 177],
            [249, 183],
            [288, 186],
            [309, 189],
            [306, 194],
            [256, 201],
            [217, 207],
            [205, 217],
            [231, 223],
            [284, 228],
            [293, 234],
            [273, 240],
            [209, 246],
            [192, 256]
        ],
        6.46
    )
    for (const [x, v, w] of [
        [237, 179, 2.9],
        [308, 195, 5.6],
        [243, 202, 3.1],
        [214, 221, 5.3],
        [289, 226, 6.6],
        [280, 239, 3.4],
        [230, 246, 4.2],
        [201, 252, 5.6],
        [273, 230, 2.1]
    ]) {
        chip(f, r, x, v, w, w * 0.59, dark, red, p.ink)
        f.line(x - w * 0.6, v, x + w * 0.36, v + 0.14, 0xb92d19, 0.81)
        f.glow(x - w * 0.38, v, w, 0xff441f, 0.43)
    }
    for (let j = 0; j < 12; j++) {
        const x = r.int(3, W - 20),
            y = r.int(176, 252)
        f.glow(x, y, 29, 0xfe2f12, 0.29, 0.53)
        f.animate('light', x, y, 6, 0xf54118)
    }
    for (let i = 0; i < 132; i++) {
        const x = i % 2 ? r.int(-8, 171) : r.int(309, W)
        const t = (i + 1) / 133,
            y = 177 + t * 89
        const w = (0.2 + 1.49 * t) * r.int(4, 19)
        chip(
            f,
            r,
            x,
            y,
            w,
            w * (0.53 + r.unit() * 0.57),
            mix(stone, dark, 0.81),
            mix(red, stone, r.unit() * 0.83),
            p.ink
        )
        if (i % 3 === 0) f.line(x - 0.52 * w, y - 0.56 * w, x + 0.36 * w, y - 0.58 * w, red, 0.64)
    }
    f.animate('motes', 261, 156, 421, 0xff7b28, 99)
}

function summit(a: Artwork, x: number, y: number, w: number, h: number, haze: number) {
    const { p, back: g, rng: r } = a
    const light = mix(p.lit, p.sun, 0.68),
        shade = mix(p.fog, p.dark, 0.16)
    const far = mix(p.stone, p.fog, haze)
    const side = x < a.sunX ? 1 : -1
    const slope = (k: number, t: number): Point => {
        const phase = cos(x * 0.135) * 5
        const terrace = sin(t * 41 + k + phase) * 0.014 + sin(t * 13 + k + phase) * 0.025 + sin(t * 8 + phase) * 0.04
        const fall = t ** (1.08 + 0.19 * sin(x * 0.051)) + terrace * clip(t * 5) + 0.09 * t * sin(51 * k + phase)
        return [
            x + w * k * fall + (sin(t * 13 + phase) * 3.2 * clip(t * 8) - t * 7 + cos(phase) * 13 * t) * side,
            y + h * t + h * t * 0.036 * sin(k * 57 + phase)
        ]
    }
    const skyline = (q: number) => {
        const k = abs(q)
        return clip((k < 0.24 ? k * 0.18 : 0.043 + (k - 0.24) * 0.26) + 0.071 * sin(29 * k) * k)
    }
    for (let j = -33; j < 33; j++) {
        const k = j / 33,
            n = k + 1 / 33
        const right = k * side >= 0
        const depth = right ? r.unit() * 0.32 : 0.31 + 0.62 * r.unit()
        const stone = mix(far, p.dark, depth * (1 - haze))
        const snow = mix(right ? light : shade, far, depth * 0.33)
        const edge = 0.22 + 0.24 * r.unit() + sin(k * 32) * 0.119
        for (let i = 0; i < 21; i++) {
            const t = i / 21,
                z = (i + 1) / 21
            const exposed = t > edge || (r.unit() > 0.86 && t > skyline(k) + 0.053)
            const c1 = exposed ? stone : snow
            const c = mix(c1, r.unit() > 0.69 ? far : shade, t * 0.32)
            g.poly([slope(k, t), slope(n, t), slope(n, z), slope(k, z)], c)
            if (t < 0.66 && i > 1 && r.unit() > 0.62) {
                const [xx, yy] = slope(k, t),
                    [u, v] = slope(n, z)
                const chip = mix(c, exposed ? snow : far, 0.28 + 0.48 * r.unit())
                g.line(xx, yy, (u + xx) * 0.5, (yy + v) * 0.5, chip, 0.61)
                g.line(xx - 1.62, yy + 0.31, xx + 0.73, yy - 0.44, chip, 0.38)
            }
            if (exposed && t < 0.67 && r.unit() > 0.57)
                g.line(...slope(k, t), ...slope(n, z), mix(c, snow, 0.34 + 0.37 * r.unit()), 0.55)
            if (i > 3 && i < 18 && j % 2 === 0 && r.unit() > 0.44)
                g.line(...slope(k, t), ...slope(k, z), mix(c, p.shade, 0.36), 0.41)
        }
    }
}

export function alps(a: Artwork) {
    const { back: g, front: f, p, rng: r } = a,
        high = a.is('highlands')
    const meadow = leaves(a, high ? 0x83a440 : 0x799179)
    const stone = mix(p.shade, p.lit, 0.37),
        snow = mix(p.glass, p.sun, 0.43)
    const wood = mix(p.ink, 0x935029, 0.16 + 0.59 * p.light)
    g.fade(0, 126, W, H - 126, p.fog, p.shade)
    ridge(g, r, 136, 69, mix(p.fog, p.horizon, 0.5), p.sun, 6, true)
    for (const [x, y, w] of [
        [44, 74, 154],
        [143, high ? 64 : 48, 118],
        [367, high ? 67 : 48, 139],
        [475, 62, 135],
        [239, high ? 63 : 29, 128],
        [301, high ? 78 : 69, 114]
    ])
        summit(a, x, y, w, 152 - y, 0.21 + 0.24 * r.unit())
    g.glow(257, 132, 267, p.fog, 0.5, 0.36)
    for (let n = 0; n < 4; n++) {
        const d = n % 2 ? -1 : 1
        const top = (x: number) =>
            118 + n * 13 + (x - 254) * d * 0.237 + sin(x * 0.029 + n) * 9 + sin(x * 0.061 + n) * 3
        const col = mix(meadow[1], p.fog, 0.61 - 0.14 * n)
        for (let x = 0; x < W; x++) {
            const v = top(x),
                size = 1.2 + r.unit() * (2 + 1.41 * n)
            g.rect(x, v - size, 1, H - v + size, col)
            if (x % 3 === 0) pine(a, g, x, v + 2, size * 2, col)
        }
        for (let i = 0; i < 278; i++) {
            const x = r.int(-2, W),
                y = top(x) + r.int(-1, 32)
            if (y > 0) g.line(x, y, x + 4 * d, y + 2, mix(col, p.lit, 0.06 + r.unit() * 0.18), 0.71)
        }
    }
    const opening = high ? 152 : 167
    const slope = (x: number) => opening + sin(x * 0.03) * 10 + cos(x * 0.013) * 11 - (high ? 0.04 : 0.26) * (x - 233)
    for (let x = 0; x < W; x++) {
        const y = slope(x)
        g.fade(x, y, 1, H + 1 - y, high ? meadow[3] : stone, high ? meadow[1] : p.ink, 30)
    }
    for (let i = 0; i < 1696; i++) {
        const x = r.int(-5, 518),
            t = r.unit(),
            y = slope(x) + t * 163
        const w = 1 + t * 9 * r.unit()
        if (high) {
            const grass = mix(meadow[2], i % 2 ? meadow[3] : meadow[1], r.unit() * 0.81)
            g.line(x, y, x + w * 1.84, y - 0.29 * w, grass, 0.49 + 0.27 * w)
            if (i % 2 === 1) blades(g, r, x, y, w, meadow, 0.87)
        } else chip(g, r, x, y, w, w * (0.31 + 0.19 * r.unit()), stone, mix(stone, snow, 0.34), p.dark)
    }
    for (let i = 0; i < 81; i++) {
        const side = i % 2 ? 1 : -1
        const x = 246 + side * (82 + r.unit() * 201),
            v = slope(x) + r.int(-1, 17)
        pine(a, g, x, v, r.int(8, 43), meadow[1])
    }
    if (high) {
        const path = (t: number): Point => [
            235 + sin(t * 9 - 1.27) * 34 + 23 * t + 23 * (1 - clip(t * 4)) ** 2,
            144 + 113 * t
        ]
        for (let i = 0; i < 140; i++) {
            const t = i / 140,
                [x, y] = path(t),
                w = 0.62 + t * t * 31
            const sun = mix(p.lit, 0xdba767, p.light * 0.74)
            const color = mix(sun, p.shade, 0.11 + t * 0.58)
            g.rect(x - w - 1, y, 2 * w + 2, 1.51, mix(p.shade, meadow[2], 0.36))
            g.rect(x - w + r.unit(), y, w * 2, 1.43, color)
            for (let j = 0; j < 4; j++) {
                const u = x + w * (r.unit() - 0.5) * 2
                g.line(u, y, u + w * r.unit() * 0.21, y - 0.71, mix(color, j % 2 ? p.ink : sun, r.unit() * 0.5), 0.73)
            }
            if (i % 5 === 0) blades(g, r, x + w + 1, y, t * 6, meadow, 1)
        }
    }
    if (!high)
        for (let j = 0; j < 63; j++) {
            const x = r.int(-12, W),
                y = slope(x) + r.int(7, 74)
            const v = max(3, round((y - 121) * 0.17))
            const tone = mix(stone, p.glass, 0.13 + r.unit() * 0.27)
            g.poly(
                [
                    [x - v, y],
                    [x + v * 0.14, y - v * 0.37],
                    [x + v * 2.83, y - v * 0.4],
                    [x + v, y - v * 0.21]
                ],
                tone
            )
        }
    for (let i = 0; i < 344; i++) {
        const t = i / 343,
            x = 256 + (i % 2 ? 1 : -1) * (33 + 202 * r.unit()),
            v = 174 + t * 96
        const w = 2 + 9 * t
        if (high) {
            blades(f, r, x, v, w, meadow, 0.56)
            if (i % 3 === 0) {
                const h = w * (0.65 + 0.52 * r.unit())
                const c = i % 2 ? 0xef8ca1 : 0xffea96
                f.line(x, v, x + 0.21 * w, v - h, meadow[1], 0.78)
                for (let j = 0; j < 5; j++) {
                    const angle = j * PI * 0.4
                    f.oval(
                        x + 0.21 * w + w * 0.11 * cos(angle),
                        v - h + w * 0.09 * sin(angle),
                        w * 0.073,
                        w * 0.064,
                        mix(c, p.dark, 0.39 - p.light * 0.21)
                    )
                }
            }
        } else chip(f, r, x, v, w, w * 0.41, p.shade, stone, p.ink)
    }
    if (high) {
        // Trail markers have a sun-bleached front and a darker end grain.
        const x = 210,
            y = 211
        f.rect(x, y - 57, 4, 57, p.ink)
        f.rect(x + 0.5, y - 57, 2, 57, wood)
        f.line(x, y - 57, x, y, p.lit, 0.61)
        for (const [d, h] of [
            [1, 51],
            [-1, 43]
        ]) {
            f.poly(
                [
                    [x - d * 6, y - h - 3],
                    [x + 20 * d, y - h - 3],
                    [x + 24 * d, y - h],
                    [x + 20 * d, y - h + 3.5],
                    [x - d * 6, y - h + 3.5]
                ],
                p.ink
            )
            f.poly(
                [
                    [x - d * 6, y - h - 3],
                    [x + 20 * d, y - h - 3],
                    [x + 24 * d, y - h],
                    [x + 20 * d, y - h + 2.1],
                    [x - d * 6, y - h + 2.1]
                ],
                mix(wood, p.gold, 0.46)
            )
            f.line(x - 6 * d, y - h - 3, x + 20 * d, y - h - 3, p.hot, 0.69)
            for (let k = 0; k < 4; k++)
                f.line(x + 4 * d, y - h - 2 + r.unit() * 3, x + 17 * d, y - h - 0.8, mix(wood, p.lit, 0.51), 0.41)
            f.oval(x + 2, y - h, 0.61, 0.61, p.dark)
            f.path(
                [
                    [x + 18 * d, y - h - 2],
                    [x + 21 * d, y - h],
                    [x + 18 * d, y - h + 1]
                ],
                p.dark,
                0.67
            )
        }
        blades(f, r, x, y, 8, meadow, 0.61)
    } else {
        for (let i = 0; i < 29; i++) {
            const x = r.int(0, W),
                y = r.int(193, 264)
            const w = r.int(8, 23)
            chip(f, r, x, y, w, w * 0.74, p.shade, mix(stone, snow, 0.13), p.ink)
        }
        for (const [x, y, z] of [
            [284, 218, 19],
            [391, 209, 11],
            [138, 214, 8]
        ]) {
            let v = y
            for (let j = 0; j < 7; j++) {
                const w = (1 - 0.122 * j) * z,
                    h = w * (0.46 + 0.36 * r.unit())
                chip(f, r, x + sin(j * 2) * w * 0.17, v, w, h, p.shade, mix(stone, snow, 0.28), p.ink)
                v -= h * 0.83
            }
        }
    }
}
