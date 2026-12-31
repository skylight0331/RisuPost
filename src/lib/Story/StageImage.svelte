<script lang="ts">
    import type { StageImage } from 'src/ts/story/novel'
    import { getFileSrc } from 'src/ts/globalApi.svelte'
    import ArtImage from '../PostTools/ArtImage.svelte'
    let {
        image,
        name,
        ko,
        fit = false,
        compact = false,
        soften = false
    }: { image?: StageImage; name: string; ko: boolean; fit?: boolean; compact?: boolean; soften?: boolean } = $props()
    let url = $state('')
    $effect(() => {
        const src = image?.asset
        let cancelled = false
        url = ''
        if (src && !/^(?:https?:|\/\/|javascript:)/i.test(src))
            void getFileSrc(src)
                .then((value) => {
                    if (!cancelled) url = value
                })
                .catch(() => {})
        return () => {
            cancelled = true
        }
    })
</script>

<div class="image" class:fit>
    {#if image?.art}
        <ArtImage item={image.art} {ko} {compact} {soften} />
    {:else if url}
        {#if soften}<img class="soften" src={url} alt="" />{/if}
        <img src={url} alt={name} onerror={() => (url = '')} />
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
    }
    .fit img.soften,
    .fit :global(img.soften) {
        object-fit: cover !important;
        transform: scale(1.12);
        filter: blur(32px) saturate(0.75);
        opacity: 0.38;
    }
</style>
