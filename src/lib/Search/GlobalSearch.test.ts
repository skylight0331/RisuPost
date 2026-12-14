import { expect, test, vi } from 'vitest'
import { mount, tick, unmount } from 'svelte'
import GlobalSearch from './GlobalSearch.svelte'
import { searchChats, openSearchResult, type GlobalSearchPage } from './globalSearch'

vi.mock('src/lang', () => ({ language: { globalSearch: { title: 'Search', messageNo: String } } }))
vi.mock('src/ts/alert', () => ({ notifyError: vi.fn() }))
vi.mock('src/ts/util', () => ({ makeAgoText: String }))
vi.mock('./globalSearch', async () => ({
    globalSearchOpen: (await import('svelte/store')).writable(false),
    searchChats: vi.fn(),
    snippetSegments: () => [],
    openSearchResult: vi.fn(),
}))

test('changing a query drops old hits immediately and cancels outstanding requests', async () => {
    const app = mount(GlobalSearch, { target: document.body, props: { onClose: () => {} } })
    try {
        await vi.waitFor(() => expect(document.querySelector('input[type=search]')).toBeTruthy())
        const input = document.querySelector<HTMLInputElement>('input[type=search]')!
        const type = async (q: string) => {
            input.value = q
            input.dispatchEvent(new Event('input', { bubbles: true }))
            await tick()
        }
        const page: GlobalSearchPage = {
            results: [{
                chaId: 'c', characterName: 'First match', chatId: 'a', chatIndex: 0, chatName: 'Chat',
                messageIndex: 0, role: 'char', time: null, archived: false, trashed: false,
                snippet: { text: '', highlights: [], before: false, after: false },
            }],
            nextCursor: null,
        }
        vi.mocked(searchChats).mockResolvedValueOnce(page).mockImplementationOnce(() => new Promise(() => {}))
        await type('first')
        await vi.waitFor(() => expect(document.body.textContent).toContain('First match'))
        input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowDown' }))
        expect(document.activeElement?.textContent).toContain('First match')
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowUp' }))
        expect(document.activeElement).toBe(input)
        await type('second')
        input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'Enter' }))
        expect(openSearchResult).not.toHaveBeenCalled()
        expect(document.body.textContent).not.toContain('First match')
        await vi.waitFor(() => expect(searchChats).toHaveBeenCalledTimes(2))
        const signal = vi.mocked(searchChats).mock.calls[1][1]?.signal
        await type('')
        expect(signal?.aborted).toBe(true)
    } finally {
        await unmount(app)
    }
})
