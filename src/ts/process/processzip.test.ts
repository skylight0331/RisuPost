import { expect, test, vi } from 'vitest'
import { zipSync } from 'fflate'
import { processZip } from './processzip'

vi.mock('../globalApi.svelte', () => ({}))
vi.mock('../util', () => ({ asBuffer: (data: Uint8Array) => data }))
vi.mock('../alert', () => ({}))
vi.mock('../hasher', () => ({}))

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
