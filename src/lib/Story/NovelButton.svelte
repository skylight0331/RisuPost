<script lang="ts">
    import { ClapperboardIcon, BookMarkedIcon } from '@lucide/svelte'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import { enterStory, resumeNovel } from 'src/ts/story/navigation'
    import { prefs } from 'src/ts/story/preferences'
    import { sameSource, hasProse, visibleTurns } from 'src/ts/story/passages'
    import { shelfFor } from 'src/ts/story/library.svelte'

    let {
        chat,
        cha,
        at,
        ko,
        long,
        top = false
    }: { chat: Chat; cha: string; at: number; ko: boolean; long: boolean; top?: boolean } = $props()
    const item = $derived(chat?.message?.[at])
    const shelf = $derived($prefs.vnResume ? shelfFor(cha, chat) : null)
    const saved = $derived(
        shelf?.ready && (shelf.data.automatic ?? $prefs.remember)
            ? shelf.vnPositions?.find((r) => r.id === item?.chatId && sameSource(r, item))
            : undefined
    )
    const visible = $derived($prefs.vnChatButton && item?.role === 'char' && (top ? $prefs.vnTop : !$prefs.vnTop || long) && hasProse(item))
    const title = $derived(ko ? '이 답변을 비주얼노벨로 읽기' : 'Read this reply as a visual novel')
    function open(e: MouseEvent, resume = false) {
        e.stopPropagation()
        if (!visibleTurns(chat, at).includes(at)) return
        if (resume && saved && sameSource(saved, item)) resumeNovel(chat, saved)
        else enterStory(chat, 'vn', at)
    }
</script>

{#if visible}
    <div class="vn-shortcuts" class:top>
        <button type="button" aria-label={title} {title} onclick={open}>
            <ClapperboardIcon size={14} /> VN
        </button>
        {#if saved}
            <button
                type="button"
                aria-label={ko ? '비주얼노벨 보던 곳부터' : 'Resume visual novel'}
                onclick={(e) => open(e, true)}
            >
                <BookMarkedIcon size={13} />{ko ? '보던 곳부터' : 'Resume'} · ¶{saved.paragraph}
            </button>
        {/if}
    </div>
{/if}

<style>
    :global(.rp-msg-story-bar) {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        margin-block: 10px 2px;
    }
    :global(.rp-msg-story-bar:empty) {
        display: none;
    }
    .vn-shortcuts {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        margin-block: 10px 2px;
    }
    :global(.rp-msg-story-bar) .vn-shortcuts {
        margin-block: 0;
    }
    .vn-shortcuts.top {
        margin-block: 1px 10px;
    }
    :global(.rp-turn-head) .vn-shortcuts.top {
        margin-block: 0;
        margin-inline-start: auto;
        justify-content: flex-end;
    }
    .vn-shortcuts button {
        border-radius: 7px;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: color-mix(in srgb, currentColor 5%, transparent);
        color: inherit;
        font-size: 12px;
        font-weight: 650;
        min-height: 29px;
        line-height: 1.3;
        padding: 4px 9px;
        border: 1px solid color-mix(in srgb, currentColor 11%, transparent);
        cursor: pointer;
    }
    .vn-shortcuts button:is(:hover, :focus-visible) {
        background: color-mix(in srgb, currentColor 13%, transparent);
    }
    @media (pointer: coarse) {
        .vn-shortcuts button {
            min-height: 36px;
        }
    }
    @media print {
        .vn-shortcuts {
            display: none;
        }
    }
</style>
