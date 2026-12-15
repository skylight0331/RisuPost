<script lang="ts">
    import { CheckIcon, CopyIcon, QrCodeIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import ShButton from 'src/lib/UI/GUI/ShButton.svelte'
    let { url, kind, hint }: { url: string, kind: string, hint?: string } = $props()
    const text = language.deviceSync
    let qr = $state('')
    let pending = $state(false)
    let notice = $state('')
    async function copy() {
        try {
            await navigator.clipboard.writeText(url)
            notice = text.copiedRoute
        } catch { notice = text.copyRouteManually }
    }
    async function toggleQr() {
        if (qr) { qr = ''; return }
        if (pending) return
        pending = true
        try {
            const { toDataURL } = await import('qrcode')
            qr = await toDataURL(url, { width: 360, margin: 4 })
        } catch { notice = text.copyRouteManually }
        finally { pending = false }
    }
</script>

<div class="flex flex-col gap-1 min-w-0 py-1">
    <div class="text-xs text-textcolor2">{kind}</div>
    <div class="flex items-center gap-1">
        <span class="flex-1 min-w-0 select-all break-all font-mono text-sm">{url}</span>
        <ShButton size="icon" variant="ghost" onclick={copy} title={text.copyRoute} aria-label={text.copyRoute}>
            {#if notice === text.copiedRoute}<CheckIcon size={16}/>{:else}<CopyIcon size={16}/>{/if}
        </ShButton>
        <ShButton size="icon" variant="ghost" onclick={toggleQr} title={text.shareRoute} aria-label={text.shareRoute} aria-expanded={!!qr} disabled={pending}>
            <QrCodeIcon size={16}/>
        </ShButton>
    </div>
    <span class="text-xs" role="status">{notice}</span>
    {#if qr}
        <div class="flex flex-col items-center gap-2 pb-2">
            <img src={qr} alt={text.shareRoute} width={180} height={180} class="rounded-lg max-w-full h-auto" />
            <span class="text-xs text-textcolor2">{hint ?? text.shareRouteHint}</span>
        </div>
    {/if}
</div>
