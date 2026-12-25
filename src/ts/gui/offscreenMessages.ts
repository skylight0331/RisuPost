import { isDevDebugMode } from '../devDebugMode.svelte'

// Skip the rendering work of chat messages far from the viewport (0.8.0).
//
// A chat whose messages are tens of KB each puts 100k+ elements on the page,
// and the browser restyles and re-lays-out all of them whenever the list's
// width changes (opening the chat panel, folding the sidebar), a streamed
// chunk grows the last message, or messages mount. `content-visibility: auto`
// lets the browser skip that work for elements off screen, but it also
// applies layout, style and paint containment, which would clip overflowing
// message HTML and move `position: fixed`/`absolute` content of a message.
// So it is set only on message containers at least one viewport away from
// the visible part of the list (IntersectionObserver), and taken off again
// before they come near. The DOM stays as it is: plugins, custom CSS, the
// browser's find-in-page and the scroll keeper (scrollAnchor.ts) see every
// message.
//
// A skipped container keeps the height it had when it was last laid out with
// its content in (`contain-intrinsic-block-size`), so skipping moves nothing.
// Messages that mount far away (opening a long chat) start skipped with an
// estimated height; they get their real height when they come near, before
// they are seen, and the scroll keeper holds the reading position through it.
//
// Never skipped: the newest message (it grows while a reply streams, and
// "scroll to the new message" measures it), messages held by `revealMessage`
// (a jump to a message measures it and its neighbours), and messages whose
// content containment could move: fixed, sticky, or absolute without a
// positioned ancestor inside the message. When that cannot be told, the
// message is not skipped.
//
// localStorage `risupost-chat-skip-offscreen`: 'off' disables this,
// 'measured' only skips messages that were laid out once (no estimate).

export const SKIP_STORAGE_KEY = 'risupost-chat-skip-offscreen'
export const ESTIMATED_HEIGHT_PX = 600
/** How far beyond the visible part a message must be to be skipped.
 * Tighter on mobile viewports so far-offscreen turns release layout/paint faster. */
const NEAR_MARGIN_DESKTOP = '100% 0px 100% 0px'
const NEAR_MARGIN_MOBILE = '65% 0px 65% 0px'
function nearMargin(): string {
    if (typeof window !== 'undefined' && window.innerWidth > 0 && window.innerWidth < 720) {
        return NEAR_MARGIN_MOBILE
    }
    return NEAR_MARGIN_DESKTOP
}
/** A container is measured for skipping once its size held still this long... */
const SETTLE_MS = 300
/** ...or this long after it mounted / was let out of skipping. */
const SETTLE_MAX_MS = 1500
const SKIP_ATTR = 'data-offscreen-skip'
/** More absolutely positioned elements than this in one message: do not skip (not worth checking). */
const MAX_ABSOLUTE_CHECKS = 300

export type OffscreenSkipMode = 'off' | 'measured' | 'estimate'

export function readSkipMode(): OffscreenSkipMode {
    try {
        if (typeof CSS === 'undefined' || !CSS.supports?.('content-visibility', 'auto')) return 'off'
        if (typeof IntersectionObserver === 'undefined' || typeof ResizeObserver === 'undefined') return 'off'
        const v = localStorage.getItem(SKIP_STORAGE_KEY)
        return v === 'off' ? 'off' : v === 'measured' ? 'measured' : 'estimate'
    } catch {
        return 'estimate'
    }
}

// ── Content that containment would move ────────────────────────────────────

const PINNED_DECL = /position\s*:\s*(?:-webkit-)?(?:fixed|sticky)\b/i
const ABSOLUTE_DECL = /position\s*:\s*absolute\b/i

// Pseudo-elements cannot be matched with querySelector, and state selectors
// (:hover, :focus...) match only some of the time: both are dropped, so the
// rule counts for every element it could ever apply to.
const PSEUDO_ELEMENT = /::?(?:before|after|first-line|first-letter|marker|placeholder|selection|backdrop|file-selector-button|cue|-webkit-[\w-]+|-moz-[\w-]+)\b|::(?:part|slotted|highlight)\([^)]*\)/gi
const POSITIONED = new Set(['relative', 'absolute', 'fixed', 'sticky', '-webkit-sticky'])
const STATE_PSEUDO = /:(?:hover|focus-within|focus-visible|focus|active|target|visited|link|any-link|checked|indeterminate|open|popover-open|modal|fullscreen|placeholder-shown|autofill|-webkit-autofill)\b/gi

/** The part of a selector that querySelector can match, as broad as the original. */
export function matchableSelector(selector: string): string {
    const parts = selector.split(',').map((part) => {
        let s = part.replace(PSEUDO_ELEMENT, '').replace(STATE_PSEUDO, '').trim()
        if (s === '') s = '*'
        else if (/[>+~]$/.test(s)) s += ' *'
        return s
    })
    return parts.join(', ')
}

interface PositionRules { pinned: string[], absolute: string[] }
let rules: PositionRules = { pinned: [], absolute: [] }
let rulesSignature = ''

function sheetSignature(sheets: CSSStyleSheet[]): string {
    let sig = String(sheets.length)
    for (const s of sheets) {
        try {
            sig += ':' + (s.cssRules?.length ?? 0)
            const owner = s.ownerNode as HTMLElement | null
            if (owner?.tagName === 'STYLE') sig += '.' + (owner.textContent?.length ?? 0)
        } catch {
            sig += ':x'
        }
    }
    return sig
}

let rulesCheckedAt = 0

function collectPositionRules(): PositionRules {
    if (typeof document === 'undefined') return rules
    if (isDevDebugMode()) {
        const t = performance.now()
        if (rulesSignature && t - rulesCheckedAt < 500) return rules
        rulesCheckedAt = t
    }
    const sheets = Array.from(document.styleSheets)
    const signature = sheetSignature(sheets)
    if (signature === rulesSignature) return rules
    const next: PositionRules = { pinned: [], absolute: [] }
    const seen = new Set<CSSStyleSheet>()
    const walkSheet = (sheet: CSSStyleSheet | null) => {
        if (!sheet || seen.has(sheet)) return
        seen.add(sheet)
        try { walk(sheet.cssRules) } catch { /* cross-origin sheet */ }
    }
    const walk = (list: CSSRuleList) => {
        for (const rule of Array.from(list)) {
            const imported = (rule as CSSImportRule).styleSheet
            if (imported) { walkSheet(imported); continue }
            const style = (rule as CSSStyleRule).style
            const selector = (rule as CSSStyleRule).selectorText
            if (style && selector) {
                const pos = style.getPropertyValue('position').trim().toLowerCase()
                if (pos === 'fixed' || pos === 'sticky' || pos === '-webkit-sticky') next.pinned.push(matchableSelector(selector))
                else if (pos === 'absolute') next.absolute.push(matchableSelector(selector))
            }
            const nested = (rule as CSSGroupingRule).cssRules
            if (nested && nested.length) walk(nested)
        }
    }
    for (const s of sheets) walkSheet(s)
    rules = next
    rulesSignature = signature
    return rules
}

/**
 * True when containment could move something in `el`: fixed or sticky
 * content, or absolutely positioned content whose containing block lies
 * outside the message. Errs on "yes" when it cannot tell.
 */
export function hasPinnedContent(el: Element): boolean {
    try {
        const absolute = new Set<Element>()
        for (const styled of Array.from(el.querySelectorAll('[style]'))) {
            const css = styled.getAttribute('style') ?? ''
            if (PINNED_DECL.test(css)) return true
            if (ABSOLUTE_DECL.test(css)) absolute.add(styled)
        }
        const { pinned, absolute: absoluteRules } = collectPositionRules()
        for (const selector of pinned) {
            try { if (el.querySelector(selector)) return true } catch { return true }
        }
        for (const selector of absoluteRules) {
            let found: NodeListOf<Element>
            try { found = el.querySelectorAll(selector) } catch { return true }
            for (const f of Array.from(found)) {
                absolute.add(f)
                if (absolute.size > MAX_ABSOLUTE_CHECKS) return true
            }
        }
        for (const a of absolute) {
            // Only elements the rule really makes absolute (another rule may override it).
            if (getComputedStyle(a).position !== 'absolute') continue
            let positionedInside = false
            for (let p = a.parentElement; p && p !== el; p = p.parentElement) {
                if (POSITIONED.has(getComputedStyle(p).position)) { positionedInside = true; break }
            }
            if (!positionedInside) return true
        }
        return false
    } catch {
        return true
    }
}

// ── The skipper ─────────────────────────────────────────────────────────────

export interface OffscreenSkipper {
    /**
     * Start watching a message container. `mountedFar`: it is being added
     * outside the visible part. `replaces`: the container of the same message
     * it takes over from (re-mounted after a message before it was removed);
     * a skipped one hands over its state and height.
     */
    observe(el: HTMLElement, mountedFar?: boolean, replaces?: Element | null): void
    unobserve(el: Element): void
    /** The newest message's container: never skipped. */
    setNewest(el: Element | null): void
    /** Take `targets` out of skipping and keep them out until the returned release is called. */
    hold(targets: Iterable<Element>): () => void
    /** Last known laid-out height of a watched container. */
    heightOf(el: Element): number | undefined
    destroy(): void
}

function skip(el: HTMLElement, heightPx: number) {
    el.style.setProperty('contain-intrinsic-block-size', `auto ${Math.max(1, heightPx)}px`)
    el.style.setProperty('content-visibility', 'auto')
    el.setAttribute(SKIP_ATTR, '')
}

function unskip(el: Element) {
    if (!el.hasAttribute(SKIP_ATTR)) return
    const s = (el as HTMLElement).style
    s.removeProperty('content-visibility')
    s.removeProperty('contain-intrinsic-block-size')
    el.removeAttribute(SKIP_ATTR)
}

export function isSkipped(el: Element): boolean {
    return el.hasAttribute(SKIP_ATTR)
}

/** Inside a skipped message: its layout is not kept up to date (reading it forces work). */
export function insideSkipped(el: Element): boolean {
    return !!el.closest(`[${SKIP_ATTR}]`)
}

const NOOP_SKIPPER: OffscreenSkipper = {
    observe() {}, unobserve() {}, setNewest() {}, hold: () => () => {}, heightOf: () => undefined, destroy() {},
}

// Skippers by the scroller they watch, for revealMessage().
const registry = new Map<Element, OffscreenSkipper>()

export function createOffscreenSkipper(opts: { scroller: Element, mode?: OffscreenSkipMode, now?: () => number }): OffscreenSkipper {
    const mode = opts.mode ?? readSkipMode()
    if (mode === 'off') return NOOP_SKIPPER
    const now = opts.now ?? (() => performance.now())

    const heights = new WeakMap<Element, number>()
    /** When the size last changed, and when the container mounted or left skipping. */
    const lastChange = new WeakMap<Element, number>()
    const since = new WeakMap<Element, number>()
    const changed = new WeakSet<Element>()
    // Containers found holding content containment would move: never skipped again.
    const pinned = new WeakSet<Element>()
    const held = new Map<Element, number>()
    const near = new WeakSet<Element>()
    const farPending = new Set<HTMLElement>()
    const timers = new Set<ReturnType<typeof setTimeout>>()
    let newest: Element | null = null
    let retry: ReturnType<typeof setTimeout> | null = null

    const later = (fn: () => void, ms: number) => {
        const t = setTimeout(() => { timers.delete(t); fn() }, ms)
        timers.add(t)
    }
    const excluded = (el: Element) => el === newest || held.has(el) || pinned.has(el)
    const settled = (el: Element) => {
        const t = now()
        const changedAt = lastChange.get(el)
        if (changed.has(el) && changedAt !== undefined && t - changedAt >= SETTLE_MS) return true
        return t - (since.get(el) ?? t) >= SETTLE_MAX_MS
    }
    const checkPinned = (el: Element) => {
        if (pinned.has(el)) return true
        if (!hasPinnedContent(el)) return false
        pinned.add(el)
        unskip(el)
        return true
    }
    const trySkip = (el: HTMLElement) => {
        if (!el.isConnected || excluded(el) || near.has(el) || el.hasAttribute(SKIP_ATTR)) return
        const h = heights.get(el)
        if (!h || h <= 0 || checkPinned(el)) return
        skip(el, h)
    }
    const runPending = () => {
        retry = null
        for (const el of farPending) {
            if (!el.isConnected || near.has(el) || excluded(el)) { farPending.delete(el); continue }
            if (!settled(el)) continue
            farPending.delete(el)
            trySkip(el)
        }
        if (farPending.size > 0) retry = setTimeout(runPending, SETTLE_MS)
    }
    const wantSkip = (el: HTMLElement) => {
        if (settled(el)) { trySkip(el); return }
        farPending.add(el)
        if (!retry) retry = setTimeout(runPending, SETTLE_MS)
    }
    const release = (el: Element) => {
        unskip(el)
        since.set(el, now())
        changed.delete(el)
    }

    const ro = new ResizeObserver((entries) => {
        const t = now()
        for (const e of entries) {
            const h = e.borderBoxSize?.[0]?.blockSize ?? (e.target as HTMLElement).offsetHeight
            const prev = heights.get(e.target)
            // While skipped the box is the stored height, not the content's.
            if (e.target.hasAttribute(SKIP_ATTR)) continue
            heights.set(e.target, h)
            if (prev !== undefined && Math.abs(prev - h) > 0.5) {
                changed.add(e.target)
                lastChange.set(e.target, t)
            }
        }
    })
    const io = new IntersectionObserver((entries) => {
        for (const e of entries) {
            const el = e.target as HTMLElement
            if (e.isIntersecting) {
                near.add(el)
                farPending.delete(el)
                if (el.hasAttribute(SKIP_ATTR)) release(el)
                continue
            }
            near.delete(el)
            if (excluded(el)) continue
            if (el.hasAttribute(SKIP_ATTR)) {
                // started skipped (estimate): its content may have come in since
                checkPinned(el)
                continue
            }
            wantSkip(el)
        }
    }, { root: opts.scroller, rootMargin: nearMargin() })

    // A container skipped from the start gets its content asynchronously:
    // look for content containment would move once it is in.
    const recheckLater = (el: HTMLElement) => {
        const delays = isDevDebugMode() ? [1500] : [1000, 4000, 12000]
        for (const ms of delays) later(() => { if (el.isConnected && el.hasAttribute(SKIP_ATTR)) checkPinned(el) }, ms)
    }

    const skipper: OffscreenSkipper = {
        observe(el, mountedFar = false, replaces = null) {
            since.set(el, now())
            // the height it is skipped at: measured, or else the one in its style (an estimate)
            const replacedHeight = replaces && replaces.hasAttribute(SKIP_ATTR) && !pinned.has(replaces)
                ? heights.get(replaces) ?? (parseFloat(((replaces as HTMLElement).style.getPropertyValue('contain-intrinsic-block-size').match(/([\d.]+)px/) ?? [])[1] ?? '') || undefined)
                : undefined
            if (replacedHeight && replacedHeight > 0) {
                heights.set(el, replacedHeight)
                skip(el, replacedHeight)
                recheckLater(el)
            } else if (mountedFar && mode === 'estimate') {
                skip(el, ESTIMATED_HEIGHT_PX)
                recheckLater(el)
            }
            ro.observe(el)
            io.observe(el)
        },
        unobserve(el) {
            io.unobserve(el)
            ro.unobserve(el)
            farPending.delete(el as HTMLElement)
            held.delete(el)
            if (newest === el) newest = null
        },
        setNewest(el) {
            if (el === newest) return
            const prev = newest
            newest = el
            if (el && el.hasAttribute(SKIP_ATTR)) release(el)
            // the former newest is an ordinary message now
            if (prev && prev.isConnected) { io.unobserve(prev); io.observe(prev) }
        },
        hold(targets) {
            const list = [...targets]
            for (const el of list) {
                held.set(el, (held.get(el) ?? 0) + 1)
                if (el.hasAttribute(SKIP_ATTR)) release(el)
            }
            let done = false
            return () => {
                if (done) return
                done = true
                for (const el of list) {
                    const n = (held.get(el) ?? 1) - 1
                    if (n > 0) { held.set(el, n); continue }
                    held.delete(el)
                    // let the observer decide again
                    if (el.isConnected) { io.unobserve(el); io.observe(el) }
                }
            }
        },
        heightOf(el) {
            return heights.get(el)
        },
        destroy() {
            io.disconnect()
            ro.disconnect()
            for (const t of timers) clearTimeout(t)
            timers.clear()
            if (retry) clearTimeout(retry)
            retry = null
            farPending.clear()
            held.clear()
            registry.delete(opts.scroller)
        },
    }
    registry.set(opts.scroller, skipper)
    return skipper
}

/**
 * Before measuring a message to scroll to it: take it, a few messages on
 * each side and the messages below it (newer ones, up to `belowPx` of
 * height) out of skipping, so the positions read are the real ones and do
 * not change when those messages come near. Returns the release.
 */
export function revealMessage(target: Element, opts: { belowPx?: number, around?: number } = {}): () => void {
    const container = target.closest('.chat-message-container') ?? target
    let skipper: OffscreenSkipper | undefined
    for (let p = container.parentElement; p; p = p.parentElement) {
        skipper = registry.get(p)
        if (skipper) break
    }
    if (!skipper || !container.parentElement) return () => {}
    const around = opts.around ?? 3
    const belowPx = opts.belowPx ?? (typeof window !== 'undefined' ? window.innerHeight * 2 : 2000)
    const targets: Element[] = [container]
    // the list is column-reverse: older messages follow in the DOM, newer ones (below) precede
    let older = container.nextElementSibling
    for (let i = 0; i < around && older; i++, older = older.nextElementSibling) targets.push(older)
    let newer = container.previousElementSibling
    let below = 0
    for (let i = 0; newer && (i < around || below < belowPx) && i < 40; i++, newer = newer.previousElementSibling) {
        targets.push(newer)
        below += skipper.heightOf(newer) ?? ESTIMATED_HEIGHT_PX
    }
    return skipper.hold(targets)
}
