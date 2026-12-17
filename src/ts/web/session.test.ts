import { afterEach, expect, it, vi } from 'vitest'
import { enterWebLibrary } from './session'
import { vault } from './vault'
import { offerRegionLink } from '../../lib/Region/relay'

vi.mock('./vault', () => ({
    databaseName:'fixture', vault:{claim:vi.fn().mockResolvedValue(true)}
}))
vi.mock('../../lib/Region/relay', () => ({offerRegionLink:vi.fn()}))

const before = location.href
afterEach(() => {
    window.dispatchEvent(new Event('pagehide'))
    document.body.innerHTML = ''
    history.replaceState(null, '', before)
    vi.unstubAllGlobals()
    vi.useRealTimers()
    vi.clearAllMocks()
})

it('offers the link once without claiming the database while a different tab owns the web lock', async () => {
    vi.useFakeTimers()
    history.replaceState(null, '', '#risuregion?sort=downloads')
    document.body.innerHTML = '<p id="startup-progress"></p>'
    const status = document.getElementById('startup-progress')!
    let acquire: () => void
    const ready = new Promise<void>(resolve => acquire = resolve)
    const request = vi.fn(async (_:string, callback: () => Promise<void>) => { await ready; await callback() })
    vi.stubGlobal('navigator', {language:'ko-KR', locks:{request}})
    const stop = vi.fn()
    vi.mocked(offerRegionLink).mockReturnValue(stop)
    const entering = enterWebLibrary()
    await vi.advanceTimersByTimeAsync(300)
    expect(offerRegionLink).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(500)
    expect(offerRegionLink).toHaveBeenCalledWith('#risuregion?sort=downloads',expect.any(Function))
    expect(status.dataset.waitingForTab).toBe('true')
    expect(status.textContent).toContain('다른 탭')
    vi.mocked(offerRegionLink).mock.calls[0][1]()
    await vi.advanceTimersByTimeAsync(6000)
    expect(status.textContent).toContain('기존 RisuPost 탭에 보냈어요')
    expect(vault.claim).not.toHaveBeenCalled()
    expect(offerRegionLink).toHaveBeenCalledTimes(1)
    acquire!()
    await entering
    expect(vault.claim).toHaveBeenCalledWith(true)
    expect(status.dataset.waitingForTab).toBeUndefined()
    expect(stop).toHaveBeenCalledOnce()
})

it('does not send a second copy when the app acquires the web lock immediately', async () => {
    vi.useFakeTimers()
    history.replaceState(null, '', '#risuregion?explore=1')
    vi.stubGlobal('navigator', {language:'en',locks:{request: (_:string,run:()=>Promise<void>) => run()}})
    await enterWebLibrary()
    await vi.advanceTimersByTimeAsync(1100)
    expect(vault.claim).toHaveBeenCalledOnce()
    expect(offerRegionLink).not.toHaveBeenCalled()
})
