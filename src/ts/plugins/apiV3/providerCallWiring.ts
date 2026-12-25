// How a v3 plugin's provider calls and fetches are wired (v3.svelte.ts uses
// exactly these; tests run them as they are):
// - providerFetches (providerFetchTracker.ts): responses opened during a
//   provider call, cancelled if still open a while after the call ended.
// - providerCalls (network/attemptStatus.ts, 0.9.4): which provider call a
//   fetch belongs to, so the status the plugin's own request got is seen by
//   the model request it served (model rotation: 429 → next model).
//   Overlapping calls of one plugin are never guessed at.
import type { PluginCallScopes } from 'src/ts/network/attemptStatus'
import type { ProviderFetchTracker } from './providerFetchTracker'

export type ProviderResult = { success: boolean, content: string | ReadableStream<string>, noRetry?: boolean }
export type ProviderFunc<A> = (arg: A, abortSignal?: AbortSignal) => Promise<ProviderResult>

/**
 * The provider the app calls: runs the plugin's `func` as one provider call.
 * The call's scope (for fetch statuses) ends when `func` answers, throws or
 * the request is aborted; a reply stream's later reads are not new requests.
 */
export function wireProviderCall<A>(
    func: ProviderFunc<A>,
    providerFetches: ProviderFetchTracker,
    providerCalls: PluginCallScopes,
): (arg: A, abortSignal?: AbortSignal) => Promise<ProviderResult> {
    return async (arg, abortSignal) => {
        const call = providerFetches.begin()
        const endScope = providerCalls.begin(abortSignal)
        const onAbort = () => { call.end(); endScope() }
        abortSignal?.addEventListener('abort', onAbort, { once: true })
        try {
            const result = await func(arg, abortSignal)
            endScope()
            if (result && result.content instanceof ReadableStream) {
                return { ...result, content: call.wrapContent(result.content) }
            }
            abortSignal?.removeEventListener('abort', onAbort)
            call.end()
            return result
        } catch (err) {
            abortSignal?.removeEventListener('abort', onAbort)
            endScope()
            call.end()
            throw err
        }
    }
}

/**
 * A plugin fetch (nativeFetch / risuFetch): the provider call it belongs to
 * is taken when it starts; its response status is noted for that call.
 */
export function noteFetchStatus<T extends { status?: number } | null | undefined>(
    providerCalls: PluginCallScopes,
    start: () => Promise<T>,
): Promise<T> {
    const note = providerCalls.fetchStarted()
    return start().then((res) => { note(res?.status); return res })
}
