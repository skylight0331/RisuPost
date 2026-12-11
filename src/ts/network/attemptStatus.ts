// 0.9.4 model rotation: the HTTP status of one model request attempt, seen
// by the transport, so the request loop can tell a 429 from other failures
// without parsing error text.
//
// An attempt is identified by its own AbortSignal: requestChatData gives each
// attempt a fresh child signal (linked to the send's) and registers it here;
// every fetch of that attempt passes that signal (globalFetch abortSignal,
// fetchNative signal), so a response is attributed to exactly one attempt,
// however many requests run at the same time. Signals nobody registered
// (every other request in the app) are ignored.
//
// Plugin providers fetch through the plugin API, whose signals are rebuilt on
// the far side of the sandbox; v3.svelte.ts attributes those by provider call
// instead (notePluginCallStatus / markAmbiguous below).
//
// Base layer: no imports.

export interface AttemptStatus {
    /** Status of the last response that arrived for the attempt. */
    lastStatus?: number
    /** Number of responses seen. */
    responses: number
    /** A response could not be told apart from another attempt's (plugin calls
     *  that overlapped): the status is not trusted. */
    ambiguous: boolean
}

const attempts = new WeakMap<AbortSignal, AttemptStatus>()

/** Starts watching responses for `signal` (one attempt). */
export function watchAttempt(signal: AbortSignal): AttemptStatus {
    const status: AttemptStatus = { responses: 0, ambiguous: false }
    attempts.set(signal, status)
    return status
}

export function attemptStatusOf(signal: AbortSignal | null | undefined): AttemptStatus | undefined {
    return signal ? attempts.get(signal) : undefined
}

export function isWatchedAttempt(signal: AbortSignal | null | undefined): boolean {
    return !!signal && attempts.has(signal)
}

/** A response for `signal` arrived with `status` (no-op for unwatched signals). */
export function noteAttemptStatus(signal: AbortSignal | null | undefined, status: number | undefined): void {
    if (!signal || typeof status !== 'number') return
    const entry = attempts.get(signal)
    if (!entry) return
    entry.lastStatus = status
    entry.responses++
}

export function markAttemptAmbiguous(signal: AbortSignal | null | undefined): void {
    if (!signal) return
    const entry = attempts.get(signal)
    if (entry) entry.ambiguous = true
}

/** The attempt failed with HTTP 429, as far as the transport could see. */
export function attemptWasRateLimited(signal: AbortSignal | null | undefined): boolean {
    const entry = attemptStatusOf(signal)
    return !!entry && !entry.ambiguous && entry.responses > 0 && entry.lastStatus === 429
}

/**
 * Provider calls of one plugin that are running now, for attributing the
 * plugin's own fetches (v3.svelte.ts). A fetch started while exactly one
 * call runs belongs to that call; one started while several run cannot be
 * attributed, and marks them all ambiguous.
 */
export interface PluginCallScopes {
    begin(signal: AbortSignal | null | undefined): () => void
    /** Called when a fetch starts; returns the function to call with its status. */
    fetchStarted(): (status: number | undefined) => void
}

export function createPluginCallScopes(): PluginCallScopes {
    const running: (AbortSignal | null | undefined)[] = []
    return {
        begin(signal) {
            running.push(signal)
            // A call that starts while another runs: the other's later
            // fetches (and this one's) cannot be told apart.
            if (running.length > 1) for (const s of running) markAttemptAmbiguous(s)
            let ended = false
            return () => {
                if (ended) return
                ended = true
                const i = running.indexOf(signal)
                if (i !== -1) running.splice(i, 1)
            }
        },
        fetchStarted() {
            const callers = [...running]
            if (callers.length > 1) for (const s of callers) markAttemptAmbiguous(s)
            return (status) => {
                if (callers.length === 1) noteAttemptStatus(callers[0], status)
            }
        },
    }
}
