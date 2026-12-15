import { suspendScrollAnchor } from 'src/ts/gui/scrollAnchor'

/** Svelte mounts each chat root before its async markdown has a height.
 * A reverse scroller moves older rows as these new roots expand. Observe
 * only the new page, and compensate only for *layout*, never a finger's
 * own movement. Stop on navigation or when the page has settled. */
export function holdPage(scroller: HTMLElement, row: HTMLElement, beforeY: number, added: HTMLElement[]) {
    const release = suspendScrollAnchor()
    let active = true
    const position = () => row.getBoundingClientRect().top - scroller.getBoundingClientRect().top
    scroller.scrollTop += position() - beforeY
    let offset = position() + scroller.scrollTop
    const update = () => {
        if (!active || !row.isConnected) return
        const next = position() + scroller.scrollTop
        const delta = next - offset
        if (Math.abs(delta) >= 0.5) {
            scroller.scrollTop += delta
            offset = next
        }
    }
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    for (const el of added) observer?.observe(el)
    const frame = requestAnimationFrame(update)
    const stop = () => {
        if (!active) return
        active = false
        clearTimeout(timer)
        cancelAnimationFrame(frame)
        observer?.disconnect()
        release()
    }
    const timer = setTimeout(stop, 700)
    return stop
}
