import { getContext, setContext } from 'svelte'

// Shared plumbing for opening the existing Monaco popup editor
// (`popUpEditorStore` + <PopupEditor/> in App.svelte) from a field and
// receiving the edited text back. TextAreaInput keeps its own copy of the
// open/poll code; this module is used by the single-line inputs.

export interface PopupEditorStoreLike {
    open: boolean
    value: string
    mode: 'default'
    language: string
}

export interface PopupEditorSessionOptions {
    value: string
    language?: string
    /** Called once with the edited text after the popup closes. */
    onClose: (value: string) => void
    pollMs?: number
}

interface PendingSession {
    finish: () => void
    cancel: () => void
}

let pending: PendingSession | null = null

/**
 * Open the popup editor on `store` and call `onClose` with the edited value
 * once it closes. Returns a cancel function: after cancel, `onClose` is never
 * called (use it when the owning field is destroyed).
 */
export function openPopupEditorSession(store: PopupEditorStoreLike, opts: PopupEditorSessionOptions): () => void {
    // A previous session whose close has not been polled yet: hand it its
    // value now, before this session overwrites the store.
    if (pending) {
        if (!store.open) pending.finish()
        else pending.cancel()
    }

    let timer: ReturnType<typeof setInterval> | null = null
    const stop = () => {
        if (timer !== null) {
            clearInterval(timer)
            timer = null
        }
        if (pending === session) pending = null
    }
    const session: PendingSession = {
        finish: () => {
            if (timer === null) return
            stop()
            opts.onClose(store.value)
        },
        cancel: stop,
    }

    store.value = opts.value ?? ''
    store.mode = 'default'
    store.language = opts.language ?? 'markdown'
    store.open = true

    timer = setInterval(() => {
        if (!store.open) session.finish()
    }, opts.pollMs ?? 100)
    pending = session
    return session.cancel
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
