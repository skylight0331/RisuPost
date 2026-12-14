<script lang="ts">
    import ShDialog from 'src/lib/UI/GUI/ShDialog.svelte'
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'
    import ShToggle from 'src/lib/UI/GUI/ShToggle.svelte'
    import { SearchIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { notifyError } from 'src/ts/alert'
    import { makeAgoText } from 'src/ts/util'
    import {
        globalSearchOpen, searchChats, snippetSegments, openSearchResult,
        type GlobalSearchResult,
    } from './globalSearch'

    interface Props {
        /** Set when a host mounts the dialog itself (it is then always open). */
        onClose?: () => void
        close?: () => void
    }
    let { onClose, close: closeProp }: Props = $props()
    const hostCloser = $derived(onClose ?? closeProp)
    const visible = $derived(!!hostCloser || $globalSearchOpen)

    // Mounted before the saved language loads: read it when first shown.
    const text = $derived(language.globalSearch)
    const DEBOUNCE_MS = 300
    const PAGE_SIZE = 50

    let query = $state('')
    let includeArchived = $state(false)
    let includeTrash = $state(false)
    let results = $state<GlobalSearchResult[]>([])
    let nextCursor = $state<string | null>(null)
    let loading = $state(false)
    let error = $state<string | null>(null)
    let searched = $state(false)

    let resultList = $state<HTMLDivElement>()
    let controller: AbortController | null = null
    let inputEl = $state<HTMLInputElement | null>(null)

    // The dialog focuses its first tabbable (the close button) one frame
    // after opening, which overrides `autofocus`; take focus back after it.
    // The previous query is selected so typing replaces it.
    $effect(() => {
        if (!visible) return
        let raf = requestAnimationFrame(() => {
            raf = requestAnimationFrame(() => { inputEl?.focus(); inputEl?.select() })
        })
        return () => cancelAnimationFrame(raf)
    })

    async function run(append: boolean) {
        const q = query.trim()
        controller?.abort()
        if (!q) {
            results = []
            nextCursor = null
            searched = false
            loading = false
            return
        }
        const ctrl = new AbortController()
        controller = ctrl
        loading = true
        error = null
        try {
            const page = await searchChats(q, {
                cursor: append ? nextCursor : null,
                limit: PAGE_SIZE,
                archived: includeArchived,
                trash: includeTrash,
                signal: ctrl.signal,
            })
            if (ctrl.signal.aborted) return
            results = append ? [...results, ...page.results] : page.results
            nextCursor = page.nextCursor
            searched = true
        } catch (err) {
            if (ctrl.signal.aborted) return
            error = err instanceof Error ? err.message : String(err)
        } finally {
            if (controller === ctrl) loading = false
        }
    }

    // Debounced search on every input / option change.
    $effect(() => {
        void query; void includeArchived; void includeTrash
        results = []
        nextCursor = null
        error = null
        searched = false
        loading = visible && !!query.trim()
        if (!visible || !query.trim()) return
        const timer = setTimeout(() => run(false), DEBOUNCE_MS)
        return () => {
            clearTimeout(timer)
            controller?.abort()
            controller = null
        }
    })

    function close() {
        controller?.abort()
        globalSearchOpen.set(false)
        hostCloser?.()
    }

    async function pick(result: GlobalSearchResult) {
        if (result.archived) {
            notifyError(text.cannotOpen, { source: 'global-search' })
            return
        }
        close()
        if (!await openSearchResult(result)) {
            notifyError(text.notFound, { source: 'global-search' })
        }
    }
</script>

{#if visible}
    <ShDialog
        open={true}
        onOpenChange={(v) => { if (!v) close() }}
        size="lg"
        tier="base"
        closeOnEscape
        ariaLabel={text.title}
        contentClass="max-h-[85vh]"
    >
        <div class="flex flex-col gap-3 min-h-0">
            <div class="flex items-center gap-2 border border-darkborderc rounded-md px-3 bg-bgcolor focus-within:border-borderc">
                <SearchIcon size={16} class="text-textcolor2 shrink-0" />
                <!-- svelte-ignore a11y_autofocus -->
                <input
                    class="flex-1 min-w-0 bg-transparent py-2 text-textcolor outline-none"
                    type="search"
                    placeholder={text.placeholder}
                    aria-label={text.title}
                    autofocus
                    bind:this={inputEl}
                    bind:value={query}
                    onkeydown={(e) => {
                        if (e.isComposing || e.keyCode === 229) return
                        if (e.key === 'Enter' && results[0]) pick(results[0])
                        if (e.key === 'ArrowDown' && results.length) {
                            e.preventDefault()
                            resultList?.querySelector('button')?.focus()
                        }
                    }}
                />
            </div>
            <div class="flex flex-wrap items-center gap-2">
                <ShToggle size="xs" bind:pressed={includeArchived}>{text.includeArchived}</ShToggle>
                <ShToggle size="xs" bind:pressed={includeTrash}>{text.includeTrash}</ShToggle>
                <span class="text-textcolor2 text-xs ml-auto hidden sm:inline">{text.hint}</span>
            </div>

            <div bind:this={resultList} class="flex flex-col gap-1 overflow-y-auto min-h-0 -mx-1 px-1">
                {#if error}
                    <div class="text-draculared text-sm py-6 text-center">{text.failed}: {error}</div>
                {:else if loading && results.length === 0}
                    <div class="text-textcolor2 text-sm py-6 text-center">{text.searching}</div>
                {:else if searched && results.length === 0}
                    <div class="text-textcolor2 text-sm py-6 text-center">{text.noResults}</div>
                {/if}
                {#each results as r (`${r.chaId}/${r.chatId}/${r.messageIndex}`)}
                    <button
                        type="button"
                        class="w-full text-left rounded-md border border-darkborderc/50 p-2 hover:bg-selected transition-colors"
                        class:opacity-70={r.archived}
                        onclick={() => pick(r)}
                        onkeydown={(e) => {
                            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
                            e.preventDefault()
                            const adjacent = e.key === "ArrowDown" ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling
                            if (adjacent instanceof HTMLButtonElement) adjacent.focus()
                            else if (e.key === "ArrowUp") inputEl?.focus()
                        }}
                    >
                        <div class="flex items-center gap-2 text-xs text-textcolor2 min-w-0">
                            <span class="font-semibold text-textcolor truncate">{r.characterName || '—'}</span>
                            <span class="truncate">· {r.chatName}</span>
                            {#if r.trashed}
                                <span class="shrink-0 text-draculared">{text.trash}</span>
                            {:else if r.archived}
                                <span class="shrink-0">{text.inactive}</span>
                            {/if}
                            <span class="ml-auto shrink-0 tabular-nums">
                                {text.messageNo(r.messageIndex + 1)}{#if r.time} · {makeAgoText(r.time)}{/if}
                            </span>
                        </div>
                        <div class="text-sm text-textcolor mt-1 break-words line-clamp-3">
                            <span class="text-textcolor2">{r.role === 'user' ? text.user : r.characterName}:</span>
                            {#if r.snippet.before}…{/if}{#each snippetSegments(r.snippet) as seg, i (i)}{#if seg.hit}<mark class="bg-transparent text-primary font-semibold">{seg.text}</mark>{:else}{seg.text}{/if}{/each}{#if r.snippet.after}…{/if}
                        </div>
                    </button>
                {/each}
                {#if nextCursor}
                    <div class="flex justify-center py-2">
                        <ShButton variant="outline" size="sm" disabled={loading} onclick={() => run(true)}>
                            {loading ? text.searching : text.loadMore}
                        </ShButton>
                    </div>
                {/if}
            </div>
        </div>
    </ShDialog>
{/if}
