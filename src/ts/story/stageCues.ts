import { directionsPattern, styledText, picturePattern } from './stageNotation'
import { safeText, narrativeText, readableCopy } from './narrative'
import { displaySpeaker, spoken, type Beat, type StageOverride, type Zone } from './novel'

import { readCommand, type StageCommand } from './stageCommands'
import { scriptRows } from './narrative'
import { stageOffsets } from './stageOffsets'
import type { Passage } from './passages'

type Tag = {
    at: number
    offset?: number
    image?: string
    back?: boolean
    emotion?: boolean
    command?: StageCommand
    meta?: 'speakers' | 'touch'
    payload?: unknown
}

/** Replace candidate cue spans with a visible marker before running the same
 * private-region filter used by the reader. Hidden comments in tools, code
 * blocks and conditional expressions must never drive a scene. */
export function authoredTags(raw: string): Tag[] {
    if (!raw || !/[<!{*]/.test(raw)) return []
    const found: Tag[] = []
    for (const m of raw.matchAll(directionsPattern)) {
        const command = readCommand(m[1], m[2], m[3])
        if (command) found.push({ at: m.index, command })
    }
    for (const m of raw.matchAll(picturePattern)) {
        const name = (m[2] ?? m[3] ?? m[4] ?? '').trim()
        const kind = (m[1] ?? '').toLowerCase()
        if (name && !/^(\w+:|\/|\\)/.test(name))
            found.push({
                at: m.index,
                image: name,
                back: /^(?:bg|background)$/i.test(kind),
                emotion: /^(?:emotion|emo|face|portrait|sprite|char|character)$/i.test(kind)
            })
    }
    for (const m of raw.matchAll(/<!--\s*s2d-vn:(speakers|touch)\s+([\s\S]{1,131072}?)-->/gi)) {
        try {
            const payload = JSON.parse(m[2])
            if (payload && typeof payload === 'object')
                found.push({ at: m.index, meta: m[1].toLowerCase() as 'speakers' | 'touch', payload })
        } catch {
            /* An unfinished or broken metadata block is inert. */
        }
    }
    if (!found.length) return []
    const sentinel = '\uE046'
    const hide = (all: string) => sentinel + all.slice(1).replace(/[^\r\n]/g, ' ')
    const probe = raw
        .replace(/<!--\s*s2d-vn:(?:speakers|touch)\s+[\s\S]{1,131072}?-->/gi, hide)
        .replace(picturePattern, hide)
        .replace(directionsPattern, hide)
    const visible = safeText(probe)
    return found.filter((tag) => visible[tag.at] === sentinel).sort((a, b) => a.at - b.at)
}

function cleanName(input: unknown) {
    return typeof input === 'string' && /^[\p{L}\d .·()_-]{1,48}$/u.test(input) ? displaySpeaker(input) : undefined
}
function subtitle(value: unknown) {
    if (typeof value !== 'string' || value.length > 500) return ''
    const line = narrativeText(value).replace(/\s+/g, ' ').trim()
    return line.startsWith('/') ? '' : line.slice(0, 130)
}
export function importedDetails(tags: Tag[]) {
    const speakers = tags.findLast((t) => t.meta === 'speakers')?.payload
    const metadata = tags.findLast((t) => t.meta === 'touch')?.payload as Record<string, unknown>
    const cast = new Map<string, StageOverride>()
    if (Array.isArray(metadata?.touch))
        for (const item of metadata.touch.slice(0, 32)) {
            const name = cleanName(item?.name)
            if (!name) continue
            const details: StageOverride = {}
            for (const part of ['head', 'face', 'shoulder', 'hands'] as Zone[]) {
                const area = item[part]
                const first = subtitle(area?.first)
                const again = subtitle(area?.again)
                if (first) (details.touch ??= {})[part] = first
                if (again) (details.touchAgain ??= {})[part] = again
                const face = area?.image
                if (typeof face === 'string' && /^[\p{L}\d _().-]{1,110}$/u.test(face))
                    (details.touchFace ??= {})[part] = face
            }
            cast.set(name, details)
        }
    const choices = Array.isArray(metadata?.replies) ? metadata.replies.slice(0, 6).map(subtitle).filter(Boolean) : []
    return {
        speaker: (paragraph: number) => (Array.isArray(speakers) ? cleanName(speakers[paragraph - 1]) : undefined),
        cast,
        choices
    }
}

export type Typeface = { start: number; stop: number; tokens: string }
export function decoratedSpans(beat: Beat, raw: string): Typeface[] {
    if (!beat || !raw?.includes('[[')) return []
    const src = raw.slice(beat.line.start, beat.line.end)
    if (!src.includes('[[')) return []
    const spans: Typeface[] = []
    const words = spoken(beat)
    const visible = safeText(src)
    const shift = beat.offset + beat.header
    styledText(src, (body, tokens, offset, head) => {
        const label = readableCopy(body, visible.slice(offset + head, offset + head + body.length))
            .replace(/[ \t]+/g, ' ')
            .trim()
        if (label) {
            const before = readableCopy(src.slice(0, offset), visible.slice(0, offset))
                .replace(/[ \t]+/g, ' ')
                .trimStart()
            const from = before.length - shift
            const start = Math.max(0, from),
                stop = Math.min(words.length, from + label.length)
            if (stop > start && words.slice(start, stop) === label.slice(start - from, stop - from))
                spans.push({ start, stop, tokens: tokens.join(' ') })
        }
        return body
    })
    return spans
}

/** A JSON string uses escaped indices. Decode only the selected spoken row,
 * resolve offsets there, then bind them to its real row in the message. */
export function scriptTags(raw: string) {
    const hints: Tag[] = []
    scriptRows(raw, (row, value, entry) => {
        for (const [type, spec] of [
            ['fx', row.vnFx ?? row.fx ?? row.vnEffects],
            ['sfx', row.vnSfx ?? row.sfx]
        ] as const) {
            for (const part of Array.isArray(spec) ? spec.slice(0, 32) : [spec]) {
                if (typeof part !== 'string' || part.length > 560) continue
                const [id, ...args] = part
                    .trim()
                    .replace(/^\*?(?:s?fx-)?|\*$/gi, '')
                    .split('|')
                const command = readCommand(type, id, args.join('|'))
                if (command) hints.push({ at: entry.start, offset: 0, command })
            }
        }
        const at = stageOffsets(value, true)
        const local = { ...entry, start: 0, end: value.length, script: false } as Passage
        for (const tag of authoredTags(value)) {
            if (tag.meta) continue
            hints.push({ ...tag, at: entry.start, offset: at(local, tag.at) })
        }
    })
    return hints
}
