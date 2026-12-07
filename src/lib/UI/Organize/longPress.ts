/**
 * Touch "press and release" detector for entering selection mode.
 *
 * 0.9.2: lists that also have a right-click menu enable this only while
 * selection mode is on (a long press otherwise opens the menu, whose
 * "Select" starts selection mode; ContextMenu/touchHold.ts).
 *
 * Lists that reorder by long-press drag start the drag while the finger is
 * still down; this fires only when the finger is lifted after `ms` without
 * moving, so a long press that turns into a drag never also selects. Mouse
 * input is ignored (desktop uses Ctrl/Shift+click). The click the browser may
 * synthesize after the release is swallowed so it does not open the item.
 */
export interface LongPressParams {
    onLongPress: (target: HTMLElement) => void
    enabled?: boolean
    ms?: number
    /** Only presses that start inside an element matching this selector count. */
    itemSelector?: string
}

const MOVE_TOLERANCE = 10

export function longPressRelease(node: HTMLElement, params: LongPressParams) {
    let current = params
    let start: { x: number; y: number; t: number; target: HTMLElement } | null = null

    const onStart = (e: TouchEvent) => {
        if (current.enabled === false || e.touches.length !== 1) { start = null; return }
        const el = e.target as HTMLElement | null
        const target = current.itemSelector ? el?.closest<HTMLElement>(current.itemSelector) : node
        if (!target || !node.contains(target)) { start = null; return }
        const t = e.touches[0]
        start = { x: t.clientX, y: t.clientY, t: Date.now(), target }
    }
    const onMove = (e: TouchEvent) => {
        if (!start) return
        const t = e.touches[0]
        if (Math.abs(t.clientX - start.x) > MOVE_TOLERANCE || Math.abs(t.clientY - start.y) > MOVE_TOLERANCE) start = null
    }
    const onEnd = (e: TouchEvent) => {
        const s = start
        start = null
        if (!s || Date.now() - s.t < (current.ms ?? 500)) return
        const t = e.changedTouches[0]
        if (t && (Math.abs(t.clientX - s.x) > MOVE_TOLERANCE || Math.abs(t.clientY - s.y) > MOVE_TOLERANCE)) return
        swallowNextClick()
        current.onLongPress(s.target)
    }
    const onCancel = () => { start = null }
    // Android opens a context menu / text selection on long press over plain rows.
    const onContextMenu = (e: Event) => {
        if (start && current.enabled !== false) e.preventDefault()
    }

    node.addEventListener('touchstart', onStart, { passive: true })
    node.addEventListener('touchmove', onMove, { passive: true })
    node.addEventListener('touchend', onEnd)
    node.addEventListener('touchcancel', onCancel)
    node.addEventListener('contextmenu', onContextMenu)
    return {
        update(next: LongPressParams) { current = next },
        destroy() {
            node.removeEventListener('touchstart', onStart)
            node.removeEventListener('touchmove', onMove)
            node.removeEventListener('touchend', onEnd)
            node.removeEventListener('touchcancel', onCancel)
            node.removeEventListener('contextmenu', onContextMenu)
        },
    }
}

function swallowNextClick() {
    const stop = (e: Event) => {
        e.stopPropagation()
        e.preventDefault()
        cleanup()
    }
    const cleanup = () => {
        window.removeEventListener('click', stop, true)
        clearTimeout(timer)
    }
    window.addEventListener('click', stop, true)
    const timer = setTimeout(cleanup, 400)
}

/** Desktop modifier handling shared by every organized list. */
export function selectionModifier(e: MouseEvent | KeyboardEvent): 'toggle' | 'range' | null {
    if (e.shiftKey) return 'range'
    if (e.ctrlKey || e.metaKey) return 'toggle'
    return null
}
