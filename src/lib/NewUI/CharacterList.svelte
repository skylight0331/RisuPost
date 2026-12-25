<script lang="ts">
    import { ChevronDownIcon, ChevronRightIcon, SearchIcon, PlusIcon, GitMergeIcon } from '@lucide/svelte'
    import { devDebugMode } from 'src/ts/devDebugMode.svelte'
    import { openRealmUpdateInbox } from 'src/ts/realm/realmUpdateInbox.svelte'
    import { onDestroy } from 'svelte'
    import { language } from 'src/lang'
    import { DBState, selectedCharID, settingsOpen } from 'src/ts/stores.svelte'
    import { changeChar } from 'src/ts/characters'
    import { promptActivateCharacter } from 'src/ts/characterArchive'
    import { makeAgoText } from 'src/ts/util'
    import { moveOrderEntry, type OrderDragSource, type OrderDropTarget } from 'src/ts/characterOrder'
    import { contextMenu } from 'src/lib/UI/ContextMenu/contextMenuAction'
    import { isMenuOwnedBy, toggleMenu } from 'src/lib/UI/ContextMenu/contextMenu.svelte'
    import { addMenuEntries } from 'src/ts/contextMenus/entries'
    import { addCharacterFromMenu, buildCharacterMenu, buildFolderMenu, commitOrder, newCharacterFolder, shownInLists } from 'src/ts/contextMenus/actions.svelte'
    import Avatar from './Avatar.svelte'
    import { buildCharacterTree, matches, openCharacterEditor, type CharEntry, type ArchivedEntry, type ListEntry } from './data.svelte'
    import { readPref, writePref } from './nav.svelte'
    import { autoScrollStep, computeDrop, createRowDrag, type DragRow } from './charDrag'

    interface Props {
        onPick?: () => void
        autofocus?: boolean
    }
    let { onPick = () => {}, autofocus = false }: Props = $props()

    let query = $state('')
    let order = $state<'mine' | 'recent'>(readPref('charOrder', 'mine') === 'recent' ? 'recent' : 'mine')
    let collapsed = $state<string[]>(safeParse(readPref('collapsedFolders', '[]')))
    let addButton = $state<HTMLButtonElement | null>(null)

    function safeParse(s: string): string[] {
        try { const v = JSON.parse(s); return Array.isArray(v) ? v : [] } catch { return [] }
    }

    const tree = $derived.by(() => {
        // Touch the arrays that change the list so the derived re-runs.
        void DBState.db.characterOrder
        void DBState.db.characters.length
        void DBState.db.nodeOnlyHiddenCharacterIds
        return buildCharacterTree()
    })

    // characterOrder may hold the same id twice (e.g. a plugin's "favorites"
    // folder). The tree shows every copy, like Classic; keys get a #n suffix so
    // the keyed each never sees a duplicate. Flat views (recent, search) show
    // each character once.
    function entryKey(e: ListEntry): string {
        return e.type === 'folder' ? 'f' + e.id : e.type === 'char' ? 'c' + e.index : 'a' + e.chaId
    }
    function keyed<T extends ListEntry>(list: T[]): { e: T, key: string }[] {
        const seen = new Map<string, number>()
        return list.map(e => {
            const base = entryKey(e)
            const n = seen.get(base) ?? 0
            seen.set(base, n + 1)
            return { e, key: n === 0 ? base : base + '#' + n }
        })
    }

    const flat = $derived.by(() => {
        const seen = new Set<string>()
        return tree.flatMap(e => e.type === 'folder' ? e.items : [e]).filter(e => {
            const k = entryKey(e)
            if (seen.has(k)) return false
            seen.add(k)
            return true
        })
    })
    const keyedTree = $derived(keyed(tree))
    const hasFolders = $derived(tree.some(e => e.type === 'folder'))

    const filtered = $derived.by(() => {
        if (query) return flat.filter(e => matches(e.name, query))
        if (order === 'recent') {
            return flat.filter((e): e is CharEntry => e.type === 'char')
                .map(e => ({ ...e, last: DBState.db.characters[e.index]?.lastInteraction ?? 0 }))
                .sort((a, b) => b.last - a.last)
        }
        return null
    })

    // Dragging only in "my order" without a search: the tree is the order,
    // so a drop can never rewrite the order from a filtered or sorted view.
    const dndEnabled = $derived(!filtered && !query && order === 'mine')

    function setOrder(v: 'mine' | 'recent') {
        order = v
        writePref('charOrder', v)
    }

    function toggleFolder(id: string) {
        collapsed = collapsed.includes(id) ? collapsed.filter(x => x !== id) : [...collapsed, id]
        writePref('collapsedFolders', JSON.stringify(collapsed))
    }

    function pick(e: CharEntry | ArchivedEntry) {
        settingsOpen.set(false)
        if (e.type === 'char') changeChar(e.index)
        else void promptActivateCharacter(e.chaId, {})
        onPick()
    }

    function focusOnMount(node: HTMLInputElement) {
        if (autofocus && !matchMedia('(pointer: coarse)').matches) node.focus()
    }

    // ─── "+" and right-click menus ─────────────────────────────────────────

    async function addFolder() {
        const id = await newCharacterFolder()
        // A new folder starts open, so it is there to drop characters into.
        if (id && collapsed.includes(id)) toggleFolder(id)
    }

    const addEntries = () => addMenuEntries({ addCharacter: () => addCharacterFromMenu(onPick), addFolder })

    function rowMenu(el: HTMLElement) {
        const folderId = el.dataset.folderId
        if (folderId && el.dataset.dnd === 'folder') {
            return buildFolderMenu(folderId, !collapsed.includes(folderId), () => toggleFolder(folderId))
        }
        const chaId = el.dataset.chaId
        if (!chaId) return null
        return buildCharacterMenu({
            chaId,
            name: el.dataset.name ?? '',
            archived: el.dataset.archived === 'true',
            folderId: el.dataset.inFolder || undefined,
            orderMoves: dndEnabled,
            edit: (i) => { openCharacterEditor(i, changeChar); onPick() },
            afterOpen: onPick,
        })
    }

    // ─── Drag to reorder (mouse and pen) ───────────────────────────────────

    let listEl = $state<HTMLElement | null>(null)
    let scrollEl = $state<HTMLElement | null>(null)

    let drag = $state<null | {
        source: OrderDragSource
        label: string
        key: string
        x: number
        y: number
        target: OrderDropTarget | null
        lineTop: number | null
        indent: boolean
        into: string | null
    }>(null)
    let scrollTimer = 0
    let pressedRow: HTMLElement | null = null

    function sourceOf(row: HTMLElement): OrderDragSource | null {
        if (row.dataset.dnd === 'folder' && row.dataset.folderId) return { kind: 'folder', folderId: row.dataset.folderId }
        if (row.dataset.dnd === 'char' && row.dataset.chaId) {
            return { kind: 'char', chaId: row.dataset.chaId, folderId: row.dataset.inFolder || undefined, index: Number(row.dataset.dndIndex) }
        }
        return null
    }

    function measureRows(): DragRow[] {
        if (!listEl) return []
        return [...listEl.querySelectorAll<HTMLElement>('[data-dnd]')].map((el) => {
            const r = el.getBoundingClientRect()
            const isFolder = el.dataset.dnd === 'folder'
            return {
                kind: isFolder ? 'folder' : 'char',
                orderIndex: Number(el.dataset.dndIndex),
                folderId: isFolder ? el.dataset.folderId : (el.dataset.inFolder || undefined),
                open: isFolder ? el.getAttribute('aria-expanded') === 'true' : undefined,
                top: r.top,
                bottom: r.bottom,
            } satisfies DragRow
        })
    }

    function updateTarget() {
        if (!drag || !listEl) return
        const result = computeDrop(measureRows(), drag.y, drag.source, DBState.db.characterOrder?.length ?? 0)
        // A drop that changes nothing the list shows draws nothing.
        const valid = result && moveOrderEntry(DBState.db.characterOrder ?? [], drag.source, result.target, shownInLists())
        if (!result || !valid) {
            drag.target = null; drag.lineTop = null; drag.into = null
            return
        }
        const listTop = listEl.getBoundingClientRect().top
        drag.target = result.target
        drag.lineTop = result.lineY === null ? null : result.lineY - listTop
        drag.indent = result.indent
        drag.into = result.into
    }

    function stopDragVisuals() {
        drag = null
        cancelAnimationFrame(scrollTimer)
        scrollTimer = 0
        listEl?.closest('.nu-root')?.classList.remove('nu-dragging-rows')
    }

    // Press / threshold / Esc / click swallowing: charDrag.ts createRowDrag.
    const rowDrag = createRowDrag<OrderDragSource>({
        begin(e) {
            if (!dndEnabled) return null
            const row = (e.target as Element).closest<HTMLElement>('[data-dnd]')
            if (!row || !listEl?.contains(row)) return null
            pressedRow = row
            return sourceOf(row)
        },
        start(source, e) {
            drag = {
                source, label: pressedRow?.dataset.name ?? '', key: pressedRow?.dataset.dndKey ?? '',
                x: e.clientX, y: e.clientY, target: null, lineTop: null, indent: false, into: null,
            }
            listEl?.closest('.nu-root')?.classList.add('nu-dragging-rows')
            getSelection()?.removeAllRanges()
            startAutoScroll()
        },
        move(_source, e) {
            if (!drag) return
            drag.x = e.clientX
            drag.y = e.clientY
            updateTarget()
        },
        drop(source) {
            const target = drag?.target ?? null
            stopDragVisuals()
            if (!target) return
            const next = moveOrderEntry(DBState.db.characterOrder ?? [], source, target, shownInLists())
            if (!next) return
            commitOrder(next)
            // Dropped into a closed folder: open it so the character is seen there.
            if (target.kind === 'into' && collapsed.includes(target.folderId)) toggleFolder(target.folderId)
        },
        cancel() {
            stopDragVisuals()
        },
    })

    function onPointerDown(e: PointerEvent) {
        rowDrag.pointerdown(e)
    }

    function startAutoScroll() {
        const tickScroll = () => {
            if (!drag || !scrollEl) return
            const r = scrollEl.getBoundingClientRect()
            const step = autoScrollStep(drag.y, r.top, r.bottom)
            if (step !== 0) {
                const before = scrollEl.scrollTop
                scrollEl.scrollTop += step
                if (scrollEl.scrollTop !== before) updateTarget()
            }
            scrollTimer = requestAnimationFrame(tickScroll)
        }
        scrollTimer = requestAnimationFrame(tickScroll)
    }

    onDestroy(() => rowDrag.destroy())
</script>

{#snippet row(e: CharEntry | ArchivedEntry, indent: boolean)}
    {@const dndKey = (e.folderId ? e.folderId + '/' : '') + e.chaId + ':' + (e.orderIndex ?? -1)}
    <button class="nu-row" class:nu-indent={indent} class:nu-row-dim={e.type === 'archived'}
        data-cha-id={e.chaId}
        data-name={e.name}
        data-archived={e.type === 'archived' ? 'true' : undefined}
        data-in-folder={indent ? e.folderId : undefined}
        data-dnd={dndEnabled ? 'char' : undefined}
        data-dnd-index={dndEnabled ? e.orderIndex : undefined}
        data-dnd-key={dndEnabled ? dndKey : undefined}
        data-dragging={drag && drag.key === dndKey ? 'true' : undefined}
        aria-current={e.type === 'char' && $selectedCharID === e.index ? 'true' : undefined}
        onclick={() => pick(e)}>
        <Avatar image={e.image} name={e.name} />
        <span class="nu-row-main">
            <span class="nu-row-title">{e.name || '—'}</span>
        </span>
        {#if e.type === 'archived'}
            <span class="nu-row-trail">{language.newUi.archived}</span>
        {:else if order === 'recent' && !query && (DBState.db.characters[e.index]?.lastInteraction ?? 0) > 0}
            <span class="nu-row-trail">{makeAgoText(DBState.db.characters[e.index].lastInteraction)}</span>
        {/if}
    </button>
{/snippet}

<div class="nu-charlist" style="display:flex;flex-direction:column;min-height:0;flex:1">
    <div style="display:flex;flex-direction:column;gap:var(--nu-s-2);padding:0 var(--nu-s-3) var(--nu-s-2)">
        <label class="nu-field">
            <SearchIcon size={16} aria-hidden="true" />
            <span class="nu-visually-hidden">{language.newUi.searchCharacters}</span>
            <input type="search" bind:value={query} placeholder={language.newUi.searchCharacters} use:focusOnMount
                onkeydown={(ev) => {
                    if (ev.key === 'Enter' && filtered && filtered.length > 0) pick(filtered[0])
                    if (ev.key === 'Escape' && query) { query = ''; ev.stopPropagation() }
                }} />
        </label>
        {#if !query}
            <div style="display:flex;align-items:center;justify-content:space-between">
                <div class="nu-seg" role="group" aria-label={language.newUi.sortOrder}>
                    <button aria-pressed={order === 'mine'} onclick={() => setOrder('mine')}>{language.newUi.orderMine}</button>
                    <button aria-pressed={order === 'recent'} onclick={() => setOrder('recent')}>{language.newUi.orderRecent}</button>
                </div>
                <div style="display:flex;align-items:center;gap:4px">
                    {#if devDebugMode.enabled}
                        <button class="nu-btn nu-btn-icon nu-btn-sm"
                            title={DBState.db.language === 'ko' ? 'RisuRealm 봇 업데이트 인박스' : 'RisuRealm Bot Update Inbox'}
                            aria-label={DBState.db.language === 'ko' ? 'RisuRealm 봇 업데이트 인박스' : 'RisuRealm Update Inbox'}
                            onclick={() => openRealmUpdateInbox()}>
                            <GitMergeIcon size={15} />
                        </button>
                    {/if}
                    <button class="nu-btn nu-btn-icon nu-btn-sm" title={language.newUi.addCharacter} aria-label={language.newUi.addCharacter}
                        data-nu-add-menu aria-haspopup="menu" aria-expanded={isMenuOwnedBy(addButton)}
                        bind:this={addButton}
                        onclick={(ev) => toggleMenu(ev.currentTarget, addEntries(), { label: language.contextMenu.addMenu, align: 'end', source: ev.detail === 0 ? 'keyboard' : 'button' })}>
                        <PlusIcon size={16} />
                    </button>
                </div>
            </div>
        {/if}
    </div>

    <div class="nu-scroll" style="flex:1" bind:this={scrollEl}
        use:contextMenu={{ items: () => addEntries(), label: language.contextMenu.addMenu }}>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="nu-list" bind:this={listEl} style="position:relative" data-nu-charlist={dndEnabled ? 'mine' : 'flat'}
            use:contextMenu={{ items: rowMenu, itemSelector: '[data-cha-id], [data-folder-id]', label: language.contextMenu.characterMenu }}
            onpointerdown={onPointerDown}
            ondragstart={(ev) => { if (dndEnabled) ev.preventDefault() }}>
            {#if flat.length === 0 && !hasFolders}
                <div class="nu-empty">
                    <span>{language.newUi.noCharacters}</span>
                    <button class="nu-btn nu-btn-primary" onclick={() => addCharacterFromMenu(onPick)}>{language.newUi.addCharacter}</button>
                </div>
            {:else if filtered}
                {#each filtered as e (entryKey(e))}
                    {@render row(e, false)}
                {:else}
                    <div class="nu-empty">
                        <span>{language.newUi.noMatch(query)}</span>
                        <button class="nu-btn nu-btn-secondary" onclick={() => query = ''}>{language.newUi.clearSearch}</button>
                    </div>
                {/each}
            {:else}
                {#each keyedTree as { e, key } (key)}
                    {#if e.type === 'folder'}
                        {@const open = !collapsed.includes(e.id)}
                        <button class="nu-row" data-folder-id={e.id} aria-expanded={open} onclick={() => toggleFolder(e.id)}
                            data-name={e.name}
                            data-dnd={dndEnabled ? 'folder' : undefined}
                            data-dnd-index={dndEnabled ? e.orderIndex : undefined}
                            data-dnd-key={dndEnabled ? 'f' + e.id : undefined}
                            data-dragging={drag && drag.key === 'f' + e.id ? 'true' : undefined}
                            data-drop-into={drag?.into === e.id ? 'true' : undefined}>
                            {#if open}<ChevronDownIcon size={16} aria-hidden="true" />{:else}<ChevronRightIcon size={16} aria-hidden="true" />{/if}
                            <span class="nu-folder-dot" style:background={e.color && e.color !== 'default' ? `color-mix(in srgb, ${e.color} 55%, var(--nu-bg-3))` : undefined}></span>
                            <span class="nu-row-title" style="font-weight:var(--nu-weight-medium)">{e.name}</span>
                            <span class="nu-row-trail">{e.items.length}</span>
                        </button>
                        {#if open}
                            {#each keyed(e.items) as { e: item, key: itemKey } (itemKey)}
                                {@render row(item, true)}
                            {/each}
                        {/if}
                    {:else}
                        {@render row(e, false)}
                    {/if}
                {/each}
            {/if}
            {#if drag && drag.lineTop !== null}
                <div class="nu-drop-line" class:nu-drop-line-indent={drag.indent} style:top={drag.lineTop + 'px'} aria-hidden="true"></div>
            {/if}
        </div>
    </div>
</div>

{#if drag}
    <div class="nu-drag-chip nu-chrome" style:left={drag.x + 12 + 'px'} style:top={drag.y + 8 + 'px'} aria-hidden="true">{drag.label || '—'}</div>
{/if}
