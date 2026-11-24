// Adapted from PocketRisu-Kei (src/ts/gui/multiFingerTap.ts, GPL-3.0): split into a pure tap judge plus a thin DOM installer, with stricter timing.
//
// A 2-4 finger tap: every finger lands at nearly the same moment, barely
// moves, and lifts at nearly the same moment, all within a short window.
// Deciding on release (not when the Nth finger lands) keeps a four-finger tap
// from first matching three; the movement and timing limits keep pinch-zoom,
// two-finger scroll and press-and-hold out.

export const TAP_LIMITS = {
    /** First touch down → last touch up. */
    maxDurationMs: 350,
    /** First finger down → last finger down. */
    maxLandSpreadMs: 120,
    /** First finger up → last finger up. */
    maxLiftSpreadMs: 120,
    /** Per-finger distance from where it landed. */
    maxMovePx: 10,
    minFingers: 2,
    maxFingers: 4,
}

export interface TapPoint { id: number, x: number, y: number }

interface FingerTrack { downAt: number, upAt?: number, x0: number, y0: number, maxMove: number }

export interface TapTracker {
    down(time: number, changed: TapPoint[], activeCount: number): void
    move(time: number, changed: TapPoint[]): void
    /** Returns the finger count of a recognized tap once the last finger lifts, else null. */
    up(time: number, changed: TapPoint[], activeCount: number): number | null
    cancel(): void
}

export interface TapGesture {
    fingers: { downAt: number, upAt: number, maxMove: number }[]
    /** A finger lifted while another was still landing (rolling taps, not a chord). */
    overlapBroken: boolean
    cancelled: boolean
}

/** Pure verdict on a finished gesture: the finger count, or null. */
export function judgeMultiFingerTap(g: TapGesture, limits = TAP_LIMITS): number | null {
    const n = g.fingers.length
    if (g.cancelled || g.overlapBroken) return null
    if (n < limits.minFingers || n > limits.maxFingers) return null
    const downs = g.fingers.map(f => f.downAt)
    const ups = g.fingers.map(f => f.upAt)
    const firstDown = Math.min(...downs)
    const lastDown = Math.max(...downs)
    const firstUp = Math.min(...ups)
    const lastUp = Math.max(...ups)
    if (lastDown - firstDown > limits.maxLandSpreadMs) return null
    if (lastUp - firstUp > limits.maxLiftSpreadMs) return null
    if (lastUp - firstDown > limits.maxDurationMs) return null
    // Every finger was down together at some point: the last landing comes
    // before the first lift.
    if (firstUp < lastDown) return null
    if (g.fingers.some(f => f.maxMove > limits.maxMovePx)) return null
    return n
}

/** Event-shaped state machine around judgeMultiFingerTap; no DOM access. */
export function createTapTracker(limits = TAP_LIMITS): TapTracker {
    let fingers = new Map<number, FingerTrack>()
    let overlapBroken = false
    let cancelled = false
    let anyLifted = false

    const reset = () => {
        fingers = new Map()
        overlapBroken = false
        cancelled = false
        anyLifted = false
    }

    return {
        down(time, changed) {
            for (const p of changed) {
                // A finger landing after another already lifted is a rolling
                // sequence of taps, not one chord.
                if (anyLifted) overlapBroken = true
                fingers.set(p.id, { downAt: time, x0: p.x, y0: p.y, maxMove: 0 })
            }
        },
        move(_time, changed) {
            for (const p of changed) {
                const f = fingers.get(p.id)
                if (!f) continue
                f.maxMove = Math.max(f.maxMove, Math.hypot(p.x - f.x0, p.y - f.y0))
            }
        },
        up(time, changed, activeCount) {
            for (const p of changed) {
                const f = fingers.get(p.id)
                if (!f) continue
                f.upAt = time
                f.maxMove = Math.max(f.maxMove, Math.hypot(p.x - f.x0, p.y - f.y0))
                anyLifted = true
            }
            if (activeCount > 0) return null
            const gesture: TapGesture = {
                fingers: Array.from(fingers.values()).map(f => ({ downAt: f.downAt, upAt: f.upAt ?? time, maxMove: f.maxMove })),
                overlapBroken,
                cancelled,
            }
            reset()
            return judgeMultiFingerTap(gesture, limits)
        },
        cancel() {
            cancelled = true
        },
    }
}

function points(list: TouchList): TapPoint[] {
    return Array.from(list, t => ({ id: t.identifier, x: t.clientX, y: t.clientY }))
}

/**
 * Listen on the document. `onTap` returns whether it handled the tap; a
 * handled tap cancels the synthetic click so nothing underneath activates.
 */
export function installMultiFingerTap(onTap: (fingers: number, target: EventTarget | null) => boolean): () => void {
    const tracker = createTapTracker()
    let target: EventTarget | null = null

    const start = (e: TouchEvent) => {
        if (e.touches.length === e.changedTouches.length) target = e.target
        tracker.down(e.timeStamp, points(e.changedTouches), e.touches.length)
    }
    const move = (e: TouchEvent) => tracker.move(e.timeStamp, points(e.changedTouches))
    const end = (e: TouchEvent) => {
        // A cancel may drop only some contacts; it voids the gesture even if
        // the rest lift normally.
        if (e.type === 'touchcancel') tracker.cancel()
        const fingers = tracker.up(e.timeStamp, points(e.changedTouches), e.touches.length)
        if (fingers !== null && onTap(fingers, target) && e.cancelable) e.preventDefault()
    }

    document.addEventListener('touchstart', start, { passive: true })
    document.addEventListener('touchmove', move, { passive: true })
    document.addEventListener('touchend', end)
    document.addEventListener('touchcancel', end)
    return () => {
        document.removeEventListener('touchstart', start)
        document.removeEventListener('touchmove', move)
        document.removeEventListener('touchend', end)
        document.removeEventListener('touchcancel', end)
    }
}
