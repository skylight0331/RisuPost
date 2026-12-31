import { Artwork, Layer, W, sin, cos, PI, floor, round, clip, mix, Random, hash } from './paints'

const phase = (t: number, size = 1) => t - floor(t / size) * size
function precipitate(a: Artwork, g: Layer, t: number, r: Random, k: number, still: boolean) {
    const { p } = a,
        fx = a.scene.weather
    const gust = fx === 'storm' || fx === 'blizzard'
    const hail = fx === 'hail',
        ice = fx === 'snow' || fx === 'blizzard'
    const count = round((fx === 'downpour' ? 524 : gust ? 435 : ice ? 209 : fx === 'drizzle' ? 98 : 209) * k)
    const c = mix(p.glass, 0xe2f5ff, 0.74)
    const speed = fx === 'drizzle' ? 118 : gust ? 286 : 231
    const wind = gust ? 81 : fx === 'drizzle' ? 7 : 23
    const off = sin(t * 0.66) * 0.38 + 1
    for (let j = 0; j < count; j++) {
        const s = r.unit(),
            snow = ice || (fx === 'sleet' && j % 2 === 0)
        const dy = round(phase(r.int(0, 306) + t * (snow ? (gust ? 62 : 20) : speed) * (0.62 + s * 0.56), 304)) - 21
        const u = r.int(0, 542) - t * (wind * (0.43 + s * 0.81)) + (snow ? sin(j + t * 0.84) * s * 12 : 0)
        const x = round(phase(u, 549)) - 18
        const tint = ice || hail ? p.sun : c
        if (snow) {
            const opacity = (0.35 + 0.46 * s) * (p.night ? 0.84 : 1)
            g.shade(x, dy, c, opacity)
            if (s > 0.64) {
                g.shade(x + 1, dy, c, opacity * 0.7)
                g.shade(x, dy + 1, c, opacity * 0.63)
            }
            if (s > 0.92) g.glow(x, dy, 4, tint, 0.21)
        } else if (hail) {
            g.shade(x, dy, c, 0.7)
            g.shade(x - 1, dy + 1, c, 0.64)
            g.shade(x - 1, dy + 2, c, 0.36)
        } else {
            const len = round((fx === 'drizzle' ? 4 : gust ? 14 : 9) * (0.4 + s * 0.69))
            const alpha = (fx === 'drizzle' ? 0.24 : 0.4) * (0.51 + 0.69 * s)
            for (let i = 0; i < len; i++) {
                const dx = round(((i * wind) / speed) * off)
                g.shade(x - dx, dy + i, c, alpha * (0.42 + (0.58 * i) / len))
            }
        }
    }
    if (!ice) {
        const bottom = a.is('lake-pier', 'ocean', 'river', 'coast') ? 150 : 194
        for (let i = 0; i < count * 0.31; i++) {
            const x = r.int(1, W - 3),
                v = r.int(bottom, 253),
                f = phase(t * 2.38 + r.unit())
            const w = f * (3 + (v - bottom) * 0.047)
            for (let j = 0; j < 8; j++)
                g.shade(x + cos((j * PI) / 4) * w, v + sin((j * PI) / 4) * w * 0.32, c, 0.55 * (1 - f))
        }
    }
    // One soft illumination, no repeated white flashes.
    const dt = phase(t + 4, 17)
    if (fx === 'storm' && !still && dt < 1.34) {
        const intensity = sin((dt * PI) / 1.34) ** 3
        for (let j = 0; j < 14; j++) {
            const u = 326 - 5 * j + (j % 2) * 9,
                v = 5 * j
            if (a.sky?.[u + v * W] !== a.back.pixels[u + v * W]) break
            for (let d = 0; d < 5; d++) g.shade(u - d + (j % 2 ? -1 : 1) * d * 1.8, v + d, p.sun, intensity * 0.84)
        }
        g.glow(259, 12, 286, c, intensity * 0.23, 0.58)
    }
}

function celestial(a: Artwork, g: Layer, t: number, r: Random, k: number) {
    const { p } = a,
        fx = a.scene.weather
    const skyDot = (x: number, y: number, c: number, alpha: number) => {
        const ix = round(y) * W + round(x)
        if (a.sky?.[ix] === a.back.pixels[ix]) g.shade(x, y, c, alpha)
    }
    if (fx === 'rainbow') {
        const hues = [0xf47170, 0xffb76c, 0xffe476, 0x7fd986, 0x7acca9, 0x849ef3, 0xc291e1]
        for (let x = 0; x < W; x++) {
            const y = 25 + ((x - 272) / 18) ** 2
            for (let j = 0; j < 19; j++) skyDot(x, y + j, hues[floor(j / 3)], 0.53 * k * sin(j * 0.16))
        }
    } else if (fx === 'aurora') {
        for (let x = 0; x < W; x += 2) {
            const yy = 44 + sin(x * 0.03 + t * 0.37) * 16 + sin(x * 0.012 - t * 0.39) * 17
            for (let j = 0; j < 26; j++) skyDot(x, yy - j, 0x5fefcd, 0.21 * k * (1 - j / 26))
        }
    } else if (fx === 'fireworks') {
        for (let j = 0; j < 5; j++) {
            const elapsed = t * 0.39 + j * 0.64 + 0.25
            const f = phase(elapsed),
                col = r.one([0xffba6a, 0xf9e08c, 0x88fbd3, 0xf490d4, 0xca9aff])
            const x = round(239 + 155 * sin(36 * j + floor(elapsed) * 5)),
                y = r.int(24, 76)
            if (f < 0.26) {
                for (let n = 0; n < 11; n++) skyDot(x, y + 432 * (0.26 - f) + n, col, 1 - n / 11)
            } else {
                const q = (f - 0.26) / 0.74,
                    ra = (1 - (1 - q) ** 3) * (22 + 6 * j)
                const opacity = (1 - q * q) * k
                for (let h = 0; h < 66; h++) {
                    const angle = h * 2.3993
                    const len = ra * (0.72 + r.unit() * 0.29)
                    for (let n = 0; n < 6; n++) {
                        const d = len * (1 - n * 0.038)
                        skyDot(
                            x + cos(angle) * d,
                            y + sin(angle) * d + 17 * q * q,
                            n > 1 ? col : p.sun,
                            opacity * (1 - n / 6)
                        )
                    }
                }
            }
        }
    } else {
        const big = fx === 'comet'
        for (let i = 0; i < (big ? 1 : 7); i++) {
            const f = phase(t * (big ? 0.046 : 0.43) + i * 0.159)
            const u = (big ? 413 : r.int(32, 572)) - f * 216,
                v = (big ? 16 : r.int(-20, 38)) + f * (big ? 71 : 113)
            if (!big && f > 0.68) continue
            const len = big ? 81 : 32,
                opacity = (big ? 0.86 : sin(f * 4.58)) * k
            for (let j = 0; j < len; j++) {
                skyDot(u + j, v - j * (big ? 0.33 : 0.52), p.sun, opacity * (1 - j / len))
                if (big) skyDot(u + j, v + 1 - j * 0.33, p.mint, 0.52 * (1 - j / len))
            }
            if (big) g.glow(u, v, 12, p.sun, 0.48)
        }
    }
}

export function atmosphere(a: Artwork, g: Layer, t: number, strength: number, still: boolean) {
    const fx = a.scene.weather,
        p = a.p
    const k = clip(strength, 0, 1.5)
    if (k === 0 || fx === 'clear') return
    const r = new Random(hash(a.key + '/weather'))
    if (p.wet || p.cold) return precipitate(a, g, t, r, k, still)
    if (fx === 'sunbeams') {
        for (let i = 0; i < 5; i++) {
            const u = a.sunX + 44 * i - 83 + sin(t * 0.43 + i) * 7
            const w = r.int(5, 24)
            for (let v = 0; v < 192; v++)
                for (let x = 0; x < w; x++)
                    g.shade(u + x - v * 0.56, v, p.sun, (1 - v / 192) * 0.22 * k * sin((PI * x) / w))
        }
        return
    }
    if (fx === 'fog' || fx === 'mist' || fx === 'sand' || fx === 'cloudy') {
        const c = fx === 'sand' ? 0xedb672 : mix(p.lit, p.glass, 0.58)
        for (let i = 0; i < 11; i++) {
            const v = fx === 'cloudy' ? r.int(12, 81) : r.int(86, 193) + (fx === 'mist' ? 42 : 0)
            const u = phase(i * 153 + t * (fx === 'sand' ? 39 : 5 + i * 0.22), 842) - 169
            g.glow(
                u,
                v,
                148,
                c,
                (fx === 'cloudy' ? 0.16 : fx === 'mist' ? 0.33 : 0.43) * k,
                0.142 + sin(t * 0.34 + i) * 0.032
            )
        }
        if (fx !== 'sand') return
    }
    if (fx === 'comet' || fx === 'starfall' || fx === 'rainbow' || fx === 'aurora' || fx === 'fireworks')
        return celestial(a, g, t, r, k)
    const float = fx === 'bubbles' || fx === 'embers' || fx === 'energy' || fx === 'fireflies'
    const foliage = fx === 'leaves' || fx === 'petals'
    const fast = fx === 'wind' || fx === 'sand'
    const fire = fx === 'fireflies'
    const n = round((fire ? 54 : foliage ? 92 : fast ? 173 : 116) * k)
    const speed = fast ? 132 : foliage ? 16 : float ? -16 : 6
    for (let j = 0; j < n; j++) {
        const z = 0.38 + r.unit() * 0.92,
            seed = r.unit() * 312
        const phase0 = t * (0.81 + z * 0.45) + seed
        const shift = fast ? -t * 124 * z : t * (foliage ? -18 : 7) * z
        const x = round(phase(r.int(0, 557) + shift + sin(phase0) * 11 * z, 552)) - 20
        const v = round(phase(seed + (fire ? 2 : speed) * t * z + cos(phase0 * 0.73) * 7, 284)) - 14
        const glow = 0.25 + 0.75 * (0.5 + 0.5 * sin(phase0 * 1.4))
        if (foliage) {
            const c = fx === 'petals' ? r.one([0xffcfd8, 0xffb5be, 0xfba1c9]) : r.one([0xee7e42, 0xffc961, 0xc35336])
            const w = round(cos(phase0) * z * 2)
            g.shade(x, v, c, 0.94)
            g.shade(x + w, v + 1, c, 0.79)
            g.shade(x + 1, v, p.sun, 0.58)
            if (z > 1) g.shade(x, v - 1, c, 0.81)
        } else if (fx === 'bubbles') {
            const size = round(z * 2.34)
            for (let j = 0; j < 12; j++)
                g.shade(x + cos((j * PI) / 6) * size, v + sin((j * PI) / 6) * size, p.mint, 0.27)
            g.shade(x - 1, v - size, p.sun, 0.9)
        } else if (fast) {
            for (let u = 0; u < round(z * 9); u++)
                g.shade(x + u, v + u * 0.12, fx === 'wind' ? p.glass : p.gold, glow * 0.38)
        } else {
            const c = fire
                ? 0xe5ff83
                : fx === 'embers'
                  ? 0xff945b
                  : fx === 'energy'
                    ? 0x6aefff
                    : fx === 'ash'
                      ? p.stone
                      : p.sun
            if (float) g.glow(x, v, round(6 * z), c, glow * 0.55)
            if (fx === 'sparks' || fx === 'energy') {
                for (let n = -2; n <= 2; n++) {
                    g.shade(x + n, v, c, glow ** 5 * 0.67)
                    g.shade(x, v + n, c, glow ** 5 * 0.72)
                }
            }
            g.shade(x, v, c, glow)
        }
    }
}
