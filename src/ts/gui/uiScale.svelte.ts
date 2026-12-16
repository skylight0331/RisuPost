// Per-device overall UI zoom/scale (75% - 150%, step 5%, default 100%).
// Stored in localStorage only so desktop and mobile devices keep independent scales.

export const UI_SCALE_KEY = 'risupost-ui-scale'
export const UI_SCALE_MIN = 75
export const UI_SCALE_MAX = 150
export const UI_SCALE_STEP = 5
export const UI_SCALE_DEFAULT = 100
export const UI_SCALE_PRESETS = [85, 100, 115, 130] as const

export function parseUiScale(stored: string | number | null | undefined): number {
    const raw = typeof stored === 'number' ? stored : Number(stored)
    if (!Number.isFinite(raw) || raw <= 0) return UI_SCALE_DEFAULT
    const clamped = Math.min(UI_SCALE_MAX, Math.max(UI_SCALE_MIN, raw))
    return Math.round(clamped / UI_SCALE_STEP) * UI_SCALE_STEP
}

function readUiScale(): number {
    try {
        return parseUiScale(localStorage.getItem(UI_SCALE_KEY))
    } catch {
        return UI_SCALE_DEFAULT
    }
}

export const uiScale = $state<{ current: number }>({ current: readUiScale() })

export function applyUiScale(scale: number = uiScale.current) {
    if (typeof document === 'undefined') return
    const pct = parseUiScale(scale)
    const root = document.documentElement
    if (!root) return
    ;(root.style as CSSStyleDeclaration & { zoom?: string }).zoom = pct === UI_SCALE_DEFAULT ? '' : `${pct}%`
}

export function setUiScale(scale: number) {
    const next = parseUiScale(scale)
    uiScale.current = next
    applyUiScale(next)
    try {
        if (next === UI_SCALE_DEFAULT) {
            localStorage.removeItem(UI_SCALE_KEY)
        } else {
            localStorage.setItem(UI_SCALE_KEY, String(next))
        }
    } catch {
        // Private window or blocked storage: keep in-memory for this session.
    }
}
