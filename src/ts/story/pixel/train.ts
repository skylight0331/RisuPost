import { Artwork, type Layer, type Motion, W, clip, floor, mix, min, abs, sin, cos } from './paints'

const mod = (n: number, units: number) => n - floor(n / units) * units
export const crossingPhase = (t: number) => mod(t + 1.72, 21)
export function timetable(t: number) {
    const dt = mod(t + 4.76, 21)
    const u = clip(min((dt - 6.25) * 1.1, (11.76 - dt) * 1.1))
    return { dt, open: u * u * (3 - 2 * u), bell: (dt > 5.6 && dt < 6.6) || (dt > 10.46 && dt < 12.3) }
}
export function crossingGate(a: Artwork, g: Layer, m: Motion, t: number, still: boolean) {
    const { p } = a,
        { x, y, size: s, color: c, extent: n } = m
    const dt = crossingPhase(t)
    const red = dt < 11.35 || dt > 16.65
    const u = clip(min((dt - 8.96) * 0.42, (20.42 - dt) * 0.418)),
        angle = 1.362 * u * u * (3 - 2 * u)
    const d = Math.sign(n),
        len = abs(n)
    const dx = cos(angle) * d,
        dy = -sin(angle)
    const l = (start: number, stop: number, offset: number, c: number, w: number) =>
        g.line(
            x + dx * start + dy * offset,
            y + dy * start - dx * offset * d,
            x + dx * stop + dy * offset,
            y + dy * stop - dx * offset * d,
            c,
            w
        )
    for (let j = 0; j < 2; j++) {
        const on = red && (still ? j === 0 : floor(dt * 2) % 2 === j)
        const xx = x + (-14 + 23 * j) * s,
            yy = y - 56 * s
        g.oval(xx, yy, 5.2 * s, 5.35 * s, on ? 0xed2515 : 0x3d1c25)
        if (on) {
            g.oval(xx, yy, 3.88 * s, 3.71 * s, 0xff5c32)
            g.oval(xx, yy - 0.7 * s, 2.78 * s, 2.43 * s, 0xffad69)
            g.glow(xx, yy, 17 * s, 0xff3c23, 0.68)
            g.glow(xx, yy, 28 * s, 0xff3c23, 0.36, 0.35)
            if (p.wet) g.glow(xx + 5, y + 51 * s, 6 * s, 0xfc493a, 0.44, 3.4)
        } else g.rect(xx - 2 * s, yy - 3.8 * s, 4 * s, 0.87 * s, 0x863f38)
    }
    l(1, len, -1.4 * s, p.ink, 4.2 * s)
    for (let k = 0; k < len; k += 12 * s) {
        const b = min(len, k + 12.13 * s)
        l(k, b, 0, c, 2.87 * s)
        l(k, min(k + 4.36 * s, b), 0, 0x222635, 2.98 * s)
    }
    l(1, len, 1.5 * s, 0xd7b96e, 0.66 * s)
    for (let i = 1; i < 4; i++) {
        const k = len * i * 0.24
        const xx = x + dx * k,
            yy = y + dy * k + 3 * s
        g.rect(xx, yy, 1 * s, 5 * s, p.dark)
        g.rect(xx - 2 * s, yy + 4 * s, 5 * s, 4 * s, mix(c, p.hot, 0.65))
        g.rect(xx, yy + 5 * s, 2 * s, 2 * s, red ? p.sun : p.dark)
    }
    g.oval(x, y, 4.5 * s, 4.6 * s, p.ink)
    g.oval(x, y, 3.8 * s, 3.9 * s, c)
    g.oval(x, y, 1.65 * s, 1.66 * s, p.shade)
}

// The same wheelbase, stopping coordinate, and dwell time drive both the
// carriage cutouts and the platform barrier. Coordinates are in world units.
export const trainLength = (s: number) => s * 3.34
export const doorCenter = (s: number, k: number) => 276 + (trainLength(s) * k) / 3
const doorHalf = (s: number) => s * 0.198
export function carriages(a: Artwork, g: Layer, m: Motion, t: number, still: boolean) {
    const { p } = a,
        { y, size: s, color: band } = m
    const { dt, open, bell } = timetable(t)
    const route = a.is('metro', 'station')
    const w = trainLength(s),
        base = y - s
    const first = 276 - w * (2 + 1 / 6)
    const start = -5 * w - 16,
        end = W + 12
    const pos = route
        ? dt < 6
            ? first + (start - first) * (1 - dt / 6) ** 2
            : dt < 12
              ? first
              : first + (end - first) * ((dt - 12) / 6) ** 2
        : still && a.is('cyber')
          ? start
          : start + ((end - start) * (a.is('railroad') ? crossingPhase(t) : mod(t, 21))) / 10
    const shell = mix(p.glass, a.is('station') ? 0xf2dfc5 : 0x9faebb, 0.62)
    const shadow = mix(shell, p.dark, 0.51),
        frame = mix(p.ink, 0x091428, 0.4),
        bright = mix(shell, p.sun, 0.43)
    const sky = mix(p.sky, 0x74b7bc, 0.43)
    const window = mix(sky, p.gold, route ? 0.39 : 0.22)
    for (let i = 0; i < 5; i++) {
        const x = pos + i * w
        if (g.outside(x + w * 0.5, w * 0.53)) continue
        const rect = (u: number, v: number, b: number, h: number, c: number) =>
            g.rect(x + u * s, base + v * s, b * s, h * s, c)
        const rule = (u: number, v: number, b: number, z: number, c: number, h = 0.012) =>
            g.line(x + u * s, base + v * s, x + b * s, base + z * s, c, h * s)
        // Trucks and brake gear in full silhouette below the suspension.
        rect(0.08, 0.69, 3.18, 0.224, frame)
        for (let j = 0; j < 2; j++) {
            for (const k of [0.23, 0.57]) {
                const u = x + (k + 2.54 * j) * s
                g.oval(u, y - s * 0.09, s * 0.104, s * 0.105, p.ink)
                g.oval(u, y - s * 0.09, s * 0.064, s * 0.062, p.shade)
                g.oval(u, y - s * 0.09, s * 0.033, s * 0.036, p.ink)
            }
            rect(0.12 + j * 2.54, 0.868, 0.58, 0.035, shadow)
            rect(0.156 + j * 2.54, 0.866, 0.45, 0.024, p.dark)
            for (let k = 0; k < 3; k++) rect(0.805 + j * 0.839 + k * 0.256, 0.806, 0.215, 0.134, p.dark)
            rect(0.77 + j * 0.839, 0.932, 0.81, 0.016, p.stone)
        }
        rect(0, 0.08, 3.29, 0.764, frame)
        rect(0.009, 0.018, 3.27, 0.092, shadow)
        rect(0.038, 0, 3.2, 0.042, shell)
        rect(0.018, 0.09, 3.25, 0.733, shadow)
        rect(0.017, 0.135, 3.25, 0.605, shell)
        rect(0.021, 0.013, 3.226, 0.016, bright)
        rect(0.014, 0.112, 3.25, 0.017, p.stone)
        rect(0.018, 0.554, 3.25, 0.13, band)
        rect(0.019, 0.657, 3.24, 0.017, bright)
        rect(0.019, 0.801, 3.24, 0.017, mix(p.ink, shell, 0.84))
        rect(0.02, 0.75, 3.22, 0.014, mix(p.shade, shadow, 0.61))
        rect(0.015, 0.156, 3.26, 0.04, a.is('station') ? band : shadow)
        if (i !== 4) {
            rect(3.289, 0.22, 0.051, 0.52, frame)
            for (let j = 0; j < 3; j++) rect(3.303 + j * 0.011, 0.234, 0.005, 0.47, p.stone)
        }
        // Roof air conditioners and insulators are visible at crossings.
        for (const u of [0.28, 2.11]) {
            rect(u, -0.081, 0.82, 0.081, p.dark)
            rect(u + 0.02, -0.072, 0.78, 0.054, shadow)
            for (let j = 0; j < 6; j++) rect(u + 0.04 + j * 0.108, -0.07, 0.084, 0.037, p.shade)
            rect(u + 0.02, -0.082, 0.76, 0.014, bright)
        }
        if (i % 2) {
            rule(1.16, 0, 1.85, -0.21, p.ink, 0.028)
            rule(1.85, -0.21, 1.425, -0.365, shadow, 0.026)
            rule(1.424, -0.35, 1.18, -0.35, p.ink, 0.032)
            rule(1.175, -0.358, 1.623, -0.358, p.ink, 0.018)
        }
        const pane = (u: number, v: number, b: number, h: number, n: number) => {
            rect(u - 0.018, v - 0.018, b + 0.036, h + 0.036, shadow)
            rect(u - 0.012, v - 0.013, b + 0.024, h + 0.026, frame)
            rect(u, v, b, h, window)
            rect(u, v, b, 0.071, mix(window, p.gold, 0.73))
            rect(u + 0.016, v + 0.01, b - 0.032, 0.016, p.glass)
            rect(u, v + h - 0.034, b, 0.034, p.shade)
            rect(u + b * 0.72, v, 0.012, h, p.stone)
            if (b > 0.2) {
                for (let j = 0; j < 2; j++) {
                    const xx = u + 0.08 + 0.16 * j
                    rule(xx, v + 0.02, xx, v + 0.061, p.shade, 0.006)
                    rule(xx, v + 0.061, xx - 0.025, v + 0.094, p.shade, 0.007)
                    rule(xx - 0.025, v + 0.094, xx + 0.026, v + 0.094, p.shade, 0.007)
                    rule(xx + 0.026, v + 0.094, xx, v + 0.061, p.shade, 0.007)
                }
                const seed = (n + 3) * (i + 2) + floor(u * 100) * 3
                if (seed % 7 > 1) {
                    const xx = x + (u + b * (0.35 + 0.067 * (seed % 6))) * s - 0.5
                    const baseY = base + s * (v + h) - 0.5
                    const face = seed % 2 ? 1 : -1,
                        hair = seed % 3,
                        lift = (seed % 4) * 0.011
                    const yy = baseY - s * (0.104 + lift)
                    const coat = [frame, p.shade, mix(p.stone, p.dark, 0.59), mix(p.shade, band, 0.29)][seed % 4]
                    const skin = mix(p.dark, window, 0.33)
                    g.oval(xx, baseY - 0.049 * s, 0.094 * s, 0.049 * s, coat)
                    g.oval(xx, baseY - 0.072 * s, 0.04 * s, 0.041 * s, coat)
                    if (hair === 1) g.oval(xx - face * 0.022 * s, yy + 0.022 * s, 0.061 * s, 0.073 * s, frame)
                    g.oval(xx, yy, 0.046 * s, 0.054 * s, skin)
                    g.oval(xx - 0.01 * s * face, yy - 0.021 * s, 0.051 * s, 0.045 * s, frame)
                    if (hair === 2) g.oval(xx - 0.046 * s * face, yy - 0.046 * s, 0.028 * s, 0.032 * s, frame)
                    if (seed % 6 === 0) g.rect(xx - 0.068 * s, yy - 0.047 * s, 0.125 * s, 0.021 * s, coat)
                    if (seed % 5 === 2) g.rect(xx + face * 0.069 * s, yy + 0.04 * s, 0.022 * s, 0.045 * s, p.glass)
                }
            }
            if (b > 0.14) rule(u + 0.091, v + 0.015, u + 0.017, v + h * 0.55, mix(window, p.glass, 0.54), 0.022)
        }
        for (let j = 0; j < 3; j++) {
            const u = ((j + 0.5) * 3.34) / 3,
                half = doorHalf(s) / s
            for (const d of [-1, 1]) {
                if ((j === 2 && d > 0 && i === 4) || (j === 0 && d < 0 && i === 0)) continue
                pane(u + (d < 0 ? -0.512 : 0.24), 0.235, 0.262, 0.263, i * 3 + j + d)
            }
            const room = route ? open * 0.83 * half : 0
            rect(u - half - 0.02, 0.163, 2 * half + 0.04, 0.646, frame)
            rect(u - half, 0.181, 2 * half, 0.613, p.dark)
            rect(u - half, 0.11, 2 * half, 0.042, p.ink)
            rect(u - half + 0.016, 0.12, half * 0.85, 0.019, p.gold)
            rect(u + half * 0.08, 0.12, half * 0.81, 0.019, p.mint)
            rect(u - 0.046, 0.067, 0.092, 0.029, route && (bell || open > 0) ? 0xf55735 : frame)
            if (room) {
                rect(u - room, 0.19, room * 2, 0.596, mix(p.lit, 0xe5be81, 0.53))
                rect(u - room, 0.25, room * 2, 0.013, bright)
                rect(u - room, 0.302, room * 2, 0.254, frame)
                rect(u - room, 0.315, room * 2, 0.212, sky)
                rect(u - room, 0.53, room * 2, 0.01, shadow)
                rect(u - room, 0.57, room * 2, 0.122, p.dark)
                rect(u - room, 0.581, room * 2, 0.052, band)
                rect(u - room, 0.644, room * 2, 0.018, sky)
                rect(u - room, 0.702, room * 2, 0.076, shadow)
                rect(u - room, 0.763, room * 2, 0.012, bright)
                if (room > 0.081) {
                    rect(u - 0.009, 0.32, 0.018, 0.207, p.shade)
                    for (const d of [-1, 1]) {
                        rule(u + d * room * 0.47, 0.712, u + d * room * 0.86, 0.754, p.stone, 0.006)
                        rect(u + room * d * 0.49, 0.576, 0.006, 0.095, p.shade)
                        const xx = u + d * 0.032
                        const y0 = x + xx * s
                        rect(xx, 0.213, 0.006, 0.081, frame)
                        g.ring(y0, base + 0.312 * s, 0.018 * s, frame, 0.01 * s)
                        g.ring(y0, base + 0.312 * s, 0.014 * s, p.gold, 0.005 * s)
                        rect(u + d * 0.054, 0.267, 0.02, 0.02, d > 0 ? p.hot : band)
                    }
                    rect(u - 0.018, 0.689, 0.042, 0.013, p.dark)
                    rect(u - room, 0.218, room * 2, 0.012, p.sun)
                }
                for (const d of [-1, 1]) {
                    rect(u + room * d * 0.77 - 0.015, 0.218, 0.024, 0.531, p.shade)
                    rect(u + room * d * 0.77 - 0.009, 0.218, 0.013, 0.519, bright)
                }
            }
            for (const d of [-1, 1]) {
                const left = d > 0 ? u + room : u - half - room
                rect(left, 0.18, half - 0.009, 0.61, shell)
                pane(left + 0.038, 0.238, half - 0.076, 0.24, i)
                rect(left, 0.551, half - 0.01, 0.097, band)
                rect(left, 0.747, half - 0.011, 0.023, shadow)
                rect(left + half * 0.44, 0.365, 0.047, 0.018, p.sun)
            }
        }
        if (i === 4 || i === 0) {
            const u = i === 0 ? 0.026 : 2.935
            rect(u, 0.144, 0.32, 0.513, shadow)
            pane(u + 0.025, 0.19, 0.265, 0.31, 1)
            rect(u + 0.07, 0.608, 0.21, 0.054, frame)
            rect(u + 0.1, 0.616, 0.16, 0.039, i === 4 ? p.sun : 0xff4c43)
            if (i === 4) g.glow(x + w - 9, base + s * 0.61, s * 0.39, p.sun, 0.44, 0.42)
        }
    }
}

export function screenDoors(a: Artwork, g: Layer, m: Motion, t: number) {
    const { p } = a,
        { open, bell, dt } = timetable(t)
    const x = m.x,
        s = m.size,
        h = doorHalf(s)
    if (g.outside(x, 2.28 * h)) return
    const frame = 0x172331
    // The handles move with the leaves. The lock lamps remain above the opening.
    for (const d of [-1, 1]) {
        const inner = x + d * h * 0.84 * open
        const l = d < 0 ? inner - h : inner
        const out = inner + d * h
        const light = bell && floor(dt * 4) % 2 ? 0xff9644 : open > 0.01 ? 0x58e891 : 0x4d7184
        const u = x + 8 * d
        g.rect(u - 4, 51.48, 8, 2.3, light)
        if (open > 0.01 || bell) g.glow(u, 52, 9, light, 0.32, 0.49)
        // Reflections follow the surface instead of moving with the train.
        for (let k = 0; k < 2; k++) {
            g.line(l + 3 + k * 7, 142, l + 13 + k * 7, 133, mix(p.glass, 0x89c5ee, 0.42), k === 1 ? 0.53 : 1.14)
            g.line(l + 16 + k * 5, 69, l + 4 + k * 5, 80, 0xc9e9eb, k ? 0.56 : 1.56)
        }
        g.rect(inner - 1.5, 57, 3.23, 116, frame)
        g.rect(inner - 0.52, 57, 1.12, 116, 0x758a9c)
        g.rect(out - 0.76, 57, 1.46, 116, frame)
        g.rect(l, 132, h, 4, 0x148775)
        g.rect(l, 132, h, 0.75, 0xcdf0ec)
        g.rect(l, 169, h, 4, frame)
        g.rect(l + 5, 61, h - 9, 0.78, 0xbfd6e4)
        const xx = inner + d * h * 0.47
        g.rect(xx - 4.4, 114, 8.8, 10.9, 0xffebc6)
        g.rect(xx - 3.95, 114.5, 8, 4.17, 0xe09f28)
        g.line(xx, 115.2, xx, 116.52, frame, 0.81)
        g.rect(xx, 117.41, 0.8, 0.54, frame)
        for (let j = 0; j < 4; j++) g.rect(xx - 2.93, 119.7 + j * 1.12, 5.75 - (j % 2), 0.52, 0x4b596a)
        g.line(xx - 2 * d, 127, xx + 1.44 * d, 128.8, 0xf8e6a5, 0.92)
        g.line(xx - 2 * d, 130.51, xx + 1.44 * d, 128.8, 0xf8e6a5, 0.92)
    }
}
