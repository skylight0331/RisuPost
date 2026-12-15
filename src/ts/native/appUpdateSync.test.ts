import { afterEach, expect, it, vi } from 'vitest'
import { appUpdate, startAppUpdate } from './appUpdate.svelte'
import { compareSemver } from './appUpdateModel'

const mocks = vi.hoisted(() => ({
    flush: vi.fn(async () => true),
    sync: vi.fn(async (_path: string, _body: {hold: boolean}) => ({ok: true, data: {ok: true}}))
}))
vi.mock('../globalApi.svelte', () => ({ flushSaves: mocks.flush, forageStorage: {} }))
vi.mock('../sync/deviceSyncStatus.svelte', () => ({syncApi: mocks.sync, deviceSyncState: {status: {syncing: true}}}))
vi.mock('../process/generationState', async () => ({isAnyGenerating: (await import('svelte/store')).writable(false)}))
vi.mock('../stores.svelte', async () => ({newStorageFormatBlocking: (await import('svelte/store')).writable(false)}))
vi.mock('./shell', () => ({appShellKind: () => 'android'}))
vi.mock('src/lang', () => ({language: {appUpdate: {notifyTitle: String, notifyBody: String}}}))
vi.mock('../notifications/center.svelte', () => ({notify: vi.fn()}))

afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
})

it('orders the hotfix between the two regular versions', () => {
    expect(compareSemver('0.10.3','0.10.4-1')).toBeLessThan(0)
    expect(compareSemver('0.10.4-1','0.10.4')).toBeLessThan(0)
})

it('flushes, pauses active sync once and releases it on cancellation', async () => {
    vi.useFakeTimers()
    const startUpdate = vi.fn(() => JSON.stringify({status:'cancelled'}))
    vi.stubGlobal('RisuPostApp', {
        updateStatus: () => JSON.stringify({ supported:true, platform:'android', current:'0.10.3',
            phase:'available', available:{version:'0.10.4-1'}, testBuild:false }),
        startUpdate,
    })
    mocks.flush.mockResolvedValueOnce(false)
    await startAppUpdate()
    expect(appUpdate.blocked).toBe('unsaved')
    expect(mocks.sync).not.toHaveBeenCalled()
    await Promise.all([startAppUpdate(), startAppUpdate()])
    expect(startUpdate).toHaveBeenCalledOnce()
    expect(mocks.sync).toHaveBeenCalledWith('/api/sync/update-hold', {hold:true})
    expect(mocks.sync.mock.invocationCallOrder[0]).toBeLessThan(startUpdate.mock.invocationCallOrder[0])
    await vi.advanceTimersByTimeAsync(550)
    expect(mocks.sync).toHaveBeenLastCalledWith('/api/sync/update-hold', {hold:false})
})
