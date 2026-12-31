<script lang="ts">
    import { standaloneWeb } from "src/ts/web/standalone"
    import { artId, type Illustration } from 'src/ts/postTools/illustrations'
    import { getInlayAssetBlob } from 'src/ts/process/files/inlays'
    import { exportingChat } from 'src/ts/stores.svelte'
    import { ImageIcon } from '@lucide/svelte'

    let { item, ko, compact = false, soften = false }: { item: Pick<Illustration, 'ref' | 'scene' | 'width' | 'height'>, ko: boolean, compact?: boolean, soften?: boolean } = $props()
    let box = $state<HTMLElement>()
    let url = $state('')
    let failed = $state(false)
    let decoded = $state(false)
    let fallback = $state('')
    let visible = $state(false)
    $effect(() => {
        if (!box) return
        if (typeof IntersectionObserver === 'undefined') { visible = true; return }
        const observer = new IntersectionObserver(([e]) => { visible = e.isIntersecting }, { rootMargin: '420px 0px' })
        observer.observe(box)
        return () => observer.disconnect()
    })
    $effect(() => {
        const id = artId(item.ref)
        url = ''
        failed = false
        decoded = false
        const capture = $exportingChat
        if ((!visible && !capture) || !id) return
        // The server already caches 320px WebP thumbnails. Avoid fetching
        // full originals into JS just to draw the gallery or scroll a chat.
        // Export needs object URLs, as do old in-memory/legacy inlays.
        if (!standaloneWeb && !capture && fallback !== id) {
            const prefix = compact ? 'inlay_thumb/' : 'inlay/'
            url = '/api/asset/' + Buffer.from(prefix + id).toString('hex')
            return
        }
        let stale = false
        let objectUrl = ''
        getInlayAssetBlob(id).then(asset => {
            if (stale) return
            if (asset?.type !== 'image' || !/^image\/(png|jpe?g|webp|avif)$/i.test(asset.data.type)) {
                failed = true
                return
            }
            url = objectUrl = URL.createObjectURL(asset.data)
        }).catch(() => { if (!stale) failed = true })
        return () => {
            stale = true
            if (objectUrl) URL.revokeObjectURL(objectUrl)
        }
    })
</script>
<span class="frame" data-risu-art={failed ? 'failed' : decoded ? 'loaded' : 'pending'} class:compact bind:this={box} style:aspect-ratio={compact ? '1.35' : item.width + ' / ' + item.height}>
    {#if failed}
        <span>{ko ? '원본을 불러올 수 없습니다' : 'Image unavailable'}</span>
    {:else if url}
        {#key url}
            {#if soften&&decoded}<img class="soften" src={url} decoding="async" alt="" aria-hidden="true" />{/if}
            <img src={url} decoding="async" alt={item.scene.slice(0,180)} width={item.width} height={item.height}
                onload={() => decoded = true}
                onerror={() => {
                    if (url.startsWith('/api/asset/')) fallback = artId(item.ref)
                    else failed = true
                }} />
        {/key}
    {:else}
        <ImageIcon size={24} strokeWidth={1.5} />
    {/if}
</span>
<style>
    .frame { width: 100%; border-radius: 10px; overflow: hidden; display: grid; place-items: center; min-height: 44px;
        color: var(--risu-theme-textcolor2); background: var(--risu-theme-darkbg); max-height: 65vh; font-size: 13px }
    .frame img { width: 100%; height: 100%; object-fit: contain; min-width: 0; min-height: 0; max-height: 65vh }
    .compact img { object-fit: cover }
</style>
