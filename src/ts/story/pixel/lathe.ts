import { Layer, mix, round, sqrt, sin, cos, PI, max, type Point } from './paints'

// A cross section in screen space. Follow each change in radius with the
// reflection, so the narrow highlight continues across rims and shoulders.
export type Profile = [height: number, radius: number, finish?: number]
export function turned(
    g: Layer,
    x: number,
    y: number,
    section: Profile[],
    base: number,
    dark: number,
    rim: number,
    tilt = 0.18,
    gleam = 1
) {
    const sides = 40
    const path = (dx: number, h: number, r: number): Point => [x + dx * r, y + h + tilt * r * sqrt(max(0, 1 - dx * dx))]
    for (let i = 1; i < section.length; i++) {
        const [h0, w0] = section[i - 1],
            [h, w, polish = 0] = section[i]
        const body = polish > 0 ? mix(base, rim, polish) : mix(base, dark, -polish)
        for (let s = 0; s < sides; s++) {
            const q = (2 * s) / sides - 1,
                u = q + 2 / sides
            const v = s / sides
            const fill = mix(body, dark, 0.076 + (0.5 + 0.5 * cos(v * 2.4 * PI + 0.8)) * 0.79)
            const tint = mix(
                fill,
                rim,
                gleam *
                    (0.33 * Math.exp(-((v - 0.35) ** 2) * 44) +
                        (v < 0.2 ? 0.54 : 1) *
                            (0.84 * Math.exp(-((v - 0.275) ** 2) * 1380) +
                                0.36 * Math.exp(-((v - 0.902) ** 2) * 730) +
                                0.44 * Math.exp(-((v - 0.074) ** 2) * 1700)))
            )
            g.poly([path(q, h0, w0), path(u, h0, w0), path(u, h, w), path(q, h, w)], tint)
        }
    }
}
export function arc(g: Layer, x: number, y: number, rx: number, ry: number, c: number, start = 0, end = PI, w = 1) {
    const points: Point[] = []
    const n = max(6, round((end - start) * sqrt(max(rx, ry)) * 1.9))
    for (let i = 0; i <= n; i++) {
        const t = start + ((end - start) * i) / n
        points.push([x + cos(t) * rx, y + sin(t) * ry])
    }
    g.path(points, c, w)
}
