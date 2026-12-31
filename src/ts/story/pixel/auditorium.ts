import { salon } from './salon'
import { club } from './nightClub'
import { gaming } from './pcHall'
import { operaSet } from './concert'
import { textureLayer } from './definition'
import { Artwork, W, H, PI, min, abs, sin, cos, mix, type Point } from './paints'
import { timber, metal } from './surface'
import { View } from './perspective'
import { interior, roomShell, light } from './room'
import { type, project } from './architecture'
import { framed } from './furniture'
import { undersea } from './other'

import { seating, proscenium, stageProps } from './props'

export function stage(a: Artwork) {
    const { p, front: g, rng: r } = a
    const film = a.is('cinema'),
        dome = a.is('planetarium'),
        opera = a.is('opera')
    const t = new View(256, 87, 177, 305)
    roomShell(a, { view: t, side: 49, roof: 12, wall: 0x261d37, floor: 'carpet' })
    const cx = t.x
    g.rect(0, 0, W, 180, p.ink)
    const curtain = opera ? 0xa23042 : film ? 0x42264f : 0x963252
    if (dome) {
        g.fade(0, 0, W, 158, 0x10123c, 0x574b8a)
        const blue = 0x84d6f1
        for (let i = 0; i < 1500; i++) g.shade(r.int(0, 511), r.int(0, 151), 0xeef4ff, r.unit() * 0.85)
        for (let k = -9; k <= 9; k++) {
            let last: Point = [cx, 0]
            for (let j = 0; j <= 157; j++) {
                const u = cx + sin((42 + j) * 0.008) * k * 51
                if (j) g.line(...last, u, j, 0x34335d)
                last = [u, j]
            }
        }
        for (let j = 0; j < 3; j++)
            for (let u = 0; u < W; u++) {
                const v = 29 + j * 51 - (u - cx) ** 2 * 0.00052
                g.dot(u, v, 0x423e7c)
            }
        for (let i = 0; i < 5; i++) {
            let x = i * 103 + 5,
                v = r.int(16, 69)
            for (let j = 0; j < 6; j++) {
                const u = x + r.int(11, 28),
                    y = r.int(14, 116)
                g.line(x, v, u, y, 0x767ac9)
                g.oval(x, v, 2, 2, p.glass)
                g.glow(x, v, 18, blue, 0.53)
                g.animate('light', x, v, 4, blue)
                x = u
                v = y
            }
        }
        g.oval(260, 143, 32, 32, p.ink)
        g.ring(260, 143, 30, 0x322d56)
        for (let i = 0; i < 12; i++) {
            const u = 261 + cos((i * PI) / 6) * 23,
                v = 143 + sin((i * PI) / 6) * 23
            g.oval(u, v, 4, 4, 0x514d8b)
            g.oval(u, v, 2, 2, blue)
        }
        g.rect(252, 136, 18, 46, p.ink)
        g.glow(cx, 126, 184, blue, 0.25, 0.31)
    } else {
        const span = film ? 160 : opera ? 132 : 146
        for (let x = 0; x < W; x++) {
            const c = mix(
                film || opera ? curtain : 0x413052,
                p.ink,
                0.36 + sin(x * 0.086) * 0.12 + sin(x * 0.315) * 0.16
            )
            g.rect(x, 0, 1, 169, c)
        }
        if (!film) proscenium(a, cx, span, curtain)
        if (film) {
            g.rect(89, 11, 334, 149, 0x0a0813)
            g.fade(94, 17, 324, 135, 0x6a89af, 0xe6c8a3)
            for (let i = 0; i < 2; i++)
                for (let u = 94; u < 418; u++) {
                    const y = 101 + i * 27 + sin(u * 0.023 + i) * 12 + sin(u * 0.083) * 4
                    g.rect(u, y, 1, 152 - y, i ? 0x35415a : 0x687698)
                }
            g.oval(cx + 55, 82, 17, 17, 0xffe2af)
            for (let k = 0; k < 5; k++) {
                const u = 143 + k * 14,
                    y = 49 - abs(k - 2) * 7
                g.path(
                    [
                        [u - 4, y],
                        [u, y + 2],
                        [u + 4, y - 1]
                    ],
                    0x413347
                )
            }
            for (const d of [-1, 1]) {
                const x = cx + d * 208
                for (const v of [33, 104]) {
                    metal(a, g, x - 10, v, 20, 30, 0x151123)
                    for (const h of [7, 20]) {
                        g.oval(x, v + h, 6, 6, p.ink)
                        g.ring(x, v + h, 4, p.shade)
                    }
                }
                g.rect(x - 16, 79, 32, 11, 0x346958)
                type(g, 'EXIT', x - 11, 81, p.glass)
                g.glow(x, 84, 31, p.mint, 0.27, 0.51)
            }
            g.flecks(r, 98, 24, 316, 116, 700, p.sun, 0.19, 3)
            g.glow(cx, 86, 243, p.glass, 0.24, 0.52)
            g.animate('motes', cx, 12, 309, p.glass, 130)
        } else {
            const stage = opera ? 0x995d43 : 0x745050
            timber(a, g, cx - 163, 140, 326, 22, stage)
            g.span(cx - 163, 141, 325, p.gold)
            for (let j = -3; j <= 3; j++) {
                const u = cx + j * 37
                g.oval(u, 151, 3, 2, p.sun)
                g.glow(u, 149, 37, p.gold, 0.64, 0.6)
            }
            for (let j = -1; j <= 1; j++) {
                const x = cx + j * 87
                g.rect(x - 8, 16, 16, 7, p.ink)
                g.span(x - 6, 23, 13, p.sun)
                const c = j < 0 ? 0x669bff : j > 0 ? 0xff799a : 0xffcc89
                const plane = g.fine
                if (plane) {
                    const dest = x - 35 * j
                    plane.detail(min(x, dest) - 45, 24, abs(x - dest) + 90, 121, (u, v, original) => {
                        const w = 5 + (v - 24) * 0.32
                        const q = abs((u - x + j * (v - 24) * 0.29) / w)
                        return q < 1 ? mix(original, c, (0.08 + 0.19 * (1 - q)) * min(1, (1 - q) * 10)) : original
                    })
                    g.fine = undefined
                }
                for (let v = 24; v < 145; v++) {
                    const w = 5 + (v - 24) * 0.32
                    for (let k = -w; k < w; k++)
                        g.shade(x + k - j * (v - 24) * 0.29, v, c, 0.08 + 0.19 * (1 - abs(k / w)))
                }
                if (plane) g.fine = plane
                g.glow(x - j * 36, 139, 56, c, 0.42, 0.24)
            }
            if (opera) operaSet(a, cx)
            else stageProps(a, cx)
            g.animate('motes', cx, 27, 238, p.gold, 109)
            for (let i = -1; i <= 1; i++)
                g.animate('light', cx + i * 87, 24, 11, i === 0 ? p.gold : i < 0 ? 0x416df0 : 0xd7337c)
        }
    }
    seating(a)
}

export function exhibition(a: Artwork) {
    const { p, front: g, back: b, rng: r } = a,
        m = interior(a)
    const aqua = a.is('aquarium'),
        bone = a.is('museum')
    const t = new View(bone ? 224 : 272, 107, 178, 319)
    roomShell(a, { view: t, floor: 'tile', side: 64, wall: aqua ? 0x143253 : m.wall })
    if (aqua) {
        undersea(a)
        const c = 0x0a1634
        g.rect(0, 0, W, 178, 0)
        g.rect(0, 0, W, 13, c)
        for (let x = 0; x < W; x++) {
            const h = 10 + ((x - 256) / 256) ** 4 * 51
            g.rect(x, 0, 1, h, c)
            g.dot(x, h, 0x559bbc)
            for (let y = 178; y < H; y++) {
                const u = x + sin(y * 0.52) * 5,
                    z = 176 - (y - 178) * 1.47
                g.shade(x, y, mix(b.at(u, z), 0x193359, 0.44), 0.72)
            }
        }
        for (const u of [0, 97, 410, 506]) {
            metal(a, g, u, 0, 8, 180, c)
            g.rect(u + 1, 7, 1, 168, 0x318fa7)
        }
        metal(a, g, 0, 174, W, 10, c)
        for (let k = 0; k < 8; k++) g.rect(k * 75, 148, 5, 52, c)
        g.rect(0, 148, W, 5, c)
        g.span(0, 147, W, p.mint)
        g.glow(116, 113, 138, 0x219bdd, 0.25)
        metal(a, g, 357, 163, 79, 31, c)
        type(g, 'PELAGIC', 373, 171, p.glass)
        for (let j = 0; j < 3; j++) g.span(372, 181 + j * 3, r.int(41, 48), p.mint)
        return
    }
    for (let k = 0; k < 5; k++) {
        const x = 96 + k * 81
        if (!bone) {
            const w = [45, 64, 71, 53, 48][k],
                h = [69, 52, 83, 69, 49][k]
            const base = 98 - h * 0.5,
                from = x - w * 0.5
            framed(a, g, from, base, w, h, k % 3)
            if (k !== 1) {
                const body = [0x141536, 0xb0894d, 0x2a424f, 0x954141, 0x294567][k]
                g.rect(from + 5, base + 5, w - 10, h - 10, body)
                if (k === 2) {
                    g.oval(x, 97, 24, 31, 0x18323c)
                    g.oval(x, 88, 9, 14, 0xce8965)
                    g.oval(x + 5, 84, 9, 17, 0x412128)
                    g.oval(x - 7, 78, 9, 10, 0x412128)
                    g.oval(x + 1, 83, 15, 5, 0x221d2a)
                    g.poly(
                        [
                            [x - 21, 127],
                            [x - 14, 105],
                            [x - 7, 98],
                            [x + 12, 94],
                            [x + 21, 127]
                        ],
                        0x8d493a
                    )
                    g.path(
                        [
                            [x + 13, 96],
                            [x - 2, 112],
                            [x - 8, 101]
                        ],
                        0xffd390,
                        2
                    )
                    g.dot(x - 7, 90, p.ink)
                } else {
                    for (let n = 0; n < 8; n++) {
                        const u = x + r.int(-8, 8),
                            v = 98 + r.int(-10, 10)
                        const c = r.one([0x7e5c92, 0xcc7b42, 0xd7b977, 0x245e70, 0xf0c197])
                        if (k === 3) g.oval(u, v, r.int(3, 8), r.int(3, 11), c)
                        else g.rect(u - 2, v - 4, r.int(3, 9), r.int(1, 13), c)
                    }
                }
                g.flecks(r, from + 5, base + 5, w - 11, h - 11, 167, p.sun, 0.22, 1)
            }
            g.rect(x - 12, base + h + 5, 24, 5, m.paper)
        } else if (k % 2 === 1) {
            timber(a, g, x - 18, 101, 36, 69, m.dark)
            g.rect(x - 16, 104, 32, 50, p.stone)
            for (let j = 0; j < 7; j++) g.span(x - 12, 111 + 4 * j, r.int(9, 24), m.paper)
        }
        light(a, g, x, 27, 9, m.paper)
        g.glow(x, 78, 77, p.sun, 0.28, 1.45)
    }
    if (bone) {
        const ivory = mix(m.paper, p.sun, 0.63)
        for (const x of [141, 293, 387])
            g.rect(x, 0, 1, 68 + 17 * sin(((x - 88) * 0.092) / 6) + (x - 88) * 0.04, m.dark)
        for (let i = 0; i < 53; i++) {
            const x = 88 + 6 * i,
                v = 68 + 17 * sin(i * 0.092) + i * 0.24
            g.line(x, v, x + 8, v + 1, m.dark, 5)
            g.line(x, v, x + 6, v, ivory, 3)
            if (i % 2 === 0 && i > 7 && i < 34) {
                const dy = 16 + 31 * sin(((i - 7) * PI) / 27)
                g.path(
                    [
                        [x, v],
                        [x - 8, v + dy * 0.35],
                        [x - 4, v + dy * 0.8],
                        [x + 8, v + dy]
                    ],
                    m.dark,
                    4
                )
                g.path(
                    [
                        [x, v],
                        [x - 8, v + dy * 0.35],
                        [x - 4, v + dy * 0.8],
                        [x + 8, v + dy]
                    ],
                    ivory,
                    2
                )
            }
        }
        g.poly(
            [
                [55, 87],
                [92, 62],
                [143, 76],
                [132, 92],
                [86, 87],
                [64, 103]
            ],
            ivory
        )
        g.poly(
            [
                [67, 89],
                [99, 77],
                [122, 87]
            ],
            m.dark
        )
        g.oval(106, 72, 7, 5, p.ink)
        g.path(
            [
                [133, 91],
                [78, 115],
                [60, 101]
            ],
            ivory,
            4
        )
        for (let i = 0; i < 13; i++) g.line(68 + 4 * i, 94 - i * 0.38, 67 + 4 * i, 100 - i * 0.38, ivory)
        for (const d of [-1, 1])
            g.path(
                [
                    [395, 64],
                    [420, 60 + 12 * d],
                    [451, 65 + 34 * d],
                    [422, 64],
                    [452, 67 - 29 * d]
                ],
                ivory,
                3
            )
        for (let i = 0; i < 12; i++) {
            const u = 187 + i * 12
            g.rect(u, 192, 6, 12, p.ink)
        }
        g.path(
            [
                [203, 110],
                [221, 131],
                [276, 148],
                [237, 126],
                [222, 103]
            ],
            ivory,
            3
        )
        metal(a, g, 126, 191, 251, 14, m.dark)
        for (const x of [143, 349]) g.rect(x, 154, 3, 39, m.dark)
    }
    for (const x of [42, 392]) {
        metal(a, g, x, 182, 76, 41, m.wall)
        g.span(x, 182, 75, p.sun)
        const c = bone ? 0xab7558 : p.stone
        g.oval(x + 37, 169, 21, 15, c)
        g.oval(x + 37, 154, 11, 8, c)
        g.oval(x + 34, 165, 5, 10, mix(c, m.paper, 0.61))
        g.oval(x + 37, 149, 14, 3, p.ink)
        g.span(x + 21, 148, 32, m.edge)
    }
    for (let j = 0; j < 6; j++) {
        const x = 9 + 101 * j
        g.oval(x, 241, 15, 4, p.ink)
        metal(a, g, x - 2, 202, 5, 39, m.dark)
        g.oval(x, 201, 4, 4, p.gold)
        for (let k = 0; k < 101; k++) g.rect(x + k, 201 + sin((k * PI) / 101) * 17, 1, 3, 0x823340)
    }
}

function consoleFace(a: Artwork, hue: number, i: number) {
    const { p, rng: r } = a
    const k = textureLayer(a.front, 88, 149)
    const y = 36
    const screen = 43
    const x = 12
    const dark = mix(hue, p.ink, 0.73)
    k.rect(0, 0, 88, 149, p.ink)
    k.rect(3, 2, 82, 143, dark)
    k.rect(6, 5, 76, 19, hue)
    k.rect(9, 8, 70, 13, p.dark)
    type(k, ['TWIN', 'FOCUS', 'SKY', 'LEVEL'][i % 4], 23, 10, hue)
    k.rect(6, 30, 76, 57, p.ink)
    k.fade(x, y, 88 - 2 * x, screen, 0x152441, mix(hue, p.ink, 0.45))
    for (let j = 0; j < 46; j++) k.dot(r.int(x, 88 - x), r.int(y, y + screen), p.glass)
    for (let j = 0; j < 4; j++) {
        const u = r.int(18, 68),
            v = r.int(47, 64)
        k.poly(
            [
                [u - 4, v],
                [u, v - 6],
                [u + 4, v],
                [u, v - 1]
            ],
            hue
        )
    }
    k.rect(11, 123, 21, 11, p.ink)
    k.span(17, 127, 9, p.hot)
    k.rect(62, 117, 16, 24, p.ink)
    k.rect(66, 121, 8, 11, p.stone)
    k.rect(0, 90, 88, 17, dark)
    k.rect(0, 107, 88, 3, hue)
    k.rect(16, 85, 4, 14, p.stone)
    k.oval(17, 86, 5, 5, p.hot)
    for (let j = 0; j < 5; j++) k.oval(35 + 9 * j, 97 - (j % 2) * 4, 3, 2, j % 2 ? p.glass : p.hot)
    k.glow(44, y + 19, 61, hue, 0.29)
    return k
}

export function nightlife(a: Artwork) {
    if (a.is('pc-room')) return gaming(a)
    if (a.is('club')) return club(a)
    if (a.is('casino')) return salon(a)
    const { p, rng: r, front: g } = a
    const t = new View(256, 103, 155, 308)
    const gold = 0xffb15f,
        cyan = 0x65e7fe,
        magenta = 0xf453ba
    roomShell(a, { view: t, side: 145, wall: 0x242345, floor: 'tile', roof: 38 })
    g.fade(146, 38, 220, 115, p.ink, 0x43346b)
    for (const d of [-1, 1]) {
        const end = 256 + d * 109
        for (const v of [44, 53, 132, 149]) {
            const c = v % 2 ? magenta : cyan
            g.line(end, v, t.u(end, 2.9), t.v(v, 2.9), c, 2)
        }
    }
    const label = 'ARCADE'
    type(g, label, 256 - label.length * 9, 62, cyan, 3)
    g.glow(251, 76, 121, magenta, 0.38, 0.49)
    metal(a, g, 167, 125, 167, 33, 0x28213d)
    for (let i = 0; i < 10; i++) {
        const u = 171 + i * 16
        timber(a, g, u, 126, 16, 29, 0x363951)
    }
    metal(a, g, 163, 122, 174, 6, 0x432c52)
    g.span(164, 123, 172, magenta)
    for (let j = 0; j < 2; j++) {
        const u = 201 + 89 * j
        g.rect(u, 101, 29, 19, p.ink)
        g.rect(u + 2, 103, 25, 14, 0x6d4777)
        g.rect(u + 11, 120, 6, 3, p.stone)
        g.span(u + 5, 107, 17, p.glass)
        for (let i = 0; i < 3; i++) g.span(u + 5, 110 + 2 * i, r.int(6, 13), p.stone)
    }
    type(g, 'INFO', 236, 134, p.glass)
    for (let j = 0; j < 5; j++) {
        const z = 35 + j * 38,
            near = t.scale(z + 32),
            far = t.scale(z)
        for (const d of [-1, 1]) {
            const side = d < 0 ? 151 : 361
            const u = t.u(side, near),
                v = t.v(t.base, near),
                x = t.u(side, far),
                y = t.v(t.base, far)
            const hue = [magenta, gold, cyan, 0x87f7a7, 0xb083fe][(j + (d < 0 ? 2 : 0)) % 5]
            const face = consoleFace(a, hue, j)
            g.rect(u + (d > 0 ? 0 : -54 * near), v - 87 * near, 54 * near, 87 * near, mix(p.ink, hue, 0.12))
            project(g, face, 88, 149, u, x, v, y, t.y, p.dark, (4 - j) * 0.058, 87 * near)
            g.glow((u + x) * 0.5, t.v(104, near), 39 * near, hue, 0.24)
            g.glow((u + x) * 0.5, v, 33 * near, hue, 0.31, 0.45)
            g.animate('light', (u + x) * 0.5, t.v(104, near), 9 * near, hue)
            const seat = t.u(side - d * 26, near)
            g.rect(seat - 2 * near, v - 20 * near, 4 * near, 20 * near, p.ink)
            g.oval(seat, v, 10 * near, 2 * near, p.ink)
            g.oval(seat, v - 18 * near, 12 * near, 4 * near, p.ink)
            g.oval(seat, v - 20 * near, 12 * near, 4 * near, hue)
            g.oval(seat, v - 21 * near, 11.5 * near, 3.6 * near, mix(p.ink, hue, 0.51))
            g.oval(seat - near, v - 22 * near, 8 * near, 2 * near, mix(p.ink, hue, 0.67))
        }
    }
}
