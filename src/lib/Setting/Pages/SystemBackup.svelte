<script lang="ts">
    // System → Backups tab. Single home for snapshot management, full server
    // backups, and local backup actions. Migration-style legacy backups stay
    // in MigrationSettings so this page focuses on day-to-day operations.
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'
    import ShAlert from 'src/lib/UI/GUI/ShAlert.svelte'
    import ShDialog from 'src/lib/UI/GUI/ShDialog.svelte'
    import ShInput from 'src/lib/UI/GUI/ShInput.svelte'
    import ShSwitch from 'src/lib/UI/GUI/ShSwitch.svelte'
    import Help from 'src/lib/Others/Help.svelte'
    import ServerBackupList from 'src/lib/Setting/ServerBackupList.svelte'
    import StorageFormatSection from 'src/lib/Setting/StorageFormatSection.svelte'
    import CloudSyncSection from 'src/lib/Setting/Pages/CloudSyncSection.svelte'
    import ProgressBar, { newProgressId } from 'src/lib/UI/ProgressBar.svelte'
    import { DBState } from 'src/ts/stores.svelte'
    import {
        ShieldCheckIcon,
        CameraIcon,
        SaveIcon,
        DownloadIcon,
        UploadIcon,
        RotateCcwIcon,
        FolderIcon,
        TriangleAlertIcon,
        RefreshCwIcon,
        TrashIcon,
        SettingsIcon,
        ClockIcon,
        ImageIcon,
    } from '@lucide/svelte'
    import { alertConfirm, alertError, alertNormalWait, alertWait, alertWaitIfTransitional, notifyError, notifySuccess } from 'src/ts/alert'
    import { forageStorage } from 'src/ts/globalApi.svelte'
    import { setDatabase } from 'src/ts/storage/database.svelte'
    import { decodeRisuSave } from 'src/ts/storage/risuSave'
    import { language } from 'src/lang'
    import { LoadLocalBackup, SaveLocalBackup, SaveSettingsOnlyBackup, SaveServerBackup } from 'src/ts/drive/backuplocal'

    // ── Types ────────────────────────────────────────────────────────────────
    interface Snapshot { key: string; size: number; timestamp: number | null }
    interface BackupPathInfo { path: string; default: string; isDefault: boolean }
    interface SnapshotLimits {
        maxCount: number
        maxBytes: number
        currentCount: number
        currentBytes: number
        logicalBytes: number
        bounds: { minCount: number; maxCount: number; minBytes: number; maxBytes: number }
        defaults: { count: number; bytes: number }
    }

    // ── State ────────────────────────────────────────────────────────────────
    let snapshots = $state<Snapshot[]>([])
    let snapshotLoading = $state(false)
    let snapshotError = $state<string | null>(null)

    let pathInfo = $state<BackupPathInfo | null>(null)
    let pathDialogOpen = $state(false)
    let pathDraft = $state('')
    let pathDialogError = $state<string | null>(null)
    let pathDialogBusy = $state(false)

    let backupListEl = $state<ServerBackupList | undefined>(undefined)
    let backupSaving = $state(false)

    let limits = $state<SnapshotLimits | null>(null)
    let limitsDialogOpen = $state(false)
    // ShInput is string-typed; we parse in submitLimits.
    let limitsDraftCount = $state('20')
    let limitsDraftMB = $state('500')
    let limitsDialogError = $state<string | null>(null)
    let limitsDialogBusy = $state(false)

    let bootReminder = $state(false)
    let bootReminderLoaded = $state(false)

    interface SelfTestResult {
        ok: boolean; startedAt: number; finishedAt: number; entries: number; bytes: number
        characters: number; missingAssets: number; missingSample: string[]; error: string | null
    }
    interface SelfTestStatus {
        settings: { enabled: boolean; intervalHours: number }
        last: SelfTestResult | null
        running: boolean
        nextDueAt: number | null
    }
    let selfTest = $state<SelfTestStatus | null>(null)
    let selfTestJob = $state<string | null>(null)
    let selfTestHours = $state('24')

    const isKo = $derived(DBState.db.language === 'ko')

    // ── Scheduled auto-backup ───────────────────────────────────────────────
    interface AutoBackupStatus {
        settings: { enabled: boolean; intervalHours: number; keepCount: number }
        running: boolean
        nextDueAt: number | null
        last: { ok: boolean; startedAt: number; finishedAt: number; filename: string | null; bytes: number; pruned: number; error: string | null } | null
    }
    let autoBackup = $state<AutoBackupStatus | null>(null)
    let autoBackupHours = $state('24')
    let autoBackupKeep = $state('5')
    let autoBackupBusy = $state(false)

    async function loadAutoBackup() {
        try {
            const res = await forageStorage.authFetch('/api/backup/auto/settings')
            if (!res.ok) return
            autoBackup = await res.json()
            autoBackupHours = String(autoBackup?.settings.intervalHours ?? 24)
            autoBackupKeep = String(autoBackup?.settings.keepCount ?? 5)
        } catch { /* non-fatal */ }
    }

    async function saveAutoBackup(patch: { enabled?: boolean; intervalHours?: number; keepCount?: number }) {
        try {
            const res = await forageStorage.authFetch('/api/backup/auto/settings', {
                method: 'PUT',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify(patch),
            }, true, false)
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            autoBackup = await res.json()
            autoBackupHours = String(autoBackup?.settings.intervalHours ?? 24)
            autoBackupKeep = String(autoBackup?.settings.keepCount ?? 5)
        } catch (err) {
            notifyError(err instanceof Error ? err.message : String(err))
            await loadAutoBackup()
        }
    }

    async function runAutoBackupNow() {
        if (autoBackupBusy) return
        autoBackupBusy = true
        try {
            const res = await forageStorage.authFetch('/api/backup/auto/run', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: '{}',
            }, true, false)
            const json = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`)
            autoBackup = json
            backupListEl?.loadBackups()
            notifySuccess(isKo ? '자동 백업을 완료했습니다.' : 'Auto-backup completed.')
        } catch (err) {
            notifyError(err instanceof Error ? err.message : String(err))
        } finally {
            autoBackupBusy = false
        }
    }

    // ── Asset WebP batch compressor & orphan cleaner ────────────────────────
    interface AssetPreview {
        totalFiles: number
        totalBytes: number
        candidateCount: number
        candidateBytes: number
        estimatedSavedBytes: number
        orphanCount: number
        orphanBytes: number
    }
    interface AssetRunResult {
        converted: number
        skipped: number
        failed: number
        bytesBefore: number
        bytesAfter: number
        savedBytes: number
        orphansDeleted: number
        orphanBytesFreed: number
        snapshotKey: string | null
    }
    let assetPreview = $state<AssetPreview | null>(null)
    let assetResult = $state<AssetRunResult | null>(null)
    let assetBusy = $state(false)
    let assetQuality = $state('82')
    let assetMaxDim = $state('0')
    let assetDeleteOrphans = $state(false)

    async function scanAssets() {
        if (assetBusy) return
        assetBusy = true
        assetResult = null
        try {
            const res = await forageStorage.authFetch('/api/assets/compress/preview')
            const json = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`)
            assetPreview = json
        } catch (err) {
            notifyError(err instanceof Error ? err.message : String(err))
        } finally {
            assetBusy = false
        }
    }

    async function runAssetCompress() {
        if (assetBusy) return
        const msg = (isKo
            ? '에셋을 WebP로 변환한 뒤 화면을 다시 불러옵니다. 자동 DB 스냅샷에는 원본 이미지가 포함되지 않습니다. 원본을 보관하려면 먼저 전체 백업을 저장하세요.'
            : 'Convert assets to WebP and reload the screen? The automatic database snapshot excludes the original images. Export a full backup first if you want to keep them.')
            + (assetDeleteOrphans ? (isKo ? '\n미사용 에셋도 삭제합니다.' : '\nUnused assets will also be deleted.') : '')
        if (!(await alertConfirm(msg))) return
        assetBusy = true
        try {
            const { prepareAssetCompression } = await import('src/ts/storage/assetCompression')
            const readyToReload = await prepareAssetCompression()
            if (!readyToReload) {
                notifyError(isKo ? '진행 중인 작업을 마치고 채팅과 초안이 저장된 뒤 다시 시도하세요.' : 'Finish other tasks and save your chat and draft before retrying.')
                return
            }
            alertWaitIfTransitional(isKo ? '에셋을 압축하고 있습니다…' : 'Compressing assets…')
            const maxDimNum = Number(assetMaxDim)
            const res = await forageStorage.authFetch('/api/assets/compress/run', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                    quality: Number(assetQuality) || 82,
                    maxDimension: maxDimNum > 0 ? maxDimNum : null,
                    deleteOrphans: assetDeleteOrphans,
                }),
            }, true, false)
            const json = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`)
            assetResult = json
            const message = isKo
                ? `압축 완료! ${json.converted}개 변환 · ${fmtBytes((json.savedBytes ?? 0) + (json.orphanBytesFreed ?? 0))} 절약`
                : `Done! Converted ${json.converted}, saved ${fmtBytes((json.savedBytes ?? 0) + (json.orphanBytesFreed ?? 0))}`
            if (json.reloadRequired || json.converted > 0) {
                if (readyToReload()) {
                    await alertNormalWait(message + (isKo ? '\n확인하면 새 에셋 경로를 불러옵니다.' : '\nPress OK to reload the new asset paths.'))
                    if (readyToReload()) {
                        location.reload()
                        return
                    }
                }
                notifyError(isKo ? '압축 중 새 작업이 생겨 자동으로 새로고침하지 않았습니다. 변경 사항을 보관한 뒤 화면을 다시 불러오세요.' : 'New changes prevented automatic reload. Keep a copy of your changes and reload to use the new asset paths.')
                return
            }
            notifySuccess(message)
            await Promise.all([loadSnapshots(), loadStats()])
            assetPreview = null
        } catch (err) {
            notifyError(err instanceof Error ? err.message : String(err))
        } finally {
            assetBusy = false
        }
    }

    // Stats subset for warnings — fetched alongside snapshots/limits.
    // Uses backupDisk (the backup destination) rather than save/ — the user
    // may have pointed backupsDir at a different mount/external drive, in
    // which case save/'s free space is irrelevant for the backup guard.
    let diskFree = $state<number | null>(null)
    let diskTotal = $state<number | null>(null)
    let estimatedBackupSize = $state<number | null>(null)

    const diskUsedPct = $derived(
        diskFree != null && diskTotal != null && diskTotal > 0
            ? ((diskTotal - diskFree) / diskTotal) * 100
            : null
    )
    // 90-94% → yellow warn, 95%+ → red crit.
    const diskUsageLevel = $derived<'none' | 'warn' | 'crit'>(
        diskUsedPct == null ? 'none'
            : diskUsedPct >= 95 ? 'crit'
            : diskUsedPct >= 90 ? 'warn'
            : 'none'
    )
    const insufficientForBackup = $derived(
        estimatedBackupSize != null && diskFree != null && estimatedBackupSize > diskFree
    )

    // ── Format helpers ───────────────────────────────────────────────────────
    function fmtBytes(n: number): string {
        if (n < 1024) return `${n} B`
        if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
        if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
        return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
    }

    // ── Snapshots ────────────────────────────────────────────────────────────
    async function loadSnapshots() {
        snapshotLoading = true
        snapshotError = null
        try {
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/db/snapshots', { headers: { 'risu-auth': auth } })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const json = await res.json()
            snapshots = json.snapshots ?? []
        } catch (err) {
            snapshotError = err instanceof Error ? err.message : String(err)
        } finally {
            snapshotLoading = false
        }
    }

    async function deleteSnapshot(snap: Snapshot) {
        const when = snap.timestamp ? new Date(snap.timestamp).toLocaleString() : snap.key
        if (!(await alertConfirm(language.backupSnapshotDeleteConfirm(when)))) return
        try {
            const auth = await forageStorage.createAuth()
            const url = '/api/db/snapshots?key=' + encodeURIComponent(snap.key)
            const res = await fetch(url, { method: 'DELETE', headers: { 'risu-auth': auth } })
            if (!res.ok) {
                const json = await res.json().catch(() => ({}))
                throw new Error(json?.error || `HTTP ${res.status}`)
            }
            notifySuccess(language.backupSnapshotDeleted)
            await Promise.all([loadSnapshots(), loadLimits()])
        } catch (err) {
            alertError(language.backupSnapshotDeleteFailed + ': ' + (err instanceof Error ? err.message : String(err)))
        }
    }

    async function restoreSnapshot(snap: Snapshot) {
        if (!(await alertConfirm(language.backupLoadConfirm))) return
        if (!(await alertConfirm(language.backupLoadConfirm2))) return
        alertWait(language.serverBackupRestoring)
        try {
            // Server-side atomic restore: copies snapshot blob → live blob,
            // invalidates caches, rebuilds chat store. Avoids the race where
            // a client-side setDatabase + reload could lose data because the
            // debounced save hadn't flushed yet.
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/db/snapshots/restore', {
                method: 'POST',
                headers: { 'risu-auth': auth, 'content-type': 'application/json' },
                body: JSON.stringify({ key: snap.key }),
            })
            const json = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`)
            notifySuccess('Loaded backup')
            location.search = ''
            location.reload()
        } catch (err) {
            alertError(err instanceof Error ? err.message : String(err))
        }
    }

    // ── Snapshot limits ──────────────────────────────────────────────────────
    async function loadLimits() {
        try {
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/db/snapshots/limits', { headers: { 'risu-auth': auth } })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            limits = await res.json()
        } catch (err) {
            console.error('[Snapshot limits]', err)
        }
    }

    function openLimitsDialog() {
        if (!limits) return
        limitsDraftCount = String(limits.maxCount)
        limitsDraftMB = String(Math.round(limits.maxBytes / 1024 / 1024))
        limitsDialogError = null
        limitsDialogOpen = true
    }

    async function submitLimits() {
        if (!limits) return
        const c = Math.floor(Number(limitsDraftCount))
        const mb = Math.floor(Number(limitsDraftMB))
        const minC = limits.bounds.minCount
        const maxC = limits.bounds.maxCount
        const minMB = Math.round(limits.bounds.minBytes / 1024 / 1024)
        const maxMB = Math.round(limits.bounds.maxBytes / 1024 / 1024)
        if (!Number.isFinite(c) || c < minC || c > maxC) {
            limitsDialogError = language.backupSnapshotLimitsCountRange(minC, maxC)
            return
        }
        if (!Number.isFinite(mb) || mb < minMB || mb > maxMB) {
            limitsDialogError = language.backupSnapshotLimitsBytesRange(minMB, maxMB)
            return
        }
        limitsDialogBusy = true
        limitsDialogError = null
        try {
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/db/snapshots/limits', {
                method: 'PUT',
                headers: { 'risu-auth': auth, 'content-type': 'application/json' },
                body: JSON.stringify({ maxCount: c, maxBytes: mb * 1024 * 1024 }),
            })
            const json = await res.json().catch(() => ({}))
            if (!res.ok) {
                limitsDialogError = json?.error || `HTTP ${res.status}`
                return
            }
            limitsDialogOpen = false
            notifySuccess(language.backupSnapshotLimitsSuccess(json.removed ?? 0))
            await Promise.all([loadLimits(), loadSnapshots()])
        } catch (err) {
            limitsDialogError = err instanceof Error ? err.message : String(err)
        } finally {
            limitsDialogBusy = false
        }
    }

    // ── Backup path ──────────────────────────────────────────────────────────
    async function loadPath() {
        try {
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/backup/server/path', { headers: { 'risu-auth': auth } })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            pathInfo = await res.json()
        } catch (err) {
            // Non-fatal — path display will show '—'.
            console.error('[Backup path]', err)
        }
    }

    function openPathDialog() {
        pathDraft = pathInfo?.path ?? ''
        pathDialogError = null
        pathDialogOpen = true
    }

    async function submitPathChange() {
        const trimmed = pathDraft.trim()
        if (!trimmed) {
            pathDialogError = language.backupServerPathInputLabel
            return
        }
        pathDialogBusy = true
        pathDialogError = null
        try {
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/backup/server/path', {
                method: 'PUT',
                headers: { 'risu-auth': auth, 'content-type': 'application/json' },
                body: JSON.stringify({ path: trimmed }),
            })
            const json = await res.json().catch(() => ({}))
            if (!res.ok) {
                pathDialogError = json?.error || `HTTP ${res.status}`
                return
            }
            pathInfo = json
            pathDialogOpen = false
            notifySuccess(language.backupServerPathSuccess)
            // Refresh backup list since the dir changed (now empty unless user moved files).
            backupListEl?.loadBackups()
        } catch (err) {
            pathDialogError = err instanceof Error ? err.message : String(err)
        } finally {
            pathDialogBusy = false
        }
    }

    // ── Stats (for disk warnings + insufficient guard) ──────────────────────
    async function loadStats() {
        try {
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/db/stats', { headers: { 'risu-auth': auth } })
            if (!res.ok) return
            const json = await res.json()
            // Prefer backupDisk (mounts to actual backup destination); fall
            // back to disk for older servers that don't yet expose it.
            const d = json?.backupDisk ?? json?.disk
            if (typeof d?.free === 'number') diskFree = d.free
            if (typeof d?.total === 'number') diskTotal = d.total
            if (typeof json?.estimatedBackupSize === 'number') estimatedBackupSize = json.estimatedBackupSize
        } catch { /* non-fatal */ }
    }

    // ── Boot reminder ────────────────────────────────────────────────────────
    async function loadBootReminder() {
        try {
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/backup/boot-reminder', { headers: { 'risu-auth': auth } })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            const json = await res.json()
            bootReminder = !!json.enabled
            bootReminderLoaded = true
        } catch (err) {
            console.error('[Boot reminder]', err)
        }
    }

    async function saveBootReminder(next: boolean) {
        try {
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/backup/boot-reminder', {
                method: 'PUT',
                headers: { 'risu-auth': auth, 'content-type': 'application/json' },
                body: JSON.stringify({ enabled: next }),
            })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            notifySuccess(next ? language.backupBootReminderToggledOn : language.backupBootReminderToggledOff)
        } catch (err) {
            // Optimistic update revert on PUT failure.
            bootReminder = !next
            notifyError('Failed to save: ' + (err instanceof Error ? err.message : String(err)))
        }
    }

    // ── Server backup actions ───────────────────────────────────────────────
    async function createServerBackup() {
        if (!(await alertConfirm(language.backupConfirm))) return
        backupSaving = true
        try {
            await SaveServerBackup()
            backupListEl?.loadBackups()
        } finally {
            backupSaving = false
        }
    }

    async function downloadLocal() {
        if (!(await alertConfirm(language.backupConfirm))) return
        SaveLocalBackup()
    }

    // Confirmation lives inside SaveSettingsOnlyBackup — it needs the server's
    // size breakdown before it can ask anything useful.
    async function downloadSettingsOnly() {
        SaveSettingsOnlyBackup()
    }

    async function restoreFromLocalFile() {
        if (!(await alertConfirm(language.backupLoadConfirm))) return
        if (!(await alertConfirm(language.backupLoadConfirm2))) return
        LoadLocalBackup()
    }

    // ── Backup self-test ────────────────────────────────────────────────────
    async function loadSelfTest() {
        try {
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/maintenance/backup-selftest', { headers: { 'risu-auth': auth } })
            if (!res.ok) return
            selfTest = await res.json()
            selfTestHours = String(selfTest?.settings.intervalHours ?? 24)
        } catch { /* non-fatal */ }
    }

    async function runSelfTest() {
        const id = newProgressId('backup-selftest')
        selfTestJob = id
        try {
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/maintenance/backup-selftest/run', {
                method: 'POST',
                headers: { 'risu-auth': auth, 'content-type': 'application/json' },
                body: JSON.stringify({ progressId: id }),
            })
            const json = await res.json().catch(() => ({}))
            if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`)
            selfTest = json
            void import('src/ts/notifications/systemWatch').then((m) => m.noteBackupSelfTest(json?.last)).catch(() => {})
        } catch (err) {
            notifyError(err instanceof Error ? err.message : String(err))
        } finally {
            selfTestJob = null
        }
    }

    async function saveSelfTestSettings(patch: { enabled?: boolean; intervalHours?: number }) {
        try {
            const auth = await forageStorage.createAuth()
            const res = await fetch('/api/maintenance/backup-selftest/settings', {
                method: 'PUT',
                headers: { 'risu-auth': auth, 'content-type': 'application/json' },
                body: JSON.stringify(patch),
            })
            if (!res.ok) throw new Error(`HTTP ${res.status}`)
            selfTest = await res.json()
            selfTestHours = String(selfTest?.settings.intervalHours ?? 24)
        } catch (err) {
            notifyError(language.dataCare.selfTestSaveFailed + ': ' + (err instanceof Error ? err.message : String(err)))
            await loadSelfTest()
        }
    }

    $effect(() => {
        loadSnapshots()
        loadPath()
        loadLimits()
        loadBootReminder()
        loadStats()
        loadSelfTest()
        loadAutoBackup()
    })
</script>

<p class="text-textcolor2 text-sm mb-4">{language.backupTabDesc}</p>

{#if selfTest?.last && !selfTest.last.ok}
    <div class="bg-draculared/20 border border-draculared/40 rounded-md px-4 py-3 mb-4 flex items-start gap-2.5 text-red-300">
        <TriangleAlertIcon class="size-4 shrink-0 mt-0.5 text-red-400" />
        <div class="flex flex-col gap-1 min-w-0 text-sm leading-relaxed">
            <span class="font-medium">{language.dataCare.selfTestFailedBanner(new Date(selfTest.last.startedAt).toLocaleString())}</span>
            <span class="wrap-break-word">{language.dataCare.selfTestCause}: {selfTest.last.error}</span>
        </div>
    </div>
{/if}

<!-- Backup self-test ───────────────────────────────────────────────────── -->
<div class="border border-darkborderc bg-darkbg/40 rounded-md p-4 mb-4">
    <div class="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <div class="flex items-center gap-2 text-textcolor">
            <ShieldCheckIcon size={16} />
            <span class="font-medium">{language.dataCare.selfTestTitle}</span>
        </div>
        <ShButton variant="outline" size="sm" onclick={runSelfTest} disabled={!!selfTestJob || selfTest?.running}>
            <ShieldCheckIcon size={14} />
            {selfTestJob ? language.dataCare.selfTestRunning : language.dataCare.selfTestRun}
        </ShButton>
    </div>
    <p class="text-textcolor2 text-sm leading-relaxed mb-3">{language.dataCare.selfTestDesc}</p>

    {#if selfTestJob}
        <ProgressBar jobId={selfTestJob} label={language.dataCare.selfTestRunning} phaseLabel={language.dataCare.phase} class="mb-3" />
    {/if}

    {#if selfTest}
        <div class="flex flex-col gap-1 mb-3 text-sm">
            {#if !selfTest.last}
                <span class="text-textcolor2">{language.dataCare.selfTestNever}</span>
            {:else}
                <span class="text-textcolor2">{language.dataCare.selfTestLast(new Date(selfTest.last.startedAt).toLocaleString())}</span>
                {#if selfTest.last.ok}
                    <span class="text-textcolor">{language.dataCare.selfTestOk(selfTest.last.entries, fmtBytes(selfTest.last.bytes), selfTest.last.characters)}</span>
                {:else}
                    <span class="text-draculared">{language.dataCare.selfTestFailed}: {selfTest.last.error}</span>
                {/if}
                {#if selfTest.last.missingAssets > 0}
                    <span class="text-yellow-300 wrap-break-word">{language.dataCare.selfTestMissingAssets(selfTest.last.missingAssets)} {selfTest.last.missingSample.join(', ')}</span>
                {/if}
            {/if}
        </div>
        <div class="flex items-center justify-between gap-3 flex-wrap p-2 border border-darkborderc/50 rounded-md bg-bgcolor/50">
            <label class="flex items-center gap-2 cursor-pointer select-none" title={language.dataCare.selfTestAutoDesc}>
                <ShSwitch checked={selfTest.settings.enabled} onCheckedChange={(v) => saveSelfTestSettings({ enabled: v })} />
                <span class="text-textcolor text-sm">{language.dataCare.selfTestAuto}</span>
            </label>
            <div class="flex items-center gap-2">
                <span class="text-textcolor2 text-xs">{language.dataCare.selfTestInterval}</span>
                <div class="w-20">
                    <ShInput type="number" bind:value={selfTestHours} min={1} max={720} step={1}
                        onchange={() => saveSelfTestSettings({ intervalHours: Number(selfTestHours) })} />
                </div>
            </div>
            {#if selfTest.settings.enabled && selfTest.nextDueAt}
                <span class="text-textcolor2 text-xs w-full">{language.dataCare.selfTestNext(new Date(Math.max(selfTest.nextDueAt, Date.now())).toLocaleString())}</span>
            {/if}
        </div>
    {/if}
</div>

<!-- Server backup section ────────────────────────────────────────────────── -->
<div class="border border-darkborderc bg-darkbg/40 rounded-md p-4 mb-4">
    <div class="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <div class="flex items-center gap-2 text-textcolor">
            <SaveIcon size={16} />
            <span class="font-medium">{language.backupServer}</span>
        </div>
    </div>
    <p class="text-textcolor2 text-sm leading-relaxed mb-3">{language.backupServerDesc}</p>

    {#if insufficientForBackup}
        <div class="bg-draculared/20 border border-draculared/40 rounded-md px-4 py-3 mb-3 flex items-center gap-2.5 text-red-300">
            <TriangleAlertIcon class="size-4 shrink-0 text-red-400" />
            <span class="leading-relaxed text-sm">{language.backupServerInsufficient}</span>
        </div>
    {:else if diskUsageLevel === 'crit' && diskUsedPct != null}
        <div class="bg-draculared/20 border border-draculared/40 rounded-md px-4 py-3 mb-3 flex items-center gap-2.5 text-red-300">
            <TriangleAlertIcon class="size-4 shrink-0 text-red-400" />
            <span class="leading-relaxed text-sm">{language.storageDiskUsageHighWarning(diskUsedPct)}</span>
        </div>
    {:else if diskUsageLevel === 'warn' && diskUsedPct != null}
        <div class="bg-yellow-900/30 border border-yellow-700/40 rounded-md px-4 py-3 mb-3 flex items-center gap-2.5 text-yellow-300">
            <TriangleAlertIcon class="size-4 shrink-0 text-yellow-400" />
            <span class="leading-relaxed text-sm">{language.storageDiskUsageHighWarning(diskUsedPct)}</span>
        </div>
    {/if}

    <div class="flex items-center justify-between gap-3 mb-3 flex-wrap">
        {#if bootReminderLoaded}
            <div class="flex items-center gap-2">
                <label class="flex items-center gap-2 cursor-pointer select-none" title={language.backupBootReminderHint}>
                    <ShSwitch bind:checked={bootReminder} onCheckedChange={(v) => { bootReminder = v; saveBootReminder(v); }} />
                    <span class="text-textcolor text-sm">{language.backupBootReminder}</span>
                </label>
                <Help key="bootBackupReminder" />
            </div>
        {:else}
            <span></span>
        {/if}
        <ShButton variant="primary" onclick={createServerBackup} disabled={backupSaving || insufficientForBackup}>
            <SaveIcon size={16} />
            {language.backupServerCreate}
        </ShButton>
    </div>

    <!-- Path control -->
    <div class="flex items-center gap-2 mb-3 p-2 border border-darkborderc/50 rounded-md bg-bgcolor/50">
        <FolderIcon size={14} class="text-textcolor2 shrink-0" />
        <span class="text-textcolor2 text-xs shrink-0">{language.backupServerPath}:</span>
        <span class="text-textcolor text-xs font-mono truncate flex-1 min-w-0">
            {pathInfo?.path ?? '—'}
        </span>
        {#if pathInfo?.isDefault}
            <span class="text-textcolor2 text-xs shrink-0 opacity-60">({language.backupServerPathDefault})</span>
        {/if}
        <ShButton variant="outline" size="xs" onclick={openPathDialog}>
            {language.backupServerPathChange}
        </ShButton>
    </div>

    <ServerBackupList bind:this={backupListEl} />
</div>

<!-- Scheduled Auto-Backup ────────────────────────────────────────────────── -->
{#if autoBackup}
<div class="border border-darkborderc bg-darkbg/40 rounded-md p-4 mb-4">
    <div class="flex items-center justify-between gap-2 mb-2 flex-wrap">
        <div class="flex items-center gap-2 text-textcolor">
            <ClockIcon size={16} />
            <span class="font-medium">{isKo ? '예약 자동 백업 & 보존 로테이션' : 'Scheduled Auto-Backup & Rotation'}</span>
        </div>
        <ShButton variant="outline" size="sm" onclick={runAutoBackupNow} disabled={autoBackupBusy || autoBackup.running}>
            <SaveIcon size={14} />
            {autoBackupBusy || autoBackup.running ? (isKo ? '백업 중…' : 'Running…') : (isKo ? '지금 자동 백업 실행' : 'Run now')}
        </ShButton>
    </div>
    <p class="text-textcolor2 text-xs leading-relaxed mb-3">
        {isKo
            ? '설정한 주기마다 백업 폴더에 전체 백업(.bin)을 자동 생성하고, 최신 N개만 남긴 채 오래된 자동 백업은 자동 정리합니다. (수동 백업은 지우지 않습니다.)'
            : 'Automatically writes full .bin backups on schedule and rotates old auto-backups beyond the retention limit (manual backups are untouched).'}
    </p>
    <div class="flex items-center justify-between gap-3 flex-wrap p-2.5 border border-darkborderc/50 rounded-md bg-bgcolor/50 text-xs">
        <label class="flex items-center gap-2 cursor-pointer select-none">
            <ShSwitch checked={autoBackup.settings.enabled} onCheckedChange={(v) => saveAutoBackup({ enabled: v })} />
            <span class="text-textcolor text-sm">{isKo ? '예약 자동 백업 켜기' : 'Enable scheduled backups'}</span>
        </label>
        <div class="flex items-center gap-3 flex-wrap">
            <label class="flex items-center gap-1.5 text-textcolor2">
                <span>{isKo ? '주기(시간)' : 'Every (h)'}</span>
                <div class="w-20">
                    <ShInput type="number" bind:value={autoBackupHours} min={1} max={720} step={1}
                        onchange={() => saveAutoBackup({ intervalHours: Number(autoBackupHours) })} />
                </div>
            </label>
            <label class="flex items-center gap-1.5 text-textcolor2">
                <span>{isKo ? '최대 보관 수' : 'Keep'}</span>
                <div class="w-16">
                    <ShInput type="number" bind:value={autoBackupKeep} min={1} max={30} step={1}
                        onchange={() => saveAutoBackup({ keepCount: Number(autoBackupKeep) })} />
                </div>
            </label>
        </div>
        {#if autoBackup.last}
            <div class="w-full text-textcolor2 pt-1 border-t border-darkborderc/30">
                {#if autoBackup.last.ok}
                    {isKo
                        ? `최근 실행: ${new Date(autoBackup.last.finishedAt).toLocaleString()} · ${autoBackup.last.filename ?? ''} (${fmtBytes(autoBackup.last.bytes)})${autoBackup.last.pruned > 0 ? ` · 오래된 ${autoBackup.last.pruned}개 정리됨` : ''}`
                        : `Last run: ${new Date(autoBackup.last.finishedAt).toLocaleString()} · ${autoBackup.last.filename ?? ''} (${fmtBytes(autoBackup.last.bytes)})`}
                {:else}
                    <span class="text-red-400">{isKo ? '최근 실행 실패' : 'Last run failed'}: {autoBackup.last.error}</span>
                {/if}
            </div>
        {/if}
        {#if autoBackup.settings.enabled && autoBackup.nextDueAt}
            <div class="w-full text-textcolor2">
                {isKo ? '다음 예정' : 'Next scheduled'}: {new Date(Math.max(autoBackup.nextDueAt, Date.now())).toLocaleString()}
            </div>
        {/if}
    </div>
</div>
{/if}

<!-- Asset WebP Batch Compressor & Orphan Cleaner ─────────────────────────── -->
<div class="border border-darkborderc bg-darkbg/40 rounded-md p-4 mb-4">
    <div class="flex items-center justify-between gap-2 mb-2 flex-wrap">
        <div class="flex items-center gap-2 text-textcolor">
            <ImageIcon size={16} />
            <span class="font-medium">{isKo ? '에셋 WebP 일괄 압축 & 미사용 에셋 정리' : 'Asset WebP Batch Compressor & Orphan Cleaner'}</span>
        </div>
        <ShButton variant="outline" size="sm" onclick={scanAssets} disabled={assetBusy}>
            <RefreshCwIcon size={14} class={assetBusy ? 'animate-spin' : ''} />
            {isKo ? '용량 스캔하기' : 'Scan assets'}
        </ShButton>
    </div>
    <p class="text-textcolor2 text-xs leading-relaxed mb-3">
        {isKo
            ? '캐릭터·모듈·삽화 에셋 중 대용량 PNG/JPEG 이미지를 WebP로 안전하게 변환해 디스크·백업 용량을 크게 줄이고, 어디에서도 참조되지 않는 고아 에셋을 정리합니다.'
            : 'Batch-convert large PNG/JPEG assets to WebP (rewriting DB & manifest references after taking a safety snapshot) and optionally clean unreferenced orphan files.'}
    </p>
    {#if assetPreview}
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3 text-xs">
            <div class="p-2 rounded border border-darkborderc/50 bg-bgcolor/50">
                <div class="text-textcolor2">{isKo ? '전체 에셋' : 'Total assets'}</div>
                <div class="font-semibold text-textcolor tabular-nums">{assetPreview.totalFiles.toLocaleString()} ({fmtBytes(assetPreview.totalBytes)})</div>
            </div>
            <div class="p-2 rounded border border-darkborderc/50 bg-bgcolor/50">
                <div class="text-textcolor2">{isKo ? 'WebP 변환 대상' : 'Convertible'}</div>
                <div class="font-semibold text-textcolor tabular-nums">{assetPreview.candidateCount.toLocaleString()} ({fmtBytes(assetPreview.candidateBytes)})</div>
            </div>
            <div class="p-2 rounded border border-darkborderc/50 bg-bgcolor/50">
                <div class="text-textcolor2">{isKo ? '예상 절감량' : 'Est. savings'}</div>
                <div class="font-semibold text-emerald-400 tabular-nums">~{fmtBytes(assetPreview.estimatedSavedBytes)}</div>
            </div>
            <div class="p-2 rounded border border-darkborderc/50 bg-bgcolor/50">
                <div class="text-textcolor2">{isKo ? '미사용 고아 에셋' : 'Orphan files'}</div>
                <div class="font-semibold text-amber-400 tabular-nums">{assetPreview.orphanCount.toLocaleString()} ({fmtBytes(assetPreview.orphanBytes)})</div>
            </div>
        </div>
        <div class="flex flex-wrap items-center gap-3 p-2.5 border border-darkborderc/50 rounded-md bg-bgcolor/50 text-xs mb-2">
            <label class="flex items-center gap-1.5 text-textcolor2">
                <span>{isKo ? 'WebP 품질' : 'Quality'}</span>
                <div class="w-16"><ShInput type="number" bind:value={assetQuality} min={50} max={98} step={1} /></div>
            </label>
            <label class="flex items-center gap-1.5 text-textcolor2">
                <span>{isKo ? '최대 해상도' : 'Max dimension'}</span>
                <select bind:value={assetMaxDim} class="px-2 py-1 rounded border border-darkborderc bg-darkbg text-textcolor">
                    <option value="0">{isKo ? '원본 유지' : 'Keep original'}</option>
                    <option value="2048">2048px</option>
                    <option value="1600">1600px</option>
                    <option value="1024">1024px</option>
                </select>
            </label>
            <label class="flex items-center gap-1.5 cursor-pointer select-none text-textcolor">
                <input type="checkbox" bind:checked={assetDeleteOrphans} />
                <span>{isKo ? `미사용 고아 에셋 함께 삭제 (${assetPreview.orphanCount}개)` : `Delete orphan assets (${assetPreview.orphanCount})`}</span>
            </label>
            <div class="ml-auto">
                <ShButton variant="primary" size="sm" onclick={runAssetCompress} disabled={assetBusy || (assetPreview.candidateCount === 0 && (!assetDeleteOrphans || assetPreview.orphanCount === 0))}>
                    {assetBusy ? (isKo ? '변환 중…' : 'Compressing…') : (isKo ? '일괄 압축 실행' : 'Run compression')}
                </ShButton>
            </div>
        </div>
    {/if}
    {#if assetResult}
        <div class="text-xs text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-md p-2.5">
            {isKo
                ? `완료: ${assetResult.converted}개 WebP 변환 (${fmtBytes(assetResult.savedBytes)} 절감)${assetResult.orphansDeleted > 0 ? ` · 고아 ${assetResult.orphansDeleted}개 삭제 (${fmtBytes(assetResult.orphanBytesFreed)})` : ''}${assetResult.failed > 0 ? ` · 실패 ${assetResult.failed}개` : ''}`
                : `Done: converted ${assetResult.converted} (${fmtBytes(assetResult.savedBytes)} saved), deleted ${assetResult.orphansDeleted} orphans (${fmtBytes(assetResult.orphanBytesFreed)})`}
        </div>
    {/if}
</div>

<!-- Cloud Encrypted Sync ─────────────────────────────────────────────────── -->
<CloudSyncSection />

<!-- Snapshot section ─────────────────────────────────────────────────────── -->
<div class="border border-darkborderc bg-darkbg/40 rounded-md p-4 mb-4">
    <div class="flex items-center justify-between gap-2 mb-3">
        <div class="flex items-center gap-2 text-textcolor">
            <CameraIcon size={16} />
            <span class="font-medium">{language.backupSnapshot}</span>
        </div>
        <ShButton variant="outline" size="sm" onclick={loadSnapshots} disabled={snapshotLoading}>
            <RefreshCwIcon size={14} class={snapshotLoading ? 'animate-spin' : ''} />
        </ShButton>
    </div>
    <p class="text-textcolor2 text-sm leading-relaxed mb-3">{language.storageBackupsAutoDesc}</p>

    <!-- Retention limits row -->
    {#if limits}
        <div class="flex items-start gap-2 mb-3 p-2 border border-darkborderc/50 rounded-md bg-bgcolor/50">
            <!-- Stacked so the (now longer) "current/savings" line wraps to as many
                 lines as it needs on a narrow phone instead of being truncated. -->
            <div class="flex flex-col gap-0.5 flex-1 min-w-0">
                <span class="text-textcolor2 text-xs">{language.backupSnapshotLimits(limits.maxCount, limits.maxBytes)}</span>
                <span class="text-textcolor2 text-xs opacity-70 wrap-break-word">
                    {language.backupSnapshotLimitsCurrent(limits.currentCount, limits.currentBytes, limits.logicalBytes)}
                </span>
            </div>
            <div class="shrink-0">
                <ShButton variant="outline" size="xs" onclick={openLimitsDialog}>
                    {language.backupSnapshotLimitsChange}
                </ShButton>
            </div>
        </div>
    {/if}

    {#if snapshotError}
        <ShAlert variant="destructive">
            {#snippet icon()}<TriangleAlertIcon />{/snippet}
            {snapshotError}
        </ShAlert>
    {:else if snapshots.length === 0 && !snapshotLoading}
        <p class="text-textcolor2 text-sm">{language.backupSnapshotEmpty}</p>
    {:else if snapshots.length > 0}
        <div class="border border-darkborderc rounded-md bg-darkbg/30 overflow-hidden">
            {#each snapshots as snap, i (snap.key)}
                <div class="flex items-center gap-3 px-3 py-2 {i > 0 ? 'border-t border-darkborderc/50' : ''}">
                    <div class="flex flex-col min-w-0 flex-1">
                        <span class="text-sm text-textcolor">
                            {snap.timestamp ? new Date(snap.timestamp).toLocaleString() : snap.key}
                        </span>
                        <span class="text-xs text-textcolor2 tabular-nums">{fmtBytes(snap.size)}</span>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                        <button class="text-textcolor2 hover:text-primary cursor-pointer" title={language.backupSnapshotRestore} aria-label={language.backupSnapshotRestore}
                            onclick={() => restoreSnapshot(snap)}>
                            <RotateCcwIcon size={18}/>
                        </button>
                        <button class="text-textcolor2 hover:text-red-400 cursor-pointer" title={language.backupSnapshotDelete} aria-label={language.backupSnapshotDelete}
                            onclick={() => deleteSnapshot(snap)}>
                            <TrashIcon size={18}/>
                        </button>
                    </div>
                </div>
            {/each}
        </div>
    {/if}
</div>

<!-- Storage format (0.9.0: new format / back to the old one) ──────────────── -->
<StorageFormatSection />

<!-- Local backup section ────────────────────────────────────────────────── -->
<div class="border border-darkborderc bg-darkbg/40 rounded-md p-4 mb-4">
    <div class="flex items-center gap-2 text-textcolor mb-3">
        <DownloadIcon size={16} />
        <span class="font-medium">{language.backupLocal}</span>
    </div>
    <p class="text-textcolor2 text-sm leading-relaxed mb-3">{language.backupLocalDesc}</p>

    <div class="flex flex-col gap-3">
        <div class="flex items-center justify-between gap-3 p-3 border border-darkborderc/50 rounded-md bg-bgcolor/50">
            <div class="flex flex-col min-w-0 flex-1">
                <span class="text-textcolor text-sm font-medium">{language.backupLocalDownload}</span>
                <span class="text-textcolor2 text-xs leading-relaxed mt-0.5">{language.backupLocalDownloadDesc}</span>
            </div>
            <ShButton variant="outline" size="sm" onclick={downloadLocal}>
                <DownloadIcon size={14} />
                {language.backupLocalDownload}
            </ShButton>
        </div>
        <div class="flex items-center justify-between gap-3 p-3 border border-darkborderc/50 rounded-md bg-bgcolor/50">
            <div class="flex flex-col min-w-0 flex-1">
                <span class="text-textcolor text-sm font-medium">{language.backupSettingsOnly}</span>
                <span class="text-textcolor2 text-xs leading-relaxed mt-0.5">{language.backupSettingsOnlyDesc}</span>
            </div>
            <ShButton variant="outline" size="sm" onclick={downloadSettingsOnly}>
                <SettingsIcon size={14} />
                {language.backupSettingsOnly}
            </ShButton>
        </div>
        <div class="flex items-center justify-between gap-3 p-3 border border-darkborderc/50 rounded-md bg-bgcolor/50">
            <div class="flex flex-col min-w-0 flex-1">
                <span class="text-textcolor text-sm font-medium">{language.loadBackupLocal}</span>
                <span class="text-textcolor2 text-xs leading-relaxed mt-0.5">{language.backupLocalRestoreDesc}</span>
            </div>
            <ShButton variant="outline" size="sm" onclick={restoreFromLocalFile}>
                <UploadIcon size={14} />
                {language.loadBackupLocal}
            </ShButton>
        </div>
    </div>
</div>

<!-- Path-change dialog ──────────────────────────────────────────────────── -->
<ShDialog bind:open={pathDialogOpen} size="lg">
    {#snippet title()}{language.backupServerPathDialog}{/snippet}
    <p class="text-textcolor2 text-sm leading-relaxed mb-3">{language.backupServerPathDialogDesc}</p>
    <label class="flex flex-col gap-1">
        <span class="text-textcolor2 text-sm">{language.backupServerPathInputLabel}</span>
        <ShInput bind:value={pathDraft} placeholder="/absolute/path/to/backups" />
    </label>
    {#if pathDialogError}
        <ShAlert variant="destructive" className="mt-3">
            {#snippet icon()}<TriangleAlertIcon />{/snippet}
            {pathDialogError}
        </ShAlert>
    {/if}
    {#snippet footer()}
        <div class="flex justify-end gap-2">
            <ShButton variant="outline" onclick={() => (pathDialogOpen = false)} disabled={pathDialogBusy}>
                {language.cancel}
            </ShButton>
            <ShButton variant="primary" onclick={submitPathChange} disabled={pathDialogBusy}>
                {language.confirm}
            </ShButton>
        </div>
    {/snippet}
</ShDialog>

<!-- Snapshot limits dialog ──────────────────────────────────────────────── -->
<ShDialog bind:open={limitsDialogOpen} size="lg">
    {#snippet title()}{language.backupSnapshotLimitsDialog}{/snippet}
    <p class="text-textcolor2 text-sm leading-relaxed mb-3">{language.backupSnapshotLimitsDialogDesc}</p>
    {#if limits}
        <div class="flex flex-col gap-3">
            <label class="flex flex-col gap-1">
                <span class="text-textcolor2 text-sm">{language.backupSnapshotLimitsCount}</span>
                <ShInput type="number" bind:value={limitsDraftCount}
                    min={limits.bounds.minCount} max={limits.bounds.maxCount} step={1} />
                <span class="text-textcolor2 text-xs opacity-70">
                    {language.backupSnapshotLimitsCountRange(limits.bounds.minCount, limits.bounds.maxCount)}
                </span>
            </label>
            <label class="flex flex-col gap-1">
                <span class="text-textcolor2 text-sm">{language.backupSnapshotLimitsBytes}</span>
                <ShInput type="number" bind:value={limitsDraftMB}
                    min={Math.round(limits.bounds.minBytes / 1024 / 1024)}
                    max={Math.round(limits.bounds.maxBytes / 1024 / 1024)}
                    step={10} />
                <span class="text-textcolor2 text-xs opacity-70">
                    {language.backupSnapshotLimitsBytesRange(
                        Math.round(limits.bounds.minBytes / 1024 / 1024),
                        Math.round(limits.bounds.maxBytes / 1024 / 1024)
                    )}
                </span>
            </label>
        </div>
    {/if}
    {#if limitsDialogError}
        <ShAlert variant="destructive" className="mt-3">
            {#snippet icon()}<TriangleAlertIcon />{/snippet}
            {limitsDialogError}
        </ShAlert>
    {/if}
    {#snippet footer()}
        <div class="flex justify-end gap-2">
            <ShButton variant="outline" onclick={() => (limitsDialogOpen = false)} disabled={limitsDialogBusy}>
                {language.cancel}
            </ShButton>
            <ShButton variant="primary" onclick={submitLimits} disabled={limitsDialogBusy}>
                {language.confirm}
            </ShButton>
        </div>
    {/snippet}
</ShDialog>
