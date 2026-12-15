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
    hits: { source?: string, card?: string, keys: string[], marked: boolean }[]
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
