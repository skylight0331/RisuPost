import { type Artwork, type Layer, type Point, W, H, mix, PI, sin, cos, max, round, abs } from './paints'
import { blades, tuft, leaves, pine, broadleaf, path, lawn } from './grove'
import { timber, metal } from './surface'

export function mill(a: Artwork, g: Layer, x: number, y: number, h: number, modern = false) {
    const { p, rng: r } = a,
        top = y - h
    const white = mix(p.glass, p.sun, 0.74 * p.light)
    const wood = mix(p.dark, 0x60362d, p.light * 0.77)
    if (modern) {
        const w = h * 0.033
        g.poly(
            [
                [x - w, y],
                [x + w, y],
                [x + w * 0.42, top],
                [x - w * 0.43, top]
            ],
            white
        )
        g.poly(
            [
                [x + w * 0.29, y],
                [x + w, y],
                [x + w * 0.42, top],
                [x, top]
            ],
            mix(p.stone, p.fog, 0.71)
        )
        g.line(x - w * 0.63, y, x - w * 0.21, top, white, 0.61)
        for (let i = 0; i < 3; i++)
            g.rect(x - w * 0.88, y - h * (0.22 + i * 0.042), w * 1.72, h * 0.022, mix(p.hot, p.shade, 0.51))
        g.oval(x, top, w * 1.64, w * 0.72, white)
        g.rect(x - 1, top - w * 1.2, w * 0.91, w * 0.64, p.hot)
        g.animate('light', x, top - w, 1, p.hot)
    } else {
        const body = mix(p.shade, 0x9a6850, 0.37 + p.light * 0.43)
        const slate = mix(p.dark, 0x32555d, p.light * 0.53)
        const width = h * 0.294
        const radius = (t: number) => width * (0.57 + 0.43 * t)
        for (let j = 0; j < h; j++) {
            const t = j / h,
                v = top + j,
                w = radius(t)
            for (let k = 0; k < 16; k++) {
                const u = k / 16
                const c = mix(body, p.ink, 0.15 + u * u * 0.72 + 0.046 * r.unit())
                const side = k < 3 ? mix(c, p.lit, 0.32) : k === 15 ? mix(c, p.fog, 0.27) : c
                g.span(x + (u * 2 - 1) * w, v, w * 0.129, side)
            }
            if (j % 3 === 1) g.rect(x - w, v, w * 2, 0.44, mix(p.shade, body, 0.46))
            const freq = w * 0.32
            for (let k = -3; k <= 2; k++) {
                const u = x + k * freq + (j % 6 > 2 ? freq * 0.31 : 0)
                if (j % 3 === 0) g.rect(u, v, 0.43, 2.4, mix(body, p.ink, 0.61))
                if (r.unit() > 0.84) g.rect(u, v, r.int(1, 4), 0.68, mix(body, k < 0 ? p.lit : p.dark, 0.34))
            }
        }
        g.oval(x, top + 1, width * 0.74, h * 0.154, slate)
        for (let j = 0; j < 5; j++) {
            const w = width * (0.69 - 0.045 * j)
            g.line(x - w, top - j * 2, x + w, top - j * 2, mix(slate, p.fog, 0.29), 0.7)
        }
        g.poly(
            [
                [x - width * 0.77, top],
                [x - 4, top - h * 0.18],
                [x + 5, top - h * 0.18],
                [x + width * 0.77, top]
            ],
            slate
        )
        g.line(x - width * 0.77, top, x - 3, top - h * 0.18, p.stone, 1.11)
        g.line(x - width * 0.78, top, x + width * 0.78, top, wood, 2.48)
        const rw = h * 0.041
        for (const d of [-1, 1]) {
            for (const t of [0.24, 0.51, 0.84]) {
                const u = x + d * radius(t) * 0.52,
                    v = top + h * t
                g.rect(u - rw - 1, v - rw, 2 * rw + 2, rw * 3.06, wood)
                g.rect(u - rw, v - rw, 2 * rw, rw * 2.67, p.night ? p.gold : p.dark)
                g.rect(u - rw, v - rw, 2 * rw, rw * 0.92, p.night ? p.sun : p.fog)
                g.rect(u - 0.34, v - rw, 0.65, rw * 2.62, white)
                g.span(u - rw - 1, v + rw * 1.68, 2 * rw + 2, white)
                if (p.night) g.glow(u, v, rw * 3.6, p.gold, 0.34)
            }
        }
        const mid = top + h * 0.69
        g.rect(x - width * 1.18, mid, 2.36 * width, h * 0.061, p.ink)
        g.rect(x - width * 1.18, mid, 2.36 * width, h * 0.028, mix(wood, p.lit, 0.51))
        for (let j = -5; j <= 5; j++) {
            const u = x + width * j * 0.226
            g.line(u, mid - h * 0.116, u, mid, wood, 1.26)
            g.line(u + 0.51, mid - h * 0.116, u + 0.51, mid, white, 0.58)
            if (j % 2 === 0) g.line(u, mid + 2, x + (u - x) * 0.67, mid + h * 0.169, wood, 1.64)
        }
        for (let j = 1; j <= 2; j++)
            g.line(x - width * 1.18, mid - h * 0.054 * j, x + width * 1.18, mid - h * 0.054 * j, white, 0.84)
        const door = h * 0.083
        timber(a, g, x - door, y - h * 0.19, 2 * door, h * 0.19, p.dark)
        g.rect(x - door - 1, y - h * 0.19, door * 2 + 2, 1.16, white)
        g.rect(x - door, y - h * 0.19, 0.81, h * 0.19, white)
        g.rect(x + door, y - h * 0.19, 0.81, h * 0.19, white)
        g.line(x - door, y - 2, x + door, y - h * 0.185, p.stone, 1.4)
        g.oval(x + 2.38, y - h * 0.073, 0.72, 0.7, p.gold)
        g.line(x + width * 0.57, top - 1, x + width * 1.56, y - h * 0.25, wood, 1.64)
        g.line(x + width * 0.73, mid, x + width * 1.56, y - h * 0.25, wood, 1.27)
        g.ring(x + width * 1.56, y - h * 0.25, h * 0.044, p.dark, 1.04)
    }
    g.animate('windmill', x, top, h * (modern ? 0.53 : 0.69), white, modern ? 3 : 4)
}
function barn(a: Artwork, x: number, b: number, s: number) {
    const { p, back: g } = a
    const wood = mix(p.dark, 0xaf412c, 0.2 + p.light * 0.65)
    const roof = mix(p.shade, 0x444d5b, 0.58),
        cream = mix(p.glass, p.sun, p.light * 0.72)
    const pt = (u: number, y: number): Point => [x + u * s, b - y * s]
    const line = (u: number, y: number, v: number, t: number, c: number, w = 1) =>
        g.line(...pt(u, y), ...pt(v, t), c, s * w)
    const poly = (pts: Point[], c: number) =>
        g.poly(
            pts.map(([u, v]) => pt(u, v)),
            c
        )
    poly(
        [
            [-38, 0],
            [-38, 38],
            [-26, 61],
            [0, 75],
            [30, 59],
            [37, 39],
            [37, 0]
        ],
        wood
    )
    poly(
        [
            [37, 0],
            [37, 39],
            [79, 41],
            [79, 7]
        ],
        mix(wood, p.dark, 0.53)
    )
    for (let i = -9; i < 10; i++) {
        const h = 73 - abs(i) * 2.2 - (abs(i) > 6 ? (abs(i) - 6) * 4.7 : 0)
        line(i * 4, 1, i * 4, h, mix(wood, i % 2 ? p.dark : p.lit, 0.22), 0.91)
    }
    for (let i = 0; i < 12; i++) line(39 + i * 3.3, 1 + i * 0.48, 39 + i * 3.3, 40, p.dark, 0.85)
    for (const u of [44, 56, 68]) {
        g.rect(...pt(u, 31), 7 * s, 11 * s, p.dark)
        g.rect(...pt(u + 0.6, 30), 5.8 * s, 8.6 * s, p.night ? p.gold : p.fog)
        line(u, 26, u + 7, 26, p.shade, 0.81)
        line(u + 3, 31, u + 3, 20, cream, 0.61)
    }
    poly(
        [
            [0, 75],
            [43, 72],
            [72, 57],
            [30, 59]
        ],
        mix(roof, p.fog, 0.44)
    )
    poly(
        [
            [30, 59],
            [72, 57],
            [85, 40],
            [42, 38]
        ],
        roof
    )
    for (let i = 0; i < 7; i++) {
        line(1 + 6 * i, 75 - i * 0.41, 30 + 6 * i, 59 - i * 0.31, p.stone, 0.92)
        line(30 + 6 * i, 59 - i * 0.31, 42 + 6 * i, 38 + i * 0.28, p.dark, 0.73)
    }
    g.path([pt(-42, 37), pt(-27, 62), pt(0, 76), pt(30, 60), pt(42, 37)], p.dark, s * 4.74)
    g.path([pt(-42, 37), pt(-27, 62), pt(0, 76), pt(30, 60), pt(42, 37)], cream, s * 2.21)
    for (let j = 0; j < 57; j++) {
        const k = -34 + ((j * 19) % 68)
        const h = 1 + ((j * 23) % 45)
        line(k, h, k, h + 1 + (j % 5), mix(wood, j % 3 ? p.lit : p.dark, 0.37), 0.56)
    }
    for (const u of [-37, -19, 0, 19, 36]) line(u, 0, u, 37, cream, 1.71)
    line(-38, 37, 37, 37, cream, 2.1)
    for (const d of [-1, 1]) {
        const u = d === 1 ? 1 : -17.5
        g.rect(...pt(u, 33), 16 * s, 32 * s, mix(wood, p.ink, 0.46))
        line(u, 2, u + 16, 32, cream, 1.36)
        line(u, 32, u + 16, 2, cream, 1.36)
    }
    for (const u of [-2, 2]) g.oval(...pt(u, 17), 1.14 * s, 1.2 * s, p.ink)
    for (const u of [-17, 12]) for (const y0 of [5, 28]) line(u, y0, u + 5, y0, p.dark, 1.28)
    g.rect(...pt(-10, 58), 20 * s, 15 * s, cream)
    g.rect(...pt(-8.5, 56.5), 17 * s, 12 * s, p.night ? p.gold : p.dark)
    line(0, 56, 0, 43, cream, 1.2)
    line(-8, 50, 8, 50, cream, 1.27)
    if (p.night) g.glow(...pt(0, 50), 24 * s, p.gold, 0.41)
    g.oval(...pt(-13, 1), 34 * s, 2.1 * s, mix(p.dark, wood, 0.43))
    line(-36, 1, 36, 1, p.dark, 1.23)
}
function silo(a: Artwork, x: number, y: number, h: number) {
    const { back: g, p } = a
    const w = h * 0.147
    const white = mix(p.fog, p.glass, 0.73)
    g.oval(x, y - h, w, h * 0.131, p.shade)
    g.oval(x - 2, y - h, w * 0.86, h * 0.119, mix(p.stone, p.lit, 0.28))
    metal(a, g, x - w, y - h, w * 2, h, white, 5)
    for (let j = 0; j < 13; j++) {
        const v = y - h + j * h * 0.076
        g.line(x - w, v, x + w, v, mix(p.fog, p.shade, 0.5), 0.58)
        g.line(x + w * 0.16, v, x + w * 0.48, v, p.dark, 0.61)
    }
    g.rect(x - 1, y - h * 1.153, 4, 3, p.shade)
    g.line(x + w * 0.16, y - h, x + w * 0.16, y, p.dark, 0.73)
    g.line(x + w * 0.48, y - h, x + w * 0.48, y, p.dark, 0.73)
}

function hay(a: Artwork, x: number, y: number, w: number) {
    const { front: g, p, rng: r } = a,
        h = w * 0.76
    const gold = mix(p.stone, 0xe6a242, 0.36 + p.light * 0.61)
    const dark = mix(gold, p.dark, 0.49)
    g.oval(x + w * 0.28, y + 2, w * 0.92, h * 0.18, mix(p.ink, dark, 0.55))
    g.rect(x - w * 0.41, y - h, w * 0.8, h, dark)
    g.oval(x + w * 0.42, y - h * 0.5, h * 0.39, h * 0.5, mix(gold, p.shade, 0.46))
    for (let n = 0; n < 7; n++) {
        const t = n / 7
        g.line(x - 0.36 * w, y - h + h * t, x + 0.43 * w, y - h + h * t, mix(gold, p.dark, t * 0.37), h / 7)
    }
    for (let j = 0; j < 45; j++) {
        const u = x + w * (r.unit() * 0.55 - 0.31),
            v = y - r.unit() * h
        g.line(u, v, u + r.unit() * w * 0.26, v + 1.26 * r.unit(), r.one([p.lit, p.stone, dark]), 0.54)
    }
    for (const u of [x - w * 0.28, x + w * 0.28]) g.rect(u, y - h, 1.23, h, mix(gold, p.dark, 0.63))
    g.oval(x - w * 0.39, y - h * 0.5, h * 0.41, h * 0.51, gold)
    const coil: Point[] = []
    for (let i = 0; i < 89; i++) {
        const t = i * 0.32,
            len = h * (0.12 + i * 0.0041)
        coil.push([x - w * 0.39 + len * 0.8 * cos(t), y - h * 0.5 + len * sin(t)])
    }
    g.path(coil, mix(gold, dark, 0.59), 0.78)
}
function fence(a: Artwork, x: number, y: number, step: number, n: number, scale: number) {
    const { p, front: g } = a
    const wood = mix(p.stone, 0x975a37, p.light * 0.69)
    for (let j = 0; j < n; j++) {
        const s = scale * (0.71 + 0.09 * j),
            v = y + 2.41 * j,
            u = x + j * step,
            h = 35 * s
        if (j < n - 1)
            for (const t of [0.42, 0.79]) {
                g.line(u, v - t * h, u + step, v + 2.41 - t * (h + 3.15 * scale), p.dark, 5 * s)
                g.line(u, v - t * h, u + step, v + 2.41 - t * (h + 3.15 * scale), wood, 3.87 * s)
                g.line(u, v - t * h, u + step, v + 2.41 - t * (h + 3.15 * scale), p.lit, 0.71 * s)
            }
        timber(a, g, u - 3 * s, v - h, 7 * s, h, wood)
        g.poly(
            [
                [u - 3 * s, v - h],
                [u, v - h - 3 * s],
                [u + 4 * s, v - h]
            ],
            p.lit
        )
        for (const d of [0.37, 0.75]) g.oval(u, v - d * h, 0.78 * s, 0.86 * s, p.ink)
        blades(g, a.rng, u, v, 7 * s, leaves(a), 0.61)
    }
}
function paddies(a: Artwork) {
    const { back: g, front: f, rng: r, horizon: y, p } = a
    const green = leaves(a, 0x8db035)
    const rice = [green[1], green[2], green[3], mix(green[3], 0xdaef56, 0.34 * p.light), green[4]]
    const light = mix(p.glass, p.air, 0.52),
        water = mix(p.shade, 0x488689, 0.53 * p.light)
    const soil = mix(p.shade, 0x895c29, 0.43)
    const start = y + 7
    g.fade(0, y + 2, W, H - y, light, water)
    // Shallow flooded terraces reflect the hills until the first bank.
    for (let v = y + 1; v < H; v++) {
        for (let x = 0; x < W;) {
            const w = r.int(2, 11),
                t = (v - y) / (H - y)
            const c = g.at(x + r.int(-2, 1), y - max(1, round(t * 99) + r.int(-3, 3)))
            g.span(x, v, w, mix(c || light, mix(light, water, t), 0.39 + r.unit() * 0.41))
            x += w
        }
    }
    a.surface = g.pixels.slice(y * W, H * W)
    g.animate('water', a.sunX, y, H - y, p.sun, W)
    const path = (u: number, v: number) => 232 + u * (v - y) * 0.91
    for (let k = 0; k < 5; k++) {
        const v = start + [1, 7, 17, 40, 87][k]
        const s = 0.38 + 0.13 * k * k
        const c = k < 2 ? rice[1] : green[1]
        for (let x = 0; x < W; x++) {
            const t = v + 4 * sin(x * 0.013 + k) * s + x * (k === 2 ? 0.044 : k % 2 ? -0.021 : 0.009)
            f.rect(x, t, 1, 5 * s, c)
            f.rect(x, t, 1, 2 * s, r.unit() > 0.81 ? rice[2] : green[2])
            if (x % 4 === 0) blades(f, r, x, t + 1, s * (0.9 + r.unit() * 3), rice, -0.51)
        }
    }
    for (let v = y + 9; v < H;) {
        const t = (v - y) / (H - y),
            s = 1 + 5 * t
        const stride = max(2, (v - y) * 0.188)
        const low = 1 + 2 * t
        const n = round(W / stride) + 1
        for (let i = 0; i <= n; i++) {
            const x = path(0, v) + (i - round(n * 0.5)) * stride
            const u = x + r.unit() * 0.66 * s,
                b = v + r.unit() * low
            const size = (1 + r.unit()) * s * 1.28
            for (let k = 0; k < 3; k++)
                f.line(u, b, u + (k - 1) * size * 0.48, b + size * 0.41, mix(soil, water, 0.51), 0.51)
            blades(f, r, u, b, size, rice, sin(x * 0.11) * 0.31)
        }
        v += max(2.51, (v - y) * 0.151)
    }
    for (const d of [-2.62, 0.74]) {
        for (let v = y + 9; v < H; v++) {
            const u = path(d, v),
                width = (v - y) * 0.219
            f.span(u, v, width, soil)
            f.span(u, v, width * 0.87, green[2])
            const w = r.unit() * width * 0.59
            f.span(u + w * 0.52, v, 1 + w, r.unit() > 0.46 ? green[3] : green[1])
            blades(f, r, u + width * 0.8, v, 1 + r.unit() * width * 0.41, rice, -0.87)
        }
    }
    silo(a, 116, y + 7, 35)
    barn(a, 147, y + 7, 0.41)
    for (let i = 0; i < 10; i++) pine(a, g, 329 + i * 8, y + 4, r.int(19, 35), p.shade)
    for (const x of [204, 308, 435]) {
        const h = (x - 175) * 0.12 + 21
        f.rect(x, y + 2 - h, 1.63, h, p.shade)
        f.line(x - 4, y + 4 - h, x + 5, y + 4 - h, p.dark, 0.77)
        for (const u of [x - 3, x + 3]) f.rect(u, y + 1 - h, 1.04, 2.82, p.stone)
    }
    for (const [u, v] of [
        [204, 308],
        [308, 435]
    ])
        for (let k = -1; k <= 1; k += 2) {
            const line: Point[] = []
            for (let j = 0; j <= 15; j++) {
                const t = j / 15,
                    x = u + (v - u) * t
                line.push([x + k * 3, y - 19 - (x - 175) * 0.12 + sin(t * PI) * (9 + k)])
            }
            f.path(line, p.shade, 0.53)
        }
    for (let j = 0; j < 68; j++) blades(f, r, r.int(0, W), r.int(248, 263), r.int(9, 24), green, 0.77)
}
export function countryside(a: Artwork) {
    const { back: g, p, front: f, rng: r, horizon: y } = a
    const crops = a.is('farm'),
        turbine = a.is('wind-farm')
    for (let x = 0; x < W; x += 6) tuft(g, r, x, y + 2, r.int(4, 14), leaves(a), -1)
    if (a.is('rice-paddy')) return paddies(a)
    const c = leaves(a, crops ? 0xb59542 : 0x80a240)
    lawn(a, g, y + 4, 0, H - y, c)
    if (turbine) {
        for (let k = 0; k < 8; k++) {
            const u = 19 + k * 71,
                b = y + 9 + sin(k * 0.82) * 4
            const h = 42 + 19 * sin(k * 0.63)
            mill(a, g, u, b, h, true)
        }
        mill(a, g, 297, y + 31, 112, true)
        mill(a, g, 97, y + 21, 85, true)
        path(a, g, 318, y + 24, 53, -103)
    } else if (crops) {
        broadleaf(a, g, 376, y + 11, 84, leaves(a, 0x647636), 14)
        path(a, g, 255, y + 14, 64, -78)
        silo(a, 185, y + 8, 89)
        silo(a, 150, y + 8, 65)
        barn(a, 248, y + 22, 1.06)
        for (let n = 0; n < 32; n++) {
            const x = r.int(0, W)
            if (x < 149 || x > 338) tuft(g, r, x, y + 18, 10, leaves(a), 1)
        }
        fence(a, 283, y + 36, 32, 8, 0.62)
        fence(a, 211, y + 47, -41, 6, 0.82)
        for (const [x, b, w] of [
            [355, 213, 26],
            [384, 218, 32],
            [294, 226, 34],
            [326, 238, 41],
            [135, 242, 51]
        ])
            hay(a, x, b, w)
    } else {
        mill(a, g, 342, y + 11, 57)
        mill(a, g, 421, y + 7, 39)
        path(a, g, 188, y + 18, 31, 101)
        mill(a, g, 179, y + 23, 89)
        fence(a, 157, y + 40, -29, 7, 0.67)
        fence(a, 236, y + 52, 38, 7, 0.78)
        for (let j = 0; j < 460; j++) {
            const x = r.int(0, W),
                v = r.int(y + 25, H),
                h = 4 + (v - y) * 0.078
            if (abs(x - (167 + (v - y) * 1.21)) < 29) continue
            f.line(x, v, x + sin(x) * 1.3, v - h, c[1], 0.77)
            const tint = mix(p.shade, r.one([0xf95834, 0xe04052, 0xf59139, 0xfcf1af]), 0.29 + 0.65 * p.light)
            f.oval(x, v - h, h * 0.21, h * 0.26, tint)
            f.oval(x - 0.73, v - h * 1.19, h * 0.09, h * 0.14, mix(tint, p.glass, 0.42))
        }
    }
    for (let n = 0; n < 236; n++) {
        const x = r.int(0, W)
        if (!crops || abs(x - 168) > 42) blades(f, r, x, r.int(245, 263), r.int(7, 22), c, 0.62)
    }
    if (turbine || crops) f.animate('wind', 267, 228, 76, p.glass)
}
