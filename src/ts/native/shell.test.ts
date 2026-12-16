import { afterEach, expect, it, vi } from 'vitest'
import { appShellKind, startAppShell } from './shell'
import { appUpdateSupported } from './appUpdate.svelte'

vi.mock('../globalApi.svelte', () => ({ forageStorage: { createAuth: async () => 'test' } }))
vi.mock('src/lang', () => ({ language: {} }))
vi.mock('../alert', () => ({ alertConfirm: vi.fn(), notifyError: vi.fn() }))
vi.mock('../stores.svelte', async () => ({ newStorageFormatBlocking: (await import('svelte/store')).writable(false) }))

afterEach(() => vi.unstubAllGlobals())

it('polls Finder imports on macOS and keeps the Windows installer disabled', async () => {
    vi.stubGlobal('__RISUPOST_SHELL__', { token: 'test', platform: 'macos' })
    const fetch = vi.fn(async () => new Response(null, { status: 404 }))
    vi.stubGlobal('fetch', fetch)
    expect(appShellKind()).toBe('macos')
    expect(appUpdateSupported()).toBe(false)
    startAppShell()
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/app/page-events', expect.anything()))
})

it('keeps the previous desktop, iOS and browser detection paths', () => {
    expect(appShellKind()).toBeNull()
    vi.stubGlobal('__RISUPOST_SHELL__', { token: 'test', platform: 'linux' })
    expect(appShellKind()).toBe('linux')
    expect(appUpdateSupported()).toBe(false)
    vi.stubGlobal('__RISUPOST_SHELL__', { token: 'test' })
    expect(appShellKind()).toBe('windows')
    expect(appUpdateSupported()).toBe(true)
    vi.stubGlobal('webkit', { messageHandlers: { risupostIOS: { postMessage: vi.fn() } } })
    expect(appShellKind()).toBe('ios')
})
