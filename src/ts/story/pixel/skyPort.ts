import { type Artwork, type Layer, type Point, W, H, PI, sin, cos, mix, abs, max, clip } from './paints'
import { tuft, leaves } from './grove'
import { type as letters } from './architecture'

function gardenTower(
    a: Artwork,
    g: Layer,
    x: number,
    bottom: number,
    top: number,
    r: number,
    levels: number,
    near: boolean
) {
    const { p, rng } = a
    const glass = mix(p.ink, 0x0c697b, near ? 0.5 : 0.33)
    const steel = mix(p.stone, p.glass, 0.64)
    const green = leaves(a, near ? 0x53aa69 : 0x299476)
    const h = (bottom - top) / levels
    const tilt = (y: number) => clip((y - 122) * 0.002, -0.23, 0.23)
    const cup = (y: number, z: number, dy: number) => {
        const e = max(0.3, abs(tilt(y) * z))
        g.oval(x, y + dy, z, e, p.dark)
        g.rect(x - z, y, 2 * z, dy, p.shade)
        for (let i = -z; i <= z; i += 0.93) {
            const q = i / z,
                curve = Math.sqrt(max(0, 1 - q * q)),
                v = y + z * curve * tilt(y)
            g.rect(x + i, v, 1.05, dy, mix(steel, p.ink, 0.21 + 0.27 * q))
            g.rect(x + i, v + 0.27 * dy, 1.09, 0.43 * dy, mix(glass, p.ink, 0.16 + q * 0.13))
            if (Math.cos(i * 1.32) > 0.2) g.rect(x + i, v + dy * 0.43, 1.04, 0.13 * dy, p.night ? p.mint : p.glass)
        }
        if (y > 122) g.oval(x, y, z, e, steel)
        else g.oval(x, y + dy, z - 2, e * 0.94, p.shade)
    }
    // Glazing and observation decks turn together around the core.
    for (let j = 0; j < levels; j++) {
        const y = bottom - (j + 1) * h
        const z = r * (0.73 + 0.12 * cos(j * 1.3))
        g.rect(x - z, y, 2 * z, h + 1, p.ink)
        for (let i = -z; i < z; i += 0.93) {
            const u = i / z,
                shine = cos(u * 7 + 2)
            const q = Math.sqrt(max(0, 1 - u * u)),
                t = y + z * q * tilt(y)
            const col = mix(glass, p.sky, 0.29 + 0.22 * shine)
            g.rect(x + i, y, 1.05, h + 1, col)
            if (i % 3 < 0.78 && i % 3 > -0.78) g.rect(x + i, y, 0.66, h, p.dark)
            if (shine > 0.87) g.rect(x + i, y, 1.08, h, mix(col, p.glass, 0.23))
            for (let b = 1; b <= 3; b++) {
                const v = t + (h * b) / 4
                g.rect(x + i, v, 1.06, 0.98, p.ink)
                if (rng.unit() > (p.night ? 0.48 : 0.83))
                    g.rect(x + i, v - 2, 1.15, 1.7, rng.unit() > 0.67 ? p.gold : p.mint)
            }
        }
        const roof = r * (1 + 0.16 * sin(j * 1.8))
        cup(y, roof, near ? 7 : 4)
        const n = near ? 23 : 14
        for (let k = 0; k < n; k++) {
            const f = (k / n) * PI + PI / (2 * n),
                u = x + cos(f) * roof * 0.95
            const v = y + sin(f) * roof * tilt(y)
            if (k === n - 2 || k % 6 === 0) {
                g.line(u, v, u + 0.43, v - 0.26 * r, p.dark, 1.18)
                tuft(g, rng, u + 0.43, v - 0.26 * r, 0.119 * r, green)
            }
            const sz = rng.int(1, near ? 5 : 3)
            tuft(g, rng, u, v - 1, sz, green)
            if (k % 3) {
                const h = rng.int(2, near ? 18 : 9)
                for (let l = 0; l < h; l++) g.rect(u + sin(l * 0.73), v + l, 1.27, 1.61, green[rng.int(1, 3)])
            }
        }
    }
    g.animate('light', x - r * 0.72, top - 2, 1.41, p.mint)
}

const flyway = (x: number) => 197 - 18 * cos((x - 40) * 0.0124) + 7 * sin((x - 222) * 0.011)
const span = (x: number) => 0.5 + 0.72 * (0.5 - 0.5 * cos((x - 66) * 0.0125))
function viaduct(a: Artwork, g: Layer) {
    const { p } = a
    for (let i = 0; i <= 9; i++) {
        const x = i * 57 + 4,
            y = flyway(x),
            s = span(x)
        g.poly(
            [
                [x - 12 * s, y + 4],
                [x + 12 * s, y + 4],
                [x + 4 * s, y + 21 * s],
                [x + 8 * s, H],
                [x - 8 * s, H],
                [x - 4 * s, y + 21 * s]
            ],
            p.stone
        )
        g.rect(x - 4 * s, y + 17 * s, 2 * s, H - y, p.glass)
        g.rect(x + 3 * s, y + 14 * s, 2 * s, H - y, p.ink)
        g.line(x - 9 * s, y + 7 * s, x, y + 23 * s, p.dark, 2 * s)
        g.line(x + 9 * s, y + 7 * s, x, y + 23 * s, p.dark, 2 * s)
    }
    for (let x = 0; x < W; x += 0.83) {
        const y = flyway(x),
            s = span(x)
        g.rect(x, y, 1, 14 * s, p.dark)
        g.rect(x, y, 1.06, 7 * s, p.glass)
        g.rect(x, y + 2 * s, 1.06, 4 * s, p.shade)
        g.rect(x, y + 8 * s, 1.06, 4 * s, x % 7 < 1 ? p.ink : p.stone)
        g.rect(x, y + 3 * s, 1.06, 1.38 * s, p.mint)
        g.rect(x, y - 3 * s, 1.06, 0.87 * s, p.mint)
        if (x % 7 < 1) g.rect(x, y - 3 * s, 0.83, 3 * s, p.glass)
    }
}

export function skyTrain(a: Artwork, g: Layer, t: number) {
    const { p } = a
    const x0 = ((t * 32 + 372) % 735) - 120
    for (let k = 0; k < 5; k++) {
        const x = x0 - k * 24
        if (g.outside(x, 26)) continue
        const top: Point[] = [],
            win: Point[] = [],
            low: Point[] = []
        for (let j = -11; j <= 11; j++) {
            const u = x + j,
                v = flyway(u),
                s = span(u)
            const face = k === 0 ? max(0, (j - 2) / 9) : k === 4 ? max(0, (-j - 2) / 9) : 0
            const y = v - s * (9 - 6 * face ** 2)
            top.push([u, y])
            win.push([u, y + 2 * s])
            low.push([u, v - s * 1.61])
        }
        g.poly([...top, ...low.slice().reverse()], p.glass)
        g.path(win, p.dark, 2 * span(x))
        g.path(low, p.gold, 1.2 * span(x))
        for (let j = -9; j < 7; j += 6) g.rect(x + j, flyway(x + j) - 7 * span(x + j), 0.88, 2.6 * span(x + j), p.ink)
        if (k === 0) g.glow(x + 10, flyway(x + 10) - 1, 11, p.sun, 0.5)
    }
}
const rail = 242
export function lift(a: Artwork, g: Layer, t: number, still: boolean) {
    const { p } = a
    for (const d of [-1, 1]) {
        const q = (t * 0.054 + 0.34) % 1
        const f = q * q * (3 - 2 * q)
        const y = still ? (d < 0 ? 77 : 141) : d < 0 ? 184 - 227 * f : -43 + f * 227
        const x = rail + d * 11
        const rim = d === -1 ? p.mint : p.gold
        const steel = mix(p.glass, 0xe1fcff, 0.49)
        g.oval(x, y, 8.81, 22.31, p.ink)
        g.rect(x - 7.31, y - 14, 14.62, 28, p.ink)
        g.oval(x, y, 7.71, 21.39, p.stone)
        g.rect(x - 7.29, y - 14, 14.6, 27, p.stone)
        g.oval(x - 1.5, y - 2, 5.93, 18.1, steel)
        g.oval(x, y - 9, 6.11, 10, p.ink)
        g.fade(x - 5.99, y - 11, 12, 9, mix(p.sky, p.ink, 0.33), p.mint)
        g.oval(x - 1, y - 12, 2.78, 4.62, mix(p.ink, p.air, 0.77))
        for (let j = 0; j < 4; j++) g.rect(x - 5.36 + 2.98 * j, y - 3.93, 1.96, 2, p.sun)
        for (const h of [-9, 3, 13]) {
            g.rect(x - 7.61, y + h, 15.2, 2.48, p.ink)
            g.rect(x - 7, y + h, 14, 0.91, rim)
            g.rect(x - d * 7.3 - 2, y + h - 1, 4.13, 4.7, p.dark)
        }
        g.rect(x - 5.9, y - 1, 1.28, 14, p.glass)
        letters(g, d < 0 ? 'A' : 'B', x - 2.25, y + 6, p.dark, 0.87)
        g.rect(x - 3.75, y + 20, 7.5, 1.17, rim)
        g.glow(x, y + 20, 12, rim, 0.45, 0.75)
        g.rect(x - 3.47, y - 21, 6.97, 1, rim)
    }
}

export function skyPort(a: Artwork) {
    const { back: g, front: f, p, rng: r } = a
    g.glow(rail, 96, 132, p.mint, 0.31, 1.43)
    for (const x of [25, 142, 351, 427, 522]) gardenTower(a, g, x, 211, r.int(47, 92), r.int(18, 34), 4, false)
    for (const x of [41, 68, 183, 304, 391, 468]) {
        g.oval(x, 134, 16, 35, p.shade)
        g.rect(x - 16, 134, 32, 68, p.shade)
        for (let j = -15; j <= 15; j += 3.4) {
            const h = 34 * Math.sqrt(1 - (j / 16) ** 2)
            g.rect(x + j, 134 - h, 1.24, 65 + h, mix(p.glass, p.dark, (j + 16) / 32))
        }
    }
    // Cables continue above the viewport. Small cross-ties repeat over the
    // rails, while the stay cables fan out towards the low anchor pads.
    g.rect(rail - 3, -1, 6, 181, p.dark)
    for (let i = 0; i < 26; i++) {
        const y = i * 7
        g.line(rail - 3, y, rail + 3, y + 7, p.stone, 1.12)
        g.line(rail + 3, y, rail - 3, y + 7, p.stone, 1.12)
        g.rect(rail - 4.2, y, 8.4, 0.78, p.glass)
    }
    for (const d of [-1, 1]) {
        const x = rail + d * 20
        for (let j = 0; j < 3; j++) {
            const offset = 45 + j * 39
            g.line(x, 19 + j * 24, x + d * offset, 170, p.dark, 1.83)
            g.line(x + 0.12, 19 + j * 24, x + d * offset, 170, mix(p.stone, p.glass, 0.67), 0.92)
        }
        g.rect(x - 1.38, 0, 2.76, 177, p.ink)
        g.rect(x - 1.17, 0, 1.02, 177, p.glass)
        g.rect(rail + d * 4, 0, 0.93, 168, p.mint)
        for (let j = 0; j < 18; j++) {
            const y = 10 * j
            g.rect(x - 2, y, 4, 3, p.dark)
            g.rect(x - 2, y, 4, 0.74, p.mint)
            if (j % 5 === 0) g.animate('light', x, y, 1, p.mint)
        }
    }
    g.animate('lift', rail, 0, 1, p.mint)
    for (let j = 0; j < 3; j++) g.animate('distant', j * 124 + 59, 32 + j * 24, 2 + j, p.mint, j % 2 ? 8 : -7)
    const x = rail
    f.oval(x, 185, 51, 34, p.ink)
    f.oval(x, 175, 43, 25, p.glass)
    f.oval(x, 177, 36, 22, p.dark)
    f.fade(x - 49, 183, 98, 69, p.stone, p.ink)
    f.rect(x - 25, 146, 50, 27, p.stone)
    for (const d of [-1, 1]) {
        const u = x + d * 12
        f.rect(u - 9, 147, 18, 25, p.ink)
        f.rect(u - 9, 147, 18, 1, p.mint)
        for (let j = 0; j < 6; j++) f.rect(u - 8 + j * 2.9, 150, 1.7, 12, j % 3 === 0 ? p.glass : p.shade)
        f.rect(u - 6, 165, 12, 0.9, p.gold)
    }
    f.oval(x, 175, 49, 8, p.shade)
    f.oval(x, 171, 49, 7, p.glass)
    f.oval(x, 171, 33, 4, p.dark)
    for (let i = -46; i <= 46; i += 4) {
        const y = 179 + Math.sqrt(46 ** 2 - i ** 2) * 0.13
        f.rect(x + i, y, 3, 3, i % 3 ? p.mint : p.gold)
    }
    for (let i = -45; i <= 45; i += 3) {
        const q = i / 45,
            bend = Math.sqrt(1 - q * q) * 6
        f.rect(x + i, 184 + bend, 2.43, 48, mix(p.dark, p.glass, 0.29 - q * 0.19))
        for (let j = 0; j < 4; j++) {
            const v = 188 + j * 8.6 + bend
            f.rect(x + i, v, 3, 6, p.ink)
            f.rect(x + i, v + 1, 2.64, 3.88, i % 9 === 0 ? p.glass : p.shade)
            f.rect(x + i, v + 1, 2.64, 0.69, p.mint)
        }
    }
    f.rect(x - 22, 170, 44, 11, p.ink)
    letters(f, 'ORBIT 1', x - 20, 172, p.mint, 1)
    f.glow(x, 172, 54, p.mint, 0.27, 0.52)
    // The lower city is viewed across an elevated garden and a curved track.
    for (const u of [-4, 97, 387, 514]) gardenTower(a, f, u, 263, u === 97 ? 23 : u === 387 ? 6 : 81, 54, 5, true)
    for (const d of [-1, 1]) {
        const u = x + d * 78
        gardenTower(a, f, u, 262, d < 0 ? 76 : 103, 31, 4, true)
    }
    for (let i = 0; i < 94; i++) {
        const u = r.int(0, 512),
            v = r.int(216, 260)
        tuft(f, r, u, v, r.int(6, 17), leaves(a, 0x378364))
    }
    viaduct(a, f)
    f.animate('skytrain', 0, 0, 0, p.mint)
}
