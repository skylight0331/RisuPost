import { type Artwork, type Layer, type Point, W, H, mix, clip, sin, cos, round, abs, max, PI } from './paints'
import { facade, project, type as label, tiles } from './architecture'
import { metal } from './surface'
import { View } from './perspective'
import { hedge, broadleaf } from './grove'

const green = 0x86ffd6,
    red = 0xff534e,
    amber = 0xffbb4d

export function boulevard(a: Artwork) {
    const { back: g, p, front: f, rng: r, view: v } = a
    // Receding lane dividers, double median paint, reflector buttons.
    for (let i = 0; i < 54; i++) {
        const s = v.scale(186 - i * 39),
            k = v.scale(167 - i * 39)
        for (const d of [-1, 1]) {
            for (const stripe of [66, 127, 188]) {
                const x = v.x + (stripe * d) / v.ground(256)
                g.poly(
                    v.plane(x - 0.62, x + 0.62, v.base, s, stripe === 188 ? v.scale(147 - i * 39) : k),
                    mix(p.stone, p.glass, 0.56)
                )
            }
            const [x, y] = v.point(v.x + 2 * d, v.base, s)
            g.rect(x - s, y - 1, 1.3 * s, 0.9 * s, p.gold)
        }
    }
    const far = 0.051,
        near = v.ground(256)
    g.poly(v.plane(v.x - 2.4, v.x + 2.4, v.base, far, near), p.shade)
    for (const d of [-1, 1]) {
        g.poly(v.plane(v.x + 2 * d - 1, v.x + 2 * d + 0.42, v.base, far, near), mix(p.gold, p.stone, 0.36))
        for (let j = 0; j < 5; j++) {
            const s = v.scale(151 - j * 184),
                [x, y] = v.point(v.x + d * 143, v.base, s)
            const h = 103 * s
            if (g.outside(x, 36 * s) || x < 0 || x > W) continue
            g.rect(x, y - h, 2 * s, h, p.dark)
            g.rect(x, y - h, 0.77 * s, h, p.stone)
            g.path(
                [
                    [x, y - h],
                    [x - d * 11 * s, y - h - 7 * s],
                    [x - d * 23 * s, y - h - 7 * s]
                ],
                p.ink,
                2.1 * s
            )
            g.rect(x - (d === 1 ? 23 : -11) * s, y - h - 5 * s, 11 * s, max(0.66, s), p.sun)
            if (p.night) g.glow(x - 17 * d * s, y - h - 4 * s, 23 * s, p.sun, 0.41, 0.58)
        }
    }
    g.animate('traffic', v.x, v.y, 1, p.sun)
    for (const [i, x] of [169, 387].entries()) {
        const y = i ? 65 : 72,
            u = i ? x + 13 : x - 19
        const base = v.y + abs(u - v.x) * 0.294
        g.rect(u, y + 27, 3, base - y - 27, p.ink)
        g.rect(u + 1, y + 27, 0.71, base - y - 27, p.stone)
        g.oval(u + 1, base, 3, 1, p.dark)
        g.rect(x - 21, y - 3, 46, 32, p.ink)
        metal(a, g, x - 19, y - 2, 43, 29, mix(p.shade, 0x235079, 0.58))
        label(g, i ? 'EAST' : 'PORT', x - 16, y + 1, p.glass)
        label(g, i ? 'P  2' : 'A  7', x - 17, y + 15, p.sun)
        g.rect(x + 15, y + 10, 1.5, 14, p.glass)
        g.path(
            i
                ? [
                      [x + 10, y + 16],
                      [x + 15, y + 10],
                      [x + 20, y + 16]
                  ]
                : [
                      [x + 9, y + 11],
                      [x + 15, y + 11],
                      [x + 15, y + 17]
                  ],
            p.glass,
            1.4
        )
    }
    const pole = 143
    f.rect(pole, 87, 5, 125, p.dark)
    f.rect(pole + 1, 87, 1.75, 125, p.stone)
    f.oval(pole + 2, 99, 13.4, 13.4, p.ink)
    f.oval(pole + 2, 98, 12.6, 12.6, mix(red, p.dark, 0.16))
    f.oval(pole + 2, 98, 10, 10, p.glass)
    label(f, '50', pole - 5, 94, p.ink, 1.2)
    for (let j = 0; j < 5; j++) {
        const y = 130 + j * 14
        f.rect(pole - 1, y, 7, 4, p.ink)
        f.span(pole - 1, y, 7, r.unit() > 0.65 ? p.gold : p.stone)
    }
}

function routeLight(
    a: Artwork,
    g: Layer,
    x: number,
    y: number,
    scale: number,
    walk: boolean,
    warn: boolean,
    t: number
) {
    const { p } = a,
        s = scale,
        c = walk ? green : red
    const point = (u: number, v: number): Point => [x + u * s, y + v * s]
    g.rect(...point(-8, -13), 16 * s, 27 * s, p.ink)
    g.rect(...point(-7, -12), 14 * s, 25 * s, p.stone)
    g.rect(...point(-6.5, -11.4), 13 * s, 24 * s, p.dark)
    for (const v of [-6, 6]) {
        g.oval(...point(0, v), 5.7 * s, 5.7 * s, p.ink)
        g.line(...point(-5, v - 5), ...point(5, v - 5), p.stone, 0.41 * s)
        const show = walk === v > 0 && (!warn || sin(t * 11) > -0.34)
        const lamp = show ? c : mix(p.ink, p.stone, 0.43)
        if (show) {
            g.glow(...point(0, v), 17 * s, c, 0.33)
            g.glow(...point(0, v), 6 * s, c, 0.33)
        }
        const dx = v > 0 ? 2.15 : 0.87
        g.oval(...point(0, v - 3.3), 1.17 * s, 1.17 * s, lamp)
        g.line(...point(-0.5, v - 2), ...point(-0.5, v + 0.52), lamp, 1.43 * s)
        g.path([point(-dx, v + 0.49), point(0, v - 1.45), point(dx, v + 0.34)], lamp, 0.86 * s)
        g.path([point(-dx, v + 3.5), point(0, v + 0.21), point(dx, v + 3.5)], lamp, 1.29 * s)
    }
}

function sidewalk(a: Artwork) {
    const { back: g, front: f, p, rng: r } = a
    const shadow = mix(p.shade, p.ink, 0.48),
        stone = mix(p.stone, p.glass, 0.38)
    g.fade(0, 137, W, H - 137, stone, shadow)
    const storefronts = [
        ['BAR', -13, 86, 191],
        ['BOOKS', 73, 94, 147],
        ['ARCADE', 166, 128, 198],
        ['RAMEN', 294, 81, 161],
        ['MART', 375, 96, 108],
        ['LOFT', 471, 87, 160]
    ] as const
    for (const [i, [name, x, w, h]] of storefronts.entries()) {
        const store = facade(a, name, 178, 221, 38 + i)
        const base = i === 3 ? 141 : 139,
            shade = i % 2 === 0 ? 0.05 : 0.13
        project(g, store, 178, 221, x, x + w, base, base, 113, p.air, shade, h)
        if (i === 3 || i === 2) {
            const u = i === 3 ? x + w - 3 : x + 8
            g.rect(u - 11, 16, 22, 70, p.ink)
            const tone = i === 3 ? 0xfd7356 : 0x95e4f6
            g.rect(u - 9, 19, 18, 64, mix(p.shade, tone, 0.23))
            label(g, i === 3 ? 'RAMEN' : 'GAMES', u - 4, 23, tone, 1.35, true)
            g.glow(u, 47, 22, tone, 0.24, 2.3)
        }
        g.rect(x + 2, base - 110, 2, 110, p.shade)
        g.rect(x + 3, base - 108, 1, 108, p.stone)
        g.oval(x + w * 0.52, base + 2, w * 0.48, 1.8, p.shade)
    }
    for (const x of [56, 321, 448]) {
        broadleaf(a, g, x, 144, 58)
        hedge(a, g, 146, x - 21, x + 21, 7)
    }
    for (const x of [29, 116, 193, 302, 359, 468]) {
        g.rect(x - 2, 111, 2, 35, p.ink)
        g.rect(x - 1, 111, 1, 35, p.stone)
        g.rect(x - 3, 109, 5, 2, p.lit)
        if (p.night) g.glow(x, 114, 16, p.sun, 0.39)
    }
    for (const [x, end] of [
        [-23, 204],
        [270, 540]
    ]) {
        for (let u = x; u < end; u += 12) {
            g.rect(u, 137, 1.4, 13, p.dark)
            g.rect(u + 0.2, 137, 0.58, 13, p.glass)
        }
        for (const y of [138, 144]) {
            g.span(x, y, end - x, p.dark)
            g.span(x, y - 1, end - x, stone)
        }
    }
    g.rect(0, 147, W, 3, p.shade)
    g.span(0, 147, W, stone)
    g.rect(0, 150, W, 75, shadow)
    // Reflections are sampled from the row of shops opposite the curb.
    for (let y = 150; y < 226; y++) {
        for (let x = 0; x < 512;) {
            const tone = g.at(x, 145 - (y - 150) * 1.37 + r.int(-2, 3))
            const col = mix(shadow, tone, r.unit() * (p.wet ? 0.64 : 0.21))
            const n = r.int(1, 1 + round(y / 22))
            g.span(x, y, n, col)
            x += n
        }
    }
    for (const d of [-1, 1]) {
        for (let j = 0; j < 5; j++) {
            const u = 239 + (47 + 43 * j) * d
            g.span(d < 0 ? u - 18 : u, 173, 19, stone)
        }
        g.line(237 + d * 47, 150, 237 + d * 121, 222, stone, 1.95)
    }
    const view = (a.view = new View(238, 117, 151, 286))
    for (let i = 0; i <= 11; i++) {
        const s = view.scale(i * 17),
            end = view.scale(i * 17 + 9.5)
        const white = mix(p.glass, stone, 0.21)
        g.poly(view.plane(202, 274, 151, s, end), white)
        for (let k = 0; k < 43; k++) {
            const [x, y] = view.point(r.int(203, 272), 151, s + r.unit() * (end - s))
            g.span(x, y, 1 + 1.3 * r.unit() * s, mix(white, g.at(x, y - 4), r.unit() * 0.61))
        }
    }
    // Slabs, gutter and raised dots on the near side.
    const near = new View(238, 117, 225)
    g.fade(0, 225, W, 32, p.stone, p.shade)
    tiles(a, g, near, 33, 26)
    for (let y = 225; y <= 232; y++) g.span(0, y, W, y === 226 ? p.glass : y === 230 ? shadow : p.stone)
    for (let x = 0; x < W; x += 22) g.rect(x, 225, 1, 6, p.shade)
    for (let x = 135; x < 343; x += 19) {
        const gold = mix(0xf2bf4c, p.stone, p.night ? 0.51 : 0.27)
        const u = x + 3
        g.rect(x, 233, 18, 12, gold)
        for (let i = 0; i < 4; i++)
            for (let j = 0; j < 3; j++) {
                g.oval(u + 4 * i, 236 + 3 * j, 1.2, 0.81, mix(gold, p.dark, 0.54))
                g.oval(u + 4 * i, 235.5 + 3 * j, 0.98, 0.6, mix(gold, p.glass, 0.41))
            }
    }
    for (const x of [119, 355]) {
        f.oval(x, 238, 5.7, 1.9, p.ink)
        f.rect(x - 4, 188, 8, 50, p.dark)
        f.rect(x - 3, 190, 2, 47, p.stone)
        f.oval(x, 188, 4.2, 1.7, p.stone)
        f.rect(x - 4, 192, 8, 3, amber)
    }
}

export function intersection(a: Artwork) {
    const { back: g, p } = a
    sidewalk(a)
    for (const d of [-1, 1]) {
        const u = d < 0 ? 192 : 284
        g.rect(u - 1, 62, 3, 86, p.dark)
        g.rect(u + 0.7, 62, 1, 86, p.stone)
        g.rect(u - 1, 119, 3, 23, p.ink)
        g.rect(u - 2, 117, 4, 3, p.glass)
        g.rect(u - 2, 68, 5, 2, p.dark)
        g.rect(u + (d < 0 ? 0 : -10), 71, 11, 2, p.ink)
        g.rect(u + (d < 0 ? 0 : -10), 96, 11, 2, p.ink)
    }
    g.animate('pedestrians', 238, 117, 1, p.sun)
}
export function streetCycle(a: Artwork, g: Layer, t: number) {
    const phase = t % 21
    const walk = phase < 10
    for (const x of [202, 274]) routeLight(a, g, x, 84, 1, walk, phase > 7 && walk, t)
    const rows: { x: number; y: number; id: number; size: number; front: boolean }[] = []
    for (let id = 0; id < 5; id++) {
        const front = id % 2 === 0
        const start = [0.11, 0.64, 1.9, 2.37, 3.55][id]
        const seconds = [6.56, 5.97, 6.15, 6.82, 5.42][id]
        const elapsed = phase > 17 ? phase - 21 : phase
        const q = (elapsed - start) / seconds
        const travel = front ? q : 1 - q
        const shift = front ? -1 : 1
        const lane = [-16, 14, -3, 25, -23][id]
        if (travel > 1.42 || travel < -0.54) continue
        const s = 1 / (1 - clip(travel, -0.191, 1.34) * 0.684)
        const [u, y] = a.view.point(238 + lane, 151, s)
        const swing = max(0, -travel) * seconds
        const x = u + shift * max(0, swing - 0.21) * 86 + shift * max(0, travel - 1) * s * 73
        rows.push({ x, y, id, size: [26, 25, 23, 28, 25][id] * s, front })
    }
    for (const { x, y, id, size, front } of rows.sort((a, b) => a.y - b.y))
        commuter(a, g, x, y, size, front, t * (6 + id * 0.32) + id * 1.7, id)
    if (phase > 10 && phase < 20.78) {
        const cars = [0x21688a, 0xe6bd46, 0xe3e7ec, 0x803543, 0xadb3ce, 0x1f314a]
        for (let i = 0; i < 2; i++) {
            const d = i ? -1 : 1
            const y = i ? 190 : 165
            for (let j = 0; j < 4; j++) {
                const q = phase - 10.41 - (i ? 0.05 : 0.61) - j * (i ? 2.12 : 1.98)
                const x = i ? W + 93 - q * 237 : -76 + q * 197
                carriage(
                    a,
                    g,
                    x,
                    y,
                    (i ? 157 : 114) + (j % 2) * 7,
                    d,
                    cars[(j + 2 * i) % 6],
                    t,
                    j === 1 || (j === 2 && i === 1)
                )
            }
        }
    }
}

function commuter(a: Artwork, g: Layer, x: number, y: number, h: number, front: boolean, phase: number, id: number) {
    if (g.outside(x, 0.59 * h)) return
    const { p } = a
    const cloth = mix(p.ink, [0x6386a3, 0xae6555, 0xb19578, 0x7d9094, 0x504472][id % 5], 0.52 + 0.38 * p.light)
    const light = mix(p.glass, cloth, 0.63),
        shade = mix(p.ink, cloth, 0.46)
    const dark = mix(p.ink, 0x2c2431, 0.54),
        hair = id % 2 ? dark : mix(p.ink, 0x743f35, 0.42)
    const skin = mix(p.stone, 0xe8ae8a, 0.39 + p.light * 0.22)
    const step = sin(phase),
        rise = abs(cos(phase)),
        s = h / 72,
        lean = sin(phase + 0.47) * 0.87
    const fig = (u: number, v: number): Point => [
        x + s * (u + lean * max(0, v / 72)),
        y - s * (v + rise * max(0, v / 73))
    ]
    const poly = (c: number, ...pts: Point[]) =>
        g.poly(
            pts.map(([u, v]) => fig(u, v)),
            c
        )
    const stroke = (u: number, v: number, w: number, z: number, c: number, thick: number) => {
        const width = max(0.27, s * thick),
            offset = width * 0.43
        const [x1, y1] = fig(u, v),
            [x2, y2] = fig(w, z)
        g.line(x1 - offset, y1 - offset, x2 - offset, y2 - offset, c, width)
    }
    const dot = (u: number, v: number, w: number, z: number, c: number) => g.oval(...fig(u, v), s * w, s * z, c)
    dot(0, 0.22, 10.9, 2.35, p.ink)
    if (p.wet) {
        for (let k = 0; k < 13; k++) {
            const dx = sin(k * 8.83) * 2.29,
                c = k < 9 ? dark : shade
            const [u, v] = fig(dx, -k * 2)
            const reflection = g.at(u, v)
            if (v < 225) g.span(u - s * 6, v, s * (k > 7 ? 13 : 6), mix(reflection, c, 0.35))
        }
    }
    for (const d of [-1, 1]) {
        const swing = step * d
        const foot = d * (3.4 + swing * 0.7)
        const raised = max(0, cos(phase) * d) * 3.6
        const ankle = 3 + raised + swing * 1.8
        const knee = d * (4.11 + swing * 0.33)
        const c = d < 0 ? dark : mix(p.shade, dark, 0.6)
        poly(
            c,
            [d * 0.2, 37],
            [d * 5.7, 37],
            [knee + d * 2.44, 19 + swing * 2],
            [foot + d * 1.73, ankle],
            [foot - d * 1.71, ankle],
            [knee - d * 2.36, 19 + swing * 2]
        )
        stroke(foot, ankle, foot + 1.1 * d, ankle - 1.37, p.ink, 3.6)
        stroke(foot - 1.5, ankle - 2.1, foot + 1.8, ankle - 2.1, p.stone, 0.81)
        stroke(d * 5.2, 33, foot + d * 1.64, ankle + 4, mix(dark, p.glass, 0.24), 0.66)
    }
    const wind = sin(phase * 0.5) * 1.16
    if (id === 2 || id === 3)
        poly(hair, [-5.46, 64], [-6 + wind, 54], [-3, 50], [2.2 + wind, 52], [6.2 + wind, 51], [5, 64])
    dot(0, 64.6, 5.59, 7.1, hair)
    stroke(-3, 69, -4, 65, mix(hair, p.glass, 0.26), 0.87)
    dot(-1, 59, 2.4, 3, skin)
    if (front) {
        dot(0.2, 63.8, 4.63, 5.2, skin)
        poly(hair, [-5, 67], [-3.5, 70], [1, 71], [4.9, 68], [5, 64], [1, 66], [-1, 65], [-3, 66], [-5, 64])
        dot(-1.8, 63.65, 0.5, 0.74, dark)
        dot(2, 63.65, 0.5, 0.74, dark)
        stroke(-0.85, 60.69, 0.98, 60.69, mix(skin, hair, 0.39), 0.52)
        stroke(-4, 63, -2.8, 60, mix(skin, dark, 0.18), 0.84)
        if (id === 0) {
            poly(shade, [-6, 67], [-4, 72], [2, 71.4], [5.5, 68], [5.7, 65], [-5.3, 66.1])
            stroke(-5, 67, 6, 66.8, light, 1.34)
        }
    } else if (id % 3 !== 0) {
        poly(hair, [-5, 65], [4, 66], [7 + wind, 53], [-7 + wind, 54])
    }
    poly(cloth, [-3, 58], [-8, 55], [-7, 45], [-9 + wind, 32], [9 + wind, 32], [6, 45], [8, 54], [3, 58])
    poly(shade, [-7, 54], [-1, 45], [-3, 34], [6, 32], [-8.7 + wind, 32], [-6, 45])
    stroke(-6.7, 54, -8 + wind, 34, light, 0.82)
    stroke(-4.1, 58, 4, 58, light, 2.1)
    if (front) {
        poly(dark, [-3.6, 57], [3.1, 57], [0.11, 50])
        poly(light, [-3, 57], [0.2, 50], [-3.3, 53])
        poly(light, [3.7, 57], [0.2, 50], [4.4, 53])
        stroke(0.21, 49, 0.21, 33, shade, 0.89)
        stroke(-6, 40, -3, 41, shade, 0.71)
        stroke(4.1, 41, 6.5, 39, shade, 0.71)
        for (let j = 0; j < 3; j++) dot(2, 48 - j * 5, 0.45, 0.61, p.gold)
    } else if (id !== 4) {
        poly(dark, [-5, 53], [2, 54], [6, 52], [6, 39], [-6, 39])
        stroke(-4, 51, 3, 52, p.stone, 0.93)
        stroke(-5, 45, 4, 45, p.shade, 1.4)
        dot(3, 43, 1, 0.85, p.gold)
    }
    for (const d of [-1, 1]) {
        const z = 37 + d * step * 3.7
        const elbow = 47 + d * step * 1.5
        const hand = p.wet && d === 1 ? 49 : z
        const wrist = d * (8.65 + step * d * 1.52)
        const col = d * step > 0.12 ? cloth : shade
        stroke(d * 6, 54, d * 8.3, elbow, col, 4.14)
        stroke(d * 8.3, elbow, wrist, hand + 1, col, 3.41)
        stroke(d * 9.54, elbow, wrist + d, hand + 1.12, light, 0.59)
        dot(wrist, hand, 1.42, 2.01, skin)
        stroke(wrist - 1.63, hand + 1.62, wrist + 1.46, hand + 2.3, light, 0.91)
        if (d < 0 && id % 2 === 0) {
            stroke(wrist, z, -12, z - 4, p.ink, 1)
            const box = mix(cloth, 0xe1b776, 0.51)
            poly(box, [-15, z - 3], [-8, z - 3], [-7, z - 12], [-16, z - 13])
            stroke(-15, z - 3, -15, z - 12, p.shade, 1.3)
        }
    }
    if (p.wet) {
        const canopy = [0xc84d46, 0xe8c486, 0x367b88, 0xe4d9c9, 0x7c759a][id]
        const radius = front ? 23 : 26
        const tip = 83.8 + rise
        stroke(9 + step * 1.52, 49, 4, tip + 1, light, 1.1)
        for (let i = -3; i < 3; i++) {
            const vertex = (n: number): Point => [
                4 + (radius * n) / 3,
                tip - 12 + 12 * Math.sqrt(max(0, 1 - (n * n) / 9))
            ]
            const l = vertex(i),
                r = vertex(i + 1)
            const hh = tip - 13
            const c = mix(canopy, p.ink, 0.22 + 0.084 * i + (1 - p.light) * 0.28)
            poly(c, l, r, [r[0], hh], [(l[0] + r[0]) * 0.5, hh + 1.49], [l[0], hh])
            stroke(l[0], l[1], r[0], r[1], mix(c, p.glass, 0.66), 0.93)
        }
    }
}

function carriage(
    a: Artwork,
    g: Layer,
    x: number,
    y: number,
    w: number,
    dir: number,
    paint: number,
    t: number,
    taxi: boolean
) {
    if (g.outside(x, w * 0.65)) return
    const { p } = a,
        s = w / 140
    const body = mix(p.shade, paint, 0.54 + 0.4 * p.light)
    const edge = mix(body, p.glass, 0.5),
        dark = mix(p.ink, body, 0.59)
    const q = (u: number, v: number): Point => [x + u * dir * s, y - v * s]
    const poly = (c: number, ...pts: Point[]) =>
        g.poly(
            pts.map(([u, v]) => q(u, v)),
            c
        )
    const line = (u: number, v: number, u2: number, v2: number, c: number, r = 1) =>
        g.line(...q(u, v), ...q(u2, v2), c, s * r)
    const oval = (u: number, v: number, r: number, h: number, c: number) => g.oval(...q(u, v), r * s, h * s, c)
    oval(0, 2, 77, 4.31, p.ink)
    poly(dark, [-68, 6], [-67, 23], [-46, 29], [-29, 44], [8, 47], [18, 45], [44, 29], [63, 22], [70, 15], [69, 6])
    poly(body, [-68, 12], [-66, 24], [-33, 29], [37, 29], [65, 21], [69, 13], [36, 14], [-15, 11])
    poly(body, [-48, 24], [-31, 43], [-24, 46], [6, 47], [19, 45], [40, 27])
    poly(p.ink, [-43, 29], [-29, 42], [-24, 43], [11, 44], [21, 41], [38, 28])
    poly(mix(p.ink, p.sky, 0.57), [-37, 30], [-26, 41], [5, 42], [18, 41], [33, 30])
    poly(mix(p.shade, p.sky, 0.55), [-31, 34], [-25, 41], [2, 42], [-5, 35])
    poly(mix(p.shade, p.sky, 0.65), [2, 38], [7, 42], [16, 41], [22, 37])
    oval(13, 34, 3, 4, p.ink)
    line(23, 32, 27, 29, dark, 1.4)
    line(-7, 43, -9, 28, dark, 2.7)
    line(-7, 27, -7, 11, dark, 0.91)
    line(27, 27, 28, 12, dark, 0.91)
    line(-31, 26, -29, 10, dark, 0.81)
    line(-66, 24, 39, 27, edge, 1.67)
    line(-58, 6, 61, 6, p.ink, 2.2)
    line(-66, 10, 65, 10, dark, 1.3)
    line(-29, 45, 15, 45, edge, 1.47)
    line(40, 28, 61, 22, edge, 1.16)
    line(31, 28, 31, 32, dark, 2)
    oval(30, 31, 4, 2.1, body)
    for (const u of [-27, -4]) line(u, 23, u + 5, 23, dark, 1.66)
    if (taxi) {
        poly(p.gold, [-12, 47], [-11, 52], [0, 52], [2, 47])
        for (let i = 0; i < 12; i++)
            for (let j = 0; j < 2; j++)
                if ((i + j) % 2 === 0) line(-25 + i * 4, 16 + j * 3, -22 + i * 4, 16 + j * 3, p.ink, 2.6)
    }
    for (const u of [-45, 45]) {
        oval(u, 11, 12.4, 12, p.ink)
        oval(u, 11, 9.23, 9.12, p.shade)
        oval(u, 11, 8.42, 8.23, p.ink)
        oval(u, 11, 6.56, 6.53, p.stone)
        for (let j = 0; j < 5; j++) {
            const rad = t * dir * 9 + (PI * 2 * j) / 5
            line(u + cos(rad) * 2, 11 + sin(rad) * 2, u + cos(rad) * 6, 11 + sin(rad) * 6, p.shade, 1.5)
        }
        oval(u, 11, 2.8, 2.8, p.glass)
    }
    poly(p.ink, [62, 8], [64, 14], [70, 14], [69, 8])
    line(-67, 21, -60, 21, red, 3.4)
    line(-66, 15, -62, 15, red, 2)
    line(61, 20, 67, 16, p.sun, 3.4)
    if (p.night || p.wet) {
        g.glow(...q(66, 18), w * 0.18, p.sun, 0.48, 0.62)
        g.glow(...q(84, 1), w * 0.23, p.sun, 0.25, 0.21)
        g.glow(...q(-65, 20), w * 0.108, red, 0.52, 0.52)
        if (p.wet) for (const d of [-1, 1]) g.glow(...q(d * 65, -8), w * 0.067, d > 0 ? p.sun : red, 0.38, 2.76)
    }
}
