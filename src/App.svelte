<script lang="ts">
    import { webBootProblem } from "src/ts/web/offline"
    import { shellLoginWait } from './ts/storage/shellLoginWait'
    import { standaloneWeb } from "src/ts/web/standalone"

    import { story, leaveStory } from './ts/story/navigation'
    import { postPanel, closePostPanel } from './ts/postTools/panel'
    import { DynamicGUI, settingsOpen, sideBarStore, openPresetList, openCharacterManager, openModelPresetList, openModelProfileBrowser, openPersonaList, personaSelectCallback, openMemoryPresetList, memoryPresetSelectCallback, openThemePresetList, MobileGUI, loadedStore, accountImportBlocking, newStorageFormatBlocking, alertStore, LoadingStatusState, bookmarkListOpen, popupStore, popUpEditorStore, onboardingModalStore, selectedCharID, SettingsMenuIndex } from './ts/stores.svelte';
    import Sidebar from './lib/SideBars/Sidebar.svelte';
    import { DBState } from './ts/stores.svelte';
    import { rapidCbsMode, reconcileRapidCbs } from './ts/parser/rapidCbs'
    import ChatScreen from './lib/ChatScreens/ChatScreen.svelte';
    import AlertComp from './lib/Others/AlertComp.svelte';
    import LazyPanel from './lib/UI/LazyPanel.svelte'
    import { panels } from './lib/UI/lazyPanel'
    import FolderSettingsDialog from './lib/CharacterManager/FolderSettingsDialog.svelte';
    import NewApp from './lib/NewUI/NewApp.svelte';
    import RenderBoundary from './lib/UI/RenderGuard/RenderBoundary.svelte';
    import { uiMode } from './lib/NewUI/uiMode.svelte';
    import { applyUiScale } from './ts/gui/uiScale.svelte';
    import { applyChatFont } from './ts/gui/chatFont.svelte';
    applyUiScale();
    applyChatFont();
    import RisuAccountImportScreen from './lib/Setting/RisuAccountImportScreen.svelte';
    import NewStorageFormatScreen from './lib/Others/NewStorageFormatScreen.svelte';
    import { getDatabase, setDatabase } from './ts/storage/database.svelte';
    import { language } from './lang';
    import FileDropOverlay from './lib/Others/FileDropOverlay.svelte';
    import GreetingPickerModal from './lib/Others/GreetingPickerModal.svelte';
    import RealmUpdateInboxModal from './lib/Others/RealmUpdateInboxModal.svelte';
    import { isExternalFileDrag, type DropBlockReason } from './ts/fileDrop';
    import { currentDropBlockReason, importDroppedFiles } from './ts/fileDropImport';
    import SavePopupIconComp from './lib/Others/SavePopupIcon.svelte';
    import MobileHeader from './lib/Mobile/MobileHeader.svelte';
    import MobileBody from './lib/Mobile/MobileBody.svelte';
    import MobileFooter from './lib/Mobile/MobileFooter.svelte';
    import { checkCharOrder } from './ts/globalApi.svelte';
    import { ArrowUpIcon, GlobeIcon, PlusIcon } from '@lucide/svelte';
    import { hypaV3ModalOpen, hypaV3ProgressStore } from "./ts/stores.svelte";
    import { assetViewerStore, closeAssetViewer } from './ts/assetViewer.svelte';
    import HypaV3Progress from './lib/Others/HypaV3Progress.svelte';
    import PluginAlertModal from './lib/Others/PluginAlertModal.svelte';
    import UpdatePopup from './lib/Others/UpdatePopup.svelte';
    import SupportDialog from './lib/Others/SupportDialog.svelte';
    import ProtonImportDialog from './lib/Others/ProtonImportDialog.svelte';
    import BootBackupPrompt from './lib/Others/BootBackupPrompt.svelte';
    import FirstRunDialog from './lib/Others/FirstRunDialog.svelte';
    import InactiveBanner from './lib/UI/InactiveBanner.svelte'
    import { screenRest } from './ts/sync/screenRest.svelte'
    import { readOnlyScreen } from './ts/sync/readOnlyScreen'
    const reading = $derived(screenRest.resting && screenRest.readOnly && !screenRest.optionsOpen && !screenRest.issue && !screenRest.switching)
    const inactiveBanner = $derived(screenRest.browsing || reading)
    import { exitSafeMode, isSafeModeBoot } from './ts/plugins/safeMode'
    import { openSettings, SettingsRoute } from './ts/routing'
    const safeModeBoot = isSafeModeBoot()
    // A sync rebase or restored database can change the preference without
    // going through either of the settings controls.
    const cbsMode = $derived(rapidCbsMode(DBState.db))
    $effect(() => {
        if ($loadedStore && !safeModeBoot) reconcileRapidCbs(cbsMode)
    })
    $effect(() => {
        if ($loadedStore && !safeModeBoot) return installAssetMaidFloatingDrag()
    })
    let bannerHeight = $state(0)
    let safeBannerHeight = $state(0)
    import DeviceSyncPrompts from './lib/Others/DeviceSyncPrompts.svelte';
    import PopupList from './lib/UI/PopupList.svelte';
    import LoadingOverlay from './lib/Others/LoadingOverlay.svelte';
    import Toaster from './lib/UI/GUI/Toaster.svelte';
    import RequestStatusToaster from './lib/UI/GUI/RequestStatusToaster.svelte';
    import NotificationLayer from './lib/Notifications/NotificationLayer.svelte';
    import AppUpdateDialog from './lib/Others/AppUpdateDialog.svelte';
    import GlobalSearch from './lib/Search/GlobalSearch.svelte';
    import ContextMenuHost from './lib/UI/ContextMenu/ContextMenuHost.svelte';
    import ArtFloatingButton from './lib/PostTools/ArtFloatingButton.svelte';
    import OnboardingModal from './lib/Others/OnboardingModal.svelte';
    import { characterUpdateModal } from './ts/characterUpdateStore.svelte';
    import { installAssetMaidFloatingDrag } from './lib/PostTools/assetMaidFloatingDrag';
    // Tells whether the App root still updates, and offers a reload when it stopped (0.8.3).
    import FreezeProbe from './lib/UI/RenderGuard/FreezeProbe.svelte';
    import { createKeepAliveAudio } from './ts/keepAliveAudio';
    import { RISU_APP_INTERNAL_DRAG_TYPE, RISU_SIDEBAR_DRAG_TYPE } from './ts/dragTypes';

    // What the Classic chat screen shows: a failed screen is drawn again when it changes (RenderBoundary resetKey).
    const shownChatKey = $derived.by(() => {
        const chara = DBState.db.characters?.[$selectedCharID]
        return `${$selectedCharID}:${chara?.chatPage ?? -1}:${chara?.chats?.[chara?.chatPage]?.id ?? ''}`
    })
    let aprilFools = $state(new Date().getMonth() === 3 && new Date().getDate() === 1)
    let aprilFoolsPage = $state(0)
    let keepingSessionAlive = $state(false)
    let keepAliveAudio: HTMLAudioElement | null = null

    const getMainDropEffect = (e:DragEvent): DataTransfer['dropEffect'] => {
        const types = Array.from(e.dataTransfer?.types ?? [])
        if(types.includes(RISU_SIDEBAR_DRAG_TYPE)){
            return 'none'
        }
        if(types.includes(RISU_APP_INTERNAL_DRAG_TYPE)){
            return 'none'
        }
        return types.includes('Files') ? 'copy' : 'none'
    }

    const markAppInternalDrag = (e:DragEvent) => {
        e.dataTransfer?.setData(RISU_APP_INTERNAL_DRAG_TYPE, 'true')
    }

    // "Drop to import" overlay. dragover repeats while a drag is over the
    // page, so the overlay stays while it keeps coming and hides shortly
    // after it stops (left the window, cancelled, or over a drop zone of its
    // own, which stops the event before <main>).
    let fileDragActive = $state(false)
    let fileDragBlocked = $state<DropBlockReason | null>(null)
    let fileDragTimer: ReturnType<typeof setTimeout> | undefined
    const keepFileDragOverlay = (blocked: DropBlockReason | null) => {
        fileDragActive = true
        fileDragBlocked = blocked
        clearTimeout(fileDragTimer)
        fileDragTimer = setTimeout(() => { fileDragActive = false }, 250)
    }
    const hideFileDragOverlay = () => {
        clearTimeout(fileDragTimer)
        fileDragActive = false
    }

    const onAppDragOver = (e: DragEvent) => {
        let dropEffect = getMainDropEffect(e)
        e.preventDefault()
        if (isExternalFileDrag(e.dataTransfer?.types)) {
            const blocked = currentDropBlockReason()
            keepFileDragOverlay(blocked)
            if (blocked) dropEffect = 'none'
        }
        if (e.dataTransfer) e.dataTransfer.dropEffect = dropEffect
    }

    const onAppDrop = async (e: DragEvent) => {
        hideFileDragOverlay()
        e.preventDefault()
        if (!isExternalFileDrag(e.dataTransfer?.types)) {
            return
        }
        // Presets, modules, then characters, each kind in one batch (fileDropImport.ts).
        await importDroppedFiles(Array.from(e.dataTransfer?.files ?? []))
    }

    // Dialogs and popovers render outside <main> (portals), so drags over
    // them reach only the window. Same handling, unless something already
    // took the event (<main> or a drop zone that prevented the default);
    // otherwise the browser would open the dropped file in place of the app.
    const onWindowDragOver = (e: DragEvent) => {
        if (!e.defaultPrevented && isExternalFileDrag(e.dataTransfer?.types)) onAppDragOver(e)
    }
    const onWindowDrop = (e: DragEvent) => {
        if (!e.defaultPrevented && isExternalFileDrag(e.dataTransfer?.types)) void onAppDrop(e)
    }

</script>

<svelte:window ondragover={onWindowDragOver} ondrop={onWindowDrop} />

{#if $loadedStore && safeModeBoot}
    <div bind:offsetHeight={safeBannerHeight} class="w-full bg-amber-600/95 text-white text-xs px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 z-[90]">
        <span class="font-medium">
            {DBState.db.language === 'ko'
                ? '안전모드 실행 중 — 모든 플러그인과 커스텀 CSS가 일시 비활성화되었습니다. (저장된 설정은 유지됩니다)'
                : 'Safe Mode active — all plugins and custom CSS are temporarily disabled (settings preserved).'}
        </span>
        <div class="flex items-center gap-2">
            <button type="button" class="px-2 py-0.5 rounded bg-black/25 hover:bg-black/35" onclick={() => openSettings(SettingsRoute.Plugin)}>
                {DBState.db.language === 'ko' ? '플러그인 설정' : 'Plugin settings'}
            </button>
            <button type="button" class="px-2 py-0.5 rounded bg-white text-amber-900 font-semibold hover:bg-amber-50" onclick={() => void exitSafeMode()}>
                {DBState.db.language === 'ko' ? '일반 모드로 재시작' : 'Exit Safe Mode'}
            </button>
        </div>
    </div>
{/if}
{#if $loadedStore && inactiveBanner}
    <div bind:offsetHeight={bannerHeight}><InactiveBanner /></div>
{/if}

<!-- svelte-ignore a11y_click_events_have_key_events -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<main use:readOnlyScreen={reading}
    style:height={(inactiveBanner || safeModeBoot) ? 'calc(100% - ' + ((inactiveBanner ? bannerHeight : 0) + (safeModeBoot ? safeBannerHeight : 0)) + 'px)' : undefined}
    class="flex bg-bg w-full h-full max-w-full text-textcolor" ondragover={onAppDragOver} ondragstart={markAppInternalDrag} ondrop={onAppDrop} onclick={() => {
    if(keepingSessionAlive){
        return
    }

    const aliveMode = DBState?.db?.keepSessionAlive
    switch(aliveMode){
        case 'pip':{

            break
        }
        case 'sound':{
            console.log("Starting inaudible audio to keep session alive")
            if(!keepAliveAudio){
                keepAliveAudio = createKeepAliveAudio()
                // Paused by the OS or by another app taking audio focus; restart on the next click
                keepAliveAudio.addEventListener('pause', () => {
                    keepingSessionAlive = false
                })
            }
            keepingSessionAlive = true
            keepAliveAudio.play().catch(() => {
                keepingSessionAlive = false
            })
            if('mediaSession' in navigator){
                navigator.mediaSession.metadata = new MediaMetadata({
                    title: 'RisuPost'
                })
            }
            break
        }
    }

}}>
    {#if aprilFools}

        <div class="bg-[#212121] w-full h-screen min-h-screen text-black flex relative">
            <div class="w-full max-w-3xl mx-auto py-8 px-4 flex justify-center items-center">
                <!-- svelte-ignore a11y_no_static_element_interactions -->
                <div class="flex flex-col w-full items-center text-[#bbbbbb]">
                    {#if aprilFoolsPage === 0}
                        <h1 class="text-3xl text-white font-bold mb-6">What can I help you?</h1>
                        <div class="resize-none relative w-full bg-[#303030] rounded-3xl h-[110px] mb-6 text-[#bbbbbb]" placeholder="Ask me" onkeydown={(e) => {
                            if(e.key === 'Enter'){
                                aprilFoolsPage = 1
                            }
                        }}>
                            <textarea class="absolute top-0 left-0 w-full placeholder-[#bbbbbb] rounded-3xl h-full p-4 bg-transparent resize-none" placeholder="Ask me"></textarea>
                            <div class="absolute bottom-2 left-4 flex gap-1.5">
                                <button class="p-2 rounded-full border border-[#bbbbbb30]">
                                    <PlusIcon size={18} color="#bbbbbb" />
                                </button>
                                <button class="p-2 rounded-full border border-[#bbbbbb30]">
                                    <GlobeIcon size={18} color="#bbbbbb" />
                                </button>
                                
                            </div>
                            <div class="absolute bottom-2 right-4 flex">
                                <button class="p-2 rounded-full bg-[#bbbbbb]">
                                    <ArrowUpIcon size={18} color="#00000080" />
                                </button>
                            </div>
                        </div>
                        <!-- svelte-ignore a11y_click_events_have_key_events -->
                        <div class="flex gap-1.5" onclick={() => {
                            aprilFoolsPage = 1
                        }}>
                            <button class="rounded-full border border-[#bbbbbb15] px-4 py-2">
                                <span class="text-[#bbbbbb]">🔍</span>
                                Search
                            </button>
                            <button class="rounded-full border border-[#bbbbbb15] px-4 py-2">
                                <span class="text-[#bbbbbb]">🎮</span>
                                Games
                            </button>
                            <button class="rounded-full border border-[#bbbbbb15] px-4 py-2">
                                <span class="text-[#bbbbbb]">🎨</span>
                                Roleplay
                            </button>
                            <button class="rounded-full border border-[#bbbbbb15] px-4 py-2">
                                More
                            </button>
                        </div>
                    {:else}
                    <h1 class="text-3xl text-white font-bold mb-6">
                        We do not have search results.
                    </h1>
                    <p class="text-[#bbbbbb] mb-6">
                        <!-- svelte-ignore a11y_missing_attribute -->
                        <!-- svelte-ignore a11y_click_events_have_key_events -->
                        Go to <a class="text-link cursor-pointer" onclick={() => {
                            aprilFoolsPage = 0
                            aprilFools = false
                        }}>
                            PocketRisu  
                        </a>
                    </p>

                    {/if}
                </div>
            </div>
            <span class="absolute top-4 left-4 font-bold text-[#bbbbbb] text-md md:text-lg">RisyGTP-9</span>
        </div>
    {:else if $accountImportBlocking}
        <RisuAccountImportScreen />
    {:else if $newStorageFormatBlocking}
        <NewStorageFormatScreen />
    {:else if standaloneWeb && $webBootProblem}
        {#await import('./lib/Web/WebRecovery.svelte') then view}
            <view.default/>
        {:catch}
            <button onclick={() => location.reload()}>다시 열기 · Retry</button>
        {/await}
    {:else if !$loadedStore}
        <div class="w-full h-full flex justify-center items-center text-textcolor text-xl bg-darkbg flex-col">
            <div class="flex flex-row items-center">
                <svg class="animate-spin -ml-1 mr-3 h-5 w-5 text-textcolor" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
                    <path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"></path>
                </svg>
                <span>Loading...</span>
            </div>

            <span class="text-sm mt-2 text-center text-textcolor2" role="status">{$shellLoginWait || LoadingStatusState.text}</span>
        </div>
    {:else if uiMode.current === 'new'}
        <!-- New RisuPost UI: independent shell, same stores and data (src/lib/NewUI) -->
        <NewApp />
    {:else if $settingsOpen}
        <LazyPanel source={panels.settings} inline resetKey={$SettingsMenuIndex} close={() => { $settingsOpen = false }} />
    {:else if $MobileGUI}
        <div class="w-full h-full flex flex-col">
            <MobileHeader />
            <MobileBody />
            <MobileFooter />
        </div>
    {:else}
        {#if (!$DynamicGUI)}
            <Sidebar hidden={!$sideBarStore} />
        {:else}
            <div class="top-0 w-full h-full left-0 z-30 flex flex-row items-center" class:fixed={$sideBarStore} class:hidden={!$sideBarStore} >
                <!-- svelte-ignore a11y_click_events_have_key_events -->
                <Sidebar hidden={false} />
            </div>
        {/if}
        <RenderBoundary where="chat-screen" autoRetry={2} resetKey={shownChatKey}><ChatScreen /></RenderBoundary>
        {#if $openCharacterManager}
            <LazyPanel source={panels.characters} close={() => { $openCharacterManager = false }} />
        {/if}
    {/if}
    <AlertComp />
    {#if $story}
        {#await import('./lib/Story/StoryHost.svelte')}
            <button class="fixed inset-0 z-40 bg-darkbg text-textcolor" onclick={leaveStory}>{DBState.db.language === 'ko' ? '여는 중…' : 'Opening…'}</button>
        {:then host}
            <host.default page={$story}/>
        {:catch}
            <button class="fixed inset-0 z-40 bg-darkbg text-textcolor" onclick={leaveStory}>{DBState.db.language === 'ko' ? '이야기 도구를 열지 못했습니다. 눌러서 닫기' : 'Could not open story tools. Tap to close.'}</button>
        {/await}
    {/if}
    {#if $postPanel}
        {#await import('./lib/PostTools/PostPanel.svelte')}
            <div class="fixed inset-0 z-40 flex items-center justify-center bg-black/40 text-white" role="status">{DBState.db.language === 'ko' ? '채팅 도구 여는 중…' : 'Opening chat tools…'}</div>
        {:then panel}
            <panel.default initial={$postPanel} />
        {:catch}
            <button class="fixed inset-0 z-40 bg-darkbg text-textcolor" onclick={() => closePostPanel(true)}>{DBState.db.language === 'ko' ? '도구를 열지 못했습니다. 눌러서 닫기' : 'Unable to load tools. Tap to close.'}</button>
        {/await}
    {/if}
    <FolderSettingsDialog />
    {#if $openPresetList}
        <LazyPanel source={panels.presets} picker close={() => { $openPresetList = false }} />
    {/if}
    {#if $openModelPresetList}
        <LazyPanel source={panels.models} picker close={() => { $openModelPresetList = false }} />
    {/if}
    {#if $openModelProfileBrowser}
        <LazyPanel source={panels.profiles} picker close={() => { $openModelProfileBrowser = false }} />
    {/if}
    {#if $openThemePresetList}
        <LazyPanel source={panels.themes} picker close={() => { $openThemePresetList = false }} />
    {/if}
    {#if $openPersonaList}
        <LazyPanel source={panels.personas} picker inputs={{ onSelect: $personaSelectCallback }}
            close={() => { $openPersonaList = false; $personaSelectCallback = null }} />
    {/if}
    {#if $openMemoryPresetList}
        <LazyPanel source={panels.memory} picker inputs={{ onSelect: $memoryPresetSelectCallback }}
            close={() => { $openMemoryPresetList = false; $memoryPresetSelectCallback = null }} />
    {/if}
    {#if $bookmarkListOpen}
        <LazyPanel source={panels.bookmarks} close={() => { $bookmarkListOpen = false }} />
    {/if}
    {#if $hypaV3ModalOpen}
        <LazyPanel source={panels.summaries} close={() => { $hypaV3ModalOpen = false }} />
    {/if}
    <SavePopupIconComp />
    {#if $hypaV3ProgressStore.open}
        <HypaV3Progress />
    {/if}
    <PluginAlertModal />
    <LoadingOverlay />
    <UpdatePopup />
    <SupportDialog />
    <ProtonImportDialog />
    <BootBackupPrompt />
    <FirstRunDialog />
    {#if !standaloneWeb}<DeviceSyncPrompts />{/if}
    {#if popupStore.children}
        <PopupList />
    {/if}
    {#if popUpEditorStore.open}
        <LazyPanel source={panels.editor} close={() => { popUpEditorStore.open = false }} />
    {/if}
    {#if assetViewerStore.open}
        <LazyPanel source={panels.assets} close={closeAssetViewer} />
    {/if}
    <Toaster />
    <RequestStatusToaster />
    <NotificationLayer />
    {#if onboardingModalStore.open}
        <OnboardingModal />
    {/if}
    {#if characterUpdateModal.open}
        {#await import('./lib/Others/CharacterUpdateModal.svelte') then mod}
            <mod.default />
        {/await}
    {/if}
    {#if $loadedStore}
        <ArtFloatingButton />
    {/if}
    <AppUpdateDialog />
    <GlobalSearch />
    <!-- The one right-click / picker menu of both UIs (src/lib/UI/ContextMenu). -->
    <ContextMenuHost />
    <FreezeProbe />
    {#if fileDragActive}
        <FileDropOverlay blocked={fileDragBlocked} />
    {/if}
    <GreetingPickerModal />
    <RealmUpdateInboxModal />
</main>
