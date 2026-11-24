// Adapted from PocketRisu-Kei (src/ts/preset/registry/modelsDev.ts + remote.ts, GPL-3.0): only the price-list fetch and cache.
//
// The models.dev price list for the usage page's cost estimate. It is fetched
// straight from the browser: models.dev answers with
// `Access-Control-Allow-Origin: *`, so no server route is needed. The request
// is a bare GET with no query, no credentials and no referrer — nothing about
// the user or their usage leaves the device. Fetched only when the usage page
// asks for it, kept for a day (IndexedDB on this device, memory as a
// fallback), and any failure resolves to null so the page shows tokens only.

import { compactModelsDevCatalog, type PriceTable } from './usagePricing'

export const MODELS_DEV_API_URL = 'https://models.dev/api.json'
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const IDB_NAME = 'risupost-usage-pricing'
const IDB_STORE = 'kv'
const IDB_KEY = 'models-dev-v1'

interface CachedTable { fetchedAt: number, table: PriceTable }

let memory: CachedTable | null = null
let inflight: Promise<PriceTable | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
    return new Promise((resolve) => {
        try {
            if (typeof indexedDB === 'undefined') return resolve(null)
            const req = indexedDB.open(IDB_NAME, 1)
            req.onupgradeneeded = () => { req.result.createObjectStore(IDB_STORE) }
            req.onsuccess = () => resolve(req.result)
            req.onerror = () => resolve(null)
            req.onblocked = () => resolve(null)
        } catch {
            resolve(null)
        }
    })
}

async function readCache(): Promise<CachedTable | null> {
    const db = await openDb()
    if (!db) return null
    try {
        return await new Promise((resolve) => {
            const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(IDB_KEY)
            req.onsuccess = () => {
                const v = req.result as CachedTable | undefined
                resolve(v && typeof v.fetchedAt === 'number' && v.table && typeof v.table === 'object' ? v : null)
            }
            req.onerror = () => resolve(null)
        })
    } catch {
        return null
    } finally {
        db.close()
    }
}

async function writeCache(value: CachedTable): Promise<void> {
    const db = await openDb()
    if (!db) return
    try {
        await new Promise<void>((resolve) => {
            const tx = db.transaction(IDB_STORE, 'readwrite')
            tx.objectStore(IDB_STORE).put(value, IDB_KEY)
            tx.oncomplete = () => resolve()
            tx.onerror = () => resolve()
            tx.onabort = () => resolve()
        })
    } catch {
        // A full or blocked store only costs a refetch next time.
    } finally {
        db.close()
    }
}

async function download(): Promise<PriceTable | null> {
    try {
        const res = await fetch(MODELS_DEV_API_URL, {
            method: 'GET',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            mode: 'cors',
        })
        if (!res.ok) return null
        return compactModelsDevCatalog(await res.json())
    } catch {
        return null
    }
}

/**
 * The price table only if it is already on this device (memory or cache, any
 * age). Never downloads: for surfaces that show a cost only when it is free.
 */
export async function peekUsagePriceTable(): Promise<PriceTable | null> {
    if (memory) return memory.table
    const cached = await readCache().catch(() => null)
    if (cached) memory = cached
    return cached?.table ?? null
}

/**
 * The price table, from the day-old cache or a fresh download. A stale cache
 * is still returned when the download fails; null when there is nothing.
 */
export function loadUsagePriceTable(): Promise<PriceTable | null> {
    if (memory && Date.now() - memory.fetchedAt < CACHE_TTL_MS) return Promise.resolve(memory.table)
    inflight ??= (async () => {
        try {
            const cached = memory ?? await readCache()
            if (cached) memory = cached
            if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) return cached.table
            const table = await download()
            if (table) {
                memory = { fetchedAt: Date.now(), table }
                void writeCache(memory)
                return table
            }
            return cached?.table ?? null
        } finally {
            inflight = null
        }
    })()
    return inflight
}
