import { type Artwork, type Layer, W, H, PI, abs, min, max, sin, cos, mix, round, Random, hash } from './paints'
import { type as letters, project } from './architecture'
import { textureLayer } from './definition'
import { metal, timber, lip } from './surface'

function crane(a: Artwork, g: Layer, x: number, y: number, s: number, d: number) {
    const { p } = a
    const rust = mix(p.dark, 0xcb643e, 0.29 + p.light * 0.49)
    const red = mix(p.dark, rust, 0.53),
        light = mix(p.glass, rust, 0.72)
    const X = (u: number) => x + u * d * s,
        Y = (v: number) => y + v * s
    const rod = (u: number, v: number, m: number, n: number, col = red, w = 1) =>
        g.line(X(u), Y(v), X(m), Y(n), col, s * w)
    for (const q of [-1, 1]) {
        const foot = q * 24,
            top = q * 13
        rod(foot, 0, top, -82, p.ink, 4.13)
        rod(foot, -2, top, -83, rust, 2.72)
        rod(foot, -3, top, -81, light, 0.8)
        g.rect(X(foot) - 5 * s, Y(-5), 12 * s, 5 * s, red)
        for (let i = 0; i < 3; i++) g.oval(X(foot - 3 + i * 3.73), Y(-1), s, s, p.ink)
        rod(q * 19, -45, -q * 12, -77, red, 1.82)
    }
    rod(-19, -44, 19, -44, p.ink, 4)
    rod(-19, -44, 19, -44, light, 1.35)
    rod(-18, -77, 4, -111, p.dark, 2)
    rod(13, -77, 4, -111, rust, 2.6)
    for (const u of [-56, -41, 61, 98]) rod(4, -110, u, -80, p.ink, 0.89)
    // Top and bottom girders, diagonal web plates and trolley track.
    rod(-58, -80, 100, -80, rust, 2.3)
    rod(-58, -74, 100, -74, red, 2.73)
    rod(-58, -81, 100, -81, light, 0.81)
    for (let k = -58; k <= 95; k += 5) rod(k, k % 2 ? -80 : -73, k + 5, k % 2 ? -73 : -80, red, 0.77)
    for (let j = 0; j < 8; j++) rod(-13, j * 4.1 - 76, -9, j * 4.1 - 76, p.stone, 0.7)
    rod(-9, -43, -9, -79, p.dark, 0.91)
    g.rect(X(-46) - 13 * s, Y(-90), 26 * s, 10 * s, p.shade)
    for (let j = 0; j < 8; j++) g.rect(X(-55 + j * 2.51), Y(-87), 1.34 * s, 5 * s, light)
    const t = X(49)
    g.rect(t - 6 * s, Y(-73), 12 * s, 8 * s, rust)
    g.rect(t - 4 * s, Y(-72), 9 * s, 4 * s, p.gold)
    rod(44, -65, 44, -36, p.ink, 0.82)
    rod(53, -65, 53, -36, p.ink, 0.82)
    g.rect(t - 6 * s, Y(-37), 12 * s, 4 * s, p.ink)
    g.rect(t - 9 * s, Y(-34), 18 * s, 5 * s, rust)
    g.span(t - 9 * s, Y(-34), 18 * s, p.gold)
    for (let i = 0; i < 4; i++) g.rect(t + (-8 + 4 * i) * s, Y(-34), 1.4 * s, 4 * s, p.dark)
    g.oval(X(4), Y(-112), 1, 1, 0xff6b57)
    g.animate('light', X(4), Y(-112), 1, 0xff5e55)
    if (p.night) g.glow(t, Y(-69), 9 * s, p.gold, 0.43)
}
function boiler(a: Artwork, g: Layer, x: number, base: number, r: number, h: number, chimney = false) {
    const { p } = a
    const top = base - h
    const tone = mix(p.shade, 0x716a63, 0.24 + p.light * 0.35)
    const light = mix(p.lit, p.glass, 0.28)
    g.oval(x, top, r, r * 0.35, p.stone)
    for (let i = -round(r); i <= r; i++) {
        const t = i / r,
            b = abs(t + 0.37 * Math.sign(x - a.sunX))
        const c = mix(tone, p.ink, min(0.74, t * t * 0.63))
        const hi = mix(c, light, 0.12 + 0.26 * max(0, 1 - b * 3))
        g.rect(x + i, top, 1, h, hi)
        for (let v = 0; v < h; v += chimney ? 18 : 23) {
            const y = top + v + (1 - t * t) * r * 0.17
            if (chimney) g.rect(x + i, y, 1, 8, mix(0xc85438, c, 0.39))
            g.rect(x + i, y, 1, 1.1, p.dark)
            g.rect(x + i, y + 1, 1, 0.53, light)
        }
    }
    g.oval(x, top, r + 1.4, r * 0.24, p.dark)
    g.oval(x, top - 1, r, 0.16 * r, chimney ? p.ink : p.stone)
    if (chimney) {
        g.animate('steam', x, top - 1, 37, p.fog)
        g.dot(x - r, top - 3, p.hot)
        g.animate('light', x - r, top - 3, 1, 0xff6152)
    } else {
        g.rect(x - 5, top - 5, 10, 5, p.dark)
        g.rect(x + r * 0.42, top + 1, 4, h, p.ink)
        for (let y = top + 1; y < base; y += 3) g.span(x + r * 0.42, y, 4, p.stone)
    }
}
function assembly(a: Artwork, g: Layer, x: number, y: number, width: number, num: number) {
    const { p } = a
    const r = new Random(hash(a.key + ' machinery ' + x))
    for (let j = 0; j < num; j++) {
        const left = x + (j * width) / num,
            w = width / num,
            top = y - r.int(28, 52)
        g.rect(left, top, w + 1, y - top, p.dark)
        g.rect(left + 2, top + 2, w - 4, y - top - 2, p.shade)
        g.rect(left + 4, top + 3, w - 8, 11, p.ink)
        for (let u = left + 5; u < left + w - 6; u += 4) {
            const on = r.unit() > 0.46
            g.rect(u, top + 4, 2.9, 6, on ? p.gold : p.stone)
            g.rect(u, top + 7, 2.9, 0.64, p.dark)
            if (on && p.night) g.glow(u, top + 8, 8, p.gold, 0.24)
        }
        for (let u = left + 3; u < left + w; u += 6) {
            g.rect(u, top - 5, 0.68, 5, p.ink)
            g.rect(u, top + 15, 2, y - top - 15, p.dark)
        }
        g.rect(left, top - 5, w, 1, p.dark)
        g.span(left, top, w, p.stone)
    }
    for (let j = 0; j < 3; j++) {
        const v = y - 8 - j * 5
        g.rect(x, v, width, 4, p.ink)
        g.span(x, v, width, p.lit)
        g.span(x, v + 1, width, p.stone)
        for (let u = x + 8; u < x + width; u += 23) g.rect(u, v - 0.4, 2, 4.75, p.dark)
    }
}
export function docks(a: Artwork, g: Layer, y: number) {
    const { p } = a
    if (a.is('harbor')) {
        for (let j = 0; j < 5; j++) crane(a, g, j * 98 + 46, y, j % 2 ? 0.57 : 0.84, j % 2 ? -1 : 1)
        g.rect(0, y - 3, W, 3, p.ink)
        return
    }
    if (a.is('industrial-canal')) crane(a, g, 74, y, 0.93, 1)
    for (let i = 0; i < 7; i++) {
        const u = 27 + i * 77
        if (i === 0 && a.is('industrial-canal')) continue
        boiler(a, g, u, y, 6 + (i % 3), 75 + ((i * 47) % 51), true)
        boiler(a, g, u + 19, y - 3, 15 + (i % 4), 41 + ((i * 37) % 39))
    }
    assembly(a, g, 0, y, W, 11)
    for (let i = 0; i < 7; i++) {
        const u = 22 + i * 79,
            top = y - 31 - (i % 3) * 9
        g.rect(u, top, 7, y - top, p.ink)
        g.rect(u + 2, top + 1, 1, y - top, p.glass)
        g.line(u, top - 1, u + 19, top - 11, p.dark, 1.3)
        g.rect(u + 16, top - 12, 7, 3, p.gold)
        g.glow(u + 18, top - 10, 16, p.gold, p.night ? 0.51 : 0.16)
    }
}

function cargo(a: Artwork, w: number, h: number, n: number) {
    const { front, p } = a
    const g = textureLayer(front, w, h)
    const paint = [0xaf5340, 0x366b81, 0x738381, 0x536999, 0x973633][n % 5]
    const tone = mix(p.shade, paint, 0.56 + p.light * 0.36)
    const trim = mix(tone, p.glass, 0.39),
        low = mix(tone, p.ink, 0.48)
    g.rect(0, 0, w, h, p.ink)
    g.fade(1, 1, w - 2, h - 3, tone, low, 14)
    for (let i = 4; i < w - 4; i += 4) {
        g.rect(i, 3, 1.7, h - 6, tone)
        g.rect(i, 3, 0.55, h - 6, trim)
        g.rect(i + 1.7, 3, 0.87, h - 6, low)
    }
    for (const u of [3, w - 4]) g.rect(u, 2, 1, h - 4, trim)
    g.rect(2, 1, w - 4, 1, trim)
    if (w > 36) {
        const high = mix(trim, p.sun, 0.43)
        letters(g, n % 2 ? 'NORTH' : 'OCEAN', 6, 5, high, 0.73)
        g.rect(w - 12, 4, 7, 9, p.gold)
        g.rect(w - 11, 5, 5, 3, low)
        for (let j = 0; j < 3; j++) g.span(w - 11, 9 + j, 4 - j, p.ink)
    } else {
        for (const u of [6, 12, w - 10, w - 5]) {
            g.rect(u, 2, 1.46, h - 4, p.dark)
            g.rect(u + 0.6, 3, 0.6, h - 6, trim)
            g.span(u - 1, h - 9, 4, p.glass)
        }
        g.rect(w * 0.5, 1, 0.85, h - 2, p.ink)
    }
    return g
}
export function freight(a: Artwork, g: Layer, y: number) {
    const { p } = a
    g.oval(281, y + 17, 153, 5, p.ink)
    g.poly(
        [
            [148, y - 8],
            [411, y - 8],
            [391, y + 17],
            [164, y + 17]
        ],
        0x263145
    )
    g.poly(
        [
            [159, y + 9],
            [396, y + 9],
            [392, y + 16],
            [164, y + 16]
        ],
        mix(0xb24b38, p.ink, 0.33)
    )
    g.rect(147, y - 9, 264, 2, p.lit)
    for (let i = 0; i < 8; i++) g.rect(351 + i * 5, y - 5, 2.5, 1.7, p.glass)
    g.rect(177, y - 40, 31, 31, p.stone)
    for (let j = 0; j < 3; j++) {
        const v = y - 30 + j * 7
        g.rect(175, v, 35, 2, p.dark)
        for (let i = 0; i < 4; i++) g.rect(178 + i * 7, v + 2, 4, 2, p.glass)
    }
    g.line(187, y - 33, 187, y - 9, p.dark, 1.15)
    g.line(204, y - 33, 204, y - 9, p.dark, 0.72)
    g.rect(176, y - 44, 41, 10, p.glass)
    g.rect(178, y - 42, 36, 5, p.shade)
    for (let i = 0; i < 8; i++) g.rect(180 + i * 4.12, y - 41, 2, 3, p.gold)
    g.line(193, y - 44, 193, y - 58, p.dark, 1.4)
    g.line(186, y - 53, 198, y - 53, p.stone, 0.64)
    g.animate('light', 193, y - 58, 1, p.hot)
    g.rect(161, y - 31, 11, 20, p.dark)
    g.rect(161, y - 28, 11, 6, p.hot)
    g.animate('steam', 165, y - 32, 24, p.lit)
    for (let j = 0; j < 3; j++)
        for (let i = 0; i < 5; i++) {
            if (j === 2 && (i === 0 || i === 4)) continue
            const x = 221 + i * 29,
                v = y - 9 - j * 13
            project(g, cargo(a, 60, 26, i + j * 2), 60, 26, x, x + 29, v, v, v - 17, 0, 0, 13)
        }
    letters(g, 'S 12', 366, y + 2, p.glass, 0.64)
    g.glow(191, y - 36, 20, p.gold, 0.21)
}
export function quay(a: Artwork) {
    const { p, front: g } = a
    g.fade(0, 211, W, 45, p.stone, p.ink)
    for (let i = 0; i < 12; i++) g.line(i * 56, 211, 256 + (i * 56 - 256) * 1.39, H, p.ink, 0.81)
    g.rect(0, 211, W, 5, p.dark)
    for (let u = 0; u < W; u += 27) {
        g.poly(
            [
                [u, 211],
                [u + 11, 211],
                [u + 15, 216],
                [u + 4, 216]
            ],
            p.gold
        )
    }
    for (let n = 0; n < 2; n++)
        for (let i = 0; i < 2; i++) {
            const x = i ? 409 : 91,
                sign = i ? -1 : 1
            if (n === 1 && i) continue
            const bottom = 232 - n * 48
            project(
                g,
                cargo(a, 106, 49, n * 3 + i + 1),
                106,
                49,
                x - sign * 108,
                x,
                bottom + 3,
                bottom,
                126,
                p.ink,
                0.18
            )
            project(
                g,
                cargo(a, 36, 49, n * 3 + i + 1),
                36,
                49,
                x,
                x + sign * 26,
                bottom,
                bottom - 19 + n * 9,
                126,
                p.ink,
                0.43
            )
        }
    for (const x of [129, 366]) {
        g.oval(x, 228, 13, 2.61, p.ink)
        metal(a, g, x - 7, 210, 14, 16, p.dark)
        g.oval(x, 210, 11, 3, p.ink)
        g.oval(x, 209, 10, 2.7, p.stone)
        for (let k = 0; k < 4; k++) g.oval(x, 215 + k * 1.84, 9, 2.41, k % 2 ? p.gold : p.dark)
    }
    timber(a, g, 139, 236, 186, 4, mix(p.stone, p.dark, 0.34))
    lip(a, g, 141, 240, 187, 4)
}

export function refinery(a: Artwork) {
    const { p, front: g, horizon } = a
    const iron = mix(p.shade, 0x42627b, 0.38),
        cap = mix(p.lit, 0xa9c1ca, 0.44)
    g.fade(0, horizon, W, H - horizon, iron, p.ink)
    for (const d of [-1, 1])
        for (let i = 0; i < 12; i++) {
            const t = i / 11,
                s = 1 / (1.96 - t * 1.21)
            const y = horizon + 6 + (s - 0.5) * 88,
                x = 263 + d * (69 * s + 47)
            g.rect(x - 4 * s, y - 6 * s, 8 * s, 7 * s, p.ink)
            g.line(x - 3 * s, y - 3 * s, x + 3 * s, y - 3 * s, p.stone, 0.8)
            if (i % 3 === 0) {
                g.line(x - 17 * s, y, x + 18 * s, y, p.dark, 1.02)
                g.line(x, y - 10 * s, x, y - 54 * s, p.ink, 2 * s)
                g.line(x, y - 54 * s, x - 14 * d * s, y - 50 * s, p.lit, 1.2 * s)
                g.glow(x - 12 * d * s, y - 48 * s, 16 * s, p.gold, 0.45)
            }
        }
    for (const u of [89, 414]) {
        boiler(a, g, u, 167, 45, 82)
        g.rect(u - 39, 123, 77, 12, p.ink)
        letters(g, u < 250 ? 'SILO 16' : 'SILO 27', u - 25, 126, cap, 0.97)
        g.rect(u - 25, 84, 2, 89, p.dark)
        for (let i = 0; i < 15; i++) g.span(u - 28, 86 + i * 5.72, 11, p.stone)
        g.rect(u - 17, 84, 1, 86, p.dark)
        g.rect(u - 27, 81, 11, 2, p.gold)
        for (let i = 0; i < 5; i++) {
            const x = u - 41 + i * 19
            g.rect(x, 72, 1, 13, cap)
            g.span(x, 72, 19, p.stone)
        }
    }
    function pipe(start: number, y: number, w: number, joint: number) {
        const low = mix(iron, p.ink, 0.36)
        g.rect(start, y, w, 13, p.ink)
        g.fade(start, y + 1, w, 11, cap, low, 8)
        g.rect(start, y + 2.2, w, 1.53, p.stone)
        g.rect(start, y + 3.15, w, 0.89, cap)
        g.rect(start, y + 8.54, w, 2.8, low)
        for (let u = start + joint; u < start + w; u += 56) {
            g.rect(u - 3, y - 2, 6, 17, p.ink)
            g.fade(u - 2, y - 1, 4, 15, cap, p.shade, 8)
            g.span(u - 2, y, 4, p.glass)
            rivets(g, u, y + 8, p.glass, p.dark)
        }
    }
    for (let j = 0; j < 3; j++) pipe(j === 0 ? 0 : 76, 145 + j * 19, j === 0 ? 533 : 455, j * 10 + 18)
    g.rect(0, 197, W, 59, p.dark)
    for (let y = 201; y < 256; y += 5) {
        g.span(0, y, W, iron)
        for (let u = -3; u < W; u += 16) g.line(u, y, u + 3, y + 1, p.stone, 0.68)
    }
    for (let x = 0; x < W; x += 42) {
        g.rect(x, 202, 5, 42, p.ink)
        g.line(x, 204, x + 34, 250, p.ink, 2)
    }
    for (let j = 0; j < 2; j++) {
        const x = 138 + 176 * j
        g.rect(x - 6, 130, 12, 82, p.ink)
        metal(a, g, x - 4, 131, 8, 80, iron)
        g.oval(x, 131, 9, 3, cap)
        g.oval(x, 133, 8, 3, p.dark)
        g.ring(x, 150, 14, 0x842e30, 2.3)
        for (let k = 0; k < 6; k++) {
            const q = (PI * k) / 3
            g.line(x, 150, x + sin(q) * 13, 150 + cos(q) * 13, 0x99383a, 1.17)
        }
        g.ring(x, 150, 13.15, 0xd57650, 0.59)
        g.oval(x, 150, 3, 3, iron)
        rivets(g, x, 150, p.glass, p.ink)
        g.rect(x - 2.5, 123, 5, 8, p.ink)
        g.rect(x - 1.5, 124, 2, 7, cap)
        g.oval(x, 117, 9, 9, p.ink)
        g.oval(x, 117, 7.6, 7.6, p.glass)
        for (let k = -3; k <= 3; k++) {
            const q = (PI * k) / 7
            g.line(x + sin(q) * 5, 117 - cos(q) * 5, x + sin(q) * 6.5, 117 - cos(q) * 6.5, p.dark, 0.62)
        }
        g.line(x, 117, x + (j === 1 ? -3 : 1.32), 112, 0x98323a, 0.98)
        g.oval(x, 117, 0.5, 0.5, p.ink)
    }
    for (const u of [65, 380]) g.animate('steam', u, 183, 36, p.glass)
}
function rivets(g: Layer, x: number, y: number, lit: number, dark: number) {
    g.oval(x, y, 1.38, 1.38, dark)
    g.oval(x - 0.22, y - 0.41, 0.48, 0.48, lit)
}
