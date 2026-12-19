import { loadRealmPage, realmImage, webHub } from '../../ts/realmClient'
import type { RegionHost } from './host'

export async function findRealmCover(id: string, title: string, signal: AbortSignal, host?: RegionHost) {
    // RisuRealm's 'recommended' sort ignores search terms, so query via 'downloads'.
    const cards = host
        ? await host.load({q:title, sort:'downloads'}, 0, false, signal)
        : (await loadRealmPage(webHub, '', {search:title, sort:'downloads', nsfw:false, page:0, signal})).cards
    const img = cards.find(card => card.id === id)?.img
    if (!img || !realmImage(webHub, img)) throw Error('No matching cover')
    return img
}

// Store only a resized copy. Keep binary data out of the shared library JSON.
export async function resizeCover(file: File) {
    if (!/^image\/(png|jpeg|webp|avif|gif)$/.test(file.type) || file.size > 12 * 1024 * 1024) throw Error('Invalid image')
    const bitmap = await createImageBitmap(file)
    try {
        const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height))
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(bitmap.width * scale))
        canvas.height = Math.max(1, Math.round(bitmap.height * scale))
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        return canvas.toDataURL('image/webp', 0.86)
    } finally { bitmap.close() }
}

let connection: Promise<IDBDatabase> | undefined
async function coverStore(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest) {
    connection ??= new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('risuregion.thumbnails', 1)
        open.onupgradeneeded = () => open.result.createObjectStore('covers')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => resolve(open.result)
    })
    const db = await connection
    return new Promise<string | undefined>((resolve, reject) => {
        const tx = db.transaction('covers', mode)
        const op = request(tx.objectStore('covers'))
        tx.oncomplete = () => resolve(op.result)
        tx.onabort = () => reject(tx.error)
    })
}
export const readCover = (key: string) => coverStore('readonly', store => store.get(key))
export const deleteCover = (key: string) => coverStore('readwrite', store => store.delete(key)).catch(() => {})
export async function saveCover(data: string) {
    const key = crypto.randomUUID()
    await coverStore('readwrite', store => store.put(data, key))
    return key
}
