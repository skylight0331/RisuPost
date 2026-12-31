import type { NativePlane } from './definition'
import { View } from './perspective'
import { places, type Scene, type Time, type Weather, type Place } from './catalog'

// Render to an integer grid. Palette and geometry use 0xRRGGBB. Zero is
// transparent and all colors are opaque, including the darkest shadows.
export const W = 512,
    H = 256
export const { sin, cos, abs, min, max, floor, round, pow, sqrt, PI } = Math
export const clip = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
export function mix(a: number, b: number, k: number) {
    k = clip(k)
    const v = 1 - k
    return (
        (((a >>> 16) * v + (b >>> 16) * k) << 16) |
            ((((a >> 8) & 255) * v + ((b >> 8) & 255) * k) << 8) |
            ((a & 255) * v + (b & 255) * k) || 1
    )
}
export function hash(name: string) {
    let value = 5381
    for (let i = 0; i < name.length; i++) value = (Math.imul(value, 33) ^ name.charCodeAt(i)) >>> 0
    return value
}
export class Random {
    constructor(public seed: number) {}
    unit() {
        let n = this.seed | 0
        n ^= n << 13
        n ^= n >>> 17
        n ^= n << 5
        this.seed = n
        return (n >>> 0) / 4294967296
    }
    int(a: number, b: number) {
        return floor(this.unit() * (b - a + 1)) + a
    }
    one<T>(items: readonly T[]) {
        return items[this.int(0, items.length - 1)]
    }
}
export type Point = [number, number]
export type Motion = {
    kind:
        | 'satellite'
        | 'gravity'
        | 'orbiter'
        | 'radar'
        | 'helix'
        | 'runes'
        | 'cruise'
        | 'dial'
        | 'wiper'
        | 'iv'
        | 'roulette'
        | 'deck'
        | 'spotlight'
        | 'fanwheel'
        | 'meters'
        | 'orrery'
        | 'formula'
        | 'brew'
        | 'agitator'
        | 'sparkle'
        | 'escalator'
        | 'pedestrians'
        | 'cat'
        | 'skytrain'
        | 'lift'
        | 'holo'
        | 'rotor'
        | 'riverjet'
        | 'bus'
        | 'platform'
        | 'crossing'
        | 'traffic'
        | 'jet'
        | 'ejecta'
        | 'sandrift'
        | 'leaf'
        | 'dryer'
        | 'cloth'
        | 'motes'
        | 'second'
        | 'water'
        | 'pool-light'
        | 'breaker'
        | 'star'
        | 'light'
        | 'steam'
        | 'fire'
        | 'fish'
        | 'fall'
        | 'windmill'
        | 'train'
        | 'car'
        | 'bird'
        | 'haze'
        | 'laser'
        | 'wheel'
        | 'beacon'
        | 'drip'
        | 'drop'
        | 'flag'
        | 'wind'
        | 'planet'
        | 'clock'
        | 'vent'
        | 'sign'
        | 'distant'
        | 'cloud'
    x: number
    y: number
    size: number
    color: number
    extent: number
}
export class Layer {
    fine?: NativePlane
    // Skip writes to the 512x256 logical buffer when rendering live frames directly
    // to a NativePlane (target.pixels still holds the baked scene for floor lookups).
    fineOnly = false
    pixels = new Uint32Array(W * H)
    // Retain a guard band for refraction and offscreen shadows. Only
    // final scene layers opt in, never a texture that may be projected
    // somewhere else or a stage requested in its full logical resolution.
    private left = 0
    private right = W
    crop(plane: NativePlane) {
        const v = plane.view
        this.fine = plane
        this.left = max(0, floor(v.left) - 32)
        this.right = min(W, Math.ceil(v.left + v.width / v.scale) + 32)
    }
    outside(x: number, w: number) {
        return x + w < this.left - 1 || x - w > this.right + 1
    }
    motion: Motion[] = []
    animate(kind: Motion['kind'], x: number, y: number, size: number, color: number, extent = 0) {
        this.motion.push({ kind, x: round(x), y: round(y), size, color, extent })
    }
    at(x: number, y: number) {
        x = round(x)
        y = round(y)
        return x < 0 || x >= W || y < 0 || y >= H ? 0 : this.pixels[x + y * W]
    }
    dot(x: number, y: number, c: number) {
        if (this.fine) {
            this.fine.dot(x, y, c)
            if (this.fineOnly) return
        }
        x = round(x)
        y = round(y)
        if (x >= 0 && x < W && y >= 0 && y < H) this.pixels[x + W * y] = c
    }
    shade(x: number, y: number, c: number, opacity: number) {
        if (this.fine) {
            this.fine.shade(x, y, c, opacity)
            if (this.fineOnly) return
        }
        const orig = this.at(x, y)
        if (orig) this.pixels[round(x) + round(y) * W] = mix(orig, c, opacity)
    }
    span(x: number, y: number, w: number, c: number) {
        if (this.fine) {
            this.fine.rect(x, y, w, 1, c)
            if (this.fineOnly) return
        }
        const a = max(0, round(x)),
            b = min(W, round(x + w))
        y = round(y)
        if (y >= 0 && y < H && a < b) this.pixels.fill(c, y * W + a, y * W + b)
    }
    rect(x: number, y: number, w: number, h: number, c: number) {
        if (this.fine) {
            this.fine.rect(x, y, w, h, c)
            if (this.fineOnly) return
        }
        const a = max(0, round(x)),
            b = min(W, round(x + w)),
            end = min(H, round(y + h))
        if (b <= a) return
        for (let j = max(0, round(y)); j < end; j++) this.pixels.fill(c, j * W + a, j * W + b)
    }
    fade(x: number, y: number, w: number, h: number, c0: number, c1: number, steps = 48) {
        const plane = this.fine
        if (plane) {
            plane.fade(x, y, w, h, c0, c1, steps)
            if (this.fineOnly) return
            this.fine = undefined
        }
        const to = min(H, round(y + h))
        for (let j = max(0, round(y)); j < to; j++)
            this.span(x, j, w, mix(c0, c1, round(((j - y) * steps) / max(1, h - 1)) / steps))
        if (plane) this.fine = plane
    }
    line(x: number, y: number, x2: number, y2: number, c: number, weight = 1) {
        if (!Number.isFinite(x + y + x2 + y2)) return
        if (
            max(x, x2) + weight < this.left - 1 ||
            min(x, x2) > this.right + 1 ||
            max(y, y2) + weight < -1 ||
            min(y, y2) > H + 1
        )
            return
        const plane = this.fine
        if (plane) {
            plane.line(x, y, x2, y2, c, weight)
            if (this.fineOnly) return
            this.fine = undefined
        }
        x = round(x)
        y = round(y)
        x2 = round(x2)
        y2 = round(y2)
        const dx = abs(x2 - x),
            sx = x < x2 ? 1 : -1,
            dy = -abs(y2 - y),
            sy = y < y2 ? 1 : -1
        let e = dx + dy
        while (true) {
            if (weight === 1) this.dot(x, y, c)
            else this.rect(x, y, weight, weight, c)
            if (x === x2 && y === y2) break
            const n = e * 2
            if (n >= dy) {
                e += dy
                x += sx
            }
            if (n <= dx) {
                e += dx
                y += sy
            }
        }
        if (plane) this.fine = plane
    }
    path(points: Point[], c: number, weight = 1) {
        for (let i = 1; i < points.length; i++) this.line(...points[i - 1], ...points[i], c, weight)
    }
    poly(points: Point[], c: number) {
        let lo = H,
            hi = 0,
            left = W,
            right = 0
        for (const [u, v] of points) {
            if (u < left) left = u
            if (u > right) right = u
            if (v < lo) lo = v
            if (v > hi) hi = v
        }
        if (left > this.right + 1 || right < this.left - 1 || lo > H || hi < 0) return
        const plane = this.fine
        if (plane) {
            plane.poly(points, c)
            if (this.fineOnly) return
            this.fine = undefined
        }
        const end = min(H, Math.ceil(hi))
        const xs: number[] = []
        for (let y = max(0, floor(lo)); y < end; y++) {
            xs.length = 0
            for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
                const a = points[i],
                    b = points[j]
                if (a[1] > y === b[1] > y) continue
                xs.push(round(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1])))
            }
            if (xs.length === 2) {
                this.span(min(xs[0], xs[1]), y, abs(xs[1] - xs[0]) + 1, c)
                continue
            }
            if (xs.length < 2) continue
            xs.sort((a, b) => a - b)
            for (let i = 0; i < xs.length - 1; i += 2) this.span(xs[i], y, xs[i + 1] - xs[i] + 1, c)
        }
        if (plane) this.fine = plane
    }
    oval(x: number, y: number, rx: number, ry: number, c: number) {
        if (this.outside(x, rx) || y + ry < -1 || y - ry > H + 1) return
        const plane = this.fine
        if (plane) {
            plane.oval(x, y, rx, ry, c)
            if (this.fineOnly) return
            this.fine = undefined
        }
        ry = max(1, round(ry))
        for (let i = -ry; i <= ry; i++) {
            const w = round(rx * sqrt(max(0, 1 - (i * i) / (ry * ry + 0.3 * ry))))
            this.span(x - w, y + i, w * 2 + 1, c)
        }
        if (plane) this.fine = plane
    }
    ring(x: number, y: number, r: number, c: number, weight = 1) {
        if (this.outside(x, r + weight)) return
        const plane = this.fine
        if (plane) {
            plane.oval(x, y, r, r, c, weight)
            if (this.fineOnly) return
            this.fine = undefined
        }
        for (let i = 0; i < 6.29; i += 0.66 / r) this.rect(x + cos(i) * r, y + sin(i) * r, weight, weight, c)
        if (plane) this.fine = plane
    }
    glow(x: number, y: number, r: number, c: number, alpha = 0.4, stretch = 1) {
        if (this.outside(x, r)) return
        if (this.fine) {
            this.fine.glow(x, y, r, c, alpha, stretch)
            if (this.fineOnly) return
        }
        const lh = r * stretch,
            xx = min(W, Math.ceil(x + r)),
            yy = min(H, Math.ceil(y + lh))
        for (let j = max(0, floor(y - lh)); j < yy; j++) {
            const dy = (y - j) / lh
            for (let i = max(0, floor(x - r)); i < xx; i++) {
                const dx = (i - x) / r,
                    k = 1 - dx * dx - dy * dy
                if (k > 0 && this.pixels[i + j * W]) {
                    const n = round(56 * alpha * k * k * k) / 56
                    if (n > 0) this.pixels[i + j * W] = mix(this.pixels[i + j * W], c, n)
                }
            }
        }
    }
    // A few local accents give hard silhouettes substance at 1x zoom.
    flecks(
        r: Random,
        x: number,
        y: number,
        w: number,
        h: number,
        count: number,
        c: number,
        opacity = 0.34,
        length = 3
    ) {
        for (let i = 0; i < count; i++) {
            const u = x + r.int(0, w),
                v = y + r.int(0, h),
                a = r.unit() * opacity
            for (let j = 0, n = r.int(1, length); j < n; j++) this.shade(u + j, v, c, a)
        }
    }
    rgba(out = new Uint8ClampedArray(W * H * 4)) {
        for (let i = 0; i < this.pixels.length; i++) {
            const c = this.pixels[i]
            out[i * 4] = c >> 16
            out[i * 4 + 1] = (c >> 8) & 255
            out[i * 4 + 2] = c & 255
            out[i * 4 + 3] = c ? 255 : 0
        }
        return out
    }
}

// Sky zenith, middle sky, air at horizon, celestial body, distant haze,
// skylight on architecture, deep shadow, light strength, sun height.
const hours: Record<Time, number[]> = {
    midnight: [0x080d24, 0x172652, 0x4e577c, 0xfff6ce, 0x30395f, 0x475383, 0x0e1025, 0.04, 39],
    predawn: [0x15102f, 0x553364, 0xe18a9d, 0xffd9b3, 0x7d557b, 0x84597f, 0x201735, 0.17, 124],
    dawn: [0x343471, 0xb06590, 0xffc1a6, 0xffeed0, 0xb97892, 0xbc8395, 0x302046, 0.39, 122],
    sunrise: [0x79588b, 0xf59383, 0xffdb8b, 0xfff7cb, 0xdb8787, 0xe4a77d, 0x3a2445, 0.56, 103],
    morning: [0x427fbb, 0x97d0de, 0xffe2b9, 0xfff9da, 0x83b5be, 0xdfc7a8, 0x213348, 0.84, 53],
    noon: [0x2775bf, 0x6cc5ed, 0xd1f1ed, 0xfff8e1, 0x81c0d5, 0xc3d7cc, 0x19334e, 1, 23],
    afternoon: [0x4b82b3, 0x9bc2cb, 0xffdea1, 0xfff0bb, 0xa5b6be, 0xf1bd88, 0x2e354e, 0.87, 62],
    golden: [0x5f5c94, 0xec8c70, 0xffd779, 0xfff8c4, 0xd48a78, 0xfaab63, 0x38233d, 0.65, 90],
    sunset: [0x282551, 0xa14e78, 0xffa967, 0xffeb99, 0xcb6a6a, 0xcc6b60, 0x231837, 0.38, 110],
    dusk: [0x211944, 0x634078, 0xf78981, 0xffc599, 0x995277, 0x995883, 0x1b1635, 0.24, 119],
    blue: [0x101e45, 0x3a5087, 0xe49090, 0xffecbd, 0x665d8b, 0x6b72ac, 0x151835, 0.18, 55],
    night: [0x0c0d2e, 0x1e2c65, 0x716a9f, 0xffefcd, 0x45477a, 0x475b9e, 0x131329, 0.08, 47]
}
export function palette(time: Time, fx: Weather) {
    const [z, m, h, s, f, d, a, strength, y] = hours[time]
    const wet = ['rain', 'drizzle', 'storm', 'sleet', 'hail', 'downpour'].includes(fx)
    const cold = ['snow', 'blizzard', 'sleet', 'hail'].includes(fx)
    const mist = ['fog', 'mist'].includes(fx)
    const obscure = wet || cold || fx === 'cloudy' || fx === 'ash' || fx === 'sand' || mist
    const blend = fx === 'storm' || fx === 'blizzard' ? 0.9 : fx === 'sand' ? 0.8 : mist ? 0.63 : obscure ? 0.6 : 0
    const light = strength * (1 - blend * 0.48)
    const skyTint =
        fx === 'sand' ? 0xcb8f66 : fx === 'ash' ? 0x774c5a : mix(0x28324c, cold ? 0xd4e8ec : 0x8498ae, strength)
    const grade = (c: number) => mix(c, skyTint, blend)
    const sky = grade(z),
        air = grade(m),
        horizon = grade(h),
        fog = grade(f)
    const ink = mix(a, 0x08091b, 0.46),
        dark = grade(mix(a, 0x171c39, 0.36)),
        shade = mix(a, grade(d), 0.17)
    const stone = mix(shade, grade(d), 0.42),
        sun = mix(s, horizon, blend / 2)
    const mint = mix(0x48daca, 0xf4fff2, light * 0.47),
        lit = grade(d),
        gold = mix(0xfe9c55, 0xffebb0, light * 0.75)
    return {
        sky,
        air,
        horizon,
        fog,
        ink,
        dark,
        shade,
        stone,
        sun,
        lit,
        mint,
        gold,
        light,
        y,
        wet,
        cold,
        mist,
        obscure,
        stars: strength < 0.32 && !obscure,
        night: strength < 0.45,
        hot: mix(0xf28c69, sun, 0.42),
        glass: mix(fog, sun, 0.34)
    }
}
export type Palette = ReturnType<typeof palette>
export class Artwork {
    back = new Layer()
    front = new Layer()
    p: Palette
    key: Place
    rng: Random
    sunX: number
    horizon: number
    indoor = false
    view = new View()
    sky?: Uint32Array
    surface?: Uint32Array
    type: ReturnType<typeof places.get>
    constructor(public scene: Scene) {
        this.key = scene.place
        this.type = places.get(scene.place)
        this.p = palette(scene.time, scene.weather)
        this.rng = new Random(hash(scene.place))
        this.sunX = this.rng.int(124, 191) + (this.rng.unit() > 0.5 ? 124 : 0)
        this.horizon = this.rng.int(131, 148)
    }
    is(...names: Place[]) {
        return names.includes(this.key)
    }
}
