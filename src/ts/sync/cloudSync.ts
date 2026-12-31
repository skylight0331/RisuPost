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

export type CloudSyncErrorCode =
    | 'CONFIG_INVALID'
    | 'MIXED_CONTENT'
    | 'CORS_OR_NETWORK'
    | 'CORS_ETAG_NOT_EXPOSED'
    | 'PAYLOAD_TOO_LARGE'
    | 'AUTH_FAILED'
    | 'PERMISSION_DENIED'
    | 'BUCKET_OR_PATH_NOT_FOUND'
    | 'PROXY_BLOCKED'
    | 'TIMEOUT'
    | 'UPSTREAM_ERROR'
    | 'S3_MULTIPART_ERROR'
    | 'CRYPTO_ERROR'
    | 'HTTP_ERROR'

export type CloudSyncStage =
    | 'config'
    | 'list'
    | 'upload'
    | 'multipart_init'
    | 'multipart_part'
    | 'multipart_complete'
    | 'download'
    | 'delete'
    | 'probe_put'
    | 'probe_get'
    | 'probe_delete'
    | 'probe_multipart'
    | 'crypto'

export type CloudSyncTransport = 'direct' | 'proxy'

export interface CloudSyncErrorInfo {
    code: CloudSyncErrorCode
    stage: CloudSyncStage
    transport: CloudSyncTransport
    httpStatus?: number
    s3Code?: string
    s3Message?: string
    proxyError?: string
    payloadBytes?: number
    rawMessage?: string
}

export class CloudSyncError extends Error {
    readonly code: CloudSyncErrorCode
    readonly stage: CloudSyncStage
    readonly transport: CloudSyncTransport
    readonly httpStatus?: number
    readonly s3Code?: string
    readonly s3Message?: string
    readonly proxyError?: string
    readonly payloadBytes?: number
    readonly rawMessage?: string

    constructor(message: string, info: CloudSyncErrorInfo) {
        super(message)
        this.name = 'CloudSyncError'
        this.code = info.code
        this.stage = info.stage
        this.transport = info.transport
        this.httpStatus = info.httpStatus
        this.s3Code = info.s3Code
        this.s3Message = info.s3Message
        this.proxyError = info.proxyError
        this.payloadBytes = info.payloadBytes
        this.rawMessage = info.rawMessage
    }
}

export interface CloudSyncDiagnosis {
    title: string
    hints: string[]
    detail?: string
    suggestR2Cors?: boolean
}

export type CloudTestStepId = 'config' | 'list' | 'write' | 'read' | 'delete' | 'multipart'

export interface CloudTestStep {
    id: CloudTestStepId
    status: 'pass' | 'warn' | 'fail' | 'skip'
    detail: string
}

export interface CloudConnectionTestResult {
    ok: boolean
    steps: CloudTestStep[]
    items: RemoteBackupItem[]
    warnings: string[]
    error?: CloudSyncError
    corsEtagExposed?: boolean
}

export interface CloudUploadProgress {
    phase: 'encrypt' | 'upload' | 'complete'
    loaded: number
    total: number
    part?: number
    totalParts?: number
}

export interface CloudUploadOptions {
    fetchImpl?: typeof fetch
    alreadyEncrypted?: boolean
    onProgress?: (progress: CloudUploadProgress) => void
    multipartThreshold?: number
    partSize?: number
    concurrency?: number
    maxRetries?: number
    retryDelayMs?: number
    signal?: AbortSignal
}

export const S3_MULTIPART_THRESHOLD = 20 * 1024 * 1024 // 20 MiB
export const S3_MULTIPART_PART_SIZE = 16 * 1024 * 1024 // 16 MiB (satisfies S3/R2 >=5 MiB & Cloudflare 100 MB cap)
const S3_MIN_PART_SIZE = 5 * 1024 * 1024 // 5 MiB (S3/R2 floor)
const S3_MAX_PARTS = 10_000
const SMALL_BODY_SIGN_LIMIT = 1024 * 1024 // 1 MiB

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

export function buildR2CorsSnippet(origin?: string): string {
    const resolvedOrigin =
        origin ||
        (typeof location !== 'undefined' && /^https?:\/\//i.test(location.origin) ? location.origin : 'https://skylight0331.github.io')
    return JSON.stringify(
        [
            {
                AllowedOrigins: [resolvedOrigin],
                AllowedMethods: ['GET', 'PUT', 'POST', 'DELETE', 'HEAD'],
                AllowedHeaders: ['*'],
                ExposeHeaders: ['ETag'],
                MaxAgeSeconds: 3600,
            },
        ],
        null,
        2,
    )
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

export async function encryptCloudPayloadToBlob(
    plaintext: Uint8Array,
    passphrase: string,
    iterations = PBKDF2_ITERS,
): Promise<Blob> {
    if (!passphrase || passphrase.length < 8) {
        throw new CloudSyncError('암호화 비밀번호는 8자 이상이어야 합니다.', {
            code: 'CRYPTO_ERROR',
            stage: 'crypto',
            transport: standaloneWeb ? 'direct' : 'proxy',
        })
    }
    const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN))
    const iv = crypto.getRandomValues(new Uint8Array(IV_LEN))
    const key = await deriveAesKey(passphrase, salt, iterations)
    const cipherBuf = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        plaintext as BufferSource,
    )
    return new Blob([MAGIC, salt, iv, cipherBuf], { type: 'application/octet-stream' })
}

export async function encryptCloudPayload(
    plaintext: Uint8Array,
    passphrase: string,
    iterations = PBKDF2_ITERS,
): Promise<Uint8Array> {
    const blob = await encryptCloudPayloadToBlob(plaintext, passphrase, iterations)
    return new Uint8Array(await blob.arrayBuffer())
}

export async function decryptCloudPayload(
    envelope: Uint8Array,
    passphrase: string,
    iterations = PBKDF2_ITERS,
): Promise<Uint8Array> {
    const minLen = MAGIC.length + SALT_LEN + IV_LEN + 16
    if (envelope.length < minLen) {
        throw new CloudSyncError('암호화된 클라우드 백업 형식이 올바르지 않습니다.', {
            code: 'CRYPTO_ERROR',
            stage: 'crypto',
            transport: standaloneWeb ? 'direct' : 'proxy',
        })
    }
    for (let i = 0; i < MAGIC.length; i++) {
        if (envelope[i] !== MAGIC[i]) {
            throw new CloudSyncError('RisuPost 클라우드 백업(RPCS1) 파일이 아닙니다.', {
                code: 'CRYPTO_ERROR',
                stage: 'crypto',
                transport: standaloneWeb ? 'direct' : 'proxy',
            })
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
        throw new CloudSyncError('복호화에 실패했습니다. 암호화 비밀번호를 확인하세요.', {
            code: 'CRYPTO_ERROR',
            stage: 'crypto',
            transport: standaloneWeb ? 'direct' : 'proxy',
        })
    }
}

// ── Error Parsing & Diagnostics ────────────────────────────────────────────

interface ProxyResponse {
    ok: boolean
    status: number
    headers: Headers
    body: Uint8Array
    transport: CloudSyncTransport
    text(): string
    getHeader(name: string): string | null
}

function unescapeXml(s: string): string {
    return s
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
}

function escapeXml(s: string): string {
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;')
}

function parseS3ErrorXml(xml: string): { code?: string; message?: string } | null {
    if (!xml || !/<Error\b/i.test(xml)) return null
    const codeMatch = /<Code>([\s\S]*?)<\/Code>/i.exec(xml)
    const msgMatch = /<Message>([\s\S]*?)<\/Message>/i.exec(xml)
    const code = codeMatch ? unescapeXml(codeMatch[1].trim()) : undefined
    const message = msgMatch ? unescapeXml(msgMatch[1].trim()) : undefined
    if (!code && !message) return null
    return { code, message }
}

function parseProxyErrorJson(raw: string): string | undefined {
    if (!raw || !raw.trim().startsWith('{')) return undefined
    try {
        const parsed = JSON.parse(raw) as { error?: unknown; message?: unknown }
        if (typeof parsed.error === 'string' && parsed.error.trim()) return parsed.error.trim()
        if (typeof parsed.message === 'string' && parsed.message.trim()) return parsed.message.trim()
    } catch { /* ignore */ }
    return undefined
}

function isNetworkTypeError(err: unknown): boolean {
    if (!(err instanceof Error)) return false
    if (err.name === 'TypeError') return true
    return /failed to fetch|load failed|networkerror|network request failed|fetch failed/i.test(err.message)
}

function isMixedContentTarget(url: string): boolean {
    if (typeof location === 'undefined') return false
    return location.protocol === 'https:' && /^http:\/\//i.test(url.trim())
}

function isPublicR2DevHost(url: string): boolean {
    try {
        return /\.r2\.dev$/i.test(new URL(url.trim()).hostname)
    } catch {
        return false
    }
}

function buildHttpError(
    provider: CloudSyncProvider,
    stage: CloudSyncStage,
    res: ProxyResponse,
    payloadBytes?: number,
): CloudSyncError {
    const rawText = res.text()
    const s3Err = provider === 's3' ? parseS3ErrorXml(rawText) : null
    const proxyErr = res.transport === 'proxy' ? parseProxyErrorJson(rawText) : undefined
    let code: CloudSyncErrorCode = 'HTTP_ERROR'

    if (res.status === 413 || s3Err?.code === 'EntityTooLarge') {
        code = 'PAYLOAD_TOO_LARGE'
    } else if (res.status === 524 || res.status === 408 || res.status === 504) {
        code = 'TIMEOUT'
    } else if (res.status === 403 && proxyErr && /blocked cloud target/i.test(proxyErr)) {
        code = 'PROXY_BLOCKED'
    } else if (
        res.status === 401 ||
        s3Err?.code === 'InvalidAccessKeyId' ||
        s3Err?.code === 'SignatureDoesNotMatch' ||
        s3Err?.code === 'RequestTimeTooSkewed'
    ) {
        code = 'AUTH_FAILED'
    } else if (res.status === 403 || s3Err?.code === 'AccessDenied') {
        code = 'PERMISSION_DENIED'
    } else if (res.status === 404 || s3Err?.code === 'NoSuchBucket' || s3Err?.code === 'NoSuchKey') {
        code = 'BUCKET_OR_PATH_NOT_FOUND'
    } else if (res.status === 502 || res.status === 503) {
        code = 'UPSTREAM_ERROR'
    }

    const label = provider === 's3' ? 'S3/R2' : 'WebDAV'
    const suffix = s3Err?.code
        ? `${s3Err.code}${s3Err.message ? `: ${s3Err.message}` : ''}`
        : proxyErr || `HTTP ${res.status}`
    return new CloudSyncError(`${label} ${stage} failed (${suffix})`, {
        code,
        stage,
        transport: res.transport,
        httpStatus: res.status,
        s3Code: s3Err?.code,
        s3Message: s3Err?.message,
        proxyError: proxyErr,
        payloadBytes,
        rawMessage: rawText.slice(0, 300),
    })
}

export function describeCloudSyncError(
    err: unknown,
    ko: boolean,
    cfg?: Partial<CloudSyncConfig>,
): CloudSyncDiagnosis {
    const provider = cfg?.provider ?? 's3'
    const endpoint = provider === 's3' ? (cfg?.s3Endpoint ?? '') : (cfg?.webdavUrl ?? '')

    if (err instanceof CloudSyncError) {
        const detailParts: string[] = []
        if (err.httpStatus) detailParts.push(`HTTP ${err.httpStatus}`)
        if (err.s3Code) detailParts.push(err.s3Code)
        if (err.s3Message) detailParts.push(err.s3Message)
        else if (err.proxyError) detailParts.push(err.proxyError)
        else if (err.rawMessage) detailParts.push(err.rawMessage)
        const detail = detailParts.join(' · ') || err.message

        switch (err.code) {
            case 'CONFIG_INVALID':
                return {
                    title: ko ? '클라우드 설정 값이 비어 있거나 올바르지 않습니다.' : 'Cloud storage settings are incomplete or invalid.',
                    hints: [err.message],
                    detail,
                }
            case 'MIXED_CONTENT':
                return {
                    title: ko ? 'HTTPS 페이지에서 HTTP 클라우드 주소로 직접 연결할 수 없습니다.' : 'Blocked mixed content: HTTPS page cannot reach an HTTP cloud URL directly.',
                    hints: ko
                        ? [
                            '엔드포인트 주소를 https:// 로 변경하세요.',
                            'Cloudflare R2는 https://<계정ID>.r2.cloudflarestorage.com 주소를 사용합니다.',
                        ]
                        : [
                            'Switch the endpoint URL to https://.',
                            'Cloudflare R2 uses https://<account-id>.r2.cloudflarestorage.com.',
                        ],
                    detail,
                }
            case 'CORS_ETAG_NOT_EXPOSED':
                return {
                    title: ko ? 'S3/R2 응답에서 ETag 헤더를 읽을 수 없어 분할 업로드를 완료할 수 없습니다.' : 'Cannot read the ETag header from S3/R2 responses to finish multipart upload.',
                    hints: ko
                        ? [
                            'Cloudflare R2 버킷 → 설정 → CORS 정책에 "ExposeHeaders": ["ETag"] 를 추가하세요.',
                            'AllowedMethods에 GET, PUT, POST, DELETE, HEAD가 모두 포함되어 있는지도 확인하세요.',
                        ]
                        : [
                            'Add "ExposeHeaders": ["ETag"] to your Cloudflare R2 / S3 bucket CORS policy.',
                            'Also ensure AllowedMethods includes GET, PUT, POST, DELETE, and HEAD.',
                        ],
                    detail,
                    suggestR2Cors: provider === 's3',
                }
            case 'CORS_OR_NETWORK': {
                const hints: string[] = []
                if (err.transport === 'direct') {
                    if (provider === 's3') {
                        if (isPublicR2DevHost(endpoint)) {
                            hints.push(
                                ko
                                    ? '공개 도메인(*.r2.dev)이 입력되어 있습니다. S3 API 엔드포인트(https://<계정ID>.r2.cloudflarestorage.com)를 입력하세요.'
                                    : 'A public *.r2.dev domain was entered. Use the S3 API endpoint https://<account-id>.r2.cloudflarestorage.com instead.',
                            )
                        }
                        if (err.stage === 'upload' || err.stage === 'probe_put' || err.stage === 'multipart_init' || err.stage === 'multipart_part' || err.stage === 'probe_multipart') {
                            hints.push(
                                ko
                                    ? '목록 조회(GET)만 허용되고 PUT / POST / DELETE 또는 업로드 헤더(x-amz-*, authorization, content-type)가 R2 CORS 정책에서 차단되었을 가능성이 가장 높습니다.'
                                    : 'Most commonly, the R2/S3 CORS policy allows GET but blocks PUT / POST / DELETE or SigV4 headers (x-amz-*, authorization, content-type).',
                            )
                        } else {
                            hints.push(
                                ko
                                    ? '브라우저에서 직접 접속할 때 Cloudflare R2/S3 버킷의 CORS 정책이 현재 웹포스트 출처(Origin)를 허용해야 합니다.'
                                    : 'Direct browser access requires your R2/S3 bucket CORS policy to allow this origin and HTTP methods.',
                            )
                        }
                        hints.push(
                            ko
                                ? '아래 CORS 예시를 R2 버킷 설정 → CORS 정책에 그대로 붙여넣어 주세요.'
                                : 'Paste the CORS snippet below into your R2 bucket CORS policy.',
                        )
                    } else {
                        hints.push(
                            ko
                                ? '웹포스트(브라우저 단독 실행)에서는 WebDAV 서버가 현재 출처의 CORS(OPTIONS/PROPFIND/PUT/DELETE)를 허용해야 합니다.'
                                : 'Standalone web mode requires the WebDAV server to allow CORS for OPTIONS/PROPFIND/PUT/DELETE from this origin.',
                        )
                        hints.push(
                            ko
                                ? 'WebDAV CORS 설정이 어렵다면 Cloudflare R2를 사용하거나 RisuPost 개인 서버를 통해 동기화하세요.'
                                : 'If your WebDAV server cannot enable CORS, use Cloudflare R2 or a RisuPost personal server.',
                        )
                    }
                } else {
                    const overCloudflareCap = (err.payloadBytes ?? 0) >= 95 * 1024 * 1024
                    if (overCloudflareCap) {
                        hints.push(
                            ko
                                ? '전송 크기가 100MB를 넘습니다. Cloudflare Tunnel(무료/Pro)이나 리버스 프록시의 요청당 100MB 제한에 걸려 연결이 끊겼을 수 있습니다.'
                                : 'Payload exceeds 100 MB. Cloudflare Tunnel (Free/Pro) or a reverse proxy 100 MB request cap may have reset the connection.',
                        )
                    } else {
                        hints.push(
                            ko
                                ? '개인 서버(/api/cloud-sync/proxy)와의 연결이 중간에 끊어졌습니다. 서버 실행 상태나 Cloudflare Tunnel·리버스 프록시 시간 제한(100초)을 확인하세요.'
                                : 'Connection to your personal server (/api/cloud-sync/proxy) dropped. Check server health or reverse proxy / Cloudflare Tunnel timeouts (100s).',
                        )
                    }
                    if (provider === 'webdav') {
                        hints.push(
                            ko
                                ? '대용량 백업은 S3/R2 분할 업로드를 사용하면 16MB 단위로 나뉘어 Cloudflare 100MB 제한을 안전하게 통과합니다.'
                                : 'For large backups, S3/R2 multipart upload splits transfers into 16 MB parts to stay under Cloudflare’s 100 MB cap.',
                        )
                    }
                }
                return {
                    title: ko
                        ? (err.transport === 'direct'
                            ? '브라우저 요청이 차단되었거나 네트워크 연결에 실패했습니다 (CORS / 네트워크).'
                            : '서버 프록시 전송 중 연결이 끊겼습니다.')
                        : (err.transport === 'direct'
                            ? 'Browser request was blocked or failed to reach the endpoint (CORS / network).'
                            : 'Connection dropped while sending through the server proxy.'),
                    hints,
                    detail,
                    suggestR2Cors: provider === 's3' && err.transport === 'direct',
                }
            }
            case 'PAYLOAD_TOO_LARGE':
                return {
                    title: ko ? '업로드 용량이 경로의 단일 요청 제한을 초과했습니다 (HTTP 413).' : 'Upload exceeded the single-request size limit (HTTP 413).',
                    hints: ko
                        ? [
                            'Cloudflare Tunnel/프록시는 단일 HTTP 요청을 100MB로 제한합니다.',
                            'S3/R2를 사용하면 20MB 초과 백업이 자동으로 16MB 단위 분할 업로드되어 100MB 제한을 피할 수 있습니다.',
                        ]
                        : [
                            'Cloudflare Tunnel / proxy caps single HTTP requests at 100 MB.',
                            'S3/R2 automatically switches to 16 MB multipart uploads above 20 MB to bypass the 100 MB limit.',
                        ],
                    detail,
                }
            case 'AUTH_FAILED':
                return {
                    title: ko ? '클라우드 인증에 실패했습니다.' : 'Cloud authentication failed.',
                    hints:
                        err.s3Code === 'RequestTimeTooSkewed'
                            ? [
                                ko
                                    ? '기기의 시스템 시계가 실제 시간과 크게 어긋나 있습니다. 자동 시간 동기화를 켠 뒤 다시 시도하세요.'
                                    : 'Your device clock is skewed. Enable automatic time sync and retry.',
                            ]
                            : ko
                                ? [
                                    provider === 's3'
                                        ? 'Access Key ID, Secret Access Key, 리전(R2는 auto)을 다시 확인하세요.'
                                        : 'WebDAV 사용자 이름과 앱 비밀번호를 다시 확인하세요.',
                                ]
                                : [
                                    provider === 's3'
                                        ? 'Double-check Access Key ID, Secret Access Key, and Region (use "auto" for R2).'
                                        : 'Double-check your WebDAV username and app password.',
                                ],
                    detail,
                }
            case 'PERMISSION_DENIED':
                return {
                    title: ko ? '권한이 부족하여 요청이 거부되었습니다 (HTTP 403).' : 'Permission denied by cloud storage (HTTP 403).',
                    hints: ko
                        ? [
                            provider === 's3'
                                ? 'Cloudflare R2 API 토큰 권한이 "Object Read & Write"인지 확인하세요. 읽기 전용 토큰은 목록 조회만 성공하고 업로드/삭제가 실패합니다.'
                                : 'WebDAV 계정에 해당 폴더의 쓰기·삭제 권한이 있는지 확인하세요.',
                            ...(provider === 's3' ? ['토큰이 선택한 버킷 이름에 접근하도록 지정되어 있는지도 확인하세요.'] : []),
                        ]
                        : [
                            provider === 's3'
                                ? 'Check that your Cloudflare R2 API token has "Object Read & Write" permission (read-only tokens pass listing but fail uploads/deletes).'
                                : 'Ensure your WebDAV account has write and delete permission on the target folder.',
                        ],
                    detail,
                }
            case 'BUCKET_OR_PATH_NOT_FOUND':
                return {
                    title: ko ? '지정한 버킷 또는 폴더 경로를 찾을 수 없습니다 (HTTP 404).' : 'Target bucket or folder path was not found (HTTP 404).',
                    hints: ko
                        ? [
                            provider === 's3'
                                ? '버킷 이름 오타가 없는지, Path-Style URL 옵션이 스토리지에 맞는지 확인하세요.'
                                : 'WebDAV 기본 URL과 상위 폴더 경로가 실제로 존재하는지 확인하세요.',
                        ]
                        : [
                            provider === 's3'
                                ? 'Verify the bucket name and Path-Style URL setting.'
                                : 'Verify the WebDAV base URL and that its parent folder exists.',
                        ],
                    detail,
                }
            case 'PROXY_BLOCKED':
                return {
                    title: ko ? '보안 정책에 의해 차단된 대상 주소입니다.' : 'Target address is blocked by server SSRF protection.',
                    hints: [
                        ko
                            ? 'localhost 또는 내부 메타데이터 주소는 클라우드 백업 프록시 대상으로 사용할 수 없습니다.'
                            : 'localhost and link-local/metadata addresses cannot be targeted via the cloud sync proxy.',
                    ],
                    detail,
                }
            case 'TIMEOUT':
                return {
                    title: ko ? '클라우드 응답 시간이 초과되었습니다.' : 'Cloud request timed out.',
                    hints: ko
                        ? [
                            '네트워크 속도가 느리거나 Cloudflare 프록시의 100초 제한을 초과했을 수 있습니다.',
                            '잠시 후 다시 시도하거나 S3/R2 분할 업로드를 이용하세요.',
                        ]
                        : [
                            'The network may be slow or exceeded Cloudflare’s 100s timeout.',
                            'Retry shortly or use S3/R2 multipart upload for large backups.',
                        ],
                    detail,
                }
            case 'UPSTREAM_ERROR':
                return {
                    title: ko ? '원격 클라우드 서버에 연결하지 못했습니다.' : 'Failed to connect to the remote cloud server.',
                    hints: ko
                        ? [
                            '엔드포인트 주소의 도메인, 포트, HTTPS 인증서가 올바른지 확인하세요.',
                            ...(err.proxyError ? [`서버 프록시 상세: ${err.proxyError}`] : []),
                        ]
                        : [
                            'Verify the endpoint hostname, port, and TLS certificate.',
                            ...(err.proxyError ? [`Server proxy detail: ${err.proxyError}`] : []),
                        ],
                    detail,
                }
            case 'CRYPTO_ERROR':
                return {
                    title: ko ? '암호화 또는 복호화에 실패했습니다.' : 'Encryption or decryption failed.',
                    hints: [err.message],
                    detail,
                }
            default:
                return {
                    title: ko ? `클라우드 요청이 실패했습니다${err.httpStatus ? ` (HTTP ${err.httpStatus})` : ''}.` : `Cloud request failed${err.httpStatus ? ` (HTTP ${err.httpStatus})` : ''}.`,
                    hints: detail ? [detail] : [],
                    detail,
                }
        }
    }

    const raw = err instanceof Error ? err.message : String(err)
    if (isNetworkTypeError(err)) {
        return describeCloudSyncError(
            new CloudSyncError(raw, {
                code: 'CORS_OR_NETWORK',
                stage: 'upload',
                transport: standaloneWeb ? 'direct' : 'proxy',
                rawMessage: raw,
            }),
            ko,
            cfg,
        )
    }
    return {
        title: raw || (ko ? '알 수 없는 오류가 발생했습니다.' : 'An unknown error occurred.'),
        hints: [],
        detail: raw,
    }
}

// ── Transport: CORS-free Server Proxy on server-backed apps, direct on Web ─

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
    bodyBytes: Uint8Array | Blob | undefined,
    auth: string,
): RequestInit {
    const isEmpty = !bodyBytes || (bodyBytes instanceof Uint8Array ? bodyBytes.byteLength === 0 : bodyBytes.size === 0)
    return {
        method: 'POST',
        headers: {
            'content-type': 'application/octet-stream',
            'risu-auth': auth,
            'x-cloud-url': url,
            'x-cloud-method': method,
            'x-cloud-headers': JSON.stringify(headers),
            ...(isEmpty ? { 'x-cloud-empty-body': '1' } : {}),
        },
        body: bodyBytes ? (bodyBytes as BodyInit) : undefined,
    }
}

async function cloudFetch(
    method: string,
    url: string,
    headers: Record<string, string>,
    body?: Uint8Array | Blob | string,
    fetchImpl: typeof fetch = globalThis.fetch,
    stage: CloudSyncStage = 'upload',
    signal?: AbortSignal,
): Promise<ProxyResponse> {
    signal?.throwIfAborted()
    const bodyPayload: Uint8Array | Blob | undefined =
        typeof body === 'string' ? new TextEncoder().encode(body) : body
    const payloadBytes =
        bodyPayload instanceof Uint8Array ? bodyPayload.byteLength : bodyPayload?.size
    const useProxy = !standaloneWeb && fetchImpl === globalThis.fetch
    const transport: CloudSyncTransport = useProxy ? 'proxy' : 'direct'

    if (!useProxy && isMixedContentTarget(url)) {
        throw new CloudSyncError('Mixed content blocked', {
            code: 'MIXED_CONTENT',
            stage,
            transport,
            payloadBytes,
        })
    }

    try {
        if (useProxy) {
            const { forageStorage } = await import('src/ts/globalApi.svelte')
            const init = buildCloudProxyInit(method, url, headers, bodyPayload, '')
            const reqHeaders = new Headers(init.headers)
            reqHeaders.delete('risu-auth')
            const res = await forageStorage.authFetch('/api/cloud-sync/proxy', {
                ...init,
                headers: reqHeaders,
                ...(signal ? { signal } : {}),
            }, true, false)
            const buf = new Uint8Array(await res.arrayBuffer())
            const resHeaders = res.headers ?? new Headers()
            return {
                ok: res.ok,
                status: res.status,
                headers: resHeaders,
                body: buf,
                transport,
                text: () => new TextDecoder().decode(buf),
                getHeader: (name: string) => resHeaders.get(name),
            }
        }

        const res = await fetchImpl(url, {
            method,
            headers,
            body: bodyPayload ? (bodyPayload as BodyInit) : undefined,
            ...(signal ? { signal } : {}),
        })
        const buf = new Uint8Array(await res.arrayBuffer())
        const resHeaders = res.headers ?? new Headers()
        return {
            ok: res.ok,
            status: res.status,
            headers: resHeaders,
            body: buf,
            transport,
            text: () => new TextDecoder().decode(buf),
            getHeader: (name: string) => resHeaders.get(name),
        }
    } catch (err) {
        if (signal?.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
            throw err
        }
        if (err instanceof CloudSyncError) throw err
        const raw = err instanceof Error ? err.message : String(err)
        throw new CloudSyncError(raw, {
            code: 'CORS_OR_NETWORK',
            stage,
            transport,
            payloadBytes,
            rawMessage: raw,
        })
    }
}

export function validateCloudConfig(cfg: CloudSyncConfig, fetchImpl: typeof fetch = globalThis.fetch): void {
    const transport: CloudSyncTransport = !standaloneWeb && fetchImpl === globalThis.fetch ? 'proxy' : 'direct'
    if (cfg.provider === 'webdav') {
        const urlStr = cfg.webdavUrl.trim()
        if (!urlStr) {
            throw new CloudSyncError('WebDAV URL을 입력하세요.', {
                code: 'CONFIG_INVALID',
                stage: 'config',
                transport,
            })
        }
        let parsed: URL
        try {
            parsed = new URL(urlStr)
        } catch {
            throw new CloudSyncError('WebDAV URL 형식이 올바르지 않습니다.', {
                code: 'CONFIG_INVALID',
                stage: 'config',
                transport,
            })
        }
        if (!/^https?:$/i.test(parsed.protocol)) {
            throw new CloudSyncError('WebDAV URL은 http:// 또는 https://로 시작해야 합니다.', {
                code: 'CONFIG_INVALID',
                stage: 'config',
                transport,
            })
        }
        return
    }
    buildS3Url(cfg)
    if (!cfg.s3AccessKeyId.trim() || !cfg.s3SecretAccessKey.trim()) {
        throw new CloudSyncError('Access Key ID와 Secret Access Key를 입력하세요.', {
            code: 'CONFIG_INVALID',
            stage: 'config',
            transport,
        })
    }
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

function encodeS3Segment(seg: string): string {
    return encodeURIComponent(seg).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
}

export function buildS3Url(cfg: CloudSyncConfig, key = '', query?: Record<string, string>): URL {
    const endpoint = cfg.s3Endpoint.trim().replace(/\/+$/, '')
    const transport: CloudSyncTransport = standaloneWeb ? 'direct' : 'proxy'
    if (!endpoint) {
        throw new CloudSyncError('S3/R2 엔드포인트 URL을 입력하세요.', {
            code: 'CONFIG_INVALID',
            stage: 'config',
            transport,
        })
    }
    if (!cfg.s3Bucket.trim()) {
        throw new CloudSyncError('버킷 이름을 입력하세요.', {
            code: 'CONFIG_INVALID',
            stage: 'config',
            transport,
        })
    }
    let parsed: URL
    try {
        parsed = new URL(endpoint)
    } catch {
        throw new CloudSyncError('S3/R2 엔드포인트 URL 형식이 올바르지 않습니다.', {
            code: 'CONFIG_INVALID',
            stage: 'config',
            transport,
        })
    }
    const cleanPrefix = cfg.s3Prefix.replace(/^\/+/, '').replace(/\/+$/, '')
    const fullKey = key
        ? (cleanPrefix ? `${cleanPrefix}/${key}` : key)
        : ''
    const encodedKey = fullKey ? fullKey.split('/').map(encodeS3Segment).join('/') : ''
    const basePath = parsed.pathname.replace(/\/+$/, '')
    if (cfg.s3ForcePathStyle) {
        parsed.pathname = `${basePath}/${encodeS3Segment(cfg.s3Bucket.trim())}${encodedKey ? `/${encodedKey}` : ''}`
    } else {
        parsed.hostname = `${cfg.s3Bucket.trim()}.${parsed.hostname}`
        parsed.pathname = `${basePath}${encodedKey ? `/${encodedKey}` : '/'}`
    }
    if (query) {
        for (const [k, v] of Object.entries(query)) parsed.searchParams.set(k, v)
    }
    return parsed
}

async function sha256Hex(data: Uint8Array): Promise<string | undefined> {
    if (typeof crypto === 'undefined' || !crypto.subtle) return undefined
    const digest = await crypto.subtle.digest('SHA-256', data as BufferSource)
    const bytes = new Uint8Array(digest)
    let hex = ''
    for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0')
    return hex
}

async function signS3Request(
    cfg: CloudSyncConfig,
    method: string,
    url: URL,
    body?: Uint8Array | Blob,
    extraHeaders: Record<string, string> = {},
): Promise<Record<string, string>> {
    const signer = new SignatureV4({
        service: 's3',
        region: cfg.s3Region.trim() || 'auto',
        sha256: Sha256,
        // `buildS3Url` already applies RFC 3986 segment encoding. Keep `uriEscapePath: false`
        // so non-ASCII or space-containing prefixes/keys are never double-encoded.
        uriEscapePath: false,
        credentials: {
            accessKeyId: cfg.s3AccessKeyId.trim(),
            secretAccessKey: cfg.s3SecretAccessKey.trim(),
        },
    })
    const query: Record<string, string> = {}
    url.searchParams.forEach((v, k) => { query[k] = v })
    const bodyLen = body instanceof Uint8Array ? body.byteLength : (body?.size ?? 0)
    // Sign real payload SHA-256 for small/empty bodies (e.g. multipart XML, probes)
    // using hardware-accelerated WebCrypto, and use UNSIGNED-PAYLOAD for large HTTPS transfers.
    const unsignedPayload = url.protocol === 'https:' && bodyLen > SMALL_BODY_SIGN_LIMIT
    let payloadHashHeader: string | undefined = unsignedPayload ? 'UNSIGNED-PAYLOAD' : undefined
    let signBody: Uint8Array | undefined
    if (!unsignedPayload && body && bodyLen > 0) {
        const bytes = body instanceof Uint8Array ? body : new Uint8Array(await body.arrayBuffer())
        payloadHashHeader = await sha256Hex(bytes)
        if (!payloadHashHeader) signBody = bytes
    }
    const signed = await signer.sign({
        method,
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port ? Number(url.port) : undefined,
        path: url.pathname,
        query,
        headers: {
            host: url.host,
            ...(payloadHashHeader ? { 'x-amz-content-sha256': payloadHashHeader } : {}),
            ...extraHeaders,
        },
        body: payloadHashHeader ? undefined : signBody,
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

function readEtagHeader(res: ProxyResponse): string | null {
    const raw = res.getHeader('x-cloud-etag') || res.getHeader('etag')
    return raw ? raw.trim() : null
}

async function readSliceBytes(source: Uint8Array | Blob, start: number, end: number): Promise<Uint8Array> {
    if (source instanceof Uint8Array) {
        return source.subarray(start, end)
    }
    return new Uint8Array(await source.slice(start, end).arrayBuffer())
}

function payloadByteLength(source: Uint8Array | Blob): number {
    return source instanceof Uint8Array ? source.byteLength : source.size
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
    if (ms <= 0) return Promise.resolve()
    return new Promise((resolve, reject) => {
        if (signal?.aborted) {
            reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
            return
        }
        const onAbort = () => {
            clearTimeout(timer)
            reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
        }
        const timer = setTimeout(() => {
            signal?.removeEventListener('abort', onAbort)
            resolve()
        }, ms)
        signal?.addEventListener('abort', onAbort, { once: true })
    })
}

function isRetryablePartError(err: unknown, partNumber: number): boolean {
    if (!(err instanceof CloudSyncError)) return false
    if (err.code === 'CORS_ETAG_NOT_EXPOSED' || err.code === 'AUTH_FAILED' || err.code === 'PERMISSION_DENIED' || err.code === 'BUCKET_OR_PATH_NOT_FOUND' || err.code === 'PAYLOAD_TOO_LARGE' || err.code === 'MIXED_CONTENT') {
        return false
    }
    if (err.code === 'CORS_OR_NETWORK') {
        // After part 1 succeeds (or on server proxy), a dropped connection is transient.
        return partNumber > 1 || err.transport === 'proxy'
    }
    if (err.httpStatus === 429 || (err.httpStatus !== undefined && err.httpStatus >= 500)) return true
    return err.code === 'TIMEOUT' || err.code === 'UPSTREAM_ERROR'
}

async function uploadS3Multipart(
    cfg: CloudSyncConfig,
    safeName: string,
    payload: Uint8Array | Blob,
    opts: Required<Pick<CloudUploadOptions, 'fetchImpl' | 'partSize' | 'maxRetries' | 'retryDelayMs'>> & {
        concurrency?: number
        signal?: AbortSignal
        onProgress?: (progress: CloudUploadProgress) => void
    },
): Promise<{ name: string; bytes: number }> {
    opts.signal?.throwIfAborted()
    const totalBytes = payloadByteLength(payload)
    const minNeededPart = Math.ceil(totalBytes / S3_MAX_PARTS)
    const partSize = Math.max(opts.partSize, minNeededPart, S3_MIN_PART_SIZE)
    const totalParts = Math.ceil(totalBytes / partSize)
    const concurrency = Math.max(1, Math.min(4, opts.concurrency ?? 3))

    // 1. InitiateMultipartUpload
    const initUrl = buildS3Url(cfg, safeName, { uploads: '' })
    const initHeaders = await signS3Request(cfg, 'POST', initUrl, undefined, {
        'content-type': 'application/octet-stream',
    })
    const initRes = await cloudFetch('POST', initUrl.toString(), initHeaders, undefined, opts.fetchImpl, 'multipart_init', opts.signal)
    if (!initRes.ok) throw buildHttpError('s3', 'multipart_init', initRes)
    const initXml = initRes.text()
    const uploadIdMatch = /<UploadId>([\s\S]*?)<\/UploadId>/i.exec(initXml)
    if (!uploadIdMatch) {
        throw new CloudSyncError('S3/R2 multipart upload did not return an UploadId.', {
            code: 'S3_MULTIPART_ERROR',
            stage: 'multipart_init',
            transport: initRes.transport,
            httpStatus: initRes.status,
            rawMessage: initXml.slice(0, 300),
        })
    }
    const uploadId = unescapeXml(uploadIdMatch[1].trim())

    const completedParts: { partNumber: number; etag: string }[] = []
    let uploadedBytes = 0
    let completedCount = 0

    const uploadOnePart = async (partNumber: number, abortSignal?: AbortSignal) => {
        abortSignal?.throwIfAborted()
        const start = (partNumber - 1) * partSize
        const end = Math.min(totalBytes, start + partSize)
        const chunk = await readSliceBytes(payload, start, end)
        abortSignal?.throwIfAborted()
        const partUrl = buildS3Url(cfg, safeName, {
            partNumber: String(partNumber),
            uploadId,
        })

        let partRes: ProxyResponse | undefined
        let lastErr: unknown
        for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
            abortSignal?.throwIfAborted()
            try {
                const partHeaders = await signS3Request(cfg, 'PUT', partUrl, chunk, {
                    'content-type': 'application/octet-stream',
                })
                partRes = await cloudFetch('PUT', partUrl.toString(), partHeaders, chunk, opts.fetchImpl, 'multipart_part', abortSignal)
                if (!partRes.ok) {
                    throw buildHttpError('s3', 'multipart_part', partRes, chunk.byteLength)
                }
                break
            } catch (err) {
                lastErr = err
                if (!abortSignal?.aborted && attempt < opts.maxRetries && isRetryablePartError(err, partNumber)) {
                    await sleep(opts.retryDelayMs * (attempt + 1), abortSignal)
                    continue
                }
                throw err
            }
        }
        if (!partRes) throw lastErr

        const etag = readEtagHeader(partRes)
        if (!etag) {
            throw new CloudSyncError('S3/R2 UploadPart response did not expose ETag header.', {
                code: 'CORS_ETAG_NOT_EXPOSED',
                stage: 'multipart_part',
                transport: partRes.transport,
                httpStatus: partRes.status,
            })
        }
        completedParts.push({ partNumber, etag })
        completedCount += 1
        uploadedBytes += chunk.byteLength
        opts.onProgress?.({
            phase: 'upload',
            loaded: uploadedBytes,
            total: totalBytes,
            part: completedCount,
            totalParts,
        })
    }

    try {
        // 2. UploadPart: verify part 1 first so CORS/ETag/auth issues fail fast,
        // then upload remaining parts concurrently (up to `concurrency` workers).
        await uploadOnePart(1, opts.signal)
        if (totalParts > 1) {
            const poolCtrl = new AbortController()
            const linkAbort = () => poolCtrl.abort(opts.signal?.reason)
            opts.signal?.addEventListener('abort', linkAbort, { once: true })
            let nextPart = 2
            let firstError: unknown
            try {
                const workerCount = Math.min(concurrency, totalParts - 1)
                const workers = Array.from({ length: workerCount }, async () => {
                    while (!firstError && !poolCtrl.signal.aborted) {
                        const pn = nextPart++
                        if (pn > totalParts) break
                        try {
                            await uploadOnePart(pn, poolCtrl.signal)
                        } catch (err) {
                            if (!firstError) {
                                firstError = err
                                poolCtrl.abort(err)
                            }
                            return
                        }
                    }
                })
                await Promise.all(workers)
                if (firstError) throw firstError
            } finally {
                opts.signal?.removeEventListener('abort', linkAbort)
            }
        }

        opts.signal?.throwIfAborted()
        completedParts.sort((a, b) => a.partNumber - b.partNumber)

        // 3. CompleteMultipartUpload
        opts.onProgress?.({
            phase: 'complete',
            loaded: totalBytes,
            total: totalBytes,
            part: totalParts,
            totalParts,
        })
        const xmlBody =
            '<CompleteMultipartUpload>' +
            completedParts
                .map((p) => `<Part><PartNumber>${p.partNumber}</PartNumber><ETag>${escapeXml(p.etag)}</ETag></Part>`)
                .join('') +
            '</CompleteMultipartUpload>'
        const xmlBytes = new TextEncoder().encode(xmlBody)
        const completeUrl = buildS3Url(cfg, safeName, { uploadId })
        const completeHeaders = await signS3Request(cfg, 'POST', completeUrl, xmlBytes, {
            'content-type': 'application/xml',
        })
        const completeRes = await cloudFetch('POST', completeUrl.toString(), completeHeaders, xmlBytes, opts.fetchImpl, 'multipart_complete', opts.signal)
        if (!completeRes.ok) {
            throw buildHttpError('s3', 'multipart_complete', completeRes, xmlBytes.byteLength)
        }
        // S3/R2 can return HTTP 200 with an embedded <Error> XML body during CompleteMultipartUpload.
        const completeXml = completeRes.text()
        const embeddedErr = parseS3ErrorXml(completeXml)
        if (embeddedErr) {
            throw new CloudSyncError(
                `S3/R2 multipart completion failed (${embeddedErr.code ?? 'Error'}${embeddedErr.message ? `: ${embeddedErr.message}` : ''})`,
                {
                    code: 'S3_MULTIPART_ERROR',
                    stage: 'multipart_complete',
                    transport: completeRes.transport,
                    httpStatus: completeRes.status,
                    s3Code: embeddedErr.code,
                    s3Message: embeddedErr.message,
                    rawMessage: completeXml.slice(0, 300),
                },
            )
        }
        return { name: safeName, bytes: totalBytes }
    } catch (err) {
        // Best-effort AbortMultipartUpload so incomplete parts never leak storage.
        try {
            const abortUrl = buildS3Url(cfg, safeName, { uploadId })
            const abortHeaders = await signS3Request(cfg, 'DELETE', abortUrl)
            await cloudFetch('DELETE', abortUrl.toString(), abortHeaders, undefined, opts.fetchImpl, 'delete')
        } catch { /* ignore cleanup failure */ }
        throw err
    }
}

// ── Public Operations ──────────────────────────────────────────────────────

export async function listRemoteBackups(cfg: CloudSyncConfig, fetchImpl = globalThis.fetch, signal?: AbortSignal): Promise<RemoteBackupItem[]> {
    validateCloudConfig(cfg, fetchImpl)
    if (cfg.provider === 'webdav') {
        const url = joinUrl(cfg.webdavUrl.trim(), '')
        const res = await cloudFetch(
            'PROPFIND',
            url,
            { ...webdavAuthHeader(cfg), Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
            '<?xml version="1.0" encoding="utf-8"?><propfind xmlns="DAV:"><prop><getcontentlength/><getlastmodified/></prop></propfind>',
            fetchImpl,
            'list',
            signal,
        )
        if (res.status === 404) return []
        if (!res.ok && res.status !== 207) {
            throw buildHttpError('webdav', 'list', res)
        }
        return parseWebDavListXml(res.text())
    }

    const cleanPrefix = cfg.s3Prefix.replace(/^\/+/, '').replace(/\/+$/, '')
    const allItems: RemoteBackupItem[] = []
    let continuationToken: string | undefined
    for (let page = 0; page < 20; page++) {
        signal?.throwIfAborted()
        const url = buildS3Url(cfg, '', {
            'list-type': '2',
            ...(cleanPrefix ? { prefix: `${cleanPrefix}/` } : {}),
            ...(continuationToken ? { 'continuation-token': continuationToken } : {}),
        })
        const headers = await signS3Request(cfg, 'GET', url)
        const res = await cloudFetch('GET', url.toString(), headers, undefined, fetchImpl, 'list', signal)
        if (!res.ok) throw buildHttpError('s3', 'list', res)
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
    plaintext: Uint8Array | Blob,
    passphrase: string,
    fetchImpl = globalThis.fetch,
    alreadyEncrypted = false,
    options: Omit<CloudUploadOptions, 'fetchImpl' | 'alreadyEncrypted'> = {},
): Promise<{ name: string; bytes: number }> {
    options.signal?.throwIfAborted()
    validateCloudConfig(cfg, fetchImpl)
    const safeName = alreadyEncrypted
        ? filename
        : (filename.endsWith('.rpcs') ? filename : `${filename}.rpcs`)

    let payload: Uint8Array | Blob
    if (alreadyEncrypted) {
        payload = plaintext
    } else {
        const plainBytes = plaintext instanceof Uint8Array ? plaintext : new Uint8Array(await plaintext.arrayBuffer())
        options.signal?.throwIfAborted()
        options.onProgress?.({ phase: 'encrypt', loaded: 0, total: plainBytes.byteLength })
        // Keep encrypted output as a Blob to avoid allocating a redundant full-size Uint8Array copy.
        payload = await encryptCloudPayloadToBlob(plainBytes, passphrase)
        options.signal?.throwIfAborted()
    }

    const totalBytes = payloadByteLength(payload)
    options.onProgress?.({ phase: 'upload', loaded: 0, total: totalBytes })

    if (cfg.provider === 'webdav') {
        const url = joinUrl(cfg.webdavUrl.trim(), safeName)
        let res = await cloudFetch(
            'PUT',
            url,
            { ...webdavAuthHeader(cfg), 'Content-Type': 'application/octet-stream' },
            payload,
            fetchImpl,
            'upload',
            options.signal,
        )
        if (res.status === 404 || res.status === 409) {
            // Ensure remote WebDAV folder exists on first upload, then retry PUT once.
            await cloudFetch('MKCOL', joinUrl(cfg.webdavUrl.trim(), ''), webdavAuthHeader(cfg), undefined, fetchImpl, 'upload', options.signal).catch(() => {})
            res = await cloudFetch(
                'PUT',
                url,
                { ...webdavAuthHeader(cfg), 'Content-Type': 'application/octet-stream' },
                payload,
                fetchImpl,
                'upload',
                options.signal,
            )
        }
        if (!res.ok && res.status !== 201 && res.status !== 204) {
            throw buildHttpError('webdav', 'upload', res, totalBytes)
        }
        options.onProgress?.({ phase: 'complete', loaded: totalBytes, total: totalBytes })
        return { name: safeName, bytes: totalBytes }
    }

    const multipartThreshold = options.multipartThreshold ?? S3_MULTIPART_THRESHOLD
    if (totalBytes > multipartThreshold) {
        return uploadS3Multipart(cfg, safeName, payload, {
            fetchImpl,
            partSize: options.partSize ?? S3_MULTIPART_PART_SIZE,
            concurrency: options.concurrency,
            maxRetries: options.maxRetries ?? 2,
            retryDelayMs: options.retryDelayMs ?? 600,
            signal: options.signal,
            onProgress: options.onProgress,
        })
    }

    const url = buildS3Url(cfg, safeName)
    const headers = await signS3Request(cfg, 'PUT', url, payload, {
        'content-type': 'application/octet-stream',
    })
    const res = await cloudFetch('PUT', url.toString(), headers, payload, fetchImpl, 'upload', options.signal)
    if (!res.ok) throw buildHttpError('s3', 'upload', res, totalBytes)
    options.onProgress?.({ phase: 'complete', loaded: totalBytes, total: totalBytes })
    return { name: safeName, bytes: totalBytes }
}

export async function downloadEncryptedBackup(
    cfg: CloudSyncConfig,
    filename: string,
    passphrase: string,
    fetchImpl = globalThis.fetch,
    signal?: AbortSignal,
): Promise<Uint8Array> {
    validateCloudConfig(cfg, fetchImpl)
    let raw: Uint8Array
    if (cfg.provider === 'webdav') {
        const url = joinUrl(cfg.webdavUrl.trim(), filename)
        const res = await cloudFetch('GET', url, webdavAuthHeader(cfg), undefined, fetchImpl, 'download', signal)
        if (!res.ok) throw buildHttpError('webdav', 'download', res)
        raw = res.body
    } else {
        const url = buildS3Url(cfg, filename)
        const headers = await signS3Request(cfg, 'GET', url)
        const res = await cloudFetch('GET', url.toString(), headers, undefined, fetchImpl, 'download', signal)
        if (!res.ok) throw buildHttpError('s3', 'download', res)
        raw = res.body
    }
    if (filename.endsWith('.risuweb')) return raw
    return decryptCloudPayload(raw, passphrase)
}

export async function deleteRemoteBackup(
    cfg: CloudSyncConfig,
    filename: string,
    fetchImpl = globalThis.fetch,
    signal?: AbortSignal,
): Promise<void> {
    validateCloudConfig(cfg, fetchImpl)
    if (cfg.provider === 'webdav') {
        const url = joinUrl(cfg.webdavUrl.trim(), filename)
        const res = await cloudFetch('DELETE', url, webdavAuthHeader(cfg), undefined, fetchImpl, 'delete', signal)
        if (!res.ok && res.status !== 204 && res.status !== 404) {
            throw buildHttpError('webdav', 'delete', res)
        }
        return
    }
    const url = buildS3Url(cfg, filename)
    const headers = await signS3Request(cfg, 'DELETE', url)
    const res = await cloudFetch('DELETE', url.toString(), headers, undefined, fetchImpl, 'delete', signal)
    if (!res.ok && res.status !== 204 && res.status !== 404) {
        throw buildHttpError('s3', 'delete', res)
    }
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
    if (a.byteLength !== b.byteLength) return false
    for (let i = 0; i < a.byteLength; i++) {
        if (a[i] !== b[i]) return false
    }
    return true
}

/**
 * End-to-end connection probe:
 * 1. Validate config & URL (e.g. mixed content, *.r2.dev warning)
 * 2. List remote backups (GET / PROPFIND)
 * 3. Upload a tiny temporary probe object (PUT) & check ETag exposure on S3/R2
 * 4. Download & verify byte equality (GET)
 * 5. Clean up probe object (DELETE, guaranteed in finally if write succeeded)
 * 6. For S3/R2, verify Multipart Initiate + Abort (POST + DELETE) so large backups will succeed
 */
export async function testCloudConnection(
    cfg: CloudSyncConfig,
    opts: { fetchImpl?: typeof fetch; ko?: boolean } = {},
): Promise<CloudConnectionTestResult> {
    const fetchImpl = opts.fetchImpl ?? globalThis.fetch
    const ko = opts.ko ?? true
    const t = (k: string, e: string) => (ko ? k : e)
    const steps: CloudTestStep[] = []
    const warnings: string[] = []
    let items: RemoteBackupItem[] = []
    let corsEtagExposed: boolean | undefined

    const transport: CloudSyncTransport = !standaloneWeb && fetchImpl === globalThis.fetch ? 'proxy' : 'direct'

    // Step 1: Config validation
    try {
        if (cfg.provider === 'webdav') {
            const urlStr = cfg.webdavUrl.trim()
            if (!urlStr) {
                throw new CloudSyncError(t('WebDAV URL을 입력하세요.', 'Enter a WebDAV URL.'), {
                    code: 'CONFIG_INVALID',
                    stage: 'config',
                    transport,
                })
            }
            new URL(urlStr)
            if (transport === 'direct' && isMixedContentTarget(urlStr)) {
                throw new CloudSyncError(t('HTTPS 페이지에서 HTTP WebDAV 주소로 연결할 수 없습니다.', 'Cannot reach HTTP WebDAV from an HTTPS page.'), {
                    code: 'MIXED_CONTENT',
                    stage: 'config',
                    transport,
                })
            }
        } else {
            const url = buildS3Url(cfg)
            if (!cfg.s3AccessKeyId.trim() || !cfg.s3SecretAccessKey.trim()) {
                throw new CloudSyncError(t('Access Key ID와 Secret Access Key를 입력하세요.', 'Enter Access Key ID and Secret Access Key.'), {
                    code: 'CONFIG_INVALID',
                    stage: 'config',
                    transport,
                })
            }
            if (isPublicR2DevHost(url.toString())) {
                warnings.push(
                    t(
                        '공개 도메인(*.r2.dev)이 입력되어 있습니다. S3 API 주소(https://<계정ID>.r2.cloudflarestorage.com)인지 확인하세요.',
                        'Endpoint uses a public *.r2.dev host. Make sure you entered the S3 API endpoint (https://<account-id>.r2.cloudflarestorage.com).',
                    ),
                )
            }
            if (transport === 'direct' && isMixedContentTarget(url.toString())) {
                throw new CloudSyncError(t('HTTPS 페이지에서 HTTP S3 주소로 연결할 수 없습니다.', 'Cannot reach HTTP S3 endpoint from an HTTPS page.'), {
                    code: 'MIXED_CONTENT',
                    stage: 'config',
                    transport,
                })
            }
        }
        steps.push({ id: 'config', status: warnings.length ? 'warn' : 'pass', detail: t('설정 확인 완료', 'Config valid') })
    } catch (err) {
        const cloudErr = err instanceof CloudSyncError
            ? err
            : new CloudSyncError(err instanceof Error ? err.message : String(err), {
                code: 'CONFIG_INVALID',
                stage: 'config',
                transport,
            })
        steps.push({ id: 'config', status: 'fail', detail: describeCloudSyncError(cloudErr, ko, cfg).title })
        return { ok: false, steps, items, warnings, error: cloudErr }
    }

    // Step 2: List
    let webdavMissingFolder = false
    try {
        if (cfg.provider === 'webdav') {
            const url = joinUrl(cfg.webdavUrl.trim(), '')
            const res = await cloudFetch(
                'PROPFIND',
                url,
                { ...webdavAuthHeader(cfg), Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
                '<?xml version="1.0" encoding="utf-8"?><propfind xmlns="DAV:"><prop><getcontentlength/><getlastmodified/></prop></propfind>',
                fetchImpl,
                'list',
            )
            if (res.status === 404) {
                webdavMissingFolder = true
                items = []
            } else if (!res.ok && res.status !== 207) {
                throw buildHttpError('webdav', 'list', res)
            } else {
                items = parseWebDavListXml(res.text())
            }
        } else {
            items = await listRemoteBackups(cfg, fetchImpl)
        }
        steps.push({
            id: 'list',
            status: webdavMissingFolder ? 'warn' : 'pass',
            detail: webdavMissingFolder
                ? t('폴더 없음(업로드 단계에서 생성 시험)', 'Folder not created yet (will test MKCOL)')
                : t(`목록 조회 성공 (${items.length}개)`, `List OK (${items.length} backup(s))`),
        })
    } catch (err) {
        const cloudErr = err instanceof CloudSyncError
            ? err
            : new CloudSyncError(err instanceof Error ? err.message : String(err), {
                code: 'CORS_OR_NETWORK',
                stage: 'list',
                transport,
            })
        steps.push({ id: 'list', status: 'fail', detail: describeCloudSyncError(cloudErr, ko, cfg).title })
        return { ok: false, steps, items, warnings, error: cloudErr }
    }

    // Step 3–5: Write -> Read -> Delete probe with a tiny hidden temp object
    // (`.tmp` is ignored by `isCloudBackupName`, so even an aborted probe never pollutes backup lists.)
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('')
    const probeName = `.risupost-probe-${nonce}.tmp`
    const probeBytes = crypto.getRandomValues(new Uint8Array(32))
    let wroteProbe = false
    let testError: CloudSyncError | undefined

    try {
        // Step 3: Probe PUT
        if (cfg.provider === 'webdav') {
            const url = joinUrl(cfg.webdavUrl.trim(), probeName)
            let res = await cloudFetch(
                'PUT',
                url,
                { ...webdavAuthHeader(cfg), 'Content-Type': 'application/octet-stream' },
                probeBytes,
                fetchImpl,
                'probe_put',
            )
            if (res.status === 404 || res.status === 409) {
                await cloudFetch('MKCOL', joinUrl(cfg.webdavUrl.trim(), ''), webdavAuthHeader(cfg), undefined, fetchImpl, 'probe_put').catch(() => {})
                res = await cloudFetch(
                    'PUT',
                    url,
                    { ...webdavAuthHeader(cfg), 'Content-Type': 'application/octet-stream' },
                    probeBytes,
                    fetchImpl,
                    'probe_put',
                )
            }
            if (!res.ok && res.status !== 201 && res.status !== 204) {
                throw buildHttpError('webdav', 'probe_put', res, probeBytes.byteLength)
            }
        } else {
            const url = buildS3Url(cfg, probeName)
            const headers = await signS3Request(cfg, 'PUT', url, probeBytes, {
                'content-type': 'application/octet-stream',
            })
            const res = await cloudFetch('PUT', url.toString(), headers, probeBytes, fetchImpl, 'probe_put')
            if (!res.ok) throw buildHttpError('s3', 'probe_put', res, probeBytes.byteLength)
            const etag = readEtagHeader(res)
            corsEtagExposed = !!etag
            if (!etag) {
                warnings.push(
                    t(
                        '응답에서 ETag 헤더가 노출되지 않았습니다. 20MB 초과 대용량 분할 업로드를 쓰려면 R2/S3 CORS의 ExposeHeaders에 "ETag"를 추가하세요.',
                        'ETag header was not exposed. Add "ETag" to ExposeHeaders in your R2/S3 CORS policy for multipart uploads (>20 MB).',
                    ),
                )
            }
        }
        wroteProbe = true
        steps.push({ id: 'write', status: 'pass', detail: t('임시 파일 업로드(PUT) 성공', 'Probe upload (PUT) OK') })

        // Step 4: Probe GET + byte verification
        let fetched: Uint8Array
        if (cfg.provider === 'webdav') {
            const url = joinUrl(cfg.webdavUrl.trim(), probeName)
            const res = await cloudFetch('GET', url, webdavAuthHeader(cfg), undefined, fetchImpl, 'probe_get')
            if (!res.ok) throw buildHttpError('webdav', 'probe_get', res)
            fetched = res.body
        } else {
            const url = buildS3Url(cfg, probeName)
            const headers = await signS3Request(cfg, 'GET', url)
            const res = await cloudFetch('GET', url.toString(), headers, undefined, fetchImpl, 'probe_get')
            if (!res.ok) throw buildHttpError('s3', 'probe_get', res)
            fetched = res.body
        }
        if (!bytesEqual(probeBytes, fetched)) {
            throw new CloudSyncError(t('업로드한 임시 파일과 내려받은 내용이 일치하지 않습니다.', 'Downloaded probe payload did not match uploaded bytes.'), {
                code: 'UPSTREAM_ERROR',
                stage: 'probe_get',
                transport,
            })
        }
        steps.push({ id: 'read', status: 'pass', detail: t('다운로드(GET) 무결성 확인 완료', 'Probe download (GET) verified') })
    } catch (err) {
        testError = err instanceof CloudSyncError
            ? err
            : new CloudSyncError(err instanceof Error ? err.message : String(err), {
                code: 'CORS_OR_NETWORK',
                stage: wroteProbe ? 'probe_get' : 'probe_put',
                transport,
            })
        steps.push({
            id: wroteProbe ? 'read' : 'write',
            status: 'fail',
            detail: describeCloudSyncError(testError, ko, cfg).title,
        })
    } finally {
        if (wroteProbe) {
            try {
                if (cfg.provider === 'webdav') {
                    const url = joinUrl(cfg.webdavUrl.trim(), probeName)
                    const res = await cloudFetch('DELETE', url, webdavAuthHeader(cfg), undefined, fetchImpl, 'probe_delete')
                    if (!res.ok && res.status !== 204 && res.status !== 404) {
                        throw buildHttpError('webdav', 'probe_delete', res)
                    }
                } else {
                    const url = buildS3Url(cfg, probeName)
                    const headers = await signS3Request(cfg, 'DELETE', url)
                    const res = await cloudFetch('DELETE', url.toString(), headers, undefined, fetchImpl, 'probe_delete')
                    if (!res.ok && res.status !== 204 && res.status !== 404) {
                        throw buildHttpError('s3', 'probe_delete', res)
                    }
                }
                steps.push({ id: 'delete', status: 'pass', detail: t('임시 파일 삭제(DELETE) 정리 완료', 'Probe cleanup (DELETE) OK') })
            } catch (delErr) {
                const cloudDelErr = delErr instanceof CloudSyncError
                    ? delErr
                    : new CloudSyncError(delErr instanceof Error ? delErr.message : String(delErr), {
                        code: 'CORS_OR_NETWORK',
                        stage: 'probe_delete',
                        transport,
                    })
                steps.push({ id: 'delete', status: 'fail', detail: describeCloudSyncError(cloudDelErr, ko, cfg).title })
                if (!testError) testError = cloudDelErr
            }
        }
    }

    if (testError) {
        return { ok: false, steps, items, warnings, error: testError, corsEtagExposed }
    }

    // Step 6: S3/R2 Multipart init + abort check (verifies POST CORS & multipart permissions with 0 stored bytes)
    if (cfg.provider === 's3') {
        const mpName = `.risupost-probe-mp-${nonce}.tmp`
        try {
            const initUrl = buildS3Url(cfg, mpName, { uploads: '' })
            const initHeaders = await signS3Request(cfg, 'POST', initUrl, undefined, {
                'content-type': 'application/octet-stream',
            })
            const initRes = await cloudFetch('POST', initUrl.toString(), initHeaders, undefined, fetchImpl, 'probe_multipart')
            if (!initRes.ok) throw buildHttpError('s3', 'probe_multipart', initRes)
            const uploadIdMatch = /<UploadId>([\s\S]*?)<\/UploadId>/i.exec(initRes.text())
            if (uploadIdMatch) {
                const uploadId = unescapeXml(uploadIdMatch[1].trim())
                const abortUrl = buildS3Url(cfg, mpName, { uploadId })
                const abortHeaders = await signS3Request(cfg, 'DELETE', abortUrl)
                await cloudFetch('DELETE', abortUrl.toString(), abortHeaders, undefined, fetchImpl, 'probe_delete').catch(() => {})
            }
            steps.push({
                id: 'multipart',
                status: corsEtagExposed === false ? 'warn' : 'pass',
                detail: corsEtagExposed === false
                    ? t('분할 업로드(POST) 가능 · 단 ETag 노출 필요', 'Multipart (POST) OK · ExposeHeaders ETag needed')
                    : t('대용량 분할 업로드(POST · ETag) 준비 완료', 'Large multipart upload (POST · ETag) ready'),
            })
        } catch (mpErr) {
            const cloudMpErr = mpErr instanceof CloudSyncError
                ? mpErr
                : new CloudSyncError(mpErr instanceof Error ? mpErr.message : String(mpErr), {
                    code: 'CORS_OR_NETWORK',
                    stage: 'probe_multipart',
                    transport,
                })
            const msg = t(
                '소용량 업로드(≤20MB)는 가능하지만 대용량 분할 업로드(POST)가 차단되었습니다. CORS AllowedMethods에 POST를 추가하세요.',
                'Small uploads (≤20 MB) work, but multipart upload (POST) failed. Add POST to AllowedMethods in CORS.',
            )
            warnings.push(msg)
            steps.push({ id: 'multipart', status: 'warn', detail: `${describeCloudSyncError(cloudMpErr, ko, cfg).title}` })
        }
    }

    return { ok: true, steps, items, warnings, corsEtagExposed }
}
