import { expect, it, vi } from 'vitest'
import { inlayLoader } from './inlayArt'
import type { Passage } from './passages'
import { getInlayAssetBlob } from '../process/files/inlays'

vi.mock('../process/files/inlays', () => ({
    getInlayAssetBlob: vi.fn(async () => ({
        type: 'image', data: new Blob([], { type: 'image/png' }), width: 300, height: 400, name: 'fixture'
    }))
}))
it('shares in-flight local image lookups, ignores URLs and honors cancellation', async () => {
    const id = '11111111-1111-1111-1111-111111111111'
    const lines = [{ images: [{ kind: 'inlay', key: id, id }, { kind: 'url', key: 'remote' }] }] as Passage[]
    const load = inlayLoader()
    const signal = new AbortController().signal
    const [left, right] = await Promise.all([load(lines, signal), load(lines, signal)])
    expect(left.get(id)).toEqual({ ref: '{{inlay::' + id + '}}', width: 300, height: 400, scene: 'fixture' })
    expect(left).toEqual(right)
    expect(left.size).toBe(1)
    expect(getInlayAssetBlob).toHaveBeenCalledOnce()
    await expect(load(lines, AbortSignal.abort())).rejects.toThrow()
})
