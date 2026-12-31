import type { Cut, Episode } from './edition'
import type { Sheet } from './comicLayout'
import { freshFraming, replaceArt } from './comicArt'
import { placePage } from './printPlan'

export type RenderGroup = { key: string; number: number; sheet?: Sheet; cuts: Cut[] }

/** Never overwrite a letter-only panel or a placed image, even if it
 * shares a manga page with a missing drawing. */
export function emptyFrames(work: Episode, sheets: Sheet[], pages: boolean) {
    const empty = (cut: Cut) => !cut.ref && !cut.textOnly
    if (pages && work.format === 'manga') {
        return sheets.flatMap((sheet) => {
            const cuts = sheet.frames.map((f) => f.cut)
            return cuts.length && cuts.every(empty)
                ? [{ key: 'page/' + cuts.map((c) => c.id).join('/'), number: sheet.number, sheet, cuts }]
                : []
        }) as RenderGroup[]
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
