<script lang="ts">
    import { language } from "src/lang";
    import { DBState } from "src/ts/stores.svelte";
    import SettingPage from "src/lib/UI/GUI/SettingPage.svelte";
    import ShToggle from "src/lib/UI/GUI/ShToggle.svelte";
    import SelectInput from "src/lib/UI/GUI/SelectInput.svelte";
    import OptionInput from "src/lib/UI/GUI/OptionInput.svelte";
    import { MULTI_FINGER_TAP_ACTIONS } from "src/ts/hotkey";
    import { MediaQuery } from "svelte/reactivity";

    // Keyboard list only on wide screens; reactive so a resize/rotation updates it.
    const wide768 = new MediaQuery('(min-width: 768px)')

    const TAP_FINGERS = ['2', '3', '4'] as const
    const tapText = language.multiFingerTap
    const tapLabel = (action: string) => action === 'continue' ? language.continueResponse : (language.hotkeyDesc[action] ?? action)

    function setTapAction(fingers: '2' | '3' | '4', action: string) {
        const next = { ...(DBState.db.multiFingerTapActions ?? {}) }
        if (action) next[fingers] = action
        else delete next[fingers]
        DBState.db.multiFingerTapActions = next
    }
</script>

<SettingPage title={language.hotkey}>
<!-- Touch shortcuts sit outside the screen-size guard below: they are for phones. -->
<div class="flex flex-col gap-2 mb-6" data-testid="multi-finger-tap-settings">
    <span class="text-sm text-textcolor font-semibold">{tapText.title}</span>
    <span class="text-xs text-textcolor2">{tapText.desc}</span>
    {#each TAP_FINGERS as fingers (fingers)}
        <div class="flex items-center justify-between gap-3 py-1">
            <span class="text-sm text-textcolor">{tapText.fingers(Number(fingers))}</span>
            <SelectInput className="w-48" size="sm" value={DBState.db.multiFingerTapActions?.[fingers] ?? ''}
                onchange={(e) => setTapAction(fingers, e.currentTarget.value)}>
                <OptionInput value="">{tapText.none}</OptionInput>
                {#each MULTI_FINGER_TAP_ACTIONS as action (action)}
                    <OptionInput value={action}>{tapLabel(action)}</OptionInput>
                {/each}
            </SelectInput>
        </div>
    {/each}
</div>

<!-- Narrow screens: keyboard shortcuts are meaningless there, so only the
     touch section above is shown (no "screen too small" notice). -->
{#if wide768.current}

    <!-- Row per action: label left, modifier toggles + key capture right. -->
    <div class="flex flex-col [&>*:first-child]:border-t-0">
        {#each DBState.db.hotkeys as hotkey}
            {#if language.hotkeyDesc[hotkey.action]}
                <div class="flex items-center justify-between gap-3 py-2 border-t border-darkborderc">
                    <span class="text-sm text-textcolor min-w-0">{language.hotkeyDesc[hotkey.action]}</span>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <ShToggle size="sm" pressed={!!hotkey.ctrl} onPressedChange={() => { hotkey.ctrl = !hotkey.ctrl; }}>Ctrl</ShToggle>
                        <ShToggle size="sm" pressed={!!hotkey.shift} onPressedChange={() => { hotkey.shift = !hotkey.shift; }}>Shift</ShToggle>
                        <ShToggle size="sm" pressed={!!hotkey.alt} onPressedChange={() => { hotkey.alt = !hotkey.alt; }}>Alt</ShToggle>
                        <input
                            value={hotkey.key === ' ' ? "SPACE" : hotkey.key?.toLocaleUpperCase()}
                            aria-label={`${language.hotkeyDesc[hotkey.action]} key`}
                            class="h-8 w-20 rounded-md border border-darkborderc bg-transparent text-center text-sm text-textcolor outline-none focus-visible:border-borderc focus-visible:ring-2 focus-visible:ring-borderc/50"
                            onkeydown={(e) => {
                                e.preventDefault();
                                hotkey.key = e.key;
                            }}
                        >
                    </div>
                </div>
            {/if}
        {/each}
    </div>
{/if}
</SettingPage>