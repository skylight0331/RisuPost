<script lang="ts">
    // Bell with the unread count; opens the notification panel. One component
    // for every shell: `variant` only changes the outer look.
    import { BellIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { closeNotificationPanel, notificationState, openNotificationPanel } from 'src/ts/notifications/center.svelte'
    import { countUnread } from 'src/ts/notifications/model'

    interface Props {
        /** edge: Classic with the sidebar closed, a tab under the sidebar arrow. */
        variant?: 'classic' | 'newui' | 'mobile' | 'edge'
        /** Classic sidebar: hidden with the collapsed bar on phones, like the sync icon. */
        hiddenOnPhone?: boolean
    }
    let { variant = 'classic', hiddenOnPhone = false }: Props = $props()

    let button = $state<HTMLButtonElement | null>(null)
    const unread = $derived(countUnread(notificationState.list))
    const label = $derived(unread > 0
        ? `${language.notifications.open}, ${language.notifications.unreadCount(unread)}`
        : language.notifications.open)

    function toggle() {
        if (notificationState.panelOpen) closeNotificationPanel()
        else openNotificationPanel(button)
    }
</script>

<button
    bind:this={button}
    type="button"
    class={variant === 'newui' ? 'nu-btn nu-btn-icon nt-bell'
        : variant === 'mobile' ? 'nt-bell relative flex h-10 w-10 items-center justify-center rounded-md text-textcolor'
        : variant === 'edge' ? `nt-bell absolute top-[3.75rem] left-0 h-12 w-12 border-r border-b border-t border-borderc rounded-r-md bg-darkbg hover:border-neutral-200 transition-colors flex items-center justify-center text-textcolor z-20 ${unread > 0 ? '' : 'opacity-50 hover:opacity-90'}`
        : 'nt-bell relative flex h-8 min-h-8 w-14 min-w-14 my-2 items-center justify-center rounded-md transition-colors hover:text-primary text-textcolor'}
    class:max-xs:hidden={hiddenOnPhone}
    style={variant === 'newui' ? 'position:relative' : undefined}
    aria-label={label}
    title={label}
    aria-haspopup="dialog"
    aria-expanded={notificationState.panelOpen}
    data-notification-bell
    onclick={toggle}
>
    <BellIcon size={18} aria-hidden="true" />
    {#if unread > 0}
        <span class="nt-bell-badge" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>
    {/if}
</button>

<style>
    .nt-bell-badge {
        position: absolute;
        top: 0;
        right: 50%;
        transform: translateX(14px);
        min-width: 16px;
        height: 16px;
        padding: 0 4px;
        box-sizing: border-box;
        border-radius: 999px;
        /* Inverted theme colors: readable in every color scheme. */
        background: var(--risu-theme-textcolor);
        color: var(--risu-theme-bgcolor);
        font-size: 10px;
        line-height: 16px;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
        text-align: center;
        pointer-events: none;
    }
</style>
