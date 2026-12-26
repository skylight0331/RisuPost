// 0.8.0 W5: card / module containers unpacked and packed by the local server
// (server/rust/crates/server/src/routes/containers.rs). The page keeps every
// meaning step (card conversion, image re-encoding); the server streams the
// zip / PNG chunks / rpack and stores assets, so a large file never sits in
// the page's memory.
//
// Old path: whenever the server path is unavailable (older server, a browser
// on another server, `RISUPOST_CONTAINERS=0`, an error) the callers run their
// own code exactly as before. Force it with
//   localStorage.setItem('risupost.containers', 'legacy')   (reload)
// or `globalThis.__risupostContainersLegacy = true`.
import { forageStorage } from '../globalApi.svelte'
import { isUserActive } from '../storage/nodeStorage'
import { alertStore } from '../alert'

export const CONTAINER_LEGACY_KEY = 'risupost.containers'

/** What took which path (tests and diagnostics read globalThis.__risupostContainers). */
export const containerStats = { imports: 0, exports: 0, fallbacks: 0, lastFallback: '' }
;(globalThis as any).__risupostContainers = containerStats

export function containerLegacyForced(): boolean {
    if ((globalThis as any).__risupostContainersLegacy === true) return true
    try {
        return globalThis.localStorage?.getItem(CONTAINER_LEGACY_KEY) === 'legacy'
    } catch {
        return false
    }
}

/** A server-path step failed in a way the old path can redo from the start. */
export class ContainerServerError extends Error {
    constructor(message: string, public status = 0) {
        super(message)
        this.name = 'ContainerServerError'
    }
}

/**
 * A server-side container import failed for a reason the page path cannot fix
 * (session revoked 423, disk full 507, storage/IO error 500, auth error).
 * Surfacing this immediately avoids silently falling back to CharXImporter and
 * hammering hundreds of doomed /api/write requests.
 */
export class ContainerImportFatalError extends Error {
    constructor(message: string, public status: number, public code = '') {
        super(message)
        this.name = 'ContainerImportFatalError'
    }
}

export function noteContainerFallback(what: string, reason: unknown) {
    containerStats.fallbacks += 1
    containerStats.lastFallback = `${what}: ${reason instanceof Error ? reason.message : String(reason)}`.slice(0, 300)
    console.warn('[containers] using the page path for', containerStats.lastFallback)
}

async function headers(extra: Record<string, string> = {}, forceRefresh = false): Promise<Headers> {
    const h = new Headers(extra)
    h.set('risu-auth', await forageStorage.createAuth(forceRefresh))
    h.set('x-session-id', await forageStorage.getSessionId())
    // same rule as NodeStorage.authFetchOnce: a page the user is using may take the write lock over
    if (isUserActive()) h.set('x-user-active', '1')
    return h
}

async function authed(url: string, init: RequestInit = {}, extra: Record<string, string> = {}): Promise<Response> {
    let res = await fetch(url, { ...init, headers: await headers(extra, false) })
    if (res.status === 401 || res.status === 400) {
        // an expired token: forceRefresh obtains a fresh JWT; try once more
        let retry = false
        try { retry = ['No auth header', 'Invalid Signature', 'Token Expired'].includes((await res.clone().json())?.error) } catch { /* not JSON */ }
        if (retry) res = await fetch(url, { ...init, headers: await headers(extra, true) })
    }
    return res
}

let capsPromise: Promise<boolean> | null = null

async function probe(): Promise<boolean | null> {
    try {
        const res = await authed('/api/containers/capabilities', { method: 'GET' })
        if (res.status === 404 || res.status === 405) return false
        if (!res.ok) return null
        if (!(res.headers.get('content-type') ?? '').includes('json')) return false
        const j = await res.json()
        return j?.version === 1
    } catch {
        return null
    }
}

/** True when this server unpacks / packs containers (cached once answered). */
export async function serverContainersAvailable(): Promise<boolean> {
    if (containerLegacyForced()) return false
    // the RisuPost server injects __NODE__ = true into index.html
    if ((globalThis as any).__NODE__ !== true) return false
    if (!capsPromise) {
        capsPromise = probe().then((v) => {
            if (v === null) capsPromise = null // not answered: ask again next time
            return v === true
        })
    }
    return capsPromise
}

const b64 = (s: string | null | undefined) => (s == null ? null : new Uint8Array(Buffer.from(s, 'base64')))

export type ServerModulePart =
    | { raw: Uint8Array }
    | { main: Uint8Array, typeOk: boolean, assets: (string | null)[] }

export type ServerImport =
    | { kind: 'charx', card: Uint8Array | null, module: ServerModulePart | null, assets: Record<string, string> }
    | { kind: 'png', chara: Uint8Array | null, ccv3: Uint8Array | null, image: Uint8Array, assets: Record<string, string> }
    | { kind: 'risum', main: Uint8Array, typeOk: boolean, assets: (string | null)[] }

function modulePart(m: any): ServerModulePart | null {
    if (!m) return null
    if (m.raw != null) return { raw: b64(m.raw)! }
    return { main: b64(m.main)!, typeOk: !!m.typeOk, assets: m.assets ?? [] }
}

/**
 * Sends the file to the server to unpack. `null` = use the page's own code
 * (no server path, or the server handed the file back as unusual).
 * A file over a server limit also goes back to the page path (it worked there before).
 */
export async function serverImport(kind: 'charx' | 'png' | 'risum', data: Blob | Uint8Array, mode: 'stream' | 'buffer' = 'stream'): Promise<ServerImport | null> {
    if (!(await serverContainersAvailable())) return null
    let res: { status: number, body: any }
    try {
        const url = `/api/containers/import?kind=${kind}&mode=${mode}`
        res = await uploadForImport(url, data, false)
        if (res.status === 401 || res.status === 400) {
            if (['No auth header', 'Invalid Signature', 'Token Expired'].includes(res.body?.error)) res = await uploadForImport(url, data, true)
        }
    } catch (e) {
        noteContainerFallback(`import ${kind}`, e)
        return null
    }
    const j = res.body
    if (res.status === 423) {
        const code = typeof j?.code === 'string' ? j.code : null
        if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('risu-session-deactivated', { detail: { code } }))
        }
        const detail = typeof j?.error === 'string' ? j.error : 'Session deactivated'
        throw new ContainerImportFatalError(`Server import blocked (HTTP 423): ${detail}`, 423, code ?? 'LOCKED')
    }
    if (res.status === 507) {
        const detail = typeof j?.error === 'string' ? j.error : 'Not enough free disk space'
        throw new ContainerImportFatalError(`Disk full (HTTP 507): ${detail}`, 507, typeof j?.code === 'string' ? j.code : 'DISK')
    }
    if (res.status === 409 && j?.code === 'NEW_STORAGE_FORMAT') {
        const detail = typeof j?.error === 'string' ? j.error : 'Storage format requires a newer app version'
        throw new ContainerImportFatalError(detail, 409, 'NEW_STORAGE_FORMAT')
    }
    if (res.status === 401 || res.status === 403) {
        const detail = typeof j?.error === 'string' ? j.error : `HTTP ${res.status}`
        throw new ContainerImportFatalError(`Import authentication failed (HTTP ${res.status}): ${detail}`, res.status, typeof j?.code === 'string' ? j.code : 'AUTH')
    }
    if (res.status >= 500 && !j?.fallback) {
        const code = typeof j?.code === 'string' ? j.code : 'SERVER_ERROR'
        const detail = typeof j?.error === 'string' ? j.error : `HTTP ${res.status}`
        throw new ContainerImportFatalError(`Server import failed (HTTP ${res.status} ${code}): ${detail}`, res.status, code)
    }
    // Genuine fallback (422 {fallback: true}, 404/405 unsupported route, cut NDJSON stream):
    // the page's own code runs on the original file, as before 0.8.0.
    if (res.status !== 200 || !j?.ok) {
        noteContainerFallback(`import ${kind}`, j?.reason ?? j?.error ?? `HTTP ${res.status}`)
        return null
    }
    containerStats.imports += 1
    if (j.kind === 'charx') return { kind: 'charx', card: b64(j.card), module: modulePart(j.module), assets: j.assets ?? {} }
    if (j.kind === 'png') return { kind: 'png', chara: b64(j.chara), ccv3: b64(j.ccv3), image: b64(j.image) ?? new Uint8Array(0), assets: j.assets ?? {} }
    if (j.kind === 'risum') return { kind: 'risum', main: b64(j.main)!, typeOk: !!j.typeOk, assets: j.assets ?? [] }
    noteContainerFallback(`import ${kind}`, 'unexpected answer')
    return null
}

/**
 * POST the file with upload progress in the usual loading notice; the server
 * answers NDJSON (heartbeat lines while it unpacks, then {type:'result', status, body}).
 */
async function uploadForImport(url: string, data: Blob | Uint8Array, forceRefresh = false): Promise<{ status: number, body: any }> {
    const h = await headers({ 'content-type': 'application/x-risupost-container', accept: 'application/x-ndjson' }, forceRefresh)
    const total = data instanceof Uint8Array ? data.byteLength : data.size
    return await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('POST', url)
        h.forEach((v, k) => xhr.setRequestHeader(k, v))
        let last = 0
        xhr.upload.onprogress = (e) => {
            const now = Date.now()
            if (now - last < 200) return
            last = now
            const sent = e.lengthComputable ? e.loaded / e.total : e.loaded / Math.max(total, 1)
            alertStore.set({ type: 'progress', msg: 'Loading... (Reading)', submsg: (Math.min(sent, 1) * 100).toFixed(2) })
        }
        xhr.upload.onload = () => { alertStore.set({ type: 'wait', msg: 'Loading... (Saving Assets)' }) }
        xhr.onerror = () => reject(new TypeError('container upload failed'))
        xhr.onabort = () => reject(new TypeError('container upload aborted'))
        xhr.onload = () => {
            const text = xhr.responseText ?? ''
            if ((xhr.getResponseHeader('content-type') ?? '').includes('ndjson')) {
                const lines = text.split('\n').filter((l) => l.trim())
                for (let i = lines.length - 1; i >= 0; i--) {
                    try {
                        const o = JSON.parse(lines[i])
                        if (o?.type === 'result') return resolve({ status: Number(o.status) || 0, body: o.body })
                    } catch { /* cut line */ }
                }
                return resolve({ status: 0, body: null }) // the answer never came
            }
            let body: any = null
            try { body = JSON.parse(text) } catch { /* not JSON */ }
            resolve({ status: xhr.status, body })
        }
        xhr.send(data as XMLHttpRequestBodyInit)
    })
}

export type AssetInfo = { exists: boolean, size: number, type: string }

/** Size and getImageType() of stored assets, without loading them into the page. */
export async function serverAssetInfo(keys: string[]): Promise<Map<string, AssetInfo>> {
    const out = new Map<string, AssetInfo>()
    const want = [...new Set(keys.filter((k) => typeof k === 'string' && k.startsWith('assets/')))]
    if (want.length === 0) return out
    const res = await authed('/api/containers/asset-info', { method: 'POST', body: JSON.stringify({ keys: want }) }, { 'content-type': 'application/json' })
    if (!res.ok) throw new ContainerServerError(`asset-info HTTP ${res.status}`, res.status)
    const j = await res.json()
    for (const it of j.items ?? []) out.set(it.key, { exists: !!it.exists, size: Number(it.size) || 0, type: String(it.type) })
    return out
}

/**
 * True when `compressImage(bytes)` would hand the bytes back unchanged, so the
 * server can copy the stored asset itself (media/compressImage.ts).
 */
export function compressionPassesThrough(info: AssetInfo | undefined, imageCompression: boolean): boolean {
    if (!info || !info.exists || info.size <= 0) return false
    return !imageCompression || info.type === 'Unknown' || info.type === 'WEBP' || info.type === 'AVIF'
}

type PartData = Uint8Array | { asset: string }

/** One file the server assembles (zip / png / risum) and then hands out by URL. */
export class ContainerExport {
    #done = false
    private constructor(public id: string, public fileName: string) {}

    static async start(kind: 'zip' | 'png' | 'risum', fileName: string): Promise<ContainerExport> {
        let res: Response
        try {
            res = await authed('/api/containers/export/start', { method: 'POST', body: JSON.stringify({ kind, name: fileName }) }, { 'content-type': 'application/json' })
        } catch (e) {
            throw new ContainerServerError(String(e))
        }
        const j = await res.json().catch(() => null)
        if (!res.ok || !j?.id) throw new ContainerServerError(j?.error ?? `export start HTTP ${res.status}`, res.status)
        return new ContainerExport(j.id, fileName)
    }

    async part(op: string, data: PartData, name?: string, extra: Record<string, string> = {}): Promise<void> {
        const q = new URLSearchParams({ op, ...extra })
        if (name !== undefined) q.set('name', name)
        let body: BodyInit | undefined
        if (data instanceof Uint8Array) {
            body = data as BodyInit
        } else {
            q.set('src', 'asset')
            q.set('asset', data.asset)
        }
        let res: Response
        try {
            res = await authed(`/api/containers/export/${this.id}/part?${q}`, { method: 'POST', body }, { 'content-type': 'application/x-risupost-container' })
        } catch (e) {
            throw new ContainerServerError(String(e))
        }
        if (!res.ok) {
            const j = await res.json().catch(() => null)
            throw new ContainerServerError(j?.error ?? `export part HTTP ${res.status}`, res.status)
        }
    }

    async finish(): Promise<{ size: number, url: string }> {
        const res = await authed(`/api/containers/export/${this.id}/finish`, { method: 'POST' }).catch((e) => { throw new ContainerServerError(String(e)) })
        const j = await res.json().catch(() => null)
        if (!res.ok || !j?.url) throw new ContainerServerError(j?.error ?? `export finish HTTP ${res.status}`, res.status)
        this.#done = true
        return { size: j.size, url: j.url }
    }

    async abort(): Promise<void> {
        if (this.#done) return
        this.#done = true
        try { await authed(`/api/containers/export/${this.id}`, { method: 'DELETE' }) } catch { /* best effort */ }
    }

    /**
     * Without `writer`: a download of the server URL (the browser's download
     * manager, Android's server-URL download, WebView2), like the backup export.
     * With `writer` (VirtualWriter / LocalWriter): the bytes are streamed into it.
     */
    async deliver(url: string, writer?: { write(d: Uint8Array): unknown, close(): unknown }): Promise<void> {
        const full = `${url}?name=${encodeURIComponent(this.fileName)}`
        if (writer) {
            const res = await authed(full, { method: 'GET' }).catch((e) => { throw new ContainerServerError(String(e)) })
            if (!res.ok || !res.body) throw new ContainerServerError(`export download HTTP ${res.status}`, res.status)
            const reader = res.body.getReader()
            let wrote = 0
            try {
                for (;;) {
                    const { done, value } = await reader.read()
                    if (done) break
                    if (value) { await writer.write(value); wrote += value.length }
                }
            } catch (e) {
                // part of the file is already in the caller's writer: do not redo it on the page path
                if (wrote > 0) throw new Error(`export download interrupted: ${e instanceof Error ? e.message : String(e)}`)
                throw new ContainerServerError(String(e))
            }
            await writer.close()
            containerStats.exports += 1
            return
        }
        // the GET authenticates with the session cookie: refresh it first
        const s = await fetch('/api/session', { method: 'POST', headers: { 'risu-auth': await forageStorage.createAuth() } })
        if (!s.ok) throw new ContainerServerError(`session refresh failed: ${s.status}`, s.status)
        const a = document.createElement('a')
        a.href = full
        a.download = this.fileName
        a.style.display = 'none'
        document.body.appendChild(a)
        a.click()
        a.remove()
        containerStats.exports += 1
    }
}

/** `PngChunk.streamWriter` with the assembly on the server. */
export class ServerPngWriter {
    constructor(private img: Uint8Array, public session: ContainerExport) {}
    async init() { await this.session.part('base', this.img) }
    /** write(key, value) with the value as given (StreamChunkWriter.write). */
    async write(key: string, val: string | Uint8Array) { await this.session.part('text', Buffer.from(val), key, { enc: 'raw' }) }
    /** write(key, base64(bytes)) */
    async writeBase64(key: string, bytes: Uint8Array) { await this.session.part('text', bytes, key) }
    /** write(key, base64(stored asset)) */
    async writeAssetBase64(key: string, asset: string) { await this.session.part('text', { asset }, key) }
    async end() { return await this.session.finish() }
}
