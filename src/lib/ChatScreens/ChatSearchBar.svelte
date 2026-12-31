<script lang="ts">
    import {
        AlertTriangleIcon,
        BookmarkIcon,
        GitBranchIcon,
        ImageIcon,
        ListFilterIcon,
        BookOpenIcon,
        MessagesSquareIcon
    } from '@lucide/svelte'
    import { DBState, selectedCharID, popUpEditorStore, settingsOpen, alertStore } from 'src/ts/stores.svelte'
    import { tick, untrack } from 'svelte'
    import { story } from 'src/ts/story/navigation'
    import { isMenuOpen } from 'src/lib/UI/ContextMenu/contextMenu.svelte'
    import {
        FindIndex,
        findShortcut,
        lineOf,
        originalHit,
        type ChatFindCache,
        type FindHit
    } from 'src/ts/search/findText'
    import {
        centerRect,
        paintRange,
        renderedRange,
        followFindRange,
        paragraphEditors,
        type ChatFindTarget
    } from 'src/ts/search/findDom'
    import FindBar from '../Search/FindBar.svelte'
    import { getModules } from 'src/ts/process/modules'
    import { chatLoreSources } from 'src/ts/search/findLore'
    import LoreFinder from '../SideBars/LoreBook/LoreFinder.svelte'

    type FilterKind = 'all' | 'bookmark' | 'branch' | 'art' | 'truncated'
    interface Props {
        initialQuery?: string
        onClose: () => void
        onJump: (msgIndex: number, target?: ChatFindTarget) => Promise<void>
    }
    let { initialQuery = '', onClose, onJump }: Props = $props()
    const ko = $derived(DBState.db.language === 'ko')
    let query = $state('')
    let term = $state('')
    let filter = $state<FilterKind>('all')
    let showFilters = $state(false)
    let lore = $state(false)
    let cursor = $state(0)
    let notice = $state('')
    let bar = $state<ReturnType<typeof FindBar<number>>>()
    let loreBar = $state<LoreFinder>()
    let root: HTMLDivElement
    const chara = $derived(DBState.db.characters[$selectedCharID])
    const chat = $derived(chara?.chats?.[chara.chatPage])
    const messages = $derived(chat?.message ?? [])
    const sources = $derived(lore ? chatLoreSources(chara, chat, DBState.db.loreBook, getModules('shown'), ko) : [])
    const filters = $derived([
        { key: 'bookmark', icon: BookmarkIcon, label: ko ? '북마크' : 'Bookmarks' },
        { key: 'branch', icon: GitBranchIcon, label: ko ? '분기점' : 'Branches' },
        { key: 'art', icon: ImageIcon, label: ko ? '삽화 포함' : 'With art' },
        { key: 'truncated', icon: AlertTriangleIcon, label: ko ? '잘린 턴' : 'Truncated' }
    ] as const)
    export function focus() {
        if (lore) loreBar?.focus()
        else bar?.focus()
    }
    $effect(() => {
        query = initialQuery
        void tick().then(focus)
    })
    let debounceTimer: ReturnType<typeof setTimeout> | undefined
    function commitQuery() {
        clearTimeout(debounceTimer)
        term = query.trim()
    }
    $effect(() => {
        const q = query.trim()
        cursor = 0
        if (!q) {
            clearTimeout(debounceTimer)
            term = ''
            return
        }
        debounceTimer = setTimeout(() => (term = q), q.length === 1 ? 220 : 140)
        return () => clearTimeout(debounceTimer)
    })
    $effect(() => {
        const keyDown = (e: KeyboardEvent) => {
            if (
                lore ||
                $settingsOpen ||
                $story ||
                !root?.getClientRects().length ||
                popUpEditorStore.open ||
                isMenuOpen() ||
                $alertStore.type !== 'none'
            )
                return
            if (
                e.target instanceof Element &&
                !root.contains(e.target) &&
                e.target.closest('[data-rp-lore-finder], [role="dialog"], .monaco-editor')
            )
                return
            const op = findShortcut(e)
            if (op === 'escape' || op === 'next' || op === 'previous') {
                e.preventDefault()
                e.stopPropagation()
                if (op === 'escape') bar?.escape()
                else bar?.step(op === 'next' ? 1 : -1)
            }
        }
        window.addEventListener('keydown', keyDown, true)
        return () => window.removeEventListener('keydown', keyDown, true)
    })

    const bookmarkedIds = $derived(new Set(chat?.bookmarks ?? []))
    const branchTurnIndexes = $derived.by(() => {
        const set = new Set<number>()
        if (!chara || !chat) return set
        const branches = Object.values(chara.chatBranches ?? {})
        for (const b of branches) {
            if (b && b.parentId === chat.id && typeof b.fromIndex === 'number') set.add(b.fromIndex)
        }
        return set
    })
    const artTurnIds = $derived.by(() => {
        const set = new Set<string>()
        const items = (chat as any)?.postArt?.items
        if (Array.isArray(items)) {
            for (const item of items) {
                if (item?.chatId) set.add(item.chatId)
            }
        }
        return set
    })

    const inlineCache: ChatFindCache = new WeakMap()
    const matches = $derived.by(() => {
        const index = new FindIndex<number>(term, inlineCache)
        if (lore || (!term && filter === 'all')) return index
        if (chara && chat && (filter === 'all' || filter === 'art')) {
            const fm = chat.fmIndex ?? -1
            const greeting = fm === -1 ? chara.firstMessage : (chara.alternateGreetings?.[fm] ?? chara.firstMessage)
            if (greeting && (filter === 'all' || /\{\{inlay(?:ed)?::|<img\b/i.test(greeting)))
                index.add(-1, greeting, { includeEmpty: filter === 'art', message: chara })
        }
        const isStreaming = !!chat?.isStreaming
        const lastIdx = messages.length - 1
        for (let i = 0; i < messages.length; i++) {
            const m = messages[i]
            if (!m) continue
            const text = isStreaming && i === lastIdx ? untrack(() => m.data ?? '') : (m.data ?? '')
            if (filter === 'bookmark') {
                if (!m.chatId || !bookmarkedIds.has(m.chatId)) continue
            } else if (filter === 'branch') {
                if (!branchTurnIndexes.has(i) && !m.isComment) continue
            } else if (filter === 'art') {
                const hasArt = (m.chatId && artTurnIds.has(m.chatId)) || /\{\{inlay(?:ed)?::|<img\b/i.test(text)
                if (!hasArt) continue
            } else if (filter === 'truncated') {
                const gi = m.generationInfo as any
                const isTrunc = !!(gi?.truncated || gi?.finishReason === 'length' || gi?.stopReason === 'max_tokens')
                if (!isTrunc) continue
            }
            index.add(i, text, { includeEmpty: filter !== 'all', message: m })
        }
        return index
    })
    const position = $derived(Math.min(cursor, Math.max(0, matches.total - 1)))
    function describe(hit: FindHit<number>) {
        const label = hit.ref === -1 ? (ko ? '첫 인사' : 'Greeting') : '#' + (hit.ref + 1)
        if (!term) return label
        const line = lineOf(hit.text, hit.start)
        return (
            label +
            ' · ' +
            (ko ? line + '행' : 'Line ' + line) +
            (hit.occurrences > 1
                ? ' · ' + (ko ? '이 메시지 ' : 'In message ') + (hit.occurrence + 1) + '/' + hit.occurrences
                : '')
        )
    }
    // Updating an unrelated streaming reply must not pull the reader
    // back to the hit they already navigated away from.
    const selected = $derived(matches.get(position))
    const selectedRow = $derived(selected?.ref)
    const selectedOffset = $derived(selected?.start)
    const selectedSource = $derived(selected?.text)
    let revision = $state(0)
    let editHere = $state.raw<() => boolean>()
    function choose(n: number, edit: boolean) {
        if (edit && editHere && n === position) {
            if (editHere()) onClose()
            else
                notice = ko
                    ? '원문이 바뀌었거나 보호된 문단이라 바로 편집할 수 없어요.'
                    : 'The source changed or this paragraph is protected.'
            return
        }
        cursor = n
        revision++
    }
    $effect(() => {
        revision
        editHere = undefined
        notice = ''
        if (lore || term !== query.trim()) return
        if (selectedRow === undefined) return
        void selectedOffset
        void selectedSource
        const hit = untrack(() => selected)
        if (!hit) return
        let alive = true
        let clear: (() => void) | undefined
        let attempted = false
        let located = false
        let stopFollow: (() => void) | undefined
        const target: ChatFindTarget = {
            valid: () => alive,
            reveal(row, viewport) {
                if (!alive || !hit.text || !term) return false
                attempted = true
                const body = row.querySelector<HTMLElement>('.chattext')
                if (!body) return false
                const range = renderedRange(body, hit)
                if (!range) return false
                const rect = range.getBoundingClientRect()
                if (!rect.height || !rect.width) return false
                centerRect(viewport, rect)
                clear?.()
                clear = paintRange('rp-find-chat', range, viewport)
                stopFollow?.()
                stopFollow = followFindRange(viewport, row, range)
                const editor = paragraphEditors.get(body)
                const source = editor && originalHit(hit, messages[hit.ref]?.data ?? '')
                editHere = editor && source ? () => editor(source, range.startContainer) : undefined
                located = true
                return true
            }
        }
        void tick().then(async () => {
            if (!alive) return
            await onJump(hit.ref, term ? target : undefined)
            if (alive && term && attempted && !located)
                notice = ko
                    ? '원문에서만 찾았어요. 표시된 본문에는 이 표현이 없어요.'
                    : 'Found in the source only. The displayed text differs.'
        })
        return () => {
            alive = false
            stopFollow?.()
            clear?.()
        }
    })
    function switchScope(next: boolean) {
        lore = next
        void tick().then(focus)
    }
</script>

{#snippet tabs()}
    <div class="rp-scope">
        <button type="button" data-rp-find-chat aria-pressed={!lore} onclick={() => switchScope(false)}
            ><MessagesSquareIcon size={13} />{ko ? '채팅' : 'Chat'}</button
        >
        <button type="button" data-rp-find-lore aria-pressed={lore} onclick={() => switchScope(true)}
            ><BookOpenIcon size={13} />{ko ? '로어북' : 'Lorebook'}</button
        >
        {#if !lore}
            <button
                type="button"
                class="filter-toggle"
                data-rp-find-filter
                aria-expanded={showFilters}
                aria-pressed={filter !== 'all'}
                onclick={() => (showFilters = !showFilters)}
            >
                <ListFilterIcon size={14} />{filters.find((f) => f.key === filter)?.label ?? (ko ? '필터' : 'Filter')}
            </button>
        {/if}
    </div>
    {#if showFilters && !lore}
        <div class="rp-scope filters">
            {#each filters as item}
                <button
                    type="button"
                    aria-pressed={item.key === filter}
                    onclick={() => {
                        filter = filter === item.key ? 'all' : item.key
                        cursor = 0
                        bar?.focus(false)
                    }}><item.icon size={13} />{item.label}</button
                >
            {/each}
        </div>
    {/if}
{/snippet}
<div class="rp-chat-find" data-rp-chat-find bind:this={root}>
    {#if lore}
        <LoreFinder bind:this={loreBar} bind:value={query} {sources} embedded tools={tabs} onclose={onClose} />
    {:else}
        <FindBar
            bind:this={bar}
            {ko}
            placeholder={ko ? '현재 채팅 메시지 검색…' : 'Find in this chat…'}
            bind:value={query}
            index={matches}
            cursor={position}
            editable={!!editHere}
            editOnLocation={false}
            {describe}
            {notice}
            closeAlways
            onchoose={choose}
            onclose={onClose}
            oncommit={commitQuery}
            filtered={filter !== 'all'}
            tools={tabs}
        />
    {/if}
</div>

<style>
    :global(body:has([data-rp-chat-find]) :is(.rp-pencil, .rp-pencil-art)) {
        display: none;
    }
    .rp-chat-find {
        position: relative;
        z-index: 54;
        width: min(97%, 38rem);
        margin: 6px auto;
        flex: none;
        max-height: min(65dvh, 72%);
        overflow: auto;
        overscroll-behavior: contain;
        border-radius: 12px;
    }
    .rp-scope {
        display: flex;
        align-items: center;
        gap: 3px;
        margin: 4px 0 0;
    }
    .rp-scope button {
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        white-space: nowrap;
        padding: 5px 9px;
        border-radius: 7px;
        color: var(--risu-theme-textcolor2);
    }
    .rp-scope button[aria-pressed='true'],
    .rp-scope button:hover,
    .rp-scope button[aria-expanded='true'] {
        background: color-mix(in srgb, var(--risu-theme-primary) 15%, transparent);
        color: var(--risu-theme-textcolor);
    }
    .rp-scope .filter-toggle {
        margin-left: auto;
    }
    .rp-scope.filters {
        flex-wrap: wrap;
    }
    @media (pointer: coarse) {
        .rp-scope button {
            padding: 7px 9px;
        }
    }
    @media (max-width: 360px) {
        .rp-scope button {
            padding-inline: 6px;
        }
    }
</style>
