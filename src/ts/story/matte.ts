import type { Artist, MarkStroke, StageSettings } from './stageSettings'
import { hash64 } from '../storage/chatFingerprint'

export type CutStrength = 'weak' | 'normal' | 'strong'
export type Matte = {
    remove: boolean
    strength?: CutStrength
    threshold: number
    grow: number
    trim: number
    feather: number
    outline: number
    color: string
}
export type Bounds = {
    top: number
    bottom: number
    left: number
    right: number
    head: number
    center: number
    opaque: boolean
}
export type CachedSprite = {
    canvas: HTMLCanvasElement
    aspect: number
    bounds: Bounds
    alphaMap: Uint8Array
    alphaW: number
    alphaH: number
}

export const frameBounds: Bounds = { top: 0, bottom: 1, left: 0, right: 1, head: 0.33, center: 0.5, opaque: true }
export const bounded = (v: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Number.isFinite(v) ? v : min))

export function trimSettings(config: StageSettings, person: Artist = {}): Matte {
    const choose = person.outlineColor ?? config.outlineColor
    return {
        remove: person.cut === 'remove' || (person.cut !== 'keep' && config.knockout),
        strength: person.cutStrength ?? config.cutStrength ?? 'normal',
        threshold: bounded(person.threshold ?? config.threshold, 1, 130),
        grow: bounded(person.grow ?? config.grow, -10, 10),
        trim: bounded(person.trim ?? config.trim, 0, 48),
        feather: bounded(person.featherMask ?? config.featherMask, 0, 8),
        outline: bounded(person.outline ?? config.outline, 0, 12),
        color: /^#[0-9a-f]{6}$/i.test(choose) ? choose : '#ffffff'
    }
}
export const maskId = (asset: string) => hash64(asset)

type PlanarBg = {
    r0: number
    ru: number
    rv: number
    g0: number
    gu: number
    gv: number
    b0: number
    bu: number
    bv: number
    sigma: number
    cov: number
    chroma: number
}

const CUT_PRESETS: Record<
    CutStrength,
    { tol: number; close: number; neck: number; holeArea: number; holeR: number; flat: number; inner: number; enclosed: boolean }
> = {
    weak: { tol: 0.78, close: 1 / 320, neck: 1 / 60, holeArea: 0.004, holeR: 0.015, flat: 0.75, inner: 0.25, enclosed: false },
    normal: { tol: 1.0, close: 1 / 500, neck: 1 / 80, holeArea: 0.0022, holeR: 0.01, flat: 0.85, inner: 0.35, enclosed: true },
    strong: { tol: 1.4, close: 1 / 850, neck: 1 / 120, holeArea: 0.0012, holeR: 0.007, flat: 1.05, inner: 0.48, enclosed: true }
}

/** Solve 3x3 linear system via Cramer's rule for planar RGB background model C(u, v) = k0 + k1*u + k2*v. */
function solve3(a: number[], b: number[]): [number, number, number] | null {
    const det =
        a[0] * (a[4] * a[8] - a[5] * a[7]) -
        a[1] * (a[3] * a[8] - a[5] * a[6]) +
        a[2] * (a[3] * a[7] - a[4] * a[6])
    if (Math.abs(det) < 1e-8) return null
    const x0 =
        (b[0] * (a[4] * a[8] - a[5] * a[7]) -
            a[1] * (b[1] * a[8] - a[5] * b[2]) +
            a[2] * (b[1] * a[7] - a[4] * b[2])) /
        det
    const x1 =
        (a[0] * (b[1] * a[8] - a[5] * b[2]) -
            b[0] * (a[3] * a[8] - a[5] * a[6]) +
            a[2] * (a[3] * b[2] - b[1] * a[6])) /
        det
    const x2 =
        (a[0] * (a[4] * b[2] - b[1] * a[7]) -
            a[1] * (a[3] * b[2] - b[1] * a[6]) +
            b[0] * (a[3] * a[7] - a[4] * a[6])) /
        det
    if (!Number.isFinite(x0) || !Number.isFinite(x1) || !Number.isFinite(x2)) return null
    return [x0, x1, x2]
}

/** Fit planar IRLS background model on the top, left and right 2px borders
 * (weighting bottom edge at 0 so waist-up sprites touching the bottom stay intact). */
function fitPlanarBg(rgba: Uint8ClampedArray, w: number, h: number, alpha: Uint8Array): PlanarBg | null {
    if (w < 16 || h < 16) return null
    const pts: number[] = []
    const step = Math.max(1, Math.floor((w + 2 * h) / 600))
    const push = (x: number, y: number) => {
        const i = y * w + x
        if (alpha[i] > 220) pts.push(x, y, i * 4)
    }
    for (let y = 0; y < Math.min(2, h); y++) {
        for (let x = 0; x < w; x += step) push(x, y)
    }
    for (let y = 2; y < h; y += step) {
        push(0, y)
        if (w > 1) push(1, y)
        if (w > 2) push(w - 2, y)
        push(w - 1, y)
    }
    const n = pts.length / 3
    if (n < 12) return null

    // 16-bin 3D RGB histogram (4096 bins) to seed dominant border color
    const hist = new Uint32Array(4096)
    let bestBin = 0
    let bestCount = 0
    for (let k = 0; k < pts.length; k += 3) {
        const p = pts[k + 2]
        const bin = ((rgba[p] >> 4) << 8) | ((rgba[p + 1] >> 4) << 4) | (rgba[p + 2] >> 4)
        const c = ++hist[bin]
        if (c > bestCount) {
            bestCount = c
            bestBin = bin
        }
    }
    let r0 = ((bestBin >> 8) & 15) * 16 + 8
    let g0 = ((bestBin >> 4) & 15) * 16 + 8
    let b0 = (bestBin & 15) * 16 + 8
    let ru = 0,
        rv = 0,
        gu = 0,
        gv = 0,
        bu = 0,
        bv = 0

    let lim = 34
    let sigma = 0
    let cov = 0
    const residuals = new Float32Array(n)

    for (let iter = 0; iter < 4; iter++) {
        let s00 = 0,
            s01 = 0,
            s02 = 0,
            s11 = 0,
            s12 = 0,
            s22 = 0
        let rr0 = 0,
            rr1 = 0,
            rr2 = 0
        let gg0 = 0,
            gg1 = 0,
            gg2 = 0
        let bb0 = 0,
            bb1 = 0,
            bb2 = 0
        let inliers = 0
        for (let idx = 0; idx < n; idx++) {
            const x = pts[idx * 3]
            const y = pts[idx * 3 + 1]
            const p = pts[idx * 3 + 2]
            const u = x / Math.max(1, w - 1) - 0.5
            const v = y / Math.max(1, h - 1) - 0.5
            const pr = r0 + ru * u + rv * v
            const pg = g0 + gu * u + gv * v
            const pb = b0 + bu * u + bv * v
            const d = Math.max(Math.abs(rgba[p] - pr), Math.abs(rgba[p + 1] - pg), Math.abs(rgba[p + 2] - pb))
            if (d <= lim) {
                const wt = 1 / (1 + (d / Math.max(4, lim * 0.5)) ** 2)
                s00 += wt
                s01 += wt * u
                s02 += wt * v
                s11 += wt * u * u
                s12 += wt * u * v
                s22 += wt * v * v
                rr0 += wt * rgba[p]
                rr1 += wt * rgba[p] * u
                rr2 += wt * rgba[p] * v
                gg0 += wt * rgba[p + 1]
                gg1 += wt * rgba[p + 1] * u
                gg2 += wt * rgba[p + 1] * v
                bb0 += wt * rgba[p + 2]
                bb1 += wt * rgba[p + 2] * u
                bb2 += wt * rgba[p + 2] * v
                residuals[inliers++] = d
            }
        }
        cov = inliers / n
        if (inliers < 8) return null
        const mat = [s00, s01, s02, s01, s11, s12, s02, s12, s22]
        const sr = solve3(mat, [rr0, rr1, rr2])
        const sg = solve3(mat, [gg0, gg1, gg2])
        const sb = solve3(mat, [bb0, bb1, bb2])
        if (sr && sg && sb) {
            ;[r0, ru, rv] = sr
            ;[g0, gu, gv] = sg
            ;[b0, bu, bv] = sb
        } else {
            r0 = rr0 / s00
            g0 = gg0 / s00
            b0 = bb0 / s00
            ru = rv = gu = gv = bu = bv = 0
        }
        const sorted = residuals.subarray(0, inliers).slice().sort()
        const med = sorted[Math.floor(inliers * 0.5)] ?? 0
        sigma = 1.4826 * med
        lim = Math.max(8, 4 * sigma + 3)
    }

    if (cov < 0.3 || sigma > 22) return null
    const chroma = Math.max(r0, g0, b0) - Math.min(r0, g0, b0)
    return { r0, ru, rv, g0, gu, gv, b0, bu, bv, sigma, cov, chroma }
}

/** 3-4 Chamfer Distance Transform (orthogonal=3, diagonal=4) for line-gap closing & neck erosion. */
function chamferDT(mask: Uint8Array, w: number, h: number, targetValue: number): Uint16Array {
    const inf = 0x7fff
    const dt = new Uint16Array(w * h)
    for (let i = 0; i < w * h; i++) dt[i] = mask[i] === targetValue ? 0 : inf
    for (let y = 0; y < h; y++) {
        const row = y * w
        for (let x = 0; x < w; x++) {
            const i = row + x
            let d = dt[i]
            if (!d) continue
            if (x > 0 && dt[i - 1] + 3 < d) d = dt[i - 1] + 3
            if (y > 0) {
                const up = i - w
                if (dt[up] + 3 < d) d = dt[up] + 3
                if (x > 0 && dt[up - 1] + 4 < d) d = dt[up - 1] + 4
                if (x + 1 < w && dt[up + 1] + 4 < d) d = dt[up + 1] + 4
            }
            dt[i] = d
        }
    }
    for (let y = h - 1; y >= 0; y--) {
        const row = y * w
        for (let x = w - 1; x >= 0; x--) {
            const i = row + x
            let d = dt[i]
            if (!d) continue
            if (x + 1 < w && dt[i + 1] + 3 < d) d = dt[i + 1] + 3
            if (y + 1 < h) {
                const dn = i + w
                if (dt[dn] + 3 < d) d = dt[dn] + 3
                if (x > 0 && dt[dn - 1] + 4 < d) d = dt[dn - 1] + 4
                if (x + 1 < w && dt[dn + 1] + 4 < d) d = dt[dn + 1] + 4
            }
            dt[i] = d
        }
    }
    return dt
}

/** Adaptive planar cutout background removal:
 * - Planar IRLS gradient backdrop model
 * - Line-gap closing (Chamfer DT) & narrow-neck leak guard
 * - Top-weighted outer background selection (protects bottom-touching clothes/hair)
 * - Enclosed background loop removal with face/skin/torso protection
 * - Soft boundary alpha projection & color spill suppression (unmultiplication)
 */
function cutoutV2(
    rgba: Uint8ClampedArray,
    w: number,
    h: number,
    alpha: Uint8Array,
    threshold: number,
    strength: CutStrength = 'normal',
    defringeOut?: Uint8ClampedArray
) {
    const model = fitPlanarBg(rgba, w, h, alpha)
    if (!model) return
    const preset = CUT_PRESETS[strength] ?? CUT_PRESETS.normal
    const n = w * h
    const big = Math.max(w, h)
    const invW = 1 / Math.max(1, w - 1)
    const invH = 1 / Math.max(1, h - 1)

    const diff = new Uint8Array(n)
    const bgR = new Float32Array(n)
    const bgG = new Float32Array(n)
    const bgB = new Float32Array(n)
    for (let y = 0; y < h; y++) {
        const v = y * invH - 0.5
        const row = y * w
        for (let x = 0; x < w; x++) {
            const u = x * invW - 0.5
            const i = row + x
            const p = i * 4
            const br = bounded(model.r0 + model.ru * u + model.rv * v, 0, 255)
            const bg = bounded(model.g0 + model.gu * u + model.gv * v, 0, 255)
            const bb = bounded(model.b0 + model.bu * u + model.bv * v, 0, 255)
            bgR[i] = br
            bgG[i] = bg
            bgB[i] = bb
            const dr = Math.abs(rgba[p] - br)
            const dg = Math.abs(rgba[p + 1] - bg)
            const db = Math.abs(rgba[p + 2] - bb)
            diff[i] = Math.min(255, Math.round(Math.max(dr, dg, db)))
        }
    }

    // Adaptive tolerance blending noise model with user threshold slider
    const baseTol = bounded(Math.max(model.sigma * 3.2 + 6, threshold * 0.62) * preset.tol, 6, 95)
    const wall = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
        if (alpha[i] > 15 && diff[i] > baseTol) wall[i] = 1
    }

    // Close tiny 1px lineart breaks via Chamfer DT
    const closeR = Math.max(1, Math.round(big * preset.close))
    const distWall = chamferDT(wall, w, h, 1)
    const free = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
        if (distWall[i] > closeR * 3) free[i] = 1
    }

    // Label connected components of free space with top-weighted border scoring
    const labels = new Int32Array(n)
    const queue = new Int32Array(n)
    let nextLabel = 0
    const compWeight: number[] = [0]
    const compArea: number[] = [0]
    const compMinY: number[] = [h]
    const compMaxY: number[] = [0]
    const compMinX: number[] = [w]
    const compMaxX: number[] = [0]
    const compBotTouch: number[] = [0]

    for (let i = 0; i < n; i++) {
        if (!free[i] || labels[i]) continue
        const id = ++nextLabel
        let head = 0,
            tail = 0
        labels[i] = id
        queue[tail++] = i
        let wgt = 0,
            area = 0,
            minY = h,
            maxY = 0,
            minX = w,
            maxX = 0,
            bot = 0
        while (head < tail) {
            const cur = queue[head++]
            area++
            const x = cur % w
            const y = (cur - x) / w
            if (y < minY) minY = y
            if (y > maxY) maxY = y
            if (x < minX) minX = x
            if (x > maxX) maxX = x
            if (y <= closeR) wgt += 2
            else if (x <= closeR || x >= w - 1 - closeR) wgt += 2 * (1 - y / h)
            if (y >= h - 1 - closeR) bot++

            if (x > 0 && free[cur - 1] && !labels[cur - 1]) {
                labels[cur - 1] = id
                queue[tail++] = cur - 1
            }
            if (x + 1 < w && free[cur + 1] && !labels[cur + 1]) {
                labels[cur + 1] = id
                queue[tail++] = cur + 1
            }
            if (y > 0 && free[cur - w] && !labels[cur - w]) {
                labels[cur - w] = id
                queue[tail++] = cur - w
            }
            if (y + 1 < h && free[cur + w] && !labels[cur + w]) {
                labels[cur + w] = id
                queue[tail++] = cur + w
            }
        }
        compWeight.push(wgt)
        compArea.push(area)
        compMinY.push(minY)
        compMaxY.push(maxY)
        compMinX.push(minX)
        compMaxX.push(maxX)
        compBotTouch.push(bot)
    }

    const topW = Math.max(1, ...compWeight)
    const isOuterBg = new Uint8Array(n)
    const mainComp = new Uint8Array(nextLabel + 1)
    for (let id = 1; id <= nextLabel; id++) {
        if (compWeight[id] >= Math.max(4, topW * 0.28)) {
            mainComp[id] = 1
        }
    }
    for (let i = 0; i < n; i++) {
        if (mainComp[labels[i]]) isOuterBg[i] = 1
    }

    // Narrow-neck leak guard: erode outer bg, keep border-touching cores, expand back
    const neckR = Math.max(2, Math.round(big * preset.neck))
    if (big >= 120) {
        const dtOuter = chamferDT(isOuterBg, w, h, 0)
        const core = new Uint8Array(n)
        let hasCore = false
        for (let i = 0; i < n; i++) {
            if (isOuterBg[i] && dtOuter[i] >= neckR * 3) {
                core[i] = 1
                hasCore = true
            }
        }
        if (hasCore) {
            const safeBg = new Uint8Array(n)
            const distStep = new Int16Array(n)
            distStep.fill(-1)
            let head = 0,
                tail = 0
            for (let i = 0; i < n; i++) {
                if (!core[i]) continue
                const x = i % w
                const y = (i - x) / w
                if (y <= neckR + closeR + 2 || x <= neckR + closeR + 2 || x >= w - 1 - neckR - closeR - 2) {
                    safeBg[i] = 1
                    distStep[i] = 0
                    queue[tail++] = i
                }
            }
            // Flood connected cores first
            while (head < tail) {
                const cur = queue[head++]
                const x = cur % w
                const y = (cur - x) / w
                const stepVal = distStep[cur]
                const neighbors = [
                    x > 0 ? cur - 1 : -1,
                    x + 1 < w ? cur + 1 : -1,
                    y > 0 ? cur - w : -1,
                    y + 1 < h ? cur + w : -1
                ]
                for (const nb of neighbors) {
                    if (nb < 0 || !isOuterBg[nb] || safeBg[nb]) continue
                    if (core[nb] && stepVal === 0) {
                        safeBg[nb] = 1
                        distStep[nb] = 0
                        queue[tail++] = nb
                    } else if (stepVal < neckR + 2) {
                        safeBg[nb] = 1
                        distStep[nb] = stepVal + 1
                        queue[tail++] = nb
                    }
                }
            }
            if (tail > 0) {
                isOuterBg.set(safeBg)
            }
        }
    }

    // Recover the 1..closeR non-wall band directly touching outer background
    const bgMask = new Uint8Array(isOuterBg)
    {
        let head = 0,
            tail = 0
        const steps = new Uint8Array(n)
        for (let i = 0; i < n; i++) {
            if (bgMask[i]) {
                queue[tail++] = i
                steps[i] = 1
            }
        }
        const maxExpand = closeR + 1
        while (head < tail) {
            const cur = queue[head++]
            const st = steps[cur]
            if (st > maxExpand) continue
            const x = cur % w
            const y = (cur - x) / w
            const neighbors = [
                x > 0 ? cur - 1 : -1,
                x + 1 < w ? cur + 1 : -1,
                y > 0 ? cur - w : -1,
                y + 1 < h ? cur + w : -1
            ]
            for (const nb of neighbors) {
                if (nb < 0 || bgMask[nb] || wall[nb]) continue
                bgMask[nb] = 1
                steps[nb] = st + 1
                queue[tail++] = nb
            }
        }
    }

    // Estimate rough foreground bbox for face/torso hole protection
    let fgMinY = h,
        fgMaxY = 0,
        fgMinX = w,
        fgMaxX = 0,
        fgCount = 0
    for (let i = 0; i < n; i++) {
        if (!bgMask[i] && alpha[i] > 15) {
            const x = i % w
            const y = (i - x) / w
            if (y < fgMinY) fgMinY = y
            if (y > fgMaxY) fgMaxY = y
            if (x < fgMinX) fgMinX = x
            if (x > fgMaxX) fgMaxX = x
            fgCount++
        }
    }

    // Safety guard: abort if background removed almost everything (<3% fg) or nothing (<1% bg)
    const removedOuter = n - fgCount
    if (fgCount < n * 0.03 || removedOuter < n * 0.01) return

    // Enclosed hole removal:
    // 1) Saturated chromakey backdrop (green/blue/mint screen): cleanly punch matching interior gaps
    // 2) Neutral/white backdrop: remove clearly-enclosed large arm-torso background loops while
    //    strictly protecting eyes, head box, skin-bordered pockets and small white cloth highlights.
    const fgH = Math.max(1, fgMaxY - fgMinY)
    const headBottom = fgMinY + fgH * 0.3
    const headCx = (fgMinX + fgMaxX) * 0.5
    const headHalfW = (fgMaxX - fgMinX) * 0.24

    if (model.chroma > 35 && removedOuter > n * 0.06) {
        const chromaTol = Math.min(28, baseTol * 0.72)
        for (let i = 0; i < n; i++) {
            if (!bgMask[i] && diff[i] <= chromaTol) bgMask[i] = 1
        }
    } else if (preset.enclosed) {
        const minHoleArea = Math.max(24, Math.round(n * preset.holeArea))
        const maxHoleArea = Math.round(fgCount * 0.14)
        for (let id = 1; id <= nextLabel; id++) {
            if (mainComp[id]) continue
            const area = compArea[id]
            if (area < minHoleArea || area > maxHoleArea) continue
            // Protect bottom-edge touching regions (white skirts/shirts)
            if (compBotTouch[id] > w * 0.1) continue
            const cy = (compMinY[id] + compMaxY[id]) * 0.5
            const cx = (compMinX[id] + compMaxX[id]) * 0.5
            // Protect head/face region (eyes, teeth, glasses glare)
            if (cy < headBottom && Math.abs(cx - headCx) < headHalfW * 1.45) continue
            // Protect central torso column unless strength is strong
            if (strength !== 'strong' && Math.abs(cx - headCx) < headHalfW * 0.9 && cy > headBottom && cy < fgMinY + fgH * 0.85)
                continue
            // Verify internal flatness & low color diff to planar bg
            let dSum = 0
            let cnt = 0
            for (let y = compMinY[id]; y <= compMaxY[id]; y++) {
                const row = y * w
                for (let x = compMinX[id]; x <= compMaxX[id]; x++) {
                    const idx = row + x
                    if (labels[idx] === id) {
                        dSum += diff[idx]
                        cnt++
                    }
                }
            }
            if (!cnt || dSum / cnt > baseTol * preset.flat) continue
            for (let y = compMinY[id]; y <= compMaxY[id]; y++) {
                const row = y * w
                for (let x = compMinX[id]; x <= compMaxX[id]; x++) {
                    const idx = row + x
                    if (labels[idx] === id) bgMask[idx] = 1
                }
            }
        }
    }

    // Apply hard background zeroing
    for (let i = 0; i < n; i++) {
        if (bgMask[i]) alpha[i] = 0
    }

    // Soft alpha boundary refinement + color spill suppression (unmultiplication)
    // Eliminates bright/colored fringe halo on anti-aliased hair and line edges!
    const edgeTol = Math.min(48, baseTol * 1.55)
    for (let y = 1; y < h - 1; y++) {
        const row = y * w
        for (let x = 1; x < w - 1; x++) {
            const i = row + x
            if (bgMask[i] || alpha[i] < 16) continue
            // Only process pixels directly adjacent to removed background
            if (!bgMask[i - 1] && !bgMask[i + 1] && !bgMask[i - w] && !bgMask[i + w]) continue
            if (diff[i] > edgeTol) continue
            // Find strongest pure-foreground color in 5x5 neighborhood
            let bestFd = 38
            let fr = 0,
                fg = 0,
                fb = 0
            for (let dy = -2; dy <= 2; dy++) {
                const ny = y + dy
                if (ny < 0 || ny >= h) continue
                const nrow = ny * w
                for (let dx = -2; dx <= 2; dx++) {
                    const nx = x + dx
                    if (nx < 0 || nx >= w) continue
                    const ni = nrow + nx
                    if (bgMask[ni]) continue
                    if (diff[ni] > bestFd) {
                        bestFd = diff[ni]
                        fr = rgba[ni * 4]
                        fg = rgba[ni * 4 + 1]
                        fb = rgba[ni * 4 + 2]
                    }
                }
            }
            if (bestFd <= 38) continue
            const p = i * 4
            const br = bgR[i],
                bg = bgG[i],
                bb = bgB[i]
            const vfr = fr - br,
                vfg = fg - bg,
                vfb = fb - bb
            const len2 = vfr * vfr + vfg * vfg + vfb * vfb
            if (len2 < 400) continue
            const vcr = rgba[p] - br,
                vcg = rgba[p + 1] - bg,
                vcb = rgba[p + 2] - bb
            const a = bounded((vcr * vfr + vcg * vfg + vcb * vfb) / len2, 0, 1)
            if (a < 0.04) {
                alpha[i] = 0
            } else if (a < 0.96) {
                alpha[i] = Math.round(alpha[i] * a)
                if (defringeOut) {
                    defringeOut[p] = Math.round(bounded(br + vcr / a, 0, 255))
                    defringeOut[p + 1] = Math.round(bounded(bg + vcg / a, 0, 255))
                    defringeOut[p + 2] = Math.round(bounded(bb + vcb / a, 0, 255))
                }
            }
        }
    }
}

/** Octagonal Alternating 4-Neighbor / 8-Neighbor Morphological Dilation
 * Produces smooth, rounded sticker-style white outlines instead of boxy square corners. */
function dilateOctagonal(src: Uint8Array, w: number, h: number, radius: number): Uint8Array {
    if (radius < 1) return src
    let cur = new Uint8Array(src)
    let next = new Uint8Array(w * h)
    for (let pass = 0; pass < radius; pass++) {
        const diag = (pass & 1) === 1
        for (let y = 0; y < h; y++) {
            const row = y * w
            const y0 = y > 0 ? row - w : row
            const y2 = y + 1 < h ? row + w : row
            for (let x = 0; x < w; x++) {
                const i = row + x
                const xl = x > 0 ? x - 1 : 0
                const xr = x + 1 < w ? x + 1 : w - 1
                let m = cur[i]
                if (cur[row + xl] > m) m = cur[row + xl]
                if (cur[row + xr] > m) m = cur[row + xr]
                if (cur[y0 + x] > m) m = cur[y0 + x]
                if (cur[y2 + x] > m) m = cur[y2 + x]
                if (diag) {
                    if (cur[y0 + xl] > m) m = cur[y0 + xl]
                    if (cur[y0 + xr] > m) m = cur[y0 + xr]
                    if (cur[y2 + xl] > m) m = cur[y2 + xl]
                    if (cur[y2 + xr] > m) m = cur[y2 + xr]
                }
                next[i] = m
            }
        }
        const tmp = cur
        cur = next
        next = tmp
    }
    return cur
}

// Square morphology in linear time for expand/shrink/soft feather passes.
function filter(src: Uint8Array, w: number, h: number, r: number, type: 'expand' | 'shrink' | 'soft') {
    if (r < 1) return src
    const temp = new Uint8Array(w * h)
    const queue = new Int32Array(Math.max(w, h))
    const pass = (a: Uint8Array, out: Uint8Array, length: number, count: number, step: number, pitch: number) => {
        for (let y = 0; y < count; y++) {
            let head = 0,
                end = 0,
                j = 0,
                total = 0,
                from = 0
            const off = y * pitch
            for (let i = 0; i < length; i++) {
                const right = Math.min(length - 1, i + r),
                    left = Math.max(0, i - r)
                if (type === 'soft') {
                    while (j <= right) total += a[off + j++ * step]
                    while (from < left) total -= a[off + from++ * step]
                    out[off + i * step] = Math.round(total / (right - left + 1))
                } else {
                    while (j <= right) {
                        const value = a[off + j * step]
                        while (end > head) {
                            const last = a[off + queue[end - 1] * step]
                            if (type === 'expand' ? last >= value : last <= value) break
                            end--
                        }
                        queue[end++] = j++
                    }
                    while (head < end && queue[head] < left) head++
                    out[off + i * step] = a[off + queue[head] * step]
                }
            }
        }
    }
    pass(src, temp, w, h, 1, w)
    const result = new Uint8Array(w * h)
    pass(temp, result, h, w, w, 1)
    return result
}

function paintMask(alpha: Uint8Array, rgba: Uint8ClampedArray, w: number, h: number, stroke: MarkStroke) {
    const radius = bounded(Math.round(stroke.size * Math.min(w, h) * 0.5), 1, Math.ceil(Math.min(w, h) * 0.25))
    const circle = (cx: number, cy: number) => {
        for (let y = Math.max(0, cy - radius); y < Math.min(h, cy + radius + 1); y++) {
            const wide = Math.floor(Math.sqrt(radius ** 2 - (y - cy) ** 2))
            for (let x = Math.max(0, cx - wide); x < Math.min(w, cx + wide + 1); x++) {
                const i = y * w + x
                alpha[i] = stroke.restore ? rgba[i * 4 + 3] : 0
            }
        }
    }
    let lastX = 0,
        lastY = 0
    for (let i = 0; i + 1 < stroke.xy.length; i += 2) {
        const x = Math.round(bounded(stroke.xy[i], 0, 1) * (w - 1)),
            y = Math.round(bounded(stroke.xy[i + 1], 0, 1) * (h - 1))
        const steps = i ? Math.max(1, Math.ceil(Math.hypot(x - lastX, y - lastY) / Math.max(1, radius * 0.45))) : 1
        for (let j = 1; j <= steps; j++)
            circle(Math.round(lastX + ((x - lastX) * j) / steps), Math.round(lastY + ((y - lastY) * j) / steps))
        lastX = x
        lastY = y
    }
}

export function matte(
    rgba: Uint8ClampedArray,
    w: number,
    h: number,
    opt: Matte,
    brush: MarkStroke[] = [],
    defringeOut?: Uint8ClampedArray
) {
    let alpha: Uint8Array = new Uint8Array(w * h)
    let clear = 0
    for (let i = 0; i < w * h; i++) {
        const value = rgba[i * 4 + 3]
        alpha[i] = value
        if (value < 8) clear++
    }
    const k = Math.max(w, h) / 800
    // Never mangle already-transparent PNGs
    if (opt.remove && clear < w * h * 0.03) {
        cutoutV2(rgba, w, h, alpha, opt.threshold, opt.strength ?? 'normal', defringeOut)
    }
    const trim = opt.remove ? Math.min(Math.floor(Math.min(w, h) * 0.22), Math.round(opt.trim * k)) : 0
    if (trim)
        for (let y = 0; y < h; y++) {
            if (y < trim || y >= h - trim) alpha.fill(0, y * w, (y + 1) * w)
            else {
                alpha.fill(0, y * w, y * w + trim)
                alpha.fill(0, (y + 1) * w - trim, (y + 1) * w)
            }
        }
    if (opt.remove && opt.grow)
        alpha = filter(alpha, w, h, Math.ceil(Math.abs(opt.grow) * k), opt.grow > 0 ? 'expand' : 'shrink')
    for (const stroke of brush) paintMask(alpha, rgba, w, h, stroke)
    if ((opt.remove || brush.length) && opt.feather) alpha = filter(alpha, w, h, Math.ceil(opt.feather * k), 'soft')
    return {
        alpha,
        border: opt.outline ? dilateOctagonal(alpha, w, h, Math.max(1, Math.ceil(opt.outline * k))) : undefined,
        bounds: measure(alpha, w, h)
    }
}

/** Subject extents and an estimate of the head from the upper silhouette. */
export function measure(alpha: Uint8Array, w: number, h: number): Bounds {
    let top = h,
        bottom = -1,
        left = w,
        right = -1,
        count = 0
    const lines: { a: number; b: number; width: number }[] = []
    for (let y = 0; y < h; y++) {
        let a = w,
            b = -1,
            n = 0
        for (let x = 0; x < w; x++)
            if (alpha[y * w + x] > 100) {
                if (x < a) a = x
                b = x
                n++
            }
        count += n
        lines.push({ a, b, width: n })
        if (n < Math.max(1, w * 0.008)) continue
        left = Math.min(left, a)
        right = Math.max(right, b)
        top = Math.min(top, y)
        bottom = y
    }
    if (top >= bottom || left >= right || count > w * h * 0.975)
        return { ...frameBounds, head: bounded((w / h) * 0.49, 0.2, 0.6) }
    const height = bottom - top + 1
    const crown = lines.slice(top + Math.floor(height * 0.06), top + Math.ceil(height * 0.25))
    const xs = crown
        .filter((c) => c.width > 0)
        .map((c) => (c.a + c.b) / 2)
        .sort((a, b) => a - b)
    const center = xs[Math.floor(xs.length / 2)] ?? (left + right) / 2
    const widths = crown.map((c) => c.width).sort((a, b) => a - b)
    const breadth = widths[Math.floor(widths.length * 0.62)] ?? right - left
    const head = bounded((breadth * 1.06) / height, 0.12, 0.5)
    return {
        top: top / h,
        bottom: (bottom + 1) / h,
        left: left / w,
        right: (right + 1) / w,
        center: center / w,
        head: (head * height) / h,
        opaque: false
    }
}

function buildAlphaHitMap(alpha: Uint8Array, sw: number, sh: number) {
    const alphaH = Math.min(128, sh)
    const alphaW = Math.max(1, Math.round((sw * alphaH) / Math.max(1, sh)))
    const map = new Uint8Array(alphaW * alphaH)
    for (let y = 0; y < alphaH; y++) {
        const sy = Math.min(sh - 1, Math.floor((y * sh) / alphaH))
        for (let x = 0; x < alphaW; x++) {
            const sx = Math.min(sw - 1, Math.floor((x * sw) / alphaW))
            map[y * alphaW + x] = alpha[sy * sw + sx]
        }
    }
    return { alphaMap: map, alphaW, alphaH }
}

const spriteCache = new Map<string, CachedSprite>()
const SPRITE_CACHE_LIMIT = 96

const decodedImageCache = new Map<string, HTMLImageElement>()
const pendingImageLoads = new Map<string, Promise<HTMLImageElement>>()
const IMAGE_CACHE_LIMIT = 96

export function peekCachedSprite(cacheKey: string): CachedSprite | undefined {
    const hit = spriteCache.get(cacheKey)
    if (hit) {
        spriteCache.delete(cacheKey)
        spriteCache.set(cacheKey, hit)
    }
    return hit
}

export function loadSpriteImage(
    file: string,
    resolveUrl: (file: string) => Promise<string>
): Promise<HTMLImageElement> {
    const hit = decodedImageCache.get(file)
    if (hit && hit.complete && hit.naturalWidth > 0) {
        decodedImageCache.delete(file)
        decodedImageCache.set(file, hit)
        return Promise.resolve(hit)
    }
    const inflight = pendingImageLoads.get(file)
    if (inflight) return inflight
    const job = (async () => {
        const src = await resolveUrl(file)
        if (!src) throw Error('image')
        const img = new Image()
        img.decoding = 'async'
        img.src = src
        await img.decode()
        decodedImageCache.set(file, img)
        if (decodedImageCache.size > IMAGE_CACHE_LIMIT) {
            const oldest = decodedImageCache.keys().next().value
            if (oldest) decodedImageCache.delete(oldest)
        }
        return img
    })()
    pendingImageLoads.set(file, job)
    job.finally(() => {
        if (pendingImageLoads.get(file) === job) pendingImageLoads.delete(file)
    })
    return job
}

export function prewarmSprite(
    file: string,
    cacheKey: string,
    opt: Matte,
    brush: MarkStroke[],
    resolveUrl: (file: string) => Promise<string>
) {
    if (!file || spriteCache.has(cacheKey)) return
    void loadSpriteImage(file, resolveUrl)
        .then((img) => {
            if (!spriteCache.has(cacheKey)) getCachedSprite(cacheKey, img, opt, brush)
        })
        .catch(() => {})
}

export function clearSpriteCache() {
    for (const entry of spriteCache.values()) {
        entry.canvas.width = entry.canvas.height = 1
    }
    spriteCache.clear()
}

export function getCachedSprite(
    cacheKey: string,
    image: HTMLImageElement,
    opt: Matte,
    brush: MarkStroke[]
): CachedSprite {
    const hit = spriteCache.get(cacheKey)
    if (hit) {
        spriteCache.delete(cacheKey)
        spriteCache.set(cacheKey, hit)
        return hit
    }
    const canvas = document.createElement('canvas')
    const { bounds, alphaMap, alphaW, alphaH } = paintSpriteDetailed(canvas, image, opt, brush)
    const entry: CachedSprite = {
        canvas,
        aspect: image.naturalWidth / Math.max(1, image.naturalHeight),
        bounds,
        alphaMap,
        alphaW,
        alphaH
    }
    spriteCache.set(cacheKey, entry)
    if (spriteCache.size > SPRITE_CACHE_LIMIT) {
        const oldest = spriteCache.keys().next().value
        if (oldest) {
            const old = spriteCache.get(oldest)
            if (old) old.canvas.width = old.canvas.height = 1
            spriteCache.delete(oldest)
        }
    }
    return entry
}

export function paintSpriteDetailed(
    canvas: HTMLCanvasElement,
    image: HTMLImageElement,
    opt: Matte,
    brush: MarkStroke[]
) {
    const w = image.naturalWidth,
        h = image.naturalHeight
    if (!w || !h || w * h > 80000000) throw Error('image')
    // Cap working mask resolution to 640px (~2.25x faster Chamfer DT/BFS with identical edge clarity)
    const workMax = opt.remove || opt.outline || brush.length ? 640 : 256
    const k = Math.min(1, workMax / Math.max(w, h))
    const sw = Math.max(1, Math.round(w * k)),
        sh = Math.max(1, Math.round(h * k))
    const work = document.createElement('canvas')
    work.width = sw
    work.height = sh
    const probe = work.getContext('2d', { willReadFrequently: true })
    probe.drawImage(image, 0, 0, sw, sh)
    const buffer = probe.getImageData(0, 0, sw, sh)
    const data = buffer.data
    const pixelCount = sw * sh

    // Quick transparency detection so already-transparent PNG/WebP sprites take a 15x faster path
    let clear = 0
    for (let i = 0; i < pixelCount; i++) {
        if (data[i * 4 + 3] < 8) clear++
    }
    const alreadyTransparent = clear >= pixelCount * 0.03
    const needsMaskWrite =
        brush.length > 0 ||
        (opt.remove && (!alreadyTransparent || opt.trim > 0 || opt.grow !== 0 || opt.feather > 0))

    let alpha: Uint8Array
    let border: Uint8Array | undefined
    let bounds: Bounds
    let defringed: Uint8ClampedArray | undefined

    if (!needsMaskWrite) {
        alpha = new Uint8Array(pixelCount)
        for (let i = 0; i < pixelCount; i++) alpha[i] = data[i * 4 + 3]
        const scale = Math.max(sw, sh) / 800
        border = opt.outline ? dilateOctagonal(alpha, sw, sh, Math.max(1, Math.ceil(opt.outline * scale))) : undefined
        bounds = measure(alpha, sw, sh)
    } else {
        defringed = new Uint8ClampedArray(data)
        const res = matte(data, sw, sh, opt, brush, defringed)
        alpha = res.alpha
        border = res.border
        bounds = res.bounds
    }

    // Cap output canvas to 1440px / 1.5MP — crisp on 1080p/1440p displays while cutting RAM & WebGL upload by ~4x
    const factor = Math.min(1, 1440 / Math.max(w, h), Math.sqrt(1500000 / (w * h)))
    const width = (canvas.width = Math.max(1, Math.round(w * factor)))
    const height = (canvas.height = Math.max(1, Math.round(h * factor)))
    const dst = canvas.getContext('2d')
    dst.imageSmoothingEnabled = true
    dst.imageSmoothingQuality = 'high'
    dst.drawImage(image, 0, 0, width, height)
    if (needsMaskWrite && defringed) {
        for (let i = 0; i < alpha.length; i++) {
            data[i * 4] = defringed[i * 4]
            data[i * 4 + 1] = defringed[i * 4 + 1]
            data[i * 4 + 2] = defringed[i * 4 + 2]
            data[i * 4 + 3] = alpha[i]
        }
        probe.putImageData(buffer, 0, 0)
        // Use defringed edge RGB where alpha was softened, and preserve crisp original RGB in solid interior
        dst.globalCompositeOperation = 'destination-in'
        dst.drawImage(work, 0, 0, width, height)
    }
    if (border) {
        const value = parseInt(opt.color.slice(1), 16)
        const r = value >> 16
        const g = (value >> 8) & 255
        const bCol = value & 255
        for (let i = 0; i < alpha.length; i++) {
            data[i * 4] = r
            data[i * 4 + 1] = g
            data[i * 4 + 2] = bCol
            data[i * 4 + 3] = border[i]
        }
        probe.putImageData(buffer, 0, 0)
        dst.globalCompositeOperation = 'destination-over'
        dst.drawImage(work, 0, 0, width, height)
    }
    dst.globalCompositeOperation = 'source-over'
    work.width = work.height = 1
    const hit = buildAlphaHitMap(border ?? alpha, sw, sh)
    return { bounds, ...hit }
}

export function paintSprite(canvas: HTMLCanvasElement, image: HTMLImageElement, opt: Matte, brush: MarkStroke[]) {
    return paintSpriteDetailed(canvas, image, opt, brush).bounds
}

export function placement(
    w: number,
    h: number,
    ratio: number,
    b: Bounds,
    profile: Artist,
    config: StageSettings,
    side: number,
    active: boolean,
    count: number,
    mirror: boolean,
    zoom = 1
) {
    const narrow = bounded((0.95 - w / Math.max(1, h)) / 0.45, 0, 1)
    const top = bounded(config.headTop / 100 + (count > 1 ? 0.055 : 0) * narrow, 0, 0.38)
    const height = Math.max(0.05, b.bottom - b.top)
    const lower = Math.min(config.minScale, config.maxScale) / 100
    const upper = Math.max(config.minScale, config.maxScale) / 100
    const headHeight = Math.max(0.1, b.head)
    const target =
        config.align === 'head'
            ? bounded(config.headSize / (headHeight * 100), lower, upper)
            : config.align === 'native'
              ? 1
              : bounded((1 - top) / height, lower, upper)
    const spread = count > 2 ? 0.32 : count > 1 ? 0.235 : 0.18
    const x = 0.5 + side * spread + (profile.x ?? 0) / 100
    const subjectWidth = Math.max(0.1, b.right - b.left) * ratio
    const room = count > 2 ? 0.38 - 0.072 * narrow : count > 1 ? 0.56 - 0.134 * narrow : 0.97
    const cap = (room * w) / Math.min(subjectWidth, b.opaque ? subjectWidth : Math.max(0.95 * headHeight, 0.2))
    const balanced = count > 1 && !b.opaque && config.align === 'height' ? 1 - narrow * (count === 2 ? 0.085 : 0.13) : 1
    const length =
        (Math.min(h * target * balanced * (active ? 1 + config.enlarge / 100 : 1) * zoom, cap) *
            (profile.zoom ?? 100)) /
        100
    const width = length * ratio
    const center = config.center ? b.center : 0.5
    const left = w * x - width * (mirror ? 1 - center : center)
    const gap = Math.max(0, h * (1 - top) - length * height)
    const y = top * h + gap * (config.align === 'head' ? 0.08 : 0.34) - b.top * length + (h * (profile.y ?? 0)) / 100
    return {
        left,
        top: y,
        width,
        height: length,
        head: (b.top + b.head * 0.6) * length,
        center: width * (mirror ? 1 - center : center)
    }
}
