// New UI character list: where a dragged row would land (pure; the list
// measures its rows and draws the result). The move itself is
// moveOrderEntry (src/ts/characterOrder.ts), the same data change the
// Classic rail makes.
import type { OrderDragSource, OrderDropTarget } from 'src/ts/characterOrder'

export interface DragRow {
    kind: 'char' | 'folder'
    /** Raw position in its container (characterOrder, or the folder's data). */
    orderIndex: number
    /** For a character: the folder it is shown in. For a folder: its own id. */
    folderId?: string
    /** Folder rows: shown open (its characters follow it). */
    open?: boolean
    top: number
    bottom: number
}

export interface DropResult {
    target: OrderDropTarget
    /** Where to draw the line (client y), or null for "into a folder". */
    lineY: number | null
    /** The line is inside a folder (indented like its rows). */
    indent: boolean
    /** Folder to highlight ("drop inside"). */
    into: string | null
}

/** Rows of one folder group: the header and, when open, the characters after it. */
function groupBottom(rows: readonly DragRow[], headerIdx: number): number {
    const header = rows[headerIdx]
    let bottom = header.bottom
    for (let i = headerIdx + 1; i < rows.length; i++) {
        const r = rows[i]
        if (r.kind === 'char' && r.folderId === header.folderId) bottom = r.bottom
        else break
    }
    return bottom
}

function headerIndexOf(rows: readonly DragRow[], folderId: string): number {
    return rows.findIndex((r) => r.kind === 'folder' && r.folderId === folderId)
}

/**
 * Drop target for pointer `y` (client coordinates). `rows` are the visible
 * rows top to bottom; `topLength` is characterOrder.length (dropping below
 * every row goes to the end of the top level).
 *
 * A character: on a folder header's middle half → into the folder; its top
 * quarter → before the folder; its bottom quarter → first in the folder when
 * it is open, after the folder when it is closed. On a character row: before
 * (upper half) or after (lower half) it, in the same container.
 * A folder: only between top-level entries; a row inside an open folder
 * counts as that folder's group.
 */
export function computeDrop(rows: readonly DragRow[], y: number, source: OrderDragSource, topLength: number): DropResult | null {
    if (rows.length === 0) return { target: { kind: 'slot', index: 0 }, lineY: null, indent: false, into: null }
    const last = rows[rows.length - 1]
    if (y >= last.bottom) {
        return { target: { kind: 'slot', index: topLength }, lineY: last.bottom, indent: false, into: null }
    }
    let i = rows.findIndex((r) => y < r.bottom)
    if (i < 0) i = rows.length - 1
    const row = rows[i]
    const h = Math.max(1, row.bottom - row.top)
    const rel = Math.min(1, Math.max(0, (y - row.top) / h))

    if (source.kind === 'folder') {
        // Work on the top-level entry under the pointer.
        let headerIdx = -1
        if (row.kind === 'folder') headerIdx = i
        else if (row.folderId !== undefined) headerIdx = headerIndexOf(rows, row.folderId)
        if (headerIdx >= 0) {
            const header = rows[headerIdx]
            const top = header.top
            const bottom = header.open ? groupBottom(rows, headerIdx) : header.bottom
            const before = y < (top + bottom) / 2
            return { target: { kind: 'slot', index: before ? header.orderIndex : header.orderIndex + 1 }, lineY: before ? top : bottom, indent: false, into: null }
        }
        const before = rel < 0.5
        return { target: { kind: 'slot', index: before ? row.orderIndex : row.orderIndex + 1 }, lineY: before ? row.top : row.bottom, indent: false, into: null }
    }

    if (row.kind === 'folder') {
        const id = row.folderId!
        if (rel >= 0.25 && rel < 0.75) return { target: { kind: 'into', folderId: id }, lineY: null, indent: false, into: id }
        if (rel < 0.25) return { target: { kind: 'slot', index: row.orderIndex }, lineY: row.top, indent: false, into: null }
        if (row.open) return { target: { kind: 'slot', folderId: id, index: 0 }, lineY: row.bottom, indent: true, into: null }
        return { target: { kind: 'slot', index: row.orderIndex + 1 }, lineY: row.bottom, indent: false, into: null }
    }
    const before = rel < 0.5
    const inFolder = row.folderId !== undefined
    return {
        target: { kind: 'slot', folderId: row.folderId, index: before ? row.orderIndex : row.orderIndex + 1 },
        lineY: before ? row.top : row.bottom,
        indent: inFolder,
        into: null,
    }
}

/** Pixels per frame to scroll when the pointer is near the list's top or bottom edge (negative: up). */
export function autoScrollStep(y: number, top: number, bottom: number, zone = 40, max = 14): number {
    if (y < top + zone) return -Math.ceil(max * Math.min(1, (top + zone - y) / zone))
    if (y > bottom - zone) return Math.ceil(max * Math.min(1, (y - (bottom - zone)) / zone))
    return 0
}

/** Movement (px) before a press on a row becomes a drag; less is a click. */
export const DRAG_THRESHOLD = 6

export function passedThreshold(dx: number, dy: number, threshold = DRAG_THRESHOLD): boolean {
    return dx * dx + dy * dy >= threshold * threshold
}

/** What the list does at each step of a row drag (S: what is dragged). */
export interface RowDragHooks<S> {
    /** A press on a row: what it would drag, or null (no drag from here). */
    begin(e: PointerEvent): S | null
    /** The press moved past the threshold: the drag starts. */
    start(source: S, e: PointerEvent): void
    move(source: S, e: PointerEvent): void
    drop(source: S, e: PointerEvent): void
    /** Esc, pointercancel or the window losing focus after the drag started: undo the visuals. */
    cancel(source: S): void
}

type DragPhase<S> =
    | { phase: 'idle' }
    | { phase: 'pending', source: S, id: number, x: number, y: number }
    | { phase: 'dragging', source: S, id: number }
    | { phase: 'cancelled', id: number }

/**
 * Mouse / pen row dragging for a list (touch is left to scrolling). A press
 * that moves less than DRAG_THRESHOLD is a click. After a drag, and after a
 * drag cancelled with Esc, the click that the release makes is swallowed —
 * however long the button is held after Esc.
 */
export function createRowDrag<S>(hooks: RowDragHooks<S>, win: Window = window) {
    let state: DragPhase<S> = { phase: 'idle' }

    const swallowClick = () => {
        const stop = (ev: Event) => { ev.stopPropagation(); ev.preventDefault(); cleanup() }
        const cleanup = () => { win.removeEventListener('click', stop, true); clearTimeout(timer) }
        win.addEventListener('click', stop, true)
        const timer = setTimeout(cleanup, 300)
    }

    const finish = (swallow: boolean) => {
        state = { phase: 'idle' }
        win.removeEventListener('pointermove', onMove, true)
        win.removeEventListener('pointerup', onUp, true)
        win.removeEventListener('pointercancel', onCancel, true)
        win.removeEventListener('keydown', onKey, true)
        win.removeEventListener('blur', onCancel)
        if (swallow) swallowClick()
    }

    function onMove(e: PointerEvent) {
        if (state.phase === 'pending') {
            if (e.pointerId !== state.id || !passedThreshold(e.clientX - state.x, e.clientY - state.y)) return
            const source = state.source
            state = { phase: 'dragging', source, id: state.id }
            hooks.start(source, e)
        }
        if (state.phase !== 'dragging' || e.pointerId !== state.id) return
        e.preventDefault()
        hooks.move(state.source, e)
    }

    function onUp(e: PointerEvent) {
        if (state.phase === 'idle' || e.pointerId !== state.id) return
        if (state.phase === 'pending') { finish(false); return }
        if (state.phase === 'cancelled') { finish(true); return }
        const source = state.source
        finish(true)
        hooks.drop(source, e)
    }

    function onCancel() {
        if (state.phase === 'dragging') hooks.cancel(state.source)
        finish(state.phase === 'dragging' || state.phase === 'cancelled')
    }

    function onKey(e: KeyboardEvent) {
        if (e.key !== 'Escape' || state.phase !== 'dragging') return
        e.preventDefault()
        e.stopPropagation()
        hooks.cancel(state.source)
        // Keep listening until this button comes up.
        state = { phase: 'cancelled', id: state.id }
    }

    return {
        pointerdown(e: PointerEvent) {
            if (state.phase !== 'idle' || e.button !== 0 || e.pointerType === 'touch') return
            const source = hooks.begin(e)
            if (source === null) return
            state = { phase: 'pending', source, id: e.pointerId, x: e.clientX, y: e.clientY }
            win.addEventListener('pointermove', onMove, true)
            win.addEventListener('pointerup', onUp, true)
            win.addEventListener('pointercancel', onCancel, true)
            win.addEventListener('keydown', onKey, true)
            win.addEventListener('blur', onCancel)
        },
        get phase() { return state.phase },
        destroy() { if (state.phase === 'dragging') hooks.cancel(state.source); finish(false) },
    }
}
