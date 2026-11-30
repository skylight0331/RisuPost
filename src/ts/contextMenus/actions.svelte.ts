// The steps behind the right-click menus: the same calls the screens' own
// buttons make (character manager row menu, Classic rail, chat list icons),
// gathered here so New UI and Classic menus use one copy.
import { v4 } from 'uuid'
import { get } from 'svelte/store'
import { language } from 'src/lang'
import { DBState, ReloadGUIPointer, folderSettingsTarget, selectedCharID } from 'src/ts/stores.svelte'
import { addCharacter, changeChar, exportChat, removeChar } from 'src/ts/characters'
import { exportChar } from 'src/ts/characterCards'
import { activateCharacter, archiveCharacter, promptActivateCharacter, trashDeactivatedCharacter } from 'src/ts/characterArchive'
import { changeChatTo, checkCharOrder, createChatCopyName, requestImmediateSave } from 'src/ts/globalApi.svelte'
import { alertConfirm, alertError, alertInput, alertSelect, notifyError, notifySuccess, notifyWarning } from 'src/ts/alert'
import { isCharacterGenerating, isChatIdGenerating } from 'src/ts/process/generationState'
import { findCharacterIndexbyId } from 'src/ts/util'
import { ensureChatHydrated } from 'src/ts/storage/chatStorage'
import { reissueMessageIds } from 'src/ts/chatClone'
import { togglePin } from 'src/ts/chatManage/actions.svelte'
import type { Chat, character } from 'src/ts/storage/database.svelte'
import {
    createFolder, edgesInContainer, isFolderEntry, moveCharacterToFolder, moveVisibleStep, removeFolderKeepItems, setHidden,
    type EntryVisible,
} from 'src/ts/characterOrder'
import { characterMenuEntries, chatMenuEntries, folderMenuEntries, type CharacterMenuContext } from './entries'
import type { MenuEntry } from 'src/lib/UI/ContextMenu/menuModel'

export function commitOrder(next: typeof DBState.db.characterOrder) {
    DBState.db.characterOrder = next
    checkCharOrder()
}

/**
 * Which characterOrder entries the character lists show (New UI list and
 * Classic rail use the same rules): a live, untrashed character that is not
 * hidden, or a deactivated one unless those are hidden; folders always.
 */
export function shownInLists(): EntryVisible {
    const db = DBState.db
    const live = new Set<string>()
    for (const c of db.characters ?? []) if (c?.chaId && !c.trashTime) live.add(c.chaId)
    const archived = new Set<string>()
    if (!db.nodeOnlyHideArchivedCharacters) {
        for (const s of db.nodeOnlyArchivedCharacters ?? []) if (s?.chaId && !s.trashedAt) archived.add(s.chaId)
    }
    const hidden = new Set(db.nodeOnlyHiddenCharacterIds ?? [])
    return (entry) => isFolderEntry(entry) || (!hidden.has(entry) && (live.has(entry) || archived.has(entry)))
}

// ─── Characters ────────────────────────────────────────────────────────────

/** Folder picker, then move (character manager's moveToFolderPrompt). */
export async function moveCharacterToFolderPrompt(chaId: string) {
    const folders = DBState.db.characterOrder.filter(isFolderEntry)
    const options = [...folders.map((f) => f.name), language.noFolder, language.cancel]
    const sel = parseInt(await alertSelect(options))
    if (Number.isNaN(sel) || sel >= options.length - 1) return
    commitOrder(moveCharacterToFolder(DBState.db.characterOrder, chaId, sel < folders.length ? folders[sel].id : undefined))
}

/** One step up / down past the next shown entry, where the row sits (folderId undefined: top level). */
export function moveCharacterStep(chaId: string, delta: -1 | 1, folderId?: string) {
    const next = moveVisibleStep(DBState.db.characterOrder ?? [], chaId, delta, folderId, shownInLists())
    if (next) commitOrder(next)
}

export function hideCharacter(chaId: string) {
    DBState.db.nodeOnlyHiddenCharacterIds = setHidden(DBState.db.nodeOnlyHiddenCharacterIds ?? [], [chaId], true)
}

/** Trash: an active character through removeChar (asks), a deactivated one gets the marker (asks). */
export async function trashCharacter(chaId: string, name: string) {
    const index = findCharacterIndexbyId(chaId)
    if (index === -1) {
        if (!await alertConfirm(language.moveToTrashConfirm + name)) return
        trashDeactivatedCharacter(chaId)
        return
    }
    await removeChar(chaId, name)
}

export async function activateArchived(chaId: string) {
    try {
        await activateCharacter(chaId)
    } catch (error) {
        alertError(language.activateCharacterFailed + (error instanceof Error ? error.message : String(error)))
    }
}

export interface CharacterMenuInput {
    chaId: string
    name: string
    /** Deactivated (stub) instead of a live character. */
    archived?: boolean
    /** The folder this row sits in (for "move up / down"), undefined: top level. */
    folderId?: string
    /** Show "move up / down" (only in a view of the user's own order). */
    orderMoves?: boolean
    /** "Edit character" handler (New UI); left out when undefined. */
    edit?: (index: number) => void
    /** Called after "Open" / "Activate" picked the character (closes a drawer). */
    afterOpen?: () => void
    canHide?: boolean
}

export function buildCharacterMenu(input: CharacterMenuInput): MenuEntry[] {
    // Everything is looked up again by chaId when an item runs: the list may
    // have changed while the menu was open.
    const index = input.archived ? -1 : findCharacterIndexbyId(input.chaId)
    const live = !input.archived && index !== -1
    const char = live ? DBState.db.characters[index] : undefined
    const order = DBState.db.characterOrder ?? []
    const ctx: CharacterMenuContext = {
        kind: live ? 'char' : 'archived',
        generating: live ? isCharacterGenerating(char) : false,
        canEdit: !!input.edit,
        order: input.orderMoves ? edgesInContainer(order, input.chaId, input.folderId, shownInLists()) : null,
        canMoveToFolder: true,
        canHide: input.canHide ?? true,
    }
    const withIndex = (run: (i: number) => void) => () => { const i = findCharacterIndexbyId(input.chaId); if (i !== -1) run(i) }
    return characterMenuEntries(ctx, {
        open: () => {
            if (live) { const i = findCharacterIndexbyId(input.chaId); if (i === -1) return; changeChar(i) }
            else void promptActivateCharacter(input.chaId, {})
            input.afterOpen?.()
        },
        edit: input.edit ? withIndex((i) => input.edit!(i)) : undefined,
        moveToFolder: () => moveCharacterToFolderPrompt(input.chaId),
        moveUp: () => moveCharacterStep(input.chaId, -1, input.folderId),
        moveDown: () => moveCharacterStep(input.chaId, 1, input.folderId),
        hide: () => hideCharacter(input.chaId),
        exportCard: withIndex((i) => { void exportChar(i) }),
        deactivate: withIndex((i) => { void archiveCharacter(i) }),
        activate: () => activateArchived(input.chaId),
        trash: () => trashCharacter(input.chaId, input.name),
    })
}

// ─── Folders ───────────────────────────────────────────────────────────────

/** "New folder" (character manager's newFolder): asks for a name, adds it at the end. */
export async function newCharacterFolder(): Promise<string | null> {
    const name = (await alertInput(language.folderNameInput))?.trim()
    if (!name) return null
    const id = v4()
    commitOrder(createFolder(DBState.db.characterOrder, id, name))
    return id
}

export async function deleteCharacterFolder(folderId: string) {
    if (!await alertConfirm(language.folderDeleteKeepItems)) return
    commitOrder(removeFolderKeepItems(DBState.db.characterOrder, folderId))
}

function moveFolderStep(folderId: string, delta: -1 | 1) {
    const next = moveVisibleStep(DBState.db.characterOrder ?? [], folderId, delta, undefined, shownInLists())
    if (next) commitOrder(next)
}

export function buildFolderMenu(folderId: string, open: boolean, toggle: () => void): MenuEntry[] {
    return folderMenuEntries({ open, order: edgesInContainer(DBState.db.characterOrder ?? [], folderId, undefined, shownInLists()) }, {
        toggle,
        settings: () => folderSettingsTarget.set(folderId),
        moveUp: () => moveFolderStep(folderId, -1),
        moveDown: () => moveFolderStep(folderId, 1),
        remove: () => deleteCharacterFolder(folderId),
    })
}

export function addCharacterFromMenu(reseter?: () => void) {
    void addCharacter({ reseter })
}

// ─── Chats (the open character's chat list) ────────────────────────────────
// A menu holds the chat object it was opened for and finds its position
// again when an item runs; a chat that is gone by then is left alone.

function indexOfChat(chara: character, chat: Chat): number {
    return chara.chats.indexOf(chat)
}

/** Same steps as the chat list's copy icon (SideChatList). */
export async function duplicateChat(chara: character, chat: Chat) {
    if (indexOfChat(chara, chat) < 0) return
    const confirmed = await alertConfirm(`${language.copyChatConfirm}${chat.name}`)
    if (!confirmed) return
    let i = indexOfChat(chara, chat)
    if (i < 0) return
    if (chara.chats[i]?._placeholder) await ensureChatHydrated(chara.chats, i, chara.chaId)
    i = indexOfChat(chara, chat)
    // Hydration may put a new object in the slot; keep to the same position then.
    const source = i >= 0 ? chara.chats[i] : undefined
    if (!source || source._placeholder) {
        if (source?._placeholder) alertError('Failed to load chat data.')
        return
    }
    const newChat = reissueMessageIds($state.snapshot(source), source.message.map((m) => m.chatId))
    newChat.name = createChatCopyName(newChat.name, 'Copy')
    newChat.id = v4()
    chara.chats.unshift(newChat)
    changeChatTo(0)
    chara.chats = chara.chats
    void requestImmediateSave()
    notifySuccess(language.copyChatSuccess)
}

/** Same steps as the chat list's trash icon: refuses the last chat and a generating one, then asks. */
export async function deleteChat(chara: character, chat: Chat) {
    if (indexOfChat(chara, chat) < 0) return
    if (chara.chats.length === 1) {
        notifyError(language.errors.onlyOneChat)
        return
    }
    if (isChatIdGenerating(chat.id)) {
        notifyWarning(language.errors.deleteChatWhileGenerating)
        return
    }
    const d = await alertConfirm(`${language.removeConfirm}${chat.name}`)
    if (!d) return
    const i = indexOfChat(chara, chat)
    if (i < 0) return
    changeChatTo(0)
    ReloadGUIPointer.update((n) => n + 1)
    const chats = chara.chats
    chats.splice(i, 1)
    chara.chats = chats
    void requestImmediateSave()
}

/** The chat list's rename (there an inline field; here a prompt with the current name). */
export async function renameChat(chara: character, chat: Chat) {
    if (indexOfChat(chara, chat) < 0) return
    const name = await alertInput(language.contextMenu.renamePrompt, undefined, chat.name ?? '')
    if (name === null || name === undefined) return
    const trimmed = String(name).trim()
    if (!trimmed || trimmed === chat.name) return
    if (indexOfChat(chara, chat) < 0) return
    chat.name = trimmed
    void requestImmediateSave()
}

export function buildChatMenu(chara: character, index: number, after?: () => void): MenuEntry[] {
    const chat = chara.chats[index]
    if (!chat) return []
    const isShown = get(selectedCharID) >= 0 && DBState.db.characters[get(selectedCharID)] === chara
    const at = (run: (i: number) => void) => () => { const i = indexOfChat(chara, chat); if (i >= 0) run(i) }
    return chatMenuEntries({
        pinned: !!chat.id && (chara.pinnedChats ?? []).includes(chat.id),
        hasId: !!chat.id,
        generating: isChatIdGenerating(chat.id),
        onlyChat: chara.chats.length <= 1,
        current: isShown && chara.chatPage === index,
    }, {
        open: at((i) => { changeChatTo(i); after?.() }),
        togglePin: at(() => togglePin(chara, chat.id)),
        rename: () => renameChat(chara, chat),
        duplicate: () => duplicateChat(chara, chat),
        exportChat: at((i) => { void exportChat(i) }),
        remove: () => deleteChat(chara, chat),
    })
}
