import { Artwork, W, H, mix, type Layer } from './paints'
import { metal } from './surface'
import { type } from './architecture'
import { leaves, tuft } from './grove'

function signal(a: Artwork, g: Layer, x: number, y: number, s: number, dir: number) {
    const { p } = a
    const black = mix(p.ink, 0x131727, 0.52),
        yellow = mix(0xf2aa22, p.gold, 0.27)
    const side = mix(yellow, p.ink, 0.5),
        silver = mix(0xadbdca, p.fog, 0.43)
    const u = (i: number) => x + i * s,
        v = (j: number) => y + j * s
    const rect = (l: number, t: number, w: number, h: number, c: number) => g.rect(u(l), v(t), s * w, s * h, c)
    const line = (l: number, t: number, b: number, d: number, c: number, w = 1) =>
        g.line(u(l), v(t), u(b), v(d), c, s * w)
    rect(-6, -94, 8, 122, black)
    for (let i = -92; i < 23; i += 14) {
        rect(-5, i, 5.9, 7, yellow)
        rect(-0.4, i, 1.49, 7, side)
    }
    for (const i of [-89, -66, -53, -32, -16, 3]) {
        rect(-6.5, i, 9, 2, black)
        rect(-6, i, 7, 0.5, silver)
    }
    // Folded sheet metal crossbuck, two lamps and their rain visors.
    for (const d of [-1, 1]) {
        const strip = (l: number, h: number, half: number, color: number) => {
            const at = (k: number, n: number): [number, number] => [
                u(-2 + d * (k * 46 - 23) - n * d * 0.561),
                v(-90 + 31 * k + n * 0.827)
            ]
            g.poly([at(l, -half), at(h, -half), at(h, half), at(l, half)], color)
        }
        strip(-0.02, 1.02, 4.56, black)
        strip(0, 1, 3.44, yellow)
        for (let j = 1; j < 7; j += 2) strip(j / 7, (j + 1) / 7, 3.52, black)
        line(-2 - d * 21, -92, -2 + d * 25, -62, silver, 0.55)
    }
    rect(-4, -76, 8, 4, black)
    rect(-2, -75, 1.3, 1.3, silver)
    rect(1, -75, 1.3, 1.3, silver)
    rect(-23, -58, 41, 5, black)
    for (const h of [-14, 9]) {
        g.oval(u(h), v(-56), 10 * s, 10 * s, black)
        g.oval(u(h), v(-56), 7.5 * s, 7.6 * s, side)
        g.oval(u(h), v(-56), 6.7 * s, 6.8 * s, black)
        g.poly(
            [
                [u(h - 9), v(-59)],
                [u(h - 7), v(-65)],
                [u(h + 4), v(-67)],
                [u(h + 10), v(-64)],
                [u(h + 11), v(-59)]
            ],
            p.shade
        )
        line(h - 5, -65, h + 5, -66, silver, 0.88)
        line(h - 9, -59, h + 10, -60, p.ink, 1.26)
    }
    rect(-19, -43, 33, 11, p.ink)
    for (const d of [-1, 1]) {
        const center = -2 + 8 * d
        line(center - 5, -38, center + 5, -38, yellow, 1.2)
        line(center + 5 * d, -38, center + 1 * d, -41, yellow)
        line(center + 5 * d, -38, center + 1 * d, -35, yellow)
    }
    rect(-10, -28, 15, 18, yellow)
    rect(-9, -27, 13, 16, p.ink)
    rect(-8, -26, 11, 14, 0xcd3330)
    type(g, 'SOS', u(-7.6), v(-25), 0xffedd7, 0.61 * s)
    g.oval(u(-2), v(-17), 3.4 * s, 3.4 * s, black)
    g.oval(u(-2), v(-17), 2.48 * s, 2.48 * s, p.hot)
    rect(-11, 20, 19, 9, p.dark)
    rect(-13, 27, 23, 3, black)
    rect(-12, 27, 20, 1, silver)
    rect(-12, -6, 20, 24, black)
    rect(-11, -5, 18, 21, yellow)
    for (let k = 0; k < 3; k++) {
        line(-11, k * 6, 3, 5 + k * 6, side, 2.57)
        line(-11, k * 6, 3, 5 + k * 6, black, 1.7)
    }
    rect(-14, 20, 6, 7, side)
    g.animate('crossing', x, y, s, yellow, dir * 86 * s)
}

export function levelCrossing(a: Artwork) {
    const { p, back: g, front: f, rng: r } = a
    const floor = mix(p.ink, p.stone, 0.46),
        glint = mix(p.glass, p.stone, 0.21)
    const orange = mix(0xda8825, p.gold, 0.39)
    const plants = leaves(a)
    // The crossing deck is under the train but continuous with the road.
    g.fade(0, 152, W, 33, p.shade, floor)
    for (let i = 0; i < 950; i++) {
        const x = r.int(0, W),
            v = r.int(152, 185)
        g.oval(x, v, r.unit() * 1.82, 0.78, r.one([p.ink, p.dark, p.stone]))
    }
    for (let i = 0; i < W; i += 11) {
        g.poly(
            [
                [i, 152],
                [i + 5, 152],
                [i + (i - 262) * 0.058 + 6, 184],
                [i + (i - 262) * 0.058, 184]
            ],
            p.shade
        )
        for (const v of [157, 173]) g.rect(i, v, 6, 4, p.stone)
    }
    g.poly(
        [
            [215, 151],
            [317, 151],
            [349, 186],
            [179, 186]
        ],
        floor
    )
    for (let j = 0; j < 26; j++) {
        const x = 213 + j * 4
        g.line(x, 152, x + (x - 266) * 0.64, 185, j % 6 ? p.dark : p.ink, j % 6 ? 0.47 : 1.15)
        for (const y of [156, 163, 176, 181]) g.rect(x + (x - 266) * (y - 152) * 0.019, y, 0.69, 0.7, p.stone)
    }
    for (const y of [156, 172]) {
        g.rect(0, y, W, 5, p.ink)
        g.rect(0, y + 1, W, 1.2, glint)
        g.rect(0, y + 2.17, W, 1, p.stone)
    }
    for (const dir of [-1, 1]) {
        const x = 264 + dir * 56
        for (let j = 0; j < 3; j++) {
            const xx = x + dir * (15 + j * 27)
            g.rect(xx, 101, 4, 51, p.ink)
            g.rect(xx + 1, 102, 0.73, 48, p.stone)
            g.rect(xx - 1, 137, 6, 14, orange)
            for (let k = 0; k < 4; k++) g.rect(xx - 1, 138 + 4 * k, 6, 1.76, p.ink)
        }
        g.line(x, 146, x + dir * 210, 146, orange, 2)
        g.line(x, 141, x + dir * 210, 141, p.dark, 2)
        const dx = dir < 0 ? 130 : 415
        // Lattice catenary poles
        for (const k of [0, 13]) {
            metal(a, g, dx + k, 10, 3, 141, p.shade)
            g.rect(dx + k - 1, 141, 5, 10, p.dark)
        }
        for (let y = 18; y < 142; y += 18) {
            g.line(dx + 2, y, dx + 13, y + 8, p.dark, 1.6)
            g.line(dx + 13, y + 8, dx + 2, y + 18, p.dark, 1.6)
        }
        for (const y of [24, 38]) {
            g.rect(dx - 24, y, 66, 3, p.dark)
            g.rect(dx - 24, y, 66, 0.69, glint)
            for (let j = 0; j < 6; j++) {
                const xx = dx - 19 + j * 11
                g.rect(xx, y - 5, 1, 5, p.ink)
                for (let i = 0; i < 2; i++) g.rect(xx - 1, y - 2 - i * 2, 3, 1, p.stone)
            }
        }
    }
    for (let j = 0; j < 5; j++) {
        const h = [18, 29, 46, 54, 64][j]
        for (let x = 0; x < W; x += 4) {
            const q = (u: number) => h + (j % 2 === 1 ? 6 : 14) * (1 - ((u - 276) / 143) ** 2)
            const z = q(x)
            g.line(x, z, x + 4, q(x + 4), p.ink, j % 2 ? 0.62 : 1.11)
            if (j === 4 && x % 44 === 0 && z < 83) g.line(x, z, x, 84, p.shade, 0.83)
        }
    }
    g.rect(0, 83.3, W, 0.96, p.dark)
    g.rect(0, 85, W, 0.47, glint)
    g.animate('train', 0, 158, 54, mix(0xce5528, p.hot, 0.32), W)
    // Front gate is a separate animation, always in front of the train.
    for (const dir of [-1, 1]) {
        const x = 264 + dir * 88
        for (let j = 0; j < 11; j++) {
            const xx = x + dir * (10 + j * 18)
            f.rect(xx, 164, 4, 39, p.ink)
            f.rect(xx + 0.68, 165, 1.15, 38, orange)
            for (let k = 0; k < 5; k++) f.rect(xx, 165 + k * 7, 4, 3.39, orange)
            tuft(f, r, xx, 214, r.int(11, 25), plants, -dir)
            if (!(j % 2)) tuft(f, r, xx + dir * 8, 225, r.int(10, 24), plants)
        }
        for (let j = 0; j < 2; j++) {
            f.line(x, 167 + j * 16, x + dir * 182, 167 + j * 16, p.ink, 4)
            f.line(x, 167 + j * 16, x + dir * 182, 167 + j * 16, orange, 1.92)
        }
        signal(a, f, x, 173, 1, -dir)
        g.line(264 + dir * 93, 188, 264 + dir * 149, H, mix(p.glass, p.stone, 0.41), 2.78)
        g.line(264 + dir * 33, 142, 264 + dir * 48, 151, p.glass, 1.21)
        g.poly(
            [
                [264, 191],
                [264 + dir * 2, 191],
                [264 + dir * 4, 219],
                [264, 219]
            ],
            orange
        )
    }
    g.poly(
        [
            [158, 219],
            [370, 219],
            [377, 226],
            [150, 226]
        ],
        glint
    )
    for (let i = 0; i < 92; i++) g.shade(r.int(159, 368), r.int(220, 225), p.shade, r.unit() * 0.56)
}
