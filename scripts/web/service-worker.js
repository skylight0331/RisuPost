// build.mjs supplies version, files (exact build SHA-256s), and core.
// This worker has no access path for user files, API keys or generated content.
const base = new URL(self.registration.scope)
const prefix = 'risupost-public:' + base.pathname + ':'
const current = prefix + version
const addresses = new Map(Object.keys(files).map(file => [new URL(file, base).href, file]))

async function checked(response, name) {
    if (!response.ok || response.redirected || response.type === 'opaque' || response.status !== 200) throw Error('Download failed')
    const data = await response.clone().arrayBuffer()
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
    const hash = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')
    if (hash !== files[name]) throw Error('Build changed')
    return response
}

async function cacheFile(cache, name, previous = []) {
    const url = new URL(name, base).href
    const hit = await cache.match(url)
    if (hit) return hit
    // A previous version can share unchanged chunks even on a slow network.
    for (const old of previous) {
        const candidate = await old.match(url)
        if (!candidate) continue
        try {
            const response = await checked(candidate, name)
            await cache.put(url, response.clone())
            return response
        } catch { /* changed between builds */ }
    }
    const resource = await fetch(url, { mode: 'same-origin', credentials: 'omit', cache: 'no-cache', redirect: 'error' })
    const verified = await checked(resource, name)
    await cache.put(url, verified.clone())
    return verified
}

async function readPack() {
    if (typeof DecompressionStream === 'undefined') return null
    const res = await fetch(new URL(pack.name, base), { mode: 'same-origin', credentials: 'omit', redirect: 'error' })
    // Name, contents and frame boundaries are from the installed worker.
    // Verify before inflating. Individual files remain a compatible fallback.
    await checked(res, pack.name)
    const bytes = new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
    const frames = new Map()
    let at = 0
    for (const [file, size] of Object.entries(pack.lengths)) {
        frames.set(file, bytes.subarray(at, at + size))
        at += size
    }
    return at === bytes.length ? frames : null
}

// Carry forward optional tools the user already loaded (including the
// offline inference runtime). Only copy exact, verified build entries.
// Never fetch a large tool as a side effect of a shell update.
async function keepOptional(cache, previous) {
    if (!previous.length) return
    const pending = new Set(Object.keys(files))
    for (const name of core) pending.delete(name)
    pending.delete(pack.name)
    for (const old of previous) {
        for (const request of await old.keys()) {
            const name = addresses.get(request.url)
            if (!name || !pending.has(name)) continue
            try {
                const response = await old.match(request)
                if (!response) continue
                await cache.put(request.url, await checked(response, name))
                pending.delete(name)
            } catch { /* A missing optional file can be requested on next use. */ }
        }
    }
}

async function installShell() {
    const previous = await Promise.all((await caches.keys()).filter(n => n.startsWith(prefix) && n !== current).map(k => caches.open(k)))
    const cache = await caches.open(current)
    const clients = await self.clients.matchAll({ includeUncontrolled: true, type: 'window' })
    const frames = previous.length || (await cache.keys()).length > core.length / 2
        ? null : await readPack().catch(() => null)
    let next = 0, done = 0
    const fill = async () => {
        while (next < core.length) {
            const file = core[next++]
            const frame = frames?.get(file)
            if (frame) {
                const type = file.endsWith('.css') ? 'text/css' : file.endsWith('.woff2') ? 'font/woff2' : 'text/javascript'
                const response = new Response(frame, { headers: { 'content-type': type } })
                await cache.put(new URL(file, base).href, response)
            } else await cacheFile(cache, file, previous)
            if (++done % 12 === 0 || done === core.length) {
                for (const client of clients) if (client.url.startsWith(base.href)) client.postMessage({ type: 'offline-progress', done, total: core.length })
            }
        }
    }
    await Promise.all(Array.from({ length: 6 }, fill))
    await keepOptional(cache, previous).catch(() => {})
}

self.addEventListener('install', event => event.waitUntil(installShell()))
self.addEventListener('activate', event => {
    event.waitUntil((async () => {
        for (const name of await caches.keys()) if (name.startsWith(prefix) && name !== current) await caches.delete(name)
        await self.clients.claim()
    })())
})
self.addEventListener('message', event => {
    if (!event.source?.url?.startsWith(base.href)) return
    if (event.data?.type === 'apply-update') event.waitUntil(self.skipWaiting())
    if (event.data?.type === 'offline-check') event.waitUntil((async () => {
        const cache = await caches.open(current)
        const existing = new Set((await cache.keys()).map(r => r.url))
        const missing = core.filter(name => !existing.has(new URL(name, base).href))
        if (missing.length) await installShell().catch(() => {})
        const now = missing.length ? new Set((await cache.keys()).map(r => r.url)) : existing
        event.source.postMessage({ type: 'offline-check', version, ready: core.every(name => now.has(new URL(name, base).href)) })
    })())
})

self.addEventListener('fetch', event => {
    const request = event.request
    if (request.method !== 'GET' || request.headers.has('range') || request.headers.has('authorization')) return
    const url = new URL(request.url)
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) return
    // A share/import link may have a query. Its URL and parameters never
    // become cache keys. All lookups use the versioned build allowlist.
    const name = request.mode === 'navigate' && (url.pathname === base.pathname || url.pathname === base.pathname + 'index.html')
        ? 'index.html' : addresses.get(url.href)
    if (!name) return
    event.respondWith((async () => {
        const cache = await caches.open(current)
        const hit = await cache.match(new URL(name, base).href)
        if (hit) return hit
        try { return await cacheFile(cache, name) }
        catch { return fetch(request) }
    })())
})

self.addEventListener('push', event => {
    let payload = { title: 'RisuPost', body: '새 답변이 도착했습니다.', url: base.href, tag: 'risupost-reply' }
    if (event.data) {
        try {
            const parsed = event.data.json()
            if (parsed && typeof parsed === 'object') payload = { ...payload, ...parsed }
        } catch {
            const text = event.data.text()
            if (text) payload.body = text
        }
    }
    event.waitUntil(self.registration.showNotification(payload.title || 'RisuPost', {
        body: payload.body || '',
        tag: payload.tag || 'risupost-reply',
        renotify: true,
        data: { url: payload.url || base.href },
    }))
})

self.addEventListener('notificationclick', event => {
    event.notification.close()
    const targetUrl = event.notification.data?.url || base.href
    event.waitUntil((async () => {
        const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
        for (const client of list) {
            if (client.url.startsWith(base.href) && 'focus' in client) {
                await client.focus()
                return
            }
        }
        if (self.clients.openWindow) await self.clients.openWindow(targetUrl)
    })())
})
