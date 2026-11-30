<script lang="ts">
    import { PlusIcon, XIcon, SearchIcon, ArrowLeftIcon, Maximize2Icon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { changeChatTo } from 'src/ts/globalApi.svelte'
    import { makeAgoText } from 'src/ts/util'
    import ModelBind from 'src/lib/SideBars/ModelBind.svelte'
    import PromptBind from 'src/lib/SideBars/PromptBind.svelte'
    import PersonaBind from 'src/lib/SideBars/PersonaBind.svelte'
    import MemoryBind from 'src/lib/SideBars/MemoryBind.svelte'
    import Toggles from 'src/lib/SideBars/Toggles.svelte'
    import SideChatList from 'src/lib/SideBars/SideChatList.svelte'
    import CharConfig from 'src/lib/SideBars/CharConfig.svelte'
    import { createNewChat, matches } from './data.svelte'
    import { nuState, writePref, type InspectorTab } from './nav.svelte'
    import { PinIcon } from '@lucide/svelte'
    import ChatManageMenu from 'src/lib/ChatManage/ChatManageMenu.svelte'
    import ChatRowMeta from 'src/lib/ChatManage/ChatRowMeta.svelte'
    import { cachedChatStats, chatListPrefs, refreshChatStats } from 'src/ts/chatManage/chatStats.svelte'
    import { orderWithPins } from 'src/ts/chatManage/chatManage'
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

    const chara = $derived(DBState.db.characters[$selectedCharID])
    // Pinned chats first; counts for unopened chats come from the server (src/ts/chatManage).
    const pins = $derived(new Set(chara?.pinnedChats ?? []))
    const chatStats = $derived(cachedChatStats(chara?.chaId))
    $effect(() => { if (chara?.chaId && chara.chats.length >= 0) void refreshChatStats(chara.chaId) })
    const chats = $derived(orderWithPins((chara?.chats ?? []).map((c, i) => ({ c, i })), (x) => !!x.c?.id && pins.has(x.c.id)))
    const shown = $derived(query ? chats.filter(x => matches(x.c.name ?? '', query)) : chats)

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
        <button class="nu-tab" role="tab" aria-selected={nuState.inspectorTab === 'chats'} onclick={() => setTab('chats')}>{language.newUi.chats}</button>
        <button class="nu-tab" role="tab" aria-selected={nuState.inspectorTab === 'settings'} onclick={() => setTab('settings')}>{language.newUi.chatSettings}</button>
        <button class="nu-tab" role="tab" aria-selected={nuState.inspectorTab === 'character'} onclick={() => setTab('character')}>{language.newUi.editCharacter}</button>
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
                <button class="nu-btn nu-btn-secondary" style="justify-content:flex-start;flex:1" onclick={() => { createNewChat(); onPicked() }}>
                    <PlusIcon size={16} aria-hidden="true" />{language.newUi.newChat}
                </button>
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
                <CharConfig />
            </div>
        </div>
    {:else}
        <div class="nu-inspector-body">
            <div class="nu-classic-embed">
                <ModelBind />
                <PromptBind />
                <PersonaBind />
                <MemoryBind />
                <Toggles bind:chara={DBState.db.characters[$selectedCharID]} noContainer />
            </div>
        </div>
    {/if}
</aside>
