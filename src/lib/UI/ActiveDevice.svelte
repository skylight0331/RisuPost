<script lang="ts">
    import { CheckCircle2Icon, CircleHelpIcon, MonitorSmartphoneIcon, TriangleAlertIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { deviceSyncState } from 'src/ts/sync/deviceSyncStatus.svelte'
    import { activateDevice, currentRole, screenRest } from 'src/ts/sync/screenRest.svelte'

    let { detail = false }: { detail?: boolean } = $props()
    const text = $derived(language.deviceSync)
    const status = $derived(deviceSyncState.status)
    const role = $derived(currentRole(status, deviceSyncState.unreachable))
    const owner = $derived(status?.activeDevice?.id)
    const ownerName = $derived(owner && owner !== status?.deviceId ?
        status.peers.find(p => p.id === owner)?.name || status.inbound?.find(p => p.id === owner)?.name : '')
</script>

{#if status}
    <div class="role" class:detail data-device-role={role}>
        {#if role === 'active'}
            <span class="active" role="status" title={text.activeDetail}>
                <CheckCircle2Icon size={16}/>{text.activeHere}
            </span>
            {#if detail}<p>{text.activeDetail}</p>{/if}
        {:else}
            {#if role === 'inactive'}
                <span class="idle"><TriangleAlertIcon size={16}/>{text.inactiveHere}{ownerName ? ' · ' + ownerName : ''}</span>
                {#if detail}<p>{text.inactiveWarning}</p>{/if}
            {:else if role === 'unknown'}
                <span><CircleHelpIcon size={15}/>{text.activationUnknown}</span>
            {/if}
            <button type="button" disabled={screenRest.switching || deviceSyncState.unreachable}
                onclick={() => activateDevice()}><MonitorSmartphoneIcon size={15}/>{text.pause}</button>
            {#if detail && role === 'unassigned'}<p>{text.pauseDesc}</p>{/if}
        {/if}
    </div>
{/if}

<style>
    .role { display: flex; gap: 6px 12px; flex-wrap: wrap; align-items: center; font-size: 13px; }
    .detail { padding: 12px 14px; border: 1px solid color-mix(in srgb, currentColor 14%, transparent); border-radius: 12px; }
    .role span, .role button { display: inline-flex; gap: 6px; align-items: center; line-height: 1.4; font-weight: 600; }
    .role span { padding-block: 5px; }
    .role button { cursor: pointer; color: var(--nu-accent-text, var(--risu-theme-textcolor)); padding: 6px 0; text-align: left; }
    .role button:hover { text-decoration: underline; text-underline-offset: 4px; }
    .role button:disabled { opacity: .5; }
    .role :global(svg) { flex-shrink: 0; }
    .active :global(svg) { color: #25a578; }
    .idle :global(svg) { color: #da911a; }
    .role p { width: 100%; line-height: 1.55; }
</style>
