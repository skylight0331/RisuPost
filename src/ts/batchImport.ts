/**
 * Runs several file imports one after another. A failing file never stops
 * the rest; with more than one file a single summary is shown at the end.
 *
 * Importers report failures in different ways (throwing, alertError, returning
 * nothing), so each step decides success itself and the alert left on screen
 * right after a failed step is taken as its reason.
 */
import { get } from "svelte/store"
import { toast } from "svelte-sonner"
import { language } from "src/lang"
import { alertClear, alertError, notifySuccess } from "./alert"
import { alertStore } from "./stores.svelte"

export interface BatchImportFile {
    name: string
}

export interface BatchImportResult {
    ok: number
    skipped: number
    failed: { name: string; reason: string }[]
}

/**
 * `run` returns true on success and 'skipped' when the user declined that file
 * (a duplicate or permission prompt); false, a thrown error or an error alert count as failure.
 */
export async function runBatchImport<T extends BatchImportFile>(
    files: readonly T[],
    run: (file: T, session: AbortSignal) => Promise<boolean | 'skipped'>,
): Promise<BatchImportResult> {
    const result: BatchImportResult = { ok: 0, skipped: 0, failed: [] }
    const total = files.length
    if (total === 0) return result
    const multi = total > 1
    const toastId = multi ? `batch-import-${Date.now()}` : undefined
    for (let i = 0; i < total; i++) {
        const file = files[i]
        if (multi) {
            // Importers reuse the blocking alert for their own progress, so the
            // overall position lives in a toast that stays visible meanwhile.
            toast.loading(language.organize.importProgress(i + 1, total, file.name), { id: toastId, duration: Infinity })
            alertClear()
        }
        let ok: boolean | 'skipped' = false
        let reason = ''
        // Server importers can return null after dispatching the handoff.
        // Stop the whole batch before another file or a summary can replace
        // the writer-session prompt, even when the importer did not throw.
        const session = new AbortController()
        const lost = () => session.abort()
        window.addEventListener('risu-session-deactivated', lost)
        try {
            ok = await run(file, session.signal)
        } catch (error) {
            if ((error as { status?: number })?.status === 423) lost()
            reason = error instanceof Error ? error.message : String(error)
            // A single file keeps the importer's usual error dialog.
            if (!multi && !session.signal.aborted) alertError(error)
        } finally {
            window.removeEventListener('risu-session-deactivated', lost)
        }
        if (session.signal.aborted) {
            if (multi) toast.dismiss(toastId)
            const type = get(alertStore)?.type
            if (type === 'wait' || type === 'progress') alertClear()
            if (ok === true) result.ok++
            else result.failed.push({ name: file.name, reason: reason || language.organize.importUnknownError })
            result.skipped += total - i - 1
            return result
        }
        if (ok === 'skipped') {
            result.skipped++
            continue
        }
        if (ok) {
            result.ok++
            continue
        }
        if (!reason) {
            const alert = get(alertStore)
            if (alert && (alert.type === 'error' || alert.type === 'normal') && alert.msg) reason = alert.msg
        }
        result.failed.push({ name: file.name, reason: reason || language.organize.importUnknownError })
    }
    if (multi) {
        toast.dismiss(toastId)
        const summary = language.organize.importSummary(result.ok, result.skipped, result.failed.length)
        if (result.failed.length > 0) {
            const lines = result.failed.slice(0, 20).map((f) => `• ${f.name}: ${f.reason}`)
            if (result.failed.length > 20) lines.push(`• … +${result.failed.length - 20}`)
            alertError(`${summary}\n${lines.join('\n')}`)
            void import('./notifications/systemWatch').then((m) => m.noteImportFailures(result.ok, result.failed)).catch(() => {})
        } else {
            alertClear()
            notifySuccess(summary)
        }
    }
    return result
}
