import { SignatureV4 } from '@smithy/signature-v4'
import { Sha256 } from '@aws-crypto/sha256-js'
import { standaloneWeb } from 'src/ts/web/standalone'

export type CloudSyncProvider = 'webdav' | 's3'

export interface CloudSyncConfig {
    provider: CloudSyncProvider
    /** WebDAV base URL (e.g. https://cloud.example.com/remote.php/dav/files/user/RisuPost) */
    webdavUrl: string
    webdavUser: string
    webdavPassword: string
    /** S3 / Cloudflare R2 endpoint (e.g. https://<account>.r2.cloudflarestorage.com) */
    s3Endpoint: string
    s3Region: string
    s3Bucket: string
    s3Prefix: string
    s3AccessKeyId: string
    s3SecretAccessKey: string
    s3ForcePathStyle: boolean
    rememberPassphrase: boolean
    savedPassphrase?: string
}

export interface RemoteBackupItem {
    name: string
    size: number
    lastModified?: string
}

const STORAGE_KEY = 'risupost-cloud-sync-config'
const MAGIC = new Uint8Array([0x52, 0x50, 0x43, 0x53, 0x31]) // "RPCS1"
const SALT_LEN = 16
const IV_LEN = 12
const PBKDF2_ITERS = 600_000

export function defaultCloudSyncConfig(): CloudSyncConfig {
    return {
        provider: 'webdav',
        webdavUrl: '',
        webdavUser: '',
        webdavPassword: '',
        s3Endpoint: '',
        s3Region: 'auto',
        s3Bucket: '',
        s3Prefix: 'risupost/',
        s3AccessKeyId: '',
        s3SecretAccessKey: '',
        s3ForcePathStyle: true,
        rememberPassphrase: false,
    }
}

export function loadCloudSyncConfig(): CloudSyncConfig {
    const base = defaultCloudSyncConfig()
    try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return base
        const parsed = JSON.parse(raw)
        if (parsed && typeof parsed === 'object') {
            return { ...base, ...parsed }
        }
    } catch { /* ignore */ }
    return base
}

export function saveCloudSyncConfig(cfg: CloudSyncConfig) {
    try {
        const toSave: CloudSyncConfig = {
            ...cfg,
            savedPassphrase: cfg.rememberPassphrase ? cfg.savedPassphrase : undefined,
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave))
    } catch { /* ignore */ }
}

// ── End-to-End AES-256-GCM Encryption Envelope (RPCS1) ─────────────────────

async function deriveAesKey(passphrase: string, salt: Uint8Array, iterations = PBKDF2_ITERS): Promise<CryptoKey> {
    const enc = new TextEncoder()
    const keyMaterial = await crypto.subtle.importKey(
        'raw',
        enc.encode(passphrase),
        'PBKDF2',
        false,
        ['deriveKey'],
    )
    return crypto.subtle.deriveKey(
        { name: 'PBKDF2', salt: salt as BufferSource, iterations, hash: 'SHA-256' },
        keyMaterial,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt'],
    )
}

export async function encryptCloudPayload(
    plaintext: Uint8Array,
    passphrase: string,
    iterations = PBKDF2_ITERS,
): Promise<Uint8Array> {
    if (!passphrase || passphrase.length < 8) {
        throw new Error('암호화 비밀번호는 8자 이상이어야 합니다.')
    }
    const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN))
    const iv = crypto.getRandomValues(new Uint8Array(IV_LEN))
    const key = await deriveAesKey(passphrase, salt, iterations)
    const cipherBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        plaintext as BufferSource,
    )
    const cipher = new Uint8Array(cipherBuf)
    const out = new Uint8Array(MAGIC.length + SALT_LEN + IV_LEN + cipher.length)
    let off = 0
    out.set(MAGIC, off); off += MAGIC.length
    out.set(salt, off); off += SALT_LEN
    out.set(iv, off); off += IV_LEN
    out.set(cipher, off)
    return out
}

export async function decryptCloudPayload(
    envelope: Uint8Array,
    passphrase: string,
    iterations = PBKDF2_ITERS,
): Promise<Uint8Array> {
    const minLen = MAGIC.length + SALT_LEN + IV_LEN + 16
    if (envelope.length < minLen) {
        throw new Error('암호화된 클라우드 백업 형식이 올바르지 않습니다.')
    }
    for (let i = 0; i < MAGIC.length; i++) {
        if (envelope[i] !== MAGIC[i]) {
            throw new Error('RisuPost 클라우드 백업(RPCS1) 파일이 아닙니다.')
        }
    }
    const salt = envelope.subarray(MAGIC.length, MAGIC.length + SALT_LEN)
    const iv = envelope.subarray(MAGIC.length + SALT_LEN, MAGIC.length + SALT_LEN + IV_LEN)
    const cipher = envelope.subarray(MAGIC.length + SALT_LEN + IV_LEN)
    const key = await deriveAesKey(passphrase, salt, iterations)
    try {
        const plainBuf = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: iv as BufferSource },
            key,
            cipher as BufferSource,
        )
        return new Uint8Array(plainBuf)
    } catch {
        throw new Error('복호화에 실패했습니다. 암호화 비밀번호를 확인하세요.')
    }
}

// ── Transport: CORS-free Server Proxy on server-backed apps, direct on Web ─

interface ProxyResponse {
    ok: boolean
    status: number
    body: Uint8Array
    text(): string
}

function bytesToBase64(bytes: Uint8Array): string {
    let bin = ''
    const chunk = 0x8000
    for (let i = 0; i < bytes.length; i += chunk) {
        bin += String.fromCharCode(...bytes.subarray(i, i + chunk))
    }
    return btoa(bin)
}

/** Build the `/api/cloud-sync/proxy` RequestInit expected by `server/rust/.../web_push.rs`. */
export function buildCloudProxyInit(
    method: string,
    url: string,
    headers: Record<string, string>,
    bodyBytes: Uint8Array | undefined,
    auth: string,
): RequestInit {
    return {
        method: 'POST',
        headers: {
            'content-type': 'application/octet-stream',
            'risu-auth': auth,
            'x-cloud-url': url,
            'x-cloud-method': method,
            'x-cloud-headers': JSON.stringify(headers),
        },
        body: bodyBytes ? (bodyBytes as BodyInit) : undefined,
    }
}

async function cloudFetch(
    method: string,
    url: string,
    headers: Record<string, string>,
    body?: Uint8Array | string,
    fetchImpl: typeof fetch = globalThis.fetch,
): Promise<ProxyResponse> {
    const bodyBytes = typeof body === 'string' ? new TextEncoder().encode(body) : body
    if (!standaloneWeb && fetchImpl === globalThis.fetch) {
        const { forageStorage } = await import('src/ts/globalApi.svelte')
        const init = buildCloudProxyInit(method, url, headers, bodyBytes, '')
        const reqHeaders = new Headers(init.headers)
        reqHeaders.delete('risu-auth')
        const res = await forageStorage.authFetch('/api/cloud-sync/proxy', {
            ...init,
            headers: reqHeaders,
        }, true, false)
        const buf = new Uint8Array(await res.arrayBuffer())
        return {
            ok: res.ok,
            status: res.status,
            body: buf,
            text: () => new TextDecoder().decode(buf),
        }
    }

    const res = await fetchImpl(url, {
        method,
        headers,
        body: bodyBytes ? (bodyBytes as BodyInit) : undefined,
    })
    const buf = new Uint8Array(await res.arrayBuffer())
    return {
        ok: res.ok,
        status: res.status,
        body: buf,
        text: () => new TextDecoder().decode(buf),
    }
}

function unescapeXml(s: string): string {
    return s
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
}

function safeDecodeURIComponent(s: string): string {
    try { return decodeURIComponent(s) } catch { return s }
}

function isCloudBackupName(name: string): boolean {
    return name.endsWith('.rpcs') || name.endsWith('.risuweb')
}

// ── WebDAV ─────────────────────────────────────────────────────────────────

function joinUrl(base: string, name: string): string {
    const trimmed = base.replace(/\/+$/, '')
    const clean = name.replace(/^\/+/, '')
    return clean ? `${trimmed}/${encodeURIComponent(clean).replace(/%2F/g, '/')}` : `${trimmed}/`
}

function webdavAuthHeader(cfg: CloudSyncConfig): Record<string, string> {
    if (!cfg.webdavUser && !cfg.webdavPassword) return {}
    const bytes = new TextEncoder().encode(`${cfg.webdavUser}:${cfg.webdavPassword}`)
    return { Authorization: `Basic ${bytesToBase64(bytes)}` }
}

export function parseWebDavListXml(xml: string): RemoteBackupItem[] {
    const items: RemoteBackupItem[] = []
    const responseRe = /<(?:\w+:)?response\b[^>]*>([\s\S]*?)<\/(?:\w+:)?response>/gi
    let match: RegExpExecArray | null
    while ((match = responseRe.exec(xml)) !== null) {
        const block = match[1]
        const hrefMatch = /<(?:\w+:)?href\b[^>]*>([\s\S]*?)<\/(?:\w+:)?href>/i.exec(block)
        if (!hrefMatch) continue
        const rawHref = unescapeXml(hrefMatch[1].trim()).replace(/\/+$/, '')
        const seg = rawHref.split('/').pop() ?? ''
        const name = safeDecodeURIComponent(seg)
        if (!isCloudBackupName(name)) continue
        const sizeMatch = /<(?:\w+:)?getcontentlength\b[^>]*>(\d+)<\/(?:\w+:)?getcontentlength>/i.exec(block)
        const modMatch = /<(?:\w+:)?getlastmodified\b[^>]*>([\s\S]*?)<\/(?:\w+:)?getlastmodified>/i.exec(block)
        items.push({
            name,
            size: sizeMatch ? Number(sizeMatch[1]) : 0,
            lastModified: modMatch ? modMatch[1].trim() : undefined,
        })
    }
    return items.sort((a, b) => b.name.localeCompare(a.name))
}

// ── S3 / Cloudflare R2 (SigV4) ─────────────────────────────────────────────

function buildS3Url(cfg: CloudSyncConfig, key = '', query?: Record<string, string>): URL {
    const endpoint = cfg.s3Endpoint.trim().replace(/\/+$/, '')
    if (!endpoint) throw new Error('S3/R2 엔드포인트 URL을 입력하세요.')
    if (!cfg.s3Bucket.trim()) throw new Error('버킷 이름을 입력하세요.')
    const parsed = new URL(endpoint)
    const cleanPrefix = cfg.s3Prefix.replace(/^\/+/, '').replace(/\/+$/, '')
    const fullKey = key
        ? (cleanPrefix ? `${cleanPrefix}/${key}` : key)
        : ''
    const encodedKey = fullKey.split('/').map(encodeURIComponent).join('/')
    const basePath = parsed.pathname.replace(/\/+$/, '')
    if (cfg.s3ForcePathStyle) {
        parsed.pathname = `${basePath}/${encodeURIComponent(cfg.s3Bucket.trim())}${encodedKey ? `/${encodedKey}` : ''}`
    } else {
        parsed.hostname = `${cfg.s3Bucket.trim()}.${parsed.hostname}`
        parsed.pathname = `${basePath}${encodedKey ? `/${encodedKey}` : '/'}`
    }
    if (query) {
        for (const [k, v] of Object.entries(query)) parsed.searchParams.set(k, v)
    }
    return parsed
}

async function signS3Request(
    cfg: CloudSyncConfig,
    method: string,
    url: URL,
    body?: Uint8Array,
    extraHeaders: Record<string, string> = {},
): Promise<Record<string, string>> {
    const signer = new SignatureV4({
        service: 's3',
        region: cfg.s3Region.trim() || 'auto',
        sha256: Sha256,
        credentials: {
            accessKeyId: cfg.s3AccessKeyId.trim(),
            secretAccessKey: cfg.s3SecretAccessKey.trim(),
        },
    })
    const query: Record<string, string> = {}
    url.searchParams.forEach((v, k) => { query[k] = v })
    // Over HTTPS, use UNSIGNED-PAYLOAD so large backups don't freeze the UI thread
    // computing pure-JS SHA-256 over tens/hundreds of megabytes.
    const unsignedPayload = url.protocol === 'https:'
    const signed = await signer.sign({
        method,
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port ? Number(url.port) : undefined,
        path: url.pathname,
        query,
        headers: {
            host: url.host,
            ...(unsignedPayload ? { 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD' } : {}),
            ...extraHeaders,
        },
        body: unsignedPayload ? undefined : body,
    })
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(signed.headers)) {
        if (k.toLowerCase() === 'host') continue
        out[k] = String(v)
    }
    return out
}

export function parseS3ListXml(xml: string, prefix = ''): RemoteBackupItem[] {
    const items: RemoteBackupItem[] = []
    const cleanPrefix = prefix.replace(/^\/+/, '').replace(/\/+$/, '')
    const re = /<Contents>([\s\S]*?)<\/Contents>/gi
    let match: RegExpExecArray | null
    while ((match = re.exec(xml)) !== null) {
        const block = match[1]
        const keyMatch = /<Key>([\s\S]*?)<\/Key>/i.exec(block)
        if (!keyMatch) continue
        let name = unescapeXml(keyMatch[1].trim())
        if (cleanPrefix && name.startsWith(cleanPrefix + '/')) {
            name = name.slice(cleanPrefix.length + 1)
        }
        if (!isCloudBackupName(name)) continue
        const sizeMatch = /<Size>(\d+)<\/Size>/i.exec(block)
        const modMatch = /<LastModified>([\s\S]*?)<\/LastModified>/i.exec(block)
        items.push({
            name,
            size: sizeMatch ? Number(sizeMatch[1]) : 0,
            lastModified: modMatch ? modMatch[1].trim() : undefined,
        })
    }
    return items.sort((a, b) => b.name.localeCompare(a.name))
}

// ── Public Operations ──────────────────────────────────────────────────────

export async function listRemoteBackups(cfg: CloudSyncConfig, fetchImpl = globalThis.fetch): Promise<RemoteBackupItem[]> {
    if (cfg.provider === 'webdav') {
        if (!cfg.webdavUrl.trim()) throw new Error('WebDAV URL을 입력하세요.')
        const url = joinUrl(cfg.webdavUrl.trim(), '')
        const res = await cloudFetch(
            'PROPFIND',
            url,
            { ...webdavAuthHeader(cfg), Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
            '<?xml version="1.0" encoding="utf-8"?><propfind xmlns="DAV:"><prop><getcontentlength/><getlastmodified/></prop></propfind>',
            fetchImpl,
        )
        if (res.status === 404) return []
        if (!res.ok && res.status !== 207) {
            throw new Error(`WebDAV 목록 조회 실패 (HTTP ${res.status})`)
        }
        return parseWebDavListXml(res.text())
    }

    const cleanPrefix = cfg.s3Prefix.replace(/^\/+/, '').replace(/\/+$/, '')
    const allItems: RemoteBackupItem[] = []
    let continuationToken: string | undefined
    for (let page = 0; page < 20; page++) {
        const url = buildS3Url(cfg, '', {
            'list-type': '2',
            ...(cleanPrefix ? { prefix: `${cleanPrefix}/` } : {}),
            ...(continuationToken ? { 'continuation-token': continuationToken } : {}),
        })
        const headers = await signS3Request(cfg, 'GET', url)
        const res = await cloudFetch('GET', url.toString(), headers, undefined, fetchImpl)
        if (!res.ok) throw new Error(`S3/R2 목록 조회 실패 (HTTP ${res.status})`)
        const xml = res.text()
        allItems.push(...parseS3ListXml(xml, cfg.s3Prefix))
        const truncated = /<IsTruncated>\s*true\s*<\/IsTruncated>/i.test(xml)
        const nextMatch = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/i.exec(xml)
        if (!truncated || !nextMatch) break
        continuationToken = unescapeXml(nextMatch[1].trim())
    }
    return allItems.sort((a, b) => b.name.localeCompare(a.name))
}

export async function uploadEncryptedBackup(
    cfg: CloudSyncConfig,
    filename: string,
    plaintext: Uint8Array,
    passphrase: string,
    fetchImpl = globalThis.fetch,
    alreadyEncrypted = false,
): Promise<{ name: string; bytes: number }> {
    const payload = alreadyEncrypted ? plaintext : await encryptCloudPayload(plaintext, passphrase)
    const safeName = alreadyEncrypted
        ? filename
        : (filename.endsWith('.rpcs') ? filename : `${filename}.rpcs`)
    if (cfg.provider === 'webdav') {
        const url = joinUrl(cfg.webdavUrl.trim(), safeName)
        let res = await cloudFetch(
            'PUT',
            url,
            { ...webdavAuthHeader(cfg), 'Content-Type': 'application/octet-stream' },
            payload,
            fetchImpl,
        )
        if (res.status === 404 || res.status === 409) {
            // Ensure remote WebDAV folder exists on first upload, then retry PUT once.
            await cloudFetch('MKCOL', joinUrl(cfg.webdavUrl.trim(), ''), webdavAuthHeader(cfg), undefined, fetchImpl).catch(() => {})
            res = await cloudFetch(
                'PUT',
                url,
                { ...webdavAuthHeader(cfg), 'Content-Type': 'application/octet-stream' },
                payload,
                fetchImpl,
            )
        }
        if (!res.ok && res.status !== 201 && res.status !== 204) {
            throw new Error(`WebDAV 업로드 실패 (HTTP ${res.status})`)
        }
        return { name: safeName, bytes: payload.length }
    }

    const url = buildS3Url(cfg, safeName)
    const headers = await signS3Request(cfg, 'PUT', url, payload, {
        'content-type': 'application/octet-stream',
    })
    const res = await cloudFetch('PUT', url.toString(), headers, payload, fetchImpl)
    if (!res.ok) throw new Error(`S3/R2 업로드 실패 (HTTP ${res.status})`)
    return { name: safeName, bytes: payload.length }
}

export async function downloadEncryptedBackup(
    cfg: CloudSyncConfig,
    filename: string,
    passphrase: string,
    fetchImpl = globalThis.fetch,
): Promise<Uint8Array> {
    let raw: Uint8Array
    if (cfg.provider === 'webdav') {
        const url = joinUrl(cfg.webdavUrl.trim(), filename)
        const res = await cloudFetch('GET', url, webdavAuthHeader(cfg), undefined, fetchImpl)
        if (!res.ok) throw new Error(`WebDAV 다운로드 실패 (HTTP ${res.status})`)
        raw = res.body
    } else {
        const url = buildS3Url(cfg, filename)
        const headers = await signS3Request(cfg, 'GET', url)
        const res = await cloudFetch('GET', url.toString(), headers, undefined, fetchImpl)
        if (!res.ok) throw new Error(`S3/R2 다운로드 실패 (HTTP ${res.status})`)
        raw = res.body
    }
    if (filename.endsWith('.risuweb')) return raw
    return decryptCloudPayload(raw, passphrase)
}

export async function deleteRemoteBackup(
    cfg: CloudSyncConfig,
    filename: string,
    fetchImpl = globalThis.fetch,
): Promise<void> {
    if (cfg.provider === 'webdav') {
        const url = joinUrl(cfg.webdavUrl.trim(), filename)
        const res = await cloudFetch('DELETE', url, webdavAuthHeader(cfg), undefined, fetchImpl)
        if (!res.ok && res.status !== 204 && res.status !== 404) {
            throw new Error(`WebDAV 삭제 실패 (HTTP ${res.status})`)
        }
        return
    }
    const url = buildS3Url(cfg, filename)
    const headers = await signS3Request(cfg, 'DELETE', url)
    const res = await cloudFetch('DELETE', url.toString(), headers, undefined, fetchImpl)
    if (!res.ok && res.status !== 204 && res.status !== 404) {
        throw new Error(`S3/R2 삭제 실패 (HTTP ${res.status})`)
    }
}
