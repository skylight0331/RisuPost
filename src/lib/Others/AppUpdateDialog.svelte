<script lang="ts">
    // In-app update dialog (src/ts/native/appUpdate.svelte.ts): what changed,
    // "update now", progress, and a manual download link when it fails.
    // Mounted once in App.svelte, for Classic and New UI alike.
    import { language } from "src/lang";
    import { openURL } from "src/ts/globalApi.svelte";
    import { ArrowUpCircle, Loader, XCircle } from "@lucide/svelte";
    import ShDialog from "src/lib/UI/GUI/ShDialog.svelte";
    import ShButton from "src/lib/UI/GUI/ShButton.svelte";
    import { appUpdate, closeAppUpdateDialog, startAppUpdate } from "src/ts/native/appUpdate.svelte";
    import { progressPercent } from "src/ts/native/appUpdateModel";
    import { renderMarkdown } from "src/lib/Region/markdown";

    // Read when the dialog renders: the UI language is set after this module loads.
    const t = $derived(language.appUpdate);
    const status = $derived(appUpdate.status);
    const notesHtml = $derived.by(() => {
        const raw = status?.available?.notes?.trim();
        return raw ? renderMarkdown(raw) : '';
    });
    const phase = $derived(status?.phase ?? 'idle');
    const running = $derived(phase === 'confirming' || phase === 'downloading' || phase === 'verifying' || phase === 'installing');
    const percent = $derived(progressPercent(status?.progress ?? null));
    // iOS cannot update itself: the dialog only points to the release page.
    const ios = $derived(status?.platform === 'ios');
    const errorText = $derived.by(() => {
        const e = status?.error;
        if (!e || e.code === 'CHECK_FAILED') return '';
        const known = (t.errors as Record<string, string>)[e.code];
        return known ?? t.errorUnknown;
    });

    function formatMb(bytes: number) {
        return (bytes / 1048576).toFixed(1);
    }
</script>

{#if appUpdate.dialogOpen}
    <ShDialog
        open={true}
        onOpenChange={(v) => { if (!v) closeAppUpdateDialog() }}
        closable={phase !== 'installing'}
        closeOnEscape={false}
        closeOnOutsideClick={false}
        tier="base"
        size="default"
        contentClass="sm:max-w-lg"
        footer={footerActions}
    >
        {#snippet title()}
            <span class="inline-flex items-center gap-2.5">
                {#if running}
                    <span class="p-2 rounded-full bg-borderc/20" aria-hidden="true"><Loader size={20} class="text-borderc animate-spin" /></span>
                {:else if errorText}
                    <span class="p-2 rounded-full bg-draculared/20" aria-hidden="true"><XCircle size={20} class="text-red-400" /></span>
                {:else}
                    <span class="p-2 rounded-full bg-success/20" aria-hidden="true"><ArrowUpCircle size={20} class="text-success" /></span>
                {/if}
                <span>{t.dialogTitle}</span>
            </span>
        {/snippet}

        <div class="flex flex-col gap-3 text-sm" data-app-update-dialog>
            {#if status?.available}
                <p class="text-textcolor">{t.versions(status.current, status.available.version)}</p>
                <p class="text-textcolor2">{ios ? t.iosHowTo : t.keepsData}</p>
                <div class="border-t border-darkborderc pt-3">
                    <h4 class="font-semibold mb-2">{t.notesTitle}</h4>
                    <!-- Sanitized Markdown only (html: false, strict http/https links, no external images). -->
                    {#if notesHtml}
                        <div class="update-notes-md max-h-72 overflow-y-auto pr-1 text-textcolor2 leading-relaxed">{@html notesHtml}</div>
                    {:else}
                        <div class="text-textcolor2 leading-relaxed">{t.noNotes}</div>
                    {/if}
                </div>
            {:else if status}
                <p class="text-textcolor2">{t.nothingToInstall}</p>
            {/if}

            {#if phase === 'confirming'}
                <p class="text-textcolor">{t.confirming}</p>
            {:else if phase === 'downloading'}
                <p class="text-textcolor">{t.downloading}{#if status?.progress} ({formatMb(status.progress.received)}{#if status.progress.total} / {formatMb(status.progress.total)}{/if} MB){/if}</p>
                <div class="w-full bg-selected rounded-full h-2 overflow-hidden" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent ?? undefined}>
                    <div class="h-full bg-borderc rounded-full transition-all duration-300" style="width: {percent ?? 5}%"></div>
                </div>
            {:else if phase === 'verifying'}
                <p class="text-textcolor">{t.verifying}</p>
            {:else if phase === 'installing'}
                <p class="text-textcolor">{status?.platform === 'android' ? t.installingAndroid : t.installingWindows}</p>
            {/if}

            {#if appUpdate.blocked}
                <p class="text-yellow-300" data-app-update-blocked={appUpdate.blocked}>{t.blocked[appUpdate.blocked]}</p>
            {/if}
            {#if appUpdate.notice}
                <p class="text-yellow-300">{appUpdate.notice}</p>
            {/if}
            {#if errorText && !running}
                <p class="text-red-400" data-app-update-error={status?.error?.code}>{errorText}{#if status?.error?.message} <span class="text-xs opacity-70 break-all">({status.error.message})</span>{/if}</p>
                <p class="text-textcolor2">{t.manualHint}</p>
            {/if}
        </div>
    </ShDialog>
{/if}

{#snippet footerActions()}
    {#if status?.releasePage && (errorText || !status?.available)}
        <ShButton variant="outline" onclick={() => openURL(status!.releasePage)}>{t.manualDownload}</ShButton>
    {/if}
    {#if phase !== 'installing'}
        <ShButton variant="outline" onclick={closeAppUpdateDialog}>{running ? t.close : t.later}</ShButton>
    {/if}
    {#if status?.available && !running}
        <ShButton variant="success" onclick={() => void startAppUpdate()}>{ios ? t.iosOpenRelease : t.updateNow}</ShButton>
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
