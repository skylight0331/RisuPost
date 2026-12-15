import type { OpenAIChat } from '../index.svelte'
import { rankEvidence, packEvidence } from './recall'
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
    marks: { bookmarks?: string[], bookmarkNames?: Record<string, string> }
    summary?: string
    measure: (body: string) => Promise<number>
    alive: () => boolean
}

export async function planRecall(req: RecallRequest) {
    const profile = recallProfile(req.model, req.mode, req.context)
    const empty = { profile, content: '', tokens: 0, selected: [], extra: 0, freed: 0 }
    // History still fits: avoid sending anything twice. Keep at least the last
    // six messages, and never cause a second paid summarization in hybrid mode.
    if (!req.cut || req.cut >= req.history.length || profile.cap < 64) return empty
    let room = req.remaining
    if (req.mode !== 'hybrid') {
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
    const rows = await rankEvidence(req.history, req.cut, req.marks, profile.limit, req.alive, req.summary)
    if (!rows.length || !req.alive()) return empty
    const packet = await packEvidence(rows, profile, budget, req.measure)
    if (!packet.content || !req.alive()) return empty
    let extra = 0, freed = 0
    while (req.remaining + freed < packet.tokens) {
        const cost = req.costs[req.cut + extra]
        if (!Number.isFinite(cost) || req.mode === 'hybrid' || req.cut + extra >= req.history.length - 6) return empty
        freed += cost
        extra++
    }
    return { ...packet, profile, extra, freed }
}
