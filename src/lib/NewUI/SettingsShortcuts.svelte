<script lang="ts">
    // Shortcuts under "Home" in the navigator (0.7.2): the persona, module and
    // plugin settings pages, opened directly. Same rows as "Home".
    import { CodeIcon, ContactIcon, PackageIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { settingsOpen, SettingsMenuIndex } from 'src/ts/stores.svelte'
    import { openSettings, SettingsRoute, type SettingsRouteValue } from 'src/ts/routing'

    interface Props {
        onPick?: () => void
    }
    let { onPick = () => {} }: Props = $props()

    // Icons as in the settings menu.
    const shortcuts: { route: SettingsRouteValue, label: () => string, icon: typeof ContactIcon }[] = [
        { route: SettingsRoute.Persona, label: () => language.persona, icon: ContactIcon },
        { route: SettingsRoute.Module, label: () => language.modules, icon: PackageIcon },
        { route: SettingsRoute.Plugin, label: () => language.plugin, icon: CodeIcon },
    ]
</script>

{#each shortcuts as item (item.route)}
    {@const Icon = item.icon}
    <button class="nu-row" data-settings-shortcut={item.route}
        aria-current={$settingsOpen && $SettingsMenuIndex === item.route ? 'true' : undefined}
        onclick={() => { openSettings(item.route); onPick() }}>
        <Icon size={16} aria-hidden="true" />
        <span class="nu-row-title">{item.label()}</span>
    </button>
{/each}
