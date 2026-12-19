<script lang="ts">
    import { onMount } from 'svelte'
    import { ArchiveIcon, ShieldCheckIcon, HardDriveIcon, ShareIcon, WifiIcon, DownloadIcon, FileUpIcon, RotateCcwIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { offlineState, registerOffline, applyWebUpdate, restoreRequested } from 'src/ts/web/offline'
    import { vault, StaleLibrary } from 'src/ts/web/vault'
    import { exportLibrary, prepareRestore, type RestorePlan, BadBackup } from 'src/ts/web/backup'
    import { EncryptedBackupError } from 'src/ts/web/legacy'
    import { isAnyGenerating, preparingGenerations } from 'src/ts/process/generationState'
    import { flushSaves } from 'src/ts/storage/saveLoop.svelte'
    import { checkpointChatDraft } from 'src/ts/storage/chatDraft'
    import { suppressUnloadPrompt } from 'src/preload'
    import WebStatus from './WebStatus.svelte'

    const t = (a: string, b: string) => DBState.db.language === 'ko' ? a : b
    let mode = $state<'save' | 'load'>('save')
    let busy = $state(false)
    let error = $state('')
    let status = $state('')
    let progress = $state(0)
    let password = $state('')
    let repeat = $state('')
    let file: File = $state.raw(null)
    let picker = $state<HTMLInputElement>()
    let previous = $state('')
    let preview: RestorePlan = $state.raw(null)
    let librarySize = $state<number>()
    let space = $state<number>()
    let persistent = $state(false)
    let link = $state('')
    let download = $state('')
    let disposed = false
    const legacy = $derived(mode === 'load' && /\.bin$/i.test(file?.name ?? ''))
    const generating = $derived($isAnyGenerating || $preparingGenerations.size > 0)
    const locked = $derived(generating || busy)
    const format = (n: number) => n < 1_048_576 ? Math.ceil(n / 1024) + ' KB' : n < 1_073_741_824 ? (n / 1_048_576).toFixed(1) + ' MB' : (n / 1_073_741_824).toFixed(2) + ' GB'

    function resetFile() {
        if (link) URL.revokeObjectURL(link)
        link = ''
        password = repeat = ''
        file = null
        if (picker) picker.value = ''
    }
    function clear() { error = status = ''; progress = 0 }
    function select(modeNext: typeof mode) {
        if (busy || preview || mode === modeNext) return
        mode = modeNext
        resetFile()
        clear()
    }

    async function measure() {
        const meta = await vault.meta()
        previous = meta?.previous ?? ''
        librarySize = (await vault.entries()).reduce((sum, r) => sum + r.size, 0)
        try {
            persistent = await navigator.storage?.persisted?.() ?? false
            const estimate = await navigator.storage?.estimate?.()
            if (estimate?.quota && estimate?.usage != null) space = Math.max(0, estimate.quota - estimate.usage)
        } catch { /* unavailable in some private browser sessions */ }
    }
    onMount(() => {
        if ($restoreRequested) { mode = 'load'; restoreRequested.set(false) }
        void measure().catch(() => { error = t('저장 상태를 확인할 수 없어요.', 'Unable to read storage information.') })
        return () => {
            disposed = true
            resetFile()
            if (preview && !busy) void vault.discard(preview.id).catch(() => {})
        }
    })

    async function run(action: () => Promise<void>) {
        if (locked) return
        clear()
        busy = true
        try { await action() }
        catch (e) {
            status = ''
            error = e instanceof EncryptedBackupError ? t('RisuAI 웹에서 암호화된 백업(encryption.risudat)은 직접 불러올 수 없어요. 데스크톱/서버 버전의 RisuAI 계정 가져오기 기능을 이용해 주세요.', 'Encrypted backups exported from RisuAI web (encryption.risudat) cannot be imported directly. Use RisuAI Account Import in the desktop or server edition.')
                : e instanceof BadBackup ? t('파일을 확인하지 못했어요. 백업 형식과 비밀번호를 확인하세요.', 'Check the file format and password.')
                : (e as Error)?.name === 'QuotaExceededError' ? t('저장 공간이 부족해요. 기존 데이터는 그대로입니다.', 'Storage is full. Your current data is unchanged.')
                : e instanceof StaleLibrary ? t('작업 중 데이터가 변경됐어요. 현재 데이터를 유지했으니 다른 작업이 끝난 뒤 다시 시도하세요.', 'Data changed during this operation. Nothing was replaced. Try again once other work finishes.')
                : t('완료하지 못했어요. 저장 공간과 파일을 확인하고 다시 시도하세요.', 'Could not finish. Check available space and the file, then try again.')
        } finally {
            busy = false
            if (disposed && preview) void vault.discard(preview.id).catch(() => {})
        }
    }

    async function checkpoint() {
        if (generating || !(await checkpointChatDraft()) || !(await flushSaves()) || generating || disposed) throw new StaleLibrary()
    }
    function advance(done: number, total: number) { progress = total ? Math.round(100 * done / total) : 0 }
    async function save() {
        if (password.length < 8 || password !== repeat) return
        status = t('백업을 암호화하고 있어요', 'Encrypting backup')
        await checkpoint()
        const blob = await exportLibrary(vault, password, advance)
        if (disposed) return
        resetFile()
        download = 'RisuPost-' + new Date().toISOString().slice(0, 16).replaceAll(':', '-') + '.risuweb'
        link = URL.createObjectURL(blob)
        status = t('준비됐어요. 아래 버튼으로 파일을 저장하세요.', 'Ready. Use the button below to save your file.')
    }
    async function inspect() {
        if (!file || (!legacy && !password)) return
        status = t('파일을 검사하고 있어요', 'Checking backup')
        await checkpoint()
        const loader = legacy ? (await import('src/ts/web/legacy')).importBin : undefined
        preview = await prepareRestore(vault, file, password, advance, loader)
        resetFile()
        status = ''
    }
    function reload() {
        suppressUnloadPrompt()
        location.reload()
    }
    async function replace() {
        if (!preview) return
        await checkpoint()
        await vault.switchTo(preview.id, preview.revision)
        preview = null
        reload()
    }
    async function cancel() {
        if (!preview) return
        await vault.discard(preview.id)
        preview = null
    }
    async function revert(remove = false) {
        if (!previous || !confirm(remove
            ? t('복원 전 보관해 둔 데이터만 삭제할까요? 이 작업은 되돌릴 수 없어요.', 'Permanently remove the previous library?')
            : t('복원 전 데이터로 전환할까요? 현재 데이터는 이전 데이터로 보관해요.', 'Switch back? Your current library will be kept as the previous one.'))) return
        await checkpoint()
        if (remove) { await vault.discard(previous); await measure(); return }
        const m = await vault.meta()
        if (m.previous !== previous) throw new StaleLibrary()
        await vault.switchTo(previous, m.revision)
        reload()
    }
    async function protect() {
        persistent = await navigator.storage.persist()
        status = persistent ? t('저장 공간 보호가 허용됐어요.', 'Persistent storage granted.') :
            t('브라우저가 보호를 허용하지 않았어요. 홈 화면에서 열고 백업을 받아 두세요.', 'Persistence was not granted. Try opening from the Home Screen and make a backup.')
    }
</script>

<div class="web" data-testid="web-storage">
    <header><span class="web-kicker">RISUPOST WEB</span>
        <h1>{t('이 기기 저장 및 백업', 'Local storage & backup')}</h1>
    </header>
    <section>
        <h2><HardDriveIcon size={18}/>{t('이 브라우저의 대화와 설정', 'This browser’s library')}</h2>
        <div class="stats">
            <strong>{librarySize == null ? '…' : format(librarySize)}</strong>
            {#if space != null}<span>{t('사용 가능한 공간 약 ', 'Available estimate ')}{format(space)}</span>{/if}
        </div>
        <div class="line">
            <WebStatus inline/>
            {#if $offlineState.status === 'update'}
                <button disabled={locked || !!preview} data-testid="web-update" onclick={() => run(async () => { await checkpoint(); await applyWebUpdate() })}>{t('저장 후 업데이트', 'Save and update')}</button>
            {:else if $offlineState.status === 'unavailable'}
                <button disabled={busy} onclick={registerOffline}>{t('다시 받기', 'Retry')}</button>
            {/if}
        </div>
        <p>{t('사이트 데이터를 지우거나 기기 공간이 부족하면 대화를 잃을 수 있어요. 중요한 대화는 파일로 보관하세요.', 'Clearing site data or running low on storage can remove your chats. Keep a separate backup.')}</p>
        {#if persistent}
            <span class="tag"><ShieldCheckIcon size={15}/>{t('브라우저 저장 공간 보호 사용 중', 'Persistent storage granted')}</span>
        {:else if navigator.storage?.persist}
            <button disabled={locked || !!preview} onclick={() => run(protect)}><ShieldCheckIcon size={16}/>{t('저장 공간 보호 요청', 'Request persistent storage')}</button>
        {/if}
    </section>
    <section>
        <h2><ArchiveIcon size={18}/>{t('백업 파일', 'Backups')}</h2>
        <div class="modes">
            <button aria-pressed={mode === 'save'} disabled={busy || !!preview} onclick={() => select('save')}>{t('내보내기', 'Export')}</button>
            <button aria-pressed={mode === 'load'} disabled={busy || !!preview} onclick={() => select('load')} data-testid="web-restore">{t('가져오기', 'Restore')}</button>
        </div>
        {#if generating}<p role="status">{t('답변 생성이 끝나면 사용할 수 있어요.', 'Wait for the reply to finish.')}</p>{/if}
        {#if preview}
            <div class="panel" data-testid="web-preview">
                <strong>{t('파일 확인 완료', 'Backup verified')}</strong>
                <span>{t('캐릭터 ', 'Characters ')}{preview.characters} · {t('채팅 ', 'Chats ')}{preview.chats} · {t('메시지 ', 'Messages ')}{preview.messages}</span>
                <p>{t('현재 대화와 설정을 통째로 교체해요. 바로 전 데이터 한 벌만 보관되고 더 오래된 복원본은 지워져요. 본인이 신뢰하는 파일만 여세요.', 'This replaces all current data, including settings. Only one previous library is kept. Any older copy will be deleted. Only open a trusted backup.')}</p>
                <div class="line"><button disabled={busy} onclick={() => run(cancel)}>{t('취소', 'Cancel')}</button>
                    <button class="action" data-testid="web-apply" disabled={locked} onclick={() => run(replace)}>{t('교체하고 다시 열기', 'Replace and reopen')}</button></div>
            </div>
        {:else if link}
            <a class="action" data-testid="web-download" href={link} {download}><DownloadIcon size={17}/>{t('백업 파일 저장', 'Download backup')}</a>
            <button disabled={busy} onclick={() => { resetFile(); clear() }}>{t('완료', 'Done')}</button>
        {:else}
            {#if mode === 'load'}
                <p>{t('웹판 .risuweb 또는 일반 .bin 백업을 선택하세요. 검사 후 직접 확인해야 교체돼요.', 'Choose a .risuweb file or a plain .bin backup. You can check its contents before replacing anything.')}</p>
                <input type="file" data-testid="web-file" aria-label={t('백업 파일', 'Backup file')} bind:this={picker}
                    disabled={busy} onchange={() => { clear(); password = ''; file = picker.files?.[0] ?? null }}/>
                {#if legacy}<p>{t('일반 .bin에서는 외부 플러그인을 꺼 둡니다. 계정 암호화 백업은 지원하지 않아요.', 'Plugins from a .bin backup start disabled. Account-encrypted backups are unsupported.')}</p>{/if}
            {:else}
                <p>{t('캐릭터·대화·이미지·플러그인·API 키가 포함돼요. 8자 이상의 긴 비밀번호를 정하세요. 잊으면 복원할 수 없어요.', 'Includes characters, messages, images, plugins and API keys. Use a long password of at least 8 characters. Lost passwords cannot be recovered.')}</p>
            {/if}
            {#if !legacy}
                <label>{t('백업 비밀번호', 'Backup password')}<input type="password" data-testid="web-password" disabled={busy}
                    autocomplete={mode === 'save' ? 'new-password' : 'off'} bind:value={password}/></label>
            {/if}
            {#if mode === 'save'}
                <label>{t('비밀번호 확인', 'Repeat password')}<input type="password" data-testid="web-repeat" disabled={busy} autocomplete="new-password" bind:value={repeat}/></label>
                {#if repeat && password !== repeat}<p>{t('두 비밀번호가 달라요.', 'Passwords do not match.')}</p>{/if}
                <button class="action" data-testid="web-encrypt" disabled={locked || password.length < 8 || password !== repeat} onclick={() => run(save)}>
                    <DownloadIcon size={16}/>{t('암호화 백업 만들기', 'Create encrypted backup')}</button>
            {:else}
                <button class="action" data-testid="web-inspect" disabled={locked || !file || (!legacy && !password)} onclick={() => run(inspect)}>
                    <FileUpIcon size={16}/>{t('파일 검사하기', 'Inspect backup')}</button>
            {/if}
        {/if}
        {#if status}<p role="status">{status}{busy && progress ? ' · ' + progress + '%' : ''}</p>{/if}
        {#if error}<p class="failure" role="alert">{error}</p>{/if}
        {#if previous && !preview}
            <div class="line"><button data-testid="web-revert" disabled={locked} onclick={() => run(() => revert())}><RotateCcwIcon size={15}/>{t('이전 데이터로 전환', 'Switch back')}</button>
                <button disabled={locked} onclick={() => run(() => revert(true))}>{t('이전 데이터 삭제', 'Remove previous data')}</button></div>
        {/if}
    </section>
    <section>
        <h2><ShareIcon size={17}/>{t('아이폰에서 앱처럼 열기', 'Install on iPhone')}</h2>
        <p>{t('Safari에서 공유 → 홈 화면에 추가 → 추가를 누르세요. ‘웹 앱으로 열기’가 보이면 켜 두세요. 앱과 탭의 대화가 분리될 수 있어요. 옮길 때는 백업을 사용하세요.', 'In Safari choose Share → Add to Home Screen → Add. Leave Open as Web App on if shown. The app and browser can have separate libraries. Transfer with a backup.')}</p>
        <h2><WifiIcon size={17}/>{t('모델 연결과 오프라인', 'Models and offline use')}</h2>
        <p>{t('기존 대화는 앱 저장 후 오프라인으로 열 수 있어요. 답변·삽화 생성은 인터넷과 HTTPS 브라우저 요청(CORS)을 허용하는 API가 필요해요. 처음 쓰는 일부 기능도 연결이 필요합니다.', 'Open saved chats offline once the app is cached. Replies and images require internet and an API that allows direct HTTPS browser requests (CORS). Some tools need internet on first use.')}</p>
        <p>{t('화면을 닫으면 생성이 중단될 수 있어요. 두 기기 자동 동기화와 백그라운드 생성은 서버 연결판을 사용하세요.', 'Closing the app can interrupt a reply. Use a server-backed installation for automatic sync or background generation.')}</p>
        <p class="links">
            <a href={t("https://github.com/skylight0331/RisuPost/blob/main/docs/ko/web.md", "https://github.com/skylight0331/RisuPost/blob/main/docs/en/web.md")} target="_blank" rel="noopener noreferrer">{t("웹 사용법", "Web guide")}</a>
            <a href="https://github.com/skylight0331/RisuPost" target="_blank" rel="noopener noreferrer">{t('소스 코드와 라이선스', 'Source and license')}</a>
        </p>
    </section>
</div>

<style>
    .web { --ink:var(--risu-theme-textcolor); --line:color-mix(in srgb,var(--ink) 15%,transparent); --paper:color-mix(in srgb,var(--ink) 4%,transparent); display:grid; grid-template-columns:minmax(0,1fr); gap:14px; line-height:1.55; font-size:.9rem; word-break:keep-all; overflow-wrap:anywhere; padding:0 0 calc(20px + env(safe-area-inset-bottom)) }
    .web-kicker { font-size:.7rem; font-weight:700; letter-spacing:.14em; color:color-mix(in srgb,#de3b67 65%,var(--ink)) }
    h1 { font-size:1.5rem; font-weight:750; letter-spacing:-.05em }
    h2,.tag,.line,.stats { display:flex; align-items:center; gap:8px }
    .line,.stats { justify-content:space-between; flex-wrap:wrap }
    .stats { align-items:baseline }
    .stats strong { font-size:1.55rem; letter-spacing:-.05em }
    .stats span,p,.tag { font-size:.83rem; color:color-mix(in srgb,var(--ink) 65%,var(--risu-theme-textcolor2)) }
    h2 { font-size:1rem; font-weight:670; letter-spacing:-.025em }
    p+h2 { margin-top:10px }
    section,.panel { background:var(--paper); padding:clamp(13px,3vw,21px); border-radius:16px; border:1px solid var(--line); display:flex; flex-direction:column; gap:12px; min-width:0 }
    label { display:grid; gap:4px; font-size:.83rem }
    input,button,.action { border:1px solid var(--line); border-radius:11px; min-height:44px; padding:8px 13px; min-width:0; font-weight:560 }
    input { background:var(--risu-theme-bgcolor); font-size:16px; width:100%; font-weight:400 }
    input[type=file] { font-size:.85rem }
    input::file-selector-button { margin-right:10px; border:0; border-radius:6px; padding:4px 8px; background:var(--paper); cursor:pointer }
    button,.action { display:flex; align-items:center; justify-content:center; gap:7px; cursor:pointer; font-size:.84rem }
    button:disabled { opacity:.55; cursor:default }
    button:not(:disabled):hover { background:var(--paper) }
    .modes { display:grid; grid-template-columns:1fr 1fr; gap:4px; padding:4px; background:var(--paper); border-radius:12px }
    .modes button { border:0; min-height:39px; padding:5px }
    .modes [aria-pressed=true] { background:var(--risu-theme-bgcolor); box-shadow:0 1px 5px #0001; color:var(--ink) }
    .action { background:#b42348; color:white; text-decoration:none; font-size:.9rem }
    .action:not(:disabled):hover { background:#a51c40 }
    .links { display:flex; flex-wrap:wrap; column-gap:16px }
    .links a { display:inline-flex; align-items:center; text-decoration:underline; text-underline-offset:4px; min-height:44px }
    .failure { padding:10px; border-radius:9px; background:#b423481a; border:1px solid #b4234860; color:var(--ink) }
    .web :global(svg) { flex:none }
    @media(max-width:420px) { .line button { flex-grow:1 } }
</style>
