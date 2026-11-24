// Per-device "plain display": lay the chat screen out with the standard layout
// on this browser even when the shared database selects a desktop layout.
// A phone opening the same server shares the desktop's database, and the
// Waifulike theme wraps the whole main area (home included) in a fixed
// 42rem column (ChatScreen.svelte), so a phone browser widens the page to
// 672px and zooms out. Measured with a RisuNest import: the theme was the
// cause; its global custom CSS and custom GUI HTML fit a phone and stay on.
// Only the layout choice reads through here; the database value is never
// changed, so the desktop keeps its screen and nothing is saved.

const STORAGE_KEY = 'risupost-plain-display'

// Themes whose layout assumes a wide window.
const DESKTOP_LAYOUT_THEMES = new Set(['waifu'])

function readStored(): '1' | '0' | null {
    try {
        const v = localStorage.getItem(STORAGE_KEY)
        return v === '1' || v === '0' ? v : null
    } catch {
        return null
    }
}

export const plainDisplayState = $state({ on: readStored() === '1' })

export function setPlainDisplay(on: boolean) {
    plainDisplayState.on = on
    try { localStorage.setItem(STORAGE_KEY, on ? '1' : '0') } catch { /* this session only */ }
}

/** Theme to lay the chat screen out with on this device. */
export function displayTheme(theme: string | undefined): string {
    if (plainDisplayState.on && theme && DESKTOP_LAYOUT_THEMES.has(theme)) return ''
    return theme ?? ''
}

/**
 * First visit from a phone-sized touch screen while a desktop layout is
 * selected: turn plain display on once. Returns true when it did, so the
 * caller can tell the user. A device where the switch was ever set (on or
 * off) is left alone.
 */
export function autoEnablePlainDisplay(db: { theme?: string }): boolean {
    if (readStored() !== null) return false
    if (!DESKTOP_LAYOUT_THEMES.has(db.theme ?? '')) return false
    let phone = false
    try {
        phone = window.innerWidth <= 768 && window.matchMedia('(pointer: coarse)').matches
    } catch { /* not a phone */ }
    if (!phone) return false
    setPlainDisplay(true)
    return true
}
