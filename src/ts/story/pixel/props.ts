import { Artwork, Layer, W, abs, sin, cos, round, mix, max, floor, PI, clip, hash, Random } from './paints'

const digits = [
    [7, 5, 5, 5, 7],
    [2, 6, 2, 2, 7],
    [7, 1, 7, 4, 7],
    [7, 1, 3, 1, 7],
    [5, 5, 7, 1, 1],
    [7, 4, 7, 1, 7],
    [7, 4, 7, 5, 7],
    [7, 1, 2, 2, 2],
    [7, 5, 7, 5, 7],
    [7, 5, 7, 1, 7]
]
export function figure(g: Layer, x: number, y: number, id: number, color: number) {
    const rows = digits[abs(id) % 10]
    for (let j = 0; j < 5; j++) for (let k = 0; k < 3; k++) if (rows[j] & (4 >> k)) g.dot(x + k, y + j, color)
}

// Tiny metal parts need a light-catching edge and a contact shadow on
// opposite sides, even when their whole footprint is only four pixels.
export function rivet(g: Layer, x: number, y: number, lit: number, dark: number) {
    g.rect(x, y, 2, 2, dark)
    g.dot(x, y, lit)
    if (g.fine) {
        g.fine.oval(x + 0.5, y + 0.5, 0.6, 0.6, dark)
        g.fine.oval(x + 0.42, y + 0.37, 0.35, 0.35, mix(lit, dark, 0.34))
        g.fine.line(x + 0.5, y + 1.13, x + 1.1, y + 0.51, dark, 0.22)
    }
}

function numberedPlate(g: Layer, x: number, y: number, n: number, s: number, metal: number, dark: number) {
    const w = s >= 1.52 ? 14 : s >= 1.22 ? 9 : 6
    const h = s >= 1.52 ? 8 : 4
    const u = round(x - w * 0.5),
        v = round(y - h * 0.5)
    g.rect(u - 1, v, w + 2, h + 1, dark)
    g.rect(u, v, w, h, metal)
    g.span(u + 1, v, w - 2, mix(metal, 0xffe4aa, 0.64))
    if (s >= 1.52) {
        figure(g, u + 3, v + 2, floor(n / 10), dark)
        figure(g, u + 7, v + 2, n % 10, dark)
        g.dot(u + 1, v + 4, dark)
        g.dot(u + 12, v + 4, dark)
    } else if (g.fine && g.fine.scale > 1.4) {
        const d = g.fine
        d.rect(u, v + 0.2, w, 0.34, mix(metal, 0xffeead, 0.7))
        d.rect(u, v + h - 0.45, w, 0.45, mix(metal, dark, 0.48))
        for (let i = 0; i < 2; i++) {
            const shape = digits[i ? n % 10 : floor(n / 10)]
            const size = 0.49
            for (let j = 0; j < 5; j++)
                for (let k = 0; k < 3; k++)
                    if (shape[j] & (4 >> k)) d.rect(x + (k - 3.5 + 4 * i) * size, v + 0.84 + j * size, size, size, dark)
            d.rect(u + 0.45 + (w - 1.36) * i, v + 1.8, 0.45, 0.45, dark)
        }
    } else {
        g.span(u + 2, v + 2, w - 4, dark)
        g.dot(u + 3, v + 1, metal)
    }
}
function upholstery(
    a: Artwork,
    x: number,
    top: number,
    w: number,
    h: number,
    s: number,
    n: number,
    cloth: number,
    trim: number,
    film: boolean
) {
    const { p, front: g } = a
    const frame = film ? 0x171427 : mix(0x55282a, p.ink, 0.47)
    const seam = mix(cloth, p.ink, 0.65)
    const shine = mix(cloth, p.glass, film ? 0.48 : 0.29)
    const warm = mix(cloth, trim, 0.36)
    const l = round(x - w),
        r = round(x + w)
    const sn = sin(n * 3.7)
    const depth = film ? 0.165 : 0.215
    // Work across each fluted back. The rounded crown, leather seam and
    // wooden shell retreat towards the outside of the cushion.
    const plate = g.fine
    if (plate) g.fine = undefined
    for (let u = l; u <= r; u++) {
        const k = (u - x) / w
        const bump = abs(k) ** (film ? 5.1 : 3.6)
        const cap = round(top + depth * bump * h)
        const shell = round(top + h * 0.3 + 0.11 * h * bump)
        const base = round(top + h - 0.21 * bump * h)
        const dir = clip(0.3 - k * 0.36 + 0.14 * sn)
        const c = mix(cloth, shine, 0.37 * dir)
        const wood = mix(frame, trim, dir * 0.16)
        const rim = clip((1 - abs(k)) / 0.22)
        g.rect(u, cap - 1, 1, base - cap + 1, p.ink)
        if (u === l || u === r) continue
        g.dot(u, cap, abs(k) > 0.87 ? seam : mix(warm, shine, dir))
        const ledge = round(cap + max(1, s * 1.45))
        g.rect(u, cap + 1, 1, ledge - cap, c)
        g.dot(u, ledge, mix(seam, cloth, 0.62))
        for (let v = ledge + 1; v < shell; v++) {
            const q = clip((v - ledge) / (shell - ledge))
            const glint = 0.051 * sin(u * 0.91 + n * 0.6) + 0.031 * sin((u + v) * 1.14)
            const shade = clip((1 - q * q) * rim - 0.09 + glint)
            g.dot(u, v, mix(seam, c, shade))
        }
        g.rect(u, shell, 1, base - shell, wood)
        if (abs(k) < 0.91) g.rect(u, shell + 2, 1, base - shell - 3, mix(cloth, p.ink, 0.59 + bump * 0.31))
        if (s > 1.45 && abs(k) < 0.87) g.dot(u, shell + 2, mix(warm, seam, 0.56))
        if (s > 1.45 && abs(k) < 0.8 && u % 4 === 1) g.dot(u, cap + 2, mix(c, trim, 0.57))
        if (s > 1.45 && u % 3 === 2 && abs(k) < 0.79) g.dot(u, shell + 5, mix(seam, shine, 0.16))
    }
    if (plate) {
        g.fine = plate
        const piping = mix(shine, trim, 0.18),
            stitch = mix(piping, seam, 0.19)
        plate.columns(x - w, w * 2 + 1, (u, pitch) => {
            const k = clip((u + pitch * 0.5 - x - 0.5) / (w + 0.5), -1, 1)
            const bump = abs(k) ** (film ? 5.1 : 3.6)
            const cap = top + depth * bump * h,
                base = top + h - 0.21 * bump * h
            const ledge = cap + max(1.3, s * 1.45),
                shell = top + h * (0.31 + 0.105 * bump)
            const dir = clip(0.3 - k * 0.36 + 0.14 * sn)
            const rim = clip((1 - abs(k)) / 0.16)
            const velvet = mix(cloth, shine, 0.29 * dir + 0.02 * sin(u * 2.8))
            const wood = mix(frame, trim, dir * 0.155)
            plate.rect(u, cap - 0.88, pitch, base - cap + 1.2, p.ink)
            if (1 - abs(k) < 0.7 / w) return
            plate.rect(u, cap, pitch, shell - cap, mix(velvet, seam, 0.51 * (1 - rim)))
            plate.rect(u, cap, pitch, 0.65, mix(warm, piping, dir))
            plate.rect(u, cap + 0.72, pitch, 0.31, mix(seam, cloth, 0.54))
            plate.rect(u, ledge, pitch, 0.57, seam)
            if (s > 1.18 && abs(k) < 0.9 && floor((u - x) * 1.22) % 2 === 0)
                plate.rect(u, ledge - 0.52, pitch, 0.29, stitch)
            // Soft highlights at stretched corners, short, alternating
            // stitches and a darker piping along the folded velvet.
            const bands = max(1, Math.ceil((shell - ledge) * 2))
            for (let i = 0; i < bands; i++) {
                const q = i / bands,
                    v = ledge + 0.57 + (shell - ledge - 0.57) * q
                const weave = 0.028 * sin(u * 3.3 + n * 0.6) + 0.021 * sin((u + v) * 2.11)
                const fold = 0.09 * abs(k) ** 2 * cos((k * 4 + q * 0.2) * PI * 4)
                const amount = clip((1 - q * q) * rim - 0.04 + weave + fold)
                plate.rect(u, v, pitch, (shell - ledge) / bands + 0.07, mix(seam, velvet, amount))
            }
            plate.rect(u, shell, pitch, base - shell, wood)
            plate.rect(u, shell, pitch, 0.42, mix(trim, frame, 0.69))
            if (abs(k) < 0.905) {
                const v = shell + 1.24 + 0.6 * bump
                plate.rect(u, v, pitch, base - v - 1.45, mix(cloth, p.ink, 0.62 + bump * 0.28))
                plate.rect(u, v, pitch, 0.65, mix(seam, p.ink, 0.32))
                plate.rect(u, v + 0.65, pitch, 0.37, mix(cloth, piping, 0.19))
                plate.rect(u, base - 1.9, pitch, 0.45, mix(seam, trim, 0.13))
            }
            if (abs(k) < 0.826 && s > 1.32) {
                plate.rect(
                    u,
                    shell + 3.1,
                    pitch,
                    base - shell - 6,
                    mix(cloth, p.ink, 0.56 + bump * 0.22 + 0.025 * sin(u * 2))
                )
                if (floor((u - l) * 1.12) % 2 === 0) plate.rect(u, shell + 2.15, pitch, 0.3, mix(seam, stitch, 0.32))
            }
        })
    }
    const sideY = round(top + h * 0.5)
    for (const d of [-1, 1]) {
        const u = round(x + d * (w + 1))
        const left = round(u - s * 1.32)
        // Project the other end of the armrest toward the same eye point
        // as the aisle. The nearer face covers the metal pivot.
        const t = a.view
        const far = t.point(u, sideY, t.recede(11 * s))
        g.line(...far, u, sideY, frame, round(2.3 * s))
        g.line(...far, u, sideY, mix(trim, frame, 0.35), max(1, round(1.5 * s)))
        g.rect(left, sideY, 2.7 * s, h * 0.44, p.ink)
        g.rect(left + 1, sideY, 2 * s, h * 0.18, woodTone(frame, trim))
        g.span(left + 1, sideY, 2 * s, trim)
        if (s >= 1.44) rivet(g, u, sideY + s * 2, trim, seam)
        if (film && s > 1.44) {
            g.oval(u, sideY - 1, 1.8 * s, 1.05 * s, p.stone)
            g.oval(u, sideY - 1, 1.34 * s, 0.86 * s, p.ink)
        }
    }
    if (s > 1.38) {
        g.rect(x - 7 * s, top + h * 0.62, 14 * s, 1, mix(shine, seam, 0.71))
        g.rect(x - 6 * s, top + h * 0.64, 12 * s, 2, p.ink)
        for (const d of [-1, 1]) rivet(g, x + d * w * 0.79, top + h * 0.74, trim, p.ink)
    }
    numberedPlate(g, x, top + h * 0.215, n, s, trim, p.ink)
}

const woodTone = (frame: number, trim: number) => mix(frame, trim, 0.29)
export function seating(a: Artwork) {
    const { p, front: g, view: t } = a
    const film = a.is('cinema'),
        dome = a.is('planetarium'),
        opera = a.is('opera')
    const velvet = dome ? 0x2e5188 : film ? 0x673455 : opera ? 0xb63537 : 0x9b293d
    const trim = dome || film ? 0x8caacb : 0xd29b5e
    const from = film ? 16 : 19
    const aisle = film ? 20 : 16
    const size = film ? 30 : 26
    // Number from the central aisle outwards. No random changes between
    // weather variants. Each row follows a shallow arc around the stage.
    for (let j = 0; j < 4; j++) {
        const z = from + 48 * j,
            s = t.scale(z)
        const base = t.v(t.base - 4, s)
        const prev = t.v(t.base - 13, s)
        const span = aisle * s
        g.rect(t.x - span, prev, span * 2, base - prev, mix(p.dark, velvet, 0.23))
        g.rect(t.x - span, base - 2 * s, span * 2, 3 * s, p.ink)
        for (const d of [-1, 1]) {
            const u = t.x + d * (aisle - 4) * s
            g.span(u - 2 * s, base - 2 * s, 4 * s, p.gold)
            g.glow(u, base - 2 * s, 10 * s, p.hot, 0.32)
        }
        for (let i = 11; i >= 0; i--)
            for (const d of [-1, 1]) {
                if (i === 7) continue
                const col = aisle + size * (i + 0.5) + (j % 2) * 3
                const u = t.u(t.x + d * col, s)
                if (u < -46 || u > W + 46) continue
                const v = base - (i + 0.5) ** 2 * 0.19 * s
                const h = (film ? 28 : 25) * s,
                    w = (size * 0.5 - 1.6) * s
                const n = i * 2 + (d === 1 ? 2 : 1)
                const beam = clip(1 - abs(u - t.x) / 253)
                const c = mix(velvet, p.ink, 0.083 + j * 0.079 + 0.19 * (1 - beam) + 0.049 * sin(j * 5.7 + i + d))
                upholstery(a, u, v - h, w, h, s, n, c, mix(trim, p.shade, 0.14 + j * 0.067), film)
                if (film && j >= 2 && (n + j * 3) % 7 === 0) {
                    const x = u + d * w,
                        y = v - h * 0.5
                    g.poly(
                        [
                            [x - 3 * s, y - 9 * s],
                            [x + 3 * s, y - 9 * s],
                            [x + 2 * s, y],
                            [x - 2 * s, y]
                        ],
                        0xbc354b
                    )
                    g.rect(x - 1, y - 9 * s, 2, 8 * s, 0xe3bf93)
                    g.oval(x, y - 9 * s, 3 * s, s, 0xe3bf93)
                    g.line(x, y - 9 * s, x + 2 * s, y - 14 * s, p.glass)
                } else if (!film && !dome && j >= 2 && (n + j * 3) % 9 === 0) {
                    const x = u - 3 * s,
                        y = v - h * 0.46
                    g.rect(x, y, 6 * s, 3 * s, 0xe2bb87)
                    g.span(x + 2, y + 2, 4 * s, 0x8f432e)
                    g.span(x + 2, y + 4, 2 * s, p.ink)
                }
            }
    }
}

export function proscenium(a: Artwork, x0: number, w: number, tint: number) {
    const { front: g, p, rng: r } = a
    const gold = mix(p.gold, 0xeda648, 0.67)
    for (const d of [-1, 1]) {
        const edge = x0 + d * (w - 9)
        for (let y = 0; y < 170; y++) {
            const f = y / 167,
                pinch = sin(f * PI * 0.83)
            const open = w - 12 + 39 * pinch
            const left = round(x0 + d * open)
            const span = abs((d > 0 ? W : 0) - left)
            for (let j = 0; j < span; j++) {
                const x = left + d * j
                const k = j / (0.79 + 0.22 * abs(f - 0.61))
                const fold = sin(k * 0.28 + 0.63 * sin(k * 0.07) + f * 0.2)
                const micro = sin((k + f) * 1.43) * 0.057
                const shadow = clip(0.5 + 0.4 * fold + micro + abs(f - 0.74) * 0.31)
                const c = mix(tint, p.ink, shadow)
                g.dot(x, y, j === 0 ? p.ink : j === 1 ? mix(gold, c, 0.52) : c)
            }
            if (y % 4 === 0) g.dot(left + d * 3, y, gold)
        }
        const u = edge + 41 * d
        for (let n = 0; n < 53; n++) {
            const x = u + n * d
            const y = 92 + 11 * sin(n * 0.062)
            g.rect(x, y - 1, 1, 5, p.ink)
            g.rect(x, y, 1, 3, n % 3 ? gold : 0xb96939)
            g.dot(x, y, p.sun)
        }
        g.oval(u, 97, 5, 4, mix(gold, p.ink, 0.4))
        g.oval(u - 1, 97, 3, 3, gold)
        for (let j = -3; j < 4; j++) {
            g.line(u, 99, u + j, 117 - abs(j), j % 2 ? gold : 0xb36d3b)
        }
        g.span(u - 3, 107, 7, p.sun)
    }
    const fabric = g.fine
    if (fabric) g.fine = undefined
    for (let u = x0 - w - 3; u < x0 + w + 4; u++) {
        const section = ((u - x0 + w + 3) / (2 * w + 6)) * 3
        const q = section - floor(section) - 0.5
        const h = round(12 + abs(sin(section * PI)) ** 0.8 * (abs(u - x0) < w / 3 ? 23 : 18))
        for (let y = 0; y < h; y++) {
            const stripe = sin((h - y) * 0.92 + q * (y - h) * 0.67)
            const c = mix(tint, p.ink, 0.21 + 0.51 * (0.53 + 0.47 * stripe))
            g.dot(u, y, y === h - 2 ? gold : y === h - 1 ? p.ink : c)
        }
        if (u % 3 === 0) g.rect(u, h, 1, r.int(1, 4), u % 2 ? gold : 0xab7244)
    }
    if (fabric) {
        g.fine = fabric
        const start = x0 - w - 3,
            span = (2 * w + 6) / 3
        fabric.columns(start, span * 3, (u, step) => {
            const phase = (u - start) / span
            const q = phase - floor(phase) - 0.5
            const h = 12 + abs(sin(phase * PI)) ** 0.8 * (abs(u - x0) < w / 3 ? 23 : 18)
            const bands = Math.ceil(h * 2.6)
            const contrast = 0.92 - 0.12 * abs(q)
            for (let j = 0; j < bands; j++) {
                const v = (j / bands) * h
                const fold = (h - v) * (0.86 - 0.52 * q) + 0.16 * sin(v * 0.53)
                const gloss = 0.25 * sin(fold) - 0.085 * cos(fold * 2 + 0.2) + 0.013 * sin((u + v) * 4)
                const color = mix(tint, p.ink, clip(0.42 + contrast * gloss + 0.22 * abs(q)))
                fabric.rect(u, v, step, h / bands + 0.06, color)
            }
            fabric.rect(u, h - 2.75, step, 0.62, mix(tint, gold, 0.34))
            fabric.rect(u, h - 1.9, step, 0.87, gold)
            fabric.rect(u, h - 1.04, step, 1.04, p.ink)
            if (floor(u * 2) % 3 === 0) fabric.rect(u, h - 1.96, step, 0.51, p.sun)
            if ((u + step) % 3 < step) {
                const length = 2.36 + 1.13 * sin(u * 3.74)
                fabric.rect(u, h - 0.46, 0.36, length, gold)
                fabric.oval(u - 0.34, h + length - 0.79, 0.21, 0.29, mix(gold, p.hot, 0.28))
                fabric.rect(u, h + length - 1.4, 0.25, 0.39, p.sun)
            }
        })
    }
}
export function stageProps(a: Artwork, cx: number) {
    const { front: g, p } = a
    const silver = mix(p.glass, p.stone, 0.4)
    const wire = 0x161426
    for (const d of [-1, 1]) {
        const x = cx + d * 95,
            y = 143
        g.poly(
            [
                [x - 13, y],
                [x - 7, y - 12],
                [x + 9, y - 12],
                [x + 13, y]
            ],
            wire
        )
        g.poly(
            [
                [x - 8, y - 11],
                [x + 8, y - 11],
                [x + 5, y - 3],
                [x - 12, y - 3]
            ],
            0x36324a
        )
        g.span(x - 8, y - 12, 18, silver)
        for (let j = 0; j < 5; j++) for (let i = 0; i < 3; i++) g.dot(x - 6 + j * 3 - i, y - 10 + 2 * i, p.ink)
        g.dot(x + 8, y - 4, 0x7af2be)
        g.glow(x, y, 19, p.ink, 0.36, 0.27)
    }
    g.oval(cx + 8, 146, 29, 2, 0x34202d)
    g.path(
        [
            [cx + 90, 142],
            [cx + 74, 139],
            [cx + 53, 140],
            [cx + 42, 144],
            [cx + 24, 146],
            [cx + 11, 145],
            [cx + 9, 143],
            [cx, 143]
        ],
        wire
    )
    g.line(cx, 89, cx, 142, wire, 2)
    g.line(cx + 1, 93, cx + 1, 138, silver)
    g.rect(cx - 1, 110, 4, 6, p.ink)
    g.span(cx - 1, 111, 4, silver)
    g.path(
        [
            [cx - 11, 144],
            [cx, 138],
            [cx + 11, 144]
        ],
        wire,
        2
    )
    g.line(cx, 138, cx, 147, 0x403143, 2)
    g.path(
        [
            [cx - 11, 91],
            [cx - 8, 98],
            [cx - 2, 100],
            [cx - 1, 134]
        ],
        wire
    )
    g.line(cx - 10, 91, cx + 8, 86, wire, 3)
    g.line(cx - 6, 90, cx + 7, 86, silver)
    g.oval(cx + 10, 86, 5, 4, p.ink)
    g.oval(cx + 10, 85, 4, 3, p.stone)
    g.oval(cx + 12, 85, 2, 3, silver)
    g.span(cx + 10, 83, 3, p.glass)
    if (g.fine) {
        const f = g.fine
        for (let j = -5; j <= 5; j++) {
            const rad = Math.sqrt(1 - (j / 5.5) ** 2)
            for (let i = -floor(rad * 5); i <= round(rad * 5); i++) {
                const u = cx + 11 + i * 0.55 + (j % 2) * 0.25
                const y = 85.5 + j * 0.47 - i * 0.1
                f.rect(u, y, 0.28, 0.25, mix(p.ink, silver, 0.19 + 0.025 * (i - j)))
            }
        }
        f.line(cx + 11.25, 82.4, cx + 12.85, 88.29, mix(p.glass, silver, 0.66), 0.38)
        f.line(cx + 8.55, 82.92, cx + 10.32, 89.1, p.ink, 0.48)
        f.line(cx - 6.2, 91.65, cx + 6.85, 87.86, p.stone, 0.28)
        f.line(cx + 0.38, 102.2, cx + 0.38, 109.9, p.glass, 0.26)
        f.rect(cx + 1.3, 112, 0.87, 0.49, p.hot)
    }
    for (let i = 0; i < 3; i++) {
        const x = cx + (i - 1) * 87
        g.rect(x - 4, 0, 8, 8, wire)
        g.line(x - 5, 6, x + 5, 6, silver)
        g.rect(x - 9, 8, 18, 7, wire)
        g.rect(x - 10, 12, 20, 9, 0x242337)
        g.span(x - 6, 14, 13, p.stone)
        for (let k = 0; k < 4; k++) g.span(x - 5, 14 + k * 2, 10, wire)
        const target = x - (i - 1) * 2
        g.oval(target, 22, 10, 4, wire)
        g.oval(target, 23, 7, 2, p.glass)
        g.glow(target, 24, 28, i === 0 ? 0x61baff : i === 1 ? 0xffcf7f : 0xff65a3, 0.42)
    }
}

export function deskKit(a: Artwork, g: Layer, x: number, y: number, w: number, s: number, slot: number) {
    const { view: t, p } = a
    const r = new Random(hash(a.key + '-' + slot))
    const steel = mix(p.stone, p.glass, 0.34)
    const near = y - 30 * s
    const board = mix(p.shade, 0xb06d43, p.night ? 0.35 : 0.56)
    g.rect(x + 3 * s, near + 3 * s, w - 6 * s, 6 * s, p.ink)
    g.rect(x + 4 * s, near + 3.5 * s, w - 8 * s, 3 * s, mix(p.ink, board, 0.36))
    if (slot % 3 !== 0) {
        g.rect(x + 5 * s, near + 4 * s, w * 0.38, 2 * s, board)
        g.span(x + 6 * s, near + 5 * s, w * 0.35, p.glass)
    }
    g.span(x + 4 * s, near + 8 * s, w - 8 * s, steel)
    for (const u of [x + 3, x + w - 4 * s]) {
        g.rect(u, near + 3 * s, 2.6 * s, 27 * s, 0x292832)
        g.rect(u + 1, near + 3 * s, s, 24 * s, steel)
        g.rect(u - 1, y - 2 * s, 3 * s, 2 * s, p.ink)
        rivet(g, u + 1, near + 5 * s, p.glass, p.ink)
    }
    const v = near - 2 * s
    const far = t.recede(23 * s)
    const center = t.u(x + w * 0.52, (1 + far) / 2)
    for (let i = 0; i < 3; i++) {
        const u = r.int(round(x + 1), round(x + w * 0.71))
        g.span(u, near + 1, r.int(2, 7), mix(board, p.sun, 0.31))
    }
    if (slot % 4 === 2 || slot % 7 === 0) {
        const dx = center - w * 0.31,
            wide = w * 0.58
        g.rect(dx, v - 3 * s, wide, 3 * s, slot % 2 ? 0x365573 : 0x69404a)
        g.rect(dx + s, v - 2 * s, wide - 2 * s, s, 0xf1cd8c)
        g.poly(t.plane(dx, dx + wide, v - 3 * s, t.recede(7 * s), 1), mix(steel, p.sun, 0.6))
        if (s > 1.3) {
            g.span(dx + 4 * s, v - 4 * s, wide * 0.4, p.stone)
            g.rect(dx + wide * 0.76, v - 2 * s, s, s * 2, 0xb03537)
        }
    } else if (slot % 3 === 1) {
        g.rect(center - 6 * s, v - 2 * s, 11 * s, 3 * s, p.ink)
        g.rect(center - 6 * s, v - 3 * s, 11 * s, 2 * s, 0x487076)
        g.span(center - 4 * s, v - 2 * s, 6 * s, p.glass)
        g.line(center, v + 1, center + 9 * s, v + 2, p.gold)
        g.dot(center + 9 * s, v + 2, p.ink)
    } else if (slot % 6 === 3) {
        g.rect(center - 2 * s, v - 9 * s, 4 * s, 9 * s, 0x395b75)
        g.rect(center - s, v - 9 * s, 1, 8 * s, p.glass)
        g.rect(center - 2 * s, v - 9 * s, 4 * s, 1, p.sun)
        g.span(center - 2 * s, v - 6 * s, 4 * s, p.ink)
    }
}

export function satchel(a: Artwork, g: Layer, x: number, y: number, s: number, brown: boolean) {
    const { p } = a
    const width = 15 * s,
        height = 14 * s,
        u = x - width * 0.5,
        v = y - height
    const leather = mix(brown ? 0x9b4c30 : 0x3d5870, p.ink, 0.29)
    const highlight = mix(leather, p.glass, 0.38)
    g.glow(x, y, width, p.ink, 0.44, 0.23)
    g.path(
        [
            [x - 4 * s, v],
            [x - 3 * s, v - 3 * s],
            [x + 2 * s, v - 3 * s],
            [x + 4 * s, v]
        ],
        p.ink,
        round(1.7 * s)
    )
    g.span(x - 2 * s, v - 3 * s, s * 5, highlight)
    g.rect(u - 1, v, width + 2, height + 1, p.ink)
    g.fade(u + 1, v + 1, width - 1, height - 1, highlight, leather, 9)
    g.rect(u + s, v + s, width - 2 * s, 5 * s, leather)
    g.span(u + s, v + 6 * s, width - 2 * s, p.ink)
    g.span(u + 2 * s, v + 5 * s, width - 4 * s, highlight)
    for (const d of [-1, 1]) {
        const off = x + d * 4 * s
        g.rect(off - s, v + 1, 2 * s, 12 * s, p.ink)
        g.rect(off - s + 1, v + 1, s, 11 * s, leather)
        g.rect(off - s, v + 6 * s, 2 * s, 2 * s, p.gold)
        g.dot(off, v + 7 * s, p.ink)
    }
    g.rect(x - 1.5 * s, v + 2 * s, 3 * s, 2 * s, p.glass)
    g.rect(u + width - 1, v + height * 0.61, s, 3 * s, p.hot)
}

export function porcelain(a: Artwork, u: number, y: number, s: number, variant: number, full: boolean) {
    const { p, front: g } = a
    const cream = mix(0xf4dec7, p.sun, 0.32)
    const stone = mix(cream, p.shade, 0.55)
    const china = variant % 2 ? 0x4c6382 : 0xba8145
    g.oval(u, y + 2 * s, 10 * s, 3 * s, p.ink)
    g.oval(u, y + s, 10 * s, 3.1 * s, stone)
    g.oval(u, y, 10 * s, 3.35 * s, cream)
    g.oval(u, y, 9 * s, 2.9 * s, china)
    g.oval(u, y, 8 * s, 2.5 * s, cream)
    g.oval(u, y, 6.8 * s, 1.9 * s, mix(cream, stone, 0.49))
    if (full) {
        const baked = variant % 3
        const sauce = [0x965234, 0xc6863b, 0x9d5244][baked]
        g.oval(u - 2 * s, y - s, 5 * s, 2.3 * s, sauce)
        for (let j = -2; j <= 2; j++) {
            g.span(u + j * s, y - s * (baked === 1 ? 2 : 1), s, j % 2 ? p.lit : 0xab5039)
        }
        for (let k = -1; k <= 1; k++) {
            const x = u + 3 * s + abs(k) * 2 * s,
                v = y - 2 * s + k * s
            g.oval(x, v, 1.4 * s, 1.1 * s, k === 1 ? 0xc54434 : 0x6c9142)
            g.dot(x - 1, v - 1, p.sun)
        }
    } else {
        g.poly(
            [
                [u - 6 * s, y],
                [u + s, y - 5 * s],
                [u + 5 * s, y + s]
            ],
            0x823949
        )
        g.line(u + s, y - 5 * s, u - 2 * s, y, p.gold)
    }
    for (const d of [-1, 1]) {
        const x = u + d * 11.7 * s
        g.line(x, y - 2 * s, x - d * s, y + 4 * s, p.glass)
        if (d < 0) {
            g.span(x - 1, y - 1 * s, 3, p.glass)
            if (s > 1.24) for (const k of [-1, 1]) g.rect(x + k, y - 2.5 * s, 1, 2 * s, p.glass)
        } else g.rect(x - 1, y - 2.4 * s, 1, 3 * s, p.stone)
    }
}
export function stemware(a: Artwork, x: number, y: number, s: number, full: boolean) {
    const { p, front: g } = a
    const glass = mix(p.glass, p.ink, 0.19)
    g.oval(x, y, 3 * s, s, glass)
    g.span(x - 2 * s, y, s * 4, p.ink)
    g.rect(x, y - 9 * s, max(1, s * 0.62), 9 * s, glass)
    const top = y - 13 * s
    g.oval(x, top, 3.3 * s, 5 * s, glass)
    g.oval(x, top - 0.38 * s, 2.7 * s, 4 * s, 0x50313b)
    if (full) {
        g.oval(x, top + s, 2.4 * s, 2.7 * s, 0x89203a)
        g.oval(x, top - 0.6 * s, 2.4 * s, s, 0xd05556)
    }
    g.span(x - 2.5 * s, top - 3 * s, 5 * s, glass)
    g.rect(x - s, top - 2 * s, 1, 3 * s, p.sun)
}
