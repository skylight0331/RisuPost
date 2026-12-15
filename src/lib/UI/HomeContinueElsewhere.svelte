<script lang="ts">
    import { language } from "src/lang";
    import { activateDevice } from 'src/ts/sync/screenRest.svelte';
    import { latestElsewhere } from "src/ts/sync/continueElsewhere.svelte";
    import { makeAgoText } from "src/ts/util";
    import { ChevronRightIcon, MonitorSmartphoneIcon } from "@lucide/svelte";

    const text = language.deviceSync;
    const target = $derived(latestElsewhere());

    function open() {
        if (target) void activateDevice({ deviceId: target.deviceId, chaId: target.chaId, chatId: target.chatId })
    }
</script>

{#if target}
  <button
    type="button"
    class="mt-3 flex w-full min-w-0 items-center gap-3 rounded-md border border-borderc/10 bg-darkbg px-3 py-2.5 text-left transition-colors hover:border-borderc/30 hover:bg-selected/50"
    data-testid="continue-elsewhere"
    onclick={open}
  >
    <span class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
      <MonitorSmartphoneIcon size={16} />
    </span>
    <span class="flex-1 min-w-0">
      <span class="block text-sm text-textcolor truncate">
        <span class="font-semibold">{text.continueElsewhere}:</span>
        {target.name} · {target.charName} · {target.chatName}
      </span>
      {#if target.at}
        <span class="block text-xs text-textcolor2 truncate">{makeAgoText(target.at)}</span>
      {/if}
    </span>
    <ChevronRightIcon size={18} class="shrink-0 text-textcolor2" />
  </button>
{/if}
