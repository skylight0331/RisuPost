import { getContext, setContext } from 'svelte'
import type { PopupEditorState } from './popupEditorState.svelte'

export interface PopupEditorSessionOptions {
    value: string
    language?: string
    /** Called once with the edited text after the popup closes. */
    onClose: (value: string) => void
}

/**
 * Open the popup editor on `store` and call `onClose` with the edited value
 * once it closes. Returns a cancel function: after cancel, `onClose` is never
 * called (use it when the owning field is destroyed).
 */
export function openPopupEditorSession(store: PopupEditorState, opts: PopupEditorSessionOptions): () => void {
    store.value = opts.value ?? ''
    store.mode = 'default'
    store.language = opts.language ?? 'markdown'
    store.open = true

    return store.onDismiss(opts.onClose)
}

/**
 * Make text safe for an `<input type="text">`: trailing line breaks are
 * dropped and any other line break becomes a single space.
 */
export function toSingleLine(text: string): string {
    return (text ?? '').replace(/[\r\n]+$/, '').replace(/\r\n|\r|\n/g, ' ')
}

// ── Popup-editor buttons on single-line inputs ────────────────────────────
// A screen (the character editor) turns the buttons on for every TextInput /
// ShInput below it with `providePopupEditorButtons`. Inputs elsewhere are
// unchanged. `scopeKey` identifies what the screen is editing (the character)
// so an edit is not written back after the screen switched to something else.

export interface PopupEditorButtonScope {
    scopeKey?: () => unknown
}

const SCOPE_KEY = Symbol('popupEditorButtons')

export function providePopupEditorButtons(scope: PopupEditorButtonScope = {}): void {
    setContext(SCOPE_KEY, scope)
}

export function getPopupEditorButtonScope(): PopupEditorButtonScope | undefined {
    return getContext<PopupEditorButtonScope | undefined>(SCOPE_KEY)
}
