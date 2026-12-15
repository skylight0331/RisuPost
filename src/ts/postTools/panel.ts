import { get, writable } from 'svelte/store'
import { closeWarning, toolsBusy } from './activity'

export type PostTab = 'assistant' | 'memory' | 'illustration' | 'offline'
export type PostPanel = { tab: PostTab, turn?: number, prompt?: string }

export const postPanel = writable<PostPanel | null>(null)
export function openPostPanel(tab: PostTab, turn?: number, prompt?: string) {
    postPanel.set({ tab, turn, prompt })
}
export function requestPostClose() {
    if (!get(postPanel)) return false
    if (get(toolsBusy)) { closeWarning.update(value => !value); return true }
    return closePostPanel()
}
export function closePostPanel(force = false) {
    if (!get(postPanel)) return false
    if (get(toolsBusy) && !force) { closeWarning.set(true); return false }
    closeWarning.set(false)
    postPanel.set(null)
    return true
}

type Composer = (chatId: string, text: string) => boolean
let composer: Composer
export function registerPostComposer(fn: Composer) {
    composer = fn
    return () => { if (composer === fn) composer = undefined }
}
export function appendPostDraft(chatId: string, text: string) {
    return !!composer?.(chatId, text)
}
