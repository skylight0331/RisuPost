// Turns successive device-sync status reads into notification events. Pure:
// the watcher feeds each poll result plus the memory from the previous one
// and gets back events and the next memory (kept in localStorage so a reload
// caused by the sync itself does not repeat or lose an event).
import type { SyncStatus } from '../sync/deviceSyncStatus.svelte'

export type SyncEvent =
    | { type: 'question', signature: string, peerName: string, conflicts: number, incoming: boolean }
    | { type: 'applied', peerId: string, peerName: string, items: number, removed: number, files: number }
    | { type: 'chatCopies', peerId: string, peerName: string, count: number }
    | { type: 'failing', peerId: string, peerName: string, error: string }
    | { type: 'recovered', peerId: string, peerName: string }
    | { type: 'paused' }
    | { type: 'resumed' }

export interface SyncWatchMemory {
    initialized: boolean
    /** Question signatures already announced. */
    questions: string[]
    /** Last seen lastSyncAt per peer. */
    syncedAt: Record<string, number>
    /** Error streak per peer: when it started and whether it was announced. */
    failing: Record<string, { since: number, notified: boolean }>
    paused: boolean
}

/** A peer must stay in error this long before it is announced. */
export const SYNC_FAILING_AFTER_MS = 2 * 60_000

export function emptySyncMemory(): SyncWatchMemory {
    return { initialized: false, questions: [], syncedAt: {}, failing: {}, paused: false }
}

export function sanitizeSyncMemory(raw: unknown): SyncWatchMemory {
    const out = emptySyncMemory()
    if (!raw || typeof raw !== 'object') return out
    const r = raw as Record<string, unknown>
    out.initialized = r.initialized === true
    if (Array.isArray(r.questions)) out.questions = r.questions.filter((q): q is string => typeof q === 'string').slice(-50)
    if (r.syncedAt && typeof r.syncedAt === 'object') {
        for (const [k, v] of Object.entries(r.syncedAt as Record<string, unknown>)) if (typeof v === 'number') out.syncedAt[k] = v
    }
    if (r.failing && typeof r.failing === 'object') {
        for (const [k, v] of Object.entries(r.failing as Record<string, unknown>)) {
            const f = v as { since?: unknown, notified?: unknown }
            if (f && typeof f.since === 'number') out.failing[k] = { since: f.since, notified: f.notified === true }
        }
    }
    out.paused = r.paused === true
    return out
}

function num(v: unknown): number {
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0
}

// lastReport carries more than SyncPeer declares (server/node/sync summarize()):
// pulled, removedHere, files.pulled and the conflict list. Read defensively,
// since another server (the Rust one) may report fewer fields.
function reportCounts(report: unknown): { items: number, removed: number, files: number, copies: number } {
    const r = (report ?? {}) as Record<string, unknown>
    const files = (r.files ?? {}) as Record<string, unknown>
    const conflicts = Array.isArray(r.conflicts) ? r.conflicts : []
    const copies = conflicts.filter(c => (c as { kind?: unknown })?.kind === 'chat-copy-kept').length
    // Other devices' "what I had open" rows are not news (rowsPulled, 0.6.0).
    return { items: Math.max(0, num(r.pulled) - num(r.rowsPulled)), removed: num(r.removedHere), files: num(files.pulled), copies }
}

export function diffSyncStatus(
    memory: SyncWatchMemory,
    status: SyncStatus | null,
    unreachable: boolean,
    now: number,
): { memory: SyncWatchMemory, events: SyncEvent[] } {
    if (!status) return { memory, events: [] }
    const events: SyncEvent[] = []
    const first = !memory.initialized
    const next: SyncWatchMemory = {
        initialized: true,
        questions: memory.questions.slice(),
        syncedAt: { ...memory.syncedAt },
        failing: {},
        paused: !!status.paused,
    }

    // Resting on/off. The first read only records the state.
    if (!first && next.paused !== memory.paused) events.push({ type: next.paused ? 'paused' : 'resumed' })

    // Questions waiting for this device. Announced once per signature, also on
    // the first read (a question that appeared while the page was closed).
    const open = (status.questions ?? []).filter(q => !q.answered)
    for (const q of open) {
        if (!q.signature || next.questions.includes(q.signature)) continue
        next.questions.push(q.signature)
        events.push({ type: 'question', signature: q.signature, peerName: q.peerName || '', conflicts: q.conflictsTotal ?? 0, incoming: q.role === 'incoming' })
    }
    // Forget answered ones, but keep a short tail so a flicker does not repeat.
    const openSignatures = new Set(open.map(q => q.signature))
    next.questions = next.questions.filter(s => openSignatures.has(s)).concat(
        next.questions.filter(s => !openSignatures.has(s)).slice(-20),
    ).slice(-50)

    for (const peer of status.peers ?? []) {
        const at = typeof peer.lastSyncAt === 'number' ? peer.lastSyncAt : 0
        const before = memory.syncedAt[peer.id]
        if (at) next.syncedAt[peer.id] = at
        // A finished sync since the last read (the very first read is only the baseline).
        if (at && before !== undefined && at > before) {
            const counts = reportCounts(peer.lastReport)
            if (counts.items > 0 || counts.removed > 0 || counts.files > 0) {
                events.push({ type: 'applied', peerId: peer.id, peerName: peer.name || '', items: counts.items, removed: counts.removed, files: counts.files })
            }
            if (counts.copies > 0) events.push({ type: 'chatCopies', peerId: peer.id, peerName: peer.name || '', count: counts.copies })
        }

        // Connection failures that keep going. A device that is simply off
        // reads 'offline' and is not a failure.
        const prev = memory.failing[peer.id]
        if (peer.state === 'error' && !unreachable) {
            const streak = prev ?? { since: now, notified: false }
            if (!streak.notified && now - streak.since >= SYNC_FAILING_AFTER_MS) {
                events.push({ type: 'failing', peerId: peer.id, peerName: peer.name || '', error: String(peer.lastError ?? '') })
                next.failing[peer.id] = { since: streak.since, notified: true }
            } else {
                next.failing[peer.id] = streak
            }
        } else if (prev && unreachable) {
            // Our own server did not answer: keep the streak as it was.
            next.failing[peer.id] = prev
        } else if (prev?.notified && peer.state === 'idle') {
            events.push({ type: 'recovered', peerId: peer.id, peerName: peer.name || '' })
        }
    }
    return { memory: next, events }
}
