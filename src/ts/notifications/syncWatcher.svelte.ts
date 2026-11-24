// Device sync notices, derived from the shared status reader
// (sync/deviceSyncStatus.svelte.ts, read only).
import { language } from '../../lang'
import { notify } from './center.svelte'
import { diffSyncStatus, emptySyncMemory, sanitizeSyncMemory, type SyncEvent, type SyncWatchMemory } from './syncDiff'

const MEMORY_KEY = 'risupost-notifications-sync-v1'
const DEVICE_SYNC_PAGE = 30

function readMemory(): SyncWatchMemory {
    try { return sanitizeSyncMemory(JSON.parse(localStorage.getItem(MEMORY_KEY) ?? 'null')) } catch { return emptySyncMemory() }
}
function writeMemory(memory: SyncWatchMemory): void {
    try { localStorage.setItem(MEMORY_KEY, JSON.stringify(memory)) } catch { /* in memory only */ }
}

export function syncEventNotice(event: SyncEvent) {
    const t = language.notifications
    const settings = { type: 'settings' as const, page: DEVICE_SYNC_PAGE }
    switch (event.type) {
        case 'question':
            return { kind: 'sync' as const, event: 'sync.question', level: 'warning' as const, title: t.syncQuestionTitle, body: t.syncQuestionBody(event.peerName, event.conflicts), target: { type: 'syncQuestion' as const, signature: event.signature }, mergeKey: `sync.question:${event.signature}`, mergeWindowMs: 24 * 3600_000 }
        case 'applied':
            return { kind: 'sync' as const, event: 'sync.applied', level: 'info' as const, title: t.syncAppliedTitle, body: t.syncAppliedBody(event.peerName, event.items, event.removed, event.files), target: settings, meta: { items: event.items, removed: event.removed, files: event.files }, mergeKey: `sync.applied:${event.peerId}`, sumMeta: ['items', 'removed', 'files'], mergeBody: (m: Record<string, unknown>) => t.syncAppliedBody(event.peerName, Number(m.items) || 0, Number(m.removed) || 0, Number(m.files) || 0) }
        case 'chatCopies':
            return { kind: 'sync' as const, event: 'sync.chatCopies', level: 'warning' as const, title: t.syncCopiesTitle, body: t.syncCopiesBody(event.peerName, event.count), target: settings, meta: { count: event.count }, mergeKey: `sync.chatCopies:${event.peerId}`, sumMeta: ['count'], mergeBody: (m: Record<string, unknown>) => t.syncCopiesBody(event.peerName, Number(m.count) || 0) }
        case 'failing':
            return { kind: 'sync' as const, event: 'sync.failing', level: 'error' as const, title: t.syncFailingTitle, body: t.syncFailingBody(event.peerName, event.error), target: settings, mergeKey: `sync.failing:${event.peerId}`, mergeWindowMs: 3600_000 }
        case 'recovered':
            return { kind: 'sync' as const, event: 'sync.recovered', level: 'success' as const, title: t.syncRecoveredTitle, body: t.syncRecoveredBody(event.peerName), target: settings }
        case 'paused':
            return { kind: 'sync' as const, event: 'sync.paused', level: 'info' as const, title: t.syncPausedTitle, body: t.syncPausedBody, target: settings, mergeKey: 'sync.rest' }
        case 'resumed':
            return { kind: 'sync' as const, event: 'sync.resumed', level: 'info' as const, title: t.syncResumedTitle, body: t.syncResumedBody, target: settings, mergeKey: 'sync.rest' }
    }
}

let started = false

export async function startSyncWatcher(): Promise<void> {
    if (started || typeof window === 'undefined') return
    started = true
    try {
        const { deviceSyncState } = await import('../sync/deviceSyncStatus.svelte')
        let memory = readMemory()
        $effect.root(() => {
            $effect(() => {
                const status = deviceSyncState.status
                const unreachable = deviceSyncState.unreachable
                // Read the nested fields this depends on, then diff a snapshot.
                const snapshot = status ? $state.snapshot(status) : null
                void unreachable
                try {
                    const result = diffSyncStatus(memory, snapshot as typeof status, unreachable, Date.now())
                    memory = result.memory
                    if (snapshot) writeMemory(memory)
                    for (const event of result.events) {
                        // The question dialog opens on its own; its row is for later.
                        notify(syncEventNotice(event), { toast: event.type !== 'question' })
                    }
                } catch (error) {
                    console.warn('[notifications] sync diff failed', error)
                }
            })
        })
    } catch (error) {
        started = false
        console.warn('[notifications] sync watcher failed to start', error)
    }
}
