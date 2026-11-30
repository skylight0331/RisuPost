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
//  - Touch: a long press opens an app menu only where a target opts in
//    (touch: true); otherwise the long press keeps doing what it did.
import { openMenu } from './contextMenu.svelte'
import type { MenuEntry } from './menuModel'

export type NativeReason = 'editable' | 'selection' | 'link' | 'media'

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

// Kept here (not in appContextMenu.ts, which reaches the app shell) so tests stay light.
export type ShellKind = 'android' | 'windows' | 'ios' | null

export type PolicyDecision = 'leave' | 'suppress' | 'link-menu'

/**
 * What a right-click nothing else handled does.
 * - leave: the browser's own menu (text fields, selected text, pictures; and everything in a browser / on Android).
 * - suppress: no menu (the Windows app's WebView menu: back, reload, save page, print).
 * - link-menu: the app's link menu (Windows app; the WebView's "open in new window" makes a stray window there).
 */
export function decideUnhandled(shell: ShellKind, target: Element | null, selection: Selection | null, pointerType: string, ctx: NativeReasonContext = {}): PolicyDecision {
    if (shell !== 'windows') return 'leave'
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
    /** Long press on touch opens this menu too (only where it replaces an existing long-press menu). */
    touch?: boolean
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

    const onContextMenu = (e: MouseEvent) => {
        if (current.enabled === false || e.defaultPrevented) return
        if (!current.touch && contextMenuPointerType(e) === 'touch') return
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
        else openMarked(target, { x: e.clientX, y: e.clientY }, entries, { label: current.label, source: 'pointer', returnFocus: document.activeElement === document.body ? null : document.activeElement as HTMLElement })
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
        },
        destroy() {
            node.removeEventListener('contextmenu', onContextMenu)
            node.removeEventListener('keydown', onKeyDown)
        },
    }
}
