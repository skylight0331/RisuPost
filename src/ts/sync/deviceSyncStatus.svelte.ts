import { standaloneWeb } from '../web/standalone'
// One shared reader of /api/sync/status for the whole page: the sidebar icon,
// the device sync settings page and the "changes arrived" handling in
// globalApi all read from here instead of polling on their own.
import { dataEpoch } from './dataEpoch'
import { forageStorage } from "../globalApi.svelte"

// Where a device's screens are (automatic sync): ready = every screen on the
// home or sync screen, busy = one is elsewhere (a chat...), none = no screen open.
export type ScreenState = 'ready' | 'busy' | 'none'

export type SyncPeer = {
    id: string, name: string, url: string, urls?: string[],
    // paused: that device rests. waiting: a question about it waits for an answer.
    // standby: automatic sync waits until both devices are on home or sync (screens).
    state: 'idle' | 'offline' | 'error' | 'paused' | 'waiting' | 'standby',
    pendingFirstSync?: 'adopt-remote' | 'adopt-local' | 'merge-local' | 'merge-remote' | null,
    screens?: { here: ScreenState, there: ScreenState },
    lastSyncAt?: number, lastError?: string | null,
    lastReport?: { conflictCount: number, diverged: number, pulled?: number, rowsPulled?: number, skipped?: string[] },
}

export type SyncStatus = {
    deviceId?: string,
    activeDevice?: { id: string, counter: number, from?: string } | null,
    eventRevision?: number,
    handoffReady?: boolean,
    draftTransfer?: number,
    incomingDraft?: import('./handoffDraft').DraftNotice,
    canSync?: boolean,
    activeScreen?: string | null,
    name: string,
    syncing?: boolean,
    offlineHalted?: boolean,
    peers: SyncPeer[],
    // Newer servers only; absent fields hide the features that need them.
    dataEpoch?: number,
    // Other devices' "what I had open" rows, kept apart from the database
    // (a change to them alone reloads nothing), and a count of their changes.
    devices?: Record<string, { chaId?: string, chatId?: string, at?: number, name?: string } | null>,
    devicesEpoch?: number,
    undo?: { available: boolean, at: number | null },
    passwordSet?: boolean,
    progress?: SyncProgress | null,
    // Devices that paired with this one and sync from their side.
    inboundDevices?: number,
    inbound?: { id: string, name: string, pairedAt?: number, lastSeenAt: number | null, paused?: boolean,
        // That device waits for both devices' screens (from this side: here, there).
        standby?: { here: ScreenState, there: ScreenState } | null }[],
    // Ask before applying (server/node/sync/decide.cjs) and resting.
    ask?: boolean,
    // auto (0.6.0 default) or ask; absent on older servers (read ask).
    mode?: 'auto' | 'ask',
    relay?: boolean,
    screen?: ScreenState,
    paused?: { at: number } | null,
    otherScreens?: number,
    questions?: SyncQuestion[],
}

export type SyncQuestionSide = { at: number | null, deleted: boolean, messages?: number, last?: string }
export type SyncQuestionItem = {
    id: string, kind: string, name: string, parent?: string,
    local: SyncQuestionSide, remote: SyncQuestionSide,
    // Which sides the user may pick for this item; empty: decided by the rules.
    choices: ('local' | 'remote' | 'both')[],
}
export type SyncChoice = 'merge-local' | 'merge-remote' | 'merge-recent' | 'take-remote' | 'take-local' | 'later'
// Which device was used more recently, in this device's clock; winner null: cannot tell.
export type SyncRecent = { local: number | null, remote: number | null, offset: number, winner: 'local' | 'remote' | null, reason: 'missing' | 'close' | null }
export type SyncQuestion = {
    role: 'outgoing' | 'incoming', peerId: string, peerName: string, signature: string,
    counts: { local: number, remote: number, both: number },
    kinds: { local: Record<string, number>, remote: Record<string, number>, both: Record<string, number> },
    discard: { local: number, remote: number },
    conflicts: SyncQuestionItem[], conflictsTotal: number,
    createdAt?: number,
    recent?: SyncRecent,
    snoozed: boolean, answered: SyncChoice | null, peerPaused: boolean,
}

export type SyncProgress = {
    peerId: string,
    phase: 'files' | 'compare' | 'transfer' | 'apply',
    done: number, total: number, percent: number,
    unit?: 'bytes' | 'items',
    files?: { done: number, total: number },
}

// paused: this device rests. question: a question waits for this device's answer.
// standby: automatic sync waits for both devices to be on the home or sync screen.
export type SyncSummary = 'none' | 'synced' | 'syncing' | 'offline' | 'problem' | 'paused' | 'question' | 'standby'

/** Fired on window when a sync changed this device's data after this page loaded. */
export { SYNC_DATA_ARRIVED_EVENT } from './dataEpoch'

export const webSession = $state({ personal: false })
const POLL_MS = 10_000
const IDLE_POLL_MS = 60_000
const QUESTION_POLL_MS = 3_000

export const deviceSyncState = $state<{ status: SyncStatus | null, unreachable: boolean }>({
    status: null,
    unreachable: false,
})

let timer: ReturnType<typeof setInterval> | null = null
let inFlight: Promise<SyncStatus | null> | null = null
let unsupported = false
const statusWaiters = new Set<() => void>()

function notifyStatusWaiters() {
    for (const resolve of Array.from(statusWaiters)) {
        statusWaiters.delete(resolve)
        resolve()
    }
}

/** Resolves as soon as a fresh `/api/sync/status` arrives, or after `timeoutMs`, or on abort. */
export function waitForSyncStatusUpdate(timeoutMs: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.resolve()
    return new Promise<void>((resolve) => {
        const done = () => {
            clearTimeout(t)
            statusWaiters.delete(done)
            signal?.removeEventListener('abort', done)
            resolve()
        }
        const t = setTimeout(done, timeoutMs)
        statusWaiters.add(done)
        signal?.addEventListener('abort', done, { once: true })
    })
}

export async function syncApi(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST', signal?: AbortSignal) {
    const buildHeaders = async (forceRefresh = false) => {
        const headers: Record<string, string> = { 'risu-auth': await forageStorage.createAuth(forceRefresh) }
        // Lets the server count the screens using it (the status' otherScreens).
        try {
            const { NodeStorage } = await import('../storage/nodeStorage')
            headers['x-session-id'] = NodeStorage.currentSessionId()
        } catch { /* not counted */ }
        if (path === '/api/sync/status') {
            headers['x-risu-handoff-draft'] = '1'
            try {
                const { getActivationScreenId, isScreenResting } = await import('./screenRest.svelte')
                if (!isScreenResting()) {
                    headers['x-activation-screen'] = getActivationScreenId()
                }
            } catch { /* fallback to server default */ }
        }
        if (body !== undefined) headers['content-type'] = 'application/json'
        return headers
    }
    const encodedBody = body === undefined ? undefined : JSON.stringify(body)
    let res = await fetch(path, { method, headers: await buildHeaders(false), signal, body: encodedBody })
    if ((res.status === 401 || res.status === 400) && !signal?.aborted) {
        const errBody = await res.clone().json().catch(() => null)
        if (['No auth header', 'Invalid Signature', 'Token Expired'].includes(errBody?.error)) {
            res = await fetch(path, { method, headers: await buildHeaders(true), signal, body: encodedBody })
        }
    }
    if (path === '/api/sync/status' && res.ok) webSession.personal = res.headers?.get?.('x-risupost-web') === '1'
    const data = await res.json().catch(() => ({}))
    return { ok: res.ok, status: res.status, data }
}

export function refreshDeviceSync(): Promise<SyncStatus | null> {
    if (standaloneWeb) return Promise.resolve(null)
    if (inFlight) return inFlight
    inFlight = (async () => {
        try {
            const result = await syncApi('/api/sync/status')
            if (result.status === 404) {
                // No sync on this server (web build or an older server).
                unsupported = true
                stopDeviceSyncPolling()
                return null
            }
            if (!result.ok) {
                deviceSyncState.unreachable = true
                return deviceSyncState.status
            }
            const status = result.data as SyncStatus
            status.peers = Array.isArray(status.peers) ? status.peers : []
            deviceSyncState.status = status
            watchStatus(status)
            if (status.activeDevice) void import('./screenRest.svelte').then(m => m.followActivation(status)).catch(console.error)
            deviceSyncState.unreachable = false
            dataEpoch.observe(status.dataEpoch)
            notifyStatusWaiters()
            return status
        } catch {
            deviceSyncState.unreachable = true
            return deviceSyncState.status
        } finally {
            inFlight = null
        }
    })()
    return inFlight
}

// Keep one cancellable long poll for a *paired, visible* screen. The regular
// status timer is a fallback for old servers, network loss and blocked polls.
let watch: AbortController | undefined

function stopWatch() {
    watch?.abort()
    watch = undefined
}

function watchStatus(status: SyncStatus) {
    // Keep the event long-poll open even when `offlineHalted` is true: a single
    // parked HTTP wait costs zero CPU and lets manual/inbound/network resume
    // wake the UI immediately.
    if (!timer || document.visibilityState === 'hidden' || typeof status.eventRevision !== 'number'
        || (!status.activeDevice && !status.otherScreens && !connectedDeviceCount(status))) {
        stopWatch()
        return
    }
    if (watch) return
    const controller = watch = new AbortController()
    const signal = controller.signal
    void (async () => {
        let last = status.eventRevision
        while (!signal.aborted) {
            const start = performance.now()
            const res = await syncApi('/api/sync/events/' + last, undefined, 'GET', signal)
            if (!res.ok || typeof res.data?.revision !== 'number' || signal.aborted) return
            if (last === res.data.revision) {
                if (performance.now() - start < 1_000) return
                continue
            }
            // An in-flight GET might describe the snapshot *before* this
            // wake. Re-read after it, without consuming an unseen event.
            if (inFlight) await inFlight
            if (signal.aborted) return
            const next = await refreshDeviceSync()
            if (typeof next?.eventRevision !== 'number' || deviceSyncState.unreachable) return
            last = next.eventRevision
        }
    })().catch(() => { /* normal during navigation or network changes */ })
        .finally(() => { if (watch === controller) watch = undefined })
}

const onVisibility = () => {
    if (document.visibilityState === 'visible') void refreshDeviceSync()
    else stopWatch()
}

/** Idempotent. Polling pauses while the page is hidden. */
export function startDeviceSyncPolling() {
    if (standaloneWeb) return
    if (timer || unsupported || typeof window === 'undefined') return
    void import('./continueElsewhere.svelte').then(m => m.startContinueTracking()).catch(() => {})
    void import('./screenPresence.svelte').then(m => m.startScreenPresence()).catch(() => {})
    void refreshDeviceSync()
    let lastPoll = 0
    timer = setInterval(() => {
        if (document.visibilityState === 'hidden') return
        const st = deviceSyncState.status
        const hasOpenQuestions = openQuestions(st).length > 0
        // While a question is open, an answer given on the other device
        // closes it here within seconds.
        if (hasOpenQuestions) {
            lastPoll = Date.now()
            void refreshDeviceSync()
            return
        }
        // When the long-poll event channel is live, offline-halted, or unpaired,
        // fall back to a low-frequency 60s health check instead of 10s polling.
        const unpaired = st !== null && !st.activeDevice && !st.otherScreens && connectedDeviceCount(st) === 0
        const haltedQuiet = Boolean(st?.offlineHalted && !st.otherScreens && !st.syncing)
        if (haltedQuiet && watch) return
        const interval = (watch || unpaired || haltedQuiet) ? IDLE_POLL_MS : POLL_MS
        if (Date.now() - lastPoll < interval) return
        lastPoll = Date.now()
        void refreshDeviceSync()
    }, QUESTION_POLL_MS)
    document.addEventListener('visibilitychange', onVisibility)
}

export function stopDeviceSyncPolling() {
    if (timer) clearInterval(timer)
    timer = null
    stopWatch()
    document.removeEventListener('visibilitychange', onVisibility)
}

// The question dialog (DeviceSyncPrompts) opens on its own for a question not
// put off with "later"; the badges open it for any question by its signature.
export const syncPrompt = $state<{ forced: string | null }>({ forced: null })

export function openSyncQuestion(signature?: string) {
    syncPrompt.forced = signature ?? openQuestions(deviceSyncState.status)[0]?.signature ?? null
}

/** Questions waiting for this device's answer (not answered here yet). */
export function openQuestions(status: SyncStatus | null): SyncQuestion[] {
    return (status?.questions ?? []).filter(question => !question.answered)
}

export function summarizeDeviceSync(status: SyncStatus | null, unreachable: boolean): SyncSummary {
    if (!status) return 'none'
    if (status.paused) return 'paused'
    if (!unreachable && openQuestions(status).length > 0) return 'question'
    if (status.peers.length === 0) {
        // A hub only answers; the devices that paired with it do the syncing.
        if (!status.inboundDevices) return 'none'
        if (unreachable) return 'offline'
        return status.inbound?.some(device => device.standby) ? 'standby' : 'synced'
    }
    if (unreachable) return 'offline'
    if (status.peers.some(peer => peer.state === 'error' || peer.lastReport?.conflictCount || peer.lastReport?.diverged || peer.lastReport?.skipped?.length)) return 'problem'
    // Retries against unreachable devices also count as syncing; they stay offline.
    if (status.peers.every(peer => peer.state === 'offline' || peer.state === 'paused')) return 'offline'
    if (status.syncing) return 'syncing'
    if (status.peers.some(peer => peer.state === 'standby') || status.inbound?.some(device => device.standby)) return 'standby'
    if (status.peers.some(peer => peer.state !== 'offline' && !peer.lastSyncAt)) return 'syncing'
    return 'synced'
}

/**
 * Why automatic sync waits, for the first device it waits on: the other
 * device (there) or a screen of this one (here) is busy or not open.
 */
export function standbyReason(status: SyncStatus | null): { peerName: string, side: 'here' | 'there', why: 'busy' | 'none' } | null {
    const peer = status?.peers.find(p => p.state === 'standby')
    const inbound = peer ? undefined : status?.inbound?.find(device => device.standby)
    if (!peer && !inbound) return null
    const peerName = peer ? (peer.name || peer.url) : (inbound!.name || inbound!.id)
    const screens = (peer ? peer.screens : inbound!.standby) ?? { here: 'ready', there: 'busy' }
    if (screens.there !== 'ready') return { peerName, side: 'there', why: screens.there === 'none' ? 'none' : 'busy' }
    return { peerName, side: 'here', why: screens.here === 'none' ? 'none' : 'busy' }
}

/** Devices this one syncs with, either direction, counted once. */
export function connectedDeviceCount(status: SyncStatus | null): number {
    if (!status) return 0
    if (!status.inbound) return status.peers.length + (status.inboundDevices ?? 0)
    const ids = new Set(status.peers.map(peer => peer.id))
    for (const device of status.inbound) ids.add(device.id)
    return ids.size
}

export function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`
    const units = ['KB', 'MB', 'GB', 'TB']
    let value = bytes / 1024
    let unit = 0
    while (value >= 1024 && unit < units.length - 1) {
        value /= 1024
        unit++
    }
    return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`
}
