<script lang="ts">
    import { enterStory } from 'src/ts/story/navigation'
    import { MediaQuery } from 'svelte/reactivity'
    import { BellIcon, CompassIcon, EllipsisIcon, SparklesIcon } from '@lucide/svelte'
    import { getActiveOnboarding } from 'src/ts/onboarding'
    import { isMenuOwnedBy, toggleMenu } from 'src/lib/UI/ContextMenu/contextMenu.svelte'
    import { openNotificationPanel, unreadCount } from 'src/ts/notifications/center.svelte'
    import { openPostPanel } from 'src/ts/postTools/panel'
    import AssistantButton from 'src/lib/PostTools/AssistantButton.svelte'
    import { ArrowLeftIcon, ArrowLeftRightIcon, BotIcon, ChevronDownIcon, HashIcon, PanelLeftIcon, PanelRightIcon, SearchIcon, BookOpenIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { DBState, onboardingModalStore, selectedCharID } from 'src/ts/stores.svelte'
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
    import { setContext } from 'svelte'
    import { normalizeNavigation } from 'src/ts/gui/newUiLayouts'
    import { composerContext, type ComposerControls } from './layouts/composer'
    import WorkspaceBar from './layouts/WorkspaceBar.svelte'

    interface Props {
        layout: 'wide' | 'narrow' | 'phone'
        /** Window is wide enough to keep the chat panel docked. */
        dockInspector: boolean
    }
    let { layout, dockInspector: canDock }: Props = $props()

    const chara = $derived(DBState.db.characters[$selectedCharID])
    const activeOnboarding = $derived(getActiveOnboarding(chara))
    const mode = $derived(normalizeNavigation(DBState.db.newUiNavigation))
    const channels = $derived(mode === 'channels')
    const tight = new MediaQuery('(orientation: portrait), (max-width: 579px)')
    const compact = $derived(layout === 'phone' && tight.current)
    let moreButton = $state<HTMLButtonElement>()
    const unread = $derived(compact ? unreadCount() : 0)
    const moreLabel = $derived(language.newUi.chatActions + (unread ? ', ' + language.notifications.unreadCount(unread) : ''))
    // History is already present on the left in these layouts. Open the
    // inspector on demand without overwriting the user's saved dock preference.
    const dockInspector = $derived(canDock && (mode === 'standard' || channels))
    const chat = $derived(chara?.chats?.[chara.chatPage])
    const activeStackModel = $derived.by(() => {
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
    const activeStackPreset = $derived(chatPromptName())
    const activeStackPersona = $derived(chatPersonaName())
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
    // Keep the popup in the chat column for both header and composer anchors.
    let modelAnchor = $state<{ top?: number, bottom?: number, right: number } | null>(null)
    let modelOpen = $state(false)
    setContext<ComposerControls>(composerContext, {
        get model() { return activeStackModel },
        get open() { return modelOpen },
        toggle: toggleModel,
    })
    function toggleModel(e: MouseEvent) {
        if (!modelOpen) {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
            const edge = mode === 'gpt' ? r.left + 420 : r.right
            const right = Math.max(8, Math.min(window.innerWidth - 428, Math.round(window.innerWidth - edge)))
            modelAnchor = r.top > window.innerHeight / 2
                ? { bottom: Math.round(window.innerHeight - r.top + 4), right }
                : { top: Math.round(r.bottom + 4), right }
        }
        modelOpen = !modelOpen
    }

    // "Switch proxy" (0.8.3, only while Yumi Provider runs): the plugin gives
    // the host no direct proxy switch, so this opens the screen it registered,
    // where its proxy / network settings live (see yumi.ts).
    function openYumi() {
        yumi.entry?.callback()
    }

    function chatActions(event: MouseEvent) {
        const ko = DBState.db.language === 'ko'
        const owner = event.currentTarget as HTMLButtonElement
        toggleMenu(owner, [
            { id: 'find-text', icon: SearchIcon, label: ko ? '채팅 · 로어북 검색' : 'Find in chat or lorebooks',
                onSelect: () => { window.dispatchEvent(new CustomEvent('risupost:open-chat-find')) } },
            activeOnboarding && { id: 'onboarding', icon: CompassIcon, label: activeOnboarding.title || language.onboarding,
                onSelect: () => { onboardingModalStore.open = true } },
            { id: 'assistant', icon: SparklesIcon, label: ko ? 'AI 도우미' : 'AI assistant',
                onSelect: () => openPostPanel('assistant') },
            { type: 'separator' },
            { id: 'model', icon: BotIcon, label: language.newUi.changeModel, hint: activeStackModel,
                onSelect: () => { modelAnchor = null; modelOpen = true } },
            yumi.active && { id: 'proxy', icon: ArrowLeftRightIcon, label: language.newUi.switchProxy, onSelect: openYumi },
            { id: 'notifications', icon: BellIcon, label: language.notifications.open, shortcut: unread ? String(unread) : undefined,
                onSelect: () => openNotificationPanel(owner) }
        ], { label: language.newUi.chatActions, source: event.detail ? 'button' : 'keyboard', align: 'end', returnFocus: owner })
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
            {#if mode !== 'standard' && mode !== 'channels'}
                <WorkspaceBar {mode} {layout} {openPanel} {togglePanel} {inspectorVisible} {toggleModel} {modelOpen}
                    model={activeStackModel} preset={activeStackPreset} {openYumi} />
            {:else}
            <header class="nu-topbar nu-chrome nu-chat-topbar" class:has-proxy={yumi.active} class:nu-compact-chat={compact}>
                {#if layout === 'phone' && !channels}
                    <button class="nu-btn nu-btn-icon" title={language.newUi.back} aria-label={language.newUi.back} onclick={() => deselectCharacter()}>
                        <ArrowLeftIcon size={18} />
                    </button>
                {:else if layout !== 'wide'}
                    <button class="nu-btn nu-btn-icon" title={language.newUi.characters} aria-label={language.newUi.characters} aria-expanded={nuState.navOpen}
                        onclick={() => nuState.navOpen = !nuState.navOpen}>
                        <PanelLeftIcon size={18} />
                    </button>
                {/if}
                {#if chara}
                    {#if channels}
                        <HashIcon size={22} aria-hidden="true" class="nu-channel-hash" />
                    {:else}
                        <Avatar image={chara.image} name={chara.name} />
                    {/if}
                    <div class="nu-topbar-title">
                        <strong title={chara.name}>{chara.name}</strong>
                        <button class="nu-chat-switch" onclick={() => openPanel('chats')} title={language.newUi.switchChat}>
                            <span>{chat?.name || language.newUi.untitledChat}</span><ChevronDownIcon size={16} aria-hidden="true" />
                        </button>
                    </div>
                    {#if layout !== 'phone'}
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
                {#if !compact}
                    <AssistantButton compact={layout === 'phone'} />
                {/if}
                {#if chara && !compact}
                    <button class="nu-btn nu-btn-icon" title={DBState.db.language === 'ko' ? '채팅 · 로어북 검색 (Ctrl+F)' : 'Find in chat or lorebooks (Ctrl+F)'} aria-label={DBState.db.language === 'ko' ? '채팅 · 로어북 검색' : 'Find in chat or lorebooks'}
                        onclick={() => window.dispatchEvent(new CustomEvent('risupost:open-chat-find'))}>
                        <SearchIcon size={17} />
                    </button>
                {/if}
                {#if activeOnboarding && !compact}
                    <button class="nu-btn nu-btn-icon" title={activeOnboarding.title || language.onboarding} aria-label={activeOnboarding.title || language.onboarding}
                        onclick={() => { onboardingModalStore.open = true }}>
                        <CompassIcon size={17} />
                    </button>
                {/if}
                {#if chara}
                    <button class="nu-btn nu-btn-icon" title={DBState.db.language === 'ko' ? '읽기와 이야기 도구' : 'Reading & story tools'} aria-label={DBState.db.language === 'ko' ? '읽기와 이야기 도구' : 'Reading & story tools'}
                        onclick={() => enterStory(chara?.chats[chara.chatPage])}>
                        <BookOpenIcon size={17} />
                    </button>
                {/if}
                {#if layout !== 'wide' && !compact}<NotificationBell variant="newui" />{/if}
                {#if !compact && yumi.active}
                    <button class="nu-btn nu-btn-icon" title={language.newUi.switchProxy} aria-label={language.newUi.switchProxy}
                        data-nu-yumi-proxy onclick={openYumi}>
                        <ArrowLeftRightIcon size={18} />
                    </button>
                {/if}
                {#if !compact}
                    <button class="nu-btn nu-btn-icon" title={language.newUi.changeModel} aria-label={language.newUi.changeModel}
                        aria-haspopup="dialog" aria-expanded={modelOpen} data-nu-model-button onclick={toggleModel}>
                        <BotIcon size={18} />
                    </button>
                {/if}
                <button class="nu-btn nu-btn-icon" title={language.newUi.openPanel} aria-label={language.newUi.openPanel} aria-pressed={inspectorVisible} onclick={togglePanel}>
                    <PanelRightIcon size={18} />
                </button>
                {#if compact}
                    <button class="nu-btn nu-btn-icon nu-chat-more" title={moreLabel} aria-label={moreLabel} aria-haspopup="menu"
                        data-nu-chat-actions bind:this={moreButton} aria-expanded={isMenuOwnedBy(moreButton)} onclick={chatActions}>
                        <EllipsisIcon size={21} />
                        {#if unread}<span class="nu-unread-dot" aria-hidden="true"></span>{/if}
                    </button>
                {/if}
            </header>
            {/if}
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
