<script lang="ts">
    import { ArrowLeftIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { settingsOpen, SettingsMenuIndex } from 'src/ts/stores.svelte'
    import Settings from 'src/lib/Setting/Settings.svelte'

    // Below 700px the embedded Classic settings shows either the menu or one
    // page, and its own (hidden) corner button stepped back to the menu.
    // Back does that step first, then closes settings.
    function back() {
        if (window.innerWidth < 700 && $SettingsMenuIndex !== -1) {
            SettingsMenuIndex.set(-1)
            return
        }
        settingsOpen.set(false)
        SettingsMenuIndex.set(-1)
    }
</script>

<div class="nu-main">
    <header class="nu-topbar nu-chrome">
        <button class="nu-btn" onclick={back}>
            <ArrowLeftIcon size={18} aria-hidden="true" />{language.newUi.back}
        </button>
        <div class="nu-topbar-title"><strong>{language.newUi.settings}</strong></div>
    </header>
    <div class="nu-embed">
        <Settings />
    </div>
</div>
