<script lang="ts" module>
    const artImageHandlers = new WeakMap<Element, (visible: boolean) => void>()
    let sharedObserver: IntersectionObserver | null = null

    function observeVisibility(el: Element, cb: (visible: boolean) => void): () => void {
        if (typeof IntersectionObserver === 'undefined') {
            cb(true)
            return () => {}
        }
        if (!sharedObserver) {
            sharedObserver = new IntersectionObserver(
                (entries) => {
                    for (const entry of entries) {
                        artImageHandlers.get(entry.target)?.(entry.isIntersecting)
                    }
                },
                { rootMargin: '420px 0px' }
            )
        }
        artImageHandlers.set(el, cb)
        sharedObserver.observe(el)
        return () => {
            artImageHandlers.delete(el)
            sharedObserver?.unobserve(el)
        }
    }
</script>

<script lang="ts">
    import { standaloneWeb } from "src/ts/web/standalone"
    import { artId, type Illustration } from 'src/ts/postTools/illustrations'
    import { getInlayAssetBlob } from 'src/ts/process/files/inlays'
    import { exportingChat } from 'src/ts/stores.svelte'
    import { ImageIcon } from '@lucide/svelte'

    let {
        item,
        ko,
        compact = false,
        soften = false,
        onDimensions
    }: {
        item: Pick<Illustration, 'ref' | 'scene' | 'width' | 'height'>
        ko: boolean
        compact?: boolean
        soften?: boolean
        onDimensions?: (w: number, h: number) => void
    } = $props()
    let box = $state<HTMLElement>()
    let url = $state('')
    let failed = $state(false)
    let decoded = $state(false)
    let fallback = $state('')
    let visible = $state(false)
    let seen = $state(false)
    $effect(() => {
        if (!box) return
        return observeVisibility(box, (isVisible) => {
            visible = isVisible
            if (isVisible) seen = true
        })
    })
    $effect(() => {
        const id = artId(item.ref)
        const capture = $exportingChat
        const useServerAsset = !standaloneWeb && !capture && fallback !== id
        const shouldLoad = useServerAsset ? seen || visible : visible || capture
        if (!shouldLoad || !id) {
            url = ''
            failed = false
            decoded = false
            return
        }
        // The server already caches 320px WebP thumbnails. Keep mounted once
        // seen so scrolling back never unmounts and re-decodes the image.
        if (useServerAsset) {
            const prefix = compact ? 'inlay_thumb/' : 'inlay/'
            const nextUrl = '/api/asset/' + Buffer.from(prefix + id).toString('hex')
            if (url !== nextUrl) {
                url = nextUrl
                failed = false
                decoded = false
            }
            return
        }
        url = ''
        failed = false
        decoded = false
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
                onload={(e) => {
                    decoded = true
                    const img = e.currentTarget as HTMLImageElement
                    if (img.naturalWidth > 1 && img.naturalHeight > 1) onDimensions?.(img.naturalWidth, img.naturalHeight)
                }}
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
