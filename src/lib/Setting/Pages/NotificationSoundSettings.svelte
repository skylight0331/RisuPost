<script lang="ts">
    import { language } from 'src/lang';
    import SettingPage from 'src/lib/UI/GUI/SettingPage.svelte';
    import { DBState } from 'src/ts/stores.svelte';
    import { mobileShell } from 'src/ts/native/mobileWork';
    import NotificationToggle from './Display/NotificationToggle.svelte';
    import SoundGroup from './Sound/SoundGroup.svelte';
    import SoundSetting from './Sound/SoundSetting.svelte';
    import NotificationCenterSettings from 'src/lib/Notifications/NotificationCenterSettings.svelte';
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte';
    import { onMount } from 'svelte';
    import {
        getWebPushStatus,
        isWebPushSupported,
        sendTestWebPush,
        subscribeWebPush,
        unsubscribeWebPush,
    } from 'src/ts/notifications/webPush';
    import { notifyError, notifySuccess } from 'src/ts/alert';

    const isKo = $derived(DBState.db.language === 'ko');
    let pushSupported = $state(false);
    let pushSubscribed = $state(false);
    let pushBusy = $state(false);
    let pushError = $state('');

    async function refreshWebPush() {
        const st = await getWebPushStatus();
        pushSupported = st.supported;
        pushSubscribed = st.subscribed;
    }

    async function toggleWebPush() {
        if (pushBusy) return;
        pushBusy = true;
        pushError = '';
        try {
            const res = pushSubscribed ? await unsubscribeWebPush() : await subscribeWebPush();
            if (!res.ok) {
                pushError = res.error ?? 'Web Push 오류';
                notifyError(pushError);
            } else {
                notifySuccess(
                    pushSubscribed
                        ? (isKo ? 'Web Push 백그라운드 알림을 해제했습니다.' : 'Web Push unsubscribed.')
                        : (isKo ? 'Web Push 백그라운드 알림을 켰습니다!' : 'Web Push enabled!'),
                );
            }
            await refreshWebPush();
        } finally {
            pushBusy = false;
        }
    }

    async function testWebPush() {
        if (pushBusy) return;
        pushBusy = true;
        pushError = '';
        try {
            const res = await sendTestWebPush();
            if (!res.ok) {
                pushError = res.error ?? '테스트 발송 실패';
                notifyError(pushError);
            } else {
                notifySuccess(isKo ? `테스트 푸시 발송 완료 (${res.sent ?? 0}대)` : `Test push sent (${res.sent ?? 0})`);
            }
        } finally {
            pushBusy = false;
        }
    }

    onMount(() => {
        if (isWebPushSupported()) void refreshWebPush();
    });
</script>

<SettingPage title={language.soundAndNotification}>
    <SoundGroup title={mobileShell() ? (DBState.db.language === 'ko' ? '휴대폰 알림' : 'Phone notifications') : language.groupBrowserNotification}>
        <NotificationToggle />
        {#if pushSupported}
            <div class="mt-3 pt-3 border-t border-darkborderc/50 flex flex-col gap-2 text-xs">
                <div class="flex items-center justify-between gap-3 flex-wrap">
                    <div class="flex flex-col gap-0.5">
                        <span class="text-sm font-medium text-textcolor">
                            {isKo ? 'Web Push 백그라운드 알림 (iOS Safari PWA · 브라우저)' : 'Web Push Background Alerts (iOS Safari PWA · Browser)'}
                        </span>
                        <span class="text-textcolor2">
                            {isKo
                                ? '브라우저 탭을 닫거나 iPhone 화면이 꺼져 있어도 서버에서 답변 완료 푸시 알림을 직접 보냅니다. (iOS는 Safari → 홈 화면에 추가 후 사용 가능)'
                                : 'Receive OS push alerts from your RisuPost server even when the tab is closed or your iPhone screen is off.'}
                        </span>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <ShButton size="sm" variant={pushSubscribed ? 'outline' : 'primary'} disabled={pushBusy} onclick={toggleWebPush}>
                            {pushSubscribed ? (isKo ? '푸시 알림 끄기' : 'Disable Push') : (isKo ? '이 기기에서 켜기' : 'Enable on this device')}
                        </ShButton>
                        {#if pushSubscribed}
                            <ShButton size="sm" variant="outline" disabled={pushBusy} onclick={testWebPush}>
                                {isKo ? '테스트 보내기' : 'Send Test'}
                            </ShButton>
                        {/if}
                    </div>
                </div>
                {#if pushError}
                    <div class="text-red-400">{pushError}</div>
                {/if}
            </div>
        {/if}
    </SoundGroup>

    <NotificationCenterSettings />

    <SoundGroup title={language.groupMessageNotification}>
        <SoundSetting
            description={language.descMessageSound}
            bind:enabled={DBState.db.playMessage}
            bind:sound={DBState.db.messageSound}
            bind:volume={DBState.db.messageSoundVolume}
        />
    </SoundGroup>

    <SoundGroup title={language.groupTranslateNotification}>
        <SoundSetting
            description={language.descTranslateSound}
            bind:enabled={DBState.db.playMessageOnTranslateEnd}
            bind:sound={DBState.db.translateSound}
            bind:volume={DBState.db.translateSoundVolume}
        />
    </SoundGroup>
</SettingPage>
