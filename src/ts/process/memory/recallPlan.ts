import type { OpenAIChat } from '../index.svelte'
import { prepareRecall, searchCards, rankEvidence, packEvidence, type Evidence, type Marks } from './recall'
import { recallProfile, type RecallMode } from './recallProfiles'

export interface RecallRequest {
    history: OpenAIChat[]
    costs: number[]
    // Number already dropped by the ordinary trim or by HypaV3.
    cut: number
    remaining: number
    context: number
    inputEstimate?: number
    mode: RecallMode
    model: string
    marks: Marks
    summary?: string
    measure: (body: string) => Promise<number>
    alive: () => boolean
}

export async function planRecall(req: RecallRequest) {
    const profile = recallProfile(req.model, req.mode, req.context)
    const cap = req.marks.postMemory?.budget
    if (Number.isInteger(cap) && cap >= 64) profile.cap = Math.min(cap, profile.cap)
    const empty = { profile, content: '', tokens: 0, selected: [] as Evidence[], extra: 0, freed: 0, candidates: 0 }
    // History still fits: avoid sending anything twice. Keep at least the last
    // six messages, and never cause a second paid summarization in hybrid mode.
    if (req.cut < 0 || req.cut >= req.history.length || profile.cap < 64 || !req.alive()) return empty
    const notes = await prepareRecall(req.marks, req.alive)
    if (!notes) return empty
    const cards = await searchCards(req.history, req.marks, req.summary, notes, req.alive)
    if (!req.cut && !cards.length) return empty
    let room = req.remaining
    if (req.cut && req.mode !== 'hybrid') {
        for (let i = req.cut; room < profile.cap && i < req.history.length - 6; i++) {
            if (req.costs[i] > profile.cap || !Number.isFinite(req.costs[i])) break
            room += req.costs[i]
        }
    }
    // Avoid pushing an otherwise cheaper Sol prompt over its long-input
    // price boundary just for excerpts. Provider counts can still differ.
    const solRoom = profile.label === 'GPT 5.6 Sol' && req.inputEstimate != null && req.inputEstimate <= 272000
        ? 272000 - req.inputEstimate : Infinity
    const budget = Math.min(profile.cap, room, solRoom)
    if (budget < 64) return empty
    const quotes = await rankEvidence(req.history, req.cut, req.marks, profile.limit, req.alive, req.summary, notes)
    const pinned = cards.filter(c => c.marked)
    const related = cards.filter(c => !c.marked)
    // Keep the first primary source competitive with retrieved notes.
    const rows: Evidence[] = []
    const seen = new Set<string>()
    for (const row of [...pinned, ...quotes.slice(0, 1), ...related, ...quotes.slice(1)]) {
        if (seen.has(row.text)) continue
        seen.add(row.text)
        rows.push(row)
        if (rows.length >= profile.limit + (cards.length ? 2 : 0)) break
    }
    if (!rows.length || !req.alive()) return empty
    const packet = await packEvidence(rows, profile, budget, req.measure)
    if (!packet.content || !req.alive()) return { ...empty, candidates: rows.length }
    let extra = 0, freed = 0
    while (req.remaining + freed < packet.tokens) {
        const cost = req.costs[req.cut + extra]
        if (!Number.isFinite(cost) || req.mode === 'hybrid' || req.cut + extra >= req.history.length - 6) return empty
        freed += cost
        extra++
    }
    return { ...packet, profile, extra, freed, candidates: rows.length }
}
