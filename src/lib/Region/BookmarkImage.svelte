<script lang="ts">
    import { localThumbnail } from './thumbnail.svelte'
    let { localKey, fallback }: {localKey?: string, fallback?: string} = $props()
    const local = localThumbnail(() => localKey)
    const image = $derived(local.src || fallback)
</script>

{#key image}
    {#if image}
        <img src={image} loading="lazy" alt="" referrerpolicy="no-referrer" decoding="async" onerror={e => e.currentTarget.setAttribute('hidden', '')}/>
    {/if}
{/key}
