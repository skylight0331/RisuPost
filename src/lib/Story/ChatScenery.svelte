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
    // Dimming, blur and animation sliders only affect paint. Keep history lookups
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

    /** Mount the pixel backdrop full-bleed onto `.rp-chat-shell` so it completely
     * covers custom/bot background HTML & side gutters (classicMaxWidth, waifu, NewUI). */
    function coverShell(node: HTMLElement) {
        const thread = node.closest<HTMLElement>('.rp-thread')
        const shell = node.closest<HTMLElement>('.rp-chat-shell')
        if (thread) thread.dataset.rpPixelScene = '1'
        if (shell) {
            shell.dataset.rpPixelScene = '1'
            shell.prepend(node)
        }
        return {
            destroy() {
                if (thread) delete thread.dataset.rpPixelScene
                if (shell) delete shell.dataset.rpPixelScene
                node.remove()
            }
        }
    }
</script>

{#if code}
    <div
        use:coverShell
        class="rp-chat-scene"
        aria-hidden="true"
        data-scene={code}
        style:--scene-dim={settings.dim / 100}
        style:--scene-blur={(settings.blur ?? 0) + 'px'}
    >
        <div class="rp-chat-scene-canvas" class:blurred={(settings.blur ?? 0) > 0}>
            <PixelStage {ko} {code} {config} {paused} reduced={lowSpecState.on || reduced || !settings.motion} />
        </div>
    </div>
{/if}

<style>
    .rp-chat-scene {
        position: absolute;
        inset: 0;
        z-index: 0;
        pointer-events: none;
        overflow: hidden;
        background: #0c0d14;
    }
    .rp-chat-scene-canvas {
        position: absolute;
        inset: 0;
        contain: layout style paint;
    }
    .rp-chat-scene-canvas.blurred {
        inset: calc(var(--scene-blur, 0px) * -2);
        filter: blur(var(--scene-blur, 0px));
    }
    .rp-chat-scene::after {
        content: '';
        position: absolute;
        inset: 0;
        background:
            radial-gradient(ellipse at center, transparent 42%, rgb(4 6 12 / 0.36) 100%),
            rgb(0 0 0 / var(--scene-dim));
        transition: background-color 0.35s ease;
    }
    :global(.rp-thread[data-rp-pixel-scene='1']) {
        isolation: isolate;
        background: transparent !important;
        backdrop-filter: none !important;
    }
    /* One continuous scrim, including the gutters, spaces between turns
       and the area behind the composer. Never tint individual messages. */
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.nodeonly-standard),
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.nodeonly-standard :is(.risu-chat, .rp-turn-frame, .rp-turn, .rp-turn-body)) {
        background: transparent !important;
        box-shadow: none !important;
    }
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.risu-chat),
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.risu-chat > .text-textcolor) {
        --rp-ink: #f5f5f7;
        --rp-sub: #d7d9e2;
        --risu-theme-textcolor: #f5f5f7;
        --risu-theme-textcolor2: #cfd3df;
        color: #f5f5f7;
        text-shadow: 0 1px 3px #000c;
    }
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(:is(.rp-turn, .rp-turn-head, .rp-turn-head > span, .rp-turn-foot)) {
        color: #f5f5f7 !important;
    }
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.rp-turn-foot .text-textcolor2),
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.risu-chat .text-textcolor2) {
        color: #d7d9e2 !important;
    }
    /* Keep VN, Resume (보던 곳부터), Illustration (🖼️+) and turn action buttons clearly readable on all themes */
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.vn-shortcuts button) {
        color: #f4f6fb !important;
        background: rgb(14 16 26 / 0.64) !important;
        border-color: rgb(255 255 255 / 0.24) !important;
        text-shadow: 0 1px 2px #000c;
    }
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.vn-shortcuts button:is(:hover, :focus-visible)) {
        background: rgb(30 34 52 / 0.82) !important;
        border-color: rgb(255 255 255 / 0.42) !important;
    }
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.post-art-actions),
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.post-art-actions button),
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.risu-chat button.button-icon-illustration) {
        color: #f0f2f8 !important;
        text-shadow: 0 1px 2px #000c;
    }
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.post-art-actions button.button-icon-illustration) {
        background: rgb(14 16 26 / 0.64);
        border: 1px solid rgb(255 255 255 / 0.24);
        min-height: 29px;
        min-width: 29px;
        padding: 4px 7px;
        border-radius: 7px;
    }
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.post-art-actions button.button-icon-illustration:hover) {
        background: rgb(30 34 52 / 0.82);
        border-color: rgb(255 255 255 / 0.42);
    }
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.chattext) {
        color: #f2f2f5;
        --tw-prose-headings: #ffffff;
        --tw-prose-body: #f2f2f5;
        --tw-prose-bold: #ffffff;
        --tw-prose-links: #acd4ff;
    }
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.chattext > p) {
        color: color-mix(in srgb, var(--FontColorStandard, #ffffff) 12%, white);
    }
    :global(.rp-thread[data-rp-pixel-scene='1']) :global(.chattext:not(.prose-invert)) {
        --FontColorStandard: #f2f2f5;
        --FontColorBold: #fff;
        --FontColorItalic: #dddbe6;
        --FontColorItalicBold: #fcfcff;
        --FontColorQuote1: #ffca8b;
        --FontColorQuote2: #a7d5ff;
    }
</style>
