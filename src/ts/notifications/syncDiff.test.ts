import { describe, expect, it } from 'vitest'
import type { SyncStatus } from '../sync/deviceSyncStatus.svelte'
import { diffSyncStatus, emptySyncMemory, sanitizeSyncMemory, SYNC_FAILING_AFTER_MS } from './syncDiff'

const status = (over: Partial<SyncStatus> = {}): SyncStatus => ({ name: 'here', peers: [], ...over })
const peer = (over: Record<string, unknown> = {}) => ({ id: 'p1', name: 'Phone', url: 'http://x', state: 'idle', ...over }) as SyncStatus['peers'][number]

describe('diffSyncStatus', () => {
    it('the first read is only the baseline', () => {
        const { events, memory } = diffSyncStatus(emptySyncMemory(), status({ peers: [peer({ lastSyncAt: 10, lastReport: { pulled: 3 } })] }), false, 0)
        expect(events).toEqual([])
        expect(memory.initialized).toBe(true)
        expect(memory.syncedAt.p1).toBe(10)
    })

    it('reports applied changes and chat copies from a new sync', () => {
        let m = diffSyncStatus(emptySyncMemory(), status({ peers: [peer({ lastSyncAt: 10 })] }), false, 0).memory
        const report = { pulled: 4, removedHere: 1, files: { pulled: 2 }, conflicts: [{ kind: 'chat-copy-kept' }, { kind: 'newest-wins' }, { kind: 'chat-copy-kept' }], conflictCount: 2, diverged: 0 }
        const r = diffSyncStatus(m, status({ peers: [peer({ lastSyncAt: 20, lastReport: report })] }), false, 1)
        expect(r.events).toEqual([
            { type: 'applied', peerId: 'p1', peerName: 'Phone', items: 4, removed: 1, files: 2 },
            { type: 'chatCopies', peerId: 'p1', peerName: 'Phone', count: 2 },
        ])
        m = r.memory
        // Same sync seen again: nothing new.
        expect(diffSyncStatus(m, status({ peers: [peer({ lastSyncAt: 20, lastReport: report })] }), false, 2).events).toEqual([])
    })

    it('a sync that changed nothing here is not announced', () => {
        const m = diffSyncStatus(emptySyncMemory(), status({ peers: [peer({ lastSyncAt: 10 })] }), false, 0).memory
        expect(diffSyncStatus(m, status({ peers: [peer({ lastSyncAt: 20, lastReport: { pulled: 0, pushed: 5 } })] }), false, 1).events).toEqual([])
    })

    it('announces each open question once, also on the first read', () => {
        const q = { role: 'incoming', peerId: 'p1', peerName: 'Phone', signature: 's1', conflictsTotal: 3, answered: null } as unknown as NonNullable<SyncStatus['questions']>[number]
        const first = diffSyncStatus(emptySyncMemory(), status({ questions: [q] }), false, 0)
        expect(first.events).toEqual([{ type: 'question', signature: 's1', peerName: 'Phone', conflicts: 3, incoming: true }])
        expect(diffSyncStatus(first.memory, status({ questions: [q] }), false, 1).events).toEqual([])
        const answered = { ...q, answered: 'later' } as typeof q
        expect(diffSyncStatus(first.memory, status({ questions: [answered] }), false, 2).events).toEqual([])
    })

    it('pausing and resuming', () => {
        const m = diffSyncStatus(emptySyncMemory(), status(), false, 0).memory
        const paused = diffSyncStatus(m, status({ paused: { at: 1 } }), false, 1)
        expect(paused.events).toEqual([{ type: 'paused' }])
        expect(diffSyncStatus(paused.memory, status({ paused: null }), false, 2).events).toEqual([{ type: 'resumed' }])
    })

    it('a peer in error is announced once after a while, and its recovery', () => {
        let m = diffSyncStatus(emptySyncMemory(), status({ peers: [peer({ state: 'error', lastError: 'ECONNREFUSED' })] }), false, 0).memory
        expect(diffSyncStatus(m, status({ peers: [peer({ state: 'error' })] }), false, 60_000).events).toEqual([])
        const late = diffSyncStatus(m, status({ peers: [peer({ state: 'error', lastError: 'ECONNREFUSED' })] }), false, SYNC_FAILING_AFTER_MS)
        expect(late.events).toEqual([{ type: 'failing', peerId: 'p1', peerName: 'Phone', error: 'ECONNREFUSED' }])
        m = late.memory
        expect(diffSyncStatus(m, status({ peers: [peer({ state: 'error' })] }), false, SYNC_FAILING_AFTER_MS * 3).events).toEqual([])
        expect(diffSyncStatus(m, status({ peers: [peer({ state: 'idle' })] }), false, SYNC_FAILING_AFTER_MS * 4).events).toEqual([{ type: 'recovered', peerId: 'p1', peerName: 'Phone' }])
    })

    it('an offline device is not a failure', () => {
        let m = emptySyncMemory()
        for (const t of [0, SYNC_FAILING_AFTER_MS, SYNC_FAILING_AFTER_MS * 2]) {
            const r = diffSyncStatus(m, status({ peers: [peer({ state: 'offline' })] }), false, t)
            expect(r.events).toEqual([])
            m = r.memory
        }
    })

    it('no status: nothing changes', () => {
        const m = emptySyncMemory()
        expect(diffSyncStatus(m, null, true, 0)).toEqual({ memory: m, events: [] })
    })

    it('memory survives a round trip through storage', () => {
        const m = diffSyncStatus(emptySyncMemory(), status({ peers: [peer({ lastSyncAt: 5, state: 'error' })] }), false, 7).memory
        expect(sanitizeSyncMemory(JSON.parse(JSON.stringify(m)))).toEqual(m)
        expect(sanitizeSyncMemory('junk')).toEqual(emptySyncMemory())
    })
})

describe('diffSyncStatus with automatic sync (0.6.0)', () => {
    it('waiting for the other device to reach the home screen is not a notice; what it then applies is', () => {
        let m = diffSyncStatus(emptySyncMemory(), status({ peers: [peer({ lastSyncAt: 10 })] }), false, 0).memory
        const waiting = status({ peers: [peer({ lastSyncAt: 10, state: 'standby', screens: { here: 'ready', there: 'busy' } })] })
        const r1 = diffSyncStatus(m, waiting, false, 1)
        expect(r1.events).toEqual([])
        m = diffSyncStatus(r1.memory, waiting, false, SYNC_FAILING_AFTER_MS * 3).memory
        const report = { pulled: 2, removedHere: 0, files: { pulled: 0 }, conflicts: [{ kind: 'chat-copy-kept', winner: 'remote', uncertain: true }], conflictCount: 1, diverged: 0, auto: true, uncertain: 1 }
        const r2 = diffSyncStatus(m, status({ peers: [peer({ lastSyncAt: 20, lastReport: report })] }), false, SYNC_FAILING_AFTER_MS * 4)
        expect(r2.events).toEqual([
            { type: 'applied', peerId: 'p1', peerName: 'Phone', items: 2, removed: 0, files: 0 },
            { type: 'chatCopies', peerId: 'p1', peerName: 'Phone', count: 1 },
        ])
    })
})

describe("diffSyncStatus with other devices' open-chat rows (0.6.0)", () => {
    it('a sync that brought only those rows is not announced', () => {
        const m = diffSyncStatus(emptySyncMemory(), status({ peers: [peer({ lastSyncAt: 10 })] }), false, 0).memory
        const report = { pulled: 1, rowsPulled: 1, removedHere: 0, files: { pulled: 0 }, conflicts: [], conflictCount: 0, diverged: 0 }
        expect(diffSyncStatus(m, status({ peers: [peer({ lastSyncAt: 20, lastReport: report })] }), false, 1).events).toEqual([])
        const more = { ...report, pulled: 3 }
        expect(diffSyncStatus(m, status({ peers: [peer({ lastSyncAt: 20, lastReport: more })] }), false, 1).events).toEqual([
            { type: 'applied', peerId: 'p1', peerName: 'Phone', items: 2, removed: 0, files: 0 },
        ])
    })
})
