import { describe, expect, test, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'

vi.mock('src/ts/gui/tooltip', () => ({ tooltipRight: () => ({ destroy() {} }) }))

import SidebarAvatar from './SidebarAvatar.svelte'

// Review 0.7.5 (A-9): only the rail lets right-clicks through to its app menu;
// other uses (home recent chats, folder settings preview) keep blocking the
// browser menu as before.
describe('SidebarAvatar right-click', () => {
    function rightClick(props: Record<string, unknown>) {
        document.body.innerHTML = ''
        const target = document.createElement('div')
        document.body.appendChild(target)
        const app = mount(SidebarAvatar, { target, props: { rounded: false, src: '', name: 'n', ...props } as any })
        flushSync()
        const el = target.querySelector('.avatar')!
        const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 })
        el.dispatchEvent(ev)
        unmount(app)
        return ev.defaultPrevented
    }

    test('default: blocks the browser menu, as before 0.7.5', () => {
        expect(rightClick({})).toBe(true)
    })
    test('rail (appMenu): the event goes on to the rail menu', () => {
        expect(rightClick({ appMenu: true })).toBe(false)
    })
    test('a caller with its own handler still gets it', () => {
        const seen = vi.fn()
        expect(rightClick({ appMenu: true, oncontextmenu: seen })).toBe(true)
        expect(seen).toHaveBeenCalledOnce()
    })
})
