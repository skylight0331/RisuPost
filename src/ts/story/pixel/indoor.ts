import { station, artworkDesk, corridorProps } from './workrooms'
import { kitchenSink, basin } from './housewares'
import { exam, vitals, dropStand } from './clinic'
import { recording } from './soundRoom'
import { deskKit, satchel } from './props'
import { View } from './perspective'
import { Artwork, W, H, abs, sin, cos, round, min, max, PI, mix, type Layer } from './paints'
import { roomShell, interior, windowBay, greenery, bookshelf, light, lightPatch } from './room'
import { timber, cast, lip, metal, plaster } from './surface'
import { bed, table, chair, monitor, framed, cup, papers, pillow } from './furniture'
import { type } from './architecture'
import { hotSpring } from './springBath'
import { natatorium } from './natatorium'
import { rail } from './grove'

function bedroom(a: Artwork) {
    const { front: g, p, rng: r } = a,
        { paper, dark, wood, edge, cloth } = interior(a)
    const hotel = a.is('hotel'),
        student = a.is('dorm'),
        tiny = a.is('studio-flat')
    roomShell(a, {
        outside: hotel ? 'water' : 'city',
        floor: hotel ? 'carpet' : 'wood',
        side: hotel ? 38 : 62,
        view: new View(hotel ? 284 : student ? 224 : 253, student ? 104 : 82, 176, 313)
    })
    const u = hotel ? 292 : student ? 190 : tiny ? 275 : 224
    const w = hotel ? 151 : student ? 126 : tiny ? 138 : 172
    windowBay(a, u, 36, w, hotel ? 132 : 98, 3, true, false, !hotel)
    lightPatch(a, u, 177, w, 64, 3)
    if (!hotel) greenery(a, g, u + w - 28, 137, 15)
    g.oval(262, 238, 141, 29, dark)
    g.oval(262, 234, 140, 30, mix(cloth, wood, 0.56))
    g.oval(262, 232, 135, 26, edge)
    g.oval(262, 232, 129, 23, cloth)
    g.flecks(r, 172, 217, 173, 28, 283, paper, 0.32, 4)
    if (student) {
        for (let j = 0; j < 2; j++) bed(a, g, 19, 211 - j * 87, 146, false, true)
        for (const x of [24, 147]) timber(a, g, x, 38, 7, 179, wood)
        timber(a, g, 144, 63, 6, 142, wood)
        for (let j = 0; j < 11; j++) timber(a, g, 124, 77 + j * 12, 20, 4, wood)
        timber(a, g, 120, 64, 5, 143, wood)
        bookshelf(a, g, 363, 189, 78, 132)
        table(a, g, 251, 227, 130, 41)
        monitor(a, g, 269, 180, 56, 37)
        chair(a, g, 309, 239, 43, cloth)
        papers(a, g, 344, 182, 26)
    } else {
        const x = hotel ? 74 : tiny ? 105 : 32
        framed(a, g, hotel ? 138 : 96, 49, hotel ? 72 : 55, 39)
        if (!hotel) framed(a, g, 156, 55, 30, 43, 2)
        const width = hotel ? 195 : tiny ? 139 : 174
        bed(a, g, x, student || tiny ? 221 : 231, width, false, tiny)
        if (!tiny) {
            table(a, g, x + width + 13, 193, 48, 37, 8)
            const lamp = x + width + 35
            g.rect(lamp, 129, 3, 24, dark)
            g.oval(lamp, 152, 9, 3, wood)
            light(a, g, lamp, 132, 15, p.gold, false)
            if (p.night) g.glow(lamp, 144, 86, p.gold, 0.32)
            papers(a, g, lamp + 11, 157, 13, 2)
        }
        if (!hotel) {
            if (tiny) bookshelf(a, g, 14, 204, 65, 159)
            else bookshelf(a, g, 426, 186, 71, 143, 5)
            table(a, g, 302, 218, 144, 48)
            monitor(a, g, 338, 164, 68, 41)
            papers(a, g, 409, 164, 28, 4)
            cup(a, g, 321, 166, paper)
            chair(a, g, 371, 233, 49, cloth)
            greenery(a, g, hotel ? 374 : 461, 209, 27)
        } else {
            table(a, g, 348, 218, 121, 44)
            chair(a, g, 399, 229, 43, wood)
            greenery(a, g, 434, 166, 18, true)
            cup(a, g, 382, 171, paper)
            greenery(a, g, 34, 222, 37)
            light(a, g, 287, 74, 19, p.gold)
        }
    }
    if (!hotel) {
        light(a, g, 187, 44, 17, p.gold)
    }
    if (!student && !hotel && !tiny) greenery(a, g, 28, 240, 36)
    if (!p.night && !student && !tiny) {
        const s = a.view
        for (let v = 158; v < 188; v++) {
            const f = (v - s.y) / (188 - s.y)
            const left = hotel ? 74 : 32,
                right = hotel ? 269 : 206
            for (let x = round(s.u(left, f)); x < s.u(right, f); x++) {
                const projection = (x - s.x) / f + s.x + s.depth(f) * -0.93
                if (projection > u - 87 && projection < u + w - 90 && (projection - u + 87) % (w / 3) > 6)
                    g.shade(x, v, p.sun, (0.34 + 0.09 * sin(x * 0.14)) * p.light)
            }
        }
        g.glow(u + 14, 155, 97, p.sun, 0.16)
    }
    g.glow(u + w / 2, 141, 166, p.lit, 0.13)
    if (p.night && !student && !hotel) g.glow(u + 58, 205, 103, p.lit, 0.2, 0.5)
    g.glow(422, 242, 96, p.ink, 0.29)
    g.glow(17, 213, 112, p.ink, 0.27)
}

export function indoor(a: Artwork) {
    if (a.is('room', 'hotel', 'studio-flat', 'dorm')) bedroom(a)
    else if (a.is('living-room', 'balcony')) living(a)
    else if (a.is('recording')) recording(a)
    else if (a.is('attic', 'comfy-desk', 'studio')) desk(a)
    else if (a.is('school-hallway', 'corridor')) hallway(a)
    else if (a.is('office', 'cafeteria', 'clubroom', 'science-lab', 'classroom')) campusRoom(a)
    else if (a.is('library')) collection(a)
    else if (a.is('kitchen')) kitchen(a)
    else if (a.is('clinic', 'infirmary', 'hospital')) healthcare(a)
    else if (a.is('pool', 'onsen', 'bathroom')) bathing(a)
    else if (a.is('art-room', 'music-room', 'conservatory')) creative(a)
    else if (a.is('teahouse', 'dojo', 'inn-east')) teaRoom(a)
    else utility(a)
}

function couch(a: Artwork, g: Layer, x: number, y: number, w: number) {
    const { p } = a,
        { dark, wood, cloth, edge } = interior(a)
    const c = mix(cloth, 0x2f8471, 0.53)
    g.oval(x + w * 0.5, y - 2, w * 0.58, 9, p.ink)
    for (const u of [x + 12, x + w - 19]) timber(a, g, u, y - 20, 7, 20, wood)
    g.rect(x + 7, y - 58, w - 14, 45, dark)
    for (let i = 0; i < 3; i++) {
        const u = x + 8 + ((w - 16) * i) / 3,
            c1 = mix(c, p.ink, i * 0.1)
        g.fade(u + 2, y - 62, (w - 16) / 3 - 3, 45, mix(c1, p.sun, 0.31), c1, 9)
        g.span(u + 4, y - 62, (w - 16) / 3 - 7, edge)
        g.rect(u + 2, y - 36, (w - 16) / 3 - 1, 18, mix(c1, p.ink, 0.38))
        g.fade(u + 1, y - 34, (w - 16) / 3 - 2, 10, c1, mix(c1, p.sun, 0.21), 5)
    }
    for (const u of [x, x + w - 19]) {
        g.rect(u, y - 39, 19, 29, mix(c, dark, 0.31))
        g.rect(u + 1, y - 38, 16, 4, mix(c, p.sun, 0.37))
    }
    g.rect(x + 2, y - 18, w - 4, 9, mix(c, dark, 0.42))
    g.span(x + 6, y - 18, w - 12, mix(c, p.sun, 0.19))
    pillow(a, g, x + 29, y - 59, 34, 27, 0xb97251)
    pillow(a, g, x + w - 61, y - 56, 36, 24, mix(0xe7bc7d, p.lit, 0.36))
}
function living(a: Artwork) {
    const { p, front: g } = a
    const m = interior(a),
        balcony = a.is('balcony')
    roomShell(a, { height: 178, side: balcony ? 22 : 48, wall: balcony ? m.wood : m.wall })
    if (balcony) {
        windowBay(a, 24, 16, 465, 164, 3, false)
        g.rect(24, 18, 464, 159, 0)
        rail(a, g, 146, 22, 491, p.glass)
        for (const u of [33, 117, 423, 479]) greenery(a, g, u, 207, 31, true)
        table(a, g, 299, 211, 91, 41)
        chair(a, g, 374, 224, 34, m.cloth)
        cup(a, g, 328, 167)
        papers(a, g, 349, 164, 20, 2)
        for (const u of [42, 455]) light(a, g, u, 57, 13)
        for (let i = 0; i < 28; i++) {
            const x = i * 19,
                y = 10 + 28 * sin((i / 27) * PI)
            g.line(x, y, x + 19, 10 + 28 * sin(((i + 1) / 27) * PI), p.ink)
            g.oval(x, y + 2, 2, 3, p.gold)
            g.glow(x, y + 2, 11, p.hot, 0.38)
        }
        return
    }
    windowBay(a, 65, 42, 168, 111, 3, true)
    lightPatch(a, 72, 176, 167, 73)
    framed(a, g, 274, 42, 77, 57, 1)
    framed(a, g, 362, 48, 37, 41, 0)
    bookshelf(a, g, 427, 194, 76, 151)
    light(a, g, 216, 40, 24)
    g.oval(273, 233, 161, 31, m.dark)
    g.oval(273, 232, 156, 28, m.cloth)
    g.oval(273, 232, 147, 24, m.paper)
    g.oval(273, 232, 143, 21, m.cloth)
    couch(a, g, 223, 185, 182)
    table(a, g, 144, 231, 157, 32, 13)
    cup(a, g, 179, 195, m.paper)
    papers(a, g, 235, 195, 39, 2)
    greenery(a, g, 124, 192, 33)
    greenery(a, g, 429, 206, 26)
    g.rect(182, 109, 4, 74, m.wood)
    g.oval(184, 184, 13, 3, m.dark)
    light(a, g, 184, 111, 21, p.gold, false)
    chair(a, g, 51, 231, 63, m.wood)
}

function desk(a: Artwork) {
    const { p, front: g, rng: r } = a
    const m = interior(a)
    const att = a.is('attic'),
        pc = a.is('comfy-desk')
    roomShell(a, { height: 189, side: att ? 110 : 47, outside: att ? 'woods' : 'city', brick: a.is('studio') })
    windowBay(a, pc ? 106 : 147, pc ? 22 : 47, pc ? 320 : 201, pc ? 128 : 93, pc ? 5 : 3, att, !att && !pc)
    if (att) {
        for (const d of [-1, 1]) {
            const edge = d < 0 ? 0 : W
            g.poly(
                [
                    [edge, 0],
                    [edge, 207],
                    [256 + 45 * d, 0]
                ],
                m.dark
            )
            for (let j = 0; j < 7; j++) {
                g.line(edge, 145 - j * 21, 256 + d * 66, 0, m.wood, 3)
            }
            g.line(edge, 201, 256 + d * 45, 0, m.edge, 6)
        }
    }
    if (pc) {
        bookshelf(a, g, 8, 186, 91, 166)
        bookshelf(a, g, 434, 190, 85, 191)
        greenery(a, g, 383, 148, 21, true)
        for (let i = 0; i < 3; i++) {
            const u = 163 + i * 62
            g.rect(u, 26, 1, 37, m.dark)
            g.rect(u - 13, 41 + i * 6, 28, 26, m.paper)
            g.fade(u - 11, 43 + i * 6, 24, 18, p.air, p.hot)
            g.rect(u - 2, 38 + i * 6, 4, 7, m.wood)
        }
    } else {
        bookshelf(a, g, 36, 175, 81, 118)
        framed(a, g, 385, 62, 62, 79, 1)
    }
    const y = pc ? 192 : 179
    const width = pc ? 469 : 304,
        x = pc ? 17 : 103
    table(a, g, x, y + 55, width, 55, 22)
    if (!a.is('studio')) monitor(a, g, pc ? 233 : 197, y - 14, pc ? 118 : 82, pc ? 62 : 51)
    for (let i = 0; i < 2; i++) {
        const u = x + i * (width - 68)
        for (let k = 0; k < 2; k++) {
            const v = y + 8 + k * 17
            timber(a, g, u, v, 64, 17, m.wood)
            g.span(u + 23, v + 8, 16, p.dark)
            g.span(u + 23, v + 7, 16, p.glass)
        }
    }
    cup(a, g, pc ? 386 : 325, y - 5, m.paper)
    papers(a, g, pc ? 59 : 117, y - 6, 51, 5)
    {
        const u = pc ? 129 : 177
        g.oval(u, y - 6, 21, 4, m.dark)
        g.path(
            [
                [u, y - 8],
                [u - 8, y - 57],
                [u + 19, y - 89]
            ],
            m.dark,
            4
        )
        light(a, g, u + 20, y - 85, 13, p.gold, false)
        g.glow(u + 25, y - 2, 63, p.gold, 0.35, 0.24)
        greenery(a, g, x + width - 34, y - 11, 22)
        g.poly(
            [
                [u + 10, y - 21],
                [u + 60, y - 21],
                [u + 66, y - 8],
                [u + 4, y - 8]
            ],
            m.paper
        )
        for (let i = 0; i < 5; i++) g.span(u + 13, y - 19 + i * 2, r.int(14, 41), p.stone)
        g.line(u + 51, y - 6, u + 63, y - 28, p.dark, 3)
    }
    if (a.is('studio')) artworkDesk(a)
    if (!pc) chair(a, g, 244, 244, 54, m.cloth)
    if (att)
        for (let i = 0; i < 4; i++) {
            const u = i % 2 ? 470 : 40,
                v = 212 - 28 * round(i / 2)
            timber(a, g, u - 30, v - 38, 57, 37, m.wood)
            g.line(u - 28, v - 32, u + 25, v - 3, m.dark, 3)
        }
}

export function hallway(a: Artwork) {
    const { p, front: g, rng: r } = a
    const school = a.is('school-hallway'),
        rust = a.is('abandoned')
    const m = interior(a)
    const eye = school ? 303 : rust ? 221 : 256
    const view = new View(eye, 108, 137, 332)
    const l = eye - 49,
        right = eye + 46,
        t = 73
    const wall = rust ? 0x333442 : school ? m.wall : mix(m.wall, p.glass, 0.37)
    roomShell(a, { left: l, right, view, roof: t, floor: school ? 'wood' : 'tile', wall })
    if (rust) {
        g.rect(l, t, right - l, 65, m.dark)
        g.fade(eye - 14, 91, 28, 46, p.shade, p.ink)
        g.rect(eye - 8, 99, 17, 8, 0x753841)
    } else windowBay(a, eye - 35, t + 7, 68, 46, 3, false, false, false)
    // Project a row of equal-width bays, rather than spacing uprights by
    // eye. This also works when the corridor is cropped asymmetrically.
    for (const d of [-1, 1]) {
        const end = d < 0 ? l : right
        for (let x = end; x >= 0 && x < W; x += d) {
            const s = (x - eye) / (end - eye),
                z = view.depth(s)
            const v = (y: number) => view.v(y, s)
            const darkest = mix(wall, p.ink, 0.21 + s * 0.09 + (d > 0 ? 0.057 : 0))
            const wood = mix(m.wood, p.ink, 0.18 + s * 0.037)
            const high = v(t),
                low = v(view.base)
            const bay = z % 36
            const strip = (y: number, h: number, c: number) => g.rect(x, v(y), 1, max(1, h * s), c)
            g.rect(x, high, 1, low - high, darkest)
            strip(t, 1, m.dark)
            strip(120, 17, wood)
            strip(121, 14, mix(wood, p.ink, (z % 5) * 0.046))
            strip(119, 2, m.dark)
            strip(119, 0.5, m.edge)
            strip(135, 2, p.ink)
            strip(135, 0.5, m.wood)
            if (d < 0 && !rust) {
                strip(81, 35, 0)
                strip(80, 2, m.dark)
                strip(96, 1, m.wood)
                strip(97, 0.42, m.paper)
                strip(115, 3, m.dark)
                strip(115, 0.8, m.paper)
                strip(118, 1, m.wood)
                if (bay < 2.5 || abs(bay - 18) < 0.52) {
                    strip(80, 36, bay < 0.71 ? m.paper : m.dark)
                    if (bay > 1.4 && bay < 2.5) strip(81, 34, m.wood)
                }
                if (bay > 16 && bay < 18) strip(107, 4, m.dark)
                if (bay > 20 && bay < 22) strip(107, 4, m.edge)
            } else {
                if (bay < 20) {
                    strip(91, 46, m.dark)
                    if (bay > 1 && bay < 18.5) {
                        strip(92.5, 44.5, mix(wood, m.edge, 0.18))
                        const door = bay - 1
                        if (door > 1 && door < 16.6) {
                            strip(94, 14, p.ink)
                            if (door > 2.1 && door < 15.5) {
                                strip(95, 11, rust ? p.dark : mix(p.glass, p.air, 0.35))
                                strip(95, 2, mix(p.glass, p.shade, 0.43))
                                if (bay > 11 && bay < 13 && !rust) strip(95, 11, p.glass)
                            }
                            strip(111, 21, m.dark)
                            if (door > 1.9 && door < 15.8) strip(111.7, 19.5, wood)
                        }
                        if (bay > 14 && bay < 16) strip(113, 5, p.ink)
                        if (bay > 11.5 && bay < 16) strip(114, 1, p.gold)
                    }
                    if (bay > 18.5 && bay < 19.4) strip(91, 0.6, m.edge)
                }
                if (bay > 23 && bay < 29) {
                    strip(98, 6, m.dark)
                    if (bay > 24 && bay < 28) strip(99, 4, m.paper)
                }
                if (!school && bay > 21) {
                    strip(116, 2, p.ink)
                    strip(116, 0.7, p.stone)
                }
                if (rust && r.unit() < 0.29) g.rect(x, high + 2, 1, r.int(3, 18) * s, m.dark)
            }
        }
    }
    // The back wall masks the far end of the vault. Reproject the ceiling
    // tile grid with the same lens as the wall and floor.
    for (let y = 0; y < t; y++) {
        const s = (view.y - y) / (view.y - t),
            z = view.depth(s)
        const c = mix(wall, p.ink, 0.23 + 0.124 * s)
        g.span(view.u(l, s), y, (right - l) * s, z % 21 < 1.85 ? m.dark : c)
    }
    for (let x = l; x <= right + 1; x += 19) g.line(x, t, view.u(x, view.y / (view.y - t)), 0, m.dark)
    for (let z = 11; z < 245; z += 40) {
        const s = view.scale(z),
            v = view.v(74, s)
        const w = 23 * s,
            u = view.u(eye - 1, s)
        g.poly(view.plane(eye - 13, eye + 11, 74, s, view.scale(z + 6)), p.ink)
        g.rect(u - w / 2 - 2, v - 1, w + 4, 2.8 * s, m.dark)
        if (!rust || z === 91) {
            g.rect(u - w / 2, v, w, 1.4 * s, p.sun)
            g.glow(u, v, w * 0.81, p.sun, 0.32, 0.38)
        }
    }
    for (let y = view.base; y < H; y++) {
        const s = view.ground(y),
            z = view.depth(s)
        for (let x = max(0, round(view.u(l, s))); x < min(W, view.u(right, s)); x++) {
            const delta = (x - eye) / s + eye - l
            const sourceZ = z - 0.74 * delta
            const side = min(delta, right - l - delta)
            if (side < 2.3) g.shade(x, y, m.dark, 0.39)
            if (side > 4 && side < 4.45) g.shade(x, y, m.edge, 0.81)
            if (sourceZ < 0 || rust || delta < 6 || delta > 78 || sourceZ % 36 < 2.5 || abs((sourceZ % 36) - 18) < 0.61)
                continue
            g.shade(x, y, p.sun, (0.14 + 0.35 * p.light) * (1 - (0.49 * delta) / 78))
        }
    }
    // Break the smooth plaster with tiny highlights on the material.
    for (let i = 0; i < 4900; i++) {
        const u = r.int(0, W),
            v = r.int(0, H),
            s = (u - eye) / (u < eye ? l - eye : right - eye)
        if (s > 1 && v < view.v(137, s) && v > view.v(t, s)) g.shade(u, v, i % 3 ? m.paper : p.ink, r.unit() * 0.09)
    }
    if (!rust) {
        corridorProps(a, eye, school)
        greenery(a, g, eye - (school ? 28 : 37), 143, 17)
        g.glow(eye, 104, 132, p.sun, p.night ? 0.09 : 0.34)
        g.glow(66, 75, 155, p.sun, p.night ? 0.04 : 0.26)
    } else {
        for (let i = 0; i < 94; i++) {
            const y = r.int(150, 255),
                s = view.ground(y),
                x = view.u(r.int(l, right), s)
            g.rect(x, y, r.int(1, 6) * s, r.int(1, 2) * s, mix(p.ink, m.dark, r.unit()))
            if (i % 5 === 0) g.span(x, y, 4 * s, p.stone)
        }
        g.glow(eye, 98, 87, 0xdc153b, 0.21)
        g.animate('light', eye, 101, 16, 0xe21c31)
    }
}
export { couch, creative }

function labStand(a: Artwork, g: Layer, x: number, y: number) {
    const { p, rng: r } = a
    g.rect(x, y - 38, 3, 39, p.stone)
    g.rect(x - 4, y - 1, 32, 2, p.ink)
    g.rect(x, y - 31, 32, 3, p.dark)
    for (let k = 0; k < 4; k++) {
        const u = x + 5 + k * 7
        const h = r.int(7, 17)
        g.rect(u, y - 32, 5, 29, p.glass)
        g.rect(u + 1, y - 28, 3, 22, p.stone)
        g.rect(u + 1, y - 6 - h, 3, h, k % 2 ? p.mint : p.hot)
        g.dot(u + 2, y - 8 - h, p.sun)
    }
}
function campusRoom(a: Artwork) {
    const { p, front: g, back: b, rng: r } = a
    const m = interior(a)
    const office = a.is('office'),
        meal = a.is('cafeteria'),
        lab = a.is('science-lab'),
        club = a.is('clubroom')
    const left = office ? 74 : meal ? 121 : 149
    const right = office ? 438 : meal ? 447 : 470
    const y = 160
    const view = new View(office ? 249 : meal ? 283 : 296, 91, y, 323)
    roomShell(a, {
        left,
        right,
        view,
        roof: 20,
        floor: office || lab || meal ? 'tile' : 'wood',
        wall: mix(m.wall, p.glass, 0.22)
    })
    if (!office) {
        const maxScale = view.x / (view.x - left)
        for (let x = 0; x < left; x++) {
            const s = (x - view.x) / (left - view.x)
            const top = view.v(36, s),
                sill = view.v(116, s),
                bottom = view.v(y, s)
            const cross = view.v(64, s)
            g.rect(x, top, 1, sill - top, 0)
            g.rect(x, top - 5 * s, 1, 6 * s, m.dark)
            g.dot(x, top, m.edge)
            g.rect(x, sill, 1, 2 * s, m.paper)
            g.rect(x, sill + 2 * s, 1, 5 * s, m.wood)
            g.rect(x, sill + 7 * s, 1, 2 * s, m.dark)
            g.rect(x, cross, 1, 3 * s, m.wood)
            g.rect(x, cross + 1, 1, s, m.paper)
            g.rect(x, bottom - 8 * s, 1, 8 * s, m.dark)
            g.dot(x, bottom - 8 * s, m.edge)
            if ((view.depth(s) + 16) % 44 < 5) for (let j = top; j < sill; j++) b.shade(x, j, p.sun, 0.22)
        }
        for (let z = 0; z < view.depth(maxScale) + 2; z += 42) {
            const s = view.scale(z),
                u = view.u(left, s)
            const top = view.v(35, s),
                sill = view.v(116, s)
            timber(a, g, u - 4 * s, top, 4 * s + 1, sill - top, m.wood)
            g.rect(u - s, top, s, sill - top, p.glass)
            g.rect(u - 2 * s, view.v(87, s), 3 * s, 6 * s, m.dark)
            g.rect(u - 2 * s, view.v(87, s), s, 4 * s, m.paper)
        }
    }
    const panelX = left + 37,
        panelW = right - left - 73
    if (office || meal) {
        windowBay(a, left + 6, 39, right - left - 22, 91, office ? 6 : 4, false, office, false)
    } else {
        timber(a, g, panelX - 7, 46, panelW + 14, 83, m.wood)
        const chalk = mix(p.ink, 0x267568, p.night ? 0.46 : 0.73)
        g.fade(panelX, 51, panelW, 69, mix(chalk, p.ink, 0.33), chalk, 9)
        for (let i = 0; i < 43; i++) {
            const u = r.int(panelX + 8, panelX + panelW - 17),
                v = r.int(60, 109)
            g.glow(u, v, 11, m.paper, 0.064, 0.32)
        }
        const c = mix(chalk, m.paper, 0.68)
        if (club) {
            type(g, 'MEETING', panelX + 14, 62, c, 2)
            for (let i = 0; i < 4; i++) {
                const x = panelX + 13 + 39 * i,
                    v = 84 + r.int(-4, 4)
                g.rect(x, v, 28, 25, m.paper)
                g.fade(x + 2, v + 2, 24, 17, p.air, p.hot)
                g.dot(x + 15, v, 0xde5b4c)
            }
        } else {
            const board = g.fine
            if (board) g.fine = undefined
            for (let i = 0; i < 8; i++) {
                let u = panelX + 14
                const v = 64 + 6 * i
                while (u < panelX + 76 - r.int(0, 19)) {
                    const n = r.int(3, 13)
                    g.span(u, v, n, c)
                    g.span(u + 3, v - 1, n * 0.42, c)
                    u += n + r.int(3, 7)
                }
            }
            if (board) {
                g.fine = board
                const high = mix(m.paper, p.gold, 0.58)
                const start = panelX + 73
                const margin = panelX + 11
                board.line(start - 10, 60, start - 10, 109, mix(c, chalk, 0.43), 0.54)
                type(g, lab ? 'LAB 02' : 'UNIT 03', margin, 63, high, 0.64)
                if (lab) {
                    for (let i = 0; i < 3; i++) {
                        const u = margin + 6 + i * 11
                        board.rect(u, 78, 6, 21, mix(c, chalk, 0.73))
                        board.rect(u, 84 + i * 3, 6, 15 - i * 3, mix(chalk, high, 0.58))
                        board.rect(u - 1, 78, 8, 0.67, c)
                    }
                } else {
                    board.line(margin, 100, margin + 18, 77, c, 0.62)
                    board.line(margin + 18, 77, margin + 37, 100, c, 0.62)
                    board.line(margin, 100, margin + 37, 100, c, 0.57)
                    for (let j = 0; j < 6; j++) board.rect(margin + 18, 78 + j * 3.8, 0.52, 2.35, high)
                    type(g, 'H', margin + 13, 88, high, 0.48)
                }
                const notes = lab
                    ? ['PH = 7', 'H2O + CO2', 'TEMP.  25', '0.10 MOL / L']
                    : ['X   + Y   = R', 'R = 21', '2  Y = X', 'A = PI R']
                for (let row = 0; row < 4; row++) {
                    const x = start,
                        y = 63 + row * 11
                    const ch = notes[row]
                    type(g, ch, x, y, row === 1 ? high : c, 0.73)
                    if (!lab && (row === 0 || row === 3)) {
                        for (const i of row === 0 ? [1, 7, 13] : [8]) type(g, '2', x + i * 4.38, y - 2, high, 0.43)
                    }
                    if (row === 0) board.line(x - 0.7, y + 7.12, x + 62, y + 6.52, mix(c, chalk, 0.36), 0.44)
                }
                for (let k = 0; k < 48; k++) {
                    const u = start + abs(sin(k * 3.71)) * 58,
                        v = 63 + abs(cos(k * 1.57)) * (35 + k * 0.13)
                    board.shade(u, v, chalk, 0.54, 0.63, 0.38)
                }
            }
            const x = panelX + panelW * 0.646
            const axis = board ? 84 : 88
            g.line(x - 28, axis, x + 41, axis, c, board ? 0.47 : 1)
            g.line(x, 59, x, 111, c, board ? 0.47 : 1)
            g.ring(x, 84, 21, c, board ? 0.58 : 1)
            g.line(x - 29, 98.5, x + 32, 68, c, board ? 0.83 : 1)
            if (board) {
                const sun = mix(m.paper, p.gold, 0.57)
                for (let j = -4; j <= 4; j++) {
                    board.rect(x + j * 5, 83.35, 0.35, 1.72, c)
                    board.rect(x - 0.55, 84 + j * 5, 1.64, 0.35, c)
                }
                board.line(x + 18.8, 75.28, x + 18.8, 84, sun, 0.42)
                board.oval(x + 18.6, 74.45, 0.65, 0.65, sun)
                board.oval(x - 0.34, 83.69, 0.73, 0.73, sun)
                type(g, 'Y', x + 1.86, 58, c, 0.51)
                type(g, 'X', x + 39, 85.32, c, 0.51)
                type(g, 'R', x + 9.34, 74.27, sun, 0.57)
                type(g, 'A', x + 22.28, 73.38, sun, 0.57)
            }
            if (lab) for (let j = 0; j < 3; j++) g.ring(x + 28 + 10 * j, 99 - j * 5, 5, c)
        }
        timber(a, g, panelX - 7, 122, panelW + 14, 4, m.wood)
        g.rect(panelX + 15, 117, 13, 5, p.lit)
        g.span(panelX + 37, 120, 5, m.paper)
        lip(a, g, panelX, 126, panelW, 11)
        cast(a, g, panelX, 51, panelW, 68, 0.18)
        const u = panelX + panelW * 0.5
        g.oval(u, 35, 13, 13, m.dark)
        g.oval(u, 35, 10, 10, m.paper)
        if (g.fine) {
            const f = g.fine
            f.oval(u, 35, 12.37, 12.37, m.edge, 0.42)
            f.oval(u, 35, 10.64, 10.64, m.wood, 0.69)
            for (let i = 0; i < 60; i++) {
                const q = (i * PI) / 30,
                    major = i % 5 === 0
                const len = major ? 7.46 : 8.73
                f.line(
                    u + 0.33 + sin(q) * len,
                    35.34 + cos(q) * len,
                    u + 0.33 + sin(q) * 9.38,
                    35.34 + cos(q) * 9.38,
                    p.dark,
                    major ? 0.52 : 0.21
                )
            }
            f.line(u - 5.15, 32.45, u + 0.11, 35.05, p.dark, 0.94)
            f.line(u + 0.12, 35.19, u + 3.23, 28.58, p.dark, 0.69)
            f.oval(u, 35, 0.76, 0.76, p.dark)
        } else
            g.path(
                [
                    [u - 6, 31],
                    [u, 35],
                    [u + 3, 28]
                ],
                p.dark,
                2
            )
        g.animate('second', u, 35, 8, 0x99362d)
    }
    for (let j = 0; j < 3; j++) {
        const u = left + 31 + (right - left - 65) * j * 0.5
        metal(a, g, u - 28, 9, 56, 5, p.stone)
        g.rect(u - 25, 14, 49, 3, m.paper)
        g.glow(u, 19, 53, p.sun, 0.19, 0.31)
    }
    if (!office && !p.night) {
        // Sunlight entering the windows falls on the same world-space grid.
        for (let v = y; v < H; v++) {
            const s = view.ground(v),
                z = view.depth(s)
            for (let x = max(0, round(view.u(left, s))); x < W; x++) {
                const dist = (x - view.x) / s + view.x - left
                const z0 = z - dist * 0.28
                if (z0 < 0 || z0 % 42 < 4 || dist < 39 || dist > 224 || abs(dist - 149) < 7) continue
                g.shade(x, v, p.sun, (0.15 + 0.19 * p.light) * (1 - dist / 515))
            }
        }
    }
    if (club) {
        bookshelf(a, g, 383, 174, 82, 131)
        couch(a, g, 112, 184, 157)
        table(a, g, 192, 231, 171, 46, 21)
        papers(a, g, 211, 180, 25, 4)
        cup(a, g, 252, 179)
        chair(a, g, 343, 232, 42, m.cloth)
        greenery(a, g, 65, 192, 29)
    } else {
        if (!office && !meal) {
            table(a, g, 283, 167, 81, 35)
            papers(a, g, 309, 129, 26, 3)
            greenery(a, g, 433, 168, 21)
        }
        if (office) greenery(a, g, 406, 188, 33)
        if (meal) {
            metal(a, g, 449, 72, 52, 116, m.wood)
            g.rect(453, 79, 44, 70, p.ink)
            g.fade(456, 85, 38, 58, p.mint, p.stone)
            g.rect(457, 151, 33, 10, p.ink)
            g.oval(481, 155, 3, 3, p.gold)
        }
        if (!office && !meal) {
            for (let j = 0; j < 5; j++) {
                const u = left + 9 + (j % 2) * 6,
                    v = 53 + j * 11
                g.rect(u, v, 18, 21, p.ink)
                g.rect(u + 1, v + 1, 16, 19, j % 2 ? p.lit : m.paper)
                g.rect(u + 3, v + 4, 11, 3, p.stone)
                for (let k = 0; k < 3; k++) g.span(u + 4, v + 10 + k * 2, 9 - k, m.dark)
            }
            for (let j = 0; j < 3; j++) {
                const u = 409 + j * 16
                timber(a, g, u, 132, 16, 28, m.wood)
                g.rect(u + 2, 134, 12, 21, m.edge)
                g.span(u + 4, 138, 8, m.dark)
                g.rect(u + 4, 146, 3, 2, p.ink)
            }
        }
        const rows = office || meal ? 3 : 4
        for (let row = 0; row < rows; row++) {
            const z = office || meal ? 59 + 62 * row : 46 + 48 * row
            const scale = view.scale(z)
            const count = office || meal || lab ? 3 : 5
            const step = office ? 109 : meal ? 102 : lab ? 94 : 58
            const center = office ? 255 : meal ? 283 : 302
            for (let k = 0; k < count; k++) {
                const x = round(view.u(center + (k - (count - 1) * 0.5) * step - step * 0.3, scale))
                const v = round(view.v(y, scale))
                const width = round(step * scale * 0.6),
                    height = round((office ? 32 : 30) * scale)
                const y0 = v - height
                if (x + width < -24 || x > W + 24) continue
                table(a, g, x, v, width, height, scale * (lab ? 11 : 8), office || lab)
                if (!office && !lab && !p.night && k < 3)
                    g.glow(x + width * 0.52, y0 - 5, width * 0.71, p.sun, (0.36 - 0.088 * k) * p.light, 0.29)
                if (office) station(a, x, y0, width, scale, k + row * count)
                if (lab && (k + row) % 3 !== 1) labStand(a, g, x + 15, y0 - 6)
                if (lab && (k + row) % 3 === 1) papers(a, g, x + 14, y0 - 6, 31, 2)
                if (meal && (k + row) % 2) cup(a, g, x + width - 13, y0 - 1, p.glass, meal)
                if (!office && !meal && !lab) deskKit(a, g, x, v, width, scale, k + row * count)
                const chairX = view.u(x + width * 0.51, view.scale(12 * scale)),
                    seatV = view.v(y, view.scale(z + 12))
                chair(a, g, chairX, seatV, round(24 * scale), office ? p.dark : meal ? 0x85484b : m.wood)
                if (!office && !meal && ((k + row * 2) % 4 === 2 || (k === 1 && row === 3))) {
                    satchel(a, g, chairX + scale * (k % 2 ? -15 : 15), v - 2 * scale, scale * 0.9, k === 1)
                }
                if (meal && (k + row) % 2 === 0) {
                    g.oval(x + 26, y0 - 4, 17, 4, m.paper)
                    g.oval(x + 26, y0 - 7, 9, 4, p.lit)
                }
            }
        }
    }
    if (!office) {
        g.glow(73, 93, 178, p.sun, p.night ? 0.057 : 0.33)
        if (!p.night) {
            // Dust catches the shafts from the left. Keep a soft boundary
            // where the beams fade into the viewer's side of the classroom.
            for (let v = 0; v < H; v++) {
                const off = v * 0.64
                for (let u = 0; u < 322; u++) {
                    const q = (u - off + 240) % 81
                    const strength = max(0, 1 - abs(36 - q) / 27)
                    g.shade(u, v, p.sun, strength * max(0, 1 - u / 322) * p.light * 0.31)
                }
            }
            for (let j = 0; j < 75; j++) g.shade(r.int(15, 233), r.int(5, 225), m.paper, r.unit() * 0.63)
        }
    }
}

function collection(a: Artwork) {
    const { p, front: g } = a,
        m = interior(a)
    const large = a.is('library', 'archive'),
        shop = a.is('bookstore')
    roomShell(a, { side: 35, brick: !shop, height: 186, outside: large ? 'woods' : 'city' })
    const x = large ? 211 : shop ? 312 : 99
    windowBay(a, x, 36, 112, 114, 2, !shop)
    lightPatch(a, x, 185, 106, 76)
    for (let j = 0; j < 5; j++) {
        const u = 37 + j * 93
        if (u + 81 > x - 10 && u < x + 125) continue
        bookshelf(a, g, u, 184, 87, 147, 6)
    }
    if (large) {
        for (const d of [-1, 1]) {
            const u = d < 0 ? 24 : 412
            bookshelf(a, g, u - 23, 222, 115, 216, 7)
            timber(a, g, u - 27, 179, 125, 9, m.wood)
            light(a, g, u + 24, 55, 17)
        }
        timber(a, g, 61, 11, 390, 11, m.wood)
        for (const u of [131, 169]) {
            g.line(u, 210, u + 26, 28, m.dark, 6)
            g.line(u, 210, u + 26, 28, m.edge, 2)
        }
        for (let j = 0; j < 12; j++) timber(a, g, 133 + 2 * j, 204 - 15 * j, 38, 5, m.wood)
    }
    table(a, g, large ? 174 : 104, 234, large ? 198 : 276, 46, 16)
    const u = large ? 198 : 132
    papers(a, g, u, 182, 39, 6)
    papers(a, g, u + 41, 181, 27, 3)
    const paper = m.paper
    g.poly(
        [
            [u + 92, 179],
            [u + 112, 175],
            [u + 125, 178],
            [u + 131, 190],
            [u + 112, 187],
            [u + 92, 191]
        ],
        paper
    )
    g.line(u + 112, 175, u + 112, 187, m.edge)
    for (let j = 0; j < 4; j++) g.span(u + 96, 180 + 2 * j, 11, m.wood)
    g.rect(u + 135, 148, 3, 32, m.wood)
    light(a, g, u + 136, 145, 13, shop ? 0x80bd93 : p.gold, false)
    g.glow(u + 125, 185, 49, p.gold, 0.47, 0.37)
    chair(a, g, u + 93, 249, 36, m.wood)
    if (shop) {
        for (let j = 0; j < 5; j++) {
            const u = 315 + j * 30
            papers(a, g, u, 208, 23, 5 + (j % 3))
            g.rect(u + 4, 163, 21, 29, [0xaf643f, 0x5f587c, 0x3e7565][j % 3])
            g.rect(u + 5, 165, 19, 11, p.glass)
            g.span(u + 7, 179, 14, p.gold)
            g.span(u + 7, 181, 11, p.gold)
        }
        light(a, g, 293, 39, 22)
    }
    greenery(a, g, large ? 491 : 400, 229, 35)
    g.glow(264, 89, 188, p.gold, 0.13)
}
export { collection, labStand }

export function bottles(a: Artwork, g: Layer, x: number, y: number, width: number, height: number, magic = false) {
    const { rng: r, p } = a
    for (let i = 0; i < width - 7;) {
        const u = x + i,
            h = r.int(round(height * 0.51), height),
            w = r.int(4, 9)
        const tint = r.one([0x399b85, 0x9d434c, 0xc87c3c, 0x75528e, 0x668958])
        const body = mix(p.ink, tint, magic ? 0.94 : 0.73)
        const mid = u + w * 0.5,
            lip = y - h
        const hue = mix(body, p.glass, 0.46)
        const label = mix(h % 2 ? p.glass : p.lit, tint, 0.19)
        g.oval(mid, y - 1, w * 0.51, 1, p.ink)
        g.rect(u, lip + h * 0.36, w, h * 0.56, body)
        g.oval(mid, lip + h * 0.37, w * 0.45, max(2, h * 0.12), body)
        g.rect(u + w * 0.31, lip, w * 0.38, h * 0.34, body)
        if (magic && w > 6) g.oval(mid, y - h * 0.33, w * 0.52, h * 0.29, body)
        g.rect(u + 1, lip + h * 0.39, 1, max(1, h * 0.43), hue)
        g.rect(u + w - 2, y - h * 0.33, 1, h * 0.24, mix(body, p.ink, 0.52))
        g.span(u + w * 0.3, lip, w * 0.43, p.gold)
        g.span(u + 1, lip + h * 0.31, 2, p.glass)
        g.rect(u + 1, y - h * 0.48, w - 2, h * 0.23, magic ? mix(tint, p.sun, 0.47) : label)
        if (w > 6 && h > 13) g.span(u + 2, y - h * 0.39, w - 4, tint)
        g.span(u + 2, y - 2, w - 3, hue)
        if (magic) g.glow(u + w * 0.53, y - h * 0.36, 12, tint, 0.46)
        i += w + r.int(1, 5)
    }
}
function cabinets(a: Artwork, g: Layer, x: number, y: number, width: number, h: number, n: number) {
    const { wood, edge, dark } = interior(a)
    const step = width / n
    for (let j = 0; j < n; j++) {
        const u = x + step * j
        timber(a, g, u, y, step, h, wood)
        timber(a, g, u + 4, y + 4, step - 8, h - 8, dark)
        timber(a, g, u + 6, y + 6, step - 12, h - 12, wood, true)
        g.rect(u + (j % 2 ? 4 : step - 8), y + h * 0.54, 3, 10, dark)
        g.rect(u + (j % 2 ? 5 : step - 7), y + h * 0.54, 1, 9, edge)
    }
    lip(a, g, x, y + h, width, 14)
}
function kitchen(a: Artwork) {
    const { p, front: g } = a,
        m = interior(a)
    roomShell(a, { side: 52, floor: 'tile', height: 184, wall: mix(m.paper, p.stone, 0.36) })
    windowBay(a, 188, 41, 135, 78, 3, false, true)
    cabinets(a, g, 70, 35, 96, 52, 3)
    cabinets(a, g, 349, 34, 101, 48, 3)
    cabinets(a, g, 64, 124, 388, 57, 10)
    metal(a, g, 61, 118, 393, 9, m.paper, 97)
    bottles(a, g, 102, 118, 64, 23)
    greenery(a, g, 192, 115, 11)
    metal(a, g, 4, 45, 83, 163, m.paper)
    g.rect(4, 87, 83, 4, p.ink)
    for (let i = 0; i < 2; i++) g.rect(73, 74 + i * 24, 5, 12, m.dark)
    g.rect(18, 106, 32, 39, 0xffdcc1)
    g.rect(23, 103, 4, 5, 0xd94847)
    for (let i = 0; i < 7; i++) g.span(23, 113 + i * 4, a.rng.int(7, 23), p.stone)
    table(a, g, 132, 245, 226, 44, 17)
    kitchenSink(a)
    cup(a, g, 307, 197, m.paper)
    g.oval(215, 192, 29, 7, m.cloth)
    for (let k = 0; k < 8; k++) g.oval(194 + 6 * k, 186 + 3 * sin(k), 7, 5, k % 3 ? 0xc2473a : 0xe49646)
    g.rect(189, 190, 52, 4, p.glass)
    chair(a, g, 175, 253, 46)
    chair(a, g, 330, 252, 46)
    light(a, g, 234, 50, 23, p.gold)
    greenery(a, g, 458, 225, 42)
}

function healthcare(a: Artwork) {
    const { front: g, p } = a,
        m = interior(a)
    const clinic = a.is('clinic'),
        quiet = a.is('infirmary')
    roomShell(a, { floor: 'tile', side: 44, wall: mix(m.wall, p.glass, 0.33) })
    windowBay(a, clinic ? 229 : 83, 39, clinic ? 164 : 193, 105, 4, !clinic, clinic, false)
    lightPatch(a, 99, 177, 193, 73, 4)
    metal(a, g, 412, 46, 61, 139, p.glass)
    for (let i = 0; i < 3; i++) {
        const v = 53 + i * 27
        g.rect(417, v, 50, 23, m.dark)
        bottles(a, g, 420, v + 22, 45, 18)
    }
    metal(a, g, 419, 146, 48, 26, p.stone)
    g.rect(438, 150, 6, 16, 0xda5456)
    g.rect(433, 155, 16, 6, 0xda5456)
    if (clinic) exam(a)
    else {
        const start = quiet ? 86 : 153
        bed(a, g, start, 205, 189, true, true)
        if (!quiet) vitals(a, 151, 87)
        else {
            for (const u of [91, 286]) g.rect(u, 23, 3, 28, m.paper)
            g.rect(81, 25, 221, 3, p.stone)
            for (let j = 0; j < 9; j++) g.ring(102 + 20 * j, 27, 3, m.paper, 0.87)
        }
        if (quiet) {
            bed(a, g, 305, 229, 188, true, true)
            g.rect(293, 15, 7, 211, m.paper)
            for (let i = 0; i < 10; i++)
                g.fade(291 + i * 5, 26, 5, 175, mix(m.paper, m.cloth, (i % 3) * 0.16), m.cloth, 12)
            g.rect(231, 24, 168, 3, m.dark)
        }
        dropStand(a, quiet ? 65 : 127, 207)
        table(a, g, 56, 221, 87, 40, 10, true)
        cup(a, g, 77, 178, p.mint, false)
        if (quiet) {
            g.path(
                [
                    [104, 156],
                    [104, 147],
                    [117, 147],
                    [117, 156]
                ],
                p.ink,
                3
            )
            metal(a, g, 94, 152, 36, 25, m.paper)
            g.rect(94, 153, 36, 4, 0x4f928c)
            g.rect(108, 160, 5, 13, 0xca434a)
            g.rect(104, 164, 13, 5, 0xca434a)
            for (let j = 0; j < 4; j++) {
                const x = 148 + j * 7
                g.ring(x, 27, 3, m.paper, 0.88)
                g.fade(x - 4, 30, 7.3, 114, mix(p.glass, m.paper, j % 2 ? 0.3 : 0.6), m.cloth)
                g.rect(x + 1, 33, 1.42, 107, mix(p.glass, m.cloth, 0.26))
            }
        } else greenery(a, g, 112, 175, 17, true)
    }
    for (const x of [111, 307]) {
        metal(a, g, x, 9, 96, 6, p.glass)
        g.span(x + 3, 15, 90, p.sun)
        g.glow(x + 48, 15, 66, p.sun, 0.48, 0.29)
    }
}

function bathing(a: Artwork) {
    const { p, front: g, rng: r } = a,
        m = interior(a)
    if (a.is('pool')) return natatorium(a)
    if (a.is('onsen')) return hotSpring(a)
    roomShell(a, { floor: 'tile', height: 153, side: 21 })
    for (let j = 0; j < 9; j++)
        for (let k = 0; k < 27; k++) {
            const x = 36 + k * 16,
                v = 30 + j * 13
            g.rect(x, v, 15, 12, mix(m.wall, p.glass, r.unit() * 0.61))
            g.span(x + 1, v, 14, m.paper)
        }
    windowBay(a, 264, 39, 171, 78, 3, false, true, false)
    metal(a, g, 66, 37, 142, 92, p.stone)
    g.fade(72, 42, 130, 80, m.paper, p.fog, 12)
    for (let j = 0; j < 3; j++) g.line(77 + j * 17, 120, 115 + j * 17, 43, p.glass, 5)
    g.rect(77, 82, 115, 3, p.stone)
    cabinets(a, g, 55, 133, 167, 47, 4)
    g.oval(146, 130, 44, 9, p.glass)
    g.oval(146, 128, 39, 6, p.shade)
    bottles(a, g, 62, 130, 39, 17)
    g.oval(358, 194, 122, 46, p.stone)
    for (let j = 0; j < 20; j++) g.oval(358, 200 - j, 121, 35, mix(p.stone, m.paper, j / 20))
    g.oval(358, 185, 121, 39, m.paper)
    g.oval(358, 184, 117, 36, p.stone)
    g.oval(358, 188, 111, 30, mix(p.glass, p.mint, 0.32))
    g.flecks(r, 283, 173, 145, 36, 155, p.sun, 0.61, 9)
    basin(a)
    g.animate('steam', 359, 178, 49, m.paper)
    greenery(a, g, 459, 194, 28)
    light(a, g, 238, 58, 16, p.sun)
}

export function piano(a: Artwork, g: Layer, x: number, y: number, w: number) {
    const { p } = a
    g.oval(x + w * 0.54, y, w * 0.58, 9, p.ink)
    timber(a, g, x + 3, y - 98, w - 6, 71, p.ink)
    timber(a, g, x + 10, y - 93, w - 21, 53, mix(p.dark, 0x462937, 0.55))
    timber(a, g, x, y - 99, w, 7, p.dark)
    g.span(x + 2, y - 97, w - 4, p.glass)
    g.rect(x + 4, y - 67, w - 8, 9, p.ink)
    g.span(x + 5, y - 64, w - 9, p.gold)
    for (let k = 0; k < 26; k++) {
        const u = x + 8 + (k * (w - 16)) / 26
        g.rect(u, y - 60, (w - 16) / 26 - 1, 15, p.glass)
        g.rect(u, y - 59, (w - 16) / 26 - 1, 11, p.sun)
        if (k % 7 !== 2 && k % 7 !== 6) g.rect(u - 1, y - 61, 3, 9, p.ink)
    }
    g.rect(x + 4, y - 43, w - 7, 6, p.ink)
    g.span(x + 4, y - 44, w - 7, p.stone)
    for (const u of [x + 1, x + w - 13]) {
        timber(a, g, u, y - 60, 12, 61, p.dark)
        g.rect(u - 2, y - 13, 16, 11, p.ink)
        g.span(u - 2, y - 14, 16, p.lit)
    }
    for (let j = 0; j < 3; j++) g.rect(x + w / 2 - 10 + j * 7, y - 20, 5, 7, p.gold)
    for (const d of [-1, 1]) {
        const u = x + w * 0.5 + (d < 0 ? -19 : 0)
        g.rect(u, y - 91, 18, 25, p.sun)
        for (let k = 0; k < 6; k++) g.span(u + 2, y - 88 + k * 3, 14, p.stone)
    }
    cast(a, g, x + 3, y - 98, w - 6, 68, 0.19)
}

function creative(a: Artwork) {
    const { front: g, p } = a
    const music = a.is('music-room'),
        plant = a.is('conservatory', 'greenhouse')
    const m = interior(a)
    roomShell(a, { side: 37, brick: !plant, outside: plant ? 'woods' : 'city' })
    if (plant) {
        windowBay(a, 43, 21, 426, 128, 9, false, false, false)
        for (let j = 0; j <= 8; j++) {
            const u = 43 + j * 53
            g.line(u, 19, u + (u - 256) * 0.36, 0, m.dark, 4)
        }
        for (let j = 0; j < 2; j++) {
            const u = j === 0 ? 3 : 327
            table(a, g, u, 191, 179, 55, 11)
            for (let i = 0; i < 9; i++) {
                greenery(a, g, u + 11 + i * 20, 126 + a.rng.int(0, 9), a.rng.int(9, 29), i % 3 === 0)
                if (i % 2 === 0) greenery(a, g, u + i * 22, 193, a.rng.int(18, 34))
            }
            for (let i = 0; i < 3; i++) {
                const x1 = u + 34 + 56 * i,
                    v = a.rng.int(40, 96)
                for (const d of [-1, 1]) g.line(x1, 0, x1 + d * 9, v, m.dark)
                greenery(a, g, x1, v, 24, i % 2 === 0)
            }
        }
        if (a.is('conservatory')) {
            table(a, g, 157, 223, 173, 51, 18)
            labStand(a, g, 189, 162)
            papers(a, g, 243, 168, 28, 3)
            greenery(a, g, 304, 162, 18, true)
        } else {
            for (let i = 0; i < 7; i++) g.oval(254 + sin(i * 1.72) * 23, 158 + i * 14, 18 + i * 3, 4 + i, m.wall)
            g.glow(257, 46, 147, p.sun, 0.29)
        }
        return
    }
    windowBay(a, 72, 34, 184, 107, 4, true)
    lightPatch(a, 83, 177, 179, 86)
    if (music) {
        piano(a, g, 245, 200, 181)
        framed(a, g, 329, 34, 58, 52, 2)
        table(a, g, 297, 225, 71, 36, 14)
        greenery(a, g, 62, 210, 36)
        g.rect(155, 139, 3, 67, p.dark)
        g.line(156, 193, 134, 210, p.dark, 3)
        g.line(156, 193, 181, 210, p.dark, 3)
        timber(a, g, 133, 103, 52, 39, m.dark)
        g.rect(143, 108, 34, 31, p.glass)
        for (let j = 0; j < 9; j++) g.span(146, 111 + 3 * j, 27, m.wood)
    } else {
        for (let j = 0; j < 3; j++) {
            const u = 91 + j * 157,
                v = 198 - 23 * (j % 2)
            for (const d of [-1, 1]) g.line(u + d * 8, v - 98, u + d * 36, v, m.wood, 5)
            timber(a, g, u - 2, v - 128, 6, 100, m.wood)
            framed(a, g, u - 43, v - 107, 86, 68, j)
            timber(a, g, u - 47, v - 38, 94, 5, m.wood)
            if (j === 2) bottles(a, g, u - 34, v - 38, 61, 14)
        }
        table(a, g, 144, 250, 225, 36, 12)
        papers(a, g, 261, 209, 49, 3)
        for (const u of [177, 209]) {
            for (let j = 0; j < 5; j++) g.line(u, 202, u + sin(j * 1.44) * 14, 167 + j * 4, m.wood, 2)
            cup(a, g, u, 206, m.cloth, false)
        }
    }
}
function teaRoom(a: Artwork) {
    const { front: g, p } = a,
        m = interior(a)
    const dojo = a.is('dojo'),
        inn = a.is('inn-east')
    roomShell(a, { side: 40, outside: 'woods', wall: m.paper })
    windowBay(a, 116, 41, 280, 119, 6)
    for (const u of [48, 71, 101, 394, 420, 449]) {
        g.fade(u, 34, 25, 134, mix(m.paper, m.wood, 0.42), m.paper, 14)
        for (let j = 0; j < 11; j++) g.span(u, 39 + 11 * j, 24, m.wood)
        for (let j = 0; j < 3; j++) g.rect(u + j * 8, 35, 1, 129, m.wood)
        timber(a, g, u - 1, 29, 3, 143, m.dark)
    }
    for (const x of [39, 108, 394, 464]) timber(a, g, x, 16, 11, 161, m.wood)
    timber(a, g, 36, 22, 439, 14, m.wood)
    lip(a, g, 39, 36, 435, 18)
    if (dojo) {
        timber(a, g, 218, 34, 75, 112, m.wood)
        plaster(a, g, 226, 36, 59, 108, m.paper)
        g.ring(255, 77, 17, m.dark, 3)
        g.line(232, 111, 271, 92, m.dark, 2)
        for (let i = 0; i < 5; i++) {
            const u = 67 + i * 14
            g.line(u, 116, u + 59, 144, m.wood, 3)
            g.line(u + 7, 119, u + 51, 140, m.edge)
        }
        timber(a, g, 64, 136, 112, 6, m.dark)
        g.rect(69, 140, 5, 39, m.dark)
        g.rect(164, 140, 5, 39, m.dark)
    } else {
        for (let i = 0; i < (inn ? 3 : 1); i++) {
            const x = inn ? 16 + 170 * i : 151,
                y = inn ? 200 + (i % 2) * 24 : 218
            table(a, g, x, y, inn ? 143 : 203, inn ? 42 : 31, 20)
            cup(a, g, x + 52, y - (inn ? 54 : 45), m.paper)
            cup(a, g, x + 101, y - (inn ? 54 : 45), m.paper)
            if (inn) {
                chair(a, g, x + 106, y + 19, 36, m.wood)
                light(a, g, x + 72, 51, 13, p.gold)
            } else {
                pillow(a, g, x + 18, 224, 62, 14, m.cloth)
                pillow(a, g, x + 141, 224, 62, 14, m.cloth)
                greenery(a, g, x + 173, 181, 21, true)
                g.oval(x + 85, 173, 12, 8, p.dark)
                g.ring(x + 97, 171, 5, m.dark, 2)
                g.line(x + 79, 174, x + 67, 165, p.dark, 4)
                g.span(x + 80, 164, 10, p.glass)
            }
        }
        greenery(a, g, 41, 190, 29, true)
    }
    lightPatch(a, 123, 176, 257, 90, 6, 0.71)
}
function utility(a: Artwork) {
    const { p, front: g, rng: r } = a,
        m = interior(a)
    const gym = a.is('gym'),
        hall = a.is('train-hall'),
        elev = a.is('elevator'),
        cellar = a.is('basement')
    roomShell(a, { height: 178, side: 62, brick: cellar, floor: gym ? 'wood' : 'tile' })
    if (hall || gym) windowBay(a, 73, 36, 369, 105, 7, false, false, false)
    if (gym) {
        for (let j = 0; j < 4; j++) {
            const x = 57 + 111 * j
            g.rect(x, 169, 82, 13, p.dark)
            g.span(x, 170, 82, p.glass)
            g.line(x + 69, 172, x + 45, 120, m.dark, 7)
            metal(a, g, x + 21, 103, 47, 26, m.wood)
            g.rect(x + 26, 107, 37, 16, p.dark)
            type(g, ['07 21', '09 48', '10 30', '15 06'][j], x + 31, 111, p.mint)
            g.animate('sign', x + 26, 107, 37, p.mint, 16)
            g.rect(x + 28, 135, 49, 5, m.dark)
        }
        for (let j = 0; j < 4; j++) {
            const u = 92 + 84 * j
            g.rect(u, 207, 63, 6, m.edge)
            for (const x of [u, u + 47]) {
                metal(a, g, x, 190, 14, 39, p.shade)
                g.rect(x + 5, 192, 4, 36, p.ink)
            }
        }
    } else if (hall) {
        for (const x of [118, 381]) {
            metal(a, g, x - 10, 15, 20, 167, p.stone)
            metal(a, g, x - 17, 160, 34, 23, p.shade)
        }
        metal(a, g, 144, 34, 207, 53, p.dark)
        g.rect(148, 37, 199, 44, p.ink)
        for (let j = 0; j < 4; j++) {
            type(g, ['21 00', '21 24', '22 10', '22 40'][j], 156, 42 + 10 * j, p.gold)
            type(g, ['CENTRAL', 'BAY', 'SUNSET', 'WEST'][j], 207, 42 + 10 * j, p.glass)
            type(g, 'TRACK 2', 289, 42 + 10 * j, p.mint)
        }
        g.animate('sign', 201, 40, 64, p.gold, 39)
        g.animate('light', 337, 44, 4, p.mint)
        for (let j = 0; j < 8; j++) chair(a, g, 42 + 57 * j, 200, 43, p.shade)
        g.rect(95, 216, 336, 7, p.gold)
        for (let x = 95; x < 425; x += 6) g.span(x, 218, 3, p.ink)
    } else if (elev) {
        for (let j = 0; j < 9; j++) metal(a, g, 61 + j * 45, 14, 45, 169, p.stone)
        for (let j = 0; j < 2; j++) {
            metal(a, g, 137 + j * 121, 43, 121, 140, m.cloth)
            lip(a, g, 137 + j * 121, 43, 121, 21)
        }
        metal(a, g, 399, 65, 25, 74, p.dark)
        for (let i = 0; i < 12; i++)
            g.oval(406 + 11 * (i % 2), 72 + 10 * round(i * 0.5), 3, 3, i === 8 ? p.gold : p.glass)
        g.rect(233, 18, 49, 18, p.ink)
        type(g, 'F  12', 243, 23, p.hot)
        g.animate('light', 207, 25, 7, p.mint)
        g.animate('sign', 233, 18, 49, p.hot, 18)
        g.poly(
            [
                [200, 28],
                [207, 18],
                [214, 28]
            ],
            p.mint
        )
        g.glow(258, 17, 112, p.sun, 0.43, 0.31)
        g.line(0, 177, 64, 116, m.dark, 7)
        g.line(452, 116, 511, 174, m.dark, 7)
        g.line(0, 177, 64, 116, p.glass, 3)
        g.line(452, 116, 511, 174, p.glass, 3)
        for (let k = 0; k < 2; k++) {
            const u = 145 + 121 * k
            g.rect(u, 50, 101, 4, p.shade)
            g.span(u + 3, 51, 94, m.paper)
            g.rect(u + 84, 135, 2, 24, m.edge)
        }
    } else if (cellar) {
        bookshelf(a, g, 55, 180, 137, 148)
        for (let j = 0; j < 16; j++) {
            const u = r.int(226, 428),
                v = 113 + j * 7
            timber(a, g, u, v - 42, 59, 42, m.wood)
            g.line(u, v - 41, u + 56, v - 3, m.dark, 4)
            g.line(u + 54, v - 41, u + 1, v - 5, m.dark, 3)
            g.span(u, v - 41, 59, m.edge)
        }
        light(a, g, 221, 74, 19, p.gold)
        bottles(a, g, 358, 161, 46, 18)
    } else {
        windowBay(a, 167, 29, 168, 45, 4, false, true)
        for (let i = 0; i < 5; i++) {
            const u = 57 + 81 * i
            metal(a, g, u, 85, 79, 98, m.paper)
            metal(a, g, u + 4, 89, 71, 15, p.stone)
            g.rect(u + 11, 93, 21, 7, m.dark)
            g.dot(u + 27, 96, p.mint)
            g.oval(u + 61, 96, 5, 5, m.paper)
            g.oval(u + 38, 141, 31, 31, p.ink)
            g.oval(u + 38, 141, 28, 28, p.stone)
            g.oval(u + 38, 141, 24, 24, p.dark)
            g.ring(u + 38, 141, 21, p.glass)
            g.animate('dryer', u + 38, 141, 18, p.stone)
            g.animate('light', u + 27, 96, 2, p.mint)
            for (let j = 0; j < 5; j++) g.oval(u + 25 + 6 * j, 150 + r.int(-7, 4), 6, 7, j % 2 ? p.fog : p.lit)
        }
        table(a, g, 94, 237, 186, 36)
        for (let j = 0; j < 3; j++) pillow(a, g, 122, 179 + j * 6, 51, 11, j % 2 ? p.glass : m.cloth)
        bottles(a, g, 195, 197, 47, 21)
        cast(a, g, 68, 87, 377, 91)
    }
    if (!cellar)
        for (const u of [59, 341]) {
            metal(a, g, u, 7, 103, 7, m.wall)
            g.rect(u + 5, 13, 93, 3, m.paper)
            g.glow(u + 51, 18, 77, m.paper, 0.31, 0.35)
        }
}
