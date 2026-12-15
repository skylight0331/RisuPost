/** Break up CPU-bound scans without waiting for the next animation frame
 * (which may never arrive on a background phone). Use a real task rather
 * than a microtask so input and cancellation can be handled between batches. */
export function yieldTask(): Promise<void> {
    const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler
    if (scheduler?.yield) return scheduler.yield()
    return new Promise<void>(resolve => {
        if (typeof MessageChannel === 'undefined') {
            setTimeout(resolve, 0)
            return
        }
        // A fresh channel avoids timer clamping, retained callbacks and a
        // permanent open port in the Node test runner.
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = () => {
            port1.close()
            port2.close()
            resolve()
        }
        port2.postMessage(null)
    })
}
