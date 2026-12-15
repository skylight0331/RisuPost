<script lang="ts">
    import { language } from 'src/lang'
    import { notifyError } from 'src/ts/alert'
    import { DBState } from 'src/ts/stores.svelte'
    import ShSwitch from 'src/lib/UI/GUI/ShSwitch.svelte'
    import SoundRow from '../Sound/SoundRow.svelte'
    import { appShellKind } from 'src/ts/native/shell'
    import { askReplyPermission, replyAlerts } from 'src/ts/native/replyNotifications'

    const shell = appShellKind()
    const mobile = shell === 'android' || shell === 'ios'
    const ko = $derived(DBState.db.language === 'ko')
    const enabled = $derived(replyAlerts(DBState.db, mobile))

    async function onToggle(check: boolean) {
        DBState.db.notification = check
        if (!check) return
        if (shell) {
            if (mobile) askReplyPermission(true)
            return
        }
        try {
            if (typeof Notification !== 'undefined' && await Notification.requestPermission() === 'granted') return
        } catch { /* notification permission unavailable */ }
        notifyError(language.permissionDenied)
        DBState.db.notification = false
    }
</script>

<SoundRow label={mobile ? (ko ? '백그라운드 답변 알림' : 'Background reply alerts') : language.notificationEnable}
    description={mobile ? (ko ? '앱을 내렸을 때 답변 완료를 알려줘요. 소리는 기기의 알림·집중 모드 설정을 따릅니다.'
        : 'Get a chime when a reply finishes in the background. System sound and Focus settings apply.') : language.descBrowserNotification}>
    <ShSwitch checked={enabled} onCheckedChange={onToggle} />
</SoundRow>
{#if mobile && enabled}
    <SoundRow label={ko ? '생성 진행 상황' : 'Reply progress'}
        description={ko ? '생성 단계와 실제 수신량을 표시합니다. 한 번에 도착하는 답변은 대기 단계만 보일 수 있어요.' :
            'Show the phase and amount received. Some providers send the whole reply at once.'}>
        <ShSwitch checked={DBState.db.replyProgress !== false} onCheckedChange={v => DBState.db.replyProgress = v} />
    </SoundRow>
    <SoundRow label={ko ? '완료 알림 미리보기' : 'Preview finished replies'}
        description={ko ? '켜면 잠금 화면에 캐릭터 이름과 답변 일부가 표시될 수 있어요.' : 'May show character names and part of the reply on the lock screen.'}>
        <ShSwitch checked={!!DBState.db.replyPreview} onCheckedChange={v => DBState.db.replyPreview = v} />
    </SoundRow>
    {#if shell === 'ios'}
        <p class="text-xs text-textcolor2">{ko ? 'iOS가 앱을 일시 정지하면 진행 알림도 멈춰요. 긴 요청은 앱을 다시 열고 확인하세요.' :
            'iOS can suspend the app and its progress updates. Reopen it to check long requests.'}</p>
    {/if}
{/if}
