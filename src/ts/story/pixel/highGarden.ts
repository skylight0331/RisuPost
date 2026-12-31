import { Artwork, mix, PI, sin, cos, abs, round, type Point } from './paints'
import { ashlar, lip } from './surface'
import { arch, turret, lancet } from './masonry'
import { leaves, broadleaf, tuft } from './grove'

function suspended(a: Artwork, from: number, x: number, to: number, y: number) {
    const { back: g, p } = a
    const length = to - from
    const midpoint = (s: number) => x + (y - x) * s + 15 * sin(PI * s)
    const at = (s: number): Point => [from + length * s, midpoint(s)]
    for (let k = 0; k < 2; k++) {
        const path: Point[] = []
        for (let j = 0; j < 32; j++) path.push([from + (length * j) / 31, midpoint(j / 31) - 6 * k])
        g.path(path, p.dark, k ? 0.86 : 2.4)
        if (!k) g.path(path, p.stone, 0.74)
    }
    for (let j = 0; j <= 22; j++) {
        const [u, v] = at(j / 22)
        g.line(u, v, u, v - (j % 2 === 0 ? 8 : 1), p.dark, 0.87)
        if (j % 4 === 0) g.oval(u, v - 7, 1, 1, p.gold)
    }
}

function spray(a: Artwork, x: number, y: number, n: number, length: number) {
    const { p, back: g, rng: r } = a
    const water = mix(0x51b8b4, p.sun, 0.19)
    for (let j = 9; j >= 0; j--) {
        const u = x + j * 0.23 + 0.87 * sin(j * 0.7)
        g.rect(u, y - j * 0.54, n * (1 - j * 0.054), 0.96, j % 3 === 0 ? mix(water, p.sun, 0.38) : water)
        g.rect(u - 0.52, y - j * 0.54, 0.66, 0.83, p.lit)
    }
    for (let j = 0; j < n; j++) {
        const h = round(length * (0.82 + r.unit() * 0.17))
        const c = mix(water, j % 2 ? 0xc1ffef : p.stone, r.unit() * 0.51)
        for (let v = 0; v < h; v++) {
            const t = v / h
            g.shade(x + j, y + v, c, 1 - t ** 2)
            if (v > h * 0.48 && r.unit() < 0.056) g.dot(x + j + r.int(-2, 2), y + v, 0xd6fcf2)
        }
        g.oval(x + j, y + 0.68 * cos(j * 3.21), 0.71, 0.48, p.sun)
    }
    g.animate('fall', x, y, n, p.sun, length - 5)
}

function canopy(a: Artwork, x: number, y: number) {
    const { back: g, p } = a
    const wall = mix(p.stone, 0xc98c6c, 0.28),
        gold = mix(p.sun, p.gold, 0.33)
    for (const [u, h] of [
        [x - 42, 42],
        [x + 40, 56],
        [x + 18, 79],
        [x - 14, 65]
    ])
        turret(a, g, u, y - 8, 10, h, 'spire')
    ashlar(g, x - 42, y - 44, 84, 39, wall, p.dark, p.lit, 5)
    turret(a, g, x - 5, y - 8, 13, 76, 'spire-flag')
    for (let i = 0; i < 2; i++) {
        const top = y - 40 + 15 * i
        ashlar(g, x - 61, top, 122, 17, wall, p.dark, p.stone, 4)
        for (let j = -5; j <= 5; j++) {
            const u = x + j * 10
            lancet(a, g, u, top + 13, 3, 9, (i + j) % 3 === 0 || (p.night && j % 2 === 0), gold)
        }
        g.rect(x - 64, top - 2, 128, 2, p.dark)
        g.span(x - 64, top - 2, 128, p.lit)
        lip(a, g, x - 61, top, 122, 5, 0.62)
    }
    for (const d of [-1, 1]) {
        turret(a, g, x + 52 * d, y - 4, 8, 38, 'merlon')
        turret(a, g, x + 22 * d, y - 3, 10, 43, 'spire')
        g.rect(x + d * 11 - 2, y - 27, 5, 15, 0x9c364e)
        g.rect(x + d * 11, y - 24, 1, 9, gold)
        g.span(x + d * 11 - 1, y - 21, 3, gold)
    }
    ashlar(g, x - 8, y - 27, 16, 24, wall, p.dark, p.lit, 4)
    arch(g, x, y - 2, 6, 20, 3, p.stone, p.lit, p.ink, p.ink, 3)
    for (let i = -4; i <= 4; i += 2) g.rect(x + i, y - 15, 1, 12, p.shade)
    for (let i = 0; i < 6; i++) {
        g.rect(x - 7 - i, y - 4 + i * 1.4, 14 + i * 2, 2, p.dark)
        g.rect(x - 7 - i, y - 4 + i * 1.4, 14 + i * 2, 0.79, p.lit)
    }
    g.oval(x, y - 27, 4.5, 4.51, p.dark)
    g.ring(x, y - 27, 3.5, gold, 1.12)
    for (let i = 0; i < 4; i++) {
        const t = i * PI * 0.5
        g.line(x, y - 27, x + 2.81 * cos(t), y - 27 + 2.81 * sin(t), p.mint, 0.93)
    }
}
export function cloudKeep(a: Artwork) {
    const { back: g, rng: r, p } = a
    suspended(a, 82, 101, 205, 127)
    suspended(a, 350, 129, 428, 92)
    for (const [x, y, w] of [
        [61, 110, 52],
        [444, 96, 46],
        [278, 137, 114]
    ]) {
        const base = mix(p.ink, 0x345252, 0.4),
            moss = leaves(a, 0x56934e)
        for (let i = -w; i < w; i++) {
            const q = 1 - abs(i / w)
            const len = round(q * w * 0.62 * (1 + sin(i * 0.17) * 0.25)) + r.int(1, 9)
            g.rect(x + i, y, 1, len, base)
            g.rect(x + i, y, 1, len * (0.58 + 0.12 * cos(i * 0.09)), mix(p.shade, p.lit, (sin(i * 0.17) + 1) * 0.18))
        }
        for (let i = 0; i < w * 0.35; i++) {
            const u = r.int(x - w + 7, x + w - 7),
                b = w - abs(x - u)
            const t = r.int(2, round(b * 0.51))
            const c = mix(p.ink, p.stone, r.unit() * 0.73)
            g.poly(
                [
                    [u - 7, y],
                    [u, y + t * 0.93],
                    [u + 3, y + t],
                    [u + 6, y]
                ],
                c
            )
            g.poly(
                [
                    [u - 3, y],
                    [u + 3, y + t],
                    [u, y + t * 0.94],
                    [u - 7, y]
                ],
                mix(c, p.lit, 0.19)
            )
        }
        for (let j = 0; j < w; j++) {
            const u = r.int(x - w + 1, x + w - 1),
                k = r.int(4, round(4 + (w - abs(u - x)) * 0.44))
            g.rect(u, y + 2, r.int(1, 2), k, moss[1])
            for (let d = 0; d < k; d += 3) g.oval(u + r.int(-2, 2), y + 2 + d, 1.35, 1.84, moss[r.int(1, 3)])
        }
        g.oval(x, y - 4, w, 9, mix(p.dark, 0x679b5d, 0.74))
        g.flecks(r, x - w, y - 10, w * 2, 10, round(w * 2), p.sun, 0.39, 4)
        if (w > 60) canopy(a, x, y)
        else {
            turret(a, g, x + 7, y - 6, 7, 23, 'spire')
            turret(a, g, x - 3, y - 4, 5, 16, 'merlon')
        }
        for (const d of [-1, 1]) broadleaf(a, g, x + w * d * 0.68, y - 3, w * 0.31 + 7, leaves(a))
        for (let i = -w; i < w; i += 4) {
            const t = y + 6 - abs(i) * 0.06
            if (w > 60 && abs(i) < 13) continue
            tuft(g, r, x + i, t, r.int(3, 7), moss)
            if (i % 3 === 0) g.oval(x + i, t - 2, 1.2, 1.24, p.gold)
        }
        if (w > 60) {
            spray(a, x - 42, y + 2, 11, 89)
            spray(a, x + 42, y + 3, 6, 57)
            g.animate('bird', 123, 45, 7, p.shade)
        } else spray(a, x + w * 0.29, y + 1, 4, 33)
    }
}
