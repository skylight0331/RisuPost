import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
    BACK_ANSWER_WAIT_MS, backToPluginOverlay, fullscreenPluginFrames, hideFullscreenPluginFrame, isFullscreenPluginFrameShown,
    noteFullscreenPluginFrameShown, PLUGIN_BACK_MESSAGE, PLUGIN_BACK_RESULT, PLUGIN_HIDDEN_MESSAGE, resetPluginBack,
    setForceHideRecovery, setPermissionPromptDismiss, topFullscreenPluginFrame,
} from './pluginOverlays'

function frame(display = 'block') {
    const f = document.createElement('iframe')
    f.style.display = display
    document.body.appendChild(f)
    fullscreenPluginFrames.add(f)
    const post = vi.fn()
    const win = { postMessage: post }
    Object.defineProperty(f, 'contentWindow', { value: win })
    const lastRequest = () => post.mock.calls.map(c => c[0]).filter(m => m.type === PLUGIN_BACK_MESSAGE).at(-1)
    const reply = (id: string, handled: boolean, source: unknown = win) => {
        const ev = new MessageEvent('message', { data: { type: PLUGIN_BACK_RESULT, id, handled } })
        Object.defineProperty(ev, 'source', { value: source })
        window.dispatchEvent(ev)
    }
    /** The bridge's answer to the last back request. */
    const answer = (handled: boolean) => reply(lastRequest().id, handled)
    const backs = () => post.mock.calls.filter(c => c[0].type === PLUGIN_BACK_MESSAGE).length
    const hiddenTold = () => post.mock.calls.some(c => c[0].type === PLUGIN_HIDDEN_MESSAGE)
    const recover = vi.fn()
    setForceHideRecovery(f, recover)
    /** What v3's showContainer('fullscreen') does. */
    const show = () => { const was = isFullscreenPluginFrameShown(f); f.style.display = 'block'; noteFullscreenPluginFrameShown(f, was) }
    return { f, post, win, answer, reply, lastRequest, backs, hiddenTold, recover, show }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
    for (const f of fullscreenPluginFrames) { resetPluginBack(f); f.remove() }
    fullscreenPluginFrames.clear()
    setPermissionPromptDismiss(null)
    vi.useRealTimers()
})

describe('back key and plugin overlays (0.7.4)', () => {
    test('nothing shown: back is not used here', () => {
        expect(topFullscreenPluginFrame()).toBe(null)
        expect(backToPluginOverlay()).toBe(false)
    })

    test('hidden or removed frames do not count; the later frame covers the earlier one', () => {
        const hidden = frame('none')
        const gone = frame(); gone.f.remove()
        expect(backToPluginOverlay()).toBe(false)
        expect(hidden.post).not.toHaveBeenCalled()
        const first = frame()
        const second = frame()
        expect(topFullscreenPluginFrame()).toBe(second.f)
        backToPluginOverlay()
        expect(second.backs()).toBe(1)
        expect(first.post).not.toHaveBeenCalled()
    })

    test('not handled: Escape first, the app hides the frame at the next press', () => {
        const p = frame()
        expect(backToPluginOverlay(1000)).toBe(true)
        expect(p.backs()).toBe(1)
        p.answer(false)
        expect(p.f.style.display).toBe('block')
        expect(p.recover).not.toHaveBeenCalled()
        expect(backToPluginOverlay(5000)).toBe(true)
        expect(p.f.style.display).toBe('none')
        expect(fullscreenPluginFrames.has(p.f)).toBe(false)
        expect(p.hiddenTold()).toBe(true)
        expect(p.recover).toHaveBeenCalledTimes(1)
        expect(p.backs()).toBe(1)
        // Nothing left: back goes on to the app.
        expect(backToPluginOverlay(5100)).toBe(false)
    })

    test('handled: the plugin keeps its screen and gets every press', () => {
        const p = frame()
        for (const t of [1000, 4000, 7000, 10000]) {
            expect(backToPluginOverlay(t)).toBe(true)
            p.answer(true)
        }
        expect(p.backs()).toBe(4)
        expect(p.f.style.display).toBe('block')
        expect(p.recover).not.toHaveBeenCalled()
    })

    test('no answer within the wait counts as not handled', () => {
        const p = frame()
        backToPluginOverlay(1000)
        vi.advanceTimersByTime(BACK_ANSWER_WAIT_MS + 10)
        backToPluginOverlay(5000)
        expect(p.f.style.display).toBe('none')
        expect(p.recover).toHaveBeenCalledTimes(1)
    })

    test('review B: a second press while the answer is awaited is only spent, a handling plugin keeps its screen', () => {
        const p = frame()
        backToPluginOverlay(1000)
        expect(backToPluginOverlay(1200)).toBe(true)
        expect(p.f.style.display).toBe('block')
        expect(p.backs()).toBe(1)
        p.answer(true)
        expect(p.recover).not.toHaveBeenCalled()
        // A plugin that ignores back: the press after the answer hides it.
        const q = frame()
        backToPluginOverlay(9000)
        backToPluginOverlay(9100)
        q.answer(false)
        expect(q.f.style.display).toBe('block')
        backToPluginOverlay(12000)
        expect(q.f.style.display).toBe('none')
    })

    test('review C: a late "handled" answer is still taken', () => {
        const p = frame()
        backToPluginOverlay(1000)
        vi.advanceTimersByTime(BACK_ANSWER_WAIT_MS + 100)
        p.answer(true)
        backToPluginOverlay(5000)
        expect(p.f.style.display).toBe('block')
        expect(p.recover).not.toHaveBeenCalled()
        expect(p.backs()).toBe(2)
    })

    test('answers from another source, or to an older request, are refused', () => {
        const p = frame()
        backToPluginOverlay(1000)
        const first = p.lastRequest().id
        p.reply(first, true, { postMessage() {} })
        vi.advanceTimersByTime(BACK_ANSWER_WAIT_MS + 10)
        // Still counted as not handled: the next press hides.
        backToPluginOverlay(5000)
        expect(p.f.style.display).toBe('none')
        // Older request id.
        const q = frame()
        backToPluginOverlay(9000); const old = q.lastRequest().id; q.answer(true)
        backToPluginOverlay(12000)
        q.reply(old, true)
        vi.advanceTimersByTime(BACK_ANSWER_WAIT_MS + 10)
        backToPluginOverlay(15000)
        expect(q.f.style.display).toBe('none')
    })

    test('handled but never closing: pressed 3 times within 2 s, it is hidden', () => {
        const p = frame()
        backToPluginOverlay(1000); p.answer(true)
        backToPluginOverlay(1800); p.answer(true)
        expect(p.f.style.display).toBe('block')
        backToPluginOverlay(2600)
        expect(p.f.style.display).toBe('none')
        expect(p.backs()).toBe(2)
        // Spread-out presses are not a burst.
        const q = frame()
        for (const t of [10000, 11500, 13000, 14500]) { backToPluginOverlay(t); q.answer(true) }
        expect(q.f.style.display).toBe('block')
        // Three quick presses with no answer in time also hide.
        const r = frame()
        backToPluginOverlay(20000); backToPluginOverlay(20200); backToPluginOverlay(20400)
        expect(r.f.style.display).toBe('none')
    })

    test('review A: re-showing an already shown frame does not undo the safeguard', () => {
        const p = frame()
        for (let i = 0; i < 10 && p.f.style.display === 'block'; i++) {
            backToPluginOverlay(1000 + i * 100)
            p.answer(true)
            p.show()
        }
        expect(p.recover).toHaveBeenCalled()
        // Re-showing while shown keeps a "not handled" too.
        const q = frame()
        backToPluginOverlay(9000); q.answer(false); q.show()
        backToPluginOverlay(12000)
        expect(q.f.style.display).toBe('none')
    })

    test('hidden then shown again: answers start over, recent presses still count', () => {
        const p = frame()
        backToPluginOverlay(1000); p.answer(false)
        // The plugin closes itself (its hideContainer) and later opens again.
        hideFullscreenPluginFrame(p.f)
        p.show()
        backToPluginOverlay(5000)
        expect(p.f.style.display).toBe('block')
        expect(p.backs()).toBe(2)
        p.answer(true)
        // Hidden by the app, shown again at once by the plugin: the burst goes on.
        const q = frame()
        backToPluginOverlay(9000); q.answer(true)
        backToPluginOverlay(9300); q.answer(true)
        backToPluginOverlay(9600)
        expect(q.f.style.display).toBe('none')
        q.show()
        backToPluginOverlay(9900)
        expect(q.f.style.display).toBe('none')
        expect(q.recover).toHaveBeenCalledTimes(2)
    })

    test('an open permission dialog is dismissed first, once', () => {
        const p = frame()
        const dismiss = vi.fn()
        setPermissionPromptDismiss(dismiss)
        expect(backToPluginOverlay()).toBe(true)
        expect(dismiss).toHaveBeenCalledTimes(1)
        expect(p.post).not.toHaveBeenCalled()
        expect(backToPluginOverlay()).toBe(true)
        expect(dismiss).toHaveBeenCalledTimes(1)
        expect(p.backs()).toBe(1)
    })
})
