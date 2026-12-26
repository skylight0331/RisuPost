import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { afterFirstPaint } from './firstPaint'

let hidden: boolean
let frame: FrameRequestCallback
beforeEach(() => {
    vi.useFakeTimers()
    hidden = false
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { frame = callback; return 1 }))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
})
afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

test('a minimized launch needs neither a timer nor an animation frame', async () => {
    hidden = true
    await afterFirstPaint()
    expect(requestAnimationFrame).not.toHaveBeenCalled()
})

test('a foreground launch yields the first paint then starts once', async () => {
    const start = vi.fn()
    void afterFirstPaint().then(start)
    frame(0)
    expect(start).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(start).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(500)
    expect(start).toHaveBeenCalledTimes(1)
})

test('a stalled frame or a visibility change both unblock startup', async () => {
    const start = vi.fn()
    void afterFirstPaint().then(start)
    await vi.advanceTimersByTimeAsync(150)
    expect(start).toHaveBeenCalledTimes(1)
    void afterFirstPaint().then(start)
    hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    await Promise.resolve()
    expect(start).toHaveBeenCalledTimes(2)
    expect(cancelAnimationFrame).toHaveBeenCalledTimes(2)
})
