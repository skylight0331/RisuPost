import { beforeEach, describe, expect, it } from 'vitest'
import { initLowSpecMode, lowSpecState, setLowSpecMode } from './lowSpec.svelte'

describe('lowSpec mode', () => {
    beforeEach(() => {
        localStorage.clear()
        document.documentElement.classList.remove('rp-low-spec')
    })

    it('toggles html.rp-low-spec class and persists override', () => {
        initLowSpecMode()
        setLowSpecMode(true)
        expect(lowSpecState.on).toBe(true)
        expect(lowSpecState.autoDetected).toBe(false)
        expect(document.documentElement.classList.contains('rp-low-spec')).toBe(true)
        expect(localStorage.getItem('risupost-low-spec-mode')).toBe('1')

        setLowSpecMode(false)
        expect(lowSpecState.on).toBe(false)
        expect(document.documentElement.classList.contains('rp-low-spec')).toBe(false)
        expect(localStorage.getItem('risupost-low-spec-mode')).toBe('0')
    })
})
