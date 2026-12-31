import { v4 } from 'uuid'
import type { ModelInput } from './assist'
import { frameBeat, type Beat } from './adaptation'
import { positionBalloons } from './comicBlocking'
import { castOverview } from './comicContinuity'
import { readPanel } from './comicPanel'
import { panelOutline } from './comicRetake'
import { directorBudget } from './directorBudget'
import {
    cutSources,
    dialogueLines,
    localCut,
    purpose,
    shotNames,
    type Cut,
    type Episode,
    type Purpose
} from './edition'
import type { Passage } from './passages'
import { anchors, decodeCompositions, gazes, placeComposition, views } from './storyboard'

export type BridgeOptions = { at: number; count: 1 | 2; note: string }

function adjacent(work: Episode, at: number) {
    if (!Number.isInteger(at) || at < 0 || at > work.cuts.length || !work.cuts.length) throw Error('changed')
    return [work.cuts[at - 1], work.cuts[at]]
}

/** Give the director two edges of the gap. No entire turn, hidden chat
 * context, hand-edited prompts, reference paths or artwork are serialized. */
export function bridgeRequest(work: Episode, index: Map<string, Passage>, options: BridgeOptions): ModelInput {
    const [left, right] = adjacent(work, options.at)
    const sample = (c: Cut, tail: boolean) => {
        if (!c) return
        const lines = cutSources(c, index)
        if (!lines.length || !lines.every(Boolean)) throw Error('changed')
        const original = lines.map((p) => p.text).join('\n')
        return { ...panelOutline(c, work), source: tail ? original.slice(-2300) : original.slice(0, 2300) }
    }
    const manga = work.format === 'manga'
    return directorBudget({
        system:
            'Insert silent bridging frames in an existing comic. Keep both neighboring frames fixed, without repeating them. ' +
            'The only story evidence is before and after. If one side is absent, stay inside the available moment. Do not continue the plot, invent a new fact, resolve ambiguity or reveal an event from the following frame early. ' +
            'Show a change through staging: a grip loosens, a glance changes direction, an object is left behind, light shifts. Use an establishing detail, action and reaction only as needed. Preserve the hand holding an object, clothing, lighting and screen direction. Each frame is one visible instant with a different motivated camera position. ' +
            (manga
                ? 'Use the specified reading order and rows of up to three frames. Scale is the relative frame weight. End the first page on anticipation if there are two. '
                : 'Use one downward path with a deliberate change in breathing room at phone width 390. Width, horizontal alignment and gap are in the supplied ranges. Ratio is height over width. ') +
            'Return exactly count pages, each with the specified number range of frames. Each page has one focus frame. IDs are consecutive across pages starting at 1. Pick source before or after, only when present. Give each page a short intent in the source language. Use plain English in visual and pose. No dialogue, writing, effects text, UI, tags or captions. Choose actors by cast number, [] for a prop insert. ' +
            'Return {"pages":[{"intent":"purpose of transition","focus":1,"frames":[{"id":1,"source":"before","purpose":"response","row":1,"scale":1.4,"shot":"reaction","view":"side","anchor":"right","gaze":"left","visual":"A dark sleeve slips down over the wrist.","actors":[1],"acting":[{"actor":1,"position":"right","gaze":"left","pose":"One hand releases the railing.","outfit":1}]' +
            (manga ? '' : ',"gap":90,"width":70,"align":55,"ratio":1.2') +
            '}]}]}.',
        payload: {
            format: work.format,
            reading: manga ? (work.rtl ? 'right to left' : 'left to right') : 'top to bottom',
            count: options.count,
            framesPerPage: [work.min, work.max],
            note: options.note.trim().slice(0, 520) || undefined,
            before: sample(left, true),
            after: sample(right, false),
            cast: castOverview(work, true),
            purpose: Object.keys(purpose),
            shot: shotNames,
            view: Object.keys(views),
            anchor: Object.keys(anchors),
            gaze: Object.keys(gazes),
            scale: [0.65, 2.5],
            ...(manga ? {} : { width: [45, 100], gap: [0, 550], ratio: [0.45, 2.1], align: [0, 100] })
        },
        tokens: Math.min(6900, options.count * work.max * 510 + 380)
    })
}

export function bridgeCuts(data: unknown, work: Episode, index: Map<string, Passage>, options: BridgeOptions) {
    const sides = adjacent(work, options.at)
    const pages = (data as { pages?: { frames?: Record<string, unknown>[] }[] })?.pages
    if (!Array.isArray(pages) || pages.length !== options.count) throw Error('format')
    const rows = pages.flatMap((p) => {
        if (!Array.isArray(p?.frames) || p.frames.length < work.min || p.frames.length > work.max) throw Error('format')
        return p.frames
    })
    if (rows.length + work.cuts.length > 600) throw Error('long')
    const dialogue = sides.flatMap((c) =>
        c ? cutSources(c, index).flatMap((p) => (p ? dialogueLines(p).map((v) => v.text) : [])) : []
    )
    const beats: Beat[] = rows.map((row) => {
        const key = row?.purpose as Purpose
        if (!Object.hasOwn(purpose, key)) throw Error('format')
        return { purpose: key, sources: [], quotes: [], action: '' }
    })
    const plan = decodeCompositions(data, beats, { ...work, id: v4() }, 0, {
        shot: 'auto',
        tempo: 'natural',
        dialogue: false
    })
    const prior = work.cuts.slice(0, options.at)
    return plan.map((spec, i) => {
        const row = rows[i]
        const c = row.source === 'before' ? sides[0] : row.source === 'after' ? sides[1] : undefined
        if (!c) throw Error('format')
        const sources = cutSources(c, index)
        if (!sources.length || !sources.every(Boolean)) throw Error('changed')
        const panel = readPanel(i + 1, row, work, dialogue)
        const cut = localCut(sources[0], prior.length, work.format, work.cast, panel.shot, false)
        cut.sources = c.sources.map((source) => ({ ...source }))
        cut.visual = panel.visual
        cut.location = c.location
        cut.actors = panel.actors.map((id) => work.cast[id - 1].id)
        cut.acting = panel.acting
        frameBeat(cut, beats[i].purpose, prior.length, panel.pause)
        placeComposition(spec, cut, work, prior)
        if (work.format === 'manga') cut.breakBefore = !!prior.length && plan[i - 1]?.page !== spec.page
        positionBalloons(cut, work)
        prior.push(cut)
        return cut
    })
}

/** A page edit must leave the next page intact, even when it previously
 * started at the automatic panel limit. Preserve the original script index
 * for the missing-dialogue checker after page deletion. */
export function spliceComic(work: Episode, start: number, remove: number, add: Cut[] = []) {
    adjacent(work, start)
    if (!Number.isSafeInteger(remove) || remove < 0 || start + remove > work.cuts.length || (!remove && !add.length))
        throw Error('changed')
    const next = work.cuts.slice()
    next.splice(start, remove, ...add)
    if (!next.length || next.length > 600) throw Error('long')
    if (!work.selected) work.selected = work.cuts.flatMap((c) => c.sources)
    const boundary = start + add.length
    if (work.format === 'manga' && next[boundary]) next[boundary] = { ...next[boundary], breakBefore: boundary > 0 }
    const at = Math.min(start, next.length - 1)
    work.last = next[at].id
    work.cuts = next
    return at
}
