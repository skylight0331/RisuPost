import { Artwork, cos, sin, PI } from './paints'
import { interior } from './room'
import { turned } from './lathe'
import { phones } from './soundRoom'
import { type } from './architecture'
import { metal } from './surface'
import { monitor } from './furniture'

const panel = 0x182137,
    slate = 0x303755,
    grey = 0x8292b2,
    white = 0xe9e9e4,
    salmon = 0xff8b74,
    mint = 0x74d7c0,
    lilac = 0xb796ed
const chips = [salmon, 0x75bfff, 0xf2b354, mint, lilac, 0xe785bf]
export function station(a: Artwork, x: number, y: number, w: number, s: number, k: number) {
    const { front: g, rng: r, p } = a
    const u = x + 4 * s,
        v = y - 3 * s
    const h = s * 21,
        width = w * 0.72
    g.rect(u + 0.46 * width, v - h * 0.43, 4 * s, 0.49 * h, p.dark)
    g.rect(u + width * 0.28, v - s, width * 0.44, 2 * s, p.ink)
    const left = u + s,
        top = v - 27 * s
    const bounds = (dx: number, dy: number, dw: number, dh: number, c: number) =>
        g.rect(left + dx * s, top + dy * s, dw * s, dh * s, c)
    bounds(-1, -1, 47.7, 24, p.ink)
    bounds(-0.67, -1, 47, 0.51, grey)
    bounds(0, 0, 45.6, 20.7, panel)
    bounds(0, 0, 45.6, 2.7, slate)
    for (let i = 0; i < 3; i++) bounds(1 + i * 1.33, 0.7, 0.82, 0.77, chips[i])
    for (let j = 0; j < 5; j++) bounds(0.74, 4.7 + j * 3.12, 2.23, 2, chips[(k + j) % 6])
    if (k % 3 === 1) {
        bounds(4, 3, 41, 17.25, white)
        for (let j = 0; j < 6; j++) bounds(4.2, 4.1 + j * 2.69, 10.77, 0.81, grey)
        for (let i = 0; i < 7; i++) {
            const h = 3 + 10 * r.unit()
            bounds(17 + 3.88 * i, 19.34 - h, 2.54, h, i % 2 === 0 ? 0x67a7b3 : 0xe99660)
        }
    } else if (k % 3 === 2) {
        for (let j = 0; j < 7; j++) {
            const u = 4.55 + (j % 4) * 2.24
            bounds(u, 4 + j * 2.3, 4.77, 1.1, chips[(k + j) % 6])
            bounds(u + 6, 4 + j * 2.3, 4 + 11 * r.unit(), 0.85, white)
            bounds(u + 22, 4 + j * 2.3, 2.83, 0.85, mint)
        }
    } else {
        for (let i = 0; i < 3; i++) {
            const u = 4.42 + 13.51 * i
            bounds(u, 3.77, 12.17, 1.65, chips[i])
            for (let k = 0; k < 3 - (i % 2); k++) {
                const y0 = 6.27 + k * 4.81
                bounds(u, y0, 12.17, 4.18, slate)
                bounds(u + 0.54, y0 + 0.9, 5 + r.unit() * 5, 0.71, white)
                bounds(u + 0.58, y0 + 2.41, 3, 0.81, chips[i])
                bounds(u + 9.5, y0 + 2.33, 1.81, 1.1, grey)
            }
        }
    }
    for (let i = 0; i < 4; i++) bounds(23 + i * 3.58, 21.54, 1.64, 0.47, salmon)
    bounds(2, 27, 38, 3.27, panel)
    for (let j = 0; j < 3; j++) for (let i = 0; i < 17; i++) bounds(2.71 + i * 2.16, 27.32 + 0.94 * j, 1.69, 0.59, grey)
    g.oval(x + 49 * s, y - 2 * s, 3 * s, 1.57 * s, p.shade)
    for (let j = 0; j < 3; j++) {
        const u = x + (54 + j * 3.18) * s,
            h = r.int(8, 13) * s
        g.rect(u, y - h - 2 * s, s * 3, h, chips[(k + j) % 6])
        g.rect(u + s * 0.51, y - h, s * 1.92, h * 0.39, white)
        g.oval(u + s * 1.42, y - s * 3.66, s * 0.51, s * 0.49, p.ink)
    }
    if (k % 4 === 1) g.animate('light', u + width - s * 2, top + s * 21.84, s * 2.3, mint)
}
export function artworkDesk(a: Artwork) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    monitor(a, g, 198, 164, 91, 63, false)
    const x = 200,
        y = 94
    g.rect(x, y, 87, 56, panel)
    g.rect(x, y, 87, 4, slate)
    type(g, 'INK', 202, 95, mint, 0.39)
    for (let j = 0; j < 9; j++) {
        g.rect(x + 1, y + 6 + j * 5, 4, 4, slate)
        g.line(x + 2, y + 9 + j * 5, x + 3.72, y + 7 + j * 5, j === 3 ? mint : white, 0.67)
    }
    // Original mouse-eared sketch on the editor's drawing layer.
    g.rect(207, 99, 57, 49, 0xffe7c4)
    g.oval(236, 124, 22, 22, 0xee9782)
    const navy = 0x33314f
    g.oval(234, 143, 12, 5.44, navy)
    g.rect(217, 148, 34, 1, panel)
    for (const d of [-1, 1]) {
        g.oval(235 + 12 * d, 116, 6.37, 6.76, navy)
        g.oval(235 + 12 * d, 116, 4.23, 4.22, salmon)
    }
    g.oval(235, 128, 16, 14, navy)
    for (const d of [-1, 1]) {
        const u = 235 + 6 * d
        g.oval(u, 126, 2.37, 3.1, white)
        g.oval(u, 125, 1.19, 2.19, navy)
        for (let i = -1; i <= 1; i++) g.line(u + 3 * d, 131 + i, 235 + 20 * d, 131 + i * 3, white, 0.43)
        g.oval(235 + 2.68 * d, 133, 3, 2, 0xffe7c4)
    }
    g.oval(235, 131, 2.13, 1.62, salmon)
    g.poly(
        [
            [223, 138],
            [232, 141],
            [245, 139],
            [243, 143],
            [227, 146]
        ],
        0x5cc8ad
    )
    g.oval(222, 140, 4.2, 3.47, mint)
    for (let j = 0; j < 24; j++) {
        const q = (2 * PI * j) / 24
        g.oval(276 + 7 * cos(q), 109 + 7 * sin(q), 1.72, 1.68, chips[Math.floor(j / 4)])
    }
    g.rect(272, 105, 8, 8, 0x56aba0)
    for (let j = 0; j < 4; j++) {
        g.rect(266, 120 + j * 6.67, 19, 5.79, j === 2 ? 0x58647e : slate)
        g.oval(268, 123 + j * 6.67, 1, 0.64, white)
        g.rect(271, 121 + j * 6.67, 3.51, 3.55, chips[j])
        g.rect(276, 122 + j * 6.67, 7, 1, white)
    }
    g.oval(232, 167, 35, 4, m.dark)
    g.poly(
        [
            [208, 160],
            [259, 160],
            [264, 174],
            [204, 174]
        ],
        panel
    )
    g.poly(
        [
            [211, 161],
            [257, 161],
            [260, 172],
            [208, 172]
        ],
        slate
    )
    for (let k = 0; k < 6; k++) g.rect(211 + k * 3, 162, 2, 0.7, white)
    g.line(230, 170, 264, 160, grey, 2.2)
    g.line(231, 169, 263, 159, white, 0.64)
    for (let k = 0; k < 12; k++) {
        const u = 293 + r.int(-9, 11),
            h = 129 + r.int(-6, 8)
        g.line(294, 164, u, h, chips[k % 6], 1.68)
        g.line(u, h, u, h - 2.43, white, 1.16)
    }
    turned(
        g,
        294,
        145,
        [
            [0, 9],
            [19, 7],
            [22, 6]
        ],
        0x488dae,
        p.dark,
        p.glass
    )
    for (let j = 0; j < 4; j++) g.oval(297, 150 + 4 * j, 1.21, 1.24, white)
    phones(a, 358, 171, 0.74, mint)
    g.glow(238, 123, 58, p.lit, 0.12)
}

export function corridorProps(a: Artwork, x: number, school: boolean) {
    const { front: g, p, view: v } = a,
        m = interior(a)
    const s = school ? 0x38565c : 0x315578
    for (let j = 0; j < 3; j++) {
        const u = x - 41 + 30 * j
        g.rect(u, 129, 22, 9, p.shade)
        g.rect(u + 1, 129, 19, 7, m.paper)
        for (let k = 0; k < 6; k++) g.rect(u + 1 + k * 3.04, 130, 1.08, 5, grey)
    }
    // Signs stick out horizontally from the door frames, in the same
    // camera as the corridor windows. The last sign can be partly cropped.
    for (let k = 2; k < 9; k += 2) {
        const near = v.scale(36 * k + 4.3)
        const u = v.u(x + 46, near),
            y = v.v(89, near)
        const left = u - 13 * near
        g.rect(u - 7 * near, y - near, 7 * near, 2.42 * near, p.ink)
        g.rect(left, y - 3.72 * near, 11 * near, 6.24 * near, p.ink)
        g.rect(left + 0.26 * near, y - 3.48 * near, 10.38 * near, 5.37 * near, s)
        g.rect(left + 0.41 * near, y - 3.19 * near, 10 * near, 0.42 * near, m.paper)
        type(g, school ? '2-' + k / 2 : String(305 - k / 2), left + 1.31 * near, y - 2.28 * near, m.paper, 0.45 * near)
    }
    if (school) {
        const u = x + 38
        metal(a, g, u - 7, 117, 12, 26, 0xb74336)
        g.rect(u - 5, 119, 8, 6, m.paper)
        g.oval(u - 1, 133, 3, 3, p.dark)
        g.oval(u - 1, 133, 2, 2, p.hot)
        for (const z of [23, 33, 43, 53, 63]) {
            const k = v.scale(z),
                w = v.u(x - 38, k),
                h = v.v(136, k)
            g.rect(w, h - k * 12, 4.5 * k, 12 * k, slate)
            g.line(w, h - k * 12, w + 9 * k, h - k * 7, grey, 2 * k)
        }
    } else {
        for (const u of [x - 22, x + 20]) g.rect(u, 26, 1.29, 28, p.dark)
        g.rect(x - 31, 52, 62, 17, p.dark)
        g.rect(x - 30, 53, 60, 14, s)
        g.rect(x - 30, 66, 60, 1.55, mint)
        type(g, '3F', x - 26, 55, white, 1.23)
        type(g, '301', x - 7, 57, white, 0.91)
        g.path(
            [
                [x + 20, 56],
                [x + 25, 60],
                [x + 20, 64]
            ],
            mint,
            1.53
        )
        g.rect(x + 12, 59, 13, 1.72, mint)
        g.glow(x, 60, 31, 0x7cbce7, 0.22, 0.57)
        const q = x + 46
        g.poly(
            [
                [q + 5, 152],
                [q + 19, 152],
                [q + 25, 178],
                [q + 5, 178]
            ],
            m.dark
        )
        g.poly(
            [
                [q + 4, 152],
                [q + 19, 152],
                [q + 13, 178],
                [q - 4, 178]
            ],
            0xd49c3e
        )
        g.line(q + 6, 154, q + 18, 154, white)
        g.poly(
            [
                [q + 10, 156],
                [q + 13, 164],
                [q + 4, 164]
            ],
            slate
        )
        g.rect(q + 8.8, 159, 1, 3, white)
        for (let j = 0; j < 3; j++) g.rect(q + 1 - j * 0.64, 167 + 2.32 * j, 11, 1.11, slate)
    }
    const u = x - (school ? 22 : 42),
        h = school ? 66 : 82
    g.rect(u - 76, h - 1, 76, 3.19, p.ink)
    g.rect(u - 76, h - 1, 76, 0.6, grey)
    g.oval(u, h, 14.83, 14.5, slate)
    g.oval(u, h, 13, 13, m.paper)
    for (let j = 0; j < 12; j++) g.oval(u + 10.93 * cos(j * 0.5236), h + 10.93 * sin(j * 0.5236), 0.81, 0.81, slate)
    g.animate('clock', u, h, 9, slate)
    g.animate('motes', x - 32, 109, 101, p.sun, 82)
}
