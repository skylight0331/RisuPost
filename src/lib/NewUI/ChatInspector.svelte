<script lang="ts">
    import { PlusIcon, XIcon, SearchIcon, ArrowLeftIcon, Maximize2Icon, SettingsIcon, GitBranchIcon, ListIcon, BugIcon, BookmarkIcon } from '@lucide/svelte'
    import { openPromptInspector } from 'src/ts/debug/promptInspector.svelte'
    import { SlidersHorizontalIcon, MessagesSquareIcon, PencilIcon, PackageIcon, CodeIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { bookmarkListOpen, DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { devDebugMode } from 'src/ts/devDebugMode.svelte'
    import SetupBundleQuick from 'src/lib/SideBars/SetupBundleQuick.svelte'
    import { changeChatTo } from 'src/ts/globalApi.svelte'
    import { makeAgoText } from 'src/ts/util'
    import ModelBind from 'src/lib/SideBars/ModelBind.svelte'
    import PromptBind from 'src/lib/SideBars/PromptBind.svelte'
    import PersonaBind from 'src/lib/SideBars/PersonaBind.svelte'
    import MemoryBind from 'src/lib/SideBars/MemoryBind.svelte'
    import Toggles from 'src/lib/SideBars/Toggles.svelte'
    import SideChatList from 'src/lib/SideBars/SideChatList.svelte'
    import CharConfig from 'src/lib/SideBars/CharConfig.svelte'
    import ModuleChatMenu from 'src/lib/Setting/Pages/Module/ModuleChatMenu.svelte'
    import InspectorPlugins from './InspectorPlugins.svelte'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { createNewChat, matches } from './data.svelte'
    import { INSPECTOR_TABS, nuState, writePref, type InspectorTab } from './nav.svelte'
    import { PinIcon } from '@lucide/svelte'
    import ChatManageMenu from 'src/lib/ChatManage/ChatManageMenu.svelte'
    import ChatRowMeta from 'src/lib/ChatManage/ChatRowMeta.svelte'
    import { cachedChatStats, chatListPrefs, refreshChatStats } from 'src/ts/chatManage/chatStats.svelte'
    import { orderWithPins } from 'src/ts/chatManage/chatManage'
    import { buildBranchTree, hasAnyBranches } from 'src/ts/chatManage/branchTree'
    import { contextMenu } from 'src/lib/UI/ContextMenu/contextMenuAction'
    import { buildChatMenu } from 'src/ts/contextMenus/actions.svelte'

    interface Props {
        mode: 'docked' | 'overlay' | 'sheet'
        onClose: () => void
        onPicked?: () => void
        /** Open the character editor over the whole chat area. */
        onExpand?: () => void
    }
    let { mode, onClose, onPicked = () => {}, onExpand = () => {} }: Props = $props()

    let manage = $state(false)
    let query = $state('')
    let chatViewMode = $state<'list' | 'tree'>('list')

    const chara = $derived(DBState.db.characters[$selectedCharID])
    // Pinned chats first; counts for unopened chats come from the server (src/ts/chatManage).
    const pins = $derived(new Set(chara?.pinnedChats ?? []))
    const chatStats = $derived(cachedChatStats(chara?.chaId))
    $effect(() => { if (chara?.chaId && chara.chats.length >= 0) void refreshChatStats(chara.chaId) })
    const chats = $derived(orderWithPins((chara?.chats ?? []).map((c, i) => ({ c, i })), (x) => !!x.c?.id && pins.has(x.c.id)))
    const shown = $derived(query ? chats.filter(x => matches(x.c.name ?? '', query)) : chats)
    const hasBranches = $derived(hasAnyBranches(chara?.chats ?? [], chara?.chatBranches))
    const branchRows = $derived(chatViewMode === 'tree' && !query ? buildBranchTree(chara?.chats ?? [], chara?.chatBranches, pins) : [])
    const isKo = $derived(DBState.db.language === 'ko')

    // Icon-only tabs (0.8.2). Each icon is the one the rest of the app uses for
    // the same thing: Settings > Modules / Plugins, the top bar's edit button.
    const tabInfo: Record<InspectorTab, { icon: typeof PencilIcon, label: () => string }> = {
        settings: { icon: SlidersHorizontalIcon, label: () => language.newUi.chatSettings },
        chats: { icon: MessagesSquareIcon, label: () => language.newUi.chats },
        character: { icon: PencilIcon, label: () => language.newUi.editCharacter },
        modules: { icon: PackageIcon, label: () => language.modules },
        plugins: { icon: CodeIcon, label: () => language.newUi.pluginsTab },
    }

    function setTab(tab: InspectorTab) {
        nuState.inspectorTab = tab
        writePref('inspectorTab', tab)
    }

    // Right-click on a chat row: the chat list's own row actions.
    function chatRowMenu(el: HTMLElement) {
        const i = Number(el.dataset.chatIndex)
        if (!chara || !Number.isInteger(i)) return null
        return buildChatMenu(chara, i, onPicked)
    }

    function pickChat(i: number) {
        changeChatTo(i)
        onPicked()
    }
</script>

<aside class="nu-inspector nu-chrome" class:nu-inspector-overlay={mode === 'overlay'} class:nu-inspector-sheet={mode === 'sheet'}
    aria-label={language.newUi.openPanel}>
    <div class="nu-tabs" role="tablist">
        {#each INSPECTOR_TABS as tab (tab)}
            {@const Icon = tabInfo[tab].icon}
            <button class="nu-tab nu-tab-icon" role="tab" data-nu-inspector-tab={tab} aria-selected={nuState.inspectorTab === tab}
                title={tabInfo[tab].label()} aria-label={tabInfo[tab].label()} onclick={() => setTab(tab)}>
                <Icon size={18} aria-hidden="true" />
            </button>
        {/each}
        <span class="nu-spacer"></span>
        <button class="nu-btn nu-btn-icon" title={language.newUi.closePanel} aria-label={language.newUi.closePanel} onclick={onClose}>
            <XIcon size={18} />
        </button>
    </div>

    {#if !chara}
        <div class="nu-empty">{language.newUi.noCharacterOpen}</div>
    {:else if nuState.inspectorTab === 'chats'}
        {#if manage}
            <div class="nu-inspector-body">
                <div class="nu-classic-embed">
                    <button class="nu-btn nu-btn-sm" style="align-self:flex-start" onclick={() => manage = false}>
                        <ArrowLeftIcon size={16} aria-hidden="true" />{language.newUi.backToList}
                    </button>
                    <SideChatList bind:chara={DBState.db.characters[$selectedCharID]} />
                </div>
            </div>
        {:else}
            <div style="display:flex;flex-direction:column;gap:var(--nu-s-2);padding:var(--nu-s-3) var(--nu-s-3) var(--nu-s-1)">
                <div style="display:flex;gap:var(--nu-s-2);align-items:center">
                <button class="nu-btn nu-btn-secondary" style="justify-content:flex-start;flex:1" onclick={() => { createNewChat(onPicked) }}>
                    <PlusIcon size={16} aria-hidden="true" />{language.newUi.newChat}
                </button>
                {#if chats.length > 1}
                    <button
                        class="nu-btn nu-btn-icon"
                        style={chatViewMode === 'tree' ? 'color:var(--nu-accent-text);background:var(--nu-bg-2)' : ''}
                        title={chatViewMode === 'tree' ? (isKo ? '목록 보기' : 'List view') : (isKo ? '분기 트리 보기' : 'Branch tree view')}
                        aria-label={chatViewMode === 'tree' ? (isKo ? '목록 보기' : 'List view') : (isKo ? '분기 트리 보기' : 'Branch tree view')}
                        onclick={() => chatViewMode = chatViewMode === 'tree' ? 'list' : 'tree'}
                    >
                        {#if chatViewMode === 'tree'}
                            <ListIcon size={17} />
                        {:else}
                            <span style="position:relative;display:inline-flex">
                                <GitBranchIcon size={17} />
                                {#if hasBranches}
                                    <span style="position:absolute;top:-2px;right:-2px;width:6px;height:6px;border-radius:9999px;background:var(--nu-accent-text)"></span>
                                {/if}
                            </span>
                        {/if}
                    </button>
                {/if}
                <ChatManageMenu chara={DBState.db.characters[$selectedCharID]} pinCurrent iconSize={18} className="nu-btn nu-btn-icon" />
                </div>
                {#if chats.length > 8}
                    <label class="nu-field">
                        <SearchIcon size={16} aria-hidden="true" />
                        <span class="nu-visually-hidden">{language.newUi.searchChats}</span>
                        <input type="search" bind:value={query} placeholder={language.newUi.searchChats} />
                    </label>
                {/if}
            </div>
            <div class="nu-inspector-body" style="padding-top:0">
                <div class="nu-list" use:contextMenu={{ items: chatRowMenu, itemSelector: '[data-chat-index]', label: language.contextMenu.chatMenu }}>
                    {#if chatViewMode === 'tree' && !query}
                        {#each branchRows as row (row.index + ':' + (row.chat.id ?? ''))}
                            {@const c = row.chat}
                            {@const i = row.index}
                            <button
                                class="nu-row nu-row-rich"
                                style={`padding-left:${Math.min(row.depth, 5) * 16 + 10}px`}
                                data-chat-id={c.id}
                                data-chat-index={i}
                                aria-current={chara.chatPage === i ? 'true' : undefined}
                                onclick={() => pickChat(i)}
                            >
                                {#if row.depth > 0}
                                    <span style="color:var(--nu-fg-3);font-family:monospace;font-size:12px;margin-right:4px;flex-shrink:0" aria-hidden="true">└</span>
                                {/if}
                                <span class="nu-row-main">
                                    <span class="nu-row-title">
                                        {#if pins.has(c.id ?? '')}<PinIcon size={12} style="display:inline;vertical-align:-1px;margin-right:4px;color:var(--nu-accent-text)" aria-label={language.chatManage.pinned} data-chat-pinned />{/if}
                                        {c.name || language.newUi.untitledChat}
                                        {#if row.fromIndex !== undefined}
                                            <span style="margin-left:6px;font-size:10px;padding:1px 5px;border-radius:999px;background:var(--nu-bg-2);color:var(--nu-fg-2)">#{row.fromIndex + 1}</span>
                                        {/if}
                                    </span>
                                    {#if chatListPrefs.showStats}<span class="nu-row-meta"><ChatRowMeta chat={c} index={i} stats={chatStats} bare /></span>{:else}
                                    <span class="nu-row-meta">
                                        {#if !c._placeholder}{language.newUi.messageCount(c.message?.length ?? 0)}{/if}{#if !c._placeholder && c.lastDate}{' · '}{/if}{#if c.lastDate}{makeAgoText(c.lastDate)}{/if}
                                    </span>{/if}
                                </span>
                            </button>
                        {:else}
                            <div class="nu-empty">{language.newUi.noMatchChats}</div>
                        {/each}
                    {:else}
                    <!-- Keyed by position too: copied or imported chats can share an id. -->
                    {#each shown as { c, i } (i + ':' + (c.id ?? ''))}
                        <button class="nu-row nu-row-rich" data-chat-id={c.id} data-chat-index={i} aria-current={chara.chatPage === i ? 'true' : undefined} onclick={() => pickChat(i)}>
                            <span class="nu-row-main">
                                <span class="nu-row-title">{#if pins.has(c.id ?? '')}<PinIcon size={12} style="display:inline;vertical-align:-1px;margin-right:4px;color:var(--nu-accent-text)" aria-label={language.chatManage.pinned} data-chat-pinned />{/if}{c.name || language.newUi.untitledChat}</span>
                                {#if chatListPrefs.showStats}<span class="nu-row-meta"><ChatRowMeta chat={c} index={i} stats={chatStats} bare /></span>{:else}
                                <span class="nu-row-meta">
                                    {#if !c._placeholder}{language.newUi.messageCount(c.message?.length ?? 0)}{/if}{#if !c._placeholder && c.lastDate}{' · '}{/if}{#if c.lastDate}{makeAgoText(c.lastDate)}{/if}
                                </span>{/if}
                            </span>
                        </button>
                    {:else}
                        <div class="nu-empty">{language.newUi.noMatchChats}</div>
                    {/each}
                    {/if}
                </div>
            </div>
            <div class="nu-inspector-foot">
                <button class="nu-btn nu-btn-sm nu-btn-block" onclick={() => manage = true}>{language.newUi.manageChats}</button>
            </div>
        {/if}
    {:else if nuState.inspectorTab === 'character'}
        <div class="nu-inspector-sub">
            <button class="nu-btn nu-btn-sm" onclick={onExpand}>
                <Maximize2Icon size={16} aria-hidden="true" />{language.newUi.expandView}
            </button>
        </div>
        <div class="nu-inspector-body">
            <div class="nu-charedit nu-charedit-panel">
                <CharConfig devToolTab />
            </div>
        </div>
    {:else if nuState.inspectorTab === 'modules'}
        <div class="nu-inspector-body">
            <div class="nu-classic-embed">
                <ModuleChatMenu embedded close={() => onPicked()} />
            </div>
        </div>
    {:else if nuState.inspectorTab === 'plugins'}
        <div class="nu-inspector-body">
            <InspectorPlugins onPick={onPicked} />
        </div>
        <div class="nu-inspector-foot">
            <button class="nu-btn nu-btn-sm nu-btn-block" onclick={() => { openSettings(SettingsRoute.Plugin); onPicked() }}>
                <SettingsIcon size={16} aria-hidden="true" />{language.newUi.managePlugins}
            </button>
        </div>
    {:else}
        <div class="nu-inspector-body">
            <div class="nu-classic-embed">
                {#if devDebugMode.enabled}
                    <SetupBundleQuick />
                    {#if chara?.chats?.[chara.chatPage]}
                        <div class="mt-3 flex flex-col gap-1">
                            <label class="text-[11px] text-textcolor2 px-1" for="nu-inspector-authors-note">
                                {language.authorNote}
                            </label>
                            <textarea
                                id="nu-inspector-authors-note"
                                rows="3"
                                bind:value={DBState.db.characters[$selectedCharID].chats[DBState.db.characters[$selectedCharID].chatPage].note}
                                placeholder={isKo ? '이 채팅에만 적용할 작가의 노트…' : "Per-chat author's note…"}
                                class="w-full rounded-md border border-darkborderc bg-darkbg px-2.5 py-1.5 text-xs text-textcolor resize-y outline-hidden focus:border-primary"
                            ></textarea>
                        </div>
                    {/if}
                {/if}
                <ModelBind />
                <PromptBind />
                <PersonaBind />
                <MemoryBind />
                <Toggles bind:chara={DBState.db.characters[$selectedCharID]} noContainer />
            </div>
        </div>
        <div class="nu-inspector-foot" style={devDebugMode.enabled ? 'display:flex;gap:var(--nu-s-2)' : undefined}>
            {#if devDebugMode.enabled}
                <button class="nu-btn nu-btn-sm" style="flex:1" onclick={() => { $bookmarkListOpen = true; onPicked() }}>
                    <BookmarkIcon size={15} aria-hidden="true" />{language.bookmarks}
                </button>
            {/if}
            <button class="nu-btn nu-btn-sm {devDebugMode.enabled ? '' : 'nu-btn-block'}" style={devDebugMode.enabled ? 'flex:1' : undefined} onclick={() => { openPromptInspector(); onPicked() }}>
                <BugIcon size={15} aria-hidden="true" />{isKo ? '프롬프트 · 로어북 디버거' : 'Prompt & Lorebook Inspector'}
            </button>
        </div>
    {/if}
</aside>
