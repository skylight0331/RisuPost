import { cabin } from './orbitCity'
import { cockpit } from './driver'
import { Artwork, W, H, PI, min, max, abs, sin, cos, round, floor, mix, clip, type Point } from './paints'
import { View } from './perspective'
import { type } from './architecture'
import { metal, timber } from './surface'
import { roomShell, interior, windowBay, light } from './room'
import { cup, pillow, papers, table } from './furniture'
import { figure, rivet } from './props'
import { cosmos, undersea } from './other'
import { hills, cloud, water } from './horizon'

function transit(a: Artwork) {
    const { p, front: g, back: b, rng: r } = a
    const train = a.is('train'),
        bus = a.is('bus')
    const t = new View(train ? 270 : bus ? 238 : 256, 102, 145, 309)
    const cx = t.x,
        ww = train ? 59 : bus ? 53 : 61
    const frame = mix(0x94a4ad, p.shade, p.night ? 0.5 : 0.21),
        trim = mix(frame, p.ink, 0.65)
    const light = mix(frame, p.sun, 0.67)
    const cloth = train ? 0x306d71 : bus ? 0x385779 : 0x55547d
    const low = mix(cloth, p.ink, 0.48)
    const l = cx - ww,
        h = cx + ww
    roomShell(a, {
        view: t,
        left: l,
        right: h,
        wall: frame,
        roof: 61,
        floor: 'carpet',
        outside: bus ? 'valley' : 'city'
    })
    g.fade(0, 144, W, 113, trim, mix(frame, p.shade, 0.63))
    if (!train && !bus) cloudscape(a)
    // Repeated side bays, overhead luggage shelves and the floor ribbon all
    // use one camera. Props that hang into the aisle are then painted in
    // order, from the door to the viewer.
    for (const d of [-1, 1]) {
        for (let u = d < 0 ? l : h; u >= 0 && u < W; u += d) {
            const s = abs(u - cx) / ww,
                z = t.depth(s)
            const phase = z % (train ? 94 : 46)
            const door = train && phase >= 62
            const strip = (y: number, height: number, c: number) => g.rect(u, t.v(y, s), 1, max(1, height * s), c)
            const col = mix(frame, p.ink, 0.06 + 0.051 * s)
            strip(61, 85, col)
            strip(61, 4, trim)
            strip(65, 6, frame)
            strip(72, 1, trim)
            strip(74, 1, light)
            strip(139, 6, trim)
            if (door) {
                const b = phase - 62
                strip(75, 68, trim)
                if (b > 1 && b < 31 && abs(b - 16) > 0.65) {
                    strip(77, 64, frame)
                    if (b % 16 > 3 && b % 16 < 13) {
                        strip(83, 26, p.ink)
                        strip(84, 24, 0)
                    }
                    strip(119, 3, p.gold)
                }
                strip(143, 2, p.gold)
            } else {
                const bay = train ? 62 : 46
                const corner = 3 * max(0, 1 - min(phase, bay - phase) / 7) ** 2
                if (phase > 3 && phase < bay - 3) {
                    strip(80 + corner, 31 - corner * 2, trim)
                    if (phase > 4 && phase < bay - 4) {
                        strip(82 + corner, 26 - corner * 2, 0)
                        strip(108 - corner, 1, light)
                        if (bus || train) {
                            strip(91, 0.95, trim)
                            strip(92, 0.43, frame)
                        }
                        if (phase < 7 || abs(phase - 18) < 1)
                            for (let y = t.v(83, s); y < t.v(107, s); y++) b.shade(u, y, p.sun, 0.22)
                    }
                }
                if (!bus && !train && phase > 10 && phase < 34) {
                    strip(79, 36, col)
                    strip(85 + corner, 24 - corner * 2, light)
                    strip(87 + corner, 20 - corner * 2, 0)
                }
                if (phase < 2) {
                    strip(76, 45, trim)
                    strip(77, 42, frame)
                }
                if (phase > 10 && phase < 24) {
                    strip(76, 3, trim)
                    if (floor(phase) % 2 === 0) strip(77, 1, p.glass)
                }
                if (train) {
                    strip(114, 13, mix(cloth, p.ink, 0.19 + 0.063 * s))
                    strip(113, 1, low)
                    strip(114, 0.9, mix(cloth, p.glass, 0.43))
                    strip(126, 6, low)
                    for (let j = 0; j < 4; j++) strip(117 + 2 * j, 0.46, cloth)
                }
            }
        }
        const maxS = t.ground(H)
        for (const offset of [ww - 17, ww - 15]) {
            const u = cx + d * offset
            g.line(u, 145, t.u(u, maxS), H, offset === ww - 17 ? p.gold : trim, 2)
        }
        g.poly(t.plane(cx + d * (ww - 15), cx + d * (ww - 4), 145, 1, maxS), mix(p.stone, p.ink, 0.46))
    }
    g.rect(l, 61, ww * 2, 84, frame)
    if (bus) windowBay(a, l + 7, 75, ww * 2 - 14, 45, 2, false, false, false)
    else {
        metal(a, g, cx - 23, 67, 46, 78, trim)
        g.rect(cx - 20, 71, 40, 72, frame)
        g.rect(cx - 14, 79, 28, 37, trim)
        g.rect(cx - 12, 81, 24, 33, p.ink)
        if (train) {
            g.fade(cx - 10, 84, 20, 27, p.glass, p.shade)
            for (let i = 0; i < 4; i++) g.rect(cx - 9 + i * 5, 86 + i, 3, 23 - i * 2, trim)
        }
        g.rect(cx - 16, 123, 6, 2, p.stone)
        g.rect(cx + 14, 105, 2, 13, light)
        g.rect(cx - 13, 64, 26, 4, p.dark)
        g.span(cx - 7, 66, 14, p.mint)
        for (const d of [-1, 1]) {
            g.rect(cx + d * 36 - 7, 87, 14, 21, light)
            g.rect(cx + d * 36 - 5, 89, 10, 8, d > 0 ? cloth : p.hot)
            g.span(cx + d * 36 - 5, 100, 9, trim)
        }
    }
    for (let y = 0; y < 62; y++) {
        const s = (t.y - y) / (t.y - 61),
            z = t.depth(s)
        const hue = z % 26 < 1.1 ? trim : mix(frame, p.ink, 0.16 + 0.053 * s)
        g.span(t.u(l, s), y, ww * 2 * s, hue)
        for (const d of [-1, 1]) {
            const u = cx + 32 * d * s
            g.span(u - s * 6, y, s * 12, trim)
            if (z % 52 < 45) g.span(u - s * 4, y, s * 8, light)
            g.span(cx + d * 12 * s, y, s * 0.68, trim)
        }
    }
    for (let j = 0; j < 9; j++) {
        const z = 16 + j * 27,
            s = t.scale(z),
            v = t.v(62, s)
        if (v > 0) {
            metal(a, g, cx - 8 * s, v, 16 * s, 4 * s, trim)
            g.span(cx - 6 * s, v + s, s * 12, p.glass)
        }
    }
    if (train) {
        for (const d of [-1, 1]) {
            const u = t.x + 39 * d
            for (let k = 0; k < 3; k++) {
                const far = t.scale(94 * k),
                    near = t.scale(94 * k + 62)
                const wall = cx + d * (ww - 1)
                g.poly(t.plane(u, wall, 127, far, near), cloth)
                const front = t.point(u, 127, near)
                g.poly([t.point(u, 127, far), front, t.point(u, 139, near), t.point(u, 139, far)], trim)
                g.line(...t.point(u, 127, far), ...front, light, 2)
                g.line(...t.point(u, 130, far), ...t.point(u, 130, near), low, 3)
                for (let i = 0; i < 5; i++) {
                    const s = t.scale(94 * k + i * 12)
                    g.line(...t.point(u, 127, s), ...t.point(wall, 127, s), low)
                    g.line(...t.point(u, 126, s), ...t.point(wall, 126, s), mix(cloth, light, 0.42))
                }
                for (const s of [far, near]) {
                    const x = t.u(u, s),
                        y = t.v(136, s)
                    if (x < -80 || x > W + 80) continue
                    const shape: Point[] = [
                        [x, y],
                        [x - 2 * d * s, y - 18 * s],
                        [x + 6 * d * s, y - 28 * s],
                        [x + 18 * d * s, y - 29 * s],
                        [x + 18 * d * s, y - 3 * s]
                    ]
                    g.poly(shape, mix(frame, p.shade, 0.43))
                    g.path(shape, light, max(1, round(1.5 * s)))
                    g.path(
                        [
                            [x + 2 * d * s, y - 2 * s],
                            [x + d * s, y - 17 * s],
                            [x + 9 * d * s, y - 24 * s]
                        ],
                        trim,
                        max(1, round(0.65 * s))
                    )
                    g.rect(x - 1, t.v(71, s), s * 1.4, 48 * s, p.stone)
                    g.rect(x - 1, t.v(71, s), 1, 48 * s, light)
                    g.rect(x - 2 * s, t.v(107, s), 4 * s, s * 3, p.gold)
                    for (let k = 0; k < 5; k++)
                        g.span(x + d * 4 * s - (d < 0 ? 9 * s : 0), y - (9 + k * 2) * s, 8 * s, trim)
                    rivet(g, x + d * 6 * s, y - 21 * s, light, p.ink)
                    rivet(g, x + d * 13 * s, y - 21 * s, light, p.ink)
                }
            }
        }
    } else {
        for (let j = 0; j < 8; j++) {
            const z = 11 + j * 31,
                s = t.scale(z),
                y = t.v(142, s)
            for (const d of [-1, 1])
                for (const n of [1, 0]) {
                    const x = t.u(cx + d * (22 + n * 19), s)
                    if (x < -54 || x > W + 54) continue
                    const v = y - 38 * s,
                        w = 9.6 * s
                    const c = bus ? mix(cloth, 0x4c71a4, (j % 3) * 0.22) : cloth
                    g.oval(x, v, w, 4 * s, low)
                    g.rect(x - w, v, 2 * w, 37 * s, low)
                    g.fade(x - w + s, v, 2 * w - 2 * s, 28 * s, c, trim)
                    g.rect(x - 7 * s, v - 1 * s, 14 * s, 9 * s, light)
                    g.span(x - 6 * s, v + 6 * s, 12 * s, p.stone)
                    g.span(x - 6 * s, v, 12 * s, 0xe7dace)
                    for (let k = 0; k < 6; k++) g.dot(x + (k * 2 - 5) * s, v + 5 * s, p.stone)
                    const id = ((j * 2 + n + (d < 0 ? 1 : 3)) % 9) + 1
                    if (s > 1.25) {
                        g.rect(x - 4, v + s, 8, 7, trim)
                        figure(g, x - 1, v + s + 1, id, light)
                    }
                    for (const u of [x - 8 * s, x + 7 * s]) {
                        g.rect(u, v + 3 * s, s * 0.62, 21 * s, mix(c, light, 0.26))
                        rivet(g, u, v + 27 * s, light, p.ink)
                    }
                    if (!bus) {
                        metal(a, g, x - 7 * s, v + 12 * s, 14 * s, 11 * s, trim)
                        g.rect(x - 6 * s, v + 13 * s, 12 * s, 8 * s, p.ink)
                        g.rect(x - 6 * s, v + 26 * s, 12 * s, 3 * s, frame)
                        if (id % 3 !== 2) {
                            g.fade(x - 5 * s, v + 14 * s, 10 * s, 6 * s, c, 0x78c4cc)
                            g.oval(x - 2 * s, v + 17 * s, 2 * s, s, light)
                            g.span(x - 4 * s, v + 19 * s, 6 * s, p.sun)
                        }
                        g.rect(x - 6 * s, v + 25 * s, 12 * s, 7 * s, trim)
                        g.span(x - 6 * s, v + 25 * s, 12 * s, light)
                        g.rect(x - s, v + 24 * s, 3 * s, 2 * s, frame)
                    } else {
                        g.rect(x - 5 * s, v + 10 * s, 10 * s, 3 * s, p.dark)
                        if (id % 3 === 1) {
                            g.rect(x - 5 * s, v + 14 * s, 8 * s, 8 * s, light)
                            g.rect(x - 5 * s, v + 14 * s, 8 * s, 2 * s, p.hot)
                            g.span(x - 4 * s, v + 17 * s, 4 * s, c)
                        } else if (id % 3 === 0) {
                            g.rect(x + s, v + 13 * s, 3.5 * s, 8 * s, p.glass)
                            g.rect(x + s * 2, v + 11 * s, 2 * s, 3 * s, p.mint)
                            g.rect(x + s, v + 16 * s, 3.5 * s, 2 * s, 0x3d7587)
                        }
                        g.rect(x - 6 * s, v + 19 * s, 12 * s, 6 * s, low)
                        for (let k = 0; k < 6; k++) {
                            const u = x - 6 * s + 2 * k * s
                            g.line(u, v + 18 * s, u + 2 * s, v + 24 * s, trim)
                            g.line(u + 2 * s, v + 18 * s, u, v + 24 * s, trim)
                        }
                        for (let k = 0; k < 4; k++) g.span(x - 6 * s, v + (17 + 2 * k) * s, 12 * s, frame)
                    }
                    g.rect(x - 10 * s, v + 26 * s, 20 * s, 2 * s, trim)
                    g.span(x - 10 * s, v + 26 * s, 20 * s, frame)
                    g.rect(x - 6 * s, v + 32 * s, 4 * s, 6 * s, p.ink)
                }
        }
    }
    for (const d of [-1, 1]) {
        const u = cx + d * 37
        g.line(u, 72, t.u(u, 4), t.v(72, 4), trim, 3)
        g.line(u, 73, t.u(u, 4), t.v(73, 4), light)
        if (train || bus)
            for (let i = 0; i < 17; i++) {
                const s = t.scale(i * 15)
                const x = t.u(u, s),
                    v = t.v(72, s)
                const handle = train ? trim : 0xe7ad66
                g.rect(x, v, 1.1 * s, 7 * s, handle)
                g.path(
                    [
                        [x, v + 6 * s],
                        [x - 3 * s, v + 12 * s],
                        [x + 3 * s, v + 12 * s],
                        [x, v + 6 * s]
                    ],
                    handle,
                    max(1, round(s))
                )
                g.span(x - 2 * s, v + 13 * s, 5 * s, light)
            }
    }
    if (train) {
        for (let j = 0; j < 3; j++) {
            const u = t.u(cx - 41, t.scale(j * 84 + 23))
            const v = t.v(72, t.scale(j * 84 + 23))
            const w = round(20 * t.scale(j * 84 + 23))
            g.rect(u - w, v + 3, w, w * 0.48, trim)
            g.rect(u - w + 1, v + 4, w - 2, w * 0.42, frame)
            g.rect(u - w + 3, v + 5, w * 0.34, w * 0.33, j % 2 ? p.hot : cloth)
            for (let n = 0; n < 4; n++) g.span(u - w * 0.55, v + 6 + n * 2, w * 0.39, trim)
        }
    }
    if (!p.night && train)
        for (let v = 145; v < H; v++) {
            const s = t.ground(v)
            for (let x = max(0, round(cx - s * 37)); x < min(W, cx + s * 37); x++) {
                const z = t.depth(s) - ((x - cx) / s) * 0.58
                if (z % 72 > 38 || z % 72 < 1) continue
                g.shade(x, v, p.sun, clip((v - 145) / 179) * 0.48)
            }
        }
    if (bus) {
        g.rect(cx - 19, 60, 38, 9, p.ink)
        type(g, 'POST', cx - 16, 61, p.mint)
        g.oval(cx + 12, 64, 2, 2, p.gold)
    }
    g.glow(cx, 114, 141, p.glass, 0.16)
    if (!p.night) {
        g.glow(37, 98, 173, p.sun, 0.32)
        g.glow(396, 130, 139, p.sun, 0.16)
    }
    g.glow(cx, 226, 93, light, 0.25, 1.53)
    g.flecks(r, 76, 161, 327, 91, 427, light, 0.11, 3)
}

export function vehicle(a: Artwork) {
    if (a.is('train', 'bus', 'airplane')) transit(a)
    else if (a.is('car', 'spaceship', 'submarine', 'cockpit')) bridges(a)
    else compartments(a)
}

function cloudscape(a: Artwork) {
    const { back: b, p, rng: r } = a
    b.fade(0, 0, W, 131, p.sky, p.horizon)
    b.fade(0, 130, W, 126, p.horizon, p.shade)
    b.oval(a.sunX, 86, p.night ? 12 : 25, p.night ? 14 : 25, p.sun)
    b.glow(a.sunX, 84, 163, p.sun, p.night ? 0.26 : 0.62)
    for (let j = 0; j < 3; j++)
        for (let i = 0; i < 8; i++) {
            const size = r.int(57, 152)
            cloud(b, r, i * 72, 105 + 34 * j + r.int(-12, 13), size, r.int(14, 37), p.sun, p.fog, p.stone)
        }
}

function dial(a: Artwork, x: number, y: number, size: number, theta: number, c: number) {
    const g = a.front
    g.oval(x, y, size + 3, size + 3, a.p.ink)
    g.ring(x, y, size + 2, a.p.stone)
    g.ring(x, y, size, mix(a.p.dark, c, 0.26))
    for (let k = 0; k < 27; k++) {
        const t = PI * (0.8 + (1.39 * k) / 26)
        const u = cos(t),
            v = sin(t)
        const h = size - (k % 3 ? 3 : 5)
        g.line(x + h * u, y + h * v, x + (size - 2) * u, y + (size - 2) * v, k > 21 ? a.p.hot : c)
    }
    g.line(x, y, x + cos(theta) * size * 0.78, y + sin(theta) * size * 0.78, a.p.hot, 2)
    g.oval(x, y, 3, 3, a.p.shade)
    rivet(g, x, y, c, a.p.ink)
}
function panel(a: Artwork, x: number, y: number, w: number, h: number, c: number) {
    const { p, front: g, rng: r } = a
    metal(a, g, x - 2, y - 2, w + 4, h + 4, mix(c, p.ink, 0.21))
    g.rect(x, y, w, h, p.ink)
    g.fade(x + 4, y + 4, w - 8, h - 8, mix(c, p.ink, 0.81), mix(c, p.ink, 0.68), 8)
    for (const u of [x + 1, x + w - 3]) for (const v of [y + 1, y + h - 3]) rivet(g, u, v, p.stone, p.ink)
    for (let j = 0; j < 6; j++) {
        g.span(x + 7, y + 7 + j * 4, r.int(4, round(w * 0.31)), j % 2 ? c : p.stone)
        g.rect(x + 7 + j * 3, y + h - 8, 2, 4, r.unit() > 0.53 ? c : p.stone)
    }
    const u = x + w * 0.68,
        v = y + h * 0.52,
        rad = min(w * 0.21, h * 0.38)
    for (const s of [0.41, 0.75, 1]) g.ring(u, v, rad * s, mix(c, p.ink, 0.56))
    g.line(u - rad, v, u + rad, v, c)
    g.line(u, v - rad, u, v + rad, c)
    for (let j = 0; j < 5; j++) g.rect(u + r.int(-6, 6), v + r.int(-6, 6), 2, 2, c)
    if (x > 310) {
        g.rect(x + 6, y + 6, w - 12, h - 12, p.ink)
        for (let i = 0; i < 5; i++) g.span(x + 7, y + 8 + i * 9, w - 15, 0x204556)
        let last: Point = [x + 7, y + 25]
        for (let i = 0; i < w - 14; i++) {
            const v = y + 25 + 9 * sin(i * 0.19) + 3 * sin(i * 0.49) + sin(i * 0.87) * 2
            g.line(...last, x + 7 + i, v, c)
            last = [x + 7 + i, v]
        }
        type(g, a.is('submarine') ? 'ECHO' : 'POWER', x + 9, y + 9, p.glass)
    }
    g.glow(u, v, w * 0.56, c, 0.19)
    g.animate('light', u - 4, v + 3, 3, c)
}
function bridges(a: Artwork) {
    if (a.is('car')) return cockpit(a)
    const { p, front: g } = a
    if (a.is('spaceship')) {
        a.indoor = true
        cosmos(a)
        return cabin(a)
    }
    const sub = a.is('submarine')
    const tint = sub ? 0x91edaf : 0x8ae6d1
    const steel = sub ? 0x245455 : 0x384658,
        low = mix(steel, p.ink, 0.63)
    a.indoor = true
    if (sub) {
        undersea(a)
        g.pixels.fill(0)
        g.fine?.pixels.fill(0)
        g.motion.length = 0
    } else cloudscape(a)
    if (sub) {
        for (let y = 0; y < 166; y++)
            for (let x = 0; x < W; x++) {
                let inside = false
                for (const u of [87, 256, 425]) if ((x - u) ** 2 + (y - 87) ** 2 < 64 ** 2) inside = true
                if (!inside) g.dot(x, y, mix(low, steel, 0.34 + 0.16 * sin(x * 0.032)))
            }
        for (let i = 0; i < 3; i++) metal(a, g, 0, i * 5, W, 5, steel, 32)
        for (const x of [173, 339]) {
            metal(a, g, x - 9, 13, 18, 144, low, 6)
            for (let j = 0; j < 4; j++) metal(a, g, x - 11, 21 + j * 35, 22, 5, p.stone)
            g.oval(x, 88, 9, 9, p.dark)
            g.ring(x, 88, 6, 0xbe5044, 2)
            g.line(x - 5, 88, x + 5, 88, p.hot, 2)
        }
        for (const x of [87, 256, 425]) {
            g.ring(x, 87, 66, p.ink, 5)
            g.ring(x, 87, 64, p.stone, 4)
            g.ring(x, 87, 61, 0x407674, 2)
            for (let j = 0; j < 16; j++) {
                const u = x + 68 * cos((j * PI) / 8),
                    v = 87 + 68 * sin((j * PI) / 8)
                g.oval(u, v, 3, 3, low)
                rivet(g, u - 1, v - 1, p.glass, p.ink)
            }
        }
    } else {
        const h = 13
        g.rect(0, 0, W, h, low)
        for (const d of [-1, 1]) {
            const u = d < 0 ? 0 : W
            g.poly(
                [
                    [u, h - 4],
                    [u - d * 53, h],
                    [u, 156]
                ],
                steel
            )
            g.line(u - d * 52, h, u, 156, p.ink, 5)
            const axis = 256 + d * 71
            g.line(axis, 0, axis + d * 57, 167, p.ink, 19)
            g.line(axis + 4, 0, axis + 57 * d + 4, 167, steel, 11)
            g.line(axis + 7, 0, axis + 57 * d + 7, 167, p.stone, 2)
            for (let j = 0; j < 6; j++) rivet(g, axis + 7 + d * 9 * j, 14 + 26 * j, p.glass, p.dark)
            metal(a, g, d < 0 ? 28 : 332, 2, 152, h - 4, steel, 21)
        }
        metal(a, g, 194, 0, 124, h + 6, steel)
        for (let i = 0; i < 12; i++) g.rect(205 + i * 9, h - 8, 6, 5, i % 2 ? tint : p.shade)
        type(g, 'POST', 243, 1, p.glass)
    }
    const v = 160
    g.poly(
        [
            [0, v + 9],
            [80, v - 3],
            [426, v - 3],
            [512, v + 12],
            [512, H],
            [0, H]
        ],
        p.ink
    )
    g.fade(0, v + 11, W, H - v - 11, steel, low)
    g.span(0, v + 14, W, p.stone)
    for (let j = 0; j < 56; j++) {
        const u = 4 + j * 9
        g.rect(u, v + 18, 6, 3, low)
        if (j % 5 === 0) g.span(u, v + 18, 6, tint)
    }
    for (let j = 0; j < 5; j++) {
        const u = 15 + 99 * j
        if (j % 2 === 1) dial(a, u + 41, 220, 27, j * 0.82 + 2, tint)
        else panel(a, u, 188, 82, 56, tint)
        for (let k = 0; k < 7; k++) {
            const x = u + 12 * k
            g.rect(x, 249, 9, 6, p.ink)
            g.rect(x + 1, 250, 7, 4, k % 3 ? tint : p.hot)
        }
    }
    if (sub) {
        g.oval(255, 218, 57, 56, p.ink)
        g.ring(255, 218, 50, p.stone, 3)
        g.oval(255, 218, 46, 46, 0x0e3931)
        for (let k = 0; k < 4; k++) g.ring(255, 218, 11 + 11 * k, 0x26745d)
        g.line(211, 218, 299, 218, 0x489770)
        g.line(255, 175, 255, 255, 0x489770)
        g.line(255, 218, 287, 188, p.mint, 2)
        for (const [u, v] of [
            [232, 201],
            [280, 207],
            [267, 244]
        ]) {
            g.oval(u, v, 2, 2, tint)
            g.animate('light', u, v, 5, p.mint)
        }
    } else {
        for (let u = 220; u < 288; u++) {
            g.rect(u, 190, 1, 51, 0x305686)
            g.rect(u, 215 - (u - 255) * 0.07, 1, 26, 0x7d5035)
            g.dot(u, 216 - (u - 255) * 0.07, p.sun)
        }
        for (let k = -3; k <= 3; k++) g.span(247, 216 + k * 6, k % 2 ? 11 : 17, p.glass)
        g.span(227, 217, 23, p.gold)
        g.span(259, 217, 23, p.gold)
        g.oval(255, 216, 3, 3, p.gold)
    }
    if (!sub) {
        for (const d of [-1, 1]) {
            const u = 256 + d * 166
            g.path(
                [
                    [u, 256],
                    [u, 225],
                    [u + d * 11, 210],
                    [u + d * 11, 189]
                ],
                p.ink,
                10
            )
            g.rect(u + 11 * d, 189, 10, 4, p.hot)
        }
    }
}

function compartments(a: Artwork) {
    const { p, front: g, back: b, rng: r } = a,
        m = interior(a)
    const cable = a.is('cable-car'),
        sea = a.is('ship-cabin'),
        sky = a.is('airship')
    const sleeper = a.is('sleeper')
    const t = new View(cable ? 263 : sky ? 210 : 248, 95, 183, 346)
    roomShell(a, {
        view: t,
        side: cable ? 12 : 54,
        wall: cable ? 0x9e4132 : m.wood,
        outside: sea ? 'water' : sleeper ? 'city' : 'valley'
    })
    if (sky) cloudscape(a)
    if (sea) {
        b.fade(0, 60, W, 43, p.air, p.horizon)
        water(a, 103)
        b.oval(188, 101, 14, 2, p.ink)
        b.poly(
            [
                [188, 77],
                [188, 99],
                [204, 99]
            ],
            p.glass
        )
    }
    if (cable) {
        b.fade(0, 101, W, 114, p.sky, p.fog)
        hills(a, 1.09)
        g.rect(0, 24, W, 144, 0)
        for (const d of [-1, 1])
            for (let i = 0; i < 2; i++) {
                const u = d === 1 ? 512 : 0
                b.line(257 + 10 * i, 130, u, 3 + i * 13, p.ink, 2)
            }
        b.rect(254, 73, 3, 53, p.dark)
        b.span(228, 74, 53, p.dark)
        b.rect(230, 58, 52, 15, p.hot)
        for (let i = 0; i < 3; i++) b.rect(233 + 17 * i, 61, 13, 7, p.dark)
        for (const x of [14, 128, 383, 495]) metal(a, g, x - 4, 17, 9, 152, m.wood)
        metal(a, g, 0, 157, W, 16, p.shade, 63)
        g.rect(0, 137, W, 4, p.stone)
        g.span(0, 137, W, p.glass)
        for (let i = 0; i < 21; i++) g.rect(2 + i * 25, 175, 22, 8, mix(0xcb523a, p.shade, 0.38))
        for (const x of [52, 413]) {
            g.rect(x, 8, 26, 13, p.ink)
            type(g, '02', x + 8, 11, p.glass)
        }
        for (const d of [-1, 1]) {
            const x = d < 0 ? 0 : W
            g.poly(t.plane(x, x - d * 113, 169, 1, 1.68), 0xa35838)
            for (let j = 1; j < 7; j++) {
                const u = x - d * j * 16
                g.line(u, 169, t.u(u, 1.68), t.v(169, 1.68), m.dark)
            }
        }
        g.glow(93, 115, 131, p.sun, 0.21)
        return
    }
    if (sleeper) {
        windowBay(a, 170, 39, 173, 111, 2, true, false, false)
        for (const y of [104, 196]) {
            for (const d of [-1, 1]) {
                const from = d < 0 ? 0 : 367
                const u = d < 0 ? 94 : 386
                const sc = 1.39
                const backY = t.v(y, 0.87)
                const duvet = mix(0x475daf, p.ink, y < 120 ? 0.48 : 0.24)
                g.poly(t.plane(from, from + 144, y, 0.87, sc), m.paper)
                pillow(a, g, u, backY - 10, 35, 19, m.paper)
                g.poly(t.plane(from, from + 145, y, 1.05, sc), duvet)
                for (let k = 1; k < 13; k++) {
                    const u = from + k * 11
                    g.line(...t.point(u, y, 1.05), ...t.point(u, y, sc), mix(duvet, p.glass, k % 2 ? 0.22 : 0.09))
                }
                const v = t.v(y, sc),
                    u0 = t.u(from, sc)
                g.fade(u0, v, 145 * sc, 12, duvet, m.dark)
                g.span(u0, v, 145 * sc, m.paper)
                g.span(u0, v + 3, 145 * sc, p.stone)
                g.span(u0, v + 5, 145 * sc, p.stone)
                g.line(from + d * 3, y - 18, t.u(from + d * 3, sc), v - 14, p.stone, 2)
                g.rect(u0 + 141 * sc, v - 12, 4, 25, p.glass)
                metal(a, g, u0 - 3, v + 9, 145 * sc + 3, 9, p.stone)
                g.rect(u - 5, backY - 29, 45, 4, p.sun)
                g.glow(u + 16, backY - 27, 52, p.gold, 0.58, 0.54)
            }
        }
        metal(a, g, 71, 66, 5, 186, p.stone)
        metal(a, g, 108, 66, 5, 186, p.stone)
        for (let j = 0; j < 8; j++) metal(a, g, 74, 82 + j * 21, 37, 4, m.edge)
        table(a, g, 195, 196, 119, 49, 15)
        cup(a, g, 214, 141)
        papers(a, g, 264, 143, 28)
        return
    }
    if (sea || sky) {
        for (let i = 0; i < 13; i++) timber(a, g, 55 + i * 31, 21, 31, 161, m.wood)
        for (let j = 0; j < 3; j++) {
            const x = 119 + 131 * j
            const radius = sky ? 51 : 42
            g.oval(x, 92, radius + 9, radius + 9, p.ink)
            g.oval(x, 92, radius + 6, radius + 6, m.edge)
            g.oval(x, 92, radius, radius, 0)
            g.ring(x, 92, radius, m.dark, 2)
            g.ring(x, 92, radius + 4, p.gold)
            for (let k = 0; k < 18; k++) {
                const u = x + cos((k * PI) / 9) * (radius + 6),
                    v = 92 + sin((k * PI) / 9) * (radius + 6)
                g.oval(u, v, 2, 2, m.dark)
                rivet(g, u - 1, v - 1, p.sun, p.ink)
            }
            if (sky) {
                g.rect(x - 1, 92 - radius, 3, radius * 2, m.dark)
                g.rect(x - radius, 91, radius * 2, 3, m.dark)
                for (let i = 0; i < 2; i++) b.line(x - 19 + i * 7, 92 - radius, x + 19 + i * 7, 92 + radius, p.shade, 3)
            }
            g.glow(x, 91, radius + 6, p.sun, 0.18)
        }
        table(a, g, 108, 245, 292, 65, 29)
        if (sea) {
            g.poly(
                [
                    [147, 156],
                    [287, 161],
                    [307, 174],
                    [161, 179]
                ],
                m.paper
            )
            for (let i = 0; i < 25; i++) {
                const x = r.int(172, 272),
                    y = r.int(162, 172)
                g.oval(x, y, r.int(4, 8), r.int(1, 2), mix(m.edge, p.shade, 0.42))
            }
            g.line(198, 172, 226, 162, p.hot)
            g.oval(279, 166, 17, 8, m.dark)
            g.oval(279, 164, 13, 6, p.gold)
            g.line(271, 167, 287, 162, p.hot, 2)
            candleLamp(a, 338, 165)
            for (const x of [62, 453])
                for (let k = 0; k < 6; k++) g.oval(x, 208 - k * 5, 37, 5, k % 2 ? m.wood : m.dark)
        } else {
            g.ring(241, 178, 59, m.dark, 7)
            g.ring(241, 178, 56, m.edge, 4)
            for (let j = 0; j < 10; j++) {
                const u = 241 + 74 * cos(j * PI * 0.2),
                    v = 178 + 74 * sin(j * PI * 0.2)
                g.line(241, 178, u, v, m.wood, 5)
                g.oval(u, v, 4, 5, p.gold)
            }
            g.oval(242, 179, 16, 16, m.dark)
            g.oval(242, 179, 11, 11, p.gold)
            g.oval(242, 179, 7, 7, m.wood)
            rivet(g, 241, 178, p.glass, m.dark)
            dial(a, 356, 167, 23, 3.8, p.gold)
            dial(a, 117, 165, 17, 1.3, p.glass)
            metal(a, g, 0, 6, W, 19, m.dark, 68)
        }
        return
    }
    windowBay(a, 112, 33, 292, 102, 3, true)
    g.fade(43, 120, 429, 64, 0x793b47, 0x351d36)
    g.rect(43, 120, 429, 3, p.gold)
    for (let j = 0; j < 21; j++) {
        const u = 49 + j * 20
        g.line(u, 123, u + 23, 177, 0x5c293f)
        g.line(u + 24, 121, u + 2, 177, 0x943f45)
        rivet(g, u + 11, 147, p.gold, p.ink)
    }
    g.poly(t.plane(43, 471, 180, 1, 1.36), 0x6b2c3d)
    timber(a, g, 0, 211, W, 32, m.wood)
    for (let i = 0; i < 5; i++) g.line(80 + i * 90, 179, 19 + i * 120, 209, m.dark)
    for (const u of [75, 437]) {
        light(a, g, u, 57, 17, p.gold)
        timber(a, g, u - 21, 159, 42, 47, m.dark)
        g.span(u - 18, 159, 37, m.paper)
    }
}

function candleLamp(a: Artwork, x: number, y: number) {
    const { front: g, p } = a
    g.ring(x, y - 44, 6, p.ink, 2)
    g.oval(x, y, 16, 5, p.ink)
    g.fade(x - 11, y - 33, 22, 33, p.lit, p.hot)
    for (const d of [-1, 1]) g.rect(x + d * 11 - 1, y - 34, 3, 33, p.dark)
    g.line(x - 11, y - 30, x + 10, y - 3, p.dark)
    g.line(x + 10, y - 30, x - 11, y - 3, p.dark)
    g.poly(
        [
            [x - 15, y - 30],
            [x - 6, y - 42],
            [x + 6, y - 42],
            [x + 15, y - 30]
        ],
        p.ink
    )
    g.glow(x, y - 19, 66, p.gold, 0.58)
    g.animate('fire', x, y - 9, 12, p.gold)
}
