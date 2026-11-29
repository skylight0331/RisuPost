// View state that belongs to New RisuPost UI only. Everything that is real
// app state (selected character, settings open, chats) stays in the shared
// stores; this file only holds what the new shell shows around it.

// Declared before nuState: its initializer reads saved preferences.
const PREF_PREFIX = 'risupost-newui-'

export type MobileTab = 'home' | 'characters'
export type InspectorTab = 'chats' | 'settings' | 'character'

function readInspectorTab(): InspectorTab {
    const saved = readPref('inspectorTab', 'chats')
    return saved === 'settings' || saved === 'character' ? saved : 'chats'
}

export const nuState = $state({
    /** Phone-width bottom tab when no character is open. */
    mobileTab: 'home' as MobileTab,
    /** Character editor enlarged to cover the chat ("Expand" in the panel tab). */
    charEdit: false,
    /** Right-hand chat panel (docked on wide windows, sheet otherwise). */
    inspectorOpen: readPref('inspector', 'open') === 'open',
    inspectorTab: readInspectorTab(),
    /** Bumped to ask the open chat to show its panel (docked or floating). */
    inspectorRequest: 0,
    /** Character list drawer on narrow windows. */
    navOpen: false,
    paletteOpen: false,
    globalSearchOpen: false,
})

export function readPref(key: string, fallback: string): string {
    try {
        return localStorage.getItem(PREF_PREFIX + key) ?? fallback
    } catch {
        return fallback
    }
}

export function writePref(key: string, value: string) {
    try {
        localStorage.setItem(PREF_PREFIX + key, value)
    } catch {
        // Layout preferences are a convenience; losing them is harmless.
    }
}

// ─── Back navigation ───────────────────────────────────────────────────────
// Each open layer (chat, settings, a sheet) owns one history entry, so the
// Android back button and the browser back gesture close the top layer first.

type Layer = { id: string, close: () => void }
const layers: Layer[] = []
let ignorePops = 0

function onPopState() {
    if (ignorePops > 0) {
        ignorePops--
        return
    }
    const top = layers.pop()
    top?.close()
}

let listening = false
export function startBackHandling() {
    if (listening || typeof window === 'undefined') return
    listening = true
    window.addEventListener('popstate', onPopState)
}

export function stopBackHandling() {
    if (!listening) return
    listening = false
    window.removeEventListener('popstate', onPopState)
    layers.length = 0
}

/**
 * The Android back key (src/ts/native/backButton.ts): closes the top layer
 * through its own history entry, like the browser back gesture. False when
 * no layer is open, so the app shell sends the app to the background.
 */
export function closeTopLayerFromShell(): boolean {
    if (!listening || layers.length === 0) return false
    try {
        history.back()
        return true
    } catch {
        return false
    }
}

/** Keep one history entry per open layer. Call from an $effect. */
export function syncLayer(id: string, isOpen: boolean, close: () => void) {
    const index = layers.findIndex(l => l.id === id)
    if (isOpen && index === -1) {
        layers.push({ id, close })
        try { history.pushState({ nuLayer: id }, '') } catch { /* no history API */ }
    } else if (!isOpen && index !== -1) {
        // Closed from the UI: drop its entry without running close() again.
        const removed = layers.length - index
        layers.splice(index)
        // history.go(-n) fires a single popstate however far it travels.
        ignorePops += 1
        try { history.go(-removed) } catch { ignorePops -= 1 }
    }
}
