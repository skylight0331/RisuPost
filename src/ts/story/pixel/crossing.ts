import { type Artwork, type Point, mix, W, max } from './paints'
import { timber, metal } from './surface'
import { hedge, pine, leaves, tuft, broadleaf } from './grove'
import { crag } from './headland'

// Spacing is constant in depth, not in screen space. Apply the load sag
// to the deck itself before projection, then attach each rope to a plank.
export function hangingBridge(a: Artwork) {
    const { front: g, back: b, p, horizon: y, rng: r } = a
    const pinewood = mix(p.dark, 0x955a39, 0.29 + 0.55 * p.light)
    const wire = mix(p.dark, p.stone, 0.34)
    const axis = 248
    for (let x = 0; x < W; x += 5) pine(a, b, x, y + 3, r.int(11, 76), mix(p.fog, p.dark, r.unit() * 0.28 + 0.41))
    for (const d of [-1, 1]) {
        for (let j = 0; j < 9; j++) {
            const x = axis + d * (23 + 31 * j),
                v = y + 16 + 12 * j
            crag(a, g, x, v, 58, 18 + j * 6, p.shade)
            for (let i = 0; i < 3; i++) {
                const u = x + r.int(-15, 15)
                pine(a, g, u, v - 11 - 5 * j, r.int(26, 72) + j * 9)
            }
            tuft(g, r, x, v - 12 - j * 6, 14 + j, leaves(a))
        }
    }
    const count = 43
    const scale = (t: number) => 1 / (1 + 7.21 * (1 - t))
    const pt = (t: number, u: number, h = 0): Point => {
        const k = scale(t)
        const sag = 4 * t * (1 - t)
        return [axis + u * k, y + k * (146 + 43 * sag - h)]
    }
    const height = (t: number) => 96 + 19 * (2 * t - 1) ** 2
    const pale = mix(p.stone, p.gold, 0.43)
    const cap = pt(0, 0)
    const far = cap[1]
    g.poly(
        [
            [axis - 16, far + 2],
            [axis - 7, far - 17],
            [axis + 6, far - 19],
            [axis + 16, far + 2]
        ],
        pinewood
    )
    for (let i = 0; i < 6; i++) {
        const w = 4 + i * 1.36,
            t = far - 15 + i * 2.82
        g.rect(axis - w, t, 2 * w, 1.96, mix(p.stone, pinewood, 0.49))
        g.rect(axis - w, t, 2 * w, 0.61, p.lit)
    }
    for (const d of [-1, 1]) {
        for (let i = 0; i < 5; i++) tuft(g, r, axis + d * (10 + i * 3), far - 19 + i * 3, 5, leaves(a), -d)
    }
    for (const d of [-1, 1]) {
        const [u] = pt(0, 82 * d)
        timber(a, g, u - 2, far - 35, 5, 43, pinewood)
        g.line(u - 1, far - 32, u, far - 32, p.glass, 2.41)
        g.line(u, far - 28, u + d * 23, far + 4, wire, 1.49)
        g.line(u, far - 17, u + d * 14, far + 3, pinewood, 0.78)
    }
    timber(a, g, axis - 15, far - 32, 31, 4, pinewood)
    const left: Point[] = [],
        right: Point[] = []
    for (let j = 0; j <= count; j++) {
        left.push(pt(j / count, -81, -5))
        right.push(pt(j / count, 81, -5))
    }
    g.poly([...left, ...right.reverse()], p.ink)
    for (let j = 0; j < count; j++) {
        const t = j / count,
            n = (j + 1) / count,
            s = scale(t)
        const wood = mix(pinewood, p.glass, 0.07 + 0.42 * r.unit())
        const w = r.int(79, 83),
            end = n - 0.00211
        const top = pt(t, -w),
            v = pt(t, w)
        g.poly([top, v, pt(end, w), pt(end, -w)], wood)
        g.line(...top, ...v, mix(wood, p.lit, 0.39), 0.46 + s * 0.56)
        for (let i = 0; i < 9; i++) {
            const tx = t + (end - t) * r.unit(),
                d = r.int(-76, 29)
            g.line(
                ...pt(tx, d),
                ...pt(tx, d + r.int(6, 40)),
                mix(wood, i % 3 ? p.ink : p.glass, r.unit() * 0.48),
                s * r.unit() + 0.19
            )
            if (i === 1) g.oval(...pt(tx, d + 5), s * 4.25, s * 1.44, mix(wood, p.ink, 0.41))
        }
        for (const side of [-1, 1])
            for (const u of [67, 74]) {
                g.oval(...pt((t + end) * 0.5, side * u), 2.04 * s, s * 1.13, p.ink)
                g.oval(...pt((t + end) * 0.5, side * u - 0.47), 1.21 * s, s * 0.62, p.glass)
            }
    }
    for (const d of [-1, 1]) {
        const edge = (t: number, h: number): Point => pt(t, d * (76 + 9 * h), height(t) * h)
        for (let j = 0; j < count; j++) {
            const t = j / count,
                n = (j + 1) / count,
                s = scale(t)
            g.line(...pt(t, d * 74), ...pt(n, d * 74), wire, max(0.47, s * 4.1))
            if (j % 3 === 0) {
                g.line(...edge(t, 0), ...edge(t, 1.07), p.ink, max(0.92, 4.7 * s))
                g.line(...edge(t, 0), ...edge(t, 1.07), p.stone, max(0.39, 2.51 * s))
                const [u, v] = edge(t, 0.88)
                metal(a, g, u - 3.2 * s, v, 7.96 * s, 6.37 * s, p.dark)
                g.oval(u, v, 2.26 * s, 2.42 * s, pale)
            }
            for (const h of [0.35, 0.62, 1]) {
                const w = h === 1 ? 6.51 : 2.21
                g.line(...edge(t, h), ...edge(n, h), p.ink, max(0.83, w * s))
                g.line(...edge(t, h), ...edge(n, h), h === 1 ? pinewood : wire, max(0.56, w * s * 0.67))
                g.line(...edge(t, h), ...edge(n, h), pale, max(0.27, w * s * 0.22))
            }
            if (j > 13) {
                g.line(...edge(t, 0.03), ...edge(n, 0.62), wire, max(0.36, s * 1.14))
                g.line(...edge(t, 0.62), ...edge(n, 0.03), p.stone, max(0.28, s * 0.7))
            }
        }
        const u = axis + 186 * d
        broadleaf(a, g, u, 231, 204, leaves(a), -d * 46)
        hedge(a, g, 248, u - 62, u + 82, 26)
    }
}
