<script lang="ts">
    import { standaloneWeb } from "src/ts/web/standalone"
    import { onMount, untrack } from 'svelte'
    import { webSession } from 'src/ts/web/personal.svelte'
    import { watchWebUpdates } from 'src/ts/web/update.svelte'
    // Mounted once at the app root (App.svelte): the toast stack, the panel
    // and the services that feed the notification center.
    import './notifications.css'
    import { activityCards, installActivityCards, visibleCards } from 'src/ts/notifications/modelActivity'
    import { DBState, loadedStore } from 'src/ts/stores.svelte'
    import { MAX_TOASTS, notificationState, toastState } from 'src/ts/notifications/center.svelte'
    import { generationCards, startTracker } from 'src/ts/notifications/generationTracker.svelte'
    import { startSyncWatcher } from 'src/ts/notifications/syncWatcher.svelte'
    import { startSystemWatch } from 'src/ts/notifications/systemWatch'
    import { installBundledPlugins } from 'src/ts/plugins/bundled/bundledPlugins'
    import NotificationPanel from './NotificationPanel.svelte'
    import NoticeToast from './NoticeToast.svelte'
    import GenerationStack from './GenerationStack.svelte'

    let width = $state(typeof window !== 'undefined' ? window.innerWidth : 1280)
    const phone = $derived(width < 720)

    $effect(() => {
        if (!standaloneWeb && $loadedStore && webSession.personal && webSession.version) {
            return untrack(watchWebUpdates)
        }
    })

    let started = false
    $effect(() => {
        if (!$loadedStore || started) return
        started = true
        try {
            void startTracker()
            if (standaloneWeb) return
            void startSyncWatcher()
            startSystemWatch()
            // After the first screen: never competes with loading.
            setTimeout(() => { void installBundledPlugins() }, 3000)
        } catch (error) {
            console.warn('[notifications] start failed', error)
        }
    })

    onMount(() => installActivityCards(() => untrack(() => {
        const settings = notificationState.settings
        return {
            enabled: settings.generationCard && DBState.db?.showRequestStatus !== false,
            ko: DBState.db?.language === 'ko',
            done: settings.kinds.generation.toast,
            failed: settings.kinds.generationError.toast,
        }
    })))
    const cards = $derived(visibleCards(generationCards.items,
        notificationState.settings.generationCard && DBState.db?.showRequestStatus !== false ? $activityCards : [], MAX_TOASTS))
    const notices = $derived(toastState.notices.slice(-MAX_TOASTS))
    const visible = $derived(cards.length > 0 || notices.length > 0)

    // Keep clear of other things in the top-right corner while cards show:
    // - the app's own toasts (sonner, top-right / top-center): the stack moves
    //   below the lowest one it would overlap;
    // - New UI's docked chat panel: the stack sits left of it, over the chat.
    const STACK_W = 340
    const GEN_W = 420
    let pushTo = $state(0)
    let right = $state(0)
    let genCenter = $state(0)
    let frame = 0
    // Lowest bottom of the app's own (sonner) toasts overlapping [left, right].
    function sonnerBottom(leftEdge: number, rightEdge: number): number {
        let bottom = 0
        for (const li of document.querySelectorAll('ol[data-sonner-toaster][data-y-position="top"] > li[data-sonner-toast]')) {
            if (li.getAttribute('data-removed') === 'true') continue
            const b = li.getBoundingClientRect()
            if (b.height === 0 || b.right <= leftEdge || b.left >= rightEdge) continue
            bottom = Math.max(bottom, b.bottom)
        }
        return bottom
    }
    function measure() {
        frame = 0
        try {
            const w = window.innerWidth
            let r = 0
            let panelLeft = w
            if (!phone) {
                const panel = document.querySelector('.nu-root aside.nu-inspector:not(.nu-inspector-overlay):not(.nu-inspector-sheet)')
                const rect = panel?.getBoundingClientRect()
                if (rect && rect.width > 0 && rect.left > w / 2) {
                    r = Math.round(w - rect.left + 12)
                    panelLeft = rect.left
                }
            }
            const rightEdge = phone ? w - 8 : w - (r || 12)
            const leftEdge = phone ? 8 : rightEdge - Math.min(STACK_W, w - 24)
            let bottom = sonnerBottom(leftEdge, rightEdge)
            // Notices go below reply cards they would cover (phones, narrow windows).
            const gen = document.querySelector('[data-generation-cards]')?.getBoundingClientRect()
            if (gen && gen.height > 0 && gen.right > leftEdge && gen.left < rightEdge) bottom = Math.max(bottom, gen.bottom)
            right = r
            pushTo = bottom > 0 ? Math.ceil(bottom + 8) : 0
            // Reply cards: centered on the window, moved left of a docked side
            // panel they would run into.
            const half = Math.min(GEN_W, w - 24) / 2
            let center = w / 2
            if (!phone && center + half > panelLeft - 12) center = Math.max(half + 12, panelLeft - 12 - half)
            genCenter = phone || Math.abs(center - w / 2) < 1 ? 0 : Math.round(center)
        } catch { /* keep the last placement */ }
    }
    function schedule() {
        if (document.visibilityState === 'hidden') return
        if (!frame) frame = requestAnimationFrame(measure)
    }
    $effect(() => {
        if (!visible) return
        void cards.length
        void notices.length
        measure()
        const timer = setInterval(schedule, 2000)
        let observer: MutationObserver | null = null
        const section = document.querySelector('section[aria-relevant="additions text"]')
        if (section) {
            observer = new MutationObserver(schedule)
            observer.observe(section, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-removed', 'data-visible', 'style'] })
        }
        return () => {
            clearInterval(timer)
            observer?.disconnect()
            if (frame) cancelAnimationFrame(frame)
            frame = 0
        }
    })
    const placement = $derived([
        pushTo > 0 ? `top:max(calc(56px + env(safe-area-inset-top, 0px)), ${pushTo}px)` : '',
        right > 0 ? `right:${right}px` : '',
    ].filter(Boolean).join(';'))
    const genPlacement = $derived([
        genCenter > 0 ? `left:${genCenter}px` : '',
    ].filter(Boolean).join(';'))
</script>

<svelte:window bind:innerWidth={width} onresize={schedule} />

<div class="nt-scope">
    {#if cards.length > 0}
        <GenerationStack {cards} {phone} defaultStyle={genPlacement} />
    {/if}
    {#if notices.length > 0}
        <div class="nt-toasts" data-phone={phone} style={placement || undefined} aria-live="polite" data-notification-toasts>
            {#each notices as toast (toast.id)}
                <NoticeToast {toast} />
            {/each}
        </div>
    {/if}
</div>

{#if notificationState.panelOpen}
    <NotificationPanel />
{/if}
