import { rivet } from './props'
import { Artwork, Layer, mix, max, round, sin, cos, PI, abs, clip } from './paints'
import { timber, cast, lip, metal } from './surface'
import { interior } from './room'

export function pillow(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, color: number) {
    const { p } = a
    for (let j = 0; j < h; j++) {
        const t = j / h
        const u = x + sin(t * PI) * 2 - j * 0.26
        const w1 = w - abs(t - 0.49) * 9 + sin(t * PI) * 4
        const c = mix(mix(color, p.sun, 0.23 * (1 - t)), p.ink, 0.46 * t ** 3)
        g.span(u, y + j, w1, c)
        g.span(u, y + j, 2, mix(c, p.shade, 0.47))
        g.span(u + w1 - 3, y + j, 4, mix(c, p.shade, 0.22))
    }
    g.span(x + 7, y, w - 14, mix(color, p.sun, 0.68))
    g.line(x + 5, y + 5, x + 14, y + 9, mix(color, p.dark, 0.23))
    g.line(x + w - 3, y + h - 4, x + w - 11, y + h - 8, mix(color, p.dark, 0.32))
}

export function bed(a: Artwork, g: Layer, x: number, y: number, w: number, clinic = false, side = false) {
    const { p, rng: r } = a,
        { dark, wood, edge, paper } = interior(a)
    const main = mix(p.shade, a.is('room', 'dorm') ? 0x9981ab : clinic ? 0x8cd3da : 0xc38875, 0.48 + p.light * 0.33)
    const hue = clinic ? p.glass : wood
    const bright = mix(main, p.sun, 0.38),
        shadow = mix(main, p.ink, 0.49)
    const t = a.view,
        h = side ? 32 : 43,
        v = y - h,
        scale = t.recede(side ? 66 : 153)
    const l = t.u(x, scale),
        wFar = w * scale,
        top = t.v(v, scale)
    if (!a.is('dorm') || y > 140) {
        g.glow(x + w * 0.51, y, w * 0.75, p.ink, 0.72, 0.2)
        g.poly(t.plane(x, x + w, y, scale, 1), mix(dark, p.ink, 0.54))
        for (const u of [x + 5, x + w - 11]) {
            timber(a, g, t.u(u, scale), t.v(y - 21, scale), 8 * scale, 22 * scale, dark)
            timber(a, g, u, y - 20, 8, 22, dark)
        }
    }
    if (!side) {
        timber(a, g, l - 3, top - 38, wFar + 6, 60, dark)
        timber(a, g, l + 1, top - 32, wFar - 2, 34, hue)
        for (let i = l + 7; i < l + wFar - 4; i += 8) g.rect(i, top - 29, 2, 31, edge)
        timber(a, g, l - 5, top - 40, wFar + 10, 8, hue)
    } else {
        const u = x + 2
        if (clinic) {
            for (let i = 0; i < 5; i++) g.rect(u + i * 6, top - 2, 3, 41, p.stone)
            g.rect(u, top - 3, 28, 4, paper)
        } else timber(a, g, u, top - 21, 26, 65, wood)
    }
    for (const u of [x, x + w]) {
        g.poly([[u, v], t.point(u, v, scale), t.point(u, y - 7, scale), [u, y - 7]], dark)
        g.line(u, y - 11, t.u(u, scale), t.v(y - 11, scale), hue, 3)
        g.poly([[u, v], t.point(u, v, scale), t.point(u, v + 12, scale), [u, v + 12]], mix(main, p.ink, 0.48))
    }
    g.poly(t.plane(x, x + w, v, scale, 1), paper)
    g.rect(x, v, w, h - 9, wood)
    g.fade(x, v, w, 11, paper, mix(paper, main, 0.47), 6)
    timber(a, g, x - 1, y - 12, w + 2, 9, hue)
    if (side) pillow(a, g, l + 4, top - 10, 43, 21, paper)
    else
        for (let i = 0; i < 2; i++)
            pillow(a, g, l + 3 + i * wFar * 0.48, top - 12, wFar * 0.48 - 4, 22, mix(paper, main, i * 0.38))
    const u = side ? x + 43 : x
    const width = w - (side ? 43 : 0)
    const start = round(side ? top : top + 7)
    for (let j = 0; j < y - 10 - start; j++) {
        const back = j < v - start,
            q = j / max(1, v - start)
        const s = back ? (j + start - t.y) / (v - t.y) : 1
        const xl = t.u(u, s),
            w0 = width * s
        if (back) {
            const sideX = t.u(u + width, s)
            if (xl > u) g.rect(xl, start + j, 2, 15 * s, shadow)
            if (sideX < u + width) g.rect(sideX, start + j, 2, 16 * s, shadow)
        }
        for (let k = 0; k < w0; k++) {
            const sample = k / s,
                bend = sin(sample * 0.117 + sin(j * 0.08) * 0.66) + 0.42 * sin(sample * 0.35)
            const dip = sin(sample * 0.037 + q * 0.2)
            const fold = round((bend * 0.5 + dip * 0.29) * 5) * 0.2
            const c = back ? mix(main, bright, clip(0.26 + fold * 0.38)) : mix(main, shadow, 0.45 + fold * 0.51)
            const col = abs(j - 3) < 2 ? bright : mix(c, p.sun, back ? max(0, 0.24 - 0.14 * q) : 0.08)
            g.rect(xl + k, start + j + round(bend + dip), 1, 2, col)
        }
    }
    g.span(u + 1, v, width - 1, bright)
    g.span(u + 3, v + 1, width - 4, mix(shadow, main, 0.61))
    if (!clinic) for (let j = 0; j < 3; j++) g.span(u, y - 17 + j, width, mix(main, paper, j === 1 ? 0.53 : 0.26))
    if (clinic) {
        for (const u1 of [x + 15, x + w - 21]) metal(a, g, u1, y - 39, 4, 39, p.stone)
        metal(a, g, x + 15, y - 39, w - 33, 6, p.stone)
    } else {
        for (let j = 0; j < 5; j++) {
            const u1 = r.int(round(u + 8), round(x + w - 8))
            g.line(u1, y - 16, u1 + r.int(-3, 2), v + 7, mix(shadow, main, 0.46))
        }
    }
    cast(a, g, x + 2, v + 2, w - 3, h - 4, 0.29)
}
export function table(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, depth = 11, metallic = false) {
    const { p, view: t } = a,
        { wood, edge, dark } = interior(a)
    const body = metallic ? p.stone : wood,
        top = y - h
    const sc = t.recede(max(9, depth * 3.1)),
        rear = t.v(top, sc),
        foot = t.v(y, sc)
    const thickness = max(2, round(h * 0.113)),
        leg = max(2, round(h * 0.13))
    const rim = metallic ? p.glass : mix(edge, p.sun, 0.16)
    g.glow(x + w * 0.52, y, w * 0.67, p.ink, 0.62, max(0.13, depth / w))
    g.poly(t.plane(x + 2, x + w - 2, y, sc, 1), mix(dark, p.ink, 0.34))
    for (const u of [x + 3, x + w - 3 - leg]) {
        const far = t.u(u, sc)
        g.rect(far, rear, leg * sc, foot - rear, dark)
        g.rect(far + 1, rear, 1, foot - rear, body)
        g.rect(u, top + 2, leg, h - 2, body)
        g.rect(u, top + 2, 1, h - 2, edge)
        g.rect(u + leg - 1, top + 2, 2, h - 2, dark)
        g.rect(u - 1, y - 2, leg + 2, 3, dark)
        g.line(u, top + thickness, far, rear + thickness, dark, thickness)
    }
    g.poly(t.plane(x - 2, x + w + 2, top, sc, 1), metallic ? p.glass : edge)
    if (!metallic) {
        for (let j = rear + 2; j < top; j += 3) {
            const s = (j - t.y) / max(1, top - t.y)
            g.span(t.u(x - 1, s), j, s * (w + 2), mix(wood, edge, 0.49))
        }
        if (top > rear + 1) g.line(t.u(x - 2, sc), rear, x - 2, top, rim)
    }
    g.span(t.u(x - 2, sc), rear, (w + 4) * sc, rim)
    g.rect(x, top + 1, w, thickness * 1.75, dark)
    if (w > 86) timber(a, g, x - 2, top, w + 4, thickness, body)
    else g.rect(x - 2, top, w + 4, thickness, body)
    g.span(x - 2, top, w + 4, rim)
    lip(a, g, x + 2, top + thickness, w - 4, thickness, 0.44)
    return { rear, sc }
}
export function chair(a: Artwork, g: Layer, x: number, y: number, w: number = 33, c = a.p.shade) {
    const { p } = a,
        { dark, wood } = interior(a)
    const school = a.is('classroom', 'science-lab', 'cafeteria', 'clubroom')
    const office = a.is('office', 'comfy-desk', 'studio', 'studio-flat', 'room', 'dorm', 'clinic', 'recording')
    const top = y - w * (office ? 1.52 : 1.42)
    const body = school ? mix(wood, 0xb46e3f, p.night ? 0.25 : 0.49) : c
    const rim = mix(body, p.sun, 0.42),
        shade = mix(body, p.ink, 0.49)
    const leg = school ? mix(p.stone, p.glass, 0.29) : wood
    g.glow(x, y + 1, w * 0.78, p.ink, 0.51, 0.24)
    if (office) {
        g.rect(x - 3, y - w * 0.59, 7, w * 0.53, dark)
        g.rect(x - 1, y - w * 0.42, 2, w * 0.28, p.stone)
        for (let k = 0; k < 5; k++) {
            const u = x + sin(k * PI * 0.4) * w * 0.51,
                v = y + cos(k * PI * 0.4) * w * 0.09
            g.line(x, y - w * 0.16, u, v - 2, p.ink, 3)
            g.oval(u, v, 3, 3, dark)
            rivet(g, u - 1, v - 1, p.stone, p.ink)
        }
    }
    for (const d of [-1, 1]) {
        const u = x + d * w * 0.37,
            thick = max(2, round(w * 0.096))
        const end = office ? y - w * 0.48 : y
        g.line(u, end, x + d * w * 0.35, top + 1, dark, thick + 1)
        g.line(u + 1, end - 2, x + d * w * 0.35 + 1, top + 2, leg, max(1, thick - 1))
        if (!office) g.rect(u - 1, y - 4, thick + 2, 6, p.ink)
    }
    const half = w * 0.5,
        thickness = w * (office ? 0.72 : 0.51)
    const back = g.fine
    if (back) g.fine = undefined
    for (let j = -round(half); j <= half; j++) {
        const v = round(top + abs(j / half) ** 4 * w * 0.082),
            len = thickness - (v - top) * 1.52
        g.rect(x + j, v, 1, len + 1, p.ink)
        const c0 = mix(body, rim, 0.28 + 0.17 * cos(j * 0.24) + 0.14 * sin(j * 0.177))
        g.fade(x + j, v + 1, 1, len - 1, c0, shade, 7)
        g.dot(x + j, v + 1, rim)
        if (j !== -round(half) && abs(j) < w * 0.41) g.dot(x + j, v + len - 1, mix(rim, shade, 0.45))
    }
    if (back) {
        g.fine = back
        back.columns(x - half, w + 1, (u, step) => {
            const k = (u - x - 0.5 + step * 0.5) / (half + 0.5)
            const arch = abs(k) ** 4 * w * 0.082
            const v = top + arch,
                len = thickness - arch * 1.52
            const grain = cos(u * 0.24) * 0.077 + 0.04 * sin(u * 0.51) + 0.022 * cos(u * 2.1)
            const c0 = mix(body, rim, 0.32 + grain - 0.17 * k)
            back.rect(u, v, step, len + 1, p.ink)
            if (1 - abs(k) < 1.43 / w) return
            back.fade(u, v + 0.78, step, len - 1, c0, shade, 13)
            back.rect(u, v + 0.73, step, 0.71, rim)
            back.rect(u, v + len - 0.6, step, 0.4, mix(rim, shade, 0.37))
            if (school) {
                for (let j = 0; j < 5; j++) {
                    const curve = sin(u * 0.18 + j * 0.43) * 0.32 + cos(u * 0.32 + j) * 0.21
                    if (sin(j * 5 + u * 0.36) > 0.17)
                        back.shade(u, v + len * (0.19 + j * 0.144) + curve, j % 3 ? rim : dark, 0.127, step, 0.26)
                }
            }
        })
    }
    if (office) {
        g.rect(x - w * 0.39, top + 3, w * 0.78, w * 0.53, shade)
        g.fade(x - w * 0.36, top + 4, w * 0.72, w * 0.49, mix(c, rim, 0.37), c, 6)
        for (let k = 0; k < w * 0.73; k += 3) g.rect(x - w * 0.37 + k, top + 6, 1, w * 0.36, mix(c, shade, 0.51))
        g.span(x - w * 0.26, top + w * 0.52, w * 0.52, dark)
    } else if (school) {
        g.rect(x - w * 0.19, top + w * 0.17, w * 0.38, w * 0.115, dark)
        g.span(x - w * 0.19, top + w * 0.27, w * 0.38, rim)
        for (const d of [-1, 1]) {
            const u = x + d * w * 0.37
            rivet(g, u, top + w * 0.16, p.glass, p.ink)
            if (w > 35) rivet(g, u, top + w * 0.32, p.glass, p.ink)
        }
    } else {
        for (const d of [-1, 1]) {
            g.rect(x + d * w * 0.41, top + 4, 2, w * 0.36, rim)
            g.oval(x + d * w * 0.42, top + 1, 2, 3, p.gold)
        }
        for (let j = -1; j <= 1; j++) rivet(g, x + j * w * 0.19, top + w * 0.24, rim, dark)
    }
    g.rect(x - w * 0.51, y - w * 0.64, w * 1.02, w * 0.16, dark)
    g.rect(x - w * 0.47, y - w * 0.64, w * 0.94, w * 0.089, body)
    g.span(x - w * 0.47, y - w * 0.64, w * 0.94, rim)
}
export function monitor(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, computer = true) {
    const { p } = a,
        top = y - h - 10
    g.rect(x + w * 0.45, top + h, 7, 9, p.dark)
    g.rect(x + w * 0.26, y - 4, w * 0.47, 4, p.ink)
    g.span(x + w * 0.26, y - 4, w * 0.47, p.stone)
    g.rect(x - 1, top, w + 3, h, p.ink)
    g.span(x, top, w, p.stone)
    g.fade(x + 3, top + 3, w - 5, h - 7, 0x283368, 0xc36c8b, 16)
    const sunX = x + w * 0.67
    g.oval(sunX, top + h * 0.42, h * 0.18, h * 0.18, 0xffd5aa)
    for (let j = 0; j < w - 5; j++) {
        const v = top + h * (0.52 + sin(j * 0.14) * 0.122)
        g.rect(x + j + 3, v, 1, top + h - 4 - v, 0x373668)
        const u = top + h * (0.68 + sin(j * 0.21) * 0.09)
        g.rect(x + j + 3, u, 1, top + h - 4 - u, 0x1f2349)
    }
    g.dot(x + w - 5, top + h - 2, p.mint)
    if (computer) {
        for (let j = 0; j < 5; j++) {
            g.rect(x + 6, top + 5 + 5 * j, 3, 3, paperColor(j))
        }
        g.rect(x - 2, y - 1, w + 3, 6, p.ink)
        for (let j = 0; j < w - 3; j += 4) g.rect(x + j, y, 3, 2, p.stone)
    }
    g.glow(x + w * 0.58, top + h * 0.47, w * 0.65, 0x879bfe, 0.21)
}
const paperColor = (i: number) => [0x7ed8de, 0xffdfc2, 0xb27957, 0xe59b9b, 0xbad58e][i % 5]
export function framed(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, variant = 0) {
    const { p } = a,
        { edge, paper, wood } = interior(a)
    g.rect(x + 2, y + 3, w, h, p.ink)
    timber(a, g, x, y, w, h, wood)
    g.rect(x + 3, y + 3, w - 6, h - 6, paper)
    const sky = [0x56759a, 0xb3736c, 0x407379][variant % 3]
    g.fade(x + 5, y + 5, w - 10, h - 10, sky, 0xffc989, 9)
    g.oval(x + w * 0.61, y + h * 0.41, w * 0.11, w * 0.11, 0xffe7b0)
    for (let j = 5; j < w - 5; j++) {
        const v = y + h * (0.52 + sin(j * 0.17 + variant) * 0.13)
        g.rect(x + j, v, 1, y + h - 5 - v, mix(sky, p.ink, 0.32))
        const u = y + h * (0.68 + sin(j * 0.31 + variant) * 0.074)
        g.rect(x + j, u, 1, y + h - 5 - u, mix(sky, p.ink, 0.61))
    }
    g.span(x, y, w, edge)
    lip(a, g, x + 3, y + h, w - 3, 6)
}
export function cup(a: Artwork, g: Layer, x: number, y: number, c = a.p.glass, steam = true) {
    const { p } = a
    const hue = mix(c, p.ink, 0.46)
    const small = !steam && a.is('cafe', 'bakery-inside', 'florist-cafe')
    const shape = abs(round(x * 0.28 + y * 0.177)) % 4
    const tint = shape === 0 && small ? mix(c, 0x307e74, 0.75) : shape === 1 && small ? mix(c, 0xad5839, 0.64) : c
    const h = small ? [10, 8, 13, 10][shape] : 11
    g.oval(x, y, 9, 2, p.ink)
    if (!small) {
        g.oval(x, y - 1, 9, 2, mix(c, p.stone, 0.42))
        g.span(x - 6, y, 12, hue)
    }
    g.ring(x + (shape % 2 === 0 ? -6 : 6), y - h * 0.54, 3, tint)
    for (let j = 0; j < h - 1; j++) {
        const w = round(5.3 - (j / h) ** 2 * (shape === 0 ? 1.1 : 2.3))
        g.span(x - w, y - h + j, w * 2 + 1, tint)
        g.span(x + w - 2, y - h + j, 2, hue)
        g.dot(x - w + 1, y - h + j, p.glass)
        if (j === h - 4 && shape % 2) g.span(x - w, y - h + j, w * 2, p.gold)
    }
    g.oval(x, y - h, 5, 2, p.sun)
    g.oval(x, y - h, 4, 1, steam ? 0x642c22 : hue)
    if (steam) g.span(x - 2, y - h, 2, 0xf5b877)
    if (steam) g.animate('steam', x, y - 10, 17, p.sun)
}
export function papers(a: Artwork, g: Layer, x: number, y: number, w: number, n = 4) {
    const { p, rng: r } = a,
        { paper } = interior(a)
    for (let j = 0; j < n; j++) {
        const u = x + r.int(-2, 3),
            v = y - j * 4 - 3
        g.rect(u, v, w, 4, mix(paperColor(j), p.ink, 0.47))
        g.rect(u + 3, v + 1, w - 4, 2, paper)
        g.span(u, v, w, p.lit)
    }
}
