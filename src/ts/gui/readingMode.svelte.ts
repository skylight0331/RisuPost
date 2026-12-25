import { devDebugMode, onDevDebugChange } from '../devDebugMode.svelte'

export type ReadingProfilePreset = 'classic' | 'amoled' | 'sepia'

export interface ReadingModeState {
    immersion: boolean
    profile: ReadingProfilePreset
    fontScale: number
    lineHeight: number
    maxWidthPx: number
}

const STORAGE_KEY = 'risupost:readingProfile'

const DEFAULT_STATE: ReadingModeState = {
    immersion: false,
    profile: 'classic',
    fontScale: 100,
    lineHeight: 1.65,
    maxWidthPx: 740,
}

function clamp(n: number, min: number, max: number, fallback: number): number {
    if (!Number.isFinite(n)) return fallback
    return Math.min(max, Math.max(min, n))
}

function loadSaved(): ReadingModeState {
    try {
        if (typeof localStorage === 'undefined') return { ...DEFAULT_STATE }
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return { ...DEFAULT_STATE }
        const parsed = JSON.parse(raw) as Partial<ReadingModeState>
        const profile: ReadingProfilePreset =
            parsed.profile === 'amoled' || parsed.profile === 'sepia' ? parsed.profile : 'classic'
        return {
            immersion: false, // always start non-immersed on boot so chrome isn't unexpectedly hidden
            profile,
            fontScale: clamp(Number(parsed.fontScale), 85, 135, DEFAULT_STATE.fontScale),
            lineHeight: clamp(Number(parsed.lineHeight), 1.3, 2.1, DEFAULT_STATE.lineHeight),
            maxWidthPx: clamp(Number(parsed.maxWidthPx), 560, 960, DEFAULT_STATE.maxWidthPx),
        }
    } catch {
        return { ...DEFAULT_STATE }
    }
}

export const readingMode = $state<ReadingModeState>(loadSaved())

function persist() {
    try {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            profile: readingMode.profile,
            fontScale: readingMode.fontScale,
            lineHeight: readingMode.lineHeight,
            maxWidthPx: readingMode.maxWidthPx,
        }))
    } catch {}
}

export function applyReadingMode() {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    if (!devDebugMode.enabled) {
        root.classList.remove('rp-reading-active', 'rp-reading-immersion', 'rp-reading-amoled', 'rp-reading-sepia')
        root.style.removeProperty('--rp-read-scale')
        root.style.removeProperty('--rp-read-lh')
        root.style.removeProperty('--rp-read-width')
        return
    }
    const customized =
        readingMode.immersion ||
        readingMode.profile !== 'classic' ||
        readingMode.fontScale !== DEFAULT_STATE.fontScale ||
        Math.abs(readingMode.lineHeight - DEFAULT_STATE.lineHeight) > 0.01 ||
        readingMode.maxWidthPx !== DEFAULT_STATE.maxWidthPx

    root.classList.toggle('rp-reading-active', customized)
    root.classList.toggle('rp-reading-immersion', readingMode.immersion)
    root.classList.toggle('rp-reading-amoled', readingMode.profile === 'amoled')
    root.classList.toggle('rp-reading-sepia', readingMode.profile === 'sepia')

    if (customized) {
        root.style.setProperty('--rp-read-scale', `${readingMode.fontScale}%`)
        root.style.setProperty('--rp-read-lh', `${readingMode.lineHeight}`)
        root.style.setProperty('--rp-read-width', `${readingMode.maxWidthPx}px`)
    } else {
        root.style.removeProperty('--rp-read-scale')
        root.style.removeProperty('--rp-read-lh')
        root.style.removeProperty('--rp-read-width')
    }
}

export function updateReadingMode(patch: Partial<ReadingModeState>) {
    Object.assign(readingMode, patch)
    persist()
    applyReadingMode()
}

export function resetReadingMode() {
    Object.assign(readingMode, { ...DEFAULT_STATE })
    persist()
    applyReadingMode()
}

onDevDebugChange(() => {
    if (!devDebugMode.enabled) {
        readingMode.immersion = false
    }
    applyReadingMode()
})
