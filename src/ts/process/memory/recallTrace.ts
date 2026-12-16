import type { RecallIntent } from './memoryStory'
import type { RecallReason } from './recall'
import type { SemanticResult } from './semantic/documents'
import { writable } from 'svelte/store'

// Keep receipts for recent chats separately, without saving dialogue.
export type RecallReceipt = {
    chatId: string
    presetId: string
    model: string
    tokens: number
    cap: number
    sources: string[]
    cards: string[]
    candidates: number
    extra: number
    elapsed: number
    budget?: number
    intent?: RecallIntent
    meaning?: SemanticResult['state']
    paused?: number
    outside?: number
    archived?: number
    hits: { source?: string, stamp?: string, card?: string, earlier?: string, notes?: { id: string, hash: string }[],
        keys: string[], marked: boolean, reason?: RecallReason }[]
}
export const lastRecall = writable<RecallReceipt | null>(null)
export const recallReceipts = writable(new Map<string, RecallReceipt>())

export function recordRecall(receipt: RecallReceipt) {
    lastRecall.set(receipt)
    recallReceipts.update(map => {
        map.delete(receipt.chatId)
        map.set(receipt.chatId, receipt)
        if (map.size > 24) map.delete(map.keys().next().value!)
        return map
    })
}
