<script lang="ts">
    import { onMount } from 'svelte'
    import type { Chat } from 'src/ts/storage/databaseTypes'
    import { lowSpecState } from 'src/ts/gui/lowSpec.svelte'
    import { combinedSettings } from 'src/ts/story/stageSettings'
    import type { ChatPixelSettings } from 'src/ts/story/pixelPreferences'
    import { chatSceneAt, type ReadingPoint } from 'src/ts/story/chatScenery'
    import { followScenes } from 'src/ts/story/chatScenePosition'
    import PixelStage from './PixelStage.svelte'

    let {
        chat,
        first,
        viewport,
        settings,
        ko,
        paused,
        start,
        end,
        staging
    }: {
        chat: Chat
        first: string
        viewport: HTMLElement
        settings: ChatPixelSettings
        ko: boolean
        paused: boolean
        start: number
        end: number
        staging: boolean
    } = $props()

    let reduced = $state(false)
    onMount(() => {
        const mq = matchMedia('(prefers-reduced-motion: reduce)')
        const sync = () => (reduced = mq.matches)
        sync()
        mq.addEventListener('change', sync)
        return () => mq.removeEventListener('change', sync)
    })
    const greeting = $derived({ role: 'char' as const, data: first })
    const mode = $derived(settings.mode)
    // Dimming and animation sliders only affect paint. Keep history lookups
    // independent so long, tag-free chats don't rescan on every slider tick.
    const enabled = $derived(settings.enabled)
    const fallback = $derived(settings.fallback)
    const fill = $derived(settings.fill)
    const config = $derived(
        combinedSettings({
            weather: settings.weather,
            scaleTime: settings.scaleTime,
            quality: lowSpecState.on ? 'economy' : settings.quality
        })
    )
    let point = $state.raw<ReadingPoint>()
    let followed = $state('')
    const code = $derived(mode === 'fixed' ? settings.fallback : followed)
    $effect(() => {
        const el = viewport
        if (!el || mode === 'fixed') return
        // Edits in the mounted window, a new greeting or completing a stream
        // may change the scene even without scrolling or a resize.
        void staging
        void chat.firstMessageDisabled
        const streaming = chat.isStreaming
        for (let i = start; i < end; i++) {
            if (streaming && i === chat.message.length - 1) continue
            const row = chat.message[i]
            if (!row) continue
            void row.data
            void row.role
            void row.disabled
            void row.isComment
        }
        let last: ReadingPoint
        return followScenes(el, chat, greeting, mode === 'auto', (next) => {
            if (next.turn === last?.turn && next.offset === last.offset) return
            last = next
            point = next
        })
    })
    $effect(() => {
        if (!point || mode === 'fixed') return
        let retired = false
        void chatSceneAt(chat, greeting, point, { enabled, mode, fill, fallback }, () => retired).then((value) => {
            if (!retired) followed = value
        })
        return () => {
            retired = true
        }
    })
</script>

{#if code}
    <div class="rp-chat-scene" aria-hidden="true" data-scene={code} style:--scene-dim={settings.dim / 100}>
        <PixelStage {ko} {code} {config} {paused} reduced={lowSpecState.on || reduced || !settings.motion} />
    </div>
{/if}

<style>
    .rp-chat-scene {
        position: absolute;
        inset: 0;
        z-index: -1;
        pointer-events: none;
        overflow: hidden;
        background: var(--rp-paper, var(--risu-theme-bgcolor));
    }
    .rp-chat-scene::after {
        content: '';
        position: absolute;
        inset: 0;
        background: rgb(0 0 0 / var(--scene-dim));
    }
    :global(.rp-thread):has(> .rp-chat-scene) {
        isolation: isolate;
    }
    /* One continuous scrim, including the gutters, spaces between turns
       and the area behind the composer. Never tint individual messages. */
    .rp-chat-scene ~ :global(div .nodeonly-standard),
    .rp-chat-scene ~ :global(div .nodeonly-standard :is(.risu-chat, .rp-turn-frame, .rp-turn, .rp-turn-body)) {
        background: transparent !important;
        box-shadow: none !important;
    }
    .rp-chat-scene ~ :global(div .nodeonly-standard .risu-chat),
    .rp-chat-scene ~ :global(div .default-chat-screen:not(.nodeonly-standard) .risu-chat > .text-textcolor) {
        --rp-ink: #f5f5f6;
        --rp-sub: #d5d5db;
        text-shadow: 0 1px 3px #000c;
    }
    .rp-chat-scene ~ :global(div .nodeonly-standard :is(.rp-turn, .rp-turn-head, .rp-turn-head > span, .rp-turn-foot)) {
        color: var(--rp-ink) !important;
    }
    .rp-chat-scene ~ :global(div .nodeonly-standard .rp-turn-foot .text-textcolor2) {
        color: var(--rp-sub);
    }
    .rp-chat-scene ~ :global(div .nodeonly-standard .chattext),
    .rp-chat-scene ~ :global(div .default-chat-screen:not(.nodeonly-standard) .risu-chat .chattext.prose-invert) {
        color: #f2f2f5;
        --tw-prose-headings: white;
        --tw-prose-body: #f2f2f5;
        --tw-prose-links: #acd4ff;
    }
    .rp-chat-scene ~ :global(div .nodeonly-standard .chattext p) {
        color: color-mix(in srgb, var(--FontColorStandard) 12%, white);
    }
    .rp-chat-scene ~ :global(div .nodeonly-standard .chattext:not(.prose-invert)) {
        --FontColorStandard: #f2f2f5;
        --FontColorBold: #fff;
        --FontColorItalic: #dddbe6;
        --FontColorItalicBold: #fcfcff;
        --FontColorQuote1: #ffca8b;
        --FontColorQuote2: #a7d5ff;
    }
</style>
