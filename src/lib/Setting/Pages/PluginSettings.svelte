<script lang="ts">
    import { publicResource } from 'src/ts/web/standalone'
    import { PlusIcon, LinkIcon, CodeXmlIcon, PowerIcon, PowerOffIcon, ShieldIcon, HardDriveUploadIcon, CloudDownloadIcon, Share2Icon, ActivityIcon, RefreshCwIcon, ShieldAlertIcon, RotateCcwIcon, ArrowUpDownIcon } from "@lucide/svelte";
    import { protonImportDialogOpen } from "src/ts/proton/protonImport";
    import { language } from "src/lang";
    import SettingPage from "src/lib/UI/GUI/SettingPage.svelte";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import ShDropdownMenuItem from "src/lib/UI/GUI/ShDropdownMenuItem.svelte";
    import FolderedList, { type FolderedItemPlacement } from "src/lib/UI/FolderedList.svelte";
    import { alertConfirm, alertMd, alertSelect, notifySuccess } from "src/ts/alert";
    import { TriangleAlert } from '@lucide/svelte';
    import ShAlert from "src/lib/UI/GUI/ShAlert.svelte";

    import { DBState, SafeModeStore, hotReloading } from "src/ts/stores.svelte";
    import { checkPluginUpdate, importPlugin, importPluginFiles, loadPlugins, updatePlugin } from "src/ts/plugins/plugins.svelte";
    import { downloadFile, requestImmediateSave } from "src/ts/globalApi.svelte";
    import { pluginExportFileName } from "src/ts/plugins/pluginExport";
    import { getV3PluginRuntimeCounts, resetPluginPermission } from "src/ts/plugins/apiV3/v3.svelte";
    import { enterSafeMode, exitSafeMode } from "src/ts/plugins/safeMode";
    import {
        computePluginHealth,
        pluginProfilerState,
        publishPluginProfiler,
        resetPluginProfiler,
        type PluginHealthLevel,
    } from "src/ts/plugins/profiler.svelte";
    import { onMount } from "svelte";
    import TextInput from "src/lib/UI/GUI/TextInput.svelte";
    import NumberInput from "src/lib/UI/GUI/NumberInput.svelte";
    import SelectInput from "src/lib/UI/GUI/SelectInput.svelte";
    import OptionInput from "src/lib/UI/GUI/OptionInput.svelte";
    import CheckInput from "src/lib/UI/GUI/CheckInput.svelte";
    import TextAreaInput from "src/lib/UI/GUI/TextAreaInput.svelte";
    import { hotReloadPluginFiles } from "src/ts/plugins/apiV3/developMode";
    import * as pluginStorageStore from "src/ts/plugins/pluginStorageStore";
    import type { MenuEntry } from "src/lib/UI/ContextMenu/menuModel";
    import { SlidersHorizontalIcon } from "@lucide/svelte";
    import PluginOrderModal from "src/lib/Others/PluginOrderModal.svelte";

    // Plugins are keyed by name (no id); track expanded parameter panels by name.
    let showParams = $state<string[]>([])
    let showOrder = $state(false)

    function toggleParams(index: number) {
        const name = DBState.db.plugins[index]?.name
        if (!name) return
        showParams = showParams.includes(name) ? showParams.filter(n => n !== name) : [...showParams, name]
    }

    function hasParams(plugin: typeof DBState.db.plugins[number]) {
        return plugin.version !== 1 && Object.keys(plugin.arguments ?? {}).filter((k) => !k.startsWith("hidden_")).length > 0
    }

    // V3 plugins always have a detail panel (the storage access switch).
    function hasPanel(plugin: typeof DBState.db.plugins[number]) {
        return hasParams(plugin) || plugin.version === '3.0'
    }

    const FULL_STORAGE_WARN_BYTES = 100 * 1024 * 1024
    function storageSizeText(bytes: number) {
        return bytes >= 1024 * 1024
            ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
            : `${Math.ceil(bytes / 1024)} KB`
    }
    function fullStorageGuideUrl() {
        const lang = DBState.db.language === 'ko' ? 'ko' : 'en'
        return `https://github.com/PocketRisu/PocketRisu/blob/main/docs/${lang}/plugin-storage.md`
    }

    function togglePlugin(index: number) {
        const plugin = DBState.db.plugins[index]
        plugin.enabled = !plugin.enabled
        DBState.db.plugins[index] = plugin
        loadPlugins()
        void requestImmediateSave()
    }

    // Right-click: the row's panel toggle and power switch, then the ⋮ menu's entries.
    function pluginMenu(index: number, at: (run: (i: number) => void) => () => void): MenuEntry[] {
        const plugin = DBState.db.plugins[index]
        if (!plugin) return []
        const t = language.contextMenu
        return [
            hasPanel(plugin) ? { id: 'settings', label: showParams.includes(plugin.name) ? t.hideSettings : t.showSettings, icon: SlidersHorizontalIcon, onSelect: at(toggleParams) } : null,
            { id: 'enabled', label: t.turnOn, icon: PowerIcon, checked: !!plugin.enabled, onSelect: at(togglePlugin) },
            { id: 'download', label: language.download, icon: Share2Icon, onSelect: at((i) => { void downloadPlugin(i) }) },
            { id: 'reset-permission', label: language.resetPluginPermission, icon: ShieldIcon, onSelect: at((i) => { void resetPermission(i) }) },
        ].filter(Boolean) as MenuEntry[]
    }

    async function resetPermission(index: number) {
        const plugin = DBState.db.plugins[index]
        const label = plugin.displayName ?? plugin.name
        if (!await alertConfirm(language.resetPluginPermissionConfirm.replace("{}", label))) return
        await resetPluginPermission(plugin.name)
        notifySuccess(language.resetPluginPermissionDone.replace("{}", label))
    }

    // The installed script only (arguments and storage stay out), re-importable as .js.
    async function downloadPlugin(index: number) {
        const plugin = DBState.db.plugins[index]
        if (!plugin?.script) return
        await downloadFile(pluginExportFileName(plugin.name), plugin.script)
        notifySuccess(language.successExport)
    }

    async function removePlugin(index: number) {
        const plugin = DBState.db.plugins[index]
        if (!plugin) return
        if (!await alertConfirm(language.removeConfirm + (plugin.displayName ?? plugin.name))) return
        if (DBState.db.currentPluginProvider === plugin.name) {
            DBState.db.currentPluginProvider = "";
        }
        DBState.db.plugins = (DBState.db.plugins ?? []).filter((_, i) => i !== index)
        loadPlugins()
        void requestImmediateSave()
    }

    /** Rebuilds `db.plugins` from the folder list's reported order/membership. */
    function applyPlacements(placements: FolderedItemPlacement[]) {
        const plugins = DBState.db.plugins
        const next = placements.map(({ index, folderId }) => ({ ...plugins[index], folderId }))
        if (next.length !== plugins.length) return
        DBState.db.plugins = next
        void requestImmediateSave()
    }

    // Dropped .js/.ts files install as plugins, one by one through importPlugin's checks.
    let pluginDropActive = $state(false)
    function isFileDrag(e: DragEvent) {
        return !!e.dataTransfer?.types.includes('Files')
    }
    async function onPluginFilesDrop(e: DragEvent) {
        if (!isFileDrag(e)) return
        e.preventDefault()
        e.stopPropagation()
        pluginDropActive = false
        const files = Array.from(e.dataTransfer.files).filter(f => /\.(js|ts)$/i.test(f.name))
        if (files.length === 0) return
        const read = await Promise.all(files.map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })))
        await importPluginFiles(read)
    }

    async function openDevTools() {
        const v = parseInt(await alertSelect([
            "Import plugin with hot reload",
            "Download plugin template",
            language.cancel
        ]))
        switch(v){
            case 0:
                await hotReloadPluginFiles()
                break;
            case 1:{
                const a = document.createElement('a');
                a.href = publicResource('plugin_start.7z');
                a.download = 'plugin_starter.7z';
                document.body.appendChild(a);
            }
        }
    }

    // Device-only plugin data (bottom section).
    import { runDeviceStorageExport, runDeviceStorageImport, type DeviceStorageImportSummary } from "src/ts/plugins/deviceStorageTransfer";
    import { notifyError as notifyDeviceDataError } from "src/ts/alert";
    let deviceDataResult = $state<DeviceStorageImportSummary | null>(null)
    let deviceDataBusy = $state(false)
    let profilerOpen = $state(false)
    let profilerRefreshTick = $state(0)
    const ko = $derived(DBState.db.language === 'ko')

    onMount(() => {
        publishPluginProfiler()
    })

    const profilerRows = $derived.by(() => {
        void profilerRefreshTick
        void pluginProfilerState.updatedAt
        const byName = new Map(pluginProfilerState.snapshot.map(m => [m.name, m]))
        const installed = DBState.db.plugins ?? []
        const seen = new Set<string>()
        const rows = []
        for (const p of installed) {
            seen.add(p.name)
            const m = byName.get(p.name)
            const runtime = p.version === '3.0' ? getV3PluginRuntimeCounts(p.name) : { listeners: 0, liveInstances: 0, pendingCallbacks: 0, callsInFlight: 0, activeStreams: 0 }
            const metric = m ?? {
                name: p.name,
                apiVersion: String(p.version ?? '3.0'),
                status: p.enabled ? 'stopped' as const : 'stopped' as const,
                scriptBytes: (p.script?.length ?? 0) * 2,
                loadMs: 0,
                apiCalls: 0,
                callbackCalls: 0,
                totalExecMs: 0,
                maxExecMs: 0,
                errors: 0,
                lastError: null,
                lastErrorAt: null,
                loadedAt: null,
            }
            const health: PluginHealthLevel = metric.status === 'stopped' && !metric.errors
                ? 'healthy'
                : computePluginHealth(metric, runtime)
            rows.push({
                displayName: p.displayName ?? p.name,
                enabled: !!p.enabled,
                metric,
                runtime,
                health,
            })
        }
        for (const m of pluginProfilerState.snapshot) {
            if (seen.has(m.name)) continue
            const runtime = getV3PluginRuntimeCounts(m.name)
            rows.push({
                displayName: m.name,
                enabled: false,
                metric: m,
                runtime,
                health: computePluginHealth(m, runtime),
            })
        }
        return rows
    })

    const profilerIssues = $derived(profilerRows.filter(r => r.health !== 'healthy').length)

    function refreshProfiler() {
        publishPluginProfiler()
        profilerRefreshTick += 1
    }

    async function handleSafeModeToggle() {
        if ($SafeModeStore) {
            await exitSafeMode()
            return
        }
        const ok = await alertConfirm(
            ko
                ? '안전모드로 재시작할까요? 모든 플러그인과 커스텀 CSS를 일시적으로 건너뛰며, 기존 설정은 삭제되지 않습니다.'
                : 'Restart in Safe Mode? All plugins and custom CSS will be skipped temporarily without erasing your settings.'
        )
        if (!ok) return
        await enterSafeMode()
    }

    function healthBadgeLabel(health: PluginHealthLevel, status: string) {
        if (health === 'error') return ko ? '오류' : 'Error'
        if (health === 'slow') return ko ? '느림' : 'Slow'
        if (health === 'warning') return ko ? '주의' : 'Warning'
        if (status === 'running') return ko ? '실행 중' : 'Running'
        return ko ? '대기' : 'Idle'
    }

    function healthBadgeClass(health: PluginHealthLevel, status: string) {
        if (health === 'error') return 'bg-red-500/20 text-red-400 border-red-500/40'
        if (health === 'slow') return 'bg-amber-500/20 text-amber-300 border-amber-500/40'
        if (health === 'warning') return 'bg-yellow-500/20 text-yellow-300 border-yellow-500/40'
        if (status === 'running') return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
        return 'bg-darkbutton text-textcolor2 border-darkborderc'
    }
    async function deviceDataRun(kind: 'export' | 'import') {
        if (deviceDataBusy) return
        deviceDataBusy = true
        try {
            if (kind === 'export') await runDeviceStorageExport()
            else {
                const result = await runDeviceStorageImport((DBState.db.plugins ?? []).map((p) => p.name))
                if (result) deviceDataResult = result
            }
        } catch (error) {
            notifyDeviceDataError(error)
        } finally {
            deviceDataBusy = false
        }
    }
</script>

<SettingPage title={language.plugin}>
<ShAlert variant="warning" className="mb-4">
    {#snippet icon()}<TriangleAlert />{/snippet}
    {language.pluginWarn}
</ShAlert>

<div class="mb-4 rounded-lg border border-darkborderc bg-darkbg/60 p-3 flex flex-col gap-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
            <ShieldAlertIcon size={17} class={$SafeModeStore ? 'text-amber-400 shrink-0' : 'text-textcolor2 shrink-0'} />
            <div class="flex flex-col min-w-0">
                <span class="text-sm font-semibold text-textcolor">
                    {ko ? '안전모드 및 플러그인 상태 점검' : 'Safe Mode & Plugin Health Profiler'}
                </span>
                <span class="text-xs text-textcolor2">
                    {$SafeModeStore
                        ? (ko ? '현재 안전모드로 실행 중입니다. 문제가 된 플러그인을 끈 뒤 일반 모드로 재시작하세요.' : 'Running in Safe Mode. Disable problematic plugins and restart normally.')
                        : (ko ? '플러그인 충돌이나 프리징 시 설정을 유지한 채 안전모드로 복구하거나, 로드·실행 지표를 확인할 수 있어요.' : 'Recover from plugin freezes in Safe Mode or inspect load times, API calls, and errors.')}
                </span>
            </div>
        </div>
        <div class="flex flex-wrap items-center gap-2">
            <ShButton size="sm" variant={$SafeModeStore ? 'default' : 'outline'} onclick={handleSafeModeToggle}>
                <ShieldAlertIcon size={14} />
                {$SafeModeStore ? (ko ? '일반 모드로 재시작' : 'Exit Safe Mode') : (ko ? '안전모드로 재시작' : 'Restart in Safe Mode')}
            </ShButton>
            <ShButton size="sm" variant="outline" onclick={() => { profilerOpen = !profilerOpen; if (profilerOpen) refreshProfiler() }}>
                <ActivityIcon size={14} />
                {ko ? '프로파일러' : 'Profiler'}
                {#if profilerIssues > 0}
                    <span class="ml-1 rounded-full bg-red-500/20 px-1.5 py-0.2 text-[11px] font-bold text-red-400">{profilerIssues}</span>
                {/if}
            </ShButton>
        </div>
    </div>

    {#if profilerOpen}
        <div class="border-t border-darkborderc pt-3 flex flex-col gap-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <span class="text-xs text-textcolor2">
                    {ko
                        ? `총 ${profilerRows.length}개 플러그인 · 로드 시간 ≥1000ms 또는 최대 실행 ≥500ms 시 '느림'으로 표시됩니다.`
                        : `${profilerRows.length} plugin(s) · Marked slow when load ≥1000ms or max call ≥500ms.`}
                </span>
                <div class="flex items-center gap-1.5">
                    <ShButton size="sm" variant="outline" onclick={refreshProfiler}>
                        <RefreshCwIcon size={13} />{ko ? '새로고침' : 'Refresh'}
                    </ShButton>
                    <ShButton size="sm" variant="outline" onclick={() => { resetPluginProfiler(); profilerRefreshTick += 1 }}>
                        <RotateCcwIcon size={13} />{ko ? '초기화' : 'Reset'}
                    </ShButton>
                </div>
            </div>
            {#if profilerRows.length === 0}
                <span class="text-xs text-textcolor2 py-2">{ko ? '측정된 플러그인 지표가 없습니다.' : 'No plugin metrics recorded yet.'}</span>
            {:else}
                <div class="overflow-x-auto rounded-md border border-darkborderc">
                    <table class="w-full text-left text-xs border-collapse">
                        <thead class="bg-darkbutton/60 text-textcolor2">
                            <tr>
                                <th class="px-2.5 py-1.5 font-medium">{ko ? '플러그인' : 'Plugin'}</th>
                                <th class="px-2.5 py-1.5 font-medium">{ko ? '상태' : 'Status'}</th>
                                <th class="px-2.5 py-1.5 font-medium text-right">{ko ? '로드' : 'Load'}</th>
                                <th class="px-2.5 py-1.5 font-medium text-right">{ko ? '호출 (API/CB)' : 'Calls (API/CB)'}</th>
                                <th class="px-2.5 py-1.5 font-medium text-right">{ko ? '최대 실행' : 'Max ms'}</th>
                                <th class="px-2.5 py-1.5 font-medium text-right">{ko ? '리스너/객체' : 'Listeners/Refs'}</th>
                                <th class="px-2.5 py-1.5 font-medium text-right">{ko ? '오류' : 'Errors'}</th>
                            </tr>
                        </thead>
                        <tbody class="divide-y divide-darkborderc">
                            {#each profilerRows as row (row.metric.name)}
                                <tr class="hover:bg-darkbutton/30">
                                    <td class="px-2.5 py-1.5 max-w-[200px]">
                                        <div class="flex items-center gap-1.5 min-w-0">
                                            <span class="truncate font-medium text-textcolor" title={row.displayName}>{row.displayName}</span>
                                            <span class="text-[10px] px-1 rounded border border-darkborderc text-textcolor2 shrink-0">V{row.metric.apiVersion}</span>
                                        </div>
                                        {#if row.metric.lastError}
                                            <div class="text-[11px] text-red-400 truncate mt-0.5" title={row.metric.lastError}>{row.metric.lastError}</div>
                                        {/if}
                                    </td>
                                    <td class="px-2.5 py-1.5 whitespace-nowrap">
                                        <span class="inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium {healthBadgeClass(row.health, row.metric.status)}">
                                            {healthBadgeLabel(row.health, row.metric.status)}
                                        </span>
                                    </td>
                                    <td class="px-2.5 py-1.5 text-right tabular-nums text-textcolor2">
                                        {row.metric.loadMs > 0 ? `${row.metric.loadMs.toFixed(1)}ms` : '—'}
                                    </td>
                                    <td class="px-2.5 py-1.5 text-right tabular-nums text-textcolor2">
                                        {row.metric.apiCalls} / {row.metric.callbackCalls}
                                    </td>
                                    <td class="px-2.5 py-1.5 text-right tabular-nums {row.metric.maxExecMs >= 500 ? 'text-amber-300 font-semibold' : 'text-textcolor2'}">
                                        {row.metric.maxExecMs > 0 ? `${row.metric.maxExecMs.toFixed(1)}ms` : '—'}
                                    </td>
                                    <td class="px-2.5 py-1.5 text-right tabular-nums text-textcolor2">
                                        {row.runtime.listeners} / {row.runtime.liveInstances}
                                    </td>
                                    <td class="px-2.5 py-1.5 text-right tabular-nums {row.metric.errors > 0 ? 'text-red-400 font-semibold' : 'text-textcolor2'}">
                                        {row.metric.errors}
                                    </td>
                                </tr>
                            {/each}
                        </tbody>
                    </table>
                </div>
            {/if}
        </div>
    {/if}
</div>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="rounded-md {pluginDropActive ? 'ring-2 ring-primary' : ''}"
    ondragover={(e) => { if (isFileDrag(e)) { e.preventDefault(); e.stopPropagation(); pluginDropActive = true } }}
    ondragleave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) pluginDropActive = false }}
    ondrop={onPluginFilesDrop}>
{#if pluginDropActive}
    <div class="text-sm text-textcolor2 text-center py-2">{language.organize.dropPlugins}</div>
{/if}
<FolderedList
    folders={DBState.db.pluginFolders ?? []}
    itemFolderIds={(DBState.db.plugins ?? []).map(p => p.folderId)}
    itemSearchTexts={(DBState.db.plugins ?? []).map(p => `${p.displayName ?? ''}\n${p.name}`)}
    storageKey="risu-plugin-folders-collapsed"
    onSelect={toggleParams}
    isExpanded={(index) => hasPanel(DBState.db.plugins[index]) && showParams.includes(DBState.db.plugins[index].name)}
    onItemsChange={applyPlacements}
    onFoldersChange={(next) => { DBState.db.pluginFolders = next; void requestImmediateSave() }}
    onDelete={removePlugin}
    itemMenuEntries={pluginMenu}
    itemAt={(i) => DBState.db.plugins[i]}
    menuLabel={language.contextMenu.pluginMenu}
>
    {#snippet actions()}
        <ShButton size="sm" onclick={() => importPlugin()}><HardDriveUploadIcon />{language.pluginImport}</ShButton>
        <ShButton size="sm" variant="outline" onclick={() => protonImportDialogOpen.set(true)} title={language.protonImport} aria-label={language.protonImport}><CloudDownloadIcon /></ShButton>
        <ShButton size="sm" variant="outline" onclick={openDevTools} title={language.pluginDevTools}><CodeXmlIcon /></ShButton>
        {#if (DBState.db.plugins?.filter((p) => p.version === '3.0').length ?? 0) > 1}
            <ShButton size="sm" variant="outline" onclick={() => { showOrder = true }} title={language.pluginLoadOrder} aria-label={language.pluginLoadOrder}><ArrowUpDownIcon /></ShButton>
        {/if}
    {/snippet}
    {#snippet itemContent(index)}
        {@const plugin = DBState.db.plugins[index]}
        <div class="flex flex-col min-w-0 grow">
            <div class="flex items-center gap-2 min-w-0">
                <span class="text-textcolor truncate">{plugin.displayName ?? plugin.name}</span>
                {#if hotReloading.includes(plugin.name)}
                    <span class="text-xs rounded bg-amber-700 px-2 py-0.5 text-white shrink-0">Hot</span>
                {/if}
                {#if DBState.db.bundledPlugins?.[plugin.name]?.state === 'installed'}
                    <span class="text-xs rounded border border-darkborderc px-2 py-0.5 text-textcolor2 shrink-0" title={language.notifications.bundledPluginHint}>{language.notifications.bundledPlugin}</span>
                {/if}
                <span class="grow"></span>
                {#if plugin.version === 2 || plugin.version === "2.1"}
                    <button class="no-sort text-yellow-400 cursor-pointer shrink-0" onclick={(e) => { e.stopPropagation(); alertMd(language.pluginV2Warning) }}>
                        <TriangleAlert size={18}/>
                    </button>
                {/if}
                {#if plugin.customLink}
                    {#each plugin.customLink as link}
                        {#if typeof link.link === "string" && (link.link.startsWith("http://") || link.link.startsWith("https://"))}
                            <a href={link.link} target="_blank" rel="nofollow noopener noreferrer"
                                class="no-sort text-textcolor2 hover:text-textcolor cursor-pointer shrink-0"
                                title={link.hoverText} onclick={(e) => e.stopPropagation()}>
                                <LinkIcon size={18}/>
                            </a>
                        {/if}
                    {/each}
                {/if}
                {#if plugin.updateURL}
                    {#await checkPluginUpdate(plugin) then updateInfo}
                        {#if updateInfo}
                            <button class="no-sort text-green-400 cursor-pointer shrink-0" title={language.pluginUpdateFoundInstallIt}
                                onclick={async (e) => {
                                    e.stopPropagation()
                                    if (await alertConfirm(language.pluginUpdateFoundInstallIt)) updatePlugin(plugin)
                                }}>
                                <PlusIcon size={18}/>
                            </button>
                        {/if}
                    {/await}
                {/if}
                <button class="no-sort shrink-0 cursor-pointer {plugin.enabled ? 'text-textcolor' : 'text-textcolor2'} hover:text-primary"
                    onclick={(e) => { e.stopPropagation(); togglePlugin(index) }}>
                    {#if plugin.enabled}<PowerIcon size={18}/>{:else}<PowerOffIcon size={18}/>{/if}
                </button>
            </div>
            {#if plugin.version === 1}
                <span class="text-draculared text-xs">
                    {language.pluginVersionWarn
                        .replace("{{plugin_version}}", "API V1")
                        .replace("{{required_version}}", "API V3")}
                </span>
            {/if}
        </div>
    {/snippet}
    {#snippet itemPanel(index)}
        {@const plugin = DBState.db.plugins[index]}
        <div class="flex flex-col bg-dark-900/50 p-3 rounded-md">
            {#if plugin.version === '3.0'}
                {@const storageBytes = pluginStorageStore.totalBytes()}
                <div class="flex items-center">
                    <CheckInput bind:check={DBState.db.plugins[index].nodeOnlyFullStorageAccess} name={language.pluginFullStorageAccess} />
                </div>
                <span class="mt-1 text-sm text-textcolor2">
                    {language.pluginFullStorageAccessDesc.replace('{}', storageSizeText(storageBytes))}
                    <a href={fullStorageGuideUrl()} target="_blank" rel="nofollow noopener noreferrer" class="text-link hover:underline">{language.pluginFullStorageAccessGuide}</a>
                </span>
                {#if storageBytes >= FULL_STORAGE_WARN_BYTES}
                    <span class="mt-1 text-sm text-draculared">{language.pluginFullStorageAccessLarge}</span>
                {/if}
                {#if hasParams(plugin)}
                    <div aria-hidden="true" class="w-full border-t border-darkborderc mt-4"></div>
                {/if}
            {/if}
            {#each Object.keys(plugin.arguments ?? {}) as arg}
                {#if !arg.startsWith("hidden_")}
                    {#if typeof(plugin?.argMeta?.[arg]?.divider) === 'string'}
                        {#if plugin?.argMeta?.[arg]?.divider}
                            <div class="flex items-center mt-6">
                                <div aria-hidden="true" class="w-full border-t border-darkborderc"></div>
                                <div class="relative flex justify-center">
                                    <span class="px-2 text-sm text-textarea text-nowrap">{plugin?.argMeta?.[arg]?.divider}</span>
                                </div>
                                <div aria-hidden="true" class="w-full border-t border-darkborderc"></div>
                            </div>
                        {:else}
                            <div aria-hidden="true" class="w-full border-t border-darkborderc mt-6"></div>
                        {/if}
                    {/if}
                    <span class="mb-2 mt-6">{plugin?.argMeta?.[arg]?.name || arg}</span>
                    {#if plugin?.argMeta?.[arg]?.description}
                        <span class="mb-2 text-sm text-textcolor2">{plugin?.argMeta?.[arg]?.description}</span>
                    {/if}
                    {#if Array.isArray(plugin.arguments[arg])}
                        <SelectInput
                            className="mt-2 mb-4"
                            bind:value={
                                DBState.db.plugins[index].realArg[arg] as string
                            }
                        >
                            {#each plugin.arguments[arg] as a}
                                <OptionInput value={a}>{a}</OptionInput>
                            {/each}
                        </SelectInput>
                    {:else if plugin.arguments[arg] === "string"}

                        {#if plugin?.argMeta?.[arg]?.textarea}
                            <TextAreaInput
                                className="mt-2"
                                bind:value={
                                    DBState.db.plugins[index].realArg[arg] as string
                                }
                                placeholder={plugin?.argMeta?.[arg]?.placeholder}
                            />
                        {:else if plugin?.argMeta?.[arg]?.radio}
                            {#each plugin?.argMeta?.[arg]?.radio?.split(",") as radioOption}
                                <CheckInput
                                    check={DBState.db.plugins[index].realArg[arg] === (radioOption.split('|').at(-1))}
                                    onChange={(e) => {
                                        if(e){
                                            DBState.db.plugins[index].realArg[arg] = (radioOption.split('|').at(-1))
                                        }
                                    }}
                                    margin={false}
                                    name={radioOption.split('|').at(0)}
                                />
                            {/each}
                        {:else}
                            <TextInput
                                className="mt-2"
                                bind:value={
                                    DBState.db.plugins[index].realArg[arg] as string
                                }
                                placeholder={plugin?.argMeta?.[arg]?.placeholder}
                            />
                        {/if}
                    {:else if plugin.arguments[arg] === "int"}
                        {#if plugin?.argMeta?.[arg]?.checkbox}
                            <CheckInput
                                check={DBState.db.plugins[index].realArg[arg] === '1'}
                                onChange={(e) => {
                                    DBState.db.plugins[index].realArg[arg] = e ? '1' : '0'
                                }}
                                margin={false}
                                name={
                                    plugin?.argMeta?.[arg]?.checkbox === '1' ? language.enable : plugin?.argMeta?.[arg]?.checkbox
                                }
                            />
                        {:else if plugin?.argMeta?.[arg]?.radio}
                            {#each plugin?.argMeta?.[arg]?.radio?.split(",") as radioOption}
                                <CheckInput
                                    check={DBState.db.plugins[index].realArg[arg] === parseInt(radioOption.split('|').at(-1))}
                                    onChange={(e) => {
                                        if(e){
                                            DBState.db.plugins[index].realArg[arg] = parseInt(radioOption.split('|').at(-1))
                                        }
                                    }}
                                    margin={false}
                                    name={radioOption.split('|').at(0)}
                                />
                            {/each}
                        {:else}
                            <NumberInput
                                className="mt-2"
                                bind:value={
                                    DBState.db.plugins[index].realArg[arg] as number
                                }
                                placeholder={plugin?.argMeta?.[arg]?.placeholder}
                            />
                        {/if}
                    {/if}
                {/if}
            {/each}
        </div>
    {/snippet}
    {#snippet itemMenu(index)}
        <ShDropdownMenuItem onSelect={() => downloadPlugin(index)}><Share2Icon /><span>{language.download}</span></ShDropdownMenuItem>
        <ShDropdownMenuItem onSelect={() => resetPermission(index)}><ShieldIcon /><span>{language.resetPluginPermission}</span></ShDropdownMenuItem>
    {/snippet}
</FolderedList>
</div>
{#if !DBState.db.plugins || DBState.db.plugins.length === 0}
    <span class="text-textcolor2 p-3">{language.noPlugins}</span>
{/if}
<div class="mt-6 pt-3 border-t border-darkborderc flex flex-col gap-2">
    <span class="text-textcolor font-semibold">{language.pluginDeviceData.title}</span>
    <span class="text-textcolor2 text-sm">{language.pluginDeviceData.desc}</span>
    <div class="flex gap-2">
        <ShButton size="sm" variant="outline" disabled={deviceDataBusy} onclick={() => deviceDataRun('export')}>{language.pluginDeviceData.export}</ShButton>
        <ShButton size="sm" variant="outline" disabled={deviceDataBusy} onclick={() => deviceDataRun('import')}>{language.pluginDeviceData.import}</ShButton>
    </div>
    {#if deviceDataResult}
        <div class="text-textcolor2 text-sm flex flex-col">
            <span class="text-textcolor">{language.pluginDeviceData.resultTitle}</span>
            <span>{language.pluginDeviceData.written(deviceDataResult.written)}</span>
            {#if deviceDataResult.skippedExisting}<span>{language.pluginDeviceData.skippedExisting(deviceDataResult.skippedExisting)}</span>{/if}
            {#if deviceDataResult.skippedNotInstalled}<span>{language.pluginDeviceData.skippedNotInstalled(deviceDataResult.skippedNotInstalled)}</span>{/if}
            {#if deviceDataResult.skippedDuplicate}<span>{language.pluginDeviceData.skippedDuplicate(deviceDataResult.skippedDuplicate)}</span>{/if}
            {#if deviceDataResult.failed}<span class="text-draculared">{language.pluginDeviceData.failed(deviceDataResult.failed)}</span>{/if}
            {#if deviceDataResult.notInstalled.length}
                <span>{language.pluginDeviceData.notInstalledList} {deviceDataResult.notInstalled.map((p) => p ?? language.pluginDeviceData.unassigned).join(', ')}</span>
            {/if}
        </div>
    {/if}
</div>
{#if showOrder}
    <PluginOrderModal onclose={() => { showOrder = false }} />
{/if}
</SettingPage>
