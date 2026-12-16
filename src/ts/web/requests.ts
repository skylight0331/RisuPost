import { webBase, webError } from './standalone'

/**
 * A Pages host only serves public build artifacts. Keep the native APIs
 * (logs, sessions, account status, backups and proxies) off its network
 * even when a legacy component tries one. Static paths in old cards and
 * tokenizer loaders may still be relative to the origin root.
 */
export function installBrowserFetch() {
    const nativeFetch = globalThis.fetch.bind(globalThis)
    const base = new URL(webBase, location.origin)
    const unavailable = () => Promise.resolve(Response.json({ error: webError() }, { status: 404 }))
    globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        const request = input instanceof Request ? input : null
        const url = new URL(request ? request.url : String(input), document.baseURI)
        if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return nativeFetch(input, init)
        const method = (init?.method || request?.method || 'GET').toUpperCase()
        const path = url.pathname.startsWith(base.pathname) ? url.pathname.slice(base.pathname.length) : url.pathname.slice(1)
        if ((method !== 'GET' && method !== 'HEAD') || /^(?:api|sw|proxy2?|hubproxy|proxy3|request-proxy)(?:\/|$)/i.test(path)) return unavailable()
        if (!url.pathname.startsWith(base.pathname)) {
            if (!/^(?:(?:assets|icon|lua|sample|token|welcome)\/|[\w.-]+\.(?:webp|avif|png|svg|txt|7z|wasm|json)$)/i.test(path)) return unavailable()
            url.pathname = base.pathname + path
        }
        const headers = new Headers(init?.headers ?? request?.headers)
        if (['authorization', 'risu-auth', 'risu-url', 'x-api-key', 'x-goog-api-key', 'file-path'].some(name => headers.has(name))) return unavailable()
        return nativeFetch(request ? new Request(url, request) : url, init)
    }
}
