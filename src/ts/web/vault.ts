/**
 * A private database for this app. Every content write checks the current
 * library and writer inside the same transaction. A restore can stage a
 * second complete library before atomically changing the active pointer.
 * No application data is stored in the service worker's cache.
 */
export type Entry = { key: string, value: Uint8Array }
export type Change = { key: string, value?: Uint8Array }
export type Meta = { library: string, previous?: string, staging?: string, revision: number, owner: string, at: number }
export const databaseName = 'RisuPost-Web-1'
const currentKey = 'current'
const header = 'header'
const sizes = 'sizes'
const data = 'data'
const allStores = [header, data, sizes]

export class StaleLibrary extends Error {
    constructor() { super('This tab no longer owns the active RisuPost library.') }
}
export const uid = () => crypto.randomUUID()
export const encodeText = (s: string) => new TextEncoder().encode(s)
export const decodeText = (buf: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(buf)

export function keyRange(library: string, prefix = '') {
    return IDBKeyRange.bound([library, prefix], [library, prefix + '\uffff'])
}

export function openVault(name = databaseName) {
    return new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open(name, 1)
        request.onupgradeneeded = () => {
            for (const table of allStores) if (!request.result.objectStoreNames.contains(table)) request.result.createObjectStore(table)
        }
        request.onblocked = () => reject(Error('Please close the other RisuPost tab.'))
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
            const db = request.result
            db.onversionchange = () => db.close()
            resolve(db)
        }
    })
}

function transaction<T>(db: IDBDatabase, stores: string[], mode: IDBTransactionMode,
    enqueue: (tx: IDBTransaction, fail: (e: unknown) => void) => () => T): Promise<T> {
    return new Promise((resolve, reject) => {
        const tx = db.transaction(stores, mode)
        let reason: unknown
        const fail = (e: unknown) => {
            reason = e
            try { tx.abort() } catch { reject(e) }
        }
        tx.onabort = () => reject(reason ?? tx.error ?? Error('Local transaction aborted'))
        try {
            const finish = enqueue(tx, fail)
            tx.oncomplete = () => {
                try { resolve(finish()) } catch (e) { reject(e) }
            }
        } catch (e) { fail(e) }
    })
}

function apply(tx: IDBTransaction, library: string, changes: Change[]) {
    const rows = tx.objectStore(data)
    const lengths = tx.objectStore(sizes)
    for (const item of changes) {
        const key = [library, item.key]
        if (item.value == null) {
            rows.delete(key)
            lengths.delete(key)
        } else {
            // Store only this view, never a much larger backing buffer.
            const bytes = new Uint8Array(item.value.buffer, item.value.byteOffset, item.value.byteLength)
            const exact = bytes.buffer.byteLength === bytes.byteLength ? bytes : bytes.slice()
            rows.put(exact, key)
            lengths.put(exact.length, key)
        }
    }
}

function removeLibrary(tx: IDBTransaction, library: string) {
    const range = keyRange(library)
    tx.objectStore(data).delete(range)
    tx.objectStore(sizes).delete(range)
}

export class Vault {
    readonly writer = uid()
    library = ''
    private handle: Promise<IDBDatabase> | undefined
    private tail: Promise<void> = Promise.resolve()
    constructor(private name = databaseName) {}

    private open() {
        // Safari can close a database while a home-screen app is suspended.
        if (!this.handle) this.handle = openVault(this.name).then(db => {
            db.onclose = db.onversionchange = () => { this.handle = undefined; db.close() }
            return db
        }).catch(e => { this.handle = undefined; throw e })
        return this.handle
    }

    async close() {
        await this.tail
        const db = await this.handle
        this.handle = undefined
        db?.close()
    }

    async meta() {
        return transaction(await this.open(), [header], 'readonly', tx => {
            const q = tx.objectStore(header).get(currentKey)
            return () => q.result as Meta | undefined
        })
    }

    async claim(exclusive = false) {
        const library = await transaction(await this.open(), allStores, 'readwrite', tx => {
            const store = tx.objectStore(header)
            const q = store.get(currentKey)
            let id = ''
            q.onsuccess = () => {
                const m: Meta = q.result ?? { library: uid(), revision: 0 }
                if (!exclusive && m.owner && m.owner !== this.writer && Date.now() - m.at < 15_000) return
                // A killed tab may leave an unfinished import. Only its
                // scratch data is eligible for cleanup, never a rollback.
                if (m.staging && m.staging !== m.previous && m.staging !== m.library) {
                    removeLibrary(tx, m.staging)
                    delete m.staging
                }
                id = m.library
                store.put({ ...m, owner: this.writer, at: Date.now() }, currentKey)
            }
            return () => id
        })
        if (library) this.library = library
        return !!library
    }

    owns(m?: Meta) { return !!m && m.owner === this.writer && this.library === m.library }

    async entries(prefix = '', library = this.library) {
        return transaction(await this.open(), [sizes], 'readonly', tx => {
            const store = tx.objectStore(sizes)
            const range = keyRange(library, prefix)
            const keys = store.getAllKeys(range)
            const lengths = store.getAll(range)
            return () => keys.result.map((key, i) => ({ key: String(key[1]), size: Number(lengths.result[i]) }))
        })
    }

    async read(keys: string[], library = this.library) {
        return transaction(await this.open(), [data], 'readonly', tx => {
            const store = tx.objectStore(data)
            const rows = keys.map(key => store.get([library, key]))
            return () => rows.map(r => r.result as Uint8Array | undefined)
        })
    }

    async readOne(key: string, library = this.library) {
        return (await this.read([key], library))[0]
    }

    async readPrefix(prefix: string, library = this.library) {
        return transaction(await this.open(), [data], 'readonly', tx => {
            const store = tx.objectStore(data)
            const range = keyRange(library, prefix)
            const keys = store.getAllKeys(range)
            const results = store.getAll(range)
            return () => keys.result.map((key, i) => ({ key: String(key[1]), value: results.result[i] as Uint8Array }))
        })
    }

    /** Serialize calls even when Safari has to reconnect the IDB handle. */
    private mutate(change: (tx: IDBTransaction, meta: Meta) => Meta) {
        const write = this.tail.then(async () => transaction(await this.open(), allStores, 'readwrite', (tx, fail) => {
            const store = tx.objectStore(header)
            const req = store.get(currentKey)
            let next: Meta
            req.onsuccess = () => {
                const m: Meta = req.result
                if (!this.owns(m)) return fail(new StaleLibrary())
                try {
                    next = change(tx, { ...m, at: Date.now() })
                    store.put(next, currentKey)
                } catch (e) { fail(e) }
            }
            return () => next
        }))
        this.tail = write.then(() => {}, () => {})
        return write
    }

    write(changes: Change[], removePrefixes: string[] = []) {
        return this.mutate((tx, m) => {
            for (const prefix of removePrefixes) {
                if (!prefix.startsWith('chat/')) throw Error('Invalid chat prefix')
                const slice = keyRange(m.library, prefix)
                tx.objectStore(data).delete(slice)
                tx.objectStore(sizes).delete(slice)
            }
            apply(tx, m.library, changes)
            return { ...m, revision: m.revision + 1 }
        })
    }

    heartbeat() { return this.mutate((_tx, m) => m) }

    stage(id: string, entries: Entry[]) {
        return this.mutate((tx, m) => {
            if (!id || id === m.library || id === m.previous || (m.staging && m.staging !== id)) throw Error('Invalid staging library')
            m.staging = id
            apply(tx, id, entries)
            return m
        })
    }

    discard(id: string) {
        return this.mutate((tx, m) => {
            if (!id || id === m.library) throw Error('Cannot remove active library')
            removeLibrary(tx, id)
            if (m.previous === id) delete m.previous
            if (m.staging === id) delete m.staging
            return m
        })
    }

    /** The calling page stays bound to the old library until reload.
     * Late saves from this page therefore fail rather than changing the import. */
    switchTo(id: string, expected: number) {
        return this.mutate((tx, m) => {
            if (!id || id === m.library || expected !== m.revision || (id !== m.staging && id !== m.previous)) throw new StaleLibrary()
            if (m.staging && m.staging !== id) throw new StaleLibrary()
            delete m.staging
            if (m.previous && m.previous !== id) removeLibrary(tx, m.previous)
            return { ...m, previous: m.library, library: id, revision: m.revision + 1 }
        })
    }
}
export const vault = new Vault()
