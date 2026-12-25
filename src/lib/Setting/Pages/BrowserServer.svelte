<script lang="ts">
    import { onMount } from 'svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { appShellKind } from 'src/ts/native/shell'
    import { displayFingerprint, privateNetwork } from 'src/ts/sync/connectionMode'
    import { browserServerState, refreshBrowserServer, startBrowserServer, stopBrowserServer } from 'src/ts/sync/browserServerState.svelte'
    import SyncAddress from './SyncAddress.svelte'
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'

    let { desktop = false }: { desktop?: boolean } = $props()

    const ko = $derived(DBState.db.language === 'ko')
    const active = $derived(browserServerState.active)
    const addresses = $derived(browserServerState.addresses)
    const tailscaleDns = $derived(browserServerState.tailscaleDns)
    const busy = $derived(browserServerState.busy)
    const failed = $derived(browserServerState.failed)
    let reveal = $state(false)
    let copied = $state<'password' | 'fingerprint' | 'magicdns' | null>(null)
    let copyTimer: ReturnType<typeof setTimeout> | undefined
    let lastActiveKey = ''
    $effect(() => {
        const key = active ? `${active.url}|${active.password}` : ''
        if (key !== lastActiveKey) {
            lastActiveKey = key
            reveal = false
        }
    })
    async function copy(kind: 'password' | 'fingerprint' | 'magicdns', value: string) {
        try {
            await navigator.clipboard.writeText(value)
            copied = kind
            clearTimeout(copyTimer)
            copyTimer = setTimeout(() => { copied = null }, 1500)
        } catch { /* clipboard unavailable */ }
    }
    async function request(action: 'status' | 'start' | 'stop') {
        if (action !== 'status') reveal = false
        if (action === 'start') await startBrowserServer(browserServerState.address)
        else if (action === 'stop') await stopBrowserServer()
        else await refreshBrowserServer()
    }
    onMount(() => {
        void refreshBrowserServer()
        const refresh = () => { if (!document.hidden) void refreshBrowserServer() }
        document.addEventListener('visibilitychange', refresh)
        return () => {
            clearTimeout(copyTimer)
            document.removeEventListener('visibilitychange', refresh)
        }
    })
</script>

<div class="flex flex-col gap-4 text-sm leading-relaxed">
        <h3 class="text-base font-semibold">{desktop ? (ko ? 'PC에서 웹으로 공유' : 'Host on this PC') : (ko ? '휴대폰 서버 시작하기' : 'Host on this phone')}</h3>
        <p>{ko ? '같은 Wi-Fi에서는 로컬 주소를, 외출할 때는 두 기기를 같은 Tailscale 네트워크에 연결한 뒤 해당 주소를 선택하세요. 서버를 실행한 기기에 데이터가 저장됩니다.' : 'Use the local address on the same Wi-Fi. Away from home, join the same Tailscale network on both devices and select that address. Your data stays on the host.'}</p>
        <div class="rounded-xl border border-darkborderc p-4 flex flex-col gap-3">
            {#if active}
                {#key active.url}
                    <SyncAddress url={active.url} kind={ko ? '켜짐 · 다른 기기에서 열 주소' : 'On · Open on the other device'}
                        hint={ko ? 'QR에는 주소만 들어 있어요. 인증서 지문을 먼저 확인한 다음 비밀번호를 직접 입력하세요.' : 'Address only. Verify the certificate fingerprint before entering your password.'} />
                {/key}
                {#if active.staleAddress}
                    <div class="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300" role="alert">
                        {ko ? '네트워크 주소가 변경되었어요. 서버를 껐다가 새 주소로 다시 켜세요.' : 'The network IP changed. Stop and restart the server on the new address.'}
                    </div>
                {/if}
                {#if tailscaleDns}
                    <div class="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <span class="font-mono break-all">Tailscale MagicDNS: https://{tailscaleDns}:6137/</span>
                        <ShButton variant="outline" size="xs" onclick={() => tailscaleDns && copy('magicdns', `https://${tailscaleDns}:6137/`)}>
                            {copied === 'magicdns' ? (ko ? '복사됨' : 'Copied') : (ko ? '복사' : 'Copy')}
                        </ShButton>
                    </div>
                {/if}
                {#if !desktop}
                    <p>{ko ? 'PC의 RisuPost 앱에서 휴대폰 서버 주소를 입력하고 앱에서 열기를 누르세요.' : 'Enter this address in RisuPost on your PC and choose Open in app.'}</p>
                {/if}
                <p>{ko ? '접속할 기기의 앱이나 브라우저에 표시된 SHA-256 인증서 지문이 아래와 모두 일치할 때만 접속하세요.' : 'Continue only if the SHA-256 fingerprint shown in the connecting app or browser matches the one below.'}</p>
                <div class="flex items-center justify-between gap-2">
                    <div class="select-text font-mono text-xs" dir="ltr">{displayFingerprint(active.fingerprint)}</div>
                    <ShButton variant="outline" onclick={() => active && copy('fingerprint', active.fingerprint)}>
                        {copied === 'fingerprint' ? (ko ? '복사됨' : 'Copied') : (ko ? '복사' : 'Copy')}
                    </ShButton>
                </div>
                <ShButton variant="outline" onclick={() => reveal = !reveal}>
                    {reveal ? (ko ? '비밀번호 숨기기' : 'Hide password') : (ko ? '접속 비밀번호 보기' : 'Show password')}
                </ShButton>
                {#if reveal}
                    <div class="flex items-center justify-between gap-2">
                        <div class="font-mono text-lg select-text break-all">{active.password}</div>
                        <ShButton variant="outline" onclick={() => active && copy('password', active.password)}>
                            {copied === 'password' ? (ko ? '복사됨' : 'Copied') : (ko ? '복사' : 'Copy')}
                        </ShButton>
                    </div>
                {/if}
                <ShButton disabled={busy} onclick={() => request('stop')}>{ko ? '서버 끄고 연결 종료' : 'Stop server and disconnect'}</ShButton>
            {:else}
                <label for="phone-server-ip">{ko ? '접속에 사용할 주소' : 'Network address'}</label>
                {#if addresses.length}
                    {#if tailscaleDns}
                        <div class="text-xs text-emerald-400 font-mono">Tailscale MagicDNS {ko ? '감지됨' : 'detected'}: {tailscaleDns}</div>
                    {/if}
                    <select id="phone-server-ip" class="bg-darkbg rounded border border-darkborderc p-2" bind:value={browserServerState.address}>
                        {#each addresses as ip}<option value={ip}>{ip} · {privateNetwork(ip) === 'overlay' ? (ko ? '가상망 후보' : 'Possible VPN') : (ko ? '로컬' : 'Local')}</option>{/each}
                    </select>
                    <ShButton disabled={busy || !browserServerState.address} onclick={() => request('start')}>{ko ? '서버 모드 켜기' : 'Start server'}</ShButton>
                {:else if !busy}
                    <p>{ko ? '연결할 주소가 없습니다. Wi-Fi 또는 Tailscale 연결을 확인하세요.' : 'Connect to Wi-Fi or Tailscale first.'}</p>
                {/if}
            {/if}
            {#if failed}<p role="alert">{ko ? '서버 상태를 확인할 수 없습니다. 네트워크와 6137 포트 사용 여부를 확인하고 새로고침하세요.' : 'Check the network and port 6137, then refresh the status.'}</p>{/if}
            <ShButton variant="outline" disabled={busy} onclick={() => request('status')}>{ko ? '상태 새로고침' : 'Refresh status'}</ShButton>
        </div>
        <p>{ko ? '로그인한 브라우저는 대화와 API 키 등 앱 데이터 전체에 접근할 수 있습니다. 본인 기기와 신뢰하는 네트워크에서만 사용하세요. 공용 인터넷에 포트를 열지 마세요.' : 'A signed-in browser has full access including chats and API keys. Use only a trusted device and network. Do not forward this port to the internet.'}</p>
        <p>{ko ? '한 번에 한 화면에서 편집하세요. 다른 기기로 넘어가기 전에 저장을 마치세요. 서버를 끄거나 앱 서버를 재시작하면 비밀번호가 폐기됩니다. 네트워크 변경 후에는 새 주소로 다시 켜세요.' : 'Edit on one screen at a time. Finish saving before switching devices. Stopping or restarting the server invalidates the password. Restart on a new network.'}</p>
        {#if appShellKind() === 'ios'}
            <p>{ko ? 'iOS는 앱을 내리거나 화면을 잠그면 연결이 중단될 수 있습니다. 접속 중에는 앱을 열어 두세요.' : 'Keep the app in the foreground on iOS. Locking or switching apps may interrupt connections.'}</p>
        {/if}
</div>
