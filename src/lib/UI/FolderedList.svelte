<script lang="ts">
    // Management list with collapsible folders. Items and folders are both
    // reorderable via Sortable (same pattern as SideChatList's chat folders:
    // one Sortable container per folder sharing a group, plus one for the
    // folder wrappers). Every drag action also has a menu equivalent so touch
    // users are never stuck.
    //
    // The parent owns the data. After any drag/menu action this component
    // reports the full new item order + folder membership via `onItemsChange`
    // and the folder array via `onFoldersChange`.
    import { untrack, type Snippet } from "svelte";
    import { ArrowDownToLineIcon, ArrowUpToLineIcon, ChevronDownIcon, ChevronRightIcon, EllipsisVerticalIcon, FolderIcon, FolderInputIcon, FolderPlusIcon, ListChecksIcon, SearchIcon, SquareCheckIcon, SquareIcon, TrashIcon } from "@lucide/svelte";
    import type { SortableEvent } from "sortablejs";
    import { v4 as uuidv4 } from "uuid";
    import { language } from "src/lang";
    import { alertConfirm, alertInput, alertSelect } from "src/ts/alert";
    import { DEFAULT_ORGANIZE_SORT, groupByFolder, loadOrganizeSort, moveToEdge, rangeBetween, saveOrganizeSort, sortForView, type OrganizeSort, type OrganizeSortKeys, type OrganizeSortMode } from "src/ts/folders";
    import SortMenu from "./Organize/SortMenu.svelte";
    import OrganizeBar, { type OrganizeAction } from "./Organize/OrganizeBar.svelte";
    import { longPressRelease, selectionModifier } from "./Organize/longPress";
    import { tooltip } from "src/ts/gui/tooltip";
    import type { PromptPresetFolder } from "src/ts/storage/database.svelte";
    import ShSortableList from "./GUI/ShSortableList.svelte";
    import ShButton from "./GUI/ShButton.svelte";
    import ShDropdownMenu from "./GUI/ShDropdownMenu.svelte";
    import ShDropdownMenuTrigger from "./GUI/ShDropdownMenuTrigger.svelte";
    import ShDropdownMenuContent from "./GUI/ShDropdownMenuContent.svelte";
    import ShDropdownMenuItem from "./GUI/ShDropdownMenuItem.svelte";
    import ShDropdownMenuSeparator from "./GUI/ShDropdownMenuSeparator.svelte";
    import { contextMenu, isTouchHoldEvent } from "./ContextMenu/contextMenuAction";
    import { withSelectEntry } from "src/ts/contextMenus/entries";
    import type { MenuEntry } from "./ContextMenu/menuModel";
    import { ArrowDownIcon, ArrowUpIcon, CopyIcon, DownloadIcon, PencilIcon, Trash2Icon } from "@lucide/svelte";

    export interface FolderedItemPlacement {
        /** Index into the parent's current item array. */
        index: number
        folderId: string | undefined
    }

    interface Props {
        folders: PromptPresetFolder[];
        /** One entry per item, parallel to the parent's item array. */
        itemFolderIds: (string | undefined)[];
        /** Text used for the search filter, parallel to the item array. */
        itemSearchTexts: string[];
        selectedIndex?: number;
        searchPlaceholder?: string;
        /** localStorage key for remembering collapsed folders on this device. */
        storageKey?: string;
        onSelect: (index: number) => void;
        onItemsChange: (placements: FolderedItemPlacement[]) => void;
        onFoldersChange: (folders: PromptPresetFolder[]) => void;
        /** Optional per-item menu actions. Rendered only when provided. */
        onDuplicate?: (index: number) => void;
        onExport?: (index: number) => void;
        onDelete?: (index: number) => void;
        itemContent: Snippet<[number]>;
        /** Optional inline panel rendered under items for which `isExpanded` returns true.
         *  Unlike itemContent it sits outside the click/hover header, so it can hold inputs. */
        itemPanel?: Snippet<[number]>;
        isExpanded?: (index: number) => boolean;
        /** Extra menu entries per item, rendered before the destructive ones. */
        itemMenu?: Snippet<[number]>;
        /**
         * The same page-specific entries for the right-click menu (0.7.5), in
         * the shared popup menu's data form. The list adds its own
         * folder / move / duplicate / export / remove entries after them,
         * exactly as in the ⋮ menu.
         */
        itemMenuEntries?: (index: number, at: (run: (index: number) => void) => () => void) => MenuEntry[];
        /**
         * The item object at an index. With it, a right-click menu finds its item
         * again when an entry runs (the list may have changed while it was open)
         * and does nothing if the item is gone.
         */
        itemAt?: (index: number) => unknown;
        /** Accessible name of the right-click menu. */
        menuLabel?: string;
        /** Toolbar content shown top-left, opposite the "new folder" button. */
        actions?: Snippet;
        /** Opt-in view-only sort: localStorage key for the choice on this device. */
        sortStorageKey?: string;
        sortModes?: OrganizeSortMode[];
        itemSortKeys?: (index: number) => OrganizeSortKeys;
        /** Opt-in multi-select (Ctrl/Shift+click, "select" button, long press on touch). */
        selectable?: boolean;
        /** Delete several items at once; indexes are into the parent array. Confirmation is done here. */
        onBulkDelete?: (indexes: number[]) => void | Promise<void>;
        /** Extra bulk actions (e.g. on/off) for the current selection. */
        bulkActions?: (indexes: number[]) => OrganizeAction[];
    }

    let {
        folders,
        itemFolderIds,
        itemSearchTexts,
        selectedIndex = -1,
        searchPlaceholder = language.search,
        storageKey,
        onSelect,
        onItemsChange,
        onFoldersChange,
        onDuplicate,
        onExport,
        onDelete,
        itemContent,
        itemPanel,
        isExpanded = () => false,
        itemMenu,
        itemMenuEntries,
        itemAt,
        menuLabel,
        actions,
        sortStorageKey,
        sortModes = ['custom', 'name'],
        itemSortKeys,
        selectable = false,
        onBulkDelete,
        bulkActions,
    }: Props = $props();

    let rootEl: HTMLDivElement = $state();
    let searchQuery = $state('');
    let collapsed = $state<Set<string>>(loadCollapsed());

    const groups = $derived(groupByFolder(itemFolderIds, folders));
    const query = $derived(searchQuery.trim().toLocaleLowerCase());
    // Dragging while a search filter hides rows would reorder against an
    // incomplete DOM, so drag is disabled during search (menus still work).
    // Read once: the storage key and modes are fixed per page.
    let sort = $state<OrganizeSort>(untrack(() => sortStorageKey ? loadOrganizeSort(sortStorageKey, sortModes) : { ...DEFAULT_ORGANIZE_SORT }));
    const sorting = $derived(sort.mode !== 'custom' && !!itemSortKeys);
    // A sorted view is not the stored order, so dragging is off while sorted.
    const dragDisabled = $derived(query.length > 0 || sorting);
    const viewGroups = $derived(sorting
        ? groups.map(group => ({ ...group, indexes: sortForView(group.indexes, itemSortKeys, sort) }))
        : groups);

    function setSort(next: OrganizeSort) {
        sort = next;
        if (sortStorageKey) saveOrganizeSort(sortStorageKey, next);
    }

    // Selection holds parent indexes, which shift on any reorder: every
    // change to the item list ends the selection.
    let selectMode = $state(false);
    let selected = $state<Set<number>>(new Set());
    let selectAnchor: number | null = null;
    const visibleOrder = $derived(viewGroups.flatMap(group =>
        collapsed.has(group.folder?.id ?? '') ? [] : group.indexes.filter(matches)));

    $effect(() => {
        void itemFolderIds.length;
        clearSelection();
    });

    function clearSelection() {
        selected = new Set();
        selectAnchor = null;
    }

    function exitSelect() {
        selectMode = false;
        clearSelection();
    }

    function pickItem(index: number, mode: 'toggle' | 'range') {
        if (!Number.isInteger(index)) return;
        selectMode = true;
        const next = new Set(selected);
        if (mode === 'range' && selectAnchor !== null) {
            for (const i of rangeBetween(visibleOrder, selectAnchor, index)) next.add(i);
        } else {
            if (next.has(index)) next.delete(index);
            else next.add(index);
            selectAnchor = index;
        }
        selected = next;
    }

    function onRowClick(index: number, e: MouseEvent) {
        if (selectable) {
            const mod = selectionModifier(e);
            if (mod || selectMode) {
                pickItem(index, mod ?? 'toggle');
                return;
            }
        }
        onSelect(index);
    }

    function selectedInDataOrder(): number[] {
        return placementsFromData().map(p => p.index).filter(i => selected.has(i));
    }

    async function bulkMoveToFolder() {
        const picked = selectedInDataOrder();
        if (picked.length === 0) return;
        const options = [...folders.map(f => f.name), language.folderUncategorized, language.cancel];
        const sel = parseInt(await alertSelect(options));
        if (Number.isNaN(sel) || sel >= options.length - 1) return;
        const folderId = sel < folders.length ? folders[sel].id : undefined;
        const placements = placementsFromData().filter(p => !selected.has(p.index));
        const lastInGroup = placements.map(p => p.folderId).lastIndexOf(folderId);
        placements.splice(lastInGroup + 1, 0, ...picked.map(index => ({ index, folderId })));
        onItemsChange(placements);
        exitSelect();
    }

    function bulkMoveToEdge(edge: 'top' | 'bottom') {
        onItemsChange(groups.flatMap(group =>
            moveToEdge(group.indexes, i => selected.has(i), edge).map(index => ({ index, folderId: group.folder?.id }))));
        exitSelect();
    }

    async function bulkDelete() {
        const picked = selectedInDataOrder();
        if (picked.length === 0 || !onBulkDelete) return;
        if (!await alertConfirm(language.organize.removeConfirm(picked.length))) return;
        await onBulkDelete(picked);
        exitSelect();
    }

    const organizeActions = $derived.by((): OrganizeAction[] => {
        const list: OrganizeAction[] = [
            { label: language.organize.moveToFolder, icon: FolderInputIcon, onclick: bulkMoveToFolder },
            { label: language.organize.moveTop, icon: ArrowUpToLineIcon, onclick: () => bulkMoveToEdge('top'), disabled: sorting },
            { label: language.organize.moveBottom, icon: ArrowDownToLineIcon, onclick: () => bulkMoveToEdge('bottom'), disabled: sorting },
        ];
        if (bulkActions) list.push(...bulkActions([...selected]));
        if (onBulkDelete) list.push({ label: language.organize.remove, icon: TrashIcon, onclick: bulkDelete, destructive: true });
        return list;
    });

    function matches(index: number) {
        return !query || (itemSearchTexts[index] ?? '').toLocaleLowerCase().includes(query);
    }

    function loadCollapsed(): Set<string> {
        if (!storageKey) return new Set();
        try {
            const raw = localStorage.getItem(storageKey);
            return new Set(raw ? JSON.parse(raw) as string[] : []);
        } catch {
            return new Set();
        }
    }

    function toggleCollapsed(folderId: string) {
        const next = new Set(collapsed);
        if (next.has(folderId)) next.delete(folderId);
        else next.add(folderId);
        collapsed = next;
        if (storageKey) {
            try { localStorage.setItem(storageKey, JSON.stringify([...next])); } catch {}
        }
    }

    /** Current placements as rendered in the DOM (source of truth right after a drop). */
    function placementsFromDom(): FolderedItemPlacement[] {
        const out: FolderedItemPlacement[] = [];
        rootEl.querySelectorAll<HTMLElement>('[data-folder-container]').forEach(container => {
            const folderId = container.dataset.folderContainer || undefined;
            // Items sit one level down inside the ShSortableList wrapper div.
            container.querySelectorAll<HTMLElement>('[data-sortable-key]').forEach(item => {
                out.push({ index: Number(item.dataset.sortableKey), folderId });
            });
        });
        return out;
    }

    /** Current placements from data (for menu-driven edits). */
    function placementsFromData(): FolderedItemPlacement[] {
        return groups.flatMap(group => group.indexes.map(index => ({ index, folderId: group.folder?.id })));
    }

    function onItemDrop(_orderedKeys: string[], _event: SortableEvent) {
        clearSelection();
        onItemsChange(placementsFromDom());
    }

    function onFolderDrop(orderedIds: string[]) {
        const byId = new Map(folders.map(folder => [folder.id, folder]));
        onFoldersChange(orderedIds.map(id => byId.get(id)).filter((folder): folder is PromptPresetFolder => !!folder));
    }

    async function createFolder() {
        const name = (await alertInput(language.folderNameInput))?.trim();
        if (!name) return;
        const id = uuidv4();
        onFoldersChange([...folders, { id, name }]);
    }

    async function renameFolder(folder: PromptPresetFolder) {
        const name = (await alertInput(language.folderNameInput, [], folder.name))?.trim();
        if (!name || name === folder.name) return;
        onFoldersChange(folders.map(f => f.id === folder.id ? { ...f, name } : f));
    }

    async function deleteFolder(folder: PromptPresetFolder) {
        if (!await alertConfirm(language.folderDeleteKeepItems)) return;
        onItemsChange(placementsFromData().map(p => p.folderId === folder.id ? { ...p, folderId: undefined } : p));
        onFoldersChange(folders.filter(f => f.id !== folder.id));
    }

    function moveFolder(folder: PromptPresetFolder, delta: -1 | 1) {
        const from = folders.findIndex(f => f.id === folder.id);
        const to = from + delta;
        if (from < 0 || to < 0 || to >= folders.length) return;
        const next = [...folders];
        next.splice(from, 1);
        next.splice(to, 0, folder);
        onFoldersChange(next);
    }

    async function moveItemToFolder(index: number) {
        const options = [...folders.map(f => f.name), language.folderUncategorized, language.cancel];
        const sel = parseInt(await alertSelect(options));
        if (Number.isNaN(sel) || sel >= options.length - 1) return;
        const folderId = sel < folders.length ? folders[sel].id : undefined;
        const placements = placementsFromData().filter(p => p.index !== index);
        // Append at the end of the chosen group.
        const lastInGroup = placements.map(p => p.folderId).lastIndexOf(folderId);
        placements.splice(lastInGroup + 1, 0, { index, folderId });
        onItemsChange(placements);
    }

    /** Whether moveItem(index, delta) would do anything (same folder, inside the list). */
    function canMoveItem(index: number, delta: -1 | 1): boolean {
        const placements = placementsFromData();
        const from = placements.findIndex(p => p.index === index);
        const to = from + delta;
        return from >= 0 && to >= 0 && to < placements.length && placements[to].folderId === placements[from].folderId;
    }

    // Right-click on a row / folder header (0.7.5): the ⋮ menu's entries in
    // the shared popup menu. Text fields in an open panel keep the browser menu.
    function rowMenuEntries(el: HTMLElement): MenuEntry[] | null {
        const folderId = el.dataset.folderedFolder;
        if (folderId !== undefined) {
            const folder = folders.find(f => f.id === folderId);
            if (!folder) return null;
            const i = folders.indexOf(folder);
            return [
                { id: 'rename-folder', label: language.renameFolder, icon: PencilIcon, onSelect: () => renameFolder(folder) },
                { id: 'move-up', label: language.moveUp, icon: ArrowUpIcon, disabled: i <= 0, onSelect: () => moveFolder(folder, -1) },
                { id: 'move-down', label: language.moveDown, icon: ArrowDownIcon, disabled: i >= folders.length - 1, onSelect: () => moveFolder(folder, 1) },
                { type: 'separator' },
                { id: 'delete-folder', label: language.remove, icon: TrashIcon, danger: true, onSelect: () => deleteFolder(folder) },
            ];
        }
        const index = Number(el.dataset.folderedRow);
        if (!Number.isInteger(index)) return null;
        const ref = itemAt?.(index);
        const at = (run: (i: number) => void) => () => {
            let i = index;
            if (itemAt) {
                i = -1;
                for (let k = 0; k < itemFolderIds.length; k++) if (itemAt(k) === ref) { i = k; break; }
            }
            if (i >= 0) run(i);
        };
        const own = itemMenuEntries?.(index, at) ?? [];
        // A page's red entries go last, with the list's own remove.
        const ownSafe = own.filter(e => e.type === 'separator' || !e.danger);
        const ownDanger = own.filter(e => e.type !== 'separator' && e.danger);
        return [
            ...ownSafe,
            { type: 'separator' },
            { id: 'move-folder', label: language.folderMoveTo, icon: FolderIcon, onSelect: at(moveItemToFolder) },
            { id: 'move-up', label: language.moveUp, icon: ArrowUpIcon, disabled: !canMoveItem(index, -1), onSelect: at((i) => moveItem(i, -1)) },
            { id: 'move-down', label: language.moveDown, icon: ArrowDownIcon, disabled: !canMoveItem(index, 1), onSelect: at((i) => moveItem(i, 1)) },
            { type: 'separator' },
            onDuplicate ? { id: 'duplicate', label: language.personaDuplicate, icon: CopyIcon, onSelect: at(onDuplicate) } : null,
            onExport ? { id: 'export', label: language.export, icon: DownloadIcon, onSelect: at(onExport) } : null,
            { type: 'separator' },
            ...ownDanger,
            onDelete ? { id: 'delete', label: language.remove, icon: Trash2Icon, danger: true, onSelect: at(onDelete) } : null,
        ].filter(Boolean) as MenuEntry[];
    }

    // A long press (touch) on a row: "Select" first, as the long press did before 0.9.2.
    function rowMenu(el: HTMLElement, e: MouseEvent | KeyboardEvent): MenuEntry[] | null {
        const entries = rowMenuEntries(el);
        const index = Number(el.dataset.folderedRow);
        if (!entries || el.dataset.folderedRow === undefined || !Number.isInteger(index)) return entries;
        return withSelectEntry(entries, () => pickItem(index, 'toggle'), selectable && !selectMode && isTouchHoldEvent(e));
    }

    function moveItem(index: number, delta: -1 | 1) {
        const placements = placementsFromData();
        const from = placements.findIndex(p => p.index === index);
        const to = from + delta;
        if (from < 0 || to < 0 || to >= placements.length) return;
        if (placements[to].folderId !== placements[from].folderId) return;
        const [moved] = placements.splice(from, 1);
        placements.splice(to, 0, moved);
        onItemsChange(placements);
    }
</script>

<div class="flex flex-col gap-2" bind:this={rootEl}
    use:contextMenu={{ items: rowMenu, itemSelector: '[data-foldered-row], [data-foldered-folder]', label: menuLabel, touch: !selectMode }}
    use:longPressRelease={{
        // Outside selection mode a long press opens the menu (its "Select" starts selection mode).
        enabled: selectable && selectMode,
        itemSelector: '[data-sortable-key]',
        onLongPress: (el) => pickItem(Number(el.dataset.sortableKey), 'toggle'),
    }}>
    <!-- flex-wrap: with 3+ actions the toolbar overflowed 360px phones -->
    <div class="flex flex-wrap items-center gap-2">
        {@render actions?.()}
        <div class="grow"></div>
        {#if sortStorageKey && itemSortKeys}
            <SortMenu {sort} modes={sortModes} onChange={setSort} className="p-1.5" iconSize={18} />
        {/if}
        {#if selectable}
            <button class="shrink-0 p-1.5 rounded cursor-pointer {selectMode ? 'text-primary' : 'text-textcolor2'} hover:text-textcolor"
                aria-label={language.organize.select} use:tooltip={language.organize.select}
                onclick={() => { if (selectMode) exitSelect(); else selectMode = true; }}>
                <ListChecksIcon size={18}/>
            </button>
        {/if}
        <ShButton size="sm" variant="outline" onclick={createFolder}><FolderPlusIcon />{language.folderNew}</ShButton>
    </div>
    <div class="risu-field-border flex items-center gap-2 rounded-md px-3">
        <SearchIcon size={18} class="text-textcolor2 shrink-0"/>
        <input bind:value={searchQuery} placeholder={searchPlaceholder}
            class="w-full py-2 bg-transparent text-textcolor outline-none"/>
    </div>

    <ShSortableList
        className="flex flex-col gap-2"
        disabled={dragDisabled}
        draggable="[data-folder-key]"
        dataAttribute="data-folder-key"
        options={{ group: 'foldered-list-folders' }}
        onReorder={onFolderDrop}
    >
        {#each viewGroups as group (group.folder?.id ?? '')}
            {#if group.folder}
                {@const folder = group.folder}
                {@const isCollapsed = collapsed.has(folder.id)}
                <div data-folder-key={folder.id} class="rounded-md border border-darkborderc bg-darkbg">
                    <div class="flex items-center gap-2 px-2 py-2 text-textcolor cursor-pointer select-none"
                        role="button" tabindex="0" data-foldered-folder={folder.id}
                        onclick={() => toggleCollapsed(folder.id)}
                        onkeydown={(e) => { if (e.key === 'Enter') toggleCollapsed(folder.id) }}>
                        {#if isCollapsed}<ChevronRightIcon size={16} class="shrink-0 text-textcolor2"/>{:else}<ChevronDownIcon size={16} class="shrink-0 text-textcolor2"/>{/if}
                        <FolderIcon size={16} class="shrink-0 text-textcolor2"/>
                        <span class="truncate grow">{folder.name}</span>
                        <span class="text-xs text-textcolor2">{group.indexes.length}</span>
                        {@render folderMenu(folder)}
                    </div>
                    <div data-folder-container={folder.id} class:hidden={isCollapsed}>
                        <ShSortableList
                            className="flex flex-col px-2 pb-2 gap-0.5 min-h-8"
                            disabled={dragDisabled}
                            options={{ group: 'foldered-list-items' }}
                            onReorder={onItemDrop}
                        >
                            {#each group.indexes as index (index)}
                                {@render row(index)}
                            {:else}
                                <div class="no-sort text-xs text-textcolor2 text-center py-1">{language.none}</div>
                            {/each}
                        </ShSortableList>
                    </div>
                </div>
            {/if}
        {/each}
    </ShSortableList>

    {#each viewGroups as group (group.folder?.id ?? '')}
        {#if !group.folder}
            {@const isCollapsed = collapsed.has('')}
            <div class="rounded-md border border-darkborderc bg-darkbg">
                <!-- Always shown (even with no folders) so users discover that folders exist. -->
                    <!-- Same structure/sizing as a folder header (icon + menu-width spacer) so rows line up. -->
                    <div class="flex items-center gap-2 px-2 py-2 text-textcolor2 cursor-pointer select-none"
                        role="button" tabindex="0"
                        onclick={() => toggleCollapsed('')}
                        onkeydown={(e) => { if (e.key === 'Enter') toggleCollapsed('') }}>
                        {#if isCollapsed}<ChevronRightIcon size={16} class="shrink-0"/>{:else}<ChevronDownIcon size={16} class="shrink-0"/>{/if}
                        <FolderIcon size={16} class="shrink-0"/>
                        <span class="truncate grow">{language.folderUncategorized}</span>
                        <span class="text-xs">{group.indexes.length}</span>
                        <span class="shrink-0 p-1 w-6 h-6" aria-hidden="true"></span>
                    </div>
                <div data-folder-container="" class:hidden={isCollapsed}>
                    <ShSortableList
                        className="flex flex-col px-2 pb-2 gap-0.5 min-h-8"
                        disabled={dragDisabled}
                        options={{ group: 'foldered-list-items' }}
                        onReorder={onItemDrop}
                    >
                        {#each group.indexes as index (index)}
                            {@render row(index)}
                        {/each}
                    </ShSortableList>
                </div>
            </div>
        {/if}
    {/each}
    {#if selectMode}
        <OrganizeBar className="sticky bottom-2 z-10" count={selected.size} actions={organizeActions} onDone={exitSelect}
            onSelectAll={() => { selected = new Set(visibleOrder); }} />
    {/if}
</div>

{#snippet row(index)}
    <div data-sortable-key={String(index)} data-sortable-no-scale class:hidden={!matches(index)}>
    <!-- Header line is the only click/hover target; an expanded panel below it is inert. -->
    <div
        class="flex items-center gap-2 rounded-md px-2 min-h-11 py-1 text-textcolor cursor-pointer {index === selectedIndex || selected.has(index) ? 'bg-selected' : 'risu-interactive-surface'}"
        role="button" tabindex="0" data-foldered-row={index}
        onclick={(e) => onRowClick(index, e)}
        onkeydown={(e) => {
            // Only the header itself — inputs rendered inside itemContent must keep their Space/Enter.
            if (e.target !== e.currentTarget) return
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                if (selectMode) pickItem(index, 'toggle'); else onSelect(index)
            }
        }}>
        {#if selectMode}
            {#if selected.has(index)}<SquareCheckIcon size={18} class="shrink-0 text-primary"/>{:else}<SquareIcon size={18} class="shrink-0 text-textcolor2"/>{/if}
        {/if}
        {@render itemContent(index)}
        <ShDropdownMenu>
            <ShDropdownMenuTrigger>
                {#snippet child({ props })}
                    <button {...props} class="no-sort shrink-0 p-1 rounded text-textcolor2 risu-interactive-accent" aria-label="menu"
                        onclick={(e) => { e.stopPropagation(); (props as { onclick?: (e: MouseEvent) => void }).onclick?.(e) }}>
                        <EllipsisVerticalIcon size={16}/>
                    </button>
                {/snippet}
            </ShDropdownMenuTrigger>
            <ShDropdownMenuContent align="end" class="min-w-40">
                {@render itemMenu?.(index)}
                <ShDropdownMenuItem onSelect={() => moveItemToFolder(index)}><FolderIcon /><span>{language.folderMoveTo}</span></ShDropdownMenuItem>
                <ShDropdownMenuItem onSelect={() => moveItem(index, -1)}><span>{language.moveUp}</span></ShDropdownMenuItem>
                <ShDropdownMenuItem onSelect={() => moveItem(index, 1)}><span>{language.moveDown}</span></ShDropdownMenuItem>
                {#if onDuplicate || onExport || onDelete}
                    <ShDropdownMenuSeparator />
                    {#if onDuplicate}<ShDropdownMenuItem onSelect={() => onDuplicate(index)}><span>{language.personaDuplicate}</span></ShDropdownMenuItem>{/if}
                    {#if onExport}<ShDropdownMenuItem onSelect={() => onExport(index)}><span>{language.export}</span></ShDropdownMenuItem>{/if}
                    {#if onDelete}<ShDropdownMenuItem variant="destructive" onSelect={() => onDelete(index)}><span>{language.remove}</span></ShDropdownMenuItem>{/if}
                {/if}
            </ShDropdownMenuContent>
        </ShDropdownMenu>
    </div>
    {#if itemPanel && isExpanded(index)}
        <div class="no-sort px-2 pb-2 cursor-default">
            {@render itemPanel(index)}
        </div>
    {/if}
    </div>
{/snippet}

{#snippet folderMenu(folder)}
    <ShDropdownMenu>
        <ShDropdownMenuTrigger>
            {#snippet child({ props })}
                <button {...props} class="no-sort shrink-0 p-1 rounded text-textcolor2 risu-interactive-accent" aria-label="menu"
                    onclick={(e) => { e.stopPropagation(); (props as { onclick?: (e: MouseEvent) => void }).onclick?.(e) }}>
                    <EllipsisVerticalIcon size={16}/>
                </button>
            {/snippet}
        </ShDropdownMenuTrigger>
        <ShDropdownMenuContent align="end" class="min-w-40">
            <ShDropdownMenuItem onSelect={() => renameFolder(folder)}><span>{language.renameFolder}</span></ShDropdownMenuItem>
            <ShDropdownMenuItem onSelect={() => moveFolder(folder, -1)}><span>{language.moveUp}</span></ShDropdownMenuItem>
            <ShDropdownMenuItem onSelect={() => moveFolder(folder, 1)}><span>{language.moveDown}</span></ShDropdownMenuItem>
            <ShDropdownMenuSeparator />
            <ShDropdownMenuItem variant="destructive" onSelect={() => deleteFolder(folder)}><span>{language.remove}</span></ShDropdownMenuItem>
        </ShDropdownMenuContent>
    </ShDropdownMenu>
{/snippet}
