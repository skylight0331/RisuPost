<script lang="ts">
    // Chat header "Change model" (0.8.3): the Chat Bot settings' main / sub
    // model pickers (BotSettings compact, the same component and fields as
    // Settings > Chat Bot) in a small popup; a bottom sheet on phones.
    // Closes on Esc, a press outside, the back key (own history layer), or
    // the close button. Nothing of it stays in the page while closed.
    import { untrack } from 'svelte'
    import { XIcon, SettingsIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import BotSettings from 'src/lib/Setting/Pages/BotSettings.svelte'
    import { nuState, syncLayer, writePref } from './nav.svelte'

    interface Props {
        /** Top-right corner the popup hangs from (desktop); ignored as a sheet. */
        anchor: { top: number, right: number } | null
        sheet: boolean
        onClose: () => void
    }
    let { anchor, sheet, onClose }: Props = $props()

    const t = language.newUi
    let panel = $state<HTMLElement | null>(null)

    // The chat follows a model preset binding (Chat panel > This chat): the
    // global pickers here do not decide its model then (resolveChatModelBinding).
    const chat = $derived(DBState.db.characters[$selectedCharID]?.chats?.[DBState.db.characters[$selectedCharID]?.chatPage])
    const lock = $derived(DBState.db.nodeOnlyModelModeLock ?? 'none')
    const usesPreset = $derived(lock === 'preset' ? true : lock === 'legacy' ? false : (chat?.useModelPreset ?? false))

    // One history entry while open (Android back / browser back close it).
    $effect(() => untrack(() => {
        const close = () => onClose()
        syncLayer('modelPopup', true, close)
        return () => syncLayer('modelPopup', false, close)
    }))
    $effect(() => { panel?.focus() })

    function onKey(e: KeyboardEvent) {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        onClose()
    }

    function openThisChat() {
        nuState.inspectorTab = 'settings'
        writePref('inspectorTab', 'settings')
        nuState.inspectorRequest++
        onClose()
    }

    function openAll() {
        openSettings(SettingsRoute.ChatBot)
        onClose()
    }
</script>

<button class="nu-popup-scrim" class:nu-popup-scrim-dim={sheet} aria-label={t.closePanel} tabindex="-1" onclick={onClose}></button>
<div class="nu-popup nu-chrome" class:nu-popup-sheet={sheet} role="dialog" aria-modal="true" aria-label={t.changeModel} tabindex="-1"
    bind:this={panel} onkeydown={onKey} data-nu-model-popup
    style={!sheet && anchor ? `top:${anchor.top}px;right:${anchor.right}px` : undefined}>
    <div class="nu-popup-head">
        <strong>{t.changeModel}</strong>
        <span class="nu-spacer"></span>
        <button class="nu-btn nu-btn-icon" title={t.closePanel} aria-label={t.closePanel} onclick={onClose}>
            <XIcon size={18} />
        </button>
    </div>
    <div class="nu-popup-body">
        {#if usesPreset}
            <div class="nu-popup-note">
                <span>{t.modelFollowsPreset}</span>
                <button class="nu-btn nu-btn-sm nu-btn-secondary" onclick={openThisChat}>{t.chatSettings}</button>
            </div>
        {/if}
        <div class="nu-classic-embed">
            <BotSettings compact />
        </div>
    </div>
    <div class="nu-inspector-foot">
        <button class="nu-btn nu-btn-sm nu-btn-block" onclick={openAll}>
            <SettingsIcon size={16} aria-hidden="true" />{t.allChatBotSettings}
        </button>
    </div>
</div>
