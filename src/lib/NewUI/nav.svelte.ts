// View state that belongs to New RisuPost UI only. Everything that is real
// app state (selected character, settings open, chats) stays in the shared
// stores; this file only holds what the new shell shows around it.

import { keepChatReadingPosition } from './navRail'

// Declared before nuState: its initializer reads saved preferences.
const PREF_PREFIX = 'risupost-newui-'

export type MobileTab = 'home' | 'realm' | 'characters'
/** Chat panel tabs, in the order the tab strip shows them. */
export const INSPECTOR_TABS = ['settings', 'chats', 'character', 'modules', 'plugins'] as const
export type InspectorTab = typeof INSPECTOR_TABS[number]

/** A saved tab value, or 'chats' (the first-run tab) when it is missing or unknown. */
export function parseInspectorTab(saved: string | null | undefined): InspectorTab {
    return (INSPECTOR_TABS as readonly string[]).includes(saved ?? '') ? saved as InspectorTab : 'chats'
}

function readInspectorTab(): InspectorTab {
    return parseInspectorTab(readPref('inspectorTab', 'chats'))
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
    /** Wide windows: the navigator folded to an icon rail (0.7.5, SidebarRail.svelte). Remembered per device. */
    navCollapsed: readPref('navCollapsed', 'open') === 'collapsed',
    /** Desktop/narrow RisuRegion view open (when realmMode.enabled). */
    realmOpen: false,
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

// The shell's back key goes through history.back() so the history entry and
// the layer leave together. If our layers and the browser history have come
// apart (history already at its first entry, say), history.back() does
// nothing and no popstate ever comes; the key would then do nothing forever.
// So each shell back waits a short while for its popstate and otherwise
// closes the top layer itself.
const SHELL_BACK_WAIT_MS = 350
// A popstate that turns up after we gave up on it (or after the UI already
// removed its layer) is swallowed, but only for this long: if it never comes,
// a real back later on must still work.
const LATE_POP_WINDOW_MS = 1000

/** Shell backs whose history.back() popstate has not arrived yet. */
let pendingShellBacks = 0
let shellBackTimer: ReturnType<typeof setTimeout> | null = null
/** Popstates that may still arrive for shell backs already settled. */
let latePops = 0
let latePopsUntil = 0

function armShellBackTimer() {
    if (shellBackTimer !== null) clearTimeout(shellBackTimer)
    shellBackTimer = null
    if (pendingShellBacks > 0) shellBackTimer = setTimeout(onShellBackTimeout, SHELL_BACK_WAIT_MS)
}

function expectLatePops(count: number) {
    if (count <= 0) return
    latePops += count
    latePopsUntil = Date.now() + LATE_POP_WINDOW_MS
}

function onShellBackTimeout() {
    shellBackTimer = null
    const count = pendingShellBacks
    pendingShellBacks = 0
    for (let i = 0; i < count; i++) layers.pop()?.close()
    expectLatePops(count)
}

function onPopState() {
    if (ignorePops > 0) {
        ignorePops--
        return
    }
    if (latePops > 0) {
        if (Date.now() <= latePopsUntil) {
            latePops--
            return
        }
        latePops = 0
    }
    if (pendingShellBacks > 0) {
        pendingShellBacks--
        armShellBackTimer()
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
    pendingShellBacks = 0
    armShellBackTimer()
    latePops = 0
}

/**
 * The Android back key (src/ts/native/backButton.ts): closes the top layer
 * through its own history entry, like the browser back gesture. If that
 * entry's popstate does not come within SHELL_BACK_WAIT_MS, the top layer is
 * closed directly. False when no layer is left to close, so the app shell
 * sends the app to the background.
 */
export function closeTopLayerFromShell(): boolean {
    if (!listening || layers.length - pendingShellBacks <= 0) return false
    pendingShellBacks++
    try {
        history.back()
    } catch {
        // No history to walk: the timer below closes the layer.
    }
    armShellBackTimer()
    return true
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
        // A shell back still waiting for its popstate meant to close one of
        // these layers; its history.back() already walks one entry, so it
        // only needs swallowing when it arrives.
        const covered = Math.min(pendingShellBacks, removed)
        if (covered > 0) {
            pendingShellBacks -= covered
            armShellBackTimer()
            expectLatePops(covered)
        }
        const rest = removed - covered
        if (rest > 0) {
            // history.go(-n) fires a single popstate however far it travels.
            ignorePops += 1
            try { history.go(-rest) } catch { ignorePops -= 1 }
        }
    }
}

/** Fold / unfold the navigator to its icon rail (wide windows only; see navRail.ts). */
export function setNavCollapsed(collapsed: boolean) {
    if (nuState.navCollapsed === collapsed) return
    // The chat column changes width: keep the message being read in place (navRail.ts).
    keepChatReadingPosition(() => { nuState.navCollapsed = collapsed })
    writePref('navCollapsed', collapsed ? 'collapsed' : 'open')
}
