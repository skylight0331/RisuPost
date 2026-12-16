import { hash64 } from '../../../storage/chatFingerprint'
import { cleanMemory, type MemoryCard } from '../memoryBook'

/** Stable only inside this device's local index. A hit is a pointer, never
 * text to inject. Resolve it again against the live, filtered send history. */
export type DocRef = { key: string, stamp: string }
export type Passage = { start: number, end: number }
export type SemanticHit = DocRef & Passage & { score: number }
export type SemanticResult = { hits: SemanticHit[], state: 'ready' | 'building' | 'unavailable' | 'timeout' }
export type SemanticSearch = (query: string) => Promise<SemanticResult>
export type SemanticInput = DocRef & { text: string }

export const dimensions = 384
export const maxPassages = 24_000
export const maxDocumentsPerBatch = 32
export const maxPerDocument = 20
export const turnKey = (id: string) => 't' + hash64(id)
export const noteKey = (id: string) => 'n' + hash64(id)
export const turnStamp = (role: string, text: string) => hash64((role === 'assistant' ? 'char' : role) + '\n' + text)

export function noteInput(card: MemoryCard): SemanticInput {
    const text = cleanMemory([card.title, card.storyTime, ...(card.people ?? []), card.text].filter(Boolean).join(' · '))
    return { key: noteKey(card.id), stamp: hash64(text), text }
}

function safeEnd(s: string, at: number) {
    return at > 0 && at < s.length && /[\uD800-\uDBFF]/u.test(s[at - 1]) ? at - 1 : at
}

/** Keep offsets in the cleaned string. Short overlaps around natural sentence
 * boundaries prevent a name at the end of one passage losing its predicate.
 * Sample across an exceptionally long turn, always retaining its ending. */
export function splitPassages(text: string): Passage[] {
    const length = 380
    const overlap = 48
    const out: Passage[] = []
    let start = 0
    while (start < text.length) {
        const hardEnd = Math.min(text.length, start + length)
        let end = hardEnd
        if (hardEnd < text.length) {
            const part = text.slice(start + 220, hardEnd)
            let offset = -1
            for (const boundary of part.matchAll(/[.?!。！？](?:\s|$)/gu)) offset = boundary.index + boundary[0].length
            if (offset < 0) offset = part.lastIndexOf(' ')
            if (offset > 0) end = start + 220 + offset
        }
        end = safeEnd(text, end)
        out.push({ start, end })
        if (end === text.length) break
        if (out.length === maxPerDocument && text.length > end) {
            // Do not allocate thousands of intermediate spans for a pasted book.
            const step = (text.length - length) / (maxPerDocument - 1)
            return Array.from({ length: maxPerDocument }, (_, i) => {
                const at = Math.round(step * i)
                return { start: safeEnd(text, at), end: safeEnd(text, at + length) }
            })
        }
        start = safeEnd(text, end - overlap)
    }
    return out
}

export function semanticQuery(value: string) {
    const text = cleanMemory(value).slice(-560)
    // Acknowledgements, stage directions with only symbols, and one-word
    // continuations are poor vector queries. Lexical lookup still runs.
    if ((text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 5) return ''
    if (/^(?:go on|continue|go ahead|keep going|다음으로|계속해[줘요 ]*|이어서 써[줘요 ]*|다음 장면으로)[.!?…\s]*$/iu.test(text)) return ''
    return text
}

/** Cosines on E5 are scores, never probabilities. For automatic insertion,
 * keep only strong signals, or a single moderately strong outlier. Many
 * near-ties are often a repeated phrase or setting, not a specific event. */
export function strongClues(hits: SemanticHit[]) {
    const top = hits[0]?.score ?? 0
    if (top < .34) return []
    if (top >= .46) return hits.filter(h => h.score >= .46 && h.score >= top * .9).slice(0, 2)
    return hits[1] && top - hits[1].score < .02 ? [] : hits.slice(0, 1)
}
