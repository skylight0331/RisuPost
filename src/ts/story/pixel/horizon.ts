import { Artwork, H, W, PI, clip, mix, abs, max, min, sin, round, type Layer, type Palette, Random } from './paints'

export function cloud(
    layer: Layer,
    r: Random,
    x: number,
    y: number,
    w: number,
    h: number,
    light: number,
    body: number,
    low: number
) {
    const count = max(6, round(w / 8))
    const rows = Array.from({ length: count }, (_, i) => {
        const a = i / count
        return [
            x + w * a,
            y - r.int(0, round(h * 0.12)),
            r.int(6, 15),
            max(1, round(h * (0.14 + sin(a * PI) * (0.35 + r.unit() * 0.5))))
        ]
    })
    // Narrow, broken rims catch the sun. Flatten the base instead of
    // repeating a line of circles with a soft gradient.
    for (const [dx, dy, radius, tall] of rows) layer.oval(dx, dy - tall * 0.46, radius, tall * 0.53, light)
    for (const [dx, dy, radius, tall] of rows) layer.oval(dx - 1, dy - tall * 0.43 + 1, radius, tall * 0.48, body)
    layer.span(x - 4, y + 1, w + 3, low)
    for (const [dx, dy, radius, tall] of rows) layer.oval(dx + 2, dy - tall * 0.18 + 1, radius, tall * 0.25, low)
    for (let j = 0; j < w * 0.22; j++)
        layer.span(x + r.int(-14, w - 2), y + r.int(-2, 3), r.int(4, 16), j % 3 ? low : body)
    for (let j = 0; j < w * 0.08; j++) layer.span(x + r.int(-20, w + 3), y + r.int(3, 6), r.int(4, 12), body)
}

export function sky(a: Artwork) {
    const { back: g, p, horizon: y, sunX: sx, scene } = a
    // Weather should never reroll the city blocks, trees or furniture.
    const r = new Random(a.rng.seed)
    const deep = a.is('space', 'ring-planet', 'spaceship', 'moon-base', 'orbital-port', 'nebula', 'void', 'abyss')
    const top = deep ? mix(p.sky, 0x03051a, 0.81) : p.sky
    const mid = deep ? mix(p.air, 0x1b184b, 0.76) : p.air
    const base = deep ? mix(p.horizon, 0x4b2655, 0.58) : p.horizon
    const bodyY =
        min(y - 5, p.y + round((y - 137) * 0.65)) -
        (a.is('lake-pier', 'mountain', 'forest', 'castle', 'camp', 'coast') && p.y > 80 ? 31 : 0)
    g.fade(0, 0, W, y * 0.62, top, mid, 31)
    g.fade(0, y * 0.62, W, y * 0.38 + 1, mid, base, 25)
    g.fade(0, y, W, H - y, base, p.shade, 39)
    const stars = deep || p.stars || a.is('aurora', 'star-camp', 'dream') || scene.weather === 'starfall'
    if (stars) {
        if (!p.obscure || deep) {
            const galactic = a.is('nebula', 'star-camp', 'space', 'dream', 'alien-world', 'aurora')
            if (galactic) {
                for (let i = 0; i < 38; i++) {
                    const x = r.int(80, W + 20)
                    const yy = 125 - x * 0.23 + sin(x / 55) * 22 + r.int(-18, 18)
                    g.glow(x, yy, r.int(20, 60), r.one([0x764eac, 0xe78ab1, 0x347db6]), 0.26, 0.58)
                }
            }
            for (let i = 0; i < (galactic ? 1600 : 420); i++) {
                const x = r.int(0, W - 1),
                    y0 =
                        i < 400
                            ? r.int(2, deep ? H : y - 20)
                            : round(140 - x * 0.23 + sin(x / 55) * 22 + r.int(-22, 22))
                const bright = r.unit()
                const c = mix(g.at(x, y0), r.one([0xffeee1, 0xeaf2ff, 0x86befa]), bright * 0.95)
                g.dot(x, y0, c)
                if (bright > 0.946) {
                    g.glow(x, y0, 6, c, 0.31)
                    if (i % 4 === 0) {
                        g.span(x - 1, y0, 3, mix(g.at(x - 1, y0), c, 0.65))
                        g.rect(x, y0 - 1, 1, 3, c)
                    }
                    g.animate('star', x, y0, r.int(1, 3), c, i)
                }
            }
        }
    }
    if (!deep) {
        const disc = p.night && p.stars ? 11 : 17
        const glow = scene.time === 'sunset' || scene.time === 'sunrise' || scene.time === 'golden'
        if (!p.obscure || scene.weather === 'drizzle') {
            g.glow(sx, bodyY, glow ? 121 : 68, p.sun, glow ? 0.55 : 0.31, 0.76)
            g.glow(sx, bodyY, disc * 2, p.sun, 0.54)
            if (scene.time !== 'predawn' && scene.time !== 'dusk') {
                g.oval(sx, bodyY, disc, disc, p.sun)
                if (p.stars) {
                    const shade = mix(p.sun, p.air, 0.2)
                    g.oval(sx - 5, bodyY, 2, 3, shade)
                    g.oval(sx - 2, bodyY + 5, 3, 2, shade)
                    g.oval(sx + 5, bodyY - 4, 2, 2, shade)
                }
            }
        }
        const heavy = p.obscure && !p.mist
        for (let i = 0; i < (heavy ? 18 : 9); i++) {
            const x = r.int(-60, 520),
                v = i < 5 ? r.int(15, 78) : r.int(64, y - 14)
            const w = r.int(40, 140)
            const height = r.int(3, heavy ? 35 : 18) * (i > 5 ? 0.48 : 1)
            const c = g.at(clip(x, 0, 510), v)
            const body = mix(c, p.night ? p.stone : p.lit, heavy ? 0.64 : 0.42)
            const edge = mix(body, p.sun, p.stars ? 0.16 : heavy ? 0.18 : 0.55)
            const dark = mix(body, p.night ? p.dark : p.fog, heavy ? 0.54 : 0.48)
            cloud(g, r, x, v, w, height, edge, body, dark)
        }
        for (let i = 0; i < 53; i++) {
            const x = r.int(0, W - 8),
                v = r.int(65, y - 2)
            g.span(x, v, r.int(2, 39), mix(g.at(x, v), p.sun, r.unit() * (p.stars ? 0.09 : 0.35)))
        }
        if (!p.night && !p.obscure) g.animate('bird', r.int(110, 350), r.int(32, 75), r.int(2, 5), p.shade)
        g.animate('cloud', 0, 38, 85, p.lit)
    }
    if (a.is('aurora', 'tundra') || a.scene.weather === 'aurora') {
        for (let x = 0; x < W; x++) {
            const top = 56 + sin(x / 85) * 28 + sin(x / 32) * 8 + sin(x / 16) * 2
            const k = 20 + sin(x / 40) * 8 + sin(x / 85) * 10 + r.int(0, 10)
            const green = mix(0x5b81dd, 0x63f4af, 0.52 + 0.48 * sin(x / 50))
            for (let j = 0; j < k; j++) g.shade(x, top - j, mix(green, 0x8a54b0, j / k), 0.54 * (1 - j / k))
        }
    }
}

export function ridge(
    g: Layer,
    r: Random,
    base: number,
    height: number,
    col: number,
    light: number,
    steps = 5,
    icy = false
) {
    const ys = Array.from(
        { length: 9 },
        (_, i) => base - height * ((i % 2 ? 0.34 : 0.06) + r.unit() * (i % 2 ? 0.66 : 0.42))
    )
    for (let i = 0; i < steps - 2; i++) {
        const size = height * (0.33 / (1 + i * i * 0.76))
        for (let j = ys.length - 1; j > 0; j--)
            ys.splice(j, 0, clip((ys[j] + ys[j - 1]) / 2 + (r.unit() - 0.54) * size, base - height, base - 1))
    }
    const d = W / (ys.length - 1)
    for (let i = 1; i < ys.length; i++) {
        const y = ys[i - 1],
            y1 = ys[i],
            x = (i - 1) * d
        let shift = 0
        for (let j = 0; j < d; j++) {
            shift = clip(shift * 0.66 + (r.unit() - 0.5) * 2, -2, 2)
            const xx = round(x + j),
                yy = round(y + ((y1 - y) * j) / d + shift)
            const lit = mix(col, light, clip((y - y1) / max(5, d * 2), 0.04, 0.47))
            g.rect(xx, yy, 1, base - yy + 2, col)
            g.rect(xx, yy, 1, round((base - yy) * (0.29 + sin(xx / 8) * 0.18)), lit)
            if (icy && base - yy > height * 0.47) {
                const ice = round((base - yy - height * 0.47) * (0.54 + 0.22 * sin(xx / 3)) + r.int(0, 2))
                g.rect(xx, yy, 1, ice, mix(lit, light, y > y1 ? 0.84 : 0.53))
            }
            if (y1 > y || r.unit() > 0.82) g.rect(xx, yy, 1, r.int(1, 3), mix(lit, light, 0.32))
        }
    }
}
export function hills(a: Artwork, strength = 1, icy = false) {
    const { back: g, rng: r, p, horizon: y } = a
    ridge(g, r, y + 2, round(64 * strength), mix(p.fog, p.horizon, 0.28), p.sun, 5, icy)
    ridge(g, r, y + 4, round(53 * strength), mix(p.fog, p.shade, 0.29), icy ? p.sun : p.lit, 6, icy)
    ridge(g, r, y + 6, round(25 * strength), mix(p.fog, p.dark, 0.57), p.stone, 7)
}
export function water(a: Artwork, y = a.horizon, shade?: number, stop = H) {
    const { back: g, p, rng: r, sunX: sx } = a
    const depth = stop - y
    const waterColor = shade || mix(p.dark, p.light > 0.55 ? 0x1284a5 : 0x2e4e86, 0.45)
    for (let j = 0; j < depth; j++) {
        const srcY = round(y - 1 - j * 0.87)
        const plane = j / depth
        const displacement = 1 + round(plane * 5)
        for (let x = 0; x < W;) {
            const v = r.int(2, 4 + displacement * 2)
            const offset = r.int(-displacement, displacement)
            const reflected = g.at(clip(x + offset * 3, 0, W - 1), clip(srcY + offset, 0, y - 1))
            const c = mix(reflected || p.fog, waterColor, 0.29 + 0.56 * plane + r.unit() * 0.12)
            g.span(x, y + j, v, c)
            x += v
        }
    }
    for (let i = 0; i < 1250; i++) {
        const x = r.int(0, W),
            v = r.int(y + 1, stop)
        const alpha = r.unit()
        const n = r.int(1, 5 + round((v - y) / 18))
        const path = abs(x - sx) < (v - y) * 0.22 + r.int(1, 23) && !p.obscure
        const light = r.unit() > 0.3 ? p.glass : p.dark
        const c = mix(g.at(x, v), path ? p.sun : light, path ? alpha : alpha * 0.32)
        g.span(x, v, n, c)
    }
    g.span(0, y, W, mix(waterColor, p.fog, 0.6))
    a.surface = g.pixels.slice(y * W, stop * W)
    g.animate('water', sx, y, depth, p.sun, W)
}

export function distantTown(g: Layer, p: Palette, r: Random, y: number, from = 0, to = W) {
    for (let x = from; x < to;) {
        const w = r.int(6, 16),
            h = r.int(3, 11)
        const c = mix(p.shade, p.stone, r.unit())
        g.rect(x, y - h, w, h, c)
        g.poly(
            [
                [x - 2, y - h],
                [x + w * 0.54, y - h - 5],
                [x + w + 2, y - h]
            ],
            p.dark
        )
        for (let k = 2; k < w - 1; k += 4) {
            const hot = r.unit() > 0.3 && p.night
            g.rect(x + k, y - h + 1, 2, 2, hot ? p.gold : p.glass)
            if (hot && r.unit() > 0.93) g.animate('light', x + k, y - h + 1, 2, p.gold)
        }
        x += w + r.int(-1, 4)
    }
}
