// Make Asset Maid's fixed bottom-right runtime control host
// (`[x-am-root-host="asset-maid-runtime-toast"]`) freely draggable by the host
// when Asset Maid's own built-in floating mode (`x-am-floating="true"` /
// `data-am-floating="true"`) is not active. Never modifies the plugin itself.
//
// - Mirrors `yumiFloatingDrag.ts`: anchors to the nearest viewport corner so
//   expanding/collapsing panels stay inside the screen.
// - Persists position per device in localStorage (`risupost:assetMaidFloatPos`).
// - Suppresses the trailing synthetic click right after a drag so moving the
//   button never accidentally toggles Asset Maid's panel.
// - Cleanly backs off if the user enables Asset Maid's native floating mode.

import { clampFloatPos, floatPosFromBox, parseFloatPos, type FloatPos } from '../NewUI/yumiFloatingDrag'

export const AM_HOST_SELECTOR = '[x-am-root-host="asset-maid-runtime-toast"]'
export const AM_HANDLE_SELECTOR = '.x-risu-am-generation-count'
export const AM_NATIVE_FLOATING_SELECTOR =
    '.x-risu-am-generation-count:is([data-am-floating="true"]:not([x-am-floating]),[x-am-floating="true"])'
const STORAGE_KEY = 'risupost:assetMaidFloatPos'
const STYLE_ID = 'risupost-am-float-drag'
const DRAG_THRESHOLD = 5

type Size = { width: number; height: number }

const CSS = `
${AM_HOST_SELECTOR}[data-rp-am-drag] {
  width: max-content !important;
  max-width: calc(100vw - 16px) !important;
}
${AM_HOST_SELECTOR}[data-rp-am-drag] ${AM_HANDLE_SELECTOR} {
  cursor: grab !important;
  user-select: none !important;
  -webkit-user-select: none !important;
}
${AM_HOST_SELECTOR}[data-rp-am-drag] ${AM_HANDLE_SELECTOR} .x-risu-am-generation-count__toggle {
  cursor: grab !important;
  touch-action: none !important;
  user-select: none !important;
  -webkit-user-select: none !important;
}
${AM_HOST_SELECTOR}[data-rp-am-dragging] ${AM_HANDLE_SELECTOR},
${AM_HOST_SELECTOR}[data-rp-am-dragging] ${AM_HANDLE_SELECTOR} .x-risu-am-generation-count__toggle {
  cursor: grabbing !important;
}
${AM_HOST_SELECTOR}[data-rp-am-anchor="left"] {
  justify-items: start !important;
}
${AM_HOST_SELECTOR}[data-rp-am-anchor="left"] ${AM_HANDLE_SELECTOR} {
  justify-items: start !important;
  justify-self: start !important;
}
${AM_HOST_SELECTOR}[data-rp-am-anchor="left"] .x-risu-am-generation-count__panel {
  left: 0 !important;
  right: auto !important;
  transform-origin: left bottom !important;
}
${AM_HOST_SELECTOR}[data-rp-am-edge="top"] .x-risu-am-generation-count__panel {
  top: calc(100% + 8px) !important;
  bottom: auto !important;
  transform-origin: right top !important;
}
${AM_HOST_SELECTOR}[data-rp-am-anchor="left"][data-rp-am-edge="top"] .x-risu-am-generation-count__panel {
  transform-origin: left top !important;
}
`

export function readAssetMaidFloatPos(): FloatPos | null {
    try {
        return parseFloatPos(localStorage.getItem(STORAGE_KEY))
    } catch {
        return null
    }
}

export function writeAssetMaidFloatPos(pos: FloatPos | null): void {
    try {
        if (pos) localStorage.setItem(STORAGE_KEY, JSON.stringify(pos))
        else localStorage.removeItem(STORAGE_KEY)
    } catch {
        /* ignore storage quota / privacy errors */
    }
}

export function isAssetMaidNativeFloating(host: Element | null): boolean {
    if (!host) return false
    try {
        return !!host.querySelector(AM_NATIVE_FLOATING_SELECTOR)
    } catch {
        return false
    }
}

export function isAssetMaidDraggableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return false
    const root = target.closest(AM_HANDLE_SELECTOR)
    if (!root) return false
    // Allow normal interaction with inputs/selects/menus inside expanded panels.
    if (target.closest('input, textarea, select, [role="menu"], .x-risu-am-generation-count__scene-menu')) return false
    return true
}

/** Starts watching document.body for Asset Maid's fixed floating toolbar and
 * makes it freely draggable. Returns a cleanup function. */
export function installAssetMaidFloatingDrag(): () => void {
    if (typeof document === 'undefined') return () => {}

    let pos: FloatPos | null = readAssetMaidFloatPos()
    let host: HTMLElement | null = null
    let hostWatch: MutationObserver | null = null
    let sizeWatch: ResizeObserver | null = null
    let suppressClickUntil = 0
    let drag: {
        id: number
        sx: number
        sy: number
        left: number
        top: number
        size: Size
        moved: boolean
    } | null = null
    let lastApplied: string | null = null

    let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null
    const ownsStyle = !style
    if (!style) {
        style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = CSS
        document.head.appendChild(style)
    }

    const view = (): Size => ({ width: window.innerWidth, height: window.innerHeight })
    const sizeOf = (el: HTMLElement): Size => {
        const r = el.getBoundingClientRect()
        if (r.width > 0 && r.height > 0) {
            return { width: Math.max(44, r.width), height: Math.max(44, r.height) }
        }
        const handle = el.querySelector<HTMLElement>(AM_HANDLE_SELECTOR)
        const hr = handle?.getBoundingClientRect()
        const w = r.width > 0 ? r.width : (hr?.width ?? 44)
        const h = r.height > 0 ? r.height : (hr?.height ?? 44)
        return { width: Math.max(44, w), height: Math.max(44, h) }
    }

    function clearHostPosition(target: HTMLElement) {
        lastApplied = null
        target.removeAttribute('data-rp-am-drag')
        target.removeAttribute('data-rp-am-dragging')
        target.removeAttribute('data-rp-am-anchor')
        target.removeAttribute('data-rp-am-edge')
        target.style.removeProperty('left')
        target.style.removeProperty('right')
        target.style.removeProperty('top')
        target.style.removeProperty('bottom')
    }

    function apply(overrideSize?: Size) {
        if (!host) return
        if (isAssetMaidNativeFloating(host)) {
            clearHostPosition(host)
            return
        }
        const hasBar = !!host.querySelector(AM_HANDLE_SELECTOR)
        if (!hasBar) {
            if (!pos) clearHostPosition(host)
            return
        }
        if (host.getAttribute('data-rp-am-drag') !== '1') {
            host.setAttribute('data-rp-am-drag', '1')
        }
        if (!pos) return
        const clamped = clampFloatPos(pos, overrideSize ?? sizeOf(host), view())
        const key = `${clamped.h}:${clamped.x}:${clamped.v}:${clamped.y}`
        if (lastApplied === key) return
        lastApplied = key
        host.setAttribute('data-rp-am-anchor', clamped.h)
        host.setAttribute('data-rp-am-edge', clamped.v)
        host.style.setProperty(clamped.h, clamped.x + 'px', 'important')
        host.style.setProperty(clamped.h === 'left' ? 'right' : 'left', 'auto', 'important')
        host.style.setProperty(clamped.v, clamped.y + 'px', 'important')
        host.style.setProperty(clamped.v === 'top' ? 'bottom' : 'top', 'auto', 'important')
    }

    function cancelDrag() {
        if (!drag) return
        host?.removeAttribute('data-rp-am-dragging')
        drag = null
        window.removeEventListener('pointermove', onPointerMove)
        window.removeEventListener('pointerup', onPointerEnd)
        window.removeEventListener('pointercancel', onPointerEnd)
    }

    function onPointerDown(e: PointerEvent) {
        if (!host || drag || (e.pointerType === 'mouse' && e.button !== 0)) return
        if (isAssetMaidNativeFloating(host)) return
        if (!isAssetMaidDraggableTarget(e.target)) return
        // Anchor measurement to the visible handle rect so the first drag
        // never jumps when width shrinks from 380px to max-content.
        const handle = host.querySelector<HTMLElement>(AM_HANDLE_SELECTOR)
        const baseRect = (pos ? host : (handle ?? host)).getBoundingClientRect()
        drag = {
            id: e.pointerId,
            sx: e.clientX,
            sy: e.clientY,
            left: baseRect.left,
            top: baseRect.top,
            size: { width: Math.max(44, baseRect.width), height: Math.max(44, baseRect.height) },
            moved: false
        }
        window.addEventListener('pointermove', onPointerMove, { passive: false })
        window.addEventListener('pointerup', onPointerEnd)
        window.addEventListener('pointercancel', onPointerEnd)
    }

    function onPointerMove(e: PointerEvent) {
        if (!drag || !host || e.pointerId !== drag.id) return
        const dx = e.clientX - drag.sx
        const dy = e.clientY - drag.sy
        if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
        if (!drag.moved) {
            drag.moved = true
            host.setAttribute('data-rp-am-dragging', '1')
        }
        e.preventDefault()
        pos = floatPosFromBox(drag.left + dx, drag.top + dy, drag.size, view())
        apply(drag.size)
    }

    function onPointerEnd(e: PointerEvent) {
        if (!drag || e.pointerId !== drag.id) return
        if (drag.moved) {
            suppressClickUntil = Date.now() + 260
            writeAssetMaidFloatPos(pos)
        }
        cancelDrag()
    }

    function onClickCapture(e: MouseEvent) {
        if (Date.now() <= suppressClickUntil && host && e.target instanceof Node && host.contains(e.target)) {
            e.preventDefault()
            e.stopPropagation()
            e.stopImmediatePropagation()
            suppressClickUntil = 0
        }
    }

    function detach() {
        cancelDrag()
        lastApplied = null
        hostWatch?.disconnect()
        hostWatch = null
        sizeWatch?.disconnect()
        sizeWatch = null
        host?.removeEventListener('pointerdown', onPointerDown, true)
        host = null
    }

    function find() {
        const next = document.querySelector<HTMLElement>(AM_HOST_SELECTOR)
        if (next === host) {
            if (host) apply()
            return
        }
        detach()
        if (!next) return
        host = next
        host.addEventListener('pointerdown', onPointerDown, true)
        hostWatch = new MutationObserver(() => apply())
        hostWatch.observe(host, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['x-am-floating', 'data-am-floating', 'x-am-count-visible', 'data-am-count-visible']
        })
        if (typeof ResizeObserver !== 'undefined') {
            sizeWatch = new ResizeObserver(() => {
                if (!drag) apply()
            })
            sizeWatch.observe(host)
        }
        apply()
    }

    const onWindowResize = () => apply()
    const bodyWatch = new MutationObserver(find)
    bodyWatch.observe(document.body, { childList: true })
    window.addEventListener('resize', onWindowResize)
    document.addEventListener('click', onClickCapture, true)
    find()

    return () => {
        bodyWatch.disconnect()
        window.removeEventListener('resize', onWindowResize)
        document.removeEventListener('click', onClickCapture, true)
        cancelDrag()
        if (host) clearHostPosition(host)
        detach()
        if (ownsStyle) style?.remove()
    }
}
