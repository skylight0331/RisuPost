// @vitest-environment happy-dom

// The 0.8.2 freeze, in the shape the browser repro had: a message root and
// the App root are scheduled in one batch, the message root first; the
// message reads `characters[selId].ttsMode` with selId -1 and throws.
// Mounted the 0.8.2 way (the message component itself) the App root never
// updates again; mounted through ChatRoot (what Chats.svelte mounts now)
// the error stays in the message and the App root goes on.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'

vi.mock('src/ts/log', () => ({ addLog: vi.fn() }))
vi.mock('src/ts/log-capture', () => ({ nativeConsoleError: () => {} }))
// Chat.svelte needs the whole app; the stand-in has its failing read.
vi.mock('./Chat.svelte', async () => ({ default: (await import('src/lib/UI/RenderGuard/__fixtures__/MessageLike.svelte')).default }))

import ChatRoot from './ChatRoot.svelte'
import MessageLike from 'src/lib/UI/RenderGuard/__fixtures__/MessageLike.svelte'
import AppLike from 'src/lib/UI/RenderGuard/__fixtures__/AppLike.svelte'
import { applied, fx } from 'src/lib/UI/RenderGuard/__fixtures__/state.svelte'

const mounted: ReturnType<typeof mount>[] = []
function mountRoot<T extends Record<string, any>>(component: any, props: Record<string, unknown> = {}) {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const inst = mount(component, { target, props }) as T
    mounted.push(inst)
    return { target, inst }
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    applied.length = 0
})

afterEach(() => {
    vi.useRealTimers()
    while (mounted.length) {
        try { unmount(mounted.pop()!) } catch { /* a frozen root */ }
    }
    fx.sel = 0
    try { flushSync() } catch { /* leftovers */ }
    document.body.innerHTML = ''
})

function deselectInOneRun(app: { target: HTMLElement }) {
    // One synchronous run, like selectedCharID.set(-1) and the UI that follows.
    fx.sel = -1
    return () => app.target.querySelector('.sel')!.textContent
}

describe('message root throws while the App root is in the same batch', () => {
    it('0.8.2 setup (message mounted bare): the App root freezes', () => {
        mountRoot(MessageLike, { idx: 3 })
        const app = mountRoot<{ toggle: () => void }>(AppLike)
        const shown = deselectInOneRun(app)
        expect(() => flushSync()).toThrow(/ttsMode/)
        expect(shown()).toBe('0')
        app.inst.toggle()
        flushSync()
        expect(app.target.querySelector('.open')!.textContent).toBe('false')
    })

    it('0.8.3 setup (ChatRoot): the App root keeps updating and the message shows a notice', async () => {
        const msg = mountRoot<{ updateStreamingDisplay: (s: any) => void, updateRerollTarget: (s: any) => void }>(ChatRoot, { idx: 3, message: 'hello', rawStreamingText: 'hello' })
        const app = mountRoot<{ toggle: () => void }>(AppLike)
        const shown = deselectInOneRun(app)
        expect(() => flushSync()).not.toThrow()
        expect(shown()).toBe('-1')
        app.inst.toggle()
        flushSync()
        expect(app.target.querySelector('.open')!.textContent).toBe('true')

        // ChatRoot redraws the message once on its own (autoRetry 1); it fails again.
        await tick()
        flushSync()
        expect(msg.target.querySelector('[data-render-guard]')).toBeNull()
        vi.advanceTimersByTime(250)
        await tick()
        flushSync()
        const notice = msg.target.querySelector('[data-render-guard="chat-message"]')
        expect(notice).not.toBeNull()
        expect(notice!.querySelector('pre')!.textContent).toBe('hello')
        // Chats.svelte keeps calling these on a failed message: no throw.
        expect(() => msg.inst.updateStreamingDisplay({ isOptimizedStreamingMessage: false, streamingOptimizationMode: 'off', rawStreamingText: 'hello!' })).not.toThrow()
        expect(() => msg.inst.updateRerollTarget({})).not.toThrow()
    })

    it('a redrawn message gets the newest streaming and reroll states, not the mount-time props', async () => {
        const msg = mountRoot<{ updateStreamingDisplay: (s: any) => void, updateRerollTarget: (s: any) => void }>(ChatRoot, { idx: 3, message: 'hello', rawStreamingText: 'hello' })
        flushSync()
        const first = Number(msg.target.querySelector('.tts')!.getAttribute('data-instance'))
        const reroll1 = { isLastMemory: true }
        msg.inst.updateRerollTarget(reroll1)
        expect(applied.at(-1)).toEqual({ instance: first, kind: 'reroll', state: reroll1 })

        // The message fails; while it is down, newer states keep arriving.
        fx.sel = -1
        flushSync()
        await tick()
        flushSync()
        const streaming = { isOptimizedStreamingMessage: false, streamingOptimizationMode: 'off', rawStreamingText: 'hello wor' }
        const reroll2 = { isLastMemory: false }
        msg.inst.updateStreamingDisplay(streaming)
        msg.inst.updateRerollTarget(reroll2)

        // Readable again before the quiet redraw: the new Chat gets the newest of both.
        fx.sel = 0
        vi.advanceTimersByTime(250)
        await tick()
        flushSync()
        const second = Number(msg.target.querySelector('.tts')!.getAttribute('data-instance'))
        expect(second).not.toBe(first)
        const toSecond = applied.filter(a => a.instance === second)
        expect(toSecond).toEqual([
            { instance: second, kind: 'streaming', state: streaming },
            { instance: second, kind: 'reroll', state: reroll2 },
        ])

        // And later calls still reach it directly.
        msg.inst.updateRerollTarget(reroll1)
        expect(applied.at(-1)).toEqual({ instance: second, kind: 'reroll', state: reroll1 })
    })

    it('"try again" also gives the newest states to the redrawn message', async () => {
        const msg = mountRoot<{ updateStreamingDisplay: (s: any) => void, updateRerollTarget: (s: any) => void }>(ChatRoot, { idx: 3, message: 'hello' })
        flushSync()
        fx.sel = -1
        flushSync()
        await tick(); flushSync()
        vi.advanceTimersByTime(250)
        await tick(); flushSync()
        const notice = msg.target.querySelector('[data-render-guard="chat-message"]')
        expect(notice).not.toBeNull()

        const reroll = { isLastMemory: true }
        msg.inst.updateRerollTarget(reroll)
        fx.sel = 0
        ;(notice!.querySelector('button') as HTMLButtonElement).click()
        await tick(); flushSync()
        const inst = Number(msg.target.querySelector('.tts')!.getAttribute('data-instance'))
        expect(applied.filter(a => a.instance === inst)).toEqual([{ instance: inst, kind: 'reroll', state: reroll }])
    })
})
