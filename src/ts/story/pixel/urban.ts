import { department } from './atrium'
import { freightHall } from './freightHall'
import { boulevard, intersection } from './intersection'
import { residential } from './residential'
import { reclaimed } from './reclaimed'
import { skyPort } from './skyPort'
import { neonLane } from './neonLane'
import { cityDeck, landmark, solarRoof } from './powerRoof'
import { riverside, redBridge } from './riverfront'
import { seasideStation, subway } from './platform'
import { levelCrossing } from './levelCrossing'
import { coupe } from './coupe'
import { motorway, parking } from './expressway'
import { rooftopGarden, telescope } from './rooftop'
import { docks, freight, quay, refinery } from './quay'
import { streetcar, terminal } from './transit'
import { stadium } from './park'
import { View } from './perspective'
import { stalls } from './stalls'
import { roofs } from './towers'
import { mainStreet, vanishing, campus, shelter } from './architecture'
import { Artwork, W, H, sin, round, abs, max, min, mix, type Layer } from './paints'
import { water, hills } from './horizon'
import { broadleaf, hedge, post, rail } from './grove'

export function skylineBand(a: Artwork, g: Layer, y: number, n: number, from = 0, to = W) {
    const { rng: r, p } = a
    let x = from - r.int(0, 5)
    while (x < to) {
        const w = r.int(5, 11) + n * 6
        const c = mix(p.fog, p.dark, [0.19, 0.47, 0.77, 0.92][n] + r.unit() * 0.1)
        const h = round(r.int(6, 28) + n * r.int(0, 27))
        const top = y - h,
            side = max(2, round(w * 0.24))
        const lit = mix(c, p.glass, p.night ? 0.09 : 0.28)
        g.rect(x, top, w, h, c)
        g.rect(x + 1, top + 2, side, h - 2, lit)
        g.span(x, top, w, p.night ? p.stone : p.glass)
        if (h > 25) {
            g.rect(x + w * 0.28, top - 4, w * 0.39, 4, c)
            if (r.unit() > 0.4) {
                const m = x + round(w * 0.53),
                    height = r.int(7, 23)
                g.rect(m, top - height, 1, height, c)
                const blink = r.unit() > 0.64
                if (n > 1 && p.night) {
                    g.dot(m, top - height, 0xff5e66)
                    if (blink) g.animate('light', m, top - height, 1, 0xff7561)
                }
            }
        }
        const step = n > 1 ? 5 : 3
        const modern = r.unit() > 0.66
        const tint = r.one([p.gold, p.mint, p.glass, p.hot, 0xefa887])
        for (let k = top + 3; k < y - 1; k += step) {
            if (n > 0 && r.unit() > 0.78) g.span(x + 1, k - 1, w - 2, mix(c, p.dark, 0.39))
            for (let j = x + 2; j < x + w - 2; j += step) {
                if (r.unit() < 0.24) continue
                const on = r.unit() > (p.night ? 0.54 : 0.78)
                const intensity = r.unit()
                const col = on ? mix(c, tint, 0.38 + 0.45 * intensity) : mix(c, p.ink, 0.37)
                g.rect(j, k, modern ? step - 1 : step - 2, n > 1 ? 2 : 1, col)
            }
        }
        if (a.is('cyber', 'scifi') && n > 1 && r.unit() < 0.46) {
            const neon = r.one([0x61dfff, 0xf35aa1, 0xef735b, 0x94e798])
            g.rect(x + w - 2, top + 1, 1, h - 3, neon)
            g.rect(x + side, top + 4, w - side - 3, 7, neon)
            g.glow(x + w * 0.52, top + 7, w, neon, 0.29)
        }
        x += w + r.int(-2, 2)
    }
}
export function cityView(a: Artwork, base = a.horizon) {
    const { p, back: g } = a
    hills(a, 0.41)
    g.fade(0, base, W, H - base, mix(p.stone, p.dark, 0.28), p.ink)
    g.flecks(a.rng, 0, base, W, H - base, 1240, p.lit, 0.17, 6)
    skylineBand(a, g, base, 0)
    skylineBand(a, g, base, 1)
    skylineBand(a, g, base, 2, 0, 148)
    skylineBand(a, g, base, 2, W - 141)
    if (a.is('city')) landmark(a, base)
    if (a.is('observatory', 'roofgarden')) {
        const x = 202
        const h = 91
        g.poly(
            [
                [x - 6, base],
                [x - 2, base - h],
                [x + 3, base - h],
                [x + 5, base]
            ],
            p.shade
        )
        g.rect(x - 1, base - h - 27, 2, 32, p.dark)
        for (let k = 0; k < 3; k++) {
            g.rect(x - 8, base - h + 5 * k, 17, 5, p.stone)
            g.span(x - 8, base - h + 1 + 5 * k, 17, k === 1 ? p.gold : p.mint)
        }
        g.rect(x, base - h - 27, 1, 11, p.hot)
        g.animate('light', x, base - h - 27, 1, 0xff686b)
    }
    if (a.is('factory', 'harbor', 'industrial-canal')) docks(a, g, base)
}

export function cable(a: Artwork, g: Layer, x1: number, y1: number, x2: number, y2: number, drop: number, c = a.p.ink) {
    const count = max(1, round(abs(x1 - x2)))
    for (let i = 0; i <= count; i++) {
        const t = i / count
        g.dot(x1 + (x2 - x1) * t, y1 * (1 - t) + y2 * t + 4 * drop * t * (1 - t), c)
    }
}
export function powerline(a: Artwork, g: Layer, x: number, y: number, h: number) {
    const { p } = a
    g.rect(x - 2, y - h, 5, h, p.ink)
    g.rect(x + 1, y - h, 1, h, p.shade)
    for (const i of [10, 19, 32]) {
        g.rect(x - 13, y - h + i, 31, 3, p.ink)
        for (let j = -11; j < 19; j += 7) g.rect(x + j, y - h + i - 4, 2, 4, p.ink)
    }
    g.rect(x + 5, y - h + 35, 9, 17, p.dark)
    g.rect(x + 6, y - h + 36, 3, 15, p.stone)
    for (let n = 0; n < 4; n++) {
        const yy = y - h + n * 5 + 9
        cable(a, g, -2, yy - 26, x, yy, 17 + n * 4)
        cable(a, g, x, yy, W + 2, yy - 33, 34 - n * 4)
    }
}
function overpass(a: Artwork, g: Layer, y: number) {
    const { p } = a
    const base = p.dark
    g.rect(0, y, W, 11, base)
    g.span(0, y, W, p.glass)
    g.span(0, y + 9, W, p.stone)
    for (let i = 0; i < 9; i++) {
        g.rect(i * 68, y + 10, 9, 32, p.shade)
        g.rect(i * 68, y + 10, 3, 32, p.dark)
        g.poly(
            [
                [i * 68 - 6, y + 10],
                [i * 68 + 14, y + 10],
                [i * 68 + 5, y + 24]
            ],
            p.dark
        )
    }
    for (let x = 0; x < W; x += 22) {
        g.rect(x, y - 5, 1, 5, base)
        g.dot(x, y - 6, p.sun)
    }
    g.animate('car', 0, y - 4, 17, p.sun, W)
}
function streetlight(a: Artwork, g: Layer, x: number, y: number, h: number, side = 1) {
    const { p } = a
    g.rect(x, y - h, 4, h, p.dark)
    g.rect(x + 1, y - h, 1, h, p.stone)
    g.line(x, y - h, x + 21 * side, y - h - 8, p.ink, 2)
    g.line(x + 21 * side, y - h - 8, x + 33 * side, y - h - 8, p.ink, 4)
    g.line(x + 22 * side, y - h - 4, x + 33 * side, y - h - 4, p.sun)
    if (p.night || p.obscure) {
        g.glow(x + side * 27, y - h, 41, p.gold, 0.54)
        g.animate('light', x + side * 27, y - h - 4, 5, p.sun)
    }
}
export function skyline(a: Artwork) {
    const { back: g, front: f, p, rng: r, horizon: y } = a
    if (a.is('apocalypse')) return reclaimed(a)
    cityView(a)
    if (a.is('scifi')) return skyPort(a)
    if (a.is('cyber')) return neonLane(a)
    if (a.is('stadium')) return stadium(a)
    if (a.is('factory')) return refinery(a)
    if (a.is('seoul')) return riverside(a)
    if (a.is('bridge')) return redBridge(a)
    if (a.is('industrial-canal', 'harbor')) {
        if (!a.is('harbor')) overpass(a, g, y - 17)
        else freight(a, g, y + 4)
        water(a, a.is('harbor') ? y + 21 : y)
        if (a.is('harbor')) return quay(a)
        f.fade(0, 217, W, 43, p.stone, p.ink)
        rail(a, f, 185)
        post(a, f, 83, 216, 95)
        if (a.is('industrial-canal')) powerline(a, f, 397, 220, 164)
    } else if (a.is('parking', 'highway')) {
        if (a.is('highway')) return motorway(a)
        parking(a)
    } else {
        roofs(a, g, y)
        f.fade(0, 204, W, H - 204, mix(p.shade, p.stone, 0.18), p.ink)
        for (let i = 0; i < 19; i++) f.line(i * 31, 204, i * 45 - 118, 256, p.ink)
        f.flecks(r, 0, 205, W, H - 206, 340, p.stone, 0.22, 7)
        for (const j of [213, 228, 253]) {
            f.span(0, j, W, p.ink)
            f.span(0, j + 1, W, p.shade)
        }
        for (let x = 0; x < W; x += 18) {
            f.line(x, 205, x + (x - a.sunX) * 0.18, 247, p.ink, 2)
            f.span(x - 2, 205, 7, p.ink)
        }
        f.glow(a.sunX, 208, 161, p.lit, p.wet ? 0.34 : 0.18, 0.24)
        if (a.is('solar-roof')) return solarRoof(a)
        rail(a, f, 174)
        if (a.is('city')) cityDeck(a)
        if (a.is('rooftop-school')) {
            for (let x = -100; x < W + 100; x += 8) {
                f.line(x, 174, x + 47, 91, p.shade)
                f.line(x, 174, x - 47, 91, p.shade)
            }
            f.rect(0, 88, W, 3, p.dark)
            for (let x = 0; x < W; x += 86) f.rect(x, 86, 4, 123, p.dark)
        }
        if (a.is('roofgarden')) rooftopGarden(a)
        if (a.is('observatory')) telescope(a)
    }
}

function asphalt(a: Artwork, g: Layer, wet: boolean) {
    const { p, view: t, rng: r } = a
    const close = a.is('alley', 'night-market', 'lantern-alley', 'laundry-lane')
    const scale = close ? 1.91 : 2.58
    const width = (H - t.y) * scale
    const glitter = wet ? 0.37 : 0.091
    // Receding patches, worn wheel marks and ragged reflections. Sample
    // upright strips of the actual shops rather than mirroring the sky.
    for (let v = t.y + 3; v < H; v++) {
        const s = (v - t.y) / (H - t.y)
        const lane = width * s
        const k = t.depth(s)
        for (let x = max(1, round(t.x - lane)); x < min(W, t.x + lane);) {
            const side = (x - t.x) / lane
            const power = abs(side)
            const run = r.int(1, 2 + round(s * 6))
            const source = g.at(x, max(0, t.y + (v - t.y) * (power * 0.81) - r.int(0, 47)))
            const step = power > 0.67 ? power * 0.17 : 0
            const rut = abs(power - 0.45) < 0.056 ? 0.06 : 0
            const c = mix(g.at(x, v), p.ink, 0.1 + step + rut)
            const flicker = sin(k * 0.31 + side * 0.32) * 0.3
            const col = mix(c, source || p.air, r.unit() * glitter * (0.67 + power * 0.6 + flicker))
            g.span(x, v, min(run, t.x + lane - x), col)
            x += run
        }
    }
    if (!close && !a.is('tram-tracks', 'street')) {
        for (let z = 0; z > -640; z -= 34) {
            const near = t.scale(z),
                far = t.scale(z - 21)
            g.poly(t.plane(t.x - 1.3, t.x + 1.3, t.base, far, near), mix(p.stone, p.lit, 0.46))
        }
    }
    for (let i = 0; i < 9; i++) {
        let y = r.int(166, 255)
        const lane = (y - t.y) * scale
        let x = t.x + r.int(-round(lane * 0.7), round(lane * 0.7))
        for (let k = 0; k < 10; k++) {
            const u = x + r.int(-3, 7),
                v = y + r.int(-1, 2)
            g.line(x, y, u, v, mix(g.at(x, y), p.ink, 0.31))
            x = u
            y = v
        }
    }
    if (close) {
        const x = t.x + 26,
            y = 211
        g.oval(x, y, 27, 7, p.ink)
        g.oval(x, y - 1, 25, 6, p.stone)
        g.oval(x, y - 1, 23, 5, mix(p.stone, p.dark, 0.84))
        for (let i = -3; i <= 3; i++) g.span(x - 16 + abs(i), y - 1 + i, 29 - abs(i), i % 2 ? p.dark : p.shade)
        for (const d of [-1, 1]) {
            const c = d < 0 ? 0x67d9dc : 0xf95a7d
            g.glow(t.x + d * 126, 225, 118, c, 0.17, 0.32)
            for (let i = 0; i < 145; i++) {
                const y = r.int(188, H),
                    u = t.x + d * r.int(54, 179)
                g.span(u, y, r.int(1, 12), mix(g.at(u, y), c, r.unit() * 0.31))
            }
        }
    }
    g.glow(t.x, t.y, 82, p.fog, p.night ? 0.15 : 0.29, 0.63)
}
export function street(a: Artwork) {
    const { back: g, p, rng: r, front: f, horizon: y } = a
    if (a.is('station')) return seasideStation(a)
    if (a.is('metro')) return subway(a)
    const transit = a.is('airport', 'bus-stop')
    if (a.is('suburb')) {
        cityView(a, 137)
        return residential(a)
    }
    cityView(a)
    if (a.is('crosswalk')) return intersection(a)
    if (a.is('warehouse')) return freightHall(a)
    if (a.is('mall')) return department(a)
    const isStore = a.is('police', 'convenience', 'bakery', 'record-shop', 'flower-shop')
    const close = a.is('alley', 'lantern-alley', 'night-market', 'laundry-lane')
    const view = (a.view = new View(close ? 238 : 264, 135, 183))
    const mid = transit || isStore || a.is('school') ? y : view.y
    g.fade(0, mid, W, H - mid, p.stone, p.ink)
    const wet = p.wet || a.is('night-market', 'alley')
    for (const side of [1, -1]) {
        if (!transit && !isStore && !a.is('school')) vanishing(a, g, side)
    }
    if (!isStore && !transit && !a.is('school')) asphalt(a, g, wet)
    for (let j = 0; j < 1200; j++) {
        const x = r.int(0, W - 1),
            v = r.int(mid, H)
        const c = wet ? g.at(x, max(0, mid - (v - mid) * 1.24)) : p.stone
        if (v > 214 || abs(x - 256) < (v - mid) * 1.3) {
            g.span(x, v, r.int(1, wet ? 13 : 4), mix(g.at(x, v), c, r.unit() * (wet ? 0.64 : 0.3)))
        }
    }
    if (a.is('railroad')) return levelCrossing(a)
    if (isStore) {
        mainStreet(a, g)
        powerline(a, f, 58, 224, 182)
        if (a.is('police')) coupe(a, f, 220, 223, 0.484, true)
    } else if (transit) {
        a.indoor = a.is('airport')
        if (a.is('bus-stop')) {
            shelter(a)
            broadleaf(a, f, 62, 189, 150)
            hedge(a, f, 190, 390, W, 21)
        } else terminal(a)
    } else {
        if (a.is('market', 'night-market', 'lantern-alley')) {
            stalls(a, g)
            cable(a, f, 0, 26, W, 14, 52)
            for (let j = 0; j < 16; j++) {
                const x = 12 + j * 33,
                    t = x / W,
                    v = round(24 - 11 * t + 208 * t * (1 - t))
                f.line(x, v, x, v + 11, p.dark)
                f.oval(x, v + 16, 6, 8, 0xe5644c)
                f.rect(x - 4, v + 11, 8, 11, p.hot)
                f.glow(x, v + 16, 22, p.gold, 0.52)
                f.animate('light', x, v + 16, 3, p.gold)
            }
        } else if (a.is('tram-tracks')) {
            streetcar(a)
        } else if (a.is('school')) {
            return campus(a, g)
        } else if (a.is('street')) {
            boulevard(a)
        } else if (a.is('laundry-lane')) {
            cable(a, f, 103, 47, 380, 34, 27)
            for (let k = 0; k < 8; k++) {
                const x = 126 + k * 32,
                    q = (x - 103) / 277,
                    y = 47 * (1 - q) + 34 * q + 108 * q * (1 - q)
                f.animate(
                    'cloth',
                    x,
                    y,
                    k % 3 === 1 ? 38 : k % 3 === 2 ? 28 : 32,
                    r.one([p.lit, 0xc68b7f, 0x77afb8, 0x8b9ec5, 0xe7c794]),
                    k % 3
                )
            }
        }
        powerline(a, f, 84, 213, 193)
        streetlight(a, f, 413, 229, 108, -1)
        hedge(a, f, 249, -5, 89, 25)
        hedge(a, f, 249, 440, 531, 25)
    }
}
