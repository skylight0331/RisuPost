// @vitest-environment happy-dom

// bits-ui locks the page (body pointer-events/overflow) while a dialog is
// open and releases it on close, in Dialog.Content's own cleanup. The render
// boundary sits inside Content, around the children (ShDialog and the other
// Sh* files), so a dialog whose body fails still opens and closes Content
// normally: the lock is released and the next dialog behaves.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'

vi.mock('src/ts/log', () => ({ addLog: vi.fn() }))
vi.mock('src/ts/log-capture', () => ({ nativeConsoleError: () => {} }))

import DialogHost from './__fixtures__/DialogHost.svelte'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function settle(ms: number) { flushSync(); await tick(); await wait(ms); flushSync() }
const bodyStyle = () => document.body.getAttribute('style') ?? ''
const locked = () => /pointer-events:\s*none/.test(bodyStyle()) || /overflow:\s*hidden/.test(bodyStyle())

type Host = { show: () => void, hide: () => void }
const mounted: ReturnType<typeof mount>[] = []
function mountHost(boom: boolean): Host {
    const target = document.createElement('div')
    document.body.appendChild(target)
    const inst = mount(DialogHost, { target, props: { boom } })
    mounted.push(inst)
    return inst as unknown as Host
}

afterEach(() => {
    while (mounted.length) { try { unmount(mounted.pop()!) } catch { /* ignore */ } }
    document.body.innerHTML = ''
    document.body.removeAttribute('style')
})

describe('a dialog whose body fails on first open', () => {
    it('control: two normal dialogs lock and release the page', async () => {
        const a = mountHost(false)
        const b = mountHost(false)
        await settle(50)
        a.show(); await settle(50)
        expect(locked()).toBe(true)
        a.hide(); await settle(400)
        expect(locked()).toBe(false)
        b.show(); await settle(50)
        expect(locked()).toBe(true)
        b.hide(); await settle(400)
        expect(locked()).toBe(false)
    })

    it('shows the notice inside the dialog, releases the lock on close, and leaves the next dialog working', async () => {
        const bad = mountHost(true)
        const good = mountHost(false)
        await settle(50)

        bad.show(); await settle(50)
        const notice = document.querySelector('[data-render-guard="dialog"]')
        expect(notice).not.toBeNull()
        // Inside the dialog's content, so it can be pressed while the page is locked.
        expect(notice!.closest('[role="dialog"]')).not.toBeNull()
        bad.hide(); await settle(400)
        expect(locked()).toBe(false)

        good.show(); await settle(50)
        expect(document.querySelector('.probe-body')?.textContent).toBe('ok')
        expect(locked()).toBe(true)
        good.hide(); await settle(400)
        expect(locked()).toBe(false)
    })

    it('a normal dialog opened over a failed one still releases the lock when both close', async () => {
        const bad = mountHost(true)
        const good = mountHost(false)
        await settle(50)
        bad.show(); await settle(50)
        good.show(); await settle(50)
        good.hide(); await settle(400)
        bad.hide(); await settle(400)
        expect(locked()).toBe(false)
    })
})
