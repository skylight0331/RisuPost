import { afterEach, describe, expect, it, vi } from 'vitest'
import {
    DEV_DEBUG_STORAGE_KEY,
    devDebugMode,
    enableDevDebugModeWithPassword,
    isDevDebugMode,
    onDevDebugChange,
    registerDevDebugSync,
    setDevDebugMode,
    verifyDevDebugPassword,
} from './devDebugMode.svelte'

describe('devDebugMode gate', () => {
    afterEach(() => {
        setDevDebugMode(false)
        localStorage.removeItem(DEV_DEBUG_STORAGE_KEY)
    })

    it('accepts only the exact developer password', () => {
        expect(verifyDevDebugPassword('qwertyrisupost332')).toBe(true)
        expect(verifyDevDebugPassword('qwertyrisupost331')).toBe(false)
        expect(verifyDevDebugPassword('QWERTYRISUPOST332')).toBe(false)
        expect(verifyDevDebugPassword('')).toBe(false)
    })

    it('rejects wrong password and keeps mode disabled', () => {
        expect(isDevDebugMode()).toBe(false)
        expect(enableDevDebugModeWithPassword('wrong')).toBe(false)
        expect(isDevDebugMode()).toBe(false)
        expect(localStorage.getItem(DEV_DEBUG_STORAGE_KEY)).toBeNull()
    })

    it('enables mode with right password, persists, notifies listeners and server sync, and disables cleanly', () => {
        const changes: boolean[] = []
        const synced: boolean[] = []
        const unsub = onDevDebugChange((on) => changes.push(on))
        registerDevDebugSync((on) => { synced.push(on) })

        expect(enableDevDebugModeWithPassword('qwertyrisupost332')).toBe(true)
        expect(isDevDebugMode()).toBe(true)
        expect(devDebugMode.enabled).toBe(true)
        expect(localStorage.getItem(DEV_DEBUG_STORAGE_KEY)).toBe('1')
        expect(changes).toEqual([true])
        expect(synced.at(-1)).toBe(true)

        setDevDebugMode(false)
        expect(isDevDebugMode()).toBe(false)
        expect(localStorage.getItem(DEV_DEBUG_STORAGE_KEY)).toBeNull()
        expect(changes).toEqual([true, false])
        expect(synced.at(-1)).toBe(false)

        unsub()
    })
})
