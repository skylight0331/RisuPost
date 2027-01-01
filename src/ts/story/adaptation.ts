import { directorBudget } from './directorBudget'
import { identifyVoices, stageDialogue, voiceLimit, voices, type LineDirection } from './comicDialogue'
import { castOverview, collectDesigns, continuityInstruction, setName } from './comicContinuity'
import { hash64 } from '../storage/chatFingerprint'
import {
    anchors,
    balanceManga,
    compositionRequest,
    decodeCompositions,
    gazes,
    placeComposition,
    views,
    type FrameSpec
} from './storyboard'
import { readPanels, type DirectedPanel } from './comicPanel'
import { actingSummary, parseActing, positionBalloons } from './comicBlocking'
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
    singlePass?: boolean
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

export type Phase = 'beats' | 'pages' | 'panels' | 'single'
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

const SINGLE_PASS_MAX_CHARS = 100_000
const SINGLE_PASS_MAX_PARAGRAPHS = 240

/** Pack virtually an entire episode into one single LLM call (splitting only
 * on extreme multi-hundred-paragraph epics) to minimize API request count. */
export function scriptGroupsSingle(lines: Passage[]): Extract[][] {
    const parts: Extract[] = lines.map((line) => ({ line, start: 0, text: line.text }))
    if (!parts.length) return []
    const groups: Extract[][] = []
    let current: Extract[] = []
    let chars = 0
    for (const part of parts) {
        if (
            current.length > 0 &&
            (current.length >= SINGLE_PASS_MAX_PARAGRAPHS || chars + part.text.length > SINGLE_PASS_MAX_CHARS)
        ) {
            groups.push(current)
            current = []
            chars = 0
        }
        current.push(part)
        chars += part.text.length
    }
    if (current.length) groups.push(current)
    return groups
}

export function singlePassRequest(
    work: Episode,
    parts: Extract[],
    options: Preferences,
    previous: Cut[] = []
): ModelInput {
    const quotes = options.dialogue ? voices(parts) : []
    const manga = work.format === 'manga'
    const castCount = work.cast.length
    const maxPanels = Math.min(80, Math.max(12, Math.ceil(parts.length * 1.6)))
    const formatGuide = manga
        ? 'Plan Japanese manga pages. The eye starts at upper right and exits lower left. Group 1-3 frames per horizontal row (rightmost first), increment page when turning a page, keep each page within pageCuts, and mark one focus frame per page.'
        : 'Stage a Korean vertical-scroll webtoon. Vary width (45-100), ratio (0.45-2.1), align (0-100), and vertical gap (0-550) for scroll rhythm and dramatic reveals.'
    return {
        system:
            'In ONE single pass, adapt the story into complete comic panels with page/scroll layout and NovelAI V5 image descriptions. ' +
            layout(work) +
            ' ' +
            pacing[options.tempo] +
            ' ' +
            formatGuide +
            ' Filter out any plugin/UI commands, markup, memos, stats or prompt fragments while keeping genuine multilingual dialogue. Cover the full excerpt in source order. Merge nearby lines about one instant; split decisive beats into anticipation, impact, reaction. No fabricated facts or captions. ' +
            (options.dialogue
                ? options.keepAll
                    ? 'Use every supplied speech ID exactly once in original order, at most 2 per panel; add follow-up panels if needed. '
                    : 'Use silent panels when imagery suffices; pick 0-2 short indispensable speech IDs per panel from its sources, at most once per ID. '
                : '') +
            (quotes.length
                ? 'Where needed add top-level "delivery":[{"id":1,"speaker":"literal name","kind":"speech|shout|thought"}] using only evidence from the story. '
                : '') +
            (options.discover
                ? continuityInstruction +
                  ` Existing cast IDs are 1..${castCount}; newly listed "characters" get IDs ${castCount + 1}, ${castCount + 2}, ... in order. `
                : '') +
            'For every panel write "visual": 1-3 concise natural English sentences naming subject, posture, gaze, setting, light and one visible action (NO quoted speech, Korean text, captions, balloons, SFX, markup or tag syntax). ' +
            (options.shot === 'auto'
                ? 'Vary shot distances and camera angles consciously.'
                : 'Use shot "' + options.shot + '".') +
            ' Include "actors" (visible cast IDs) and "acting" ([{"actor":1,"position":"left|center|right","gaze":"left|right|up|down|toward|away|none","outfit":1,"pose":"brief English pose"}]) for visible characters; omit off-panel speakers. Use anchor "empty" and actors [] for scenery/object inserts. Leave "space" corner clear for dialogue. ' +
            'Return {"panels":[{"sources":[1],"purpose":"' +
            kinds +
            '","quotes":[1],"place":"optional place name","visual":"English V5 scene description","shot":"' +
            shotNames +
            '","view":"' +
            Object.keys(views).join('|') +
            '","anchor":"left|center|right|empty","gaze":"' +
            Object.keys(gazes).join('|') +
            '","space":"left|right","actors":[1],"acting":[{"actor":1,"position":"left","gaze":"right","pose":"brief English pose"}],"page":1,"row":1,"scale":1,"focus":false,"intent":"short story-language intention","pause":false,"turn":false' +
            (manga ? '' : ',"width":88,"ratio":1.15,"align":50,"gap":90') +
            '}]}. Use 1 to ' +
            maxPanels +
            ' panels as needed without padding.',
        payload: {
            format: work.format,
            ...(manga
                ? { pageCuts: [work.min, work.max] }
                : { width: [45, 100], gap: [0, 550], ratio: [0.45, 2.1], align: [0, 100] }),
            tempo: options.tempo,
            shots: options.shot === 'auto' ? shotNames : options.shot,
            preferences: options.guide?.trim().slice(0, 700) || undefined,
            cast: castOverview(work, true),
            ...(options.discover
                ? { knownPlaces: work.continuity?.locations.map((s) => s.name), characterNotes: options.castNotes }
                : {}),
            source: sendRows(parts).map((row, i) =>
                parts[i].line.script
                    ? { ...row, speaker: narrativeText(parts[i].line.speaker ?? '').slice(0, 54) }
                    : row
            ),
            speech: quotes.map((q, i) => ({
                id: i + 1,
                source: q.source,
                speaker: q.who,
                words: q.text.slice(0, 150)
            })),
            continuity: previous.length
                ? previous.slice(-2).map((c) => ({
                      visual: c.visual.slice(0, 380),
                      shot: c.shot,
                      anchor: c.composition?.anchor,
                      gaze: c.composition?.gaze,
                      acting: actingSummary(c, work)
                  }))
                : (options.previousEpisode ?? [])
        },
        tokens: Math.min(16384, Math.max(3600, Math.min(80, Math.max(8, Math.ceil(parts.length * 1.4))) * 320))
    }
}

const normLabel = (s: string) =>
    s
        .normalize('NFKC')
        .replace(/[\s·・_-]+/g, '')
        .toLowerCase()

function validOption<T extends string>(key: unknown, values: Record<T, unknown>, fallback: T): T {
    return typeof key === 'string' && Object.hasOwn(values, key) ? (key as T) : fallback
}

function clampNum(value: unknown, min: number, max: number, fallback: number) {
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback
}

function resolveActorIds(raw: unknown, work: Episode): number[] {
    if (!Array.isArray(raw)) return []
    const out: number[] = []
    for (const item of raw.slice(0, 24)) {
        let idx = -1
        if (typeof item === 'number' && Number.isSafeInteger(item) && item >= 1 && item <= work.cast.length) {
            idx = item
        } else if (typeof item === 'string' && item.trim()) {
            const want = normLabel(item)
            const found = work.cast.findIndex((c) =>
                [c.name, ...(c.aliases ?? '').split(/[,，、\n]/)].some((s) => normLabel(s) === want)
            )
            if (found >= 0) idx = found + 1
        }
        if (idx > 0 && !out.includes(idx)) out.push(idx)
    }
    return out
}

function safeActing(raw: unknown, actors: number[], work: Episode) {
    if (!Array.isArray(raw) || !actors.length) return []
    try {
        return parseActing(raw, actors, work)
    } catch {
        const good: ReturnType<typeof parseActing> = []
        const seen = new Set<string>()
        for (const item of raw) {
            try {
                const one = parseActing([item], actors, work)
                if (one[0] && !seen.has(one[0].actor)) {
                    seen.add(one[0].actor)
                    good.push(one[0])
                }
            } catch {
                /* drop only malformed individual acting row */
            }
        }
        return good
    }
}

function cleanSingleVisual(raw: unknown, lines: string[]): string {
    const text = cleanString(raw, 1100)
    if (
        !text ||
        !/[A-Za-z]{3}/.test(text) ||
        /[“”"「」『』가-힣<>]|(?:negative|image|scene|system)[ _-]?prompt\s*[:=]/i.test(text) ||
        narrativeText(text) !== text
    )
        return ''
    if (lines.some((speech) => speech?.length > 6 && text.includes(speech))) return ''
    return text
}

function decodeSinglePassBatch(
    raw: unknown,
    parts: Extract[],
    work: Episode,
    batch: number,
    options: Preferences
) {
    const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const rawList = Array.isArray(obj.panels) ? obj.panels : Array.isArray(obj.beats) ? obj.beats : null
    if (!rawList || !rawList.length || rawList.length > 160) throw Error('format')

    // Register newly discovered characters, outfits and locations first so
    // panel actors/acting/place references resolve immediately in this same pass.
    if (options.discover) {
        const stubBeats: Beat[] = rawList.map(() => ({ sources: [1], purpose: 'move', action: '', quotes: [] }))
        collectDesigns(work, { ...obj, beats: rawList }, parts, stubBeats)
    }

    const speech = options.dialogue
        ? identifyVoices(
              obj,
              parts,
              work.cast.map((c) => c.name)
          )
        : []
    const speechTexts = speech.map((v) => v.text)

    type ParsedRow = {
        row: Record<string, unknown>
        sources: number[]
        purpose: Purpose
        quotes: number[]
        visual: string
        shot: Shot
        actors: number[]
        acting: ReturnType<typeof parseActing>
        location?: string
        pageGroup: number
        rowBand: number
        scale: number
        focus: boolean
        intention: string
        view: FrameSpec['view']
        anchor: FrameSpec['anchor']
        gaze: FrameSpec['gaze']
        space: 'left' | 'right'
        width: number
        ratio: number
        align: number
        gap: number
        pause: boolean
        turn: boolean
    }

    const usedQuotes = new Set<number>()
    let prevSource = 1
    let validEnglishVisuals = 0
    const parsed: ParsedRow[] = []

    for (const [i, item] of rawList.entries()) {
        if (!item || typeof item !== 'object') continue
        const row = item as Record<string, unknown>

        // Parse & clamp source indices gracefully so one minor slip doesn't void the batch.
        const rawSources = Array.isArray(row.sources)
            ? [...new Set(row.sources.filter((n): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= parts.length))].sort(
                  (a, b) => a - b
              )
            : []
        const sources = rawSources.length ? rawSources : [Math.min(parts.length, Math.max(1, prevSource))]
        prevSource = sources[sources.length - 1]

        const quotes = options.dialogue && Array.isArray(row.quotes)
            ? [...new Set(row.quotes.filter((n): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= speech.length))]
                  .filter((id) => {
                      if (usedQuotes.has(id)) return false
                      if (!options.keepAll && !sources.includes(speech[id - 1].source)) return false
                      usedQuotes.add(id)
                      return true
                  })
                  .slice(0, options.keepAll ? speech.length : 2)
            : []

        const pKind = validOption<Purpose>(row.purpose, purpose, quotes.length ? 'converse' : 'move')
        const rawShot = validOption<Shot>(row.shot, {
            auto: 1,
            wide: 1,
            full: 1,
            medium: 1,
            close: 1,
            extreme: 1,
            detail: 1,
            reaction: 1,
            shoulder: 1,
            pair: 1,
            profile: 1,
            back: 1,
            low: 1,
            overhead: 1,
            slant: 1,
            pov: 1,
            empty: 1,
            silhouette: 1
        } as Record<Shot, number>, 'auto')
        const visual = cleanSingleVisual(row.visual ?? row.action, speechTexts)
        if (visual) validEnglishVisuals++

        const actors = rawShot === 'empty' ? [] : resolveActorIds(row.actors, work)
        const acting = rawShot === 'empty' ? [] : safeActing(row.acting, actors, work)

        let location: string | undefined
        if (typeof row.place === 'string' && row.place.trim() && work.continuity?.locations?.length) {
            const want = normLabel(row.place)
            location = work.continuity.locations.find((s) => normLabel(s.name) === want)?.id
        }

        const focus = row.focus === true
        const anchorVal = rawShot === 'empty' ? 'empty' : validOption(row.anchor, anchors, 'center')
        parsed.push({
            row,
            sources,
            purpose: pKind,
            quotes,
            visual: visual || localVisual(parts[sources[0] - 1].line, rawShot === 'auto' ? 'medium' : rawShot),
            shot: rawShot,
            actors,
            acting,
            location,
            pageGroup: Math.max(1, Math.round(clampNum(row.page, 1, 200, Math.floor(i / Math.max(1, work.max)) + 1))),
            rowBand: Math.max(1, Math.round(clampNum(row.row, 1, 18, i + 1))),
            scale: clampNum(row.scale, 0.65, 2.5, focus ? 1.72 : 1),
            focus,
            intention: narrativeText(cleanString(row.intent ?? row.intention, 140)),
            view: validOption(row.view, views, 'eye'),
            anchor: anchorVal,
            gaze: anchorVal === 'empty' ? 'none' : validOption(row.gaze, gazes, 'none'),
            space: row.space === 'left' ? 'left' : 'right',
            width: clampNum(row.width, 45, 100, focus ? 100 : 86),
            ratio: clampNum(row.ratio, 0.45, 2.1, focus ? 1.45 : 1.12),
            align: clampNum(row.align, 0, 100, 50),
            gap: clampNum(row.gap, 0, 550, focus ? 180 : 70),
            pause: row.pause === true,
            turn: row.turn === true
        })
    }

    if (!parsed.length || validEnglishVisuals === 0) throw Error('format')

    // If keepAll is enabled, route any omitted dialogue into matching panels
    // and split panels carrying >2 quotes into paired continuation cuts.
    let finalRows = parsed
    if (options.dialogue && options.keepAll && speech.length) {
        const beats: Beat[] = parsed.map((p) => ({
            sources: p.sources,
            purpose: p.purpose,
            action: p.visual,
            quotes: p.quotes,
            location: p.location
        }))
        const staged = stageDialogue(beats, speech, true)
        const expanded: ParsedRow[] = []
        let srcIdx = 0
        for (const beat of staged) {
            const matchIdx =
                srcIdx < parsed.length && parsed[srcIdx].visual === beat.action ? srcIdx++ : Math.max(0, srcIdx - 1)
            const base = parsed[matchIdx]
            expanded.push({
                ...base,
                sources: beat.sources,
                purpose: beat.purpose,
                quotes: beat.quotes,
                location: beat.location ?? base.location
            })
        }
        finalRows = expanded
    }

    // Group page markers & track rows per page so mangaSheet/balanceManga align cleanly.
    const pageOrder = new Map<number, number>()
    const bandState = new Map<string, { band: number; across: number; prevRow: number; count: number }>()
    const maxPerPage = work.format === 'manga' ? Math.max(1, work.max) : 18

    for (const [i, item] of finalRows.entries()) {
        const previous = work.cuts.at(-1)
        const n = work.cuts.length
        const srcParts = item.sources.map((j) => parts[j - 1])
        const shot =
            options.shot !== 'auto'
                ? options.shot
                : item.shot === 'auto' ||
                    previous?.shot === item.shot ||
                    (item.shot === 'wide' && item.purpose === 'response')
                  ? cameraFor(item.purpose, previous?.shot, n)
                  : item.shot
        const cut = localCut(srcParts[0].line, n, work.format, work.cast, shot, false)
        cut.sources = panelSources(srcParts)
        cut.visual = item.visual
        if (item.location) cut.location = item.location
        cut.actors = item.actors.map((id) => work.cast[id - 1].id)
        if (item.acting.length) cut.acting = item.acting
        cut.letters = item.quotes.map((id, j) => {
            const v = speech[id - 1]
            const balloon = letter(v.text, v.kind, j, work.rtl, v.who)
            balloon.source = lineKey(parts[v.source - 1].line)
            balloon.quote = v.index
            if (item.quotes.length === 1) balloon.x = item.space === 'right' ? 95 : 5
            return balloon
        })
        if (cut.letters.length === 1 && cut.letters[0].text.length > 120) splitLetter(cut, 0)
        frameBeat(cut, item.purpose, n, item.pause)

        if (options.planPages !== false) {
            if (!pageOrder.has(item.pageGroup)) pageOrder.set(item.pageGroup, pageOrder.size)
            const pgIdx = pageOrder.get(item.pageGroup)!
            const marker = hash64(work.id + '/' + batch + '/' + pgIdx)
            const st = bandState.get(marker) ?? { band: 0, across: 0, prevRow: 0, count: 0 }
            const subPage = Math.floor(st.count / maxPerPage)
            if (!st.count || item.rowBand !== st.prevRow || st.across >= 3) {
                st.band++
                st.across = 0
            }
            st.prevRow = item.rowBand
            st.across++
            st.count++
            bandState.set(marker, st)

            const spec: FrameSpec = {
                id: i + 1,
                intention: item.intention,
                focus: item.focus,
                row: st.band,
                page: marker + '-' + subPage,
                shot,
                scale: item.scale,
                view: item.view,
                anchor: item.anchor,
                gaze: item.gaze,
                space: item.space,
                width: item.width,
                ratio: item.ratio,
                align: item.align,
                gap: item.gap
            }
            placeComposition(spec, cut, work, work.cuts)
        } else if (work.format === 'manga' && item.turn && n > 0) {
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
    const groups = options.singlePass ? scriptGroupsSingle(lines) : scriptGroups(lines)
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
        if (options.singlePass) {
            const answer = await ask(singlePassRequest(work, group, options, work.cuts), 'single', batch)
            decodeSinglePassBatch(answer, group, work, batch, options)
            if (batch + 1 < groups.length) await save(undefined, undefined, batch + 1)
            continue
        }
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
