// Where the generation card stack sits and whether it is folded (0.7.2).
// Pure geometry and the per-device preference; the stack component
// (src/lib/Notifications/GenerationStack.svelte) feeds it the window, the
// safe area and the stack's size.

/** Visible area the stack must stay in (CSS px, position:fixed coordinates). */
export interface Bounds { left: number, top: number, right: number, bottom: number }
export interface Size { w: number, h: number }
export interface Pos { x: number, y: number }
export interface Insets { top: number, right: number, bottom: number, left: number }
/**
 * A moved stack, as a share of the free room on each axis (0 = left / top
 * edge, 1 = right / bottom edge). A stack pushed to an edge stays on that
 * edge on any screen size; one in the middle stays in the middle.
 */
export interface Placement { fx: number, fy: number }
export interface CardPrefs {
    /** null: the default place (top-center under the top bar). */
    placement: Placement | null
    collapsed: boolean
}

export const PREFS_KEY = 'risupost-generation-card-v1'
/** Room kept between the stack and the screen edge. */
export const EDGE_GAP = 8
/** Movement before a press becomes a drag (a little more for fingers). */
export const DRAG_THRESHOLD = { mouse: 4, touch: 8, handle: 2 } as const
/** Two taps on the handle this close in time and place put the stack back. */
export const DOUBLE_TAP_MS = 350
export const DOUBLE_TAP_PX = 24
/** Arrow key step on the handle (with Shift: the big step). */
export const NUDGE_PX = 16
export const NUDGE_BIG_PX = 64

const DEFAULT_PREFS: CardPrefs = { placement: null, collapsed: false }

function finite(n: unknown, fallback = 0): number {
    return typeof n === 'number' && Number.isFinite(n) ? n : fallback
}
function clamp01(n: number): number {
    return n < 0 ? 0 : n > 1 ? 1 : n
}

/** The viewport minus the safe area (status bar, notch, gesture bar) and a gap. */
export function insetBounds(viewport: { left: number, top: number, width: number, height: number }, safe: Partial<Insets> = {}, gap = EDGE_GAP): Bounds {
    const left = finite(viewport.left) + Math.max(0, finite(safe.left)) + gap
    const top = finite(viewport.top) + Math.max(0, finite(safe.top)) + gap
    let right = finite(viewport.left) + Math.max(0, finite(viewport.width)) - Math.max(0, finite(safe.right)) - gap
    let bottom = finite(viewport.top) + Math.max(0, finite(viewport.height)) - Math.max(0, finite(safe.bottom)) - gap
    if (right < left) right = left
    if (bottom < top) bottom = top
    return { left, top, right, bottom }
}

/**
 * The room starts below the screen's own top bar (New UI: back arrow, panel
 * button), so a moved card can never sit over them (0.7.4). Leaves at least
 * half the room, whatever the bar measures.
 */
export function belowTopBar(bounds: Bounds, barBottom: number | null | undefined, gap = EDGE_GAP): Bounds {
    const edge = finite(barBottom ?? 0)
    if (edge <= 0) return bounds
    const limit = bounds.top + (bounds.bottom - bounds.top) / 2
    const top = Math.min(Math.max(bounds.top, edge + gap), limit)
    return { ...bounds, top, bottom: Math.max(bounds.bottom, top) }
}

/**
 * Keep the stack inside the bounds. Larger than the room on an axis: it
 * keeps to the left / top edge (the title and buttons stay reachable).
 */
export function clampPos(pos: Pos, size: Size, bounds: Bounds): Pos {
    const maxX = bounds.right - Math.max(0, size.w)
    const maxY = bounds.bottom - Math.max(0, size.h)
    const x = maxX <= bounds.left ? bounds.left : Math.min(maxX, Math.max(bounds.left, finite(pos.x, bounds.left)))
    const y = maxY <= bounds.top ? bounds.top : Math.min(maxY, Math.max(bounds.top, finite(pos.y, bounds.top)))
    return { x, y }
}

/** Pixel place (top-left) → share of the free room, after clamping. */
export function toPlacement(pos: Pos, size: Size, bounds: Bounds): Placement {
    const p = clampPos(pos, size, bounds)
    const freeX = bounds.right - bounds.left - size.w
    const freeY = bounds.bottom - bounds.top - size.h
    const share = (v: number, free: number) => {
        if (free <= 0) return 0
        const s = clamp01(v / free)
        // Within a pixel of an edge: on the edge, so it stays there.
        if (v <= 1) return 0
        if (free - v <= 1) return 1
        return Math.round(s * 10000) / 10000
    }
    return { fx: share(p.x - bounds.left, freeX), fy: share(p.y - bounds.top, freeY) }
}

/** Share of the free room → pixel place for the current size and bounds. */
export function fromPlacement(placement: Placement, size: Size, bounds: Bounds): Pos {
    const freeX = Math.max(0, bounds.right - bounds.left - size.w)
    const freeY = Math.max(0, bounds.bottom - bounds.top - size.h)
    return clampPos({
        x: bounds.left + clamp01(finite(placement.fx, 0.5)) * freeX,
        y: bounds.top + clamp01(finite(placement.fy, 0)) * freeY,
    }, size, bounds)
}

/** Has a press moved far enough to be a drag? */
export function passedThreshold(dx: number, dy: number, pointerType: string, onHandle: boolean): boolean {
    const limit = onHandle ? DRAG_THRESHOLD.handle : pointerType === 'mouse' ? DRAG_THRESHOLD.mouse : DRAG_THRESHOLD.touch
    return Math.hypot(dx, dy) > limit
}

export interface Tap { t: number, x: number, y: number }
export function isDoubleTap(prev: Tap | null | undefined, cur: Tap): boolean {
    if (!prev) return false
    const dt = cur.t - prev.t
    return dt >= 0 && dt <= DOUBLE_TAP_MS && Math.hypot(cur.x - prev.x, cur.y - prev.y) <= DOUBLE_TAP_PX
}

/** Arrow keys on the handle: the new (unclamped) place, or null for other keys. */
export function nudge(pos: Pos, key: string, big: boolean): Pos | null {
    const step = big ? NUDGE_BIG_PX : NUDGE_PX
    switch (key) {
        case 'ArrowLeft': return { x: pos.x - step, y: pos.y }
        case 'ArrowRight': return { x: pos.x + step, y: pos.y }
        case 'ArrowUp': return { x: pos.x, y: pos.y - step }
        case 'ArrowDown': return { x: pos.x, y: pos.y + step }
        default: return null
    }
}

/** Stored text → preferences; anything unreadable is the default. */
export function parsePrefs(raw: string | null | undefined): CardPrefs {
    if (!raw) return { ...DEFAULT_PREFS }
    try {
        const v = JSON.parse(raw)
        if (!v || typeof v !== 'object' || v.v !== 1) return { ...DEFAULT_PREFS }
        const p = v.placement
        const placement = p && typeof p === 'object' && Number.isFinite(p.fx) && Number.isFinite(p.fy)
            ? { fx: clamp01(p.fx), fy: clamp01(p.fy) }
            : null
        return { placement, collapsed: v.collapsed === true }
    } catch {
        return { ...DEFAULT_PREFS }
    }
}

export function serializePrefs(prefs: CardPrefs): string {
    return JSON.stringify({
        v: 1,
        placement: prefs.placement ? { fx: prefs.placement.fx, fy: prefs.placement.fy } : null,
        collapsed: !!prefs.collapsed,
    })
}

type KV = Pick<Storage, 'getItem' | 'setItem'>
function defaultStorage(): KV | undefined {
    try { return typeof localStorage !== 'undefined' ? localStorage : undefined } catch { return undefined }
}

/** This device only (localStorage); blocked or broken storage: the default. */
export function loadPrefs(storage: KV | undefined = defaultStorage()): CardPrefs {
    try { return parsePrefs(storage?.getItem(PREFS_KEY)) } catch { return { ...DEFAULT_PREFS } }
}
export function savePrefs(prefs: CardPrefs, storage: KV | undefined = defaultStorage()): void {
    try { storage?.setItem(PREFS_KEY, serializePrefs(prefs)) } catch { /* full or blocked: this session only */ }
}

/**
 * Text of a folded card: the main count, or the phase while there is none.
 * A finished reply leads with its end ("완료 · 37단어") so the fold shows it.
 */
export function pillText(o: { finished: boolean, phaseLabel: string, words: number, thinkingWords: number, wordsText: (n: number) => string, thinkingText: (n: number) => string }): string {
    const count = o.words > 0 ? o.wordsText(o.words) : o.thinkingWords > 0 ? o.thinkingText(o.thinkingWords) : ''
    if (o.finished) return count ? `${o.phaseLabel} · ${count}` : o.phaseLabel
    return count || o.phaseLabel
}

/**
 * Hover holds a finished card on screen (it stays while looked at) for a
 * mouse or pen only. A finger has no hover: its enter comes with the tap and
 * its leave can be lost when the tap replaces the element (fold / unfold), so
 * on a phone a single tap held a finished card up for good (0.7.4).
 */
export function pointerHolds(pointerType: string | undefined): boolean {
    return pointerType === 'mouse' || pointerType === 'pen'
}

/**
 * Focus holds it only when the focus is shown (keyboard). A tap also focuses
 * the button it hits, and that focus stays in the card until something else
 * is tapped, which again held a finished card up indefinitely on phones.
 */
export function focusHolds(target: EventTarget | null): boolean {
    try {
        return !!(target as Element | null)?.matches?.(':focus-visible')
    } catch {
        return false
    }
}
