import type { requestDataResponse } from '../process/request/request'
import { beginActivity, type ActivityInfo, type ModelActivity } from './modelActivity'

// One consumer, no tee(), read-ahead or retained body. A response doesn't
// finish when its headers arrive. Reader errors and cancellation are part
// of the same request, including when the UI aborts a pending read.
export function observeStream<T>(
    body: ReadableStream<T>,
    card: ModelActivity,
    count: (chunk: T) => void
): ReadableStream<T> {
    const reader = body.getReader()
    let finished = false
    let output: ReadableStreamDefaultController<T>
    function finish(state: Parameters<ModelActivity['end']>[0]) {
        if (finished) return
        finished = true
        card.signal.removeEventListener('abort', onAbort)
        card.end(state)
    }
    function cancel(reason: unknown) {
        finish('aborted')
        return reader.cancel(reason).finally(() => reader.releaseLock())
    }
    function onAbort() {
        if (finished) return
        const reason = card.signal.reason ?? new DOMException('Cancelled', 'AbortError')
        output.error(reason)
        void cancel(reason).catch(() => {})
    }
    return new ReadableStream<T>(
        {
            start(controller) {
                output = controller
                if (card.signal.aborted) onAbort()
                else card.signal.addEventListener('abort', onAbort, { once: true })
            },
            async pull(controller) {
                try {
                    const chunk = await reader.read()
                    if (finished) return
                    if (chunk.done) {
                        finish('done')
                        reader.releaseLock()
                        controller.close()
                        return
                    }
                    count(chunk.value)
                    controller.enqueue(chunk.value)
                } catch (error) {
                    if (finished) return
                    finish('failed')
                    reader.releaseLock()
                    controller.error(error)
                }
            },
            cancel
        },
        { highWaterMark: 0 }
    )
}

export async function observeModel(
    info: ActivityInfo | undefined,
    signal: AbortSignal | null,
    run: (signal: AbortSignal, card?: ModelActivity) => Promise<requestDataResponse>
): Promise<requestDataResponse> {
    const card = info && beginActivity(info, signal)
    if (!card) return run(signal)
    try {
        const response = await run(card.signal, card)
        if (response.type === 'streaming') {
            return {
                ...response,
                result: observeStream(response.result, card, (chunk) => {
                    const first = chunk && Object.keys(chunk).find((key) => !key.startsWith('__'))
                    if (first) card.text(chunk[first])
                })
            }
        }
        if (response.type === 'success') card.text(response.result)
        if (response.type === 'multiline') {
            for (const [, text] of response.result) card.bytes(text?.length)
        }
        card.end(response.type === 'fail' ? 'failed' : 'done')
        // A provider which ignored cancellation must not install a late
        // result. Never turn an executed tool into a retryable request.
        if (card.signal.aborted && !(response.type === 'success' && response.toolExecuted))
            return { type: 'fail', noRetry: true, result: 'Aborted' }
        return response
    } catch (error) {
        card.end('failed')
        throw error
    }
}
