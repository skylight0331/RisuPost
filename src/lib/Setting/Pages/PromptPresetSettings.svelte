<script lang="ts">
    import SettingPage from "src/lib/UI/GUI/SettingPage.svelte";
    import SettingTabs from "src/lib/UI/GUI/SettingTabs.svelte";
    import ShAlert from "src/lib/UI/GUI/ShAlert.svelte";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import SettingRenderer from "../SettingRenderer.svelte";
    import FolderedList, { type FolderedItemPlacement } from "src/lib/UI/FolderedList.svelte";
    import { ArrowLeftIcon, GitCompare, HardDriveUploadIcon, InfoIcon, PlusIcon, SquarePenIcon, HistoryIcon } from "@lucide/svelte";
    import { devDebugMode } from "src/ts/devDebugMode.svelte";
    import SnapshotHistoryModal from "src/lib/Others/SnapshotHistoryModal.svelte";
    import type { MenuEntry } from "src/lib/UI/ContextMenu/menuModel";
    import PromptDiffModal from "src/lib/Others/PromptDiffModal.svelte";
    import { tooltip } from "src/ts/gui/tooltip";
    import { language } from "src/lang";
    import { alertConfirm, notifyError, notifySuccess } from "src/ts/alert";
    import { DBState, PromptPresetEditorOpen, PromptPresetSubmenuIndex } from "src/ts/stores.svelte";
    import { changeToPreset, copyPreset, downloadPreset, getActiveBotPreset, importPreset, saveCurrentPreset, withStableActivePreset } from "src/ts/storage/database.svelte";
    import { prebuiltPresets } from "src/ts/process/templates/templates";
    import { requestImmediateSave } from "src/ts/globalApi.svelte";
    import { v4 as uuidv4 } from "uuid";
    import { get } from "svelte/store";
    import {
        promptPresetBasicInfoItems,
        promptPresetPromptItems,
        promptPresetParameterItems,
        promptPresetAdvancedItems,
    } from "src/ts/setting/promptPresetSettingsData.svelte";

    // The page opens on the list; tapping a preset activates it and switches
    // to the editor. The editor still edits the DB top-level preset fields
    // via the setting schema exactly as before — only the shell changed.
    // A settings-search deep link asks for the editor directly; it stays on the
    // list when the active index has no preset, so tapping one recovers it.
    let view = $state<'list' | 'edit'>(get(PromptPresetEditorOpen) && getActiveBotPreset() ? 'edit' : 'list')
    PromptPresetEditorOpen.set(false)

    const folders = $derived(DBState.db.promptPresetFolders ?? [])

    function openEditor(index: number) {
        changeToPreset(index)
        view = 'edit'
    }

    // Right-click: open the editor (the row click), compare (when shown on the row), then the list's entries.
    function presetMenu(index: number, at: (run: (i: number) => void) => () => void): MenuEntry[] {
        return [
            { id: 'edit', label: language.contextMenu.openEditor, icon: SquarePenIcon, onSelect: at(openEditor) },
            DBState.db.showPromptComparison ? { id: 'compare', label: language.contextMenu.compare, icon: GitCompare, checked: selectedDiffPreset === index, onSelect: at(handleDiffMode) } : null,
        ].filter(Boolean) as MenuEntry[]
    }

    function backToList() {
        saveCurrentPreset()
        view = 'list'
    }

    /** Rebuilds `db.botPresets` from the list's reported order/folder membership. */
    function applyPlacements(placements: FolderedItemPlacement[]) {
        saveCurrentPreset()
        const presets = DBState.db.botPresets
        const next = placements.map(({ index, folderId }) => ({ ...presets[index], folderId }))
        if (next.length !== presets.length) return
        withStableActivePreset(() => {
            DBState.db.botPresets = next
        })
        void requestImmediateSave()
    }

    function createPreset() {
        saveCurrentPreset()
        const newPreset = safeStructuredClone(prebuiltPresets.OAI2)
        newPreset.id = uuidv4()
        newPreset.name = 'New Preset'
        DBState.db.botPresets = [...DBState.db.botPresets, newPreset]
        openEditor(DBState.db.botPresets.length - 1)
        void requestImmediateSave()
    }

    async function importPresetFile() {
        saveCurrentPreset()
        const before = DBState.db.botPresets.length
        await importPreset()
        if (DBState.db.botPresets.length > before) {
            changeToPreset(DBState.db.botPresets.length - 1)
            notifySuccess(language.presetImported)
        }
        void requestImmediateSave()
    }

    function duplicatePreset(index: number) {
        const before = DBState.db.botPresets.length
        copyPreset(index)
        if (DBState.db.botPresets.length > before) {
            changeToPreset(DBState.db.botPresets.length - 1)
            notifySuccess(language.presetDuplicated)
        }
        void requestImmediateSave()
    }

    function exportPreset(index: number) {
        downloadPreset(index, 'risupreset')
        notifySuccess(language.presetExported)
    }

    async function deletePreset(index: number) {
        const preset = DBState.db.botPresets[index]
        if (!preset) return
        if (DBState.db.botPresets.length === 1) {
            notifyError(language.errors.onlyOnePreset)
            return
        }
        if (!await alertConfirm(`${language.removeConfirm}${preset.name}`)) return
        // Flush in-flight top-level edits into the active preset before mutating the array.
        saveCurrentPreset()
        const removingActive = index === DBState.db.botPresetsId
        withStableActivePreset(() => {
            DBState.db.botPresets = DBState.db.botPresets.filter((_, i) => i !== index)
        })
        if (removingActive) changeToPreset(0, false)
        notifySuccess(language.presetDeleted)
        void requestImmediateSave()
    }

    // Prompt diff (display.showPromptComparison): pick two presets with the
    // compare icon to open the diff modal. Same flow as the sidebar picker.
    let showDiffModal = $state(false)
    let presetSnapshotOpen = $state(false)
    function captureActivePresetData() {
        saveCurrentPreset()
        return DBState.db.botPresets?.[DBState.db.botPresetsId] ?? {}
    }
    function restoreActivePresetData(data: unknown) {
        if (!data || typeof data !== 'object') return
        const idx = DBState.db.botPresetsId
        if (!DBState.db.botPresets?.[idx]) return
        DBState.db.botPresets[idx] = { ...DBState.db.botPresets[idx], ...(data as any) }
        changeToPreset(idx, false)
        void requestImmediateSave()
    }
    let selectedDiffPreset = $state<number | null>(null)
    let firstPresetId = $state<number | null>(null)
    let secondPresetId = $state<number | null>(null)

    function handleDiffMode(index: number) {
        if (selectedDiffPreset === index) {
            selectedDiffPreset = null
            firstPresetId = null
            secondPresetId = null
            return
        }
        selectedDiffPreset = index
        if (firstPresetId === null) {
            firstPresetId = index
            secondPresetId = null
            return
        }
        secondPresetId = index
        selectedDiffPreset = null
        showDiffModal = true
    }

    function closeDiff() {
        showDiffModal = false
        firstPresetId = null
        secondPresetId = null
        selectedDiffPreset = null
    }
</script>

{#if view === 'list'}
<SettingPage title={language.promptPresetMenu}>
    <FolderedList
        {folders}
        itemFolderIds={DBState.db.botPresets.map(p => p.folderId)}
        itemSearchTexts={DBState.db.botPresets.map(p => p.name ?? '')}
        selectedIndex={DBState.db.botPresetsId}
        storageKey="risu-prompt-preset-folders-collapsed"
        onSelect={openEditor}
        onItemsChange={applyPlacements}
        onFoldersChange={(next) => { DBState.db.promptPresetFolders = next; void requestImmediateSave() }}
        onDuplicate={duplicatePreset}
        onExport={exportPreset}
        onDelete={deletePreset}
        itemMenuEntries={presetMenu}
        itemAt={(i) => DBState.db.botPresets[i]}
        menuLabel={language.contextMenu.presetMenu}
    >
        {#snippet actions()}
            <ShButton size="sm" onclick={createPreset}><PlusIcon />{language.presetNew}</ShButton>
            <ShButton size="sm" variant="outline" onclick={importPresetFile}><HardDriveUploadIcon />{language.presetImport}</ShButton>
        {/snippet}
        {#snippet itemContent(index)}
            {@const preset = DBState.db.botPresets[index]}
            {#if preset.image}
                <img src={preset.image} alt="" class="h-8 w-8 shrink-0 rounded-md object-cover" decoding="async"/>
            {:else}
                <div class="h-8 w-8 shrink-0 rounded-md bg-textcolor2/30"></div>
            {/if}
            <span class="min-w-0 grow truncate">{preset.name}</span>
            {#if DBState.db.showPromptComparison}
                <button class="no-sort shrink-0 p-1 rounded {selectedDiffPreset === index ? 'text-green-500' : 'text-textcolor2 hover:text-primary'}"
                    aria-label="compare" use:tooltip={language.showPromptComparison}
                    onclick={(e) => { e.stopPropagation(); handleDiffMode(index) }}>
                    <GitCompare size={16}/>
                </button>
            {/if}
        {/snippet}
    </FolderedList>
</SettingPage>
{#if showDiffModal && firstPresetId !== null && secondPresetId !== null}
    <!-- The modal is `absolute inset-0`; anchor it to the viewport, not the settings panel. -->
    <div class="fixed inset-0 z-50">
        <PromptDiffModal {firstPresetId} {secondPresetId} onClose={closeDiff} />
    </div>
{/if}
{:else}
<div class="flex items-center gap-2 mt-2 mb-2">
    <ShButton size="sm" variant="ghost" onclick={backToList}><ArrowLeftIcon />{language.backToList}</ShButton>
    <span class="text-sm text-textcolor2 truncate">{DBState.db.botPresets?.[DBState.db.botPresetsId]?.name ?? '—'}</span>
    {#if devDebugMode.enabled && DBState.db.botPresets?.[DBState.db.botPresetsId]}
        <div class="ml-auto">
            <ShButton size="sm" variant="outline" onclick={() => { presetSnapshotOpen = true }}>
                <HistoryIcon size={14} /><span>{DBState.db.language === 'ko' ? '스냅샷' : 'Snapshots'}</span>
            </ShButton>
        </div>
    {/if}
</div>
{#if devDebugMode.enabled && DBState.db.botPresets?.[DBState.db.botPresetsId]}
    {@const activePreset = DBState.db.botPresets[DBState.db.botPresetsId]}
    <SnapshotHistoryModal
        bind:open={presetSnapshotOpen}
        scopeKey={`preset:${(activePreset as any).id ?? DBState.db.botPresetsId}`}
        kind="preset"
        title={DBState.db.language === 'ko' ? `${activePreset.name || '프리셋'} · 버전 스냅샷` : `${activePreset.name || 'Preset'} · Snapshots`}
        getCurrentData={captureActivePresetData}
        onRestore={restoreActivePresetData}
    />
{/if}
<SettingTabs
    tabs={[
        { label: language.basicInfo, value: 0 },
        { label: language.prompt, value: 1 },
        { label: language.parameters, value: 2 },
        { label: language.advancedSettings, value: 3 },
    ]}
    bind:selected={$PromptPresetSubmenuIndex}
/>

{#if $PromptPresetSubmenuIndex === 0}
    <SettingRenderer items={promptPresetBasicInfoItems} layout="row" />
{:else if $PromptPresetSubmenuIndex === 1}
    <SettingRenderer items={promptPresetPromptItems} layout="row" />
{:else if $PromptPresetSubmenuIndex === 2}
    <ShAlert className="mt-4 mb-2">
        {#snippet icon()}<InfoIcon />{/snippet}
        {language.promptPresetParamScopeDesc}
    </ShAlert>
    <SettingRenderer items={promptPresetParameterItems} layout="block" />
{:else if $PromptPresetSubmenuIndex === 3}
    <SettingRenderer items={promptPresetAdvancedItems} layout="row" />
{/if}
{/if}
