import { Artwork, W, H, max, floor, mix, type Layer } from './paints'
import { pitch } from './pitch'
import { View } from './perspective'
import { metal } from './surface'
import { type } from './architecture'

function stadiumLamp(a: Artwork, g: Layer, x: number, y: number, height: number, ratio: number) {
    const { p } = a
    const v = y - height
    const w = 29 * ratio
    for (const d of [-1, 1]) {
        g.line(x + d * 7 * ratio, y, x + d * 3 * ratio, v, p.ink, 2)
        for (let j = 0; j < height - 18; j += 13) g.line(x - 4 * ratio, v + j, x + 5 * ratio, v + j + 12, p.dark)
    }
    metal(a, g, x - w - 3, v - w * 0.51 - 2, w * 2 + 6, w * 1.03 + 4, p.dark)
    for (let j = 0; j < 5; j++)
        for (let k = 0; k < 9; k++) {
            const u = x - w + ratio * (2 + 6.4 * k),
                yy = v + ratio * (-12 + 6 * j)
            g.rect(u, yy, 5 * ratio, 5 * ratio, p.lit)
            g.rect(u + 1, yy + 1, 3 * ratio, 3 * ratio, p.sun)
        }
    g.glow(x, v, w * 2.54, p.sun, p.night ? 0.69 : 0.29)
    g.animate('light', x, v, 14 * ratio, p.sun)
}
function stands(a: Artwork, x: number, y: number, w: number, rows: number, curved: boolean) {
    const { back: g, p, rng: r } = a
    const pos = (dx: number) => y - (curved ? ((dx - x) / w - 0.5) ** 2 * 98 : 0)
    const colors = [0x5789a5, 0xad463f, 0x546c99, 0xc18257, 0x518e92, 0x755278]
    for (let u = x; u < x + w; u++) {
        const base = pos(u)
        g.rect(u, base - rows * 5 - 8, 1, rows * 5 + 18, p.ink)
        g.rect(u, base - rows * 5 - 7, 1, 4, p.stone)
        g.dot(u, base - rows * 5 - 7, p.glass)
        const bay = floor((u - x) / 46)
        if ((u - x) % 46 > 40) {
            for (let i = 0; i < rows; i++) g.rect(u, base - 5 * i - 4, 1, 2, p.stone)
        } else if ((u - x) % 4 === 0) {
            const hue = colors[bay % colors.length]
            for (let j = 0; j < rows; j++) {
                const y = base - 5 * j - 4
                const c = mix(p.ink, hue, r.unit() * 0.23 + 0.65)
                g.rect(u - 2, y, 3, 4, c)
                g.span(u - 2, y, 3, mix(c, p.sun, 0.41))
                g.span(u - 1, y + 2, 1, p.dark)
                g.rect(u - 1.78, y + 0.63, 2.57, 1.84, mix(c, p.ink, 0.29))
                g.oval(u - 0.58, y + 2.93, 1.54, 0.92, mix(c, p.glass, 0.36))
                if (r.unit() > 0.65) {
                    const coat = mix(r.one([p.hot, p.dark, p.glass, p.stone]), c, 0.45)
                    g.oval(u - 0.8, y + 0.25, 0.81, 0.93, r.unit() > 0.44 ? p.dark : p.lit)
                    g.rect(u - 1.61, y + 0.79, 2.18, 1.91, coat)
                    g.line(u - 1.79, y + 0.98, u + 0.43, y + 0.65, p.glass, 0.36)
                }
            }
        }
        if ((u - x) % 46 === 42) {
            const leg = mix(p.stone, 0xfdd96a, 0.67)
            g.line(u, base - rows * 5, u, base, leg, 0.76)
            for (let k = 0; k < rows; k++) g.line(u - 1, base - 5 * k - 2, u + 1, base - 5 * k - 2, p.glass, 0.68)
        }
        g.rect(u, base + 2, 1, 3, p.stone)
        g.dot(u, base + 1, p.glass)
        if ((u - x) % 31 < 28) {
            g.rect(u, base + 5, 1, 6, mix(colors[bay % 6], p.ink, 0.19))
            if ((u - x) % 5 > 0) g.dot(u, base + 7, p.sun)
        }
    }
}
export function stadium(a: Artwork) {
    const { back: g, p } = a
    for (const x of [53, 456]) stadiumLamp(a, g, x, 115, 77, 0.88)
    for (let k = 0; k < 12; k++) {
        const x = 26 + k * 41
        if (x >= 171 && x < 317) continue
        g.rect(x, 68, 2, 45, p.dark)
        g.animate('flag', x, 68, 12, k % 3 ? p.hot : p.glass)
    }
    stands(a, 0, 123, W, 6, true)
    stands(a, 0, 153, W, 5, true)
    for (const x of [215, 280]) {
        g.rect(x, 71, 4, 19, p.dark)
        g.rect(x, 76, 1, 14, p.stone)
    }
    for (const x of [62, 152, 245, 335, 427]) {
        const y = 142 - ((x - 256) / 512) ** 2 * 98
        g.rect(x - 8, y - 4, 17, 14, p.ink)
        g.rect(x - 9, y - 5, 19, 2, p.stone)
        g.rect(x - 5, y - 2, 11, 7, mix(p.stone, p.dark, 0.76))
        for (let j = 0; j < 4; j++) g.line(x - 3 - j, y + 3 + j * 1.61, x + 2 + j, y + 3 + j * 1.61, p.stone, 0.73)
        g.rect(x - 2, y - 4, 5, 1, p.mint)
    }
    metal(a, g, 210, 34, 81, 43, p.ink)
    g.rect(213, 37, 75, 36, 0x152030)
    g.span(214, 38, 73, p.stone)
    type(g, 'HOME', 217, 42, p.glass)
    type(g, 'AWAY', 261, 42, p.glass)
    type(g, '02', 217, 53, p.sun, 2)
    type(g, '01', 262, 53, p.sun, 2)
    type(g, '45', 246, 54, p.gold)
    for (let i = 0; i < 3; i++) g.rect(245 + 5 * i, 44, 3, 4, [p.mint, p.hot, p.lit][i])
    for (const x of [127, 343]) stadiumLamp(a, g, x, 91, 72, 0.62)
    pitch(a)
}
export function track(a: Artwork) {
    const { p, back: g, rng: r } = a
    const view = new View(293, 122, 150, 348)
    const red = mix(0xbf5343, p.shade, p.night ? 0.58 : 0.13)
    stands(a, 53, 143, 215, 4, false)
    stadiumLamp(a, g, 62, 138, 93, 0.68)
    stadiumLamp(a, g, 247, 131, 59, 0.47)
    const grass = mix(p.shade, 0x4b8e51, 0.52)
    g.fade(0, 153, W, 103, grass, mix(grass, p.ink, 0.31))
    for (let y = 153; y < H; y++) {
        const s = view.ground(y),
            q = (y - 153) / 103
        const bend = 37 * (1 - q) ** 5
        for (let k = 0; k < 6; k++) {
            const x = view.u(233 + 22 * k, s) + bend
            const col = mix(red, p.ink, 0.07 * (k % 2) + q * 0.19)
            g.span(x, y, 22 * s + 1, col)
            g.span(x, y, max(1, 0.68 * s), p.glass)
            if (k === 5) g.span(x + 22 * s, y, 0.69 * s, p.glass)
            if (y === 209 || y === 210 || y === 231 || y === 238) g.span(x, y, 22 * s, p.glass)
            if (y === 226 || y === 228) g.span(x + 6 * s, y, 6 * s, p.gold)
        }
    }
    for (let j = 0; j < 6; j++) {
        const s = view.ground(216),
            x = view.u(244 + j * 22, s)
        for (let k = 0; k < 3; k++)
            for (let i = 0; i < 5; i++) {
                const glyph = [
                    [2, 6, 2, 2, 7],
                    [7, 1, 7, 4, 7],
                    [7, 1, 3, 1, 7],
                    [5, 5, 7, 1, 1],
                    [7, 4, 7, 1, 7],
                    [7, 4, 7, 5, 7]
                ][j]
                if (glyph[i] & (4 >> k)) g.rect(x - 9 + 6 * k, 213 + 2 * i, 6, 2, p.glass)
            }
    }
    g.flecks(r, 0, 154, W, 107, 3887, p.lit, 0.24, 2)
    for (let j = 0; j < 3; j++) {
        const x = 393 + j * 19
        g.line(x, 144, x - 6, 176, p.ink, 3)
        g.line(x, 144, x + 5, 177, p.stone, 3)
        g.span(x - 8, 145, 18, p.glass)
    }
    for (let j = 0; j < 6; j++) {
        const x = 18 + j * 11
        g.poly(
            [
                [x, 200],
                [x + 4, 185],
                [x + 9, 200]
            ],
            0xd36938
        )
        g.span(x + 2, 195, 5, p.glass)
    }
    g.rect(93, 161, 4, 31, p.stone)
    g.rect(132, 161, 4, 31, p.stone)
    metal(a, g, 81, 156, 69, 14, p.dark)
    type(g, 'START', 99, 159, p.lit)
}
