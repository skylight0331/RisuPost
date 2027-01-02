import { writable } from 'svelte/store'
import { chatPixelSettings } from './pixelPreferences'

export const stages = [
    ['잔광', 'Afterglow'],
    ['영사실', 'Cinema'],
    ['양장본', 'Hardcover'],
    ['마주보기', 'Face to face'],
    ['심야 전파', 'Night radio'],
    ['꽃갈피', 'Pressed flower'],
    ['컷인', 'Cut-in'],
    ['묵독', 'Quiet reading'],
    ['동행', 'Together'],
    ['수신함', 'Inbox']
] as const
export const paperNames = [
    ['종이책', 'Paper'],
    ['밤 지하철', 'Night train'],
    ['넓은 책상', 'Desktop'],
    ['대사 중심', 'Dialogue']
] as const
export type TouchAction = 'prev' | 'tools' | 'next'
export type ReaderLook = {
    paper: 'cream' | 'ink' | 'white' | 'black' | 'theme'
    font: 'serif' | 'sans' | 'system' | 'custom'
    size: number
    leading: number
    spacing: number
    gap: number
    margin: number
    width: number
    align: 'start' | 'justify'
    bold: boolean
    indent: boolean | 0.5
    spread: 'auto' | 'one' | 'two'
    taps: TouchAction[]
    hand: 'center' | 'left' | 'right' | 'buttons'
    zone: number
    swipe: boolean
    reduced: boolean
    names: 'change' | 'always' | 'never'
    hideUserTurns?: boolean
    images: boolean
    progress: boolean
    imageSize?: 'small' | 'fit'
    vertical?: boolean
    textColor?: string
    accent?: string
}
const base: ReaderLook = {
    paper: 'cream',
    font: 'serif',
    size: 19,
    leading: 1.8,
    spacing: 0,
    gap: 0.8,
    margin: 28,
    width: 620,
    align: 'start',
    bold: false,
    indent: false,
    spread: 'auto',
    hand: 'center',
    zone: 45,
    taps: ['prev', 'tools', 'next'],
    swipe: true,
    reduced: false,
    names: 'change',
    hideUserTurns: false,
    images: true,
    progress: true
}
export const books: ReaderLook[] = [
    base,
    {
        ...base,
        paper: 'ink',
        font: 'sans',
        size: 21,
        leading: 1.9,
        margin: 24,
        spread: 'one',
        hand: 'left',
        reduced: true,
        taps: ['next', 'tools', 'prev']
    },
    { ...base, paper: 'white', size: 20, leading: 1.7, margin: 48, spread: 'two' },
    { ...base, paper: 'black', font: 'system', size: 20, spread: 'one', names: 'always', gap: 1.1 }
]
export function sameLook(a: ReaderLook, b: ReaderLook) {
    // Stored snapshots and presets can have different key order, and older
    // snapshots lack the optional layout flags.
    return (Object.keys({ ...base, ...a, ...b }) as (keyof ReaderLook)[]).every((k) => {
        if (k === 'taps') return a.taps.join() === b.taps.join()
        if (k === 'vertical') return !!a.vertical === !!b.vertical
        if (k === 'hideUserTurns') return !!a.hideUserTurns === !!b.hideUserTurns
        if (k === 'imageSize') return (a.imageSize ?? 'fit') === (b.imageSize ?? 'fit')
        return a[k] === b[k]
    })
}
export const initialPreferences = {
    pencil: 'hover' as 'follow' | 'hover' | 'fixed' | 'menu',
    remember: true,
    shareProgress: false,
    briefDays: 7,
    stage: 0,
    reader: base,
    looks: [] as { name: string; look: ReaderLook }[],
    vnSize: 21,
    vnSpeed: 18,
    vnSpeedMigrated: true,
    vnWait: 3.5,
    vnOpacity: 85,
    vnVoices: false,
    vnMotion: true,
    chatPixels: chatPixelSettings(),
    vnPixels: undefined as boolean | undefined,
    production: {} as import('./stageSettings').StagePatch,
    vnChatButton: true,
    vnTop: true,
    vnResume: true,
    vnAutoplay: false,
    vnStripTags: false,
    vnShowAssets: true
}
export type Preferences = typeof initialPreferences
const key = 'risupost.story.preferences.2'
function initial(): Preferences {
    try {
        const data = JSON.parse(localStorage.getItem(key) || '{}')
        const migratedSpeed =
            !data.vnSpeedMigrated && data.vnSpeed === 0 && data.production?.textDelay === undefined
                ? initialPreferences.vnSpeed
                : (data.vnSpeed ?? initialPreferences.vnSpeed)
        return {
            ...initialPreferences,
            ...data,
            vnSpeed: migratedSpeed,
            vnSpeedMigrated: true,
            chatPixels: chatPixelSettings(data.chatPixels),
            vnPixels: typeof data.vnPixels === 'boolean' ? data.vnPixels : undefined,
            reader: { ...base, ...data.reader },
            looks: Array.isArray(data.looks) ? data.looks : []
        }
    } catch {
        return initialPreferences
    }
}
export const prefs = writable(initial())
export const preferenceError = writable(false)
export function preferences(delta: Partial<Preferences>) {
    prefs.update((prior) => {
        const next = { ...prior, ...delta }
        try {
            localStorage.setItem(key, JSON.stringify(next))
            preferenceError.set(false)
        } catch {
            preferenceError.set(true)
        }
        return next
    })
}
