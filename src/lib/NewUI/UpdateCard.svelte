<script lang="ts">
    // New UI home: the in-app update card (src/ts/native/appUpdate.svelte.ts).
    // Always shown when the app shell can update itself; hidden in a plain
    // browser. "Update" opens the shared AppUpdateDialog (mounted in App.svelte).
    import { onMount } from 'svelte'
    import { LoaderCircleIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { makeAgoText } from 'src/ts/util'
    import { appUpdate, appUpdateSupported, checkForAppUpdate, openAppUpdateDialog, refreshUpdateStatus } from 'src/ts/native/appUpdate.svelte'

    const supported = appUpdateSupported()
    onMount(() => { if (supported) void refreshUpdateStatus() })

    const t = $derived(language.appUpdate)
    const status = $derived(appUpdate.status)
    const phase = $derived(status?.phase ?? 'idle')
    const checking = $derived(appUpdate.manualCheck || phase === 'checking')
    const installing = $derived(phase === 'confirming' || phase === 'downloading' || phase === 'verifying' || phase === 'installing')
    const available = $derived(status?.available ?? null)

    // A "check now" the shell skipped (it checked moments ago) leaves the
    // status as it was: same checkedAt once the check has settled.
    let checkBefore = $state<number | null | undefined>(undefined)
    let tooSoon = $state(false)
    let tooSoonTimer: ReturnType<typeof setTimeout> | null = null

    function check() {
        tooSoon = false
        checkBefore = appUpdate.status?.checkedAt ?? null
        void checkForAppUpdate(true)
    }

    $effect(() => {
        if (checkBefore === undefined || checking) return
        const skipped = !!appUpdate.status && (appUpdate.status.checkedAt ?? null) === checkBefore
        checkBefore = undefined
        tooSoon = skipped
        if (tooSoonTimer) clearTimeout(tooSoonTimer)
        if (skipped) tooSoonTimer = setTimeout(() => { tooSoon = false }, 20_000)
    })

    const view = $derived(
        !status ? 'none'
        : checking ? 'checking'
        : available ? 'available'
        : status.error ? 'failed'
        : phase === 'upToDate' ? 'upToDate'
        : 'idle'
    )
    // Dot colours shared with the sync status line.
    const dot = $derived({ none: 'none', checking: 'syncing', available: 'update', failed: 'problem', upToDate: 'synced', idle: 'none' }[view])

    const line = $derived.by(() => {
        if (view === 'none') return t.homeLoading
        if (view === 'checking') return t.checking
        if (view === 'available') return installing ? t.homeInstalling : t.badge(available!.version)
        if (view === 'failed') return (t.errors as Record<string, string>)[status!.error!.code] ?? t.errorUnknown
        if (view === 'upToDate') return t.upToDate
        return t.homeNotChecked
    })
</script>

{#if supported}
    <section class="nu-section" aria-labelledby="nu-update-h" data-app-update-home>
        <h2 class="nu-h2" id="nu-update-h">{t.sectionTitle}</h2>
        <div class="nu-update" data-state={view}>
            <div class="nu-update-text">
                <strong>RisuPost{#if status}{' '}v{status.current}{/if}{#if status?.testBuild}{' '}({t.testBuild}){/if}</strong>
                <span class="nu-status" data-state={dot} aria-live="polite">
                    <span class="nu-status-dot" aria-hidden="true"></span>
                    <span>{line}</span>
                </span>
                {#if view === 'failed' && status?.error?.message}
                    <span class="nu-faint nu-update-detail">{status.error.message}</span>
                {/if}
                {#if tooSoon && !checking}
                    <span class="nu-faint" data-app-update-too-soon>{t.homeTooSoon}</span>
                {/if}
                {#if status?.checkedAt || !appUpdate.auto}
                    <span class="nu-faint">
                        {#if status?.checkedAt}{t.lastChecked(makeAgoText(status.checkedAt))}{/if}{#if status?.checkedAt && !appUpdate.auto}{' · '}{/if}{#if !appUpdate.auto}{t.homeAutoOff}{/if}
                    </span>
                {/if}
            </div>
            <div class="nu-update-actions">
                <button class="nu-btn nu-btn-secondary" data-app-update-check onclick={check} disabled={checking || installing}>
                    {#if checking}<LoaderCircleIcon class="animate-spin" size={16} aria-hidden="true" />{/if}{t.homeCheck}
                </button>
                <button class="nu-btn nu-btn-primary" data-app-update-badge onclick={openAppUpdateDialog} disabled={!available}>
                    {t.homeInstall}
                </button>
            </div>
        </div>
    </section>
{/if}
