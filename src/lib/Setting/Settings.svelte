<script lang="ts">
    import { standaloneWeb } from "src/ts/web/standalone"
    import { HardDriveIcon } from "@lucide/svelte"
    import AssistantButton from 'src/lib/PostTools/AssistantButton.svelte'
    import { AccessibilityIcon, ActivityIcon, BookOpenIcon, PackageIcon, PaletteIcon, BotIcon, CodeIcon, CogIcon, ContactIcon, FlaskConicalIcon, ImageIcon, LanguagesIcon, MonitorIcon, MonitorSmartphoneIcon, Sailboat, ScrollTextIcon, SearchIcon, UserIcon, CircleXIcon, KeyboardIcon, TruckIcon, FileBoxIcon, Volume2Icon, HeartIcon, BrainIcon, RefreshCwIcon, ZapIcon, CheckIcon, LoaderCircleIcon, XIcon, SparklesIcon } from "@lucide/svelte";
    import { devDebugMode } from "src/ts/devDebugMode.svelte";
    import { syncRapidCbsState } from "src/ts/parser/rapidCbs";
    import { notifyError, notifyInfo, notifySuccess } from "src/ts/alert";
    import { uiMode } from '../NewUI/uiMode.svelte'
    import { language } from "src/lang";
    import { supportDialogOpen, supportEnabled } from "src/ts/support";
    import DisplaySettings from "./Pages/DisplaySettings.svelte";
    import NotificationSoundSettings from "./Pages/NotificationSoundSettings.svelte";
    import MigrationSettings from "./Pages/MigrationSettings.svelte";
    import BotSettings from "./Pages/BotSettings.svelte";
    import ModelPresetSettings from "./Pages/Model/ModelPresetSettings.svelte";
    import PromptPresetSettings from "./Pages/PromptPresetSettings.svelte";
    import OtherBotSettings from "./Pages/OtherBotSettings.svelte";
    import PluginSettings from "./Pages/PluginSettings.svelte";
    import FilesSettings from "./Pages/FilesSettings.svelte";
    import AdvancedSettings from "./Pages/AdvancedSettings.svelte";
    import SystemSettings from "./Pages/SystemSettings.svelte";
    import { additionalSettingsMenu, MobileGUI, SettingsMenuIndex, settingsOpen } from "src/ts/stores.svelte";
    import { DBState } from "src/ts/stores.svelte";
    import GlobalLoreBookSettings from "./Pages/GlobalLoreBookSettings.svelte";
    import Lorepreset from "./lorepreset.svelte";
    import GlobalRegex from "./Pages/GlobalRegex.svelte";
    import LanguageSettings from "./Pages/LanguageSettings.svelte";
    import AccessibilitySettings from "./Pages/AccessibilitySettings.svelte";
    import PersonaSettings from "./Pages/PersonaSettings.svelte";
    import MemorySettings from "./Pages/MemorySettings.svelte";
    import PostMemorySettingsPage from "./Pages/PostMemorySettingsPage.svelte";
    import IllustrationSettingsPage from "./Pages/IllustrationSettingsPage.svelte";
    import PromptSettings from "./Pages/PromptSettings.svelte";
    import ModuleSettings from "./Pages/Module/ModuleSettings.svelte";
  import { isLite } from "src/ts/lite";
    import HotkeySettings from "./Pages/HotkeySettings.svelte";
    import InlayImageGallery from "./Pages/InlayImageGallery.svelte";
    import RemoteAccessSettings from "./Pages/RemoteAccessSettings.svelte";
    import ConnectionSettings from "./Pages/ConnectionSettings.svelte";
    import AppShellSettings from "./Pages/AppShellSettings.svelte";
    import SetupBundleSettings from "./Pages/SetupBundleSettings.svelte";
    import { LayersIcon } from "@lucide/svelte";
    import { AppWindowIcon, ChevronRightIcon } from "@lucide/svelte";
    import { appShellKind, fetchAppInfo } from "src/ts/native/shell";
    import PluginDefinedIcon from "../Others/PluginDefinedIcon.svelte";
    import DevPanel from "src/lib/_dev/DevPanel.svelte";
    import SettingsSearch from "./SettingsSearch.svelte";
    import { MediaQuery } from "svelte/reactivity";

    // Dev panel is opt-in via localStorage['risu-dev-panel']='1' in devtools.
    // Read once on mount — flag changes require reload. Gates both the menu
    // button below and the route render branch (SettingsMenuIndex === 99).
    const devPanelEnabled = typeof localStorage !== 'undefined'
        && localStorage.getItem('risu-dev-panel') === '1';

    let openLoreList = $state(false)
    let searchOpen = $state(false)
    let rapidCbsLoading = $state(false)
    let rapidCbsBannerDismissed = $state((() => {
        try { return localStorage.getItem('risupost:rapidCbsBannerDismissed') === '1' } catch { return false }
    })())
    let onboardingDismissed = $state((() => {
        try { return localStorage.getItem('risupost:onboardingDismissed') === '1' } catch { return false }
    })())
    function dismissRapidCbsBanner() {
        rapidCbsBannerDismissed = true
        try { localStorage.setItem('risupost:rapidCbsBannerDismissed', '1') } catch {}
    }
    function dismissOnboarding() {
        onboardingDismissed = true
        try { localStorage.setItem('risupost:onboardingDismissed', '1') } catch {}
    }
    const onboardingHasChars = $derived(
        (DBState.db.characters ?? []).some(c => c && !c.trashTime && c.chaId !== '§playground')
    )
    const onboardingHasModel = $derived(
        !!(DBState.db.openAIKey || DBState.db.claudeAPIKey || DBState.db.google?.accessToken || DBState.db.proxyKey || DBState.db.openrouterKey || DBState.db.nanogptKey || (DBState.db.customModels?.length ?? 0) > 0 || (DBState.db.modelPresets?.length ?? 0) > 0)
    )
    const showQuickOnboarding = $derived(
        devDebugMode.enabled && !$isLite && !onboardingDismissed && (!onboardingHasChars || !onboardingHasModel)
    )
    const rapidCbsEnabled = $derived(!!DBState.db.useRapidCbs)
    const rapidCbsCopy = $derived.by(() => {
        const lang = DBState.db.language
        if (lang === 'ko') {
            return {
                tryBtn: '실험적 기능: RapidCBS 써보기',
                loadingBtn: 'RapidCBS 적용 중...',
                activeBtn: 'RapidCBS 적용됨 · 끄기',
                desc: '복잡한 CBS·정규식 봇 렌더링을 Rust/WASM으로 가속합니다.',
                onToast: 'RapidCBS 엔진이 바로 적용되었습니다.',
                offToast: '기본 JS CBS 파서로 전환되었습니다.',
                failToast: 'RapidCBS WASM을 불러오지 못해 기본 파서를 유지합니다.',
            }
        }
        if (lang === 'ja') {
            return {
                tryBtn: '実験的機能: RapidCBS を試す',
                loadingBtn: 'RapidCBS を適用中...',
                activeBtn: 'RapidCBS 適用中 · オフにする',
                desc: '負荷の高い CBS 処理・表示を Rust/WASM で高速化します。',
                onToast: 'RapidCBS エンジンを適用しました。',
                offToast: '標準 JS CBS パーサーに戻しました。',
                failToast: 'RapidCBS WASM の読み込みに失敗したため標準パーサーを維持します。',
            }
        }
        if (lang === 'cn' || lang === 'zh-Hant') {
            return {
                tryBtn: '实验性功能：试用 RapidCBS',
                loadingBtn: '正在启用 RapidCBS...',
                activeBtn: 'RapidCBS 已启用 · 关闭',
                desc: '使用 Rust/WASM 引擎加速复杂 CBS 模板渲染。',
                onToast: '已立即启用 RapidCBS 引擎。',
                offToast: '已切回内置 JS CBS 解析器。',
                failToast: 'RapidCBS WASM 加载失败，已继续使用内置解析器。',
            }
        }
        return {
            tryBtn: 'Experimental: Try RapidCBS',
            loadingBtn: 'Enabling RapidCBS...',
            activeBtn: 'RapidCBS Active · Turn off',
            desc: 'Accelerate compute-heavy CBS rendering with Rust/WASM.',
            onToast: 'RapidCBS engine is now active.',
            offToast: 'Switched back to the built-in JS CBS parser.',
            failToast: 'Failed to load RapidCBS WASM; keeping the built-in parser.',
        }
    })

    async function toggleRapidCbsQuick() {
        if (rapidCbsLoading) return
        const next = !DBState.db.useRapidCbs
        rapidCbsLoading = true
        try {
            if (next) {
                DBState.db.useRapidCbs = true
                const ok = await syncRapidCbsState(true)
                if (ok) {
                    notifySuccess(rapidCbsCopy.onToast)
                } else {
                    DBState.db.useRapidCbs = false
                    notifyError(rapidCbsCopy.failToast)
                }
            } else {
                DBState.db.useRapidCbs = false
                await syncRapidCbsState(false)
                notifyInfo(rapidCbsCopy.offToast)
            }
        } finally {
            rapidCbsLoading = false
        }
    }
    // "App" page: only inside a native app shell whose server has the routes.
    const phone = appShellKind() === 'android' || appShellKind() === 'ios'
    let appShellAvailable = $state(false)
    if (appShellKind()) void fetchAppInfo().then((info) => { appShellAvailable = info !== null })

    // Reactive breakpoints: the raw window.innerWidth reads these replace were
    // evaluated outside Svelte's reactivity, so the layout never responded to
    // window resizes. Distinct thresholds — do not merge them.
    const wide900 = new MediaQuery('(min-width: 900px)')
    const wide700 = new MediaQuery('(min-width: 700px)')

    $effect(() => {
        if(wide900.current && $SettingsMenuIndex === -1 && !$MobileGUI){
            $SettingsMenuIndex = 1
        }
    })
    // The hotkey page (15) renders at every width: it holds the touch
    // (multi-finger tap) settings, and hides its own keyboard list when narrow.

    // "More settings": a collapsible group for rarely used pages. Page
    // indices are unchanged — only the menu grouping moved. Collapsed by
    // default; the open state is remembered per device. It opens itself
    // whenever one of its pages becomes active (menu, search, deep link).
    const MORE_SETTINGS_KEY = 'risupost.settings.moreOpen'
    const MORE_SETTINGS_PAGES: number[] = [2, 23, 7, 15, 6]
    let moreOpen = $state((() => {
        try { return localStorage.getItem(MORE_SETTINGS_KEY) === '1' } catch { return false }
    })())
    function setMoreOpen(open: boolean) {
        moreOpen = open
        try { localStorage.setItem(MORE_SETTINGS_KEY, open ? '1' : '0') } catch {}
    }
    $effect(() => {
        if (MORE_SETTINGS_PAGES.includes($SettingsMenuIndex)) moreOpen = true
    })

</script>
{#snippet groupTitle(label: string, first = false)}
    <div class="text-xs text-textcolor2 px-1 font-semibold" class:mt-3={!first} class:mt-1={first}>{label}</div>
{/snippet}
<div class="h-full w-full flex flex-col items-center rs-setting-cont" class:bg-bgcolor={$MobileGUI} class:setting-bg={!$MobileGUI}>
    {#if !$isLite && !(devDebugMode.enabled && rapidCbsBannerDismissed)}
        <div class="w-full max-w-4xl shrink-0 px-3 sm:px-4 py-2 border-b border-darkborderc bg-darkbg z-20">
            <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors {rapidCbsEnabled ? 'border-primary bg-primary/15' : 'border-darkborderc bg-bgcolor'}">
                <div class="flex items-center gap-2 min-w-0">
                    <ZapIcon size={16} class="shrink-0 {rapidCbsEnabled ? 'text-primary' : 'text-textcolor2'}" />
                    <span class="text-xs text-textcolor2 truncate">{rapidCbsCopy.desc}</span>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                    <button
                        type="button"
                        disabled={rapidCbsLoading}
                        onclick={toggleRapidCbsQuick}
                        aria-pressed={rapidCbsEnabled}
                        class="shrink-0 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 {rapidCbsEnabled ? 'bg-darkbg text-primary border border-primary' : 'bg-primary text-white hover:opacity-90'}"
                    >
                        {#if rapidCbsLoading}
                            <LoaderCircleIcon size={14} class="animate-spin" />
                            <span>{rapidCbsCopy.loadingBtn}</span>
                        {:else if rapidCbsEnabled}
                            <CheckIcon size={14} />
                            <span>{rapidCbsCopy.activeBtn}</span>
                        {:else}
                            <ZapIcon size={14} />
                            <span>{rapidCbsCopy.tryBtn}</span>
                        {/if}
                    </button>
                    {#if devDebugMode.enabled}
                        <button
                            type="button"
                            onclick={dismissRapidCbsBanner}
                            title={language.close}
                            aria-label={language.close}
                            class="p-1 rounded-md text-textcolor2 hover:text-textcolor hover:bg-darkbg cursor-pointer transition-colors"
                        >
                            <XIcon size={14} />
                        </button>
                    {/if}
                </div>
            </div>
        </div>
    {/if}
    {#if showQuickOnboarding}
        <div class="w-full max-w-4xl shrink-0 px-3 sm:px-4 py-2 border-b border-darkborderc bg-darkbg z-20">
            <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs">
                <div class="flex items-center gap-2 min-w-0">
                    <SparklesIcon size={15} class="shrink-0 text-primary" />
                    <span class="font-semibold text-textcolor">{DBState.db.language === 'ko' ? '빠른 시작 체크리스트' : 'Quick Setup'}</span>
                    <button type="button" onclick={() => { $SettingsMenuIndex = 1 }} class="px-2 py-0.5 rounded-full border cursor-pointer transition-colors {onboardingHasModel ? 'border-emerald-500/50 text-emerald-400' : 'border-primary/50 text-textcolor hover:bg-primary/20'}">
                        {onboardingHasModel ? '✓ ' : '1. '}{DBState.db.language === 'ko' ? 'API/모델 설정' : 'Connect AI model'}
                    </button>
                    <button type="button" onclick={() => { $settingsOpen = false }} class="px-2 py-0.5 rounded-full border cursor-pointer transition-colors {onboardingHasChars ? 'border-emerald-500/50 text-emerald-400' : 'border-primary/50 text-textcolor hover:bg-primary/20'}">
                        {onboardingHasChars ? '✓ ' : '2. '}{DBState.db.language === 'ko' ? '캐릭터 추가' : 'Add character'}
                    </button>
                </div>
                <button type="button" onclick={dismissOnboarding} title={language.close} aria-label={language.close} class="p-1 rounded-md text-textcolor2 hover:text-textcolor cursor-pointer">
                    <XIcon size={14} />
                </button>
            </div>
        </div>
    {/if}
    <div class="flex-1 min-h-0 max-w-4xl w-full flex relative overflow-hidden rs-setting-cont-2">
        {#if (wide700.current && !$MobileGUI) || $SettingsMenuIndex === -1}
            <div class="flex h-full flex-col p-4 pt-8 gap-2 overflow-y-auto relative rs-setting-cont-3 shrink-0"
                class:w-full={!wide700.current || $MobileGUI}
                class:w-60={wide700.current && !$MobileGUI}
                class:bg-darkbg={!$MobileGUI} class:bg-bgcolor={$MobileGUI}
            >
                {#if uiMode.current === 'classic' && !$MobileGUI}
                    <AssistantButton />
                {/if}
                <!-- Fake-input trigger: the actual search lives in a dialog
                     (SettingsSearch) so the result list never reflows the
                     sidebar. -->
                <button
                    class="flex items-center gap-2 border border-darkborderc hover:border-borderc rounded-md px-2 py-1.5 text-textcolor2 transition-colors"
                    onclick={() => { searchOpen = true }}
                >
                    <SearchIcon size={16} class="shrink-0" />
                    <span class="text-sm">{language.searchSettingsPlaceholder}</span>
                </button>
                {#if !$isLite}
                    {@render groupTitle(language.uiPolish.settingsGroupAi, true)}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 1 || $SettingsMenuIndex === 13}
                        class:text-textcolor2={$SettingsMenuIndex !== 1 && $SettingsMenuIndex !== 13}
                        onclick={() => {
                            $SettingsMenuIndex = 1

                    }}>
                        <BotIcon />
                        <span>{language.chatBot}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 16}
                        class:text-textcolor2={$SettingsMenuIndex !== 16}
                        onclick={() => {
                            $SettingsMenuIndex = 16
                    }}>
                        <FileBoxIcon />
                        <span>{language.modelPresetMenu}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 17}
                        class:text-textcolor2={$SettingsMenuIndex !== 17}
                        onclick={() => {
                            $SettingsMenuIndex = 17
                    }}>
                        <ScrollTextIcon />
                        <span>{language.promptPresetMenu}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor" class:text-textcolor={$SettingsMenuIndex === 25} class:text-textcolor2={$SettingsMenuIndex !== 25} onclick={() => { $SettingsMenuIndex = 25 }}><LayersIcon /><span>{language.setupBundle.title}</span></button>
                    {@render groupTitle(language.longTermMemory)}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 24}
                        class:text-textcolor2={$SettingsMenuIndex !== 24}
                        onclick={() => {
                            $SettingsMenuIndex = 24
                    }}>
                        <BrainIcon />
                        <span>Hypa</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 26}
                        class:text-textcolor2={$SettingsMenuIndex !== 26}
                        onclick={() => {
                            $SettingsMenuIndex = 26
                    }}>
                        <BookOpenIcon />
                        <span>PostMemory</span>
                    </button>
                    {@render groupTitle(language.uiPolish.settingsGroupCharacter)}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 12}
                        class:text-textcolor2={$SettingsMenuIndex !== 12}
                        onclick={() => {
                            $SettingsMenuIndex = 12
                    }}>
                        <ContactIcon />
                        <span>{language.persona}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 14}
                        class:text-textcolor2={$SettingsMenuIndex !== 14}
                        onclick={() => {
                            $SettingsMenuIndex = 14
                    }}>
                        <PackageIcon />
                        <span>{language.modules}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 4}
                        class:text-textcolor2={$SettingsMenuIndex !== 4}
                        onclick={() => {
                        $SettingsMenuIndex = 4
                    }}>
                        <CodeIcon />
                        <span>{language.plugin}</span>
                    </button>
                {/if}
                {@render groupTitle(language.uiPolish.settingsGroupScreen, $isLite)}
                {#if !$isLite}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 3}
                        class:text-textcolor2={$SettingsMenuIndex !== 3}
                        onclick={() => {
                            $SettingsMenuIndex = 3
                    }}>
                        <MonitorIcon />
                        <span>{language.display}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 27}
                        class:text-textcolor2={$SettingsMenuIndex !== 27}
                        onclick={() => {
                            $SettingsMenuIndex = 27
                    }}>
                        <PaletteIcon />
                        <span>{DBState.db.language === 'ko' ? '삽화' : DBState.db.language === 'ja' ? '挿絵' : (DBState.db.language === 'cn' || DBState.db.language === 'zh-Hant') ? '插画' : 'Illustration'}</span>
                    </button>
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 11}
                        class:text-textcolor2={$SettingsMenuIndex !== 11}
                        onclick={() => {
                            $SettingsMenuIndex = 11
                    }}>
                        <AccessibilityIcon />
                        <span>{language.accessibility}</span>
                    </button>
                {/if}
                <button class="flex gap-2 items-center hover:text-textcolor"
                    class:text-textcolor={$SettingsMenuIndex === 10}
                    class:text-textcolor2={$SettingsMenuIndex !== 10}
                    onclick={() => {
                        $SettingsMenuIndex = 10
                }}>
                    <LanguagesIcon />
                    <span>{language.language}</span>
                </button>
                {@render groupTitle(language.uiPolish.settingsGroupData)}
                {#if standaloneWeb || !$isLite || phone}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 30}
                        class:text-textcolor2={$SettingsMenuIndex !== 30}
                        onclick={() => {
                        $SettingsMenuIndex = 30
                    }}>
                        {#if standaloneWeb}
                            <HardDriveIcon />
                            <span>{DBState.db.language === 'ko' ? '이 기기 저장 및 백업' : 'Local storage & backup'}</span>
                        {:else}
                            <RefreshCwIcon />
                            <span>{language.deviceSync.title}</span>
                        {/if}
                    </button>
                {/if}
                {#if appShellAvailable}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 31}
                        class:text-textcolor2={$SettingsMenuIndex !== 31}
                        onclick={() => {
                        $SettingsMenuIndex = 31
                    }}>
                        <AppWindowIcon />
                        <span>{language.appShell.title}</span>
                    </button>
                {/if}
                {#if !standaloneWeb}
                {#if !$isLite}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 22}
                        class:text-textcolor2={$SettingsMenuIndex !== 22}
                        onclick={() => {
                        $SettingsMenuIndex = 22
                    }}>
                        <CogIcon />
                        <span>{language.system}</span>
                    </button>
                {/if}
                <button class="flex gap-2 items-center hover:text-textcolor"
                    class:text-textcolor={$SettingsMenuIndex === 0}
                    class:text-textcolor2={$SettingsMenuIndex !== 0}
                    onclick={() => {
                        $SettingsMenuIndex = 0
                }}>
                    <TruckIcon />
                    <span>{language.migration}</span>
                </button>
                {#if !$isLite}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 21}
                        class:text-textcolor2={$SettingsMenuIndex !== 21}
                        onclick={() => {
                        $SettingsMenuIndex = 21
                    }}>
                        <MonitorSmartphoneIcon />
                        <span>{language.remoteAccess}</span>
                    </button>
                {/if}
                {/if}
                {#if !$isLite}
                    {#if $supportEnabled}
                        <button class="flex gap-2 items-center hover:text-textcolor text-textcolor2"
                            onclick={() => {
                            supportDialogOpen.set(true)
                        }}>
                            <HeartIcon />
                            <span>{language.support}</span>
                        </button>
                    {/if}
                    {#if devPanelEnabled}
                        <button class="flex gap-2 items-center hover:text-textcolor"
                            class:text-textcolor={$SettingsMenuIndex === 99}
                            class:text-textcolor2={$SettingsMenuIndex !== 99}
                            onclick={() => {
                            $SettingsMenuIndex = 99
                        }}>
                            <FlaskConicalIcon />
                            <span>Dev Panel</span>
                        </button>
                    {/if}
                {/if}
                <button class="flex gap-1 items-center text-xs text-textcolor2 hover:text-textcolor px-1 font-semibold mt-3"
                    aria-expanded={moreOpen}
                    onclick={() => setMoreOpen(!moreOpen)}>
                    <ChevronRightIcon size={14} class="transition-transform {moreOpen ? 'rotate-90' : ''}" />
                    <span>{language.uiPolish.settingsGroupMore}</span>
                </button>
                {#if moreOpen}
                    {#if !$isLite}
                        <button class="flex gap-2 items-center hover:text-textcolor"
                            class:text-textcolor={$SettingsMenuIndex === 2}
                            class:text-textcolor2={$SettingsMenuIndex !== 2}
                            onclick={() => {
                                $SettingsMenuIndex = 2
                        }}>
                            <Sailboat />
                            <span>{language.otherBots}</span>
                        </button>
                        <button class="flex gap-2 items-center hover:text-textcolor"
                            class:text-textcolor={$SettingsMenuIndex === 23}
                            class:text-textcolor2={$SettingsMenuIndex !== 23}
                            onclick={() => {
                            $SettingsMenuIndex = 23
                        }}>
                            <ImageIcon />
                            <span>{language.playground.inlayImageGallery}</span>
                        </button>
                        <button class="flex gap-2 items-center hover:text-textcolor"
                            class:text-textcolor={$SettingsMenuIndex === 7}
                            class:text-textcolor2={$SettingsMenuIndex !== 7}
                            onclick={() => {
                                $SettingsMenuIndex = 7
                        }}>
                            <Volume2Icon />
                            <span>{language.soundAndNotification}</span>
                        </button>
                    {/if}
                    <button class="flex gap-2 items-center hover:text-textcolor"
                        class:text-textcolor={$SettingsMenuIndex === 15}
                        class:text-textcolor2={$SettingsMenuIndex !== 15}
                        onclick={() => {
                        $SettingsMenuIndex = 15
                    }}>
                        <KeyboardIcon />
                        <span>{language.hotkey}</span>
                    </button>
                    {#if !$isLite}
                        <button class="flex gap-2 items-center hover:text-textcolor"
                            class:text-textcolor={$SettingsMenuIndex === 6}
                            class:text-textcolor2={$SettingsMenuIndex !== 6}
                            onclick={() => {
                            $SettingsMenuIndex = 6
                        }}>
                            <ActivityIcon />
                            <span>{language.advancedSettings}</span>
                        </button>
                    {/if}
                {/if}
                {#if !$isLite}
                    {#if additionalSettingsMenu.length > 0}
                        <div class="border-t border-selected mt-2 pt-2">
                            <span class="text-textcolor2 text-xs ml-1">{language.plugin}</span>
                        </div>
                    {/if}
                    {#each additionalSettingsMenu as menu}
                        <button class="flex gap-2 items-center hover:text-textcolor text-textcolor2"
                            onclick={() => {
                                menu.callback()
                        }}>
                            <PluginDefinedIcon ico={menu} className="w-5 h-5 shrink-0" />
                            <span>{menu.name}</span>
                        </button>
                    {/each}

                {/if}
                {#if !wide700.current && !$MobileGUI}
                    <button class="absolute top-2 right-2 hover:text-primary text-textcolor" onclick={() => {
                        settingsOpen.set(false)
                    }}> <CircleXIcon size={DBState.db.settingsCloseButtonSize} /> </button>
                {/if}
            </div>
        {/if}
        {#if (wide700.current && !$MobileGUI) || $SettingsMenuIndex !== -1}
            {#key $SettingsMenuIndex}
                <div class="grow py-6 px-4 bg-bgcolor flex flex-col text-textcolor overflow-y-auto relative rs-setting-cont-4 min-w-0 [scrollbar-gutter:stable]">
                    <div class="w-full max-w-2xl mx-auto flex flex-col">
                        {#if standaloneWeb && [0, 21, 22, 30, 32].includes($SettingsMenuIndex)}
                            {#await import('../Web/WebStorage.svelte') then page}
                                <page.default/>
                            {:catch}
                                <p>{DBState.db.language === 'ko' ? '인터넷을 확인한 후 다시 열어 주세요.' : 'Check your connection and try again.'}</p>
                            {/await}
                        {:else if $SettingsMenuIndex === 0}
                            <MigrationSettings />
                        {:else if $SettingsMenuIndex === 1}
                            <BotSettings />
                        {:else if $SettingsMenuIndex === 2}
                            <OtherBotSettings />
                        {:else if $SettingsMenuIndex === 3}
                            <DisplaySettings />
                        {:else if $SettingsMenuIndex === 7}
                            <NotificationSoundSettings />
                        {:else if $SettingsMenuIndex === 4}
                            <PluginSettings />
                        {:else if $SettingsMenuIndex === 5}
                            <FilesSettings />
                        {:else if $SettingsMenuIndex === 6}
                            <AdvancedSettings />
                        {:else if $SettingsMenuIndex === 8}
                            <GlobalLoreBookSettings bind:openLoreList />
                        {:else if $SettingsMenuIndex === 9}
                            <GlobalRegex/>
                        {:else if $SettingsMenuIndex === 10}
                            <LanguageSettings/>
                        {:else if $SettingsMenuIndex === 11}
                            <AccessibilitySettings/>
                        {:else if $SettingsMenuIndex === 12}
                            <PersonaSettings/>
                        {:else if $SettingsMenuIndex === 24}
                            <MemorySettings/>
                        {:else if $SettingsMenuIndex === 26}
                            <PostMemorySettingsPage/>
                        {:else if $SettingsMenuIndex === 27}
                            <IllustrationSettingsPage/>
                        {:else if $SettingsMenuIndex === 25}
                            <SetupBundleSettings/>
                        {:else if $SettingsMenuIndex === 14}
                            <ModuleSettings/>
                        {:else if $SettingsMenuIndex === 13}
                            <PromptSettings onGoBack={() => {
                                $SettingsMenuIndex = 1
                            }}/>
                        {:else if $SettingsMenuIndex === 15}
                            <HotkeySettings/>
                        {:else if $SettingsMenuIndex === 16}
                            <ModelPresetSettings/>
                        {:else if $SettingsMenuIndex === 17}
                            <PromptPresetSettings/>
                        {:else if $SettingsMenuIndex === 23}
                            <InlayImageGallery/>
                        {:else if $SettingsMenuIndex === 21}
                            <RemoteAccessSettings/>
                        {:else if $SettingsMenuIndex === 30 || ($SettingsMenuIndex === 32 && phone)}
                            <ConnectionSettings legacyPhone={$SettingsMenuIndex === 32}/>
                        {:else if $SettingsMenuIndex === 31 && appShellAvailable}
                            <AppShellSettings/>
                        {:else if $SettingsMenuIndex === 22}
                            <SystemSettings/>
                        {:else if $SettingsMenuIndex === 99 && devPanelEnabled}
                            <DevPanel/>
                        {/if}
                    </div>
            </div>
            {/key}
            {#if !$MobileGUI}
                <button class="absolute top-2 right-2 hover:text-primary text-textcolor" onclick={() => {
                    if(window.innerWidth >= 700){
                        settingsOpen.set(false)
                    }
                    else{
                        $SettingsMenuIndex = -1
                    }
                }}>
                    <CircleXIcon size={DBState.db.settingsCloseButtonSize} />
                </button>
            {/if}
        {/if}
    </div>
</div>
{#if openLoreList}
    <Lorepreset close={() => {openLoreList = false}} />
{/if}
<SettingsSearch bind:open={searchOpen} />
<style>
    .setting-bg{
        background: linear-gradient(to right, var(--risu-theme-darkbg) 50%, var(--risu-theme-bgcolor) 50%);

    }
    /* The desktop sidebar is fixed-width, so a long menu name (plugins can
       register any label) has to wrap inside it instead of widening the
       column and squeezing the settings pane. */
    .rs-setting-cont-3 button{
        text-align: left;
    }
    .rs-setting-cont-3 span{
        overflow-wrap: anywhere;
    }
    .rs-setting-cont-3 :global(svg),
    .rs-setting-cont-3 :global(img){
        flex-shrink: 0;
    }
</style>
