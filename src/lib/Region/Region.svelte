<script lang="ts">
    import { onMount, tick, untrack } from 'svelte'
    import { Maximize, Minimize, Compass, History, Heart, BookMarked, Settings, X, Sparkles, Clock3, TrendingUp, Download, Shuffle, ArrowUpRight, ExternalLink, Link2, ArrowLeft, RefreshCw, FolderPlus, Copy, Languages, ThumbsUp, Users, Sun, Moon } from './icons'
    import mark from './mark.svg?inline'
    import NativeResults from './NativeResults.svelte'
    import { readRisuTosAccepted, rememberRisuTosAcceptance } from '../../ts/risuTerms'
    import SearchBox from './SearchBox.svelte'
    import LibraryView from './Library.svelte'
    import { start, readRoute, asQuery, paramsFor, cardUrl, searchUrl, characterId, isCardInput, downloadUrl, validQuery, sorts, type Query, type Sort } from './search'
    import { storageKey, parseLibrary, record, sameQuery, safeSearchToken, type Library, type Bookmark as Mark, type Reference, type Card } from './library'
    import type { RegionHost } from './host'
    import { postBase, postLink, postKey, defaultPost, type parseHandoff } from './handoff'
    import { sidecarKey, sidecarBase, fetchCollection, likeCollection, syncCooccurrence, type SidecarCollection, type SidecarCardMeta } from './sidecar'
    import './region.css'

    let { host, korean = true, lang = '', target, beta = true }: { host?: RegionHost, korean?: boolean, lang?: string, target?: ReturnType<typeof parseHandoff>, beta?: boolean } = $props()
    type Page = 'home' | 'results' | 'creators' | 'bookmarks' | 'recent' | 'saved' | 'settings' | 'collection'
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
    let sharedCollection = $state<SidecarCollection | null>(null)
    let collectionError = $state('')
    let dragging = $state(false)
    let page = $state<Page>(initial ? 'results' : 'home')
    let query = $state.raw<Query>(initial || start)
    let pausedSearch = $state.raw<Query | null>(null)
    let detail = $state<Reference | null>(null)
    let preview = $state.raw<Card | null>(null)
    let library = $state<Library>(parseLibrary('{}'))
    let storageError = $state(false)
    let message = $state('')
    let removed = $state<Mark | null>(null)
    let timer: ReturnType<typeof setTimeout>
    let dialog: HTMLDialogElement
    let summaryDialog: HTMLDialogElement
    let summary = $state<Reference | null>(null)
    let editing = $state(false)
    let link = $state('')
    let form = $state<Mark>({ id: '', name: '', folder: '', note: '' })
    let root: HTMLElement
    let focusKey = $state(0)
    let box = $state<ReturnType<typeof SearchBox>>()
    let consent = $state(false)
    let gridStarted = $state(false)
    let returnScroll = 0
    let refresh = $state(0)
    let mounted = $state(false)
    const themeKey = 'risuregion.theme.v1'
    let theme = $state<'light' | 'dark'>('light')
    function toggleTheme() {
        theme = theme === 'light' ? 'dark' : 'light'
        try { localStorage.setItem(themeKey, theme) } catch {}
    }
    let creatorsMap = $state<Record<string, { name: string, count: number, downloads: number }>>({})
    let creatorFilter = $state('')
    let creatorSort = $state<'downloads' | 'count' | 'name'>('downloads')
    let creatorMultiOnly = $state(false)
    let liveMeta = $state<Record<string, SidecarCardMeta>>({})
    const creatorList = $derived(
        Object.values(creatorsMap)
            .filter(c => (!creatorMultiOnly || c.count >= 2) && (!creatorFilter.trim() || c.name.toLowerCase().includes(creatorFilter.trim().toLowerCase())))
            .sort((a, b) => creatorSort === 'name'
                ? a.name.localeCompare(b.name)
                : creatorSort === 'count'
                    ? (b.count - a.count || b.downloads - a.downloads)
                    : (b.downloads - a.downloads || b.count - a.count))
    )
    function mergeCreators(list: { name: string, count: number, downloads: number }[]) {
        const next = { ...creatorsMap }
        for (const item of list) {
            const key = item.name.toLowerCase()
            const prev = next[key]
            next[key] = prev
                ? { name: item.name, count: Math.max(prev.count, item.count), downloads: Math.max(prev.downloads, item.downloads) }
                : item
        }
        creatorsMap = next
    }
    function sendToOpenRisuPost(cardId: string) {
        try {
            const ch = new BroadcastChannel('risupost:region:/RisuPost/app/')
            const rid = String(Date.now())
            ch.postMessage({ type: 'offer', id: rid, link: '#risuregion?character=' + cardId })
            setTimeout(() => ch.close(), 1500)
            notify(t('열려 있는 RisuPost 탭으로 카드를 보냈어요!', 'Sent card to open RisuPost tab!'))
        } catch {
            if (handoff) window.open(handoff, '_blank', 'noreferrer')
        }
    }
    const home = $derived(page === 'home')
    const browse = $derived(home || page === 'results')
    const landing = $derived(!host && browse && !detail)
    const showGrid = $derived(browse && !detail)
    const url = $derived(detail ? cardUrl(detail.id) : searchUrl(query))
    const handoff = $derived(postLink(post, query, detail?.id))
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
        { key: 'creators', label: t('제작자', 'Creators', '制作者', '创作者'), icon: Users },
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
            theme = savedTheme === 'dark' ? 'dark' : savedTheme === 'light' ? 'light' : (host ? 'dark' : 'light')
            post = postBase(localStorage.getItem(postKey) ?? '') || defaultPost
            sidecarUrl = sidecarBase(localStorage.getItem(sidecarKey) ?? '')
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
    function route() {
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
        consent = !!host || readRisuTosAccepted()
        if (host && target?.id) {
            host.openRef({ id: target.id, name: target.id })
        } else if (!host) {
            route()
            document.documentElement.lang = uiLang
            window.addEventListener('popstate', route)
        }
        mounted = true
        const sync = (e: StorageEvent) => { if (e.key === storageKey) restore() }
        window.addEventListener('storage', sync)
        return () => {
            clearTimeout(timer)
            window.removeEventListener('popstate', route)
            window.removeEventListener('storage', sync)
        }
    })
    $effect(() => {
        if (!mounted || storageError) return
        try {
            const next = JSON.stringify(library)
            if (localStorage.getItem(storageKey) !== next) localStorage.setItem(storageKey, next)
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
        detail = { id: item.id, name: item.name }
        refresh++
        navigate('results')
    }
    function bookmark(item: Reference) {
        const old = library.bookmarks.find(b => b.id === item.id)
        if (old) {
            library.bookmarks = library.bookmarks.filter(b => b.id !== item.id)
            notify(t('북마크를 해제했어요.', 'Bookmark removed.'), old)
        } else {
            library.bookmarks.unshift({ id: item.id, name: item.name, folder: '', note: '' })
            notify(t('북마크에 추가했어요.', 'Bookmarked.'))
            if (sidecarBase(sidecarUrl) && library.bookmarks.length >= 2) {
                void syncCooccurrence(sidecarUrl, library.bookmarks.map(b => b.id))
            }
        }
    }
    function syncResolvedName(id: string, name: string) {
        if (!name || name === id) return
        if (detail?.id === id && detail.name === id) detail = { id, name }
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
        editing = !!item
        link = item ? cardUrl(item.id) : preset
        form = item ? { ...item } : { name: '', id: '', folder: '', note: '' }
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
    function submitLink() {
        const id = characterId(link)
        if (!id) return
        const old = library.bookmarks.find(b => b.id === id)
        if (old && !editing) { add(old); return }
        const next = { id, name: form.name.trim() || id, folder: form.folder.trim(), note: form.note.trim() }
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
        if (e.key === '/' && browse && !(e.target as HTMLElement)?.closest?.('input,textarea,[contenteditable]')) {
            e.preventDefault()
            focusKey++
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
                    <button aria-current={(tab.key === 'home' ? browse : page === tab.key) ? 'page' : undefined}
                        onclick={() => tab.key === 'home' ? homePage() : navigate(tab.key)}>
                        <Icon size={16} />{tab.label}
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
                        <a class="rr-go-post" href={post} target="_blank" rel="noreferrer">Go to RisuPost<ArrowUpRight size={13}/></a>
                    {/if}
                    <button class="rr-icon" title={theme === 'light' ? t('다크 모드로 전환', 'Switch to dark mode') : t('라이트 모드로 전환', 'Switch to light mode')}
                        aria-label={theme === 'light' ? t('다크 모드', 'Dark mode') : t('라이트 모드', 'Light mode')} onclick={toggleTheme}>
                        {#if theme === 'light'}<Moon size={17}/>{:else}<Sun size={17}/>{/if}
                    </button>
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
    {#if browse}
        <section class="rr-find">
            <div class="rr-wrap rr-controls">
                {#if landing}
                    <h1 class="rr-brand"><img src={mark} alt=""/>Risu<span>Region</span></h1>
                {/if}
                <SearchBox bind:this={box} {ko} q={query.q} {run} {save} saved={isSaved} {home} {focusKey}
                    share={q => copy(host || portable ? searchUrl(searchQuery(q)) : location.origin + location.pathname + '?' + paramsFor(searchQuery(q)))} />
                <div class="rr-sorts">
                    {#each (beta ? sorts : sorts.filter(s => s !== 'random' && s !== 'user_recommended')) as s}
                        {@const Icon = sortIcons[s]}
                        <button aria-pressed={!detail && query.sort === s} onclick={() => sort(s)}
                            title={s === 'recommended' ? t('전체 캐릭터 추천', 'Recommendations across all characters') : undefined}><Icon size={15}/>{sortLabels[s]}</button>
                    {/each}
                </div>
                {#if pausedSearch && !detail}
                    <div class="rr-resume">
                        <small>{t('전체 캐릭터 추천', 'All recommendations')}</small>
                        <button title={pausedSearch.q} onclick={() => go(pausedSearch)}><ArrowLeft size={13}/>{t('이전 검색', 'Resume search')}<span>{pausedSearch.q}</span></button>
                        <button aria-label={t('닫기','Dismiss')} onclick={() => pausedSearch = null}><X size={13}/></button>
                    </div>
                {/if}
            </div>
        </section>
    {/if}
    <main class="rr-wrap rr-main">
        {#if page === 'creators'}
            <div class="rr-sheet">
                <div class="rr-row rr-library-head">
                    <h2>{t('제작자 목록', 'Creators')} <small>({creatorList.length})</small></h2>
                    <div class="rr-spacer"></div>
                    <select aria-label={t('제작자 정렬', 'Sort creators')} bind:value={creatorSort}>
                        <option value="downloads">{t('다운로드순', 'Most downloads')}</option>
                        <option value="count">{t('작품 수순', 'Most cards')}</option>
                        <option value="name">{t('이름순', 'Name A-Z')}</option>
                    </select>
                    <button class="rr-button" aria-pressed={creatorMultiOnly} onclick={() => creatorMultiOnly = !creatorMultiOnly}>
                        {t('2개 이상', '2+ cards')}
                    </button>
                    <input type="search" bind:value={creatorFilter} placeholder={t('제작자 검색...', 'Filter creators...')} />
                </div>
                {#if !creatorList.length}
                    <p class="rr-empty">{t('탐색 탭에서 목록을 불러오면 제작자 계정이 자동으로 모여요.', 'Browse characters first to populate creators.')}</p>
                {:else}
                    <div class="rr-creators-grid">
                        {#each creatorList as c (c.name)}
                            <button class="rr-creator-card" onclick={() => { const tok = safeSearchToken('author:', c.name); if (tok) go({ sort: 'downloads', q: tok }) }}>
                                <strong>@{c.name}</strong>
                                <small>{t(`발견된 작품 ${c.count}개 · 합계 다운로드 ${c.downloads.toLocaleString()}`, `${c.count} card(s) · ${c.downloads.toLocaleString()} downloads`)}</small>
                            </button>
                        {/each}
                    </div>
                {/if}
            </div>
        {:else if page === 'collection'}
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
            {#key page}<LibraryView {page} bind:library bind:post bind:sidecarUrl {ko} {host} {visit} {go} {label} {copy} {bookmark} {add} {inspect} {notify}/>{/key}
        {:else if detail}
            <div class="rr-framebar rr-row">
                <button class="rr-icon" title={t('목록으로', 'Back to results')} aria-label={t('목록으로', 'Back to results')} onclick={() => history.state?.regionDetail ? history.back() : homePage()}><ArrowLeft size={17}/></button>
                <button class="rr-icon" title={t('좋아요(북마크)', 'Favorite')} aria-label={t('좋아요(북마크)', 'Favorite')} onclick={() => editBookmark(detail)}><Heart size={16}/></button>
                {#each (['png-v3','json-v3'] as const) as format}
                    <a class="rr-button" href={downloadUrl(detail.id, format)} target="_blank" rel="noreferrer">{format.split('-')[0].toUpperCase()}</a>
                {/each}
                <div class="rr-spacer"></div>
                {#if !host && handoff}
                    <button class="rr-button" title={t('열려 있는 RisuPost 탭으로 바로 전송', 'Send to open RisuPost tab')} onclick={() => sendToOpenRisuPost(detail.id)}>{t('열린 RisuPost로 전송', 'Send to tab')}</button>
                    <a class="rr-button rr-primary rr-post" href={handoff} title={t('RisuPost에서 바로 열기/설치', 'Open / Install in RisuPost')} target="_blank" rel="noreferrer">{t('RisuPost로 설치', 'Install in RisuPost')}<ArrowUpRight size={14}/></a>
                {/if}
                <button class="rr-icon" title={t('새로고침', 'Refresh')} aria-label={t('새로고침', 'Refresh')} onclick={() => refresh++}><RefreshCw size={15}/></button>
                <button class="rr-icon" title={t('원본 주소 복사', 'Copy original link')} aria-label={t('원본 주소 복사', 'Copy original link')} onclick={() => copy(url)}><Copy size={15}/></button>
                <a class="rr-button" href={url} target="_blank" rel="noreferrer">{t('원본', 'Original')}<ExternalLink size={14}/></a>
            </div>
            {#key url + ':' + refresh}
                <div class="rr-detail">
                    {#await import('./CardOverview.svelte') then mod}
                        {@const Overview = mod.default}
                        <Overview item={detail} {ko} {beta} sidecarUrl={beta ? sidecarUrl : ''} expanded preview={preview?.id === detail.id ? preview : null}
                            onName={syncResolvedName}
                            onMetaChange={(id, m) => { liveMeta = { ...liveMeta, [id]: m } }}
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
                <NativeResults {host} {ko} {query} sidecarUrl={beta ? sidecarUrl : ''} {beta} bind:library {bookmark} {run} {go} {notify} {visit} onCreators={mergeCreators} externalMeta={liveMeta}/>
            </div>
        {/if}
    </main>
    {#if landing}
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
                    <Overview item={summary} {ko} {sidecarUrl}
                        onName={syncResolvedName}
                        onOpenCard={ref => { summaryDialog.close(); visit(ref) }}
                        tag={word => { summaryDialog.close(); go({ sort: 'trending', q: 'tag:' + word }) }}/>
                {:catch}
                    <p class="rr-error">{t('카드 요약을 열 수 없어요. 새로고침해 주세요.', 'Reload to open the card summary.')}</p>
                {/await}
                <div class="rr-row">
                    <button class="rr-primary" onclick={() => { const item = summary; summaryDialog.close(); editBookmark(item) }}><Heart size={16}/>{t('북마크와 메모', 'Bookmark and notes')}</button>
                    <a class="rr-button" href={cardUrl(summary.id)} target="_blank" rel="noreferrer">{t('원본', 'Original')}<ExternalLink size={14}/></a>
                </div>
            </div>
        {/if}
    </dialog>
    <dialog bind:this={dialog} aria-label={t('북마크', 'Bookmark')}>
        <form class="rr-sheet" onsubmit={e => { e.preventDefault(); submitLink() }}>
            <div class="rr-row">
                <h2><FolderPlus size={18}/>{editing ? t('북마크 편집', 'Edit bookmark') : t('링크 추가', 'Add link')}</h2>
                <div class="rr-spacer"></div>
                <button type="button" class="rr-icon" title={t('닫기', 'Close')} onclick={() => dialog.close()}><X size={17}/></button>
            </div>
            <label>{t('RisuRealm 캐릭터 링크 또는 ID', 'RisuRealm character link or ID')}
                <input type="text" bind:value={link} disabled={editing} required placeholder="https://realm.risuai.net/character/…" />
            </label>
            {#if link && !characterId(link)}<small role="alert">{t('캐릭터 주소나 ID를 확인해 주세요.', 'Check the character link or ID.')}</small>{/if}
            <label>{t('표시 이름', 'Display name')}<input type="text" bind:value={form.name} maxlength="140" placeholder={t('비워 두면 ID가 표시돼요', 'Defaults to ID')}/></label>
            <label>{t('폴더', 'Folder')}<input type="text" list="rr-folders" bind:value={form.folder} maxlength="50"/></label>
            <datalist id="rr-folders">{#each [...new Set(library.bookmarks.map(b => b.folder).filter(Boolean))] as name}<option value={name}></option>{/each}</datalist>
            <label>{t('개인 메모', 'Notes')}<textarea rows="3" bind:value={form.note} maxlength="1000"></textarea></label>
            <button class="rr-primary" disabled={!characterId(link)}><Link2 size={16}/>{t('북마크 저장', 'Save bookmark')}</button>
        </form>
    </dialog>
    {#if message}
        <div class="rr-toast" role="status">
            {message}
            {#if removed}<button onclick={undoBookmark}>{t('실행 취소', 'Undo')}</button>{/if}
        </div>
    {/if}
</div>
