<script lang="ts">
    import { onMount } from 'svelte'
    import { CloudIcon, UploadCloudIcon, DownloadCloudIcon, RefreshCwIcon, Trash2Icon, LockIcon, CheckCircle2Icon } from '@lucide/svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import { standaloneWeb } from 'src/ts/web/standalone'
    import { forageStorage, downloadFile, flushSaves } from 'src/ts/globalApi.svelte'
    import { reportMobileWork } from 'src/ts/native/shell'
    import { alertConfirm, notifyError, notifySuccess } from 'src/ts/alert'
    import {
        deleteRemoteBackup,
        downloadEncryptedBackup,
        listRemoteBackups,
        loadCloudSyncConfig,
        saveCloudSyncConfig,
        uploadEncryptedBackup,
        type CloudSyncConfig,
        type RemoteBackupItem,
    } from 'src/ts/sync/cloudSync'

    const ko = $derived(DBState.db.language === 'ko')

    let cfg = $state<CloudSyncConfig>(loadCloudSyncConfig())
    let passphrase = $state(cfg.rememberPassphrase ? (cfg.savedPassphrase ?? '') : '')
    let busy = $state(false)
    let statusMsg = $state('')
    let errorMsg = $state('')
    let items = $state<RemoteBackupItem[]>([])
    let tested = $state(false)

    function persist() {
        cfg.savedPassphrase = cfg.rememberPassphrase ? passphrase : undefined
        saveCloudSyncConfig(cfg)
    }

    function fmtBytes(n: number): string {
        if (n < 1024) return `${n} B`
        if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
        return `${(n / 1024 / 1024).toFixed(1)} MB`
    }

    async function refreshList() {
        if (busy) return
        persist()
        busy = true
        errorMsg = ''
        statusMsg = ko ? '클라우드 목록을 확인하는 중…' : 'Checking remote backups…'
        try {
            items = await listRemoteBackups(cfg)
            tested = true
            statusMsg = ko
                ? `연결 성공 · 암호화 백업 ${items.length}개`
                : `Connected · ${items.length} encrypted backup(s)`
        } catch (e) {
            errorMsg = e instanceof Error ? e.message : String(e)
            statusMsg = ''
        } finally {
            busy = false
        }
    }

    async function uploadSnapshot() {
        if (busy) return
        if (passphrase.length < 8) {
            errorMsg = ko ? '종단간 암호화 비밀번호를 8자 이상 입력하세요.' : 'Enter an encryption passphrase of at least 8 characters.'
            return
        }
        persist()
        busy = true
        errorMsg = ''
        reportMobileWork(true)
        try {
            let payload: Uint8Array
            const stamp = new Date().toISOString().slice(0, 19).replaceAll(':', '-').replace('T', '_')
            let name: string
            let alreadyEncrypted = false
            if (standaloneWeb) {
                statusMsg = ko ? '로컬 라이브러리를 암호화 패키징하는 중…' : 'Encrypting & packaging browser library…'
                const { vault } = await import('src/ts/web/vault')
                const { exportLibrary } = await import('src/ts/web/backup')
                const blob = await exportLibrary(vault, passphrase, () => {})
                payload = new Uint8Array(await blob.arrayBuffer())
                // .risuweb is already AES-256-GCM encrypted with PBKDF2-SHA256 (600k iters).
                name = `risupost-${stamp}.risuweb`
                alreadyEncrypted = true
            } else {
                statusMsg = ko ? '서버 데이터베이스 백업을 준비하는 중…' : 'Exporting server backup…'
                await flushSaves()
                const res = await forageStorage.authFetch('/api/backup/export', {}, true, false)
                if (!res.ok) throw new Error(`HTTP ${res.status}`)
                payload = new Uint8Array(await res.arrayBuffer())
                name = `risupost-${stamp}.bin.rpcs`
            }
            statusMsg = alreadyEncrypted
                ? (ko ? '클라우드에 업로드 중…' : 'Uploading encrypted backup…')
                : (ko ? 'AES-256-GCM 암호화 및 업로드 중…' : 'Encrypting (AES-256-GCM) & uploading…')
            const result = await uploadEncryptedBackup(cfg, name, payload, passphrase, globalThis.fetch, alreadyEncrypted)
            statusMsg = ko
                ? `업로드 완료: ${result.name} (${fmtBytes(result.bytes)})`
                : `Uploaded ${result.name} (${fmtBytes(result.bytes)})`
            notifySuccess(statusMsg)
            items = await listRemoteBackups(cfg).catch(() => items)
            tested = true
        } catch (e) {
            errorMsg = e instanceof Error ? e.message : String(e)
            statusMsg = ''
            notifyError(errorMsg)
        } finally {
            reportMobileWork(false)
            busy = false
        }
    }

    async function downloadAndRestore(item: RemoteBackupItem) {
        if (busy) return
        const isWebArchive = item.name.endsWith('.risuweb')
        if (!isWebArchive && passphrase.length < 8) {
            errorMsg = ko ? '복호화할 비밀번호를 8자 이상 입력하세요.' : 'Enter the decryption passphrase (8+ chars).'
            return
        }
        busy = true
        errorMsg = ''
        statusMsg = isWebArchive
            ? (ko ? `${item.name} 다운로드 중…` : `Downloading ${item.name}…`)
            : (ko ? `${item.name} 다운로드 및 복호화 중…` : `Downloading & decrypting ${item.name}…`)
        reportMobileWork(true)
        try {
            const plain = await downloadEncryptedBackup(cfg, item.name, passphrase)
            const outName = isWebArchive ? item.name : (item.name.replace(/\.rpcs$/i, '') || 'risupost-cloud-backup.bin')
            await downloadFile(outName, plain)
            statusMsg = ko
                ? `${isWebArchive ? '다운로드' : '복호화'} 완료! ${outName} (${fmtBytes(plain.length)})을 저장했습니다. 로컬 백업 불러오기에서 바로 복원할 수 있어요.`
                : `${isWebArchive ? 'Downloaded' : 'Decrypted'} & saved ${outName} (${fmtBytes(plain.length)}). Restore it via Local Backup Import.`
            notifySuccess(statusMsg)
        } catch (e) {
            errorMsg = e instanceof Error ? e.message : String(e)
            statusMsg = ''
            notifyError(errorMsg)
        } finally {
            reportMobileWork(false)
            busy = false
        }
    }

    async function removeRemote(item: RemoteBackupItem) {
        if (busy) return
        if (!await alertConfirm(ko ? `클라우드에서 ${item.name} 파일을 삭제할까요?` : `Delete ${item.name} from cloud storage?`)) return
        busy = true
        errorMsg = ''
        try {
            await deleteRemoteBackup(cfg, item.name)
            items = items.filter(x => x.name !== item.name)
            notifySuccess(ko ? '클라우드 백업을 삭제했습니다.' : 'Deleted remote backup.')
        } catch (e) {
            errorMsg = e instanceof Error ? e.message : String(e)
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
            ? '대화·캐릭터·API 키를 업로드 전에 기기에서 AES-256-GCM으로 종단간 암호화해 내 WebDAV(Nextcloud·시놀로지 등) 또는 Cloudflare R2 / AWS S3에 보관합니다.'
            : 'Encrypts your library client-side with AES-256-GCM before uploading to your own WebDAV server, Cloudflare R2, or AWS S3.'}
    </p>

    <!-- Provider selector -->
    <div class="flex gap-2 mb-3 text-xs">
        <button
            type="button"
            class="px-3 py-1.5 rounded-md border transition-colors {cfg.provider === 'webdav' ? 'bg-primary text-white border-primary' : 'border-darkborderc text-textcolor2 hover:text-textcolor'}"
            onclick={() => { cfg.provider = 'webdav'; persist() }}
        >WebDAV</button>
        <button
            type="button"
            class="px-3 py-1.5 rounded-md border transition-colors {cfg.provider === 's3' ? 'bg-primary text-white border-primary' : 'border-darkborderc text-textcolor2 hover:text-textcolor'}"
            onclick={() => { cfg.provider = 's3'; persist() }}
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
            onclick={refreshList}
            class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-darkborderc hover:bg-darkbg disabled:opacity-50"
        >
            <RefreshCwIcon size={14} class={busy ? 'animate-spin' : ''} />
            {ko ? '연결 테스트 및 목록 불러오기' : 'Test & list backups'}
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
    </div>

    {#if statusMsg}
        <div class="text-xs text-emerald-400 flex items-center gap-1.5 mb-2">
            <CheckCircle2Icon size={14} />
            <span>{statusMsg}</span>
        </div>
    {/if}
    {#if errorMsg}
        <div class="text-xs text-red-400 mb-2">{errorMsg}</div>
    {/if}

    {#if tested && items.length > 0}
        <div class="border border-darkborderc rounded-md bg-bgcolor/50 overflow-hidden text-xs">
            {#each items as item, idx (item.name)}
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
                            title={ko ? '복호화 후 파일 저장' : 'Decrypt & download'}
                            onclick={() => void downloadAndRestore(item)}
                            class="inline-flex items-center gap-1 px-2 py-1 rounded border border-darkborderc hover:text-primary"
                        >
                            <DownloadCloudIcon size={13} />{ko ? '복호화 저장' : 'Decrypt'}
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
