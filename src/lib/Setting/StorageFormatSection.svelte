<script lang="ts">
    // 0.9.0 R11: the server's storage format (Settings → System → Backups).
    // Shows the format, why this start did not move the data, "try again",
    // the next-start setting and "back to the old format". Logic and the
    // server calls: src/ts/storage/storageFormat.ts. Hidden on a server
    // without the API (404) and on a folder this build cannot open.
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'
    import ShDialog from 'src/lib/UI/GUI/ShDialog.svelte'
    import { DatabaseIcon, RotateCcwIcon, TriangleAlertIcon, LoaderCircleIcon, RefreshCwIcon, TrashIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import {
        MAX_MIGRATION_TRIES,
        StorageFormatRequestError,
        attemptsExhausted,
        changeStorageFormatSetting,
        dropLegacyCopy,
        showDropCopy,
        newerRevert,
        revertOutcomeOf,
        startNoteOf,
        isRevertRunning,
        loadStorageFormat,
        nextStartWantsRows,
        revertStorageFormat,
        settingChangeable,
        showRetry,
        showRevert,
        triesOnRecord,
        willMoveAtNextStart,
        type LoadResult,
        type StorageFormat,
        type StorageFormatStatus,
    } from 'src/ts/storage/storageFormat'

    let load = $state<LoadResult | null>(null)
    // What this page asked the server for (the status shows the current start only).
    let asked = $state<StorageFormat | null>(null)
    let retried = $state(false)
    let busy = $state<'revert' | 'setting' | 'copy' | null>(isRevertRunning() ? 'revert' : null)
    let confirmOpen = $state(false)
    // This page's own revert; else the one the server kept for this run (`lastRevert`).
    let revertOutcome = $state<{ ok: boolean; skipped: string[]; message: string } | null>(null)
    let settingError = $state<string | null>(null)
    let copyConfirmOpen = $state(false)
    let copyOutcome = $state<{ dropped: boolean; removedBytes: number; error: string | null } | null>(null)

    const t = $derived(language.storageFormat)
    const status = $derived<StorageFormatStatus | null>(load?.kind === 'ok' ? load.status : null)
    // The note tells what THIS start did; after a revert on this page (or a
    // "migrated" note on a folder that is old-format again) it no longer fits.
    const outcome = $derived(revertOutcome ?? revertOutcomeOf(status?.lastRevert))
    const note = $derived.by(() => {
        const n = startNoteOf(status)
        if (outcome?.ok || (n.kind === 'migrated' && status?.format !== 'rows')) return { kind: 'none' as const }
        return n
    })
    const mb = (b: number) => Math.floor(b / 1024 / 1024)
    const tries = $derived(status ? triesOnRecord(status) : 0)
    const wantsRows = $derived(status ? nextStartWantsRows(status, asked) : false)
    const willMove = $derived(status ? willMoveAtNextStart(status, wantsRows) : false)

    function fmtBytes(n: number): string {
        if (n < 1024) return `${n} B`
        if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
        if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(0)} MB`
        return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`
    }

    function messageOf(err: unknown): string {
        if (err instanceof StorageFormatRequestError && err.status === 423) return t.sessionBusy
        return err instanceof Error ? err.message : String(err)
    }

    async function refresh() {
        load = await loadStorageFormat()
    }

    async function setNextStart(change: { format?: StorageFormat; resetAttempts?: true }) {
        if (busy) return
        busy = 'setting'
        settingError = null
        try {
            const r = await changeStorageFormatSetting(change)
            if (r?.status) load = { kind: 'ok', status: r.status }
            if (change.format) asked = change.format
            retried = !!change.resetAttempts
        } catch (err) {
            settingError = messageOf(err)
        } finally {
            busy = null
        }
    }

    async function revert() {
        confirmOpen = false
        if (busy) return
        busy = 'revert'
        revertOutcome = null
        copyOutcome = null
        settingError = null
        const before = status?.lastRevert ?? null
        try {
            const r = await revertStorageFormat()
            if (r?.status) load = { kind: 'ok', status: r.status }
            // The server writes the setting `legacy` with the revert.
            asked = 'legacy'
            retried = false
            revertOutcome = { ok: true, skipped: r.skippedSnapshots, message: '' }
        } catch (err) {
            const cutOff = err instanceof StorageFormatRequestError && err.status === null
            // The server finishes a revert whose request was cut off, and the
            // status read waits for it: read what really happened.
            await refresh()
            const now = load?.kind === 'ok' ? load.status : null
            const kept = newerRevert(before, now?.lastRevert) ? revertOutcomeOf(now?.lastRevert) : null
            if (kept) {
                revertOutcome = kept
                if (kept.ok) asked = 'legacy'
            } else if (cutOff && now && now.format === 'legacy') {
                revertOutcome = { ok: true, skipped: [], message: '' }
                asked = 'legacy'
            } else {
                revertOutcome = { ok: false, skipped: [], message: cutOff ? `${t.revertConnectionLost} (${messageOf(err)})` : messageOf(err) }
            }
        } finally {
            busy = null
        }
    }

    async function dropCopy() {
        copyConfirmOpen = false
        if (busy) return
        busy = 'copy'
        copyOutcome = null
        try {
            const r = await dropLegacyCopy()
            if (r?.status) load = { kind: 'ok', status: r.status }
            copyOutcome = { dropped: !!r.dropped, removedBytes: Number(r.removedBytes) || 0, error: null }
        } catch (err) {
            copyOutcome = { dropped: false, removedBytes: 0, error: messageOf(err) }
            await refresh()
        } finally {
            busy = null
        }
    }

    $effect(() => { void refresh() })
</script>

{#if load?.kind === 'error'}
    <div class="border border-darkborderc bg-darkbg/40 rounded-md p-4 mb-4" data-testid="storage-format">
        <div class="flex items-center gap-2 text-textcolor mb-2">
            <DatabaseIcon size={16} />
            <span class="font-medium">{t.title}</span>
        </div>
        <div class="flex items-start justify-between gap-2 flex-wrap">
            <span class="text-draculared text-sm wrap-break-word min-w-0">{t.loadFailed}: {load.status === 423 ? t.sessionBusy : load.message}</span>
            <ShButton variant="outline" size="sm" onclick={refresh}>
                <RefreshCwIcon size={14} />
                {t.reload}
            </ShButton>
        </div>
    </div>
{:else if status?.locked && note.kind === 'rowsMissing'}
    <div class="border border-darkborderc bg-darkbg/40 rounded-md p-4 mb-4" data-testid="storage-format">
        <div class="flex items-center gap-2 text-textcolor mb-2">
            <DatabaseIcon size={16} />
            <span class="font-medium">{t.title}</span>
        </div>
        <p class="text-yellow-300 text-sm leading-relaxed" data-testid="storage-format-note">{t.noteRowsMissing}</p>
    </div>
{:else if status && !status.locked}
    <div class="border border-darkborderc bg-darkbg/40 rounded-md p-4 mb-4" data-testid="storage-format">
        <div class="flex items-center gap-2 text-textcolor mb-2">
            <DatabaseIcon size={16} />
            <span class="font-medium">{t.title}</span>
        </div>
        <p class="text-textcolor2 text-sm leading-relaxed mb-3">{t.desc}</p>

        <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mb-3 p-2 border border-darkborderc/50 rounded-md bg-bgcolor/50">
            <span class="text-textcolor2 text-xs shrink-0">{t.current}</span>
            <span class="text-textcolor text-sm font-medium" data-testid="storage-format-current">
                {status.format === 'rows' ? t.formatRows : t.formatLegacy}
            </span>
        </div>

        {#if outcome}
            <div class="mb-3 text-sm leading-relaxed" role="status" data-testid="storage-format-revert-result">
                {#if outcome.ok}
                    <p class="text-textcolor">{t.revertDone}</p>
                    {#if outcome.skipped.length > 0}
                        <p class="text-yellow-300 mt-1">{t.revertSkipped(outcome.skipped.length)}</p>
                        <ul class="list-disc pl-5 text-textcolor2 text-xs font-mono">
                            {#each outcome.skipped as name (name)}
                                <li class="wrap-break-word">{name}</li>
                            {/each}
                        </ul>
                    {/if}
                {:else}
                    <p class="text-draculared">{t.revertFailed}</p>
                    <p class="text-textcolor2 text-xs wrap-break-word">{t.details}: {outcome.message}</p>
                {/if}
            </div>
        {/if}

        <!-- What this start did -->
        {#if note.kind !== 'none' || (status.format === 'legacy' && tries > 0)}
            <div class="flex flex-col gap-1 mb-3 text-sm leading-relaxed" data-testid="storage-format-note">
                {#if note.kind === 'migrated'}
                    <span class="text-textcolor">{t.noteMigrated}</span>
                {:else if note.kind === 'discardedUnfinished'}
                    <span class="text-textcolor">{t.noteDiscarded}</span>
                {:else if note.kind === 'gaveUp' || (status.format === 'legacy' && attemptsExhausted(status) && note.kind === 'none')}
                    <span class="text-yellow-300">{t.noteGaveUp((note.kind === 'gaveUp' ? note.max : null) ?? MAX_MIGRATION_TRIES)}</span>
                {:else if note.kind === 'skippedMemory'}
                    {#if note.freeBytes == null && note.limitBytes != null}
                        <span class="text-yellow-300">{t.noteMemoryUnknown}</span>
                        {#if note.docBytes != null}
                            <span class="text-textcolor2 text-xs">{t.noteMemoryLimitNumbers(mb(note.docBytes), mb(note.limitBytes))}</span>
                        {/if}
                    {:else}
                        <span class="text-yellow-300">{t.noteMemory}</span>
                        {#if note.freeBytes != null && note.needBytes != null}
                            <span class="text-textcolor2 text-xs">{t.noteMemoryNumbers(mb(note.freeBytes), mb(note.needBytes))}</span>
                        {/if}
                    {/if}
                    <span class="text-textcolor2">{t.noteTryAgainNext}</span>
                {:else if note.kind === 'skippedSpace'}
                    <span class="text-yellow-300">{t.noteSpace}</span>
                    {#if note.freeBytes != null && note.needBytes != null}
                        <span class="text-textcolor2 text-xs">{t.noteSpaceNumbers(fmtBytes(note.freeBytes), fmtBytes(note.needBytes))}</span>
                    {/if}
                    <span class="text-textcolor2">{t.noteTryAgainNext}</span>
                {:else if note.kind === 'skippedOldData'}
                    <span class="text-yellow-300">{t.noteOldData}</span>
                    <span class="text-textcolor2">{t.noteTryAgainNext}</span>
                {:else if note.kind === 'skippedOther'}
                    <span class="text-yellow-300">{t.noteSkippedOther}</span>
                    <span class="text-textcolor2">{t.noteTryAgainNext}</span>
                    <span class="text-textcolor2 text-xs wrap-break-word">{t.details}: {note.detail}</span>
                {:else if note.kind === 'failed' || (status.format === 'legacy' && tries > 0)}
                    <span class="text-yellow-300">{t.noteFailed(Math.max(1, (note.kind === 'failed' ? note.tries : null) ?? tries), (note.kind === 'failed' ? note.max : null) ?? MAX_MIGRATION_TRIES)}</span>
                    {#if !attemptsExhausted(status)}
                        <span class="text-textcolor2">{t.noteTryAgainNext}</span>
                    {/if}
                    {#if (note.kind === 'failed' ? note.detail : status.lastMigrationFailure?.error)}
                        <span class="text-textcolor2 text-xs wrap-break-word">{t.details}: {note.kind === 'failed' ? note.detail : status.lastMigrationFailure?.error}</span>
                    {/if}
                {:else if note.kind === 'other'}
                    <span class="text-textcolor2 wrap-break-word">{t.noteOther} {note.detail}</span>
                {/if}
            </div>
        {/if}

        {#if (status.rows?.verifyMismatches ?? 0) > 0}
            <div class="flex items-start gap-2 mb-3 text-sm text-yellow-300">
                <TriangleAlertIcon class="size-4 shrink-0 mt-0.5" />
                <span class="leading-relaxed">{t.verifyMismatches(status.rows?.verifyMismatches ?? 0)}</span>
            </div>
        {/if}

        <!-- Old format: move at the next start, try again, or keep it -->
        {#if status.format === 'legacy'}
            <div class="flex flex-col gap-2 p-3 border border-darkborderc/50 rounded-md bg-bgcolor/50">
                <span class="text-textcolor text-sm font-medium">{t.moveTitle}</span>
                <span class="text-textcolor2 text-xs leading-relaxed">{t.moveDesc}</span>
                <span class="text-textcolor text-sm" data-testid="storage-format-next">
                    {#if showRetry(status, wantsRows)}{t.retryHint}{:else if willMove}{retried ? t.retryDone : t.moveOn}{:else}{t.moveOff}{/if}
                </span>
                {#if !settingChangeable(status)}
                    <span class="text-textcolor2 text-xs">{t.envFixed(status.formatFromEnv ?? '')}</span>
                {:else}
                    <div class="flex justify-end">
                        {#if showRetry(status, wantsRows)}
                            <ShButton variant="primary" size="sm" onclick={() => setNextStart({ resetAttempts: true })} disabled={!!busy}>
                                <RefreshCwIcon size={14} />
                                {t.retry}
                            </ShButton>
                        {:else if willMove}
                            <ShButton variant="outline" size="sm" onclick={() => setNextStart({ format: 'legacy' })} disabled={!!busy}>
                                {t.keepButton}
                            </ShButton>
                        {:else}
                            <ShButton variant="primary" size="sm" onclick={() => setNextStart({ format: 'rows' })} disabled={!!busy}>
                                <DatabaseIcon size={14} />
                                {t.moveButton}
                            </ShButton>
                        {/if}
                    </div>
                {/if}
            </div>
        {/if}

        {#if settingError}
            <p class="text-draculared text-sm mt-2 wrap-break-word" role="alert">{t.changeFailed}: {settingError}</p>
        {/if}

        <!-- New format: the old-format copy kept at the move -->
        {#if showDropCopy(status) || busy === 'copy'}
            <div class="flex flex-col gap-2 p-3 mb-3 border border-darkborderc/50 rounded-md bg-bgcolor/50" data-testid="storage-format-copy">
                <div class="flex items-baseline justify-between gap-2 flex-wrap">
                    <span class="text-textcolor text-sm font-medium">{t.copyTitle}</span>
                    {#if typeof status.legacyKept === 'number'}
                        <span class="text-textcolor2 text-xs tabular-nums">{fmtBytes(status.legacyKept)}</span>
                    {/if}
                </div>
                <span class="text-textcolor2 text-xs leading-relaxed">{t.copyDesc}</span>
                <div class="flex justify-end">
                    <ShButton variant="outline" size="sm" onclick={() => (copyConfirmOpen = true)} disabled={!!busy}>
                        {#if busy === 'copy'}
                            <LoaderCircleIcon size={14} class="animate-spin" />
                        {:else}
                            <TrashIcon size={14} />
                        {/if}
                        {t.copyButton}
                    </ShButton>
                </div>
            </div>
        {/if}
        {#if copyOutcome}
            <p class="text-sm leading-relaxed mb-3 wrap-break-word {copyOutcome.error ? 'text-draculared' : 'text-textcolor'}" role="status" data-testid="storage-format-copy-result">
                {#if copyOutcome.error}{t.copyFailed}: {copyOutcome.error}{:else if copyOutcome.dropped}{t.copyDropped(fmtBytes(copyOutcome.removedBytes))}{:else}{t.copyNothing}{/if}
            </p>
        {/if}

        <!-- New format: back to the old one -->
        {#if showRevert(status) || busy === 'revert'}
            <div class="flex flex-col gap-2 p-3 border border-darkborderc/50 rounded-md bg-bgcolor/50">
                <span class="text-textcolor text-sm font-medium">{t.revertTitle}</span>
                <span class="text-textcolor2 text-xs leading-relaxed">{t.revertDesc}</span>
                <div class="flex justify-end">
                    <ShButton variant="outline" size="sm" onclick={() => (confirmOpen = true)} disabled={!!busy} className="h-auto min-h-8 whitespace-normal text-left">
                        {#if busy === 'revert'}
                            <LoaderCircleIcon size={14} class="animate-spin" />
                        {:else}
                            <RotateCcwIcon size={14} />
                        {/if}
                        {t.revertButton}
                    </ShButton>
                </div>
            </div>
        {/if}

        {#if busy === 'revert'}
            <p class="text-textcolor text-sm mt-2 flex items-center gap-2" role="status" data-testid="storage-format-reverting">
                <LoaderCircleIcon size={14} class="animate-spin shrink-0" />
                {t.reverting}
            </p>
        {/if}

    </div>

    <ShDialog bind:open={copyConfirmOpen} size="lg">
        {#snippet title()}{t.copyConfirmTitle}{/snippet}
        <p class="text-sm text-textcolor leading-relaxed" data-testid="storage-format-copy-confirm">{t.copyConfirmBody(fmtBytes(status.legacyKept ?? 0))}</p>
        {#snippet footer()}
            <div class="flex justify-end gap-2 flex-wrap">
                <ShButton variant="outline" onclick={() => (copyConfirmOpen = false)}>{t.cancel}</ShButton>
                <ShButton variant="destructive" onclick={dropCopy} disabled={!!busy}>{t.copyConfirmButton}</ShButton>
            </div>
        {/snippet}
    </ShDialog>

    <ShDialog bind:open={confirmOpen} size="lg">
        {#snippet title()}{t.confirmTitle}{/snippet}
        <div class="flex flex-col gap-2 text-sm text-textcolor leading-relaxed" data-testid="storage-format-confirm">
            <p>{t.confirmData}</p>
            <p>{t.confirmDowngrade}</p>
            <p class="text-textcolor2">{t.confirmTime}</p>
            <p class="text-textcolor2">{status.formatFromEnv === 'rows' ? t.confirmNextEnv : t.confirmNext}</p>
        </div>
        {#snippet footer()}
            <div class="flex justify-end gap-2 flex-wrap">
                <ShButton variant="outline" onclick={() => (confirmOpen = false)}>{t.cancel}</ShButton>
                <ShButton variant="primary" onclick={revert} disabled={!!busy}>{t.confirmButton}</ShButton>
            </div>
        {/snippet}
    </ShDialog>
{/if}
