// Render errors caught by RenderBoundary.svelte, and the last errors seen on
// the page (for the freeze watch's report).
//
// Why boundaries at all (0.8.3): with Svelte 5.56.8, a render error thrown
// while one root is updated leaves every root scheduled after it in that
// batch marked dirty with nothing queued, so they never update again
// (reactivity/batch.js #process / schedule; rootFreeze.test.ts). Chat
// messages, portals and dialogs are roots of their own (mount()), so one
// failing message could freeze the whole App root: clicks still ran, the
// screen never changed, until a reload. A <svelte:boundary> with onerror
// handles the error inside its root, and the batch goes on.

import { addLog } from 'src/ts/log'
import { nativeConsoleError } from 'src/ts/log-capture'

/** Log source of errors a boundary caught (shown in Settings > System > System logs). */
export const RENDER_GUARD_LOG_SOURCE = 'render-guard'

type SeenError = { at: number, where: string, message: string, stack?: string }

const MAX_RECENT = 5
const recent: SeenError[] = []

function describe(error: unknown): { message: string, stack?: string } {
    if (error instanceof Error) return { message: error.message || String(error), stack: error.stack }
    try { return { message: typeof error === 'string' ? error : JSON.stringify(error) } } catch { return { message: String(error) } }
}

function remember(where: string, error: unknown) {
    const { message, stack } = describe(error)
    recent.push({ at: Date.now(), where, message, stack })
    if (recent.length > MAX_RECENT) recent.splice(0, recent.length - MAX_RECENT)
    return { message, stack }
}

/** A boundary caught `error` while drawing `where` (e.g. 'chat-message'). */
export function reportRenderError(where: string, error: unknown) {
    const { message, stack } = remember(where, error)
    try {
        addLog({ level: 'error', message: `[${where}] ${message}`, description: stack, source: RENDER_GUARD_LOG_SOURCE })
    } catch { /* logging never breaks the screen */ }
    try { nativeConsoleError(`[RenderGuard] ${where} failed to render`, error) } catch { /* no console */ }
}

/** The newest errors the page saw (caught by a boundary or uncaught), oldest first. */
export function recentErrors(): readonly SeenError[] {
    return recent
}

/**
 * A thrown script error, not a resource failing to load. Listening in the
 * capture phase on window also hears an <img>/<video>/<script> that failed
 * (a missing asset, a 404 avatar): a plain Event aimed at that element, with
 * no error and no message. Those say nothing about the screen freezing and
 * must neither fill the recent errors nor start the quick freeze checks.
 */
export function isScriptError(ev: Event): ev is ErrorEvent {
    if (typeof ErrorEvent === 'undefined' || !(ev instanceof ErrorEvent)) return false
    return ev.error != null || !!ev.message
}

let watching = false
let onUncaught: (() => void) | null = null
/**
 * Remember uncaught errors too, so a freeze report can name the one before
 * it; `onError` runs after each (the freeze watch checks right away).
 */
export function watchUncaughtErrors(onError?: () => void) {
    if (onError) onUncaught = onError
    if (watching || typeof window === 'undefined') return
    watching = true
    const after = () => { try { onUncaught?.() } catch { /* never throw from an error handler */ } }
    window.addEventListener('error', (ev) => {
        if (!isScriptError(ev)) return
        remember('uncaught', ev.error ?? ev.message)
        after()
    }, true)
    window.addEventListener('unhandledrejection', (ev) => { remember('promise', ev.reason); after() }, true)
}

/** A value from outside (a store message, a plugin's text) as text, without throwing. */
export function safeText(value: unknown): string {
    if (typeof value === 'string') return value
    if (value === null || value === undefined) return ''
    try { return String(value) } catch { return '' }
}

/** Test hook. */
export function resetRenderGuardForTests() {
    recent.length = 0
}
