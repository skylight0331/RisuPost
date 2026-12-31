import { Artwork, W, H, mix, sin, cos, PI, max, clip, round, type Layer, type Point, Random } from './paints'

export function leaves(a: Artwork, accent?: number) {
    const { p } = a
    const hue =
        accent ||
        (a.is('sakura', 'lotus', 'dream', 'cloud-ocean')
            ? 0xee82a1
            : a.is('autumn', 'red-maple', 'vineyard', 'rose-maze')
              ? 0xc64842
              : a.is('winter-pine', 'glacier', 'tundra', 'aurora', 'citadel', 'ice-cave') || p.cold
                ? 0x87aabe
                : a.is('dark-forest', 'mushroom', 'swamp', 'apocalypse')
                  ? 0x267164
                  : 0x43825d)
    const base = mix(p.dark, hue, 0.32 + 0.42 * p.light)
    const dark = mix(p.ink, base, 0.42)
    const bright = mix(base, p.sun, 0.18 + 0.19 * p.light)
    return [p.ink, dark, base, bright, mix(bright, p.sun, 0.49)]
}

export function tuft(g: Layer, r: Random, x: number, y: number, size: number, palette: number[], side = 1) {
    const [ink, dark, base, light, rim] = palette
    const h = size * 0.67
    g.oval(x, y, size * 0.77, h, dark)
    const n = round(size * 1.55)
    for (let i = 0; i < n; i++) {
        const rad = r.unit() * size,
            b = r.unit() * PI * 2
        const dx = cos(b) * rad,
            dy = sin(b) * rad * 0.72
        const lightness = side * dx * 0.25 - dy + r.int(-3, 3)
        const col = lightness > size * 0.36 ? base : lightness > 0 ? dark : ink
        const w = round(size * (0.12 + r.unit() * 0.25)) + 1
        g.oval(x + dx, y + dy, w, max(1, w * 0.67), col)
        if (lightness > size * 0.35) g.span(x + dx - w * 0.37, y + dy - w * 0.67, w * 0.9, light)
    }
    for (let j = 0; j < size * 3; j++) {
        const dx = r.int(-round(size), round(size)),
            dy = r.int(-round(h), round(h))
        const lightness = side * dx * 0.25 - dy
        const col = lightness > size * 0.42 ? (r.unit() > 0.78 ? rim : light) : lightness > 0 ? base : dark
        g.span(x + dx, y + dy, r.int(1, 3), col)
        if (j % 2) g.dot(x + dx - 1, y + dy + 1, col)
    }
}

export function broadleaf(a: Artwork, g: Layer, x: number, y: number, h: number, palette = leaves(a), lean = 0) {
    const { rng: r, p } = a
    const width = max(2, round(h * 0.063)),
        side = x < a.sunX ? 1 : -1
    const xx = x + lean,
        top = y - h
    const shadow = mix(p.ink, 0x3b1d2b, 0.22)
    const bark = mix(shadow, p.lit, 0.28)
    g.poly(
        [
            [x - width, y],
            [x - width * 0.28, y - h * 0.36],
            [xx - width * 0.25, top + 8],
            [xx + width * 0.37, top + 5],
            [x + width * 0.72, y - 8],
            [x + width * 1.25, y]
        ],
        shadow
    )
    for (let i = 0; i < round(h * 0.085); i++) {
        const point = x + r.int(-width, width)
        g.line(x, y - 3, point + width * r.int(-2, 2), y + r.int(-2, 2), i % 2 ? shadow : bark)
    }
    g.line(x + side * width * 0.54, y - 1, xx + side * width * 0.35, top + 9, bark)
    const n = clip(round(h * 0.13), 5, 14),
        radius = h * 0.19
    const points: [number, number, number][] = []
    for (let i = 0; i < n; i++) {
        const dx = (i % 2 === 1 ? -1 : 1) * h * (0.07 + r.unit() * 0.35),
            by = y - h * (0.45 + (i / n) * 0.41)
        const origin = x + ((xx - x) * (y - by)) / h
        const ex = origin + dx,
            ey = by - h * (0.09 + r.unit() * 0.2)
        const joint = by + (ey - by) * 0.35
        g.line(origin, by + 5, origin + dx * 0.65, joint, shadow, max(1, round(width * 0.55)))
        g.line(origin + dx * 0.65, joint, ex, ey, shadow, max(1, round(width * 0.31)))
        g.line(origin + dx * 0.65, joint, origin + dx * 0.54, ey + 3, shadow)
        g.line(origin + dx * 0.31, by, origin + dx * 0.65, joint, bark)
        points.push([ex, ey, radius * (0.7 + 0.55 * r.unit())])
    }
    for (const [x1, y1, rad] of points) tuft(g, r, x1, y1, rad, palette, side)
    tuft(g, r, xx, top, radius, palette, side)
    if (h > 55) g.animate('wind', xx, top, h * 0.42, palette[3])
}

export function pine(a: Artwork, g: Layer, x: number, y: number, h: number, accent = 0, icy = false) {
    if (g.outside(x, h * 0.51 + 3)) return
    const { p } = a,
        snow = icy || p.cold || a.is('winter-pine', 'aurora', 'tundra', 'glacier')
    const base = accent || mix(p.dark, 0x113c38, 0.27)
    const lit = mix(base, snow ? p.glass : p.lit, snow ? 0.73 : 0.27)
    const top = y - h
    if (h <= 22) {
        g.line(x, top, x, y, base, max(0.41, h * 0.058))
        for (let i = 0; i < 5; i++) {
            const t = i / 5,
                w = h * (0.073 + t * 0.183),
                v = top + h * (t * 0.76 + 0.25)
            g.poly(
                [
                    [x, v - h * 0.29],
                    [x - w, v + 0.37],
                    [x - 0.18 * w, v - 0.13 * h],
                    [x + w, v + 1]
                ],
                base
            )
            const side = x < a.sunX ? 1 : -1
            g.line(x, v - h * 0.16, x + w * 0.79 * side, v, mix(base, lit, 0.57), 0.57)
        }
        return
    }
    const cone = new Random((round(x * 959.3) ^ round(h * 457.3) ^ round(y * 113)) | 1)
    const shade = mix(base, p.ink, 0.44)
    const width = h * (0.157 + cone.unit() * 0.1)
    const lean = cone.unit() * h * 0.061 - h * 0.032
    const trunk = h * 0.028
    const axis = (t: number) => x + lean * (1 - t)
    g.line(x - trunk * 0.5, y, axis(0), top, shade, trunk)
    g.line(x - trunk * 0.5, y, axis(0), top, mix(base, p.stone, 0.31), trunk * 0.31)
    const steps = h > 80 ? 12 : h > 44 ? 8 : 6
    const side = x < a.sunX ? 1 : -1
    for (let n = steps; n > 0; n--) {
        const t = n / steps,
            q = (n - 1) / steps
        const w = width * (0.21 + 0.91 * t) * (cone.unit() * 0.25 + 0.84)
        const v = top + h * (0.1 + 0.82 * t),
            u = axis(t)
        const start = top + h * (0.038 + 0.79 * q)
        const peak: Point = [axis(q), start]
        for (const d of [-1, 1]) {
            const len = w * (0.79 + cone.unit() * 0.31)
            const tip: Point = [u + len * d, v + 0.04 * h * cone.unit()]
            const tone = mix(
                base,
                d === side ? p.lit : p.ink,
                d === side ? 0.05 + 0.1 * cone.unit() : 0.07 + 0.19 * cone.unit()
            )
            g.poly([peak, tip, [u + d * len * 0.48, v], [u + d * len * 0.15, v - 0.02 * h], [u, v + 0.036 * h]], tone)
            const count = max(2, round(len / 3.1))
            for (let j = 0; j < count; j++) {
                const k = (j + 0.5) / count,
                    dx = len * d * k
                const xx = u + dx,
                    y0 = v - h * 0.04 * (1 - k) + h * (0.017 * cone.unit() - 0.011)
                const branch = h * (0.016 + 0.024 * cone.unit())
                g.poly(
                    [
                        [xx - d * branch * 0.61, y0 - 0.041 * h],
                        [xx + branch * d * 0.87, y0 + branch],
                        [xx - d * branch * 0.43, y0 + 0.16 * branch]
                    ],
                    j % 2 ? tone : shade
                )
                g.line(
                    xx - d * branch * 0.3,
                    y0 - 0.026 * h,
                    xx + d * branch * 0.45,
                    y0 + 0.011 * h,
                    d === side ? lit : tone,
                    0.61
                )
                if (snow) {
                    const cover = cone.unit() * 0.36 + 0.5,
                        c = mix(lit, p.sun, d === side ? 0.13 + 0.27 * cone.unit() : 0.08)
                    const x0 = xx - branch * 0.23,
                        y1 = y0 - branch * 0.79
                    g.oval(x0, y1, branch * 0.89, branch * cover * 0.84, c)
                    g.oval(x0 + branch * 0.47, y1 + 0.21 * branch, branch * 0.63, branch * 0.36, c)
                    g.line(
                        x0 - branch * 0.41,
                        y1 - cover * branch,
                        x0 + branch * 0.33,
                        y1 - cover * branch,
                        mix(c, p.sun, 0.17),
                        0.62
                    )
                }
            }
            if (!snow && d === side)
                g.line(...peak, u + d * len * 0.74, v - h * 0.046, mix(tone, p.fog, 0.32), max(0.68, h * 0.006))
        }
    }
    for (let j = 0; j < 6; j++) {
        const k = (j + 1) / 6,
            v = top + h * k * 0.19,
            u = x + lean * (1 - k * 0.19)
        for (const d of [-1, 1]) {
            const tip = u + d * h * k * 0.069
            g.line(u, v - h * 0.048, tip, v + h * 0.017, base, 0.87 + h * 0.009)
            if (j % 2 || d === side) g.line(u, v - h * 0.053, tip, v, lit, 0.61 + h * (snow ? 0.015 : 0.006))
        }
    }
}
export function palm(a: Artwork, g: Layer, x: number, y: number, h: number) {
    const { p, rng: r } = a
    const top = y - h,
        bend = h * (x < W / 2 ? 1 : -1) * (h > 100 ? 0.1 + 0.19 * r.unit() : 0.46 * sin(x * 0.51) + 0.067),
        u = x + bend
    const c = leaves(a, 0x138568),
        trunk = mix(p.shade, 0x925033, p.light * 0.46)
    const rings = max(9, round(h * 0.26))
    const point = (t: number, d: number): Point => [x + bend * t * t + d * h * (0.043 - 0.022 * t), y - t * h]
    for (let i = 0; i < rings; i++) {
        const t = i / rings,
            n = t + 1 / rings
        g.poly([point(t, -1), point(t, 1), point(n, 0.93), point(n, -0.93)], mix(trunk, p.ink, r.unit() * 0.36 + 0.1))
        g.poly([point(t, 0.26), point(t, 1), point(n, 0.93), point(n, 0.16)], mix(trunk, p.ink, 0.7))
        g.line(...point(t, -1), ...point(n, -0.97), mix(trunk, p.gold, 0.41), max(0.41, h * 0.007))
        g.line(...point(n, -1), ...point(n, 1), p.dark, max(0.46, h * 0.0085))
        g.line(...point(t + 0.018, -0.74), ...point(t + 0.018, -0.02), mix(trunk, p.lit, 0.46), 0.62)
    }
    for (let i = 0; i < 12; i++) {
        const sign = i % 2 ? 1 : -1,
            w = h * (0.11 + r.unit() * 0.14 + 0.021 * i)
        const lift = h * (0.044 + r.unit() * 0.083),
            slope = h * (i - 6) * 0.027
        const spine = (d: number): Point => [u + sign * d * w, top - 4 * d * (1 - d) * lift + d * slope]
        const body = i % 3 ? c[2] : c[1],
            bright = mix(body, c[3], 0.31 + r.unit() * 0.51)
        for (let j = 0; j < 22; j++) {
            const t = j / 22,
                n = (j + 1) / 22
            const [x0, y0] = spine(t),
                [x1, y1] = spine(n)
            const len = h * (0.025 + 0.071 * sin(t * PI)) * (0.61 + 0.53 * r.unit()) * (1 - t * 0.52)
            if (j !== 0) {
                g.poly(
                    [
                        [x0, y0],
                        [x1, y1],
                        [x0 + sign * len * 0.72, y0 + len],
                        [x0 + sign * len * 0.24, y0 + len * 0.61]
                    ],
                    body
                )
                g.line(x0, y0, x0 + sign * len * 0.51, y0 + len * 0.83, i % 3 ? c[1] : c[0], max(0.29, h * 0.005))
                g.line(x0, y0, x0 + sign * len * 0.86, y0 + len * 0.52, bright, max(0.37, h * 0.0047))
            }
            g.line(x0, y0, x1, y1, bright, max(0.4, h * 0.005))
        }
    }
    for (let i = 0; i < 3; i++)
        g.oval(
            u + h * (i - 1) * 0.032,
            top + h * (0.015 + 0.029 * (i % 2)),
            h * 0.023,
            h * 0.034,
            mix(trunk, p.ink, 0.58)
        )
}
export function blades(g: Layer, r: Random, x: number, y: number, h: number, palette: number[], lean: number) {
    const count = h > 8 ? 6 : h > 4 ? 4 : 2
    for (let i = 0; i < count; i++) {
        const dx = (r.unit() - 0.53) * h * 0.61
        const top = y - h * (0.39 + r.unit() * 0.66)
        const tip = dx * 0.97 + lean * h * (0.24 + 0.17 * r.unit())
        const w = max(0.38, h * (0.061 + 0.126 * r.unit()))
        const c = i % 3 === 0 ? palette[1] : r.unit() > 0.53 ? palette[2] : palette[3]
        if (h > 4.6) {
            g.poly(
                [
                    [x + dx, y],
                    [x + dx + tip * 0.23, top * 0.49 + y * 0.51],
                    [x + dx + tip, top],
                    [x + dx + w + tip * 0.18, top * 0.49 + y * 0.51],
                    [x + dx + w, y]
                ],
                c
            )
            if (h > 8 && i < 3) g.line(x + dx + tip * 0.33, top * 0.63 + y * 0.37, x + dx + tip, top, palette[4], 0.46)
        } else g.line(x + dx, y, x + dx + tip, top, c, w)
    }
}
export function lawn(a: Artwork, g: Layer, y: number, flowers = 0, h = H - y, palette = leaves(a)) {
    const { p } = a
    const r = new Random((a.rng.seed ^ 0x3b8671) | 1)
    const [ink, dark, base, light, rim] = palette
    const sun = mix(light, p.lit, 0.22)
    g.fade(0, y, W, h, mix(base, sun, 0.53), mix(dark, base, 0.29), 28)
    // Broad, wind-shaped patches first. Clusters of blades become
    // distinct only in the foreground and lean in the direction of wind.
    for (let i = 0; i < h * 6.5; i++) {
        const x = r.int(-18, W + 12),
            t = r.unit(),
            v = y + h * t
        const w = (0.57 + t) * r.int(4, 24),
            l = 0.52 + t * 3.7 * r.unit()
        const col = mix(base, r.one([dark, light, sun]), 0.21 + r.unit() * 0.47)
        g.poly(
            [
                [x - w, v],
                [x - w * 0.38, v - l],
                [x + w * 0.96, v - l * 0.62],
                [x + w * 0.4, v + l * 0.7],
                [x - 0.42 * w, v + l * 0.47]
            ],
            mix(col, dark, t * 0.43)
        )
    }
    for (let i = 0; i < h * 11; i++) {
        const x = r.int(-3, W + 3),
            t = r.unit(),
            v = y + h * t
        const col = mix(base, r.one([light, rim, ink, dark]), r.unit() * 0.56)
        g.rect(x, v, 0.6 + r.unit() * (0.8 + 3.7 * t), 0.26 + 0.62 * t, col)
    }
    for (let i = 0; i < h * 9; i++) {
        const t = i / (h * 9),
            x = r.int(0, W),
            v = y + h * t
        const z = 0.65 + 7.83 * t ** 1.47
        const size = z * (0.44 + r.unit() * 0.87)
        const lean = sin(x * 0.027 + t * 6) * 0.73 + sin(x * 0.17) * 0.23
        const palette1 =
            r.unit() > 0.28 ? [ink, dark, base, mix(base, light, 0.51), light] : [ink, base, light, sun, rim]
        blades(g, r, x, v, size, palette1, lean)
        if (flowers && r.unit() > 0.68) {
            const bloom = mix(flowers, r.unit() > 0.6 ? ink : p.sun, r.unit() * 0.54)
            const u = x + lean * size * 0.42,
                w = 0.41 + size * 0.19
            g.line(x, v, u, v - size, base, 0.57)
            g.oval(u, v - size, w, w * 0.72, bloom)
            g.oval(u - w * 0.28, v - size - w * 0.31, w * 0.42, w * 0.29, mix(bloom, p.sun, 0.48))
        }
    }
}
export function hedge(a: Artwork, g: Layer, y: number, from: number, to: number, size: number, accent?: number) {
    const r = a.rng,
        c = leaves(a, accent)
    for (let x = from; x < to; x += size * 0.92)
        tuft(g, r, x, y + r.int(-4, 4), size * (0.6 + r.unit() * 0.6), c, x < a.sunX ? 1 : -1)
}
export function path(a: Artwork, g: Layer, x: number, y: number, w: number, dx = 0) {
    const { p } = a,
        r = new Random((a.rng.seed ^ 0x2e4921) | 1)
    const earth = a.is('farm', 'windmill', 'vineyard', 'highlands', 'meadow', 'wind-farm')
    const dark = earth ? mix(p.shade, 0xa96e45, p.light * 0.63) : mix(p.ink, p.stone, 0.53)
    const sun = earth ? mix(p.stone, p.gold, 0.67) : mix(p.fog, p.gold, 0.38)
    const colors = leaves(a)
    let lastL = x,
        lastR = x
    for (let v = y; v < H; v++) {
        const f = (v - y) / (H - y),
            t = f * f * 0.67 + f * 0.33
        const centre = x + dx * t + sin(f * 7) * w * 0.21
        const width = max(1, w * t)
        const l = centre - width + r.unit() * 3,
            u = centre + width + r.unit() * 3
        const c = mix(sun, dark, t * 0.87)
        g.span(l - 1, v, u - l + 1, mix(c, p.shade, r.unit() * 0.1))
        for (const d of [-1, 1]) {
            const edge = d < 0 ? l : u,
                prev = d < 0 ? lastL : lastR
            g.line(prev, v - 1, edge, v, mix(c, p.shade, 0.53), 0.87 + f * 2)
            g.span(
                centre + d * width * 0.5 - width * 0.16,
                v,
                r.unit() * width * 0.39,
                mix(c, d === -1 ? p.lit : p.shade, 0.145)
            )
        }
        for (let j = 0; j < 3 + f * 4; j++) {
            const u = centre + (r.unit() - 0.5) * width * 1.92
            const l = 0.51 + r.unit() * 8 * t,
                shade = mix(c, j % 2 ? p.ink : p.lit, 0.12 + r.unit() * 0.22)
            g.line(u, v, u + l, v - 0.48 * r.unit(), shade, 0.47 + f * r.unit())
            if (f > 0.42 && r.unit() < 0.11) {
                g.oval(u, v, l * 0.64, 0.93 * t, mix(c, p.dark, 0.51))
                g.oval(u - 0.34, v - 0.49, l * 0.43, 0.71 * t, mix(c, p.lit, 0.41))
            }
        }
        if (f > 0.03)
            for (const d of [-1, 1]) {
                const e = (d < 0 ? l : u) + d * (0.4 + r.unit() * 3.21)
                if (r.unit() < 0.81) blades(g, r, e, v, (0.68 + f * 6) * r.unit() + 0.62, colors, -d * 0.49)
            }
        lastL = l
        lastR = u
    }
}
export function rail(a: Artwork, g: Layer, y: number, from = 0, to = W, light = a.p.stone, chain = false) {
    const { p } = a
    g.rect(from, y, to - from, 4, p.ink)
    g.span(from, y, to - from, light)
    if (!chain) g.rect(from, y + 17, to - from, 2, p.dark)
    for (let x = from; x < to; x += chain ? 44 : 18) {
        if (chain) for (let j = 0; j < 44; j++) g.dot(x + j, y + 5 + sin((j * PI) / 44) * 9, p.ink)
        g.rect(x, y, 3, 36, p.ink)
        g.rect(x, y + 2, 1, 30, p.shade)
        if ((x - from) % 72 === 0) {
            g.rect(x - 2, y - 4, 7, 41, p.ink)
            g.span(x - 2, y - 4, 7, light)
        }
    }
}

export function flame(g: Layer, x: number, y: number, power = 1) {
    g.oval(x, y, 12 * power, 3 * power, 0x382332)
    for (let i = -2; i <= 2; i++)
        g.line(
            x + 2 * i * power,
            y,
            x + i * power,
            y - (6 + (i % 2) * 4) * power,
            i % 2 ? 0xff793e : 0xffc66b,
            max(1, round(power * 2))
        )
    g.glow(x, y - 5, 32 * power, 0xfa642b, 0.6)
    g.animate('fire', x, y, 13 * power, 0xffc860)
}
export function post(a: Artwork, g: Layer, x: number, y: number, h = 64) {
    const { p } = a
    g.rect(x - 2, y - h, 4, h, p.ink)
    g.rect(x - 4, y - 14, 8, 14, p.ink)
    g.rect(x - 1, y - h, 1, h, p.stone)
    const top = y - h
    g.rect(x - 6, top - 12, 13, 14, p.ink)
    g.poly(
        [
            [x - 9, top - 11],
            [x, top - 19],
            [x + 9, top - 11]
        ],
        p.ink
    )
    g.rect(x - 4, top - 10, 9, 9, p.night ? p.sun : p.glass)
    g.rect(x - 1, top - 10, 1, 9, p.stone)
    if (p.night) {
        g.glow(x, top - 5, 31, p.gold, 0.38)
        g.glow(x, y, 39, p.gold, 0.35, 0.22)
        g.animate('light', x, top - 6, 6, p.gold)
    }
}
