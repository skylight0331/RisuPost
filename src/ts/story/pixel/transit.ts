import { type Artwork, W, H, mix, sin, cos, abs, max, PI, type Point } from './paints'
import { metal, timber } from './surface'
import { type as letters, project } from './architecture'
import { textureLayer } from './definition'
import { rivet } from './props'

function tramSide(a: Artwork, cream: number, green: number) {
    const { p } = a
    const g = textureLayer(a.back, 245, 104)
    g.rect(0, 1, 245, 103, p.ink)
    g.rect(0, 6, 245, 52, cream)
    g.rect(0, 57, 245, 37, green)
    g.span(0, 61, 245, p.gold)
    for (let i = 0; i < 11; i++) {
        const x = i * 22 + 3,
            door = i === 1 || i === 9
        if (door) timber(a, g, x - 2, 10, 23, 84, p.dark)
        g.rect(x, 13, 19, door ? 47 : 40, p.ink)
        g.fade(x + 2, 15, 15, 36, p.sky, p.night ? p.gold : p.glass)
        g.rect(x + 2, 24, 15, 2, p.dark)
        g.rect(x + 2, 48 - (i % 6), 15, 4 + (i % 6), p.shade)
        g.span(x + 3, 15, 13, p.sun)
        if (door) {
            g.rect(x + 8, 14, 2, 78, p.ink)
            g.rect(x + 4, 58, 1, 16, cream)
        }
    }
    for (let j = 0; j < 5; j++) g.span(0, 2 + j * 1.35, 245, mix(p.ink, p.glass, j * 0.1))
    return g
}

// Project the contact rails, catenary and side windows with the same eye
// point. The front of the car is on the reference plane of the road.
export function streetcar(a: Artwork) {
    const { view: v, p, back: g } = a
    const x = 212,
        y = v.base
    const green = mix(p.dark, 0x21736c, 0.52 + 0.38 * p.light),
        pine = mix(green, p.ink, 0.57)
    const cream = mix(p.glass, 0xffe6b6, 0.49 + 0.27 * p.light)
    const steel = mix(p.stone, p.glass, 0.55)
    const near = v.ground(H + 1)
    for (const c of [x, x + 104]) {
        g.poly(v.plane(c - 32, c + 32, y, 0.02, near), mix(p.stone, p.dark, 0.58))
        for (let j = -18; j <= 8; j++) {
            const s = v.scale(j * 22)
            if (s < 0.99 && c === x) continue
            g.poly(v.plane(c - 30, c + 30, y, s, v.scale(j * 22 + 4)), mix(p.stone, p.dark, 0.36))
            for (const d of [1, -1]) g.rect(v.u(c + 23 * d, s), v.v(y, s), 1.6 * s, 0.76 * s, p.ink)
        }
        for (const d of [-1, 1]) {
            const u = c + 19 * d
            g.poly(v.plane(u - 2.3, u + 2.3, y, 0.02, near), p.ink)
            g.poly(v.plane(u - 0.83, u + 0.4, y, 0.02, near), p.lit)
            g.poly(v.plane(u + 0.44, u + 1.04, y, 0.02, near), p.glass)
        }
        for (const d of [-1, 1]) g.line(...v.point(c + d * 1.23, y - 141, 1.5), v.x, v.y, p.ink, 0.57)
    }
    for (const s of [0.24, 0.37, 0.59, 1, 1.47]) {
        for (const d of [-1, 1]) {
            const u = v.u(v.x + d * 107, s),
                base = v.v(y, s),
                top = v.v(y - 154, s)
            const w = 3.51 * s
            g.rect(u, top, w, base - top, p.dark)
            g.rect(u, top, 0.87 * s, base - top, steel)
            g.line(u, top + 29 * s, u - d * 19 * s, top + 12 * s, p.dark, max(0.51, 1.1 * s))
            g.line(u, top + 11 * s, u - 26 * d * s, top + 11 * s, p.ink, s * 1.7)
            for (let i = 0; i < 4; i++) g.rect(u - 0.5 * s, top + (7 + i * 2) * s, w + s, s, p.lit)
            if (s >= 1) {
                g.rect(u - 2 * s, base - 28 * s, 7 * s, 26 * s, p.ink)
                for (let i = 0; i < 4; i++) g.rect(u - 1 * s, base - (7 + i * 5) * s, 5 * s, 2 * s, p.gold)
            }
        }
        g.line(v.u(v.x - 106, s), v.v(y - 142, s), v.u(v.x + 106, s), v.v(y - 142, s), p.ink, s * 0.71)
    }
    // Low-slung underframe, footboard and the receding passenger side.
    const rear = v.recede(314),
        width = 36
    const u = x + width,
        back = v.u(u, rear),
        end = v.v(y, rear)
    g.oval(x, y + 1, 45, 3.3, p.ink)
    g.poly(v.plane(x - width - 5, u + 4, y, rear, 1), p.ink)
    project(g, tramSide(a, cream, green), 245, 104, u, back, y, end, v.y, p.ink, 0.34)
    for (const d of [-1, 1]) {
        const u = x + d * 19
        g.rect(u - 3, y - 10, 6, 10, p.ink)
        g.span(u - 2, y - 1, 4, steel)
    }
    // Roof collector and suspended carbon contact strip.
    for (const d of [-1, 1]) {
        const points: Point[] = [
            [x - 15, y - 103],
            [x + d * 19, y - 121],
            [x + 3, y - 141],
            [x + 16, y - 141]
        ]
        g.path(points, p.ink, 1.6)
        g.path(
            [
                [x + 17, y - 103],
                [x + d * 19, y - 121],
                [x + 3, y - 141]
            ],
            steel,
            0.81
        )
        g.oval(x + d * 19, y - 121, 1.6, 1.6, p.ink)
        g.line(x + d * 21, y - 104, x + d * 21, y - 111, p.ink, 1.68)
        for (let i = 0; i < 3; i++) g.span(x + d * 21 - 1.33, y - 105 - i * 1.7, 4, p.stone)
    }
    g.line(x - 10, y - 141, x + 16, y - 141, p.ink, 2)
    g.rect(x - 25, y - 106, 51, 5, p.dark)
    for (let i = 0; i < 8; i++) g.span(x - 17, y - 104 + i * 0.37, 35, steel)
    // The roof and front apron bow out slightly at the center.
    for (let i = -36; i <= 36; i++) {
        const q = abs(i / 36),
            cap = y - 102 + q ** 4 * 7
        const hi = mix(cream, p.sun, 0.13 * (1 - q))
        g.rect(x + i, cap, 1, y - cap - 8 - i * i * 0.001, p.ink)
        if (q >= 0.98) continue
        g.rect(x + i, cap + 1, 1, 8, mix(steel, p.dark, 0.28 + q * 0.5))
        g.rect(x + i, cap + 8, 1, y - cap - 46, hi)
        g.rect(x + i, y - 40 - q * q, 1, 30, mix(green, p.ink, q ** 3 * 0.51))
        g.rect(x + i, y - 37 - q * q, 1, 0.77, cream)
        g.rect(x + i, y - 15 - q * q, 1, 3, pine)
    }
    g.oval(x, y - 92, 38, 2, p.dark)
    g.span(x - 33, y - 94, 67, steel)
    g.rect(x - 26, y - 92, 53, 13, pine)
    g.rect(x - 25, y - 91, 51, 11, p.ink)
    g.rect(x - 24, y - 90, 10, 9, 0xaf503a)
    letters(g, '7', x - 21, y - 89, p.sun)
    letters(g, 'HILL', x - 7, y - 89, p.sun)
    for (let j = -1; j <= 1; j++) {
        const m = x + 21 * j
        g.rect(m - 10, y - 77, 21, 33, p.ink)
        g.fade(m - 8.5, y - 75, 18, 29, p.sky, mix(p.glass, p.lit, 0.4))
        g.rect(m - 8.5, y - 73, 18, 3, p.dark)
        g.rect(m - 8.5, y - 71, 18, 1, p.sun)
        g.rect(m - 8, y - 69, 1, 23, p.dark)
        g.rect(m - 9, y - 54, 19, 8, mix(steel, p.dark, 0.63))
        for (let h = 0; h < 3; h++) g.span(m - 8, y - 52 + h * 2, 15, p.shade)
        g.poly(
            [
                [m - 8, y - 68],
                [m + 0.5, y - 68],
                [m - 7, y - 52],
                [m - 8, y - 51]
            ],
            mix(p.glass, p.sky, 0.72)
        )
        g.line(m - 9, y - 62, m + 9, y - 62, p.dark, 0.83)
        g.line(m - 8, y - 61, m + 8, y - 61, steel, 0.49)
        if (j !== -1) {
            g.line(m + 5, y - 46, m - 4, y - 53, p.ink, 0.72)
            g.line(m - 5, y - 60, m - 5, y - 50, p.ink, 1.16)
            g.oval(m + 5, y - 46, 0.73, 0.6, steel)
        }
        g.rect(m - 10, y - 44, 21, 1.4, steel)
        if (j === 0) g.glow(m, y - 87, 25, p.gold, 0.23, 0.3)
    }
    for (const d of [-1, 1]) {
        g.path(
            [
                [x + d * 32, y - 75],
                [x + d * 40, y - 73],
                [x + d * 41, y - 67]
            ],
            p.ink,
            1.7
        )
        g.rect(x + d * 41 - 2, y - 69, 5, 10, pine)
        g.rect(x + d * 41 - 1, y - 68, 3, 7, steel)
        const u = x + d * 26
        g.rect(u - 4, y - 34, 8, 5, p.ink)
        g.rect(u - 3, y - 33, 6, 2, p.hot)
        g.rect(u - 2.75, y - 32.66, 2.73, 0.7, p.sun)
        for (let i = 0; i < 4; i++) g.rect(u - 5, y - 25 + i * 1.8, 11, 0.75, pine)
        for (let i = 0; i < 3; i++) rivet(g, x + d * (33 - i * 9), y - 14, steel, p.ink)
        g.rect(x + d * 30 - 2, y - 10, 5, 4, p.ink)
        g.line(x + d * 21, y - 8, x + d * 31, y - 10, steel, 0.74)
    }
    g.oval(x, y - 31, 6, 6, p.ink)
    g.oval(x, y - 31, 4.97, 4.97, steel)
    g.oval(x, y - 31, 3.83, 3.83, p.sun)
    g.glow(x, y - 31, 21, p.gold, p.night ? 0.64 : 0.22)
    g.animate('light', x, y - 31, 7, p.sun)
    letters(g, '47', x - 4, y - 22, cream, 0.71)
    g.rect(x - 30, y - 10, 61, 3, p.ink)
    g.span(x - 24, y - 10, 49, steel)
    g.rect(x - 4, y - 10, 9, 5, p.shade)
    g.rect(x - 2, y - 9, 5, 3, p.ink)
    g.line(x - 20, y - 5, x + 20, y - 5, p.ink, 1.15)
    g.line(x - 20, y - 3, x + 20, y - 3, p.ink, 0.79)
    for (let k = -3; k <= 3; k++) g.rect(x + k * 6, y - 7, 0.81, 5, p.dark)
    g.glow(x, y + 12, 29, p.gold, p.wet ? 0.49 : 0.21, 0.31)
    if (p.wet) for (let k = 0; k < 21; k++) g.shade(x + sin(k * 7) * 3, y + 11 + k * 2, p.sun, 0.43 - k * 0.014)
}

function airliner(a: Artwork, x: number, y: number) {
    const { back: g, p } = a
    const ivory = mix(p.glass, 0xffecd3, 0.37 + p.light * 0.33),
        gray = mix(p.stone, ivory, 0.46)
    const paint = mix(p.shade, 0x3266a3, 0.52),
        brass = 0xd49e55
    g.oval(x + 119, y, 151, 3.5, p.dark)
    for (const n of [92, 104, 212]) {
        g.rect(x + n - 1, y - 19, 2, 16, p.stone)
        g.rect(x + n, y - 11, 1, 9, p.sun)
        for (const k of [-1, 1]) g.oval(x + n + k * 2, y - 2, 2.7, 2.5, p.ink)
    }
    // Vertical stabilizer, far wing and tinted windows.
    g.poly(
        [
            [x + 9, y - 34],
            [x - 6, y - 83],
            [x + 5, y - 83],
            [x + 45, y - 34]
        ],
        paint
    )
    g.poly(
        [
            [x + 1, y - 59],
            [x + 20, y - 63],
            [x + 18, y - 66],
            [x + 2, y - 64],
            [x - 1, y - 70]
        ],
        brass
    )
    g.line(x - 1, y - 81, x + 12, y - 35, gray, 0.92)
    g.poly(
        [
            [x + 95, y - 27],
            [x + 69, y - 59],
            [x + 78, y - 60],
            [x + 136, y - 28]
        ],
        p.stone
    )
    g.poly(
        [
            [x + 69, y - 58],
            [x + 64, y - 70],
            [x + 68, y - 70],
            [x + 79, y - 58]
        ],
        paint
    )
    const hull: Point[] = [
        [x - 8, y - 37],
        [x + 38, y - 43],
        [x + 209, y - 43],
        [x + 218, y - 41],
        [x + 226, y - 36],
        [x + 240, y - 29],
        [x + 243, y - 24],
        [x + 242, y - 21],
        [x + 235, y - 17],
        [x + 216, y - 14],
        [x + 73, y - 14],
        [x + 52, y - 18],
        [x - 7, y - 33]
    ]
    g.poly(hull, ivory)
    g.poly(
        [
            [x - 8, y - 36],
            [x + 41, y - 32],
            [x + 70, y - 23],
            [x + 235, y - 23],
            [x + 241, y - 22],
            [x + 232, y - 17],
            [x + 212, y - 14],
            [x + 74, y - 14],
            [x + 55, y - 18]
        ],
        gray
    )
    g.line(x + 31, y - 39, x + 204, y - 39, p.sun, 0.67)
    g.line(x + 21, y - 35, x + 50, y - 26, brass, 2)
    g.line(x + 50, y - 26, x + 232, y - 26, brass, 1.11)
    g.line(x - 6, y - 35, x + 74, y - 17, p.shade, 1.08)
    g.poly(
        [
            [x - 19, y - 39],
            [x + 7, y - 39],
            [x + 37, y - 34],
            [x + 9, y - 34]
        ],
        paint
    )
    for (let u = 44; u < 204; u += 4.2) {
        if (abs(u - 56) < 5 || abs(u - 174) < 5 || abs(u - 101) < 5) continue
        g.oval(x + u, y - 32, 0.73, 1.08, p.dark)
        g.fine?.rect(x + u + 0.28, y - 31.8, 0.52, 1, p.lit)
    }
    for (const u of [56, 101, 174, 203]) {
        g.rect(x + u - 2.6, y - 37, 6, 15, gray)
        g.rect(x + u - 2, y - 36.34, 4.72, 13.67, ivory)
        g.rect(x + u - 0.51, y - 33, 1.92, 2.1, p.shade)
        g.span(x + u - 0.75, y - 28, 2, brass)
    }
    g.poly(
        [
            [x + 214, y - 37],
            [x + 224, y - 37],
            [x + 231, y - 33],
            [x + 216, y - 33]
        ],
        p.ink
    )
    g.line(x + 219, y - 37, x + 220, y - 33, gray, 0.86)
    g.line(x + 222, y - 37, x + 224, y - 33, gray, 0.69)
    g.poly(
        [
            [x + 137, y - 22],
            [x + 93, y - 24],
            [x + 15, y - 6],
            [x + 29, y - 5]
        ],
        p.stone
    )
    g.poly(
        [
            [x + 133, y - 24],
            [x + 94, y - 26],
            [x + 14, y - 9],
            [x + 23, y - 7]
        ],
        gray
    )
    g.poly(
        [
            [x + 14, y - 7],
            [x + 6, y - 20],
            [x + 10, y - 20],
            [x + 27, y - 9]
        ],
        paint
    )
    g.line(x + 21, y - 9, x + 92, y - 24, p.sun, 0.82)
    for (let i = 0; i < 4; i++)
        g.line(x + 36 + i * 14, y - 11 - i * 2.79, x + 41 + i * 14, y - 8 - i * 2.52, p.shade, 0.6)
    g.oval(x + 114, y - 13, 15, 7, p.shade)
    g.fade(x + 109, y - 20, 24, 14, gray, paint, 13)
    g.oval(x + 131, y - 13, 5, 7, ivory)
    g.oval(x + 132, y - 13, 4, 6, p.dark)
    g.oval(x + 132, y - 13, 0.81, 1, p.glass)
    for (let j = 0; j < 8; j++) {
        const angle = (j * PI) / 4
        g.line(
            x + 132 + cos(angle),
            y - 13 + sin(angle),
            x + 132 + cos(angle + 0.41) * 3,
            y - 13 + sin(angle + 0.41) * 5,
            p.stone,
            0.49
        )
    }
    g.rect(x + 100, y - 44, 2, 1, p.hot)
    g.animate('light', x + 100, y - 44, 1, 0xff564d)
    g.animate('light', x + 7, y - 20, 2, p.hot)
}
function loungeRow(a: Artwork, x: number, n: number) {
    const { front: g, p } = a
    const seat = mix(p.shade, 0x283a55, 0.65),
        chrome = mix(p.stone, p.glass, 0.58)
    g.oval(x + 17 * n, 226, 19 * n, 6, p.ink)
    for (let i = 0; i < n; i++) {
        const u = x + 34 * i,
            t = 185
        if (i === 0 || i === n - 1 || i % 3 === 0) {
            g.line(u + 16, t + 29, u + 10, t + 41, p.dark, 3)
            g.line(u + 17, t + 29, u + 23, t + 41, p.ink, 3)
            g.span(u + 6, t + 40, 23, chrome)
            g.rect(u + 4, t + 41, 27, 1, p.dark)
        }
        g.rect(u, t + 28, 36, 4, p.ink)
        g.span(u, t + 27, 36, chrome)
        g.fade(u + 2, t, 30, 26, p.stone, seat, 9)
        g.rect(u + 3, t, 28, 26, seat)
        g.span(u + 4, t, 26, chrome)
        g.oval(u + 3, t + 1, 1.26, 1.2, seat)
        g.oval(u + 30, t + 1, 1.26, 1.2, seat)
        for (let j = 0; j < 5; j++)
            for (let k = 0; k < 9; k++) g.rect(u + 6 + k * 2.78, t + 5 + j * 2.88, 0.64, 0.7, p.ink)
        g.rect(u + 1, t + 23, 33, 4, seat)
        g.rect(u + 1, t + 22, 33, 1, p.ink)
        g.rect(u + 3, t + 23, 29, 0.76, p.stone)
        g.rect(u, t + 17, 2, 11, p.dark)
        g.span(u - 1, t + 16, 5, chrome)
        g.rect(u + 1, t + 17, 1, 8, chrome)
    }
}
export function terminal(a: Artwork) {
    const { front: f, back: g, p, horizon: y } = a
    g.fade(0, y, W, H - y, p.stone, p.dark)
    for (let j = 0; j < W; j += 26) {
        g.rect(j, y + 8, 14, 1.66, p.sun)
        g.rect(j + 9, y + 2, 2, 1, p.gold)
        g.glow(j + 9, y + 3, 7, p.hot, 0.49)
    }
    for (let j = -3; j <= 3; j++) g.line(257 + j * 62, y, 247 + j * 86, 205, p.shade, 0.67)
    g.line(21, y + 18, 470, y + 18, p.gold)
    g.line(378, y + 18, 292, 207, p.gold, 2)
    g.line(381, y + 18, 297, 207, p.ink)
    for (let i = 0; i < 4; i++) {
        const x = 355 + i * 27
        g.rect(x, y + 5, 21, 18, p.shade)
        g.rect(x + 1, y + 6, 19, 13, mix(p.lit, p.glass, 0.32))
        g.rect(x + 2, y + 19, 17, 2, p.ink)
        g.rect(x + 2, y + 7, 2, 11, p.stone)
        g.rect(x + 4, y + 21, 3, 4, p.ink)
        g.rect(x + 15, y + 21, 3, 4, p.ink)
        g.rect(x + 5, y + 21, 23, 1, p.ink)
    }
    airliner(a, 117, y + 31)
    g.rect(0, y - 33, 102, 28, p.shade)
    g.rect(4, y - 31, 96, 10, p.dark)
    for (let j = 0; j < 9; j++) g.rect(12 * j, y - 33, 2, 27, p.stone)
    g.rect(22, y - 5, 8, 28, p.ink)
    g.line(22, y + 23, 77, y - 5, p.dark, 2)
    g.rect(29, y + 19, 13, 4, p.dark)
    const chrome = mix(p.shade, p.glass, 0.45)
    for (let x = 2; x < W; x += 96) {
        metal(a, f, x, 0, 6, 202, p.shade)
        f.rect(x, 0, 2, 202, p.ink)
        for (const v of [49, 165, 178]) {
            f.rect(x - 2, v, 10, 3, p.ink)
            f.rect(x + 1, v + 1, 7, 0.61, chrome)
        }
        for (let k = 0; k < 2; k++) {
            const x0 = x + 16 + k * 6
            for (let v = 32; v < 176; v++) g.shade(x0 + (176 - v) * 0.41, v, p.glass, 0.19)
        }
    }
    for (const v of [26, 53, 178, 192]) {
        f.rect(0, v, W, 3, p.ink)
        f.rect(0, v + 2, W, 0.53, chrome)
    }
    f.fade(0, 195, W, 62, mix(p.stone, p.dark, 0.38), p.dark)
    for (let j = -9; j <= 9; j++) f.line(256 + 54 * j, 195, 256 + 85 * j, 256, p.ink, 0.78)
    for (const y0 of [202, 214, 230, 253]) f.rect(0, y0, W, 0.71, p.ink)
    for (let j = 0; j < W; j += 96) f.rect(j + 2, 195, 5, 58, p.shade)
    f.glow(243, 217, 172, p.glass, 0.23, 0.22)
    f.rect(0, 0, W, 21, p.ink)
    metal(a, f, 0, 4, W, 12, p.dark, 42)
    for (let j = 0; j < 6; j++) {
        const x = 12 + 96 * j
        f.line(x, 31, x + 68, 31, p.glass, 1.35)
        f.glow(x + 34, 32, 63, p.glass, 0.15, 0.17)
    }
    for (const u of [272, 340]) f.rect(u, 9, 2, 31, p.ink)
    f.rect(251, 39, 112, 32, p.ink)
    f.rect(253, 41, 36, 28, 0xe9aa43)
    letters(f, 'A3', 257, 46, p.ink, 2.42)
    letters(f, 'GATE', 297, 44, mix(0xffedcf, p.sun, 0.72), 1.13)
    letters(f, 'DEPARTURES', 297, 57, p.mint, 0.81)
    f.line(350, 54, 350, 46, p.sun, 1.3)
    f.path(
        [
            [346, 50],
            [350, 46],
            [354, 50]
        ],
        p.sun,
        1.28
    )
    f.glow(268, 52, 37, p.gold, 0.14)
    loungeRow(a, 12, 4)
    loungeRow(a, 172, 4)
    loungeRow(a, 385, 4)
    f.rect(284, 175, 2, 28, p.ink)
    f.rect(295, 175, 2, 28, p.ink)
    f.rect(283, 174, 15, 3, p.dark)
    f.rect(275, 197, 30, 34, p.ink)
    f.fade(276, 198, 28, 30, 0x864942, 0x392637)
    for (let i = 0; i < 5; i++) {
        f.rect(279 + i * 5, 201, 2, 24, 0x452937)
        f.rect(279 + i * 5, 201, 0.65, 24, 0xa96552)
    }
    for (const u of [279, 299]) f.oval(u, 232, 2, 2, p.ink)
    f.rect(291, 194, 8, 13, p.gold)
    f.rect(292, 196, 6, 6, p.sun)
    for (let i = 0; i < 3; i++) f.span(293, 197 + i * 1.4, 4, p.stone)
    f.glow(290, 235, 32, 0xb78276, 0.14, 0.24)
}
