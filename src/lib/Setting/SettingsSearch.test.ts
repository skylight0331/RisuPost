import { test, expect, vi } from 'vitest'
import { mount, tick, unmount } from 'svelte'
import SettingsSearch from './SettingsSearch.svelte'
import { navigateToSearchResult } from 'src/ts/setting/searchIndex'
vi.mock('src/lang', () => ({ language: { searchSettingsPlaceholder: 'Find' } }))
vi.mock('src/ts/model/modellist', () => ({ getModelInfo: () => ({}) }))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} } }))
vi.mock('src/ts/setting/searchIndex', () => ({
    searchSettings: (q: string) => q ? [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }] : [],
    navigateToSearchResult: vi.fn(),
}))

test('settings search ignores IME confirmation and selects the highlighted result', async () => {
    const app = mount(SettingsSearch, { target: document.body, props: { open: true } })
    try {
        await vi.waitFor(() => expect(document.querySelector('[role=combobox]')).toBeTruthy())
        const input = document.querySelector<HTMLInputElement>('[role=combobox]')!
        input.value = 'search'
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await tick()
        const press = (key: string, isComposing = false) => input.dispatchEvent(new KeyboardEvent('keydown', { key, isComposing, bubbles: true, cancelable: true }))
        press('Enter', true)
        expect(navigateToSearchResult).not.toHaveBeenCalled()
        press('ArrowDown')
        await tick()
        expect(document.querySelector('[aria-selected=true]')?.textContent?.trim()).toBe('B')
        press('Enter')
        expect(navigateToSearchResult).toHaveBeenCalledWith(expect.objectContaining({ key: 'b' }))
    } finally {
        await unmount(app)
    }
})
