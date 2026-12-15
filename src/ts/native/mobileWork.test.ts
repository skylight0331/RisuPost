import { afterEach, expect, it, vi } from 'vitest'
import { mobilePluginBoot, workReporter, setReplyRenewal, replyProgress } from './mobileWork'

afterEach(() => {
    setReplyRenewal()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

it('holds across chained generations and releases after the final save window', () => {
    vi.useFakeTimers()
    const send = vi.fn()
    const report = workReporter(send)
    report(true)
    report(false)
    vi.advanceTimersByTime(3500)
    report(true)
    vi.advanceTimersByTime(1000)
    expect(send.mock.calls).toEqual([[true]])
    report(false)
    vi.advanceTimersByTime(4000)
    expect(send.mock.calls).toEqual([[true], [false]])
})

it('skips exactly one boot after a killed plugin startup', async () => {
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', {
        getItem: storage.get.bind(storage), setItem: storage.set.bind(storage), removeItem: storage.delete.bind(storage),
    })
    const load = vi.fn(async () => {})
    void mobilePluginBoot(() => new Promise<void>(() => {}), vi.fn())
    expect(await mobilePluginBoot(load, vi.fn())).toBe(false)
    expect(await mobilePluginBoot(load, vi.fn())).toBe(true)
    expect(load).toHaveBeenCalledTimes(1)
    expect(storage.size).toBe(0)
})

it('releases native work on failure even without persistent storage', async () => {
    vi.stubGlobal('localStorage', undefined)
    const report = vi.fn()
    await expect(mobilePluginBoot(async () => { throw Error('failed') }, report)).rejects.toThrow('failed')
    expect(report.mock.calls).toEqual([[true], [false]])
})

it('only renews hidden replies on new progress, and stops after completion', () => {
    vi.useFakeTimers()
    vi.stubGlobal('document', { hidden: false })
    const renew = vi.fn()
    setReplyRenewal(renew)
    vi.advanceTimersByTime(300000)
    replyProgress()
    expect(renew).not.toHaveBeenCalled()
    vi.stubGlobal('document', { hidden: true })
    vi.advanceTimersByTime(300000)
    expect(renew).not.toHaveBeenCalled()
    replyProgress()
    replyProgress()
    expect(renew).toHaveBeenCalledTimes(1)
    setReplyRenewal()
    vi.advanceTimersByTime(300000)
    replyProgress()
    expect(renew).toHaveBeenCalledTimes(1)
})
