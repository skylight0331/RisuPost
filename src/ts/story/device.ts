// Private per-device reading and editing data. This database is not part of
// a character export, cross-device backup, or the model's prompt.
let connection: Promise<IDBDatabase> | undefined
function openStore() {
    if (!connection) {
        connection = new Promise<IDBDatabase>((resolve, reject) => {
            const req = indexedDB.open('risupost-stories', 1)
            req.onupgradeneeded = () => {
                req.result.createObjectStore('rooms')
            }
            let blocked = false
            req.onblocked = () => {
                blocked = true
                reject(new Error('Story storage is open in another version'))
            }
            req.onerror = () => reject(req.error)
            req.onsuccess = () => {
                if (blocked) {
                    req.result.close()
                    return
                }
                req.result.onversionchange = () => {
                    req.result.close()
                    connection = undefined
                }
                resolve(req.result)
            }
        }).catch((err) => {
            connection = undefined
            throw err
        })
    }
    return connection
}
async function transaction<T>(name: string, value?: string | null) {
    const db = await openStore()
    return new Promise<T>((resolve, reject) => {
        const tx = db.transaction('rooms', value === undefined ? 'readonly' : 'readwrite')
        const bucket = tx.objectStore('rooms')
        const query =
            value === undefined ? bucket.get(name) : value === null ? bucket.delete(name) : bucket.put(value, name)
        tx.oncomplete = () => {
            try {
                resolve(value === undefined && query.result ? JSON.parse(query.result) : undefined)
            } catch (error) {
                reject(error)
            }
        }
        tx.onabort = () => reject(tx.error || new Error('Storage transaction interrupted'))
    })
}
const pending = new Map<string, Promise<void>>()
export function writeDevice(key: string, data: unknown) {
    const json = data === null ? null : JSON.stringify(data)
    const task = (pending.get(key) || Promise.resolve()).catch(() => {}).then(() => transaction<void>(key, json))
    pending.set(key, task)
    const clear = () => {
        if (pending.get(key) === task) pending.delete(key)
    }
    task.then(clear, clear)
    return task
}
export async function readDevice<T>(key: string) {
    await pending.get(key)
    return transaction<T>(key)
}

/** Store/read raw binary ArrayBuffers directly via IndexedDB structured clone (zero Base64/JSON overhead). */
export function writeDeviceBinary(key: string, data: ArrayBuffer | null) {
    const task = (pending.get(key) || Promise.resolve())
        .catch(() => {})
        .then(async () => {
            const db = await openStore()
            return new Promise<void>((resolve, reject) => {
                const tx = db.transaction('rooms', 'readwrite')
                const bucket = tx.objectStore('rooms')
                if (data === null) bucket.delete(key)
                else bucket.put(data, key)
                tx.oncomplete = () => resolve()
                tx.onabort = () => reject(tx.error || new Error('Storage transaction interrupted'))
            })
        })
    pending.set(key, task)
    const clear = () => {
        if (pending.get(key) === task) pending.delete(key)
    }
    task.then(clear, clear)
    return task
}

export async function readDeviceBinary(key: string): Promise<ArrayBuffer | string | undefined> {
    await pending.get(key)
    const db = await openStore()
    return new Promise((resolve, reject) => {
        const tx = db.transaction('rooms', 'readonly')
        const query = tx.objectStore('rooms').get(key)
        tx.oncomplete = () => {
            const raw = query.result
            if (raw instanceof ArrayBuffer) {
                resolve(raw)
                return
            }
            if (typeof raw === 'string') {
                try {
                    const parsed = JSON.parse(raw)
                    resolve(typeof parsed === 'string' ? parsed : undefined)
                } catch {
                    resolve(raw)
                }
                return
            }
            resolve(undefined)
        }
        tx.onabort = () => reject(tx.error || new Error('Storage transaction interrupted'))
    })
}

// Compare and replace inside a single IndexedDB transaction. A late model
// result, another window or a delayed save must not erase newer revisions.
export async function updateDevice<T>(name: string, evolve: (prior: T | undefined) => T | null) {
    await pending.get(name)
    const db = await openStore()
    return new Promise<T>((resolve, reject) => {
        const tx = db.transaction('rooms', 'readwrite')
        const bucket = tx.objectStore('rooms')
        const req = bucket.get(name)
        let next: T
        req.onsuccess = () => {
            try {
                next = evolve(req.result ? JSON.parse(req.result) : undefined)
                if (next === null) bucket.delete(name)
                else bucket.put(JSON.stringify(next), name)
            } catch (error) {
                tx.abort()
                reject(error)
            }
        }
        tx.oncomplete = () => resolve(next)
        tx.onabort = () => reject(tx.error || new Error('Storage transaction interrupted'))
    })
}
