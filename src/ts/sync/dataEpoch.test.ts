import { describe, expect, it, vi } from 'vitest'
import { DataEpoch } from './dataEpoch'

describe('sync during the first load', () => {
    it('reports a change before the first status instead of treating it as the boot version', () => {
        const e = new DataEpoch()
        const show = vi.fn()
        e.database('0')
        e.listen(show)
        e.observe(1)
        e.observe(1)
        expect(show.mock.calls).toEqual([[1]])
    })
    it('holds and coalesces arrivals before the save loop starts and ignores late responses', () => {
        const e = new DataEpoch()
        const show = vi.fn()
        e.observe(2)
        e.database('1')
        e.observe(3)
        e.listen(show)
        e.observe(1)
        e.observe(3)
        e.database('6') // a later rebase read does not become the screen snapshot
        e.observe(4)
        expect(show.mock.calls).toEqual([[3], [4]])
    })
    it('uses the exact view before the carried epoch, even for a restored empty server', () => {
        const e = new DataEpoch(44)
        const show = vi.fn()
        e.database('0')
        e.listen(show)
        e.observe(0)
        e.observe(1)
        expect(show.mock.calls).toEqual([[1]])
    })
    it('respects the previous reload baseline for older servers without a header', () => {
        const e = new DataEpoch(2)
        const show = vi.fn()
        e.database(null)
        e.observe(3)
        e.listen(show)
        expect(show.mock.calls).toEqual([[3]])
    })
    it('falls back to the first valid observation with an old server and no reload', () => {
        const e = new DataEpoch()
        const show = vi.fn()
        e.database('0bad')
        e.listen(show)
        for (const n of [undefined, NaN, -1, Infinity, 0.3, 10, 9, 10, 11]) e.observe(n)
        expect(show.mock.calls).toEqual([[11]])
    })
})
