import { describe, expect, it } from 'vitest'
import {
    buildCloudProxyInit,
    decryptCloudPayload,
    encryptCloudPayload,
    parseS3ListXml,
    parseWebDavListXml,
} from './cloudSync'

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
})
