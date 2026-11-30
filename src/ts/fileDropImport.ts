/**
 * Imports files dropped on the app window, through the same importers the
 * file pickers use: presets, then modules, then characters (one batch each,
 * see batchImport.ts for progress and the multi-file summary).
 */
import { get } from 'svelte/store'
import { toast } from 'svelte-sonner'
import { language } from 'src/lang'
import { accountImportBlocking, alertStore, loadedStore } from './stores.svelte'
import { notifyError, notifySuccess, notifyWarning } from './alert'
import { classifyDroppedFiles, dropBlockReason, type DropBlockReason } from './fileDrop'
import { lowerCaseExtension } from './cardImportRules'

let importing = false

/** Why a drop right now would be refused, or null when it would be imported. */
export function currentDropBlockReason(): DropBlockReason | null {
    return dropBlockReason({
        ready: !!get(loadedStore) && !get(accountImportBlocking),
        alertType: get(alertStore)?.type ?? 'none',
        importing,
    })
}

function blockedMessage(reason: DropBlockReason): string {
    if (reason === 'importing') return language.fileDrop.busyImporting
    if (reason === 'notReady') return language.fileDrop.busyNotReady
    return language.fileDrop.busyDialog
}

export async function importDroppedFiles(files: readonly File[]): Promise<void> {
    if (files.length === 0) return
    const blocked = currentDropBlockReason()
    if (blocked) {
        // toast, not notify*: notify* would clear an in-flight progress dialog.
        toast.warning(blockedMessage(blocked))
        return
    }
    const { presets, modules, characters, unsupported } = classifyDroppedFiles(files)
    if (unsupported.length > 0) {
        notifyWarning(language.fileDrop.unsupported(unsupported.length), {
            description: unsupported.slice(0, 10).map((f) => f.name).join(', ') + (unsupported.length > 10 ? ` … +${unsupported.length - 10}` : ''),
        })
    }
    if (presets.length + modules.length + characters.length === 0) return

    importing = true
    try {
        if (presets.length > 0) {
            const { importPreset } = await import('./storage/database.svelte')
            for (const file of presets) {
                try {
                    // importPreset compares extensions exactly; classifyDroppedFiles ignores case
                    await importPreset({ name: lowerCaseExtension(file.name), data: new Uint8Array(await file.arrayBuffer()) })
                    notifySuccess(language.successImport)
                } catch (error) {
                    notifyError(language.fileDrop.failedOne(file.name), { description: error instanceof Error ? error.message : String(error) })
                }
            }
        }
        if (modules.length > 0) {
            const { importModuleFiles } = await import('./process/modules')
            // File objects: .risum / .charx stream to the server (0.8.0) instead of being read here
            // importModuleFile compares extensions exactly (X.RISUM would be read as JSON)
            const read = modules.map((f) => ({ name: lowerCaseExtension(f.name), data: f as Blob }))
            const result = await importModuleFiles(read)
            reportSingleFailure(modules.length, result?.failed)
        }
        if (characters.length > 0) {
            const { importCharacterFiles } = await import('./characterCards')
            const result = await importCharacterFiles(characters)
            reportSingleFailure(characters.length, result?.failed)
        }
    } finally {
        importing = false
    }
}

/**
 * With several files runBatchImport already lists each failure by name; a
 * single file gets only the importer's own error dialog, so name it here too.
 */
function reportSingleFailure(total: number, failed: { name: string; reason: string }[] | undefined) {
    if (total !== 1 || !failed?.length) return
    const [{ name, reason }] = failed
    // toast directly: the importer's error dialog with the reason stays open.
    toast.error(language.fileDrop.failedOne(name), { description: reason })
}
