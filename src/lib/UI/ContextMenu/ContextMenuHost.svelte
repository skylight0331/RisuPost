<script lang="ts">
    // Draws the app's one popup menu (contextMenu.svelte.ts). Mounted once in
    // App.svelte, outside both UIs; colors come from the color scheme
    // (--risu-theme-*), so it fits New UI and Classic alike.
    import { onMount, tick } from 'svelte'
    import { ArrowLeftIcon, CheckIcon, ChevronRightIcon } from '@lucide/svelte'
    import { language } from 'src/lang'
    import { closeMenu, menuState, registerMenuElement, selectEntry, setEscapeHook } from './contextMenu.svelte'
    import {
        firstIndex, isAction, isSelectable, lastIndex, moveIndex, placeAtAnchor, placeAtPoint, placeAtTouch, placeSubmenu, placeSubpage, typeaheadIndex,
        type MenuAction, type MenuEntry,
    } from './menuModel'
    import { installAppContextMenuPolicy } from './appContextMenu'
    import { installTouchContextMenu } from './touchHold'
    import { alertStore } from 'src/ts/stores.svelte'
    import { safeSubscriber } from 'src/ts/safeSubscriber'

    let panel = $state<HTMLElement | null>(null)
    let subPanel = $state<HTMLElement | null>(null)
    let pos = $state<{ x: number, y: number } | null>(null)
    let subPos = $state<{ x: number, y: number } | null>(null)
    let active = $state(-1)
    let subOpen = $state(-1)
    let subActive = $state(-1)
    let flipped = $state('')
    let stacked = $state(false)
    const onChild = $derived(stacked && subOpen >= 0 && !!subPos)

    const entries = $derived(menuState.entries)
    const subEntries = $derived.by((): MenuEntry[] => {
        const e = entries[subOpen]
        if (!isAction(e) || !e.submenu) return []
        if (!stacked) return e.submenu
        return [
            { id: 'menu-back', label: e.label, icon: ArrowLeftIcon, hint: language.contextMenu.menuBack },
            { type: 'separator' },
            ...e.submenu,
        ]
    })

    onMount(() => {
        // Before the policy: the long-press detector's capture listeners run first.
        const removeTouch = installTouchContextMenu()
        const removePolicy = installAppContextMenuPolicy()
        // An app dialog opening takes over the screen: the menu goes.
        const unsub = alertStore.subscribe(safeSubscriber('context-menu-alert', (a: { type?: string }) => { if (a?.type && a.type !== 'none' && menuState.open) closeMenu({ restoreFocus: false }) }))
        setEscapeHook(() => { if (subOpen < 0) return false; closeSub(subActive >= 0); return true })
        return () => { removeTouch(); removePolicy(); unsub(); setEscapeHook(null) }
    })

    $effect(() => {
        if (!panel) return
        return registerMenuElement(panel)
    })
    $effect(() => {
        if (!subPanel) return
        return registerMenuElement(subPanel)
    })

    // Every open: measure off-screen, then place inside the window.
    $effect(() => {
        void menuState.serial
        if (!menuState.open) { pos = null; subOpen = -1; return }
        pos = null
        active = -1
        subOpen = -1
        subActive = -1
        void tick().then(() => {
            if (!panel || !menuState.open) return
            const size = { width: panel.offsetWidth, height: panel.offsetHeight }
            const viewport = { width: window.innerWidth, height: window.innerHeight }
            const placed = menuState.point
                ? (menuState.source === 'touch' ? placeAtTouch(menuState.point, size, viewport) : placeAtPoint(menuState.point, size, viewport))
                : placeAtAnchor(menuState.anchor ?? { left: 8, top: 8, right: 8, bottom: 8 }, size, viewport, menuState.align)
            pos = { x: Math.round(placed.x), y: Math.round(placed.y) }
            stacked = menuState.source === 'touch' || viewport.width < 640 ||
                Math.max(placed.x, viewport.width - placed.x - size.width) < 326
            flipped = [placed.flippedX ? 'x' : '', placed.flippedY ? 'y' : ''].join('')
            if (menuState.source === 'keyboard' || menuState.source === 'button') active = firstIndex(entries)
            void tick().then(focusActive)
        })
    })

    function itemEl(index: number, sub = false): HTMLElement | null {
        return (sub ? subPanel : panel)?.querySelector<HTMLElement>(`[data-menu-index="${index}"]`) ?? null
    }

    function focusActive() {
        if (!panel) return
        if (subOpen >= 0 && subActive >= 0) { itemEl(subActive, true)?.focus({ preventScroll: false }); return }
        if (active >= 0) itemEl(active)?.focus({ preventScroll: false })
        else panel.focus({ preventScroll: true })
    }

    function openSub(index: number, focusFirst: boolean) {
        const e = entries[index]
        if (!isAction(e) || !e.submenu || e.disabled) return
        subOpen = index
        subActive = focusFirst ? (stacked ? moveIndex(subEntries, 0, 1) : firstIndex(e.submenu)) : -1
        subPos = null
        void tick().then(() => {
            const anchor = itemEl(index)?.getBoundingClientRect()
            if (subOpen !== index || !subPanel || !panel || !anchor) return
            const size = { width: subPanel.offsetWidth, height: subPanel.offsetHeight }
            const viewport = { width: window.innerWidth, height: window.innerHeight }
            const placed = stacked ? placeSubpage(panel.getBoundingClientRect(), size, viewport) : placeSubmenu(anchor, size, viewport)
            subPos = { x: Math.round(placed.x), y: Math.round(placed.y) }
            if (focusFirst) void tick().then(focusActive)
        })
    }

    function closeSub(refocus: boolean) {
        if (subOpen < 0) return
        const parent = subOpen
        subOpen = -1
        subActive = -1
        if (refocus) { active = parent; void tick().then(focusActive) }
    }

    function choose(e: MenuEntry, index: number, sub: boolean) {
        if (!isSelectable(e)) return
        if (sub && stacked && index === 0) { closeSub(true); return }
        if (!sub && e.submenu) { openSub(index, true); return }
        selectEntry(e)
    }

    function onKeydown(ev: KeyboardEvent) {
        const inSub = subOpen >= 0 && subActive >= 0
        const list = inSub ? subEntries : entries
        const cur = inSub ? subActive : active
        const set = (i: number) => {
            if (i < 0) return
            if (inSub) subActive = i
            else { active = i; if (subOpen >= 0 && subOpen !== i) closeSub(false) }
            void tick().then(focusActive)
        }
        switch (ev.key) {
            case 'ArrowDown': ev.preventDefault(); set(moveIndex(list, cur, 1)); break
            case 'ArrowUp': ev.preventDefault(); set(moveIndex(list, cur, -1)); break
            case 'Home': ev.preventDefault(); set(firstIndex(list)); break
            case 'End': ev.preventDefault(); set(lastIndex(list)); break
            case 'ArrowRight':
                if (!inSub && cur >= 0 && isAction(list[cur]) && (list[cur] as MenuAction).submenu) { ev.preventDefault(); openSub(cur, true) }
                break
            case 'ArrowLeft':
                if (inSub) { ev.preventDefault(); closeSub(true) }
                break
            case 'Enter':
            case ' ':
                ev.preventDefault()
                if (cur >= 0) choose(list[cur], cur, inSub)
                break
            case 'Tab':
                ev.preventDefault()
                closeMenu()
                break
            default:
                if (ev.key.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
                    const i = typeaheadIndex(list, cur, ev.key)
                    if (i >= 0) { ev.preventDefault(); set(i) }
                }
        }
    }

    function hover(index: number, sub: boolean) {
        if (sub) { subActive = index; return }
        if (stacked) { active = index; return }
        active = index
        const e = entries[index]
        if (isAction(e) && e.submenu && !e.disabled) { if (subOpen !== index) openSub(index, false) }
        else if (subOpen >= 0) closeSub(false)
    }
</script>

{#snippet item(e: MenuEntry, i: number, sub: boolean)}
    {#if e.type === 'separator'}
        <div class="rp-menu-sep" role="separator"></div>
    {:else}
        {@const Icon = e.icon}
        <button type="button" class="rp-menu-item" tabindex="-1"
            role={e.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
            aria-checked={e.checked !== undefined ? e.checked : undefined}
            aria-disabled={e.disabled ? 'true' : undefined}
            aria-haspopup={e.submenu ? 'menu' : undefined}
            aria-expanded={e.submenu ? subOpen === i && !sub : undefined}
            title={e.hint}
            data-menu-index={i}
            data-menu-item={e.id}
            data-danger={e.danger ? 'true' : undefined}
            data-active={(sub ? subActive : active) === i ? 'true' : undefined}
            onpointermove={(ev) => { if (ev.pointerType !== 'touch' && (sub ? subActive : active) !== i) hover(i, sub) }}
            onclick={() => choose(e, i, sub)}>
            <span class="rp-menu-icon" aria-hidden="true">
                {#if e.checked}<CheckIcon size={16} />{:else if Icon}<Icon size={16} {...e.iconProps} />{/if}
            </span>
            <span class="rp-menu-label">{e.label}</span>
            {#if e.shortcut}<kbd class="rp-menu-kbd">{e.shortcut}</kbd>{/if}
            {#if e.submenu}<ChevronRightIcon size={14} class="rp-menu-sub" aria-hidden="true" />{/if}
        </button>
    {/if}
{/snippet}

{#if menuState.open}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div class="rp-menu" role="menu" tabindex="-1" bind:this={panel}
        aria-label={menuState.label || undefined}
        data-rp-menu data-flipped={flipped || undefined}
        data-touch={menuState.source === 'touch' ? 'true' : undefined}
        style:left={pos ? pos.x + 'px' : '-9999px'}
        style:top={pos ? pos.y + 'px' : '-9999px'}
        inert={onChild}
        style:visibility={pos && !onChild ? 'visible' : 'hidden'}
        onkeydown={onKeydown}
        oncontextmenu={(e) => e.preventDefault()}>
        {#each entries as e, i (i)}
            {@render item(e, i, false)}
        {/each}
    </div>
    {#if subOpen >= 0 && subEntries.length}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <div class="rp-menu rp-menu-submenu" role="menu" tabindex="-1" bind:this={subPanel}
            aria-label={(entries[subOpen] as MenuAction)?.label}
            data-rp-menu="sub" data-stacked={stacked || undefined}
            data-touch={menuState.source === 'touch' ? 'true' : undefined}
            style:left={subPos ? subPos.x + 'px' : '-9999px'}
            style:top={subPos ? subPos.y + 'px' : '-9999px'}
            style:visibility={subPos ? 'visible' : 'hidden'}
            onkeydown={onKeydown}
            oncontextmenu={(e) => e.preventDefault()}>
            {#each subEntries as e, i (i)}
                {@render item(e, i, true)}
            {/each}
        </div>
    {/if}
{/if}

<style>
    .rp-menu {
        /* Same roles as New UI (newui.css), computed from the color scheme. */
        --rp-menu-bg: color-mix(in srgb, var(--risu-theme-bgcolor) 92%, var(--risu-theme-textcolor));
        --rp-menu-hover: color-mix(in srgb, var(--risu-theme-bgcolor) 84%, var(--risu-theme-textcolor));
        --rp-menu-line: color-mix(in srgb, var(--risu-theme-textcolor) 14%, transparent);
        --rp-menu-text: var(--risu-theme-textcolor);
        --rp-menu-text-2: color-mix(in srgb, var(--risu-theme-textcolor2) 65%, var(--risu-theme-textcolor));
        --rp-menu-disabled: color-mix(in srgb, var(--risu-theme-textcolor2) 55%, var(--risu-theme-bgcolor));
        --rp-menu-danger: var(--risu-theme-draculared, #ff5555);
        --rp-menu-focus: color-mix(in srgb, var(--risu-theme-primary) 60%, var(--risu-theme-textcolor));
        position: fixed;
        z-index: 70;
        min-width: 184px;
        max-width: min(320px, calc(100vw - 16px));
        max-height: calc(100dvh - 16px);
        overflow-y: auto;
        overscroll-behavior: contain;
        padding: 4px;
        box-sizing: border-box;
        display: flex;
        flex-direction: column;
        background: var(--rp-menu-bg);
        color: var(--rp-menu-text);
        border: 1px solid var(--rp-menu-line);
        border-radius: 8px;
        box-shadow: 0 8px 24px color-mix(in srgb, black 35%, transparent);
        font-family: system-ui, -apple-system, "Segoe UI", "Malgun Gothic", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif;
        font-size: 13px;
        line-height: 18px;
        outline: none;
        user-select: none;
        -webkit-user-select: none;
        animation: rp-menu-in 120ms cubic-bezier(0.16, 1, 0.3, 1);
        transform-origin: top left;
    }
    .rp-menu-item[data-menu-item="menu-back"] { font-weight: 650; }
    .rp-menu-item[data-menu-item="menu-back"] .rp-menu-icon { color: var(--risu-theme-primary); }
    .rp-menu[data-stacked="true"] { min-width: min(216px, calc(100vw - 16px)); }
    .rp-menu[data-flipped="x"] { transform-origin: top right; }
    .rp-menu[data-flipped="y"] { transform-origin: bottom left; }
    .rp-menu[data-flipped="xy"] { transform-origin: bottom right; }
    @keyframes rp-menu-in {
        from { opacity: 0; transform: scale(0.97); }
        to { opacity: 1; transform: scale(1); }
    }
    @media (prefers-reduced-motion: reduce) {
        .rp-menu { animation: none; }
    }
    .rp-menu-item {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        min-height: 32px;
        padding: 6px 8px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
        outline: none;
        flex-shrink: 0;
    }
    @media (pointer: coarse) {
        .rp-menu-item { min-height: 40px; }
    }
    /* Opened by a long press (also on a touchscreen PC with a mouse): finger-sized rows. */
    .rp-menu[data-touch="true"] .rp-menu-item { min-height: 40px; }
    .rp-menu[data-touch="true"] { transform-origin: bottom center; }
    .rp-menu[data-touch="true"]:not([data-flipped]) { transform-origin: top center; }
    .rp-menu-item[data-active="true"], .rp-menu-item[aria-expanded="true"] { background: var(--rp-menu-hover); }
    .rp-menu-item:focus-visible { box-shadow: inset 0 0 0 2px var(--rp-menu-focus); }
    .rp-menu-item[data-danger="true"] { color: var(--rp-menu-danger); }
    .rp-menu-item[aria-disabled="true"] { color: var(--rp-menu-disabled); cursor: default; }
    .rp-menu-item[aria-disabled="true"][data-active="true"] { background: transparent; }
    .rp-menu-icon {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        color: var(--rp-menu-text-2);
    }
    .rp-menu-item[data-danger="true"] .rp-menu-icon { color: inherit; }
    .rp-menu-item[aria-disabled="true"] .rp-menu-icon { color: inherit; }
    .rp-menu-label {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }
    .rp-menu-kbd {
        margin-left: 16px;
        font: inherit;
        font-size: 12px;
        color: var(--rp-menu-text-2);
        font-variant-numeric: tabular-nums;
        background: none;
        border: 0;
        padding: 0;
    }
    /* The element whose menu is open (contextMenuAction.ts): a ring, so its own
       selected / hover background still shows. Messages are too large for it. */
    :global([data-context-open="true"]:not(.risu-chat)) {
        outline: 2px solid color-mix(in srgb, var(--risu-theme-primary) 55%, transparent);
        outline-offset: -2px;
    }
    :global(.rp-menu-sub) { color: var(--rp-menu-text-2); flex-shrink: 0; }
    /* A long press is being timed here (touchHold.ts): no text selection and
       no iOS callout start under the finger meanwhile. */
    :global([data-touch-pressing]) {
        -webkit-user-select: none;
        user-select: none;
        -webkit-touch-callout: none;
    }
    .rp-menu-sep {
        height: 1px;
        margin: 4px 6px;
        background: var(--rp-menu-line);
        flex-shrink: 0;
    }
</style>
