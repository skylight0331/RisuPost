import { type Artwork, type Layer, type Point, W, sin, cos, PI, abs, mix, floor } from './paints'
import { View } from './perspective'
import { tiles } from './architecture'
import { timber } from './surface'
import { stalls } from './stalls'

const crimson = 0xcf3a33,
    washi = 0xffe0ac,
    indigo = 0x31273b

function lantern(a: Artwork, g: Layer, x: number, y: number, r: number, tint: number) {
    const { p } = a,
        h = 1.23 * r
    const shade = mix(tint, indigo, 0.43),
        glow = mix(washi, tint, 0.26)
    g.line(x, y - 1.7 * r, x, y - h, p.dark, 1.1)
    g.oval(x, y, r, h, shade)
    g.oval(x - r * 0.06, y, r * 0.87, h * 0.93, tint)
    g.oval(x - r * 0.13, y, r * 0.59, h * 0.89, glow)
    for (let k = -4; k <= 4; k++) {
        const w = Math.sqrt(1 - (k / 5) ** 2) * r
        g.line(x - w, y + (h * k) / 5, x + w, y + (h * k) / 5, mix(shade, tint, 0.67), 0.61)
    }
    for (const d of [-1, 1]) {
        g.rect(x - r * 0.46, y + d * h - r * 0.12, r * 0.92, r * 0.29, p.ink)
        g.line(x - r * 0.38, y + d * h, x + r * 0.36, y + d * h, p.shade, 0.67)
    }
    g.line(x, y + h, x, y + h + 0.6 * r, shade, 0.79)
    g.glow(x, y, r * 3.38, tint, 0.32)
    g.glow(x, y, r * 1.51, washi, 0.46, 1.42)
}

function stage(a: Artwork) {
    const { back: g, p } = a,
        red = mix(crimson, p.ink, 0.21),
        ivory = mix(washi, p.stone, 0.16)
    const wood = mix(p.ink, 0x98392e, 0.57),
        beam = 0xa65736
    g.oval(256, 184, 81, 10, mix(p.ink, p.shade, 0.24))
    for (const x of [214, 288]) {
        timber(a, g, x, 47, 8, 136, wood)
        g.rect(x, 48, 1.7, 130, beam)
        for (const y of [70, 114, 134, 154]) {
            for (let i = 0; i < 4; i++)
                g.line(x - 1, y + i * 1.3, x + 9, y + i * 1.3 - 1, mix(p.gold, wood, 0.53), 0.93)
        }
    }
    g.poly(
        [
            [207, 49],
            [256, 37],
            [305, 49],
            [305, 53],
            [207, 53]
        ],
        p.ink
    )
    timber(a, g, 208, 49, 96, 7, beam, false)
    g.rect(206, 47, 100, 2, red)
    g.span(208, 47, 96, ivory)
    for (let j = 0; j < 7; j++) {
        const x = 216 + j * 13.36
        lantern(a, g, x, 61, 5.48, j % 2 ? crimson : washi)
        if (j % 2) g.animate('light', x, 60, 3, washi)
    }
    for (let k = 0; k < 4; k++) {
        const x = 218 + k * 24
        g.line(x, 101, x + 15, 124, beam, 2)
        g.line(x + 15, 101, x, 124, wood, 2)
    }
    // Taiko laid across a raised wooden stand. Hide, hoops, studs, rope
    // and the second rim are separate volumes visible from the walkway.
    g.oval(256, 120, 29, 4, p.ink)
    g.rect(231, 112, 51, 6, wood)
    for (const side of [-1, 1]) {
        const x = 256 + side * 12
        g.line(x, 108, x + side * 6, 123, red, 4)
        g.line(x, 108, x + side * 6, 123, beam, 1.36)
    }
    for (let i = 0; i < 16; i++) {
        const c = mix(crimson, p.ink, 0.74 - abs(i - 7) * 0.035)
        g.oval(263 - i, 94, 16 + sin(i * 0.21) * 1.6, 18 + sin(i * 0.21) * 2, c)
    }
    for (let i = 0; i < 4; i++)
        g.path(
            [
                [255 + i * 5, 75],
                [259 + i * 4, 89],
                [260 + i * 4, 100],
                [255 + i * 5, 113]
            ],
            wood,
            1.37
        )
    for (let j = 0; j < 4; j++)
        g.path(
            [
                [263, 81 + j * 8],
                [277, 81 + j * 8],
                [273, 90 + j * 7]
            ],
            mix(red, p.gold, 0.31),
            1
        )
    g.oval(250, 94, 19, 20, p.ink)
    g.oval(250, 94, 18, 19, beam)
    g.oval(250, 94, 17, 18, ivory)
    g.oval(250, 94, 14, 15, mix(ivory, brass, 0.36))
    g.oval(249, 93, 13, 14, washi)
    for (let j = 0; j < 26; j++) {
        const t = (PI * j) / 13
        g.oval(250 + 15.7 * cos(t), 94 + 16.4 * sin(t), 0.84, 0.91, p.ink)
    }
    for (let j = 0; j < 3; j++) {
        const theta = (PI * j * 2) / 3
        const point = (angle: number, rad: number): Point => [
            250 + cos(angle + theta) * rad,
            94 + sin(angle + theta) * rad * 1.03
        ]
        g.oval(...point(0, 5), 3.29, 3.37, indigo)
        g.poly(
            [point(-0.6, 5), point(-0.19, 8), point(0.7, 7.4), point(1.39, 5), point(0.73, 5.9), point(0.43, 5.4)],
            indigo
        )
    }
    g.rect(196, 123, 120, 8, wood)
    for (let j = 0; j < 13; j++) {
        const x = 200 + j * 8.68,
            h = 53 + sin(j * 8) * 1.75,
            c = j % 2 ? ivory : red
        g.rect(x, 130, 9, h, c)
        g.rect(x + 6, 130, 2.81, h, mix(c, p.dark, 0.26))
        g.line(x, 130, x + 2, 130 + h, mix(c, washi, 0.15), 1)
        g.line(x, 128 + h, x + 8.7, 128 + h, mix(wood, c, 0.47))
    }
    timber(a, g, 193, 121, 126, 6, red, false)
    for (let j = 0; j < 11; j++) {
        const x = 200 + j * 11
        g.rect(x, 111, 2, 11, red)
        g.rect(x, 111, 0.67, 11, ivory)
    }
    g.rect(197, 109, 118, 3, red)
    g.span(197, 109, 118, brass)
    g.rect(233, 136, 46, 43, indigo)
    g.rect(234, 137, 44, 41, red)
    g.rect(235, 138, 42, 39, indigo)
    g.ring(256, 157, 17, washi)
    // 祭, drawn into the crest on the cloth.
    for (const path of [
        [
            [251, 146],
            [245, 152]
        ],
        [
            [249, 148],
            [255, 148],
            [251, 154],
            [245, 158]
        ],
        [
            [249, 150],
            [252, 152]
        ],
        [
            [247, 152],
            [250, 154]
        ],
        [
            [257, 147],
            [265, 147],
            [262, 151]
        ],
        [
            [257, 147],
            [261, 153],
            [267, 158]
        ],
        [
            [251, 156],
            [261, 156]
        ],
        [
            [246, 160],
            [265, 160]
        ],
        [
            [256, 160],
            [256, 168],
            [253, 167]
        ],
        [
            [251, 163],
            [247, 166]
        ],
        [
            [261, 163],
            [265, 166]
        ]
    ])
        g.path(path as Point[], washi, 1.43)
    for (const x of [202, 308]) {
        lantern(a, g, x, 131, 8, crimson)
        g.animate('light', x, 131, 6, washi)
    }
    g.glow(256, 114, 72, p.gold, 0.24)
    g.glow(256, 190, 106, p.hot, 0.26, 0.33)
}
const brass = 0xe2ad5d

function windbell(a: Artwork, g: Layer, x: number, y: number, h: number, paint: number) {
    const { p } = a
    g.line(x, y - h, x, y, p.ink, 0.93)
    g.oval(x, y, 6, 6.74, mix(p.shade, paint, 0.48))
    g.oval(x, y - 0.5, 5.4, 5.8, paint)
    g.path(
        [
            [x - 4, y - 2],
            [x, y + 2],
            [x + 4, y - 1]
        ],
        washi,
        0.78
    )
    g.oval(x - 1.71, y - 3, 1.59, 0.91, p.sun)
    g.line(x - 4, y + 5, x + 4, y + 5, p.ink)
    g.oval(x, y + 6, 1.41, 1.62, brass)
    g.line(x, y + 6, x + 1, y + 15, redString, 0.71)
    g.poly(
        [
            [x - 1, y + 13],
            [x + 3, y + 13],
            [x + 4, y + 25],
            [x, y + 24]
        ],
        washi
    )
    for (let j = 0; j < 4; j++) g.dot(x + 1, y + 16 + j * 2, redString)
}
const redString = 0x8f2f30
function apples(a: Artwork, g: Layer, x: number, y: number) {
    const { p } = a
    for (let j = 0; j < 2; j++) {
        const v = y + j * 14,
            u = x - j * 2
        g.rect(u - 4, v, 64, 16, indigo)
        timber(a, g, u - 4, v, 64, 12, mix(p.shade, brass, 0.66), false)
        g.span(u - 4, v, 64, washi)
        for (let i = 0; i < 6; i++) {
            const xx = u + 3 + i * 10
            g.line(xx, v, xx, v - 9, brass)
            g.oval(xx, v - 11, 4.61, 4.92, 0x7b2426)
            g.oval(xx - 0.5, v - 12, 4.15, 4.23, i % 4 === 3 ? 0xef8c25 : 0xee3527)
            g.oval(xx - 1.87, v - 14, 1.69, 1.1, washi)
            g.oval(xx + 1.45, v - 9, 0.79, 0.64, 0xff9282)
        }
    }
}
export function fair(a: Artwork) {
    const { back: g, front: f, p, rng: r } = a
    const road = new View(256, 124, 153)
    g.fade(0, 146, W, 112, mix(p.shade, p.hot, 0.37), p.dark)
    tiles(a, g, road, 21, 39)
    g.flecks(r, 0, 151, 512, 105, 1446, p.glass, 0.23, 3)
    stalls(a, g, true)
    stage(a)
    for (let i = 0; i < 983; i++) {
        const x = r.int(121, 381),
            y = r.int(187, 255)
        const tone = g.at(x, 368 - y + r.int(-4, 3))
        for (let k = 0; k < r.int(1, 8); k++) g.shade(x + k, y, tone, r.unit() * (p.wet ? 0.71 : 0.32))
    }
    for (const x of [53, 102]) {
        g.oval(x, 223, 8, 2, p.ink)
        timber(a, g, x - 3, 207, 6, 16, mix(brass, p.dark, 0.5))
    }
    apples(a, g, 55, 185)
    g.line(381, 127, 463, 128, p.ink, 2.11)
    for (let j = 0; j < 6; j++)
        windbell(a, g, 385 + 14 * j, 154 + (j % 3) * 6, 24 + (j % 3) * 7, [0x659bb1, 0xc75249, 0x418783][j % 3])
    // Paper lanterns recede towards the four supports. Near and far strings
    // hang at different heights and don't cover the centre of the stage.
    for (const d of [-1, 1]) {
        for (let k = 0; k < 2; k++) {
            const pt = (t: number): Point => [
                256 + d * (35 + t * (k === 0 ? 245 : 146)),
                48 + (k === 0 ? 38 : -74) * t + sin(t * PI) * (k === 0 ? 17 : 13)
            ]
            for (let j = 0; j < 47; j++) g.path([pt(j / 47), pt((j + 1) / 47)], p.ink, 1.26)
            for (let j = 0; j < 11; j++) {
                const q = (j + 0.3) / (11 - 0.39 * j)
                if (q > 1) break
                const [x, y] = pt(q)
                const size = 4.1 + q * (k === 0 ? 8 : 13)
                const shade = (j + k) % 3 === 1 ? washi : crimson
                lantern(a, g, x, y + size * 1.57, size, shade)
                if (j % 3 === 0) g.animate('light', x, y + size * 1.57, size * 0.6, p.gold)
            }
        }
    }
    for (const x of [158, 354]) {
        const d = x < 256 ? -1 : 1
        timber(a, f, x - 2, 122, 5, 104, mix(p.ink, 0x903123, 0.49))
        f.rect(x - 5, 116, 11, 9, p.ink)
        f.oval(x, 115, 4.6, 2.31, brass)
        f.line(x, 120, x + d * 19, 120, p.ink, 2)
        lantern(a, f, x + d * 16, 145, 12, crimson)
        f.oval(x, 225, 10, 3, p.ink)
        f.oval(x, 223, 7, 2, p.shade)
    }
    if (p.night && !p.wet && !p.obscure) g.animate('sparkle', 256, 26, 16, washi)
}
export function starburst(g: Layer, t: number) {
    const phase = t % 12
    const i = floor(phase / 4)
    const x = [251, 226, 294][i],
        y = [18, 28, 25][i],
        sec = phase % 4
    const hue = [0xffc888, 0xff8190, 0x92e6ff][i]
    if (sec < 0.89) {
        const v = 44 + ((y - 44) * sec) / 0.89
        g.line(x, v, x, v + 2, hue, 0.86)
        g.glow(x, v, 6, hue, 0.26)
        return
    }
    if (sec > 3.02) return
    const q = (sec - 0.89) / 2.13
    const r = [23, 17, 21][i] * (1 - (1 - q) ** 2.37)
    const fall = 21 * q * q
    for (let j = 0; j < 58; j++) {
        const b = (PI * 2 * j) / 58 + 0.036 * cos(j * 12.1),
            l = r * (j % 3 === 1 ? 0.57 : j % 3 === 2 ? 0.81 : 1) * (0.97 + 0.16 * sin(j * 17.71))
        const dx = sin(b) * l,
            dy = cos(b) * l
        const alpha = (1 - q * q) * 0.92
        for (let k = 0; k < 5; k++) {
            const u = x + dx * (1 - 0.043 * k),
                v = y + dy * (1 - k * 0.043) + fall - k * q * 0.54
            g.shade(u, v, hue, alpha * (1 - k * 0.18))
            if (k === 0 && j % 3 === 0) g.glow(u, v, 2.4, hue, 0.44 * alpha)
        }
    }
    g.glow(x, y, 29, hue, 0.31 * (1 - q) ** 4)
}
