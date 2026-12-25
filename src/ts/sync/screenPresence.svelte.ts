// A device is safe to merge when all visible screens have finished saving
// on home/sync, or every one explicitly confirmed a background checkpoint.
import { dataEpoch } from './dataEpoch'
import { toolsBusy } from '../postTools/activity'
import { postPanel } from '../postTools/panel'
import { screenRest, SCREEN_REST_EVENT, editingTurns, pendingAttachments } from './screenRest.svelte'
import { get } from "svelte/store"
import { safeSubscriber } from 'src/ts/safeSubscriber'
import {
    alertStore, chatEditorOverlay, hypaV3ModalOpen, loadedStore, loadingOverlayStore, popUpEditorStore,
    bookmarkListOpen, openCharacterManager, openMemoryPresetList, openModelPresetList, openModelProfileBrowser,
    openPersonaList, openPresetList, openThemePresetList, selectedCharID, settingsOpen, SettingsMenuIndex,
} from "../stores.svelte"
import { openSettings, SettingsRoute } from "../routing"
import { isAnyGenerating, preparingGenerations } from "../process/generationState"

export type ScreenKind = 'home' | 'sync' | 'other'

// While resting on home or sync, data from the other device can arrive at any
// moment; look more often so the screen catches up within seconds.
const RESTING_REPORT_MS = 2_000
const BUSY_REPORT_MS = 10_000
const QUIET_REPORT_MS = 30_000
const RELOAD_MARK = 'risu-sync-silent-reload'

const overlays = [openCharacterManager, openPresetList, openModelPresetList, openModelProfileBrowser,
    openPersonaList, openMemoryPresetList, openThemePresetList, bookmarkListOpen, hypaV3ModalOpen, postPanel, toolsBusy]

export function canYieldScreen() {
    return get(loadedStore) && !get(loadingOverlayStore).active && !get(isAnyGenerating) && !get(preparingGenerations).size
        && !get(editingTurns) && !get(pendingAttachments) && !popUpEditorStore.open && !chatEditorOverlay.count
        && get(alertStore).type === 'none' && !overlays.some(store => !!get<unknown>(store))
        && (!get(settingsOpen) || get(SettingsMenuIndex) === SettingsRoute.DeviceSync)
}

/**
 * Home: no character open, settings closed, no list or manager over it,
 * no reply generating
 * (Classic home and New UI home alike; New UI's phone "characters" tab is
 * part of home). Sync: the device sync settings page, in either UI.
 */
export function currentScreen(): ScreenKind {
    // A reply generating counts as busy wherever the screen is (0.7.2: the
    // user can go home meanwhile): no sync exchange, no silent reload.
    if (screenRest.resting) return 'home'
    if (!canYieldScreen()) return 'other'
    if (get(settingsOpen)) return get(SettingsMenuIndex) === SettingsRoute.DeviceSync ? 'sync' : 'other'
    if (get(selectedCharID) >= 0) return 'other'
    return 'home'
}

let started = false
let lastSent: string | null = null
let timer: ReturnType<typeof setTimeout> | null = null

let lastAuthToken = ''
let lastSessionId = ''
let pendingNetworkOnline = false
let syncStatusRef: { status: import('./deviceSyncStatus.svelte').SyncStatus | null } | null = null

async function headers(forceRefresh = false): Promise<Record<string, string>> {
    const { forageStorage } = await import("../globalApi.svelte")
    const { NodeStorage } = await import("../storage/nodeStorage")
    const token = await forageStorage.createAuth(forceRefresh)
    const sid = NodeStorage.currentSessionId()
    lastAuthToken = token
    lastSessionId = sid
    return {
        'risu-auth': token,
        'x-session-id': sid,
        'content-type': 'application/json',
    }
}

let sequence = 0
let lastSerial = 0
let visibleReady = false

async function report(screen: ScreenKind | 'hidden', flushed: boolean, resume = false, networkOnline = false) {
    // Include a page epoch so a previous document's late pagehide cannot
    // override the next page in the same tab (same writer session).
    const serial = lastSerial = Math.max(lastSerial + 1, Math.floor((performance.timeOrigin + performance.now()) * 1000))
    const keepalive = screen === 'hidden'
    const sendOnline = networkOnline || pendingNetworkOnline
    try {
        let auth: Record<string, string>
        if (keepalive && lastAuthToken && lastSessionId) {
            // Avoid awaiting during pagehide so the keepalive fetch dispatches synchronously.
            auth = {
                'risu-auth': lastAuthToken,
                'x-session-id': lastSessionId,
                'content-type': 'application/json',
            }
        } else {
            auth = await headers(false)
        }
        if (!started) return
        const payload: Record<string, unknown> = { screen, serial, flushed, resume }
        if (sendOnline) payload.networkOnline = true
        const body = JSON.stringify(payload)
        let res = await fetch('/api/sync/presence', {
            method: 'POST', headers: auth, body, keepalive,
        })
        if (!keepalive && (res.status === 401 || res.status === 400)) {
            const errBody = await res.clone().json().catch(() => null)
            if (['No auth header', 'Invalid Signature', 'Token Expired'].includes(errBody?.error)) {
                auth = await headers(true)
                if (!started) return
                res = await fetch('/api/sync/presence', {
                    method: 'POST', headers: auth, body, keepalive,
                })
            }
        }
        if (res.status === 404) {
            // No sync on this server.
            stopScreenPresence()
            return
        }
        if (res.ok && sendOnline) pendingNetworkOnline = false
        const data = await res.json().catch(() => null)
        if (started && res.ok && typeof data?.dataEpoch === 'number') {
            dataEpoch.observe(data.dataEpoch)
            const { deviceSyncState, refreshDeviceSync } = await import("./deviceSyncStatus.svelte")
            syncStatusRef = deviceSyncState
            // Data changed: the shared reader notices and fires the arrival event.
            // Only other devices' open-chat rows changed: the reader brings
            // them to the "continue from another device" card, no reload.
            const known = deviceSyncState.status?.dataEpoch
            const knownRows = deviceSyncState.status?.devicesEpoch
            if (typeof known !== 'number' || data.dataEpoch > known
                || (typeof knownRows === 'number' && typeof data.devicesEpoch === 'number' && data.devicesEpoch !== knownRows)) void refreshDeviceSync()
        }
    } catch { /* the next report tries again */ }
}

let checkpoint: Promise<boolean> | null = null
export function checkpointScreen(): Promise<boolean> {
    if (screenRest.resting) return Promise.resolve(true)
    if (!canYieldScreen()) return Promise.resolve(false)
    if (checkpoint) return checkpoint
    checkpoint = (async () => {
        const [{ recordOpenChat }, { checkpointChatDraft, draftRevision }, { flushSaves, hasUnsavedChanges }] = await Promise.all([
            import('./continueElsewhere.svelte'), import('../storage/chatDraft'), import('../globalApi.svelte'),
        ])
        // A slow network write may outlast the composer snapshot. Before
        // yielding, make sure both the DB and draft still describe this turn.
        for (let i = 0; i < 4; i++) {
            const before = draftRevision()
            recordOpenChat()
            const [draft, saved] = await Promise.all([checkpointChatDraft(), flushSaves()])
            if (!draft || !saved || !canYieldScreen()) return false
            if (draftRevision() === before && !hasUnsavedChanges()) return true
            if (draftRevision() === before && await flushSaves() && canYieldScreen() && draftRevision() === before) return true
        }
        return false
    })().catch(() => false).finally(() => { checkpoint = null })
    return checkpoint
}

async function publish(screen: ScreenKind | 'hidden', resume = false, networkOnline = false) {
    const run = ++sequence
    if (screen === 'other') {
        lastSent = 'other'
        visibleReady = false
        await report(screen, false, resume, networkOnline)
        return
    }
    const hidden = screen === 'hidden'
    if (!hidden && visibleReady && !resume && !networkOnline && !pendingNetworkOnline) {
        const { hasUnsavedChanges } = await import('../globalApi.svelte')
        if (!started || run !== sequence) return
        if (!hasUnsavedChanges()) {
            lastSent = screen
            return report(screen, true)
        }
    }
    visibleReady = false
    if (hidden) {
        lastSent = 'hidden'
        if (!screenRest.resting) void report('hidden', false)
    }
    const safe = await checkpointScreen()
    if (!started || run !== sequence) return
    if (hidden) {
        if (safe) await report('hidden', true)
        return
    }
    visibleReady = safe
    const reportedScreen = safe ? screen : 'other'
    lastSent = reportedScreen
    await report(reportedScreen, safe, resume, networkOnline)
}

function schedule() {
    if (timer) clearTimeout(timer)
    if (!started || document.visibilityState === 'hidden') return
    const screen = currentScreen()
    const st = syncStatusRef?.status ?? null
    const noPeers = st !== null && !st.activeDevice && !st.otherScreens
        && (st.peers?.length ?? 0) === 0 && (st.inboundDevices ?? 0) === 0 && (st.inbound?.length ?? 0) === 0
    const haltedQuiet = Boolean(st?.offlineHalted && !st.otherScreens && !st.syncing)
    const delay = (noPeers || haltedQuiet)
        ? QUIET_REPORT_MS
        : (screen === 'other' ? BUSY_REPORT_MS : RESTING_REPORT_MS)
    timer = setTimeout(() => {
        timer = null
        if (document.visibilityState === 'hidden') return
        void publish(currentScreen()).finally(schedule)
    }, delay)
}

let couldYield = false
function onMove() {
    if (!started) return
    // In a chat, finishing a generation or closing an editor can leave
    // currentScreen() at 'other'. Retry a pending handoff immediately.
    const wasSafe = couldYield
    couldYield = canYieldScreen()
    if (!wasSafe && couldYield && !screenRest.resting) {
        void import('./deviceSyncStatus.svelte').then(({ deviceSyncState, refreshDeviceSync }) => {
            if (started && deviceSyncState.status?.activeDevice) void refreshDeviceSync()
        })
    }
    if (document.visibilityState === 'hidden') {
        if (lastSent === 'hidden') void publish('hidden')
        return
    }
    const screen = currentScreen()
    if (screen === lastSent) return
    void publish(screen)
    schedule()
}

const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
        if (timer) clearTimeout(timer)
        timer = null
        void publish('hidden')
    } else {
        void publish(currentScreen(), true)
        schedule()
    }
}
const onPageHide = () => { void publish('hidden') }
// Coming back (an Android WebView resumes its paused timers; focus or
// pageshow may come without a visibility change): report at once instead of
// waiting for the next scheduled report.
const onBack = () => {
    if (!started) return
    if (document.visibilityState === 'hidden') { if (screenRest.resting) void publish('hidden'); return }
    void publish(currentScreen(), true)
    schedule()
}
const onOnline = () => {
    if (!started) return
    pendingNetworkOnline = true
    if (document.visibilityState === 'hidden') return
    void publish(currentScreen(), true, true)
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
    unsubscribers.push($effect.root(() => {
        $effect(() => {
            void popUpEditorStore.open
            void chatEditorOverlay.count
            queueMicrotask(onMove)
        })
    }))
    for (const store of [settingsOpen, SettingsMenuIndex, selectedCharID, loadedStore, loadingOverlayStore, alertStore, editingTurns, pendingAttachments, isAnyGenerating, preparingGenerations, ...overlays]) {
        unsubscribers.push((store as { subscribe: (fn: () => void) => () => void }).subscribe(safeSubscriber('screen-presence', () => queueMicrotask(onMove))))
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener(SCREEN_REST_EVENT, onBack)
    window.addEventListener('focus', onBack)
    window.addEventListener('pageshow', onBack)
    window.addEventListener('online', onOnline)
    if (document.visibilityState !== 'hidden') void publish(currentScreen(), true)
    schedule()
}

/** After logout the session has already been revoked. Avoid sending
 * visibilitychange/pagehide beacons with the discarded credentials. */
export function stopScreenPresence() {
    started = false
    sequence++
    visibleReady = false
    pendingNetworkOnline = false
    if (timer) clearTimeout(timer)
    timer = null
    for (const unsubscribe of unsubscribers.splice(0)) unsubscribe()
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onPageHide)
    window.removeEventListener(SCREEN_REST_EVENT, onBack)
    window.removeEventListener('focus', onBack)
    window.removeEventListener('pageshow', onBack)
    window.removeEventListener('online', onOnline)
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
