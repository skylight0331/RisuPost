<script lang="ts">
    import {
        ChevronLeftIcon,
        ChevronRightIcon,
        ImageIcon,
        Maximize2Icon,
        Minimize2Icon,
        BookOpenIcon
    } from '@lucide/svelte'
    import { untrack } from 'svelte'
    import type { AlbumShot } from 'src/ts/story/stageAlbum'
    import StageImage from './StageImage.svelte'

    let {
        items,
        ko,
        jump,
        current,
        expand = $bindable(false)
    }: {
        items: AlbumShot[]
        ko: boolean
        jump: (entry: AlbumShot) => void
        current: string
        expand?: boolean
    } = $props()
    const t = (a: string, b: string) => (ko ? a : b)
    let pick = $state(untrack(() => current))
    let from = $state(0)
    let rail = $state<HTMLDivElement>()
    const selection = $derived(
        Math.max(
            0,
            items.findIndex((item) => item.key === pick)
        )
    )
    const photo = $derived(items[selection])
    const start = $derived(Math.min(Math.max(selection - 6, 0), Math.max(0, items.length - 13)))
    const labels = $derived({
        maid: 'Asset Maid',
        illust: 'S2D.Illust',
        inline: t('첨부 그림', 'Attached image'),
        stage: t('장면 그림', 'Scene art'),
        native: t('내장 삽화', 'Illustration')
    })
    function change(next: number) {
        if (!items[next]) return
        pick = items[next].key
    }
    function hotkey(e: KeyboardEvent) {
        if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey || !items.length) return
        if (e.key === 'ArrowLeft') change(selection - 1)
        else if (e.key === 'ArrowRight') change(selection + 1)
        else if (e.key === 'Home') change(0)
        else if (e.key === 'End') change(items.length - 1)
        else return
        e.preventDefault()
        e.stopPropagation()
    }
    $effect(() => {
        const el = rail,
            index = selection
        if (!el) return
        const frame = requestAnimationFrame(() => {
            const chosen = el.querySelector<HTMLElement>('[data-index="' + index + '"]')
            if (chosen) el.scrollLeft = chosen.offsetLeft - (el.clientWidth - chosen.clientWidth) / 2
        })
        return () => cancelAnimationFrame(frame)
    })
    let startY = 0
    function down(e: PointerEvent) {
        if (!e.isPrimary) return
        from = e.clientX
        startY = e.clientY
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    }
    function up(e: PointerEvent) {
        if (!e.isPrimary) return
        const dx = e.clientX - from,
            dy = e.clientY - startY
        if (Math.abs(dx) > 40 && Math.abs(dy) < Math.abs(dx) * 0.7) change(selection - Math.sign(dx))
        else if (Math.abs(dx) < 8 && Math.abs(dy) < 8) expand = !expand
    }
</script>

<svelte:window onkeydown={hotkey} />
{#if photo}
    <div class="album" class:expand>
        <div class="viewer">
            <button
                class="hero"
                aria-label={expand ? t('작게 보기', 'Reduce') : t('크게 보기', 'Enlarge')}
                aria-expanded={expand}
                onpointerdown={down}
                onpointerup={up}
                onclick={(e) => {
                    if (!e.detail) expand = !expand
                }}
            >
                <StageImage image={photo.image} name="" {ko} fit />
                <span class="magnify"
                    >{#if expand}<Minimize2Icon size={16} />{:else}<Maximize2Icon size={16} />{/if}</span
                >
            </button>
            {#if items.length > 1}
                <button
                    class="turn prev"
                    aria-label={t('이전 그림', 'Previous image')}
                    onclick={() => change(selection - 1)}
                    disabled={!selection}><ChevronLeftIcon size={22} /></button
                >
                <button
                    class="turn next"
                    aria-label={t('다음 그림', 'Next image')}
                    onclick={() => change(selection + 1)}
                    disabled={selection >= items.length - 1}><ChevronRightIcon size={22} /></button
                >
            {/if}
        </div>
        {#if !expand}
            <div class="details" aria-live="polite" aria-atomic="true">
                <div class="legend">
                    <span>{labels[photo.source]}</span><span
                        >#{photo.row.line.at + 1} · ¶{photo.row.line.paragraph}</span
                    >
                    <span class="count">{selection + 1} / {items.length}</span>
                </div>
                <p>
                    {#if photo.name}<b>{photo.name}</b>{/if}{photo.caption}
                </p>
            </div>
            {#if items.length > 1}
                <div class="rail" bind:this={rail}>
                    {#each items.slice(start, start + 13) as shot, n (shot.key)}
                        <button
                            class="film"
                            data-index={start + n}
                            aria-pressed={start + n === selection}
                            aria-label={t('그림 ', 'Image ') + (start + n + 1)}
                            onclick={() => change(start + n)}
                        >
                            <StageImage image={shot.image} {ko} name="" compact />
                        </button>
                    {/each}
                </div>
            {/if}
            <footer>
                <small>{t('여기까지 나온 그림만 보여요.', 'Images through your current line.')}</small>
                <button class="st-primary" onclick={() => jump(photo)}
                    ><BookOpenIcon size={16} />{t('이 장면으로', 'Go to scene')}</button
                >
            </footer>
        {/if}
    </div>
{:else}
    <div class="st-message">
        <ImageIcon size={30} />
        <p>{t('지금까지 읽은 장면에 삽화가 없어요.', 'No illustrations up to this line.')}</p>
        <small
            >{t(
                '채팅에 붙인 삽화와 S2D.Illust, Asset Maid의 그림을 모아 볼 수 있어요.',
                'See attached illustrations and saved S2D.Illust or Asset Maid images here.'
            )}</small
        >
    </div>
{/if}

<style>
    .album {
        display: flex;
        flex-direction: column;
        min-height: 0;
        flex: 1;
        gap: 13px;
        padding: 16px 22px 18px;
        overflow: auto;
        overscroll-behavior: contain;
    }
    .viewer {
        position: relative;
        isolation: isolate;
        flex: 1;
        min-height: 118px;
        background: #090b10;
        border-radius: 14px;
        overflow: hidden;
    }
    .album .hero {
        display: block;
        touch-action: pan-y pinch-zoom;
        border: 0;
        position: absolute;
        inset: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: transparent;
        user-select: none;
    }
    .hero :global(.image) {
        pointer-events: none;
    }
    .album .turn,
    .magnify {
        position: absolute;
        display: grid;
        place-items: center;
        width: 39px;
        height: 39px;
        min-height: 0;
        padding: 0;
        border-radius: 50%;
        background: #10111ac4;
        color: white;
        border: 1px solid #ffffff25;
    }
    .turn {
        top: 50%;
        transform: translateY(-50%);
    }
    .turn:disabled {
        visibility: hidden;
    }
    .turn:hover {
        background: #0b0d14;
    }
    .prev {
        left: 10px;
    }
    .next {
        right: 10px;
    }
    .magnify {
        top: 10px;
        right: 10px;
        width: 33px;
        height: 33px;
    }
    .expand {
        padding: 0;
    }
    .expand .viewer {
        border-radius: 0;
    }
    .details {
        display: grid;
        gap: 7px;
    }
    .legend,
    footer,
    .rail {
        display: flex;
        gap: 10px;
        align-items: center;
    }
    .legend {
        color: var(--st-muted);
        font-size: 12px;
        line-height: 1.4;
    }
    .count {
        margin-left: auto;
        font-variant-numeric: tabular-nums;
    }
    .legend span:first-child {
        background: var(--st-tint);
        color: var(--st-tone);
        border-radius: 5px;
        font-size: 11px;
        font-weight: 650;
        padding: 3px 7px;
    }
    .details p {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        line-clamp: 2;
        overflow: hidden;
        overflow-wrap: anywhere;
        font-size: 15px;
        line-height: 1.62;
    }
    .details b {
        margin-right: 8px;
    }
    .rail {
        position: relative;
        overflow-x: auto;
        gap: 6px;
        scrollbar-width: none;
        flex-shrink: 0;
        overscroll-behavior-x: contain;
    }
    .album .film {
        width: clamp(64px, 11vw, 86px);
        height: 54px;
        flex: none;
        padding: 2px;
        border: 2px solid transparent;
        background: transparent;
    }
    .film :global(.image) {
        border-radius: 6px;
        background: var(--st-raise);
    }
    .album .film[aria-pressed='true'] {
        border-color: var(--st-accent);
    }
    .album .film[aria-pressed='false']:not(:hover) {
        opacity: 0.73;
    }
    footer {
        justify-content: space-between;
    }
    footer small {
        font-size: 12px;
        color: var(--st-muted);
        text-wrap: balance;
    }
    footer button {
        flex-shrink: 0;
    }
    @media (max-width: 560px) {
        .album:not(.expand) {
            padding: 12px 14px 15px;
            gap: 10px;
        }
        .legend {
            gap: 7px;
        }
    }
    @media (max-height: 490px) and (min-width: 600px) {
        .album:not(.expand) {
            display: grid;
            grid-template-columns: minmax(0, 1fr) minmax(0, 43%);
            grid-template-rows: 1fr auto auto;
        }
        .album:not(.expand) .viewer {
            grid-row: 1/-1;
        }
        .details {
            align-content: center;
        }
        footer {
            grid-column: 2;
        }
    }
</style>
