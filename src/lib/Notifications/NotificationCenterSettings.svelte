<script lang="ts">
    // Notification center settings (Settings > Sound & notifications).
    // Device-local, like the list itself.
    import { language } from 'src/lang'
    import ShSwitch from 'src/lib/UI/GUI/ShSwitch.svelte'
    import SoundGroup from 'src/lib/Setting/Pages/Sound/SoundGroup.svelte'
    import SoundRow from 'src/lib/Setting/Pages/Sound/SoundRow.svelte'
    import SegmentedControl from 'src/lib/UI/GUI/SegmentedControl.svelte'
    import { notificationState, saveNotificationSettings, setKindSetting } from 'src/ts/notifications/center.svelte'
    import { TOAST_SECONDS_MAX, TOAST_SECONDS_MIN, NOTIFICATION_KINDS, type NotificationKind } from 'src/ts/notifications/model'

    const t = language.notifications
    const kindLabel: Record<NotificationKind, string> = { generation: t.kindGeneration, sync: t.kindSync, system: t.kindSystem }

    let detail = $state(notificationState.settings.generationDetail)
    $effect(() => {
        if (detail !== notificationState.settings.generationDetail) saveNotificationSettings({ generationDetail: detail })
    })
</script>

<SoundGroup title={t.settingsTitle}>
    <p class="text-xs text-textcolor2 mb-2">{t.settingsDesc}</p>

    <div class="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 gap-y-2 py-2 text-sm">
        <span aria-hidden="true" class="text-xs text-textcolor2"></span>
        <span aria-hidden="true" class="text-xs text-textcolor2 text-center">{t.settingRecord}</span>
        <span aria-hidden="true" class="text-xs text-textcolor2 text-center">{t.settingToast}</span>
        {#each NOTIFICATION_KINDS as kind (kind)}
            <span class="text-textcolor">{kindLabel[kind]}</span>
            <label class="flex justify-center" title={`${kindLabel[kind]}: ${t.settingRecord}`}>
                <span class="sr-only">{kindLabel[kind]}: {t.settingRecord}</span>
                <ShSwitch checked={notificationState.settings.kinds[kind].record} onCheckedChange={(v) => setKindSetting(kind, 'record', v)} />
            </label>
            <label class="flex justify-center" title={`${kindLabel[kind]}: ${t.settingToast}`}>
                <span class="sr-only">{kindLabel[kind]}: {t.settingToast}</span>
                <ShSwitch checked={notificationState.settings.kinds[kind].toast} onCheckedChange={(v) => setKindSetting(kind, 'toast', v)} />
            </label>
        {/each}
    </div>

    <SoundRow label={t.toastSeconds}>
        <input type="number" class="w-20 rounded-md border border-darkborderc bg-transparent px-2 py-1 text-sm text-textcolor"
            min={TOAST_SECONDS_MIN} max={TOAST_SECONDS_MAX} aria-label={t.toastSeconds}
            value={notificationState.settings.toastSeconds}
            onchange={(e) => saveNotificationSettings({ toastSeconds: Number((e.currentTarget as HTMLInputElement).value) })} />
    </SoundRow>

    <SoundRow label={t.generationCard} description={t.generationCardDesc}>
        <label>
            <span class="sr-only">{t.generationCard}</span>
            <ShSwitch checked={notificationState.settings.generationCard} onCheckedChange={(v) => saveNotificationSettings({ generationCard: v })} />
        </label>
    </SoundRow>
    <SoundRow label={t.generationDetail} dimmed={!notificationState.settings.generationCard}>
        <SegmentedControl bind:value={detail} size="sm" options={[{ value: 'brief', label: t.detailBrief }, { value: 'detailed', label: t.detailDetailed }]} />
    </SoundRow>
    <p class="text-xs text-textcolor2 mt-1">{t.osRelation}</p>
</SoundGroup>
