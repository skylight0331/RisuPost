<script lang="ts">
    import { language } from 'src/lang'
    import { NotebookPenIcon } from '@lucide/svelte'
    import { notifySuccess, notifyWarning } from 'src/ts/alert'
    import { deviceSyncState, refreshDeviceSync, syncApi } from 'src/ts/sync/deviceSyncStatus.svelte'
    import { screenRest } from 'src/ts/sync/screenRest.svelte'
    import { checkDraftText, type DraftNotice, type DraftText } from 'src/ts/sync/handoffDraft'

    let { notice, disabled, insert }: {
        notice: DraftNotice,
        disabled: boolean,
        insert: (notice: DraftNotice, draft: DraftText) => Promise<boolean>,
    } = $props()
    let pending = $state(false)
    let hidden = $state(false)
    let inserted = $state(false)
    let draft = $state.raw<DraftText>()
    const text = $derived(language.deviceSync)
    const blocked = $derived(disabled || pending || screenRest.switching || screenRest.resting)
    const valid = () => !screenRest.resting && deviceSyncState.status?.incomingDraft?.id === notice.id

    async function preview() {
        if (blocked || !valid()) return
        pending = true
        try {
            const res = await syncApi('/api/sync/handoff-draft', { id: notice.id })
            const value = res.data
            if (!valid()) return
            if (!res.ok || value?.chaId !== notice.chaId || value?.chatId !== notice.chatId ||
                !checkDraftText(value)) throw new Error()
            draft = value
        } catch {
            if (valid()) notifyWarning(text.draftExpired)
            void refreshDeviceSync()
        } finally {
            pending = false
        }
    }

    async function finish(accept: boolean) {
        if (blocked || !valid()) return
        pending = true
        try {
            if (accept) {
                if (!draft || inserted) return
                if (!await insert(notice, draft)) {
                    notifyWarning(text.handoffUnsaved)
                    return
                }
                inserted = true
                notifySuccess(text.draftAdded)
            }
            if (!valid()) return
            const res = await syncApi('/api/sync/handoff-draft', { id: notice.id, dismiss: true })
            if (!res.ok && res.status !== 404) throw new Error()
            hidden = true
            void refreshDeviceSync()
        } catch {
            notifyWarning(text.draftFailed)
        } finally {
            pending = false
        }
    }
</script>

{#if !hidden}
    <section class="rounded-2xl border border-darkborderc bg-bgcolor p-3 mb-2 text-sm text-textcolor" data-testid="incoming-draft" aria-busy={pending}>
        <div class="flex items-center gap-2 font-medium"><NotebookPenIcon size={16}/>{text.draftIncoming}</div>
        {#if draft}
            <div class="body mt-2 bg-darkbg rounded-xl p-2">
                {#if draft.m}<p dir="auto">{draft.m}</p>{/if}
                {#if draft.t}<small class="text-textcolor2">{text.draftTranslation}</small><p dir="auto">{draft.t}</p>{/if}
            </div>
        {/if}
        <div class="flex flex-wrap gap-2 mt-2">
            {#if !draft}
                <button class="rounded-full bg-primary/15" disabled={blocked} onclick={preview}>{text.draftPreview}</button>
            {:else if !inserted}
                <button class="rounded-full bg-primary/15" disabled={blocked} onclick={() => finish(true)}>{text.draftAppend}</button>
            {/if}
            <button class="rounded-full text-textcolor2" disabled={blocked} onclick={() => finish(false)}>{inserted ? language.close : text.draftDismiss}</button>
        </div>
    </section>
{/if}

<style>
    button { min-height: 2.5rem; padding: .4rem .9rem; }
    button:disabled { opacity: .55; }
    button:enabled:hover { background-color: color-mix(in srgb, currentColor 10%, transparent); }
    .body { max-height: min(24dvh, 12rem); overflow: auto; overscroll-behavior: contain; }
    .body p { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
