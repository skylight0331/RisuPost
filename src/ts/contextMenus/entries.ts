// What each right-click menu holds. Pure: every entry calls an action the
// caller passes in (contextMenus/actions.ts wires them to the functions the
// screens' own buttons already use), so the lists can be tested alone.
//
// Rules shared by all menus:
// - Only things a button or menu elsewhere already does.
// - Deleting / trashing keeps that feature's own confirmation (the action
//   asks, not the menu) and is red, last, after a separator.
// - While a reply is generating (0.7.2), what the app refuses for that
//   character or chat (trash, deactivate, delete) is disabled here too, with
//   the reason as a tooltip; the action itself still refuses on its own.
import {
    BookOpenIcon, PaletteIcon,
    ArchiveIcon, ArchiveRestoreIcon, ArrowDownIcon, ArrowUpIcon, BookmarkIcon, ChevronDownIcon, ChevronRightIcon,
    CopyIcon, DownloadIcon, EyeOffIcon, FolderInputIcon, FolderPlusIcon, LanguagesIcon, MessageSquareIcon,
    PencilIcon, PinIcon, PinOffIcon, PowerOffIcon, RefreshCcwIcon, ScissorsIcon, SettingsIcon, SplitIcon,
    SquarePenIcon, Trash2Icon, UserPlusIcon, Volume2Icon, XIcon, SquareIcon, ChevronsDownUpIcon, CheckCheckIcon,
    MailIcon, ExternalLinkIcon, ArrowLeftIcon, ArrowRightIcon, ListChecksIcon,
} from '@lucide/svelte'
import { language } from 'src/lang'
import { tidyEntries, type MenuEntry } from 'src/lib/UI/ContextMenu/menuModel'

const sep = { type: 'separator' } as const

// ─── Selection (lists with a selection mode, touch) ────────────────────────

/**
 * Lists whose long press used to start selection mode (0.9.2: a long press
 * opens the menu instead): "Select" first, so that is one tap away. Only in
 * menus opened by a long press; the mouse has Ctrl/Shift+click.
 */
export function withSelectEntry(entries: (MenuEntry | null | undefined | false)[] | null | undefined, onSelect: () => void, show = true): MenuEntry[] {
    const rest = tidyEntries(entries ?? [])
    if (!show || rest.length === 0) return rest
    return tidyEntries([{ id: 'select', label: language.contextMenu.selectItem, icon: ListChecksIcon, onSelect }, sep, ...rest])
}

// ─── Characters ────────────────────────────────────────────────────────────

export interface CharacterMenuContext {
    /** char: active character; archived: deactivated (in the list, dimmed). */
    kind: 'char' | 'archived'
    /** A reply is generating in one of its chats. */
    generating: boolean
    /** Offer "Edit character" (New UI opens the chat panel's character tab). */
    canEdit?: boolean
    /** "Move up / down" in the user's order (only where the list shows that order). */
    order?: { first: boolean, last: boolean } | null
    /** Folders exist or can be picked (the move dialog also offers "No folder"). */
    canMoveToFolder?: boolean
    /** Offer "Hide from list" (the list honors nodeOnlyHiddenCharacterIds). */
    canHide?: boolean
}

export interface CharacterMenuActions {
    open: () => void
    edit?: () => void
    moveToFolder?: () => void
    moveUp?: () => void
    moveDown?: () => void
    hide?: () => void
    exportCard?: () => void
    deactivate?: () => void
    activate?: () => void
    trash: () => void
}

export function characterMenuEntries(ctx: CharacterMenuContext, a: CharacterMenuActions): MenuEntry[] {
    const t = language.contextMenu
    const busy = ctx.generating ? t.busyGenerating : undefined
    const live = ctx.kind === 'char'
    return tidyEntries([
        live
            ? { id: 'open', label: t.openChat, icon: MessageSquareIcon, onSelect: a.open }
            : { id: 'activate', label: t.activate, icon: ArchiveRestoreIcon, onSelect: a.activate ?? a.open },
        live && ctx.canEdit && a.edit ? { id: 'edit', label: t.editCharacter, icon: SquarePenIcon, onSelect: a.edit } : null,
        sep,
        ctx.canMoveToFolder && a.moveToFolder ? { id: 'move-folder', label: t.moveToFolder, icon: FolderInputIcon, onSelect: a.moveToFolder } : null,
        ctx.order && a.moveUp ? { id: 'move-up', label: t.moveUp, icon: ArrowUpIcon, disabled: ctx.order.first, onSelect: a.moveUp } : null,
        ctx.order && a.moveDown ? { id: 'move-down', label: t.moveDown, icon: ArrowDownIcon, disabled: ctx.order.last, onSelect: a.moveDown } : null,
        ctx.canHide && a.hide ? { id: 'hide', label: t.hideFromList, icon: EyeOffIcon, onSelect: a.hide } : null,
        sep,
        live && a.exportCard ? { id: 'export', label: t.exportCharacter, icon: DownloadIcon, onSelect: a.exportCard } : null,
        live && a.deactivate ? { id: 'deactivate', label: t.deactivate, icon: ArchiveIcon, disabled: ctx.generating, hint: busy, onSelect: a.deactivate } : null,
        sep,
        { id: 'trash', label: t.moveToTrash, icon: Trash2Icon, danger: true, disabled: live && ctx.generating, hint: live ? busy : undefined, onSelect: a.trash },
    ])
}

export interface FolderMenuContext {
    open: boolean
    order: { first: boolean, last: boolean }
}

export interface FolderMenuActions {
    toggle: () => void
    settings: () => void
    moveUp: () => void
    moveDown: () => void
    remove: () => void
}

export function folderMenuEntries(ctx: FolderMenuContext, a: FolderMenuActions): MenuEntry[] {
    const t = language.contextMenu
    return tidyEntries([
        { id: 'toggle', label: ctx.open ? t.collapseFolder : t.expandFolder, icon: ctx.open ? ChevronDownIcon : ChevronRightIcon, onSelect: a.toggle },
        { id: 'settings', label: t.folderSettings, icon: SettingsIcon, onSelect: a.settings },
        sep,
        { id: 'move-up', label: t.moveUp, icon: ArrowUpIcon, disabled: ctx.order.first, onSelect: a.moveUp },
        { id: 'move-down', label: t.moveDown, icon: ArrowDownIcon, disabled: ctx.order.last, onSelect: a.moveDown },
        sep,
        { id: 'delete-folder', label: t.deleteFolder, icon: Trash2Icon, danger: true, onSelect: a.remove },
    ])
}

/** The character list's "+" (and a right-click on the list's empty space). */
export function addMenuEntries(a: { addCharacter: () => void, addFolder: () => void }): MenuEntry[] {
    const t = language.contextMenu
    return tidyEntries([
        { id: 'add-character', label: t.addCharacter, icon: UserPlusIcon, onSelect: a.addCharacter },
        { id: 'add-folder', label: t.addFolder, icon: FolderPlusIcon, onSelect: a.addFolder },
    ])
}

// ─── Chats (chat list rows) ────────────────────────────────────────────────

export interface ChatMenuContext {
    pinned: boolean
    /** Has an id (pinning needs one). */
    hasId: boolean
    /** This chat is generating a reply. */
    generating: boolean
    /** The character's only chat (the app keeps at least one). */
    onlyChat: boolean
    /** Already the open chat: "Open" is left out. */
    current: boolean
}

export interface ChatMenuActions {
    open: () => void
    togglePin: () => void
    rename: () => void
    duplicate: () => void
    exportChat: () => void
    remove: () => void
}

export function chatMenuEntries(ctx: ChatMenuContext, a: ChatMenuActions): MenuEntry[] {
    const t = language.contextMenu
    const removeHint = ctx.generating ? t.busyGeneratingChat : ctx.onlyChat ? t.onlyChat : undefined
    return tidyEntries([
        ctx.current ? null : { id: 'open', label: t.openChat, icon: MessageSquareIcon, onSelect: a.open },
        ctx.hasId ? { id: 'pin', label: ctx.pinned ? t.unpin : t.pin, icon: ctx.pinned ? PinOffIcon : PinIcon, onSelect: a.togglePin } : null,
        { id: 'rename', label: t.rename, icon: PencilIcon, onSelect: a.rename },
        { id: 'duplicate', label: t.duplicateChat, icon: CopyIcon, onSelect: a.duplicate },
        { id: 'export', label: t.exportChat, icon: DownloadIcon, onSelect: a.exportChat },
        sep,
        { id: 'delete', label: t.deleteChat, icon: Trash2Icon, danger: true, disabled: ctx.generating || ctx.onlyChat, hint: removeHint, onSelect: a.remove },
    ])
}

// ─── Messages ──────────────────────────────────────────────────────────────

export interface MessageMenuContext {
    /** idx >= 0: a stored message; -1: the first message / greeting. */
    stored: boolean
    blank: boolean
    comment: boolean
    /** The message is being streamed right now. */
    streaming: boolean
    canTranslate: boolean
    translated: boolean
    editing: boolean
    editDisabled: boolean
    canReroll: boolean
    /** Swipes: previous / next. */
    canSwipe: boolean
    hasSwipes: boolean
    canTts: boolean
    bookmarks: boolean
    bookmarked: boolean
    disabled: boolean | 'allBefore'
}

export interface MessageMenuActions {
    tools?: { ko: boolean, memory: () => void, illustration: () => void }
    copy: () => void
    edit: () => void
    translate: () => void
    reroll: () => void
    prevSwipe: () => void
    nextSwipe: () => void
    deleteSwipe: () => void
    tts: () => void
    bookmark: () => void
    branch: () => void
    toggleDisabled: () => void
    toggleCutAbove: () => void
    remove: () => void
}

export function messageMenuEntries(ctx: MessageMenuContext, a: MessageMenuActions): MenuEntry[] {
    const t = language.contextMenu
    if (ctx.comment) {
        return ctx.stored ? [{ id: 'delete', label: t.deleteMessage, icon: Trash2Icon, danger: true, onSelect: a.remove }] : []
    }
    return tidyEntries([
        !ctx.blank ? { id: 'copy', label: t.copy, icon: CopyIcon, onSelect: a.copy } : null,
        ctx.stored && !ctx.streaming ? { id: 'edit', label: ctx.editing ? t.finishEdit : t.edit, icon: PencilIcon, disabled: ctx.editDisabled, onSelect: a.edit } : null,
        ctx.canTranslate && !ctx.blank && !ctx.streaming ? { id: 'translate', label: ctx.translated ? t.showOriginal : t.translate, icon: LanguagesIcon, disabled: ctx.editing, onSelect: a.translate } : null,
        ctx.stored && ctx.canTts ? { id: 'tts', label: t.readAloud, icon: Volume2Icon, onSelect: a.tts } : null,
        sep,
        ctx.canReroll ? { id: 'reroll', label: t.reroll, icon: RefreshCcwIcon, onSelect: a.reroll } : null,
        ctx.canSwipe ? { id: 'prev-swipe', label: t.prevSwipe, icon: ArrowLeftIcon, onSelect: a.prevSwipe } : null,
        ctx.canSwipe ? { id: 'next-swipe', label: t.nextSwipe, icon: ArrowRightIcon, onSelect: a.nextSwipe } : null,
        ctx.stored ? { id: 'branch', label: t.branch, icon: SplitIcon, onSelect: a.branch } : null,
        ctx.stored && ctx.bookmarks ? { id: 'bookmark', label: ctx.bookmarked ? t.removeBookmark : t.bookmark, icon: BookmarkIcon, onSelect: a.bookmark } : null,
        ctx.stored && !ctx.streaming && !ctx.blank && a.tools ? { id: 'memory', label: a.tools.ko ? '기억으로 남기기' : 'Save to PostMemory', icon: BookOpenIcon, onSelect: a.tools.memory } : null,
        ctx.stored && !ctx.streaming && !ctx.blank && a.tools ? { id: 'illustration', label: a.tools.ko ? '이 장면 그리기' : 'Illustrate this scene', icon: PaletteIcon, onSelect: a.tools.illustration } : null,
        sep,
        ctx.stored ? { id: 'toggle-disabled', label: ctx.disabled === true ? t.enableMessage : t.disableMessage, icon: PowerOffIcon, onSelect: a.toggleDisabled } : null,
        ctx.stored ? { id: 'cut-above', label: ctx.disabled === 'allBefore' ? t.uncutAbove : t.cutAbove, icon: ScissorsIcon, onSelect: a.toggleCutAbove } : null,
        sep,
        ctx.hasSwipes && ctx.stored ? { id: 'delete-swipe', label: t.deleteSwipe, icon: Trash2Icon, danger: true, onSelect: a.deleteSwipe } : null,
        ctx.stored ? { id: 'delete', label: t.deleteMessage, icon: Trash2Icon, danger: true, onSelect: a.remove } : null,
    ])
}

// ─── Notifications ─────────────────────────────────────────────────────────

export function notificationMenuEntries(ctx: { read: boolean, hasTarget: boolean }, a: { open: () => void, toggleRead: () => void, remove: () => void }): MenuEntry[] {
    const t = language.contextMenu
    return tidyEntries([
        ctx.hasTarget ? { id: 'open', label: t.openNotification, icon: ExternalLinkIcon, onSelect: a.open } : null,
        { id: 'toggle-read', label: ctx.read ? language.notifications.markUnread : language.notifications.markRead, icon: ctx.read ? MailIcon : CheckCheckIcon, onSelect: a.toggleRead },
        sep,
        { id: 'delete', label: language.notifications.remove, icon: Trash2Icon, danger: true, onSelect: a.remove },
    ])
}

export function generationCardMenuEntries(ctx: { finished: boolean, hasChat: boolean, collapsed: boolean }, a: { open: () => void, stop: () => void, toggleCollapse: () => void, dismiss: () => void }): MenuEntry[] {
    const t = language.notifications
    return tidyEntries([
        ctx.hasChat ? { id: 'open', label: t.genOpenChat, icon: MessageSquareIcon, onSelect: a.open } : null,
        !ctx.finished ? { id: 'stop', label: t.genStop, icon: SquareIcon, onSelect: a.stop } : null,
        { id: 'collapse', label: ctx.collapsed ? t.genExpand : t.genCollapse, icon: ChevronsDownUpIcon, onSelect: a.toggleCollapse },
        sep,
        { id: 'dismiss', label: t.dismiss, icon: XIcon, onSelect: a.dismiss },
    ])
}
