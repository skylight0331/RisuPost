import { Artwork, W, H, Layer, mix, Random, hash, abs, sin, max, round, floor } from './paints'
import { leaves, tuft, hedge } from './grove'
import { type } from './architecture'

// The observation deck looks across overlapping roofs, each with a readable
// silhouette and its own service core. Small houses fill the gaps below.
export function block(a: Artwork, g: Layer, x: number, y: number, w: number, h: number, near: boolean) {
    const { p } = a,
        r = new Random(hash(a.key + '/' + x + '/' + y))
    const ruin = a.is('apocalypse'),
        neon = a.is('cyber', 'scifi')
    const wall = r.one([0xa49b8e, 0x6f7782, 0x88606a, 0x45536f, 0x50767c])
    const dark = mix(p.dark, p.fog, near ? 0.025 : 0.29)
    const concrete = mix(mix(dark, wall, 0.12 + p.light * 0.29), p.lit, 0.12 * p.light)
    const joint = mix(dark, p.ink, 0.58)
    const rim = mix(concrete, p.glass, near ? 0.59 : 0.42)
    const side = x < a.sunX ? 1 : -1
    const bx = side === 1 ? x + w - 7 : x + 2
    const windowTint = r.one([p.gold, p.mint, p.glass, p.hot])
    const form = r.int(0, 4)
    const gap = near ? r.one([7, 8, 10]) : 5
    const y0 = y - h
    const front = form === 2 ? mix(p.stone, p.sky, 0.27) : concrete
    g.fade(x, y0, w, h, front, dark, 8)
    g.rect(x + (side < 0 ? w - 4 : 0), y0, 4, h, dark)
    g.rect(bx, y0, 4, h, mix(concrete, p.lit, 0.24))
    g.rect(bx + 1, y0, 2, h, dark)
    if (form === 1 || form === 3) {
        g.rect(x + round(w * 0.55), y0, 3, h, mix(joint, rim, 0.34))
        g.rect(x + round(w * 0.55) + 1, y0, 2, h, dark)
    }
    const windowsW = w - 10,
        count = max(1, floor(windowsW / (form === 1 ? 9 : near ? 6 : 4))),
        stride = windowsW / count
    const tile = near && form <= 1
    const base = x + (side === 1 ? 3 : 7)
    for (let v = y0 + 4; v < y - 4; v += gap) {
        g.rect(base - 1, v - 1, windowsW + 1, gap - 2, joint)
        const floorLight = r.unit()
        for (let k = 0; k < count; k++) {
            const u = base + k * stride
            const room = r.unit(),
                tint = r.unit(),
                curtain = r.unit()
            const on = !ruin && room + floorLight * 0.4 > (p.night ? 0.76 : 1.19)
            const pane = on
                ? mix(mix(windowTint, p.sun, tint * 0.48), dark, (near ? 0.21 : 0.34) + tint * 0.34)
                : mix(dark, p.sky, 0.08 + tint * 0.29)
            g.rect(u, v, stride - 1, gap - 4, pane)
            g.span(u, v, stride - 1, mix(pane, joint, form === 2 ? 0.18 : 0.41))
            if (curtain > 0.48) g.rect(u + 1, v + 1, 1, gap - 5, mix(pane, p.sun, on ? 0.46 : 0.17))
            if (on && curtain < 0.33) g.span(u, v + gap - 5, stride - 1, mix(pane, p.hot, 0.56))
            if (tile) {
                g.rect(u + stride * 0.57, v, 1, gap - 4, joint)
                g.span(u - 1, v + gap - 5, stride + 1, dark)
                if (curtain < 0.25) g.rect(u, v + gap - 6, 2, 2, p.stone)
            }
        }
        if (tile) {
            g.rect(base - 3, v + gap - 4, windowsW + 5, 2, dark)
            g.span(base - 3, v + gap - 4, windowsW + 5, mix(concrete, rim, 0.51))
            g.span(base - 2, v + gap - 2, windowsW + 4, p.ink)
            if (v + gap - 2 < y) for (let j = 0; j < count; j++) g.rect(base + j * stride, v + gap - 5, 1, 2, dark)
        }
        if (near && form === 4 && v < y - gap) {
            const u = side === 1 ? x + 1 : x + w - 7
            g.line(u, v, u + 5, v + gap - 2, joint, 2)
            g.span(u, v + gap - 1, 6, rim)
        }
    }
    g.rect(x - 1, y0 - 1, w + 2, 3, joint)
    g.span(x - 1, y0 - 2, w + 2, rim)
    g.span(x, y0, w, concrete)
    const ledge = x + r.int(2, floor(w * 0.33))
    const height = near ? r.int(7, 16) : r.int(2, 6)
    const coreW = round(w * (form === 3 ? 0.54 : 0.32))
    const cap = ruin ? jagged(a, g, r, x, y0, w) : y0 - 1 - height
    if (!ruin) {
        g.rect(ledge, cap, coreW, height, dark)
        g.rect(ledge, cap, coreW * 0.32, height, concrete)
        g.span(ledge - 1, cap - 1, coreW + 2, rim)
        if (near) {
            for (let j = 2; j < height - 1; j += 2) g.span(ledge + coreW * 0.41, cap + j, coreW * 0.46, p.shade)
            if (form === 0 || form === 2) {
                const v = cap - 11
                g.rect(ledge + 3, v - 1, 1, 12, dark)
                g.rect(ledge + 10, v - 1, 1, 12, dark)
                g.oval(ledge + 6, v - 5, 7, 3, p.stone)
                g.rect(ledge - 1, v - 5, 15, 9, dark)
                g.rect(ledge, v - 5, 3, 9, concrete)
                g.span(ledge, v - 2, 13, mix(rim, concrete, 0.53))
                g.span(ledge, v + 3, 13, concrete)
            }
            const j = x + w - 8
            g.rect(j - 4, y0 - 7, 11, 5, joint)
            g.rect(j - 2, y0 - 8, 8, 5, concrete)
            g.span(j - 3, y0 - 8, 10, rim)
            for (let b = 0; b < 3; b++) g.rect(j + b * 2, y0 - 7, 1, 3, dark)
        }
        if (form >= 3 || neon) {
            const t = ledge + 2,
                m = cap - r.int(8, 24)
            g.rect(t, m, 1, cap - m, dark)
            g.line(t - 3, cap, t, m + 7, dark)
            if (form === 4) for (let j = 0; j < 3; j++) g.span(t - 5, m + 1 + 3 * j, 11, dark)
            if (p.night) {
                g.dot(t, m, 0xff5c49)
                g.animate('light', t, m, 1, 0xff605d)
            }
        }
        if (near && neon) {
            const col = r.one([0xfa609f, 0x3fdafa, 0xff8c4b, 0x7eedd0])
            g.rect(bx, y0 + 1, 1, h - 6, col)
            for (let j = 0; j < 3; j++) g.span(x + 4, y0 + 4 + j * 2, w - 8, j === 1 ? dark : col)
            if (form === 2 || form === 3) {
                g.rect(x - 2, y0 + 14, w + 4, 16, dark)
                g.rect(x, y0 + 15, w, 13, mix(dark, col, 0.48))
                const word = r.one(['ECHO', 'MOON', 'ZERO', 'ARIA', 'SODA', 'BLUE', 'MINT', 'NOVA'])
                type(g, word, x + (w - 23) * 0.5, y0 + 18, p.sun)
                g.glow(x + w * 0.5, y0 + 21, w, col, 0.32)
            }
        }
    }
    if (near && ruin) {
        const greens = leaves(a, 0x5f9950)
        for (let j = 0; j < 9; j++) {
            const px = r.int(x, x + w - 2),
                py = y0 + gap * r.int(0, 4)
            const len = r.int(8, 43)
            if (j < 4) tuft(g, r, px, py, 6, greens)
            for (let k = 0; k < len; k++) {
                const u = px + sin(k * 0.18) * 2
                g.dot(u, py + k, greens[1])
                if (r.unit() < 0.48) g.oval(u + sin(k * 1.47) * 2, py + k, 2, 1, greens[r.int(1, 3)])
            }
        }
    }
}
function jagged(a: Artwork, g: Layer, r: Random, x: number, top: number, w: number) {
    const { p } = a
    for (let i = 0; i < w; i += 5) {
        const y0 = top - r.int(1, 12)
        g.rect(x + i, y0, 5, top - y0, p.shade)
        g.span(x + i, y0, 5, p.stone)
        if (r.unit() > 0.51) g.line(x + i, y0, x + i + 2, y0 - 8, p.dark)
    }
    return top
}
export function roofs(a: Artwork, g: Layer, horizon: number) {
    const { p } = a,
        r = new Random(hash(a.key + 'roof'))
    for (let i = 0; i < 3; i++) {
        const y = horizon + i * 14 + 14
        for (let x = -10; x < W;) {
            const w = r.int(11, 31),
                h = r.int(11, 48)
            block(a, g, x, y, w, h, false)
            x += w - 1
        }
    }
    const edge = 201
    g.fade(0, edge - 20, W, H - edge + 20, p.shade, p.ink)
    for (let x = -29; x < W;) {
        const w = r.int(33, 64),
            t = abs(x - 218) / 263
        const h = r.int(27, 54) + round(t * r.int(27, 74))
        block(a, g, x, edge + 6, w, h, true)
        x += w - r.int(0, 5)
    }
    if (a.is('apocalypse')) {
        hedge(a, a.front, 217, 66, 408, 14, 0x69a756)
    }
}
