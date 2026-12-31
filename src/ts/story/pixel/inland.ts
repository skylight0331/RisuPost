import { type Artwork, type Point, W, H, mix, min, max, abs, sin, cos, PI, sqrt } from './paints'
import { cable, mooring } from './maritime'
import { arch, material } from './masonry'
import { crag } from './headland'
import { leaves, pine, broadleaf, tuft, hedge, post } from './grove'
import { timber, metal } from './surface'

export function streamBridge(a: Artwork) {
    const { back: g, p, rng: r, horizon: y } = a
    const { body, dark, lit, seam } = material(a)
    const x = 256
    // The arch sits behind the crossing. The reflection is generated
    // from this layer before any stones in the foreground are placed.
    for (const d of [-1, 1]) {
        for (let j = 0; j < 12; j++) {
            const u = x + d * (66 + r.int(-4, 190))
            broadleaf(a, g, u, y, r.int(31, 88), leaves(a, j % 3 ? 0x699047 : 0xb86938), d * 12)
        }
    }
    arch(g, x + 6, y + 8, 43, 47, 5, dark, seam, p.dark)
    arch(g, x, y + 8, 43, 47, 7, body, lit, dark)
    for (let k = -118; k <= 118; k++) {
        const q = abs(k),
            v = y - 51 + min(41, (k * 0.064) ** 2)
        const end = q > 48 ? y + 1 : y + 4 - sqrt(max(0, 50 ** 2 - k * k)) + 0.6
        const ht = max(0, end - v)
        g.rect(x + k, v, 1, ht, mix(body, seam, 0.16 + r.unit() * 0.2))
        if (q % 9 === 0 && ht > 5) g.rect(x + k, v, 0.53, ht, mix(body, dark, 0.48))
        for (let j = 0; j < ht; j += 4) g.rect(x + k, v + j, 1, 0.46, seam)
    }
    const top = (u: number) => y - 51 + min(41, (u * 0.064) ** 2)
    const curve = (i: number, h: number): Point => [x + i, top(i) - h]
    for (let i = -100; i <= 100; i += 10) {
        const v = top(i)
        g.line(x + i, v + 2, x + i, v - 14, dark, 3)
        g.line(x + i, v, x + i, v - 13, body, 2)
        g.oval(x + i + 1, v - 14, 1.92, 1.89, lit)
        if (i === 100) continue
        for (const h of [0, 6, 11]) {
            g.line(...curve(i, h), ...curve(i + 10, h), dark, h === 0 ? 3 : 1.78)
            g.line(...curve(i, h), ...curve(i + 10, h), h === 0 ? lit : body, 0.98)
        }
    }
    for (const d of [-1, 1]) {
        for (let i = 0; i < 26; i++) {
            const u = x + d * r.int(49, 203),
                w = r.int(7, 26)
            const b = y - r.int(1, 6)
            crag(a, g, u, y + 1, w, r.int(7, 19), dark)
            tuft(g, r, u, b - 11, w * 0.47, leaves(a), -d)
        }
        hedge(a, g, y - 19, d === 1 ? 339 : 21, d === 1 ? 512 : 183, 22)
    }
}
function rushes(a: Artwork, x: number, y: number, h: number, cattails = false) {
    const { p, front: g, rng: r } = a
    const c = leaves(a, 0x879442)
    for (let i = 0; i < 13; i++) {
        const base = x + h * (r.unit() - 0.5),
            u = base + h * (r.unit() - 0.56) * 0.75
        const v = y - h * r.unit() * 0.81
        const mid = (base + u) * 0.53 - base * 0.06
        g.poly(
            [
                [base, y],
                [mid, v + (y - v) * 0.22],
                [u, v],
                [mid + 1.07, v + (y - v) * 0.29],
                [base + 1.45, y]
            ],
            c[i % 3]
        )
        if (i % 4 === 0) g.line(mid, v + (y - v) * 0.24, u, v, c[3], 0.49)
        if (i % 5 === 0 && cattails) {
            const t = y - h * (0.69 + 0.42 * r.unit())
            g.line(base, y, u, t, c[1], 0.84)
            g.line(
                u + (base - u) * 0.15,
                t + h * 0.15,
                u,
                t,
                mix(p.shade, 0x8e4326, p.light * 0.64),
                max(1.42, h * 0.051)
            )
            g.line(u, t, u - 0.5, t - 3, c[2], 0.51)
        }
    }
}

export function cascade(a: Artwork) {
    const { p, back: g, rng: r, horizon: y } = a
    const lip = y - 86
    const sky = mix(p.fog, p.sky, 0.64)
    const edge = mix(0xd6ffff, p.glass, 0.67 - p.light * 0.34)
    const moss = leaves(a, 0x51823d)
    // The stream spills from a stepped shelf. Deliberate gaps between
    // curtains expose the material and the smaller falls above them.
    for (let x = -4; x < W + 28; x += 29) {
        const h = 77 + 21 * sin(x * 0.037) + r.int(1, 9)
        crag(a, g, x, y + 2, 68, h, mix(p.shade, p.ink, 0.56))
        tuft(g, r, x, y - h + 4, 15, moss, x < 245 ? 1 : -1)
    }
    for (let i = 0; i < 4; i++) {
        const b = lip + 14 + i * 22
        for (let x = 109; x < 382; x += 27) {
            const v = b + r.int(-8, 5),
                w = r.int(27, 65)
            crag(a, g, x, v, w, r.int(21, 35), mix(p.shade, p.ink, r.unit() * 0.9))
            if (i % 3 === 0 || r.unit() < 0.77)
                tuft(g, r, x, v - r.int(18, 22), r.int(3, 12), moss, r.int(0, 1) * 2 - 1)
        }
    }
    for (let i = 0; i < 12; i++) {
        const x = 142 + 20 * i
        if (x >= 214 && x < 286) continue
        pine(a, g, x, lip + 11, r.int(21, 53), moss[1])
    }
    const curtain = (x: number, top: number, w: number, h: number, d: number, density: number) => {
        const c = mix(sky, edge, density * 0.46)
        for (let j = 0; j < w * 2; j++) {
            const dx = j * 0.5
            const path = (t: number): Point => [
                x + dx + d * t + (dx / w - 0.5) * sin(t * PI) * 5 + t * t * (dx / w - 0.46) * 10,
                top + h * t
            ]
            const alpha = (0.5 + 0.26 * sin(j * 0.64) + r.unit() * 0.21) * density
            const streak = mix(c, edge, alpha)
            if (j % 6 === 0 && r.unit() > 0.65) continue
            const k = 0.043 * cos(j * 0.08) + r.unit() * 0.036
            let pos = path(k)
            for (let t = 1; t <= 12; t++) {
                const next = path(t / 12)
                g.line(...pos, ...next, mix(streak, sky, r.unit() * 0.1 + 0.27 * (1 - sin((PI * t) / 12))), 0.84)
                pos = next
            }
            const l = r.unit() * 0.69
            g.line(...path(l), ...path(l + 0.21 * r.unit()), mix(streak, edge, 0.64), 0.46)
            if (j % 3 === 0) {
                const [u, v] = path(1)
                g.oval(u, v - r.unit() * 2, 2 + r.unit() * 6, r.unit() * 3 + 1, mix(c, edge, r.unit() * 0.87))
            }
        }
        g.animate('fall', x, top, w, edge, h)
    }
    curtain(231, lip - 2, 41, 39, -3, 0.73)
    for (let k = 0; k < 7; k++) {
        const x = 211 + k * 14,
            v = lip + 41 + sin(k * 0.64) * 3
        crag(a, g, x, v, 26, 13, p.shade)
        if (k === 0 || k === 6) tuft(g, r, x, v - 11, 6, moss)
    }
    for (const [x, top, w, d, s] of [
        [194, 29, 7, -2, 0.71],
        [213, 28, 12, -4, 0.58],
        [228, 28, 15, -2, 1],
        [253, 29, 21, 2, 1],
        [281, 32, 5, 2, 0.76],
        [300, 30, 9, 1, 0.59]
    ]) {
        curtain(x, lip + top, w, 86 - top, d, s)
    }
    for (const side of [-1, 1]) {
        for (let k = 0; k < 14; k++) {
            const gap = 66 + r.int(0, 87),
                x = 252 + gap * side,
                b = y - 5 * k
            const h = r.int(18, 41)
            crag(a, g, x, b, 43, h, p.shade)
            tuft(g, r, x, b - h + 4, 12, moss, -side)
            for (let j = 0; j < 6; j++) {
                const u = x + r.int(-9, 11)
                g.line(u, b - h, u - 1, b - h + r.int(4, 18), moss[r.int(0, 2)], r.unit() + 0.23)
            }
        }
    }
    g.glow(250, y, 132, edge, 0.47, 0.26)
    g.animate('motes', 251, y - 8, 61, edge, 21)
}
export function plungePool(a: Artwork) {
    const { p, front: g, rng: r, horizon: y } = a
    const light = mix(p.glass, 0xe4ffff, p.light * 0.84)
    for (let j = 0; j < 140; j++) {
        const u = r.int(183, 326),
            b = y + r.int(0, 12)
        g.line(u, b, u + r.int(1, 12), b + sin(u) * 0.42, mix(light, p.fog, r.unit() * 0.45), r.unit() * 0.76 + 0.21)
    }
    for (let j = 0; j < 5; j++) {
        const points: Point[] = []
        for (let i = 0; i < 34; i++) {
            const t = (i / 33) * PI
            points.push([256 + (52 + j * 13) * cos(t), y + 6 + sin(t) * (11 + 4 * j) + sin(i * 1.63) * 0.58])
        }
        for (let n = 0; n < 33; n++)
            if (r.unit() > 0.22 + j * 0.14)
                g.line(...points[n], ...points[n + 1], mix(light, p.sky, 0.26 + j * 0.087), 0.72 - j * 0.067)
    }
    for (const d of [-1, 1]) {
        for (let k = 0; k < 11; k++) {
            const v = y + k * 9,
                x = 256 + d * (72 + 29 * sin(k * 0.4) + r.int(-6, 29))
            const h = r.int(8, 29)
            crag(a, g, x, v, 31 + r.int(-5, 24), h, p.shade)
            if (k % 3 !== 0) tuft(g, r, x, v - h, 7, leaves(a), -d)
            if (k > 7) rushes(a, x, v - 11, 34)
        }
        broadleaf(a, g, 256 + 207 * d, 211, 160, leaves(a, 0x185046), -34 * d)
        for (let k = 0; k < 5; k++) hedge(a, g, 200 + k * 14, d < 0 ? -10 : 394 - k * 7, d < 0 ? 113 + k * 8 : W, 21)
        g.poly(
            [
                [256 + 256 * d, 250],
                [256 + 119 * d, 231],
                [256 + 65 * d, 256],
                [256 + 256 * d, H]
            ],
            p.ink
        )
        for (let k = 0; k < 6; k++) crag(a, g, 256 + d * (74 + k * 24), 251, r.int(34, 47), r.int(18, 36), p.dark)
        rushes(a, 256 + d * 59, 253, 26, true)
    }
}
export function steppingStones(a: Artwork) {
    const { front: g, p, horizon: y, rng: r } = a
    for (let j = 0; j < 13; j++) {
        const t = j / 12,
            d = 0.61 * t + 0.39 * t * t
        const v = y + 16 + 79 * d + sin(t * PI * 2) * 4,
            u = 358 - 209 * d - 1.5 * sin(j * 2.37)
        const w = 12.5 + 28 * d
        g.oval(u, v + 1, w * 0.67, w * 0.084, mix(p.fog, p.shade, 0.61))
        for (let k = 0; k < 13; k++) {
            const stretch = r.unit() - 0.5
            g.line(
                u + stretch * w * 1.65,
                v + 2 + sin(k) * w * 0.11,
                u + stretch * w * 1.65 + r.int(1, 7),
                v + 2 + sin(k) * w * 0.114,
                p.glass,
                0.51
            )
        }
        crag(a, g, u, v, w, max(3, w * 0.22), p.shade)
        g.poly(
            [
                [u - w * 0.45, v - w * 0.13],
                [u - w * 0.19, v - w * 0.29],
                [u + w * 0.24, v - w * 0.28],
                [u + w * 0.45, v - w * 0.19],
                [u + w * 0.25, v - w * 0.115],
                [u - w * 0.19, v - w * 0.092]
            ],
            mix(p.stone, p.glass, 0.56)
        )
        for (let j = 0; j < 8; j++) {
            const q = r.unit() - 0.5
            g.line(
                u + w * q * 0.45,
                v - w * 0.194,
                u + w * q * 0.45 + 1.7,
                v - w * 0.194 + 0.18,
                mix(p.stone, j % 2 ? p.dark : p.glass, 0.33),
                0.4
            )
        }
        if (j > 6) tuft(g, r, u + w * 0.31, v - w * 0.17, w * 0.08, leaves(a), -1)
    }
    for (const d of [-1, 1]) {
        const x = d < 0 ? 136 : 365
        g.poly(
            [
                [x, y + 13],
                [x - d * 49, 256],
                [x + 169 * d, 256],
                [x + 169 * d, y + 2]
            ],
            p.ink
        )
        for (let j = 0; j < 38; j++) {
            const t = j / 37,
                v = y + 21 + 105 * t,
                u = x + (114 * r.unit() - t * 39) * d
            const radius = 15 + r.unit() * 17
            crag(a, g, u, v, 2.3 * radius, r.int(8, 22), p.shade)
            tuft(g, r, u, v - 8, radius * 0.67, leaves(a, 0x608047), -d)
        }
        for (let j = 0; j < 10; j++) {
            const u = x - d * (r.int(-8, 16) + j * 0.3),
                v = y + 23 + j * 10
            crag(a, g, u, v, r.int(12, 54), r.int(11, 32), p.shade)
            rushes(a, u, v - 6, r.int(16, 40))
        }
        broadleaf(a, g, x + 92 * d, 204, 165, leaves(a, 0x769733), -43 * d)
        hedge(a, g, 237, d < 0 ? 0 : x - 2, d < 0 ? x : W, 22)
        hedge(a, g, 251, d < 0 ? 0 : x - 34, d < 0 ? x + 44 : W, 25)
    }
}
export function jetty(a: Artwork) {
    const { p, front: g, rng: r, horizon: y } = a
    const plank = mix(p.dark, 0x965738, p.light * 0.54)
    const far = y + 31,
        x = 245
    // Boat waiting to port with two seats and crossed oars.
    const u = 139,
        v = y + 67
    g.oval(u, v + 5, 59, 5, mix(p.ink, p.shade, 0.49))
    g.poly(
        [
            [u - 64, v - 21],
            [u - 19, v - 7],
            [u + 56, v - 23],
            [u + 43, v + 4],
            [u - 27, v + 8],
            [u - 54, v + 2]
        ],
        plank
    )
    g.poly(
        [
            [u - 64, v - 21],
            [u - 29, v - 29],
            [u + 19, v - 31],
            [u + 56, v - 23],
            [u + 27, v - 11],
            [u - 21, v - 9]
        ],
        p.ink
    )
    g.path(
        [
            [u - 63, v - 21],
            [u - 29, v - 29],
            [u + 19, v - 31],
            [u + 55, v - 23],
            [u + 27, v - 11],
            [u - 21, v - 9],
            [u - 63, v - 21]
        ],
        mix(plank, p.gold, 0.49),
        2.03
    )
    for (const q of [-24, 3, 24]) {
        g.line(u + q, v - 28, u + q + 11, v - 12, p.stone, 3.69)
        g.line(u + q, v - 28, u + q + 11, v - 12, p.lit, 1.15)
    }
    for (const q of [-1, 1]) {
        g.line(u - 53, v - 22 + q * 11, u + 41, v - 18 - q * 11, p.lit, 1.4)
        g.line(u - 57, v - 22 + q * 12, u - 40, v - 22 + q * 8, p.stone, 4)
    }

    const at = (q: number, t: number): Point => [x + ((q + 1.55) * (t - y)) / 31, t]
    g.poly([at(-23, far), at(23, far), at(23, H), at(-23, H)], p.ink)
    for (let i = 0; i < 20; i++) {
        const s = 1 / (1 - i * 0.066)
        const t = y + 31 * s
        if (t >= H) break
        const v = y + 31 / (1 - (i + 1) * 0.066),
            k = r.unit() * 0.58 + 0.19
        const c = mix(plank, p.lit, k * 0.47)
        const right = r.unit() - 0.53,
            left = r.unit() - 0.6
        g.poly([at(-23 + left, t), at(23 + right, t), at(23 + right, v - 0.44 * s), at(-23 + left, v - 0.44 * s)], c)
        g.line(...at(-23 + left, t), ...at(23 + right, t), mix(c, p.lit, 0.37), 0.56 * s)
        for (let j = 0; j < 14; j++) {
            const u = r.int(-22, 15),
                l = r.unit() * 6,
                t0 = t + (v - t) * (0.17 + 0.66 * r.unit())
            const grain = mix(c, j % 3 ? p.dark : p.gold, 0.21 + r.unit() * 0.21)
            g.line(...at(u, t0), ...at(u + l, t0), grain, r.unit() * 0.41 * s)
            if (j === 2) g.oval(...at(u + 2, t0), 1.12 * s, 0.34 * s, grain)
        }
        for (const d of [-1, 1])
            for (let j = 0; j < 2; j++) {
                const [u, b] = at(d * (19.4 + j * 1.6), (t + v) * 0.5)
                g.oval(u, b, 0.45 * s, 0.24 * s, p.ink)
                g.oval(u - 0.11 * s, b - 0.12 * s, 0.22 * s, 0.09 * s, p.stone)
            }
    }
    for (const d of [-1, 1]) {
        let prev: Point
        for (let j = 0; j < 5; j++) {
            const s = 1 / (1 - j * 0.18),
                b = y + 31 * s
            const [u] = at(d * 22, b)
            const h = s * 21
            if (prev) {
                cable(g, ...prev, u, b - h * 0.89, 4.7 * s, p.ink, 1.23 * s)
                cable(g, ...prev, u, b - h * 0.89, 4.7 * s, mix(p.stone, p.gold, 0.38), 0.62 * s)
            }
            mooring(a, g, u, b + 4 * s, h + 4 * s, 5.41 * s)
            prev = [u, b - h * 0.89]
        }
    }
    cable(g, u + 52, v - 21, x - 21, far - 14, 12, p.ink, 1.31)
    cable(g, u + 52, v - 21, x - 21, far - 14, 12, p.stone, 0.47)
    post(a, g, x + 22, far + 1, 44)
    const lamp = x + 22,
        top = far - 43
    metal(a, g, lamp - 2, top, 4, 37, p.dark)
    metal(a, g, lamp - 4, top + 28, 8, 14, p.shade)
    g.rect(lamp - 7, top - 1, 14, 2, p.stone)
    g.rect(lamp - 8, top - 12, 16, 1.15, p.stone)
    g.rect(lamp - 3, top + 2, 6, 1.34, p.stone)
    g.line(lamp - 4, top - 10, lamp - 1, top - 6, p.glass, 0.61)
    g.line(lamp - 4, top - 7, lamp - 2, top - 4, p.glass, 0.45)
    g.line(lamp - 4, top - 5, lamp + 4, top - 5, p.shade, 0.62)
    g.oval(lamp, top - 19.72, 1.72, 1.91, p.ink)
    if (p.night) g.glow(lamp, top - 6, 28, p.gold, 0.5)
    for (const u of [110, 148, 396, 431]) rushes(a, u, 236, 43, true)
}

function cypress(a: Artwork, x: number, b: number, h: number, isFar: boolean) {
    const { front: f, back: g, p, rng: r } = a
    const layer = isFar ? g : f
    const shadow = isFar ? mix(p.shade, p.fog, 0.21) : p.ink
    const wood = mix(shadow, 0x745040, p.light * 0.37)
    const palette = leaves(a, 0x5c734a)
    for (let i = 0; i < 4; i++) {
        const d = i % 2 ? 1 : -1,
            root = x + d * h * r.unit() * 0.16
        layer.poly(
            [
                [root, b],
                [x - h * 0.04, b],
                [x, b - h * 0.28],
                [x + h * 0.041, b - h * 0.12]
            ],
            wood
        )
        layer.line(x, b - h * 0.21, root, b, shadow, 0.018 * h)
        layer.line(x + h * 0.023, b - h * 0.17, root + 3, b, mix(wood, p.stone, 0.41), h * 0.011)
    }
    const crown = x + (r.unit() - 0.5) * h * 0.27,
        v = b - h
    const branch = (i: number) => x + (crown - x) * i + sin(i * 7) * 3
    for (let i = 0; i < 19; i++) {
        const u = branch(i / 19),
            next = branch((i + 1) / 19),
            k = b - (i * h) / 19
        const w = (0.092 - i * 0.0034) * h
        layer.line(u - w * 0.5, k, next - w * 0.5, k - h / 19, shadow, w)
        layer.line(u - w * 0.43, k, next - w * 0.43, k - h / 19, wood, w * 0.56)
        layer.line(u - w * 0.46, k, next - w * 0.46, k - h / 19, mix(wood, p.fog, 0.29), w * 0.1)
    }
    for (let i = 0; i < 8; i++) {
        const d = i % 2 ? 1 : -1,
            w = h * (0.14 + r.unit() * 0.24)
        const u = crown + d * w,
            t = v + h * (i * 0.051)
        layer.line(branch(1 - i * 0.064), t + h * 0.18, u - d * 0.24 * w, t + h * 0.106, shadow, h * 0.031)
        layer.line(u - d * 0.24 * w, t + h * 0.106, u, t, shadow, h * 0.015)
        for (let j = 0; j < 9; j++) {
            const start = u + r.unit() * h * 0.19 - h * 0.07
            const len = h * (0.09 + r.unit() * 0.34),
                w = r.unit() * 2
            const col = mix(shadow, palette[2], r.unit() * 0.71)
            layer.path(
                [
                    [start, t],
                    [start + 1.41, t + len * 0.67],
                    [start + 1.26 + w, t + len]
                ],
                col,
                0.56 + h * 0.003
            )
            if (j % 3 === 0)
                for (let k = 0; k < 5; k++) {
                    const top = t + len * (0.26 + r.unit() * 0.43)
                    layer.line(start, top, start + w + 1.66, top + len * 0.11, palette[1 + (j % 2)], 1.41)
                }
        }
        tuft(layer, r, u, t, h * (0.115 + r.unit() * 0.07), palette, d)
    }
    tuft(layer, r, crown, v, h * 0.176, palette, -1)
    if (!isFar) {
        layer.oval(x, b + 1, h * 0.16, 1.38, mix(shadow, p.fog, 0.24))
        for (let j = 0; j < 9; j++)
            layer.span(x + r.int(-21, 21), b + r.int(1, 7), r.int(2, 14), mix(p.shade, p.fog, 0.32))
    }
}
export function riverbank(a: Artwork) {
    const { p, back: g, rng: r, horizon: y } = a
    if (a.is('swamp')) {
        for (let i = 0; i < 13; i++) cypress(a, i * 43 + 6, y, r.int(26, 56), true)
        for (const u of [77, 149, 330, 403]) cypress(a, u, y, r.int(58, 87), true)
        g.glow(263, 115, 96, p.fog, 0.31, 0.57)
        return
    }
    // A punt with a low reed shelter. Moving it here also gives its
    // silhouette, poles and pennant a reflection on the water.
    for (let x = 0; x < W; x += 3) {
        const w = r.int(1, 3),
            h = 3.1 + abs(x - 254) * 0.036 + sin(x * 0.08) * 3
        g.rect(x, y - h + r.unit() * 3, w, h + 1, mix(p.stone, p.shade, r.unit() * 0.67))
    }
    for (let u = 39; u < 211; u += 16) tuft(g, r, u, y - 4, r.int(5, 12), leaves(a, 0x977544))
    for (const x of [303, 315, 332]) pine(a, g, x, y, r.int(21, 42), p.shade)
    for (let k = 0; k < 3; k++) {
        const x = 343 + k * 36
        g.rect(x, y - 23, 31, 22, p.stone)
        g.poly(
            [
                [x - 5, y - 21],
                [x + 5, y - 33],
                [x + 29, y - 33],
                [x + 36, y - 21]
            ],
            p.dark
        )
        g.span(x - 5, y - 22, 41, p.lit)
        g.rect(x + 4, y - 19, 24, 13, p.ink)
        for (let j = 0; j < 4; j++) g.rect(x + 5 + j * 5.86, y - 18, 4.12, 11, p.night ? p.gold : p.glass)
    }
}
function punt(a: Artwork, x: number, v: number) {
    const { front: g, p, rng: r } = a
    const wood = mix(p.shade, 0x91492b, p.light * 0.41)
    for (let j = 0; j < 42; j++) {
        const u = x + r.int(-35, 27),
            b = v + r.int(1, 18)
        g.span(u, b, r.int(3, 16), mix(p.shade, p.fog, r.unit() * 0.83))
    }
    const hull: Point[] = [
        [x - 48, v - 11],
        [x - 13, v - 6],
        [x + 31, v - 9],
        [x + 48, v - 14],
        [x + 38, v - 3],
        [x + 19, v],
        [x - 31, v],
        [x - 42, v - 4]
    ]
    g.poly(hull, p.ink)
    g.path(hull.slice(0, 4), p.lit, 1.37)
    g.path(hull.slice(4), wood, 1.85)
    g.path(
        [
            [x - 44, v - 8],
            [x - 23, v - 4],
            [x + 23, v - 6],
            [x + 41, v - 9]
        ],
        wood,
        1.3
    )
    g.line(x - 30, v - 3, x + 27, v - 4, p.stone, 0.77)
    g.line(x - 31, v - 1, x + 18, v - 0.65, p.ink, 0.4)
    for (const u of [-37, -21, 0, 21, 37]) g.oval(x + u, v - (abs(u) * 0.11 + 2.76), 0.54, 0.64, p.gold)
    for (const u of [-33, -18, -2, 14, 31]) {
        g.line(x + u - 4, v + 1, x + u + 6, v + 1.7, p.glass, 0.5)
        g.line(x + u - 12, v + 3, x + u - 6, v + 2, p.shade, 0.52)
    }
    timber(a, g, x - 21, v - 11, 46, 4, wood)
    for (const u of [-9, 7]) {
        timber(a, g, x + u, v - 17, 9, 7, wood)
        g.rect(x + u - 1, v - 18, 11, 2, p.shade)
        g.line(x + u + 1, v - 12, x + u + 7, v - 16, p.stone, 0.65)
    }
    for (const u of [x - 16, x + 16]) {
        g.line(u, v - 7, u, v - 31, p.dark, 1.49)
        g.rect(u - 0.38, v - 27, 2, 2, p.gold)
    }
    g.poly(
        [
            [x - 24, v - 25],
            [x - 14, v - 33],
            [x + 18, v - 33],
            [x + 25, v - 25]
        ],
        wood
    )
    for (let j = 0; j < 14; j++)
        g.line(x - 14 + j * 2.38, v - 33, x - 21 + j * 3.31, v - 24 + r.unit() * 1.3, j % 3 ? p.stone : p.lit, 0.83)
    for (let j = 0; j < 32; j++) {
        const u = x - 15 + j
        const f = (j - 16) / 16
        g.line(
            u,
            v - 33,
            u + 7 * f,
            v - 25 + sin(j * 0.71) * 0.83,
            mix(p.lit, wood, 0.15 + abs(sin(j * 1.57)) * 0.7),
            0.67
        )
    }
    g.line(x - 15, v - 33, x + 17, v - 33, p.dark, 1.43)
    g.line(x - 20, v - 29, x + 20, v - 29, mix(p.lit, p.shade, 0.56), 0.64)
    g.line(x - 19, v - 24, x + 19, v - 24, p.dark, 0.87)
    g.line(x - 15, v - 18, x + 15, v - 18, p.shade, 0.57)
    for (const u of [x - 16, x, x + 16]) {
        g.line(u, v - 8, u, v - 24, wood, 1.1)
        g.line(u, v - 24, u + 5, v - 17, p.dark, 0.87)
    }
    g.oval(x - 11, v - 20, 2.42, 3.68, p.ink)
    g.oval(x - 11, v - 20, 2.04, 3.27, p.night ? p.gold : p.hot)
    g.rect(x - 12.43, v - 22, 1.07, 4.2, p.sun)
    g.rect(x - 12.61, v - 16.7, 3.5, 0.67, p.dark)
    g.line(x - 11, v - 17, x - 11, v - 14, p.hot, 0.82)
    g.line(x - 11, v - 23, x - 11, v - 26, p.ink, 0.82)
    if (p.night || p.light < 0.68) g.glow(x - 11, v - 19, 14, p.gold, 0.41)
    g.line(x + 23, v - 14, x + 52, v + 4, p.stone, 1.4)
    g.line(x + 45, v - 0.36, x + 53, v + 4, wood, 2.73)
    g.line(x + 28, v - 8, x + 44, v - 65, p.dark, 0.94)
    cable(g, x + 44, v - 65, x + 78, v, 4, p.shade, 0.37)
    g.oval(x + 78, v, 1.41, 1, p.hot)
    cable(g, x - 42, v - 7, x - 96, 203, 16, p.dark, 0.85)
}
function lily(a: Artwork, x: number, y: number, w: number, flower: boolean) {
    const { front: g, p, rng: r } = a,
        green = leaves(a, 0x66863b)
    const base = mix(green[1], green[3], r.unit() * 0.51)
    const start = r.unit() * 3
    const shape: Point[] = [[x, y]]
    for (let i = 0; i < 16; i++) {
        const t = start + (5.64 * i) / 15
        shape.push([x + w * cos(t), y + w * 0.38 * sin(t)])
    }
    g.oval(x, y + 1, w, w * 0.41, p.ink)
    g.poly(shape, base)
    for (let i = 2; i < 14; i += 4) g.line(x, y, ...shape[i], mix(base, green[3], 0.51), 0.36)
    g.line(x - w * 0.4, y - w * 0.23, x + w * 0.18, y - w * 0.29, green[3], 0.54)
    if (!flower) return
    for (let k = 0; k < 6; k++) {
        const i = k / 5 - 0.5
        const c = mix(p.glass, 0xff98ad, p.light * 0.72)
        g.oval(x + i * w * 0.84, y - w * 0.26, w * 0.147, w * 0.19, k % 3 ? p.hot : p.glass)
        g.poly(
            [
                [x - w * 0.21, y],
                [x + w * i, y - w * (0.42 - abs(i) * 0.33)],
                [x + w * 0.2, y]
            ],
            mix(c, p.sun, k / 6)
        )
    }
    g.oval(x, y - w * 0.24, w * 0.145, w * 0.113, p.gold)
}
export function shallows(a: Artwork) {
    const { front: g, rng: r, horizon: y, p } = a
    const swamp = a.is('swamp')
    if (swamp) {
        cypress(a, 183, y + 32, 121, false)
        cypress(a, 338, y + 47, 179, false)
        cypress(a, 97, y + 63, 157, false)
        for (let j = 0; j < 82; j++) {
            const u = r.int(75, 390),
                t = j / 82,
                v = y + 24 + 90 * t
            if (abs(u - 258) < 21 && j < 56) continue
            lily(a, u, v, 2.71 + 11 * t, j % 7 === 0)
        }
        for (let j = 0; j < 7; j++) g.animate('motes', r.int(164, 345), y - 8, 43, p.gold, 36)
    } else {
        punt(a, 246, y + 46)
        mooring(a, g, 150, 214, 28, 9)
    }
    for (const d of [-1, 1]) {
        const x = d === -1 ? 134 : 371
        broadleaf(a, g, x + 78 * d, 215, 166, leaves(a, swamp ? 0x477958 : 0x829451), -d * 39)
        hedge(a, g, 242, x - 65, x + 65, 21)
        for (let j = 0; j < 10; j++) {
            const t = r.int(0, 69),
                u = x - d * (t - 8) + r.int(-13, 9)
            const v = 181 + t + sin(j * 1.2) * 8
            crag(a, g, u, v + 7, 27, r.int(8, 17), p.shade)
            rushes(a, u, v + 3, r.int(24, 52), j % 2 === 0)
        }
    }
}
