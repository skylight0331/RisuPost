// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'

const addLog = vi.hoisted(() => vi.fn())
vi.mock('src/ts/log', () => ({ addLog }))
vi.mock('src/ts/log-capture', () => ({ nativeConsoleError: () => {} }))

import Thrower from './__fixtures__/Thrower.svelte'
import Follower from './__fixtures__/Follower.svelte'
import GuardedThrower from './__fixtures__/GuardedThrower.svelte'
import EffectThrower from './__fixtures__/EffectThrower.svelte'
import GuardedEffectThrower from './__fixtures__/GuardedEffectThrower.svelte'
import { fx } from './__fixtures__/state.svelte'
import { RENDER_GUARD_LOG_SOURCE, recentErrors, resetRenderGuardForTests } from './renderGuard'

const mounted: ReturnType<typeof mount>[] = []

function mountRoot<T extends Record<string, any>>(component: any): { target: HTMLElement, inst: T } {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const inst = mount(component, { target }) as T
    mounted.push(inst)
    return { target, inst }
}

afterEach(() => {
    while (mounted.length) {
        try { unmount(mounted.pop()!) } catch { /* a frozen root */ }
    }
    fx.boom = false
    fx.n = 0
    try { flushSync() } catch { /* leftovers */ }
    document.body.innerHTML = ''
})

describe('Svelte 5.56.8: a render error in one root, several roots in one batch', () => {
    it('freezes the roots scheduled after it until reload (the mechanism)', () => {
        // Mounted first: its effects are first in the reactions of fx, so
        // one write schedules it ahead of the second root.
        const a = mountRoot(Thrower)
        const b = mountRoot<{ bump: () => void }>(Follower)
        expect(b.target.querySelector('.shared')!.textContent).toBe('0')

        fx.boom = true
        fx.n = 1
        expect(() => flushSync()).toThrow('render boom')

        // The second root never got its update…
        expect(b.target.querySelector('.shared')!.textContent).toBe('0')
        // …and nothing under it updates again: its own state, later writes.
        b.inst.bump()
        flushSync()
        expect(b.target.querySelector('.local')!.textContent).toBe('0')

        fx.boom = false
        fx.n = 2
        flushSync()
        expect(b.target.querySelector('.shared')!.textContent).toBe('0')
        // The root that threw was reset and is fine.
        expect(a.target.querySelector('.thrower')!.textContent).toBe('2')
    })

    it('freezes a root written by an $effect when a later $effect in the same flush throws', () => {
        const b = mountRoot<{ bump: () => void }>(Follower)
        mountRoot(EffectThrower)

        fx.boom = true
        expect(() => flushSync()).toThrow('effect boom')

        // fx.n = 5 went into a batch created during the flush, which nobody
        // flushes after the throw: the root it scheduled stays stuck.
        expect(b.target.querySelector('.shared')!.textContent).toBe('0')
        b.inst.bump()
        flushSync()
        expect(b.target.querySelector('.local')!.textContent).toBe('0')
    })

    it('keeps the $effect case inside a RenderBoundary too', () => {
        const b = mountRoot<{ bump: () => void }>(Follower)
        mountRoot(GuardedEffectThrower)

        fx.boom = true
        expect(() => flushSync()).not.toThrow()
        expect(b.target.querySelector('.shared')!.textContent).toBe('5')
        b.inst.bump()
        flushSync()
        expect(b.target.querySelector('.local')!.textContent).toBe('1')
    })

    it('does not freeze the other roots when the failing root has a RenderBoundary (app setup)', async () => {
        resetRenderGuardForTests()
        addLog.mockClear()
        const a = mountRoot(GuardedThrower)
        const b = mountRoot<{ bump: () => void }>(Follower)

        fx.boom = true
        fx.n = 1
        expect(() => flushSync()).not.toThrow()
        expect(b.target.querySelector('.shared')!.textContent).toBe('1')

        b.inst.bump()
        flushSync()
        expect(b.target.querySelector('.local')!.textContent).toBe('1')

        // The failed part shows the notice (the boundary draws it a microtask later) and logs once.
        await tick()
        flushSync()
        const notice = a.target.querySelector('[data-render-guard="test-root"]')
        expect(notice).not.toBeNull()
        expect(notice!.querySelector('pre')!.textContent).toBe('raw text')
        expect(addLog).toHaveBeenCalledTimes(1)
        expect(addLog.mock.calls[0][0]).toMatchObject({ level: 'error', source: RENDER_GUARD_LOG_SOURCE, message: '[test-root] render boom' })
        expect(recentErrors().at(-1)?.where).toBe('test-root')

        // Later updates still reach both; "try again" draws the part again.
        fx.boom = false
        fx.n = 2
        flushSync()
        expect(b.target.querySelector('.shared')!.textContent).toBe('2')
        const retry = notice!.querySelector('button') as HTMLButtonElement
        retry.click()
        flushSync()
        await tick()
        flushSync()
        expect(a.target.querySelector('.thrower')?.textContent).toBe('2')
        expect(a.target.querySelector('[data-render-guard]')).toBeNull()
    })
})
