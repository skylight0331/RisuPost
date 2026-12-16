<script lang="ts">
    import { standaloneWeb } from "src/ts/web/standalone"
    import WebStatus from "src/lib/Web/WebStatus.svelte"
    import { GlobeIcon, HomeIcon, PanelLeftCloseIcon, SearchIcon, SettingsIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { selectedCharID, settingsOpen } from 'src/ts/stores.svelte'
    import { deselectCharacter } from 'src/ts/characters'
    import logoIcon from '../../../branding/logo/icon.svg'
    import CharacterList from './CharacterList.svelte'
    import SyncStatus from './SyncStatus.svelte'
    import PluginButtons from './PluginButtons.svelte'
    import SettingsShortcuts from './SettingsShortcuts.svelte'
    import NotificationBell from '../Notifications/NotificationBell.svelte'
    import { nuState, setNavCollapsed } from './nav.svelte'
    import { realmMode } from './realmMode.svelte'
    import SidebarRail from './SidebarRail.svelte'
    import { navShortcutLabel } from './navRail'

    interface Props {
        drawer?: boolean
        onPick?: () => void
    }
    let { drawer = false, onPick = () => {} }: Props = $props()

    // Wide windows can fold the navigator to an icon rail (0.7.5); the drawer never does.
    const rail = $derived(!drawer && nuState.navCollapsed)
</script>

<nav class="nu-nav nu-chrome" class:nu-nav-drawer={drawer} class:nu-nav-rail={rail} aria-label={language.newUi.characters}>
    {#if rail}
    <SidebarRail />
    {:else}
    <div class="nu-nav-head">
        <span class="nu-brand">
            <img class="nu-logo" src={logoIcon} alt="" aria-hidden="true" />
            RisuPost
        </span>
        <span class="nu-spacer"></span>
        <button class="nu-btn nu-btn-icon" title={language.newUi.commandPalette + ' (Ctrl+K)'} aria-label={language.newUi.commandPalette}
            onclick={() => nuState.paletteOpen = true}>
            <SearchIcon size={18} />
        </button>
        {#if !drawer}
            <button class="nu-btn nu-btn-icon" data-nu-nav-toggle aria-expanded="true"
                title={`${language.newUi.collapseSidebar} (${navShortcutLabel()})`} aria-label={language.newUi.collapseSidebar}
                onclick={() => setNavCollapsed(true)}>
                <PanelLeftCloseIcon size={18} />
            </button>
        {/if}
    </div>
    <div class="nu-list" style="padding-bottom:var(--nu-s-2)">
        <button class="nu-row" aria-current={$selectedCharID < 0 && !$settingsOpen && !nuState.realmOpen ? 'true' : undefined}
            onclick={() => { deselectCharacter(); settingsOpen.set(false); nuState.realmOpen = false; onPick() }}>
            <HomeIcon size={16} aria-hidden="true" />
            <span class="nu-row-title">{language.newUi.home}</span>
        </button>
        {#if realmMode.enabled}
            <button class="nu-row" aria-current={$selectedCharID < 0 && !$settingsOpen && nuState.realmOpen ? 'true' : undefined}
                onclick={() => { deselectCharacter(); settingsOpen.set(false); nuState.realmOpen = true; onPick() }}>
                <GlobeIcon size={16} aria-hidden="true" />
                <span class="nu-row-title">{language.newUi.realm}</span>
            </button>
        {/if}
        <SettingsShortcuts {onPick} />
        <PluginButtons {onPick} />
    </div>
    <CharacterList {onPick} />
    <div class="nu-nav-foot">
        {#if standaloneWeb}<WebStatus compact/>{:else}<SyncStatus compact />{/if}
        <NotificationBell variant="newui" />
        <span class="nu-spacer"></span>
        <button class="nu-btn nu-btn-icon" title={language.newUi.settings} aria-label={language.newUi.settings} aria-pressed={$settingsOpen}
            onclick={() => { settingsOpen.set(true); onPick() }}>
            <SettingsIcon size={18} />
        </button>
    </div>
    {/if}
</nav>
