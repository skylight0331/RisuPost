// The one popup menu of the app: state, open/close, and when it closes.
// Drawn by ContextMenuHost.svelte (mounted once in App.svelte). Items are
// plain data (menuModel.ts), so any screen opens it the same way:
//
//   openMenu({ x, y }, items)            at a pointer position (right-click)
//   openMenu(buttonEl, items)            under a button (a "+" picker)
//   use:contextMenu={() => items}        on an element: right-click,
//                                        Shift+F10, the menu key and a
//                                        long press on touch (touchHold.ts)
//
// Only one menu is open at a time; opening another replaces it. It closes on
// a press outside, Esc, the user scrolling (wheel, touch, scroll keys), its
// element moving or leaving the page, a window resize, another right-click,
// the window losing focus, an app dialog or a plugin's fullscreen screen
// opening, and the Android back key (closeMenuForBack, backButton.ts).
// Scrolling the app does by itself (the chat keeping its place while a reply
// streams, scroll anchoring) does not close it unless its element moved.
import { tidyEntries, type MenuEntry, type Point, type Rect } from './menuModel'

/** touch: opened by a long press (placed clear of the finger, larger rows). */
export type MenuSource = 'pointer' | 'keyboard' | 'button' | 'touch'

export interface OpenMenuOptions {
    /** Accessible name of the menu. */
    label?: string
    /** Where focus returns when the menu closes (default: what had focus when it opened). */
    returnFocus?: HTMLElement | null
    /** For a menu under a button: align left edges ('start') or right edges ('end'). */
    align?: 'start' | 'end'
    /** keyboard: the first item gets focus right away. */
    source?: MenuSource
    /** The element the menu belongs to (a "+" button): pressing it again closes the menu. */
    owner?: HTMLElement | null
    /** The element the menu is about (default: `at` when it is an element). It closes when this moves or leaves the page. */
    anchorEl?: HTMLElement | null
    onClose?: () => void
}

export interface MenuState {
    open: boolean
    /** Bumped on every open, so the host re-measures and re-places. */
    serial: number
    entries: MenuEntry[]
    point: Point | null
    anchor: Rect | null
    align: 'start' | 'end'
    label: string
    source: MenuSource
    owner: HTMLElement | null
}

export const menuState: MenuState = $state({
    open: false,
    serial: 0,
    entries: [],
    point: null,
    anchor: null,
    align: 'start',
    label: '',
    source: 'pointer',
    owner: null,
})

let returnFocus: HTMLElement | null = null
let anchorEl: HTMLElement | null = null
let anchorPos: { left: number, top: number } | null = null
/** Where focus was to go back to when a menu was dismissed without restoring it (another right-click). */
let orphanFocus: { el: HTMLElement, at: number } | null = null
let onCloseCallback: (() => void) | null = null
let menuElements = new Set<HTMLElement>()
/** touchHold.ts: a long press is being turned into a menu right now (menus opened at a point get source 'touch'). */
let touchOpening = false
/** The finger that opened the menu is still down: its own small moves and the browser's long-press contextmenu do not close it. */
let touchHeld = false

/** touchHold.ts: runs `fn` (sending the long press's contextmenu) with menus opened at a point counted as touch-opened. */
export function whileTouchOpening<T>(fn: () => T): T {
    touchOpening = true
    try { return fn() } finally { touchOpening = false }
}

/** touchHold.ts: the finger that opened the menu is down (true) or lifted / gone (false). */
export function setMenuTouchHeld(held: boolean): void {
    touchHeld = held
}

export function isMenuOpen(): boolean {
    return menuState.open
}

/** The host registers its menu panels so presses and scrolls inside them do not close the menu. */
export function registerMenuElement(el: HTMLElement): () => void {
    menuElements.add(el)
    return () => { menuElements.delete(el) }
}

function insideMenu(target: EventTarget | null): boolean {
    if (!(target instanceof Node)) return false
    for (const el of menuElements) if (el.contains(target)) return true
    return false
}

function toRect(r: DOMRect | Rect): Rect {
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
}

/**
 * Opens the menu. `at`: a pointer position, an element (the menu goes under
 * it), or a rect. Entries are tidied (no stray separators); nothing opens
 * when no entry is left.
 */
export function openMenu(at: Point | HTMLElement | DOMRect | Rect, entries: (MenuEntry | null | undefined | false)[], opts: OpenMenuOptions = {}): boolean {
    const tidy = tidyEntries(entries)
    const active = typeof document !== 'undefined' ? document.activeElement as HTMLElement | null : null
    let focusBack = opts.returnFocus !== undefined ? opts.returnFocus : (active && active !== document.body ? active : null)
    // Opened while focus sits in the menu being replaced (keyboard-opened
    // menu, then a right-click elsewhere): inherit where that menu was to
    // send focus, never an item that is about to go away.
    if (focusBack && (insideMenu(focusBack) || !focusBack.isConnected)) {
        focusBack = menuState.open ? returnFocus : (orphanFocus && Date.now() - orphanFocus.at < 1000 ? orphanFocus.el : null)
    }
    if (menuState.open) closeMenu({ restoreFocus: false })
    orphanFocus = null
    if (tidy.length === 0) return false
    returnFocus = focusBack
    onCloseCallback = opts.onClose ?? null
    const isElement = typeof HTMLElement !== 'undefined' && at instanceof HTMLElement
    if (isElement) {
        menuState.point = null
        menuState.anchor = toRect((at as HTMLElement).getBoundingClientRect())
    } else if ('x' in (at as Point) && !('left' in (at as Rect))) {
        menuState.point = { x: (at as Point).x, y: (at as Point).y }
        menuState.anchor = null
    } else {
        menuState.point = null
        menuState.anchor = toRect(at as Rect)
    }
    menuState.entries = tidy
    menuState.align = opts.align ?? 'start'
    menuState.label = opts.label ?? ''
    menuState.source = opts.source === 'touch' || (touchOpening && menuState.point && (opts.source ?? 'pointer') === 'pointer')
        ? 'touch'
        : opts.source ?? (menuState.anchor ? 'button' : 'pointer')
    menuState.owner = opts.owner ?? (isElement ? at as HTMLElement : null)
    anchorEl = opts.anchorEl ?? (isElement ? at as HTMLElement : null)
    anchorPos = anchorEl ? (({ left, top }) => ({ left, top }))(anchorEl.getBoundingClientRect()) : null
    menuState.serial++
    menuState.open = true
    addDismissListeners()
    return true
}

/** Opens the menu, or closes it when `owner`'s menu is already open (a toggle button). */
export function toggleMenu(owner: HTMLElement, entries: (MenuEntry | null | undefined | false)[], opts: Omit<OpenMenuOptions, 'owner'> = {}): boolean {
    if (menuState.open && menuState.owner === owner) {
        closeMenu()
        return false
    }
    return openMenu(owner, entries, { ...opts, owner })
}

export function isMenuOwnedBy(el: HTMLElement | null | undefined): boolean {
    return !!el && menuState.open && menuState.owner === el
}

export function closeMenu(opts: { restoreFocus?: boolean } = {}): void {
    if (!menuState.open) return
    menuState.open = false
    touchHeld = false
    menuState.entries = []
    menuState.owner = null
    removeDismissListeners()
    const focusTarget = returnFocus
    returnFocus = null
    anchorEl = null
    anchorPos = null
    orphanFocus = opts.restoreFocus === false && focusTarget ? { el: focusTarget, at: Date.now() } : null
    const cb = onCloseCallback
    onCloseCallback = null
    if (opts.restoreFocus !== false && focusTarget?.isConnected) {
        try { focusTarget.focus({ preventScroll: true }) } catch { /* gone */ }
    }
    try { cb?.() } catch (error) { console.warn('[ContextMenu] onClose failed', error) }
}

/**
 * Runs an item: the menu closes first (focus goes back where it was, so a
 * dialog the action opens takes it from there), then the action runs.
 */
export function selectEntry(entry: MenuEntry): void {
    if (entry.type === 'separator' || entry.disabled || entry.submenu) return
    closeMenu()
    const run = entry.onSelect
    if (!run) return
    queueMicrotask(() => {
        try {
            const r = run()
            if (r && typeof (r as Promise<void>).catch === 'function') (r as Promise<void>).catch((error) => console.error('[ContextMenu] action failed', error))
        } catch (error) {
            console.error('[ContextMenu] action failed', error)
        }
    })
}

/** The Android back key: closes an open menu. True when it did. */
export function closeMenuForBack(): boolean {
    if (!menuState.open) return false
    if (!escapeHook?.()) closeMenu()
    return true
}

// ─── Closing ───────────────────────────────────────────────────────────────

let listening = false

function onPointerDown(e: Event) {
    if (insideMenu(e.target)) return
    // The owner button toggles on its own click.
    if (menuState.owner && e.target instanceof Node && menuState.owner.contains(e.target)) return
    closeMenu({ restoreFocus: false })
}

let escapeHook: (() => boolean) | null = null

/** The host closes an open submenu on Esc (only the submenu goes). */
export function setEscapeHook(hook: (() => boolean) | null): void {
    escapeHook = hook
}

function onKeyDown(e: KeyboardEvent) {
    if (e.key !== 'Escape') {
        // Scroll keys typed outside the menu (focus left it): the user scrolls.
        if (SCROLL_KEYS.has(e.key) && !insideMenu(e.target)) closeMenu({ restoreFocus: false })
        return
    }
    if (escapeHook?.()) {
        e.preventDefault()
        e.stopPropagation()
        return
    }
    e.preventDefault()
    e.stopPropagation()
    closeMenu()
}

/** The user scrolls (wheel, touch): the menu goes. */
function onUserScroll(e: Event) {
    if (insideMenu(e.target)) return
    // The finger that opened it: touchHold.ts closes the menu when it really moves.
    if (touchHeld && e.type === 'touchmove') return
    closeMenu({ restoreFocus: false })
}

const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' '])

/**
 * Any scroll: closes only when the menu's element moved or is gone (not for
 * the app's own scroll keeping). Judged once the scrolling settles: while a
 * reply streams the chat may shift for a moment and put itself back
 * (scrollAnchor.ts, browser scroll anchoring).
 */
const SETTLE_MS = 200
let settleTimer: ReturnType<typeof setTimeout> | null = null

function onScroll(e: Event) {
    if (insideMenu(e.target)) return
    if (anchorEl && !anchorEl.isConnected) { closeMenu({ restoreFocus: false }); return }
    if (settleTimer !== null) clearTimeout(settleTimer)
    settleTimer = setTimeout(() => { settleTimer = null; checkAnchor() }, SETTLE_MS)
}

/** Tolerance (px) before an element counts as moved. */
const MOVE_TOLERANCE = 4

function checkAnchor() {
    if (!menuState.open || !anchorEl) return
    if (!anchorEl.isConnected) { closeMenu({ restoreFocus: false }); return }
    if (!anchorPos) return
    const r = anchorEl.getBoundingClientRect()
    if (Math.abs(r.left - anchorPos.left) > MOVE_TOLERANCE || Math.abs(r.top - anchorPos.top) > MOVE_TOLERANCE) closeMenu({ restoreFocus: false })
}

let observer: MutationObserver | null = null

function onResize() {
    closeMenu({ restoreFocus: false })
}

function onBlur() {
    // Focus moved out of the page (another window, a plugin frame).
    closeMenu({ restoreFocus: false })
}

function onContextMenu(e: Event) {
    // Another right-click: this menu goes; the new target may open its own.
    if (insideMenu(e.target) || touchHeld) {
        e.preventDefault()
        return
    }
    closeMenu({ restoreFocus: false })
}

function addDismissListeners() {
    if (listening || typeof window === 'undefined') return
    listening = true
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('wheel', onUserScroll, { capture: true, passive: true })
    window.addEventListener('touchmove', onUserScroll, { capture: true, passive: true })
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
        // The element the menu is about left the page (list re-rendered, chat closed).
        observer = new MutationObserver(() => { if (anchorEl && !anchorEl.isConnected) closeMenu({ restoreFocus: false }) })
        observer.observe(document.body, { childList: true, subtree: true })
    }
    window.addEventListener('resize', onResize)
    window.addEventListener('blur', onBlur)
    window.addEventListener('contextmenu', onContextMenu, true)
}

function removeDismissListeners() {
    if (!listening) return
    listening = false
    window.removeEventListener('pointerdown', onPointerDown, true)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('scroll', onScroll, true)
    window.removeEventListener('wheel', onUserScroll, { capture: true } as EventListenerOptions)
    window.removeEventListener('touchmove', onUserScroll, { capture: true } as EventListenerOptions)
    observer?.disconnect()
    observer = null
    if (settleTimer !== null) { clearTimeout(settleTimer); settleTimer = null }
    window.removeEventListener('resize', onResize)
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('contextmenu', onContextMenu, true)
}

/** Test hook. */
export function resetMenuForTests(): void {
    closeMenu({ restoreFocus: false })
    menuElements = new Set()
    menuState.serial = 0
    orphanFocus = null
    touchOpening = false
    touchHeld = false
}
