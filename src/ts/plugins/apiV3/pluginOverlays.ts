// What a v3 plugin shows on top of the whole app, for the Android back key
// (src/ts/native/backButton.ts).
//
// A plugin's showContainer('fullscreen') puts its frame over everything
// (z-index 1000). Until 0.7.4 the back key did not know about it: it closed
// the app screen hidden underneath (the open chat), so on screen nothing
// happened, and the next press sent the app to the background. Reproduced
// with S2D.VN, whose player opens over the chat after every reply.
//
// What back does while such a frame is shown (the app screen under it is
// never touched):
// - Each press is offered to the plugin: its bridge (factory.ts) fires a
//   cancelable 'risupostback' event in the frame; a plugin that takes it
//   (preventDefault) answers "handled". Otherwise the plugin gets an Escape
//   key (plugins already use it to close or skip) and answers "not handled".
// - A press while the answer to the previous one is still awaited is spent
//   on nothing (no second Escape, no hiding).
// - The press after a "not handled" answer, or after no answer came within
//   BACK_ANSWER_WAIT_MS, hides the frame (the plugin's hideContainer path)
//   if it is still shown. A "handled" answer, even a late one, keeps it.
// - Whatever the answers: the FORCE_PRESSES-th press within FORCE_WINDOW_MS
//   hides the frame. Re-showing the frame does not clear these presses.
// So a plugin that ignores back is gone at the 2nd press (counted from a
// press that was answered, or waited out, before the next one), and any
// plugin is gone at the latest at the 3rd press made within 2 seconds.
// After hiding a frame the app restarts its plugin (v3.svelte.ts), since
// the plugin still thinks its screen is open.

import { closeMenu } from 'src/lib/UI/ContextMenu/contextMenu.svelte'

/** Frames shown with showContainer('fullscreen') and not hidden since. */
export const fullscreenPluginFrames = new Set<HTMLIFrameElement>()

/** Message the plugin frame's bridge turns into a back request (factory.ts). */
export const PLUGIN_BACK_MESSAGE = 'RISUPOST_BACK'
/** The bridge's answer: { type, id, handled }. */
export const PLUGIN_BACK_RESULT = 'RISUPOST_BACK_RESULT'
/** Told to the frame after the app hid it on its own. */
export const PLUGIN_HIDDEN_MESSAGE = 'RISUPOST_CONTAINER_HIDDEN'

/** How long to wait for the bridge's answer before treating it as "not handled". */
export const BACK_ANSWER_WAIT_MS = 600
export const FORCE_PRESSES = 3
export const FORCE_WINDOW_MS = 2000

type BackState = {
    /** Id of the last request sent to the frame (a late answer to it still counts). */
    lastId: string | null
    /** True while the answer to lastId has not come and the wait is not over. */
    waiting: boolean
    timer: ReturnType<typeof setTimeout> | null
    /** The last back was not handled (or not answered) and the frame stayed. */
    unhandled: boolean
    /** Times of recent presses on this frame; they only expire with time. */
    presses: number[]
}

const states = new WeakMap<HTMLIFrameElement, BackState>()
let requestSerial = 0
let listening = false

function stateOf(frame: HTMLIFrameElement): BackState {
    let state = states.get(frame)
    if (!state) {
        state = { lastId: null, waiting: false, timer: null, unhandled: false, presses: [] }
        states.set(frame, state)
    }
    return state
}

/** Forget the answer state (the frame went from hidden to shown, or was hidden); presses stay. */
function clearAnswerState(frame: HTMLIFrameElement) {
    const state = states.get(frame)
    if (!state) return
    if (state.timer) clearTimeout(state.timer)
    state.timer = null
    state.waiting = false
    state.unhandled = false
    state.lastId = null
}

/** Forget everything about the frame (tests, a frame being thrown away). */
export function resetPluginBack(frame: HTMLIFrameElement) {
    const state = states.get(frame)
    if (state?.timer) clearTimeout(state.timer)
    states.delete(frame)
}

function shown(frame: HTMLIFrameElement): boolean {
    return frame.isConnected && frame.style.display !== 'none' && fullscreenPluginFrames.has(frame)
}

/** Whether the frame is shown fullscreen now (v3 asks before showing it again). */
export function isFullscreenPluginFrameShown(frame: HTMLIFrameElement): boolean {
    return shown(frame)
}

/**
 * v3's showContainer('fullscreen'), after it showed the frame. Showing a
 * frame that was hidden starts the answers over; showing one already shown
 * changes nothing (a plugin that keeps re-showing itself cannot escape the
 * back key that way).
 */
export function noteFullscreenPluginFrameShown(frame: HTMLIFrameElement, wasShown: boolean) {
    fullscreenPluginFrames.add(frame)
    // An app popup menu would sit under the frame (z-index 70 < 1000): close it.
    if (!wasShown) closeMenu({ restoreFocus: false })
    if (!wasShown) clearAnswerState(frame)
}

function listen() {
    if (listening || typeof window === 'undefined') return
    listening = true
    window.addEventListener('message', (event: MessageEvent) => {
        const data = event.data
        if (!data || data.type !== PLUGIN_BACK_RESULT || !event.source) return
        for (const frame of fullscreenPluginFrames) {
            if (frame.contentWindow !== event.source) continue
            const state = states.get(frame)
            // Only the answer to the latest request, from that frame.
            if (!state || state.lastId === null || state.lastId !== data.id) return
            if (state.timer) clearTimeout(state.timer)
            state.timer = null
            state.waiting = false
            state.unhandled = data.handled !== true
            return
        }
    })
}

/**
 * The fullscreen plugin frame the user sees, if any. They share one
 * z-index, so the one later in the document covers the others.
 */
export function topFullscreenPluginFrame(): HTMLIFrameElement | null {
    let top: HTMLIFrameElement | null = null
    for (const frame of fullscreenPluginFrames) {
        if (!shown(frame)) continue
        if (!top || (top.compareDocumentPosition(frame) & Node.DOCUMENT_POSITION_FOLLOWING)) top = frame
    }
    return top
}

/** The plugin's hideContainer, the app's own hide of a frame, and a frame removed on unload. */
export function hideFullscreenPluginFrame(frame: HTMLIFrameElement) {
    frame.style.display = 'none'
    fullscreenPluginFrames.delete(frame)
    clearAnswerState(frame)
}

// What to do after the app hid a frame on its own. A plugin hidden this way
// still thinks its screen is open: S2D.VN keeps its player (so it never
// opens again) and keeps the app's send button lifted out of the input bar
// for its own "send" (fixed, invisible). v3 restarts the plugin, which runs
// its unload clean-up and starts it fresh.
const recoveries = new WeakMap<HTMLIFrameElement, () => void>()

/** v3 registers, per fullscreen frame, how to bring its plugin back to a clean state. */
export function setForceHideRecovery(frame: HTMLIFrameElement, recover: () => void) {
    recoveries.set(frame, recover)
}

function forceHide(frame: HTMLIFrameElement) {
    hideFullscreenPluginFrame(frame)
    try {
        frame.contentWindow?.postMessage({ type: PLUGIN_HIDDEN_MESSAGE }, '*')
    } catch {
        // A frame being torn down.
    }
    try {
        recoveries.get(frame)?.()
    } catch (error) {
        console.warn('[RisuPost] plugin recovery after back failed', error)
    }
}

let dismissPermissionPrompt: (() => void) | null = null

/** The plugin permission dialog registers how to dismiss it while it is open. */
export function setPermissionPromptDismiss(dismiss: (() => void) | null) {
    dismissPermissionPrompt = dismiss
}

/**
 * Back key, plugin side. True when it was used here: the permission dialog
 * was dismissed (like its close button), or the covering plugin frame took
 * the press (see the top of this file). False: no plugin screen is shown.
 */
export function backToPluginOverlay(now = Date.now()): boolean {
    if (dismissPermissionPrompt) {
        const dismiss = dismissPermissionPrompt
        dismissPermissionPrompt = null
        dismiss()
        return true
    }
    const frame = topFullscreenPluginFrame()
    if (!frame) return false
    listen()
    const state = stateOf(frame)
    state.presses = state.presses.filter(t => now - t < FORCE_WINDOW_MS)
    state.presses.push(now)
    if (state.presses.length >= FORCE_PRESSES || (state.unhandled && !state.waiting)) {
        forceHide(frame)
        return true
    }
    // The plugin is still answering the last press: this one is spent.
    if (state.waiting) return true
    const id = `back-${++requestSerial}`
    state.lastId = id
    state.waiting = true
    state.unhandled = false
    state.timer = setTimeout(() => {
        if (state.lastId !== id || !state.waiting) return
        state.waiting = false
        state.timer = null
        state.unhandled = true
    }, BACK_ANSWER_WAIT_MS)
    try {
        frame.contentWindow?.postMessage({ type: PLUGIN_BACK_MESSAGE, id }, '*')
    } catch {
        // Unreachable frame: no answer comes, so a later press hides it.
    }
    return true
}
