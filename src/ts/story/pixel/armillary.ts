import { Artwork, Layer, mix, sin, cos, abs, sqrt, PI, type Point } from './paints'
import { turned, arc } from './lathe'
import { taper } from './supper'
import { timber, lip } from './surface'

const copper = 0xb77a41,
    gold = 0xffbf60,
    shine = 0xffe6a1,
    patina = 0x513035
type Vec = [number, number, number]
type Track = { path: Vec[]; tint: number; thick: number; engraved: boolean }
const lean = 0.42
export function orbit(g: Layer, x: number, y: number, r: number, time: number, ink: number) {
    if (g.outside(x, r * 1.25)) return
    const tracks: Track[] = []
    // Project each graduated ring separately. Draw the back half of
    // the meridians before the globe, and the front half afterwards.
    function ring(radius: number, tilt: number, angle: number, tint: number, thick: number, engraved = false) {
        const path: Vec[] = []
        const ca = cos(angle),
            sa = sin(angle),
            ct = cos(tilt),
            st = sin(tilt)
        const cl = cos(lean),
            sl = sin(lean)
        for (let i = 0; i <= 80; i++) {
            const t = (i * PI) / 40,
                u = radius * cos(t),
                v = radius * sin(t)
            const px = u * ca - v * sa * ct,
                py = v * st,
                pz = u * sa + v * ca * ct
            const screenX = px * cl - py * sl,
                screenY = px * sl + py * cl
            path.push([x + r * screenX, y + r * (screenY * 0.959 + pz * 0.282), pz])
        }
        tracks.push({ path, tint, thick, engraved })
    }
    const turn = time * 0.29
    ring(1.04, PI / 2, 0, gold, 1.95, true)
    ring(0.88, PI / 2, turn, 0xc2853e, 1.29)
    ring(0.88, PI / 2, turn + PI / 2, 0xce9249, 1.39)
    ring(0.85, 0, 0, 0xeca84c, 1.03)
    ring(0.93, -0.62, turn - 0.62, 0xf9ad4e, 3.49, true)
    const draw = (front: boolean) => {
        for (const { path, tint, thick, engraved } of tracks)
            for (let j = 1; j < path.length; j++) {
                const [u, v, z] = path[j - 1],
                    [u1, v1, z1] = path[j]
                if (z + z1 >= 0 !== front) continue
                const c = mix(tint, patina, 0.21 + 0.3 * sin(j * 0.16 + 0.2) + (front ? 0 : 0.35))
                g.line(u, v + 0.56, u1, v1 + 0.56, patina, thick + 0.78)
                g.line(u, v, u1, v1, c, thick)
                if (engraved) {
                    g.line(u, v, u1, v1, shine, 0.55)
                    if (j % 2 === 1) g.dot(u + 0.72, v + 0.94, j % 4 === 1 ? ink : shine)
                }
            }
    }
    draw(false)
    g.line(x + sin(lean) * r, y - cos(lean) * r, x - sin(lean) * r, y + cos(lean) * r, patina, 3)
    g.line(x + sin(lean) * r, y - cos(lean) * r, x - sin(lean) * r, y + cos(lean) * r, shine, 1.11)
    for (const d of [-1, 1]) {
        g.oval(x + sin(lean) * r * d * 1.08, y - d * cos(lean) * r * 1.035, 2.5, 2.5, copper)
        g.oval(x + sin(lean) * r * d * 1.08 - 0.5, y - d * cos(lean) * r * 1.035 - 0.5, 1.6, 1.6, shine)
    }
    const b = r * 0.596
    g.oval(x, y, b, b, 0x172935)
    g.oval(x - 1, y - 1, b * 0.96, b * 0.96, 0x285263)
    const land = (pts: Point[]) =>
        g.poly(
            pts.map(([u, v]) => [x + b * u, y + b * v]),
            0xa39057
        )
    land([
        [-0.7, -0.43],
        [-0.52, -0.77],
        [-0.24, -0.86],
        [-0.13, -0.63],
        [-0.03, -0.46],
        [-0.26, -0.4],
        [-0.03, -0.31],
        [-0.31, -0.08],
        [-0.38, 0.28],
        [-0.56, 0.03]
    ])
    land([
        [-0.38, 0.17],
        [-0.22, 0.13],
        [0.05, 0.36],
        [-0.06, 0.47],
        [-0.19, 0.76],
        [-0.34, 0.71],
        [-0.47, 0.24]
    ])
    land([
        [0.02, -0.71],
        [0.27, -0.8],
        [0.49, -0.55],
        [0.64, -0.62],
        [0.82, -0.32],
        [0.65, -0.1],
        [0.48, -0.22],
        [0.22, 0.04],
        [0.05, -0.23],
        [0.19, -0.37]
    ])
    land([
        [0.22, 0.03],
        [0.35, -0.06],
        [0.53, 0.08],
        [0.48, 0.26],
        [0.3, 0.62],
        [0.12, 0.29]
    ])
    for (const f of [-0.56, 0, 0.56]) {
        const w = b * sqrt(1 - f * f)
        arc(g, x, y + b * f, w, w * 0.17, 0x847459, 0.11, 3.05, 0.47)
    }
    g.glow(x - b * 0.37, y - b * 0.48, b * 1.14, shine, 0.36)
    g.glow(x + b * 0.53, y + b * 0.72, b * 0.97, ink, 0.59)
    draw(true)
    for (const t of [turn + PI * 0.56, turn + PI * 1.61]) {
        const u = x + cos(t) * r * 1.11,
            v = y + sin(t) * r * 0.29
        if (sin(t) < 0 && abs(u - x) < b) continue
        g.oval(u, v, 2.72, 2.72, patina)
        g.oval(u - 1, v - 0.65, 2, 2, gold)
        g.dot(u - 1.5, v - 1, shine)
    }
}

export function studyDesk(a: Artwork) {
    const { front: g, p, rng: r } = a
    for (const x of [139, 221, 303]) {
        timber(a, g, x, 186, 80, 29, patina)
        timber(a, g, x + 2, 188, 76, 24, 0x693931)
        timber(a, g, x + 6, 190, 68, 18, 0x4e2f32)
        for (const d of [-1, 1]) {
            const u = x + 39 + d * 17
            arc(g, u, 198, 4, 4, gold, 0, PI, 1.32)
            for (const i of [-1, 1]) g.oval(u + i * 4, 198, 1.79, 1.65, copper)
        }
    }
    lip(a, g, 142, 186, 236, 17)
    turned(
        g,
        285,
        132,
        [
            [0, 3],
            [5, 6, 0.39],
            [9, 4],
            [11, 8, 0.44],
            [14, 6],
            [18, 3],
            [23, 5],
            [27, 14, 0.3],
            [29, 20],
            [33, 20, -0.23],
            [34, 18]
        ],
        copper,
        p.ink,
        shine,
        0.21
    )
    g.animate('orrery', 285, 93, 39, gold)
    for (let i = 0; i < 5; i++) {
        const width = r.int(32, 55),
            x = 158 + r.int(-11, 8),
            y = 159 - i * 7
        const c = r.one([0x305454, 0x702332, 0x544878, 0x623c29])
        g.rect(x, y, width, 8, c)
        g.rect(x + 3, y + 2, width - 3, 4, 0xcc9666)
        g.span(x + 4, y + 3, width - 6, shine)
        g.rect(x, y, 4, 8, c)
        g.span(x + 1, y + 3, 3, gold)
    }
    taper(a, 340, 166, 2.78)
    g.poly(
        [
            [205, 169],
            [218, 154],
            [249, 150],
            [273, 169]
        ],
        patina
    )
    for (let j = 0; j < 4; j++) {
        const x = 213 + j * 1.4,
            y = 166 - j
        g.poly(
            [
                [x, y],
                [x + 3, y - 16],
                [x + 37, y - 17],
                [x + 47, y + 1]
            ],
            j % 2 ? 0xe5bc87 : 0x9b6f46
        )
    }
    for (let j = 0; j < 5; j++) g.span(226, 149 + 3 * j, r.int(8, 24), patina)
    g.line(246, 158, 231, 143, 0x45272a, 2)
    g.line(246, 158, 244, 155, gold, 0.7)
    g.oval(221, 146, 4, 1.3, p.ink)
    turned(
        g,
        222,
        137,
        [
            [0, 3],
            [3, 5, 0.28],
            [7, 5],
            [10, 4, -0.23]
        ],
        0x313249,
        p.ink,
        shine,
        0.22
    )
    g.glow(306, 151, 59, 0xffb841, 0.32, 0.77)
    g.animate('motes', 252, 34, 123, gold, 133)
}

export function formula(g: Layer, x: number, y: number, r: number, time: number, tint: number, ink: number) {
    if (g.outside(x, r * 1.4)) return
    const z = y + sin(time * 1.62) * 3
    g.glow(x, z - 1, r * 1.78, tint, 0.28, 0.97)
    for (let i = 0; i < 2; i++) {
        const rho = r * (i === 0 ? 1.08 : 0.77)
        const f = (i === 1 ? 1 : -1) * time * 0.35
        g.ring(x, z, rho, mix(tint, ink, 0.19), 0.84)
        for (let j = 0; j < 6; j++) {
            const t = f + (j * PI) / 3,
                dx = cos(t),
                dy = sin(t)
            const u = x + dx * rho,
                v = z + dy * rho
            g.line(u, v, x + cos(t + (PI * 2) / 3) * rho, z + sin(t + (PI * 2) / 3) * rho, tint, 0.78)
            g.oval(u, v, 1.73, 1.73, 0xffeca0)
            if (i === 0) arc(g, x, z, rho + 2, rho + 2, gold, t + 0.06, t + 0.43, 0.77)
        }
    }
    const cx = x + sin(time * 0.91) * 2,
        high = z + cos(time * 2.71) * 1.8
    const side = r * (0.24 + 0.16 * abs(cos(time)))
    for (let j = 0; j < 4; j++) {
        const t = (j * PI) / 2 + time
        const v1 = sin(t),
            v2 = sin(t + PI * 0.5)
        if (v1 + v2 < 0) continue
        const u1 = cx + side * cos(t),
            u2 = cx + side * cos(t + PI / 2)
        g.poly(
            [
                [cx, high - r * 0.68],
                [u1, high + v1 * r * 0.09],
                [u2, high + v2 * r * 0.09]
            ],
            mix(0x55eccf, 0x8f95ff, 0.54 + 0.43 * sin(t))
        )
        g.poly(
            [
                [cx, high + r * 0.59],
                [u1, high + v1 * r * 0.09],
                [u2, high + v2 * r * 0.09]
            ],
            mix(0x285bac, 0x4f42ab, 0.34 + 0.28 * cos(t))
        )
        g.line(cx, high - 0.68 * r, u2, high + v2 * r * 0.09, 0xffffff, 0.7)
        g.line(cx, high + 0.59 * r, u1, high + v1 * r * 0.09, tint, 0.69)
    }
    g.glow(cx, high, r * 0.59, tint, 0.61)
    g.oval(cx, high, 2, 2, 0xfffdf3)
    for (let i = 0; i < 12; i++) {
        const t = (i * PI) / 6 + time * 0.84
        g.oval(x + cos(t) * r * 1.57, z + sin(t) * r * 0.36 + 14 * sin(i * 0.91 + time * 0.85), 1.13, 1.13, tint)
    }
}
