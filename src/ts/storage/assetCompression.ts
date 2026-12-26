import { get } from 'svelte/store'
import { isAnyGenerating, preparingGenerations } from '../process/generationState'
import { editingTurns, pendingAttachments } from '../sync/screenRest.svelte'
import { toolsBusy } from '../postTools/activity'
import { doingAlert } from '../alert'
import { checkpointChatDraft, draftRevision } from './chatDraft'
import { flushSaves, hasUnsavedChanges } from './saveLoop.svelte'

function busy() {
    return get(isAnyGenerating) || get(preparingGenerations).size > 0 ||
        !!get(editingTurns) || !!get(pendingAttachments) || get(toolsBusy) || doingAlert()
}

/** The compressor renames paths in the server DB. Flush before it scans and
 * never reload over changes made while it was running or showing results. */
export async function prepareAssetCompression(): Promise<(() => boolean) | null> {
    if (busy() || !await checkpointChatDraft()) return null
    const draft = draftRevision()
    const ready = () => !busy() && draftRevision() === draft && !hasUnsavedChanges()
    if (!await flushSaves() || !ready()) return null
    return ready
}
