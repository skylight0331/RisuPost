<script lang="ts">
    // Chat module picker. Grouped by folder; folder management lives in
    // Settings → Modules. Each row has two scope buttons: chat scope and
    // character scope. Globally enabled modules show a globe instead.
    import { ChevronDownIcon, ChevronRightIcon, CircleCheckIcon, FolderIcon, GlobeIcon, MessageSquareIcon, SearchIcon, SettingsIcon, UserRoundIcon, Waypoints, XIcon } from "@lucide/svelte";
    import { language } from "src/lang";
    import { groupByFolder } from "src/ts/folders";

    import { DBState, ReloadGUIPointer } from 'src/ts/stores.svelte';
    import { selectedCharID } from "src/ts/stores.svelte";
    import { openSettings, SettingsRoute } from "src/ts/routing";
    import { devDebugMode } from "src/ts/devDebugMode.svelte";
    interface Props {
        close?: any;
        alertMode?: boolean;
        /** Draw only the picker, without the modal frame (New UI chat panel tab). */
        embedded?: boolean;
    }

    let { close = (i:string) => {}, alertMode = false, embedded = false }: Props = $props();
    let moduleSearch = $state('')
    let activeOnly = $state(false)
    // Folders start collapsed; searching shows everything that matches.
    // Folders start collapsed; the uncategorized group (key '') starts open,
    // so for that key the set records "collapsed" instead. Always shown as a
    // header so the list reads the same with or without folders.
    let expanded = $state<Set<string>>(new Set());

    const query = $derived(moduleSearch.trim().toLocaleLowerCase())
    const groups = $derived(groupByFolder(DBState.db.modules.map(m => m.folderId), DBState.db.moduleFolders ?? []))

    const activeCounts = $derived.by(() => {
        if (!devDebugMode.enabled) return { global: 0, char: 0, chat: 0 }
        const chatMods = new Set(currentChat()?.modules ?? [])
        const charMods = new Set(DBState.db.characters[$selectedCharID]?.modules ?? [])
        const globalMods = new Set(DBState.db.enabledModules ?? [])
        let g = 0, ch = 0, ct = 0
        for (const m of DBState.db.modules) {
            if (globalMods.has(m.id)) g++
            else {
                if (charMods.has(m.id)) ch++
                if (chatMods.has(m.id)) ct++
            }
        }
        return { global: g, char: ch, chat: ct }
    })

    function isActiveModule(index: number): boolean {
        const m = DBState.db.modules[index]
        if (!m) return false
        return DBState.db.enabledModules.includes(m.id)
            || (currentChat()?.modules?.includes(m.id) ?? false)
            || (DBState.db.characters[$selectedCharID]?.modules?.includes(m.id) ?? false)
    }

    function matches(index: number) {
        const rmodule = DBState.db.modules[index]
        if (devDebugMode.enabled && activeOnly && !isActiveModule(index)) return false
        return !query || `${rmodule?.name ?? ''}\n${rmodule?.description ?? ''}`.toLocaleLowerCase().includes(query)
    }

    function toggle(key: string) {
        const next = new Set(expanded);
        if (next.has(key)) next.delete(key); else next.add(key);
        expanded = next;
    }

    function currentChat() {
        const character = DBState.db.characters[$selectedCharID]
        return character?.chats?.[character.chatPage]
    }

    function toggleChatScope(moduleId: string) {
        const chat = currentChat()
        if (!chat) return
        chat.modules ??= []
        if (chat.modules.includes(moduleId)) chat.modules.splice(chat.modules.indexOf(moduleId), 1)
        else chat.modules.push(moduleId)
        chat.modules = chat.modules
        $ReloadGUIPointer += 1
    }

    function toggleCharacterScope(moduleId: string) {
        const character = DBState.db.characters[$selectedCharID]
        if (!character) return
        character.modules ??= []
        if (character.modules.includes(moduleId)) character.modules.splice(character.modules.indexOf(moduleId), 1)
        else character.modules.push(moduleId)
        $ReloadGUIPointer += 1
    }
</script>


{#snippet picker()}
        <span class="text-sm text-textcolor2">{language.chatModulesInfo}</span>

        {#if devDebugMode.enabled && !alertMode}
            <div class="flex flex-wrap items-center justify-between gap-2 mt-3 px-2 py-1.5 rounded-md border border-darkborderc bg-bgcolor/60 text-xs">
                <div class="flex items-center gap-2 text-textcolor2">
                    <span class="inline-flex items-center gap-1 text-emerald-500"><GlobeIcon size={12} />{activeCounts.global}</span>
                    <span class="inline-flex items-center gap-1 text-violet-400"><UserRoundIcon size={12} />{activeCounts.char}</span>
                    <span class="inline-flex items-center gap-1 text-primary"><MessageSquareIcon size={12} />{activeCounts.chat}</span>
                </div>
                <button
                    type="button"
                    class="px-2 py-0.5 rounded-full border cursor-pointer transition-colors {activeOnly ? 'border-primary bg-primary/20 text-primary' : 'border-darkborderc text-textcolor2 hover:text-textcolor'}"
                    aria-pressed={activeOnly}
                    onclick={() => { activeOnly = !activeOnly }}
                >
                    {DBState.db.language === 'ko' ? '활성만 보기' : 'Active only'}
                </button>
            </div>
        {/if}

        <div class="risu-field-border flex items-center gap-2 rounded-md px-3 mt-4 mb-2">
            <SearchIcon size={16} class="text-textcolor2 shrink-0"/>
            <input bind:value={moduleSearch} placeholder={language.search}
                class="w-full py-1.5 text-sm bg-transparent text-textcolor outline-none"/>
        </div>

        {#if DBState.db.modules.length === 0}
            <div class="text-textcolor2 p-3">{language.noModules}</div>
        {/if}
        {#each groups as group (group.folder?.id ?? '')}
            {@const visible = group.indexes.filter(matches)}
            {@const key = group.folder?.id ?? ''}
            {@const hasHeader = true}
            {@const open = !!query || (devDebugMode.enabled && activeOnly) || (key === '' ? !expanded.has(key) : expanded.has(key))}
            {#if visible.length > 0}
                {#if hasHeader}
                    <button class="flex items-center gap-2 w-full rounded-md px-2 py-2 mt-1 border-t border-darkborderc text-textcolor cursor-pointer hover:bg-selected/30 select-none" onclick={() => toggle(key)}>
                        {#if open}<ChevronDownIcon size={16} class="shrink-0 text-textcolor2"/>{:else}<ChevronRightIcon size={16} class="shrink-0 text-textcolor2"/>{/if}
                        <FolderIcon size={16} class="shrink-0 text-textcolor2"/>
                        <span class="grow text-left truncate {group.folder ? '' : 'text-textcolor2'}">{group.folder?.name ?? language.folderUncategorized}</span>
                        <span class="text-xs text-textcolor2">{visible.length}</span>
                    </button>
                {/if}
                {#each open ? visible : [] as i}
                    {@const rmodule = DBState.db.modules[i]}
                    {@const isGlobal = DBState.db.enabledModules.includes(rmodule.id)}
                    {@const inChat = currentChat()?.modules?.includes(rmodule.id) ?? false}
                    {@const inCharacter = DBState.db.characters[$selectedCharID]?.modules?.includes(rmodule.id) ?? false}
                    <!-- Chat and character scope are separate buttons: the old
                         right-click / long-press toggle is not reachable on iOS
                         (Safari fires no contextmenu on long press). -->
                    <div class="flex items-center gap-2 text-textcolor border-t border-darkborderc p-2 pl-7">
                        {#if rmodule.mcp}
                            <Waypoints size={18} class="shrink-0 text-textcolor2" />
                        {/if}
                        <span class="min-w-0 grow truncate {!alertMode && isGlobal ? 'text-textcolor2' : ''}">{rmodule.name}</span>
                        {#if alertMode}
                            <button class="text-textcolor2 cursor-pointer hover:text-success transition-colors shrink-0" onclick={(e) => {
                                e.stopPropagation()
                                close(rmodule.id)
                            }}>
                                <CircleCheckIcon size={18}/>
                            </button>
                        {:else if isGlobal}
                            <!-- Globally enabled: always on, managed in Settings > Modules.
                                 Shown explicitly so the row does not read as "off". -->
                            <span class="shrink-0 p-1 rounded-sm text-emerald-500 bg-emerald-500/15" title={language.moduleScopeGlobal} aria-label={language.moduleScopeGlobal}>
                                <GlobeIcon size={18}/>
                            </span>
                        {:else}
                            <button class="shrink-0 cursor-pointer p-1 rounded-sm {inChat ? 'text-primary bg-primary/15' : 'text-textcolor2 hover:text-primary'}"
                                title={language.moduleScopeChat} aria-label={language.moduleScopeChat} aria-pressed={inChat}
                                onclick={(e) => { e.stopPropagation(); toggleChatScope(rmodule.id) }}>
                                <MessageSquareIcon size={18}/>
                            </button>
                            <button class="shrink-0 cursor-pointer p-1 rounded-sm {inCharacter ? 'text-violet-500 bg-violet-500/15' : 'text-textcolor2 hover:text-violet-400'}"
                                title={language.moduleScopeCharacter} aria-label={language.moduleScopeCharacter} aria-pressed={inCharacter}
                                onclick={(e) => { e.stopPropagation(); toggleCharacterScope(rmodule.id) }}>
                                <UserRoundIcon size={18}/>
                            </button>
                        {/if}
                    </div>
                {/each}
            {/if}
        {/each}
        <button class="mt-3 pt-2 w-full border-t border-darkborderc flex items-center gap-2 text-sm text-textcolor2 hover:text-primary cursor-pointer"
            onclick={() => { openSettings(SettingsRoute.Module); close('') }}>
            <SettingsIcon size={16}/><span>{language.moduleManage}</span>
        </button>
{/snippet}

{#if embedded}
    <div class="break-any flex flex-col" data-module-picker="embedded">
        {@render picker()}
    </div>
{:else}
<div class="absolute w-full h-full z-40 bg-black/50 flex justify-center items-center">
    <div class="bg-darkbg p-4 break-any rounded-md flex flex-col max-w-3xl w-full max-h-full overflow-y-auto max-sm:w-full max-sm:h-full max-sm:max-w-none max-sm:rounded-none">
        <div class="flex items-center text-textcolor">
            <h2 class="mt-0 mb-0 text-lg">{language.modules}</h2>
            <div class="grow flex justify-end">
                <button class="text-textcolor2 hover:text-primary mr-2 cursor-pointer items-center" onclick={() => {
                    close('')
                }}>
                    <XIcon size={24}/>
                </button>
            </div>
        </div>

        {@render picker()}
    </div>
</div>
{/if}

<style>
    .break-any{
        word-break: normal;
        overflow-wrap: anywhere;
    }
</style>
