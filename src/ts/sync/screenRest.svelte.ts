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
    await flushSaves().catch(() => false)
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

/**
 * The home screen's "rest this device". Rests syncing; when another screen
 * uses this server right now, also offers to set this screen aside instead.
 */
export async function restThisDevice() {
    const { deviceSyncState, setSyncPaused } = await import('./deviceSyncStatus.svelte')
    const others = deviceSyncState.status?.otherScreens ?? 0
    if (others > 0) {
        const [{ alertConfirmMulti }, { language }] = await Promise.all([import('../alert'), import('../../lang')])
        const text = language.deviceSync
        const choice = await alertConfirmMulti(text.pauseChoiceTitle, [text.pauseSyncOnly, text.pauseScreen], text.pauseChoiceDetail(others))
        if (choice === 0) await setSyncPaused(true)
        else if (choice === 1) await restThisScreen()
        return
    }
    await setSyncPaused(true)
}

export async function useThisScreenAgain() {
    try { sessionStorage.removeItem(KEY) } catch { /* reload below still works */ }
    const { forageStorage } = await import('../globalApi.svelte')
    // Same as "keep using this tab": the reload boots holding the lock.
    await forageStorage.claimWriterLock().catch(() => false)
    location.reload()
}
