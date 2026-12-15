import { describe, expect, it } from 'vitest'
import { appendDraftText, checkDraftText, draftPeers } from './handoffDraft'
import type { SyncStatus } from './deviceSyncStatus.svelte'

describe('direct draft transfer', () => {
    it('only offers a paired, distinct destination with a capable local server', () => {
        const status: SyncStatus = {
            name: 'PC', deviceId: 'self', draftTransfer: 1,
            peers: [{ id: 'out', name: 'A', url: '', state: 'idle' }, { id: 'self', name: 'Self', url: '', state: 'idle' }],
            inbound: [{ id: 'in', name: 'B', lastSeenAt: null }, { id: 'out', name: 'Duplicate', lastSeenAt: null }],
            devices: { transit: { name: 'Behind a hub' } },
        }
        expect(draftPeers(status)).toEqual([{id:'out', name:'A'}, {id:'in', name:'B'}])
        expect(draftPeers({...status, paused: { at: 1 }})).toEqual([])
        expect(draftPeers({...status, draftTransfer: undefined})).toEqual([])
    })
    it('counts text bytes and leaves attachments on the original device', () => {
        expect(checkDraftText({ m: '', t: 'trans' })).toBe(true)
        expect(checkDraftText({ m: 'x'.repeat(65536), t: '' })).toBe(true)
        expect(checkDraftText({ m: 'x'.repeat(65536), t: 'x' })).toBe(false)
        expect(checkDraftText({ m: '은서'.repeat(11000), t: '' })).toBe(false)
        for (const t of [null, '', '{{file::secret::data}}', '{{InLaY::id}}', '{{inlayeddata::img}}']) {
            expect(checkDraftText({ m: '', t })).toBe(false)
        }
    })
    it('adds to existing text and translation independently without sending or duplicating identical drafts', () => {
        const orig = { m: 'local', t: 'local translation' }
        expect(appendDraftText(orig, orig)).toEqual(orig)
        expect(appendDraftText(orig,{ m: 'more', t: '' })).toEqual({m:'local\nmore', t:'local translation'})
        expect(appendDraftText(orig,{ m: '', t: '추가' })).toEqual({m:'local', t:'local translation\n추가'})
        expect(orig.m).toBe('local')
    })
})
