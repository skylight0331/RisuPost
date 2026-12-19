// Centralized JS memory-trim coordinator.
// Native shells (Android MainActivity.onTrimMemory / onStop, iOS didReceiveMemoryWarning)
// dispatch `window.dispatchEvent(new CustomEvent('risupost-memory-trim', { detail: { level } }))`.
// On low-spec / mobile devices, hiding the tab while idle also triggers a light trim.
import { isLowSpecDevice } from './gui/lowSpec.svelte'

type TrimHook = (level: number) => void
const hooks = new Set<TrimHook>()
let initialized = false
let hiddenTimer: ReturnType<typeof setTimeout> | null = null

export function registerMemoryTrimHook(fn: TrimHook): () => void {
    hooks.add(fn)
    return () => hooks.delete(fn)
}

export function runMemoryTrim(level = 20) {
    for (const hook of hooks) {
        try {
            hook(level)
        } catch (err) {
            console.warn('[memoryTrim] hook error:', err)
        }
    }
}

export function initMemoryTrim() {
    if (initialized || typeof window === 'undefined') return
    initialized = true
    window.addEventListener('risupost-memory-trim', (e: Event) => {
        const level = Number((e as CustomEvent<{ level?: number }>)?.detail?.level ?? 15)
        runMemoryTrim(Number.isFinite(level) ? level : 15)
    })
    if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
            if (hiddenTimer) {
                clearTimeout(hiddenTimer)
                hiddenTimer = null
            }
            if (document.visibilityState === 'hidden' && isLowSpecDevice()) {
                hiddenTimer = setTimeout(() => {
                    hiddenTimer = null
                    if (document.visibilityState === 'hidden') runMemoryTrim(20)
                }, 4_000)
            }
        })
    }
}
