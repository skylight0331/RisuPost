import {
    type Artwork,
    type Layer,
    Random,
    H,
    PI,
    abs,
    min,
    max,
    cos,
    sin,
    floor,
    mix,
    round,
    type Point
} from './paints'
import { type as letters, fan, project, vending } from './architecture'
import { textureLayer } from './definition'
import { View } from './perspective'

const pink = 0xff379a,
    red = 0xff563e,
    aqua = 0x3fe4ff,
    blue = 0x7891ff,
    jade = 0x45ffd9
const signs = [pink, aqua, red, blue, jade, 0xffb356]
const building = 0x111226
// Tubes are bent to the same nine-unit grid even when seen from far away.
const tubes: Record<string, number[][]> = {
    ネ: [
        [3, 0, 5, 1],
        [1, 2, 7, 2, 4, 5, 0, 7],
        [4, 5, 4, 8],
        [6, 5, 8, 7]
    ],
    オ: [
        [0, 2, 8, 2],
        [6, 0, 6, 8, 4, 8],
        [5, 2, 3, 5, 0, 7]
    ],
    ン: [
        [1, 1, 3, 3],
        [1, 8, 5, 6, 8, 2]
    ],
    ホ: [
        [0, 2, 8, 2],
        [4, 0, 4, 8, 3, 8],
        [2, 4, 0, 7],
        [6, 4, 8, 7]
    ],
    テ: [
        [1, 1, 7, 1],
        [0, 4, 8, 4],
        [5, 4, 4, 7, 2, 8]
    ],
    ル: [
        [2, 1, 2, 5, 0, 8],
        [5, 0, 5, 8, 8, 5]
    ],
    ゲ: [
        [2, 0, 0, 4],
        [1, 2, 7, 2],
        [5, 2, 5, 4, 4, 7, 2, 8],
        [6, 0, 7, 1],
        [8, 0, 8, 1]
    ],
    ー: [[4, 0, 4, 8]],
    ム: [
        [4, 0, 1, 7],
        [0, 7, 7, 6],
        [5, 4, 8, 8]
    ],
    ラ: [
        [1, 0, 7, 0],
        [0, 3, 8, 3, 7, 6, 4, 8]
    ],
    メ: [
        [1, 2, 7, 7],
        [7, 0, 5, 4, 3, 6, 0, 8]
    ],
    ミ: [
        [1, 0, 7, 2],
        [2, 3, 6, 5],
        [0, 6, 7, 8]
    ],
    ズ: [
        [1, 1, 6, 1, 4, 5, 0, 8],
        [4, 5, 8, 8],
        [6, 0, 7, 1],
        [8, 0, 8, 1]
    ],
    サ: [
        [0, 3, 8, 3],
        [2, 0, 2, 5],
        [6, 0, 6, 5, 5, 7, 3, 8]
    ],
    ク: [
        [3, 0, 0, 4],
        [2, 1, 8, 1, 7, 4, 5, 7, 2, 8]
    ],
    カ: [
        [4, 0, 3, 4, 0, 8],
        [0, 2, 8, 2, 7, 8, 5, 8]
    ],
    ゼ: [
        [0, 4, 8, 2, 6, 5],
        [2, 0, 2, 7, 3, 8, 8, 8],
        [6, 0, 7, 1],
        [8, 0, 8, 1]
    ]
}
function lightbox(a: Artwork, g: Layer, x: number, y: number, w: number, name: string, col: number, side: number) {
    const { p } = a
    const s = w / 14,
        h = (name.length * 12 + 6) * s,
        u = x - w / 2
    const glow = mix(col, 0xffffff, 0.67)
    const d = mix(building, col, 0.24)
    for (const i of [y + 5 * s, y + h - 8 * s]) {
        g.rect(x + min(0, side * 1.4 * w), i, w * 1.4, 2 * s, p.ink)
        g.span(x + min(0, side * 1.4 * w), i, w * 1.4, p.shade)
    }
    g.rect(u - s * 2, y - s * 2, w + 4 * s, h + 4 * s, 0x0b0c22)
    g.rect(u, y, w, h, col)
    g.rect(u + s * 0.79, y + s * 0.79, w - s * 1.58, h - s * 1.58, d)
    g.rect(u + (side < 0 ? w + 1 : -1.8 * s), y, s, h, 0x3a2745)
    for (let j = 0; j < name.length; j++) {
        const t = y + (5.5 + j * 12) * s
        const char = tubes[name[j]]
        for (const z of [2.25, 0.92]) {
            for (const stroke of char) {
                for (let i = 2; i < stroke.length; i += 2) {
                    g.line(
                        x + (stroke[i - 2] - 4) * s,
                        t + stroke[i - 1] * s,
                        x + (stroke[i] - 4) * s,
                        t + stroke[i + 1] * s,
                        z > 2 ? col : glow,
                        s * z
                    )
                }
            }
        }
    }
    g.glow(x, y + h / 2, w * 2.1, col, 0.31, 1.48)
    g.animate('sign', u, y, w, col, h)
}

function frontage(a: Artwork, side: number, k: number) {
    const { p } = a
    const r = new Random(294100 + side * 200 + k * 1791)
    const g = textureLayer(a.front, 162, 248)
    const c = signs[(side < 0 ? k : k + 1) % signs.length]
    const edge = mix(p.ink, c, 0.32)
    const accent = signs[(k + 4 + side) % signs.length]
    const wall = mix(building, p.stone, 0.18 + p.light * 0.21)
    g.fade(0, 0, 162, 248, wall, building)
    const neon = (u: number, v: number, w: number, h: number, col: number) => {
        g.rect(u - 1, v - 1, w + 2, h + 2, mix(building, col, 0.56))
        g.rect(u, v, w, h, col)
        g.rect(u + 0.25, v + 0.23, w - 0.5, h - 0.46, mix(col, 0xffffff, 0.51))
    }
    for (let j = 0; j < 4; j++) {
        const v = j * 40 - 3
        for (let i = 0; i < 6; i++) {
            const u = 8 + i * 25
            g.rect(u, v, 21, 33, p.ink)
            g.rect(u + 0.65, v + 0.73, 20, 31, r.unit() < 0.26 ? mix(p.ink, c, 0.24) : p.dark)
            for (let n = 0; n < 2; n++) {
                g.fade(u + 2 + 9 * n, v + 2, 8, 24, mix(p.ink, accent, r.unit() * 0.65), edge)
                g.rect(u + 2 + 9 * n, v + 13, 8, 1.5, p.ink)
            }
            const drop = r.int(2, 14)
            for (let q = 0; q < drop; q += 2) g.rect(u + 2, v + 2 + q, 17, 1, p.ink)
            if (r.unit() > 0.62) neon(u + 1, v + 29, 19, 0.98, accent)
            if (i % 3 === 1) fan(g, p, u - 1, v + 18)
        }
        g.rect(0, v + 34, 162, 6, wall)
        g.rect(0, v + 38, 162, 2, 0x060a1b)
        for (let i = 2; i < 162; i += 8) g.rect(i, v + 24, 1.67, 12, p.ink)
        g.rect(0, v + 23, 162, 2, p.ink)
        if (j === 1 || j === 3) neon(0, v + 23, 162, 0.96, c)
    }
    for (let i = 0; i < 3; i++) {
        const x = side === -1 ? 8 + 5 * i : 139 + 5 * i
        g.rect(x, 0, 4.57, 248, p.ink)
        g.rect(x, 0, 2.79, 248, p.shade)
        for (let j = 13; j < 238; j += 26) g.rect(x - 1, j, 6, 3, edge)
    }
    const title =
        side < 0
            ? ['SUSHI', 'ANIMA', 'VINYL', 'ECHO', 'KAI', 'LOOP']
            : ['RAMEN', 'KITSU', 'CLUB', 'TOKI', 'YUMI', 'EXIT']
    g.rect(17, 112, 123, 36, building)
    g.rect(19, 114, 119, 32, edge)
    neon(20, 115, 117, 1.8, c)
    neon(20, 143, 117, 1.8, c)
    const v = title[k]
    letters(g, v, 79 - v.length * 9, 120.5, mix(c, 0xffffff, 0.42), 3)
    g.glow(76, 129, 78, c, 0.32, 0.32)
    for (let j = 0; j < 4; j++) {
        const x = 16.5 + j * 32
        g.rect(x, 163, 31, 83, p.ink)
        g.fade(x + 2, 165, 28, 73, edge, mix(p.ink, accent, 0.41))
        g.rect(x + 2, 167, 28, 6, mix(accent, p.hot, 0.63))
        g.rect(x + 2, 175, 28, 1.5, p.ink)
        if (j === 1 || j === 2) g.rect(x + (j === 1 ? 26 : 2), 188, 2.7, 26, p.glass)
        else
            for (let m = 0; m < 3; m++) {
                for (let b = 0; b < 5; b++) {
                    const t = 193 + m * 15,
                        z = x + 3 + 5 * b,
                        h = r.int(4, 10)
                    g.rect(z, t - h, 3.6, h, r.one([p.dark, p.shade, edge]))
                    g.rect(z + 1, t - h - 3, 1.6, 4, p.ink)
                    g.rect(z, t - 5, 3.5, 2, r.one(signs))
                }
                g.rect(x + 1, 193 + m * 15, 30, 2.75, p.ink)
                g.rect(x + 2, 196 + m * 15, 26, 0.87, c)
            }
        g.rect(x + 1, 229, 29, 13, building)
        neon(x + 1, 233, 29, 1.25, accent)
    }
    for (let i = 0; i < 14; i++) g.rect(12 + 9.9 * i, 152, 9.68, 15, i % 2 === 0 ? wall : edge)
    neon(11, 166, 140, 2, c)
    neon(10, 242, 141, 1.52, c)
    g.glow(70, 186, 94, c, 0.24, 0.78)
    return g
}

const vx = 255,
    eye = 137,
    floorY = 224
function puddles(a: Artwork, g: Layer) {
    const { rng: r, p } = a
    const road = mix(building, p.sky, 0.27)
    const v = (a.view = new View(vx, eye, floorY, 230))
    // Use the surface beside the pavement at the correct reflected distance,
    // then break the image apart with short wind-ruffled streaks.
    for (let j = eye + 3; j < H; j++) {
        const size = (j - eye) / (H - eye)
        const s = v.ground(j),
            ripple = sin(j * 0.49) * 2.5 + sin(j * 0.147) * 3.5
        const edge = 271 * s
        const rock = v.depth(s)
        const joint = ((rock % 34) + 34) % 34 < 1.5 / s
        for (let i = max(0, floor(vx - edge)); i <= min(511, vx + edge);) {
            const d = abs(i - vx)
            const x = round(i + (r.unit() - 0.5) * (1 + 4 * size) + ripple)
            const u = min(511, max(0, x))
            const wall = eye + (87 * d) / 271
            const source = max(0, floor(2 * wall - j - (0.81 + r.unit() * 0.26) * (j - eye) * 0.8))
            const sheen = cos(i * 0.33 + j * 0.45) * 0.05 + r.unit() * 0.12
            let c = mix(road, g.at(u, source), 0.21 + (p.wet ? 0.29 : 0.16) + sheen)
            if (d > 175 * s) {
                c = mix(c, joint ? p.ink : p.stone, joint ? 0.91 : 0.28)
                if (d < 179 * s) c = mix(c, p.glass, 0.57)
                else if (d < 185 * s) c = mix(c, building, 0.81)
            }
            const w = max(1, round(r.unit() * (1 + 8 * size)))
            g.span(i, j, w, c)
            i += w
        }
    }
    for (const d of [-1, 1]) {
        const c = d === -1 ? pink : aqua
        for (const [dx, m] of [
            [160, 0.65],
            [167, 0.37],
            [210, 0.26]
        ])
            g.line(vx + dx * d * 0.09, eye + 8, vx + dx * d * 1.39, H, mix(p.ink, c, 0.39), m)
        for (let j = 0; j < 260; j++) {
            const y = r.int(eye + 6, H),
                x = vx + d * (r.int(52, 189) * v.ground(y) + r.int(-6, 7))
            g.rect(
                x,
                y,
                max(1, (r.int(3, 15) * (y - eye)) / 106),
                r.unit() + 0.27,
                mix(g.at(x, y), j % 4 ? c : p.glass, r.unit() * 0.42)
            )
        }
        for (let j = 0; j < 3; j++) {
            const far = v.scale(-317 + j * 127)
            const near = v.scale(-262 + j * 127)
            g.poly(v.plane(vx + d * 182, vx + d * 209, floorY, far, near), p.ink)
            for (let k = 0; k < 9; k++) {
                const scale = v.scale(-317 + j * 127 + k * 6.1)
                g.rect(
                    vx + (d < 0 ? -209 : 182) * scale,
                    v.v(floorY, scale),
                    27 * scale,
                    0.95 * scale,
                    mix(p.stone, c, 0.25)
                )
            }
        }
    }
    g.glow(vx, eye, 86, p.fog, 0.43)
}

function passerby(a: Artwork, g: Layer, x: number, y: number, h: number, c: number) {
    const { p } = a
    const b = 0x100f26
    g.oval(x, y, h * 0.24, 0.7 + h * 0.022, b)
    g.oval(x, y - h * 0.81, h * 0.094, h * 0.129, b)
    const jacket = mix(b, c, x % 3 ? 0.104 : 0.22)
    const stride = ((x % 4) - 1.5) * 0.036
    const pt = (u: number, v: number): Point => [x + h * u, y - h * v]
    for (const d of [-1, 1]) {
        const ankle = d * (0.103 + stride)
        const leg = [pt(d * 0.051, 0.49), pt(d * 0.062, 0.25), pt(ankle, 0.034)]
        g.path(leg, b, 0.074 * h)
        g.line(...pt(ankle, 0.031), ...pt(ankle + 0.055 * d, 0.016), b, h * 0.056)
        for (let i = 0; i < 18; i++) {
            const v = 1 + i * 0.067 * h,
                offset = cos(v * 0.94) * 0.051
            const col = mix(g.at(x, y + v), b, 0.76 - i * 0.041)
            g.span(x + (ankle + offset - 0.051) * h, y + v, h * (i < 5 ? 0.09 : 0.19), col)
        }
    }
    g.poly(
        [
            pt(-0.075, 0.76),
            pt(-0.133, 0.681),
            pt(-0.084, 0.52),
            pt(-0.145, 0.35),
            pt(0.13, 0.36),
            pt(0.083, 0.48),
            pt(0.107, 0.663),
            pt(0.062, 0.752)
        ],
        jacket
    )
    g.path([pt(-0.036, 0.76), pt(-0.127, 0.67), pt(-0.151, 0.49), pt(-0.119, 0.39)], b, h * 0.066)
    g.path([pt(0.078, 0.711), pt(0.144, 0.54), pt(0.081, 0.603)], b, h * 0.059)
    g.path([pt(-0.073, 0.76), pt(-0.142, 0.67), pt(-0.171, 0.492)], c, 0.66)
    g.line(...pt(0.078, 0.74), ...pt(-0.094, 0.46), p.shade, 0.93)
    g.rect(...pt(-0.16, 0.534), h * 0.14, h * 0.16, b)
    g.line(...pt(-0.16, 0.53), ...pt(-0.06, 0.53), c, 0.52)
    if (p.wet) {
        const w = (x % 3 ? 0.37 : 0.446) * h
        g.line(x + w * 0.23, y - 0.57 * h, x + w * 0.23, y - 1.18 * h, p.shade, 0.86)
        g.oval(x, y - h * 0.964, w, h * 0.174, b)
        for (let i = -3; i < 3; i++) {
            const v = (j: number): Point => [x + (w * j) / 3, y - h * (0.96 + 0.195 * Math.sqrt(1 - (j * j) / 9))]
            g.poly(
                [v(i), v(i + 1), [x + (w * (i + 1)) / 3, y - h * 0.95], [x + (w * i) / 3, y - h * 0.95]],
                mix(b, c, 0.35 + 0.08 * i)
            )
            g.line(...v(i), ...v(i + 1), i < 0 ? c : p.glass, 0.8)
        }
    }
}

function sideHeight(d: number, k: number) {
    return (d === -1 ? [364, 527, 462, 673, 581, 792] : [389, 409, 667, 731, 494, 538])[k]
}

export function neonLane(a: Artwork) {
    const { back: g, p, rng: r } = a
    // A slot of sky between offset towers. The glow, wires, ads and pavement
    // follow the same optical axis in both landscape and portrait framing.
    for (let j = 0; j < 9; j++) {
        const x = 191 + j * 15,
            y = r.int(-46, 37) + (j === 4 ? 97 : 0),
            c = j % 2 ? blue : aqua
        const edge = mix(p.sky, building, 0.34)
        g.rect(x, y, 16, eye + 5 - y, edge)
        g.rect(x + 1, y + 2, 3, eye - y, mix(edge, c, 0.12))
        g.rect(x + 13, y + 3, 0.71, eye - y, c)
        g.rect(x + 4, y - 11, 0.62, 12, p.dark)
        for (let u = y + 2; u < eye; u += 3.66)
            for (let k = 0; k < 4; k++) {
                g.rect(x + 2.5 + k * 2.8, u, 2.2, 1.34, mix(edge, k === 1 ? pink : c, r.unit() * 0.49))
            }
    }
    g.glow(vx, eye - 17, 74, aqua, 0.58, 1.91)
    g.glow(vx, eye, 31, pink, 0.53, 1.66)
    const scale = [1.14, 0.77, 0.532, 0.327, 0.204, 0.126, 0.056]
    for (const d of [-1, 1]) {
        for (let k = 5; k >= 0; k--) {
            const s = scale[k],
                end = scale[k + 1],
                u = vx + d * 271 * s,
                v = vx + d * 271 * end
            const top = eye + (floorY - eye) * s,
                last = eye + (floorY - eye) * end
            const height = sideHeight(d, k)
            const t = top - height * s,
                lastTop = last - height * end
            const c = signs[(k + (d === -1 ? 0 : 1)) % 6]
            if (!g.outside((u + v) / 2, abs(u - v) / 2 + 3)) {
                const block = frontage(a, d, k)
                // Continue the wall above the retail floors, with service
                // windows and lit mullions following the rising roofline.
                g.poly(
                    [
                        [u, t],
                        [v, lastTop],
                        [v, last],
                        [u, top]
                    ],
                    building
                )
                for (let j = 310; j < height; j += 24) {
                    for (let m = 0; m < 9; m++) {
                        const sc = (n: number) => (s * end) / (end + ((s - end) * n) / 9)
                        const q = sc(m),
                            r = sc(m + 0.68)
                        const light = mix(p.ink, c, 0.21 + 0.18 * cos(j + m + d))
                        g.poly(
                            [
                                [vx + d * 271 * q, eye + (87 - j) * q],
                                [vx + d * 271 * r, eye + (87 - j) * r],
                                [vx + d * 271 * r, eye + (102 - j) * r],
                                [vx + d * 271 * q, eye + (102 - j) * q]
                            ],
                            light
                        )
                    }
                }
                project(g, block, 162, 248, u, v, top, last, eye, p.air, 0.052 * k, 309 * s)
                g.line(u, t, v, lastTop, building, 2)
            }
            for (let j = 0; j < 8; j++) {
                const height = 99 + j * 39
                if (height > sideHeight(d, k)) break
                const w = height > 236 ? 1.03 : 1.6
                g.line(u, top - height * s, v, last - height * end, building, 3.6 * s)
                if (j % 2 === 0) g.line(u, top - (height + 1.67) * s, v, last - (height + 1.67) * end, c, w * s)
            }
            for (let j = 0; j < 3; j++) {
                const i = u + d * 3 * j * s
                g.line(i, t, i, top, j === 1 ? mix(building, c, 0.21) : building, 2.72 * s)
            }
            // Night signs at varying heights on projecting steel brackets.
            if (k < 5) {
                const names =
                    d < 0
                        ? ['カゼ', 'ネオン', 'ゲーム', 'サクラ', 'ミズ']
                        : ['ラーメン', 'ホテル', 'ネオン', 'カゼ', 'ミズ']
                const xpos = v - d * (k === 0 ? 25 : 25) * s
                const width = max(6, s * (k % 2 ? 37 : 28))
                const y = (d === -1 ? [21, 76, 29, 63, 90] : [38, 14, 66, 41, 85])[k]
                lightbox(a, g, xpos, y, width, names[k], c, d)
                if (k === 3)
                    lightbox(
                        a,
                        g,
                        xpos + d * 11,
                        d < 0 ? 36 : 84,
                        width * 0.68,
                        d < 0 ? 'ミズ' : 'サクラ',
                        d < 0 ? pink : red,
                        d
                    )
            }
            g.glow((u + v) / 2, top - 63 * s, 76 * s, c, 0.31, 1.39)
        }
    }
    for (let n = 0; n < 9; n++) {
        const x = n < 4 ? 125 + n * 9 : r.int(1, 171),
            y = n < 4 ? 12 - n * 5 : r.int(-33, 34)
        const end = r.int(335, 479),
            drop = n < 4 ? 42 + n * 2.34 : r.int(31, 76),
            rot = r.int(-26, 19)
        const cable: Point[] = []
        for (let i = 0; i <= 41; i++) {
            const k = i / 41,
                u = x + (end - x) * k,
                v = y + rot * k + drop * k * (1 - k) * 4
            cable.push([u, v])
            if (i % 7 === 1 && n % 3 === 0) g.rect(u - 1.8, v - 2, 3.88, 5, building)
        }
        g.path(cable, n % 3 ? building : p.shade, n % 2 ? 0.83 : 1.39)
    }
    g.glow(255, 95, 71, blue, 0.36, 1.76)
    gate(a, g)
    puddles(a, g)
    for (const [x, y, h, c] of [
        [230, 145, 14, pink],
        [278, 143, 11, aqua],
        [260, 151, 21, aqua],
        [218, 166, 33, pink],
        [298, 159, 26, aqua]
    ])
        passerby(a, g, x, y, h, c)
    g.glow(vx, 145, 26, pink, 0.38, 0.76)
    g.glow(195, 130, 59, pink, 0.27, 1.49)
    g.glow(317, 124, 57, aqua, 0.28, 1.81)
    vending(a, g, 37, 210, 0x833363)
    g.animate('holo', 252, 77, 20, aqua)
    for (const [x, y, s] of [
        [183, 170, 19],
        [354, 181, 14],
        [81, 209, 29]
    ])
        g.animate('steam', x, y, s, p.glass)
}

function gate(a: Artwork, g: Layer) {
    const { p } = a
    const ink = mix(p.ink, pink, 0.15)
    g.fade(239, 114, 33, 28, mix(p.air, pink, 0.16), mix(p.fog, pink, 0.3))
    for (let j = 0; j < 4; j++) {
        const u = 239 + j * 8,
            v = 120 + sin(j * 4) * 4
        const tone = mix(pink, building, 0.69)
        g.rect(u, v, 8, 19, tone)
        for (let k = 0; k < 5; k++) g.rect(u + 1, v + 1 + 2.8 * k, 5, 0.92, mix(tone, k % 2 ? aqua : pink, 0.53))
    }
    for (let i = 0; i < 5; i++) {
        g.rect(239, 135 + i * 1.6, 32, 1.52, p.shade)
        g.rect(239, 135 + i * 1.6, 32, 0.52, pink)
    }
    for (const u of [238, 271]) {
        g.rect(u, 101, 3.4, 43, ink)
        g.rect(u + 0.5, 111, 0.62, 30, pink)
        g.rect(u - 1, 115, 5, 3, p.ink)
        g.rect(u - 1, 139, 5, 5, p.ink)
        g.rect(u - 3, 112, 9, 2, pink)
        g.rect(u - 2.4, 113, 7, 0.73, p.glass)
    }
    g.rect(235, 103, 41, 9, ink)
    g.path(
        [
            [231, 100],
            [238, 102],
            [274, 102],
            [280, 100]
        ],
        p.ink,
        3
    )
    g.path(
        [
            [231, 100],
            [238, 102],
            [274, 102],
            [280, 100]
        ],
        pink,
        1.32
    )
    g.rect(237, 104, 37, 7, pink)
    g.rect(238, 104.6, 35, 5.84, building)
    letters(g, 'NIGHT 07', 240, 105.29, mix(pink, 0xffffff, 0.7), 0.68)
    g.glow(255, 108, 29, pink, 0.38, 0.37)
    for (let j = 0; j < 8; j++) {
        const x = 241 + j * 4.15
        g.line(x, 112, x, 115, p.ink, 0.61)
        g.oval(x, 116, 1.56, 2.17, j % 2 ? pink : aqua)
        g.oval(x - 0.25, 115.8, 0.56, 1.2, p.sun)
    }
    g.animate('sign', 237, 104, 37, pink, 7)
}

// A light sculpture is built from longitudinal ribbons around a moving
// centreline. The head is stable and the tail lags with the travelling wave.
export function koi(g: Layer, x: number, y: number, s: number, c: number, t: number) {
    x += cos(t * 0.72) * 5
    y += sin(t * 0.91) * 3
    const pt = (u: number, v: number): Point => [
        x + u * s,
        y + v * s + s * (-0.21 * u + 0.21 * sin(3 * u + t * 2) * (1 - u) * 0.54)
    ]
    const milk = 0xceffff
    g.glow(x, y, s * 1.63, c, 0.35, 1.21)
    const fin = (pts: Point[], tint: number) => {
        const ps = pts.map(([u, v]) => pt(u, v))
        g.poly(ps, mix(0x3c5395, tint, 0.37))
        g.path(ps, tint, 0.62)
    }
    fin(
        [
            [-0.51, -0.09],
            [-1, -0.48],
            [-0.9, -0.13],
            [-0.78, 0.013],
            [-0.97, 0.3],
            [-0.57, 0.174],
            [-0.51, -0.09]
        ],
        c
    )
    fin(
        [
            [-0.2, -0.13],
            [0.057, -0.38],
            [0.44, -0.18]
        ],
        pink
    )
    fin(
        [
            [0.04, 0.17],
            [-0.2, 0.42],
            [0.37, 0.14]
        ],
        c
    )
    const top: Point[] = [],
        bottom: Point[] = []
    for (let i = 0; i <= 22; i++) {
        const u = i / 22,
            v = 0.045 + 0.206 * sin(PI * u ** 1.6)
        top.push(pt(u * 1.48 - 0.59, -v))
        bottom.push(pt(u * 1.48 - 0.59, v))
    }
    g.poly([...top, ...bottom.slice().reverse()], mix(c, 0x1c467d, 0.37))
    g.path(top, milk, 0.9)
    g.path(bottom, c, 0.82)
    for (let j = 0; j < 5; j++) {
        const u = j * 0.146 - 0.22
        g.path([pt(u, -0.1), pt(u - 0.05, 0.01), pt(u, 0.092)], j % 2 === 1 ? milk : c, 0.68)
    }
    g.oval(...pt(0.68, -0.033), 1.61, 1.63, 0x0c3456)
    g.oval(...pt(0.71, -0.064), 0.74, 0.76, milk)
    g.path([pt(0.4, -0.19), pt(0.53, 0), pt(0.42, 0.173)], milk, 0.84)
    g.path([pt(0.84, 0.043), pt(0.89, 0.21), pt(1.03, 0.16)], milk, 0.52)
    g.path([pt(0.83, 0.066), pt(0.96, 0.38), pt(1.09, 0.2)], c, 0.59)
    for (let i = 0; i < 8; i++) {
        const q = (i * 0.39 + t * 0.18) % 1
        g.oval(x + s * (0.61 + q * 0.25 + sin(i) * 0.22), y - s * (0.36 + q * 1.23), 0.51, 0.47, milk)
    }
    g.glow(x, y, s, pink, 0.13, 0.49)
}
