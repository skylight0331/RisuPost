import { type Artwork, type Point, mix, sin, cos, PI, W, H } from './paints'
import { palm, hedge } from './grove'
import { metal } from './surface'

// A low camera looking out from behind the sunbeds. The canopy, ribs,
// table and chairs share the same rotated ground plane and waterline.
export function sundeck(a: Artwork) {
    const { front: g, p, horizon: h, rng: r } = a
    const sea = mix(p.dark, 0x15bbce, 0.28 + 0.65 * p.light)
    const caustic = mix(sea, p.mint, 0.42),
        sky = mix(p.air, p.glass, 0.51)
    const chrome = mix(p.stone, p.glass, 0.7),
        white = mix(p.glass, 0xfffbe6, 0.76 * p.light)
    const orange = mix(p.shade, 0xe63d3f, 0.41 + 0.54 * p.light)
    const wood = mix(p.dark, 0x965039, p.light * 0.83)
    const deck = mix(p.stone, white, 0.62)
    // A strip of ocean is visible beyond the infinity edge.
    const lip = h + 17,
        edge = (y: number) => 310 - (y - lip) * 1.46
    g.rect(0, lip - 2, W, 3, p.shade)
    g.rect(0, lip - 2, W, 1, white)
    g.fade(0, lip, W, H - lip, mix(sea, sky, 0.27), mix(sea, p.sky, 0.4), 36)
    for (let i = 0; i < 560; i++) {
        const x = r.int(0, W),
            y = r.int(lip, H),
            z = (y - lip) / (H - lip)
        const c = mix(sea, i % 3 === 0 ? p.dark : caustic, r.unit() * 0.55)
        const len = r.int(1, 12) * (1 + z)
        g.span(x, y, len, c)
        if (i % 3 === 0) g.line(x + len, y, x + len + 3, y - 1 - z, c, 0.58)
    }
    for (let k = 0; k < 210; k++) {
        const x = r.int(85, W),
            y = r.int(lip, H)
        g.line(x, y, x + r.int(1, 12), y + sin(k) * 1.4, mix(sea, p.sun, k % 13 === 0 ? 0.72 : 0.27), 0.54)
    }
    g.animate('pool-light', 326, lip, 118, caustic, H - lip)
    for (let j = lip; j < H; j++) {
        const k = (j - h) / (H - h)
        g.span(0, j, edge(j) + 16 * k, mix(p.shade, sea, 0.48))
        g.span(0, j, edge(j) + 12 * k, mix(white, deck, 0.3))
        g.span(0, j, edge(j), mix(deck, p.shade, k * 0.56 + r.unit() * 0.03))
    }
    for (let i = 0; i < 32; i++) {
        const yy = h + 1 / (1 / 16 - i * 0.00204)
        if (yy < lip || yy > H) continue
        g.line(-2, yy, edge(yy), yy, mix(p.ink, deck, 0.5), 0.54)
        g.line(-2, yy + 0.68, edge(yy), yy + 0.68, mix(deck, p.glass, 0.5), 0.48)
        const d = (yy - h) * 0.34
        for (let x = (i % 2) * 0.5 * d; x < edge(yy); x += d) {
            const len = (yy - h) ** 2 * 0.00185
            g.line(x, yy, x + ((x - 309) * len) / (yy - h), yy + len, mix(p.dark, deck, 0.44), 0.36)
        }
    }
    g.line(edge(lip), lip, edge(H), H, white, 1.27)
    for (let i = 0; i < 95; i++) {
        const y = r.int(lip, 255),
            x = r.int(0, edge(y))
        g.span(x, y, r.int(2, 10), mix(deck, i % 3 ? wood : p.gold, 0.34))
    }
    for (const t of [193, 214]) {
        const x = edge(t) - 5,
            k = (t - h) * 0.5
        const path: Point[] = [[x, t]]
        for (let i = 0; i <= 20; i++) {
            const angle = PI * (1 - i / 20)
            path.push([x + (1 + cos(angle)) * k * 0.36, t - k * (0.27 + 0.75 * sin(angle))])
        }
        path.push([x + k * 0.72, t + 5])
        g.oval(x, t, 3.8, 1.41, p.dark)
        g.oval(x - 0.24, t - 0.56, 3.23, 1, chrome)
        g.path(path, p.dark, 2.9)
        g.path(path, chrome, 1.92)
        g.path(path, p.sun, 0.67)
        for (let i = 0; i < 17; i++) {
            const y = t + 3 + i,
                u = x + k * 0.72 + sin(i * 0.94) * 1.6 - i * 0.29
            g.span(u, y, 3.6, mix(sea, i % 3 === 0 ? chrome : p.dark, 0.4))
        }
    }
    for (const j of [1, 4])
        g.line(edge(193) + (193 - h) * 0.36 - 4, 193 + j, edge(214) + (214 - h) * 0.36 - 4, 214 + j, chrome, 1.65)
    palm(a, g, 27, 193, 126)
    hedge(a, g, 189, -17, 28, 22)
    const pt = (x: number, z: number, y = 0): Point => {
        const s = 284 / (4.06 + z * 0.96 - x * 0.28)
        return [116 + (x * 0.96 + z * 0.28) * s, h + (1.17 - y) * s]
    }
    const plate = (x: number, z: number, y: number, w: number, l: number, rise: number, c: number) => {
        g.poly([pt(x, z, y), pt(x + w, z, y), pt(x + w, z + l, y + rise), pt(x, z + l, y + rise)], c)
    }
    const sunshade = (x: number, z: number) => {
        const [u, b] = pt(x, z),
            k = (b - h) / 1.17
        const tip = pt(x, z, 2.22)
        const rim = (t: number, l = 1): Point =>
            pt(x + 1.15 * cos(t) * l, z + 1.15 * sin(t) * l, 2.22 - (0.18 * l + 0.26 * l * l))
        for (let i = -19; i <= 19; i++) {
            const y = b + 6 + i,
                radius = k * 1.25 * Math.sqrt(1 - (i / 19) ** 2)
            for (let x = u + 7 - radius; x < u + 7 + radius; x++) {
                g.shade(x, y, p.shade, x > edge(y) ? 0.2 : 0.46)
            }
        }
        g.oval(u, b, k * 0.22, k * 0.047, p.ink)
        g.oval(u, b - 1, k * 0.21, k * 0.04, chrome)
        metal(a, g, u - 1.74, tip[1] - 4, 3.48, b - tip[1] + 4, wood)
        // At eye level the far edge is visible through the underside.
        // Paint rear skirt, dark ribs, upper cloth, then the front skirt.
        const angle = (i: number) => ((i - 0.5) * PI) / 6
        const valance = (i: number) => {
            const t = angle(i),
                d = PI / 6
            const [lx, ly] = rim(t),
                [rx, ry] = rim(t + d)
            const back = sin(t + 0.26) > 0
            const bottom: Point[] = []
            for (let j = 0; j <= 12; j++) {
                const f = j / 12
                bottom.push([lx + (rx - lx) * f, ly + (ry - ly) * f + k * (0.085 + 0.048 * sin(f * PI))])
            }
            const color = mix(i % 2 ? white : orange, p.shade, back ? 0.42 : 0.21 + 0.16 * cos(t))
            g.poly([[lx, ly], ...bottom, [rx, ry]], color)
            g.path(bottom, mix(white, p.gold, 0.25), 0.83)
            g.line(lx, ly, rx, ry, mix(color, p.sun, 0.37), 0.51)
            g.line(lx, ly, ...bottom[0], mix(color, p.sun, 0.24), 0.47)
        }
        const shade = (i: number) => {
            const t = angle(i),
                d = PI / 6
            const cloth = mix(i % 2 ? white : orange, p.shade, 0.1 + 0.145 * cos(t))
            for (let j = 0; j < 6; j++) {
                const f = j / 6,
                    l = (j + 1) / 6
                g.poly([rim(t, f), rim(t + d, f), rim(t + d, l), rim(t, l)], mix(cloth, p.sky, 0.1 * l * l))
                g.line(...rim(t, f), ...rim(t, l), mix(cloth, p.glass, 0.37), 0.64)
            }
        }
        for (let i = 0; i <= 6; i++) {
            shade(i)
            valance(i)
        }
        const crown = pt(x, z, 1.888)
        for (let i = 0; i < 12; i++) {
            const t = angle(i)
            const far = sin(t) > 0
            g.poly([crown, rim(t), rim(t + PI / 6)], mix(i % 2 ? white : orange, p.shade, far ? 0.55 : 0.38))
            g.line(...crown, ...rim(t), wood, 1.41)
            g.line(...crown, ...rim(t), chrome, 0.43)
        }
        metal(a, g, u - 1.66, crown[1], 3.4, k * 0.44, wood)
        for (let i = 0; i < 12; i++) {
            const [rx, ry] = rim(angle(i))
            const dest: Point = [u + (rx - u) * 0.64, crown[1] + (ry - crown[1]) * 0.67]
            g.line(...pt(x, z, 1.59), ...dest, wood, 1.25)
            g.line(...pt(x, z, 1.59), ...dest, chrome, 0.39)
        }
        for (let i = 6; i <= 12; i++) shade(i)
        for (let i = 6; i <= 12; i++) valance(i)
        g.oval(...tip, 3.42, 2.61, wood)
        g.oval(tip[0] - 0.92, tip[1] - 0.94, 1.83, 1.02, chrome)
        g.oval(u, tip[1] + k * 0.6, 3.6, 1.91, wood)
    }
    sunshade(-0.024, 0.68)
    const chair = (cx: number, z: number, c: number) => {
        const fabric = mix(c, white, 0.16),
            left = cx - 0.398,
            w = 0.796
        plate(left - 0.054, z - 0.04, 0, w + 0.21, 1.81, 0, mix(wood, p.dark, 0.68))
        for (const x of [left, left + w]) {
            for (const j of [0.07, 1.46]) {
                g.line(...pt(x, z + j), ...pt(x, z + j + 0.12, 0.28), p.ink, 3.25)
                g.line(...pt(x, z + j), ...pt(x, z + j + 0.12, 0.28), wood, 2)
            }
            g.line(...pt(x, z, 0.233), ...pt(x, z + 1.79, 0.233), p.ink, 4.2)
            g.line(...pt(x, z, 0.26), ...pt(x, z + 1.8, 0.26), wood, 3.25)
        }
        plate(left, z, 0.26, w, 1.8, 0, white)
        for (let j = 0; j < 9; j++) plate(left + (j * w) / 9, z, 0.29, w / 9, 1.8, 0, j % 2 ? white : fabric)
        for (let j = 0; j < 6; j++) plate(left, z + 0.71 + j * 0.18, 0.29, w, 0.009, 0, mix(fabric, p.shade, 0.47))
        for (const x of [left, left + w]) {
            g.line(...pt(x, z + 0.06, 0.236), ...pt(x, z + 0.82, 0.551), wood, 2.61)
            g.oval(...pt(x, z + 0.08, 0.236), 1.62, 1.42, chrome)
        }
        // Backrest seen from the reverse. The cheek rails brace the tilt.
        for (let j = 0; j < 9; j++)
            plate(left + (j * w) / 9, z, 0.925, w / 9, 0.55, -0.64, mix(j % 2 ? white : c, p.shade, 0.29))
        for (let row = 1; row < 38; row++) {
            const t = row / 38
            const b = pt(left, z + t * 0.55, 0.925 - 0.64 * t),
                e = pt(left + w, z + t * 0.55, 0.925 - 0.64 * t)
            g.line(...b, ...e, mix(white, p.shade, row % 4 ? 0.42 : 0.61), 0.146)
        }
        for (const x of [left, left + w]) {
            g.line(...pt(x, z, 0.94), ...pt(x, z + 0.55, 0.257), p.ink, 3.62)
            g.line(...pt(x, z, 0.94), ...pt(x, z + 0.55, 0.257), wood, 2.42)
            g.line(...pt(x, z, 0.94), ...pt(x, z + 0.55, 0.257), p.lit, 0.6)
            g.line(...pt(x, z + 0.005, 0.91), ...pt(x, z + 0.25, 0.3), wood, 2.06)
        }
        for (const q of [0.025, 0.57, 0.92]) {
            const a = pt(left, z + q * 0.55, 0.927 - q * 0.643),
                b = pt(left + w, z + q * 0.55, 0.927 - q * 0.643)
            g.line(...a, ...b, p.dark, 3.53)
            g.line(...a, ...b, wood, 2.73)
            g.line(...a, ...b, p.lit, 0.62)
            g.oval(...a, 1.51, 0.95, chrome)
        }
        if (c === orange) {
            const [x, y] = pt(cx - 0.046, z, 0.947)
            g.poly(
                [
                    [x - 16, y],
                    [x + 16, y],
                    [x + 15, y + 21],
                    [x - 13, y + 20]
                ],
                white
            )
            for (let j = 0; j < 9; j++) {
                const u = x - 14 + j * 3.4
                g.line(u, y, u + 0.8, y + 20, mix(white, p.shade, j % 2 ? 0.08 : 0.18), 1.72)
                g.line(u + 1, y + 20, u + 1.8, y + 23, white, 0.64)
            }
            for (let j = 0; j < 2; j++) g.line(x - 13, y + 16 + 2 * j, x + 14, y + 17 + 2 * j, orange, 0.86)
        }
    }
    chair(-0.66, 0.13, mix(sea, p.shade, 0.28))
    const [x, y] = pt(-0.092, 0.25, 0.43)
    metal(a, g, x - 1.45, y, 3, pt(-0.092, 0.25)[1] - y, chrome)
    g.oval(x, pt(-0.092, 0.25)[1], 11, 1.9, wood)
    g.oval(x, y, 18, 4, wood)
    g.oval(x, y - 1.4, 18, 3.5, white)
    for (let j = 0; j < 2; j++) {
        const u = x + j * 12 - 6
        g.poly(
            [
                [u - 4, y - 13],
                [u + 4, y - 13],
                [u + 2.65, y - 2],
                [u - 2.55, y - 2]
            ],
            white
        )
        g.rect(u - 2.9, y - 11, 5.61, 8.47, j ? orange : p.gold)
        g.oval(u + 1.78, y - 11.48, 3, 2.83, mix(p.gold, j ? orange : 0x8fb641, 0.42))
        g.line(u, y - 9, u - 2, y - 18, p.shade, 0.75)
        g.line(u - 2, y - 18, u + 1, y - 19, p.shade, 0.61)
        g.line(u - 1.86, y - 9, u - 1.67, y - 3, white, 0.67)
    }
    chair(0.64, 0.22, orange)
    g.poly(
        [
            [396, 213],
            [447, 196],
            [512, 196],
            [512, 234],
            [413, 228]
        ],
        mix(sea, p.dark, 0.46)
    )
    g.poly(
        [
            [400, 206],
            [512, 186],
            [512, 229],
            [400, 219]
        ],
        p.shade
    )
    g.poly(
        [
            [400, 206],
            [470, 184],
            [512, 184],
            [512, 214]
        ],
        deck
    )
    g.line(400, 206, 512, 214, white, 1.52)
    palm(a, g, 485, 204, 171)
    hedge(a, g, 207, 435, 526, 28)
}
