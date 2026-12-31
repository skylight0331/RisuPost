import { ashlar, lip } from './surface'
import { Artwork, Layer, Random, mix, abs, max, min, round, floor, sqrt, sin, cos, PI } from './paints'

export function material(a: Artwork) {
    const { p } = a
    const warm = a.is('desert-ruins', 'arabian', 'western', 'arena', 'temple')
    const metal = a.is('clocktower', 'steampunk', 'clockwork')
    const body = mix(p.shade, warm ? 0xe29a63 : metal ? 0x895146 : 0xbbabb0, 0.22 + p.light * 0.39)
    const lit = mix(body, p.sun, 0.22 + p.light * 0.24)
    const dark = mix(p.ink, body, 0.37)
    const seam = mix(body, dark, 0.58)
    const roof = mix(p.shade, metal ? 0x468478 : warm ? 0xa64432 : 0x395995, 0.31 + p.light * 0.28)
    const cap = mix(roof, p.lit, 0.42)
    return { body, lit, dark, seam, roof, cap }
}

export function stonework(
    g: Layer,
    _r: Random,
    x: number,
    y: number,
    w: number,
    h: number,
    base: number,
    shade: number,
    rim: number,
    scale = 5
) {
    ashlar(g, x, y, w, h, base, shade, rim, scale)
}

// Draw a vault in sections to keep the opening transparent.
export function arch(
    g: Layer,
    x: number,
    y: number,
    r: number,
    h: number,
    depth: number,
    wall: number,
    rim: number,
    under: number,
    fill = 0,
    pointed = 0
) {
    const top = y - h + r + pointed
    const cut = g.fine
    if (cut) g.fine = undefined
    for (let d = -r - depth; d <= r + depth; d++) {
        const f = abs(d)
        const crown = round(top - sqrt(max(0, (r + depth) ** 2 - d * d)) - pointed * (1 - f / (r + depth)))
        const inside = f >= r ? y : round(top - sqrt(r * r - d * d) - pointed * (1 - f / r))
        if (fill) g.rect(x + d, crown, 1, y - crown, fill)
        g.rect(x + d, crown, 1, inside - crown, wall)
        g.dot(x + d, crown, rim)
        if (f < r) g.rect(x + d, inside - 2, 1, 2, under)
    }
    if (cut) {
        g.fine = cut
        const outer = r + depth
        cut.columns(x - outer, 2 * outer + 1, (u, pitch) => {
            const f = abs(u - x - 0.5 + pitch * 0.5)
            const crown = top - sqrt(max(0, outer * outer - f * f)) - pointed * (1 - f / outer)
            const inner = f >= r ? y : top - sqrt(r * r - f * f) - pointed * (1 - f / r)
            if (fill) cut.rect(u, crown, pitch, y - crown, fill)
            cut.rect(u, crown, pitch, inner - crown, wall)
            cut.rect(u, crown, pitch, 0.84, rim)
            cut.rect(u, crown + 1, pitch, 0.37, mix(wall, under, 0.49))
            if (f < r) {
                cut.rect(u, inner - 1.79, pitch, 1.82, under)
                if (depth > 4) cut.rect(u, inner - 2.21, pitch, 0.43, mix(rim, wall, 0.43))
            }
        })
    }
    for (let j = -5; j <= 5; j++) {
        const angle = (j * PI) / 11
        const u = sin(angle),
            v = -cos(angle)
        g.line(
            x + r * u,
            top + r * v - pointed * (1 - abs(u)),
            x + (r + depth) * u,
            top + (r + depth) * v - pointed * (1 - abs(u)),
            j > 1 ? rim : under
        )
    }
    for (const d of [-1, 1]) {
        const u = x + d * (r + depth * 0.5)
        g.rect(u - depth * 0.5 - 1, top - 2, depth + 3, 4, under)
        g.span(u - depth * 0.5 - 1, top - 2, depth + 3, rim)
        g.rect(u - depth * 0.5 - 2, y - 5, depth + 5, 5, under)
        g.span(u - depth * 0.5 - 2, y - 5, depth + 5, rim)
        g.rect(u - depth * 0.5, top + 2, 1, max(0, y - top - 7), rim)
    }
}

export function lancet(a: Artwork, g: Layer, x: number, y: number, r: number, h: number, lit: boolean, c?: number) {
    const { p } = a,
        m = material(a)
    const glow = c ?? (lit ? p.gold : p.stone)
    const ink = p.ink
    if (r >= 5) arch(g, x, y, r, h, 2, m.dark, m.lit, ink, ink, r * 0.72)
    const w = r - 1
    g.poly(
        [
            [x - w, y],
            [x - w, y - h + w],
            [x, y - h],
            [x + w + 1, y - h + w],
            [x + w + 1, y]
        ],
        ink
    )
    if (lit || r > 3) {
        g.rect(x - w + 1, y - h + w, 2 * w - 1, h - w, mix(glow, ink, lit ? 0.16 : 0.48))
        g.line(x - w + 1, y - h + w, x, y - h + 2, glow)
        if (r >= 4) {
            g.rect(x, y - h + w, 1, h - w, ink)
            g.span(x - w, y - h + 2 * w, 2 * w + 1, ink)
        }
    }
    g.rect(x - r - 1, y, 2 * r + 3, 2, m.dark)
    g.span(x - r - 1, y, 2 * r + 3, m.lit)
    if (lit) g.glow(x, y - h * 0.48, 2 * r + 3, glow, 0.32, 1.32)
}

export function turret(
    a: Artwork,
    g: Layer,
    x: number,
    y: number,
    rad: number,
    h: number,
    style: 'merlon' | 'spire' | 'dome' | 'spire-flag',
    glow = true
) {
    const { p, rng: r } = a,
        m = material(a)
    const top = y - h
    const unit = max(2, round(rad * 0.28))
    const w = round(rad)
    const side = x > a.sunX ? -1 : 1
    const high = p.cold || a.is('citadel') ? p.glass : m.lit
    const cone = style.startsWith('spire')
    stonework(g, r, x - w, top, w * 2, h, m.body, m.seam, m.lit, unit)
    for (let d = -w; d < w; d++) {
        const u = d / w
        for (let j = 0; j < h; j++) {
            if (side * u < -0.28) g.shade(x + d, top + j, p.ink, (abs(u) - 0.24) * 0.92)
            if (side * u > 0.14 && side * u < 0.8) g.shade(x + d, top + j, p.sun, 0.16 * sin((abs(u) - 0.14) * 4.71))
        }
    }
    lip(a, g, x - w, top, w * 2, round(h * 0.23), 0.57)
    g.rect(x - w, top, 1, h, m.dark)
    g.rect(x + w - 1, top, 1, h, m.dark)
    const body = mix(m.body, m.dark, 0.41)
    for (const v of [top + 1, top + round(h * 0.47)]) {
        g.rect(x - w - 1, v, w * 2 + 2, 3, m.dark)
        g.span(x - w - 2, v - 1, w * 2 + 4, high)
        g.span(x - w - 1, v, w * 2 + 2, body)
        lip(a, g, x - w, v + 3, w * 2, 6)
    }
    if (rad >= 8) {
        const windows = rad >= 14 ? 3 : 1
        for (let i = 0; i < windows; i++) {
            const u = x + (i - floor(windows / 2)) * 0.62 * w
            const lit = glow && (i + x) % 4 !== 0 && p.night
            lancet(a, g, u, top + h * 0.37, max(2, round(w * 0.16)), min(h * 0.22, w * 0.75), lit)
            if (h >= 47) lancet(a, g, u, top + h * 0.82, max(2, round(w * 0.18)), h * 0.23, lit)
        }
    }
    for (let i = -w; i <= w; i += unit) {
        g.rect(x + i - 1, top + 3, 2, 3, m.dark)
        g.dot(x + i, top + 3, m.lit)
    }
    g.rect(x - w - 3, top - 4, w * 2 + 6, 5, m.dark)
    g.span(x - w - 3, top - 3, w * 2 + 6, high)
    if (style === 'merlon') {
        for (let i = -w - 2; i < w + 1; i += 2 * unit) {
            g.rect(x + i, top - unit - 4, unit + 1, unit + 2, body)
            g.span(x + i, top - unit - 4, unit + 1, high)
            g.rect(x + i, top - unit - 3, 1, unit, m.lit)
        }
    } else {
        const h0 = round(rad * (cone ? 2.36 : 1.3))
        for (let j = h0; j > 0; j--) {
            const q = j / h0
            const width = round((w + 4) * (cone ? (1 - q) ** 1.32 : sqrt(1 - q * q) * (0.97 + sin(PI * q) * 0.21)))
            const v = top - j - 4
            g.span(x - width, v, width * 2 + 1, p.dark)
            const roof = cone ? m.roof : mix(0x219691, p.shade, 0.43)
            g.span(x - width + 1, v, max(1, width * 1.44), j % 4 ? roof : mix(p.dark, roof, 0.47))
            g.span(x + (side > 0 ? 0 : -width) + 1, v, max(1, width * 0.61), mix(m.cap, roof, j % 4 ? 0.27 : 0.66))
            g.dot(x + side * width, v, high)
            if (j % 4 === 1 && width > 6) for (let k = -width + 2; k < width; k += 5) g.dot(x + k, v, roof)
        }
        g.line(x - w - 1, top - 5, x, top - h0 - 4, m.cap)
        g.rect(x, top - h0 - 13, 1, 11, m.dark)
        g.oval(x, top - h0 - 6, 2, 2, p.gold)
        if (style === 'spire-flag') g.animate('flag', x, top - h0 - 13, w + 4, 0xd6534f)
    }
}
