<script lang="ts">
    import { language } from "src/lang";
    import { changeChar } from "src/ts/characters";
    import { CharEmotion, DBState, settingsOpen } from "src/ts/stores.svelte";
    import { latestElsewhere } from "src/ts/sync/continueElsewhere.svelte";
    import { makeAgoText } from "src/ts/util";
    import { ChevronRightIcon, MonitorSmartphoneIcon } from "@lucide/svelte";

    const text = language.deviceSync;
    const target = $derived(latestElsewhere());

    function open() {
      const row = target;
      if (!row) return;
      const character = DBState.db.characters[row.charIndex];
      if (!character) return;
      character.chatPage = row.chatIndex;
      changeChar(row.charIndex, {
        reseter: () => {
          settingsOpen.set(false);
          CharEmotion.set({});
        },
      });
    }
</script>

{#if target}
  <button
    type="button"
    class="mt-3 flex w-full min-w-0 items-center gap-3 rounded-md border border-borderc/10 bg-darkbg px-3 py-2.5 text-left transition-colors hover:border-borderc/30 hover:bg-selected/50"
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
