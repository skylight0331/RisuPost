import type { Cut, Episode } from './edition'
import { mangaSheet, webtoonBatchSheet, type Sheet } from './comicLayout'
import { freshFraming, replaceArt } from './comicArt'
import { placePage } from './printPlan'

export type RenderGroup = { key: string; number: number; sheet?: Sheet; cuts: Cut[]; partial?: boolean }
export type EmptyFrameOptions = {
    bundleWebtoon?: boolean
    bundlePartial?: boolean
    maxBundle?: number
}

function balancedChunkSizes(total: number, maxBundle: number): number[] {
    if (total <= 0) return []
    const cap = Math.max(2, Math.min(4, Math.floor(maxBundle)))
    const groups = Math.ceil(total / cap)
    const base = Math.floor(total / groups)
    const extra = total % groups
    return Array.from({ length: groups }, (_, i) => base + (i < extra ? 1 : 0))
}

/** Never overwrite a letter-only panel or a placed image, even if it
 * shares a manga page with a missing drawing. */
export function emptyFrames(work: Episode, sheets: Sheet[], pages: boolean, options?: EmptyFrameOptions) {
    const empty = (cut: Cut) => !cut.ref && !cut.textOnly
    if (pages && work.format === 'manga') {
        const groups: RenderGroup[] = []
        for (const sheet of sheets) {
            const cuts = sheet.frames.map((f) => f.cut)
            if (!cuts.length) continue
            if (cuts.every(empty)) {
                groups.push({ key: 'page/' + cuts.map((c) => c.id).join('/'), number: sheet.number, sheet, cuts })
            } else if (options?.bundlePartial) {
                const missing = cuts.filter(empty)
                if (missing.length >= 2) {
                    const partialSheet = mangaSheet(missing, sheet.number, work.rtl, work.layout)
                    groups.push({
                        key: 'page-partial/' + missing.map((c) => c.id).join('/'),
                        number: sheet.number,
                        sheet: partialSheet,
                        cuts: missing,
                        partial: true
                    })
                } else if (missing.length === 1) {
                    const cut = missing[0]
                    groups.push({
                        key: 'panel/' + cut.id,
                        number: work.cuts.indexOf(cut) + 1,
                        cuts: [cut]
                    })
                }
            }
        }
        return groups
    }
    if (pages && work.format === 'webtoon' && options?.bundleWebtoon) {
        const maxBundle = options.maxBundle ?? 4
        const groups: RenderGroup[] = []
        let batchNo = 0
        // Group consecutive runs of empty panels into balanced 2–4 panel sheets.
        let run: Cut[] = []
        const flushRun = () => {
            if (!run.length) return
            if (run.length === 1) {
                const cut = run[0]
                groups.push({ key: 'panel/' + cut.id, number: work.cuts.indexOf(cut) + 1, cuts: [cut] })
            } else {
                let offset = 0
                for (const size of balancedChunkSizes(run.length, maxBundle)) {
                    const slice = run.slice(offset, offset + size)
                    offset += size
                    if (slice.length === 1) {
                        const cut = slice[0]
                        groups.push({ key: 'panel/' + cut.id, number: work.cuts.indexOf(cut) + 1, cuts: [cut] })
                    } else {
                        batchNo++
                        groups.push({
                            key: 'strip/' + slice.map((c) => c.id).join('/'),
                            number: batchNo,
                            sheet: webtoonBatchSheet(slice, batchNo),
                            cuts: slice
                        })
                    }
                }
            }
            run = []
        }
        for (const cut of work.cuts) {
            if (empty(cut)) run.push(cut)
            else flushRun()
        }
        flushRun()
        return groups
    }
    return work.cuts.flatMap((cut, i) =>
        empty(cut) ? [{ key: 'panel/' + cut.id, number: i + 1, cuts: [cut] }] : []
    ) as RenderGroup[]
}

export function attachDrawing(work: Episode, group: RenderGroup, ref: string) {
    if (!ref || !group.cuts.length) throw Error('image')
    const targets = new Set(group.cuts.map((c) => c.id))
    const current = work.cuts.filter((c) => targets.has(c.id))
    if (current.length !== group.cuts.length || current.some((c) => !!c.ref || c.textOnly)) throw Error('changed')
    if (group.sheet) {
        if (
            group.sheet.frames.length !== current.length ||
            group.sheet.frames.some((v, i) => v.cut.id !== current[i].id)
        )
            throw Error('changed')
        work.cuts = placePage(work.cuts, group.sheet, ref)
    } else Object.assign(current[0], replaceArt(current[0], freshFraming(ref, undefined, current[0].fit)))
}

export async function renderQueue<T extends RenderGroup>(
    items: T[],
    signal: AbortSignal,
    ops: {
        persist: () => Promise<boolean>
        active: (item: T) => boolean
        render: (item: T, valid: () => boolean) => Promise<string>
        attach: (item: T, ref: string) => void
        progress: (complete: number, item?: T) => void
    }
) {
    if (!items.length || new Set(items.map((a) => a.key)).size !== items.length) throw Error('changed')
    signal.throwIfAborted()
    if (!(await ops.persist())) throw Error('save')
    for (const [i, item] of items.entries()) {
        const valid = () => !signal.aborted && ops.active(item)
        signal.throwIfAborted()
        if (!valid()) throw Error('changed')
        ops.progress(i, item)
        const image = await ops.render(item, valid)
        signal.throwIfAborted()
        if (!valid()) throw Error('changed')
        ops.attach(item, image)
        // Persist each accepted image before starting another paid job.
        if (!(await ops.persist())) throw Error('save')
        ops.progress(i + 1)
    }
}
