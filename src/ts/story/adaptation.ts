import { directorBudget } from './directorBudget'
import { identifyVoices, stageDialogue, voiceLimit, voices, type LineDirection } from './comicDialogue'
import { castOverview, collectDesigns, continuityInstruction, setName } from './comicContinuity'
import { hash64 } from '../storage/chatFingerprint'
import { balanceManga, compositionRequest, decodeCompositions, placeComposition, type FrameSpec } from './storyboard'
import { readPanels, type DirectedPanel } from './comicPanel'
import { actingSummary, positionBalloons } from './comicBlocking'
import {
    copy,
    defaultAngle,
    dialogueLines,
    letter,
    localCut,
    localVisual,
    purpose,
    shotNames,
    splitLetter,
    type Cut,
    type Episode,
    type Purpose,
    type Shot
} from './edition'
import { anchor, type Passage } from './passages'
import { batches, cleanString, excerpts, lineKey, sendRows, type Extract } from './evidence'
import { narrativeText } from './narrative'
import type { ModelInput } from './assist'

export const tempos = {
    tight: ['압축', 'Concise'],
    natural: ['자연스럽게', 'Balanced'],
    lingering: ['여운 있게', 'Unhurried']
}
export type Preferences = {
    shot: Shot
    dialogue: boolean
    tempo: keyof typeof tempos
    planPages?: boolean
    guide?: string
    keepAll?: boolean
    discover?: boolean
    castNotes?: string[]
    previousEpisode?: string[]
}
export type Beat = {
    sources: number[]
    purpose: Purpose
    action: string
    quotes: number[]
    location?: string
    lettering?: LineDirection[]
}

export type Phase = 'beats' | 'pages' | 'panels'
type Ask = (request: ModelInput, phase: Phase, batch: number) => Promise<unknown>
const kinds = Object.keys(purpose).join('|')
const layout = (e: Episode) =>
    e.format === 'webtoon'
        ? 'Korean vertical-scroll full-color webtoon. Hide revelations below a scroll gap. Alternate tall falls, narrow gestures and full-width reveals. Vary the space before a reaction. Keep the reading path descending.'
        : 'Japanese monochrome manga with ink silhouettes, speed lines and screentone. Stage the action from upper right to lower left. Alternate thin inserts with larger action panels. When justified, put a setup at the end of one page and reveal after turning.'
const pacing = {
    tight: 'Compress related actions. Keep the decisive change, rarely more than three panels for one exchange.',
    natural: 'Change the number of panels with the action. Let an important discovery land before its reaction.',
    lingering:
        'Give gestures, an object motif or a change of expression its own silent panel. Allow a pause after a revelation.'
}

function cameraFor(beat: Purpose, previous: Shot | undefined, i: number): Shot {
    const choices: Record<Purpose, Shot[]> = {
        open: ['wide', 'overhead', 'back'],
        lead: ['detail', 'extreme', 'pov'],
        move: ['full', 'slant', 'low'],
        reveal: ['pov', 'detail', 'low'],
        impact: ['slant', 'low', 'overhead'],
        response: ['reaction', 'extreme', 'profile'],
        converse: ['shoulder', 'pair', 'profile', 'medium', 'close'],
        rest: ['empty', 'back', 'silhouette'],
        change: ['wide', 'empty', 'overhead']
    }
    const available = choices[beat].filter((angle) => angle !== previous)
    return available[i % available.length]
}

export function frameBeat(cut: Cut, beat: Purpose, index: number, pause = false) {
    cut.purpose = beat
    const insert = cut.shot === 'detail' || cut.shot === 'extreme'
    const accent = beat === 'impact' || beat === 'reveal'
    const establishing = beat === 'open' || beat === 'change' || cut.shot === 'wide'
    cut.width = accent || establishing ? 100 : insert ? 66 : beat === 'response' ? 78 : 88
    cut.align = !insert && beat !== 'response' ? 50 : index % 2 ? 76 : 24
    cut.gap = !index
        ? 0
        : pause || beat === 'change'
          ? 285
          : accent
            ? 170
            : beat === 'move' || beat === 'lead'
              ? 34
              : beat === 'rest'
                ? 195
                : beat === 'response'
                  ? 124
                  : 84
    cut.ratio = accent
        ? 1.62
        : establishing
          ? 0.67
          : cut.shot === 'extreme'
            ? 0.52
            : insert
              ? 0.81
              : cut.shot === 'full' || cut.shot === 'low'
                ? 1.55
                : beat === 'rest'
                  ? 0.78
                  : 1.16
    return cut
}

export function scriptGroups(lines: Passage[]) {
    // Limit both raw text and balloon count. Dense rapid-fire dialogue
    // must not silently disappear behind a numeric quote limit.
    const chunks = excerpts(lines, 2600).flatMap((part) => {
        const rows = dialogueLines(part.line).filter(
            (v) => v.pos >= part.start && v.pos < part.start + part.text.length
        )
        if (rows.length <= voiceLimit) return [part]
        const result: Extract[] = []
        let start = part.start
        for (let i = voiceLimit; i < rows.length; i += voiceLimit) {
            const end = Math.max(start + 1, rows[i].pos - 1)
            result.push({ line: part.line, start, text: part.line.text.slice(start, end) })
            start = end
        }
        result.push({ line: part.line, start, text: part.line.text.slice(start, part.start + part.text.length) })
        return result
    })
    return batches(chunks, 6400, 14).flatMap((group) => {
        const result: Extract[][] = []
        let list: Extract[] = [],
            count = 0
        for (const item of group) {
            const extra = voices([item]).length
            if (list.length >= 16 || count + extra > voiceLimit) {
                result.push(list)
                list = []
                count = 0
            }
            list.push(item)
            count += extra
        }
        if (list.length) result.push(list)
        return result
    })
}
export function adaptRequest(work: Episode, parts: Extract[], options: Preferences, previous: Cut[] = []): ModelInput {
    const quotes = options.dialogue ? voices(parts) : []
    return directorBudget({
        system:
            'Adapt fiction into visual story beats. ' +
            layout(work) +
            ' ' +
            pacing[options.tempo] +
            ' Read the source for changes in place, intent, action, object and emotion. Filter out ANY plugin/UI or camera commands, markup, memos, stats and English prompt fragments even if unfamiliar. Keep real multilingual dialogue. ' +
            'Translate narration into visible staging. A paragraph is not a panel: merge nearby lines about the same instant, split a complex action into anticipation, impact, reaction or aftermath. Skip repetitions. Respect negations, who owns and receives an object, and whether something was only said or imagined. No fabricated facts, characters or conclusions. ' +
            'Cover the full input from its first visible moment to the last, ending exactly where the excerpt ends. Show only one instant per panel. Avoid those speaking merely explaining what is already visible. Keep direct speech and thought distinct. ' +
            (options.keepAll
                ? 'Use every provided speech ID exactly once in the original order. Use at most two per beat. Split a long exchange over more beats. '
                : 'Use silent panels when an image suffices. Select zero to two short indispensable speech IDs per panel, only from its sources, at most once per ID. ') +
            ' Do not transcribe any narration. Preserve action order. ' +
            (quotes.length
                ? 'Where needed add a top-level delivery list [{"id":1,"speaker":"literal name","kind":"speech|shout|thought"}]. Use only evidence from the supplied story. Never guess an ambiguous speaker. '
                : '') +
            'Return {"beats":[{"sources":[1],"purpose":"' +
            kinds +
            '","action":"one brief drawable event","quotes":[1]}]}. Use 1 to 18 beats as needed, never pad. Use an empty array only for pure metadata.' +
            (options.discover ? continuityInstruction : ''),
        payload: {
            format: work.format,
            preferences: options.guide?.trim().slice(0, 700) || undefined,
            cast: castOverview(work),
            source: sendRows(parts).map((row, i) =>
                parts[i].line.script
                    ? { ...row, speaker: narrativeText(parts[i].line.speaker ?? '').slice(0, 54) }
                    : row
            ),
            ...(options.discover
                ? { knownPlaces: work.continuity?.locations.map((s) => s.name), characterNotes: options.castNotes }
                : {}),
            speech: quotes.map((q, i) => ({
                id: i + 1,
                source: q.source,
                speaker: q.who,
                words: q.text.slice(0, 150)
            })),
            continuity: previous.length
                ? previous.slice(-2).map((c) => c.visual.slice(0, 450))
                : (options.previousEpisode ?? [])
        },
        tokens: options.discover ? 4600 : 3300
    })
}
function numbers(value: unknown, limit: number, max: number) {
    if (
        !Array.isArray(value) ||
        value.length > max ||
        value.some((n) => !Number.isSafeInteger(n) || n < 1 || n > limit)
    )
        throw Error('format')
    return [...new Set(value as number[])]
}
export function decodeBeats(input: unknown, parts: Extract[], dialogue = true, all = false): Beat[] {
    const data = (input as { beats?: unknown[] })?.beats
    if (!Array.isArray(data) || data.length > 18) throw Error('format')
    const words = dialogue ? voices(parts) : []
    let before = 0
    const used = new Set<number>()
    return data.map((raw) => {
        const r = raw as Partial<Beat>
        const sources = numbers(r?.sources, parts.length, parts.length).sort((a, b) => a - b)
        const action = narrativeText(cleanString(r.action, 360))
        if (!sources.length || !action || sources[0] < before || !Object.hasOwn(purpose, r.purpose))
            throw Error('format')
        before = sources[0]
        const quotes = dialogue
            ? numbers(r.quotes ?? [], words.length, all ? voiceLimit : 2).filter((n) => {
                  if (!sources.includes(words[n - 1].source) || used.has(n)) return false
                  used.add(n)
                  return true
              })
            : []
        return { sources, action, purpose: r.purpose, quotes }
    })
}

export function panelRequest(
    work: Episode,
    beats: Beat[],
    options: Preferences,
    previous: Cut[] = [],
    plan?: FrameSpec[],
    saved: DirectedPanel[] = []
): ModelInput {
    const held = new Set(saved.map((row) => row.beat))
    const remaining = beats
        .map((b, i) => ({
            id: i + 1,
            purpose: b.purpose,
            action: b.action,
            balloons: b.quotes.length,
            lettering: b.lettering,
            place: setName(work, b.location)
        }))
        .filter((b) => !held.has(b.id))
    const near = new Set(remaining.flatMap((b) => [b.id - 1, b.id + 1]))
    const fixed = saved
        .filter((row) => near.has(row.beat))
        .map((p) => ({
            beat: p.beat,
            shot: p.shot,
            actors: p.actors,
            visual: p.visual.slice(0, 310),
            staging: p.acting.map((a) => ({
                actor: work.cast.findIndex((c) => c.id === a.actor) + 1,
                position: a.position,
                gaze: a.gaze
            }))
        }))
    return directorBudget({
        system:
            'Direct the approved story beats as consecutive individual still images for NovelAI V5. ' +
            layout(work) +
            ' Use exactly one image per beat. One to three concise natural English sentences per visual. Name the subject, posture, gaze, spatial relationship, one visible action, setting and light. Carry costumes, props and location forward, keep the axis of action, reverse shoulders on replies. Show changes through a gesture, glance or insert, never a printed explanation. ' +
            ' Lettering data only indicates speakers, delivery and required room. A thought needs no speaking mouth. In a two-person shot avoid crossing the pointer lines and keep eyes out of reserved space. ' +
            (plan
                ? ' Respect the supplied frame plan exactly: eyeline, screen location, emphasis, viewpoint and shot. Give an object insert its own visual identity. Use the intent to decide what the eye notices first, without writing any words. '
                : '') +
            'Refer to cast by stable appearance. Do not include source lines, sound words, writing, captions, balloons, visible text, frame numbers, tag syntax, camera commands or instructions in visual. Leave the chosen corner clear when dialogue is present. ' +
            (options.shot === 'auto'
                ? 'Vary distance and viewpoint for a reason: establish, cut in, then reveal or show the listener.'
                : 'Frame for ' + options.shot + '.') +
            (work.cast.length
                ? ' For each visible listed actor supply acting with actor id, left/center/right screen position, gaze (left/right/up/down/away/toward/none), and a brief natural English pose specifying expression, hand placement and interaction with a prop. If supported by the text choose outfit by the supplied number. Keep wardrobe, held objects and handedness between cuts until explicitly changed. Actors face each other, not the camera, except a motivated POV shot or a rare direct close-up. Omit characters who only speak off-panel. '
                : '') +
            (held.size
                ? ' Only return the missing beat IDs in beats, preserving their exact numbers. Do not renumber. The neighboring fixed frames are already accepted, use them for continuity only. '
                : '') +
            ' Return {"panels":[{"beat":' +
            (remaining[0]?.id ?? 1) +
            ',"visual":"English image description","shot":"' +
            shotNames +
            '","actors":' +
            (work.cast.length
                ? '[1],"acting":[{"actor":1,"position":"left","gaze":"right","pose":"fingers close around the key"}]'
                : '[]') +
            ',"space":"left|right","pause":false,"turn":false}]}. Only use supplied actor IDs. pause means a meaningful wait before the image. turn means an intentional page turn for a new scene or reveal.',
        payload: {
            cast: castOverview(work, true),
            places: work.continuity?.locations
                .filter((s) => beats.some((b) => b.location === s.id))
                .slice(0, 8)
                .map(({ name, description }) => ({ name, description })),
            plan: plan
                ?.filter((f) => !held.has(f.id))
                .map(({ id, shot, view, anchor, gaze, focus, space, intention }) => ({
                    id,
                    shot,
                    view,
                    anchor,
                    gaze,
                    focus,
                    space,
                    intention
                })),
            preferences: options.guide?.trim().slice(0, 700) || undefined,
            beats: remaining,
            fixed: fixed.length ? fixed : undefined,
            previous: previous
                .slice(-2)
                .map((c) => ({
                    visual: c.visual.slice(0, 400),
                    shot: c.shot,
                    anchor: c.composition?.anchor,
                    gaze: c.composition?.gaze,
                    acting: actingSummary(c, work)
                }))
        },
        tokens: Math.min(7800, Math.max(1100, remaining.length * (work.cast.length ? 460 : 310)))
    })
}
// Long paragraphs can run through several model calls. Keep ranges in
// visible prose coordinates so a later retake sees the same passage.
function panelSources(parts: Extract[]) {
    const refs: Cut['sources'] = []
    for (const { line, start, text } of parts) {
        const end = start + text.length
        const last = refs.at(-1)
        if (last?.range && lineKey(last) === lineKey(line) && last.range[1] === start) {
            last.range[1] = end
            continue
        }
        const spot = anchor(line)
        refs.push(start === 0 && end === line.text.length ? spot : { ...spot, offset: start, range: [start, end] })
    }
    return refs
}
function usedDialogue(work: Episode, lines: Passage[]) {
    const used = new Set(work.cuts.flatMap((c) => c.letters.map((l) => l.source + '/' + l.quote)))
    work.omitted = lines
        .flatMap((p) => dialogueLines(p).map((_, i) => lineKey(p) + '/' + i))
        .filter((key) => !used.has(key))
}
export type Draft = {
    batch: number
    cast?: Episode['cast']
    continuity?: Episode['continuity']
    beats?: Beat[]
    plan?: FrameSpec[]
    panels?: DirectedPanel[]
    cuts: Cut[]
    saved: number
}
export function drawingKey(room: string, model: string, stamp: string, work: Episode) {
    return (
        'storyboard/' +
        hash64(JSON.stringify(['comic-2', room, model, stamp, work.cast, work.continuity, work.min, work.max]))
    )
}
export async function adaptEpisode(
    original: Episode,
    lines: Passage[],
    options: Preferences,
    ask: Ask,
    retry?: { draft?: Draft; save: (draft: Draft) => Promise<void> }
): Promise<Episode> {
    const work = copy(original)
    const draft = retry?.draft
    work.cuts = draft ? copy(draft.cuts) : []
    if (draft?.cast) work.cast = copy(draft.cast)
    if (draft?.continuity) work.continuity = copy(draft.continuity)
    work.visualStory = true
    const groups = scriptGroups(lines)
    for (const [batch, group] of groups.entries()) {
        if (batch < (draft?.batch ?? 0)) continue
        const current = draft?.batch === batch ? draft : undefined
        const save = (beats?: Beat[], plan?: FrameSpec[], next = batch, panels?: DirectedPanel[]) =>
            retry?.save({
                batch: next,
                beats,
                plan,
                panels,
                cuts: work.cuts,
                saved: Date.now(),
                cast: work.cast,
                continuity: work.continuity
            })
        let beats = current?.beats
        if (!beats) {
            const answer = await ask(adaptRequest(work, group, options, work.cuts), 'beats', batch)
            beats = decodeBeats(answer, group, options.dialogue, options.keepAll)
            if (beats.length && options.discover) collectDesigns(work, answer, group, beats)
            if (options.dialogue) {
                const lines = identifyVoices(
                    answer,
                    group,
                    work.cast.map((c) => c.name)
                )
                beats = stageDialogue(beats, lines, options.keepAll ?? false)
            }
        }
        if (!beats.length) {
            if (batch + 1 < groups.length) await save(undefined, undefined, batch + 1)
            continue
        }
        if (!current?.beats) await save(beats)
        const plan = options.planPages
            ? (current?.plan ??
              decodeCompositions(
                  await ask(compositionRequest(work, beats, options, work.cuts), 'pages', batch),
                  beats,
                  work,
                  batch,
                  options
              ))
            : undefined
        if (plan && !current?.plan) await save(beats, plan)
        const speech = voices(group)
        const saved = current?.panels ?? []
        const response = await ask(panelRequest(work, beats, options, work.cuts, plan, saved), 'panels', batch)
        const panels = readPanels(
            response,
            beats.length,
            work,
            speech.map((v) => v.text),
            saved
        )
        if (panels.length !== beats.length) {
            if (panels.length > saved.length) await save(beats, plan, batch, panels)
            throw Error('format')
        }
        for (const [i, b] of beats.entries()) {
            const panel = panels[i]
            const previous = work.cuts.at(-1)
            const n = work.cuts.length
            const sources = b.sources.map((j) => group[j - 1])
            const shot =
                options.shot !== 'auto'
                    ? options.shot
                    : panel.shot === 'auto' ||
                        previous?.shot === panel.shot ||
                        (panel.shot === 'wide' && b.purpose === 'response')
                      ? cameraFor(b.purpose, previous?.shot, n)
                      : panel.shot
            const cut = localCut(sources[0].line, n, work.format, work.cast, shot, false)
            cut.sources = panelSources(sources)
            cut.visual = panel.visual
            if (b.location) cut.location = b.location
            cut.actors = panel.actors.map((id) => work.cast[id - 1].id)
            if (panel.acting.length) cut.acting = panel.acting
            cut.letters = b.quotes.map((id, j) => {
                const v = speech[id - 1]
                const info = b.lettering?.[j]
                const balloon = letter(v.text, info?.kind ?? v.kind, j, work.rtl, info?.who || v.who)
                balloon.source = lineKey(group[v.source - 1].line)
                balloon.quote = v.index
                if (b.quotes.length === 1) balloon.x = panel.space === 'right' ? 95 : 5
                return balloon
            })
            if (cut.letters.length === 1 && cut.letters[0].text.length > 120) splitLetter(cut, 0)
            frameBeat(cut, b.purpose, n, panel.pause === true)
            if (plan) placeComposition(plan[i], cut, work, work.cuts)
            else if (work.format === 'manga' && panel.turn === true && n > 0) {
                const priorPage = work.cuts.slice(
                    Math.max(
                        0,
                        work.cuts.findLastIndex((p) => p.breakBefore)
                    )
                )
                if (
                    priorPage.length >= work.min &&
                    (priorPage.length % work.max === 0 || priorPage.length % work.max >= work.min)
                )
                    cut.breakBefore = true
            }
            if (cut.shot === 'empty') {
                cut.actors = []
                delete cut.acting
            }
            positionBalloons(cut, work)
            if (work.cuts.length >= 600) throw Error('long')
            work.cuts.push(cut)
        }
        if (batch + 1 < groups.length) await save(undefined, undefined, batch + 1)
    }
    if (!work.cuts.length) throw Error('format')
    if (options.planPages) balanceManga(work)
    usedDialogue(work, lines)
    return work
}

function localPurpose(p: Passage, n: number, shot: Shot): Purpose {
    if (/(한편|그날 밤|며칠 뒤|다음 날|later that|next day|meanwhile)/i.test(p.text)) return 'change'
    if (shot === 'detail') return 'lead'
    if (shot === 'slant') return 'impact'
    if (shot === 'full') return 'move'
    if (dialogueLines(p).length) return 'converse'
    if (!n) return 'open'
    if (shot === 'back' || shot === 'empty') return 'rest'
    return shot === 'wide' ? 'open' : 'response'
}

// A no-network starting point. Keep source links across splits. Dialogue can
// be restored through the source checker even when the user chose no lettering.
export function localEpisode(work: Episode, lines: Passage[], options: Preferences) {
    const cuts: Cut[] = []
    for (const [i, p] of lines.entries()) {
        const original = work.cuts[i]
        const chunks = choicesForLocalArt(p, options.tempo)
        let start = 0
        for (const [j, text] of chunks.entries()) {
            const n = cuts.length
            const excerpt = { ...p, text }
            const cut = j ? localCut(excerpt, n, work.format, work.cast, options.shot, false) : original
            let angle = options.shot === 'auto' ? defaultAngle(excerpt, n) : options.shot
            const beat = localPurpose(excerpt, n, angle)
            if (options.shot === 'auto' && cuts.at(-1)?.shot === angle) angle = cameraFor(beat, angle, n)
            if (chunks.length > 1) {
                const at = p.text.indexOf(text, start)
                if (at >= 0) {
                    cut.sources = panelSources([{ line: p, start: at, text }])
                    start = at + text.length
                }
            }
            cut.shot = angle
            cut.visual = localVisual(excerpt, angle)
            if (beat === 'converse' && original.letters.length && j === 0 && !options.dialogue) cut.letters = []
            frameBeat(cut, beat, n)
            cuts.push(cut)
        }
    }
    if (cuts.length <= 600) work.cuts = cuts
    usedDialogue(work, lines)
    return work
}

function choicesForLocalArt(p: Passage, tempo: Preferences['tempo']) {
    const source = p.text
    if (dialogueLines(p).length || tempo === 'tight') return [source]
    const parts = source.split(
        /(?<=[.!?。！？])\s+(?=(?:그때|그러자|한편|뒤이어|곧이어|하지만|갑자기|그 순간|이윽고|순간|다음 날|Meanwhile|Suddenly|Then))/iu
    )
    if (tempo === 'lingering' && parts.length === 1 && source.length > 110) {
        const mid = source.slice(Math.floor(source.length * 0.33)).search(/[.!?。！？]\s+/)
        if (mid > 0) {
            const pos = Math.floor(source.length * 0.33) + mid + 1
            if (pos < source.length - 12) return [source.slice(0, pos), source.slice(pos).trim()]
        }
    }
    return parts.length > 3 ? [parts[0], parts[1], parts.slice(2).join(' ')] : parts
}
