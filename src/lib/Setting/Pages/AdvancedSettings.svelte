<script lang="ts">
    import {
        advancedPromptLorebookItems,
        advancedPromptTextItems,
        advancedPromptResponseItems,
        advancedPromptToolItems,
        advancedRequestItems,
        advancedAssetItems,
        advancedDevVisibilityItems,
        advancedDevToolItems,
        advancedExperimentalItems,
        advancedUnrecommendedItems,
    } from "src/ts/setting/advancedSettingsData";
    import SettingRenderer from "../SettingRenderer.svelte";
    import SettingPage from "src/lib/UI/GUI/SettingPage.svelte";
    import SettingTabs from "src/lib/UI/GUI/SettingTabs.svelte";
    import ShAlert from "src/lib/UI/GUI/ShAlert.svelte";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import { TriangleAlertIcon, FlaskConicalIcon, LockIcon, XIcon } from "@lucide/svelte";
    import { language } from "src/lang";
    import { AdvancedSubmenuIndex, DBState } from "src/ts/stores.svelte";
    import { devDebugMode, enableDevDebugModeWithPassword, setDevDebugMode } from "src/ts/devDebugMode.svelte";
    import { notifyError, notifyInfo, notifySuccess } from "src/ts/alert";

    let showDevPasswordModal = $state(false);
    let devPasswordInput = $state('');
    let devPasswordError = $state('');
    let devPasswordInputEl: HTMLInputElement | null = $state(null);

    function handleDevDebugToggle() {
        if (devDebugMode.enabled) {
            setDevDebugMode(false);
            notifyInfo(language.devDebugMode.disabledToast);
            return;
        }
        devPasswordInput = '';
        devPasswordError = '';
        showDevPasswordModal = true;
        setTimeout(() => devPasswordInputEl?.focus(), 0);
    }

    function submitDevPassword() {
        if (enableDevDebugModeWithPassword(devPasswordInput)) {
            showDevPasswordModal = false;
            devPasswordInput = '';
            devPasswordError = '';
            notifySuccess(language.devDebugMode.enabledToast);
        } else {
            devPasswordError = language.devDebugMode.wrongPassword;
            notifyError(language.devDebugMode.wrongPassword);
        }
    }

    function closeDevPasswordModal() {
        showDevPasswordModal = false;
        devPasswordInput = '';
        devPasswordError = '';
    }
</script>

<SettingPage title={language.advancedSettings}>
<ShAlert variant="warning" className="mb-4">
    {#snippet icon()}<TriangleAlertIcon />{/snippet}
    {language.advancedSettingsWarn}
</ShAlert>
<SettingTabs
    tabs={[
        { label: language.advTabPrompt, value: 0 },
        { label: language.advTabRequest, value: 1 },
        { label: language.advTabAssets, value: 2 },
        { label: language.advTabDev, value: 3 },
    ]}
    bind:selected={$AdvancedSubmenuIndex}
/>

{#if $AdvancedSubmenuIndex === 0}
    <h3 class="text-base font-bold mt-2 mb-1">{language.loreBook}</h3>
    <SettingRenderer items={advancedPromptLorebookItems} layout="row" />

    <h3 class="text-base font-bold mt-8 mb-1">{language.prompt}</h3>
    <SettingRenderer items={advancedPromptTextItems} layout="row" />

    <h3 class="text-base font-bold mt-8 mb-1">{language.advSectionResponse}</h3>
    <SettingRenderer items={advancedPromptResponseItems} layout="row" />

    <h3 class="text-base font-bold mt-8 mb-1">{language.tools}</h3>
    <SettingRenderer items={advancedPromptToolItems} layout="row" />
{:else if $AdvancedSubmenuIndex === 1}
    <SettingRenderer items={advancedRequestItems} layout="row" />
{:else if $AdvancedSubmenuIndex === 2}
    <SettingRenderer items={advancedAssetItems} layout="row" />
{:else if $AdvancedSubmenuIndex === 3}
    <SettingRenderer items={advancedDevVisibilityItems} layout="row" />

    <h3 class="text-base font-bold mt-8 mb-1">{language.advSectionDevTools}</h3>
    <SettingRenderer items={advancedDevToolItems} layout="row" />

    <h3 class="text-base font-bold mt-8 mb-1">{language.advSectionExperimental}</h3>
    <SettingRenderer items={advancedExperimentalItems} layout="row" />

    {#if DBState.db.showUnrecommended}
        <h3 class="text-base font-bold mt-8 mb-1">{language.unrecommended}</h3>
        <SettingRenderer items={advancedUnrecommendedItems} layout="row" />
    {/if}
{/if}

<div class="mt-10 pt-5 border-t border-darkborderc">
    <div class="flex items-center justify-between gap-4 rounded-xl border p-4 transition-colors {devDebugMode.enabled ? 'border-primary/60 bg-primary/10' : 'border-darkborderc bg-darkbg/50'}">
        <div class="flex items-start gap-3 min-w-0">
            <FlaskConicalIcon size={20} class="shrink-0 mt-0.5 {devDebugMode.enabled ? 'text-primary' : 'text-textcolor2'}" />
            <div class="flex flex-col min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                    <span class="font-semibold text-sm text-textcolor">{language.devDebugMode.title}</span>
                    {#if devDebugMode.enabled}
                        <span class="text-[11px] font-medium px-2 py-0.5 rounded-full bg-primary/20 text-primary">{language.devDebugMode.activeBadge}</span>
                    {/if}
                </div>
                <span class="text-xs text-textcolor2 mt-1 leading-relaxed">{language.devDebugMode.desc}</span>
            </div>
        </div>
        <button
            type="button"
            role="switch"
            aria-checked={devDebugMode.enabled}
            aria-label={language.devDebugMode.title}
            onclick={handleDevDebugToggle}
            class="relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer {devDebugMode.enabled ? 'bg-primary border-primary' : 'bg-darkbutton border-darkborderc'}"
        >
            <span
                class="inline-block h-4 w-4 rounded-full bg-white shadow transition-transform {devDebugMode.enabled ? 'translate-x-5.5' : 'translate-x-1'}"
            ></span>
        </button>
    </div>
</div>

{#if showDevPasswordModal}
    <div
        class="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        role="presentation"
        onclick={(e) => { if (e.target === e.currentTarget) closeDevPasswordModal(); }}
        onkeydown={(e) => { if (e.key === 'Escape') closeDevPasswordModal(); }}
    >
        <div class="bg-darkbg border border-darkborderc rounded-xl w-full max-w-sm shadow-2xl overflow-hidden">
            <div class="flex items-center justify-between px-4 py-3 border-b border-darkborderc">
                <span class="flex items-center gap-2 font-semibold text-sm text-textcolor">
                    <LockIcon size={16} class="text-primary" />
                    <span>{language.devDebugMode.passwordTitle}</span>
                </span>
                <button type="button" class="text-textcolor2 hover:text-textcolor" onclick={closeDevPasswordModal} aria-label="Close">
                    <XIcon size={16} />
                </button>
            </div>
            <form class="p-4 flex flex-col gap-3" onsubmit={(e) => { e.preventDefault(); submitDevPassword(); }}>
                <p class="text-xs text-textcolor2">{language.devDebugMode.passwordPrompt}</p>
                <input
                    bind:this={devPasswordInputEl}
                    bind:value={devPasswordInput}
                    type="password"
                    autocomplete="off"
                    placeholder={language.devDebugMode.passwordPlaceholder}
                    class="w-full rounded-lg border border-darkborderc bg-bgcolor px-3 py-2 text-sm text-textcolor outline-none focus:border-primary"
                />
                {#if devPasswordError}
                    <span class="text-xs text-draculared">{devPasswordError}</span>
                {/if}
                <div class="flex justify-end gap-2 pt-1">
                    <ShButton size="sm" variant="outline" onclick={closeDevPasswordModal}>{language.cancel}</ShButton>
                    <ShButton size="sm" type="submit">{language.devDebugMode.confirm}</ShButton>
                </div>
            </form>
        </div>
    </div>
{/if}
</SettingPage>
