import { angles, between, shotNames, type Cut, type Episode, type Shot } from './edition'
import { cleanString } from './evidence'
import { narrativeText } from './narrative'
import type { ModelInput } from './assist'
import type { Beat, Preferences } from './adaptation'
import { hash64 } from '../storage/chatFingerprint'

export type Composition = Cut['composition']
export type FrameSpec = Composition & {
    id: number
    shot: Shot
    space: 'left' | 'right'
    width: number
    ratio: number
    gap: number
    align: number
}
export const views = {
    above: ['위에서', 'High angle', 'Look slightly down from above.'],
    below: ['아래에서', 'Low angle', 'Look up from a low camera position.'],
    eye: ['눈높이', 'Eye level', 'Keep the view at eye level.'],
    behind: ['등 뒤에서', 'Behind', 'Look forward from behind.'],
    overhead: ['수직 부감', 'Overhead', 'The view is directly overhead.'],
    side: ['측면', 'Side', 'See the motion in profile.'],
    diagonal: ['비스듬하게', 'Oblique', 'Use an oblique view with depth.']
}
export const gazes = {
    left: ['왼쪽', 'Left', 'The main subject looks toward the left.'],
    right: ['오른쪽', 'Right', 'The main subject looks to the right.'],
    up: ['위', 'Up', 'Their gaze lifts.'],
    down: ['아래', 'Down', 'Their gaze drops.'],
    toward: ['정면', 'Toward us', 'The subject looks toward the viewer.'],
    away: ['먼 곳', 'Away', 'They look off into the distance.'],
    none: ['지정 안 함', 'Unspecified', '']
}
export const anchors = {
    left: ['왼쪽', 'Left'],
    center: ['가운데', 'Center'],
    right: ['오른쪽', 'Right'],
    empty: ['사물·배경', 'Object or scenery']
}
const clean = (value: unknown, n = 100) => narrativeText(cleanString(value, n))
function option<T extends string>(key: unknown, values: Record<T, unknown>, fallback: T): T {
    return typeof key === 'string' && Object.hasOwn(values, key) ? (key as T) : fallback
}
function validNumber(value: unknown, min: number, max: number, fallback: number) {
    return typeof value === 'number' && Number.isFinite(value) ? between(value, min, max) : fallback
}
const slim = (b: Beat, index: number) => ({
    id: index + 1,
    role: b.purpose,
    action: b.action,
    letters: b.quotes.length,
    lettering: b.lettering
})
const previousCast = (work: Episode, cuts: Cut[]) =>
    cuts.slice(-2).map((c) => ({
        visual: c.visual.slice(0, 380),
        shot: c.shot,
        actorIds: c.actors.map((id) => work.cast.findIndex((p) => p.id === id) + 1).filter(Boolean),
        anchor: c.composition?.anchor,
        gaze: c.composition?.gaze
    }))
export function compositionRequest(work: Episode, beats: Beat[], options: Preferences, prior: Cut[] = []): ModelInput {
    const manga = work.format === 'manga'
    const format = manga
        ? 'Plan Japanese manga pages. The eye starts at upper right and exits lower left. Reserve the end of a page for a question or an obscured object, revealing only on the next page. Group 1-3 frames into a horizontal row, put the rightmost frame first. Use a new row number for every lower tier. An impact can own a full row. Scale is the relative visual weight. Avoid making each tier the same height. Keep every page within the given panel limits wherever mathematically possible.'
        : 'Stage a Korean vertical webtoon with a single downward scroll path. Each sequence is a breath in the action. Vary width, vertical extent and horizontal alignment; hold big reveals below the fold with a deliberate gap, tighten consecutive actions. Think in a phone viewport 390px wide. Ratio is height divided by width. Use long spaces for anticipation and short spaces for fast cuts.'
    return {
        system:
            'Create the page breakdown for a comic before any art is rendered. ' +
            format +
            ' Each beat is one frame. Include every id exactly once in increasing order, with a short reader intention in the language of the story, never a caption. Pick a single key frame per sequence. Allocate space proportional to total lettering length, off the speaker’s face. Keep the opening line higher than the response. Set screen location, eyeline, camera distance, viewpoint and the clearest side for future balloons. Maintain direction across an exchange, reverse shoulders when appropriate, and keep a held object on the same side. Build an event through a specific detail, a gesture and its consequence. Choose a non-frontal angle for a strong physical impact. Vary size and angle consciously. Use empty only for environment or object close-ups.' +
            ' Return {"pages":[{"intent":"short intention","focus":2,"frames":[{"id":1,"row":1,"scale":1,"shot":"detail","view":"above","anchor":"right","gaze":"none","space":"left"' +
            (manga ? '' : ',"width":70,"ratio":0.9,"align":64,"gap":80') +
            '}]}]}. focus is a frame id in that page. Use only the supplied codes. Do not write narration, dialogue, new events or drawing commands.',
        payload: {
            format: work.format,
            ...(manga
                ? { pageCuts: [work.min, work.max] }
                : { width: [45, 100], gap: [0, 550], ratio: [0.45, 2.1], align: [0, 100] }),
            shots: options.shot === 'auto' ? shotNames : options.shot,
            view: Object.keys(views),
            anchor: Object.keys(anchors),
            gaze: Object.keys(gazes),
            scale: [0.65, 2.5],
            tempo: options.tempo,
            previous: previousCast(work, prior),
            beats: beats.map(slim)
        },
        tokens: Math.max(950, beats.length * 210 + 220)
    }
}
export function decodeCompositions(raw: unknown, beats: Beat[], work: Episode, batch: number, options: Preferences) {
    const pages = (raw as { pages?: unknown[] })?.pages
    if (!Array.isArray(pages) || !pages.length || pages.length > beats.length) throw Error('format')
    const output: FrameSpec[] = []
    for (const [pageNumber, page] of pages.entries()) {
        const group = page as { intent?: unknown; focus?: unknown; frames?: Record<string, unknown>[] }
        const rows = group?.frames
        if (!Array.isArray(rows) || !rows.length) throw Error('format')
        const intention = clean(group.intent, 140)
        if (!intention) throw Error('format')
        const first = output.length
        const max = work.format === 'manga' ? work.max : 18
        const marker = hash64(work.id + '/' + batch + '/' + pageNumber)
        let band = 0,
            across = 0,
            previousRow = 0
        for (const [j, f] of rows.entries()) {
            if (f?.id !== output.length + 1 || f.id > beats.length) throw Error('format')
            const focus = f.id === group.focus
            const shot = options.shot === 'auto' ? option<Shot>(f.shot, angles, 'auto') : options.shot
            if (shot === 'auto') throw Error('format')
            const row = Math.round(validNumber(f.row, 1, 18, j + 1))
            if (!j || row !== previousRow || across >= 3) {
                band++
                across = 0
            }
            previousRow = row
            across++
            output.push({
                id: f.id,
                intention,
                focus,
                row: band,
                page: marker + '-' + Math.floor(j / max),
                shot,
                scale: validNumber(f.scale, 0.65, 2.5, focus ? 1.72 : 1),
                view: option(f.view, views, 'eye'),
                anchor: option(f.anchor, anchors, 'center'),
                gaze: option(f.gaze, gazes, 'none'),
                space: f.space === 'left' ? 'left' : 'right',
                width: validNumber(f.width, 45, 100, focus ? 100 : 86),
                ratio: validNumber(f.ratio, 0.45, 2.1, focus ? 1.45 : 1.12),
                align: validNumber(f.align, 0, 100, 50),
                gap: validNumber(f.gap, 0, 550, focus ? 180 : 70)
            })
        }
        if (!output.slice(first).some((f) => f.focus)) output.at(-1).focus = true
    }
    if (output.length !== beats.length) throw Error('format')
    return output
}
export function placeComposition(spec: FrameSpec, cut: Cut, work: Episode, prior: Cut[]) {
    const { intention, focus, row, page, scale, view, gaze, anchor } = spec
    cut.composition = { intention, focus, row, page, scale, view, gaze, anchor }
    cut.shot = spec.shot
    const i = prior.length
    if (work.format === 'webtoon') {
        cut.width = spec.width
        cut.align = spec.align
        cut.ratio = spec.ratio
        cut.gap = i ? spec.gap : 0
    } else {
        const from = Math.max(
            0,
            prior.findLastIndex((p) => p.breakBefore)
        )
        const size = i - from
        cut.breakBefore = !!i && (size >= work.max || (prior.at(-1)?.composition?.page !== page && size >= work.min))
    }
    if (cut.letters.length === 1) {
        const l = cut.letters[0]
        l.x = spec.space === 'right' ? 95 : 5
        l.tailX = anchor === 'left' ? 45 : anchor === 'right' ? 55 : 50
        l.tailY = ['full', 'wide'].includes(cut.shot) ? 32 : 52
    }
}
/**
 * Preserve the requested page turns when they fit. If the director splits
 * an answer across requests it cannot see the number of panels in the next
 * batch. Repair just the necessary page breaks over the complete episode.
 * O(panels * 6). Never pad the script or change user-edited page turns.
 */
export function balanceManga(work: Episode) {
    const cuts = work.cuts
    if (work.format !== 'manga' || !cuts.length || !cuts.every((c) => c.composition)) return
    const min = between(Math.floor(work.min), 1, 6),
        max = between(Math.floor(work.max), min, 6)
    const size = cuts.length
    const costs = new Float64Array(size + 1)
    const from = new Uint16Array(size + 1)
    const boundary = (i: number) => !i || cuts[i - 1].composition.page !== cuts[i].composition.page
    for (let end = 1; end <= size; end++) {
        let best = Infinity,
            ignored = 0
        for (let n = 1; n <= max && n <= end; n++) {
            const i = end - n
            if (n > 1 && boundary(i + 1)) ignored++
            const gap = Math.max(0, min - n)
            const breakCost = boundary(i) ? 0 : cuts[i].composition.row === cuts[i - 1].composition.row ? 60 : 30
            // Prefer a short last page over breaking the rhythm in the middle
            // when no exact partition exists (such as 7 frames in 3s).
            const cost = costs[i] + 100000 * gap + (gap && end < size ? 250 : 0) + breakCost + ignored * 48
            if (cost < best) {
                best = cost
                from[end] = i
            }
        }
        costs[end] = best
    }
    for (let end = size; end > 0; end = from[end]) {
        const start = from[end]
        let best = start,
            bestScore = -1
        for (let i = start; i < end; i++) {
            const c = cuts[i]
            const score =
                (c.composition.focus ? 10 : 0) +
                (c.purpose === 'reveal' || c.purpose === 'impact' ? 3 : 0) +
                c.composition.scale
            if (score > bestScore) {
                best = i
                bestScore = score
            }
        }
        for (let i = start; i < end; i++) {
            cuts[i].breakBefore = i > 0 && i === start
            cuts[i].composition.focus = i === best
        }
    }
}

export function framingLine(c: Composition) {
    if (!c) return ''
    const side = c.anchor === 'left' || c.anchor === 'right' ? 'Keep the main subject on the ' + c.anchor + '.' : ''
    return [views[c.view]?.[2], side, c.anchor !== 'empty' ? gazes[c.gaze]?.[2] : ''].filter(Boolean).join(' ')
}
