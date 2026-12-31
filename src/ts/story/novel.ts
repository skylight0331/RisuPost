import type { Passage } from './passages'
import type { Illustration } from '../postTools/illustrations'
import { hash64 } from '../storage/chatFingerprint'
import { dialogueSpans } from './dialogueSpans'
import { boundaries } from './pagination'
import type { SpellKind } from './stageSettings'
import { spellFor } from './performance'

export type Zone = 'head' | 'face' | 'shoulder' | 'hands'
import { effectIds, type StageSignals } from './stageVocabulary'
export const gestures = effectIds('motion')
export const frames = ['ensemble', 'solo', 'pair', 'setting'] as const
export const depths = ['front', 'middle', 'back'] as const
export const cameras = effectIds('camera')
export const lights = effectIds('light')
export const sounds = effectIds('sound')

export type Intervention = StageSignals & {
    at: number
    target?: string
    partner?: string
    frame?: (typeof frames)[number]
    overlay?: 'normal' | 'phone' | 'spell'
    face?: string
    bubble?: string
    mode?: 'whisper' | 'shout' | 'regular'
}
export type StageOverride = StageSignals & {
    subject?: string
    focus?: string
    frame?: (typeof frames)[number]
    depth?: (typeof depths)[number]
    illustration?: string
    pinnedShot?: string
    shotFit?: 'fit' | 'cover'
    listeners?: {
        name: string
        face?: string
        motion?: (typeof gestures)[number]
        pos?: StageOverride['pos']
        facing?: StageOverride['facing']
        depth?: StageOverride['depth']
        bubble?: string
    }[]
    events?: Intervention[]
    mode?: Intervention['mode']
    facing?: 'left' | 'right' | 'front'
    responses?: import('./stageReplies').ActorResponses[]
    touchAgain?: Partial<Record<Zone, string>>
    touchFace?: Partial<Record<Zone, string>>
    name?: string
    art?: 'auto' | 'none' | 'cast' | 'scene'
    pos?: 'left' | 'middle' | 'right'
    face?: string
    background?: string
    scenery?: string
    reaction?: string
    bubble?: string
    touch?: Partial<Record<Zone, string>>
    overlay?: 'normal' | 'phone' | 'spell'
    spell?: SpellKind
    choices?: string[]
    cut?: boolean
}
export type Beat = {
    line: Passage
    index: number
    offset: number
    text: string
    actor: string
    narration: boolean
    token: string
    header?: number
    phone?: boolean
    spell?: SpellKind
}
export type StageImage = {
    asset?: string
    art?: Pick<Illustration, 'ref' | 'width' | 'height' | 'scene'>
    person?: boolean
}
const named = /^([\p{L}\p{N}][\p{L}\p{N} ._·-]{0,32}?)(?:\s*[:：]\s*|\s+(?=[“「『"]))/u
const messenger =
    /^\s*(?:\[(?:문자(?:메시지)?|톡|카톡|메시지|쪽지|DM|text|message|chat|SMS)\]|【(?:문자|톡|메시지)】)\s*/i
const narrator =
    /^(?:narrat(?:or|ion|ive)|stage directions?|지문|서술(?:자|문)?|나레이터|내레이터|나레이션|내레이션|해설(?:자)?|묘사|地の文|ナレーション|旁白)$/i
const proseLabel =
    /^\s*(?:\[(?:지문|서술(?:자)?|나레이션|내레이션|narrat(?:or|ion))\]|【(?:지문|서술|旁白)】)\s*[:：]?\s*/i
export function displaySpeaker(name: string | undefined) {
    if (!name) return ''
    const value = name.trim()
    return narrator.test(value.replace(/^\[|\]$/g, '')) ? '' : value
}

export function speaker(line: Passage) {
    const raw = line.text.replace(messenger, '').trim()
    if (
        proseLabel.test(raw) ||
        (line.speaker && narrator.test(line.speaker.trim()) && (line.script || !named.test(raw)))
    )
        return { actor: '', narration: true }
    const explicit = raw.match(named)
    if (line.role === 'user' && explicit && /^(?:나|me|user|self)$/i.test(explicit[1]))
        return { actor: displaySpeaker(line.speaker), narration: false }
    if (explicit && narrator.test(explicit[1])) return { actor: '', narration: true }
    if (
        explicit &&
        !/[!?。…]/.test(explicit[1]) &&
        !/^(?:https?|ftp|file|\d+)$/i.test(explicit[1]) &&
        !/\s(?:said|says|asked|말했다|가리켰다)$/i.test(explicit[1]) &&
        (raw.includes(':') || raw.includes('：') || /^[^\s]+[ \t]+[“「『"].*[”」』"]$/u.test(raw))
    )
        return { actor: explicit[1].trim(), narration: false }
    if (line.role === 'user' || (line.script && line.speaker))
        return { actor: displaySpeaker(line.speaker), narration: false }
    if (/^[“「『"«]/u.test(raw)) return { actor: '', narration: false }
    if (
        /^(?:\*|\[|>|\()/.test(raw) ||
        /[“「『"].+[”」』"].*\S/u.test(raw) ||
        /다[.。…](?:[.。…]*[)'”’]*)$/.test(raw) ||
        /(?:했다|있었다|였다|렸다|었다|았다|졌다|섰다|간다|보았다|건넸다|냈다|켰다|웠다|혔다|췄다|눴다|갔다|왔다|났다|이다|한다)[.。…]?$/.test(
            raw
        ) ||
        (!/[“”「」『』"]/u.test(raw) &&
            /(?:했다|있었다|이었다|였다|아니었다|보였다|들렸다|느껴졌다|남았다|놓였다|지나갔다|흘렀다|졌다|섰다|었다|았다|렸다|는다|이다)[.。…](?:\s|$)/.test(
                raw
            ))
    )
        return { actor: '', narration: true }
    return { actor: line.speaker, narration: false }
}
/** Nameplates replace explicit speech prefixes on stage. Beat offsets and
 * model inputs continue to refer to the complete unmodified passage. */
export function spoken(beat: Beat) {
    return beat.text.slice(beat.header || 0) || beat.text
}

// A single source paragraph can contain a dialogue in several voices. Use
// exact UTF-16 slices, including separators, so going back to an ebook or
// marking the end of a partially read line never loses a character.
function* exchanges(text: string) {
    let start = 0
    for (const match of text.matchAll(/\r?\n[ \t]*(?=\S)/g)) {
        const next = match.index + match[0].length
        const head = text.slice(next, next + 80)
        if (named.test(head) || proseLabel.test(head) || messenger.test(head) || /^[「『“"]/.test(head)) {
            yield [start, next]
            start = next
        }
    }
    yield [start, text.length]
}
export function splitBeats(lines: Passage[], limit = 220) {
    const result: Beat[] = []
    lines.forEach((line, index) => {
        for (const [a, z] of exchanges(line.text)) {
            const preserve = line.role === 'user' || line.script || messenger.test(line.text.slice(a, a + 24))
            const segments = preserve ? [{ from: a, to: z, prose: false }] : dialogueSpans(line.text, a, z)
            for (const { from: start, to, prose } of segments) {
                const text = line.text.slice(start, to)
                const role = speaker(start === 0 && to === line.text.length ? line : { ...line, text })
                const { actor, narration } = prose && !named.test(text) ? { actor: '', narration: true } : role
                const phone = text.match(messenger)?.[0] ?? ''
                const explicit = text.slice(phone.length).match(named)
                const prefix =
                    explicit &&
                    (explicit[1].trim() === actor ||
                        narrator.test(explicit[1]) ||
                        (line.role === 'user' && /^(?:나|me|user|self)$/i.test(explicit[1])))
                        ? explicit[0]
                        : ''
                const header = phone.length + (proseLabel.exec(text.slice(phone.length))?.[0].length ?? prefix.length)
                const edges = text.length > limit ? boundaries(text) : [0, text.length]
                let pos = 0
                while (pos < edges.length - 1) {
                    const offset = start + edges[pos]
                    let lastBreak = 0,
                        n = pos + 1
                    const span = pos === 0 ? Math.max(header + 1, limit) : Math.max(1, limit)
                    while (n < edges.length && edges[n] - edges[pos] <= span) {
                        if (/[.!?…。”」』\n]/u.test(text[edges[n] - 1])) lastBreak = n
                        n++
                    }
                    const stop =
                        n < edges.length && lastBreak > pos && edges[lastBreak] - edges[pos] > span * 0.35
                            ? lastBreak
                            : Math.max(n - 1, pos + 1)
                    const token = hash64(JSON.stringify([line.id, line.swipe, line.line, line.paragraph, offset]))
                    result.push({
                        line,
                        index,
                        offset,
                        text: text.slice(edges[pos], edges[stop]),
                        actor,
                        narration,
                        token,
                        header: pos === 0 ? header : 0,
                        phone: !!phone,
                        spell: line.script ? spellFor(line.speaker, line.category) : undefined
                    })
                    pos = stop
                }
            }
        }
    })
    return result
}
export function beatIndex(beats: Beat[], index: number, offset: number) {
    const n = beats.findLastIndex((b) => b.index === index && b.offset <= offset)
    return n < 0
        ? Math.max(
              0,
              beats.findIndex((b) => b.index === index)
          )
        : n
}
export function sceneHint(data: unknown, allowedNames: string[], assets: string[]) {
    if (!data || typeof data !== 'object') return {}
    const d = data as Record<string, unknown>
    return {
        ...(typeof d.name === 'string' && allowedNames.includes(d.name) ? { name: d.name } : {}),
        ...(typeof d.face === 'string' && assets.includes(d.face) ? { face: d.face } : {}),
        ...(d.pos === 'left' || d.pos === 'right' || d.pos === 'middle' ? { pos: d.pos as StageOverride['pos'] } : {})
    }
}
export function namedChoices(text: string) {
    return [...text.matchAll(/^(?:[ \t]*)(?:[1-9][.)]|[A-D][.)]|[①-⑨])\s+([^\n]{1,300})$/gm)]
        .map((m) => m[1])
        .slice(0, 6)
}

/** First beat the reader cannot prove was completely seen. A position
 * reached via search or the timeline is never a substitute for that proof. */
export function firstUnreadBeat(beats: Beat[], through: number, partial?: import('./passages').Anchor) {
    let lo = 0,
        hi = beats.length
    while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (beats[mid].line.at <= through) lo = mid + 1
        else hi = mid
    }
    if (lo === beats.length || !partial) return lo
    const start = lo,
        first = beats[start].line
    if (
        first.id !== partial.id ||
        first.swipe !== partial.swipe ||
        first.version !== partial.version ||
        !Number.isSafeInteger(partial.offset) ||
        !Number.isSafeInteger(partial.paragraph) ||
        partial.paragraph < 1 ||
        partial.offset < 0
    )
        return start
    while (lo < beats.length && beats[lo].line.at === first.at && beats[lo].line.paragraph < partial.paragraph) lo++
    const current = beats[lo]?.line
    if (
        !current ||
        current.at !== first.at ||
        current.paragraph !== partial.paragraph ||
        partial.offset > current.text.length
    )
        return start
    if (partial.offset > 0 && current.line !== partial.line) return start
    if (
        partial.offset === 0 &&
        current.paragraph > 1 &&
        beats[lo - 1]?.line.line !== partial.line &&
        current.line !== partial.line
    )
        return start
    while (beats[lo]?.line === current && beats[lo].offset + beats[lo].text.length <= partial.offset) lo++
    return lo
}
