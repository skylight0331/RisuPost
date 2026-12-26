import { describe, expect, test } from 'vitest'
import { defaultFirstSyncMode, describeSyncSetupError, normalizeSyncAddress } from './syncSetupHelpers'

describe('normalizeSyncAddress', () => {
    test('auto-adds http:// and :16100 for bare IPv4 and Tailscale IPs', () => {
        expect(normalizeSyncAddress('192.168.0.10')).toEqual({
            url: 'http://192.168.0.10:16100',
            changed: true,
        })
        expect(normalizeSyncAddress(' 100.64.0.5/ ')).toEqual({
            url: 'http://100.64.0.5:16100',
            changed: true,
        })
        expect(normalizeSyncAddress('http://192.168.0.10')).toEqual({
            url: 'http://192.168.0.10:16100',
            changed: true,
        })
    })

    test('preserves explicit ports and https URLs without forcing :16100', () => {
        expect(normalizeSyncAddress('192.168.0.10:16100')).toEqual({
            url: 'http://192.168.0.10:16100',
            changed: true,
        })
        expect(normalizeSyncAddress('http://192.168.0.10:16100')).toEqual({
            url: 'http://192.168.0.10:16100',
            changed: false,
        })
        expect(normalizeSyncAddress('https://my-pc.tailnet.ts.net/risupost/')).toEqual({
            url: 'https://my-pc.tailnet.ts.net/risupost',
            changed: false,
        })
    })

    test('warns when pasting BrowserServer port 6137 and suggests :16100', () => {
        const res = normalizeSyncAddress('https://192.168.0.10:6137/')
        expect(res.warning).toBe('browser-server-port')
        expect(res.suggestedUrl).toBe('http://192.168.0.10:16100')
    })

    test('rejects invalid schemes, credentials, queries, and fragments', () => {
        for (const bad of ['ftp://192.168.0.1', 'http://user:pw@192.168.0.1:16100', 'http://192.168.0.1:16100/?a=1', 'http://192.168.0.1:16100/#x']) {
            const res = normalizeSyncAddress(bad)
            expect(res.url).toBe('')
            expect(res.warning).toBe('invalid')
        }
    })
})

describe('defaultFirstSyncMode', () => {
    test('defaults to non-destructive merge when device already has characters', () => {
        expect(defaultFirstSyncMode(0)).toBe('adopt-remote')
        expect(defaultFirstSyncMode(3)).toBe('merge-local')
    })
})

describe('describeSyncSetupError', () => {
    test('translates raw timeout and rate-limit errors into actionable Korean guidance', () => {
        const timeout = describeSyncSetupError('PAIR_FAILED', 'The operation was aborted due to timeout', true)
        expect(timeout.title).toContain('시간 초과')
        expect(timeout.hints.length).toBeGreaterThanOrEqual(2)

        const firstTimeout = describeSyncSetupError('FIRST_SYNC_FAILED', 'The operation was aborted due to timeout', true)
        expect(firstTimeout.title).toContain('기기 등록은 완료')
        expect(firstTimeout.hints.some((h) => h.includes('지금 동기화'))).toBe(true)

        const rateLimit = describeSyncSetupError('RATE_LIMITED', 'Too many login attempts', true)
        expect(rateLimit.title).toContain('차단')
    })

    test('provides English guidance when ko is false', () => {
        const res = describeSyncSetupError('TIMEOUT', 'The operation was aborted due to timeout', false)
        expect(res.title.toLowerCase()).toContain('timed out')
        expect(res.hints.some((h) => h.includes('16100'))).toBe(true)
    })
})
