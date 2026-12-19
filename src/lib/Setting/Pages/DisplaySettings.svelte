<script lang="ts">
    import { language } from "src/lang";
    import SettingPage from "src/lib/UI/GUI/SettingPage.svelte";
    import SettingTabs from "src/lib/UI/GUI/SettingTabs.svelte";
    import PresetHeader from "src/lib/UI/GUI/PresetHeader.svelte";
    import SettingRenderer from "../SettingRenderer.svelte";
    import { DBState, openThemePresetList, DisplaySubmenuIndex } from "src/ts/stores.svelte";
    import {
        displayOtherHomeItems,
        displayOtherChatItems,
        displayOtherBubbleItems,
        displayOtherQuoteItems,
        displayOtherAdvancedItems,
        displaySizeSettingsItems,
        displayThemeSettingsItems,
    } from "src/ts/setting/displaySettingsData.svelte";
    import CheckInput from "src/lib/UI/GUI/CheckInput.svelte";
    import SliderInput from "src/lib/UI/GUI/SliderInput.svelte";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import { setUiMode, uiMode } from "src/lib/NewUI/uiMode.svelte";
    import { realmMode, setRealmEnabled } from "src/lib/NewUI/realmMode.svelte";
    import { UI_SCALE_MAX, UI_SCALE_MIN, UI_SCALE_PRESETS, UI_SCALE_STEP, setUiScale, uiScale } from "src/ts/gui/uiScale.svelte";
    import { plainDisplayState, setPlainDisplay } from "src/ts/gui/plainDisplay.svelte";
    import { keepAwakeState, setKeepAwake } from "src/ts/native/keepAwake.svelte";
    import { lowSpecState, setLowSpecMode } from "src/ts/gui/lowSpec.svelte";
    import { telemetryState, setTelemetryEnabled } from "src/ts/telemetry.svelte";
    import SegmentedControl from "src/lib/UI/GUI/SegmentedControl.svelte";
    import { notificationState, saveNotificationSettings } from "src/ts/notifications/center.svelte";

    let genDetail = $state(notificationState.settings.generationDetail);
    $effect(() => {
        if (genDetail !== notificationState.settings.generationDetail) {
            saveNotificationSettings({ generationDetail: genDetail });
        }
    });

</script>

<SettingPage title={language.display}>
<!-- Per-device display controls (UI mode, UI scale, RisuRegion tab) -->
<div class="flex flex-col gap-3 mb-4 pb-4 border-b border-darkborderc">
    <div class="flex flex-col gap-1">
        <CheckInput check={uiMode.current === 'new'} name={language.newUi.tryNewUi} onChange={(v) => setUiMode(v ? 'new' : 'classic')} />
        <span class="text-xs text-textcolor2">{language.newUi.tryNewUiDesc}</span>
    </div>
    <div class="flex flex-col gap-1.5 pt-2 border-t border-darkborderc/60">
        <div class="flex items-center justify-between gap-2">
            <span class="text-sm font-medium text-textcolor">{language.newUi.uiScale}</span>
            <span class="text-xs font-mono text-textcolor2">{uiScale.current}%</span>
        </div>
        <span class="text-xs text-textcolor2">{language.newUi.uiScaleDesc}</span>
        <SliderInput
            min={UI_SCALE_MIN}
            max={UI_SCALE_MAX}
            step={UI_SCALE_STEP}
            bind:value={() => uiScale.current, (v) => setUiScale(Number(v))}
            customText={`${uiScale.current}%`}
        />
        <div class="flex flex-wrap gap-1.5 mt-1">
            {#each UI_SCALE_PRESETS as pct}
                <ShButton
                    size="sm"
                    variant={uiScale.current === pct ? 'primary' : 'outline'}
                    onclick={() => setUiScale(pct)}
                >
                    {pct}%
                </ShButton>
            {/each}
        </div>
    </div>
    <div class="flex flex-col gap-2 pt-2 border-t border-darkborderc/60">
        <div class="flex flex-col gap-1">
            <CheckInput check={realmMode.enabled} name={language.newUi.showRealm} onChange={(v) => setRealmEnabled(v)} />
            <span class="text-xs text-textcolor2">{language.newUi.showRealmDesc}</span>
        </div>
        <div class="flex flex-col gap-1 pl-2 border-l-2 border-darkborderc/60">
            <a
                href="https://skylight0331.github.io/RisuPost/risuregion/"
                target="_blank"
                rel="noreferrer"
                class="text-xs text-blue-400 hover:underline w-fit"
            >
                https://skylight0331.github.io/RisuPost/risuregion/ ↗
            </a>
        </div>
    </div>
    <div class="flex flex-col gap-2 pt-2 border-t border-darkborderc/60">
        <div class="flex flex-col gap-1">
            <CheckInput
                check={notificationState.settings.generationCard}
                name={language.notifications.generationCard}
                onChange={(v) => saveNotificationSettings({ generationCard: v })}
            />
            <span class="text-xs text-textcolor2">{language.notifications.generationCardDesc}</span>
        </div>
        {#if notificationState.settings.generationCard}
            <div class="flex items-center justify-between gap-2 pt-1">
                <span class="text-xs text-textcolor2">{language.notifications.generationDetail}</span>
                <SegmentedControl
                    bind:value={genDetail}
                    size="sm"
                    options={[
                        { value: 'brief', label: language.notifications.detailBrief },
                        { value: 'detailed', label: language.notifications.detailDetailed },
                    ]}
                />
            </div>
        {/if}
    </div>
    <div class="flex flex-col gap-2 pt-2 border-t border-darkborderc/60">
        <div class="flex flex-col gap-1">
            <CheckInput
                check={keepAwakeState.on}
                name={language.newUi.keepAwake}
                onChange={(v) => setKeepAwake(v)}
            />
            <span class="text-xs text-textcolor2">{language.newUi.keepAwakeDesc}</span>
        </div>
        <div class="flex flex-col gap-1 pt-1">
            <div class="flex items-center gap-2 flex-wrap">
                <CheckInput
                    check={lowSpecState.on}
                    name={language.newUi.lowSpecMode}
                    onChange={(v) => setLowSpecMode(v)}
                />
                {#if lowSpecState.autoDetected && lowSpecState.on}
                    <span class="text-[11px] px-2 py-0.5 rounded-full bg-primary/15 text-link font-medium">
                        {language.newUi.lowSpecAutoBadge}
                    </span>
                {/if}
            </div>
            <span class="text-xs text-textcolor2">{language.newUi.lowSpecModeDesc}</span>
        </div>
        <div class="flex flex-col gap-1 pt-1">
            <CheckInput
                check={telemetryState.enabled}
                name={language.newUi.activeTelemetry}
                onChange={(v) => setTelemetryEnabled(v)}
            />
            <span class="text-xs text-textcolor2">{language.newUi.activeTelemetryDesc}</span>
        </div>
    </div>
</div>
<PresetHeader
    label={language.currentThemePreset}
    activeName={DBState.db.themePresets?.[DBState.db.themePresetsId]?.name ?? 'Default'}
    onManage={() => openThemePresetList.set(true)}
/>
<SettingTabs
    tabs={[
        { label: language.theme, value: 0 },
        { label: language.sizeAndSpeed, value: 1 },
        { label: language.others, value: 2 },
    ]}
    bind:selected={$DisplaySubmenuIndex}
/>

{#if $DisplaySubmenuIndex === 0}
    <!-- Per-device: skip desktop custom screen (src/ts/gui/plainDisplay.svelte.ts) -->
    <div class="flex flex-col gap-1 mt-2">
        <CheckInput check={plainDisplayState.on} name={language.plainDisplay.label} onChange={(v) => setPlainDisplay(v)} />
        <span class="text-xs text-textcolor2">{language.plainDisplay.desc}</span>
    </div>
    <SettingRenderer items={displayThemeSettingsItems} layout="row" />
{:else if $DisplaySubmenuIndex === 1}
    <SettingRenderer items={displaySizeSettingsItems} layout="row" />
{:else if $DisplaySubmenuIndex === 2}
    <h3 class="text-base font-bold mt-2 mb-1">{language.sectionHomeList}</h3>
    <SettingRenderer items={displayOtherHomeItems} layout="row" />

    <h3 class="text-base font-bold mt-8 mb-1">{language.sectionChatView}</h3>
    <SettingRenderer items={displayOtherChatItems} layout="row" />

    <h3 class="text-base font-bold mt-8 mb-1">{language.sectionBubble}</h3>
    <SettingRenderer items={displayOtherBubbleItems} layout="row" />

    <h3 class="text-base font-bold mt-8 mb-1">{language.sectionQuotes}</h3>
    <SettingRenderer items={displayOtherQuoteItems} layout="row" />

    <h3 class="text-base font-bold mt-8 mb-1">{language.sectionAdvanced}</h3>
    <SettingRenderer items={displayOtherAdvancedItems} layout="row" />
{/if}
</SettingPage>
