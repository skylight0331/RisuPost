<script lang="ts">
    // Chat panel "Plugins" tab: the buttons plugins added to the chat menu and
    // the hamburger menu (registerButton 'chat' / 'hamburger'), the settings
    // screens they registered (registerSetting). The panel foot links to
    // Settings > Plugins. Floating action buttons stay in the chat column.
    import { language } from 'src/lang'
    import { additionalChatMenu, additionalHamburgerMenu, additionalSettingsMenu, type MenuDef } from 'src/ts/stores.svelte'
    import { isLite } from 'src/ts/lite'
    import PluginDefinedIcon from 'src/lib/Others/PluginDefinedIcon.svelte'

    interface Props {
        /** Called before a row runs (closes the panel when it floats over the chat). */
        onPick?: () => void
    }
    let { onPick = () => {} }: Props = $props()

    const t = language.newUi
    const buttons = $derived([...additionalChatMenu, ...additionalHamburgerMenu])
    // Settings.svelte hides plugin settings screens in the lite build; same here.
    const screens = $derived($isLite ? [] : additionalSettingsMenu)

    function run(m: MenuDef) {
        onPick()
        m.callback()
    }
</script>

{#snippet row(m: MenuDef, kind: string)}
    <button class="nu-row" title={m.name} data-plugin-button-id={m.id} data-plugin-item={kind} onclick={() => run(m)}>
        <PluginDefinedIcon ico={m} className="nu-plugin-icon" />
        <span class="nu-row-title">{m.name}</span>
    </button>
{/snippet}

<div class="nu-list" data-nu-plugin-buttons>
    {#if buttons.length > 0}
        <div class="nu-group-label">{t.pluginButtons}</div>
        {#each buttons as m, i (i + ':' + m.id)}
            {@render row(m, 'button')}
        {/each}
    {/if}
    {#if screens.length > 0}
        <div class="nu-group-label">{t.pluginScreens}</div>
        {#each screens as m, i (i + ':' + m.id)}
            {@render row(m, 'setting')}
        {/each}
    {/if}
    {#if buttons.length === 0 && screens.length === 0}
        <div class="nu-empty">{t.noPluginItems}</div>
    {/if}
</div>
