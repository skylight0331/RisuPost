<script lang="ts">
    import { standaloneWeb } from "src/ts/web/standalone"
    import { getCurrentLocale } from "src/lang"
    import { openPostPanel } from 'src/ts/postTools/panel'
    import { onMount, tick } from 'svelte'
    import { SearchIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { DBState, selectedCharID, openCharacterManager, settingsOpen, additionalHamburgerMenu, additionalChatMenu } from 'src/ts/stores.svelte'
    import { changeChar, addCharacter, deselectCharacter } from 'src/ts/characters'
    import { importCharacterFromRealmPrompt } from 'src/ts/characterCards'
    import { changeChatTo } from 'src/ts/globalApi.svelte'
    import { openSettings, SettingsRoute, type SettingsRouteValue } from 'src/ts/routing'
    import { createNewChat, matches, recentCharacters } from './data.svelte'
    import { nuState, setNavCollapsed, writePref } from './nav.svelte'
    import { realmMode, setRealmEnabled } from './realmMode.svelte'
    import { canCollapseNav, layoutForWidth, navShortcutLabel } from './navRail'
    import { setUiMode } from './uiMode.svelte'
    import { applySetupBundle, createSetupBundleFromCurrent } from 'src/ts/setupBundleStore.svelte'

    interface Props {
        onClose: () => void
        globalSearchAvailable: boolean
    }
    let { onClose, globalSearchAvailable }: Props = $props()

    type Item = { id: string, group: string, label: string, hint?: string, run: () => void }

    let query = $state('')
    let active = $state(0)
    let inputEl: HTMLInputElement
    let listEl: HTMLDivElement
    let returnFocus: Element | null = null

    const settingsPages: [string, SettingsRouteValue][] = [
        [language.chatBot, SettingsRoute.ChatBot],
        [language.modelPresetMenu, SettingsRoute.ModelPreset],
        [language.promptPresetMenu, SettingsRoute.PromptPreset],
        [language.longTermMemory, SettingsRoute.LongTermMemory],
        [language.otherBots, SettingsRoute.OtherBots],
        [language.persona, SettingsRoute.Persona],
        [language.modules, SettingsRoute.Module],
        [language.display, SettingsRoute.Display],
        [language.soundAndNotification, SettingsRoute.SoundAndNotification],
        [language.language, SettingsRoute.Language],
        [language.accessibility, SettingsRoute.Accessibility],
        [language.hotkey, SettingsRoute.Hotkey],
        [standaloneWeb ? (getCurrentLocale().startsWith('ko') ? '저장 · 백업 · 동기화' : 'Storage · Backup · Sync') : language.deviceSync.title, SettingsRoute.DeviceSync],
        ...(!standaloneWeb ? [[language.migration, SettingsRoute.Migration],
            [language.remoteAccess, SettingsRoute.RemoteAccess]] as [string, SettingsRouteValue][] : []),
        [language.advancedSettings, SettingsRoute.Advanced],
        [language.plugin, SettingsRoute.Plugin],
        ...(!standaloneWeb ? [[language.system, SettingsRoute.System] as [string, SettingsRouteValue]] : []),
    ]

    const items = $derived.by((): Item[] => {
        const g = language.newUi
        const hasChar = $selectedCharID >= 0
        const actions: Item[] = [
            { id: 'home', group: g.groupActions, label: g.home, run: () => { settingsOpen.set(false); deselectCharacter() } },
            { id: 'realm', group: g.groupActions, label: `RisuRegion · ${g.realm}`, run: () => {
                if (!realmMode.enabled) setRealmEnabled(true)
                settingsOpen.set(false)
                selectedCharID.set(-1)
                nuState.realmOpen = true
                nuState.mobileTab = 'realm'
            } },
            { id: 'assistant', group: g.groupActions, label: DBState.db.language === 'ko' ? 'AI 도우미' : 'AI assistant', run: () => openPostPanel('assistant') },
            ...(hasChar ? [
                { id: 'post-memory', group: g.groupActions, label: 'PostMemory' + (DBState.db.language === 'ko' ? ' · 장기기억' : ' · Long-term memory'), run: () => openPostPanel('memory') },
                { id: 'illustration', group: g.groupActions, label: DBState.db.language === 'ko' ? '삽화 만들기' : 'Illustrate scene', run: () => openPostPanel('illustration') },
                { id: 'newchat', group: g.groupActions, label: g.newChat, run: () => createNewChat() },
                { id: 'panel', group: g.groupActions, label: g.openPanel, run: () => { nuState.inspectorRequest++ } },
                { id: 'edit', group: g.groupActions, label: g.editCharacter, run: () => { nuState.inspectorTab = 'character'; writePref('inspectorTab', 'character'); nuState.inspectorRequest++ } },
            ] : []),
            ...(globalSearchAvailable ? [{ id: 'gsearch', group: g.groupActions, label: g.searchAllChats, run: () => { nuState.globalSearchOpen = true } }] : []),
            { id: 'add', group: g.groupActions, label: g.addCharacter, run: () => { void addCharacter() } },
            { id: 'import-realm', group: g.groupActions, label: DBState.db.language === 'ko' ? 'RisuRealm 링크로 캐릭터 가져오기' : DBState.db.language === 'ja' ? 'RisuRealmリンクからインポート' : (DBState.db.language === 'cn' || DBState.db.language === 'zh-Hant') ? '通过 RisuRealm 链接导入角色' : 'Import character from RisuRealm URL', run: () => { void importCharacterFromRealmPrompt() } },
            { id: 'manage', group: g.groupActions, label: g.characterManager, run: () => openCharacterManager.set(true) },
            { id: 'settings', group: g.groupActions, label: g.settings, run: () => settingsOpen.set(true) },
            ...(canCollapseNav(layoutForWidth(window.innerWidth)) ? [{ id: 'sidebar', group: g.groupActions, label: nuState.navCollapsed ? g.expandSidebar : g.collapseSidebar, hint: navShortcutLabel(), run: () => setNavCollapsed(!nuState.navCollapsed) }] : []),
            { id: 'classic', group: g.groupActions, label: g.switchToClassic, run: () => setUiMode('classic') },
            ...(DBState.db.setupBundles ?? []).map(b => ({ id: 'sb' + b.id, group: g.groupActions, label: language.setupBundle.paletteApply(b.name), hint: b.id === DBState.db.setupBundleActiveId ? language.setupBundle.active : undefined, run: () => { applySetupBundle(b.id) } })),
            { id: 'sbnew', group: g.groupActions, label: language.setupBundle.paletteCreate, run: () => { createSetupBundleFromCurrent() } },
            // Plugin buttons (registerButton 'hamburger', and 'chat' while a chat is open).
            ...[...additionalHamburgerMenu, ...(hasChar ? additionalChatMenu : [])].map((m, i) => ({
                id: 'pl' + i + ':' + m.id, group: language.plugin, label: m.name, run: () => { m.callback() },
            })),
        ]
        if (!query) {
            const recent = recentCharacters(6).map(c => ({ id: 'rc' + c.index, group: g.recent, label: c.name, run: () => { settingsOpen.set(false); changeChar(c.index) } }))
            return [...actions, ...recent]
        }
        const chars = DBState.db.characters
            .map((c, index) => ({ c, index }))
            .filter(({ c }) => !c.trashTime && c.chaId !== '§playground' && matches(c.name, query))
            .slice(0, 8)
            .map(({ c, index }) => ({ id: 'c' + index, group: g.groupCharacters, label: c.name, run: () => { settingsOpen.set(false); changeChar(index) } }))
        const chara = hasChar ? DBState.db.characters[$selectedCharID] : null
        const chats = (chara?.chats ?? [])
            .map((c, i) => ({ c, i }))
            .filter(({ c }) => matches(c.name ?? '', query))
            .slice(0, 8)
            .map(({ c, i }) => ({ id: 'ch' + i, group: g.groupChats, label: c.name || g.untitledChat, hint: chara?.name, run: () => changeChatTo(i) }))
        const pages = settingsPages
            .filter(([label]) => matches(label, query))
            .map(([label, route]) => ({ id: 's' + route, group: g.groupSettings, label, run: () => openSettings(route) }))
        const acts = actions.filter(a => matches(a.label, query))
        return [...acts, ...chars, ...chats, ...pages]
    })

    $effect(() => { void query; active = 0 })

    function run(item: Item | undefined) {
        if (!item) return
        onClose()
        item.run()
    }

    async function move(delta: number) {
        if (items.length === 0) return
        active = (active + delta + items.length) % items.length
        await tick()
        listEl?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
    }

    function onKey(e: KeyboardEvent) {
        if (e.key === 'ArrowDown') { e.preventDefault(); void move(1) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); void move(-1) }
        else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run(items[active]) }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose() }
        else if (e.key === 'Tab') { e.preventDefault() }
    }

    onMount(() => {
        returnFocus = document.activeElement
        inputEl?.focus()
        return () => { (returnFocus as HTMLElement | null)?.focus?.() }
    })
</script>

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="nu-palette-scrim nu-chrome" onclick={(e) => { if (e.target === e.currentTarget) onClose() }}>
    <div class="nu-palette" role="dialog" aria-modal="true" aria-label={language.newUi.commandPalette}>
        <div class="nu-palette-input">
            <SearchIcon size={18} aria-hidden="true" />
            <input bind:this={inputEl} bind:value={query} onkeydown={onKey} placeholder={language.newUi.palettePlaceholder}
                role="combobox" aria-expanded="true" aria-controls="nu-palette-list" aria-activedescendant={items[active] ? 'nu-pi-' + items[active].id : undefined} />
            <span class="nu-kbd">Esc</span>
        </div>
        <div class="nu-palette-list" id="nu-palette-list" role="listbox" bind:this={listEl}>
            {#each items as item, i (item.id)}
                {#if i === 0 || items[i - 1].group !== item.group}
                    <div class="nu-group-label" role="presentation">{item.group}</div>
                {/if}
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <div class="nu-row" role="option" id={'nu-pi-' + item.id} data-index={i} aria-selected={i === active}
                    tabindex="-1" onmousemove={() => active = i} onclick={() => run(item)}>
                    <span class="nu-row-title">{item.label}</span>
                    {#if item.hint}<span class="nu-row-trail">{item.hint}</span>{/if}
                </div>
            {:else}
                <div class="nu-empty">{language.newUi.noResults}</div>
            {/each}
        </div>
    </div>
</div>
