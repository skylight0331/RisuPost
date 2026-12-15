import { describe, it, expect } from 'vitest'
import { switchResult } from './screenRest.svelte'
import type { SyncStatus, SyncQuestion } from './deviceSyncStatus.svelte'

describe('handoff receipt', () => {
    const ticket = { id: 'phone', counter: 6, from: 'pc' }
    const check = (fields: Partial<SyncStatus> = {}) => switchResult({
        name: 'phone', deviceId: 'phone', activeDevice: ticket, activeScreen: 'tab',
        peers: [], handoffReady: true, canSync: true, ...fields,
    }, ticket, 'tab')
    it('requires the exact activation and a settled, writable screen', () => {
        expect(check()).toBe('ready')
        expect(check({ canSync: false })).toBe('pending')
        expect(check({ activeDevice: { ...ticket, counter: 5 } })).toBe('pending')
        expect(check({ activeDevice: { ...ticket, counter: 7 } })).toBe('handoffNewer')
        expect(check({ activeScreen: 'someone else' })).toBe('handoffNewer')
        expect(check({ activeDevice: { ...ticket, id: 'pc' } })).toBe('handoffNewer')
        expect(check({ handoffReady: false })).toBe('pending')
        expect(check({ handoffReady: undefined })).toBe('pending')
    })
    it('keeps the merge choice reachable during a switch', () => {
        expect(check({ questions: [{ answered: null } as SyncQuestion] })).toBe('handoffQuestion')
    })
})
