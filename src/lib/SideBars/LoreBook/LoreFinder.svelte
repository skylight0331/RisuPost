<script lang="ts">
    import { setContext, tick, type Snippet } from 'svelte'
    import { SvelteSet } from 'svelte/reactivity'
    import { DBState, alertStore, popUpEditorStore, settingsOpen } from 'src/ts/stores.svelte'
    import { story } from 'src/ts/story/navigation'
    import type { loreBook } from 'src/ts/storage/databaseTypes'
    import { isMenuOpen } from 'src/lib/UI/ContextMenu/contextMenu.svelte'
    import { findShortcut, type FindHit } from 'src/ts/search/findText'
    import {
        describeLore,
        fieldLabel,
        findLore,
        loreFindContext,
        lorePath,
        type LoreFindState,
        type LoreSource,
        type LoreRef
    } from 'src/ts/search/findLore'
    import { revealInPane, showEditorMatch } from 'src/ts/search/findEditor'
    import FindBar from '../../Search/FindBar.svelte'
    import LoreBookList from './LoreBookList.svelte'

    interface Props {
        books?: loreBook[]
        sources?: LoreSource[]
        embedded?: boolean
        value?: string
        onclose?: () => void
        tools?: Snippet
    }
    let { books = [], sources = [], embedded = false, value = $bindable(''), onclose, tools }: Props = $props()
    const ko = $derived(DBState.db.language === 'ko')
    let root: HTMLDivElement
    let header: HTMLDivElement
    let bar: ReturnType<typeof FindBar<LoreRef>>
    let source = $state(-1)
    let cursor = $state(0)
    let term = $state('')
    let intent = $state.raw({ edit: false })
    let dismissed = $state(false)
    // Keep the exact field alive while editing even if the last matching word is replaced.
    let pinned = $state.raw<(LoreRef & { total: number }) | null>(null)
    const scope = $derived(
        !embedded ? [{ label: '', books }] : source < 0 ? sources : sources.slice(source, source + 1)
    )
    const result = $derived(findLore(scope, term))
    const position = $derived(Math.min(cursor, Math.max(0, result.index.total - 1)))
    const hit = $derived(result.index.get(position))
    const current = $derived(dismissed ? null : (pinned ?? hit?.ref ?? null))
    const resumeAt = $derived(
        pinned &&
            (pinned.total > result.index.total || pinned.book !== hit?.ref.book || pinned.field !== hit?.ref.field)
            ? Math.min(cursor, result.index.total)
            : undefined
    )
    const open = $derived(current ? lorePath(current) : new Set<loreBook>())
    const visible = $derived.by(() => {
        if (!term) return null
        if (!pinned) return result.visible
        const set = new Set(result.visible)
        for (const entry of open) set.add(entry)
        return set
    })
    const context: LoreFindState = {
        manual: new SvelteSet<loreBook>(),
        get visible() {
            return visible
        },
        get open() {
            return open
        },
        get current() {
            return current
        },
        dismiss() {
            dismissed = true
            pinned = null
        }
    }
    setContext(loreFindContext, context)

    export function focus() {
        bar?.focus()
        if (header) revealInPane(header)
    }
    function reset() {
        pinned = null
        dismissed = false
        cursor = 0
        intent = { edit: false }
    }
    function close() {
        reset()
        if (onclose) onclose()
        else {
            value = term = ''
            void tick().then(focus)
        }
    }
    function choose(n: number, edit: boolean) {
        pinned = null
        dismissed = false
        cursor = n
        intent = { edit }
    }
    function describe(hit: FindHit<LoreRef>) {
        return describeLore(hit, ko)
    }
    function pin(e: FocusEvent) {
        if (!(e.target instanceof HTMLElement) || !term) return
        const field = e.target.closest<HTMLElement>('[data-rp-lore-field]')
        if (!field || !current) return
        if (embedded) pinned = { ...current, total: result.index.total }
        else {
            const i = Number(field.closest<HTMLElement>('[data-rp-lore-entry]')?.dataset.rpLoreEntry)
            if (books[i])
                pinned = {
                    ...current,
                    book: books[i],
                    index: i,
                    field: field.dataset.rpLoreField as LoreRef['field'],
                    total: result.index.total
                }
        }
    }
    let debounceTimer: ReturnType<typeof setTimeout> | undefined
    function commitTerm() {
        clearTimeout(debounceTimer)
        term = value.trim()
    }
    $effect(() => {
        const q = value.trim()
        source
        reset()
        if (!q) {
            clearTimeout(debounceTimer)
            term = ''
            return
        }
        debounceTimer = setTimeout(() => (term = q), q.length === 1 ? 220 : 140)
        return () => clearTimeout(debounceTimer)
    })
    $effect(() => {
        const request = intent
        const match = hit
        if (!match || dismissed || pinned || term !== value.trim()) return
        let canceled = false
        let clear: (() => void) | undefined
        void tick().then(() => {
            if (canceled || !root.isConnected) return
            const { index, field } = match.ref
            const row = embedded ? root : root.querySelector<HTMLElement>('[data-rp-lore-entry="' + index + '"]')
            const el = row?.querySelector<HTMLElement>('[data-rp-lore-field="' + field + '"]')
            if (!el) return
            clear = showEditorMatch(el, match, request.edit)
            // F3 can move a selection inside the already-focused editor. In that
            // case focusin does not fire a second time.
            if (request.edit && el.contains(document.activeElement))
                pinned = { ...match.ref, total: result.index.total }
            revealInPane(el, header)
        })
        return () => {
            canceled = true
            clear?.()
        }
    })
    $effect(() => {
        function keydown(e: KeyboardEvent) {
            const op = findShortcut(e)
            if (
                !op ||
                !root?.getClientRects().length ||
                root.closest('[inert],[aria-hidden=true]') ||
                popUpEditorStore.open ||
                ($settingsOpen && !root.closest('[data-settings-layout]')) ||
                $story ||
                isMenuOpen() ||
                $alertStore.type !== 'none'
            )
                return
            const target = e.target instanceof Element ? e.target : null
            const inside = !!target && root.contains(target)
            if (
                !inside &&
                (target?.closest('.monaco-editor, [role="dialog"], [data-rp-lore-finder], [data-rp-chat-find]') ||
                    (!embedded && target?.closest('.rp-thread')))
            )
                return
            if (op !== 'find' && !embedded && !inside && !value) return
            if (op === 'escape' && !embedded && !value) return
            e.preventDefault()
            e.stopPropagation()
            if (op === 'find') {
                if (inside && target?.closest('[data-rp-lore-field]')) {
                    const selection =
                        target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement
                            ? target.value.slice(target.selectionStart ?? 0, target.selectionEnd ?? 0)
                            : window.getSelection()?.toString()
                    if (selection?.trim() && selection.length <= 300 && !/[\r\n]/.test(selection))
                        value = selection.trim()
                }
                focus()
            } else if (op === 'escape') bar.escape()
            else bar.step(op === 'next' ? 1 : -1, !!target?.closest('[data-rp-lore-field]'))
        }
        window.addEventListener('keydown', keydown, true)
        return () => window.removeEventListener('keydown', keydown, true)
    })
</script>

{#snippet options()}
    {@render tools?.()}
    {#if embedded && sources.length}
        <select data-rp-lore-source aria-label={ko ? '검색할 로어북' : 'Search scope'} bind:value={source}>
            <option value={-1}>{ko ? '전체 로어북' : 'All lorebooks'} · {sources.length}</option>
            {#each sources as s, i}
                <option value={i}>{s.label}</option>
            {/each}
        </select>
    {/if}
{/snippet}

<div
    bind:this={root}
    class="rp-lore-find"
    class:embedded
    data-rp-lore-finder={embedded ? 'chat' : 'editor'}
    onfocusin={pin}
>
    <div bind:this={header} class="rp-find-header">
        <FindBar
            bind:this={bar}
            {ko}
            bind:value
            index={result.index}
            cursor={position}
            {resumeAt}
            placeholder={ko ? '로어북 이름 · 키워드 · 본문 검색' : 'Find name, key or content'}
            {describe}
            editable
            closeAlways={embedded}
            tools={options}
            onclose={close}
            oncommit={commitTerm}
            onchoose={choose}
            notice={embedded && !sources.length ? (ko ? '검색할 로어북이 없어요.' : 'No lorebooks available.') : ''}
        />
    </div>
    {#if embedded}
        {#if current && term && term === value.trim()}
            {#key `${current.index}:${current.field}`}
                <div class="rp-found-editor" data-rp-lore-entry={current.index}>
                    <div class="rp-found-name">
                        <span
                            >{current.book.comment ||
                                (current.book.mode === 'folder' ? '' : current.book.key) ||
                                (ko ? '이름 없음' : 'Unnamed')}</span
                        >
                        <span>{fieldLabel(current.field, ko)} · {ko ? '자동 저장' : 'Autosaved'}</span>
                    </div>
                    <div class="relative" data-rp-lore-field={current.field}>
                        {#if current.field === 'content'}
                            <textarea
                                spellcheck={false}
                                aria-label={fieldLabel(current.field, ko)}
                                bind:value={current.book.content}
                            ></textarea>
                        {:else}
                            <input
                                type="text"
                                autocomplete="off"
                                aria-label={fieldLabel(current.field, ko)}
                                bind:value={current.book[current.field]}
                            />
                        {/if}
                    </div>
                </div>
            {/key}
        {/if}
    {:else}
        <LoreBookList externalLoreBooks={books} />
    {/if}
</div>

<style>
    .rp-lore-find {
        position: relative;
        width: 100%;
        max-width: 100%;
        min-width: 0;
        flex: none;
    }
    .rp-find-header {
        position: sticky;
        top: 0;
        z-index: 55;
        padding: 3px 0 6px;
        background: var(--risu-theme-bgcolor);
    }
    .embedded .rp-find-header {
        padding: 0;
        border-radius: 12px;
    }
    select {
        display: block;
        border: 1px solid var(--risu-theme-darkborderc);
        background: var(--risu-theme-darkbg);
        border-radius: 7px;
        padding: 5px 9px;
        width: 100%;
        min-width: 0;
        margin: 5px 0 2px;
        font-size: 12px;
    }
    .rp-found-editor {
        padding: 8px;
        border-radius: 10px;
        background: var(--risu-theme-bgcolor);
        color: var(--risu-theme-textcolor);
        border: 1px solid var(--risu-theme-darkborderc);
        margin-top: 4px;
    }
    .rp-found-name {
        display: flex;
        align-items: center;
        gap: 8px;
        margin: 0 1px 6px;
        font-size: 12px;
    }
    .rp-found-name span:first-child {
        flex: 1;
        min-width: 0;
        text-overflow: ellipsis;
        overflow: hidden;
        white-space: nowrap;
        font-weight: 600;
    }
    .rp-found-name span:last-child {
        color: var(--risu-theme-textcolor2);
        font-size: 11px;
    }
    .rp-found-editor :is(textarea, input) {
        display: block;
        width: 100%;
        font: inherit;
        font-size: 14px;
        line-height: 1.65;
        color: inherit;
        background: var(--risu-theme-darkbg);
        padding: 8px 10px;
        border-radius: 8px;
    }
    .rp-found-editor textarea {
        height: clamp(80px, 22dvh, 14rem);
        overflow: auto;
        overscroll-behavior: contain;
        resize: vertical;
    }
    @media (pointer: coarse) {
        .rp-found-editor :is(textarea, input) {
            font-size: 16px;
        }
    }
</style>
