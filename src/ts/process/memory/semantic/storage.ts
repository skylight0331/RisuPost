import type { IndexedDoc } from './vectors'

/** Device-local, derived data only. No source text or names, no server
 * writes, no backup payloads. A rebuild never modifies messages or notes. */
const dbName = 'risupost-postmemory-e5-v1'
const store = 'vectors'
const modelStore = 'model'
let opened: Promise<IDBDatabase> | undefined

async function database() {
    if (opened) return opened
    opened = new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(dbName, 2)
        request.onupgradeneeded = () => {
            const db = request.result
            for (const name of [store, modelStore]) if (!db.objectStoreNames.contains(name)) db.createObjectStore(name)
        }
        request.onerror = () => { opened = undefined; reject(request.error) }
        request.onsuccess = () => {
            const db = request.result
            db.onversionchange = () => { opened = undefined; db.close() }
            db.onclose = () => { opened = undefined }
            resolve(db)
        }
    })
    return opened
}

async function transact<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => () => T, name = store): Promise<T> {
    const db = await database()
    return new Promise<T>((resolve, reject) => {
        const tx = db.transaction(name, mode)
        tx.onabort = () => reject(tx.error || Error('storage'))
        try {
            const value = run(tx.objectStore(name))
            tx.oncomplete = () => resolve(value())
        } catch (error) {
            // A synchronous put failure must roll back earlier deletes too.
            tx.abort()
            reject(error)
        }
    })
}

const slice = (room: string) => IDBKeyRange.bound([room, ''], [room, '\uffff'])

export function readIndex(room: string) {
    return transact('readonly', s => {
        const rows = s.getAll(slice(room))
        return () => rows.result as unknown[]
    })
}

export function updateIndex(room: string, records: IndexedDoc[][], remove: string[]) {
    return transact('readwrite', s => {
        for (const key of remove) s.delete([room, key])
        for (const row of records) s.put(row.length === 1 ? row[0] : row, [room, row[0].key])
        return () => undefined
    })
}

export function clearIndex(room?: string) {
    return transact('readwrite', s => {
        if (room) s.delete(slice(room))
        else s.clear()
        return () => undefined
    })
}

// Some WebKit configurations discard worker CacheStorage on navigation.
// Keep model bytes separate from the disposable per-room indexes. Bound
// transactions and write the completion marker only after the last chunk.
const chunkSize = 4 * 1024 * 1024
export function fileSize(hash: string) {
    return transact('readonly', s => {
        const info = s.get(hash)
        return () => info.result as number | undefined
    }, modelStore)
}

export async function writeModelFile(hash: string, bytes: Uint8Array) {
    await invalidateFile(hash)
    for (let at = 0; at < bytes.length; at += chunkSize) {
        await transact('readwrite', s => {
            s.put(bytes.slice(at, at + chunkSize), [hash, at])
            if (at + chunkSize >= bytes.length) s.put(bytes.length, hash)
            return () => undefined
        }, modelStore)
    }
}

export async function readModelFile(hash: string, size: number) {
    if (await fileSize(hash) !== size) throw Error('missing')
    const bytes = new Uint8Array(size)
    for (let at = 0; at < size; at += chunkSize) {
        const part = await transact('readonly', s => {
            const record = s.get([hash, at])
            return () => record.result
        }, modelStore)
        if (!(part instanceof Uint8Array) || part.length !== Math.min(size - at, chunkSize)) {
            await invalidateFile(hash)
            throw Error('integrity')
        }
        bytes.set(part, at)
    }
    return bytes
}

export function invalidateFile(hash: string) {
    return transact('readwrite', s => {
        s.delete(hash)
        s.delete(IDBKeyRange.bound([hash, 0], [hash, Number.MAX_SAFE_INTEGER]))
        return () => undefined
    }, modelStore)
}

export function clearModelFiles() {
    return transact('readwrite', s => {
        s.clear()
        return () => undefined
    }, modelStore)
}
