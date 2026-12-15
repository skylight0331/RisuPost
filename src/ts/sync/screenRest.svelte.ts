// "Rest this screen": when another screen uses the same server (a phone
// connected to this PC, say), this one stops saving, hands back the write
// lock and never reloads or takes the lock back on its own. It shows
// DeviceSyncPrompts' "resting" screen until the user picks "use again".
// Kept for this tab (sessionStorage), so a reload stays resting; a newly
// opened tab is in use as usual.
//
// No static import of globalApi: globalApi reads isScreenResting().

const KEY = 'risu-screen-resting'
export const SCREEN_REST_EVENT = 'risu-screen-rest'

export function isScreenResting(): boolean {
    try { return sessionStorage.getItem(KEY) === '1' } catch { return false }
}

export const screenRest = $state({ resting: typeof window !== 'undefined' && isScreenResting() })

export async function restThisScreen() {
    const { flushSaves, forageStorage } = await import('../globalApi.svelte')
    // What was typed so far reaches the server first.
    if (!await flushSaves().catch(() => false)) return
    try { sessionStorage.setItem(KEY, '1') } catch { /* then only until a reload */ }
    screenRest.resting = true
    window.dispatchEvent(new Event(SCREEN_REST_EVENT))
    try {
        const { NodeStorage } = await import('../storage/nodeStorage')
        await fetch('/api/session/release', {
            method: 'POST',
            headers: { 'risu-auth': await forageStorage.createAuth(), 'x-session-id': NodeStorage.currentSessionId() },
        })
    } catch { /* the lock moves with the other screen's next action anyway */ }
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

let switching = false
export async function followActivation(status: import('./deviceSyncStatus.svelte').SyncStatus) {
    if (!status.activeDevice || switching || screenRest.resting) return
    if (status.activeDevice.id === status.deviceId && status.activeScreen === screenId) return
    const { isAnyGenerating } = await import('../process/generationState')
    const { get } = await import('svelte/store')
    // Never suspend a running reply. Recheck on the next status poll.
    if (!get(isAnyGenerating) && !switching && !screenRest.resting) await restThisScreen()
}

export async function activateDevice() {
    if (switching) return
    switching = true
    try {
        const { syncApi, refreshDeviceSync } = await import('./deviceSyncStatus.svelte')
        const result = await syncApi('/api/sync/pause', { paused: false, activate: screenId })
        if (!result.ok) throw Error('Activation failed')
        if (screenRest.resting) {
            const { forageStorage } = await import('../globalApi.svelte')
            if (!await forageStorage.claimWriterLock()) throw Error('Writer lock unavailable')
            try { sessionStorage.removeItem(KEY) } catch { /* unavailable */ }
            location.reload()
        } else {
            await refreshDeviceSync()
            const [{ notifyInfo }, { language }] = await Promise.all([import('../alert'), import('../../lang')])
            notifyInfo(language.deviceSync.pauseDesc)
        }
    } catch (error) {
        const { alertError } = await import('../alert')
        alertError(String(error))
    } finally {
        switching = false
    }
}
