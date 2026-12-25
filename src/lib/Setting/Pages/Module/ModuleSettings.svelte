<script lang="ts">
    import { language } from "src/lang";
    import SettingPage from "src/lib/UI/GUI/SettingPage.svelte";

    import { DBState } from 'src/ts/stores.svelte';
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import ShDropdownMenuItem from "src/lib/UI/GUI/ShDropdownMenuItem.svelte";
    import FolderedList, { type FolderedItemPlacement } from "src/lib/UI/FolderedList.svelte";
    import ModuleMenu from "src/lib/Setting/Pages/Module/ModuleMenu.svelte";
    import { exportModule, exportModuleLegacy, hydrateModuleAssets, importModule, importModuleFiles, refreshModules, type RisuModule } from "src/ts/process/modules";
    import { SquarePen, Globe, GlobeLock, Share2Icon, PlusIcon, HardDriveUpload, Waypoints, CloudDownload, ArrowLeftIcon } from "@lucide/svelte";
    import { devDebugMode } from "src/ts/devDebugMode.svelte";
    import { protonImportDialogOpen } from "src/ts/proton/protonImport";
    import { v4 } from "uuid";
    import { tooltip } from "src/ts/gui/tooltip";
    import { alertConfirm, alertError, alertSelect, notifySuccess } from "src/ts/alert";
    import { onDestroy } from "svelte";
    import type { MenuEntry } from "src/lib/UI/ContextMenu/menuModel";
    import { importMCPModule } from "src/ts/process/mcp/mcp";
    import { convertModuleToCharacter } from "src/ts/interchangeability";
    import { checkCharOrder } from "src/ts/globalApi.svelte";
    let tempModule:RisuModule = $state({
        name: '',
        description: '',
        id: v4(),
    })
    let mode = $state(0)
    let editModuleIndex = $state(-1)
    let converting = $state(false)

    function isGlobal(rmodule: RisuModule) {
        return DBState.db.enabledModules.includes(rmodule.id)
    }

    function isIntegrated(rmodule: RisuModule) {
        return !!rmodule.namespace
            && !!DBState.db.moduleIntergration?.split(',').map((s) => s.trim()).includes(rmodule.namespace)
    }

    function toggleGlobal(rmodule: RisuModule) {
        if (isGlobal(rmodule)) {
            DBState.db.enabledModules.splice(DBState.db.enabledModules.indexOf(rmodule.id), 1)
        } else {
            DBState.db.enabledModules.push(rmodule.id)
        }
        DBState.db.enabledModules = DBState.db.enabledModules
    }

    // Right-click: the ⋮ menu's own entries plus the globe toggle on the row.
    function moduleMenu(index: number, at: (run: (i: number) => void) => () => void): MenuEntry[] {
        const rmodule = DBState.db.modules[index]
        if (!rmodule) return []
        return [
            rmodule.mcp ? null : { id: 'edit', label: language.edit, icon: SquarePen, onSelect: at(openEditor) },
            { id: 'global', label: language.enableGlobal, icon: Globe, checked: isGlobal(rmodule), onSelect: at((i) => toggleGlobal(DBState.db.modules[i])) },
            rmodule.mcp ? null : { id: 'download', label: language.download, icon: Share2Icon, onSelect: at((i) => { void exportModuleAt(i) }) },
        ].filter(Boolean) as MenuEntry[]
    }

    function openEditor(index: number) {
        const rmodule = DBState.db.modules[index]
        if (!rmodule || rmodule.mcp) return
        tempModule = devDebugMode.enabled ? safeStructuredClone($state.snapshot(rmodule)) : rmodule
        editModuleIndex = index
        mode = 2
    }

    async function exportModuleAt(index: number) {
        const rmodule = DBState.db.modules[index]
        if (!rmodule || rmodule.mcp) return
        const sel = parseInt(await alertSelect([`CharX (${language.recommended})`, `RisuM (Legacy)`]))
        if (sel === 0) exportModule(rmodule)
        else exportModuleLegacy(rmodule)
    }

    async function removeModule(index: number) {
        const rmodule = DBState.db.modules[index]
        if (!rmodule) return
        const d = await alertConfirm(`${language.removeConfirm}` + rmodule.name)
        if (!d) return
        if (isGlobal(rmodule)) {
            DBState.db.enabledModules.splice(DBState.db.enabledModules.indexOf(rmodule.id), 1)
            DBState.db.enabledModules = DBState.db.enabledModules
        }
        DBState.db.modules = DBState.db.modules.filter((_, i) => i !== index)
        notifySuccess(language.moduleDeleted)
    }

    /** Rebuilds `db.modules` from the folder list's reported order/membership. Ids are untouched. */
    function applyPlacements(placements: FolderedItemPlacement[]) {
        const modules = DBState.db.modules
        const next = placements.map(({ index, folderId }) => ({ ...modules[index], folderId }))
        if (next.length !== modules.length) return
        DBState.db.modules = next
    }

    // Bulk actions from the list's selection mode (it already asked to confirm deletes).
    function removeModules(indexes: number[]) {
        const gone = new Set(indexes.map(i => DBState.db.modules[i]?.id).filter(Boolean))
        DBState.db.enabledModules = DBState.db.enabledModules.filter(id => !gone.has(id))
        DBState.db.modules = DBState.db.modules.filter((_, i) => !indexes.includes(i))
        notifySuccess(language.moduleDeleted)
    }

    function setGlobal(indexes: number[], on: boolean) {
        const ids = indexes.map(i => DBState.db.modules[i]?.id).filter(Boolean)
        const rest = DBState.db.enabledModules.filter(id => !ids.includes(id))
        DBState.db.enabledModules = on ? [...rest, ...ids] : rest
    }

    async function onModuleFilesDrop(e: DragEvent) {
        const files = Array.from(e.dataTransfer?.files ?? [])
        if (files.length === 0) return
        // Module files dropped here import as modules (not characters).
        e.preventDefault()
        e.stopPropagation()
        const read = await Promise.all(files.map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })))
        await importModuleFiles(read)
    }

    onDestroy(() => {
        refreshModules()
    })
</script>
{#if mode === 0}
    <SettingPage title={language.modules}>

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div ondragover={(e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.stopPropagation() } }} ondrop={onModuleFilesDrop}>
    <FolderedList
        folders={DBState.db.moduleFolders ?? []}
        itemFolderIds={DBState.db.modules.map(m => m.folderId)}
        itemSearchTexts={DBState.db.modules.map(m => `${m.name}\n${m.description ?? ''}`)}
        storageKey="risu-module-folders-collapsed"
        onSelect={openEditor}
        onItemsChange={applyPlacements}
        onFoldersChange={(next) => { DBState.db.moduleFolders = next }}
        onDelete={removeModule}
        itemMenuEntries={moduleMenu}
        itemAt={(i) => DBState.db.modules[i]}
        menuLabel={language.contextMenu.moduleMenu}
        sortStorageKey="risu-module-sort"
        sortModes={['custom', 'name']}
        itemSortKeys={(i) => ({ name: DBState.db.modules[i]?.name ?? '' })}
        selectable
        onBulkDelete={removeModules}
        bulkActions={(indexes) => [
            { label: `${language.enableGlobal}: ${language.organize.enable}`, icon: Globe, onclick: () => setGlobal(indexes, true) },
            { label: `${language.enableGlobal}: ${language.organize.disable}`, icon: GlobeLock, onclick: () => setGlobal(indexes, false) },
        ]}
    >
        {#snippet actions()}
            <ShButton size="sm" onclick={() => {
                tempModule = { name: '', description: '', id: v4() }
                mode = 1
            }}><PlusIcon />{language.createModule}</ShButton>
            <ShButton size="sm" variant="outline" onclick={() => importModule()}><HardDriveUpload />{language.importModule}</ShButton>
            <ShButton size="sm" variant="outline" onclick={() => protonImportDialogOpen.set(true)} title={language.protonImport} aria-label={language.protonImport}><CloudDownload /></ShButton>
            <ShButton size="sm" variant="outline" onclick={() => importMCPModule()} title="MCP"><Waypoints /></ShButton>
        {/snippet}
        {#snippet itemContent(index)}
            {@const rmodule = DBState.db.modules[index]}
            {#if rmodule.mcp}
                <Waypoints size={18} class="shrink-0 text-textcolor2" />
            {/if}
            <div class="flex flex-col min-w-0 grow">
                <span class="text-textcolor truncate">{rmodule.name}</span>
                <span class="text-xs text-textcolor2 truncate">{rmodule.description || 'No description provided'}</span>
            </div>
            <button class="no-sort shrink-0 p-1 cursor-pointer {isGlobal(rmodule) ? 'text-primary' : isIntegrated(rmodule) ? 'text-amber-500 hover:text-primary' : 'text-textcolor2 hover:text-primary'}"
                use:tooltip={language.enableGlobal}
                onclick={(e) => { e.stopPropagation(); toggleGlobal(rmodule) }}>
                <Globe size={18}/>
            </button>
        {/snippet}
        {#snippet itemMenu(index)}
            {@const rmodule = DBState.db.modules[index]}
            {#if !rmodule.mcp}
                <ShDropdownMenuItem onSelect={() => openEditor(index)}><SquarePen /><span>{language.edit}</span></ShDropdownMenuItem>
                <ShDropdownMenuItem onSelect={() => { void import('src/ts/revisionPicker').then(m => m.applyRevision('module', index)) }}><SquarePen /><span>{DBState.db.language === 'ko' ? '연결 유지하고 모듈 업데이트' : 'Update module and keep links'}</span></ShDropdownMenuItem>
                <ShDropdownMenuItem onSelect={() => exportModuleAt(index)}><Share2Icon /><span>{language.download}</span></ShDropdownMenuItem>
            {/if}
        {/snippet}
    </FolderedList>
    </div>
    {#if DBState.db.modules.length === 0}
        <div class="text-textcolor2 p-3">{language.noModules}</div>
    {/if}

    </SettingPage>
{:else if mode === 1}
    <SettingPage title={language.createModule}>
    {#if devDebugMode.enabled}
        <div class="mb-3">
            <ShButton size="sm" variant="outline" onclick={() => { mode = 0 }}>
                <ArrowLeftIcon size={15} /><span>{language.cancel}</span>
            </ShButton>
        </div>
    {/if}
    <ModuleMenu bind:currentModule={tempModule}/>
    {#if devDebugMode.enabled && !tempModule.name.trim()}
        <p class="text-xs text-amber-400 mt-4">{DBState.db.language === 'ko' ? '모듈 이름을 입력해야 저장할 수 있습니다.' : 'Enter a module name to save.'}</p>
    {/if}
    <ShButton variant="primary" className="mt-6 w-full" disabled={devDebugMode.enabled && !tempModule.name.trim()} onclick={() => {
        DBState.db.modules.push(tempModule)
        notifySuccess(language.moduleCreated)
        mode = 0
    }}>{language.createModule}</ShButton>
    </SettingPage>
{:else if mode === 2}
    <SettingPage title={language.editModule}>
    {#if devDebugMode.enabled}
        <div class="mb-3">
            <ShButton size="sm" variant="outline" onclick={() => { mode = 0 }}>
                <ArrowLeftIcon size={15} /><span>{language.cancel}</span>
            </ShButton>
        </div>
    {/if}
    <ModuleMenu bind:currentModule={tempModule}/>
    {#if devDebugMode.enabled}
        {#if !tempModule.name.trim()}
            <p class="text-xs text-amber-400 mt-4">{DBState.db.language === 'ko' ? '모듈 이름을 입력해야 저장할 수 있습니다.' : 'Module name cannot be empty.'}</p>
        {/if}
        <div class="flex gap-2 mt-6">
            <ShButton variant="outline" className="flex-1" onclick={() => { mode = 0 }}>{language.cancel}</ShButton>
            <ShButton variant="primary" className="flex-1" disabled={!tempModule.name.trim()} onclick={() => {
                DBState.db.modules[editModuleIndex] = tempModule
                notifySuccess(language.moduleUpdated)
                mode = 0
            }}>{language.editModule}</ShButton>
        </div>
        <ShButton variant="outline" className="mt-2 w-full" disabled={converting || !tempModule.name.trim()} onclick={async () => {
            if(converting){
                return
            }
            converting = true
            try {
                const char = convertModuleToCharacter(await hydrateModuleAssets(tempModule))
                DBState.db.characters.push(char)
                checkCharOrder()
                notifySuccess(language.successfullyConverted)
            } catch (error) {
                alertError(`${error}`)
            } finally {
                converting = false
            }
        }}>{language.convertToCharacter}</ShButton>
    {:else if tempModule.name !== ''}
        <ShButton variant="primary" className="mt-6 w-full" onclick={() => {
            DBState.db.modules[editModuleIndex] = tempModule
            notifySuccess(language.moduleUpdated)
            mode = 0
        }}>{language.editModule}</ShButton>
        <ShButton variant="outline" className="mt-2 w-full" disabled={converting} onclick={async () => {
            if(converting){
                return
            }
            converting = true
            try {
                // Hydrate first: copying the descriptor would make the new
                // character share the module's manifest, so editing one would
                // change the other until the next reload.
                const char = convertModuleToCharacter(await hydrateModuleAssets(tempModule))
                DBState.db.characters.push(char)
                checkCharOrder()
                notifySuccess(language.successfullyConverted)
            } catch (error) {
                alertError(`${error}`)
            } finally {
                converting = false
            }
        }}>{language.convertToCharacter}</ShButton>
    {/if}
    </SettingPage>
{/if}
