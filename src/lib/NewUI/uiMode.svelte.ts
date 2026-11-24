// Which shell this device shows: the inherited RisuAI layout ("classic") or
// New RisuPost UI ("new"). Stored per device only; it never touches the
// database, so switching back and forth changes nothing in the user's data.

export type UiMode = 'classic' | 'new'

export const UI_MODE_KEY = 'risupost-ui-mode'

function readUiMode(): UiMode {
    try {
        return localStorage.getItem(UI_MODE_KEY) === 'new' ? 'new' : 'classic'
    } catch {
        return 'classic'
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
