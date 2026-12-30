<script lang="ts">
    import { untrack } from 'svelte'
    import { buildChapterContent, type ChapterContent } from 'src/ts/story/renderedPassages'
    import { inlayLoader, type ReaderArt } from 'src/ts/story/inlayArt'
    import { DBState, ReloadGUIPointer } from 'src/ts/stores.svelte'
    import { screenRest } from 'src/ts/sync/screenRest.svelte'
    import { chapterTurns, initialChapterIndex, prefetchChapter, splitChapters, visibleChapters } from 'src/ts/story/chapters'
    import { entryPoint, type Desk, type ReaderDesk } from 'src/ts/story/desk'
    import { linesForTurns, locate } from 'src/ts/story/passages'
    import { prefs, preferences } from 'src/ts/story/preferences'
    import { storyBack } from 'src/ts/story/navigation'
    import Reader from './Reader.svelte'

    let { desk }: { desk: Desk } = $props()
    const chat = $derived(desk.chat)
    const char = $derived(desk.char)
    const shelf = $derived(desk.shelf)
    const ko = $derived(desk.ko)
    const look = $derived(shelf.data.custom ?? $prefs.reader)
    const hide = $derived(!!look.hideUserTurns)
    const names = $derived({
        user: DBState.db.username || (ko ? '나' : 'You'),
        char: char.name,
        members: String(char.type) === 'group'
            ? new Map(DBState.db.characters.filter(c => c?.chaId).map(c => [c.chaId, c.name]))
            : undefined
    })
    const all = $derived(splitChapters(chat, names))
    const chapters = $derived(visibleChapters(all, hide))
    // StoryHost keys this component by route. Never compare a deep $state proxy with the route.
    const initial = untrack(() => initialChapterIndex(chat, chapters, desk.page, shelf.mark.cursor, desk.end))
    type Target = Parameters<ReaderDesk['openChapter']>[1] & { number: number; initial?: boolean }
    let target = $state.raw<Target>(untrack(() => ({
        number: chapters[initial]?.number ?? 1,
        spot: desk.page.at == null ? desk.page.spot ?? shelf.mark.cursor : undefined,
        initial: true
    })))
    const pos = $derived(Math.min(chapters.length - 1, Math.max(0, target.number - 1)))
    const chapter = $derived(chapters[pos])
    const openChapter: ReaderDesk['openChapter'] = (next, options) => {
        if (chapters[next]) target = { number: chapters[next].number, ...options }
    }
    type Content = ChapterContent & { inlays: Map<string, ReaderArt> }
    const images = $derived(look.images && !DBState.db.hideAllImages)
    const stats = $derived(look.showStatsOnEnd ?? true)
    const resting = $derived(screenRest.resting || screenRest.browsing)
    const session = $derived.by(() => {
        // Invalidate both active and idle work together, including a replaced swipe or GUI reload.
        void chapters
        void $ReloadGUIPointer
        void stats
        void images
        void resting
        return { cache: new Map<number, Content>(), loadImages: inlayLoader() }
    })
    let loaded = $state.raw<{ owner: typeof session; number: number; value: Content }>()
    const content = $derived(chapter && loaded?.owner === session && loaded.number === chapter.number
        ? loaded.value : session.cache.get(chapter?.number))
    const lines = $derived(content?.lines ?? [])
    const loadingChapter = $derived(!!chapter && !content)

    $effect(() => {
        if (!chapter) return
        const active = chapter
        const next = chapters[pos + 1]
        const owner = session
        const ctl = new AbortController()
        const signal = ctl.signal
        let cancelIdle: (() => void) | undefined
        let frame = 0
        const load = async (ch: typeof active) => {
            const hit = owner.cache.get(ch.number)
            if (hit) return hit
            const turns = chapterTurns(ch, hide)
            const fallback = () => ({ lines: linesForTurns(chat, names, turns), statsHtml: '' })
            const built = resting ? fallback() : await buildChapterContent(chat, char, turns, names, signal, stats)
                .catch(() => { signal.throwIfAborted(); return fallback() })
            const inlays = images && !resting
                ? await owner.loadImages(built.lines, signal)
                : new Map<string, ReaderArt>()
            signal.throwIfAborted()
            const value = { ...built, inlays }
            owner.cache.set(ch.number, value)
            if (owner.cache.size > 3) owner.cache.delete(owner.cache.keys().next().value)
            return value
        }
        const start = () => {
            void load(active).then(value => {
                if (signal.aborted) return
                loaded = { owner, number: active.number, value }
                if (!next || resting || owner.cache.has(next.number)) return
                cancelIdle = prefetchChapter(() => {
                    if (!signal.aborted) void load(next).catch(() => {})
                })
            }).catch(() => {
                if (!signal.aborted) {
                    loaded = { owner, number: active.number, value: { lines: [], statsHtml: '', inlays: new Map() } }
                }
            })
        }
        if (owner.cache.has(active.number)) untrack(start)
        else frame = requestAnimationFrame(() => {
            // Let the skeleton actually paint before dispatching synchronous CBS work.
            frame = requestAnimationFrame(start)
        })
        return () => {
            ctl.abort()
            cancelAnimationFrame(frame)
            cancelIdle?.()
        }
    })
    const reader = $derived.by((): ReaderDesk => {
        const index = locate(lines, target.spot)
        const requested = desk.page.at
        const exact = lines.findIndex(p => p.at === requested && p.sourceParagraph === desk.page.paragraph)
        const fallback = lines.findIndex(p => p.at === requested)
        const focus = target.fromEnd ? Math.max(0, lines.length - 1)
            : target.initial && requested != null ? Math.max(0, exact >= 0 ? exact : fallback)
            : target.initial ? entryPoint(lines, desk.page, index, desk.end) : Math.max(0, index)
        return {
            ...desk, statsHtml: content?.statsHtml ?? '', inlays: content?.inlays, lines, chapters, chapterPos: pos, openChapter, focus,
            focusOffset: index >= 0 ? target.spot.offset : 0,
            fromEnd: target.fromEnd, returnSpot: target.returnSpot,
            missing: !!target.spot && index < 0
        }
    })
    function restoreUsers() {
        const reader = { ...look, hideUserTurns: false }
        if (shelf.data.custom) shelf.change({ custom: reader })
        else preferences({ reader })
    }
</script>

{#if loadingChapter}
    <div class="chapter-loading" class:reduced={look.reduced} role="status" aria-busy="true">
        <span class="sr-only">{ko ? '불러오는 중…' : 'Loading…'}</span>
    </div>
{:else if !lines.length}
    <div class="st-message">
        {ko ? '표시할 본문이 없어요.' : 'No available text.'}
        {#if hide && all.length}
            <button onclick={restoreUsers}>{ko ? '유저 턴 표시하기' : 'Show user turns'}</button>
        {/if}
        {#if pos > 0}<button onclick={() => openChapter(pos - 1)}>{ko ? '이전 화' : 'Previous'}</button>{/if}
        {#if chapters[pos + 1]}<button onclick={() => openChapter(pos + 1)}>{ko ? '다음 화' : 'Next'}</button>{/if}
        <button onclick={storyBack}>{ko ? '돌아가기' : 'Back'}</button>
    </div>
{:else}
    {#key lines}
        <Reader desk={reader} />
    {/key}
{/if}

<style>
    .chapter-loading {
        flex: 1;
        margin: 12dvh 12vw;
        overflow: hidden;
        background: var(--st-raise);
        mask-image: repeating-linear-gradient(to bottom, #000 0 12px, transparent 12px 30px);
    }
    @media (prefers-reduced-motion: no-preference) {
        .chapter-loading:not(.reduced)::after {
            content: '';
            display: block;
            height: 100%;
            background: linear-gradient(105deg, transparent 20%, var(--st-line) 50%, transparent 80%);
            animation: sweep 1.2s linear infinite;
        }
    }
    @keyframes sweep {
        from { transform: translateX(-100%); }
        to { transform: translateX(100%); }
    }
</style>
