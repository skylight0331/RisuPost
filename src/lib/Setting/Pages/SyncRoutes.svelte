<script lang="ts">
    import { LoaderCircleIcon, RadioTowerIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { syncApi, type SyncPeer } from 'src/ts/sync/deviceSyncStatus.svelte'
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'

    type Check = { url: string, ok: boolean, ms: number }
    let { peer, supported }: { peer: SyncPeer, supported: boolean } = $props()
    const text = language.deviceSync
    const urls = $derived(peer.urls?.length ? peer.urls : [peer.url])
    let results = $state<Check[]>([])
    let checking = $state(false)
    let failed = $state(false)

    async function check() {
        checking = true
        results = []
        failed = false
        try {
            const result = await syncApi('/api/sync/peers/' + encodeURIComponent(peer.id) + '/urls', { probe: true })
            if (result.ok && Array.isArray(result.data.paths)) results = result.data.paths
            else failed = true
        } catch { failed = true }
        finally { checking = false }
    }
</script>

<details class="min-w-0 text-sm">
    <summary class="text-xs text-textcolor2 cursor-pointer py-2">{text.addresses} · {urls.length}</summary>
    <div class="flex flex-col gap-2">
        <ul class="flex flex-col gap-2" aria-live="polite">
            {#each urls as url (url)}
                {@const result = results.find(r => r.url === url)}
                <li class="flex flex-col gap-1">
                    <span class="font-mono text-xs select-all break-all">{url}</span>
                    <div class="flex flex-wrap items-center gap-2 text-xs text-textcolor2">
                        {#if url === peer.url}<span>{text.lastRoute}</span>{/if}
                        {#if result}
                            <span class:text-draculared={!result.ok}>{result.ok ? text.pathOk + ' · ' + result.ms + ' ms' : text.pathFailed}</span>
                        {/if}
                    </div>
                </li>
            {/each}
        </ul>
        {#if supported}
            <p class="text-xs text-textcolor2">{text.routesHint}</p>
            <ShButton size="sm" variant="outline" className="self-start" onclick={check} disabled={checking}>
                {#if checking}<LoaderCircleIcon size={14} class="animate-spin"/>{:else}<RadioTowerIcon size={14}/>{/if}
                {text.checkPaths}
            </ShButton>
            {#if failed}<span class="text-xs text-draculared" role="status">{text.pathFailed}</span>{/if}
        {/if}
    </div>
</details>
