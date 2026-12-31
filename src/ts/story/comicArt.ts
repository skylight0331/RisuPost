import type { Box, Cut } from './edition'
import type { Sheet } from './comicLayout'

/** Local image references and framing only. These snapshots never enter
 * a prompt, a picture request, or the export. */
export type Framing = { ref: string; crop?: Box; fit: boolean; zoom: number; x: number; y: number }
export const historySize = 12

export function camera(cut: Cut): Framing | undefined {
    if (!cut.ref) return
    const { ref, fit, zoom, x, y, crop } = cut
    return { ref, crop: crop ? { ...crop } : undefined, fit, zoom, x, y }
}
function same(a?: Framing, b?: Framing) {
    return (
        a?.ref === b?.ref &&
        a?.fit === b?.fit &&
        a?.zoom === b?.zoom &&
        a?.x === b?.x &&
        a?.y === b?.y &&
        a?.crop?.x === b?.crop?.x &&
        a?.crop?.y === b?.crop?.y &&
        a?.crop?.w === b?.crop?.w &&
        a?.crop?.h === b?.crop?.h
    )
}
function unique(items: (Framing | undefined)[], active?: Framing) {
    const out: Framing[] = []
    for (const item of items) {
        if (!item?.ref || same(item, active) || out.some((row) => same(row, item))) continue
        out.push(item)
        if (out.length >= historySize) break
    }
    return out
}
export function freshFraming(ref: string, crop?: Box, fit = false): Framing {
    return { ref, crop: crop ? { ...crop } : undefined, zoom: 1, x: 50, y: 50, fit }
}

/** Return a new cut to support page-wide replacements atomically.
 * Swapping back remembers the current crop even after a save/reopen. */
export function replaceArt(cut: Cut, next?: Framing): Cut {
    const past = unique([camera(cut), ...(cut.past ?? [])], next)
    return {
        ...cut,
        ...(next ?? { ref: undefined }),
        crop: next?.crop ? { ...next.crop } : undefined,
        textOnly: next ? false : cut.textOnly,
        past: past.length ? past : undefined
    }
}

/** Keep a newly generated alternative even when the user prefers the
 * original. Avoid retaining deleted gallery links or duplicating binaries. */
export function keepAlternative(cut: Cut, alt: Framing) {
    const past = unique([alt, ...(cut.past ?? [])], camera(cut))
    cut.past = past.length ? past : undefined
}

export function relatedFrames(sheet: Sheet, chosen: Cut, version: Framing) {
    const linked = new Map<string, Framing>()
    if (!version?.ref || !chosen.past?.some((item) => same(item, version))) return linked
    linked.set(chosen.id, version)
    if (!version.crop) return linked
    for (const { cut } of sheet.frames) {
        if (cut.id === chosen.id || cut.textOnly || cut.ref === version.ref) continue
        const other = cut.past?.find((item) => item.ref === version.ref && item.crop)
        if (other) linked.set(cut.id, other)
    }
    return linked
}

export function sampleFrame(sheet: Sheet, cut: Cut, art?: Framing, letters = true): Sheet {
    const view = sheet.frames.find((frame) => frame.cut.id === cut.id)?.box
    const w = Math.max(1, Math.round(view?.w ?? 1080)),
        h = Math.max(1, Math.round(view?.h ?? 1440))
    return {
        number: sheet.number,
        w,
        h,
        frames: [
            {
                box: { x: 0, y: 0, w, h },
                cut: {
                    ...cut,
                    ...(art ?? {}),
                    crop: art ? art.crop : cut.crop,
                    textOnly: art ? false : cut.textOnly,
                    letters: letters ? cut.letters : [],
                    past: undefined
                }
            }
        ]
    }
}
