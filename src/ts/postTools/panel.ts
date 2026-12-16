import { get, writable } from 'svelte/store'
import { closeWarning, toolsBusy } from './activity'

export type PostTab = 'assistant' | 'memory' | 'illustration' | 'offline'
export type PostPanel = { tab: PostTab, turn?: number, prompt?: string, receipt?: boolean }

export const postPanel = writable<PostPanel | null>(null)
// Shared by Escape, the header and the Android back handler. Keep the
// contents in the mounted editor, never in this navigation store.
export const memoryEditorDirty = writable(false)
function protectedOperation() {
    return get(toolsBusy) || (get(postPanel)?.tab === 'memory' && get(memoryEditorDirty))
}
export function openPostPanel(tab: PostTab, turn?: number, prompt?: string, receipt = false) {
    if (get(postPanel) && protectedOperation()) { closeWarning.set(true); return }
    closeWarning.set(false)
    postPanel.set({ tab, turn, prompt, ...(receipt ? { receipt } : {}) })
}
export function requestPostClose() {
    if (!get(postPanel)) return false
    if (protectedOperation()) { closeWarning.update(value => !value); return true }
    return closePostPanel()
}
export function closePostPanel(force = false) {
    if (!get(postPanel)) return false
    if (!force && protectedOperation()) { closeWarning.set(true); return false }
    closeWarning.set(false)
    memoryEditorDirty.set(false)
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
