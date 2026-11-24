<script lang="ts">
    // Classic chat sidebar: one-line setup bundle switcher above the chat
    // settings fold (where the model / prompt preset quick switches live).
    import { CheckIcon, ChevronDownIcon, LayersIcon, PlusIcon, SaveIcon, SettingsIcon, Undo2Icon } from "@lucide/svelte";
    import { language } from "src/lang";
    import { DBState } from "src/ts/stores.svelte";
    import { openSettings, SettingsRoute } from "src/ts/routing";
    import { changedSetupBundleAreas } from "src/ts/setupBundle";
    import { applySetupBundle, createSetupBundleFromCurrent, overwriteSetupBundleWithCurrent } from "src/ts/setupBundleStore.svelte";
    import ShButton from "../UI/GUI/ShButton.svelte";

    const t = $derived(language.setupBundle);
    let open = $state(false);
    let bundles = $derived(DBState.db.setupBundles ?? []);
    let active = $derived(bundles.find(b => b.id === DBState.db.setupBundleActiveId));
    let changes = $derived(active ? changedSetupBundleAreas(active, DBState.db as any) : []);
</script>

<div class="mt-3 flex flex-col gap-1" data-testid="setup-bundle-quick">
    <div class="text-[11px] text-textcolor2 px-1">{t.short}</div>
    <div class="flex gap-1 items-stretch">
        <ShButton className="flex-1 min-w-0 justify-start" onclick={() => { open = !open }} aria-expanded={open}>
            <LayersIcon size={16} class="shrink-0" />
            <span class="truncate">{active ? `${active.icon ? active.icon + ' ' : ''}${active.name}` : t.none}</span>
            {#if changes.length > 0}
                <span class="text-[11px] text-draculared shrink-0" title={`${t.changedHint} ${changes.map(a => t.area[a]).join(', ')}`}>{t.changed}</span>
            {/if}
            <ChevronDownIcon size={16} class={`ml-auto shrink-0 transition-transform${open ? ' rotate-180' : ''}`} />
        </ShButton>
    </div>
    {#if active && changes.length > 0}
        <div class="flex gap-1">
            <ShButton size="xs" variant="ghost" className="flex-1 text-textcolor2" onclick={() => overwriteSetupBundleWithCurrent(active.id)}>
                <SaveIcon size={14} /><span>{t.saveToBundle}</span>
            </ShButton>
            <ShButton size="xs" variant="ghost" className="flex-1 text-textcolor2" onclick={() => applySetupBundle(active.id)}>
                <Undo2Icon size={14} /><span>{t.revert}</span>
            </ShButton>
        </div>
    {/if}
    {#if open}
        <div class="flex flex-col pl-2 border-l border-selected" role="listbox" aria-label={t.title}>
            {#each bundles as bundle (bundle.id)}
                <button class="flex items-center gap-2 rounded-md px-2 py-1.5 text-left cursor-pointer hover:bg-selected/30 min-w-0" role="option"
                    aria-selected={bundle.id === active?.id}
                    onclick={() => { if (applySetupBundle(bundle.id).applied) open = false }}>
                    <span class="w-4 shrink-0">{#if bundle.id === active?.id}<CheckIcon size={14} />{/if}</span>
                    {#if bundle.icon}<span class="shrink-0">{bundle.icon}</span>{/if}
                    <span class="truncate">{bundle.name}</span>
                </button>
            {:else}
                <div class="text-xs text-textcolor2 px-2 py-1.5">{t.empty}</div>
            {/each}
            <button class="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-textcolor2 cursor-pointer hover:text-primary" onclick={() => { createSetupBundleFromCurrent(); open = false }}>
                <PlusIcon size={14} class="shrink-0" /><span class="truncate">{t.createFromCurrent}</span>
            </button>
            <button class="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-textcolor2 cursor-pointer hover:text-primary" onclick={() => { open = false; openSettings(SettingsRoute.SetupBundle) }}>
                <SettingsIcon size={14} class="shrink-0" /><span class="truncate">{t.manage}</span>
            </button>
        </div>
    {/if}
</div>
