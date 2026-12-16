<script lang="ts">
    // The navigator folded to an icon rail (wide windows, 0.7.5). Same places
    // as the full navigator, icons only: unfold, home and the settings
    // shortcuts, plugin buttons, "+", every character in the user's order
    // (folders fold / unfold in place), then notifications and settings.
    // Names are tooltips and accessible names. No drag to reorder here; the
    // right-click menus are the character list's.
    import { FolderIcon, FolderOpenIcon, GlobeIcon, HomeIcon, PanelLeftOpenIcon, PlusIcon, SettingsIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { DBState, selectedCharID, settingsOpen, SettingsMenuIndex } from 'src/ts/stores.svelte'
    import { changeChar, deselectCharacter } from 'src/ts/characters'
    import { promptActivateCharacter } from 'src/ts/characterArchive'
    import { settingsShortcuts as shortcuts } from './settingsShortcuts'
    import { openSettings } from 'src/ts/routing'
    import { contextMenu } from 'src/lib/UI/ContextMenu/contextMenuAction'
    import { isMenuOwnedBy, toggleMenu } from 'src/lib/UI/ContextMenu/contextMenu.svelte'
    import { addMenuEntries } from 'src/ts/contextMenus/entries'
    import { addCharacterFromMenu, buildCharacterMenu, buildFolderMenu, newCharacterFolder } from 'src/ts/contextMenus/actions.svelte'
    import NotificationBell from '../Notifications/NotificationBell.svelte'
    import Avatar from './Avatar.svelte'
    import PluginButtons from './PluginButtons.svelte'
    import { buildCharacterTree, openCharacterEditor, type ArchivedEntry, type CharEntry } from './data.svelte'
    import { nuState, readPref, setNavCollapsed, writePref } from './nav.svelte'
    import { realmMode } from './realmMode.svelte'
    import { navShortcutLabel } from './navRail'

    const t = language.newUi
    const shortcut = navShortcutLabel()

    // Same pref as CharacterList: a folder folded in one view is folded in the other.
    let collapsed = $state<string[]>(safeParse(readPref('collapsedFolders', '[]')))
    function safeParse(s: string): string[] {
        try { const v = JSON.parse(s); return Array.isArray(v) ? v : [] } catch { return [] }
    }
    function toggleFolder(id: string) {
        collapsed = collapsed.includes(id) ? collapsed.filter(x => x !== id) : [...collapsed, id]
        writePref('collapsedFolders', JSON.stringify(collapsed))
    }

    const tree = $derived.by(() => {
        void DBState.db.characterOrder
        void DBState.db.characters.length
        void DBState.db.nodeOnlyHiddenCharacterIds
        return buildCharacterTree()
    })

    function pick(e: CharEntry | ArchivedEntry) {
        settingsOpen.set(false)
        if (e.type === 'char') changeChar(e.index)
        else void promptActivateCharacter(e.chaId, {})
    }

    let addButton = $state<HTMLButtonElement | null>(null)
    const addEntries = () => addMenuEntries({
        addCharacter: () => addCharacterFromMenu(),
        addFolder: async () => { const id = await newCharacterFolder(); if (id && collapsed.includes(id)) toggleFolder(id) },
    })

    function rowMenu(el: HTMLElement) {
        const folderId = el.dataset.folderId
        if (folderId) return buildFolderMenu(folderId, !collapsed.includes(folderId), () => toggleFolder(folderId))
        const chaId = el.dataset.chaId
        if (!chaId) return null
        return buildCharacterMenu({
            chaId,
            name: el.dataset.name ?? '',
            archived: el.dataset.archived === 'true',
            folderId: el.dataset.inFolder || undefined,
            orderMoves: true,
            edit: (i) => openCharacterEditor(i, changeChar),
        })
    }

    // Arrow keys move between the rail's buttons (Tab still works as usual).
    function onKeydown(e: KeyboardEvent) {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        const root = e.currentTarget as HTMLElement
        const items = [...root.querySelectorAll<HTMLElement>('button:not([disabled])')].filter(b => b.offsetParent !== null)
        const i = items.indexOf(document.activeElement as HTMLElement)
        if (i < 0) return
        e.preventDefault()
        items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus()
    }
</script>

{#snippet charButton(e: CharEntry | ArchivedEntry, inFolder: string | undefined)}
    {@const label = e.type === 'archived' ? `${e.name || '—'} (${t.archived})` : (e.name || '—')}
    <button class="nu-rail-btn nu-rail-char" class:nu-row-dim={e.type === 'archived'} class:nu-rail-infolder={!!inFolder}
        title={label} aria-label={label}
        data-cha-id={e.chaId} data-name={e.name}
        data-archived={e.type === 'archived' ? 'true' : undefined}
        data-in-folder={inFolder}
        aria-current={e.type === 'char' && $selectedCharID === e.index ? 'true' : undefined}
        onclick={() => pick(e)}>
        <Avatar image={e.image} name={e.name} />
    </button>
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="nu-rail" data-nu-rail onkeydown={onKeydown}>
    <button class="nu-rail-btn" data-nu-nav-toggle aria-expanded="false"
        title={`${t.expandSidebar} (${shortcut})`} aria-label={t.expandSidebar}
        onclick={() => setNavCollapsed(false)}>
        <PanelLeftOpenIcon size={18} />
    </button>
    <div class="nu-rail-group">
        <button class="nu-rail-btn" title={t.home} aria-label={t.home} aria-current={$selectedCharID < 0 && !$settingsOpen && !nuState.realmOpen ? 'true' : undefined}
            onclick={() => { deselectCharacter(); settingsOpen.set(false); nuState.realmOpen = false }}>
            <HomeIcon size={18} />
        </button>
        {#if realmMode.enabled}
            <button class="nu-rail-btn" title={t.realm} aria-label={t.realm} aria-current={$selectedCharID < 0 && !$settingsOpen && nuState.realmOpen ? 'true' : undefined}
                onclick={() => { deselectCharacter(); settingsOpen.set(false); nuState.realmOpen = true }}>
                <GlobeIcon size={18} />
            </button>
        {/if}
        {#each shortcuts as item (item.route)}
            {@const Icon = item.icon}
            <button class="nu-rail-btn" title={item.label()} aria-label={item.label()} data-settings-shortcut={item.route}
                aria-current={$settingsOpen && $SettingsMenuIndex === item.route ? 'true' : undefined}
                onclick={() => openSettings(item.route)}>
                <Icon size={18} />
            </button>
        {/each}
        <PluginButtons variant="menu" />
    </div>
    <div class="nu-rail-sep" role="separator"></div>
    <button class="nu-rail-btn" bind:this={addButton} title={t.addCharacter} aria-label={t.addCharacter}
        data-nu-add-menu aria-haspopup="menu" aria-expanded={isMenuOwnedBy(addButton)}
        onclick={(ev) => toggleMenu(ev.currentTarget, addEntries(), { label: language.contextMenu.addMenu, source: ev.detail === 0 ? 'keyboard' : 'button' })}>
        <PlusIcon size={18} />
    </button>
    <div class="nu-rail-list" role="list" aria-label={t.characters}
        use:contextMenu={{ items: rowMenu, itemSelector: '[data-cha-id], [data-folder-id]', label: language.contextMenu.characterMenu }}>
        {#each tree as e, i (e.type === 'folder' ? 'f' + e.id : (e.type === 'char' ? 'c' + e.index : 'a' + e.chaId) + '#' + i)}
            {#if e.type === 'folder'}
                {@const open = !collapsed.includes(e.id)}
                {@const label = `${e.name} (${e.items.length})`}
                <button class="nu-rail-btn nu-rail-folder" data-folder-id={e.id} aria-expanded={open}
                    title={label} aria-label={label} onclick={() => toggleFolder(e.id)}
                    style:color={e.color && e.color !== 'default' ? `color-mix(in srgb, ${e.color} 60%, var(--nu-text-1))` : undefined}>
                    {#if open}<FolderOpenIcon size={18} />{:else}<FolderIcon size={18} />{/if}
                </button>
                {#if open}
                    <div class="nu-rail-folder-items" role="group" aria-label={e.name}>
                        {#each e.items as item, j ('c' + item.chaId + '#' + j)}
                            {@render charButton(item, e.id)}
                        {/each}
                    </div>
                {/if}
            {:else}
                {@render charButton(e, undefined)}
            {/if}
        {/each}
    </div>
    <div class="nu-rail-foot">
        <NotificationBell variant="newui" />
        <button class="nu-rail-btn" title={t.settings} aria-label={t.settings} aria-pressed={$settingsOpen}
            onclick={() => settingsOpen.set(true)}>
            <SettingsIcon size={18} />
        </button>
    </div>
</div>
