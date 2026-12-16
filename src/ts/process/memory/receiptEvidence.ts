import { hash64 } from '../../storage/chatFingerprint'
import type { MemoryBook, MemoryCard, locateSources, memoryTimeline } from './memoryBook'
import { sourcesCurrent } from './memoryBook'
import { visibleNote } from './memoryStory'
import type { Evidence } from './recall'
import type { RecallReceipt } from './recallTrace'
import type { HistoryOrigins } from './historyOrigins'
import type { OpenAIChat } from '../index.svelte'

type Hit = RecallReceipt['hits'][number]

/** Keep references and fingerprints for the last request, never a second
 * copy of the actual dialogue, prompt or notes. Use the raw source for a
 * swipe check. A script may have reformatted the submitted quotation. */
export function receiptHits(rows: Evidence[], book: MemoryBook, history: OpenAIChat[], origins?: HistoryOrigins): Hit[] {
    const stamps = new Map<string, string>()
    for (const r of rows) for (const id of [r.cardId, r.first, r.earlier, r.sourceCard]) if (id) stamps.set(id, '')
    if (stamps.size) for (const c of book.cards) if (stamps.has(c.id)) stamps.set(c.id, hash64(JSON.stringify(c)))
    return rows.map(r => {
        const raw = origins?.data[r.at] ?? history[r.at]?.content
        const role = origins?.roles[r.at] ?? (history[r.at]?.role === 'assistant' ? 'char' : history[r.at]?.role)
        return {
            ...(r.cardId ? { card: r.cardId } : { source: history[r.at].memo!, stamp: hash64(role + '\n' + raw) }),
            notes: [r.first, r.earlier, r.cardId, r.sourceCard].filter(Boolean).map(id => ({ id, hash: stamps.get(id) })),
            reason: r.reason, earlier: r.earlier, marked: r.marked, keys: r.keys.slice(0, 6),
        }
    })
}

/** A reference is useful only while it still resolves to the same visible
 * revision. A hidden or edited row must not expose its old search keys. */
export function receiptRows(hits: Hit[], book: MemoryBook, found: ReturnType<typeof locateSources>,
    timeline: ReturnType<typeof memoryTimeline>, blocked: Set<string>) {
    const cards = new Map(book.cards.map(c => [c.id,c]))
    return hits.map(hit => {
        const notes: MemoryCard[] = []
        for (const ref of hit.notes ?? []) {
            const c = cards.get(ref.id)
            if (!c || !ref.hash || hash64(JSON.stringify(c)) !== ref.hash || !visibleNote(c, book, blocked) ||
                !sourcesCurrent(c, found) || c.state === 'archived') return
            notes.push(c)
        }
        const latest = notes.at(-1)
        if (latest && timeline.current.get(latest.series || latest.id) !== latest) return
        if (hit.card && latest?.id !== hit.card) return
        const row = hit.source && found.get(hit.source)
        if (hit.source && (!row || !hit.stamp || row.hash !== hit.stamp || blocked.has(hit.source) ||
            timeline.retired.has(hit.source))) return
        return { hit, notes, at: row ? row.at : -1 }
    })
}
