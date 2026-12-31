<script lang="ts" generics="T">
    import {
        ChevronUpIcon,
        ChevronDownIcon,
        SearchIcon,
        XIcon,
        ListIcon,
        PencilLineIcon,
        ChevronLeftIcon,
        ChevronRightIcon
    } from '@lucide/svelte'
    import { tick, type Snippet } from 'svelte'
    import { excerpt, nextResult, type FindHit, type FindIndex } from 'src/ts/search/findText'

    interface Props {
        ko: boolean
        placeholder: string
        value: string
        index: FindIndex<T>
        cursor: number
        describe: (hit: FindHit<T>) => string
        onchoose: (cursor: number, edit: boolean) => void
        onclose: () => void
        oncommit?: () => void
        filtered?: boolean
        tools?: Snippet
        editable?: boolean
        editOnLocation?: boolean
        notice?: string
        closeAlways?: boolean
        /** If an edit removed the active match, the next one slides into its place. */
        resumeAt?: number
    }
    let {
        ko,
        placeholder,
        value = $bindable(),
        index,
        cursor,
        describe,
        onchoose,
        onclose,
        oncommit,
        filtered = false,
        tools,
        editable = false,
        editOnLocation = true,
        notice = '',
        closeAlways = false,
        resumeAt
    }: Props = $props()
    const pageSize = 8
    let input: HTMLInputElement
    let list = $state(false)
    let page = $state(0)
    let composing = $state(false)
    let listBody = $state<HTMLDivElement>()
    const pending = $derived(value.trim() !== index.query)
    const current = $derived(index.get(cursor))
    const pages = $derived(Math.ceil(index.total / pageSize))
    const previous = $derived(ko ? '이전 결과' : 'Previous match')
    const next = $derived(ko ? '다음 결과' : 'Next match')
    const close = $derived(ko ? '검색 닫기' : 'Close find')
    const results = $derived(ko ? '결과 목록' : 'Show matches')
    const edit = $derived(ko ? '이 위치 편집' : 'Edit here')
    const move = $derived(ko ? '이 위치로 이동' : 'Go to match')

    export function focus(select = true) {
        input?.focus({ preventScroll: true })
        if (select) input?.select()
    }
    export function step(delta: number, editing = false) {
        if (pending || !index.total) return
        const from = resumeAt === undefined ? cursor : resumeAt - (delta > 0 ? 1 : 0)
        choose(nextResult(from, index.total, delta), editing)
    }
    export function escape() {
        if (list) {
            list = false
            focus(false)
        } else onclose()
    }
    function choose(n: number, editing: boolean) {
        list = false
        onchoose(n, editing)
    }
    function setPage(n: number) {
        page = n
        if (listBody) listBody.scrollTop = 0
    }
    function handleKey(e: KeyboardEvent) {
        if (e.isComposing || composing || e.altKey || e.ctrlKey || e.metaKey) return
        if (e.key === 'Enter' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            e.stopPropagation()
            if (pending) {
                oncommit?.()
                return
            }
            step(e.key === 'ArrowUp' || (e.shiftKey && e.key === 'Enter') ? -1 : 1)
        }
    }
    $effect(() => {
        if (!index.total || pending) list = false
        else if (page >= pages) page = 0
    })
</script>

{#snippet preview(hit: FindHit<T>)}
    {@const part = excerpt(hit)}
    <span class="rp-find-excerpt" dir="auto"
        ><span class="rp-find-before"><bdi>{part.before}</bdi></span><mark>{part.match}</mark><span>{part.after}</span
        ></span
    >
{/snippet}

<div class="rp-find" role="search" aria-label={placeholder} data-rp-find-bar>
    <div class="rp-find-line">
        <SearchIcon size={15} class="shrink-0 search-glyph" />
        <input
            type="text"
            {placeholder}
            autocomplete="off"
            spellcheck={false}
            enterkeyhint="search"
            aria-label={placeholder}
            bind:this={input}
            bind:value
            oncompositionstart={() => (composing = true)}
            oncompositionend={() => (composing = false)}
            onkeydown={handleKey}
        />
        {#if value || index.total || filtered}
            <span class="counter" data-rp-find-count role="status" aria-live="polite">
                {pending
                    ? '…'
                    : (index.total ? (resumeAt === undefined ? cursor + 1 : '–') : 0) +
                      '/' +
                      index.total +
                      (index.capped ? '+' : '')}
            </span>
            <button
                type="button"
                aria-label={previous}
                title={previous + ' · Shift+Enter'}
                disabled={!current || pending}
                onclick={() => step(-1)}
                data-rp-find-prev><ChevronUpIcon size={17} /></button
            >
            <button
                type="button"
                aria-label={next}
                title={next + ' · Enter'}
                disabled={!current || pending}
                onclick={() => step(1)}
                data-rp-find-next><ChevronDownIcon size={17} /></button
            >
        {/if}
        {#if closeAlways && value}
            <button
                type="button"
                title={ko ? '검색어 지우기' : 'Clear search'}
                aria-label={ko ? '검색어 지우기' : 'Clear search'}
                onclick={() => {
                    value = ''
                    oncommit?.()
                    focus(false)
                }}
                data-rp-find-clear><XIcon size={14} /></button
            >
        {/if}
        {#if closeAlways || value}
            <button type="button" title={close + ' · Esc'} aria-label={close} onclick={onclose} data-rp-find-close
                ><XIcon size={16} /></button
            >
        {:else}
            <kbd>Ctrl F</kbd>
        {/if}
    </div>
    {#if tools}
        {@render tools()}
    {/if}
    {#if current && !pending}
        <div class="rp-find-current">
            {#if resumeAt !== undefined}
                <button type="button" class="rp-find-location" data-rp-find-resume onclick={() => step(1)}>
                    {ko ? '수정한 위치에서 계속 찾기' : 'Continue from this edit'}
                </button>
            {:else}
                <button
                    type="button"
                    class="rp-find-location"
                    data-rp-find-location
                    title={describe(current) + ' · ' + (editable && editOnLocation ? edit : move)}
                    onclick={() => choose(cursor, editable && editOnLocation)}
                >
                    <span class="rp-find-label">{describe(current)}</span>
                    {@render preview(current)}
                </button>
                {#if editable}
                    <button
                        type="button"
                        title={edit}
                        aria-label={edit}
                        data-rp-find-edit
                        onclick={() => choose(cursor, true)}><PencilLineIcon size={16} /></button
                    >
                {/if}
            {/if}
            {#if index.total > 1}
                <button
                    type="button"
                    data-rp-find-results
                    aria-expanded={list}
                    aria-label={results}
                    title={results}
                    class:active={list}
                    onclick={async () => {
                        list = !list
                        setPage(Math.floor(cursor / pageSize))
                        await tick()
                        if (listBody) {
                            const selected = listBody.querySelector<HTMLElement>('[aria-current="true"]')
                            if (selected) listBody.scrollTop = selected.offsetTop - listBody.clientHeight / 3
                        }
                    }}><ListIcon size={17} /></button
                >
            {/if}
        </div>
    {:else if !pending && (value.trim() || filtered)}
        <div class="rp-find-status" role="status">{ko ? '일치하는 내용이 없어요.' : 'No matches.'}</div>
    {/if}
    {#if notice && !pending}
        <div class="rp-find-status" role="status">{notice}</div>
    {/if}
    {#if list && !pending}
        <div class="rp-find-list" data-rp-find-list bind:this={listBody}>
            {#each Array(Math.min(pageSize, Math.max(0, index.total - page * pageSize))) as _, i}
                {@const n = page * pageSize + i}
                {@const hit = index.get(n)}
                {#if hit}
                    <button
                        type="button"
                        class="rp-find-location"
                        aria-current={cursor === n && resumeAt === undefined}
                        title={describe(hit)}
                        onclick={() => choose(n, false)}
                    >
                        <span class="rp-find-label">{n + 1} · {describe(hit)}</span>
                        {@render preview(hit)}
                    </button>
                {/if}
            {/each}
        </div>
        {#if pages > 1}
            <div class="rp-find-pages">
                <button
                    type="button"
                    aria-label={ko ? '이전 페이지' : 'Previous page'}
                    disabled={page === 0}
                    onclick={() => setPage(page - 1)}><ChevronLeftIcon size={16} /></button
                >
                {page + 1} / {pages}
                <button
                    type="button"
                    aria-label={ko ? '다음 페이지' : 'Next page'}
                    disabled={page >= pages - 1}
                    onclick={() => setPage(page + 1)}><ChevronRightIcon size={16} /></button
                >
            </div>
        {/if}
    {/if}
</div>

<style>
    .rp-find {
        container-type: inline-size;
        width: 100%;
        min-width: 0;
        font-size: 12px;
        line-height: 1.45;
        color: var(--risu-theme-textcolor);
        background: var(--risu-theme-bgcolor);
        border: 1px solid var(--risu-theme-darkborderc);
        border-radius: 12px;
        padding: 5px;
        box-shadow: 0 3px 12px #0001;
    }
    .rp-find-line,
    .rp-find-current,
    .rp-find-pages {
        display: flex;
        align-items: center;
        gap: 1px;
        min-width: 0;
    }
    .rp-find-line {
        border-radius: 8px;
        background: var(--risu-theme-darkbg);
        padding: 1px 3px 1px 9px;
    }
    .rp-find-line:focus-within {
        outline: 1px solid color-mix(in srgb, var(--risu-theme-primary) 70%, transparent);
    }
    .rp-find-line input {
        flex: 1;
        width: 0;
        min-width: 0;
        height: 32px;
        font-size: 13px;
        padding: 0 6px;
        color: inherit;
        background: transparent;
        border: 0;
        outline: 0;
    }
    .counter,
    kbd,
    .rp-find-pages,
    .rp-find-status {
        color: var(--risu-theme-textcolor2);
        font-size: 11px;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
        padding: 0 4px;
    }
    .rp-find-pages {
        justify-content: center;
        gap: 10px;
    }
    kbd {
        border-radius: 4px;
        border: 1px solid var(--risu-theme-darkborderc);
        margin-right: 4px;
    }
    button {
        flex: none;
        display: flex;
        justify-content: center;
        align-items: center;
        cursor: pointer;
        border-radius: 7px;
        min-width: 30px;
        min-height: 30px;
        padding: 4px;
        color: var(--risu-theme-textcolor2);
    }
    button:hover,
    button:focus-visible,
    button[aria-current='true'],
    button.active {
        background: color-mix(in srgb, var(--risu-theme-primary) 13%, transparent);
        color: var(--risu-theme-textcolor);
    }
    button:disabled {
        cursor: default;
        opacity: 0.35;
        background: transparent;
    }
    .rp-find-status {
        white-space: normal;
        margin: 6px 3px 2px;
    }
    .rp-find-location {
        display: flex;
        flex: 1;
        min-width: 0;
        flex-direction: column;
        align-items: stretch;
        padding: 4px 6px;
        text-align: left;
        gap: 2px;
    }
    .rp-find-label {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        line-clamp: 2;
        overflow: hidden;
        overflow-wrap: anywhere;
        font-size: 11px;
    }
    .rp-find-excerpt {
        display: flex;
        align-items: baseline;
        min-width: 0;
        overflow: hidden;
        color: var(--risu-theme-textcolor);
        white-space: pre;
    }
    .rp-find-excerpt .rp-find-before {
        flex: none;
        max-width: 34%;
        overflow: hidden;
        display: flex;
        justify-content: flex-end;
    }
    .rp-find-before bdi {
        flex: none;
    }
    .rp-find-excerpt span:last-child {
        text-overflow: ellipsis;
        overflow: hidden;
    }
    mark {
        flex: none;
        max-width: 55%;
        overflow: hidden;
        text-overflow: ellipsis;
        background: #ffdb70;
        color: #281807;
        border-radius: 3px;
    }
    .rp-find-list {
        position: relative;
        display: grid;
        grid-template-columns: minmax(0, 1fr);
        border-top: 1px solid var(--risu-theme-darkborderc);
        margin-top: 4px;
        padding-top: 3px;
        max-height: min(29dvh, 14rem);
        overflow-y: auto;
        overscroll-behavior: contain;
    }
    .rp-find-list .rp-find-location {
        min-height: 46px;
    }
    @container (max-width: 292px) {
        .rp-find-line :global(.search-glyph),
        kbd {
            display: none;
        }
        .rp-find-line {
            padding-inline: 3px;
        }
        button {
            min-width: 27px;
        }
        .counter {
            font-size: 10px;
            padding-inline: 2px;
        }
    }
    @media (pointer: coarse) {
        .rp-find-line input {
            font-size: 16px;
        }
        button {
            min-width: 34px;
            min-height: 34px;
        }
        kbd {
            display: none;
        }
    }
    :global(::highlight(rp-find-chat)),
    :global(::highlight(rp-find-lore)) {
        background-color: #ffcf4c;
        color: #241704;
        text-decoration: underline 2px #d07b03;
    }
</style>
