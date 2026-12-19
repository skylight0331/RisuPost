// Per-device Low-Spec / Low-End Phone optimization mode ("저사양 기기 최적화 모드").
// Automatically activates on low-RAM / low-core mobile devices unless explicitly
// overridden by the user, and toggles `html.rp-low-spec` to disable heavy GPU
// backdrop-filter blur passes and animations while shrinking in-memory caches.

const STORAGE_KEY = 'risupost-low-spec-mode'

function detectLowSpecHardware(): boolean {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
    let touchOrCompact = false
    try {
        touchOrCompact = window.innerWidth <= 900 || window.matchMedia('(pointer: coarse)').matches
    } catch { /* ignore */ }
    if (!touchOrCompact) return false
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
    const cores = navigator.hardwareConcurrency
    if (typeof mem === 'number' && mem <= 4) return true
    if (typeof cores === 'number' && cores > 0 && cores <= 4) return true
    return false
}

function readStored(): '1' | '0' | null {
    try {
        const v = localStorage.getItem(STORAGE_KEY)
        return v === '1' || v === '0' ? v : null
    } catch {
        return null
    }
}

const storedInitial = readStored()
const autoInitial = storedInitial === null && detectLowSpecHardware()

export const lowSpecState = $state({
    on: storedInitial !== null ? storedInitial === '1' : autoInitial,
    autoDetected: autoInitial,
})

export function isLowSpecDevice(): boolean {
    return lowSpecState.on
}

export function applyLowSpecClass(on: boolean) {
    if (typeof document === 'undefined') return
    document.documentElement.classList.toggle('rp-low-spec', on)
}

export function setLowSpecMode(on: boolean) {
    lowSpecState.on = on
    lowSpecState.autoDetected = false
    try {
        localStorage.setItem(STORAGE_KEY, on ? '1' : '0')
    } catch { /* session only */ }
    applyLowSpecClass(on)
}

let initialized = false
export function initLowSpecMode() {
    if (initialized) return
    initialized = true
    applyLowSpecClass(lowSpecState.on)
}
