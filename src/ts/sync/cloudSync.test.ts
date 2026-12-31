import { describe, expect, it } from 'vitest'
import {
    buildCloudProxyInit,
    buildR2CorsSnippet,
    buildS3Url,
    CloudSyncError,
    decryptCloudPayload,
    defaultCloudSyncConfig,
    describeCloudSyncError,
    encryptCloudPayload,
    parseS3ListXml,
    parseWebDavListXml,
    testCloudConnection,
    uploadEncryptedBackup,
    type CloudSyncConfig,
} from './cloudSync'

function s3Config(overrides: Partial<CloudSyncConfig> = {}): CloudSyncConfig {
    return {
        ...defaultCloudSyncConfig(),
        provider: 's3',
        s3Endpoint: 'https://abc123.r2.cloudflarestorage.com',
        s3Region: 'auto',
        s3Bucket: 'my-bucket',
        s3Prefix: 'risupost/',
        s3AccessKeyId: 'AKIAEXAMPLE',
        s3SecretAccessKey: 'SECRETEXAMPLE',
        s3ForcePathStyle: true,
        ...overrides,
    }
}

describe('cloudSync', () => {
    it('round-trips AES-256-GCM RPCS1 encrypted payloads and rejects wrong passphrases', async () => {
        const plain = new TextEncoder().encode('RisuPost cloud sync secret payload 🚀')
        // Low iteration count for fast test execution
        const enc = await encryptCloudPayload(plain, 'correct-horse-battery', 1000)
        expect(new TextDecoder().decode(enc.subarray(0, 5))).toBe('RPCS1')

        const dec = await decryptCloudPayload(enc, 'correct-horse-battery', 1000)
        expect(new TextDecoder().decode(dec)).toBe('RisuPost cloud sync secret payload 🚀')

        await expect(decryptCloudPayload(enc, 'wrong-password-123', 1000)).rejects.toThrow()
    })

    it('parses WebDAV PROPFIND XML responses filtering .rpcs files', () => {
        const xml = `<?xml version="1.0"?>
        <d:multistatus xmlns:d="DAV:">
          <d:response><d:href>/dav/RisuPost/</d:href><d:propstat><d:prop/></d:propstat></d:response>
          <d:response>
            <d:href>/dav/RisuPost/risupost-2026-12-21.rpcs</d:href>
            <d:propstat><d:prop>
              <d:getcontentlength>4096</d:getcontentlength>
              <d:getlastmodified>Mon, 21 Dec 2026 09:00:00 GMT</d:getlastmodified>
            </d:prop></d:propstat>
          </d:response>
          <d:response><d:href>/dav/RisuPost/readme.txt</d:href></d:response>
        </d:multistatus>`
        const items = parseWebDavListXml(xml)
        expect(items).toEqual([
            {
                name: 'risupost-2026-12-21.rpcs',
                size: 4096,
                lastModified: 'Mon, 21 Dec 2026 09:00:00 GMT',
            },
        ])
    })

    it('parses S3 ListObjectsV2 XML responses stripping prefix', () => {
        const xml = `<ListBucketResult>
          <Contents><Key>risupost/snap-1.rpcs</Key><Size>1234</Size><LastModified>2026-12-21T09:00:00Z</LastModified></Contents>
          <Contents><Key>risupost/ignore.bin</Key><Size>99</Size></Contents>
        </ListBucketResult>`
        const items = parseS3ListXml(xml, 'risupost/')
        expect(items).toEqual([
            { name: 'snap-1.rpcs', size: 1234, lastModified: '2026-12-21T09:00:00Z' },
        ])
    })

    it('encodes non-ASCII and space prefixes once without SigV4 double-encoding', () => {
        const cfg = s3Config({ s3Prefix: '내 백업/Risu (1)/' })
        const url = buildS3Url(cfg, 'snap 1.risuweb')
        expect(url.pathname).toContain('%20')
        expect(url.pathname).not.toContain('%2520')
        expect(url.pathname).toContain('%281%29')
    })

    it('builds raw binary /api/cloud-sync/proxy headers matching server web_push.rs contract', () => {
        const payload = new Uint8Array([1, 2, 3, 4])
        const init = buildCloudProxyInit(
            'PUT',
            'https://dav.example.com/RisuPost/snap.rpcs',
            { Authorization: 'Basic dXNlcjpwYXNz', 'Content-Type': 'application/octet-stream' },
            payload,
            'auth-token-123',
        )
        expect(init.method).toBe('POST')
        expect(init.body).toBe(payload)
        expect(init.headers).toEqual({
            'content-type': 'application/octet-stream',
            'risu-auth': 'auth-token-123',
            'x-cloud-url': 'https://dav.example.com/RisuPost/snap.rpcs',
            'x-cloud-method': 'PUT',
            'x-cloud-headers': JSON.stringify({
                Authorization: 'Basic dXNlcjpwYXNz',
                'Content-Type': 'application/octet-stream',
            }),
        })
    })

    it('runs full S3/R2 connection probe (list, PUT, GET verify, DELETE cleanup, multipart POST+abort)', async () => {
        const store = new Map<string, Uint8Array>()
        const calls: string[] = []
        const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(String(input))
            const method = (init?.method ?? 'GET').toUpperCase()
            calls.push(`${method} ${url.pathname}${url.search}`)
            if (method === 'GET' && url.searchParams.get('list-type') === '2') {
                return new Response(
                    '<ListBucketResult><Contents><Key>risupost/old.risuweb</Key><Size>512</Size></Contents></ListBucketResult>',
                    { status: 200, headers: { 'content-type': 'application/xml' } },
                )
            }
            if (method === 'PUT') {
                const bytes = init?.body instanceof Uint8Array ? new Uint8Array(init.body) : new Uint8Array()
                store.set(url.pathname, bytes)
                return new Response('', { status: 200, headers: { etag: '"probe-etag"' } })
            }
            if (method === 'GET') {
                const bytes = store.get(url.pathname)
                return new Response(bytes ? (bytes as BodyInit) : '', { status: bytes ? 200 : 404 })
            }
            if (method === 'POST' && url.searchParams.has('uploads')) {
                return new Response('<InitiateMultipartUploadResult><UploadId>up-123</UploadId></InitiateMultipartUploadResult>', {
                    status: 200,
                    headers: { 'content-type': 'application/xml' },
                })
            }
            if (method === 'DELETE') {
                store.delete(url.pathname)
                return new Response('', { status: 204 })
            }
            return new Response('unexpected', { status: 400 })
        }) as typeof fetch

        const res = await testCloudConnection(s3Config(), { fetchImpl: mockFetch, ko: true })
        expect(res.ok).toBe(true)
        expect(res.items).toHaveLength(1)
        expect(res.corsEtagExposed).toBe(true)
        expect(res.warnings).toEqual([])
        expect(store.size).toBe(0)
        expect(res.steps.map((s) => [s.id, s.status])).toEqual([
            ['config', 'pass'],
            ['list', 'pass'],
            ['write', 'pass'],
            ['read', 'pass'],
            ['delete', 'pass'],
            ['multipart', 'pass'],
        ])
        expect(calls.some((c) => c.startsWith('POST ') && c.includes('uploads='))).toBe(true)
        expect(calls.some((c) => c.startsWith('DELETE ') && c.includes('uploadId=up-123'))).toBe(true)
    })

    it('detects CORS/network failure on PUT even when GET list succeeds and suggests R2 CORS fix', async () => {
        const mockFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            const method = (init?.method ?? 'GET').toUpperCase()
            if (method === 'GET') {
                return new Response('<ListBucketResult/>', { status: 200 })
            }
            throw new TypeError('Failed to fetch')
        }) as typeof fetch

        const res = await testCloudConnection(s3Config(), { fetchImpl: mockFetch, ko: true })
        expect(res.ok).toBe(false)
        expect(res.error?.code).toBe('CORS_OR_NETWORK')
        expect(res.error?.stage).toBe('probe_put')
        const diag = describeCloudSyncError(res.error, true, s3Config())
        expect(diag.suggestR2Cors).toBe(true)
        expect(diag.hints.join(' ')).toContain('CORS')
        expect(buildR2CorsSnippet('https://example.com')).toContain('"ExposeHeaders"')
    })

    it('cleans up probe file when GET verification fails and flags read-only 403 on PUT', async () => {
        let deleted = false
        const failGetFetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
            const method = (init?.method ?? 'GET').toUpperCase()
            if (method === 'GET' && String(_input).includes('list-type=2')) {
                return new Response('<ListBucketResult/>', { status: 200 })
            }
            if (method === 'PUT') return new Response('', { status: 200, headers: { etag: '"e1"' } })
            if (method === 'GET') {
                return new Response('<Error><Code>AccessDenied</Code><Message>Denied</Message></Error>', { status: 403 })
            }
            if (method === 'DELETE') {
                deleted = true
                return new Response('', { status: 204 })
            }
            return new Response('', { status: 500 })
        }) as typeof fetch

        const res = await testCloudConnection(s3Config(), { fetchImpl: failGetFetch, ko: true })
        expect(res.ok).toBe(false)
        expect(deleted).toBe(true)
        expect(res.error?.code).toBe('PERMISSION_DENIED')
        expect(res.error?.s3Code).toBe('AccessDenied')
    })

    it('uses S3 multipart upload above threshold with Blob slicing and completes XML', async () => {
        const receivedParts: { partNumber: number; size: number }[] = []
        let completeXml = ''
        const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(String(input))
            const method = (init?.method ?? 'GET').toUpperCase()
            if (method === 'POST' && url.searchParams.has('uploads')) {
                return new Response('<InitiateMultipartUploadResult><UploadId>mp-42</UploadId></InitiateMultipartUploadResult>', { status: 200 })
            }
            if (method === 'PUT' && url.searchParams.has('partNumber')) {
                const pn = Number(url.searchParams.get('partNumber'))
                const size = init?.body instanceof Uint8Array ? init.body.byteLength : 0
                receivedParts.push({ partNumber: pn, size })
                return new Response('', { status: 200, headers: { etag: `"etag-${pn}"` } })
            }
            if (method === 'POST' && url.searchParams.get('uploadId') === 'mp-42') {
                completeXml = new TextDecoder().decode(init?.body as Uint8Array)
                return new Response('<CompleteMultipartUploadResult><ETag>"final"</ETag></CompleteMultipartUploadResult>', { status: 200 })
            }
            return new Response('unexpected', { status: 400 })
        }) as typeof fetch

        // 11 MiB Blob -> 3 parts of 5 MiB, 5 MiB, 1 MiB
        const totalSize = 11 * 1024 * 1024
        const blob = new Blob([new Uint8Array(totalSize)])
        const events: number[] = []
        const out = await uploadEncryptedBackup(
            s3Config(),
            'big.risuweb',
            blob,
            'unused-already-encrypted',
            mockFetch,
            true,
            {
                multipartThreshold: 5 * 1024 * 1024,
                partSize: 5 * 1024 * 1024,
                onProgress: (p) => { if (p.part) events.push(p.part) },
            },
        )
        expect(out).toEqual({ name: 'big.risuweb', bytes: totalSize })
        expect([...receivedParts].sort((a, b) => a.partNumber - b.partNumber)).toEqual([
            { partNumber: 1, size: 5 * 1024 * 1024 },
            { partNumber: 2, size: 5 * 1024 * 1024 },
            { partNumber: 3, size: 1 * 1024 * 1024 },
        ])
        expect(completeXml).toContain('<PartNumber>1</PartNumber><ETag>&quot;etag-1&quot;</ETag>')
        expect(completeXml).toContain('<PartNumber>3</PartNumber><ETag>&quot;etag-3&quot;</ETag>')
        expect(events.length).toBeGreaterThanOrEqual(3)
    })

    it('marks empty proxy requests with x-cloud-empty-body and rejects empty WebDAV URL before encrypting', async () => {
        const emptyInit = buildCloudProxyInit('POST', 'https://abc.r2.cloudflarestorage.com/b/k?uploads=', {}, undefined, 'tok')
        expect((emptyInit.headers as Record<string, string>)['x-cloud-empty-body']).toBe('1')
        const badCfg = { ...defaultCloudSyncConfig(), provider: 'webdav' as const, webdavUrl: '' }
        let fetchCalled = false
        const mockFetch = (async () => {
            fetchCalled = true
            return new Response('', { status: 200 })
        }) as typeof fetch
        await expect(
            uploadEncryptedBackup(badCfg, 'snap.bin', new Uint8Array([1, 2, 3]), 'passphrase-1234', mockFetch),
        ).rejects.toMatchObject({ code: 'CONFIG_INVALID' })
        expect(fetchCalled).toBe(false)
    })

    it('aborts S3 multipart upload and reports CORS_ETAG_NOT_EXPOSED if ETag is missing', async () => {
        let aborted = false
        const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(String(input))
            const method = (init?.method ?? 'GET').toUpperCase()
            if (method === 'POST' && url.searchParams.has('uploads')) {
                return new Response('<InitiateMultipartUploadResult><UploadId>mp-etag</UploadId></InitiateMultipartUploadResult>', { status: 200 })
            }
            if (method === 'PUT' && url.searchParams.has('partNumber')) {
                return new Response('', { status: 200 }) // no ETag header exposed!
            }
            if (method === 'DELETE' && url.searchParams.get('uploadId') === 'mp-etag') {
                aborted = true
                return new Response('', { status: 204 })
            }
            return new Response('unexpected', { status: 400 })
        }) as typeof fetch

        const bytes = new Uint8Array(6 * 1024 * 1024)
        await expect(
            uploadEncryptedBackup(s3Config(), 'big.risuweb', bytes, 'unused', mockFetch, true, {
                multipartThreshold: 1024 * 1024,
                partSize: 5 * 1024 * 1024,
            }),
        ).rejects.toMatchObject({ code: 'CORS_ETAG_NOT_EXPOSED' })
        expect(aborted).toBe(true)
    })

    it('detects embedded <Error> inside HTTP 200 CompleteMultipartUpload response', async () => {
        let aborted = false
        const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(String(input))
            const method = (init?.method ?? 'GET').toUpperCase()
            if (method === 'POST' && url.searchParams.has('uploads')) {
                return new Response('<InitiateMultipartUploadResult><UploadId>mp-err</UploadId></InitiateMultipartUploadResult>', { status: 200 })
            }
            if (method === 'PUT') return new Response('', { status: 200, headers: { etag: '"e1"' } })
            if (method === 'POST' && url.searchParams.get('uploadId') === 'mp-err') {
                return new Response('<Error><Code>InternalError</Code><Message>Try again</Message></Error>', { status: 200 })
            }
            if (method === 'DELETE' && url.searchParams.get('uploadId') === 'mp-err') {
                aborted = true
                return new Response('', { status: 204 })
            }
            return new Response('', { status: 400 })
        }) as typeof fetch

        const bytes = new Uint8Array(6 * 1024 * 1024)
        await expect(
            uploadEncryptedBackup(s3Config(), 'big.risuweb', bytes, 'unused', mockFetch, true, {
                multipartThreshold: 1024 * 1024,
                partSize: 5 * 1024 * 1024,
            }),
        ).rejects.toMatchObject({ code: 'S3_MULTIPART_ERROR', s3Code: 'InternalError' })
        expect(aborted).toBe(true)
    })

    it('classifies proxy 413 / Cloudflare 100MB errors cleanly', () => {
        const err = new CloudSyncError('Too large', {
            code: 'PAYLOAD_TOO_LARGE',
            stage: 'upload',
            transport: 'proxy',
            httpStatus: 413,
            payloadBytes: 120 * 1024 * 1024,
        })
        const diag = describeCloudSyncError(err, true, s3Config())
        expect(diag.title).toContain('413')
        expect(diag.hints.join(' ')).toContain('100MB')
    })
})
