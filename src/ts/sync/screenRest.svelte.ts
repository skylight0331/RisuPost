// "Rest this screen": when another screen uses the same server (a phone
// connected to this PC, say), this one stops saving, hands back the write
// lock and never reloads or takes the lock back on its own. It shows
// DeviceSyncPrompts' "resting" screen until the user picks "use again".
// Kept for this tab (sessionStorage), so a reload stays resting; a newly
// opened tab is in use as usual.
//
// No static import of globalApi: globalApi reads isScreenResting().

import { writable } from 'svelte/store'
import { deviceRole } from './connectionMode'
import type { SyncStatus } from './deviceSyncStatus.svelte'
import type { DraftOffer } from './handoffDraft'

const KEY = 'risu-screen-resting'
export const SCREEN_REST_EVENT = 'risu-screen-rest'
export const editingTurns = writable(0)
export const pendingAttachments = writable(0)

export function isScreenResting(): boolean {
    try { return sessionStorage.getItem(KEY) === '1' } catch { return false }
}

type Ticket = NonNullable<SyncStatus['activeDevice']>
type Destination = { deviceId: string, chaId: string, chatId: string }
type SwitchIssue = 'handoffOffline' | 'handoffWaiting' | 'handoffNewer' | 'handoffError' | 'handoffQuestion'
export const screenRest = $state({
    resting: typeof window !== 'undefined' && isScreenResting(),
    // Browsing an inactive copy never hands it a writer lock.
    browsing: false,
    draft: '' as '' | 'sending' | 'offered' | 'failed',
    switching: false, canOpenLocal: false, issue: null as SwitchIssue | null,
    ticket: null as Ticket | null, target: null as Destination | null,
})

let releasing: Promise<boolean> | undefined
let activationAbort: AbortController | null = null

export function cancelActivation() {
    if (!screenRest.switching) return
    activationAbort?.abort()
    activationAbort = null
    screenRest.switching = false
    screenRest.canOpenLocal = false
    screenRest.ticket = null
    screenRest.target = null
    screenRest.issue = null
}

async function release(offer?: () => DraftOffer | undefined) {
    const [{ checkpointScreen }, { forageStorage }, { NodeStorage }] = await Promise.all([
        import('./screenPresence.svelte'), import('../globalApi.svelte'), import('../storage/nodeStorage'),
    ])
    if (!await checkpointScreen()) return false
    // Recheck the selected chat, recipient and exact text after the last write.
    const draft = offer?.()
    if (offer && !draft) return false
    screenRest.draft = draft ? 'sending' : ''
    try { sessionStorage.setItem(KEY, '1') } catch { /* only until a reload */ }
    screenRest.resting = true
    // Announce readiness after the optional offer has reached this server.
    if (!draft) window.dispatchEvent(new Event(SCREEN_REST_EVENT))
    try {
        const headers: Record<string, string> = { 'risu-auth': await forageStorage.createAuth(), 'x-session-id': NodeStorage.currentSessionId() }
        if (draft) {
            headers['x-risu-handoff-draft'] = '1'
            headers['content-type'] = 'application/json'
        }
        const ctrl = new AbortController()
        const timeout = setTimeout(() => ctrl.abort(), 10_000)
        try {
            const res = await fetch('/api/session/release', {
                method: 'POST', headers, signal: ctrl.signal, body: draft ? JSON.stringify(draft) : undefined,
            })
            if (draft) screenRest.draft = res.ok && (await res.json()).offered ? 'offered' : 'failed'
        } finally {
            clearTimeout(timeout)
        }
    } catch {
        if (draft) screenRest.draft = 'failed'
    } finally {
        if (draft) window.dispatchEvent(new Event(SCREEN_REST_EVENT))
    }
    return true
}

export async function restThisScreen(quiet = false, offer?: () => DraftOffer | undefined) {
    if (screenRest.resting) return true
    if (offer && releasing) return false
    releasing ??= release(offer).catch(() => false).finally(() => { releasing = undefined })
    const ok = await releasing
    if (!ok && !quiet) {
        const [{ notifyWarning }, { language }] = await Promise.all([import('../alert'), import('../../lang')])
        notifyWarning(language.deviceSync.handoffUnsaved)
    }
    return ok
}

const screenId = (() => {
    const id = globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)
    try {
        const key = 'risupost-activation-screen'
        const stored = sessionStorage.getItem(key)
        if (stored) return stored
        sessionStorage.setItem(key, id)
    } catch { /* unavailable */ }
    return id
})()

export function getActivationScreenId(): string {
    return screenId
}

export function currentRole(status: SyncStatus | null, unreachable = false) {
    return deviceRole(status, screenId, screenRest.resting, unreachable)
}

export function browseInactive() {
    if (!screenRest.resting || screenRest.switching) return
    screenRest.browsing = true
    screenRest.issue = null
    screenRest.ticket = null
    screenRest.target = null
}

export async function followActivation(status: SyncStatus) {
    if (!status.activeDevice || screenRest.switching || screenRest.resting) return
    if (currentRole(status) !== 'inactive') return
    // The next status wake retries after a generation, open editor or failed save.
    await restThisScreen(true)
}

export function switchResult(status: SyncStatus, ticket: Ticket, owner: string): SwitchIssue | 'ready' | 'pending' {
    if (!status.activeDevice || status.activeDevice.counter < ticket.counter) return 'pending'
    if (status.activeDevice.id !== ticket.id || status.activeScreen !== owner || status.activeDevice.counter !== ticket.counter) return 'handoffNewer'
    if (status.questions?.some(q => !q.answered)) return 'handoffQuestion'
    if (status.canSync === false) return 'pending'
    if (!ticket.from || status.handoffReady === true) return 'ready'
    return 'pending'
}

async function openHere(status: SyncStatus, useLocal = false) {
    const [{ forageStorage }, { suppressUnloadPrompt }, { rememberDestination }] = await Promise.all([
        import('../globalApi.svelte'), import('../../preload'), import('./continueElsewhere.svelte'),
    ])
    if (!await forageStorage.claimWriterLock()) throw Error('Writer lock unavailable')
    // Resolve by stable ids against the newly loaded list, never by a
    // pre-merge array position. A deleted destination falls back to home.
    const dest = screenRest.target
    const source = status.activeDevice?.from
    const last = source ? status.devices?.[source] : null
    if (dest) rememberDestination(dest)
    else if (!useLocal && last?.chaId && last.chatId) rememberDestination({ chaId: last.chaId, chatId: last.chatId })
    try {
        sessionStorage.removeItem(KEY)
        sessionStorage.setItem('risu-sync-reload', '1')
    } catch { /* unavailable */ }
    suppressUnloadPrompt()
    location.reload()
}

/** Do not take the write lock or load a stale copy on an unanswered switch.
 * Retrying after a conflict keeps the same ticket and its completed work. */
export async function activateDevice(target?: Destination, localOnly = false) {
    if (screenRest.switching) return
    if (screenRest.browsing) {
        // While browsing an inactive copy, changes aren't persisted anyway;
        // only block if a blocking overlay or active generation is running so
        // the user can activate from any Settings page (e.g. ConnectionSettings).
        const [{ get }, { loadedStore, loadingOverlayStore }, { isAnyGenerating, preparingGenerations }, { alertConfirm, notifyWarning }, { language }] = await Promise.all([
            import('svelte/store'), import('../stores.svelte'), import('../process/generationState'), import('../alert'), import('../../lang'),
        ])
        const canLeavePreview = get(loadedStore) && !get(loadingOverlayStore).active
            && !get(isAnyGenerating) && !get(preparingGenerations).size
        if (!canLeavePreview) { notifyWarning(language.deviceSync.handoffUnsaved); return }
        if (!await alertConfirm(language.deviceSync.discardPreview) || screenRest.switching) return
        screenRest.browsing = false
    }
    screenRest.switching = true
    screenRest.canOpenLocal = false
    screenRest.issue = null
    screenRest.target = target ?? null
    const ctrl = activationAbort = new AbortController()
    const localOfferTimer = setTimeout(() => {
        if (activationAbort === ctrl && screenRest.switching) screenRest.canOpenLocal = true
    }, 3_000)
    let opening = false
    try {
        const { syncApi, refreshDeviceSync, deviceSyncState, waitForSyncStatusUpdate } = await import('./deviceSyncStatus.svelte')
        if (!await restThisScreen()) return
        if (ctrl.signal.aborted) return
        let ticket = screenRest.ticket
        if (!ticket || target || localOnly) {
            const result = await syncApi('/api/sync/pause', {
                paused: false, activate: screenId, awaitSync: !localOnly, from: screenRest.target?.deviceId,
                // Changing tabs on the very same server must not implicitly
                // restart an intentionally paused second database.
                keepPaused: !screenRest.target,
            }, 'POST', ctrl.signal)
            if (ctrl.signal.aborted) return
            if (!result.ok) throw Error('Activation failed')
            ticket = result.data.activeDevice
            if (!ticket && localOnly) {
                const status = await refreshDeviceSync()
                if (ctrl.signal.aborted) return
                if (!status) throw Error('No local status')
                await openHere(status, true)
                opening = true
                return
            }
            if (!ticket?.id) throw Error('Activation not confirmed')
            screenRest.ticket = ticket
        }
        const started = performance.now()
        let delay = 75
        while (!ctrl.signal.aborted) {
            const status = await refreshDeviceSync()
            if (ctrl.signal.aborted) return
            if (!status || deviceSyncState.unreachable) throw Error('Device server unavailable')
            const outcome = switchResult(status, ticket, screenId)
            if (outcome === 'ready') {
                await openHere(status, localOnly)
                opening = true
                return
            }
            if (outcome !== 'pending') {
                screenRest.issue = outcome
                if (outcome === 'handoffNewer') {
                    screenRest.ticket = null
                    screenRest.target = null
                }
                return
            }
            if (performance.now() - started > (status.progress ? 120_000 : 12_000)) {
                const peer = status.peers.find(p => p.id === ticket.from)
                screenRest.issue = peer?.state === 'offline' || peer?.state === 'paused' ? 'handoffOffline' : 'handoffWaiting'
                // A retry should also reprobe a previously unreachable peer.
                screenRest.ticket = null
                screenRest.target = null
                return
            }
            await waitForSyncStatusUpdate(delay, ctrl.signal)
            delay = Math.min(Math.round(delay * 1.6), 700)
        }
    } catch {
        if (!ctrl.signal.aborted) {
            screenRest.issue = 'handoffError'
            screenRest.ticket = null
            screenRest.target = null
        }
    } finally {
        clearTimeout(localOfferTimer)
        if (activationAbort === ctrl) {
            activationAbort = null
            if (!opening) {
                screenRest.switching = false
                screenRest.canOpenLocal = false
            }
        }
    }
}
