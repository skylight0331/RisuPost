import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../alert', () => ({
    alertInput: vi.fn(),
    waitAlert: vi.fn(),
    notifyError: vi.fn(),
}))

vi.mock('./risuSave', () => ({
    decodeRisuSave: vi.fn(),
    encodeRisuSaveLegacy: vi.fn(),
}))

vi.mock('./database.svelte', () => ({
    normalizeChat: (chat: any) => chat,
}))

const bootKey = 'database/database.bin'
const cached = { data: new Uint8Array([9, 1, 2, 3, 8]).subarray(1, 4), etag: 'db-1', epoch: '7' }
const readBootView = vi.fn(async () => cached)
const saveBootView = vi.fn(async () => {})
vi.mock('./bootView', () => ({ readBootView, saveBootView }))

const { NodeStorage, StorageRequestError } = await import('./nodeStorage')

function jsonResponse(status: number, body: any = {}) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
    })
}

function setUpStorage(fetchMock: ReturnType<typeof vi.fn>) {
    ;(NodeStorage as any).sessionInitialized = true
    ;(NodeStorage as any).sessionPending = null

    const delay = vi.fn(async () => {})
    const storage = new NodeStorage(fetchMock as any, {
        baseDelayMs: 0,
        delay,
        random: () => 1,
    })
    storage.authChecked = true
    vi.spyOn(storage, 'createAuth').mockResolvedValue('token')

    return { storage, delay }
}

describe('authenticated startup reads', () => {
    const response = (status: number, etag = cached.etag, epoch = cached.epoch) =>
        new Response(status === 304 ? null : new Uint8Array([4, 5]), {
            status, headers: { 'x-db-etag': etag, 'x-risu-sync-epoch': epoch },
        })
    beforeEach(() => {
        vi.clearAllMocks()
        vi.stubGlobal('__RISUPOST_SHELL__', { token: 'shell' })
    })
    afterEach(() => vi.unstubAllGlobals())

    test('only a matching ETag and epoch reuse a native startup view', async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce(response(304))
        const { storage } = setUpStorage(fetchMock)
        ;(storage as any)._bootFlags = { accountImportBlocking: false }
        const bytes = await storage.getItem(bootKey, true)
        expect([...bytes]).toEqual([1, 2, 3])
        expect(bytes.buffer).toBe(cached.data.buffer)
        const options = fetchMock.mock.calls[0][1]
        expect(new Headers(options.headers).get('if-none-match')).toBe('"db-1"')
        expect(options.cache).toBe('no-store')
        expect(storage.confirmBootRead(bytes, false)).toBe(true)
        expect(saveBootView).toHaveBeenCalledWith(null, 'shell')
    })

    test.each([['db-2', '7'], ['db-1', '8']])('retries inconsistent 304 %s / %s without a condition', async (etag, epoch) => {
        const fetchMock = vi.fn().mockResolvedValueOnce(response(304, etag, epoch)).mockResolvedValueOnce(response(200, 'db-3', '9'))
        const { storage } = setUpStorage(fetchMock)
        ;(storage as any)._bootFlags = { accountImportBlocking: false }
        const bytes = await storage.getItem(bootKey, true)
        expect([...bytes]).toEqual([4, 5])
        expect(new Headers(fetchMock.mock.calls[1][1].headers).has('if-none-match')).toBe(false)
        expect(saveBootView).not.toHaveBeenCalled()
        storage.confirmBootRead(bytes, true)
        expect(saveBootView).toHaveBeenCalledWith({ data: bytes, etag: 'db-3', epoch: '9' }, 'shell')
    })

    test('browser reads, rebase and backup reads never access the view cache or steal the DB etag', async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce(response(200)).mockResolvedValueOnce(response(200)).mockResolvedValueOnce(response(200, 'other'))
        const { storage } = setUpStorage(fetchMock)
        await storage.getItem(bootKey, true)
        ;(storage as any)._bootFlags = { accountImportBlocking: false }
        await storage.getItem(bootKey)
        await storage.getItem('database/backup', true)
        expect(storage._lastDbEtag).toBe('db-1')
        expect(readBootView).not.toHaveBeenCalled()
        expect(saveBootView).not.toHaveBeenCalled()
    })

    test('an empty server view invalidates cached bytes and the previous etag', async () => {
        const { storage } = setUpStorage(vi.fn().mockResolvedValueOnce(new Response(null)))
        ;(storage as any)._bootFlags = { accountImportBlocking: false }
        storage.setDbEtag('obsolete')
        expect(await storage.getItem(bootKey, true)).toBeNull()
        expect(storage._lastDbEtag).toBeNull()
        expect(saveBootView).toHaveBeenCalledWith(null, 'shell')
    })
})

describe('NodeStorage authFetch transient retry', () => {
    beforeEach(() => {
        vi.restoreAllMocks()
    })

    test('502 -> 502 -> 200 succeeds after two retries', async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(jsonResponse(502, { error: 'bad gateway' }))
            .mockResolvedValueOnce(jsonResponse(502, { error: 'bad gateway' }))
            .mockResolvedValueOnce(jsonResponse(200, { etag: 'etag-1' }))
        const { storage, delay } = setUpStorage(fetchMock)

        await expect(storage.setItem('database/database.bin', new Uint8Array([1]))).resolves.toBeUndefined()

        expect(fetchMock).toHaveBeenCalledTimes(3)
        expect(delay).toHaveBeenCalledTimes(2)
    })

    test('413 fails immediately without retry as StorageRequestError', async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(jsonResponse(413, { error: 'body too large' }))
        const { storage, delay } = setUpStorage(fetchMock)

        let caught: unknown
        try {
            await storage.setItem('database/database.bin', new Uint8Array([1]))
        } catch (error) {
            caught = error
        }

        expect(caught).toBeInstanceOf(StorageRequestError)
        expect((caught as Error).message).toContain('Save request failed because it is too large (HTTP 413)')
        expect((caught as Error).message).toContain('body too large')
        expect(caught).toMatchObject({
            name: 'StorageRequestError',
            op: 'setItem',
            status: 413,
            serverMessage: 'body too large',
        })

        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(delay).not.toHaveBeenCalled()
    })

    test('network reject retries and then succeeds', async () => {
        const fetchMock = vi.fn()
            .mockRejectedValueOnce(new TypeError('network dropped'))
            .mockResolvedValueOnce(jsonResponse(200, { etag: 'etag-1' }))
        const { storage, delay } = setUpStorage(fetchMock)

        await expect(storage.setItem('database/database.bin', new Uint8Array([1]))).resolves.toBeUndefined()

        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(delay).toHaveBeenCalledTimes(1)
    })

    test('fourth 502 exceeds retry budget and preserves final HTTP status', async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(jsonResponse(502, { error: 'bad gateway 1' }))
            .mockResolvedValueOnce(jsonResponse(502, { error: 'bad gateway 2' }))
            .mockResolvedValueOnce(jsonResponse(502, { error: 'bad gateway 3' }))
            .mockResolvedValueOnce(jsonResponse(502, { error: 'bad gateway 4' }))
        const { storage, delay } = setUpStorage(fetchMock)

        await expect(storage.setItem('database/database.bin', new Uint8Array([1]))).rejects.toMatchObject({
            name: 'StorageRequestError',
            op: 'setItem',
            status: 502,
            serverMessage: 'bad gateway 4',
        })

        expect(fetchMock).toHaveBeenCalledTimes(4)
        expect(delay).toHaveBeenCalledTimes(3)
    })

    test('AbortError propagates without retry', async () => {
        const abortError = new DOMException('The operation was aborted.', 'AbortError')
        const fetchMock = vi.fn().mockRejectedValueOnce(abortError)
        const { storage, delay } = setUpStorage(fetchMock)

        await expect(storage.setItem('database/database.bin', new Uint8Array([1]))).rejects.toBe(abortError)

        expect(fetchMock).toHaveBeenCalledTimes(1)
        expect(delay).not.toHaveBeenCalled()
    })
})

describe('NodeStorage manifest revision recovery', () => {
    beforeEach(() => {
        vi.restoreAllMocks()
    })

    test('refreshes an asset owner descriptor after a pruned revision returns 404', async () => {
        const fetchMock = vi.fn()
            .mockResolvedValueOnce(jsonResponse(404, { error: 'not found' }))
            .mockResolvedValueOnce(jsonResponse(200, {
                id: 'live-id', version: 1, count: 1, sha256: 'live-hash',
                ownerKind: 'module', ownerId: 'module-a',
            }))
            .mockResolvedValueOnce(jsonResponse(200, {
                total: 1, offset: 0, limit: 100, items: [['new', 'assets/new.png', 'png']],
            }))
        const { storage } = setUpStorage(fetchMock)
        const descriptor = {
            id: 'stale-id', version: 1, count: 1, sha256: 'stale-hash',
            ownerKind: 'module' as const, ownerId: 'module-a',
        }

        await expect(storage.getAssetManifestPage(descriptor)).resolves.toMatchObject({ total: 1 })
        expect(descriptor.id).toBe('live-id')
        expect(String(fetchMock.mock.calls[1][0])).toContain('/api/asset-manifests/owner/module/module-a')
    })

    test('forwards the configured fuzzy distance to the resolver', async () => {
        const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse(200, { resolved: {} }))
        const { storage } = setUpStorage(fetchMock)

        await storage.resolveAssetManifestNames([{ manifestId: 'id' }], ['name'], 9)
        const init = fetchMock.mock.calls[0][1] as RequestInit
        expect(JSON.parse(String(init.body))).toMatchObject({ maxDistance: 9 })
    })

})
