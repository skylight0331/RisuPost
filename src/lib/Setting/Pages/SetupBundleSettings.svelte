<script lang="ts">
    // Settings → Setup bundles: create, edit, reorder, apply and delete
    // bundles. The rules live in src/ts/setupBundle.ts; this page only calls
    // the store functions.
    import { ArrowDownIcon, ArrowUpIcon, ChevronDownIcon, CopyIcon, LayersIcon, PlusIcon, SaveIcon, Trash2Icon, Undo2Icon } from "@lucide/svelte";
    import { language } from "src/lang";
    import SettingPage from "src/lib/UI/GUI/SettingPage.svelte";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import ShSwitch from "src/lib/UI/GUI/ShSwitch.svelte";
    import { alertConfirm } from "src/ts/alert";
    import { DBState } from "src/ts/stores.svelte";
    import { SETUP_BUNDLE_AREAS, changedSetupBundleAreas, type SetupBundle } from "src/ts/setupBundle";
    import {
        applySetupBundle, createSetupBundleFromCurrent, deleteSetupBundle, duplicateSetupBundleById,
        moveSetupBundleById, overwriteSetupBundleWithCurrent, setSetupBundleArea, summarizeSetupBundle,
        updateSetupBundleInfo,
    } from "src/ts/setupBundleStore.svelte";

    const t = $derived(language.setupBundle);
    let bundles = $derived(DBState.db.setupBundles ?? []);
    let activeId = $derived(DBState.db.setupBundleActiveId);
    let active = $derived(bundles.find(b => b.id === activeId));
    let activeChanges = $derived(active ? changedSetupBundleAreas(active, DBState.db as any) : []);
    let expanded = $state<string | null>(null);

    async function overwrite(bundle: SetupBundle) {
        if (!(await alertConfirm(t.overwriteConfirm(bundle.name)))) return;
        overwriteSetupBundleWithCurrent(bundle.id);
    }

    async function remove(bundle: SetupBundle) {
        if (!(await alertConfirm(t.deleteConfirm(bundle.name)))) return;
        deleteSetupBundle(bundle.id);
    }
</script>

<SettingPage title={t.title}>
    <p class="text-sm text-textcolor2 mb-4">{t.desc}</p>

    <div class="rounded-md border border-darkborderc p-3 mb-4 flex flex-col gap-2" data-testid="setup-bundle-status">
        <div class="flex items-center gap-2 min-w-0">
            <LayersIcon size={18} class="shrink-0 text-textcolor2" />
            <span class="truncate grow">
                {#if active}{active.icon ? `${active.icon} ` : ''}{active.name}{:else}<span class="text-textcolor2">{t.none}</span>{/if}
            </span>
            {#if active}
                {#if activeChanges.length > 0}
                    <span class="text-xs px-2 py-0.5 rounded-full bg-draculared/20 text-draculared shrink-0" data-testid="setup-bundle-changed">{t.changed}</span>
                {:else}
                    <span class="text-xs px-2 py-0.5 rounded-full bg-primary/20 text-textcolor shrink-0">{t.active}</span>
                {/if}
            {/if}
        </div>
        {#if active && activeChanges.length > 0}
            <div class="text-xs text-textcolor2">{t.changedHint} {activeChanges.map(a => t.area[a]).join(', ')}</div>
            <div class="flex gap-2 flex-wrap">
                <ShButton size="sm" variant="outline" onclick={() => overwriteSetupBundleWithCurrent(active.id)}>
                    <SaveIcon size={14} /><span>{t.saveToBundle}</span>
                </ShButton>
                <ShButton size="sm" variant="outline" onclick={() => applySetupBundle(active.id)}>
                    <Undo2Icon size={14} /><span>{t.revert}</span>
                </ShButton>
            </div>
        {/if}
    </div>

    <ShButton className="mb-4 self-start" onclick={() => createSetupBundleFromCurrent()}>
        <PlusIcon size={16} /><span>{t.createFromCurrent}</span>
    </ShButton>

    {#if bundles.length === 0}
        <div class="text-sm text-textcolor2 text-center py-8">{t.empty}</div>
    {/if}

    <div class="flex flex-col gap-2">
        {#each bundles as bundle, i (bundle.id)}
            {@const isActive = bundle.id === activeId}
            {@const open = expanded === bundle.id}
            <div class="rounded-md border p-2 flex flex-col gap-2" class:border-selected={isActive} class:border-darkborderc={!isActive} data-testid="setup-bundle-item">
                <div class="flex items-center gap-2 min-w-0">
                    <button class="flex items-center gap-2 grow min-w-0 text-left cursor-pointer" onclick={() => { expanded = open ? null : bundle.id }} aria-expanded={open}>
                        <ChevronDownIcon size={16} class={`shrink-0 text-textcolor2 transition-transform${open ? ' rotate-180' : ''}`} />
                        {#if bundle.icon}<span class="shrink-0">{bundle.icon}</span>{/if}
                        <span class="truncate">{bundle.name}</span>
                        {#if isActive}
                            <span class="text-xs px-2 py-0.5 rounded-full shrink-0 {activeChanges.length > 0 ? 'bg-draculared/20 text-draculared' : 'bg-primary/20 text-textcolor'}">{activeChanges.length > 0 ? t.changed : t.active}</span>
                        {/if}
                        <span class="text-xs text-textcolor2 truncate">{SETUP_BUNDLE_AREAS.filter(a => bundle.areas?.[a] !== false).map(a => t.area[a]).join(' · ')}</span>
                    </button>
                    <ShButton size="sm" variant={isActive && activeChanges.length === 0 ? 'outline' : 'primary'} onclick={() => applySetupBundle(bundle.id)}>{t.apply}</ShButton>
                </div>
                {#if open}
                    {@const summary = summarizeSetupBundle(bundle)}
                    <div class="flex flex-col gap-2 pl-6">
                        <div class="flex gap-2 flex-wrap">
                            <label class="flex flex-col gap-1 grow min-w-40">
                                <span class="text-xs text-textcolor2">{t.name}</span>
                                <input class="risu-field-border rounded-md px-2 py-1 bg-transparent text-textcolor text-sm" value={bundle.name}
                                    onchange={(e) => updateSetupBundleInfo(bundle.id, { name: e.currentTarget.value })} />
                            </label>
                            <label class="flex flex-col gap-1 w-40">
                                <span class="text-xs text-textcolor2">{t.icon}</span>
                                <input class="risu-field-border rounded-md px-2 py-1 bg-transparent text-textcolor text-sm" value={bundle.icon ?? ''} maxlength="8"
                                    onchange={(e) => updateSetupBundleInfo(bundle.id, { icon: e.currentTarget.value })} />
                            </label>
                        </div>
                        <div class="text-xs text-textcolor2">{t.includes} / {t.contents}</div>
                        {#each SETUP_BUNDLE_AREAS as area}
                            <div class="flex items-start gap-2 border-t border-darkborderc pt-2">
                                <div class="grow min-w-0">
                                    <div class="text-sm">{t.area[area]}</div>
                                    <div class="text-xs text-textcolor2">{t.areaHint[area]}</div>
                                    <div class="text-xs mt-1 flex flex-wrap gap-x-2 gap-y-0.5" class:opacity-50={bundle.areas?.[area] === false}>
                                        {#each summary[area] as item}
                                            <span class:text-draculared={item.missing}>{item.label}</span>
                                        {:else}
                                            <span class="text-textcolor2">-</span>
                                        {/each}
                                    </div>
                                </div>
                                <ShSwitch className="shrink-0" checked={bundle.areas?.[area] !== false} onCheckedChange={(v) => setSetupBundleArea(bundle.id, area, v)} />
                            </div>
                        {/each}
                        <div class="flex gap-2 flex-wrap border-t border-darkborderc pt-2">
                            <ShButton size="sm" variant="outline" onclick={() => overwrite(bundle)}><SaveIcon size={14} /><span>{t.overwrite}</span></ShButton>
                            <ShButton size="sm" variant="outline" onclick={() => duplicateSetupBundleById(bundle.id)}><CopyIcon size={14} /><span>{t.duplicate}</span></ShButton>
                            <ShButton size="icon-sm" variant="outline" disabled={i === 0} title={t.moveUp} aria-label={t.moveUp} onclick={() => moveSetupBundleById(bundle.id, -1)}><ArrowUpIcon size={14} /></ShButton>
                            <ShButton size="icon-sm" variant="outline" disabled={i === bundles.length - 1} title={t.moveDown} aria-label={t.moveDown} onclick={() => moveSetupBundleById(bundle.id, 1)}><ArrowDownIcon size={14} /></ShButton>
                            <ShButton size="sm" variant="destructive" onclick={() => remove(bundle)}><Trash2Icon size={14} /><span>{t.delete}</span></ShButton>
                        </div>
                    </div>
                {/if}
            </div>
        {/each}
    </div>
</SettingPage>
