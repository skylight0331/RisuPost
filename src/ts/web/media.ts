// Local media must never be requested as /api/asset/... from a static
// host. Object URLs avoid holding both the binary and large base64 strings.
type Media = { url: string, type: string, size: number, width?: number, height?: number }
const cache = new Map<string, Media>()
const pending = new Map<string, Promise<Media | null>>()
let used = 0
let timer: ReturnType<typeof setTimeout>
const cap = 64 * 1024 * 1024
const types: Record<string, string> = {
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', avif: 'image/avif', webp: 'image/webp',
    mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg',
    flac: 'audio/flac', m4a: 'audio/mp4', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf',
}
function trim(aggressive = false) {
    timer = undefined
    if (!aggressive && cache.size <= 200 && used <= cap) return
    // Never invalidate an on-screen image, playing media or background.
    const active = new Set<string>()
    for (const node of document.querySelectorAll('[src^="blob:"], [poster^="blob:"], [style*="blob:"]')) {
        active.add(node.getAttribute('src'))
        active.add(node.getAttribute('poster'))
        for (const hit of (node.getAttribute('style') ?? '').matchAll(/blob:[^'"\s)]+/g)) active.add(hit[0])
    }
    for (const [id, item] of cache) {
        if (active.has(item.url)) continue
        forgetMedia(id)
        if (!aggressive && cache.size <= 160 && used <= cap * 0.8) break
    }
    if (!aggressive && (cache.size > 200 || used > cap)) timer = setTimeout(() => trim(false), 15000)
}
if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && cache.size > 0) trim(true)
    })
}
if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
        if (cache.size > 0) trim(true)
    })
}
export function forgetMedia(id: string) {
    pending.delete(id)
    const old = cache.get(id)
    if (old) {
        cache.delete(id)
        used -= old.size
        URL.revokeObjectURL(old.url)
    }
}
function cached(id: string, load: () => Promise<{ blob: Blob, type: string, width?: number, height?: number } | null>) {
    const current = cache.get(id)
    if (current) {
        cache.delete(id)
        cache.set(id, current)
        return Promise.resolve(current)
    }
    if (pending.has(id)) return pending.get(id)!
    const request = load().then(result => {
        if (!result || pending.get(id) !== request) return null
        const { blob, type, width, height } = result
        const item = { url: URL.createObjectURL(blob), type, size: blob.size, width, height }
        used += item.size
        cache.set(id, item)
        if (!timer && (cache.size > 200 || used > cap)) timer = setTimeout(trim, 3000)
        return item
    }).finally(() => { if (pending.get(id) === request) pending.delete(id) })
    pending.set(id, request)
    return request
}
export async function mediaUrl(key: string, load: () => Promise<Uint8Array>) {
    const item = await cached(key, async () => {
        const bytes = await load()
        if (!bytes) return null
        const ext = key.split('.').at(-1)?.toLowerCase()
        const type = types[ext] || 'application/octet-stream'
        return { blob: new Blob([new Uint8Array(bytes)], { type }), type }
    })
    return item?.url ?? ''
}
export function inlayUrl(id: string) {
    return cached('inlay/' + id, async () => {
        const { getInlayAssetBlob } = await import('../process/files/inlays')
        const asset = await getInlayAssetBlob(id)
        if (!asset?.data || !['image','video','audio'].includes(asset.type)) return null
        const { data, width, height, type } = asset
        const mime = types[asset.ext?.toLowerCase()] || (/^(image|audio|video)\/(?:png|jpe?g|gif|webp|avif|mp4|mpeg|ogg|wav|flac|webm)$/i.test(data.type) ? data.type : 'application/octet-stream')
        return { blob: data.slice(0, data.size, mime), type, width, height }
    })
}

// A gallery page can list thousands of items. Resolve only near the viewport.
export function loadThumbnail(node: HTMLImageElement, id: string) {
    let stopped = false
    const observer = new IntersectionObserver(entries => {
        if (stopped || !entries.some(e => e.isIntersecting)) return
        observer.disconnect()
        void inlayUrl(id).then(asset => {
            if (asset && !stopped) node.src = asset.url
        }).catch(() => {})
    }, { rootMargin: '260px 0px' })
    observer.observe(node)
    return { destroy() { stopped = true; observer.disconnect() } }
}
