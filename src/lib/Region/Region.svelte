<script lang="ts">
    import { onMount, tick, untrack } from 'svelte'
    import { Maximize, Minimize, Compass, History, Heart, BookMarked, Settings, X, Sparkles, Clock3, TrendingUp, Download, Shuffle, ArrowUpRight, ExternalLink, Link2, ArrowLeft, RefreshCw, FolderPlus, Copy, Languages, ThumbsUp, Search, Sun, Moon } from './icons'
    import mark from './mark.svg?inline'
    import { deleteCover, findRealmCover, resizeCover, saveCover } from './thumbnails'
    import { localThumbnail } from './thumbnail.svelte'
    import { realmImage, webHub } from '../../ts/realmClient'
    import NativeResults from './NativeResults.svelte'
    import { readRisuTosAccepted, rememberRisuTosAcceptance } from '../../ts/risuTerms'
    import SearchBox from './SearchBox.svelte'
    import LibraryView from './Library.svelte'
    import { start, readRoute, asQuery, paramsFor, cardUrl, searchUrl, characterId, isCardInput, validQuery, sorts, type Query, type Sort } from './search'
    import { storageKey, parseLibrary, record, sameQuery, type Library, type Bookmark as Mark, type Reference, type Card } from './library'
    import type { RegionHost } from './host'
    import { postBase, postKey, defaultPost, type parseHandoff } from './handoff'
    import { sidecarKey, sidecarBase, fetchCollection, likeCollection, resolveSidecar, type SidecarCollection, type SidecarCardMeta } from './sidecar'
    import './region.css'
    import { defaultSidecar, pendingVotes, importVotes } from './sidecar'

    let { host, korean = true, lang = '', target, beta = true, defaultTheme }: { host?: RegionHost, korean?: boolean, lang?: string, target?: ReturnType<typeof parseHandoff>, beta?: boolean, defaultTheme?: 'light' | 'dark' } = $props()
    type Page = 'home' | 'results' | 'bookmarks' | 'recent' | 'saved' | 'settings' | 'collection'
    type UiLang = 'ko' | 'en' | 'ja' | 'zh'
    function detectBrowserLang(): UiLang {
        const nav = (typeof navigator !== 'undefined' && navigator.language || '').toLowerCase()
        if (nav.startsWith('ja')) return 'ja'
        if (nav.startsWith('zh')) return 'zh'
        return korean ? 'ko' : 'en'
    }
    let uiLang = $state<UiLang>('ko')
    const resolvedLang = $derived<UiLang>(
        host
            ? (lang === 'ja' ? 'ja' : (lang === 'cn' || lang === 'zh-Hant' || lang === 'zh') ? 'zh' : (lang === 'ko' || (!lang && korean)) ? 'ko' : 'en')
            : uiLang
    )
    const ko = $derived(resolvedLang === 'ko')
    const t = (kr: string, en: string, ja?: string, zh?: string) =>
        resolvedLang === 'ko' ? kr : resolvedLang === 'ja' ? (ja ?? en) : resolvedLang === 'zh' ? (zh ?? en) : en
    const portable = location.protocol === 'file:'
    const currentSearch = () => portable ? location.hash.slice(1) : location.search
    const initial = untrack(() => host ? target?.query ?? start : readRoute(currentSearch()))
    let post = $state(defaultPost)
    let sidecarUrl = $state('')
    let remaining = $state(0)
    let importing = $state(false)
    let importFailed = $state(false)
    let metaRevision = $state(0)
    let dismissed = $state(false)
    const migration = new AbortController()
    async function transferVotes() {
        if (importing || sidecarUrl !== defaultSidecar) return
        importing = true
        importFailed = false
        try {
            remaining = await importVotes(migration.signal, n => { remaining = n })
            importFailed = remaining > 0
            if (!remaining) notify(t('이 기기의 투표를 서버에 반영했어요.', 'Votes from this device have been imported.'))
        } catch { importFailed = true }
        finally {
            importing = false
            metaRevision++
            if (detail) refresh++
        }
    }
    let sharedCollection = $state<SidecarCollection | null>(null)
    let collectionError = $state('')
    let dragging = $state(false)
    let page = $state<Page>(initial ? 'results' : 'home')
    let query = $state.raw<Query>(initial || start)
    let pausedSearch = $state.raw<Query | null>(null)
    let detail = $state<(Reference & { coverId?: string }) | null>(null)
    let preview = $state.raw<Card | null>(null)
    let library = $state<Library>(parseLibrary('{}'))
    let storageError = $state(false)
    let message = $state('')
    let removed = $state<Mark | null>(null)
    let timer: ReturnType<typeof setTimeout>
    let picker = $state<HTMLInputElement>()
    let dialog: HTMLDialogElement
    let summaryDialog: HTMLDialogElement
    let summary = $state<Reference | null>(null)
    let editing = $state(false)
    let link = $state('')
    let form = $state<Mark>({ id: '', name: '', folder: '', note: '' })
    const activeMark = $derived(detail ? library.bookmarks.find(b => b.id === detail.id) : undefined)
    const currentImage = localThumbnail(() => form.localCover)
    let pendingImage = $state('')
    let coverError = $state('')
    let busy = $state(false)
    let savingImage = $state(false)
    let coverJob: AbortController | undefined
    const editorImage = $derived(host?.hideImages ? undefined : pendingImage || currentImage.src || (form.coverId && (host ? host.image({img:form.coverId}) : realmImage(webHub, form.coverId))))
    function cancelCover() {
        coverJob?.abort()
        coverJob = undefined
        busy = false
        pendingImage = coverError = ''
    }
    async function chooseImage(file?: File) {
        if (busy) return
        const job = coverJob = new AbortController()
        busy = true
        coverError = ''
        try {
            if (file) {
                const data = await resizeCover(file)
                if (!job.signal.aborted) pendingImage = data
            } else {
                let img = form.coverId
                if (!img) {
                    // A private bookmark label may differ from the published title.
                    const { loadOverview } = await import('./overview')
                    const { name } = await loadOverview(form.id, job.signal)
                    if (!name) throw Error('Missing title')
                    img = await findRealmCover(form.id, name, job.signal, host)
                }
                if (job.signal.aborted) return
                form.coverId = img
                delete form.localCover
                pendingImage = ''
            }
        } catch {
            if (!job.signal.aborted) coverError = file
                ? t('12MB 이하의 이미지 파일을 선택해 주세요.', 'Choose an image up to 12 MB.')
                : t('렐름 썸네일을 찾지 못했어요. 탐색에서 봇을 열거나 이미지를 선택해 주세요.', 'No matching Realm cover. Open the bot in Explore or choose an image.')
        } finally { if (coverJob === job) busy = false }
    }
    let root: HTMLElement
    let focusKey = $state(0)
    let box = $state<ReturnType<typeof SearchBox>>()
    let consent = $state(false)
    let gridStarted = $state(false)
    let returnScroll = 0
    let refresh = $state(0)
    let mounted = $state(false)
    let kvSyncTimer: ReturnType<typeof setTimeout> | null = null
    let lastKvPayload = ''
    const themeKey = 'risuregion.theme.v1'
    let theme = $state<'light' | 'dark'>('light')
    function toggleTheme() {
        theme = theme === 'light' ? 'dark' : 'light'
        try { localStorage.setItem(themeKey, theme) } catch {}
    }
    let liveMeta = $state<Record<string, SidecarCardMeta>>({})
    let cardCache = $state<Record<string, Card>>({})
    function mergeCardCache(list: Card[]) {
        const entries = new Map(Object.entries(cardCache))
        for (const card of list) entries.set(card.id, card)
        cardCache = Object.fromEntries([...entries].slice(-240))
        for (const mark of library.bookmarks) {
            const img = cardCache[mark.id]?.img
            if (img && mark.coverId !== img) mark.coverId = img
        }
    }
    const home = $derived(page === 'home')
    const browse = $derived(home || page === 'results')
    const libraryTab = $derived(page === 'bookmarks' || page === 'recent' || page === 'saved')
    const landing = $derived(libraryTab || (browse && !detail))
    let libraryFilter = $state('')
    let librarySort = $state<'recent' | 'oldest' | 'name'>('recent')
    let libraryInput = $state<HTMLInputElement>()
    const libraryPlaceholder = $derived(page === 'bookmarks' ? t('북마크 이름, 폴더, 메모 검색', 'Search bookmarks, folders and notes')
        : page === 'recent' ? t('최근 검색어와 본 캐릭터 검색', 'Search recent queries and characters')
        : t('저장한 검색어 찾기', 'Find saved searches'))
    const showGrid = $derived(browse && !detail)
    const url = $derived(detail ? cardUrl(detail.id) : searchUrl(query))
    const sortLabels = $derived({
        recommended: t('추천', 'For you', 'おすすめ', '推荐'),
        latest: t('최신', 'Latest', '最新', '最新'),
        trending: t('인기', 'Trending', '人気', '热门'),
        downloads: t('다운로드', 'Downloads', 'DL数', '下载量'),
        random: t('무작위', 'Random', 'ランダム', '随机'),
        user_recommended: t('유저 추천순', 'User picks', 'ユーザー推薦', '用户推荐'),
    })
    const sortIcons = { recommended: Sparkles, latest: Clock3, trending: TrendingUp, downloads: Download, random: Shuffle, user_recommended: ThumbsUp }
    const nav = $derived([
        { key: 'home', label: t('탐색', 'Explore', '探索', '探索'), icon: Compass },
        { key: 'bookmarks', label: t('북마크', 'Bookmarks', 'ブックマーク', '书签'), icon: Heart },
        { key: 'recent', label: t('최근 기록', 'History', '履歴', '历史记录'), icon: History },
        { key: 'saved', label: t('저장한 검색', 'Saved searches', '保存済み検索', '已存搜索'), icon: BookMarked },
    ] as const)
    const label = (q: Query) => sortLabels[q.sort]
    const searchQuery = (q: string) => asQuery({ ...query, q }, !!host)
    const isSaved = (q: string) => library.saved.some(r => sameQuery(r, searchQuery(q)))
    function notify(text: string, undo?: Mark) {
        message = text
        removed = undo ?? null
        clearTimeout(timer)
        timer = setTimeout(() => { message = ''; removed = null }, undo ? 6500 : 2600)
    }
    function restore() {
        try {
            library = parseLibrary(localStorage.getItem(storageKey) || '{}', !!host)
            const savedLang = localStorage.getItem('risuregion.lang')
            uiLang = (savedLang === 'ko' || savedLang === 'en' || savedLang === 'ja' || savedLang === 'zh') ? savedLang : detectBrowserLang()
            const savedTheme = localStorage.getItem(themeKey)
            theme = savedTheme === 'dark' ? 'dark' : savedTheme === 'light' ? 'light' : (defaultTheme ?? (host ? 'dark' : 'light'))
            post = postBase(localStorage.getItem(postKey) ?? '') || defaultPost
            sidecarUrl = resolveSidecar(localStorage.getItem(sidecarKey))
        } catch { storageError = true }
    }
    function resetCorruptedStorage() {
        try {
            localStorage.removeItem(storageKey)
            library = parseLibrary('{}', !!host)
            storageError = false
            notify(t('저장소를 초기화했어요.', 'Storage reset.', 'ストレージを初期化しました。', '已重置存储。'))
        } catch {
            storageError = true
        }
    }
    function changeLanguage() {
        const order: UiLang[] = ['ko', 'en', 'ja', 'zh']
        uiLang = order[(order.indexOf(uiLang) + 1) % order.length]
        document.documentElement.lang = uiLang
        try { localStorage.setItem('risuregion.lang', uiLang) } catch { storageError = true }
    }
    function resetLibraryControls() {
        libraryFilter = ''
        librarySort = 'recent'
    }
    function route() {
        resetLibraryControls()
        const restoreScroll = !!detail
        const params = new URLSearchParams(currentSearch())
        const id = params.get('character')
        const colSlug = params.get('collection')
        const current = readRoute(currentSearch())
        const tab = params.get('tab') as Page
        detail = id && characterId(id) === id ? library.bookmarks.find(r => r.id === id) || { id, name: id } : null
        if (colSlug && /^[a-z0-9_-]{3,40}$/i.test(colSlug)) {
            page = 'collection'
            sharedCollection = null
            collectionError = ''
            if (sidecarBase(sidecarUrl)) {
                void fetchCollection(sidecarUrl, colSlug).then(c => { sharedCollection = c }).catch(() => {
                    collectionError = t('컬렉션을 불러오지 못했어요.', 'Could not load collection.')
                })
            } else {
                collectionError = t('설정에서 사이드카 서버 주소를 입력하면 공유 컬렉션을 볼 수 있어요.', 'Set a Sidecar Server URL in Settings to view shared collections.')
            }
            return
        }
        page = detail || current ? 'results' : ['recent', 'bookmarks', 'saved', 'settings'].includes(tab) ? tab : 'home'
        if (browse && !detail && !sameQuery(query, current || start)) {
            pausedSearch = null
            query = current || start
        }
        if (restoreScroll && !detail) void tick().then(() => { if (root) root.scrollTop = returnScroll })
    }
    onMount(() => {
        restore()
        try {
            remaining = pendingVotes().length
            dismissed = localStorage.getItem('risuregion.dismissImport') === '1'
        } catch { storageError = true }
        consent = !!host || readRisuTosAccepted()
        if (host && target?.id) {
            host.openRef({ id: target.id, name: target.id })
        } else if (host && target?.collection) {
            page = 'collection'
            sharedCollection = null
            collectionError = ''
            if (sidecarBase(sidecarUrl)) {
                void fetchCollection(sidecarUrl, target.collection).then(c => { sharedCollection = c }).catch(() => {
                    collectionError = t('컬렉션을 불러오지 못했어요.', 'Could not load collection.')
                })
            } else {
                collectionError = t('설정에서 사이드카 서버 주소를 입력하면 공유 컬렉션을 볼 수 있어요.', 'Set a Sidecar Server URL in Settings to view shared collections.')
            }
        } else if (!host) {
            route()
            document.documentElement.lang = uiLang
            window.addEventListener('popstate', route)
            // Anonymous daily active-user ping for standalone RisuRegion web users
            if (!portable && !import.meta.env?.DEV && import.meta.env?.MODE !== 'test') {
                setTimeout(() => {
                    try {
                        if (localStorage.getItem('risupost.telemetry.optOut.v1') === '1') return
                        let cid = localStorage.getItem('risupost.telemetry.id.v1')
                        if (!cid || cid.length < 16) {
                            const bytes = new Uint8Array(16)
                            crypto.getRandomValues(bytes)
                            cid = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
                            localStorage.setItem('risupost.telemetry.id.v1', cid)
                        }
                        const day = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
                        const stamp = `${day}:region-web`
                        if (localStorage.getItem('risupost.telemetry.regionLastPing.v1') === stamp) return
                        void fetch(`${defaultSidecar}/api/telemetry/ping`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ clientId: cid, platform: 'region-web', version: 'region', lang: uiLang }),
                            keepalive: true,
                        }).then(r => {
                            if (r.ok) localStorage.setItem('risupost.telemetry.regionLastPing.v1', stamp)
                        }).catch(() => {})
                    } catch { /* ignore */ }
                }, 4000)
            }
        }
        mounted = true
        if (host?.devDebug && host.loadLibrary) {
            void host.loadLibrary().then(remoteRaw => {
                if (!remoteRaw) return
                const remote = parseLibrary(remoteRaw, true)
                const byId = new Map(library.bookmarks.map(b => [b.id, b]))
                let changed = false
                for (const b of remote.bookmarks) {
                    if (!byId.has(b.id)) {
                        byId.set(b.id, b)
                        changed = true
                    }
                }
                const savedMerged = [...library.saved]
                for (const s of remote.saved) {
                    if (!savedMerged.some(x => sameQuery(x, s))) {
                        savedMerged.push(s)
                        changed = true
                    }
                }
                if (changed) {
                    library = { ...library, bookmarks: [...byId.values()], saved: savedMerged.slice(0, 60) }
                }
            }).catch(() => {})
        }
        const sync = (e: StorageEvent) => { if (e.key === storageKey) restore() }
        window.addEventListener('storage', sync)
        return () => {
            migration.abort()
            clearTimeout(timer)
            if (kvSyncTimer) clearTimeout(kvSyncTimer)
            window.removeEventListener('popstate', route)
            window.removeEventListener('storage', sync)
        }
    })
    $effect(() => {
        if (!mounted || storageError) return
        try {
            const next = JSON.stringify(library)
            if (localStorage.getItem(storageKey) !== next) localStorage.setItem(storageKey, next)
            if (host?.devDebug && host.saveLibrary && next !== lastKvPayload) {
                const saveFn = host.saveLibrary
                if (kvSyncTimer) clearTimeout(kvSyncTimer)
                kvSyncTimer = setTimeout(() => {
                    lastKvPayload = next
                    void saveFn(next).catch(() => {})
                }, 800)
            }
        } catch { storageError = true }
    })
    $effect(() => {
        if (mounted && consent && showGrid) gridStarted = true
    })
    function acceptTerms() {
        rememberRisuTosAcceptance()
        consent = true
    }
    function navigate(to: Page) {
        if (to !== page) resetLibraryControls()
        if (to !== 'results') detail = null
        page = to
        root.scrollTop = 0
        if (!host) {
            const params = to === 'home' ? '' : to === 'results' ? (detail ? 'character=' + detail.id : paramsFor(query) || 'explore=1') : 'tab=' + to
            const state = to === 'results' && detail ? { regionDetail: true } : null
            if (portable) {
                if (currentSearch() !== params) history.pushState(state, '', '#' + params)
            } else {
                const next = params ? '?' + params : location.pathname
                if (location.search !== (params ? next : '')) history.pushState(state, '', next)
            }
        }
    }
    function homePage() {
        pausedSearch = null
        if (!sameQuery(query, start)) query = start
        detail = null
        navigate(host ? 'results' : 'home')
    }
    function go(next: Query) {
        if (!validQuery(next.q)) return notify(t('최대 10단어, 200자까지 가능해요.', 'Limit of 10 words and 200 characters.'))
        pausedSearch = null
        query = asQuery(next, !!host)
        if (library.remember && query.q) library.searches = [query, ...library.searches.filter(r => !sameQuery(r, query))].slice(0, 20)
        detail = null
        refresh++
        navigate('results')
    }
    function run(q: string) {
        const id = isCardInput(q) ? characterId(q) : null
        if (id) return visit(library.bookmarks.find(r => r.id === id) || { id, name: id })
        if (/^(?:https?:\/\/|realm\.risuai\.net\/)/i.test(q)) {
            return notify(t('RisuRealm 캐릭터 링크를 확인해 주세요.', 'Check the RisuRealm character link.'))
        }
        go(searchQuery(q))
    }
    function sort(sort: Sort) {
        const q = box.value()
        if (isCardInput(q) || /^https?:\/\//i.test(q)) return run(q)
        if (!detail && sort === query.sort && q === query.q) return
        if (sort === 'recommended' && q) {
            if (!validQuery(q)) return
            const previous = searchQuery(q)
            go(start)
            pausedSearch = previous
            box.clear()
            return
        }
        go({ q, sort })
    }
    function save(q: string) {
        const target = searchQuery(q)
        if (isSaved(q)) library.saved = library.saved.filter(r => !sameQuery(r, target))
        else library.saved = [target, ...library.saved]
        notify(isSaved(q) ? t('검색 조건을 저장했어요.', 'Search saved.') : t('저장한 검색을 지웠어요.', 'Saved search removed.'))
    }
    function visit(item: Reference | Card) {
        if (library.remember) library.recent = record(library.recent, item)
        if (host) return host.openRef(item)
        returnScroll = root.scrollTop
        preview = 'img' in item ? item : null
        detail = { id: item.id, name: item.name, coverId: library.bookmarks.find(b => b.id === item.id)?.coverId }
        refresh++
        navigate('results')
    }
    export function localCoverKey(id: string) { return library.bookmarks.find(b => b.id === id)?.localCover }
    export function isFavorite(id: string) { return library.bookmarks.some(b => b.id === id) }
    export function currentSidecarUrl() { return beta ? sidecarUrl : '' }
    export function notifyMetaChange(id: string, m: SidecarCardMeta) {
        if (sidecarUrl) { metaRevision++; remaining = pendingVotes().length }
        else liveMeta = { ...liveMeta, [id]: m }
    }
    export function bookmark(item: Reference & { img?: string }) {
        const old = library.bookmarks.find(b => b.id === item.id)
        if (old) {
            library.bookmarks = library.bookmarks.filter(b => b.id !== item.id)
            if (old.localCover) {
                const key = old.localCover
                setTimeout(() => {
                    if (!library.bookmarks.some(mark => mark.localCover === key)) void deleteCover(key)
                }, 7000)
            }
            notify(t('북마크를 해제했어요.', 'Bookmark removed.'), old)
        } else {
            const coverId = item.img || cardCache[item.id]?.img || (detail?.id === item.id ? detail.coverId : undefined)
            library.bookmarks.unshift({ id: item.id, name: item.name, folder: '', note: '', ...(coverId ? {coverId} : {}) })
            notify(t('북마크에 추가했어요.', 'Bookmarked.'))
        }
    }
    function syncResolvedName(id: string, name: string) {
        if (!name || name === id) return
        if (detail?.id === id && detail.name === id) detail = { ...detail, name }
        if (summary?.id === id && summary.name === id) summary = { id, name }
        if (host && library.recent.some(r => r.id === id && r.name === id)) {
            library.recent = library.recent.map(r => r.id === id && r.name === id ? { ...r, name } : r)
        }
    }
    function undoBookmark() {
        if (removed && !library.bookmarks.some(b => b.id === removed.id)) library.bookmarks.unshift(removed)
        notify(t('북마크를 복원했어요.', 'Bookmark restored.'))
    }
    function add(item?: Mark, preset = '') {
        cancelCover()
        editing = !!item
        link = item ? cardUrl(item.id) : preset
        form = item ? { ...item, coverId: cardCache[item.id]?.img || item.coverId } : { name: '', id: '', folder: '', note: '' }
        if (dialog && !dialog.open) dialog.showModal()
    }
    function inspect(item: Reference) {
        summary = { id: item.id, name: item.name }
        if (summaryDialog && !summaryDialog.open) summaryDialog.showModal()
    }
    export function editBookmark(item: Reference) {
        const old = library.bookmarks.find(b => b.id === item.id)
        add(old, cardUrl(item.id))
        if (!old && item.name !== item.id) form.name = item.name.slice(0, 140)
    }
    async function submitLink() {
        if (busy) return
        const id = characterId(link)
        if (!id) return
        const old = library.bookmarks.find(b => b.id === id)
        if (old && !editing) { add(old); return }
        const next = { ...form, id, name: form.name.trim() || id, folder: form.folder.trim(), note: form.note.trim() }
        if (pendingImage) {
            busy = true
            savingImage = true
            try { next.localCover = await saveCover(pendingImage) }
            catch {
                coverError = t('이미지 저장에 실패했어요. 브라우저 저장 공간을 확인해 주세요.', 'Unable to save the image. Check browser storage.')
                return
            } finally { busy = savingImage = false }
        }
        if (old?.localCover && old.localCover !== next.localCover) void deleteCover(old.localCover)
        library.bookmarks = [next, ...library.bookmarks.filter(b => b.id !== id)]
        dialog.close()
        notify(t('북마크를 저장했어요.', 'Bookmark saved.'))
    }
    function drop(e: DragEvent) {
        dragging = false
        const value = e.dataTransfer?.getData('text/uri-list')?.split('\n')[0] || e.dataTransfer?.getData('text/plain')
        if (value && characterId(value)) { e.preventDefault(); add(undefined, value) }
    }
    async function copy(value: string) {
        try { await navigator.clipboard.writeText(value); notify(t('링크를 복사했어요.', 'Link copied.')) }
        catch { notify(t('클립보드에 접근할 수 없어요.', 'Clipboard unavailable.')) }
    }
    function keyboard(e: KeyboardEvent) {
        if (e.defaultPrevented || e.isComposing || e.altKey || e.metaKey || e.ctrlKey || dialog?.open || summaryDialog?.open || host?.dialogOpen) return
        if (e.key === '/' && (browse || libraryTab) && !(e.target as HTMLElement)?.closest?.('input,textarea,[contenteditable]')) {
            e.preventDefault()
            if (libraryTab) libraryInput?.focus()
            else focusKey++
            root.scrollTop = 0
        }
    }
</script>
<svelte:window onkeydown={keyboard}/>
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="rr" data-theme={theme} class:rr-home={landing} class:rr-dragging={dragging} bind:this={root}
    ondragover={e => { e.preventDefault(); dragging = true }}
    ondragleave={e => { if (e.currentTarget === e.target) dragging = false }}
    ondrop={drop}>
    <header class="rr-top">
        <div class="rr-wrap rr-top-inner">
            {#if !landing}<button class="rr-brand" onclick={homePage}><img src={mark} alt=""/>Risu<span>Region</span></button>{/if}
            <nav>
                {#each nav as tab}
                    {@const Icon = tab.icon}
                    <button title={tab.label} aria-label={tab.label} aria-current={(tab.key === 'home' ? browse : page === tab.key) ? 'page' : undefined}
                        onclick={() => tab.key === 'home' ? homePage() : navigate(tab.key)}>
                        <Icon size={17} /><span class="rr-nav-label">{tab.label}</span>
                    </button>
                {/each}
            </nav>
            <div class="rr-row rr-actions">
                {#if host}
                    {#if host.toggleExpanded}
                        <button class="rr-icon" title={host.expanded ? t('RisuPost로 돌아가기', 'Back to RisuPost') : t('RisuRegion 전용 보기', 'Expand RisuRegion')} aria-label={host.expanded ? t('RisuPost로 돌아가기', 'Back to RisuPost') : t('RisuRegion 전용 보기', 'Expand RisuRegion')} onclick={host.toggleExpanded}>
                            {#if host.expanded}<Minimize size={16}/>{:else}<Maximize size={16}/>{/if}
                        </button>
                    {/if}
                    <button class="rr-button" title={t('링크로 설치', 'Import by link')} onclick={host.importById}><Download size={15}/><span>{t('링크로 설치', 'Import by link')}</span></button>
                {:else}
                    {#if post}
                        <a class="rr-go-post" href={post} target="_blank" rel="noreferrer" title="Go to RisuPost" aria-label="Go to RisuPost"><span>Go to RisuPost</span><ArrowUpRight size={13}/></a>
                    {/if}
                {/if}
                <button class="rr-icon" title={theme === 'light' ? t('다크 모드로 전환', 'Switch to dark mode') : t('라이트 모드로 전환', 'Switch to light mode')}
                    aria-label={theme === 'light' ? t('다크 모드', 'Dark mode') : t('라이트 모드', 'Light mode')} onclick={toggleTheme}>
                    {#if theme === 'light'}<Moon size={17}/>{:else}<Sun size={17}/>{/if}
                </button>
                {#if !host}
                    <button class="rr-icon" title={t('언어 전환 (한/EN/日/中)', 'Switch language (KO/EN/JA/ZH)')} aria-label={t('언어 전환', 'Switch language')} onclick={changeLanguage}><Languages size={18}/></button>
                {/if}
                <button class="rr-icon" aria-pressed={page === 'settings'} title={t('설정', 'Settings')} aria-label={t('설정', 'Settings')} onclick={() => navigate('settings')}><Settings size={18}/></button>
            </div>
        </div>
    </header>
    {#if storageError}
        <p class="rr-error rr-row" role="alert">
            <span>{t('브라우저 저장소를 읽거나 쓸 수 없어 변경 사항은 이 화면에서만 유지돼요.', 'Storage unavailable. Changes are temporary.')}</span>
            <button class="rr-button" onclick={resetCorruptedStorage}>{t('저장소 초기화', 'Reset storage')}</button>
        </p>
    {/if}
    {#if browse || libraryTab}
        <section class="rr-find">
            <div class="rr-wrap rr-controls">
                {#if landing}
                    <h1 class="rr-brand"><img src={mark} alt=""/>Risu<span>Region</span></h1>
                {/if}
                {#if libraryTab}
                    <div class="rr-form">
                        <div class="rr-search">
                            <Search size={18}/>
                            <input bind:this={libraryInput} bind:value={libraryFilter} aria-label={libraryPlaceholder} placeholder={libraryPlaceholder}/>
                            {#if libraryFilter}
                                <button class="rr-icon" aria-label={t('검색어 지우기', 'Clear search')} onclick={() => { libraryFilter = ''; libraryInput?.focus() }}><X size={16}/></button>
                            {/if}
                        </div>
                    </div>
                    <div class="rr-sorts">
                        {#each ([['recent', t('최근순','Newest')], ['oldest', t('오래된순','Oldest')], ['name', t('가나다순','A–Z')]] as const) as [key, title]}
                            <button aria-pressed={librarySort === key} onclick={() => librarySort = key}>{title}</button>
                        {/each}
                    </div>
                {:else}
                    <SearchBox bind:this={box} {ko} q={query.q} {run} {save} saved={isSaved} {home} {focusKey}
                        share={q => copy(host || portable ? searchUrl(searchQuery(q)) : location.origin + location.pathname + '?' + paramsFor(searchQuery(q)))} />
                    {#if !detail}
                        <div class="rr-sorts">
                            {#each (beta ? sorts : sorts.filter(s => s !== 'random' && s !== 'user_recommended')) as s}
                                {@const Icon = sortIcons[s]}
                                <button aria-pressed={query.sort === s} onclick={() => sort(s)}
                                    title={s === 'recommended' ? t('전체 캐릭터 추천', 'Recommendations across all characters') : undefined}><Icon size={15}/>{sortLabels[s]}</button>
                            {/each}
                        </div>
                    {/if}
                    {#if pausedSearch && !detail}
                        <div class="rr-resume">
                            <small>{t('전체 캐릭터 추천', 'All recommendations')}</small>
                            <button title={pausedSearch.q} onclick={() => go(pausedSearch)}><ArrowLeft size={13}/>{t('이전 검색', 'Resume search')}<span>{pausedSearch.q}</span></button>
                            <button aria-label={t('닫기','Dismiss')} onclick={() => pausedSearch = null}><X size={13}/></button>
                        </div>
                    {/if}
                {/if}
            </div>
        </section>
    {/if}
    {#if beta && sidecarUrl === defaultSidecar && remaining && ((!dismissed && showGrid && consent) || page === 'settings' || importing)}
        <section class="rr-wrap rr-row rr-import" aria-live="polite">
            <span>{importFailed
                ? t(`미반영 ${remaining}건 · 서버 연결과 태그 형식 또는 개수 제한을 확인해 주세요.`, `${remaining} pending. Check connectivity and tag limits.`)
                : importing ? t(`투표 반영 중 · ${remaining}건 남음`, `Importing votes · ${remaining} left`)
                : t(`이 기기의 추천·태그·동의·신고 등 ${remaining}건을 RisuRegion 서버에 보낼까요? 태그와 집계는 공개됩니다. 북마크와 방문 기록은 제외해요.`, `Send ${remaining} local votes, tags and reports to RisuRegion? Tags and totals are public. Bookmarks and history stay private.`)}</span>
            <button class="rr-primary" disabled={importing} onclick={transferVotes}>{importFailed ? t('다시 시도', 'Retry') : t('서버에 반영', 'Import votes')}</button>
            {#if !importing && page !== 'settings'}
                <button class="rr-button" onclick={() => { dismissed = true; localStorage.setItem('risuregion.dismissImport', '1') }}>{t('나중에 설정에서', 'Later in settings')}</button>
            {/if}
        </section>
    {/if}
    <main class="rr-wrap rr-main" inert={importing}>
        {#if page === 'collection'}
            <div class="rr-sheet">
                <div class="rr-row">
                    <button class="rr-icon" title={t('목록으로', 'Back')} aria-label={t('목록으로', 'Back')} onclick={homePage}><ArrowLeft size={17}/></button>
                    <h2>{sharedCollection?.title || t('공유 컬렉션', 'Shared collection')}</h2>
                    <div class="rr-spacer"></div>
                    {#if sharedCollection}
                        <button class="rr-button" onclick={() => {
                            if (!sharedCollection) return
                            void likeCollection(sidecarUrl, sharedCollection.slug).then(r => { if (sharedCollection) sharedCollection = { ...sharedCollection, likes: r.likes } }).catch(() => {})
                        }}>♥ {sharedCollection.likes}</button>
                    {/if}
                </div>
                {#if collectionError}
                    <p class="rr-error">{collectionError}</p>
                {:else if sharedCollection}
                    {#if sharedCollection.description}<p>{sharedCollection.description}</p>{/if}
                    <div class="rr-list">
                        {#each sharedCollection.items as item (item.id)}
                            <div class="rr-entry">
                                <button class="rr-item" onclick={() => visit({ id: item.id, name: item.name || item.id })}>
                                    <span class="rr-initial">{(item.name || item.id).slice(0, 1)}</span>
                                    <span>{item.name || item.id}<small>{item.id}</small></span><ArrowUpRight size={15}/>
                                </button>
                                <button class="rr-icon" title={t('좋아요', 'Favorite')} aria-label={t('좋아요', 'Favorite')} onclick={() => bookmark({ id: item.id, name: item.name || item.id })}><Heart size={16}/></button>
                            </div>
                        {/each}
                    </div>
                {:else}
                    <small role="status">{t('컬렉션 불러오는 중…', 'Loading collection…')}</small>
                {/if}
            </div>
        {:else if !browse}
            {#key page}<LibraryView {page} filter={libraryFilter} order={librarySort} bind:library bind:post bind:sidecarUrl {cardCache} {ko} {host} {visit} {go} {label} {copy} {bookmark} {add} {inspect} {notify}/>{/key}
        {:else if detail}
            <div class="rr-framebar rr-row">
                <button class="rr-icon" title={t('목록으로', 'Back to results')} aria-label={t('목록으로', 'Back to results')} onclick={() => history.state?.regionDetail ? history.back() : homePage()}><ArrowLeft size={17}/></button>
                <div class="rr-spacer"></div>
                <button class="rr-icon" title={t('새로고침', 'Refresh')} aria-label={t('새로고침', 'Refresh')} onclick={() => refresh++}><RefreshCw size={15}/></button>
                <button class="rr-icon" title={t('원본 주소 복사', 'Copy original link')} aria-label={t('원본 주소 복사', 'Copy original link')} onclick={() => copy(url)}><Copy size={15}/></button>
                <a class="rr-icon" href={url} title={t('원본', 'Original')} aria-label={t('원본', 'Original')} target="_blank" rel="noreferrer"><ExternalLink size={15}/></a>
            </div>
            {#key url + ':' + refresh}
                <div class="rr-detail">
                    {#await import('./CardOverview.svelte') then mod}
                        {@const Overview = mod.default}
                        <Overview item={detail} {ko} {beta} sidecarUrl={beta ? sidecarUrl : ''} expanded
                            preview={preview?.id === detail.id ? preview : (cardCache[detail.id] ?? null)}
                            bookmarked={!!activeMark} coverId={activeMark?.coverId || detail.coverId}
                            localCover={activeMark?.localCover} onEditCover={() => editBookmark(detail)}
                            onBookmark={() => bookmark(detail)}
                            onName={syncResolvedName}
                            onMetaChange={(id, m) => {
                                if (sidecarUrl) { metaRevision++; remaining = pendingVotes().length }
                                else liveMeta = { ...liveMeta, [id]: m }
                            }}
                            onOpenCard={ref => visit(ref)}
                            tag={word => go({ sort: 'trending', q: 'tag:' + word })}/>
                    {:catch}
                        <p class="rr-error">{t('카드 요약을 열 수 없어요. 원본을 확인해 주세요.', 'Unable to load the summary. Open the original.')}</p>
                    {/await}
                </div>
            {/key}
        {:else if mounted && !consent}
            <section class="rr-terms" aria-label={t('RisuAI 연결', 'Connect to RisuAI')}>
                <p>{t('캐릭터 목록을 보려면 RisuAI 이용약관과 개인정보처리방침을 확인해 주세요.', 'Review the RisuAI terms and privacy policy to load characters.')}</p>
                <div class="rr-row">
                    <a href="https://account.sionyw.com/terms" target="_blank" rel="noreferrer">{t('이용약관', 'Terms')}<ExternalLink size={12}/></a>
                    <a href="https://account.sionyw.com/privacy" target="_blank" rel="noreferrer">{t('개인정보처리방침', 'Privacy')}<ExternalLink size={12}/></a>
                    <button class="rr-primary" onclick={acceptTerms}>{t('동의하고 목록 보기', 'Agree and browse')}</button>
                </div>
            </section>
        {/if}
        {#if gridStarted}
            <div hidden={!showGrid}>
                <NativeResults {host} {ko} {query} {metaRevision} sidecarUrl={beta ? sidecarUrl : ''} {beta} bind:library {bookmark} {run} {go} {notify} {visit} onCards={mergeCardCache} externalMeta={liveMeta}/>
            </div>
        {/if}
    </main>
    {#if landing && !host}
        <footer class="rr-wrap">
            <span>RisuRegion · RisuPost</span>
            <a href="https://realm.risuai.net/help/search" target="_blank" rel="noreferrer">{t('검색 가이드', 'Search guide')}<ArrowUpRight size={13}/></a>
            <a href={url} target="_blank" rel="noreferrer">RisuRealm<ArrowUpRight size={13}/></a>
        </footer>
    {/if}
    <dialog bind:this={summaryDialog} aria-label={t('카드 요약', 'Card summary')} onclose={() => summary = null}>
        {#if summary}
            <div class="rr-sheet">
                <div class="rr-row">
                    <h2>{t('카드 요약', 'Card summary')}</h2>
                    <div class="rr-spacer"></div>
                    <button class="rr-icon" title={t('닫기', 'Close')} onclick={() => summaryDialog.close()}><X size={17}/></button>
                </div>
                {#await import('./CardOverview.svelte') then mod}
                    {@const Overview = mod.default}
                    <Overview item={summary} {ko} {host} {sidecarUrl}
                        preview={cardCache[summary.id] ?? null}
                        bookmarked={library.bookmarks.some(b => b.id === summary.id)}
                        coverId={library.bookmarks.find(b => b.id === summary.id)?.coverId}
                        localCover={library.bookmarks.find(b => b.id === summary.id)?.localCover}
                        onBookmark={() => bookmark(summary)}
                        onMetaChange={notifyMetaChange}
                        onName={syncResolvedName}
                        onOpenCard={ref => { summaryDialog.close(); visit(ref) }}
                        tag={word => { summaryDialog.close(); go({ sort: 'trending', q: 'tag:' + word }) }}/>
                {:catch}
                    <p class="rr-error">{t('카드 요약을 열 수 없어요. 새로고침해 주세요.', 'Reload to open the card summary.')}</p>
                {/await}
                <div class="rr-row">
                    <button class="rr-primary" onclick={() => { const item = summary; summaryDialog.close(); editBookmark(item) }}><Heart size={16}/>{t('북마크와 메모', 'Bookmark and notes')}</button>
                    <a class="rr-icon" title={t('원본', 'Original')} aria-label={t('원본', 'Original')} href={cardUrl(summary.id)} target="_blank" rel="noreferrer"><ExternalLink size={14}/></a>
                </div>
            </div>
        {/if}
    </dialog>
    <dialog bind:this={dialog} onclose={() => { if (!dialog.open) { cancelCover(); editing = false; form.localCover = undefined } }} oncancel={e => { if (savingImage) e.preventDefault() }} aria-label={t('북마크', 'Bookmark')}>
        <form class="rr-sheet" onsubmit={e => { e.preventDefault(); submitLink() }}>
            <div class="rr-row">
                <h2><FolderPlus size={18}/>{editing ? t('북마크 편집', 'Edit bookmark') : t('링크 추가', 'Add link')}</h2>
                <div class="rr-spacer"></div>
                <button type="button" class="rr-icon" title={t('닫기', 'Close')} disabled={savingImage} onclick={() => dialog.close()}><X size={17}/></button>
            </div>
            <label>{t('RisuRealm 캐릭터 링크 또는 ID', 'RisuRealm character link or ID')}
                <input type="text" bind:value={link} disabled={editing} required placeholder="https://realm.risuai.net/character/…" />
            </label>
            {#if link && !characterId(link)}<small role="alert">{t('캐릭터 주소나 ID를 확인해 주세요.', 'Check the character link or ID.')}</small>{/if}
            {#if editing}
                <div class="rr-thumb-editor">
                    <div class="rr-thumb-preview">
                        {#key editorImage}
                            {#if editorImage}<img src={editorImage} alt={t('썸네일 미리보기', 'Thumbnail preview')} referrerpolicy="no-referrer" onerror={e => { e.currentTarget.setAttribute('hidden', ''); form.coverId = undefined }}/>
                            {:else}{Array.from(form.name)[0]}{/if}
                        {/key}
                    </div>
                    <div>
                        <div class="rr-row">
                            <button type="button" class="rr-button" disabled={busy} onclick={() => chooseImage()}>{t('렐름 썸네일', 'Realm thumbnail')}</button>
                            <button type="button" class="rr-button" disabled={busy} onclick={() => picker?.click()}>{t('이미지 선택', 'Choose image')}</button>
                            <input hidden bind:this={picker} type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/gif" onchange={e => {
                                const file = e.currentTarget.files?.[0]
                                if (file) void chooseImage(file)
                                e.currentTarget.value = ''
                            }}/>
                        </div>
                        <small>{busy ? t('처리 중…','Working…') : t('직접 선택한 사진은 이 브라우저에만 저장돼요.', 'Custom images stay in this browser.')}</small>
                    </div>
                </div>
                {#if coverError}<small role="alert">{coverError}</small>{/if}
            {/if}
            <label>{t('표시 이름', 'Display name')}<input type="text" bind:value={form.name} maxlength="140" placeholder={t('비워 두면 ID가 표시돼요', 'Defaults to ID')}/></label>
            <label>{t('폴더', 'Folder')}<input type="text" list="rr-folders" bind:value={form.folder} maxlength="50"/></label>
            <datalist id="rr-folders">{#each [...new Set(library.bookmarks.map(b => b.folder).filter(Boolean))] as name}<option value={name}></option>{/each}</datalist>
            <label>{t('개인 메모', 'Notes')}<textarea rows="3" bind:value={form.note} maxlength="1000"></textarea></label>
            <button class="rr-primary" disabled={busy || !characterId(link)}><Link2 size={16}/>{t('북마크 저장', 'Save bookmark')}</button>
        </form>
    </dialog>
    {#if message}
        <div class="rr-toast" role="status">
            {message}
            {#if removed}<button onclick={undoBookmark}>{t('실행 취소', 'Undo')}</button>{/if}
        </div>
    {/if}
</div>
