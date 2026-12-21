<script lang="ts">
    import { updatePopupStore, dismissUpdatePopup, selfUpdateProgressStore, executeSelfUpdate, type UpdateInfo, type SelfUpdateProgress } from "src/ts/update";
    import { openURL } from "src/ts/globalApi.svelte";
    import { SaveServerBackup } from "src/ts/drive/backuplocal";
    import { language } from "src/lang";
    import { ArrowUpCircle, AlertTriangle, Download, Loader, CheckCircle, XCircle, SaveIcon } from "@lucide/svelte";
    import ShDialog from "src/lib/UI/GUI/ShDialog.svelte";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import { renderMarkdown } from "src/lib/Region/markdown";

    const info: UpdateInfo | null = $derived($updatePopupStore);
    const popupMessageHtml = $derived.by(() => {
        const raw = info?.popupMessage?.trim();
        return raw ? renderMarkdown(raw) : '';
    });
    const progress: SelfUpdateProgress | null = $derived($selfUpdateProgressStore);

    /** True while a self-update is running (or just finished/failed) */
    const isUpdating = $derived(progress != null);

    /** Closable iff idle, or the update reached its terminal state. */
    const canClose = $derived(!isUpdating || progress?.step === 'done' || progress?.step === 'error');

    function getTitle(severity: string): string {
        if (severity === 'required') return language.updatePopupTitleRequired
        if (severity === 'outdated') return language.updatePopupTitleOutdated
        return language.updatePopupTitle
    }

    function handleSelfUpdate() {
        executeSelfUpdate()
    }

    /** A server restart mid-backup deletes the half-written file, so the
     *  update buttons stay locked until SaveServerBackup settles. */
    let backingUp = $state(false)
    async function handleBackup() {
        if (backingUp) return
        backingUp = true
        try { await SaveServerBackup() }
        finally { backingUp = false }
    }

    function handleDone() {
        const isDone = progress?.step === 'done'
        selfUpdateProgressStore.set(null)
        dismissUpdatePopup()
        if (isDone) {
            location.reload()
        }
    }

    /** ShDialog.onOpenChange close path — routes through handleDone when an
     *  update has finished (so reload fires) and through dismiss otherwise. */
    function handleClose() {
        if (isUpdating) handleDone()
        else dismissUpdatePopup()
    }
</script>

<!--
    tier="base" so any alertError / alertConfirm fired during the update
    surfaces above this popup. closeOnOutsideClick stays false because
    showUpdatePopupOnce() persists the dismiss before render — accidental
    backdrop clicks would silently drop the version forever. ESC stays
    blocked per branch convention.
-->
{#if info}
    <ShDialog
        open={true}
        onOpenChange={(v) => { if (!v) handleClose() }}
        closable={canClose}
        closeOnEscape={false}
        closeOnOutsideClick={false}
        tier="base"
        size="default"
        contentClass="sm:max-w-lg"
        footer={canClose ? footerActions : undefined}
    >
        {#snippet title()}
            <span class="inline-flex items-center gap-2.5">
                {#if isUpdating}
                    {#if progress?.step === 'error'}
                        <span class="p-2 rounded-full bg-draculared/20" aria-hidden="true">
                            <XCircle size={20} class="text-red-400" />
                        </span>
                    {:else if progress?.step === 'done'}
                        <span class="p-2 rounded-full bg-success/20" aria-hidden="true">
                            <CheckCircle size={20} class="text-success" />
                        </span>
                    {:else}
                        <span class="p-2 rounded-full bg-borderc/20" aria-hidden="true">
                            <Loader size={20} class="text-borderc animate-spin" />
                        </span>
                    {/if}
                {:else if info.severity === 'optional'}
                    <span class="p-2 rounded-full bg-success/20" aria-hidden="true">
                        <ArrowUpCircle size={20} class="text-success" />
                    </span>
                {:else}
                    <span class="p-2 rounded-full bg-draculared/20" aria-hidden="true">
                        <AlertTriangle size={20} class="text-red-400" />
                    </span>
                {/if}
                <span>
                    {#if isUpdating}
                        {progress?.step === 'done' ? language.selfUpdateDone
                            : progress?.step === 'error' ? language.selfUpdateFailed
                            : language.selfUpdateInProgress}
                    {:else}
                        {getTitle(info.severity)}
                    {/if}
                </span>
            </span>
        {/snippet}

        {#if isUpdating}
            <p class="text-sm text-textcolor2 leading-relaxed">{progress?.message}</p>
            {#if progress?.step === 'done'}
                <p class="mt-2 text-sm text-textcolor2">{language.selfUpdateReloadHint}</p>
            {/if}
            {#if progress?.step === 'downloading' && progress.progress != null}
                <div class="mt-3 w-full bg-selected rounded-full h-2 overflow-hidden">
                    <div class="h-full bg-borderc rounded-full transition-all duration-300"
                        style="width: {progress.progress}%"></div>
                </div>
                <p class="mt-1 text-xs text-textcolor2 text-right">{progress.progress}%</p>
            {/if}
        {:else}
            <p class="text-sm text-textcolor2 leading-relaxed">
                {@html language.updatePopupDesc
                    .replace('{{latest}}', info.latestVersion)
                    .replace('{{current}}', info.currentVersion)}
            </p>

            {#if info.releaseName}
                <p class="mt-2 text-sm text-textcolor">{info.releaseName}</p>
            {/if}

            {#if popupMessageHtml}
                <div class="update-notes-md mt-3 max-h-72 overflow-y-auto pr-1 text-sm text-textcolor2 leading-relaxed border-t border-darkborderc pt-3">
                    {@html popupMessageHtml}
                </div>
            {/if}
        {/if}
    </ShDialog>
{/if}

{#snippet footerActions()}
    {#if isUpdating}
        {#if progress?.step === 'done'}
            <ShButton variant="success" onclick={handleDone}>
                {language.selfUpdateReload}
            </ShButton>
        {:else if progress?.step === 'error'}
            <ShButton variant="outline" onclick={handleDone}>
                {language.close}
            </ShButton>
        {/if}
    {:else if info}
        <ShButton variant="outline" onclick={dismissUpdatePopup}>
            {language.updatePopupLater}
        </ShButton>
        <ShButton variant="outline" disabled={backingUp} onclick={handleBackup}>
            <SaveIcon size={14} />
            {language.updatePopupBackup}
        </ShButton>
        {#if info.canSelfUpdate}
            <ShButton
                variant={info.severity === 'optional' ? 'success' : 'destructive'}
                disabled={backingUp}
                onclick={handleSelfUpdate}
            >
                <Download size={14} />
                {language.selfUpdateNow}
            </ShButton>
        {:else}
            <ShButton
                variant={info.severity === 'optional' ? 'success' : 'destructive'}
                onclick={() => { openURL(info.releaseUrl); dismissUpdatePopup(); }}
            >
                {language.updatePopupViewRelease}
            </ShButton>
        {/if}
    {/if}
{/snippet}

<style>
    .update-notes-md {
        word-break: break-word;
        overflow-wrap: anywhere;
    }
    .update-notes-md > :global(:first-child) {
        margin-top: 0;
    }
    .update-notes-md > :global(:last-child) {
        margin-bottom: 0;
    }
    .update-notes-md :global(h4),
    .update-notes-md :global(h5),
    .update-notes-md :global(h6) {
        color: var(--risu-theme-textcolor);
        font-weight: 700;
        line-height: 1.35;
        margin: 0.75rem 0 0.35rem;
    }
    .update-notes-md :global(h4) {
        font-size: 0.95rem;
    }
    .update-notes-md :global(h5) {
        font-size: 0.875rem;
    }
    .update-notes-md :global(h6) {
        font-size: 0.825rem;
    }
    .update-notes-md :global(p) {
        margin: 0.4rem 0;
    }
    .update-notes-md :global(ul),
    .update-notes-md :global(ol) {
        margin: 0.35rem 0;
        padding-left: 1.25rem;
    }
    .update-notes-md :global(ul) {
        list-style-type: disc;
    }
    .update-notes-md :global(ul ul) {
        list-style-type: circle;
        margin: 0.2rem 0;
    }
    .update-notes-md :global(ol) {
        list-style-type: decimal;
    }
    .update-notes-md :global(li) {
        margin: 0.22rem 0;
    }
    .update-notes-md :global(strong) {
        color: var(--risu-theme-textcolor);
        font-weight: 600;
    }
    .update-notes-md :global(code) {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        font-size: 0.82em;
        padding: 0.08rem 0.32rem;
        border-radius: 0.25rem;
        background: var(--risu-theme-selected);
        color: var(--risu-theme-textcolor);
    }
    .update-notes-md :global(pre) {
        margin: 0.5rem 0;
        padding: 0.6rem 0.75rem;
        border-radius: 0.375rem;
        background: var(--risu-theme-bgcolor);
        border: 1px solid var(--risu-theme-darkborderc);
        overflow-x: auto;
    }
    .update-notes-md :global(pre code) {
        padding: 0;
        background: transparent;
    }
    .update-notes-md :global(a) {
        color: var(--risu-theme-primary);
        text-decoration: underline;
        text-underline-offset: 2px;
    }
    .update-notes-md :global(blockquote) {
        margin: 0.5rem 0;
        padding-left: 0.75rem;
        border-left: 2px solid var(--risu-theme-borderc);
    }
    .update-notes-md :global(hr) {
        margin: 0.65rem 0;
        border: 0;
        border-top: 1px solid var(--risu-theme-darkborderc);
    }
</style>
