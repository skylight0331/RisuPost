import { ringLights } from './outland'
import { shuttle } from './orbitCity'
import { helix } from './facility'
import { runeWheel } from './undercroft'
import { cruise, blades } from './driver'
import { orbit, formula } from './armillary'
import {
    Artwork,
    Layer,
    W,
    H,
    abs,
    sin,
    cos,
    PI,
    floor,
    round,
    max,
    min,
    clip,
    mix,
    Random,
    type Motion,
    type Point
} from './paints'
import { starburst } from './festival'
import { shoppers } from './atrium'
import { streetCycle } from './intersection'
import { laneCat } from './residential'
import { skyTrain, lift } from './skyPort'
import { koi } from './neonLane'
import { fanRotor } from './powerRoof'
import { bus } from './cityBus'
import { carriages, crossingGate, screenDoors } from './train'
import { traffic } from './vehicles'
import { atmosphere } from './weather'

export const cycle = (t: number, period = 1) => t - period * floor(t / period)
function passing(a: Artwork, g: Layer, m: Motion, t: number, still: boolean) {
    const { p } = a,
        { size: s, color: c, y } = m
    if (m.kind === 'car') {
        const d = 1
        const speed = s < 28 ? 47 : 86
        const count = s < 26 ? 4 : 1
        for (let j = 0; j < count; j++) {
            if (still && count === 1) continue
            const dx = cycle(t * speed + 263 * j, 875)
            const x = round(d > 0 ? dx - 56 : W + 56 - dx)
            if (x + s < 0 || x - s > W) continue
            const color = j % 2 === 0 ? mix(c, p.stone, 0.54) : mix(0x964146, p.stone, 0.46)
            const h = s * 0.37
            g.oval(x, y + 1, s * 0.55, 2, p.ink)
            g.rect(x - s * 0.47, y - h * 0.52, s * 0.94, h * 0.53, color)
            g.poly(
                [
                    [x - s * 0.32, y - h * 0.47],
                    [x - s * 0.17, y - h],
                    [x + s * 0.18, y - h],
                    [x + s * 0.35, y - h * 0.47]
                ],
                color
            )
            g.rect(x - s * 0.16, y - h + 1, s * 0.34, h * 0.36, p.ink)
            g.rect(x, y - h + 1, 1, h * 0.37, color)
            g.span(x - s * 0.42, y - h * 0.51, s * 0.79, p.glass)
            for (const k of [-1, 1]) {
                g.oval(x + k * s * 0.31, y - 1, s * 0.074, s * 0.074, p.ink)
                g.rect(
                    x + k * s * 0.43 - 1,
                    y - h * 0.38,
                    max(1, s * 0.064),
                    max(1, h * 0.16),
                    k === d ? p.sun : 0xff5342
                )
                if (p.night) g.glow(x + k * s * 0.44, y - h * 0.32, h * 0.72, k === d ? c : 0xff5358, 0.38, 0.56)
            }
            if (p.night && s > 28) g.glow(x + d * s * 0.68, y + 3, s * 0.48, p.sun, 0.26, 0.17)
        }
        return
    }
    carriages(a, g, m, t, still)
}

function waterMotion(a: Artwork, g: Layer, m: Motion, t: number, r: Random) {
    const { p } = a,
        { x, y, color: c, size: s } = m
    const source = a.surface
    if (!source) return
    const shine = p.obscure ? 0.28 : 0.6
    // Read from the unmodified water plane. Piers, rocks and tree trunks
    // which were drawn later can never be warped by a passing wave.
    for (let i = 0; i < s * 5; i++) {
        const depth = r.unit(),
            v = round(depth * (s - 1)),
            row = v * W
        const freq = 1.2 + r.unit() * 0.7
        const wave = t * freq + v * 0.16
        const u = round(r.int(0, W - 1) + sin(wave) * 4 * depth)
        const n = r.int(2, 6 + round(depth * 7))
        const d = round(sin(wave + i * 0.7) * (2 + depth * 6))
        const pulse = sin(wave + u * 0.07) * 0.5 + 0.5
        const strength = abs(x - u) < 7 + depth * 28 ? shine : pulse * 0.22
        for (let k = 0; k < n; k++) {
            const col = u + k
            if (col < 0 || col >= W) continue
            const p0 = row + col,
                loc = p0 + y * W
            if (a.back.pixels[loc] !== source[p0]) continue
            const shade = source[row + clip(col + d, 0, W - 1)]
            g.dot(loc % W, floor(loc / W), mix(shade || p.dark, i % 4 ? c : p.glass, strength * pulse))
        }
    }
}

function details(a: Artwork, g: Layer, m: Motion, t: number, still: boolean, seed: number) {
    const { p } = a
    const { kind, x, y, size: s, color: c, extent: n } = m
    const phase = seed * 0.287
    const r = new Random(seed)
    switch (kind) {
        case 'breaker': {
            for (let i = 0; i < s; i += 2) {
                const base = y + 13 * (sin(i / 69) + cos(i / 37) * 0.5) + sin(i / 13) * 1.67
                for (let j = 0; j < 2; j++) {
                    const q = cycle(t * 0.22 - j * 0.48 + 0.12 * sin(i / 44)),
                        v = base - 15 + 17 * q + sin(i * 0.38 + t) * 0.73
                    const weight = 0.43 + sin(PI * q) * 0.63
                    if (r.unit() > 0.21)
                        g.line(i, v, i + 2, v + cos(i / 9) * 0.52, mix(p.air, c, sin(PI * q) * 0.77), weight)
                }
            }
            break
        }
        case 'pool-light': {
            for (let j = 0; j < s; j++) {
                const u = x + r.int(-96, 86),
                    v = y + 2 + r.int(0, n - 3)
                if (u < 319 - (v - y) * 1.49 || (u > 390 && v > 191)) continue
                const wave = sin(t * 1.92 + u * 0.11 + v * 0.22)
                if (wave < 0) continue
                g.line(u + wave * 3, v, u + wave * 8 + 1, v + cos(u * 0.4), mix(c, p.sun, wave * 0.48), 0.61)
            }
            break
        }
        case 'water':
            waterMotion(a, g, m, t, r)
            break
        case 'orbiter':
            return shuttle(g, t)
        case 'satellite': {
            const u = x + 39 * cos(t * 0.31),
                v = y + 19 * sin(t * 0.31) - 13 * cos(t * 0.31)
            g.oval(u, v, 1.98, 1.98, 0xffbc65)
            g.oval(u, v, 1.19, 1.18, c)
            g.glow(u, v, 6, 0xffbc65, 0.43)
            break
        }
        case 'gravity':
            return ringLights(g, x, y, t)
        case 'radar': {
            const q = t * 0.98 + phase
            for (let j = 0; j < 10; j++) {
                const a = q - j * 0.04
                g.line(x, y, x + s * cos(a), y + s * sin(a), mix(c, 0x254341, 0.19 + 0.077 * j), 0.74)
            }
            g.oval(x + s * 0.51, y - s * 0.38, 0.96, 1.14, c)
            break
        }
        case 'helix':
            return helix(g, x, y, s, c, n, t)
        case 'runes':
            return runeWheel(g, x, y, s, c, t)
        case 'cruise':
            return cruise(a, g, t)
        case 'wiper':
            return blades(g, t, p.wet || p.cold)
        case 'dial': {
            const q = n + 0.13 * sin(t * 0.44 + n) + 0.02 * sin(t * 1.54)
            g.line(x - cos(q) * 4, y - sin(q) * 4, x + cos(q) * s, y + sin(q) * s, c, 1.19)
            g.oval(x, y, 2.73, 2.73, 0x43434e)
            g.oval(x - 0.73, y - 0.73, 1.13, 1.13, p.glass)
            break
        }
        case 'iv': {
            const step = cycle(t * 0.76)
            g.oval(x, y + s * step * step, 0.8, step < 0.82 ? 1.15 : 0.71, c)
            g.oval(x, y + s, 1.34, 0.72, c)
            break
        }
        case 'roulette': {
            const q = -t * 0.82 + phase
            const u = x + cos(q) * s,
                v = y + sin(q) * s * n
            g.oval(u, v, 2.66, 1.44, 0x3b1b21)
            g.oval(u, v - 1.3, 1.74, 1.74, c)
            g.oval(u - 0.61, v - 2, 0.7, 0.73, 0xffffff)
            break
        }
        case 'deck': {
            const q = t * 1.42 + phase
            g.oval(x + cos(q) * s, y + sin(q) * 0.4 * s, 1.27, 0.6, c)
            break
        }
        case 'spotlight': {
            const u = x + s * (0.86 + 0.46 * sin(t * 0.44 + phase))
            for (let i = 0; i < 28; i++) {
                const f = (i + 0.5) / 28
                g.glow(x + (u - x) * f, y + 116 * f, 6 + f * 11, c, 0.083, 0.74)
            }
            g.glow(u, y + 116, 21, c, 0.43, 0.29)
            break
        }
        case 'fanwheel':
            g.oval(x, y, s, s, 0x18192f)
            for (let i = 0; i < 7; i++) {
                const q = t * 2.9 + (i * PI) / 3.5
                g.poly(
                    [
                        [x, y],
                        [x + s * cos(q), y + s * sin(q)],
                        [x + 0.96 * s * cos(q + 0.41), y + 0.96 * s * sin(q + 0.41)],
                        [x + 0.65 * s * cos(q + 0.64), y + 0.65 * s * sin(q + 0.64)]
                    ],
                    mix(c, p.ink, 0.28 + 0.09 * sin(t * 0.42 + i))
                )
            }
            g.oval(x, y, s * 0.32, s * 0.32, 0x343559)
            g.oval(x, y, s * 0.17, s * 0.17, p.ink)
            break
        case 'meters': {
            const w = s / n
            for (let i = 0; i < n; i++) {
                const h = 0.67 + 0.32 * sin(t * 2.37 + i) + 0.21 * cos(t * 6.4 + i * 0.82)
                for (let k = 0; k < min(4, round(3.7 * h)); k++) {
                    g.rect(x + (i + 0.296) * w, y - k * 0.88, w * 0.43, 0.63, k === 3 ? p.gold : c)
                }
            }
            break
        }
        case 'orrery':
            return orbit(g, x, y, s, t, p.ink)
        case 'formula':
            return formula(g, x, y, s, t, c, p.ink)
        case 'brew': {
            for (let i = 0; i < 11; i++) {
                const f = cycle(t * (0.43 + (i % 4) * 0.066) + i * 0.091 + phase)
                const u = x + sin(7 * i + f * 0.75) * s * 0.78 + 5 * f * sin(t * 2.5 + i)
                const v = y - 60 * f * f + cos(i * 1.49) * s * 0.16
                const size = (1.46 + (i % 4) * 0.52) * (1 - f ** 4)
                const hue = mix(c, 0xecffc9, 0.56 * (1 - f))
                if (f < 0.82) {
                    g.ring(u, v, size, hue, 0.56)
                    g.oval(u - size * 0.42, v - size * 0.46, size * 0.36, size * 0.32, 0xecffd8)
                } else if (f < 0.94) {
                    const n = (f - 0.82) * 23
                    for (const d of [-1, 1]) {
                        g.shade(u + d * n, v, 0xffface, 1 - n * 0.35)
                        g.shade(u, v - d * n, 0xedfad2, 1 - n * 0.35)
                    }
                }
            }
            g.glow(x, y - 9, s * 1.9, c, 0.12 + 0.07 * sin(2.3 * t), 0.68)
            break
        }
        case 'agitator': {
            for (let i = 0; i < 3; i++) {
                const th = t * 0.67 + (i * PI * 2) / 3
                const u = x + cos(th) * s * 0.95,
                    v = y + sin(th) * s * 0.19
                g.line(x, y - 3, u, v - 3, p.ink, 2.8)
                g.line(x, y - 3, u, v - 3, c, 1.5)
                g.line(u, v - 3, u, v, 0xb56236, 1.84)
                g.line(u - 3, v, u + 4, v - 0.4, p.dark, 1.43)
                g.line(u - 3, v, u + 3, v - 0.4, c, 0.59)
            }
            g.oval(x, y - 3, 4.5, 2.86, 0x843c2f)
            g.oval(x, y - 4, 4, 1.84, c)
            g.oval(x - 1, y - 4.6, 1.6, 0.7, p.sun)
            break
        }
        case 'light': {
            const pulse = 0.5 + 0.5 * sin(t * (s <= 1 ? 2.8 : 2.15) + phase)
            if (s <= 1) {
                if (pulse > 0.84) g.glow(x, y, 4, c, 0.55)
                else g.shade(x, y, p.dark, 0.68)
            } else {
                g.glow(x, y, s * 2.3, c, 0.07 + pulse * 0.21)
                g.glow(x, y, s * 0.85, p.sun, pulse * 0.21)
            }
            break
        }
        case 'sign': {
            const k = cycle(t * 0.25 + phase)
            g.glow(
                x + s * 0.5,
                y + n * 0.5,
                max(6, min(18, s)),
                c,
                0.09 + 0.12 * sin(t * 0.8 + phase) ** 2,
                min(2.5, n / s)
            )
            if (k > 0.72) {
                const yy = y + round((n * (k - 0.72)) / 0.28)
                for (let j = 1; j < s - 1; j++) g.shade(x + j, yy, c, 0.23)
            }
            break
        }
        case 'star':
            if (a.sky?.[y * W + x] !== a.back.pixels[y * W + x]) break
            if (sin(t * 1.7 + phase) > 0.48) {
                const k = (sin(t * 1.7 + phase) - 0.48) * 1.72
                g.shade(x, y, p.sun, k)
                if (s > 1)
                    for (let j = -1; j < 2; j++) {
                        g.shade(x + j, y, c, k * 0.61)
                        g.shade(x, y + j, c, k * 0.61)
                    }
            } else g.shade(x, y, p.sky, 0.27)
            break
        case 'cloud':
            for (let i = 0; i < 14; i++) {
                const u = floor(cycle(t * (1.2 + i * 0.08) + i * 61, W + 139)) - 110
                const v = 14 + i * 5 + round(6 * sin(i * 68))
                const w = 16 + i * 5
                for (let k = 0; k < w; k++) {
                    const off = v * W + u + k
                    if (a.back.pixels[off] === a.sky?.[off]) g.shade(u + k, v, c, 0.14 * sin((PI * k) / w))
                }
            }
            break
        case 'bird':
            for (let i = 0; i < s; i++) {
                const u = round(cycle(x + 15 * t - 11 * i, W + 160)) - 42
                const v = round(y + sin(t * 0.8 + i * 0.2) * 4 + (i % 2 ? -1 : 1) * 4 * i)
                const flap = sin(t * 4.6 - i * 2) * 1.55
                if (u >= 0 && u < W && v >= 0 && v < H && a.sky?.[u + v * W] === a.back.pixels[u + v * W]) {
                    const spread = (i % 3 === 1 ? 0.74 : 1) * (1 - 0.18 * abs(flap))
                    const elbow = v - 0.86 - flap * 0.57
                    g.path(
                        [
                            [u - 3.72 * spread, v - 0.3 - flap],
                            [u - 1.91 * spread, elbow],
                            [u, v],
                            [u + 2 * spread, elbow - 0.2],
                            [u + 3.41 * spread, v - 0.46 - flap]
                        ],
                        c,
                        0.57
                    )
                    g.line(u - 0.57, v - 0.16, u + 0.84, v + 0.24, c, 0.59)
                }
            }
            break
        case 'sparkle':
            return starburst(g, t)
        case 'escalator':
            return shoppers(a, g, t)
        case 'pedestrians':
            return streetCycle(a, g, t)
        case 'cat':
            return laneCat(a, g, x, y, t)
        case 'skytrain':
            return skyTrain(a, g, t)
        case 'lift':
            return lift(a, g, t, still)
        case 'holo':
            return koi(g, x, y, s, c, t)
        case 'rotor':
            return fanRotor(g, x, y, s, t, p.stone, p.ink)
        case 'riverjet': {
            const hues = [0xf36a98, 0xee9179, 0xffdc78, 0x79e6ba, 0x47cafe, 0x8c9efa, 0xd77ce8]
            for (let j = 0; j < 63; j++) {
                const u = j * 8.44 - 10
                if (g.outside(u, 24)) continue
                const wave = 0.5 + 0.5 * sin(t * 0.58 + j * 0.28)
                const d = 16 + 16 * wave + 4 * sin(t * 1.3 + 0.18 * j),
                    reach = 13 + d * 0.42 + sin(t * 0.9 + j * 0.51) * 0.76
                const v = cycle(j * 0.168 + t * 0.38, hues.length)
                const tone = mix(hues[floor(v)], hues[(floor(v) + 1) % hues.length], v - floor(v))
                const color = mix(p.glass, tone, p.night ? 0.93 : 0.26)
                const edge = mix(p.dark, color, p.night ? 0.63 : 0.5)
                const v0 = y + 5
                for (let k = 0; k < 13; k++) {
                    const start = (k + cycle(t * 1.6 + j * 0.71)) / 13,
                        b = min(1, start + 0.083)
                    const h = (z: number) => v0 + 34 * z * z - 2.5 * d * z * (1 - z)
                    const width = 0.32 + start * 0.79
                    const x1 = u + reach * start,
                        y1 = h(start),
                        x2 = u + reach * b,
                        y2 = h(b)
                    g.line(x1, y1, x2, y2, edge, width + 0.27)
                    g.line(x1, y1, x2, y2, mix(edge, color, 0.41 + r.unit() * 0.58), width * 0.61)
                    if (k > 3) {
                        const drift = (1.2 + start * 2.38) * sin(k * 27 + j + t * 2.1)
                        g.line(x1 + drift, y1, x1 + drift + 0.74, y1 + (y2 - y1) * 0.88, edge, 0.29)
                        g.rect(x2 + drift * 0.42, y2, 0.36, 0.75, color)
                        g.rect(x1 + drift * 1.42, y1 + 0.88, 0.55, 0.46, color)
                    }
                }
                if (p.night) {
                    g.glow(u + 6, v0 - 3, 12, tone, 0.48)
                    g.glow(u + reach, v0 + 35, 9, tone, 0.67, 1.54)
                }
                for (let k = 0; k < 5; k++) {
                    const dx = cos(j + 12 * k + t) * 3
                    g.oval(u + reach + dx * 1.43, v0 + 33 - r.unit() * 2.87, 0.67, 0.57, color)
                    g.rect(u + reach + dx * 1.57, v0 + 28 + r.unit() * 6, 0.47, 0.84, color)
                    g.rect(u + reach + dx, v0 + 34 + k * 1.6, 2.82 + r.unit() * 4, 0.39, edge)
                }
            }
            break
        }
        case 'jet': {
            const h = n === 16 ? 27 : n === 32 ? 12 : 7
            for (let i = 0; i < 22; i++) {
                const k = cycle(r.unit() + t * (0.71 + 9 / n))
                const dx = s * k
                const height = n * k * k - 1.8 * h * k * (1 - k)
                const splash = k * k * (r.unit() - 0.5) * 7
                g.oval(x + dx + splash, y + height + 0.53 * sin(i + t * 3), 0.32, 0.47, i % 2 ? c : p.sun)
                const q = cycle(t * 0.94 + i * 0.33)
                if (i % 3 === 0)
                    g.line(
                        x + s - 7 * q,
                        y + n + 1 + q * 2,
                        x + s + 7 * q,
                        y + n + 1 + q * 2,
                        mix(p.glass, p.air, q),
                        0.41
                    )
            }
            break
        }
        case 'ejecta': {
            const flicker = sin(t * 3.1) + 0.36 * cos(t * 6.4)
            g.glow(x, y - 7, s * 1.34, c, 0.24 + 0.08 * flicker, 0.84)
            for (let j = 0; j < s; j++) {
                const q = cycle(t * (0.41 + r.unit() * 0.64) + r.unit())
                const start = x + 16 * r.unit() - 8,
                    dx = (r.unit() - 0.5) * 92
                const h = 7 + r.unit() ** 2 * 29
                const u = start + dx * q,
                    v = y - 4 * q * (1 - q) * h + q * 4
                const prev = max(0, q - 0.043)
                const tone = q > 0.66 ? 0xe55122 : j % 2 ? 0xffdd6a : c
                g.line(start + dx * prev, y - 4 * prev * (1 - prev) * h + prev * 4, u, v, tone, 0.34 + 0.89 * r.unit())
                if (j % 3 === 0) g.glow(u, v, 5, 0xff5228, 0.52)
            }
            break
        }
        case 'sandrift': {
            const rate = a.scene.weather === 'sand' || a.scene.weather === 'wind' ? 1.34 : 0.54
            for (let j = 0; j < s; j++) {
                const q = cycle(t * rate * (0.52 + 0.67 * r.unit()) + r.unit())
                const w = r.unit() * n
                const u = x + w + q * (17 + 32 * r.unit())
                const v = y + w * 0.49 - (0.52 + r.unit()) * 9 * q + sin(t * 2 + phase + j) + r.int(-3, 3)
                const peak = sin(PI * q)
                for (let i = 0; i < 2 + peak * 5; i++) g.shade(u + i, v - 0.069 * i, c, 0.12 * peak)
            }
            break
        }
        case 'leaf': {
            const wind = a.scene.weather === 'storm' || a.scene.weather === 'wind' ? 1.9 : 0.63
            for (let j = 0; j < s; j++) {
                const rate = r.unit() * 9 + 6
                const spin = r.unit() * 2.8 + t * (1.3 + rate * 0.087) + j
                const v = cycle(t * rate + 381 * r.unit(), H + 48) - 18
                const u = x + cycle(r.unit() * n + t * 9 * wind, n) - n * 0.5 + sin(j * 3.4 + t * 0.8) * 12
                const tone = mix(c, r.one([p.hot, p.gold, p.ink]), 0.23 + 0.43 * r.unit())
                const w = (0.83 + r.unit() * 1.8) * sin(spin),
                    h = 0.64 + cos(spin * 0.72)
                g.poly(
                    [
                        [u - w, v],
                        [u - 0.72 * w, v - h],
                        [u, v - 0.32 * h],
                        [u + w, v - h * 0.87],
                        [u + 0.31 * w, v + 0.41 * h],
                        [u, v + 0.84 * h]
                    ],
                    tone
                )
                g.line(u - w * 0.18, v + 0.4 * h, u + w * 0.79, v - h * 0.16, mix(tone, p.hot, 0.5), 0.39)
            }
            break
        }
        case 'wind':
            for (let j = 0; j < 43; j++) {
                const u = round(x + r.int(-s, s)),
                    v = round(y + r.int(-s * 0.39, s * 0.53))
                const motion = sin(0.9 * t + v * 0.16 + phase)
                if (motion > 0.42) g.shade(u + round(motion * 2), v, c, 0.35 * motion)
            }
            break
        case 'flag':
            for (let j = 0; j < s; j++) {
                const v = y + sin(t * 3 - (j / s) * 6.3 + phase) * j * 0.139
                const h = s * 0.47 * (1 - (j / s) * 0.29)
                g.rect(x + j, v, 1, h, mix(c, p.shade, 0.17 + 0.14 * sin(t * 3 - (j / s) * 6.3)))
                g.dot(x + j, v, p.sun)
                if (j > s * 0.32 && j < s * 0.62) g.rect(x + j, v + h * 0.42, 1, h * 0.32, p.hot)
            }
            break
        case 'wheel':
        case 'windmill': {
            const wheel = kind === 'wheel'
            const count = wheel ? 16 : n,
                speed = wheel ? 0.081 : n === 3 ? 0.87 : 0.52
            for (let i = 0; i < count; i++) {
                const angle = t * speed + ((2 * i) / count + 0.16) * PI
                const dx = cos(angle),
                    dy = sin(angle),
                    u = x + s * dx,
                    v = y + s * dy
                if (wheel) {
                    const at = (b: number, length: number): [number, number] => [
                        x + cos(b) * length,
                        y + sin(b) * length
                    ]
                    const next = angle + (PI * 2) / count
                    const palette = [0xcb3359, 0xf6a431, 0x2baca7, 0x536bb9]
                    const body = mix(palette[i % 4], p.shade, p.night ? 0.23 : 0.06)
                    const lit = p.night ? p.sun : p.glass
                    g.line(...at(angle - 0.69, 9), u, v, p.stone, 0.69)
                    g.line(...at(angle + 0.69, 9), u, v, p.shade, 0.58)
                    for (let j = 0; j < 5; j++) {
                        const a = angle + ((next - angle) * j) / 5,
                            b = a + (next - angle) / 5
                        g.line(...at(a, s - 4.3), ...at(b, s + 4), p.stone, 0.69)
                        g.line(...at(a, s + 4), ...at(b, s - 4.3), p.shade, 0.69)
                        g.oval(...at(b, s + 0.27), 0.82, 0.82, (i + j) % 2 ? lit : c)
                    }
                    g.line(u, v, u, v + 3.97, p.ink, 1.49)
                    g.oval(u, v, 1.37, 1.37, lit)
                    g.oval(u, v + 9, 6.76, 6.21, p.ink)
                    g.rect(u - 6, v + 5, 12, 7.3, p.ink)
                    g.oval(u, v + 9, 5.94, 5.31, body)
                    g.rect(u - 5.3, v + 5.4, 10.56, 5.4, lit)
                    g.rect(u - 3.4, v + 5.4, 0.61, 5.42, p.dark)
                    g.rect(u + 0.5, v + 5.4, 0.67, 5.42, p.dark)
                    g.line(u - 5.4, v + 5.19, u + 5.1, v + 5.19, mix(body, p.hot, 0.67), 0.84)
                    g.line(u - 5.4, v + 11.06, u + 5.11, v + 11.06, mix(body, p.dark, 0.46), 0.73)
                    g.line(u - 2, v + 13.4, u + 2.23, v + 13.4, p.lit, 0.41)
                    if (i % 4 !== 0) {
                        g.oval(u + 2, v + 8, 1.01, 1.12, p.shade)
                        g.oval(u + 2, v + 10.1, 1.61, 0.76, p.dark)
                    }
                    if (p.night) g.glow(u, v + 5, 13, c, 0.36)
                } else {
                    const point = (l: number, w: number): [number, number] => [
                        x + dx * s * l - dy * s * w,
                        y + dy * s * l + dx * s * w
                    ]
                    if (n === 3) {
                        const shade = mix(p.stone, c, 0.57)
                        g.poly(
                            [
                                point(0.02, -0.016),
                                point(0.19, -0.037),
                                point(0.34, -0.046),
                                point(0.82, -0.019),
                                point(1, -0.013),
                                point(1, 0),
                                point(0.79, 0.019),
                                point(0.27, 0.044),
                                point(0.02, 0.009)
                            ],
                            shade
                        )
                        g.poly(
                            [
                                point(0.02, -0.014),
                                point(0.28, -0.04),
                                point(0.98, -0.013),
                                point(0.74, 0.011),
                                point(0.23, 0.014)
                            ],
                            c
                        )
                        g.line(...point(0.02, 0), ...point(0.21, -0.022), c, max(1, s * 0.029))
                        g.line(
                            ...point(0.88, -0.002),
                            ...point(0.93, -0.002),
                            mix(p.hot, p.ink, 0.26),
                            max(0.49, s * 0.032)
                        )
                    } else {
                        const wood = mix(p.dark, 0x61342a, p.light * 0.65)
                        const cloth = mix(c, p.glass, 0.31)
                        g.poly([point(0.29, 0.047), point(0.3, 0.143), point(0.96, 0.153), point(0.96, 0.046)], cloth)
                        g.line(x, y, u, v, p.ink, max(1.13, s * 0.05))
                        g.line(x, y, u, v, wood, max(0.83, s * 0.036))
                        g.line(...point(0.08, -0.004), ...point(1, -0.004), p.stone, max(0.44, s * 0.013))
                        for (const b of [0.05, 0.102, 0.158])
                            g.line(...point(0.28, b), ...point(0.97, b), wood, max(0.39, s * 0.011))
                        for (let j = 0; j <= 12; j++) {
                            const t = 0.28 + j * 0.057
                            g.line(...point(t, -0.039), ...point(t, 0.17), wood, max(0.46, s * 0.013))
                        }
                    }
                }
            }
            const hub = wheel ? 7 : n === 3 ? max(1.41, s * 0.064) : max(1.77, s * 0.086)
            g.oval(x, y, hub, hub, n === 3 ? p.stone : p.dark)
            g.oval(x - 0.25, y - 0.25, hub * 0.69, hub * 0.69, n === 3 ? c : p.lit)
            g.oval(x - 0.36, y - 0.44, hub * 0.41, hub * 0.41, n === 3 ? p.glass : wheel ? p.sun : p.shade)
            if (n === 4) g.oval(x, y, hub * 0.19, hub * 0.19, p.gold)
            break
        }
        case 'fire': {
            // Independent tongues share one bed of coals. A narrow core
            // follows the changing outline instead of scaling a single oval.
            const flicker = 0.87 + 0.1 * sin(t * 7 + phase) + 0.05 * sin(t * 12.4 + x)
            const ember = mix(c, 0xfa3212, 0.71),
                gold = mix(p.gold, 0xffd44f, 0.77)
            // A tongue bends with the local updraft. Hot centres share the same
            // spine as their red rims, narrowing farther from the fuel.
            for (const i of [-3, 3, -2, 2, -1, 1, 0]) {
                const local = phase + i * 1.88
                const offset = i * 0.103 + 0.024 * sin(local * 0.88 + t * 2.3)
                const center = x + s * offset,
                    base = y + s * (0.03 * sin(local * 2.3 + t * 4) - abs(offset) * 0.15)
                const wind = sin(t * 5.2 + local)
                const h = s * (0.92 - abs(offset) * 1.36) * (0.82 + 0.32 * wind + 0.14 * sin(i * 2 + t * 11))
                const w = s * (0.123 + 0.026 * cos(i + t * 6.8))
                const spine = (f: number) =>
                    center +
                    s * f * (sin(phase + t * 2.15) * 0.1 - offset * 0.31) +
                    w * (0.21 + f * 0.59) * sin(local + f * 7.7 - t * 6.1) +
                    w * f * 0.3 * sin(f * 15.11 - t * 8.6)
                const tongue = (height: number, wide: number, color: number) => {
                    const left: Point[] = [],
                        right: Point[] = []
                    const steps = s > 15 ? 10 : 5
                    for (let j = 0; j <= steps; j++) {
                        const f = j / steps,
                            z = f * height
                        const radius =
                            wide *
                            (1 - f ** 1.6) *
                            (0.74 + 0.31 * sin(f * PI * 2.1 + 0.2) + 0.18 * sin(t * 6.1 - z * 8 + local))
                        const u = spine(z),
                            v = base - h * z
                        left.push([u - radius, v])
                        right.push([u + radius, v])
                    }
                    g.poly(left.concat(right.reverse()), color)
                }
                tongue(1, w, mix(ember, gold, 0.11 + 0.21 * sin(t * 7 + i)))
                tongue(0.71, w * 0.74, gold)
                if (i % 3 !== 0 || i === 0) tongue(0.36 + 0.1 * wind, w * 0.53, 0xfff3bc)
            }
            for (let k = 0; k < 7; k++) {
                const q = cycle(t * (0.37 + 0.1 * (k % 4)) + k * 0.167 + phase)
                const u = x + sin(t * 1.6 + k) * q * s * 0.64 + cos(k * 3.61) * s * 0.42,
                    b = y - q * s * 1.71
                if (q > 0.27)
                    g.line(u, b, u + 0.16, b - 1.47 * (1 - q), mix(c, 0xff5621, q), max(0.41, (1 - q) * s * 0.072))
            }
            g.glow(x, y - s * 0.37, s * 2.38, c, 0.2 * flicker)
            g.glow(x, y - s * 0.23, s * 1.06, 0xffb33b, 0.29 * flicker)
            break
        }
        case 'steam':
        case 'vent':
        case 'haze':
            for (let i = 0; i < 6; i++) {
                const f = cycle(i / 6 + t * 0.34 + phase)
                const u = x + f * 6 + sin(t * 2 + i) * 2
                const w = (1 + f * 5) * (s / 16)
                g.glow(u, y - s * f, w, c, 0.32 * (1 - f), 1.32)
                g.shade(u, y - s * f, c, 0.44 * (1 - f))
            }
            break
        case 'beacon': {
            const dir = sin(t * 0.77),
                length = abs(dir) * s
            for (let j = 3; j < length; j += 2) {
                const v = y + sin(t * 0.26) * 0.13 * j
                g.glow(x + Math.sign(dir) * j, v, 2 + j * 0.09, c, 0.32 * (1 - j / length), 0.69)
            }
            g.glow(x, y, 24, c, 0.48)
            break
        }
        case 'bus':
            return bus(a, g, t, still)
        case 'platform':
            return screenDoors(a, g, m, t)
        case 'crossing':
            return crossingGate(a, g, m, t, still)
        case 'traffic':
            return traffic(a, g, x, y, t)
        case 'train':
        case 'car':
            passing(a, g, m, t, still)
            break
        case 'fall':
            for (let i = 0; i < s; i++) {
                const v = round(cycle(t * 68 + r.int(0, n + 24), n + 24))
                const u = r.int(x, x + s)
                const len = r.int(1, 12)
                for (let j = 0; j < len; j++) if (v + j < n) g.shade(u, y + v + j, c, 0.53)
                if (v >= n + 3) g.glow(u, y + n - 2, 4, c, 0.38, 0.64)
            }
            break
        case 'drop': {
            const f = cycle(t * 0.52 + (phase % 977) * 0.0371)
            const tick = f / 0.67
            if (tick < 1) {
                const v = y + s * tick * tick
                g.shade(x, v, c, 0.84)
                g.shade(x, v - 1, c, 0.58)
            } else if (tick < 1.21) {
                for (const d of [-1, 1]) g.shade(x + d * (tick - 1) * 21, y + s, c, 0.74)
            }
            break
        }
        case 'drip':
            for (let i = 0; i < s; i++) {
                const f = cycle(t * 1.21 + i / s)
                for (const d of [-1, 1]) {
                    const u = x + d * round(f * s),
                        v = y + 48 * f * f - 28 * f
                    g.shade(u, v, c, 0.91)
                    g.shade(u, v + 1, c, 0.47)
                }
            }
            break
        case 'cloth': {
            // Pin the top hem, rotate and offset each fold toward the free edge.
            const wind = a.scene.weather === 'wind' || a.scene.weather === 'storm' ? 3.2 : 1.17
            const pants = n === 1,
                tee = n === 2
            for (let j = 0; j < s; j++) {
                const q = j / s,
                    ripple = q * q * sin(j * 0.13 - t * wind * 2.2 + phase)
                const u = x + wind * ripple + sin(t * 1.6 + phase) * q * 1.7
                const w = tee ? (q < 0.38 ? 15 : 10) : pants ? 10 : 12
                for (let k = -w; k < w; k++) {
                    if (pants && q > 0.28 && abs(k) < 1.27 + q) continue
                    if (tee && q < 0.17 && abs(k) < 4 - q * 24) continue
                    const bend = sin((k + ripple) * 0.84 + phase) * 0.051 + sin((k + ripple) * 0.38) * 0.094
                    const dye = !tee && n === 0 && j > s - 8 && j < s - 4 ? mix(c, p.glass, 0.41) : c
                    const trim = j === s - 2 || j === 1 || k === -w || k === w - 1
                    const col = mix(dye, p.shade, trim ? 0.36 : 0.146 + bend + 0.074 * q)
                    g.rect(u + k, y + j + 0.7 * sin(k * 0.23) * q, 1, 1.15, col)
                }
            }
            for (const d of [-1, 1]) {
                g.line(x + 8 * d, y - 3, x + 8 * d + 0.66, y + 2, p.stone, 1.7)
                g.rect(x + 8 * d, y - 2, 0.61, 2.6, p.glass)
            }
            break
        }
        case 'dryer': {
            const angle = t * 0.71 + 0.48 * sin(t * 0.67 + phase) + phase
            for (let i = 0; i < 10; i++) {
                const q = i * 0.62832 + angle
                const u = x + cos(q) * s,
                    v = y + sin(q) * s
                g.line(u, v, x + cos(q + 0.17) * s, y + sin(q + 0.17) * s, c, 0.72)
                if (i % 2 === 0) g.shade(x + cos(q * 0.87) * 11, y + sin(q * 0.87) * 11, c, 0.71)
            }
            for (let i = 0; i < 3; i++) {
                const q = angle + i * 1.73
                const xx = x + cos(q) * 10.81,
                    v = y + 4 + sin(q) * 8
                g.oval(xx, v, 4.22, 3.78, mix(p.lit, p.fog, 0.24 + i * 0.25))
                g.oval(xx - 0.52, v - 0.17, 3.93, 1.82, mix(p.lit, p.fog, 0.61 + i * 0.17))
            }
            break
        }
        case 'motes': {
            for (let i = 0; i < round(s * 0.34); i++) {
                const seed0 = r.unit()
                const u = x + sin(t * 0.22 + i) * 6 + (r.unit() - 0.5) * s
                const v = y + cycle(seed0 * n + t * (1.33 + seed0), n)
                const opacity = 0.28 * (sin(t * 1.26 + i * 0.314) * 0.5 + 0.5)
                g.shade(u, v, c, opacity)
                if (i % 7 === 0) g.glow(u, v, 2.73, c, opacity * 0.61)
            }
            break
        }
        case 'second': {
            const q = ((floor(t) + 18) * PI) / 30
            g.line(x + 0.18, y + 0.18, x + s * sin(q), y - s * cos(q), c, g.fine ? 0.32 : 1)
            g.fine?.oval(x, y, 0.15, 0.15, c)
            break
        }
        case 'laser':
            g.glow(x, round(cycle(t * 21 + phase, s)), 9, c, 0.76, 1.42)
            break
        case 'fish':
        case 'distant':
        case 'planet':
        case 'clock':
            otherMotion(a, g, m, t)
            break
    }
}

function otherMotion(a: Artwork, g: Layer, m: Motion, t: number) {
    const { p } = a,
        { kind, x, y, color: c, size: s, extent: n } = m
    if (kind === 'clock') {
        const hour = {
            midnight: 0,
            predawn: 4,
            dawn: 5,
            sunrise: 6,
            morning: 8,
            noon: 12,
            afternoon: 15,
            golden: 17,
            sunset: 18,
            dusk: 19,
            blue: 20,
            night: 22
        }[a.scene.time]
        const minutes = hour * 60 + (hour === 0 || hour === 12 ? 0 : 14) + t / 60
        for (const [length, angle] of [
            [s * 0.55, (minutes * PI) / 360],
            [s * 0.87, (minutes * PI) / 30],
            [s, (floor(t) * PI) / 30]
        ])
            g.line(
                x,
                y,
                x + length * sin(angle),
                y - length * cos(angle),
                length === s ? p.hot : c,
                length > s * 0.6 ? 1 : 1.8
            )
        g.oval(x, y, 2, 2, p.gold)
    } else if (kind === 'planet') {
        const u = x + cos(t * 0.32) * s,
            v = y + sin(t * 0.32) * s * (n < 0 ? 0.29 : 0.23) - (n < 0 ? (u - x) * 0.23 : 0)
        if (n < 0 && sin(t * 0.32) < 0 && Math.hypot(u - x, v - y) < -n) return
        g.oval(u, v, n < 0 ? 1 : 3, n < 0 ? 1 : 3, c)
        g.glow(u, v, 11, c, 0.46)
    } else if (kind === 'fish') {
        const dir = n < 0 ? -1 : 1
        const radius = abs(n) || 73
        const u = round(x + dir * (cycle(t * (5 + s * 0.37) + x + 43, radius * 2) - radius)),
            v = y + sin(t * 1.3 + x) * s * 0.24
        const h = s * 0.32
        g.oval(u, v, s * 0.64, h, c)
        const dx = u - dir * s * 0.45
        g.poly(
            [
                [dx, v],
                [dx - dir * s * 0.55, v - h],
                [dx - dir * s * 0.48, v + h]
            ],
            c
        )
        if (s > 5) g.dot(u + dir * s * 0.37, v - 1, p.sun)
    } else {
        const u = round(cycle(t * (n || 9) + x, W + 2 * s) - s)
        g.oval(u, y, s, s * 0.27, c)
        g.span(u - s * 0.6, y + 1, s * 0.9, p.shade)
        if (s < 4) g.glow(u, y, 9, c, 0.26)
        g.dot(u + s * 0.8, y - 1, p.sun)
    }
}

export function animateLayer(a: Artwork, g: Layer, src: Layer, t: number, still: boolean) {
    for (let i = 0; i < src.motion.length; i++) details(a, g, src.motion[i], t, still, 4737 + (i + 1) * 19)
}

// All expensive scene geometry is baked once. Reuse the grid and pixel
// buffer on every tick, with no browser dependency in the frame generator.
export function frame(
    a: Artwork,
    t: number,
    target = new Layer(),
    strength = 1,
    still = false,
    baseFine?: Uint32Array,
    skipFront = false
) {
    if (still) t = 1.23
    const indoorEffect = ['bubbles', 'energy', 'embers', 'sparks', 'dust', 'fireflies'].includes(a.scene.weather)
    const outside = a.indoor && !indoorEffect
    const fineOnly = target.fineOnly && !!target.fine
    if (baseFine && target.fine) {
        target.fine.pixels.set(baseFine)
        animateLayer(a, target, a.front, t, still)
        if (!outside) atmosphere(a, target, t, strength, still)
        return target
    }
    if (target.fine && a.back.fine) target.fine.pixels.set(a.back.fine.pixels)
    if (!fineOnly) target.pixels.set(a.back.pixels)
    animateLayer(a, target, a.back, t, still)
    if (outside && !a.is('metro')) atmosphere(a, target, t, strength, still)
    if (!fineOnly) {
        const fg = a.front.pixels
        for (let i = 0; i < fg.length; i++) if (fg[i]) target.pixels[i] = fg[i]
    }
    if (!skipFront && a.front.fine) target.fine?.over(a.front.fine)
    animateLayer(a, target, a.front, t, still)
    if (!outside) atmosphere(a, target, t, strength, still)
    return target
}
