<script lang="ts">
    import { onMount } from 'svelte'
    import { AppWindowIcon, ArrowRightIcon, ExternalLinkIcon, ShieldCheckIcon, SmartphoneIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { appApi } from 'src/ts/native/shell'
    import { displayFingerprint, phoneEndpoint } from 'src/ts/sync/connectionMode'

    let { desktop }: { desktop: boolean } = $props()
    const t = (ko: string, en: string) => DBState.db.language === 'ko' ? ko : en
    const addressKey = 'rp:phone-address'
    const verifiedKey = 'rp:verified-phone'
    let input = $state('')
    const url = $derived(phoneEndpoint(input))
    let pending = $state<{ url: string, fingerprint: string, changed: boolean } | null>(null)
    let busy = $state(false)
    let error = $state('')
    let opened = $state(false)
    let mounted = false

    onMount(() => {
        mounted = true
        try { input = phoneEndpoint(localStorage.getItem(addressKey) ?? '') ?? '' } catch { /* optional */ }
        return () => { mounted = false }
    })

    function reset() {
        pending = null
        opened = false
        error = ''
    }

    function rememberAddress() {
        if (url) try { localStorage.setItem(addressKey, url) } catch { /* optional */ }
    }

    function verifiedFingerprint(endpoint: string): string | undefined {
        try {
            const saved = JSON.parse(sessionStorage.getItem(verifiedKey) ?? 'null')
            if (saved?.url === endpoint && typeof saved.fingerprint === 'string' && /^[A-F0-9]{64}$/.test(saved.fingerprint)) return saved.fingerprint
        } catch { /* ask again */ }
    }

    function message(code: string) {
        if (code === 'changed') return t('서버 지문이 바뀌었어요. 휴대폰의 주소를 확인하고 다시 연결해 주세요.', 'The certificate changed. Check the address on your phone and reconnect.')
        if (code === 'otherWindow') return t('다른 휴대폰 서버 창이 열려 있어요. 작업을 저장하고 해당 창을 닫은 뒤 다시 시도하세요.', 'Another phone session is open. Save your work and close that window before switching.')
        if (code === 'window' || code === 'unsupported') return t('앱 창을 열 수 없어요. PC 앱을 업데이트하거나 브라우저로 열어 주세요.', 'Could not open the app window. Update your desktop app or open in a browser.')
        return t('휴대폰에 연결할 수 없어요. 서버가 켜져 있는지, 주소와 Wi-Fi 또는 Tailscale 연결이 맞는지 확인하세요.', 'Cannot reach the phone. Check the server, address and Wi-Fi or Tailscale connection.')
    }

    async function connect(confirm = false) {
        if (!desktop || busy || !url || (confirm && pending?.url !== url)) return
        const endpoint = url
        const fingerprint = confirm ? pending.fingerprint : verifiedFingerprint(endpoint)
        busy = true
        opened = false
        error = ''
        try {
            // On return the native endpoint checks the confirmed fingerprint
            // and opens the window in one request. Rotation requires consent.
            const path = '/api/app/phone-window'
            let res = await appApi(path, fingerprint ? {url: endpoint, fingerprint} : {url: endpoint})
            if (!mounted || url !== endpoint) return
            const changed = res.status === 409 && res.data.error === 'changed'
            if (changed) {
                try { sessionStorage.removeItem(verifiedKey) } catch { /* optional */ }
                if (!confirm) res = await appApi(path, {url: endpoint})
                if (!mounted || url !== endpoint) return
            }
            pending = null
            if (!res.ok) {
                error = message(res.status === 404 ? 'unsupported' : res.data.error)
                return
            }
            if (!fingerprint || changed) {
                const value = res.data.fingerprint
                if (typeof value === 'string' && /^[A-F0-9]{64}$/.test(value)) pending = {url: endpoint, fingerprint: value, changed}
                else error = message('window')
                return
            }
            if (res.data.opened !== true) { error = message('window'); return }
            try { sessionStorage.setItem(verifiedKey, JSON.stringify({url: endpoint, fingerprint})) } catch { /* optional */ }
            rememberAddress()
            opened = true
        } catch {
            pending = null
            error = message('unreachable')
        } finally { busy = false }
    }
</script>

<section>
    <h3><SmartphoneIcon size={18}/>{t('휴대폰에 저장한 채팅 이어가기', 'Continue from your phone')}</h3>
    <p>{t('휴대폰에서 설정 → 기기 동기화 → 휴대폰 서버를 켜고, 같은 Wi-Fi나 Tailscale에 연결한 뒤 표시된 주소를 입력하세요.', 'On the phone, start the server in Settings → Device sync → Phone server. Connect to the same Wi-Fi or Tailscale network and enter the address shown.')}</p>
    <label for="phone-host">{t('휴대폰 서버 주소', 'Phone server address')}</label>
    <div class="connect">
        <input id="phone-host" type="text" autocomplete="off" autocapitalize="off" spellcheck="false"
            bind:value={input} placeholder="https://100.64.0.1:6137" disabled={busy}
            aria-invalid={!!input && !url} oninput={reset}
            onkeydown={e => {
                if (desktop && e.key === 'Enter' && !e.isComposing && !pending) {
                    e.preventDefault()
                    void connect()
                }
            }}/>
        {#if desktop && !pending}
            <button type="button" class="primary" disabled={!url || busy} onclick={() => connect()} data-testid="phone-open-app">
                <AppWindowIcon size={17}/>{busy ? t('연결 확인 중…', 'Checking…') : t('앱에서 열기', 'Open in app')}
            </button>
        {/if}
        <a href={busy ? undefined : url} aria-disabled={!url || busy} target="_blank" rel="noopener noreferrer" onclick={rememberAddress}>
            {t('브라우저로 열기', 'Open in browser')} <ExternalLinkIcon size={15}/>
        </a>
    </div>
    {#if input && !url}
        <p role="alert">{t('휴대폰에 표시된 사설 IP 또는 HTTPS 주소만 입력하세요. 포트는 6137입니다.', 'Enter the private IP or HTTPS address shown on your phone, port 6137.')}</p>
    {:else if pending}
        <div class="verify" data-testid="phone-verify" aria-live="polite">
            <strong><ShieldCheckIcon size={17}/>{pending.changed ? t('지문이 바뀌었어요. 다시 확인하세요.', 'The fingerprint changed. Verify it again.') : t('휴대폰과 지문이 같은가요?', 'Does this match your phone?')}</strong>
            <p>{t('휴대폰에 표시된 SHA-256 지문과 모두 일치할 때만 계속하세요. 접속 비밀번호는 새 창에서 입력해요.', 'Continue only if the full SHA-256 fingerprint matches your phone. Enter the password in the new window.')}</p>
            <code dir="ltr">{displayFingerprint(pending.fingerprint)}</code>
            <div class="actions">
                <button type="button" class="primary" disabled={busy} onclick={() => connect(true)} data-testid="phone-confirm">
                    {busy ? t('여는 중…', 'Opening…') : t('지문이 같아요 · 열기', 'Matches · Open')} <ArrowRightIcon size={16}/>
                </button>
                <button type="button" disabled={busy} onclick={reset}>{t('취소', 'Cancel')}</button>
            </div>
        </div>
    {:else if error}
        <p role="alert">{error}</p>
    {:else if opened}
        <p role="status">{t('휴대폰 서버 창을 열었어요. 새 창에서 로그인하고, 다른 화면이 활성화돼 있다면 이 기기를 활성화하세요.', 'Phone window opened. Sign in there and activate this screen if another screen is active.')}</p>
    {/if}
    <p>{t('휴대폰에 마지막으로 저장된 채팅과 설정을 사용해요. PC 데이터는 따로 유지돼요. iPhone을 서버로 쓸 때는 앱을 열어 두세요.', 'Uses the latest chats and settings saved on the phone. Local data stays separate. Keep the app in front when hosting on iPhone.')}</p>
    <p>{t('브라우저에서는 인증서의 SHA-256 지문을 휴대폰과 대조한 뒤 접속 비밀번호를 입력하세요. 확인할 수 없으면 중단하세요.', 'In a browser, verify the certificate’s SHA-256 fingerprint against your phone before entering the password. Stop if you cannot verify it.')}</p>
</section>

<style>
    section, .verify { display: flex; flex-direction: column; gap: 9px; min-width: 0; }
    section { container-type: inline-size; }
    h3, strong { display: flex; gap: 7px; align-items: center; font-weight: 650; }
    h3 { font-size: 17px; }
    p { font-size: 13px; opacity: .85; }
    label { margin-top: 4px; font-weight: 600; }
    .connect, .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    input, button, a { border-radius: 10px; min-height: 42px; }
    input { flex: 1 1 14rem; min-width: 0; color: inherit; font-size: 16px; padding: 8px 11px; background: transparent; border: 1px solid color-mix(in srgb, currentColor 25%, transparent); }
    a, button { display: inline-flex; align-items: center; justify-content: center; padding: 8px 13px; gap: 6px; background: color-mix(in srgb, currentColor 7%, transparent); font-weight: 600; }
    .primary { color: white; background: #b42348; }
    .primary:hover { background: #991d3c; }
    a:hover { text-decoration: underline; }
    a[aria-disabled=true], button:disabled { opacity: .5; pointer-events: none; }
    .verify { padding: 14px; background: #df729211; border: 1px solid #d6658d66; border-radius: 14px; }
    code { font-size: 14px; line-height: 1.8; font-weight: 600; word-spacing: .45em; user-select: text; }
    [role=alert] { color: color-mix(in srgb, #e5656a 65%, currentColor); opacity: 1; }
    [role=status] { font-weight: 600; }
    @container (max-width: 560px) { input { flex-basis: 100%; } .connect :is(button, a) { flex: 1 1 auto; } }
</style>
