import { type Artwork, type Layer, type Point, abs, max, min, floor, mix } from './paints'

/** The roof and the far axle slip toward the vanishing point. The signed
 * offset also selects the visible flank, without reversing the lights. */
export function vehicleEnd(
    a: Artwork,
    g: Layer,
    x: number,
    y: number,
    w: number,
    offset: number,
    paint: number,
    rear = false,
    model = 0
) {
    if (g.outside(x, w + abs(offset))) return
    const { p } = a,
        detail = w >= 11,
        s = w / 64
    const lights = p.night || p.obscure
    const head = rear ? 0xff4639 : lights ? 0xfff4cc : 0xdddcd2
    const color = mix(p.shade, paint, 0.5 + 0.38 * p.light)
    const shadow = mix(color, p.ink, 0.68),
        edge = mix(color, p.glass, 0.51),
        glass = mix(0x102343, p.ink, 0.4)
    if (w < 5.3) {
        g.rect(x - w * 0.44, y - w * 0.53, w * 0.88, w * 0.5, shadow)
        g.rect(x - w * 0.28, y - w * 0.67, w * 0.56, w * 0.36, color)
        for (const i of [-1, 1]) g.rect(x + i * w * 0.37 - 0.23, y - w * 0.33, 0.67, 0.51, head)
        return
    }
    const shift = offset / s,
        d = offset > 0 ? 1 : -1,
        k = abs(shift)
    const bus = model === 3,
        tall = bus || model === 1,
        h = bus ? 73 : tall ? 54 : 46
    const hood = rear ? 5 : 10
    const q = (u: number, v: number, z = 0): Point => [x + (u + shift * z) * s, y - (v + hood * z) * s]
    const poly = (color: number, ...nodes: number[][]) =>
        g.poly(
            nodes.map(([u, v, t]) => q(u, v, t)),
            color
        )
    const line = (u: number, v: number, b: number, c: number, col: number, r = 1) =>
        g.line(...q(u, v), ...q(b, c), col, max(0.32, s * r))
    const rect = (u: number, v: number, width: number, height: number, c: number) =>
        g.rect(x + u * s, y - (v + height) * s, width * s, height * s, c)
    const flank = (u: number, v: number, t: number) => q(u * d, v, t)
    const side = (c: number, ...nodes: number[][]) =>
        g.poly(
            nodes.map(([u, v, z]) => flank(u, v, z)),
            c
        )
    const near = bus ? 0.05 : rear ? 0.09 : 0.2,
        far = bus ? 1.4 : 0.94
    const z = rear ? 0.27 : 0.39
    const rim = mix(edge, p.lit, 0.31)
    g.oval(x + offset * 0.41, y - 0.52 - 2 * s, (36 + k * 0.47) * s, 4.5 * s, p.ink)
    for (const u of [-28, 20]) rect(u, 0, 8, 13, p.ink)
    if (k > 1.7) {
        side(shadow, [31, 4, 0], [31, 5, far], [31, 28, far], [31, 27, 0])
        side(mix(color, p.dark, 0.45), [29, 21, 0], [29, 25, far], [25, h - 3, far], [25, h - 3, z])
        side(glass, [29, 24, near], [29, 27, far - 0.04], [25, h - 6, far - 0.04], [25, h - 6, z + 0.035])
        g.line(...flank(30, 23, 0), ...flank(30, 25, far), rim, max(0.34, s))
        if (detail) {
            for (let i = 0; i < (bus ? 6 : 2); i++) {
                const l = z + ((far - z) * (i + 0.15)) / (bus ? 6 : 2)
                g.line(...flank(29, 24, l), ...flank(25, h - 5, l), shadow, s * 1.29)
                g.line(...flank(30, 20, l), ...flank(30, 20, l + 0.09), edge, s * 0.8)
            }
            for (const k of [0.025, far - 0.13]) {
                const [u, v] = flank(30, 8, k)
                g.oval(u - 0.5, v - 0.5, min(6, 2 + abs(shift) * 0.084) * s, 7.73 * s, p.ink)
                g.oval(u - 0.5, v - 0.5, min(4, 1 + abs(shift) * 0.046) * s, 4.89 * s, p.stone)
                g.oval(u - 0.5, v - 0.5, s, 2.4 * s, p.dark)
            }
        }
    }
    poly(color, [-26, h - 3, z], [-24, h - 1, far], [23, h, far], [26, h - 3, z], [30, 23, near], [-29, 23, near])
    poly(edge, [-25, h - 3, z], [-23, h, far], [22, h, far], [26, h - 3, z])
    g.line(...q(-21, h, far), ...q(20, h, far), rim, s)
    poly(p.ink, [-29, 23, near], [-24, h - 4, z], [-16, h - 3, z], [20, h - 3, z], [25, h - 6, z], [29, 23, near])
    const glassTop = bus ? h - 11 : h - 6
    poly(glass, [-27, 24, near], [-22, glassTop, z], [22, glassTop, z], [27, 24, near])
    poly(mix(glass, p.air, 0.41), [-26, 27, near], [-22, glassTop, z], [22, glassTop, z], [24, h - 14, z * 0.72])
    if (detail) {
        for (let j = 0; j < 4; j++)
            g.line(
                ...q(-18 + j * 3, glassTop - 1, z),
                ...q(-25 + j * 3, 26, near),
                mix(glass, p.air, j === 2 ? 0.5 : 0.64),
                s * (j === 2 ? 0.8 : 1.8)
            )
        for (const i of [-1, 1]) {
            g.line(...q(i * 26, 24, near), ...q(i * 35, 28, near), shadow, 1.9 * s)
            g.rect(x + (i * 34 + near * shift - 3.2) * s, y - (30.8 + near * hood) * s, 6.4 * s, 4 * s, shadow)
            g.rect(x + (i * 34 + near * shift - 2.8) * s, y - (30.8 + near * hood) * s, 5.6 * s, 1.45 * s, rim)
            g.line(...q(i * 14, 26, near), ...q(i * 14, 31, near), glass, s * 6)
        }
        if (rear) g.line(...q(-4, glassTop - 1, z), ...q(4, glassTop - 1, z), lights ? head : p.hot, 1.45 * s)
        else g.line(...q(-3, glassTop - 2, z), ...q(3, glassTop - 2, z), p.ink, s * 1.7)
        if (bus) g.line(...q(-18, h - 6, z), ...q(10, h - 6, z), p.gold, s * 1.17)
    }
    poly(color, [-32, 9], [-31, 21], [-28, 25, near], [28, 25, near], [32, 21], [32, 9], [28, 5], [-27, 5])
    poly(edge, [-30, 21], [-27, 25, near], [28, 25, near], [30, 21], [18, 19], [-17, 19])
    poly(shadow, [-31, 16], [-14, 14], [15, 14], [32, 17], [31, 7], [27, 4], [-25, 4], [-31, 7])
    line(-23, 6, 23, 6, mix(p.dark, color, 0.54), 1.3)
    if (!rear) {
        poly(p.ink, [-16, 19], [16, 19], [11, 12], [-11, 12])
        if (detail) for (let i = 0; i < 3; i++) line(-13 + i, 17 - i * 2, 13 - i, 17 - i * 2, p.stone, 0.78)
        rect(-19, 7, 38, 3, p.ink)
    }
    for (const i of [-1, 1]) {
        poly(p.ink, [31 * i, 21], [15 * i, 19], [12 * i, 14], [30 * i, 14])
        poly(mix(head, p.ink, 0.4), [30 * i, 20], [16 * i, 18], [14 * i, 15], [29 * i, 14])
        line(16 * i, 18, 28 * i, 19, head, 2.2)
        if (detail) {
            rect(i * 26 - 1.5, 15, 3, 3, rear ? 0xffc269 : head)
            line(21 * i, 10, 27 * i, 11, rear ? 0xcb4033 : edge, 1.26)
            line(19 * i, 22, 16 * i + shift * near, 24 + hood * near, rim, 0.86)
        }
        if (lights) {
            const xx = x + 22 * i * s,
                yy = y - 17 * s
            g.glow(xx, yy, 14 * s, head, 0.58, 0.74)
            if (p.wet) {
                g.glow(xx, y + 6 * s, 6 * s, head, 0.34, 2.22)
                for (let j = 0; j < 4; j++)
                    g.rect(
                        xx + ((j % 2) - 1) * s,
                        y + (3 + j * 3) * s,
                        1.8 * s,
                        0.83 * s,
                        mix(head, p.dark, 0.25 + j * 0.14)
                    )
            }
        }
    }
    if (detail) {
        rect(-7, 9, 14, 5, p.ink)
        rect(-6.5, 9.5, 13, 4, 0xe2e0cd)
        for (let i = 0; i < 5; i++) rect(-5 + 2.17 * i, 10, 1.24, 2.31, p.shade)
        rect(-1.76, 16, 3.5, 2.3, p.glass)
        if (model === 2 && !rear) {
            rect(-6 + shift * 0.58, h + 4, 12, 4, p.gold)
            rect(-4 + shift * 0.58, h + 4.5, 8, 2, p.ink)
        }
    }
}

// Inverse depth, not image-space interpolation. Cars cover a greater
// distance per frame and reveal their flank as they approach the camera.
export function traffic(a: Artwork, g: Layer, vx: number, vy: number, t: number) {
    const { p } = a
    const paints = [0xdfdee2, 0x4a6980, 0x315d74, 0xa0363c, 0x172942, 0xdad5c8, 0xf2ad46]
    const cars: { s: number; lane: number; n: number }[] = []
    for (let i = 0; i < 6; i++) {
        const lane = i - 2.5
        const step = 1.72 + ((i * 5) % 3) * 0.19
        const speed = lane > 0 ? 0.94 : -0.82
        const phase = t * speed + [0.08, 1.34, 3.42, 4.98, 7.36, 9.92][i]
        const space = step * 7
        for (let j = 0; j < 7; j++) {
            const v = phase + j * step + (((i + j) * 11) % 5) * 0.096
            const s = 1 / (0.55 + v - floor(v / space) * space)
            if (s < 1.76) cars.push({ s, lane, n: i * 7 + j })
        }
    }
    for (const { s, lane, n } of cars.sort((a, b) => a.s - b.s)) {
        const x = vx + (lane * 61 + Math.sign(lane) * 5) * s,
            y = vy + (256 - vy) * s
        const style = n % 19 === 8 ? 3 : n % 4 === 0 ? 1 : n % 7 === 6 ? 2 : 0
        if (y > 256 + (style === 3 ? 51 : 34) * s) continue
        const w = s * (style === 3 ? 40 : 31)
        const shift = (vx - x) * 0.175 * s
        if (lane < 0 && (p.night || p.obscure)) g.glow(x, y + 7 * s, w, 0xffdb97, p.wet ? 0.36 : 0.16, 0.58)
        vehicleEnd(
            a,
            g,
            x,
            y,
            w,
            shift,
            style === 3 ? 0x3e8994 : paints[(n * 3 + floor(n / 7)) % paints.length],
            lane > 0,
            style
        )
    }
}
