import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    kstDayString,
    sendActiveUserPing,
    setTelemetryEnabled,
    telemetryState,
} from './telemetry.svelte'

describe('active-user telemetry', () => {
    const fetchMock = vi.fn()

    beforeEach(() => {
        localStorage.clear()
        setTelemetryEnabled(true)
        fetchMock.mockReset()
        vi.stubGlobal('fetch', fetchMock)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('computes KST YYYY-MM-DD day keys correctly across UTC midnight', () => {
        // 2026-12-18T15:30:00Z is 2026-12-19T00:30:00+09:00
        expect(kstDayString(Date.parse('2026-12-18T15:30:00Z'))).toBe('2026-12-19')
        // 2026-12-18T14:59:59Z is 2026-12-18T23:59:59+09:00
        expect(kstDayString(Date.parse('2026-12-18T14:59:59Z'))).toBe('2026-12-18')
    })

    it('sends an anonymous ping with platform/version/lang and persists clientId + daily dedupe stamp', async () => {
        fetchMock.mockResolvedValue({ ok: true })
        const ok = await sendActiveUserPing({
            platform: 'android',
            version: '1.3.5',
            lang: 'ko',
            endpoint: 'https://example.workers.dev',
            force: true,
        })
        expect(ok).toBe(true)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [url, init] = fetchMock.mock.calls[0]
        expect(url).toBe('https://example.workers.dev/api/telemetry/ping')
        const body = JSON.parse(init.body)
        expect(body.platform).toBe('android')
        expect(body.version).toBe('1.3.5')
        expect(body.lang).toBe('ko')
        expect(typeof body.clientId).toBe('string')
        expect(body.clientId.length).toBeGreaterThanOrEqual(16)
        expect(localStorage.getItem('risupost.telemetry.id.v1')).toBe(body.clientId)
        expect(localStorage.getItem('risupost.telemetry.lastPing.v1')).toContain(':android:1.3.5')
    })

    it('persists opt-out preference', () => {
        expect(telemetryState.enabled).toBe(true)
        setTelemetryEnabled(false)
        expect(telemetryState.enabled).toBe(false)
        expect(localStorage.getItem('risupost.telemetry.optOut.v1')).toBe('1')
        setTelemetryEnabled(true)
        expect(telemetryState.enabled).toBe(true)
        expect(localStorage.getItem('risupost.telemetry.optOut.v1')).toBeNull()
    })
})
