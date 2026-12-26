// Only an authenticated native WebView may reuse its previous startup view.
// The view can contain provider credentials. Persist only ciphertext, tied to
// this app launch. A different launch, profile, epoch, corrupt IDB or missing
// WebCrypto always falls back to the authenticated server read.
const DB = 'risupost-boot-cache'
const STORE = 'blobs'
const KEY = 'database/database.bin'
const READY = 'risupost-boot-cache-v2'
const LIMIT = 24 * 1024 * 1024
const encoder = new TextEncoder()
export interface BootView {
    etag: string
    epoch: string
    data: Uint8Array
}
interface StoredView {
    etag: string
    epoch: string
    iv: Uint8Array
    bytes: ArrayBuffer
}

function keyFor(token: string) {
    return crypto.subtle.importKey('raw', encoder.encode(token), 'HKDF', false, ['deriveKey'])
        .then(key => crypto.subtle.deriveKey({
            name: 'HKDF', hash: 'SHA-256', salt: encoder.encode('RisuPost boot view 2'), info: encoder.encode(KEY),
        }, key, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']))
}

function params(iv: Uint8Array, etag: string, epoch: string) {
    return { name: 'AES-GCM', iv: iv as Uint8Array<ArrayBuffer>, additionalData: encoder.encode(JSON.stringify([etag, epoch])) }
}

export async function sealBootView(view: BootView, token: string): Promise<StoredView> {
    const { etag, epoch, data } = view
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const bytes = await crypto.subtle.encrypt(params(iv, etag, epoch), await keyFor(token), data as Uint8Array<ArrayBuffer>)
    return { etag, epoch, iv, bytes }
}

export async function openBootView(value: StoredView, token: string): Promise<BootView> {
    const { etag, epoch, iv, bytes } = value
    if (!etag || !/^\d+$/.test(epoch) || !(iv instanceof Uint8Array) || iv.length !== 12 ||
        !(bytes instanceof ArrayBuffer) || bytes.byteLength <= 16 || bytes.byteLength > LIMIT + 16) {
        throw new Error('Invalid cached view')
    }
    const data = new Uint8Array(await crypto.subtle.decrypt(params(iv, etag, epoch), await keyFor(token), bytes))
    return { etag, epoch, data }
}

function transact(write?: StoredView | null): Promise<StoredView | undefined> {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB, 2)
        let blocked = false
        req.onblocked = () => { blocked = true; resolve(undefined) }
        req.onerror = () => reject(req.error)
        req.onupgradeneeded = () => {
            const db = req.result
            if (db.objectStoreNames.contains(STORE)) db.deleteObjectStore(STORE)
            db.createObjectStore(STORE)
        }
        req.onsuccess = () => {
            const db = req.result
            try {
                if (blocked) return
                const tx = db.transaction(STORE, write === undefined ? 'readonly' : 'readwrite')
                const store = tx.objectStore(STORE)
                const read = write === undefined ? store.get(KEY) : null
                if (write === null) store.delete(KEY)
                else if (write) store.put(write, KEY)
                tx.oncomplete = () => resolve(read?.result)
                tx.onabort = () => reject(tx.error)
            } catch (e) {
                reject(e)
            } finally {
                db.close()
            }
        }
    })
}

export async function readBootView(token: string): Promise<BootView | null> {
    let timeout: ReturnType<typeof setTimeout>
    try {
        if (!token || !sessionStorage.getItem(READY)) return null
        return await Promise.race([
            transact().then(value => value ? openBootView(value, token) : null),
            new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), 150) }),
        ])
    } catch { return null }
    finally { clearTimeout(timeout) }
}

export async function saveBootView(view: BootView | null, token: string): Promise<void> {
    try {
        if (!token) return
        sessionStorage.removeItem(READY)
        if (!view || !view.etag || !view.epoch || !view.data.byteLength || view.data.byteLength > LIMIT) {
            await transact(null)
            return
        }
        await transact(await sealBootView(view, token))
        sessionStorage.setItem(READY, '1')
    } catch { /* Private browsing, quota, storage or WebCrypto unavailable. */ }
}
