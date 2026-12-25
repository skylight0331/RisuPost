<script lang="ts">
    import { onMount, untrack } from 'svelte'
    import Region from '../../Region/Region.svelte'
    import { parseHandoff } from '../../Region/handoff'
    import type { RegionHost } from '../../Region/host'
    import { installedIndex, stripHtmlEntities } from '../../Region/library'
    import { realmImage } from 'src/ts/realmClient'
    import { getRisuHub, getRealmInfo, hubAdditionalHTML, hubURL, importCharacterFromRealmPrompt, showRealmInfoStore, type hubType } from 'src/ts/characterCards'
    import { DBState, RealmInitialOpenChar } from 'src/ts/stores.svelte'
    import { parseMultilangString } from 'src/ts/util'
    import { changeChar } from 'src/ts/characters'
    import { risuTosAccepted } from 'src/ts/alert'
    import { ColorSchemeTypeStore } from 'src/ts/gui/colorscheme'
    import RealmPopUp from './RealmPopUp.svelte'
    import RealmBlockedCreators from './RealmBlockedCreators.svelte'
    import RealmTosGate from './RealmTosGate.svelte'
    import { devDebugMode } from 'src/ts/devDebugMode.svelte'
    import { readPersistentJson, writePersistentJson } from 'src/ts/storage/persistentKv'

    let { link = '', consumeLink, expanded = false, toggleExpanded }: {
        link?: string, consumeLink?: () => void, expanded?: boolean, toggleExpanded?: () => void
    } = $props()
    const target = untrack(() => parseHandoff(link))
    onMount(() => { if (link) consumeLink?.() })
    let openedData = $state.raw<hubType | null>(null)
    let blocked = $state(false)
    let region = $state<ReturnType<typeof Region>>()
    let reload = $state(0)
    let notice = $state('')
    let move = $state<(direction: number) => void>()
    let tag = $state<(name: string) => void>()
    const installed = $derived(installedIndex(DBState.db.characters))
    const blockedIds = $derived(new Set((DBState.db.blockedRealmCreators ?? []).map(c => c.id)))

    const host: RegionHost = {
        get expanded() { return expanded },
        get toggleExpanded() { return toggleExpanded },
        get reload() { return reload },
        get installed() { return installed },
        get blocked() { return blockedIds },
        get dialogOpen() { return !!openedData || blocked },
        get notice() { return notice },
        async load(query, page, nsfw, signal) {
            notice = ''
            const cards = await getRisuHub({ search: query.q, sort: query.sort === 'latest' ? '' : query.sort, page, nsfw, signal })
            if (!signal.aborted) notice = stripHtmlEntities(hubAdditionalHTML)
            return cards
        },
        get hideImages() { return DBState.db.hideAllImages },
        image: card => DBState.db.hideAllImages ? undefined : realmImage(hubURL, card.img),
        description(card) {
            const parsed = parseMultilangString(card.desc || '')
            return parsed[DBState.db.language] ?? parsed.en ?? parsed.xx ?? ''
        },
        open(card, searchTag, navigate) {
            openedData = card as hubType
            tag = searchTag
            move = navigate
        },
        openRef: item => { void getRealmInfo(item.id) },
        openChat: index => changeChar(index),
        importById: () => { void importCharacterFromRealmPrompt() },
        manageBlocks: () => { blocked = true },
        get devDebug() { return devDebugMode.enabled },
        async loadLibrary() {
            if (!devDebugMode.enabled) return null
            return await readPersistentJson<string>('cache/risuregion-library.json')
        },
        async saveLibrary(raw: string) {
            if (!devDebugMode.enabled) return
            await writePersistentJson('cache/risuregion-library.json', raw)
        },
    }
    $effect(() => {
        const card = $RealmInitialOpenChar ?? $showRealmInfoStore
        if (!card) return
        openedData = card
        tag = undefined
        move = undefined
        $RealmInitialOpenChar = null
        $showRealmInfoStore = null
    })
</script>

{#if $risuTosAccepted}
    <Region bind:this={region} {host} korean={DBState.db.language === 'ko'} lang={DBState.db.language} defaultTheme={$ColorSchemeTypeStore === 'light' ? 'light' : 'dark'} {target}/>
    {#if openedData}
        <RealmPopUp bind:openedData onTag={tag} onMove={move} localCover={region?.localCoverKey(openedData.id)} favorite={region?.isFavorite(openedData.id)} onFavorite={item => region.bookmark(item)} onBookmark={item => region.editBookmark(item)} sidecarUrl={region?.currentSidecarUrl() ?? ''} onMetaChange={(id, m) => region?.notifyMetaChange(id, m)} installedAt={installed.get(openedData.id)}/>
    {/if}
    {#if blocked}
        <RealmBlockedCreators onClose={() => blocked = false} onUnblock={() => { reload++ }}/>
    {/if}
{:else}
    <RealmTosGate back={expanded ? toggleExpanded : undefined}/>
{/if}
