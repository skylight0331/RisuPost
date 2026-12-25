<script lang="ts">
    import { onDestroy, onMount } from "svelte";
    import { v4 } from "uuid";
    import Sortable from 'sortablejs/modular/sortable.core.esm.js';
    import { DownloadIcon, PencilIcon, HardDriveUploadIcon, MenuIcon, TrashIcon, SplitIcon, FolderPlusIcon, BookmarkCheckIcon, PackageIcon, CopyIcon } from "@lucide/svelte";

    import type { Chat, ChatFolder, character } from "src/ts/storage/database.svelte";
    import { newChatModelDefaults } from "src/ts/storage/database.svelte";
    import { ensureChatHydrated } from "src/ts/storage/chatStorage";
    import { DBState, ReloadGUIPointer } from 'src/ts/stores.svelte';
    import { selectedCharID, chatDeselected } from "src/ts/stores.svelte";

    import CheckInput from "../UI/GUI/CheckInput.svelte";
    import ShButton from "../UI/GUI/ShButton.svelte";
    import TextInput from "../UI/GUI/TextInput.svelte";

    import { exportChat, importChat, exportAllChats } from "src/ts/characters";
    import { alertConfirm, alertError, alertSelect, alertStore, notifySuccess, notifyError, notifyWarning } from "src/ts/alert";
    import { isChatIdGenerating } from "src/ts/process/generationState";
    import { findCharacterbyId, sleep, sortableOptions } from "src/ts/util";

    import { bookmarkListOpen, openModuleListStore } from "src/ts/stores.svelte";
    import { language } from "src/lang";
    import Toggles from "./Toggles.svelte";
    import PersonaBind from "./PersonaBind.svelte";
    import PromptBind from "./PromptBind.svelte";
    import ModelBind from "./ModelBind.svelte";
    import SetupBundleQuick from "./SetupBundleQuick.svelte";
    import { changeChatTo, createChatCopyName, requestImmediateSave } from "src/ts/globalApi.svelte";
    import { reissueMessageIds } from "src/ts/chatClone";
    import MemoryBind from "./MemoryBind.svelte";
    import ChatSettingsFold from "./ChatSettingsFold.svelte";
    import { ArrowDownToLineIcon, ArrowUpToLineIcon, FolderInputIcon, ListChecksIcon, SquareCheckIcon, SquareIcon } from "@lucide/svelte";
    import SortMenu from "../UI/Organize/SortMenu.svelte";
    import OrganizeBar, { type OrganizeAction } from "../UI/Organize/OrganizeBar.svelte";
    import { longPressRelease, selectionModifier } from "../UI/Organize/longPress";
    import { loadOrganizeSort, moveToEdge, rangeBetween, saveOrganizeSort, sortForView, type OrganizeSort, type OrganizeSortMode } from "src/ts/folders";
    import { PinIcon, PinOffIcon } from "@lucide/svelte";
    import ChatManageMenu from "../ChatManage/ChatManageMenu.svelte";
    import ChatRowMeta from "../ChatManage/ChatRowMeta.svelte";
    import { cachedChatStats, chatListPrefs, refreshChatStats } from "src/ts/chatManage/chatStats.svelte";
    import { chatInfo, chatSortKeys, matchStat, orderWithPins } from "src/ts/chatManage/chatManage";
    import { togglePin } from "src/ts/chatManage/actions.svelte";
    import { contextMenu, isTouchHoldEvent } from "src/lib/UI/ContextMenu/contextMenuAction";
    import { withSelectEntry } from "src/ts/contextMenus/entries";
    import { buildChatMenu } from "src/ts/contextMenus/actions.svelte";
    import { isDevDebugMode } from "src/ts/devDebugMode.svelte";
    import { openGreetingPicker } from "src/ts/chatTools/greetingPicker.svelte";

    interface Props {
        chara: character;
    }

    let { chara = $bindable() }: Props = $props();
    let editMode = $state(false)

    // Safety net: chats whose folderId references a deleted folder would
    // otherwise be invisible (excluded from both the no-folder section and
    // any folder section). Render them in the no-folder section instead.
    // The server-side fix prevents new orphans; this guard rescues existing
    // ones until boot-time normalize touches the disk.
    const validFolderIds = $derived(
        new Set((chara.chatFolders ?? []).map(f => f.id).filter(Boolean))
    )
    const isOrphanFolder = (folderId: string | null | undefined): boolean =>
        folderId != null && !validFolderIds.has(folderId)

    let chatsStb: Sortable[] = []
    let folderStb: Sortable = null

    let folderEles: HTMLDivElement = $state()
    let listEle: HTMLDivElement = $state()
    let sorted = $state(0)
    let opened = 0

    // View-only sort (this device) and multi-select. Chats carry no creation
    // date, so "date created" is not offered here.
    const CHAT_SORT_KEY = 'risu-chat-list-sort'
    const chatSortModes: OrganizeSortMode[] = ['custom', 'name', 'recent', 'messages']
    let chatSort = $state<OrganizeSort>(loadOrganizeSort(CHAT_SORT_KEY, chatSortModes))
    const chatSorting = $derived(chatSort.mode !== 'custom')
    // Server counts (src/ts/chatManage): unopened chats are placeholders, so
    // "recent" / "messages" and the row counts need them. Pinned chats first.
    const chatStats = $derived(cachedChatStats(chara?.chaId))
    const pinnedIds = $derived(new Set(chara?.pinnedChats ?? []))
    const isPinnedChat = (c: Chat) => !!c?.id && pinnedIds.has(c.id)
    $effect(() => {
        const id = chara?.chaId
        if (id && chara.chats.length >= 0) void refreshChatStats(id)
    })
    const viewChats = (chats: Chat[]) => {
        const sorted = chatSorting
            ? sortForView(chats, (c) => chatSortKeys(c, chatInfo(c, matchStat(chatStats, c, chara.chats.indexOf(c)))), chatSort)
            : chats
        return pinnedIds.size ? orderWithPins(sorted, isPinnedChat) : sorted
    }

    function setChatSort(next: OrganizeSort) {
        chatSort = next
        saveOrganizeSort(CHAT_SORT_KEY, next)
        exitChatSelect()
        // Sorted views are not draggable: rebuild the list with or without Sortable.
        destroyStb()
        sorted += 1
        void sleep(1).then(createStb)
    }

    // Selection holds chat indexes; every reorder/removal ends it.
    let chatSelectMode = $state(false)
    let selectedChats = $state<Set<number>>(new Set())
    let chatAnchor: number | null = null

    function exitChatSelect() {
        chatSelectMode = false
        selectedChats = new Set()
        chatAnchor = null
    }

    function visibleChatOrder(): number[] {
        if (!listEle) return []
        return Array.from(listEle.querySelectorAll<HTMLElement>('[data-risu-chat-idx]'))
            .filter(el => el.offsetParent !== null)
            .map(el => parseInt(el.getAttribute('data-risu-chat-idx')))
    }

    function pickChat(idx: number, mode: 'toggle' | 'range') {
        if (!Number.isInteger(idx)) return
        chatSelectMode = true
        const next = new Set(selectedChats)
        if (mode === 'range' && chatAnchor !== null) {
            for (const i of rangeBetween(visibleChatOrder(), chatAnchor, idx)) next.add(i)
        } else {
            if (next.has(idx)) next.delete(idx)
            else next.add(idx)
            chatAnchor = idx
        }
        selectedChats = next
    }

    function onChatClick(idx: number, e: MouseEvent) {
        const mod = selectionModifier(e)
        if (mod || chatSelectMode) {
            pickChat(idx, mod ?? 'toggle')
            return
        }
        if (!editMode) changeChatTo(idx)
    }

    // Replace the chat array and keep the open chat open.
    function commitChats(newChats: Chat[]) {
        const current = chara.chats[chara.chatPage]
        chara.chats = newChats
        const next = newChats.indexOf(current)
        changeChatTo(next === -1 ? 0 : next)
        void requestImmediateSave()
        exitChatSelect()
        destroyStb()
        sorted += 1
        void sleep(1).then(createStb)
    }

    async function bulkChatMoveToFolder() {
        const folders = chara.chatFolders ?? []
        const options = [...folders.map(f => f.name), language.folderUncategorized, language.cancel]
        const sel = parseInt(await alertSelect(options))
        if (Number.isNaN(sel) || sel >= options.length - 1) return
        const folderId = sel < folders.length ? folders[sel].id : null
        const picked = chara.chats.filter((_, i) => selectedChats.has(i))
        for (const chat of picked) chat.folderId = folderId
        // Moved chats go to the end of their new section.
        commitChats(moveToEdge(chara.chats, (c) => picked.includes(c), 'bottom'))
    }

    function bulkChatMoveToEdge(edge: 'top' | 'bottom') {
        const picked = new Set(chara.chats.filter((_, i) => selectedChats.has(i)))
        commitChats(moveToEdge(chara.chats, (c) => picked.has(c), edge))
    }

    async function bulkChatDelete() {
        const count = selectedChats.size
        if (count === 0) return
        if (count >= chara.chats.length) {
            notifyError(language.errors.onlyOneChat)
            return
        }
        if (chara.chats.some((c, i) => selectedChats.has(i) && isChatIdGenerating(c?.id))) {
            notifyWarning(language.errors.deleteChatWhileGenerating)
            return
        }
        if (!await alertConfirm(language.organize.removeConfirm(count))) return
        $ReloadGUIPointer += 1
        commitChats(chara.chats.filter((_, i) => !selectedChats.has(i)))
    }

    function bulkChatPin() {
        const picked = chara.chats.filter((_, i) => selectedChats.has(i))
        const pin = picked.some((c) => !isPinnedChat(c))
        for (const c of picked) togglePin(chara, c.id, pin)
        exitChatSelect()
    }

    const chatActions = $derived<OrganizeAction[]>([
        selectedChats.size > 0 && [...selectedChats].every((i) => isPinnedChat(chara.chats[i]))
            ? { label: language.chatManage.unpin, icon: PinOffIcon, onclick: bulkChatPin }
            : { label: language.chatManage.pin, icon: PinIcon, onclick: bulkChatPin },
        { label: language.organize.moveToFolder, icon: FolderInputIcon, onclick: bulkChatMoveToFolder, disabled: !(chara.chatFolders?.length) },
        { label: language.organize.moveTop, icon: ArrowUpToLineIcon, onclick: () => bulkChatMoveToEdge('top'), disabled: chatSorting },
        { label: language.organize.moveBottom, icon: ArrowDownToLineIcon, onclick: () => bulkChatMoveToEdge('bottom'), disabled: chatSorting },
        { label: language.organize.remove, icon: TrashIcon, onclick: bulkChatDelete, destructive: true },
    ])

    function destroyStb() {
        for (const stb of chatsStb) {
            try { stb.destroy() } catch {}
        }
        chatsStb = []
        if (folderStb) {
            try { folderStb.destroy() } catch {}
            folderStb = null
        }
    }

    const createStb = () => {
        if (chatSorting || !listEle) return
        for (let chat of listEle.querySelectorAll('.risu-chat')) {
            chatsStb.push(new Sortable(chat, {
                group: 'chats',
                onEnd: async (event) => {
                    const currentChatPage = chara.chatPage
                    const newChats: Chat[] = []

                    // const chats: HTMLElement = event.to
                    // chats.querySelectorAll()
                    
                    listEle.querySelectorAll('[data-risu-chat-folder-idx]').forEach(folder => {
                        const folderIdx = parseInt(folder.getAttribute('data-risu-chat-folder-idx'))
                        folder.querySelectorAll('[data-risu-chat-idx]').forEach(chatInFolder => {
                            const chatIdx = parseInt(chatInFolder.getAttribute('data-risu-chat-idx'))
                            const newChat = chara.chats[chatIdx]
                            newChat.folderId = chara.chatFolders[folderIdx].id
                            newChats.push(newChat)
                        })
                    })

                    listEle.querySelectorAll('[data-risu-chat-idx]').forEach(chatEle => {
                        const idx = parseInt(chatEle.getAttribute('data-risu-chat-idx'))
                        const newChat = chara.chats[idx]
                        if (newChats.includes(newChat) == false) {
                            if (newChat.folderId != null)
                                newChat.folderId = null
                            newChats.push(newChat)
                        }
                    })

                    changeChatTo(newChats.indexOf(chara.chats[currentChatPage]))
                    chara.chats = newChats

                    try {
                        this.destroy()
                    } catch (e) {}
                    sorted += 1
                    await sleep(1)
                    createStb()
                },
                ...sortableOptions
            }))
        }
        folderStb = Sortable.create(folderEles, {
            group: 'folders',
            onEnd: async (event) => {
                const newFolders: ChatFolder[] = []
                const newChats: Chat[] = []
                const folders: HTMLElement[] = Array.from<HTMLElement>(event.to.children)

                const currentChatPage = chara.chatPage

                folders.forEach(folder => {
                    const folderIdx = parseInt(folder.getAttribute('data-risu-chat-folder-idx'))
                    newFolders.push(chara.chatFolders[folderIdx])

                    folder.querySelectorAll('[data-risu-chat-idx]').forEach(chatEle => {
                        const idx = parseInt(chatEle.getAttribute('data-risu-chat-idx'))
                        newChats.push(chara.chats[idx])
                    })
                })

                listEle.querySelectorAll('[data-risu-chat-idx]').forEach(chatEle => {
                    const idx = parseInt(chatEle.getAttribute('data-risu-chat-idx'))
                    if (newChats.includes(chara.chats[idx]) == false) {
                        newChats.push(chara.chats[idx])
                    }
                })
                
                chara.chatFolders = newFolders
                changeChatTo(newChats.indexOf(chara.chats[currentChatPage]))
                chara.chats = newChats
                try {
                    folderStb.destroy()
                } catch (e) {}
                sorted += 1
                await sleep(1)
                createStb()
            },
            ...sortableOptions
        })
    }

    onMount(createStb)

    onDestroy(() => {
        if (folderStb) {
            try {
                folderStb.destroy()
            } catch (error) {}
        }
        chatsStb.map(stb => {
            try {
                stb.destroy()
            } catch (error) {}
        })
    })
</script>
{#snippet chatLabel(chat: Chat, idx: number)}
    <span class="flex flex-col min-w-0 items-start text-left">
        <span class="flex items-center gap-1 max-w-full">
            {#if isPinnedChat(chat)}<PinIcon size={12} class="shrink-0 text-primary" aria-label={language.chatManage.pinned} data-chat-pinned />{/if}
            <span class="truncate">{chat.name}</span>
        </span>
        {#if chatListPrefs.showStats}<ChatRowMeta {chat} index={idx} stats={chatStats} />{/if}
    </span>
{/snippet}
{#snippet pinButton(chat: Chat)}
    {@const pinned = isPinnedChat(chat)}
    <div role="button" tabindex="0" onkeydown={(e) => {
        if(e.key === 'Enter'){
            e.currentTarget.click()
        }
    }} class="{pinned ? 'text-primary' : 'text-textcolor2'} hover:text-primary mr-1 cursor-pointer" data-chat-pin
        aria-label={pinned ? language.chatManage.unpin : language.chatManage.pin} title={pinned ? language.chatManage.unpin : language.chatManage.pin}
        onclick={(e) => {
            e.stopPropagation()
            togglePin(chara, chat.id)
        }}>
        {#if pinned}<PinOffIcon size={18}/>{:else}<PinIcon size={18}/>{/if}
    </div>
{/snippet}
<div class="flex flex-col w-full">
    <ShButton className="relative bottom-2 w-full" onclick={() => {
        if (isDevDebugMode() && (chara.alternateGreetings?.length ?? 0) > 0) {
            if (openGreetingPicker($selectedCharID)) return
        }
        const len = chara.chats.length
        let chats = chara.chats
        const newChat = {
            message:[] as any[], note:'', name:`New Chat ${len + 1}`, localLore:[] as any[], fmIndex: -1, id: v4(),
            ...newChatModelDefaults()
        }
        chats.unshift(newChat)
        chara.chats = chats
        changeChatTo(0)
        void requestImmediateSave()
        $ReloadGUIPointer += 1
    }}>{language.newChat}</ShButton>

    {#key sorted}
    <div class="flex flex-col mt-2 overflow-y-auto max-h-80" bind:this={listEle}
        use:longPressRelease={{ enabled: !editMode && chatSelectMode, itemSelector: '[data-risu-chat-idx]', onLongPress: (el) => pickChat(parseInt(el.getAttribute('data-risu-chat-idx')), 'toggle') }}
        use:contextMenu={{ enabled: !editMode, touch: !chatSelectMode, items: (el, e) => {
            // Long press (touch): the menu, with "Select" first (it started selection mode before 0.9.2).
            const idx = parseInt(el.getAttribute('data-risu-chat-idx'))
            return withSelectEntry(buildChatMenu(chara, idx), () => pickChat(idx, 'toggle'), isTouchHoldEvent(e))
        }, itemSelector: '[data-risu-chat-idx]', label: language.contextMenu.chatMenu }}>
        <!-- folder div -->
        <div class="flex flex-col" bind:this={folderEles}>
            <!-- chat folder -->
            {#each chara.chatFolders as folder, i}
            <div data-risu-chat-folder-idx={i}
                class="flex flex-col mb-2 border-solid border-1 border-darkborderc cursor-pointer rounded-md">
                <!-- folder header -->
                <button 
                    onclick={() => {
                        if(!editMode) {
                            chara.chatFolders[i].folded = !folder.folded
                            $ReloadGUIPointer += 1
                        }
                    }}
                    class="flex items-center text-textcolor border-solid border-0 border-darkborderc p-2 cursor-pointer rounded-md"
                    class:bg-red-900={folder.color === 'red'}
                    class:bg-yellow-900={folder.color === 'yellow'}
                    class:bg-green-900={folder.color === 'green'}
                    class:bg-blue-900={folder.color === 'blue'}
                    class:bg-indigo-900={folder.color === 'indigo'}
                    class:bg-purple-900={folder.color === 'purple'}
                    class:bg-pink-900={folder.color === 'pink'}
                >
                    {#if editMode}
                        <TextInput bind:value={chara.chatFolders[i].name} className="grow min-w-0" padding={false}/>
                    {:else}
                        <span>{folder.name}</span>
                    {/if}
                    <div class="grow flex justify-end">
                        <div role="button" tabindex="0" onkeydown={(e) => {
                            if(e.key === 'Enter'){
                                e.currentTarget.click()
                            }
                        }} class="text-textcolor2 hover:text-primary mr-1 cursor-pointer" onclick={async (e) => {
                            e.stopPropagation()
                            const sel = parseInt(await alertSelect([language.changeFolderColor, language.cancel]))
                            switch (sel) {
                                case 0:
                                    const colors = ["red","green","blue","yellow","indigo","purple","pink","default"]
                                    const sel = parseInt(await alertSelect(colors))
                                    folder.color = colors[sel]
                                    break
                            }
                        }}>
                            <MenuIcon size={18}/>
                        </div>
                        <div role="button" tabindex="0" onkeydown={(e) => {
                            if(e.key === 'Enter'){
                                e.currentTarget.click()
                            }
                        }} class="text-textcolor2 hover:text-primary mr-1 cursor-pointer" onclick={() => {
                            editMode = !editMode
                        }}>
                            <PencilIcon size={18}/>
                        </div>
                        <div role="button" tabindex="0" onkeydown={(e) => {
                            if(e.key === 'Enter'){
                                e.currentTarget.click()
                            }
                        }} class="text-textcolor2 hover:text-red-400 cursor-pointer" onclick={async (e) => {
                            e.stopPropagation()
                            const d = await alertConfirm(`${language.removeConfirm}${folder.name}`)
                            if (d) {
                                $ReloadGUIPointer += 1
                                const folders = chara.chatFolders
                                folders.splice(i, 1)
                                chara.chats.forEach(chat => {
                                    if (chat.folderId == folder.id) {
                                        chat.folderId = null
                                    }
                                })
                                chara.chatFolders = folders
                            }
                        }}>
                            <TrashIcon size={18}/>
                        </div>
                    </div>
                </button>
                <!-- chats in folder -->
                <div class="risu-chat flex flex-col w-full text-textcolor border-solid border-0 border-darkborderc p-2 cursor-pointer rounded-md {folder.folded ? 'hidden' : ''}">
                    {#if chara.chats.filter(chat => chat.folderId == chara.chatFolders[i].id).length == 0}
                    <span class="no-sort flex justify-center text-textcolor2">Empty</span>
                    <div></div>
                    {:else}
                    {#each viewChats(chara.chats.filter(chat => chat.folderId == chara.chatFolders[i].id)) as chat}
                    {@const chatIdx = chara.chats.indexOf(chat)}
                    <button data-risu-chat-idx={chatIdx} onclick={(e) => onChatClick(chatIdx, e)} class="risu-chats flex items-center text-textcolor border-solid border-0 border-darkborderc p-2 cursor-pointer rounded-md"class:bg-selected={(chatIdx === chara.chatPage && !$chatDeselected) || selectedChats.has(chatIdx)}>
                        {#if chatSelectMode}
                            {#if selectedChats.has(chatIdx)}<SquareCheckIcon size={16} class="shrink-0 mr-2 text-primary"/>{:else}<SquareIcon size={16} class="shrink-0 mr-2 text-textcolor2"/>{/if}
                        {/if}
                        {#if editMode}
                            <TextInput bind:value={chat.name} className="grow min-w-0" padding={false}/>
                        {:else}
                            {@render chatLabel(chat, chatIdx)}
                        {/if}
                        <div class="grow flex justify-end">
                            {@render pinButton(chat)}
                            <div role="button" tabindex="0" onkeydown={(e) => {
                                if(e.key === 'Enter'){
                                    e.currentTarget.click()
                                }
                            }} class="text-textcolor2 hover:text-primary mr-1 cursor-pointer" onclick={async (e) => {
                                e.stopPropagation()
                                const confirmed = await alertConfirm(`${language.copyChatConfirm}${chat.name}`)
                                if(!confirmed) return
                                const chatIdx = chara.chats.indexOf(chat)
                                if(chara.chats[chatIdx]?._placeholder){
                                    await ensureChatHydrated(chara.chats, chatIdx, (chara as character).chaId)
                                }
                                if(chara.chats[chatIdx]?._placeholder){
                                    alertError('Failed to load chat data.')
                                    return
                                }
                                const newChat = reissueMessageIds($state.snapshot(chara.chats[chatIdx]), chara.chats[chatIdx].message.map(m => m.chatId))
                                newChat.name = createChatCopyName(newChat.name, 'Copy')
                                newChat.id = v4()
                                chara.chats.unshift(newChat)
                                changeChatTo(0)
                                chara.chats = chara.chats
                                void requestImmediateSave()
                                notifySuccess(language.copyChatSuccess)
                            }}>
                                <CopyIcon size={18}/>
                            </div>
                            <div role="button" tabindex="0" onkeydown={(e) => {
                                if(e.key === 'Enter'){
                                    e.currentTarget.click()
                                }
                            }} class="text-textcolor2 hover:text-primary mr-1 cursor-pointer" onclick={() => {
                                editMode = !editMode
                            }}>
                                <PencilIcon size={18}/>
                            </div>
                            <div role="button" tabindex="0" onkeydown={(e) => {
                                if(e.key === 'Enter'){
                                    e.currentTarget.click()
                                }
                            }} class="text-textcolor2 hover:text-primary mr-1 cursor-pointer" onclick={async (e) => {
                                e.stopPropagation()
                                exportChat(chara.chats.indexOf(chat))
                            }}>
                                <DownloadIcon size={18}/>
                            </div>
                            <div role="button" tabindex="0" onkeydown={(e) => {
                                if(e.key === 'Enter'){
                                    e.currentTarget.click()
                                }
                            }} class="text-textcolor2 hover:text-red-400 cursor-pointer" onclick={async (e) => {
                                e.stopPropagation()
                                if(chara.chats.length === 1){
                                    notifyError(language.errors.onlyOneChat)
                                    return
                                }
                                if(isChatIdGenerating(chat.id)){
                                    notifyWarning(language.errors.deleteChatWhileGenerating)
                                    return
                                }
                                const d = await alertConfirm(`${language.removeConfirm}${chat.name}`)
                                if(d){
                                    changeChatTo(0)
                                    $ReloadGUIPointer += 1
                                    let chats = chara.chats
                                    chats.splice(chara.chats.indexOf(chat), 1)
                                    chara.chats = chats
                                    void requestImmediateSave()
                                }
                            }}>
                                <TrashIcon size={18}/>
                            </div>
                        </div>
                    </button>
                    {/each}
                    {/if}
                </div>
            </div>
            {/each}
        </div>
        <!-- chat without folder div -->
        <div class="risu-chat flex flex-col">
            {#each viewChats(chara.chats) as chat, viewIdx}
            {@const i = chatSorting || pinnedIds.size ? chara.chats.indexOf(chat) : viewIdx}
            {#if chat.folderId == null || isOrphanFolder(chat.folderId)}
            <button data-risu-chat-idx={i} onclick={(e) => onChatClick(i, e)}
            class="flex items-center text-textcolor border-solid border-0 border-darkborderc p-2 cursor-pointer rounded-md"
            class:bg-selected={(i === chara.chatPage && !$chatDeselected) || selectedChats.has(i)}>
                {#if chatSelectMode}
                    {#if selectedChats.has(i)}<SquareCheckIcon size={16} class="shrink-0 mr-2 text-primary"/>{:else}<SquareIcon size={16} class="shrink-0 mr-2 text-textcolor2"/>{/if}
                {/if}
                {#if editMode}
                    <TextInput bind:value={chara.chats[i].name} className="grow min-w-0" padding={false}/>
                {:else}
                    {@render chatLabel(chat, i)}
                {/if}
                <div class="grow flex justify-end">
                    {@render pinButton(chat)}
                    <div role="button" tabindex="0" onkeydown={(e) => {
                        if(e.key === 'Enter'){
                            e.currentTarget.click()
                        }
                    }} class="text-textcolor2 hover:text-primary mr-1 cursor-pointer" onclick={async (e) => {
                        e.stopPropagation()
                        const confirmed = await alertConfirm(`${language.copyChatConfirm}${chat.name}`)
                        if(!confirmed) return
                        if(chara.chats[i]?._placeholder){
                            await ensureChatHydrated(chara.chats, i, (chara as character).chaId)
                        }
                        if(chara.chats[i]?._placeholder){
                            alertError('Failed to load chat data.')
                            return
                        }
                        const newChat = reissueMessageIds($state.snapshot(chara.chats[i]), chara.chats[i].message.map(m => m.chatId))
                        newChat.name = createChatCopyName(newChat.name, 'Copy')
                        newChat.id = v4()
                        chara.chats.unshift(newChat)
                        changeChatTo(0)
                        chara.chats = chara.chats
                        void requestImmediateSave()
                        notifySuccess(language.copyChatSuccess)
                    }}>
                        <CopyIcon size={18}/>
                    </div>
                    <div role="button" tabindex="0" onkeydown={(e) => {
                        if(e.key === 'Enter'){
                            e.currentTarget.click()
                        }
                    }} class="text-textcolor2 hover:text-primary mr-1 cursor-pointer" onclick={() => {
                        editMode = !editMode
                    }}>
                        <PencilIcon size={18}/>
                    </div>
                    <div role="button" tabindex="0" onkeydown={(e) => {
                        if(e.key === 'Enter'){
                            e.currentTarget.click()
                        }
                    }} class="text-textcolor2 hover:text-primary mr-1 cursor-pointer" onclick={async (e) => {
                        e.stopPropagation()
                        exportChat(i)
                    }}>
                        <DownloadIcon size={18}/>
                    </div>
                    <div role="button" tabindex="0" onkeydown={(e) => {
                        if(e.key === 'Enter'){
                            e.currentTarget.click()
                        }
                    }} class="text-textcolor2 hover:text-red-400 cursor-pointer" onclick={async (e) => {
                        e.stopPropagation()
                        if(chara.chats.length === 1){
                            notifyError(language.errors.onlyOneChat)
                            return
                        }
                        if(isChatIdGenerating(chat.id)){
                            notifyWarning(language.errors.deleteChatWhileGenerating)
                            return
                        }
                        const d = await alertConfirm(`${language.removeConfirm}${chat.name}`)
                        if(d){
                            changeChatTo(0)
                            $ReloadGUIPointer += 1
                            let chats = chara.chats
                            chats.splice(i, 1)
                            chara.chats = chats
                            void requestImmediateSave()
                        }
                    }}>
                        <TrashIcon size={18}/>
                    </div>
                </div>
            </button>
            {/if}
            {/each}
        </div>
    </div>
    {/key}

    {#if chatSelectMode}
        <OrganizeBar className="mt-2" count={selectedChats.size} actions={chatActions} onDone={exitChatSelect}
            onSelectAll={() => { selectedChats = new Set(visibleChatOrder()) }} />
    {/if}

    <div class="border-t border-selected mt-2">
        <div class="flex mt-2 ml-2 items-center">
            <SortMenu sort={chatSort} modes={chatSortModes} onChange={setChatSort} className="mr-2 p-0" iconSize={18} />
            <button class="mr-2 cursor-pointer {chatSelectMode ? 'text-primary' : 'text-textcolor2'} hover:text-primary" aria-label={language.organize.select} title={language.organize.select} onclick={() => {
                if (chatSelectMode) exitChatSelect()
                else chatSelectMode = true
            }}>
                <ListChecksIcon size={18}/>
            </button>
            <ChatManageMenu {chara} className="mr-2" onChanged={() => { exitChatSelect(); destroyStb(); sorted += 1; void sleep(1).then(createStb) }} />
            <button class="text-textcolor2 hover:text-primary mr-2 cursor-pointer" onclick={() => {
                exportAllChats()
            }}>
                <DownloadIcon size={18}/>
            </button>
            <button class="text-textcolor2 hover:text-primary mr-2 cursor-pointer" onclick={() => {
                importChat()
            }}>
                <HardDriveUploadIcon size={18}/>
            </button>
            <button class="text-textcolor2 hover:text-primary mr-2 cursor-pointer" onclick={() => {
                editMode = !editMode
            }}>
                <PencilIcon size={18}/>
            </button>
            <button class="text-textcolor2 hover:text-primary mr-2 cursor-pointer" onclick={() => {
                alertStore.set({
                  type: "branches",
                  msg: ""
                })
            }}>
                <SplitIcon size={18}/>
            </button>
            <button class="text-textcolor2 hover:text-primary mr-2 cursor-pointer" onclick={() => {
                $bookmarkListOpen = true;
            }}>
                <BookmarkCheckIcon size={18}/>
            </button>
            <button class="ml-auto text-textcolor2 hover:text-primary mr-2 cursor-pointer" onclick={() => {
                if (!chara.chatFolders) {
                    chara.chatFolders = []
                }
                const folders = chara.chatFolders
                const length = chara.chatFolders.length
                folders.unshift({
                    id: v4(),
                    name: `New Folder ${length + 1}`,
                    folded: false,
                })
                chara.chatFolders = folders
                $ReloadGUIPointer += 1
            }}>
                <FolderPlusIcon size={18}/>
            </button>
        </div>

        {#if DBState.db.characters[$selectedCharID]?.chaId !== '§playground' && !$chatDeselected}
            <SetupBundleQuick />
            <ChatSettingsFold>
            {#if DBState.db.showModelInSidebar}
                <ModelBind />
            {/if}
            {#if DBState.db.showPresetInSidebar}
                <PromptBind />
            {/if}
            {#if DBState.db.showPersonaInSidebar}
                <PersonaBind />
            {/if}
            <MemoryBind />
            <Toggles bind:chara={chara} noContainer />
            <ShButton className="w-full mt-2" onclick={() => {
                const char = DBState.db.characters[$selectedCharID]
                if (!char) return
                char.chats[char.chatPage].modules ??= []
                openModuleListStore.set(true)
            }}>
                <PackageIcon size={16} class="shrink-0" />
                <span class="truncate">{language.modules}</span>
            </ShButton>
            </ChatSettingsFold>
        {/if}
    </div>
</div>
