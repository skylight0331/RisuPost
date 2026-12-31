import { Artwork, W, H, PI, sin, mix } from './paints'
import { View } from './perspective'
import { type } from './architecture'
import { interior, roomShell, windowBay } from './room'
import { water } from './horizon'
import { metal, lip } from './surface'
import { arc } from './lathe'

const aqua = 0x39bae2,
    cobalt = 0x1e519d,
    navy = 0x102c5c,
    red = 0xe64f49
const cream = 0xffefcd
// Keep air, reflection and foreground separate. The swimmers' lane floats
// must obscure glints without masking the city above the window ledge.
export function indoorWater(a: Artwork, v: number, c: number) {
    const { front: g, back: b } = a
    if (g.fine) b.fine?.over(g.fine, g.fine.dy + v * g.fine.scale)
    for (let i = 0; i < W * v; i++) if (g.pixels[i]) b.pixels[i] = g.pixels[i]
    water(a, v, c)
    g.rect(0, v, W, H - v, 0)
}
function block(a: Artwork, x: number, y: number, lane: number) {
    const { p, front: g } = a,
        m = interior(a)
    const side = a.view.u(x, 0.94)
    g.oval(x, y, 19, 2.9, p.shade)
    g.rect(side - 12, y - 23, 25, 17, p.stone)
    g.rect(x - 12, y - 20, 24, 20, m.paper)
    g.rect(x - 9, y - 16, 18, 13.2, cobalt)
    type(g, String(lane), x - 3.36, y - 14.6, 0xfff4e2, 1.38)
    g.rect(x - 13, y - 1, 26, 2, p.shade)
    g.poly(
        [
            [side - 15, y - 24],
            [side + 15, y - 24],
            [x + 16, y - 20],
            [x - 16, y - 20]
        ],
        aqua
    )
    g.rect(x - 16, y - 20, 32, 3.63, cobalt)
    g.rect(side - 9, y - 27, 18, 3.92, navy)
    g.span(side - 9, y - 27, 18, cream)
    for (const d of [-1, 1]) {
        const u = x + d * 12.63
        g.rect(u - 1, y - 15, 2, 10, p.dark)
        g.rect(u - 0.7, y - 15, 0.84, 10, p.glass)
        g.rect(u - 1.4, y - 6, 3, 4, navy)
    }
}
function pennants(a: Artwork, y: number, offset: number) {
    const { front: g, p } = a
    for (let i = 0; i < 33; i++) {
        const x = i * 16 + offset,
            v = y + 8 * sin((PI * x) / 512),
            q = y + 8 * sin((PI * (x + 16)) / 512)
        const c = [red, p.glass, cobalt, cream][i % 4]
        g.line(x, v, x + 16, q, p.dark, 0.8)
        g.poly(
            [
                [x + 1, v],
                [x + 15, q],
                [x + 8, v + 15]
            ],
            c
        )
        g.poly(
            [
                [x + 1, v],
                [x + 5, v + 1],
                [x + 8, v + 15]
            ],
            mix(c, p.ink, 0.28)
        )
        g.line(x + 1, v + 0.41, x + 15, q + 0.41, p.glass, 0.52)
    }
}
export function natatorium(a: Artwork) {
    const { front: g, p, rng: r } = a,
        m = interior(a)
    const v = new View(256, 113, 142, 273)
    roomShell(a, { view: v, floor: 'tile', side: 19, roof: 34, wall: mix(p.stone, p.glass, 0.62) })
    windowBay(a, 24, 40, 462, 66, 11, false, false, false)
    for (let j = 0; j < 8; j++) {
        const x = 32 + j * 64
        metal(a, g, x - 6, 25, 12, 117, p.stone)
        g.rect(x - 4, 26, 1, 114, m.paper)
        g.rect(x - 6, 117, 12, 24, cobalt)
        const u = v.u(x, 1.6)
        g.line(x, 28, u, v.v(28, 1.6), p.shade, 6)
        g.line(x, 29, u, v.v(29, 1.6), p.stone, 3)
        for (let k = 1; k < 4; k++) {
            const s = v.scale(k * 24)
            g.line(v.u(x, s), v.v(28, s), v.u(x, s), v.v(34, s), p.shade, 1.5 * s)
        }
    }
    for (const z of [0, 49]) {
        const s = v.scale(z),
            y = v.v(28, s)
        for (let j = 0; j < 40; j++)
            g.line(j * 13, y + (j % 2) * 6 * s, (j + 1) * 13, y + ((j + 1) % 2) * 6 * s, p.stone, 1.2 * s)
        for (let j = 0; j < 2; j++) g.rect(0, y + j * s * 6, W, 2.36 * s, p.shade)
        for (let u = 22; u < W; u += 78) {
            g.rect(u, y + 8 * s, 42, 3, p.stone)
            g.rect(u + 1, y + 9 * s, 40, 2.3, p.sun)
            g.glow(u + 21, y + 11 * s, 39, p.sun, 0.53, 0.25)
        }
    }
    g.rect(0, 142, W, 8, m.paper)
    g.rect(0, 148, W, 3, navy)
    for (let u = 0; u < W; u += 5) g.rect(u, 143, 3.87, 4, mix(p.glass, p.stone, r.unit()))
    for (let j = 0; j < 7; j++) block(a, 64 + 64 * j, 147, j + 1)
    pennants(a, 56, -8)
    const entry = 151,
        limit = 235
    indoorWater(a, entry, mix(0x098fc3, p.mint, 0.34))
    for (let j = 0; j < 7; j++) {
        const x = 64 + j * 64
        // Apparent depth of a lane stripe under the surface is less than
        // that of the floating rope. Segment it across the short waves.
        for (let t = 154; t < limit; t++) {
            const s = (t - v.y) / (entry + 8 - v.y),
                u = v.u(x, s) + 1.61 * sin(t * 1.43)
            const d = (t < 158 ? 11 : 1.89) * s
            const c = mix(cobalt, navy, 0.1 + r.unit() * 0.39)
            a.back.span(u - d, t, 2 * d, c)
        }
    }
    a.surface = a.back.pixels.slice(entry * W)
    for (let j = 0; j < 8; j++) {
        const x = 32 + 64 * j,
            c = [0x57c98c, cobalt, 0xeab840, 0xebbc38][j < 4 ? j : 7 - j]
        g.line(x, entry, v.u(x, 3.27), v.v(entry, 3.27), navy, 1.4)
        for (let i = 0; i < 47; i++) {
            const s = v.scale(i * 4.1)
            const u = v.u(x, s),
                y = v.v(entry, s)
            if (y > limit + 2) break
            const tint = i < 10 || i >= 42 ? red : i % 6 === 0 ? 0xe3ffff : c
            g.oval(u + 0.7 * s, y + 1.7 * s, 1.82 * s, 1.21 * s, mix(cobalt, navy, 0.31))
            g.oval(u, y, 1.7 * s, 1.51 * s, mix(tint, navy, 0.49))
            g.oval(u - 0.19 * s, y - 0.46 * s, 1.56 * s, 1.22 * s, tint)
            g.oval(u - 0.65 * s, y - 0.96 * s, 0.56 * s, 0.43 * s, mix(tint, cream, 0.77))
        }
    }
    g.rect(0, limit, W, 21, m.paper)
    g.rect(0, limit, W, 4, p.stone)
    for (let i = 0; i < 172; i++) g.rect(i * 3, limit + 5, 1.47, 6, p.shade)
    for (let i = 0; i < 28; i++) g.rect(i * 19, limit + 13, 18.54, 10, mix(aqua, cobalt, r.unit()))
    for (const x of [59, 116, 403, 460]) {
        const d = x < 256 ? 1 : -1,
            u = x + 14 * d
        g.oval(x, 249, 7, 2.89, p.dark)
        for (const [col, w] of [
            [p.dark, 6],
            [p.stone, 4],
            [p.glass, 1.91]
        ]) {
            g.line(x, 248, x, 200, col, w)
            arc(g, u, 200, 14, 13, col, PI, PI * 2, w)
            g.line(x + 28 * d, 200, x + 28 * d, 229, col, w)
        }
    }
    lip(a, g, 0, 0, W, 6, 0.25)
}
