import { jazz } from './concert'
import { lounge } from './lounge'
import { roastery } from './roastery'
import { supper } from './supper'
import { diner } from './diner'
import { ramen } from './noodleBar'
import { stage, exhibition, nightlife } from './auditorium'
import { Artwork, PI, mix, cos, sin } from './paints'
import { table, chair, papers, cup } from './furniture'
import { timber, lip, cast, metal } from './surface'
import { interior, light, greenery, roomShell, lightPatch, windowBay } from './room'
import { collection } from './indoor'

function bistro(a: Artwork) {
    if (a.is('jazz')) return jazz(a)
    if (a.is('bar')) return lounge(a)
    if (a.is('roastery')) return roastery(a)
    if (a.is('restaurant')) return supper(a)
    if (a.is('diner')) return diner(a)
    if (a.is('ramen')) return ramen(a)
    const m = interior(a),
        { p, front: g, rng: r } = a
    const florist = a.is('florist-cafe')
    const bake = a.is('bakery-inside')
    roomShell(a, { side: 46, brick: bake, height: 181, roof: 26, wall: m.wall, outside: florist ? 'woods' : 'city' })
    const shelf = 249
    if (florist) {
        windowBay(a, 55, 38, 394, 116, 6)
        for (let j = 0; j < 12; j++) {
            const u = 56 + j * 36
            greenery(a, g, u, r.int(161, 181), r.int(15, 37), j % 2 === 1)
            if (j % 2 === 1) {
                const v = r.int(62, 101)
                for (const d of [-1, 1]) g.line(u, 12, u + d * 8, v, p.dark)
                greenery(a, g, u, v, 18, j % 3 === 0)
            }
        }
        light(a, g, 253, 56, 16, m.glow)
        lightPatch(a, 87, 179, 303, 73, 6)
    } else {
        windowBay(a, 55, 38, 168, 102, 3)
        const width = 205
        const top = 32
        const count = 2
        timber(a, g, shelf - 6, top - 4, width + 11, 111, m.dark)
        for (let j = 0; j < count; j++) {
            const v = top + 27 + 30 * j
            g.fade(shelf, v - 27, width, 29, mix(p.ink, m.wood, 0.62), m.edge, 7)
            if (bake) {
                for (let k = 0; k < 11; k++) {
                    const x = shelf + 12 + k * 17
                    g.oval(x, v - 6, 8, 5, 0xba653e)
                    g.oval(x, v - 7, 7, 4, p.gold)
                    for (const d of [-4, 0, 4]) g.line(x + d, v - 11, x + d - 2, v - 7, p.sun)
                }
            } else {
                for (let k = 0; k < 9; k++) cup(a, g, shelf + 11 + k * 22, v - 1, k % 2 ? m.paper : p.glass, false)
            }
            timber(a, g, shelf - 5, v, width + 9, 6, m.wood)
            g.span(shelf - 3, v + 5, width + 4, m.edge)
        }
        lip(a, g, shelf, top + 28, width, 11)
        if (!bake) {
            metal(a, g, 281, 91, 117, 40, m.dark)
            g.rect(304, 97, 73, 26, p.ink)
            g.oval(291, 104, 7, 7, m.paper)
            g.ring(291, 104, 6, p.stone)
            g.line(291, 104, 294, 101, p.ink)
            g.rect(286, 117, 10, 3, p.hot)
            for (let j = 0; j < 6; j++) g.span(382, 101 + 3 * j, 11, p.stone)
            g.rect(321, 76, 13, 15, p.ink)
            g.oval(327, 75, 11, 3, p.stone)
            for (let i = 0; i < 4; i++) {
                const u = 310 + 17 * i
                g.rect(u, 98, 7, 12, p.glass)
                cup(a, g, u + 3, 127, p.lit, false)
                g.dot(u + 3, 93, p.mint)
            }
        }
        const topBar = 137
        g.oval(256, 197, 223, 13, p.ink)
        timber(a, g, 52, topBar, 409, 57, m.dark)
        for (let i = 0; i < 23; i++) timber(a, g, 54 + i * 17.4, topBar + 5, 17, 43, i % 4 === 0 ? m.dark : m.wood)
        timber(a, g, 43, topBar - 4, 428, 11, m.wood)
        g.span(43, topBar - 4, 427, m.paper)
        timber(a, g, 49, topBar + 49, 416, 6, m.wood)
        lip(a, g, 54, topBar + 7, 401, 17)
        cast(a, g, 54, topBar + 1, 405, 52, 0.3)
        {
            greenery(a, g, 81, 130, 22)
            g.rect(180, 86, 81, 48, m.dark)
            g.fade(183, 89, 75, 43, mix(p.ink, p.glass, 0.42), mix(p.ink, p.hot, 0.28))
            for (let j = 0; j < 2; j++) {
                const v = 107 + j * 20
                g.rect(182, v, 79, 3, m.paper)
                for (let k = 0; k < 4; k++) {
                    const u = 193 + k * 17
                    const cocoa = mix(0x754130, p.ink, 0.32)
                    const color = [m.edge, cocoa, 0x68804d, 0xcc8b46][(k + j * 2) % 4]
                    g.oval(u, v - 1, 7, 1, p.stone)
                    g.rect(u - 6, v - 8, 13, 7, color)
                    g.rect(u - 6, v - 6, 13, 2, m.paper)
                    g.oval(u, v - 8, 6, 2, k % 2 ? color : p.sun)
                    if ((k + j) % 2) {
                        g.oval(u - 1, v - 10, 3, 2, p.sun)
                        g.dot(u - 3, v - 11, p.gold)
                        g.line(u + 1, v - 9, u + 3, v - 14, cocoa, 2)
                    } else {
                        g.oval(u + 1, v - 11, 2, 2, 0xce4b49)
                        g.dot(u, v - 12, p.sun)
                        g.span(u, v - 14, 3, 0x609458)
                    }
                    g.rect(u + 3, v - 4, 4, 3, m.paper)
                    g.span(u + 4, v - 3, 2, m.dark)
                }
            }
            g.line(195, 118, 207, 92, m.paper)
        }
        for (let j = 0; j < 4; j++) {
            const u = 89 + j * 113
            light(a, g, u, 37, 14, m.glow)
            if (j % 2 === 0) {
                g.glow(u, topBar, 56, p.gold, 0.4, 0.48)
                cup(a, g, u + 10, topBar - 4, p.glass, true)
                metal(a, g, u, 163, 6, 49, p.stone)
                g.oval(u + 3, 211, 19, 4, p.ink)
                g.oval(u + 3, 210, 14, 2, p.stone)
                g.oval(u + 2, 166, 23, 7, m.dark)
                g.oval(u + 2, 162, 23, 6, mix(0xa84a3d, m.wood, 0.42))
                g.oval(u + 2, 164, 23, 6, m.dark)
                g.oval(u + 2, 162, 22, 6, mix(0xa84a3d, m.wood, 0.39))
                g.oval(u + 2, 161, 18, 4, mix(0x9c4844, m.dark, 0.49))
                for (let i = 0; i < 12; i++) {
                    g.dot(u + 2 + cos((i * PI) / 6) * 19, 162 + sin((i * PI) / 6) * 4, m.edge)
                }
                g.oval(u + 2, 194, 14, 3, m.edge)
                g.oval(u + 2, 193, 13, 3, m.dark)
                g.rect(u + 1, 185, 4, 19, p.stone)
                g.span(u - 5, 197, 14, m.paper)
                g.span(u - 7, 209, 12, p.glass)
            }
        }
        if (bake) {
            for (const u of [294, 341, 398]) {
                g.poly(
                    [
                        [u - 18, 124],
                        [u + 19, 124],
                        [u + 11, 134],
                        [u - 10, 134]
                    ],
                    p.glass
                )
                g.oval(u, 123, 18, 4, p.sun)

                for (let k = -1; k <= 1; k++) {
                    g.oval(u + k * 7, 119, 7, 5, 0xba6c3e)
                    g.span(u + k * 6 - 3, 116, 6, p.sun)
                }
            }
        }
    }
    for (const [x, w] of florist
        ? [
              [31, 153],
              [303, 177]
          ]
        : [[358, 169]]) {
        table(a, g, x, 254, w, 35, 21)
        cup(a, g, x + 48, 211, p.glass)
        papers(a, g, x + w - 57, 209, 36, 2)
        greenery(a, g, x + w * 0.5, 213, 17, florist)
        if (florist) chair(a, g, x + 32, 254, 41, m.wood)
    }
    greenery(a, g, 21, 227, 37, florist)
}
export function culture(a: Artwork) {
    if (a.is('bookstore')) collection(a)
    else if (a.is('theater', 'cinema', 'planetarium')) stage(a)
    else if (a.is('aquarium', 'museum', 'gallery')) exhibition(a)
    else if (a.is('arcade', 'pc-room', 'casino', 'club')) nightlife(a)
    else bistro(a)
}
