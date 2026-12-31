import { type Artwork, type Point, mix, max, sin, cos, round, abs, PI, W, H } from './paints'
import { hills } from './horizon'
import { leaves, tuft, post } from './grove'
import { ashlar, plaster, timber, metal } from './surface'
import { cable, mooring, yacht } from './maritime'

function canalHouse(a: Artwork, x: number, w: number, i: number) {
    const { back: g, p, rng: r, horizon: y } = a
    const b = y - 10,
        s = 0.74 + (x / W) * 0.51
    const stories = r.int(2, 4),
        h = (22 + stories * 16) * s
    const roof = b - h,
        cx = x + w * 0.5
    const hues = [0xba553e, 0x377380, 0xc5904a, 0x668b79, 0xbc795f, 0xd6b36c, 0x577ea2, 0xac473b, 0x79a99e]
    const wall = mix(p.shade, hues[i % hues.length], 0.36 + p.light * 0.55)
    const stone = mix(wall, p.ink, 0.47),
        window = mix(p.dark, p.air, 0.23)
    const trim = mix(p.glass, 0xfff2d3, 0.2 + p.light * 0.5)
    const tile = mix(p.shade, i % 3 ? 0xc15232 : 0x4c555f, 0.27 + p.light * 0.68)
    const chimney = x + w * 0.74
    g.rect(chimney, roof - 24 * s, w * 0.107, 23 * s, stone)
    g.rect(chimney - 1, roof - 25 * s, w * 0.107 + 2, 2, p.dark)
    g.rect(chimney + 0.46, roof - 22 * s, w * 0.06, 19 * s, wall)
    if (i % 4 === 1) g.animate('steam', chimney + 2, roof - 26 * s, 3, p.fog)
    plaster(a, g, x, roof, w, h, wall)
    g.poly(
        [
            [x - 2, roof + 1],
            [x + 7 * s, roof - 16 * s],
            [x + w + 5 * s, roof - 16 * s],
            [x + w + 1, roof + 1]
        ],
        tile
    )
    for (let j = 0; j < 7; j++) {
        const v = roof - j * 2.25 * s,
            u = x - 1 + 1.21 * j
        g.line(u, v, u + w, v, mix(tile, p.ink, 0.34), 0.64)
        for (let l = 0; l < 12; l++) {
            const k = u + ((l + 0.5 * (j % 2)) * w) / 12
            g.line(k, v, k + 1.34, v - 2 * s, mix(tile, p.lit, 0.36), 0.48)
        }
    }
    g.rect(x, roof, w, 3, s > 1 ? p.shade : stone)
    g.rect(x, roof, w, 1.26, trim)
    g.rect(x, roof, w * 0.058, h, stone)
    g.rect(x + w - 2, roof, 2, h, p.dark)
    g.rect(x + w - 2.1, roof, 0.72, h, trim)
    const bay = (x: number, y: number, w: number, h: number, store = false) => {
        const on = p.night && r.unit() > (store ? 0.07 : 0.43)
        const pane = on ? mix(p.gold, p.sun, r.unit() * 0.67) : mix(window, p.fog, r.unit() * 0.31)
        g.rect(x - 1, y - 1, w + 2, h + 3, stone)
        g.rect(x - 0.59, y - 0.81, w + 1.31, h + 1.26, trim)
        g.rect(x, y, w, h, p.dark)
        g.rect(x + 0.62, y + 0.46, w - 1.2, h - 1, pane)
        g.rect(x + 0.77, y + 1, w - 1.57, h * 0.32, on ? p.sun : mix(pane, p.glass, 0.46))
        g.rect(x + w * 0.46, y, 0.56, h, mix(trim, stone, 0.38))
        g.rect(x, y + h * 0.4, w, 0.76, trim)
        g.rect(x - 1.1, y + h, w + 2.2, 1.1, trim)
        if (!on && r.unit() < 0.41) g.rect(x + 1, y + h * 0.68, 1.24, h * 0.27, p.glass)
        if (on) g.glow(x + w / 2, y + h / 2, w * 1.87, p.gold, store ? 0.37 : 0.24)
    }
    if (i % 3 !== 0) {
        const peak = roof - (i % 2 ? 25 : 21) * s,
            k = w * (i % 2 ? 0.27 : 0.37)
        const steps: Point[] = []
        for (let j = 0; j <= 4; j++) {
            const dx = k * (1 - j / 5),
                v = roof + ((peak - roof) * j) / 5
            steps.push([cx - dx, v], [cx - dx, v + (peak - roof) / 5])
        }
        const gable: Point[] =
            i % 2
                ? [
                      ...steps,
                      ...steps
                          .slice()
                          .reverse()
                          .map(([u, v]): Point => [cx * 2 - u, v])
                  ]
                : [
                      [cx - k, roof],
                      [cx, peak],
                      [cx + k, roof]
                  ]
        g.poly(gable, wall)
        g.path(gable, trim, 1.43)
        g.rect(cx - 1.5, peak - 1, 3, 2.1, trim)
        bay(cx - 3 * s, roof - 12 * s, 6 * s, 8 * s)
    } else {
        for (let j = 1; j <= 3; j++) {
            const u = x + (w * j) / 4
            g.poly(
                [
                    [u - 5 * s, roof - 9 * s],
                    [u, roof - 15 * s],
                    [u + 5 * s, roof - 9 * s]
                ],
                p.dark
            )
            bay(u - 3 * s, roof - 9 * s, 6 * s, 6 * s)
        }
    }
    const count = max(3, round(w / (13 * s)))
    for (let j = 0; j < stories; j++) {
        const y0 = roof + s * (4 + j * 16)
        g.rect(x + 2, y0 - 1 * s, w - 4, 0.49, mix(wall, trim, 0.39))
        for (let k = 0; k < count; k++) {
            const x0 = x + 2 + ((k + 0.5) * (w - 3)) / count
            bay(x0 - 3.1 * s, y0, 6.2 * s, 9 * s)
            if ((i + j * 3 + k) % 5 === 1) {
                g.rect(x0 - 4 * s, y0 + 9.6 * s, 8 * s, 2.1 * s, p.dark)
                for (let t = -4; t < 4; t++)
                    g.oval(x0 + t * s, y0 + 9 * s - r.unit(), 0.94 * s, 0.98 * s, t % 3 ? leaves(a)[2] : p.hot)
            }
        }
    }
    g.rect(x + 1, b - 19 * s, w - 2, 18 * s, stone)
    for (let j = 0; j < 3; j++) bay(x + 3 + (j * (w - 5)) / 3, b - 15 * s, (w - 7) / 3 - 2, 12.1 * s, true)
    g.rect(x + 1, b - 18 * s, w - 2, 2 * s, p.ink)
    for (let k = 0; k < 10; k++) {
        const left = x + 2 + ((w - 4) * k) / 10,
            v = b - 17 * s
        const c = k % 2 ? trim : i % 2 ? tile : wall
        g.poly(
            [
                [left, v],
                [left + (w - 4) / 10, v],
                [left + (w - 4) / 10 - 2, v + 4 * s],
                [left - 2, v + 4 * s]
            ],
            c
        )
        g.rect(left - 2, v + 4 * s, (w - 4) / 10, 2 * s, mix(c, p.dark, 0.3))
    }
    g.rect(x, b - 1.4, w, 2.4, p.ink)
    if (p.night) g.glow(cx, b - 7, 32 * s, p.gold, 0.22, 0.54)
    if (i % 2 === 1) tuft(g, r, x + 1, b - 1, 6 * s, leaves(a), 1)
}
function promenade(a: Artwork) {
    const { back: g, p, horizon: y } = a
    let i = 0
    for (let x = -16; x < W;) {
        const w = (i % 4 === 0 ? 68 : i % 3 ? 46 : 54) * (0.78 + x * 0.00085)
        canalHouse(a, x, w, i++)
        x += w
    }
    g.rect(0, y - 10, W, 3, p.stone)
    g.span(0, y - 10, W, p.glass)
    ashlar(g, 0, y - 7, W, 7, p.shade, p.dark, p.stone, 3)
    g.rect(0, y - 1.54, W, 2, p.dark)
    for (let x = 0; x < W; x += 12) {
        g.rect(x, y - 12, 1, 5, p.dark)
        g.span(x, y - 12, 12, p.ink)
        if (x % 60 === 0) {
            g.rect(x - 2, y - 11, 4, 11, p.ink)
            g.rect(x - 2, y - 11, 1, 10, p.stone)
            g.rect(x - 2, y - 11, 4, 0.96, p.glass)
            g.rect(x - 1, y - 28, 1.1, 18, p.ink)
            g.rect(x - 3, y - 33, 5, 5, p.dark)
            g.rect(x - 2, y - 32, 3, 3, p.night ? p.sun : p.glass)
            g.poly(
                [
                    [x - 4, y - 33],
                    [x - 0.5, y - 36],
                    [x + 3, y - 33]
                ],
                p.ink
            )
            if (p.night) g.glow(x, y - 31, 10, p.gold, 0.42)
        }
    }
}
function fishery(a: Artwork) {
    const { back: g, p, horizon: y, rng: r } = a
    const marina = a.is('marina')
    hills(a, marina ? 0.43 : 0.84)
    for (let n = 0; n < 2; n++) {
        let k = 0
        for (let u = -15; u < W;) {
            const h = r.int(7, marina ? 13 : 19)
            const w = r.int(n === 0 ? 9 : 21, n === 0 ? 18 : 46)
            const v = y - h - (n === 0 ? (marina ? 7 : 11) : 1)
            const hue = r.one([0xa04f3e, 0x427284, 0x768979, 0xa89c83])
            const roof = mix(p.shade, hue, 0.34 + p.light * 0.56),
                wall = mix(p.fog, p.glass, 0.36)
            const c = mix(wall, roof, n === 1 ? 0.27 : 0.48)
            g.rect(u, v, w, h, c)
            g.rect(u, v, w * 0.28, h, mix(c, p.shade, 0.48))
            g.poly(
                [
                    [u - 2, v],
                    [u + w * 0.24, v - h * 0.41],
                    [u + w * 0.84, v - h * 0.41],
                    [u + w + 1, v]
                ],
                roof
            )
            g.span(u, v, w, p.dark)
            if (n && k % 3 === 1) g.rect(u + w * 0.56, v - h * 0.73, 2, h * 0.63, p.shade)
            for (let j = 0; j < 4; j++) {
                const t = u + 1 + (j + 0.25) * w * 0.24
                g.rect(t, v + h * 0.3, w * 0.135, h * 0.24, p.night && r.unit() > 0.43 ? p.gold : p.shade)
                if (n) g.rect(t, v + h * 0.35, w * 0.135, 0.52, p.glass)
            }
            if (n && w > 25) {
                g.rect(u + w * 0.36, v + h * 0.4, w * 0.28, h * 0.6, p.dark)
                g.rect(u + w * 0.39, v + h * 0.4, w * 0.22, h * 0.43, p.stone)
                g.rect(u + w * 0.32, v + h * 0.32, w * 0.39, 1.6, p.shade)
            }
            u += w + r.int(-1, 4)
            k++
        }
    }
    if (!marina)
        for (let i = 0; i < 8; i++) {
            const x = 12 + i * 68
            const t = y - 41 + sin(i) * 5
            g.line(x, t, x, y, p.dark, 1.38)
            g.line(x - 4, t + 2, x + 5, t + 2, p.shade, 1.07)
            for (let k = 0; k < 2; k++)
                cable(g, x - 4 + k * 7, t + 2, x + 64 + k * 7, y - 39 + sin(i + 1) * 5, 8 - k * 2, p.dark, 0.49)
        }
    g.rect(0, y - 4, W, 4, p.shade)
    g.span(0, y - 4, W, p.glass)
    for (let k = 1; k < 33; k++) g.rect(k * 16, y - 3, 1, 3, p.ink)
    g.animate('bird', 295, 71, 4, p.shade)
}
export function acrossWater(a: Artwork) {
    if (a.is('canal-town')) promenade(a)
    else fishery(a)
}

function mooredBarge(a: Artwork, x: number, y: number, s: number) {
    const { p, front: g } = a
    const pt = (i: number, j: number): Point => [x + i * s, y - j * s]
    const shape = (v: Point[], c: number) =>
        g.poly(
            v.map(([l, b]) => pt(l, b)),
            c
        )
    const hull = mix(p.dark, x > 290 ? 0x315177 : x > 192 ? 0x19595a : 0xa23928, p.light * 0.59),
        cream = mix(p.glass, p.sun, 0.51 * p.light)
    for (let i = 0; i < 10; i++)
        g.span(x - 40 * s + sin(i) * s * 6, y + i * s, s * (80 - i * 4), mix(p.dark, p.fog, 0.23 + 0.055 * i))
    shape(
        [
            [-63, 16],
            [-31, 12],
            [40, 12],
            [65, 15],
            [55, 2],
            [-42, 0],
            [-55, 4]
        ],
        p.ink
    )
    shape(
        [
            [-61, 14],
            [-31, 11],
            [43, 11],
            [61, 14],
            [54, 5],
            [-43, 4],
            [-55, 7]
        ],
        hull
    )
    g.path([pt(-62, 16), pt(-31, 13), pt(39, 13), pt(64, 16)], p.lit, 1.5 * s)
    g.line(...pt(-44, 3), ...pt(53, 3), mix(p.hot, p.ink, 0.31), 1.4 * s)
    for (let k = 0; k < 8; k++) g.oval(...pt(-38 + 11 * k, 8), 1.66 * s, 1.06 * s, cream)
    g.rect(...pt(-29, 24), 60 * s, 11 * s, cream)
    for (let i = 0; i < 7; i++) {
        const c = p.night && i % 3 ? p.gold : mix(p.shade, p.air, 0.47)
        g.rect(...pt(-26 + i * 8, 22), 6.14 * s, 6 * s, c)
        g.line(...pt(-25 + i * 8, 22), ...pt(-22 + i * 8, 18), p.glass, s * 0.49)
        if (p.night) g.glow(...pt(-23 + i * 8, 20), 11 * s, p.gold, 0.37)
    }
    g.rect(...pt(-32, 27), 65 * s, 2.62 * s, p.dark)
    g.rect(...pt(-31, 27), 63 * s, 1.09 * s, cream)
    g.rect(...pt(-25, 32), 3 * s, 5 * s, p.ink)
    for (const d of [-1, 1]) {
        g.line(...pt(d * 34, 12), ...pt(d * 34, 35), p.dark, 1.24 * s)
        g.line(...pt(d * 34, 26), ...pt(d * 52, 15), p.ink, 0.76 * s)
        for (let i = 0; i < 4; i++) g.line(...pt(d * (34 + 7 * i), 14), ...pt(d * (34 + 7 * i), 20), p.shade, s)
        g.line(...pt(d * 34, 20), ...pt(d * 55, 20), cream, 0.81 * s)
        for (let i = 0; i < 3; i++) {
            g.oval(...pt(d * (28 + i * 7), 11), 2.56 * s, 3.44 * s, p.ink)
            g.oval(...pt(d * (28 + i * 7), 11), 1.6 * s, 2.72 * s, p.stone)
        }
    }
    cable(g, ...pt(-34, 35), ...pt(34, 35), 5 * s, p.dark, s * 0.55)
    for (let i = -3; i <= 3; i++) {
        const t = 30 + 5 * ((i * 10) / 34) ** 2
        const [u, v] = pt(10 * i, t)
        g.rect(u, v, 0.81 * s, 2.86 * s, p.dark)
        g.oval(u, v + 2.41 * s, 1.43 * s, 1.46 * s, p.night ? p.sun : p.hot)
        if (p.night) g.glow(u, v + 2.6 * s, 7 * s, p.gold, 0.37)
    }
    g.animate('flag', ...pt(34, 34), 8 * s, p.hot)
}
function canalside(a: Artwork) {
    const { front: g, p, rng: r, horizon: y } = a
    for (const [x, k, s] of [
        [46, 14, 0.61],
        [119, 22, 0.6],
        [368, 15, 0.74],
        [477, 30, 0.69]
    ])
        mooredBarge(a, x, y + k, s)
    mooredBarge(a, 234, y + 43, 1.08)
    // Ironwork on the near parapet sits below the boats and their reflections.
    g.fade(0, 230, W, 26, p.shade, p.ink)
    for (let j = 0; j < 30; j++) g.line(j * 19, 231, j * 24 - 72, H, p.ink, 1.21)
    for (const v of [232, 241, 256]) g.rect(0, v, W, 1.12, p.ink)
    for (let j = -1; j < 18; j++) {
        const x = j * 32,
            y = 206
        g.rect(x, y, 3.02, 25, p.ink)
        g.rect(x, y, 0.96, 25, p.stone)
        for (const d of [1, -1]) {
            const curve: Point[] = []
            for (let k = 0; k < 33; k++) {
                const t = k * PI * 0.0625
                curve.push([x + 16 + d * (13 - k * 0.36) * cos(t), y + 12 + (11 - k * 0.28) * sin(t)])
            }
            g.path(curve, p.ink, 1.61)
            g.oval(x + 16 + d * 2, y + 12, 1.6, 2.1, p.stone)
        }
        if (j % 4 === 0) {
            metal(a, g, x - 3, 201, 8.24, 31, p.dark)
            g.oval(x + 1, 200, 3.6, 3.8, p.ink)
            g.oval(x, 199, 2.12, 1.72, p.stone)
        }
    }
    timber(a, g, 0, 202, W, 5, p.dark)
    g.span(0, 202, W, p.stone)
    g.rect(0, 226, W, 4, p.ink)
    g.rect(0, 226, W, 1, p.stone)
    for (const x of [34, 342, 454]) {
        post(a, g, x, 236, 101)
        g.oval(x, 235, 8, 1.41, p.dark)
        for (const d of [-1, 1]) {
            cable(g, x, 148, x + 19 * d, 158, 9, p.ink, 1.45)
            g.line(x + 19 * d, 158, x + 19 * d, 175, p.ink, 1.25)
            g.poly(
                [
                    [x + 11 * d, 174],
                    [x + 28 * d, 174],
                    [x + 24 * d, 182],
                    [x + 14 * d, 182]
                ],
                p.ink
            )
            tuft(g, r, x + 19 * d, 172, 7.41, leaves(a), d)
            for (let j = 0; j < 13; j++)
                g.oval(x + 19 * d + r.int(-7, 7), 172 + r.int(-4, 4), 1.17, 1.28, j % 3 ? p.hot : p.gold)
        }
    }
    for (const u of [0, 20, 384, 421, 481, 512]) {
        const step = r.int(13, 28)
        timber(a, g, u - 17, 218, 44, 27, mix(p.shade, 0x90442d, 0.51))
        g.rect(u - 19, 216, 48, 4, p.ink)
        tuft(g, r, u + 3, 215, step, leaves(a), -1)
        for (let j = 0; j < 27; j++)
            g.oval(
                u + 3 + r.int(-step, step),
                211 + r.int(-14, 7),
                r.int(1, 3),
                2,
                j % 3 ? p.hot : mix(p.stone, 0xdf5468, 0.68)
            )
    }
}
export function waterfront(a: Artwork) {
    if (a.is('canal-town')) canalside(a)
    else if (a.is('fishing-port')) fishingDock(a)
    else marina(a)
}

function trawler(a: Artwork, x: number, y: number, s: number, d: number, body: number) {
    const { p, front: g, rng: r } = a
    const pt = (k: number, l: number): Point => [x + k * d * s, y - l * s]
    const rod = (k: number, l: number, q: number, t: number, c: number, w = 1) =>
        g.line(...pt(k, l), ...pt(q, t), c, s * w)
    const shape = (v: Point[], c: number) =>
        g.poly(
            v.map(([l, b]) => pt(l, b)),
            c
        )
    const paint = mix(p.dark, body, 0.45 + 0.5 * p.light)
    const white = mix(p.glass, 0xffffe5, 0.71 * p.light),
        copper = mix(p.stone, p.hot, 0.65)
    const accent = mix(p.dark, 0xc83628, 0.45 + 0.39 * p.light)
    for (let i = 0; i < 125; i++) {
        const v = r.unit(),
            t = r.unit() - 0.5
        const c = mix(v < 0.2 ? p.dark : paint, p.fog, v * 0.5 + r.unit() * 0.52)
        g.rect(...pt(t * 121, -v * 29), s * r.int(4, 21), s * r.unit() * 2, c)
    }
    shape(
        [
            [-68, 23],
            [-26, 18],
            [35, 20],
            [74, 31],
            [66, 12],
            [51, 1],
            [-54, 0],
            [-65, 10]
        ],
        p.ink
    )
    shape(
        [
            [-66, 22],
            [-28, 17],
            [36, 19],
            [71, 29],
            [64, 14],
            [50, 5],
            [-54, 3],
            [-64, 11]
        ],
        paint
    )
    shape(
        [
            [-63, 12],
            [-32, 9],
            [31, 9],
            [63, 15],
            [52, 4],
            [-54, 3]
        ],
        mix(paint, p.dark, 0.31)
    )
    rod(-54, 3, 50, 4, accent, 2.61)
    rod(-66, 23, -26, 18, white, 2)
    rod(-26, 18, 35, 20, white, 2)
    rod(35, 20, 72, 31, white, 2)
    for (let i = 0; i < 7; i++) g.oval(...pt(-40 + i * 13, 12 + i * 0.15), 2.1 * s, 1.6 * s, p.dark)
    // Raked wheelhouse windows, visor, side door and radio.
    shape(
        [
            [-6, 20],
            [36, 21],
            [40, 49],
            [-5, 48]
        ],
        mix(white, p.shade, 0.34)
    )
    shape(
        [
            [18, 20],
            [38, 21],
            [43, 49],
            [18, 48]
        ],
        white
    )
    rod(-9, 49, 46, 50, paint, 3.77)
    rod(-9, 51, 46, 52, white, 1.2)
    rod(-5, 31, 40, 32, paint, 1.73)
    for (let j = 0; j < 5; j++) {
        const u = -2 + j * 8.5,
            k = j >= 3 ? 1.87 : 0
        const pane = p.night && j > 1 ? p.gold : mix(p.shade, p.sky, 0.35)
        shape(
            [
                [u, 46],
                [u + 7, 46],
                [u + 7 - k, 35],
                [u - k, 35]
            ],
            p.ink
        )
        shape(
            [
                [u + 0.8, 45],
                [u + 6.2, 45],
                [u + 6.2 - k, 37],
                [u + 0.8 - k, 37]
            ],
            pane
        )
        rod(u + 1.6, 44, u + 5 - k, 41, p.glass, 0.64)
    }
    rod(5, 21, 5, 33, p.dark, 5.48)
    rod(7.4, 23, 7.4, 30, p.glass, 0.69)
    g.ring(...pt(21, 27), 4.3 * s, p.ink, s * 2.13)
    g.ring(...pt(21, 27), 4 * s, accent, s * 1.86)
    for (let i = 0; i < 4; i++) {
        const th = PI * 0.5 * i + 0.4
        g.oval(...pt(21 + 4 * sin(th), 27 + 4 * cos(th)), s, s, white)
    }
    rod(3, 52, 3, 64, p.shade, 3.9)
    rod(5, 52, 5, 63, white)
    rod(27, 52, 30, 85, p.dark, 0.81)
    rod(31, 52, 39, 69, p.shade, 0.76)
    rod(16, 52, 16, 59, p.ink, 2)
    rod(11, 59, 22, 59, white, 3)
    rod(-19, 19, -19, 93, p.ink, 2.61)
    rod(-18.62, 21, -18.62, 92, white, 0.88)
    rod(-35, 70, -6, 70, paint, 2.23)
    rod(-25, 85, -13, 85, white, 1.68)
    for (let i = 0; i < 5; i++) {
        rod(-31 + i * 5, 70, -31 + i * 5, 66, p.dark, 0.8)
        g.oval(...pt(-31 + i * 5, 65.42), 1.34 * s, 2.08 * s, p.night ? p.gold : p.glass)
        if (p.night) g.glow(...pt(-31 + i * 5, 65.42), 8 * s, p.gold, 0.5)
    }
    for (const [u, h] of [
        [-60, 24],
        [32, 52],
        [70, 30]
    ])
        cable(g, ...pt(-19, 91), ...pt(u, h), 4 * s, p.ink, 0.72 * s)
    rod(-19, 28, -61, 64, paint, 3.15)
    rod(-19, 29, -61, 65, white, 0.88)
    rod(-61, 63, -18, 82, p.shade, 0.84)
    rod(-60, 64, -60, 35, p.ink, 0.81)
    g.oval(...pt(-60, 34), 1.48 * s, 2.5 * s, p.dark)
    for (let i = 0; i < 7; i++) {
        const u = -54 + 5 * i
        g.oval(...pt(u, 26 + (i % 2) * 5), 5 * s, 6 * s, i % 2 ? copper : mix(paint, p.glass, 0.34))
        g.oval(...pt(u - 1, 28 + (i % 2) * 5), 1.57 * s, 1.75 * s, white)
    }
    for (let j = 0; j < 12; j++) {
        const u = -63 + j * 11,
            b = j < 9 ? 20 : 20 + (j - 8) * 2.46
        rod(u, b, u, b + 7, p.shade, 1.07)
        if (j < 11) rod(u, b + 7, u + 11, b + 7 + (j > 7 ? 2.46 : 0), white, 0.88)
        if (j % 3 === 0) {
            rod(u, b + 4, u + 3, 14, p.dark, 0.92)
            g.ring(...pt(u + 3, 10), 4.32 * s, p.ink, 2.8 * s)
            g.ring(...pt(u + 3, 10), 3.97 * s, p.shade, 1.27 * s)
        }
    }
    if (s > 0.45) g.animate('flag', ...pt(-19, 93), 11 * s, accent)
    g.oval(...pt(55, 20), 3.37 * s, 2.09 * s, p.dark)
}
function basket(a: Artwork, x: number, y: number, w: number, paint: number, stacked = false) {
    const { front: g, p } = a
    const c = mix(p.shade, paint, 0.39 + 0.51 * p.light),
        side = mix(c, p.ink, 0.53)
    const h = w * 0.52
    if (!stacked) g.oval(x, y, w * 0.59, h * 0.14, mix(p.ink, p.shade, 0.34))
    g.poly(
        [
            [x - w * 0.54, y - h],
            [x + w * 0.33, y - h * 0.91],
            [x + w * 0.56, y - h * 1.26],
            [x + w * 0.5, y - h * 0.21],
            [x + w * 0.27, y],
            [x - w * 0.48, y - h * 0.09]
        ],
        side
    )
    g.poly(
        [
            [x - w * 0.54, y - h],
            [x + w * 0.33, y - h * 0.91],
            [x + w * 0.27, y],
            [x - w * 0.48, y - h * 0.09]
        ],
        c
    )
    g.poly(
        [
            [x - w * 0.54, y - h],
            [x - w * 0.29, y - h * 1.34],
            [x + w * 0.56, y - h * 1.26],
            [x + w * 0.33, y - h * 0.91]
        ],
        p.dark
    )
    for (let i = 0; i < 10; i++) {
        const x0 = x + w * (i * 0.079 - 0.48)
        g.line(x0, y - h * 0.79 + i * 0.15, x0 + w * (5 - i) * 0.012, y - h * 0.22 + i * 0.23, side, w * 0.041)
        g.line(
            x0 - 0.33,
            y - h * 0.79 + i * 0.15,
            x0 + w * (5 - i) * 0.012 - 0.35,
            y - h * 0.22 + i * 0.23,
            mix(c, p.lit, 0.52),
            0.6
        )
    }
    for (let j = 0; j < 4; j++)
        g.line(x - w * 0.49, y - h * (0.21 + j * 0.17), x + w * 0.29, y - h * (0.11 + j * 0.17), c, 0.9)
    g.path(
        [
            [x - w * 0.55, y - h],
            [x - w * 0.29, y - h * 1.34],
            [x + w * 0.56, y - h * 1.26],
            [x + w * 0.33, y - h * 0.91],
            [x - w * 0.55, y - h]
        ],
        mix(c, p.glass, 0.29),
        w * 0.053
    )
}
function fishingDock(a: Artwork) {
    const { front: g, p, horizon: y, rng: r } = a
    for (let k = 0; k < 6; k++)
        trawler(
            a,
            12 + k * 103,
            y + 7 + r.int(1, 11),
            r.unit() * 0.26 + 0.16,
            k % 2 ? 1 : -1,
            k % 3 ? 0xad4431 : 0x30485f
        )
    trawler(a, 94, y + 41, 0.68, -1, 0x1b8691)
    trawler(a, 406, y + 34, 0.61, 1, 0xb55337)
    const center = 242,
        v = y + 59
    trawler(a, center, v, 1.02, 1, 0x176587)
    for (let i = 0; i < 3; i++) cable(g, center - 60 + i * 55, v - 19 - i, 104 + i * 159, 208, 11 + i * 3, p.dark, 1.53)
    for (let i = 0; i < 2; i++)
        cable(g, center - 60 + i * 110, v - 18 - i, 104 + i * 318, 208, 11 + i * 3, p.stone, 0.58)
    for (let i = 0; i < 7; i++) g.oval(333 + i * 16, v - 3 + sin(i) * 3, 2.89, 2.33, i % 3 ? p.hot : p.glass)
    g.fade(0, 218, W, 38, p.stone, p.shade)
    for (let i = 0; i < 19; i++) g.line(i * 32, 219, i * 48 - 128, 256, mix(p.stone, p.dark, 0.43), 0.71)
    g.flecks(r, 0, 219, W, 37, 900, p.ink, 0.54, 4)
    g.rect(0, 218, W, 2, p.glass)
    for (let k = 0; k < 4; k++) mooring(a, g, 104 + k * 159, 228, 25, 10)
    for (const u of [109, 388]) {
        for (let j = 0; j < 17; j++)
            g.oval(
                u + r.int(-35, 33),
                229 + r.int(-5, 6),
                r.int(6, 18),
                r.int(5, 13),
                mix(p.dark, 0x11695c, p.light * 0.68)
            )
        for (let j = 0; j < 26; j++) {
            const x = u + (j - 13) * 2.68
            const k = abs(j - 13) / 13,
                v = 214 + 12 * k * k - 4 * sin(j * 0.93)
            g.line(x - 10, v, x + 10 * (1 - k), 241, mix(p.stone, 0x55bd92, 0.47), 0.57)
            g.line(x + 11, v, x - 9 * (1 - k), 241, p.dark, 0.78)
            if (j % 4 === 0) {
                g.oval(x, 215 + 4 * sin(j), 5, 5.8, mix(p.hot, 0xf25130, 0.62))
                g.oval(x - 1, 213 + 4 * sin(j), 1.39, 1.33, p.gold)
            }
        }
    }
    for (const [x, y0, w, c] of [
        [35, 229, 39, 0x377e9a],
        [35, 211, 37, 0xe89933],
        [188, 246, 46, 0xda7432],
        [188, 224, 43, 0x338a8d],
        [139, 253, 51, 0x3a617e],
        [331, 252, 45, 0xe6b33f],
        [332, 231, 42, 0x468986],
        [465, 238, 47, 0x325476]
    ])
        basket(a, x, y0, w, c, y0 < 226 || x === 332)
    for (const k of [81, 438]) {
        metal(a, g, k, 63, 4, 161, p.shade)
        metal(a, g, k - 3, 203, 9, 21, p.dark)
        g.line(k, 62, k + 22, 59, p.dark, 3)
        g.oval(k + 20, 63, 6, 5, p.dark)
        g.oval(k + 20, 65, 5, 1.42, p.night ? p.sun : p.glass)
        if (p.night) g.glow(k + 20, 69, 37, p.gold, 0.55)
        cable(g, k, 76, k + (k < 200 ? -107 : 119), 52, 21, p.ink, 1.13)
        cable(g, k, 97, k + (k < 200 ? -91 : 91), 103, 15, p.dark, 0.8)
    }
}

function tiedStern(a: Artwork, x: number, y: number, s: number, col: number) {
    const { front: g, p, rng: r } = a
    const pt = (i: number, j: number): Point => [x + i * s, y - j * s]
    const line = (i: number, j: number, u: number, v: number, c: number, w = 1) =>
        g.line(...pt(i, j), ...pt(u, v), c, w * s)
    const poly = (v: Point[], c: number) =>
        g.poly(
            v.map(([l, b]) => pt(l, b)),
            c
        )
    const hull = mix(p.shade, col, 0.21 + p.light * 0.72)
    const chrome = mix(p.glass, p.sun, 0.73 * p.light),
        blue = mix(p.dark, p.sky, 0.36)
    for (let j = 0; j < 92; j++) {
        const f = r.unit()
        g.rect(
            ...pt(r.int(-33, 30) - f * 8, -f * 32),
            r.int(5, 15) * s,
            0.82 * s,
            mix(j % 3 ? hull : blue, p.air, r.unit() * 0.29 + 0.53 * f)
        )
    }
    poly(
        [
            [-47, 42],
            [-16, 49],
            [22, 45],
            [43, 40],
            [31, 6],
            [-14, 0],
            [-33, 5]
        ],
        blue
    )
    poly(
        [
            [-48, 42],
            [-16, 47],
            [21, 44],
            [43, 41],
            [32, 9],
            [-12, 5],
            [-34, 8]
        ],
        hull
    )
    poly(
        [
            [-47, 41],
            [-21, 36],
            [-4, 36],
            [43, 40],
            [28, 49],
            [-18, 49]
        ],
        p.stone
    )
    poly(
        [
            [-47, 41],
            [-21, 36],
            [-16, 6],
            [-35, 8]
        ],
        mix(hull, p.dark, 0.37)
    )
    line(-43, 31, -19, 27, blue, 2.66)
    line(-19, 27, 39, 31, blue, 2.66)
    line(-19, 25, 39, 29, p.lit, 0.97)
    for (let i = -1; i < 4; i++) g.oval(...pt(i * 10 + 2, 18 + i), 2.84 * s, 1.9 * s, blue)
    line(-8, 48, -8, 190, p.dark, 2.42)
    line(-9, 46, -9, 190, chrome, 1.18)
    line(-28, 131, 12, 132, p.shade, 1.39)
    line(-23, 168, 8, 168, p.stone, 1.25)
    for (const d of [-1, 1]) {
        line(-8, 188, -8 + 15 * d, 168, p.dark, 0.72)
        line(-8 + 15 * d, 168, -8 + 20 * d, 132, p.dark, 0.68)
        line(-8 + 20 * d, 132, 35 * d, 48, p.dark, 0.69)
        line(-8, 181, 41 * d, 40, chrome, 0.63)
    }
    line(-9, 83, 35, 82, blue, 4.81)
    line(-8, 86, 33, 85, chrome, 1.63)
    line(-7, 147, 32, 84, p.dark, 0.96)
    line(-8, 110, 21, 85, p.shade, 0.49)
    for (let k = 0; k < 6; k++) line(-4 + 6 * k, 86, -3 + 6 * k, 82, p.stone, 0.62)
    // Bimini and curved steel railing.
    for (const d of [-1, 1]) {
        line(d * 26, 44, d * 25, 69, p.dark, 1.65)
        line(d * 26, 44, d * 25, 69, chrome, 0.67)
        line(d * 36, 44, d * 24, 69, p.shade, 1.22)
    }
    poly(
        [
            [-32, 65],
            [-23, 74],
            [21, 74],
            [34, 66],
            [26, 63],
            [-21, 62]
        ],
        blue
    )
    line(-32, 65, 34, 66, chrome, 1.08)
    line(-23, 73, 21, 73, p.stone, 1.43)
    for (let i = -2; i <= 2; i++) {
        const u = i * 19.7,
            t = 37 + abs(i) * 1.67
        line(u, t, u, t + 11, p.dark, 1.4)
        line(u - 0.34, t, u - 0.34, t + 11, chrome, 0.85)
        if (i < 2) line(u, t + 11, u + 19.7, 48 + abs(i + 1) * 1.67, chrome, 1.39)
        if (i !== 0) g.oval(...pt(u * 0.83, 31 + abs(i)), 1.78 * s, 4.77 * s, p.glass)
    }
    for (const k of [-7, 7]) {
        line(k, 3, k, 42, p.dark, 2.3)
        line(k, 4, k, 42, chrome, 1.19)
    }
    for (let i = 0; i < 5; i++) line(-7, 6 + i * 7, 7, 6 + i * 7, p.glass, 1.35)
    g.ring(...pt(21, 44), 7 * s, p.dark, 3.7 * s)
    g.ring(...pt(21, 44), 6.88 * s, mix(0xe64e2d, p.hot, 0.42), 3.01 * s)
    for (let i = 0; i < 4; i++)
        g.oval(...pt(21 + 6.7 * sin(i * 1.57), 44 + 6.7 * cos(i * 1.57)), 1.96 * s, 1.98 * s, chrome)
    if (s > 0.73) g.animate('flag', ...pt(-8, 189), 14 * s, p.hot)
}
function marina(a: Artwork) {
    const { front: g, rng: r, horizon: y, p } = a
    for (let i = 0; i < 15; i++)
        yacht(a, g, i * 38 + r.int(-5, 5), y + r.int(4, 16), r.int(28, 46), true, i % 3 ? p.glass : p.dark)
    for (let i = 0; i < 4; i++) tiedStern(a, 46 + i * 144, y + 32 + r.int(0, 5), 0.41 + i * 0.03, p.glass)
    tiedStern(a, 83, y + 76, 0.96, 0xa2d3d4)
    tiedStern(a, 356, y + 72, 0.9, 0xfdf5d1)
    yacht(a, g, 165, y + 44, 68, true, p.glass)
    const v = y + 27
    const at = (u: number, t: number): Point => [251 + (u - 3) * ((t - y) / 27), t]
    g.poly([at(-20, v), at(20, v), at(20, H), at(-20, H)], p.ink)
    for (let n = 0; n < 22; n++) {
        const depth = 1 / (1 - n * 0.045),
            top = y + 27 * depth
        if (top >= H) break
        const bot = y + 27 / (1 - (n + 1) * 0.045),
            scale = (top - y) / 27
        const wood = mix(p.shade, p.lit, 0.27 + r.unit() * 0.22)
        g.poly([at(-19, top), at(19, top), at(19, bot - 0.43 * scale), at(-19, bot - 0.43 * scale)], wood)
        g.line(...at(-19, top), ...at(19, top), mix(wood, p.glass, 0.42), 0.38 * scale)
        for (let j = 0; j < 6; j++) {
            const u = r.int(-19, 9),
                t = top + 0.33 * scale + r.unit() * (bot - top - 0.61 * scale)
            g.line(...at(u, t), ...at(u + r.int(1, 10), t), mix(wood, j % 2 ? p.dark : p.gold, 0.29), 0.21 * scale)
        }
        for (const d of [-1, 1]) g.oval(...at(d * 16, (top + bot) * 0.5), 0.41 * scale, 0.18 * scale, p.ink)
    }
    for (const d of [-1, 1]) {
        g.line(...at(d * 18, v), ...at(d * 18, H), p.stone, 1.5)
        for (let n = 0; n < 4; n++) {
            const s = 1 / (1 - n * 0.23),
                [x, b] = at(d * 16, y + s * 27)
            const h = (n === 3 ? 10 : 14) * s
            g.oval(x, b, 4.04 * s, 1.25 * s, p.ink)
            metal(a, g, x - s * 1.47, b - h, 3.16 * s, h, p.shade)
            g.rect(x - 1.42 * s, b - h * 0.89, 3 * s, s * 3.33, p.night ? p.sun : p.glass)
            g.oval(x, b - h, 1.96 * s, 0.53 * s, p.glass)
            if (p.night) g.glow(x, b - h * 0.78, s * 8, p.gold, 0.52)
            if (n === 2 || n === 3) {
                const u = d < 0 ? (n === 3 ? 110 : 182) : n === 3 ? 327 : 320
                const t = d < 0 ? (n === 3 ? y + 38 : y + 34) : y + 28
                cable(g, x, b - h * 0.3, u, t, 9.8, p.dark, 0.74 * s)
                cable(g, x - 0.3, b - h * 0.3 - 0.48, u, t - 0.5, 9.8, mix(p.stone, p.gold, 0.28), 0.32 * s)
                g.rect(x - 1.67 * s, b - h * 0.37, 3.65 * s, 1.2 * s, p.ink)
            }
        }
    }
}
