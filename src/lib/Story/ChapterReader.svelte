<script lang="ts">
    import { untrack } from 'svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { screenRest } from 'src/ts/sync/screenRest.svelte'
    import { chapterTurns, initialChapterIndex, prefetchChapter, splitChapters, visibleChapters } from 'src/ts/story/chapters'
    import { entryPoint, type Desk, type ReaderDesk } from 'src/ts/story/desk'
    import { linesForTurns, locate, type Passage } from 'src/ts/story/passages'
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
    const cache = $derived.by(() => {
        void chapters
        return new Map<number, Passage[]>()
    })
    const lines = $derived.by(() => {
        if (!chapter) return []
        return cache.get(chapter.number) ?? linesForTurns(chat, names, chapterTurns(chapter, hide))
    })
    $effect(() => {
        if (screenRest.resting || screenRest.browsing) return
        const next = chapters[pos + 1]
        const store = cache
        if (!next || store.has(next.number)) return
        return prefetchChapter(() => {
            store.clear()
            store.set(next.number, linesForTurns(chat, names, chapterTurns(next, hide)))
        })
    })
    const reader = $derived.by((): ReaderDesk => {
        const index = locate(lines, target.spot)
        const focus = target.fromEnd ? Math.max(0, lines.length - 1)
            : target.initial ? entryPoint(lines, desk.page, index, desk.end) : Math.max(0, index)
        return {
            ...desk, lines, chapters, chapterPos: pos, openChapter, focus,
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

{#if !lines.length}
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
