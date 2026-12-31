<script lang="ts">
    import { onMount, untrack } from 'svelte'
    import { v4 } from 'uuid'
    import { CheckIcon, RotateCcwIcon } from '@lucide/svelte'
    import { getInlayAssetBlob, setInlayAsset } from 'src/ts/process/files/inlays'
    import { artId } from 'src/ts/postTools/illustrations'
    import {
        cropPixels,
        cropRatio,
        readCrop,
        reshape,
        slicedImage,
        whole,
        type ArtCrop,
        type CropHandle
    } from 'src/ts/postTools/artCrop'
    import type { StoredReference } from 'src/ts/postTools/artReference'

    let {
        item,
        ko,
        apply,
        close
    }: {
        item: StoredReference
        ko: boolean
        apply: (patch: Partial<StoredReference>) => void
        close: () => void
    } = $props()
    const t = (k: string, en: string) => (ko ? k : en)
    const source = untrack(() => (artId(item.sourceRef) ? item.sourceRef : item.ref))
    let region = $state(untrack(() => readCrop(item.crop) ?? { ...whole }))
    let url = $state('')
    let width = $state(0),
        height = $state(0)
    let error = $state(''),
        busy = $state(false)
    let photo = $state<HTMLImageElement>()
    const handles = $derived([
        ['move', t('잘라낼 영역 이동', 'Move crop')],
        ['tl', t('왼쪽 위', 'Top left')],
        ['tr', t('오른쪽 위', 'Top right')],
        ['bl', t('왼쪽 아래', 'Bottom left')],
        ['br', t('오른쪽 아래', 'Bottom right')]
    ] as const)
    const pixels = $derived(cropPixels(region, width, height))
    const full = $derived(pixels && pixels.w === width && pixels.h === height)
    let drag: { id: number; rect: ArtCrop; handle: CropHandle; x: number; y: number; box: DOMRect }
    const ctrl = new AbortController()
    const { signal } = ctrl

    onMount(() => {
        getInlayAssetBlob(artId(source))
            .then((asset) => {
                if (signal.aborted) return
                if (!asset || asset.type !== 'image' || asset.data.size > 32 * 1024 * 1024) throw Error()
                url = URL.createObjectURL(asset.data)
            })
            .catch(() => (error = t('원본을 불러올 수 없어요.', 'Original unavailable.')))
        return () => {
            ctrl.abort()
            if (url) URL.revokeObjectURL(url)
        }
    })
    function start(e: PointerEvent, handle: CropHandle) {
        if (!photo || busy || e.button || !e.isPrimary) return
        const button = e.currentTarget as HTMLElement
        button.setPointerCapture(e.pointerId)
        drag = {
            id: e.pointerId,
            rect: { ...region },
            handle,
            x: e.clientX,
            y: e.clientY,
            box: photo.getBoundingClientRect()
        }
    }
    function move(e: PointerEvent) {
        if (!drag || busy || e.pointerId !== drag.id || !(e.currentTarget as HTMLElement).hasPointerCapture(drag.id))
            return
        region = reshape(
            drag.rect,
            drag.handle,
            (e.clientX - drag.x) / drag.box.width,
            (e.clientY - drag.y) / drag.box.height
        )
    }
    function key(e: KeyboardEvent, handle: CropHandle) {
        if (busy || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
        e.preventDefault()
        e.stopPropagation()
        const d = e.shiftKey ? 0.1 : 0.01
        region = reshape(
            region,
            handle,
            e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0,
            e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0
        )
    }
    async function save() {
        if (busy || !pixels || !photo || signal.aborted) return
        if (full) {
            apply({ ref: source, sourceRef: undefined, crop: undefined })
            return
        }
        busy = true
        error = ''
        try {
            const box = { ...region }
            const image = await slicedImage(photo, box)
            signal.throwIfAborted()
            const id = v4()
            await setInlayAsset(id, {
                ...image,
                type: 'image',
                name: (item.title || t('인물 참조', 'Character reference')).slice(0, 70) + t(' · 자른 영역', ' · crop')
            })
            signal.throwIfAborted()
            apply({ ref: '{{inlay::' + id + '}}', sourceRef: source, crop: box })
        } catch {
            if (!signal.aborted) error = t('자른 그림을 저장하지 못했어요.', 'Unable to save this crop.')
        } finally {
            busy = false
        }
    }
</script>

<section class="crop-editor compact-flow">
    <div class="line spread">
        <h4>{t('보낼 영역 고르기', 'Choose reference area')}</h4>
        {#if pixels}<span class="num">{pixels.w} × {pixels.h} px</span>{/if}
    </div>
    {#if url}
        <div class="board" style:width={width ? 'min(100%, ' + (46 * width) / height + 'dvh)' : '100%'}>
            <img
                src={url}
                bind:this={photo}
                draggable="false"
                alt={item.title || t('원본 참조', 'Source reference')}
                onload={(e) => {
                    const img = e.currentTarget as HTMLImageElement
                    width = img.naturalWidth
                    height = img.naturalHeight
                }}
                onerror={() => (error = t('그림을 읽지 못했어요.', 'Could not read image.'))}
            />
            {#if pixels}
                <div
                    class="mask"
                    style:width={region.w * 100 + '%'}
                    style:height={region.h * 100 + '%'}
                    style:left={region.x * 100 + '%'}
                    style:top={region.y * 100 + '%'}
                >
                    {#each handles as entry}
                        <button
                            class={'handle ' + entry[0]}
                            aria-label={entry[1]}
                            disabled={busy}
                            onpointerdown={(e) => start(e, entry[0])}
                            onpointermove={move}
                            onlostpointercapture={() => (drag = undefined)}
                            onkeydown={(e) => key(e, entry[0])}
                        ></button>
                    {/each}
                </div>
            {/if}
        </div>
    {/if}
    {#if pixels}
        <div class="line shapes">
            <button disabled={busy} class:pick={full} onclick={() => (region = { ...whole })}
                ><RotateCcwIcon size={13} />{t('전체', 'Full')}</button
            >
            <button disabled={busy} onclick={() => (region = { x: 0, y: 0, w: 0.5, h: 1 })}
                >{t('왼쪽 인물', 'Left half')}</button
            >
            <button disabled={busy} onclick={() => (region = { x: 0.5, y: 0, w: 0.5, h: 1 })}
                >{t('오른쪽 인물', 'Right half')}</button
            >
            <button disabled={busy} onclick={() => (region = cropRatio(width, height, 1))}>1∶1</button>
            <button disabled={busy} onclick={() => (region = cropRatio(width, height, 4 / 5))}>4∶5</button>
        </div>
        <p class="sub">
            {t(
                '모서리를 드래그하거나 방향키로 조정하세요. 원본은 남기고 선택 영역만 참조로 저장해요.',
                'Drag corners or use arrow keys. Only the selected area will be used. The original stays available.'
            )}
        </p>
    {/if}
    {#if error}<p class="bad" role="alert">{error}</p>{/if}
    <div class="line spread">
        <button class="ghost" disabled={busy} onclick={close}>{t('취소', 'Cancel')}</button>
        <button class="solid" disabled={busy || !pixels || (full && !item.sourceRef)} onclick={save}>
            <CheckIcon size={15} />{full && item.sourceRef
                ? t('원본으로 복원', 'Restore original')
                : t('선택 영역 저장', 'Use this crop')}
        </button>
    </div>
</section>

<style>
    .crop-editor {
        grid-column: 1/-1;
        min-width: 0;
        border-top: 1px solid var(--edge);
        padding-top: 12px;
    }
    .board {
        position: relative;
        align-self: center;
        overflow: hidden;
        border-radius: 8px;
        line-height: 0;
        isolation: isolate;
        touch-action: pan-y;
    }
    .board img {
        width: 100%;
        height: auto;
        display: block;
        user-select: none;
    }
    .mask {
        position: absolute;
        box-shadow:
            0 0 0 1px white,
            0 0 0 9000px #05040bbb;
        outline: 1px solid white;
        background: linear-gradient(
            to right,
            transparent 33%,
            #fff7 33%,
            #fff7 calc(33% + 1px),
            transparent calc(33% + 1px),
            transparent 66%,
            #fff7 66%,
            #fff7 calc(66% + 1px),
            transparent calc(66% + 1px)
        );
    }
    .board .handle {
        position: absolute;
        touch-action: none;
        padding: 0;
        margin: 0;
        min-height: 0;
        border: 0;
        border-radius: 0;
        display: block;
        background: transparent;
        color: white;
        width: 30px;
        height: 30px;
        z-index: 2;
    }
    .board .handle:enabled:hover {
        background: transparent;
    }
    .board .handle:focus-visible {
        outline-offset: -3px;
        outline: 2px solid var(--accent);
    }
    .board .handle.move {
        inset: 0;
        width: 100%;
        height: 100%;
        z-index: 1;
        cursor: move;
    }
    .handle:not(.move)::before {
        content: '';
        position: absolute;
        inset: 8px;
        background: white;
        border: 2px solid var(--accent);
        box-shadow: 0 0 5px #0007;
        border-radius: 50%;
    }
    .tl {
        left: -10px;
        top: -10px;
        cursor: nwse-resize;
    }
    .tr {
        right: -10px;
        top: -10px;
        cursor: nesw-resize;
    }
    .bl {
        left: -10px;
        bottom: -10px;
        cursor: nesw-resize;
    }
    .br {
        right: -10px;
        bottom: -10px;
        cursor: nwse-resize;
    }
    .shapes {
        gap: 4px;
    }
    .shapes button {
        font-size: 12px;
        padding: 4px 8px;
        min-height: 30px;
    }
</style>
