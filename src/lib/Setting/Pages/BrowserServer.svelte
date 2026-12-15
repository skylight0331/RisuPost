<script lang="ts">
    import { onMount } from 'svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { appApi, appShellKind } from 'src/ts/native/shell'
    import SettingPage from 'src/lib/UI/GUI/SettingPage.svelte'
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'

    const ko = $derived(DBState.db.language === 'ko')
    let active = $state<{ url: string, password: string, fingerprint: string } | null>(null)
    let addresses = $state<string[]>([])
    let address = $state('')
    let busy = $state(false)
    let failed = $state(false)
    let reveal = $state(false)
    let copied = $state<'url' | 'password' | 'fingerprint' | null>(null)
    let copyTimer: ReturnType<typeof setTimeout> | undefined
    async function copy(kind: 'url' | 'password' | 'fingerprint', value: string) {
        try {
            await navigator.clipboard.writeText(value)
            copied = kind
            clearTimeout(copyTimer)
            copyTimer = setTimeout(() => { copied = null }, 1500)
        } catch { /* clipboard unavailable */ }
    }
    async function request(action: 'status' | 'start' | 'stop') {
        if (busy) return
        busy = true
        failed = false
        if (action !== 'status') reveal = false
        try {
            const res = await appApi('/api/browser-server', {action, address})
            if (!res.ok || !Array.isArray(res.data.addresses)) throw Error()
            addresses = res.data.addresses
            if (!addresses.includes(address)) address = addresses[0] ?? ''
            active = res.data.active
            if (!active) reveal = false
        } catch { failed = true }
        finally { busy = false }
    }
    onMount(() => {
        void request('status')
        const refresh = () => { if (!document.hidden) void request('status') }
        document.addEventListener('visibilitychange', refresh)
        return () => {
            clearTimeout(copyTimer)
            document.removeEventListener('visibilitychange', refresh)
        }
    })
</script>

<SettingPage title={ko ? '휴대폰 서버' : 'Phone server'}>
    <div class="flex flex-col gap-4 text-sm leading-relaxed">
        <h2 class="text-base font-semibold">{ko ? '외부 브라우저 접속 허용 (서버 모드)' : 'Allow browser access (server mode)'}</h2>
        <p>{ko ? 'PC에 RisuPost를 설치하지 않아도 됩니다. 같은 Wi-Fi나 Tailscale에 연결한 PC에서 Chrome으로 휴대폰의 대화를 직접 열고 저장합니다. 기존 기기 동기화 설정은 바뀌지 않습니다.' : 'Open and save chats directly on this phone from Chrome on the same Wi-Fi or Tailscale network. No desktop installation is needed. Device sync settings stay unchanged.'}</p>
        <div class="rounded-xl border border-darkborderc p-4 flex flex-col gap-3">
            {#if active}
                <strong>{ko ? '켜짐 · PC 주소창에 입력' : 'On · Enter in the PC address bar'}</strong>
                <div class="flex items-center justify-between gap-2">
                    <div class="text-lg break-all select-text font-mono">{active.url}</div>
                    <ShButton variant="outline" onclick={() => active && copy('url', active.url)}>
                        {copied === 'url' ? (ko ? '복사됨' : 'Copied') : (ko ? '복사' : 'Copy')}
                    </ShButton>
                </div>
                <p>{ko ? '휴대폰이 직접 만든 인증서라 경고가 표시됩니다. Chrome의 인증서 세부 정보에서 SHA-256 지문이 아래와 일치하는지 확인하세요. 다르거나 확인할 수 없으면 접속하지 마세요.' : 'This phone uses a self-signed certificate. Check its SHA-256 fingerprint in Chrome’s certificate details. Stop if it differs or cannot be verified.'}</p>
                <div class="flex items-center justify-between gap-2">
                    <div class="break-all select-text font-mono text-xs">{active.fingerprint}</div>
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
                <label for="phone-server-ip">{ko ? '접속에 사용할 휴대폰 주소' : 'Phone network address'}</label>
                {#if addresses.length}
                    <select id="phone-server-ip" class="bg-darkbg rounded border border-darkborderc p-2" bind:value={address}>
                        {#each addresses as ip}<option value={ip}>{ip}</option>{/each}
                    </select>
                    <ShButton disabled={busy || !address} onclick={() => request('start')}>{ko ? '서버 모드 켜기' : 'Start server'}</ShButton>
                {:else if !busy}
                    <p>{ko ? '연결할 주소가 없습니다. Wi-Fi 또는 Tailscale 연결을 확인하세요.' : 'Connect to Wi-Fi or Tailscale first.'}</p>
                {/if}
            {/if}
            {#if failed}<p role="alert">{ko ? '서버 상태를 확인할 수 없습니다. 네트워크와 6137 포트 사용 여부를 확인하고 새로고침하세요.' : 'Check the network and port 6137, then refresh the status.'}</p>{/if}
            <ShButton variant="outline" disabled={busy} onclick={() => request('status')}>{ko ? '상태 새로고침' : 'Refresh status'}</ShButton>
        </div>
        <p>{ko ? '로그인한 브라우저는 대화와 API 키 등 앱 데이터 전체에 접근할 수 있습니다. 본인 PC와 신뢰하는 네트워크에서만 사용하세요. 공용 인터넷에 포트를 열지 마세요.' : 'A signed-in browser has full access including chats and API keys. Use only a trusted PC and network. Do not forward this port to the internet.'}</p>
        <p>{ko ? '한 번에 한 화면에서 편집하세요. PC의 저장을 마친 뒤 휴대폰으로 돌아오세요. 서버를 끄거나 앱 서버를 재시작하면 비밀번호가 폐기됩니다. 네트워크 변경 후에는 새 주소로 다시 켜세요.' : 'Edit on one screen at a time. Finish saving on PC before returning to the phone. Stopping or restarting the server invalidates the password. Restart on a new network.'}</p>
        {#if appShellKind() === 'ios'}
            <p>{ko ? 'iOS는 앱을 내리거나 화면을 잠그면 연결이 중단될 수 있습니다. 접속 중에는 앱을 열어 두세요.' : 'Keep the app in the foreground on iOS. Locking or switching apps may interrupt connections.'}</p>
        {/if}
    </div>
</SettingPage>
