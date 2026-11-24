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
    import { setUiMode, uiMode } from "src/lib/NewUI/uiMode.svelte";
    import { plainDisplayState, setPlainDisplay } from "src/ts/gui/plainDisplay.svelte";

</script>

<SettingPage title={language.display}>
<!-- New RisuPost UI switch (per device; see src/lib/NewUI) -->
<div class="flex flex-col gap-1 mb-4 pb-4 border-b border-darkborderc">
    <CheckInput check={uiMode.current === 'new'} name={language.newUi.tryNewUi} onChange={(v) => setUiMode(v ? 'new' : 'classic')} />
    <span class="text-xs text-textcolor2">{language.newUi.tryNewUiDesc}</span>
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
