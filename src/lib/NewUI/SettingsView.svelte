<script lang="ts">
    import AssistantButton from 'src/lib/PostTools/AssistantButton.svelte'
    import { ArrowLeftIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { settingsOpen, SettingsMenuIndex } from 'src/ts/stores.svelte'
    import Settings from 'src/lib/Setting/Settings.svelte'
    import RenderBoundary from '../UI/RenderGuard/RenderBoundary.svelte'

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
        <button class="nu-btn nu-btn-icon" title={language.newUi.back} aria-label={language.newUi.back} onclick={back}>
            <ArrowLeftIcon size={18} aria-hidden="true" />
        </button>
        <div class="nu-topbar-title"><strong>{language.newUi.settings}</strong></div>
        <span class="nu-spacer"></span>
        <AssistantButton />
    </header>
    <div class="nu-embed">
        <RenderBoundary where="settings" autoRetry={2} resetKey={$SettingsMenuIndex}><Settings /></RenderBoundary>
    </div>
</div>
