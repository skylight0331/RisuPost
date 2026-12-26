import { afterEach, expect, it, vi } from 'vitest'
import { appUpdate, startAppUpdate, startVersionSwitch } from './appUpdate.svelte'
import { compareSemver } from './appUpdateModel'

const mocks = vi.hoisted(() => ({
    kind: 'android',
    flush: vi.fn(async () => true),
    sync: vi.fn(async (_path: string, _body: {hold: boolean}) => ({ok: true, data: {ok: true}}))
}))
vi.mock('../globalApi.svelte', () => ({ flushSaves: mocks.flush, forageStorage: { createAuth: vi.fn(async () => 'test') } }))
vi.mock('../sync/deviceSyncStatus.svelte', () => ({syncApi: mocks.sync, deviceSyncState: {status: {syncing: true}}}))
vi.mock('../process/generationState', async () => ({isAnyGenerating: (await import('svelte/store')).writable(false)}))
vi.mock('../stores.svelte', async () => ({newStorageFormatBlocking: (await import('svelte/store')).writable(false)}))
vi.mock('./shell', () => ({appShellKind: () => mocks.kind}))
vi.mock('src/lang', () => ({language: {appUpdate: {notifyTitle: String, notifyBody: String, errors: { INSTALL_FAILED: 'install failed' }}}}))
vi.mock('../notifications/center.svelte', () => ({notify: vi.fn()}))

afterEach(() => {
    mocks.kind = 'android'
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

it.each(['update', 'switch'])('keeps the sync lease during a long Windows %s dialog and releases it on cancel', async action => {
    vi.useFakeTimers()
    mocks.kind = 'windows'
    vi.stubGlobal('__RISUPOST_SHELL__', { token: 'test' })
    let answer!: (response: Response) => void
    const prompt = new Promise<Response>(resolve => { answer = resolve })
    const status = { supported: true, platform: 'windows', current: '1.5.1', phase: 'available', available: { version: '1.5.2' } }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.endsWith('/update') ? Response.json(status) : prompt))
    const call = action === 'update' ? startAppUpdate() : startVersionSwitch('1.5.0')
    await vi.advanceTimersByTimeAsync(125_000)
    expect(mocks.sync.mock.calls.filter(([, arg]) => arg.hold).length).toBeGreaterThanOrEqual(3)
    expect(mocks.sync.mock.calls.some(([, arg]) => !arg.hold)).toBe(false)
    if (action === 'switch') expect(appUpdate.switchingVersion).toBe('1.5.0')
    answer(Response.json({ status: 'cancelled' }))
    await call
    await vi.advanceTimersByTimeAsync(3_000)
    expect(appUpdate.switchingVersion).toBeNull()
    expect(mocks.sync).toHaveBeenLastCalledWith('/api/sync/update-hold', { hold: false })
})

it('retains a switch failure when the shell falls back to an available update', async () => {
    vi.useFakeTimers()
    mocks.kind = 'windows'
    vi.stubGlobal('__RISUPOST_SHELL__', { token: 'test' })
    const status = { supported: true, platform: 'windows', current: '1.5.1', phase: 'available', available: { version: '1.5.2' } }
    const fetch = vi.fn()
        .mockResolvedValueOnce(Response.json(status))
        .mockResolvedValueOnce(Response.json({ status: 'started' }))
        .mockResolvedValueOnce(Response.json({ ...status, error: { code: 'INSTALL_FAILED' } }))
    vi.stubGlobal('fetch', fetch)
    await startVersionSwitch('1.5.0')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(appUpdate.switchNotice).toBe('install failed')
    expect(appUpdate.switchingVersion).toBeNull()
    expect(mocks.sync).toHaveBeenLastCalledWith('/api/sync/update-hold', { hold: false })
})
