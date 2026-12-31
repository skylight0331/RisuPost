<script lang="ts">
    import { BrushIcon, EraserIcon, Undo2Icon, Redo2Icon } from '@lucide/svelte'
    import type { CastBook } from 'src/ts/story/playbook.svelte'
    import type { MarkStroke } from 'src/ts/story/stageSettings'
    import { bounded, maskId, type Matte } from 'src/ts/story/matte'
    import PortraitArt from './PortraitArt.svelte'
    let { ko, book, asset, name, opt }: { ko: boolean; book: CastBook; asset: string; name: string; opt: Matte } =
        $props()
    const t = (a: string, b: string) => (ko ? a : b)
    const key = $derived(maskId(asset))
    const strokes = $derived(book.data.masks?.[key] ?? [])
    let aspect = $state(0.72)
    let size = $state(6)
    let restore = $state(false)
    let live = $state.raw<MarkStroke>()
    let future = $state.raw<MarkStroke[][]>([])
    let restorePoint = $state.raw<MarkStroke[]>()
    let surface = $state<HTMLButtonElement>()
    let pointer: number
    function point(e: PointerEvent) {
        const rect = surface.getBoundingClientRect()
        const u = bounded((e.clientX - rect.left) / rect.width, 0, 1)
        const v = bounded((e.clientY - rect.top) / rect.height, 0, 1)
        return [Math.round(u * 10000) / 10000, Math.round(v * 10000) / 10000]
    }
    function start(e: PointerEvent) {
        if (!e.isPrimary || e.button !== 0 || !surface || strokes.length >= 180) return
        e.preventDefault()
        pointer = e.pointerId
        surface.setPointerCapture(pointer)
        live = { restore, size: size / 100, xy: point(e) }
    }
    function draw(e: PointerEvent) {
        if (!live || e.pointerId !== pointer || live.xy.length > 2000) return
        const pt = point(e)
        if (Math.hypot(pt[0] - live.xy.at(-2), pt[1] - live.xy.at(-1)) < 0.002) return
        live = { ...live, xy: [...live.xy, ...pt] }
    }
    function finish(e: PointerEvent) {
        if (!live || e.pointerId !== pointer) return
        draw(e)
        book.mask(key, [...strokes, live])
        live = undefined
        future = []
        restorePoint = undefined
    }
    function back() {
        future = [...future, strokes]
        book.mask(key, restorePoint ?? strokes.slice(0, -1))
        restorePoint = undefined
    }
    function redo() {
        book.mask(key, future.at(-1))
        future = future.slice(0, -1)
    }
</script>

<div class="editor">
    <button
        bind:this={surface}
        class="paper"
        aria-label={t('지울 부분이나 복원할 부분을 칠하세요', 'Brush the area to erase or restore')}
        style:aspect-ratio={aspect}
        style:width={'min(100%, ' + aspect * 305 + 'px)'}
        onpointerdown={start}
        onpointermove={draw}
        onpointerup={finish}
        onpointercancel={() => (live = undefined)}
    >
        <PortraitArt {asset} {opt} {strokes} {name} report={(w) => (aspect = w)} />
        {#if live}
            <svg viewBox={'0 0 ' + aspect * 100 + ' 100'} aria-hidden="true">
                <polyline
                    fill="none"
                    stroke={restore ? '#5fcbffb8' : '#e65279b8'}
                    stroke-width={Math.min(1, aspect) * size}
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    points={Array.from(
                        { length: live.xy.length / 2 },
                        (_, n) => live.xy[n * 2] * aspect * 100 + ',' + live.xy[n * 2 + 1] * 100
                    ).join(' ')}
                />
            </svg>
        {/if}
    </button>
    <div class="st-row">
        <button aria-pressed={!restore} onclick={() => (restore = false)}
            ><EraserIcon size={16} />{t('지우기', 'Erase')}</button
        >
        <button aria-pressed={restore} onclick={() => (restore = true)}
            ><BrushIcon size={16} />{t('복원', 'Restore')}</button
        >
        <button
            class="st-icon"
            aria-label={t('브러시 되돌리기', 'Undo brush')}
            disabled={!restorePoint && !strokes.length}
            onclick={back}><Undo2Icon size={16} /></button
        >
        <button
            class="st-icon"
            aria-label={t('브러시 다시 실행', 'Redo brush')}
            disabled={!future.length}
            onclick={redo}><Redo2Icon size={16} /></button
        >
    </div>
    <label class="vn-field"
        >{t('붓 크기', 'Brush size')} <input type="range" min="1" max="32" bind:value={size} /><output>{size}%</output
        ></label
    >
    <button
        disabled={!strokes.length}
        onclick={() => {
            restorePoint = strokes
            future = []
            book.mask(key, [])
        }}>{t('이 그림의 붓질 지우기', 'Clear brush edits')} · {strokes.length}/180</button
    >
    <small
        >{t(
            '표정마다 따로 저장해요. 캐릭터 원본 파일은 그대로 남아요.',
            'Brush strokes are kept per asset. Original files stay intact.'
        )}</small
    >
</div>

<style>
    .editor {
        display: grid;
        gap: 10px;
    }
    .editor button.paper {
        position: relative;
        justify-self: center;
        display: block;
        isolation: isolate;
        margin: 0;
        cursor: crosshair;
        min-height: 0;
        overflow: hidden;
        padding: 0;
        border: 0;
        border-radius: 8px;
        touch-action: none;
        background: repeating-conic-gradient(#5c616b 0% 25%, #44454f 0% 50%) 0 0 /18px 18px;
    }
    .paper svg {
        position: absolute;
        inset: 0;
        height: 100%;
        width: 100%;
        pointer-events: none;
    }
    .editor .st-row {
        gap: 6px;
    }
    output {
        font-variant-numeric: tabular-nums;
    }
    input {
        min-width: 0;
        flex: 1;
    }
</style>
