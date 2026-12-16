import { memoryTimeline, readBook, type MemoryBook, type MemoryCard } from './memoryBook'

const format = 'risupost.postmemory/1'
export const maxTransferBytes = 32 * 1024 * 1024

/** A portable shelf of cards only. Never include raw messages, a chat id,
 * API settings, exclusions or this room's token/preset preferences. */
export function exportCards(book: MemoryBook) {
    return JSON.stringify({ format, cards: readBook(book).cards })
}

export function parseCards(json: string) {
    if (json.length > maxTransferBytes) throw Error('Too large')
    const raw = JSON.parse(json)
    if (raw?.format !== format || !Array.isArray(raw.cards)) throw Error('Wrong format')
    const { cards } = readBook(raw)
    if (!cards.length || cards.length !== raw.cards.length) throw Error('Invalid or duplicate ids')
    return cards
}

// Compare complete series, including roles, source fingerprints and the
// order of changes. A repeated import should be a no-op. An unrelated
// series in a different notebook must never update an existing card by id.
function signature(group: MemoryCard[]) {
    return JSON.stringify(group.map(c => [c.kind, c.title, c.text, c.state, c.keywords, c.sources,
        c.phase, c.storyTime, c.people, c.knownBy, c.pastEvent, c.recallQuestions, c.place, c.feeling, c.cause, c.chapter]))
}
export function importCards(existing: MemoryBook, incoming: MemoryCard[], uuid: () => string) {
    const groups = memoryTimeline(existing.cards).groups
    const seen = new Set([...groups.values()].map(signature))
    const cards: MemoryCard[] = []
    for (const group of memoryTimeline(incoming).groups.values()) {
        const key = signature(group)
        if (seen.has(key)) continue
        seen.add(key)
        const first = uuid()
        for (const [index, item] of group.entries()) {
            const { series: _series, ...note } = item
            cards.push(index === 0 ? { ...note, id: first } : { ...note, id: uuid(), series: first })
        }
    }
    return cards
}
