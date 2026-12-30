import { artId, type Illustration } from '../postTools/illustrations'
import { getInlayAssetBlob } from '../process/files/inlays'
import type { Passage } from './passages'

export type ReaderArt = Pick<Illustration, 'ref' | 'width' | 'height' | 'scene'>

// Keep the cache scoped to an open reader. ArtImage owns the URL lifetime,
// thumbnail fallback and standalone web path. Inlay storage already caches blobs.
export function inlayLoader() {
    const pending = new Map<string, Promise<ReaderArt | null>>()
    async function resolve(id: string): Promise<ReaderArt | null> {
        const ref = '{{inlay::' + id + '}}'
        if (!artId(ref)) return null
        const asset = await getInlayAssetBlob(id)
        if (asset?.type !== 'image' || !/^image\/(png|jpe?g|webp|avif)$/i.test(asset.data.type)) return null
        let { width, height } = asset
        if (!(width > 0 && height > 0) && typeof createImageBitmap === 'function') {
            const img = await createImageBitmap(asset.data)
            width = img.width
            height = img.height
            img.close()
        }
        return { ref, width: width || 1024, height: height || 1024, scene: asset.name || '' }
    }
    return async (lines: Passage[], signal: AbortSignal) => {
        const result = new Map<string, ReaderArt>()
        for (const line of lines) for (const image of line.images ?? []) {
            signal.throwIfAborted()
            if (image.kind !== 'inlay' || !image.id || result.has(image.id)) continue
            const id = image.id
            const task = pending.get(id) ?? resolve(id).catch(() => null)
            pending.delete(id)
            pending.set(id, task)
            if (pending.size > 80) pending.delete(pending.keys().next().value)
            const item = await task
            if (!item) pending.delete(id)
            else result.set(id, { ...item, scene: image.scene || item.scene })
        }
        return result
    }
}
