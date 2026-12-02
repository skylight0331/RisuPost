import { describe, test, expect, vi } from 'vitest'
import { get } from 'svelte/store'
import { claimLoadingOverlay, loadingOverlayStore } from './stores.svelte'

describe('claimLoadingOverlay', () => {
    test('a release from a superseded load leaves the newer overlay up', () => {
        const releaseFirst = claimLoadingOverlay('first')
        const releaseSecond = claimLoadingOverlay('second')
        releaseFirst()
        expect(get(loadingOverlayStore)).toMatchObject({ active: true, text: 'second' })
        releaseSecond()
        expect(get(loadingOverlayStore).active).toBe(false)
    })

    test('an overlay set by other code is not hidden by a chat load release', () => {
        const release = claimLoadingOverlay('chat')
        loadingOverlayStore.set({ active: true, text: 'backup', onCancel: null })
        release()
        expect(get(loadingOverlayStore)).toMatchObject({ active: true, text: 'backup' })
        loadingOverlayStore.set({ active: false, text: '', onCancel: null })
    })

    test('with maxMs the cover steps aside on its own when the load never answers', () => {
        vi.useFakeTimers()
        try {
            const release = claimLoadingOverlay('chat', () => {}, { maxMs: 6000 })
            vi.advanceTimersByTime(5999)
            expect(get(loadingOverlayStore).active).toBe(true)
            vi.advanceTimersByTime(1)
            expect(get(loadingOverlayStore).active).toBe(false)
            release() // the late finish is harmless
            expect(get(loadingOverlayStore).active).toBe(false)
        } finally { vi.useRealTimers() }
    })

    test('the time limit of a superseded load does not hide the newer cover', () => {
        vi.useFakeTimers()
        try {
            claimLoadingOverlay('first', null, { maxMs: 1000 })
            const releaseSecond = claimLoadingOverlay('second', null, { maxMs: 10000 })
            vi.advanceTimersByTime(1000)
            expect(get(loadingOverlayStore)).toMatchObject({ active: true, text: 'second' })
            releaseSecond()
            expect(get(loadingOverlayStore).active).toBe(false)
        } finally { vi.useRealTimers() }
    })

    test('a load that finishes in time clears its timer', () => {
        vi.useFakeTimers()
        try {
            const release = claimLoadingOverlay('chat', null, { maxMs: 1000 })
            release()
            loadingOverlayStore.set({ active: true, text: 'other', onCancel: null })
            vi.advanceTimersByTime(2000)
            expect(get(loadingOverlayStore)).toMatchObject({ active: true, text: 'other' })
            loadingOverlayStore.set({ active: false, text: '', onCancel: null })
        } finally { vi.useRealTimers() }
    })
})
