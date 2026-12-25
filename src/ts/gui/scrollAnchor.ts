// Keeps the message the user is reading at the same on-screen position when the
// chat list re-renders under it (an edit replaces the message's DOM, an image or
// inlay inside it finishes loading, a translation toggles...).
//
// The chat scroller is `flex-direction: column-reverse`, so its scroll origin is
// the bottom: anything that grows *above* the viewport is already harmless and
// browser scroll anchoring covers most of the rest. What is left is a height
// change of the message straddling the top edge (the one being read): the bottom
// stays put, so its top — the text being read — jumps up. Engines without scroll
// anchoring (WebKit) additionally shift on any change below the viewport.
//
// Approach: keep a snapshot of the element at the top edge of the scroller (a
// deep descendant of the top-edge message, plus the message itself, found again
// by its chatId if it gets remounted) and, right after a change, move scrollTop
// by however far that element moved. No retries:
//  - DOM swaps in Chats.svelte: correct right after updateChatBody, in the same
//    task, from the snapshot of the last settled frame.
//  - Late size changes (images, inlays, async markdown, the message editor,
//    translation, the composer): a ResizeObserver corrects before paint.
//  - While the user scrolls (wheel, touch, scrollbar, keys) nothing is written;
//    browser scroll anchoring handles that time (see setNativeOff below).
//
// Pure decision helpers are exported for unit tests; the DOM glue is
// createScrollAnchorKeeper().

import { isDevDebugMode } from '../devDebugMode.svelte'

/** Reading position is "near the bottom" within this many px: leave it to the
 * column-reverse layout and the existing auto-scroll. */
export const NEAR_BOTTOM_PX = 80
/** A wheel / key scroll input keeps the user "in control" this long, and every
 * scroll event inside that window extends it (smooth-scroll and touch momentum
 * tails keep firing scroll events after the input itself). */
export const USER_INPUT_GRACE_MS = 250
export const USER_SCROLL_TAIL_MS = 160
/** Ignore sub-pixel noise. */
export const MIN_CORRECTION_PX = 1
/** Maximum time a clamped/replaced anchor snapshot is held while async content
 * (markdown, inlays, images, translations) settles back to its final height. */
export const HOLD_WINDOW_MS = 2500
/** Fine anchor search limits. */
const FINE_MAX_DEPTH = 12
const FINE_MAX_CHILDREN = 400

/* ------------------------------------------------------------------ pure -- */

/**
 * Index (in DOM order) of the message at the top edge of the viewport.
 * `bottoms[i]` is the client-space bottom of the i-th chat body child; in a
 * column-reverse list DOM order runs newest → oldest, i.e. bottom → top, so the
 * bottoms are non-increasing. Returns the visually top-most message whose bottom
 * is below `edgeY` (it straddles the edge or is the first fully visible one),
 * or -1 when every message is above the edge.
 */
export function pickTopEdgeIndex(count: number, bottomAt: (i: number) => number, edgeY: number): number {
    // Last index with bottom > edgeY (bottoms non-increasing in i).
    let lo = 0
    let hi = count - 1
    let found = -1
    while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (bottomAt(mid) > edgeY) {
            found = mid
            lo = mid + 1
        } else {
            hi = mid - 1
        }
    }
    return found
}

/** Distance (px) between the current scroll position and the scroll end
 * (newest message) for a column-reverse scroller. Modern engines report
 * scrollTop in [-(max), 0] with 0 at the bottom; legacy ones [0, max] with
 * max at the bottom. */
export function distanceFromBottom(scrollTop: number, scrollHeight: number, clientHeight: number): number {
    const max = Math.max(0, scrollHeight - clientHeight)
    if (scrollTop < 0) return -scrollTop
    if (scrollTop > 0) return Math.max(0, max - scrollTop)
    // 0 is the bottom in modern engines; treat it so (also true when nothing scrolls).
    return 0
}

/** How far to move scrollTop so the anchor returns to where it was. */
export function correctionFor(beforeTop: number, afterTop: number): number {
    const d = afterTop - beforeTop
    return Math.abs(d) < MIN_CORRECTION_PX ? 0 : d
}

export interface InputState {
    /** A finger is on the screen. */
    touching: boolean
    /** A pointer is held on the scroller itself (scrollbar drag). */
    dragging: boolean
    /** Until when recent wheel/key/touch input counts as the user scrolling. */
    userScrollUntil: number
}

export function isUserScrolling(s: InputState, now: number): boolean {
    return s.touching || s.dragging || now < s.userScrollUntil
}

export type SkipReason = 'disabled' | 'suspended' | 'user' | 'bottom' | 'no-anchor' | 'chat-changed' | null

export function skipReason(o: {
    enabled: boolean
    suspended: boolean
    userScrolling: boolean
    hasSnapshot: boolean
    distanceFromBottom: number
    sameChat?: boolean
}): SkipReason {
    if (!o.enabled) return 'disabled'
    if (o.sameChat === false) return 'chat-changed'
    if (o.suspended) return 'suspended'
    if (o.userScrolling) return 'user'
    if (!o.hasSnapshot) return 'no-anchor'
    if (o.distanceFromBottom < NEAR_BOTTOM_PX) return 'bottom'
    return null
}

/**
 * The snapshot still describes the current scroll state: no scroll since it
 * was taken (including one whose event hasn't reached us yet — loading older
 * messages runs from the app's scroll handler, before ours) and no viewport
 * resize.
 */
export function snapshotCurrent(o: { snapClientHeight: number, clientHeight: number, snapScrollTop: number, scrollTop: number }): boolean {
    return Math.abs(o.clientHeight - o.snapClientHeight) <= 1 && Math.abs(o.scrollTop - o.snapScrollTop) < 1
}

/**
 * A ResizeObserver batch may only be corrected from the stored snapshot when
 * nothing else moved since it was taken: the scroller kept its height and the
 * content height changed by exactly the observed message deltas. Otherwise an
 * unobserved change (composer growth, panel, window resize) made the snapshot
 * stale and correcting from it would jump to an old position.
 */
export function snapshotConsistent(o: {
    snapClientHeight: number
    clientHeight: number
    snapScrollHeight: number
    scrollHeight: number
    snapScrollTop: number
    scrollTop: number
    observedDelta: number
}): boolean {
    if (!snapshotCurrent(o)) return false
    const dh = o.scrollHeight - o.snapScrollHeight
    if (Math.abs(dh - o.observedDelta) <= 2) return true
    // scrollHeight is clamped to clientHeight when a short list transiently
    // collapses below the viewport. When the message grows back, scrollHeight
    // only increases by the portion above clientHeight (0 <= dh <= observedDelta).
    if (o.snapScrollHeight <= o.snapClientHeight + 1 && o.observedDelta > 0) {
        return dh >= -2 && dh <= o.observedDelta + 2
    }
    if (o.scrollHeight <= o.clientHeight + 1 && o.observedDelta < 0) {
        return dh <= 2 && dh >= o.observedDelta - 2
    }
    return false
}

const SCROLLGOD_NAME = 'scrollgod'

/** The third-party "scrollgod" plugin does the same job from outside; running
 * both makes each read the other's correction as a layout shift. The plugin
 * wins while it is enabled. */
export function isScrollgodPluginActive(plugins: ReadonlyArray<{ name?: string, enabled?: boolean }> | undefined | null): boolean {
    if (!Array.isArray(plugins)) return false
    return plugins.some((p) => !!p?.enabled && typeof p.name === 'string' && p.name.trim().toLowerCase() === SCROLLGOD_NAME)
}

/* --------------------------------------------------------------- suspend -- */

// Programmatic navigation (jump to a message from search) positions the list
// itself; keep out of its way while it runs.
let suspendCount = 0
export function suspendScrollAnchor(): () => void {
    suspendCount++
    let released = false
    return () => {
        if (released) return
        released = true
        suspendCount = Math.max(0, suspendCount - 1)
    }
}
export function isScrollAnchorSuspended(): boolean {
    return suspendCount > 0
}

/* ------------------------------------------------------------------- DOM -- */

export const MESSAGE_KEY_ATTR = 'data-msg-key'

interface Snapshot {
    key: string
    msgEl: Element
    msgTop: number
    fineEl: Element
    fineTop: number
    distance: number
    scrollHeight: number
    clientHeight: number
    scrollTop: number
    /** True while waiting for a replaced or transiently collapsed message to
     * finish rendering asynchronously so intermediate clamped frames do not
     * overwrite the pre-collapse anchor at scrollTop = 0. */
    holding?: boolean
    holdUntil?: number
}

export interface ScrollAnchorKeeper {
    /** Call right before mutating the list. Keeps the snapshot from the last
     * settled frame (the reactive flush that triggers the mutation may already
     * have changed the DOM, e.g. a message leaving edit mode); takes one only
     * if there is none. */
    beforeMutation(): void
    /** Correct for the list mutation made since beforeMutation(), then re-snapshot. */
    afterMutation(opts: { sameChat: boolean }): void
    /** Watch a message container for late size changes. */
    observe(el: Element): void
    unobserve(el: Element): void
    /** Re-read the enabled state (setting / plugin changed). */
    refresh(): void
    destroy(): void
}

const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' ', 'Spacebar'])

function isEditable(t: EventTarget | null): boolean {
    const el = t as HTMLElement | null
    if (!el || typeof el.closest !== 'function') return false
    return !!el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
}

export function createScrollAnchorKeeper(opts: {
    scroller: HTMLElement
    body: HTMLElement
    isEnabled: () => boolean
    now?: () => number
}): ScrollAnchorKeeper {
    const { scroller, body } = opts
    const now = opts.now ?? (() => performance.now())
    const input: InputState = { touching: false, dragging: false, userScrollUntil: 0 }
    const heights = new WeakMap<Element, number>()
    let snap: Snapshot | null = null
    let destroyed = false

    const enabled = () => !destroyed && opts.isEnabled()

    function edgeY(): number {
        return scroller.getBoundingClientRect().top
    }

    function findFine(root: Element, y: number): Element {
        let node = root
        for (let depth = 0; depth < FINE_MAX_DEPTH; depth++) {
            const kids = node.children
            const n = Math.min(kids.length, FINE_MAX_CHILDREN)
            if (n === 0) break
            let next: Element | null = null
            for (let i = 0; i < n; i++) {
                const r = kids[i].getBoundingClientRect()
                if (r.height <= 0) continue
                if (r.bottom > y) { next = kids[i]; break }
            }
            if (!next) break
            node = next
            if (next.getBoundingClientRect().top >= y) break // fully below the edge: stable enough
        }
        return node
    }

    function takeSnapshot(): Snapshot | null {
        const kids = body.children
        const count = kids.length
        if (count === 0) return null
        const y = edgeY()
        const idx = pickTopEdgeIndex(count, (i) => kids[i].getBoundingClientRect().bottom, y)
        if (idx < 0) return null
        const msgEl = kids[idx]
        const key = msgEl.getAttribute(MESSAGE_KEY_ATTR)
        if (!key) return null
        const fineEl = findFine(msgEl, y)
        return {
            key,
            msgEl,
            msgTop: msgEl.getBoundingClientRect().top,
            fineEl,
            fineTop: fineEl.getBoundingClientRect().top,
            distance: distanceFromBottom(scroller.scrollTop, scroller.scrollHeight, scroller.clientHeight),
            scrollHeight: scroller.scrollHeight,
            clientHeight: scroller.clientHeight,
            scrollTop: scroller.scrollTop,
        }
    }

    function capture() {
        snap = enabled() ? takeSnapshot() : null
    }

    // Everything else in the scroller (composer, plugin panels, the first
    // message, the "load more" button) is watched too: its size changes move
    // the content being read just the same, and an unwatched change would
    // leave the snapshot stale.
    const others = new WeakSet<Element>()
    function observeOthers() {
        if (!ro) return
        for (const el of scroller.children) {
            if (el === body || others.has(el)) continue
            others.add(el)
            ro.observe(el)
        }
    }

    function beforeMutation() {
        syncNative()
        if (!enabled()) { snap = null; return }
        if (!snap || isExpiredHold(snap) || !snapshotCurrent({
            snapClientHeight: snap.clientHeight,
            clientHeight: scroller.clientHeight,
            snapScrollTop: snap.scrollTop,
            scrollTop: scroller.scrollTop,
        })) capture()
    }

    function findMessage(key: string): Element | null {
        for (const el of body.children) {
            if (el.getAttribute(MESSAGE_KEY_ATTR) === key) return el
        }
        return null
    }

    // scrollTop we last wrote: the scroll event it causes must not re-snapshot,
    // or a message still rendering its (async) content would be captured
    // half-done and its later growth taken for the new normal.
    let lastWrite = Number.NaN

    /** Move scrollTop so the snapshot's element is back where it was. Returns
     * the message container used when the fine anchor was gone (its content
     * was replaced) and whether the browser clamped the written scrollTop
     * (e.g. slammed to 0 while a message transiently collapsed). */
    function restore(s: Snapshot): { replaced: Element | null, clamped: boolean } {
        let delta = 0
        let replaced: Element | null = null
        if (s.fineEl.isConnected && s.msgEl.parentElement === body) {
            delta = correctionFor(s.fineTop, s.fineEl.getBoundingClientRect().top)
        } else {
            const el = s.msgEl.parentElement === body ? s.msgEl : findMessage(s.key)
            if (!el) return { replaced: null, clamped: false } // the message itself is gone (deleted / folded away)
            replaced = el
            delta = correctionFor(s.msgTop, el.getBoundingClientRect().top)
        }
        let clamped = false
        if (delta !== 0) {
            const target = scroller.scrollTop + delta
            scroller.scrollTop = target
            lastWrite = scroller.scrollTop
            clamped = Math.abs(scroller.scrollTop - target) >= MIN_CORRECTION_PX
        }
        return { replaced, clamped }
    }

    /** Keep holding an anchor snapshot across transient collapses / async
     * markdown re-renders so intermediate clamped frames (scrollTop = 0) never
     * overwrite the user's pre-collapse reading position. Preserves the
     * original deadline so repeated resizes cannot extend a hold indefinitely. */
    function holdSnapshot(s: Snapshot, el: Element, replaced: boolean) {
        snap = {
            key: s.key,
            msgEl: el,
            msgTop: s.msgTop,
            fineEl: replaced ? el : s.fineEl,
            fineTop: replaced ? s.msgTop : s.fineTop,
            distance: s.distance,
            scrollHeight: scroller.scrollHeight,
            clientHeight: scroller.clientHeight,
            scrollTop: scroller.scrollTop,
            holding: true,
            holdUntil: s.holding && s.holdUntil !== undefined ? s.holdUntil : now() + HOLD_WINDOW_MS,
        }
    }

    function isHolding(s: Snapshot | null): boolean {
        return !!s?.holding && now() < (s.holdUntil ?? 0)
    }

    function isExpiredHold(s: Snapshot | null): boolean {
        return !!s?.holding && now() >= (s.holdUntil ?? 0)
    }

    function recordHeights() {
        for (const el of body.children) heights.set(el, el.getBoundingClientRect().height)
    }

    function reason(sameChat?: boolean): SkipReason {
        return skipReason({
            enabled: enabled(),
            suspended: isScrollAnchorSuspended(),
            userScrolling: isUserScrolling(input, now()),
            hasSnapshot: !!snap,
            distanceFromBottom: snap?.distance ?? 0,
            sameChat,
        })
    }

    function afterMutation({ sameChat }: { sameChat: boolean }) {
        const s = isExpiredHold(snap) ? null : snap
        const res = reason(sameChat) === null && s ? restore(s) : { replaced: null, clamped: false }
        // Record container heights so a ResizeObserver report that merely
        // reflects this mutation isn't treated as a later change.
        recordHeights()
        observeOthers()
        if (s && sameChat && (res.replaced || res.clamped)) {
            holdSnapshot(s, res.replaced ?? s.msgEl, !!res.replaced)
        } else if (s && sameChat && isHolding(s) && distanceFromBottom(scroller.scrollTop, scroller.scrollHeight, scroller.clientHeight) < NEAR_BOTTOM_PX) {
            // A second reactive flush arrived while we are still clamped at 0
            // waiting for async markdown/translation to finish expanding.
            holdSnapshot(s, s.msgEl.parentElement === body ? s.msgEl : (findMessage(s.key) ?? s.msgEl), false)
        } else {
            capture()
        }
        syncNative()
    }

    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
        if (!enabled()) {
            setNativeOff(false)
            for (const e of entries) heights.set(e.target, e.borderBoxSize?.[0]?.blockSize ?? e.target.getBoundingClientRect().height)
            return
        }
        // Messages and the scroller's other children (composer, panels, first
        // message) alike: whatever changed size, the content being read stays.
        let observedDelta = 0
        let changed = false
        for (const e of entries) {
            const h = e.borderBoxSize?.[0]?.blockSize ?? e.target.getBoundingClientRect().height
            const prev = heights.get(e.target)
            heights.set(e.target, h)
            if (prev === undefined || Math.abs(h - prev) < 0.5) continue
            changed = true
            observedDelta += h - prev
        }
        if (!changed) return
        const s = isExpiredHold(snap) ? null : snap
        const holding = isHolding(s)
        let restored = false
        let stillClamped = false
        if (s && reason() === null && snapshotConsistent({
            snapClientHeight: s.clientHeight,
            clientHeight: scroller.clientHeight,
            snapScrollHeight: s.scrollHeight,
            scrollHeight: scroller.scrollHeight,
            snapScrollTop: s.scrollTop,
            scrollTop: scroller.scrollTop,
            observedDelta,
        })) {
            const res = restore(s)
            restored = true
            stillClamped = res.clamped
        }
        if (s && (stillClamped || (holding && !restored && Math.abs(scroller.clientHeight - s.clientHeight) <= 1 && distanceFromBottom(scroller.scrollTop, scroller.scrollHeight, scroller.clientHeight) < NEAR_BOTTOM_PX))) {
            // Either restore() was clamped to 0 on a transient collapse, or an
            // intermediate resize arrived while we are still clamped waiting
            // for async content to finish expanding; keep holding the original
            // pre-collapse anchor instead of capturing distance = 0.
            holdSnapshot(s, s.msgEl.parentElement === body ? s.msgEl : (findMessage(s.key) ?? s.msgEl), false)
            return
        }
        capture()
    })

    // --- browser scroll anchoring -----------------------------------------
    // While the user scrolls we stay out of the way and leave layout shifts to
    // the browser's own scroll anchoring (it adjusts inside wheel/fling
    // animations; writing scrollTop would cut them short). The rest of the
    // time this keeper is the only one correcting: Chrome's anchor selection
    // in this column-reverse list is thrown off by the message editor's
    // auto-size (TextAreaResizable collapses the textarea to 0px for a
    // moment), which made opening the editor jump by the message's height,
    // and the two adjusting the same change would fight.
    let nativeOff = false
    let idleTimer: ReturnType<typeof setTimeout> | null = null
    function setNativeOff(off: boolean) {
        if (off === nativeOff) return
        nativeOff = off
        scroller.style.overflowAnchor = off ? 'none' : ''
    }
    function syncNative() {
        setNativeOff(enabled() && !isUserScrolling(input, now()))
    }
    function armIdle() {
        if (idleTimer) clearTimeout(idleTimer)
        idleTimer = setTimeout(() => {
            idleTimer = null
            if (destroyed) return
            if (isUserScrolling(input, now())) armIdle()
            else syncNative()
        }, Math.max(0, input.userScrollUntil - now()) + 30)
    }

    // --- user input tracking -------------------------------------------
    const grace = () => {
        input.userScrollUntil = Math.max(input.userScrollUntil, now() + USER_INPUT_GRACE_MS)
        setNativeOff(false)
        armIdle()
    }
    const onWheel = () => grace()
    const onTouchStart = () => { input.touching = true; grace() }
    const onTouchEnd = (e: TouchEvent) => { input.touching = (e.touches?.length ?? 0) > 0; grace() }
    const onPointerDown = (e: PointerEvent) => {
        // Only a press on the scroller itself (its scrollbar) is a scroll drag;
        // clicks on message controls must not pause the keeper.
        if (e.target === scroller && e.pointerType !== 'touch') { input.dragging = true; grace() }
    }
    const onPointerUp = () => { if (input.dragging) { input.dragging = false; grace() } }
    const onKeyDown = (e: KeyboardEvent) => {
        if (SCROLL_KEYS.has(e.key) && !isEditable(e.target)) grace()
    }
    let scrollCaptureRaf: number | null = null
    let scrollSettleTimer: ReturnType<typeof setTimeout> | null = null
    const scheduleCapture = (userScrolling: boolean) => {
        if (!isDevDebugMode()) {
            capture()
            return
        }
        if (userScrolling) {
            if (scrollSettleTimer) clearTimeout(scrollSettleTimer)
            scrollSettleTimer = setTimeout(() => {
                scrollSettleTimer = null
                if (!destroyed && enabled()) capture()
            }, 140)
            return
        }
        if (scrollCaptureRaf !== null) return
        scrollCaptureRaf = requestAnimationFrame(() => {
            scrollCaptureRaf = null
            if (!destroyed && enabled()) capture()
        })
    }
    const onScroll = () => {
        const t = now()
        const userScrolling = isUserScrolling(input, t)
        if (t < input.userScrollUntil) input.userScrollUntil = t + USER_SCROLL_TAIL_MS
        if (!enabled()) { snap = null; setNativeOff(false); return }
        // Our own correction: the snapshot taken right after it still stands.
        if (!userScrolling && Math.abs(scroller.scrollTop - lastWrite) < 1) return
        // Browser clamp scroll event while holding an anchor across transient
        // collapse: preserve the hold only when scrollHeight actually shrank
        // and pushed scrollTop to a clamp boundary; programmatic jumps (search,
        // "New Message", nav buttons) happen without shrinking and cancel hold.
        if (!userScrolling && isHolding(snap)) {
            const shrank = scroller.scrollHeight < snap!.scrollHeight - 1
            const dist = distanceFromBottom(scroller.scrollTop, scroller.scrollHeight, scroller.clientHeight)
            const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
            const atClampEdge = dist < NEAR_BOTTOM_PX || dist >= maxScroll - 2
            if (shrank && atClampEdge) {
                snap = { ...snap!, scrollTop: scroller.scrollTop, scrollHeight: scroller.scrollHeight }
                return
            }
        }
        lastWrite = Number.NaN
        scheduleCapture(userScrolling)
    }

    scroller.addEventListener('wheel', onWheel, { passive: true })
    scroller.addEventListener('touchstart', onTouchStart, { passive: true })
    window.addEventListener('touchend', onTouchEnd, { passive: true })
    window.addEventListener('touchcancel', onTouchEnd, { passive: true })
    scroller.addEventListener('pointerdown', onPointerDown, { passive: true })
    window.addEventListener('pointerup', onPointerUp, { passive: true })
    window.addEventListener('pointercancel', onPointerUp, { passive: true })
    window.addEventListener('keydown', onKeyDown, { passive: true })
    scroller.addEventListener('scroll', onScroll, { passive: true })

    observeOthers()
    syncNative()

    return {
        beforeMutation,
        afterMutation,
        observe(el) { ro?.observe(el) },
        unobserve(el) { ro?.unobserve(el) },
        refresh() {
            syncNative()
            if (enabled()) capture()
            else snap = null
        },
        destroy() {
            destroyed = true
            snap = null
            ro?.disconnect()
            if (idleTimer) clearTimeout(idleTimer)
            if (scrollCaptureRaf !== null) cancelAnimationFrame(scrollCaptureRaf)
            if (scrollSettleTimer) clearTimeout(scrollSettleTimer)
            setNativeOff(false)
            scroller.removeEventListener('wheel', onWheel)
            scroller.removeEventListener('touchstart', onTouchStart)
            window.removeEventListener('touchend', onTouchEnd)
            window.removeEventListener('touchcancel', onTouchEnd)
            scroller.removeEventListener('pointerdown', onPointerDown)
            window.removeEventListener('pointerup', onPointerUp)
            window.removeEventListener('pointercancel', onPointerUp)
            window.removeEventListener('keydown', onKeyDown)
            scroller.removeEventListener('scroll', onScroll)
        },
    }
}
