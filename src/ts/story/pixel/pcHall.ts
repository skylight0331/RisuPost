import { Artwork, mix, PI, sin, cos, max, type Point } from './paints'
import { project, type } from './architecture'
import { textureLayer } from './definition'
import { roomShell } from './room'
import { View } from './perspective'
import { arc } from './lathe'
import { phones } from './soundRoom'

const dark = 0x0c0f21,
    blue = 0x5ae6fa,
    pink = 0xee51b0,
    slate = 0x333757
const palette = [blue, 0x9362ed, 0xf15c91, 0xa758e1, 0x58f2b7]

function screen(a: Artwork, hue: number, i: number) {
    const g = textureLayer(a.front, 132, 84)
    const { p, rng: r } = a
    g.rect(0, 0, 132, 84, dark)
    g.fade(3, 3, 126, 73, 0x180e37, mix(0x293973, hue, 0.46))
    for (let k = 0; k < 96; k++) g.shade(r.int(5, 125), r.int(5, 55), p.glass, r.unit() * 0.81)
    const x = i % 3 === 2 ? 54 : 86,
        y = i % 3 === 2 ? 35 : 29
    g.oval(x, y, 14, 14, hue)
    g.glow(x, y, 32, hue, 0.48)
    for (let n = 0; n < 3; n++)
        for (let k = 3; k < 129; k++) {
            const v =
                47 + 9 * n + 5 * sin(k * 0.041 + i * 0.94 + 1.8 * n) + 4 * cos(k * 0.213 + n) + 1.42 * sin(k * 0.74)
            g.rect(k, v, 1, 74 - v, mix(0x160e3f, hue, 0.34 - 0.14 * n))
        }
    for (let j = 0; j < 5; j++) {
        g.rect(6, 7 + j * 11, 6, 6, j % 2 ? 0x6b79d6 : 0x47bdca)
        g.rect(7, 8 + j * 11, 3, 2, j === 0 ? p.sun : hue)
        g.span(6, 14 + j * 11, 6, p.glass)
    }
    if (i % 3 === 1) {
        g.rect(26, 20, 78, 39, dark)
        g.rect(26, 20, 78, 5, hue)
        for (let j = 0; j < 6; j++) {
            const u = 29 + (j % 3) * 24,
                v = 28 + Math.floor(j / 3) * 15
            g.fade(u, v, 20, 12, palette[(i + j) % 5], slate)
            g.oval(u + 11, v + 6, 3.3, 3.41, p.ink)
            g.span(u + 7, v + 10, 8, p.sun)
        }
    }
    g.rect(3, 72, 126, 4, 0x141937)
    for (let j = 0; j < 8; j++) g.rect(41 + j * 6, 73, 3, 2, palette[j % 5])
    g.oval(122, 80, 1, 1, hue)
    g.span(55, 79, 24, 0x4b5379)
    return g
}
const vx = -190,
    vy = 861,
    eye = 58
// The desks and the keyboards are two orthogonal axes in one room.
// Advancing down the row and pulling a chair out both reduce the depth.
function station(a: Artwork, index: number) {
    const { front: g, p } = a
    const hue = palette[(index + 12) % 5],
        accent = palette[(index + 13) % 5]
    const unit = (x: number) => (x + index * 192) / 579
    const at = (x: number, y: number, z = 0): Point => {
        const u = unit(x),
            v = z / 617,
            k = 1 / (1 - u - v)
        return [(337 - vx * u - vy * v) * k, eye + (y - eye) * k]
    }
    const scale = (x: number, z = 0) => 1 / (1 - unit(x) - z / 617)
    const k = scale(0)
    function top(x: number, y: number, z: number, w: number, h: number, c: number) {
        g.poly([at(x, y, z), at(x + w, y, z), at(x + w, y, z + h), at(x, y, z + h)], c)
    }
    const panel = (x: number, y: number, w: number, h: number, c: number, z = 0) => {
        g.poly([at(x, y, z), at(x + w, y, z), at(x + w, y + h, z), at(x, y + h, z)], c)
    }
    panel(-96, -18, 192, 256, slate, -19)
    for (let j = 0; j < 9; j++) panel(-96 + j * 22, -13, 21, 209, mix(dark, hue, j % 2 ? 0.069 : 0.01), -18)
    for (const t of [7, 25, 33]) g.line(...at(-96, t, -12), ...at(96, t, -12), t === 33 ? hue : accent, 1.91 * k)
    for (let n = 0; n < 3; n++)
        g.path([at(-78 + n * 11, 12, -6), at(-69 + n * 11, 19, -6), at(-78 + n * 11, 26, -6)], hue, k * 2.1)
    panel(-22, 9, 25, 16, dark)
    const [xx, yy] = at(-18, 13)
    type(g, String(12 - index), xx, yy, hue, k * 1.19)
    panel(-96, 152, 192, 115, mix(dark, slate, 0.38), 103)
    for (const x of [-94, -38, 39, 91]) {
        panel(x, 164, 5, 77, 0x202038, 103.1)
        panel(x, 164, 0.92, 77, 0x343457, 103.2)
    }
    for (let j = 0; j < 8; j++) panel(-67, 173 + j * 3, 18, 1.36, 0x222b49, 103.2)
    panel(-26, 176, 49, 21, dark, 103.5)
    for (let j = 0; j < 3; j++) {
        panel(-22 + j * 8, 182, 6, 3, 0x3a4969, 103.51)
        panel(-21 + j * 8, 182, 4, 1.51, dark, 103.52)
    }
    const [sx, sy] = at(13, 186, 104)
    g.oval(sx, sy, 4.19 * k, 4.21 * k, 0x091123)
    g.ring(sx, sy, 3.1 * k, hue, 0.76 * k)
    g.glow(sx, sy, 19 * k, hue, 0.2)
    g.glow(...at(0, 169, 104), 92 * k, hue, 0.19, 0.23)
    top(-96, 152, -1, 192, 105, mix(0x2e3155, p.ink, 0.35))
    top(-96, 152, 5, 192, 12, mix(hue, p.ink, 0.7))
    g.line(...at(-96, 152, 103), ...at(96, 152, 103), hue, 1.82 * k)
    g.line(...at(-96, 161, 103), ...at(96, 161, 103), accent, k)
    // Mid tower. Through the side panel both cooler rims are visible.
    panel(57, 53, 37, 99, 0x11152b)
    panel(60, 56, 31, 90, 0x232b50)
    const f = scale(75)
    for (let j = 0; j < 2; j++) {
        const [u, v] = at(75, 82 + j * 34)
        g.oval(u, v, 13 * f, 14 * f, p.ink)
        if (index < -1)
            for (let i = 0; i < 7; i++) {
                const t = (i * PI) / 3.5
                g.poly(
                    [
                        [u, v],
                        [u + 12 * f * cos(t), v + 12 * f * sin(t)],
                        [u + 10 * f * cos(t + 0.43), v + 10 * f * sin(t + 0.43)]
                    ],
                    0x373a69
                )
            }
        for (let i = 0; i < 4; i++)
            arc(g, u, v, 11.42 * f, 12.93 * f, palette[(j + i + 1) % 5], i * PI * 0.5, i * PI * 0.5 + 1.55, 1.42 * f)
        g.oval(u, v, 4.1 * f, 4.1 * f, slate)
        if (index >= -1) g.animate('fanwheel', u, v, 9.6 * f, hue)
        g.glow(u, v, 28 * f, j ? pink : blue, 0.32)
        g.animate('light', u, v, 6 * f, j ? accent : hue)
    }
    for (let n = 0; n < 4; n++) panel(66 + n * 5, 61, 3, 1.83, n ? slate : blue)
    panel(-19, 118, 11, 32, p.ink, 9)
    top(-32, 151, 6, 42, 19, p.ink)
    g.line(...at(-32, 151, 25), ...at(10, 151, 25), accent, 1.44 * k)
    const start = at(-78, 136, 12),
        end = at(53, 136, 12)
    const layer = screen(a, hue, index + 12)
    project(
        g,
        layer,
        132,
        84,
        start[0],
        end[0],
        start[1],
        end[1],
        eye,
        dark,
        max(0, -index * 0.06),
        84 * scale(-78, 12)
    )
    top(-72, 151, 36, 144, 53, 0x100f20)
    for (let j = 0; j < 2; j++) {
        const c = j === 1 ? accent : hue
        g.line(...at(-71, 151, 37 + 50 * j), ...at(70, 151, 37 + 50 * j), c, 0.96 * k)
    }
    for (let j = 0; j < 5; j++)
        for (let n = 0; n < 15; n++) {
            const u = -66 + n * 6,
                z = 42 + j * 7
            if (j === 4 && n > 4 && n < 10) continue
            const w = j === 4 && n === 4 ? 35 : 5
            top(u, 150, z, w, 6, palette[(j + Math.floor(n / 4)) % 5])
            top(u + 0.44, 149.7, z, w - 0.8, 5, 0x35385a)
            g.line(...at(u + 2, 149.5, z + 2), ...at(u + 3, 149.5, z + 2), p.glass, 0.67 * k)
        }
    const [mx, my] = at(44, 149, 69)
    g.oval(mx, my, 9 * k, 4 * k, dark)
    g.oval(mx, my - 1.91 * k, 8 * k, 4.5 * k, 0x4d4872)
    g.line(mx - 1.1 * k, my - 5.3 * k, mx - 2.9 * k, my - 1.2 * k, hue, 1.21 * k)
    g.line(...at(-94, 146), ...at(-94, 151, 99), accent, 1.6 * k)
    const [u, v] = at(-74, 148, 31)
    g.rect(u - 1 * k, v - 17 * k, 2 * k, 22 * k, 0x51506e)
    phones(a, u, v - 7 * k, 0.84 * k, hue)
    g.glow(...at(-20, 99), 68 * k, hue, 0.26, 0.83)
    g.glow(...at(6, 152, 84), 81 * k, accent, 0.29, 0.41)
    g.line(...at(-94, 36), ...at(-94, 146), dark, 4 * k)
    if (index === 0) {
        const [xx, yy] = at(67, 150, 35)
        g.oval(xx + 4, yy, 14, 3.38, p.ink)
        g.poly(
            [
                [xx - 10, yy - 29],
                [xx + 10, yy - 29],
                [xx + 8, yy],
                [xx - 7, yy]
            ],
            0x774875
        )
        g.poly(
            [
                [xx - 8, yy - 29],
                [xx + 6, yy - 29],
                [xx + 5, yy],
                [xx - 6, yy]
            ],
            0xa264a7
        )
        g.rect(xx - 8, yy - 22, 16, 8, 0xdab6cb)
        g.rect(xx - 4, yy - 20, 8, 4, 0x814f85)
        g.oval(xx, yy - 29, 10, 3, 0x9297b3)
        g.oval(xx, yy - 30, 8, 2, 0xcec2d9)
        g.line(xx + 1, yy - 30, xx + 6, yy - 50, pink, 1.5)
    }
    const [cx, cy] = at(-60, 155, 169)
    if (index !== 1) seat(a, cx, cy, k * 1.15, hue)
}

function seat(a: Artwork, x: number, y: number, k: number, c: number) {
    const { front: g, p } = a
    const pos = (u: number, v: number): Point => [x + u * k, y + v * k]
    const body: Point[] = [
        [-27, -5],
        [-26, -34],
        [-35, -53],
        [-31, -80],
        [-21, -85],
        [-15, -104],
        [15, -104],
        [24, -84],
        [32, -79],
        [34, -55],
        [26, -36],
        [26, -13],
        [35, 2],
        [28, 14],
        [-24, 14]
    ]
    g.rect(x - k * 3, y, 6 * k, 36 * k, dark)
    for (const u of [-21, -13, 16, 26]) {
        g.line(...pos(0, 29), ...pos(u, 36), dark, k * 3)
        g.oval(...pos(u, 38), 4 * k, 4 * k, p.ink)
    }
    g.poly(
        body.map(([u, v]) => pos(u, v)),
        p.ink
    )
    g.poly(
        body.map(([u, v]) => pos(u * 0.92, v * 0.977)),
        0x2c2840
    )
    for (const d of [-1, 1]) {
        g.path(
            [
                pos(d * 24, -19),
                pos(d * 22, -39),
                pos(d * 29, -61),
                pos(d * 28, -76),
                pos(d * 16, -83),
                pos(d * 13, -98)
            ],
            c,
            1.64 * k
        )
        g.path([pos(d * 15, -35), pos(d * 20, -72), pos(d * 7, -81)], 0x414467, 2 * k)
        g.oval(...pos(d * 10, -73), 7 * k, 3 * k, dark)
        g.line(...pos(d * 7, -40), ...pos(d * 14, -49), 0x53416a, k)
        g.line(...pos(d * 28, 4), ...pos(d * 37, -6), dark, k * 3)
        g.rect(...pos(d * 37 - 6, -10), 13 * k, 6 * k, dark)
    }
    for (let j = 0; j < 5; j++) {
        const h = -38 + 6 * j
        g.path([pos(-22, h - 4), pos(-7, h + 2), pos(8, h + 2), pos(22, h - 4)], 0x191832, k * 1.42)
        g.path([pos(-22, h - 4.6), pos(-7, h + 1.4), pos(8, h + 1.4), pos(22, h - 4.6)], 0x514367, 0.44 * k)
    }
    g.rect(x - 16 * k, y - 95 * k, 32 * k, 11 * k, 0x14162c)
    g.oval(x, y - 88 * k, 16 * k, 7 * k, 0x211f35)
    g.line(...pos(-5, -89), ...pos(5, -89), c, k * 1.46)
    g.glow(x, y - 64 * k, 41 * k, c, 0.19, 0.93)
}
export function gaming(a: Artwork) {
    roomShell(a, { side: 54, view: new View(256, 58, 190), floor: 'tile' })
    a.front.fade(0, 0, 512, 256, dark, slate)
    for (let i = -8; i <= 1; i++) station(a, i)
    seat(a, 493, 257, 1.42, pink)
}
