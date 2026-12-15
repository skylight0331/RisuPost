/** Half-open ranges into a room's *real* message array. A null end tracks
 * incoming messages, a numeric end keeps a reader in history. */
export type ChatWindow = { end: number | null, size: number }
export type MessageRange = { start: number, end: number }

const MIN_WINDOW = 96
const MAX_WINDOW = 240
const PAGE_LIMIT = 32
const FOCUS_SIDE = 15

export function latestWindow(initial: number): ChatWindow {
    return { end: null, size: Math.max(1, Math.min(MAX_WINDOW, initial)) }
}

export function messageRange(total: number, window: ChatWindow): MessageRange {
    const end = Math.min(total, window.end ?? total)
    // Deleting the end of a room must never leave an empty, frozen view.
    return { start: Math.max(0, end - window.size), end }
}

export function focusWindow(total: number, index: number): ChatWindow {
    const size = Math.min(total, 2 * FOCUS_SIDE + 1)
    const end = Math.max(size, index + FOCUS_SIDE + 1)
    return { end: end >= total ? null : end, size: Math.max(size, 1) }
}

/** Keep overlap even at large configured page sizes, so the row beneath a
 * finger stays mounted while pages turn in either direction. */
export function pageWindow(total: number, window: ChatWindow, by: number, direction: 'older' | 'newer'): ChatWindow {
    const { start, end } = messageRange(total, window)
    const room = direction === 'older' ? start : total - end
    if (room <= 0) return window
    const step = Math.min(room, PAGE_LIMIT, Math.max(1, by))
    const capacity = Math.max(MIN_WINDOW, window.size)
    const size = Math.min(capacity, end - start + step)
    const nextEnd = direction === 'newer' ? end + step : start - step + size
    return { end: nextEnd === total ? null : nextEnd, size }
}
