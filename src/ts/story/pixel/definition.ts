import { Layer, mix, min, max, clip, round, floor, abs, W, H, type Point } from './paints'
import type { Place, Scene } from './catalog'

export type Aperture = {
    width: number
    height: number
    scale: number
    left: number
    top: number
}

// Offset towards the subject when a phone does not show the whole stage.
// World coordinates stay constant when changing device or performance mode.
const focus: Partial<Record<Place, number>> = {
    room: 176,
    'living-room': 281,
    hotel: 207,
    dorm: 143,
    kitchen: 348,
    bathroom: 301,
    hospital: 166,
    clinic: 263,
    infirmary: 113,
    'school-hallway': 332,
    classroom: 315,
    'science-lab': 319,
    clubroom: 230,
    cafeteria: 316,
    office: 262,
    studio: 248,
    attic: 218,
    'music-room': 314,
    opera: 256,
    aquarium: 324,
    theater: 256,
    'studio-flat': 186,
    arcade: 89,
    'pc-room': 298,
    jazz: 255,
    museum: 124,
    gallery: 258,
    bookstore: 211,
    cathedral: 256,
    throne: 216,
    ballroom: 303,
    dining: 283,
    forge: 255,
    'tower-study': 284,
    sanctum: 250,
    'subway-tunnel': 302,
    mine: 278,
    train: 171,
    bus: 180,
    sleeper: 211,
    clocktower: 240,
    car: 201,
    suspension: 248,
    lighthouse: 330,
    'cliff-sea': 291,
    islet: 297,
    lagoon: 268,
    'star-camp': 246,
    camp: 257,
    track: 307,
    'sunken-city': 245,
    stadium: 229,
    warehouse: 179,
    police: 220,
    street: 263,
    crosswalk: 239,
    railroad: 203,
    metro: 276,
    alley: 107,
    'tram-tracks': 216,
    station: 240,
    'bus-stop': 244,
    seoul: 315,
    bridge: 171,
    'astral-gate': 256,
    'ring-planet': 294,
    space: 306,
    nebula: 342,
    observatory: 327,
    windmill: 175,
    bakery: 265,
    cafe: 243,
    hanok: 227,
    crystal: 184,
    'ice-cave': 208,
    market: 132,
    'night-market': 362,
    'lantern-alley': 107,
    'laundry-lane': 322,
    suburb: 237,
    apocalypse: 243,
    city: 212,
    'solar-roof': 226,
    parking: 319,
    roofgarden: 192,
    scifi: 242,
    harbor: 216,
    factory: 316,
    highway: 275,
    airport: 307,
    'record-shop': 300,
    amusement: 302,
    park: 288,
    'red-maple': 289,
    pagoda: 327,
    tower: 318,
    western: 278,
    'watch-post': 354,
    'sky-temple': 209,
    steampunk: 196,
    clockwork: 194,
    citadel: 294,
    'pool-deck': 177,
    'ship-deck': 288,
    ocean: 265,
    coast: 374,
    'lake-pier': 225,
    mushroom: 248,
    gym: 192,
    library: 117,
    archive: 391,
    server: 135,
    abandoned: 225,
    lab: 254,
    bunker: 221,
    sewer: 249,
    prison: 241,
    crypt: 216,
    ritual: 260,
    catacomb: 158,
    eastern: 229,
    sakura: 318,
    shrine: 262,
    'tea-garden': 173,
    'canal-town': 226,
    'fishing-port': 237,
    marina: 311,
    'winter-pine': 251,
    farm: 234,
    'wind-farm': 298,
    'rice-paddy': 195,
    aurora: 263,
    greenhouse: 130,
    restaurant: 245,
    diner: 202,
    ramen: 294,
    tavern: 295,
    guild: 251,
    planetarium: 259,
    hall: 214,
    airplane: 172,
    'alien-world': 307,
    sky: 313,
    'moon-base': 198,
    'orbital-port': 230,
    'flower-field': 242,
    vineyard: 213,
    lavender: 245,
    sunflower: 289,
    plain: 232,
    'floating-island': 273,
    volcano: 271,
    temple: 298,
    roastery: 299
}
export function centerOf(scene: Scene) {
    return focus[scene.place] ?? 256
}
export function aperture(
    scene: Scene,
    width: number,
    height: number,
    cameraX = centerOf(scene),
    cameraY = 128,
    zoom = 1
): Aperture {
    const scale = max(width / W, height / H) * clip(zoom, 1, 2.5)
    // Pull back to the original vanishing point on wide layouts.
    cameraX = 256 + (cameraX - 256) * clip((1.85 - width / height) / 0.89)
    const crop = W - width / scale,
        cut = H - height / scale
    return {
        width,
        height,
        scale,
        left: clip(cameraX - (width / scale) * 0.5, 0, max(0, crop)),
        top: clip(cameraY - (height / scale) * 0.5, 0, max(0, cut))
    }
}
const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1
const blend = (a: number, b: number, k: number) => {
    const w = round(k * 256),
        v = 256 - w
    return (
        ((((a & 0xff00ff) * v + (b & 0xff00ff) * w) >>> 8) & 0xff00ff) |
            ((((a & 0xff00) * v + (b & 0xff00) * w) >>> 8) & 0xff00) || 1
    )
}

// Glows use a quantized falloff. Reuse the exact integer weights across frames.
const glowWeights = Uint16Array.from({ length: 133 }, (_, q) => round((q / 132) * 256))

// On large lights the same brightness can span dozens of adjacent pixels.
// Find the edges of each band once, then apply a constant tint across that row.
function tintBand(p: Uint32Array, start: number, end: number, c: number, weight: number) {
    const v = 256 - weight,
        rb = (c & 0xff00ff) * weight,
        green = (c & 0xff00) * weight
    for (let i = start; i < end; i++) {
        const color = p[i]
        if (color)
            p[i] =
                ((((color & 0xff00ff) * v + rb) >>> 8) & 0xff00ff) |
                    ((((color & 0xff00) * v + green) >>> 8) & 0xff00) || 1
    }
}

// Rasterize onto the actual output grid. The 512x256 map is retained for
// semantic masks (sky, reflections and occlusion), never enlarged for display.
export class NativePlane {
    readonly pixels: Uint32Array
    readonly width: number
    readonly height: number
    readonly scale: number
    readonly dx: number
    readonly dy: number
    constructor(readonly view: Aperture) {
        const { width, height, scale, left, top } = view
        this.width = width
        this.height = height
        this.scale = scale
        this.dx = -left * scale
        this.dy = -top * scale
        this.pixels = new Uint32Array(width * height)
    }
    // A bounded material shader. Evaluate curved silhouettes directly at
    // the visible pixel centers, skipping texture work outside the crop.
    detail(x: number, y: number, w: number, h: number, shade: (u: number, v: number, c: number) => number) {
        const { width: stride, height, scale: s, dx, dy, pixels } = this
        const l = max(0, round(x * s + dx)),
            r = min(stride, round((x + w) * s + dx))
        if (l >= r) return
        const b = min(height, round((y + h) * s + dy))
        for (let j = max(0, round(y * s + dy)); j < b; j++) {
            const v = (j + 0.5 - dy) / s
            let k = j * stride + l
            for (let i = l; i < r; i++, k++) pixels[k] = shade((i + 0.5 - dx) / s, v, pixels[k])
        }
    }
    columns(x: number, w: number, draw: (u: number, pitch: number) => void) {
        const start = max(0, round(x * this.scale + this.dx)),
            end = min(this.width, round((x + w) * this.scale + this.dx))
        const pitch = 1 / this.scale
        for (let i = start; i < end; i++) draw((i - this.dx) * pitch, pitch)
    }
    rows(y: number, h: number, draw: (v: number, pitch: number) => void) {
        const start = max(0, round(y * this.scale + this.dy)),
            end = min(this.height, round((y + h) * this.scale + this.dy))
        const pitch = 1 / this.scale
        for (let j = start; j < end; j++) draw((j - this.dy) * pitch, pitch)
    }
    rect(x: number, y: number, w: number, h: number, c: number) {
        const { scale: s, width: stride, height, dx, dy, pixels } = this
        const u = max(0, round(x * s + dx)),
            v = min(stride, round((x + w) * s + dx))
        if (v <= u) return
        const end = min(height, round((y + h) * s + dy)) * stride
        for (let k = max(0, round(y * s + dy)) * stride; k < end; k += stride) pixels.fill(c, k + u, k + v)
    }
    dot(x: number, y: number, c: number) {
        this.rect(x, y, 1, 1, c)
    }
    shade(x: number, y: number, c: number, alpha: number, w = 1, h = 1) {
        const { scale: s, width: stride, height, dx, dy, pixels } = this
        const u = max(0, round(x * s + dx)),
            v = min(stride, round((x + w) * s + dx))
        if (v <= u || alpha <= 0) return
        alpha = min(1, alpha)
        const end = min(height, round((y + h) * s + dy)) * stride
        for (let k = max(0, round(y * s + dy)) * stride; k < end; k += stride)
            for (let i = k + u; i < k + v; i++) if (pixels[i]) pixels[i] = blend(pixels[i], c, alpha)
    }
    fade(x: number, y: number, w: number, h: number, c0: number, c1: number, steps: number) {
        const { width: stride, height, scale: s, dx, dy, pixels } = this
        const u = max(0, round(x * s + dx)),
            v = min(stride, round((x + w) * s + dx))
        if (v <= u || h <= 0) return
        const y0 = y * s + dy,
            limit = min(height, round(y0 + h * s))
        const grad = min(192, max(steps, round(steps * s * 0.65)))
        for (let j = max(0, round(y0)); j < limit; j++) {
            const k = j * stride
            pixels.fill(mix(c0, c1, round((grad * (j - y0)) / max(1, h * s - 1)) / grad), k + u, k + v)
        }
    }
    poly(points: Point[], c: number) {
        const { width: stride, height, scale: s, dx, dy, pixels } = this
        let top = height,
            bottom = 0,
            left = stride,
            right = 0
        for (let i = 0; i < points.length; i++) {
            const u = points[i][0] * s + dx,
                v = points[i][1] * s + dy
            top = min(top, v)
            bottom = max(bottom, v)
            left = min(left, u)
            right = max(right, u)
        }
        if (right < 0 || left >= stride || bottom < 0 || top >= height) return
        const limit = min(height, round(bottom))
        let cuts: number[] | undefined
        for (let j = max(0, round(top)); j < limit; j++) {
            const v = (j + 0.5 - dy) / s
            let count = 0,
                first = 0,
                last = 0
            for (let i = 0, k = points.length - 1; i < points.length; k = i++) {
                const a = points[i],
                    b = points[k]
                if (a[1] > v === b[1] > v) continue
                const u = round(dx + s * (a[0] + ((v - a[1]) * (b[0] - a[0])) / (b[1] - a[1])))
                if (count === 0) first = u
                else if (count === 1) last = u
                else {
                    if (!cuts) cuts = []
                    if (count === 2) {
                        cuts[0] = first
                        cuts[1] = last
                    }
                    cuts[count] = u
                }
                count++
            }
            // Most leaves, strokes and architectural faces have one span.
            if (count === 2) {
                const a = max(0, min(first, last)),
                    b = min(stride, max(first, last) + 1)
                if (a < b) pixels.fill(c, j * stride + a, j * stride + b)
                continue
            }
            if (!cuts || count < 3) continue
            cuts.length = count
            cuts.sort((a, b) => a - b)
            for (let i = 0; i < count - 1; i += 2) {
                const a = max(0, cuts[i]),
                    b = min(stride, cuts[i + 1] + 1)
                if (a < b) pixels.fill(c, j * stride + a, j * stride + b)
            }
        }
    }
    line(x: number, y: number, u: number, v: number, c: number, size: number) {
        if (!Number.isFinite(x + y + u + v + size)) return
        const { width: stride, height, scale: s, dx, dy, pixels } = this
        const x1 = x * s,
            y1 = y * s,
            x2 = u * s,
            y2 = v * s
        const thickness = max(1, round(size * s)),
            left = min(x1, x2) + dx,
            right = max(x1, x2) + thickness + dx
        const top = min(y1, y2) + dy,
            bottom = max(y1, y2) + thickness + dy
        if (right < 0 || left >= stride || bottom < 0 || top >= height) return
        if (x === u || y === v) {
            this.rect(min(x, u), min(y, v), abs(x - u) + size, abs(y - v) + size, c)
            return
        }
        // Sweep a square nib along each edge. This keeps the stepped pixel
        // style while resolving diagonals at the output pixel pitch.
        const slope = (x2 - x1) / (y2 - y1)
        const y0 = min(y1, y2),
            yEnd = max(y1, y2)
        const limit = min(height, round(bottom))
        for (let j = max(0, round(top)); j < limit; j++) {
            // Evaluate both edges in the same pixel grid as the full scene.
            // Subtracting the crop before interpolation can flip a half-pixel tie.
            const row = j + 0.5 - dy
            const a = x1 + slope * (clip(row - thickness, y0, yEnd) - y1) + dx
            const b = x1 + slope * (clip(row, y0, yEnd) - y1) + dx
            const start = max(0, round(min(a, b))),
                end = min(stride, round(max(a, b)) + thickness)
            if (end > start) pixels.fill(c, j * stride + start, j * stride + end)
        }
    }
    oval(x: number, y: number, rx: number, ry: number, c: number, weight = 0) {
        const { width: stride, height, scale: s, dx, dy, pixels } = this
        const cx = (x + 0.5) * s + dx,
            cy = (y + 0.5) * s + dy
        const w = max(0.5, (rx + 0.32) * s),
            h = max(0.5, (ry + 0.32) * s)
        if (cx + w < 0 || cx - w >= stride || cy + h < 0 || cy - h >= height) return
        const end = min(height, round(cy + h))
        const stroke = max(1, s * weight)
        for (let j = max(0, round(cy - h)); j < end; j++) {
            const d = j + 0.5 - cy
            const half = w * Math.sqrt(max(0, 1 - (d * d) / (h * h)))
            const a = max(0, round(cx - half)),
                b = min(stride, round(cx + half)),
                k = j * stride
            if (a >= b) continue
            if (weight === 0 || abs(d) >= h - stroke || w <= stroke) pixels.fill(c, k + a, k + b)
            else {
                const inside = (w - stroke) * Math.sqrt(max(0, 1 - (d * d) / (h - stroke) ** 2))
                const lo = min(b, round(cx - inside)),
                    hi = max(a, round(cx + inside))
                if (lo > a) pixels.fill(c, k + a, k + lo)
                if (hi < b) pixels.fill(c, k + hi, k + b)
            }
        }
    }
    glow(x: number, y: number, r: number, c: number, alpha: number, stretch: number) {
        if (r <= 0 || stretch <= 0 || alpha <= 0) return
        const { width: stride, height, scale: s, dx, dy, pixels } = this
        const cx = (x + 0.5) * s + dx,
            cy = (y + 0.5) * s + dy
        const w = r * s,
            h = w * stretch,
            l = max(0, round(cx - w)),
            right = min(stride, round(cx + w))
        if (l >= right) return
        const limit = min(height, round(cy + h)),
            ww = 1 / (w * w)
        if (w > 204 && h > 46 && alpha <= 1) {
            const levels = round(alpha * 132)
            const thresholds = new Float64Array(levels + 1)
            for (let i = 1; i <= levels; i++) thresholds[i] = Math.cbrt((i - 0.5) / (alpha * 132))
            for (let j = max(0, round(cy - h)); j < limit; j++) {
                const a = 1 - (j - cy) ** 2 / (h * h)
                let x0 = 0,
                    x1 = 0
                const row = stride * j
                let weight = 0
                for (let i = 1; i <= levels; i++) {
                    const d = a - thresholds[i]
                    if (d < -1e-13) break
                    const half = w * Math.sqrt(max(0, d))
                    let start = max(l, Math.ceil(cx - half)),
                        end = min(right, floor(cx + half) + 1)
                    if (end <= start) break
                    // Resolve boundary samples with the exact evaluation used by small lights.
                    const leftEdge = a - (start - cx) ** 2 * ww,
                        rightEdge = a - (end - 1 - cx) ** 2 * ww
                    if (round(alpha * leftEdge * leftEdge * leftEdge * 132) < i) start++
                    if (round(alpha * rightEdge * rightEdge * rightEdge * 132) < i) end--
                    if (end <= start) break
                    if (weight) {
                        tintBand(pixels, row + x0, row + start, c, weight)
                        tintBand(pixels, row + end, row + x1, c, weight)
                    }
                    x0 = start
                    x1 = end
                    weight = glowWeights[i]
                }
                if (weight) tintBand(pixels, row + x0, row + x1, c, weight)
            }
            return
        }
        const cutoff = Math.cbrt(0.5 / (132 * alpha))
        const rb = c & 0xff00ff,
            green = c & 0xff00
        for (let j = max(0, round(cy - h)); j < limit; j++) {
            const a = 1 - (j - cy) ** 2 / (h * h)
            if (a < cutoff - 1e-10) continue
            const span = w * Math.sqrt(max(0, a - cutoff)) + 1
            const start = max(l, floor(cx - span)),
                end = min(right, round(cx + span))
            let k = j * stride + start
            for (let i = start; i < end; i++, k++) {
                const src = pixels[k]
                if (!src) continue
                const f = a - (i - cx) * (i - cx) * ww
                const q = round(alpha * f * f * f * 132)
                if (q <= 0) continue
                const t = glowWeights[min(132, q)],
                    v = 256 - t
                pixels[k] =
                    ((((src & 0xff00ff) * v + rb * t) >>> 8) & 0xff00ff) |
                        ((((src & 0xff00) * v + green * t) >>> 8) & 0xff00) || 1
            }
        }
    }
    project(
        source: Layer,
        w: number,
        h: number,
        x0: number,
        x1: number,
        base: number,
        end: number,
        eye: number,
        tint: number,
        shadow: number,
        drawHeight: number
    ) {
        const { width: stride, height, scale: s, dx, dy, pixels } = this
        const src = source.fine?.pixels ?? source.pixels
        const pitch = source.fine?.width ?? W,
            resolution = source.fine?.scale ?? 1
        const sw = round(w * resolution),
            sh = round(h * resolution)
        const h0 = max(1, base - eye),
            h1 = max(1, end - eye)
        const first = max(0, round(min(x0, x1) * s + dx)),
            last = min(stride, round(max(x0, x1) * s + dx))
        if (first >= last || drawHeight <= 0 || sw < 1 || sh < 1 || x1 === x0) return
        for (let x = first; x < last; x++) {
            const q = clip(((x + 0.5 - dx) / s - x0) / (x1 - x0))
            const depth = h0 + (h1 - h0) * q
            const col = min(sw - 1, floor(((q * h1) / depth) * sw))
            const sx = x1 < x0 ? sw - 1 - col : col
            const bottom = dy + (eye + depth) * s
            const top = bottom - ((drawHeight * depth) / h0) * s
            const step = sh / (bottom - top)
            const limit = min(height, round(bottom))
            for (let y = max(0, round(top)); y < limit; y++) {
                const sy = clip(floor((y + 0.5 - top) * step), 0, sh - 1)
                const color = src[sy * pitch + sx]
                if (color) pixels[y * stride + x] = shadow ? blend(color, tint, shadow) : color
            }
        }
    }
    over(other: NativePlane, until = this.height) {
        const src = other.pixels,
            dest = this.pixels
        const end = min(src.length, dest.length, round(until) * this.width)
        for (let i = 0; i < end; i++) if (src[i]) dest[i] = src[i]
    }
    rgba(out: Uint8ClampedArray) {
        const p = this.pixels
        if (littleEndian && out.byteOffset % 4 === 0) {
            const words = new Uint32Array(out.buffer, out.byteOffset, p.length)
            for (let i = 0; i < p.length; i++) {
                const rgb = p[i]
                words[i] = 0xff000000 | (rgb & 0xff00) | (rgb >>> 16) | (rgb << 16)
            }
            return out
        }
        for (let i = 0, j = 0; i < p.length; i++, j += 4) {
            const c = p[i]
            out[j] = c >>> 16
            out[j + 1] = (c >>> 8) & 255
            out[j + 2] = c & 255
            out[j + 3] = 255
        }
        return out
    }
}
// Temporary projective textures are clipped to their own bounds. They never
// allocate a full display-sized buffer per shop, arcade cabinet or rack.
export function textureLayer(target: Layer, w: number, h: number) {
    const layer = new Layer()
    if (target.fine) {
        const scale = min(5, max(1, Math.ceil(target.fine.scale)))
        layer.fine = new NativePlane({
            left: 0,
            top: 0,
            scale,
            width: Math.ceil(w * scale),
            height: Math.ceil(h * scale)
        })
    }
    return layer
}
