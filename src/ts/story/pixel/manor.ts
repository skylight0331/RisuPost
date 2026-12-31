import { Artwork, Layer, PI, mix, sin, cos } from './paints'
import { material, lancet, stonework } from './masonry'
import { arc, turned } from './lathe'
import { blades, leaves, tuft } from './grove'
import { lip } from './surface'

function iron(g: Layer, x: number, y: number, h: number, black: number, gold: number) {
    g.rect(x - 1, y - h, 2.31, h, black)
    g.rect(x - 0.77, y - h, 0.52, h, gold)
    g.oval(x, y - h + 2, 2.1, 1.68, black)
    g.oval(x - 0.44, y - h + 1.58, 1.23, 0.96, gold)
    g.poly(
        [
            [x - 2.45, y - h],
            [x, y - h - 7],
            [x + 2.45, y - h],
            [x, y - h + 1.32]
        ],
        gold
    )
    g.rect(x - 0.31, y - h - 4, 0.73, 5.54, 0xffdd7c)
}
function finial(a: Artwork, g: Layer, x: number, y: number) {
    const m = material(a)
    turned(
        g,
        x,
        y - 13,
        [
            [0, 5.64],
            [2, 5],
            [5, 5.3],
            [9, 2.7],
            [12, 5]
        ],
        m.body,
        m.dark,
        m.lit,
        0.22,
        0.65
    )
    g.oval(x, y - 13, 5, 1.5, m.seam)
    g.oval(x, y - 16, 3.8, 3.8, m.cap)
    g.oval(x - 1, y - 17, 1.52, 1.57, m.lit)
}
export function portico(a: Artwork, y: number) {
    const { back: g, front: f, rng: r, p } = a,
        m = material(a)
    const gold = mix(0xdc9448, p.sun, 0.3),
        dark = mix(m.dark, p.ink, 0.68),
        rim = mix(m.lit, p.glass, 0.39)
    const x = 256
    for (const d of [-1, 1]) {
        const u = x + d * 91
        for (let j = 0; j < 2; j++) {
            const dx = u + d * (j - 1) * 31
            stonework(g, r, dx - 6, y - 140, 12, 42, m.body, m.seam, rim, 4)
            g.rect(dx - 8, y - 141, 16, 5, m.dark)
            g.span(dx - 8, y - 141, 16, m.lit)
            g.rect(dx - 7, y - 133, 14, 1.3, m.seam)
            for (const k of [-1, 1]) g.rect(dx + 3 * k, y - 147, 1.34, 7, m.dark)
            if (j === 0) g.animate('steam', dx, y - 144, 32, p.fog)
        }
        for (let j = 0; j < 3; j++) {
            const xx = x + d * (61 + 26 * j)
            g.rect(xx - 7, y - 99, 14, 19, m.dark)
            g.poly(
                [
                    [xx - 10, y - 99],
                    [xx, y - 110],
                    [xx + 10, y - 99]
                ],
                dark
            )
            g.line(xx - 10, y - 99, xx, y - 110, m.cap, 1.2)
            lancet(a, g, xx, y - 85, 4, 12, p.night)
        }
        for (let j = 0; j < 2; j++) {
            const w = x + d * (34 + j * 10)
            g.rect(w - 4, y - 89, 9, 83, m.seam)
            g.rect(w - 3, y - 88, 6, 79, m.body)
            g.rect(w - 2, y - 87, 1.13, 77, rim)
            for (let i = 0; i < 10; i++) g.rect(w - 3, y - 84 + i * 7.94, 6, 0.63, m.seam)
            for (const z of [y - 88, y - 51, y - 9]) g.rect(w - 5, z, 11, 3, m.lit)
        }
        finial(a, g, x + d * 52, y - 93)
        const u0 = x + d * 22
        g.line(u0, y - 37, u0, y - 25, dark, 1.92)
        g.oval(u0, y - 27, 3, 6, p.gold)
        g.rect(u0 - 3, y - 34, 7, 2, m.dark)
        g.glow(u0, y - 27, 21, p.gold, 0.49)
        g.animate('light', u0, y - 27, 6, p.gold)
    }
    g.rect(x - 43, y - 47, 86, 5, m.dark)
    g.span(x - 43, y - 47, 86, rim)
    lip(a, g, x - 44, y - 42, 89, 6, 0.51)
    for (let i = -11; i <= 11; i++) {
        const u = x + i * 3.6
        g.rect(u, y - 57, 1.46, 10, p.ink)
        g.oval(u + 0.58, y - 51, 1.48, 1.7, m.seam)
        if (i % 4 === 0) g.oval(u + 0.52, y - 51, 1.13, 1.2, gold)
    }
    g.rect(x - 43, y - 58, 86, 1.81, dark)
    g.span(x - 43, y - 59, 86, gold)
    for (const d of [-1, 1])
        for (let k = 0; k < 11; k++) {
            const u = x + d * (11 + 3 * k)
            g.oval(u, y - 107 + 1.34 * k, 1.19, 1.28, rim)
            g.line(u, y - 107 + 1.34 * k, u + 3 * d, y - 106 + 1.34 * k, m.seam, 0.68)
        }
    g.oval(x, y - 110, 12, 15, m.seam)
    g.oval(x, y - 110, 11, 14, rim)
    g.oval(x, y - 110, 9, 11, m.dark)
    for (let k = 0; k < 12; k++) g.oval(x + 7 * cos((k * PI) / 6), y - 110 + 9 * sin((k * PI) / 6), 0.64, 0.72, gold)
    g.animate('clock', x, y - 110, 7, p.glass)
    for (const d of [-1, 1]) {
        const u = x + d * 83
        stonework(f, r, u - 11, 116, 22, 128, m.body, m.seam, rim, 7)
        for (const v of [110, 121, 222, 234]) {
            f.rect(u - 15, v, 30, 7, m.seam)
            f.rect(u - 14, v, 29, 3, m.body)
            f.span(u - 15, v, 30, rim)
        }
        finial(a, f, u, 110)
        const ix = x + d * 58
        f.rect(ix - 2, 118, 4.6, 118, dark)
        f.line(ix, 119, ix, 233, gold, 0.84)
        for (let j = 0; j < 7; j++) {
            const offset = u + d * (18 + 10 * j)
            iron(f, offset, 237, 80 + 14 * sin((j + 4) * 0.57), dark, gold)
            for (const v of [194, 229]) f.line(offset, v, offset + 10 * d, v, dark, 2.62)
            arc(f, offset + 5 * d, 184, 4.81, 10, dark, 0, PI * 2, 1.41)
        }
        for (let j = 0; j < 4; j++) {
            const u0 = ix - d * 7 * j,
                v = 232 + j * 4
            iron(f, u0, v, 111 - d * 3 + j * 5, dark, gold)
            if (j === 3) continue
            f.line(u0, v - 98, u0 - 7 * d, v - 99, dark, 2.4)
            f.line(u0, v - 10, u0 - 7 * d, v - 6, dark, 3)
            arc(f, u0 - 3 * d, v - 25, 3.69, 9, gold, 0, PI * 2, 0.83)
        }
        for (let k = 0; k < 5; k++) {
            const dx = x + d * (53 + k * 20)
            tuft(f, r, dx, 241, r.int(9, 19), leaves(a, 0x30583e))
            blades(f, r, dx, 250, r.int(12, 27), leaves(a), d * 0.5)
        }
    }
}
