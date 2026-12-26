<script lang="ts">
    import { onMount } from 'svelte'
    import { SmartphoneIcon, ArrowLeftRightIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { DBState } from 'src/ts/stores.svelte'
    import { appShellKind } from 'src/ts/native/shell'
    import { deviceSyncState, refreshDeviceSync, syncApi, stopDeviceSyncPolling, webSession } from 'src/ts/sync/deviceSyncStatus.svelte'
    import { preferredConnection, rememberConnection, phoneEndpoint, inPhoneWindow, type ConnectionMode } from 'src/ts/sync/connectionMode'
    import { alertConfirm, notifyError } from 'src/ts/alert'
    import SettingPage from 'src/lib/UI/GUI/SettingPage.svelte'
    import ActiveDevice from 'src/lib/UI/ActiveDevice.svelte'
    import DeviceSyncSettings from './DeviceSyncSettings.svelte'
    import BrowserServer from './BrowserServer.svelte'
    import PhoneConnection from './PhoneConnection.svelte'
    import ConnectionWizard from './ConnectionWizard.svelte'

    let { legacyPhone = false }: { legacyPhone?: boolean } = $props()
    const shell = appShellKind()
    const mobile = shell === 'android' || shell === 'ios'
    const remote = !shell && phoneEndpoint(location.origin) === location.origin + '/'
    const phoneWindow = inPhoneWindow()
    const ko = $derived(DBState.db.language === 'ko')
    const text = $derived(language.deviceSync)
    const status = $derived(deviceSyncState.status)
    const hasPair = $derived(!!(status?.peers?.length || status?.inboundDevices || status?.inbound?.length))
    let mode = $state<ConnectionMode | null>(null)
    let busy = $state(false)
    onMount(() => {
        const choose = () => { mode ??= legacyPhone || phoneWindow ? 'phone' : preferredConnection(deviceSyncState.status) }
        if (status) choose()
        else void refreshDeviceSync().finally(choose)
    })
    function choose(next: ConnectionMode) {
        mode = next
        rememberConnection(next)
    }
    async function logout() {
        if (busy || !webSession.personal) return
        const { screenRest } = await import('src/ts/sync/screenRest.svelte')
        if (!await alertConfirm(screenRest.browsing ? text.discardPreview :
            (ko ? '현재 브라우저에서 로그아웃할까요?' : 'Sign out of this browser?'))) return
        busy = true
        try {
            const { checkpointScreen, stopScreenPresence } = await import('src/ts/sync/screenPresence.svelte')
            if (!await checkpointScreen()) { notifyError(text.handoffUnsaved); return }
            const { suppressUnloadPrompt } = await import('src/preload')
            const { NodeStorage } = await import('src/ts/storage/nodeStorage')
            const response = await fetch('/web/logout', {
                method: 'POST', cache: 'no-store', headers: { 'x-session-id': NodeStorage.currentSessionId() },
            })
            if (!response.ok || !response.redirected) throw Error()
            stopScreenPresence()
            stopDeviceSyncPolling()
            suppressUnloadPrompt()
            location.replace('/')
        } catch {
            notifyError(ko ? '로그아웃을 확인하지 못했어요. 서버 연결을 확인하세요.' : 'Could not confirm logout. Check the server connection.')
        } finally { busy = false }
    }
    async function resumeOfflineSearch() {
        if (busy || !status) return
        busy = true
        try {
            await syncApi('/api/sync/run', {})
            await refreshDeviceSync()
        } catch { notifyError(ko ? '연결 상태를 확인한 뒤 다시 시도하세요.' : 'Check your connection and try again.') }
        finally { busy = false }
    }
    async function togglePair() {
        if (busy || !status) return
        const paused = !status.paused
        if (!await alertConfirm(paused
            ? (ko ? '저장된 연결은 남겨 두고 이 서버의 두 기기 동기화를 일시 중지할까요?' : 'Pause two-device sync on this server and keep its pairings?')
            : (ko ? '저장된 기기와 양방향 동기화를 다시 시작할까요?' : 'Resume two-way sync with paired devices?'))) return
        busy = true
        try {
            const result = await syncApi('/api/sync/pause', {paused})
            if (!result.ok || !!result.data.paused !== paused) throw Error()
            await refreshDeviceSync()
        } catch { notifyError(ko ? '연결 상태를 확인한 뒤 다시 시도하세요.' : 'Check your connection and try again.') }
        finally { busy = false }
    }
</script>

<SettingPage title={text.title}>
    <div class="connections">
        {#if webSession.personal}
            <div class="paired">
                <strong>RisuPost Web</strong>
                <button type="button" data-testid="web-logout" disabled={busy} onclick={logout}>{ko ? '로그아웃' : 'Sign out'}</button>
            </div>
        {/if}
        <ActiveDevice detail/>
        <ConnectionWizard onChooseMode={(m) => choose(m)} />
        <div class="choices" role="group" aria-label={ko ? '연결 방법' : 'Connection method'}>
            <button type="button" data-connection="phone" aria-pressed={mode === 'phone'} onclick={() => choose('phone')}>
                <SmartphoneIcon size={18}/><b>{ko ? '휴대폰 서버' : 'Phone server'}</b><small>{ko ? '기본' : 'Default'}</small>
                <span>{ko ? '휴대폰에 한 번 저장하고 PC·웹에서도 그대로 열기' : 'One library on your phone, open on PC and web'}</span>
            </button>
            <button type="button" data-connection="pair" aria-pressed={mode === 'pair'} onclick={() => choose('pair')}>
                <ArrowLeftRightIcon size={18}/><b>{ko ? '두 기기 동기화' : 'Two-device sync'}</b>
                <span>{ko ? '각자 저장한 뒤 연결되면 변경 내용 주고받기' : 'Keep local copies and exchange changes when connected'}</span>
            </button>
        </div>
        {#if hasPair || status?.paused}
            <div class="paired">
                <span>{status.paused ? (ko ? '두 기기 동기화 일시 중지됨' : 'Two-device sync paused') :
                    status.offlineHalted ? (ko ? '연결된 기기를 찾지 못해 자동 탐색이 중단되었어요. 같은 네트워크에서 「지금 동기화」를 누르면 재개됩니다.' : 'Background search stopped because no paired device was reachable. Press Sync now when connected.') :
                    (ko ? '기존 두 기기 동기화가 켜져 있어요. 연결 방법을 둘러봐도 설정은 유지돼요.' : 'Your pairing stays enabled as you explore connection options.')}</span>
                {#if status.offlineHalted && !status.paused}
                    <button type="button" disabled={busy || deviceSyncState.unreachable || status.syncing}
                        onclick={resumeOfflineSearch}>{ko ? '지금 동기화' : 'Sync now'}</button>
                {/if}
                <button type="button" disabled={busy || deviceSyncState.unreachable || status.syncing}
                    onclick={togglePair}>{status.paused ? (ko ? '동기화 재개' : 'Resume sync') : (ko ? '동기화 일시 중지' : 'Pause sync')}</button>
            </div>
        {/if}
        {#if mode === 'pair'}
            <DeviceSyncSettings/>
        {:else if mode === 'phone'}
            {#if mobile}
                <BrowserServer/>
            {:else if remote || webSession.personal}
                <div class="remote">
                    {#if phoneWindow}
                        <strong>{ko ? '휴대폰 서버 사용 중' : 'Using phone server'} · {location.host}</strong>
                        <p>{ko ? '이 창에서 저장한 변경 사항은 휴대폰에 반영돼요. PC에 보관한 채팅은 원래 창에서 열 수 있어요.' : 'This window saves changes to the phone. Your local chats remain in the original desktop window.'}</p>
                    {:else}
                        <strong>{ko ? '웹으로 연결됨' : 'Connected through the web'}</strong>
                        <p>{ko ? '현재 대화는 서버에 직접 저장돼요. 한 번에 한 화면에서 편집하고, 자리를 옮길 때 새 화면에서 활성화하세요.' : 'This browser saves to the host. Edit on one screen at a time and activate the new screen when switching.'}</p>
                        <p>{ko ? 'iPhone에서는 Safari의 공유 → 홈 화면에 추가 → 웹 앱으로 열기로 바로가기를 만드세요.' : 'On iPhone, choose Share → Add to Home Screen → Open as Web App in Safari.'}</p>
                    {/if}
                </div>
            {:else}
                <PhoneConnection desktop={shell === 'windows' || shell === 'linux' || shell === 'macos'} />
                {#if shell}
                    <details>
                        <summary>{ko ? 'PC를 서버로 두고 iPhone·다른 브라우저에서 열기' : 'Host on this PC for iPhone or another browser'}</summary>
                        <BrowserServer desktop/>
                    </details>
                {/if}
            {/if}
        {/if}
    </div>
</SettingPage>

<style>
    .connections { display: flex; flex-direction: column; gap: 18px; line-height: 1.6; font-size: 14px; overflow-wrap: anywhere; }
    .choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(14rem,100%),1fr)); gap: 10px; }
    .choices button, .remote { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; text-align: left; padding: 14px; border-radius: 14px; border: 1px solid color-mix(in srgb,currentColor 18%,transparent); }
    .choices button:hover, .choices button[aria-pressed=true], .remote { border-color: #da6a93; background: #df72921a; }
    .choices button[aria-pressed=true] { box-shadow: inset 0 0 0 1px #da6a93; }
    small { margin-left: auto; font-size: 11px; background: #d6658d24; border-radius: 8px; padding: 1px 7px; }
    .choices span, .remote p { width: 100%; opacity: .84; font-size: 13px; }
    .paired { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .paired span { flex: 1 1 12rem; font-size: 13px; }
    .paired button { min-height: 40px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; background: #d6658d20; border-radius: 9px; padding: 7px 12px; font-weight: 600; }
    button:disabled { opacity: .5; pointer-events: none; }
    summary { cursor: pointer; padding: 12px 0; font-weight: 650; }
</style>
