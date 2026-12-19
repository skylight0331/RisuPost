import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keepAwakeState, setKeepAwake } from './keepAwake.svelte'

describe('keepAwake controller', () => {
    beforeEach(() => {
        localStorage.clear()
        delete (globalThis as any).RisuPostApp
        delete (globalThis as any).__RISUPOST_SHELL__
        delete (globalThis as any).webkit
    })

    afterEach(() => {
        setKeepAwake(false)
        vi.unstubAllGlobals()
    })

    it('delegates to Android RisuPostApp.setKeepScreenOn when running in Android shell', async () => {
        const setKeepScreenOn = vi.fn()
        ;(globalThis as any).RisuPostApp = { notify: vi.fn(), setKeepScreenOn }
        setKeepAwake(true)
        await Promise.resolve()
        expect(keepAwakeState.on).toBe(true)
        expect(localStorage.getItem('risupost-keep-screen-awake')).toBe('1')
        expect(setKeepScreenOn).toHaveBeenCalledWith(true)

        setKeepAwake(false)
        await Promise.resolve()
        expect(keepAwakeState.on).toBe(false)
        expect(localStorage.getItem('risupost-keep-screen-awake')).toBe('0')
        expect(setKeepScreenOn).toHaveBeenLastCalledWith(false)
    })

    it('delegates to iOS webkit messageHandler when running in iOS shell', async () => {
        const postMessage = vi.fn()
        ;(globalThis as any).__RISUPOST_SHELL__ = { token: 'tok' }
        ;(globalThis as any).webkit = { messageHandlers: { risupostIOS: { postMessage } } }
        setKeepAwake(true)
        await Promise.resolve()
        expect(postMessage).toHaveBeenCalledWith({ type: 'keepAwake', on: true })
        setKeepAwake(false)
        await Promise.resolve()
        expect(postMessage).toHaveBeenLastCalledWith({ type: 'keepAwake', on: false })
    })

    it('uses Web Screen Wake Lock API on plain web browsers', async () => {
        const release = vi.fn().mockResolvedValue(undefined)
        const request = vi.fn().mockResolvedValue({ released: false, release, addEventListener: vi.fn() })
        vi.stubGlobal('navigator', { wakeLock: { request } })
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })

        setKeepAwake(true)
        await new Promise((r) => setTimeout(r, 10))
        expect(request).toHaveBeenCalledWith('screen')
        expect(keepAwakeState.active).toBe(true)

        setKeepAwake(false)
        await new Promise((r) => setTimeout(r, 10))
        expect(release).toHaveBeenCalledTimes(1)
        expect(keepAwakeState.active).toBe(false)
    })
})
