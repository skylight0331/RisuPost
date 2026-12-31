import { Packr } from 'msgpackr/index-no-eval'
import type { AutoStorage } from '../storage/autoStorage'
import { mapFiles } from './files'
import { fileDigest } from './pocket'
import type { Attachment, Lookup } from './media'

type Store = Pick<AutoStorage, 'getItems' | 'setItems' | 'authFetch'>
type Entry = { key: string; value: Uint8Array }
const limit = 8 * 1024 ** 2

/** Asset groups are bounded by their uncompressed size, including when
 * reading back through the original bulk API on older or standalone hosts. */
function* groups(items: Attachment[]) {
    for (let i = 0; i < items.length;) {
        let size = 0,
            end = i
        do {
            size += items[end++].size
        } while (end < items.length && end - i < 128 && size + items[end].size <= limit)
        yield items.slice(i, end)
        i = end
    }
}

// Listing is lazy and scoped to one review. Only possible matches need
// their bytes; every file is independently checked again on commit.
export function indexedLookup(lookup: Lookup, list: () => Promise<string[]>): Lookup {
    let ids: Promise<Set<string> | null>
    return async (id, inlay) => {
        if (inlay) {
            ids ??= list()
                .then((keys) => new Set(keys))
                .catch(() => null)
            const existing = await ids
            if (existing && !existing.has('inlay/' + id)) return
        }
        return lookup(id, inlay)
    }
}

export class AssetTransfer {
    private encoder = new Packr({ useRecords: false })
    constructor(
        private store: Store,
        private native: boolean
    ) {}

    private async stored(ids: string[]) {
        const rows = await this.store.getItems(ids)
        const byKey = new Map(rows.map((r) => [r.key, r.value]))
        return Promise.all(
            ids.map((id) => {
                const bytes = byKey.get(id)
                return bytes?.length ? fileDigest(bytes) : null
            })
        )
    }

    private async transfer(items: Attachment[], data?: (Uint8Array | null)[], check?: () => void) {
        if (items.some((i) => i.inlay)) throw new Error('unsupported')
        const ids = items.map((i) => i.id)
        if (this.native && (data?.[0]?.length ?? 0) <= limit) {
            const bytes = this.encoder.encode(ids.map((id, i) => [id, data?.[i] ?? null]))
            const res = await this.store.authFetch('/api/db/transfer-assets', {
                method: 'POST',
                headers: { 'content-type': 'application/octet-stream' },
                body: bytes as BodyInit
            })
            if (res.ok) {
                const { hashes } = await res.json()
                if (
                    !Array.isArray(hashes) ||
                    hashes.length !== items.length ||
                    hashes.some((v) => v !== null && (typeof v !== 'string' || !/^[a-f0-9]{64}$/.test(v)))
                )
                    throw new Error('copy')
                return hashes as (string | null)[]
            }
            if (res.status === 404 || res.status === 405) this.native = false
            else if (res.status !== 413) throw new Error('copy')
        }

        const before = await this.stored(ids)
        if (!data) return before
        const writes: Entry[] = []
        for (const [i, item] of items.entries()) {
            if (before[i] === item.checksum) continue
            if (before[i] || !data[i]) throw new Error('target')
            writes.push({ key: item.id, value: data[i] })
        }
        if (!writes.length) return before
        check()
        await this.store.setItems(writes)
        return this.stored(ids)
    }

    async inspect(items: Attachment[], signal: AbortSignal) {
        const hashes = new Map<string, string>()
        for (const batch of groups(items)) {
            signal.throwIfAborted()
            const values = await this.transfer(batch)
            values.forEach((hash, i) => {
                if (hash) hashes.set(batch[i].id, hash)
            })
        }
        return hashes
    }

    /** Send new inline images in binary with the owner of the projected
     * chat. Existing files still go through the ordinary read-only verifier.
     * The legacy path also covers browsers and single files over 8 MiB. */
    async writeInlays(
        items: Attachment[],
        check: () => void,
        progress: (count: number) => void,
        single: (item: Attachment, guard: () => void) => Promise<void>
    ) {
        const seen = new Set<string>()
        for (const item of items) {
            if (!item.inlay || seen.has(item.id)) throw new Error('target')
            seen.add(item.id)
        }
        let native = this.native
        for (const batch of groups(items)) {
            check()
            const fresh = batch.filter((i) => !i.reuse)
            let remaining = batch
            if (native && fresh.length && fresh[0].size <= limit) {
                const rows = await mapFiles(fresh, async (item) => [
                    item.id,
                    item.ext,
                    item.owner?.charId ?? null,
                    item.owner?.chatId ?? null,
                    item.checksum,
                    await item.read()
                ])
                check()
                const response = await this.store.authFetch('/api/db/transfer-inlays', {
                    method: 'POST',
                    headers: { 'content-type': 'application/octet-stream' },
                    body: this.encoder.encode(rows) as BodyInit
                })
                if (response.ok) {
                    const { hashes } = await response.json()
                    if (
                        !Array.isArray(hashes) ||
                        hashes.length !== fresh.length ||
                        fresh.some((file, i) => hashes[i] !== file.checksum)
                    )
                        throw new Error('copy')
                    progress(fresh.length)
                    remaining = batch.filter((i) => i.reuse)
                } else if (response.status === 404 || response.status === 405) native = false
                else if (response.status !== 413) throw new Error(response.status === 409 ? 'target' : 'copy')
            }
            // Drain in-flight writes on a cancellation or error before
            // releasing the migration lock. Don't start a later window.
            let failure: unknown
            const guard = () => {
                if (failure) throw failure
                check()
            }
            await mapFiles(
                remaining,
                async (item) => {
                    try {
                        guard()
                        await single(item, guard)
                        guard()
                        progress(1)
                    } catch (error) {
                        failure ??= error
                        throw error
                    }
                },
                (item) => item.size,
                6
            )
        }
    }

    async write(items: Attachment[], check: () => void, progress: (count: number) => void) {
        for (const batch of groups(items)) {
            check()
            const data = await mapFiles(batch, async (item) => (item.reuse ? null : item.read()))
            check()
            const hashes = await this.transfer(batch, data, check)
            for (const [i, item] of batch.entries()) {
                if (hashes[i] !== item.checksum) throw new Error(item.reuse || hashes[i] ? 'target' : 'copy')
            }
            progress(batch.length)
        }
    }
}
