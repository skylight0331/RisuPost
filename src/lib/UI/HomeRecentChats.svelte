<script lang="ts">
    import { publicResource } from 'src/ts/web/standalone'
    import { DBState, settingsOpen, CharEmotion } from 'src/ts/stores.svelte';
    import { addCharacter, changeChar, getCharImage } from "src/ts/characters";
    import { makeAgoText } from "src/ts/util";
    import { language } from "src/lang";
    import { MessageCirclePlusIcon } from "@lucide/svelte";
    import SidebarAvatar from "../SideBars/SidebarAvatar.svelte";
    import ShButton from "./GUI/ShButton.svelte";

    const text = language.risuHome;

    // Same source as the sidebar's recent-chat list: character-level
    // `lastInteraction` is in memory, so no chat hydration is needed here.
    let recentChars = $derived(
      DBState.db.characters
        .map((c, index) => ({
          index,
          name: c.name,
          image: c.image,
          chaId: c.chaId,
          chatName: c.chats?.[c.chatPage]?.name ?? '',
          lastInteraction: c.lastInteraction ?? 0,
          trashTime: c.trashTime,
        }))
        .filter((c) => c.lastInteraction > 0 && !c.trashTime)
        .sort((a, b) => b.lastInteraction - a.lastInteraction)
    );
    let visible = $state(6);

    function reseter() {
      settingsOpen.set(false);
      CharEmotion.set({});
    }
</script>

<section class="w-full">
  <h1 class="text-2xl font-bold mb-3">{text.continueTitle}</h1>
  {#if recentChars.length === 0}
    <div class="flex flex-col items-start gap-3 rounded-md border border-borderc/10 bg-darkbg p-4">
      <div class="flex flex-col min-w-0">
        <span class="font-semibold text-textcolor">{text.emptyTitle}</span>
        <span class="text-sm text-textcolor2">{text.emptyDesc}</span>
      </div>
      <ShButton variant="outline" size="sm" onclick={() => addCharacter({reseter})}>
        <MessageCirclePlusIcon class="size-4" />
        {text.emptyAction}
      </ShButton>
    </div>
  {:else}
    <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {#each recentChars.slice(0, visible) as rc (rc.index)}
        <button
          type="button"
          class="group flex min-w-0 items-center gap-3 rounded-md border border-borderc/10 bg-darkbg p-2.5 text-left transition-colors hover:border-borderc/30 hover:bg-selected/50"
          onclick={() => changeChar(rc.index, {reseter})}
        >
          <div class="shrink-0">
            <SidebarAvatar
              src={rc.image ? getCharImage(rc.image, "plain") : publicResource('none.webp')}
              size="44"
              rounded={DBState.db.roundIcons}
              name={rc.name}
              chaId={rc.chaId}
            />
          </div>
          <div class="flex-1 min-w-0">
            <div class="text-sm font-semibold text-textcolor leading-tight truncate">{rc.name || text.unnamed}</div>
            <div class="text-xs text-textcolor2 leading-tight truncate mt-0.5">{rc.chatName}</div>
          </div>
          <span class="shrink-0 self-start text-xs text-textcolor2">{makeAgoText(rc.lastInteraction)}</span>
        </button>
      {/each}
    </div>
    {#if visible < recentChars.length}
      <button
        type="button"
        class="mt-2 w-full rounded-md border border-borderc/10 bg-darkbg p-2 text-center text-sm text-textcolor2 transition-colors hover:border-borderc/30 hover:bg-selected/50 hover:text-textcolor"
        onclick={() => visible += 6}
      >
        {text.showMore}
      </button>
    {/if}
  {/if}
</section>
