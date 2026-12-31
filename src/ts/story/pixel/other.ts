import { cloudKeep } from './highGarden'
import { lagoons, singularity } from './outland'
import { dock, settlement } from './orbitCity'
import { ashlar, lip } from './surface'
import { Artwork, Layer, Random, mix, PI, W, H, abs, cos, sin, sqrt, clip, round, floor, max, hash } from './paints'
import { hills, water, cloud } from './horizon'
import { hedge, leaves, broadleaf, pine } from './grove'
import { arch, turret } from './masonry'

function texture(r: Random) {
    const tiles = Array.from({ length: 32 * 32 }, () => r.unit() - 0.5)
    return (u: number, v: number) => {
        const i = floor(u),
            j = floor(v),
            dx = u - i,
            dy = v - j
        const x = i & 31,
            x1 = (i + 1) & 31,
            y = (j & 31) << 5,
            y1 = ((j + 1) & 31) << 5
        return (
            (tiles[x | y] * (1 - dx) + tiles[x1 | y] * dx) * (1 - dy) +
            (tiles[x | y1] * (1 - dx) + tiles[x1 | y1] * dx) * dy
        )
    }
}

function planet(
    a: Artwork,
    g: Layer,
    x: number,
    y: number,
    rad: number,
    base: number,
    sun: number,
    rings = false,
    earth = false
) {
    const { p } = a,
        r = new Random(hash(a.key + ':' + x)),
        noise = texture(r)
    const lamp = x > 248 ? -1 : 1
    const dust = (near: boolean) => {
        const amount = round(rad * 174)
        for (let i = 0; i < amount; i++) {
            const angle = r.unit() * PI + (near ? 0 : PI)
            const radius = rad * (1.33 + r.unit() * 0.71)
            const u = cos(angle) * radius,
                v = sin(angle) * radius * 0.29
            const t = (radius / rad - 1.3) * 39
            if ((t > 13 && t < 15) || (t > 21 && t < 22)) continue
            const c = mix(p.stone, sun, 0.49 + 0.38 * sin(t * 2.6))
            g.shade(x + u, y + v - u * 0.23, c, 0.46 + 0.4 * r.unit())
        }
    }
    g.glow(x - lamp * rad * 0.16, y, rad * 1.41, base, 0.58)
    if (rings) dust(false)
    const shadow = mix(0x050823, base, 0.16)
    for (let dy = -rad; dy <= rad; dy++) {
        const half = floor(sqrt(rad * rad - dy * dy))
        for (let dx = -half; dx <= half; dx++) {
            const u = dx / rad,
                v = dy / rad
            const z = sqrt(max(0, 1 - u * u - v * v))
            const surface = u * lamp * 0.71 - v * 0.51 + z * 0.23
            const light = clip(surface * 2.6 + 0.25)
            const a0 = u * 7 + z * 5,
                b = v * 7 - u * 2
            const continent = noise(a0, b) + noise(a0 * 2.9, b * 2.9) * 0.38 + noise(a0 * 9, b * 9) * 0.16
            const cloud = noise(a0 * 2.48, b * 3.7) + noise(a0 * 8, b * 16) * 0.47
            const band = noise(u * 2.2, v * 23 + u * 4 + z * 3 + continent) * 0.68 + 0.36 * continent
            const pigment = earth ? (continent > 0.073 ? 0x40966e : base) : mix(base, sun, clip(0.34 + band))
            const albedo = earth ? mix(pigment, 0xdaecea, clip((cloud - 0.05) * 2.9)) : pigment
            let c = mix(shadow, albedo, 0.06 + 0.94 * light)
            if (surface > 0.51) c = mix(c, sun, (surface - 0.51) * 0.63)
            if (z < 0.29) c = mix(c, sun, (1 - z / 0.29) * (0.12 + 0.83 * light))
            if (rad > 63 && r.unit() > 0.96) c = mix(c, base, 0.11)
            g.dot(x + dx, y + dy, c)
        }
    }
    if (rings) {
        dust(true)
        g.animate('planet', x, y, rad * 1.82, p.sun, -rad)
    }
}

export function cosmos(a: Artwork) {
    const { p, rng: r, back: g } = a
    if (a.is('nebula', 'space', 'orbital-port', 'spaceship')) {
        const noise = texture(r)
        for (let x = 0; x < W; x++)
            for (let y = 0; y < H; y++) {
                const dx = x * 0.016,
                    dy = y * 0.025
                const dist = (y - 159 + x * 0.18) / 52
                const f =
                    noise(dx, dy) +
                    0.57 * noise(dx * 3, dy * 3) +
                    0.27 * noise(dx * 7, dy * 7) +
                    0.16 * noise(dx * 18, dy * 18)
                const alpha = clip(1 - abs(dist + f + sin(dx) * 0.45)) * clip(0.46 + f * 1.51)
                if (alpha > 0.08) g.shade(x, y, mix(0x4858b6, 0xff93a8, 0.5 + 0.48 * sin(dx + dy * 0.3)), alpha * 0.71)
            }
        for (let i = 0; i < 1437; i++) {
            const u = r.int(0, 511),
                v = r.int(0, 255)
            g.shade(u, v, p.sun, r.unit() * 0.71)
        }
    }
    if (a.is('ring-planet')) {
        planet(a, g, 293, 113, 81, 0xd47555, 0xffe6af, true)
        planet(a, g, 107, 177, 21, 0x4053a7, p.glass)
    } else if (a.is('alien-world')) {
        planet(a, g, 311, 76, 59, 0xc55674, 0xffdab1, true)
        planet(a, g, 98, 52, 17, 0x544790, 0xedbfff)
        hills(a, 1.16)
        lagoons(a)
    } else if (a.is('orbital-port', 'spaceship')) {
        planet(a, g, 363, 254, 178, 0x26538d, 0x9ad8ff, false, true)
        if (a.is('orbital-port')) dock(a)
    } else if (a.is('moon-base')) {
        planet(a, g, 169, 59, 42, 0x164999, 0xceecff, false, true)
        hills(a, 0.63)
        settlement(a)
    } else if (a.is('space')) {
        planet(a, g, 348, 261, 173, 0x1c65b4, 0xb8ecff, false, true)
        planet(a, g, 93, 86, 31, 0x8186a0, 0xffedce)
        g.animate('distant', 33, 116, 3, 0x91b8f6, 7)
    } else if (a.is('nebula')) {
        planet(a, g, 384, 164, 37, 0x865691, 0xffdfc1)
    }
    if (!a.is('alien-world', 'moon-base', 'ring-planet', 'space', 'nebula'))
        g.animate('distant', 40, 85, 6, p.glass, 24)
}

export function other(a: Artwork) {
    if (a.is('space', 'ring-planet', 'orbital-port', 'moon-base', 'alien-world', 'nebula')) cosmos(a)
    else if (a.is('underwater', 'sunken-city', 'abyss')) undersea(a)
    else if (a.is('sky', 'cloud-ocean', 'floating-island')) islands(a)
    else surreal(a)
}

export function undersea(a: Artwork) {
    const { p, rng: r, back: g, front: f } = a
    const deep = a.is('abyss')
    const top = deep ? 0x0b2645 : mix(0x3895ae, p.sky, 0.36)
    const bottom = deep ? 0x060822 : 0x0d2040
    g.fade(0, 0, W, H, top, bottom, 42)
    const noise = texture(r)
    for (let x = 0; x < W; x++) {
        const q = sin(x * 0.029) + sin(x * 0.086) * 0.42 + sin(x * 0.173) * 0.23
        const t = 5 + q * 4
        for (let y = 0; y < 26; y++) g.shade(x, y, p.mint, (0.12 + noise(x / 18, (y - t) * 0.25) * 0.67) * (1 - y / 26))
    }
    // Slanted beams refract into strips below the surface.
    for (let j = 0; j < 8; j++) {
        const x = r.int(50, 511),
            width = r.int(7, 45)
        for (let y = 0; y < 197; y++) {
            const start = x - y * 0.45
            for (let u = 0; u < width; u++) {
                const k = (1 - y / 197) * sin((PI * u) / width)
                g.shade(start + u, y, p.mint, k * (deep ? 0.051 : 0.21))
            }
        }
    }
    if (a.is('sunken-city')) {
        for (let j = 0; j < 39; j++) {
            const u = r.int(0, W),
                v = r.int(129, 179),
                h = r.int(27, 77)
            g.rect(u, v - h, 18, h, 0x143650)
            g.poly(
                [
                    [u, v - h],
                    [u + 9, v - h - 12],
                    [u + 18, v - h]
                ],
                0x153a58
            )
        }
        for (let i = 0; i < 5; i++) {
            const u = 91 + i * 84,
                v = 172 - (i % 2 ? 3 : 12)
            arch(g, u, 191, 32, 103, 9, 0x1b445b, 0x497886, 0x162d4d, 0, 15)
            g.rect(u - 45, 77, 90, 11, 0x19334e)
            g.rect(u - 45, 78, 90, 2, 0x337482)
            for (let j = 0; j < 13; j++) g.rect(u + r.int(-41, 41), 83, 2, r.int(4, 23), 0x1a5462)
            g.glow(u, v, 28, p.mint, 0.39)
        }
        g.flecks(r, 0, 80, W, 110, 2358, 0x1e435d, 0.71)
    }
    for (let j = 0; j < 90; j++) {
        const u = r.int(0, W),
            v = r.int(168, 227)
        g.oval(u, v, 36, 19, mix(bottom, 0x176071, r.unit() * 0.42))
        g.oval(u - 11, v - 15, 11, 4, mix(0x205065, bottom, r.unit() * 0.75))
    }
    for (let u = 0; u < W; u++) {
        const v = 197 + sin(u / 51) * 11 + sin(u / 23) * 4
        g.rect(u, v, 1, 88, 0x111e3d)
        g.rect(u, v, 1, 11, 0x143350)
        g.dot(u, v, 0x346373)
    }
    g.flecks(r, 0, 189, W, 50, 1325, 0x30869a, 0.31, 7)
    for (let i = 0; i < 38; i++) {
        const x = r.int(0, W),
            v = r.int(218, 266),
            h = r.int(23, 94)
        if (x > 96 && x < 410) continue
        const c = r.one([0x23646d, 0x227477, 0x16284a, 0x0b1930])
        for (let j = 0; j < h; j++) {
            const off = sin(j / 13 + i * 0.53) * 6
            f.span(x + off, v - j, 3, c)
            if (j % 9 === 0) {
                const d = j % 2 ? -1 : 1
                f.line(x + off, v - j, x + d * 10, v - j - 7, c, 3)
                f.oval(x + d * 11, v - j - 9, 3, 6, c)
            }
        }
    }
    const corals = [0xa24f75, 0xe6666c, 0x994879, 0xdd846b, 0x2b8e9e]
    for (let j = 0; j < 53; j++) {
        const x = r.int(0, W),
            v = 218 + r.int(-19, 28)
        if (x > 148 && x < 362) continue
        const col = deep ? 0x256482 : r.one(corals)
        const h = r.int(6, 27)
        f.line(x, v, x + 3, v - h, col, 3)
        for (let i = -1; i < 2; i += 2) {
            const u = x + i * 6,
                y = v - h * 0.65
            f.line(x, y + 4, u, y, col, 3)
            f.line(u, y, u - 2, y - 12, col, 3)
            f.span(u - 3, y - 12, 4, mix(col, p.mint, 0.49))
        }
        f.oval(x, v + 7, 19, 8, bottom)
    }
    for (let i = 0; i < 45; i++) {
        const big = i % 9 === 0
        const u = r.int(0, W),
            v = r.int(41, 182),
            s = big ? r.int(8, 17) : r.int(2, 5)
        const c = big ? (deep ? 0x398991 : r.one([0x5cd1d6, 0xec936b, 0xbc6793])) : 0x173557
        g.animate('fish', u, v, s, c, i % 2 ? -91 : 74)
    }
    g.flecks(r, 0, 14, W, 181, 456, 0xa0f6ff, 0.5, 2)
    if (deep)
        for (let i = 0; i < 31; i++) {
            const u = r.int(11, 485),
                v = r.int(36, 187)
            g.oval(u, v, 2, 1, p.mint)
            g.glow(u, v, 15, p.mint, 0.28)
            g.animate('light', u, v, 3, p.mint)
        }
}
function islands(a: Artwork) {
    const { p, back: g, front: f, rng: r } = a
    const high = a.is('sky')
    if (a.is('cloud-ocean')) hills(a, 1.28)
    for (let j = 0; j < 48; j++) {
        const x = r.int(-104, 497),
            v = 85 + j * 4,
            w = r.int(81, 185)
        const hue = mix(p.lit, p.fog, r.unit() * 0.75)
        cloud(g, r, x, v, w, r.int(16, 53), p.sun, hue, mix(p.fog, p.shade, 0.18))
        if (j % 3 === 0) g.animate('haze', x + w * 0.27, v - 13, 42, p.glass)
    }
    if (high) {
        for (const [x, y, d] of [
            [113, 82, 21],
            [327, 63, 34],
            [398, 149, 13]
        ]) {
            g.oval(x, y, d, 1.19 * d, p.ink)
            for (let i = -4; i <= 4; i++) {
                const u = x + i * 0.22 * d
                g.oval(u, y, d * 0.19, d * 1.14 * sqrt(1 - (i * 0.22) ** 2), i % 2 ? 0xc75944 : p.gold)
            }
            for (let j = -round(d * 1.16); j < d * 1.16; j++) {
                const w = sqrt(max(0, 1 - (j / (d * 1.16)) ** 2)) * d
                for (let i = -round(w); i < w; i++) {
                    const dir = i / max(1, w)
                    const factor = max(0, dir * 0.53 + (j / d) * 0.31) ** 1.31
                    g.shade(x + i, y + j, p.ink, factor)
                    if (j % 7 === 0) g.shade(x + i, y + j, p.dark, 0.11)
                }
            }
            g.glow(x - d * 0.41, y - d * 0.51, d * 0.61, p.sun, 0.39)
            g.rect(x - d * 0.25, y + d, d * 0.52, d * 0.29, p.dark)
            g.rect(x - d * 0.2, y + d * 1.56, d * 0.46, d * 0.28, p.shade)
            for (const s of [-1, 1]) g.line(x + s * d * 0.26, y + d * 1.2, x + s * d * 0.21, y + 1.6 * d, p.ink)
        }
        g.animate('bird', 128, 77, 4, p.shade)
        return
    }
    if (a.is('floating-island')) cloudKeep(a)
    else {
        f.poly(
            [
                [0, 138],
                [93, 162],
                [233, 241],
                [306, 219],
                [397, 199],
                [512, 155],
                [512, 256],
                [0, 256]
            ],
            p.dark
        )
        for (let i = 0; i < 16; i++)
            pine(a, f, i % 2 ? r.int(3, 132) : r.int(412, 509), r.int(206, 256), r.int(58, 146))
    }
}
function surreal(a: Artwork) {
    const { p, back: g, front: f, rng: r } = a
    const portal = a.is('astral-gate')
    if (a.is('mirror-lake', 'dream')) {
        hills(a, 0.76)
        for (let i = 0; i < 55; i++) pine(a, g, r.int(0, W), 141, r.int(11, 52), p.shade)
        if (a.is('dream')) {
            broadleaf(a, g, 282, 146, 108, leaves(a, 0xda6aad), 6)
            g.oval(286, 149, 67, 8, p.ink)
            g.glow(286, 110, 114, 0xfc95d7, 0.4)
        }
        water(a, 149, mix(0x6346a4, p.sky, 0.52))
        for (let i = 0; i < 28; i++) {
            const u = r.int(0, 511),
                v = r.int(92, 211)
            g.oval(u, v, 2, 2, p.sun)
            g.glow(u, v, 14, p.hot, 0.48)
            g.animate('light', u, v, 4, p.sun)
        }
        hedge(a, f, 242, -14, 85, 22)
        hedge(a, f, 233, 419, W, 23)
        return
    }
    const x = 255,
        y = 103
    const color = portal ? p.mint : 0xd096ff
    if (!portal) singularity(a, x, y)
    else {
        g.oval(x, y, 66, 66, 0x090c21)
        g.glow(x, y, 148, color, 0.31)
        for (let j = 0; j < 36; j++) {
            const angle = (j * PI) / 18
            const u = x + cos(angle) * 74,
                v = y + sin(angle) * 74
            g.line(u, v, x + cos(angle) * 83, y + sin(angle) * 83, color, 2)
            for (let i = 0; i < 6; i++)
                g.dot(x + cos(angle + 0.04) * r.int(62, 84), y + sin(angle + 0.04) * r.int(62, 84), p.glass)
        }
        for (const d of [69, 71, 76, 84]) g.ring(x, y, d, d % 2 ? color : p.stone)
        g.animate('planet', x, y, 93, p.sun)
        for (const u of [124, 383]) turret(a, g, u, 223, 17, 119, 'spire')
        g.oval(x, y, 56, 56, p.fog)
        for (let i = -55; i < 56; i++) {
            const h = round(sqrt(56 * 56 - i * i))
            g.rect(x + i, y - h, 1, h + r.int(-1, 5), p.sky)
            g.rect(x + i, y + h * 0.35, 1, h * 0.65, mix(p.ink, p.mint, 0.25))
        }
        g.oval(x, y - 5, 16, 16, p.sun)
        g.glow(x, y - 6, 54, p.sun, 0.73)
    }
    for (let j = 0; j < 12; j++) {
        const u = portal ? 194 - j * 14 : 219 - j * 9 - j * j * 0.88,
            v = portal ? 163 + j * 7 + j * j * 0.32 : 159 + j * 6 + j * j * 0.386
        const h = 2.4 + j * 0.66,
            w = 2 * (x - u),
            d = 6 + j * 1.03
        if (!portal) {
            const z = mix(0x583d77, 0x211932, j / 10)
            f.poly(
                [
                    [u + d, v - h],
                    [u + w - d, v - h],
                    [u + w, v],
                    [u, v]
                ],
                z
            )
            for (let i = 0; i < 8; i++) {
                const step = i / 8
                f.line(u + d + (w - d * 2) * step, v - h, u + w * step, v, p.ink, 0.79)
            }
            for (const k of [-1, 1]) {
                const b = x + k * w * 0.467
                f.line(b, v, b - d * k, v - h, 0xef9896, 1.2)
                if (j % 2 === 1) f.animate('light', b, v, 3, 0xf89496)
            }
        }
        ashlar(f, u, v, w, portal ? 12 : 4 + j * 0.62, p.dark, p.ink, p.stone, 11)
        f.span(u, v, 2 * (x - u), mix(p.shade, color, 0.59))
        lip(a, f, u, v + 1, 2 * (x - u), portal ? 7 : 3 + j * 0.4, 0.61)
        f.flecks(r, u, v, 2 * (x - u), 8, 51, p.stone, 0.47, 6)
    }
}
