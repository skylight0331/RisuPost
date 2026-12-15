import { writable } from 'svelte/store'

// One session-only receipt, no message text and no persistent index.
export const lastRecall = writable<{
    chatId: string
    presetId: string
    model: string
    tokens: number
    cap: number
    sources: string[]
} | null>(null)
