import * as thumbnails from './thumbnails'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mount, tick, unmount } from 'svelte'
import Region from './Region.svelte'
import type { RegionHost } from './host'
import { storageKey, type Card } from './library'
import { RISU_TOS_REVISION, RISU_TOS_STORAGE_KEY } from '../../ts/risuTerms'

const cards: Card[] = [
    { id: 'one', name: 'Iris', tags: ['magic'], authorname: 'Kim', desc: '한글', download: '3', img: '', hasEmotion: true, hasAsset: true, hasLore: false },
    { id: 'two', name: 'Aster', tags: ['fantasy'], authorname: 'Lee', desc: 'English', download: '2', img: '', hasEmotion: false, hasAsset: false, hasLore: true }
]
const setup = (load: RegionHost['load'] = async () => cards) => {
    const host = {
        load: vi.fn(load), image: () => undefined, description: (c: Card) => c.desc, installed: new Map([['one', 0]]),
        blocked: new Set<string>(), open: vi.fn(), openChat: vi.fn(), openRef: vi.fn(),
        importById: vi.fn(), manageBlocks: vi.fn(), dialogOpen: false
    }
    app = mount(Region, { target: document.body, props: { host, korean: true } })
    return host
}
let app: ReturnType<typeof mount>
beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('risuregion.sidecar.v1', '')
})
afterEach(async () => {
    await unmount(app)
    document.body.innerHTML = ''
})
const select = (selector: string) => document.querySelector<HTMLElement>(selector)!
async function press(name: string) {
    const button = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === name || b.title === name)
    expect(button, name).toBeTruthy()
    button!.click()
    await tick()
}
const ready = () => vi.waitFor(() => expect(select('.rr-card')).toBeTruthy())

it('offers legacy votes on the device and imports only after confirmation', async () => {
    localStorage.removeItem('risuregion.sidecar.v1')
    const id = crypto.randomUUID()
    localStorage.setItem('risuregion.localMeta.v1', JSON.stringify({ [id]: { myRecommend: true } }))
    const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ items: {}, tags: [], myRecommend: true }))
    try {
        setup()
        await ready()
        const writes = () => requests.mock.calls.filter(([url]) => String(url).endsWith('/api/recommend-vote'))
        expect(writes()).toHaveLength(0)
        await press('서버에 반영')
        await vi.waitFor(() => expect(select('.rr-import')).toBeNull())
        expect(writes()).toHaveLength(1)
        expect(JSON.parse(String(writes()[0][1]?.body))).toEqual({cardId: id, active: true})
    } finally { requests.mockRestore() }
})

it('loads community metadata by default without uploading bookmarks', async () => {
    localStorage.removeItem('risuregion.sidecar.v1')
    const requests = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ items: {}, tags: [] }))
    try {
        setup()
        await ready()
        for (const heart of document.querySelectorAll<HTMLElement>('.rr-heart')) {
            heart.click()
            await tick()
        }
        const urls = requests.mock.calls.map(([url]) => String(url))
        expect(urls).toContain('https://risuregion-api.salmonkimyt.workers.dev/api/meta/batch')
        expect(urls.some(url => url.includes('/cooccur/sync'))).toBe(false)
        await press('설정')
        await press('연결 해제')
        expect(localStorage.getItem('risuregion.sidecar.v1')).toBe('')
    } finally { requests.mockRestore() }
})

it('filters on device, launches an existing chat, bookmarks a reference and manages hidden cards', async () => {
    const host = setup()
    await ready()
    expect(document.querySelectorAll('.rr-card')).toHaveLength(2)
    await press('채팅')
    expect(host.openChat).toHaveBeenCalledWith(0)
    await press('결과 필터')
    await press('에셋 포함')
    expect(document.querySelectorAll('.rr-card')).toHaveLength(1)
    select('.rr-heart').click()
    await tick()
    expect(JSON.parse(localStorage.getItem(storageKey)!).bookmarks).toEqual([{ id: 'one', name: 'Iris', folder: '', note: '' }])
    await press('숨기기')
    expect(select('.rr-card.rr-blurred')).toBeTruthy()
    await press('설정')
    await press('숨김 해제')
    expect(host.load).toHaveBeenCalledTimes(1)
    await press('북마크')
    expect(select('.rr-library-head')).toBeTruthy()
    select('.rr-main .rr-cards .rr-cover').click()
    expect(host.openRef).toHaveBeenCalledWith(expect.objectContaining({ id: 'one' }))
})
it('cancels a slow load and ignores late results while editing a tag', async () => {
    let resolve: (data: Card[]) => void
    const slow = new Promise<Card[]>(done => resolve = done)
    const host = setup(query => query.sort === 'recommended' ? slow : Promise.resolve(cards.slice(1)))
    await tick()
    await press('인기')
    expect(host.load.mock.calls[0][3].aborted).toBe(true)
    await ready()
    resolve(cards)
    await tick()
    expect(select('.rr-card-title').textContent).toBe('Aster')
    await press('#fantasy')
    expect(host.load.mock.calls.at(-1)?.[0]).toEqual({ q: 'tag:fantasy', sort: 'trending' })
    expect((select('.rr-search input') as HTMLInputElement).value).toBe('tag:fantasy')
})
it('does not refetch when opening details, allows next/previous and updates view history', async () => {
    const host = setup()
    await ready()
    await press('Iris')
    const move = host.open.mock.calls[0][2]
    move(1)
    await tick()
    expect(host.open.mock.calls[1][0].id).toBe('two')
    expect(host.load).toHaveBeenCalledTimes(1)
    expect(JSON.parse(localStorage.getItem(storageKey)!).recent.map((r: Card) => r.id)).toEqual(['two','one'])
})
it('shows a retry state on failure and recovers', async () => {
    const host = setup()
    host.load.mockRejectedValueOnce(Error('offline'))
    await vi.waitFor(() => expect(document.body.textContent).toContain('다시 시도'))
    await press('다시 시도')
    await ready()
    expect(host.load).toHaveBeenCalledTimes(2)
})
it('restores the memo and folder after an accidental unbookmark', async () => {
    const item = { id: 'one', name: 'Iris', folder: '즐겨찾기', note: '다음에 이어보기' }
    localStorage.setItem(storageKey, JSON.stringify({ bookmarks: [item] }))
    const host = setup()
    await ready()
    select('.rr-heart').click()
    await tick()
    expect(JSON.parse(localStorage.getItem(storageKey)!).bookmarks).toEqual([])
    await press('실행 취소')
    expect(JSON.parse(localStorage.getItem(storageKey)!).bookmarks).toEqual([item])
    expect(host.load).toHaveBeenCalledTimes(1)
})
it('opens a UUID as a card and does not forward unrecognized web links as search text', async () => {
    const host = setup()
    await ready()
    const submit = async (text: string) => {
        const input = select('.rr-search input') as HTMLInputElement
        input.value = text
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await tick()
        select('.rr-go').click()
        await tick()
    }
    const id = '00001111-aabb-4422-9900-000000000000'
    await submit(id)
    expect(host.openRef).toHaveBeenCalledWith({ id, name: id })
    await submit('https://example.org/character/demo')
    expect(host.openRef).toHaveBeenCalledTimes(1)
    expect(host.load).toHaveBeenCalledTimes(1)
})
it('starts the independent page without any third-party frame or requests', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch')
    try {
        app = mount(Region, { target: document.body })
        await tick()
        expect(select('iframe')).toBeNull()
        expect(document.body.textContent).not.toMatch(/장르별|프리셋|모듈|빠른 검색|판타지/)
        expect(select('.rr-scope').textContent).toContain('설명')
        await press('상세 검색')
        const tags = select('.rr-fields label:last-of-type input') as HTMLInputElement
        tags.value = 'fantasy, OC'
        tags.dispatchEvent(new Event('input', { bubbles: true }))
        await tick()
        await press('검색 저장')
        expect(JSON.parse(localStorage.getItem(storageKey)!).saved[0].q).toBe('tag:fantasy tag:OC')
        expect(fetch).not.toHaveBeenCalled()
    } finally { fetch.mockRestore() }
})
it('loads recommended cards under search after consent and sorts in place without a frame', async () => {
    const initialUrl = location.href
    const fetch = vi.spyOn(globalThis, 'fetch').mockImplementation(async input => {
        const request = decodeURIComponent(String(input))
        const sort = request.match(/&&sort==([^&]*)/)?.[1] || 'latest'
        return Response.json({cards: [{...cards[0], name:sort, img:'poster'}, {...cards[1], hidden:true}]})
    })
    try {
        app = mount(Region, {target: document.body})
        await tick()
        expect(fetch).not.toHaveBeenCalled()
        expect(document.querySelectorAll('.rr-sorts button')).toHaveLength(6)
        expect(select('.rr-sorts [aria-pressed=true]')?.textContent).toContain('추천')
        await press('동의하고 목록 보기')
        await ready()
        expect(localStorage.getItem(RISU_TOS_STORAGE_KEY)).toBe(RISU_TOS_REVISION)
        expect(document.querySelectorAll('.rr-card')).toHaveLength(1)
        expect(select('.rr-card-title')?.textContent).toBe('recommended')
        expect(select('.rr-cover img')?.getAttribute('src')).toBe('https://sv.risuai.xyz/resource/poster')
        expect(select('.rr-card-actions button')).toBeTruthy()
        expect(select('.rr-cover')?.getAttribute('aria-label')).toBe('recommended')
        for (const [label,sort] of [['최신','latest'],['인기','trending'],['다운로드','downloads'],['추천','recommended']]) {
            await press(label)
            await vi.waitFor(() => expect(select('.rr-card-title')?.textContent).toBe(sort))
            expect(document.querySelector('iframe')).toBeNull()
            expect(select('.rr-sorts [aria-pressed=true]')?.textContent).toContain(label)
        }
        expect(fetch).toHaveBeenCalledTimes(5)
        for (const [url, init] of fetch.mock.calls) {
            expect(decodeURIComponent(String(url))).toMatch(/ __shared&&page==0&&nsfw==false&&sort==\w*&&web==web/)
            expect(init?.credentials).toBe('omit')
        }
        expect(localStorage.getItem(storageKey)).not.toMatch(/poster|한글/)
    } finally {
        history.replaceState(null, '', initialUrl)
        fetch.mockRestore()
    }
})
it('opens the saved default grid at startup, keeps the page while bookmarking and reports API denials', async () => {
    localStorage.setItem(RISU_TOS_STORAGE_KEY, RISU_TOS_REVISION)
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(cards))
        .mockResolvedValueOnce(new Response(null, {status:403}))
    try {
        app = mount(Region, {target: document.body})
        await ready()
        await press('결과 필터')
        await press('한국어 설명')
        expect(document.querySelectorAll('.rr-card')).toHaveLength(1)
        expect(document.body.textContent).not.toContain('설치한 카드 제외')
        select('.rr-heart').click()
        await tick()
        expect(fetch).toHaveBeenCalledTimes(1)
        await press('새로고침')
        await vi.waitFor(() => expect(select('[role=alert]')?.textContent).toContain('RisuRealm'))
        expect(document.querySelector('iframe')).toBeNull()
        expect(fetch).toHaveBeenCalledTimes(2)
    } finally { fetch.mockRestore() }
})
it('uses description terms from the compact scope picker without any genre shortcut', async () => {
    const host = setup()
    await ready()
    const scope = select('.rr-scope') as HTMLSelectElement
    scope.value = 'desc'
    scope.dispatchEvent(new Event('change', { bubbles: true }))
    await tick()
    const input = select('.rr-search input') as HTMLInputElement
    expect(input.placeholder).toBe('설명 검색')
    input.value = '마법 학교'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await tick()
    select('.rr-go').click()
    await tick()
    expect(host.load.mock.calls.at(-1)?.[0]).toEqual({q: 'desc:마법 desc:학교', sort: 'latest'})
    expect(input.value).toBe('마법 학교')
    expect(scope.value).toBe('desc')
    expect(document.querySelector('iframe')).toBeNull()
})
it('opens a character URL directly as a Region card without embedding the original page', async () => {
    const before = location.href
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
        spec: 'chara_card_v3', data: { name: 'Aster', creator_notes: 'Notes on this card' }
    }))
    try {
        history.replaceState(null, '', '?character=abc')
        app = mount(Region, { target: document.body })
        await vi.waitFor(() => expect(select('.rr-detail h3')?.textContent).toBe('Aster'), {timeout:5000})
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(select('.rr-detail details:has(.rr-md)')?.hasAttribute('open')).toBe(true)
        expect(document.querySelector('iframe')).toBeNull()
        expect(select('.rr-framebar .rr-post')).toBeNull()
        expect(select('.rr-framebar a[aria-label="원본"]').textContent).toBe('')
        const heart = select('.rr-detail .cover-wrap .rr-heart')
        heart.click()
        await tick()
        expect(heart.getAttribute('aria-pressed')).toBe('true')
        heart.click()
        await tick()
        expect(heart.getAttribute('aria-pressed')).toBe('false')
    } finally {
        history.replaceState(null, '', before)
        fetch.mockRestore()
    }
})
it('keeps search terms across supported sorts, then offers a return path from the full recommendations feed', async () => {
    const host = setup()
    await ready()
    await press('추천')
    expect(host.load).toHaveBeenCalledTimes(1)
    const input = select('.rr-search input') as HTMLInputElement
    input.value = '마법'
    input.dispatchEvent(new Event('input', {bubbles:true}))
    await tick()
    for (const [label, sort] of [['최신','latest'], ['인기','trending'], ['다운로드','downloads']]) {
        await press(label)
        expect(host.load.mock.calls.at(-1)?.[0]).toEqual({q:'마법',sort})
        expect(input.value).toBe('마법')
    }
    await press('추천')
    expect(host.load.mock.calls.at(-1)?.[0]).toEqual({q:'',sort:'recommended'})
    expect(input.value).toBe('')
    expect(select('.rr-resume')?.textContent).toContain('마법')
    select('.rr-resume button').click()
    await tick()
    expect(host.load.mock.calls.at(-1)?.[0]).toEqual({q:'마법',sort:'downloads'})
    expect(input.value).toBe('마법')
    expect(select('.rr-resume')).toBeNull()
    expect(JSON.parse(localStorage.getItem(storageKey)!).searches.map((q: {q:string}) => q.q)).toEqual(['마법','마법','마법'])
})
it('opens a cover instantly with list metadata and reuses the same results when returning', async () => {
    const before = location.href
    localStorage.setItem(RISU_TOS_STORAGE_KEY, RISU_TOS_REVISION)
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json([{...cards[0], img:'iris.png'}]))
        .mockResolvedValueOnce(Response.json({spec:'chara_card_v3', data:{name:'Iris', creator_notes:'Intro'}}))
    try {
        app = mount(Region, {target:document.body})
        await ready()
        select('.rr-cover').click()
        await vi.waitFor(() => expect(select('.rr-detail .headline img')?.getAttribute('src')).toBe('https://sv.risuai.xyz/resource/iris.png'))
        expect(select('.rr-detail')?.textContent).toContain('Kim')
        expect(select('[hidden] .rr-card')).toBeTruthy()
        expect(localStorage.getItem(storageKey)).not.toMatch(/iris\.png|Intro/)
        history.replaceState(null, '', before)
        window.dispatchEvent(new PopStateEvent('popstate'))
        await tick()
        expect(select('[hidden] .rr-card')).toBeNull()
        expect(select('.rr-card-title')?.textContent).toBe('Iris')
        expect(fetch).toHaveBeenCalledTimes(2)
    } finally {
        history.replaceState(null, '', before)
        fetch.mockRestore()
    }
})
it('fetches a standalone bookmark summary only when clicked and retains no card data', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({
        spec: 'chara_card_v3', data: { name: 'Card title', first_mes: 'hidden prompt', creator_notes: 'private notes', tags: ['fantasy'] }
    }))
    const item = { id: 'abc', name: 'abc', note: '', folder: '' }
    localStorage.setItem(storageKey, JSON.stringify({ bookmarks: [item] }))
    const before = location.href
    try {
        app = mount(Region, { target: document.body })
        await tick()
        await press('북마크')
        expect(fetch).not.toHaveBeenCalled()
        await press('카드 요약')
        await vi.waitFor(() => expect(select('dialog[open] h3')?.textContent).toBe('Card title'))
        expect(fetch).toHaveBeenCalledTimes(1)
        expect(localStorage.getItem(storageKey)).not.toMatch(/hidden prompt|private notes|fantasy|Card title/)
        await press('북마크와 메모')
        expect(document.querySelector<HTMLInputElement>('dialog[open] input')?.value).toContain('/character/abc')
        expect(document.querySelector('iframe')).toBeNull()
    } finally {
        history.replaceState(null, '', before)
        fetch.mockRestore()
    }
})

it('keeps the cover reference and favorite state across a reload and both bookmark layouts', async () => {
    const before = location.href
    const fetch = vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json([{...cards[0], img:'iris.webp'}]))
        .mockResolvedValueOnce(Response.json({spec:'chara_card_v3', data:{name:'Iris',creator_notes:'**hello**'}}))
    try {
        localStorage.setItem(RISU_TOS_STORAGE_KEY, RISU_TOS_REVISION)
        app = mount(Region, {target: document.body})
        await ready()
        select('.rr-heart').click()
        await tick()
        await press('북마크')
        await unmount(app)
        app = mount(Region, {target: document.body})
        await tick()
        expect(select('.rr-cards .rr-cover img')?.getAttribute('src')).toBe('https://sv.risuai.xyz/resource/iris.webp')
        await press('목록 보기')
        expect(select('.rr-list .rr-item')).toBeTruthy()
        await press('카드 보기')
        select('.rr-cover').click()
        await vi.waitFor(() => expect(select('.rr-detail .rr-md strong')?.textContent).toBe('hello'), {timeout:5000})
        expect(select('.rr-detail .rr-heart').getAttribute('aria-pressed')).toBe('true')
        expect(select('.rr-detail img').getAttribute('src')).toContain('iris.webp')
        expect(fetch).toHaveBeenCalledTimes(2)
    } finally {
        history.replaceState(null,'',before)
        fetch.mockRestore()
    }
})

it('edits a missing Realm cover by exact ID, saves a custom image, and resets it from details', async () => {
    const before = location.href
    const key = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa'
    const data = 'data:image/webp;base64,QUJD'
    const overview = () => Response.json({spec:'chara_card_v3', data:{name:'Iris'}})
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(overview())
        .mockResolvedValueOnce(Response.json([{...cards[1], name:'Iris', img:'wrong'}, {...cards[0], img:'poster'}]))
        .mockResolvedValueOnce(overview())
    vi.spyOn(thumbnails, 'resizeCover').mockResolvedValue(data)
    vi.spyOn(thumbnails, 'saveCover').mockResolvedValue(key)
    vi.spyOn(thumbnails, 'readCover').mockResolvedValue(data)
    vi.spyOn(thumbnails, 'deleteCover').mockResolvedValue(undefined)
    const stored = () => JSON.parse(localStorage.getItem(storageKey)!).bookmarks[0]
    try {
        localStorage.setItem(storageKey, JSON.stringify({bookmarks:[{id:'one',name:'Private label',folder:'',note:''}]}))
        app = mount(Region, {target:document.body})
        await tick()
        await press('북마크')
        await press('북마크 편집')
        await press('렐름 썸네일')
        await vi.waitFor(() => expect(select('.rr-thumb-preview img')?.getAttribute('src')).toContain('/resource/poster'))
        expect(decodeURIComponent(String(fetch.mock.calls[1][0]))).toContain('search==Iris')
        await press('북마크 저장')
        expect(stored().coverId).toBe('poster')
        await press('북마크 편집')
        const upload = () => {
            const input = select('.rr-thumb-editor input')
            Object.defineProperty(input, 'files', {value:[new File(['x'],'x.png',{type:'image/png'})], configurable:true})
            input.dispatchEvent(new Event('change', {bubbles:true}))
            expect(thumbnails.resizeCover).toHaveBeenCalled()
        }
        upload()
        await vi.waitFor(() => expect(select('.rr-thumb-preview img')?.getAttribute('src')).toBe(data))
        select('dialog[open] [title="닫기"]').click()
        await tick()
        expect(thumbnails.saveCover).not.toHaveBeenCalled()
        await press('북마크 편집')
        upload()
        await vi.waitFor(() => expect(select('.rr-thumb-preview img')?.getAttribute('src')).toBe(data))
        await press('북마크 저장')
        await vi.waitFor(() => expect(stored().localCover).toBe(key))
        expect(localStorage.getItem(storageKey)).not.toContain('base64')
        await unmount(app)
        app = mount(Region, {target:document.body})
        await vi.waitFor(() => expect(select('.rr-cover img')?.getAttribute('src')).toBe(data))
        select('.rr-cover').click()
        await vi.waitFor(() => expect(select('.rr-detail img')?.getAttribute('src')).toBe(data))
        expect(select('.rr-framebar').textContent).not.toMatch(/PNG|JSON/)
        await press('썸네일 변경')
        await press('렐름 썸네일')
        await press('북마크 저장')
        await vi.waitFor(() => expect(select('.rr-detail img')?.getAttribute('src')).toContain('/resource/poster'))
        expect(stored().localCover).toBeUndefined()
        expect(thumbnails.deleteCover).toHaveBeenCalledWith(key)
    } finally {
        history.replaceState(null,'',before)
        vi.restoreAllMocks()
    }
})

it('uses the same navigation and search layout across all four tabs without contacting Realm for local filters', async () => {
    const before = location.href
    const fetch = vi.spyOn(globalThis, 'fetch')
    localStorage.setItem(storageKey, JSON.stringify({
        bookmarks: [{id:'z', name:'Zed'}, {id:'a', name:'Amy', note:'magic'}],
        recent: [{id:'a', name:'Amy'}],
        searches: [{q:'forest',sort:'latest'}],
        saved: [{q:'lake',sort:'latest'}, {q:'forest',sort:'latest'}]
    }))
    try {
        app = mount(Region, {target:document.body})
        await tick()
        expect([...document.querySelectorAll<HTMLButtonElement>('nav button')].map(b => b.title)).toEqual(['탐색','북마크','최근 기록','저장한 검색'])
        const filter = async (value: string) => {
            const input = select('.rr-controls .rr-search input') as HTMLInputElement
            expect(input.value).toBe('')
            input.value = value
            input.dispatchEvent(new Event('input', {bubbles:true}))
            await tick()
        }
        for (const tab of ['탐색','북마크','최근 기록','저장한 검색']) {
            await press(tab)
            expect(select('.rr-top .rr-brand')).toBeNull()
            expect(select('.rr-controls .rr-brand')).toBeTruthy()
            expect(select('.rr-controls .rr-sorts')).toBeTruthy()
            expect(select('.rr-controls .rr-search')).toBeTruthy()
            if (tab === '북마크') {
                await press('가나다순')
                expect(select('.rr-card-title').textContent).toBe('Amy')
                await filter('magic')
                expect(document.querySelectorAll('.rr-card')).toHaveLength(1)
            } else if (tab === '최근 기록') {
                await filter('Amy')
                expect(select('.rr-item').textContent).toContain('Amy')
            } else if (tab === '저장한 검색') {
                await filter('forest')
                expect(document.querySelectorAll('.rr-item')).toHaveLength(1)
                expect(select('.rr-item').textContent).toContain('forest')
            }
        }
        expect(fetch).not.toHaveBeenCalled()
    } finally {
        history.replaceState(null, '', before)
        fetch.mockRestore()
    }
})
