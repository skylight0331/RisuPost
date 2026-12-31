<script lang="ts">
    import { XIcon, LinkIcon, SunIcon, BookCopyIcon, FolderIcon, FolderOpen, PlusIcon, PowerIcon } from "@lucide/svelte";
    import { v4 } from "uuid";
    import { language } from "../../../lang";
    import { getShownCharacter, getShownChat, type loreBook } from "../../../ts/storage/database.svelte";
    import { alertConfirm, alertMd } from "../../../ts/alert";
    import Check from "../../UI/GUI/CheckInput.svelte";
    import Help from "../../Others/Help.svelte";
    import TextInput from "../../UI/GUI/TextInput.svelte";
    import NumberInput from "../../UI/GUI/NumberInput.svelte";
    import TextAreaInput from "../../UI/GUI/TextAreaInput.svelte";
    import { tokenizeAccurate } from "src/ts/tokenizer";
    import { DBState } from "src/ts/stores.svelte";
    import LoreBookList from "./LoreBookList.svelte";
    import { getContext } from 'svelte'
    import { loreFindContext, type LoreFindState } from 'src/ts/search/findLore'
    import { contextMenu } from "src/lib/UI/ContextMenu/contextMenuAction";
    import { ChevronDownIcon, ChevronRightIcon, InfoIcon, Trash2Icon } from "@lucide/svelte";
    import type { MenuEntry } from "src/lib/UI/ContextMenu/menuModel";

    interface Props {
        value: loreBook;
        onRemove?: () => void;
        onClose?: (isDetail?: boolean) => void;
        onOpen?: (isDetail?: boolean) => void;
        idx: number;
        externalLoreBooks?: loreBook[];
        idgroup: string;
        isOpen?: boolean;
        openFolders?: number;
        isLastInContainer?: boolean;
        ancestors?: string[];
    }

    let {
        value = $bindable(),
        onRemove = () => {},
        onClose = (isDetail = true) => {},
        onOpen = (isDetail = true) => {},
        idx,
        externalLoreBooks = $bindable(),
        idgroup,
        isOpen = false,
        openFolders = 0,
        isLastInContainer = false,
        ancestors = []
    }: Props = $props();
    
    const finder = getContext<LoreFindState | undefined>(loreFindContext)
    const activeField = $derived(finder?.current?.book === value ? finder.current.field : null)
    const open = $derived(isOpen || finder?.open.has(value))

    let tokens = $state(0)
    let tokenTimer: ReturnType<typeof setTimeout> | null = null
    let tokenSeq = 0
    // Re-count tokens on a debounce instead of on every content change — the
    // tokenizer runs a full CBS parse + encode, which is too heavy to do live.
    // Only when this entry is open: the token count UI renders only while open,
    // so closed entries (a big lorebook can have hundreds) must not tokenize.
    // The generation is bumped here (on content change), not in the timer, so an
    // in-flight tokenize is invalidated the moment the input changes — not only
    // once the next debounce fires 400ms later.
    $effect(() => {
        if (!open) return
        const content = value.content
        const seq = ++tokenSeq
        if (tokenTimer) clearTimeout(tokenTimer)
        tokenTimer = setTimeout(() => {
            tokenizeAccurate(content).then(result => { if (seq === tokenSeq) tokens = result })
        }, 400)
        return () => { if (tokenTimer) clearTimeout(tokenTimer) }
    })

    function isLocallyActivated(book: loreBook){
        return book.id ? getShownChat()?.localLore.some(e => e.id === book.id) : false
    }
    function activateLocally(book: loreBook){
        if(!book.id){
            book.id = v4()
        }
        
        const childLore: loreBook = {
            key: '',
            comment: '',
            content: '',
            mode: 'child',
            insertorder: 100,
            alwaysActive: true,
            secondkey: '',
            selective: false,
            id: book.id,
        }
        getShownChat().localLore.push(childLore)
    }
    function deactivateLocally(book: loreBook){
        if(!book.id) return
        const chat = getShownChat()
        const childLore = chat?.localLore?.find(e => e.id === book.id)
        if(childLore){
            chat.localLore = chat.localLore.filter(e => e.id !== book.id)
        }
    }
    function toggleLocalActive(check: boolean, book: loreBook){
        if(check){
            activateLocally(book)
        }else{
            deactivateLocally(book)
        }
    }
    // The header buttons' steps, also used by the right-click menu (0.7.5).
    function toggleOpen() {
        const wasOpen = open
        if (finder?.open.has(value)) finder.dismiss()
        if (isOpen) onClose(value.mode !== 'folder')
        else if (!wasOpen) onOpen(value.mode !== 'folder')
    }

    function toggleAlwaysActive() {
        if(value.mode === 'folder'){
            for(let i = 0; i < externalLoreBooks.length; i++){
                if(externalLoreBooks[i].folder === value.key){
                    externalLoreBooks[i].alwaysActive = !value.alwaysActive
                }
            }
        }
        value.alwaysActive = !value.alwaysActive
    }

    async function removeEntry() {
        let shouldRemove = true;
        if (value.mode === 'folder' && externalLoreBooks.some(e => e.folder === value.key)) {
            const firstConfirm = await alertConfirm(language.folderRemoveConfirm);
            if (!firstConfirm) {
                shouldRemove = false;
            }
        }

        if (shouldRemove) {
            const secondConfirm = await alertConfirm(language.removeConfirm + (value.comment || 'Unnamed Folder'));
            if (secondConfirm) {
                // onRemove in LoreBookList already closes the entry when it is
                // open; closing a closed one here drove openedDetails negative
                // and permanently killed drag reordering.
                deactivateLocally(value);
                onRemove();
            }
        }
    }

    async function removeChild() {
        const d = await alertConfirm(language.removeConfirm + getParentLoreName(value))
        if(d){
            onRemove()
        }
    }

    function headerMenu(): MenuEntry[] {
        const t = language.contextMenu
        if (value.mode === 'child') {
            return [
                { id: 'info', label: language.contextMenu.about, icon: InfoIcon, onSelect: () => alertMd(language.childLoreDesc) },
                { type: 'separator' },
                { id: 'delete', label: language.remove, icon: Trash2Icon, danger: true, onSelect: removeChild },
            ]
        }
        return [
            { id: 'toggle-open', label: open ? t.closeEntry : t.openEntry, icon: open ? ChevronDownIcon : ChevronRightIcon, onSelect: toggleOpen },
            { id: 'always-active', label: t.alwaysActive, icon: SunIcon, checked: !!value.alwaysActive, onSelect: toggleAlwaysActive },
            { type: 'separator' },
            { id: 'delete', label: language.remove, icon: Trash2Icon, danger: true, onSelect: removeEntry },
        ]
    }

    function getParentLoreName(book: loreBook){
        if(book.mode === 'child'){
            const value = getShownCharacter()?.globalLore.find(e => e.id === book.id)
            if(value){
                return value.comment.length === 0 ? value.key.length === 0 ? "Unnamed Lore" : value.key : value.comment
            }
        }
    }

    
</script>
<div class={"w-full flex flex-col " + (
    isLastInContainer ? 
        'pb-0 mb-0 border-0' : // Last item in container: no border
        'pb-2 mb-2 border-b border-b-selected last:pb-0 last:mb-0 last:border-0'
)}
    class:no-sort={value.mode === 'folder' && openFolders > 0}
    data-risu-idx={idx} data-risu-idgroup={idgroup} data-rp-lore-entry={idx} data-rp-found-field={activeField ?? undefined}
>
    <div class="flex items-center transition-colors w-full p-1" use:contextMenu={{ items: headerMenu, label: language.contextMenu.loreMenu }}>

    {#if value.mode !== 'child'}
        <button class="endflex valuer border-darkborderc flex items-center" aria-expanded={!!open} onclick={toggleOpen}>
            {#if value.mode === 'folder'}
                {#if open}
                    <FolderOpen size={20} class="mr-1" />
                {:else}
                    <FolderIcon size={20} class="mr-1" />
                {/if}
            {/if}
            {#if value.mode === 'folder'}
                <span>{value.comment.length === 0 ? "Unnamed Folder" : value.comment}</span>
            {:else}
                <span class:line-through={value.disabled} class:opacity-50={value.disabled}>{value.comment.length === 0 ? value.key.length === 0 ? "Unnamed Lore" : value.key : value.comment}</span>
            {/if}
        </button>
        {#if value.mode !== 'folder'}
            <button
                class="mr-1 cursor-pointer transition-colors {value.disabled ? 'text-red-400 hover:text-emerald-400' : 'text-emerald-400 hover:text-textcolor2'}"
                title={value.disabled ? (DBState.db.language === 'ko' ? '비활성화됨 (클릭하여 활성화)' : 'Disabled (click to enable)') : (DBState.db.language === 'ko' ? '활성화됨 (클릭하여 임시 비활성화)' : 'Enabled (click to soft-disable)')}
                aria-label={value.disabled ? 'Enable lorebook entry' : 'Disable lorebook entry'}
                aria-pressed={!value.disabled}
                onclick={() => { value.disabled = !value.disabled }}
            >
                <PowerIcon size={17} />
            </button>
        {/if}
        <button
            class="mr-1"
            class:text-textcolor2={!value.alwaysActive}
            class:text-textcolor={value.alwaysActive}
            onclick={toggleAlwaysActive}
        >
            {#if value.alwaysActive}
                <SunIcon size={20} />
            {:else}
                <LinkIcon size={20} />
            {/if}
        </button>
        <button class="valuer" onclick={removeEntry}>
            <XIcon size={20} />
        </button>
    {:else}
        <button class="endflex valuer border-darkborderc" onclick={() => alertMd(language.childLoreDesc)}>
            <BookCopyIcon size={20} class="mr-1" />
            <span>{getParentLoreName(value)}</span>
        </button>
        <button class="valuer" onclick={removeChild}>
            <XIcon size={20} />
        </button>
    {/if}
    </div>
    {#if open}
        {#if value.mode === 'folder'}
        <div class="border-0 outline-hidden w-full mt-2 flex flex-col mb-2">
            <span class="text-textcolor mt-6 mb-2">{language.folderName}</span>
            <div class="relative flex flex-col" data-rp-lore-field="comment"><TextInput bind:value={value.comment}/></div>

            <div class="mt-4">
                {#if value.key && !ancestors.includes(value.key)}
                    <LoreBookList {externalLoreBooks} showFolder={value.key} ancestors={[...ancestors, value.key]} />
                {/if}
            </div>
            
            <div class="mt-2 flex gap-1">
                <button class="text-textcolor2 hover:text-textcolor" onclick={() => {
                    externalLoreBooks.push({
                        key: '',
                        comment: '',
                        content: '',
                        mode: 'normal',
                        insertorder: 100,
                        alwaysActive: true,
                        secondkey: '',
                        selective: false,
                        folder: value.key,
                    })
                }}>
                    <PlusIcon size={20} />
                </button>
            </div>
        </div>
        {:else}
        <div class="border-0 outline-hidden w-full mt-2 flex flex-col mb-2">
            <span class="text-textcolor mt-6">{language.name} <Help key="loreName"/></span>
            <div class="relative flex flex-col" data-rp-lore-field="comment"><TextInput bind:value={value.comment}/></div>
            {#if !value.alwaysActive || activeField === 'key'}
                <span class="text-textcolor mt-6">{language.activationKeys} <Help key="loreActivationKey"/></span>
                <span class="text-xs text-textcolor2">{value.alwaysActive
                    ? (DBState.db.language === 'ko' ? '항상 활성화 중이라 이 키워드는 사용하지 않아요.' : 'Inactive while Always active is on.')
                    : language.activationKeysInfo}</span>
                <div class="relative flex flex-col" data-rp-lore-field="key"><TextInput bind:value={value.key}/></div>
            {/if}
            {#if (value.selective && !value.alwaysActive) || activeField === 'secondkey'}
                <span class="text-textcolor mt-6">{language.SecondaryKeys}</span>
                <span class="text-xs text-textcolor2">{!value.selective || value.alwaysActive
                    ? (DBState.db.language === 'ko' ? '현재 사용하지 않는 보조 키워드예요.' : 'This secondary key is inactive.')
                    : language.activationKeysInfo}</span>
                <div class="relative flex flex-col" data-rp-lore-field="secondkey"><TextInput bind:value={() => value.secondkey ?? '', text => value.secondkey = text}/></div>
            {/if}
            {#if !(value.activationPercent === undefined || value.activationPercent === null)}
                <span class="text-textcolor mt-6">{language.activationProbability}</span>
                <NumberInput bind:value={value.activationPercent} onChange={() => {
                    if(isNaN(value.activationPercent) || !value.activationPercent || value.activationPercent < 0){
                        value.activationPercent = 0
                    }
                    if(value.activationPercent > 100){
                        value.activationPercent = 100
                    }
                }} />
            {/if}
            <span class="text-textcolor mt-4">{language.insertOrder} <Help key="loreorder"/></span>
            <NumberInput bind:value={value.insertorder} min={0} max={1000}/>
            <span class="text-textcolor mt-4 mb-2">{language.prompt}</span>
            <div class="relative flex flex-col" data-rp-lore-field="content">
                <TextAreaInput highlight autocomplete="off" bind:value={value.content} />
            </div>
            <span class="text-textcolor2 mt-2 mb-2 text-sm">{tokens} {language.tokens}</span>
            <div class="flex items-center mt-4">
                <Check bind:check={value.alwaysActive} name={language.alwaysActive}/>
            </div>
            {#if !value.alwaysActive && getShownCharacter()?.globalLore?.includes(value) && DBState.db.localActivationInGlobalLorebook}
                <div class="flex items-center mt-2">
                    <Check check={isLocallyActivated(value)} onChange={(check: boolean) => toggleLocalActive(check, value)} name={language.alwaysActiveInChat}/>
                </div>
            {/if}
            {#if !value.useRegex}
                <div class="flex items-center mt-2">
                    <Check bind:check={value.selective} name={language.selective}/>
                    <Help key="loreSelective" name={language.selective}/>
                </div>
            {/if}
            {#if !value.alwaysActive}
                <div class="flex items-center mt-2">
                    <Check bind:check={value.useRegex} name={language.useRegexLorebook}/>
                    <Help key="useRegexLorebook" name={language.useRegexLorebook}/>
                </div>
            {/if}
        </div>
        {/if}
    {/if}
</div>



<style>
    .valuer:hover{
        color: rgba(16, 185, 129, 1);
        cursor: pointer;
    }

    .endflex{
        display: flex;
        flex-grow: 1;
        cursor: pointer;
    }

    /* Styles for SortableJS drag-and-drop feedback */
    :global(.risu-lore-chosen-item) {
        /* The item being dragged */
        padding-bottom: 0.5rem;
        margin-bottom: 0.5rem;
        border-bottom: 1px solid;
        border-bottom-color: var(--risu-theme-selected);
        opacity: 0.7;
    }

    :global(.risu-lore-ghost-item) {
        /* The placeholder for the drop location */
        background-color: rgba(var(--risu-theme-selected-rgb), 0.2);

    }
</style>