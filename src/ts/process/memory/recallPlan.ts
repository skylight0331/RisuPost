import type { OpenAIChat } from '../index.svelte'
import { prepareRecall, recallQuestion, searchCards, rankEvidence, packEvidence, type Evidence, type Marks } from './recall'
import { additionalEvidence, combineEvidence, lookupMeaning } from './recallFusion'
import { recallIntent, type RecallIntent } from './memoryStory'
import type { SemanticSearch, SemanticResult } from './semantic/documents'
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
    semantic?: SemanticSearch
    measure: (body: string) => Promise<number>
    alive: () => boolean
}

export async function planRecall(req: RecallRequest) {
    const book = req.marks.postMemory
    const viewpoint = book?.viewpoint, exclusions = book?.excluded, n = exclusions?.length
    const alive = () => req.alive() && req.marks.postMemory === book && book?.viewpoint === viewpoint &&
        book?.excluded === exclusions && exclusions?.length === n
    const profile = recallProfile(req.model, req.mode, req.context)
    const cap = req.marks.postMemory?.budget
    if (Number.isInteger(cap) && cap >= 64) profile.cap = Math.min(cap, profile.cap)
    const empty = { profile, content: '', tokens: 0, selected: [] as Evidence[], extra: 0, freed: 0, candidates: 0,
        intent: 'general' as RecallIntent, meaning: undefined as SemanticResult['state'] | undefined,
        paused: 0, outside: 0, archived: 0, budget: 0 }
    // History still fits: avoid sending anything twice. Keep at least the last
    // six messages, and never cause a second paid summarization in hybrid mode.
    if (req.cut < 0 || req.cut >= req.history.length || profile.cap < 64 || !alive()) return empty
    const notes = await prepareRecall(req.marks, alive)
    if (!notes) return empty
    const query = recallQuestion(req.history, notes.muted)
    const intent = recallIntent(query)
    Object.assign(empty, { intent, paused: notes.paused, outside: notes.outside, archived: notes.archived })
    if (!req.cut && !notes.cards.length) return empty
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
    empty.budget = Math.max(0, budget)
    if (budget < 64) return empty
    const pending = lookupMeaning(query, req.semantic)
    const cards = await searchCards(req.history, req.marks, req.summary, notes, alive)
    const quotes = await rankEvidence(req.history, req.cut, req.marks, profile.limit, alive, req.summary, notes)
    if (!alive()) return empty
    const meaning = await pending
    if (!alive()) return empty
    empty.meaning = meaning?.state
    const { retrieved, linked } = await additionalEvidence(req.history, req.cut, notes, cards, intent, meaning,
        alive, req.summary, profile.limit <= 2 ? 240 : 470)
    const rows = combineEvidence(cards, quotes, retrieved, linked, intent, profile.limit)
    if (!rows.length || !alive()) return empty
    const packet = await packEvidence(rows, profile, budget, req.measure)
    if (!packet.content || !alive()) return { ...empty, candidates: rows.length }
    let extra = 0, freed = 0
    while (req.remaining + freed < packet.tokens) {
        const cost = req.costs[req.cut + extra]
        if (!Number.isFinite(cost) || req.mode === 'hybrid' || req.cut + extra >= req.history.length - 6) return empty
        freed += cost
        extra++
    }
    return { ...empty, ...packet, extra, freed, candidates: rows.length }
}
