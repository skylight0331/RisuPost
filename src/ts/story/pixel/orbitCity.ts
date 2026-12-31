import { Artwork, Layer, mix, PI, sin, cos, type Point } from './paints'
import { type } from './architecture'
import { metal } from './surface'
import { arc, turned } from './lathe'

const black = 0x0c1021,
    iron = 0x38394d,
    steel = 0x747797,
    frost = 0xc3c8df,
    pearl = 0xfbf5e8
const signal = 0xff7749,
    ice = 0x8aedff,
    brass = 0xffc06d

// Orthographic axes shared by every collar, window and radiator on one rotating body.
function hull(g: Layer, x: number, y: number, theta: number, tilt = 0.47) {
    const a = cos(theta),
        b = sin(theta)
    const point = (u: number, v: number): Point => [x + a * u - b * v, y + b * u + a * v]
    const shell = (u: number, v: number, w: number, h: number, color: number) =>
        g.poly([point(u, v), point(u + w, v), point(u + w, v + h), point(u, v + h)], color)
    function cap(u: number, h: number, c: number) {
        const q: Point[] = []
        for (let i = 0; i < 36; i++) q.push(point(u + cos((i * PI) / 18) * h * tilt, sin((i * PI) / 18) * h))
        g.poly(q, c)
    }
    function tank(u: number, width: number, h: number, shade = iron, day = pearl) {
        cap(u, h, mix(shade, day, 0.69))
        for (let i = 0; i < 22; i++) {
            const v = (PI * i) / 22,
                j = v + PI / 22
            const k = sin(v + 0.12) * 0.3 + 0.53 * cos(v) + 0.28 + 0.19 * Math.exp(-((v - 0.57) ** 2) / 0.03)
            const c = mix(shade, day, k)
            const v1 = -h * cos(v),
                v2 = -h * cos(j),
                u1 = u + tilt * h * sin(v),
                u2 = u + tilt * h * sin(j)
            g.poly([point(u1, v1), point(u1 + width, v1), point(u2 + width, v2), point(u2, v2)], c)
        }
        cap(u + width, h, mix(black, shade, 0.67))
        cap(u + width + 0.44, h * 0.93, mix(shade, day, 0.31))
        cap(u + width + 0.37, h * 0.83, shade)
    }
    function porthole(u: number, h: number) {
        cap(u, h, black)
        cap(u + 0.46, h * 0.84, steel)
        cap(u + 0.81, h * 0.74, black)
        cap(u + 1, h * 0.51, 0x235785)
        cap(u + 1, h * 0.35, ice)
        for (let j = 0; j < 10; j++) {
            const t = (j * PI) / 5
            g.oval(...point(u + tilt * h * 0.91 * cos(t), h * 0.91 * sin(t)), 0.32, 0.42, j % 2 ? brass : frost)
        }
    }
    function lock(u: number, width: number, h: number, accent: number) {
        tank(u, width, h)
        for (const q of [0, 0.1, 0.63]) shell(u + width * (q + 0.16), 0.48 * h, 1.14, h * 0.34, steel)
        for (let k = 0; k < 6; k++) shell(u + width * 0.37, -h * (0.48 + k * 0.052), width * 0.16, 0.42, iron)
        for (let k = 0; k < 4; k++)
            shell(u + width * (0.44 + k * 0.056), h * 0.78, width * 0.038, 0.79, k === 0 ? accent : frost)
        for (const t of [0, 0.16, 0.84, 0.91]) tank(u + width * t, 1.52, h * 1.03, black, t === 0.16 ? accent : frost)
        shell(u + width * 0.28, -h * 0.38, width * 0.53, h * 0.78, iron)
        for (let j = 0; j < 5; j++)
            shell(u + width * (0.31 + j * 0.095), -h * 0.3, width * 0.06, h * 0.4, j === 2 ? brass : ice)
        for (const t of [-1, 1]) {
            shell(u + width * 0.24, t * h * 0.66, width * 0.55, 0.76, t === 1 ? black : pearl)
            for (let j = 0; j < 4; j++)
                shell(u + width * (0.3 + j * 0.12), t * h * 0.71, 1.53, h * 0.143, t === 1 ? steel : iron)
        }
    }
    return { point, shell, cap, tank, lock, porthole }
}

function array(g: Layer, x: number, y: number, w: number, h: number, tilt: number) {
    const v = (u: number, d: number): Point => [x + u * w - d * h * 0.39, y + d * h + u * w * tilt]
    const cell = (s: number, t: number, r: number, k: number, c: number) =>
        g.poly([v(s, t), v(r, t), v(r, k), v(s, k)], c)
    cell(-0.036, -0.017, 1.042, 1.028, black)
    cell(-0.023, -0.012, 1.022, 1.009, frost)
    cell(0, 0, 1, 1, 0x715268)
    for (let i = 0; i < 4; i++)
        for (let j = 0; j < 15; j++) {
            const c = mix(0x161749, 0x5651a6, 0.39 + 0.18 * sin(j * 0.45 + i * 0.18) + 0.12 * i)
            cell((i + 0.05) / 4, (j + 0.04) / 15, (i + 0.95) / 4, (j + 0.89) / 15, c)
            if (j % 3 === 0) cell(i / 4, j / 15, (i + 1) / 4, (j + 0.09) / 15, 0xb79190)
        }
    for (let j = 0; j < 4; j++) g.line(...v(0, j / 4), ...v(1, j / 4), frost, 0.56)
    g.line(...v(0.5, 0), ...v(0.5, 1), brass, 0.73)
}

function crane(g: Layer, points: Point[]) {
    for (let i = 1; i < points.length; i++) {
        const [x, y] = points[i - 1],
            [u, v] = points[i]
        g.line(x, y, u, v, black, 5.72)
        g.line(x + 0.4, y + 0.3, u + 0.4, v + 0.3, steel, 4.37)
        g.line(x + 0.71, y + 0.7, u + 0.7, v + 0.7, pearl, 1.75)
    }
    for (const [x, y] of points) {
        for (const [r, c] of [
            [5, black],
            [4, frost],
            [3.21, steel],
            [2.5, iron],
            [1.21, brass]
        ])
            g.oval(x + 2.5, y + 2.5, r, r, c)
    }
}

export function dock(a: Artwork) {
    const g = a.back
    const axis = hull(g, 36, 175, -0.316)
    for (const u of [6, 41, 142, 177]) {
        const [x, y] = axis.point(u, 0)
        for (const d of [-1, 1]) {
            const h = d * (u > 100 ? 76 : 92)
            g.line(x, y, x - 0.39 * h, y + h, steel, 4)
            g.line(x + 0.42, y, x - 0.39 * h + 0.42, y + h, pearl)
            const v = y + 23 * d
            array(g, x - 15 - 9 * d, v, 26, h, -0.327)
            const b = x - 0.39 * h
            g.line(x - 0.39 * 23 * d, y + 23 * d, b - 9 * d, y + h + 23 * d, brass, 1.28)
            g.oval(b - 9 * d, y + h + 23 * d, 1.43, 1.43, frost)
        }
    }
    for (let j = 0; j < 22; j++) {
        const x = -13 + j * 11
        axis.shell(x, -5, 11.2, 10, black)
        g.line(...axis.point(x, -4), ...axis.point(x + 9.7, 4), brass, 1.19)
        g.line(...axis.point(x, 4), ...axis.point(x + 9.7, -4), steel, 0.9)
        axis.shell(x, -6, 10.85, 2.8, frost)
        axis.shell(x, 3.5, 10.85, 2.4, steel)
        axis.shell(x, -6, 1.18, 12, iron)
    }
    for (const t of [-8, 3, 38, 145, 174, 205]) axis.tank(t, 7, 9, black, frost)
    const hub = hull(g, 129, 134, 0.415, 0.65)
    hub.lock(-46, 34, 11, signal)
    hub.tank(-12, 32, 16)
    hub.lock(17, 42, 14, brass)
    hub.tank(59, 9, 16, black, pearl)
    hub.porthole(68.6, 12)
    const mast = hull(g, 118, 128, -1.276)
    mast.lock(0, 36, 10, brass)
    mast.tank(33, 11, 6)
    mast.shell(43, -1.6, 25, 2.87, frost)
    mast.shell(66, -0.4, 22, 0.73, frost)
    for (let k = 0; k < 6; k++) mast.shell(68 + k * 3, -9 + k * 0.75, 1, 18 - k * 1.5, steel)
    g.animate('light', ...mast.point(89, 0), 3, signal)
    const main = hull(g, 185, 130, -0.305)
    main.tank(-35, 31, 8)
    main.tank(-18, 7, 10, black, frost)
    main.lock(-4, 42, 13, brass)
    main.tank(37, 20, 21, black, frost)
    main.lock(52, 52, 17, signal)
    main.tank(104, 6, 15, black, brass)
    main.tank(110, 9, 12, black, pearl)
    main.porthole(119, 10)
    const ring = hull(g, 230, 119, 0.96, 0.71)
    ring.lock(3, 32, 16, signal)
    ring.tank(33, 11, 14, black, frost)
    ring.porthole(45.5, 12.5)
    crane(g, [
        [213, 106],
        [220, 74],
        [266, 51],
        [294, 67],
        [303, 60]
    ])
    const arm = hull(g, 305, 61, -0.28)
    arm.tank(-5, 9, 5, black, frost)
    arm.shell(3, -0.49, 14, 1, brass)
    for (const d of [-1, 1]) arm.shell(11, 5 * d - 4, 3, 8, iron)
    g.animate('light', 256, 153, 4, ice)
    g.animate('light', 201, 116, 3, signal)
    g.animate('orbiter', 0, 183, 0.84, ice)
}

export function shuttle(g: Layer, t: number) {
    const q = (t % 49) / 49
    const x = 552 - q * 610,
        y = 103 + 113 * q + 16 * sin(q * PI)
    const h = hull(g, x, y, -0.235, 0.32)
    for (const d of [-1, 1]) {
        g.poly([h.point(-9, 0), h.point(12, 13 * d), h.point(16, 12 * d), h.point(11, d * 2)], d === 1 ? steel : frost)
        h.shell(9, d * 11, 7, 1.54, black)
        h.shell(12, d * 11, 2, 1.34, signal)
    }
    h.tank(-12, 25, 4.1)
    h.tank(-15, 3, 2.94)
    h.shell(-11, -2, 5, 2.05, black)
    h.shell(-10, -1.3, 2.55, 0.61, ice)
    h.tank(13, 3, 3.11, black, steel)
    h.cap(17, 2.4, ice)
    g.glow(...h.point(17, 0), 5 + sin(t * 3), ice, 0.76)
}

function antenna(g: Layer, x: number, y: number, r: number) {
    g.rect(x - r * 0.15, y - 1, r * 0.35, r * 1.87, iron)
    g.rect(x - r * 0.15, y - 1, r * 0.1, r * 1.87, frost)
    for (const d of [-1, 1]) g.line(x, y, x + d * r * 0.49, y + r * 1.83, steel, 1.36)
    const a = hull(g, x, y, -2.34, 0.32)
    a.tank(-r * 0.31, r * 0.34, r * 0.21, iron, frost)
    const p: Point[] = []
    for (let i = 0; i <= 24; i++) {
        const k = i / 12 - 1
        p.push(a.point(k * k * r * 0.4, k * r))
    }
    g.poly(p, steel)
    g.path(p, pearl, 1.22)
    a.cap(r * 0.4, r, pearl)
    a.cap(r * 0.45, r * 0.94, iron)
    a.cap(r * 0.52, r * 0.88, steel)
    for (const d of [-1, 0, 1]) g.line(...a.point(r * 0.43, r * d * 0.9), ...a.point(r * 1.05, 0), frost, 0.9)
    a.tank(r * 0.95, r * 0.18, r * 0.11, black, brass)
}
function lunarHabitat(a: Artwork, x: number, y: number, w: number) {
    const g = a.back
    g.oval(x - w * 0.52, y + 1, w * 1.8, w * 0.21, 0x171727)
    for (const d of [-1, 1]) {
        g.line(x + d * w * 0.65, y - w * 0.56, x + d * w * 1.08, y, steel, 2.3)
        g.line(x + d * w * 0.95, y - w * 0.39, x + d * w * 1.08, y, frost, 2)
        g.oval(x + d * w * 1.08, y, 5.3, 1.54, black)
    }
    const top = y - w * 1.13
    turned(
        g,
        x,
        top,
        [
            [0, w * 0.26],
            [w * 0.06, w * 0.55],
            [w * 0.19, w * 0.76],
            [w * 0.33, w * 0.9],
            [w * 0.49, w * 0.99],
            [w * 0.81, w, -0.15],
            [w * 0.89, w * 0.93],
            [w * 0.99, w * 0.73, -0.31]
        ],
        frost,
        iron,
        pearl,
        0.137,
        0.42
    )
    for (let j = -5; j <= 5; j++) {
        const s = sin(j * 0.284)
        g.path(
            [
                [x + s * w * 0.26, top + 0.03 * w],
                [x + s * w * 0.53, top + 0.12 * w],
                [x + s * w * 0.76, top + 0.26 * w],
                [x + s * w * 0.9, top + 0.39 * w],
                [x + s * w, top + 0.61 * w]
            ],
            j % 2 === 0 ? steel : iron,
            0.92
        )
    }
    turned(
        g,
        x,
        top,
        [
            [w * 0.4, w * 0.95],
            [w * 0.47, w * 0.99, 0.21],
            [w * 0.52, w * 1.03, -0.27],
            [w * 0.74, w * 1.03, -0.72],
            [w * 0.79, w * 1.07],
            [w * 0.82, w * 1.07, -0.52]
        ],
        steel,
        black,
        frost,
        0.13,
        0.53
    )
    for (let i = -7; i <= 7; i++) {
        const u = x + sin(i * 0.198) * w,
            v = top + w * (0.55 + 0.144 * cos(i * 0.198)),
            width = w * 0.125 * cos(i * 0.194)
        g.rect(u - width * 0.5, v, width, w * 0.141, black)
        g.rect(u - width * 0.43, v + 0.7, width * 0.84, w * 0.077, i % 5 === 0 ? brass : ice)
        if (i % 3 === 1) g.glow(u, v, w * 0.134, ice, 0.24)
    }
    g.oval(x, top, 0.31 * w, 0.047 * w, pearl)
    g.rect(x - 2, top - 6, 4, 6, steel)
    g.rect(x - 1.5, top - 14, 1.14, 14, frost)
    g.animate('light', x - 1, top - 14, 2.7, signal)
    const u = x + w * 0.31,
        base = y - w * 0.47
    metal(a, g, u - w * 0.24, base, w * 0.51, w * 0.5, steel)
    metal(a, g, u - w * 0.18, base + w * 0.024, w * 0.37, w * 0.46, frost)
    g.rect(u - w * 0.12, base + w * 0.1, w * 0.25, w * 0.36, iron)
    g.rect(u - w * 0.084, base + w * 0.145, w * 0.18, w * 0.098, brass)
    for (let k = 0; k < 5; k++)
        g.rect(u - w * 0.17 + k * 0.51, y - 1 + k * 1.38, w * 0.33 + k * 0.62, 1.3, k % 2 ? iron : frost)
}
function rover(a: Artwork, x: number, y: number) {
    const g = a.front
    g.oval(x - 24, y + 6, 73, 8, black)
    function wheel(u: number, v: number, r: number) {
        g.oval(u - 4, v, r, r * 0.96, black)
        g.rect(u - 4, v - r, 5, r * 2, black)
        for (const [k, c] of [
            [1, 0x191929],
            [0.71, steel],
            [0.59, black],
            [0.45, iron],
            [0.29, frost],
            [0.18, brass]
        ])
            g.oval(u, v, r * k * 0.93, r * k, c)
        for (let j = 0; j < 17; j++) {
            const t = (j * PI * 2) / 17,
                c = cos(t),
                s = sin(t)
            g.line(
                u + r * 0.76 * c,
                v + r * 0.83 * s,
                u + r * 0.88 * c,
                v + r * 0.95 * s,
                s < -0.24 ? steel : iron,
                1.13
            )
        }
    }
    for (let j = -1; j < 2; j++) wheel(x + j * 31 - 8, y - 6, 10.82)
    for (let i = 0; i < 2; i++) {
        g.line(x - 32, y - 12 - i * 3, x + 38, y - 12 - i * 3, i ? steel : iron, 4.65)
        g.line(x - 39, y - 22 + i, x + 42, y - 22 + i, i ? iron : pearl, 2.3)
    }
    const u = x - 35,
        v = y - 39
    g.poly(
        [
            [u - 8, v + 16],
            [u - 9, v + 5],
            [u + 2, v - 11],
            [u + 28, v - 15],
            [u + 38, v - 9],
            [u + 38, v + 17]
        ],
        pearl
    )
    g.poly(
        [
            [u - 7, v + 16],
            [u - 7, v + 6],
            [u + 4, v - 9],
            [u + 29, v - 11],
            [u + 38, v - 6],
            [u + 38, v + 16]
        ],
        steel
    )
    g.poly(
        [
            [u - 5, v + 7],
            [u + 4, v - 7],
            [u + 25, v - 9],
            [u + 25, v + 6]
        ],
        black
    )
    g.poly(
        [
            [u - 1, v + 3],
            [u + 6, v - 5],
            [u + 23, v - 6],
            [u + 23, v + 3]
        ],
        0x346082
    )
    g.poly(
        [
            [u + 6, v - 5],
            [u + 13, v - 5],
            [u + 7, v + 3],
            [u + 1, v + 3]
        ],
        0x7498b7
    )
    g.line(u + 11, v - 9, u + 7, v + 6, black, 2)
    g.line(u - 7, v + 8, u + 27, v + 7, frost, 2)
    g.rect(u + 29, v - 7, 6, 15, iron)
    g.rect(u + 30, v - 5, 4, 8, ice)
    g.rect(u - 6, v + 10, 5, 3, brass)
    g.glow(u - 6, v + 11, 6, brass, 0.43)
    metal(a, g, x + 6, y - 38, 22, 19, frost)
    g.line(x - 22, y - 30, x - 15, y - 30, iron, 1.4)
    for (let j = 0; j < 5; j++) g.line(x - 11 + j * 1.6, y - 30, x - 11 + j * 1.6, y - 26, iron, 0.87)
    g.rect(x - 42, y - 21, 86, 2.19, black)
    for (let j = 0; j < 6; j++) g.line(x - 32 + j * 11, y - 18, x - 25 + j * 11, y - 14, iron, 2.4)
    g.rect(x + 7, y - 33, 21, 4, signal)
    g.rect(x + 8, y - 29, 16, 7, pearl)
    for (let i = 0; i < 2; i++) {
        const m = x + 34 + i * 7.29
        turned(
            g,
            m,
            y - 44,
            [
                [0, 1.1],
                [2, 3],
                [17, 3.5],
                [21, 2.5]
            ],
            brass,
            iron,
            pearl
        )
        g.rect(m - 3, y - 37, 6, 2, iron)
        g.rect(m - 3, y - 28, 6, 2, iron)
    }
    type(g, '07', x + 10, y - 28, black, 0.73)
    antenna(g, x + 12, y - 56, 10)
    g.rect(x + 29, y - 62, 1.1, 26, iron)
    g.rect(x + 28.7, y - 63, 2.4, 3, signal)
    g.animate('light', x + 30, y - 62, 3, signal)
    for (let i = -1; i < 2; i++) {
        const w = x + 31 * i,
            b = y + 1 + i
        for (const d of [-1, 1]) {
            g.line(w, b, w + 10 * d, b - 15, black, 2.7)
            g.line(w, b, w + 10 * d, b - 15, steel, 1.2)
        }
        wheel(w, b, 11.75)
        arc(g, w, b, 13, 13, frost, -2.83, -0.43, 2.11)
    }
}
export function settlement(a: Artwork) {
    const { back: g, front: f, rng: r } = a
    g.fade(0, 144, 512, 112, 0x787282, 0xa09aa1)
    g.flecks(r, 0, 144, 512, 110, 5148, iron, 0.57, 7)
    for (let j = 0; j < 53; j++) {
        const x = r.int(0, 511),
            v = r.int(148, 252),
            k = (v - 116) / 128,
            w = r.int(7, 36) * k
        g.oval(x, v, w * 1.12, w * k * 0.24, 0xcfc1b5)
        g.oval(x + 0.52, v + 0.5, w, w * k * 0.2, 0x413a4b)
        g.oval(x - w * 0.31, v + 0.78, w * 0.61, w * k * 0.149, 0x6d6579)
    }
    for (const x of [28, 82, 375, 438]) {
        g.rect(x - 1, 135, 2.52, 22, iron)
        g.oval(x, 156, 9, 1.82, iron)
        array(g, x - 19, 119, 44, 21, 0.03)
    }
    antenna(g, 310, 86, 35)
    for (const x of [129, 205, 275]) hull(g, x, 153, 0.02, 0.22).tank(0, 92, 10, iron, frost)
    lunarHabitat(a, 129, 159, 33)
    lunarHabitat(a, 337, 169, 47)
    lunarHabitat(a, 229, 169, 36)
    antenna(g, 262, 114, 22)
    for (let k = 0; k < 96; k++) {
        const u = k / 95
        for (const j of [0, 1]) {
            const x = 212 + (143 + 41 * j) * u + u * u * 24,
                y = 211 + 50 * u * u - 5 * j
            g.line(x, y, x - 4, y + 4, 0x585163, 1.37)
        }
    }
    for (let i = 0; i < 170; i++) {
        const x = r.int(0, 511),
            y = r.int(177, 256),
            size = r.unit() ** 3 * (y - 143) * 0.116 + 1
        g.oval(x - size * 0.78, y, size * 1.82, size * 0.24, iron)
        g.poly(
            [
                [x - size, y],
                [x - size * 0.62, y - 0.76 * size],
                [x + size * 0.32, y - size],
                [x + size * 0.89, y]
            ],
            0x4d4659
        )
        g.poly(
            [
                [x - size * 0.55, y - 0.68 * size],
                [x + size * 0.29, y - size],
                [x + size * 0.87, y],
                [x + size * 0.24, y - 0.26 * size]
            ],
            0xc0b3a8
        )
    }
    rover(a, 193, 211)
    for (const x of [4, 391, 450]) {
        f.oval(x - 22, 231, 49, 4.9, black)
        f.rect(x + 13, 196, 6, 36, iron)
        f.rect(x + 16, 192, 3, 39, frost)
        array(f, x - 5, 176, 52, 30, -0.11)
    }
}

function pad(a: Artwork, x: number, y: number, w: number, h: number, label: string) {
    const g = a.front
    metal(a, g, x - 5, y - 5, w + 10, h + 10, iron)
    g.rect(x - 2, y - 2, w + 4, h + 4, black)
    g.fade(x, y, w, h, 0x172947, 0x060e22)
    g.rect(x, y, w, 8, 0x32435d)
    type(g, label, x + 4, y + 2, ice, 0.58)
    for (let k = 0; k < 3; k++) g.rect(x + w - 14 + k * 4, y + 3, 3, 2, k ? ice : brass)
    for (let i = 0; i < 11; i++) g.rect(x + 2 + (i * w) / 11, y + h - 6, w * 0.074, 3.52, i % 5 === 0 ? ice : steel)
    for (const d of [-1, 1])
        for (const v of [y - 3, y + h + 2]) {
            const u = x + w * 0.5 + d * (w * 0.5 + 2.78)
            g.oval(u, v, 1.22, 1.22, black)
            g.line(u - 0.45, v - 0.61, u + 0.5, v + 0.49, frost, 0.55)
        }
}
function track(g: Layer, x: number, y: number, w: number, h: number) {
    for (let i = 0; i < 10; i++) g.rect(x + (i * w) / 9, y, 0.4, h, 0x34435c)
    for (let i = 0; i < 6; i++) g.rect(x, y + (i * h) / 5, w, 0.4, 0x34435c)
    for (let j = 0; j < 2; j++) {
        const line: Point[] = []
        for (let k = 0; k < 34; k++) {
            const v =
                0.58 +
                0.086 * sin(k * 1.8 + x) +
                0.16 * sin(k * 0.53 + j * 7 + x) +
                0.086 * cos(k * 0.85 + x * 0.31) -
                0.21 * j
            line.push([x + (k * w) / 33, y + v * h])
        }
        g.path(line, j ? brass : ice, 0.62)
    }
}
function lever(a: Artwork, x: number, d: number) {
    const g = a.front
    for (let j = 0; j < 5; j++) metal(a, g, x - 18, 225 + j * 5, 39, 4, j % 2 ? black : iron)
    const h = hull(g, x, 232, -1.56 + 0.25 * d)
    h.tank(-6, 30, 4.5, black, frost)
    const m = hull(g, x + d * 5, 205, -1.56 + 0.085 * d)
    m.tank(-2, 25, 7.7, black, steel)
    m.tank(23, 3, 9, black, iron)
    m.tank(26, 3, 6, signal, brass)
    m.shell(11, -1.5, 7, 3, black)
    m.shell(14, -1.2, 3, 2, ice)
    m.shell(16, -8, 2, 5, signal)
    for (let j = 0; j < 5; j++) m.shell(1 + j * 1.52, -4, 1, 8, black)
}
export function cabin(a: Artwork) {
    const g = a.front
    const charcoal = 0x151628
    g.rect(0, 0, 512, 13, black)
    for (const d of [-1, 1]) {
        const x = 256 + 121 * d,
            u = 256 + d * 175
        const border: Point[] = [
            [x - 24 * d, 0],
            [x, 22],
            [u, 136],
            [u - 18 * d, 178]
        ]
        for (const [w, c] of [
            [24, black],
            [17, iron],
            [4, steel]
        ])
            g.path(
                border.map(([b, v]) => [b - w * 0.5, v - w * 0.5]),
                c,
                w
            )
        for (let j = 0; j < 7; j++) {
            const b = x + d * 8 * j,
                y = 22 + 17 * j
            g.oval(b, y, 3.1, 3.14, black)
            g.ring(b, y, 2.1, steel, 1)
            g.line(b - 0.83, y + 0.8, b + 0.83, y - 0.8, frost, 0.91)
        }
        const m = 256 + d * 242
        g.line(m, 6, m - 53 * d, 136, black, 24)
        for (let j = 0; j < 11; j++)
            g.line(m + 8 - 4.52 * d * j, 8 + j * 11, m + 21 - 4.52 * d * j, 12 + j * 11, steel, 3.3)
        for (let j = 0; j < 4; j++) {
            const u = 256 + d * (132 + 39 * j) - 19
            metal(a, g, u, 0, 38, 17, iron)
            g.rect(u + 4, 3, 29, 11, black)
            for (let i = 0; i < 5; i++) {
                const m = u + 6 + i * 5.61
                g.rect(m, 5, 4.31, 3, (i + j) % 4 === 0 ? signal : steel)
                g.rect(m, 10, 4.31, 2, (i + j) % 2 === 0 ? ice : iron)
            }
        }
    }
    g.poly(
        [
            [120, 0],
            [392, 0],
            [349, 33],
            [163, 33]
        ],
        black
    )
    metal(a, g, 159, 0, 194, 28, charcoal, 48)
    for (const x of [165, 211, 257, 303]) {
        g.rect(x, 1, 42, 24, black)
        for (let i = 0; i < 6; i++) {
            const u = x + 3 + i * 6.16
            g.rect(u, 4, 4, 5, i % 4 ? steel : brass)
            g.rect(u + 0.53, 4, 3.13, 1, pearl)
            g.rect(u, 13, 4, 8, iron)
            g.rect(u + 0.53, 14 + (i % 3), 3, 3, i % 5 === 0 ? signal : frost)
        }
    }
    g.rect(181, 31, 150, 1, ice)
    g.glow(256, 30, 112, ice, 0.22, 0.15)
    // Collimated display on the windscreen, kept clear of the passenger's eye line.
    const mint = 0x97eddf
    for (const x of [208, 304]) {
        const d = x > 256 ? -1 : 1
        g.rect(x, 67, 0.58, 53, mint)
        for (let i = 0; i < 14; i++) g.line(x, 67 + 4 * i, x + d * (i % 3 === 0 ? 4.5 : 2.3), 67 + 4 * i, mint, 0.58)
        type(g, d === 1 ? 'VEL' : 'ALT', x - 4, 61, mint, 0.46)
        type(g, d === 1 ? '7.6' : '410', x - 4, 123, mint, 0.46)
    }
    for (const j of [-1, 1]) {
        arc(g, 256, 93, 17, 17, mint, j * PI * 0.5 - 0.47, j * PI * 0.5 + 0.47, 0.71)
        g.line(256 + j * 7, 93, 256 + j * 26, 93, mint, 0.72)
        g.line(256 + j * 7, 93, 256 + j * 3, 97, mint, 0.72)
    }
    g.ring(256, 93, 1.95, mint, 0.7)
    g.poly(
        [
            [0, 121],
            [116, 133],
            [182, 145],
            [330, 145],
            [396, 133],
            [512, 121],
            [512, 256],
            [0, 256]
        ],
        black
    )
    g.poly(
        [
            [0, 124],
            [122, 137],
            [174, 149],
            [338, 149],
            [390, 137],
            [512, 124],
            [512, 256],
            [0, 256]
        ],
        iron
    )
    for (const d of [-1, 1]) {
        const x = 256 + 171 * d
        g.line(x - 63 * d, 149, x + 75 * d, 129, frost, 1.68)
        for (let k = 0; k < 4; k++) {
            const u = x + d * (53 + k * 9)
            metal(a, g, u, 146, 8, 92, charcoal)
            for (let i = 0; i < 9; i++) {
                const y = 149 + i * 10
                g.rect(u + 1, y, 6, 8, black)
                g.rect(u + 2, y + 1, 4, 3.71, (i + k) % 4 ? steel : signal)
                g.rect(u + 3, y + 2, 2, 5, frost)
            }
        }
        pad(a, x - 41, 158, 78, 57, d === 1 ? 'LIFE SUPPORT' : 'PHASE')
        track(g, x - 36, 184, 67, 21)
        for (let j = 0; j < 3; j++) {
            const q = x - 30 + j * 23
            type(g, (d === 1 ? ['100', '093', '229'] : ['019', '412', '307'])[j], q + 1, 171, j % 2 ? brass : ice, 0.85)
            g.rect(q, 179, 18, 0.72, ice)
        }
        const u = x + 62 * d
        for (let k = 0; k < 2; k++) {
            g.rect(u - 13, 151 + k * 45, 28, 42, black)
            type(g, k === 0 ? 'PWR' : 'BUS', u - 5, 154 + k * 45, ice, 0.53)
            for (let i = 0; i < 4; i++) {
                g.rect(u - 10 + i * 5.62, 161 + k * 45, 4.32, 28, iron)
                for (let l = 0; l < 8 + (i % 3); l++)
                    g.rect(u - 10 + i * 5.62, 187 + k * 45 - l * 2.55, 4, 1.82, l === 9 ? brass : ice)
            }
        }
        lever(a, x - 28 * d, d)
    }
    pad(a, 140, 162, 58, 76, 'SYSTEMS')
    pad(a, 314, 162, 58, 76, 'GUIDANCE')
    for (const u of [144, 318]) {
        for (let j = 0; j < 5; j++) {
            type(
                g,
                (u < 200 ? ['PWR', 'NAV', 'IMU', 'RAD', 'COM'] : ['YAW', 'RLL', 'ALT', 'TGT', 'VEC'])[j],
                u,
                175 + j * 6,
                steel,
                0.49
            )
            g.rect(u + 12, 175 + j * 6, 35, 3, iron)
            g.rect(u + 12, 175 + j * 6, 31 + 4 * cos(u + j * 2), 2.7, j === 3 ? brass : ice)
        }
        track(g, u, 208, 49, 19)
    }
    pad(a, 209, 153, 94, 86, 'ORBITAL PATH  /  07')
    g.oval(257, 196, 24, 24, 0x20415e)
    for (let j = 0; j < 7; j++) arc(g, 257, 196, 24, 24 * cos(j * 0.22), 0x568aaa, 0, PI * 2, 0.42)
    for (let j = 0; j < 5; j++) arc(g, 257, 196, 24 * cos(j * 0.32), 24, 0x568aaa, 0, PI * 2, 0.45)
    g.ring(257, 196, 24.5, ice, 0.67)
    const path: Point[] = []
    for (let j = 0; j <= 96; j++) {
        const v = (j * PI) / 48
        path.push([257 + 39 * cos(v), 196 + 19 * sin(v) - 13 * cos(v)])
    }
    g.path(path, brass, 0.83)
    g.animate('satellite', 257, 196, 1, pearl)
    g.glow(257, 196, 57, 0x638dff, 0.13)
    type(g, 'ISS', 214, 166, ice, 0.6)
    type(g, 'LVL 2', 279, 222, frost, 0.53)
    for (let i = 0; i < 21; i++) {
        const x = 147 + i * 10.29
        g.rect(x - 1, 247, 10, 10, black)
        g.rect(x, 248, 8, 7, i % 3 ? steel : iron)
        g.rect(x + 1, 248, 6, 2, i % 7 === 0 ? brass : ice)
    }
}
