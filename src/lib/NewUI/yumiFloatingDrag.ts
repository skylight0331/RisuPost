// Drag the Yumi Provider status window (0.8.3). The plugin draws it into the
// page through getRootDocument(): body > div.yumi-flotting-window (sic) >
// a fixed, click-through stack (top:10px; right:10px) > div.pm-floating-window
// boxes whose text it re-renders while a request runs. The host never edits
// the plugin; it only moves the stack and lets the visible boxes take the
// pointer, so they can be grabbed with a mouse or a finger.
//
// - The position is kept per device, anchored to the nearest corner so a box
//   that grows (longer status text) grows away from the edge.
// - It always stays inside the window, also after a resize or a size change.
// - With no saved position it starts just under the New UI top bar instead of
//   over its buttons (the boxes now take clicks where they are drawn).
// - Only these class names are touched, so other plugins' windows are unchanged.

import { readPref, writePref } from './nav.svelte'

export const YUMI_FLOAT_ROOT = 'yumi-flotting-window'
export const YUMI_FLOAT_BOX = 'pm-floating-window'
const PREF_KEY = 'yumiFloatPos'
const STYLE_ID = 'risupost-yumi-float-drag'
/** Under the New UI top bar (48px) with the plugin's own 10px margin. */
const DEFAULT_POS: FloatPos = { h: 'right', x: 10, v: 'top', y: 58 }
const DRAG_THRESHOLD = 4

export type FloatPos = { h: 'left' | 'right', x: number, v: 'top' | 'bottom', y: number }
type Size = { width: number, height: number }

/** Keeps a box of `size` inside `view` (distances from the anchored edges, >= 0). */
export function clampFloatPos(pos: FloatPos, size: Size, view: Size): FloatPos {
    const maxX = Math.max(0, view.width - size.width)
    const maxY = Math.max(0, view.height - size.height)
    return {
        h: pos.h,
        x: Math.round(Math.min(Math.max(0, pos.x), maxX)),
        v: pos.v,
        y: Math.round(Math.min(Math.max(0, pos.y), maxY)),
    }
}

/** A box at (left, top) as a position anchored to its nearest corner. */
export function floatPosFromBox(left: number, top: number, size: Size, view: Size): FloatPos {
    const h = left + size.width / 2 > view.width / 2 ? 'right' : 'left'
    const v = top + size.height / 2 > view.height / 2 ? 'bottom' : 'top'
    return clampFloatPos({
        h, x: h === 'left' ? left : view.width - left - size.width,
        v, y: v === 'top' ? top : view.height - top - size.height,
    }, size, view)
}

export function parseFloatPos(raw: string | null | undefined): FloatPos | null {
    if (!raw) return null
    try {
        const p = JSON.parse(raw)
        if ((p?.h === 'left' || p?.h === 'right') && (p?.v === 'top' || p?.v === 'bottom')
            && Number.isFinite(p.x) && Number.isFinite(p.y)) return { h: p.h, x: p.x, v: p.v, y: p.y }
    } catch { /* fall through */ }
    return null
}

const CSS = `.${YUMI_FLOAT_ROOT} .${YUMI_FLOAT_BOX}{pointer-events:auto;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}`
    + `.${YUMI_FLOAT_ROOT}[data-dragging] .${YUMI_FLOAT_BOX}{cursor:grabbing}`

/** Starts watching for the plugin's window. Returns the undo. */
export function installYumiFloatingDrag(): () => void {
    if (typeof document === 'undefined') return () => {}
    let pos: FloatPos = parseFloatPos(readPref(PREF_KEY, '')) ?? DEFAULT_POS
    let stack: HTMLElement | null = null
    let sizeWatch: ResizeObserver | null = null
    let drag: { id: number, sx: number, sy: number, left: number, top: number, moved: boolean } | null = null

    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = CSS
    document.head.appendChild(style)

    const view = (): Size => ({ width: window.innerWidth, height: window.innerHeight })
    const sizeOf = (el: HTMLElement): Size => { const r = el.getBoundingClientRect(); return { width: r.width, height: r.height } }

    function apply() {
        if (!stack) return
        const p = clampFloatPos(pos, sizeOf(stack), view())
        stack.style.setProperty(p.h, p.x + 'px')
        stack.style.setProperty(p.h === 'left' ? 'right' : 'left', 'auto')
        stack.style.setProperty(p.v, p.y + 'px')
        stack.style.setProperty(p.v === 'top' ? 'bottom' : 'top', 'auto')
    }

    function onPointerDown(e: PointerEvent) {
        if (!stack || drag || (e.pointerType === 'mouse' && e.button !== 0)) return
        if (!(e.target as Element | null)?.closest?.(`.${YUMI_FLOAT_BOX}`)) return
        const r = stack.getBoundingClientRect()
        drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, left: r.left, top: r.top, moved: false }
        window.addEventListener('pointermove', onPointerMove)
        window.addEventListener('pointerup', onPointerEnd)
        window.addEventListener('pointercancel', onPointerEnd)
    }

    function onPointerMove(e: PointerEvent) {
        if (!drag || !stack || e.pointerId !== drag.id) return
        const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy
        if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
        if (!drag.moved) { drag.moved = true; stack.parentElement?.setAttribute('data-dragging', '') }
        e.preventDefault()
        pos = floatPosFromBox(drag.left + dx, drag.top + dy, sizeOf(stack), view())
        apply()
    }

    function onPointerEnd(e: PointerEvent) {
        if (!drag || e.pointerId !== drag.id) return
        if (drag.moved) writePref(PREF_KEY, JSON.stringify(pos))
        stack?.parentElement?.removeAttribute('data-dragging')
        drag = null
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onPointerEnd)
        window.removeEventListener('pointercancel', onPointerEnd)
    }

    function detach() {
        sizeWatch?.disconnect(); sizeWatch = null
        stack?.removeEventListener('pointerdown', onPointerDown)
        stack = null
    }

    // The plugin removes the whole root when no request is left and makes a
    // new one for the next, so look again whenever body's children change.
    function find() {
        const root = document.querySelector<HTMLElement>(`body > .${YUMI_FLOAT_ROOT}`)
        const next = root?.firstElementChild as HTMLElement | null ?? null
        if (next === stack) return
        detach()
        if (!next) return
        stack = next
        stack.addEventListener('pointerdown', onPointerDown)
        if (typeof ResizeObserver !== 'undefined') {
            sizeWatch = new ResizeObserver(() => apply())
            sizeWatch.observe(stack)
        }
        apply()
    }

    const bodyWatch = new MutationObserver(find)
    bodyWatch.observe(document.body, { childList: true })
    window.addEventListener('resize', apply)
    find()

    return () => {
        bodyWatch.disconnect()
        window.removeEventListener('resize', apply)
        if (drag) onPointerEnd({ pointerId: drag.id } as PointerEvent)
        detach()
        style.remove()
    }
}
