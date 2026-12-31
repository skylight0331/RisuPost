<script lang="ts">
    import {
        ArrowLeftRightIcon, BookOpenIcon, BotIcon, ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon,
        EllipsisIcon, EllipsisVerticalIcon, MenuIcon, MessageSquareIcon, PanelRightIcon, PlusIcon, SearchIcon,
        SlidersHorizontalIcon, SquarePenIcon, UserRoundIcon,
    } from '@lucide/svelte'
    import { enterStory } from 'src/ts/story/navigation'
    import { language } from 'src/lang'
    import { DBState, selectedCharID } from 'src/ts/stores.svelte'
    import { changeChatTo } from 'src/ts/globalApi.svelte'
    import { deselectCharacter } from 'src/ts/characters'
    import { openSettings, SettingsRoute } from 'src/ts/routing'
    import { isMenuOwnedBy, toggleMenu } from 'src/lib/UI/ContextMenu/contextMenu.svelte'
    import { newUiLayouts } from 'src/ts/gui/newUiLayouts'
    import { chatPersona, createNewChat } from '../data.svelte'
    import { nuState, type InspectorTab } from '../nav.svelte'
    import Avatar from '../Avatar.svelte'
    import { yumi } from '../yumi'
    import { itemNumber, type WorkspaceLayout } from './navigation'

    interface Props {
        mode: WorkspaceLayout
        layout: 'wide' | 'narrow' | 'phone'
        model: string
        preset: string
        modelOpen: boolean
        inspectorVisible: boolean
        toggleModel: (event: MouseEvent) => void
        togglePanel: () => void
        openPanel: (tab: InspectorTab) => void
        openYumi: () => void
    }
    let { mode, layout, model, preset, modelOpen, inspectorVisible, toggleModel, togglePanel, openPanel, openYumi }: Props = $props()
    const t = $derived(language.newUi)
    const bar = $derived(newUiLayouts[mode].bar)
    const chara = $derived(DBState.db.characters[$selectedCharID])
    const index = $derived(chara?.chatPage ?? 0)
    const chats = $derived(chara?.chats ?? [])
    const current = $derived(chats[index]?.name || t.untitledChat)
    const persona = $derived(chatPersona())
    const ko = $derived(DBState.db.language === 'ko')
    const find = $derived(ko ? '채팅 · 로어북 검색' : 'Find in chat or lorebooks')
    const storyLabel = $derived(ko ? '읽기와 이야기 도구' : 'Reading & story tools')
    const read = $derived(ko ? '몰입 읽기 모드' : 'Reading mode')
    let menu = $state<HTMLButtonElement>()
    const tabs = $derived.by(() => {
        const start = Math.max(0, Math.min(index - 1, chats.length - 3))
        return chats.slice(start, start + 3).map((chat, i) => ({ name: chat.name || t.untitledChat, i: start + i }))
    })
    function findText() { window.dispatchEvent(new CustomEvent('risupost:open-chat-find')) }
    function readChat() { window.dispatchEvent(new CustomEvent('risupost:toggle-reading-mode')) }

    function actions(event: MouseEvent) {
        toggleMenu(event.currentTarget as HTMLElement, [
            { id: 'switch-chat', icon: MessageSquareIcon, label: t.switchChat, onSelect: () => openPanel('chats') },
            { id: 'new-chat', icon: SquarePenIcon, label: t.newChat, onSelect: () => createNewChat() },
            { id: 'find-text', icon: SearchIcon, label: find, shortcut: 'Ctrl+F', onSelect: findText },
            { id: 'story', icon: BookOpenIcon, label: storyLabel, onSelect: () => enterStory(chats[index]) },
            { id: 'reading', icon: BookOpenIcon, label: read, onSelect: readChat },
            { type: 'separator' },
            { id: 'preset', icon: SlidersHorizontalIcon, label: preset ? t.prompt + ' · ' + preset : t.chatSettings, onSelect: () => openPanel('settings') },
            { id: 'profile', icon: UserRoundIcon, label: t.persona + ' · ' + persona.name, onSelect: () => openSettings(SettingsRoute.Persona) },
            { id: 'character', icon: SquarePenIcon, label: t.editCharacter, onSelect: () => openPanel('character') },
            yumi.active && { id: 'proxy', icon: ArrowLeftRightIcon, label: t.switchProxy, onSelect: openYumi },
        ], { label: t.chatActions, source: event.detail ? 'button' : 'keyboard' })
    }
</script>

{#snippet chatTitle()}
    <button class="nu-chat-switch" onclick={() => openPanel('chats')} title={t.switchChat + ' · ' + current}>
        <span>{current}</span><ChevronDownIcon size={15} aria-hidden="true" />
    </button>
{/snippet}
{#snippet modelButton()}
    <button class="nu-btn nu-layout-model" data-nu-model-button title={t.changeModel + ' · ' + model}
        aria-label={t.changeModel} aria-haspopup="dialog" aria-expanded={modelOpen} onclick={toggleModel}>
        {#if mode === 'gpt'}<strong>ChatGPT</strong>
        {:else}<BotIcon size={18} /><span class="nu-row-title">{model || language.model}</span>{/if}
        <ChevronDownIcon size={16} />
    </button>
{/snippet}
{#snippet previous(delta: number, label: string)}
    <button class="nu-btn nu-btn-icon" data-nu-step={delta} title={label} aria-label={label}
        disabled={!chats[index + delta]} onclick={() => changeChatTo(index + delta)}>
        {#if delta < 0}<ChevronLeftIcon size={18} />{:else}<ChevronRightIcon size={18} />{/if}
    </button>
{/snippet}

<header class="nu-topbar nu-chrome nu-chat-topbar nu-work-bar" data-bar={bar}>
    {#if layout !== 'wide'}
        <button class="nu-btn nu-btn-icon" data-nu-open-nav title={t.mainNavigation} aria-label={t.mainNavigation}
            aria-expanded={nuState.navOpen} onclick={() => nuState.navOpen = !nuState.navOpen}>
            <MenuIcon size={21} />
        </button>
    {/if}
    {#if mode === 'gemini'}
        <button class="nu-btn nu-gemini-home" title={t.home} onclick={() => deselectCharacter()}>Gemini</button>
        <div class="nu-current-chat">{@render chatTitle()}</div>
    {:else if mode === 'gpt'}
        {@render modelButton()}
        <span class="nu-spacer"></span>
        {#if layout !== 'phone'}
            <button class="nu-btn nu-btn-icon" title={find} aria-label={find} onclick={findText}><SearchIcon size={18} /></button>
        {:else}
            <button class="nu-btn nu-btn-icon" title={t.newChat} aria-label={t.newChat} onclick={() => createNewChat()}><SquarePenIcon size={18} /></button>
        {/if}
    {:else if bar === 'pages'}
        <button class="nu-btn nu-subject" title={t.editCharacter} onclick={() => openPanel('character')}>
            <Avatar image={chara?.image} name={chara?.name} /><span class="nu-row-title">{chara?.name}</span>
        </button>
        <div class="nu-page-nav">
            {@render previous(-1, t.previousChat)}
            <span class="nu-page-no">{itemNumber(index, mode)} / {itemNumber(Math.max(0, chats.length - 1), mode)}</span>
            {@render chatTitle()}
            {@render previous(1, t.nextChat)}
        </div>
    {:else if bar === 'tabs'}
        <div class="nu-file-tabs">
            {#each tabs as tab (tab.i)}
                <button class="nu-btn" data-nu-chat-tab={tab.i} title={tab.name} aria-current={tab.i === index ? 'page' : undefined}
                    onclick={() => tab.i === index ? openPanel('chats') : changeChatTo(tab.i)}>
                    <span class="nu-row-title">{tab.name}</span>
                </button>
            {/each}
            <button class="nu-btn nu-btn-icon" title={t.newChat} aria-label={t.newChat} onclick={() => createNewChat()}><PlusIcon size={17}/></button>
        </div>
    {:else if bar === 'signal'}
        <button class="nu-btn nu-subject" title={t.editCharacter} onclick={() => openPanel('character')}>
            <Avatar image={chara?.image} name={chara?.name} /><span class="nu-row-title">{chara?.name}</span>
        </button>
        <div class="nu-signal">
            <span class="nu-signal-no">{itemNumber(index, mode)}</span>
            {@render chatTitle()}
        </div>
        <span class="nu-spacer"></span>
        {#if layout !== 'phone'}
            <button class="nu-btn nu-btn-icon" title={find} aria-label={find} onclick={findText}><SearchIcon size={18} /></button>
        {/if}
    {:else}
        <button class="nu-btn nu-subject" title={t.editCharacter} onclick={() => openPanel('character')}>
            <Avatar image={chara?.image} name={chara?.name} />
        </button>
        <div class="nu-topbar-title">
            <strong>{chara?.name}</strong>
            {@render chatTitle()}
        </div>
        <span class="nu-spacer"></span>
        {#if layout !== 'phone'}
            <button class="nu-btn nu-btn-icon" title={find} aria-label={find} onclick={findText}><SearchIcon size={18} /></button>
        {/if}
    {/if}
    {#if bar !== 'assistant'}{@render modelButton()}{/if}
    {#if layout !== 'phone' && chats[index]}
        <button class="nu-btn nu-btn-icon" title={storyLabel} aria-label={storyLabel} onclick={() => enterStory(chats[index])}><BookOpenIcon size={17} /></button>
    {/if}
    <button class="nu-btn nu-btn-icon" title={t.openPanel} aria-label={t.openPanel} data-nu-panel-toggle
        aria-pressed={inspectorVisible} onclick={togglePanel}><PanelRightIcon size={19} /></button>
    <button class="nu-btn nu-btn-icon" title={t.chatActions} aria-label={t.chatActions} aria-haspopup="menu"
        aria-expanded={isMenuOwnedBy(menu ?? null)} bind:this={menu} data-nu-chat-actions onclick={actions}>
        {#if mode === 'gemini'}<EllipsisVerticalIcon size={19} />{:else}<EllipsisIcon size={20} />{/if}
    </button>
    {#if mode === 'gemini'}
        <button class="nu-btn nu-btn-icon nu-ai-profile" aria-label={language.persona} title={persona.name}
            onclick={() => openSettings(SettingsRoute.Persona)}>
            <Avatar image={persona.image} name={persona.name} />
        </button>
    {/if}
</header>
