// Tells this device's server where this screen is, for automatic device sync
// (server/node/sync/server-sync.cjs /api/sync/presence): data is exchanged
// only while every screen of both devices is on the home screen or the
// device sync settings page. Reported at once when the screen moves, then
// every few seconds while visible; a hidden or closed page says so (and its
// reports stop, so the server forgets it soon either way).
import { screenRest, SCREEN_REST_EVENT } from './screenRest.svelte'
import { get } from "svelte/store"
import { safeSubscriber } from 'src/ts/safeSubscriber'
import {
    bookmarkListOpen, openCharacterManager, openMemoryPresetList, openModelPresetList, openModelProfileBrowser,
    openPersonaList, openPresetList, openThemePresetList, selectedCharID, settingsOpen, SettingsMenuIndex,
} from "../stores.svelte"
import { openSettings, SettingsRoute } from "../routing"
import { isAnyGenerating } from "../process/generationState"

export type ScreenKind = 'home' | 'sync' | 'other'

// While resting on home or sync, data from the other device can arrive at any
// moment; look more often so the screen catches up within seconds.
const RESTING_REPORT_MS = 3_000
const BUSY_REPORT_MS = 10_000
const RELOAD_MARK = 'risu-sync-silent-reload'

const overlays = [openCharacterManager, openPresetList, openModelPresetList, openModelProfileBrowser,
    openPersonaList, openMemoryPresetList, openThemePresetList, bookmarkListOpen]

/**
 * Home: no character open, settings closed, no list or manager over it,
 * no reply generating
 * (Classic home and New UI home alike; New UI's phone "characters" tab is
 * part of home). Sync: the device sync settings page, in either UI.
 */
export function currentScreen(): ScreenKind {
    // A reply generating counts as busy wherever the screen is (0.7.2: the
    // user can go home meanwhile): no sync exchange, no silent reload.
    if (get(isAnyGenerating)) return 'other'
    if (screenRest.resting) return 'home'
    if (get(settingsOpen)) return get(SettingsMenuIndex) === SettingsRoute.DeviceSync ? 'sync' : 'other'
    if (get(selectedCharID) >= 0) return 'other'
    if (overlays.some(store => get(store))) return 'other'
    return 'home'
}

let started = false
let lastSent: string | null = null
let timer: ReturnType<typeof setTimeout> | null = null

async function headers(): Promise<Record<string, string>> {
    const { forageStorage } = await import("../globalApi.svelte")
    const { NodeStorage } = await import("../storage/nodeStorage")
    return {
        'risu-auth': await forageStorage.createAuth(),
        'x-session-id': NodeStorage.currentSessionId(),
        'content-type': 'application/json',
    }
}

async function report(screen: ScreenKind | 'hidden', keepalive = false) {
    lastSent = screen
    try {
        const res = await fetch('/api/sync/presence', {
            method: 'POST', headers: await headers(), body: JSON.stringify({ screen }), keepalive,
        })
        if (res.status === 404) {
            // No sync on this server.
            stop()
            return
        }
        const data = await res.json().catch(() => null)
        if (typeof data?.dataEpoch === 'number') {
            const { deviceSyncState, refreshDeviceSync } = await import("./deviceSyncStatus.svelte")
            // Data changed: the shared reader notices and fires the arrival event.
            // Only other devices' open-chat rows changed: the reader brings
            // them to the "continue from another device" card, no reload.
            const known = deviceSyncState.status?.dataEpoch
            const knownRows = deviceSyncState.status?.devicesEpoch
            if ((typeof known === 'number' && data.dataEpoch > known)
                || (typeof knownRows === 'number' && typeof data.devicesEpoch === 'number' && data.devicesEpoch !== knownRows)) void refreshDeviceSync()
        }
    } catch { /* the next report tries again */ }
}

function schedule() {
    if (timer) clearTimeout(timer)
    const screen = currentScreen()
    timer = setTimeout(() => {
        timer = null
        if (document.visibilityState === 'hidden') return
        void report(currentScreen()).finally(schedule)
    }, screen === 'other' ? BUSY_REPORT_MS : RESTING_REPORT_MS)
}

function onMove() {
    if (!started || document.visibilityState === 'hidden') return
    const screen = currentScreen()
    if (screen === lastSent) return
    void report(screen)
    schedule()
}

const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
        if (timer) clearTimeout(timer)
        timer = null
        void report('hidden', true)
    } else {
        void report(currentScreen())
        schedule()
    }
}
const onPageHide = () => { void report('hidden', true) }
// Coming back (an Android WebView resumes its paused timers; focus or
// pageshow may come without a visibility change): report at once instead of
// waiting for the next scheduled report.
const onBack = () => {
    if (!started || document.visibilityState === 'hidden') return
    void report(currentScreen())
    schedule()
}

const unsubscribers: (() => void)[] = []

/** Idempotent. Called once the app has loaded (deviceSyncStatus polling). */
export function startScreenPresence() {
    if (started || typeof window === 'undefined') return
    started = true
    // A reload made to show data that arrived on the sync page reopens it.
    try {
        if (sessionStorage.getItem(RELOAD_MARK) === 'sync') openSettings(SettingsRoute.DeviceSync)
        sessionStorage.removeItem(RELOAD_MARK)
    } catch { /* nothing to reopen */ }
    for (const store of [settingsOpen, SettingsMenuIndex, selectedCharID, isAnyGenerating, ...overlays]) {
        unsubscribers.push((store as { subscribe: (fn: () => void) => () => void }).subscribe(safeSubscriber('screen-presence', () => queueMicrotask(onMove))))
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener(SCREEN_REST_EVENT, onBack)
    window.addEventListener('focus', onBack)
    window.addEventListener('pageshow', onBack)
    if (document.visibilityState !== 'hidden') void report(currentScreen())
    schedule()
}

function stop() {
    started = false
    if (timer) clearTimeout(timer)
    timer = null
    for (const unsubscribe of unsubscribers.splice(0)) unsubscribe()
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onPageHide)
    window.removeEventListener(SCREEN_REST_EVENT, onBack)
    window.removeEventListener('focus', onBack)
    window.removeEventListener('pageshow', onBack)
}

/**
 * Where a silent reload may show newly arrived data: the home screen or the
 * sync page (nothing open there to lose). null elsewhere.
 */
export function restingScreen(): 'home' | 'sync' | null {
    const screen = currentScreen()
    return screen === 'other' ? null : screen
}

/** Before reloading to show arrived data: come back to the same screen. */
export function markSilentReload(screen: 'home' | 'sync') {
    try { sessionStorage.setItem(RELOAD_MARK, screen) } catch { /* the page opens on home */ }
}
