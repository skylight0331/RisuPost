<script lang="ts">
    // One notice toast: leaves after its time, holds while hovered or focused.
    import { onMount } from 'svelte'
    import { CircleAlertIcon, CircleCheckIcon, InfoIcon, TriangleAlertIcon, XIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { dismissNoticeToast, markRead, type NoticeToast } from 'src/ts/notifications/center.svelte'
    import { openNotificationTarget } from 'src/ts/notifications/navigate'

    let { toast }: { toast: NoticeToast } = $props()
    const n = $derived(toast.notification)

    let leaving = $state(false)
    let timer: ReturnType<typeof setTimeout> | null = null
    let remaining = 0
    let startedAt = 0

    function reducedMotion() {
        try { return matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
    }
    function leave() {
        if (leaving) return
        leaving = true
        setTimeout(() => dismissNoticeToast(toast.id), reducedMotion() ? 0 : 160)
    }
    function run() {
        startedAt = Date.now()
        timer = setTimeout(leave, remaining)
    }
    function hold() {
        if (!timer) return
        clearTimeout(timer)
        timer = null
        remaining = Math.max(800, remaining - (Date.now() - startedAt))
    }
    function release() {
        if (!timer && !leaving) run()
    }

    async function open() {
        markRead(n.id, true)
        leave()
        await openNotificationTarget(n.target)
    }

    onMount(() => {
        remaining = toast.durationMs
        run()
        return () => { if (timer) clearTimeout(timer) }
    })
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="nt-card" data-level={n.level} data-leaving={leaving} data-toast="notice"
    onpointerenter={hold} onpointerleave={release} onfocusin={hold} onfocusout={release}>
    <span class="nt-row-level" data-level={n.level} aria-hidden="true" style="margin-top:1px">
        {#if n.level === 'error'}<CircleAlertIcon size={16} />
        {:else if n.level === 'warning'}<TriangleAlertIcon size={16} />
        {:else if n.level === 'success'}<CircleCheckIcon size={16} />
        {:else}<InfoIcon size={16} />{/if}
    </span>
    <button type="button" class="nt-card-main" onclick={open} disabled={!n.target}>
        <span class="nt-card-title"><span>{n.title}</span>{#if n.count > 1}<span class="nt-badge-count">{language.notifications.times(n.count)}</span>{/if}</span>
        {#if n.body}<span class="nt-card-body nt-clamp" style="display:-webkit-box">{n.body}</span>{/if}
    </button>
    <button type="button" class="nt-icon-btn" aria-label={language.notifications.dismiss} title={language.notifications.dismiss} onclick={leave}><XIcon size={16} /></button>
</div>
