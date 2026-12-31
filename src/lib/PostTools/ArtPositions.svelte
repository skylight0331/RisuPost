<script lang="ts">
    import { RotateCcwIcon, MoveIcon, ScanLineIcon } from '@lucide/svelte'
    import { safeCenter } from 'src/ts/postTools/artForms'
    import type { CastMember } from 'src/ts/postTools/artCast'
    import type { ArtBeat, Placement } from 'src/ts/postTools/artBoard'

    let {
        beat = $bindable(),
        cards,
        ko,
        precise,
        disabled,
        coordsMode = 'auto',
        onToggleCoords,
        select
    }: {
        beat: ArtBeat
        cards: CastMember[]
        ko: boolean
        precise: boolean
        disabled: boolean
        coordsMode?: 'auto' | 'fixed'
        onToggleCoords?: () => void
        select: (id: string) => void
    } = $props()
    const t = (k: string, en: string) => (ko ? k : en)
    let board = $state<HTMLDivElement>()
    let moving = $state('')
    const actor = (p: Placement) => cards.find((a) => a.id === p.id)
    const tag = (p: Placement, i: number) => actor(p)?.name || p.guest?.name || t('인물 ', 'Actor ') + (i + 1)
    const at = (p: Placement, i: number) =>
        p.center ?? {
            x: { left: 0.2, center: 0.5, right: 0.8 }[actor(p)?.position] ?? (i + 1) / (beat.people.length + 1),
            y: 0.5
        }
    function start(e: PointerEvent, p: Placement) {
        if (disabled || e.button !== 0) return
        moving = p.id
        ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    }
    function move(e: PointerEvent, p: Placement) {
        if (!board || disabled || moving !== p.id || !(e.currentTarget as HTMLElement).hasPointerCapture(e.pointerId))
            return
        const box = board.getBoundingClientRect()
        const limit = (n: number) => Math.max(0.02, Math.min(0.98, n))
        p.center = safeCenter({
            x: limit((e.clientX - box.left) / box.width),
            y: limit((e.clientY - box.top) / box.height)
        })
    }
    function key(e: KeyboardEvent, p: Placement, i: number) {
        if (disabled || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        const pt = at(p, i)
        const d = e.shiftKey ? 0.1 : 0.02
        const x = pt.x + (e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0)
        const y = pt.y + (e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0)
        p.center = safeCenter({ x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) })
    }
</script>

<section class="layout-board">
    <div class="line spread">
        <strong><MoveIcon size={14} />{t('인물 배치', 'Blocking')}</strong>
        <div class="line">
            {#if precise && onToggleCoords}
                <button
                    class="ghost"
                    type="button"
                    {disabled}
                    aria-pressed={coordsMode === 'fixed'}
                    onclick={onToggleCoords}
                >
                    {coordsMode === 'fixed' ? t('지정 좌표 사용 중', 'Fixed coords') : t('AI 자동 배치', "AI's Choice")}
                </button>
            {/if}
            <button
                class="ghost"
                disabled={disabled || !beat.people.some((p) => p.center)}
                onclick={() => beat.people.forEach((p) => delete p.center)}
                ><RotateCcwIcon size={12} />{t('배치 초기화', 'Reset')}</button
            >
        </div>
    </div>
    <div class="field">
        <div class="board" bind:this={board} data-shape={beat.shape ?? 'default'}>
            <i class="cross"></i>
            {#if !beat.people.length}
                <span class="vacant"><ScanLineIcon size={20} />{t('배경 · 소품', 'Scenery & props')}</span>
            {/if}
            {#each beat.people as p, i (p.id)}
                {@const point = at(p, i)}
                <button
                    class="mark"
                    class:moving={moving === p.id}
                    style:left={point.x * 100 + '%'}
                    style:top={point.y * 100 + '%'}
                    aria-label={tag(p, i) + t(' 위치', ' position')}
                    title={tag(p, i) + ' · ' + Math.round(point.x * 100) + '%, ' + Math.round(point.y * 100) + '%'}
                    {disabled}
                    onpointerdown={(e) => start(e, p)}
                    onpointermove={(e) => move(e, p)}
                    onlostpointercapture={() => (moving = '')}
                    onkeydown={(e) => key(e, p, i)}
                    onclick={() => select(p.id)}
                >
                    <svg viewBox="0 0 40 48" aria-hidden="true" width="34" height="42"
                        ><ellipse cx="20" cy="13" rx="10.5" ry="12" /><path
                            d="M2 44C2 34 10 28 20 28S38 34 38 44L37 46H3Z"
                        /></svg
                    >
                    <span class:at-bottom={point.y > 0.76}>{tag(p, i)}</span>
                </button>
            {/each}
        </div>
    </div>
    <small
        >{precise
            ? coordsMode === 'fixed'
                ? t(
                      '끌거나 방향키로 위치를 옮겨요. 지정한 인물별 좌표를 그대로 보내요.',
                      'Drag or use arrow keys. Fixed subject coordinates are sent.'
                  )
                : t(
                      '현재 AI 자동 배치(권장) 모드예요. 좌표를 강제하려면 위의 버튼을 눌러 지정 좌표로 전환하세요.',
                      "AI's Choice mode is active. Switch to Fixed coords above to enforce custom coordinates."
                  )
            : t(
                  '가로 위치를 왼쪽·가운데·오른쪽으로 묘사해요.',
                  'Horizontal positions are converted to left, center and right.'
              )}</small
    >
</section>

<style>
    .layout-board {
        min-width: 0;
    }
    strong {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 13px;
        font-weight: 600;
    }
    .layout-board button.ghost {
        font-size: 12px;
        min-height: 28px;
    }
    .field {
        display: grid;
        place-items: center;
        padding: 10px 12px;
        background: var(--base);
        border-radius: 10px;
    }
    .board {
        position: relative;
        width: min(100%, 330px);
        aspect-ratio: 1.6;
        isolation: isolate;
        border-radius: 5px;
        box-shadow: 0 0 0 1px var(--edge);
        background-color: var(--art-paper);
        background-image:
            linear-gradient(to right, var(--edge) 1px, transparent 1px),
            linear-gradient(var(--edge) 1px, transparent 1px);
        background-size: 33.3333% 33.3333%;
        overflow: hidden;
        display: grid;
        place-items: center;
    }
    .board[data-shape='portrait'] {
        aspect-ratio: 13/19;
        width: min(100%, 158px);
    }
    .board[data-shape='square'] {
        aspect-ratio: 1;
        width: min(100%, 215px);
    }
    .cross {
        position: absolute;
        inset: 4%;
        border: 1px dashed var(--edge);
        pointer-events: none;
    }
    .vacant {
        display: grid;
        place-items: center;
        align-content: center;
        gap: 6px;
        color: var(--soft);
        font-size: 12px;
    }
    .board button.mark {
        width: 39px;
        height: 42px;
        padding: 0;
        min-width: 0;
        min-height: 0;
        position: absolute;
        transform: translate(-50%, -50%);
        border: 0;
        background: transparent;
        touch-action: none;
        cursor: grab;
        user-select: none;
    }
    .mark svg {
        fill: color-mix(in srgb, var(--accent) 68%, var(--ink));
        stroke: var(--ink);
        stroke-width: 1;
        filter: drop-shadow(0 2px 3px #0003);
    }
    .mark:nth-of-type(even) svg {
        fill: var(--soft);
    }
    .board .mark.moving {
        z-index: 3;
        cursor: grabbing;
    }
    .mark span {
        position: absolute;
        top: 100%;
        left: 50%;
        transform: translateX(-50%);
        padding: 2px 6px;
        font-size: 11px;
        background: var(--surface);
        color: var(--ink);
        pointer-events: none;
        max-width: 90px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        border-radius: 5px;
    }
    .mark span.at-bottom {
        top: auto;
        bottom: 100%;
    }
    small {
        display: block;
        color: var(--soft);
        font-size: 11px;
        padding-top: 5px;
    }
</style>
