<script lang="ts">
    // The notification list: a floating panel beside the bell on wide
    // screens, a sheet from the bottom on phones. Esc closes, Tab stays
    // inside, arrow keys move between rows.
    import { onMount, tick } from 'svelte'
    import {
        BellIcon, CheckCheckIcon, CircleAlertIcon, CircleCheckIcon, CloudIcon, EllipsisVerticalIcon,
        InfoIcon, SparklesIcon, TriangleAlertIcon, XIcon,
    } from '@lucide/svelte'
    import { language, getCurrentLocale } from 'src/lang'
    import {
        clearAllNotifications, clearReadNotifications, closeNotificationPanel, deleteNotification,
        markAllRead, markRead, notificationState,
    } from 'src/ts/notifications/center.svelte'
    import { countUnread, filterNotifications, groupByDay, type AppNotification, type NotificationFilter } from 'src/ts/notifications/model'
    import { openNotificationTarget } from 'src/ts/notifications/navigate'
    import { isMenuOpen } from 'src/lib/UI/ContextMenu/contextMenu.svelte'
    import { contextMenu } from 'src/lib/UI/ContextMenu/contextMenuAction'
    import { notificationMenuEntries } from 'src/ts/contextMenus/entries'

    const t = language.notifications

    let width = $state(typeof window !== 'undefined' ? window.innerWidth : 1280)
    let height = $state(typeof window !== 'undefined' ? window.innerHeight : 800)
    const sheet = $derived(width < 720)

    let panel = $state<HTMLElement | null>(null)
    let opener: HTMLElement | null = null
    let menuFor = $state<string | null>(null)
    let confirmClear = $state(false)
    let now = $state(Date.now())

    const filters: { id: NotificationFilter, label: string }[] = [
        { id: 'all', label: t.filterAll },
        { id: 'generation', label: t.filterGeneration },
        { id: 'sync', label: t.filterSync },
        { id: 'system', label: t.filterSystem },
    ]

    const visible = $derived(filterNotifications(notificationState.list, notificationState.filter))
    const groups = $derived(groupByDay(visible, now))
    const unreadHere = $derived(countUnread(notificationState.list, notificationState.filter))
    const readHere = $derived(visible.some(n => n.read))

    // Beside the bell: to its right when the bell sits on the left edge
    // (sidebar, navigator), otherwise under it, right-aligned.
    const placement = $derived.by(() => {
        if (sheet) return ''
        const a = notificationState.anchor
        const pw = Math.min(400, width - 16)
        if (!a) return `top:${16}px;right:${16}px`
        if (a.left < width / 2 && a.right + 8 + pw <= width) {
            const left = a.right + 8
            if (a.top > height / 2) return `left:${left}px;bottom:${Math.max(8, height - a.bottom)}px`
            return `left:${left}px;top:${Math.max(8, a.top)}px`
        }
        const right = Math.max(8, width - a.right)
        return `right:${right}px;top:${Math.min(height - 120, a.bottom + 6)}px`
    })

    function close() {
        closeNotificationPanel()
    }

    function setFilter(id: NotificationFilter) {
        notificationState.filter = id
        confirmClear = false
        menuFor = null
    }

    async function openRow(n: AppNotification) {
        markRead(n.id, true)
        if (!n.target) return
        close()
        await openNotificationTarget(n.target)
    }

    // Right-click / menu key on a row: the same choices as its ⋮ menu, plus Open.
    function rowMenu(el: HTMLElement) {
        const n = notificationState.list.find((x) => x.id === el.dataset.notificationRow)
        if (!n) return null
        menuFor = null
        return notificationMenuEntries({ read: n.read, hasTarget: !!n.target }, {
            open: () => { void openRow(n) },
            toggleRead: () => markRead(n.id, !n.read),
            remove: () => deleteNotification(n.id),
        })
    }

    function timeText(at: number): string {
        try {
            const d = new Date(at)
            const sameDay = new Date(now).toDateString() === d.toDateString()
            return sameDay
                ? d.toLocaleTimeString(getCurrentLocale(), { hour: '2-digit', minute: '2-digit' })
                : d.toLocaleString(getCurrentLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
        } catch {
            return ''
        }
    }

    function dayLabel(key: string, day: number): string {
        if (key === 'today') return t.today
        if (key === 'yesterday') return t.yesterday
        try { return new Date(day).toLocaleDateString(getCurrentLocale(), { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }) } catch { return '' }
    }

    function focusables(): HTMLElement[] {
        if (!panel) return []
        return [...panel.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"]')].filter(el => el.offsetParent !== null)
    }

    function onKeydown(e: KeyboardEvent) {
        // A popup menu over the panel handles its own keys (Esc closes only the menu).
        if (isMenuOpen()) return
        if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            if (menuFor) { menuFor = null; return }
            if (confirmClear) { confirmClear = false; return }
            close()
            return
        }
        if (e.key === 'Tab') {
            const list = focusables()
            if (list.length === 0) return
            const first = list[0]
            const last = list[list.length - 1]
            if (!panel?.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? last : first).focus() }
            else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
            return
        }
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const rows = [...(panel?.querySelectorAll<HTMLElement>('.nt-row-main') ?? [])]
            const index = rows.indexOf(document.activeElement as HTMLElement)
            if (index === -1 && !(document.activeElement as HTMLElement)?.closest?.('.nt-list')) return
            e.preventDefault()
            const next = e.key === 'ArrowDown' ? Math.min(rows.length - 1, index + 1) : Math.max(0, index - 1)
            rows[next]?.focus()
        }
    }

    onMount(() => {
        opener = document.activeElement as HTMLElement | null
        const timer = setInterval(() => { now = Date.now() }, 30_000)
        void tick().then(() => {
            const first = panel?.querySelector<HTMLElement>('.nt-row-main') ?? panel?.querySelector<HTMLElement>('button')
            first?.focus({ preventScroll: true })
        })
        return () => {
            clearInterval(timer)
            // Back to the bell that opened the panel, if it is still there.
            const bell = opener?.isConnected ? opener : document.querySelector<HTMLElement>('[data-notification-bell]')
            try { bell?.focus({ preventScroll: true }) } catch { /* gone */ }
        }
    })
</script>

<!-- Window-level (capture) so Esc and Tab work even when focus fell to the body. -->
<svelte:window bind:innerWidth={width} bind:innerHeight={height} onkeydowncapture={onKeydown} />

<div class="nt-scope">
    <button type="button" class="nt-scrim" data-sheet={sheet} aria-label={t.close} tabindex="-1" onclick={close}></button>
    <div bind:this={panel} class="nt-panel" data-sheet={sheet} style={placement}
        role="dialog" aria-modal="true" aria-labelledby="nt-panel-title" data-notification-panel>
        {#if sheet}<div class="nt-grabber" aria-hidden="true"></div>{/if}
        <header class="nt-panel-head">
            <h2 id="nt-panel-title">{t.title}</h2>
            {#if unreadHere > 0}<span class="nt-count">{t.unreadCount(unreadHere)}</span>{/if}
            <span class="nt-spacer"></span>
            <button type="button" class="nt-icon-btn" aria-label={t.close} title={t.close} onclick={close}><XIcon size={18} /></button>
        </header>

        <div class="nt-filters" role="group" aria-label={t.filterLabel}>
            {#each filters as f (f.id)}
                {@const n = countUnread(notificationState.list, f.id)}
                <button type="button" class="nt-chip" aria-pressed={notificationState.filter === f.id} onclick={() => setFilter(f.id)}>
                    {f.label}{#if n > 0}&nbsp;{n}{/if}
                </button>
            {/each}
        </div>

        <div class="nt-toolbar">
            <button type="button" class="nt-text-btn" disabled={unreadHere === 0} onclick={() => markAllRead(notificationState.filter)}>
                <CheckCheckIcon size={14} aria-hidden="true" />{t.markAllRead}
            </button>
            <span class="nt-spacer"></span>
            <button type="button" class="nt-text-btn" disabled={!readHere} onclick={() => clearReadNotifications(notificationState.filter)}>{t.clearRead}</button>
            <button type="button" class="nt-text-btn" data-danger="true" disabled={visible.length === 0} onclick={() => confirmClear = true}>{t.clearAll}</button>
        </div>

        {#if confirmClear}
            <div class="nt-confirm" role="alertdialog" aria-label={t.clearAll}>
                <p>{t.clearAllConfirm}</p>
                <div class="nt-confirm-actions">
                    <button type="button" class="nt-btn" onclick={() => confirmClear = false}>{language.cancel}</button>
                    <!-- svelte-ignore a11y_autofocus -->
                    <button type="button" class="nt-btn" data-danger="true" autofocus onclick={() => { clearAllNotifications(notificationState.filter); confirmClear = false }}>{t.clearAll}</button>
                </div>
            </div>
        {/if}

        <div class="nt-list" role="list" use:contextMenu={{ items: rowMenu, itemSelector: '[data-notification-row]', label: language.contextMenu.notificationMenu }}>
            {#if visible.length === 0}
                <div class="nt-empty">
                    <BellIcon size={28} aria-hidden="true" />
                    <strong>{notificationState.filter === 'all' ? t.empty : t.emptyFiltered}</strong>
                    <span>{t.emptyHint}</span>
                </div>
            {:else}
                {#each groups as group (group.day)}
                    <div class="nt-day" role="presentation">{dayLabel(group.key, group.day)}</div>
                    {#each group.items as n (n.id)}
                        <div class="nt-row" role="listitem" data-unread={!n.read} data-notification-row={n.id}>
                            <button type="button" class="nt-row-main" onclick={() => openRow(n)}
                                aria-label={`${n.read ? '' : t.unread + ', '}${n.title}. ${n.body}`}>
                                <span class="nt-dot" aria-hidden="true"></span>
                                <span class="nt-row-level" data-level={n.level} aria-hidden="true">
                                    {#if n.kind === 'generation'}<SparklesIcon size={16} />
                                    {:else if n.kind === 'sync'}<CloudIcon size={16} />
                                    {:else if n.level === 'error'}<CircleAlertIcon size={16} />
                                    {:else if n.level === 'warning'}<TriangleAlertIcon size={16} />
                                    {:else if n.level === 'success'}<CircleCheckIcon size={16} />
                                    {:else}<InfoIcon size={16} />{/if}
                                </span>
                                <span class="nt-row-text">
                                    <span class="nt-row-title">
                                        <span>{n.title}</span>
                                        {#if n.count > 1}<span class="nt-badge-count">{t.times(n.count)}</span>{/if}
                                        <span class="nt-time">{timeText(n.at)}</span>
                                    </span>
                                    {#if n.body}<span class="nt-row-body">{n.body}</span>{/if}
                                </span>
                            </button>
                            <div class="nt-row-actions">
                                <button type="button" class="nt-icon-btn" aria-label={t.rowActions} title={t.rowActions}
                                    aria-haspopup="menu" aria-expanded={menuFor === n.id}
                                    onclick={() => menuFor = menuFor === n.id ? null : n.id}>
                                    <EllipsisVerticalIcon size={16} />
                                </button>
                            </div>
                            {#if menuFor === n.id}
                                <div class="nt-menu" role="menu">
                                    <!-- svelte-ignore a11y_autofocus -->
                                    <button type="button" role="menuitem" autofocus onclick={() => { markRead(n.id, !n.read); menuFor = null }}>
                                        {n.read ? t.markUnread : t.markRead}
                                    </button>
                                    <button type="button" role="menuitem" data-danger="true" onclick={() => { deleteNotification(n.id); menuFor = null }}>{t.remove}</button>
                                </div>
                            {/if}
                        </div>
                    {/each}
                {/each}
            {/if}
        </div>
    </div>
</div>
