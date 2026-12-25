<script lang="ts">
    import AssistantButton from 'src/lib/PostTools/AssistantButton.svelte'
    import { ArrowLeftIcon, ArrowLeftRightIcon, BotIcon, ChevronDownIcon, PanelLeftIcon, PanelRightIcon, SearchIcon, BookOpenIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { deselectCharacter } from 'src/ts/characters'
    import ChatScreen from 'src/lib/ChatScreens/ChatScreen.svelte'
    import CharConfig from 'src/lib/SideBars/CharConfig.svelte'
    import Avatar from './Avatar.svelte'
    import ChatInspector from './ChatInspector.svelte'
    // A render error stays in its panel instead of freezing the App root (RenderGuard/renderGuard.ts).
    import RenderBoundary from '../UI/RenderGuard/RenderBoundary.svelte'
    import NotificationBell from '../Notifications/NotificationBell.svelte'
    import ModelPopup from './ModelPopup.svelte'
    import { yumi } from './yumi'
    import { nuState, syncLayer, writePref, type InspectorTab } from './nav.svelte'
    import { chatPromptName, chatPersonaName } from './data.svelte'
    import { getModelInfo } from 'src/ts/model/modellist'
    import { LEGACY_SLOT } from 'src/ts/preset/types'
    import { devDebugMode } from 'src/ts/devDebugMode.svelte'

    interface Props {
        layout: 'wide' | 'narrow' | 'phone'
        /** Window is wide enough to keep the chat panel docked. */
        dockInspector: boolean
    }
    let { layout, dockInspector }: Props = $props()

    const chara = $derived(DBState.db.characters[$selectedCharID])
    const chat = $derived(chara?.chats?.[chara.chatPage])
    const activeStackModel = $derived.by(() => {
        if (!devDebugMode.enabled) return ''
        const lock = DBState.db.nodeOnlyModelModeLock ?? 'none'
        const usesPreset = lock === 'preset' ? true : lock === 'legacy' ? false : (chat?.useModelPreset ?? false)
        const mainId = usesPreset ? chat?.modelBinding?.main : ''
        if (mainId && mainId !== LEGACY_SLOT) {
            const preset = DBState.db.modelPresets?.find(p => p.id === mainId)
            if (preset?.name) return preset.name
        }
        const info = getModelInfo(DBState.db.aiModel)
        return info?.shortName || info?.name || DBState.db.aiModel || ''
    })
    const activeStackPreset = $derived(devDebugMode.enabled ? chatPromptName() : '')
    const activeStackPersona = $derived(devDebugMode.enabled ? chatPersonaName() : '')
    // What the panels show: a failed panel is drawn again when it changes (RenderBoundary resetKey).
    const shownKey = $derived(`${$selectedCharID}:${chara?.chatPage ?? -1}:${chat?.id ?? ''}`)

    // Docked panel follows the saved preference; elsewhere it opens on demand.
    let floatingOpen = $state(false)
    const inspectorVisible = $derived(dockInspector ? nuState.inspectorOpen : floatingOpen)
    const inspectorMode = $derived(dockInspector ? 'docked' : layout === 'phone' ? 'sheet' : 'overlay')

    $effect(() => {
        syncLayer('inspector', !dockInspector && floatingOpen, () => { floatingOpen = false })
    })
    $effect(() => {
        syncLayer('charEdit', nuState.charEdit, () => { nuState.charEdit = false })
    })

    // "Chat panel" / "Edit character" from the command palette (the palette
    // picks the tab first).
    let seenRequest = nuState.inspectorRequest
    $effect(() => {
        const request = nuState.inspectorRequest
        if (request === seenRequest) return
        seenRequest = request
        nuState.charEdit = false
        openPanel()
    })

    function openPanel(tab?: InspectorTab) {
        if (tab) { nuState.inspectorTab = tab; writePref('inspectorTab', tab) }
        if (dockInspector) { nuState.inspectorOpen = true; writePref('inspector', 'open') }
        else floatingOpen = true
    }
    function togglePanel() {
        if (dockInspector) {
            nuState.inspectorOpen = !nuState.inspectorOpen
            writePref('inspector', nuState.inspectorOpen ? 'open' : 'closed')
        } else floatingOpen = !floatingOpen
    }
    // "Change model" popup (0.8.3): hangs under its button; a sheet on phones.
    let modelAnchor = $state<{ top: number, right: number } | null>(null)
    let modelOpen = $state(false)
    function toggleModel(e: MouseEvent) {
        if (!modelOpen) {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
            modelAnchor = { top: Math.round(r.bottom + 4), right: Math.max(8, Math.round(window.innerWidth - r.right)) }
        }
        modelOpen = !modelOpen
    }

    // "Switch proxy" (0.8.3, only while Yumi Provider runs): the plugin gives
    // the host no direct proxy switch, so this opens the screen it registered,
    // where its proxy / network settings live (see yumi.ts).
    function openYumi() {
        yumi.entry?.callback()
    }

    function closePanel() {
        if (dockInspector) { nuState.inspectorOpen = false; writePref('inspector', 'closed') }
        else floatingOpen = false
    }
</script>

<div class="nu-shell">
    <div class="nu-main">
        {#if nuState.charEdit}
            <header class="nu-topbar nu-chrome">
                <button class="nu-btn" onclick={() => nuState.charEdit = false}>
                    <ArrowLeftIcon size={18} aria-hidden="true" />{language.newUi.backToChat}
                </button>
                <div class="nu-topbar-title"><strong>{language.newUi.editCharacter}</strong></div>
                <span class="nu-spacer"></span>
                <AssistantButton compact={layout === 'phone'} />
            </header>
            <div class="nu-embed-scroll">
                <div class="nu-charedit" style="max-width:760px;margin:0 auto;padding:var(--nu-s-4)">
                    <RenderBoundary where="character-editor" autoRetry={2} resetKey={shownKey}><CharConfig devToolTab /></RenderBoundary>
                </div>
            </div>
        {:else}
            <header class="nu-topbar nu-chrome nu-chat-topbar" class:has-proxy={yumi.active}>
                {#if layout === 'phone'}
                    <button class="nu-btn nu-btn-icon" title={language.newUi.back} aria-label={language.newUi.back} onclick={() => deselectCharacter()}>
                        <ArrowLeftIcon size={18} />
                    </button>
                {:else if layout === 'narrow'}
                    <button class="nu-btn nu-btn-icon" title={language.newUi.characters} aria-label={language.newUi.characters} aria-expanded={nuState.navOpen}
                        onclick={() => nuState.navOpen = !nuState.navOpen}>
                        <PanelLeftIcon size={18} />
                    </button>
                {/if}
                {#if chara}
                    <Avatar image={chara.image} name={chara.name} />
                    <div class="nu-topbar-title">
                        <strong title={chara.name}>{chara.name}</strong>
                        <button class="nu-chat-switch" onclick={() => openPanel('chats')} title={language.newUi.switchChat}>
                            <span>{chat?.name || language.newUi.untitledChat}</span><ChevronDownIcon size={16} aria-hidden="true" />
                        </button>
                    </div>
                    {#if devDebugMode.enabled && layout !== 'phone'}
                        <div class="hidden md:flex items-center gap-1 ml-2 min-w-0 max-w-[38%] overflow-hidden" data-testid="dev-active-stack-bar">
                            {#if activeStackModel}
                                <button type="button" class="px-2 py-0.5 rounded-full text-[11px] bg-selected/50 hover:bg-selected text-textcolor truncate max-w-[140px] cursor-pointer transition-colors"
                                    title={`${language.model}: ${activeStackModel}`} onclick={toggleModel}>
                                    {activeStackModel}
                                </button>
                            {/if}
                            {#if activeStackPreset}
                                <button type="button" class="px-2 py-0.5 rounded-full text-[11px] border border-darkborderc hover:border-primary/60 text-textcolor2 hover:text-textcolor truncate max-w-[120px] cursor-pointer transition-colors"
                                    title={`${language.presets}: ${activeStackPreset}`} onclick={() => openPanel('settings')}>
                                    {activeStackPreset}
                                </button>
                            {/if}
                            {#if activeStackPersona}
                                <button type="button" class="px-2 py-0.5 rounded-full text-[11px] border border-darkborderc hover:border-primary/60 text-textcolor2 hover:text-textcolor truncate max-w-[110px] cursor-pointer transition-colors"
                                    title={`${language.persona}: ${activeStackPersona}`} onclick={() => openPanel('settings')}>
                                    @{activeStackPersona}
                                </button>
                            {/if}
                        </div>
                    {/if}
                {/if}
                <span class="nu-spacer"></span>
                <AssistantButton compact={layout === 'phone'} />
                {#if devDebugMode.enabled && chara}
                    <button class="nu-btn nu-btn-icon" title={DBState.db.language === 'ko' ? '채팅 내 검색 (Ctrl+F)' : 'Find in chat (Ctrl+F)'} aria-label={DBState.db.language === 'ko' ? '채팅 내 검색' : 'Find in chat'}
                        onclick={() => window.dispatchEvent(new CustomEvent('risupost:open-chat-find'))}>
                        <SearchIcon size={17} />
                    </button>
                    <button class="nu-btn nu-btn-icon" title={DBState.db.language === 'ko' ? '소설 읽기 · 몰입 모드' : 'Novel reader & immersion'} aria-label={DBState.db.language === 'ko' ? '몰입 읽기 모드' : 'Reading mode'}
                        onclick={() => window.dispatchEvent(new CustomEvent('risupost:toggle-reading-mode'))}>
                        <BookOpenIcon size={17} />
                    </button>
                {/if}
                {#if layout !== 'wide'}<NotificationBell variant="newui" />{/if}
                {#if yumi.active}
                    <button class="nu-btn nu-btn-icon" title={language.newUi.switchProxy} aria-label={language.newUi.switchProxy}
                        data-nu-yumi-proxy onclick={openYumi}>
                        <ArrowLeftRightIcon size={18} />
                    </button>
                {/if}
                <button class="nu-btn nu-btn-icon" title={language.newUi.changeModel} aria-label={language.newUi.changeModel}
                    aria-haspopup="dialog" aria-expanded={modelOpen} data-nu-model-button onclick={toggleModel}>
                    <BotIcon size={18} />
                </button>
                <button class="nu-btn nu-btn-icon" title={language.newUi.openPanel} aria-label={language.newUi.openPanel} aria-pressed={inspectorVisible} onclick={togglePanel}>
                    <PanelRightIcon size={18} />
                </button>
            </header>
            <div class="nu-chat-host">
                <RenderBoundary where="chat-screen" autoRetry={2} resetKey={shownKey}><ChatScreen /></RenderBoundary>
            </div>
        {/if}
    </div>
    {#if modelOpen && !nuState.charEdit}
        <ModelPopup anchor={modelAnchor} sheet={layout === 'phone'} onClose={() => { modelOpen = false }} />
    {/if}
    {#if inspectorVisible && !nuState.charEdit}
        {#if inspectorMode === 'overlay'}
            <button class="nu-scrim" aria-label={language.newUi.closePanel} onclick={closePanel}></button>
        {/if}
        <RenderBoundary where="chat-panel" autoRetry={2} resetKey={shownKey} variant={inspectorMode === 'docked' ? 'inline' : 'floating'}>
            <ChatInspector mode={inspectorMode} onClose={closePanel} onPicked={() => { if (!dockInspector) floatingOpen = false }}
                onExpand={() => nuState.charEdit = true} />
        </RenderBoundary>
    {/if}
</div>
