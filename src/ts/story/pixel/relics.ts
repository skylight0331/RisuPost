import { Artwork, Layer, W, PI, mix, cos, sin, abs, round, type Point } from './paints'
import { material, stonework, arch } from './masonry'
import { blades, broadleaf, leaves, tuft, lawn, path } from './grove'
import { turned, arc } from './lathe'
import { View } from './perspective'

function cornice(g: Layer, x: number, y: number, w: number, h: number, base: number, rim: number, shade: number) {
    g.rect(x - w / 2, y, w, h, shade)
    g.rect(x - w / 2, y, w, h * 0.44, base)
    g.rect(x - w / 2 - 1, y, w + 2, h * 0.15, rim)
    const n = Math.round(w / (h * 0.64))
    for (let j = 0; j < n; j++) {
        const u = x - w / 2 + (j * w) / n
        g.rect(u, y + h * 0.42, (w * 0.62) / n, h * 0.43, base)
        g.rect(u, y + h * 0.42, (w * 0.49) / n, h * 0.11, rim)
    }
}
function rock(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, c: number) {
    const { rng: r, p } = a
    const warm = mix(c, p.sun, 0.34),
        shade = mix(c, p.ink, 0.5)
    const points = Array.from({ length: 9 }, (_, i) => ({
        width: 0.31 + r.unit() * 0.46,
        depth: r.unit(),
        offset: (i * w) / 9,
        tilt: r.unit() - 0.5,
        height: r.unit() * 0.19
    }))
    const shift = sin(x * 0.016)
    for (let j = 0; j < h; j++) {
        const f = j / h,
            v = y - h + j,
            cut = Math.pow(1 - f, 3) * w * 0.26
        const phase = v * 0.15 + x * 0.083
        const dx =
            w * 0.039 * cos(phase * 0.21) +
            w * 0.012 * sin(phase * 0.43) +
            1.19 * sin(phase) +
            r.unit() +
            2 * round(1.64 * sin(phase * 0.63) - 0.41 * cos(phase * 1.66))
        const left = x - w * 0.49 + dx + cut
        const stratum = 0.56 + 0.28 * sin(phase * 0.16) + 0.15 * cos(phase * 2)
        const shade0 = mix(shade, c, stratum * 0.47)
        let last = left
        for (let i = 0; i < points.length; i++) {
            const b = points[i]
            const ledge = sin(f * 19 + i * 0.36) + sin(f * 73 + shift)
            const u = left + (w - cut * 1.55) * (b.offset / w + 0.11) + b.tilt * (sin(f * 12 + i) * 6 + 8 + ledge * 1.3)
            if (f + 0.036 < b.height + Math.abs(i - 4) * 0.019) continue
            const tint = mix(shade0, b.depth > 0.74 ? warm : c, Math.max(0.08, b.depth * stratum + 0.09 * ledge))
            const color = mix(tint, shade, Math.min(0.48, 0.0011 * j))
            if (u > last) {
                g.rect(last, v, u - last, 1.08, color)
                g.rect(last, v, b.width * 3.11, 1.13, mix(color, warm, 0.23 + 0.17 * ledge))
                if ((v + i) % 11 === 0) g.rect(last, v, (u - last) * 0.87, 0.81, mix(color, shade, 0.26))
            }
            last = u
        }
    }
    for (let j = 0; j < 53; j++) {
        const u = x + w * (r.unit() - 0.5) * 0.54,
            v = y - h * r.unit() * 0.72
        const c2 = mix(c, r.unit() < 0.55 ? shade : warm, 0.16 + 0.34 * r.unit())
        g.line(u, v, u + 3 + r.unit() * 9, v - 1, c2, 0.51 + r.unit() * 0.93)
    }
}
export function sandstone(a: Artwork) {
    const { p, back: g, front: f, rng: r } = a
    const c = mix(p.shade, 0xd2774e, 0.56 + p.light * 0.37),
        lit = mix(c, p.sun, 0.42),
        shadow = mix(c, 0x411c32, 0.68)
    const dark = mix(c, p.ink, 0.81),
        body = mix(c, p.sun, 0.16)
    for (let j = 0; j < 11; j++)
        rock(a, g, 51 * j, 177, r.int(68, 126), r.int(103, 163), mix(c, p.fog, r.unit() * 0.35))
    g.fade(0, 170, W, 86, body, mix(c, shadow, 0.59))
    g.flecks(r, 0, 172, W, 87, 2467, lit, 0.37, 7)
    g.rect(147, 86, 218, 100, shadow)
    g.rect(164, 42, 184, 141, dark)
    for (const d of [-1, 1]) {
        const u = 256 + d * 64
        stonework(g, r, u - 32, 56, 64, 125, c, shadow, lit, 7)
        g.poly(
            [
                [u - 35, 56],
                [u, 32],
                [u + 35, 56]
            ],
            shadow
        )
        g.poly(
            [
                [u - 30, 55],
                [u, 36],
                [u + 30, 55]
            ],
            body
        )
        g.poly(
            [
                [u - 22, 54],
                [u, 42],
                [u + 22, 54]
            ],
            shadow
        )
        cornice(g, u, 54, 72, 7, c, lit, shadow)
        for (const dx of [-22, 22]) {
            const k = u + dx
            turned(
                g,
                k,
                60,
                [
                    [0, 7],
                    [3, 6],
                    [4, 4],
                    [28, 5],
                    [32, 6],
                    [34, 8]
                ],
                body,
                shadow,
                lit,
                0.17,
                0.57
            )
        }
        g.rect(u - 13, 61, 26, 32, shadow)
        cornice(g, u, 62, 26, 4, body, lit, dark)
        g.rect(u - 10, 67, 20, 24, dark)
        for (const n of [-1, 1]) {
            g.rect(u + n * 7 - 1.5, 66, 3, 24, c)
            g.rect(u + n * 7 - 1.5, 68, 0.81, 22, lit)
        }
        turned(
            g,
            u,
            69,
            [
                [0, 1],
                [5, 2],
                [6, 4.37],
                [12, 3],
                [14, 1],
                [15, 3],
                [21, 4]
            ],
            c,
            shadow,
            lit
        )
        cornice(g, u, 90, 21, 3, c, lit, shadow)
    }
    turned(
        g,
        256,
        47,
        [
            [0, 25],
            [3, 27],
            [7, 26],
            [9, 23],
            [42, 22],
            [46, 27]
        ],
        body,
        dark,
        lit,
        0.14,
        0.59
    )
    turned(
        g,
        256,
        13,
        [
            [0, 2],
            [4, 4],
            [6, 3],
            [10, 8],
            [19, 7],
            [21, 2],
            [23, 9],
            [25, 9],
            [33, 26],
            [36, 26]
        ],
        c,
        shadow,
        lit,
        0.11,
        0.61
    )
    for (let k = -1; k <= 1; k++) {
        const x = 256 + k * 14
        arch(g, x, 91, 5, 30 - abs(k) * 3, 1.71, body, lit, shadow, dark)
        g.line(x, 78, x, 86, c, 3.6)
        g.oval(x, 76, 2, 2, lit)
    }
    cornice(g, 256, 92, 208, 10, c, lit, shadow)
    for (let k = -3; k <= 3; k++) {
        const x = 256 + k * 30
        if (k !== 0) {
            arch(g, x, 176, 12, 56, 3, c, lit, dark, dark)
            g.rect(x - 8, 130, 16, 44, shadow)
            g.rect(x - 6, 136, 12, 35, mix(c, shadow, 0.56))
        }
        if (k === 3) break
        const u = x + 15
        turned(
            g,
            u,
            102,
            [
                [0, 12],
                [4, 10],
                [8, 8],
                [10, 7],
                [69, 8],
                [72, 11],
                [77, 10]
            ],
            body,
            shadow,
            lit,
            0.15,
            0.57
        )
        for (let j = 0; j < 5; j++) g.line(u - 5 + j * 2.49, 113, u - 5.6 + j * 2.8, 168, mix(c, shadow, 0.25), 0.57)
        for (const d of [-1, 1]) g.ring(u + d * 6, 106, 2.32, lit, 0.74)
    }
    g.rect(241, 124, 30, 55, c)
    g.rect(244, 126, 24, 54, p.ink)
    cornice(g, 256, 119, 38, 7, body, lit, dark)
    turned(
        g,
        256,
        104,
        [
            [0, 1.7],
            [6, 7],
            [11, 1.1]
        ],
        lit,
        c,
        p.sun,
        0.21
    )
    for (let i = 0; i < 9; i++) {
        const y = 178 + 3.1 * i,
            w = 53 + 6 * i
        g.rect(256 - w, y, 2 * w, 3.2, shadow)
        g.rect(256 - w, y, 2 * w, 1.56, body)
    }
    for (const d of [-1, 1]) {
        for (let k = 0; k < 4; k++)
            rock(a, f, 256 + d * (121 + 56 * k), 199 + k * 12, 91 + k * 17, 189 + 51 * k, mix(c, dark, 0.15 + k * 0.21))
        for (let k = 0; k < 16; k++) {
            const x = 256 + d * r.int(66, 265),
                v = r.int(205, 256)
            g.oval(x, v, r.int(4, 13), 2.72, shadow)
            g.poly(
                [
                    [x - 8, v],
                    [x - 6, v - 4],
                    [x - 1, v - 6],
                    [x + 5, v - 4],
                    [x + 9, v]
                ],
                shadow
            )
            g.poly(
                [
                    [x - 8, v],
                    [x - 6, v - 4],
                    [x - 1, v - 6],
                    [x + 4, v - 5],
                    [x - 2, v - 1]
                ],
                body
            )
        }
    }
    g.glow(236, 148, 83, 0xff9e57, 0.15, 0.81)
    g.animate('motes', 257, 171, 126, p.sun, 83)
}

function pier(a: Artwork, g: Layer, x: number, y: number, h: number, k: number) {
    const { rng: r } = a,
        m = material(a),
        w = 8 * k
    const body = mix(m.body, 0xc4b991, 0.28),
        rim = mix(m.lit, 0xe0cea1, 0.31)
    const green = leaves(a, 0x677635)
    g.oval(x + 2 * k, y + 1, 1.61 * w, 1.45 * k, m.seam)
    stonework(g, r, x - w * 1.4, y - 8 * k, w * 2.8, 8 * k, m.body, m.seam, rim, 3)
    for (let i = 0; i < 13; i++) {
        const th = ((i + 1) * PI) / 14
        const left = x - w * cos(th)
        const span = Math.max(1.25 * k, (w * sin(th) * PI) / 13)
        const col = mix(body, m.seam, 0.51 - 0.39 * sin(th + 0.91))
        g.rect(left, y - h, span, h - 7.7 * k, col)
        g.rect(left, y - h, span * 0.38, h - 7.7 * k, mix(rim, col, 0.56))
    }
    for (let j = 1; j < 5; j++) {
        const u = y - (h * j) / 5
        g.rect(x - w, u, 2 * w, 1.07 * k, m.seam)
        g.rect(x - w * 0.9, u + 0.74 * k, 1.47 * w, 0.84 * k, rim)
    }
    turned(
        g,
        x,
        y - 13 * k,
        [
            [0, w],
            [2 * k, w + 2 * k],
            [7 * k, w + k]
        ],
        body,
        m.seam,
        rim,
        0.21,
        0.57
    )
    turned(
        g,
        x,
        y - h,
        [
            [0, w * 1.45],
            [2 * k, w * 1.45],
            [5 * k, w * 0.98]
        ],
        body,
        m.seam,
        rim,
        0.24,
        0.47
    )
    for (const d of [-1, 1]) g.ring(x + d * 8.4 * k, y - h + 1.45 * k, 2.71 * k, m.seam, 1.23 * k)
    for (let i = 0; i < 3; i++) {
        const v = y - h * (i * 0.193 + 0.1),
            d = r.unit() < 0.5 ? 1 : -1
        const root = x + d * w,
            z = root - d * r.int(1, 4) * k
        g.path(
            [
                [root, v],
                [z, v + 3 * k],
                [z + d * k, v + 5 * k],
                [z - d * 1.93 * k, v + 7.8 * k]
            ],
            m.seam,
            0.49 * k
        )
        g.line(z, v + 3 * k, z - d * 3.27 * k, v + 2.16 * k, m.seam, 0.33 * k)
    }
    for (let j = 0; j < 6; j++) tuft(g, r, x + (r.unit() - 0.5) * w * 2, y - h + r.int(1, 6), r.int(2, 6) * k, green)
    for (let j = 0; j < 3; j++) {
        const start = y - h + 2 * k,
            u = x + r.int(-6, 6) * k,
            n = r.int(4, 16)
        for (let i = 0; i < n; i++) {
            const v = start + i * 2.8 * k,
                dx = u + 2.47 * k * sin(i * 0.54)
            g.line(dx, v, dx + k * sin(i), v + 3 * k, green[1], k)
            const side = i % 2 ? 1 : -1,
                c = green[r.int(1, 3)],
                w = k * (0.71 + r.unit())
            g.poly(
                [
                    [dx, v],
                    [dx + side * w * 1.71, v - 0.6 * k],
                    [dx + side * w * 2.73, v + 1.62 * k],
                    [dx + side * w, v + 1.23 * k]
                ],
                c
            )
            g.line(dx, v, dx + side * w * 2.34, v + 1.31 * k, green[3], 0.28 * k)
        }
    }
}
export function ruins(a: Artwork) {
    const { p, back: g, front: f, rng: r } = a,
        m = material(a)
    const herb = leaves(a, 0x789a44)
    lawn(a, g, 132)
    for (let k = 0; k < 11; k++) {
        const x = k * 45
        const y = 157 + r.int(-9, 4)
        if (k % 4 === 0 || k === 5) continue
        const h = r.int(21, 63)
        stonework(g, r, x, y - h, 49, h, m.body, m.seam, m.lit, 5)
        for (let j = 0; j < 5; j++) stonework(g, r, x + j * 9, y - h - r.int(0, 9), 11, 11, m.body, m.seam, m.lit, 5)
        if (h > 27) arch(g, x + 24, y, 14, h - 6, 4, m.body, m.lit, m.seam, p.ink)
        tuft(g, r, x + 41, y, 17, herb)
    }
    path(a, g, 261, 166, 137)
    for (let j = 0; j < 8; j++) {
        const u = 156 - j * 4,
            v = 157 + j * 4
        stonework(g, r, u, v, 218 + j * 8, 4, m.body, m.seam, m.lit, 4)
        g.rect(u, v, 212 + j * 8, 0.88, m.lit)
        for (let i = 0; i < 9; i++) {
            const x = u + r.int(2, 218)
            g.line(x, v, x + 2, v + 4, m.seam, 0.6)
        }
    }
    for (const x of [210, 288]) pier(a, g, x, 163, x === 210 ? 88 : 117, 1.37)
    cornice(g, 288, 32, 48, 15, m.body, m.lit, m.seam)
    g.poly(
        [
            [265, 33],
            [265, 22],
            [283, 19],
            [305, 28],
            [311, 32]
        ],
        m.body
    )
    cornice(g, 188, 62, 73, 15, m.body, m.lit, m.seam)
    pier(a, g, 163, 163, 88, 1.32)
    for (const u of [162, 179, 202, 282, 306]) tuft(g, r, u, u > 250 ? 31 : 62, 8, herb)
    pier(a, g, 353, 165, 51, 1.3)
    for (const d of [-1, 1]) {
        const x = 256 + 126 * d
        broadleaf(a, f, x + 44 * d, 202, 162, leaves(a), -d * 35)
        pier(a, f, x + 41 * d, 217, 145 + d * 33, 2.13)
        for (let i = 0; i < 32; i++) {
            const u = 256 + d * r.int(39, 262),
                v = r.int(172, 247)
            const k = (v - 152) * 0.18
            f.oval(u, v, k * 1.5, k * 0.39, m.dark)
            stonework(f, r, u - k, v - k, 2 * k, k, m.body, m.seam, m.lit, 5)
            f.poly(
                [
                    [u - k, v - k],
                    [u, v - k * 1.33],
                    [u + k, v - k * 1.23],
                    [u + k, v - k]
                ],
                m.lit
            )
            if (i % 2) tuft(f, r, u, v - k, k * 0.83, herb)
        }
        for (let i = 0; i < 70; i++) {
            const u = 256 + d * r.int(24, 262),
                v = r.int(194, 266)
            blades(f, r, u, v, r.int(6, 19), herb, r.unit() - 0.5)
            if (i % 2 === 0) f.oval(u, v - 8, 1.61, 1.33, i % 3 ? 0xebbe6d : p.glass)
        }
    }
    f.animate('motes', 261, 56, 128, p.lit, 155)
    g.glow(249, 119, 90, p.sun, p.night ? 0.12 : 0.28)
}

function prism(g: Layer, x: number, y: number, s: number, c: number, lit: number, shade: number) {
    const point = (u: number, v: number): Point => [x + u * s, y + v * s]
    const head = point(0, -2.23),
        foot = point(0, 1.83),
        mid = point(-0.17, 0.29),
        l = point(-1.06, -0.19),
        r = point(0.97, -0.19)
    g.poly([head, mid, l], lit)
    g.poly([head, r, mid], c)
    g.poly([foot, mid, l], mix(c, shade, 0.52))
    g.poly([foot, r, mid], shade)
    g.line(...head, ...mid, 0xfff7e1, s * 0.079)
    g.line(...mid, ...r, lit, s * 0.076)
    g.glow(x, y, s * 2.65, c, 0.37)
    g.animate('light', x, y, s * 0.82, lit)
}
export function templeTrim(a: Artwork, x: number, y: number, top: number, width: number, sky: boolean) {
    const { back: g, front: f, p, rng: r } = a,
        m = material(a)
    const gold = mix(p.gold, 0xf0a13e, 0.26),
        lit = mix(p.glass, p.sun, 0.51)
    const color = sky ? 0x64e6dd : p.gold
    const body = sky ? 0x385679 : 0x783a3c
    g.oval(x, top - 16, 12, 12, m.dark)
    g.ring(x, top - 16, 11, gold, 0.87)
    prism(g, x, top - 16, 4.5, color, lit, body)
    for (const d of [-1, 1]) {
        for (let j = 0; j < 4; j++) {
            const u = x + d * (14 + 8 * j)
            g.poly(
                [
                    [u, top - 8],
                    [u + 14 * d, top - 11],
                    [u + 18 * d, top - 18 + j * 1.97],
                    [u + 3 * d, top - 15 + j]
                ],
                gold
            )
            g.line(u, top - 8, u + 13 * d, top - 11, lit, 0.61)
            g.poly(
                [
                    [u + 0.91 * d, top - 10],
                    [u + 13 * d, top - 13 + j * 0.59],
                    [u + 3 * d, top - 14 + j]
                ],
                m.cap
            )
        }
        for (let j = 0; j < 3; j++) {
            const u = x + (d * (j + 0.5) * width) / 5
            g.rect(u - 3, top + 17, 6, y - top - 27, body)
            g.rect(u - 2, top + 17, 0.71, y - top - 27, gold)
            for (let k = 0; k < 5; k++) g.oval(u + 0.6, top + 23 + k * 9, 1.23, 1.22, gold)
            for (const h of [top + 16, top + 18, y - 15]) g.rect(u - 7, h, 14, 1.24, gold)
        }
        const u = x + (width / 5 - 0.8) * d
        const w = 10.5
        g.poly(
            [
                [u - w, top + 20],
                [u + w, top + 20],
                [u + w, y - 28],
                [u, y - 18],
                [u - w, y - 28]
            ],
            body
        )
        g.path(
            [
                [u - w + 1, top + 23],
                [u - w + 1, y - 29],
                [u, y - 21],
                [u + w - 1, y - 29],
                [u + w - 1, top + 23]
            ],
            gold,
            0.92
        )
        g.ring(u, top + 38, 7, gold, 0.88)
        prism(g, u, top + 38, 2.68, lit, gold, color)
        if (sky) {
            const u = x + d * (width * 0.5 + 12)
            g.line(u, top, u, top - 27, m.dark, 1.81)
            prism(g, u, top - 24, 3.64, color, lit, body)
            g.animate('flag', u, top - 19, 28, 0x438681)
        }
    }
    if (!sky) return
    for (let i = 0; i < 22; i++) {
        const u = x - 10.3 + i * 0.96,
            h = top + 23 + 9 * (Math.abs(10.5 - i) / 10.5) ** 2
        g.fade(u, h, 1, y - 27 - h, mix(m.dark, body, 0.58), mix(color, p.ink, 0.36 + 0.23 * sin(i * 2.28)), 11)
    }
    g.glow(x, y - 22, 23, color, 0.46)
    const v = new View(x, 91, y + 40, 277)
    const far = y + 40
    // A stair ends in individual stones suspended over the clouds. The
    // near rim is visible, and the blocks widen with the same horizon.
    for (let i = 0; i < 6; i++) {
        const start = far + i * 6.72 + i * i * 1.11,
            end = start + 4.86 + i * 2.21
        const u = x + i * i * 0.47
        const w = 25 + 1.2 * i,
            l = v.ground(start),
            s = v.ground(end)
        const left = v.u(u - w, s),
            right = v.u(u + w, s)
        f.poly(v.plane(u - w, u + w, far, l, s), m.lit)
        for (let j = -2; j <= 2; j++)
            f.line(...v.point(u + (j * w) / 3, far, l), ...v.point(u + (j * w) / 3, far, s), m.body, 0.77)
        f.rect(left, end, right - left, 3.76 * s, m.dark)
        f.rect(left, end, right - left, 0.73 * s, gold)
        for (let j = 1; j < 7; j++) f.oval(left + (j * (right - left)) / 7, end + 1.74 * s, 0.91 * s, 0.79 * s, color)
    }
    for (const d of [-1, 1]) {
        const u = x + d * 52
        const y0 = y + 47
        turned(
            f,
            u,
            y0 - 35,
            [
                [0, 10],
                [4, 8],
                [28, 6],
                [32, 11],
                [37, 11]
            ],
            m.body,
            m.dark,
            m.lit,
            0.2,
            0.48
        )
        f.oval(u, y0 - 36, 10, 2.64, gold)
        prism(f, u, y0 - 55, 7.17, color, lit, body)
        arc(f, u, y0 - 55, 14, 4.7, gold, 0, 2 * PI, 0.89)
    }
    g.glow(x, top - 22, 57, p.gold, 0.21)
    f.animate('motes', x, top, 112, color, 141)
    for (let j = 0; j < 36; j++) g.oval(x + r.int(-95, 95), r.int(0, top), 0.61, 0.71, lit)
}
