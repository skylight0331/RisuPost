<script lang="ts">
    import { onMount } from 'svelte'
    import { SmartphoneIcon, ArrowLeftRightIcon, ExternalLinkIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { DBState } from 'src/ts/stores.svelte'
    import { appShellKind } from 'src/ts/native/shell'
    import { deviceSyncState, refreshDeviceSync, syncApi, stopDeviceSyncPolling, webSession } from 'src/ts/sync/deviceSyncStatus.svelte'
    import { preferredConnection, rememberConnection, phoneEndpoint, type ConnectionMode } from 'src/ts/sync/connectionMode'
    import { alertConfirm, notifyError } from 'src/ts/alert'
    import SettingPage from 'src/lib/UI/GUI/SettingPage.svelte'
    import ActiveDevice from 'src/lib/UI/ActiveDevice.svelte'
    import DeviceSyncSettings from './DeviceSyncSettings.svelte'
    import BrowserServer from './BrowserServer.svelte'

    let { legacyPhone = false }: { legacyPhone?: boolean } = $props()
    const shell = appShellKind()
    const mobile = shell === 'android' || shell === 'ios'
    const remote = !shell && phoneEndpoint(location.origin) === location.origin + '/'
    const ko = $derived(DBState.db.language === 'ko')
    const text = $derived(language.deviceSync)
    const status = $derived(deviceSyncState.status)
    const hasPair = $derived(!!(status?.peers?.length || status?.inboundDevices || status?.inbound?.length))
    let mode = $state<ConnectionMode | null>(null)
    let busy = $state(false)
    let input = $state('')
    const url = $derived(phoneEndpoint(input))
    onMount(() => {
        const choose = () => { mode ??= legacyPhone ? 'phone' : preferredConnection(deviceSyncState.status) }
        if (status) choose()
        else void refreshDeviceSync().finally(choose)
        try { input = phoneEndpoint(localStorage.getItem('rp:phone-address') ?? '') ?? '' } catch { /* optional */ }
    })
    function choose(next: ConnectionMode) {
        mode = next
        rememberConnection(next)
    }
    function rememberAddress() {
        if (url) try { localStorage.setItem('rp:phone-address', url) } catch { /* optional */ }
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
                    (ko ? '기존 두 기기 동기화가 켜져 있어요. 연결 방법을 둘러봐도 설정은 유지돼요.' : 'Your pairing stays enabled as you explore connection options.')}</span>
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
                    <strong>{ko ? '웹으로 연결됨' : 'Connected through the web'}</strong>
                    <p>{ko ? '현재 대화는 서버에 직접 저장돼요. 한 번에 한 화면에서 편집하고, 자리를 옮길 때 새 화면에서 활성화하세요.' : 'This browser saves to the host. Edit on one screen at a time and activate the new screen when switching.'}</p>
                    <p>{ko ? 'iPhone에서는 Safari의 공유 → 홈 화면에 추가 → 웹 앱으로 열기로 바로가기를 만드세요.' : 'On iPhone, choose Share → Add to Home Screen → Open as Web App in Safari.'}</p>
                </div>
            {:else}
                <section>
                    <h3>{ko ? '휴대폰의 채팅을 바로 열기' : 'Open chats on your phone'}</h3>
                    <ol>
                        <li>{ko ? '휴대폰 앱에서 설정 → 기기 동기화 → 휴대폰 서버를 열고 서버를 켜세요.' : 'On the phone, open Settings → Device sync → Phone server and start the server.'}</li>
                        <li>{ko ? '같은 Wi-Fi에서 연결하거나 외출 중이라면 두 기기에서 Tailscale을 켜고 휴대폰의 해당 주소를 입력하세요.' : 'Join the same Wi-Fi, or use Tailscale on both devices when away. Enter the matching phone address.'}</li>
                        <li>{ko ? '브라우저에서 SHA-256 지문을 휴대폰과 대조한 뒤 접속 비밀번호를 입력하세요. 지문을 확인할 수 없으면 중단하세요.' : 'In the browser, match the SHA-256 fingerprint to your phone before entering the password. Stop if you can’t verify it.'}</li>
                    </ol>
                    <label for="phone-host">{ko ? '휴대폰 서버 주소' : 'Phone server address'}</label>
                    <div class="connect">
                        <input id="phone-host" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"
                            bind:value={input} placeholder="https://100.64.0.1:6137" aria-invalid={!!input && !url}/>
                        <a href={url} aria-disabled={!url} target="_blank" rel="noopener noreferrer" onclick={rememberAddress}>
                            {ko ? '브라우저로 열기' : 'Open in browser'} <ExternalLinkIcon size={15}/>
                        </a>
                    </div>
                    {#if input && !url}
                        <p role="alert">{ko ? '휴대폰에 표시된 사설 IP 주소 또는 HTTPS 주소만 입력하세요. 포트는 6137입니다.' : 'Enter the private IP or HTTPS address shown on your phone, port 6137.'}</p>
                    {/if}
                    <p>{ko ? '채팅과 설정은 휴대폰에 저장돼요. 이 기기에 있는 기존 데이터는 따로 유지됩니다. iPhone을 서버로 쓸 때는 앱을 열어 두세요.' : 'Uses chats and settings on the phone. Local data stays separate. When hosting on iPhone, keep the app in front.'}</p>
                </section>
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
    .paired, .connect { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .paired span { flex: 1 1 12rem; font-size: 13px; }
    .paired button, a { min-height: 40px; display: inline-flex; align-items: center; justify-content: center; gap: 6px; background: #d6658d20; border-radius: 9px; padding: 7px 12px; font-weight: 600; }
    a[aria-disabled=true], button:disabled { opacity: .5; pointer-events: none; }
    h3, summary, label { font-weight: 650; }
    h3 { font-size: 17px; }
    summary { cursor: pointer; padding: 12px 0; }
    ol { margin: 10px 0 18px; padding-left: 21px; list-style: decimal; }
    li { margin-block: 5px; }
    input { flex: 1 1 12rem; min-width: 0; color: inherit; font-size: 16px; border: 1px solid color-mix(in srgb,currentColor 25%,transparent); border-radius: 9px; padding: 9px; background: transparent; }
    .connect { margin-block: 7px; }
    section p { opacity: .82; font-size: 13px; }
</style>
