// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('src/ts/log', () => ({ addLog: vi.fn() }))
vi.mock('src/ts/log-capture', () => ({ nativeConsoleError: () => {} }))

import { createReloadFlow, FREEZE_SAVE_WAIT_MS, type ReloadFlowState } from './freezeWatch.svelte'

function deferred<T>() {
    let resolve!: (v: T) => void
    let reject!: (e: unknown) => void
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
}

function setup(save: () => Promise<boolean>) {
    const states: ReloadFlowState[] = []
    const calls = { suppress: 0, reload: 0 }
    const flow = createReloadFlow({
        save,
        suppressUnloadPrompt: () => { calls.suppress++ },
        reload: () => { calls.reload++ },
        onState: (s) => states.push(s),
    })
    return { flow, states, calls }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('frozen-screen reload', () => {
    it('saves, then reloads without the leave-page question', async () => {
        const d = deferred<boolean>()
        const { flow, states, calls } = setup(() => d.promise)
        flow.reload()
        expect(flow.state).toBe('saving')
        expect(calls.reload).toBe(0)
        d.resolve(true)
        await vi.advanceTimersByTimeAsync(0)
        expect(states).toEqual(['saving', 'reloading'])
        expect(calls).toEqual({ suppress: 1, reload: 1 })
    })

    it('does not cut a slow save off: past the wait it asks, and reloads once the save lands', async () => {
        const d = deferred<boolean>()
        const { flow, calls } = setup(() => d.promise)
        flow.reload()
        await vi.advanceTimersByTimeAsync(5000)
        expect(flow.state).toBe('saving') // 0.8.3's first take gave up here
        await vi.advanceTimersByTimeAsync(FREEZE_SAVE_WAIT_MS)
        expect(flow.state).toBe('slow')
        expect(calls.reload).toBe(0)
        flow.keepWaiting()
        expect(flow.state).toBe('saving')
        await vi.advanceTimersByTimeAsync(FREEZE_SAVE_WAIT_MS - 1)
        expect(flow.state).toBe('saving')
        d.resolve(true)
        await vi.advanceTimersByTimeAsync(0)
        expect(calls).toEqual({ suppress: 1, reload: 1 })
    })

    it('reloading anyway after a slow save keeps the leave-page question', async () => {
        const d = deferred<boolean>()
        const { flow, calls } = setup(() => d.promise)
        flow.reload()
        await vi.advanceTimersByTimeAsync(FREEZE_SAVE_WAIT_MS)
        flow.reloadAnyway()
        expect(calls).toEqual({ suppress: 0, reload: 1 })
        // The save answering later changes nothing.
        d.resolve(true)
        await vi.advanceTimersByTimeAsync(0)
        expect(calls).toEqual({ suppress: 0, reload: 1 })
    })

    it('a failed save is said, and nothing reloads until the user chooses', async () => {
        let attempt = 0
        const { flow, calls } = setup(async () => { attempt++; if (attempt === 1) throw new Error('offline'); return false })
        flow.reload()
        await vi.advanceTimersByTimeAsync(0)
        expect(flow.state).toBe('failed')
        expect(calls.reload).toBe(0)
        flow.retrySave()
        await vi.advanceTimersByTimeAsync(0)
        expect(flow.state).toBe('failed')
        expect(attempt).toBe(2)
        flow.reloadAnyway()
        expect(calls).toEqual({ suppress: 0, reload: 1 })
    })

    it('a retried save that works reloads quietly', async () => {
        let ok = false
        const { flow, calls } = setup(async () => ok)
        flow.reload()
        await vi.advanceTimersByTimeAsync(0)
        expect(flow.state).toBe('failed')
        ok = true
        flow.retrySave()
        await vi.advanceTimersByTimeAsync(0)
        expect(calls).toEqual({ suppress: 1, reload: 1 })
    })

    it('ignores buttons that do not belong to the state', async () => {
        const d = deferred<boolean>()
        const { flow, calls } = setup(() => d.promise)
        flow.reloadAnyway()      // not offered before a save was tried
        flow.retrySave()
        flow.keepWaiting()
        expect(flow.state).toBe('ask')
        flow.reload()
        flow.reload()            // a second press does not start a second save
        flow.reloadAnyway()      // not offered while the save is within its wait
        expect(flow.state).toBe('saving')
        expect(calls.reload).toBe(0)
    })
})
