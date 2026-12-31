import { View } from './perspective'
import { Artwork, Layer, H, W, max, min, round, floor, sin, abs, PI, cos, mix } from './paints'
import { ashlar, cast, lip, plaster, timber } from './surface'
import { cityView } from './urban'
import { hills, water } from './horizon'
import { broadleaf, pine, leaves } from './grove'

export function interior(a: Artwork) {
    const { p } = a
    const clinic = a.is(
        'clinic',
        'hospital',
        'infirmary',
        'office',
        'lab',
        'bathroom',
        'pool',
        'laundromat',
        'gym',
        'train-hall'
    )
    const ochre = a.is(
        'tavern',
        'inn-east',
        'bar',
        'ramen',
        'jazz',
        'guild',
        'shop',
        'restaurant',
        'tea-garden',
        'bakery-inside',
        'library',
        'bookstore',
        'attic'
    )
    const wall = mix(p.shade, clinic ? 0xb1d3c9 : ochre ? 0xad6947 : 0xc39378, 0.18 + p.light * 0.55)
    const wood = mix(p.ink, clinic ? 0x506d79 : 0x8a4a39, 0.38 + p.light * 0.4)
    const dark = mix(p.ink, wood, 0.42)
    const edge = mix(wood, p.hot, 0.29 + p.light * 0.22)
    const paper = mix(p.glass, 0xffefce, 0.35 + p.light * 0.23)
    const cloth = mix(p.shade, clinic ? 0x428d97 : 0x6f536e, 0.48 + p.light * 0.23)
    const glow = clinic ? 0xb0e8e8 : 0xffba72
    return { wall, wood, dark, edge, paper, cloth, glow, clinic }
}
export function outside(a: Artwork, style: 'city' | 'woods' | 'valley' | 'water' = 'city') {
    const { p, back: g, rng: r } = a
    a.indoor = true
    if (style === 'city') {
        cityView(a, 151)
    } else {
        hills(a, style === 'valley' ? 1.3 : 0.86, style === 'valley')
        if (style === 'woods' || style === 'valley') {
            for (let i = 0; i < 57; i++) pine(a, g, r.int(0, W), r.int(147, 171), r.int(17, 62))
            for (let j = 0; j < 6; j++) broadleaf(a, g, j * 102 + 14, 174, r.int(58, 128), leaves(a))
        } else water(a, 137)
    }
    g.glow(a.sunX, p.y, 138, p.sun, p.night ? 0.041 : 0.21)
}

type Floor = 'wood' | 'tile' | 'carpet' | 'stone'
export function floorboards(a: Artwork, y: number, mode: Floor = 'wood', cx = a.view.x) {
    const { p, front: g, rng: r, view } = a
    const { wood, edge, paper, wall } = interior(a)
    const floorColor =
        mode === 'wood'
            ? wood
            : mode === 'carpet'
              ? mix(p.shade, 0x7a3040, 0.63)
              : mode === 'tile'
                ? mix(wall, paper, 0.22)
                : p.stone
    const rim = mix(floorColor, paper, 0.32),
        shadow = mix(floorColor, p.ink, 0.71)
    const planks = mode === 'wood',
        tileScale = min(1, (y - view.y) / 64),
        step = (mode === 'stone' ? 36 : planks ? 13 : 24) * tileScale
    const length = planks ? 92 * tileScale : step
    const unit = step / Math.max(1, (y - view.y) / (view.base - view.y))
    // Recover depth per scanline. Both grain and the staggered butt joints
    // of each board shrink at the same rate as the furniture on it.
    let last = -1
    for (let v = y; v < H; v++) {
        const s = (v - view.y) / max(1, y - view.y),
            z = view.depth(s)
        const row = floor(z / unit)
        const low = mix(floorColor, p.ink, 0.13 + 0.26 * ((v - y) / (H - y)) ** 2)
        const span = s * length
        const u = cx + span * (planks ? (row % 3) / 3 : 0)
        for (let j = -Math.ceil(u / span); j * span + u < W; j++) {
            const x = round(u + j * span),
                end = round(u + (j + 1) * span)
            let n = Math.imul(j + 215, 598651) ^ Math.imul(row + 9, 357547)
            n ^= n >>> 7
            const grain = planks ? ((n + floor(3 * z)) % 7) * 0.013 : 0
            const c = mix(low, planks ? edge : paper, ((n & 15) / 15) * (planks ? 0.27 : 0.13) + grain)
            g.span(x, v, end - x, mode === 'carpet' ? low : c)
            if (mode !== 'carpet') {
                g.dot(x, v, shadow)
                if (s > 1.45) g.dot(x + 1, v, rim)
                if (row !== last && v - y > 1) {
                    g.span(x, v, end - x, shadow)
                    if (v - y > 17 || !planks) g.span(x + 1, v - 1, end - x - 2, mix(c, rim, 0.52))
                }
            }
        }
        last = row
    }
    g.flecks(r, 0, y, W, H - y, round((H - y) * 13), planks ? edge : p.glass, 0.17, planks ? 11 : 4)
    lip(a, g, 0, y, W, 13, 0.51)
}

export function roomShell(
    a: Artwork,
    opts: {
        floor?: Floor
        height?: number
        side?: number
        roof?: number
        wall?: number
        outside?: 'city' | 'valley' | 'woods' | 'water'
        brick?: boolean
        view?: View
        left?: number
        right?: number
    } = {}
) {
    const { front: g, p, rng: r } = a
    const { wall, wood, dark, edge, clinic } = interior(a)
    const v = opts.view?.base ?? opts.height ?? 176,
        s = opts.side ?? 59,
        t = opts.roof ?? 21
    const eye = (a.view = opts.view ?? new View(256, Math.min(99, v - 34), v))
    const l = opts.left ?? s,
        rgt = opts.right ?? W - s
    const surface = opts.wall ?? wall
    outside(a, opts.outside)
    if (opts.brick) ashlar(g, 0, t, W, v - t, surface, mix(surface, p.ink, 0.42), p.lit, 7)
    else plaster(a, g, 0, t, W, v - t, surface)
    floorboards(a, v, opts.floor ?? (clinic ? 'tile' : 'wood'))
    g.fade(0, 0, W, t + 1, mix(surface, p.ink, 0.72), mix(surface, p.ink, 0.31), 9)
    for (const d of [-1, 1]) {
        const u = d < 0 ? l : rgt,
            edgeX = d < 0 ? 0 : W
        const scale = (eye.x - edgeX) / (eye.x - u)
        for (let k = 0; k <= abs(u - edgeX); k++) {
            const f = k / max(1, abs(u - edgeX)),
                sc = 1 + (scale - 1) * f
            const y1 = eye.v(t, sc),
                y2 = eye.v(v, sc)
            const c = mix(surface, d < 0 ? p.ink : dark, 0.29 + 0.43 * f)
            g.rect(u + d * k, y1, 1, y2 - y1, c)
            if (floor(eye.depth(sc)) % 32 === 0) g.rect(u + d * k, y1, 1, y2 - y1, mix(c, p.ink, 0.21))
            g.rect(u + d * k, y2 - 7 * sc, 1, 6 * sc, dark)
            g.dot(u + d * k, y2 - 7 * sc, edge)
        }
        g.line(u, t, edgeX, eye.v(t, scale), dark, 3)
        g.line(u, v, edgeX, eye.v(v, scale), dark, 2)
        g.rect(u, t, 3, v - t, dark)
        g.rect(u + 1, t, 1, v - t, edge)
    }
    if (t) {
        timber(a, g, l, t - 3, rgt - l, 7, wood)
        lip(a, g, l, t + 4, rgt - l, 12)
        const sc = eye.y / (eye.y - t)
        for (let u = l + 41; u < rgt; u += 56) g.line(u, t - 3, eye.u(u, sc), 0, dark, 2)
        for (let z = 41; z < eye.depth(sc); z += 41) {
            const k = eye.scale(z)
            g.span(eye.u(l, k), eye.v(t, k), (rgt - l) * k, dark)
        }
    }
    timber(a, g, l - 1, v - 8, rgt - l + 2, 9, dark)
    g.span(l, v - 7, rgt - l, edge)
    g.flecks(r, 0, 4, W, t + 6, 74, p.glass, 0.14, 16)
    return { v, s, t }
}

export function lightPatch(a: Artwork, x: number, y: number, w: number, h: number, bars = 3, strength = 1) {
    const { p, front: g } = a
    const direct = p.light * (p.obscure ? 0.18 : 1)
    const dir = x < 256 ? 1 : -1
    const c = p.night ? p.lit : p.sun
    for (let j = 0; j < h; j++) {
        const f = j / h,
            sc = 1 + 0.51 * f
        const left = x + dir * f * 73 - ((sc - 1) * w) / 2
        const stop = round(sc * w)
        const opacity = (0.18 + 0.29 * direct) * strength * (1 - f * 0.67)
        for (let k = 0; k < stop; k++) {
            const mullion = ((k / stop) * bars) % 1 < 0.054 || j === round(h * 0.45)
            if (!mullion) g.shade(left + k, y + j, c, opacity)
        }
    }
}

export function windowBay(
    a: Artwork,
    x: number,
    y: number,
    w: number,
    h: number,
    n = 3,
    curtain = false,
    blinds = false,
    wooden = true
) {
    const { p, front: g } = a
    const { wood, edge, dark, cloth, paper } = interior(a)
    const frame = wooden ? wood : p.shade,
        rim = wooden ? edge : p.glass
    g.rect(x - 8, y - 9, w + 16, h + 22, p.ink)
    g.rect(x - 6, y - 7, w + 11, h + 13, frame)
    g.rect(x - 3, y - 3, w + 6, h + 6, dark)
    g.rect(x, y, w, h, 0)
    const bay = w / n
    const mid = y + round(h * 0.31)
    const b = a.back
    for (let j = 0; j < n; j++) {
        const u = x + j * bay
        const c = mix(p.sky, p.glass, 0.17)
        for (let col = 3; col < bay; col++) {
            for (let k = 0; k < h; k++) {
                const alpha = (col < 9 ? 0.13 : 0.063) + ((col + k * 0.42) % 59 < 7 ? 0.097 : 0)
                b.shade(u + col, y + k, c, alpha)
            }
        }
        g.rect(u, y, 4, h, dark)
        g.rect(u + 1, y, 1, h, rim)
        g.rect(u + 2, y, 1, h, frame)
        if (bay > 60) {
            g.rect(u + 3, mid + 12, 2, 11, rim)
            g.rect(u + 3, mid + 15, 4, 3, p.ink)
        }
    }
    g.rect(x, mid, w, 4, frame)
    g.span(x, mid, w, p.ink)
    g.span(x, mid + 3, w, rim)
    g.rect(x + w - 2, y, 3, h, dark)
    timber(a, g, x - 9, y + h + 4, w + 18, 7, frame)
    g.span(x - 9, y + h + 4, w + 18, paper)
    lip(a, g, x - 8, y + h + 11, w + 17, 10, 0.57)
    g.rect(x, y, w, 3, dark)
    if (blinds) {
        const height = h * 0.23
        for (let j = 0; j < height; j += 4) {
            g.rect(x - 1, y + j, w + 2, 3, frame)
            g.span(x, y + j + 1, w, rim)
        }
        for (const u of [x + 8, x + w - 11]) g.rect(u, y - 1, 1, height + 14, p.ink)
    }
    if (curtain) {
        timber(a, g, x - 24, y - 13, w + 48, 5, dark)
        for (const d of [-1, 1]) {
            const u = d === -1 ? x : x + w
            g.oval(u + 27 * d, y - 11, 4, 4, rim)
            for (let j = -9; j < h + 18; j++) {
                const q = j / h
                const width = 16 + round((q - 0.61) ** 2 * 64)
                for (let k = -width; k <= 14; k++) {
                    const shade = sin((((k + width) * 5.1) / (width + 15)) * PI + q * 0.44) * 0.27 + 0.35
                    const c = mix(k < -width * 0.53 ? rim : cloth, p.ink, shade)
                    if (j < h + 14 + round(4 * sin(k * 0.46))) g.dot(u + k * d, y + j, c)
                }
                if (abs(q - 0.61) < 0.027) g.span(d < 0 ? u - 17 : u - width, y + j, 17 + width, edge)
            }
            g.rect(u - d * 6, y + h * 0.64, 3, 12, edge)
        }
    }
    if (p.light > 0.48 && !p.obscure) g.glow(x + w / 2, y + h * 0.63, w * 0.87, p.sun, 0.19)
}

export function greenery(a: Artwork, g: Layer, x: number, y: number, size: number, flowers = false) {
    const { p, rng: r } = a
    const { wood, edge, dark } = interior(a)
    const w = size * 0.57
    g.oval(x, y, w * 0.81, w * 0.18, p.ink)
    g.poly(
        [
            [x - w * 0.64, y - w],
            [x + w * 0.64, y - w],
            [x + w * 0.42, y],
            [x - w * 0.42, y]
        ],
        wood
    )
    g.rect(x - w * 0.29, y - w, w * 0.41, w, edge)
    g.rect(x - w * 0.72, y - w, w * 1.45, w * 0.23, dark)
    g.span(x - w * 0.72, y - w, w * 1.45, mix(p.glass, edge, 0.55))
    const c = leaves(a, 0x65924e)
    for (let i = 0; i < 14; i++) {
        const ang = r.unit() * PI
        const rad = size * r.unit()
        const u = x + cos(ang) * rad,
            v = y - w - size * 0.26 - sin(ang) * size
        g.line(x, y - w, u, v, c[1])
        const col = r.one([c[1], c[2], c[3]])
        const d = u > x ? 1 : -1
        const l = round(size * 0.36)
        for (let j = 0; j < l; j++) {
            const lift = sin((PI * j) / l)
            const h = lift * size * 0.28
            g.rect(u + j * d, v - j * 0.4 - h * 0.51, 1, h, col)
            g.dot(u + j * d, v - j * 0.4 - h * 0.51, mix(col, p.glass, 0.32))
        }
        if (flowers && i % 2) {
            g.oval(u, v, 3, 3, i % 3 ? 0xc75e65 : p.hot)
            g.dot(u, v, p.sun)
        }
    }
}

export function light(a: Artwork, g: Layer, x: number, y: number, size: number, c = a.p.gold, pendant = true) {
    const p = a.p
    const { dark, wood } = interior(a)
    if (pendant) g.rect(x - 1, 0, 2, y, dark)
    g.rect(x - 3, y - size * 0.88, 6, size * 0.67, wood)
    g.oval(x, y + 1, size * 0.62, size * 0.54, c)
    g.poly(
        [
            [x - size, y],
            [x - size * 0.43, y - size * 0.68],
            [x + size * 0.43, y - size * 0.68],
            [x + size, y]
        ],
        mix(p.shade, wood, 0.62)
    )
    for (let k = 0; k < round(size * 0.67); k++) {
        const w = size - k * 0.84
        const v = y - k
        g.span(x - w, v, w * 2, mix(wood, p.ink, (k / size) * 0.81))
        g.span(x - w * 0.83, v, max(1, size * 0.15), mix(wood, c, 0.42))
        g.dot(x + w * 0.68, v, mix(wood, p.ink, 0.62))
        if (k === 3) g.span(x - w, v, w * 2, mix(wood, c, 0.45))
    }
    g.span(x - 3, y - size * 0.78, 6, p.gold)
    g.span(x - size, y, size * 2, p.sun)
    g.oval(x - 2, y + size * 0.26, size * 0.25, size * 0.18, p.sun)
    g.glow(x, y + 4, size * 4, c, p.night ? 0.54 : 0.36)
    g.glow(x, y + 8, size * 0.89, p.sun, 0.47)
    g.animate('light', x, y + 5, size * 0.5, c)
}

export function bookshelf(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, count = 5) {
    const { p, rng: r } = a,
        m = interior(a)
    const palette = [0x9b463c, 0xd6a969, 0x478074, 0x626086, 0x713e5f, 0x36656f, 0xad5638, 0xa99072]
    timber(a, g, x - 3, y - h - 4, w + 6, h + 5, m.dark)
    g.rect(x + 4, y - h + 4, w - 8, h - 7, p.ink)
    const step = (h - 3) / count
    for (let j = 0; j < count; j++) {
        const v = y - j * step
        for (let u = x + 6; u < x + w - 10;) {
            const remaining = round(x + w - 6 - u)
            const width = min(remaining, r.int(3, 8)),
                height = r.int(round(step * 0.51), round(step * 0.83))
            const color = mix(r.one(palette), p.ink, 0.19 + (1 - p.light) * 0.39)
            if (width < 2) break
            if (remaining > 20 && r.unit() > 0.884) {
                const count = r.int(2, 4),
                    wide = r.int(12, 18)
                for (let k = 0; k < count; k++) {
                    const offset = u + r.int(0, 2)
                    g.rect(offset, v - 7 - k * 4, wide, 4, r.one(palette))
                    g.rect(offset + 1, v - 6 - k * 4, wide - 3, 2, mix(m.paper, p.shade, 0.24))
                    g.dot(offset + 2, v - 6 - k * 4, p.ink)
                }
                u += wide + 2
                continue
            }
            const tilt = remaining - width >= 5 && r.unit() > 0.84 ? 4 : 0
            const trim = mix(color, p.lit, 0.61)
            const spine = r.int(0, 3)
            for (let v0 = 0; v0 < height; v0++) {
                const base = u + round(tilt * (1 - v0 / height)),
                    y0 = v - height - 3 + v0
                g.span(base, y0, width, color)
                g.dot(base, y0, mix(color, m.paper, 0.28))
                g.dot(base + width - 1, y0, mix(color, p.ink, 0.48))
                if (width < 4) continue
                if (v0 === 1 || v0 === height - 4) g.span(base, y0, width - 1, trim)
                if (spine === 1 && v0 === 3) g.span(base, y0, width - 1, trim)
                if (spine === 2 && v0 > 2 && v0 < height - 5) g.dot(base + 2, y0, v0 % 3 ? trim : color)
                if (spine === 0 && v0 >= 3 && v0 < 8) {
                    g.span(base + 1, y0, width - 2, mix(color, p.ink, 0.62))
                    if (v0 === 5) g.span(base + 2, y0, width - 3, trim)
                }
                if (spine === 3 && v0 > height - 9 && v0 < height - 5) g.span(base + 1, y0, width - 2, trim)
            }
            if (width > 4 && spine === 0) g.rect(u + 2, v - 6, 2, 4, 0xa33d3a)
            u += width + tilt + round(r.unit() * 0.76)
        }
        timber(a, g, x + 1, v - 4, w - 2, 5, m.wood)
        lip(a, g, x + 2, v + 1, w - 4, 5)
    }
    for (const u of [x - 2, x + w - 6]) timber(a, g, u, y - h, 7, h, m.wood)
    timber(a, g, x - 5, y - h - 5, w + 10, 7, m.wood)
    g.span(x - 5, y - h - 5, w + 10, m.edge)
    for (const u of [x + 1, x + w - 3])
        for (let j = 0; j < count; j++) {
            g.rect(u, y - j * step - 4, 2, 2, p.ink)
            g.dot(u, y - j * step - 4, m.edge)
        }
    cast(a, g, x, y - h, w, h, 0.17)
}
