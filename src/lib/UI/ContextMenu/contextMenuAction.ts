// Right-click menus on elements, and the app-wide right-click policy.
//
// Policy (src/lib/UI/ContextMenu/README in .claude/release-check/0.7.5-context-menu.md):
//  - Text fields, selected text, links and pictures keep the browser's own
//    menu (copy/paste, spelling, IME, "save image"), unless a target asks
//    otherwise. In the Windows app a link gets the app's small link menu.
//  - A target with a menu (use:contextMenu) shows the app menu.
//  - Anything else: in the Windows app the WebView menu (back, reload,
//    save page, print) is not shown; in a browser and on Android nothing
//    changes.
//  - Touch (0.9.2): a long press opens the same app menu (touchHold.ts finds
//    the press itself and sends this action a `contextmenu` of its own, so it
//    also works where the browser sends none, as in iOS). The same reasons
//    keep the browser's long press: text fields, selected text, links (and
//    pictures / text where a target says so: message bodies keep text
//    selection). A target turns it off with touch: false.
import { openMenu } from './contextMenu.svelte'
import type { MenuEntry } from './menuModel'

export type NativeReason = 'editable' | 'selection' | 'link' | 'media'

// ─── Long press on touch (shared with touchHold.ts) ────────────────────────

/** What a long press does on an element with a menu (data-touch-menu). */
export interface TouchMenuConfig {
    native: NativeReason[]
    /** Inside these elements a long press on text keeps the browser's text selection. */
    textSelector?: string
}

const touchConfigs = new WeakMap<Element, TouchMenuConfig>()
const holdEvents = new WeakSet<Event>()
let lastTouchStart = -Infinity

/** The config a long press inside `host` (an element with data-touch-menu) follows. */
export function touchMenuConfig(host: Element): TouchMenuConfig {
    return touchConfigs.get(host) ?? { native: DEFAULT_NATIVE }
}

/** touchHold.ts: this contextmenu is the one it sends for a long press. */
export function markTouchHoldEvent(e: Event): void {
    holdEvents.add(e)
}

/** A contextmenu sent for a long press on touch (touchHold.ts), not by the browser. */
export function isTouchHoldEvent(e: Event): boolean {
    return holdEvents.has(e)
}

/** touchHold.ts notes every touchstart: the browser's own long-press contextmenu is then its business. */
export function noteTouchStart(now = Date.now()): void {
    lastTouchStart = now
}

/** Whether touch events arrive (a finger touched within `ms`). Without them the browser's long-press contextmenu is used as before. */
export function touchEventsSeen(now = Date.now(), ms = 2000): boolean {
    return now - lastTouchStart <= ms
}

/** Test hook. */
export function resetTouchStateForTests(): void {
    lastTouchStart = -Infinity
}

const EDITABLE = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])'

function isEditable(el: Element): boolean {
    return !!el.closest(EDITABLE) || (el as HTMLElement).isContentEditable === true
}

export interface NativeReasonContext {
    /** Where the click was (client coordinates). Without it, selected text never counts (keyboard). */
    point?: { x: number, y: number } | null
    /** event.composedPath(): text fields inside shadow roots count too. */
    path?: EventTarget[]
}

/** Whether the point lies on the selected text itself (its line boxes), not just somewhere in an element that holds it. */
export function pointInSelection(selection: Selection | null, point: { x: number, y: number }, slack = 2): boolean {
    if (!selection || selection.isCollapsed || selection.toString().trim() === '') return false
    try {
        for (let i = 0; i < selection.rangeCount; i++) {
            const rects = selection.getRangeAt(i).getClientRects()
            for (const r of Array.from(rects)) {
                if (r.width === 0 && r.height === 0) continue
                if (point.x >= r.left - slack && point.x <= r.right + slack && point.y >= r.top - slack && point.y <= r.bottom + slack) return true
            }
        }
    } catch { /* detached */ }
    return false
}

/** Why the browser's own menu should show for a right-click on `target`, or null. */
export function nativeMenuReason(target: Element | null, selection: Selection | null = typeof getSelection === 'function' ? getSelection() : null, ctx: NativeReasonContext = {}): NativeReason | null {
    if (!target) return null
    const el = target instanceof Element ? target : (target as Node).parentElement
    if (!el) return null
    if (isEditable(el)) return 'editable'
    for (const t of ctx.path ?? []) {
        if (t instanceof Element && t.matches?.(EDITABLE)) return 'editable'
    }
    if (ctx.point && pointInSelection(selection, ctx.point)) return 'selection'
    if (el.closest('a[href]')) return 'link'
    if (el.closest('img, video, audio, canvas, svg image')) return 'media'
    return null
}

// Type-only so this action and its tests do not initialize the shell.
export type ShellKind = ReturnType<typeof import('src/ts/native/shell').appShellKind>

export type PolicyDecision = 'leave' | 'suppress' | 'link-menu'

/**
 * What a right-click nothing else handled does.
 * - leave: the browser's own menu (text fields, selected text, pictures; and everything in a browser / on Android).
 * - suppress: no menu (the desktop app's WebView menu: back, reload, save page, print).
 * - link-menu: the app's link menu (desktop app; the WebView's "open in new window" makes a stray window there).
 */
export function decideUnhandled(shell: ShellKind, target: Element | null, selection: Selection | null, pointerType: string, ctx: NativeReasonContext = {}): PolicyDecision {
    if (shell !== 'windows' && shell !== 'linux' && shell !== 'macos') return 'leave'
    if (pointerType === 'touch') return 'leave'
    const reason = nativeMenuReason(target, selection, ctx)
    if (reason === 'link') return 'link-menu'
    if (reason) return 'leave'
    return 'suppress'
}

let lastPointerType = 'mouse'
let trackingPointer = false

function trackPointerType() {
    if (trackingPointer || typeof window === 'undefined') return
    trackingPointer = true
    window.addEventListener('pointerdown', (e) => { lastPointerType = e.pointerType || 'mouse' }, { capture: true, passive: true })
}

/** A contextmenu made by Shift+F10 / the menu key: no button, no position. */
export function isKeyboardContextMenu(e: MouseEvent): boolean {
    return e.button !== 2 && e.clientX === 0 && e.clientY === 0
}

/** 'touch' when this contextmenu came from a long press; 'keyboard' for the menu keys. */
export function contextMenuPointerType(e: MouseEvent): string {
    if (holdEvents.has(e)) return 'touch'
    const own = (e as PointerEvent).pointerType
    if (own) return own
    if (isKeyboardContextMenu(e)) return 'keyboard'
    // Older engines fire a plain MouseEvent; the last pointerdown tells.
    if ((e as any).sourceCapabilities?.firesTouchEvents) return 'touch'
    return lastPointerType
}

/** Opens the menu and marks the element it is for (data-context-open) until it closes. */
function openMarked(el: HTMLElement | null, at: Parameters<typeof openMenu>[0], entries: Parameters<typeof openMenu>[1], opts: Parameters<typeof openMenu>[2]) {
    if (openMenu(at, entries, { ...opts, anchorEl: el, onClose: () => el?.removeAttribute('data-context-open') })) el?.setAttribute('data-context-open', 'true')
}

export function isMenuKey(e: KeyboardEvent): boolean {
    return e.key === 'ContextMenu' || (e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'F10')
}

export interface ContextMenuParams {
    /** The entries for this target; null/empty: no app menu here (the event is left alone). */
    items: (target: HTMLElement, e: MouseEvent | KeyboardEvent) => (MenuEntry | null | undefined | false)[] | null | undefined
    /** Delegation: one action on a list, the target is the closest match of this selector. */
    itemSelector?: string
    /** With itemSelector: entries for a right-click on the element's empty space (no item under it). */
    empty?: (node: HTMLElement, e: MouseEvent | KeyboardEvent) => (MenuEntry | null | undefined | false)[] | null | undefined
    /** Long press on touch opens this menu too (default). false: the long press keeps the browser's behavior here. */
    touch?: boolean
    /**
     * Touch only: inside elements matching this selector, a long press on
     * text keeps the browser's text selection (message bodies); elsewhere in
     * them it opens the menu.
     */
    touchText?: string
    /**
     * Reasons that still show the browser's menu here. Default: text fields,
     * selected text and links. Pictures are added where they are content
     * (message bodies); in lists they are avatars and the row's menu wins.
     */
    native?: NativeReason[]
    enabled?: boolean
    label?: string
}

const DEFAULT_NATIVE: NativeReason[] = ['editable', 'selection', 'link']

/** Svelte action: `use:contextMenu={{ items: (el) => [...] }}` (or a function as shorthand). */
export function contextMenu(node: HTMLElement, params: ContextMenuParams | ContextMenuParams['items']) {
    let current: ContextMenuParams = typeof params === 'function' ? { items: params } : params
    trackPointerType()

    const targetOf = (from: EventTarget | null): HTMLElement | null => {
        const el = from instanceof Element ? from : (from as Node | null)?.parentElement ?? null
        if (!el) return null
        if (!current.itemSelector) return node
        const hit = el.closest<HTMLElement>(current.itemSelector)
        return hit && node.contains(hit) ? hit : null
    }

    const applyTouch = () => {
        // touchHold.ts looks for the closest element with data-touch-menu.
        // Disabled: as if there were no menu here (an outer one may answer, as
        // with a right-click); touch: false: the long press is the browser's.
        if (current.enabled === false) node.removeAttribute('data-touch-menu')
        else node.setAttribute('data-touch-menu', current.touch === false ? 'off' : 'on')
        touchConfigs.set(node, { native: current.native ?? DEFAULT_NATIVE, textSelector: current.touchText })
    }
    applyTouch()

    const onContextMenu = (e: MouseEvent) => {
        if (current.enabled === false || e.defaultPrevented) return
        const fromHold = isTouchHoldEvent(e)
        if (fromHold && current.touch === false) return
        // The browser's own long-press contextmenu: touchHold.ts already
        // decided about this press (it sends its own event when a menu is
        // wanted). Only where no touch events arrive is this one used.
        if (!fromHold && contextMenuPointerType(e) === 'touch' && (current.touch === false || touchEventsSeen())) return
        const fromKeyboard = isKeyboardContextMenu(e)
        const native = nativeMenuReason(e.target as Element, typeof getSelection === 'function' ? getSelection() : null, {
            point: fromKeyboard ? null : { x: e.clientX, y: e.clientY },
            path: typeof e.composedPath === 'function' ? e.composedPath() : undefined,
        })
        if (native && (current.native ?? DEFAULT_NATIVE).includes(native)) return
        const target = targetOf(e.target)
        const entries = target ? current.items(target, e) : current.empty?.(node, e)
        if (!entries || entries.length === 0) return
        e.preventDefault()
        // Empty space (no item) is not marked.
        if (fromKeyboard) openMarked(target, target ?? node, entries, { label: current.label, source: 'keyboard', returnFocus: target ?? node, owner: null })
        else openMarked(target, { x: e.clientX, y: e.clientY }, entries, { label: current.label, source: fromHold ? 'touch' : 'pointer', returnFocus: document.activeElement === document.body ? null : document.activeElement as HTMLElement })
    }

    const onKeyDown = (e: KeyboardEvent) => {
        if (current.enabled === false || e.defaultPrevented || !isMenuKey(e)) return
        if (nativeMenuReason(e.target as Element, null, { path: e.composedPath?.() }) === 'editable') return
        const target = targetOf(e.target)
        if (!target) return
        const entries = current.items(target, e)
        if (!entries || entries.length === 0) return
        e.preventDefault()
        e.stopPropagation()
        openMarked(target, target, entries, { label: current.label, source: 'keyboard', returnFocus: (e.target as HTMLElement) ?? target, owner: null })
    }

    node.addEventListener('contextmenu', onContextMenu)
    node.addEventListener('keydown', onKeyDown)
    return {
        update(next: ContextMenuParams | ContextMenuParams['items']) {
            current = typeof next === 'function' ? { items: next } : next
            applyTouch()
        },
        destroy() {
            node.removeEventListener('contextmenu', onContextMenu)
            node.removeEventListener('keydown', onKeyDown)
            node.removeAttribute('data-touch-menu')
            touchConfigs.delete(node)
        },
    }
}
