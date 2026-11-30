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

    // Read when the dialog renders: the UI language is set after this module loads.
    const t = $derived(language.appUpdate);
    const status = $derived(appUpdate.status);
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
        size="sm"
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
                    <h4 class="font-semibold mb-1">{t.notesTitle}</h4>
                    <!-- Plain text only: release notes are never rendered as HTML. -->
                    <div class="max-h-60 overflow-y-auto whitespace-pre-line text-textcolor2 leading-relaxed">{status.available.notes.trim() || t.noNotes}</div>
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
