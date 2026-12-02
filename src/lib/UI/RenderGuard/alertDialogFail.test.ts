// @vitest-environment happy-dom

// 0.8.3 browser check: alertConfirm with a message whose toString throws
// once left the 'ask' dialog open with its buttons gone (the one boundary
// then wrapped body and footer alike; Esc is off for confirm dialogs), the
// page locked (body pointer-events/overflow) and the next alertConfirm
// stuck behind it. Now each part has its own boundary and a failure
// closes the dialog like its "no" button. dialogLock.test.ts did not see
// it: it closed its dialogs through the open prop, never with a button
// inside the failed part, and never left the store asking.

import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { get } from 'svelte/store'

const addLog = vi.hoisted(() => vi.fn())
vi.mock('src/ts/log', () => ({ addLog }))
vi.mock('src/ts/log-capture', () => ({ nativeConsoleError: () => {} }))

import AlertLike from './__fixtures__/AlertLike.svelte'
import { askStore } from './__fixtures__/alertState'

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function settle(ms: number) { flushSync(); await tick(); await wait(ms); flushSync() }
const bodyStyle = () => document.body.getAttribute('style') ?? ''
const locked = () => /pointer-events:\s*none/.test(bodyStyle()) || /overflow:\s*hidden/.test(bodyStyle())

let inst: ReturnType<typeof mount> | null = null
afterEach(() => {
    if (inst) unmount(inst)
    inst = null
    askStore.set({ type: 'none', msg: '' })
    document.body.innerHTML = ''
    document.body.removeAttribute('style')
})

describe('a confirm dialog whose message throws on first draw', () => {
    it('closes as "no", releases the page, and the next confirm works', async () => {
        const target = document.createElement('div')
        document.body.appendChild(target)
        inst = mount(AlertLike, { target })
        await settle(50)

        let calls = 0
        const msg = { toString() { calls++; if (calls === 1) throw new Error('first toString'); return 'second' } }
        askStore.set({ type: 'ask', msg })
        await settle(400)

        expect(calls).toBeGreaterThan(0)
        expect(addLog).toHaveBeenCalledWith(expect.objectContaining({ message: '[dialog] first toString' }))
        expect(get(askStore)).toEqual({ type: 'none', msg: 'no' })
        expect(document.querySelector('[role="alertdialog"]')).toBeNull()
        expect(locked()).toBe(false)

        // The next confirm opens and its "yes" closes it.
        askStore.set({ type: 'ask', msg: 'plain question' })
        await settle(50)
        expect(document.querySelector('.ask-body')?.textContent).toBe('plain question')
        expect(locked()).toBe(true)
        ;(document.querySelector('.ask-yes') as HTMLButtonElement).click()
        await settle(400)
        expect(get(askStore).msg).toBe('yes')
        expect(document.querySelector('[role="alertdialog"]')).toBeNull()
        expect(locked()).toBe(false)
    })
})
