// A store subscriber that cannot break the stores of the whole app.
//
// svelte/store runs every subscriber of every store from one module-wide
// queue (svelte/src/store/shared/index.js). Unpatched 5.56.8, one throw
// there stopped all store updates until a reload; patches/svelte@5.56.8.patch
// fixes the queue, and this keeps the app's own callbacks from throwing into
// it at all: the error goes to the system logs (source 'render-guard', with
// the freeze watch's recent errors) and the callback is done. What the
// callback does when it does not throw is unchanged.
//
//   store.subscribe(safeSubscriber('chat-reload-pointer', (v) => { ... }))

import { reportRenderError } from 'src/lib/UI/RenderGuard/renderGuard'

/** One log line per place per this long: a subscriber failing on every chunk of a reply must not fill the logs. */
const LOG_EVERY_MS = 10_000
const lastLogged = new Map<string, number>()

export function reportSubscriberError(where: string, error: unknown) {
    const now = Date.now()
    const last = lastLogged.get(where)
    if (last !== undefined && now - last < LOG_EVERY_MS) return
    lastLogged.set(where, now)
    try { reportRenderError(`subscriber:${where}`, error) } catch { /* logging never throws on */ }
}

export function safeSubscriber<A extends unknown[]>(where: string, fn: (...args: A) => void): (...args: A) => void {
    return (...args: A) => {
        try {
            fn(...args)
        } catch (error) {
            reportSubscriberError(where, error)
        }
    }
}

/** Test hook. */
export function resetSafeSubscriberForTests() {
    lastLogged.clear()
}
