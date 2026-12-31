import { Artwork, Layer, W, H, mix, cos, sin, floor, PI, max, type Point } from './paints'
import { outside } from './room'
import { vehicleEnd } from './vehicles'
import { lamps } from './expressway'
import { type } from './architecture'
import { arc } from './lathe'
import { metal } from './surface'

const cx = 201,
    vy = 117
const leather = 0x1b1926,
    alloy = 0x697184,
    black = 0x0a111e,
    steel = 0x343745,
    milk = 0xc5d2d6
const light = 0xffc0a1,
    orange = 0xf65341
// Move posts and stripes in metres along the road. Only vehicles that
// differ in speed from the driver change their apparent following distance.
export function cruise(a: Artwork, g: Layer, t: number) {
    const { p } = a
    const motion = t * 0.59
    const z = (n: number) => 1 / (n + 1 - motion + floor(motion))
    for (let j = 12; j >= 0; j--) {
        const scale = z(j)
        const x = 216 * scale,
            y = vy + 56 * scale
        if (scale > 1.85) continue
        for (const d of [-1, 1]) {
            lamps(a, g, cx + d * x, y, -d, scale * 1.34)
            const far = 1 / (1 / scale + 0.38)
            g.line(cx + d * 61 * scale, y, cx + d * 61 * far, vy + 56 * far, p.glass, max(0.51, 2.62 * scale))
            if (p.wet) g.glow(cx + d * 146 * scale, y, 13 * scale, p.gold, 0.41, 1.7)
        }
    }
    const cars = [
        [0, 0.63 + sin(t * 0.38) * 0.04, 0x873b4d, 0],
        [-1, 0.4 + cos(t * 0.31) * 0.1, 0xf1e4d8, 1],
        [1, 0.82 + sin(t * 0.27) * 0.18, 0x316e97, 0],
        [0, 0.21, 0x2f4b61, 3],
        [1, 0.31, 0x9f7837, 2],
        [-1, 0.19, 0x223047, 0],
        [1, 0.13, 0xd0e4f1, 0]
    ]
    for (const [lane, k, c, model] of cars.sort((u, v) => u[1] - v[1])) {
        const x = cx + 118 * lane * k,
            h = vy + 56 * k
        if (p.wet) for (const d of [-1, 1]) g.glow(x + d * k * 22, h + 7 * k, 8 * k, orange, 0.36, 2.7)
        vehicleEnd(a, g, x, h, (model === 3 ? 74 : 63) * k, -lane * 21 * k * k, c, true, model)
    }
}
export function blades(g: Layer, t: number, rain: boolean) {
    const swing = rain ? 0.45 * (1 - cos(t * 3.34)) : 0
    for (const x of [55, 250]) {
        const theta = 0.027 + swing * 1.17,
            dx = cos(theta),
            dy = -sin(theta)
        g.line(x + 34, 180, x + 97 * dx, 174 + 97 * dy, black, 2.12)
        g.line(x + 7 * dx, 174 + 7 * dy, x + 143 * dx, 174 + 143 * dy, black, 2.6)
        g.line(x + 37 * dx, 173 + 37 * dy, x + 107 * dx, 173 + 107 * dy, alloy, 0.91)
    }
}
function gauge(g: Layer, x: number, y: number, r: number, color: number, speed = false) {
    g.oval(x, y, r + 4, r + 4, black)
    g.ring(x, y, r + 2, alloy, 1.26)
    arc(g, x, y, r + 1, r + 1, milk, 3.7, 5.48, 0.72)
    g.ring(x, y, r - 1, steel, 0.71)
    for (let i = 0; i <= 40; i++) {
        const q = PI * (0.79 + i * 0.035)
        const point = (s: number): Point => [x + s * cos(q), y + s * sin(q)]
        const c = i > 33 ? orange : color
        const major = i % 5 === 0
        g.line(...point(r - 2.4), ...point(r - (major ? 6.4 : 4)), c, major ? 1.08 : 0.52)
        if (!major) continue
        const [u, v] = point(r - 10.28),
            label = String(speed ? i * 4 : i / 5)
        type(g, label, u - label.length * 1.41, v - 1.62, c, 0.48)
    }
    g.rect(x - 9, y + 8, 18, 6, steel)
    type(g, speed ? '00306' : 'D   4', x - 7, y + 9, color, 0.49)
    g.animate('dial', x, y, r - 5, orange, speed ? 4.69 : 3.62)
}
function wheel(a: Artwork) {
    const { front: g } = a
    g.oval(cx, 226, 78, 47, black)
    arc(g, cx, 220, 80, 41, alloy, PI, 2 * PI, 3)
    gauge(g, cx - 31, 219, 26, light)
    gauge(g, cx + 31, 219, 26, milk, true)
    for (const d of [-1, 1]) {
        const u = cx + d * 68
        g.line(u, 235, u + d * 35, 225, black, 7)
        g.line(u, 232, u + d * 35, 222, alloy, 1.1)
        for (let j = 0; j < 4; j++) g.rect(u + d * (22 + 3 * j), 222, 1.38, 6, steel)
        g.poly(
            [
                [cx + d * 19, 242],
                [u + d * 10, 220],
                [u + d * 11, 230],
                [cx + d * 29, 257]
            ],
            leather
        )
        g.line(cx + d * 25, 242, u, 226, alloy, 1.54)
        for (let j = 0; j < 3; j++) {
            const x = cx + d * (36 + j * 8),
                y = 249 - j * 3
            g.oval(x, y, 3.67, 3.31, black)
            g.oval(x, y - 1, 1.38, 0.74, light)
        }
    }
    g.oval(cx, 256, 31, 22, black)
    g.oval(cx, 254, 29, 19, steel)
    arc(g, cx, 254, 28, 18, alloy, 3.12, 6.24, 0.86)
    g.oval(cx, 249, 9.1, 4.42, alloy)
    g.oval(cx, 249, 8.4, 3.76, black)
    g.line(cx - 5, 249, cx + 4, 249, light, 1.2)
    for (const [r, w, c] of [
        [81, 14, black],
        [81, 11, leather],
        [85, 1.5, alloy],
        [78, 1, steel],
        [76, 0.8, 0x78403c]
    ]) {
        arc(g, cx, 252, r, r, c, 2.89, 6.55, w)
    }
    for (let j = 0; j < 62; j++) {
        const q = 3.18 + j * 0.05
        g.line(cx + 75 * cos(q), 252 + 75 * sin(q), cx + 76 * cos(q + 0.01), 252 + 76 * sin(q + 0.01), 0x9d5650, 0.47)
    }
    arc(g, cx, 252, 86, 86, light, 3.78, 4.87, 0.78)
    g.rect(cx - 3, 165, 6, 11, 0xab4738)
}

export function cockpit(a: Artwork) {
    const { front: g, p, back: b, rng: r } = a
    outside(a, 'city')
    b.fade(0, vy, W, 90, mix(p.shade, p.horizon, 0.32), p.dark)
    for (const d of [-1, 1]) {
        for (const j of [0, 1, 2]) {
            const v = vy - 0.2 * j,
                x = cx + d * 323
            b.line(cx, v, x, 192 - j * 11, j === 0 ? p.glass : j === 1 ? p.dark : p.stone, j === 0 ? 2.11 : 3)
        }
        b.line(cx, vy, cx + 276 * d, 202, p.gold, 1.82)
        for (let j = 0; j < 18; j++) {
            const k = 1 / (0.55 + 0.38 * j),
                m = 1 / (0.55 + 0.38 * (j + 1))
            const u = cx + d * k * 229,
                x = cx + d * m * 229
            b.poly(
                [
                    [x, vy + 9 * m],
                    [u, vy + 9 * k],
                    [u, vy + 39 * k],
                    [x, vy + 39 * m]
                ],
                mix(p.dark, p.horizon, 0.38 + 0.021 * j)
            )
            b.line(u, vy + 8 * k, u, vy + 42 * k, p.ink, k * 2.16)
            b.line(u, vy + 8 * k, x, vy + 8 * m, p.glass, 1.5 * k)
            b.line(u, vy + 29 * k, x, vy + 29 * m, p.stone, 1.25 * k)
            b.rect(u, vy + 17 * k, 1.76 * k, 6 * k, p.hot)
        }
    }
    b.animate('cruise', cx, vy, 1, 0)
    b.animate('wiper', cx, vy, 1, 0)
    g.rect(0, 0, W, 15, leather)
    for (const d of [-1, 1]) {
        const x = d < 0 ? 0 : 512
        g.poly(
            [
                [x, 8],
                [x - 60 * d, 14],
                [x, 136]
            ],
            steel
        )
        g.line(x - 56 * d, 15, x, 142, black, 6)
        g.line(x - 43 * d, 22, x, 116, alloy, 1.8)
        const u = d < 0 ? 60 : 358
        metal(a, g, u, 0, 99, 12, steel)
        g.rect(u + 27, 6, 46, 2, black)
    }
    g.rect(303, 0, 9, 34, p.ink)
    metal(a, g, 252, 18, 117, 32, black)
    g.fade(256, 22, 109, 23, p.air, p.horizon)
    for (let j = 0; j < 11; j++) {
        const u = 256 + j * 10,
            h = r.int(3, 11)
        g.rect(u, 40 - h, 8, h, p.shade)
        for (let k = 0; k < 3; k++) g.rect(u + 2 + k * 2, 38 - h, 1, 1, p.lit)
    }
    g.rect(256, 40, 109, 5, p.shade)
    for (const d of [-1, 1]) g.line(308, 40, 308 + d * 23, 45, p.glass, 0.89)
    vehicleEnd(a, g, 304, 45, 12, 0, 0xd6d7d9)
    g.rect(328, 50, 1, 21, p.ink)
    g.oval(328, 73, 6, 8, 0xbd5245)
    g.oval(327, 72, 3.1, 3.1, p.gold)
    g.path(
        [
            [326, 80],
            [326, 87],
            [323, 93]
        ],
        0x943535,
        1.24
    )
    g.path(
        [
            [330, 80],
            [330, 87],
            [331, 93]
        ],
        0x943535,
        1.24
    )
    g.poly(
        [
            [0, 181],
            [96, 174],
            [413, 174],
            [512, 181],
            [512, H],
            [0, H]
        ],
        black
    )
    g.fade(0, 183, W, 74, steel, leather)
    g.rect(0, 181, W, 2, alloy)
    for (let j = 0; j < 81; j++) g.rect(j * 6.37, 187, 4, 1, light)
    for (const x of [12, 310, 438]) {
        g.rect(x, 194, 65, 25, black)
        for (let j = 0; j < 6; j++) {
            g.rect(x + 1, 195 + j * 4, 63, 1.88, steel)
            g.rect(x + 2, 195 + j * 4, 62, 0.4, alloy)
        }
        for (let k = 0; k < 3; k++) g.rect(x + 12 + k * 21, 195, 1.48, 23, steel)
        g.rect(x + 21, 204, 21, 4.1, alloy)
        g.rect(x + 22, 204, 19, 1.1, milk)
    }
    g.rect(300, 188, 120, 69, leather)
    g.rect(305, 191, 111, 65, black)
    g.rect(324, 194, 74, 50, 0x163244)
    for (let k = 0; k < 6; k++) {
        g.line(333 + 11 * k, 196, 325 + 11 * k, 243, 0x27586a, 1.56)
        g.line(325, 196 + k * 7, 397, 204 + k * 7, 0x27586a, 1.38)
    }
    g.path(
        [
            [334, 242],
            [353, 223],
            [377, 225],
            [385, 194]
        ],
        0x78ddfc,
        2.14
    )
    g.poly(
        [
            [351, 218],
            [356, 232],
            [349, 229],
            [342, 230]
        ],
        0x5bc6ee
    )
    type(g, '3 KM', 328, 198, milk, 0.91)
    for (const x of [315, 407]) {
        for (let j = 0; j < 6; j++) g.rect(x - 3, 197 + j * 5.2, 6, 1.92, j % 2 ? light : alloy)
        g.ring(x, 237, 5.59, light, 1.1)
        g.oval(x, 237, 3.88, 3.88, steel)
    }
    for (let j = 0; j < 8; j++) g.rect(323 + j * 10, 248, 8, 4, j === 3 ? orange : steel)
    wheel(a)
    g.glow(cx - 10, 214, 83, p.gold, 0.079, 0.62)
}
