import { beforeEach, describe, expect, it } from 'vitest'
import { detectLowSpecHardware, initLowSpecMode, lowSpecState, setLowSpecMode } from './lowSpec.svelte'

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

    it('does not auto-enable on iPhones (deviceMemory undefined) or 6GB Android phones (deviceMemory 4)', () => {
        expect(detectLowSpecHardware({ innerWidth: 390, coarsePointer: true, deviceMemory: undefined })).toBe(false)
        expect(detectLowSpecHardware({ innerWidth: 412, coarsePointer: true, deviceMemory: 4 })).toBe(false)
        expect(detectLowSpecHardware({ innerWidth: 1440, coarsePointer: false, deviceMemory: 2 })).toBe(false)
    })

    it('auto-enables only on genuinely low-RAM compact/touch devices (<= 2 GiB reported)', () => {
        expect(detectLowSpecHardware({ innerWidth: 390, coarsePointer: true, deviceMemory: 2 })).toBe(true)
        expect(detectLowSpecHardware({ innerWidth: 360, coarsePointer: true, deviceMemory: 1 })).toBe(true)
    })
})
