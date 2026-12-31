import { Artwork, type Layer, W, H, PI, cos, sin, mix } from './paints'
import { metal, plaster, timber } from './surface'
import { type, vending, tiles } from './architecture'
import { View } from './perspective'
import { distantTown, water, hills } from './horizon'
import { doorCenter } from './train'

function clockFace(a: Artwork, g: Layer, x: number, y: number) {
    const { p } = a
    const face = mix(0xffffe8, p.gold, p.night ? 0.29 : 0.16)
    g.rect(x - 2, 18, 4, y - 18, p.ink)
    g.rect(x - 0.8, 18, 0.92, y - 18, p.stone)
    g.oval(x, y, 20.74, 20.74, p.ink)
    g.oval(x, y, 19.37, 19.4, p.stone)
    g.oval(x, y, 18.5, 18.5, p.ink)
    g.oval(x, y, 17.5, 17.5, face)
    for (let i = 0; i < 60; i++) {
        const q = (i * PI) / 30,
            k = i % 5 === 0 ? 2.6 : 0.81
        g.line(
            x + (16 - k) * sin(q),
            y + (16 - k) * cos(q),
            x + 16 * sin(q),
            y + 16 * cos(q),
            p.ink,
            i % 5 === 0 ? 0.81 : 0.31
        )
    }
    for (const [v, dx, dy] of [
        ['12', -2, -12],
        ['3', 9, -1],
        ['6', -0.84, 8.66],
        ['9', -11, -1]
    ] as const)
        type(g, v, x + dx, y + dy, p.ink, 0.41)
    g.line(x, y, x + 8, y - 5, p.ink, 1.66)
    g.line(x, y, x - 5, y - 12, p.ink, 0.93)
    g.animate('second', x, y, 13, 0xb43a31)
    g.oval(x, y, 1.21, 1.21, p.ink)
}

function paving(a: Artwork, y: number, indoor = false) {
    const { p, rng: r, front: g } = a
    const ground = mix(p.stone, p.lit, indoor ? 0.28 : 0.13)
    g.fade(0, y, W, H - y, ground, indoor ? mix(p.shade, p.stone, 0.48) : p.dark)
    const vp = new View(260, 107, y + 3)
    tiles(a, g, vp, 27, 29)
    g.flecks(r, 0, y + 1, W, H - y, 1260, p.glass, 0.17, 2.1)
    g.rect(0, y, W, 1.85, p.ink)
    g.rect(0, y + 1, W, 0.93, p.glass)
    const tile = indoor ? 0xe19f2e : mix(0xd99123, p.lit, 0.33)
    g.rect(0, y + 9, W, 8.5, p.ink)
    for (let j = 0; j < W; j += 16) {
        g.rect(j, y + 9, 15.82, 8, tile)
        g.rect(j, y + 9, 15.82, 0.53, p.gold)
        for (let k = 0; k < 6; k++)
            for (let l = 0; l < 3; l++) {
                const x = j + 1.24 + k * 2.61,
                    z = y + 10.3 + l * 2.48
                g.oval(x, z, 0.85, 0.69, mix(p.dark, tile, 0.43))
                g.oval(x - 0.23, z - 0.33, 0.68, 0.45, p.gold)
            }
    }
    for (let x = 0; x < W; x += 13) {
        g.rect(x, y + 3, 12.1, 2.72, p.dark)
        g.rect(x, y + 3, 12, 0.79, p.stone)
        for (let j = 0; j < 5; j++) g.rect(x + 0.4 + 2.54 * j, y + 4, 0.87, 1.66, p.ink)
    }
    if (indoor)
        for (let i = 0; i < 6; i++) {
            const x = 49 + i * 88
            g.glow(x, 228, 35, p.mint, 0.24, 0.33)
            g.glow(x, 220, 9.7, p.glass, 0.21, 2.86)
        }
}

function stationRow(a: Artwork, x: number, y: number, count: number) {
    const { p, front: g } = a
    const body = mix(p.shade, 0x1d928c, p.night ? 0.49 : 0.78)
    const light = mix(body, p.glass, 0.45)
    g.oval(x + count * 17, y + 1, count * 21, 6.62, p.ink)
    for (let i = 0; i < count; i++) {
        const u = x + i * 34
        g.rect(u + 12, y - 17, 8, 17, p.dark)
        g.rect(u + 15, y - 17, 1.4, 16, p.stone)
        g.rect(u + 10, y - 1, 14, 2, p.shade)
        g.rect(u + 11, y - 1, 10, 0.45, p.glass)
        const c = i % 3 === 1 ? mix(body, p.air, 0.23) : body
        g.poly(
            [
                [u + 2, y - 42],
                [u + 29, y - 42],
                [u + 33, y - 17],
                [u + 33, y - 13],
                [u + 2, y - 13],
                [u, y - 22]
            ],
            p.ink
        )
        g.poly(
            [
                [u + 3, y - 41],
                [u + 28, y - 41],
                [u + 30, y - 24],
                [u + 28, y - 18],
                [u + 4, y - 18],
                [u + 2, y - 25]
            ],
            c
        )
        g.rect(u + 4, y - 40, 24, 1.35, light)
        g.rect(u + 5, y - 39, 1.65, 13, mix(c, p.glass, 0.21))
        for (let j = 0; j < 3; j++) {
            g.rect(u + 6, y - 32 + j * 2.71, 19, 1.25, mix(p.ink, c, 0.48))
            g.rect(u + 6, y - 31 + j * 2.71, 19, 0.55, light)
        }
        g.poly(
            [
                [u + 3, y - 21],
                [u + 29, y - 21],
                [u + 32, y - 16.2],
                [u + 1, y - 16.2]
            ],
            mix(c, p.glass, 0.31)
        )
        g.rect(u + 1, y - 16.5, 30, 1.27, light)
        g.rect(u + 2, y - 15, 28, 2.12, c)
        g.rect(u + 12, y - 38, 8.62, 4.43, p.dark)
        type(g, '0' + (i + 1), u + 14, y - 37.32, p.glass, 0.45)
        if (i !== 0 || count !== 3) continue
        // An unclaimed satchel, its curved handle, brass buckle and strap.
        const leather = mix(0xba5731, p.shade, 0.24)
        g.ring(u + 17, y - 33, 5.8, p.ink, 1.7)
        g.rect(u + 5, y - 34, 23, 17, p.ink)
        g.rect(u + 6, y - 33, 20, 15, leather)
        g.rect(u + 6, y - 33, 3, 15, mix(leather, p.ink, 0.51))
        g.rect(u + 8, y - 32, 18, 6, mix(leather, p.sun, 0.19))
        g.rect(u + 8, y - 26, 18, 1, p.ink)
        g.rect(u + 16, y - 28, 4, 5, p.ink)
        g.rect(u + 17, y - 27, 2, 2, p.gold)
        g.path(
            [
                [u + 26, y - 31],
                [u + 31, y - 14],
                [u + 31, y - 9],
                [u + 29, y - 8],
                [u + 24, y - 13]
            ],
            p.ink,
            1.58
        )
    }
}

export function seasideStation(a: Artwork) {
    const { p, back: g, front: f } = a
    a.indoor = true
    a.horizon = 101
    hills(a, 0.45)
    distantTown(g, p, a.rng, 109, 0, 147)
    water(a, 109, mix(0x12889d, p.shade, p.night ? 0.67 : 0.29), 151)
    g.rect(0, 151, W, 31, p.dark)
    for (let i = 0; i < W; i += 12) {
        g.rect(i, 129, 2.35, 25, p.shade)
        g.rect(i, 129, 0.84, 24, p.lit)
        g.rect(i - 2, 150, 6, 3, p.ink)
        g.rect(i, 161, 8, 17, p.stone)
    }
    for (const i of [129, 140, 157, 170]) {
        g.rect(0, i, W, 2, p.dark)
        g.rect(0, i, W, 0.62, p.glass)
    }
    g.animate('train', 0, 165, 74, 0x268c8a, W)
    for (const y of [36, 52, 56, 68]) g.rect(0, y, W, 0.88, p.ink)
    for (let x = 0; x < W; x += 36) g.rect(x, 52, 0.68, 16, p.dark)
    paving(a, 176)
    // Painted steel and timber canopy. Trusses converge past the platform lip.
    f.fade(0, 0, W, 33, p.dark, p.stone)
    for (let x = -120; x < W + 75; x += 16) {
        const far = x + (263 - x) * 0.18
        f.line(x, 0, far, 33, p.ink, 2.3)
        f.line(x + 3, 0, far + 2.1, 33, p.lit, 0.74)
    }
    const enamel = mix(p.shade, 0x347474, 0.39)
    for (const x of [34, 151, 323, 460]) {
        f.poly(
            [
                [x - 3, 208],
                [x + 8, 208],
                [x + 55, 256],
                [x + 29, 256]
            ],
            p.ink
        )
        metal(a, f, x, 0, 8.5, 211, enamel)
        for (const d of [-1, 1]) {
            f.line(x + 1, 69, x + 54 * d, 19, p.ink, 5.25)
            f.line(x + 1.61, 68, x + 54 * d + 1, 19, enamel, 3.76)
            f.line(x + 3.5, 68, x + 54 * d + 2.5, 19, p.stone, 0.77)
        }
        for (const y of [40, 59, 67, 101, 114, 177]) {
            f.rect(x - 1.5, y, 11.72, 4.94, p.dark)
            f.rect(x - 1, y, 10, 1.23, p.stone)
            for (const d of [1, 6]) f.rect(x + d, y + 2, 1, 1, p.glass)
        }
        f.rect(x - 4, 189, 16, 22, p.dark)
        plaster(a, f, x - 3, 190, 14, 19, p.shade)
        f.rect(x - 4, 189, 16, 1.65, p.stone)
        for (let k = 0; k < 4; k++) f.rect(x, 152 + k * 8, 8.5, 3.2, p.gold)
    }
    timber(a, f, 0, 23, W, 10, p.dark, false)
    f.rect(0, 33, W, 2, p.ink)
    for (const x of [55, 178, 350]) {
        f.rect(x - 3, 12, 95, 8, p.ink)
        f.rect(x, 13, 89, 5, p.stone)
        f.rect(x + 1, 14, 87, 4, 0xffe9c6)
        f.rect(x + 1, 15, 87, 1, 0xfffced)
        f.glow(x + 45, 18, 71, p.gold, p.night ? 0.51 : 0.18, 0.41)
    }
    clockFace(a, f, 290, 59)
    // Enameled station name board and line marker
    for (const x of [183, 245]) f.rect(x, 27, 1.58, 25, p.dark)
    f.rect(167, 42, 96, 32, p.ink)
    f.rect(168, 43, 94, 28, 0xd8ded1)
    f.rect(169, 44, 92, 26, mix(p.ink, 0x133f52, 0.6))
    f.rect(169, 60, 92, 3.1, 0x72d6bd)
    type(f, '07', 174, 49, p.gold, 0.93)
    type(f, 'SEASIDE', 195, 48, 0xfff1d9, 1.19)
    type(f, 'HILL', 172, 65, p.mint, 0.44)
    type(f, 'PORT', 245, 65, p.mint, 0.44)
    f.rect(250, 53, 7, 0.86, p.mint)
    f.line(254, 50, 257, 53, p.mint, 0.77)
    f.line(254, 56, 257, 53, p.mint, 0.77)
    stationRow(a, 184, 222, 3)
    stationRow(a, 359, 215, 2)
    vending(a, f, 62, 211, mix(0xc44d31, p.stone, 0.31))
    vending(a, f, 93, 211, mix(0x32749d, p.stone, 0.27))
}

export function subway(a: Artwork) {
    const { back: g, front: f, p } = a
    a.indoor = true
    // Cool tiled station, lit independently of the exterior daylight.
    const ink = 0x142032,
        iron = 0x385067,
        stone = 0x759098,
        steel = 0xbacdd1,
        green = 0x158774
    const paper = 0xe5f4ed
    const span = 135
    g.fade(0, 0, W, 256, ink, iron)
    for (let j = 0; j < 8; j++) {
        for (let x = 0; x < W; x += 22) {
            const y = 51 + j * 17
            g.rect(x, y, 21.6, 16.6, mix(0x506773, 0x182439, j * 0.078))
            g.rect(x, y, 21.6, 0.43, stone)
        }
    }
    for (let j = 0; j < 5; j++) {
        g.rect(0, 99 + j * 4, W, 3.68, green)
    }
    for (let x = 8; x < W; x += 103) {
        g.rect(x, 59, 5, 120, ink)
        g.rect(x, 66, 5, 52, steel)
        g.rect(x, 83, 24, 28, ink)
        g.rect(x + 1, 84, 22, 26, 0x235957)
        type(g, 'Q', x + 4, 86, paper, 1.74)
        type(g, 'LINE', x + 3, 102, steel, 0.7)
    }
    g.animate('train', 0, 201, span, 0x148b79, W)
    paving(a, 174, true)
    f.fade(0, 0, W, 40, iron, 0x9bafb6)
    for (let x = -100; x < 620; x += 12) {
        const u = x + (263 - x) * 0.26
        f.line(x, 0, u, 31, ink, 1.6)
        f.line(x + 2, 0, u + 1.8, 31, steel, 0.89)
    }
    for (const y of [2, 25]) {
        f.rect(0, y, W, 3.9, iron)
        f.rect(0, y, W, 0.7, steel)
    }
    for (let x = 5; x < W; x += 102) {
        f.rect(x, 4, 98, 10, ink)
        f.rect(x + 2, 6, 95, 7, paper)
        f.rect(x + 3, 8, 92, 0.8, stone)
        f.glow(x + 48, 8, 57, 0xdaebfb, 0.51, 0.46)
        for (let j = 0; j < 37; j++) f.rect(x + 2 + j * 2.6, 21, 1.85, 4.6, ink)
    }
    f.fade(0, 30, W, 28, 0x5a7486, 0x324256)
    f.rect(0, 29, W, 2, ink)
    f.rect(0, 32, W, 1.11, steel)
    f.rect(0, 56, W, 3, ink)
    f.rect(0, 58, W, 0.75, paper)
    for (let k = -2; k <= 2; k++) {
        const x = doorCenter(span, k)
        const left = x - (span * 3.34) / 6
        f.rect(x - 54, 33, 108, 16, 0x112433)
        f.rect(x - 53, 34, 106, 14, green)
        f.rect(x - 32, 34, 85, 14, 0xe2f2ea)
        type(f, '2-' + (k + 4), x - 50, 37, paper, 0.94)
        type(f, 'CENTRAL', x - 24, 37, ink, 0.98)
        f.rect(x + 31, 40, 13, 1.74, ink)
        f.path(
            [
                [x + 40, 37],
                [x + 44, 41],
                [x + 40, 45]
            ],
            ink,
            1.4
        )
        f.rect(x - 14, 51, 28, 3.38, ink)
        f.animate('platform', x, 57, span, p.mint)
        for (const d of [-1, 1]) {
            const u = x + d * 56
            f.rect(u - 2, 59, 4, 114, ink)
            f.rect(u - 1.3, 59, 1.26, 114, stone)
            f.rect(u - 23, 132, 46, 4, green)
            f.rect(u - 23, 132, 46, 0.78, paper)
            f.rect(u - 22, 170, 45, 4, ink)
            f.line(u - 18, 82, u - 5, 69, paper, 1.5)
            f.line(u - 11, 82, u + 1, 70, steel, 0.8)
        }
        metal(a, f, left - 6, 50, 11, 127, stone)
        f.rect(left - 6, 57, 1, 115, ink)
        f.rect(left - 2, 70, 3, 41, iron)
        f.rect(left - 4, 128, 7, 10, ink)
        f.rect(left - 3, 129, 5.5, 4, p.hot)
        f.rect(left - 6, 158, 11, 16, iron)
        // Boarding markers flank a wide central exit lane.
        for (const d of [-1, 1]) {
            const u = x + 37 * d
            f.poly(
                [
                    [u - 11, 196],
                    [u + 11, 196],
                    [u + 13 + d * 6, 208],
                    [u - 12 + d * 6, 208]
                ],
                mix(green, p.stone, 0.16)
            )
            f.poly(
                [
                    [u, 197],
                    [u - 5, 201],
                    [u + 5, 201]
                ],
                paper
            )
            f.rect(u - 0.89, 200, 2.2, 4.7, paper)
        }
        type(f, '2-' + (k + 4), x - 9, 198, paper, 1)
        for (let j = 0; j < 4; j++) f.rect(x - 14, 205 + j * 1.74, 28 - j * 2, 0.73, steel)
    }
    for (const x of [54, 458]) {
        f.rect(x - 19, 0, 44, 222, ink)
        metal(a, f, x - 18, 0, 40, 216, stone, 23)
        f.rect(x - 18, 46, 40, 6, green)
        f.rect(x - 14, 59, 32, 45, ink)
        f.rect(x - 13, 60, 30, 43, paper)
        f.rect(x - 13, 89, 30, 14, green)
        f.oval(x + 1, 74, 11, 11, green)
        type(f, '2', x - 2.5, 68, paper, 1.69)
        type(f, 'CENTRAL', x - 11, 94, paper, 0.64)
        f.rect(x - 18, 201, 40, 15, iron)
        f.rect(x - 20, 217, 45, 5, ink)
        f.rect(x - 19, 217, 44, 1.8, steel)
        f.glow(x, 218, 30, p.dark, 0.38, 0.28)
    }
    for (const x of [95, 366]) {
        f.rect(x, 13, 81, 12, ink)
        type(f, x === 95 ? 'NEXT  01' : 'EXIT  03', x + 7, 16, p.mint, 0.94)
        for (let j = 0; j < 5; j++) f.rect(x + 62 + 3 * j, 16, 1.5, 6, p.gold)
    }
    // Lane of tactile paving running parallel to the tunnel.
    for (let x = 0; x < W; x += 34) {
        f.rect(x, 237, 33, 11, 0xc8953b)
        for (let i = 0; i < 4; i++) {
            f.rect(x + 1, 237.8 + 2.62 * i, 31, 1.06, p.gold)
            f.rect(x + 1, 238.99 + 2.62 * i, 31, 0.82, p.dark)
        }
    }
}
