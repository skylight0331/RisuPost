import { describe, expect, it, beforeEach } from 'vitest'
import { REALM_ENABLED_KEY, parseRealmEnabled, realmMode, setRealmEnabled } from './realmMode.svelte'

describe('realmMode', () => {
    beforeEach(() => {
        localStorage.clear()
        setRealmEnabled(false)
    })

    it('defaults to disabled and parses stored flags safely', () => {
        expect(parseRealmEnabled(null)).toBe(false)
        expect(parseRealmEnabled('')).toBe(false)
        expect(parseRealmEnabled('0')).toBe(false)
        expect(parseRealmEnabled('1')).toBe(true)
        expect(parseRealmEnabled('true')).toBe(true)
    })

    it('persists enablement and clears storage when disabled', () => {
        setRealmEnabled(true)
        expect(realmMode.enabled).toBe(true)
        expect(localStorage.getItem(REALM_ENABLED_KEY)).toBe('1')

        setRealmEnabled(false)
        expect(realmMode.enabled).toBe(false)
        expect(localStorage.getItem(REALM_ENABLED_KEY)).toBeNull()
    })
})
