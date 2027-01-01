<script lang="ts">
    import { onMount } from 'svelte'
    import { ArchiveIcon, ShieldCheckIcon, HardDriveIcon, ShareIcon, WifiIcon, DownloadIcon, FileUpIcon, RotateCcwIcon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { offlineState, registerOffline, applyWebUpdate, restoreRequested } from 'src/ts/web/offline'
    import { vault, StaleLibrary } from 'src/ts/web/vault'
    import { exportLibrary, prepareRestore, type RestorePlan, BadBackup } from 'src/ts/web/backup'
    import { BackupDetailError, EncryptedBackupError } from 'src/ts/web/legacy'
    import { isAnyGenerating, preparingGenerations } from 'src/ts/process/generationState'
    import { flushSaves } from 'src/ts/storage/saveLoop.svelte'
    import { checkpointChatDraft } from 'src/ts/storage/chatDraft'
    import { suppressUnloadPrompt } from 'src/preload'
    import WebStatus from './WebStatus.svelte'
    import CloudSyncSection from 'src/lib/Setting/Pages/CloudSyncSection.svelte'

    const t = (a: string, b: string) => DBState.db.language === 'ko' ? a : b
    let mode = $state<'save' | 'load'>('save')
    let busy = $state(false)
    let error = $state('')
    let status = $state('')
    let progress = $state(0)
    let password = $state('')
    let repeat = $state('')
    let file: File = $state.raw(null)
    let sniffedLegacy = $state<boolean | null>(null)
    let picker = $state<HTMLInputElement>()
    let previous = $state('')
    let preview: RestorePlan = $state.raw(null)
    let librarySize = $state<number>()
    let space = $state<number>()
    let persistent = $state(false)
    let link = $state('')
    let download = $state('')
    let disposed = false
    // Detect .risuweb vs legacy .bin / .risubackup by magic header as well as filename, so
    // renamed .bin files (e.g. .bin.download) aren't sent to AES-GCM decrypt().
    const legacy = $derived(mode === 'load' && (sniffedLegacy ?? /\.(?:bin|risubackup|risudat)$/i.test(file?.name ?? '')))
    const largeLegacy = $derived(legacy && (file?.size ?? 0) >= 2 * 1024 * 1024 * 1024)
    const generating = $derived($isAnyGenerating || $preparingGenerations.size > 0)
    const locked = $derived(generating || busy)
    const format = (n: number) => n < 1_048_576 ? Math.ceil(n / 1024) + ' KB' : n < 1_073_741_824 ? (n / 1_048_576).toFixed(1) + ' MB' : (n / 1_073_741_824).toFixed(2) + ' GB'

    async function sniffBackupKind(selected: File | null) {
        sniffedLegacy = null
        if (!selected) return
        try {
            const head = new Uint8Array(await selected.slice(0, 15).arrayBuffer())
            if (file !== selected) return
            const text = new TextDecoder().decode(head)
            if (text === 'RisuPost-Web-1\n') {
                sniffedLegacy = false
                return
            }
            if (/\.(?:bin|risubackup|risudat)$/i.test(selected.name)) {
                sniffedLegacy = true
                return
            }
            // Check raw RisuSave header (\0RISUSAVE\0 or RISUSAVE\0) or plausible .bin entry header.
            if (text.startsWith('\0RISUSAVE\0') || text.startsWith('RISUSAVE\0')) {
                sniffedLegacy = true
                return
            }
            if (head.byteLength >= 8) {
                const nameLen = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(0, true)
                if (nameLen >= 1 && nameLen <= 4096 && head[4] >= 0x20 && head[4] <= 0x7e) {
                    sniffedLegacy = true
                }
            }
        } catch { /* fall back to filename */ }
    }

    function resetFile() {
        if (link) URL.revokeObjectURL(link)
        link = ''
        password = repeat = ''
        file = null
        sniffedLegacy = null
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

    function describeError(e: unknown): string {
        if (e instanceof EncryptedBackupError) {
            return t(
                'RisuAI 웹에서 암호화된 백업(encryption.risudat)은 직접 불러올 수 없어요. 데스크톱/서버 버전의 RisuAI 계정 가져오기 기능을 이용해 주세요.',
                'Encrypted backups exported from RisuAI web (encryption.risudat) cannot be imported directly. Use RisuAI Account Import in the desktop or server edition.',
            )
        }
        if (e instanceof BackupDetailError) {
            switch (e.code) {
                case 'memory_limit':
                    return t(
                        '파일이 너무 커서 브라우저 메모리 한도를 초과했어요. 수 GB 이상의 대용량 백업은 PC·모바일 설치판 또는 개인용 웹 서버(RisuPost-Web)에서 복원해 주세요.',
                        'This backup exceeded browser memory limits. For multi-GB backups, restore using the desktop/mobile app or the personal web server (RisuPost-Web).',
                    )
                case 'entry_too_large':
                    return t(
                        '백업 안의 단일 항목이 브라우저 처리 한도(1 GB)를 넘어요. 대용량 백업은 PC·모바일 설치판 또는 RisuPost-Web을 이용해 주세요.',
                        'A single entry in this backup exceeds the 1 GB browser limit. Use the desktop/mobile app or RisuPost-Web instead.',
                    )
                case 'inlay_too_large':
                    return t(
                        '백업 안의 삽화·첨부 파일이 브라우저 처리 한도(128 MB)를 넘어요. PC·모바일 설치판 또는 RisuPost-Web을 이용해 주세요.',
                        'An inlay attachment exceeds the 128 MB browser limit. Use the desktop/mobile app or RisuPost-Web instead.',
                    )
                case 'group_unsupported':
                    return t(
                        '그룹 채팅이 포함된 백업은 단독 웹판에서 아직 지원하지 않아요. PC·모바일 설치판 또는 RisuPost-Web을 이용해 주세요.',
                        'Backups containing group chats are not supported in the standalone web edition yet. Use the desktop/mobile app or RisuPost-Web.',
                    )
                case 'archived_unsupported':
                    return t(
                        '비활성화(보관) 캐릭터가 분리된 백업이에요. PC·모바일 설치판에서 복원하거나 최신 RisuPost에서 전체 백업을 다시 내보내 주세요.',
                        'This backup contains non-inlined archived characters. Restore it in the desktop/mobile app or export a fresh full backup from RisuPost.',
                    )
                case 'cold_storage_missing':
                    return t(
                        '콜드스토리지에 보관된 채팅·캐릭터 데이터가 백업 파일에 빠져 있어요. 원본 앱에서 콜드스토리지 포함 전체 백업으로 다시 내보내거나 PC 설치판에서 확인해 주세요.',
                        'Cold-storage chat or character data referenced by this backup is missing from the file. Re-export a full backup with cold storage or inspect it in the desktop app.',
                    )
                case 'remote_missing':
                    return t(
                        '외부 블록(remotes) 데이터가 백업 파일에 빠져 있어요. 전체 백업을 다시 내보내거나 PC 설치판에서 복원해 주세요.',
                        'External block files (remotes) referenced by this backup are missing. Re-export a full backup or restore in the desktop app.',
                    )
                case 'chat_stub':
                    return t(
                        '채팅 본문이 포함되지 않은 부분 백업이에요. 전체 백업(.bin) 파일을 선택해 주세요.',
                        'This backup contains placeholder chats without full message bodies. Choose a full .bin backup.',
                    )
                case 'missing_database':
                    return t(
                        '데이터베이스(database.risudat 또는 스트림 백업)가 들어 있지 않은 파일이에요. 올바른 .bin / .risubackup 전체 백업인지 확인하세요.',
                        'This archive does not contain a database (database.risudat or stream backup). Make sure you selected a valid .bin / .risubackup full backup.',
                    )
                case 'unsupported_entry':
                    return t(
                        `단독 웹판에서 지원하지 않는 백업 항목(${e.detail ?? '알 수 없음'})이 들어 있어요. PC·모바일 설치판 또는 RisuPost-Web에서 복원해 주세요.`,
                        `This backup contains an unsupported archive entry (${e.detail ?? 'unknown'}). Restore it in the desktop/mobile app or RisuPost-Web.`,
                    )
                case 'duplicate_entry':
                    return t(
                        `백업 파일 안에 중복된 항목(${e.detail ?? ''})이 있어요. 원본 앱에서 백업을 다시 내보내 보세요.`,
                        `This backup contains a duplicate entry (${e.detail ?? ''}). Try exporting a fresh backup from the source app.`,
                    )
                default:
                    return t(
                        `백업 파일을 읽지 못했어요(${e.detail || e.message}). 파일이 손상되었거나 대용량으로 브라우저 읽기에 실패했을 수 있어요. 수 GB 이상 백업은 PC 설치판 또는 RisuPost-Web을 권장해요.`,
                        `Could not read this backup (${e.detail || e.message}). The file may be damaged or too large for browser import; use the desktop app or RisuPost-Web for multi-GB backups.`,
                    )
            }
        }
        if (e instanceof BadBackup) {
            return t('파일을 확인하지 못했어요. 백업 형식과 비밀번호를 확인하세요.', 'Check the file format and password.')
        }
        if ((e as Error)?.name === 'QuotaExceededError') {
            return t(
                '브라우저 저장 공간이 부족해요. 기존 데이터는 그대로입니다. 수 GB 이상의 대용량 백업은 PC·모바일 설치판 또는 개인용 웹 서버(RisuPost-Web)를 이용해 주세요.',
                'Browser storage quota is full. Your current data is unchanged. Use the desktop/mobile app or RisuPost-Web for multi-GB backups.',
            )
        }
        if (e instanceof StaleLibrary) {
            return t('작업 중 데이터가 변경됐어요. 현재 데이터를 유지했으니 다른 작업이 끝난 뒤 다시 시도하세요.', 'Data changed during this operation. Nothing was replaced. Try again once other work finishes.')
        }
        return t('완료하지 못했어요. 저장 공간과 파일을 확인하고 다시 시도하세요.', 'Could not finish. Check available space and the file, then try again.')
    }

    async function run(action: () => Promise<void>) {
        if (locked) return
        clear()
        busy = true
        try { await action() }
        catch (e) {
            status = ''
            error = describeError(e)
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
        <h1>{t('저장 · 백업 · 동기화', 'Storage · Backup · Sync')}</h1>
    </header>
    <section class="sync-guide">
        <h2><WifiIcon size={18}/>{t('PC와 이어 쓰기 · 기기 동기화가 안 보이나요?', 'Connect with PC · Looking for Device Sync?')}</h2>
        <p>{t('이 단독 웹판은 브라우저 안에 데이터를 따로 저장하므로 앱 전용 ‘두 기기 동기화’ 메뉴가 없어요. 사용 방식에 맞춰 아래 방법 중 하나를 고르세요.', 'This standalone web edition stores data locally inside your browser and does not include the app-only Two-Device Sync menu. Choose the option that fits your setup:')}</p>
        <ul class="guide-list">
            <li><strong>{t('iPhone/iPad Safari에서 PC 대화를 바로 이어 쓰기 (설치 불필요)', 'Use your PC library live from iPhone/iPad Safari (no iOS install needed)')}</strong> — {t('PC 앱의 설정 → 기기 동기화 → 원클릭 기기 연결 마법사(‘PC 데이터 → 폰/아이패드’) 또는 휴대폰 서버 아래 ‘PC를 서버로 두고 iPhone·다른 브라우저에서 열기’로 주소·QR을 열어 접속하세요.', 'In the PC app, open Settings → Device Sync → One-Click Connection Wizard ("PC data → Phone/iPad") or Phone Server → "Host on this PC for iPhone or another browser", then scan the QR or open that URL in Safari.')}</li>
            <li><strong>{t('이 단독 웹판 자체를 여러 기기와 맞추기', 'Sync this standalone web edition across devices')}</strong> — {t('아래 ‘클라우드 암호화 동기화(WebDAV · S3 / R2)’ 또는 백업 파일(.risuweb)을 사용하세요.', 'Use Encrypted Cloud Sync (WebDAV · S3 / R2) below or transfer an encrypted .risuweb backup.')}</li>
            <li><strong>{t('오프라인 두 기기 동기화', 'Offline Two-Device Sync')}</strong> — {t('양쪽 기기 모두 설치판(Windows·macOS·Linux·Android·iOS 앱 또는 개인용 웹 서버 RisuPost-Web)을 실행할 때 사용할 수 있어요.', 'Requires an installed app (Windows/macOS/Linux/Android/iOS) or personal server (RisuPost-Web) on both sides.')}</li>
        </ul>
    </section>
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
                    disabled={busy} onchange={() => { clear(); password = ''; file = picker.files?.[0] ?? null; void sniffBackupKind(file) }}/>
                {#if legacy}<p>{t('일반 .bin에서는 외부 플러그인을 꺼 둡니다. 계정 암호화 백업은 지원하지 않아요.', 'Plugins from a .bin backup start disabled. Account-encrypted backups are unsupported.')}</p>{/if}
                {#if largeLegacy}<p>{t('2 GB 이상의 대용량 .bin 백업은 브라우저 메모리·저장 공간 한도에 걸릴 수 있어요. 실패하면 PC·모바일 설치판이나 개인용 웹 서버(RisuPost-Web)에서 복원해 주세요.', 'Large .bin backups (2 GB+) can exceed browser memory or storage limits. If import fails, restore using the desktop/mobile app or RisuPost-Web.')}</p>{/if}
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
        <CloudSyncSection />
    </section>
    <section>
        <h2><ShareIcon size={17}/>{t('아이폰에서 앱처럼 열기', 'Install on iPhone')}</h2>
        <p>{t('Safari에서 공유 → 홈 화면에 추가 → 추가를 누르세요. ‘웹 앱으로 열기’가 보이면 켜 두세요. 앱과 탭의 대화가 분리될 수 있어요. 옮길 때는 백업을 사용하세요.', 'In Safari choose Share → Add to Home Screen → Add. Leave Open as Web App on if shown. The app and browser can have separate libraries. Transfer with a backup.')}</p>
        <h2><WifiIcon size={17}/>{t('모델 연결과 오프라인', 'Models and offline use')}</h2>
        <p>{t('기존 대화는 앱 저장 후 오프라인으로 열 수 있어요. 답변·삽화 생성은 인터넷과 HTTPS 브라우저 요청(CORS)을 허용하는 API가 필요해요. 처음 쓰는 일부 기능도 연결이 필요합니다.', 'Open saved chats offline once the app is cached. Replies and images require internet and an API that allows direct HTTPS browser requests (CORS). Some tools need internet on first use.')}</p>
        <p>{t('화면을 닫으면 생성이 중단될 수 있어요. 두 기기 자동 동기화와 백그라운드 생성은 서버 연결판을 사용하세요.', 'Closing the app can interrupt a reply. Use a server-backed installation for automatic sync or background generation.')}</p>
        <p>{t('이 웹판은 브라우저에 데이터를 단독 저장하므로 설정에 ‘기기 동기화’ 메뉴가 없어요. PC의 대화를 iPhone Safari에서 실시간으로 이어 쓰려면 PC 앱의 설정 → 기기 동기화 → 휴대폰 서버 아래 ‘PC를 서버로 두고 iPhone·다른 브라우저에서 열기’(또는 개인용 웹 서버 RisuPost-Web)로 접속하세요.', 'This standalone web edition stores data only in this browser, so it has no Device Sync menu. To open your PC library live from iPhone Safari, enable "Host on this PC for iPhone or another browser" under Settings → Device sync → Phone server in the PC app (or run RisuPost-Web).')}</p>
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
    .sync-guide { border-color:color-mix(in srgb,#de3b67 32%,var(--line)) }
    .guide-list { margin:0; padding-left:18px; display:grid; gap:6px; font-size:.82rem; color:color-mix(in srgb,var(--ink) 75%,var(--risu-theme-textcolor2)) }
    .guide-list strong { color:var(--ink) }
    .web :global(svg) { flex:none }
    @media(max-width:420px) { .line button { flex-grow:1 } }
</style>
