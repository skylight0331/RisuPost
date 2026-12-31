<script lang="ts">
    import { onDestroy, untrack } from 'svelte'
    import { get } from 'svelte/store'
    import { BookOpenIcon, HistoryIcon, XIcon } from '@lucide/svelte'
    import { DBState, settingsOpen } from 'src/ts/stores.svelte'
    import type { Chat, character } from 'src/ts/storage/databaseTypes'
    import { roomKey, shelfFor } from 'src/ts/story/library.svelte'
    import { screenRest } from 'src/ts/sync/screenRest.svelte'
    import type { Arrival } from 'src/ts/story/returning'
    import { prefs } from 'src/ts/story/preferences'
    import { enterStory, story, returnFromSource, returnToStory } from 'src/ts/story/navigation'
    import { blocks, renderedIndex, visibleRange } from 'src/ts/story/paragraphDom'
    import { readEnd, visibleTurns, paragraphs, sourceKey, type ReadSlice } from 'src/ts/story/passages'
    import { reviews, announce } from 'src/ts/story/reviewStatus'
    import { permission } from 'src/ts/story/automation'
    import { hash64 } from 'src/ts/storage/chatFingerprint'

    let {
        chat,
        char,
        viewport,
        returning,
        close,
        blocked
    }: {
        chat: Chat
        char: character
        viewport?: HTMLElement
        returning: Arrival | null
        close: () => void
        blocked: boolean
    } = $props()
    const shelf = $derived(shelfFor(char.chaId, chat))
    const ko = $derived(DBState.db.language === 'ko')
    const room = $derived(roomKey(char.chaId, chat.id))
    const notice = $derived($reviews.get(room))
    function review() {
        const at = chat.message.findIndex((m) => m?.chatId === notice?.id)
        announce(room)
        if (at >= 0) enterStory(chat, 'repair', at)
    }
    const offered = $derived(returning?.days)
    const available = $derived(
        !notice &&
            !$story &&
            !$settingsOpen &&
            !blocked &&
            !screenRest.resting &&
            !screenRest.browsing &&
            !chat.isStreaming &&
            !$returnToStory
    )
    $effect(() => {
        if (offered == null || !available) return
        const current = shelf
        if (
            untrack(
                () =>
                    current.data.dismissed &&
                    current.data.dismissed >= Math.max(current.progress.visitedAt || 0, current.mark.visited || 0)
            )
        )
            return
        const acknowledge = () => {
            if (document.hidden) return
            current.change({ dismissed: Date.now(), introduced: true })
            document.removeEventListener('visibilitychange', acknowledge)
        }
        if (!document.hidden) untrack(acknowledge)
        else document.addEventListener('visibilitychange', acknowledge)
        return () => document.removeEventListener('visibilitychange', acknowledge)
    })

    // The first view after import often lands at the very end. Require real
    // interaction. Count only complete visible paragraphs or mapped glyph ranges.
    $effect(() => {
        if (!viewport || !shelf?.ready || !(shelf.data.automatic ?? $prefs.remember)) return
        const scroller = viewport
        let timer: ReturnType<typeof setTimeout>
        function update() {
            clearTimeout(timer)
            timer = setTimeout(() => {
                if (document.hidden || $settingsOpen || $story || !scroller.isConnected || chat.isStreaming) return
                const rect = scroller.getBoundingClientRect()
                if (!rect.height) return
                const end = readEnd(chat, shelf.mark)
                const turns = visibleTurns(chat)
                const slices: ReadSlice[] = []
                const top = rect.top - 1,
                    bottom = rect.bottom + 1
                for (const index of turns) {
                    if (index <= end) continue
                    const target = scroller.querySelector<HTMLElement>('[data-chat-index="' + index + '"]')
                    if (!target) break
                    const root = target.querySelector<HTMLElement>('.chattext')
                    if (!root || root.querySelector('[data-rp-editor]')) break
                    const box = root.getBoundingClientRect()
                    if (box.height < 1 || box.bottom < top || box.top > bottom) break
                    const m = chat.message[index]
                    const parts = paragraphs(m.data)
                    if (!parts.length) break
                    const elements = blocks(root)
                    if (!elements.length && root.textContent?.trim()) elements.push(root)
                    const text = elements.map((el) => el.textContent)
                    for (let i = 0; i < elements.length; i++) {
                        const block = elements[i]
                        const bounds = block.getBoundingClientRect()
                        if (bounds.bottom <= top || bounds.top >= bottom) continue
                        const row = renderedIndex(parts, text, i)
                        const part = parts[row]
                        if (!part) continue
                        const range = visibleRange(block, part.text, top, bottom)
                        if (!range) continue
                        slices.push({
                            p: {
                                ...sourceKey(m),
                                ...part,
                                role: m.role,
                                at: index,
                                speaker: '',
                                paragraph: row + 1,
                                offset: 0,
                                line: hash64(part.text)
                            },
                            ...range,
                            last: row === parts.length - 1
                        })
                    }
                    if (box.bottom > bottom || !slices.at(-1)?.last) break
                }
                if (slices.length) shelf.read(slices)
            }, 750)
        }
        const page = (e: KeyboardEvent) => {
            if (
                ['ArrowDown', 'PageDown', ' '].includes(e.key) &&
                !(e.target as Element)?.closest?.('input,textarea,[contenteditable]')
            )
                update()
        }
        scroller.addEventListener('keydown', page)
        scroller.addEventListener('wheel', update, { passive: true })
        scroller.addEventListener('touchend', update, { passive: true })
        return () => {
            clearTimeout(timer)
            scroller.removeEventListener('keydown', page)
            scroller.removeEventListener('wheel', update)
            scroller.removeEventListener('touchend', update)
        }
    })
    function read(event: Event) {
        const { chatId, stamps } = (event as CustomEvent).detail
        if (chat?.id !== chatId || !Array.isArray(stamps) || !stamps.length) return
        const permit = permission(roomKey(char.chaId, chatId), 'wiki')
        if (!permit) return
        const room = chat,
            owner = char,
            book = shelf
        void import('src/ts/story/wikiService')
            .then((m) => m.automaticWiki(owner, room, book, stamps, permit))
            .catch(() => {})
    }
    $effect(() => {
        window.addEventListener('risupost:read', read)
        return () => window.removeEventListener('risupost:read', read)
    })
    // A keyed room can be torn down after its parent's live props already
    // point to a different room or to nothing. Never dereference them in cleanup.
    const opened = untrack(() => chat.id)
    $effect(() => {
        const book = shelf
        return () => book?.flush()
    })
    onDestroy(() => {
        if (get(returnToStory)?.chatId === opened) returnToStory.set(null)
    })
</script>

{#if notice && !$story && !$settingsOpen}
    <div class="return-banner" role="status">
        {#if notice.busy}
            <span>{notice.text}…</span>
            <button onclick={notice.stop}
                >{notice.before ? (ko ? '원문 바로 보기' : 'Show original') : ko ? '검사 중지' : 'Stop'}</button
            >
        {:else}
            <button onclick={review}>{notice.text}</button>
            <button aria-label={ko ? '닫기' : 'Dismiss'} onclick={() => announce(room)}><XIcon size={17} /></button>
        {/if}
    </div>
{:else if $returnToStory?.chatId === chat.id && !$story && !$settingsOpen}
    <div class="return-banner">
        <button onclick={returnFromSource}
            ><BookOpenIcon size={16} />{ko ? '이야기 도구로 돌아가기' : 'Back to story tools'}</button
        >
        <button aria-label={ko ? '닫기' : 'Close'} onclick={() => returnToStory.set(null)}><XIcon size={17} /></button>
    </div>
{:else if offered != null && available}
    <div class="return-banner recap-offer">
        <button
            onclick={() => {
                if (returning?.limit == null) close()
                enterStory(chat, 'brief')
            }}
        >
            <HistoryIcon size={16} />
            {offered
                ? ko
                    ? offered + '일 만에 돌아왔어요 · 지난 이야기'
                    : 'Catch up after ' + offered + ' days'
                : ko
                  ? '어디까지 읽으셨나요?'
                  : 'Set your read marker'}
        </button>
        {#if shelf.mark.cursor}<button
                onclick={() => {
                    close()
                    enterStory(chat, 'reader')
                }}><BookOpenIcon size={15} />{ko ? '이어 읽기' : 'Resume'}</button
            >{/if}
        <button aria-label={ko ? '닫기' : 'Close'} onclick={close}><XIcon size={17} /></button>
    </div>
{/if}

<style>
    .return-banner span {
        padding: 5px 10px;
        font-size: 13px;
    }
    .return-banner {
        flex: 0 0 auto;
        flex-wrap: wrap;
        justify-content: center;
        margin: 4px auto;
        width: fit-content;
        max-width: 95%;
        display: flex;
        align-items: center;
        background: var(--risu-theme-bgcolor);
        color: var(--risu-theme-textcolor);
        border: 1px solid color-mix(in srgb, var(--risu-theme-primary) 42%, transparent);
        border-radius: 14px;
        padding: 1px 3px;
    }
    button {
        display: flex;
        align-items: center;
        gap: 5px;
        cursor: pointer;
        border-radius: 12px;
        font-size: 13px;
        padding: 9px;
        word-break: keep-all;
        text-align: start;
        min-height: 38px;
    }
    :global(#app[data-rp-keyboard]) .recap-offer {
        display: none;
    }
    button:hover {
        background: color-mix(in srgb, var(--risu-theme-primary) 14%, transparent);
    }
    button :global(svg) {
        flex-shrink: 0;
    }
</style>
