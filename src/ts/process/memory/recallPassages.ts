import type { OpenAIChat } from '../index.svelte'
import { cleanMemory, type MemoryCard, type Source } from './memoryBook'
import type { RecallIntent } from './memoryStory'
import { sentenceRanges } from './sceneSignals'
import { turnStamp, type Passage } from './semantic/documents'

type Limits = Map<string, Source[]>

/** A turn can support several independent notes. One verified current note
 * never removes the restrictions on the other sentences in the same turn. */
export function passageLimits(cards: MemoryCard[]) {
    const current: Limits = new Map(), threads: Limits = new Map()
    function add(map: Limits, source: Source) {
        const refs = map.get(source.id)
        if (refs) refs.push(source)
        else map.set(source.id, [source])
    }
    for (const card of cards) {
        if (!card.pastEvent && card.phase !== 'resolved' && card.phase !== 'uncertain') continue
        for (const ref of card.sources) {
            if (card.pastEvent) add(current, ref)
            add(threads, ref)
        }
    }
    return { current, threads }
}

export function limitsFor(limits: ReturnType<typeof passageLimits>, intent: RecallIntent) {
    return intent === 'threads' || intent === 'current' ? limits[intent] : undefined
}

/** Only project offsets onto the exact scripted turn they were saved
 * against. Never substitute the stored raw text for the send's view.
 * A short quote may omit a negation, so cover each whole sentence it
 * touches. No usable location means the whole turn stays out. */
export function remainingPassages(row: OpenAIChat, refs: Source[], hit?: Passage) {
    const stamp = turnStamp(row.role, row.content)
    const text = cleanMemory(row.content)
    const spans: [number, number][] = []
    for (const { hash, span } of refs) {
        if (stamp !== hash || !span || span[1] > text.length ||
            !text.slice(...span).trim()) return ''
        spans.push(span)
    }
    spans.sort((a, b) => a[0] - b[0])
    const kept: string[] = []
    let at = 0, start = 0
    for (const { from, to } of sentenceRanges(text)) {
        while (at < spans.length && spans[at][1] <= from) at++
        if (at === spans.length) break
        if (spans[at][0] >= to) continue
        // A vector scored on excluded text cannot stand in for a match on
        // the rest. Unaffected hits retain their original coordinates.
        if (hit && hit.start < to && hit.end > from) return ''
        if (from > start) kept.push(text.slice(start, from).trim())
        start = to
    }
    if (hit) return text
    if (start < text.length) kept.push(text.slice(start).trim())
    return kept.filter(Boolean).join(' … ')
}
