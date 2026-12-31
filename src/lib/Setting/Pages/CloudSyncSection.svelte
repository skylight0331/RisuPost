<script lang="ts">
    import { onDestroy, onMount } from 'svelte'
    import {
        CloudIcon,
        UploadCloudIcon,
        DownloadCloudIcon,
        RefreshCwIcon,
        SquareIcon,
        Trash2Icon,
        LockIcon,
        CheckCircle2Icon,
        AlertTriangleIcon,
        XCircleIcon,
        CopyIcon,
    } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { standaloneWeb } from 'src/ts/web/standalone'
    import { forageStorage, downloadFile, flushSaves } from 'src/ts/globalApi.svelte'
    import { reportMobileWork } from 'src/ts/native/shell'
    import { alertConfirm, notifyError, notifyInfo, notifySuccess } from 'src/ts/alert'
    import {
        buildR2CorsSnippet,
        deleteRemoteBackup,
        describeCloudSyncError,
        downloadEncryptedBackup,
        listRemoteBackups,
        loadCloudSyncConfig,
        saveCloudSyncConfig,
        testCloudConnection,
        uploadEncryptedBackup,
        validateCloudConfig,
        type CloudSyncConfig,
        type CloudSyncDiagnosis,
        type CloudTestStep,
        type RemoteBackupItem,
    } from 'src/ts/sync/cloudSync'

    const ko = $derived(DBState.db.language === 'ko')

    const initial = loadCloudSyncConfig()
    let cfg = $state<CloudSyncConfig>(initial)
    let passphrase = $state(initial.rememberPassphrase ? (initial.savedPassphrase ?? '') : '')
    let busy = $state(false)
    let statusMsg = $state('')
    let uploadPct = $state<number | null>(null)
    let diagnosis = $state<CloudSyncDiagnosis | null>(null)
    let testSteps = $state<CloudTestStep[]>([])
    let testWarnings = $state<string[]>([])
    let showCorsHelp = $state(false)
    let copiedCors = $state(false)
    let items = $state<RemoteBackupItem[]>([])
    let tested = $state(false)
    let activeCtrl = $state.raw<AbortController | null>(null)

    const corsSnippet = $derived(buildR2CorsSnippet())

    function isAbortError(err: unknown): boolean {
        return err instanceof DOMException && err.name === 'AbortError'
    }

    function cancelActive() {
        activeCtrl?.abort()
    }

    function switchProvider(next: 'webdav' | 's3') {
        if (cfg.provider === next || busy) return
        cfg.provider = next
        items = []
        tested = false
        statusMsg = ''
        testSteps = []
        testWarnings = []
        diagnosis = null
        persist()
    }

    onDestroy(() => {
        activeCtrl?.abort()
    })

    function persist() {
        cfg.savedPassphrase = cfg.rememberPassphrase ? passphrase : undefined
        saveCloudSyncConfig(cfg)
    }

    function fmtBytes(n: number): string {
        if (n < 1024) return `${n} B`
        if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
        return `${(n / 1024 / 1024).toFixed(1)} MB`
    }

    function stepLabel(id: CloudTestStep['id']): string {
        switch (id) {
            case 'config': return ko ? '설정 확인' : 'Config'
            case 'list': return ko ? '목록 조회 (GET)' : 'List (GET)'
            case 'write': return ko ? '임시 업로드 (PUT)' : 'Write (PUT)'
            case 'read': return ko ? '다운로드 검증 (GET)' : 'Read (GET)'
            case 'delete': return ko ? '임시 삭제 (DELETE)' : 'Delete (DELETE)'
            case 'multipart': return ko ? '대용량 분할 (POST/ETag)' : 'Multipart (POST/ETag)'
        }
    }

    async function copyCorsJson() {
        try {
            await navigator.clipboard.writeText(corsSnippet)
            copiedCors = true
            setTimeout(() => { copiedCors = false }, 2000)
        } catch {
            notifyError(ko ? '클립보드 복사에 실패했습니다.' : 'Failed to copy to clipboard.')
        }
    }

    async function runConnectionTest() {
        if (busy) return
        persist()
        busy = true
        diagnosis = null
        testSteps = []
        testWarnings = []
        uploadPct = null
        statusMsg = ko
            ? '연결을 실제 업로드·다운로드·삭제 단계까지 검증하는 중…'
            : 'Verifying list, upload, download, and delete…'
        try {
            const res = await testCloudConnection(cfg, { ko })
            testSteps = res.steps
            testWarnings = res.warnings
            items = res.items
            tested = res.ok
            if (res.ok) {
                statusMsg = ko
                    ? `전체 검증 통과 · 암호화 백업 ${items.length}개`
                    : `Full verification passed · ${items.length} encrypted backup(s)`
                if (res.warnings.length && cfg.provider === 's3') showCorsHelp = true
            } else {
                statusMsg = ''
                if (res.error) {
                    diagnosis = describeCloudSyncError(res.error, ko, cfg)
                    if (diagnosis.suggestR2Cors) showCorsHelp = true
                }
            }
        } catch (e) {
            diagnosis = describeCloudSyncError(e, ko, cfg)
            if (diagnosis.suggestR2Cors) showCorsHelp = true
            statusMsg = ''
        } finally {
            busy = false
        }
    }

    async function refreshListOnly() {
        if (busy) return
        persist()
        busy = true
        diagnosis = null
        uploadPct = null
        const ctrl = (activeCtrl = new AbortController())
        statusMsg = ko ? '원격 백업 목록을 불러오는 중…' : 'Refreshing remote backup list…'
        try {
            items = await listRemoteBackups(cfg, globalThis.fetch, ctrl.signal)
            tested = true
            statusMsg = ko
                ? `목록 새로고침 완료 · 암호화 백업 ${items.length}개`
                : `Refreshed · ${items.length} encrypted backup(s)`
        } catch (e) {
            if (isAbortError(e)) {
                statusMsg = ''
                notifyInfo(ko ? '요청을 취소했습니다.' : 'Request cancelled.')
            } else {
                diagnosis = describeCloudSyncError(e, ko, cfg)
                if (diagnosis.suggestR2Cors) showCorsHelp = true
                statusMsg = ''
            }
        } finally {
            activeCtrl = null
            busy = false
        }
    }

    async function uploadSnapshot() {
        if (busy) return
        if (passphrase.length < 8) {
            diagnosis = {
                title: ko ? '종단간 암호화 비밀번호를 8자 이상 입력하세요.' : 'Enter an encryption passphrase of at least 8 characters.',
                hints: [],
            }
            return
        }
        try {
            validateCloudConfig(cfg)
        } catch (e) {
            diagnosis = describeCloudSyncError(e, ko, cfg)
            return
        }
        persist()
        busy = true
        diagnosis = null
        uploadPct = 0
        const ctrl = (activeCtrl = new AbortController())
        reportMobileWork(true)
        try {
            let payload: Uint8Array | Blob
            const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-').replace('T', '_')
            let name: string
            let alreadyEncrypted = false
            const uploadBasePct = standaloneWeb ? 40 : 20
            if (standaloneWeb) {
                statusMsg = ko ? '로컬 라이브러리를 암호화 패키징하는 중…' : 'Encrypting & packaging browser library…'
                const { vault } = await import('src/ts/web/vault')
                const { exportLibrary } = await import('src/ts/web/backup')
                const blob = await exportLibrary(vault, passphrase, (done, total) => {
                    const pct = total > 0 ? Math.min(40, Math.round((done / total) * 40)) : 10
                    uploadPct = pct
                    statusMsg = ko
                        ? `로컬 라이브러리 패키징 중… (${fmtBytes(done)} / ${fmtBytes(total)})`
                        : `Packaging browser library… (${fmtBytes(done)} / ${fmtBytes(total)})`
                })
                ctrl.signal.throwIfAborted()
                // Pass Blob directly so large multipart uploads slice on demand without doubling RAM.
                payload = blob
                name = `risupost-${stamp}.risuweb`
                alreadyEncrypted = true
            } else {
                statusMsg = ko ? '서버 데이터베이스 백업을 준비하는 중…' : 'Exporting server backup…'
                await flushSaves()
                const res = await forageStorage.authFetch('/api/backup/export', { signal: ctrl.signal }, true, false)
                if (!res.ok) throw new Error(`Backup export HTTP ${res.status}`)
                payload = new Uint8Array(await res.arrayBuffer())
                name = `risupost-${stamp}.bin.rpcs`
            }
            const result = await uploadEncryptedBackup(
                cfg,
                name,
                payload,
                passphrase,
                globalThis.fetch,
                alreadyEncrypted,
                {
                    signal: ctrl.signal,
                    onProgress: (p) => {
                        if (p.phase === 'encrypt') {
                            uploadPct = Math.max(uploadPct ?? 0, 15)
                            statusMsg = ko ? 'AES-256-GCM 암호화 중…' : 'Encrypting (AES-256-GCM)…'
                        } else if (p.phase === 'upload') {
                            const ratio = p.total > 0 ? p.loaded / p.total : 0
                            const nextPct = Math.min(98, Math.round(uploadBasePct + ratio * (98 - uploadBasePct)))
                            uploadPct = Math.max(uploadPct ?? 0, nextPct)
                            statusMsg = p.totalParts && p.totalParts > 1
                                ? (ko
                                    ? `분할 업로드 중… (${p.part ?? 0}/${p.totalParts} 파트 · ${fmtBytes(p.loaded)} / ${fmtBytes(p.total)})`
                                    : `Multipart uploading… (part ${p.part ?? 0}/${p.totalParts} · ${fmtBytes(p.loaded)} / ${fmtBytes(p.total)})`)
                                : (ko
                                    ? `클라우드에 업로드 중… (${fmtBytes(p.total)})`
                                    : `Uploading encrypted backup… (${fmtBytes(p.total)})`)
                        } else if (p.phase === 'complete') {
                            uploadPct = 99
                            statusMsg = ko ? '업로드 마무리 중…' : 'Finalizing upload…'
                        }
                    },
                },
            )
            uploadPct = 100
            statusMsg = ko
                ? `업로드 완료: ${result.name} (${fmtBytes(result.bytes)})`
                : `Uploaded ${result.name} (${fmtBytes(result.bytes)})`
            notifySuccess(statusMsg)
            items = await listRemoteBackups(cfg).catch(() => items)
            tested = true
        } catch (e) {
            if (isAbortError(e)) {
                statusMsg = ''
                notifyInfo(ko ? '백업 업로드를 취소했습니다.' : 'Backup upload cancelled.')
            } else {
                diagnosis = describeCloudSyncError(e, ko, cfg)
                if (diagnosis.suggestR2Cors) showCorsHelp = true
                statusMsg = ''
                notifyError(diagnosis.title)
            }
        } finally {
            activeCtrl = null
            reportMobileWork(false)
            uploadPct = null
            busy = false
        }
    }

    async function downloadAndRestore(item: RemoteBackupItem) {
        if (busy) return
        const isWebArchive = item.name.endsWith('.risuweb')
        if (!isWebArchive && passphrase.length < 8) {
            diagnosis = {
                title: ko ? '복호화할 비밀번호를 8자 이상 입력하세요.' : 'Enter the decryption passphrase (8+ chars).',
                hints: [],
            }
            return
        }
        busy = true
        diagnosis = null
        const ctrl = (activeCtrl = new AbortController())
        statusMsg = isWebArchive
            ? (ko ? `${item.name} 다운로드 중…` : `Downloading ${item.name}…`)
            : (ko ? `${item.name} 다운로드 및 복호화 중…` : `Downloading & decrypting ${item.name}…`)
        reportMobileWork(true)
        try {
            const plain = await downloadEncryptedBackup(cfg, item.name, passphrase, globalThis.fetch, ctrl.signal)
            const outName = isWebArchive ? item.name : (item.name.replace(/\.rpcs$/i, '') || 'risupost-cloud-backup.bin')
            await downloadFile(outName, plain)
            statusMsg = isWebArchive
                ? (ko
                    ? `다운로드 완료! ${outName} (${fmtBytes(plain.length)})을 저장했습니다. 웹 저장 관리(복원)에서 바로 불러올 수 있어요.`
                    : `Downloaded ${outName} (${fmtBytes(plain.length)}). Restore it via Web Storage Backup Import.`)
                : (ko
                    ? `복호화 완료! ${outName} (${fmtBytes(plain.length)})을 저장했습니다. 로컬 백업 불러오기에서 바로 복원할 수 있어요.`
                    : `Decrypted & saved ${outName} (${fmtBytes(plain.length)}). Restore it via Local Backup Import.`)
            notifySuccess(statusMsg)
        } catch (e) {
            if (isAbortError(e)) {
                statusMsg = ''
                notifyInfo(ko ? '다운로드를 취소했습니다.' : 'Download cancelled.')
            } else {
                diagnosis = describeCloudSyncError(e, ko, cfg)
                if (diagnosis.suggestR2Cors) showCorsHelp = true
                statusMsg = ''
                notifyError(diagnosis.title)
            }
        } finally {
            activeCtrl = null
            reportMobileWork(false)
            busy = false
        }
    }

    async function removeRemote(item: RemoteBackupItem) {
        if (busy) return
        if (!await alertConfirm(ko ? `클라우드에서 ${item.name} 파일을 삭제할까요?` : `Delete ${item.name} from cloud storage?`)) return
        busy = true
        diagnosis = null
        try {
            await deleteRemoteBackup(cfg, item.name)
            items = items.filter(x => x.name !== item.name)
            notifySuccess(ko ? '클라우드 백업을 삭제했습니다.' : 'Deleted remote backup.')
        } catch (e) {
            diagnosis = describeCloudSyncError(e, ko, cfg)
            if (diagnosis.suggestR2Cors) showCorsHelp = true
        } finally {
            busy = false
        }
    }

    onMount(() => {
        // Keep config hydrated without making unsolicited network calls on page open.
        cfg = loadCloudSyncConfig()
        if (cfg.rememberPassphrase && cfg.savedPassphrase) passphrase = cfg.savedPassphrase
    })
</script>

<div class="border border-darkborderc bg-darkbg/40 rounded-md p-4 mb-4">
    <div class="flex items-center justify-between gap-2 mb-2 flex-wrap">
        <div class="flex items-center gap-2 text-textcolor">
            <CloudIcon size={16} />
            <span class="font-medium">{ko ? '클라우드 암호화 동기화 (WebDAV · S3 / R2)' : 'Cloud Encrypted Sync (WebDAV · S3 / R2)'}</span>
        </div>
        <span class="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <LockIcon size={11} />AES-256-GCM E2E
        </span>
    </div>
    <p class="text-textcolor2 text-xs leading-relaxed mb-3">
        {ko
            ? '대화·캐릭터·API 키를 업로드 전에 기기에서 AES-256-GCM으로 종단간 암호화해 내 WebDAV(Nextcloud·시놀로지 등) 또는 Cloudflare R2 / AWS S3에 보관합니다. S3/R2에서 20MB 초과 백업은 자동으로 16MB 단위 분할 업로드됩니다.'
            : 'Encrypts your library client-side with AES-256-GCM before uploading to your WebDAV server, Cloudflare R2, or AWS S3. S3/R2 backups over 20 MB automatically use 16 MB multipart uploads.'}
    </p>

    <!-- Provider selector -->
    <div class="flex gap-2 mb-3 text-xs">
        <button
            type="button"
            disabled={busy}
            class="px-3 py-1.5 rounded-md border transition-colors {cfg.provider === 'webdav' ? 'bg-primary text-white border-primary' : 'border-darkborderc text-textcolor2 hover:text-textcolor'}"
            onclick={() => switchProvider('webdav')}
        >WebDAV</button>
        <button
            type="button"
            disabled={busy}
            class="px-3 py-1.5 rounded-md border transition-colors {cfg.provider === 's3' ? 'bg-primary text-white border-primary' : 'border-darkborderc text-textcolor2 hover:text-textcolor'}"
            onclick={() => switchProvider('s3')}
        >S3 / Cloudflare R2</button>
    </div>

    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs mb-3">
        {#if cfg.provider === 'webdav'}
            <label class="flex flex-col gap-1 sm:col-span-2">
                <span class="text-textcolor2">WebDAV URL</span>
                <input type="url" bind:value={cfg.webdavUrl} onchange={persist} placeholder="https://cloud.example.com/remote.php/dav/files/user/RisuPost"
                    class="px-2.5 py-1.5 rounded border border-darkborderc bg-bgcolor text-textcolor" />
            </label>
            <label class="flex flex-col gap-1">
                <span class="text-textcolor2">{ko ? '사용자 이름' : 'Username'}</span>
                <input type="text" bind:value={cfg.webdavUser} onchange={persist}
                    class="px-2.5 py-1.5 rounded border border-darkborderc bg-bgcolor text-textcolor" />
            </label>
            <label class="flex flex-col gap-1">
                <span class="text-textcolor2">{ko ? '앱 비밀번호' : 'App Password'}</span>
                <input type="password" bind:value={cfg.webdavPassword} onchange={persist}
                    class="px-2.5 py-1.5 rounded border border-darkborderc bg-bgcolor text-textcolor" />
            </label>
        {:else}
            <label class="flex flex-col gap-1 sm:col-span-2">
                <span class="text-textcolor2">{ko ? 'S3 / R2 엔드포인트 URL' : 'S3 / R2 Endpoint URL'}</span>
                <input type="url" bind:value={cfg.s3Endpoint} onchange={persist} placeholder="https://<account-id>.r2.cloudflarestorage.com"
                    class="px-2.5 py-1.5 rounded border border-darkborderc bg-bgcolor text-textcolor" />
            </label>
            <label class="flex flex-col gap-1">
                <span class="text-textcolor2">{ko ? '버킷 이름' : 'Bucket'}</span>
                <input type="text" bind:value={cfg.s3Bucket} onchange={persist} placeholder="my-risupost-backups"
                    class="px-2.5 py-1.5 rounded border border-darkborderc bg-bgcolor text-textcolor" />
            </label>
            <label class="flex flex-col gap-1">
                <span class="text-textcolor2">{ko ? '리전 (R2는 auto)' : 'Region (auto for R2)'}</span>
                <input type="text" bind:value={cfg.s3Region} onchange={persist} placeholder="auto"
                    class="px-2.5 py-1.5 rounded border border-darkborderc bg-bgcolor text-textcolor" />
            </label>
            <label class="flex flex-col gap-1">
                <span class="text-textcolor2">Access Key ID</span>
                <input type="text" bind:value={cfg.s3AccessKeyId} onchange={persist}
                    class="px-2.5 py-1.5 rounded border border-darkborderc bg-bgcolor text-textcolor" />
            </label>
            <label class="flex flex-col gap-1">
                <span class="text-textcolor2">Secret Access Key</span>
                <input type="password" bind:value={cfg.s3SecretAccessKey} onchange={persist}
                    class="px-2.5 py-1.5 rounded border border-darkborderc bg-bgcolor text-textcolor" />
            </label>
            <label class="flex flex-col gap-1">
                <span class="text-textcolor2">{ko ? '경로 접두사' : 'Prefix'}</span>
                <input type="text" bind:value={cfg.s3Prefix} onchange={persist} placeholder="risupost/"
                    class="px-2.5 py-1.5 rounded border border-darkborderc bg-bgcolor text-textcolor" />
            </label>
            <label class="flex items-center gap-2 pt-4">
                <input type="checkbox" bind:checked={cfg.s3ForcePathStyle} onchange={persist} />
                <span class="text-textcolor2">{ko ? 'Path-Style URL 사용 (R2/MinIO 권장)' : 'Force Path-Style URL (R2/MinIO)'}</span>
            </label>
        {/if}

        <label class="flex flex-col gap-1 sm:col-span-2 pt-1">
            <span class="text-textcolor2">{ko ? '종단간 암호화 비밀번호 (8자 이상 · 분실 시 복구 불가)' : 'E2E Encryption Passphrase (8+ chars, cannot be recovered)'}</span>
            <input type="password" bind:value={passphrase} onchange={persist} placeholder="••••••••"
                class="px-2.5 py-1.5 rounded border border-darkborderc bg-bgcolor text-textcolor" />
        </label>
        <label class="flex items-center gap-2 sm:col-span-2 text-textcolor2">
            <input type="checkbox" bind:checked={cfg.rememberPassphrase} onchange={persist} />
            <span>{ko ? '이 기기의 브라우저에 암호화 비밀번호 기억하기' : 'Remember passphrase on this device'}</span>
        </label>
    </div>

    <div class="flex flex-wrap items-center gap-2 mb-3 text-xs">
        <button
            type="button"
            disabled={busy}
            onclick={runConnectionTest}
            class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-darkborderc hover:bg-darkbg disabled:opacity-50"
        >
            <RefreshCwIcon size={14} class={busy ? 'animate-spin' : ''} />
            {ko ? '연결 전체 검증 및 목록 불러오기' : 'Verify connection & list backups'}
        </button>
        <button
            type="button"
            disabled={busy}
            onclick={refreshListOnly}
            class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-darkborderc/80 text-textcolor2 hover:text-textcolor hover:bg-darkbg disabled:opacity-50"
        >
            {ko ? '목록 새로고침' : 'Refresh list'}
        </button>
        <button
            type="button"
            disabled={busy || passphrase.length < 8}
            onclick={uploadSnapshot}
            class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary text-white hover:bg-primary/90 disabled:opacity-50"
        >
            <UploadCloudIcon size={14} />
            {ko ? '지금 암호화 백업 업로드' : 'Encrypt & upload now'}
        </button>
        {#if busy && activeCtrl}
            <button
                type="button"
                onclick={cancelActive}
                class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-red-500/50 text-red-300 hover:bg-red-500/15"
            >
                <SquareIcon size={12} />
                {ko ? '취소' : 'Cancel'}
            </button>
        {/if}
        {#if cfg.provider === 's3'}
            <button
                type="button"
                onclick={() => { showCorsHelp = !showCorsHelp }}
                class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-darkborderc/70 text-textcolor2 hover:text-textcolor"
            >
                {ko ? (showCorsHelp ? 'R2 CORS 예시 닫기' : 'R2 CORS 설정 예시') : (showCorsHelp ? 'Hide R2 CORS' : 'R2 CORS snippet')}
            </button>
        {/if}
    </div>

    {#if uploadPct !== null}
        <div class="w-full h-1.5 rounded-full bg-darkborderc/60 overflow-hidden mb-2">
            <div class="h-full bg-primary transition-all duration-200" style="width: {uploadPct}%"></div>
        </div>
    {/if}

    {#if statusMsg}
        <div class="text-xs text-emerald-400 flex items-center gap-1.5 mb-2">
            <CheckCircle2Icon size={14} />
            <span>{statusMsg}</span>
        </div>
    {/if}

    {#if testSteps.length > 0}
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mb-2.5 text-[11px]">
            {#each testSteps as step (step.id)}
                <div class="flex items-start gap-1.5 px-2.5 py-1.5 rounded border border-darkborderc/60 bg-bgcolor/50">
                    {#if step.status === 'pass'}
                        <CheckCircle2Icon size={13} class="text-emerald-400 shrink-0 mt-0.5" />
                    {:else if step.status === 'warn'}
                        <AlertTriangleIcon size={13} class="text-amber-400 shrink-0 mt-0.5" />
                    {:else}
                        <XCircleIcon size={13} class="text-red-400 shrink-0 mt-0.5" />
                    {/if}
                    <div class="min-w-0">
                        <div class="font-medium text-textcolor">{stepLabel(step.id)}</div>
                        <div class="text-textcolor2 break-words">{step.detail}</div>
                    </div>
                </div>
            {/each}
        </div>
    {/if}

    {#if testWarnings.length > 0}
        <div class="rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 mb-2.5 text-xs text-amber-200 space-y-1">
            {#each testWarnings as warn, i (i)}
                <div class="flex items-start gap-1.5">
                    <AlertTriangleIcon size={13} class="text-amber-400 shrink-0 mt-0.5" />
                    <span>{warn}</span>
                </div>
            {/each}
        </div>
    {/if}

    {#if diagnosis}
        <div class="rounded-md border border-red-500/40 bg-red-500/10 p-3 mb-2.5 text-xs space-y-1.5">
            <div class="flex items-start gap-1.5 font-medium text-red-300">
                <XCircleIcon size={14} class="text-red-400 shrink-0 mt-0.5" />
                <span>{diagnosis.title}</span>
            </div>
            {#if diagnosis.hints.length > 0}
                <ul class="list-disc pl-5 space-y-0.5 text-textcolor2 leading-relaxed">
                    {#each diagnosis.hints as hint, i (i)}
                        <li>{hint}</li>
                    {/each}
                </ul>
            {/if}
            {#if diagnosis.detail && diagnosis.detail !== diagnosis.title}
                <details class="text-[11px] text-textcolor2/80 pt-0.5">
                    <summary class="cursor-pointer hover:text-textcolor">{ko ? '기술 상세 보기' : 'Technical detail'}</summary>
                    <pre class="mt-1 p-2 rounded bg-bgcolor/80 overflow-x-auto whitespace-pre-wrap break-all font-mono">{diagnosis.detail}</pre>
                </details>
            {/if}
        </div>
    {/if}

    {#if showCorsHelp && cfg.provider === 's3'}
        <div class="rounded-md border border-darkborderc bg-bgcolor/70 p-3 mb-3 text-xs space-y-2">
            <div class="flex items-center justify-between gap-2">
                <span class="font-medium text-textcolor">
                    {ko ? 'Cloudflare R2 권장 CORS 정책 (웹포스트 · 분할 업로드 호환)' : 'Recommended Cloudflare R2 CORS Policy (WebPost & Multipart)'}
                </span>
                <button
                    type="button"
                    onclick={copyCorsJson}
                    class="inline-flex items-center gap-1 px-2 py-1 rounded border border-darkborderc hover:bg-darkbg text-[11px]"
                >
                    <CopyIcon size={12} />
                    {copiedCors ? (ko ? '복사됨' : 'Copied') : (ko ? 'JSON 복사' : 'Copy JSON')}
                </button>
            </div>
            <pre class="p-2 rounded bg-darkbg/80 overflow-x-auto font-mono text-[11px] text-textcolor2">{corsSnippet}</pre>
        </div>
    {/if}

    {#if tested && items.length > 0}
        <div class="border border-darkborderc rounded-md bg-bgcolor/50 overflow-hidden text-xs">
            {#each items as item, idx (item.name)}
                {@const isWebArchive = item.name.endsWith('.risuweb')}
                <div class="flex items-center justify-between gap-2 px-3 py-2 {idx > 0 ? 'border-t border-darkborderc/40' : ''}">
                    <div class="min-w-0 flex-1">
                        <div class="font-mono truncate text-textcolor">{item.name}</div>
                        <div class="text-[11px] text-textcolor2">
                            {fmtBytes(item.size)}{item.lastModified ? ` · ${item.lastModified}` : ''}
                        </div>
                    </div>
                    <div class="flex items-center gap-1.5 shrink-0">
                        <button
                            type="button"
                            disabled={busy}
                            title={isWebArchive ? (ko ? '웹 백업 파일 다운로드' : 'Download web backup') : (ko ? '복호화 후 파일 저장' : 'Decrypt & download')}
                            onclick={() => void downloadAndRestore(item)}
                            class="inline-flex items-center gap-1 px-2 py-1 rounded border border-darkborderc hover:text-primary"
                        >
                            <DownloadCloudIcon size={13} />{isWebArchive ? (ko ? '다운로드' : 'Download') : (ko ? '복호화 저장' : 'Decrypt')}
                        </button>
                        <button
                            type="button"
                            disabled={busy}
                            title={ko ? '삭제' : 'Delete'}
                            onclick={() => void removeRemote(item)}
                            class="p-1 text-textcolor2 hover:text-red-400"
                        >
                            <Trash2Icon size={14} />
                        </button>
                    </div>
                </div>
            {/each}
        </div>
    {/if}
</div>
