import { beforeEach, expect, test, vi } from 'vitest'
import { zipSync } from 'fflate'
import { CharXImporter, processZip } from './processzip'

const saveAssetMock = vi.fn()

vi.mock('../globalApi.svelte', () => {
    class AppendableBuffer {
        chunks: Uint8Array[] = []
        append(chunk: Uint8Array) { this.chunks.push(chunk) }
        get buffer() {
            const total = this.chunks.reduce((n, c) => n + c.byteLength, 0)
            const out = new Uint8Array(total)
            let off = 0
            for (const c of this.chunks) { out.set(c, off); off += c.byteLength }
            return out
        }
    }
    return {
        AppendableBuffer,
        saveAsset: (...args: unknown[]) => saveAssetMock(...args),
    }
})
vi.mock('../util', () => {
    class Semaphore {
        private active = 0
        private queue: Array<() => void> = []
        constructor(private max: number) {}
        async acquire() {
            if (this.active < this.max) { this.active++; return }
            await new Promise<void>(resolve => this.queue.push(resolve))
            this.active++
        }
        release() {
            this.active--
            this.queue.shift()?.()
        }
    }
    return {
        asBuffer: (data: Uint8Array) => data,
        Semaphore,
        sleep: () => Promise.resolve(),
    }
})
vi.mock('../alert', () => ({
    alertWaitIfTransitional: vi.fn(),
}))
vi.mock('../hasher', () => ({ hasher: vi.fn(async () => 'hash') }))

beforeEach(() => {
    saveAssetMock.mockReset()
})

test('extracts only the first supported image with its correct MIME type', async () => {
    const archive = zipSync({
        'meta.txt': new Uint8Array([0]),
        'image.JPG': new Uint8Array([1, 2, 3]),
        'unused.png': new Uint8Array([4]),
    })
    expect(await processZip(archive)).toBe('data:image/jpeg;base64,AQID')
})

test('reports a missing image', async () => {
    await expect(processZip(zipSync({ 'meta.txt': new Uint8Array() }))).rejects.toThrow('No image')
})

test('CharXImporter skips directory entries ending with slash', async () => {
    saveAssetMock.mockResolvedValue('assets/saved.png')
    const archive = zipSync({
        'assets/': new Uint8Array(0),
        'assets/nested/': new Uint8Array(0),
        'assets/nested/face.png': new Uint8Array([1, 2, 3, 4]),
        'card.json': new TextEncoder().encode(JSON.stringify({ spec: 'chara_card_v3', data: { name: 'Bot' } })),
    })
    const importer = new CharXImporter()
    await importer.parse(archive)
    await importer.done()
    expect(saveAssetMock).toHaveBeenCalledTimes(1)
    expect(importer.assets['assets/nested/face.png']).toBe('assets/saved.png')
    expect(importer.assets['assets/']).toBeUndefined()
    expect(importer.cardData).toContain('Bot')
})

test('CharXImporter fails fast on fatal 423 StorageRequestError and preserves primary cause', async () => {
    const err423 = Object.assign(new Error('setItem failed with HTTP 423: Session deactivated'), {
        name: 'StorageRequestError',
        status: 423,
        serverMessage: 'Session deactivated',
    })
    saveAssetMock.mockRejectedValue(err423)
    const files: Record<string, Uint8Array> = {}
    for (let i = 0; i < 30; i++) {
        files[`assets/img_${i}.png`] = new Uint8Array([i + 1])
    }
    const importer = new CharXImporter()
    let caught: unknown
    try {
        await importer.parse(zipSync(files))
        await importer.done()
    } catch (e) {
        caught = e
    }
    expect(caught).toBeInstanceOf(AggregateError)
    const agg = caught as AggregateError & { status?: number }
    expect(agg.status).toBe(423)
    expect(agg.message).toContain('HTTP 423')
    // Must stop early instead of issuing all 30 writes after fatal 423.
    expect(saveAssetMock.mock.calls.length).toBeLessThan(20)
})
