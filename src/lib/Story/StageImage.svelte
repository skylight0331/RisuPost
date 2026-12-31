<script lang="ts">
    import type { StageImage } from 'src/ts/story/novel'
    import { getFileSrc } from 'src/ts/globalApi.svelte'
    import ArtImage from '../PostTools/ArtImage.svelte'
    let {
        image,
        name,
        ko,
        fit = false,
        autoFit = false,
        compact = false,
        soften = false
    }: {
        image?: StageImage
        name: string
        ko: boolean
        fit?: boolean
        autoFit?: boolean
        compact?: boolean
        soften?: boolean
    } = $props()
    let url = $state('')
    let boxW = $state(0)
    let boxH = $state(0)
    let imgW = $state(0)
    let imgH = $state(0)

    $effect(() => {
        const src = image?.asset
        const artW = image?.art?.width ?? 0
        const artH = image?.art?.height ?? 0
        let cancelled = false
        if (!src || /^(?:https?:|\/\/|javascript:)/i.test(src)) {
            url = ''
            imgW = artW > 1 ? artW : 0
            imgH = artH > 1 ? artH : 0
            return
        }
        if (artW > 1) imgW = artW
        if (artH > 1) imgH = artH
        // Keep previous resolved URL visible while the next resolves to prevent text watermark flash
        void getFileSrc(src)
            .then((value) => {
                if (!cancelled) url = value
            })
            .catch(() => {
                if (!cancelled) url = ''
            })
        return () => {
            cancelled = true
        }
    })

    // Show the ENTIRE illustration whenever orientation mismatches (landscape CG in portrait
    // viewport or portrait CG in landscape viewport) or aspect ratio differs significantly.
    const needsFullView = $derived.by(() => {
        if (fit) return true
        if (!autoFit || !boxW || !boxH || imgW <= 1 || imgH <= 1) return false
        const imgAr = imgW / imgH
        const viewAr = boxW / boxH
        const crossOrientation = (imgAr > 1.04 && viewAr < 0.98) || (imgAr < 0.96 && viewAr > 1.02)
        if (crossOrientation) return true
        const ratio = Math.max(imgAr / viewAr, viewAr / imgAr)
        return ratio > 1.28
    })
    const showSoften = $derived(needsFullView && (soften || autoFit))
</script>

<div
    class="image"
    class:fit={needsFullView}
    class:whole={needsFullView}
    bind:clientWidth={boxW}
    bind:clientHeight={boxH}
>
    {#if image?.art}
        <ArtImage
            item={image.art}
            {ko}
            {compact}
            soften={showSoften}
            onDimensions={(w, h) => {
                imgW = w
                imgH = h
            }}
        />
    {:else if url}
        {#if showSoften}<img class="soften" src={url} alt="" aria-hidden="true" />{/if}
        <img
            src={url}
            alt={name}
            onload={(e) => {
                const el = e.currentTarget as HTMLImageElement
                if (el.naturalWidth > 1 && el.naturalHeight > 1) {
                    imgW = el.naturalWidth
                    imgH = el.naturalHeight
                }
            }}
            onerror={() => (url = '')}
        />
    {:else if name}
        <span>{name}</span>
    {/if}
</div>

<style>
    .image {
        width: 100%;
        height: 100%;
        position: relative;
        overflow: hidden;
        display: grid;
        place-items: center;
    }
    .image span {
        font-size: clamp(16px, 4vw, 48px);
        font-weight: 700;
        opacity: 0.16;
        letter-spacing: 0.1em;
    }
    .image img,
    .image :global(.frame),
    .image :global(img) {
        position: absolute;
        inset: 0;
        width: 100% !important;
        height: 100% !important;
        max-width: none !important;
        max-height: none !important;
        object-fit: cover !important;
        object-position: center 25%;
        border: none;
    }
    .fit img,
    .fit :global(img) {
        object-fit: contain !important;
        object-position: center center !important;
    }
    .fit img.soften,
    .fit :global(img.soften) {
        object-fit: cover !important;
        transform: scale(1.08) translateZ(0);
        filter: blur(18px) saturate(0.75) brightness(0.75);
        opacity: 0.48;
    }
</style>
