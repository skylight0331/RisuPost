import { Artwork, Layer, mix, PI, sin, cos, abs, type Point } from './paints'
import { pine, leaves, tuft } from './grove'
import { arc } from './lathe'

// The water at the end of the cave reflects this whole layer, including
// the rock rim. Cut the opening asymmetrically and add a second ridge.
export function springMouth(a: Artwork, x: number, y: number) {
    const { back: g, p, rng: r } = a
    for (let j = -59; j <= 59; j++) {
        const u = x + j,
            lo = (j / 59) ** 2
        const v = 65 + lo * 76 + 6 * cos(j * 0.178) + 2 * cos(j * 0.53)
        if (v > y) continue
        g.fade(u, v, 1, y - v, 0x62bad0, 0xffe9be)
        const t = y - 18 - 49 * lo - 7 * sin(j * 0.12)
        const cut = Math.max(t, v)
        g.rect(u, cut, 1, y - cut, 0x518796)
        g.rect(u, cut, 1, 1, p.glass)
    }
    for (let i = 0; i < 29; i++) {
        const j = r.int(-48, 47)
        pine(a, g, x + j, y, r.int(13, 23) + abs(j) * 0.42, 0x226255)
    }
    const sun = 0xfff8c9
    g.oval(x + 6, 91, 7.33, 7.22, sun)
    g.glow(x + 6, 90, 68, sun, 0.78)
    for (let j = 0; j < 4; j++) {
        const u = x + 10 + j * 5
        for (let k = 0; k < 49; k++) {
            g.shade(u - 0.47 * k, 98 + k, sun, 0.22)
            g.shade(u - 0.47 * k - 0.92, 98 + k, sun, 0.14)
        }
    }
    for (const d of [-1, 1]) {
        for (let i = 0; i < 5; i++) {
            const u = x + (49 + i * 6) * d
            const h = r.int(20, 47) + i * 3
            g.poly(
                [
                    [u - 13, y],
                    [u - 9, y - h * 0.68],
                    [u + 5, y - h],
                    [u + 16, y]
                ],
                0x19435a
            )
            g.poly(
                [
                    [u - 9, y - h * 0.68],
                    [u + 5, y - h],
                    [u - 3, y - h * 0.44],
                    [u - 11, y - 5]
                ],
                0x406f79
            )
            tuft(g, r, u, y - h * 0.8, r.int(5, 11), leaves(a, 0x528649))
        }
        const xx = x + d * 38
        g.rect(xx - 6, y - 39, 12, 40, 0x7dcbce)
        for (let j = 0; j < 7; j++) {
            const u = xx + r.int(-7, 7)
            g.line(u, y - 36, u - 0.51, y, mix(p.glass, 0x409aa1, r.unit()), r.unit() + 0.68)
            g.oval(u, y - 2, r.int(1, 5), r.int(1, 3), p.glass)
        }
        g.animate('fall', xx - 6, y - 38, 13, p.glass, 38)
        tuft(g, r, xx, y - 42, 9, leaves(a, 0x427270))
    }
    for (let j = -45; j < 50; j += 4) {
        const u = x + j,
            v = 64 + (j / 58) ** 2 * 46 + r.int(-3, 6)
        tuft(g, r, u, v, r.int(3, 7), leaves(a, 0x296455))
        if (j % 3 !== 0) continue
        const length = r.int(12, 36)
        for (let k = 0; k < length; k++) {
            const x1 = u + 1.4 * sin(k * 0.3)
            g.rect(x1, v + k, 0.83, 1.49, 0x133442)
            if (k % 4 === 0) g.oval(x1 + (k % 8 ? 1 : -1), v + k, 1.3, 1.49, 0x215061)
        }
    }
    g.glow(x, 119, 46, p.sun, 0.38, 0.6)
}

export function cavePool(a: Artwork, g: Layer, x: number) {
    const { p, rng: r } = a
    for (let j = 0; j < 6; j++) {
        const v = 155 + 14 * j
        const u = x + 33 * cos(j * 0.88)
        for (let k = 0; k < 4; k++)
            arc(
                g,
                u,
                v,
                14 + k * 7,
                3 + k * 1.39,
                mix(p.glass, 0x235669, 0.56 + r.unit() * 0.31),
                0.12,
                1.41 + k * 0.54,
                0.48
            )
    }
    for (const d of [-1, 1]) {
        const u = x + d * 61
        g.oval(u, 228, 24, 8.82, 0x101428)
        g.oval(u - 4, 225, 17, 5.33, 0x244760)
        for (const [dx, h] of [
            [-4, 24],
            [6, 13],
            [-9, 10]
        ]) {
            const j = u + dx,
                v = 224 - h
            g.line(j, v, j + 1, 224, p.glass, 2)
            g.oval(j, v, h * 0.36, h * 0.16, 0x52e3cb)
            for (let i = -3; i <= 3; i++) g.line(j, v, j + h * 0.11 * i, v + 2, 0xd8ffea, 0.63)
            g.glow(j, v, h * 0.9, 0x35e5c6, 0.52)
            g.animate('light', j, v, h * 0.42, 0x70ffda)
        }
    }
    g.animate('motes', x, 107, 82, p.glass, 90)
}
export function basalt(a: Artwork, x: number, y: number) {
    const { back: g, front: f, rng: r } = a
    const dim = 0x361425,
        glow = 0xff8423,
        hot = 0xffdf68
    for (let j = 2; j >= 0; j--) {
        const v = y - 21 - 18 * j
        for (let i = -10; i <= 10; i++) {
            const u = x + i * 14
            const top = v + r.int(-9, 9) + sin(i * 0.83 + j) * 6.64
            const c = mix(dim, glow, (3 - j) * 0.057 + r.unit() * 0.11)
            g.poly(
                [
                    [u - 11, y],
                    [u - 8, top],
                    [u, top - 4],
                    [u + 9, top + 1],
                    [u + 12, y]
                ],
                c
            )
            g.poly(
                [
                    [u - 8, top],
                    [u, top - 4],
                    [u + 9, top + 1],
                    [u, top + 5]
                ],
                mix(c, glow, 0.24)
            )
            g.line(u, top + 5, u + 3, y, mix(dim, c, 0.5), 1.74)
            if ((i + j) % 4 === 1) {
                const h = y - top
                g.fade(u - 1, top + 1, 4, h, 0xb01c23, glow)
                g.rect(u, top + 1, 1.3, h, 0xffc33c)
                g.glow(u, y - 6, 13, glow, 0.54, 1.41)
                g.animate('fall', u - 2, top + 1, 4, hot, Math.min(h, 17))
            }
        }
    }
    for (let j = 0; j < 6; j++) {
        const u = x + 32 * j - 78,
            v = y + 2
        g.glow(u, v, 39, glow, 0.63, 0.29)
        g.animate('fire', u, v, r.int(9, 17), hot)
    }
    for (let row = 0; row < 7; row++) {
        const size = 6 + row * 2,
            v = y + 6 + row * 6 + row * row * 0.81
        for (let j = -11; j <= 11; j++) {
            const u = x + j * size * 1.46 + (row % 2) * size * 0.76 + r.int(-4, 4)
            const w = size * (0.37 + r.unit() * 0.89),
                h = w * 0.46
            const nodes: Point[] = []
            for (let k = 0; k < 7; k++) {
                const q = (2 * PI * k) / 7
                nodes.push([u + cos(q) * w * (0.8 + 0.21 * r.unit()), v + sin(q) * h * (0.76 + r.unit() * 0.52)])
            }
            g.poly(nodes, mix(dim, glow, 0.03 + r.unit() * 0.27))
            g.path(nodes.slice(1, 4), j % 3 === 0 ? hot : glow, 0.71)
            g.line(u - w * 0.52, v - h * 0.4, u + w * 0.36, v - h * 0.91, 0xd83211, 0.64)
            g.flecks(r, u - w * 0.51, v - h * 0.64, w, h, 7, 0x180c17, 0.52, 1.89)
        }
    }
    f.animate('motes', x, 91, 90, glow, 85)
}
