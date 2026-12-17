<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { createCoverLoader } from './covers'
    import { ArrowLeft, ArrowRight, BookOpen, Bookmark, EyeOff, Image, LayoutGrid, Grid3x3, List, MessageCircle, RefreshCw, SlidersHorizontal, Download, Eye, Smile, Link2, Shuffle } from './icons'
    import { ArrowUpRight, ExternalLink } from './icons'
    import { filterCards, defaultFilter, normalizePage, record, stripHtmlEntities, safeSearchToken, type Library, type Card, type PageFilter, type Reference } from './library'
    import type { RegionHost } from './host'
    import { searchUrl, toggleWord, type Query } from './search'
    import { loadRealmPage, realmImage, webHub } from '../../ts/realmClient'
    import { risupostVer } from '../../ts/appVersion'
    import { fetchBatchMeta, fetchTrendingTags, sidecarBase, type SidecarCardMeta } from './sidecar'

    const POPULAR_TAGS = ['female', 'male', 'romance', 'fantasy', 'rpg', 'simulation', 'anime', 'oc', 'comedy', 'slice-of-life']

    let { host, ko, query, library = $bindable(), bookmark, run, go, notify, visit, handoff, sidecarUrl = '', beta = true }: {
        host?: RegionHost, ko: boolean, query: Query, library: Library, bookmark: (ref: Reference) => void,
        visit: (item: Card) => void, handoff?: string, sidecarUrl?: string, beta?: boolean,
        run: (q: string) => void, go?: (q: Query) => void, notify: (s: string) => void
    } = $props()
    let page = $state(0)
    let nsfw = $state(false)
    let loading = $state(true)
    let failed = $state(false)
    let notice = $state('')
    let errorCode = $state('')
    const emptyIndex = new Map<string, number>()
    let cards = $state.raw<Card[]>([])
    let filter = $state(defaultFilter())
    let showFilter = $state(false)
    let attempt = $state(0)
    let anchor: HTMLDivElement
    let metaMap = $state.raw<Record<string, SidecarCardMeta>>({})
    let communityTrending = $state<string[]>([])
    const { cover, disconnect } = createCoverLoader()
    onDestroy(disconnect)

    const filters = $derived([
        ['exactTag', ko ? '태그 정확 일치 (male/female 구분)' : 'Exact tag match'],
        ['strictSafe', ko ? '안전 필터 강화 (미표기 NSFW 숨김)' : 'Strict safe filter'],
        ['unseen', ko ? '본 카드 제외' : 'Unseen'], ['uninstalled', ko ? '설치한 카드 제외' : 'Not installed'],
        ['assets', ko ? '에셋 포함' : 'Assets'], ['lore', ko ? '로어북 포함' : 'Lorebook'],
        ['ko', ko ? '한국어 설명' : 'Korean description'], ['links', ko ? '링크 포함' : 'Contains links']
    ] as [keyof PageFilter, string][])
    const hidden = $derived(new Set(library.hidden.map(r => r.id)))
    const seen = $derived(new Set(library.recent.map(r => r.id)))
    const favorites = $derived(new Set(library.bookmarks.map(r => r.id)))
    const visible = $derived(
        filterCards(cards.filter(c => !host?.blocked.has(c.creator)), beta ? filter : { ...filter, exactTag: false, strictSafe: false }, hidden, seen, host?.installed ?? emptyIndex, library.muted, query.q, nsfw)
            .filter(c => {
                if (beta && !nsfw && filter.strictSafe && (metaMap[c.id]?.flags?.nsfw_unflagged ?? 0) >= 3) return false
                return true
            })
    )
    const activeFilterCount = $derived(
        (['unseen', 'uninstalled', 'assets', 'lore', 'ko', 'links'] as (keyof PageFilter)[]).filter(k => filter[k]).length
    )
    const paged = $derived(!['recommended', 'random'].includes(query.sort))
    const popularTagList = $derived([...new Set([...communityTrending, ...POPULAR_TAGS])].slice(0, 14))

    let activeQuery: Query
    async function load(requested: Query, index: number, includeAdult: boolean, signal: AbortSignal) {
        if (host) {
            const list = await host.load(requested, index, includeAdult, signal)
            if (requested.sort === 'random' && list.length === 0 && !signal.aborted) {
                const fallbackPage = Math.floor(Math.random() * 12)
                const alt = await host.load({ q: requested.q, sort: 'trending' }, fallbackPage, includeAdult, signal)
                return [...alt].sort(() => Math.random() - 0.5)
            }
            return list
        }
        const result = await loadRealmPage(webHub, risupostVer, {
            search: requested.q, page: index, sort: requested.sort === 'latest' ? '' : requested.sort,
            nsfw: false, signal,
        })
        if (!signal.aborted) notice = stripHtmlEntities(result.notice)
        if (requested.sort === 'random' && result.cards.length === 0 && !signal.aborted) {
            const fallbackPage = Math.floor(Math.random() * 12)
            const alt = await loadRealmPage(webHub, risupostVer, {
                search: requested.q, page: fallbackPage, sort: 'trending', nsfw: false, signal,
            })
            return [...alt.cards].sort(() => Math.random() - 0.5)
        }
        return result.cards
    }
    function description(card: Card) {
        if (host) return host.description(card)
        const sections = [...card.desc.matchAll(/# `(.+?)`\r?\n([\s\S]+?)(?=\r?\n# `|$)/g)]
        const language = ko ? 'ko' : 'en'
        return sections.find(s => s[1] === language)?.[2] ?? sections.find(s => s[1] === 'en')?.[2] ?? sections[0]?.[2] ?? card.desc
    }
    // Only network inputs invalidate the request. Local filters never refetch.
    // Avoid mutating tracked `page` inside the same effect that reads it (prevents duplicate fetch).
    $effect(() => {
        const requested = query
        const queryChanged = activeQuery !== requested
        let targetPage = page
        if (queryChanged) {
            activeQuery = requested
            targetPage = 0
            if (untrack(() => page) !== 0) {
                untrack(() => { page = 0 })
            }
        }
        const request = new AbortController()
        void attempt
        void host?.reload
        loading = true
        failed = false
        errorCode = ''
        notice = ''
        const timeout = setTimeout(() => { request.abort(); failed = true; loading = false }, 18000)
        load(requested, targetPage, nsfw, request.signal).then(list => {
            if (!request.signal.aborted) cards = normalizePage(list)
        }).catch(error => {
            if (!request.signal.aborted) {
                errorCode = error instanceof Error ? error.message.match(/HTTP (\d{3})/)?.[1] ?? '' : ''
                failed = true
            }
        }).finally(() => {
            clearTimeout(timeout)
            if (!request.signal.aborted) loading = false
        })
        return () => { clearTimeout(timeout); request.abort() }
    })

    // Optional sidecar batch overlay (never touches RisuRealm).
    $effect(() => {
        const base = sidecarBase(sidecarUrl)
        const ids = cards.map(c => c.id)
        if (!base || !ids.length) { metaMap = {}; return }
        const ctrl = new AbortController()
        void fetchBatchMeta(base, ids, ctrl.signal).then(items => {
            if (!ctrl.signal.aborted) metaMap = items
        }).catch(() => {})
        return () => ctrl.abort()
    })

    $effect(() => {
        const base = sidecarBase(sidecarUrl)
        if (!base) { communityTrending = []; return }
        const ctrl = new AbortController()
        void fetchTrendingTags(base, ctrl.signal).then(list => {
            if (!ctrl.signal.aborted) communityTrending = list.map(x => x.tag)
        }).catch(() => {})
        return () => ctrl.abort()
    })

    function open(card: Card, group = visible) {
        if (!host) return visit(card)
        if (library.remember) library.recent = record(library.recent, card)
        host.open(card, tag => {
            const tok = safeSearchToken('tag:', tag)
            if (tok) run(toggleWord(query.q, tok))
        }, direction => {
            const next = group[group.indexOf(card) + direction]
            if (next) open(next, group)
        })
    }
    function navigate(to: number) {
        page = to
        anchor.scrollIntoView({ block: 'start' })
    }
    function hide(card: Card) {
        library.hidden = [{ id: card.id, name: card.name }, ...library.hidden]
        notify(ko ? '카드를 숨겼어요. 설정에서 복원할 수 있어요.' : 'Hidden. Restore it in Settings.')
    }
    function openPopularTag(tag: string) {
        const tok = safeSearchToken('tag:', tag)
        if (!tok) return
        if (go) {
            go({ q: tok, sort: query.sort === 'downloads' ? 'downloads' : 'trending' })
        } else {
            run(tok)
        }
    }
    function pickRandomOne() {
        if (!visible.length) {
            attempt++
            return
        }
        const chosen = visible[Math.floor(Math.random() * visible.length)]
        open(chosen)
    }
</script>
<div class="rr-native" bind:this={anchor}>
    {#if beta}
        <div class="rr-row rr-tag-bar" aria-label={ko ? '태그별 인기' : 'Popular tags'}>
            <small>{ko ? '태그별 인기' : 'Popular tags'}</small>
            {#each popularTagList as ptag}
                {@const active = query.q.toLowerCase().split(/\s+/).includes('tag:' + ptag.toLowerCase())}
                <button class="rr-tag-chip" aria-pressed={active} onclick={() => openPopularTag(ptag)}>#{ptag}</button>
            {/each}
        </div>
    {/if}
    <div class="rr-row rr-tools">
        <button class="rr-button" aria-expanded={showFilter} onclick={() => showFilter = !showFilter}>
            <SlidersHorizontal size={15}/>{ko ? '결과 필터' : 'Filters'}
            {#if activeFilterCount} · {activeFilterCount}{/if}
        </button>
        {#if host}
            <button class="rr-button" aria-pressed={nsfw} onclick={() => { nsfw = !nsfw; page = 0 }}>NSFW</button>
        {/if}
        {#if beta}
            <button class="rr-button" title={ko ? '현재 목록에서 랜덤 1장 뽑기' : 'Pick a random card'} onclick={pickRandomOne}>
                <Shuffle size={14}/>{ko ? '오늘 뭐 먹지?' : 'Surprise me'}
            </button>
        {/if}
        {#if !loading && !failed}<small>{visible.length} / {cards.length}</small>{/if}
        <div class="rr-spacer"></div>
        {#if !host}
            {#if handoff}
                <a class="rr-post" href={handoff} title={ko ? 'RisuPost에서 열기' : 'Open in RisuPost'} target="_blank" rel="noreferrer">RisuPost<ArrowUpRight size={13}/></a>
            {/if}
            <a class="rr-icon" href={searchUrl(query)} title={ko ? '원본 열기' : 'Open original'} aria-label={ko ? '원본 열기' : 'Open original'} target="_blank" rel="noreferrer"><ExternalLink size={15}/></a>
        {/if}
        <button class="rr-icon" title={ko ? '새로고침' : 'Refresh'} aria-label={ko ? '새로고침' : 'Refresh'} onclick={() => attempt++}><RefreshCw size={16}/></button>
        {#each ([['small', Grid3x3, ko ? '작게' : 'Compact'], ['grid', LayoutGrid, ko ? '크게' : 'Grid'], ['list', List, ko ? '목록' : 'List']] as const) as [kind, Icon, label]}
            <button class="rr-icon" title={label} aria-label={label} aria-pressed={library.layout === kind} onclick={() => library.layout = kind}><Icon size={17}/></button>
        {/each}
    </div>
    {#if showFilter}
        <div class="rr-inline">
            <small>{ko ? '현재 페이지에서만' : 'On this page'}</small>
            {#each filters.filter(([key]) => (host || key !== 'uninstalled') && (!nsfw || key !== 'strictSafe')) as [key, label]}
                <button aria-pressed={!!filter[key]} onclick={() => filter[key] = !filter[key]}>{label}</button>
            {/each}
            <button onclick={() => filter = defaultFilter()}>{ko ? '초기화' : 'Reset'}</button>
        </div>
    {/if}
    {#if host?.notice || notice}<p class="rr-notice">{host?.notice || notice}</p>{/if}
    {#if failed}
        <div class="rr-empty" role="alert">
            {#if errorCode === '429'}
                {ko ? '요청이 많아요. 잠시 후 다시 시도해 주세요.' : 'Too many requests. Try again later.'}
            {:else if errorCode === '403' || errorCode === '401'}
                {ko ? '이 목록은 RisuRealm에서 확인해 주세요.' : 'Open the original to view this page.'}
            {:else}
                {ko ? '목록을 불러오지 못했어요.' : 'Could not load this page.'}
            {/if}
            <div class="rr-row">
                {#if !['401','403'].includes(errorCode)}
                    <button class="rr-primary" onclick={() => attempt++}>{ko ? '다시 시도' : 'Retry'}</button>
                {/if}
                <a class="rr-button" href={searchUrl(query)} target="_blank" rel="noreferrer">RisuRealm<ExternalLink size={14}/></a>
            </div>
        </div>
    {:else if loading}
        <div class="rr-cards" data-layout={library.layout} aria-busy="true" aria-label={ko ? '불러오는 중' : 'Loading'}>
            {#each Array(8) as _}<div class="rr-placeholder"></div>{/each}
        </div>
    {:else if !visible.length}
        <div class="rr-empty">{cards.length ? (ko ? '필터 또는 숨김 설정으로 모든 결과가 가려졌어요.' : 'Every result is filtered or hidden.') : (ko ? '검색 결과가 없어요.' : 'No results.')}</div>
    {:else}
        <div class="rr-cards" data-layout={library.layout}>
            {#each visible as card, position (card.id)}
                {@const image = host ? host.image(card) : realmImage(webHub, card.img)}
                {@const index = host?.installed.get(card.id)}
                {@const extra = metaMap[card.id]}
                <article class="rr-card">
                    <button class="rr-cover" onclick={() => open(card)} aria-label={card.name}>
                        <span class="rr-fallback" aria-hidden="true">{Array.from(card.name)[0]}</span>
                        {#if image}
                            <img use:cover={{url: image, eager: position < 2}} alt="" referrerpolicy="no-referrer" decoding="async"
                                fetchpriority={position < 2 ? 'high' : 'auto'} onerror={e => e.currentTarget.setAttribute('hidden', '')}/>
                        {/if}
                        {#if seen.has(card.id)}<span><Eye size={13}/>{ko ? '열람' : 'Seen'}</span>{/if}
                    </button>
                    <div class="rr-card-actions">
                        <button class="rr-icon" aria-pressed={favorites.has(card.id)} title={ko ? '북마크' : 'Bookmark'} aria-label={ko ? '북마크' : 'Bookmark'} onclick={() => bookmark(card)}><Bookmark size={16} fill={favorites.has(card.id) ? 'currentColor' : 'none'}/></button>
                        <button class="rr-icon" title={ko ? '숨기기' : 'Hide'} aria-label={ko ? '숨기기' : 'Hide'} onclick={() => hide(card)}><EyeOff size={15}/></button>
                    </div>
                    <div class="rr-body">
                        <button class="rr-card-title" title={card.name} onclick={() => open(card)}>{card.name}</button>
                        {#if card.authorname || card.creatorName}
                            {@const author = card.authorname || card.creatorName}
                            <button class="rr-author" onclick={() => { const tok = safeSearchToken('author:', author); if (tok) run(tok) }}>@{author}</button>
                        {/if}
                        <p>{description(card)}</p>
                        <div class="rr-tags">
                            {#each card.tags?.slice(0, 4) ?? [] as tag}
                                <button onclick={() => { const tok = safeSearchToken('tag:', tag); if (tok) run(toggleWord(query.q, tok)) }}>#{tag}</button>
                            {/each}
                            {#if extra?.tags?.length}
                                {#each extra.tags.filter(t => t.up > t.down).slice(0, 2) as ct}
                                    <button class="rr-ctag" title={ko ? `유저 추천 태그 (+${ct.up})` : `Community tag (+${ct.up})`} onclick={() => { const tok = safeSearchToken('tag:', ct.tag); if (tok) run(toggleWord(query.q, tok)) }}>+{ct.tag}</button>
                                {/each}
                            {/if}
                        </div>
                        <div class="rr-meta">
                            <Download size={13}/>{card.download}
                            {#if card.hasAsset}<Image size={14} aria-label={ko ? '에셋' : 'Assets'}/>{/if}
                            {#if card.hasEmotion}<Smile size={14} aria-label={ko ? '감정' : 'Emotion'}/>{/if}
                            {#if card.hasLore}<BookOpen size={14} aria-label={ko ? '로어북' : 'Lorebook'}/>{/if}
                            {#if /https?:\/\//i.test(card.desc)}<Link2 size={14} aria-label={ko ? '링크' : 'Links'}/>{/if}
                            {#if (extra?.flags?.nsfw_unflagged ?? 0) > 0}<span class="rr-warn">NSFW?</span>{/if}
                            {#if index !== undefined}
                                <button onclick={() => host.openChat(index)}><MessageCircle size={13}/>{ko ? '채팅' : 'Chat'}</button>
                            {/if}
                        </div>
                    </div>
                </article>
            {/each}
        </div>
    {/if}
    {#if paged && !loading && (page || cards.length) && !failed}
        <div class="rr-pager">
            <button class="rr-button" disabled={!page} onclick={() => navigate(page - 1)}><ArrowLeft size={15}/>{ko ? '이전' : 'Prev'}</button>
            {page + 1}
            <button class="rr-button" disabled={!cards.length} onclick={() => navigate(page + 1)}>{ko ? '다음' : 'Next'}<ArrowRight size={15}/></button>
        </div>
    {/if}
</div>
