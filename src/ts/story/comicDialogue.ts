import type { Beat } from './adaptation'
import { dialogueLines } from './comicSpeech'
import { displaySpeaker } from './novel'
import type { Extract } from './evidence'

export type Voice = { source: number; index: number; text: string; who: string; kind: 'speech' | 'thought' | 'shout' }
export type LineDirection = Pick<Voice, 'kind' | 'who'> & { length: number }
export const voiceLimit = 12

export function voices(parts: Extract[]): Voice[] {
    const list: Voice[] = []
    for (const [i, e] of parts.entries()) {
        for (const { index, text, pos, who } of dialogueLines(e.line)) {
            if (pos < e.start || pos >= e.start + e.text.length) continue
            const kind = /[!！]$/.test(text.trim()) ? 'shout' : 'speech'
            list.push({ source: i + 1, index, text, who, kind })
        }
    }
    return list
}

/** Model-suggested labels only fill unnamed speakers. A quote ID never
 * authorizes the model to replace the actual words, even in keep-all mode. */
export function identifyVoices(raw: unknown, parts: Extract[], cast: string[]) {
    const dialogue = voices(parts)
    const lines = (raw as { delivery?: unknown[] })?.delivery
    if (!Array.isArray(lines)) return dialogue
    const seen = new Set<number>()
    const words = parts.map((p) => p.text).join('\n')
    for (const item of lines.slice(0, Math.max(voiceLimit * 2, dialogue.length * 2))) {
        const row = item as { id?: number; speaker?: string; kind?: string }
        const id = row?.id
        if (!Number.isSafeInteger(id) || !dialogue[id - 1] || seen.has(id)) continue
        seen.add(id)
        const voice = dialogue[id - 1]
        if (!voice.who && typeof row.speaker === 'string' && /^[\p{L}\p{N}][\p{L}\d .·_-]{0,42}$/u.test(row.speaker)) {
            const name = displaySpeaker(row.speaker)
            if (name && (cast.includes(name) || words.includes(name))) voice.who = name
        }
        if (row.kind === 'thought' || row.kind === 'shout') voice.kind = row.kind
    }
    return dialogue
}

function describe(line: Voice): LineDirection {
    return { kind: line.kind, who: line.who, length: line.text.length }
}

function fill(beats: Beat[], speech: Voice[]) {
    const anchors = beats.map((b) => ({ ...b, preferred: b.quotes, quotes: [] as number[] }))
    let cursor = 0
    for (const [i, line] of speech.entries()) {
        const id = i + 1
        // A selected beat is preferable. If omitted, put the speaker on the
        // nearest frame covering this source, never ahead of an earlier line.
        let target = anchors.findIndex(
            (b, j) => j >= cursor && b.preferred.includes(id) && b.sources.includes(line.source)
        )
        if (target < 0) target = anchors.findIndex((b, j) => j >= cursor && b.sources.includes(line.source))
        if (target < 0) {
            const next = anchors.findIndex((b, j) => j >= cursor && b.sources[0] > line.source)
            target = next < 0 ? anchors.length : next
            if (anchors[cursor]?.quotes.length && target === cursor) target++
            anchors.splice(target, 0, { ...followUp(line.source, [], anchors[target - 1]?.location), preferred: [] })
        }
        anchors[target].quotes.push(id)
        cursor = target
    }
    return anchors.map(({ preferred, ...beat }) => beat)
}
function followUp(source: number, quotes: number[], location?: string): Beat {
    return {
        purpose: 'converse',
        sources: [source],
        action: 'Continue this exchange in the same setting. Show the next speaker or a listening reaction, keeping the visible action unchanged.',
        quotes,
        location
    }
}

/** The page director sees who is speaking and how much blank space the
 * balloons need, without receiving a second copy of the dialogue. */
export function stageDialogue(beats: Beat[], lines: Voice[], all: boolean) {
    const routed = all ? fill(beats, lines) : beats
    const staged: Beat[] = []
    for (const beat of routed) {
        const groups: number[][] = [[]]
        for (const id of beat.quotes) {
            const last = groups.at(-1)
            if (!lines[id - 1]) continue
            if (last.length >= 2 || (last.length && lines[last[0] - 1].text.length + lines[id - 1].text.length > 118))
                groups.push([id])
            else last.push(id)
        }
        for (const [i, quotes] of groups.entries()) {
            const next = i ? followUp(lines[quotes[0] - 1].source, quotes, beat.location) : { ...beat, quotes }
            if (i) next.sources = [...new Set(quotes.map((id) => lines[id - 1].source))]
            if (quotes.length) next.lettering = quotes.map((id) => describe(lines[id - 1]))
            staged.push(next)
        }
    }
    return staged
}
