<script lang="ts">
    import { onMount } from "svelte";
    import { language } from "src/lang";
    import { openSettings, SettingsRoute } from "src/ts/routing";
    import { connectedDeviceCount, deviceSyncState, openQuestions, openSyncQuestion, refreshDeviceSync, setSyncPaused, standbyReason, summarizeDeviceSync } from "src/ts/sync/deviceSyncStatus.svelte";
    import { restThisDevice } from "src/ts/sync/screenRest.svelte";
    import { ChevronRightIcon, MoonIcon, PlayIcon, RefreshCwIcon } from "@lucide/svelte";
    import HomeContinueElsewhere from "./HomeContinueElsewhere.svelte";

    const text = language.risuHome;

    // The shared status reader (also behind the sidebar icon) keeps this
    // current. null = not loaded or no sync on this server: the card stays hidden.
    let status = $derived(deviceSyncState.status);

    onMount(() => {
      void refreshDeviceSync();
    });

    // Same judgement as the sidebar icon (summarizeDeviceSync).
    let summary = $derived.by(() => {
      if (!status) return null;
      const state = summarizeDeviceSync(status, deviceSyncState.unreachable);
      if (state === 'paused') return { tone: 'offline', label: language.deviceSync.statePaused };
      if (state === 'question') return { tone: 'attention', label: language.deviceSync.questionBadge };
      if (state === 'none') return { tone: 'none', label: text.syncNone };
      if (state === 'problem') {
        const failed = status.peers.some((p) => p.state === 'error');
        return { tone: 'error', label: failed ? text.syncError : language.deviceSync.homeAttention };
      }
      if (state === 'offline') return { tone: 'offline', label: text.syncOffline };
      if (state === 'standby') {
        // Automatic sync waits for both devices to be on home or sync.
        const reason = standbyReason(status);
        return { tone: 'offline', label: language.deviceSync.standbyShort(reason?.side ?? 'there', reason?.why ?? 'busy') };
      }
      if (state === 'syncing') {
        const percent = status.progress?.percent;
        return { tone: 'ok', label: typeof percent === 'number' ? `${text.syncSyncing} ${percent}%` : text.syncSyncing };
      }
      return { tone: 'ok', label: text.syncOk };
    });
</script>

<HomeContinueElsewhere />
{#if status && summary}
  <button
    type="button"
    class="mt-3 flex w-full min-w-0 items-center gap-3 rounded-md border border-borderc/10 bg-darkbg px-3 py-2.5 text-left transition-colors hover:border-borderc/30 hover:bg-selected/50"
    onclick={() => summary.tone === 'attention' ? openSyncQuestion() : openSettings(SettingsRoute.DeviceSync)}
  >
    <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
      <RefreshCwIcon size={16} />
    </span>
    <span class="flex-1 min-w-0">
      {#if summary.tone === 'none'}
        <span class="block text-sm font-semibold text-textcolor truncate">{text.syncNone}</span>
        <span class="block text-xs text-textcolor2 truncate">{text.syncNoneDesc}</span>
      {:else}
        <span class="block text-sm text-textcolor truncate">
          <span class="font-semibold">{text.syncTitle}</span>
          <span class="text-textcolor2"> · {text.syncDevices(connectedDeviceCount(status))} · </span>
          <span
            class:text-link={summary.tone === 'ok'}
            class:text-textcolor2={summary.tone === 'offline'}
            class:text-draculared={summary.tone === 'error'}
            class:text-yellow-400={summary.tone === 'attention'}
          >{summary.label}</span>
        </span>
      {/if}
    </span>
    <ChevronRightIcon size={18} class="shrink-0 text-textcolor2" />
  </button>
  <!-- Resting: this device stops syncing (server/node/sync/server-sync.cjs /api/sync/pause). -->
  {#if summary.tone !== 'none' || status.paused}
    <div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs" data-testid="home-sync-actions">
      {#if status.paused}
        <span class="flex items-center gap-1 text-yellow-400"><MoonIcon size={12} />{language.deviceSync.pausedTitle}</span>
        <button type="button" class="flex items-center gap-1 font-semibold text-link hover:underline" onclick={() => setSyncPaused(false)}>
          <PlayIcon size={12} />{language.deviceSync.resume}
        </button>
      {:else}
        {#if openQuestions(status).length > 0}
          <button type="button" class="font-semibold text-yellow-400 hover:underline" onclick={() => openSyncQuestion()}>{language.deviceSync.questionBadge}</button>
        {/if}
        <button type="button" class="flex items-center gap-1 text-textcolor2 hover:text-textcolor" onclick={() => restThisDevice()}>
          <MoonIcon size={12} />{language.deviceSync.pause}
        </button>
      {/if}
    </div>
  {/if}
{/if}
