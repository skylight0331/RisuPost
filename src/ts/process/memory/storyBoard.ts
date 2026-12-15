import { memoryTimeline, sourcesCurrent, type MemoryBook, type MemoryCard, type locateSources } from './memoryBook'
import { matchingTopics, topicKey } from './memorySuggestions'
import { maskedSources, storyKey, visibleNote } from './memoryStory'

export function storyBoard(book: MemoryBook, found: ReturnType<typeof locateSources> | undefined,
    timeline = memoryTimeline(book.cards)) {
    const masked = maskedSources(book)
    const people = new Map<string, { name: string, count: number }>()
    const knowers = new Map<string,string>()
    const all = [...timeline.current.values()]
    const topics = matchingTopics(all)
    const rows = all.map((c, index) => {
        const past = timeline.groups.get(c.series || c.id) ?? [c]
        const matches = topics.get(topicKey(c))
        const hidden = !visibleNote(c, book, masked)
        const stale = !!found && !sourcesCurrent(c, found)
        let at = -1
        for (const s of c.sources) {
            const source = found?.get(s.id)
            if (source?.hash === s.hash) at = Math.max(at, source.at)
        }
        const names = new Set<string>()
        for (const name of [c.kind === 'person' ? c.title : '', ...c.people ?? []]) {
            const key = storyKey(name)
            if (!key || names.has(key)) continue
            names.add(key)
            const p = people.get(key)
            if (p) p.count++
            else people.set(key, { name, count: 1 })
        }
        for (const name of c.knownBy ?? []) knowers.set(storyKey(name), name)
        const overlap = matches?.length > 1 && matches.some(other => other.text !== c.text)
        return { card: c, at, index, names, hidden, stale, overlap, past }
    })
    rows.sort((a,b) => b.at - a.at || b.index - a.index)
    const cast = [...people.values()].sort((a,b) => b.count - a.count)
    const count = (pick: (row: typeof rows[number]) => boolean) => rows.filter(pick).length
    return {
        rows, cast, knowers: [...knowers.values()],
        open: count(r => r.card.phase === 'open' && !r.stale && !r.hidden),
        review: count(r => r.stale || r.overlap || r.card.phase === 'uncertain'),
        changes: count(r => r.past.length > 1),
        hidden: count(r => r.hidden),
    }
}
