<script lang="ts">
    import { SearchIcon, ChevronUpIcon, ChevronDownIcon, XIcon, BookmarkIcon, GitBranchIcon, ImageIcon, AlertTriangleIcon } from '@lucide/svelte'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { devDebugMode } from 'src/ts/devDebugMode.svelte'
    import { tick } from 'svelte'

    type FilterKind = 'all' | 'bookmark' | 'branch' | 'art' | 'truncated'

    interface Props {
        open: boolean
        initialQuery?: string
        onClose: () => void
        onJump: (msgIndex: number) => void
    }

    let { open = $bindable(false), initialQuery = '', onClose, onJump }: Props = $props()

    const isKo = $derived(DBState.db.language === 'ko')
    let query = $state('')
    let filter = $state<FilterKind>('all')
    let cursor = $state(0)
    let inputEl = $state<HTMLInputElement | null>(null)

    const chara = $derived(DBState.db.characters[$selectedCharID])
    const chat = $derived(chara?.chats?.[chara.chatPage])
    const messages = $derived(chat?.message ?? [])

    $effect(() => {
        if (open) {
            if (initialQuery) query = initialQuery
            void tick().then(() => {
                inputEl?.focus()
                inputEl?.select()
            })
        }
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

    const matches = $derived.by(() => {
        if (!open || !devDebugMode.enabled) return [] as { idx: number; snippet: string }[]
        const q = query.trim().toLocaleLowerCase()
        const out: { idx: number; snippet: string }[] = []

        // Also index the active greeting (firstMessage / alternateGreetings[fmIndex]) as idx -1
        if (chara && chat && (filter === 'all' || filter === 'art')) {
            const fmIdx = Number.isFinite(chat.fmIndex as number) ? (chat.fmIndex as number) : -1
            const greetingText = fmIdx === -1
                ? (chara.firstMessage ?? '')
                : (chara.alternateGreetings?.[fmIdx] ?? chara.firstMessage ?? '')
            if (greetingText) {
                const artOk = filter !== 'art' || /\{\{inlay(?:ed)?::|<img\b/i.test(greetingText)
                if (artOk) {
                    if (q) {
                        const pos = greetingText.toLocaleLowerCase().indexOf(q)
                        if (pos !== -1) {
                            const start = Math.max(0, pos - 28)
                            const end = Math.min(greetingText.length, pos + q.length + 52)
                            out.push({
                                idx: -1,
                                snippet: (start > 0 ? '…' : '') + greetingText.slice(start, end).replace(/\s+/g, ' ') + (end < greetingText.length ? '…' : ''),
                            })
                        }
                    } else if (filter === 'art') {
                        out.push({ idx: -1, snippet: greetingText.slice(0, 80).replace(/\s+/g, ' ') })
                    }
                }
            }
        }

        for (let i = 0; i < messages.length; i++) {
            const m = messages[i]
            if (!m) continue
            if (filter === 'bookmark') {
                if (!m.chatId || !bookmarkedIds.has(m.chatId)) continue
            } else if (filter === 'branch') {
                if (!branchTurnIndexes.has(i) && !m.isComment) continue
            } else if (filter === 'art') {
                const hasArt = (m.chatId && artTurnIds.has(m.chatId))
                    || /\{\{inlay(?:ed)?::|<img\b/i.test(m.data ?? '')
                if (!hasArt) continue
            } else if (filter === 'truncated') {
                const gi = m.generationInfo as any
                const isTrunc = !!(gi?.truncated || gi?.finishReason === 'length' || gi?.stopReason === 'max_tokens')
                if (!isTrunc) continue
            }
            const text = m.data ?? ''
            if (q) {
                const pos = text.toLocaleLowerCase().indexOf(q)
                if (pos === -1) continue
                const start = Math.max(0, pos - 28)
                const end = Math.min(text.length, pos + q.length + 52)
                out.push({ idx: i, snippet: (start > 0 ? '…' : '') + text.slice(start, end).replace(/\s+/g, ' ') + (end < text.length ? '…' : '') })
            } else if (filter !== 'all') {
                out.push({ idx: i, snippet: text.slice(0, 80).replace(/\s+/g, ' ') || `#${i + 1}` })
            }
        }
        return out
    })

    $effect(() => {
        if (matches.length === 0) {
            cursor = 0
        } else if (cursor >= matches.length) {
            cursor = 0
        }
    })

    function step(dir: 1 | -1) {
        if (matches.length === 0) return
        cursor = (cursor + dir + matches.length) % matches.length
        onJump(matches[cursor].idx)
    }

    function pickFilter(next: FilterKind) {
        filter = filter === next ? 'all' : next
        cursor = 0
        void tick().then(() => {
            if (matches.length > 0) onJump(matches[0].idx)
        })
    }
</script>

{#if devDebugMode.enabled && open}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
        class="absolute top-2 left-1/2 -translate-x-1/2 z-50 w-[min(94%,34rem)] rounded-2xl border border-darkborderc bg-bgcolor/95 backdrop-blur shadow-2xl p-2.5 flex flex-col gap-2 text-xs"
        onkeydown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose() } }}
    >
        <div class="flex items-center gap-1.5">
            <SearchIcon size={15} class="text-textcolor2 shrink-0 ml-1" />
            <input
                bind:this={inputEl}
                type="text"
                bind:value={query}
                placeholder={isKo ? '현재 채팅 메시지 검색… (Enter 다음 / Shift+Enter 이전)' : 'Find in current chat… (Enter next / Shift+Enter prev)'}
                class="flex-1 min-w-0 bg-transparent text-textcolor outline-hidden py-1"
                onkeydown={(e) => {
                    if (e.key === 'Enter') {
                        e.preventDefault()
                        step(e.shiftKey ? -1 : 1)
                    } else if (e.key === 'Escape') {
                        e.preventDefault()
                        onClose()
                    }
                }}
            />
            <span class="text-[11px] text-textcolor2 tabular-nums shrink-0 px-1">
                {matches.length > 0 ? `${cursor + 1}/${matches.length}` : '0/0'}
            </span>
            <button type="button" class="p-1 rounded-md text-textcolor2 hover:text-textcolor hover:bg-darkbg disabled:opacity-40 cursor-pointer" disabled={matches.length === 0} onclick={() => step(-1)} aria-label="Previous match">
                <ChevronUpIcon size={16} />
            </button>
            <button type="button" class="p-1 rounded-md text-textcolor2 hover:text-textcolor hover:bg-darkbg disabled:opacity-40 cursor-pointer" disabled={matches.length === 0} onclick={() => step(1)} aria-label="Next match">
                <ChevronDownIcon size={16} />
            </button>
            <button type="button" class="p-1 rounded-md text-textcolor2 hover:text-textcolor hover:bg-darkbg cursor-pointer" onclick={onClose} aria-label="Close">
                <XIcon size={16} />
            </button>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" onclick={() => pickFilter('bookmark')} class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border cursor-pointer transition-colors {filter === 'bookmark' ? 'border-primary bg-primary/20 text-primary font-semibold' : 'border-darkborderc text-textcolor2 hover:text-textcolor'}">
                <BookmarkIcon size={11} /><span>{isKo ? '북마크' : 'Bookmarks'}</span>
            </button>
            <button type="button" onclick={() => pickFilter('branch')} class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border cursor-pointer transition-colors {filter === 'branch' ? 'border-primary bg-primary/20 text-primary font-semibold' : 'border-darkborderc text-textcolor2 hover:text-textcolor'}">
                <GitBranchIcon size={11} /><span>{isKo ? '분기점' : 'Branches'}</span>
            </button>
            <button type="button" onclick={() => pickFilter('art')} class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border cursor-pointer transition-colors {filter === 'art' ? 'border-primary bg-primary/20 text-primary font-semibold' : 'border-darkborderc text-textcolor2 hover:text-textcolor'}">
                <ImageIcon size={11} /><span>{isKo ? '삽화 포함' : 'With art'}</span>
            </button>
            <button type="button" onclick={() => pickFilter('truncated')} class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border cursor-pointer transition-colors {filter === 'truncated' ? 'border-primary bg-primary/20 text-primary font-semibold' : 'border-darkborderc text-textcolor2 hover:text-textcolor'}">
                <AlertTriangleIcon size={11} /><span>{isKo ? '잘린 턴' : 'Truncated'}</span>
            </button>
        </div>

        {#if matches.length > 0 && (query.trim() || filter !== 'all')}
            <div class="max-h-40 overflow-y-auto border-t border-darkborderc/50 pt-1 flex flex-col gap-0.5">
                {#each matches.slice(0, 40) as m, i (m.idx)}
                    <button
                        type="button"
                        class="w-full text-left px-2 py-1 rounded-md flex items-center gap-2 transition-colors cursor-pointer {i === cursor ? 'bg-primary/15 text-textcolor' : 'text-textcolor2 hover:bg-darkbg/80 hover:text-textcolor'}"
                        onclick={() => { cursor = i; onJump(m.idx) }}
                    >
                        <span class="font-mono text-[10px] text-primary shrink-0">{m.idx === -1 ? (isKo ? '첫 인사' : 'Start') : `#${m.idx + 1}`}</span>
                        <span class="truncate">{m.snippet}</span>
                    </button>
                {/each}
            </div>
        {/if}
    </div>
{/if}
