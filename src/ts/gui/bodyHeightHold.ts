// Keeps a chat message at its height while its rendered body is rebuilt.
//
// Chat.svelte wraps the message body in a {#key}: ReloadGUIPointer (the set
// of active modules changed, a trigger's "update GUI", Lua reloadDisplay,
// switching chats) and ReloadChatPointer[idx] (one message) throw the
// rendered body away and render it again. The new body renders
// asynchronously (markdown, translation cache, images), so for a moment the
// message is nearly empty. For one message that is a flicker; for a
// ReloadGUIPointer every loaded message collapses at once, the
// column-reverse chat scroller gets shorter than the reading position, the
// browser clamps scrollTop, and when the bodies grow back the reader is
// somewhere else — the "scroll jumps while I'm just reading" of 0.6.3.
//
// So the message container keeps its height (min-height) until the new body
// has caught up, has settled, or a time limit passes. Nothing moves; a real
// height difference left at release is one ordinary size change, which the
// scroll anchor keeper (scrollAnchor.ts) corrects like any other.

/** Release no later than this after the (last) rebuild started. */
export const HOLD_MAX_MS = 3000
/** A body that stopped changing this long (and has no image loading) is done,
 * even if shorter than before (the reload legitimately changed it). */
export const HOLD_SETTLE_MS = 400

export interface ReleaseInput {
    /** Height the content needs now, without the hold. */
    natural: number
    /** Height being held. */
    held: number
    /** Since the hold started (ms). */
    elapsed: number
    /** Since `natural` last changed (ms). */
    stableFor: number
    /** An image inside has not finished loading. */
    pendingImages: boolean
}

export function shouldRelease(o: ReleaseInput): boolean {
    if (o.elapsed >= HOLD_MAX_MS) return true
    // Caught up (or grew past): releasing changes nothing or only grows.
    if (o.natural >= o.held - 1) return true
    // Settled shorter: nothing more is coming.
    if (!o.pendingImages && o.natural > 0 && o.stableFor >= HOLD_SETTLE_MS) return true
    return false
}

/** The element whose height is held: the list's message container when
 * there is one, else the body's parent. */
export function holdTarget(body: Element): HTMLElement | null {
    const container = body.closest('.chat-message-container') as HTMLElement | null
    return container ?? (body.parentElement as HTMLElement | null)
}

interface Hold {
    held: number
    start: number
    lastNatural: number
    lastChange: number
    prevMinHeight: string
}

const holds = new Map<HTMLElement, Hold>()
let frame: number | null = null

function contentHeight(el: HTMLElement): number {
    const range = document.createRange()
    range.selectNodeContents(el)
    const content = range.getBoundingClientRect()
    if (content.height === 0 && content.width === 0) return 0
    return Math.max(0, content.bottom - el.getBoundingClientRect().top)
}

function hasPendingImages(el: HTMLElement): boolean {
    for (const img of el.querySelectorAll('img')) {
        if (!img.complete) return true
    }
    return false
}

// Last laid-out height of each watched message, so a hold needs no layout
// read: a reload holds every loaded message in a row, and reading layout
// between the writes would lay the whole chat out again each time.
const heights = new WeakMap<Element, number>()
const watchCount = new WeakMap<Element, number>()
const sizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((entries) => {
    for (const e of entries) heights.set(e.target, e.borderBoxSize?.[0]?.blockSize ?? e.target.getBoundingClientRect().height)
})

/** Keep the current height of the body's hold target known. Returns the
 * cleanup. */
export function watchForHold(body: Element): () => void {
    const el = holdTarget(body)
    if (!el || !sizeObserver) return () => {}
    watchCount.set(el, (watchCount.get(el) ?? 0) + 1)
    sizeObserver.observe(el)
    return () => {
        const n = (watchCount.get(el) ?? 1) - 1
        if (n > 0) { watchCount.set(el, n); return }
        watchCount.delete(el)
        heights.delete(el)
        sizeObserver.unobserve(el)
    }
}

function tick() {
    frame = null
    const now = performance.now()
    // Read everything first, then write: a write between reads would make
    // each read lay the chat out again.
    const done: [HTMLElement, Hold][] = []
    for (const [el, hold] of holds) {
        if (!el.isConnected) { holds.delete(el); continue }
        // A message whose rendering is skipped far off screen
        // (offscreenMessages.ts) keeps its box anyway; measuring it would
        // force its whole layout every frame.
        if (el.closest('[data-offscreen-skip]')) { done.push([el, hold]); continue }
        const natural = contentHeight(el)
        if (Math.abs(natural - hold.lastNatural) > 0.5) {
            hold.lastNatural = natural
            hold.lastChange = now
        }
        if (shouldRelease({
            natural,
            held: hold.held,
            elapsed: now - hold.start,
            stableFor: now - hold.lastChange,
            pendingImages: hasPendingImages(el),
        })) done.push([el, hold])
    }
    for (const [el, hold] of done) {
        holds.delete(el)
        el.style.minHeight = hold.prevMinHeight
    }
    if (holds.size > 0) frame = requestAnimationFrame(tick)
}

export function holdElementHeight(el: HTMLElement | null | undefined, height: number) {
    if (typeof requestAnimationFrame === 'undefined') return
    if (!el || !el.isConnected) return
    if (el.closest('[data-offscreen-skip]')) return
    if (!Number.isFinite(height) || height <= 0) return
    const now = performance.now()
    const existing = holds.get(el)
    const held = existing ? Math.max(existing.held, height) : height
    holds.set(el, {
        held,
        start: now,
        lastNatural: existing?.lastNatural ?? held,
        lastChange: now,
        prevMinHeight: existing ? existing.prevMinHeight : el.style.minHeight,
    })
    el.style.minHeight = `${held}px`
    if (frame === null) frame = requestAnimationFrame(tick)
}

/**
 * Call right before the body is rebuilt (an $effect.pre on the {#key}
 * value): the old content is still in the DOM.
 */
export function holdHeightWhileRerendering(body: Element) {
    if (typeof requestAnimationFrame === 'undefined') return
    const el = holdTarget(body)
    if (!el || !el.isConnected) return
    if (el.closest('[data-offscreen-skip]')) return
    const existing = holds.get(el)
    // Already held (a second rebuild before the first caught up): keep the
    // original height and restart the clock.
    const height = existing ? existing.held : (heights.get(el) ?? el.getBoundingClientRect().height)
    holdElementHeight(el, height)
}

/** Test helper: drop every hold without touching the DOM. */
export function _resetHoldsForTest() {
    holds.clear()
    if (frame !== null && typeof cancelAnimationFrame !== 'undefined') cancelAnimationFrame(frame)
    frame = null
}

export function _activeHoldCount() {
    return holds.size
}
