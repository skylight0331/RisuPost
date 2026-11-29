<script lang="ts">
    import { language } from 'src/lang'
    import { DownloadIcon, BanIcon } from '@lucide/svelte'
    import type { DropBlockReason } from 'src/ts/fileDrop'

    interface Props {
        blocked: DropBlockReason | null
    }
    let { blocked }: Props = $props()
</script>

<!-- Never a drop target itself (pointer-events-none): the drop lands on the
     element below, so drop zones of their own keep working. -->
<div class="fixed inset-0 z-[1000] pointer-events-none flex items-center justify-center p-4 bg-black/50" data-testid="file-drop-overlay">
    <div class="flex flex-col items-center gap-3 max-w-md w-full rounded-xl border-2 border-dashed px-6 py-8 text-center bg-darkbg/90 {blocked ? 'border-red-500' : 'border-textcolor2'}">
        {#if blocked}
            <BanIcon size={40} />
            <span class="text-lg font-bold">{blocked === 'importing' ? language.fileDrop.overlayBlockedImporting : blocked === 'notReady' ? language.fileDrop.overlayBlockedNotReady : language.fileDrop.overlayBlockedDialog}</span>
        {:else}
            <DownloadIcon size={40} />
            <span class="text-xl font-bold">{language.fileDrop.overlayTitle}</span>
            <span class="text-sm text-textcolor2">{language.fileDrop.overlayDesc}</span>
        {/if}
    </div>
</div>
