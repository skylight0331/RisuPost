import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { get } from 'svelte/store'
import { createRestartScheduler, RESTART_BUSY_MAX_MS, RESTART_POLL_MS, RESTART_QUIET_MS } from './restartAfterBack'
import { endGeneration, generationStates, startGeneration } from '../../process/generationState'

const flush = async () => { await Promise.resolve(); await Promise.resolve() }

function setup() {
    const env = { live: false, busy: false }
    const restart = vi.fn()
    const s = createRestartScheduler({ live: () => env.live, busy: () => env.busy, restart })
    return { env, restart, s }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('restart after the back key hid a plugin screen', () => {
    test('quiet app: restarts once, after the quiet time', async () => {
        const { restart, s } = setup()
        s.schedule('S2D.VN'); s.schedule('S2D.VN')
        vi.advanceTimersByTime(RESTART_QUIET_MS - RESTART_POLL_MS); await flush()
        expect(restart).not.toHaveBeenCalled()
        vi.advanceTimersByTime(RESTART_POLL_MS * 2); await flush()
        expect(restart).toHaveBeenCalledTimes(1)
        vi.advanceTimersByTime(10000); await flush()
        expect(restart).toHaveBeenCalledTimes(1)
        expect(s.pending('S2D.VN')).toBe(false)
    })

    test('review 1: a short gap between generations of one send (auto-continue) does not trigger it', async () => {
        const { env, restart, s } = setup()
        env.live = true
        s.schedule('S2D.VN')
        vi.advanceTimersByTime(5000); await flush()
        env.live = false
        vi.advanceTimersByTime(RESTART_POLL_MS * 2); await flush()
        env.live = true   // the next generation of the same send
        vi.advanceTimersByTime(5000); await flush()
        env.live = false
        vi.advanceTimersByTime(RESTART_QUIET_MS - RESTART_POLL_MS); await flush()
        expect(restart).not.toHaveBeenCalled()
        vi.advanceTimersByTime(RESTART_POLL_MS * 2); await flush()
        expect(restart).toHaveBeenCalledTimes(1)
    })

    test('review D: the real store shows "not live" for a moment between end and start', async () => {
        const restart = vi.fn()
        const s = createRestartScheduler({ live: () => [...get(generationStates).values()].some(e => e.kind === 'live'), busy: () => false, restart })
        startGeneration('chat-r', 'g1')
        s.schedule('P')
        vi.advanceTimersByTime(1000); await flush()
        endGeneration('chat-r', { keepPendingAbort: true, generationId: 'g1' })
        startGeneration('chat-r', 'g2')
        vi.advanceTimersByTime(RESTART_QUIET_MS * 2); await flush()
        expect(restart).not.toHaveBeenCalled()
        endGeneration('chat-r')
        vi.advanceTimersByTime(RESTART_QUIET_MS + RESTART_POLL_MS); await flush()
        expect(restart).toHaveBeenCalledTimes(1)
    })

    test('review 5: waits while the plugin sandbox is busy, but not forever', async () => {
        const { env, restart, s } = setup()
        env.busy = true
        s.schedule('P')
        vi.advanceTimersByTime(RESTART_BUSY_MAX_MS - 1000); await flush()
        expect(restart).not.toHaveBeenCalled()
        vi.advanceTimersByTime(1000 + RESTART_QUIET_MS + RESTART_POLL_MS); await flush()
        expect(restart).toHaveBeenCalledTimes(1)
        // A live reply has no cap.
        const b = setup(); b.env.live = true; b.s.schedule('P')
        vi.advanceTimersByTime(RESTART_BUSY_MAX_MS * 3); await flush()
        expect(b.restart).not.toHaveBeenCalled()
    })

    test('review 4: the plugin opening its screen again cancels a waiting restart; a later back schedules anew', async () => {
        const { env, restart, s } = setup()
        env.live = true
        s.schedule('S2D.VN')
        vi.advanceTimersByTime(3000); await flush()
        s.cancel('S2D.VN')   // showContainer('fullscreen') at the end of the reply
        env.live = false
        vi.advanceTimersByTime(10000); await flush()
        expect(restart).not.toHaveBeenCalled()
        s.schedule('S2D.VN')
        vi.advanceTimersByTime(RESTART_QUIET_MS + RESTART_POLL_MS); await flush()
        expect(restart).toHaveBeenCalledTimes(1)
    })
})
