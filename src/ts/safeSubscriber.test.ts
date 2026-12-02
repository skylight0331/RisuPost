import { beforeEach, describe, expect, it, vi } from 'vitest'
import { writable } from 'svelte/store'

const reportRenderError = vi.hoisted(() => vi.fn())
vi.mock('src/lib/UI/RenderGuard/renderGuard', () => ({ reportRenderError }))

import { resetSafeSubscriberForTests, safeSubscriber } from './safeSubscriber'

beforeEach(() => { reportRenderError.mockClear(); resetSafeSubscriberForTests() })

describe('safeSubscriber', () => {
    it('passes values through unchanged', () => {
        const seen: number[] = []
        const s = writable(1)
        s.subscribe(safeSubscriber('t', (v: number) => seen.push(v)))
        s.set(2)
        expect(seen).toEqual([1, 2])
    })

    it('logs a throw instead of letting it into set(), so set() does not throw', () => {
        const s = writable(0)
        s.subscribe(safeSubscriber('boom-place', (v: number) => { if (v) throw new Error('cb boom') }))
        expect(() => s.set(1)).not.toThrow()
        expect(reportRenderError).toHaveBeenCalledWith('subscriber:boom-place', expect.objectContaining({ message: 'cb boom' }))
    })

    it('logs one line per place per 10 s', () => {
        vi.useFakeTimers()
        try {
            const s = writable(0)
            s.subscribe(safeSubscriber('noisy', (v: number) => { if (v) throw new Error('again') }))
            for (let i = 1; i <= 50; i++) s.set(i)
            expect(reportRenderError).toHaveBeenCalledTimes(1)
            vi.advanceTimersByTime(10_001)
            s.set(99)
            expect(reportRenderError).toHaveBeenCalledTimes(2)
        } finally { vi.useRealTimers() }
    })
})
