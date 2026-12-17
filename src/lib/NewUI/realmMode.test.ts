import { describe, expect, it, beforeEach } from 'vitest'
import { REALM_ENABLED_KEY, parseRealmEnabled, realmMode, setRealmEnabled } from './realmMode.svelte'

describe('realmMode', () => {
    beforeEach(() => {
        localStorage.clear()
        setRealmEnabled(false)
    })

    it('shows RisuRegion by default and respects stored flags', () => {
        expect(parseRealmEnabled(null)).toBe(true)
        expect(parseRealmEnabled('')).toBe(false)
        expect(parseRealmEnabled('0')).toBe(false)
        expect(parseRealmEnabled('1')).toBe(true)
        expect(parseRealmEnabled('true')).toBe(true)
    })

    it('persists both choices', () => {
        setRealmEnabled(true)
        expect(realmMode.enabled).toBe(true)
        expect(localStorage.getItem(REALM_ENABLED_KEY)).toBe('1')

        setRealmEnabled(false)
        expect(realmMode.enabled).toBe(false)
        expect(localStorage.getItem(REALM_ENABLED_KEY)).toBe('0')
    })
})
