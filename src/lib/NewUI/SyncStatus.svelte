<script lang="ts">
    import ActiveDevice from "src/lib/UI/ActiveDevice.svelte"
    import { onMount } from 'svelte'
    import { language } from 'src/lang'
    import { deviceSyncState, openQuestions, openSyncQuestion, standbyReason, startDeviceSyncPolling, summarizeDeviceSync } from 'src/ts/sync/deviceSyncStatus.svelte'
    import { currentRole } from 'src/ts/sync/screenRest.svelte'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { makeAgoText } from 'src/ts/util'

    interface Props { compact?: boolean }
    let { compact = false }: Props = $props()

    onMount(() => { startDeviceSyncPolling() })

    const summary = $derived(summarizeDeviceSync(deviceSyncState.status, deviceSyncState.unreachable))
    const label = $derived({
        none: language.newUi.syncNone,
        synced: language.newUi.syncSynced,
        syncing: language.newUi.syncSyncing,
        offline: language.newUi.syncOffline,
        problem: language.newUi.syncProblem,
        paused: language.deviceSync.statePaused,
        question: language.deviceSync.questionBadge,
        // Automatic sync waits for both devices to be on home or sync.
        standby: language.deviceSync.standbyShort(standbyReason(deviceSyncState.status)?.side ?? 'there', standbyReason(deviceSyncState.status)?.why ?? 'busy'),
    }[summary])
    const status = $derived(deviceSyncState.status)
    const lastSync = $derived.by(() => {
        const times = (deviceSyncState.status?.peers ?? []).map(p => p.lastSyncAt ?? 0).filter(Boolean)
        return times.length ? Math.max(...times) : 0
    })
</script>

{#if compact}
    <button class="nu-btn nu-btn-sm nu-status" data-state={summary} title={language.newUi.syncOpen}
        onclick={() => summary === 'question' ? openSyncQuestion() : openSettings(SettingsRoute.DeviceSync)}>
        <span class="nu-status-dot" aria-hidden="true"></span>{label}
        {#if currentRole(status, deviceSyncState.unreachable) === 'active'}<span aria-label={language.deviceSync.activeHere} title={language.deviceSync.activeHere}>✓</span>{/if}
    </button>
{:else}
    <div class="nu-section-head" style="justify-content:space-between;flex-wrap:wrap">
        <span class="nu-status" data-state={summary}>
            <span class="nu-status-dot" aria-hidden="true"></span>
            <span>{label}{#if summary !== 'none' && lastSync}{' · '}{makeAgoText(lastSync)}{/if}</span>
        </span>
        <button class="nu-link" onclick={() => openSettings(SettingsRoute.DeviceSync)}>
            {summary === 'none' ? language.newUi.syncSetUp : language.newUi.syncOpen}
        </button>
    </div>
    <!-- Resting and the question (server/node/sync); same as the classic home card. -->
    {#if status && (summary !== 'none' || status.paused || status.activeDevice || status.otherScreens)}
        <div class="nu-section-head" style="gap:12px;flex-wrap:wrap" data-testid="home-sync-actions">
            {#if status.paused}
                <span>{language.deviceSync.pausedTitle}</span>
            {:else}
                {#if openQuestions(status).length > 0}
                    <button class="nu-link" onclick={() => openSyncQuestion()}>{language.deviceSync.questionBadge}</button>
                {/if}
            {/if}
            <ActiveDevice />
        </div>
    {/if}
{/if}
