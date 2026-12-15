<script lang="ts">
    import { settingsOpen, SettingsMenuIndex } from 'src/ts/stores.svelte'
    import { settingsShortcuts as shortcuts } from './settingsShortcuts'
    import { openSettings } from 'src/ts/routing'

    interface Props {
        onPick?: () => void
    }
    let { onPick = () => {} }: Props = $props()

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
