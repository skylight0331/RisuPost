import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mount, tick, unmount } from 'svelte'
import { risuTosAccepted } from 'src/ts/alert'
import { getRealmInfo, getRisuHub, downloadRisuHub, type hubType } from 'src/ts/characterCards'
import { changeChar } from 'src/ts/characters'
import RealmMain from './RealmMain.svelte'

vi.mock('src/lang', () => ({ language: { risuTosGate: 'Review terms', risuTosGateButton: 'Review' } }))
vi.mock('src/ts/alert', async () => ({
    risuTosAccepted: (await import('svelte/store')).writable(false), alertTOS: vi.fn(),
    alertConfirm: vi.fn().mockResolvedValue(false), alertInput: vi.fn(), alertNormal: vi.fn(), notifyInfo: vi.fn()
}))
vi.mock('src/ts/stores.svelte', async () => ({
    DBState: { db: { language: 'ko', hideAllImages: true, characters: [{ realmId: 'alpha' }] } },
    RealmInitialOpenChar: (await import('svelte/store')).writable(null),
    alertStore: (await import('svelte/store')).writable({ type: 'none' }),
}))
vi.mock('src/ts/characterCards', async () => ({
    getRealmInfo: vi.fn(), getRisuHub: vi.fn(), hubURL: '/local', importCharacterFromRealmPrompt: vi.fn(),
    hubAdditionalHTML: '<b>Notice</b>', downloadRisuHub: vi.fn(),
    showRealmInfoStore: (await import('svelte/store')).writable(null),
}))
vi.mock('src/ts/characters', () => ({ changeChar: vi.fn() }))
vi.mock('src/ts/util', () => ({ parseMultilangString: (value: string) => ({ xx: value }), toLangName: String }))
vi.mock('src/ts/gui/colorscheme', async () => ({ ColorSchemeTypeStore: (await import('svelte/store')).writable('dark') }))
vi.mock('src/ts/parser/parser.svelte', () => ({ ParseMarkdown: async (v: string) => v }))
vi.mock('src/ts/globalApi.svelte', () => ({ openURL: vi.fn() }))
vi.mock('src/ts/gui/tooltip', () => ({ tooltip: vi.fn() }))

const card: hubType = {
    id: 'alpha', name: 'Iris', desc: 'Notes https://example.com/module', tags: ['magic', 'OC'], download: '30',
    img: 'alpha.png', viewScreen: 'none', hasLore: false, hasEmotion: false, hasAsset: true,
    hot: 5, license: '', type: 'character', creator: 'user'
}
let app: ReturnType<typeof mount>
beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    localStorage.setItem('risuregion.sidecar.v1', '')
    risuTosAccepted.set(false)
    vi.mocked(getRisuHub).mockResolvedValue([card, card, { ...card, id: 'beta', name: 'Aster' }])
})
afterEach(async () => {
    await unmount(app)
    document.body.innerHTML = ''
})
const click = async (selector: string) => {
    document.querySelector<HTMLElement>(selector)!.click()
    await tick()
}

it('defers Realm traffic until terms are accepted, replays a search and respects hidden images', async () => {
    app = mount(RealmMain, { target: document.body, props: { link: '#risuregion?q=tag%3AOC&sort=trending' } })
    await tick()
    expect(document.body.textContent).toContain('Review terms')
    expect(getRisuHub).not.toHaveBeenCalled()
    expect(getRealmInfo).not.toHaveBeenCalled()
    expect(document.querySelector('iframe')).toBeNull()
    risuTosAccepted.set(true)
    await vi.waitFor(() => expect(document.querySelectorAll('.rr-card')).toHaveLength(2))
    expect(getRisuHub).toHaveBeenCalledWith(expect.objectContaining({ search: 'tag:OC', sort: 'trending', page: 0, nsfw: false }))
    expect(document.querySelector('.rr-card img')).toBeNull()
    expect(document.querySelector('.rr-notice')?.textContent).toBe('Notice')
    await click('.rr-card-title')
    expect(document.querySelector('.rp-links a')?.getAttribute('href')).toBe('https://example.com/module')
    expect(document.querySelector('.rp-primary')?.textContent).toContain('채팅 열기')
    await click('.rp-primary')
    expect(changeChar).toHaveBeenCalledWith(0)
    expect(downloadRisuHub).not.toHaveBeenCalled()
    await click('.rr-card-title')
    await click('.rp-tag')
    await vi.waitFor(() => expect(getRisuHub).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'tag:OC tag:magic', sort: 'trending' })))
})
it('opens a linked character for review only after the gate, without starting installation', async () => {
    app = mount(RealmMain, { target: document.body, props: { link: '#risuregion?character=alpha' } })
    await tick()
    expect(getRealmInfo).not.toHaveBeenCalled()
    risuTosAccepted.set(true)
    await vi.waitFor(() => expect(getRealmInfo).toHaveBeenCalledWith('alpha'))
    expect(downloadRisuHub).not.toHaveBeenCalled()
})

it('protects duplicate installs and opens a prefilled bookmark from details', async () => {
    risuTosAccepted.set(true)
    app = mount(RealmMain, { target: document.body })
    await vi.waitFor(() => expect(document.querySelector('.rr-card-title')).toBeTruthy())
    await click('.rr-card-title')
    // Installed cards also have an "update while keeping chats" action.
    expect(document.querySelector('.rp-foot .rp-secondary')?.textContent).toContain('대화 유지하고 업데이트')
    await click('.rp-foot .rp-primary:last-of-type')
    expect(downloadRisuHub).not.toHaveBeenCalled()
    expect(document.querySelector('.rp-tools a')?.getAttribute('href')).toBe('https://realm.risuai.net/character/alpha')
    await click('.rp-heart')
    expect(document.querySelector('.rp-heart')?.getAttribute('aria-pressed')).toBe('true')
    await click('.rp-heart')
    expect(document.querySelector('.rp-heart')?.getAttribute('aria-pressed')).toBe('false')
    await click('.rp-tools button[title="북마크와 메모"]')
    const inputs = document.querySelectorAll<HTMLInputElement>('dialog[open] input')
    expect(inputs[0].value).toBe('https://realm.risuai.net/character/alpha')
    expect(inputs[1].value).toBe('Iris')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    await tick()
    expect(document.querySelector('.rp-title')?.textContent).toBe('Iris')
    await click('dialog .rr-primary')
    expect(document.querySelector('.rr-heart')?.getAttribute('aria-pressed')).toBe('true')
})

it('provides an exit from the dedicated layout before and after accepting terms', async () => {
    const toggleExpanded = vi.fn()
    app = mount(RealmMain, { target: document.body, props: { expanded: true, toggleExpanded } })
    await tick()
    await click('.rr-hero .rr-button')
    expect(toggleExpanded).toHaveBeenCalledTimes(1)
    expect(getRisuHub).not.toHaveBeenCalled()
    risuTosAccepted.set(true)
    await vi.waitFor(() => expect(document.querySelector('.rr-card-title')).toBeTruthy())
    await click('button[title="RisuPost로 돌아가기"]')
    expect(toggleExpanded).toHaveBeenCalledTimes(2)
    expect(document.querySelector('iframe')).toBeNull()
})

it('always shows the current RisuRegion layout regardless of the old beta preference', async () => {
    localStorage.setItem('risupost-region-beta', '0')
    risuTosAccepted.set(true)
    app = mount(RealmMain, {target: document.body})
    await vi.waitFor(() => expect(document.querySelector('.rr-card')).toBeTruthy())
    expect(document.querySelector('.rr-home .rr-controls h1')?.textContent).toBe('RisuRegion')
    expect(document.querySelectorAll('.rr-sorts button')).toHaveLength(6)
    expect(document.querySelectorAll('.rr-top nav button')).toHaveLength(4)
    await click('.rr-top nav button:nth-child(2)')
    expect(document.querySelector('.rr-home .rr-controls .rr-search input')).toBeTruthy()
    expect(document.querySelector('.rr-library-head')).toBeTruthy()
})
