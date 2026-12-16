import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import PhoneConnection from './PhoneConnection.svelte'

const api = vi.hoisted(() => vi.fn())
vi.mock('src/ts/native/shell', () => ({ appApi: api }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: { language: 'ko' } } }))

const endpoint = '/api/app/phone-window'
const url = 'https://100.64.3.2:6137/'
const fingerprint = 'A041BEF3'.repeat(8)
const probe = {ok: true, data: {fingerprint}}
let component: ReturnType<typeof mount>

function render(desktop = true) {
    component = mount(PhoneConnection, {target: document.body, props: {desktop}})
    flushSync()
    const input = document.querySelector('input')!
    return {
        enter(value: string) {
            input.value = value
            input.dispatchEvent(new Event('input', {bubbles: true}))
            flushSync()
        },
        browser: document.querySelector('a')!,
        open: () => document.querySelector<HTMLButtonElement>('[data-testid="phone-open-app"]'),
        confirm: () => document.querySelector<HTMLButtonElement>('[data-testid="phone-confirm"]'),
    }
}

afterEach(async () => {
    await unmount(component)
    api.mockReset()
    localStorage.clear()
    sessionStorage.clear()
})

describe('phone server connection', () => {
    it('keeps browser access and only offers a native window in the desktop shell', () => {
        const ui = render(false)
        ui.enter('100.64.3.2')
        expect(ui.browser.href).toBe(url)
        expect(ui.browser.target).toBe('_blank')
        expect(ui.open()).toBeNull()
        ui.enter('https://100.64.3.2:6137/?password=secret')
        expect(ui.browser.hasAttribute('href')).toBe(false)
        expect(api).not.toHaveBeenCalled()
    })

    it('requires confirmation, invalidates it on edits and scopes reuse to the same running server', async () => {
        const ui = render()
        ui.enter('127.0.0.1')
        expect(ui.open().disabled).toBe(true)
        ui.enter('100.64.3.2')
        api.mockResolvedValueOnce(probe)
        ui.open().click()
        await vi.waitFor(() => expect(ui.confirm()).toBeTruthy())
        expect(api).toHaveBeenCalledWith(endpoint, {url})
        expect(document.querySelector('code').textContent.replaceAll(' ', '')).toBe(fingerprint)
        ui.enter('10.20.30.40')
        expect(ui.confirm()).toBeNull()
        ui.enter('100.64.3.2')
        api.mockResolvedValueOnce(probe).mockResolvedValueOnce({ok: true, data: {opened: true}})
        ui.open().click()
        await vi.waitFor(() => expect(ui.confirm()).toBeTruthy())
        ui.confirm().click()
        await vi.waitFor(() => expect(ui.open()?.disabled).toBe(false))
        expect(api).toHaveBeenLastCalledWith(endpoint, {url, fingerprint})
        expect(localStorage.getItem('rp:phone-address')).toBe(url)
        api.mockResolvedValueOnce({ok: true, data: {opened: true, focused: true}})
        ui.open().click()
        flushSync()
        await vi.waitFor(() => expect(ui.open()?.disabled).toBe(false))
        expect(api).toHaveBeenCalledTimes(4)
        expect(api).toHaveBeenLastCalledWith(endpoint, {url, fingerprint})
        expect(ui.confirm()).toBeNull()
        api.mockResolvedValueOnce({ok: false, status: 409, data: {error: 'changed'}})
            .mockResolvedValueOnce({ok: true, data: {fingerprint: 'B'.repeat(64)}})
        ui.open().click()
        await vi.waitFor(() => expect(ui.confirm()).toBeTruthy())
        expect(api).toHaveBeenCalledTimes(6)
        expect(api).toHaveBeenLastCalledWith(endpoint, {url})
        expect(sessionStorage.getItem('rp:verified-phone')).toBeNull()
    })

    it('stops when the certificate changes after the user checked it', async () => {
        const ui = render()
        ui.enter('100.64.3.2')
        api.mockResolvedValueOnce(probe).mockResolvedValueOnce({ok: false, status: 409, data: {error: 'changed'}})
        ui.open().click()
        await vi.waitFor(() => expect(ui.confirm()).toBeTruthy())
        ui.confirm().click()
        await vi.waitFor(() => expect(document.querySelector('[role=alert]')?.textContent).toContain('지문이 바뀌었어요'))
        expect(ui.confirm()).toBeNull()
        expect(sessionStorage.getItem('rp:verified-phone')).toBeNull()
    })
})
