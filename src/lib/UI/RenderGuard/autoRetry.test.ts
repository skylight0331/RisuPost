// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'

const addLog = vi.hoisted(() => vi.fn())
vi.mock('src/ts/log', () => ({ addLog }))
vi.mock('src/ts/log-capture', () => ({ nativeConsoleError: () => {} }))

import RetryThrower from './__fixtures__/RetryThrower.svelte'
import KeyedThrower from './__fixtures__/KeyedThrower.svelte'
import { fx } from './__fixtures__/state.svelte'
import { resetRenderGuardForTests } from './renderGuard'

let inst: ReturnType<typeof mount> | null = null
let target: HTMLElement

async function settle() {
    flushSync()
    await tick()
    flushSync()
}

function notice() { return target.querySelector('[data-render-guard="retry-root"]') }
function shown() { return target.querySelector('.thrower')?.textContent ?? null }

/** Runs the pending redraw timer and the boundary's microtasks, checking the notice never shows meanwhile. */
async function advance(ms: number) {
    vi.advanceTimersByTime(ms)
    await settle()
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(100_000)
    resetRenderGuardForTests()
    addLog.mockClear()
    target = document.createElement('div')
    document.body.appendChild(target)
})

afterEach(() => {
    if (inst) { try { unmount(inst) } catch { /* ignore */ } }
    inst = null
    fx.boom = false
    fx.n = 0
    fx.sel = 0
    vi.useRealTimers()
    document.body.innerHTML = ''
})

describe('RenderBoundary autoRetry', () => {
    it('with 0 (default) shows the notice at once', async () => {
        fx.boom = true
        inst = mount(RetryThrower, { target, props: { autoRetry: 0 } })
        await settle()
        expect(notice()).not.toBeNull()
        await advance(10_000)
        expect(addLog).toHaveBeenCalledTimes(1)
    })

    it('draws a passing failure again on its own, without showing the notice', async () => {
        fx.boom = true
        inst = mount(RetryThrower, { target, props: { autoRetry: 2, retryDelayMs: 250 } })
        await settle()
        // Waiting for the redraw: nothing shown, no notice (no flicker).
        expect(notice()).toBeNull()
        expect(shown()).toBeNull()

        fx.boom = false
        fx.n = 3
        await advance(250)
        expect(shown()).toBe('3')
        expect(notice()).toBeNull()
        expect(addLog).toHaveBeenCalledTimes(1)
    })

    it('stops after autoRetry redraws when the failure stays, and keeps the notice', async () => {
        fx.boom = true
        inst = mount(RetryThrower, { target, props: { autoRetry: 2, retryDelayMs: 250 } })
        await settle()
        expect(notice()).toBeNull()

        await advance(250)          // redraw 1 fails
        expect(notice()).toBeNull()
        await advance(250)          // redraw 2 fails: out of redraws
        expect(notice()).not.toBeNull()
        expect(addLog).toHaveBeenCalledTimes(3)

        // No more redraws however long it waits: no endless loop.
        await advance(60_000)
        expect(addLog).toHaveBeenCalledTimes(3)
        expect(notice()).not.toBeNull()
    })

    it('starts the count over after a stable stretch, and "try again" gives the redraws back', async () => {
        fx.boom = true
        inst = mount(RetryThrower, { target, props: { autoRetry: 1, retryDelayMs: 250, stableMs: 5000 } })
        await settle()
        fx.boom = false
        await advance(250)
        expect(shown()).toBe('0')

        // A new failure long after the redraw: one quiet redraw again.
        vi.setSystemTime(Date.now() + 10_000)
        fx.boom = true
        fx.n = 1
        await settle()
        expect(notice()).toBeNull()
        await advance(250)          // still failing: the notice stays
        expect(notice()).not.toBeNull()
        expect(addLog).toHaveBeenCalledTimes(3)

        // "Try again" by hand while it still fails: a fresh start, so one quiet redraw…
        ;(notice()!.querySelector('button') as HTMLButtonElement).click()
        await settle()
        expect(notice()).toBeNull()
        fx.boom = false
        fx.n = 2
        await advance(250)
        expect(shown()).toBe('2')
        expect(notice()).toBeNull()
    })

    it('a failure soon after a redraw uses up the count (no flicker loop)', async () => {
        fx.boom = true
        inst = mount(RetryThrower, { target, props: { autoRetry: 1, retryDelayMs: 250, stableMs: 5000 } })
        await settle()
        fx.boom = false
        await advance(250)
        expect(shown()).toBe('0')

        // Fails again a second later: within stableMs, so the notice stays now.
        vi.setSystemTime(Date.now() + 1000)
        fx.boom = true
        fx.n = 1
        await settle()
        expect(notice()).not.toBeNull()
        await advance(10_000)
        expect(addLog).toHaveBeenCalledTimes(2)
    })

    describe('resetKey', () => {
        it('draws a failed part again at once when the key changes', async () => {
            fx.boom = true
            inst = mount(KeyedThrower, { target })
            await settle()
            await advance(250)
            await advance(250)
            expect(notice()).not.toBeNull()   // out of quiet redraws

            // The cause is gone, but the same key: the notice stays.
            fx.boom = false
            await advance(60_000)
            expect(notice()).not.toBeNull()

            // Another chat (key): drawn again right away, no timer, no press.
            fx.sel = 1
            await settle()
            expect(notice()).toBeNull()
            expect(shown()).toBe('0')
        })

        it('counts the quiet redraws from zero for the new key, and still stops', async () => {
            fx.boom = true
            inst = mount(KeyedThrower, { target })
            await settle()
            await advance(250)
            await advance(250)
            expect(notice()).not.toBeNull()
            expect(addLog).toHaveBeenCalledTimes(3)

            // Still failing under the new key: two quiet redraws again (no notice meanwhile), then it stays.
            fx.sel = 1
            await settle()
            expect(notice()).toBeNull()
            await advance(250)
            expect(notice()).toBeNull()
            await advance(250)
            expect(notice()).not.toBeNull()
            expect(addLog).toHaveBeenCalledTimes(6)
            await advance(60_000)
            expect(addLog).toHaveBeenCalledTimes(6)
        })

        it('a key change on a part that is fine does nothing', async () => {
            inst = mount(KeyedThrower, { target })
            await settle()
            fx.sel = 1
            fx.n = 4
            await settle()
            expect(shown()).toBe('4')
            expect(addLog).not.toHaveBeenCalled()
        })
    })
})
