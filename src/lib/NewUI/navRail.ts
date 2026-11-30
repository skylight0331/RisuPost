// New UI navigator folding (0.7.5): pure rules, tested in navRail.test.ts.
// The rail itself is SidebarRail.svelte; the state is nuState.navCollapsed
// (nav.svelte.ts, remembered per device).

export type Layout = 'wide' | 'narrow' | 'phone'

/** Same breakpoints as NewApp.svelte: below 720 phone, below 1024 the navigator is a drawer. */
export function layoutForWidth(width: number): Layout {
    return width < 720 ? 'phone' : width < 1024 ? 'narrow' : 'wide'
}

/** Folding exists only where the navigator is a fixed pane (wide); drawer and phone keep their own behavior. */
export function canCollapseNav(layout: Layout): boolean {
    return layout === 'wide'
}

/** Whether the wide navigator shows as the icon rail. */
export function navShowsRail(layout: Layout, collapsed: boolean): boolean {
    return canCollapseNav(layout) && collapsed
}

/** Label shown in tooltips / the palette for the shortcut. */
export function navShortcutLabel(isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '')): string {
    return isMac ? '⌘B' : 'Ctrl+B'
}

function isEditableTarget(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null
    if (!el || typeof el.closest !== 'function') return false
    return !!el.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])') || el.isContentEditable === true
}

/**
 * Ctrl+B (⌘B): fold / unfold the navigator. Not while typing (a text field
 * keeps Ctrl+B for itself), not during IME composition, not with other
 * modifiers, and only on wide windows. The Classic hotkey table (defaulthotkeys.ts)
 * and New UI's Ctrl+K do not use B.
 */
export function isNavToggleShortcut(e: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'isComposing' | 'target' | 'repeat'>, layout: Layout): boolean {
    if (!canCollapseNav(layout)) return false
    if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.isComposing || e.repeat) return false
    if ((e.key || '').toLowerCase() !== 'b') return false
    return !isEditableTarget(e.target)
}
