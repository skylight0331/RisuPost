// @vitest-environment happy-dom

import { describe, expect, it, vi } from 'vitest'

vi.mock('src/ts/log', () => ({ addLog: vi.fn() }))
vi.mock('src/ts/log-capture', () => ({ nativeConsoleError: () => {} }))

import { writable } from 'svelte/store'
import { createFreezeJudge, createStoreProbe, FREEZE_MISSES, FREEZE_TICK_MS } from './freezeWatch.svelte'

function setup(opts: { follows?: () => boolean, visible?: () => boolean, extra?: { name: string, read: () => number | null }[] } = {}) {
    let n = 0
    let shown = 0
    let clock = 0
    const frozen: string[] = []
    const judge = createFreezeJudge({
        readers: [{ name: 'app', read: () => shown }, ...(opts.extra ?? [])],
        bump: () => {
            n++
            if (opts.follows?.() ?? true) shown = n
            return n
        },
        visible: opts.visible ?? (() => true),
        now: () => clock,
        onFrozen: (name) => frozen.push(name),
    })
    const step = (ms = FREEZE_TICK_MS) => { clock += ms; judge.tick() }
    return { judge, frozen, step }
}

describe('freeze watch judge', () => {
    it('never fires while the root follows the probe', () => {
        const { frozen, step } = setup()
        for (let i = 0; i < 20; i++) step()
        expect(frozen).toEqual([])
    })

    it(`fires after ${FREEZE_MISSES} ticks in a row without the probe value`, () => {
        let follows = true
        const { frozen, step } = setup({ follows: () => follows })
        step(); step()
        follows = false
        // The first tick after that still sees the last value it was given.
        for (let i = 0; i < FREEZE_MISSES; i++) step()
        expect(frozen).toEqual([])
        step()
        expect(frozen).toEqual(['app'])
        step(); step()
        expect(frozen).toEqual(['app'])
    })

    it('starts over while hidden and after a late tick (throttled timers, sleep, busy thread)', () => {
        let follows = false
        let visible = true
        const { frozen, step } = setup({ follows: () => follows, visible: () => visible })
        step(); step(); step()
        visible = false
        step()
        visible = true
        step(); step()
        expect(frozen).toEqual([])
        step(FREEZE_TICK_MS * 10)
        step(); step()
        expect(frozen).toEqual([])
        step()
        expect(frozen).toEqual(['app'])
        follows = true
    })

    it('ignores readers that are not there yet, and judges each reader on its own', () => {
        let save: number | null = null
        const { frozen, step } = setup({ extra: [{ name: 'save', read: () => save }] })
        for (let i = 0; i < 6; i++) step()
        expect(frozen).toEqual([])
        save = 0
        for (let i = 0; i < FREEZE_MISSES + 1; i++) step()
        expect(frozen).toEqual(['save'])
    })

    it('judges again from scratch after rearm', () => {
        let follows = false
        const { judge, frozen, step } = setup({ follows: () => follows })
        for (let i = 0; i < FREEZE_MISSES + 1; i++) step()
        expect(frozen).toHaveLength(1)
        judge.rearm()
        follows = true
        for (let i = 0; i < 10; i++) step()
        expect(frozen).toHaveLength(1)
    })
})

describe('store reader (svelte/store queue)', () => {
    function storeSetup() {
        const probe = createStoreProbe()
        let n = 0
        let clock = 0
        const frozen: string[] = []
        const judge = createFreezeJudge({
            readers: [probe.reader],
            bump: () => { n++; probe.bump(n); return n },
            visible: () => true,
            now: () => clock,
            onFrozen: (name) => frozen.push(name),
        })
        const step = () => { clock += FREEZE_TICK_MS; judge.tick() }
        return { probe, frozen, step }
    }

    it('follows while store subscribers run', () => {
        const { frozen, step } = storeSetup()
        for (let i = 0; i < 20; i++) step()
        expect(frozen).toEqual([])
    })

    it('fires as "store" when its subscriber stops getting values', () => {
        const { probe, frozen, step } = storeSetup()
        step(); step()
        // What a stuck queue looks like to it: set() goes on, the subscriber hears nothing.
        probe.unsubscribe()
        for (let i = 0; i < FREEZE_MISSES; i++) step()
        expect(frozen).toEqual([])
        step()
        expect(frozen).toEqual(['store'])
    })

    it('a throwing subscriber of the same store does not stop it (patched queue)', () => {
        const store = writable(0)
        let first = true
        store.subscribe(() => { if (first) { first = false; return } throw new Error('other subscriber') })
        const probe = createStoreProbe(store)
        let n = 0
        let clock = 0
        const frozen: string[] = []
        const judge = createFreezeJudge({
            readers: [probe.reader],
            bump: () => { n++; probe.bump(n); return n },
            visible: () => true,
            now: () => clock,
            onFrozen: (name) => frozen.push(name),
        })
        for (let i = 0; i < 10; i++) { clock += FREEZE_TICK_MS; judge.tick() }
        expect(frozen).toEqual([])
    })
})
