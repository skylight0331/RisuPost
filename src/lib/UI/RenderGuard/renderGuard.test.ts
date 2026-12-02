// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('src/ts/log', () => ({ addLog: vi.fn() }))
vi.mock('src/ts/log-capture', () => ({ nativeConsoleError: () => {} }))

import { isScriptError, safeText, recentErrors, resetRenderGuardForTests, watchUncaughtErrors } from './renderGuard'

const onError = vi.fn()

beforeEach(() => {
    resetRenderGuardForTests()
    onError.mockClear()
    watchUncaughtErrors(onError)
})

describe('watchUncaughtErrors', () => {
    it('takes a thrown script error', () => {
        const error = new Error('script boom')
        window.dispatchEvent(new ErrorEvent('error', { error, message: error.message }))
        expect(onError).toHaveBeenCalledTimes(1)
        expect(recentErrors().at(-1)).toMatchObject({ where: 'uncaught', message: 'script boom' })
    })

    it('takes a script error that only has a message (a cross-origin "Script error.")', () => {
        window.dispatchEvent(new ErrorEvent('error', { message: 'Script error.' }))
        expect(onError).toHaveBeenCalledTimes(1)
        expect(recentErrors().at(-1)?.message).toBe('Script error.')
    })

    it('ignores an image that failed to load (a resource error heard in the capture phase)', () => {
        const img = document.createElement('img')
        document.body.appendChild(img)
        let heard = 0
        const hear = () => { heard++ }
        window.addEventListener('error', hear, true)
        img.dispatchEvent(new Event('error'))
        window.removeEventListener('error', hear, true)
        // The window capture listener does hear it (what the filter is for)…
        expect(heard).toBe(1)
        // …and the watch leaves it alone.
        expect(onError).not.toHaveBeenCalled()
        expect(recentErrors()).toHaveLength(0)
        img.remove()
    })

    it('ignores an empty ErrorEvent', () => {
        window.dispatchEvent(new ErrorEvent('error'))
        expect(onError).not.toHaveBeenCalled()
        expect(recentErrors()).toHaveLength(0)
    })

    it('still takes unhandled rejections', () => {
        const ev = new Event('unhandledrejection') as any
        ev.reason = new Error('promise boom')
        window.dispatchEvent(ev)
        expect(onError).toHaveBeenCalledTimes(1)
        expect(recentErrors().at(-1)).toMatchObject({ where: 'promise', message: 'promise boom' })
    })

    it('isScriptError tells the two apart', () => {
        expect(isScriptError(new Event('error'))).toBe(false)
        expect(isScriptError(new ErrorEvent('error', { error: new Error('x') }))).toBe(true)
    })
})

describe('safeText', () => {
    it('turns anything into text without throwing', () => {
        expect(safeText('a')).toBe('a')
        expect(safeText(null)).toBe('')
        expect(safeText(undefined)).toBe('')
        expect(safeText(3)).toBe('3')
        expect(safeText({ toString() { throw new Error('no') } })).toBe('')
        expect(safeText({ toString() { return {} } })).toBe('')
        expect(safeText(Object.create(null))).toBe('')
    })
})
