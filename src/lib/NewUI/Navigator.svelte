<script lang="ts">
    import { HomeIcon, SearchIcon, SettingsIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { selectedCharID, settingsOpen } from 'src/ts/stores.svelte'
    import { deselectCharacter } from 'src/ts/characters'
    import logoIcon from '../../../branding/logo/icon.svg'
    import CharacterList from './CharacterList.svelte'
    import SyncStatus from './SyncStatus.svelte'
    import PluginButtons from './PluginButtons.svelte'
    import SettingsShortcuts from './SettingsShortcuts.svelte'
    import NotificationBell from '../Notifications/NotificationBell.svelte'
    import { nuState } from './nav.svelte'

    interface Props {
        drawer?: boolean
        onPick?: () => void
    }
    let { drawer = false, onPick = () => {} }: Props = $props()
</script>

<nav class="nu-nav nu-chrome" class:nu-nav-drawer={drawer} aria-label={language.newUi.characters}>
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
    </div>
    <div class="nu-list" style="padding-bottom:var(--nu-s-2)">
        <button class="nu-row" aria-current={$selectedCharID < 0 && !$settingsOpen ? 'true' : undefined}
            onclick={() => { deselectCharacter(); settingsOpen.set(false); onPick() }}>
            <HomeIcon size={16} aria-hidden="true" />
            <span class="nu-row-title">{language.newUi.home}</span>
        </button>
        <SettingsShortcuts {onPick} />
        <PluginButtons {onPick} />
    </div>
    <CharacterList {onPick} />
    <div class="nu-nav-foot">
        <SyncStatus compact />
        <NotificationBell variant="newui" />
        <span class="nu-spacer"></span>
        <button class="nu-btn nu-btn-icon" title={language.newUi.settings} aria-label={language.newUi.settings} aria-pressed={$settingsOpen}
            onclick={() => { settingsOpen.set(true); onPick() }}>
            <SettingsIcon size={18} />
        </button>
    </div>
</nav>
