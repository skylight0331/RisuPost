<script lang="ts">
    import type { Snippet } from "svelte";
    import { ChevronDownIcon } from "@lucide/svelte";
    import { DBState, selectedCharID } from "src/ts/stores.svelte";
    import { language } from "src/lang";
    import { getModelInfo } from "src/ts/model/modellist";
    import { parseLegacySlot } from "src/ts/preset/types";
    import { MEMORY_PRESET_DEFAULT, MEMORY_PRESET_OFF, getMemoryBinding, getMemoryPreset } from "src/ts/process/memory/memoryPresets";

    let { children }: { children: Snippet } = $props();

    // Per-device UI state only; the bindings themselves are untouched.
    const STORAGE_KEY = 'risupost-chat-settings-open'
    function readOpen(): boolean {
        try { return localStorage.getItem(STORAGE_KEY) === '1' } catch { return false }
    }
    let open = $state(readOpen())
    function toggle() {
        open = !open
        try { localStorage.setItem(STORAGE_KEY, open ? '1' : '0') } catch {}
    }

    let char = $derived(DBState.db.characters[$selectedCharID])
    let chat = $derived(char?.chats?.[char?.chatPage])

    function modelName(id: string | undefined): string {
        if (!id) return language.none
        const info = getModelInfo(id)
        return info?.shortName || info?.name || id
    }

    type Item = { label: string, bound: boolean }

    // Mirrors the labels each *Bind component shows, condensed to one line.
    let items = $derived.by((): Item[] => {
        const db = DBState.db
        const list: Item[] = []
        if (db.showModelInSidebar) {
            const lock = db.nodeOnlyModelModeLock ?? 'none'
            const inBinding = lock === 'preset' ? true : lock === 'legacy' ? false : (chat?.useModelPreset ?? false)
            const main = inBinding ? chat?.modelBinding?.main : undefined
            let label = modelName(db.aiModel)
            if (main) {
                const legacy = parseLegacySlot(main)
                label = legacy
                    ? modelName(legacy.model ?? db.aiModel)
                    : (db.modelPresets?.find(p => p.id === main)?.name ?? language.modelPresetDeleted)
            }
            list.push({ label, bound: lock === 'none' && inBinding })
        }
        if (db.showPresetInSidebar) {
            const bound = chat?.bindedBotPreset ? db.botPresets.find(p => p.id === chat.bindedBotPreset) : undefined
            list.push({ label: (bound ?? db.botPresets[db.botPresetsId])?.name ?? language.none, bound: !!bound })
        }
        if (db.showPersonaInSidebar) {
            const bound = chat?.bindedPersona ? db.personas.find(p => p.id === chat.bindedPersona) : undefined
            list.push({ label: (bound ?? db.personas[db.selectedPersona])?.name ?? 'User', bound: !!bound })
        }
        {
            const binding = getMemoryBinding(char, chat)
            const label = binding === MEMORY_PRESET_OFF ? language.memoryPresetOff
                : (binding !== MEMORY_PRESET_DEFAULT ? getMemoryPreset(db, binding)?.name : undefined)
                    ?? getMemoryPreset(db, db.memoryPresetId)?.name ?? language.memoryPresetOff
            list.push({ label: `${language.longTermMemory}: ${label}`, bound: chat?.memoryPresetId !== undefined && chat.memoryPresetId !== MEMORY_PRESET_DEFAULT })
        }
        if (!db.disableToggleBinding && chat?.savedToggleValues) {
            list.push({ label: language.uiPolish.chatSettingsTogglesPinned, bound: true })
        }
        const moduleCount = chat?.modules?.length ?? 0
        if (moduleCount > 0) {
            list.push({ label: language.uiPolish.chatSettingsModules(moduleCount), bound: true })
        }
        return list
    })
    let anyBound = $derived(items.some(i => i.bound))
</script>

<button
    class="w-full mt-3 flex items-start gap-2 rounded-md border border-darkborderc hover:border-borderc px-2 py-1.5 text-left cursor-pointer transition-colors"
    aria-expanded={open}
    title={open ? language.uiPolish.chatSettingsCollapse : language.uiPolish.chatSettingsExpand}
    onclick={toggle}
>
    <div class="flex-1 min-w-0">
        <div class="flex items-center gap-1.5 text-[11px] text-textcolor2">
            <span>{language.uiPolish.chatSettingsTitle}</span>
            {#if anyBound}
                <span class="w-1.5 h-1.5 rounded-full bg-primary shrink-0" title={language.uiPolish.chatSettingsCustomized}></span>
            {/if}
        </div>
        {#if !open}
            <div class="text-xs text-textcolor line-clamp-2 break-words mt-0.5">
                {#each items as item, i}
                    {#if i > 0}<span class="text-textcolor2 mx-1">·</span>{/if}
                    <span class:text-primary={item.bound} title={item.bound ? language.uiPolish.chatSettingsCustomized : language.uiPolish.chatSettingsDefault}>{#if item.bound}<span class="inline-block w-1.5 h-1.5 rounded-full bg-primary mr-1 align-middle"></span>{/if}{item.label}</span>
                {/each}
            </div>
        {/if}
    </div>
    <ChevronDownIcon size={16} class={`shrink-0 mt-0.5 text-textcolor2 transition-transform${open ? ' rotate-180' : ''}`} />
</button>
<!-- Kept mounted while folded: PromptBind/ModelBind run sync effects on chat switch. -->
<div class:hidden={!open}>
    {@render children()}
</div>
