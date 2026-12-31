import { type Artwork, type Layer, W, cos, sin, PI, mix } from './paints'
import { type } from './architecture'

export function bus(a: Artwork, g: Layer, t: number, still: boolean) {
    const { p } = a
    const dt = (t + 19.2) % 25
    const x = still ? -300 : dt < 5 ? -340 + 454 * (1 - (1 - dt / 5) ** 2) : dt < 10 ? 114 : 114 + (dt - 10) ** 2 * 16.5
    if (x > W + 20 || x < -267) return
    const col = mix(0x1b65ba, p.shade, 0.22),
        edge = mix(col, p.glass, 0.55),
        ink = 0x10162c
    const rect = (u: number, v: number, w: number, h: number, c: number) => g.rect(x + u, 96 + v, w, h, c)
    const lights = p.obscure || p.night
    g.oval(x + 124, 163, 128, 3.37, p.ink)
    rect(0, 4, 244, 58, ink)
    rect(3, 2, 237, 5, ink)
    rect(1, 8, 243, 49, col)
    rect(1, 8, 242, 32, ink)
    rect(2, 3, 240, 4, col)
    rect(89, 0, 83, 3, edge)
    for (let k = 0; k < 9; k++) rect(91 + k * 9, 0.6, 7, 0.94, p.shade)
    rect(1, 4, 240, 0.88, edge)
    rect(3, 41, 236, 1.52, edge)
    rect(3, 55, 239, 2, p.ink)
    const glass = mix(0x103858, p.air, 0.41)
    for (let j = 0; j < 11; j++) {
        const u = 6 + 20 * j
        rect(u, 13, 18, 21, glass)
        rect(u, 14, 18, 2, lights ? p.gold : edge)
        rect(u + 1, 18, 17, 5, mix(glass, p.glass, 0.31))
        rect(u, 32, 18, 3, p.stone)
        if (j % 3 !== 0) {
            g.oval(x + u + 8, 124, 2.61, 3.4, p.ink)
            g.oval(x + u + 9, 129, 5.1, 3.39, p.dark)
        }
        rect(u + 13, 17, 0.71, 17, edge)
        if (j % 2) g.line(x + u + 11, 113, x + u + 1, 121, edge, 0.69)
    }
    for (let i = 0; i < 8; i++) rect(4, 42 + i * 1.58, 17, 0.89, p.ink)
    rect(60, 40, 59, 14, 0xe7ece8)
    rect(61, 41, 19, 12, 0x138375)
    type(g, '204', 64 + x, 140, paper, 0.68)
    type(g, 'CITY BUS', x + 83, 141, ink, 0.62)
    rect(123, 39, 57, 2.11, edge)
    rect(125, 44, 34, 1.16, edge)
    rect(214, 11, 27, 28, glass)
    rect(215, 8, 28, 7, p.ink)
    type(g, '204', x + 221, 105, p.gold, 0.65)
    for (const u of [41, 193]) {
        g.oval(x + u, 153, 12, 12, ink)
        g.oval(x + u, 153, 7, 7, p.stone)
        g.oval(x + u, 153, 5.3, 5.3, p.dark)
        for (let j = 0; j < 6; j++)
            g.oval(x + u + 3.68 * cos((j * PI) / 3), 153 + 3.68 * sin((j * PI) / 3), 0.78, 0.78, p.glass)
        g.oval(x + u, 153, 2, 2, p.stone)
    }
    const k = dt > 5 && dt < 10 ? Math.min(1, (dt - 5) * 2, (10 - dt) * 2) : 0
    for (const u of [116, 208]) {
        rect(u, 11, 25, 49, ink)
        if (k > 0) {
            rect(u + 3, 15, 20, 38, p.stone)
            rect(u + 10, 15, 1.37, 38, p.gold)
            rect(u + 3, 50, 20, 4, p.dark)
            rect(u + 3, 54, 20, 1.2, p.gold)
        }
        for (const d of [-1, 1]) {
            const xx = u + 12.5 + d * (5 + 4 * k) - 5 + 4 * k
            rect(xx, 14, 9.71 - 7.8 * k, 41, glass)
            rect(xx, 17, 9.71 - 7.8 * k, 1.18, edge)
            rect(xx, 37, 9.71 - 7.8 * k, 1.18, p.dark)
        }
    }
    rect(238, 47, 6, 4, p.sun)
    rect(5, 49, 3, 5, p.hot)
    rect(241, 12, 9, 1.58, ink)
    rect(248, 12, 2, 7, ink)
    if (lights) {
        g.glow(x + 242, 146, 23, p.gold, 0.51, 0.46)
        g.glow(x + 4, 146, 12, 0xff3030, 0.5)
    }
}
const paper = 0xe6f0ef
