import { matchesPassage } from './storyFocus'
import { yieldTask } from '../../gui/yieldTask'
import type { OpenAIChat } from '../index.svelte'
import { cleanMemory, type MemoryCard, type Source } from './memoryBook'
import { eligible, excerpt, recallQuestion, referenceGuard, topicOnly, type Evidence, type prepareNotes } from './recall'
import { turnKey, turnStamp, noteKey, noteInput, semanticQuery, type SemanticResult, type SemanticSearch } from './semantic/documents'
import { storyText, type RecallIntent } from './memoryStory'
import { limitsFor, remainingPassages } from './recallPassages'

export async function lookupMeaning(query: string, search?: SemanticSearch): Promise<SemanticResult | undefined> {
    if (!search) return
    const text = semanticQuery(query)
    if (!text) return
    try {
        return await search(text)
    } catch {
        // A missing worker, model or local cache must never cancel a send.
        return { hits: [], state: 'unavailable' }
    }
}

type Prepared = ReturnType<typeof prepareNotes>
function noteText(card: MemoryCard) {
    const title = cleanMemory(card.title)
    const text = cleanMemory(card.text)
    if (!text) return ''
    return storyText(card, title ? title + ' — ' + text : text)
}

// The saved span refers to the cleaned original, not the last occurrence
// of a word in a long turn. Keep its surrounding clause whenever possible.
// Never read raw dialogue back into a filtered / scripted request.
function linkedExcerpt(doc: string, source: Source, keys: string[], cap: number) {
    if (!source.span) return excerpt(doc, keys, cap)
    const [start, end] = source.span
    if (end > doc.length || end - start > cap) return ''
    let from = start, to = end
    const stop = /[.!?。！？]/u
    while (from > 0 && !stop.test(doc[from - 1]) && start - from < cap) from--
    while (to < doc.length && !stop.test(doc[to - 1]) && to - end < cap) to++
    if (to - from > cap) {
        // A long sentence may qualify its claim just after the cited
        // words. Reserve space on both sides and prefer the ending.
        const left = Math.floor((cap - (end - start)) / 3)
        from = Math.max(from, Math.min(start - left, to - cap))
        to = Math.min(to, from + cap)
    }
    if (/[\uDC00-\uDFFF]/u.test(doc[from])) from--
    if (/[\uD800-\uDBFF]/u.test(doc[to-1])) to++
    return (from ? '…' : '') + doc.slice(from, to).trim() + (to < doc.length ? '…' : '')
}

/** Resolve index pointers and citations on the *same* view used for a
 * send. A filtered-out, edited, ambiguous, or already included source is
 * not eligible, even if an old index still assigns it a very high rank. */
export async function additionalEvidence(history: OpenAIChat[], cut: number, notes: Prepared, cards: Evidence[],
    intent: RecallIntent, meaning: SemanticResult | undefined, alive: () => boolean, summary = '', cap = 470) {
    const hits = new Map((meaning?.hits ?? []).map(r => [r.key, r]))
    const citations = new Map<string, { row: Evidence, source: Source }>()
    const retrieved: Evidence[] = []
    const linked: Evidence[] = []
    const useSources = ['verbatim', 'past', 'change'].includes(intent)
    if (!hits.size && !(useSources && cards.length && cut > 0)) return { retrieved, linked }
    const query = recallQuestion(history, notes.muted)
    const conflict = referenceGuard(query)
    let doubtful = 0
    const reject = (text: string, score: number) => {
        if (conflict?.(text) || ((meaning?.scope === 'careful' || meaning?.scope === 'wide') &&
            score < .5 && topicOnly(query, text))) {
            doubtful = Math.max(doubtful, score)
            return true
        }
        return false
    }
    // Never promote a distant runner-up just because the leading
    // match was a different identifier or only repeated the subject.
    const supported = () => !doubtful || meaning?.scope === 'preview' ? retrieved :
        retrieved.filter(candidate => candidate.score >= doubtful * .9)
    const byId = new Map(cards.slice(0, 12).map(c => [c.cardId, c]))
    let until = performance.now() + 5
    const hasNotes = [...hits.keys()].some(key => key.startsWith('n'))
    for (let i = 0; i < notes.cards.length; i++) {
        if (i % 64 === 0 && performance.now() >= until) {
            await yieldTask()
            if (!alive()) return { retrieved: [], linked: [] }
            until = performance.now() + 5
        }
        const card = notes.cards[i]
        const row = byId.get(card.id)
        if (useSources && (row?.keys.length || row?.reason === 'question')) {
            for (const source of card.sources) {
                const found = citations.get(source.id)
                if (!found || row.score > found.row.score) citations.set(source.id, { row, source })
            }
        }
        if (card.pastEvent && (intent === 'current' || intent === 'threads')) continue
        if (!hasNotes || (card.phase === 'resolved' || card.phase === 'uncertain') && intent === 'threads') continue
        const hit = hits.get(noteKey(card.id))
        if (!hit || noteInput(card).stamp !== hit.stamp || summary.includes(cleanMemory(card.text))) continue
        if (notes.named && !notes.named.matches([card.title, card.text, ...card.people ?? [], card.feeling, card.cause].join(' '))) continue
        const text = noteText(card)
        if (text && !reject(text, hit.score)) retrieved.push({ at: -1, role: 'note', cardId: card.id, kind: card.kind, text, score: hit.score,
            keys: [], marked: card.state === 'pinned', reason: 'semantic' })
    }
    if (!cut || (!citations.size && ![...hits.keys()].some(key => key.startsWith('t')))) return { retrieved: supported(), linked }
    const positions = new Map<string, number>()
    const hasTurns = [...hits.keys()].some(key => key.startsWith('t'))
    for (let i = 0; i < history.length; i++) {
        if (i % 128 === 0 && performance.now() >= until) {
            await yieldTask()
            if (!alive()) return { retrieved: [], linked: [] }
            until = performance.now() + 5
        }
        const id = history[i].memo
        if (!id || (!citations.has(id) && !(hasTurns && hits.has(turnKey(id))))) continue
        positions.set(id, positions.has(id) ? -1 : i)
    }
    const recent = history.slice(Math.max(cut, history.length - 4)).filter(r => eligible(r) && !notes.muted.has(r.memo))
    const limits = limitsFor(notes.limits, intent)
    for (const [id, at] of positions) {
        if (at < 0 || at >= cut || notes.muted.has(id)) continue
        const m = history[at]
        if (!eligible(m)) continue
        const hit = hits.get(turnKey(id))
        const refs = limits?.get(id)
        const doc = refs && hit ? remainingPassages(m, refs, hit) : cleanMemory(m.content)
        if (!doc) continue
        const citation = citations.get(id)
        if (citation && (!citation.source.span || citation.source.hash === turnStamp(m.role, m.content))) {
            const { row, source } = citation
            const text = linkedExcerpt(doc, source, row.keys, cap)
            const core = text.replace(/^…|…$/g, '')
            if (core && !conflict?.(text) && !summary.includes(core) && !recent.some(r => r.content.includes(core))) {
                linked.push({ at, role: m.role, text, keys: row.keys, marked: false, score: row.score, reason: 'source',
                    sourceCard: row.cardId, ...(source.span ? { exact: true } : {}) })
            }
        }
        if (!hit || hit.stamp !== turnStamp(m.role, m.content) || hit.start < 0 || hit.end > doc.length || hit.end <= hit.start) continue
        const core = doc.slice(hit.start, Math.min(hit.start + cap, hit.end))
        if (!core || notes.named && !matchesPassage(notes.named, core) || reject(core, hit.score) || summary.includes(core) || recent.some(r => r.content.includes(core))) continue
        const text = (hit.start ? '…' : '') + core + (hit.start + core.length < doc.length ? '…' : '')
        retrieved.push({ at, role: m.role, text, score: hit.score, keys: [], marked: false, reason: 'semantic' })
    }
    return { retrieved: supported(), linked: linked.sort((a,b) => b.score - a.score || b.at - a.at) }
}

/** Keep verified pins and the leading lexical source competitive. A broad
 * vector match can't take every slot, and repeated scenery must not crowd
 * out an independent clue. Never change the prompt's token ceiling. */
export function combineEvidence(cards: Evidence[], quotes: Evidence[], retrieved: Evidence[], linked: Evidence[],
    intent: RecallIntent, limit: number, arc: Evidence[] = []) {
    const pinned = cards.filter(c => c.marked)
    const related = cards.filter(c => !c.marked)
    const rows: Evidence[] = []
    const used = new Set<string>()
    const usedText = new Set<string>()
    const key = (r: Evidence) => r.cardId ? 'note:' + r.cardId : 'at:' + r.at
    const put = (row?: Evidence) => {
        if (!row || used.has(key(row)) || usedText.has(row.text)) return false
        used.add(key(row))
        usedText.add(row.text)
        rows.push(row)
        return true
    }
    for (const row of pinned) put(row)
    for (const row of related) if (row.reason === 'question') put(row)
    if (intent === 'verbatim') put(linked[0])
    if (intent === 'change' || intent === 'threads' || intent === 'past') put(related[0])
    if (arc.length) {
        put(related.find(c => c.reason === 'throughline' || c.reason === 'thread'))
        for (const row of arc) put(row)
    }
    put(quotes[0])
    put(related[0])
    if (related[0]?.reason === 'connection' && related[1]?.reason === 'connection') put(related[1])
    if (intent !== 'verbatim') put(linked[0])
    if (retrieved.length) {
        const lexical = new Set([...cards, ...quotes].map(key))
        const ranked = retrieved.sort((a,b) => b.score - a.score)
        const best = ranked[0].score
        const max = limit <= 2 ? 1 : limit >= 7 ? 4 : 3
        let n = 0
        for (const row of ranked) {
            // Strong matches deserve more separation from weaker guesses.
            // For ambiguous prompts retain a few alternatives, but avoid
            // filling the rest of the budget with repeated background lines.
            if (n >= max || row.score < best * (best >= .35 ? .85 : .76)) break
            if (lexical.has(key(row))) continue
            if (put(row)) n++
        }
    }
    for (const row of [...related, ...quotes, ...linked.slice(0, 2)]) put(row)
    return rows.slice(0, limit + (cards.length ? 2 : 0))
}
