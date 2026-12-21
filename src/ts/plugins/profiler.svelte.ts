export type PluginHealthLevel = 'healthy' | 'slow' | 'warning' | 'error'

export interface PluginHealthMetric {
    name: string
    apiVersion: string
    status: 'running' | 'stopped' | 'error'
    scriptBytes: number
    loadMs: number
    apiCalls: number
    callbackCalls: number
    totalExecMs: number
    maxExecMs: number
    errors: number
    lastError: string | null
    lastErrorAt: number | null
    loadedAt: number | null
}

const rawMetrics = new Map<string, PluginHealthMetric>()

export const pluginProfilerState = $state<{
    snapshot: PluginHealthMetric[]
    updatedAt: number
}>({
    snapshot: [],
    updatedAt: 0,
})

let flushTimer: ReturnType<typeof setTimeout> | null = null

function schedulePublish() {
    if (flushTimer) return
    flushTimer = setTimeout(() => {
        flushTimer = null
        publishPluginProfiler()
    }, 250)
}

export function publishPluginProfiler() {
    pluginProfilerState.snapshot = [...rawMetrics.values()]
        .map(m => ({ ...m }))
        .sort((a, b) => (b.errors - a.errors) || (b.maxExecMs - a.maxExecMs) || a.name.localeCompare(b.name))
    pluginProfilerState.updatedAt = Date.now()
}

function getOrCreate(name: string, apiVersion = '3.0', scriptBytes = 0): PluginHealthMetric {
    let m = rawMetrics.get(name)
    if (!m) {
        m = {
            name,
            apiVersion,
            status: 'stopped',
            scriptBytes,
            loadMs: 0,
            apiCalls: 0,
            callbackCalls: 0,
            totalExecMs: 0,
            maxExecMs: 0,
            errors: 0,
            lastError: null,
            lastErrorAt: null,
            loadedAt: null,
        }
        rawMetrics.set(name, m)
    } else {
        if (apiVersion) m.apiVersion = apiVersion
        if (scriptBytes > 0) m.scriptBytes = scriptBytes
    }
    return m
}

export function recordPluginLoadStart(name: string, apiVersion: string, scriptBytes: number): number {
    const m = getOrCreate(name, apiVersion, scriptBytes)
    m.status = 'running'
    m.loadedAt = Date.now()
    return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

export function recordPluginLoadEnd(name: string, startedAtMs: number, error?: unknown) {
    const m = getOrCreate(name)
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now()
    m.loadMs = Math.max(0, Math.round((now - startedAtMs) * 10) / 10)
    if (error) {
        m.status = 'error'
        m.errors += 1
        m.lastError = error instanceof Error ? error.message : String(error)
        m.lastErrorAt = Date.now()
    } else {
        m.status = 'running'
    }
    schedulePublish()
}

export function recordPluginCall(
    name: string | undefined,
    kind: 'api' | 'callback',
    durationMs: number,
    error?: unknown,
) {
    if (!name) return
    const m = getOrCreate(name)
    const ms = Math.max(0, Number.isFinite(durationMs) ? durationMs : 0)
    if (kind === 'api') m.apiCalls += 1
    else m.callbackCalls += 1
    m.totalExecMs += ms
    if (ms > m.maxExecMs) m.maxExecMs = Math.round(ms * 10) / 10
    if (error) {
        m.errors += 1
        m.lastError = error instanceof Error ? error.message : String(error)
        m.lastErrorAt = Date.now()
    }
    schedulePublish()
}

export function recordPluginUnload(name: string) {
    const m = rawMetrics.get(name)
    if (!m) return
    m.status = 'stopped'
    schedulePublish()
}

export function resetPluginProfiler() {
    rawMetrics.clear()
    publishPluginProfiler()
}

export function computePluginHealth(
    m: PluginHealthMetric,
    runtime?: { listeners?: number; liveInstances?: number },
): PluginHealthLevel {
    if (m.status === 'error' || m.errors > 0) return 'error'
    if (m.loadMs >= 1000 || m.maxExecMs >= 500) return 'slow'
    if ((runtime?.listeners ?? 0) > 50 || (runtime?.liveInstances ?? 0) > 500) return 'warning'
    return 'healthy'
}
