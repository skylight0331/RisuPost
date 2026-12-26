import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { originalPositionFor, destroy, MockSourceMapConsumer } = vi.hoisted(() => {
    const originalPositionFor = vi.fn()
    const destroy = vi.fn()
    const MockSourceMapConsumer = Object.assign(
        vi.fn(function MockSourceMapConsumer() {
            return {
                originalPositionFor,
                destroy
            }
        }),
        {
            initialize: vi.fn()
        }
    )

    return {
        originalPositionFor,
        destroy,
        MockSourceMapConsumer
    }
})

vi.mock('source-map', () => ({
    SourceMapConsumer: MockSourceMapConsumer
}))

import { translateStackTrace } from './sourcemap'

describe('translateStackTrace', () => {
    const fetchMock = vi.fn()

    beforeEach(() => {
        vi.stubGlobal('location', new URL('http://localhost:4173/'))
        originalPositionFor.mockReset()
        destroy.mockReset()
        MockSourceMapConsumer.mockClear()
        MockSourceMapConsumer.initialize.mockClear()
        fetchMock.mockReset()
        vi.stubGlobal('fetch', fetchMock)
    })

    afterEach(() => {
        vi.unstubAllEnvs()
        vi.unstubAllGlobals()
    })

    it('looks up production frames locally, leaves vendor frames alone and fetches each bundle once', async () => {
        vi.stubEnv('PROD', true)
        fetchMock.mockResolvedValue({
            ok: true,
            json: async () => ({ files: ['src/ts/plugins/apiV3/factory.ts'], lines: { 660: [41, 0, 747, 90, -1, 0, 2553, 0, 905] } }),
        })
        const url = 'http://localhost:4173/assets/plugins.svelte-Cv2_vsf4.js'
        const trace = ['Error: test', ...[41, 42, 91, 2554].map(column => '    at ' + url + ':660:' + column)]
        const result = await translateStackTrace(trace.join('\n'))
        expect(result.didTranslate).toBe(true)
        expect(result.stackTrace.split('\n')).toEqual([
            trace[0], trace[1], '    at src/ts/plugins/apiV3/factory.ts:747', trace[3], '    at src/ts/plugins/apiV3/factory.ts:905',
        ])
        expect(fetchMock).toHaveBeenCalledOnce()
        expect(fetchMock).toHaveBeenCalledWith(url + '.frames.json', expect.objectContaining({ mode: 'same-origin' }))
        expect(MockSourceMapConsumer).not.toHaveBeenCalled()
    })

    it('does not issue requests to foreign hosts or arbitrary local routes from a plugin stack', async () => {
        const trace = 'at https://other.example/assets/x.js:1:2\nat http://localhost:4173/api/test.js:1:2'
        expect((await translateStackTrace(trace)).didTranslate).toBe(false)
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('returns translated stack frames when sourcemaps resolve', async () => {
        fetchMock.mockResolvedValue({
            ok: true,
            json: async () => ({})
        })
        originalPositionFor.mockReturnValue({
            source: 'src/lib/Others/AlertComp.svelte',
            line: 214,
            column: 15,
            name: 'loadTranslatedTrace'
        })

        const result = await translateStackTrace(`Error: boom
    at loadTranslatedTrace (http://localhost:4173/assets/index-abc123.js:10:15)`)

        expect(result).toEqual({
            stackTrace: `Error: boom
    at loadTranslatedTrace (src/lib/Others/AlertComp.svelte:214:15)`,
            didTranslate: true
        })
        expect(fetchMock).toHaveBeenCalledWith('http://localhost:4173/assets/index-abc123.js.map', expect.any(Object))
        expect(destroy).toHaveBeenCalledTimes(1)
    })

    it('falls back to the original stack trace when sourcemap fetch fails', async () => {
        fetchMock.mockResolvedValue({
            ok: false,
            status: 404,
            statusText: 'Not Found'
        })

        const stackTrace = `Error: boom
    at loadTranslatedTrace (http://localhost:4173/assets/index-abc123.js:10:15)`
        const result = await translateStackTrace(stackTrace)

        expect(result).toEqual({
            stackTrace,
            didTranslate: false
        })
    })

    it('falls back immediately when the stack trace has no sourcemap-backed frames', async () => {
        const stackTrace = `Error: boom
    at loadTranslatedTrace (webpack-internal://src/lib/Others/AlertComp.svelte:10:15)`
        const result = await translateStackTrace(stackTrace)

        expect(fetchMock).not.toHaveBeenCalled()
        expect(result).toEqual({
            stackTrace,
            didTranslate: false
        })
    })
})
