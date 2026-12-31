import type { fetchNative } from '../network/fetchNative'
import type { globalFetch } from '../network/globalFetch'
import { beginActivity, type ModelActivity } from './modelActivity'
import { observeStream } from './observeModel'
import { UpstreamReplyReader } from './upstreamReply'

type Native = Parameters<typeof fetchNative>[1]
type Legacy = Parameters<typeof globalFetch>[1]
type PluginRequest = Native | Legacy
export interface PluginOrigin {
    name?: string
    serving: () => boolean
    prepare?: (response: Response) => Response
}

// The common HTTP APIs carry file downloads, telemetry and storage operations
// too. Recognize inference endpoints, plus custom endpoints with a model body.
// Never use the address, headers, model key or prompt as display strings.
export function isPluginModel(url: string, options: PluginRequest): boolean {
    if (!options || (options.method ?? 'POST').toUpperCase() !== 'POST') return false
    if (options.logCategory && options.logCategory !== 'other') return true
    let path = ''
    try {
        path = new URL(url, 'https://localhost').pathname.replace(/\/+$/, '')
    } catch {
        return false
    }
    if (
        /(?:\/(?:chat\/)?completions|\/(?:messages|responses|embeddings|complete|rerank|predict)|\/api\/(?:v\d+\/)?(?:chat|embeddings|generate|embed)|\/(?:audio\/(?:speech|transcriptions)|ai\/generate(?:-image(?:-stream)?)?|images\/(?:edits|generations)|sdapi\/v1\/(?:txt2img|img2img))|:(?:generateContent|streamGenerateContent|embedContent|predict|rawPredict|streamRawPredict))$/i.test(
            path
        )
    )
        return true
    let data = options.body
    if (typeof data === 'string') {
        // Bound work on unusual URLs. No JSON.parse of large uploads.
        if (!/^\s*\{/.test(data) || data.length > 512 * 1024) return false
        try {
            data = JSON.parse(data)
        } catch {
            return false
        }
    }
    if (
        !data ||
        typeof data !== 'object' ||
        Array.isArray(data) ||
        data instanceof ArrayBuffer ||
        ArrayBuffer.isView(data)
    )
        return false
    return (
        (typeof data.model === 'string' || data.max_tokens !== undefined || data.generationConfig !== undefined) &&
        (Array.isArray(data.messages) ||
            Array.isArray(data.contents) ||
            typeof data.prompt === 'string' ||
            typeof data.input === 'string' ||
            Array.isArray(data.input))
    )
}

function open(origin: PluginOrigin, url: string, arg: PluginRequest, signal?: AbortSignal) {
    try {
        if (!origin.serving() && isPluginModel(url, arg))
            return beginActivity({ kind: 'plugin', source: origin.name }, signal)
    } catch {
        /* Unexpected plugin arguments must not interfere with fetch. */
    }
}

function wrapResponse(res: Response, card: ModelActivity) {
    if (!res?.ok || !res.body || res.body.locked || res.bodyUsed) {
        card.end(res?.ok ? 'done' : 'failed')
        return res
    }
    const type = res.headers.get('content-type') ?? ''
    const upstream = /(?:text\/event-stream|application\/(?:[a-z0-9.+-]*json|x-ndjson))/i.test(type)
        ? new UpstreamReplyReader()
        : undefined
    const body = observeStream(res.body, card, (bytes) => {
        card.bytes(bytes.byteLength)
        if (upstream?.active) {
            upstream.feed(bytes)
            if (upstream.known) card.stats(upstream.counts())
        }
    })
    const observed = new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers })
    for (const field of ['url', 'redirected', 'type'] as const) {
        if (observed[field] !== res[field]) Object.defineProperty(observed, field, { value: res[field] })
    }
    return observed
}

export async function pluginNative(
    origin: PluginOrigin,
    url: string,
    arg: Native,
    fetcher: typeof fetchNative
): Promise<Response> {
    const card = open(origin, url, arg, arg?.signal)
    try {
        const original = await fetcher(url, card ? { ...arg, signal: card.signal } : arg)
        const res = origin.prepare ? origin.prepare(original) : original
        if (!card) return res
        return wrapResponse(res, card)
    } catch (error) {
        card?.end('failed')
        throw error
    }
}

export async function pluginLegacy(origin: PluginOrigin, url: string, arg: Legacy, fetcher: typeof globalFetch) {
    const card = open(origin, url, arg, arg?.abortSignal)
    if (!card) return fetcher(url, arg)
    try {
        const res = await fetcher(url, { ...arg, abortSignal: card.signal })
        card.end(res?.ok ? 'done' : 'failed')
        return res
    } catch (error) {
        card.end('failed')
        throw error
    }
}
