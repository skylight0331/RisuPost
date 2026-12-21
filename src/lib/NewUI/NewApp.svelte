<script lang="ts">
    import AssistantButton from 'src/lib/PostTools/AssistantButton.svelte'
    import './newui.css'
    import { onDestroy, onMount } from 'svelte'
    import { GlobeIcon, HomeIcon, PanelLeftIcon, SearchIcon, SettingsIcon, UsersIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { DBState, selectedCharID, settingsOpen, openCharacterManager, SettingsMenuIndex } from 'src/ts/stores.svelte'
    import { toast } from 'svelte-sonner'
    import { deselectCharacter } from 'src/ts/characters'
    import CharacterManager from 'src/lib/CharacterManager/CharacterManager.svelte'
    import Navigator from './Navigator.svelte'
    import Home from './Home.svelte'
    import ChatView from './ChatView.svelte'
    import SettingsView from './SettingsView.svelte'
    import CharacterList from './CharacterList.svelte'
    import CommandPalette from './CommandPalette.svelte'
    import PluginButtons from './PluginButtons.svelte'
    import SettingsShortcuts from './SettingsShortcuts.svelte'
    import { nuState, startBackHandling, stopBackHandling, syncLayer } from './nav.svelte'
    import { realmMode, setRealmEnabled } from './realmMode.svelte'
    import { parseHandoff } from '../Region/handoff'
    import { receiveRegionLinks } from '../Region/relay'
    import { standaloneWeb } from 'src/ts/web/standalone'
    import NotificationBell from '../Notifications/NotificationBell.svelte'
    import { isMenuOpen } from 'src/lib/UI/ContextMenu/contextMenu.svelte'
    import { setNavCollapsed } from './nav.svelte'
    import { isNavToggleShortcut } from './navRail'
    import { yumi } from './yumi'
    import { installYumiFloatingDrag } from './yumiFloatingDrag'
    import { canUndoChat, undoLastChatAction } from 'src/ts/chatManage/undoStack.svelte'
    import { promptInspectorState } from 'src/ts/debug/promptInspector.svelte'
    import PromptInspectorModal from 'src/lib/Others/PromptInspectorModal.svelte'

    // The all-chats search screen is built separately; use it when present.
    const globalSearchModules = import.meta.glob('../Search/GlobalSearch.svelte')
    const loadGlobalSearch = globalSearchModules['../Search/GlobalSearch.svelte'] as (() => Promise<{ default: any }>) | undefined

    let width = $state(typeof window !== 'undefined' ? window.innerWidth : 1280)
    const layout = $derived<'wide' | 'narrow' | 'phone'>(width < 720 ? 'phone' : width < 1024 ? 'narrow' : 'wide')
    const dockInspector = $derived(width >= 1280)

    let regionLink = $state('')
    let regionRequest = $state(0)
    let regionExpanded = $state(false)
    const realmShowing = $derived(realmMode.enabled && (layout === 'phone' ? nuState.mobileTab === 'realm' : nuState.realmOpen))
    const regionOnly = $derived(regionExpanded && realmShowing && $selectedCharID < 0 && !$settingsOpen)
    function toggleRegion() {
        regionExpanded = !regionExpanded
        nuState.navOpen = false
        nuState.realmOpen = true
        nuState.mobileTab = 'realm'
    }
    function openRegion(link: string) {
        if (!realmMode.enabled) setRealmEnabled(true)
        regionLink = link
        regionRequest++
        // Opening a link must not wipe the user's last active chat.
        selectedCharID.set(-1)
        settingsOpen.set(false)
        nuState.navOpen = false
        nuState.realmOpen = true
        nuState.mobileTab = 'realm'
        regionExpanded = true
    }
    onMount(() => {
        if (parseHandoff(location.hash)) {
            openRegion(location.hash)
            history.replaceState(history.state, '', location.pathname + location.search)
        }
        startBackHandling()
    })
    onDestroy(() => stopBackHandling())
    $effect(() => {
        if (!standaloneWeb || !realmMode.enabled) return
        const id = 'risuregion-link'
        const close = receiveRegionLinks(link => {
            const ko = DBState.db.language === 'ko'
            // Do not switch a live chat or fetch a character on receipt.
            toast(ko ? 'RisuRegion에서 보낸 링크가 있어요.' : 'A link arrived from RisuRegion.', {
                id, duration: Infinity, closeButton: true,
                action: { label: ko ? '열기' : 'Open', onClick: () => openRegion(link) }
            })
        })
        return () => { close(); toast.dismiss(id) }
    })

    $effect(() => { syncLayer('chat', $selectedCharID >= 0, () => deselectCharacter()) })
    $effect(() => { syncLayer('settings', $settingsOpen, () => { settingsOpen.set(false); SettingsMenuIndex.set(-1) }) })
    $effect(() => { syncLayer('nav', layout !== 'wide' && nuState.navOpen, () => { nuState.navOpen = false }) })
    $effect(() => { syncLayer('palette', nuState.paletteOpen, () => { nuState.paletteOpen = false }) })
    $effect(() => { syncLayer('mobileChars', layout === 'phone' && nuState.mobileTab === 'characters',() => { nuState.mobileTab = 'home' }) })
    $effect(() => {
        if (!realmShowing) regionExpanded = false
        syncLayer('realm', realmShowing, () => {
            nuState.realmOpen = false
            if (nuState.mobileTab === 'realm') nuState.mobileTab = 'home'
        })
    })
    $effect(() => {
        if (!realmMode.enabled) {
            nuState.realmOpen = false
            if (nuState.mobileTab === 'realm') nuState.mobileTab = 'home'
        }
    })
    $effect(() => { if (layout === 'wide') nuState.navOpen = false })
    // Yumi Provider's status window can be dragged while the plugin runs (yumiFloatingDrag.ts).
    const yumiRunning = $derived(yumi.active)
    $effect(() => { if (yumiRunning) return installYumiFloatingDrag() })
    // Leaving a character closes its editor.
    $effect(() => { if ($selectedCharID < 0) nuState.charEdit = false })

    function onKeydown(e: KeyboardEvent) {
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k') {
            e.preventDefault()
            e.stopPropagation()
            nuState.paletteOpen = !nuState.paletteOpen
            return
        }
        // Ctrl+B / ⌘B: fold the navigator to its rail (wide windows, not while typing; navRail.ts).
        if (isNavToggleShortcut(e, layout)) {
            e.preventDefault()
            e.stopPropagation()
            setNavCollapsed(!nuState.navCollapsed)
            return
        }
        // Ctrl+Z / ⌘Z: undo destructive chat edits/deletes when not typing in an input.
        if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z' && $selectedCharID >= 0 && !$settingsOpen) {
            const active = document.activeElement as HTMLElement | null
            const isEditable = !!active && (
                active.tagName === 'INPUT' ||
                active.tagName === 'TEXTAREA' ||
                active.tagName === 'SELECT' ||
                active.isContentEditable
            )
            if (!isEditable) {
                const cha = DBState.db.characters[$selectedCharID]
                const chatId = cha?.chats?.[cha.chatPage]?.id
                if (canUndoChat(cha?.chaId, chatId)) {
                    e.preventDefault()
                    e.stopPropagation()
                    undoLastChatAction(cha?.chaId, chatId)
                    return
                }
            }
        }
        if (e.key === 'Escape' && nuState.navOpen && !isMenuOpen()) {
            nuState.navOpen = false
        }
    }
</script>

<svelte:window bind:innerWidth={width} onkeydowncapture={onKeydown} />

<div class="nu-root" data-layout={layout}>
    <div class="nu-shell">
        {#if !regionOnly && layout === 'wide'}
            <Navigator />
        {:else if !regionOnly && layout === 'narrow' && nuState.navOpen}
            <button class="nu-scrim" aria-label={language.newUi.closePanel} onclick={() => nuState.navOpen = false}></button>
            <Navigator drawer onPick={() => nuState.navOpen = false} />
        {/if}

        {#if $settingsOpen}
            <SettingsView />
        {:else if $selectedCharID >= 0}
            <ChatView {layout} {dockInspector} />
        {:else}
            <div class="nu-main">
                {#if !regionOnly && layout !== 'wide'}
                    <header class="nu-topbar nu-chrome">
                        {#if layout === 'narrow'}
                            <button class="nu-btn nu-btn-icon" title={language.newUi.characters} aria-label={language.newUi.characters}
                                aria-expanded={nuState.navOpen} onclick={() => nuState.navOpen = !nuState.navOpen}>
                                <PanelLeftIcon size={18} />
                            </button>
                        {/if}
                        <div class="nu-topbar-title" style="padding-left:var(--nu-s-2)">
                            <strong>{layout === 'phone' && nuState.mobileTab === 'characters' ? language.newUi.characters : ((layout === 'phone' && nuState.mobileTab === 'realm') || (layout !== 'phone' && nuState.realmOpen)) && realmMode.enabled ? language.newUi.realm : 'RisuPost'}</strong>
                        </div>
                        <span class="nu-spacer"></span>
                        <AssistantButton compact={layout === 'phone'} />
                        {#if layout === 'phone'}<PluginButtons variant="menu" />{/if}
                        <NotificationBell variant="newui" />
                        <button class="nu-btn nu-btn-icon" title={language.newUi.commandPalette} aria-label={language.newUi.commandPalette}
                            onclick={() => nuState.paletteOpen = true}>
                            <SearchIcon size={18} />
                        </button>
                    </header>
                {/if}
                {#if realmShowing}
                    <div class="nu-chrome" style="flex:1;min-height:0;overflow-y:auto;background:var(--nu-bg-1)">
                        {#await import('../UI/Realm/RealmMain.svelte') then mod}
                            {@const RealmMain = mod.default}
                            {#key regionRequest}
                                <RealmMain link={regionLink} consumeLink={() => regionLink = ''} expanded={regionOnly} toggleExpanded={toggleRegion}/>
                            {/key}
                        {/await}
                    </div>
                {:else if layout === 'phone' && nuState.mobileTab === 'characters'}
                    <div class="nu-chrome" style="display:flex;flex-direction:column;flex:1;min-height:0;padding-top:var(--nu-s-3);background:var(--nu-bg-0)">
                        <!-- Phone: no navigator, so its settings shortcuts lead this tab. -->
                        <div class="nu-list" style="flex:none;padding-bottom:var(--nu-s-2)">
                            <SettingsShortcuts />
                        </div>
                        <CharacterList />
                    </div>
                {:else}
                    <Home compact={layout === 'phone'} showAssistant={layout === 'wide'} />
                {/if}
                {#if !regionOnly && layout === 'phone'}
                    <nav class="nu-tabbar nu-chrome" aria-label={language.newUi.mainNavigation}>
                        <button aria-current={nuState.mobileTab === 'home' ? 'page' : undefined} onclick={() => { nuState.mobileTab = 'home'; nuState.realmOpen = false }}>
                            <HomeIcon size={20} aria-hidden="true" />{language.newUi.home}
                        </button>
                        {#if realmMode.enabled}
                            <button aria-current={nuState.mobileTab === 'realm' ? 'page' : undefined} onclick={() => { nuState.mobileTab = 'realm'; nuState.realmOpen = true }}>
                                <GlobeIcon size={20} aria-hidden="true" />{language.newUi.realm}
                            </button>
                        {/if}
                        <button aria-current={nuState.mobileTab === 'characters' ? 'page' : undefined} onclick={() => { nuState.mobileTab = 'characters'; nuState.realmOpen = false }}>
                            <UsersIcon size={20} aria-hidden="true" />{language.newUi.characters}
                        </button>
                        <button onclick={() => settingsOpen.set(true)}>
                            <SettingsIcon size={20} aria-hidden="true" />{language.newUi.settings}
                        </button>
                    </nav>
                {/if}
            </div>
        {/if}
    </div>

    {#if $openCharacterManager}
        <CharacterManager />
    {/if}

    {#if nuState.paletteOpen}
        <CommandPalette onClose={() => nuState.paletteOpen = false} globalSearchAvailable={!!loadGlobalSearch} />
    {/if}

    {#if nuState.globalSearchOpen && loadGlobalSearch}
        {#await loadGlobalSearch() then mod}
            {@const GlobalSearch = mod.default}
            <GlobalSearch close={() => nuState.globalSearchOpen = false} onClose={() => nuState.globalSearchOpen = false} />
        {/await}
    {/if}

    {#if promptInspectorState.open}
        <PromptInspectorModal />
    {/if}
</div>
