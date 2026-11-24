<script lang="ts">
    import { ArrowLeftIcon, ChevronDownIcon, PanelLeftIcon, PanelRightIcon, PencilIcon, PlusIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { deselectCharacter } from 'src/ts/characters'
    import ChatScreen from 'src/lib/ChatScreens/ChatScreen.svelte'
    import CharConfig from 'src/lib/SideBars/CharConfig.svelte'
    import Avatar from './Avatar.svelte'
    import ChatInspector from './ChatInspector.svelte'
    import NotificationBell from '../Notifications/NotificationBell.svelte'
    import { createNewChat } from './data.svelte'
    import { nuState, syncLayer, writePref, type InspectorTab } from './nav.svelte'

    interface Props {
        layout: 'wide' | 'narrow' | 'phone'
        /** Window is wide enough to keep the chat panel docked. */
        dockInspector: boolean
    }
    let { layout, dockInspector }: Props = $props()

    const chara = $derived(DBState.db.characters[$selectedCharID])
    const chat = $derived(chara?.chats?.[chara.chatPage])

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
            </header>
            <div class="nu-embed-scroll">
                <div class="nu-charedit" style="max-width:760px;margin:0 auto;padding:var(--nu-s-4)">
                    <CharConfig />
                </div>
            </div>
        {:else}
            <header class="nu-topbar nu-chrome">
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
                {/if}
                <span class="nu-spacer"></span>
                {#if layout !== 'wide'}<NotificationBell variant="newui" />{/if}
                <button class="nu-btn nu-btn-icon" title={language.newUi.newChat} aria-label={language.newUi.newChat} onclick={() => createNewChat()}>
                    <PlusIcon size={18} />
                </button>
                <button class="nu-btn nu-btn-icon" title={language.newUi.editCharacter} aria-label={language.newUi.editCharacter}
                    aria-pressed={inspectorVisible && nuState.inspectorTab === 'character'} onclick={() => openPanel('character')}>
                    <PencilIcon size={18} />
                </button>
                <button class="nu-btn nu-btn-icon" title={language.newUi.openPanel} aria-label={language.newUi.openPanel} aria-pressed={inspectorVisible} onclick={togglePanel}>
                    <PanelRightIcon size={18} />
                </button>
            </header>
            <div class="nu-chat-host">
                <ChatScreen />
            </div>
        {/if}
    </div>
    {#if inspectorVisible && !nuState.charEdit}
        {#if inspectorMode === 'overlay'}
            <button class="nu-scrim" aria-label={language.newUi.closePanel} onclick={closePanel}></button>
        {/if}
        <ChatInspector mode={inspectorMode} onClose={closePanel} onPicked={() => { if (!dockInspector) floatingOpen = false }}
            onExpand={() => nuState.charEdit = true} />
    {/if}
</div>
