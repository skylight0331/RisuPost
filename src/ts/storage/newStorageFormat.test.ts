import { describe, expect, test, vi } from 'vitest'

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

const { NodeStorage, StorageRequestError } = await import('./nodeStorage')
const { NewStorageFormatError, isNewStorageFormatError, newStorageFormatErrorFrom, NEW_STORAGE_FORMAT_CODE } = await import('./newStorageFormat')

function setUpStorage(fetchMock: ReturnType<typeof vi.fn>) {
    ;(NodeStorage as any).sessionInitialized = true
    ;(NodeStorage as any).sessionPending = null
    const storage = new NodeStorage(fetchMock as any, { baseDelayMs: 0, delay: vi.fn(async () => {}), random: () => 1 })
    storage.authChecked = true
    vi.spyOn(storage, 'createAuth').mockResolvedValue('token')
    return storage
}

const refusal = () => new Response(JSON.stringify({
    error: 'This data was moved to a newer storage format by RisuPost 0.9.0 or later.',
    code: NEW_STORAGE_FORMAT_CODE, format: 2, state: 'active',
}), { status: 409, headers: { 'content-type': 'application/json' } })

describe('0.8.6 new storage format guard (page side)', () => {
    test('reading the database on a folder in the new format throws NewStorageFormatError, not an empty database', async () => {
        const fetchMock = vi.fn().mockResolvedValue(refusal())
        const storage = setUpStorage(fetchMock)

        const error = await storage.getItem('database/database.bin').then(() => null, (e) => e)
        expect(error).toBeInstanceOf(NewStorageFormatError)
        expect(isNewStorageFormatError(error)).toBe(true)
        expect(error.message).toContain('0.9.0')
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })

    test('other failed reads stay StorageRequestError', async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'ETag mismatch' }), { status: 409 }))
        const storage = setUpStorage(fetchMock)

        const error = await storage.getItem('database/database.bin').then(() => null, (e) => e)
        expect(error).toBeInstanceOf(StorageRequestError)
        expect(isNewStorageFormatError(error)).toBe(false)
    })

    test('a missing database (old format, new install) still reads as null', async () => {
        const fetchMock = vi.fn().mockResolvedValue(new Response(new Uint8Array(0), { status: 200 }))
        const storage = setUpStorage(fetchMock)
        await expect(storage.getItem('database/database.bin')).resolves.toBeNull()
    })

    test('newStorageFormatErrorFrom looks only at a 409 with the code and leaves the body readable', async () => {
        expect(await newStorageFormatErrorFrom(new Response('{"code":"NEW_STORAGE_FORMAT"}', { status: 500 }))).toBeNull()
        expect(await newStorageFormatErrorFrom(new Response('not json', { status: 409 }))).toBeNull()
        const response = refusal()
        expect(await newStorageFormatErrorFrom(response)).toBeInstanceOf(NewStorageFormatError)
        expect((await response.json()).code).toBe(NEW_STORAGE_FORMAT_CODE)
    })
})
