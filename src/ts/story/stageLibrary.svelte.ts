import { getCachedFullAssetManifest } from '../storage/assetManifestCache'
import type { AssetManifestDescriptor } from '../storage/nodeStorage'
import { loadAssetManifestItems } from '../globalApi.svelte'
import type { Performer } from './vnCast'

export type StageSource = Performer & { additionalAssetManifest?: AssetManifestDescriptor }
type Tuples = Performer['additionalAssets']

/** Desktop characters, modules and group members can each be stored as a
 * manifest. Reuse the resolver for the on-screen chat without expanding
 * the DB records, invalidating the editor cache or loading image bytes. */
export function stageLibrary(read: () => StageSource[]) {
    const sources = $derived(read())
    const manifests = $derived.by(() => {
        const list = new Map<string, AssetManifestDescriptor>()
        for (const source of sources) {
            const info = source?.additionalAssetManifest
            if (info?.id && info.count !== 0 && !Array.isArray(source.additionalAssets)) list.set(info.id, info)
        }
        return list
    })
    let revision = $state(0)
    let result = $state.raw<{ items: Map<string, Tuples>; errors: Set<string> }>({
        items: new Map(),
        errors: new Set()
    })
    $effect(() => {
        const wanted = manifests
        void revision
        let cancelled = false
        const items = new Map<string, Tuples>(),
            errors = new Set<string>()
        const pending: AssetManifestDescriptor[] = []
        for (const [id, info] of wanted) {
            const cached = getCachedFullAssetManifest(id)
            if (cached) items.set(id, cached as Tuples)
            else pending.push(info)
        }
        result = { items: new Map(items), errors }
        if (!pending.length) return
        let index = 0
        const run = async () => {
            while (!cancelled && index < pending.length) {
                const info = pending[index++]
                try {
                    const tuples = await loadAssetManifestItems(info)
                    if (!cancelled) items.set(info.id, tuples as Tuples)
                } catch {
                    if (!cancelled) errors.add(info.id)
                }
            }
        }
        void Promise.all(Array.from({ length: Math.min(pending.length, 3) }, run)).then(() => {
            if (!cancelled) result = { items, errors }
        })
        return () => {
            cancelled = true
        }
    })
    const pending = $derived([...manifests.keys()].some((id) => !result.items.has(id) && !result.errors.has(id)))
    function resolve(person: StageSource): Performer {
        return {
            name: person.name,
            user: person.user,
            image: person.image,
            emotionImages: person.emotionImages,
            additionalAssets: person.additionalAssets ?? result.items.get(person.additionalAssetManifest?.id)
        }
    }
    return {
        get pending() {
            return pending
        },
        get failed() {
            return result.errors.size > 0
        },
        retry() {
            revision++
        },
        resolve
    }
}
