<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { createCoverLoader } from './covers'
    import { ArrowLeft, ArrowRight, BookOpen, Download, ExternalLink, EyeOff, Heart, Image, LayoutGrid, Link2, List, MessageCircle, RefreshCw, Shuffle, SlidersHorizontal, Smile, ThumbsUp } from './icons'
    import { filterCards, defaultFilter, normalizePage, record, stripHtmlEntities, safeSearchToken, type Library, type Card, type PageFilter, type Reference } from './library'
    import type { RegionHost } from './host'
    import { searchUrl, toggleWord, type Query } from './search'
    import { loadRealmPage, realmImage, webHub } from '../../ts/realmClient'
    import { risupostVer } from '../../ts/appVersion'
    import {
        fetchBatchMeta,
        fetchTopRecommended,
        fetchTrendingTags,
        isCommunityBroken,
        isCommunityNsfw,
        readLocalMeta,
        sidecarBase,
        type SidecarCardMeta,
    } from './sidecar'

    const POPULAR_TAGS = ['female', 'male', 'romance', 'fantasy', 'rpg', 'simulation', 'anime', 'oc', 'comedy', 'slice-of-life']
    const GRID_SIZE_KEY = 'risuregion.gridSize.v1'
    type TrendPeriod = 'default' | 'day' | 'week' | 'month' | 'year' | 'all'
    const PERIOD_MS: Record<Exclude<TrendPeriod, 'default' | 'all'>, number> = {
        day: 86_400_000,
        week: 7 * 86_400_000,
        month: 30 * 86_400_000,
        year: 365 * 86_400_000,
    }

    let {
        host, ko, query, library = $bindable(), bookmark, run, go, notify, visit,
        sidecarUrl = '', beta = true, onCards, externalMeta = {}, metaRevision = 0,
    }: {
        host?: RegionHost, ko: boolean, query: Query, library: Library, bookmark: (ref: Reference) => void,
        visit: (item: Card) => void, sidecarUrl?: string, beta?: boolean,
        onCards?: (list: Card[]) => void,
        externalMeta?: Record<string, SidecarCardMeta>,
        metaRevision?: number,
        run: (q: string) => void, go?: (q: Query) => void, notify: (s: string) => void
    } = $props()

    let page = $state(0)
    let nsfw = $state(false)
    let showBroken = $state(false)
    let trendPeriod = $state<TrendPeriod>('default')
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
    let topRecCounts = $state.raw<Record<string, number>>({})
    let communityTrending = $state<string[]>([])
    let sessionBlurred = $state<Set<string>>(new Set())

    function readGridSize(): number {
        try {
            const v = Number(localStorage.getItem(GRID_SIZE_KEY))
            if (Number.isFinite(v) && v >= 130 && v <= 340) return v
        } catch {}
        return 200
    }
    let gridSize = $state(readGridSize())
    $effect(() => {
        try { localStorage.setItem(GRID_SIZE_KEY, String(gridSize)) } catch {}
    })
    const isLargeGrid = $derived(library.layout !== 'list' && gridSize >= 260)

    const { cover, disconnect } = createCoverLoader()
    onDestroy(disconnect)

    const filters = $derived([
        ['exactTag', ko ? '정확한 태그 일치' : 'Exact tag match'],
        ['strictSafe', ko ? '엄격한 안전 필터' : 'Strict safe filter'],
        ['unseen', ko ? '본 카드 제외' : 'Unseen'], ['uninstalled', ko ? '설치한 카드 제외' : 'Not installed'],
        ['assets', ko ? '에셋 포함' : 'Assets'], ['lore', ko ? '로어북 포함' : 'Lorebook'],
        ['ko', ko ? '한국어 설명' : 'Korean description'], ['links', ko ? '링크 포함' : 'Contains links']
    ] as [keyof PageFilter, string][])

    const periodLabels = $derived<[TrendPeriod, string][]>([
        ['default', ko ? '기본' : 'Default'],
        ['day', ko ? '하루' : 'Day'],
        ['week', ko ? '일주일' : 'Week'],
        ['month', ko ? '한달' : 'Month'],
        ['year', ko ? '1년' : 'Year'],
        ['all', ko ? '전체' : 'All'],
    ])

    // Hidden IDs exclude cards blurred during THIS session (they vanish on refresh or navigation)
    const hardHidden = $derived(new Set(library.hidden.map(r => r.id).filter(id => !sessionBlurred.has(id))))
    const seen = $derived(new Set(library.recent.map(r => r.id)))
    const favorites = $derived(new Set(library.bookmarks.map(r => r.id)))

    function cardMeta(id: string): SidecarCardMeta | undefined {
        return sidecarUrl ? metaMap[id] : externalMeta[id] ?? metaMap[id]
    }

    function parseDownloadCount(dl: string | number | undefined): number {
        if (typeof dl === 'number') return dl
        const s = String(dl || '').trim().toLowerCase()
        if (s.endsWith('k')) return Math.round(parseFloat(s) * 1000) || 0
        if (s.endsWith('m')) return Math.round(parseFloat(s) * 1_000_000) || 0
        return parseInt(s, 10) || 0
    }

    function cardDateMs(card: Card): number {
        const d = Number((card as Record<string, unknown>).date || 0)
        if (!d) return 0
        // RisuRealm date is stored in minutes or seconds depending on card age
        if (d > 1e12) return d
        if (d > 1e9) return d * 1000
        return d * 60_000
    }

    function inferCardBotType(card: Card): string {
        const tags = (card.tags || []).map(t => t.toLowerCase())
        if (tags.some(t => /simulation|rpg|world|sandbox|시뮬/.test(t)) || /시뮬|simulator/i.test(card.name)) {
            return ko ? '시뮬봇' : 'Simulation'
        }
        if (tags.some(t => /multiple|group|harem|multi|다인|하렘/.test(t))) {
            return ko ? '다인봇' : 'Multi'
        }
        return ko ? '단일봇' : 'Single'
    }

    const visible = $derived.by(() => {
        const baseList = filterCards(
            cards.filter(c => !host?.blocked.has(c.creator)),
            beta ? filter : { ...filter, exactTag: false, strictSafe: false },
            hardHidden, seen, host?.installed ?? emptyIndex, library.muted, query.q, nsfw
        ).filter(c => {
            const m = cardMeta(c.id)
            if (beta && !nsfw && isCommunityNsfw(m)) return false
            if (beta && !showBroken && isCommunityBroken(m)) return false
            if (beta && showBroken && !isCommunityBroken(m)) return false
            if (beta && query.sort === 'trending' && trendPeriod !== 'default' && trendPeriod !== 'all') {
                const ms = cardDateMs(c)
                if (ms > 0 && Date.now() - ms > PERIOD_MS[trendPeriod]) return false
            }
            return true
        })
        if (beta && query.sort === 'user_recommended') {
            return [...baseList].sort((a, b) =>
                Math.max(cardMeta(b.id)?.recommends ?? 0, topRecCounts[b.id] ?? 0)
                - Math.max(cardMeta(a.id)?.recommends ?? 0, topRecCounts[a.id] ?? 0)
            )
        }
        if (beta && query.sort === 'trending' && trendPeriod !== 'default') {
            return [...baseList].sort((a, b) => parseDownloadCount(b.download) - parseDownloadCount(a.download))
        }
        return baseList
    })

    const activeFilterCount = $derived(
        (['unseen', 'uninstalled', 'assets', 'lore', 'ko', 'links'] as (keyof PageFilter)[]).filter(k => filter[k]).length + (showBroken ? 1 : 0)
    )
    const paged = $derived(!['recommended', 'random'].includes(query.sort))
    const popularTagList = $derived([...new Set([...communityTrending, ...POPULAR_TAGS])].slice(0, 14))

    let activeQuery: Query
    async function load(requested: Query, index: number, includeAdult: boolean, signal: AbortSignal) {
        const upstreamSort = requested.sort === 'user_recommended'
            ? 'trending'
            : (requested.sort === 'latest' ? '' : requested.sort)
        if (host) {
            const list = await host.load({ ...requested, sort: upstreamSort === '' ? 'latest' : upstreamSort as Query['sort'] }, index, includeAdult, signal)
            if (requested.sort === 'random' && list.length === 0 && !signal.aborted) {
                const fallbackPage = Math.floor(Math.random() * 12)
                const alt = await host.load({ q: requested.q, sort: 'trending' }, fallbackPage, includeAdult, signal)
                return [...alt].sort(() => Math.random() - 0.5)
            }
            return list
        }
        const result = await loadRealmPage(webHub, risupostVer, {
            search: requested.q, page: index, sort: upstreamSort,
            nsfw: includeAdult, signal,
        })
        if (!signal.aborted) notice = stripHtmlEntities(result.notice)
        if (requested.sort === 'random' && result.cards.length === 0 && !signal.aborted) {
            const fallbackPage = Math.floor(Math.random() * 12)
            const alt = await loadRealmPage(webHub, risupostVer, {
                search: requested.q, page: fallbackPage, sort: 'trending', nsfw: includeAdult, signal,
            })
            return [...alt.cards].sort(() => Math.random() - 0.5)
        }
        return result.cards
    }

    function description(card: Card) {
        if (host) return host.description(card)
        const sections = [...card.desc.matchAll(/# `(.+?)`\r?\n([\s\S]+?)(?=\r?\n# `|$)/g)]
        const language = ko ? 'ko' : 'en'
        return stripHtmlEntities(sections.find(s => s[1] === language)?.[2] ?? sections.find(s => s[1] === 'en')?.[2] ?? sections[0]?.[2] ?? card.desc)
    }

    $effect(() => {
        const requested = query
        const queryChanged = activeQuery !== requested
        let targetPage = page
        if (queryChanged) {
            activeQuery = requested
            targetPage = 0
            sessionBlurred = new Set()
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
            if (!request.signal.aborted) {
                const normalized = normalizePage(list)
                cards = normalized
                onCards?.(normalized)
            }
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

    // Load local + optional sidecar metadata overlay (never touches RisuRealm)
    $effect(() => {
        void metaRevision
        const ids = cards.map(c => c.id)
        const base = sidecarBase(sidecarUrl)
        const localAll = base ? {} : readLocalMeta()
        const localSubset: Record<string, SidecarCardMeta> = {}
        for (const id of ids) {
            if (localAll[id]) localSubset[id] = localAll[id]
        }
        metaMap = localSubset
        if (!base || !ids.length) return
        const ctrl = new AbortController()
        void fetchBatchMeta(base, ids, ctrl.signal).then(items => {
            if (!ctrl.signal.aborted) metaMap = { ...localSubset, ...items }
        }).catch(() => {})
        return () => ctrl.abort()
    })

    $effect(() => {
        const base = sidecarBase(sidecarUrl)
        void metaRevision
        if (!base || query.sort !== 'user_recommended') { topRecCounts = {}; return }
        const ctrl = new AbortController()
        void fetchTopRecommended(base, 40, ctrl.signal).then(rows => {
            if (ctrl.signal.aborted) return
            const next: Record<string, number> = {}
            for (const row of rows) next[row.card_id] = row.count
            topRecCounts = next
        }).catch(() => {})
        return () => ctrl.abort()
    })

    $effect(() => {
        const base = sidecarBase(sidecarUrl)
        void metaRevision
        if (!base) { communityTrending = []; return }
        const ctrl = new AbortController()
        void fetchTrendingTags(base, ctrl.signal).then(list => {
            if (!ctrl.signal.aborted) communityTrending = list.map(x => x.tag)
        }).catch(() => {})
        return () => ctrl.abort()
    })

    function open(card: Card) {
        if (sessionBlurred.has(card.id)) return
        library.recent = record(library.recent, card)
        if (!host) { visit(card); return }
        const list = visible
        const step = (offset: number) => {
            const next = list[list.findIndex(c => c.id === card.id) + offset]
            if (next) open(next)
        }
        host.open(card, word => { const tok = safeSearchToken('tag:', word); if (tok) run(toggleWord(query.q, tok)) }, step)
    }

    function toggleHide(card: Card) {
        if (sessionBlurred.has(card.id)) {
            const next = new Set(sessionBlurred)
            next.delete(card.id)
            sessionBlurred = next
            library.hidden = library.hidden.filter(h => h.id !== card.id)
            notify(ko ? '숨김을 취소했어요.' : 'Unhidden.')
        } else {
            const next = new Set(sessionBlurred)
            next.add(card.id)
            sessionBlurred = next
            if (!library.hidden.some(h => h.id === card.id)) {
                library.hidden = [{ id: card.id, name: card.name }, ...library.hidden]
            }
            notify(ko ? '카드를 숨겼어요. 새로고침하거나 이동하면 목록에서 사라져요.' : 'Hidden. It will disappear after refresh or navigation.')
        }
    }

    function navigate(next: number) {
        sessionBlurred = new Set()
        page = Math.max(0, next)
        anchor?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }

    function openPopularTag(tag: string) {
        const tok = safeSearchToken('tag:', tag)
        if (!tok) return
        if (go) go({ sort: 'trending', q: tok })
        else run(tok)
    }

    function pickRandomOne() {
        const pool = visible.filter(c => !sessionBlurred.has(c.id))
        if (!pool.length) { attempt++; return }
        open(pool[Math.floor(Math.random() * pool.length)])
    }
</script>

<div class="rr-native" bind:this={anchor}>
    {#if beta}
        {#if query.sort === 'trending'}
            <div class="rr-period-bar" aria-label={ko ? '인기 기간' : 'Trending period'}>
                <small>{ko ? '기간' : 'Period'}</small>
                {#each periodLabels as [key, lbl]}
                    <button aria-pressed={trendPeriod === key} onclick={() => trendPeriod = key}>{lbl}</button>
                {/each}
            </div>
        {/if}
    {/if}
    <div class="rr-row rr-tools">
        <button class="rr-button" aria-expanded={showFilter} onclick={() => showFilter = !showFilter}>
            <SlidersHorizontal size={15}/>{ko ? '결과 필터' : 'Filters'}
            {#if activeFilterCount} · {activeFilterCount}{/if}
        </button>
        {#if host || beta}
            <button class="rr-button" aria-pressed={nsfw} onclick={() => { nsfw = !nsfw; page = 0; sessionBlurred = new Set() }}>NSFW</button>
        {/if}
        {#if beta}
            <button class="rr-button" title={ko ? '현재 목록에서 랜덤 1장 뽑기' : 'Pick a random card'} onclick={pickRandomOne}>
                <Shuffle size={14}/>{ko ? '오늘 뭐 먹지?' : 'Surprise me'}
            </button>
        {/if}
        {#if !loading && !failed}<small>{visible.length} / {cards.length}</small>{/if}
        <div class="rr-spacer"></div>
        {#if !host}
            <a class="rr-icon" href={searchUrl(query)} title={ko ? '원본 열기' : 'Open original'} aria-label={ko ? '원본 열기' : 'Open original'} target="_blank" rel="noreferrer"><ExternalLink size={15}/></a>
        {/if}
        <button class="rr-icon" title={ko ? '새로고침' : 'Refresh'} aria-label={ko ? '새로고침' : 'Refresh'} onclick={() => { sessionBlurred = new Set(); attempt++ }}><RefreshCw size={16}/></button>
        {#if library.layout !== 'list'}
            <label class="rr-grid-slider" title={ko ? '그리드 카드 크기' : 'Grid card size'}>
                <LayoutGrid size={14}/>
                <input type="range" min="130" max="340" step="10" aria-label={ko ? '그리드 배율' : 'Grid scale'} bind:value={gridSize} />
            </label>
        {/if}
        <button class="rr-icon" title={library.layout === 'list' ? (ko ? '그리드 보기' : 'Grid view') : (ko ? '목록 보기' : 'List view')}
            aria-label={library.layout === 'list' ? (ko ? '그리드 보기' : 'Grid view') : (ko ? '목록 보기' : 'List view')}
            aria-pressed={library.layout === 'list'}
            onclick={() => library.layout = library.layout === 'list' ? 'grid' : 'list'}>
            {#if library.layout === 'list'}<LayoutGrid size={17}/>{:else}<List size={17}/>{/if}
        </button>
    </div>
    {#if showFilter}
        {#if beta}
        <div class="rr-row rr-tag-bar" aria-label={ko ? '태그별 인기' : 'Popular tags'}>
            <small>{ko ? '태그별 인기' : 'Popular tags'}</small>
            {#each popularTagList as ptag}
                {@const active = query.q.toLowerCase().split(/\s+/).includes('tag:' + ptag.toLowerCase())}
                <button class="rr-tag-chip" aria-pressed={active} onclick={() => openPopularTag(ptag)}>#{ptag}</button>
            {/each}
        </div>
        {/if}
        <div class="rr-inline">
            <small>{ko ? '현재 페이지에서만' : 'On this page'}</small>
            {#each filters.filter(([key]) => (host || key !== 'uninstalled') && (!nsfw || key !== 'strictSafe')) as [key, label]}
                <button aria-pressed={!!filter[key]} onclick={() => filter[key] = !filter[key]}>{label}</button>
            {/each}
            {#if beta}
                <button aria-pressed={showBroken} onclick={() => showBroken = !showBroken}>{ko ? '고장난 봇 보기' : 'Broken bots'}</button>
            {/if}
            <button onclick={() => { filter = defaultFilter(); showBroken = false }}>{ko ? '초기화' : 'Reset'}</button>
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
        <div class="rr-cards" data-layout={library.layout === 'list' ? 'list' : 'grid'} style:--card-w="{gridSize}px" aria-busy="true" aria-label={ko ? '불러오는 중' : 'Loading'}>
            {#each Array(8) as _}<div class="rr-placeholder"></div>{/each}
        </div>
    {:else if !visible.length}
        <div class="rr-empty">{cards.length ? (ko ? '필터 또는 숨김 설정으로 모든 결과가 가려졌어요.' : 'Every result is filtered or hidden.') : (ko ? '검색 결과가 없어요.' : 'No results.')}</div>
    {:else}
        <div class="rr-cards" data-layout={library.layout === 'list' ? 'list' : 'grid'} style:--card-w="{gridSize}px">
            {#each visible as card, position (card.id)}
                {@const image = host ? host.image(card) : realmImage(webHub, card.img)}
                {@const index = host?.installed.get(card.id)}
                {@const extra = cardMeta(card.id)}
                {@const blurred = sessionBlurred.has(card.id)}
                <article class="rr-card" class:rr-blurred={blurred} style:--i={position}>
                    <div class="rr-cover-wrap" style="position:relative">
                        <button class="rr-cover" onclick={() => open(card)} aria-label={card.name}>
                            <span class="rr-fallback" aria-hidden="true">{Array.from(card.name)[0]}</span>
                            {#if image}
                                <img use:cover={{url: image, eager: position < 2}} alt="" referrerpolicy="no-referrer" decoding="async"
                                    fetchpriority={position < 2 ? 'high' : 'auto'} onerror={e => e.currentTarget.setAttribute('hidden', '')}/>
                            {/if}
                        </button>
                        <button class="rr-heart" aria-pressed={favorites.has(card.id)} title={ko ? '좋아요(북마크)' : 'Favorite'} aria-label={ko ? '좋아요' : 'Favorite'} onclick={() => bookmark(card)}>
                            <Heart size={15}/>
                        </button>
                    </div>
                    <div class="rr-card-actions">
                        <button class="rr-icon" title={ko ? '숨기기' : 'Hide'} aria-label={ko ? '숨기기' : 'Hide'} onclick={() => toggleHide(card)}><EyeOff size={15}/></button>
                    </div>
                    <div class="rr-body">
                        <button class="rr-card-title" title={card.name} onclick={() => open(card)}>{card.name}</button>
                        {#if card.authorname || card.creatorName}
                            {@const author = card.authorname || card.creatorName}
                            <button class="rr-author" onclick={() => { const tok = safeSearchToken('author:', author); if (tok) run(tok) }}>@{author}</button>
                        {/if}
                        <p style={isLargeGrid ? '-webkit-line-clamp:4' : ''}>{description(card)}</p>
                        {#if isLargeGrid}
                            <div class="rr-large-info">
                                <span class="rr-large-pill">{inferCardBotType(card)}</span>
                                {#if card.hasAsset}<span class="rr-large-pill">{ko ? '에셋 있음' : 'Assets'}</span>{/if}
                                {#if card.hasEmotion}<span class="rr-large-pill">{ko ? '감정 표현' : 'Emotions'}</span>{/if}
                                {#if card.hasLore}<span class="rr-large-pill">{ko ? '로어북' : 'Lorebook'}</span>{/if}
                            </div>
                        {/if}
                        <div class="rr-tags">
                            {#each card.tags?.slice(0, isLargeGrid ? 4 : 2) ?? [] as tag}
                                <button onclick={() => { const tok = safeSearchToken('tag:', tag); if (tok) run(toggleWord(query.q, tok)) }}>#{tag}</button>
                            {/each}
                            {#if extra?.tags?.length}
                                {#each extra.tags.filter(t => t.up > t.down).slice(0, 2) as ct}
                                    <button class="rr-ctag" title={ko ? `유저 태그 (동의 ${ct.up})` : `User tag (${ct.up} agrees)`} onclick={() => { const tok = safeSearchToken('tag:', ct.tag); if (tok) run(toggleWord(query.q, tok)) }}>+{ct.tag}</button>
                                {/each}
                            {/if}
                        </div>
                        <div class="rr-meta">
                            <Download size={13}/>{card.download}
                            {#if beta}
                                <span class="rr-rec-badge" class:zero={(extra?.recommends ?? 0) === 0} title={ko ? '유저 추천 수' : 'User recommendations'}>
                                    <ThumbsUp size={12}/>{extra?.recommends ?? 0}
                                </span>
                            {/if}
                            {#if card.hasAsset}<Image size={14} aria-label={ko ? '에셋' : 'Assets'}/>{/if}
                            {#if card.hasEmotion}<Smile size={14} aria-label={ko ? '감정' : 'Emotion'}/>{/if}
                            {#if card.hasLore}<BookOpen size={14} aria-label={ko ? '로어북' : 'Lorebook'}/>{/if}
                            {#if /https?:\/\//i.test(card.desc)}<Link2 size={14} aria-label={ko ? '링크' : 'Links'}/>{/if}
                            {#if isCommunityNsfw(extra)}<span class="rr-warn">NSFW</span>{/if}
                            {#if index !== undefined}
                                <button onclick={() => host.openChat(index)}><MessageCircle size={13}/>{ko ? '채팅' : 'Chat'}</button>
                            {/if}
                        </div>
                    </div>
                    {#if blurred}
                        <div class="rr-blur-veil">
                            <small>{ko ? '숨김 처리됨 (새로고침 후 사라짐)' : 'Hidden (removed on refresh)'}</small>
                            <button class="rr-button" onclick={() => toggleHide(card)}>{ko ? '숨김 취소' : 'Undo hide'}</button>
                        </div>
                    {/if}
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
