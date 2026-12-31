import { ashlar, cast, lip, plaster, timber } from './surface'
import { Artwork, Layer, Random, hash, mix, sin, cos, round, abs, floor, min, max, PI } from './paints'
import { broadleaf, leaves, tuft, hedge } from './grove'

type Lettering = (
    g: Layer,
    text: string,
    x: number,
    y: number,
    color: number,
    scale?: number,
    vertical?: boolean
) => void

function bouquet(a: Artwork, g: Layer, r: Random, x: number, y: number, s: number, index: number, container = true) {
    const { p } = a
    const greens = leaves(a, 0x579458)
    const petals = [0xf1aa5b, 0xee6470, 0x9a7dee, 0xfce4d3, 0xdb78ad, 0xf9cb5e]
    const clay = mix(p.shade, index % 2 ? 0xba623e : 0x577582, 0.7)
    const hue = mix(petals[index % petals.length], p.shade, p.night ? 0.29 : 0.13)
    const k = container ? s * 0.8 : 0
    if (container) {
        g.oval(x, y, s * 0.86, s * 0.22, p.ink)
        g.poly(
            [
                [x - s * 0.68, y - k],
                [x + s * 0.67, y - k],
                [x + s * 0.46, y],
                [x - s * 0.41, y]
            ],
            clay
        )
        g.rect(x - s * 0.32, y - k, s * 0.16, k, mix(clay, p.sun, 0.33))
        g.rect(x - s * 0.74, y - k, s * 1.42, max(2, s * 0.17), p.ink)
        g.span(x - s * 0.7, y - k, s * 1.35, p.lit)
    }
    for (let i = 0; i < s * 1.8; i++) {
        const angle = r.unit() * PI,
            len = r.unit() * s * 0.9
        const u = x + cos(angle) * len,
            v = y - k - s * 0.16 - sin(angle) * len
        g.line(x, y - k, u, v, greens[1])
        g.oval(u, v, 1 + r.unit() * 2, 2, greens[r.int(1, 3)])
        if (i % 3 === 0) {
            g.oval(u, v, 2, 2, hue)
            g.span(u - 1, v - 2, 2, mix(hue, p.sun, 0.46))
            g.dot(u, v, p.gold)
        }
    }
}

function loaves(a: Artwork, g: Layer, r: Random, x: number, y: number, w: number) {
    const { p } = a
    for (let k = 0; k < 3; k++) {
        const v = y - 4 - k * 11
        g.rect(x, v, w, 4, p.ink)
        g.span(x, v, w, mix(p.gold, p.shade, 0.34))
        for (let j = 0; j < floor(w / 14); j++) {
            const u = x + j * 14 + 8
            const shade = mix(0xb45c32, p.hot, 0.15 + r.unit() * 0.48)
            g.oval(u, v - 3, 7, 4, p.dark)
            if (k === 1 && j % 3 !== 2) {
                g.rect(u - 4, v - 8, 9, 7, shade)
                g.rect(u - 4, v - 4, 9, 2, 0xffdd98)
                g.oval(u, v - 8, 4, 1, 0xffedc0)
                g.rect(u - 1, v - 10, 3, 3, 0xb84147)
            } else {
                if (k === 2 && j % 3 === 0) {
                    for (let b = 0; b < 4; b++) g.line(u + b * 3 - 6, v - 3, u + b * 3 - 3, v - 13, shade, 3)
                } else {
                    g.oval(u, v - 4, k ? 5 : 7, k ? 4 : 3, shade)
                    if (j % 3 === 0) g.oval(u, v - 5, 3, 1, p.ink)
                    else for (let b = -3; b <= 3; b += 3) g.line(u + b, v - 7, u + b - 1, v - 5, p.sun)
                }
                g.span(u - 6, v - 2, 10, 0x82402a)
            }
            if (j % 2) {
                g.rect(u - 3, v - 1, 7, 4, 0xffe6be)
                g.span(u - 2, v, 4, p.shade)
            }
        }
    }
}

function awning(g: Layer, x: number, y: number, w: number, col: number, trim: number, ink: number) {
    const n = round(w / 12)
    const unit = w / n
    g.rect(x, y - 4, w, 6, ink)
    for (let j = 0; j < n; j++) {
        const c = j % 2 ? trim : col
        const l = x + j * unit
        const offset = (l - x - w / 2) * 0.096
        g.poly(
            [
                [l, y],
                [l + unit + 1, y],
                [l + unit + offset + 2, y + 15],
                [l + offset, y + 15]
            ],
            c
        )
        g.line(l, y, l + offset, y + 15, mix(c, ink, 0.16))
        const u = l + offset
        g.rect(u, y + 15, unit + 2, 6, mix(c, ink, 0.22))
        g.oval(u + unit * 0.5, y + 21, unit * 0.52, 3, mix(c, ink, 0.29))
        g.span(u, y + 14, unit + 1, mix(c, 0xfff1c8, 0.26))
        g.span(u + 2, y + 22, unit - 3, mix(c, ink, 0.33))
    }
}

export function boutique(a: Artwork, g: Layer, type: Lettering) {
    const f = a.front,
        { p } = a,
        r = new Random(hash('facade/' + a.key))
    const florist = a.is('flower-shop')
    const x = florist ? 123 : 103,
        w = florist ? 288 : 305
    const left = x + 12,
        right = x + w - 12
    const door = florist ? left + 145 : left + 54
    const dark = mix(p.ink, florist ? 0x143a3f : 0x431e2e, 0.46)
    const base = mix(p.shade, florist ? 0x33705d : 0x814531, p.night ? 0.46 : 0.8)
    const lacquer = mix(base, florist ? 0x8eb181 : 0xf49d66, 0.33)
    const red = mix(0xc35647, dark, 0.18)
    const white = mix(0xffe4bc, p.glass, 0.22)
    const highlights = mix(white, p.sky, p.night ? 0.32 : 0.13)
    const roof = florist ? 77 : 38
    const accent = florist ? 0x6eb795 : 0xe39a47
    // Recessed ground floor and weathered upper storey.
    g.rect(x - 4, roof, w + 8, 207 - roof, dark)
    g.fade(x, roof + 3, w, 204 - roof, p.stone, base)
    const brick = mix(p.shade, florist ? 0x5d876e : 0xc06849, p.night ? 0.37 : 0.71)
    ashlar(g, x, roof, w, 64, brick, mix(brick, dark, 0.59), white, 6)
    lip(a, g, x, roof + 6, w, 14, 0.64)
    if (!florist) {
        g.rect(x - 6, roof - 6, w + 12, 9, p.ink)
        g.span(x - 7, roof - 6, w + 14, p.glass)
        timber(a, g, x - 4, roof - 3, w + 8, 5, base)
        ashlar(g, x + 29, roof - 23, 21, 18, brick, dark, white, 5)
        lip(a, g, x + 29, roof - 22, 21, 9, 0.5)
        g.rect(x + 25, roof - 29, 29, 8, dark)
        g.span(x + 25, roof - 29, 29, p.lit)
        g.animate('steam', x + 39, roof - 27, 28, p.glass)
        for (let i = 0; i < 4; i++) {
            const u = x + 44 + 73 * i
            g.oval(u, 64, 24, 21, base)
            for (let j = 0; j < 14; j++) {
                const theta = ((j + 0.03) * PI) / 13
                g.line(
                    u - 19 * cos(theta),
                    66 - 18 * sin(theta),
                    u - 24 * cos(theta),
                    66 - 22 * sin(theta),
                    j % 3 ? lacquer : white,
                    2
                )
            }
            g.oval(u, 66, 22, 19, dark)
            g.rect(u - 22, 64, 45, 25, dark)
            g.oval(u, 65, 18, 15, highlights)
            g.fade(u - 18, 62, 37, 24, highlights, i % 2 ? p.fog : p.hot, 6)
            const blind = i === 2 ? 8 : 2
            for (let k = 0; k < 4; k++) g.rect(u - 14 + 9 * k, 62, 3, 25, mix(base, white, 0.46))
            for (let j = 0; j < blind; j++) g.span(u - 18, 64 + j * 2, 37, j % 2 ? base : dark)
            g.rect(u - 1, 48, 3, 40, dark)
            g.rect(u - 19, 62, 38, 3, dark)
            for (const d of [-1, 1]) {
                g.line(u, 63, u + 13 * d, 54, dark, 2)
                g.rect(u + 22 * d - 4, 68, 9, 20, base)
                for (let j = 0; j < 6; j++) g.span(u + 22 * d - 3, 70 + 3 * j, 7, dark)
            }
            g.rect(u - 26, 83, 54, 7, dark)
            g.span(u - 26, 83, 54, white)
            if (i !== 1) for (let j = 0; j < 3; j++) bouquet(a, g, r, u - 13 + j * 12, 83, 7, j + i, false)
        }
    } else {
        const apex = x + 157
        g.poly(
            [
                [x - 8, 80],
                [apex, 9],
                [x + w + 8, 80]
            ],
            dark
        )
        g.poly(
            [
                [x + 8, 76],
                [apex, 17],
                [x + w - 6, 76]
            ],
            base
        )
        for (let i = 0; i < 10; i++) {
            const v = 21 + 5.8 * i,
                l = apex - 12 * i
            timber(a, g, l, v, i * 22, 6, mix(dark, lacquer, 0.29 + i * 0.058), false)
        }
        for (const u of [x - 9, x + w + 10]) {
            g.line(u, 79, apex, 8, dark, 6)
            g.line(u, 78, apex, 7, highlights, 2)
            g.line(u, 86, apex, 15, lacquer, 2)
        }
        g.oval(apex, 52, 23, 23, dark)
        g.oval(apex, 52, 19, 19, highlights)
        for (let i = 0; i < 8; i++)
            g.line(apex, 52, apex + 19 * cos((i * PI) / 4), 52 + 19 * sin((i * PI) / 4), base, 2)
        g.oval(apex, 52, 6, 6, dark)
        g.oval(apex, 52, 4, 4, white)
        timber(a, g, x - 5, 78, w + 9, 10, dark)
        g.span(x - 5, 78, w + 9, white)
    }

    g.rect(x, 88, w, 118, dark)
    plaster(a, g, left - 4, 92, w - 16, 111, base)
    // The entrance is set back one step. The lintel, door and window
    // frames share a baseline, regardless of where the door sits.
    g.rect(door - 29, 112, 59, 93, dark)
    g.rect(door - 24, 114, 49, 85, lacquer)
    g.rect(door - 21, 116, 43, 82, dark)
    g.fade(door - 18, 120, 37, 52, mix(dark, p.hot, 0.33), mix(dark, white, 0.56))
    timber(a, g, door - 17, 177, 35, 17, base)
    g.rect(door - 14, 180, 29, 11, dark)
    timber(a, g, door - 13, 181, 27, 9, base)
    for (let k = 0; k < 3; k++) g.rect(door - 18, 130 + 14 * k, 37, 2, dark)
    g.rect(door - 1, 120, 2, 52, dark)
    g.rect(door + 14, 163, 4, 13, 0xffc475)
    g.rect(door - 12, 147, 24, 12, white)
    type(g, 'OPEN', door - 11, 149, dark)
    g.rect(door - 30, 199, 61, 6, p.stone)
    g.rect(door - 34, 204, 69, 5, p.shade)
    g.span(door - 34, 204, 69, highlights)
    for (const [u, v] of [
        [left, door - 31],
        [door + 31, right]
    ]) {
        const width = v - u
        g.rect(u, 112, width, 79, dark)
        g.fade(u + 4, 117, width - 8, 65, florist ? 0x557c69 : 0xc9703d, mix(p.ink, p.gold, 0.18), 11)
        const count = max(1, round(width / 49))
        for (let j = 0; j < count; j++) {
            const t = u + (width * (j + 0.45)) / count
            g.rect(t, 119, 1, 18, p.ink)
            g.poly(
                [
                    [t - 7, 139],
                    [t - 2, 133],
                    [t + 3, 133],
                    [t + 8, 139]
                ],
                p.ink
            )
            g.span(t - 6, 140, 14, p.sun)
            g.glow(t, 142, 26, p.gold, 0.71)
            if (florist) {
                for (let k = 0; k < 4; k++) bouquet(a, g, r, t - 14 + k * 9, 179, 8 + (k % 3) * 3, j + k)
            }
        }
        if (!florist && width > 50) loaves(a, g, r, u + 5, 182, width - 11)
        if (florist && u === left) {
            g.rect(u + 6, 138, 1, 12, dark)
            g.rect(u + 9, 138, 1, 12, dark)
            bouquet(a, g, r, u + 8, 157, 10, 4)
        }
        // Reflected sky remains on the outside of the display glass.
        for (let j = 0; j < 47; j++) {
            for (let k = 0; k < min(width - j * 0.44, width * 0.38); k++)
                g.shade(u + 4 + round(width * 0.3) - j * 0.44 + k, 134 + j, p.glass, 0.093 * (k % 2 ? 1 : 0.74))
        }
        timber(a, g, u + 2, 182, width - 5, 5, lacquer)
        g.span(u + 1, 182, width - 2, white)
        for (let k = 0; k <= count; k++) {
            const t = u + (width * k) / count
            g.rect(t - 1, 115, 4, 67, dark)
            g.rect(t + 2, 115, 1, 66, lacquer)
            if (k < count) for (let j = 0; j < 19; j++) g.shade(t + 21 - j * 0.6, 137 + j, white, 0.32)
        }
        for (let j = 0; j < floor(width / 8); j++)
            timber(a, g, u + j * 8, 189, 8, 16, mix(base, p.ink, 0.09 + r.unit() * 0.22))
        lip(a, g, u, 187, width, 9, 0.49)
        awning(g, u, 109, width, florist ? base : red, florist ? lacquer : white, dark)
        lip(a, g, u, 132, width, 13, 0.52)
    }
    g.rect(x - 6, 86, w + 12, 5, dark)
    g.span(x - 6, 86, w + 12, lacquer)
    timber(a, g, x + 4, 91, w - 8, 18, base)
    lip(a, g, x, 90, w, 7, 0.58)
    g.span(x + 7, 92, w - 14, highlights)
    g.span(x + 7, 109, w - 14, dark)
    const mid = x + w * 0.5
    g.oval(mid, 98, 64, 19, dark)
    g.oval(mid, 98, 61, 16, florist ? base : 0x883d31)
    type(g, florist ? 'BLOOM' : 'BAKERY', round(mid - (florist ? 29 : 35)), 92, white, 2)
    for (const d of [-1, 1]) {
        g.span(mid + d * 85 - 18, 101, 36, accent)
        g.span(mid + d * 85 - 11, 98, 22, accent)
        for (let i = 0; i < 3; i++) g.oval(mid + d * 48 + cos(i * 2.1) * 3, 98 + sin(i * 2.1) * 3, 2, 2, white)
        const u = d === 1 ? right + 6 : left - 6
        g.rect(u - 3, 93, 7, 111, dark)
        timber(a, g, u - 2, 92, 4, 111, lacquer)
        g.rect(u - 6, 191, 13, 14, dark)
        g.span(u - 6, 191, 13, highlights)
        g.rect(u - 5, 135, 10, 17, dark)
        g.rect(u - 3, 137, 6, 13, white)
        g.glow(u, 145, 31, p.gold, 0.48)
        g.animate('light', u, 145, 4, p.gold)
    }
    if (florist) {
        for (let i = 0; i < 45; i++) {
            const u = r.int(x - 19, right + 24)
            if (abs(door - u) < 42) continue
            const v = i < 23 ? 199 : 211
            bouquet(a, g, r, u, v, r.int(10, 20), i)
        }
        for (let j = 0; j < 21; j++) {
            const u = x + 13 + j * 13
            const v = 75 + 4 * sin(j * 0.6)
            if (abs(u - mid) > 34) tuft(g, r, u, v, 9, leaves(a))
            if (j % 3 === 0 && abs(u - mid) > 39) bouquet(a, g, r, u, v + 6, 7, j, false)
        }
    } else {
        const u = right - 9
        g.line(u, 176, u + 7, 212, dark, 3)
        g.rect(u - 18, 174, 25, 37, lacquer)
        g.rect(u - 16, 176, 21, 33, 0x253239)
        for (let j = 0; j < 8; j++) g.span(u - 13, 181 + j * 3, r.int(7, 14), white)
        for (let j = 0; j < 4; j++) bouquet(a, g, r, x - 13 + j * 12, 211, 14, j)
    }
    g.rect(x - 17, 209, door - x - 23, 2, dark)
    g.rect(door + 36, 208, right - door - 22, 2, dark)
    if (p.night || p.wet) {
        g.glow(mid, 157, w * 0.52, p.gold, 0.19, 0.55)
        g.glow(mid, 211, w * 0.67, p.gold, 0.42, 0.23)
        for (let j = 0; j < 730; j++) {
            const u = r.int(x - 7, x + w),
                v = r.int(212, 251)
            const c = g.at(u, 192 - 2 * (v - 211))
            for (let k = 0; k < r.int(2, 14); k++) g.shade(u + k, v, c, 0.2)
        }
    }
    cast(a, g, x, roof, w, 205 - roof, 0.24, true)
    lip(a, g, x + 2, 109, w - 5, 10, 0.32)
    broadleaf(a, f, 473, 211, florist ? 155 : 127, leaves(a), 24)
    hedge(a, f, 221, 444, 531, 21)
}
