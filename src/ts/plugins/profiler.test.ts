import { beforeEach, describe, expect, it } from 'vitest'
import {
    computePluginHealth,
    pluginProfilerState,
    publishPluginProfiler,
    recordPluginCall,
    recordPluginLoadEnd,
    recordPluginLoadStart,
    recordPluginUnload,
    resetPluginProfiler,
} from './profiler.svelte'

describe('plugin profiler', () => {
    beforeEach(() => {
        resetPluginProfiler()
    })

    it('tracks load time, call counts, max execution ms, and errors', () => {
        const t0 = recordPluginLoadStart('TestPlugin', '3.0', 2048)
        recordPluginLoadEnd('TestPlugin', t0)
        recordPluginCall('TestPlugin', 'api', 12.4)
        recordPluginCall('TestPlugin', 'callback', 640.2)
        publishPluginProfiler()

        expect(pluginProfilerState.snapshot).toHaveLength(1)
        const m = pluginProfilerState.snapshot[0]
        expect(m.apiCalls).toBe(1)
        expect(m.callbackCalls).toBe(1)
        expect(m.maxExecMs).toBeCloseTo(640.2, 1)
        expect(computePluginHealth(m)).toBe('slow')

        recordPluginCall('TestPlugin', 'api', 5, new Error('boom'))
        publishPluginProfiler()
        expect(pluginProfilerState.snapshot[0].errors).toBe(1)
        expect(pluginProfilerState.snapshot[0].lastError).toBe('boom')
        expect(computePluginHealth(pluginProfilerState.snapshot[0])).toBe('error')

        recordPluginUnload('TestPlugin')
        publishPluginProfiler()
        expect(pluginProfilerState.snapshot[0].status).toBe('stopped')
    })

    it('flags high listener or live instance counts as warning', () => {
        const t0 = recordPluginLoadStart('HealthyPlugin', '3.0', 512)
        recordPluginLoadEnd('HealthyPlugin', t0)
        publishPluginProfiler()
        const m = pluginProfilerState.snapshot[0]
        expect(computePluginHealth(m, { listeners: 2, liveInstances: 10 })).toBe('healthy')
        expect(computePluginHealth(m, { listeners: 60, liveInstances: 10 })).toBe('warning')
        expect(computePluginHealth(m, { listeners: 2, liveInstances: 600 })).toBe('warning')
    })
})
