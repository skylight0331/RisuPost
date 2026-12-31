import { ashlar, cast, lip, timber } from './surface'
import { Artwork, W, abs, mix, round, max, sin, type Palette } from './paints'
import { leaves, tuft } from './grove'

// The courtyard is a frontal elevation. Only the floorboards, rafters
// and wall returns converge towards the central hall.
function finish(p: Palette) {
    const wood = mix(p.dark, 0x9e5435, 0.28 + p.light * 0.54)
    const dark = mix(p.ink, 0x542929, 0.24 + p.light * 0.42)
    const light = mix(wood, p.sun, 0.29 + p.light * 0.2)
    const plaster = mix(p.stone, p.sun, 0.32 + p.light * 0.37)
    const shade = mix(p.ink, 0x3b2332, 0.32)
    return { wood, dark, light, plaster, shade }
}
function slidingDoor(a: Artwork, x: number, y: number, w: number, h: number, lit: boolean, half = false) {
    const { back: g, p } = a
    const { dark, plaster, light, shade, wood } = finish(p)
    const paper = lit && p.night ? mix(0xffab66, p.sun, 0.29) : mix(plaster, p.glass, 0.24)
    const lattice = mix(dark, paper, 0.25)
    timber(a, g, x, y, w, h, dark)
    g.rect(x + 1, y + 1, w - 3, h - 3, plaster)
    g.fade(x + 1, y + 1, w - 2, h - 2, mix(paper, shade, 0.65), paper, 9)
    g.rect(x + 2, y + 2, 2, h - 4, mix(paper, shade, 0.44))
    for (let i = 4; i < w - 2; i += 4) g.rect(x + i, y + 1, 1, h - 1, lattice)
    for (let j = 4; j < h - 3; j += 5) g.span(x + 1, y + j, w - 1, lattice)
    for (const v of [y + 2, y + 7, y + h - 9, y + h - 4]) g.span(x + 1, v, w - 2, wood)
    timber(a, g, x, y, 2, h, wood)
    g.span(x, y + h - 1, w, light)
    if (half) {
        timber(a, g, x, y + h - 9, w, 9, wood)
        timber(a, g, x + 2, y + h - 8, w - 4, 6, dark)
        g.span(x + 2, y + h - 3, w - 4, mix(wood, light, 0.47))
    }
    g.rect(x + w - 2, y + round(h * 0.57), 3, 4, shade)
    g.dot(x + w - 1, y + round(h * 0.57) + 2, light)
}

function centralRoom(a: Artwork, x: number, y: number, w: number) {
    const { back: g, p } = a
    const { wood, dark, light, shade, plaster } = finish(p)
    g.fade(x, y, w, 52, shade, mix(wood, p.shade, 0.58), 6)
    g.fade(x + 12, y + 13, w - 24, 24, mix(wood, shade, 0.38), mix(p.hot, wood, 0.38), 7)
    g.rect(x + 15, y + 22, w - 30, 16, dark)
    for (let i = 0; i < 4; i++) slidingDoor(a, x + 15 + i * 15, y + 14, 15, 21, true)
    g.rect(x + 40, y + 12, 14, 25, wood)
    g.rect(x + 41, y + 14, 12, 22, mix(plaster, p.gold, 0.43))
    g.line(x + 44, y + 30, x + 48, y + 20, p.shade)
    g.line(x + 48, y + 25, x + 51, y + 23, p.shade)
    g.span(x + 46, y + 19, 5, p.shade)
    g.rect(x + 45, y + 22, 2, 2, p.shade)
    for (let i = 0; i < 6; i++) {
        const v = y + 37 + i * 2
        g.span(x + 9 - i, v, w - 16 + 2 * i, mix(dark, p.hot, i / 19))
        g.span(x + 14 + i * 6, v, 14 - i, light)
    }
    const desk = x + 31
    g.rect(desk, y + 38, 32, 3, shade)
    g.span(desk, y + 38, 32, light)
    for (let i = 0; i < 2; i++) g.rect(desk + 3 + i * 22, y + 41, 3, 4, shade)
    g.rect(desk + 2, y + 35, 9, 3, dark)
    g.span(desk + 3, y + 36, 8, plaster)
    g.oval(desk + 24, y + 35, 3, 3, mix(p.mint, p.shade, 0.55))
    g.oval(desk + 19, y + 36, 2, 1, p.glass)
    for (const u of [x, x + w - 11]) {
        g.rect(u, y + 6, 11, 43, shade)
        for (let j = 0; j < 3; j++) g.rect(u + 2 + j * 3, y + 9, 1, 39, wood)
        g.rect(u + 6, y + 36, 4, 13, dark)
    }
    // A folded door is suspended horizontally above the open central bay.
    g.poly(
        [
            [x + 2, y + 4],
            [x + w - 2, y + 4],
            [x + w - 11, y + 15],
            [x + 12, y + 15]
        ],
        dark
    )
    for (let j = 0; j < 11; j++) {
        const u = x + 8 + j * 8
        g.line(u, y + 5, u + (x + w / 2 - u) * 0.17, y + 13, mix(wood, shade, 0.51))
    }
    g.span(x + 10, y + 14, w - 20, wood)
    if (p.night) g.glow(x + 46, y + 31, 36, p.gold, 0.27)
}

function tiles(a: Artwork, x: number, y: number, r: number) {
    const { back: g, p, rng } = a
    const { shade, wood, light, dark } = finish(p)
    const roof = mix(p.ink, 0x455265, 0.19 + p.light * 0.51)
    const lit = mix(roof, p.lit, 0.29 + p.light * 0.19)
    const edge = p.cold ? mix(p.glass, p.sun, 0.29) : lit
    const band = mix(roof, p.stone, 0.68)
    const crown = (q: number) => y - 48 - 5 * q * q
    const eave = (q: number) => y - 16 * q ** 4
    for (let k = -r; k <= r; k++) {
        const q = abs(k / r),
            v = round(eave(q)),
            top = round(crown(q) + max(0, q - 0.7) * 114)
        g.rect(x + k, v, 1, 10, shade)
        g.rect(x + k, v + 6, 1, 2, dark)
        g.rect(x + k, top, 1, v - top + 2, roof)
        if (q < 0.65) g.rect(x + k, top + 3, 1, 6, mix(roof, p.ink, 0.36))
    }
    // Raised tiles run from a shorter ridge to a long, curved eave.
    const ribs = 27
    for (let i = -ribs; i <= ribs; i++) {
        const t = i / ribs,
            u = abs(t)
        const v = round(eave(t))
        const bottom = x + r * t
        const top = x + r * 0.69 * t
        const ridge = crown(t)
        for (let j = 0; j < v - ridge + 1; j++) {
            const f = j / (v - ridge)
            const pos = top + (bottom - top) * f * (0.8 + 0.2 * f)
            const col = p.cold || i % 3 !== 0 ? edge : band
            const c = mix(col, roof, (1 - f) * 0.51 + sin(j * 0.9) * 0.11 + (i % 5) * 0.031)
            g.rect(pos - 2, ridge + j, 3, 1, p.dark)
            g.rect(pos - 1, ridge + j, 2, 1, c)
            if (j % 7 === 2) g.span(pos - 2, ridge + j, 5, mix(roof, lit, 0.41))
            if (j % 7 === 3) g.span(pos - 2, ridge + j, 3, shade)
        }
        g.oval(bottom, v, 3, 2, shade)
        g.oval(bottom, v - 1, 2, 2, lit)
        g.dot(bottom, v - 1, roof)
        if (p.cold) g.rect(bottom - 3, v - 3, 6, rng.int(2, 5), edge)
        g.line(bottom, v + 3, bottom - 5 * t, v + 9, dark, 3)
        g.span(bottom - 1, v + 5, 3, wood)
        g.span(bottom - 1, v + 4, 3, light)
        if (i % 2 === 0) g.span(bottom - 1, v + 6, 2, p.glass)
        if (u > 0.97) g.line(bottom, v - 2, top, ridge - 2, lit, 2)
    }
    const rw = round(r * 0.701)
    for (let i = -rw; i <= rw; i++) {
        const v = crown(i / rw) - 1 - 2 * (i / rw) ** 6
        g.rect(x + i, v - 3, 1, 7, p.ink)
        g.dot(x + i, v - 3, edge)
        g.dot(x + i, v, lit)
        if (i % 8 === 0) g.dot(x + i, v, roof)
    }
    for (const d of [-1, 1]) {
        const u = x + d * rw
        g.line(u - 6 * d, y - 56, u + 5 * d, y - 63, p.dark, 4)
        g.line(u - 6 * d, y - 56, u + 6 * d, y - 64, edge)
        g.line(x + d * r, y - 16, x + d * (r + 4), y - 24, roof, 3)
        g.line(x + d * r, y - 16, x + d * (r + 4), y - 24, edge)
    }
}
export function hanok(a: Artwork, base: number) {
    const { p, back: g, rng: r } = a
    const { wood, dark, light, shade, plaster } = finish(p)
    const x = 251,
        left = x - 142,
        top = base - 68
    const greens = leaves(a)
    for (let i = 0; i < 16; i++) tuft(g, r, r.int(0, W - 1), base - r.int(27, 66), r.int(12, 28), greens)
    g.rect(0, base - 34, W, 39, mix(plaster, p.shade, 0.28))
    g.rect(0, base - 37, W, 6, p.dark)
    g.span(0, base - 32, W, p.ink)
    g.rect(0, base - 8, W, 12, p.shade)
    ashlar(g, 0, base - 30, W, 32, mix(plaster, p.stone, 0.42), p.shade, p.glass, 6)
    lip(a, g, 0, base - 31, W, 9)
    cast(a, g, 0, base - 31, W, 32, 0.13, true)
    g.rect(left - 9, base - 12, 302, 17, p.ink)
    for (let j = 0; j < 2; j++)
        for (let i = 0; i < 16; i++) {
            const u = left - 9 + 19 * i - j * 4,
                v = base - 7 + 6 * j
            g.rect(u, v, 18, 5, mix(p.stone, p.glass, r.unit() * 0.46))
            g.span(u, v, 18, p.glass)
            g.span(u + 1, v + 4, 16, p.shade)
        }
    g.rect(left, top, 284, 55, dark)
    for (let i = 0; i < 6; i++) {
        const u = left + i * 47
        if (i === 2 || i === 3) continue
        g.fade(u, top + 8, 47, 44, mix(plaster, shade, 0.65), plaster, 6)
        if (!i || i === 5) {
            g.rect(u + 6, top + 15, 36, 28, wood)
            for (let j = 0; j < 2; j++) slidingDoor(a, u + 8 + 16 * j, top + 16, 16, 25, i === 5)
            g.rect(u + 1, top + 43, 45, 3, wood)
        } else {
            for (let j = 0; j < 3; j++) slidingDoor(a, u + 3 + 14 * j, top + 12, 14, 39, i === 1, true)
        }
        g.rect(u, top + 9, 47, 4, dark)
        g.span(u, top + 13, 47, wood)
    }
    centralRoom(a, left + 94, top + 2, 94)
    g.fade(left - 4, base - 16, 291, 6, dark, light, 6)
    for (let j = -13; j <= 13; j++) g.line(x + 11 * j, base - 16, x + 11.25 * j, base - 10, dark)
    g.rect(left - 6, base - 11, 296, 3, dark)
    g.span(left - 6, base - 12, 296, light)
    timber(a, g, left, top + 5, 284, 6, wood)
    for (let i = 0; i <= 6; i++) {
        const u = left + 47 * i
        if (i !== 3) {
            g.rect(u - 3, top, 7, 61, shade)
            timber(a, g, u - 2, top + 6, 5, 54, wood)
            g.rect(u + 1, top + 9, 1, 51, light)
            g.rect(u - 6, base - 9, 12, 7, p.shade)
            g.span(u - 5, base - 9, 10, p.glass)
            g.rect(u - 6, top + 4, 13, 8, dark)
            g.rect(u - 4, top + 8, 9, 4, wood)
            g.span(u - 5, top + 12, 11, light)
        }
    }
    lip(a, g, left, top + 10, 284, 21, 0.61)
    cast(a, g, left, top + 3, 284, 59, 0.18, true)
    tiles(a, x, top, 171)
    for (const u of [192, 309]) {
        g.rect(u - 1, top + 6, 2, 20, shade)
        g.oval(u, top + 23, 5, 7, dark)
        g.oval(u, top + 23, 4, 6, p.night ? p.gold : mix(0xda774e, plaster, 0.38))
        g.rect(u - 2, top + 18, 4, 10, p.night ? p.sun : plaster)
        g.rect(u - 2, top + 30, 5, 2, shade)
        g.rect(u, top + 32, 1, 4, wood)
        if (p.night) {
            g.glow(u, top + 24, 36, p.hot, 0.52)
            g.glow(u, top + 24, 14, p.gold, 0.55)
            g.animate('light', u, top + 24, 5, p.gold)
            g.glow(u, base - 14, 28, p.hot, 0.29, 0.25)
        }
    }
    g.flecks(r, left, base - 14, 291, 4, 92, p.gold, 0.21, 8)
}
