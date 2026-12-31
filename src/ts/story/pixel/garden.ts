import { promenade, cemetery, roses, amusement } from './promenade'
import { palace, fountain } from './fountain'
import { lotus, poolEdge, approach, bridge, maple, royal, lane, pad } from './pond'
import { track } from './park'
import { timber } from './surface'
import { fair } from './festival'
import { Artwork, W, round, max, floor, sin, abs, mix, type Layer } from './paints'
import { water, hills, distantTown } from './horizon'
import { pine, leaves, broadleaf, hedge, path, lawn, tuft } from './grove'
import { terraces } from './fields'
import { countryside } from './country'
import { hanok } from './hanok'

export function roof(a: Artwork, g: Layer, x: number, y: number, w: number, h: number) {
    const { p } = a
    const ridge = mix(p.stone, 0x34706c, 0.34)
    const tile = mix(p.ink, 0x263a52, 0.37)
    const rim = mix(p.glass, tile, 0.51)
    const top = round(y - h * 0.86),
        width = w * 0.24
    for (let k = -round(w / 2); k <= round(w / 2); k++) {
        const q = abs((k * 2) / w),
            v = round(y - h * q ** 3 * 0.41)
        const yy = round(top + h * max(0, q - 0.51) * 0.88)
        g.rect(x + k, yy, 1, max(1, v - yy + 3), tile)
    }
    for (let i = -14; i <= 14; i++) {
        const k = i / 14
        const yy = round(y - h * abs(k) ** 3 * 0.41)
        g.line(x + width * k, top, x + w * 0.5 * k, yy, ridge)
        g.line(x + width * k + 1, top, x + w * 0.5 * k + 1, yy, p.dark)
        g.oval(x + w * 0.5 * k, yy + 1, 2, 2, rim)
        g.dot(x + w * 0.5 * k, yy + 1, p.dark)
    }
    for (let k = -round(w / 2); k <= round(w / 2); k++) {
        const q = abs((k * 2) / w),
            v = round(y - h * q ** 3 * 0.41)
        g.rect(x + k, v + 2, 1, 4, q > 0.81 ? p.dark : p.ink)
        g.dot(x + k, v + 3, ridge)
        if (p.cold) g.rect(x + k, v, 1, 2 + (k % 4 === 1 ? 2 : 0), p.glass)
        if (k % 3 === 0) g.dot(x + k, v + 5, p.gold)
    }
    g.rect(x - width, top - 4, width * 2, 6, p.dark)
    g.span(x - width, top - 4, width * 2, rim)
    for (const d of [-1, 1]) {
        g.rect(x + d * width - 2, top - 7, 5, 9, p.dark)
        g.line(x + d * (width - 4), top - 1, x + d * (width + 5), top - 10, rim, 2)
    }
}
export function eastern(a: Artwork, g: Layer, x: number, y: number, w: number, stories: number) {
    const { p } = a,
        unit = w * 0.255,
        c = mix(p.shade, 0xc24432, 0.72)
    const trim = mix(p.shade, 0x349282, 0.69)
    const stone = mix(p.stone, p.glass, 0.35)
    for (let j = 0; j < 3; j++) {
        g.rect(x - w * 0.475 - j * 2, y - 5 + j * 3, w * 0.95 + j * 4, 4, p.shade)
        g.span(x - w * 0.475 - j * 2, y - 5 + j * 3, w * 0.95 + j * 4, stone)
    }
    for (let level = 0; level < stories; level++) {
        const width = w * (1 - level * 0.096)
        const top = y - unit * 1.29 * level - unit
        const c0 = a.is('hanok', 'eastern') ? mix(0x5c3633, p.shade, 0.5) : c
        const glass = p.night ? mix(p.gold, p.hot, 0.34) : mix(p.glass, 0xffdeb2, 0.29)
        g.rect(x - width * 0.426, top, width * 0.852, unit, p.ink)
        const count = width > 120 ? 7 : 5
        const bay = (width * 0.83) / count
        for (let k = 0; k < count; k++) {
            const u = x - width * 0.415 + k * bay
            const window = k === floor(count / 2) && !level && !a.is('hanok')
            const paper = mix(glass, p.dark, (k + floor(x) * 3 + level) % 4 === 0 ? 0.46 : 0.08)
            g.fade(u + 2, top + 8, bay - 3, unit - 12, mix(paper, p.dark, 0.56), paper, 8)
            if (window) {
                const height = unit - 13
                timber(a, g, u + 1, top + 8, bay - 1, height, mix(c0, p.dark, 0.47))
                g.line(u + bay * 0.5, top + 8, u + bay * 0.5, top + unit - 6, p.ink, max(0.63, bay * 0.054))
                for (const d of [-1, 1]) {
                    const dx = u + bay * (d === 1 ? 0.56 : 0.12)
                    for (let j = 0; j < 3; j++) {
                        const v = top + 9 + j * (height - 4) * 0.44
                        g.rect(dx, v, bay * 0.32, 1.49, p.dark)
                        g.line(dx, v, dx + bay * 0.31, v, p.stone, 0.43)
                    }
                    if (height > 16) {
                        g.ring(u + bay * (0.5 + 0.113 * d), top + unit * 0.59, bay * 0.073, p.ink, 0.89)
                        g.oval(u + bay * (0.5 + 0.113 * d), top + unit * 0.56, bay * 0.046, bay * 0.049, p.gold)
                    }
                }
            } else {
                for (let j = 4; j < bay - 2; j += 3) g.rect(u + j, top + 8, 1, unit - 12, mix(c0, p.dark, 0.41))
                for (let j = 0; j < 5; j++) g.span(u, top + 9 + (j * (unit - 16)) / 4, bay, p.shade)
            }
            g.rect(u, top + 3, 3, unit - 3, c0)
            g.rect(u, top + 5, 1, unit - 6, mix(c0, p.hot, 0.59))
            g.rect(u - 2, top + 4, 7, 4, trim)
            g.rect(u - 1, top + unit - 5, 5, 4, stone)
            g.dot(u + 1, top + 6, p.gold)
        }
        g.rect(x - width * 0.435, top + 2, width * 0.87, 5, trim)
        g.span(x - width * 0.431, top + 7, width * 0.862, c0)
        g.rect(x - width * 0.43, top + unit - 2, width * 0.86, 3, p.dark)
        if (width > 120)
            for (const d of [-1, 1]) {
                const u = x + d * width * 0.379
                g.rect(u, top + 7, 1, 11, p.dark)
                g.oval(u, top + 17, 4, 6, 0xc84a3c)
                g.oval(u, top + 17, 2, 5, p.gold)
                g.glow(u, top + 17, 15, p.hot, 0.31)
            }
        roof(a, g, x, top, width, unit * 0.74)
    }
    if (stories > 2) {
        const spire = y - unit * (stories * 1.29 + 0.39)
        g.rect(x - 0.86, spire - 16, 1.69, 24, p.ink)
        for (let j = 0; j < 7; j++) {
            const w = 1 + j * 0.38
            g.oval(x, spire - 12 + j * 2.47, w, 0.86, p.dark)
            g.line(x - w * 0.86, spire - 12 + j * 2.47, x + w * 0.61, spire - 12 + j * 2.47, p.gold, 0.38)
        }
        g.oval(x, spire - 16, 1.07, 1.43, p.hot)
    }
}
function courtyard(a: Artwork, g: Layer, y: number) {
    const { p, rng: r } = a
    const stone = mix(p.lit, p.stone, 0.42)
    g.fade(0, y, W, 109, p.cold ? p.glass : mix(p.stone, p.gold, 0.44), p.dark, 17)
    g.flecks(r, 0, y, W, 103, 1750, p.dark, 0.39, 6)
    for (let i = 0; i < 5; i++) {
        const v = y + 1 + i * 3,
            w = 52 + i * 5
        g.rect(252 - w, v, w * 2, 4, p.shade)
        g.span(252 - w, v, w * 2, stone)
        for (let j = -1; j < 2; j++) g.dot(259 + j * 41 - i, v, p.dark)
    }
    for (let i = 0; i < 8; i++) {
        const u = 249 + sin(i * 0.93) * 17,
            v = y + 16 + i * 6 + i * i
        const w = 21 + i * 3
        const depth = 2 + i
        const shape = (lift: number, color: number) =>
            g.poly(
                [
                    [u - w, v - 1 + lift],
                    [u - w * 0.72, v - depth + lift],
                    [u + w * 0.48, v - depth + lift],
                    [u + w, v + lift],
                    [u + w * 0.64, v + depth + lift],
                    [u - w * 0.54, v + depth + lift],
                    [u - w * 0.92, v + 2 + lift]
                ],
                color
            )
        shape(2, p.shade)
        shape(0, mix(stone, p.stone, 0.47))
        g.flecks(r, u - w * 0.76, v - 2, w * 1.38, 4, 15, p.dark, 0.33, 5)
        g.span(u - w * 0.65, v - depth, w * 1.05, p.glass)
    }
    for (let i = 0; i < 3; i++) {
        const x = 93 + i * 23,
            v = y + 22 + (i % 2) * 3,
            h = 10 + i * 2
        const pot = mix(p.shade, 0x724235, 0.56)
        g.oval(x - 19, v, 37, 3, p.shade)
        g.rect(x - h * 0.54, v - h * 1.46, h * 1.08, h * 1.47, p.ink)
        g.oval(x, v - h * 0.74, h * 0.78, h * 0.79, p.ink)
        g.oval(x + 3, v - h * 0.83, h * 0.49, h * 0.68, pot)
        g.rect(x - h * 0.66, v - h * 1.63, h * 1.32, 2, p.ink)
        g.oval(x, v - h * 1.66, h * 0.53, h * 0.17, pot)
        g.rect(x - h * 0.59, v - h * 1.65, h * 1.18, 4, p.dark)
        g.span(x - h * 0.52, v - h * 1.65, h * 1.04, stone)
        g.span(x + 4, v - h, 3, stone)
    }
    const maple = leaves(a)
    for (const x of [22, 347, 429, 476]) tuft(g, r, x, y + 8, x === 347 ? 14 : 22, maple)
    for (let i = 0; i < 29; i++)
        g.span(r.int(281, 420), r.int(y + 15, y + 78), r.int(1, 4), mix(p.hot, p.dark, r.unit() * 0.42))
    // Step out of the shaded wooden porch into the courtyard.
    const wood = mix(p.ink, 0x492729, 0.48)
    const f = a.front
    f.fade(0, 224, W, 32, wood, p.ink)
    for (let x = -32; x < 555; x += 41) {
        f.line(x, 224, 256 + (x - 256) * 1.19, 256, p.ink, 2)
        f.dot(x + 6, 227, p.stone)
    }
    f.span(0, 224, W, p.stone)
    f.flecks(r, 0, 226, W, 30, 315, p.hot, 0.14, 17)
    for (const x of [31, 458]) {
        f.rect(x, 0, 24, 241, p.ink)
        timber(a, f, x + 2, 0, 14, 232, wood)
        f.rect(x + 3, 1, 3, 221, mix(wood, p.hot, 0.105))
        f.rect(x + 18, 0, 4, 222, mix(wood, p.dark, 0.51))
        for (let i = 0; i < 23; i++) {
            const xx = x + r.int(3, 13),
                v = r.int(37, 197)
            f.rect(xx, v, 1, r.int(5, 23), mix(wood, p.dark, 0.38))
        }
        f.rect(x + 15, 0, 2, 223, p.shade)
        f.rect(x - 5, 222, 34, 17, p.ink)
        f.span(x - 4, 223, 32, p.stone)
        f.rect(x - 4, 225, 32, 11, p.shade)
        f.rect(x - 5, 237, 35, 4, p.ink)
    }
    f.rect(0, 0, W, 12, p.ink)
    timber(a, f, 0, 3, W, 7, wood)
    f.span(0, 10, W, mix(wood, p.stone, 0.38))
    for (let i = 1; i <= 5; i++) {
        timber(a, f, 0, 10 + i * 7, 101 - i * 12, 8, wood)
        timber(a, f, 413 + i * 11, 10 + i * 7, 100, 8, wood)
        f.span(0, 10 + i * 7, 101 - i * 12, p.stone)
        f.span(413 + i * 11, 10 + i * 7, 100, p.stone)
    }
}
export function garden(a: Artwork) {
    const { p, back: g, front: f, rng: r, horizon: y } = a
    const pink = a.is('sakura', 'shrine', 'pagoda', 'lotus')
    hills(a, a.is('pagoda') ? 1.43 : 0.83)
    if (a.is('windmill')) return countryside(a)
    const c = leaves(a, pink ? 0xec77a2 : undefined)
    const pond = a.is('lotus', 'red-maple', 'garden-palace', 'palace-east', 'pagoda')
    const japanese = a.is('eastern', 'palace-east', 'hanok', 'pagoda', 'sakura', 'shrine', 'red-maple')
    if (a.is('tea-garden', 'vineyard')) return terraces(a)
    if (!japanese) distantTown(g, p, r, y)
    for (let i = 0; i < 36; i++) tuft(g, r, r.int(0, W), y, r.int(5, 17), c)
    if (japanese) {
        if (a.is('pagoda')) {
            for (let i = 0; i < 48; i++) {
                const x = r.int(1, W)
                if (x > 278 && x < 371) continue
                pine(a, g, x, y, r.int(27, 86))
            }
            eastern(a, g, 327, y, 67, 5)
        } else if (a.is('hanok')) hanok(a, y + 4)
        else if (a.is('palace-east')) royal(a, 255, y)
        else if (a.is('eastern')) {
            for (let i = 0; i < 4; i++) eastern(a, g, 80 + i * 133, y + 4, 162, 1)
            eastern(a, g, 236, y + 5, 162, 1)
        } else if (a.is('shrine')) eastern(a, g, 265, y, 101, 1)
        else eastern(a, g, 288, y, 88, 2)
    }
    if (a.is('garden-palace')) palace(a)
    if (a.is('red-maple', 'pagoda')) {
        g.rect(0, y + 3, W, 4, p.dark)
        g.line(0, y + 3, W, y + 3, p.stone, 1.36)
        for (let j = 0; j < 162; j++) g.line(j * 3.23, y + 4, j * 3.23 + 2, y + 4, mix(p.stone, p.dark, r.unit()), 1.71)
    }
    if (a.is('festival')) return fair(a)
    if (pond) water(a, y + 7)
    else {
        lawn(
            a,
            g,
            y + 3,
            a.is('rose-maze') ? 0xd83456 : 0,
            256 - y,
            a.is('rose-maze') ? leaves(a, 0x467946) : undefined
        )
        if (a.is('rose-maze')) path(a, g, 251, y + 3, 61, -9)
        else if (a.is('sakura', 'park')) path(a, g, 216, y + 3, 73, -84)
        else if (!a.is('track', 'graveyard', 'shrine')) path(a, g, 261, y + 3, 131)
    }
    if (a.is('eastern')) lane(a)
    else if (a.is('lotus')) lotus(a)
    else if (a.is('palace-east')) {
        for (const [x, v, w] of [
            [167, 191, 6],
            [218, 201, 9],
            [188, 211, 12],
            [296, 227, 13],
            [314, 232, 17],
            [211, 246, 19],
            [173, 250, 27]
        ]) {
            pad(a, x, v, w, x === 211 || x === 314)
        }
    } else if (a.is('pagoda')) bridge(a, 281, 215, 214, 33)
    else if (a.is('red-maple')) maple(a)
    else if (a.is('garden-palace')) {
        fountain(a, 256, 216)
    } else if (a.is('shrine')) approach(a, 262, 185, 1.11)
    else if (a.is('amusement')) {
        amusement(a)
    } else if (a.is('track')) {
        track(a)
    } else if (a.is('graveyard')) {
        cemetery(a)
    } else if (a.is('rose-maze')) {
        roses(a)
    } else if (a.is('park', 'sakura')) {
        promenade(a)
    } else if (a.is('hanok')) {
        courtyard(a, g, y + 4)
    }
    const trees = a.is('eastern')
        ? []
        : a.is('hanok')
          ? [400]
          : a.is('sakura')
            ? [128, 423, 66, 493]
            : a.is('track', 'tea-garden', 'windmill', 'vineyard')
              ? []
              : [55, 448]
    for (const [i, x] of trees.entries()) {
        const size = a.is('hanok') ? 89 : 97 + i * 30 + r.int(-6, 6)
        if (pond) poolEdge(a, x, leaves(a))
        if (a.is('hanok')) {
            for (let j = 0; j < 9; j++)
                g.oval(x - 9 + 17 * sin(j), 195 + j, 34 + r.int(0, 9), 3, mix(c[1], p.stone, 0.31))
            const stones = leaves(a)
            for (const k of [367, 425, 433]) tuft(g, r, k, 199, 8, stones)
        } else f.oval(x, 198 + i * 10, 78, 9, c[1])
        broadleaf(
            a,
            a.is('hanok') ? g : f,
            x,
            198 + i * 10,
            size,
            a.is('hanok') ? leaves(a, p.cold ? 0x7e8b9e : 0xcd4c3d) : c,
            x > 256 ? -31 : 31
        )
    }
    if (!a.is('hanok', 'track', 'eastern'))
        for (const x of [18, 405]) {
            f.oval(x + 33, 256, 94, 31, p.ink)
            hedge(a, f, 231, x - 45, x + 114, 22)
        }
    if (a.is('sakura')) hedge(a, f, 0, 0, W + 32, 44, 0xdf6992)
}
