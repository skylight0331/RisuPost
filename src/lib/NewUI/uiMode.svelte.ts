// Which shell this device shows: the inherited RisuAI layout ("classic") or
// New RisuPost UI ("new"). Stored per device only; it never touches the
// database, so switching back and forth changes nothing in the user's data.

export type UiMode = 'classic' | 'new'

export const UI_MODE_KEY = 'risupost-ui-mode'

/**
 * New UI is the default (0.8.2): only an explicit 'classic' keeps Classic UI.
 * A device that never chose (no key, unknown value, unreadable storage) gets
 * New UI; someone who switched back to Classic stays there.
 */
export function parseUiMode(stored: string | null | undefined): UiMode {
    return stored === 'classic' ? 'classic' : 'new'
}

function readUiMode(): UiMode {
    try {
        return parseUiMode(localStorage.getItem(UI_MODE_KEY))
    } catch {
        return parseUiMode(null)
    }
}

export const uiMode = $state<{ current: UiMode }>({ current: readUiMode() })

export function setUiMode(mode: UiMode) {
    uiMode.current = mode
    try {
        localStorage.setItem(UI_MODE_KEY, mode)
    } catch {
        // Private window or blocked storage: the choice lasts for this page only.
    }
}
