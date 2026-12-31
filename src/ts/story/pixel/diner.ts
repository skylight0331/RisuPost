import { Artwork, mix, PI, cos, sin, abs } from './paints'
import { View } from './perspective'
import { turned } from './lathe'
import { type } from './architecture'
import { roomShell, windowBay, interior, lightPatch } from './room'
import { metal, lip } from './surface'

function checker(a: Artwork) {
    const { p, front: g, view: v } = a
    for (let z = 0; z < 246; z += 22) {
        const far = v.scale(z),
            near = v.scale(z + 22)
        const y = v.v(v.base, far)
        if (y > 256) break
        for (let x = 4; x < 522; x += 22) {
            const light = (x - 4 + z) % 44 === 0
            const c = light ? mix(p.glass, 0xffecd9, 0.33) : mix(p.ink, p.stone, 0.22)
            g.poly(v.plane(x, x + 22, v.base, far, near), mix(c, p.ink, 0.18 - 0.1 * (far - 1)))
            g.line(...v.point(x, v.base, far), ...v.point(x, v.base, near), mix(c, 0x7c6572, 0.59), 0.68)
        }
        g.span(0, y, 512, p.stone)
    }
}
function player(a: Artwork, x: number, y: number) {
    const { front: g, p } = a
    g.oval(x, y + 97, 45, 8, p.ink)
    for (let j = 0; j < 9; j++) {
        const r = 34 - [0, 1, 3, 4, 8, 9, 10, 12, 14][j]
        const c = [p.ink, 0xdfb585, 0x702c29, 0xd96624, 0xffe57f, 0x641c2c, 0x82fedd, 0xb56a42, 0x341b2a][j]
        g.oval(x, y, r, r, c)
        g.rect(x - r, y, 2 * r, 94, c)
    }
    for (let i = 0; i < 18; i++) {
        const t = PI + (i * PI) / 17
        g.line(x + cos(t) * 27, y + sin(t) * 27, x + cos(t) * 30, y + sin(t) * 30, 0xfff9ba)
    }
    g.oval(x, y, 17, 15, 0x171421)
    g.ring(x, y, 13, p.stone)
    g.ring(x, y, 10, p.shade)
    g.oval(x, y, 6, 6, 0xc83528)
    g.oval(x, y, 1, 1, 0xffda9e)
    for (const d of [-1, 1]) {
        for (let j = 0; j < 15; j++) g.span(x + d * 28 - 2, y + 2 + 6 * j, 4, 0xffefd3)
        g.animate('light', x + d * 27, y + 59, 14, 0xff473b)
        metal(a, g, x + 27 * d - 7, y + 23, 14, 7, p.stone)
    }
    for (let j = 0; j < 5; j++) {
        for (const d of [-1, 1]) g.rect(x + d * 8 - 7, y + 14 + j * 3, 14, 2, (j + d) % 3 ? p.glass : 0xde5449)
    }
    for (let j = -3; j <= 3; j++) {
        g.line(x - 17, y + 57 + j * 5, x + 17, y + 64 + j * 5, 0xb77648, 0.72)
        g.line(x + 17, y + 57 + j * 5, x - 17, y + 64 + j * 5, 0xb77648, 0.72)
    }
    g.ring(x, y + 59, 15, 0xe7a45c, 2)
    g.ring(x, y + 59, 9, p.hot)
    g.rect(x - 36, y + 89, 72, 8, p.dark)
    g.rect(x - 35, y + 90, 70, 2, 0xe99464)
    g.animate('light', x, y, 12, 0xe33e3c)
}

function padded(a: Artwork, u: number, side: number, near: number) {
    const { front: g, p, view: v } = a
    const far = 1.033,
        back = 111,
        seat = 154,
        nose = u + side * 15
    const cream = mix(0xffedd6, p.sun, 0.31),
        red = mix(0xd02535, p.ink, p.night ? 0.25 : 0.08)
    const tx = (k: number) => v.u(u, k),
        ty = (k: number) => v.v(back, k)
    const x = tx(near),
        y = ty(near),
        bottom = v.v(v.base, near),
        width = 11 * near
    g.poly(v.plane(u - 11, u + 17, v.base, far, near + 0.08), p.ink)
    g.poly(
        [v.point(u - 6, back + 5, far), v.point(u, back, near), v.point(u, 163, near), v.point(u, 163, far)],
        0x5e1b30
    )
    // Sewn seams follow the same receding top edge as the seat.
    const rails = 11
    for (let i = 0; i < rails; i++) {
        const k = v.scale(v.depth(far) + (i * (v.depth(near) - v.depth(far))) / rails)
        const end = v.scale(v.depth(far) + ((i + 1) * (v.depth(near) - v.depth(far))) / rails)
        for (let j = 0; j < 5; j++) {
            const f = k + ((end - k) * j) / 5,
                mid = f + (end - k) / 5
            g.poly(
                [v.point(u, back + 3, f), v.point(u, back + 3, mid), v.point(u, seat, mid), v.point(u, seat, f)],
                j === 4 ? mix(red, p.ink, 0.35) : mix(red, p.sun, [0.16, 0.23, 0.08, 0.01][j])
            )
        }
        g.line(tx(k), ty(k) + 4 * k, tx(k), v.v(seat, k), 0x641727, 0.45)
        g.line(tx(k), ty(k) + 4 * k, tx(k), v.v(back + 21, k), 0xf15c49, 0.6)
    }
    for (let j = 0; j < 3; j++)
        g.line(tx(far), ty(far) + j * 2, tx(near), ty(near) + j * 2 * near, [cream, red, 0xfb7464][j], 1.8)
    g.poly(v.plane(u, nose, seat, far, near), mix(red, p.ink, 0.4))
    for (let j = 0; j < 23; j++) {
        const f = far + ((near - far) * j) / 23
        const k = far + ((near - far) * (j + 1)) / 23
        g.poly(
            v.plane(u + side * 3, nose, seat, f, k),
            mix(red, j % 4 === 3 ? p.dark : p.sun, j % 4 === 3 ? 0.18 : 0.06)
        )
    }
    for (const t of [0, 0.46, 0.92]) {
        g.line(
            ...v.point(u + side * (7 + t * 3), seat, far),
            ...v.point(u + side * (7 + t * 3), seat, near),
            mix(red, p.sun, 0.25 - t * 0.14),
            1.3
        )
    }
    const edge = v.u(nose, near),
        top = v.v(seat, near)
    g.fade(Math.min(x, edge), top, abs(edge - x), bottom - top, p.dark, p.ink)
    g.fade(Math.min(x, edge), top, abs(edge - x), 7 * near, red, 0x641e35)
    g.line(x, top, edge, top, cream, 1.5)
    const trim = width * 0.5
    g.oval(x, y + trim, trim + 1, trim + 2, p.ink)
    g.rect(x - trim - 1, y + trim, width + 2, bottom - y - trim, p.ink)
    for (let j = 0; j < 4; j++) {
        const h = trim - j * 1.21,
            shade = [cream, 0xa72632, 0xec5043, 0x991629][j]
        g.oval(x, y + trim, h, h, shade)
        g.rect(x - h, y + trim, h * 2, bottom - trim * 2 - y, shade)
    }
    g.glow(x - 2, y + trim * 1.5, trim * 1.62, 0xff7b65, 0.53, 2.3)
    for (let k = 0; k < 3; k++) g.span(x - trim * 0.65, y + trim * 2 + k * 3, trim * 1.32, cream)
    metal(a, g, x - trim, bottom - 7, width, 6, 0x807a86)
}

function lunch(a: Artwork, x: number, y: number, s: number) {
    const { front: g, p, rng: r } = a
    const o = (u: number, v: number, rx: number, ry: number, c: number) =>
        g.oval(x + s * u, y + s * v, s * rx, s * ry, c)
    o(1, 3, 20, 5, p.shade)
    o(0, 1.4, 20, 5, 0xfff2e3)
    o(0, 0.7, 18, 4, 0xe56352)
    o(0, 0.7, 17, 3.7, 0xffeac5)
    for (let i = 0; i < 10; i++) {
        const u = x + r.int(5, 14) * s,
            v = y + r.int(-3, 2) * s
        g.line(u, v, u + s * r.int(-6, 3), v - s * r.int(5, 10), i % 3 ? 0xffba42 : 0xf18619, 1.57 * s)
    }
    for (const [j, c] of [0xd77731, 0xffb650, 0x6f2d22, 0x893e27, 0xe64225, 0x517130, 0xbc5622].entries())
        o(-5, -j * 1.45, 10, j % 2 ? 2.8 : 2.1, c)
    g.poly(
        [
            [x - 14 * s, y - 5 * s],
            [x + 3 * s, y - 5 * s],
            [x - 3 * s, y - 0.5 * s]
        ],
        0xffc32f
    )
    for (let j = -3; j <= 3; j++) o(-5 + j * 3, -7 + (j % 2), 2, 1.5, 0x95b337)
    o(-5, -10, 10, 4.8, 0xdb7124)
    o(-6, -11, 8, 3.9, 0xffb650)
    for (let i = 0; i < 9; i++) g.shade(x + s * r.int(-11, -1), y + s * r.int(-13, -10), 0xffca6e, 0.57)
    for (let i = 0; i < 8; i++) g.dot(x + s * r.int(-11, -1), y + s * r.int(-13, -10), 0xffedaa)
    const u = x + 19 * s
    turned(
        g,
        u,
        y - 24 * s,
        [
            [0, 5 * s],
            [15 * s, 3 * s, 0.3],
            [18 * s, 1.5 * s],
            [21 * s, 2 * s],
            [22 * s, 4 * s, 0.62]
        ],
        0xf19083,
        p.stone,
        0xffefe3,
        0.23
    )
    g.oval(u, y - 24 * s, 5.4 * s, s, 0xfef3d7)
    for (let i = 0; i < 3; i++)
        g.oval(u + (i % 2) * s, y - (25 + i * 1.5) * s, (5 - i) * s, 1.5 * s, i % 2 ? 0xfbd3b6 : 0xfffbe8)
    g.line(u + s, y - 25 * s, u + 6 * s, y - 38 * s, 0xd63851, 1.1 * s)
    for (let i = 0; i < 4; i++) g.dot(u + (5 - i) * s, y - (36 - 2.3 * i) * s, p.sun)
    g.oval(u - s * 2, y - s * 29, s * 2, s * 2, 0xb30e28)
    g.dot(u - s * 2, y - s * 30, p.sun)
}
function booth(a: Artwork, x: number, index: number) {
    const { p, front: g, view: v } = a
    const near = 1.67,
        far = 1.055,
        w = 27,
        h = 137
    const top = v.v(h, near),
        u = v.u(x, near),
        bottom = v.v(v.base, near)
    const dark = mix(p.shade, 0x30252f, 0.49),
        white = mix(p.glass, 0xffeee1, 0.6)
    g.oval(u, bottom, 41, 8, p.ink)
    turned(
        g,
        u,
        top,
        [
            [0, 6],
            [bottom - top - 6, 6],
            [bottom - top - 2, 25],
            [bottom - top, 25, 0.12]
        ],
        0xadb5b6,
        p.dark,
        p.sun
    )
    for (const d of [-1, 1]) if (d * (x - v.x) > 0) padded(a, x + d * 35, -d, near + 0.07)
    g.poly(v.plane(x - w, x + w, h, far, near), white)
    for (const d of [-1, 1]) {
        for (let j = 1; j < 4; j++) {
            const u = x + d * w
            g.poly(v.plane(u - d * (j + 1), u - d * j, h, far, near), mix(white, p.shade, 0.24 - j * 0.06))
        }
    }
    g.poly(v.plane(x - 15, x + 15, h, 1.07, 1.128), mix(white, p.sun, 0.74))
    g.poly(v.plane(x - 13, x + 10, h, 1.135, 1.165), mix(white, p.sun, 0.36))
    for (const d of [-1, 1]) g.line(...v.point(x + d * w, h, far), ...v.point(x + d * w, h, near), dark, 1.2)
    const x0 = v.u(x - w, near)
    g.fade(x0, top, w * 2 * near, 8, 0x82959a, 0x445163)
    for (let j = 0; j < 3; j++) g.span(x0, top + j * 3, w * 2 * near, white)
    lip(a, g, x0, top + 8, w * 2 * near, 6)
    for (const d of [-1, 1]) {
        const [v1, v2] = v.point(x - d * 5, 136, 1.19)
        g.oval(v1, v2, 6, 1.14, dark)
        turned(
            g,
            v1,
            v2 - 18,
            [
                [0, 0.8],
                [4, 1.7],
                [6, 3],
                [17, 3.5]
            ],
            d === 1 ? 0xd74a34 : 0xffae1b,
            p.ink,
            p.sun,
            0.19,
            0.6
        )
        g.rect(v1 - 2, v2 - 9, 4, 4, p.sun)
    }
    if (index === 1) lunch(a, v.u(x, 1.5), v.v(135, 1.49), 1.36)
    else {
        const [u1, y1] = v.point(x - 10, h - 1, 1.39)
        metal(a, g, u1, y1 - 14, 16, 16, p.stone)
        g.rect(u1 + 4, y1 - 11, 8, 11, dark)
        g.rect(u1 + 5, y1 - 12, 6, 11, white)
        g.poly(
            [
                [u1 + 7, y1 - 12],
                [u1 + 8, y1 - 19],
                [u1 + 12, y1 - 12]
            ],
            p.sun
        )
    }
    for (const d of [-1, 1]) if (d * (x - v.x) <= 0) padded(a, x + d * 35, -d, near + 0.07)
    g.glow(u - 7, top - 25, 75, 0xffbb73, 0.23, 0.67)
}
export function diner(a: Artwork) {
    const { front: g, p } = a,
        m = interior(a)
    const v = new View(190, 70, 161)
    roomShell(a, { view: v, roof: 31, side: 39, floor: 'tile', wall: mix(0x428b8b, p.stone, 0.34) })
    checker(a)
    windowBay(a, 54, 43, 275, 94, 5, false, false, false)
    metal(a, g, 42, 131, 297, 23, 0x578385, 9)
    for (let j = 0; j < 3; j++) g.rect(41, 131 + j * 3, 295, 2, j % 2 ? p.stone : 0xffeabd)
    for (let j = 0; j < 13; j++) g.rect(43, 20 + 3 * j, 425, 3, mix(j % 2 ? 0xc23031 : 0xe2754b, p.shade, 0.15))
    for (const y of [23, 27, 53]) g.rect(44, y, 423, 2, 0xffde9c)
    for (let i = 0; i < 22; i++) {
        const x = i * 19.6 + 52
        g.oval(x, 38, 2.85, 2.85, 0x8e2733)
        g.oval(x, 37, 2.1, 2.1, 0xffe797)
        if (i % 3 === 0) g.animate('light', x, 37, 8, p.hot)
    }
    for (let i = 0; i < 8; i++) {
        const x = 397 + i * 10
        metal(a, g, x, 64, 9, 92, 0x6399a2)
        g.span(x + 1, 66, 7, p.sun)
    }
    player(a, 370, 75)
    for (const x of [83, 209, 305]) {
        g.rect(x, 0, 2, 75, p.ink)
        turned(
            g,
            x,
            68,
            [
                [0, 3],
                [4, 6, 0.4],
                [6, 6],
                [13, 16],
                [19, 20, -0.4]
            ],
            0xa43731,
            p.ink,
            0xffc486,
            0.12,
            0.72
        )
        g.oval(x, 87, 20, 3, 0xffebb6)
        g.oval(x, 87, 7, 5, p.sun)
        g.glow(x, 87, 48, 0xffb969, 0.57)
    }
    const text = 0xe64042
    g.oval(205, 31, 64, 24, p.ink)
    g.oval(205, 30, 61, 23, 0xf3a272)
    g.oval(205, 30, 58, 20, 0x183f51)
    for (let i = 0; i < 4; i++) type(g, 'DINER', 161 + (i % 2), 19 + Math.floor(i / 2), i === 3 ? 0xffefd5 : text, 3)
    g.glow(205, 29, 80, 0xff653c, 0.25, 0.4)
    g.animate('light', 184, 26, 13, 0xff4e47)
    for (const x of [38, 490]) {
        const d = x < 128 ? -1 : 1
        g.line(x, 55, x + d * 46, 42, 0xff8e59, 3)
        g.line(x, 24, x + d * 31, 11, m.paper, 2)
    }
    lightPatch(a, 54, 162, 251, 94, 5)
    booth(a, 108, 0)
    booth(a, 279, 2)
    booth(a, 195, 1)
    g.glow(196, 102, 82, 0xffbb5e, 0.18, 0.87)
    for (const x of [122, 268]) {
        g.glow(x, 215, 102, p.ink, 0.43 * (1 - p.light), 0.91)
        g.glow(x, 142, 39, 0xff8661, 0.27, 0.88)
    }
}
