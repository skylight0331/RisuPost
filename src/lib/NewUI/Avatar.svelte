<script lang="ts" module>
    import { publicResource, standaloneWeb } from 'src/ts/web/standalone'
    import { registerMemoryTrimHook } from 'src/ts/memoryTrim'
    import { isDevDebugMode } from 'src/ts/devDebugMode.svelte'
    // One lookup per image key for the whole page; lists re-render often.
    const cache = new Map<string, Promise<string | null>>()
    registerMemoryTrimHook(() => {
        if (isDevDebugMode()) cache.clear()
    })
</script>

<script lang="ts">
    import { getCharImage } from 'src/ts/characters'

    interface Props {
        image?: string
        name?: string
        size?: 'md' | 'lg' | 'xl'
    }
    let { image = '', name = '', size = 'md' }: Props = $props()

    let src = $state<string | null>(null)
    let failed = $state(false)

    $effect(() => {
        const key = image
        failed = false
        if (!key) { src = null; return }
        let promise = cache.get(key)
        if (!promise) {
            promise = getCharImage(key, 'plain').then(v => (typeof v === 'string' && v && v !== publicResource('none.webp')) ? v : null).catch(() => null)
            if (!standaloneWeb) cache.set(key, promise)
        }
        let live = true
        promise.then(v => { if (live) src = v })
        return () => { live = false }
    })

    const initial = $derived((name.trim()[0] ?? '?').toLocaleUpperCase())
</script>

<span class="nu-avatar" class:nu-avatar-lg={size === 'lg'} class:nu-avatar-xl={size === 'xl'} aria-hidden="true">
    {#if src && !failed}
        <img {src} alt="" loading="lazy" decoding="async" onerror={() => failed = true} />
    {:else}
        {initial}
    {/if}
</span>
