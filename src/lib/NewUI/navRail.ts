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

/**
 * Folding the navigator changes the chat column's width, so message text
 * rewraps. The chat list scrolls from the bottom (flex-col-reverse), which
 * would move what the user is reading by the height change of everything
 * below it. Keep the message at the top of the view where it was: measure
 * it before the change and correct the scroll once, in the next frame
 * (before paint). Two layout reads per toggle, nothing per frame.
 */
export function keepChatReadingPosition(change: () => void, root: ParentNode | null = typeof document !== 'undefined' ? document : null): void {
    const host = root?.querySelector?.('.nu-chat-host') as HTMLElement | null
    const first = host?.querySelector('.risu-chat[data-chat-index]') as HTMLElement | null
    let scroller: HTMLElement | null = first?.parentElement ?? null
    while (scroller && scroller !== host && !(scroller.scrollHeight > scroller.clientHeight && /auto|scroll/.test(getComputedStyle(scroller).overflowY))) scroller = scroller.parentElement
    if (!host || !scroller || scroller === host) { change(); return }
    const box = scroller.getBoundingClientRect()
    // Messages skipped far off screen (offscreenMessages.ts) are never the
    // one being read, and reading their boxes would lay them out.
    const anchor = [...scroller.querySelectorAll<HTMLElement>('.risu-chat[data-chat-index]')]
        .filter((el) => !el.closest('[data-offscreen-skip]'))
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => r.bottom > box.top && r.top < box.bottom)
        .sort((a, b) => a.r.top - b.r.top)[0]
    change()
    if (!anchor) return
    const before = anchor.r.top
    const sc = scroller
    requestAnimationFrame(() => {
        if (!anchor.el.isConnected) return
        const delta = anchor.el.getBoundingClientRect().top - before
        if (Math.abs(delta) >= 1) sc.scrollTop += delta
    })
}
