import { v4 } from 'uuid'
import { artId, type IllustrationLook } from '../postTools/illustrations'
import type { CastMember, Position } from '../postTools/artCast'
import { matchCast } from '../postTools/artCast'
import { anchor, type Anchor, type Passage } from './passages'
import { lineKey } from './evidence'
import { dialogueLines } from './comicSpeech'
import { boundaries } from './pagination'
export { quoted, dialogueLines } from './comicSpeech'

export type Format = 'webtoon' | 'manga'
export type LetterKind = 'speech' | 'thought' | 'caption' | 'shout' | 'overlay' | 'cover'
export type Letter = {
    id: string
    kind: LetterKind
    text: string
    original: string
    who: string
    auto?: boolean
    source?: string
    quote?: number
    x: number
    y: number
    width: number
    size: number
    oval?: boolean
    tail?: 'short' | 'full' | 'none'
    tailX: number
    tailY: number
}
export type Box = { x: number; y: number; w: number; h: number }
export const angles = {
    auto: ['자동', 'Auto', ''],
    wide: ['풍경', 'Wide', 'A wide establishing view, the setting in clear focus.'],
    medium: ['중경', 'Medium', 'A medium shot at eye level with a clear silhouette.'],
    close: ['근접', 'Close-up', 'An intimate close-up with precise eyes and expression.'],
    detail: ['사물 · 손', 'Insert', 'A tight insert showing the essential object and hands, faces outside the frame.'],
    reaction: ['반응', 'Reaction', 'A silent reaction shot showing a subtle change in expression.'],
    pair: ['투 숏', 'Two-shot', 'A two-shot with the subjects separated in depth, both faces readable.'],
    shoulder: ['어깨 너머', 'Over shoulder', 'View past a blurred foreground shoulder toward the other face.'],
    overhead: ['부감', 'High angle', 'Look down from above, emphasizing distance and the geometry of the ground.'],
    low: ['앙각', 'Low angle', 'A dramatic view from below, looking up along strong converging lines.'],
    full: ['전신 · 동작', 'Full figure', 'A full figure in motion with space ahead in the direction of travel.'],
    pov: ['1인칭 시점', 'Point of view', 'Through the eyes of the observer, the subject facing the viewer.'],
    profile: [
        '옆모습',
        'Profile',
        'A profile against a simple background, with negative space along the line of sight.'
    ],
    back: ['뒷모습', 'Rear view', 'View from behind the subject, looking out into the scene.'],
    extreme: [
        '눈 · 표정 확대',
        'Extreme close-up',
        'A narrow horizontal crop on the eyes, with brows and lashes clearly defined.'
    ],
    slant: ['기울인 구도', 'Dutch angle', 'A tilted horizon, strong diagonal line of motion and foreshortening.'],
    silhouette: ['실루엣', 'Silhouette', 'Backlighting outlines a clean silhouette in a field of light.'],
    empty: ['빈 공간', 'Cutaway', 'A quiet cutaway to the surroundings without people.']
}
export type Shot = keyof typeof angles
export const purpose = {
    open: ['공간 소개', 'Establish'],
    lead: ['예고', 'Anticipation'],
    move: ['동작', 'Movement'],
    reveal: ['발견', 'Reveal'],
    impact: ['강조', 'Impact'],
    response: ['반응', 'Reaction'],
    converse: ['대화', 'Conversation'],
    rest: ['여운', 'Pause'],
    change: ['장면 전환', 'Transition']
}
export type Purpose = keyof typeof purpose
export const shotNames = Object.keys(angles)
    .filter((s) => s !== 'auto')
    .join('|')
export type Acting = {
    actor: string
    position: Position
    gaze: 'left' | 'right' | 'toward' | 'away' | 'down' | 'up' | 'none'
    pose: string
    outfit?: string
}
export type Cut = {
    id: string
    sources: (Anchor & { range?: [number, number] })[]
    letters: Letter[]
    visual: string
    shot: Shot
    purpose?: Purpose
    location?: string
    composition?: {
        intention: string
        focus: boolean
        row: number
        scale: number
        page: string
        view: 'above' | 'below' | 'eye' | 'behind' | 'overhead' | 'side' | 'diagonal'
        gaze: Acting['gaze']
        anchor: 'left' | 'center' | 'right' | 'empty'
    }
    align?: number
    actors: string[]
    acting?: Acting[]
    ref?: string
    past?: import('./comicArt').Framing[]
    seed?: number
    crop?: Box
    fit: boolean
    zoom: number
    x: number
    y: number
    textOnly: boolean
    textBackground?: 'tone' | 'night' | 'blank'
    gap: number
    width: number
    ratio: number
    breakBefore?: boolean
    guard?: Box
    custom?: boolean
}
export type Episode = {
    id: string
    title: string
    format: Format
    updated: number
    cuts: Cut[]
    min: number
    max: number
    look: IllustrationLook
    cast: CastMember[]
    references: boolean
    rtl: boolean
    layout: 'auto' | 'even' | 'impact' | 'side' | 'opening' | 'rhythm' | 'strips'
    tone: 'color' | 'gray' | 'ink'
    dots: number
    complete?: boolean
    last?: string
    paper: string
    selected?: Anchor[]
    omitted?: string[]
    visualStory?: boolean
    directorSlot?: import('./directorRoute').DirectorRoute
    continuity?: import('./comicContinuity').Continuity
}
export type Studio = { version: number; works: Episode[] }
/** Only replace this device's episodes. A connected phone may be protecting
 * the same piece of art for a second project with a different episode id. */
export function episodePins(shared: Record<string, string[]> | undefined, previous: Episode[], next: Episode[]) {
    const refs = new Map(Object.entries(shared ?? {}).filter(([, list]) => Array.isArray(list)))
    for (const work of previous) refs.delete(work.id)
    for (const work of next) {
        const used = new Set(
            work.cuts.flatMap((c) => [c.ref, ...(c.past ?? []).map((item) => item.ref)].filter((ref) => artId(ref)))
        )
        if (used.size) refs.set(work.id, [...used])
    }
    return Object.fromEntries(refs)
}
export const newStudio = (): Studio => ({ version: 0, works: [] })
export const copy = <T>(data: T): T => JSON.parse(JSON.stringify(data))
export const between = (v: number, min: number, max: number) =>
    Math.max(min, Math.min(max, Number.isFinite(v) ? v : min))
export function cutSources(cut: Cut, index: Map<string, Passage>) {
    return cut.sources.map((s) => {
        const origin = index.get(lineKey(s))
        if (!origin || !s.range) return origin
        const [start, end] = s.range
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > origin.text.length)
            return
        return { ...origin, text: origin.text.slice(start, end), offset: start }
    })
}
export function validCut(cut: Cut, index: Map<string, Passage>) {
    return cut.sources.length > 0 && cutSources(cut, index).every(Boolean)
}
export function panelSets(cuts: Cut[], minimum: number, maximum: number) {
    const low = between(Math.floor(minimum), 1, 6),
        high = between(Math.floor(maximum), low, 6)
    const groups: Cut[][] = []
    for (let i = 0; i < cuts.length;) {
        let end = i + 1
        while (end < cuts.length && !cuts[end].breakBefore) end++
        let count = end - i
        while (count) {
            const n = Math.ceil(count / high)
            const amount = n > 1 && count >= n * low ? Math.min(high, count - (n - 1) * low) : Math.min(high, count)
            groups.push(cuts.slice(i, i + amount))
            count -= amount
            i += amount
        }
    }
    return groups
}
export function unfinished(cut: Cut) {
    return cut.textOnly ? !cut.letters.some((l) => l.text.trim()) : !cut.ref
}
export function letter(text = '', kind: LetterKind = 'speech', n = 0, rtl = false, who = ''): Letter {
    const flip = (n % 2 === 1) !== rtl
    return {
        id: v4(),
        kind,
        text,
        original: text,
        who,
        x: flip ? 95 : 5,
        y: 5 + (n % 3) * 30,
        width: text.length > 52 ? 91 : kind === 'caption' ? 85 : 54,
        auto: true,
        size: 1,
        oval: true,
        tail: 'short',
        tailX: flip ? 55 : 45,
        tailY: Math.min(92, 34 + (n % 3) * 26)
    }
}
export function separate(s: string) {
    const mid = Math.floor(s.length / 2)
    const edges = Array.from(s.matchAll(/[.?!…。,，！？](?:\s+|$)|\s+/gu), (m) => m.index + m[0].length).filter(
        (i) => i >= s.length * 0.25 && i <= s.length * 0.75
    )
    const cut =
        edges.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0] ??
        boundaries(s).find((i) => i >= mid && i < s.length) ??
        0
    return [s.slice(0, cut), s.slice(cut)]
}
export function splitLetter(cut: Cut, i: number) {
    const old = cut.letters[i]
    if (!old || Array.from(old.text).length < 2) return
    const [a, b] = separate(old.text)
    if (!a || !b) return
    const initial = old.text === old.original
    cut.letters.splice(
        i,
        1,
        { ...old, text: a, original: initial ? a : old.original },
        { ...old, id: v4(), text: b, original: initial ? b : '', x: 100 - old.x, y: Math.min(90, old.y + 30) }
    )
}
export function defaultAngle(p: Passage, i: number): Shot {
    if (/(열쇠|봉투|단추|편지|손끝|시곗바늘|문고리|key\b|letter\b|ring\b)/i.test(p.text)) return 'detail'
    if (!i || /(?:한편|다음 날|장면 전환|meanwhile|the next day)/i.test(p.text)) return 'wide'
    if (/(?:달려|내달|뛰어|뛰었|도약|쫓아|chase|sprint)/i.test(p.text)) return 'full'
    if (/(?:충돌|폭발|내리쳤|휘둘|폭음|crash|blast)/i.test(p.text)) return 'slant'
    if (/(?:눈동자|동공|눈매|눈썹|pupil)/i.test(p.text)) return 'extreme'
    if (/(?:돌아섰|멀어지|등을 돌|walking away)/i.test(p.text)) return 'back'
    if (/(?:내려다|발밑|전경|overlook)/i.test(p.text)) return 'overhead'
    if (dialogueLines(p).length) return (['close', 'shoulder', 'pair', 'profile', 'medium'] as Shot[])[i % 5]
    return (['reaction', 'profile', 'back', 'wide', 'medium'] as Shot[])[i % 5]
}
export function localVisual(p: Passage, shot: Shot) {
    const narration = p.text.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu, ' ')
    if (/[a-zA-Z]{3}/.test(narration) && !/[가-힣]/.test(narration)) return narration.trim().slice(0, 1200)
    const things = [
        [/열쇠/, 'a key'],
        [/일지|장부/, 'an open ledger'],
        [/신호등|신호기/, 'a signal light'],
        [/봉투/, 'an envelope'],
        [/책상/, 'a desk'],
        [/전화기|휴대폰/, 'a phone'],
        [/우산/, 'an umbrella'],
        [/시계/, 'a clock']
    ] as const
    const places = [
        [/등대/, 'a lighthouse'],
        [/역사 안|승강장|플랫폼/, 'a station platform'],
        [/교실/, 'a classroom'],
        [/복도/, 'a corridor'],
        [/숲길/, 'a forest path'],
        [/해변/, 'the seashore'],
        [/거실/, 'a living room'],
        [/카페/, 'a cafe']
    ] as const
    const noun = things.find(([r]) => r.test(narration))?.[1]
    const place = places.find(([r]) => r.test(narration))?.[1]
    const action = dialogueLines(p).length && shot !== 'detail' ? 'The speaker pauses mid-conversation.' : ''
    return [noun ? 'Focus on ' + noun + '.' : '', place ? 'The setting is ' + place + '.' : '', action]
        .filter(Boolean)
        .join(' ')
}
export function localCut(
    p: Passage,
    i: number,
    format: Format,
    cast: CastMember[],
    angle: Shot = 'auto',
    lettering = true
): Cut {
    const shot = angle === 'auto' ? defaultAngle(p, i) : angle
    const quotes = dialogueLines(p)
    const rtl = format === 'manga'
    const texts = quotes
    const letters = lettering
        ? texts.map(({ text, who }, j) => ({
              ...letter(text, /[!！]$/.test(text) ? 'shout' : 'speech', j, rtl, who),
              source: lineKey(p),
              quote: j
          }))
        : []
    const cut: Cut = {
        id: v4(),
        sources: [anchor(p)],
        shot,
        letters,
        visual: localVisual(p, shot),
        actors: matchCast(cast, p.text).map((c) => c.id),
        textOnly: false,
        fit: false,
        zoom: 1,
        x: 50,
        y: 50,
        gap: i ? 96 : 0,
        width: shot === 'detail' ? 70 : shot === 'wide' ? 100 : 90,
        ratio: shot === 'wide' ? 0.72 : shot === 'detail' ? 0.9 : 1.32
    }
    if (letters.length === 1 && Array.from(letters[0].text).length > 120) {
        splitLetter(cut, 0)
        letters[0].y = 2
        letters[1].y = 98
    }
    return cut
}
export function composeEpisode(
    title: string,
    format: Format,
    lines: Passage[],
    look: IllustrationLook,
    cast: CastMember[],
    min: number,
    max: number,
    shot: Shot,
    letters = true
): Episode {
    const cuts = lines.map((p, i) => localCut(p, i, format, cast, shot, letters))
    return {
        id: v4(),
        title,
        format,
        updated: Date.now(),
        cuts,
        min,
        max,
        selected: lines.map((p) => anchor(p)),
        visualStory: true,
        look: copy(look),
        cast: copy(cast),
        references: false,
        rtl: format === 'manga',
        layout: 'auto',
        tone: format === 'manga' ? 'ink' : 'color',
        dots: 0,
        paper: '#ffffff'
    }
}
export function alternate(episode: Episode) {
    const manga = episode.format === 'webtoon'
    const draft = copy(episode)
    draft.id = v4()
    draft.format = manga ? 'manga' : 'webtoon'
    draft.rtl = manga
    draft.tone = manga ? 'ink' : 'color'
    draft.complete = false
    draft.updated = Date.now()
    for (const c of draft.cuts) {
        c.fit = true
        for (const bubble of c.letters) {
            bubble.x = 100 - bubble.x
            bubble.tailX = 100 - bubble.tailX
        }
    }
    return draft
}
