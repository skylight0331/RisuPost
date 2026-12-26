<script lang="ts">
    import { onMount } from 'svelte'
    import { SmartphoneIcon, MonitorIcon, ArrowLeftRightIcon, CloudIcon, SparklesIcon, CopyIcon, CheckIcon, QrCodeIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { appShellKind } from 'src/ts/native/shell'
    import { displayFingerprint, preferredAddress, privateNetwork, type ConnectionMode } from 'src/ts/sync/connectionMode'
    import { browserServerState, refreshBrowserServer, startBrowserServer } from 'src/ts/sync/browserServerState.svelte'
    import { openSettings, SettingsRoute, SystemTab } from 'src/ts/routing'
    import SyncAddress from './SyncAddress.svelte'

    let { onChooseMode }: { onChooseMode?: (mode: ConnectionMode) => void } = $props()

    const ko = $derived(DBState.db.language === 'ko')
    const shell = appShellKind()
    const isDesktop = shell === 'windows' || shell === 'linux' || shell === 'macos'

    let selectedGoal = $state<'pc-to-mobile' | 'phone-to-pc' | 'two-way' | 'cloud' | null>(null)
    const serverAddresses = $derived(browserServerState.addresses)
    const tailscaleDns = $derived(browserServerState.tailscaleDns)
    const tailscaleIp = $derived(serverAddresses.find(ip => privateNetwork(ip) === 'overlay') ?? null)
    const activeServer = $derived(browserServerState.active)
    const starting = $derived(browserServerState.busy)
    let startError = $state('')
    let revealPassword = $state(false)
    let copiedKind = $state<'dns' | 'pw' | null>(null)

    onMount(() => {
        if (shell) void refreshBrowserServer()
    })

    async function oneClickStartPcServer() {
        if (starting) return
        startError = ''
        if (!browserServerState.loaded) await refreshBrowserServer()
        const addr = tailscaleIp ?? preferredAddress(browserServerState.addresses, '')
        const ok = await startBrowserServer(addr)
        if (!ok || !browserServerState.active) {
            startError = browserServerState.error || (ko ? '서버를 시작하지 못했습니다.' : 'Failed to start the server.')
        }
    }

    function copyText(kind: 'dns' | 'pw', text: string) {
        void navigator.clipboard?.writeText(text).then(() => {
            copiedKind = kind
            setTimeout(() => { if (copiedKind === kind) copiedKind = null }, 1600)
        })
    }
</script>

<div class="wizard-card">
    <div class="wizard-head">
        <div class="wizard-title">
            <SparklesIcon size={16} />
            <strong>{ko ? '원클릭 기기 연결 마법사' : 'One-Click Connection Wizard'}</strong>
        </div>
        {#if tailscaleDns || tailscaleIp}
            <span class="ts-badge" title={tailscaleDns ?? tailscaleIp ?? ''}>
                Tailscale {tailscaleDns ? `· ${tailscaleDns}` : `· ${tailscaleIp}`}
            </span>
        {/if}
    </div>
    <p class="wizard-sub">
        {ko
            ? '원하는 사용 방식을 고르면 가장 알맞은 연결 설정과 QR 코드를 바로 안내해 드려요.'
            : 'Choose how you want to use RisuPost across devices to jump straight to the right setup and QR code.'}
    </p>

    <div class="goal-grid">
        <button type="button" class:active={selectedGoal === 'pc-to-mobile'} onclick={() => { selectedGoal = 'pc-to-mobile'; onChooseMode?.('phone') }}>
            <MonitorIcon size={16} />
            <b>{ko ? 'PC 데이터 → 폰/아이패드' : 'PC Library → Phone / iPad'}</b>
            <span>{ko ? 'PC를 서버로 켜고 iPhone Safari·태블릿에서 QR로 바로 열기' : 'Host on PC and open on iPhone Safari or tablet via QR'}</span>
        </button>
        <button type="button" class:active={selectedGoal === 'phone-to-pc'} onclick={() => { selectedGoal = 'phone-to-pc'; onChooseMode?.('phone') }}>
            <SmartphoneIcon size={16} />
            <b>{ko ? '안드로이드 폰 → PC' : 'Android Phone → PC'}</b>
            <span>{ko ? '폰에 데이터를 두고 PC에서 같은 대화를 그대로 이어쓰기' : 'Keep library on your phone and open it from your PC'}</span>
        </button>
        <button type="button" class:active={selectedGoal === 'two-way'} onclick={() => { selectedGoal = 'two-way'; onChooseMode?.('pair') }}>
            <ArrowLeftRightIcon size={16} />
            <b>{ko ? 'PC ↔ 폰 양방향 동기화' : 'PC ↔ Phone Two-Way Sync'}</b>
            <span>{ko ? '각 기기에 오프라인 보관 후 만날 때마다 자동 병합' : 'Keep offline copies on both devices and sync changes'}</span>
        </button>
        <button type="button" class:active={selectedGoal === 'cloud'} onclick={() => { selectedGoal = 'cloud' }}>
            <CloudIcon size={16} />
            <b>{ko ? '클라우드 암호화 백업/동기화' : 'Encrypted Cloud Sync'}</b>
            <span>{ko ? 'WebDAV · Cloudflare R2 · S3에 E2E 암호화 스냅샷 보관' : 'Store AES-256 encrypted snapshots on WebDAV, R2, or S3'}</span>
        </button>
    </div>

    {#if selectedGoal === 'pc-to-mobile'}
        <div class="wizard-step">
            {#if isDesktop}
                {#if activeServer}
                    <div class="step-row">
                        <QrCodeIcon size={16} />
                        <strong>{ko ? 'PC 웹 서버가 켜져 있어요! 폰 카메라로 아래 QR을 스캔하세요.' : 'PC server is running! Scan the QR below on your phone.'}</strong>
                    </div>
                    {#key activeServer.url}
                        <SyncAddress
                            url={activeServer.url}
                            kind={tailscaleIp && activeServer.url.includes(tailscaleIp) ? (ko ? 'Tailscale 원격 접속 주소' : 'Tailscale remote URL') : (ko ? '로컬 네트워크 접속 주소' : 'Local network URL')}
                            hint={ko ? '인증서 지문 확인 후 아래 비밀번호를 입력하세요.' : 'Verify the fingerprint, then enter the password below.'}
                        />
                    {/key}
                    {#if activeServer.staleAddress}
                        <p class="err">{ko ? '네트워크 IP가 바뀌었습니다. 아래 PC 공유 메뉴에서 서버를 다시 시작하세요.' : 'Network IP changed. Restart the server below.'}</p>
                    {/if}
                    <div class="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span class="font-mono opacity-85" dir="ltr">SHA-256: {displayFingerprint(activeServer.fingerprint)}</span>
                        <div class="flex items-center gap-1.5">
                            <button type="button" class="mini-btn" onclick={() => { revealPassword = !revealPassword }}>
                                {revealPassword ? (ko ? '비밀번호 숨기기' : 'Hide password') : (ko ? '비밀번호 보기' : 'Show password')}
                            </button>
                            <button type="button" class="mini-btn" onclick={() => copyText('pw', activeServer.password)}>
                                {#if copiedKind === 'pw'}<CheckIcon size={13} />{ko ? '복사됨' : 'Copied'}{:else}<CopyIcon size={13} />{ko ? '비밀번호 복사' : 'Copy password'}{/if}
                            </button>
                        </div>
                    </div>
                    {#if revealPassword}
                        <div class="font-mono text-sm select-all">{activeServer.password}</div>
                    {/if}
                    {#if tailscaleDns}
                        <div class="magic-row">
                            <span class="font-mono text-xs">MagicDNS: https://{tailscaleDns}:6137/</span>
                            <button type="button" class="mini-btn" onclick={() => copyText('dns', `https://${tailscaleDns}:6137/`)}>
                                {#if copiedKind === 'dns'}<CheckIcon size={13} />{ko ? '복사됨' : 'Copied'}{:else}<CopyIcon size={13} />{ko ? '복사' : 'Copy'}{/if}
                            </button>
                        </div>
                    {/if}
                {:else}
                    <p>{ko
                        ? '버튼 한 번으로 PC 웹 서버를 켜고 QR 코드를 생성합니다. Tailscale이 감지되면 외출 시에도 접속 가능한 주소를 우선 선택합니다.'
                        : 'Start the PC web server in one click and generate a QR code. Tailscale is preferred automatically when detected.'}</p>
                    <button type="button" class="primary-btn" disabled={starting} onclick={oneClickStartPcServer}>
                        <QrCodeIcon size={15} />
                        {starting ? (ko ? '서버 시작 중…' : 'Starting…') : (ko ? '원클릭으로 PC 서버 켜고 QR 띄우기' : 'Start PC server & show QR')}
                    </button>
                    {#if startError}<p class="err">{startError}</p>{/if}
                {/if}
            {:else}
                <p>{ko
                    ? 'PC의 RisuPost에서 설정 → 기기 연결 → 원클릭 연결 마법사에서 PC 서버를 켜고 표시된 QR 코드를 이 기기로 스캔하세요. iOS Safari에서는 "홈 화면에 추가" 후 Web Push 백그라운드 알림도 받을 수 있습니다.'
                    : 'Open Settings → Device Connection on your PC, start the PC server in this wizard, and scan the QR code from this device.'}</p>
            {/if}
        </div>
    {:else if selectedGoal === 'phone-to-pc'}
        <div class="wizard-step">
            <p>{ko
                ? '아래 [휴대폰 서버] 모드가 선택되었어요. 안드로이드 폰에서 서버 모드를 켠 뒤 PC에서 표시된 주소나 QR로 바로 연결할 수 있습니다.'
                : 'Phone Server mode is selected below. Enable server mode on your Android phone, then connect from PC.'}</p>
        </div>
    {:else if selectedGoal === 'two-way'}
        <div class="wizard-step">
            <strong>{ko ? '두 기기 동기화 빠른 연결 순서' : 'Quick Two-Device Sync Checklist'}</strong>
            <ol class="list-decimal pl-5 space-y-1 text-xs opacity-90">
                <li>{ko ? '먼저 중심이 될 기기(예: PC)의 아래 「이 기기 연결 받기」 탭에서 허용을 켜세요.' : 'On your main device (e.g. PC), open the "Let devices connect" tab below and turn it on.'}</li>
                <li>{ko ? '다른 기기(예: 폰)에서 「다른 기기 연결하기」 탭을 열면 같은 Wi-Fi의 기기가 자동으로 검색됩니다. IP만 입력해도 포트(16100)가 자동 보정됩니다.' : 'On the second device, open "Connect to a device" — devices on the same Wi-Fi are discovered automatically, and bare IPs auto-fill port 16100.'}</li>
                <li>{ko ? '「연결 확인」으로 응답을 확인한 뒤 비밀번호를 입력하고 「등록하고 동기화」를 누르면 실시간 진행률과 함께 바로 동기화됩니다.' : 'Press "Test" to verify reachability, enter the password, and click "Pair and sync" to stream progress live.'}</li>
            </ol>
        </div>
    {:else if selectedGoal === 'cloud'}
        <div class="wizard-step">
            <p>{ko
                ? 'WebDAV(Nextcloud · 시놀로지 NAS 등) 또는 Cloudflare R2 · AWS S3에 AES-256-GCM으로 종단간 암호화된 백업을 저장하고 다른 기기에서 복원할 수 있습니다.'
                : 'Back up and restore end-to-end AES-256-GCM encrypted snapshots via WebDAV, Cloudflare R2, or AWS S3.'}</p>
            <button type="button" class="primary-btn" onclick={() => openSettings(SettingsRoute.System, SystemTab.Backups)}>
                <CloudIcon size={15} />
                {ko ? '시스템 → 백업의 클라우드 동기화로 이동' : 'Open Cloud Sync in System → Backups'}
            </button>
        </div>
    {/if}
</div>

<style>
    .wizard-card { border: 1px solid color-mix(in srgb, currentColor 18%, transparent); border-radius: 14px; padding: 14px; background: color-mix(in srgb, currentColor 3%, transparent); display: flex; flex-direction: column; gap: 10px; }
    .wizard-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
    .wizard-title { display: flex; align-items: center; gap: 6px; font-size: 14px; }
    .wizard-sub { font-size: 12.5px; opacity: 0.78; margin: 0; }
    .ts-badge { font-size: 11px; font-family: monospace; padding: 2px 8px; border-radius: 999px; background: rgba(16, 185, 129, 0.16); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.35); }
    .goal-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(13rem, 100%), 1fr)); gap: 8px; }
    .goal-grid button { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; text-align: left; padding: 10px 12px; border-radius: 11px; border: 1px solid color-mix(in srgb, currentColor 15%, transparent); background: transparent; cursor: pointer; font-size: 12.5px; }
    .goal-grid button:hover, .goal-grid button.active { border-color: #da6a93; background: #df729218; }
    .goal-grid b { font-size: 13px; }
    .goal-grid span { font-size: 11.5px; opacity: 0.78; line-height: 1.4; }
    .wizard-step { padding: 12px; border-radius: 11px; border: 1px solid color-mix(in srgb, currentColor 14%, transparent); background: color-mix(in srgb, currentColor 3%, transparent); display: flex; flex-direction: column; gap: 8px; font-size: 13px; }
    .step-row { display: flex; align-items: center; gap: 6px; }
    .magic-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 10px; border-radius: 8px; background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.25); }
    .primary-btn { align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 9px; background: #da6a93; color: white; font-weight: 600; font-size: 13px; cursor: pointer; }
    .primary-btn:disabled { opacity: 0.55; }
    .mini-btn { display: inline-flex; align-items: center; gap: 4px; padding: 4px 8px; border-radius: 6px; border: 1px solid color-mix(in srgb, currentColor 20%, transparent); font-size: 11.5px; cursor: pointer; }
    .err { color: #f87171; font-size: 12px; }
</style>
