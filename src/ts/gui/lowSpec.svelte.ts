// Per-device Low-Spec / Low-End Phone optimization mode ("저사양 기기 최적화 모드").
// Automatically activates on low-RAM / low-core mobile devices unless explicitly
// overridden by the user, and toggles `html.rp-low-spec` to disable heavy GPU
// backdrop-filter blur passes and animations while shrinking in-memory caches.

import { isDevDebugMode, onDevDebugChange } from '../devDebugMode.svelte'

const STORAGE_KEY = 'risupost-low-spec-mode'

export function detectLowSpecHardware(
    env: {
        innerWidth?: number
        coarsePointer?: boolean
        deviceMemory?: number
    } = {},
): boolean {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') {
        if (env.innerWidth === undefined && env.coarsePointer === undefined && env.deviceMemory === undefined) {
            return false
        }
    }
    let touchOrCompact = false
    if (env.innerWidth !== undefined || env.coarsePointer !== undefined) {
        touchOrCompact = (env.innerWidth ?? 9999) <= 900 || Boolean(env.coarsePointer)
    } else {
        try {
            touchOrCompact = window.innerWidth <= 900 || window.matchMedia('(pointer: coarse)').matches
        } catch { /* ignore */ }
    }
    if (!touchOrCompact) return false
    const mem = 'deviceMemory' in env
        ? env.deviceMemory
        : (navigator as Navigator & { deviceMemory?: number }).deviceMemory
    // Note: Do NOT check `navigator.hardwareConcurrency <= 4`: Safari/iOS clamps
    // it to 4 on all iPhones (even Pro models) for anti-fingerprinting, and
    // Chromium's `deviceMemory` rounds 6GB Android phones down to 4. Only
    // auto-enable on genuinely low-RAM mobile devices (<= 2 GiB reported, i.e. <4GB RAM).
    if (typeof mem === 'number' && mem > 0 && mem <= 2) return true
    if (isDevDebugMode()) {
        if (typeof mem === 'number' && mem > 0 && mem <= 4) return true
        const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
        if (mem === undefined && /iPhone|iPod/.test(ua) && (env.innerWidth ?? window.innerWidth) <= 430) {
            return true
        }
    }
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
    onDevDebugChange(() => {
        if (readStored() !== null) return
        const auto = detectLowSpecHardware()
        lowSpecState.on = auto
        lowSpecState.autoDetected = auto
        applyLowSpecClass(auto)
    })
}
