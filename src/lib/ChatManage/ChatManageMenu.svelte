<script lang="ts">
    // "Tidy chats" menu for a character's chat list (Classic chat list tool
    // row and the New UI chat panel). Opens ChatManageDialog for the bulk tools.
    import { BrushCleaningIcon, CalendarRangeIcon, CheckIcon, EraserIcon, ListOrderedIcon, PinIcon, PinOffIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import type { character } from 'src/ts/storage/database.svelte'
    import ShDropdownMenu from '../UI/GUI/ShDropdownMenu.svelte'
    import ShDropdownMenuTrigger from '../UI/GUI/ShDropdownMenuTrigger.svelte'
    import ShDropdownMenuContent from '../UI/GUI/ShDropdownMenuContent.svelte'
    import ShDropdownMenuItem from '../UI/GUI/ShDropdownMenuItem.svelte'
    import ShDropdownMenuSeparator from '../UI/GUI/ShDropdownMenuSeparator.svelte'
    import { tooltip } from 'src/ts/gui/tooltip'
    import ChatManageDialog, { type ChatManageMode } from './ChatManageDialog.svelte'
    import { chatListPrefs, setShowChatStats } from 'src/ts/chatManage/chatStats.svelte'
    import { togglePin } from 'src/ts/chatManage/actions.svelte'

    interface Props {
        chara: character
        /** Offer pinning the open chat (lists without a per-row pin button). */
        pinCurrent?: boolean
        className?: string
        iconSize?: number
        /** Called after a bulk tool changed the list (e.g. to rebuild drag handles). */
        onChanged?: () => void
    }
    let { chara, pinCurrent = false, className = '', iconSize = 18, onChanged = () => {} }: Props = $props()

    let mode = $state<ChatManageMode | null>(null)
    const currentId = $derived(chara?.chats?.[chara.chatPage]?.id)
    const currentPinned = $derived(!!currentId && (chara?.pinnedChats ?? []).includes(currentId))
</script>

<ShDropdownMenu>
    <ShDropdownMenuTrigger>
        {#snippet child({ props })}
            <button {...props} class="shrink-0 cursor-pointer text-textcolor2 hover:text-primary {className}" data-chat-manage-menu
                aria-label={language.chatManage.menu} use:tooltip={language.chatManage.menu}>
                <BrushCleaningIcon size={iconSize} />
            </button>
        {/snippet}
    </ShDropdownMenuTrigger>
    <ShDropdownMenuContent align="start" class="min-w-52">
        <ShDropdownMenuItem onSelect={() => mode = 'cleanup'} data-chat-manage="cleanup"><EraserIcon /><span>{language.chatManage.cleanup}</span></ShDropdownMenuItem>
        <ShDropdownMenuItem onSelect={() => mode = 'renumber'} data-chat-manage="renumber"><ListOrderedIcon /><span>{language.chatManage.renumber}</span></ShDropdownMenuItem>
        <ShDropdownMenuItem onSelect={() => mode = 'month'} data-chat-manage="month"><CalendarRangeIcon /><span>{language.chatManage.monthFolders}</span></ShDropdownMenuItem>
        {#if pinCurrent && currentId}
            <ShDropdownMenuSeparator />
            <ShDropdownMenuItem onSelect={() => togglePin(chara, currentId)} data-chat-manage="pin-current">
                {#if currentPinned}<PinOffIcon /><span>{language.chatManage.unpinCurrent}</span>{:else}<PinIcon /><span>{language.chatManage.pinCurrent}</span>{/if}
            </ShDropdownMenuItem>
        {/if}
        <ShDropdownMenuSeparator />
        <ShDropdownMenuItem onSelect={() => setShowChatStats(!chatListPrefs.showStats)} data-chat-manage="show-stats">
            <CheckIcon class={chatListPrefs.showStats ? '' : 'invisible'} /><span>{language.chatManage.showStats}</span>
        </ShDropdownMenuItem>
    </ShDropdownMenuContent>
</ShDropdownMenu>

{#if mode && chara}
    <ChatManageDialog {chara} {mode} onClose={() => mode = null} {onChanged} />
{/if}
