// Long press on touch → the element's right-click menu (0.9.2).
//
// Found from touch events, not from the browser's `contextmenu` (iOS WebKit
// sends none for a long press). One finger held still for HOLD_MS on an
// element with a menu (data-touch-menu, set by use:contextMenu or by hand)
// sends that element a `contextmenu` of our own at the finger's position, so
// use:contextMenu and plain oncontextmenu handlers open their menu as for a
// right-click. The menu opens while the finger is still down.
//
// Not a long press: a second finger, moving more than HOLD_TOLERANCE px
// (scrolling, dragging), the content moving under a still finger, lifting
// early, a drag starting. The browser's own long press is kept where a
// right-click keeps the browser menu (text fields, selected text, links; and
// whatever a target lists in `native` / `touchText`): those presses are not
// tracked at all.
//
// While the press is tracked the element gets data-touch-pressing (CSS: no
// text selection, no iOS callout). Once the menu is open, the release does
// not click (touchend is cancelled, a stray click nearby is swallowed) and the
// browser's own long-press contextmenu is dropped; moving the finger more than
// HOLD_TOLERANCE closes the menu so a list's press-and-drag can take over.
import { closeMenu, isMenuOpen, menuState, setMenuTouchHeld, whileTouchOpening } from './contextMenu.svelte'
import { isTouchHoldEvent, markTouchHoldEvent, nativeMenuReason, noteTouchStart, touchMenuConfig } from './contextMenuAction'

export const HOLD_MS = 500
/** The same as longPress.ts and the lists' drag start (sortableOptions.fallbackTolerance). */
export const HOLD_TOLERANCE = 10

// ─── The timing and movement rules (no DOM) ────────────────────────────────

export type HoldPhase = 'idle' | 'pending' | 'held'

export interface HoldTracker {
    readonly phase: HoldPhase
    /** A finger landed; `fingers` = touches now on the screen. */
    down(id: number, x: number, y: number, fingers: number): void
    /** 'cancel': no long press after all; 'drag': moved away after the menu opened. */
    move(id: number, x: number, y: number): 'none' | 'cancel' | 'drag'
    /** 'release': the finger that opened the menu lifted. */
    up(id: number): 'none' | 'release'
    /** The browser said "long press" first (Android): fire now if pending. */
    fireNow(): boolean
    cancel(): void
}

export interface HoldTrackerOptions {
    ms?: number
    tolerance?: number
    /** Called once the press qualifies; true when it was used (a menu opened). */
    onFire: () => boolean
    /** The press ended without a menu or the held finger left: tidy up. */
    onEnd?: () => void
    setTimer?: (fn: () => void, ms: number) => unknown
    clearTimer?: (t: unknown) => void
}

export function createHoldTracker(opts: HoldTrackerOptions): HoldTracker {
    const ms = opts.ms ?? HOLD_MS
    const tol = opts.tolerance ?? HOLD_TOLERANCE
    const setT = opts.setTimer ?? ((fn, t) => setTimeout(fn, t))
    const clearT = opts.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>))
    let phase: HoldPhase = 'idle'
    let start: { id: number, x: number, y: number } | null = null
    let timer: unknown = null

    const stopTimer = () => { if (timer !== null) { clearT(timer); timer = null } }
    const end = () => {
        const was = phase
        stopTimer()
        phase = 'idle'
        start = null
        if (was !== 'idle') opts.onEnd?.()
    }
    const fire = () => {
        timer = null
        if (phase !== 'pending') return false
        let used = false
        try { used = opts.onFire() } catch (error) { console.error('[touchHold] menu failed', error) }
        if (used) phase = 'held'
        else end()
        return used
    }

    return {
        get phase() { return phase },
        down(id, x, y, fingers) {
            if (phase !== 'idle') { end(); return }
            if (fingers !== 1) return
            start = { id, x, y }
            phase = 'pending'
            timer = setT(fire, ms)
        },
        move(id, x, y) {
            if (!start || id !== start.id) return 'none'
            if (Math.abs(x - start.x) <= tol && Math.abs(y - start.y) <= tol) return 'none'
            const was = phase
            end()
            return was === 'held' ? 'drag' : 'cancel'
        },
        up(id) {
            if (!start || id !== start.id) return 'none'
            const was = phase
            end()
            return was === 'held' ? 'release' : 'none'
        },
        fireNow() {
            if (phase !== 'pending') return false
            stopTimer()
            return fire()
        },
        cancel() { end() },
    }
}

// ─── Text under the finger (message bodies keep text selection) ────────────

/** Whether (x, y) lies on a visible character (not on blank space next to text). */
export function pointOnText(x: number, y: number, doc: Document = document, slack = 4): boolean {
    const d = doc as Document & {
        caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node, offset: number } | null
        caretRangeFromPoint?: (x: number, y: number) => Range | null
    }
    let node: Node | null = null
    let offset = 0
    if (typeof d.caretPositionFromPoint === 'function') {
        const p = d.caretPositionFromPoint(x, y)
        node = p?.offsetNode ?? null
        offset = p?.offset ?? 0
    } else if (typeof d.caretRangeFromPoint === 'function') {
        const r = d.caretRangeFromPoint(x, y)
        node = r?.startContainer ?? null
        offset = r?.startOffset ?? 0
    } else {
        // Cannot tell: keep the browser's text behavior.
        return true
    }
    if (!node || node.nodeType !== 3) return false
    const text = node.textContent ?? ''
    const range = doc.createRange()
    for (const i of [offset - 1, offset]) {
        if (i < 0 || i >= text.length || /\s/.test(text[i])) continue
        try {
            range.setStart(node, i)
            range.setEnd(node, i + 1)
            for (const r of Array.from(range.getClientRects())) {
                if (x >= r.left - slack && x <= r.right + slack && y >= r.top - slack && y <= r.bottom + slack) return true
            }
        } catch { /* detached */ }
    }
    return false
}

// ─── The page side ─────────────────────────────────────────────────────────

/** The element whose menu a long press at `target` would open, or null (none / turned off / the browser keeps it). */
export function touchMenuHost(target: Element | null, path: EventTarget[] | undefined, point: { x: number, y: number }, selection: Selection | null, doc: Document = document): HTMLElement | null {
    if (!target) return null
    if (target.closest('[data-rp-menu]')) return null
    let host: HTMLElement | null = null
    for (const t of path ?? []) {
        if (t instanceof HTMLElement && t.hasAttribute('data-touch-menu')) { host = t; break }
    }
    host ??= target.closest<HTMLElement>('[data-touch-menu]')
    if (!host || host.getAttribute('data-touch-menu') === 'off') return null
    const cfg = touchMenuConfig(host)
    const reason = nativeMenuReason(target, selection, { point, path })
    if (reason && cfg.native.includes(reason)) return null
    if (cfg.textSelector) {
        const area = target.closest(cfg.textSelector)
        if (area && host.contains(area) && pointOnText(point.x, point.y, doc)) return null
    }
    return host
}

function haptic() {
    // Android WebView / Chrome; iOS has no navigator.vibrate (nothing happens).
    try { (navigator as Navigator & { vibrate?: (p: number) => boolean }).vibrate?.(12) } catch { /* not allowed yet */ }
}

/**
 * The click a browser may still send for the released finger (touchend is
 * cancelled, so most send none): dropped when it comes near the release
 * point, before the next finger lands, within `ms`.
 */
function swallowClickNear(x: number, y: number, ms = 600, radius = 24) {
    const stop = (e: MouseEvent) => {
        if (Math.abs(e.clientX - x) > radius || Math.abs(e.clientY - y) > radius) return
        e.preventDefault()
        e.stopPropagation()
        done()
    }
    const done = () => {
        window.removeEventListener('click', stop, true)
        window.removeEventListener('touchstart', done, true)
        clearTimeout(timer)
    }
    window.addEventListener('click', stop, true)
    // A new touch is a new, deliberate tap: its click is not the release's.
    window.addEventListener('touchstart', done, true)
    const timer = setTimeout(done, ms)
}

/** Installs the long-press detector on the window (ContextMenuHost.svelte, once). */
export function installTouchContextMenu(): () => void {
    if (typeof window === 'undefined') return () => {}

    let host: HTMLElement | null = null
    let target: Element | null = null
    let point = { x: 0, y: 0 }
    let startPos: { left: number, top: number } | null = null
    let menuSerial = -1

    const clearPress = () => {
        host?.removeAttribute('data-touch-pressing')
        host = null
        target = null
        startPos = null
        setMenuTouchHeld(false)
    }

    const fire = (): boolean => {
        const el = target
        if (!el || !el.isConnected || !host?.isConnected) return false
        // The content moved under a still finger (the list scrolled by itself).
        if (startPos) {
            const r = el.getBoundingClientRect()
            if (Math.abs(r.left - startPos.left) > HOLD_TOLERANCE || Math.abs(r.top - startPos.top) > HOLD_TOLERANCE) return false
        }
        // A list's press-and-drag already took the finger.
        if (document.querySelector('.sortable-fallback, .sortable-drag')) return false
        const before = menuState.serial
        const ev = new MouseEvent('contextmenu', {
            bubbles: true, cancelable: true, composed: true, view: window,
            clientX: point.x, clientY: point.y, button: 2, buttons: 0,
        })
        markTouchHoldEvent(ev)
        whileTouchOpening(() => el.dispatchEvent(ev))
        const opened = isMenuOpen() && menuState.serial !== before
        if (opened) {
            menuSerial = menuState.serial
            setMenuTouchHeld(true)
            haptic()
            try { getSelection()?.removeAllRanges() } catch { /* */ }
        }
        return opened || ev.defaultPrevented
    }

    const tracker = createHoldTracker({ onFire: fire, onEnd: clearPress })

    const touchById = (list: TouchList, id: number): Touch | null => {
        for (let i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i]
        return null
    }
    let fingerId = -1

    const onStart = (e: TouchEvent) => {
        noteTouchStart()
        if (tracker.phase !== 'idle') { tracker.cancel(); return }
        if (e.touches.length !== 1) return
        const t = e.changedTouches[0]
        if (!t) return
        const el = e.target instanceof Element ? e.target : (e.target as Node | null)?.parentElement ?? null
        const p = { x: t.clientX, y: t.clientY }
        const path = typeof e.composedPath === 'function' ? e.composedPath() : undefined
        const found = touchMenuHost(el, path, p, typeof getSelection === 'function' ? getSelection() : null)
        if (!found || !el) return
        host = found
        target = el
        point = p
        fingerId = t.identifier
        const r = el.getBoundingClientRect()
        startPos = { left: r.left, top: r.top }
        host.setAttribute('data-touch-pressing', '')
        tracker.down(t.identifier, p.x, p.y, e.touches.length)
    }

    const onMove = (e: TouchEvent) => {
        if (tracker.phase === 'idle') return
        if (e.touches.length > 1) { tracker.cancel(); return }
        const t = touchById(e.changedTouches, fingerId)
        if (!t) return
        const serial = menuSerial
        if (tracker.move(t.identifier, t.clientX, t.clientY) === 'drag') {
            // Moved away after the menu opened: the menu goes, a drag may follow.
            if (isMenuOpen() && menuState.serial === serial) closeMenu({ restoreFocus: false })
        }
    }

    const onEnd = (e: TouchEvent) => {
        if (tracker.phase === 'idle') return
        const t = touchById(e.changedTouches, fingerId)
        if (!t) return
        const at = { x: t.clientX, y: t.clientY }
        if (tracker.up(t.identifier) === 'release') {
            // No click / mouse events for the finger that opened the menu.
            if (e.cancelable) e.preventDefault()
            swallowClickNear(at.x, at.y)
        }
    }

    const onCancel = () => {
        // The browser took the touch over (scrolling, a system gesture). An
        // open menu stays; only the hold ends.
        tracker.cancel()
    }

    const onContextMenu = (e: MouseEvent) => {
        if (tracker.phase === 'idle' || isTouchHoldEvent(e)) return
        // The browser's own long press during ours (Android): never its menu,
        // text selection or picture menu; ours opens now if not yet.
        e.preventDefault()
        e.stopImmediatePropagation()
        if (tracker.phase === 'pending') tracker.fireNow()
    }

    const onDragStart = () => { if (tracker.phase === 'pending') tracker.cancel() }
    const onHidden = () => { if (tracker.phase !== 'idle') tracker.cancel() }

    window.addEventListener('touchstart', onStart, { capture: true, passive: true })
    window.addEventListener('touchmove', onMove, { capture: true, passive: true })
    window.addEventListener('touchend', onEnd, { capture: true, passive: false })
    window.addEventListener('touchcancel', onCancel, { capture: true, passive: true })
    window.addEventListener('contextmenu', onContextMenu, true)
    window.addEventListener('dragstart', onDragStart, true)
    window.addEventListener('blur', onHidden)
    document.addEventListener('visibilitychange', onHidden)
    return () => {
        tracker.cancel()
        window.removeEventListener('touchstart', onStart, { capture: true } as EventListenerOptions)
        window.removeEventListener('touchmove', onMove, { capture: true } as EventListenerOptions)
        window.removeEventListener('touchend', onEnd, { capture: true } as EventListenerOptions)
        window.removeEventListener('touchcancel', onCancel, { capture: true } as EventListenerOptions)
        window.removeEventListener('contextmenu', onContextMenu, true)
        window.removeEventListener('dragstart', onDragStart, true)
        window.removeEventListener('blur', onHidden)
        document.removeEventListener('visibilitychange', onHidden)
    }
}
