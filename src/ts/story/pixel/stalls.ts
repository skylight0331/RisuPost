import { textureLayer } from './definition'
import { Artwork, Layer, mix, round, Random, hash, sin } from './paints'
import { project, type } from './architecture'
import { tuft, leaves } from './grove'

function stall(a: Artwork, i: number, foods: boolean) {
    const g = textureLayer(a.front, 112, 110),
        { p } = a
    const r = new Random(hash(a.key + ':stall:' + i))
    const cloth = [0xa94739, 0x278677, 0xbb7549, 0x49569b, 0x9c394b, 0x47735c][i % 6]
    const canvas = mix(cloth, p.shade, 0.18)
    const hem = mix(0xffe6b9, p.lit, 0.31)
    const ink = p.ink,
        post = mix(p.dark, 0x924139, 0.48),
        shade = mix(cloth, ink, 0.61)
    const hot = mix(p.gold, 0xffd798, 0.57)
    const dry = mix(p.stone, 0x825641, 0.36)
    const pot = mix(p.hot, 0x952f28, 0.46)
    g.rect(6, 18, 100, 79, ink)
    g.fade(10, 23, 92, 50, mix(hot, shade, 0.41), post, 14)
    // The rear shelf is visible behind the dominant pool of lamplight.
    for (let x = 16; x < 92; x += 6) {
        const y = r.int(39, 47),
            col = r.one([post, p.shade, ink, dry, shade])
        g.rect(x, y, 4, 54 - y, col)
        g.rect(x + 1, y - 2, 2, 4, col)
        g.dot(x + 1, y + 2, hem)
    }
    g.rect(9, 53, 93, 3, post)
    g.span(9, 53, 93, hot)
    for (const x of [6, 16, 95, 103]) {
        g.rect(x, 18, 4, 91, ink)
        g.rect(x + 1, 18, 2, 88, post)
        g.rect(x, 18, 1, 88, dry)
    }
    g.rect(10, 70, 92, 36, post)
    for (let k = 0; k < 11; k++) {
        const x = 10 + 8 * k
        g.rect(x, 74, 7, 31, mix(dry, ink, r.unit() * 0.41))
        g.rect(x, 76, 1, 28, post)
        g.span(x + 1, 77, 4, r.unit() > 0.5 ? post : dry)
        g.dot(x + 4, 78, ink)
    }
    g.rect(5, 92, 103, 5, ink)
    g.span(5, 92, 103, dry)
    g.rect(5, 70, 103, 5, ink)
    g.span(5, 69, 103, hot)
    if (foods) {
        const label = ['UDON', 'SOBA', 'TEA', 'GYOZA', 'RAMEN', 'YAKI'][i % 6]
        for (let j = 0; j < 4; j++) {
            const x = 12 + 21 * j
            g.rect(x, 60, 18, 9, shade)
            g.oval(x + 9, 59, 9, 3, mix(dry, hem, 0.44))
            if (j % 2 === 0) {
                g.rect(x + 6, 54, 6, 3, ink)
                g.oval(x + 9, 56, 9, 2, ink)
                g.span(x + 4, 55, 5, p.glass)
                g.span(x + 1, 62, 16, hem)
            } else {
                for (let k = 0; k < 6; k++) {
                    const u = x + 2 + 3 * k
                    g.line(u, 59, u + 2, 46, hem)
                    g.rect(u, 51, r.int(2, 3), 7, k % 2 ? pot : p.gold)
                }
            }
        }
        g.rect(24, 78, 64, 13, mix(hem, shade, 0.15))
        type(g, label, 56 - label.length * 3, 81, post)
        for (const x of [12, 95]) {
            g.rect(x - 2, 29, 4, 8, ink)
            g.oval(x, 44, 7, 10, 0xe45c3c)
            g.rect(x - 2, 34, 5, 19, hot)
            for (const k of [36, 43, 50]) g.span(x - 5, k, 11, pot)
            g.glow(x, 44, 23, hot, 0.49)
        }
    } else {
        for (let j = 0; j < 3; j++) {
            const x = 10 + 30 * j
            const hue = [0xd3433d, 0x77a342, 0xf68b27, 0xe9b854, 0x7d489a][(i + j) % 5]
            g.rect(x, 57, 29, 13, ink)
            for (let b = 0; b < 18; b++) {
                const u = x + 3 + (b % 6) * 4,
                    v = 52 + round(b / 6) * 3 + r.int(-2, 2)
                g.oval(u, v, 3, 3, post)
                g.oval(u, v - 1, 3, 2, mix(hue, p.shade, r.unit() * 0.31))
                g.span(u - 1, v - 3, 2, p.sun)
                g.dot(u + 1, v - 4, 0x508244)
            }
            g.rect(x + 2, 62, 26, 7, dry)
            g.span(x + 2, 63, 26, post)
            g.rect(x + 9, 63, 10, 5, hem)
            g.span(x + 10, 65, 7, shade)
            if (j === 1) {
                g.rect(x + 20, 47, 1, 9, ink)
                g.rect(x + 14, 42, 15, 8, hem)
                g.span(x + 16, 45, 11, post)
            }
        }
        if (i % 3 === 0) for (let v = 0; v < 4; v++) tuft(g, r, 18 + v * 24, 88, 9, leaves(a))
    }
    // A stretched top, alternating panels and scalloped valance.
    g.poly(
        [
            [1, 23],
            [12, 4],
            [98, 4],
            [112, 23]
        ],
        shade
    )
    for (let k = 0; k < 10; k++) {
        const l = 11 + k * 9
        const stripe = k % 2 === 0 || foods ? canvas : hem
        const c = mix(stripe, hem, k % 2 ? 0.12 : 0.03)
        g.poly(
            [
                [l, 4],
                [l + 9, 4],
                [11 * k + 11, 25],
                [k * 11, 25]
            ],
            c
        )
        g.line(l, 5, k * 11, 24, mix(c, ink, 0.26))
        g.rect(11 * k, 24, 11, 8, mix(stripe, ink, 0.26))
        g.oval(11 * k + 5, 31, 5, 3, mix(stripe, ink, 0.28))
        g.span(11 * k, 24, 11, mix(stripe, p.sun, 0.44))
        g.dot(11 * k + 2, 32, hem)
    }
    g.span(12, 4, 88, hem)
    if (foods && i % 2 === 0) {
        g.rect(23, 5, 67, 16, ink)
        g.rect(24, 6, 65, 14, mix(ink, canvas, 0.48))
        type(g, i === 4 ? 'NOODLES' : 'SNACKS', 36, 9, hem)
    }
    g.glow(55, 44, 57, hot, 0.24, 0.73)
    return g
}
export function stalls(a: Artwork, g: Layer, festival = false) {
    const { p } = a
    const foods = !a.is('market')
    for (let index = 0; index < 6; index++) {
        const k = index >> 1,
            d = index % 2 ? 1 : -1
        const u = (festival ? 256 : a.view.x) + d * (35 + k * k * 12 + k * 19)
        const w = [41, 62, 125][k],
            h = [46, 68, 112][k]
        const y = (festival ? 145 : 148) + [13, 31, 70][k]
        const pos = u + d * w
        const cloth = stall(a, (index + (a.is('lantern-alley') ? 1 : festival ? 3 : 0)) % 6, foods)
        const level = festival ? 128 : a.view.y
        const rear = y - (y - level) * 0.33
        const plane = y - h
        const farEdge = pos + d * 29
        g.oval(u + d * w * 0.69, y - 1, w * 0.65, 3, p.dark)
        g.poly(
            [
                [pos, plane + 5],
                [farEdge, plane + 13],
                [farEdge, y - 7],
                [pos, y]
            ],
            p.ink
        )
        project(g, cloth, 112, 110, pos, u, y, rear, level, p.air, k === 0 ? 0.26 : k === 1 ? 0.09 : 0, h)
        if (foods) {
            g.animate('steam', u + d * w * 0.56, y - h * 0.42, h * 0.22, p.sun)
            g.animate('light', u + d * w * 0.15, y - h * 0.57, 3, p.gold)
        }
        if (k === 2) {
            if (foods) g.glow(u + d * w * 0.49, y + 2, 85, p.hot, 0.25, 0.26)
            for (let m = 0; m < 3; m++) {
                const x = u + d * (17 + m * 25),
                    v = y - 13 + m * 5
                if (foods) {
                    g.rect(x - 7, v - 12, 3, 17, p.shade)
                    g.rect(x + 5, v - 12, 3, 17, p.ink)
                    g.rect(x - 9, v - 12, 19, 4, p.shade)
                    g.span(x - 9, v - 13, 19, 0xd65c38)
                } else {
                    g.rect(x - 11, v - 11, 21, 15, 0x87472e)
                    for (let j = 0; j < 3; j++) g.span(x - 10, v - j * 4, 19, p.ink)
                    g.span(x - 11, v - 11, 21, p.hot)
                    for (let j = 0; j < 6; j++)
                        g.oval(x - 8 + 3 * j, v - 14 + sin(j * 2) * 2, 3, 3, j % 2 ? p.hot : 0xc13443)
                }
            }
        }
    }
}
